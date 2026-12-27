import { after, test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const cwd = process.cwd();
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'massup-growth-'));
process.chdir(tmp);
delete process.env.ALERT_WEBHOOK_URL;
after(async () => {
  (await import('./db')).closeDb();
  process.chdir(cwd);
  fs.rmSync(tmp, { recursive: true, force: true, maxRetries: 5, retryDelay: 50 });
});

const MONDAY = Date.UTC(2026, 11, 28, 13);
const DAY = 86_400_000;

test('clics por origen: rechaza los no válidos y limita los distintos', async () => {
  const G = await import('./growth');
  for (const bad of ['', 'a', '../x', 'TikTok', '__proto__', 'x'.repeat(25)]) assert.equal(G.recordInviteClick(bad, MONDAY), false, bad);
  assert.equal(G.recordInviteClick('constructor', MONDAY - DAY), true);
  for (let i = 0; i < 60; i++) G.recordInviteClick(`origen-${i}`, MONDAY - 20 * DAY);
  const saved = (await import('./docStore')).readDoc<{ days: Record<string, { clicks: Record<string, number> }> }>('crecimiento')!;
  assert.equal(Object.keys(saved.days['2026-12-08'].clicks).length, 40);
  assert.equal(saved.days['2026-12-27'].clicks.constructor, 1);
});

test('resumen semanal: suma los 7 días anteriores y solo toca una vez los lunes', async () => {
  const G = await import('./growth');
  G.recordInviteClick('tiktok', MONDAY - DAY);
  G.recordInviteClick('tiktok', MONDAY - 7 * DAY);
  G.recordInviteClick('tiktok', MONDAY - 8 * DAY); // Fuera de la semana.
  G.recordInstall(12, MONDAY - 2 * DAY);
  G.recordLeave(MONDAY - 2 * DAY);
  const text = G.weeklyText(12, MONDAY);
  assert.match(text, /tiktok \*\*2\*\*/);
  assert.match(text, /Nuevos: \*\*1\*\* · Se fueron: \*\*1\*\*/);
  assert.equal(G.weeklyDue(MONDAY), true);
  assert.equal(G.weeklyDue(MONDAY + DAY), false);
});

test('cada hito se avisa una sola vez', async () => {
  const G = await import('./growth');
  G.recordInstall(75, MONDAY);
  G.recordInstall(76, MONDAY);
  assert.deepEqual((await import('./docStore')).readDoc<{ milestones: number[] }>('crecimiento')?.milestones, [75]);
});
