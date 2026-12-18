import { test } from 'node:test';
import assert from 'node:assert/strict';
import { durationLabel, durationMinutes, eventsForPing, generateGgCard, ggCardData, pingWindow, rosterLines } from './ggCard';
import type { ActivePing, GuildConfig } from '../types/ping';
import type { StatEvent } from './killStats';
import type { PointsAward } from './points';

const u = (id: string, name: string) => ({ userId: id, username: name.toLowerCase(), displayName: name, joinedAt: 0 });
const START = 1_700_000_000;

function makePing(over: Partial<ActivePing> = {}): ActivePing {
  return {
    id: 'P1', title: 'Gankeo Ava', contentName: 'Ávalon', callerId: 'c', callerName: 'Caller', status: 'CLOSED',
    roles: [{ id: 'tank', label: 'Tanque', emoji: '🛡️', maxSlots: 1 }, { id: 'dps', label: 'DPS', emoji: '🗡️', maxSlots: 0 }],
    roster: { tank: [u('1', 'Rocco')], dps: [u('2', 'Lia'), u('3', 'Zed')] }, bench: [u('4', 'Nube')], absent: [u('5', 'Fuera')],
    startTimeUnix: START, createdAt: START * 1000 - 3_600_000, closedAt: START * 1000 + 85 * 60_000,
    channelId: 'ch', messageId: 'm', departureLocation: '', gearTier: 'T7', mountRequired: '', timeLabel: '', notes: '', contentTypeId: 'x',
    ...over,
  } as ActivePing;
}

const config = { guildId: 'g', guildName: 'Kingdom of Silent', guildTag: '[KOS]', motto: '' } as GuildConfig;

const ev = (id: number, kind: 'kill' | 'death', ourName: string, fame = 1000): StatEvent => ({ id, at: START * 1000, kind, fame, value: 0, ourName, otherName: 'x' });

test('duración desde la hora de salida hasta el GG', () => {
  assert.equal(durationMinutes(makePing()), 85);
  assert.equal(durationLabel(85), '1 h 25 min');
  assert.equal(durationLabel(40), '40 min');
  assert.equal(durationLabel(120), '2 h');
  assert.equal(durationLabel(null), '—');
  assert.equal(durationMinutes(makePing({ closedAt: undefined })), null);
  // GG antes de la hora de salida: se cuenta desde la publicación.
  assert.equal(durationMinutes(makePing({ closedAt: START * 1000 - 60 * 60_000 + 1 })), 1);
});

test('la ventana del killboard no empieza antes de publicar el ping', () => {
  const w = pingWindow(makePing({ createdAt: START * 1000 }));
  assert.equal(w.from, START * 1000);
  assert.ok(w.to > START * 1000 + 85 * 60_000);
});

test('con cuentas vinculadas solo cuentan los eventos de los que fueron', () => {
  const events = [ev(1, 'kill', 'Rocco'), ev(2, 'kill', 'otro'), ev(3, 'death', 'LIA')];
  assert.equal(eventsForPing(events, []).length, 3);
  assert.deepEqual(eventsForPing(events, ['rocco', 'Lia']).map((e) => e.id), [1, 3]);
});

test('el MVP es quien más kills hizo y, sin killboard, quien más puntos ganó', () => {
  const withKills = ggCardData(config, makePing(), [ev(1, 'kill', 'Zed', 5000), ev(2, 'kill', 'Zed'), ev(3, 'kill', 'Lia'), ev(4, 'death', 'Rocco')], undefined, 'MassUp');
  assert.deepEqual(withKills.mvp, { name: 'Zed', reason: '2 kills' });
  assert.deepEqual(withKills.combat, { kills: 3, deaths: 1, fame: 7000, value: 0 });
  assert.equal(withKills.players, 4, 'roster y banca, sin los ausentes');

  const award = { entries: [{ userId: '1', name: 'Rocco', points: 20 }, { userId: '2', name: 'Lia', points: 10 }] } as PointsAward;
  const byPoints = ggCardData(config, makePing(), [], award, 'MassUp');
  assert.equal(byPoints.combat, null);
  assert.deepEqual(byPoints.mvp, { name: 'Rocco', reason: '20 puntos' });

  const tied = { entries: [{ userId: '1', name: 'Rocco', points: 10 }, { userId: '2', name: 'Lia', points: 10 }] } as PointsAward;
  assert.equal(ggCardData(config, makePing(), [], tied, 'MassUp').mvp, null);
});

test('la party se agrupa por rol y se recorta', () => {
  const data = ggCardData(config, makePing(), [], undefined, 'MassUp');
  assert.deepEqual(data.roster.map((r) => r.role), ['Tanque', 'DPS', 'Banca']);
  const many = [{ role: 'DPS', names: Array.from({ length: 20 }, (_, i) => `J${i}`) }];
  const lines = rosterLines(many, 6);
  assert.equal(lines.length, 6);
  assert.equal(lines[5].text, 'y 16 más');
});

test('dibuja la tarjeta como PNG de 1200x630', async () => {
  const data = ggCardData(config, makePing(), [ev(1, 'kill', 'Zed', 1_250_000)], undefined, 'MassUp');
  const png = await generateGgCard(data, config);
  assert.deepEqual([...png.subarray(0, 4)], [0x89, 0x50, 0x4e, 0x47]);
  assert.equal(png.readUInt32BE(16), 1200);
  assert.equal(png.readUInt32BE(20), 630);
});
