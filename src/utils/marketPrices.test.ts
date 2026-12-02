/** Tests del valor estimado de las kills: resumen de precios, calidad y suma de equipo e inventario. */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { ApiPrice, priceFor, summarizePrices, valueWith } from './marketPrices';
import { toInventory, type KillEvent } from './albion';

const NOW = Date.parse('2026-12-02T12:00:00Z');
const row = (item_id: string, city: string, quality: number, price: number, date = '2026-12-02T10:00:00'): ApiPrice => ({
  item_id,
  city,
  quality,
  sell_price_min: price,
  sell_price_min_date: date,
});

test('mediana por ciudad, sin Mercado Negro, ceros ni precios viejos', () => {
  const s = summarizePrices(
    [
      row('T8_SWORD', 'Lymhurst', 1, 100),
      row('T8_SWORD', 'Martlock', 1, 300),
      row('T8_SWORD', 'Bridgewatch', 1, 200),
      row('T8_SWORD', 'Black Market', 1, 9999),
      row('T8_SWORD', 'Caerleon', 1, 0),
      row('T8_SWORD', 'Thetford', 1, 5000, '2026-11-01T10:00:00'),
      row('T8_SWORD', 'Lymhurst', 4, 800),
    ],
    NOW
  );
  assert.deepEqual(s.get('T8_SWORD'), { 1: 200, 4: 800 });
});

test('calidad sin datos usa las demás', () => {
  assert.equal(priceFor({ 1: 100, 3: 300 }, 3), 300);
  assert.equal(priceFor({ 1: 100, 3: 300 }, 2), 200);
  assert.equal(priceFor(undefined, 1), 0);
});

test('inventario: sin huecos y montones juntados', () => {
  const inv = toInventory([{ Type: 'T4_POTION', Quality: 1, Count: 5 }, null, { Type: 'T4_POTION', Quality: 1, Count: 3 }, { Type: 'T6_BAG', Quality: 2, Count: 1 }]);
  assert.deepEqual(inv, [
    { type: 'T4_POTION', quality: 1, count: 8 },
    { type: 'T6_BAG', quality: 2, count: 1 },
  ]);
});

test('valor de equipo e inventario, ordenado y con ítems sin precio', () => {
  const e = {
    victim: { equipment: { MainHand: { type: 'T8_SWORD', quality: 1, count: 1 }, Head: { type: 'T8_RARE', quality: 1, count: 1 } } },
    inventory: [
      { type: 'T4_POTION', quality: 1, count: 10 },
      { type: 'T8_SWORD', quality: 1, count: 1 },
    ],
  } as unknown as KillEvent;
  const prices = new Map([
    ['T8_SWORD', { 1: 1000 }],
    ['T4_POTION', { 1: 20 }],
  ]);
  const v = valueWith(e, prices);
  assert.equal(v.equipment, 1000);
  assert.equal(v.inventory, 1200);
  assert.equal(v.total, 2200);
  assert.equal(v.unpriced, 1);
  assert.deepEqual(v.inventoryItems.map((it) => it.type), ['T8_SWORD', 'T4_POTION']);
});
