/**
 * Tests del enrutado de interacciones y del roster de los pings: anotarse en un rol, banca cuando el
 * rol o la party están llenos, Flex, «No puedo», Arma/IP, salidas terminadas y permisos del Mando.
 * Usan interacciones falsas con lo justo de discord.js y se ejecutan en una carpeta temporal para no
 * tocar data/.
 */
import { after, afterEach, before, beforeEach, test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'fs';
import os from 'os';
import path from 'path';
import { PermissionFlagsBits } from 'discord.js';
import type { ActivePing, GuildConfig } from '../types/ping';

const originalCwd = process.cwd();
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'massup-interactions-'));
let H: typeof import('./interactionHandler');
let C: typeof import('../utils/configManager');
let S: typeof import('../utils/security');

before(async () => {
  process.chdir(tmp);
  H = await import('./interactionHandler');
  C = await import('../utils/configManager');
  S = await import('../utils/security');
});

after(async () => {
  (await import('../utils/db')).closeDb(); // Windows no deja borrar la carpeta con la base abierta.
  process.chdir(originalCwd);
  fs.rmSync(tmp, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
});

// handleInteraction nunca lanza: los errores acaban en console.error vía reportError. Si alguno
// aparece, el test falla en vez de pasar en silencio.
const originalError = console.error;
const originalLog = console.log;
let errors: unknown[][] = [];
beforeEach(() => {
  errors = [];
  console.error = (...args: unknown[]) => void errors.push(args);
  console.log = () => {};
});
afterEach(() => {
  console.error = originalError;
  console.log = originalLog;
  assert.deepEqual(errors, [], 'handleInteraction registró un error');
});

let n = 300000;
const CALLER = '500000000000000001';
const ANA = '500000000000000002';
const BO = '500000000000000003';

function guildConfig(): GuildConfig {
  return C.ConfigManager.getConfig(String(++n), 'Gremio');
}

/** Ping guardado con 1 tanque, 1 healer y DPS sin límite. Sin mensaje, para no generar el banner. */
function savedPing(config: GuildConfig, extra: Partial<ActivePing> = {}): ActivePing {
  const ping: ActivePing = {
    id: `p${++n}`,
    messageId: '600000000000000001',
    channelId: '600000000000000002',
    callerId: CALLER,
    callerName: 'Caller',
    contentTypeId: 'zvz',
    contentName: 'ZvZ',
    title: 'ZvZ',
    departureLocation: 'Martlock',
    gearTier: 'T8',
    mountRequired: 'Buey',
    startTimeUnix: Math.floor(Date.now() / 1000) + 3600,
    timeLabel: '20:00 UTC',
    notes: '',
    roles: [
      { id: 'tank', label: 'Tanque', emoji: '🛡️', maxSlots: 1 },
      { id: 'healer', label: 'Healer', emoji: '💚', maxSlots: 1 },
      { id: 'dps', label: 'DPS', emoji: '⚔️', maxSlots: 0 },
    ],
    roster: { tank: [], healer: [], dps: [] },
    bench: [],
    absent: [],
    status: 'OPEN',
    createdAt: Date.now(),
    messageDeleted: true,
    ...extra,
  };
  C.ConfigManager.savePing(config.guildId, ping);
  return ping;
}

type Kind = 'button' | 'select' | 'modal' | 'command';
interface FakeOpts {
  kind: Kind;
  config: GuildConfig;
  userId: string;
  customId?: string;
  values?: string[];
  commandName?: string;
  fields?: Record<string, string>;
  perms?: bigint[];
  inGuild?: boolean;
  messageId?: string;
}

/** Interacción falsa: anota cada respuesta en calls para comprobarla después. */
function fake(o: FakeOpts) {
  const calls: { method: string; arg: any }[] = [];
  const record = (method: string) => async (arg?: any) => {
    calls.push({ method, arg });
    if (['reply', 'deferReply'].includes(method)) i.replied = method === 'reply';
    if (['deferReply', 'deferUpdate'].includes(method)) i.deferred = true;
    if (method === 'update') i.replied = true;
  };
  const perms = new Set(o.perms ?? []);
  const i: any = {
    createdTimestamp: Date.now(),
    customId: o.customId,
    values: o.values ?? [],
    commandName: o.commandName,
    guildId: o.config.guildId,
    guild: {
      id: o.config.guildId,
      name: 'Gremio',
      iconURL: () => null,
      channels: { cache: new Map(), fetch: async () => null },
    },
    user: { id: o.userId, username: `u${o.userId.slice(-3)}`, displayName: `User ${o.userId.slice(-3)}`, displayAvatarURL: () => 'https://cdn.example/a.png' },
    member: { displayName: `Nick ${o.userId.slice(-3)}`, roles: [] },
    memberPermissions: { has: (p: bigint) => perms.has(p) },
    entitlements: new Map(),
    fields: { getTextInputValue: (id: string) => o.fields?.[id] ?? '' },
    message: { id: o.messageId ?? 'otro', edit: record('message.edit') },
    deferred: false,
    replied: false,
    isAutocomplete: () => false,
    isButton: () => o.kind === 'button',
    isStringSelectMenu: () => o.kind === 'select',
    isUserSelectMenu: () => false,
    isChannelSelectMenu: () => false,
    isFromMessage: () => false,
    isModalSubmit: () => o.kind === 'modal',
    isChatInputCommand: () => o.kind === 'command',
    isCommand: () => o.kind === 'command',
    isMessageComponent: () => o.kind === 'button' || o.kind === 'select',
    isRepliable: () => true,
    inGuild: () => o.inGuild ?? true,
    reply: record('reply'),
    update: record('update'),
    deferReply: record('deferReply'),
    deferUpdate: record('deferUpdate'),
    editReply: record('editReply'),
    followUp: record('followUp'),
    showModal: record('showModal'),
  };
  return { interaction: i, calls };
}

async function run(o: FakeOpts) {
  // El enfriamiento del roster es por usuario: se libera para encadenar acciones en un mismo test.
  S.clearCooldown(`roster:${o.userId}`);
  const f = fake(o);
  await H.handleInteraction(f.interaction);
  return f.calls;
}

const content = (calls: { arg: any }[]) => calls.map((c) => (typeof c.arg === 'object' ? c.arg?.content : undefined)).filter(Boolean).join('\n');
const ids = (list: { userId: string }[]) => list.map((u) => u.userId);
const reload = (config: GuildConfig, ping: ActivePing) => C.ConfigManager.getPing(config.guildId, ping.id)!;

test('fuera de un servidor responde que solo funciona en servidores', async () => {
  const config = guildConfig();
  const calls = await run({ kind: 'button', config, userId: ANA, customId: 'ping_btn_flex:x', inGuild: false });
  assert.match(content(calls), /solo funciona dentro de servidores/);
});

test('elegir rol: entra en el rol y cambiar de rol lo saca del anterior', async () => {
  const config = guildConfig();
  const ping = savedPing(config);
  await run({ kind: 'select', config, userId: ANA, customId: `ping_role_select:${ping.id}`, values: ['dps'] });
  assert.deepEqual(ids(reload(config, ping).roster.dps), [ANA]);
  assert.equal(reload(config, ping).roster.dps[0].displayName, 'Nick 002', 'usa el apodo del servidor');

  await run({ kind: 'select', config, userId: ANA, customId: `ping_role_select:${ping.id}`, values: ['tank'] });
  const p = reload(config, ping);
  assert.deepEqual(ids(p.roster.tank), [ANA]);
  assert.deepEqual(ids(p.roster.dps), [], 'no queda anotado en dos roles');
});

test('rol lleno: el siguiente va a la banca con el rol que quería como nota', async () => {
  const config = guildConfig();
  const ping = savedPing(config);
  await run({ kind: 'select', config, userId: ANA, customId: `ping_role_select:${ping.id}`, values: ['tank'] });
  await run({ kind: 'select', config, userId: BO, customId: `ping_role_select:${ping.id}`, values: ['tank'] });
  const p = reload(config, ping);
  assert.deepEqual(ids(p.roster.tank), [ANA]);
  assert.deepEqual(ids(p.bench), [BO]);
  assert.equal(p.bench[0].customWeapon, 'Cola: Tanque');
});

test('party completa: cualquier rol, aunque no tenga límite, manda a la banca', async () => {
  const config = guildConfig();
  const ping = savedPing(config, { partySize: 1 });
  await run({ kind: 'select', config, userId: ANA, customId: `ping_role_select:${ping.id}`, values: ['dps'] });
  await run({ kind: 'select', config, userId: BO, customId: `ping_role_select:${ping.id}`, values: ['dps'] });
  const p = reload(config, ping);
  assert.deepEqual(ids(p.roster.dps), [ANA]);
  assert.deepEqual(ids(p.bench), [BO]);
});

test('rol que no existe en el ping: avisa y no cambia el roster', async () => {
  const config = guildConfig();
  const ping = savedPing(config);
  const calls = await run({ kind: 'select', config, userId: ANA, customId: `ping_role_select:${ping.id}`, values: ['mago'] });
  assert.match(content(calls), /Rol inválido/);
  assert.equal(Object.values(reload(config, ping).roster).flat().length, 0);
});

test('Flex conserva el arma indicada y «No puedo» lo saca de todo y lo pasa a ausentes', async () => {
  const config = guildConfig();
  const ping = savedPing(config);
  await run({ kind: 'select', config, userId: ANA, customId: `ping_role_select:${ping.id}`, values: ['dps'] });
  await run({ kind: 'modal', config, userId: ANA, customId: `ping_modal_weapon:${ping.id}`, fields: { input_weapon_note: 'Maza 1500 IP' } });
  assert.equal(reload(config, ping).roster.dps[0].customWeapon, 'Maza 1500 IP');

  await run({ kind: 'button', config, userId: ANA, customId: `ping_btn_flex:${ping.id}` });
  let p = reload(config, ping);
  assert.deepEqual(ids(p.roster.dps), []);
  assert.deepEqual(ids(p.bench), [ANA]);
  assert.equal(p.bench[0].customWeapon, 'Maza 1500 IP');

  await run({ kind: 'button', config, userId: ANA, customId: `ping_btn_leave:${ping.id}` });
  p = reload(config, ping);
  assert.deepEqual(ids(p.bench), []);
  assert.deepEqual(ids(p.absent), [ANA]);

  // Volver a elegir rol lo saca de ausentes.
  await run({ kind: 'select', config, userId: ANA, customId: `ping_role_select:${ping.id}`, values: ['healer'] });
  p = reload(config, ping);
  assert.deepEqual(ids(p.absent), []);
  assert.deepEqual(ids(p.roster.healer), [ANA]);
});

test('Arma/IP sin estar anotado lo pone en la banca; vacía, lo rechaza', async () => {
  const config = guildConfig();
  const ping = savedPing(config);
  const empty = await run({ kind: 'modal', config, userId: BO, customId: `ping_modal_weapon:${ping.id}`, fields: { input_weapon_note: '   ' } });
  assert.match(content(empty), /Escribe tu arma/);
  assert.deepEqual(ids(reload(config, ping).bench), []);

  const calls = await run({ kind: 'modal', config, userId: BO, customId: `ping_modal_weapon:${ping.id}`, fields: { input_weapon_note: 'Arcano 8.2' } });
  assert.deepEqual(ids(reload(config, ping).bench), [BO]);
  assert.match(content(calls), /Te anoté en \*\*Banca\*\*/);
});

test('el roster es por servidor: el mismo id de ping en otro servidor no existe', async () => {
  const config = guildConfig();
  const other = guildConfig();
  const ping = savedPing(config);
  const calls = await run({ kind: 'select', config: other, userId: ANA, customId: `ping_role_select:${ping.id}`, values: ['dps'] });
  assert.match(content(calls), /ya no está activo/);
  assert.deepEqual(ids(reload(config, ping).roster.dps), []);
});

test('una salida terminada no admite cambios en el roster', async () => {
  const config = guildConfig();
  for (const status of ['CLOSED', 'CANCELLED'] as const) {
    const ping = savedPing(config, { status });
    const sel = await run({ kind: 'select', config, userId: ANA, customId: `ping_role_select:${ping.id}`, values: ['dps'] });
    assert.match(content(sel), /ya no está activo/);
    const flex = await run({ kind: 'button', config, userId: ANA, customId: `ping_btn_flex:${ping.id}` });
    assert.match(content(flex), /ya terminó/);
    const p = reload(config, ping);
    assert.equal(Object.values(p.roster).flat().length + p.bench.length, 0, status);
  }
});

test('enfriamiento del roster: dos clics seguidos, el segundo se rechaza', async () => {
  const config = guildConfig();
  const ping = savedPing(config);
  await run({ kind: 'select', config, userId: ANA, customId: `ping_role_select:${ping.id}`, values: ['dps'] });
  const f = fake({ kind: 'button', config, userId: ANA, customId: `ping_btn_flex:${ping.id}` });
  await H.handleInteraction(f.interaction); // sin clearCooldown
  assert.match(content(f.calls), /Despacio/);
  assert.deepEqual(ids(reload(config, ping).roster.dps), [ANA], 'no se aplicó el Flex');
});

test('Mando: solo el Caller o quien tenga Gestionar canales puede cerrar la salida', async () => {
  const config = guildConfig();
  const ping = savedPing(config);
  const denied = await run({ kind: 'button', config, userId: ANA, customId: `caller_action:close:${ping.id}` });
  assert.match(content(denied), /No eres el Caller/);
  assert.equal(reload(config, ping).status, 'OPEN');

  const officer = await run({ kind: 'button', config, userId: BO, customId: `caller_action:in_progress:${ping.id}`, perms: [PermissionFlagsBits.ManageChannels] });
  assert.match(content(officer), /EN RUTA/);
  assert.equal(reload(config, ping).status, 'IN_PROGRESS');

  const gg = await run({ kind: 'button', config, userId: CALLER, customId: `caller_action:close:${ping.id}` });
  assert.match(content(gg), /GG/);
  const p = reload(config, ping);
  assert.equal(p.status, 'CLOSED');
  assert.equal(p.closedBy, CALLER);
  assert.equal(p.closedVia, 'discord');
  assert.ok(p.closedAt);
});

test('Mando: cancelar no reabre ni cambia una salida ya cerrada', async () => {
  const config = guildConfig();
  const ping = savedPing(config, { status: 'CLOSED', closedBy: CALLER });
  await run({ kind: 'button', config, userId: CALLER, customId: `caller_action:cancel:${ping.id}` });
  await run({ kind: 'button', config, userId: CALLER, customId: `caller_action:in_progress:${ping.id}` });
  assert.equal(reload(config, ping).status, 'CLOSED');
});

test('/ping con rol de Caller configurado: sin el rol se rechaza, con Gestionar servidor se abre el asistente', async () => {
  const config = guildConfig();
  config.callerRoleId = '700000000000000001';
  const denied = await run({ kind: 'command', config, userId: ANA, commandName: 'ping' });
  assert.match(content(denied), /Solo los Callers/);
  assert.equal(C.ConfigManager.getDraft(config.guildId, ANA), undefined);

  const ok = await run({ kind: 'command', config, userId: BO, commandName: 'ping', perms: [PermissionFlagsBits.ManageGuild] });
  assert.equal(ok[0]?.method, 'reply');
  assert.ok(ok[0].arg.components?.length, 'muestra el asistente');
  assert.equal(C.ConfigManager.getDraft(config.guildId, BO)?.contentTypeId, config.contentTypes[0].id);
});

test('asistente: un contenido bloqueado por el plan no se ofrece, no se elige y no se publica', async () => {
  const config = guildConfig();
  const base = config.contentTypes[0];
  config.contentTypes = Array.from({ length: 5 }, (_, i) => ({ ...base, id: `c${i}`, name: `Contenido ${i}` }));
  C.ConfigManager.saveConfig(config);
  const perms = [PermissionFlagsBits.ManageGuild];
  const open = await run({ kind: 'command', config, userId: BO, commandName: 'ping', perms });
  const shown = JSON.stringify(open[0].arg.components);
  assert.match(shown, /Contenido 2/);
  assert.doesNotMatch(shown, /Contenido 3/);

  await run({ kind: 'select', config, userId: BO, customId: 'wizard_select_content', values: ['c4'], perms });
  assert.equal(C.ConfigManager.getDraft(config.guildId, BO)?.contentTypeId, 'c0');

  // El plan venció con el contenido ya elegido.
  C.ConfigManager.getDraft(config.guildId, BO)!.contentTypeId = 'c4';
  const launch = await run({ kind: 'button', config, userId: BO, customId: 'wizard_btn_launch_ping', perms });
  assert.deepEqual(launch.map((c) => c.method), ['update', 'followUp']);
  assert.match(launch[1].arg.content, /bloqueado/);
  assert.equal(C.ConfigManager.countOpenPings(config.guildId), 0);
  assert.equal(C.ConfigManager.getDraft(config.guildId, BO)?.contentTypeId, 'c0');
});

test('tickets: los tipos y paneles que pasan del plan no abren tickets, y con Maestro vuelven', async () => {
  const config = guildConfig();
  const type = (id: string) => ({ id, name: id, emoji: '🎫', description: '', buttonStyle: 'primary', mode: 'channel', staffRoleIds: [], pingStaff: false, welcome: '', recruitment: false, acceptRoleIds: [], removeRoleIds: [], setNickname: false, questions: [{ id: 'q', label: '¿Qué pasa?', placeholder: '', style: 'short', required: true }] }) as const;
  const panel = (id: string, messageId: string) => ({ id, channelId: '1', messageId, title: id, description: '', typeIds: ['a', 'b', 'c'] });
  config.tickets = { albionServer: 'americas', dmUser: false, types: [type('a'), type('b'), type('c')] as never, panels: [panel('p1', 'm1'), panel('p2', 'm2')] };
  C.ConfigManager.saveConfig(config);
  const press = (id: string, messageId: string) => run({ kind: 'button', config, userId: ANA, customId: `tk_open:${id}`, messageId });

  assert.equal((await press('b', 'm1'))[0].method, 'showModal');
  assert.match(content(await press('c', 'm1')), /límite del plan/, 'tercer tipo');
  assert.match(content(await press('a', 'm2')), /límite del plan/, 'segundo panel');

  config.plan = 'premium';
  config.premiumTier = 'master';
  C.ConfigManager.saveConfig(config);
  assert.equal((await press('c', 'm2'))[0].method, 'showModal');
});

test('botones de paneles antiguos llevan al panel web', async () => {
  process.env.PANEL_URL = 'https://panel.test';
  const config = guildConfig();
  const calls = await run({ kind: 'button', config, userId: ANA, customId: 'tpl_edit:zvz' });
  assert.equal(calls.length, 1);
  assert.equal(calls[0].method, 'reply');
  assert.ok(JSON.stringify(calls[0].arg).includes(`https://panel.test/#/g/${config.guildId}/`), 'enlaza al servidor en el panel');
  delete process.env.PANEL_URL;
});

test('desde el propio mensaje del ping se confirma a Discord antes de generar el banner', async () => {
  const config = guildConfig();
  const ping = savedPing(config, { messageDeleted: false, messageId: '600000000000000009' });
  const calls = await run({ kind: 'select', config, userId: ANA, customId: `ping_role_select:${ping.id}`, values: ['dps'], messageId: ping.messageId });
  assert.deepEqual(
    calls.map((c) => c.method),
    ['deferUpdate', 'editReply'],
    'sin deferUpdate primero la interacción caduca mientras se dibuja el banner'
  );
  assert.ok(calls[1].arg.files?.length, 'el mensaje lleva el banner nuevo');
});
