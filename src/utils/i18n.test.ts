import { test } from 'node:test';
import assert from 'node:assert/strict';
import { langFromLocale, langOf, t } from './i18n';
import { buildPingMessagePayload } from './pingBuilder';
import { buildWizardStepMessage } from './panelBuilder';
import { welcomeEmbed } from './community';
import type { ActivePing, ContentTypeConfig, GuildConfig } from '../types/ping';

test('idioma del servidor: español por defecto', () => {
  assert.equal(langOf(undefined), 'es');
  assert.equal(langOf({}), 'es');
  assert.equal(langOf({ language: 'pt' }), 'pt');
  assert.equal(t('pt', 'Hola', 'Olá'), 'Olá');
  assert.equal(t('es', 'Hola', 'Olá'), 'Hola');
});

test('locale de Discord', () => {
  assert.equal(langFromLocale('pt-BR'), 'pt');
  assert.equal(langFromLocale('es-ES'), 'es');
  assert.equal(langFromLocale('en-US'), undefined);
  assert.equal(langFromLocale(null), undefined);
});

const content = {
  id: 'x', name: 'Gank', emoji: '🛕', subtitle: 'ROAMING', accentColor: '#D4AF37', defaultZone: 'Lymhurst', defaultGearTier: 'T7', defaultMount: '+130',
  roles: [{ id: 'a', label: 'DPS', emoji: '🗡️', maxSlots: 2 }],
} as ContentTypeConfig;

function makeConfig(language?: 'es' | 'pt'): GuildConfig {
  return {
    guildId: '1', guildName: 'KOS', guildTag: '', motto: '', plan: 'free', pingRoles: {}, contentTypes: [content], language,
    colors: { primaryBlack: '#0A0A0D', secondaryBlack: '#14141A', goldPrimary: '#D4AF37', goldLight: '#FFE57F', goldDark: '#8A6D1B', embedHex: 0xd4af37 },
  } as unknown as GuildConfig;
}

const ping = {
  id: 'T', title: 'Gank', contentName: 'Gank', status: 'OPEN', roles: content.roles, callerId: '9', callerName: 'X',
  roster: { a: [] }, bench: [{ userId: '2', username: 'u', displayName: 'U', joinedAt: 0 }], absent: [],
  startTimeUnix: Math.floor(Date.now() / 1000) + 3600, timeLabel: '21:00 UTC', departureLocation: 'Lymhurst', gearTier: 'T7', mountRequired: '+130', notes: '', createdAt: Date.now(),
} as unknown as ActivePing;

test('el mensaje del ping sale en portugués', async () => {
  const pt = await buildPingMessagePayload(ping, content, makeConfig('pt'));
  const embed = pt.embeds[0].toJSON();
  assert.match(embed.description ?? '', /Saída/);
  assert.match(embed.description ?? '', /Montaria/);
  assert.ok(embed.fields?.some((f) => f.name.includes('Reserva')));
  assert.match(embed.fields?.[0].value ?? '', /2 livres/);
  const json = JSON.stringify(pt.components.map((c) => c.toJSON()));
  assert.match(json, /Escolha sua função/);
  assert.match(json, /"Sair"/);

  const es = await buildPingMessagePayload(ping, content, makeConfig());
  assert.match(es.embeds[0].toJSON().description ?? '', /Salida/);
  assert.match(JSON.stringify(es.components.map((c) => c.toJSON())), /Bajarme/);
});

test('el asistente y la bienvenida salen en portugués', () => {
  const draft = { contentTypeId: 'x', mentionType: 'NONE', utcHour: 20, utcMinute: 0 } as never;
  const wiz = buildWizardStepMessage(draft, makeConfig('pt'));
  assert.match(JSON.stringify(wiz.components.map((c) => c.toJSON())), /Qual conteúdo vai sair/);
  assert.match(wiz.embeds[0].toJSON().description ?? '', /Só você vê isto/);
  assert.match(welcomeEmbed(null, 'pt').toJSON().title ?? '', /Valeu/);
});
