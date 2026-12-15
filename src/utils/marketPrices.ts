/**
 * Precios del mercado para estimar lo que vale el equipo de una kill. La API oficial no da
 * precios, así que se usan los del Albion Online Data Project (https://www.albion-online-data.com),
 * que recoge la comunidad con su cliente. Son orientativos: puede haber ítems sin datos recientes.
 *
 * Por ítem y calidad se toma la mediana del precio mínimo de venta en las ciudades con datos de los
 * últimos días (sin el Mercado Negro, que solo compra). Si no hay datos de esa calidad, se usa la
 * mediana de las demás. Las respuestas se guardan una hora en memoria.
 */
import { AlbionServer, EventItem, EVENT_SLOTS, KillEvent } from './albion';

const HOSTS: Record<AlbionServer, string> = {
  americas: 'https://west.albion-online-data.com',
  europe: 'https://europe.albion-online-data.com',
  asia: 'https://east.albion-online-data.com',
};

const TTL_MS = 60 * 60 * 1000;
/** Precios más viejos que esto no cuentan. */
const MAX_AGE_MS = 7 * 24 * 60 * 60 * 1000;
const TIMEOUT_MS = 10_000;
/** Ítems por petición, para no pasarse con la longitud de la URL. */
const BATCH = 40;
const MAX_CACHE = 5000;
const ITEM_RE = /^T\d+_[A-Z0-9_]+(@\d+)?$/;

/** Fila de /api/v2/stats/prices. */
export interface ApiPrice {
  item_id: string;
  city: string;
  quality: number;
  sell_price_min: number;
  sell_price_min_date: string;
}

/** Precio por calidad (1-5) de un ítem; 0 o ausente si no hay datos. */
type QualityPrices = Partial<Record<number, number>>;

const cache = new Map<string, { at: number; prices: QualityPrices }>();

function median(values: number[]): number {
  if (!values.length) return 0;
  const s = [...values].sort((a, b) => a - b);
  const m = Math.floor(s.length / 2);
  return s.length % 2 ? s[m] : Math.round((s[m - 1] + s[m]) / 2);
}

/** Agrupa las filas de la API en precio por ítem y calidad. */
export function summarizePrices(rows: ApiPrice[], now = Date.now()): Map<string, QualityPrices> {
  const byKey = new Map<string, number[]>();
  for (const r of rows) {
    if (!r || !r.item_id || r.sell_price_min <= 0 || /black ?market/i.test(r.city)) continue;
    const at = Date.parse(r.sell_price_min_date.endsWith('Z') ? r.sell_price_min_date : `${r.sell_price_min_date}Z`);
    if (Number.isNaN(at) || now - at > MAX_AGE_MS) continue;
    const key = `${r.item_id}|${r.quality}`;
    byKey.set(key, [...(byKey.get(key) ?? []), r.sell_price_min]);
  }
  const out = new Map<string, QualityPrices>();
  for (const [key, values] of byKey) {
    const [id, q] = key.split('|');
    const p = out.get(id) ?? {};
    p[Number(q)] = median(values);
    out.set(id, p);
  }
  return out;
}

/** Precio unitario de un ítem en una calidad, o de las demás calidades si esa no tiene datos. */
export function priceFor(prices: QualityPrices | undefined, quality: number): number {
  if (!prices) return 0;
  const exact = prices[quality];
  if (exact) return exact;
  return median(Object.values(prices).filter((v): v is number => !!v));
}

/** Precios de varios ítems en una región. Los que fallen quedan sin precio. */
async function getPrices(server: AlbionServer, ids: string[]): Promise<Map<string, QualityPrices>> {
  const now = Date.now();
  const out = new Map<string, QualityPrices>();
  const missing: string[] = [];
  for (const id of new Set(ids)) {
    if (!ITEM_RE.test(id)) continue;
    const hit = cache.get(`${server}:${id}`);
    if (hit && now - hit.at < TTL_MS) out.set(id, hit.prices);
    else missing.push(id);
  }
  for (let i = 0; i < missing.length; i += BATCH) {
    const batch = missing.slice(i, i + BATCH);
    try {
      const url = `${HOSTS[server]}/api/v2/stats/prices/${batch.map(encodeURIComponent).join(',')}.json?qualities=1,2,3,4,5`;
      const res = await fetch(url, { signal: AbortSignal.timeout(TIMEOUT_MS), headers: { Accept: 'application/json' } });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const summary = summarizePrices((await res.json()) as ApiPrice[], now);
      for (const id of batch) {
        const prices = summary.get(id) ?? {};
        if (cache.size >= MAX_CACHE) cache.delete(cache.keys().next().value as string);
        cache.set(`${server}:${id}`, { at: now, prices });
        out.set(id, prices);
      }
    } catch (err) {
      console.warn('[precios] No se pudieron leer los precios del mercado:', (err as Error).message);
    }
  }
  return out;
}

/** Ítem con su valor estimado (por unidad y total). */
export interface PricedItem extends EventItem {
  unit: number;
  total: number;
}

/** Valor estimado de lo que perdió la víctima. */
export interface EventValue {
  /** Equipo puesto + inventario. */
  total: number;
  equipment: number;
  inventory: number;
  /** Inventario con precios, de más a menos valioso (los sin precio al final). */
  inventoryItems: PricedItem[];
  /** Ítems sin precio conocido (no suman al total). */
  unpriced: number;
}

/** Calcula el valor con los precios dados (separado de la red para poder probarlo). */
export function valueWith(e: KillEvent, prices: Map<string, QualityPrices>): EventValue {
  const price = (it: EventItem): PricedItem => {
    const unit = priceFor(prices.get(it.type), it.quality);
    return { ...it, unit, total: unit * (it.count || 1) };
  };
  let unpriced = 0;
  const equip = EVENT_SLOTS.map((s) => e.victim.equipment[s]).filter((it): it is EventItem => !!it).map(price);
  const inv = e.inventory.map(price).sort((a, b) => b.total - a.total);
  for (const it of [...equip, ...inv]) if (!it.unit) unpriced++;
  const equipment = equip.reduce((s, it) => s + it.total, 0);
  const inventory = inv.reduce((s, it) => s + it.total, 0);
  return { total: equipment + inventory, equipment, inventory, inventoryItems: inv, unpriced };
}

/** Valor estimado del equipo y el inventario de la víctima, con los precios de su región. */
export async function estimateEventValue(e: KillEvent): Promise<EventValue> {
  const ids = [...EVENT_SLOTS.map((s) => e.victim.equipment[s]?.type), ...e.inventory.map((it) => it.type)].filter((t): t is string => !!t);
  return valueWith(e, await getPrices(e.server, ids));
}

/** Valor estimado de una lista de ítems (p. ej. el equipo perdido de un regear) en una región. */
export async function estimateItems(server: AlbionServer, items: EventItem[]): Promise<{ total: number; unpriced: number }> {
  const prices = await getPrices(server, items.map((it) => it.type));
  let total = 0;
  let unpriced = 0;
  for (const it of items) {
    const unit = priceFor(prices.get(it.type), it.quality);
    if (!unit) unpriced++;
    total += unit * (it.count || 1);
  }
  return { total, unpriced };
}
