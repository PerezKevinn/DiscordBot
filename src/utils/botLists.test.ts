import { test } from 'node:test';
import assert from 'node:assert/strict';
import { isValidVoteAuth, parseTopggScore, parseVote, shouldPost, topggScore, topggStatsRequest } from './botLists';

test('shouldPost: envía si cambia el número o pasan 6 h', () => {
  assert.equal(shouldPost(undefined, 10, 0), true);
  assert.equal(shouldPost({ count: 10, at: 0 }, 10, 60_000), false);
  assert.equal(shouldPost({ count: 10, at: 0 }, 11, 60_000), true);
  assert.equal(shouldPost({ count: 10, at: 0 }, 10, 6 * 60 * 60 * 1000), true);
});

test('topggStatsRequest: API v1 con TOPGG_V1_TOKEN; sin él, la antigua', (t) => {
  const before = process.env.TOPGG_V1_TOKEN;
  t.after(() => {
    if (before === undefined) delete process.env.TOPGG_V1_TOKEN;
    else process.env.TOPGG_V1_TOKEN = before;
  });
  process.env.TOPGG_V1_TOKEN = 'abc';
  assert.deepEqual(topggStatsRequest('1', 42), {
    url: 'https://top.gg/api/v1/projects/@me/metrics',
    method: 'PATCH',
    auth: 'Bearer abc',
    body: { server_count: 42 },
  });
  delete process.env.TOPGG_V1_TOKEN;
  assert.deepEqual(topggStatsRequest('1', 42), { url: 'https://top.gg/api/bots/1/stats', body: { server_count: 42 } });
});

test('isValidVoteAuth: solo la clave exacta', () => {
  assert.equal(isValidVoteAuth('secreto', 'secreto'), true);
  assert.equal(isValidVoteAuth('secret', 'secreto'), false);
  assert.equal(isValidVoteAuth(undefined, 'secreto'), false);
  assert.equal(isValidVoteAuth(['secreto'], 'secreto'), false);
});

test('parseVote: formato de top.gg y de discordbotlist.com', () => {
  assert.deepEqual(parseVote('topgg', { bot: '1', user: '163857043000000001', type: 'upvote' }), { userId: '163857043000000001', test: false });
  assert.deepEqual(parseVote('topgg', { user: '163857043000000001', type: 'test' }), { userId: '163857043000000001', test: true });
  assert.deepEqual(parseVote('dbl', { id: '163857043000000001', username: 'x' }), { userId: '163857043000000001', test: false });
  assert.equal(parseVote('topgg', { user: '../../etc' }), null);
  assert.equal(parseVote('dbl', null), null);
});

test('la lista de comandos para discordbotlist va en inglés y con "Bot <token>"', async () => {
  const { commandsForList, dblAuthHeader } = await import('./botLists');
  const cmds = [
    {
      name: 'idioma',
      description: 'Idioma del bot',
      description_localizations: { 'en-US': "The bot's language" },
      options: [{ name: 'idioma', description: 'Idioma', choices: [{ name: 'Español', value: 'es', name_localizations: { 'en-US': 'Spanish' } }] }],
    },
  ];
  const out = commandsForList(cmds) as typeof cmds;
  assert.equal(out[0].description, "The bot's language");
  assert.equal(out[0].options[0].description, 'Idioma', 'sin traducción se deja el español');
  assert.equal(out[0].options[0].choices[0].name, 'Spanish');
  assert.equal(cmds[0].description, 'Idioma del bot', 'no cambia el original');
  assert.equal(dblAuthHeader('abc'), 'Bot abc');
  assert.equal(dblAuthHeader('Bot abc'), 'Bot abc');
});

test('parseTopggScore: solo una nota de 0 a 5 con valoraciones', () => {
  assert.deepEqual(parseTopggScore({ review_score: 4.5, review_count: 12, votes: 17 }), { score: 4.5, count: 12 });
  assert.equal(parseTopggScore({ review_score: 0, review_count: 0 }), null, 'sin valoraciones no hay nota');
  assert.equal(parseTopggScore({ review_score: 9, review_count: 3 }), null);
  assert.equal(parseTopggScore({ review_score: '5', review_count: 3 }), null);
  assert.equal(parseTopggScore(null), null);
});

test('topggScore: sin token no pregunta; con él guarda 1 h y aguanta un fallo con la última nota', async (t) => {
  const HOUR = 60 * 60 * 1000;
  const before = process.env.TOPGG_V1_TOKEN;
  t.after(() => {
    if (before === undefined) delete process.env.TOPGG_V1_TOKEN;
    else process.env.TOPGG_V1_TOKEN = before;
  });
  let ok = true;
  const fetchMock = t.mock.method(globalThis, 'fetch', async () =>
    ok ? Response.json({ review_score: 5, review_count: 2 }) : new Response('', { status: 500 }),
  );
  t.mock.method(console, 'warn', () => {});

  delete process.env.TOPGG_V1_TOKEN;
  assert.equal(await topggScore(HOUR), null);
  assert.equal(fetchMock.mock.callCount(), 0);

  process.env.TOPGG_V1_TOKEN = 'token';
  // Dos visitas a la vez hacen una sola petición.
  assert.deepEqual(await Promise.all([topggScore(HOUR), topggScore(HOUR)]), [{ score: 5, count: 2 }, { score: 5, count: 2 }]);
  await topggScore(HOUR + 1000);
  assert.equal(fetchMock.mock.callCount(), 1);

  ok = false;
  assert.deepEqual(await topggScore(3 * HOUR), { score: 5, count: 2 });
  await topggScore(3 * HOUR + 1000);
  assert.equal(fetchMock.mock.callCount(), 2, 'tras un fallo espera antes de reintentar');
});
