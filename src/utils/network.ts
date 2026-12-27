/**
 * Red de gremios MassUp: un tablón compartido entre los servidores que usan el bot. Un servidor
 * publica un anuncio (busca mercenarios, ofrece mercenarios, alianza o NAP, reclutamiento) y le
 * llega al canal de la red de los demás servidores del mismo servidor de Albion que reciben ese tipo.
 *
 * Tablas de SQLite (esquema v3 en db.ts):
 *   network_posts       un anuncio por fila (estado, caducidad y el texto en data)
 *   network_deliveries  el mensaje que se publicó en cada servidor, para editarlo al cerrar o caducar
 *   network_reports     reportes de los usuarios, uno por usuario y anuncio
 *   network_interest    quién pulsó «Me interesa», uno por usuario y anuncio
 * Los servidores vetados por el dueño del bot están en network_bans.
 *
 * Aquí solo hay datos y texto; la parte de Discord está en handlers/networkHandler.ts.
 */
import crypto from 'crypto';
import type { AlbionServer } from './albion';
import type { PlanTier } from '../types/ping';
import { getDb, transaction } from './db';

import type { NetworkKind, NetworkSettings } from '../types/ping';
export type { NetworkKind, NetworkSettings } from '../types/ping';

export const NETWORK_KINDS: NetworkKind[] = ['mercs_wanted', 'mercs_offer', 'alliance', 'recruit'];

export const KIND_INFO: Record<NetworkKind, { emoji: string; label: string }> = {
  mercs_wanted: { emoji: '🗡️', label: 'Busca mercenarios' },
  mercs_offer: { emoji: '🛡️', label: 'Ofrece mercenarios' },
  alliance: { emoji: '🤝', label: 'Alianza o NAP' },
  recruit: { emoji: '📯', label: 'Reclutamiento' },
};

/** Anuncios abiertos a la vez por servidor, según el plan. */
export const NETWORK_POST_LIMITS: Record<PlanTier, number> = { free: 1, adept: 2, master: 3, elder: 5 };
/** Cuánto dura un anuncio abierto. */
export const POST_TTL_MS = 24 * 60 * 60 * 1000;
/** Tras cuánto se borran de la base los anuncios cerrados, caducados o quitados. */
export const KEEP_CLOSED_MS = 7 * 24 * 60 * 60 * 1000;
/** Servidores distintos que tienen que reportar un anuncio para que se quite solo. */
export const REPORTS_TO_HIDE = 3;

export type PostStatus = 'open' | 'closed' | 'expired' | 'removed';

/** Lo que escribe quien publica. */
export interface PostContent {
  message: string;
  when?: string;
  minIp?: number;
  slots?: number;
  pay?: string;
}

export interface NetworkPost extends PostContent {
  id: string;
  guildId: string;
  /** Nombre del servidor de Discord y del gremio al publicar. */
  guildName: string;
  guildIcon?: string;
  authorId: string;
  authorTag: string;
  kind: NetworkKind;
  server: AlbionServer;
  status: PostStatus;
  createdAt: number;
  expiresAt: number;
}

export interface Delivery {
  postId: string;
  guildId: string;
  channelId: string;
  messageId: string;
}

// ---------- Texto ----------

const URL_RE = /\b(?:https?:\/\/|www\.)\S+/gi;
const INVITE_RE = /\b(?:discord(?:app)?\.(?:gg|com\/invite)|dsc\.gg)\/\S+/gi;

/**
 * Limpia el texto de un anuncio: sin enlaces ni invitaciones (el contacto va por el bot), sin
 * menciones que avisen a nadie y sin caracteres invisibles. Mantiene los saltos de línea.
 */
export function cleanPostText(raw: string, max: number): string {
  return raw
    .replace(/[\u200B-\u200F\u202A-\u202E\u2060-\u2064\uFEFF]/g, '')
    .replace(INVITE_RE, '[invitación quitada]')
    .replace(URL_RE, '[enlace quitado]')
    .replace(/@(everyone|here)/gi, '@\u200b$1')
    .replace(/<@[!&]?\d+>/g, '@usuario')
    .replace(/\n{3,}/g, '\n\n')
    .trim()
    .slice(0, max);
}

/** Tipos que recibe un servidor (todos si no eligió ninguno). */
export function receivedKinds(s: NetworkSettings | undefined): NetworkKind[] {
  const kinds = (s?.kinds ?? []).filter((k) => NETWORK_KINDS.includes(k));
  return kinds.length ? kinds : NETWORK_KINDS;
}

/** Si un servidor debe recibir un anuncio. */
export function shouldReceive(
  post: Pick<NetworkPost, 'guildId' | 'kind' | 'server'>,
  target: { guildId: string; server: AlbionServer; settings?: NetworkSettings; banned: boolean }
): boolean {
  if (!target.settings?.channelId || target.banned) return false;
  if (target.server !== post.server) return false;
  return receivedKinds(target.settings).includes(post.kind);
}

// ---------- Base de datos ----------

type Row = { id: string; guild_id: string; status: PostStatus; created_at: number; expires_at: number; data: string };

function fromRow(r: Row): NetworkPost {
  const data = JSON.parse(r.data) as Omit<NetworkPost, 'id' | 'guildId' | 'status' | 'createdAt' | 'expiresAt'>;
  return { ...data, id: r.id, guildId: r.guild_id, status: r.status, createdAt: r.created_at, expiresAt: r.expires_at };
}

/** Id corto de anuncio, fácil de copiar: "R-7K2Q9M". */
export function newPostId(): string {
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  let s = '';
  for (const b of crypto.randomBytes(6)) s += chars[b % chars.length];
  return `R-${s}`;
}

/** Guarda un anuncio nuevo y lo devuelve. */
export function createPost(input: Omit<NetworkPost, 'id' | 'status' | 'createdAt' | 'expiresAt'>, now = Date.now()): NetworkPost {
  const post: NetworkPost = { ...input, id: newPostId(), status: 'open', createdAt: now, expiresAt: now + POST_TTL_MS };
  const { id, guildId, status, createdAt, expiresAt, ...data } = post;
  getDb()
    .prepare('INSERT INTO network_posts (id, guild_id, status, created_at, expires_at, data) VALUES (?, ?, ?, ?, ?, ?)')
    .run(id, guildId, status, createdAt, expiresAt, JSON.stringify(data));
  return post;
}

export function getPost(id: string): NetworkPost | null {
  const r = getDb().prepare('SELECT * FROM network_posts WHERE id = ?').get(id) as Row | undefined;
  return r ? fromRow(r) : null;
}

/** Anuncios abiertos de un servidor, del más nuevo al más viejo. */
export function openPostsOf(guildId: string, now = Date.now()): NetworkPost[] {
  const rows = getDb()
    .prepare("SELECT * FROM network_posts WHERE guild_id = ? AND status = 'open' AND expires_at > ? ORDER BY created_at DESC")
    .all(guildId, now) as Row[];
  return rows.map(fromRow);
}

/** Cambia el estado de un anuncio abierto. Devuelve false si ya no estaba abierto. */
export function setPostStatus(id: string, status: Exclude<PostStatus, 'open'>): boolean {
  const r = getDb().prepare("UPDATE network_posts SET status = ? WHERE id = ? AND status = 'open'").run(status, id);
  return Number(r.changes) > 0;
}

/** Anuncios abiertos que ya pasaron su hora: los marca como caducados y los devuelve. */
export function takeExpired(now = Date.now()): NetworkPost[] {
  return transaction(() => {
    const rows = getDb().prepare("SELECT * FROM network_posts WHERE status = 'open' AND expires_at <= ?").all(now) as Row[];
    const upd = getDb().prepare("UPDATE network_posts SET status = 'expired' WHERE id = ?");
    for (const r of rows) upd.run(r.id);
    return rows.map((r) => ({ ...fromRow(r), status: 'expired' as const }));
  });
}

/** Borra los anuncios terminados hace más de KEEP_CLOSED_MS, con sus entregas, reportes e interesados. */
export function pruneOldPosts(now = Date.now()): number {
  return transaction(() => {
    const db = getDb();
    const ids = (db.prepare("SELECT id FROM network_posts WHERE status != 'open' AND expires_at <= ?").all(now - KEEP_CLOSED_MS) as { id: string }[]).map((r) => r.id);
    for (const id of ids) deletePostRows(id);
    return ids.length;
  });
}

function deletePostRows(id: string) {
  const db = getDb();
  db.prepare('DELETE FROM network_deliveries WHERE post_id = ?').run(id);
  db.prepare('DELETE FROM network_reports WHERE post_id = ?').run(id);
  db.prepare('DELETE FROM network_interest WHERE post_id = ?').run(id);
  db.prepare('DELETE FROM network_posts WHERE id = ?').run(id);
}

/** Borra todo lo de un servidor que se fue (retención de datos). */
export function purgeNetwork(guildId: string): void {
  transaction(() => {
    const db = getDb();
    const ids = (db.prepare('SELECT id FROM network_posts WHERE guild_id = ?').all(guildId) as { id: string }[]).map((r) => r.id);
    for (const id of ids) deletePostRows(id);
    db.prepare('DELETE FROM network_deliveries WHERE guild_id = ?').run(guildId);
  });
}

export function addDelivery(d: Delivery): void {
  getDb()
    .prepare('INSERT OR REPLACE INTO network_deliveries (post_id, guild_id, channel_id, message_id) VALUES (?, ?, ?, ?)')
    .run(d.postId, d.guildId, d.channelId, d.messageId);
}

export function deliveriesOf(postId: string): Delivery[] {
  const rows = getDb().prepare('SELECT * FROM network_deliveries WHERE post_id = ?').all(postId) as Array<{
    post_id: string;
    guild_id: string;
    channel_id: string;
    message_id: string;
  }>;
  return rows.map((r) => ({ postId: r.post_id, guildId: r.guild_id, channelId: r.channel_id, messageId: r.message_id }));
}

/**
 * Apunta un reporte (uno por usuario). Devuelve cuántos servidores distintos lo han reportado, o
 * null si ese usuario ya lo había reportado.
 */
export function addReport(postId: string, guildId: string, userId: string, now = Date.now()): number | null {
  const db = getDb();
  const r = db.prepare('INSERT OR IGNORE INTO network_reports (post_id, user_id, guild_id, at) VALUES (?, ?, ?, ?)').run(postId, userId, guildId, now);
  if (!Number(r.changes)) return null;
  const { n } = db.prepare('SELECT COUNT(DISTINCT guild_id) AS n FROM network_reports WHERE post_id = ?').get(postId) as { n: number };
  return n;
}

/** Apunta a un interesado (uno por usuario). Devuelve false si ya lo estaba. */
export function addInterest(postId: string, userId: string, guildId: string, now = Date.now()): boolean {
  const r = getDb().prepare('INSERT OR IGNORE INTO network_interest (post_id, user_id, guild_id, at) VALUES (?, ?, ?, ?)').run(postId, userId, guildId, now);
  return Number(r.changes) > 0;
}

export function interestCount(postId: string): number {
  return (getDb().prepare('SELECT COUNT(*) AS n FROM network_interest WHERE post_id = ?').get(postId) as { n: number }).n;
}

// ---------- Vetos ----------

export function isBanned(guildId: string): boolean {
  return Boolean(getDb().prepare('SELECT 1 FROM network_bans WHERE guild_id = ?').get(guildId));
}

export function setBanned(guildId: string, banned: boolean, reason = '', now = Date.now()): void {
  if (banned) getDb().prepare('INSERT OR REPLACE INTO network_bans (guild_id, reason, at) VALUES (?, ?, ?)').run(guildId, reason, now);
  else getDb().prepare('DELETE FROM network_bans WHERE guild_id = ?').run(guildId);
}
