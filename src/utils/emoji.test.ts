/** Tests de los emojis que Discord acepta en menús y botones. */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { sanitizeEmoji } from './emoji';

test('sanitizeEmoji: deja pasar Unicode y emojis propios, cambia lo demás por el de respaldo', () => {
  assert.equal(sanitizeEmoji('🛡️'), '🛡️');
  assert.equal(sanitizeEmoji(' <:maza:123456789012345678> '), '<:maza:123456789012345678>');
  assert.equal(sanitizeEmoji('<a:fuego:123456789012345678>'), '<a:fuego:123456789012345678>');
  assert.equal(sanitizeEmoji('abc'), '⚔️');
  assert.equal(sanitizeEmoji(':shield:'), '⚔️');
  assert.equal(sanitizeEmoji(''), '⚔️');
  assert.equal(sanitizeEmoji('xx', '🏹'), '🏹');
});
