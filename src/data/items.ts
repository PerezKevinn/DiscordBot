/**
 * Catálogo de ítems de Albion Online, con los nombres oficiales en español, para las builds por rol.
 * itemCatalog.json se genera con scripts/buildItemCatalog.ts (npm run items:update).
 */
import catalog from './itemCatalog.json';

/** Hueco de equipo de una build. */
export type ItemSlot = 'weapon' | 'offhand' | 'head' | 'armor' | 'shoes' | 'cape' | 'mount' | 'food' | 'potion';

/** Ítem del catálogo. */
export interface CatalogItem {
  /** Sin tier para el equipo (MAIN_MACE_HELL); con tier para monturas y consumibles (T8_MEAL_STEW). */
  id: string;
  slot: ItemSlot;
  /** Nombre oficial en español. */
  name: string;
  /** Nombre en inglés, para poder buscar también en inglés. */
  en: string;
  /** Id para el servicio oficial de iconos. */
  icon: string;
  tier?: number;
}

/** Orden y nombres de los huecos de una build, como en el juego. shortPt es el nombre corto en portugués. */
export const BUILD_SLOTS: Array<{ slot: ItemSlot; label: string; short: string; shortPt: string; emoji: string }> = [
  { slot: 'weapon', label: 'Arma', short: 'Arma', shortPt: 'Arma', emoji: '⚔️' },
  { slot: 'offhand', label: 'Mano secundaria', short: 'Secund.', shortPt: 'Secund.', emoji: '🛡️' },
  { slot: 'head', label: 'Cabeza', short: 'Cabeza', shortPt: 'Cabeça', emoji: '🪖' },
  { slot: 'armor', label: 'Armadura', short: 'Armadura', shortPt: 'Armadura', emoji: '🥋' },
  { slot: 'shoes', label: 'Botas', short: 'Botas', shortPt: 'Botas', emoji: '👢' },
  { slot: 'cape', label: 'Capa', short: 'Capa', shortPt: 'Capa', emoji: '🧣' },
  { slot: 'food', label: 'Comida', short: 'Comida', shortPt: 'Comida', emoji: '🍲' },
  { slot: 'potion', label: 'Poción', short: 'Poción', shortPt: 'Poção', emoji: '🧪' },
  { slot: 'mount', label: 'Montura', short: 'Montura', shortPt: 'Montaria', emoji: '🐎' },
];

const ITEMS = catalog as CatalogItem[];
const BY_ID = new Map(ITEMS.map((i) => [i.id, i]));

/** Busca un ítem por id. */
export function getItem(id: string | undefined): CatalogItem | undefined {
  return id ? BY_ID.get(id) : undefined;
}

/** Indica si es un arma a dos manos, en cuyo caso no hay mano secundaria. */
export function isTwoHanded(id: string | undefined): boolean {
  return Boolean(id && id.startsWith('2H_'));
}

const norm = (s: string) =>
  s
    .toLowerCase()
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '');

/**
 * Busca por nombre en español o inglés, sin distinguir tildes ni mayúsculas, opcionalmente en un
 * solo hueco. Primero van los que empiezan por el texto buscado y después los que lo contienen.
 */
export function searchItems(query: string, slot?: ItemSlot, limit = 30): CatalogItem[] {
  const q = norm(query.trim());
  const pool = slot ? ITEMS.filter((i) => i.slot === slot) : ITEMS;
  if (!q) return pool.slice(0, limit);
  const starts: CatalogItem[] = [];
  const contains: CatalogItem[] = [];
  for (const i of pool) {
    const es = norm(i.name);
    const en = norm(i.en);
    if (es.startsWith(q) || en.startsWith(q)) starts.push(i);
    else if (es.includes(q) || en.includes(q)) contains.push(i);
    if (starts.length >= limit) break;
  }
  return [...starts, ...contains].slice(0, limit);
}

/** URL del icono oficial (servicio de render de Albion Online), con el encantamiento si lo tiene. */
export function itemIconUrl(item: CatalogItem, size = 128, enchant = 0): string {
  return `https://render.albiononline.com/v1/item/${encodeURIComponent(enchantedIcon(item, enchant))}.png?size=${size}`;
}

/**
 * Ítem del catálogo para un id de la API con tier y encantamiento (T8_MAIN_SWORD@2): el equipo se
 * busca sin tier y las monturas y consumibles, con tier. undefined si no está en el catálogo (p. ej.
 * bolsas o ítems nuevos).
 */
export function itemFromApiType(type: string): CatalogItem | undefined {
  const noEnchant = type.replace(/@\d+$/, '');
  return getItem(noEnchant) ?? getItem(noEnchant.replace(/^T\d+_/, ''));
}

/** URL del icono oficial de un id de la API tal cual, con su tier, encantamiento y calidad. */
export function apiItemIconUrl(type: string, quality = 1, size = 128): string {
  return `https://render.albiononline.com/v1/item/${encodeURIComponent(type)}.png?size=${size}&quality=${quality}`;
}

/**
 * Encantamiento máximo de un hueco: .4 en el equipo y la capa, .3 en comida y pociones, ninguno en
 * las monturas.
 */
export function maxEnchant(slot: ItemSlot): number {
  if (slot === 'mount') return 0;
  return slot === 'food' || slot === 'potion' ? 3 : 4;
}

/** Encantamiento de un hueco dentro de lo que admite: un número entero de 0 a maxEnchant(slot). */
export function clampEnchant(slot: ItemSlot, n: unknown): number {
  const v = typeof n === 'number' && Number.isFinite(n) ? Math.trunc(n) : 0;
  return Math.min(Math.max(v, 0), maxEnchant(slot));
}

/** Id del icono con encantamiento (T8_MAIN_MACE_HELL@2); sin encantamiento, el del catálogo. */
export function enchantedIcon(item: CatalogItem, enchant = 0): string {
  const n = clampEnchant(item.slot, enchant);
  return n > 0 ? `${item.icon}@${n}` : item.icon;
}

/** Texto del encantamiento para mostrarlo junto al ítem: ".2", o "" si es .0. */
export function enchantLabel(enchant = 0): string {
  return enchant > 0 ? `.${enchant}` : '';
}

/** Catálogo completo (lo descarga el panel una vez para su buscador). */
export function allItems(): readonly CatalogItem[] {
  return ITEMS;
}
