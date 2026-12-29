/**
 * Piezas comunes del flujo de pings: textos de permisos, borrador del asistente, redibujo del
 * mensaje público y utilidades del roster.
 */
import { Interaction, TextChannel } from 'discord.js';
import { ActivePing, ContentTypeConfig, DraftPingSession, GuildConfig } from '../../types/ping';
import { ConfigManager } from '../../utils/configManager';
import { defaultMentionFor } from '../../utils/panelBuilder';
import { buildPingMessagePayload } from '../../utils/pingBuilder';
import { defaultUtcSlot, formatUtc, nextUtcStartUnix } from '../../utils/pingTime';
import { isContentLocked } from '../../utils/plans';
import { langOf, t } from '../../utils/i18n';
import { coalesceRedraw } from '../../utils/redrawQueue';

export function noCallerPerms(config: GuildConfig): string {
  return t(langOf(config), '⛔ Solo los Callers (o admins) pueden tirar pings en este servidor.', '⛔ Só os Callers (ou admins) podem soltar pings neste servidor.');
}
export function noAdminPerms(config: GuildConfig): string {
  return t(langOf(config), '⛔ Necesitas el permiso **Gestionar servidor** para hacer esto.', '⛔ Você precisa da permissão **Gerenciar servidor** para fazer isso.');
}

// Devuelve el borrador del Caller en este servidor o crea uno con el primer contenido. Si el plan
// bajó y el contenido del borrador quedó bloqueado, se empieza de nuevo.
export function getOrInitDraft(
  config: GuildConfig,
  userId: string,
  username: string,
  avatarUrl?: string
): DraftPingSession {
  let draft = ConfigManager.getDraft(config.guildId, userId);
  if (!draft || isContentLocked(config, draft.contentTypeId)) {
    const firstContent = config.contentTypes[0];
    const slot = defaultUtcSlot();
    draft = {
      guildId: config.guildId,
      callerId: userId,
      callerName: username,
      callerAvatarUrl: avatarUrl,
      contentTypeId: firstContent.id,
      title: firstContent.name,
      departureLocation: firstContent.defaultZone,
      gearTier: firstContent.defaultGearTier,
      mountRequired: firstContent.defaultMount,
      utcHour: slot.hour,
      utcMinute: slot.minute,
      startTimeUnix: nextUtcStartUnix(slot),
      timeLabel: formatUtc(slot),
      notes: '',
      mentionType: defaultMentionFor(config, firstContent.id),
      createThread: firstContent.createThread !== false,
      createVoice: firstContent.createVoice !== false,
    };
    ConfigManager.setDraft(config.guildId, userId, draft);
  }
  return draft;
}

export function fallbackContentConfig(ping: ActivePing): ContentTypeConfig {
  return {
    id: ping.contentTypeId,
    name: ping.contentName,
    emoji: '⚔️',
    subtitle: 'LLAMADO DE CONTENIDO',
    accentColor: '#D4AF37',
    defaultGearTier: ping.gearTier,
    defaultMount: ping.mountRequired,
    defaultZone: ping.departureLocation,
    roles: ping.roles,
  };
}

// Redibuja el mensaje público del ping tras un cambio de roster o de estado. Los cambios simultáneos
// comparten redibujo (ver redrawQueue).
export async function refreshActivePingMessage(interaction: Interaction, config: GuildConfig, ping: ActivePing) {
  if (ping.messageDeleted) return;

  // Si la interacción viene del propio mensaje del ping, se confirma a Discord antes de nada:
  // generar el banner puede pasar de los 3 s que da Discord y la interacción caducaría
  // ("Unknown interaction").
  const fromPingMessage = interaction.isMessageComponent() && interaction.message.id === ping.messageId;
  let deferredHere = false;
  if (fromPingMessage && !interaction.deferred && !interaction.replied) {
    await interaction.deferUpdate();
    deferredHere = true;
  }
  await coalesceRedraw(ping.id, () => drawPingMessage(interaction, config, ping, fromPingMessage, deferredHere));
}

async function drawPingMessage(interaction: Interaction, config: GuildConfig, ping: ActivePing, fromPingMessage: boolean, deferredHere: boolean) {
  // Pudo borrarse mientras esperaba turno, o se está publicando todavía.
  if (ping.messageDeleted || !ping.messageId) return;
  const contentConfig = ConfigManager.getContentType(config.guildId, ping.contentTypeId) || fallbackContentConfig(ping);
  // Si alguien borró a mano la voz temporal, se deja de enlazar.
  if (ping.voiceChannelId && interaction.guild && !interaction.guild.channels.cache.has(ping.voiceChannelId)) {
    ping.voiceChannelId = undefined;
    ConfigManager.savePing(config.guildId, ping);
  }

  const payload = await buildPingMessagePayload(ping, contentConfig, config);

  // Si el mensaje ya no existe (lo borró alguien a mano, o la caché devolvió una copia de un mensaje
  // borrado), Discord responde 10008 Unknown Message: se marca como borrado para no reintentarlo.
  const onEditError = (err: unknown) => {
    if ((err as { code?: number })?.code === 10008) {
      ping.messageDeleted = true;
      ConfigManager.savePing(config.guildId, ping);
      return;
    }
    throw err;
  };

  if (fromPingMessage && interaction.isMessageComponent()) {
    // Tras deferUpdate, editReply edita el mensaje del ping (el token dura 15 min).
    // Si ya se había respondido de otra forma, se edita el mensaje directamente.
    if (deferredHere) await interaction.editReply(payload).catch(onEditError);
    else await interaction.message.edit(payload).catch(onEditError);
    return;
  }
  if (interaction.guild) {
    const channel = await interaction.guild.channels.fetch(ping.channelId).catch(() => null);
    if (channel && channel.isTextBased()) {
      const msg = await (channel as TextChannel).messages.fetch(ping.messageId).catch(() => null);
      if (msg) await msg.edit(payload).catch(onEditError);
    }
  }
}

// Quita a un jugador de todos los roles, la banca y los ausentes. Devuelve el arma o IP que había indicado, para conservarla si cambia de rol.
export function removeUserFromPing(ping: ActivePing, userId: string): string | undefined {
  let previousWeapon: string | undefined;

  for (const roleId of Object.keys(ping.roster)) {
    const existing = ping.roster[roleId].find((u) => u.userId === userId);
    if (existing?.customWeapon) previousWeapon = existing.customWeapon;
    ping.roster[roleId] = ping.roster[roleId].filter((u) => u.userId !== userId);
  }

  const inBench = ping.bench.find((u) => u.userId === userId);
  if (inBench?.customWeapon) previousWeapon = inBench.customWeapon;
  ping.bench = ping.bench.filter((u) => u.userId !== userId);

  ping.absent = ping.absent.filter((u) => u.userId !== userId);
  return previousWeapon;
}

export function isPingFinished(ping: ActivePing) {
  return ping.status === 'CLOSED' || ping.status === 'CANCELLED';
}
