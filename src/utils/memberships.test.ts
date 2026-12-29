/**
 * Tests de pagos y códigos de Premium. Se ejecutan en una carpeta temporal para no tocar el data/
 * real: los módulos leen process.cwd() al cargarse, así que se importan después de cambiar de carpeta.
 */
import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'fs';
import os from 'os';
import path from 'path';

const DAY = 24 * 60 * 60 * 1000;
const originalCwd = process.cwd();
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'massup-test-'));

let M: typeof import('./memberships');
let C: typeof import('./configManager');

before(async () => {
  process.chdir(tmp);
  M = await import('./memberships');
  C = await import('./configManager');
});

after(async () => {
  (await import('./db')).closeDb(); // Windows no deja borrar la carpeta con la base abierta.
  process.chdir(originalCwd);
  fs.rmSync(tmp, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
});

let nextGuild = 100000000000000000n;
function newGuild() {
  const id = String(nextGuild++);
  return C.ConfigManager.getConfig(id, `Gremio ${id.slice(-3)}`);
}

function order(guildId: string, days = 30, amount = 15000) {
  return M.createOrder({ guildId, userId: '42', packageId: '1m', days, amount, currency: 'COP', test: true, provider: 'mercadopago' });
}

const until = (guildId: string) => C.ConfigManager.getConfig(guildId).premiumUntil ?? 0;

test('un pago aprobado suma los días una sola vez aunque el aviso se repita', () => {
  const g = newGuild();
  const o = order(g.guildId);
  const before = Date.now();

  assert.equal(M.settleOrder(o.invoice, 'paid', { paymentRef: 'P1' }).changed, true);
  const first = until(g.guildId);
  assert.ok(first >= before + 30 * DAY && first <= Date.now() + 30 * DAY);
  assert.equal(C.ConfigManager.getConfig(g.guildId).plan, 'premium');

  assert.equal(M.settleOrder(o.invoice, 'paid', { paymentRef: 'P1' }).changed, false, 'aviso repetido');
  assert.equal(until(g.guildId), first);
});

test('un segundo pago aprobado de la misma orden no suma días', () => {
  const g = newGuild();
  const o = order(g.guildId);
  M.settleOrder(o.invoice, 'paid', { paymentRef: 'P1' });
  const first = until(g.guildId);
  assert.equal(M.settleOrder(o.invoice, 'paid', { paymentRef: 'P2' }).changed, false);
  assert.equal(until(g.guildId), first);
});

test('un pago rechazado puede aprobarse después con otro intento', () => {
  const g = newGuild();
  const o = order(g.guildId);
  assert.equal(M.settleOrder(o.invoice, 'rejected', { paymentRef: 'P1' }).changed, true);
  assert.equal(C.ConfigManager.getConfig(g.guildId).plan, 'free');
  assert.equal(M.settleOrder(o.invoice, 'paid', { paymentRef: 'P2' }).changed, true);
  assert.equal(M.getOrder(o.invoice)?.status, 'paid');
  assert.equal(C.ConfigManager.getConfig(g.guildId).plan, 'premium');
});

test('un reembolso descuenta los días y deja el servidor en gratis si no le quedan', () => {
  const g = newGuild();
  const o = order(g.guildId);
  M.settleOrder(o.invoice, 'paid', { paymentRef: 'P1' });
  assert.equal(M.settleOrder(o.invoice, 'reversed', { paymentRef: 'P1' }).changed, true);
  const c = C.ConfigManager.getConfig(g.guildId);
  assert.equal(c.plan, 'free');
  assert.equal(c.premiumUntil, undefined);
  // 'reversed' es final.
  assert.equal(M.settleOrder(o.invoice, 'paid', { paymentRef: 'P1' }).changed, false);
});

test('el reembolso de otro pago no toca una orden pagada', () => {
  const g = newGuild();
  const o = order(g.guildId);
  M.settleOrder(o.invoice, 'paid', { paymentRef: 'P1' });
  const first = until(g.guildId);
  assert.equal(M.settleOrder(o.invoice, 'reversed', { paymentRef: 'OTRO' }).changed, false);
  assert.equal(until(g.guildId), first);
});

test('dos órdenes pagadas se acumulan; reembolsar una deja la otra', () => {
  const g = newGuild();
  const a = order(g.guildId, 30);
  const b = order(g.guildId, 90, 40000);
  M.settleOrder(a.invoice, 'paid', { paymentRef: 'A' });
  M.settleOrder(b.invoice, 'paid', { paymentRef: 'B' });
  const both = until(g.guildId);
  M.settleOrder(a.invoice, 'reversed', { paymentRef: 'A' });
  assert.equal(until(g.guildId), both - 30 * DAY);
  assert.equal(C.ConfigManager.getConfig(g.guildId).plan, 'premium');
});

test('pagar con Premium de por vida registra el pago pero no cambia nada', () => {
  const g = newGuild();
  M.grantPremium(g, null, 'dueño');
  const o = order(g.guildId);
  assert.equal(M.settleOrder(o.invoice, 'paid', { paymentRef: 'P1' }).changed, true);
  const c = C.ConfigManager.getConfig(g.guildId);
  assert.equal(c.plan, 'premium');
  assert.equal(c.premiumUntil, undefined);
});

test('normalizeCode acepta el código con o sin guiones, espacios ni prefijo', () => {
  for (const input of ['MASS-ABCD-EFGH', 'mass abcd efgh', 'ABCDEFGH', 'massabcdefgh']) {
    assert.equal(M.normalizeCode(input), 'MASS-ABCD-EFGH', input);
  }
});

test('un código se canjea una vez por servidor y respeta sus usos', () => {
  const [code] = M.createCodes({ days: 7, maxUses: 1, count: 1, actorId: 'dueño' });
  const g1 = newGuild();
  const r = M.redeemCode(code.code.toLowerCase(), g1, 'u1');
  assert.equal(r.days, 7);
  assert.equal(C.ConfigManager.getConfig(g1.guildId).plan, 'premium');

  const g2 = newGuild();
  assert.throws(() => M.redeemCode(code.code, g2, 'u2'), /ya se usó/);
});

test('tras 5 intentos fallidos se bloquea a ese usuario un rato', () => {
  const g = newGuild();
  for (let i = 0; i < 5; i++) assert.throws(() => M.redeemCode('MASS-ZZZZ-ZZZZ', g, 'atacante'), /no existe/);
  assert.throws(() => M.redeemCode('MASS-ZZZZ-ZZZZ', g, 'atacante'), /Demasiados intentos/);
  // Otro usuario no queda bloqueado.
  assert.throws(() => M.redeemCode('MASS-ZZZZ-ZZZZ', g, 'otro'), /no existe/);
});

test('prueba de Premium: una por servidor y por usuario, solo sin Premium previo', () => {
  const g = newGuild();
  assert.equal(M.trialBlocker(g, 'u1'), null);
  const end = M.startTrial(g, 'u1');
  assert.ok(Math.abs(end - (Date.now() + M.TRIAL_DAYS * DAY)) < 5000);
  assert.equal(C.ConfigManager.getConfig(g.guildId).premiumSource, 'trial');
  assert.match(M.trialBlocker(g, 'u2') ?? '', /ya usó su prueba/);
  assert.throws(() => M.startTrial(g, 'u2'), /ya usó su prueba/);

  const other = newGuild();
  assert.match(M.trialBlocker(other, 'u1') ?? '', /otro servidor/, 'el mismo usuario en otro servidor');
  assert.equal(M.trialBlocker(other), null, 'sin usuario solo mira el servidor');

  const paid = newGuild();
  M.extendPremium(paid, 30, 'owner');
  assert.match(M.trialBlocker(paid, 'u3') ?? '', /ya tiene un plan de pago/);
  M.revokePremium(paid, 'owner');
  assert.match(M.trialBlocker(paid, 'u3') ?? '', /nunca han tenido un plan de pago/);
});

test('cambiar de plan convierte los días que quedan según su valor', () => {
  const g = newGuild();
  M.settleOrder(M.createOrder({ guildId: g.guildId, userId: '42', packageId: '1m', tier: 'master', days: 30, amount: 15000, currency: 'COP', test: true, provider: 'mercadopago' }).invoice, 'paid', { paymentRef: 'T1' });
  const preview = M.tierChangePreview(C.ConfigManager.getConfig(g.guildId), 'elder');
  assert.ok(preview && preview.from === 'master' && Math.abs(preview.convertedDays - (30 * 5.99) / 9.99) < 0.01);

  const o = M.createOrder({ guildId: g.guildId, userId: '42', packageId: '1m', tier: 'elder', days: 30, amount: 30000, currency: 'COP', test: true, provider: 'mercadopago' });
  M.settleOrder(o.invoice, 'paid', { paymentRef: 'T2' });
  const cfg = C.ConfigManager.getConfig(g.guildId);
  assert.equal(cfg.premiumTier, 'elder');
  const days = (until(g.guildId) - Date.now()) / DAY;
  assert.ok(Math.abs(days - (30 + (30 * 5.99) / 9.99)) < 0.01, `quedan ${days} días`);

  // Reembolsar la orden de Anciano descuenta sus 30 días de Anciano.
  M.settleOrder(o.invoice, 'reversed', { paymentRef: 'T2' });
  const left = (until(g.guildId) - Date.now()) / DAY;
  assert.ok(Math.abs(left - (30 * 5.99) / 9.99) < 0.01, `quedan ${left} días`);
});

test('reembolsar una orden de Maestro con el servidor en Adepto descuenta su valor en días de Adepto', () => {
  const g = newGuild();
  const m = M.createOrder({ guildId: g.guildId, userId: '42', packageId: '1m', tier: 'master', days: 30, amount: 15000, currency: 'COP', test: true, provider: 'mercadopago' });
  M.settleOrder(m.invoice, 'paid', { paymentRef: 'R1' });
  M.settleOrder(M.createOrder({ guildId: g.guildId, userId: '42', packageId: '12m', tier: 'adept', days: 365, amount: 59000, currency: 'COP', test: true, provider: 'mercadopago' }).invoice, 'paid', { paymentRef: 'R2' });
  const before = (until(g.guildId) - Date.now()) / DAY;
  M.settleOrder(m.invoice, 'reversed', { paymentRef: 'R1' });
  const after = (until(g.guildId) - Date.now()) / DAY;
  assert.ok(Math.abs(before - after - (30 * 5.99) / 2.99) < 0.01);
  assert.equal(C.ConfigManager.getConfig(g.guildId).premiumTier, 'adept');
});

test('un código de Anciano da ese plan', () => {
  const g = newGuild();
  const [code] = M.createCodes({ days: 30, tier: 'elder', maxUses: 1, count: 1, actorId: '1' });
  const r = M.redeemCode(code.code, g, '77');
  assert.equal(r.tier, 'elder');
  assert.equal(C.ConfigManager.getConfig(g.guildId).premiumTier, 'elder');
});

test('el reembolso de una orden que nunca se aplicó no quita días', () => {
  const g = newGuild();
  M.settleOrder(order(g.guildId, 60).invoice, 'paid', { paymentRef: 'N1' });
  const before = until(g.guildId);
  const o = order(g.guildId);
  M.settleOrder(o.invoice, 'reversed', { paymentRef: 'N2' });
  assert.equal(until(g.guildId), before);
  // Si después paga otra vez en el mismo enlace, ese pago sí cuenta; y el viejo reembolso no lo quita.
  assert.equal(M.settleOrder(o.invoice, 'paid', { paymentRef: 'N3' }).changed, true);
  assert.equal(until(g.guildId), before + 30 * DAY);
  assert.equal(M.settleOrder(o.invoice, 'reversed', { paymentRef: 'N2' }).changed, false);
});

test('una orden pagada con un plan de por vida no quita días al reembolsarla', () => {
  const g = newGuild();
  M.grantPremium(g, null, '1');
  const o = order(g.guildId);
  M.settleOrder(o.invoice, 'paid', { paymentRef: 'V1' });
  M.grantPremium(g, 40, '1');
  const before = until(g.guildId);
  M.settleOrder(o.invoice, 'reversed', { paymentRef: 'V1' });
  assert.equal(until(g.guildId), before);
});

test('un segundo pago de la misma orden se señala una sola vez', () => {
  const o = order(newGuild().guildId);
  M.settleOrder(o.invoice, 'paid', { paymentRef: 'D1' });
  assert.equal(M.settleOrder(o.invoice, 'paid', { paymentRef: 'D2' }).duplicate, true);
  assert.ok(!M.settleOrder(o.invoice, 'paid', { paymentRef: 'D2' }).duplicate);
});

test('órdenes que hay que volver a consultar: abiertas a menudo, pagadas en la revisión diaria', () => {
  const g = newGuild();
  const [open, rejected, paid, old] = [order(g.guildId), order(g.guildId), order(g.guildId), order(g.guildId)];
  M.settleOrder(rejected.invoice, 'rejected', { paymentRef: 'Q1' });
  M.settleOrder(paid.invoice, 'paid', { paymentRef: 'Q2' });
  M.settleOrder(old.invoice, 'paid', { paymentRef: 'Q3' });
  old.paidAt = Date.now() - 200 * DAY;
  const ids = (deep: boolean) => M.ordersToReview('mercadopago', deep).filter((o) => o.guildId === g.guildId).map((o) => o.invoice).sort();
  assert.deepEqual(ids(false), [open.invoice, rejected.invoice].sort());
  assert.deepEqual(ids(true), [open.invoice, rejected.invoice, paid.invoice].sort());
});

test('una orden sin pagar dura más que su enlace de pago', () => {
  const o = order(newGuild().guildId);
  o.createdAt = Date.now() - 20 * DAY;
  order(newGuild().guildId); // Guardar limpia las viejas.
  assert.ok(M.getOrder(o.invoice), 'a los 20 días sigue');
  o.createdAt = Date.now() - 61 * DAY;
  order(newGuild().guildId);
  assert.equal(M.getOrder(o.invoice), undefined);
});

test('retención: el plan pagado sobrevive al borrado y se borra al vencer', async () => {
  const { runRetention, RETENTION_DAYS } = await import('./dataRetention');
  const now = Date.now();
  const client = { guilds: { cache: new Map([['1', {}]]) } } as never;
  const paid = newGuild();
  const free = newGuild();
  M.settleOrder(order(paid.guildId, 365).invoice, 'paid', { paymentRef: 'X1' });
  const ends = until(paid.guildId);
  paid.callerRoleId = '123456789012345678';
  for (const g of [paid, free]) {
    C.ConfigManager.saveConfig(g);
    C.ConfigManager.markGuildLeft(g.guildId, now - (RETENTION_DAYS + 1) * DAY);
  }
  runRetention(client, now);
  assert.equal(C.ConfigManager.peekConfig(free.guildId), null);
  const kept = C.ConfigManager.peekConfig(paid.guildId);
  assert.equal(kept?.premiumUntil, ends);
  assert.equal(kept?.premiumTier, 'master');
  assert.equal(kept?.callerRoleId, undefined, 'lo demás se borra');
  runRetention(client, now + DAY);
  assert.equal(C.ConfigManager.peekConfig(paid.guildId)?.premiumUntil, ends, 'sigue en las siguientes vueltas');
  // Vuelve el bot: conserva el plan. Si se va otra vez, cuenta el plazo normal.
  C.ConfigManager.clearGuildLeft(paid.guildId);
  assert.equal(C.ConfigManager.peekConfig(paid.guildId)?.leftAt, undefined);
  assert.equal(C.ConfigManager.peekConfig(paid.guildId)?.planOnly, undefined);
  C.ConfigManager.markGuildLeft(paid.guildId, now - 31 * DAY);
  runRetention(client, now);
  runRetention(client, ends + 1);
  assert.equal(C.ConfigManager.peekConfig(paid.guildId), null, 'vencido: se borra del todo');
});
