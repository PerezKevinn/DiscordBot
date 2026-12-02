/**
 * Genera src/data/zoneCatalog.json: las zonas públicas del mundo de Albion Online (ciudades, zonas
 * azules, amarillas, rojas, negras y Caminos de Avalon) con su tipo y tier, y las conexiones fijas
 * entre ellas, a partir del volcado público ao-data/ao-bin-dumps (cluster/world.xml).
 *
 * Las conexiones de los Caminos de Avalon cambian cada pocas horas y no vienen en el volcado: las
 * registran los jugadores con /ruta (ver src/utils/routes.ts).
 *
 * Uso:
 *   npx tsx scripts/buildZoneCatalog.ts                  -> descarga el volcado (unos 13 MB)
 *   npx tsx scripts/buildZoneCatalog.ts ruta/world.xml   -> usa un archivo local
 *
 * Vuelve a ejecutarlo cuando el juego cambie el mapa.
 */
import fs from 'fs';
import path from 'path';

const SOURCE = 'https://raw.githubusercontent.com/ao-data/ao-bin-dumps/master/cluster/world.xml';
const OUT = path.join(__dirname, '..', 'src', 'data', 'zoneCatalog.json');

/** Tipo de zona; tiene que coincidir con ZoneKind de src/data/zones.ts. */
type ZoneKind = 'city' | 'blue' | 'yellow' | 'red' | 'black' | 'avalon';

// Tipo de la zona según el atributo type del volcado. Lo que no está aquí (mazmorras, islas,
// bancos, mercados, salones, guaridas de contrabandistas, zonas de tutorial) no se incluye.
function kindOf(type: string): ZoneKind | null {
  if (/^PLAYERCITY_SAFEAREA_0\d$/.test(type)) return 'city';
  if (['PLAYERCITY_BLACK_ROYAL', 'PLAYERCITY_BLACK', 'PLAYERCITY_BLACK_PORTALCITY_NOFURNITURE', 'PLAYERCITY_BLACK_REST'].includes(type)) return 'city';
  if (type === 'SAFEAREA' || type === 'STARTINGCITY') return 'blue';
  if (type === 'OPENPVP_YELLOW' || type === 'PASSAGE_YELLOW') return 'yellow';
  if (type === 'OPENPVP_RED' || type === 'PASSAGE_RED') return 'red';
  if (/^OPENPVP_BLACK_\d$/.test(type) || type === 'PASSAGE_BLACK') return 'black';
  if (type.startsWith('TUNNEL_')) return 'avalon';
  return null;
}

interface Zone {
  id: string;
  name: string;
  kind: ZoneKind;
  /** Tier del mapa (1-8), sacado del nombre del archivo; 0 si no lo tiene. */
  tier: number;
  /** Camino de Avalon donde se puede construir un HO (solo se guarda si es true). */
  hideout?: true;
}

async function main() {
  const local = process.argv[2];
  const xml = local ? fs.readFileSync(local, 'utf-8') : await (await fetch(SOURCE)).text();

  const zones = new Map<string, Zone>();
  const exits = new Map<string, string[]>();
  const clusterRe = /<cluster ([^>]*)>([\s\S]*?)<\/cluster>/g;
  const attr = (s: string, name: string) => new RegExp(`\\b${name}="([^"]*)"`).exec(s)?.[1] ?? '';
  for (const m of xml.matchAll(clusterRe)) {
    const head = m[1];
    const kind = kindOf(attr(head, 'type'));
    const id = attr(head, 'id');
    const name = attr(head, 'displayname');
    if (!kind || !id || !name || attr(head, 'enabled') === 'false') continue;
    const tier = Number(/_T(\d)_/.exec(attr(head, 'file'))?.[1] ?? 0);
    const zone: Zone = { id, name, kind, tier };
    if (attr(head, 'type').startsWith('TUNNEL_HIDEOUT')) zone.hideout = true;
    zones.set(id, zone);
    const targets: string[] = [];
    for (const e of m[2].matchAll(/<exit ([^>]*)\/>/g)) {
      if (attr(e[1], 'targettype') !== 'Cluster') continue;
      const target = attr(e[1], 'targetid').split('@')[1];
      if (target) targets.push(target);
    }
    exits.set(id, targets);
  }

  // Un nombre puede repetirse (variantes del mismo mapa): se queda la primera zona con ese nombre y
  // las conexiones de las demás pasan a ella.
  const canonical = new Map<string, string>();
  const byName = new Map<string, string>();
  for (const z of zones.values()) {
    const first = byName.get(z.name);
    if (first) canonical.set(z.id, first);
    else {
      byName.set(z.name, z.id);
      canonical.set(z.id, z.id);
    }
  }

  const links = new Set<string>();
  for (const [from, targets] of exits) {
    for (const to of targets) {
      const a = canonical.get(from);
      const b = canonical.get(to);
      if (!a || !b || a === b) continue;
      links.add([a, b].sort().join('|'));
    }
  }

  // Las ciudades reales y su ciudad portal en Tierras Lejanas se unen con el portal de la ciudad,
  // que no viene como salida en el volcado.
  for (const city of ['Martlock', 'Thetford', 'Bridgewatch', 'Lymhurst', 'Fort Sterling']) {
    const a = byName.get(city);
    const b = byName.get(`${city} Portal`);
    if (a && b) links.add([a, b].sort().join('|'));
  }

  const out = {
    source: SOURCE,
    zones: [...byName.values()].map((id) => zones.get(id)!).sort((a, b) => a.name.localeCompare(b.name)),
    links: [...links].sort().map((l) => l.split('|')),
  };
  fs.writeFileSync(OUT, JSON.stringify(out));
  const count = (k: ZoneKind) => out.zones.filter((z) => z.kind === k).length;
  console.log(`${out.zones.filter((z) => z.hideout).length} Caminos de Avalon admiten HO`);
  console.log(
    `${out.zones.length} zonas (ciudades ${count('city')}, azules ${count('blue')}, amarillas ${count('yellow')}, rojas ${count('red')}, ` +
      `negras ${count('black')}, Avalon ${count('avalon')}) y ${out.links.length} conexiones fijas → ${path.relative(process.cwd(), OUT)}`
  );
}

void main();
