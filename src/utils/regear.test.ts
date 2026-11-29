/** Tests del regear: tier pedido, comparación con la build y sus swaps, ventana de la salida. */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { compareWithBuild, diedDuringPing, itemEquivalent, parseEventRef, PING_MARGIN_MS, requiredEquivalent, roleOfUser } from './regear';
import type { ActivePing, RoleTemplate } from '../types/ping';

test('tier equivalente pedido por el ping', () => {
  assert.equal(requiredEquivalent('Equivalente T7 / T8'), 7);
  assert.equal(requiredEquivalent('8.1'), 9);
  assert.equal(requiredEquivalent('T6.2 mínimo'), 8);
  assert.equal(requiredEquivalent('Lo que tengas'), undefined);
  assert.equal(requiredEquivalent('1200 IP'), undefined, 'una IP no es un tier');
  assert.equal(itemEquivalent('T7_MAIN_SWORD@1'), 8);
  assert.equal(itemEquivalent('T8_MAIN_SWORD'), 8);
});

const role: RoleTemplate = {
  id: 'dps',
  label: 'DPS',
  emoji: '⚔️',
  maxSlots: 0,
  build: { weapon: 'MAIN_SWORD', armor: 'ARMOR_PLATE_SET2' },
  swaps: [{ label: 'Boss', build: { weapon: '2H_CLAYMORE' } }],
};

test('coincide con la build o con un swap', () => {
  const ok = compareWithBuild({ MainHand: { type: 'T8_MAIN_SWORD@1', quality: 2, count: 1 }, Armor: { type: 'T8_ARMOR_PLATE_SET2', quality: 1, count: 1 } }, role, 'T8');
  assert.deepEqual(ok.warnings, []);
  const swap = compareWithBuild({ MainHand: { type: 'T8_2H_CLAYMORE', quality: 1, count: 1 } }, role, '');
  assert.deepEqual(swap.warnings, []);
});

test('avisa del arma distinta, del arma que falta y del tier bajo', () => {
  const other = compareWithBuild({ MainHand: { type: 'T8_MAIN_DAGGER', quality: 1, count: 1 } }, role, '');
  assert.equal(other.warnings.length, 1);
  assert.deepEqual(other.slots, ['MainHand']);
  assert.equal(compareWithBuild({}, role, '').warnings.length, 1, 'sin arma');
  const low = compareWithBuild({ MainHand: { type: 'T6_MAIN_SWORD', quality: 1, count: 1 } }, role, 'Equivalente T8');
  assert.match(low.warnings.join(' '), /por debajo/);
});

test('sin build solo se comprueba el tier', () => {
  assert.deepEqual(compareWithBuild({ MainHand: { type: 'T8_MAIN_DAGGER', quality: 1, count: 1 } }, undefined, 'T8').warnings, []);
});

test('ventana de la salida y rol del jugador', () => {
  const ping = {
    startTimeUnix: 1_000_000,
    closedAt: 1_000_000_000 + 3_600_000,
    roster: { dps: [{ userId: 'u1' }] },
    bench: [{ userId: 'u2' }],
    roles: [role],
  } as unknown as ActivePing;
  assert.equal(diedDuringPing(ping, 1_000_000_000 - PING_MARGIN_MS + 1), true);
  assert.equal(diedDuringPing(ping, 1_000_000_000 - PING_MARGIN_MS - 1), false);
  assert.equal(diedDuringPing(ping, 1_000_000_000 + 3_600_000 + PING_MARGIN_MS + 1), false);
  assert.equal(roleOfUser(ping, 'u1')?.id, 'dps');
  assert.equal(roleOfUser(ping, 'u2'), undefined);
});

test('enlace o número del evento', () => {
  assert.equal(parseEventRef('https://albiononline.com/killboard/kill/1486259353'), 1486259353);
  assert.equal(parseEventRef(' 1486259353 '), 1486259353);
  assert.equal(parseEventRef('hola'), null);
});
