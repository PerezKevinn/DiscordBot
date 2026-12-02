/**
 * Catálogo de zonas de Albion Online para las rutas (generado por scripts/buildZoneCatalog.ts):
 * nombre, tipo y tier de cada zona pública, y las conexiones fijas entre ellas. Los nombres de
 * los mapas son los del juego, que no se traducen.
 */
import catalog from './zoneCatalog.json';

/** Tipo de zona: ciudad, zona azul, amarilla, roja, negra o Camino de Avalon. */
export type ZoneKind = 'city' | 'blue' | 'yellow' | 'red' | 'black' | 'avalon';

/** Zona del catálogo. */
export interface Zone {
  id: string;
  name: string;
  kind: ZoneKind;
  /** Tier del mapa (1-8); 0 si no se conoce. */
  tier: number;
  /** Camino de Avalon donde se puede construir un HO. */
  hideout?: boolean;
}

const ZONES = catalog.zones as Zone[];
const BY_ID = new Map(ZONES.map((z) => [z.id, z]));
const BY_NAME = new Map(ZONES.map((z) => [normalize(z.name), z]));

/** Conexiones fijas entre zonas (salidas normales y portales de ciudad), como pares de ids. */
export const STATIC_LINKS = catalog.links as Array<[string, string]>;

/** Emoji del tipo de zona, para las listas y las rutas. */
export const ZONE_EMOJI: Record<ZoneKind, string> = {
  city: '🏰',
  blue: '🔵',
  yellow: '🟡',
  red: '🔴',
  black: '⚫',
  avalon: '🟣',
};

/** Nombre del tipo de zona. */
export const ZONE_KIND_LABEL: Record<ZoneKind, string> = {
  city: 'Ciudad',
  blue: 'Zona azul',
  yellow: 'Zona amarilla',
  red: 'Zona roja',
  black: 'Tierras Lejanas',
  avalon: 'Caminos de Avalon',
};

/** Ciudades reales con portal a Tierras Lejanas (también Caerleon cuenta como ciudad real). */
export const ROYAL_CITIES = ['Martlock', 'Thetford', 'Bridgewatch', 'Lymhurst', 'Fort Sterling', 'Caerleon'];

function normalize(s: string): string {
  return s
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
}

/** Zona por id. */
export function zoneById(id: string): Zone | undefined {
  return BY_ID.get(id);
}

/** Zona por nombre exacto (sin distinguir mayúsculas, tildes ni guiones). */
export function zoneByName(name: string): Zone | undefined {
  return BY_NAME.get(normalize(name));
}

/** Zona por id o por nombre, como llega de una opción con autocompletado. */
export function resolveZone(value: string): Zone | undefined {
  return zoneById(value) ?? zoneByName(value);
}

/** Todas las zonas del catálogo. */
export function allZones(): readonly Zone[] {
  return ZONES;
}

/**
 * Zonas cuyo nombre contiene el texto, primero las que empiezan por él. Sin texto devuelve las
 * ciudades. Como mucho `max` resultados.
 */
export function searchZones(query: string, max = 25, filter?: (z: Zone) => boolean): Zone[] {
  const q = normalize(query);
  const pool = filter ? ZONES.filter(filter) : ZONES;
  if (!q) return pool.filter((z) => z.kind === 'city').slice(0, max);
  const starts: Zone[] = [];
  const contains: Zone[] = [];
  for (const z of pool) {
    const n = normalize(z.name);
    if (n.startsWith(q)) starts.push(z);
    else if (n.includes(q)) contains.push(z);
    if (starts.length >= max) break;
  }
  return [...starts, ...contains].slice(0, max);
}

/**
 * "🟣 Qiitun-Et-Vynsom" o, con detalle, "⚫ Deadpine Forest T6" y "🟣 Quaent-Vynsum T6 · 🏠 admite HO"
 * en los Caminos de Avalon donde se puede construir un HO.
 */
export function zoneLabel(z: Zone, detailed = false): string {
  const base = `${ZONE_EMOJI[z.kind]} ${z.name}`;
  if (!detailed) return base;
  return `${base}${z.tier ? ` T${z.tier}` : ''}${z.hideout ? ' · 🏠 admite HO' : ''}`;
}
