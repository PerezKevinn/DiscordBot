/**
 * Quién puede hacer que el bot reparta roles: ajustes de tickets y de Albion en el panel, y la
 * segunda barrera al dar los roles. También el registro de cambios del panel.
 */
import { after, before, beforeEach, test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'fs';
import os from 'os';
import path from 'path';
import { ChannelType, PermissionFlagsBits, PermissionsBitField } from 'discord.js';
import type { FastifyInstance } from 'fastify';

const originalCwd = process.cwd();
const originalLog = console.log;
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'massup-roles-'));
const ORIGIN = 'https://panel.test';
const GID = '820000000000000011';
const OWNER = '520000000000000011'; // Dueño del servidor de Discord.
const MANAGER = '520000000000000012'; // Gestionar servidor, sin Gestionar roles.
const ROLER = '520000000000000013'; // Gestionar servidor y roles, rol más alto en la posición 5.
const MEMBER = '520000000000000014';
const LOW = '830000000000000011';
const HIGH = '830000000000000012';
const ADMIN_ROLE = '830000000000000013';
const TEXT = '840000000000000011';

const role = (id: string, name: string, position: number, perms: bigint[] = []) => ({
  id, name, position, managed: false, hexColor: '#000000', mentionable: false, permissions: new PermissionsBitField(perms),
});
const roles = new Map(
  [role(GID, '@everyone', 0), role(LOW, 'Miembro', 2), role(HIGH, 'Oficial', 8), role(ADMIN_ROLE, 'Jefe', 3, [PermissionFlagsBits.Administrator])].map((r) => [r.id, r])
);
const added: string[] = [];
const member = (id: string, perms: bigint[], top: number) => ({
  id,
  permissions: new PermissionsBitField(perms),
  nickname: null,
  roles: { cache: new Map(), highest: { position: top }, add: async (ids: string[]) => void added.push(...ids), remove: async () => undefined },
});
const M = PermissionFlagsBits.ManageGuild;
const people = new Map(
  [member(OWNER, [PermissionFlagsBits.Administrator], 1), member(MANAGER, [M], 9), member(ROLER, [M, PermissionFlagsBits.ManageRoles], 5), member(MEMBER, [], 0)].map((m) => [m.id, m])
);
const all = { has: () => true };
const guild = {
  id: GID,
  name: 'Gremio',
  ownerId: OWNER,
  iconURL: () => null,
  roles: { cache: roles },
  channels: { cache: new Map([[TEXT, { id: TEXT, name: 'tickets', type: ChannelType.GuildText, position: 0, permissionsFor: () => all }]]) },
  members: {
    me: { permissions: all, roles: { highest: { position: 10 } } },
    fetch: async (q: string | { user: string }) => {
      const m = people.get(typeof q === 'string' ? q : q.user);
      if (!m) throw new Error('Unknown Member');
      return m;
    },
  },
};
const client = { isReady: () => true, ws: { ping: 1 }, guilds: { cache: new Map([[GID, guild]]) }, channels: { fetch: async () => null }, users: { send: async () => null } };

let app: FastifyInstance;
let sessions: typeof import('./sessions');
let C: typeof import('../utils/configManager');

before(async () => {
  console.log = () => {};
  Object.assign(process.env, { PANEL_URL: ORIGIN, CLIENT_ID: '900000000000000001', DISCORD_CLIENT_SECRET: 's', SESSION_SECRET: 'x'.repeat(40) });
  process.chdir(tmp);
  sessions = await import('./sessions');
  C = await import('../utils/configManager');
  app = (await (await import('./server')).buildPanel(client as never))!.app;
  await app.ready();
});
after(async () => {
  console.log = originalLog;
  await app?.close();
  (await import('../utils/db')).closeDb();
  process.chdir(originalCwd);
  fs.rmSync(tmp, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
});
beforeEach(() => {
  added.length = 0;
  const c = C.ConfigManager.getConfig(GID, 'Gremio');
  delete c.tickets;
  delete c.albion;
  C.ConfigManager.saveConfig(c);
});

function call(userId: string, method: 'GET' | 'PUT' | 'PATCH', url: string, payload?: object) {
  const s = sessions.createSession({ userId, username: `u${userId.slice(-2)}`, globalName: null, avatar: null, accessToken: 't', tokenExpiresAt: Date.now() + 3.6e6, guilds: [], guildsFetchedAt: Date.now() });
  return app.inject({ method, url: `/api/guilds/${GID}${url}`, headers: { origin: ORIGIN, cookie: `massup_session=${encodeURIComponent(app.signCookie(s.id))}` }, ...(payload ? { payload } : {}) });
}
const tickets = (accept: string[], extra: object = {}) => ({
  logChannelId: null, albionServer: 'americas', dmUser: false, panels: [],
  types: [{ id: 'rec', name: 'Reclutamiento', emoji: '⚔️', description: '', buttonStyle: 'primary', mode: 'channel', staffRoleIds: [], pingStaff: false, welcome: 'Hola', questions: [], recruitment: true, acceptRoleIds: accept, removeRoleIds: [], setNickname: false, ...extra }],
});
const albion = (linkedRoleId: string | null, extra: object = {}) => ({
  enabled: true, server: 'americas', requireApproval: true, officerRoleId: null, logChannelId: null, linkedRoleId, setNickname: false, rules: [], ...extra,
});

for (const [what, put] of [
  ['tickets', (u: string, r: string) => call(u, 'PUT', '/tickets', tickets([r]))],
  ['Albion', (u: string, r: string) => call(u, 'PUT', '/albion/settings', albion(r))],
] as const) {
  test(`${what}: elegir un rol que da el bot exige Gestionar roles y estar por encima`, async () => {
    const noPerm = await put(MANAGER, LOW);
    assert.equal(noPerm.statusCode, 403, noPerm.body);
    assert.match(noPerm.json().error, /Gestionar roles/);
    assert.equal((await put(ROLER, HIGH)).statusCode, 403);
    assert.equal((await put(ROLER, LOW)).statusCode, 200);
  });
  test(`${what}: un rol con permisos de administración no se puede repartir, ni siendo el dueño`, async () => {
    const r = await put(OWNER, ADMIN_ROLE);
    assert.equal(r.statusCode, 403, r.body);
    assert.match(r.json().error, /Jefe/);
    assert.equal((await put(OWNER, HIGH)).statusCode, 200);
  });
}

test('sin Gestionar roles se puede guardar lo que no cambia quién recibe roles', async () => {
  assert.equal((await call(ROLER, 'PUT', '/tickets', tickets([LOW]))).statusCode, 200);
  assert.equal((await call(MANAGER, 'PUT', '/tickets', tickets([LOW], { welcome: 'Otro texto' }))).statusCode, 200);
  assert.equal((await call(MANAGER, 'PUT', '/tickets', tickets([]))).statusCode, 200, 'quitar roles sí');

  assert.equal((await call(ROLER, 'PUT', '/albion/settings', albion(LOW))).statusCode, 200);
  assert.equal((await call(MANAGER, 'PUT', '/albion/settings', albion(LOW, { setNickname: true }))).statusCode, 200);
  // Quitar la aprobación haría que cualquiera recibiera el rol.
  assert.equal((await call(MANAGER, 'PUT', '/albion/settings', albion(LOW, { requireApproval: false }))).statusCode, 403);
});

test('al vincular, un rol peligroso guardado antes no se da', async () => {
  const c = C.ConfigManager.getConfig(GID);
  c.albion = { enabled: true, server: 'americas', requireApproval: false, setNickname: false, rules: [], linkedRoleId: ADMIN_ROLE };
  const realFetch = globalThis.fetch;
  globalThis.fetch = (async () => { throw new Error('sin red'); }) as typeof fetch;
  try {
    const { grantLinkRoles } = await import('../utils/albionSync');
    const link = { userId: MEMBER, userName: 'x', server: 'americas', playerId: 'p'.repeat(22), name: 'Pepe', status: 'verified', createdAt: 1 } as never;
    const problems = await grantLinkRoles(guild as never, c, link);
    assert.deepEqual(added, []);
    assert.ok(problems.some((p) => /Jefe/.test(p)), problems.join('|'));
    c.albion.linkedRoleId = LOW;
    await grantLinkRoles(guild as never, c, link);
    assert.deepEqual(added, [LOW]);
  } finally {
    globalThis.fetch = realFetch;
  }
});

test('registro de cambios: quién, qué y los roles; solo lo que se guardó', async () => {
  const { purgeAudit } = await import('../utils/audit');
  purgeAudit(GID);
  await call(MANAGER, 'PUT', '/tickets', tickets([LOW])); // 403: no se apunta.
  await call(ROLER, 'PUT', '/tickets', tickets([LOW]));
  await call(MANAGER, 'PATCH', '/settings', { callerRoleId: LOW });
  const res = await call(MANAGER, 'GET', '/audit');
  assert.equal(res.statusCode, 200);
  const { entries } = res.json();
  assert.deepEqual(entries.map((e: { userName: string; action: string }) => [e.userName, e.action]), [
    ['u12', 'PATCH /settings'],
    ['u13', 'PUT /tickets'],
  ]);
  assert.match(entries[1].detail, /@Miembro/);
  assert.match(entries[0].detail, /@Miembro/);
  assert.equal((await call(MEMBER, 'GET', '/audit')).statusCode, 403);
});
