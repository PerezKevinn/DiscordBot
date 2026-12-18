import { test } from 'node:test';
import assert from 'node:assert/strict';
import { isValidVoteAuth, parseVote, shouldPost } from './botLists';

test('shouldPost: envía si cambia el número o pasan 6 h', () => {
  assert.equal(shouldPost(undefined, 10, 0), true);
  assert.equal(shouldPost({ count: 10, at: 0 }, 10, 60_000), false);
  assert.equal(shouldPost({ count: 10, at: 0 }, 11, 60_000), true);
  assert.equal(shouldPost({ count: 10, at: 0 }, 10, 6 * 60 * 60 * 1000), true);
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
