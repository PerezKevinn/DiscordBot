/** Tests de la comunidad: enlace al soporte y mensaje de bienvenida. */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import type { ButtonInteraction } from 'discord.js';
import { handleTrialButton, supportInviteUrl, welcomeButtons, welcomeEmbed } from './community';

test('invitación al soporte: por defecto y solo enlaces de Discord', () => {
  const saved = process.env.SUPPORT_INVITE_URL;
  delete process.env.SUPPORT_INVITE_URL;
  assert.equal(supportInviteUrl(), 'https://discord.gg/PwePmR8gak');
  process.env.SUPPORT_INVITE_URL = 'https://discord.gg/otro';
  assert.equal(supportInviteUrl(), 'https://discord.gg/otro');
  process.env.SUPPORT_INVITE_URL = 'https://evil.example/x';
  assert.equal(supportInviteUrl(), 'https://discord.gg/PwePmR8gak');
  if (saved === undefined) delete process.env.SUPPORT_INVITE_URL;
  else process.env.SUPPORT_INVITE_URL = saved;
});

test('botón de la prueba por privado: remite a /plan con el nombre del plan', async () => {
  let text = '';
  await handleTrialButton({ inGuild: () => false, reply: async (m: { content: string }) => void (text = m.content) } as unknown as ButtonInteraction);
  assert.equal(text, 'Pulsa el botón desde tu servidor: escribe `/plan` allí y usa **Probar Maestro 7 días**.');
});

test('bienvenida: pasos, soporte, novedades y prueba', () => {
  const text = welcomeEmbed('https://panel.example').toJSON().description ?? '';
  assert.match(text, /\/panel/);
  assert.match(text, /#novedades/);
  assert.match(text, /Prueba 🛡️ Maestro 7 días/);
  const labels = welcomeButtons('https://panel.example')[0].components.map((b) => (b.toJSON() as { label?: string }).label);
  assert.deepEqual(labels, ['Abrir el panel', 'Servidor de soporte', 'Probar Maestro 7 días']);
  assert.equal(welcomeButtons(null)[0].components.length, 2, 'sin panel, solo soporte y prueba');
});
