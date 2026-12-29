/** Idioma de las tarjetas de builds y killboard y de sus mensajes. Los eventos no llevan ítems: así no se descargan iconos. */
import { test, TestContext } from 'node:test';
import assert from 'node:assert/strict';
import { createCanvas } from '@napi-rs/canvas';
import { GuildConfig, RoleTemplate } from '../types/ping';
import { KillEvent } from './albion';
import { generateBuildCard } from './buildCard';
import { Lang } from './i18n';
import { buildBattleEmbed, buildKillEmbed, buildWeeklyEmbed, generateKillCard } from './killfeedCard';
import { StatEvent } from './killStats';

/** Guarda los textos que se dibujan en cualquier canvas durante el test. */
function drawnTexts(ctx: TestContext): string[] {
  const texts: string[] = [];
  const proto = Object.getPrototypeOf(createCanvas(1, 1).getContext('2d'));
  const original = proto.fillText;
  ctx.mock.method(proto, 'fillText', function (this: unknown, text: string, ...rest: number[]) {
    texts.push(text);
    return original.call(this, text, ...rest);
  });
  return texts;
}

const config = (language?: Lang) => ({ guildId: '1', guildName: 'G', language, colors: {}, contentTypes: [], pingRoles: {} }) as unknown as GuildConfig;
const killer = { id: '1', name: 'Nyx', ip: 1400, damage: 5000, equipment: {} };
const victim = { id: '2', name: 'Korvath', ip: 1300, equipment: {} };
const event: KillEvent = {
  id: 7, server: 'asia', at: Date.UTC(2026, 11, 20), fame: 1000, killer, victim,
  participants: [killer, { id: '3', name: 'Aurelia', ip: 1380, healing: 3000, equipment: {} }],
  groupSize: 2, inventoryCount: 0, inventory: [],
};
const value = { total: 5000, equipment: 5000, inventory: 0, inventoryItems: [], unpriced: 2 };
// Palabras que solo existen en la versión en español.
const SPANISH = /asesino|víctima|daño|curación|muerte|pérdida|plata|gremio|jugador|mató|cayó|ganada|batalla|semanal del|inventario|cupo|límite|cabeza|poción|montura|ítem|\bAsia\b/i;

test('tarjeta de kill: sale en el idioma del servidor', async (ctx) => {
  const texts = drawnTexts(ctx);
  await generateKillCard(event, 'death', value, true, 'pt');
  for (const s of ['GRANDE PERDA', 'ASSASSINO', 'VÍTIMA', 'Sem guilda · IP 1400', 'DANO E CURA · 2 participantes', '5 K dano', '3 K cura']) {
    assert.ok(texts.includes(s), `falta «${s}» en: ${texts.join(' | ')}`);
  }
  assert.ok(texts.some((s) => s.endsWith('de prata')));
  assert.ok(texts.some((s) => s.includes('Ásia')));
  assert.deepEqual(texts.filter((s) => SPANISH.test(s)), []);

  texts.length = 0;
  await generateKillCard(event, 'death', value);
  assert.ok(texts.includes('MUERTE') && texts.includes('VÍCTIMA'), 'sin idioma, español');
});

test('tarjeta de builds: huecos y cupos en el idioma del servidor', async (ctx) => {
  ctx.mock.method(globalThis, 'fetch', async () => new Response('', { status: 404 }));
  const texts = drawnTexts(ctx);
  const role = (label: string, maxSlots: number) => ({ id: label, label, emoji: '', maxSlots, build: { weapon: 'NO_EXISTE' } }) as unknown as RoleTemplate;
  const roles = [role('A', 1), role('B', 2), role('C', 0)];
  assert.ok(await generateBuildCard('Avalon', roles, 'pt'));
  for (const s of ['CABEÇA', 'POÇÃO', 'MONTARIA', '1 vaga', '2 vagas', 'sem limite']) assert.ok(texts.includes(s), `falta «${s}»`);
  assert.deepEqual(texts.filter((s) => SPANISH.test(s)), []);

  texts.length = 0;
  await generateBuildCard('Avalon', roles);
  for (const s of ['CABEZA', '1 cupo', '2 cupos', 'sin límite']) assert.ok(texts.includes(s), `falta «${s}»`);
});

test('mensajes del killboard: kill, batalla y resumen semanal en portugués', () => {
  const stat = (kind: 'kill' | 'death'): StatEvent =>
    ({ id: 1, at: event.at, kind, fame: 1000, value: 5000, ourId: '1', ourName: 'Nyx', otherId: '2', otherName: 'Korvath', otherGuild: 'X' }) as unknown as StatEvent;
  const events = [stat('kill'), { ...stat('death'), id: 2 }];
  const pt = config('pt');
  const embeds = [
    buildKillEmbed(pt, event, 'kill', value, true, true),
    buildKillEmbed(pt, event, 'death', value),
    buildBattleEmbed(pt, 9, 'asia', events),
    buildWeeklyEmbed(pt, events, 0, 1000),
    buildWeeklyEmbed(pt, [], 0, 1000),
  ].map((e) => JSON.stringify(e.toJSON()));
  for (const json of embeds) assert.doesNotMatch(json, SPANISH);
  assert.match(embeds[0], /Grande kill: Nyx matou Korvath/);
  assert.match(embeds[2], /Batalha · 1 kill e 1 morte/);
  assert.match(JSON.stringify(buildBattleEmbed(config(), 9, 'asia', events).toJSON()), /Batalla · 1 kill y 1 muerte/);
});
