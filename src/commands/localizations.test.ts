import { test } from 'node:test';
import assert from 'node:assert/strict';
import { publicCommands } from './definitions';
import { COMMAND_TEXTS, missingTexts } from './localizations';

test('todas las descripciones de los comandos públicos tienen traducción', () => {
  assert.deepEqual(missingTexts(publicCommands), []);
});

test('las traducciones caben en el límite de Discord (100 caracteres)', () => {
  for (const [es, [en, pt]] of Object.entries(COMMAND_TEXTS)) {
    assert.ok(en.length <= 100, `en: ${en}`);
    assert.ok(pt.length <= 100, `pt: ${pt}`);
    assert.ok(en.trim() && pt.trim(), es);
  }
});

test('los comandos salen con las descripciones en inglés y portugués', () => {
  const ping = publicCommands.find((c) => c.name === 'ping')!;
  assert.equal(ping.description_localizations?.['en-US'], COMMAND_TEXTS[ping.description][0]);
  assert.equal(ping.description_localizations?.['pt-BR'], COMMAND_TEXTS[ping.description][1]);
});
