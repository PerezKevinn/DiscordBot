/**
 * Tests de la importación de los JSON antiguos a SQLite (tabla documents) y de que los módulos leen
 * lo importado. Se ejecutan en una carpeta temporal para no tocar data/.
 */
import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'fs';
import os from 'os';
import path from 'path';

const originalCwd = process.cwd();
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'massup-docs-'));
const G = '444444444444444444';
let S: typeof import('./docStore');
let D: typeof import('./db');

function writeJson(rel: string, data: unknown) {
  const file = path.join(tmp, 'data', rel);
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, typeof data === 'string' ? data : JSON.stringify(data));
}

before(async () => {
  process.chdir(tmp);
  // Archivos como los dejaba la versión con JSON.
  writeJson(`points/${G}.json`, { awards: [{ id: 'a1', at: 1, kind: 'manual', entries: [] }] });
  writeJson(`albion/links/${G}.json`, { links: {}, sync: { guildCounts: { X: 3 } } });
  writeJson('memberships.json', { codes: { ABC: { code: 'ABC' } }, history: [], orders: {} });
  writeJson('albion/killfeed.json', { cursors: { k: 5 }, posted: {}, battles: {} });
  writeJson(`loot/${G}.json`, '{ roto');
  writeJson('points/no-es-un-id.json', {});
  console.log = () => {};
  S = await import('./docStore');
  D = await import('./db');
});

after(() => {
  D.closeDb();
  process.chdir(originalCwd);
  fs.rmSync(tmp, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
});

test('importa los JSON antiguos, archiva los originales y salta los dañados', () => {
  const r = S.importLegacyJson();
  assert.equal(r.imported, 4);
  assert.deepEqual(r.skipped, [path.join('loot', `${G}.json`)]);

  assert.equal(S.readDoc<{ awards: unknown[] }>('points', G)?.awards.length, 1);
  assert.deepEqual(S.readDoc<{ sync: { guildCounts: object } }>('albion-links', G)?.sync.guildCounts, { X: 3 });
  assert.ok(S.readDoc<{ codes: object }>('memberships')?.codes);
  assert.equal(S.readDoc<{ cursors: Record<string, number> }>('killfeed')?.cursors.k, 5);
  assert.equal(S.readDoc('loot', G), null);

  const archived = (rel: string) => fs.existsSync(path.join(tmp, 'data', 'json-migrado', rel));
  for (const rel of [`points/${G}.json`, `albion/links/${G}.json`, 'memberships.json', 'albion/killfeed.json', `loot/${G}.json`]) {
    assert.ok(archived(rel), rel);
    assert.ok(!fs.existsSync(path.join(tmp, 'data', rel)), rel);
  }
  // Lo que no tiene nombre de id de servidor no se toca.
  assert.ok(fs.existsSync(path.join(tmp, 'data', 'points', 'no-es-un-id.json')));
  assert.ok(!fs.existsSync(path.join(tmp, 'data', 'albion')));
});

test('reimportar no pisa lo que ya está en la base', () => {
  S.writeDoc('memberships', S.SINGLE, { codes: {}, history: [], orders: {}, nuevo: true });
  writeJson('memberships.json', { codes: { VIEJO: {} } });
  assert.equal(S.importLegacyJson().imported, 0);
  assert.equal(S.readDoc<{ nuevo?: boolean }>('memberships')?.nuevo, true);
  // El segundo original se archiva aparte, sin pisar el primero.
  const files = fs.readdirSync(path.join(tmp, 'data', 'json-migrado')).filter((f) => f.startsWith('memberships.json'));
  assert.equal(files.length, 2);
});

test('los módulos leen lo importado y guardan en la base', async () => {
  const P = await import('./albionLinks');
  assert.deepEqual(P.syncState(G).guildCounts, { X: 3 });
  P.saveSyncState(G, { at: 9 } as Parameters<typeof P.saveSyncState>[1], { Y: 1 });
  P.evictLinks(G);
  assert.deepEqual(P.syncState(G).guildCounts, { X: 3, Y: 1 });
  P.purgeLinks(G);
  assert.equal(S.readDoc('albion-links', G), null);
  assert.deepEqual(S.listDocKeys('points'), [G]);
});
