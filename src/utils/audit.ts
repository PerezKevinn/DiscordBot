/**
 * Registro de cambios del panel: quién cambió qué en cada servidor. Se guarda en SQLite (documento
 * 'audit' de docStore), como mucho MAX_ENTRIES por servidor y durante KEEP_DAYS días.
 */
import { keepDamagedDoc } from './damagedFiles';
import { deleteDoc, readDoc, writeDoc } from './docStore';

const MAX_ENTRIES = 300;
export const AUDIT_KEEP_DAYS = 90;

export interface AuditEntry {
  at: number;
  userId: string;
  userName: string;
  /** Método y ruta dentro del servidor: "PUT /tickets". El panel lo traduce a un texto. */
  action: string;
  /** Lo más importante del cambio (roles, cantidades). */
  detail?: string;
}

function read(guildId: string): AuditEntry[] {
  try {
    const list = readDoc<AuditEntry[]>('audit', guildId);
    return Array.isArray(list) ? list : [];
  } catch (err) {
    keepDamagedDoc('audit', guildId, `registro de cambios de ${guildId}`, err);
    return [];
  }
}

const fresh = (list: AuditEntry[], now: number) => list.filter((e) => now - e.at < AUDIT_KEEP_DAYS * 24 * 60 * 60 * 1000);

/** Apunta un cambio ya guardado. */
export function recordAudit(guildId: string, entry: Omit<AuditEntry, 'at'>, now = Date.now()): void {
  const detail = entry.detail?.slice(0, 300) || undefined;
  writeDoc('audit', guildId, [...fresh(read(guildId), now), { at: now, ...entry, detail }].slice(-MAX_ENTRIES));
}

/** Cambios de un servidor, del más nuevo al más antiguo. */
export function listAudit(guildId: string, now = Date.now()): AuditEntry[] {
  return fresh(read(guildId), now).reverse();
}

export function purgeAudit(guildId: string): void {
  deleteDoc('audit', guildId);
}
