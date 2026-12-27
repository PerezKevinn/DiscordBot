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
after(() => {
  process.chdir(cwd);
  fs.rmSync(tmp, { recursive: true, force: true });
});

const GUILD = '123456789012345678';
const OTHER = '223456789012345678';

test('un archivo dañado se aparta entero y se puede borrar por servidor', async () => {
  const { keepDamagedFile, purgeDamagedFiles } = await import('./damagedFiles');
  fs.mkdirSync('data/points', { recursive: true });
  for (const id of [GUILD, OTHER]) {
    fs.writeFileSync(`data/points/${id}.json`, '{"awards":[{"a"');
    keepDamagedFile(path.resolve(`data/points/${id}.json`), 'puntos', new Error('JSON'));
  }
  const files = fs.readdirSync('data/danados');
  assert.equal(files.length, 2);
  assert.equal(fs.readFileSync(path.join('data/danados', files[0]), 'utf-8'), '{"awards":[{"a"');
  purgeDamagedFiles(GUILD);
  assert.deepEqual(fs.readdirSync('data/danados').map((f) => f.includes(OTHER)), [true]);
});

test('sin archivo no hace nada', async () => {
  const { keepDamagedFile } = await import('./damagedFiles');
  const before = fs.readdirSync('data/danados').length;
  keepDamagedFile(path.resolve('data/no-existe.json'), 'x', new Error('ENOENT'));
  assert.equal(fs.readdirSync('data/danados').length, before);
});

test('unos pagos dañados arrancan vacíos pero dejan copia', async () => {
  fs.writeFileSync('data/memberships.json', '{"orders": {');
  const { listOrders } = await import('./memberships');
  assert.deepEqual(listOrders({ limit: 10 }), []);
  assert.ok(fs.readdirSync('data/danados').some((f) => f.startsWith('data-memberships-')));
});
