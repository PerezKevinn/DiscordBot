/**
 * Tests de las compos compartidas: código, ida y vuelta, validación al importar y límites. Se
 * ejecutan en una carpeta temporal para no tocar el data/ real (el módulo lee process.cwd() al cargarse).
 */
import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'fs';
import os from 'os';
import path from 'path';
import type { ContentTypeConfig, GuildConfig } from '../types/ping';

const originalCwd = process.cwd();
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'massup-compos-'));
let S: typeof import('./sharedCompos');

before(async () => {
  process.chdir(tmp);
  S = await import('./sharedCompos');
});

after(async () => {
  (await import('./db')).closeDb(); // Windows no deja borrar la carpeta con la base abierta.
  process.chdir(originalCwd);
  fs.rmSync(tmp, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
});

const zvz: ContentTypeConfig = {
  id: 'zvz',
  name: 'ZvZ 20',
  emoji: '⚔️',
  subtitle: 'ZVZ',
  accentColor: '#D4AF37',
  defaultGearTier: '8.1',
  defaultMount: 'Buey',
  defaultZone: 'Martlock',
  roles: [
    { id: 'r_tanque', label: 'Tanque (Maza)', emoji: '🛡️', maxSlots: 2, build: { weapon: 'MAIN_MACE', armor: 'ARMOR_PLATE_SET1' } },
    { id: 'r_healer', label: 'Healer', emoji: '💚', maxSlots: 3, swaps: [{ label: 'Boss', build: { head: 'HEAD_CLOTH_SET1' } }] },
  ],
  createVoice: true,
  createThread: true,
};
const guild = (contents: ContentTypeConfig[]) => ({ guildId: '1', guildName: 'Otro', contentTypes: contents }) as unknown as GuildConfig;

test('códigos: formato y escritos a mano', () => {
  assert.equal(S.normalizeCode('mu 7kq3 px9a'), 'MU-7KQ3-PX9A');
  assert.equal(S.normalizeCode('7KQ3PX9A'), 'MU-7KQ3-PX9A');
  assert.equal(S.normalizeCode('MU-7KQ3'), null);
  assert.equal(S.normalizeCode('MU-0000-1111'), null, 'sin 0 ni 1, que se confunden');
});

test('compartir e importar: la misma compo, mismo código, y vuelve igual', () => {
  const code = S.shareContent(zvz, 'MassUp');
  assert.match(code, /^MU-[A-Z2-9]{4}-[A-Z2-9]{4}$/);
  assert.equal(S.shareContent(zvz, 'MassUp'), code, 'misma compo, mismo código');
  assert.notEqual(S.shareContent({ ...zvz, name: 'ZvZ 30' }, 'MassUp'), code);

  const imported = S.importShared(code.toLowerCase(), guild([]), { maxContents: 12 });
  assert.equal(imported.id, 'zvz_20');
  assert.equal(imported.name, 'ZvZ 20');
  assert.deepEqual(imported.roles.map((r) => [r.label, r.maxSlots]), [['Tanque (Maza)', 2], ['Healer', 3]]);
  assert.deepEqual(imported.roles[0].build, { weapon: 'MAIN_MACE', armor: 'ARMOR_PLATE_SET1' });
  assert.equal(imported.roles[1].swaps?.[0].label, 'Boss');
  assert.equal(S.getShared(code)?.imports, 1);
});

test('importar: sustituir conserva el id y se respeta el límite del plan', () => {
  const code = S.shareContent(zvz, 'MassUp');
  const mine = { ...zvz, id: 'mio', name: 'Mía' };
  assert.equal(S.importShared(code, guild([mine]), { replaceId: 'mio', maxContents: 1 }).id, 'mio');
  assert.throws(() => S.importShared(code, guild([mine]), { maxContents: 1 }), /Tu plan permite 1/);
  assert.throws(() => S.importShared(code, guild([mine]), { replaceId: 'nada', maxContents: 5 }), /ya no existe/);
  assert.throws(() => S.importShared('MU-AAAA-BBBB', guild([]), { maxContents: 5 }), /No existe ese código/);
});

test('canal de publicación: nunca viaja en el código y al sustituir se conserva el del contenido', () => {
  const withChannel = { ...zvz, name: 'ZvZ con canal', channelId: '840000000000000001' };
  assert.equal('channelId' in S.toShareable(withChannel), false);
  assert.equal(S.shareContent(withChannel, 'MassUp'), S.shareContent({ ...withChannel, channelId: undefined }, 'MassUp'), 'mismo código con o sin canal');
  const code = S.shareContent(withChannel, 'MassUp');
  assert.equal(S.importShared(code, guild([]), { maxContents: 5 }).channelId, undefined, 'contenido nuevo: sin canal');
  const mine = { ...zvz, id: 'mio', name: 'Mía', channelId: '840000000000000002' };
  assert.equal(S.importShared(code, guild([mine]), { replaceId: 'mio', maxContents: 1 }).channelId, '840000000000000002');
});

test('encantamiento: viaja en el código y una compo sin él no cambia de formato', () => {
  assert.equal('enchant' in (S.toShareable(zvz).roles as Array<Record<string, unknown>>)[0], false, 'sin encantamiento, sin campo');
  const enchanted: ContentTypeConfig = {
    ...zvz,
    name: 'ZvZ encantada',
    roles: [
      { ...zvz.roles[0], enchant: { weapon: 3, armor: 1 } },
      { ...zvz.roles[1], swaps: [{ label: 'Boss', build: { head: 'HEAD_CLOTH_SET1' }, enchant: { head: 2 } }] },
    ],
  };
  const imported = S.importShared(S.shareContent(enchanted, 'MassUp'), guild([]), { maxContents: 12 });
  assert.deepEqual(imported.roles[0].enchant, { weapon: 3, armor: 1 });
  assert.deepEqual(imported.roles[1].swaps?.[0].enchant, { head: 2 });
  assert.equal(imported.roles[1].enchant, undefined);
});

test('validación: un ítem que no existe no se importa', () => {
  assert.throws(() => S.validateShared({ ...S.toShareable(zvz), roles: [{ name: 'X', emoji: '⚔️', maxSlots: 1, build: { weapon: 'NO_EXISTE' } }] }), /no es válida/);
});
