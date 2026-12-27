/** Tests de las plantillas con las que arranca un servidor según su plan. */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { DEFAULT_CONTENT_TYPES, STARTER_PRIORITY, starterContentTypes } from './defaultTemplates';
import { PLAN_LIMITS } from '../utils/plans';
import { requiredEquivalent } from '../utils/regear';

test('plantillas iniciales: caben en el plan gratis y empiezan por las más usadas', () => {
  const free = starterContentTypes(PLAN_LIMITS.free.maxContentTypes);
  assert.equal(free.length, Math.min(PLAN_LIMITS.free.maxContentTypes, DEFAULT_CONTENT_TYPES.length));
  for (const id of ['zvz', 'gankeo', 'grupal']) assert.ok(free.some((c) => c.id === id), `falta ${id}`);
  // Mismo orden que la lista por defecto.
  const order = DEFAULT_CONTENT_TYPES.map((c) => c.id);
  assert.deepEqual(free.map((c) => c.id), order.filter((id) => free.some((c) => c.id === id)));
});

test('plantillas iniciales: con un plan grande salen todas, y cada copia es independiente', () => {
  assert.equal(starterContentTypes(PLAN_LIMITS.master.maxContentTypes).length, DEFAULT_CONTENT_TYPES.length);
  const a = starterContentTypes(25);
  a[0].name = 'cambiado';
  assert.notEqual(starterContentTypes(25)[0].name, 'cambiado');
  assert.ok(starterContentTypes(0).length === 1, 'siempre queda al menos una');
});

test('la prioridad nombra todas las plantillas por defecto', () => {
  assert.deepEqual([...STARTER_PRIORITY].sort(), DEFAULT_CONTENT_TYPES.map((c) => c.id).sort());
});

test('Maestro cubre los 16 tipos de contenido de Albion; Anciano deja margen para variantes', () => {
  assert.equal(DEFAULT_CONTENT_TYPES.length, 16);
  assert.equal(PLAN_LIMITS.master.maxContentTypes, DEFAULT_CONTENT_TYPES.length);
  assert.ok(PLAN_LIMITS.elder.maxContentTypes > DEFAULT_CONTENT_TYPES.length);
  assert.equal(new Set(DEFAULT_CONTENT_TYPES.map((c) => c.id)).size, DEFAULT_CONTENT_TYPES.length, 'ids únicos');
});

test('las plantillas usan el léxico de la comunidad, no los nombres oficiales, y el regear entiende su tier', () => {
  const official = /tanque\b|sanador|soporte|atrape|maza íncubo|infortunio|hielos perpetuos|invocador oscuro|tierras lejanas|escondite|sobrecarga/i;
  for (const c of DEFAULT_CONTENT_TYPES) {
    const texts = [c.name, c.subtitle, c.defaultGearTier, c.defaultMount, c.defaultZone, ...c.roles.flatMap((r) => [r.label, r.description ?? ''])];
    for (const text of texts) assert.doesNotMatch(text, official, `${c.id}: ${text}`);
    if (/T\d/.test(c.defaultGearTier)) assert.ok(requiredEquivalent(c.defaultGearTier), c.id);
  }
});
