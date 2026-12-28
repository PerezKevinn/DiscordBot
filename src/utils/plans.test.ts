/** Tests del plan efectivo combinando suscripción y Premium por tiempo, y de los precios de los paquetes. */
import { afterEach, test } from 'node:test';
import assert from 'node:assert/strict';
import { PLAN_LIMITS, convertDuration, getEffectiveTier, hasActiveSubscription, hasTimedPremium, historyDaysFor, isContentLocked, usableContents, premiumEndsAt, premiumPackages, tierRank } from './plans';
import type { GuildConfig } from '../types/ping';

const NOW = 1_800_000_000_000;
const DAY = 24 * 60 * 60 * 1000;
const cfg = (c: Partial<GuildConfig>) => ({ plan: 'free', ...c }) as GuildConfig;

test('gratis sin nada', () => {
  const c = cfg({});
  assert.equal(getEffectiveTier(c, NOW), 'free');
  assert.equal(premiumEndsAt(c, NOW), undefined);
});

test('Premium por tiempo vigente y vencido', () => {
  const vigente = cfg({ plan: 'premium', premiumUntil: NOW + DAY });
  assert.equal(hasTimedPremium(vigente, NOW), true);
  assert.equal(getEffectiveTier(vigente, NOW), 'master');
  assert.equal(premiumEndsAt(vigente, NOW), NOW + DAY);

  const vencido = cfg({ plan: 'premium', premiumUntil: NOW - 1 });
  assert.equal(hasTimedPremium(vencido, NOW), false);
  assert.equal(getEffectiveTier(vencido, NOW), 'free');
});

test('Premium de por vida no vence', () => {
  const c = cfg({ plan: 'premium' });
  assert.equal(getEffectiveTier(c, NOW), 'master');
  assert.equal(premiumEndsAt(c, NOW), null);
});

test('suscripción de Discord: activa, cancelada con fecha de fin y terminada', () => {
  const sub = (s: object) => cfg({ subscription: { entitlementId: '1', userId: '2', active: true, updatedAt: NOW, ...s } as GuildConfig['subscription'] });
  assert.equal(premiumEndsAt(sub({}), NOW), null, 'se renueva sola');
  assert.equal(premiumEndsAt(sub({ endsAt: NOW + 5 * DAY }), NOW), NOW + 5 * DAY, 'cancelada');
  assert.equal(hasActiveSubscription(sub({ endsAt: NOW - 1 }), NOW), false, 'ya terminó');
  assert.equal(getEffectiveTier(sub({ active: false }), NOW), 'free');
});

test('con suscripción y tiempo a la vez, vence en la fecha más lejana', () => {
  const c = cfg({
    plan: 'premium',
    premiumUntil: NOW + 10 * DAY,
    subscription: { entitlementId: '1', userId: '2', active: true, endsAt: NOW + 3 * DAY, updatedAt: NOW } as GuildConfig['subscription'],
  });
  assert.equal(premiumEndsAt(c, NOW), NOW + 10 * DAY);
});

const savedEnv = { ...process.env };
afterEach(() => {
  for (const k of ['PREMIUM_PRICE_1M', 'PREMIUM_PRICE_3M', 'PREMIUM_PRICE_12M']) {
    if (savedEnv[k] === undefined) delete process.env[k];
    else process.env[k] = savedEnv[k];
  }
});

test('paquetes: precios por defecto y personalizados', () => {
  delete process.env.PREMIUM_PRICE_1M;
  delete process.env.PREMIUM_PRICE_3M;
  delete process.env.PREMIUM_PRICE_12M;
  assert.deepEqual(
    premiumPackages().map((p) => [p.id, p.days, p.priceCop]),
    [
      ['1m', 30, 18000],
      ['3m', 90, 46000],
      ['12m', 365, 159000],
    ]
  );
  process.env.PREMIUM_PRICE_1M = '20000';
  process.env.PREMIUM_PRICE_3M = '12.5'; // no entero: se ignora
  process.env.PREMIUM_PRICE_12M = '500'; // menos de 1000: se ignora
  assert.deepEqual(premiumPackages().map((p) => p.priceCop), [20000, 46000, 159000]);
  for (const k of ['PREMIUM_PRICE_1M', 'PREMIUM_PRICE_3M', 'PREMIUM_PRICE_12M']) delete process.env[k];
});

test('paquetes: precios en dólares por defecto y personalizados', () => {
  for (const k of ['PREMIUM_PRICE_USD_1M', 'PREMIUM_PRICE_USD_3M', 'PREMIUM_PRICE_USD_12M']) delete process.env[k];
  assert.deepEqual(premiumPackages().map((p) => p.priceUsd), [5.99, 14.99, 49.99]);
  process.env.PREMIUM_PRICE_USD_1M = '5.5';
  process.env.PREMIUM_PRICE_USD_3M = '12.999'; // más de dos decimales: se ignora
  process.env.PREMIUM_PRICE_USD_12M = '0.5'; // menos de 1: se ignora
  assert.deepEqual(premiumPackages().map((p) => p.priceUsd), [5.5, 14.99, 49.99]);
  for (const k of ['PREMIUM_PRICE_USD_1M', 'PREMIUM_PRICE_USD_3M', 'PREMIUM_PRICE_USD_12M']) delete process.env[k];
});

test('planes: Adepto, Maestro y Anciano por tiempo', () => {
  assert.equal(getEffectiveTier(cfg({ plan: 'premium', premiumTier: 'adept', premiumUntil: NOW + DAY }), NOW), 'adept');
  assert.equal(getEffectiveTier(cfg({ plan: 'premium', premiumTier: 'elder' }), NOW), 'elder');
  assert.equal(getEffectiveTier(cfg({ plan: 'free', premiumTier: 'elder', premiumUntil: NOW + DAY }), NOW), 'free');
});

test('suscripción de Discord da Maestro, pero no baja un Anciano por tiempo', () => {
  const sub = { entitlementId: '1', userId: '2', active: true, updatedAt: NOW } as GuildConfig['subscription'];
  assert.equal(getEffectiveTier(cfg({ plan: 'premium', premiumTier: 'adept', premiumUntil: NOW + DAY, subscription: sub }), NOW), 'master');
  assert.equal(getEffectiveTier(cfg({ plan: 'premium', premiumTier: 'elder', premiumUntil: NOW + DAY, subscription: sub }), NOW), 'elder');
});

test('los límites crecen con cada plan y lo básico sigue siendo gratis', () => {
  assert.ok(tierRank('free') < tierRank('adept') && tierRank('adept') < tierRank('master') && tierRank('master') < tierRank('elder'));
  const numeric = Object.keys(PLAN_LIMITS.free).filter((k) => typeof PLAN_LIMITS.free[k as keyof typeof PLAN_LIMITS.free] === 'number') as (keyof typeof PLAN_LIMITS.free)[];
  for (const k of numeric.filter((k) => k !== 'albionSyncHours' && k !== 'historyDays')) {
    const [f, a, m, e] = (['free', 'adept', 'master', 'elder'] as const).map((t) => PLAN_LIMITS[t][k] as number);
    assert.ok(f <= a && a <= m && m <= e, `${String(k)}: ${f} ${a} ${m} ${e}`);
  }
  assert.ok(PLAN_LIMITS.free.albionSyncHours >= PLAN_LIMITS.adept.albionSyncHours && PLAN_LIMITS.adept.albionSyncHours >= PLAN_LIMITS.master.albionSyncHours);
  assert.ok(PLAN_LIMITS.free.maxActivePings > 0 && PLAN_LIMITS.free.maxContentTypes > 0);
  // Historial: gratis 7 días, Adepto 90 y desde Maestro todo (null).
  assert.deepEqual((['free', 'adept', 'master', 'elder'] as const).map((t) => PLAN_LIMITS[t].historyDays), [7, 90, null, null]);
});

test('contenidos usables: al vencer el plan quedan los primeros y al renovar vuelven todos', () => {
  const contentTypes = Array.from({ length: 16 }, (_, i) => ({ id: `c${i}` })) as GuildConfig['contentTypes'];
  const c = cfg({ contentTypes, plan: 'premium', premiumTier: 'master', premiumUntil: Date.now() + DAY });
  assert.equal(usableContents(c).length, 16);
  c.premiumUntil = Date.now() - 1;
  assert.deepEqual(usableContents(c).map((x) => x.id), ['c0', 'c1', 'c2']);
  assert.equal(isContentLocked(c, 'c2'), false);
  assert.equal(isContentLocked(c, 'c3'), true);
  assert.equal(isContentLocked(c, 'no-existe'), false);
  assert.equal(c.contentTypes.length, 16, 'no se borra nada');
  c.premiumUntil = Date.now() + DAY;
  assert.equal(usableContents(c).length, 16);
});

test('historial de loot, regear y banco según el plan', () => {
  const free = cfg({});
  const adept = cfg({ plan: 'premium', premiumTier: 'adept' });
  const master = cfg({ plan: 'premium', premiumTier: 'master' });
  assert.equal(historyDaysFor(free, 'lootPro'), 7);
  assert.equal(historyDaysFor(free, 'bankPro'), 7);
  assert.equal(historyDaysFor(adept, 'lootPro'), null); // Adepto ya tiene el loot completo
  assert.equal(historyDaysFor(adept, 'regearPro'), 90);
  assert.equal(historyDaysFor(adept, 'bankPro'), 90);
  assert.equal(historyDaysFor(master, 'regearPro'), null);
  assert.equal(historyDaysFor(master, 'bankPro'), null);
});

test('paquetes por plan y conversión de días por valor', () => {
  for (const k of Object.keys(process.env).filter((k) => /^(ADEPT|PREMIUM|ELDER)_PRICE/.test(k))) delete process.env[k];
  assert.deepEqual(premiumPackages('adept').map((p) => [p.priceCop, p.priceUsd]), [[9000, 2.99], [23000, 7.49], [79000, 24.99]]);
  assert.deepEqual(premiumPackages('elder').map((p) => [p.priceCop, p.priceUsd]), [[32000, 9.99], [82000, 24.99], [279000, 84.99]]);
  assert.ok(premiumPackages('adept').every((p) => p.tier === 'adept'));
  assert.equal(convertDuration(30, 'master', 'master'), 30);
  assert.equal(Math.round(convertDuration(30, 'master', 'adept')), Math.round((30 * 5.99) / 2.99));
  assert.equal(Math.round(convertDuration(30, 'master', 'elder')), Math.round((30 * 5.99) / 9.99));
  process.env.ADEPT_PRICE_1M = '10000';
  process.env.ELDER_PRICE_USD_1M = '10.99';
  assert.equal(premiumPackages('adept')[0].priceCop, 10000);
  assert.equal(premiumPackages('elder')[0].priceUsd, 10.99);
  delete process.env.ADEPT_PRICE_1M;
  delete process.env.ELDER_PRICE_USD_1M;
});
