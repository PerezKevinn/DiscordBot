import { test } from 'node:test';
import assert from 'node:assert/strict';
import { bankCsv, BankTx } from './bank';
import { splitsCsv, LootSplit } from './loot';

test('exportar a CSV: los textos que parecen fórmulas se neutralizan y los números negativos no', () => {
  const bank = bankCsv([{ id: '1', at: 0, kind: 'adjust', by: '5', treasury: -20, note: '+1+1', deltas: [{ userId: '9', name: '=HYPERLINK("http://x")', silver: -10, loot: 0 }] } as unknown as BankTx]);
  assert.match(bank, /"'=HYPERLINK/);
  assert.match(bank, /;'\+1\+1;/);
  assert.match(bank, /;-10;0;-20;/);
  const split = { id: '1', title: '@SUM(A1)', at: 0, callerId: '1', callerName: 'c', total: 100, repairs: 0, guildTaxPct: 0, sellerPct: 0, roundTo: 1, members: [{ userId: '9', name: '-cmd', paid: false }] } as unknown as LootSplit;
  const loot = splitsCsv([split]);
  assert.match(loot, /'@SUM\(A1\)/);
  assert.match(loot, /'-cmd/);
});
