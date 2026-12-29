/** Revisión de roles de Albion: los miembros se piden a Discord por lotes, sin confundir un fallo con una salida. */
import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'fs';
import os from 'os';
import path from 'path';
import { DiscordAPIError } from 'discord.js';

const originalCwd = process.cwd();
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'massup-sync-'));
const realFetch = globalThis.fetch;
const ROLE = '720000000000000050';
const user = (i: number) => String(720000000000001000n + BigInt(i));
let S: typeof import('./albionSync');
let K: typeof import('./albionLinks');
let C: typeof import('./configManager');

before(async () => {
  process.chdir(tmp);
  globalThis.fetch = (async () => new Response('{}', { status: 404 })) as typeof fetch;
  S = await import('./albionSync');
  K = await import('./albionLinks');
  C = await import('./configManager');
});
after(async () => {
  globalThis.fetch = realFetch;
  (await import('./db')).closeDb();
  process.chdir(originalCwd);
  fs.rmSync(tmp, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
});

/** Servidor con 150 vinculados: el 7 se fue y al 8 Discord no lo devuelve por un fallo. */
async function run(guildId: string, batchFails: boolean) {
  const config = C.ConfigManager.getConfig(guildId, 'G');
  config.albion = { enabled: true, server: 'americas', requireApproval: false, setNickname: false, rules: [], linkedRoleId: ROLE };
  C.ConfigManager.saveConfig(config);
  for (let i = 0; i < 150; i++) {
    K.saveLink(guildId, { userId: user(i), userName: `u${i}`, server: 'americas', playerId: `p${i}`, name: `N${i}`, status: 'verified', createdAt: 1 } as never);
  }
  const given: string[] = [];
  let batches = 0;
  let singles = 0;
  const member = (id: string) => ({ id, roles: { cache: new Map(), add: async () => void given.push(id), remove: async () => {} } });
  const role = { id: ROLE, name: 'Vinculado', position: 1, managed: false, permissions: { has: () => false, any: () => false, bitfield: 0n } };
  const guild = {
    id: guildId,
    roles: { cache: new Map([[ROLE, role]]) },
    members: {
      me: { permissions: { has: () => true }, roles: { highest: { position: 9 } } },
      fetch: async ({ user: u }: { user: string | string[] }) => {
        if (Array.isArray(u)) {
          batches++;
          assert.ok(u.length <= 100, 'Discord admite 100 por petición');
          if (batchFails) throw new Error('timeout');
          return new Map(u.filter((x) => x !== user(7) && x !== user(8)).map((x) => [x, member(x)]));
        }
        singles++;
        if (u === user(7)) throw new DiscordAPIError({ code: 10007, message: 'Unknown Member' }, 10007, 404, 'GET', '', {});
        if (u === user(8)) throw new Error('fallo de red');
        return member(u);
      },
    },
  };
  const summary = await S.syncGuildRoles({ guilds: { cache: new Map([[guildId, guild]]) } } as never, guildId);
  return { summary, given, batches, singles, left: K.listLinks(guildId).length };
}

test('150 vinculados son dos peticiones; solo se consultan sueltos los que faltan', async () => {
  const r = await run('720000000000000001', false);
  assert.deepEqual([r.batches, r.singles], [2, 2]);
  assert.equal(r.given.length, 148);
  assert.equal(r.summary.left, 1);
  assert.equal(r.left, 149, 'el que falló no se da por ido');
});

test('si falla el lote se consulta uno a uno y el resultado es el mismo', async () => {
  const r = await run('720000000000000002', true);
  assert.equal(r.singles, 150);
  assert.equal(r.given.length, 148);
  assert.equal(r.left, 149);
});
