/** Tests del encantamiento de las builds al guardar desde el panel y de su icono. */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { clampEnchant, enchantedIcon, enchantLabel, getItem, itemIconUrl, maxEnchant } from '../data/items';
import { cleanEnchant, contentSchema, toContentType } from './validation';

const base = {
  name: 'ZvZ',
  emoji: '⚔️',
  subtitle: 'zvz',
  accentColor: '#D4AF37',
  defaultGearTier: 'T8',
  defaultMount: 'Buey',
  defaultZone: 'Martlock',
};

test('encantamiento máximo por hueco e icono', () => {
  assert.equal(maxEnchant('weapon'), 4);
  assert.equal(maxEnchant('cape'), 4);
  assert.equal(maxEnchant('food'), 3);
  assert.equal(maxEnchant('mount'), 0);
  assert.equal(clampEnchant('potion', 4), 3);
  assert.equal(clampEnchant('weapon', -1), 0);
  assert.equal(clampEnchant('weapon', 2.7), 2);
  const mace = getItem('MAIN_MACE')!;
  assert.equal(enchantedIcon(mace, 2), `${mace.icon}@2`);
  assert.equal(enchantedIcon(mace, 0), mace.icon);
  assert.match(itemIconUrl(mace, 64, 3), /%403\.png\?size=64$/);
  assert.equal(enchantLabel(0), '');
  assert.equal(enchantLabel(4), '.4');
});

test('cleanEnchant: solo huecos con ítem, dentro del máximo y sin .0', () => {
  assert.deepEqual(cleanEnchant({ weapon: 'MAIN_MACE', food: 'T4_MEAL_SANDWICH' }, { weapon: 2, food: 4, armor: 3, head: 0 }), { weapon: 2, food: 3 });
  assert.equal(cleanEnchant({ weapon: 'MAIN_MACE' }, { weapon: 0 }), undefined);
  assert.equal(cleanEnchant(undefined, { weapon: 2 }), undefined);
});

test('guardar desde el panel: el encantamiento se guarda en la build y en los swaps', () => {
  const input = contentSchema.parse({
    ...base,
    roles: [
      {
        name: 'Tanque',
        emoji: '🛡️',
        maxSlots: 1,
        build: { weapon: 'MAIN_MACE', armor: 'ARMOR_PLATE_SET1' },
        enchant: { weapon: 3, armor: null, shoes: 2 },
        swaps: [{ label: 'Boss', build: { weapon: 'MAIN_MACE' }, enchant: { weapon: 4 } }],
      },
    ],
  });
  const role = toContentType('zvz', input).roles[0];
  assert.deepEqual(role.enchant, { weapon: 3 });
  assert.deepEqual(role.swaps?.[0].enchant, { weapon: 4 });
});

test('guardar desde el panel: una build sin encantamiento queda como antes', () => {
  const input = contentSchema.parse({ ...base, roles: [{ name: 'Healer', emoji: '💚', maxSlots: 1, build: { weapon: 'MAIN_MACE' } }] });
  const role = toContentType('zvz', input).roles[0];
  assert.equal('enchant' in role, false);
  assert.deepEqual(role.build, { weapon: 'MAIN_MACE' });
});

test('guardar desde el panel: un encantamiento fuera de rango no se acepta', () => {
  const bad = contentSchema.safeParse({ ...base, roles: [{ name: 'X', emoji: '⚔️', maxSlots: 1, build: { weapon: 'MAIN_MACE' }, enchant: { weapon: 5 } }] });
  assert.equal(bad.success, false);
});
