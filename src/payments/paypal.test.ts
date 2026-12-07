/** Tests del cliente de PayPal: estados, avisos, captura idempotente y verificación de la firma. */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  capturePayPalOrder,
  captureOfOrder,
  createPayPalOrder,
  formatUsd,
  mapCaptureStatus,
  payPalEnv,
  PayPalEnv,
  PayPalError,
  resetPayPalToken,
  verifyWebhook,
  webhookTarget,
} from './paypal';

const ENV: PayPalEnv = { clientId: 'cid', clientSecret: 'secret', webhookId: 'WH-1', test: true };

type Call = { url: string; init: RequestInit };

/** Sustituye fetch: responde al token OAuth y pasa el resto de llamadas a `handler`. */
async function withFetch(handler: (url: string, init: RequestInit) => Response, fn: (calls: Call[]) => Promise<void>) {
  const realFetch = globalThis.fetch;
  const calls: Call[] = [];
  resetPayPalToken();
  globalThis.fetch = (async (url: string, init: RequestInit = {}) => {
    calls.push({ url, init });
    if (url.endsWith('/v1/oauth2/token')) return new Response(JSON.stringify({ access_token: 'tok', expires_in: 32400 }), { status: 200 });
    return handler(url, init);
  }) as typeof fetch;
  try {
    await fn(calls);
  } finally {
    globalThis.fetch = realFetch;
    resetPayPalToken();
  }
}

test('payPalEnv: desactivado sin credenciales y sandbox salvo PAYPAL_TEST=false', () => {
  const saved = { ...process.env };
  try {
    delete process.env.PAYPAL_CLIENT_ID;
    assert.equal(payPalEnv(), null);
    process.env.PAYPAL_CLIENT_ID = 'a';
    process.env.PAYPAL_CLIENT_SECRET = 'b';
    delete process.env.PAYPAL_TEST;
    assert.equal(payPalEnv()?.test, true);
    process.env.PAYPAL_TEST = 'false';
    assert.equal(payPalEnv()?.test, false);
  } finally {
    for (const k of ['PAYPAL_CLIENT_ID', 'PAYPAL_CLIENT_SECRET', 'PAYPAL_TEST']) {
      if (saved[k] === undefined) delete process.env[k];
      else process.env[k] = saved[k];
    }
  }
});

test('mapCaptureStatus traduce los estados de la captura a los de la orden', () => {
  assert.equal(mapCaptureStatus('COMPLETED'), 'paid');
  assert.equal(mapCaptureStatus('PENDING'), 'pending');
  for (const s of ['DECLINED', 'FAILED']) assert.equal(mapCaptureStatus(s), 'rejected');
  for (const s of ['REFUNDED', 'REVERSED']) assert.equal(mapCaptureStatus(s), 'reversed');
  assert.equal(mapCaptureStatus('PARTIALLY_REFUNDED'), null);
});

test('formatUsd usa siempre dos decimales', () => {
  assert.equal(formatUsd(4.99), '4.99');
  assert.equal(formatUsd(5), '5.00');
  assert.equal(formatUsd(44.9), '44.90');
});

test('webhookTarget: qué consultar según el evento', () => {
  assert.deepEqual(webhookTarget({ event_type: 'CHECKOUT.ORDER.APPROVED', resource: { id: '5O190127TN364715T' } }), { kind: 'order', id: '5O190127TN364715T' });
  assert.deepEqual(webhookTarget({ event_type: 'PAYMENT.CAPTURE.COMPLETED', resource: { id: '3C679366HH908993F' } }), { kind: 'capture', id: '3C679366HH908993F' });
  assert.deepEqual(
    webhookTarget({
      event_type: 'PAYMENT.CAPTURE.REFUNDED',
      resource: { id: 'REFUND1', links: [{ rel: 'up', href: 'https://api-m.paypal.com/v2/payments/captures/3C679366HH908993F' }] },
    }),
    { kind: 'capture', id: '3C679366HH908993F' }
  );
  assert.equal(webhookTarget({ event_type: 'BILLING.SUBSCRIPTION.CREATED', resource: { id: 'X1234' } }), null);
  // Ids con caracteres raros no se usan para construir URLs.
  assert.equal(webhookTarget({ event_type: 'PAYMENT.CAPTURE.COMPLETED', resource: { id: '../../v1/x' } }), null);
});

test('captureOfOrder hereda el custom_id de la unidad de compra', () => {
  const capture = captureOfOrder({
    id: 'O1',
    status: 'COMPLETED',
    purchase_units: [{ custom_id: 'MU-ABC', payments: { captures: [{ id: 'C1', status: 'COMPLETED' }] } }],
  });
  assert.equal(capture?.custom_id, 'MU-ABC');
  assert.equal(captureOfOrder({ id: 'O1', status: 'APPROVED', purchase_units: [{}] }), null);
});

test('createPayPalOrder manda USD con dos decimales, idempotencia y devuelve el enlace de pago', async () => {
  await withFetch(
    () =>
      new Response(JSON.stringify({ id: 'O1', status: 'PAYER_ACTION_REQUIRED', links: [{ rel: 'payer-action', href: 'https://www.sandbox.paypal.com/checkoutnow?token=O1' }] }), {
        status: 200,
      }),
    async (calls) => {
      const r = await createPayPalOrder(ENV, { invoice: 'MU-1', description: 'd', amount: 5, brandName: 'MassUp', returnUrl: 'https://x/r', cancelUrl: 'https://x/c' });
      assert.deepEqual(r, { id: 'O1', approveUrl: 'https://www.sandbox.paypal.com/checkoutnow?token=O1' });
      const call = calls.find((c) => c.url.endsWith('/v2/checkout/orders'))!;
      assert.ok(call.url.startsWith('https://api-m.sandbox.paypal.com'));
      const headers = call.init.headers as Record<string, string>;
      assert.equal(headers['PayPal-Request-Id'], 'create-MU-1');
      assert.equal(headers.Authorization, 'Bearer tok');
      const body = JSON.parse(String(call.init.body));
      assert.deepEqual(body.purchase_units[0].amount, { currency_code: 'USD', value: '5.00' });
      assert.equal(body.purchase_units[0].custom_id, 'MU-1');
      assert.equal(body.payment_source.paypal.experience_context.shipping_preference, 'NO_SHIPPING');
    }
  );
});

test('capturePayPalOrder: si ya estaba capturada devuelve la orden tal como está', async () => {
  await withFetch(
    (url) =>
      url.endsWith('/capture')
        ? new Response(JSON.stringify({ name: 'UNPROCESSABLE_ENTITY', details: [{ issue: 'ORDER_ALREADY_CAPTURED' }] }), { status: 422 })
        : new Response(JSON.stringify({ id: 'O1', status: 'COMPLETED' }), { status: 200 }),
    async () => {
      const order = await capturePayPalOrder(ENV, 'O1');
      assert.equal(order?.status, 'COMPLETED');
    }
  );
});

test('capturePayPalOrder: una tarjeta rechazada lanza INSTRUMENT_DECLINED', async () => {
  await withFetch(
    () => new Response(JSON.stringify({ name: 'UNPROCESSABLE_ENTITY', details: [{ issue: 'INSTRUMENT_DECLINED' }] }), { status: 422 }),
    async () => {
      await assert.rejects(capturePayPalOrder(ENV, 'O1'), (err: unknown) => err instanceof PayPalError && err.issue === 'INSTRUMENT_DECLINED' && err.status === 422);
    }
  );
});

test('verifyWebhook manda el cuerpo sin reserializar y exige las cabeceras', async () => {
  const headers = {
    'paypal-auth-algo': 'SHA256withRSA',
    'paypal-cert-url': 'https://api.paypal.com/cert',
    'paypal-transmission-id': 't1',
    'paypal-transmission-sig': 'sig',
    'paypal-transmission-time': '2026-12-07T00:00:00Z',
  };
  const raw = '{"id":"WH-EVT","amount":1.10}';
  await withFetch(
    () => new Response(JSON.stringify({ verification_status: 'SUCCESS' }), { status: 200 }),
    async (calls) => {
      assert.equal(await verifyWebhook(ENV, headers, raw), true);
      const body = String(calls.find((c) => c.url.endsWith('/verify-webhook-signature'))!.init.body);
      assert.ok(body.endsWith(`"webhook_event":${raw}}`), 'el evento va tal cual llegó');
      assert.equal(JSON.parse(body).webhook_id, 'WH-1');
      // Falta una cabecera: ni se consulta a la API.
      const { ['paypal-transmission-sig']: _omit, ...partial } = headers;
      assert.equal(await verifyWebhook(ENV, partial, raw), false);
    }
  );
  await withFetch(
    () => new Response(JSON.stringify({ verification_status: 'FAILURE' }), { status: 200 }),
    async () => assert.equal(await verifyWebhook(ENV, headers, raw), false)
  );
});

test('credenciales rechazadas: error claro', async () => {
  const realFetch = globalThis.fetch;
  resetPayPalToken();
  globalThis.fetch = (async () => new Response('{}', { status: 401 })) as typeof fetch;
  try {
    await assert.rejects(createPayPalOrder(ENV, { invoice: 'MU-1', description: 'd', amount: 5, brandName: 'B', returnUrl: 'r', cancelUrl: 'c' }), /PAYPAL_CLIENT_ID/);
  } finally {
    globalThis.fetch = realFetch;
    resetPayPalToken();
  }
});
