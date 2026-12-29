import { after, test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

// Los módulos calculan sus rutas con process.cwd() al cargarse: se cambia antes de importarlos.
const cwd = process.cwd();
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'massup-danados-'));
process.chdir(tmp);
delete process.env.ALERT_WEBHOOK_URL;
after(async () => {
  (await import('./db')).closeDb();
  process.chdir(cwd);
  fs.rmSync(tmp, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
});

const GUILD = '123456789012345678';
const OTHER = '223456789012345678';

test('un documento dañado se aparta entero y se puede borrar por servidor', async () => {
  const { keepDamagedDoc, purgeDamagedFiles } = await import('./damagedFiles');
  const { getDb } = await import('./db');
  const { writeDoc } = await import('./docStore');
  for (const id of [GUILD, OTHER]) {
    writeDoc('points', id, {});
    getDb().prepare("UPDATE documents SET data = ? WHERE namespace = 'points' AND key = ?").run('{"awards":[{"a"', id);
    keepDamagedDoc('points', id, 'puntos', new Error('JSON'));
  }
  const files = fs.readdirSync('data/danados');
  assert.equal(files.length, 2);
  assert.equal(fs.readFileSync(path.join('data/danados', files[0]), 'utf-8'), '{"awards":[{"a"');
  purgeDamagedFiles(GUILD);
  assert.deepEqual(fs.readdirSync('data/danados').map((f) => f.includes(OTHER)), [true]);
});

test('sin documento no hace nada', async () => {
  const { keepDamagedDoc } = await import('./damagedFiles');
  const before = fs.readdirSync('data/danados').length;
  keepDamagedDoc('bank', GUILD, 'x', new Error('vacío'));
  assert.equal(fs.readdirSync('data/danados').length, before);
});

test('unos pagos dañados arrancan vacíos pero dejan copia', async () => {
  const { getDb } = await import('./db');
  const { SINGLE, writeDoc } = await import('./docStore');
  writeDoc('memberships', SINGLE, {});
  getDb().prepare("UPDATE documents SET data = ? WHERE namespace = 'memberships'").run('{"orders": {');
  const { listOrders } = await import('./memberships');
  assert.deepEqual(listOrders({ limit: 10 }), []);
  assert.ok(fs.readdirSync('data/danados').some((f) => f.startsWith('memberships-')));
});

test('al borrar un servidor se van también sus JSON archivados de antes de SQLite', async () => {
  const { purgeArchivedJson } = await import('./damagedFiles');
  const root = 'data/json-migrado';
  fs.mkdirSync(path.join(root, 'albion/links'), { recursive: true });
  for (const f of [`albion/links/${GUILD}.json`, `${GUILD}.json.1700000000000`, `${OTHER}.json`]) fs.writeFileSync(path.join(root, f), '{}');
  purgeArchivedJson(GUILD);
  assert.deepEqual(fs.readdirSync(path.join(root, 'albion/links')), []);
  assert.ok(!fs.existsSync(path.join(root, `${GUILD}.json.1700000000000`)));
  assert.ok(fs.existsSync(path.join(root, `${OTHER}.json`)));
});
