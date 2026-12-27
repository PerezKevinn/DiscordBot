/** Tests del feed del killboard: clasificación de eventos, filtros y cursores. */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { classifyEvent, deathsSince, isHighlight, killfeedSettings, MemberDeathState, membersWithNewDeaths, newEvents, passesFilters, passesValueFilter, Tracked } from './killfeed';
import type { EventValue } from './marketPrices';
import { fallbackItemName } from './killfeedCard';
import type { GuildConfig } from '../types/ping';
import type { EventPlayer, KillEvent } from './albion';
import type { KillfeedSettings } from '../types/ping';

const player = (id: string, guildId?: string, ip = 1200): EventPlayer => ({ id, name: id, guildId, ip, equipment: {} });

const ev = (id: number, killer: EventPlayer, victim: EventPlayer, fame = 100_000, participants: EventPlayer[] = [killer]): KillEvent => ({
  id,
  server: 'americas',
  at: 0,
  fame,
  killer,
  victim,
  participants,
  groupSize: participants.length,
  inventoryCount: 0,
  inventory: [],
});

const tracked: Tracked = { guildIds: new Set(['G']), playerIds: new Set(['suelto']) };
const settings: KillfeedSettings = { enabled: true, mode: 'all', minFame: 0, minIp: 0, minValue: 0, highlightValue: 0, battleMinEvents: 0, weeklySummary: false, guilds: [], linkedOnly: false, includeLinked: false };

test('kill, muerte, asistencia y pelea interna', () => {
  assert.equal(classifyEvent(ev(1, player('a', 'G'), player('b', 'X')), tracked), 'kill');
  assert.equal(classifyEvent(ev(2, player('b', 'X'), player('a', 'G')), tracked), 'death');
  assert.equal(classifyEvent(ev(3, player('b', 'X'), player('c', 'Y'), 1, [player('b', 'X'), player('a', 'G')]), tracked), 'kill', 'asistencia');
  assert.equal(classifyEvent(ev(4, player('a', 'G'), player('z', 'G')), tracked), null, 'interna');
  assert.equal(classifyEvent(ev(5, player('b', 'X'), player('c', 'Y')), tracked), null, 'ajena');
  assert.equal(classifyEvent(ev(6, player('b', 'X'), player('suelto')), tracked), 'death', 'vinculado fuera del gremio');
});

test('filtros de tipo, fama e IP', () => {
  const kill = ev(1, player('a', 'G'), player('b', 'X', 900), 50_000);
  assert.equal(passesFilters(kill, 'kill', { ...settings, mode: 'deaths' }, new Set(), true), false);
  assert.equal(passesFilters(kill, 'kill', { ...settings, minFame: 60_000 }, new Set(), true), false);
  assert.equal(passesFilters(kill, 'kill', { ...settings, minIp: 1000 }, new Set(), true), false);
  assert.equal(passesFilters(kill, 'kill', { ...settings, minIp: 1000 }, new Set(), false), true, 'sin Premium se ignora la IP');
});

test('solo vinculados', () => {
  const s = { ...settings, linkedOnly: true };
  const kill = ev(1, player('a', 'G'), player('b', 'X'));
  assert.equal(passesFilters(kill, 'kill', s, new Set(['a']), true), true);
  assert.equal(passesFilters(kill, 'kill', s, new Set(['otro']), true), false);
  assert.equal(passesFilters(kill, 'kill', s, new Set(['otro']), false), true, 'sin Premium no filtra');
});

test('cursores: la primera vez no publica y después solo lo nuevo, en orden', () => {
  const list = [ev(30, player('a'), player('b')), ev(20, player('a'), player('b')), ev(10, player('a'), player('b'))];
  assert.deepEqual(newEvents(list, undefined), { fresh: [], cursor: 30 });
  const r = newEvents(list, 15);
  assert.deepEqual(r.fresh.map((e) => e.id), [20, 30]);
  assert.equal(r.cursor, 30);
  assert.deepEqual(newEvents(list, 15, 1).fresh.map((e) => e.id), [30], 'con tope, los más nuevos');
  assert.equal(newEvents([], 15).cursor, 15);
});

test('muertes por fama de muertes de los miembros', () => {
  const known = new Map<string, MemberDeathState>();
  const m = (id: string, deathFame: number) => ({ id, name: id, deathFame });
  assert.equal(membersWithNewDeaths([m('a', 100), m('b', 50)], known, 1000).size, 0, 'la primera vez solo se apunta');
  const died = membersWithNewDeaths([m('a', 100), m('b', 80), m('c', 10)], known, 2000);
  assert.deepEqual([...died], [['b', 80]]);
  assert.equal(known.get('c')?.fame, 10, 'miembro nuevo apuntado');

  const old = { ...ev(1, player('x'), player('b', 'G')), at: 0 };
  const recent = { ...ev(2, player('x'), player('b', 'G')), at: 5000 };
  assert.deepEqual(deathsSince([recent, old], 2000, 1000).map((e) => e.id), [2]);
});

test('valor mínimo y destacados', () => {
  const v = (total: number) => ({ total, equipment: total, inventory: 0, inventoryItems: [], unpriced: 0 }) as EventValue;
  const s = { ...settings, minValue: 1_000_000, highlightValue: 10_000_000 };
  assert.equal(passesValueFilter(v(500_000), s), false);
  assert.equal(passesValueFilter(v(1_000_000), s), true);
  assert.equal(passesValueFilter(null, s), true, 'sin precios se publica');
  assert.equal(passesValueFilter(v(0), settings), true, 'sin filtro');
  assert.equal(isHighlight(v(10_000_000), s), true);
  assert.equal(isHighlight(v(9_999_999), s), false);
  assert.equal(isHighlight(null, s), false);
  assert.equal(isHighlight(v(50_000_000), settings), false, 'sin límite no se destaca');
});

test('ajustes antiguos sin los campos nuevos', () => {
  const old = { killfeed: { enabled: true, mode: 'all', minFame: 5, minIp: 0, guilds: [], linkedOnly: false, includeLinked: false } } as unknown as GuildConfig;
  const s = killfeedSettings(old);
  assert.equal(s.minValue, 0);
  assert.equal(s.highlightValue, 0);
  assert.equal(s.minFame, 5);
});

test('nombres de materiales fuera del catálogo', () => {
  assert.equal(fallbackItemName('T7_SOUL'), 'Alma');
  assert.equal(fallbackItemName('T6_RELIC@1'), 'Reliquia');
  assert.equal(fallbackItemName('T5_ORE_LEVEL2@2'), 'Mineral');
  assert.equal(fallbackItemName('T4_JOURNAL_WARRIOR_FULL'), 'Diario');
  assert.equal(fallbackItemName('T4_SOMETHING_NEW'), 'Something new');
});

test('fairQueue: por turnos entre gremios y con tope', async () => {
  const { fairQueue } = await import('./killfeed');
  const pending = new Map([['zvz', ['a', 'b', 'c', 'd']], ['chico', ['x']], ['nada', []]]);
  assert.deepEqual(fairQueue(pending, 3), [['zvz', 'a'], ['chico', 'x'], ['zvz', 'b']]);
  assert.equal(fairQueue(pending, 99).length, 5);
});
