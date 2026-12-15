/** Tests del editor de compos como texto: formato, ids conservados, builds y emojis que Discord acepta. */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseRolesText, sanitizeEmoji, serializeRolesText } from './compoEditor';
import type { RoleTemplate } from '../types/ping';

test('formato de texto: emoji, nombre, cupos y armas', () => {
  const roles = parseRolesText('🛡️ Tanque x1: Maza íncubo / Maza\n💚 Healer x2\nDPS x∞: Dagas\nScout');
  assert.deepEqual(
    roles.map((r) => [r.emoji, r.label, r.maxSlots]),
    [
      ['🛡️', 'Tanque (Maza íncubo / Maza)', 1],
      ['💚', 'Healer', 2],
      ['⚔️', 'DPS (Dagas)', 0],
      ['⚔️', 'Scout', 0],
    ]
  );
});

test('formato antiguo con barras y descripción', () => {
  const [r] = parseRolesText('🛡️ | Tanque (Maza) | 2 | Abre las peleas');
  assert.equal(r.emoji, '🛡️');
  assert.equal(r.label, 'Tanque (Maza)');
  assert.equal(r.maxSlots, 2);
  assert.equal(r.description, 'Abre las peleas');
});

test('serializar y volver a leer deja la compo igual', () => {
  const roles = parseRolesText('🛡️ Tanque x1: Maza\n💚 Healer x2\n⚔️ DPS x∞');
  const again = parseRolesText(serializeRolesText(roles), roles);
  assert.deepEqual(again, roles);
});

test('editar como texto conserva el id, la build y los swaps del rol con el mismo nombre', () => {
  const existing: RoleTemplate[] = [
    {
      id: 'tank',
      label: 'Tanque (Maza)',
      emoji: '🛡️',
      maxSlots: 1,
      description: 'Abre',
      build: { weapon: 'MAIN_MACE', armor: 'ARMOR_PLATE_SET1' },
      enchant: { weapon: 3 },
      swaps: [{ label: 'Boss', build: { weapon: '2H_MACE' } }],
    },
  ];
  // Cambia cupos y mayúsculas/tildes del nombre: sigue siendo el mismo rol.
  const [r, nuevo] = parseRolesText('🛡️ TANQUE x2: Maza pesada\n🏹 Arquero x3', existing);
  assert.equal(r.id, 'tank', 'si cambia el id se pierde la gente anotada en ese rol');
  assert.equal(r.maxSlots, 2);
  assert.equal(r.description, 'Abre');
  assert.deepEqual(r.build, existing[0].build);
  assert.deepEqual(r.enchant, existing[0].enchant);
  assert.deepEqual(r.swaps, existing[0].swaps);
  assert.notEqual(nuevo.id, 'tank');
  assert.equal(nuevo.build, undefined);
});

test('cupos fuera de rango y líneas vacías', () => {
  const roles = parseRolesText('\n\nTanque x0\n   \nHealer | Healer | -3\n');
  assert.deepEqual(roles.map((r) => r.maxSlots), [0, 0]);
  assert.equal(parseRolesText('|||').length, 0, 'sin nombre no hay rol');
});

test('sanitizeEmoji: deja pasar Unicode y emojis propios, cambia lo demás por el de respaldo', () => {
  assert.equal(sanitizeEmoji('🛡️'), '🛡️');
  assert.equal(sanitizeEmoji(' <:maza:123456789012345678> '), '<:maza:123456789012345678>');
  assert.equal(sanitizeEmoji('<a:fuego:123456789012345678>'), '<a:fuego:123456789012345678>');
  assert.equal(sanitizeEmoji('abc'), '⚔️');
  assert.equal(sanitizeEmoji(':shield:'), '⚔️');
  assert.equal(sanitizeEmoji(''), '⚔️');
  assert.equal(sanitizeEmoji('xx', '🏹'), '🏹');
});
