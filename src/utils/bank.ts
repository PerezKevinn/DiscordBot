/**
 * Banco del gremio: el libro de cuentas de la plata de Albion. La plata de verdad está en el juego;
 * el bot lleva la cuenta de cuánto tiene cada miembro y cuánto tiene el gremio.
 *
 * Cada miembro tiene dos saldos:
 *  - Efectivo: plata que el gremio le debe y que aún no ha cobrado (regears en plata, transferencias
 *    recibidas, ajustes a favor).
 *  - Banco: plata que tiene guardada en el gremio (depósitos y lo que pasa de su efectivo).
 * Total = efectivo + banco, y es lo que ordena el ranking.
 *
 * La tesorería es la plata que ingresa al gremio, y con ella se pagan los saldos:
 *  - Entra: el recargo de cada reparto de loot (Premium) y los ingresos manuales.
 *  - Sale: los retiros pagados a los miembros y los gastos manuales.
 * Un depósito es plata que se le debe al miembro: se suma a su banco, no a la tesorería. Un regear
 * pagado en plata (Premium) también se abona solo al saldo del jugador. Los dos salen de la
 * tesorería cuando el jugador los retira.
 *
 * Retiros: el miembro pide sacar plata y la cantidad queda retenida (no la puede guardar, transferir
 * ni pedir dos veces) hasta que un banquero la paga en el juego y lo confirma, o la rechaza.
 * Al pagarla se descuenta del saldo (primero del efectivo y luego del banco) y de la tesorería.
 *
 * Se guarda por servidor en data/bank/<guildId>.json. Los saldos se guardan tal cual (no se
 * recalculan desde el historial), así que el historial se puede recortar sin perder nada.
 */
import crypto from 'crypto';
import fs from 'fs';
import path from 'path';
import { BankSettings, GuildConfig } from '../types/ping';
import { formatSilver, parseSilver } from './loot';
import { fromTier, getLimits } from './plans';

const DAY_MS = 24 * 60 * 60 * 1000;
const BANK_DIR = path.join(process.cwd(), 'data', 'bank');
/** Movimientos guardados por servidor; los más antiguos se descartan. */
const MAX_TX = 5000;
/** Solicitudes de retiro guardadas (las resueltas más antiguas se descartan). */
const MAX_REQUESTS = 500;
/** Retiros pendientes a la vez por miembro. */
export const MAX_PENDING_PER_USER = 3;
/** Cantidad máxima de un movimiento: 100 mil millones de plata. */
export const MAX_AMOUNT = 100_000_000_000;
/** Días de historial que se ven sin Premium. */
export const FREE_BANK_HISTORY_DAYS = 30;

/** Ajustes de un servidor que nunca los ha cambiado. */
export const DEFAULT_BANK: BankSettings = { enabled: true };

/** Error con un mensaje apto para mostrar al usuario tal cual. */
export class BankError extends Error {}

/** Cuenta de un miembro. */
export interface BankAccount {
  name: string;
  cash: number;
  bank: number;
}

/** Tipo de movimiento. */
export type BankTxKind = 'deposit' | 'withdraw' | 'adjust' | 'transfer' | 'store' | 'regear' | 'loot_tax' | 'treasury';

/** Nombre de cada tipo tal como se muestra. */
export const TX_LABEL: Record<BankTxKind, string> = {
  deposit: 'Depósito',
  withdraw: 'Retiro',
  adjust: 'Ajuste',
  transfer: 'Transferencia',
  store: 'Guardado en el banco',
  regear: 'Regear en plata',
  loot_tax: 'Recargo de loot',
  treasury: 'Tesorería',
};

/** Cambio en la cuenta de un miembro dentro de un movimiento. */
export interface BankDelta {
  userId: string;
  name: string;
  cash: number;
  bank: number;
}

/** Movimiento del banco. */
export interface BankTx {
  id: string;
  kind: BankTxKind;
  at: number;
  /** Quién lo registró. */
  by: string;
  deltas: BankDelta[];
  /** Cambio en la tesorería. */
  treasury: number;
  note?: string;
  /** Id del reparto de loot, del regear o del retiro con el que se relaciona. */
  ref?: string;
}

/** Estado de una solicitud de retiro. */
export type WithdrawStatus = 'pending' | 'paid' | 'rejected' | 'cancelled';

/** Solicitud de retiro. */
export interface WithdrawRequest {
  id: string;
  userId: string;
  name: string;
  amount: number;
  status: WithdrawStatus;
  createdAt: number;
  decidedBy?: string;
  decidedAt?: number;
  reason?: string;
  /** Mensaje con los botones del banquero, para editarlo al resolverla. */
  message?: { channelId: string; messageId: string };
}

interface GuildBank {
  accounts: Record<string, BankAccount>;
  treasury: number;
  tx: BankTx[];
  requests: WithdrawRequest[];
  /** Recargo ya abonado a la tesorería por cada reparto de loot, para corregirlo si cambia. */
  lootTax: Record<string, number>;
}

const cache = new Map<string, GuildBank>();

function filePath(guildId: string) {
  if (!/^\d{5,25}$/.test(guildId)) throw new Error(`guildId inválido: ${guildId}`);
  return path.join(BANK_DIR, `${guildId}.json`);
}

function load(guildId: string): GuildBank {
  const hit = cache.get(guildId);
  if (hit) return hit;
  let data: GuildBank = { accounts: {}, treasury: 0, tx: [], requests: [], lootTax: {} };
  const file = filePath(guildId);
  if (fs.existsSync(file)) {
    try {
      data = { ...data, ...(JSON.parse(fs.readFileSync(file, 'utf-8')) as Partial<GuildBank>) };
    } catch (err) {
      console.error(`Banco de ${guildId} dañado; se empieza de cero:`, err);
    }
  }
  cache.set(guildId, data);
  return data;
}

function save(guildId: string, data: GuildBank) {
  if (data.tx.length > MAX_TX) data.tx.splice(0, data.tx.length - MAX_TX);
  if (data.requests.length > MAX_REQUESTS) {
    const pending = data.requests.filter((r) => r.status === 'pending');
    // Con slice(-n) y n = 0 se quedarían todas: se calcula desde dónde cortar.
    const resolved = data.requests.filter((r) => r.status !== 'pending');
    const done = resolved.slice(Math.max(0, resolved.length - Math.max(0, MAX_REQUESTS - pending.length)));
    data.requests = [...done, ...pending].sort((a, b) => a.createdAt - b.createdAt);
  }
  if (!fs.existsSync(BANK_DIR)) fs.mkdirSync(BANK_DIR, { recursive: true });
  const file = filePath(guildId);
  const tmp = `${file}.tmp`;
  fs.writeFileSync(tmp, JSON.stringify(data), 'utf-8');
  fs.renameSync(tmp, file);
}

/** Borra el banco de un servidor (retención de datos). */
export function purgeBank(guildId: string) {
  cache.delete(guildId);
  const file = filePath(guildId);
  if (fs.existsSync(file)) fs.unlinkSync(file);
}

/** Libera la caché de un servidor sin tocar el archivo. */
export function evictBank(guildId: string) {
  cache.delete(guildId);
}

// ---------- Ajustes ----------

/** Ajustes del banco del servidor, completados con los valores por defecto. */
export function bankSettings(config: GuildConfig): BankSettings {
  return { ...DEFAULT_BANK, ...config.bank };
}

/**
 * Aplica un cambio parcial a los ajustes. null en un rol o canal lo quita. No guarda la config: lo
 * hace quien llama.
 */
export function updateBankSettings(config: GuildConfig, patch: { enabled?: boolean; bankerRoleId?: string | null; channelId?: string | null }): BankSettings {
  const prev = bankSettings(config);
  const next: BankSettings = {
    enabled: patch.enabled ?? prev.enabled,
    bankerRoleId: patch.bankerRoleId === undefined ? prev.bankerRoleId : patch.bankerRoleId ?? undefined,
    channelId: patch.channelId === undefined ? prev.channelId : patch.channelId ?? undefined,
  };
  config.bank = next;
  return next;
}

function assertEnabled(config: GuildConfig) {
  if (!bankSettings(config).enabled) throw new BankError('El banco está desactivado en este servidor (se activa en el panel).');
}

// ---------- Utilidades ----------

/**
 * Comprueba que una cantidad es un entero positivo dentro del máximo.
 * @param signed admite negativos (ajustes y tesorería), pero no 0.
 */
export function assertAmount(amount: number, signed = false) {
  const abs = Math.abs(amount);
  if (!Number.isSafeInteger(amount) || amount === 0 || abs > MAX_AMOUNT || (!signed && amount < 0)) {
    throw new BankError(signed ? 'La cantidad debe ser un número entero distinto de 0.' : 'La cantidad debe ser un número entero mayor que 0.');
  }
}

function newId(prefix: string) {
  return `${prefix}-${crypto.randomBytes(6).toString('hex')}`;
}

function validUser(userId: string) {
  if (!/^\d{5,25}$/.test(userId)) throw new BankError('Usuario no válido.');
}

function account(data: GuildBank, userId: string, name: string): BankAccount {
  const a = (data.accounts[userId] ||= { name: name.slice(0, 64), cash: 0, bank: 0 });
  if (name) a.name = name.slice(0, 64);
  return a;
}

/** Plata retenida por los retiros pendientes de un miembro. */
function heldOf(data: GuildBank, userId: string): number {
  return data.requests.filter((r) => r.userId === userId && r.status === 'pending').reduce((n, r) => n + r.amount, 0);
}

/** Descuenta de una cuenta, primero del efectivo y luego del banco. Devuelve el cambio. */
function debit(a: BankAccount, amount: number): { cash: number; bank: number } {
  const fromCash = Math.min(Math.max(a.cash, 0), amount);
  const fromBank = amount - fromCash;
  a.cash -= fromCash;
  a.bank -= fromBank;
  return { cash: -fromCash, bank: -fromBank };
}

function record(data: GuildBank, tx: Omit<BankTx, 'id'>): BankTx {
  const full: BankTx = { id: newId('tx'), ...tx, note: tx.note?.slice(0, 120) || undefined };
  data.tx.push(full);
  return full;
}

// ---------- Consultas ----------

/** Saldo de un miembro, con la plata retenida por retiros pendientes y la disponible. */
export function balanceOf(guildId: string, userId: string) {
  const data = load(guildId);
  const a = data.accounts[userId] ?? { name: '', cash: 0, bank: 0 };
  const held = heldOf(data, userId);
  const total = a.cash + a.bank;
  return { name: a.name, cash: a.cash, bank: a.bank, total, held, available: total - held };
}

/** Fila del ranking. */
export interface BankRankingRow {
  userId: string;
  name: string;
  cash: number;
  bank: number;
  total: number;
  rank: number;
}

/** Ranking por total (efectivo + banco). Los empates comparten puesto; las cuentas a 0 no salen. */
export function bankRanking(guildId: string): BankRankingRow[] {
  const rows = Object.entries(load(guildId).accounts)
    .map(([userId, a]) => ({ userId, name: a.name, cash: a.cash, bank: a.bank, total: a.cash + a.bank, rank: 0 }))
    .filter((r) => r.cash !== 0 || r.bank !== 0)
    .sort((a, b) => b.total - a.total || a.name.localeCompare(b.name));
  rows.forEach((r, i) => {
    r.rank = i > 0 && rows[i - 1].total === r.total ? rows[i - 1].rank : i + 1;
  });
  return rows;
}

/** Puesto de un miembro en el ranking, o null si no tiene saldo. */
export function rankOf(guildId: string, userId: string): number | null {
  return bankRanking(guildId).find((r) => r.userId === userId)?.rank ?? null;
}

/** Plata de la tesorería del gremio. */
export function treasuryOf(guildId: string): number {
  return load(guildId).treasury;
}

/** Totales del banco: tesorería, plata de los miembros (efectivo y banco) y retiros pendientes. */
export function bankTotals(guildId: string) {
  const data = load(guildId);
  let cash = 0;
  let bank = 0;
  for (const a of Object.values(data.accounts)) {
    cash += a.cash;
    bank += a.bank;
  }
  const pending = data.requests.filter((r) => r.status === 'pending');
  return { treasury: data.treasury, cash, bank, pendingCount: pending.length, pendingAmount: pending.reduce((n, r) => n + r.amount, 0) };
}

/**
 * Movimientos, del más reciente al más antiguo.
 * @param opts.userId solo los que tocan a ese miembro; opts.sinceDays solo los de esos últimos días.
 */
export function bankHistory(guildId: string, opts: { userId?: string; sinceDays?: number | null; limit?: number } = {}, now = Date.now()): BankTx[] {
  const from = opts.sinceDays ? now - opts.sinceDays * DAY_MS : 0;
  const out: BankTx[] = [];
  const list = load(guildId).tx;
  for (let i = list.length - 1; i >= 0 && out.length < (opts.limit ?? Infinity); i--) {
    const t = list[i];
    if (t.at < from) break;
    if (opts.userId && !t.deltas.some((d) => d.userId === opts.userId)) continue;
    out.push(t);
  }
  return out;
}

/** Solicitudes de retiro, de la más reciente a la más antigua. */
export function listWithdrawals(guildId: string, status?: WithdrawStatus): WithdrawRequest[] {
  return load(guildId)
    .requests.filter((r) => !status || r.status === status)
    .sort((a, b) => b.createdAt - a.createdAt);
}

/** Una solicitud de retiro por id. */
export function getWithdrawal(guildId: string, id: string): WithdrawRequest | undefined {
  return load(guildId).requests.find((r) => r.id === id);
}

// ---------- Movimientos ----------

/** Depósito (banquero): el miembro entregó plata en el juego; se suma a su banco (no a la tesorería). */
export function deposit(config: GuildConfig, userId: string, name: string, amount: number, by: string, note = '', now = Date.now()): BankTx {
  assertEnabled(config);
  validUser(userId);
  assertAmount(amount);
  const data = load(config.guildId);
  const a = account(data, userId, name);
  a.bank += amount;
  const tx = record(data, { kind: 'deposit', at: now, by, deltas: [{ userId, name: a.name, cash: 0, bank: amount }], treasury: 0, note });
  save(config.guildId, data);
  return tx;
}

/**
 * Ajuste (banquero): a favor se suma al efectivo; en contra se descuenta del efectivo y luego del
 * banco, sin tocar lo retenido por retiros pendientes.
 */
export function adjust(config: GuildConfig, userId: string, name: string, amount: number, by: string, note = '', now = Date.now()): BankTx {
  assertEnabled(config);
  validUser(userId);
  assertAmount(amount, true);
  const data = load(config.guildId);
  const a = account(data, userId, name);
  let delta = { cash: amount, bank: 0 };
  if (amount > 0) a.cash += amount;
  else {
    const available = a.cash + a.bank - heldOf(data, userId);
    if (-amount > available) throw new BankError(`No se puede quitar tanto: tiene ${formatSilver(available)} de plata disponible.`);
    delta = debit(a, -amount);
  }
  const tx = record(data, { kind: 'adjust', at: now, by, deltas: [{ userId, name: a.name, ...delta }], treasury: 0, note });
  save(config.guildId, data);
  return tx;
}

/** Pasa plata del efectivo al banco del propio miembro. amount null = todo el efectivo. */
export function storeCash(config: GuildConfig, userId: string, name: string, amount: number | null, now = Date.now()): BankTx {
  assertEnabled(config);
  validUser(userId);
  const data = load(config.guildId);
  const a = account(data, userId, name);
  const n = amount ?? a.cash;
  if (amount === null && n <= 0) throw new BankError('No tienes efectivo para guardar.');
  assertAmount(n);
  if (n > a.cash) throw new BankError('No tienes tanto efectivo.');
  a.cash -= n;
  a.bank += n;
  const tx = record(data, { kind: 'store', at: now, by: userId, deltas: [{ userId, name: a.name, cash: -n, bank: n }], treasury: 0 });
  save(config.guildId, data);
  return tx;
}

/** Transferencia de un miembro a otro: sale de lo disponible del que envía y entra al efectivo del otro. */
export function transfer(
  config: GuildConfig,
  from: { userId: string; name: string },
  to: { userId: string; name: string },
  amount: number,
  note = '',
  now = Date.now()
): BankTx {
  assertEnabled(config);
  validUser(from.userId);
  validUser(to.userId);
  if (from.userId === to.userId) throw new BankError('No puedes transferirte a ti mismo.');
  assertAmount(amount);
  const data = load(config.guildId);
  const src = account(data, from.userId, from.name);
  const available = src.cash + src.bank - heldOf(data, from.userId);
  if (amount > available) throw new BankError('No tienes tanta plata disponible.');
  const out = debit(src, amount);
  const dst = account(data, to.userId, to.name);
  dst.cash += amount;
  const tx = record(data, {
    kind: 'transfer',
    at: now,
    by: from.userId,
    deltas: [
      { userId: from.userId, name: src.name, ...out },
      { userId: to.userId, name: dst.name, cash: amount, bank: 0 },
    ],
    treasury: 0,
    note,
  });
  save(config.guildId, data);
  return tx;
}

/** Ingreso (positivo) o gasto (negativo) de la tesorería, registrado por un banquero. */
export function treasuryMove(config: GuildConfig, amount: number, by: string, note = '', now = Date.now()): BankTx {
  assertEnabled(config);
  assertAmount(amount, true);
  const data = load(config.guildId);
  data.treasury += amount;
  const tx = record(data, { kind: 'treasury', at: now, by, deltas: [], treasury: amount, note });
  save(config.guildId, data);
  return tx;
}

/**
 * Lleva a la tesorería lo que se queda el gremio de un reparto de loot (Premium). Si el reparto ya
 * había abonado algo, solo se apunta la diferencia. Con amount 0 (o el reparto borrado) se devuelve
 * lo abonado. Sin Premium o con el banco desactivado no se abona nada nuevo, pero sí se corrige lo
 * ya abonado.
 * @returns el movimiento, o null si no hubo cambio.
 */
export function syncLootTax(config: GuildConfig, split: { id: string; title: string }, amount: number, by: string, now = Date.now()): BankTx | null {
  const data = load(config.guildId);
  const prev = data.lootTax[split.id] ?? 0;
  const active = bankSettings(config).enabled && getLimits(config).bankPro;
  const next = active ? Math.max(0, Math.trunc(amount)) : prev > 0 && amount <= 0 ? 0 : prev;
  if (next === prev) return null;
  data.treasury += next - prev;
  if (next > 0) data.lootTax[split.id] = next;
  else delete data.lootTax[split.id];
  const tx = record(data, {
    kind: 'loot_tax',
    at: now,
    by,
    deltas: [],
    treasury: next - prev,
    note: prev ? `${split.title} (corrección)` : split.title,
    ref: split.id,
  });
  save(config.guildId, data);
  return tx;
}

/**
 * Regear pagado en plata (Premium): se abona al efectivo del jugador. La tesorería no cambia hasta
 * que el jugador lo retira. No cambia el estado del regear: lo hace quien llama.
 */
export function payRegear(config: GuildConfig, regear: { id: string; userId: string; userName: string; playerName: string }, amount: number, by: string, now = Date.now()): BankTx {
  assertEnabled(config);
  if (!getLimits(config).bankPro) throw new BankError(`Pagar regears en plata está disponible ${fromTier('bankPro')}.`);
  validUser(regear.userId);
  assertAmount(amount);
  const data = load(config.guildId);
  const a = account(data, regear.userId, regear.userName);
  a.cash += amount;
  const tx = record(data, {
    kind: 'regear',
    at: now,
    by,
    deltas: [{ userId: regear.userId, name: a.name, cash: amount, bank: 0 }],
    treasury: 0,
    note: `Regear de ${regear.playerName}`,
    ref: regear.id,
  });
  save(config.guildId, data);
  return tx;
}

/** Se comprueba antes de cambiar el estado del regear, para no entregarlo si el pago no se puede hacer. */
export function assertCanPayRegear(config: GuildConfig, amount: number) {
  assertEnabled(config);
  if (!getLimits(config).bankPro) throw new BankError(`Pagar regears en plata está disponible ${fromTier('bankPro')}.`);
  assertAmount(amount);
}

// ---------- Retiros ----------

/** Pide sacar plata: queda retenida hasta que un banquero la paga o la rechaza. */
export function requestWithdrawal(config: GuildConfig, userId: string, name: string, amount: number, now = Date.now()): WithdrawRequest {
  assertEnabled(config);
  validUser(userId);
  assertAmount(amount);
  const data = load(config.guildId);
  const a = account(data, userId, name);
  const pending = data.requests.filter((r) => r.userId === userId && r.status === 'pending');
  if (pending.length >= MAX_PENDING_PER_USER) throw new BankError(`Ya tienes ${MAX_PENDING_PER_USER} retiros pendientes. Espera a que te paguen o cancela alguno.`);
  const available = a.cash + a.bank - heldOf(data, userId);
  if (amount > available) throw new BankError('No tienes tanta plata disponible.');
  const req: WithdrawRequest = { id: newId('wd'), userId, name: a.name, amount, status: 'pending', createdAt: now };
  data.requests.push(req);
  save(config.guildId, data);
  return req;
}

/** Guarda el mensaje con los botones de una solicitud. */
export function setWithdrawalMessage(guildId: string, id: string, message: { channelId: string; messageId: string }) {
  const data = load(guildId);
  const r = data.requests.find((x) => x.id === id);
  if (!r) return;
  r.message = message;
  save(guildId, data);
}

/**
 * Resuelve una solicitud pendiente: 'paid' la descuenta del saldo (primero el efectivo) y de la
 * tesorería, que es con lo que se paga, y la apunta en el historial; 'rejected' y 'cancelled' solo
 * liberan la plata retenida.
 */
export function resolveWithdrawal(guildId: string, id: string, status: Exclude<WithdrawStatus, 'pending'>, by: string, reason?: string, now = Date.now()): WithdrawRequest {
  const data = load(guildId);
  const r = data.requests.find((x) => x.id === id);
  if (!r) throw new BankError('Esa solicitud ya no existe.');
  if (r.status !== 'pending') throw new BankError('Esa solicitud ya se resolvió.');
  if (status === 'cancelled' && by !== r.userId) throw new BankError('Solo quien la pidió puede cancelarla.');
  if (status === 'paid') {
    const a = account(data, r.userId, '');
    if (a.cash + a.bank < r.amount) throw new BankError('El miembro ya no tiene saldo suficiente para este retiro.');
    if (data.treasury < r.amount) {
      throw new BankError(`La tesorería no tiene plata suficiente (${formatSilver(data.treasury)}). Registra un ingreso en la tesorería o rechaza el retiro.`);
    }
    const delta = debit(a, r.amount);
    data.treasury -= r.amount;
    record(data, { kind: 'withdraw', at: now, by, deltas: [{ userId: r.userId, name: a.name, ...delta }], treasury: -r.amount, ref: r.id });
  }
  r.status = status;
  r.decidedBy = by;
  r.decidedAt = now;
  r.reason = status === 'rejected' ? reason?.slice(0, 200) || undefined : undefined;
  save(guildId, data);
  return r;
}

// ---------- Exportación ----------

/** Historial en CSV (separado por ;, para Excel en español). */
export function bankCsv(list: BankTx[]): string {
  const esc = (v: string | number) => {
    const s = String(v);
    return /[;"\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  };
  const rows = [['Fecha', 'Tipo', 'Miembro', 'Efectivo', 'Banco', 'Tesorería', 'Nota', 'Registrado por'].join(';')];
  for (const t of [...list].sort((a, b) => a.at - b.at)) {
    const date = new Date(t.at).toISOString().replace('T', ' ').slice(0, 16);
    const lines = t.deltas.length ? t.deltas : [null];
    lines.forEach((d, i) => {
      rows.push(
        [date, TX_LABEL[t.kind], d?.name ?? '', d?.cash ?? 0, d?.bank ?? 0, i === 0 ? t.treasury : 0, t.note ?? '', t.by].map(esc).join(';')
      );
    });
  }
  return rows.join('\n');
}

/**
 * Lee una cantidad con signo opcional: "+500k", "-1,5m", "2.000.000".
 * @returns null si no se entiende.
 */
export function parseSignedSilver(raw: string): number | null {
  const m = raw.trim().match(/^([+-]?)\s*(.+)$/);
  if (!m) return null;
  const n = parseSilver(m[2]);
  if (n === null) return null;
  return m[1] === '-' ? -n : n;
}
