/** Tests de las estadísticas del killboard: resumen, K/D, semana y agrupación de batallas. */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { kdRatio, StatEvent, summarize, toStatEvent, weekBoundary } from './killStats';
import { splitBattles } from './killfeed';
import type { EventPlayer, KillEvent } from './albion';

const st = (id: number, kind: 'kill' | 'death', ourName: string, value: number, otherGuild = 'Rival'): StatEvent => ({
  id,
  at: id * 1000,
  kind,
  fame: 10_000,
  value,
  ourName,
  otherName: `x${id}`,
  otherGuild,
});

test('resumen: totales, rankings, mejor kill y peor muerte', () => {
  const s = summarize([st(1, 'kill', 'Ana', 100), st(2, 'kill', 'Ana', 500), st(3, 'kill', 'Bea', 50, 'Otro'), st(4, 'death', 'Bea', 900), st(5, 'death', 'Ana', 0)]);
  assert.equal(s.kills, 3);
  assert.equal(s.deaths, 2);
  assert.equal(s.valueWon, 650);
  assert.equal(s.valueLost, 900);
  assert.equal(s.fameWon, 30_000);
  assert.deepEqual(s.topKillers, [['Ana', 2], ['Bea', 1]]);
  assert.deepEqual(s.rivals, [['Rival', 4], ['Otro', 1]]);
  assert.equal(s.bestKill?.id, 2);
  assert.equal(s.worstDeath?.id, 4);
});

test('K/D', () => {
  assert.equal(kdRatio(5, 2), '2,5');
  assert.equal(kdRatio(3, 0), '∞');
  assert.equal(kdRatio(0, 0), '0');
});

test('semana: último lunes a las 12:00 UTC', () => {
  // Miércoles 2 de diciembre de 2026 → lunes 30 de noviembre.
  assert.equal(weekBoundary(Date.parse('2026-12-02T15:00:00Z')), Date.parse('2026-11-30T12:00:00Z'));
  // Lunes antes de las 12:00 → el lunes anterior.
  assert.equal(weekBoundary(Date.parse('2026-11-30T11:59:00Z')), Date.parse('2026-11-23T12:00:00Z'));
  assert.equal(weekBoundary(Date.parse('2026-11-30T12:00:00Z')), Date.parse('2026-11-30T12:00:00Z'));
  // Domingo.
  assert.equal(weekBoundary(Date.parse('2026-12-06T23:00:00Z')), Date.parse('2026-11-30T12:00:00Z'));
});

const player = (id: string, guildId?: string, damage = 0): EventPlayer => ({ id, name: id, guildId, ip: 1000, equipment: {}, damage });
const ev = (id: number, battleId?: number): KillEvent => ({
  id,
  server: 'americas',
  at: 0,
  fame: 1,
  killer: player('k', 'X'),
  victim: player('v', 'Y'),
  participants: [],
  groupSize: 1,
  inventoryCount: 0,
  inventory: [],
  battleId,
});

test('kill de asistencia: cuenta para el nuestro que más aportó', () => {
  const e = { ...ev(1), participants: [player('k', 'X', 900), player('ana', 'G', 100), player('bea', 'G', 400)] };
  const s = toStatEvent(e, 'kill', { guildIds: new Set(['G']), playerIds: new Set() }, 0);
  assert.equal(s.ourName, 'bea');
  assert.equal(s.otherName, 'v');
});

test('batallas: se agrupan desde el mínimo o si ya están abiertas', () => {
  const items = [ev(1, 7), ev(2, 7), ev(3, 7), ev(4, 8), ev(5), ev(6, 9)].map((e) => ({ e }));
  const r = splitBattles(items, 3, new Set([9]));
  assert.deepEqual([...r.battles.keys()].sort(), [7, 9]);
  assert.equal(r.battles.get(7)!.length, 3);
  assert.deepEqual(r.single.map((i) => i.e.id), [4, 5]);
  assert.equal(splitBattles(items, 0, new Set([9])).single.length, 6, 'desactivado');
});
