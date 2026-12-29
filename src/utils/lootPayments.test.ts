/** Pagos de los repartos de loot al corregirlos, cobros de quien no fue a la salida y límites de lo guardado. */
import { after, before, beforeEach, test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'fs';
import os from 'os';
import path from 'path';
import type { LootSplit } from './loot';

const originalCwd = process.cwd();
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'massup-lootpay-'));
const GID = '700000000000000051';
const [ANA, BETO, VERA, REPA] = ['700000000000000061', '700000000000000062', '700000000000000063', '700000000000000064'];
let L: typeof import('./loot');
let R: typeof import('./regear');
let S: typeof import('./docStore');

before(async () => {
  process.chdir(tmp);
  L = await import('./loot');
  R = await import('./regear');
  S = await import('./docStore');
});
after(async () => {
  (await import('./db')).closeDb();
  process.chdir(originalCwd);
  fs.rmSync(tmp, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
});
beforeEach(() => L.purgeLoot(GID));

const split = (extra: Partial<LootSplit> = {}): LootSplit => ({
  id: 'P1', title: 'ZvZ', callerId: ANA, channelId: '1', at: 1000, createdBy: ANA, createdAt: 1000,
  total: 1000, repairs: 0, guildTaxPct: 0, sellerPct: 0, roundTo: 1,
  members: [{ userId: ANA, name: 'Ana', paid: false }, { userId: BETO, name: 'Beto', paid: false }],
  ...extra,
});
const saved = () => L.getSplit(GID, 'P1')!;
const owed = (id: string) => L.pendingFor(GID, id)[0]?.amount ?? 0;

test('guardar un editor abierto antes no pisa los pagos marcados mientras tanto', () => {
  L.saveSplit(GID, split());
  const draft = structuredClone(saved());
  L.setPaid(GID, 'P1', { [BETO]: true }, ANA);
  L.saveSplit(GID, { ...draft, title: 'ZvZ 2' });
  assert.equal(saved().title, 'ZvZ 2');
  assert.equal(owed(BETO), 0);
  assert.equal(owed(ANA), 500);
});

test('al subir el total, a quien ya cobró se le debe solo la diferencia', () => {
  L.saveSplit(GID, split());
  L.setPaid(GID, 'P1', { [ANA]: true, [BETO]: true }, ANA);
  assert.ok(L.isFullyPaid(saved()));
  L.saveSplit(GID, { ...structuredClone(saved()), total: 1600 });
  assert.equal(owed(BETO), 300);
  assert.ok(!L.isFullyPaid(saved()));
  L.setPaid(GID, 'P1', { [BETO]: true }, ANA);
  assert.equal(owed(BETO), 0);
  // Al bajarlo no se debe nada, pero se ve lo que cobró de más.
  L.saveSplit(GID, { ...structuredClone(saved()), total: 1000 });
  const beto = L.payeesOf(saved()).find((p) => p.userId === BETO)!;
  assert.deepEqual([beto.paid, beto.owed, beto.overpaid], [true, 0, 300]);
});

test('un pago guardado antes de este cambio cuenta por lo que tocaba entonces', () => {
  S.writeDoc('loot', GID, { splits: [split({ members: [{ userId: ANA, name: 'Ana', paid: true }, { userId: BETO, name: 'Beto', paid: false }] })] });
  L.evictLoot(GID);
  L.saveSplit(GID, { ...structuredClone(saved()), total: 1600 });
  assert.equal(owed(ANA), 300);
  assert.equal(owed(BETO), 800);
});

test('el vendedor y quien pagó reparaciones cobran aunque no estén en la party', () => {
  L.saveSplit(GID, split({ total: 1100, repairs: 100, sellerPct: 10, sellerId: VERA, repairsUserId: REPA, names: { [VERA]: 'Vera', [REPA]: 'Repa' } }));
  assert.equal(owed(VERA), 100);
  assert.equal(owed(REPA), 100);
  assert.equal(owed(ANA), 450);
  const csv = L.splitsCsv([saved()]);
  assert.match(csv, new RegExp(`Vera,${VERA},100,no,100$`, 'm'));
  assert.equal(csv.split('\n').length, 5);
  L.setPaid(GID, 'P1', { [ANA]: true, [BETO]: true, [REPA]: true }, ANA);
  assert.ok(!L.isFullyPaid(saved()), 'falta el vendedor');
  L.setPaid(GID, 'P1', { [VERA]: true }, ANA);
  assert.ok(L.isFullyPaid(saved()));
  // Cambiar de vendedor: el nuevo cobra y lo que ya se pagó al otro queda a la vista.
  L.saveSplit(GID, { ...structuredClone(saved()), sellerId: REPA });
  assert.equal(owed(REPA), 100);
  assert.equal(L.payeesOf(saved()).find((p) => p.userId === VERA)?.overpaid, 100);
});

test('desmarcar un pago lo deja sin cobrar', () => {
  L.saveSplit(GID, split());
  L.setPaid(GID, 'P1', { [BETO]: true }, ANA);
  L.setPaid(GID, 'P1', { [BETO]: false }, ANA);
  assert.equal(owed(BETO), 500);
});

test('al pasar del tope se borran los repartos pagados, nunca los pendientes', () => {
  const old = (i: number, paid: boolean) => split({ id: `O${i}`, at: i, members: [{ userId: ANA, name: 'Ana', paid }] });
  S.writeDoc('loot', GID, { splits: [old(1, false), old(2, true), ...Array.from({ length: 998 }, (_, i) => old(i + 3, false))] });
  L.evictLoot(GID);
  L.saveSplit(GID, split({ at: 5000 }));
  L.saveSplit(GID, split({ id: 'P2', at: 5001 }));
  assert.ok(L.getSplit(GID, 'O1'), 'el pendiente más antiguo sigue');
  assert.equal(L.getSplit(GID, 'O2'), undefined);
  assert.ok(L.getSplit(GID, 'P2'));
});

test('al pasar del tope se borran los regears resueltos, nunca los pendientes o aprobados', () => {
  const now = Date.now();
  const req = (i: number, status: string) => [`r${i}`, { id: `r${i}`, status, createdAt: now - 1e6 + i, eventId: i }];
  S.writeDoc('regears', GID, { requests: Object.fromEntries([req(1, 'pending'), req(2, 'approved'), req(3, 'delivered'), ...Array.from({ length: 1997 }, (_, i) => req(i + 4, 'pending'))]) });
  R.createRegear(GID, { eventId: 99999 } as never);
  assert.ok(R.getRegear(GID, 'r1') && R.getRegear(GID, 'r2'));
  assert.equal(R.getRegear(GID, 'r3'), undefined);
});
