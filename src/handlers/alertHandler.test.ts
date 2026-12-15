import { test } from 'node:test';
import assert from 'node:assert/strict';
import { alertDenied, buildAlert } from './alertHandler';
import { mentionChoices, nextMention, effectiveMention } from '../utils/panelBuilder';
import type { DraftPingSession, GuildConfig } from '../types/ping';

test('/alerta: el texto menciona solo a quien se eligió', () => {
  assert.deepEqual(buildAlert({ kind: 'everyone' }, 'gente de TG'), { content: '🚨 @everyone gente de TG', allowedMentions: { parse: ['everyone'] } });
  assert.deepEqual(buildAlert({ kind: 'here' }, '7.3 gankers'), { content: '🚨 @here 7.3 gankers', allowedMentions: { parse: ['everyone'] } });
  assert.deepEqual(buildAlert({ kind: 'role', id: '1', mentionable: true }, 'go'), { content: '🚨 <@&1> go', allowedMentions: { roles: ['1'] } });
});

test('/alerta: @everyone, @here y roles no mencionables exigen el permiso al Caller y al bot', () => {
  assert.equal(alertDenied({ kind: 'role', id: '1', mentionable: true }, false, false), null);
  assert.match(alertDenied({ kind: 'everyone' }, false, true)!, /necesitas el permiso/);
  assert.match(alertDenied({ kind: 'role', id: '1', mentionable: false }, false, true)!, /no es mencionable/);
  assert.match(alertDenied({ kind: 'here' }, true, false)!, /Me falta/);
  assert.equal(alertDenied({ kind: 'everyone' }, true, true), null);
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
