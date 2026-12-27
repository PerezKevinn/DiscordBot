/**
 * Vínculos entre usuarios de Discord y personajes de Albion, por servidor de Discord, y el cálculo
 * de qué roles le tocan a cada vinculado según su gremio y su alianza.
 *
 * Se guarda en data/albion/links/<guildId>.json:
 *   { links: { <userId>: AlbionLink }, sync: { lastAt, last, guildCounts } }
 * guildCounts guarda cuántos miembros tenía cada gremio en la última revisión, para detectar una
 * lista sospechosamente corta (la API a veces devuelve datos a medias) y no quitar roles por ella.
 *
 * La parte de Discord (dar y quitar roles, la revisión periódica) está en albionSync.ts.
 */
import fs from 'fs';
import path from 'path';
import { keepDamagedFile } from './damagedFiles';
import { AlbionRoleRule, AlbionSettings, GuildConfig } from '../types/ping';
import type { AlbionServer } from './albion';

const LINKS_DIR = path.join(process.cwd(), 'data', 'albion', 'links');

/** Revisiones seguidas sin el jugador en el gremio o la alianza antes de quitarle el rol. */
export const MISSES_TO_REMOVE = 2;

/** Vínculo de un usuario con su personaje. */
export interface AlbionLink {
  userId: string;
  /** Nombre visible del usuario en el servidor cuando se vinculó, para el panel. */
  userName: string;
  server: AlbionServer;
  playerId: string;
  /** Nombre del personaje; se actualiza en cada revisión. */
  name: string;
  status: 'pending' | 'verified';
  createdAt: number;
  verifiedAt?: number;
  /** Id de quien lo aprobó, 'auto' si no hacía falta aprobación o 'ticket' si venía de un ticket aceptado. */
  verifiedBy?: string;
  /** Gremio y alianza en la última consulta. */
  guildId?: string;
  guildName?: string;
  allianceId?: string;
  allianceTag?: string;
  /** Última vez que se consultó su gremio. */
  checkedAt?: number;
  /** Revisiones seguidas en las que no le tocaba cada rol: roleId -> número. */
  misses?: Record<string, number>;
  /** Mensaje de la solicitud en el canal de registro, para editarlo al decidir desde el panel. */
  review?: { channelId: string; messageId: string };
}

/** Resultado de la última revisión de roles. */
export interface SyncSummary {
  at: number;
  checked: number;
  added: number;
  removed: number;
  /** Roles que se iban a quitar y se retuvieron por ser demasiados de golpe. */
  held: number;
  /** Vínculos borrados porque el usuario ya no está en el servidor. */
  left: number;
  problems: string[];
}

interface GuildLinks {
  links: Record<string, AlbionLink>;
  sync: { lastAt?: number; last?: SyncSummary; guildCounts: Record<string, number> };
}

/** Error con un mensaje apto para mostrar al usuario tal cual. */
export class LinkError extends Error {}

/** Ajustes del vínculo del servidor (los valores por defecto si nunca se configuraron). */
export function albionSettings(config: GuildConfig): AlbionSettings {
  if (config.albion) return config.albion;
  const ticketServer = config.tickets?.albionServer;
  return {
    enabled: false,
    server: ticketServer && ticketServer !== 'ask' ? ticketServer : 'americas',
    requireApproval: true,
    setNickname: false,
    rules: [],
  };
}

// ---------- Almacenamiento ----------

const cache = new Map<string, GuildLinks>();

function filePath(guildId: string) {
  if (!/^\d{5,25}$/.test(guildId)) throw new Error(`guildId inválido: ${guildId}`);
  return path.join(LINKS_DIR, `${guildId}.json`);
}

function load(guildId: string): GuildLinks {
  const hit = cache.get(guildId);
  if (hit) return hit;
  let data: GuildLinks = { links: {}, sync: { guildCounts: {} } };
  const file = filePath(guildId);
  if (fs.existsSync(file)) {
    try {
      data = JSON.parse(fs.readFileSync(file, 'utf-8')) as GuildLinks;
      data.links ||= {};
      data.sync ||= { guildCounts: {} };
      data.sync.guildCounts ||= {};
    } catch (err) {
      keepDamagedFile(file, `vínculos de Albion de ${guildId}`, err);
    }
  }
  cache.set(guildId, data);
  return data;
}

function save(guildId: string) {
  const data = load(guildId);
  fs.mkdirSync(LINKS_DIR, { recursive: true });
  const file = filePath(guildId);
  const tmp = `${file}.tmp`;
  fs.writeFileSync(tmp, JSON.stringify(data), 'utf-8');
  fs.renameSync(tmp, file);
}

/** Vínculos del servidor, verificados primero y luego por nombre de personaje. */
export function listLinks(guildId: string): AlbionLink[] {
  return Object.values(load(guildId).links).sort(
    (a, b) => Number(b.status === 'verified') - Number(a.status === 'verified') || a.name.localeCompare(b.name)
  );
}

/** Vínculo de un usuario, si lo tiene. */
export function getLink(guildId: string, userId: string): AlbionLink | undefined {
  return load(guildId).links[userId];
}

/** Usuario que tiene vinculado ese personaje en el servidor, si lo hay. */
export function linkOfPlayer(guildId: string, server: AlbionServer, playerId: string): AlbionLink | undefined {
  return Object.values(load(guildId).links).find((l) => l.server === server && l.playerId === playerId);
}

/** Guarda un vínculo nuevo o sus cambios. */
export function saveLink(guildId: string, link: AlbionLink): void {
  load(guildId).links[link.userId] = link;
  save(guildId);
}

/** Guarda varios vínculos ya modificados en memoria (tras una revisión). */
export function saveLinks(guildId: string, links: AlbionLink[]): void {
  const data = load(guildId);
  for (const l of links) if (data.links[l.userId]) data.links[l.userId] = l;
  save(guildId);
}

/** Borra el vínculo de un usuario. Devuelve el vínculo borrado, o undefined si no tenía. */
export function deleteLink(guildId: string, userId: string): AlbionLink | undefined {
  const data = load(guildId);
  const link = data.links[userId];
  if (!link) return undefined;
  delete data.links[userId];
  save(guildId);
  return link;
}

/** Estado de la revisión de roles del servidor. */
export function syncState(guildId: string): GuildLinks['sync'] {
  return load(guildId).sync;
}

/** Guarda el resultado de una revisión y el número de miembros visto de cada gremio. */
export function saveSyncState(guildId: string, summary: SyncSummary, guildCounts: Record<string, number>): void {
  const data = load(guildId);
  data.sync = { lastAt: summary.at, last: summary, guildCounts: { ...data.sync.guildCounts, ...guildCounts } };
  save(guildId);
}

/** Libera la caché de un servidor. */
export function evictLinks(guildId: string): void {
  cache.delete(guildId);
}

/** Borra los vínculos de un servidor (retención de datos). */
export function purgeLinks(guildId: string): void {
  cache.delete(guildId);
  const file = filePath(guildId);
  if (fs.existsSync(file)) fs.unlinkSync(file);
}

// ---------- Cálculo de roles ----------

/** Gremio y alianza de un jugador, tal como se usan para decidir sus roles. */
export interface MemberState {
  guildId?: string;
  allianceId?: string;
}

/**
 * Roles de las reglas que le tocan a un jugador. Una regla de alianza se cumple si la API dice que
 * el jugador está en esa alianza o si su gremio está en la lista de gremios de la alianza (el
 * jugador a veces llega con la alianza vacía aunque su gremio tenga una).
 * @param allianceGuilds ids de los gremios de cada alianza; si falta una alianza, solo cuenta allianceId.
 */
export function desiredRoleIds(rules: AlbionRoleRule[], state: MemberState, allianceGuilds: Map<string, Set<string>> = new Map()): Set<string> {
  const out = new Set<string>();
  for (const r of rules) {
    const match =
      r.kind === 'guild'
        ? Boolean(state.guildId) && state.guildId === r.albionId
        : (Boolean(state.allianceId) && state.allianceId === r.albionId) || Boolean(state.guildId && allianceGuilds.get(r.albionId)?.has(state.guildId));
    if (match) out.add(r.roleId);
  }
  return out;
}

/** Cambios de roles de un miembro. */
export interface RolePlan {
  add: string[];
  remove: string[];
  /** Contadores de revisiones sin derecho a cada rol, para guardar en el vínculo. */
  misses: Record<string, number>;
}

/**
 * Decide qué roles dar y quitar a un miembro.
 * - Da en el acto los que le tocan y no tiene.
 * - Un rol que tiene y ya no le toca solo se quita tras MISSES_TO_REMOVE revisiones seguidas, y
 *   solo cuentan las revisiones con datos confirmados (confident). Así un fallo puntual de la API
 *   o una lista de miembros a medias no deja a nadie sin rol.
 * @param managed roles que gestiona el bot (los de las reglas); los demás no se tocan nunca.
 * @param held roles que el miembro tiene ahora.
 */
export function planRoleChanges(
  managed: Set<string>,
  desired: Set<string>,
  held: Set<string>,
  prevMisses: Record<string, number> = {},
  confident: boolean
): RolePlan {
  const add = [...desired].filter((r) => !held.has(r));
  const remove: string[] = [];
  const misses: Record<string, number> = {};
  for (const r of managed) {
    if (!held.has(r) || desired.has(r)) continue;
    const n = (prevMisses[r] ?? 0) + (confident ? 1 : 0);
    if (n >= MISSES_TO_REMOVE) remove.push(r);
    else if (n > 0) misses[r] = n;
  }
  return { add, remove, misses };
}

/**
 * Tope de roles que una revisión puede quitar de golpe: si se pasa, se retienen todos y se avisa.
 * Un gremio que de repente "pierde" a un tercio de los vinculados es más probable que sea un fallo
 * de la API que una desbandada.
 */
export function removalLimit(linkCount: number): number {
  return Math.max(3, Math.ceil(linkCount * 0.3));
}

/**
 * Indica si una lista de miembros parece incompleta frente a la revisión anterior: vacía, o con
 * menos de la mitad de los que tenía.
 */
export function looksTruncated(count: number, previous: number | undefined): boolean {
  if (count === 0) return true;
  return previous !== undefined && previous >= 6 && count < previous * 0.5;
}
