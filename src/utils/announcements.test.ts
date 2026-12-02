/** Tests de las novedades: qué se publica en cada arranque y formato de la lista. */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { pendingNovedades, validateNovedades } from './announcements';
import { NOVEDADES } from '../data/novedades';

const n = (id: string) => ({ id, title: id, body: 'texto' });

test('primer arranque: sin fechas recientes, solo la última', () => {
  const r = pendingNovedades([n('a-1'), n('b-2'), n('c-3')], null);
  assert.deepEqual(r.post.map((x) => x.id), ['c-3']);
  assert.deepEqual(r.skip.map((x) => x.id), ['a-1', 'b-2']);
});

test('primer arranque: las de los últimos 14 días', () => {
  const now = Date.parse('2026-12-02T12:00:00Z');
  const all = [n('2026-10-01-viejo'), n('2026-11-25-killboard'), n('2026-12-02-rutas')];
  const r = pendingNovedades(all, null, 3, now);
  assert.deepEqual(r.post.map((x) => x.id), ['2026-11-25-killboard', '2026-12-02-rutas']);
  assert.deepEqual(r.skip.map((x) => x.id), ['2026-10-01-viejo']);
});

test('arranques siguientes: las no publicadas, en orden y con tope', () => {
  const all = [n('a-1'), n('b-2'), n('c-3'), n('d-4'), n('e-5')];
  assert.deepEqual(pendingNovedades(all, ['a-1']).post.map((x) => x.id), ['b-2', 'c-3', 'd-4']);
  assert.deepEqual(pendingNovedades(all, ['a-1', 'b-2', 'c-3', 'd-4', 'e-5']).post, []);
});

test('formato de la lista', () => {
  assert.deepEqual(validateNovedades([n('ok-1'), n('ok-1'), { id: 'Mal Id', title: '', body: 'x'.repeat(4001) }]).length, 4);
});

// Protege data/novedades.ts: un error en una entrada nueva rompe la CI en vez de fallar al desplegar.
test('las novedades del repo son válidas', () => {
  assert.deepEqual(validateNovedades(NOVEDADES), []);
});
