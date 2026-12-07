/**
 * Cliente mínimo de PayPal (Orders v2) para cobrar en dólares fuera de Colombia.
 *
 * Flujo de un pago:
 *  1. El servidor crea una orden de PayPal con el número de orden propio en custom_id e invoice_id
 *     y redirige al usuario al enlace "payer-action", donde paga con su cuenta PayPal o con tarjeta.
 *  2. PayPal devuelve al usuario a return_url y el servidor captura la orden: solo entonces se cobra.
 *  3. Los cambios posteriores (pagos pendientes que se completan, reembolsos, contracargos) llegan por
 *     webhook. Igual que con Mercado Pago, el aviso no se da por bueno: se consulta la captura a la
 *     API con nuestras credenciales y solo esa respuesta da o quita Premium.
 *
 * Variables de entorno: PAYPAL_CLIENT_ID, PAYPAL_CLIENT_SECRET, PAYPAL_WEBHOOK_ID (opcional, valida
 * la firma de los avisos) y PAYPAL_TEST (sandbox salvo PAYPAL_TEST=false).
 */
import type { OrderStatus } from '../utils/memberships';

/** Credenciales y modo de PayPal leídos del entorno. */
export interface PayPalEnv {
  clientId: string;
  clientSecret: string;
  /** Id del webhook (Developer Dashboard → tu app → Webhooks) para validar los avisos; null si no está. */
  webhookId: string | null;
  /** Sandbox: usa api-m.sandbox.paypal.com y las órdenes se marcan como prueba. */
  test: boolean;
}

/** Lee la configuración del entorno. Devuelve null si faltan las credenciales (PayPal desactivado). */
export function payPalEnv(): PayPalEnv | null {
  const { PAYPAL_CLIENT_ID, PAYPAL_CLIENT_SECRET, PAYPAL_WEBHOOK_ID, PAYPAL_TEST } = process.env;
  if (!PAYPAL_CLIENT_ID || !PAYPAL_CLIENT_SECRET) return null;
  // Sandbox por defecto: hace falta PAYPAL_TEST=false explícito para cobrar de verdad.
  return { clientId: PAYPAL_CLIENT_ID, clientSecret: PAYPAL_CLIENT_SECRET, webhookId: PAYPAL_WEBHOOK_ID || null, test: PAYPAL_TEST !== 'false' };
}

const apiBase = (env: PayPalEnv) => (env.test ? 'https://api-m.sandbox.paypal.com' : 'https://api-m.paypal.com');

/** Error de la API de PayPal con el estado HTTP y el primer "issue" de la respuesta (p. ej. INSTRUMENT_DECLINED). */
export class PayPalError extends Error {
  constructor(message: string, public status: number, public issue: string | null) {
    super(message);
  }
}

// Token OAuth en caché hasta un minuto antes de que caduque (PayPal los da de ~9 h).
let cachedToken: { key: string; token: string; expiresAt: number } | null = null;

/** Borra el token en caché. Para los tests. */
export function resetPayPalToken() {
  cachedToken = null;
}

async function accessToken(env: PayPalEnv): Promise<string> {
  const key = `${env.test ? 'sandbox' : 'live'}:${env.clientId}`;
  if (cachedToken && cachedToken.key === key && cachedToken.expiresAt > Date.now()) return cachedToken.token;
  const res = await fetch(`${apiBase(env)}/v1/oauth2/token`, {
    method: 'POST',
    headers: {
      Authorization: `Basic ${Buffer.from(`${env.clientId}:${env.clientSecret}`).toString('base64')}`,
      'Content-Type': 'application/x-www-form-urlencoded',
    },
    body: 'grant_type=client_credentials',
    signal: AbortSignal.timeout(10_000),
  });
  const data = (await res.json().catch(() => ({}))) as { access_token?: string; expires_in?: number };
  if (!res.ok || !data.access_token) {
    throw new PayPalError(`PayPal rechazó las credenciales (${res.status}): revisa PAYPAL_CLIENT_ID, PAYPAL_CLIENT_SECRET y PAYPAL_TEST.`, res.status, null);
  }
  cachedToken = { key, token: data.access_token, expiresAt: Date.now() + Math.max(0, (data.expires_in ?? 600) - 60) * 1000 };
  return data.access_token;
}

/**
 * Llama a la API con el token OAuth. Timeout de 10 s para que una API lenta no deje colgada la
 * petición del panel o del webhook. Devuelve el JSON, o null si la API responde 404.
 */
async function ppFetch<T>(env: PayPalEnv, path: string, init: { method?: string; body?: unknown; requestId?: string } = {}): Promise<T | null> {
  const res = await fetch(`${apiBase(env)}${path}`, {
    method: init.method ?? 'GET',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${await accessToken(env)}`,
      Prefer: 'return=representation',
      // Clave de idempotencia: un reintento con la misma clave no crea ni captura dos veces.
      ...(init.requestId ? { 'PayPal-Request-Id': init.requestId } : {}),
    },
    body: init.body === undefined ? undefined : typeof init.body === 'string' ? init.body : JSON.stringify(init.body),
    signal: AbortSignal.timeout(10_000),
  });
  if (res.status === 404) return null;
  const data = (await res.json().catch(() => ({}))) as T & { name?: string; message?: string; details?: Array<{ issue?: string }> };
  if (!res.ok) {
    const issue = data.details?.[0]?.issue ?? data.name ?? null;
    throw new PayPalError(`PayPal respondió ${res.status} a ${init.method ?? 'GET'} ${path.split('?')[0]}${issue ? ` (${issue})` : ''}`, res.status, issue);
  }
  return data;
}

/** Captura (cobro) de una orden de PayPal; solo los campos que usa el bot. */
export interface PayPalCapture {
  id: string;
  status: string;
  amount?: { currency_code: string; value: string };
  /** Nuestro número de orden (MU-...). */
  custom_id?: string;
  invoice_id?: string;
  supplementary_data?: { related_ids?: { order_id?: string } };
}

/** Orden de PayPal; solo los campos que usa el bot. */
export interface PayPalOrder {
  id: string;
  /** CREATED, PAYER_ACTION_REQUIRED, APPROVED, COMPLETED, VOIDED… */
  status: string;
  links?: Array<{ rel: string; href: string }>;
  purchase_units?: Array<{
    custom_id?: string;
    invoice_id?: string;
    amount?: { currency_code: string; value: string };
    payments?: { captures?: PayPalCapture[] };
  }>;
}

/** Importe en el formato de PayPal: texto con dos decimales ("4.99"). */
export const formatUsd = (amount: number) => amount.toFixed(2);

/**
 * Crea la orden de PayPal y devuelve su id y la URL donde el usuario aprueba el pago.
 * El número de orden propio va como clave de idempotencia, así un reintento no duplica la orden.
 */
export async function createPayPalOrder(
  env: PayPalEnv,
  p: { invoice: string; description: string; amount: number; brandName: string; returnUrl: string; cancelUrl: string; locale?: string }
): Promise<{ id: string; approveUrl: string }> {
  const order = await ppFetch<PayPalOrder>(env, '/v2/checkout/orders', {
    method: 'POST',
    requestId: `create-${p.invoice}`,
    body: {
      intent: 'CAPTURE',
      purchase_units: [
        {
          reference_id: p.invoice,
          custom_id: p.invoice,
          invoice_id: p.invoice,
          description: p.description.slice(0, 127),
          amount: { currency_code: 'USD', value: formatUsd(p.amount) },
        },
      ],
      payment_source: {
        paypal: {
          experience_context: {
            brand_name: p.brandName.slice(0, 127),
            // Producto digital: sin dirección de envío. PAY_NOW cobra al aprobar, sin paso de revisión en nuestra web.
            shipping_preference: 'NO_SHIPPING',
            user_action: 'PAY_NOW',
            landing_page: 'NO_PREFERENCE',
            ...(p.locale ? { locale: p.locale } : {}),
            return_url: p.returnUrl,
            cancel_url: p.cancelUrl,
          },
        },
      },
    },
  });
  const approveUrl = order?.links?.find((l) => l.rel === 'payer-action' || l.rel === 'approve')?.href;
  if (!order?.id || !approveUrl) throw new PayPalError('PayPal no devolvió el enlace de pago de la orden', 502, null);
  return { id: order.id, approveUrl };
}

/** Consulta una orden de PayPal. null si no existe o no es de esta cuenta. */
export function getPayPalOrder(env: PayPalEnv, orderId: string): Promise<PayPalOrder | null> {
  return ppFetch<PayPalOrder>(env, `/v2/checkout/orders/${encodeURIComponent(orderId)}`);
}

/**
 * Captura una orden aprobada y devuelve la orden resultante. Si ya estaba capturada (el usuario
 * recargó la vuelta o el webhook llegó antes), devuelve la orden tal como está.
 * Lanza PayPalError con issue INSTRUMENT_DECLINED si la tarjeta o el saldo se rechazan.
 */
export async function capturePayPalOrder(env: PayPalEnv, orderId: string): Promise<PayPalOrder | null> {
  try {
    return await ppFetch<PayPalOrder>(env, `/v2/checkout/orders/${encodeURIComponent(orderId)}/capture`, {
      method: 'POST',
      requestId: `capture-${orderId}`,
      body: '{}',
    });
  } catch (err) {
    if (err instanceof PayPalError && err.issue === 'ORDER_ALREADY_CAPTURED') return getPayPalOrder(env, orderId);
    throw err;
  }
}

/** Consulta una captura. null si no existe o no es de esta cuenta. */
export function getPayPalCapture(env: PayPalEnv, captureId: string): Promise<PayPalCapture | null> {
  return ppFetch<PayPalCapture>(env, `/v2/payments/captures/${encodeURIComponent(captureId)}`);
}

/** Primera captura de una orden, con el número de orden propio aunque la captura no lo repita. */
export function captureOfOrder(order: PayPalOrder): PayPalCapture | null {
  const unit = order.purchase_units?.[0];
  const capture = unit?.payments?.captures?.[0];
  if (!capture) return null;
  return { ...capture, custom_id: capture.custom_id ?? unit?.custom_id, invoice_id: capture.invoice_id ?? unit?.invoice_id };
}

/** Traduce el estado de una captura al de nuestras órdenes. null significa que la orden no cambia. */
export function mapCaptureStatus(status: string): Exclude<OrderStatus, 'created'> | null {
  switch (status) {
    case 'COMPLETED':
      return 'paid';
    case 'PENDING':
      return 'pending';
    case 'DECLINED':
    case 'FAILED':
      return 'rejected';
    case 'REFUNDED':
    case 'REVERSED':
      return 'reversed';
    default:
      return null; // PARTIALLY_REFUNDED y similares: se revisan a mano.
  }
}

/** Evento de webhook de PayPal; solo los campos que usa el bot. */
export interface PayPalWebhookEvent {
  id?: string;
  event_type?: string;
  resource?: {
    id?: string;
    status?: string;
    links?: Array<{ rel: string; href: string }>;
    supplementary_data?: { related_ids?: { order_id?: string } };
  };
}

/**
 * Qué hay que consultar a la API para un aviso: la orden (al aprobarse, por si el usuario cerró la
 * pestaña antes de volver) o la captura (completada, pendiente, rechazada, reembolsada o revertida).
 * El contenido del aviso no se usa para nada más. null si el evento no interesa.
 */
export function webhookTarget(event: PayPalWebhookEvent): { kind: 'order' | 'capture'; id: string } | null {
  const type = event.event_type ?? '';
  const r = event.resource;
  if (!r) return null;
  const clean = (id: string | undefined) => (id && /^[A-Z0-9-]{5,40}$/i.test(id) ? id : null);
  if (type === 'CHECKOUT.ORDER.APPROVED') {
    const id = clean(r.id);
    return id ? { kind: 'order', id } : null;
  }
  if (type === 'PAYMENT.CAPTURE.REFUNDED') {
    // El recurso es el reembolso; la captura es el enlace "up" (…/v2/payments/captures/<id>).
    const up = r.links?.find((l) => l.rel === 'up')?.href ?? '';
    const id = clean(/\/captures\/([^/?#]+)/.exec(up)?.[1]);
    return id ? { kind: 'capture', id } : null;
  }
  if (type.startsWith('PAYMENT.CAPTURE.')) {
    const id = clean(r.id);
    return id ? { kind: 'capture', id } : null;
  }
  return null;
}

/**
 * Valida un aviso con la API de PayPal (verify-webhook-signature). Se manda el cuerpo tal cual
 * llegó, sin volver a serializarlo, porque la firma cubre los bytes exactos.
 */
export async function verifyWebhook(env: PayPalEnv, headers: Record<string, string | string[] | undefined>, rawBody: string): Promise<boolean> {
  const h = (name: string) => {
    const v = headers[name];
    return typeof v === 'string' ? v : '';
  };
  const fields = {
    auth_algo: h('paypal-auth-algo'),
    cert_url: h('paypal-cert-url'),
    transmission_id: h('paypal-transmission-id'),
    transmission_sig: h('paypal-transmission-sig'),
    transmission_time: h('paypal-transmission-time'),
  };
  if (!env.webhookId || Object.values(fields).some((v) => !v)) return false;
  const meta = JSON.stringify({ ...fields, webhook_id: env.webhookId });
  const body = `${meta.slice(0, -1)},"webhook_event":${rawBody}}`;
  const res = await ppFetch<{ verification_status?: string }>(env, '/v1/notifications/verify-webhook-signature', { method: 'POST', body });
  return res?.verification_status === 'SUCCESS';
}

/** Comprueba al arrancar que las credenciales funcionan. Devuelve el aviso para el log, o null si todo cuadra. */
export async function checkPayPalCredentials(env: PayPalEnv): Promise<string | null> {
  try {
    await accessToken(env);
  } catch (err) {
    return (err as Error).message;
  }
  console.log(`💳 PayPal: credenciales válidas, modo ${env.test ? 'sandbox (prueba)' : 'producción'}.`);
  return null;
}
