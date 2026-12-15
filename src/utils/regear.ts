/**
 * Solicitudes de regear: un jugador vinculado pide que le repongan el equipo de una muerte, el bot
 * la comprueba en el killboard y un oficial la aprueba o rechaza y la marca como entregada.
 *
 * Se guarda en data/regears/<guildId>.json: { requests: { <id>: RegearRequest } }. Cada solicitud
 * copia lo que necesita de la muerte y de la salida (los pings se borran a los 3 días). Se guardan
 * como mucho MAX_REQUESTS y las de más de KEEP_DAYS días se borran.
 *
 * La comparación con la build del rol (compareWithBuild) es pura para poder probarla.
 */
import crypto from 'crypto';
import { ButtonBuilder, ButtonStyle } from 'discord.js';
import fs from 'fs';
import path from 'path';
import { ItemSlot, itemFromApiType, getItem } from '../data/items';
import { ActivePing, BuildEnchant, GuildConfig, RegearSettings, RoleBuild, RoleTemplate } from '../types/ping';
import { AlbionServer, EventItem, EventSlot, KillEvent } from './albion';
import { splitRoleLabel } from './ui';

const REGEAR_DIR = path.join(process.cwd(), 'data', 'regears');
const MAX_REQUESTS = 2000;
const KEEP_DAYS = 180;
/** Días de historial que ve el plan gratis en el panel. */
export const FREE_REGEAR_HISTORY_DAYS = 30;
/** Margen antes de la hora de salida y después del GG en el que una muerte cuenta para la salida. */
export const PING_MARGIN_MS = 30 * 60 * 1000;

/** Estado de una solicitud. */
export type RegearStatus = 'pending' | 'approved' | 'delivered' | 'rejected';

/** Nombre de cada estado tal como se muestra. */
export const REGEAR_STATUS_LABEL: Record<RegearStatus, string> = {
  pending: 'Pendiente',
  approved: 'Aprobado',
  delivered: 'Entregado',
  rejected: 'Rechazado',
};

/** Solicitud de regear. */
export interface RegearRequest {
  id: string;
  userId: string;
  /** Nombre visible del usuario al pedirlo. */
  userName: string;
  server: AlbionServer;
  playerId: string;
  playerName: string;
  eventId: number;
  /** Momento de la muerte. */
  diedAt: number;
  killerName: string;
  killerGuild?: string;
  /** IP media de la víctima. */
  ip: number;
  fame: number;
  /** Equipo que llevaba puesto al morir. */
  equipment: Partial<Record<EventSlot, EventItem>>;
  /** Salida a la que se liga, si se pudo. */
  ping?: { id: string; title: string; contentName: string; startTimeUnix: number; roleName?: string; gearTier: string };
  /** Avisos de la comparación con la build del rol. */
  warnings: string[];
  /** Huecos que no coinciden con la build (para marcarlos en la tarjeta). */
  warnSlots: EventSlot[];
  status: RegearStatus;
  createdAt: number;
  decidedBy?: string;
  decidedAt?: number;
  deliveredBy?: string;
  deliveredAt?: number;
  /** Plata abonada al banco del jugador si se entregó en plata en vez de en equipo. */
  paidSilver?: number;
  /** Motivo del rechazo. */
  reason?: string;
  /** Mensaje en el canal de regear, para editarlo al cambiar de estado. */
  message?: { channelId: string; messageId: string };
}

/** Error con un mensaje apto para mostrar al usuario tal cual. */
export class RegearError extends Error {}

/** Ajustes del regear del servidor (los valores por defecto si nunca se configuraron). */
export function regearSettings(config: GuildConfig): RegearSettings {
  return config.regear ?? { enabled: false, windowHours: 48, requireRoster: true };
}

/** Botón 🩹 Regear del mensaje del ping: desde "En ruta" hasta que se borra el mensaje. */
export function regearButton(config: GuildConfig, ping: ActivePing): ButtonBuilder | null {
  if (!regearSettings(config).enabled || (ping.status !== 'IN_PROGRESS' && ping.status !== 'CLOSED')) return null;
  return new ButtonBuilder().setCustomId(`rg_req:${ping.id}`).setLabel('Regear').setEmoji('🩹').setStyle(ButtonStyle.Secondary);
}

// ---------- Comparación con la build ----------

const SLOT_MAP: Array<{ slot: ItemSlot; event: EventSlot; label: string; tierCheck: boolean }> = [
  { slot: 'weapon', event: 'MainHand', label: 'Arma', tierCheck: true },
  { slot: 'offhand', event: 'OffHand', label: 'Mano secundaria', tierCheck: true },
  { slot: 'head', event: 'Head', label: 'Cabeza', tierCheck: true },
  { slot: 'armor', event: 'Armor', label: 'Armadura', tierCheck: true },
  { slot: 'shoes', event: 'Shoes', label: 'Botas', tierCheck: true },
  { slot: 'cape', event: 'Cape', label: 'Capa', tierCheck: false },
  { slot: 'mount', event: 'Mount', label: 'Montura', tierCheck: false },
];

/**
 * Tier equivalente mínimo que pide el texto de equipo del ping: "Equivalente T7 / T8" → 7,
 * "8.1" → 9. undefined si el texto no tiene ningún tier.
 */
export function requiredEquivalent(gearTier: string): number | undefined {
  let min: number | undefined;
  for (const m of gearTier.matchAll(/(?:^|[^\d.])T?([4-8])(?:\.([0-4]))?(?![\d])/gi)) {
    const eq = Number(m[1]) + Number(m[2] ?? 0);
    min = min === undefined ? eq : Math.min(min, eq);
  }
  return min;
}

/** Encantamiento de un ítem de la API: T8_MAIN_SWORD@2 → 2, sin @ → 0. */
export function itemEnchant(type: string): number {
  const m = /@(\d+)$/.exec(type);
  return m ? Number(m[1]) : 0;
}

/** Tier equivalente de un ítem de la API: T7_MAIN_SWORD@1 → 8. undefined si no tiene tier. */
export function itemEquivalent(type: string): number | undefined {
  const m = /^T(\d+)_.*?(?:@(\d+))?$/.exec(type);
  return m ? Number(m[1]) + Number(m[2] ?? 0) : undefined;
}

/**
 * Compara el equipo perdido con la build del rol y sus swaps, y con el tier que pedía el ping.
 * Un hueco sin build no se comprueba. Un swap del rol cuenta como válido. Si la build pide un
 * encantamiento para ese ítem, uno menor también es aviso (uno mayor no).
 * @returns avisos en texto y huecos afectados; vacío si todo coincide o no hay build.
 */
export function compareWithBuild(
  equipment: Partial<Record<EventSlot, EventItem>>,
  role: RoleTemplate | undefined,
  gearTier: string
): { warnings: string[]; slots: EventSlot[] } {
  const warnings: string[] = [];
  const slots = new Set<EventSlot>();
  const builds: Array<{ build: RoleBuild; enchant: BuildEnchant }> = role
    ? [{ build: role.build ?? {}, enchant: role.enchant ?? {} }, ...(role.swaps ?? []).map((s) => ({ build: s.build, enchant: s.enchant ?? {} }))]
    : [];
  const required = requiredEquivalent(gearTier);

  for (const m of SLOT_MAP) {
    const lost = equipment[m.event];
    const allowed = [...new Set(builds.map((b) => b.build[m.slot]).filter((x): x is string => Boolean(x)))];
    if (allowed.length) {
      const lostId = lost ? itemFromApiType(lost.type)?.id : undefined;
      if (!lost) {
        if (m.slot === 'weapon') {
          warnings.push(`${m.label}: no llevaba (la build pide ${allowed.map(nameOf).join(' o ')}).`);
          slots.add(m.event);
        }
      } else if (!lostId || !allowed.includes(lostId)) {
        warnings.push(`${m.label}: ${lostId ? nameOf(lostId) : lost.type} en vez de ${allowed.map(nameOf).join(' o ')}.`);
        slots.add(m.event);
      } else {
        // El encantamiento más bajo que admite alguna build (o swap) con ese mismo ítem.
        const wanted = Math.min(...builds.filter((b) => b.build[m.slot] === lostId).map((b) => b.enchant[m.slot] ?? 0));
        const got = itemEnchant(lost.type);
        if (got < wanted) {
          warnings.push(`${m.label}: ${nameOf(lostId)} .${got}, la build pide .${wanted}.`);
          slots.add(m.event);
        }
      }
    }
    if (required !== undefined && m.tierCheck && lost) {
      const eq = itemEquivalent(lost.type);
      if (eq !== undefined && eq < required) {
        warnings.push(`${m.label}: equivalente T${eq}, por debajo del T${required} que pedía la salida.`);
        slots.add(m.event);
      }
    }
  }
  return { warnings, slots: [...slots] };
}

function nameOf(id: string): string {
  return getItem(id)?.name ?? id;
}

/** Rol en el que estaba anotado el usuario en el ping, o undefined si no estaba (o solo en banca). */
export function roleOfUser(ping: ActivePing, userId: string): RoleTemplate | undefined {
  const roleId = Object.entries(ping.roster).find(([, users]) => users.some((u) => u.userId === userId))?.[0];
  return roleId ? ping.roles.find((r) => r.id === roleId) : undefined;
}

/** Indica si el usuario estaba en el ping (en un rol o en la banca). */
export function wasInPing(ping: ActivePing, userId: string): boolean {
  return Boolean(roleOfUser(ping, userId)) || ping.bench.some((u) => u.userId === userId);
}

/**
 * Indica si una muerte cae dentro de la salida: desde PING_MARGIN_MS antes de la hora de salida
 * hasta PING_MARGIN_MS después del GG (o ahora, si sigue abierta).
 */
export function diedDuringPing(ping: ActivePing, diedAt: number, now = Date.now()): boolean {
  const from = ping.startTimeUnix * 1000 - PING_MARGIN_MS;
  const to = (ping.closedAt ?? now) + PING_MARGIN_MS;
  return diedAt >= from && diedAt <= to;
}

/** Id de evento a partir de un enlace del killboard o del número, o null si no se reconoce. */
export function parseEventRef(text: string): number | null {
  const t = text.trim();
  const m = /kill(?:board)?\/kill\/(\d{5,12})/i.exec(t) ?? /^(\d{5,12})$/.exec(t);
  return m ? Number(m[1]) : null;
}

/** Copia de la salida que se guarda en la solicitud. */
export function pingSnapshot(ping: ActivePing, userId: string): RegearRequest['ping'] {
  const role = roleOfUser(ping, userId);
  return {
    id: ping.id,
    title: ping.title,
    contentName: ping.contentName,
    startTimeUnix: ping.startTimeUnix,
    roleName: role ? splitRoleLabel(role.label).name : ping.bench.some((u) => u.userId === userId) ? 'Banca' : undefined,
    gearTier: ping.gearTier,
  };
}

/** Datos de la muerte que se copian en la solicitud. */
export function eventSnapshot(e: KillEvent) {
  return {
    eventId: e.id,
    diedAt: e.at,
    killerName: e.killer.name,
    killerGuild: e.killer.guildName,
    ip: e.victim.ip,
    fame: e.fame,
    equipment: e.victim.equipment,
    playerName: e.victim.name,
  };
}

// ---------- Almacenamiento ----------

const cache = new Map<string, Record<string, RegearRequest>>();

function filePath(guildId: string) {
  if (!/^\d{5,25}$/.test(guildId)) throw new Error(`guildId inválido: ${guildId}`);
  return path.join(REGEAR_DIR, `${guildId}.json`);
}

function load(guildId: string): Record<string, RegearRequest> {
  const hit = cache.get(guildId);
  if (hit) return hit;
  let data: Record<string, RegearRequest> = {};
  const file = filePath(guildId);
  if (fs.existsSync(file)) {
    try {
      data = (JSON.parse(fs.readFileSync(file, 'utf-8')) as { requests?: Record<string, RegearRequest> }).requests ?? {};
    } catch (err) {
      console.error(`Regears de ${guildId} dañados; se empieza de cero:`, err);
    }
  }
  cache.set(guildId, data);
  return data;
}

function save(guildId: string) {
  const data = load(guildId);
  const cutoff = Date.now() - KEEP_DAYS * 24 * 60 * 60 * 1000;
  for (const [id, r] of Object.entries(data)) if (r.createdAt < cutoff && r.status !== 'pending' && r.status !== 'approved') delete data[id];
  const ids = Object.keys(data);
  if (ids.length > MAX_REQUESTS) {
    ids.sort((a, b) => data[a].createdAt - data[b].createdAt);
    for (const id of ids.slice(0, ids.length - MAX_REQUESTS)) delete data[id];
  }
  fs.mkdirSync(REGEAR_DIR, { recursive: true });
  const file = filePath(guildId);
  const tmp = `${file}.tmp`;
  fs.writeFileSync(tmp, JSON.stringify({ requests: data }), 'utf-8');
  fs.renameSync(tmp, file);
}

/** Solicitudes del servidor, de la más nueva a la más antigua. */
export function listRegears(guildId: string): RegearRequest[] {
  return Object.values(load(guildId)).sort((a, b) => b.createdAt - a.createdAt);
}

/** Solicitud por id. */
export function getRegear(guildId: string, id: string): RegearRequest | undefined {
  return load(guildId)[id];
}

/** Solicitud que ya existe para esa muerte, si la hay (una por evento). */
export function regearForEvent(guildId: string, eventId: number): RegearRequest | undefined {
  return Object.values(load(guildId)).find((r) => r.eventId === eventId);
}

/** Crea una solicitud pendiente y la guarda. */
export function createRegear(guildId: string, r: Omit<RegearRequest, 'id' | 'status' | 'createdAt'>): RegearRequest {
  const req: RegearRequest = { ...r, id: `rg-${crypto.randomBytes(5).toString('hex')}`, status: 'pending', createdAt: Date.now() };
  load(guildId)[req.id] = req;
  save(guildId);
  return req;
}

/** Guarda los cambios de una solicitud. */
export function saveRegear(guildId: string, r: RegearRequest): void {
  load(guildId)[r.id] = r;
  save(guildId);
}

/**
 * Cambia el estado de una solicitud y guarda quién y cuándo.
 * @throws RegearError si el cambio no tiene sentido (p. ej. entregar una rechazada).
 */
export function setRegearStatus(guildId: string, id: string, status: Exclude<RegearStatus, 'pending'>, by: string, reason?: string): RegearRequest {
  const r = getRegear(guildId, id);
  if (!r) throw new RegearError('Esa solicitud ya no existe.');
  const allowed: Record<RegearStatus, RegearStatus[]> = {
    pending: ['approved', 'rejected'],
    approved: ['delivered', 'rejected'],
    delivered: [],
    rejected: ['approved'],
  };
  if (!allowed[r.status].includes(status)) {
    throw new RegearError(`No se puede pasar de ${REGEAR_STATUS_LABEL[r.status].toLowerCase()} a ${REGEAR_STATUS_LABEL[status].toLowerCase()}.`);
  }
  const now = Date.now();
  if (status === 'delivered') {
    r.deliveredBy = by;
    r.deliveredAt = now;
  } else {
    r.decidedBy = by;
    r.decidedAt = now;
    r.reason = status === 'rejected' ? reason : undefined;
  }
  r.status = status;
  saveRegear(guildId, r);
  return r;
}

/** Libera la caché de un servidor. */
export function evictRegears(guildId: string): void {
  cache.delete(guildId);
}

/** Borra las solicitudes de un servidor (retención de datos). */
export function purgeRegears(guildId: string): void {
  cache.delete(guildId);
  const file = filePath(guildId);
  if (fs.existsSync(file)) fs.unlinkSync(file);
}

/** CSV del historial (separador ;, para Excel en español). */
export function regearsCsv(list: RegearRequest[]): string {
  const cell = (v: unknown) => {
    const s = String(v ?? '');
    // Prefijo para que Excel no interprete como fórmula un nombre que empiece por =, +, - o @.
    const safe = /^[=+\-@]/.test(s) ? `'${s}` : s;
    return /[;"\n]/.test(safe) ? `"${safe.replace(/"/g, '""')}"` : safe;
  };
  const iso = (ms?: number) => (ms ? new Date(ms).toISOString() : '');
  const rows = [['id', 'estado', 'jugador', 'personaje', 'muerte_utc', 'asesino', 'ip', 'salida', 'rol', 'avisos', 'decidido_por', 'entregado_utc', 'motivo', 'evento']];
  for (const r of list) {
    rows.push([
      r.id,
      REGEAR_STATUS_LABEL[r.status],
      r.userName,
      r.playerName,
      iso(r.diedAt),
      r.killerName,
      String(r.ip),
      r.ping?.title ?? '',
      r.ping?.roleName ?? '',
      r.warnings.join(' | '),
      r.decidedBy ?? '',
      iso(r.deliveredAt),
      r.reason ?? '',
      String(r.eventId),
    ]);
  }
  return rows.map((row) => row.map(cell).join(';')).join('\n');
}
