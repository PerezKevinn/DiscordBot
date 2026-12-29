/**
 * Reparto de loot: al terminar una salida (GG) se vende el loot y la plata se reparte a partes
 * iguales entre los que fueron, después de descontar reparaciones, el recargo del gremio y el pago
 * a quien vendió.
 *
 * Cálculo (todo en plata entera):
 *   1. afterRepairs = total − reparaciones (se le devuelven a quien las pagó)
 *   2. recargo del gremio = afterRepairs × % (redondeado hacia abajo)
 *   3. pago al vendedor  = afterRepairs × % (redondeado hacia abajo)
 *   4. neto = afterRepairs − recargo − vendedor
 *   5. cada jugador = neto / jugadores, redondeado hacia abajo a la unidad del servidor
 *   6. lo que sobra del redondeo va al gremio, así la suma cuadra siempre
 *
 * Se guarda por servidor en SQLite (documento 'loot' de docStore). El id de cada reparto es el del ping, así que
 * hay como mucho un reparto por salida y se puede corregir.
 */
import { keepDamagedDoc } from './damagedFiles';
import { ActivePing, GuildConfig, LootSettings } from '../types/ping';
import { participantsOf } from './points';
import { csvCell } from './csv';
import { deleteDoc, readDocText, writeDoc } from './docStore';

const DAY_MS = 24 * 60 * 60 * 1000;
/** Repartos guardados por servidor; los más antiguos se descartan. */
const MAX_SPLITS = 1000; // Los pendientes de pago no se borran aunque se pase.
/** Total máximo de un reparto: 100 mil millones de plata (de sobra para cualquier salida). */
export const MAX_TOTAL = 100_000_000_000;
/** Suma máxima de recargo del gremio y pago al vendedor, en %. */
export const MAX_DEDUCTION_PCT = 90;
/** Unidades de redondeo permitidas. */
export const ROUND_OPTIONS = [1, 100, 1_000, 10_000, 100_000] as const;
/** Jugadores máximos en un reparto. */
export const MAX_LOOT_MEMBERS = 100;

/** Ajustes de un servidor que nunca los ha cambiado. */
export const DEFAULT_LOOT: LootSettings = { enabled: true, guildTaxPct: 0, sellerPct: 0, roundTo: 1 };

/** Error con un mensaje apto para mostrar al usuario tal cual. */
export class LootError extends Error {}

/** Jugador que cobra una parte. */
export interface LootMember {
  userId: string;
  name: string;
  paid: boolean;
  /** Lo que ya cobró. Sin valor en pagos antiguos: cobró lo que le tocaba. */
  paidAmount?: number;
}

/** Alguien que cobra del reparto, con lo que le toca y lo que falta por pagarle. */
export interface LootPayee {
  userId: string;
  name: string;
  /** Lo que le toca en total. */
  amount: number;
  /** Lo que falta por pagarle. */
  owed: number;
  /** Lo que cobró de más, si el reparto se corrigió a la baja. */
  overpaid: number;
  paid: boolean;
  /** No fue a la salida: cobra solo como vendedor o por las reparaciones. */
  extra: boolean;
}

/** Lo que recogió un jugador según el log del loot logger. */
export interface LootLooter {
  /** Nombre del personaje en Albion. */
  name: string;
  /** Miembro de Discord al que corresponde, si se encontró. */
  userId?: string;
  /** Unidades recogidas en total. */
  count: number;
  /** Ítems agrupados, de más a menos unidades (recortado a MAX_ITEMS_PER_LOOTER). */
  items: Array<{ name: string; qty: number }>;
}

/** Resumen de un log importado. */
export interface LootLogSummary {
  fileName: string;
  /** Eventos de loot usados (los de la ventana de la salida, o todos si no hubo ninguno en ella). */
  events: number;
  /** No hubo eventos en el horario de la salida y se usó el archivo entero. */
  outsideWindow: boolean;
  /** Jugadores de la party que recogieron algo. */
  looters: LootLooter[];
  /** Eventos de jugadores que no son de la party (enemigos, otros grupos), que no se cuentan. */
  othersEvents: number;
}

/** Parámetros del reparto que elige el Caller. */
export interface LootParams {
  total: number;
  repairs: number;
  /** Quién pagó las reparaciones; se le devuelven. */
  repairsUserId?: string;
  guildTaxPct: number;
  sellerPct: number;
  /** Quién vende el loot; cobra el pago al vendedor. */
  sellerId?: string;
  roundTo: number;
}

/** Reparto guardado. */
export interface LootSplit extends LootParams {
  /** Id del ping. */
  id: string;
  title: string;
  contentName?: string;
  callerId: string;
  /** Canal del ping, donde se publica el reparto. */
  channelId: string;
  /** Fecha de la salida (cierre del ping). */
  at: number;
  /** Hora de salida del ping, para buscar en el log solo lo de esta salida. */
  startAt?: number;
  createdBy: string;
  createdAt: number;
  updatedBy?: string;
  updatedAt?: number;
  members: LootMember[];
  /** Vendedor o quien pagó las reparaciones si no están entre los jugadores. Lo calcula saveSplit. */
  extras?: LootMember[];
  /** Nombres del vendedor y de quien pagó las reparaciones, por id. */
  names?: Record<string, string>;
  log?: LootLogSummary;
  /** Mensaje publicado con el reparto. */
  messageId?: string;
  messageChannelId?: string;
}

/** Resultado del cálculo. */
export interface LootBreakdown {
  total: number;
  repairs: number;
  afterRepairs: number;
  guildTax: number;
  sellerFee: number;
  net: number;
  players: number;
  perPlayer: number;
  /** Sobrante del redondeo; va al gremio. */
  remainder: number;
  /** Todo lo que se queda el gremio: recargo + sobrante. */
  guildTotal: number;
}

// ---------- Cálculo ----------

const toBasisPoints = (pct: number) => Math.round(pct * 100);

/** Comprueba los parámetros y lanza LootError con un mensaje legible si algo no cuadra. */
export function validateParams(p: LootParams) {
  if (!Number.isSafeInteger(p.total) || p.total < 0 || p.total > MAX_TOTAL) throw new LootError('El total tiene que ser una cantidad de plata válida.');
  if (!Number.isSafeInteger(p.repairs) || p.repairs < 0) throw new LootError('Las reparaciones tienen que ser una cantidad de plata válida.');
  if (p.repairs > p.total) throw new LootError('Las reparaciones no pueden superar el total.');
  for (const [label, pct] of [
    ['El recargo del gremio', p.guildTaxPct],
    ['El pago al vendedor', p.sellerPct],
  ] as const) {
    if (!Number.isFinite(pct) || pct < 0 || pct > MAX_DEDUCTION_PCT) throw new LootError(`${label} tiene que estar entre 0 y ${MAX_DEDUCTION_PCT} %.`);
  }
  if (p.guildTaxPct + p.sellerPct > MAX_DEDUCTION_PCT) throw new LootError(`El recargo y el pago al vendedor juntos no pueden pasar del ${MAX_DEDUCTION_PCT} %.`);
  if (!(ROUND_OPTIONS as readonly number[]).includes(p.roundTo)) throw new LootError('Redondeo no válido.');
}

/** Calcula el reparto a partes iguales entre `players` jugadores. */
export function computeSplit(p: LootParams, players: number): LootBreakdown {
  validateParams(p);
  const afterRepairs = p.total - p.repairs;
  const guildTax = Math.floor((afterRepairs * toBasisPoints(p.guildTaxPct)) / 10_000);
  const sellerFee = Math.floor((afterRepairs * toBasisPoints(p.sellerPct)) / 10_000);
  const net = afterRepairs - guildTax - sellerFee;
  const perPlayer = players > 0 ? Math.floor(net / players / p.roundTo) * p.roundTo : 0;
  const remainder = net - perPlayer * players;
  return { total: p.total, repairs: p.repairs, afterRepairs, guildTax, sellerFee, net, players, perPlayer, remainder, guildTotal: guildTax + remainder };
}

// ---------- Plata ----------

/**
 * Lee una cantidad de plata como la escribe la gente: "12500000", "12.500.000", "12,500,000",
 * "12.5m", "12,5 M", "800k", "1.2kk", "3b". Devuelve null si no se entiende.
 */
export function parseSilver(raw: string): number | null {
  let s = raw.trim().toLowerCase().replace(/\s+/g, '').replace(/plata|silver|\$/g, '');
  if (!s) return null;
  let mult = 1;
  const suffix = s.match(/(kk|mm|k|m|b)$/);
  if (suffix) {
    mult = { k: 1e3, kk: 1e6, m: 1e6, mm: 1e6, b: 1e9 }[suffix[1] as 'k' | 'kk' | 'm' | 'mm' | 'b'];
    s = s.slice(0, -suffix[1].length);
  }
  if (!/^\d[\d.,]*$/.test(s)) return null;
  let n: number;
  if (mult > 1) {
    // Con sufijo, la última coma o punto es el decimal: "12,5m", "1.25m".
    n = Number(s.replace(/[.,](?=.*[.,])/g, '').replace(',', '.'));
  } else if (/^\d{1,3}(\.\d{3})+$/.test(s) || /^\d{1,3}(,\d{3})+$/.test(s)) {
    // Separadores de miles: 12.500.000 o 12,500,000 (también 1.500).
    n = Number(s.replace(/[.,]/g, ''));
  } else if (/^\d+$/.test(s)) {
    n = Number(s);
  } else {
    return null;
  }
  if (!Number.isFinite(n)) return null;
  const out = Math.round(n * mult);
  return Number.isSafeInteger(out) && out >= 0 ? out : null;
}

/** Plata con separador de miles: 12.500.000. */
export function formatSilver(n: number): string {
  const sign = n < 0 ? '-' : '';
  return sign + String(Math.abs(Math.trunc(n))).replace(/\B(?=(\d{3})+(?!\d))/g, '.');
}

/** Plata corta: 12,5 M · 800 K · 950. */
export function shortSilver(n: number): string {
  const abs = Math.abs(n);
  const fmt = (v: number, unit: string) => `${(Math.floor(v * 10) / 10).toString().replace('.', ',')} ${unit}`;
  if (abs >= 1e9) return fmt(n / 1e9, 'B');
  if (abs >= 1e6) return fmt(n / 1e6, 'M');
  if (abs >= 1e4) return fmt(n / 1e3, 'K');
  return formatSilver(n);
}

/** Porcentaje legible: 10 → "10", 2.5 → "2,5". */
export function formatPct(n: number): string {
  return String(Math.round(n * 100) / 100).replace('.', ',');
}

/** Lee un porcentaje: "10", "10%", "2,5". Devuelve null si no se entiende. */
export function parsePct(raw: string): number | null {
  const s = raw.trim().replace(/\s|%/g, '').replace(',', '.');
  if (!s) return 0;
  if (!/^\d+(\.\d{1,2})?$/.test(s)) return null;
  return Number(s);
}

// ---------- Ajustes ----------

/** Ajustes de loot del servidor, completados con los valores por defecto. */
export function lootSettings(config: GuildConfig): LootSettings {
  return { ...DEFAULT_LOOT, ...config.loot };
}

/** Aplica un cambio parcial a los ajustes. No guarda la config: lo hace quien llama. */
export function updateLootSettings(config: GuildConfig, patch: Partial<Omit<LootSettings, 'managerRoleId'>> & { managerRoleId?: string | null }): LootSettings {
  const next: LootSettings = { ...lootSettings(config) };
  if (patch.enabled !== undefined) next.enabled = patch.enabled;
  if (patch.guildTaxPct !== undefined) next.guildTaxPct = patch.guildTaxPct;
  if (patch.sellerPct !== undefined) next.sellerPct = patch.sellerPct;
  if (patch.roundTo !== undefined) next.roundTo = patch.roundTo;
  if (patch.managerRoleId !== undefined) next.managerRoleId = patch.managerRoleId || undefined;
  validateParams({ total: 0, repairs: 0, guildTaxPct: next.guildTaxPct, sellerPct: next.sellerPct, roundTo: next.roundTo });
  config.loot = next;
  return next;
}

// ---------- Almacenamiento ----------

interface GuildLoot {
  splits: LootSplit[];
}

const cache = new Map<string, GuildLoot>();

// Clave del documento del servidor en la base (tabla documents, espacio 'loot').
function docKey(guildId: string) {
  if (!/^\d{5,25}$/.test(guildId)) throw new Error(`guildId inválido: ${guildId}`);
  return guildId;
}

function load(guildId: string): GuildLoot {
  const hit = cache.get(guildId);
  if (hit) return hit;
  let data: GuildLoot = { splits: [] };
  const raw = readDocText('loot', docKey(guildId));
  if (raw !== null) {
    try {
      data = JSON.parse(raw) as GuildLoot;
      data.splits ||= [];
    } catch (err) {
      keepDamagedDoc('loot', docKey(guildId), `loot de ${guildId}`, err);
    }
  }
  cache.set(guildId, data);
  return data;
}

function save(guildId: string, data: GuildLoot) {
  if (data.splits.length > MAX_SPLITS) {
    // Solo se borran los ya pagados: los pendientes son plata que se debe.
    let extra = data.splits.length - MAX_SPLITS;
    data.splits.sort((a, b) => a.at - b.at);
    data.splits = data.splits.filter((s) => !(extra > 0 && isFullyPaid(s) && extra--));
  }
  writeDoc('loot', docKey(guildId), data);
}

/** Borra los repartos de un servidor (retención de datos). */
export function purgeLoot(guildId: string) {
  cache.delete(guildId);
  deleteDoc('loot', docKey(guildId));
}

/** Libera la caché de un servidor sin tocar lo guardado. */
export function evictLoot(guildId: string) {
  cache.delete(guildId);
}

/** Reparto guardado de una salida. */
export function getSplit(guildId: string, id: string): LootSplit | undefined {
  return load(guildId).splits.find((s) => s.id === id);
}

/** Limpia y comprueba un reparto antes de guardarlo. */
function cleanSplit(split: LootSplit): LootSplit {
  validateParams(split);
  const seen = new Set<string>();
  const members = split.members.filter((m) => /^\d{5,25}$/.test(m.userId) && !seen.has(m.userId) && seen.add(m.userId));
  if (members.length === 0) throw new LootError('Añade al menos un jugador al reparto.');
  if (members.length > MAX_LOOT_MEMBERS) throw new LootError(`Un reparto admite como mucho ${MAX_LOOT_MEMBERS} jugadores.`);
  return {
    ...split,
    title: split.title.slice(0, 100),
    members: members.map((m) => ({ userId: m.userId, name: m.name.slice(0, 64), paid: Boolean(m.paid), ...(m.paidAmount !== undefined ? { paidAmount: m.paidAmount } : {}) })),
  };
}

/**
 * Pone los pagos del reparto ya guardado en su versión nueva. El editor trabaja con una copia que
 * puede ser anterior a los últimos pagos, así que los suyos no cuentan. Quien cobró menos de lo que
 * le toca ahora vuelve a estar pendiente por la diferencia.
 */
function carryPayments(split: LootSplit, previous: LootSplit | undefined): LootSplit {
  const b = computeSplit(split, split.members.length);
  const before = new Map<string, LootMember>();
  if (previous) {
    const pb = computeSplit(previous, previous.members.length);
    for (const m of [...previous.members, ...(previous.extras ?? [])]) {
      before.set(m.userId, { ...m, paidAmount: m.paidAmount ?? (m.paid ? amountFor(previous, pb, m.userId) : undefined) });
    }
  }
  const settle = (m: LootMember): LootMember => {
    const amount = amountFor(split, b, m.userId);
    const old = before.get(m.userId) ?? m;
    const got = old.paidAmount ?? (old.paid ? amount : undefined);
    return { userId: m.userId, name: m.name, paid: got !== undefined && got >= amount, ...(got !== undefined ? { paidAmount: got } : {}) };
  };
  const inParty = new Set(split.members.map((m) => m.userId));
  const extras = new Map<string, LootMember>();
  // Cobran sin haber ido, o ya cobraron algo y se les quitó del reparto.
  for (const id of [split.sellerId, split.repairsUserId]) {
    if (id && !inParty.has(id) && amountFor(split, b, id) > 0) extras.set(id, { userId: id, name: split.names?.[id] ?? before.get(id)?.name ?? id, paid: false });
  }
  for (const m of before.values()) if (!inParty.has(m.userId) && (m.paidAmount ?? 0) > 0 && !extras.has(m.userId)) extras.set(m.userId, m);
  return { ...split, members: split.members.map(settle), extras: extras.size ? [...extras.values()].map(settle) : undefined };
}

/** Todos los que cobran del reparto: los jugadores y, aparte, quien cobra sin haber ido. */
export function payeesOf(split: LootSplit): LootPayee[] {
  const b = computeSplit(split, split.members.length);
  const row = (m: LootMember, extra: boolean): LootPayee => {
    const amount = amountFor(split, b, m.userId);
    const got = m.paidAmount ?? (m.paid ? amount : 0);
    return { userId: m.userId, name: m.name, amount, paid: m.paid, owed: m.paid ? 0 : Math.max(0, amount - got), overpaid: Math.max(0, got - amount), extra };
  };
  return [...split.members.map((m) => row(m, false)), ...(split.extras ?? []).map((m) => row(m, true))];
}

/** Guarda (o sustituye) un reparto. Devuelve el guardado y el anterior. */
export function saveSplit(guildId: string, split: LootSplit): { split: LootSplit; previous?: LootSplit } {
  const data = load(guildId);
  const idx = data.splits.findIndex((s) => s.id === split.id);
  const previous = idx >= 0 ? data.splits[idx] : undefined;
  const clean = carryPayments(cleanSplit(split), previous);
  if (idx >= 0) data.splits[idx] = clean;
  else data.splits.push(clean);
  save(guildId, data);
  return { split: clean, previous };
}

/** Marca como pagados (o no) a algunos jugadores de un reparto. */
export function setPaid(guildId: string, id: string, changes: Record<string, boolean>, byUserId: string, now = Date.now()): LootSplit {
  const data = load(guildId);
  const split = data.splits.find((s) => s.id === id);
  if (!split) throw new LootError('Ese reparto ya no existe.');
  const b = computeSplit(split, split.members.length);
  for (const m of [...split.members, ...(split.extras ?? [])]) {
    if (!(m.userId in changes) || m.paid === changes[m.userId]) continue;
    m.paid = changes[m.userId];
    m.paidAmount = m.paid ? Math.max(m.paidAmount ?? 0, amountFor(split, b, m.userId)) : undefined;
  }
  split.updatedBy = byUserId;
  split.updatedAt = now;
  save(guildId, data);
  return split;
}

/** Borra un reparto. */
export function deleteSplit(guildId: string, id: string): LootSplit {
  const data = load(guildId);
  const idx = data.splits.findIndex((s) => s.id === id);
  if (idx < 0) throw new LootError('Ese reparto ya no existe.');
  const [removed] = data.splits.splice(idx, 1);
  save(guildId, data);
  return removed;
}

/** Repartos del más reciente al más antiguo; con days, solo los de esos últimos días (null: todos). */
export function listSplits(guildId: string, days: number | null, now = Date.now()): LootSplit[] {
  const from = days == null ? 0 : now - days * DAY_MS;
  return load(guildId)
    .splits.filter((s) => s.at >= from)
    .sort((a, b) => b.at - a.at);
}

/** Lo que se le debe a un jugador: repartos donde aún no cobró, del más antiguo al más reciente. */
export function pendingFor(guildId: string, userId: string): Array<{ split: LootSplit; amount: number }> {
  const out: Array<{ split: LootSplit; amount: number }> = [];
  for (const split of load(guildId).splits) {
    if (![...split.members, ...(split.extras ?? [])].some((m) => m.userId === userId && !m.paid)) continue;
    out.push({ split, amount: payeesOf(split).find((p) => p.userId === userId)!.owed });
  }
  return out.sort((a, b) => a.split.at - b.split.at);
}

/** Lo que cobra un jugador: su parte, más el pago al vendedor y las reparaciones si le tocan. */
export function amountFor(split: LootParams & { members?: LootMember[] }, b: LootBreakdown, userId: string): number {
  let n = !split.members || split.members.some((m) => m.userId === userId) ? b.perPlayer : 0;
  if (split.sellerId === userId) n += b.sellerFee;
  if (split.repairsUserId === userId) n += b.repairs;
  return n;
}

/** Reparto nuevo para un ping, con los anotados (roles y banca) y los valores por defecto del servidor. */
export function newSplitFor(config: GuildConfig, ping: ActivePing, byUserId: string, now = Date.now()): LootSplit {
  const s = lootSettings(config);
  return {
    id: ping.id,
    title: ping.title,
    contentName: ping.contentName,
    callerId: ping.callerId,
    channelId: ping.channelId,
    at: ping.closedAt ?? now,
    startAt: ping.startTimeUnix * 1000,
    createdBy: byUserId,
    createdAt: now,
    total: 0,
    repairs: 0,
    guildTaxPct: s.guildTaxPct,
    sellerPct: s.sellerPct,
    sellerId: ping.callerId,
    names: { [ping.callerId]: ping.callerName },
    roundTo: s.roundTo,
    members: participantsOf(ping).map((p) => ({ ...p, paid: false })),
  };
}

/** Indica si ya se pagó a todos. */
export function isFullyPaid(split: LootSplit): boolean {
  return split.members.length > 0 && [...split.members, ...(split.extras ?? [])].every((m) => m.paid);
}

/** CSV del historial (Premium), con una fila por jugador y reparto. */
export function splitsCsv(splits: LootSplit[]): string {
  const rows = [['fecha', 'salida', 'total', 'reparaciones', 'recargo_gremio', 'vendedor', 'neto', 'por_jugador', 'jugador', 'discord_id', 'cobra', 'pagado', 'falta']];
  for (const s of splits) {
    const b = computeSplit(s, s.members.length);
    for (const m of payeesOf(s)) {
      rows.push([
        new Date(s.at).toISOString().slice(0, 10),
        s.title,
        String(b.total),
        String(b.repairs),
        String(b.guildTax),
        String(b.sellerFee),
        String(b.net),
        String(m.extra ? 0 : b.perPlayer),
        m.name,
        m.userId,
        String(m.amount),
        m.paid ? 'si' : 'no',
        String(m.owed),
      ]);
    }
  }
  return rows.map((r) => r.map(csvCell).join(',')).join('\n');
}
