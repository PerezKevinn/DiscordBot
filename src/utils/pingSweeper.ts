/**
 * Limpieza automática de pings, cada 2 minutos: detecta el fin de la actividad por la voz vacía,
 * cierra los pings olvidados, borra las voces sin usar y los mensajes de pings terminados.
 * También tiene las funciones de cierre que usan el panel y los botones de Discord.
 */
import { ChannelType, Client, Guild, RESTJSONErrorCodes, TextChannel, VoiceState } from 'discord.js';
import { ActivePing, ContentTypeConfig } from '../types/ping';
import { CLOSED_PING_TTL_MS, ConfigManager } from './configManager';
import { buildPingMessagePayload } from './pingBuilder';
import { coalesceRedraw } from './redrawQueue';

/** Tras repartir los puntos, el mensaje del ping se borra pasado este tiempo (margen para corregir). */
export const DELETE_AFTER_POINTS_MS = 10 * 60 * 1000;
// Pings terminados sin reparto: el mensaje se borra un poco antes que sus datos (CLOSED_PING_TTL_MS).
const DELETE_UNAWARDED_AFTER_CLOSE_MS = CLOSED_PING_TTL_MS - 30 * 60 * 1000;

// Un ping abierto se cierra solo pasado este tiempo desde la hora de salida (red de seguridad).
const STALE_AFTER_START_MS = 6 * 60 * 60 * 1000;
// Si la voz se usó y queda vacía este tiempo, la actividad se da por terminada.
const EMPTY_VOICE_END_MS = 10 * 60 * 1000;
// Si nadie entró nunca a la voz, se borra la voz (no el ping) pasado este tiempo desde la salida.
const UNUSED_VOICE_AFTER_START_MS = 30 * 60 * 1000;
// Un ping guardado sin mensaje pasado este tiempo se quedó a medio publicar (el bot se reinició).
const HALF_PUBLISHED_MS = 5 * 60 * 1000;
const SWEEP_EVERY_MS = 2 * 60 * 1000;

// voiceChannelId -> momento en que quedó vacía. Solo en memoria: tras un reinicio la cuenta empieza de nuevo.
const emptySince = new Map<string, number>();

// Plantilla mínima para redibujar un ping cuyo contenido ya se borró de la config.
function fallbackContent(ping: ActivePing): ContentTypeConfig {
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

function isOpen(ping: ActivePing) {
  return ping.status === 'OPEN' || ping.status === 'IN_PROGRESS';
}

/**
 * Borra la voz temporal y el hilo de un ping. Si no hay permiso para borrar el hilo,
 * lo archiva y bloquea para que desaparezca de la lista.
 */
export async function cleanupPingChannels(guild: Guild, ping: ActivePing, reason: string) {
  if (ping.voiceChannelId) {
    emptySince.delete(ping.voiceChannelId);
    const vc = await guild.channels.fetch(ping.voiceChannelId).catch(() => null);
    if (vc) await vc.delete(reason).catch(() => null);
    ping.voiceChannelId = undefined;
  }

  if (ping.threadId) {
    const thread = await guild.channels.fetch(ping.threadId).catch(() => null);
    if (thread?.isThread()) {
      const deleted = await thread
        .delete(reason)
        .then(() => true)
        .catch(() => false);
      if (!deleted) {
        await thread.setLocked(true, reason).catch(() => null);
        await thread.setArchived(true, reason).catch(() => null);
      }
    }
    ping.threadId = undefined;
  }
}

/**
 * Borra de Discord el mensaje de un ping terminado y lo marca como borrado.
 * Si el mensaje ya no existe, también lo da por borrado.
 */
export async function deletePingMessage(guild: Guild, ping: ActivePing) {
  if (ping.messageDeleted || !ping.messageId) return;
  const channel = await guild.channels.fetch(ping.channelId).catch(() => null);
  if (channel?.isTextBased()) {
    const msg = await (channel as TextChannel).messages.fetch(ping.messageId).catch(() => null);
    if (msg) {
      const ok = await msg
        .delete()
        .then(() => true)
        .catch((err) => {
          // El bot no recibe los avisos de mensajes borrados, así que fetch puede devolver de la caché
          // uno que ya no existe. Reintentarlo no serviría de nada: se da por borrado.
          if ((err as { code?: number })?.code === RESTJSONErrorCodes.UnknownMessage) return true;
          console.warn(`[${guild.id}] No se pudo borrar el mensaje del ping ${ping.id}:`, (err as Error).message);
          return false;
        });
      if (!ok) return; // Se reintenta en la próxima limpieza.
    }
  }
  ping.messageDeleted = true;
  ping.messageDeleteAt = undefined;
  ConfigManager.savePing(guild.id, ping);
}

/** Programa el borrado del mensaje del ping (lo ejecuta la limpieza automática). */
export function schedulePingMessageDelete(guildId: string, ping: ActivePing, delayMs: number) {
  if (ping.messageDeleted) return;
  ping.messageDeleteAt = Date.now() + delayMs;
  ConfigManager.savePing(guildId, ping);
}

// Redibuja el mensaje del ping con su estado actual. Los fallos solo se registran en el log.
async function editPingMessage(guild: Guild, ping: ActivePing) {
  if (ping.messageDeleted) return;
  await coalesceRedraw(ping.id, () => drawPingMessage(guild, ping)).catch((err) =>
    console.warn(`[${guild.id}] No se pudo actualizar el ping ${ping.id}:`, (err as Error).message)
  );
}

async function drawPingMessage(guild: Guild, ping: ActivePing) {
  if (ping.messageDeleted || !ping.messageId) return;
  try {
    const config = ConfigManager.getConfig(guild.id, guild.name);
    const content = config.contentTypes.find((c) => c.id === ping.contentTypeId) || fallbackContent(ping);
    const channel = await guild.channels.fetch(ping.channelId).catch(() => null);
    if (channel?.isTextBased()) {
      const msg = await (channel as TextChannel).messages.fetch(ping.messageId).catch(() => null);
      if (msg) await msg.edit(await buildPingMessagePayload(ping, content, config));
    }
  } catch (err) {
    console.warn(`[${guild.id}] No se pudo actualizar el ping ${ping.id}:`, (err as Error).message);
  }
}

/** Cierra un ping desde el panel web: borra voz e hilo y actualiza el mensaje. */
export async function closePingExternally(
  guild: Guild,
  ping: ActivePing,
  status: 'CLOSED' | 'CANCELLED',
  actor: { id: string; name: string }
) {
  ping.status = status;
  ping.closedAt = Date.now();
  ping.closedBy = actor.id;
  ping.closedByName = actor.name;
  ping.closedVia = 'panel';
  const reason = `${status === 'CLOSED' ? 'GG' : 'Salida cancelada'} desde el panel web por ${actor.name} (${actor.id})`.slice(0, 500);
  await cleanupPingChannels(guild, ping, reason);
  ConfigManager.savePing(guild.id, ping);
  console.log(`🔒 [${guild.id}] Ping ${ping.id} "${ping.title}": ${reason}`);
  await editPingMessage(guild, ping);
  // Una salida cancelada no tiene puntos que repartir: el mensaje se borra ya.
  if (status === 'CANCELLED') await deletePingMessage(guild, ping);
}

// Cierre automático, sin usuario que lo haga.
async function autoClose(guild: Guild, ping: ActivePing, why: string) {
  ping.status = 'CLOSED';
  ping.closedAt = Date.now();
  ping.closedBy = undefined;
  ping.closedByName = undefined;
  ping.closedVia = 'auto';
  await cleanupPingChannels(guild, ping, `Cierre automático: ${why}`);
  ConfigManager.savePing(guild.id, ping);
  await editPingMessage(guild, ping);
  console.log(`🧹 [${guild.id}] Ping ${ping.id} cerrado: ${why}`);
}

/** Pasada de limpieza de un servidor. */
export async function sweepGuild(guild: Guild) {
  const now = Date.now();
  let pings: Record<string, ActivePing>;
  try {
    pings = ConfigManager.getActivePings(guild.id);
  } catch {
    return;
  }

  // Mensajes de pings terminados: tras repartir puntos, al cancelar o antes de borrar sus datos.
  for (const ping of Object.values(pings)) {
    if (isOpen(ping) || ping.messageDeleted) continue;
    const deleteAt =
      ping.status === 'CANCELLED'
        ? now
        : (ping.messageDeleteAt ?? (ping.closedAt || ping.createdAt) + DELETE_UNAWARDED_AFTER_CLOSE_MS);
    if (now >= deleteAt) await deletePingMessage(guild, ping);
  }

  // Privacidad: los pings cerrados, que llevan los nombres de los jugadores, no duran más de 3 días.
  ConfigManager.pruneClosedPings(guild.id, now);

  for (const ping of Object.values(pings)) {
    if (!isOpen(ping)) continue;
    const startMs = ping.startTimeUnix * 1000;

    if (!ping.messageId) {
      if (now - ping.createdAt >= HALF_PUBLISHED_MS) {
        await cleanupPingChannels(guild, ping, 'El ping no se llegó a publicar');
        ConfigManager.deletePing(guild.id, ping.id);
      }
      continue;
    }

    // 1. Red de seguridad: ping olvidado.
    if (now >= startMs + STALE_AFTER_START_MS) {
      await autoClose(guild, ping, 'ping olvidado (6 h después de la salida)');
      continue;
    }

    if (!ping.voiceChannelId || now < startMs) continue;
    const vc = guild.channels.cache.get(ping.voiceChannelId);
    if (!vc || vc.type !== ChannelType.GuildVoice) {
      // Alguien borró la voz a mano.
      ping.voiceChannelId = undefined;
      ConfigManager.savePing(guild.id, ping);
      await editPingMessage(guild, ping);
      continue;
    }

    if (vc.members.size > 0) {
      emptySince.delete(vc.id);
      if (!ping.voiceUsed) {
        ping.voiceUsed = true;
        ConfigManager.savePing(guild.id, ping);
      }
      continue;
    }

    // 2. La party usó la voz y se fue: la actividad terminó.
    if (ping.voiceUsed) {
      const since = emptySince.get(vc.id) ?? now;
      emptySince.set(vc.id, since);
      if (now - since >= EMPTY_VOICE_END_MS) {
        await autoClose(guild, ping, 'la voz de la party quedó vacía');
      }
      continue;
    }

    // 3. Nadie entró nunca a la voz: se borra solo el canal y el ping sigue abierto.
    if (now >= startMs + UNUSED_VOICE_AFTER_START_MS) {
      await vc.delete('Voz temporal sin usar').catch(() => null);
      ping.voiceChannelId = undefined;
      ConfigManager.savePing(guild.id, ping);
      await editPingMessage(guild, ping);
    }
  }
}

// Marca que la voz de un ping se usó, para saber después cuándo terminó la party.
function onVoiceStateUpdate(oldState: VoiceState, newState: VoiceState) {
  const joined = newState.channelId;
  if (!joined || joined === oldState.channelId) return;
  emptySince.delete(joined);
  try {
    const pings = ConfigManager.getActivePings(newState.guild.id);
    const ping = Object.values(pings).find((p) => p.voiceChannelId === joined && isOpen(p));
    if (ping && !ping.voiceUsed) {
      ping.voiceUsed = true;
      ConfigManager.savePing(newState.guild.id, ping);
    }
  } catch {
    // Servidor sin datos guardados: no hay ping que marcar.
  }
}

/** Arranca la limpieza automática: fin de actividad por voz vacía y pings olvidados. */
export function startPingSweeper(client: Client) {
  client.on('voiceStateUpdate', onVoiceStateUpdate);
  const run = async () => {
    for (const guild of client.guilds.cache.values()) {
      await sweepGuild(guild).catch((err) => console.error(`[${guild.id}] Error en limpieza:`, err));
    }
  };
  void run();
  setInterval(() => void run(), SWEEP_EVERY_MS).unref();
}
