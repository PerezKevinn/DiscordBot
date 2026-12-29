/**
 * Tests del almacenamiento en SQLite de la config y los pings: importación de los JSON antiguos,
 * guardado y relectura, limpieza de pings cerrados, retención y borrado. Se ejecutan en una carpeta
 * temporal para no tocar data/.
 */
import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'fs';
import os from 'os';
import path from 'path';
import type { ActivePing, GuildConfig } from '../types/ping';

const originalCwd = process.cwd();
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'massup-config-'));
let C: typeof import('./configManager');
let D: typeof import('./db');

const OLD = '111111111111111111'; // Servidor con datos en JSON de antes.
const NEW = '222222222222222222';

function ping(id: string, extra: Partial<ActivePing> = {}): ActivePing {
  return { id, status: 'OPEN', createdAt: Date.now(), ...extra } as ActivePing;
}

function writeJson(rel: string, data: unknown) {
  const file = path.join(tmp, 'data', rel);
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, typeof data === 'string' ? data : JSON.stringify(data));
}

before(async () => {
  process.chdir(tmp);
  // Datos como los dejaba la versión con JSON, incluido un archivo dañado.
  writeJson(`guilds/${OLD}.json`, { guildId: OLD, guildName: 'VIEJO', plan: 'premium', contentTypes: [], pingRoles: {} });
  writeJson('guilds/333333333333333333.json', '{ roto');
  writeJson(`pings/${OLD}.json`, { a: ping('a'), b: ping('b', { status: 'CLOSED', closedAt: Date.now() }) });
  console.log = () => {};
  console.warn = () => {};
  C = await import('./configManager');
  D = await import('./db');
});

after(() => {
  D.closeDb();
  process.chdir(originalCwd);
  fs.rmSync(tmp, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
});

const M = () => C.ConfigManager;

test('al primer uso importa los JSON antiguos y archiva las carpetas', () => {
  const config = M().getConfig(OLD);
  assert.equal(config.guildName, 'VIEJO');
  assert.equal(config.plan, 'premium');
  assert.deepEqual(Object.keys(M().getActivePings(OLD)).sort(), ['a', 'b']);
  assert.deepEqual(M().listStoredGuildIds(), [OLD]); // El dañado no entra.

  assert.ok(fs.existsSync(path.join(tmp, 'data', 'massup.db')));
  assert.ok(!fs.existsSync(path.join(tmp, 'data', 'guilds')));
  assert.ok(!fs.existsSync(path.join(tmp, 'data', 'pings')));
  // Los originales, incluido el dañado, se conservan.
  assert.ok(fs.existsSync(path.join(tmp, 'data', 'json-migrado', 'guilds', `${OLD}.json`)));
  assert.ok(fs.existsSync(path.join(tmp, 'data', 'json-migrado', 'guilds', '333333333333333333.json')));
});

test('reimportar no pisa lo que ya está en la base', () => {
  M().saveConfig({ ...M().getConfig(OLD), motto: 'NUEVO' });
  writeJson(`guilds/${OLD}.json`, { guildId: OLD, guildName: 'OTRO', motto: 'VIEJO' });
  const r = M().importJsonFiles();
  assert.equal(r.configs, 0);
  M().evictGuild(OLD);
  assert.equal(M().getConfig(OLD).motto, 'NUEVO');
  assert.ok(fs.existsSync(path.join(tmp, 'data', 'json-migrado')));
});

test('la config nueva se crea con valores por defecto y sobrevive a vaciar la caché', () => {
  const config = M().getConfig(NEW, 'Mi Gremio');
  assert.equal(config.guildName, 'MI GREMIO');
  config.guildTag = 'MG';
  M().saveConfig(config);
  M().evictGuild(NEW);
  D.closeDb(); // Fuerza a releer de la base, no de memoria.
  assert.equal(M().getConfig(NEW).guildTag, 'MG');
  assert.equal(M().peekConfig('999999999999999999'), null);
});

test('savePing guarda cada ping y la limpieza borra solo los cerrados caducados', () => {
  M().savePing(NEW, ping('open'));
  M().savePing(NEW, ping('old', { status: 'CLOSED', closedAt: Date.now() - C.CLOSED_PING_TTL_MS - 1000 }));
  M().evictGuild(NEW);
  // Al cargar se limpia solo: el cerrado caducado ya no está, ni en memoria ni en la base.
  assert.deepEqual(Object.keys(M().getActivePings(NEW)), ['open']);
  M().evictGuild(NEW);
  assert.deepEqual(Object.keys(M().getActivePings(NEW)), ['open']);
  assert.equal(M().countOpenPings(NEW), 1);
});

test('retención: marcar fuera, desmarcar y purgar', () => {
  M().markGuildLeft(NEW, 1234);
  assert.equal(M().peekConfig(NEW)?.leftAt, 1234);
  M().clearGuildLeft(NEW);
  assert.equal(M().peekConfig(NEW)?.leftAt, undefined);

  M().purgeGuild(NEW);
  assert.equal(M().peekConfig(NEW), null);
  assert.ok(!M().listStoredGuildIds().includes(NEW));
  M().evictGuild(NEW);
  assert.deepEqual(M().getActivePings(NEW), {});
});

test('rechaza ids de servidor inválidos', () => {
  assert.throws(() => M().getConfig('../etc'), /guildId inválido/);
  assert.throws(() => M().saveConfig({ guildId: 'x' } as GuildConfig), /guildId inválido/);
});
