/**
 * Directorios de bots (top.gg, discordbotlist.com, discord.bots.gg): publica el número de servidores
 * y recibe los votos por webhook.
 *
 * - Cada directorio se activa solo si su token está en el .env (TOPGG_TOKEN, DBL_TOKEN, DBOTSGG_TOKEN).
 *   El número de servidores se envía al arrancar y cada 30 min, solo si ha cambiado (o cada 6 h aunque no).
 * - Votos: top.gg y discordbotlist.com llaman a <PANEL_URL>/webhooks/topgg y /webhooks/dbl con la clave
 *   que pongas en su web (TOPGG_WEBHOOK_SECRET, DBL_WEBHOOK_SECRET) en la cabecera Authorization.
 *   Se guarda la fecha del último voto de cada usuario en data/votes.json para /votar.
 */
import crypto from 'crypto';
import fs from 'fs';
import path from 'path';
import { Client } from 'discord.js';
import { reportError } from './alerts';

const POST_EVERY_MS = 30 * 60 * 1000;
const FORCE_POST_MS = 6 * 60 * 60 * 1000;
/** En top.gg y discordbotlist.com se puede votar cada 12 h. */
export const VOTE_COOLDOWN_MS = 12 * 60 * 60 * 1000;
const MAX_VOTERS = 50_000;
const STORE = path.join(process.cwd(), 'data', 'votes.json');

export type VoteSite = 'topgg' | 'dbl';

interface BotList {
  name: string;
  token: () => string | undefined;
  request: (botId: string, guilds: number) => { url: string; body: Record<string, number> };
}

const LISTS: BotList[] = [
  {
    name: 'top.gg',
    token: () => process.env.TOPGG_TOKEN?.trim() || undefined,
    request: (id, guilds) => ({ url: `https://top.gg/api/bots/${id}/stats`, body: { server_count: guilds } }),
  },
  {
    name: 'discordbotlist.com',
    token: () => process.env.DBL_TOKEN?.trim() || undefined,
    request: (id, guilds) => ({ url: `https://discordbotlist.com/api/v1/bots/${id}/stats`, body: { guilds } }),
  },
  {
    name: 'discord.bots.gg',
    token: () => process.env.DBOTSGG_TOKEN?.trim() || undefined,
    request: (id, guilds) => ({ url: `https://discord.bots.gg/api/v1/bots/${id}/stats`, body: { guildCount: guilds } }),
  },
];

// ---------- Número de servidores ----------

const lastPosted = new Map<string, { count: number; at: number }>();

/** ¿Toca enviar? Solo si el número cambió o hace mucho del último envío. */
export function shouldPost(last: { count: number; at: number } | undefined, count: number, now: number): boolean {
  return !last || last.count !== count || now - last.at >= FORCE_POST_MS;
}

async function postStats(client: Client<true>): Promise<void> {
  const count = client.guilds.cache.size;
  const now = Date.now();
  for (const list of LISTS) {
    const token = list.token();
    if (!token || !shouldPost(lastPosted.get(list.name), count, now)) continue;
    const { url, body } = list.request(client.user.id, count);
    try {
      const res = await fetch(url, {
        method: 'POST',
        headers: { Authorization: token, 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
        signal: AbortSignal.timeout(10_000),
      });
      if (!res.ok) throw new Error(`HTTP ${res.status}: ${(await res.text().catch(() => '')).slice(0, 200)}`);
      lastPosted.set(list.name, { count, at: now });
    } catch (err) {
      void reportError(`Directorio ${list.name} · servidores`, err);
    }
  }
}

/** Arranca el envío periódico. No hace nada si no hay ningún token configurado. */
export function startBotLists(client: Client<true>): void {
  if (!LISTS.some((l) => l.token())) return;
  void postStats(client);
  setInterval(() => void postStats(client), POST_EVERY_MS).unref();
}

// ---------- Votos ----------

interface VoteStore {
  /** userId -> último voto (ms) en cada directorio. */
  voters: Record<string, Partial<Record<VoteSite, number>>>;
  /** Total de votos recibidos por directorio. */
  totals: Partial<Record<VoteSite, number>>;
}

let cache: VoteStore | null = null;

function load(): VoteStore {
  if (cache) return cache;
  try {
    cache = JSON.parse(fs.readFileSync(STORE, 'utf-8')) as VoteStore;
  } catch {
    cache = { voters: {}, totals: {} };
  }
  cache.voters ??= {};
  cache.totals ??= {};
  return cache;
}

function save(store: VoteStore): void {
  fs.mkdirSync(path.dirname(STORE), { recursive: true });
  const tmp = `${STORE}.tmp`;
  fs.writeFileSync(tmp, JSON.stringify(store), 'utf-8');
  fs.renameSync(tmp, STORE);
}

/** Secreto del webhook de votos de cada directorio (vacío = webhook desactivado). */
export function webhookSecret(site: VoteSite): string | undefined {
  const value = site === 'topgg' ? process.env.TOPGG_WEBHOOK_SECRET : process.env.DBL_WEBHOOK_SECRET;
  return value?.trim() || undefined;
}

/** Compara la cabecera Authorization con el secreto en tiempo constante. */
export function isValidVoteAuth(header: unknown, secret: string): boolean {
  if (typeof header !== 'string') return false;
  const a = crypto.createHash('sha256').update(header).digest();
  const b = crypto.createHash('sha256').update(secret).digest();
  return crypto.timingSafeEqual(a, b);
}

/**
 * Saca el id del votante del cuerpo del webhook: top.gg manda { user, type: 'upvote' | 'test' } y
 * discordbotlist.com { id, username }. Devuelve null si no es un voto válido.
 */
export function parseVote(site: VoteSite, body: unknown): { userId: string; test: boolean } | null {
  if (!body || typeof body !== 'object') return null;
  const b = body as Record<string, unknown>;
  const userId = String(site === 'topgg' ? b.user ?? '' : b.id ?? '');
  if (!/^\d{15,25}$/.test(userId)) return null;
  return { userId, test: site === 'topgg' && b.type === 'test' };
}

/** Guarda un voto. Los de prueba no cuentan. */
export function recordVote(site: VoteSite, userId: string, now = Date.now()): void {
  const store = load();
  store.voters[userId] = { ...store.voters[userId], [site]: now };
  store.totals[site] = (store.totals[site] ?? 0) + 1;
  // Tope de tamaño: fuera los votantes más antiguos.
  const ids = Object.keys(store.voters);
  if (ids.length > MAX_VOTERS) {
    const latest = (id: string) => Math.max(0, ...Object.values(store.voters[id]).map((v) => v ?? 0));
    ids.sort((a, b) => latest(a) - latest(b));
    for (const id of ids.slice(0, ids.length - MAX_VOTERS)) delete store.voters[id];
  }
  save(store);
}

/** Último voto de un usuario en un directorio, o undefined si no ha votado. */
export function lastVote(site: VoteSite, userId: string): number | undefined {
  return load().voters[userId]?.[site];
}

/** Página de votos de cada directorio activo (con su token o su webhook configurado). */
export function voteLinks(botId: string): { site: VoteSite; name: string; url: string }[] {
  const links: { site: VoteSite; name: string; url: string }[] = [];
  if (process.env.TOPGG_TOKEN?.trim() || webhookSecret('topgg')) {
    links.push({ site: 'topgg', name: 'top.gg', url: `https://top.gg/bot/${botId}/vote` });
  }
  if (process.env.DBL_TOKEN?.trim() || webhookSecret('dbl')) {
    links.push({ site: 'dbl', name: 'Discord Bot List', url: `https://discordbotlist.com/bots/${botId}/upvote` });
  }
  return links;
}

/** Solo para los tests. */
export function _resetVotesForTests(): void {
  cache = { voters: {}, totals: {} };
}
