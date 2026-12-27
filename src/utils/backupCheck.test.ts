import { test } from 'node:test';
import assert from 'node:assert/strict';
import { backupProblem } from './backupCheck';

test('copias: sin copia, antigua, solo en el VPS y correcta', () => {
  const now = 1_800_000_000_000;
  const h = 3_600_000;
  assert.equal(backupProblem(null, now), 'missing');
  assert.equal(backupProblem({ at: NaN, offsite: true }, now), 'missing');
  assert.equal(backupProblem({ at: now - 37 * h, offsite: true }, now), 'stale');
  assert.equal(backupProblem({ at: now - 20 * h, offsite: false }, now), 'local-only');
  assert.equal(backupProblem({ at: now - 20 * h, offsite: true }, now), null);
});
