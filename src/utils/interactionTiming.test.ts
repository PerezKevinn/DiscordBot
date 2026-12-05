import { test } from 'node:test';
import assert from 'node:assert/strict';
import { describeExpired, isExpiredInteractionError } from './interactionTiming';

test('isExpiredInteractionError: solo el código 10062', () => {
  assert.equal(isExpiredInteractionError({ code: 10062 }), true);
  assert.equal(isExpiredInteractionError({ code: 40060 }), false);
  assert.equal(isExpiredInteractionError(new Error('x')), false);
  assert.equal(isExpiredInteractionError(null), false);
});

test('describeExpired: distingue la causa probable', () => {
  assert.match(describeExpired('/ping', 3500, 3600, 20), /llegó al bot cuando el plazo ya había pasado/);
  assert.match(describeExpired('/ping', 100, 3200, 2500), /proceso estuvo bloqueado/);
  assert.match(describeExpired('/ping', 100, 400, 20), /otra instancia del bot/);
  assert.match(describeExpired('/ping', 100, 3200, 20), /la respuesta tardó demasiado/);
});
