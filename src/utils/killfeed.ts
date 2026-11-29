/**
 * Feed del killboard: publica en un canal las kills y muertes de los gremios que sigue cada
 * servidor y, en Premium, las de sus jugadores vinculados que están fuera de esos gremios.
 *
 * Sondeo, cada TICK_MS:
 *  - Por cada gremio seguido se piden los últimos eventos (/events?guildId, 10 por página y, si
 *    todos son nuevos, una página más de 20). Si dos servidores siguen el mismo gremio, la petición
 *    se hace una sola vez por vuelta.
 *  - Los ids de evento crecen con el tiempo: cada fuente guarda el último id publicado y solo se
 *    publican los mayores. La primera vez que se ve una fuente solo se guarda el cursor, para no
 *    inundar el canal con el historial.
 *  - Los vinculados sueltos se consultan por turnos (sus 10 últimos kills y muertes), como mucho
 *    PLAYERS_PER_TICK por vuelta.
 *
 * Estado en data/albion/killfeed.json:
 *   { cursors: { "<guildId>|<fuente>": últimoId }, posted: { <guildId>: [ids recientes] } }
 * posted evita publicar dos veces un evento que llega por dos fuentes (p. ej. una pelea entre dos
 * gremios seguidos).
 */
import fs from 'fs';
import path from 'path';
import { AttachmentBuilder, ChannelType, Client, PermissionFlagsBits } from 'discord.js';
import { GuildConfig, KillfeedSettings } from '../types/ping';
import { AlbionServer, getGuildEvents, getPlayerEvents, KillEvent } from './albion';
import { albionSettings, listLinks } from './albionLinks';
import { ConfigManager } from './configManager';
import { getLimits } from './plans';
import { reportError } from './alerts';
import { buildKillEmbed, generateKillCard } from './killfeedCard';

const STATE_FILE = path.join(process.cwd(), 'data', 'albion', 'killfeed.json');
const TICK_MS = 3 * 60 * 1000;
const FIRST_TICK_MS = 60 * 1000;
/** Eventos que se publican como mucho por fuente y vuelta; si hay más, se publican los más nuevos. */
export const MAX_POSTS_PER_SOURCE = 8;
/** Vinculados sueltos que se consultan por vuelta en cada servidor. */
const PLAYERS_PER_TICK = 4;
/** Vinculados sueltos que se siguen como mucho por servidor. */
export const MAX_LINKED_PLAYERS = 15;
const PLAYER_EVERY_MS = 15 * 60 * 1000;
const POSTED_KEEP = 300;

/** Ajustes del feed del servidor (los valores por defecto si nunca se configuraron). */
export function killfeedSettings(config: GuildConfig): KillfeedSettings {
  return config.killfeed ?? { enabled: false, mode: 'all', minFame: 0, minIp: 0, guilds: [], linkedOnly: false, includeLinked: false };
}

// ---------- Clasificación y filtros ----------

/** Tipo de un evento para un servidor: kill de los nuestros, muerte de uno de los nuestros, o nada. */
export type EventKind = 'kill' | 'death' | null;

/** A quién sigue el servidor: ids de gremios y de jugadores vinculados. */
export interface Tracked {
  guildIds: Set<string>;
  playerIds: Set<string>;
}

/**
 * Clasifica un evento. Cuenta como kill si el asesino o alguien que participó es de los nuestros,
 * y como muerte si la víctima lo es. Una pelea interna (los dos lados son nuestros) no se publica.
 */
export function classifyEvent(e: KillEvent, t: Tracked): EventKind {
  const ours = (p: { id: string; guildId?: string }) => Boolean((p.guildId && t.guildIds.has(p.guildId)) || t.playerIds.has(p.id));
  const victim = ours(e.victim);
  const killer = ours(e.killer) || e.participants.some(ours);
  if (victim && killer) return null;
  if (victim) return 'death';
  if (killer) return 'kill';
  return null;
}

/**
 * Indica si un evento pasa los filtros del servidor.
 * @param linked ids de los jugadores vinculados, para linkedOnly.
 * @param pro el plan tiene los filtros Premium; si no, se ignoran minIp y linkedOnly.
 */
export function passesFilters(e: KillEvent, kind: Exclude<EventKind, null>, s: KillfeedSettings, linked: Set<string>, pro: boolean): boolean {
  if (s.mode === 'kills' && kind !== 'kill') return false;
  if (s.mode === 'deaths' && kind !== 'death') return false;
  if (e.fame < s.minFame) return false;
  if (pro && s.minIp > 0 && e.victim.ip < s.minIp) return false;
  if (pro && s.linkedOnly) {
    const involved = kind === 'death' ? linked.has(e.victim.id) : linked.has(e.killer.id) || e.participants.some((p) => linked.has(p.id));
    if (!involved) return false;
  }
  return true;
}

/**
 * Eventos nuevos de una fuente respecto a su cursor, del más antiguo al más nuevo, y el cursor
 * siguiente. Sin cursor previo no devuelve ninguno: solo fija el cursor en el más nuevo.
 */
export function newEvents(events: KillEvent[], cursor: number | undefined, max = MAX_POSTS_PER_SOURCE): { fresh: KillEvent[]; cursor: number } {
  const top = events.reduce((m, e) => Math.max(m, e.id), cursor ?? 0);
  if (cursor === undefined) return { fresh: [], cursor: top };
  const fresh = events.filter((e) => e.id > cursor).sort((a, b) => a.id - b.id);
  return { fresh: fresh.slice(-max), cursor: top };
}

// ---------- Estado ----------

interface State {
  cursors: Record<string, number>;
  posted: Record<string, number[]>;
}

let state: State | null = null;

function loadState(): State {
  if (state) return state;
  try {
    state = fs.existsSync(STATE_FILE) ? (JSON.parse(fs.readFileSync(STATE_FILE, 'utf-8')) as State) : { cursors: {}, posted: {} };
    state.cursors ||= {};
    state.posted ||= {};
  } catch (err) {
    console.error('Estado del killboard dañado; se empieza de cero:', err);
    state = { cursors: {}, posted: {} };
  }
  return state;
}

function saveState() {
  const s = loadState();
  try {
    fs.mkdirSync(path.dirname(STATE_FILE), { recursive: true });
    const tmp = `${STATE_FILE}.tmp`;
    fs.writeFileSync(tmp, JSON.stringify(s), 'utf-8');
    fs.renameSync(tmp, STATE_FILE);
  } catch (err) {
    console.error('No se pudo guardar el estado del killboard:', err);
  }
}

/** Borra los cursores y eventos publicados de un servidor (retención de datos o al desactivar). */
export function purgeKillfeed(guildId: string): void {
  const s = loadState();
  for (const k of Object.keys(s.cursors)) if (k.startsWith(`${guildId}|`)) delete s.cursors[k];
  delete s.posted[guildId];
  saveState();
}

// ---------- Sondeo ----------

let running = false;
// Última consulta de cada vinculado suelto: "<server>:<playerId>" -> ms. Solo en memoria.
const playerPolledAt = new Map<string, number>();

/** Gremios que sigue el servidor según su plan. */
export function activeKillfeedGuilds(config: GuildConfig) {
  return killfeedSettings(config).guilds.slice(0, getLimits(config).killfeedGuilds);
}

async function postEvent(client: Client, config: GuildConfig, s: KillfeedSettings, e: KillEvent, kind: 'kill' | 'death', pro: boolean) {
  const channelId = kind === 'death' && pro && s.deathsChannelId ? s.deathsChannelId : s.channelId;
  if (!channelId) return;
  const channel = await client.channels.fetch(channelId).catch(() => null);
  if (!channel || (channel.type !== ChannelType.GuildText && channel.type !== ChannelType.GuildAnnouncement)) return;
  const me = channel.guild.members.me;
  if (me && !channel.permissionsFor(me)?.has([PermissionFlagsBits.SendMessages, PermissionFlagsBits.EmbedLinks])) return;

  const embed = buildKillEmbed(config, e, kind);
  const files: AttachmentBuilder[] = [];
  if (pro) {
    const png = await generateKillCard(e, kind).catch(() => null);
    if (png) {
      files.push(new AttachmentBuilder(png, { name: `kill-${e.id}.png` }));
      embed.setImage(`attachment://kill-${e.id}.png`).setThumbnail(null);
    }
  }
  await channel.send({ embeds: [embed], files, allowedMentions: { parse: [] } });
}

/**
 * Publica un evento en el canal del feed sin pasar por los filtros, para probar la configuración
 * desde el panel. Lanza si no hay canal o el envío falla.
 */
export async function postTestEvent(client: Client, config: GuildConfig, e: KillEvent, kind: 'kill' | 'death') {
  const s = killfeedSettings(config);
  if (!s.channelId) throw new Error('Elige primero el canal del killboard.');
  await postEvent(client, config, s, e, kind, getLimits(config).killfeedPro);
}

async function tick(client: Client) {
  if (running) return;
  running = true;
  // Peticiones de esta vuelta compartidas entre servidores: "<server>:<guildId>:<offset>".
  const shared = new Map<string, Promise<KillEvent[]>>();
  const fetchGuild = (server: AlbionServer, id: string, offset: number, limit: number) => {
    const key = `${server}:${id}:${offset}`;
    if (!shared.has(key)) shared.set(key, getGuildEvents(server, id, offset, limit).catch(() => []));
    return shared.get(key)!;
  };
  const st = loadState();
  let changed = false;

  try {
    for (const guildId of client.guilds.cache.keys()) {
      const config = ConfigManager.peekConfig(guildId);
      const s = config ? killfeedSettings(config) : undefined;
      if (!config || !s?.enabled || !s.channelId) continue;
      const pro = getLimits(config).killfeedPro;
      const server = albionSettings(config).server;
      const guilds = activeKillfeedGuilds(config);
      const linked = listLinks(guildId).filter((l) => l.status === 'verified' && l.server === server);
      const linkedIds = new Set(linked.map((l) => l.playerId));
      const guildIds = new Set(guilds.map((g) => g.albionId));
      const loose = pro && s.includeLinked ? linked.filter((l) => !l.guildId || !guildIds.has(l.guildId)).slice(0, MAX_LINKED_PLAYERS) : [];
      const tracked: Tracked = { guildIds, playerIds: new Set(loose.map((l) => l.playerId)) };

      const candidates: KillEvent[] = [];
      for (const g of guilds) {
        const key = `${guildId}|g:${server}:${g.albionId}`;
        let events = await fetchGuild(server, g.albionId, 0, 10);
        const cursor = st.cursors[key];
        if (cursor !== undefined && events.length === 10 && events.every((e) => e.id > cursor)) {
          events = [...events, ...(await fetchGuild(server, g.albionId, 10, 20))];
        }
        if (events.length === 0) continue;
        const { fresh, cursor: next } = newEvents(events, cursor);
        st.cursors[key] = next;
        changed = true;
        candidates.push(...fresh);
      }

      const now = Date.now();
      const due = loose
        .filter((l) => now - (playerPolledAt.get(`${server}:${l.playerId}`) ?? 0) >= PLAYER_EVERY_MS)
        .slice(0, PLAYERS_PER_TICK);
      for (const l of due) {
        playerPolledAt.set(`${server}:${l.playerId}`, now);
        for (const kind of ['kills', 'deaths'] as const) {
          const key = `${guildId}|p:${server}:${l.playerId}:${kind}`;
          const events = await getPlayerEvents(server, l.playerId, kind, { background: true }).catch(() => null);
          if (!events?.length) continue;
          const { fresh, cursor } = newEvents(events, st.cursors[key]);
          st.cursors[key] = cursor;
          changed = true;
          candidates.push(...fresh);
        }
      }

      const posted = new Set(st.posted[guildId] ?? []);
      const unique = [...new Map(candidates.map((e) => [e.id, e])).values()].sort((a, b) => a.id - b.id);
      for (const e of unique) {
        if (posted.has(e.id)) continue;
        posted.add(e.id);
        const kind = classifyEvent(e, tracked);
        if (!kind || !passesFilters(e, kind, s, linkedIds, pro)) continue;
        await postEvent(client, config, s, e, kind, pro).catch((err) => console.warn(`[${guildId}] No se pudo publicar la kill ${e.id}:`, (err as Error).message));
      }
      if (unique.length) {
        st.posted[guildId] = [...posted].slice(-POSTED_KEEP);
        changed = true;
      }
    }
  } finally {
    if (changed) saveState();
    running = false;
  }
}

/** Arranca el sondeo del killboard. */
export function startKillfeed(client: Client) {
  const run = () => void tick(client).catch((err) => reportError('Killboard', err));
  setTimeout(run, FIRST_TICK_MS).unref();
  setInterval(run, TICK_MS).unref();
}
