import { test } from 'node:test';
import assert from 'node:assert/strict';
import { alertDenied, buildAlert } from './alertHandler';
import { alertSettings, hourlyWait, recordAlert, resetAlertQuota, updateAlertSettings } from '../utils/guildAlerts';
import { mentionChoices, nextMention, effectiveMention } from '../utils/panelBuilder';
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
  assert.deepEqual(alertSettings(config), { enabled: true, mention: 'everyone', allowOverride: true, cooldownSeconds: 30, maxPerHour: 0 });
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
