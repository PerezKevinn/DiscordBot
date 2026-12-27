/** Guardado de sesiones: cada «arranque» es un proceso nuevo, porque el módulo guarda el estado en memoria. */
import { after, test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'massup-sessions-'));
after(() => fs.rmSync(tmp, { recursive: true, force: true, maxRetries: 5, retryDelay: 50 }));
const mod = JSON.stringify(path.resolve('src/panel/sessions.ts'));
const tsx = path.resolve('node_modules/tsx/dist/cli.mjs');

function boot(secret: string, body: string): string {
  const code = `const S = require(${mod}); const n = S.openSessionStore(${JSON.stringify(secret)}); ${body}`;
  return execFileSync(process.execPath, [tsx, '-e', code], { cwd: tmp, encoding: 'utf-8', stdio: ['ignore', 'pipe', 'ignore'] }).trim();
}
const create = (exp: string) =>
  `const s = S.createSession({ userId: '42', username: 'nyx', globalName: null, avatar: null, accessToken: 'TOKEN-SECRETO', tokenExpiresAt: ${exp}, guilds: [], guildsFetchedAt: 0 }); console.log(s.id);`;

test('la sesión sobrevive a un reinicio, cifrada y sin el token de Discord', () => {
  const id = boot('a'.repeat(40), create('Date.now() + 3600000'));
  const raw = fs.readFileSync(path.join(tmp, 'data/cache/panel-sessions.bin')).toString('latin1');
  for (const secret of ['TOKEN-SECRETO', 'nyx', id]) assert.ok(!raw.includes(secret));
  const s = JSON.parse(boot('a'.repeat(40), `console.log(JSON.stringify(S.getSession(${JSON.stringify(id)})));`));
  assert.equal(s.userId, '42');
  assert.equal(s.accessToken, '');

  assert.equal(boot('b'.repeat(40), 'console.log(n)'), '0', 'con otra clave no se recupera nada');

  boot('a'.repeat(40), `S.destroySession(${JSON.stringify(id)});`);
  assert.equal(boot('a'.repeat(40), 'console.log(n)'), '0', 'cerrar sesión la borra también del disco');
});

test('una sesión caducada no se recupera', () => {
  boot('c'.repeat(40), create('Date.now() - 1'));
  assert.equal(boot('c'.repeat(40), 'console.log(n)'), '0');
});
