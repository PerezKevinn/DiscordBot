/** Tests de /rival: análisis de las kills de un gremio, cara a cara y la parte de texto del informe. */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { analyzeRival, headToHead, peakWindow } from './rivalIntel';
import { hoursChart, styleLabel } from '../handlers/rivalHandler';
import type { EventPlayer, KillEvent } from './albion';
import type { StatEvent } from './killStats';

const HOUR = 3_600_000;

const player = (id: string, guildId?: string, weapon?: string, ip = 1200): EventPlayer => ({
  id,
  name: id,
  guildId,
  guildName: guildId ? `Gremio ${guildId}` : undefined,
  ip,
  equipment: weapon ? { MainHand: { type: weapon, quality: 1, count: 1 } } : {},
});

const ev = (id: number, hourUtc: number, participants: EventPlayer[], victim: EventPlayer, groupSize = participants.length): KillEvent => ({
  id,
  server: 'americas',
  at: Date.UTC(2026, 11, 1) + hourUtc * HOUR,
  fame: 1000,
  killer: participants[0],
  victim,
  participants,
  groupSize,
  inventoryCount: 0,
  inventory: [],
});

test('análisis: cuenta solo a los del gremio y sin repetir eventos', () => {
  const a = player('Ana', 'R', 'T8_MAIN_SWORD@2', 1300);
  const b = player('Beto', 'R', 'T7_2H_BOW', 1100);
  const ally = player('Aliado', 'X', 'T8_MAIN_SPEAR');
  const victim = player('Vic', 'V');
  const events = [ev(1, 20, [a, b, ally], victim), ev(1, 20, [a, b, ally], victim), ev(2, 21, [a], player('Otro')), ev(3, 5, [ally], victim)];
  const r = analyzeRival('R', events);
  assert.equal(r.events, 2, 'el repetido y el que no tiene a nadie del gremio no cuentan');
  assert.deepEqual(r.players, [['Ana', 2], ['Beto', 1]]);
  assert.equal(r.weapons.length, 2);
  assert.ok(!r.weapons.some(([w]) => /spear|lanza/i.test(w)), 'el arma del aliado no cuenta');
  assert.equal(r.avgIp, Math.round((1300 + 1100 + 1300) / 3));
  assert.deepEqual(r.victims, [['Gremio V', 1], ['Sin gremio', 1]]);
  assert.equal(r.hours[20], 1);
  assert.equal(r.hours[21], 1);
  assert.equal(r.fame, 2000);
});

test('análisis: estilo por tamaño de grupo y mediana', () => {
  const a = player('Ana', 'R');
  const v = player('V');
  const r = analyzeRival('R', [ev(1, 1, [a], v, 2), ev(2, 1, [a], v, 10), ev(3, 1, [a], v, 40), ev(4, 1, [a], v, 50)]);
  assert.deepEqual(r.styles, { small: 1, group: 1, mass: 2 });
  assert.equal(r.medianGroup, 25);
  assert.match(styleLabel(r), /masa/);
});

test('análisis vacío: sin kills', () => {
  const r = analyzeRival('R', []);
  assert.equal(r.events, 0);
  assert.equal(r.peakHour, undefined);
  assert.equal(r.avgIp, 0);
  assert.equal(styleLabel(r), '—');
  assert.equal(hoursChart(r.hours), '');
});

test('franja pico: 3 horas seguidas, también pasando de medianoche', () => {
  const h = new Array(24).fill(0);
  h[23] = 3;
  h[0] = 3;
  h[1] = 3;
  h[12] = 5;
  assert.equal(peakWindow(h), 23);
  assert.equal(peakWindow(new Array(24).fill(0)), undefined);
});

test('gráfico de horas: 24 casillas y la más alta llena', () => {
  const h = new Array(24).fill(0);
  h[20] = 4;
  h[21] = 1;
  const bars = hoursChart(h).split('\n')[1];
  assert.equal([...bars].length, 24);
  assert.equal([...bars][20], '█');
  assert.equal([...bars][0], '·');
});

test('cara a cara: por nombre de gremio sin distinguir mayúsculas', () => {
  const st = (id: number, kind: 'kill' | 'death', otherName: string, otherGuild: string, value = 100): StatEvent => ({
    id,
    at: id,
    kind,
    fame: 1,
    value,
    ourName: 'Nuestro',
    otherName,
    otherGuild,
  });
  const h = headToHead(
    [st(1, 'kill', 'Zed', 'Rivales'), st(2, 'death', 'Max', 'RIVALES', 500), st(3, 'death', 'Max', 'rivales'), st(4, 'death', 'Max', 'Otros'), st(5, 'death', 'Leo', 'Rivales')],
    'Rivales'
  );
  assert.equal(h.kills, 1);
  assert.equal(h.deaths, 3);
  assert.equal(h.valueWon, 100);
  assert.equal(h.valueLost, 700);
  assert.deepEqual(h.threats, [['Max', 2], ['Leo', 1]]);
  assert.deepEqual(h.prey, [['Zed', 1]]);
});
