/**
 * Mensaje de estado del bot en un canal de Discord (STATUS_CHANNEL_ID), editado cada minuto: en
 * línea, ping, encendido desde, servidores, versión, killboard y API de Albion.
 *
 * Si el bot se cae no puede editarlo, así que el mensaje lleva "Actualizado <t:…:R>", que Discord
 * recalcula en el cliente: si pone "hace 20 minutos", el bot no está funcionando. Al recibir
 * SIGINT o SIGTERM (pm2 restart, despliegues) lo pone en "Reiniciando" antes de salir.
 *
 * Estado en data/status-message.json: { channelId, messageId }. Si el mensaje se borra, se publica
 * uno nuevo.
 */
import fs from 'fs';
import path from 'path';
import { execFileSync } from 'child_process';
import { ChannelType, Client, EmbedBuilder, Message, PermissionFlagsBits } from 'discord.js';
import { albionHealth, AlbionServer, SERVER_LABEL } from './albion';
import { killfeedLastTick } from './killfeed';
import { botBrandName } from './plans';
import { UI_COLORS } from './ui';

const STATE_FILE = path.join(process.cwd(), 'data', 'status-message.json');
const UPDATE_MS = 60 * 1000;
/** Sin una vuelta del killboard en este tiempo, se marca como atascado (cada vuelta es de 3 min). */
const KILLFEED_STALE_MS = 10 * 60 * 1000;
/** Un fallo de la API de Albion más reciente que esto, sin respuestas buenas después, la marca caída. */
const ALBION_WINDOW_MS = 15 * 60 * 1000;
const SNOWFLAKE_RE = /^\d{15,25}$/;
/** Tiempo que se espera a editar el mensaje al apagarse antes de salir igualmente. */
const SHUTDOWN_WAIT_MS = 1200;

/** Versión desplegada: commit corto y fecha, o la de package.json si no hay git. */
export interface BotVersion {
  label: string;
  at?: number;
}

function readVersion(): BotVersion {
  try {
    const [sha, ts] = execFileSync('git', ['log', '-1', '--format=%h|%ct'], { cwd: process.cwd(), encoding: 'utf-8', timeout: 3000 }).trim().split('|');
    if (sha) return { label: sha, at: Number(ts) * 1000 || undefined };
  } catch {
    /* sin git: se usa package.json */
  }
  try {
    const pkg = JSON.parse(fs.readFileSync(path.join(process.cwd(), 'package.json'), 'utf-8')) as { version?: string };
    return { label: `v${pkg.version ?? '?'}` };
  } catch {
    return { label: '?' };
  }
}

/** Datos con los que se dibuja el mensaje de estado. */
export interface StatusSnapshot {
  state: 'online' | 'restarting';
  now: number;
  startedAt: number;
  /** Latencia con Discord en ms; null si aún no se ha medido. */
  ping: number | null;
  guilds: number;
  memoryMb: number;
  version: BotVersion;
  killfeedLastTick?: number;
  albion: { server: AlbionServer; lastOkAt?: number; lastFailAt?: number };
}

const ts = (ms: number, style: 'R' | 'f' | 'd' = 'R') => `<t:${Math.floor(ms / 1000)}:${style}>`;

/** Estado de la API de Albion: ok, con fallos recientes o sin datos todavía. */
export function albionState(h: { lastOkAt?: number; lastFailAt?: number }, now: number): 'ok' | 'down' | 'unknown' {
  if (h.lastFailAt && now - h.lastFailAt < ALBION_WINDOW_MS && (!h.lastOkAt || h.lastOkAt < h.lastFailAt)) return 'down';
  if (h.lastOkAt) return 'ok';
  return 'unknown';
}

/** Embed del mensaje de estado. */
export function buildStatusEmbed(s: StatusSnapshot): EmbedBuilder {
  const restarting = s.state === 'restarting';
  const embed = new EmbedBuilder()
    .setColor(restarting ? UI_COLORS.brand : UI_COLORS.success)
    .setTitle(restarting ? `🔄 ${botBrandName()} se está reiniciando` : `🟢 ${botBrandName()} está en línea`)
    .setFooter({ text: `Se actualiza cada minuto` });
  if (restarting) {
    return embed.setDescription(`Vuelve en unos segundos. Si en 5 minutos sigue así, avísanos en el servidor de soporte.\n\n-# Desde ${ts(s.now)}`);
  }

  const killfeed = !s.killfeedLastTick
    ? '⏳ Arrancando'
    : s.now - s.killfeedLastTick > KILLFEED_STALE_MS
      ? `⚠️ Sin consultar desde ${ts(s.killfeedLastTick)}`
      : `✅ Última consulta ${ts(s.killfeedLastTick)}`;
  const albion = { ok: '✅ Responde', down: '⚠️ Con fallos: el killboard y las fichas pueden ir con retraso', unknown: '⏳ Sin consultas todavía' }[albionState(s.albion, s.now)];

  return embed.setDescription(`-# Actualizado ${ts(s.now)}`).addFields(
    { name: '📶 Ping a Discord', value: s.ping === null ? '—' : `${s.ping} ms`, inline: true },
    { name: '⏱️ Encendido', value: ts(s.startedAt), inline: true },
    { name: '🏰 Servidores', value: String(s.guilds), inline: true },
    { name: '💀 Killboard', value: killfeed, inline: true },
    { name: `🌍 API de Albion (${SERVER_LABEL[s.albion.server]})`, value: albion, inline: true },
    { name: '🧩 Versión', value: s.version.at ? `\`${s.version.label}\` · ${ts(s.version.at, 'd')}` : `\`${s.version.label}\``, inline: true },
    { name: '💾 Memoria', value: `${s.memoryMb} MB`, inline: true }
  );
}

// ---------- Mensaje ----------

interface State {
  channelId: string;
  messageId: string;
}

function loadState(): State | null {
  try {
    return fs.existsSync(STATE_FILE) ? (JSON.parse(fs.readFileSync(STATE_FILE, 'utf-8')) as State) : null;
  } catch {
    return null;
  }
}

function saveState(s: State) {
  try {
    fs.mkdirSync(path.dirname(STATE_FILE), { recursive: true });
    fs.writeFileSync(`${STATE_FILE}.tmp`, JSON.stringify(s), 'utf-8');
    fs.renameSync(`${STATE_FILE}.tmp`, STATE_FILE);
  } catch (err) {
    console.error('No se pudo guardar el mensaje de estado:', err);
  }
}

const startedAt = Date.now();
let version: BotVersion | null = null;
let message: Message | null = null;
let warned = false;

function snapshot(client: Client, state: StatusSnapshot['state']): StatusSnapshot {
  // El servidor de Albion de referencia es el que más usan los servidores: América por defecto.
  const server: AlbionServer = 'americas';
  return {
    state,
    now: Date.now(),
    startedAt,
    ping: client.ws.ping >= 0 ? Math.round(client.ws.ping) : null,
    guilds: client.guilds.cache.size,
    memoryMb: Math.round(process.memoryUsage().rss / 1024 / 1024),
    version: (version ??= readVersion()),
    killfeedLastTick: killfeedLastTick(),
    albion: { server, ...albionHealth(server) },
  };
}

/** Busca el mensaje guardado o publica uno nuevo en el canal. Devuelve null si no se puede. */
async function ensureMessage(client: Client, channelId: string): Promise<Message | null> {
  if (message && message.channelId === channelId) return message;
  const channel = await client.channels.fetch(channelId).catch(() => null);
  if (!channel || (channel.type !== ChannelType.GuildText && channel.type !== ChannelType.GuildAnnouncement)) {
    if (!warned) console.warn(`No encuentro el canal de estado ${channelId}, o no es de texto ni de anuncios.`);
    warned = true;
    return null;
  }
  const me = channel.guild.members.me;
  if (me && !channel.permissionsFor(me)?.has([PermissionFlagsBits.ViewChannel, PermissionFlagsBits.SendMessages, PermissionFlagsBits.EmbedLinks, PermissionFlagsBits.ReadMessageHistory])) {
    if (!warned) console.warn(`El bot no puede publicar el estado en #${channel.name} (necesita Ver canal, Enviar mensajes, Insertar enlaces y Leer el historial).`);
    warned = true;
    return null;
  }
  const saved = loadState();
  if (saved?.channelId === channelId) {
    message = await channel.messages.fetch(saved.messageId).catch(() => null);
    if (message) return message;
  }
  message = await channel.send({ embeds: [buildStatusEmbed(snapshot(client, 'online'))], allowedMentions: { parse: [] } });
  saveState({ channelId, messageId: message.id });
  return message;
}

async function update(client: Client, channelId: string, state: StatusSnapshot['state']) {
  const msg = await ensureMessage(client, channelId);
  if (!msg) return;
  warned = false;
  const ok = await msg.edit({ embeds: [buildStatusEmbed(snapshot(client, state))] }).then(
    () => true,
    () => false
  );
  // Si se borró el mensaje, en la siguiente vuelta se publica otro.
  if (!ok) message = null;
}

/**
 * Arranca el mensaje de estado si hay STATUS_CHANNEL_ID: lo publica o lo recupera, lo edita cada
 * minuto y lo marca como "Reiniciando" al apagarse.
 */
export function startStatusBoard(client: Client) {
  const channelId = process.env.STATUS_CHANNEL_ID?.trim();
  if (!channelId) return;
  if (!SNOWFLAKE_RE.test(channelId)) {
    console.warn('STATUS_CHANNEL_ID no es un id de canal válido; no se publica el estado.');
    return;
  }
  const run = () => void update(client, channelId, 'online').catch((err) => console.warn('No se pudo actualizar el estado:', (err as Error).message));
  run();
  setInterval(run, UPDATE_MS).unref();

  // pm2 manda SIGINT al reiniciar y espera un poco antes de matar el proceso: da tiempo a editar.
  let stopping = false;
  // Salida con código 0: es un apagado pedido, no una caída.
  const onStop = () => {
    if (stopping) return;
    stopping = true;
    const done = () => process.exit(0);
    setTimeout(done, SHUTDOWN_WAIT_MS).unref();
    void update(client, channelId, 'restarting').catch(() => undefined).finally(done);
  };
  process.once('SIGINT', onStop);
  process.once('SIGTERM', onStop);
}
