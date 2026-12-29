/** Publicación de un ping: el límite del plan con dos Callers a la vez y nada huérfano si falla el envío. */
import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'fs';
import os from 'os';
import path from 'path';
import { ChannelType } from 'discord.js';
import type { ActivePing, GuildConfig } from '../../types/ping';

const originalCwd = process.cwd();
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'massup-launch-'));
let L: typeof import('./launch');
let C: typeof import('../../utils/configManager');
let P: typeof import('../../utils/pingSweeper');
let max = 0;

before(async () => {
  process.chdir(tmp);
  L = await import('./launch');
  C = await import('../../utils/configManager');
  P = await import('../../utils/pingSweeper');
  max = (await import('../../utils/plans')).getLimits(C.ConfigManager.getConfig('710000000000000001', 'G')).maxActivePings;
});
after(async () => {
  (await import('../../utils/db')).closeDb();
  process.chdir(originalCwd);
  fs.rmSync(tmp, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
});

const TEXT = '710000000000000090';
const pause = () => new Promise((r) => setTimeout(r, 15));
const all = { has: () => true };

/** Servidor falso con un canal de texto; send puede fallar. */
function fakeGuild(id: string, send: () => Promise<unknown>) {
  const voices = new Set<string>();
  let sent = 0;
  let n = 0;
  const text = {
    id: TEXT, type: ChannelType.GuildText, parentId: null, name: 'pings', isTextBased: () => true, permissionsFor: () => all,
    send: async () => { await pause(); await send(); sent++; return { id: `71000000000000008${sent}`, url: 'https://discord.test/m', startThread: async () => { throw new Error('sin hilos'); }, edit: async () => {} }; },
  };
  const me = { id: '9', permissions: all };
  const guild = {
    id, name: 'G', iconURL: () => null,
    members: { me, fetch: async () => ({ id: '1' }) },
    channels: {
      cache: new Map(),
      fetch: async (c: string) => (c === TEXT ? text : voices.has(c) ? { id: c, isThread: () => false, delete: async () => void voices.delete(c) } : null),
      create: async () => { await pause(); const v = `7100000000000000${70 + ++n}`; voices.add(v); return { id: v }; },
    },
  };
  return { guild, voices, sent: () => sent };
}

function click(guild: unknown, config: GuildConfig, userId: string) {
  const replies: string[] = [];
  const say = async (a: { content?: string }) => void replies.push(a?.content ?? '');
  const i = {
    user: { id: userId, displayAvatarURL: () => 'https://cdn.example/a.png' }, guild, guildId: config.guildId, channelId: TEXT,
    memberPermissions: all, member: { roles: [] },
    reply: say, editReply: say, followUp: say, update: say, deferUpdate: async () => {},
  };
  return { replies, run: () => L.launchOfficialPing(i as never, config, `Caller ${userId.slice(-1)}`) };
}
const open = (id: string, extra: Partial<ActivePing> = {}) =>
  C.ConfigManager.savePing(id, { id: `x${Math.random()}`, status: 'OPEN', messageId: '1', channelId: TEXT, startTimeUnix: Date.now() / 1000 + 3600, createdAt: Date.now(), ...extra } as ActivePing);

test('dos Callers a la vez no pasan del límite de pings abiertos', async () => {
  const id = '710000000000000002';
  const config = C.ConfigManager.getConfig(id, 'G');
  for (let i = 1; i < max; i++) open(id);
  const g = fakeGuild(id, async () => {});
  const [a, b] = [click(g.guild, config, '710000000000000011'), click(g.guild, config, '710000000000000012')];
  await Promise.all([a.run(), b.run()]);
  assert.equal(C.ConfigManager.countOpenPings(id), max);
  assert.equal(g.sent(), 1);
  assert.equal(g.voices.size, 1);
  assert.ok([...a.replies, ...b.replies].some((r) => /pings abiertos/.test(r)));
  const saved = Object.values(C.ConfigManager.getActivePings(id)).find((p) => p.callerId);
  assert.ok(saved?.messageId && saved.voiceChannelId);
});

test('si falla el envío no quedan ni la voz ni el ping, y se puede reintentar', async () => {
  const id = '710000000000000003';
  const config = C.ConfigManager.getConfig(id, 'G');
  let fail = true;
  const g = fakeGuild(id, async () => { if (fail) throw new Error('Discord no responde'); });
  await assert.rejects(click(g.guild, config, '710000000000000013').run(), /Discord no responde/);
  assert.equal(g.voices.size, 0);
  assert.equal(C.ConfigManager.countOpenPings(id), 0);
  fail = false;
  await click(g.guild, config, '710000000000000013').run();
  assert.equal(C.ConfigManager.countOpenPings(id), 1);
});

test('la limpieza borra un ping que se quedó a medio publicar por un reinicio, con su voz', async () => {
  const id = '710000000000000004';
  C.ConfigManager.getConfig(id, 'G');
  const g = fakeGuild(id, async () => {});
  g.voices.add('710000000000000071');
  open(id, { messageId: '', voiceChannelId: '710000000000000071', createdAt: Date.now() - 10 * 60_000 });
  open(id, { messageId: '' }); // Se está publicando ahora.
  await P.sweepGuild(g.guild as never);
  assert.equal(C.ConfigManager.countOpenPings(id), 1);
  assert.equal(g.voices.size, 0);
});
