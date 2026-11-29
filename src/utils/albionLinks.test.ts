/** Tests del cálculo de roles de los vinculados: reglas de gremio y alianza, y retención al quitar. */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { desiredRoleIds, looksTruncated, MISSES_TO_REMOVE, planRoleChanges, removalLimit } from './albionLinks';
import type { AlbionRoleRule } from '../types/ping';

const rules: AlbionRoleRule[] = [
  { id: 'a', kind: 'guild', albionId: 'GUILD_A_000', name: 'A', roleId: 'rA' },
  { id: 'b', kind: 'alliance', albionId: 'ALLY_X_0000', name: 'X', roleId: 'rX' },
];

test('regla de gremio y de alianza', () => {
  assert.deepEqual([...desiredRoleIds(rules, { guildId: 'GUILD_A_000', allianceId: 'ALLY_X_0000' })].sort(), ['rA', 'rX']);
  assert.deepEqual([...desiredRoleIds(rules, { guildId: 'OTRO' })], []);
  assert.deepEqual([...desiredRoleIds(rules, {})], []);
});

test('la alianza se reconoce por la lista de gremios si el jugador la trae vacía', () => {
  const allianceGuilds = new Map([['ALLY_X_0000', new Set(['GUILD_B_000'])]]);
  assert.deepEqual([...desiredRoleIds(rules, { guildId: 'GUILD_B_000' }, allianceGuilds)], ['rX']);
});

test('dar es inmediato; quitar necesita varias revisiones confirmadas', () => {
  const managed = new Set(['rA', 'rX']);
  const held = new Set(['rA']);
  const none = new Set<string>();

  let plan = planRoleChanges(managed, new Set(['rA', 'rX']), held, {}, true);
  assert.deepEqual(plan.add, ['rX']);
  assert.deepEqual(plan.remove, []);

  plan = planRoleChanges(managed, none, held, {}, true);
  assert.deepEqual(plan.remove, [], 'la primera vez solo cuenta');
  assert.equal(plan.misses.rA, 1);

  const unsure = planRoleChanges(managed, none, held, plan.misses, false);
  assert.deepEqual(unsure.remove, [], 'sin datos confirmados no avanza');
  assert.equal(unsure.misses.rA, 1);

  let misses = plan.misses;
  for (let i = 1; i < MISSES_TO_REMOVE; i++) {
    plan = planRoleChanges(managed, none, held, misses, true);
    misses = plan.misses;
  }
  assert.deepEqual(plan.remove, ['rA']);
});

test('si vuelve a tocarle el rol, el contador se reinicia', () => {
  const plan = planRoleChanges(new Set(['rA']), new Set(['rA']), new Set(['rA']), { rA: 1 }, true);
  assert.deepEqual(plan.misses, {});
});

test('los roles que no gestiona el bot no se tocan', () => {
  const plan = planRoleChanges(new Set(['rA']), new Set(), new Set(['rA', 'otro']), { rA: 5 }, true);
  assert.deepEqual(plan.remove, ['rA']);
});

test('tope de retiradas y listas sospechosas', () => {
  assert.equal(removalLimit(2), 3);
  assert.equal(removalLimit(100), 30);
  assert.equal(looksTruncated(0, undefined), true);
  assert.equal(looksTruncated(20, 50), true);
  assert.equal(looksTruncated(40, 50), false);
  assert.equal(looksTruncated(2, 5), false, 'gremios pequeños varían mucho');
});
