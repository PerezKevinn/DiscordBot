/** Tests del mensaje de estado: estado de la API de Albion y contenido del embed. */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { albionState, buildStatusEmbed, StatusSnapshot } from './statusBoard';

const NOW = 1_800_000_000_000;
const MIN = 60_000;

test('API de Albion: ok, con fallos recientes o sin datos', () => {
  assert.equal(albionState({}, NOW), 'unknown');
  assert.equal(albionState({ lastOkAt: NOW - MIN }, NOW), 'ok');
  assert.equal(albionState({ lastOkAt: NOW - 5 * MIN, lastFailAt: NOW - MIN }, NOW), 'down');
  assert.equal(albionState({ lastOkAt: NOW - MIN, lastFailAt: NOW - 5 * MIN }, NOW), 'ok', 'se recuperó');
  assert.equal(albionState({ lastOkAt: NOW - 60 * MIN, lastFailAt: NOW - 30 * MIN }, NOW), 'ok', 'fallo viejo');
});

const snap = (over: Partial<StatusSnapshot> = {}): StatusSnapshot => ({
  state: 'online',
  now: NOW,
  startedAt: NOW - 90 * MIN,
  ping: 42,
  guilds: 7,
  memoryMb: 180,
  version: { label: 'abc1234', at: NOW - 60 * MIN },
  killfeedLastTick: NOW - 2 * MIN,
  albion: { server: 'americas', lastOkAt: NOW - MIN },
  ...over,
});

test('embed en línea', () => {
  const j = buildStatusEmbed(snap()).toJSON();
  assert.match(j.title!, /en línea/);
  assert.match(j.description!, /<t:1800000000:R>/);
  const f = Object.fromEntries((j.fields ?? []).map((x) => [x.name, x.value]));
  assert.equal(f['📶 Ping a Discord'], '42 ms');
  assert.equal(f['🏰 Servidores'], '7');
  assert.match(f['💀 Killboard'], /^✅/);
});

test('killboard atascado y reinicio', () => {
  const f = Object.fromEntries((buildStatusEmbed(snap({ killfeedLastTick: NOW - 30 * MIN })).toJSON().fields ?? []).map((x) => [x.name, x.value]));
  assert.match(f['💀 Killboard'], /^⚠️/);
  const r = buildStatusEmbed(snap({ state: 'restarting' })).toJSON();
  assert.match(r.title!, /reiniciando/);
  assert.equal(r.fields, undefined);
});
