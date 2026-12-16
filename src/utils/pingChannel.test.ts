/** Tests del canal donde se publica cada contenido y de su respaldo. */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { ChannelType, PermissionFlagsBits } from 'discord.js';
import type { GuildBasedChannel, GuildMember } from 'discord.js';
import { configuredPingChannel, isPingChannel, missingPingPermissions, pingChannelCandidates } from './pingChannel';
import type { ContentTypeConfig } from '../types/ping';

const content = (id: string, channelId?: string) => ({ id, ...(channelId ? { channelId } : {}) }) as ContentTypeConfig;

test('orden de respaldo: canal del contenido, el de por defecto y el del comando, sin repetir', () => {
  const config = { contentTypes: [content('zvz', 'C1'), content('gank')], pingTargetChannelId: 'D1' };
  assert.deepEqual(pingChannelCandidates(config, 'zvz', 'H1'), [
    { channelId: 'C1', source: 'content' },
    { channelId: 'D1', source: 'default' },
    { channelId: 'H1', source: 'here' },
  ]);
  assert.deepEqual(pingChannelCandidates(config, 'gank', 'D1'), [{ channelId: 'D1', source: 'default' }], 'el canal del comando es el de por defecto');
  assert.deepEqual(pingChannelCandidates({ contentTypes: [content('gank')] }, 'gank', 'H1'), [{ channelId: 'H1', source: 'here' }]);
});

test('canal configurado: el del contenido, si no el de por defecto, si no ninguno', () => {
  assert.deepEqual(configuredPingChannel({ contentTypes: [content('zvz', 'C1')], pingTargetChannelId: 'D1' }, 'zvz'), { channelId: 'C1', source: 'content' });
  assert.deepEqual(configuredPingChannel({ contentTypes: [content('zvz')], pingTargetChannelId: 'D1' }, 'zvz'), { channelId: 'D1', source: 'default' });
  assert.equal(configuredPingChannel({ contentTypes: [content('zvz')] }, 'zvz'), null);
  assert.deepEqual(configuredPingChannel({ contentTypes: [], pingTargetChannelId: 'D1' }, 'borrado'), { channelId: 'D1', source: 'default' });
});

test('solo canales de texto o anuncios, y los permisos que faltan al bot', () => {
  const ch = (type: ChannelType, denied: bigint[] = []) =>
    ({ type, permissionsFor: () => ({ has: (p: bigint) => !denied.includes(p) }) }) as unknown as GuildBasedChannel;
  assert.equal(isPingChannel(ch(ChannelType.GuildText)), true);
  assert.equal(isPingChannel(ch(ChannelType.GuildAnnouncement)), true);
  assert.equal(isPingChannel(ch(ChannelType.GuildVoice)), false);
  assert.equal(isPingChannel(null), false);
  const me = {} as GuildMember;
  assert.deepEqual(missingPingPermissions(ch(ChannelType.GuildText), me), []);
  assert.deepEqual(missingPingPermissions(ch(ChannelType.GuildText, [PermissionFlagsBits.EmbedLinks, PermissionFlagsBits.AttachFiles]), me), [
    'Insertar enlaces',
    'Adjuntar archivos',
  ]);
  assert.equal(missingPingPermissions(ch(ChannelType.GuildText), null).length, 4, 'sin el bot en el servidor faltan todos');
});

test('asistente de /ping: ya no pide canal y muestra el del contenido o el de por defecto', async () => {
  const { buildWizardStepMessage } = await import('./panelBuilder');
  const { cloneDefaultContentTypes } = await import('../data/defaultTemplates');
  const contentTypes = cloneDefaultContentTypes();
  contentTypes[0].channelId = '840000000000000001';
  const config = { guildId: '1', contentTypes, pingRoles: {}, pingTargetChannelId: '840000000000000009', colors: { embedHex: 0 } } as never;
  const draft = { guildId: '1', callerId: '2', callerName: 'X', contentTypeId: contentTypes[0].id, mentionType: 'NONE', createThread: true, createVoice: true } as never;
  const field = (msg: ReturnType<typeof buildWizardStepMessage>) => msg.embeds[0].toJSON().fields?.find((f) => f.name === '📺 Canal')?.value;

  const msg = buildWizardStepMessage(draft, config);
  const ids = msg.components.flatMap((r) => r.toJSON().components.map((c) => ('custom_id' in c ? c.custom_id : null)));
  assert.equal(ids.includes('wizard_select_channel'), false);
  assert.ok(ids.includes('wizard_select_content') && ids.includes('wizard_select_hour') && ids.includes('wizard_btn_launch_ping'));
  assert.equal(field(msg), '<#840000000000000001>');

  const other = { ...(draft as object), contentTypeId: contentTypes[1].id } as never;
  assert.match(field(buildWizardStepMessage(other, config)) ?? '', /^<#840000000000000009>\n-# Por defecto$/);
});

test('vista previa del asistente: salta canales borrados, dice cuál y avisa de permisos', async () => {
  const { previewPingChannel } = await import('./pingChannel');
  const { buildWizardStepMessage } = await import('./panelBuilder');
  const { cloneDefaultContentTypes } = await import('../data/defaultTemplates');
  const text = (denied: bigint[] = []) => ({ type: ChannelType.GuildText, permissionsFor: () => ({ has: (p: bigint) => !denied.includes(p) }) });
  const guild = (channels: Record<string, unknown>) => ({ channels: { cache: new Map(Object.entries(channels)) }, members: { me: {} } }) as never;
  const config = { contentTypes: [content('zvz', 'BORRADO')], pingTargetChannelId: 'D1' };

  assert.deepEqual(previewPingChannel(config, 'zvz', guild({ D1: text() })), { channelId: 'D1', source: 'default', skipped: 'content', missing: [] });
  assert.deepEqual(previewPingChannel(config, 'zvz', guild({})), { source: 'here', skipped: 'content', missing: [] });
  assert.deepEqual(previewPingChannel(config, 'zvz', guild({ BORRADO: text([PermissionFlagsBits.AttachFiles]) })), {
    channelId: 'BORRADO',
    source: 'content',
    skipped: undefined,
    missing: ['Adjuntar archivos'],
  });
  assert.deepEqual(previewPingChannel(config, 'zvz'), { channelId: 'BORRADO', source: 'content', missing: [] }, 'sin servidor: lo configurado');

  const contentTypes = cloneDefaultContentTypes();
  contentTypes[0].channelId = '840000000000000001';
  const cfg = { guildId: '1', contentTypes, pingRoles: {}, pingTargetChannelId: '840000000000000009', colors: { embedHex: 0 } } as never;
  const draft = { guildId: '1', callerId: '2', callerName: 'X', contentTypeId: contentTypes[0].id, mentionType: 'NONE', createThread: true, createVoice: true } as never;
  const field = buildWizardStepMessage(draft, cfg, guild({ '840000000000000009': text() })).embeds[0].toJSON().fields?.find((f) => f.name === '📺 Canal')?.value;
  assert.equal(field, '<#840000000000000009>\n-# Por defecto\n⚠️ El canal de este contenido ya no existe');
});
