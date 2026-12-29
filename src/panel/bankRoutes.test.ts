/**
 * Tests de las rutas del banco en el panel (con app.inject, sin abrir puertos): permisos, depósitos
 * y ajustes, pagar o rechazar retiros (también dos veces a la vez), pago de regears en plata y
 * devolución del recargo del loot al borrar un reparto. Discord se sustituye por un cliente falso
 * y los datos van a una carpeta temporal para no tocar data/.
 */
import { after, before, beforeEach, test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'fs';
import os from 'os';
import path from 'path';
import type { Client } from 'discord.js';
import type { FastifyInstance } from 'fastify';
import type { GuildConfig } from '../types/ping';

const originalCwd = process.cwd();
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'massup-panel-bank-'));
const PANEL_URL = 'http://panel.test';

let B: typeof import('../utils/bank');
let C: typeof import('../utils/configManager');
let R: typeof import('../utils/regear');
let L: typeof import('../utils/loot');
let app: FastifyInstance;
let adminCookie: string;
let memberCookie: string;

const GID = '700000000000000001';
const ADMIN = '700000000000000010';
const MEMBER = '700000000000000020';
const ANA = '700000000000000030';

/** Mensajes privados que el bot "envió". */
const dms: { userId: string; content: string }[] = [];

function fakeMember(id: string, name: string, manager: boolean) {
  return {
    id,
    displayName: name,
    user: { id, bot: false, username: name.toLowerCase() },
    permissions: { has: () => manager },
    displayAvatarURL: () => null,
  };
}

const members = new Map([
  [ADMIN, fakeMember(ADMIN, 'Admin', true)],
  [MEMBER, fakeMember(MEMBER, 'Miembro', false)],
  [ANA, fakeMember(ANA, 'Ana', false)],
]);

const fakeGuild = {
  id: GID,
  name: 'Gremio',
  members: {
    cache: members,
    me: null,
    fetch: async (id: string) => {
      const m = members.get(id);
      if (!m) throw new Error('Unknown Member');
      return m;
    },
  },
  roles: { cache: new Map() },
  channels: { cache: new Map() },
};

const fakeClient = {
  guilds: { cache: new Map([[GID, fakeGuild]]) },
  channels: { fetch: async () => null },
  users: {
    send: async (userId: string, msg: { content: string }) => {
      dms.push({ userId, content: msg.content });
    },
  },
  isReady: () => true,
} as unknown as Client;

before(async () => {
  process.chdir(tmp);
  process.env.PANEL_URL = PANEL_URL;
  process.env.DISCORD_CLIENT_SECRET = 'secreto-de-prueba';
  process.env.SESSION_SECRET = 'x'.repeat(40);
  process.env.CLIENT_ID = '700000000000000999';
  B = await import('../utils/bank');
  C = await import('../utils/configManager');
  R = await import('../utils/regear');
  L = await import('../utils/loot');
  const S = await import('./sessions');
  const { buildPanel } = await import('./server');
  const built = await buildPanel(fakeClient);
  assert.ok(built, 'el panel tiene que montarse con las variables de prueba');
  app = built.app;
  await app.ready();
  const cookieFor = (userId: string) => {
    const s = S.createSession({
      userId,
      username: 'test',
      globalName: null,
      avatar: null,
      accessToken: 'token',
      tokenExpiresAt: Date.now() + 3_600_000,
      guilds: [],
      guildsFetchedAt: Date.now(),
    });
    return `${S.SESSION_COOKIE}=${encodeURIComponent(app.signCookie(s.id))}`;
  };
  adminCookie = cookieFor(ADMIN);
  memberCookie = cookieFor(MEMBER);
});

after(async () => {
  await app?.close();
  (await import('../utils/db')).closeDb(); // Windows no deja borrar la carpeta con la base abierta.
  process.chdir(originalCwd);
  fs.rmSync(tmp, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
});

/** Cada test empieza con el banco y los regears del servidor vacíos, sin Premium. */
let config: GuildConfig;
beforeEach(() => {
  B.purgeBank(GID);
  R.purgeRegears(GID);
  config = C.ConfigManager.getConfig(GID, 'Gremio');
  config.plan = 'free';
  delete config.bank;
  dms.length = 0;
});

function call(method: 'GET' | 'POST' | 'PATCH' | 'DELETE', url: string, body?: unknown, cookie = adminCookie) {
  return app.inject({
    method,
    url: `/api/guilds/${GID}${url}`,
    headers: { cookie, origin: PANEL_URL },
    ...(body === undefined ? {} : { payload: body as object }),
  });
}

const withdraw = (id: string, action: 'paid' | 'rejected', reason?: string) => call('POST', `/bank/withdrawals/${id}`, reason ? { action, reason } : { action });

test('el banco del panel pide sesión, Gestionar servidor y el origen del panel', async () => {
  const anon = await app.inject({ method: 'GET', url: `/api/guilds/${GID}/bank` });
  assert.equal(anon.statusCode, 401);
  const member = await call('GET', '/bank', undefined, memberCookie);
  assert.equal(member.statusCode, 403);
  // Sin el origen del panel no se aceptan cambios (CSRF).
  const csrf = await app.inject({
    method: 'POST',
    url: `/api/guilds/${GID}/bank/moves`,
    headers: { cookie: adminCookie, origin: 'https://evil.test' },
    payload: { kind: 'treasury', amount: 1000 },
  });
  assert.equal(csrf.statusCode, 403);
  assert.equal(B.treasuryOf(GID), 0);
  const ok = await call('GET', '/bank');
  assert.equal(ok.statusCode, 200);
  assert.equal(ok.json().totals.treasury, 0);
});

test('depósito, ajuste, loot y tesorería desde el panel', async () => {
  let res = await call('POST', '/bank/moves', { kind: 'deposit', userId: ANA, amount: 1_000_000, note: 'trade' });
  assert.equal(res.statusCode, 200);
  res = await call('POST', '/bank/moves', { kind: 'adjust', userId: ANA, amount: 250_000 });
  res = await call('POST', '/bank/moves', { kind: 'loot', userId: ANA, amount: 4_000_000, note: 'ZvZ' });
  assert.equal(res.statusCode, 200);
  res = await call('POST', '/bank/moves', { kind: 'treasury', amount: 3_000_000 });
  const body = res.json();
  // El loot no toca la tesorería.
  assert.equal(body.totals.treasury, 3_000_000);
  assert.deepEqual([body.totals.silver, body.totals.loot], [1_250_000, 4_000_000]);
  assert.deepEqual(
    body.accounts.map((a: { name: string; silver: number; loot: number }) => [a.name, a.silver, a.loot]),
    [['Ana', 1_250_000, 4_000_000]]
  );
  assert.equal(body.history.find((t: { kind: string }) => t.kind === 'loot').deltas[0].loot, 4_000_000);
  res = await call('POST', '/bank/moves', { kind: 'loot', userId: ANA, amount: -5_000_000 });
  assert.equal(res.statusCode, 400);
  assert.match(res.json().error, /No se puede quitar tanto: tiene 4\.000\.000|No se puede quitar tanto/);
  // Quitar más de lo que tiene: 400 con el mensaje del banco y nada cambia.
  res = await call('POST', '/bank/moves', { kind: 'adjust', userId: ANA, amount: -2_000_000 });
  assert.equal(res.statusCode, 400);
  assert.match(res.json().error, /No se puede quitar/);
  assert.equal(B.balanceOf(GID, ANA).silver, 1_250_000);
  // Usuarios que no están en el servidor y cantidades fuera de rango.
  res = await call('POST', '/bank/moves', { kind: 'deposit', userId: '700000000000000099', amount: 10 });
  assert.equal(res.statusCode, 400);
  res = await call('POST', '/bank/moves', { kind: 'deposit', userId: ANA, amount: B.MAX_AMOUNT + 1 });
  assert.equal(res.statusCode, 400);
  res = await call('POST', '/bank/moves', { kind: 'deposit', amount: 10 });
  assert.equal(res.statusCode, 400);
});

test('no se puede pedir un retiro mayor que el saldo disponible', () => {
  B.deposit(config, ANA, 'Ana', 1000, ADMIN);
  assert.throws(() => B.requestWithdrawal(config, ANA, 'Ana', 1001), /tanta plata/);
  B.requestWithdrawal(config, ANA, 'Ana', 600);
  // Lo retenido cuenta: solo quedan 400 disponibles.
  assert.throws(() => B.requestWithdrawal(config, ANA, 'Ana', 401), /tanta plata/);
  B.requestWithdrawal(config, ANA, 'Ana', 400);
  assert.equal(B.balanceOf(GID, ANA).available.silver, 0);
});

test('pagar un retiro desde el panel: descuenta saldo y tesorería, avisa al miembro y no se paga dos veces', async () => {
  B.deposit(config, ANA, 'Ana', 1000, ADMIN);
  B.treasuryMove(config, 5000, ADMIN);
  const r = B.requestWithdrawal(config, ANA, 'Ana', 700);
  assert.equal((await call('GET', '/bank')).json().withdrawals.length, 1);

  const first = await withdraw(r.id, 'paid');
  assert.equal(first.statusCode, 200);
  assert.equal(first.json().withdrawals.length, 0);
  assert.equal(B.balanceOf(GID, ANA).total, 300);
  assert.equal(B.treasuryOf(GID), 4300);
  assert.equal(dms.length, 1);
  assert.match(dms[0].content, /te pagaron el retiro/);

  const again = await withdraw(r.id, 'paid');
  assert.equal(again.statusCode, 400);
  assert.match(again.json().error, /ya se resolvió/);
  const reject = await withdraw(r.id, 'rejected', 'tarde');
  assert.equal(reject.statusCode, 400);
  // Nada cambió con los intentos repetidos.
  assert.equal(B.balanceOf(GID, ANA).total, 300);
  assert.equal(B.treasuryOf(GID), 4300);
  assert.equal(B.bankHistory(GID).filter((t) => t.kind === 'withdraw').length, 1);
  assert.equal(dms.length, 1);
});

test('pagar un retiro de loot desde el panel: descuenta el loot, no la tesorería, y avisa de los items', async () => {
  B.lootMove(config, ANA, 'Ana', 2000, ADMIN);
  const r = B.requestWithdrawal(config, ANA, 'Ana', 1500, Date.now(), 'loot');
  const list = (await call('GET', '/bank')).json().withdrawals;
  assert.deepEqual([list.length, list[0].currency], [1, 'loot']);
  // Sin plata en la tesorería se paga igual: el loot se entrega con items.
  const res = await withdraw(r.id, 'paid');
  assert.equal(res.statusCode, 200);
  assert.deepEqual([B.balanceOf(GID, ANA).loot, B.treasuryOf(GID)], [500, 0]);
  assert.match(dms[0].content, /de loot \(en items\)/);
});

test('dos banqueros pagan el mismo retiro a la vez: solo se cobra una vez', async () => {
  B.deposit(config, ANA, 'Ana', 1000, ADMIN);
  B.treasuryMove(config, 5000, ADMIN);
  const r = B.requestWithdrawal(config, ANA, 'Ana', 1000);
  const results = await Promise.all([withdraw(r.id, 'paid'), withdraw(r.id, 'paid'), withdraw(r.id, 'rejected')]);
  assert.deepEqual(results.map((x) => x.statusCode).sort(), [200, 400, 400]);
  assert.equal(B.balanceOf(GID, ANA).total, 0);
  assert.equal(B.treasuryOf(GID), 4000);
});

test('rechazar un retiro desde el panel libera la plata y manda el motivo', async () => {
  B.deposit(config, ANA, 'Ana', 1000, ADMIN);
  const r = B.requestWithdrawal(config, ANA, 'Ana', 800);
  const res = await withdraw(r.id, 'rejected', 'primero paga la deuda');
  assert.equal(res.statusCode, 200);
  assert.deepEqual([B.balanceOf(GID, ANA).total, B.balanceOf(GID, ANA).held.silver], [1000, 0]);
  assert.match(dms[0].content, /Motivo: primero paga la deuda/);
  // Un id que no existe.
  assert.equal((await withdraw('wd-000000000000', 'paid')).statusCode, 400);
});

test('el panel no paga un retiro sin plata en la tesorería ni con el banco desactivado', async () => {
  B.deposit(config, ANA, 'Ana', 1000, ADMIN);
  const r = B.requestWithdrawal(config, ANA, 'Ana', 500);
  let res = await withdraw(r.id, 'paid');
  assert.equal(res.statusCode, 400);
  assert.match(res.json().error, /tesorería no tiene plata suficiente/);
  assert.equal(B.getWithdrawal(GID, r.id)?.status, 'pending');

  B.treasuryMove(config, 1000, ADMIN);
  res = await call('PATCH', '/bank/settings', { enabled: false });
  assert.equal(res.statusCode, 200);
  res = await withdraw(r.id, 'paid');
  assert.equal(res.statusCode, 400);
  assert.match(res.json().error, /desactivado/);
  assert.equal(B.treasuryOf(GID), 1000);
  // Rechazar sí se puede, para no dejar plata retenida.
  res = await withdraw(r.id, 'rejected');
  assert.equal(res.statusCode, 200);
  assert.equal(B.balanceOf(GID, ANA).held.silver, 0);
});

function approvedRegear() {
  const r = R.createRegear(GID, {
    userId: ANA,
    userName: 'Ana',
    server: 'americas',
    playerId: 'p1',
    playerName: 'AnaAO',
    eventId: 123,
    diedAt: Date.now(),
    killerName: 'Enemigo',
    ip: 1300,
    fame: 1000,
    equipment: {},
    warnings: [],
    warnSlots: [],
  } as Parameters<typeof R.createRegear>[1]);
  R.setRegearStatus(GID, r.id, 'approved', ADMIN);
  return r;
}

test('regear en plata desde el panel: abona a la plata una sola vez y queda entregado', async () => {
  config.plan = 'premium';
  const r = approvedRegear();
  let res = await call('POST', `/regear/${r.id}/status`, { status: 'delivered', silver: 2_500_000 });
  assert.equal(res.statusCode, 200);
  assert.equal(B.balanceOf(GID, ANA).silver, 2_500_000);
  assert.equal(R.getRegear(GID, r.id)?.status, 'delivered');
  assert.equal(R.getRegear(GID, r.id)?.paidSilver, 2_500_000);
  const tx = B.bankHistory(GID)[0];
  assert.deepEqual([tx.kind, tx.ref, tx.treasury], ['regear', r.id, 0]);

  // Pagarlo otra vez no abona nada más.
  res = await call('POST', `/regear/${r.id}/status`, { status: 'delivered', silver: 2_500_000 });
  assert.equal(res.statusCode, 400);
  assert.equal(B.balanceOf(GID, ANA).silver, 2_500_000);
  assert.equal(B.bankHistory(GID).filter((t) => t.kind === 'regear').length, 1);
});

test('regear en plata sin Premium o con el banco desactivado: no abona nada y el regear sigue aprobado', async () => {
  const r = approvedRegear();
  let res = await call('POST', `/regear/${r.id}/status`, { status: 'delivered', silver: 1000 });
  assert.equal(res.statusCode, 400);
  assert.match(res.json().error, /desde 🛡️ Maestro/);
  config.plan = 'premium';
  config.bank = { enabled: false };
  res = await call('POST', `/regear/${r.id}/status`, { status: 'delivered', silver: 1000 });
  assert.equal(res.statusCode, 400);
  assert.match(res.json().error, /desactivado/);
  assert.equal(R.getRegear(GID, r.id)?.status, 'approved');
  assert.equal(B.balanceOf(GID, ANA).total, 0);
});

test('borrar un reparto desde el panel devuelve su recargo a la tesorería', async () => {
  config.plan = 'premium';
  const split = L.saveSplit(GID, {
    id: 'ping-1',
    title: 'ZvZ',
    callerId: ADMIN,
    channelId: '700000000000000500',
    at: Date.now(),
    createdBy: ADMIN,
    createdAt: Date.now(),
    total: 10_000_000,
    repairs: 0,
    guildTaxPct: 10,
    sellerPct: 0,
    roundTo: 1,
    members: [
      { userId: ANA, name: 'Ana', paid: false },
      { userId: MEMBER, name: 'Miembro', paid: false },
      { userId: ADMIN, name: 'Admin', paid: false },
    ],
  }).split;
  const guildTotal = L.computeSplit(split, split.members.length).guildTotal;
  B.syncLootTax(config, split, guildTotal, ADMIN);
  // 10 % de recargo y el sobrante del redondeo (9 M / 3 cabe exacto, así que 1 M).
  assert.equal(B.treasuryOf(GID), 1_000_000);

  const res = await call('DELETE', `/loot/splits/${split.id}`);
  assert.equal(res.statusCode, 200);
  assert.equal(B.treasuryOf(GID), 0);
  const tx = B.bankHistory(GID)[0];
  assert.deepEqual([tx.kind, tx.treasury, tx.ref], ['loot_tax', -1_000_000, split.id]);
  // Borrarlo otra vez no devuelve nada más.
  assert.equal((await call('DELETE', `/loot/splits/${split.id}`)).statusCode, 400);
  assert.equal(B.treasuryOf(GID), 0);
});

test('exportar el historial del banco es Premium', async () => {
  B.deposit(config, ANA, 'Ana', 1000, ADMIN);
  assert.equal((await call('GET', '/bank/export.csv')).statusCode, 403);
  config.plan = 'premium';
  const res = await call('GET', '/bank/export.csv');
  assert.equal(res.statusCode, 200);
  assert.match(res.body, /Fecha;Tipo;Miembro;Plata;Loot;Tesorería/);
  assert.match(res.body, /Depósito;Ana;1000;0/);
});
