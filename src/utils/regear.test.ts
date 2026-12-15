/** Tests del regear: tier pedido, comparación con la build y sus swaps, ventana de la salida. */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { compareWithBuild, diedDuringPing, itemEnchant, itemEquivalent, parseEventRef, PING_MARGIN_MS, requiredEquivalent, roleOfUser } from './regear';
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

test('encantamiento de la build: uno menor avisa, igual o mayor no', () => {
  assert.equal(itemEnchant('T8_MAIN_SWORD@3'), 3);
  assert.equal(itemEnchant('T8_MAIN_SWORD'), 0);
  const enchanted: RoleTemplate = { ...role, enchant: { weapon: 2 }, swaps: [{ label: 'Boss', build: { weapon: '2H_CLAYMORE' }, enchant: { weapon: 1 } }] };
  const sword = (type: string) => compareWithBuild({ MainHand: { type, quality: 1, count: 1 } }, enchanted, '');
  assert.deepEqual(sword('T8_MAIN_SWORD@2').warnings, []);
  assert.deepEqual(sword('T8_MAIN_SWORD@4').warnings, [], 'más encantamiento del pedido vale');
  const low = sword('T8_MAIN_SWORD@1');
  assert.deepEqual(low.slots, ['MainHand']);
  assert.match(low.warnings[0], /\.1, la build pide \.2/);
  assert.match(sword('T8_MAIN_SWORD').warnings[0], /\.0, la build pide \.2/);
  // El swap pide su propio encantamiento para su ítem.
  assert.deepEqual(sword('T8_2H_CLAYMORE@1').warnings, []);
  assert.equal(sword('T8_2H_CLAYMORE').warnings.length, 1);
  // Las builds de antes, sin encantamiento, no piden ninguno.
  assert.deepEqual(compareWithBuild({ MainHand: { type: 'T8_MAIN_SWORD', quality: 1, count: 1 } }, role, '').warnings, []);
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
