/**
 * Controles del ticket: Atender, Cerrar, Reabrir, Borrar y, en reclutamiento, Aceptar o Rechazar.
 */
import {
  ActionRowBuilder,
  ButtonBuilder,
  ButtonInteraction,
  ButtonStyle,
  ChatInputCommandInteraction,
  EmbedBuilder,
  GuildMember,
  LabelBuilder,
  ModalBuilder,
  ModalSubmitInteraction,
  TextChannel,
  TextInputBuilder,
  TextInputStyle,
} from 'discord.js';
import { GuildConfig } from '../../types/ping';
import { splitGrantable } from '../../utils/roleSafety';
import { cleanUserText } from '../../utils/security';
import { deleteTicket, saveTicket, Ticket, ticketNumber } from '../../utils/tickets';
import { baseEmbed, UI_COLORS } from '../../utils/ui';
import { linkFromTicket } from '../albionHandler';
import { TicketError, ticketSettings, loadTicket, ticketChannel, ticketChannelName } from './common';
import { buildWelcome } from './open';
import { logEvent } from './log';

// ---------- Controles ----------

export async function onClaim(interaction: ButtonInteraction, config: GuildConfig, ticketId: string) {
  const { ticket, type } = loadTicket(interaction, config, ticketId, 'staff');
  if (ticket.status !== 'open') throw new TicketError('El ticket está cerrado.');
  if (ticket.claimedBy) throw new TicketError(`Ya lo atiende <@${ticket.claimedBy}>.`);
  ticket.claimedBy = interaction.user.id;
  saveTicket(config.guildId, ticket);
  await interaction.update(buildWelcome(config, type, ticket));
  await interaction.followUp({ content: `🙋 <@${interaction.user.id}> atiende este ticket.`, allowedMentions: { parse: [] } });
}

export async function showReasonModal(interaction: ButtonInteraction, config: GuildConfig, ticketId: string, kind: 'close' | 'reject') {
  const { ticket } = loadTicket(interaction, config, ticketId, kind === 'close' ? 'owner-or-staff' : 'staff');
  if (ticket.status !== 'open') throw new TicketError('El ticket ya está cerrado.');
  if (kind === 'reject' && ticket.decision) throw new TicketError('Este ticket ya tiene una decisión.');
  const modal = new ModalBuilder()
    .setCustomId(`${kind === 'close' ? 'tk_closeform' : 'tk_rejectform'}:${ticket.id}`)
    .setTitle(kind === 'close' ? 'Cerrar ticket' : 'Rechazar aspirante')
    .addLabelComponents(
      new LabelBuilder()
        .setLabel('Motivo (opcional)')
        .setTextInputComponent(new TextInputBuilder().setCustomId('reason').setStyle(TextInputStyle.Paragraph).setRequired(false).setMaxLength(500))
    );
  await interaction.showModal(modal);
}

export async function onCloseForm(interaction: ModalSubmitInteraction, config: GuildConfig, ticketId: string) {
  const { ticket } = loadTicket(interaction, config, ticketId, 'owner-or-staff');
  const reason = cleanUserText(interaction.fields.getTextInputValue('reason') || '', 500);
  await interaction.deferReply();
  await closeTicket(interaction, config, ticket, reason);
}

/** Cierra el ticket: transcripción al registro, aviso al aspirante y canal sin acceso para él. */
export async function closeTicket(interaction: ModalSubmitInteraction | ChatInputCommandInteraction, config: GuildConfig, ticket: Ticket, reason: string) {
  if (ticket.status !== 'open') throw new TicketError('El ticket ya está cerrado.');
  const channel = await ticketChannel(interaction.client, ticket);
  ticket.status = 'closed';
  ticket.closedAt = Date.now();
  ticket.closedBy = interaction.user.id;
  ticket.closeReason = reason || undefined;
  saveTicket(config.guildId, ticket);

  if (channel) {
    await logEvent(interaction.client, config, ticket, 'close', channel);
    if (channel.isThread()) {
      await channel.members.remove(ticket.userId).catch(() => null);
    } else {
      await (channel as TextChannel).permissionOverwrites.edit(ticket.userId, { ViewChannel: false }).catch(() => null);
      void channel.setName(ticketChannelName(ticket, true)).catch(() => null);
    }
  }
  if (ticketSettings(config).dmUser) {
    const embed = baseEmbed(config, 'Tickets')
      .setColor(UI_COLORS.muted)
      .setTitle(`🔒 Tu ticket #${ticketNumber(ticket.number)} se ha cerrado`)
      .setDescription(`${ticket.typeName} en **${interaction.guild?.name ?? 'el servidor'}**${reason ? `\n\n**Motivo:** ${reason}` : ''}`);
    await interaction.client.users.send(ticket.userId, { embeds: [embed] }).catch(() => null);
  }

  await interaction.editReply({
    embeds: [
      new EmbedBuilder()
        .setColor(UI_COLORS.muted)
        .setDescription(`🔒 Ticket cerrado por <@${interaction.user.id}>${reason ? `\n**Motivo:** ${reason}` : ''}`),
    ],
    components: [
      new ActionRowBuilder<ButtonBuilder>().addComponents(
        new ButtonBuilder().setCustomId(`tk_reopen:${ticket.id}`).setLabel('Reabrir').setEmoji('🔓').setStyle(ButtonStyle.Secondary),
        new ButtonBuilder().setCustomId(`tk_delete:${ticket.id}`).setLabel('Borrar').setEmoji('🗑️').setStyle(ButtonStyle.Danger)
      ),
    ],
    allowedMentions: { parse: [] },
  });
  // El hilo se bloquea al final: después ya solo el staff puede escribir en él.
  if (channel?.isThread()) await channel.setLocked(true).catch(() => null);
}

export async function onReopen(interaction: ButtonInteraction, config: GuildConfig, ticketId: string) {
  const { ticket } = loadTicket(interaction, config, ticketId, 'staff');
  if (ticket.status === 'open') throw new TicketError('El ticket ya está abierto.');
  const channel = await ticketChannel(interaction.client, ticket);
  if (!channel) throw new TicketError('El canal del ticket ya no existe.');
  if (channel.isThread()) {
    await channel.setLocked(false);
    await channel.members.add(ticket.userId).catch(() => null);
  } else {
    await (channel as TextChannel).permissionOverwrites.edit(ticket.userId, { ViewChannel: true, SendMessages: true, ReadMessageHistory: true, AttachFiles: true, EmbedLinks: true });
    void channel.setName(ticketChannelName(ticket)).catch(() => null);
  }
  ticket.status = 'open';
  ticket.closedAt = undefined;
  ticket.closedBy = undefined;
  ticket.closeReason = undefined;
  saveTicket(config.guildId, ticket);
  await interaction.update({ components: [] });
  await interaction.followUp({ content: `🔓 <@${interaction.user.id}> reabrió el ticket. <@${ticket.userId}>`, allowedMentions: { users: [ticket.userId] } });
}

export async function onDelete(interaction: ButtonInteraction, config: GuildConfig, ticketId: string) {
  const { ticket } = loadTicket(interaction, config, ticketId, 'staff');
  if (ticket.status === 'open') throw new TicketError('Cierra el ticket antes de borrarlo.');
  const channel = await ticketChannel(interaction.client, ticket);
  await interaction.update({ content: '🗑️ Borrando el ticket en 5 segundos…', components: [] });
  deleteTicket(config.guildId, ticket.id);
  setTimeout(() => {
    void channel?.delete(`Ticket borrado por ${interaction.user.tag}`).catch((err) => console.warn(`[${config.guildId}] No se pudo borrar el ticket:`, (err as Error).message));
  }, 5_000);
}

export async function onAccept(interaction: ButtonInteraction, config: GuildConfig, ticketId: string) {
  const { ticket, type } = loadTicket(interaction, config, ticketId, 'staff');
  if (!type?.recruitment) throw new TicketError('Este ticket no es de reclutamiento.');
  if (ticket.status !== 'open') throw new TicketError('El ticket está cerrado.');
  if (ticket.decision) throw new TicketError('Este ticket ya tiene una decisión.');
  await interaction.deferUpdate();

  const problems: string[] = [];
  const member: GuildMember | null = interaction.guild ? await interaction.guild.members.fetch(ticket.userId).catch(() => null) : null;
  if (!member) {
    problems.push('El aspirante ya no está en el servidor: no le di roles.');
  } else {
    const grant = splitGrantable(interaction.guild!, type.acceptRoleIds);
    problems.push(...grant.problems);
    const add = grant.ok;
    const remove = type.removeRoleIds.filter((id) => member.roles.cache.has(id));
    if (add.length) await member.roles.add(add, `Aceptado en el ticket #${ticketNumber(ticket.number)}`).catch(() => problems.push('No pude dar los roles (revisa que mi rol esté por encima).'));
    if (remove.length) await member.roles.remove(remove, `Aceptado en el ticket #${ticketNumber(ticket.number)}`).catch(() => problems.push('No pude quitar los roles.'));
    if (ticket.albion?.playerId) {
      // Con el vínculo de Albion activado, el aceptado queda vinculado y recibe los roles del gremio.
      const linkProblems = await linkFromTicket(interaction.guild!, config, ticket.userId, ticket.userName, ticket.albion.server, ticket.albion.playerId, ticket.albion.name).catch(() => [
        'No pude vincular su personaje de Albion.',
      ]);
      problems.push(...linkProblems);
    }
    if (type.setNickname && ticket.albion?.name) {
      await member.setNickname(ticket.albion.name, 'Nombre del personaje de Albion').catch(() => problems.push('No pude cambiar el apodo (el dueño del servidor o roles por encima del mío no se pueden cambiar).'));
    }
  }
  ticket.decision = { result: 'accepted', by: interaction.user.id, at: Date.now() };
  saveTicket(config.guildId, ticket);
  await interaction.editReply(buildWelcome(config, type, ticket));
  await interaction.followUp({
    embeds: [
      new EmbedBuilder()
        .setColor(UI_COLORS.success)
        .setDescription(`✅ <@${ticket.userId}> ha sido **aceptado** por <@${interaction.user.id}>. ¡Bienvenido!${problems.length ? `\n\n${problems.map((p) => `⚠️ ${p}`).join('\n')}` : ''}`),
    ],
    allowedMentions: { users: [ticket.userId] },
    content: `<@${ticket.userId}>`,
  });
  if (ticketSettings(config).dmUser) {
    await interaction.client.users
      .send(ticket.userId, { embeds: [baseEmbed(config, 'Reclutamiento').setColor(UI_COLORS.success).setTitle('✅ ¡Has sido aceptado!').setDescription(`Tu solicitud en **${interaction.guild?.name}** fue aceptada.`)] })
      .catch(() => null);
  }
}

export async function onRejectForm(interaction: ModalSubmitInteraction, config: GuildConfig, ticketId: string) {
  const { ticket, type } = loadTicket(interaction, config, ticketId, 'staff');
  if (ticket.decision) throw new TicketError('Este ticket ya tiene una decisión.');
  const reason = cleanUserText(interaction.fields.getTextInputValue('reason') || '', 500);
  ticket.decision = { result: 'rejected', by: interaction.user.id, at: Date.now() };
  saveTicket(config.guildId, ticket);
  if (interaction.isFromMessage()) await interaction.update(buildWelcome(config, type, ticket));
  else await interaction.deferReply();
  await interaction.followUp({
    embeds: [new EmbedBuilder().setColor(UI_COLORS.danger).setDescription(`❌ Solicitud **rechazada** por <@${interaction.user.id}>.${reason ? `\n**Motivo:** ${reason}` : ''}`)],
    allowedMentions: { parse: [] },
  });
  if (ticketSettings(config).dmUser) {
    await interaction.client.users
      .send(ticket.userId, {
        embeds: [
          baseEmbed(config, 'Reclutamiento')
            .setColor(UI_COLORS.danger)
            .setTitle('Solicitud rechazada')
            .setDescription(`Tu solicitud en **${interaction.guild?.name}** no fue aceptada.${reason ? `\n\n**Motivo:** ${reason}` : ''}`),
        ],
      })
      .catch(() => null);
  }
}
