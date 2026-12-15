import { test } from 'node:test';
import assert from 'node:assert/strict';
import { alertDenied, buildAlert } from './alertHandler';
import { AlertSettingsError, alertSettings, hourlyWait, recordAlert, resetAlertQuota, serverWait, updateAlertSettings, usablePresets } from '../utils/guildAlerts';
import { ALERT_PRESET_PREFIX, buildFixedCallerPanel, mentionChoices, nextMention, effectiveMention } from '../utils/panelBuilder';
import type { DraftPingSession, GuildConfig } from '../types/ping';

test('/alerta: el texto menciona solo a quien se eligió', () => {
  assert.deepEqual(buildAlert({ kind: 'everyone' }, 'gente de TG'), { content: '🚨 @everyone gente de TG', allowedMentions: { parse: ['everyone'] } });
  assert.deepEqual(buildAlert({ kind: 'here' }, '7.3 gankers'), { content: '🚨 @here 7.3 gankers', allowedMentions: { parse: ['everyone'] } });
  assert.deepEqual(buildAlert({ kind: 'role', id: '1', mentionable: true }, 'go'), { content: '🚨 <@&1> go', allowedMentions: { roles: ['1'] } });
  assert.deepEqual(buildAlert({ kind: 'none' }, 'ojo'), { content: '🚨 ojo', allowedMentions: { parse: [] } });
});

test('/alerta: @everyone, @here y roles no mencionables exigen el permiso al Caller y al bot', () => {
  assert.equal(alertDenied({ kind: 'role', id: '1', mentionable: true }, false, false), null);
  assert.match(alertDenied({ kind: 'everyone' }, false, true)!, /necesitas el permiso/);
  assert.match(alertDenied({ kind: 'role', id: '1', mentionable: false }, false, true)!, /no es mencionable/);
  assert.match(alertDenied({ kind: 'here' }, true, false)!, /Me falta/);
  assert.equal(alertDenied({ kind: 'everyone' }, true, true), null);
  assert.equal(alertDenied({ kind: 'none' }, false, false), null);
});

test('botón 🔔 del asistente: recorre rol, @everyone, @here y sin aviso', () => {
  const config = { pingRoles: { gank: '9' }, defaultPingRoleId: undefined } as unknown as GuildConfig;
  assert.deepEqual(mentionChoices(config, 'gank', true), ['ROLE', 'EVERYONE', 'HERE', 'NONE']);
  assert.deepEqual(mentionChoices(config, 'gank', false), ['ROLE', 'NONE']);
  assert.deepEqual(mentionChoices(config, 'otro', true), ['EVERYONE', 'HERE', 'NONE']);
  assert.equal(nextMention('ROLE', ['ROLE', 'EVERYONE', 'HERE', 'NONE']), 'EVERYONE');
  assert.equal(nextMention('NONE', ['ROLE', 'EVERYONE', 'HERE', 'NONE']), 'ROLE');
  assert.equal(nextMention('EVERYONE', ['ROLE', 'NONE']), 'ROLE');
  const draft = { contentTypeId: 'otro', mentionType: 'ROLE' } as DraftPingSession;
  assert.equal(effectiveMention(draft, config), 'NONE');
});

test('ajustes de alertas: valores por defecto, recorte de números y rol obligatorio', () => {
  const config = {} as GuildConfig;
  assert.deepEqual(alertSettings(config), {
    enabled: true,
    mention: 'everyone',
    allowOverride: true,
    cooldownSeconds: 30,
    maxPerHour: 0,
    serverCooldownSeconds: 0,
    presets: [],
    presetButtons: true,
    allowCustom: true,
  });
  const s = updateAlertSettings(config, { cooldownSeconds: 99999, maxPerHour: 500, mention: 'role' });
  assert.equal(s.cooldownSeconds, 3600);
  assert.equal(s.maxPerHour, 60);
  assert.equal(s.mention, 'none', 'mencionar a un rol sin rol no menciona a nadie');
  assert.equal(updateAlertSettings(config, { mention: 'role', roleId: '5' }).mention, 'role');
});

test('máximo de alertas por hora en el servidor', () => {
  resetAlertQuota();
  const t0 = 1_000_000_000;
  assert.equal(hourlyWait('g', 2, t0), 0);
  recordAlert('g', t0);
  recordAlert('g', t0 + 1000);
  assert.equal(hourlyWait('g', 2, t0 + 2000), 3598, 'espera hasta que la primera cumpla una hora');
  assert.equal(hourlyWait('g', 0, t0 + 2000), 0, '0 = sin límite');
  assert.equal(hourlyWait('otro', 2, t0 + 2000), 0, 'cada servidor cuenta aparte');
  assert.equal(hourlyWait('g', 2, t0 + 3_600_001), 0);
});

test('alerta guardada: usa su propio emoji', () => {
  assert.deepEqual(buildAlert({ kind: 'none' }, 'castillo', '🏰'), { content: '🏰 castillo', allowedMentions: { parse: [] } });
});

test('espera entre alertas en todo el servidor', () => {
  resetAlertQuota();
  const t0 = 2_000_000_000;
  assert.equal(serverWait('g', 60, t0), 0);
  recordAlert('g', t0);
  assert.equal(serverWait('g', 60, t0 + 10_000), 50);
  assert.equal(serverWait('g', 0, t0 + 10_000), 0, '0 = sin espera');
  assert.equal(serverWait('otro', 60, t0 + 10_000), 0);
  assert.equal(serverWait('g', 60, t0 + 60_000), 0);
});

const preset = (label: string, extra: Record<string, unknown> = {}) => ({ label, message: `${label} msg`, mention: 'everyone' as const, ...extra });

test('alertas guardadas: límite del plan, ids únicos y rol obligatorio', () => {
  const config = {} as GuildConfig;
  const s = updateAlertSettings(config, {
    presets: [preset('Gank', { id: 'abcd1234', emoji: '⚔️' }), preset('', { id: 'abcd1234', mention: 'role' }), preset('Zvz', { id: 'MAL!' })],
  });
  assert.equal(s.presets.length, 3);
  assert.equal(s.presets[0].id, 'abcd1234');
  assert.equal(s.presets[0].emoji, '⚔️');
  assert.equal(new Set(s.presets.map((p) => p.id)).size, 3, 'ids repetidos o mal formados se rehacen');
  assert.equal(s.presets[1].label, ' msg'.trim(), 'sin nombre usa el mensaje');
  assert.equal(s.presets[1].mention, 'none', 'rol sin rol no menciona a nadie');
  assert.throws(() => updateAlertSettings(config, { presets: [1, 2, 3, 4].map((i) => preset(`a${i}`)) }), (e: unknown) => e instanceof AlertSettingsError && e.status === 403);

  // Premium vencido: conserva las que tenía (sin usarlas) pero no puede añadir más.
  const pro = { plan: 'premium', premiumUntil: Date.now() + 86_400_000 } as GuildConfig;
  updateAlertSettings(pro, { presets: [1, 2, 3, 4, 5].map((i) => preset(`a${i}`)) });
  assert.equal(usablePresets(pro).length, 5);
  pro.premiumUntil = Date.now() - 1000;
  assert.equal(usablePresets(pro).length, 3);
  assert.equal(updateAlertSettings(pro, { presets: pro.alerts!.presets.slice(0, 4) }).presets.length, 4);
  assert.throws(() => updateAlertSettings(pro, { presets: [1, 2, 3, 4, 5].map((i) => preset(`b${i}`)) }));
});

test('panel de Callers: botones de alertas guardadas en una segunda fila', () => {
  const config = { alerts: undefined, contentTypes: [] } as unknown as GuildConfig;
  updateAlertSettings(config, { presets: [preset('Gank'), preset('Zvz')] });
  const rows = buildFixedCallerPanel(config).components.map((r) => r.toJSON());
  const ids = rows.flatMap((r) => r.components.map((c) => ('custom_id' in c ? c.custom_id : '')));
  assert.equal(ids.filter((id) => id.startsWith(ALERT_PRESET_PREFIX)).length, 2);
  updateAlertSettings(config, { presetButtons: false });
  const off = buildFixedCallerPanel(config).components.map((r) => r.toJSON());
  assert.equal(off.flatMap((r) => r.components).filter((c) => 'custom_id' in c && c.custom_id.startsWith(ALERT_PRESET_PREFIX)).length, 0);
});
