/** Tests del borrado del mensaje de un ping terminado. Usan una carpeta temporal para no tocar data/. */
import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'fs';
import os from 'os';
import path from 'path';
import type { Guild } from 'discord.js';
import type { ActivePing } from '../types/ping';

const originalCwd = process.cwd();
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'massup-sweeper-'));
let P: typeof import('./pingSweeper');
let C: typeof import('./configManager');

before(async () => {
  process.chdir(tmp);
  P = await import('./pingSweeper');
  C = await import('./configManager');
});

after(async () => {
  (await import('./db')).closeDb(); // Windows no deja borrar la carpeta con la base abierta.
  process.chdir(originalCwd);
  fs.rmSync(tmp, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
});

/** Servidor falso con un ping cancelado cuyo mensaje falla al borrarse con ese código de Discord. */
function setup(guildId: string, code: number, message: string) {
  C.ConfigManager.getConfig(guildId, 'Gremio');
  const now = Date.now();
  const ping = {
    id: 'PING1',
    messageId: '600000000000000001',
    channelId: '600000000000000002',
    status: 'CANCELLED',
    createdAt: now,
    closedAt: now,
    roles: [],
    roster: {},
    bench: [],
    absent: [],
  } as unknown as ActivePing;
  C.ConfigManager.savePing(guildId, ping);
  const state = { deletes: 0 };
  const msg = {
    delete: async () => {
      state.deletes++;
      throw Object.assign(new Error(message), { code });
    },
  };
  const channel = { isTextBased: () => true, messages: { fetch: async () => msg } };
  const guild = { id: guildId, channels: { fetch: async () => channel } } as unknown as Guild;
  return { guild, state };
}

test('mensaje que ya no existe en Discord: se da por borrado, sin aviso ni reintentos', async (t) => {
  const warn = t.mock.method(console, 'warn', () => {});
  const { guild, state } = setup('700000000000000001', 10008, 'Unknown Message');
  await P.sweepGuild(guild);
  await P.sweepGuild(guild);
  assert.equal(state.deletes, 1);
  assert.equal(warn.mock.callCount(), 0);
  assert.equal(C.ConfigManager.getPing(guild.id, 'PING1')?.messageDeleted, true);
});

test('otros errores al borrar (sin permisos): se avisa y se reintenta en la siguiente pasada', async (t) => {
  const warn = t.mock.method(console, 'warn', () => {});
  const { guild, state } = setup('700000000000000002', 50013, 'Missing Permissions');
  await P.sweepGuild(guild);
  await P.sweepGuild(guild);
  assert.equal(state.deletes, 2);
  assert.equal(warn.mock.callCount(), 2);
  assert.ok(!C.ConfigManager.getPing(guild.id, 'PING1')?.messageDeleted);
});
