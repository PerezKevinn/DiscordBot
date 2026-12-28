/**
 * Abrir un ticket: botón del panel, formulario y creación del canal o hilo con la bienvenida.
 */
import {
  ActionRowBuilder,
  ButtonBuilder,
  ButtonInteraction,
  ButtonStyle,
  ChannelType,
  LabelBuilder,
  MessageFlags,
  ModalBuilder,
  ModalSubmitInteraction,
  OverwriteResolvable,
  PermissionFlagsBits,
  StringSelectMenuBuilder,
  TextInputBuilder,
  TextInputStyle,
} from 'discord.js';
import { GuildConfig, TicketType } from '../../types/ping';
import { ALBION_NAME_RE, ALBION_SERVERS, AlbionServer, SERVER_LABEL } from '../../utils/albion';
import { cleanUserText, takeCooldown } from '../../utils/security';
import { createTicket, deleteTicket, openTicketOf, peekNextNumber, Ticket, ticketNumber } from '../../utils/tickets';
import { baseEmbed } from '../../utils/ui';
import { TicketChannel, TicketError, ticketSettings, usableTicketPanels, usableTicketTypes, MEMBER_ALLOW, ticketChannel, ticketChannelName } from './common';
import { statsErrorPayload, recruitStatsPayload } from './profile';
import { logEvent } from './log';

// ---------- Abrir ----------

export async function onOpenButton(interaction: ButtonInteraction, config: GuildConfig, typeId: string) {
  const settings = ticketSettings(config);
  const type = settings.types.find((t) => t.id === typeId);
  if (!type) throw new TicketError('Este tipo de ticket ya no existe. Avisa a un admin para que actualice el panel.');
  // El mensaje del panel sigue en Discord aunque baje el plan: los botones de más no abren tickets.
  const panel = settings.panels.find((p) => p.messageId && p.messageId === interaction.message.id);
  if (!usableTicketTypes(config).includes(type) || (panel && !usableTicketPanels(config).includes(panel))) {
    throw new TicketError('Este tipo de ticket no está disponible ahora mismo por el límite del plan del servidor. Avisa a un admin.');
  }

  const existing = openTicketOf(config.guildId, interaction.user.id, type.id);
  if (existing) {
    if (await ticketChannel(interaction.client, existing)) throw new TicketError(`Ya tienes un ticket abierto: <#${existing.channelId}>`);
    deleteTicket(config.guildId, existing.id); // Borraron el canal a mano.
  }

  const askServer = type.recruitment && settings.albionServer === 'ask';
  if (!type.recruitment && type.questions.length === 0) {
    await interaction.deferReply({ flags: MessageFlags.Ephemeral });
    await openTicket(interaction, config, type, [], undefined);
    return;
  }

  const modal = new ModalBuilder().setCustomId(`tk_form:${type.id}`).setTitle(`${type.name}`.slice(0, 45));
  if (type.recruitment) {
    modal.addLabelComponents(
      new LabelBuilder()
        .setLabel('Nombre de tu personaje en Albion')
        .setTextInputComponent(
          new TextInputBuilder().setCustomId('char').setStyle(TextInputStyle.Short).setMinLength(3).setMaxLength(16).setRequired(true).setPlaceholder('Tal cual sale en el juego')
        )
    );
  }
  if (askServer) {
    modal.addLabelComponents(
      new LabelBuilder()
        .setLabel('Servidor de Albion')
        .setStringSelectMenuComponent(
          new StringSelectMenuBuilder()
            .setCustomId('server')
            .setRequired(true)
            .addOptions(ALBION_SERVERS.map((s) => ({ label: SERVER_LABEL[s], value: s })))
        )
    );
  }
  const room = 5 - (type.recruitment ? 1 : 0) - (askServer ? 1 : 0);
  for (const q of type.questions.slice(0, room)) {
    const input = new TextInputBuilder()
      .setCustomId(`q_${q.id}`)
      .setStyle(q.style === 'paragraph' ? TextInputStyle.Paragraph : TextInputStyle.Short)
      .setRequired(q.required)
      .setMaxLength(q.style === 'paragraph' ? 1000 : 200);
    if (q.placeholder) input.setPlaceholder(q.placeholder.slice(0, 100));
    modal.addLabelComponents(new LabelBuilder().setLabel(q.label.slice(0, 45)).setTextInputComponent(input));
  }
  await interaction.showModal(modal);
}

export async function onForm(interaction: ModalSubmitInteraction, config: GuildConfig, typeId: string) {
  const settings = ticketSettings(config);
  const type = settings.types.find((t) => t.id === typeId);
  if (!type) throw new TicketError('Este tipo de ticket ya no existe.');

  let albion: Ticket['albion'];
  if (type.recruitment) {
    const name = interaction.fields.getTextInputValue('char').trim();
    if (!ALBION_NAME_RE.test(name)) throw new TicketError('El nombre del personaje tiene de 3 a 16 letras o números, sin espacios.');
    const server = settings.albionServer === 'ask' ? (interaction.fields.getStringSelectValues('server')[0] as AlbionServer) : settings.albionServer;
    if (!ALBION_SERVERS.includes(server)) throw new TicketError('Servidor de Albion no válido.');
    albion = { server, name };
  }
  const answers: Ticket['answers'] = [];
  for (const q of type.questions) {
    let value = '';
    try {
      value = interaction.fields.getTextInputValue(`q_${q.id}`);
    } catch {
      continue; // La pregunta no cabía en el formulario o se añadió después de abrirlo.
    }
    const answer = cleanUserText(value, 1000);
    if (answer) answers.push({ question: q.label, answer });
  }

  await interaction.deferReply({ flags: MessageFlags.Ephemeral });
  await openTicket(interaction, config, type, answers, albion);
}

/** Crea el canal o hilo, publica la bienvenida y, en reclutamiento, la ficha. */
async function openTicket(
  interaction: ButtonInteraction | ModalSubmitInteraction,
  config: GuildConfig,
  type: TicketType,
  answers: Ticket['answers'],
  albion: Ticket['albion']
) {
  const guild = interaction.guild;
  if (!guild) throw new TicketError('No encuentro el servidor.');
  if (openTicketOf(config.guildId, interaction.user.id, type.id)) throw new TicketError('Ya tienes un ticket abierto de este tipo.');
  const wait = takeCooldown(`tkopen:${config.guildId}:${interaction.user.id}`, 30_000);
  if (wait) throw new TicketError(`Espera ${wait} s antes de abrir otro ticket.`);

  const me = guild.members.me ?? (await guild.members.fetchMe());
  const number = peekNextNumber(config.guildId);
  const name = ticketChannelName({ number, typeName: type.name, albion });
  const reason = `Ticket de ${interaction.user.tag} (${type.name})`;
  const staffRoles = type.staffRoleIds.filter((id) => guild.roles.cache.has(id));

  let channel: TicketChannel;
  if (type.mode === 'thread') {
    const parentId = type.threadChannelId || interaction.channelId;
    const parent = parentId ? await guild.channels.fetch(parentId).catch(() => null) : null;
    if (!parent || parent.type !== ChannelType.GuildText) throw new TicketError('El canal de los hilos de este ticket no existe. Avisa a un admin.');
    if (!parent.permissionsFor(me).has([PermissionFlagsBits.CreatePrivateThreads, PermissionFlagsBits.SendMessagesInThreads])) {
      throw new TicketError(`No puedo crear hilos privados en #${parent.name}. Avisa a un admin.`);
    }
    channel = await parent.threads.create({ name, type: ChannelType.PrivateThread, invitable: false, autoArchiveDuration: 10080, reason });
    await channel.members.add(interaction.user.id);
  } else {
    let parentId: string | undefined = type.categoryId;
    if (!parentId && interaction.channel && 'parentId' in interaction.channel) parentId = interaction.channel.parentId ?? undefined;
    if (parentId && guild.channels.cache.get(parentId)?.type !== ChannelType.GuildCategory) parentId = undefined;
    if (!me.permissions.has([PermissionFlagsBits.ManageChannels, PermissionFlagsBits.ManageRoles])) {
      throw new TicketError('Me faltan los permisos **Gestionar canales** y **Gestionar roles** para crear tickets. Avisa a un admin.');
    }
    const overwrites: OverwriteResolvable[] = [
      { id: guild.roles.everyone.id, deny: [PermissionFlagsBits.ViewChannel] },
      { id: me.id, allow: [...MEMBER_ALLOW, PermissionFlagsBits.ManageChannels] },
      { id: interaction.user.id, allow: MEMBER_ALLOW },
      ...staffRoles.map((id) => ({ id, allow: MEMBER_ALLOW })),
    ];
    channel = await guild.channels.create({
      name,
      type: ChannelType.GuildText,
      parent: parentId,
      permissionOverwrites: overwrites,
      topic: `Ticket #${ticketNumber(number)} · ${type.name} · ${interaction.user.tag}`.slice(0, 1024),
      reason,
    });
  }

  const ticket = createTicket(config.guildId, {
    typeId: type.id,
    typeName: type.name,
    userId: interaction.user.id,
    userName: interaction.user.tag,
    channelId: channel.id,
    kind: type.mode,
    answers,
    albion,
  });

  // En los hilos privados, mencionar a un rol es lo que añade a sus miembros.
  const mentionStaff = type.pingStaff || type.mode === 'thread';
  await channel.send({
    content: [`<@${ticket.userId}>`, ...(mentionStaff ? staffRoles.map((r) => `<@&${r}>`) : [])].join(' '),
    allowedMentions: { users: [ticket.userId], roles: mentionStaff ? staffRoles : [] },
    ...buildWelcome(config, type, ticket),
  });
  await interaction.editReply({ content: `✅ Ticket creado: ${channel.toString()}` });
  void logEvent(interaction.client, config, ticket, 'open');

  if (ticket.albion) {
    const payload = await recruitStatsPayload(config, ticket).catch((err) => statsErrorPayload(ticket, err));
    await channel.send(payload).catch((err) => console.warn(`[${config.guildId}] Ficha del ticket:`, (err as Error).message));
  }
}

/** Mensaje de bienvenida del ticket con las respuestas y los botones de control. */
export function buildWelcome(config: GuildConfig, type: TicketType | undefined, ticket: Ticket) {
  const embed = baseEmbed(config, 'Tickets')
    .setTitle(`${type?.emoji ?? '🎫'} ${ticket.typeName} · #${ticketNumber(ticket.number)}`)
    .setDescription(
      (type?.welcome || 'Gracias por escribir. El staff te atenderá pronto.').slice(0, 2000) +
        `\n\n-# Abierto por <@${ticket.userId}> <t:${Math.floor(ticket.createdAt / 1000)}:R>`
    );
  if (ticket.albion) embed.addFields({ name: '🧙 Personaje', value: `**${ticket.albion.name}** · ${SERVER_LABEL[ticket.albion.server]}` });
  for (const a of ticket.answers.slice(0, 10)) embed.addFields({ name: a.question.slice(0, 256), value: a.answer.slice(0, 1024) });
  if (ticket.claimedBy) embed.addFields({ name: '🙋 Atiende', value: `<@${ticket.claimedBy}>`, inline: true });
  if (ticket.decision) {
    embed.addFields({ name: ticket.decision.result === 'accepted' ? '✅ Aceptado' : '❌ Rechazado', value: `por <@${ticket.decision.by}>`, inline: true });
  }

  const row = new ActionRowBuilder<ButtonBuilder>().addComponents(
    new ButtonBuilder().setCustomId(`tk_claim:${ticket.id}`).setLabel('Atender').setEmoji('🙋').setStyle(ButtonStyle.Secondary).setDisabled(Boolean(ticket.claimedBy)),
    new ButtonBuilder().setCustomId(`tk_close:${ticket.id}`).setLabel('Cerrar').setEmoji('🔒').setStyle(ButtonStyle.Secondary)
  );
  if (type?.recruitment) {
    row.addComponents(
      new ButtonBuilder().setCustomId(`tk_accept:${ticket.id}`).setLabel('Aceptar').setEmoji('✅').setStyle(ButtonStyle.Success).setDisabled(Boolean(ticket.decision)),
      new ButtonBuilder().setCustomId(`tk_reject:${ticket.id}`).setLabel('Rechazar').setEmoji('❌').setStyle(ButtonStyle.Danger).setDisabled(Boolean(ticket.decision))
    );
  }
  return { embeds: [embed], components: [row] };
}
