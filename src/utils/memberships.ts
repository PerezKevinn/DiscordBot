/**
 * Membresías Premium. Un servidor es Premium si tiene vigente cualquiera de estas fuentes:
 *  - Suscripción de Discord (entitlement del SKU PREMIUM_SKU_ID): Discord cobra y renueva.
 *  - Premium por tiempo: concedido a mano por el dueño (panel o /plan-admin), por un código
 *    canjeado o por un paquete pagado con Mercado Pago.
 * Las fuentes no se pisan: cancelar la suscripción no borra los días canjeados, y al revés.
 *
 * Todo cambio queda en el historial (documento 'memberships' de docStore, en SQLite), junto con los códigos y las órdenes.
 * Este módulo también envía los avisos de vencimiento.
 */
import crypto from 'crypto';
import {
  ActionRowBuilder,
  ButtonBuilder,
  ButtonStyle,
  Client,
  EmbedBuilder,
  Entitlement,
  Events,
  PermissionFlagsBits,
} from 'discord.js';
import { GuildConfig, PaidTier } from '../types/ping';
import { ConfigManager } from './configManager';
import { panelUrl } from './panelLink';
import { reportError } from './alerts';
import { keepDamagedDoc } from './damagedFiles';
import {
  botBrandName,
  convertDuration,
  getEffectiveTier,
  PLAN_LIMITS,
  hasActiveSubscription,
  hasTimedPremium,
  isPaidTier,
  premiumEndsAt,
  premiumSkuId,
  premiumStoreUrl,
  tierLabel,
  tierRank,
  timedTier,
} from './plans';
import { readDoc, SINGLE, writeDoc } from './docStore';

const DAY_MS = 24 * 60 * 60 * 1000;
const MAX_HISTORY = 5000;
// El historial de Premium se guarda 2 años: es lo que dice la política de privacidad.
const HISTORY_RETENTION_MS = 2 * 365 * DAY_MS;
const WARN_BEFORE_MS = 3 * DAY_MS;
// Más que la vida del enlace de pago (3 días), con margen para pagos en efectivo que llegan tarde.
const UNPAID_ORDER_KEEP_MS = 60 * DAY_MS;
const CHECK_EVERY_MS = 60 * 60 * 1000;

/** Tipos de evento del historial de Premium. */
export type MembershipEventType =
  | 'grant' // El dueño fija el Premium (N días o de por vida).
  | 'extend' // El dueño suma días.
  | 'revoke' // El dueño lo quita.
  | 'code_redeemed'
  | 'subscription_started'
  | 'subscription_updated'
  | 'subscription_ended'
  | 'expired' // Se acabó el Premium por tiempo.
  | 'payment' // Pago aprobado (Mercado Pago; antes, ePayco).
  | 'payment_reversed' // Pago reembolsado o con contracargo: se descuentan sus días.
  | 'trial'; // Prueba gratuita por unirse al servidor de soporte.

/** Entrada del historial de Premium. */
export interface MembershipEvent {
  at: number;
  guildId: string;
  guildName?: string;
  type: MembershipEventType;
  /** Usuario que lo hizo: el dueño, quien canjea o quien paga. */
  actorId?: string;
  /** Días concedidos; null significa de por vida. */
  days?: number | null;
  /** Fin resultante del Premium por tiempo; null significa de por vida. */
  until?: number | null;
  code?: string;
  note?: string;
  /** Plan de pago del evento. Sin valor: Maestro (eventos de antes de los planes). */
  tier?: PaidTier;
}

/** Código canjeable por Premium. */
export interface RedeemCode {
  code: string;
  /** Días que da; null significa de por vida. */
  days: number | null;
  /** Plan que da. Sin valor: Maestro (códigos de antes de los planes). */
  tier?: PaidTier;
  maxUses: number;
  uses: Array<{ guildId: string; guildName?: string; userId: string; at: number }>;
  createdAt: number;
  createdBy: string;
  /** Fecha a partir de la cual el código ya no se puede canjear (no afecta al Premium ya dado). */
  expiresAt?: number;
  note?: string;
  disabled?: boolean;
}

/** Estado de una orden de pago. Solo 'reversed' es final (ver settleOrder). */
export type OrderStatus = 'created' | 'pending' | 'paid' | 'rejected' | 'reversed';

/** Compra de un paquete de Premium. No se guarda ningún dato del pagador. */
export interface PaymentOrder {
  /** Número de orden propio; es el external_reference en Mercado Pago y la metadata "invoice" en Polar. */
  invoice: string;
  /** Sin valor: orden antigua de ePayco. 'paypal' solo en órdenes antiguas (PayPal ya no se usa). */
  provider?: 'mercadopago' | 'paypal' | 'polar' | 'epayco';
  /** Id de la orden en la pasarela, si lo tiene (checkout de Polar). */
  providerOrderId?: string;
  guildId: string;
  guildName?: string;
  /** Usuario que inició el pago en el panel. */
  userId: string;
  packageId: string;
  /** Plan comprado. Sin valor: Maestro (órdenes de antes de los planes). */
  tier?: PaidTier;
  days: number;
  /** Importe en la moneda de la orden: pesos sin decimales o dólares con hasta dos. */
  amount: number;
  currency: 'COP' | 'USD';
  status: OrderStatus;
  test: boolean;
  createdAt: number;
  updatedAt: number;
  /** Id del pago en la pasarela. Antes se llamaba refPayco; load() migra el nombre. */
  paymentRef?: string;
  transactionId?: string;
  paidAt?: number;
  /** Se pagó con un plan de por vida, así que no sumó días: un reembolso tampoco los quita. */
  noDays?: boolean;
  /** Pagos de más de esta misma orden ya avisados, para reembolsarlos a mano. */
  extraPayments?: string[];
}

interface Store {
  codes: Record<string, RedeemCode>;
  history: MembershipEvent[];
  orders: Record<string, PaymentOrder>;
}

/** Error con un mensaje apto para mostrar al usuario tal cual. */
export class MembershipError extends Error {}

// ---------- Almacenamiento ----------
let store: Store | null = null;

function load(): Store {
  if (store) return store;
  try {
    const raw = readDoc<Partial<Store>>('memberships') ?? {};
    store = { codes: raw.codes ?? {}, history: raw.history ?? [], orders: raw.orders ?? {} };
    // Órdenes de ePayco guardadas con el nombre de campo antiguo.
    for (const o of Object.values(store.orders) as Array<PaymentOrder & { refPayco?: string }>) {
      if (o.refPayco && !o.paymentRef) o.paymentRef = o.refPayco;
      delete o.refPayco;
    }
  } catch (err) {
    // Datos ilegibles: se aparta una copia y se avisa.
    keepDamagedDoc('memberships', undefined, 'membresías, códigos y pagos', err);
    store = { codes: {}, history: [], orders: {} };
  }
  return store;
}

// Recorta historial y órdenes antes de guardar, para que no crezcan sin límite.
function persist() {
  const s = load();
  const cutoff = Date.now() - HISTORY_RETENTION_MS;
  s.history = s.history.filter((e) => e.at >= cutoff).slice(-MAX_HISTORY);
  // Las órdenes que nunca se pagaron se borran a los 60 días; el resto, con el mismo plazo que el historial.
  for (const [k, o] of Object.entries(s.orders)) {
    const stale = o.status === 'created' && Date.now() - o.createdAt > UNPAID_ORDER_KEEP_MS;
    if (stale || o.updatedAt < cutoff) delete s.orders[k];
  }
  writeDoc('memberships', SINGLE, s);
}

function log(event: Omit<MembershipEvent, 'at'> & { at?: number }) {
  load().history.push({ at: Date.now(), ...event });
  persist();
}

/** Historial de Premium, del evento más reciente al más antiguo. Por defecto, los últimos 200. */
export function getHistory(opts: { guildId?: string; limit?: number } = {}): MembershipEvent[] {
  const all = load().history;
  const filtered = opts.guildId ? all.filter((e) => e.guildId === opts.guildId) : all;
  return filtered.slice(-(opts.limit ?? 200)).reverse();
}

// ---------- Premium por tiempo concedido a mano ----------

/** Fija el Premium por tiempo de un plan: N días desde hoy, o de por vida si days es null. */
export function grantPremium(config: GuildConfig, days: number | null, actorId: string, note?: string, tier: PaidTier = 'master'): GuildConfig {
  config.plan = 'premium';
  config.premiumTier = tier;
  config.premiumUntil = days ? Date.now() + days * DAY_MS : undefined;
  config.premiumSource = 'manual';
  config.notices = {};
  ConfigManager.saveConfig(config);
  log({ guildId: config.guildId, guildName: config.guildName, type: 'grant', actorId, days, until: config.premiumUntil ?? null, note, tier });
  return config;
}

/** Suma días al Premium por tiempo de su plan actual (Maestro si no tiene), desde su fin o desde hoy. */
export function extendPremium(config: GuildConfig, days: number, actorId: string, note?: string): GuildConfig {
  const tier = hasTimedPremium(config) ? timedTier(config) : 'master';
  addDays(config, days, tier);
  config.premiumSource = 'manual';
  ConfigManager.saveConfig(config);
  log({ guildId: config.guildId, guildName: config.guildName, type: 'extend', actorId, days, until: config.premiumUntil ?? null, note, tier });
  return config;
}

/** Quita el Premium por tiempo. La suscripción de Discord, si la hay, solo la puede cancelar quien paga. */
export function revokePremium(config: GuildConfig, actorId: string, note?: string): GuildConfig {
  config.plan = 'free';
  config.premiumTier = undefined;
  config.premiumUntil = undefined;
  config.premiumSource = undefined;
  ConfigManager.saveConfig(config);
  log({ guildId: config.guildId, guildName: config.guildName, type: 'revoke', actorId, note });
  return config;
}

/**
 * Suma días de un plan desde el fin actual si sigue vigente, o desde ahora. Si el servidor tenía
 * otro plan vigente, los días que le quedaban se convierten al plan nuevo según lo que valen (10 días
 * de Maestro son 25 de Adepto), así nunca se pierde lo pagado. No guarda la config.
 */
function addDays(config: GuildConfig, days: number, tier: PaidTier) {
  const now = Date.now();
  const active = hasTimedPremium(config);
  if (active && !config.premiumUntil) {
    throw new MembershipError(`Este servidor ya tiene ${tierLabel(timedTier(config))} de por vida.`);
  }
  const remaining = active && config.premiumUntil ? config.premiumUntil - now : 0;
  const base = now + convertDuration(remaining, active ? timedTier(config) : tier, tier);
  config.plan = 'premium';
  config.premiumTier = tier;
  config.premiumUntil = Math.round(base + days * DAY_MS);
  config.notices = {};
}

/** Qué pasaría con los días que quedan al comprar o canjear otro plan: para avisar antes de pagar. */
export function tierChangePreview(config: GuildConfig, tier: PaidTier, now = Date.now()): { from: PaidTier; remainingDays: number; convertedDays: number } | null {
  if (!hasTimedPremium(config, now) || !config.premiumUntil) return null;
  const from = timedTier(config);
  if (from === tier) return null;
  const remainingDays = (config.premiumUntil - now) / DAY_MS;
  return { from, remainingDays, convertedDays: convertDuration(remainingDays, from, tier) };
}

// ---------- Prueba gratuita ----------

/** Días de la prueba de Premium por unirse al servidor de soporte. */
export const TRIAL_DAYS = 7;
/** La prueba da el plan Maestro: se prueba lo mejor y luego se decide. */
export const TRIAL_TIER: PaidTier = 'master';

/**
 * Motivo por el que un servidor o un usuario no puede activar la prueba, o null si puede. Se mira
 * en el historial: una prueba por servidor y por usuario, y solo en servidores sin Premium ahora
 * ni antes. Sin userId solo se comprueba el servidor.
 */
export function trialBlocker(config: GuildConfig, userId?: string): string | null {
  const history = load().history;
  if (history.some((e) => e.type === 'trial' && e.guildId === config.guildId)) return 'Este servidor ya usó su prueba gratuita.';
  if (userId && history.some((e) => e.type === 'trial' && e.actorId === userId)) return 'Ya activaste una prueba gratuita en otro servidor.';
  if (getEffectiveTier(config) !== 'free') return 'Este servidor ya tiene un plan de pago.';
  const hadPremium = history.some((e) => e.guildId === config.guildId && ['grant', 'extend', 'code_redeemed', 'payment', 'subscription_started'].includes(e.type));
  if (hadPremium) return 'La prueba es para servidores que nunca han tenido un plan de pago.';
  return null;
}

/** Activa la prueba de Premium. Devuelve cuándo termina. Lanza MembershipError si no se puede. */
export function startTrial(config: GuildConfig, userId: string): number {
  const blocker = trialBlocker(config, userId);
  if (blocker) throw new MembershipError(blocker);
  addDays(config, TRIAL_DAYS, TRIAL_TIER);
  config.premiumSource = 'trial';
  ConfigManager.saveConfig(config);
  log({ guildId: config.guildId, guildName: config.guildName, type: 'trial', actorId: userId, days: TRIAL_DAYS, until: config.premiumUntil ?? null, tier: TRIAL_TIER });
  return config.premiumUntil!;
}

// ---------- Códigos canjeables ----------
const CODE_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'; // Sin 0/O ni 1/I, que se confunden al copiarlos.

function randomCode(): string {
  const bytes = crypto.randomBytes(8);
  const chars = [...bytes].map((b) => CODE_ALPHABET[b % CODE_ALPHABET.length]).join('');
  return `MASS-${chars.slice(0, 4)}-${chars.slice(4)}`;
}

/**
 * Normaliza lo que escribe el usuario al formato MASS-XXXX-XXXX: acepta minúsculas, sin guiones
 * o sin el prefijo. Si no tiene 8 caracteres, lo devuelve en mayúsculas para que falle la búsqueda.
 */
export function normalizeCode(input: string): string {
  const clean = input.toUpperCase().replace(/[^A-Z0-9]/g, '');
  const body = clean.startsWith('MASS') ? clean.slice(4) : clean;
  return body.length === 8 ? `MASS-${body.slice(0, 4)}-${body.slice(4)}` : input.trim().toUpperCase();
}

/** Crea `count` códigos con las mismas condiciones y los guarda. */
export function createCodes(opts: {
  days: number | null;
  tier?: PaidTier;
  maxUses: number;
  count: number;
  expiresInDays?: number | null;
  note?: string;
  actorId: string;
}): RedeemCode[] {
  const s = load();
  const created: RedeemCode[] = [];
  for (let i = 0; i < opts.count; i++) {
    let code = randomCode();
    while (s.codes[code]) code = randomCode();
    const entry: RedeemCode = {
      code,
      days: opts.days,
      tier: opts.tier ?? 'master',
      maxUses: opts.maxUses,
      uses: [],
      createdAt: Date.now(),
      createdBy: opts.actorId,
      expiresAt: opts.expiresInDays ? Date.now() + opts.expiresInDays * DAY_MS : undefined,
      note: opts.note || undefined,
    };
    s.codes[code] = entry;
    created.push(entry);
  }
  persist();
  return created;
}

/** Todos los códigos, del más reciente al más antiguo. */
export function listCodes(): RedeemCode[] {
  return Object.values(load().codes).sort((a, b) => b.createdAt - a.createdAt);
}

/** Activa o desactiva un código. Lanza MembershipError si no existe. */
export function setCodeDisabled(code: string, disabled: boolean): RedeemCode {
  const entry = load().codes[code];
  if (!entry) throw new MembershipError('Código no encontrado.');
  entry.disabled = disabled;
  persist();
  return entry;
}

/** Borra un código sin usar. Los usados no se borran para no perder su rastro en el historial. */
export function deleteCode(code: string): void {
  const s = load();
  if (!s.codes[code]) throw new MembershipError('Código no encontrado.');
  if (s.codes[code].uses.length > 0) throw new MembershipError('Ese código ya se usó: desactívalo en vez de borrarlo.');
  delete s.codes[code];
  persist();
}

/** Estado de un código. Si se cumplen varios, manda el primero de: desactivado, agotado, caducado. */
export function codeStatus(c: RedeemCode, now = Date.now()): 'active' | 'used' | 'expired' | 'disabled' {
  if (c.disabled) return 'disabled';
  if (c.uses.length >= c.maxUses) return 'used';
  if (c.expiresAt && c.expiresAt < now) return 'expired';
  return 'active';
}

// Freno contra probar códigos al azar: 5 fallos cada 15 min por usuario.
const failedAttempts = new Map<string, { count: number; resetAt: number }>();

/**
 * Canjea un código para el servidor y guarda la config. Lanza MembershipError con el motivo si no
 * se puede; los fallos cuentan para el límite de intentos del usuario.
 */
export function redeemCode(input: string, config: GuildConfig, userId: string): { days: number | null; until: number | null; tier: PaidTier } {
  const now = Date.now();
  const fails = failedAttempts.get(userId);
  if (fails && fails.resetAt > now && fails.count >= 5) {
    throw new MembershipError('Demasiados intentos fallidos. Prueba de nuevo en unos minutos.');
  }
  const fail = (msg: string): never => {
    const f = fails && fails.resetAt > now ? fails : { count: 0, resetAt: now + 15 * 60 * 1000 };
    f.count++;
    failedAttempts.set(userId, f);
    throw new MembershipError(msg);
  };

  const code = normalizeCode(input);
  const entry = load().codes[code];
  if (!entry) return fail('Ese código no existe. Revisa que esté bien escrito.');
  const status = codeStatus(entry, now);
  if (status === 'disabled') return fail('Ese código está desactivado.');
  if (status === 'expired') return fail('Ese código ya caducó.');
  if (status === 'used') return fail('Ese código ya se usó.');
  if (entry.uses.some((u) => u.guildId === config.guildId)) return fail('Este servidor ya canjeó ese código.');

  const tier: PaidTier = isPaidTier(entry.tier) ? entry.tier : 'master';
  if (entry.days === null) {
    if (hasTimedPremium(config, now) && !config.premiumUntil && tierRank(timedTier(config)) >= tierRank(tier)) {
      return fail(`Este servidor ya tiene ${tierLabel(timedTier(config))} de por vida.`);
    }
    config.plan = 'premium';
    config.premiumTier = tier;
    config.premiumUntil = undefined;
    config.notices = {};
  } else {
    addDays(config, entry.days, tier); // Lanza si ya es de por vida.
  }
  config.premiumSource = 'code';
  entry.uses.push({ guildId: config.guildId, guildName: config.guildName, userId, at: now });
  ConfigManager.saveConfig(config);
  failedAttempts.delete(userId);
  log({
    guildId: config.guildId,
    guildName: config.guildName,
    type: 'code_redeemed',
    actorId: userId,
    days: entry.days,
    until: config.premiumUntil ?? null,
    code,
    tier,
  });
  return { days: entry.days, until: config.premiumUntil ?? null, tier };
}

// ---------- Pagos (paquetes prepagados) ----------

/** Crea una orden en estado 'created' con un número de orden único (MU-XXXXXXXXXXXX). */
export function createOrder(o: Omit<PaymentOrder, 'invoice' | 'status' | 'createdAt' | 'updatedAt'>): PaymentOrder {
  const s = load();
  let invoice = `MU-${crypto.randomBytes(6).toString('hex').toUpperCase()}`;
  while (s.orders[invoice]) invoice = `MU-${crypto.randomBytes(6).toString('hex').toUpperCase()}`;
  const now = Date.now();
  const order: PaymentOrder = { ...o, invoice, status: 'created', createdAt: now, updatedAt: now };
  s.orders[invoice] = order;
  persist();
  return order;
}

/** Busca una orden por su número. */
export function getOrder(invoice: string): PaymentOrder | undefined {
  return load().orders[invoice];
}

/** Órdenes de la más reciente a la más antigua, opcionalmente de un solo servidor. Por defecto, 100. */
export function listOrders(opts: { guildId?: string; limit?: number } = {}): PaymentOrder[] {
  return Object.values(load().orders)
    .filter((o) => !opts.guildId || o.guildId === opts.guildId)
    .sort((a, b) => b.createdAt - a.createdAt)
    .slice(0, opts.limit ?? 100);
}

/**
 * Órdenes que conviene volver a consultar en la pasarela por si se perdió un aviso: las que no están
 * pagadas, de los últimos 7 días, y con `deep` también las pagadas en los últimos 90 (reembolsos).
 */
export function ordersToReview(provider: 'mercadopago' | 'polar', deep: boolean, now = Date.now()): PaymentOrder[] {
  return Object.values(load().orders).filter((o) => {
    if (o.provider !== provider) return false;
    if (o.status === 'paid') return deep && now - (o.paidAt ?? o.updatedAt) < 90 * DAY_MS;
    return o.status !== 'reversed' && now - o.createdAt < 7 * DAY_MS;
  });
}

/** Importe con su moneda para el historial: "$15.000 COP" o "$4.99 USD". */
export const money = (n: number, currency: PaymentOrder['currency'] = 'COP') =>
  currency === 'USD' ? `$${n.toFixed(2)} USD` : `$${n.toLocaleString('es-CO')} COP`;

/** Guarda el id de la orden en la pasarela (p. ej. el checkout de Polar) en nuestra orden. */
export function setProviderOrderId(invoice: string, providerOrderId: string) {
  const order = load().orders[invoice];
  if (!order) throw new MembershipError(`Orden desconocida: ${invoice}`);
  order.providerOrderId = providerOrderId;
  order.updatedAt = Date.now();
  persist();
}

/**
 * Aplica a una orden el estado que confirma la pasarela. Es idempotente: la pasarela reintenta
 * los avisos y un mismo pago nunca suma días dos veces.
 *
 * Con Mercado Pago una orden puede tener varios intentos de pago (p. ej. una tarjeta rechazada
 * y luego otra aprobada), así que 'rejected' no es un estado final.
 *
 * @returns La orden, si cambió de estado y si es un pago de más que aún no se había señalado.
 */
export function settleOrder(
  invoice: string,
  next: Exclude<OrderStatus, 'created'>,
  ref: { paymentRef?: string; transactionId?: string }
): { order: PaymentOrder; changed: boolean; duplicate?: boolean } {
  const order = load().orders[invoice];
  if (!order) throw new MembershipError(`Orden desconocida: ${invoice}`);
  const prev = order.status;
  const otherPayment = Boolean(ref.paymentRef && order.paymentRef && ref.paymentRef !== order.paymentRef);

  if (prev === 'paid' && next === 'paid' && otherPayment) {
    // El usuario pagó dos veces la misma orden: los días ya se dieron una vez y no se repiten.
    if (order.extraPayments?.includes(ref.paymentRef!)) return { order, changed: false };
    order.extraPayments = [...(order.extraPayments ?? []), ref.paymentRef!];
    persist();
    return { order, changed: false, duplicate: true };
  }
  // Transiciones permitidas. Una orden pagada solo pasa a 'reversed', y solo por ese mismo pago;
  // 'reversed' solo sale con un pago nuevo en el mismo enlace.
  const allowed =
    prev === 'created' || prev === 'pending'
      ? true
      : prev === 'rejected'
        ? next === 'paid' || next === 'pending'
        : prev === 'paid'
          ? next === 'reversed' && !otherPayment
          : next === 'paid' && otherPayment;
  if (!allowed || prev === next) return { order, changed: false };

  order.status = next;
  order.updatedAt = Date.now();
  order.paymentRef = ref.paymentRef ?? order.paymentRef;
  order.transactionId = ref.transactionId ?? order.transactionId;

  const config = ConfigManager.getConfig(order.guildId, order.guildName);
  const tier: PaidTier = isPaidTier(order.tier) ? order.tier : 'master';
  if (next === 'paid') {
    order.paidAt = Date.now();
    order.noDays = undefined;
    if (hasTimedPremium(config) && !config.premiumUntil) {
      // Ya era de por vida: el pago se registra pero no hay días que sumar.
      order.noDays = true;
      log({ guildId: order.guildId, guildName: config.guildName, type: 'payment', actorId: order.userId, days: order.days, until: null, tier, note: `${money(order.amount, order.currency)} · ref ${order.paymentRef ?? '?'} · ya tenía un plan de por vida` });
    } else {
      addDays(config, order.days, tier);
      config.premiumSource = 'payment';
      ConfigManager.saveConfig(config);
      log({ guildId: order.guildId, guildName: config.guildName, type: 'payment', actorId: order.userId, days: order.days, until: config.premiumUntil ?? null, tier, note: `${money(order.amount, order.currency)} · ref ${order.paymentRef ?? '?'}${order.test ? ' · PRUEBA' : ''}` });
    }
  } else if (next === 'reversed') {
    // Solo si esta orden llegó a sumar días: si no, se quitarían los de otro pago.
    const applied = prev === 'paid' && !order.noDays;
    if (applied && hasTimedPremium(config) && config.premiumUntil) {
      // Se descuentan los días pagados, convertidos al plan que tiene ahora el servidor.
      config.premiumUntil -= Math.round(convertDuration(order.days * DAY_MS, tier, timedTier(config)));
      if (config.premiumUntil <= Date.now()) {
        config.plan = 'free';
        config.premiumTier = undefined;
        config.premiumUntil = undefined;
        config.premiumSource = undefined;
      }
      ConfigManager.saveConfig(config);
    }
    log({ guildId: order.guildId, guildName: config.guildName, type: 'payment_reversed', actorId: order.userId, days: applied ? order.days : undefined, until: config.premiumUntil ?? null, tier, note: `${money(order.amount, order.currency)} · ref ${order.paymentRef ?? '?'}${applied ? '' : ' · no había sumado días'}` });
  }
  persist();
  return { order, changed: true };
}

// ---------- Suscripciones de Discord ----------

function isPremiumEntitlement(e: Entitlement): e is Entitlement & { guildId: string } {
  const sku = premiumSkuId();
  return Boolean(sku && e.skuId === sku && e.guildId);
}

/**
 * Aplica un entitlement de Discord a la config del servidor.
 * @param removed true cuando llega por EntitlementDelete.
 * @returns El tipo de evento registrado, o null si no cambió nada relevante.
 */
export function applyEntitlement(client: Client, e: Entitlement, removed = false): MembershipEventType | null {
  if (!isPremiumEntitlement(e)) return null;
  const guildName = client.guilds.cache.get(e.guildId)?.name;
  const config = ConfigManager.getConfig(e.guildId, guildName);
  const prev = config.subscription;
  const active = !removed && !e.deleted && e.isActive();
  const next = {
    entitlementId: e.id,
    userId: e.userId,
    startsAt: e.startsTimestamp ?? undefined,
    endsAt: e.endsTimestamp ?? undefined,
    active,
    updatedAt: Date.now(),
  };

  // Un entitlement inactivo distinto del vigente (p. ej. una suscripción anterior) no debe pisarlo.
  if (!active && prev?.active && prev.entitlementId !== e.id) return null;

  const same = prev && prev.entitlementId === next.entitlementId && prev.active === next.active && prev.endsAt === next.endsAt;
  if (same) return null;

  config.subscription = next;
  if (active) config.notices = {};
  ConfigManager.saveConfig(config);

  const type: MembershipEventType = !active
    ? 'subscription_ended'
    : !prev?.active || prev.entitlementId !== e.id
      ? 'subscription_started'
      : 'subscription_updated';
  log({
    guildId: e.guildId,
    guildName: config.guildName,
    type,
    actorId: e.userId,
    until: next.endsAt ?? null,
    note: next.endsAt && active ? 'Cancelada: no se renovará' : undefined,
  });
  return type;
}

/**
 * Descarga de Discord todas las suscripciones vigentes y corrige las guardadas, incluidas las
 * que terminaron con el bot apagado.
 */
export async function syncEntitlements(client: Client): Promise<{ active: number; ended: number }> {
  const sku = premiumSkuId();
  if (!sku || !client.application) return { active: 0, ended: 0 };
  const seen = new Set<string>();
  let after: string | undefined;
  for (let page = 0; page < 100; page++) {
    const batch = await client.application.entitlements.fetch({ skus: [sku], excludeEnded: true, limit: 100, after, cache: false });
    for (const e of batch.values()) {
      if (!isPremiumEntitlement(e)) continue;
      if (e.isActive()) seen.add(e.guildId);
      applyEntitlement(client, e);
    }
    if (batch.size < 100) break;
    // Los ids son snowflakes: se comparan como BigInt para paginar desde el más alto.
    after = [...batch.keys()].sort((a, b) => (BigInt(a) < BigInt(b) ? -1 : 1)).pop();
  }

  // Las guardadas como activas que Discord ya no devuelve terminaron mientras el bot estaba apagado.
  let ended = 0;
  for (const guildId of ConfigManager.listStoredGuildIds()) {
    const stored = ConfigManager.peekConfig(guildId);
    if (!stored?.subscription?.active || seen.has(guildId)) continue;
    const config = ConfigManager.getConfig(guildId);
    config.subscription = { ...config.subscription!, active: false, updatedAt: Date.now() };
    ConfigManager.saveConfig(config);
    log({ guildId, guildName: config.guildName, type: 'subscription_ended', actorId: config.subscription.userId });
    ended++;
  }
  return { active: seen.size, ended };
}

// ---------- Avisos de vencimiento ----------

function noticeComponents(guildId: string) {
  const row = new ActionRowBuilder<ButtonBuilder>();
  const store = premiumStoreUrl();
  if (store) row.addComponents(new ButtonBuilder().setStyle(ButtonStyle.Link).setURL(store).setLabel('Suscribirse a Maestro').setEmoji('💎'));
  const panel = panelUrl(guildId, 'plan');
  if (panel) {
    const sells = Boolean(process.env.MP_ACCESS_TOKEN);
    row.addComponents(
      new ButtonBuilder().setStyle(ButtonStyle.Link).setURL(panel).setLabel(sells ? 'Renovar el plan' : 'Ver el plan').setEmoji(sells ? '💎' : '🖥️')
    );
  }
  return row.components.length ? [row] : [];
}

// Avisa al dueño del servidor por MD; si no se puede, en el canal de pings o el de sistema.
async function notifyGuild(client: Client, guildId: string, embed: EmbedBuilder) {
  const guild = client.guilds.cache.get(guildId);
  if (!guild) return;
  const payload = { embeds: [embed], components: noticeComponents(guildId) };
  try {
    const owner = await guild.fetchOwner();
    await owner.send(payload);
    return;
  } catch {
    // MD cerrados: se intenta en el servidor.
  }
  const config = ConfigManager.getConfig(guildId);
  const me = guild.members.me;
  for (const id of [config.pingTargetChannelId, guild.systemChannelId]) {
    const channel = id ? guild.channels.cache.get(id) : undefined;
    if (!channel?.isTextBased() || !me || !channel.permissionsFor(me)?.has(PermissionFlagsBits.SendMessages)) continue;
    try {
      await channel.send(payload);
      return;
    } catch {
      // Se prueba con el siguiente canal.
    }
  }
}

function noticeEmbed(config: GuildConfig, title: string, text: string) {
  return new EmbedBuilder()
    .setColor(0xd4af37)
    .setAuthor({ name: `${botBrandName()} • ${config.guildName}`.slice(0, 256) })
    .setTitle(title)
    .setDescription(text);
}

/**
 * Revisa los vencimientos de todos los servidores donde está el bot: avisa 3 días antes y cuando
 * vuelven a gratis, y limpia el Premium por tiempo vencido. Cada aviso se envía una sola vez por
 * fecha de fin (config.notices).
 */
export async function checkExpirations(client: Client, now = Date.now()) {
  for (const guild of client.guilds.cache.values()) {
    const config = ConfigManager.getConfig(guild.id, guild.name);
    config.notices ||= {};
    let changed = false;

    // 1. Se acabó el Premium por tiempo.
    if (config.plan === 'premium' && config.premiumUntil && config.premiumUntil <= now) {
      const endedAt = config.premiumUntil;
      const endedTier = timedTier(config);
      config.plan = 'free';
      config.premiumTier = undefined;
      config.premiumUntil = undefined;
      config.premiumSource = undefined;
      changed = true;
      log({ guildId: guild.id, guildName: config.guildName, type: 'expired', until: endedAt, tier: endedTier });
      if (!hasActiveSubscription(config, now) && config.notices.expiredFor !== endedAt) {
        config.notices.expiredFor = endedAt;
        await notifyGuild(
          client,
          guild.id,
          noticeEmbed(
            config,
            `Tu plan ${tierLabel(endedTier)} terminó`,
            `**${guild.name}** volvió al plan gratis (${tierLabel('free')}). Tus contenidos y ajustes se conservan, pero solo quedan activos ${PLAN_LIMITS.free.maxContentTypes} contenidos, ${PLAN_LIMITS.free.maxTicketTypes} tipos de ticket y ${PLAN_LIMITS.free.maxTicketPanels} panel de tickets (elige cuáles en el panel web); la marca propia deja de mostrarse en los pings.`
          )
        );
      }
    }

    // 2. La suscripción cancelada llegó a su fin.
    const sub = config.subscription;
    if (sub?.active && sub.endsAt && sub.endsAt <= now) {
      config.subscription = { ...sub, active: false, updatedAt: now };
      changed = true;
      log({ guildId: guild.id, guildName: config.guildName, type: 'subscription_ended', actorId: sub.userId, until: sub.endsAt });
      if (getEffectiveTier(config, now) === 'free' && config.notices.expiredFor !== sub.endsAt) {
        config.notices.expiredFor = sub.endsAt;
        await notifyGuild(client, guild.id, noticeEmbed(config, 'Tu suscripción terminó', `**${guild.name}** volvió a ${tierLabel('free')} (gratis). Puedes suscribirte otra vez cuando quieras.`));
      }
    }

    // 3. Aviso previo al vencimiento.
    const endsAt = premiumEndsAt(config, now);
    if (endsAt && endsAt - now <= WARN_BEFORE_MS && config.notices.warnedFor !== endsAt) {
      config.notices.warnedFor = endsAt;
      changed = true;
      await notifyGuild(
        client,
        guild.id,
        noticeEmbed(
          config,
          `Tu plan ${tierLabel(getEffectiveTier(config, now))} está por vencer`,
          `El plan de **${guild.name}** termina <t:${Math.floor(endsAt / 1000)}:R> (<t:${Math.floor(endsAt / 1000)}:f>).\nPara no perder la marca propia y los límites ampliados, renueva o canjea un código con \`/canjear\`.`
        )
      );
    }

    if (changed) ConfigManager.saveConfig(config);
  }
}

/**
 * Escucha los eventos de entitlements, sincroniza al arrancar y programa la revisión de
 * vencimientos (cada hora) y la resincronización con Discord (cada 12 h).
 */
export function startMemberships(client: Client) {
  client.on(Events.EntitlementCreate, (e) => void applyEntitlement(client, e));
  client.on(Events.EntitlementUpdate, (_old, e) => void applyEntitlement(client, e));
  client.on(Events.EntitlementDelete, (e) => void applyEntitlement(client, e, true));

  const run = async () => {
    try {
      const r = await syncEntitlements(client);
      if (premiumSkuId()) console.log(`💎 Suscripciones: ${r.active} activas${r.ended ? `, ${r.ended} terminadas mientras el bot estaba apagado` : ''}.`);
    } catch (err) {
      void reportError('Sincronizar suscripciones de Discord', err);
    }
    try {
      await checkExpirations(client);
    } catch (err) {
      void reportError('Revisar vencimientos de Premium', err);
    }
  };
  void run();
  setInterval(() => void checkExpirations(client).catch((err) => void reportError('Revisar vencimientos de Premium', err)), CHECK_EVERY_MS).unref();
  // Por si se perdió algún evento de entitlement con el bot conectado.
  setInterval(() => void syncEntitlements(client).catch(() => null), 12 * CHECK_EVERY_MS).unref();
}
