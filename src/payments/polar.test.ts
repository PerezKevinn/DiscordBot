/** Tests del cliente de Polar: configuración, checkout, estados, comprobación de la orden y firma de los avisos. */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createHmac } from 'node:crypto';
import {
  createPolarCheckout,
  listPolarOrdersByCheckout,
  mapPolarOrderStatus,
  polarEnv,
  PolarEnv,
  PolarError,
  PolarOrder,
  polarOrderMismatch,
  polarWebhookTarget,
  toCents,
  verifyPolarWebhook,
} from './polar';

const ENV: PolarEnv = { accessToken: 'polar_oat_x', productId: 'prod-1111-2222', webhookSecret: 'polar_whs_secreto', test: true };

type Call = { url: string; init: RequestInit };

async function withFetch(handler: (url: string, init: RequestInit) => Response, fn: (calls: Call[]) => Promise<void>) {
  const realFetch = globalThis.fetch;
  const calls: Call[] = [];
  globalThis.fetch = (async (url: string, init: RequestInit = {}) => {
    calls.push({ url, init });
    return handler(url, init);
  }) as typeof fetch;
  try {
    await fn(calls);
  } finally {
    globalThis.fetch = realFetch;
  }
}

test('polarEnv: desactivado sin token o producto y sandbox salvo POLAR_TEST=false', () => {
  const saved = { ...process.env };
  try {
    delete process.env.POLAR_ACCESS_TOKEN;
    process.env.POLAR_PRODUCT_ID = 'p';
    assert.equal(polarEnv(), null);
    process.env.POLAR_ACCESS_TOKEN = ' tok ';
    delete process.env.POLAR_TEST;
    delete process.env.POLAR_WEBHOOK_SECRET;
    assert.deepEqual(polarEnv(), { accessToken: 'tok', productId: 'p', webhookSecret: null, test: true });
    process.env.POLAR_TEST = 'false';
    assert.equal(polarEnv()?.test, false);
  } finally {
    process.env = saved;
  }
});

test('checkout: producto con precio puntual en centavos, número de orden en metadata y sin descuentos', async () => {
  await withFetch(
    () => new Response(JSON.stringify({ id: 'chk_1', status: 'open', url: 'https://sandbox.polar.sh/checkout/x' }), { status: 201 }),
    async (calls) => {
      const r = await createPolarCheckout(ENV, {
        invoice: 'MU-ABCDEF123456',
        guildId: '1',
        amount: 4.99,
        successUrl: 'https://panel.test/pago/polar/MU-ABCDEF123456',
        returnUrl: 'https://panel.test/#/g/1/plan',
        locale: 'es',
      });
      assert.deepEqual(r, { id: 'chk_1', url: 'https://sandbox.polar.sh/checkout/x' });
      assert.equal(calls[0].url, 'https://sandbox-api.polar.sh/v1/checkouts/');
      assert.equal((calls[0].init.headers as Record<string, string>).Authorization, 'Bearer polar_oat_x');
      const body = JSON.parse(String(calls[0].init.body));
      assert.deepEqual(body.products, ['prod-1111-2222']);
      assert.deepEqual(body.prices, { 'prod-1111-2222': [{ amount_type: 'fixed', price_amount: 499, price_currency: 'usd' }] });
      assert.deepEqual(body.metadata, { invoice: 'MU-ABCDEF123456', guild_id: '1' });
      assert.equal(body.allow_discount_codes, false);
      assert.equal(body.success_url, 'https://panel.test/pago/polar/MU-ABCDEF123456?checkout_id={CHECKOUT_ID}');
      assert.equal(body.locale, 'es');
    }
  );
  await withFetch(
    () => new Response(JSON.stringify({ detail: 'Unauthorized' }), { status: 401 }),
    async () => {
      await assert.rejects(
        createPolarCheckout({ ...ENV, test: false }, { invoice: 'x', guildId: '1', amount: 1, successUrl: 'u', returnUrl: 'r' }),
        (e: unknown) => e instanceof PolarError && e.status === 401 && /POLAR_ACCESS_TOKEN/.test(e.message)
      );
    }
  );
});

test('órdenes de un checkout y precios en centavos', async () => {
  await withFetch(
    () => new Response(JSON.stringify({ items: [{ id: 'ord_1' }] }), { status: 200 }),
    async (calls) => {
      assert.deepEqual((await listPolarOrdersByCheckout(ENV, 'chk_1')).map((o) => o.id), ['ord_1']);
      assert.equal(calls[0].url, 'https://sandbox-api.polar.sh/v1/orders/?checkout_id=chk_1&limit=10');
    }
  );
  assert.equal(toCents(4.99), 499);
  assert.equal(toCents(12.99), 1299);
  assert.equal(toCents(44.99), 4499);
});

test('estados de Polar y comprobación de la orden', () => {
  assert.equal(mapPolarOrderStatus('paid'), 'paid');
  assert.equal(mapPolarOrderStatus('pending'), 'pending');
  assert.equal(mapPolarOrderStatus('refunded'), 'reversed');
  assert.equal(mapPolarOrderStatus('void'), 'rejected');
  assert.equal(mapPolarOrderStatus('partially_refunded'), null);
  assert.equal(mapPolarOrderStatus('draft'), null);

  const ours = { invoice: 'MU-1', amount: 4.99, currency: 'USD' };
  const o: PolarOrder = { id: 'o', status: 'paid', paid: true, subtotal_amount: 499, discount_amount: 0, currency: 'usd', checkout_id: 'c', metadata: { invoice: 'MU-1' } };
  assert.equal(polarOrderMismatch(o, ours), null);
  assert.match(polarOrderMismatch({ ...o, metadata: { invoice: 'MU-2' } }, ours)!, /MU-2/);
  assert.match(polarOrderMismatch({ ...o, subtotal_amount: 100 }, ours)!, /no coincide/);
  assert.match(polarOrderMismatch({ ...o, discount_amount: 50 }, ours)!, /no coincide/);
  assert.match(polarOrderMismatch({ ...o, currency: 'eur' }, ours)!, /no coincide/);
});

test('avisos: solo órdenes y checkouts, con un id válido', () => {
  assert.deepEqual(polarWebhookTarget({ type: 'order.paid', data: { id: 'aaaaaaaa-1111' } }), { kind: 'order', id: 'aaaaaaaa-1111' });
  assert.deepEqual(polarWebhookTarget({ type: 'order.refunded', data: { id: 'aaaaaaaa-1111' } }), { kind: 'order', id: 'aaaaaaaa-1111' });
  assert.deepEqual(polarWebhookTarget({ type: 'checkout.updated', data: { id: 'bbbbbbbb-2222' } }), { kind: 'checkout', id: 'bbbbbbbb-2222' });
  assert.equal(polarWebhookTarget({ type: 'customer.created', data: { id: 'aaaaaaaa-1111' } }), null);
  assert.equal(polarWebhookTarget({ type: 'order.paid', data: { id: '../x' } }), null);
  assert.equal(polarWebhookTarget({ type: 'order.paid' }), null);
});

test('firma de los avisos (Standard Webhooks con el secreto en UTF-8, como el SDK de Polar)', () => {
  const body = '{"type":"order.paid","data":{"id":"ord_1"}}';
  const ts = 1_700_000_000;
  const now = ts * 1000 + 30_000;
  const sig = (secret: string, b = body, id = 'msg_1', t = ts) => `v1,${createHmac('sha256', Buffer.from(secret, 'utf8')).update(`${id}.${t}.${b}`).digest('base64')}`;
  const headers = (signature: string, t = ts) => ({ 'webhook-id': 'msg_1', 'webhook-timestamp': String(t), 'webhook-signature': signature });

  assert.equal(verifyPolarWebhook(ENV.webhookSecret!, headers(sig(ENV.webhookSecret!)), body, now), true);
  // Varias firmas separadas por espacios (rotación del secreto): basta con que una cuadre.
  assert.equal(verifyPolarWebhook(ENV.webhookSecret!, headers(`v1,AAAA ${sig(ENV.webhookSecret!)}`), body, now), true);
  assert.equal(verifyPolarWebhook(ENV.webhookSecret!, headers(sig('otro')), body, now), false, 'otro secreto');
  assert.equal(verifyPolarWebhook(ENV.webhookSecret!, headers(sig(ENV.webhookSecret!)), body.replace('ord_1', 'ord_2'), now), false, 'cuerpo cambiado');
  assert.equal(verifyPolarWebhook(ENV.webhookSecret!, headers(sig(ENV.webhookSecret!)), body, now + 10 * 60_000), false, 'aviso viejo');
  assert.equal(verifyPolarWebhook(ENV.webhookSecret!, { 'webhook-id': 'msg_1' }, body, now), false, 'sin cabeceras');
});

test('verifyPolarWebhook: secretos whsec_ nuevos (Standard Webhooks) y anteriores al 2026-09-08', () => {
  // Ejemplo publicado por la librería standardwebhooks: no sale de nuestro propio cálculo.
  const secret = 'whsec_MfKQ9r8GKYqrTwjUPD8ILPZIo2LaLaSw';
  const body = '{"test": 2432232314}';
  const now = 1614265330_000;
  const headers = (signature: string) => ({ 'webhook-id': 'msg_p5jXN8AQM9LWM0D4loKWxJek', 'webhook-timestamp': '1614265330', 'webhook-signature': signature });
  const nueva = 'v1,g0hM9SsE+OTPJTGt/tmIKtSyZlE3uFJELVlNIOLJ1OE=';
  assert.equal(verifyPolarWebhook(secret, headers(nueva), body, now), true);
  assert.equal(verifyPolarWebhook(secret, headers(nueva), body + ' ', now), false, 'cuerpo cambiado');
  assert.equal(verifyPolarWebhook('whsec_AAAA', headers(nueva), body, now), false, 'otro secreto');

  const antigua = `v1,${createHmac('sha256', secret).update(`msg_p5jXN8AQM9LWM0D4loKWxJek.1614265330.${body}`).digest('base64')}`;
  assert.equal(verifyPolarWebhook(secret, headers(antigua), body, now), true);
  // Un secreto sin clave tras el prefijo no puede dejar una clave vacía.
  const vacia = `v1,${createHmac('sha256', '').update(`msg_p5jXN8AQM9LWM0D4loKWxJek.1614265330.${body}`).digest('base64')}`;
  assert.equal(verifyPolarWebhook('whsec_', headers(vacia), body, now), false);
});
