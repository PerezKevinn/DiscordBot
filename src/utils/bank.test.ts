/**
 * Tests del banco del gremio: saldos en efectivo y banco, retiros con plata retenida, transferencias,
 * tesorería, recargo del loot y regears en plata. Se ejecutan en una carpeta temporal para no tocar data/.
 */
import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'fs';
import os from 'os';
import path from 'path';
import type { GuildConfig } from '../types/ping';

const originalCwd = process.cwd();
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'massup-bank-'));
let B: typeof import('./bank');
let C: typeof import('./configManager');

before(async () => {
  process.chdir(tmp);
  B = await import('./bank');
  C = await import('./configManager');
});

after(() => {
  process.chdir(originalCwd);
  fs.rmSync(tmp, { recursive: true, force: true });
});

let n = 100000;
function guild(premium = false): GuildConfig {
  const config = C.ConfigManager.getConfig(String(++n), 'Gremio');
  if (premium) config.plan = 'premium';
  return config;
}

const A = '111111111111111111';
const Bo = '222222222222222222';
const BANKER = '999999999999999999';

test('depósito al banco y ajuste a favor al efectivo; el total ordena el ranking', () => {
  const g = guild();
  B.deposit(g, A, 'Ana', 5_000_000, BANKER, 'trade');
  B.adjust(g, A, 'Ana', 300_000, BANKER);
  B.deposit(g, Bo, 'Bo', 8_000_000, BANKER);
  const a = B.balanceOf(g.guildId, A);
  assert.equal(a.cash, 300_000);
  assert.equal(a.bank, 5_000_000);
  assert.equal(a.total, 5_300_000);
  assert.deepEqual(
    B.bankRanking(g.guildId).map((r) => [r.name, r.rank]),
    [['Bo', 1], ['Ana', 2]]
  );
  assert.equal(B.rankOf(g.guildId, A), 2);
  assert.equal(B.rankOf(g.guildId, '333333333333333333'), null);
});

test('empates en el ranking comparten puesto', () => {
  const g = guild();
  B.deposit(g, A, 'Ana', 1000, BANKER);
  B.deposit(g, Bo, 'Bo', 1000, BANKER);
  assert.deepEqual(B.bankRanking(g.guildId).map((r) => r.rank), [1, 1]);
});

test('cantidades no válidas', () => {
  const g = guild();
  assert.throws(() => B.deposit(g, A, 'Ana', 0, BANKER), B.BankError);
  assert.throws(() => B.deposit(g, A, 'Ana', -5, BANKER), B.BankError);
  assert.throws(() => B.deposit(g, A, 'Ana', 1.5, BANKER), B.BankError);
  assert.throws(() => B.deposit(g, A, 'Ana', B.MAX_AMOUNT + 1, BANKER), B.BankError);
  assert.throws(() => B.deposit(g, 'abc', 'Ana', 10, BANKER), B.BankError);
});

test('un ajuste en contra sale del efectivo y luego del banco, y no deja el saldo en negativo', () => {
  const g = guild();
  B.adjust(g, A, 'Ana', 100, BANKER);
  B.deposit(g, A, 'Ana', 1000, BANKER);
  const tx = B.adjust(g, A, 'Ana', -300, BANKER);
  assert.deepEqual([tx.deltas[0].cash, tx.deltas[0].bank], [-100, -200]);
  assert.deepEqual([B.balanceOf(g.guildId, A).cash, B.balanceOf(g.guildId, A).bank], [0, 800]);
  assert.throws(() => B.adjust(g, A, 'Ana', -801, BANKER), /No se puede quitar tanto/);
});

test('guardar pasa efectivo al banco; "todo" guarda el efectivo entero', () => {
  const g = guild();
  B.adjust(g, A, 'Ana', 1000, BANKER);
  B.storeCash(g, A, 'Ana', 400);
  assert.deepEqual([B.balanceOf(g.guildId, A).cash, B.balanceOf(g.guildId, A).bank], [600, 400]);
  assert.throws(() => B.storeCash(g, A, 'Ana', 601), /tanto efectivo/);
  B.storeCash(g, A, 'Ana', null);
  assert.deepEqual([B.balanceOf(g.guildId, A).cash, B.balanceOf(g.guildId, A).bank], [0, 1000]);
  assert.throws(() => B.storeCash(g, A, 'Ana', null), /No tienes efectivo/);
});

test('el retiro retiene la plata hasta que se paga, y al pagar sale primero del efectivo', () => {
  const g = guild();
  B.adjust(g, A, 'Ana', 200, BANKER);
  B.deposit(g, A, 'Ana', 800, BANKER);
  B.treasuryMove(g, 1000, BANKER, 'fondos');
  const r = B.requestWithdrawal(g, A, 'Ana', 700);
  const bal = B.balanceOf(g.guildId, A);
  assert.equal(bal.held, 700);
  assert.equal(bal.available, 300);
  // Lo retenido no se puede volver a pedir ni transferir ni quitar en un ajuste.
  assert.throws(() => B.requestWithdrawal(g, A, 'Ana', 301), /tanta plata/);
  assert.throws(() => B.transfer(g, { userId: A, name: 'Ana' }, { userId: Bo, name: 'Bo' }, 301), /tanta plata/);
  assert.throws(() => B.adjust(g, A, 'Ana', -301, BANKER), /No se puede quitar/);

  const paid = B.resolveWithdrawal(g.guildId, r.id, 'paid', BANKER);
  assert.equal(paid.status, 'paid');
  const after = B.balanceOf(g.guildId, A);
  assert.deepEqual([after.cash, after.bank, after.held], [0, 300, 0]);
  const tx = B.bankHistory(g.guildId, { userId: A })[0];
  assert.equal(tx.kind, 'withdraw');
  assert.deepEqual([tx.deltas[0].cash, tx.deltas[0].bank], [-200, -500]);
  assert.throws(() => B.resolveWithdrawal(g.guildId, r.id, 'rejected', BANKER), /ya se resolvió/);
});

test('rechazar o cancelar un retiro libera la plata sin tocar el saldo', () => {
  const g = guild();
  B.deposit(g, A, 'Ana', 1000, BANKER);
  const r1 = B.requestWithdrawal(g, A, 'Ana', 500);
  const r2 = B.requestWithdrawal(g, A, 'Ana', 500);
  B.resolveWithdrawal(g.guildId, r1.id, 'rejected', BANKER, 'sin plata en el banco');
  assert.throws(() => B.resolveWithdrawal(g.guildId, r2.id, 'cancelled', BANKER), /Solo quien la pidió/);
  B.resolveWithdrawal(g.guildId, r2.id, 'cancelled', A);
  const bal = B.balanceOf(g.guildId, A);
  assert.deepEqual([bal.total, bal.held], [1000, 0]);
  assert.equal(B.getWithdrawal(g.guildId, r1.id)?.reason, 'sin plata en el banco');
  assert.equal(B.bankHistory(g.guildId).filter((t) => t.kind === 'withdraw').length, 0);
});

test('como mucho 3 retiros pendientes por miembro', () => {
  const g = guild();
  B.deposit(g, A, 'Ana', 1000, BANKER);
  for (let i = 0; i < B.MAX_PENDING_PER_USER; i++) B.requestWithdrawal(g, A, 'Ana', 10);
  assert.throws(() => B.requestWithdrawal(g, A, 'Ana', 10), /retiros pendientes/);
  assert.equal(B.listWithdrawals(g.guildId, 'pending').length, B.MAX_PENDING_PER_USER);
});

test('transferencia: sale de lo disponible del que envía y entra al efectivo del otro', () => {
  const g = guild();
  B.deposit(g, A, 'Ana', 1000, BANKER);
  const tx = B.transfer(g, { userId: A, name: 'Ana' }, { userId: Bo, name: 'Bo' }, 400, 'por las pociones');
  assert.equal(tx.deltas.length, 2);
  assert.equal(B.balanceOf(g.guildId, A).bank, 600);
  assert.equal(B.balanceOf(g.guildId, Bo).cash, 400);
  assert.throws(() => B.transfer(g, { userId: A, name: 'Ana' }, { userId: A, name: 'Ana' }, 1), /ti mismo/);
  // El historial de cada uno incluye la transferencia.
  assert.equal(B.bankHistory(g.guildId, { userId: Bo })[0].id, tx.id);
});

test('tesorería: ingresos y gastos manuales', () => {
  const g = guild();
  B.treasuryMove(g, 2_000_000, BANKER, 'donación');
  B.treasuryMove(g, -500_000, BANKER, 'reparaciones del HO');
  assert.equal(B.treasuryOf(g.guildId), 1_500_000);
  assert.throws(() => B.treasuryMove(g, 0, BANKER), B.BankError);
});

test('recargo del loot a la tesorería solo con Premium; se corrige por diferencia y se devuelve al borrar', () => {
  const free = guild();
  assert.equal(B.syncLootTax(free, { id: 'p1', title: 'ZvZ' }, 1_000_000, BANKER), null);
  assert.equal(B.treasuryOf(free.guildId), 0);

  const g = guild(true);
  B.syncLootTax(g, { id: 'p1', title: 'ZvZ' }, 1_000_000, BANKER);
  assert.equal(B.treasuryOf(g.guildId), 1_000_000);
  // Corrección del reparto: solo la diferencia.
  const fix = B.syncLootTax(g, { id: 'p1', title: 'ZvZ' }, 1_200_000, BANKER);
  assert.equal(fix?.treasury, 200_000);
  assert.equal(B.treasuryOf(g.guildId), 1_200_000);
  // Mismo importe: nada.
  assert.equal(B.syncLootTax(g, { id: 'p1', title: 'ZvZ' }, 1_200_000, BANKER), null);
  // Borrado del reparto: se devuelve todo, aunque el servidor ya no sea Premium.
  g.plan = 'free';
  B.syncLootTax(g, { id: 'p1', title: 'ZvZ' }, 0, BANKER);
  assert.equal(B.treasuryOf(g.guildId), 0);
});

test('regear en plata: Premium, al efectivo del jugador; la tesorería paga cuando lo retira', () => {
  const regear = { id: 'rg1', userId: A, userName: 'Ana', playerName: 'AnaAO' };
  const free = guild();
  assert.throws(() => B.payRegear(free, regear, 1000, BANKER), /desde 🛡️ Maestro/);
  assert.throws(() => B.assertCanPayRegear(free, 1000), /desde 🛡️ Maestro/);

  const g = guild(true);
  B.treasuryMove(g, 5_000_000, BANKER);
  B.payRegear(g, regear, 1_800_000, BANKER);
  assert.equal(B.balanceOf(g.guildId, A).cash, 1_800_000);
  // Abonar el regear no toca la tesorería…
  assert.equal(B.treasuryOf(g.guildId), 5_000_000);
  const t = B.bankTotals(g.guildId);
  assert.deepEqual([t.cash, t.bank, t.treasury], [1_800_000, 0, 5_000_000]);
  // …sale de ella cuando el jugador lo retira.
  const r = B.requestWithdrawal(g, A, 'Ana', 1_800_000);
  B.resolveWithdrawal(g.guildId, r.id, 'paid', BANKER);
  assert.equal(B.treasuryOf(g.guildId), 3_200_000);
  assert.equal(B.balanceOf(g.guildId, A).total, 0);
});

test('el depósito no entra en la tesorería; el retiro pagado sale de ella', () => {
  const g = guild();
  B.deposit(g, A, 'Ana', 1000, BANKER);
  assert.equal(B.treasuryOf(g.guildId), 0);
  assert.equal(B.bankHistory(g.guildId)[0].treasury, 0);
  B.treasuryMove(g, 1000, BANKER, 'ingresos');
  const r = B.requestWithdrawal(g, A, 'Ana', 600);
  B.resolveWithdrawal(g.guildId, r.id, 'paid', BANKER);
  assert.equal(B.treasuryOf(g.guildId), 400);
  assert.equal(B.bankHistory(g.guildId)[0].treasury, -600);
  // Rechazar no toca la tesorería.
  const r2 = B.requestWithdrawal(g, A, 'Ana', 100);
  B.resolveWithdrawal(g.guildId, r2.id, 'rejected', BANKER);
  assert.equal(B.treasuryOf(g.guildId), 400);
});

test('no se paga un retiro si la tesorería no tiene plata suficiente', () => {
  const g = guild();
  B.adjust(g, A, 'Ana', 1000, BANKER);
  const r = B.requestWithdrawal(g, A, 'Ana', 1000);
  assert.throws(() => B.resolveWithdrawal(g.guildId, r.id, 'paid', BANKER), /tesorería no tiene plata suficiente/);
  // Nada cambia y la solicitud sigue pendiente.
  assert.equal(B.balanceOf(g.guildId, A).total, 1000);
  assert.equal(B.getWithdrawal(g.guildId, r.id)?.status, 'pending');
  B.treasuryMove(g, 1000, BANKER, 'fondos');
  B.resolveWithdrawal(g.guildId, r.id, 'paid', BANKER);
  assert.equal(B.treasuryOf(g.guildId), 0);
});

test('banco desactivado: no se puede mover nada', () => {
  const g = guild();
  B.updateBankSettings(g, { enabled: false });
  assert.throws(() => B.deposit(g, A, 'Ana', 10, BANKER), /desactivado/);
  assert.throws(() => B.requestWithdrawal(g, A, 'Ana', 10), /desactivado/);
});

test('ajustes: null quita el rol o el canal', () => {
  const g = guild();
  B.updateBankSettings(g, { bankerRoleId: '123456789012345678', channelId: '223456789012345678' });
  assert.equal(B.bankSettings(g).bankerRoleId, '123456789012345678');
  B.updateBankSettings(g, { bankerRoleId: null });
  assert.equal(B.bankSettings(g).bankerRoleId, undefined);
  assert.equal(B.bankSettings(g).channelId, '223456789012345678');
});

test('historial: filtro por días y CSV', () => {
  const g = guild();
  const now = Date.now();
  B.deposit(g, A, 'Ana', 10, BANKER, '', now - 40 * 86_400_000);
  B.deposit(g, A, 'Ana; "la"', 20, BANKER, 'nota', now);
  assert.equal(B.bankHistory(g.guildId).length, 2);
  assert.equal(B.bankHistory(g.guildId, { sinceDays: 30 }, now).length, 1);
  const csv = B.bankCsv(B.bankHistory(g.guildId));
  const lines = csv.split('\n');
  assert.equal(lines.length, 3);
  assert.match(lines[0], /^Fecha;Tipo;Miembro/);
  assert.match(lines[2], /"Ana; ""la"""/);
});

test('cantidades con signo', () => {
  assert.equal(B.parseSignedSilver('-1,5m'), -1_500_000);
  assert.equal(B.parseSignedSilver('+500k'), 500_000);
  assert.equal(B.parseSignedSilver('2.000.000'), 2_000_000);
  assert.equal(B.parseSignedSilver('abc'), null);
});

test('los datos se guardan en disco y se vuelven a leer', () => {
  const g = guild();
  B.deposit(g, A, 'Ana', 1234, BANKER);
  B.evictBank(g.guildId);
  assert.equal(B.balanceOf(g.guildId, A).bank, 1234);
  B.purgeBank(g.guildId);
  assert.equal(B.balanceOf(g.guildId, A).total, 0);
});

test('recargo del loot: sin Premium o con el banco apagado no cambia lo ya abonado al editar el reparto', () => {
  const g = guild(true);
  B.syncLootTax(g, { id: 'p1', title: 'ZvZ' }, 500_000, BANKER);
  g.plan = 'free';
  assert.equal(B.syncLootTax(g, { id: 'p1', title: 'ZvZ' }, 900_000, BANKER), null);
  g.plan = 'premium';
  g.bank = { enabled: false };
  assert.equal(B.syncLootTax(g, { id: 'p1', title: 'ZvZ' }, 900_000, BANKER), null);
  assert.equal(B.treasuryOf(g.guildId), 500_000);
  // Una corrección a la baja resta solo la diferencia.
  g.bank = { enabled: true };
  const fix = B.syncLootTax(g, { id: 'p1', title: 'ZvZ' }, 200_000, BANKER);
  assert.deepEqual([fix?.treasury, fix?.note], [-300_000, 'ZvZ (corrección)']);
  assert.equal(B.treasuryOf(g.guildId), 200_000);
});

test('regear en plata: cantidades no válidas no abonan nada', () => {
  const g = guild(true);
  const regear = { id: 'rg1', userId: A, userName: 'Ana', playerName: 'AnaAO' };
  for (const amount of [0, -1000, 1.5, B.MAX_AMOUNT + 1]) {
    assert.throws(() => B.payRegear(g, regear, amount, BANKER), B.BankError);
    assert.throws(() => B.assertCanPayRegear(g, amount), B.BankError);
  }
  assert.equal(B.balanceOf(g.guildId, A).total, 0);
  assert.equal(B.bankHistory(g.guildId).length, 0);
});

test('pagar un retiro que se canceló o rechazó no hace nada', () => {
  const g = guild();
  B.deposit(g, A, 'Ana', 1000, BANKER);
  B.treasuryMove(g, 1000, BANKER);
  const r1 = B.requestWithdrawal(g, A, 'Ana', 400);
  const r2 = B.requestWithdrawal(g, A, 'Ana', 400);
  B.resolveWithdrawal(g.guildId, r1.id, 'cancelled', A);
  B.resolveWithdrawal(g.guildId, r2.id, 'rejected', BANKER);
  assert.throws(() => B.resolveWithdrawal(g.guildId, r1.id, 'paid', BANKER), /ya se resolvió/);
  assert.throws(() => B.resolveWithdrawal(g.guildId, r2.id, 'paid', BANKER), /ya se resolvió/);
  assert.throws(() => B.resolveWithdrawal(g.guildId, 'wd-nope', 'paid', BANKER), /ya no existe/);
  assert.deepEqual([B.balanceOf(g.guildId, A).total, B.treasuryOf(g.guildId)], [1000, 1000]);
});

test('con 500 retiros pendientes se descartan los resueltos y no se pierde ningún pendiente', () => {
  const g = guild();
  const users = Array.from({ length: 167 }, (_, i) => String(300000000000000000n + BigInt(i)));
  for (const u of users) B.deposit(g, u, 'x', 100, BANKER);
  const done = B.requestWithdrawal(g, users[0], 'x', 1);
  B.resolveWithdrawal(g.guildId, done.id, 'cancelled', users[0]);
  let created = 0;
  for (const u of users) {
    for (let i = 0; i < 3 && created < 500; i++, created++) B.requestWithdrawal(g, u, 'x', 1);
  }
  const all = B.listWithdrawals(g.guildId);
  assert.equal(all.length, 500);
  assert.equal(all.filter((r) => r.status === 'pending').length, 500);
  assert.equal(B.getWithdrawal(g.guildId, done.id), undefined);
});
