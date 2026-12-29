import { test } from 'node:test';
import assert from 'node:assert/strict';
import { ChannelType, PermissionFlagsBits } from 'discord.js';
import { alertDenied, buildAlert, fallbackHereText, handleAlertCommand, pickAlertChannel, postedElsewhereText } from './alertHandler';
import {
  AlertSettingsError,
  alertChannelChain,
  alertChannelIssues,
  alertChannelProblem,
  alertChannelProblemText,
  alertSettings,
  hourlyWait,
  mentionNeedsEveryone,
  recordAlert,
  resetAlertQuota,
  serverWait,
  updateAlertSettings,
  usablePresets,
  type AlertGuildLike,
} from '../utils/guildAlerts';
import { buildMention } from './ping/launch';
import { ALERT_PRESET_PREFIX, buildFixedCallerPanel, defaultMentionFor, mentionChoices, nextMention, effectiveMention } from '../utils/panelBuilder';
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

test('aviso @everyone o @here elegido en el panel: empieza así y cualquier Caller lo puede usar', () => {
  const config = { callerRoleId: '7', pingRoles: { gank: '9' }, pingMentions: { zvz: 'everyone', grupal: 'here' }, defaultPingRoleId: '5' } as unknown as GuildConfig;
  assert.equal(defaultMentionFor(config, 'zvz'), 'EVERYONE');
  assert.equal(defaultMentionFor(config, 'grupal'), 'HERE');
  assert.equal(defaultMentionFor(config, 'gank'), 'ROLE');
  assert.equal(defaultMentionFor({ pingRoles: {} } as unknown as GuildConfig, 'x'), 'NONE');
  // Sin el permiso en Discord, el Caller tiene el aviso que eligió el admin, pero no el otro.
  assert.deepEqual(mentionChoices(config, 'zvz', false), ['ROLE', 'EVERYONE', 'NONE']);
  assert.deepEqual(mentionChoices(config, 'grupal', false), ['ROLE', 'HERE', 'NONE']);
  assert.deepEqual(mentionChoices(config, 'zvz', true), ['ROLE', 'EVERYONE', 'HERE', 'NONE']);
});

test('sin rol de Caller, el @everyone fijado en el panel exige el permiso de Discord', () => {
  const config = { pingRoles: {}, pingMentions: { zvz: 'everyone' }, contentTypes: [] } as unknown as GuildConfig;
  const draft = { contentTypeId: 'zvz', mentionType: 'EVERYONE' } as DraftPingSession;
  assert.deepEqual(mentionChoices(config, 'zvz', false), ['NONE']);
  assert.deepEqual(buildMention(draft, config, 'ZvZ', false).allowedMentions, { parse: [] });
  assert.doesNotMatch(buildMention(draft, config, 'ZvZ', false).content, /@everyone/);
  assert.deepEqual(buildMention(draft, config, 'ZvZ', true).allowedMentions, { parse: ['everyone'] });
  // Con rol de Caller, quien lanza ya es de confianza.
  assert.deepEqual(buildMention(draft, { ...config, callerRoleId: '7' }, 'ZvZ', false).allowedMentions, { parse: ['everyone'] });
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
  // Adepto: 5 alertas guardadas.
  const config = { plan: 'premium', premiumTier: 'adept' } as GuildConfig;
  const s = updateAlertSettings(config, {
    presets: [preset('Gank', { id: 'abcd1234', emoji: '⚔️' }), preset('', { id: 'abcd1234', mention: 'role' }), preset('Zvz', { id: 'MAL!' })],
  });
  assert.equal(s.presets.length, 3);
  assert.equal(s.presets[0].id, 'abcd1234');
  assert.equal(s.presets[0].emoji, '⚔️');
  assert.equal(new Set(s.presets.map((p) => p.id)).size, 3, 'ids repetidos o mal formados se rehacen');
  assert.equal(s.presets[1].label, ' msg'.trim(), 'sin nombre usa el mensaje');
  assert.equal(s.presets[1].mention, 'none', 'rol sin rol no menciona a nadie');
  assert.throws(() => updateAlertSettings(config, { presets: [1, 2, 3, 4, 5, 6].map((i) => preset(`a${i}`)) }), (e: unknown) => e instanceof AlertSettingsError && e.status === 403);
  // Gratis: 2.
  assert.throws(() => updateAlertSettings({} as GuildConfig, { presets: [1, 2, 3].map((i) => preset(`a${i}`)) }), (e: unknown) => e instanceof AlertSettingsError && e.status === 403);

  // Premium vencido: conserva las que tenía (sin usarlas) pero no puede añadir más.
  const pro = { plan: 'premium', premiumUntil: Date.now() + 86_400_000 } as GuildConfig;
  updateAlertSettings(pro, { presets: [1, 2, 3, 4, 5].map((i) => preset(`a${i}`)) });
  assert.equal(usablePresets(pro).length, 5);
  pro.premiumUntil = Date.now() - 1000;
  assert.equal(usablePresets(pro).length, 2);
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

// ---------- Canal de publicación ----------

const GENERAL = '840000000000000010';
const TYPE_CH = '840000000000000011';
const HERE = '840000000000000012';
const paidUntil = () => ({ plan: 'premium' as const, premiumTier: 'adept' as const, premiumUntil: Date.now() + 86_400_000 });

test('canal de alertas: tipo → general → donde se lanza', () => {
  const preset = { id: 'gank01', label: 'Gank', message: 'gank', mention: 'everyone' as const, channelId: TYPE_CH };
  const other = { id: 'def001', label: 'Def', message: 'def', mention: 'none' as const };
  const paid = { guildId: 'g', ...paidUntil(), alerts: { ...alertSettings({} as GuildConfig), channelId: GENERAL, presets: [preset, other] } } as GuildConfig;
  assert.deepEqual(alertChannelChain(paid, preset), [TYPE_CH, GENERAL], 'el canal del tipo manda sobre el general');
  assert.deepEqual(alertChannelChain(paid, other), [GENERAL], 'sin canal propio, el general');
  assert.deepEqual(alertChannelChain(paid), [GENERAL], 'los mensajes propios van al general');

  const free = { ...paid, plan: 'free' } as GuildConfig;
  assert.deepEqual(alertChannelChain(free, preset), [GENERAL], 'en gratis el canal por tipo no se usa');

  const none = { guildId: 'g', plan: 'free', alerts: { ...alertSettings({} as GuildConfig), presets: [other] } } as GuildConfig;
  assert.deepEqual(alertChannelChain(none, other), [], 'sin canales: donde se lanza, como siempre');

  // Elección real: el primero que sirve; si es el mismo canal o no hay ninguno, el de la interacción.
  assert.deepEqual(pickAlertChannel([TYPE_CH, GENERAL], HERE, () => true), { channelId: TYPE_CH, skipped: [] });
  assert.deepEqual(pickAlertChannel([TYPE_CH, GENERAL], HERE, (id) => id === GENERAL), { channelId: GENERAL, skipped: [TYPE_CH] });
  assert.deepEqual(pickAlertChannel([TYPE_CH, GENERAL], HERE, () => false), { channelId: null, skipped: [TYPE_CH, GENERAL] });
  assert.deepEqual(pickAlertChannel([HERE, GENERAL], HERE, () => true), { channelId: null, skipped: [] });
  assert.deepEqual(pickAlertChannel([], HERE, () => true), { channelId: null, skipped: [] });
});

test('canal de alertas: respuesta privada con el enlace y aviso si se saltó un canal', () => {
  const url = 'https://discord.com/channels/1/2/3';
  assert.equal(postedElsewhereText(GENERAL, url), `✅ Alerta publicada en <#${GENERAL}>: ${url}`);
  assert.match(postedElsewhereText(GENERAL, url, [TYPE_CH]), new RegExp(`No pude publicar en <#${TYPE_CH}>`));
  assert.match(fallbackHereText([GENERAL]), /salió aquí/);
  assert.match(alertDenied({ kind: 'everyone' }, true, false, GENERAL)!, new RegExp(`en <#${GENERAL}>`));
});

test('canal de alertas: migración de la configuración guardada antes de los canales', () => {
  // Servidor guardado antes: sin channelId en ningún sitio. Sigue publicando donde se lanza.
  const legacy = {
    guildId: 'g',
    plan: 'free',
    alerts: { enabled: true, mention: 'here', allowOverride: true, cooldownSeconds: 30, maxPerHour: 0, presets: [{ id: 'abc123', label: 'TG', message: 'gente de TG', mention: 'everyone' }] },
  } as unknown as GuildConfig;
  const s = alertSettings(legacy);
  assert.equal(s.channelId, undefined);
  assert.equal(s.serverCooldownSeconds, 0, 'los campos nuevos toman su valor por defecto');
  assert.deepEqual(alertChannelChain(legacy, s.presets[0]), []);
  // Un valor dañado se descarta en vez de romper la alerta.
  const broken = { guildId: 'g', ...paidUntil(), alerts: { ...s, channelId: 'canal', presets: [{ ...s.presets[0], channelId: 42 }] } } as unknown as GuildConfig;
  assert.equal(alertSettings(broken).channelId, undefined);
  assert.equal(alertSettings(broken).presets[0].channelId, undefined);
  assert.deepEqual(alertChannelChain(broken, alertSettings(broken).presets[0]), []);
  // Guardar sin channelId (panel antiguo) conserva el canal; null lo quita.
  const cfg = { guildId: 'g', ...paidUntil() } as GuildConfig;
  updateAlertSettings(cfg, { channelId: GENERAL, presets: [{ id: 'abc123', label: 'TG', message: 'tg', mention: 'none', channelId: TYPE_CH }] });
  updateAlertSettings(cfg, { presets: [{ id: 'abc123', label: 'TG', message: 'tg', mention: 'none' }] });
  assert.equal(alertSettings(cfg).presets[0].channelId, TYPE_CH);
  assert.equal(alertSettings(cfg).channelId, GENERAL);
  updateAlertSettings(cfg, { channelId: null, presets: [{ id: 'abc123', label: 'TG', message: 'tg', mention: 'none', channelId: null }] });
  assert.equal(alertSettings(cfg).channelId, undefined);
  assert.equal(alertSettings(cfg).presets[0].channelId, undefined);
});

test('canal de alertas: el canal por tipo es de pago', () => {
  const cfg = { guildId: 'g', plan: 'free' } as GuildConfig;
  assert.throws(
    () => updateAlertSettings(cfg, { presets: [{ label: 'TG', message: 'tg', mention: 'none', channelId: TYPE_CH }] }),
    (e: unknown) => e instanceof AlertSettingsError && e.status === 403
  );
  // El canal general es gratis.
  assert.equal(updateAlertSettings(cfg, { channelId: GENERAL }).channelId, GENERAL);
});

test('canal de alertas: existe, es de texto o anuncios y el bot tiene los permisos', () => {
  const ch = (type: ChannelType, missing: bigint[] = []) => ({ name: 'alertas', type, permissionsFor: () => ({ has: (p: bigint) => !missing.includes(p) }) });
  const me = {};
  assert.equal(alertChannelProblem(undefined, me, false), 'missing');
  assert.equal(alertChannelProblem(ch(ChannelType.GuildVoice), me, false), 'type');
  assert.equal(alertChannelProblem(ch(ChannelType.GuildText), me, true), null);
  assert.equal(alertChannelProblem(ch(ChannelType.GuildAnnouncement), me, true), null);
  assert.equal(alertChannelProblem(ch(ChannelType.GuildText, [PermissionFlagsBits.ViewChannel]), me, false), 'view');
  assert.equal(alertChannelProblem(ch(ChannelType.GuildText, [PermissionFlagsBits.SendMessages]), me, false), 'send');
  assert.equal(alertChannelProblem(ch(ChannelType.GuildText, [PermissionFlagsBits.EmbedLinks]), me, false), 'embed');
  assert.equal(alertChannelProblem(ch(ChannelType.GuildText, [PermissionFlagsBits.MentionEveryone]), me, false), null, 'sin @everyone no hace falta');
  assert.equal(alertChannelProblem(ch(ChannelType.GuildText, [PermissionFlagsBits.MentionEveryone]), me, true), 'mention');
  assert.equal(alertChannelProblemText('send', 'alertas', 'Gank'), 'No puedo enviar mensajes en #alertas (alerta «Gank»)');
  assert.equal(mentionNeedsEveryone('here', undefined), true);
  assert.equal(mentionNeedsEveryone('role', true), false);
  assert.equal(mentionNeedsEveryone('role', false), true);
  assert.equal(mentionNeedsEveryone('none', undefined), false);

  // Avisos del panel: el general necesita @everyone si una plantilla que sale por él lo usa.
  const channels = new Map([
    [GENERAL, ch(ChannelType.GuildText, [PermissionFlagsBits.MentionEveryone])],
    [TYPE_CH, ch(ChannelType.GuildText, [PermissionFlagsBits.SendMessages])],
  ]);
  const guild: AlertGuildLike = { channels: { cache: channels }, roles: { cache: new Map() }, members: { me } };
  const base = alertSettings({} as GuildConfig);
  const cfg = {
    guildId: 'g',
    ...paidUntil(),
    alerts: { ...base, allowCustom: false, channelId: GENERAL, presets: [{ id: 'a00001', label: 'A', message: 'a', mention: 'everyone', channelId: TYPE_CH }] },
  } as GuildConfig;
  assert.deepEqual(alertChannelIssues(guild, cfg), [{ presetId: 'a00001', channelId: TYPE_CH, problem: 'send' }]);
  cfg.alerts!.presets.push({ id: 'b00001', label: 'B', message: 'b', mention: 'here' });
  assert.deepEqual(alertChannelIssues(guild, cfg)[0], { presetId: null, channelId: GENERAL, problem: 'mention' });
});

/** /alerta con una interacción falsa: devuelve lo que respondió y lo que se publicó en otros canales. */
async function runAlert(channels: Map<string, unknown>, generalId: string | undefined) {
  resetAlertQuota();
  const replies: Array<{ content?: string; flags?: unknown }> = [];
  const followUps: Array<{ content?: string; flags?: unknown }> = [];
  const config = { guildId: 'g' + Math.random(), plan: 'free', alerts: { ...alertSettings({} as GuildConfig), cooldownSeconds: 0, channelId: generalId } } as GuildConfig;
  const interaction = {
    guildId: config.guildId,
    channelId: HERE,
    user: { id: '111' },
    member: null,
    memberPermissions: { has: () => true },
    appPermissions: { has: () => true },
    guild: { members: { me: {} }, channels: { cache: channels }, roles: { cache: new Map() } },
    options: { getString: (n: string) => (n === 'mensaje' ? 'gente de TG' : null), getRole: () => null },
    reply: async (x: { content?: string }) => void replies.push(x),
    followUp: async (x: { content?: string }) => void followUps.push(x),
  };
  await handleAlertCommand(interaction as never, config);
  return { replies, followUps };
}

test('canal de alertas: publica en el canal general y responde en privado con el enlace', async () => {
  const sent: unknown[] = [];
  const general = { id: GENERAL, type: ChannelType.GuildText, permissionsFor: () => ({ has: () => true }), send: async (x: unknown) => (sent.push(x), { url: 'https://discord.com/channels/1/2/3' }) };
  const { replies } = await runAlert(new Map([[GENERAL, general]]), GENERAL);
  assert.equal(sent.length, 1);
  assert.match((sent[0] as { content: string }).content, /@everyone gente de TG\n-# Alerta de <@111>/);
  assert.equal(replies.length, 1);
  assert.match(replies[0].content!, /Alerta publicada en .*discord\.com\/channels\/1\/2\/3/);
  assert.ok(replies[0].flags, 'la respuesta con el enlace es privada');
});

test('canal de alertas: si el canal no existe, sin permisos o falla el envío, la alerta sale igual donde se lanzó', async () => {
  const deny = (perm: bigint) => ({ id: GENERAL, type: ChannelType.GuildText, permissionsFor: () => ({ has: (p: bigint) => p !== perm }), send: async () => ({ url: 'x' }) });
  const broken = { id: GENERAL, type: ChannelType.GuildText, permissionsFor: () => ({ has: () => true }), send: async () => { throw new Error('Unknown Channel'); } };
  for (const [name, channels] of [
    ['no existe', new Map()],
    ['sin Enviar mensajes', new Map([[GENERAL, deny(PermissionFlagsBits.SendMessages)]])],
    ['sin Mencionar @everyone', new Map([[GENERAL, deny(PermissionFlagsBits.MentionEveryone)]])],
    ['falla el envío', new Map([[GENERAL, broken]])],
  ] as const) {
    const { replies, followUps } = await runAlert(channels as Map<string, unknown>, GENERAL);
    assert.equal(replies[0]?.content, '🚨 @everyone gente de TG', `${name}: la alerta sale en público donde se lanzó`);
    assert.equal(replies[0]?.flags, undefined, name);
    assert.match(followUps[0]?.content ?? '', /No pude publicar en <#840000000000000010> y la alerta salió aquí/, `${name}: se avisa en privado`);
  }
});
