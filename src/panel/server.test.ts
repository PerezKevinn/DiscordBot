/**
 * Tests de las rutas del panel web dentro del proceso (app.inject, sin abrir puertos): sesión,
 * protección CSRF, permisos por servidor, validación, límites del plan, rutas del dueño, login con
 * Discord y webhooks. Discord se sustituye por un cliente falso y los datos van a una carpeta temporal.
 */
import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import { createHmac } from 'node:crypto';
import fs from 'fs';
import os from 'os';
import path from 'path';
import { ChannelType, PermissionFlagsBits } from 'discord.js';
import type { FastifyInstance, InjectOptions } from 'fastify';
import reviews from '../data/reviews.json';

const originalCwd = process.cwd();
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'massup-panel-'));
const ORIGIN = 'https://panel.test';
const OWNER = '520000000000000001';
const ADMIN = '520000000000000002';
const MEMBER = '520000000000000003';
const GUILD = '820000000000000001';
const OTHER_GUILD = '820000000000000002';
const ROLE = '830000000000000001';
const MANAGED_ROLE = '830000000000000002';
const TEXT = '840000000000000001';
const CATEGORY = '840000000000000002';
/** Canal de texto donde el bot puede escribir pero no adjuntar archivos (no sirve para pings). */
const NO_FILES = '840000000000000003';
const NEWS = '840000000000000004';
const MUTED = '840000000000000005';
const NO_MENTION = '840000000000000006';

const ENV = {
  PANEL_URL: `${ORIGIN}/`,
  CLIENT_ID: '900000000000000001',
  DISCORD_CLIENT_SECRET: 'secreto-de-prueba',
  SESSION_SECRET: 'x'.repeat(40),
  BOT_OWNER_ID: OWNER,
};
const savedEnv: Record<string, string | undefined> = {};

let app: FastifyInstance;
let sessions: typeof import('./sessions');
let C: typeof import('../utils/configManager');
let ready = true;

/** Servidor de Discord falso: @everyone, un rol normal, uno de integración, un canal y una categoría. */
function fakeGuild(id: string) {
  const everyone = { id, name: '@everyone', position: 0, managed: false, hexColor: '#000000', mentionable: false };
  const role = { id: ROLE, name: 'Caller', position: 2, managed: false, hexColor: '#D4AF37', mentionable: true };
  const managed = { id: MANAGED_ROLE, name: 'OtroBot', position: 1, managed: true, hexColor: '#000000', mentionable: false };
  const allow = { has: () => true };
  const channel = { id: TEXT, name: 'pings', type: ChannelType.GuildText, position: 0, permissionsFor: () => allow };
  const category = { id: CATEGORY, name: 'Voz', type: ChannelType.GuildCategory, position: 1, permissionsFor: () => allow };
  const noFilesPerms = { has: (p: bigint | bigint[]) => ![p].flat().includes(PermissionFlagsBits.AttachFiles) };
  const noFiles = { id: NO_FILES, name: 'sin-adjuntos', type: ChannelType.GuildText, position: 2, permissionsFor: () => noFilesPerms };
  // Canales para los canales de alertas: de anuncios, sin Enviar mensajes y sin Mencionar a todos.
  const without = (perm: bigint) => ({ has: (p: bigint | bigint[]) => ![p].flat().includes(perm) });
  const news = { id: NEWS, name: 'avisos', type: ChannelType.GuildAnnouncement, position: 3, permissionsFor: () => allow };
  const muted = { id: MUTED, name: 'mudo', type: ChannelType.GuildText, position: 4, permissionsFor: () => without(PermissionFlagsBits.SendMessages) };
  const noMention = { id: NO_MENTION, name: 'sin-everyone', type: ChannelType.GuildText, position: 5, permissionsFor: () => without(PermissionFlagsBits.MentionEveryone) };
  // ADMIN y OWNER gestionan el servidor; MEMBER no; cualquier otro id no es miembro.
  const managers = new Set([ADMIN, OWNER]);
  return {
    id,
    name: 'Gremio de prueba',
    iconURL: () => null,
    roles: { cache: new Map([everyone, role, managed].map((r) => [r.id, r])) },
    channels: { cache: new Map([channel, category, noFiles, news, muted, noMention].map((c) => [c.id, c])) },
    members: {
      me: { permissions: allow, roles: { highest: { position: 10 } } },
      fetch: async (userId: string) => {
        if (userId !== MEMBER && !managers.has(userId)) throw new Error('Unknown Member');
        return { permissions: { has: (p: bigint) => p === PermissionFlagsBits.ManageGuild && managers.has(userId) } };
      },
    },
  };
}

const client = {
  isReady: () => ready,
  ws: { ping: 42 },
  guilds: { cache: new Map([[GUILD, fakeGuild(GUILD)]]) },
  channels: { fetch: async () => null },
  users: {
    send: async () => null,
    // Solo la primera reseña de la web tiene foto propia.
    fetch: async (id: string) => ({ avatarURL: () => (id === reviews.items[0].discordId ? 'https://cdn.discordapp.com/avatars/1/a.webp' : null) }),
  },
};

// Los console.log de las rutas van a stdout, el mismo canal que usa node:test para hablar con el
// proceso del test, y a veces lo corrompen ("Unable to deserialize cloned data"). Se silencian.
const originalLog = console.log;

before(async () => {
  console.log = () => {};
  for (const [k, v] of Object.entries(ENV)) {
    savedEnv[k] = process.env[k];
    process.env[k] = v;
  }
  for (const k of ['TOPGG_WEBHOOK_SECRET', 'DBL_WEBHOOK_SECRET', 'MP_ACCESS_TOKEN', 'POLAR_ACCESS_TOKEN', 'ALERT_WEBHOOK_URL']) {
    savedEnv[k] = process.env[k];
    delete process.env[k];
  }
  process.chdir(tmp);
  const server = await import('./server');
  sessions = await import('./sessions');
  C = await import('../utils/configManager');
  const panel = await server.buildPanel(client as never);
  assert.ok(panel, 'el panel debería arrancar con las variables de prueba');
  app = panel.app;
  await app.ready();
});

after(async () => {
  console.log = originalLog;
  await app?.close();
  (await import('../utils/db')).closeDb(); // Windows no deja borrar la carpeta con la base abierta.
  process.chdir(originalCwd);
  fs.rmSync(tmp, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
  for (const [k, v] of Object.entries(savedEnv)) {
    if (v === undefined) delete process.env[k];
    else process.env[k] = v;
  }
});

/** Cookie de sesión firmada, como la que pone /auth/callback. */
function login(userId: string, guilds: { id: string; name: string; permissions: string; owner?: boolean }[] = []) {
  const s = sessions.createSession({
    userId,
    username: `u${userId.slice(-3)}`,
    globalName: null,
    avatar: null,
    accessToken: 'token',
    tokenExpiresAt: Date.now() + 3_600_000,
    guilds: guilds.map((g) => ({ icon: null, owner: false, ...g })),
    guildsFetchedAt: Date.now(),
  });
  return { session: s, cookie: `massup_session=${encodeURIComponent(app.signCookie(s.id))}` };
}

function call(opts: InjectOptions & { as?: string; origin?: string | null }) {
  const headers: Record<string, string> = { ...(opts.headers as Record<string, string>) };
  if (opts.as) headers.cookie = opts.as;
  const mutating = opts.method && !['GET', 'HEAD'].includes(opts.method);
  if (mutating && opts.origin !== null) headers.origin = opts.origin ?? ORIGIN;
  return app.inject({ ...opts, headers });
}

const json = (r: { body: string }) => JSON.parse(r.body);

// ---------- Estado y cabeceras ----------

test('/health: 200 con Discord conectado y 503 si no, sin caché', async () => {
  let r = await call({ method: 'GET', url: '/health' });
  assert.equal(r.statusCode, 200);
  assert.deepEqual({ ok: json(r).ok, ping: json(r).ping }, { ok: true, ping: 42 });
  assert.equal(r.headers['cache-control'], 'no-store');
  ready = false;
  try {
    r = await call({ method: 'GET', url: '/health' });
    assert.equal(r.statusCode, 503);
    assert.equal(json(r).ping, null);
  } finally {
    ready = true;
  }
});

test('/api/public/topgg: la web lo lee sin sesión; sin nota, 404', async (t) => {
  const before = process.env.TOPGG_V1_TOKEN;
  t.after(() => {
    if (before === undefined) delete process.env.TOPGG_V1_TOKEN;
    else process.env.TOPGG_V1_TOKEN = before;
  });
  delete process.env.TOPGG_V1_TOKEN;
  let r = await call({ method: 'GET', url: '/api/public/topgg' });
  assert.equal(r.statusCode, 404);

  process.env.TOPGG_V1_TOKEN = 'token';
  t.mock.method(globalThis, 'fetch', async () => Response.json({ review_score: 4.5, review_count: 3 }));
  r = await call({ method: 'GET', url: '/api/public/topgg' });
  assert.equal(r.statusCode, 200);
  assert.deepEqual(json(r), { score: 4.5, count: 3 });
  assert.match(String(r.headers['cache-control']), /public/);
});

/** Petición a la demo de la web, cada una desde otra visita salvo que se diga cuál. */
let visits = 0;
const demo = (query: string, visitor = `visita-${++visits}`) => call({ method: 'GET', url: `/api/public/demo/${query}`, headers: { 'x-vercel-forwarded-for': visitor } });

test('demo de la web: /ruta, /ping y /loot responden sin sesión con los mensajes del bot', async () => {
  let r = await demo('route?from=Thetford&to=Lymhurst');
  assert.equal(r.statusCode, 200);
  assert.match(json(r).embeds[0].title, /Lymhurst/);
  assert.match(json(r).embeds[0].description, /^10 saltos/);
  r = await demo('route?from=Thetford&to=Lymhurst&avoid=1');
  assert.doesNotMatch(json(r).embeds[0].description, /🔴|⚫/);
  assert.match(json(await demo('route?from=Atlantis&to=Lymhurst')).content, /No conozco la zona «Atlantis»/);

  r = await demo('ping?type=gank_ava');
  assert.match(json(r).image, /^data:image\/webp;base64,/);
  assert.match(json(r).embeds[0].fields[1].name, /Healer · 0\/1/);
  r = await demo('ping?type=gank_ava&role=healer_ava_gank&lang=pt');
  assert.match(json(r).embeds[0].fields[1].value, /<@0>/, 'quien visita la web sale anotado');
  assert.equal(json(r).users['0'], 'Você');
  assert.equal((await demo('ping?type=nada')).statusCode, 400);
  assert.equal((await demo('ping?type=gank_ava&role=nada')).statusCode, 400);

  r = await demo('loot?total=28m&tax=10&seller=2&players=7');
  assert.match(json(r).embeds[0].description, /\*\*3\.520\.000\*\* cada uno/);
  for (const bad of ['total=abc&tax=0&seller=0&players=7', 'total=1m&tax=x&seller=0&players=7', 'total=1m&tax=95&seller=0&players=7', 'total=1m&tax=0&seller=0&players=500', '']) {
    r = await demo(`loot?${bad}`);
    assert.equal(r.statusCode, 200, bad);
    assert.match(json(r).content, /^❌/, bad);
  }
  for (const command of ['banco', 'constructor', '__proto__']) assert.equal((await demo(command)).statusCode, 404, command);
});

test('demo de la web: /stats valida el nombre, no guarda nada y avisa si la API de Albion no responde', async (t) => {
  t.mock.method(console, 'warn', () => {});
  const asked: string[] = [];
  let down = false;
  t.mock.method(globalThis, 'fetch', async (url: string) => {
    asked.push(url);
    if (down) throw new Error('sin conexión');
    if (url.includes('/search')) return Response.json({ players: [{ Id: 'jugador-de-prueba', Name: 'Veyrik', KillFame: 5_000_000 }], guilds: [] });
    return Response.json({ Id: 'jugador-de-prueba', Name: 'Veyrik', GuildId: '', KillFame: 5_000_000, DeathFame: 1_000_000, FameRatio: 5 });
  });
  for (const bad of ['ab', 'con espacio', '../../etc', 'x'.repeat(40), '']) {
    const r = await demo(`stats?name=${encodeURIComponent(bad)}`);
    assert.match(json(r).content, /3 a 16 letras/, bad);
  }
  assert.equal(asked.length, 0, 'un nombre no válido no llega a la API');

  let r = await demo('stats?name=veyrik&server=europe');
  assert.match(json(r).embeds[0].title, /Veyrik/);
  assert.ok(!asked.some((u) => /kills|deaths/.test(u)), 'no pide el historial');
  r = await demo('stats?name=Veyrikk&server=europe');
  assert.equal(json(r).components[0].components[0].options[0].value, 'Veyrik', 'ofrece los parecidos por su nombre');

  down = true;
  r = await demo('stats?name=Otrojugador');
  assert.equal(r.statusCode, 503);
  assert.match(json(r).error, /no responde/);
});

test('demo de la web: tope de consultas a la vez y límite por visita', async (t) => {
  let release = () => {};
  const wait = new Promise<void>((done) => (release = done));
  t.mock.method(globalThis, 'fetch', async () => {
    await wait;
    return Response.json({ players: [], guilds: [] });
  });
  const slow = [demo('stats?name=Primero'), demo('stats?name=Segundo')];
  await new Promise((done) => setTimeout(done, 50));
  assert.equal((await demo('stats?name=Tercero')).statusCode, 503, 'la tercera a la vez no entra');
  release();
  for (const r of await Promise.all(slow)) assert.match(json(r).content, /No encontré/);
  assert.equal((await demo('stats?name=Tercero')).statusCode, 200, 'al terminar vuelve a haber sitio');

  for (let i = 0; i < 30; i++) assert.equal((await demo('loot?total=1m&tax=0&seller=0&players=2', 'pesada')).statusCode, 200);
  assert.equal((await demo('loot?total=1m&tax=0&seller=0&players=2', 'pesada')).statusCode, 429);
  assert.equal((await demo('loot?total=1m&tax=0&seller=0&players=2', 'otra')).statusCode, 200, 'no afecta a las demás visitas');
});

test('/api/public/avatar: solo las fotos de quienes escribieron las reseñas', async (t) => {
  const { reviewSlug } = await import('../utils/reviewAvatars');
  const slugs = reviews.items.map((i) => reviewSlug(i.author));
  assert.equal(new Set(slugs).size, slugs.length, 'dos autores no pueden tener la misma URL');
  for (const s of slugs) assert.match(s, /[a-z0-9]/, 'el autor necesita alguna letra o número para su URL');

  let asked = 0;
  t.mock.method(globalThis, 'fetch', async () => {
    asked++;
    return new Response(new Uint8Array([1, 2, 3]));
  });
  for (let i = 0; i < 2; i++) {
    const r = await call({ method: 'GET', url: `/api/public/avatar/${slugs[0]}` });
    assert.equal(r.statusCode, 200);
    assert.equal(r.headers['content-type'], 'image/webp');
    assert.match(String(r.headers['cache-control']), /max-age=86400/);
  }
  assert.equal(asked, 1, 'la segunda vez sale de la caché');
  assert.equal((await call({ method: 'GET', url: `/api/public/avatar/${slugs[1]}` })).statusCode, 404, 'sin foto propia, la web deja la inicial');
  assert.equal((await call({ method: 'GET', url: `/api/public/avatar/${ADMIN}` })).statusCode, 404, 'no sirve la foto de cualquiera');
});

test('cabeceras de seguridad en todas las respuestas, también en los errores', async () => {
  for (const url of ['/health', '/api/me']) {
    const r = await call({ method: 'GET', url });
    assert.equal(r.headers['x-frame-options'], 'DENY', url);
    assert.equal(r.headers['x-content-type-options'], 'nosniff', url);
    assert.match(String(r.headers['content-security-policy']), /frame-ancestors 'none'/, url);
    assert.match(String(r.headers['strict-transport-security']), /max-age=/, 'PANEL_URL es https');
  }
});

// ---------- Sesión ----------

test('/api/me sin sesión, con cookie sin firmar o con firma falsa: 401', async () => {
  const { session } = login(ADMIN);
  for (const cookie of [undefined, `massup_session=${session.id}`, `massup_session=${session.id}.firmafalsa`]) {
    const r = await call({ method: 'GET', url: '/api/me', as: cookie });
    assert.equal(r.statusCode, 401, String(cookie));
    assert.equal(json(r).error, 'Inicia sesión');
  }
});

test('/api/me: solo los servidores que puede gestionar, primero los que tienen el bot', async () => {
  const { cookie } = login(ADMIN, [
    { id: OTHER_GUILD, name: 'Aaa sin bot', permissions: String(PermissionFlagsBits.ManageGuild) },
    { id: GUILD, name: 'Zzz con bot', permissions: String(PermissionFlagsBits.Administrator) },
    { id: '820000000000000003', name: 'Solo miembro', permissions: '0' },
  ]);
  const r = await call({ method: 'GET', url: '/api/me', as: cookie });
  assert.equal(r.statusCode, 200);
  const body = json(r);
  assert.equal(body.user.id, ADMIN);
  assert.equal(body.user.isOwner, false);
  assert.deepEqual(
    body.guilds.map((g: { id: string; botPresent: boolean }) => [g.id, g.botPresent]),
    [
      [GUILD, true],
      [OTHER_GUILD, false],
    ]
  );
  assert.match(body.guilds[1].inviteUrl, new RegExp(`guild_id=${OTHER_GUILD}`));
  assert.ok(!JSON.stringify(body).includes('token'), 'el token de Discord nunca sale al navegador');
});

test('logout: borra la sesión y la cookie', async () => {
  const { cookie } = login(ADMIN);
  const r = await call({ method: 'POST', url: '/api/logout', as: cookie });
  assert.equal(r.statusCode, 200);
  assert.match(String(r.headers['set-cookie']), /massup_session=;/);
  assert.equal((await call({ method: 'GET', url: '/api/me', as: cookie })).statusCode, 401);
});

// ---------- CSRF ----------

test('CSRF: toda petición que cambia datos sin el Origin del panel se rechaza', async () => {
  const { cookie } = login(ADMIN);
  for (const origin of [null, 'https://evil.test', 'http://panel.test']) {
    const r = await call({ method: 'POST', url: '/api/logout', as: cookie, origin });
    assert.equal(r.statusCode, 403, String(origin));
    assert.equal(json(r).error, 'Origen no permitido');
  }
  const patch = await call({ method: 'PATCH', url: `/api/guilds/${GUILD}/settings`, as: cookie, origin: null, payload: { callerRoleId: ROLE } });
  assert.equal(patch.statusCode, 403);
  assert.equal(C.ConfigManager.getConfig(GUILD).callerRoleId, undefined);
  // La sesión sigue viva: el logout rechazado no la cerró.
  assert.equal((await call({ method: 'GET', url: '/api/me', as: cookie })).statusCode, 200);
});

// ---------- Permisos por servidor ----------

test('servidor: id no válido 400, sin el bot 404, sin Gestionar servidor 403, sin ser miembro 403', async () => {
  const admin = login(ADMIN).cookie;
  assert.equal((await call({ method: 'GET', url: '/api/guilds/abc', as: admin })).statusCode, 400);
  assert.equal((await call({ method: 'GET', url: `/api/guilds/${OTHER_GUILD}`, as: admin })).statusCode, 404);

  const member = await call({ method: 'GET', url: `/api/guilds/${GUILD}`, as: login(MEMBER).cookie });
  assert.equal(member.statusCode, 403);
  assert.equal(json(member).error, 'Necesitas el permiso Gestionar servidor');

  const stranger = await call({ method: 'GET', url: `/api/guilds/${GUILD}`, as: login('520000000000000099').cookie });
  assert.equal(stranger.statusCode, 403);

  assert.equal((await call({ method: 'GET', url: `/api/guilds/${GUILD}` })).statusCode, 401);
});

test('el permiso se comprueba con el servidor real, no con la lista del login', async () => {
  // MEMBER dice en su lista de login que administra el servidor, pero en Discord no tiene el permiso.
  const { cookie } = login(MEMBER, [{ id: GUILD, name: 'Gremio', permissions: String(PermissionFlagsBits.Administrator) }]);
  const r = await call({ method: 'PATCH', url: `/api/guilds/${GUILD}/settings`, as: cookie, payload: { callerRoleId: ROLE } });
  assert.equal(r.statusCode, 403);
});

test('GET servidor: roles sin @everyone ni los de integración, canales de texto y contenidos', async () => {
  const r = await call({ method: 'GET', url: `/api/guilds/${GUILD}`, as: login(ADMIN).cookie });
  assert.equal(r.statusCode, 200);
  const body = json(r);
  assert.equal(body.guild.id, GUILD);
  assert.deepEqual(body.discord.roles.map((x: { id: string }) => x.id), [ROLE]);
  assert.deepEqual(
    body.discord.channels.map((x: { id: string; botCanSend: boolean; pingMissing: string[] }) => [x.id, x.botCanSend, x.pingMissing]),
    [
      [TEXT, true, []],
      [NO_FILES, true, ['Adjuntar archivos']],
      [NEWS, true, []],
      [MUTED, false, ['Enviar mensajes']],
      [NO_MENTION, true, []],
    ]
  );
  assert.deepEqual(body.discord.categories.map((x: { id: string }) => x.id), [CATEGORY]);
  assert.ok(body.contents.length > 0);
  assert.equal(body.plan.tier, 'free');
  assert.equal(body.plan.payments, null, 'sin pasarelas configuradas');
});

// ---------- Ajustes ----------

test('ajustes: guarda roles y canales válidos y los quita con null', async () => {
  const cookie = login(ADMIN).cookie;
  let r = await call({
    method: 'PATCH',
    url: `/api/guilds/${GUILD}/settings`,
    as: cookie,
    payload: { callerRoleId: ROLE, pingTargetChannelId: TEXT, voiceCategoryId: CATEGORY },
  });
  assert.equal(r.statusCode, 200);
  const { alerts, ...settings } = json(r).settings;
  assert.deepEqual(settings, { callerRoleId: ROLE, defaultPingRoleId: null, pingTargetChannelId: TEXT, voiceCategoryId: CATEGORY, pingRoles: {} });
  assert.equal(alerts.mention, 'everyone', 'las alertas salen con los valores por defecto');
  assert.equal(C.ConfigManager.getConfig(GUILD).callerRoleId, ROLE);

  r = await call({ method: 'PATCH', url: `/api/guilds/${GUILD}/settings`, as: cookie, payload: { callerRoleId: null } });
  assert.equal(json(r).settings.callerRoleId, null);
  assert.equal(json(r).settings.pingTargetChannelId, TEXT, 'lo que no se manda no cambia');
});

test('ajustes: rechaza @everyone, canales que no son de texto y datos mal formados', async () => {
  const cookie = login(ADMIN).cookie;
  const cases: [Record<string, unknown>, string][] = [
    [{ callerRoleId: GUILD }, 'Rol no válido'],
    [{ callerRoleId: '830000000000000777' }, 'Rol no válido'],
    [{ pingTargetChannelId: CATEGORY }, 'Canal no válido'],
    [{ voiceCategoryId: TEXT }, 'Categoría no válida'],
  ];
  for (const [payload, error] of cases) {
    const r = await call({ method: 'PATCH', url: `/api/guilds/${GUILD}/settings`, as: cookie, payload });
    assert.equal(r.statusCode, 400, JSON.stringify(payload));
    assert.equal(json(r).error, error);
  }
  const bad = await call({ method: 'PATCH', url: `/api/guilds/${GUILD}/settings`, as: cookie, payload: { callerRoleId: '<@&123>' } });
  assert.equal(bad.statusCode, 400);
  assert.equal(typeof json(bad).error, 'string');
});

test('ajustes: alertas rápidas se guardan, recortan y validan el rol', async () => {
  const cookie = login(ADMIN).cookie;
  const url = `/api/guilds/${GUILD}/settings`;
  let r = await call({
    method: 'PATCH',
    url,
    as: cookie,
    payload: { alerts: { mention: 'role', roleId: ROLE, allowOverride: false, launcherRoleId: ROLE, cooldownSeconds: 90, maxPerHour: 5 } },
  });
  assert.equal(r.statusCode, 200);
  assert.deepEqual(json(r).settings.alerts, {
    enabled: true,
    mention: 'role',
    roleId: ROLE,
    allowOverride: false,
    launcherRoleId: ROLE,
    cooldownSeconds: 90,
    maxPerHour: 5,
    serverCooldownSeconds: 0,
    presets: [],
    presetButtons: true,
    allowCustom: true,
    channelId: null,
    channelIssues: [],
  });
  assert.equal(C.ConfigManager.getConfig(GUILD).alerts?.maxPerHour, 5);

  // Quitar el rol con mención "rol" deja la alerta sin mención en vez de fallar en silencio.
  r = await call({ method: 'PATCH', url, as: cookie, payload: { alerts: { roleId: null } } });
  assert.equal(json(r).settings.alerts.mention, 'none');

  for (const alerts of [{ roleId: GUILD }, { launcherRoleId: '830000000000000777' }]) {
    const bad = await call({ method: 'PATCH', url, as: cookie, payload: { alerts } });
    assert.equal(bad.statusCode, 400, JSON.stringify(alerts));
    assert.equal(json(bad).error, 'Rol de alertas no válido');
  }
  for (const alerts of [{ cooldownSeconds: 99999 }, { maxPerHour: -1 }, { mention: 'todos' }, { otro: true }]) {
    const bad = await call({ method: 'PATCH', url, as: cookie, payload: { alerts } });
    assert.equal(bad.statusCode, 400, JSON.stringify(alerts));
  }
});

test('ajustes: alertas guardadas se validan y respetan el límite del plan', async () => {
  const cookie = login(ADMIN).cookie;
  const url = `/api/guilds/${GUILD}/settings`;
  const p = (label: string, extra: Record<string, unknown> = {}) => ({ label, message: `${label} ya`, mention: 'here', ...extra });
  let r = await call({ method: 'PATCH', url, as: cookie, payload: { alerts: { serverCooldownSeconds: 45, presets: [p('Gank', { emoji: '⚔️' }), p('Rol', { mention: 'role', roleId: ROLE })] } } });
  assert.equal(r.statusCode, 200);
  const a = json(r).settings.alerts;
  assert.equal(a.serverCooldownSeconds, 45);
  assert.equal(a.presets.length, 2);
  assert.equal(a.presets[0].emoji, '⚔️');
  assert.equal(a.presets[0].roleId, null);
  assert.equal(a.presets[1].roleId, ROLE);
  assert.match(a.presets[0].id, /^[a-z0-9]+$/);

  r = await call({ method: 'PATCH', url, as: cookie, payload: { alerts: { presets: [1, 2, 3].map((i) => p(`a${i}`)) } } });
  assert.equal(r.statusCode, 403);
  assert.match(json(r).error, /Tu plan permite 2 alertas/);
  for (const presets of [[p('x', { emoji: 'hola' })], [p('x', { mention: 'role', roleId: GUILD })], [p('x', { message: '  ' })], [{ label: 'x' }]]) {
    const bad = await call({ method: 'PATCH', url, as: cookie, payload: { alerts: { presets } } });
    assert.equal(bad.statusCode, 400, JSON.stringify(presets));
  }
  await call({ method: 'PATCH', url, as: cookie, payload: { alerts: { presets: [], serverCooldownSeconds: 0 } } });
});

test('ajustes: canal general de alertas (gratis) y por tipo (de pago), validados', async () => {
  const cookie = login(ADMIN).cookie;
  const url = `/api/guilds/${GUILD}/settings`;
  const p = (label: string, extra: Record<string, unknown> = {}) => ({ label, message: `${label} ya`, mention: 'none', ...extra });

  // Canal general: gratis, de texto o de anuncios.
  let r = await call({ method: 'PATCH', url, as: cookie, payload: { alerts: { channelId: NEWS, mention: 'everyone' } } });
  assert.equal(r.statusCode, 200);
  assert.equal(json(r).settings.alerts.channelId, NEWS);
  assert.deepEqual(json(r).settings.alerts.channelIssues, []);
  assert.equal(C.ConfigManager.getConfig(GUILD).alerts?.channelId, NEWS);

  // Errores: no existe, no es de texto, sin Enviar mensajes, sin Mencionar a todos con @everyone.
  for (const [channelId, error] of [
    ['840000000000000999', 'El canal de alertas ya no existe (canal general de alertas)'],
    [CATEGORY, '#Voz no es un canal de texto ni de anuncios (canal general de alertas)'],
    [MUTED, 'No puedo enviar mensajes en #mudo (canal general de alertas)'],
    [NO_MENTION, 'Me falta el permiso Mencionar @everyone en #sin-everyone (canal general de alertas)'],
  ]) {
    const bad = await call({ method: 'PATCH', url, as: cookie, payload: { alerts: { channelId } } });
    assert.equal(bad.statusCode, 400, channelId);
    assert.equal(json(bad).error, error);
  }
  assert.equal(C.ConfigManager.getConfig(GUILD).alerts?.channelId, NEWS, 'un canal rechazado no cambia nada');
  // Sin mencionar a nadie no hace falta Mencionar a todos.
  r = await call({ method: 'PATCH', url, as: cookie, payload: { alerts: { channelId: NO_MENTION, mention: 'none' } } });
  assert.equal(r.statusCode, 200);

  // Canal por tipo: de pago. En gratis se rechaza.
  r = await call({ method: 'PATCH', url, as: cookie, payload: { alerts: { presets: [p('Gank', { channelId: TEXT })] } } });
  assert.equal(r.statusCode, 403);
  assert.match(json(r).error, /El canal por tipo de alerta está disponible desde ⚔️ Adepto/);

  const config = C.ConfigManager.getConfig(GUILD);
  config.plan = 'premium';
  config.premiumTier = 'adept';
  config.premiumUntil = Date.now() + 86_400_000;
  C.ConfigManager.saveConfig(config);
  r = await call({ method: 'PATCH', url, as: cookie, payload: { alerts: { presets: [p('Gank', { channelId: TEXT }), p('Def')] } } });
  assert.equal(r.statusCode, 200);
  const [gank, def] = json(r).settings.alerts.presets;
  assert.equal(gank.channelId, TEXT);
  assert.equal(def.channelId, null);
  r = await call({ method: 'PATCH', url, as: cookie, payload: { alerts: { presets: [p('Gank', { channelId: MUTED })] } } });
  assert.equal(r.statusCode, 400);
  assert.equal(json(r).error, 'No puedo enviar mensajes en #mudo (alerta «Gank»)');

  // Un panel antiguo que no manda channelId conserva el canal de la plantilla.
  r = await call({ method: 'PATCH', url, as: cookie, payload: { alerts: { presets: [{ id: gank.id, label: 'Gank', message: 'Gank ya', mention: 'none' }] } } });
  assert.equal(json(r).settings.alerts.presets[0].channelId, TEXT);

  // Si bajan los permisos después de guardar, se avisa en el panel sin impedir guardar otras cosas.
  const saved = C.ConfigManager.getConfig(GUILD);
  saved.alerts!.presets[0].channelId = MUTED;
  C.ConfigManager.saveConfig(saved);
  r = await call({ method: 'PATCH', url, as: cookie, payload: { alerts: { cooldownSeconds: 15 } } });
  assert.equal(r.statusCode, 200);
  assert.deepEqual(json(r).settings.alerts.channelIssues, [{ presetId: gank.id, channelId: MUTED, problem: 'send' }]);

  // Al volver a gratis el canal por tipo se guarda pero no se usa ni se revisa.
  const back = C.ConfigManager.getConfig(GUILD);
  back.plan = 'free';
  delete back.premiumTier;
  delete back.premiumUntil;
  C.ConfigManager.saveConfig(back);
  r = await call({ method: 'PATCH', url, as: cookie, payload: { alerts: { cooldownSeconds: 30 } } });
  assert.equal(json(r).settings.alerts.presets[0].channelId, MUTED);
  assert.deepEqual(json(r).settings.alerts.channelIssues, []);

  await call({ method: 'PATCH', url, as: cookie, payload: { alerts: { presets: [], channelId: null, mention: 'everyone' } } });
  assert.equal(C.ConfigManager.getConfig(GUILD).alerts?.channelId, undefined);
});

test('panel de Callers: guarda textos, frena los extras Premium en gratis y valida', async () => {
  const cookie = login(ADMIN).cookie;
  const url = `/api/guilds/${GUILD}/caller-panel`;
  let r = await call({ method: 'PATCH', url, as: cookie, payload: { title: 'Mesa KOS', createLabel: 'Tirar ping', showPanelLink: false } });
  assert.equal(r.statusCode, 200);
  assert.equal(json(r).callerPanel.title, 'Mesa KOS');
  assert.equal(json(r).callerPanel.showPanelLink, false);
  assert.deepEqual(json(r).callerPanel.posted, []);

  r = await call({ method: 'PATCH', url, as: cookie, payload: { color: '#FF0000' } });
  assert.equal(r.statusCode, 403);
  for (const payload of [{ imageUrl: 'http://x.test/a.png' }, { createEmoji: 'hola' }, { title: 'x'.repeat(600) }, { otro: 1 }]) {
    const bad = await call({ method: 'PATCH', url, as: cookie, payload });
    assert.equal(bad.statusCode, 400, JSON.stringify(payload));
  }

  const pub = await call({ method: 'POST', url: `${url}/publish`, as: cookie, payload: { channelId: TEXT } });
  assert.equal(pub.statusCode, 400, 'el cliente falso no tiene canales que publicar');
  const del = await call({ method: 'DELETE', url: `${url}/posted/123456789012345678`, as: cookie });
  assert.equal(del.statusCode, 404);
});

test('panel de Callers: guardar ajustes vuelve a dibujar los publicados y olvida los que ya no existen', async () => {
  const cookie = login(ADMIN).cookie;
  const config = C.ConfigManager.getConfig(GUILD);
  config.callerPanel = { ...(config.callerPanel ?? ({} as never)), posted: [{ channelId: TEXT, messageId: '123456789012345678' }] };
  C.ConfigManager.saveConfig(config);
  const r = await call({ method: 'PATCH', url: `/api/guilds/${GUILD}/settings`, as: cookie, payload: { alerts: { cooldownSeconds: 10 } } });
  assert.equal(r.statusCode, 200);
  assert.equal(json(r).callerPanel.posted.length, 1, 'se actualiza después de responder');
  await new Promise((res) => setTimeout(res, 3300));
  assert.deepEqual(C.ConfigManager.getConfig(GUILD).callerPanel?.posted, [], 'el canal no existe en el cliente falso: se olvida');
});

// ---------- Contenidos y plan ----------

test('contenidos: límite del plan gratis, el último no se borra y uno inexistente da 404', async () => {
  const cookie = login(ADMIN).cookie;
  const config = C.ConfigManager.getConfig(GUILD);
  const original = config.contentTypes;
  try {
    config.contentTypes = [original[0]];
    const bad = await call({ method: 'POST', url: `/api/guilds/${GUILD}/contents`, as: cookie, payload: { name: '' } });
    assert.equal(bad.statusCode, 400, 'datos mal formados');

    config.contentTypes = Array.from({ length: 3 }, (_, i) => ({ ...original[0], id: `c${i}` }));
    const full = await call({ method: 'POST', url: `/api/guilds/${GUILD}/contents`, as: cookie, payload: {} });
    assert.equal(full.statusCode, 403);
    assert.match(json(full).error, /Tu plan permite 3 contenidos/);

    const missing = await call({ method: 'PUT', url: `/api/guilds/${GUILD}/contents/no-existe`, as: cookie, payload: {} });
    assert.equal(missing.statusCode, 404);

    config.contentTypes = [original[0]];
    const last = await call({ method: 'DELETE', url: `/api/guilds/${GUILD}/contents/${original[0].id}`, as: cookie });
    assert.equal(last.statusCode, 400);
    assert.equal(json(last).error, 'Debe quedar al menos un contenido');
  } finally {
    config.contentTypes = original;
    C.ConfigManager.saveConfig(config);
  }
});

test('contenidos: los que pasan del límite quedan bloqueados, se pueden borrar y se liberan al hacer sitio', async () => {
  const cookie = login(ADMIN).cookie;
  const config = C.ConfigManager.getConfig(GUILD);
  const original = structuredClone(config.contentTypes);
  try {
    config.contentTypes = Array.from({ length: 5 }, (_, i) => ({ ...original[0], id: `c${i}` }));
    C.ConfigManager.saveConfig(config);
    const denied = await call({ method: 'PUT', url: `/api/guilds/${GUILD}/contents/c3`, as: cookie, payload: {} });
    assert.equal(denied.statusCode, 403);
    assert.match(json(denied).error, /bloqueado/);
    const usable = await call({ method: 'PUT', url: `/api/guilds/${GUILD}/contents/c2`, as: cookie, payload: {} });
    assert.equal(usable.statusCode, 400, 'el tercero no está bloqueado: solo fallan los datos');

    const r = await call({ method: 'DELETE', url: `/api/guilds/${GUILD}/contents/c0`, as: cookie });
    assert.equal(r.statusCode, 200);
    assert.deepEqual(json(r).contents.map((c: { id: string; locked: boolean }) => [c.id, c.locked]), [['c1', false], ['c2', false], ['c3', false], ['c4', true]]);
    const locked = await call({ method: 'DELETE', url: `/api/guilds/${GUILD}/contents/c4`, as: cookie });
    assert.equal(locked.statusCode, 200, 'uno bloqueado se puede borrar');
  } finally {
    const cfg = C.ConfigManager.getConfig(GUILD);
    cfg.contentTypes = original;
    C.ConfigManager.saveConfig(cfg);
  }
});

test('contenidos: se elige cuál queda activo intercambiando uno bloqueado por uno activo', async () => {
  const cookie = login(ADMIN).cookie;
  const config = C.ConfigManager.getConfig(GUILD);
  const original = structuredClone(config.contentTypes);
  const swap = (id: string, replaceId: string) => call({ method: 'POST', url: `/api/guilds/${GUILD}/contents/${id}/activate`, as: cookie, payload: { replaceId } });
  try {
    config.contentTypes = Array.from({ length: 5 }, (_, i) => ({ ...original[0], id: `c${i}` }));
    C.ConfigManager.saveConfig(config);
    const ok = await swap('c4', 'c0');
    assert.equal(ok.statusCode, 200);
    assert.deepEqual(json(ok).contents.map((c: { id: string; locked: boolean }) => [c.id, c.locked]), [['c4', false], ['c1', false], ['c2', false], ['c3', true], ['c0', true]]);
    assert.equal((await swap('c4', 'c1')).statusCode, 400, 'ya estaba activo');
    assert.equal((await swap('c3', 'c0')).statusCode, 400, 'los dos bloqueados');
    assert.equal((await swap('c3', 'nada')).statusCode, 404);
  } finally {
    const cfg = C.ConfigManager.getConfig(GUILD);
    cfg.contentTypes = original;
    C.ConfigManager.saveConfig(cfg);
  }
});

test('tickets: un panel que pasa del límite del plan no se publica', async () => {
  const cookie = login(ADMIN).cookie;
  const config = C.ConfigManager.getConfig(GUILD);
  const original = config.tickets;
  const publish = (id: string) => call({ method: 'POST', url: `/api/guilds/${GUILD}/tickets/panels/${id}/publish`, as: cookie, payload: {} });
  try {
    const type = (id: string) => ({ id, name: id }) as never;
    const panel = (id: string, typeIds: string[]) => ({ id, channelId: TEXT, title: id, description: '', typeIds });
    config.tickets = { albionServer: 'americas', dmUser: false, types: [type('a'), type('b'), type('c')], panels: [panel('p1', ['a']), panel('p2', ['a'])] };
    assert.match(json(await publish('p2')).error, /panel está bloqueado/);
    assert.match(json(await publish('p1')).error, /canal del panel no existe/, 'el primero pasa el límite');
    config.tickets.panels = [panel('p1', ['c'])];
    assert.match(json(await publish('p1')).error, /Todos los tipos/);
  } finally {
    config.tickets = original;
    C.ConfigManager.saveConfig(config);
  }
});

test('contenidos: canal de publicación validado (existe, es de texto y el bot puede publicar) y conservado', async () => {
  const cookie = login(ADMIN).cookie;
  const config = C.ConfigManager.getConfig(GUILD);
  const original = structuredClone(config.contentTypes);
  const first = original[0];
  const body = (channelId?: string | null) => ({
    name: first.name,
    emoji: first.emoji,
    subtitle: first.subtitle,
    accentColor: first.accentColor,
    defaultGearTier: first.defaultGearTier,
    defaultMount: first.defaultMount,
    defaultZone: first.defaultZone,
    roles: first.roles.map((r) => ({ id: r.id, name: r.label.slice(0, 60), emoji: r.emoji, maxSlots: r.maxSlots })),
    ...(channelId !== undefined ? { channelId } : {}),
  });
  const put = (payload: unknown) => call({ method: 'PUT', url: `/api/guilds/${GUILD}/contents/${first.id}`, as: cookie, payload: payload as never });
  const stored = () => C.ConfigManager.getConfig(GUILD).contentTypes.find((c) => c.id === first.id)?.channelId;
  try {
    const cat = await put(body(CATEGORY));
    assert.equal(cat.statusCode, 400, 'una categoría no sirve');
    assert.equal(json(cat).error, 'El canal de publicación no existe o no es de texto ni de anuncios');
    assert.equal((await put(body('840000000000000099'))).statusCode, 400, 'un canal que no existe tampoco');

    const perms = await put(body(NO_FILES));
    assert.equal(perms.statusCode, 400);
    assert.equal(json(perms).error, 'Al bot le faltan permisos en #sin-adjuntos: Adjuntar archivos');
    assert.equal(stored(), undefined, 'no se guardó nada');

    const ok = await put(body(TEXT));
    assert.equal(ok.statusCode, 200);
    assert.equal(stored(), TEXT);
    assert.equal(json(ok).contents.find((c: { id: string }) => c.id === first.id).channelId, TEXT);

    assert.equal((await put(body())).statusCode, 200);
    assert.equal(stored(), TEXT, 'sin channelId en el cuerpo se conserva');

    // Un canal ya guardado no se vuelve a revisar: el panel avisa de los permisos que falten.
    C.ConfigManager.getConfig(GUILD).contentTypes.find((c) => c.id === first.id)!.channelId = NO_FILES;
    assert.equal((await put(body(NO_FILES))).statusCode, 200);

    assert.equal((await put(body(null))).statusCode, 200);
    assert.equal(stored(), undefined, 'null lo quita y se usa el de por defecto');
  } finally {
    config.contentTypes = original;
    C.ConfigManager.saveConfig(config);
  }
});

test('contenidos: rol a mencionar desde el editor del contenido', async () => {
  const cookie = login(ADMIN).cookie;
  const config = C.ConfigManager.getConfig(GUILD);
  const original = structuredClone(config.contentTypes);
  const first = original[0];
  const body = (pingRoleId?: string | null) => ({
    name: first.name,
    emoji: first.emoji,
    subtitle: first.subtitle,
    accentColor: first.accentColor,
    defaultGearTier: first.defaultGearTier,
    defaultMount: first.defaultMount,
    defaultZone: first.defaultZone,
    roles: first.roles.map((r) => ({ id: r.id, name: r.label.slice(0, 60), emoji: r.emoji, maxSlots: r.maxSlots })),
    ...(pingRoleId !== undefined ? { pingRoleId } : {}),
  });
  const put = (payload: unknown) => call({ method: 'PUT', url: `/api/guilds/${GUILD}/contents/${first.id}`, as: cookie, payload: payload as never });
  const stored = () => C.ConfigManager.getConfig(GUILD).pingRoles[first.id];
  try {
    assert.equal((await put(body(GUILD))).statusCode, 400, '@everyone no vale como rol');
    assert.equal((await put(body('840000000000000099'))).statusCode, 400, 'un rol que no existe tampoco');
    assert.equal(stored(), undefined);

    const ok = await put(body(ROLE));
    assert.equal(ok.statusCode, 200);
    assert.equal(stored(), ROLE);
    assert.equal(json(ok).contents.find((c: { id: string }) => c.id === first.id).pingRoleId, ROLE);
    assert.equal(json(ok).settings.pingRoles[first.id], ROLE, 'se ve también en Ajustes');

    assert.equal((await put(body())).statusCode, 200);
    assert.equal(stored(), ROLE, 'sin pingRoleId en el cuerpo se conserva');

    // @everyone y @here van a pingMentions y quitan el rol.
    const everyone = await put(body('everyone'));
    assert.equal(everyone.statusCode, 200);
    assert.equal(stored(), undefined);
    assert.equal(C.ConfigManager.getConfig(GUILD).pingMentions?.[first.id], 'everyone');
    assert.equal(json(everyone).contents.find((c: { id: string }) => c.id === first.id).pingRoleId, 'everyone');
    assert.equal(json(everyone).settings.pingRoles[first.id], 'everyone');
    assert.equal((await put(body('here'))).statusCode, 200);
    assert.equal(C.ConfigManager.getConfig(GUILD).pingMentions?.[first.id], 'here');
    assert.equal((await put(body(ROLE))).statusCode, 200);
    assert.equal(stored(), ROLE);
    assert.equal(C.ConfigManager.getConfig(GUILD).pingMentions?.[first.id], undefined, 'un rol quita el @here');
    assert.equal((await put(body('todos'))).statusCode, 400);

    // Desde Ajustes también.
    const s = await call({ method: 'PATCH', url: `/api/guilds/${GUILD}/settings`, as: cookie, payload: { pingRoles: { [first.id]: 'here' } } });
    assert.equal(s.statusCode, 200);
    assert.equal(json(s).settings.pingRoles[first.id], 'here');
    assert.equal(stored(), undefined);

    assert.equal((await put(body(null))).statusCode, 200);
    assert.equal(stored(), undefined, 'null lo quita y se usa el aviso por defecto');
    assert.equal(C.ConfigManager.getConfig(GUILD).pingMentions?.[first.id], undefined);
  } finally {
    config.contentTypes = original;
    delete C.ConfigManager.getConfig(GUILD).pingRoles[first.id];
    delete C.ConfigManager.getConfig(GUILD).pingMentions?.[first.id];
    C.ConfigManager.saveConfig(config);
  }
});
test('contenidos: restablecer conserva el canal de los contenidos que siguen existiendo', async () => {
  const cookie = login(ADMIN).cookie;
  const config = C.ConfigManager.getConfig(GUILD);
  const original = structuredClone(config.contentTypes);
  try {
    const keep = original[0].id;
    config.contentTypes = [{ ...original[0], channelId: TEXT }, { ...original[0], id: 'propio', name: 'Propio', channelId: TEXT }];
    C.ConfigManager.saveConfig(config);
    const r = await call({ method: 'POST', url: `/api/guilds/${GUILD}/contents/reset`, as: cookie });
    assert.equal(r.statusCode, 200);
    const after = C.ConfigManager.getConfig(GUILD).contentTypes;
    assert.equal(after.find((c) => c.id === keep)?.channelId, TEXT);
    assert.equal(after.some((c) => c.id === 'propio'), false, 'los propios se borran');
    assert.equal(after.filter((c) => c.channelId).length, 1, 'los demás quedan con el canal por defecto');
  } finally {
    const cfg = C.ConfigManager.getConfig(GUILD);
    cfg.contentTypes = original;
    C.ConfigManager.saveConfig(cfg);
  }
});

test('la marca personalizada es Premium: en el plan gratis da 403 y no cambia nada', async () => {
  const before = C.ConfigManager.getConfig(GUILD).guildName;
  const r = await call({ method: 'PATCH', url: `/api/guilds/${GUILD}/branding`, as: login(ADMIN).cookie, payload: { guildName: 'Hackers' } });
  assert.equal(r.statusCode, 403);
  assert.equal(json(r).error, 'Disponible desde ⚔️ Adepto');
  assert.equal(C.ConfigManager.getConfig(GUILD).guildName, before);
});

// ---------- Dueño del bot ----------

test('rutas de administración: solo el dueño del bot', async () => {
  const denied = await call({ method: 'GET', url: '/api/admin/overview', as: login(ADMIN).cookie });
  assert.equal(denied.statusCode, 403);
  assert.equal(json(denied).error, 'Solo el dueño del bot');
  const plan = await call({ method: 'POST', url: `/api/admin/guilds/${GUILD}/plan`, as: login(ADMIN).cookie, payload: { action: 'grant', days: 30 } });
  assert.equal(plan.statusCode, 403);
  assert.equal(C.ConfigManager.getConfig(GUILD).premiumUntil, undefined);

  const ok = await call({ method: 'GET', url: '/api/admin/overview', as: login(OWNER).cookie });
  assert.equal(ok.statusCode, 200);
  assert.equal(typeof json(ok).stats.guilds, 'number');
  assert.equal(json(await call({ method: 'GET', url: '/api/me', as: login(OWNER).cookie })).user.isOwner, true);
});

test('el catálogo de ítems y las plantillas por defecto piden sesión', async () => {
  assert.equal((await call({ method: 'GET', url: '/api/items' })).statusCode, 401);
  assert.equal((await call({ method: 'GET', url: '/api/default-contents' })).statusCode, 401);
  const r = await call({ method: 'GET', url: '/api/items', as: login(ADMIN).cookie });
  assert.equal(r.statusCode, 200);
  assert.ok(Array.isArray(json(r)) && json(r).length > 100);
});

// ---------- Login con Discord ----------

test('/auth/login guarda un state firmado y redirige a Discord con ese state', async () => {
  const r = await call({ method: 'GET', url: '/auth/login' });
  assert.equal(r.statusCode, 302);
  const url = new URL(String(r.headers.location));
  assert.equal(url.host, 'discord.com');
  assert.equal(url.searchParams.get('client_id'), ENV.CLIENT_ID);
  assert.equal(url.searchParams.get('redirect_uri'), `${ORIGIN}/auth/callback`);
  const state = url.searchParams.get('state');
  assert.ok(state && state.length >= 24);
  const cookie = String(r.headers['set-cookie']);
  assert.match(cookie, /massup_oauth_state=/);
  assert.match(cookie, /HttpOnly/);
  assert.match(cookie, /Path=\/auth/);
});

test('/auth/callback sin state, con state distinto o sin firmar vuelve al panel con error', async () => {
  const login = await call({ method: 'GET', url: '/auth/login' });
  const state = new URL(String(login.headers.location)).searchParams.get('state')!;
  const stateCookie = String(login.headers['set-cookie']).split(';')[0];
  const cases = [
    { url: '/auth/callback?code=abc' },
    { url: `/auth/callback?code=abc&state=${state}` },
    { url: '/auth/callback?code=abc&state=otro', headers: { cookie: stateCookie } },
    { url: `/auth/callback?code=abc&state=${state}`, headers: { cookie: `massup_oauth_state=${state}` } },
  ];
  for (const c of cases) {
    const r = await call({ method: 'GET', ...c });
    assert.equal(r.statusCode, 302, c.url);
    assert.equal(r.headers.location, '/?error=login');
    assert.ok(!String(r.headers['set-cookie']).includes('massup_session=') || String(r.headers['set-cookie']).includes('massup_session=;'));
  }
});

// ---------- Webhooks ----------

test('webhooks de votos: 404 sin secreto configurado, 401 con la clave mala', async () => {
  assert.equal((await call({ method: 'POST', url: '/webhooks/topgg', payload: { user: MEMBER, type: 'upvote' } })).statusCode, 404);
  process.env.TOPGG_WEBHOOK_SECRET = 'clave-topgg';
  try {
    const bad = await call({ method: 'POST', url: '/webhooks/topgg', headers: { authorization: 'otra' }, payload: { user: MEMBER, type: 'upvote' } });
    assert.equal(bad.statusCode, 401);
    const none = await call({ method: 'POST', url: '/webhooks/topgg', payload: { user: MEMBER, type: 'upvote' } });
    assert.equal(none.statusCode, 401);
    const test = await call({ method: 'POST', url: '/webhooks/topgg', headers: { authorization: 'clave-topgg' }, payload: { user: MEMBER, type: 'test' } });
    assert.equal(test.statusCode, 200);
  } finally {
    delete process.env.TOPGG_WEBHOOK_SECRET;
  }
});

test('webhook de Polar: 404 desactivado, 401 con firma inválida y 202 con un evento que no se usa', async () => {
  const off = await call({ method: 'POST', url: '/webhooks/polar', origin: null, payload: {} });
  assert.equal(off.statusCode, 404);
  process.env.POLAR_ACCESS_TOKEN = 'tok';
  process.env.POLAR_PRODUCT_ID = 'prod';
  process.env.POLAR_WEBHOOK_SECRET = 'polar_whs_test';
  try {
    const body = JSON.stringify({ type: 'customer.created', data: { id: 'aaaaaaaa-1111' } });
    const ts = String(Math.floor(Date.now() / 1000));
    const sign = (secret: string) => `v1,${createHmac('sha256', Buffer.from(secret, 'utf8')).update(`msg_1.${ts}.${body}`).digest('base64')}`;
    const send = (signature: string) =>
      app.inject({
        method: 'POST',
        url: '/webhooks/polar',
        headers: { 'content-type': 'application/json', 'webhook-id': 'msg_1', 'webhook-timestamp': ts, 'webhook-signature': signature },
        payload: body,
      });
    assert.equal((await send(sign('otro'))).statusCode, 401);
    assert.equal((await send(sign('polar_whs_test'))).statusCode, 202);
  } finally {
    delete process.env.POLAR_ACCESS_TOKEN;
    delete process.env.POLAR_PRODUCT_ID;
    delete process.env.POLAR_WEBHOOK_SECRET;
  }
});

test('webhook de Mercado Pago: 404 con los pagos desactivados; no pasa por el CSRF de /api', async () => {
  const r = await call({ method: 'POST', url: '/webhooks/mercadopago?type=payment&data.id=1', origin: null, payload: {} });
  assert.equal(r.statusCode, 404);
  assert.equal(r.body, 'pagos desactivados');
});

test('/invitar/<origen> lleva a Discord, cuenta el clic y no cuenta a los robots', async () => {
  const go = (o: string, ua = 'Mozilla/5.0') => app.inject({ url: `/invitar/${o}`, headers: { 'user-agent': ua } });
  for (const r of [await go('tiktok'), await go('tiktok', 'Discordbot/2.0'), await go('NO_VALIDO')]) {
    assert.equal(r.statusCode, 302);
    assert.match(String(r.headers.location), /^https:\/\/discord\.com\/oauth2\/authorize\?/);
  }
  const days = Object.values((await import('../utils/docStore')).readDoc<{ days: Record<string, { clicks: object }> }>('crecimiento')!.days);
  assert.deepEqual(days[0].clicks, { tiktok: 1 });
});

test('Mercado Pago: el cobro sin orden, el importe distinto y el pago doble llegan a las alertas una vez', async () => {
  const M = await import('../utils/memberships');
  const realFetch = globalThis.fetch;
  const realError = console.error;
  const alerts: string[] = [];
  const payments: Record<string, object> = {};
  const saved = process.env.ALERT_WEBHOOK_URL;
  process.env.MP_ACCESS_TOKEN = 'TEST-x';
  console.error = (...a: unknown[]) => void alerts.push(a.map(String).join(' '));
  globalThis.fetch = (async (url: string) => {
    const id = /\/v1\/payments\/(\d+)$/.exec(String(url))?.[1];
    return new Response(JSON.stringify(id ? payments[id] : {}), { status: id && payments[id] ? 200 : 404 });
  }) as typeof fetch;
  const pay = (id: number, invoice: string, amount: number, extra: object = {}) => {
    payments[id] = { id, status: 'approved', external_reference: invoice, transaction_amount: amount, currency_id: 'COP', live_mode: true, ...extra };
    return call({ method: 'POST', url: `/webhooks/mercadopago?type=payment&data.id=${id}`, origin: null, payload: {} });
  };
  try {
    const o = M.createOrder({ guildId: '820000000000000077', userId: ADMIN, packageId: '1m', days: 30, amount: 15000, currency: 'COP', test: true, provider: 'mercadopago' });
    for (let i = 0; i < 2; i++) {
      await pay(1, 'MU-000000000000', 15000);
      await pay(2, o.invoice, 100);
      await pay(3, o.invoice, 15000);
      await pay(4, o.invoice, 15000);
      await pay(3, o.invoice, 15000, { transaction_amount_refunded: 5000 });
      await pay(5, 'factura-de-otra-cosa', 9);
    }
    for (const what of ['cobro sin orden', 'importe que no cuadra', 'pago doble', 'reembolso parcial']) {
      assert.equal(alerts.filter((a) => a.includes(what)).length, 1, `${what}: ${alerts.join('\n')}`);
    }
    assert.equal(alerts.length, 4, alerts.join('\n'));
    assert.equal(M.getOrder(o.invoice)?.paymentRef, '3');
  } finally {
    globalThis.fetch = realFetch;
    console.error = realError;
    delete process.env.MP_ACCESS_TOKEN;
    if (saved) process.env.ALERT_WEBHOOK_URL = saved;
  }
});
