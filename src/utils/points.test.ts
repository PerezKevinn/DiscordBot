/**
 * Tests de las temporadas de puntos: foto de la clasificación al cerrar, nombres, vuelta a cero y
 * temporadas anteriores de un jugador. Se ejecutan en una carpeta temporal para no tocar data/.
 */
import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'fs';
import os from 'os';
import path from 'path';
import type { ActivePing, GuildConfig } from '../types/ping';

const originalCwd = process.cwd();
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'massup-points-'));
let P: typeof import('./points');
let C: typeof import('./configManager');

before(async () => {
  process.chdir(tmp);
  P = await import('./points');
  C = await import('./configManager');
});

after(async () => {
  (await import('./db')).closeDb(); // Windows no deja borrar la carpeta con la base abierta.
  process.chdir(originalCwd);
  fs.rmSync(tmp, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
});

function premiumGuild(id: string): GuildConfig {
  const config = C.ConfigManager.getConfig(id, 'Gremio');
  config.plan = 'premium';
  return config;
}

let n = 0;
function closedPing(guildId: string, players: Array<[string, string]>, at: number): ActivePing {
  return {
    id: `p${++n}`,
    guildId,
    messageId: '1',
    channelId: '1',
    callerId: '1',
    callerName: 'Caller',
    contentTypeId: 'zvz',
    contentName: 'ZvZ',
    title: `Salida ${n}`,
    departureLocation: '',
    gearTier: '',
    mountRequired: '',
    startTimeUnix: Math.floor(at / 1000),
    timeLabel: '',
    notes: '',
    roles: [{ id: 'r', label: 'DPS', emoji: '⚔️', maxSlots: 0 }],
    roster: { r: players.map(([userId, name]) => ({ userId, username: name, displayName: name, joinedAt: at })) },
    bench: [],
    absent: [],
    status: 'CLOSED',
    createdAt: at,
    closedAt: at,
  } as ActivePing;
}

test('temporadas: foto final, nombres y vuelta a cero', () => {
  const g = premiumGuild('200000000000000001');
  const t0 = Date.now() - 10_000;
  const ping = closedPing(g.guildId, [['11111', 'Ana'], ['22222', 'Bea']], t0);
  P.setActivityAward(g, ping, [{ userId: '11111', name: 'Ana', points: 30 }, { userId: '22222', name: 'Bea', points: 10 }], '1', t0);

  assert.equal(P.currentSeasonName(g.guildId), 'Temporada 1');
  const ended = P.startSeason(g, 'Invierno', t0 + 1000);
  assert.equal(ended.id, 's1');
  assert.equal(ended.name, 'Temporada 1');
  assert.deepEqual(ended.ranking.map((r) => [r.name, r.points, r.rank]), [['Ana', 30, 1], ['Bea', 10, 2]]);
  assert.equal(ended.totalPoints, 40);
  assert.equal(ended.players, 2);

  assert.equal(P.currentSeasonName(g.guildId), 'Invierno');
  assert.deepEqual(P.ranking(g.guildId), [], 'la temporada nueva empieza a cero');

  const ping2 = closedPing(g.guildId, [['22222', 'Bea']], t0 + 2000);
  P.setActivityAward(g, ping2, [{ userId: '22222', name: 'Bea', points: 50 }], '1', t0 + 2000);
  const second = P.startSeason(g, '', t0 + 3000);
  assert.equal(second.id, 's2');
  assert.equal(second.name, 'Invierno');
  assert.equal(P.currentSeasonName(g.guildId), 'Temporada 3', 'sin nombre: Temporada N');

  assert.deepEqual(P.pastSeasons(g.guildId).map((s) => s.id), ['s2', 's1'], 'la más reciente primero');
  assert.equal(P.pastSeason(g.guildId, 's1')?.ranking[0].name, 'Ana');

  const bea = P.playerStats(g.guildId, '22222');
  assert.equal(bea.row, null, 'sin puntos en la temporada actual');
  assert.deepEqual(bea.past, [
    { name: 'Invierno', rank: 1, points: 50 },
    { name: 'Temporada 1', rank: 2, points: 10 },
  ]);
});

test('temporadas: solo Premium', () => {
  const g = C.ConfigManager.getConfig('200000000000000002', 'Gratis');
  assert.throws(() => P.startSeason(g), /desde 🛡️ Maestro/);
});
