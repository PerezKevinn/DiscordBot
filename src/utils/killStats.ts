/**
 * Estadísticas del killboard: lo mínimo de cada kill y muerte de los nuestros para los resúmenes
 * de batalla y el resumen semanal, y el cálculo de esos resúmenes.
 *
 * Histórico por servidor en data/albion/killstats/<guildId>.json:
 *   { events: StatEvent[], lastWeeklyAt?: ms }
 * Se guardan KEEP_MS (algo más de un mes) y como mucho MAX_EVENTS. Se apuntan todas las kills y
 * muertes de los gremios seguidos, pasen o no los filtros del canal, para que el resumen sea completo.
 */
import fs from 'fs';
import path from 'path';
import { keepDamagedFile } from './damagedFiles';
import { KillEvent } from './albion';

const DIR = path.join(process.cwd(), 'data', 'albion', 'killstats');
const KEEP_MS = 35 * 24 * 60 * 60 * 1000;
const MAX_EVENTS = 20_000;

/** A quién sigue el servidor: ids de gremios y de jugadores sueltos. */
export interface Tracked {
  guildIds: Set<string>;
  playerIds: Set<string>;
}

/** Si un jugador del evento es de los nuestros. */
export function isOurs(p: { id: string; guildId?: string }, t: Tracked): boolean {
  return Boolean((p.guildId && t.guildIds.has(p.guildId)) || t.playerIds.has(p.id));
}

/** Lo que se guarda de cada evento para las estadísticas. */
export interface StatEvent {
  id: number;
  at: number;
  kind: 'kill' | 'death';
  fame: number;
  /** Valor estimado en plata; 0 si no se conoce. */
  value: number;
  /** Nuestro jugador: el asesino (o quien más aportó, si el asesino no es nuestro) o la víctima. */
  ourName: string;
  /** El del otro lado: la víctima en una kill y el asesino en una muerte. */
  otherName: string;
  otherGuild?: string;
  battleId?: number;
}

/** Resume un evento ya clasificado. */
export function toStatEvent(e: KillEvent, kind: 'kill' | 'death', t: Tracked, value: number): StatEvent {
  let ourName = e.victim.name;
  if (kind === 'kill') {
    const ours = isOurs(e.killer, t)
      ? e.killer
      : [...e.participants].filter((p) => isOurs(p, t)).sort((a, b) => (b.damage ?? 0) + (b.healing ?? 0) - ((a.damage ?? 0) + (a.healing ?? 0)))[0];
    ourName = ours?.name ?? e.killer.name;
  }
  const other = kind === 'kill' ? e.victim : e.killer;
  return {
    id: e.id,
    at: e.at,
    kind,
    fame: e.fame,
    value: Math.round(value),
    ourName,
    otherName: other.name,
    otherGuild: other.guildName,
    battleId: e.battleId,
  };
}

// ---------- Resúmenes ----------

/** Totales de un grupo de eventos. */
export interface StatSummary {
  kills: number;
  deaths: number;
  fameWon: number;
  fameLost: number;
  valueWon: number;
  valueLost: number;
  /** Nuestros jugadores con más kills: [nombre, kills]. */
  topKillers: Array<[string, number]>;
  /** Nuestros caídos: [nombre, muertes]. */
  fallen: Array<[string, number]>;
  /** Gremios rivales con más eventos: [gremio, eventos]. */
  rivals: Array<[string, number]>;
  bestKill?: StatEvent;
  worstDeath?: StatEvent;
}

function ranking(counts: Map<string, number>, max: number): Array<[string, number]> {
  return [...counts].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0])).slice(0, max);
}

/** Calcula los totales y rankings de un grupo de eventos. */
export function summarize(events: StatEvent[], max = 5): StatSummary {
  const killers = new Map<string, number>();
  const fallen = new Map<string, number>();
  const rivals = new Map<string, number>();
  const s: StatSummary = { kills: 0, deaths: 0, fameWon: 0, fameLost: 0, valueWon: 0, valueLost: 0, topKillers: [], fallen: [], rivals: [] };
  // El peso de un evento para elegir el mejor y el peor: la plata si se conoce, si no la fama.
  const weight = (e: StatEvent) => e.value || e.fame / 1000;
  for (const e of events) {
    if (e.otherGuild) rivals.set(e.otherGuild, (rivals.get(e.otherGuild) ?? 0) + 1);
    if (e.kind === 'kill') {
      s.kills++;
      s.fameWon += e.fame;
      s.valueWon += e.value;
      killers.set(e.ourName, (killers.get(e.ourName) ?? 0) + 1);
      if (!s.bestKill || weight(e) > weight(s.bestKill)) s.bestKill = e;
    } else {
      s.deaths++;
      s.fameLost += e.fame;
      s.valueLost += e.value;
      fallen.set(e.ourName, (fallen.get(e.ourName) ?? 0) + 1);
      if (!s.worstDeath || weight(e) > weight(s.worstDeath)) s.worstDeath = e;
    }
  }
  s.topKillers = ranking(killers, max);
  s.fallen = ranking(fallen, max);
  s.rivals = ranking(rivals, max);
  return s;
}

/** Proporción de kills por muerte, con dos decimales ("∞" sin muertes). */
export function kdRatio(kills: number, deaths: number): string {
  if (!deaths) return kills ? '∞' : '0';
  return (kills / deaths).toLocaleString('es-ES', { maximumFractionDigits: 2 });
}

// ---------- Histórico ----------

interface StatsFile {
  events: StatEvent[];
  lastWeeklyAt?: number;
}

const files = new Map<string, StatsFile>();

function fileFor(guildId: string) {
  return path.join(DIR, `${guildId.replace(/\D/g, '')}.json`);
}

function load(guildId: string): StatsFile {
  const hit = files.get(guildId);
  if (hit) return hit;
  let data: StatsFile = { events: [] };
  try {
    const f = fileFor(guildId);
    if (fs.existsSync(f)) data = JSON.parse(fs.readFileSync(f, 'utf-8')) as StatsFile;
    data.events ||= [];
  } catch (err) {
    keepDamagedFile(fileFor(guildId), `estadísticas del killboard de ${guildId}`, err);
    data = { events: [] };
  }
  files.set(guildId, data);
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
    console.error('No se pudieron guardar las estadísticas del killboard:', err);
  }
}

/** Apunta eventos en el histórico del servidor (sin repetir) y recorta los viejos. */
export function recordStats(guildId: string, events: StatEvent[], now = Date.now()): void {
  if (!events.length) return;
  const data = load(guildId);
  const seen = new Set(data.events.map((e) => e.id));
  for (const e of events) if (!seen.has(e.id)) data.events.push(e);
  data.events = data.events.filter((e) => now - e.at <= KEEP_MS).sort((a, b) => a.at - b.at).slice(-MAX_EVENTS);
  save(guildId);
}

/** Eventos del histórico entre dos instantes [from, to). */
export function statsBetween(guildId: string, from: number, to: number): StatEvent[] {
  return load(guildId).events.filter((e) => e.at >= from && e.at < to);
}

/** Borra el histórico de un servidor (retención de datos o al desactivar). */
export function purgeStats(guildId: string): void {
  files.delete(guildId);
  try {
    fs.rmSync(fileFor(guildId), { force: true });
  } catch {
    /* nada que borrar */
  }
}

// ---------- Resumen semanal ----------

const WEEK_MS = 7 * 24 * 60 * 60 * 1000;
/** Hora del resumen: lunes a las 12:00 UTC. */
const WEEKLY_HOUR_UTC = 12;

/** Último lunes a las 12:00 UTC que no sea posterior a `now`. */
export function weekBoundary(now: number): number {
  const d = new Date(now);
  const daysSinceMonday = (d.getUTCDay() + 6) % 7;
  let b = Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate() - daysSinceMonday, WEEKLY_HOUR_UTC);
  if (b > now) b -= WEEK_MS;
  return b;
}

/**
 * Si toca publicar el resumen semanal: devuelve la semana [from, to) o null. La primera vez que se
 * mira un servidor solo se apunta la semana actual, para no publicar una semana incompleta.
 */
export function dueWeekly(guildId: string, now = Date.now()): { from: number; to: number } | null {
  const data = load(guildId);
  const to = weekBoundary(now);
  if (data.lastWeeklyAt === undefined) {
    data.lastWeeklyAt = to;
    save(guildId);
    return null;
  }
  if (data.lastWeeklyAt >= to) return null;
  return { from: to - WEEK_MS, to };
}

/** Marca como publicado el resumen de la semana que acaba en `to`. */
export function markWeekly(guildId: string, to: number): void {
  load(guildId).lastWeeklyAt = to;
  save(guildId);
}
