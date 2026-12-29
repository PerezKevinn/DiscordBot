/**
 * Cliente mínimo de Polar (polar.sh) para cobrar en dólares fuera de Colombia. Polar es el
 * "merchant of record": cobra al cliente, se encarga de los impuestos de cada país y paga al vendedor.
 *
 * Flujo de un pago:
 *  1. El servidor crea un checkout de Polar con el producto de Premium (POLAR_PRODUCT_ID) y el precio
 *     del paquete como precio puntual, con nuestro número de orden en metadata. El usuario paga en la
 *     página de Polar con tarjeta.
 *  2. Polar devuelve al usuario a success_url y crea una orden; la metadata del checkout se copia a
 *     la orden.
 *  3. Los cambios (pagada, reembolsada) llegan por webhook firmado (Standard Webhooks). Igual que con
 *     las otras pasarelas, el aviso no se da por bueno: se consulta la orden a la API con nuestro
 *     token y solo esa respuesta da o quita Premium.
 *
 * Variables de entorno: POLAR_ACCESS_TOKEN (Organization Access Token), POLAR_PRODUCT_ID (producto de
 * pago único), POLAR_WEBHOOK_SECRET (valida la firma de los avisos) y POLAR_TEST (sandbox salvo
 * POLAR_TEST=false).
 */
import { createHmac, timingSafeEqual } from 'node:crypto';
import type { OrderStatus } from '../utils/memberships';

/** Credenciales y modo de Polar leídos del entorno. */
export interface PolarEnv {
  accessToken: string;
  productId: string;
  /** Secreto del webhook (Settings → Webhooks) para validar los avisos; null si no está. */
  webhookSecret: string | null;
  /** Sandbox: usa sandbox-api.polar.sh y las órdenes se marcan como prueba. */
  test: boolean;
}

/** Lee la configuración del entorno. Devuelve null si falta el token o el producto (Polar desactivado). */
export function polarEnv(): PolarEnv | null {
  const { POLAR_ACCESS_TOKEN, POLAR_PRODUCT_ID, POLAR_WEBHOOK_SECRET, POLAR_TEST } = process.env;
  if (!POLAR_ACCESS_TOKEN || !POLAR_PRODUCT_ID) return null;
  // Sandbox por defecto: hace falta POLAR_TEST=false explícito para cobrar de verdad.
  return {
    accessToken: POLAR_ACCESS_TOKEN.trim(),
    productId: POLAR_PRODUCT_ID.trim(),
    webhookSecret: POLAR_WEBHOOK_SECRET?.trim() || null,
    test: POLAR_TEST !== 'false',
  };
}

const apiBase = (env: PolarEnv) => (env.test ? 'https://sandbox-api.polar.sh' : 'https://api.polar.sh');

/** Error de la API de Polar con el estado HTTP. */
export class PolarError extends Error {
  constructor(message: string, public status: number) {
    super(message);
  }
}

/** Llama a la API con el token. Timeout de 10 s. Devuelve el JSON, o null si la API responde 404. */
async function polarFetch<T>(env: PolarEnv, path: string, init: { method?: string; body?: unknown } = {}): Promise<T | null> {
  const res = await fetch(`${apiBase(env)}${path}`, {
    method: init.method ?? 'GET',
    headers: { 'Content-Type': 'application/json', Accept: 'application/json', Authorization: `Bearer ${env.accessToken}` },
    body: init.body === undefined ? undefined : JSON.stringify(init.body),
    signal: AbortSignal.timeout(10_000),
  });
  if (res.status === 404) return null;
  const data = (await res.json().catch(() => ({}))) as T & { detail?: unknown; error?: string };
  if (!res.ok) {
    const detail = typeof data.detail === 'string' ? data.detail : Array.isArray(data.detail) ? JSON.stringify(data.detail).slice(0, 200) : (data.error ?? '');
    const hint = res.status === 401 ? ': revisa POLAR_ACCESS_TOKEN y POLAR_TEST (los tokens de sandbox y de producción son distintos)' : '';
    throw new PolarError(`Polar respondió ${res.status} a ${init.method ?? 'GET'} ${path.split('?')[0]}${detail ? ` (${detail})` : ''}${hint}`, res.status);
  }
  return data;
}

/** Checkout de Polar; solo los campos que usa el bot. */
export interface PolarCheckout {
  id: string;
  /** open, expired, confirmed, succeeded, failed */
  status: string;
  url: string;
  metadata?: Record<string, unknown>;
}

/** Orden de Polar; solo los campos que usa el bot. Importes en centavos. */
export interface PolarOrder {
  id: string;
  /** draft, pending, paid, refunded, partially_refunded, void */
  status: string;
  paid: boolean;
  subtotal_amount: number;
  discount_amount: number;
  currency: string;
  checkout_id: string | null;
  metadata?: Record<string, unknown>;
}

/** Dólares a centavos sin errores de coma flotante (4.99 → 499). */
export const toCents = (usd: number) => Math.round(usd * 100);

/**
 * Crea el checkout de Polar y devuelve su id y la URL de pago. El precio del paquete va como precio
 * puntual del producto, así los precios siguen saliendo de PREMIUM_PRICE_USD_* y no hay que crear un
 * producto por paquete. Sin códigos de descuento: el importe tiene que coincidir con la orden.
 */
export async function createPolarCheckout(
  env: PolarEnv,
  p: { invoice: string; guildId: string; amount: number; successUrl: string; returnUrl: string; locale?: string }
): Promise<{ id: string; url: string }> {
  const checkout = await polarFetch<PolarCheckout>(env, '/v1/checkouts/', {
    method: 'POST',
    body: {
      products: [env.productId],
      prices: { [env.productId]: [{ amount_type: 'fixed', price_amount: toCents(p.amount), price_currency: 'usd' }] },
      metadata: { invoice: p.invoice, guild_id: p.guildId },
      allow_discount_codes: false,
      // Polar añade checkout_id={CHECKOUT_ID} con el id real al volver.
      success_url: `${p.successUrl}${p.successUrl.includes('?') ? '&' : '?'}checkout_id={CHECKOUT_ID}`,
      return_url: p.returnUrl,
      ...(p.locale ? { locale: p.locale } : {}),
    },
  });
  if (!checkout?.id || !checkout.url) throw new PolarError('Polar no devolvió el enlace de pago del checkout', 502);
  return { id: checkout.id, url: checkout.url };
}

/** Consulta un checkout. null si no existe o no es de esta organización. */
export function getPolarCheckout(env: PolarEnv, checkoutId: string): Promise<PolarCheckout | null> {
  return polarFetch<PolarCheckout>(env, `/v1/checkouts/${encodeURIComponent(checkoutId)}`);
}

/** Consulta una orden. null si no existe o no es de esta organización. */
export function getPolarOrder(env: PolarEnv, orderId: string): Promise<PolarOrder | null> {
  return polarFetch<PolarOrder>(env, `/v1/orders/${encodeURIComponent(orderId)}`);
}

/** Órdenes creadas por un checkout (normalmente una, o ninguna si aún no se pagó). */
export async function listPolarOrdersByCheckout(env: PolarEnv, checkoutId: string): Promise<PolarOrder[]> {
  const res = await polarFetch<{ items?: PolarOrder[] }>(env, `/v1/orders/?checkout_id=${encodeURIComponent(checkoutId)}&limit=10`);
  return res?.items ?? [];
}

/** Traduce el estado de una orden de Polar al de nuestras órdenes. null significa que la orden no cambia. */
export function mapPolarOrderStatus(status: string): Exclude<OrderStatus, 'created'> | null {
  switch (status) {
    case 'paid':
      return 'paid';
    case 'pending':
      return 'pending';
    case 'void':
      return 'rejected';
    case 'refunded':
      return 'reversed';
    default:
      return null; // draft, partially_refunded y similares: no cambian la orden.
  }
}

/** Comprueba que una orden de Polar corresponde a la nuestra: número de orden, importe y moneda. Devuelve el problema o null. */
export function polarOrderMismatch(o: PolarOrder, ours: { invoice: string; amount: number; currency: string }): string | null {
  const invoice = typeof o.metadata?.invoice === 'string' ? o.metadata.invoice : '';
  if (invoice !== ours.invoice) return `es de la orden ${invoice || '(sin referencia)'}, no de ${ours.invoice}`;
  if (o.currency?.toLowerCase() !== ours.currency.toLowerCase() || o.subtotal_amount !== toCents(ours.amount) || o.discount_amount !== 0) {
    return `importe ${(o.subtotal_amount / 100).toFixed(2)} ${o.currency} (descuento ${o.discount_amount}) no coincide con ${ours.amount.toFixed(2)} ${ours.currency}`;
  }
  return null;
}

/** Evento de webhook de Polar; solo los campos que usa el bot. */
export interface PolarWebhookEvent {
  type?: string;
  data?: { id?: string };
}

/**
 * Qué hay que consultar a la API para un aviso: la orden (pagada, actualizada, reembolsada) o el
 * checkout (por si el usuario cerró la pestaña). El contenido del aviso no se usa para nada más.
 * null si el evento no interesa.
 */
export function polarWebhookTarget(event: PolarWebhookEvent): { kind: 'order' | 'checkout'; id: string } | null {
  const id = event.data?.id;
  if (!id || !/^[A-Za-z0-9-]{8,64}$/.test(id)) return null;
  if (event.type === 'order.paid' || event.type === 'order.updated' || event.type === 'order.refunded' || event.type === 'order.created') return { kind: 'order', id };
  if (event.type === 'checkout.updated') return { kind: 'checkout', id };
  return null;
}

/** Margen de tiempo de los avisos (Standard Webhooks usa 5 minutos). */
const WEBHOOK_TOLERANCE_S = 5 * 60;

/**
 * Claves con las que Polar puede haber firmado, según cuándo se generó el secreto: desde el 2026-09-08,
 * lo que va tras "whsec_" descodificado de base64 (Standard Webhooks); antes, los bytes UTF-8 del
 * secreto entero. Se prueban las dos, como hace su SDK.
 */
function polarWebhookKeys(secret: string): Buffer[] {
  const keys = [Buffer.from(secret, 'utf8')];
  const encoded = /^whsec_([A-Za-z0-9+/]+={0,2})$/.exec(secret)?.[1];
  const decoded = encoded ? Buffer.from(encoded, 'base64') : null;
  if (decoded?.length) keys.push(decoded);
  return keys;
}

/**
 * Valida la firma de un aviso de Polar: HMAC-SHA256 de "id.timestamp.cuerpo", en base64 y con el
 * prefijo "v1,". La cabecera puede traer varias firmas separadas por espacios.
 */
export function verifyPolarWebhook(secret: string, headers: Record<string, string | string[] | undefined>, rawBody: string, now = Date.now()): boolean {
  const h = (name: string) => {
    const v = headers[name];
    return typeof v === 'string' ? v : '';
  };
  const id = h('webhook-id');
  const timestamp = h('webhook-timestamp');
  const signatures = h('webhook-signature');
  if (!id || !/^\d{1,12}$/.test(timestamp) || !signatures) return false;
  if (Math.abs(now / 1000 - Number(timestamp)) > WEBHOOK_TOLERANCE_S) return false;
  const valid = polarWebhookKeys(secret).map((key) =>
    Buffer.from(`v1,${createHmac('sha256', key).update(`${id}.${timestamp}.${rawBody}`).digest('base64')}`),
  );
  return signatures.split(' ').some((sig) => {
    const got = Buffer.from(sig);
    return valid.some((expected) => got.length === expected.length && timingSafeEqual(got, expected));
  });
}

/** Comprueba al arrancar que el token y el producto funcionan. Devuelve el aviso para el log, o null si todo cuadra. */
export async function checkPolarSetup(env: PolarEnv): Promise<string | null> {
  try {
    const product = await polarFetch<{ id: string; is_recurring?: boolean; is_archived?: boolean }>(env, `/v1/products/${encodeURIComponent(env.productId)}`);
    if (!product) return `Polar: el producto POLAR_PRODUCT_ID (${env.productId}) no existe en ${env.test ? 'sandbox' : 'producción'}.`;
    if (product.is_recurring) return 'Polar: el producto POLAR_PRODUCT_ID es una suscripción; tiene que ser de pago único.';
    if (product.is_archived) return 'Polar: el producto POLAR_PRODUCT_ID está archivado.';
  } catch (err) {
    return (err as Error).message;
  }
  console.log(`💳 Polar: token y producto válidos, modo ${env.test ? 'sandbox (prueba)' : 'producción'}.`);
  return null;
}
