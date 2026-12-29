/**
 * Cliente de la API pública de Albion Online (gameinfo) y fichas de jugador para los tickets de
 * reclutamiento y /stats.
 *
 * La API no está documentada oficialmente ni publica límites de uso, y a veces tarda o se cuelga:
 * cada petición tiene tiempo máximo y un reintento, las respuestas se guardan en caché unos minutos
 * y como mucho hay MAX_CONCURRENT peticiones a la vez.
 *
 * La API no da el historial de gremios. Se reconstruye con dos fuentes:
 *  - los últimos kills y muertes del jugador, que guardan el gremio que tenía en ese momento;
 *  - lo que el propio bot ha visto en consultas anteriores (documento 'albion-players' de docStore, en SQLite).
 */
import { readDoc, SINGLE, writeDoc } from './docStore';
import { Lang, t } from './i18n';

/** Servidores de Albion. */
export type AlbionServer = 'americas' | 'europe' | 'asia';
export const ALBION_SERVERS: AlbionServer[] = ['americas', 'europe', 'asia'];

/** Nombre del servidor tal como se muestra. */
export const SERVER_LABEL: Record<AlbionServer, string> = {
  americas: 'América',
  europe: 'Europa',
  asia: 'Asia',
};

/** Nombre del servidor en el idioma del bot. */
export const serverLabel = (server: AlbionServer, lang: Lang): string => (server === 'asia' ? t(lang, 'Asia', 'Ásia') : SERVER_LABEL[server]);

const HOSTS: Record<AlbionServer, string> = {
  americas: 'https://gameinfo.albiononline.com/api/gameinfo',
  europe: 'https://gameinfo-ams.albiononline.com/api/gameinfo',
  asia: 'https://gameinfo-sgp.albiononline.com/api/gameinfo',
};

// Valor del parámetro server de la búsqueda de Albion Online Tools.
const AOT_SERVER: Record<AlbionServer, string> = { americas: 'west', europe: 'europe', asia: 'east' };

/** Los nombres de personaje del juego: de 3 a 16 letras o números. */
export const ALBION_NAME_RE = /^[A-Za-z0-9]{3,16}$/;

/** Ids de la API (jugadores, gremios, alianzas): base64 de URL, unos 22 caracteres. */
export const ALBION_ID_RE = /^[A-Za-z0-9_-]{10,40}$/;

const TIMEOUT_MS = 8_000;
// La búsqueda por nombre tarda más que el resto (13 s en algunas pruebas).
const SEARCH_TIMEOUT_MS = 20_000;
const CACHE_TTL_MS = 10 * 60 * 1000;
const MAX_CACHE = 500;
const MAX_CONCURRENT = 4;

/** Error con un mensaje apto para mostrar al usuario tal cual. */
export class AlbionError extends Error {}

// ---------- Peticiones ----------

let running = 0;
const waiting: Array<() => void> = [];

async function withSlot<T>(fn: () => Promise<T>): Promise<T> {
  if (running >= MAX_CONCURRENT) await new Promise<void>((r) => waiting.push(r));
  running++;
  try {
    return await fn();
  } finally {
    running--;
    waiting.shift()?.();
  }
}

// Cola de las tareas en segundo plano (revisión de roles, sondeos): una petición a la vez por
// servidor y una pausa entre peticiones, para no competir con las consultas de los usuarios ni
// acercarse a límites que la API no publica.
const BACKGROUND_GAP_MS = 1_500;
const backgroundQueue = new Map<AlbionServer, Promise<unknown>>();

function withBackgroundSlot<T>(server: AlbionServer, fn: () => Promise<T>): Promise<T> {
  const prev = backgroundQueue.get(server) ?? Promise.resolve();
  const run = () => fn().finally(() => new Promise((r) => setTimeout(r, BACKGROUND_GAP_MS)));
  const next = prev.then(run, run);
  backgroundQueue.set(server, next.catch(() => undefined));
  return next;
}

const cache = new Map<string, { at: number; data: unknown }>();

/** Última respuesta buena y último fallo de la API, por servidor, para el mensaje de estado. */
export interface AlbionHealth {
  lastOkAt?: number;
  lastFailAt?: number;
}
const health = new Map<AlbionServer, AlbionHealth>();

/** Salud reciente de la API de Albion en un servidor (solo en memoria, desde el arranque). */
export function albionHealth(server: AlbionServer): AlbionHealth {
  return { ...health.get(server) };
}

/** Opciones de una petición a la API. */
interface GetOptions {
  /** Saltarse la caché al leer (la respuesta se guarda igual, salvo con noStore). */
  fresh?: boolean;
  /** No guardar la respuesta en la caché en memoria, para respuestas grandes o de sondeos. */
  noStore?: boolean;
  /** Tiempo máximo por intento, en ms. */
  timeoutMs?: number;
  /** Ir por la cola en segundo plano. */
  background?: boolean;
}

/**
 * GET a la API con caché, tiempo máximo y un reintento.
 * @param opts true equivale a { fresh: true }, por compatibilidad con las llamadas antiguas.
 */
async function getJson<T>(server: AlbionServer, route: string, opts: boolean | GetOptions = {}): Promise<T> {
  const o: GetOptions = typeof opts === 'boolean' ? { fresh: opts } : opts;
  const url = `${HOSTS[server]}${route}`;
  const hit = cache.get(url);
  if (!o.fresh && hit && Date.now() - hit.at < CACHE_TTL_MS) return hit.data as T;

  // Cloudflare guarda respuestas de la API y, sin un parámetro distinto, Europa y Asia llegan a
  // devolver datos de horas o días atrás. Un parámetro que cambia en cada petición lo evita.
  const fetchUrl = o.fresh ? `${url}${url.includes('?') ? '&' : '?'}_=${Date.now().toString(36)}` : url;
  const doFetch = async () => {
    const res = await fetch(fetchUrl, { signal: AbortSignal.timeout(o.timeoutMs ?? TIMEOUT_MS), headers: { Accept: 'application/json' } });
    if (res.status === 404) return null;
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    return (await res.json()) as T;
  };

  let lastErr: unknown;
  for (let attempt = 0; attempt < 2; attempt++) {
    try {
      const data = o.background ? await withBackgroundSlot(server, doFetch) : await withSlot(doFetch);
      health.set(server, { ...health.get(server), lastOkAt: Date.now() });
      if (!o.noStore) {
        if (cache.size >= MAX_CACHE) cache.delete(cache.keys().next().value as string);
        cache.set(url, { at: Date.now(), data });
      }
      return data as T;
    } catch (err) {
      lastErr = err;
    }
  }
  health.set(server, { ...health.get(server), lastFailAt: Date.now() });
  console.warn(`[albion] ${url} falló:`, (lastErr as Error)?.message);
  throw new AlbionError('La API de Albion no responde ahora mismo. Inténtalo de nuevo en unos minutos.');
}

// ---------- Tipos de la API ----------

interface ApiSearchGuild {
  Id: string;
  Name: string;
  AllianceId: string;
  AllianceName: string;
}

interface ApiAlliance {
  AllianceId: string;
  AllianceName: string;
  AllianceTag: string;
  Guilds: Array<{ Id: string; Name: string }>;
  NumPlayers: number;
}

interface ApiSearchPlayer {
  Id: string;
  Name: string;
  GuildId: string;
  GuildName: string;
  AllianceName: string | null;
  KillFame: number;
  DeathFame: number;
}

interface ApiZones {
  Total: number;
  Royal: number;
  Outlands: number;
  Avalon: number;
}

interface ApiPlayer {
  Id: string;
  Name: string;
  GuildId: string;
  GuildName: string;
  AllianceId: string;
  AllianceName: string | null;
  AllianceTag: string;
  KillFame: number;
  DeathFame: number;
  FameRatio: number;
  LifetimeStatistics?: {
    PvE?: { Total: number; Royal: number; Outlands: number; Avalon: number; Hellgate: number; CorruptedDungeon: number; Mists: number };
    Gathering?: { Fiber: ApiZones; Hide: ApiZones; Ore: ApiZones; Rock: ApiZones; Wood: ApiZones; All: ApiZones };
    Crafting?: ApiZones;
    CrystalLeague?: number;
    FishingFame?: number;
    FarmingFame?: number;
    Timestamp?: string;
  };
}

interface ApiGuild {
  Id: string;
  Name: string;
  AllianceId: string | null;
  AllianceTag: string | null;
  AllianceName: string | null;
  MemberCount: number;
}

export interface ApiItem {
  Type: string;
  Count: number;
  Quality: number;
}

interface ApiEventSide {
  Id: string;
  Name: string;
  GuildId: string;
  GuildName: string;
  AllianceId: string;
  AllianceName: string;
  AllianceTag: string;
  AverageItemPower: number;
  Equipment?: Record<string, ApiItem | null>;
  Inventory?: Array<ApiItem | null>;
  DamageDone?: number;
  SupportHealingDone?: number;
}

interface ApiEvent {
  EventId: number;
  TimeStamp: string;
  Killer: ApiEventSide;
  Victim: ApiEventSide;
  TotalVictimKillFame: number;
  Participants?: ApiEventSide[];
  GroupMembers?: ApiEventSide[];
  numberOfParticipants?: number;
  groupMemberCount?: number;
  BattleId?: number;
  KillArea?: string;
}

// ---------- Búsqueda ----------

/** Resultado de buscar un nombre. */
export interface PlayerMatch {
  id: string;
  name: string;
  guildName: string;
  killFame: number;
}

/**
 * Busca jugadores por nombre. Si hay uno que se llama exactamente así (sin distinguir mayúsculas),
 * lo pone primero. Devuelve como mucho 25, el máximo de un menú de Discord.
 */
export async function searchPlayers(server: AlbionServer, name: string): Promise<PlayerMatch[]> {
  if (!ALBION_NAME_RE.test(name)) throw new AlbionError('Los nombres de Albion tienen de 3 a 16 letras o números, sin espacios.');
  const data = await getJson<{ players?: ApiSearchPlayer[] } | null>(server, `/search?q=${encodeURIComponent(name)}`, { timeoutMs: SEARCH_TIMEOUT_MS });
  const players = (data?.players ?? []).map((p) => ({ id: p.Id, name: p.Name, guildName: p.GuildName || '', killFame: p.KillFame || 0 }));
  const lower = name.toLowerCase();
  players.sort((a, b) => Number(b.name.toLowerCase() === lower) - Number(a.name.toLowerCase() === lower) || b.killFame - a.killFame);
  return players.slice(0, 25);
}

/** Coincidencia exacta del nombre, si la hay. */
export function exactMatch(matches: PlayerMatch[], name: string): PlayerMatch | undefined {
  return matches.find((m) => m.name.toLowerCase() === name.toLowerCase());
}

// ---------- Gremios, alianzas y estado de un jugador ----------

/** Gremio encontrado al buscar por nombre. */
export interface GuildMatch {
  id: string;
  name: string;
  allianceId?: string;
}

/** Busca gremios por nombre, con las coincidencias exactas primero. Como mucho 25. */
export async function searchGuilds(server: AlbionServer, query: string): Promise<GuildMatch[]> {
  const q = query.trim();
  if (q.length < 2 || q.length > 40) throw new AlbionError('Escribe de 2 a 40 caracteres para buscar el gremio.');
  const data = await getJson<{ guilds?: ApiSearchGuild[] } | null>(server, `/search?q=${encodeURIComponent(q)}`, { timeoutMs: SEARCH_TIMEOUT_MS });
  const lower = q.toLowerCase();
  return (data?.guilds ?? [])
    .map((g) => ({ id: g.Id, name: g.Name, allianceId: g.AllianceId || undefined }))
    .sort((a, b) => Number(b.name.toLowerCase() === lower) - Number(a.name.toLowerCase() === lower))
    .slice(0, 25);
}

/** Datos básicos de un gremio. */
export interface GuildInfo {
  id: string;
  name: string;
  allianceId?: string;
  allianceTag?: string;
  allianceName?: string;
  memberCount: number;
}

/** Datos de un gremio, o null si no existe. */
export async function getGuildInfo(server: AlbionServer, guildId: string): Promise<GuildInfo | null> {
  if (!ALBION_ID_RE.test(guildId)) throw new AlbionError('Gremio no válido.');
  const g = await getJson<ApiGuild | null>(server, `/guilds/${guildId}`);
  if (!g) return null;
  return {
    id: g.Id,
    name: g.Name,
    allianceId: g.AllianceId || undefined,
    allianceTag: g.AllianceTag || undefined,
    allianceName: g.AllianceName || undefined,
    memberCount: g.MemberCount || 0,
  };
}

/** Datos básicos de una alianza y los ids de sus gremios. */
export interface AllianceInfo {
  id: string;
  name: string;
  tag: string;
  guildIds: string[];
  players: number;
}

/**
 * Datos de una alianza, o null si no existe.
 * @param opts background para la revisión de roles: va por la cola lenta y no usa la caché.
 */
export async function getAllianceInfo(server: AlbionServer, allianceId: string, opts: { background?: boolean } = {}): Promise<AllianceInfo | null> {
  if (!ALBION_ID_RE.test(allianceId)) throw new AlbionError('Alianza no válida.');
  const a = await getJson<ApiAlliance | null>(server, `/alliances/${allianceId}`, opts.background ? { fresh: true, background: true } : {});
  if (!a) return null;
  return { id: a.AllianceId, name: a.AllianceName, tag: a.AllianceTag, guildIds: (a.Guilds ?? []).map((g) => g.Id), players: a.NumPlayers || 0 };
}

/** Gremio y alianza actuales de un jugador. */
export interface PlayerStatus {
  id: string;
  name: string;
  guildId?: string;
  guildName?: string;
  allianceId?: string;
  allianceTag?: string;
  /** Fama acumulada por muertes; sube cada vez que el jugador muere en PvP. */
  deathFame?: number;
}

/**
 * Miembros actuales de un gremio, o null si el gremio no existe. Esta ruta tarda bastante (más de
 * 20 s con 26 miembros en las pruebas), por eso tiene un tiempo máximo propio. Siempre pide datos
 * frescos y no se guarda en la caché.
 */
export async function getGuildMembers(server: AlbionServer, guildId: string): Promise<PlayerStatus[] | null> {
  if (!ALBION_ID_RE.test(guildId)) throw new AlbionError('Gremio no válido.');
  const list = await getJson<ApiPlayer[] | null>(server, `/guilds/${guildId}/members`, { fresh: true, noStore: true, background: true, timeoutMs: 45_000 });
  if (!list) return null;
  return list.map(toStatus);
}

/**
 * Gremio y alianza actuales de un jugador, o null si ya no existe.
 * @param opts background para la revisión de roles (cola lenta y datos frescos).
 */
export async function getPlayerStatus(server: AlbionServer, playerId: string, opts: { background?: boolean; fresh?: boolean } = {}): Promise<PlayerStatus | null> {
  if (!ALBION_ID_RE.test(playerId)) throw new AlbionError('Jugador no válido.');
  const p = await getJson<ApiPlayer | null>(server, `/players/${playerId}`, opts.background ? { fresh: true, background: true, noStore: true } : { fresh: opts.fresh });
  return p ? toStatus(p) : null;
}

function toStatus(p: ApiPlayer): PlayerStatus {
  return {
    id: p.Id,
    name: p.Name,
    guildId: p.GuildId || undefined,
    guildName: p.GuildName || undefined,
    allianceId: p.AllianceId || undefined,
    allianceTag: p.AllianceTag || undefined,
    deathFame: typeof p.DeathFame === 'number' ? p.DeathFame : undefined,
  };
}

// ---------- Eventos del killboard ----------

/** Hueco del equipo en un evento, con los nombres de la API. */
export type EventSlot = 'MainHand' | 'OffHand' | 'Head' | 'Armor' | 'Shoes' | 'Bag' | 'Cape' | 'Mount' | 'Potion' | 'Food';
/** Huecos del equipo en el orden en que se dibujan. */
export const EVENT_SLOTS: EventSlot[] = ['MainHand', 'OffHand', 'Head', 'Armor', 'Shoes', 'Cape', 'Bag', 'Mount', 'Potion', 'Food'];

/** Ítem de un evento: id completo de la API (T8_MAIN_SWORD@2) y calidad (1 normal a 5 obra maestra). */
export interface EventItem {
  type: string;
  quality: number;
  count: number;
}

/** Uno de los lados de un evento: asesino, víctima o participante. */
export interface EventPlayer {
  id: string;
  name: string;
  guildId?: string;
  guildName?: string;
  allianceId?: string;
  allianceTag?: string;
  /** IP media del equipo. */
  ip: number;
  equipment: Partial<Record<EventSlot, EventItem>>;
  damage?: number;
  healing?: number;
}

/** Kill o muerte del killboard, ya normalizada. */
export interface KillEvent {
  id: number;
  server: AlbionServer;
  at: number;
  /** Fama que dio la víctima. */
  fame: number;
  killer: EventPlayer;
  victim: EventPlayer;
  /** Quienes hicieron daño o curaron, incluido el asesino. */
  participants: EventPlayer[];
  groupSize: number;
  /** Ítems que llevaba la víctima en la bolsa (sin el equipo puesto). */
  inventoryCount: number;
  /** Lo que llevaba la víctima en la bolsa, con los montones iguales juntados. */
  inventory: EventItem[];
  /** Zona general de la API (OPEN_WORLD…). La API no da el mapa concreto. */
  area?: string;
  /** Batalla a la que pertenece, si la API lo agrupa en una (sin valor en las kills sueltas). */
  battleId?: number;
}

function toEventPlayer(s: ApiEventSide): EventPlayer {
  const equipment: EventPlayer['equipment'] = {};
  for (const slot of EVENT_SLOTS) {
    const it = s.Equipment?.[slot];
    if (it?.Type) equipment[slot] = { type: it.Type, quality: it.Quality || 1, count: it.Count || 1 };
  }
  return {
    id: s.Id,
    name: s.Name,
    guildId: s.GuildId || undefined,
    guildName: s.GuildName || undefined,
    allianceId: s.AllianceId || undefined,
    allianceTag: s.AllianceTag || undefined,
    ip: Math.round(s.AverageItemPower || 0),
    equipment,
    damage: s.DamageDone,
    healing: s.SupportHealingDone,
  };
}

/** Inventario de la API sin huecos vacíos y con los montones del mismo ítem y calidad juntados. */
export function toInventory(list: Array<ApiItem | null> | undefined): EventItem[] {
  const byKey = new Map<string, EventItem>();
  for (const it of list ?? []) {
    if (!it?.Type) continue;
    const quality = it.Quality || 1;
    const key = `${it.Type}|${quality}`;
    const prev = byKey.get(key);
    if (prev) prev.count += it.Count || 1;
    else byKey.set(key, { type: it.Type, quality, count: it.Count || 1 });
  }
  return [...byKey.values()];
}

/** Convierte un evento de la API. Devuelve null si le faltan datos básicos. */
export function toKillEvent(server: AlbionServer, e: ApiEvent): KillEvent | null {
  const at = Date.parse(e.TimeStamp);
  if (!e?.EventId || !e.Killer?.Id || !e.Victim?.Id || Number.isNaN(at)) return null;
  return {
    id: e.EventId,
    server,
    at,
    fame: e.TotalVictimKillFame || 0,
    killer: toEventPlayer(e.Killer),
    victim: toEventPlayer(e.Victim),
    participants: (e.Participants ?? []).map(toEventPlayer),
    groupSize: e.groupMemberCount || e.GroupMembers?.length || 1,
    inventoryCount: (e.Victim.Inventory ?? []).filter(Boolean).length,
    inventory: toInventory(e.Victim.Inventory),
    area: e.KillArea || undefined,
    // En las kills sueltas la API pone como batalla el propio evento.
    battleId: e.BattleId && e.BattleId !== e.EventId ? e.BattleId : undefined,
  };
}

/**
 * Kills recientes de un gremio, de la más nueva a la más antigua. La API da como mucho
 * 51 por página y un desplazamiento de 1000. Cada evento pesa unos 20 KB, así que se piden pocos y
 * nunca se guardan en la caché. Por defecto van por la cola en segundo plano (sondeos del killboard);
 * una consulta de un usuario (/rival) pasa background: false.
 *
 * Ojo: la API solo devuelve los eventos en los que el gremio mata (asesino o participantes), no
 * las muertes de sus miembros. Las muertes se sacan de /players/{id}/deaths (ver killfeed.ts).
 */
export async function getGuildEvents(
  server: AlbionServer,
  guildId: string,
  offset = 0,
  limit = 10,
  opts: { background?: boolean } = {}
): Promise<KillEvent[]> {
  if (!ALBION_ID_RE.test(guildId)) throw new AlbionError('Gremio no válido.');
  const lim = Math.min(Math.max(1, Math.trunc(limit)), 51);
  const off = Math.min(Math.max(0, Math.trunc(offset)), 1000);
  const list = await getJson<ApiEvent[] | null>(server, `/events?guildId=${guildId}&limit=${lim}&offset=${off}`, {
    fresh: true,
    noStore: true,
    background: opts.background ?? true,
    timeoutMs: 30_000,
  });
  return (list ?? []).map((e) => toKillEvent(server, e)).filter((e): e is KillEvent => e !== null);
}

/**
 * Últimos 10 kills o muertes de un jugador, del más nuevo al más antiguo.
 * @param opts background para los sondeos (cola lenta).
 */
export async function getPlayerEvents(server: AlbionServer, playerId: string, kind: 'kills' | 'deaths', opts: { background?: boolean } = {}): Promise<KillEvent[]> {
  if (!ALBION_ID_RE.test(playerId)) throw new AlbionError('Jugador no válido.');
  const list = await getJson<ApiEvent[] | null>(server, `/players/${playerId}/${kind}`, { fresh: true, noStore: true, background: opts.background, timeoutMs: 30_000 });
  return (list ?? []).map((e) => toKillEvent(server, e)).filter((e): e is KillEvent => e !== null);
}

/** Un evento por su id, o null si no existe. */
export async function getKillEvent(server: AlbionServer, eventId: number): Promise<KillEvent | null> {
  if (!Number.isSafeInteger(eventId) || eventId <= 0) throw new AlbionError('Evento no válido.');
  const e = await getJson<ApiEvent | null>(server, `/events/${eventId}`, { timeoutMs: 15_000 });
  return e ? toKillEvent(server, e) : null;
}

/** Tier y encantamiento de un id de la API: T8_MAIN_SWORD@2 → "8.2"; sin tier, cadena vacía. */
export function itemTierLabel(type: string): string {
  const m = /^T(\d+)_.*?(?:@(\d+))?$/.exec(type);
  if (!m) return '';
  return `${m[1]}.${m[2] ?? '0'}`;
}

/** Enlace a una batalla en el killboard oficial. */
export function killboardBattleUrl(battleId: number): string {
  return `https://albiononline.com/killboard/battles/${battleId}`;
}

/** Enlace al evento en el killboard oficial (abre en América; en EU y Asia hay que cambiar el servidor). */
export function killboardEventUrl(eventId: number): string {
  return `https://albiononline.com/killboard/kill/${eventId}`;
}

// ---------- Ficha ----------

/** Gremio en el que se ha visto al jugador y cuándo. */
export interface GuildStint {
  guildId: string;
  name: string;
  allianceName?: string;
  firstSeen: number;
  lastSeen: number;
}

/** Ficha completa de un jugador. */
export interface PlayerProfile {
  server: AlbionServer;
  id: string;
  name: string;
  guild?: { id: string; name: string; allianceTag?: string; allianceName?: string; members?: number };
  pvp: { killFame: number; deathFame: number; ratio: number };
  pve: { total: number; royal: number; outlands: number; avalon: number; hellgate: number; corrupted: number; mists: number };
  gathering: { total: number; fiber: number; hide: number; ore: number; rock: number; wood: number };
  crafting: number;
  fishing: number;
  farming: number;
  crystalLeague: number;
  /** Momento de los datos según la API. */
  updatedAt?: number;
  /** Gremios anteriores (sin el actual), del más reciente al más antiguo. */
  pastGuilds: GuildStint[];
  links: Array<{ label: string; url: string }>;
}

/**
 * Pide la ficha de un jugador: datos, gremio actual (para completar la alianza, que el jugador a
 * veces trae vacía) y sus últimos kills y muertes para sacar los gremios anteriores.
 * @param fresh true para saltarse la caché (botón Actualizar).
 * @param history false para no pedir ni guardar los gremios anteriores (la demo de la web).
 */
export async function getPlayerProfile(server: AlbionServer, playerId: string, fresh = false, history = true): Promise<PlayerProfile> {
  if (!ALBION_ID_RE.test(playerId)) throw new AlbionError('Jugador no válido.');
  const p = await getJson<ApiPlayer | null>(server, `/players/${playerId}`, fresh);
  if (!p) throw new AlbionError('Ese jugador ya no existe en la API de Albion.');

  // Si fallan, la ficha sale igual: el gremio y el historial son un extra.
  const [guild, kills, deaths] = await Promise.all([
    p.GuildId ? getJson<ApiGuild | null>(server, `/guilds/${p.GuildId}`, fresh).catch(() => null) : Promise.resolve(null),
    history ? getJson<ApiEvent[] | null>(server, `/players/${playerId}/kills`, fresh).catch(() => null) : null,
    history ? getJson<ApiEvent[] | null>(server, `/players/${playerId}/deaths`, fresh).catch(() => null) : null,
  ]);

  const s = p.LifetimeStatistics ?? {};
  const pve = s.PvE;
  const g = s.Gathering;
  const updatedAt = s.Timestamp ? Date.parse(s.Timestamp) : undefined;

  // Gremios vistos en los eventos, más los que el bot ya tenía guardados.
  const seen: GuildStint[] = [];
  for (const e of kills ?? []) seen.push(...stintFromEvent(e.Killer, e.TimeStamp));
  for (const e of deaths ?? []) seen.push(...stintFromEvent(e.Victim, e.TimeStamp));
  if (p.GuildId) {
    const now = Date.now();
    seen.push({ guildId: p.GuildId, name: p.GuildName, allianceName: guild?.AllianceName ?? undefined, firstSeen: now, lastSeen: now });
  }
  const stints = history ? recordHistory(server, p.Id, p.Name, seen) : [];

  return {
    server,
    id: p.Id,
    name: p.Name,
    guild: p.GuildId
      ? {
          id: p.GuildId,
          name: p.GuildName,
          allianceTag: p.AllianceTag || guild?.AllianceTag || undefined,
          allianceName: p.AllianceName || guild?.AllianceName || undefined,
          members: guild?.MemberCount,
        }
      : undefined,
    pvp: { killFame: p.KillFame || 0, deathFame: p.DeathFame || 0, ratio: p.FameRatio || 0 },
    pve: {
      total: pve?.Total ?? 0,
      royal: pve?.Royal ?? 0,
      outlands: pve?.Outlands ?? 0,
      avalon: pve?.Avalon ?? 0,
      hellgate: pve?.Hellgate ?? 0,
      corrupted: pve?.CorruptedDungeon ?? 0,
      mists: pve?.Mists ?? 0,
    },
    gathering: {
      total: g?.All?.Total ?? 0,
      fiber: g?.Fiber?.Total ?? 0,
      hide: g?.Hide?.Total ?? 0,
      ore: g?.Ore?.Total ?? 0,
      rock: g?.Rock?.Total ?? 0,
      wood: g?.Wood?.Total ?? 0,
    },
    crafting: s.Crafting?.Total ?? 0,
    fishing: s.FishingFame ?? 0,
    farming: s.FarmingFame ?? 0,
    crystalLeague: s.CrystalLeague ?? 0,
    updatedAt: updatedAt && !Number.isNaN(updatedAt) ? updatedAt : undefined,
    pastGuilds: stints.filter((h) => h.guildId !== p.GuildId).sort((a, b) => b.lastSeen - a.lastSeen),
    links: profileLinks(server, p.Id, p.Name),
  };
}

function stintFromEvent(side: ApiEventSide | undefined, timestamp: string): GuildStint[] {
  const at = Date.parse(timestamp);
  if (!side?.GuildId || Number.isNaN(at)) return [];
  return [{ guildId: side.GuildId, name: side.GuildName, allianceName: side.AllianceName || undefined, firstSeen: at, lastSeen: at }];
}

/**
 * Enlaces a perfiles externos. Solo se enlaza, nunca se leen sus páginas. El killboard oficial
 * abre en América; en Europa y Asia hay que cambiar el servidor arriba a la derecha.
 */
export function profileLinks(server: AlbionServer, id: string, name: string): Array<{ label: string; url: string }> {
  return [
    { label: server === 'americas' ? 'Killboard oficial' : `Killboard oficial (elige ${SERVER_LABEL[server]})`, url: `https://albiononline.com/killboard/player/${id}` },
    {
      label: 'Albion Online Tools',
      url: `https://albiononlinetools.com/player/player-search.php?playerName=${encodeURIComponent(name)}&server=${AOT_SERVER[server]}`,
    },
  ];
}

// ---------- Historial propio de gremios ----------

/** Jugadores guardados como máximo; al pasarse se borran los consultados hace más tiempo. */
const MAX_PLAYERS = 20_000;
const MAX_STINTS = 15;

interface StoredPlayer {
  name: string;
  checkedAt: number;
  guilds: GuildStint[];
}

let history: Record<string, StoredPlayer> | null = null;
let saveTimer: NodeJS.Timeout | null = null;

function loadHistory(): Record<string, StoredPlayer> {
  if (history) return history;
  try {
    history = readDoc<Record<string, StoredPlayer>>('albion-players') ?? {};
  } catch (err) {
    console.error('Historial de jugadores de Albion dañado; se empieza de cero:', err);
    history = {};
  }
  return history;
}

// Se guarda como mucho una vez cada 5 s: varias consultas seguidas no reescriben el historial cada vez.
function scheduleSave() {
  if (saveTimer) return;
  saveTimer = setTimeout(() => {
    saveTimer = null;
    const data = loadHistory();
    const keys = Object.keys(data);
    if (keys.length > MAX_PLAYERS) {
      keys.sort((a, b) => data[a].checkedAt - data[b].checkedAt);
      for (const k of keys.slice(0, keys.length - MAX_PLAYERS)) delete data[k];
    }
    try {
      writeDoc('albion-players', SINGLE, data);
    } catch (err) {
      console.error('No se pudo guardar el historial de jugadores de Albion:', err);
    }
  }, 5_000);
  saveTimer.unref();
}

/** Junta los gremios vistos ahora con los guardados y devuelve el historial completo. */
function recordHistory(server: AlbionServer, playerId: string, name: string, seen: GuildStint[]): GuildStint[] {
  const data = loadHistory();
  const key = `${server}:${playerId}`;
  const entry = (data[key] ||= { name, checkedAt: 0, guilds: [] });
  entry.name = name;
  entry.checkedAt = Date.now();
  for (const s of seen) {
    const prev = entry.guilds.find((g) => g.guildId === s.guildId);
    if (prev) {
      prev.name = s.name || prev.name;
      prev.allianceName = s.allianceName ?? prev.allianceName;
      prev.firstSeen = Math.min(prev.firstSeen, s.firstSeen);
      prev.lastSeen = Math.max(prev.lastSeen, s.lastSeen);
    } else {
      entry.guilds.push({ ...s });
    }
  }
  entry.guilds.sort((a, b) => b.lastSeen - a.lastSeen);
  entry.guilds = entry.guilds.slice(0, MAX_STINTS);
  scheduleSave();
  return entry.guilds.map((g) => ({ ...g }));
}

// ---------- Formato ----------

/** Cifra abreviada en español: 243,8 M, 204,7 K, 1,2 B. */
export function shortNumber(n: number): string {
  const fmt = (v: number) => v.toLocaleString('es-ES', { maximumFractionDigits: v < 10 ? 2 : 1 });
  if (n >= 1e9) return `${fmt(n / 1e9)} B`;
  if (n >= 1e6) return `${fmt(n / 1e6)} M`;
  if (n >= 1e3) return `${fmt(n / 1e3)} K`;
  return String(Math.round(n));
}
