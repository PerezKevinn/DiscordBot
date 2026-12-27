/**
 * Rutas de Albion: el mapa del mundo con las conexiones fijas del catálogo (src/data/zones.ts) más
 * las conexiones de los Caminos de Avalon que registra cada gremio con /ruta portal, que caducan
 * cuando se cierra el portal. Calcula la ruta con menos saltos entre dos zonas o hacia un destino
 * especial (el HO del gremio, el continente real, una ciudad real o Tierras Lejanas).
 *
 * Estado por servidor en data/routes/<guildId>.json:
 *   { conns: Connection[], board?: { channelId, messageId }, published: PublishedRoute[] }
 * Las conexiones caducadas se borran al leer.
 */
import fs from 'fs';
import path from 'path';
import { keepDamagedFile } from './damagedFiles';
import { ROYAL_CITIES, searchZones, STATIC_LINKS, Zone, zoneById, zoneByName } from '../data/zones';

const DIR = path.join(process.cwd(), 'data', 'routes');
/** Conexiones activas como mucho por servidor. */
export const MAX_CONNECTIONS = 300;
/** Duración máxima de un portal registrado (los de Avalon duran como mucho un día). */
export const MAX_PORTAL_MS = 24 * 60 * 60 * 1000;
/** Rutas publicadas que se siguen para marcarlas como caducadas. */
const MAX_PUBLISHED = 50;

/** Portal registrado entre dos zonas, válido hasta expiresAt. */
export interface Connection {
  id: string;
  a: string;
  b: string;
  expiresAt: number;
  addedBy: string;
  addedByName: string;
  addedAt: number;
}

/** Ruta publicada en el canal, para marcarla como caducada cuando se cierre un portal. */
export interface PublishedRoute {
  channelId: string;
  messageId: string;
  /** Cuándo se cierra el primer portal de la ruta; sin valor si solo usa conexiones fijas. */
  expiresAt?: number;
}

interface RoutesFile {
  conns: Connection[];
  board?: { channelId: string; messageId: string };
  published: PublishedRoute[];
}

// ---------- Duración ----------

/**
 * Lee una duración como la escriben los jugadores: "3h20", "3h 20m", "3:20", "45m" o "200"
 * (minutos). Devuelve milisegundos, o null si no se entiende o pasa del máximo.
 */
export function parseDuration(raw: string): number | null {
  const s = raw.trim().toLowerCase().replace(/\s+/g, '');
  let minutes: number | null = null;
  let m: RegExpExecArray | null;
  if ((m = /^(\d{1,2}):(\d{1,2})$/.exec(s))) minutes = Number(m[1]) * 60 + Number(m[2]);
  else if ((m = /^(?:(\d{1,2})h)?(?:(\d{1,3})(?:m|min)?)?$/.exec(s)) && (m[1] || m[2])) {
    minutes = Number(m[1] ?? 0) * 60 + Number(m[2] ?? 0);
  }
  if (minutes === null || minutes <= 0) return null;
  const ms = minutes * 60 * 1000;
  return ms <= MAX_PORTAL_MS ? ms : null;
}

// ---------- Registro rápido ----------

/** Zona encontrada por un nombre escrito a mano, o sugerencias si no está clara. */
export type LooseZone = { zone: Zone } | { suggestions: string[] };

/**
 * Busca una zona por un nombre escrito a mano: nombre exacto, o el único que empieza por el texto,
 * o el único que lo contiene (sin distinguir mayúsculas, tildes ni guiones). Si no hay uno claro,
 * devuelve hasta 3 sugerencias.
 */
export function resolveZoneLoose(text: string): LooseZone {
  const exact = zoneByName(text);
  if (exact) return { zone: exact };
  const found = searchZones(text, 4);
  const norm = (x: string) => x.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
  const q = norm(text);
  const starts = found.filter((z) => norm(z.name).startsWith(q));
  if (q && starts.length === 1) return { zone: starts[0] };
  // "fort ster" → "Fort Sterling" y no "Fort Sterling Portal": si el más corto es el principio de
  // todos los demás, es ese.
  if (q && starts.length > 1 && found.length === starts.length) {
    const shortest = [...starts].sort((x, y) => x.name.length - y.name.length)[0];
    if (starts.every((z) => norm(z.name).startsWith(norm(shortest.name)))) return { zone: shortest };
  }
  if (q && found.length === 1) return { zone: found[0] };
  return { suggestions: found.slice(0, 3).map((z) => z.name) };
}

/** Una línea del registro rápido ya leída: el portal, o el motivo por el que no se entiende. */
export type PortalLine = { line: string; a: Zone; b: Zone; ms: number } | { line: string; error: string };

/**
 * Lee el registro rápido de portales: una línea por portal, "Origen > Destino 3h20". Entre las
 * zonas vale ">", "->", "→", "|", "," o " - " (con espacios, porque los nombres llevan guiones).
 * Las líneas vacías se ignoran.
 */
export function parsePortalLines(text: string): PortalLine[] {
  const out: PortalLine[] = [];
  for (const raw of text.split(/\r?\n/)) {
    const line = raw.trim();
    if (!line) continue;
    // El tiempo es la última palabra, o las dos últimas si va como "3h 20m".
    const two = /^(.*\S)\s+(\d{1,2}h)\s+(\d{1,3}m(?:in)?)$/i.exec(line);
    const one = /^(.*\S)\s+(\S+)$/.exec(line);
    const m = two ? { zones: two[1], time: `${two[2]}${two[3]}` } : one ? { zones: one[1], time: one[2] } : null;
    const ms = m ? parseDuration(m.time) : null;
    if (!m || !ms) {
      out.push({ line, error: 'falta el tiempo al final (3h20, 3:20 o 45m)' });
      continue;
    }
    const parts = m.zones.split(/\s*(?:->|→|>|\||,)\s*|\s+-\s+/).filter(Boolean);
    if (parts.length !== 2) {
      out.push({ line, error: 'escribe las dos zonas separadas por ">"' });
      continue;
    }
    const [ra, rb] = parts.map(resolveZoneLoose);
    const missing = (r: LooseZone, name: string) =>
      'zone' in r ? null : `no reconozco «${name}»${r.suggestions.length ? ` (¿${r.suggestions.join(', ')}?)` : ''}`;
    const err = missing(ra, parts[0]) ?? missing(rb, parts[1]);
    if (err || !('zone' in ra) || !('zone' in rb)) {
      out.push({ line, error: err ?? 'zona no válida' });
      continue;
    }
    if (ra.zone.id === rb.zone.id) {
      out.push({ line, error: 'las dos zonas son la misma' });
      continue;
    }
    out.push({ line, a: ra.zone, b: rb.zone, ms });
  }
  return out;
}

// ---------- Destinos ----------

/** Destino especial de una ruta. */
export type SpecialTarget = 'ho' | 'royal' | 'city' | 'portal' | 'outlands';

/** Nombres de los destinos especiales para el autocompletado. */
export const SPECIAL_TARGETS: Record<SpecialTarget, string> = {
  ho: '🏠 HO del gremio',
  royal: '👑 Continente real (la zona más cercana)',
  city: '🏰 Ciudad real más cercana',
  portal: '🌀 Ciudad portal más cercana (Tierras Lejanas)',
  outlands: '⚫ Tierras Lejanas (la zona más cercana)',
};

const OUTLAND_CITIES = new Set(['Brecilien', "Arthur's Rest", "Merlyn's Rest", "Morgana's Rest"]);

/** Si una zona cumple un destino especial (sin contar el HO, que es una zona concreta). */
export function matchesTarget(z: Zone, t: Exclude<SpecialTarget, 'ho'>): boolean {
  if (t === 'city') return ROYAL_CITIES.includes(z.name);
  if (t === 'portal') return z.kind === 'city' && z.name.endsWith(' Portal');
  if (t === 'royal') return z.kind === 'blue' || z.kind === 'yellow' || z.kind === 'red' || ROYAL_CITIES.includes(z.name);
  return z.kind === 'black' || z.name.endsWith(' Portal') || OUTLAND_CITIES.has(z.name);
}

// ---------- Grafo ----------

/** Un salto de la ruta: de una zona a la siguiente, por una salida fija o por un portal registrado. */
export interface RouteStep {
  from: string;
  to: string;
  /** Portal registrado; sin valor si es una conexión fija del mapa. */
  conn?: Connection;
}

/** Ruta calculada. */
export interface Route {
  steps: RouteStep[];
  /** Cuándo se cierra el primer portal de la ruta; sin valor si solo usa conexiones fijas. */
  expiresAt?: number;
}

/** Opciones del cálculo. */
export interface RouteOptions {
  /** No pasar por zonas rojas ni negras (salvo el origen y el destino). */
  avoidDangerous?: boolean;
}

/**
 * Ruta con menos saltos de `from` a la primera zona que cumpla `isTarget`, usando las conexiones
 * fijas y los portales activos. Devuelve null si no hay camino. Entre rutas con los mismos saltos,
 * la búsqueda prefiere las conexiones fijas porque se recorren primero.
 */
export function findRoute(from: string, isTarget: (id: string) => boolean, conns: Connection[], opts: RouteOptions = {}, now = Date.now()): Route | null {
  if (isTarget(from)) return { steps: [] };
  const adj = new Map<string, Array<{ to: string; conn?: Connection }>>();
  const add = (a: string, b: string, conn?: Connection) => {
    if (!adj.has(a)) adj.set(a, []);
    adj.get(a)!.push({ to: b, conn });
  };
  for (const [a, b] of STATIC_LINKS) {
    add(a, b);
    add(b, a);
  }
  for (const c of conns) {
    if (c.expiresAt <= now) continue;
    add(c.a, c.b, c);
    add(c.b, c.a, c);
  }

  const blocked = (id: string) => {
    if (!opts.avoidDangerous || isTarget(id)) return false;
    const k = zoneById(id)?.kind;
    return k === 'red' || k === 'black';
  };
  const prev = new Map<string, { from: string; conn?: Connection }>();
  const seen = new Set([from]);
  let queue = [from];
  while (queue.length) {
    const next: string[] = [];
    for (const cur of queue) {
      for (const e of adj.get(cur) ?? []) {
        if (seen.has(e.to) || blocked(e.to)) continue;
        seen.add(e.to);
        prev.set(e.to, { from: cur, conn: e.conn });
        if (isTarget(e.to)) return buildRoute(e.to, prev);
        next.push(e.to);
      }
    }
    queue = next;
  }
  return null;
}

function buildRoute(end: string, prev: Map<string, { from: string; conn?: Connection }>): Route {
  const steps: RouteStep[] = [];
  let cur = end;
  while (prev.has(cur)) {
    const p = prev.get(cur)!;
    steps.unshift({ from: p.from, to: cur, conn: p.conn });
    cur = p.from;
  }
  const closes = steps.filter((s) => s.conn).map((s) => s.conn!.expiresAt);
  return { steps, expiresAt: closes.length ? Math.min(...closes) : undefined };
}

// ---------- Almacenamiento ----------

const files = new Map<string, RoutesFile>();

function fileFor(guildId: string) {
  return path.join(DIR, `${guildId.replace(/\D/g, '')}.json`);
}

function load(guildId: string): RoutesFile {
  let data = files.get(guildId);
  if (!data) {
    data = { conns: [], published: [] };
    try {
      const f = fileFor(guildId);
      if (fs.existsSync(f)) data = { ...data, ...(JSON.parse(fs.readFileSync(f, 'utf-8')) as RoutesFile) };
    } catch (err) {
      keepDamagedFile(fileFor(guildId), `rutas de ${guildId}`, err);
    }
    files.set(guildId, data);
  }
  return data;
}

function save(guildId: string) {
  const data = load(guildId);
  try {
    fs.mkdirSync(DIR, { recursive: true });
    const f = fileFor(guildId);
    fs.writeFileSync(`${f}.tmp`, JSON.stringify(data), 'utf-8');
    fs.renameSync(`${f}.tmp`, f);
  } catch (err) {
    console.error('No se pudieron guardar las rutas:', err);
  }
}

/** Portales activos del servidor, del que se cierra antes al que más tarda. Borra los caducados. */
export function activeConnections(guildId: string, now = Date.now()): Connection[] {
  const data = load(guildId);
  const before = data.conns.length;
  data.conns = data.conns.filter((c) => c.expiresAt > now);
  if (data.conns.length !== before) save(guildId);
  return [...data.conns].sort((a, b) => a.expiresAt - b.expiresAt);
}

/**
 * Registra un portal entre dos zonas. Si ya había uno entre ellas, se actualiza su hora de cierre.
 * Lanza si se pasa del máximo de portales activos.
 */
export function addConnection(guildId: string, c: Omit<Connection, 'id' | 'addedAt'>, now = Date.now()): Connection {
  activeConnections(guildId, now);
  const data = load(guildId);
  const existing = data.conns.find((x) => (x.a === c.a && x.b === c.b) || (x.a === c.b && x.b === c.a));
  if (existing) {
    Object.assign(existing, { expiresAt: c.expiresAt, addedBy: c.addedBy, addedByName: c.addedByName, addedAt: now });
    save(guildId);
    return existing;
  }
  if (data.conns.length >= MAX_CONNECTIONS) throw new Error(`Hay ${MAX_CONNECTIONS} portales activos, el máximo. Quita alguno con /ruta quitar.`);
  const conn: Connection = { ...c, id: `${now.toString(36)}${Math.random().toString(36).slice(2, 6)}`, addedAt: now };
  data.conns.push(conn);
  save(guildId);
  return conn;
}

/** Quita un portal por id. Devuelve el portal quitado, o null si no existía. */
export function removeConnection(guildId: string, id: string): Connection | null {
  const data = load(guildId);
  const i = data.conns.findIndex((c) => c.id === id);
  if (i < 0) return null;
  const [c] = data.conns.splice(i, 1);
  save(guildId);
  return c;
}

/** Mensaje del tablero de portales del servidor. */
export function getBoard(guildId: string): RoutesFile['board'] {
  return load(guildId).board;
}

/** Guarda (o borra, con undefined) el mensaje del tablero de portales. */
export function setBoard(guildId: string, board: RoutesFile['board']): void {
  load(guildId).board = board;
  save(guildId);
}

/** Apunta una ruta publicada para marcarla como caducada cuando se cierre su primer portal. */
export function trackPublished(guildId: string, p: PublishedRoute): void {
  const data = load(guildId);
  data.published = [...data.published, p].slice(-MAX_PUBLISHED);
  save(guildId);
}

/** Saca las rutas publicadas ya caducadas (para editarlas) y deja las demás. */
export function takeExpiredPublished(guildId: string, now = Date.now()): PublishedRoute[] {
  const data = load(guildId);
  const expired = data.published.filter((p) => p.expiresAt !== undefined && p.expiresAt <= now);
  if (!expired.length) return [];
  data.published = data.published.filter((p) => !expired.includes(p));
  save(guildId);
  return expired;
}

/** Servidores con rutas guardadas (para el repaso periódico del tablero). */
export function guildsWithRoutes(): string[] {
  try {
    return fs.existsSync(DIR) ? fs.readdirSync(DIR).filter((f) => f.endsWith('.json')).map((f) => f.slice(0, -5)) : [];
  } catch {
    return [];
  }
}

/** Borra las rutas de un servidor (retención de datos). */
export function purgeRoutes(guildId: string): void {
  files.delete(guildId);
  try {
    fs.rmSync(fileFor(guildId), { force: true });
  } catch {
    /* nada que borrar */
  }
}
