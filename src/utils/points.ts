/**
 * Puntos de actividad: al terminar una salida (GG), el Caller o un oficial reparte puntos a cada
 * participante. Los puntos solo sirven para el ranking del servidor; no se canjean por nada.
 *
 * Se guardan por servidor en data/points/<guildId>.json:
 *  - awards: un registro por actividad puntuada (su id es el del ping, así que se puede corregir)
 *    y uno por cada ajuste manual (Premium).
 *  - seasonStart y seasonName: inicio y nombre de la temporada actual (Premium); el ranking
 *    cuenta desde ahí.
 *  - seasons: temporadas terminadas, con la foto de su clasificación final. Se guarda al cerrar
 *    cada temporada porque los registros antiguos se compactan y no permitirían rehacerla.
 *  - base: totales de los registros antiguos ya compactados, para que el archivo no crezca sin límite.
 */
import crypto from 'crypto';
import fs from 'fs';
import path from 'path';
import { keepDamagedFile } from './damagedFiles';
import { ActivePing, GuildConfig, PointsSettings } from '../types/ping';
import { fromTier, getLimits } from './plans';

const POINTS_DIR = path.join(process.cwd(), 'data', 'points');
// Registros detallados por servidor; los más antiguos se resumen en `base`.
const MAX_AWARDS = 3000;
/** Valor absoluto máximo de un ajuste manual. */
export const MAX_ADJUST = 100_000;

/** Ajustes de puntos de un servidor que nunca los ha cambiado. */
export const DEFAULT_POINTS: PointsSettings = { enabled: true, defaultAward: 10, maxPerActivity: 100 };

/** Jugadores que se guardan de la clasificación final de una temporada. */
const SEASON_RANKING_KEEP = 100;
/** Temporadas terminadas que se guardan. */
const MAX_SEASONS = 50;

/** Puntos de un jugador dentro de un registro. */
export interface PointsEntry {
  userId: string;
  name: string;
  points: number;
}

/** Registro de puntos: el reparto de una actividad o un ajuste manual. */
export interface PointsAward {
  /** Id del ping si es una actividad; adj-<hex> si es un ajuste. */
  id: string;
  kind: 'activity' | 'adjust';
  title: string;
  contentName?: string;
  callerId?: string;
  /** Usuario que repartió o ajustó. */
  by: string;
  at: number;
  updatedAt?: number;
  note?: string;
  entries: PointsEntry[];
}

/** Temporada terminada, con la foto de su clasificación final. */
export interface SeasonRecord {
  /** "s1", "s2"… en orden. */
  id: string;
  name: string;
  /** Inicio; null si fue la primera y empezó con el primer registro. */
  start: number | null;
  end: number;
  /** Clasificación final (como mucho SEASON_RANKING_KEEP jugadores). */
  ranking: RankingRow[];
  /** Jugadores con puntos y total repartido en la temporada, aunque no se guarden todas las filas. */
  players: number;
  totalPoints: number;
}

interface GuildPoints {
  awards: PointsAward[];
  seasonStart?: number;
  seasonName?: string;
  seasons?: SeasonRecord[];
  base?: Record<string, { name: string; points: number; activities: number }>;
}

/** Error con un mensaje apto para mostrar al usuario tal cual. */
export class PointsError extends Error {}

const cache = new Map<string, GuildPoints>();

function filePath(guildId: string) {
  if (!/^\d{5,25}$/.test(guildId)) throw new Error(`guildId inválido: ${guildId}`);
  return path.join(POINTS_DIR, `${guildId}.json`);
}

function load(guildId: string): GuildPoints {
  const hit = cache.get(guildId);
  if (hit) return hit;
  let data: GuildPoints = { awards: [] };
  const file = filePath(guildId);
  if (fs.existsSync(file)) {
    try {
      data = JSON.parse(fs.readFileSync(file, 'utf-8')) as GuildPoints;
      data.awards ||= [];
    } catch (err) {
      keepDamagedFile(file, `puntos de ${guildId}`, err);
    }
  }
  cache.set(guildId, data);
  return data;
}

function save(guildId: string, data: GuildPoints) {
  compact(data);
  if (!fs.existsSync(POINTS_DIR)) fs.mkdirSync(POINTS_DIR, { recursive: true });
  const file = filePath(guildId);
  const tmp = `${file}.tmp`;
  fs.writeFileSync(tmp, JSON.stringify(data), 'utf-8');
  fs.renameSync(tmp, file);
}

// Resume los registros más antiguos en `base` cuando se pasa del máximo.
function compact(data: GuildPoints) {
  if (data.awards.length <= MAX_AWARDS) return;
  data.awards.sort((a, b) => a.at - b.at);
  const old = data.awards.splice(0, data.awards.length - MAX_AWARDS);
  data.base ||= {};
  for (const a of old) {
    // Lo anterior a la temporada ya no cuenta para el ranking: no hace falta conservarlo.
    if (data.seasonStart && a.at < data.seasonStart) continue;
    for (const e of a.entries) {
      const b = (data.base[e.userId] ||= { name: e.name, points: 0, activities: 0 });
      b.name = e.name;
      b.points += e.points;
      if (a.kind === 'activity') b.activities++;
    }
  }
}

/** Borra los puntos de un servidor (retención de datos). */
export function purgePoints(guildId: string) {
  cache.delete(guildId);
  const file = filePath(guildId);
  if (fs.existsSync(file)) fs.unlinkSync(file);
}

/** Libera la caché de un servidor sin tocar el archivo. */
export function evictPoints(guildId: string) {
  cache.delete(guildId);
}

/** Ajustes de puntos del servidor, completados con los valores por defecto. */
export function pointsSettings(config: GuildConfig): PointsSettings {
  return { ...DEFAULT_POINTS, ...config.points };
}

/**
 * Aplica un cambio parcial a los ajustes de puntos. No guarda la config: lo hace quien llama.
 * El reparto por defecto se recorta para no superar el máximo por actividad.
 */
export function updatePointsSettings(config: GuildConfig, patch: Partial<PointsSettings>): PointsSettings {
  const next = { ...pointsSettings(config), ...patch };
  next.defaultAward = Math.min(next.defaultAward, next.maxPerActivity);
  config.points = next;
  return next;
}

/** Jugadores que participaron en un ping: los anotados en un rol y los de la banca, no los ausentes. */
export function participantsOf(ping: ActivePing): Array<{ userId: string; name: string }> {
  const seen = new Map<string, string>();
  for (const list of Object.values(ping.roster)) for (const u of list) seen.set(u.userId, u.displayName || u.username);
  for (const u of ping.bench) if (!seen.has(u.userId)) seen.set(u.userId, u.displayName || u.username);
  return [...seen].map(([userId, name]) => ({ userId, name }));
}

/** Reparto ya guardado de una actividad, si lo hay. */
export function getActivityAward(guildId: string, pingId: string): PointsAward | undefined {
  return load(guildId).awards.find((a) => a.kind === 'activity' && a.id === pingId);
}

/**
 * Puntos que se proponen en el editor: lo ya repartido si existe y, para cada participante que no
 * esté, el valor por defecto (o 0 si se está corrigiendo un reparto anterior).
 */
export function proposedEntries(config: GuildConfig, ping: ActivePing): PointsEntry[] {
  const existing = getActivityAward(config.guildId, ping.id);
  const { defaultAward } = pointsSettings(config);
  const out: PointsEntry[] = existing ? existing.entries.map((e) => ({ ...e })) : [];
  for (const p of participantsOf(ping)) {
    if (!out.some((e) => e.userId === p.userId)) out.push({ ...p, points: existing ? 0 : defaultAward });
  }
  return out;
}

/** Lanza PointsError si en este ping no se pueden repartir puntos ahora. */
export function assertCanAward(config: GuildConfig, ping: ActivePing) {
  if (!pointsSettings(config).enabled) throw new PointsError('Los puntos están desactivados en este servidor.');
  if (ping.status === 'CANCELLED') throw new PointsError('Esta salida se canceló: no da puntos.');
  if (ping.status !== 'CLOSED') throw new PointsError('Los puntos se reparten cuando la salida termina (GG).');
}

/**
 * Guarda o corrige los puntos de una actividad. Los jugadores con 0 no se guardan y, si nadie
 * recibe puntos, se borra el registro. Los ids con formato inválido se descartan sin error.
 *
 * @returns El registro nuevo (null si se borró) y el anterior, para el log de cambios.
 */
export function setActivityAward(config: GuildConfig, ping: ActivePing, entries: PointsEntry[], byUserId: string, now = Date.now()) {
  assertCanAward(config, ping);
  const { maxPerActivity } = pointsSettings(config);
  const clean = new Map<string, PointsEntry>();
  for (const e of entries) {
    if (!/^\d{5,25}$/.test(e.userId)) continue;
    if (!Number.isInteger(e.points) || e.points < 0 || e.points > maxPerActivity) {
      throw new PointsError(`Cada jugador puede recibir de 0 a ${maxPerActivity} puntos.`);
    }
    if (e.points > 0) clean.set(e.userId, { userId: e.userId, name: e.name.slice(0, 64), points: e.points });
  }

  const data = load(config.guildId);
  const idx = data.awards.findIndex((a) => a.kind === 'activity' && a.id === ping.id);
  const previous = idx >= 0 ? data.awards[idx] : undefined;
  if (clean.size === 0) {
    if (idx >= 0) data.awards.splice(idx, 1);
    save(config.guildId, data);
    return { award: null, previous };
  }
  const award: PointsAward = {
    id: ping.id,
    kind: 'activity',
    title: ping.title.slice(0, 100),
    contentName: ping.contentName,
    callerId: ping.callerId,
    by: byUserId,
    // La fecha es la del cierre de la actividad: así una corrección no la cambia de semana.
    at: previous?.at ?? ping.closedAt ?? now,
    updatedAt: previous ? now : undefined,
    entries: [...clean.values()].sort((a, b) => b.points - a.points),
  };
  if (idx >= 0) data.awards[idx] = award;
  else data.awards.push(award);
  save(config.guildId, data);
  return { award, previous };
}

/** Ajuste manual (Premium): suma o resta puntos a un jugador. */
export function addAdjustment(config: GuildConfig, userId: string, name: string, points: number, byUserId: string, note = '', now = Date.now()) {
  if (!getLimits(config).pointsPro) throw new PointsError(`Los ajustes manuales están disponibles ${fromTier('pointsPro')}.`);
  if (!Number.isInteger(points) || points === 0 || Math.abs(points) > MAX_ADJUST) {
    throw new PointsError(`El ajuste debe ser un número entero entre -${MAX_ADJUST} y ${MAX_ADJUST}, distinto de 0.`);
  }
  const data = load(config.guildId);
  const award: PointsAward = {
    id: `adj-${crypto.randomBytes(6).toString('hex')}`,
    kind: 'adjust',
    title: 'Ajuste manual',
    by: byUserId,
    at: now,
    note: note.slice(0, 120) || undefined,
    entries: [{ userId, name: name.slice(0, 64), points }],
  };
  data.awards.push(award);
  save(config.guildId, data);
  return award;
}

/** Deshace un reparto o un ajuste. */
export function deleteAward(guildId: string, awardId: string): PointsAward {
  const data = load(guildId);
  const idx = data.awards.findIndex((a) => a.id === awardId);
  if (idx < 0) throw new PointsError('Ese registro ya no existe.');
  const [removed] = data.awards.splice(idx, 1);
  save(guildId, data);
  return removed;
}

/** Nombre de la temporada actual: el que se le puso o "Temporada N". */
export function currentSeasonName(guildId: string): string {
  const data = load(guildId);
  return data.seasonName ?? `Temporada ${(data.seasons?.length ?? 0) + 1}`;
}

/**
 * Cierra la temporada actual y empieza otra (Premium): guarda la foto de la clasificación final y
 * el ranking vuelve a cero. El historial de registros se conserva.
 * @param name nombre de la temporada nueva; sin él, "Temporada N".
 * @returns la temporada que termina.
 */
export function startSeason(config: GuildConfig, name?: string, now = Date.now()): SeasonRecord {
  if (!getLimits(config).pointsPro) throw new PointsError(`Las temporadas están disponibles ${fromTier('pointsPro')}.`);
  const data = load(config.guildId);
  const rows = ranking(config.guildId);
  const seasons = (data.seasons ||= []);
  const ended: SeasonRecord = {
    id: `s${seasons.length ? Number(seasons[seasons.length - 1].id.slice(1)) + 1 : 1}`,
    name: currentSeasonName(config.guildId),
    start: data.seasonStart ?? (data.awards.length ? Math.min(...data.awards.map((a) => a.at)) : null),
    end: now,
    ranking: rows.slice(0, SEASON_RANKING_KEEP),
    players: rows.length,
    totalPoints: rows.reduce((n, r) => n + r.points, 0),
  };
  seasons.push(ended);
  data.seasons = seasons.slice(-MAX_SEASONS);
  data.seasonStart = now;
  const clean = name?.trim().slice(0, 60);
  if (clean) data.seasonName = clean;
  else delete data.seasonName;
  delete data.base;
  save(config.guildId, data);
  return ended;
}

/** Inicio de la temporada actual, o null si nunca se ha empezado una. */
export function seasonStart(guildId: string): number | null {
  return load(guildId).seasonStart ?? null;
}

/** Temporadas terminadas, de la más reciente a la más antigua. */
export function pastSeasons(guildId: string): SeasonRecord[] {
  return [...(load(guildId).seasons ?? [])].reverse();
}

/** Una temporada terminada por id, o undefined si no existe. */
export function pastSeason(guildId: string, id: string): SeasonRecord | undefined {
  return load(guildId).seasons?.find((s) => s.id === id);
}

/** Fila del ranking. */
export interface RankingRow {
  userId: string;
  name: string;
  points: number;
  activities: number;
  rank: number;
}

/**
 * Ranking completo de la temporada actual, ordenado por puntos y, a igualdad, por actividades y
 * nombre. Los empates a puntos comparten puesto. Se muestra el nombre más reciente de cada jugador.
 */
export function ranking(guildId: string): RankingRow[] {
  const data = load(guildId);
  const from = data.seasonStart ?? 0;
  const rows = new Map<string, { name: string; nameAt: number; points: number; activities: number }>();
  if (data.base) {
    for (const [userId, b] of Object.entries(data.base)) rows.set(userId, { name: b.name, nameAt: 0, points: b.points, activities: b.activities });
  }
  for (const a of data.awards) {
    if (a.at < from) continue;
    for (const e of a.entries) {
      const r = rows.get(e.userId) ?? { name: e.name, nameAt: 0, points: 0, activities: 0 };
      r.points += e.points;
      if (a.kind === 'activity') r.activities++;
      if (a.at >= r.nameAt) {
        r.name = e.name;
        r.nameAt = a.at;
      }
      rows.set(e.userId, r);
    }
  }
  const sorted = [...rows]
    .filter(([, r]) => r.points !== 0)
    .map(([userId, r]) => ({ userId, name: r.name, points: r.points, activities: r.activities, rank: 0 }))
    .sort((a, b) => b.points - a.points || b.activities - a.activities || a.name.localeCompare(b.name));
  sorted.forEach((r, i) => {
    r.rank = i > 0 && sorted[i - 1].points === r.points ? sorted[i - 1].rank : i + 1;
  });
  return sorted;
}

/** Puntos de un jugador: puesto en la temporada actual, sus últimos movimientos y sus temporadas anteriores. */
export function playerStats(guildId: string, userId: string) {
  const row = ranking(guildId).find((r) => r.userId === userId) ?? null;
  const from = load(guildId).seasonStart ?? 0;
  const recent = load(guildId)
    .awards.filter((a) => a.at >= from && a.entries.some((e) => e.userId === userId))
    .sort((a, b) => b.at - a.at)
    .slice(0, 5)
    .map((a) => ({ id: a.id, kind: a.kind, title: a.title, at: a.at, points: a.entries.find((e) => e.userId === userId)!.points }));
  const past = pastSeasons(guildId)
    .map((s) => ({ name: s.name, row: s.ranking.find((r) => r.userId === userId) }))
    .filter((x): x is { name: string; row: RankingRow } => Boolean(x.row))
    .map((x) => ({ name: x.name, rank: x.row.rank, points: x.row.points }));
  return { row, recent, past };
}

/** Últimos registros (repartos y ajustes), del más reciente al más antiguo. */
export function recentAwards(guildId: string, limit: number): PointsAward[] {
  return [...load(guildId).awards].sort((a, b) => b.at - a.at).slice(0, limit);
}

/** Número de registros detallados guardados (sin contar los compactados en `base`). */
export function totalAwards(guildId: string): number {
  return load(guildId).awards.length;
}
