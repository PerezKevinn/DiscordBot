/**
 * Directorios de bots (top.gg, discordbotlist.com, discord.bots.gg): publica el número de servidores
 * y recibe los votos por webhook.
 *
 * - Cada directorio se activa solo si su token está en el .env (TOPGG_V1_TOKEN o el antiguo TOPGG_TOKEN,
 *   DBL_TOKEN, DBOTSGG_TOKEN).
 *   El número de servidores se envía al arrancar y cada 30 min, solo si ha cambiado (o cada 6 h aunque no).
 * - Votos: top.gg y discordbotlist.com llaman a <PANEL_URL>/webhooks/topgg y /webhooks/dbl con la clave
 *   que pongas en su web (TOPGG_WEBHOOK_SECRET, DBL_WEBHOOK_SECRET) en la cabecera Authorization.
 *   Se guarda la fecha del último voto de cada usuario en SQLite (documento 'votes' de docStore) para /votar.
 */
import crypto from 'crypto';
import { Client } from 'discord.js';
import { reportError } from './alerts';
import { readDoc, SINGLE, writeDoc } from './docStore';

const POST_EVERY_MS = 30 * 60 * 1000;
const FORCE_POST_MS = 6 * 60 * 60 * 1000;
/** En top.gg y discordbotlist.com se puede votar cada 12 h. */
export const VOTE_COOLDOWN_MS = 12 * 60 * 60 * 1000;
const MAX_VOTERS = 50_000;

export type VoteSite = 'topgg' | 'dbl';

interface ListRequest {
  url: string;
  body: Record<string, number>;
  /** POST si no se indica. */
  method?: 'POST' | 'PATCH';
  /** Cabecera Authorization, si no es el token tal cual. */
  auth?: string;
}

interface BotList {
  name: string;
  token: () => string | undefined;
  request: (botId: string, guilds: number) => ListRequest;
}

const topggV1Token = () => process.env.TOPGG_V1_TOKEN?.trim() || undefined;
const topggToken = () => topggV1Token() ?? (process.env.TOPGG_TOKEN?.trim() || undefined);

/** Envío del número de servidores a top.gg: API v1 si hay TOPGG_V1_TOKEN; si no, la v0 con el token antiguo. */
export function topggStatsRequest(botId: string, guilds: number): ListRequest {
  const v1 = topggV1Token();
  const body = { server_count: guilds };
  return v1
    ? { url: 'https://top.gg/api/v1/projects/@me/metrics', method: 'PATCH', auth: `Bearer ${v1}`, body }
    : { url: `https://top.gg/api/bots/${botId}/stats`, body };
}

const LISTS: BotList[] = [
  {
    name: 'top.gg',
    token: topggToken,
    request: topggStatsRequest,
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

// ---------- Nota de top.gg ----------

const SCORE_TTL_MS = 60 * 60 * 1000;
const SCORE_RETRY_MS = 5 * 60 * 1000;

export interface TopggScore {
  /** Nota media, de 0 a 5. */
  score: number;
  count: number;
}
let scoreCache: { value: TopggScore | null; until: number } = { value: null, until: 0 };
let scoreRequest: Promise<TopggScore | null> | null = null;

/** Nota y número de valoraciones de la respuesta de top.gg, o null si no cuadra o aún no hay ninguna. */
export function parseTopggScore(body: unknown): TopggScore | null {
  const b = (body ?? {}) as Record<string, unknown>;
  const { review_score: score, review_count: count } = b;
  if (typeof score !== 'number' || typeof count !== 'number') return null;
  if (!(score >= 0 && score <= 5) || !Number.isInteger(count) || count < 1) return null;
  return { score, count };
}

/**
 * Nota de MassUp en top.gg para la web pública. Necesita TOPGG_V1_TOKEN: la API v1 no admite el token
 * antiguo (TOPGG_TOKEN), y no da el texto de las reseñas. Se guarda 1 h; si top.gg falla, se sigue
 * dando la última nota conocida y se reintenta a los 5 min.
 */
export async function topggScore(now = Date.now()): Promise<TopggScore | null> {
  const token = topggV1Token();
  if (!token) return null;
  if (now < scoreCache.until) return scoreCache.value;
  scoreRequest ??= fetch('https://top.gg/api/v1/projects/@me', {
    headers: { Authorization: `Bearer ${token}` },
    signal: AbortSignal.timeout(10_000),
  })
    .then(async (res) => {
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      scoreCache = { value: parseTopggScore(await res.json()), until: now + SCORE_TTL_MS };
      return scoreCache.value;
    })
    .catch((err) => {
      console.warn('⚠️ No se pudo leer la nota de top.gg:', err instanceof Error ? err.message : err);
      scoreCache.until = now + SCORE_RETRY_MS;
      return scoreCache.value;
    })
    .finally(() => {
      scoreRequest = null;
    });
  return scoreRequest;
}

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
    const { url, body, method = 'POST', auth = token } = list.request(client.user.id, count);
    try {
      const res = await fetch(url, {
        method,
        headers: { Authorization: auth, 'Content-Type': 'application/json' },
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

// ---------- Lista de comandos (discordbotlist.com) ----------

interface ListCommand {
  description?: string;
  description_localizations?: Record<string, string> | null;
  options?: ListCommand[];
  choices?: Array<{ name: string; name_localizations?: Record<string, string> | null }>;
  [key: string]: unknown;
}

/**
 * Comandos para la ficha del directorio, con las descripciones en inglés (las que se ven con
 * Discord en inglés) si las hay: la ficha la leen jugadores de todas partes.
 */
export function commandsForList<T extends object>(commands: T[], locale = 'en-US'): T[] {
  const walk = (c: ListCommand): ListCommand => ({
    ...c,
    ...(c.description ? { description: c.description_localizations?.[locale] ?? c.description } : {}),
    ...(c.options ? { options: c.options.map(walk) } : {}),
    ...(c.choices ? { choices: c.choices.map((ch) => ({ ...ch, name: ch.name_localizations?.[locale] ?? ch.name })) } : {}),
  });
  return commands.map((c) => walk(c as unknown as ListCommand) as unknown as T);
}

/** Cabecera de discordbotlist.com para la lista de comandos: "Bot <token>". */
export function dblAuthHeader(token: string): string {
  return /^Bot\s/i.test(token) ? token : `Bot ${token}`;
}

/** Sube la lista de comandos a discordbotlist.com (una vez al arrancar). */
async function postCommands(client: Client<true>, commands: object[]): Promise<void> {
  const token = process.env.DBL_TOKEN?.trim();
  if (!token || !commands.length) return;
  try {
    const res = await fetch(`https://discordbotlist.com/api/v1/bots/${client.user.id}/commands`, {
      method: 'POST',
      headers: { Authorization: dblAuthHeader(token), 'Content-Type': 'application/json' },
      body: JSON.stringify(commandsForList(commands)),
      signal: AbortSignal.timeout(15_000),
    });
    if (!res.ok) throw new Error(`HTTP ${res.status}: ${(await res.text().catch(() => '')).slice(0, 200)}`);
    console.log(`📋 Lista de ${commands.length} comandos enviada a discordbotlist.com`);
  } catch (err) {
    void reportError('Directorio discordbotlist.com · comandos', err);
  }
}

/**
 * Arranca el envío periódico del número de servidores y sube la lista de comandos. No hace nada
 * si no hay ningún token configurado.
 */
export function startBotLists(client: Client<true>, commands: object[] = []): void {
  if (!LISTS.some((l) => l.token())) return;
  void postCommands(client, commands);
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
    cache = (readDoc<VoteStore>('votes') ?? { voters: {}, totals: {} }) as VoteStore;
  } catch {
    cache = { voters: {}, totals: {} };
  }
  cache.voters ??= {};
  cache.totals ??= {};
  return cache;
}

function save(store: VoteStore): void {
  writeDoc('votes', SINGLE, store);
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
  if (topggToken() || webhookSecret('topgg')) {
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
