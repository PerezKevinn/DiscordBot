/** Tests de las rutas: duraciones, cálculo con el mapa real y portales de Avalon. */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Connection, findRoute, matchesTarget, parseDuration, parsePortalLines, resolveZoneLoose } from './routes';
import { allZones, zoneByName, zoneLabel } from '../data/zones';
import { routeLines } from '../handlers/routeHandler';

const NOW = 1_800_000_000_000;
const id = (name: string) => {
  const z = zoneByName(name);
  assert.ok(z, `falta la zona ${name}`);
  return z.id;
};
const conn = (a: string, b: string, minutes: number): Connection => ({
  id: `${a}-${b}`,
  a: id(a),
  b: id(b),
  expiresAt: NOW + minutes * 60_000,
  addedBy: '1',
  addedByName: 'Scout',
  addedAt: NOW,
});

test('duraciones como las escriben los jugadores', () => {
  assert.equal(parseDuration('3h20'), 200 * 60_000);
  assert.equal(parseDuration('3h 20m'), 200 * 60_000);
  assert.equal(parseDuration('3:20'), 200 * 60_000);
  assert.equal(parseDuration('45m'), 45 * 60_000);
  assert.equal(parseDuration('90'), 90 * 60_000);
  assert.equal(parseDuration('2h'), 120 * 60_000);
  assert.equal(parseDuration('25h'), null, 'más de 24 h');
  assert.equal(parseDuration('hola'), null);
  assert.equal(parseDuration('0'), null);
});

test('catálogo: zonas conocidas con su tipo', () => {
  assert.equal(zoneByName('martlock')?.kind, 'city');
  assert.equal(zoneByName('Qiitun Et Vynsom')?.kind, 'avalon', 'sin distinguir guiones ni mayúsculas');
  assert.ok(allZones().length > 800);
  assert.equal(zoneByName('Quaent-Vynsum')?.hideout, true, 'Camino de Avalon que admite HO');
  assert.equal(zoneByName('Firos-Osinsum')?.hideout, undefined, 'Camino de Avalon sin HO');
  assert.equal(zoneLabel(zoneByName('Quaent-Vynsum')!, true), '🟣 Quaent-Vynsum T6');
});

test('ruta fija: de una ciudad real a otra y a Tierras Lejanas por el portal', () => {
  const r = findRoute(id('Martlock'), (z) => z === id('Thetford'), [], {}, NOW);
  assert.ok(r && r.steps.length > 0);
  assert.equal(r.expiresAt, undefined, 'sin portales no caduca');
  const out = findRoute(id('Martlock'), (z) => z === id('Martlock Portal'), [], {}, NOW);
  assert.equal(out?.steps.length, 1);
  const portal = findRoute(id('Martlock'), (z) => matchesTarget(allZones().find((x) => x.id === z)!, 'portal'), [], {}, NOW);
  assert.equal(portal?.steps.length, 1, 'la ciudad portal más cercana');
});

test('Caminos de Avalon: solo con portales registrados y activos', () => {
  const from = id('Qiitun-Et-Vynsom');
  const toRoyal = (z: string) => matchesTarget(allZones().find((x) => x.id === z)!, 'royal');
  assert.equal(findRoute(from, toRoyal, [], {}, NOW), null, 'sin portales no hay salida');
  const conns = [conn('Qiitun-Et-Vynsom', 'Qiitun-Vietis', 120), conn('Qiitun-Vietis', 'Haytor', 30)];
  const r = findRoute(from, toRoyal, conns, {}, NOW);
  assert.equal(r?.steps.length, 2);
  assert.equal(r?.expiresAt, NOW + 30 * 60_000, 'caduca con el primer portal que se cierra');
  assert.equal(findRoute(from, toRoyal, conns, {}, NOW + 31 * 60_000), null, 'portal cerrado');
});

test('evitar zonas peligrosas', () => {
  const conns = [conn('Qiitun-Et-Vynsom', 'Deadpine Forest', 60)];
  const toBlack = (z: string) => z === id('Deadpine Forest');
  assert.ok(findRoute(id('Qiitun-Et-Vynsom'), toBlack, conns, { avoidDangerous: true }, NOW), 'el destino sí puede ser peligroso');
  const viaBlack = [conn('Qiitun-Et-Vynsom', 'Deadpine Forest', 60), conn('Deadpine Forest', 'Qiitun-Vietis', 60)];
  const toVietis = (z: string) => z === id('Qiitun-Vietis');
  assert.ok(findRoute(id('Qiitun-Et-Vynsom'), toVietis, viaBlack, {}, NOW));
  assert.equal(findRoute(id('Qiitun-Et-Vynsom'), toVietis, viaBlack, { avoidDangerous: true }, NOW), null);
});

test('texto de la ruta: pasos y portales', () => {
  const conns = [conn('Qiitun-Et-Vynsom', 'Qiitun-Vietis', 120)];
  const r = findRoute(id('Qiitun-Et-Vynsom'), (z) => z === id('Qiitun-Vietis'), conns, {}, NOW)!;
  const lines = routeLines(id('Qiitun-Et-Vynsom'), r);
  assert.equal(lines.length, 2);
  assert.match(lines[1], /🌀 portal, cierra <t:\d+:R>/);
});

test('registro rápido: varias líneas, separadores y errores', () => {
  const lines = parsePortalLines(
    [
      'Qiitun-Et-Vynsom > Qiitun-Vietis 3h20',
      'qiitun vietis -> haytor 45m',
      'Haytor | Martlock 3h 20m',
      '',
      'Haytor > Zona Inventada 1h',
      'Haytor Martlock 1h',
      'Haytor > Martlock',
    ].join('\n')
  );
  assert.equal(lines.length, 6, 'la línea vacía no cuenta');
  const ok = lines.filter((l) => 'a' in l) as Array<{ a: { name: string }; b: { name: string }; ms: number }>;
  assert.deepEqual(
    ok.map((l) => [l.a.name, l.b.name, l.ms / 60_000]),
    [
      ['Qiitun-Et-Vynsom', 'Qiitun-Vietis', 200],
      ['Qiitun-Vietis', 'Haytor', 45],
      ['Haytor', 'Martlock', 200],
    ]
  );
  const errors = lines.filter((l) => 'error' in l).map((l) => (l as { error: string }).error);
  assert.match(errors[0], /no reconozco «Zona Inventada»/);
  assert.match(errors[1], /separadas/);
  assert.match(errors[2], /falta el tiempo/);
});

test('nombres escritos a mano', () => {
  const r = resolveZoneLoose('fort ster');
  assert.ok('zone' in r && r.zone.name === 'Fort Sterling', 'prefijo único');
  const amb = resolveZoneLoose('Qiitun');
  assert.ok('suggestions' in amb && amb.suggestions.length > 0, 'ambiguo: sugerencias');
});
