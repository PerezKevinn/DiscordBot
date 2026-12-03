/**
 * Vínculo de cuentas de Albion desde Discord: /vincular, /desvincular y la aprobación de los
 * oficiales en el canal de registro.
 *
 * Flujo de /vincular: búsqueda del nombre → menú si hay varios → tarjeta de confirmación "¿Eres
 * tú?" → vínculo verificado (y roles) o pendiente de aprobación, según los ajustes del servidor.
 * Un personaje solo puede estar vinculado a un usuario por servidor de Discord; si otro lo reclama,
 * no se sobrescribe: se avisa a los oficiales.
 *
 * Prefijo de customId: al_*.
 */
import {
  ActionRowBuilder,
  ButtonBuilder,
  ButtonInteraction,
  ButtonStyle,
  ChatInputCommandInteraction,
  Client,
  EmbedBuilder,
  escapeMarkdown,
  Guild,
  Interaction,
  MessageFlags,
  StringSelectMenuBuilder,
  StringSelectMenuInteraction,
} from 'discord.js';
import { GuildConfig } from '../types/ping';
import { ALBION_NAME_RE, ALBION_SERVERS, AlbionError, AlbionServer, exactMatch, getPlayerStatus, PlayerMatch, searchPlayers, SERVER_LABEL, shortNumber } from '../utils/albion';
import { AlbionLink, albionSettings, getLink, LinkError, linkOfPlayer, saveLink, deleteLink } from '../utils/albionLinks';
import { grantLinkRoles, postAlbionLog, unlinkMember } from '../utils/albionSync';
import { hasAcceptedTicketFor } from '../utils/tickets';
import { isGuildManager, displayNameOf } from '../utils/permissions';
import { takeCooldown } from '../utils/security';
import { baseEmbed, UI_COLORS } from '../utils/ui';
import { reportError } from '../utils/alerts';

type Replyable = ChatInputCommandInteraction | ButtonInteraction | StringSelectMenuInteraction;

async function replyError(interaction: Replyable, text: string) {
  const content = `⚠️ ${text}`;
  if (interaction.deferred || interaction.replied) await interaction.followUp({ content, flags: MessageFlags.Ephemeral }).catch(() => null);
  else await interaction.reply({ content, flags: MessageFlags.Ephemeral }).catch(() => null);
}

/** Oficial del vínculo: quien tiene el rol de oficiales configurado o Gestionar servidor. */
export function isAlbionOfficer(interaction: Interaction, config: GuildConfig): boolean {
  if (isGuildManager(interaction)) return true;
  const officer = albionSettings(config).officerRoleId;
  if (!officer) return false;
  const roles = interaction.member?.roles;
  if (!roles) return false;
  return Array.isArray(roles) ? roles.includes(officer) : roles.cache.has(officer);
}

function requireEnabled(config: GuildConfig) {
  if (!albionSettings(config).enabled) {
    throw new LinkError('El vínculo de cuentas de Albion no está activado en este servidor. Un administrador puede activarlo en el panel (`/panel`).');
  }
}

// ---------- /vincular ----------

/** /vincular personaje [servidor]. */
export async function handleLinkCommand(interaction: ChatInputCommandInteraction, config: GuildConfig) {
  try {
    requireEnabled(config);
    const name = interaction.options.getString('personaje', true).trim();
    const server = (interaction.options.getString('servidor') as AlbionServer | null) ?? albionSettings(config).server;
    if (!ALBION_SERVERS.includes(server)) throw new LinkError('Servidor de Albion no válido.');
    if (!ALBION_NAME_RE.test(name)) throw new LinkError('Los nombres de Albion tienen de 3 a 16 letras o números, sin espacios.');
    const wait = takeCooldown(`vincular:${interaction.user.id}`, 10_000);
    if (wait) throw new LinkError(`Espera ${wait} s antes de volver a intentarlo.`);

    await interaction.deferReply({ flags: MessageFlags.Ephemeral });
    const matches = await searchPlayers(server, name);
    const exact = exactMatch(matches, name);
    if (exact) {
      await interaction.editReply(await confirmPayload(server, exact.id));
    } else if (matches.length > 0) {
      await interaction.editReply({
        content: `🔎 No hay nadie llamado exactamente **${escapeMarkdown(name)}** en ${SERVER_LABEL[server]}. ¿Eres alguno de estos?`,
        components: [pickRow(`al_pick:${server}`, matches)],
      });
    } else {
      await interaction.editReply({ content: `🔎 No encontré a **${escapeMarkdown(name)}** en ${SERVER_LABEL[server]}. Revisa el nombre y el servidor.` });
    }
  } catch (err) {
    await handleError(interaction, err);
  }
}

function pickRow(customId: string, matches: PlayerMatch[]) {
  return new ActionRowBuilder<StringSelectMenuBuilder>().addComponents(
    new StringSelectMenuBuilder()
      .setCustomId(customId)
      .setPlaceholder('Elige tu personaje')
      .addOptions(
        matches.slice(0, 25).map((m) => ({
          label: m.name,
          value: m.id,
          description: `${m.guildName || 'Sin gremio'} · ${shortNumber(m.killFame)} fama PvP`.slice(0, 100),
        }))
      )
  );
}

// Tarjeta "¿Eres tú?" con el gremio actual del personaje.
async function confirmPayload(server: AlbionServer, playerId: string) {
  const st = await getPlayerStatus(server, playerId, { fresh: true });
  if (!st) throw new AlbionError('Ese personaje ya no existe en la API de Albion.');
  const embed = new EmbedBuilder()
    .setColor(UI_COLORS.brand)
    .setTitle(`🧙 ¿Eres ${st.name}?`)
    .setDescription(
      `${st.guildName ? `🛡️ **${escapeMarkdown(st.guildName)}**${st.allianceTag ? ` [${escapeMarkdown(st.allianceTag)}]` : ''}` : '🛡️ Sin gremio'} · ${SERVER_LABEL[server]}\n\n` +
        'Vincula solo tu propio personaje. Los oficiales ven quién tiene vinculado cada personaje y pueden quitar el vínculo.'
    );
  return {
    content: '',
    embeds: [embed],
    components: [
      new ActionRowBuilder<ButtonBuilder>().addComponents(
        new ButtonBuilder().setCustomId(`al_yes:${server}:${playerId}`).setLabel('Sí, soy yo').setEmoji('✅').setStyle(ButtonStyle.Success),
        new ButtonBuilder().setCustomId('al_cancel').setLabel('Cancelar').setStyle(ButtonStyle.Secondary)
      ),
    ],
  };
}

async function onConfirm(interaction: ButtonInteraction, config: GuildConfig, server: AlbionServer, playerId: string) {
  requireEnabled(config);
  if (!ALBION_SERVERS.includes(server)) throw new LinkError('Servidor no válido.');
  const guild = interaction.guild!;
  await interaction.deferUpdate();

  const owner = linkOfPlayer(guild.id, server, playerId);
  if (owner && owner.userId !== interaction.user.id) {
    await postAlbionLog(interaction.client, config, {
      embeds: [
        new EmbedBuilder()
          .setColor(0xe67e22)
          .setTitle('⚠️ Personaje reclamado dos veces')
          .setDescription(`<@${interaction.user.id}> intentó vincular **${escapeMarkdown(owner.name)}**, que ya tiene vinculado <@${owner.userId}>. Si es un error, quita el vínculo desde el panel.`),
      ],
    });
    throw new LinkError('Ese personaje ya está vinculado a otra cuenta de este servidor. Si es tuyo, habla con un oficial: ya les he avisado.');
  }

  const prev = getLink(guild.id, interaction.user.id);
  if (prev?.playerId === playerId && prev.server === server) {
    await interaction.editReply({
      content: prev.status === 'verified' ? `✅ Ya tienes vinculado a **${escapeMarkdown(prev.name)}**.` : `⏳ Ya pediste vincular a **${escapeMarkdown(prev.name)}**; falta que lo apruebe un oficial.`,
      embeds: [],
      components: [],
    });
    return;
  }

  const st = await getPlayerStatus(server, playerId, { fresh: true });
  if (!st) throw new AlbionError('Ese personaje ya no existe en la API de Albion.');
  // Cambiar de personaje quita primero los roles del anterior.
  if (prev) await unlinkMember(guild, config, interaction.user.id, 'Cambio de personaje de Albion');

  const s = albionSettings(config);
  const fromTicket = hasAcceptedTicketFor(guild.id, interaction.user.id, playerId);
  const now = Date.now();
  const link: AlbionLink = {
    userId: interaction.user.id,
    userName: displayNameOf(interaction),
    server,
    playerId,
    name: st.name,
    status: s.requireApproval && !fromTicket ? 'pending' : 'verified',
    createdAt: now,
    guildId: st.guildId,
    guildName: st.guildName,
    allianceId: st.allianceId,
    allianceTag: st.allianceTag,
    checkedAt: now,
  };
  if (link.status === 'verified') {
    link.verifiedAt = now;
    link.verifiedBy = fromTicket ? 'ticket' : 'auto';
  }
  saveLink(guild.id, link);

  if (link.status === 'verified') {
    const problems = await grantLinkRoles(guild, config, link);
    await interaction.editReply({
      content: `✅ Vinculado a **${escapeMarkdown(link.name)}** (${SERVER_LABEL[server]}).${problems.length ? `\n${problems.map((p) => `⚠️ ${p}`).join('\n')}` : ''}`,
      embeds: [],
      components: [],
    });
    await postAlbionLog(interaction.client, config, { embeds: [linkLogEmbed(config, link, fromTicket ? 'Vinculado (ticket aceptado)' : 'Vinculado')] });
    return;
  }

  const msg = await postAlbionLog(interaction.client, config, reviewPayload(config, link));
  if (msg) {
    link.review = { channelId: msg.channelId, messageId: msg.id };
    saveLink(guild.id, link);
  }
  await interaction.editReply({
    content: `⏳ Solicitud enviada: un oficial tiene que aprobar el vínculo con **${escapeMarkdown(link.name)}**. Te llegarán los roles cuando lo haga.`,
    embeds: [],
    components: [],
  });
}

// ---------- Revisión de los oficiales ----------

function linkLogEmbed(config: GuildConfig, link: AlbionLink, title: string) {
  return baseEmbed(config, 'Vincular personaje')
    .setColor(UI_COLORS.success)
    .setTitle(`🔗 ${title}`)
    .setDescription(`<@${link.userId}> → **${escapeMarkdown(link.name)}** · ${SERVER_LABEL[link.server]}${link.guildName ? `\n🛡️ ${escapeMarkdown(link.guildName)}${link.allianceTag ? ` [${escapeMarkdown(link.allianceTag)}]` : ''}` : ''}`);
}

/** Mensaje de una solicitud de vínculo pendiente, con los botones Aprobar y Rechazar. */
export function reviewPayload(config: GuildConfig, link: AlbionLink) {
  const embed = baseEmbed(config, 'Vincular personaje')
    .setColor(UI_COLORS.brand)
    .setTitle('🔗 Solicitud de vínculo')
    .setDescription(
      `<@${link.userId}> dice que su personaje es **${escapeMarkdown(link.name)}** (${SERVER_LABEL[link.server]}).\n` +
        `🛡️ ${link.guildName ? `${escapeMarkdown(link.guildName)}${link.allianceTag ? ` [${escapeMarkdown(link.allianceTag)}]` : ''}` : 'Sin gremio'}\n\n` +
        '-# La API de Albion no permite demostrar que un personaje es de alguien. Compruébalo como prefieras: en el juego, por voz o con su ticket.'
    )
    .addFields({ name: 'Perfil', value: `[Killboard oficial](https://albiononline.com/killboard/player/${link.playerId})`, inline: true })
    .setTimestamp(link.createdAt);
  return {
    embeds: [embed],
    components: [
      new ActionRowBuilder<ButtonBuilder>().addComponents(
        new ButtonBuilder().setCustomId(`al_ok:${link.userId}`).setLabel('Aprobar').setEmoji('✅').setStyle(ButtonStyle.Success),
        new ButtonBuilder().setCustomId(`al_rej:${link.userId}`).setLabel('Rechazar').setEmoji('✖️').setStyle(ButtonStyle.Danger)
      ),
    ],
  };
}

/**
 * Aprueba una solicitud pendiente: la marca verificada, da los roles y edita el mensaje de la
 * solicitud si lo hay. La usan los botones de Discord y el panel.
 * @returns problemas al dar roles o apodo (lista vacía si todo fue bien).
 * @throws LinkError si no hay solicitud pendiente de ese usuario.
 */
export async function approveLink(client: Client, guild: Guild, config: GuildConfig, userId: string, byUserId: string): Promise<string[]> {
  const link = getLink(guild.id, userId);
  if (!link) throw new LinkError('Ese usuario ya no tiene una solicitud de vínculo.');
  if (link.status === 'verified') throw new LinkError('Ese vínculo ya está aprobado.');
  link.status = 'verified';
  link.verifiedAt = Date.now();
  link.verifiedBy = byUserId;
  saveLink(guild.id, link);
  const problems = await grantLinkRoles(guild, config, link);
  await closeReview(client, config, link, `✅ Aprobado por <@${byUserId}>.${problems.length ? `\n${problems.map((p) => `⚠️ ${p}`).join('\n')}` : ''}`, UI_COLORS.success);
  await client.users
    .send(userId, { content: `✅ En **${guild.name}** aprobaron el vínculo con tu personaje **${link.name}**.` })
    .catch(() => null);
  return problems;
}

/**
 * Rechaza una solicitud pendiente: la borra y edita el mensaje de la solicitud si lo hay.
 * @throws LinkError si no hay solicitud pendiente de ese usuario.
 */
export async function rejectLink(client: Client, guild: Guild, config: GuildConfig, userId: string, byUserId: string): Promise<void> {
  const link = getLink(guild.id, userId);
  if (!link || link.status !== 'pending') throw new LinkError('Ese usuario ya no tiene una solicitud de vínculo pendiente.');
  deleteLink(guild.id, userId);
  await closeReview(client, config, link, `✖️ Rechazado por <@${byUserId}>.`, UI_COLORS.danger);
}

async function closeReview(client: Client, config: GuildConfig, link: AlbionLink, text: string, color: number) {
  if (!link.review) return;
  const channel = await client.channels.fetch(link.review.channelId).catch(() => null);
  if (!channel?.isTextBased()) return;
  const msg = await channel.messages.fetch(link.review.messageId).catch(() => null);
  if (!msg) return;
  const embed = EmbedBuilder.from(reviewPayload(config, link).embeds[0].toJSON()).setColor(color).addFields({ name: 'Decisión', value: text.slice(0, 1024) });
  await msg.edit({ embeds: [embed], components: [], allowedMentions: { parse: [] } }).catch(() => null);
}

async function onReview(interaction: ButtonInteraction, config: GuildConfig, approve: boolean, userId: string) {
  if (!isAlbionOfficer(interaction, config)) throw new LinkError('Solo los oficiales pueden aprobar o rechazar vínculos.');
  await interaction.deferUpdate();
  if (approve) await approveLink(interaction.client, interaction.guild!, config, userId, interaction.user.id);
  else await rejectLink(interaction.client, interaction.guild!, config, userId, interaction.user.id);
}

// ---------- /desvincular ----------

/** /desvincular: quita el vínculo propio y los roles que dio el bot. */
export async function handleUnlinkCommand(interaction: ChatInputCommandInteraction, config: GuildConfig) {
  try {
    const link = await unlinkMember(interaction.guild!, config, interaction.user.id, 'Desvinculado por el usuario');
    if (!link) throw new LinkError('No tienes ningún personaje vinculado en este servidor.');
    await interaction.reply({ content: `🔓 Ya no estás vinculado a **${escapeMarkdown(link.name)}**. Te quité los roles de Albion que te había dado.`, flags: MessageFlags.Ephemeral });
  } catch (err) {
    await handleError(interaction, err);
  }
}

/**
 * Crea el vínculo verificado de quien acaban de aceptar en un ticket de reclutamiento y le da los
 * roles. No hace nada si el vínculo no está activado, si el usuario ya tiene un vínculo o si el
 * personaje ya es de otro.
 * @returns problemas para mostrar en el ticket (lista vacía si no hubo o no se hizo nada).
 */
export async function linkFromTicket(guild: Guild, config: GuildConfig, userId: string, userName: string, server: AlbionServer, playerId: string, name: string): Promise<string[]> {
  if (!albionSettings(config).enabled) return [];
  const prev = getLink(guild.id, userId);
  if (prev?.status === 'verified') return [];
  const owner = linkOfPlayer(guild.id, server, playerId);
  if (owner && owner.userId !== userId) return [`El personaje ya está vinculado a <@${owner.userId}>; no lo vinculé.`];
  const now = Date.now();
  const link: AlbionLink = { userId, userName, server, playerId, name, status: 'verified', createdAt: now, verifiedAt: now, verifiedBy: 'ticket' };
  saveLink(guild.id, link);
  if (prev?.review) await closeReview(guild.client, config, prev, '✅ Aprobado al aceptar su ticket de reclutamiento.', UI_COLORS.success);
  return grantLinkRoles(guild, config, link);
}

// ---------- Enrutado ----------

async function handleError(interaction: Replyable, err: unknown) {
  if (err instanceof LinkError || err instanceof AlbionError) return replyError(interaction, err.message);
  void reportError('Vínculo de Albion', err);
  return replyError(interaction, 'Algo salió mal. Inténtalo de nuevo en un momento.');
}

/** Atiende los botones y menús con prefijo al_. */
export async function handleAlbionInteraction(interaction: ButtonInteraction | StringSelectMenuInteraction, config: GuildConfig) {
  const [action, a, b] = interaction.customId.split(':');
  try {
    if (interaction.isStringSelectMenu() && action === 'al_pick') {
      await interaction.deferUpdate();
      await interaction.editReply(await confirmPayload(a as AlbionServer, interaction.values[0]));
      return;
    }
    if (!interaction.isButton()) return;
    if (action === 'al_cancel') {
      await interaction.update({ content: 'Cancelado.', embeds: [], components: [] });
      return;
    }
    if (action === 'al_yes') return await onConfirm(interaction, config, a as AlbionServer, b);
    if (action === 'al_ok') return await onReview(interaction, config, true, a);
    if (action === 'al_rej') return await onReview(interaction, config, false, a);
  } catch (err) {
    await handleError(interaction, err);
  }
}
