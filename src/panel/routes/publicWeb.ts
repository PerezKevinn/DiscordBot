/**
 * Lo que la web pública (massup.shop) le pide al bot, sin sesión y solo de lectura: la nota de top.gg,
 * las fotos de quienes escribieron las reseñas y los comandos de la demo. La web lo llama en su propio
 * dominio y web/vercel.json lo trae aquí.
 */
import type { FastifyRequest } from 'fastify';
import { AlbionError } from '../../utils/albion';
import { topggScore } from '../../utils/botLists';
import { reviewAvatar } from '../../utils/reviewAvatars';
import { PanelContext } from '../context';
import { DemoReply, demoLoot, demoPing, demoRoute, demoStats } from '../demoReplies';
import { HttpError } from '../http';

/** Consultas a la API de Albion a la vez y por minuto entre todas las visitas, para no quitarle sitio a los servidores. */
const MAX_STATS_AT_ONCE = 2;
const MAX_STATS_PER_MINUTE = 40;
/** Cada banner de /ping se dibuja una vez y se repite este tiempo. */
const PING_TTL_MS = 5 * 60 * 1000;
const MAX_PINGS = 60;

/** Demasiadas consultas a la vez: la web enseña un ejemplo. No es un fallo, así que no se avisa de él. */
class BusyError extends Error {}

/**
 * Quién hace la petición. Las visitas llegan a través de Vercel, que manda su IP en esta cabecera. Se
 * puede falsificar llamando directamente al panel, y por eso /stats tiene además un tope para todos.
 */
const visitor = (req: FastifyRequest) => String(req.headers['x-vercel-forwarded-for'] ?? req.ip).slice(0, 64);

export function registerPublicWebRoutes({ app, client }: PanelContext) {
  app.get('/api/public/topgg', { config: { rateLimit: { max: 60, timeWindow: '1 minute' } } }, async (_req, reply) => {
    const score = await topggScore();
    if (!score) return reply.status(404).send({ error: 'Sin nota de top.gg' });
    return reply.header('Cache-Control', 'public, max-age=600, s-maxage=3600').send(score);
  });

  app.get('/api/public/avatar/:author', { config: { rateLimit: { max: 120, timeWindow: '1 minute', keyGenerator: visitor } } }, async (req, reply) => {
    const image = await reviewAvatar(client, (req.params as { author: string }).author);
    if (!image) return reply.status(404).header('Cache-Control', 'no-store').send({ error: 'Sin foto' });
    return reply.header('Cache-Control', 'public, max-age=86400, s-maxage=86400').type('image/webp').send(image);
  });

  // ---------- Comandos de la demo ----------

  let running = 0;
  let minute = { start: 0, count: 0 };
  async function stats(name: string, server: string): Promise<DemoReply> {
    const now = Date.now();
    if (now - minute.start >= 60_000) minute = { start: now, count: 0 };
    if (running >= MAX_STATS_AT_ONCE || minute.count >= MAX_STATS_PER_MINUTE) throw new BusyError('Hay muchas consultas a la vez');
    minute.count++;
    running++;
    try {
      return await demoStats(name, server);
    } finally {
      running--;
    }
  }

  const pings = new Map<string, { until: number; reply: Promise<DemoReply | null> }>();
  async function ping(type: string, role: string, lang: 'es' | 'pt'): Promise<DemoReply> {
    const key = `${lang}:${type}:${role}`;
    const now = Date.now();
    let hit = pings.get(key);
    if (!hit || now >= hit.until) {
      hit = { until: now + PING_TTL_MS, reply: demoPing(type, role || undefined, lang, now) };
      hit.reply.then((r) => r ?? pings.delete(key), () => pings.delete(key)); // Lo que no existe o falla no ocupa sitio.
      if (pings.size >= MAX_PINGS) pings.delete(pings.keys().next().value as string);
      pings.set(key, hit);
    }
    const reply = await hit.reply;
    if (!reply) throw new HttpError(400, 'Contenido o rol no válido');
    return reply;
  }

  app.get('/api/public/demo/:command', { config: { rateLimit: { max: 30, timeWindow: '1 minute', keyGenerator: visitor } } }, async (req, reply) => {
    const q = req.query as Record<string, unknown>;
    const text = (key: string) => (typeof q[key] === 'string' ? (q[key] as string).slice(0, 80) : '');
    const run: Record<string, () => DemoReply | Promise<DemoReply>> = {
      stats: () => stats(text('name'), text('server')),
      route: () => demoRoute(text('from'), text('to'), text('avoid') === '1'),
      ping: () => ping(text('type'), text('role'), text('lang') === 'pt' ? 'pt' : 'es'),
      loot: () => demoLoot({ total: text('total'), tax: text('tax'), seller: text('seller'), players: text('players') }),
    };
    const { command } = req.params as { command: string };
    if (!Object.hasOwn(run, command)) throw new HttpError(404, 'Ese comando no está en la demo');
    reply.header('Cache-Control', 'no-store');
    try {
      return reply.send(await run[command]());
    } catch (err) {
      if (err instanceof AlbionError || err instanceof BusyError) return reply.status(503).send({ error: err.message });
      throw err;
    }
  });
}
