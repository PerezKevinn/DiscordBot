/**
 * Inteligencia de gremios rivales (/rival): qué hace un gremio de Albion según sus kills recientes
 * del killboard, y cómo nos va contra él según el histórico del killboard del servidor.
 *
 * - Sus kills salen de la API (/events?guildId, la misma ruta del killboard): horas de actividad,
 *   armas que más usan, jugadores más peligrosos, tamaño de grupo, IP y a qué gremios cazan.
 *   La API solo da los eventos en los que el gremio mata, no sus muertes.
 * - El cara a cara sale de killstats (solo si el servidor tiene el killboard activo): kills y muertes
 *   contra ese gremio en los últimos 35 días.
 *
 * El análisis de un gremio se guarda en memoria CACHE_MS para no repetir 3 peticiones pesadas
 * (unos 20 KB por evento) cada vez que alguien pregunta por el mismo gremio.
 */
import { itemFromApiType } from '../data/items';
import { AlbionServer, EventPlayer, getGuildEvents, KillEvent } from './albion';
import { fallbackItemName } from './killfeedCard';
import { StatEvent } from './killStats';

/** Páginas de 51 eventos que se piden por gremio (la API da como mucho 51 por página). */
export const RIVAL_PAGES = 3;
const PAGE_SIZE = 51;
const CACHE_MS = 20 * 60 * 1000;
const MAX_CACHE = 200;

export interface RivalReport {
  guildId: string;
  /** Kills analizadas. */
  events: number;
  /** Desde y hasta qué kill (ms). */
  from?: number;
  to?: number;
  /** Kills por hora del día en UTC (hora del juego), 24 casillas. */
  hours: number[];
  /** Franja de 3 h con más kills: hora de inicio en UTC. */
  peakHour?: number;
  /** Armas de su gente en sus kills: [nombre sin tier, veces]. */
  weapons: Array<[string, number]>;
  /** Sus jugadores con más kills (asesino o participante): [nombre, kills]. */
  players: Array<[string, number]>;
  /** Gremios de sus víctimas: [gremio, kills]. */
  victims: Array<[string, number]>;
  /** Mediana de jugadores en cada kill (de los dos lados del grupo que mata). */
  medianGroup: number;
  /** IP media de su gente en las kills. */
  avgIp: number;
  /** Fama total de sus kills. */
  fame: number;
  /** Reparto por tamaño de grupo: solo/pequeño (1-5), grupo (6-20) y masa (21+). */
  styles: { small: number; group: number; mass: number };
}

/** Nombre del arma sin tier ni encantamiento ("T8_MAIN_SWORD@2" → "Espada ancha"). */
export function weaponName(type: string): string {
  return itemFromApiType(type)?.name ?? fallbackItemName(type);
}

function ranking(counts: Map<string, number>, max: number): Array<[string, number]> {
  return [...counts].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0])).slice(0, max);
}

function median(nums: number[]): number {
  if (!nums.length) return 0;
  const s = [...nums].sort((a, b) => a - b);
  const mid = Math.floor(s.length / 2);
  return s.length % 2 ? s[mid] : Math.round((s[mid - 1] + s[mid]) / 2);
}

/** Hora UTC de inicio de la franja de 3 h (que puede pasar de medianoche) con más kills. */
export function peakWindow(hours: number[]): number | undefined {
  let best = -1;
  let bestAt: number | undefined;
  for (let h = 0; h < 24; h++) {
    const n = hours[h] + hours[(h + 1) % 24] + hours[(h + 2) % 24];
    if (n > best) {
      best = n;
      bestAt = h;
    }
  }
  return best > 0 ? bestAt : undefined;
}

/** Analiza las kills de un gremio. Solo cuenta a los suyos (asesino y participantes de ese gremio). */
export function analyzeRival(guildId: string, events: KillEvent[], max = 5): RivalReport {
  const hours = new Array<number>(24).fill(0);
  const weapons = new Map<string, number>();
  const players = new Map<string, number>();
  const victims = new Map<string, number>();
  const groups: number[] = [];
  const styles = { small: 0, group: 0, mass: 0 };
  let ipSum = 0;
  let ipCount = 0;
  let fame = 0;
  let from: number | undefined;
  let to: number | undefined;
  const seen = new Set<number>();

  for (const e of events) {
    if (seen.has(e.id)) continue;
    seen.add(e.id);
    // Los suyos en este evento, sin repetir (el asesino también sale entre los participantes).
    const ours = new Map<string, EventPlayer>();
    for (const p of [e.killer, ...e.participants]) if (p.guildId === guildId && !ours.has(p.id)) ours.set(p.id, p);
    if (!ours.size) continue;

    hours[new Date(e.at).getUTCHours()]++;
    from = from === undefined ? e.at : Math.min(from, e.at);
    to = to === undefined ? e.at : Math.max(to, e.at);
    fame += e.fame;
    victims.set(e.victim.guildName || 'Sin gremio', (victims.get(e.victim.guildName || 'Sin gremio') ?? 0) + 1);
    const size = Math.max(e.groupSize, ours.size);
    groups.push(size);
    if (size <= 5) styles.small++;
    else if (size <= 20) styles.group++;
    else styles.mass++;

    for (const p of ours.values()) {
      players.set(p.name, (players.get(p.name) ?? 0) + 1);
      const main = p.equipment.MainHand?.type;
      if (main) {
        const name = weaponName(main);
        weapons.set(name, (weapons.get(name) ?? 0) + 1);
      }
      if (p.ip > 0) {
        ipSum += p.ip;
        ipCount++;
      }
    }
  }

  return {
    guildId,
    events: groups.length,
    from,
    to,
    hours,
    peakHour: peakWindow(hours),
    weapons: ranking(weapons, max),
    players: ranking(players, max),
    victims: ranking(victims, max),
    medianGroup: median(groups),
    avgIp: ipCount ? Math.round(ipSum / ipCount) : 0,
    fame,
    styles,
  };
}

/** Cómo nos va contra un gremio, según el histórico del killboard del servidor. */
export interface HeadToHead {
  kills: number;
  deaths: number;
  valueWon: number;
  valueLost: number;
  /** Suyos que más veces mataron a los nuestros: [nombre, muertes nuestras]. */
  threats: Array<[string, number]>;
  /** Suyos que más veces cayeron a manos nuestras: [nombre, veces]. */
  prey: Array<[string, number]>;
}

/** Cara a cara contra el gremio de nombre rivalName (el histórico guarda el nombre, no el id). */
export function headToHead(stats: StatEvent[], rivalName: string, max = 3): HeadToHead {
  const target = rivalName.toLowerCase();
  const threats = new Map<string, number>();
  const prey = new Map<string, number>();
  const h: HeadToHead = { kills: 0, deaths: 0, valueWon: 0, valueLost: 0, threats: [], prey: [] };
  for (const e of stats) {
    if (e.otherGuild?.toLowerCase() !== target) continue;
    if (e.kind === 'kill') {
      h.kills++;
      h.valueWon += e.value;
      prey.set(e.otherName, (prey.get(e.otherName) ?? 0) + 1);
    } else {
      h.deaths++;
      h.valueLost += e.value;
      threats.set(e.otherName, (threats.get(e.otherName) ?? 0) + 1);
    }
  }
  h.threats = ranking(threats, max);
  h.prey = ranking(prey, max);
  return h;
}

// ---------- Consulta a la API con caché ----------

const cache = new Map<string, { at: number; events: KillEvent[] }>();

/**
 * Últimas kills de un gremio (hasta RIVAL_PAGES × 51), de la caché si se pidieron hace menos de
 * CACHE_MS. Para en la primera página incompleta.
 */
export async function fetchRivalEvents(server: AlbionServer, guildId: string, now = Date.now()): Promise<KillEvent[]> {
  const key = `${server}:${guildId}`;
  const hit = cache.get(key);
  if (hit && now - hit.at < CACHE_MS) return hit.events;
  const events: KillEvent[] = [];
  for (let page = 0; page < RIVAL_PAGES; page++) {
    const list = await getGuildEvents(server, guildId, page * PAGE_SIZE, PAGE_SIZE, { background: false });
    events.push(...list);
    if (list.length < PAGE_SIZE) break;
  }
  if (cache.size >= MAX_CACHE) cache.delete(cache.keys().next().value as string);
  cache.set(key, { at: now, events });
  return events;
}
