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
 *  - /events?guildId solo trae las kills del gremio, no sus muertes. Para las muertes se mira la
 *    lista de miembros de cada gremio seguido cada MEMBERS_EVERY_MS: a quien le ha subido la fama
 *    de muertes se le piden sus 10 últimas muertes (como mucho DEATH_FETCHES_PER_TICK por vuelta y
 *    servidor de Albion). Esto se comparte entre todos los servidores de Discord.
 *  - Los vinculados sueltos se consultan por turnos (sus 10 últimos kills y muertes), como mucho
 *    PLAYERS_PER_TICK por vuelta.
 *
 * Estado en data/albion/killfeed.json:
 *   { cursors: { "<guildId>|<fuente>": últimoId }, posted: { <guildId>: [ids recientes] },
 *     battles: { <guildId>: { <battleId>: BattleRecord } } }
 * posted evita publicar dos veces un evento que llega por dos fuentes (p. ej. una pelea entre dos
 * gremios seguidos).
 *
 * Batallas: si una vuelta trae battleMinEvents o más eventos publicables de la misma batalla, en
 * vez de un mensaje por kill se publica uno de resumen, que se edita en las vueltas siguientes
 * mientras sigan llegando eventos de esa batalla.
 *
 * Con el resumen semanal activado (Premium), todas las kills y muertes (pasen o no los filtros) se
 * apuntan en killStats y el resumen sale los lunes a las 12:00 UTC. Destacados con mención,
 * batallas y resumen semanal son Premium; en Gratis se ignoran esos ajustes.
 */
import fs from 'fs';
import path from 'path';
import { AttachmentBuilder, ChannelType, Client, PermissionFlagsBits } from 'discord.js';
import { GuildConfig, KillfeedSettings } from '../types/ping';
import { AlbionServer, getGuildEvents, getGuildMembers, getPlayerEvents, KillEvent, PlayerStatus } from './albion';
import { albionSettings, listLinks } from './albionLinks';
import { ConfigManager } from './configManager';
import { getLimits } from './plans';
import { reportError } from './alerts';
import { estimateEventValue, EventValue } from './marketPrices';
import { dueWeekly, isOurs, markWeekly, purgeStats, recordStats, StatEvent, statsBetween, toStatEvent, Tracked } from './killStats';
import { buildBattleEmbed, buildKillEmbed, buildWeeklyEmbed, generateKillCard } from './killfeedCard';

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
/** Cada cuánto se revisa la lista de miembros de un gremio seguido para detectar muertes. */
const MEMBERS_EVERY_MS = 6 * 60 * 1000;
/** Miembros con muertes nuevas cuyas muertes se piden como mucho por vuelta y servidor de Albion. */
const DEATH_FETCHES_PER_TICK = 40;
/** Tiempo por vuelta para las listas de miembros y para todo el rastreo de muertes (la vuelta es de 3 min). */
const MEMBERS_BUDGET_MS = 60 * 1000;
const SCAN_BUDGET_MS = 110 * 1000;
/** Margen hacia atrás al aceptar muertes de un jugador, por si la fama llega antes que el evento. */
const DEATH_MARGIN_MS = 10 * 60 * 1000;
/** Tras cuánto sin eventos nuevos una batalla se da por terminada (los siguientes van sueltos). */
const BATTLE_IDLE_MS = 2 * 60 * 60 * 1000;
/** Eventos que se guardan como mucho por batalla. */
const BATTLE_MAX_EVENTS = 1000;

/** Ajustes del feed del servidor (los valores por defecto si nunca se configuraron). */
export function killfeedSettings(config: GuildConfig): KillfeedSettings {
  const defaults: KillfeedSettings = {
    enabled: false,
    mode: 'all',
    minFame: 0,
    minIp: 0,
    minValue: 0,
    highlightValue: 0,
    battleMinEvents: 0,
    weeklySummary: false,
    guilds: [],
    linkedOnly: false,
    includeLinked: false,
  };
  // Las configuraciones guardadas antes de añadir un ajuste no lo tienen.
  return { ...defaults, ...config.killfeed };
}

// ---------- Clasificación y filtros ----------

/** Tipo de un evento para un servidor: kill de los nuestros, muerte de uno de los nuestros, o nada. */
export type EventKind = 'kill' | 'death' | null;

export type { Tracked } from './killStats';

/**
 * Clasifica un evento. Cuenta como kill si el asesino o alguien que participó es de los nuestros,
 * y como muerte si la víctima lo es. Una pelea interna (los dos lados son nuestros) no se publica.
 */
export function classifyEvent(e: KillEvent, t: Tracked): EventKind {
  const ours = (p: { id: string; guildId?: string }) => isOurs(p, t);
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
 * Filtro de valor mínimo. Sin precios (la API del mercado falló) el evento pasa: mejor publicarlo
 * que perderlo por un servicio externo.
 */
export function passesValueFilter(value: EventValue | null, s: KillfeedSettings): boolean {
  return !(s.minValue > 0 && value && value.total < s.minValue);
}

/** Si el evento sale destacado: hay límite y el valor estimado lo alcanza. */
export function isHighlight(value: EventValue | null, s: KillfeedSettings): boolean {
  return s.highlightValue > 0 && !!value && value.total >= s.highlightValue;
}

/**
 * Separa los eventos que van en un resumen de batalla de los que se publican sueltos. Van a la
 * batalla los de una batalla que ya tiene mensaje o que reúne `min` eventos en esta vuelta.
 */
export function splitBattles<T extends { e: KillEvent }>(items: T[], min: number, open: Set<number>): { single: T[]; battles: Map<number, T[]> } {
  const single: T[] = [];
  const battles = new Map<number, T[]>();
  if (min <= 0) return { single: items, battles };
  const count = new Map<number, number>();
  for (const it of items) if (it.e.battleId) count.set(it.e.battleId, (count.get(it.e.battleId) ?? 0) + 1);
  for (const it of items) {
    const b = it.e.battleId;
    if (b && (open.has(b) || (count.get(b) ?? 0) >= min)) battles.set(b, [...(battles.get(b) ?? []), it]);
    else single.push(it);
  }
  return { single, battles };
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

/** Lo que se sabe de un miembro de un gremio seguido para detectar sus muertes. */
export interface MemberDeathState {
  /** Fama de muertes ya revisada. */
  fame: number;
  /** Última vez que se revisaron sus muertes (o que se vio por primera vez), en ms. */
  checkedAt: number;
}

/**
 * Compara la lista de miembros con lo que se sabía. Los nuevos solo se apuntan; devuelve los que
 * tienen más fama de muertes que la revisada (han muerto desde entonces), con su fama nueva.
 */
export function membersWithNewDeaths(members: PlayerStatus[], known: Map<string, MemberDeathState>, now: number): Map<string, number> {
  const died = new Map<string, number>();
  for (const m of members) {
    if (typeof m.deathFame !== 'number') continue;
    const prev = known.get(m.id);
    if (!prev) known.set(m.id, { fame: m.deathFame, checkedAt: now });
    else if (m.deathFame > prev.fame) died.set(m.id, m.deathFame);
    else if (m.deathFame < prev.fame) prev.fame = m.deathFame;
  }
  return died;
}

/** Muertes de la lista que son posteriores a la última revisión (con margen). */
export function deathsSince(events: KillEvent[], checkedAt: number, margin = DEATH_MARGIN_MS): KillEvent[] {
  return events.filter((e) => e.at > checkedAt - margin);
}

// ---------- Estado ----------

/** Resumen de batalla publicado, que se edita mientras lleguen eventos de esa batalla. */
interface BattleRecord {
  channelId: string;
  messageId?: string;
  updatedAt: number;
  events: StatEvent[];
}

interface State {
  cursors: Record<string, number>;
  posted: Record<string, number[]>;
  battles: Record<string, Record<string, BattleRecord>>;
}

let state: State | null = null;

function loadState(): State {
  if (state) return state;
  try {
    state = fs.existsSync(STATE_FILE) ? (JSON.parse(fs.readFileSync(STATE_FILE, 'utf-8')) as State) : { cursors: {}, posted: {}, battles: {} };
    state.cursors ||= {};
    state.posted ||= {};
    state.battles ||= {};
  } catch (err) {
    console.error('Estado del killboard dañado; se empieza de cero:', err);
    state = { cursors: {}, posted: {}, battles: {} };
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
  delete s.battles[guildId];
  saveState();
  purgeStats(guildId);
}

// ---------- Sondeo ----------

let running = false;
// Última consulta de cada vinculado suelto: "<server>:<playerId>" -> ms. Solo en memoria.
const playerPolledAt = new Map<string, number>();

/** Seguimiento de muertes de un gremio de Albion ("<server>:<albionGuildId>"). Solo en memoria. */
interface GuildDeathWatch {
  scannedAt: number;
  members: Map<string, MemberDeathState>;
  /** Miembros que han muerto y cuyas muertes faltan por pedir: id -> fama de muertes nueva. */
  pending: Map<string, number>;
}
const deathWatches = new Map<string, GuildDeathWatch>();

/**
 * Reparte las consultas de muertes por turnos entre gremios: una de cada uno, luego otra… Así un
 * gremio con una ZvZ no deja sin muertes a los demás. Devuelve pares [gremio, jugador].
 */
export function fairQueue(pending: Map<string, Iterable<string>>, max: number): Array<[string, string]> {
  const lists = [...pending].map(([k, ids]) => [k, [...ids]] as const);
  const out: Array<[string, string]> = [];
  for (let i = 0; out.length < max && lists.some(([, l]) => i < l.length); i++) {
    for (const [k, l] of lists) if (i < l.length && out.length < max) out.push([k, l[i]]);
  }
  return out;
}

type DeathTarget = { server: AlbionServer; albionId: string };

/**
 * Muertes nuevas de los miembros de los gremios dados, por gremio ("<server>:<albionGuildId>").
 * La primera vez que se ve un gremio solo se apunta la fama de cada miembro. Las regiones van a la
 * vez, porque cada una es una API distinta con su propia cola.
 */
async function scanGuildDeaths(targets: Map<string, DeathTarget>): Promise<Map<string, KillEvent[]>> {
  for (const k of [...deathWatches.keys()]) if (!targets.has(k)) deathWatches.delete(k);
  const byServer = new Map<AlbionServer, Array<[string, DeathTarget]>>();
  for (const t of targets) byServer.set(t[1].server, [...(byServer.get(t[1].server) ?? []), t]);
  const out = new Map<string, KillEvent[]>();
  await Promise.all([...byServer].map(([server, list]) => scanServerDeaths(server, list, out)));
  return out;
}

async function scanServerDeaths(server: AlbionServer, targets: Array<[string, DeathTarget]>, out: Map<string, KillEvent[]>) {
  const start = Date.now();
  // 1. Listas de miembros, primero las que llevan más tiempo sin mirarse.
  const due = targets
    .filter(([k]) => start - (deathWatches.get(k)?.scannedAt ?? 0) >= MEMBERS_EVERY_MS)
    .sort(([a], [b]) => (deathWatches.get(a)?.scannedAt ?? 0) - (deathWatches.get(b)?.scannedAt ?? 0));
  for (const [key, { albionId }] of due) {
    if (Date.now() - start > MEMBERS_BUDGET_MS) break;
    const members = await getGuildMembers(server, albionId).catch(() => undefined);
    if (!members) continue;
    const now = Date.now();
    const prev = deathWatches.get(key);
    const w: GuildDeathWatch = prev ?? { scannedAt: now, members: new Map(), pending: new Map() };
    w.scannedAt = now;
    const ids = new Set(members.map((m) => m.id));
    for (const id of [...w.members.keys()]) if (!ids.has(id)) w.members.delete(id);
    const died = membersWithNewDeaths(members, w.members, now);
    if (prev) for (const [id, fame] of died) w.pending.set(id, fame);
    deathWatches.set(key, w);
  }

  // 2. Muertes de quienes tienen más fama de muertes, por turnos entre gremios.
  const pending = new Map(targets.map(([k]) => [k, deathWatches.get(k)?.pending.keys() ?? []] as const));
  for (const [key, id] of fairQueue(pending, DEATH_FETCHES_PER_TICK)) {
    if (Date.now() - start > SCAN_BUDGET_MS) break; // Lo que falte queda pendiente para la vuelta siguiente.
    const list = await getPlayerEvents(server, id, 'deaths', { background: true }).catch(() => null);
    const w = deathWatches.get(key);
    if (!list || !w) continue;
    const fame = w.pending.get(id);
    const m = w.members.get(id);
    w.pending.delete(id);
    if (!m || fame === undefined) continue;
    const events = deathsSince(list, m.checkedAt);
    m.fame = fame;
    m.checkedAt = Date.now();
    if (events.length) out.set(key, [...(out.get(key) ?? []), ...events]);
  }
}

/** Gremios que sigue el servidor según su plan. */
export function activeKillfeedGuilds(config: GuildConfig) {
  return killfeedSettings(config).guilds.slice(0, getLimits(config).killfeedGuilds);
}

/** Canal de texto donde el bot puede publicar embeds, o null. */
async function sendableChannel(client: Client, channelId: string | undefined) {
  if (!channelId) return null;
  const channel = await client.channels.fetch(channelId).catch(() => null);
  if (!channel || (channel.type !== ChannelType.GuildText && channel.type !== ChannelType.GuildAnnouncement)) return null;
  const me = channel.guild.members.me;
  if (me && !channel.permissionsFor(me)?.has([PermissionFlagsBits.SendMessages, PermissionFlagsBits.EmbedLinks])) return null;
  return channel;
}

/** Añade eventos a la batalla y publica o edita su mensaje de resumen. */
async function postBattle(client: Client, config: GuildConfig, s: KillfeedSettings, server: AlbionServer, battleId: number, events: StatEvent[], record: BattleRecord | undefined): Promise<BattleRecord | null> {
  const r: BattleRecord = record ?? { channelId: s.channelId!, updatedAt: 0, events: [] };
  const seen = new Set(r.events.map((e) => e.id));
  for (const e of events) if (!seen.has(e.id)) r.events.push(e);
  r.events = r.events.slice(-BATTLE_MAX_EVENTS);
  r.updatedAt = Date.now();
  const channel = await sendableChannel(client, r.channelId);
  if (!channel) return r;
  const payload = { embeds: [buildBattleEmbed(config, battleId, server, r.events)], allowedMentions: { parse: [] as [] } };
  if (r.messageId) {
    const ok = await channel.messages.edit(r.messageId, payload).then(() => true, () => false);
    if (ok) return r;
  }
  const msg = await channel.send(payload);
  r.messageId = msg.id;
  return r;
}

/** Publica el resumen semanal si toca. */
async function postWeekly(client: Client, config: GuildConfig, s: KillfeedSettings) {
  const due = dueWeekly(config.guildId);
  if (!due) return;
  const channel = await sendableChannel(client, s.channelId);
  if (!channel) return;
  const events = statsBetween(config.guildId, due.from, due.to);
  await channel.send({ embeds: [buildWeeklyEmbed(config, events, due.from, due.to)], allowedMentions: { parse: [] } });
  markWeekly(config.guildId, due.to);
}

/** Valor estimado del evento, o null si la API de precios falla. */
function eventValue(e: KillEvent): Promise<EventValue | null> {
  return estimateEventValue(e).catch(() => null);
}

async function postEvent(client: Client, config: GuildConfig, s: KillfeedSettings, e: KillEvent, kind: 'kill' | 'death', pro: boolean, value: EventValue | null) {
  const channel = await sendableChannel(client, kind === 'death' && pro && s.deathsChannelId ? s.deathsChannelId : s.channelId);
  if (!channel) return;

  const highlight = pro && isHighlight(value, s);
  // La tarjeta va en todos los planes: el embed es corto y el detalle va en la imagen. Si la
  // tarjeta falla, se publica el embed completo.
  const me = channel.guild.members.me;
  const canAttach = !me || Boolean(channel.permissionsFor(me)?.has(PermissionFlagsBits.AttachFiles));
  const png = canAttach ? await generateKillCard(e, kind, value, highlight).catch(() => null) : null;
  const embed = buildKillEmbed(config, e, kind, value, highlight, Boolean(png));
  const files: AttachmentBuilder[] = [];
  if (png) {
    files.push(new AttachmentBuilder(png, { name: `kill-${e.id}.png` }));
    embed.setImage(`attachment://kill-${e.id}.png`);
  }
  // Solo se menciona al rol elegido en los destacados; nunca a nadie más.
  const roleId = highlight ? s.highlightRoleId : undefined;
  await channel.send({
    content: roleId ? `<@&${roleId}>` : undefined,
    embeds: [embed],
    files,
    allowedMentions: roleId ? { roles: [roleId] } : { parse: [] },
  });
}

/**
 * Publica un evento en el canal del feed sin pasar por los filtros, para probar la configuración
 * desde el panel. Lanza si no hay canal o el envío falla.
 */
export async function postTestEvent(client: Client, config: GuildConfig, e: KillEvent, kind: 'kill' | 'death') {
  const s = killfeedSettings(config);
  if (!s.channelId) throw new Error('Elige primero el canal del killboard.');
  await postEvent(client, config, s, e, kind, getLimits(config).killfeedPro, await eventValue(e));
}

/** Última vuelta del killboard terminada, para el mensaje de estado; sin valor si aún no hubo ninguna. */
let lastTickAt: number | undefined;

/** Cuándo terminó la última vuelta del killboard (solo en memoria, desde el arranque). */
export function killfeedLastTick(): number | undefined {
  return lastTickAt;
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
    // Gremios seguidos por algún servidor con el feed activo, para sacar sus muertes una sola vez.
    const deathTargets = new Map<string, { server: AlbionServer; albionId: string }>();
    for (const guildId of client.guilds.cache.keys()) {
      const config = ConfigManager.peekConfig(guildId);
      const s = config ? killfeedSettings(config) : undefined;
      if (!config || !s?.enabled || !s.channelId || s.mode === 'kills') continue;
      const server = albionSettings(config).server;
      for (const g of activeKillfeedGuilds(config)) deathTargets.set(`${server}:${g.albionId}`, { server, albionId: g.albionId });
    }
    const guildDeaths = await scanGuildDeaths(deathTargets);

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
        if (s.mode !== 'kills') candidates.push(...(guildDeaths.get(`${server}:${g.albionId}`) ?? []));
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
      const weekly = pro && s.weeklySummary;
      const ready: Array<{ e: KillEvent; kind: 'kill' | 'death'; value: EventValue | null; stat: StatEvent }> = [];
      const stats: StatEvent[] = [];
      for (const e of unique) {
        if (posted.has(e.id)) continue;
        posted.add(e.id);
        const kind = classifyEvent(e, tracked);
        if (!kind) continue;
        // Con valor para las estadísticas aunque no se publique (los precios se guardan una hora).
        const value = await eventValue(e);
        const stat = toStatEvent(e, kind, tracked, value?.total ?? 0);
        // El histórico solo se guarda si se va a usar (resumen semanal, Premium).
        if (weekly) stats.push(stat);
        if (!passesFilters(e, kind, s, linkedIds, pro) || !passesValueFilter(value, s)) continue;
        ready.push({ e, kind, value, stat });
      }
      recordStats(guildId, stats);

      // Batallas abiertas de este servidor; las que llevan tiempo sin eventos se cierran.
      const battles = (st.battles[guildId] ??= {});
      for (const [id, b] of Object.entries(battles)) if (now - b.updatedAt > BATTLE_IDLE_MS) delete battles[id];
      const { single, battles: grouped } = splitBattles(ready, pro ? s.battleMinEvents : 0, new Set(Object.keys(battles).map(Number)));
      for (const { e, kind, value } of single) {
        await postEvent(client, config, s, e, kind, pro, value).catch((err) => console.warn(`[${guildId}] No se pudo publicar la kill ${e.id}:`, (err as Error).message));
      }
      for (const [battleId, items] of grouped) {
        const r = await postBattle(client, config, s, server, battleId, items.map((i) => i.stat), battles[battleId]).catch((err) => {
          console.warn(`[${guildId}] No se pudo publicar la batalla ${battleId}:`, (err as Error).message);
          return null;
        });
        if (r) battles[battleId] = r;
      }
      if (!Object.keys(battles).length) delete st.battles[guildId];

      if (weekly) await postWeekly(client, config, s).catch((err) => console.warn(`[${guildId}] No se pudo publicar el resumen semanal:`, (err as Error).message));

      if (unique.length || grouped.size) {
        st.posted[guildId] = [...posted].slice(-POSTED_KEEP);
        changed = true;
      }
    }
  } finally {
    if (changed) saveState();
    running = false;
    lastTickAt = Date.now();
  }
}

/** Arranca el sondeo del killboard. */
export function startKillfeed(client: Client) {
  const run = () => void tick(client).catch((err) => reportError('Killboard', err));
  setTimeout(run, FIRST_TICK_MS).unref();
  setInterval(run, TICK_MS).unref();
}
