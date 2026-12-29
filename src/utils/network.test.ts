/**
 * Tests de la red de gremios: limpieza del texto, a quién le llega cada anuncio y la base
 * (anuncios, caducidad, reportes, interesados, vetos y borrado). Usan una carpeta temporal.
 */
import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'fs';
import os from 'os';
import path from 'path';
import type { NetworkPost } from './network';

const originalCwd = process.cwd();
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'massup-net-'));
let N: typeof import('./network');
let D: typeof import('./db');
let H: typeof import('../handlers/networkHandler');

before(async () => {
  process.chdir(tmp);
  N = await import('./network');
  D = await import('./db');
  H = await import('../handlers/networkHandler');
});

after(() => {
  D.closeDb();
  process.chdir(originalCwd);
  fs.rmSync(tmp, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
});

const base = (guildId: string, over: Partial<NetworkPost> = {}) => ({
  guildId,
  guildName: 'Los Lobos [LBS]',
  authorId: '1',
  authorTag: 'lobo',
  kind: 'mercs_wanted' as const,
  server: 'americas' as const,
  message: 'Buscamos 5 healers para ZvZ',
  ...over,
});

test('texto: quita enlaces, invitaciones y menciones', () => {
  const t = N.cleanPostText('Únete discord.gg/abc y mira https://x.com/y @everyone <@123> <@&456>\n\n\n\nfin', 500);
  assert.ok(!/discord\.gg|https?:/.test(t));
  assert.match(t, /\[invitación quitada\]/);
  assert.match(t, /\[enlace quitado\]/);
  assert.ok(!t.includes('@everyone'), 'sin @everyone que avise');
  assert.ok(!/<@/.test(t));
  assert.ok(!t.includes('\n\n\n'));
  assert.equal(N.cleanPostText('x'.repeat(50), 10).length, 10);
});

test('reparto: mismo servidor de Albion, tipos elegidos, con canal y sin veto', () => {
  const post = { guildId: 'A', kind: 'alliance' as const, server: 'europe' as const };
  const ok = { guildId: 'B', server: 'europe' as const, settings: { channelId: 'c' }, banned: false };
  assert.equal(N.shouldReceive(post, ok), true);
  assert.equal(N.shouldReceive(post, { ...ok, server: 'americas' }), false);
  assert.equal(N.shouldReceive(post, { ...ok, settings: {} }), false);
  assert.equal(N.shouldReceive(post, { ...ok, banned: true }), false);
  assert.equal(N.shouldReceive(post, { ...ok, settings: { channelId: 'c', kinds: ['recruit'] } }), false);
  assert.equal(N.shouldReceive(post, { ...ok, settings: { channelId: 'c', kinds: ['recruit', 'alliance'] } }), true);
  assert.deepEqual(N.receivedKinds({ kinds: [] }), N.NETWORK_KINDS);
});

test('anuncios: crear, abiertos, cerrar y caducar', () => {
  const now = 1_000_000;
  const a = N.createPost(base('111'), now);
  const b = N.createPost(base('111', { kind: 'recruit' }), now + 1);
  N.createPost(base('222'), now);
  assert.match(a.id, /^R-[A-Z2-9]{6}$/);
  assert.equal(a.expiresAt, now + N.POST_TTL_MS);
  assert.deepEqual(N.openPostsOf('111', now + 10).map((p) => p.id), [b.id, a.id]);
  assert.equal(N.getPost(a.id)?.message, 'Buscamos 5 healers para ZvZ');

  assert.equal(N.setPostStatus(a.id, 'closed'), true);
  assert.equal(N.setPostStatus(a.id, 'removed'), false, 'ya no estaba abierto');
  assert.deepEqual(N.openPostsOf('111', now + 10).map((p) => p.id), [b.id]);

  const expired = N.takeExpired(now + N.POST_TTL_MS + 5);
  assert.ok(expired.some((p) => p.id === b.id && p.status === 'expired'));
  assert.equal(N.getPost(b.id)?.status, 'expired');
  assert.deepEqual(N.takeExpired(now + N.POST_TTL_MS + 5), [], 'no se caducan dos veces');
});

test('reportes: uno por usuario y cuenta servidores distintos', () => {
  const p = N.createPost(base('333'));
  assert.equal(N.addReport(p.id, 'G1', 'u1'), 1);
  assert.equal(N.addReport(p.id, 'G1', 'u1'), null, 'repetido');
  assert.equal(N.addReport(p.id, 'G1', 'u2'), 1, 'mismo servidor');
  assert.equal(N.addReport(p.id, 'G2', 'u3'), 2);
});

test('interesados: uno por usuario', () => {
  const p = N.createPost(base('444'));
  assert.equal(N.addInterest(p.id, 'u1', 'G1'), true);
  assert.equal(N.addInterest(p.id, 'u1', 'G1'), false);
  assert.equal(N.addInterest(p.id, 'u2', 'G1'), true);
  assert.equal(N.interestCount(p.id), 2);
});

test('vetos', () => {
  assert.equal(N.isBanned('555'), false);
  N.setBanned('555', true, 'spam');
  assert.equal(N.isBanned('555'), true);
  N.setBanned('555', false);
  assert.equal(N.isBanned('555'), false);
});

test('borrado: viejos terminados y todo lo de un servidor que se fue', () => {
  const now = 5_000_000;
  const old = N.createPost(base('666'), now);
  N.addDelivery({ postId: old.id, guildId: '777', channelId: 'c', messageId: 'm' });
  N.setPostStatus(old.id, 'closed');
  const open = N.createPost(base('666'), now);
  assert.equal(N.pruneOldPosts(now + N.POST_TTL_MS + N.KEEP_CLOSED_MS + 1) >= 1, true);
  assert.equal(N.getPost(old.id), null);
  assert.deepEqual(N.deliveriesOf(old.id), []);
  assert.ok(N.getPost(open.id), 'el abierto no se borra');

  N.addDelivery({ postId: open.id, guildId: '888', channelId: 'c', messageId: 'm' });
  N.purgeNetwork('666');
  assert.equal(N.getPost(open.id), null);
  assert.deepEqual(N.deliveriesOf(open.id), []);
});

test('embed: abierto con sus datos y cerrado en gris', () => {
  const p = N.createPost(base('999', { when: 'hoy 20:00 UTC', minIp: 1300, slots: 5, pay: '2m' }));
  const open = H.buildPostEmbed(p).toJSON();
  assert.match(open.title!, /Busca mercenarios/);
  assert.match(open.description!, /Caduca <t:\d+:R>/);
  assert.deepEqual(open.fields!.map((f) => f.value), ['América', 'hoy 20:00 UTC', '1300', '5', '2m']);
  assert.equal(open.footer!.text, `Red de gremios MassUp · ${p.id}`);
  const closed = H.buildPostEmbed({ ...p, status: 'expired' }).toJSON();
  assert.match(closed.title!, /Caducado/);
  assert.match(closed.description!, /ya no está activo/);
});
