/** Tests de las novedades: qué se publica en cada arranque y formato de la lista. */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { pendingNovedades, validateNovedades } from './announcements';
import { NOVEDADES } from '../data/novedades';

const n = (id: string) => ({ id, title: id, body: 'texto' });

test('primer arranque: solo la última; las anteriores se dan por publicadas', () => {
  const r = pendingNovedades([n('a-1'), n('b-2'), n('c-3')], null);
  assert.deepEqual(r.post.map((x) => x.id), ['c-3']);
  assert.deepEqual(r.skip.map((x) => x.id), ['a-1', 'b-2']);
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
