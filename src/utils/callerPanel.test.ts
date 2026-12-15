import { test } from 'node:test';
import assert from 'node:assert/strict';
import type { GuildConfig } from '../types/ping';
import {
  callerPanelSettings,
  CallerPanelError,
  DEFAULT_CALLER_PANEL,
  effectiveCallerPanel,
  MAX_TRACKED_PANELS,
  trackCallerPanel,
  untrackCallerPanel,
  updateCallerPanel,
} from './callerPanel';
import { buildFixedCallerPanel } from './panelBuilder';

const cfg = (plan: 'free' | 'premium' = 'free'): GuildConfig =>
  ({
    guildId: '1',
    guildName: 'Gremio',
    guildTag: '[G]',
    motto: '',
    plan,
    colors: { embedHex: 0xd4af37 },
    pingRoles: { gank: '9' },
    contentTypes: [{ id: 'gank', name: 'Gankeo', emoji: '🗡️', roles: [] }],
  }) as unknown as GuildConfig;

test('panel de Callers: valores por defecto y textos vacíos vuelven al de por defecto', () => {
  const c = cfg();
  assert.deepEqual(callerPanelSettings(c), DEFAULT_CALLER_PANEL);
  const s = updateCallerPanel(c, { title: 'Mesa KOS', description: '   ', createLabel: 'Tirar ping', showContents: false });
  assert.equal(s.title, 'Mesa KOS');
  assert.equal(s.description, DEFAULT_CALLER_PANEL.description);
  assert.equal(s.createLabel, 'Tirar ping');
  assert.equal(s.showContents, false);
});

test('panel de Callers: color, imagen y emojis solo con Premium', () => {
  const free = cfg('free');
  assert.throws(() => updateCallerPanel(free, { color: '#FF0000' }), (e) => e instanceof CallerPanelError && e.status === 403);
  // Mandar el mismo valor (o nada) no cuenta como cambio: el panel gratis guarda sus textos sin error.
  assert.doesNotThrow(() => updateCallerPanel(free, { color: null, imageUrl: null, title: 'Hola' }));

  const pro = cfg('premium');
  updateCallerPanel(pro, { color: '#FF0000', imageUrl: 'https://x.test/a.png', createEmoji: '🔥' });
  assert.equal(effectiveCallerPanel(pro).color, '#FF0000');

  // Si vence el Premium se guardan, pero no se aplican.
  pro.plan = 'free';
  assert.equal(callerPanelSettings(pro).color, '#FF0000');
  assert.equal(effectiveCallerPanel(pro).color, undefined);
  assert.equal(effectiveCallerPanel(pro).createEmoji, undefined);
});

test('panel de Callers: recuerda los publicados, sin duplicados y con tope', () => {
  const c = cfg();
  for (let i = 0; i < MAX_TRACKED_PANELS + 3; i++) trackCallerPanel(c, 'ch', `m${i}`);
  trackCallerPanel(c, 'ch', 'm12');
  const posted = callerPanelSettings(c).posted!;
  assert.equal(posted.length, MAX_TRACKED_PANELS);
  assert.equal(posted[0].messageId, 'm12', 'el último publicado va primero');
  assert.equal(new Set(posted.map((p) => p.messageId)).size, posted.length);
  assert.equal(untrackCallerPanel(c, 'm12'), true);
  assert.equal(untrackCallerPanel(c, 'nada'), false);
});

test('panel de Callers: el mensaje usa los textos, botones y extras del plan', () => {
  const c = cfg('free');
  updateCallerPanel(c, { title: 'Mesa KOS', createLabel: 'Tirar ping', showAlertButton: false, showContents: false });
  let msg = buildFixedCallerPanel(c);
  let embed = msg.embeds[0].toJSON();
  let buttons = (msg.components[0].toJSON() as { components: Array<{ label?: string; custom_id?: string; emoji?: { name?: string } }> }).components;
  assert.equal(embed.title, 'Mesa KOS');
  assert.equal(embed.fields?.length ?? 0, 0, 'sin lista de contenidos');
  assert.equal(buttons[0].label, 'Tirar ping');
  assert.ok(!buttons.some((b) => b.custom_id === 'alr_open'), 'sin botón de alerta');
  assert.ok(embed.footer, 'en gratis lleva el pie del bot');

  const pro = cfg('premium');
  updateCallerPanel(pro, { color: '#FF0000', imageUrl: 'https://x.test/a.png', alertEmoji: '📣' });
  msg = buildFixedCallerPanel(pro);
  embed = msg.embeds[0].toJSON();
  buttons = (msg.components[0].toJSON() as typeof buttons extends never ? never : { components: typeof buttons }).components;
  assert.equal(embed.color, 0xff0000);
  assert.equal(embed.image?.url, 'https://x.test/a.png');
  assert.equal(embed.footer, undefined, 'Premium quita el pie');
  assert.equal(buttons.find((b) => b.custom_id === 'alr_open')?.emoji?.name, '📣');
  assert.match(embed.fields![0].value, /Gankeo · <@&9>/);
});
