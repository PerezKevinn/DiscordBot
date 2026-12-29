/**
 * Panel web de administración (https://panel.massup.shop): API REST, login con Discord, pagos con
 * Mercado Pago (Colombia, COP) y Polar (internacional, USD) y los archivos compilados de dashboard/.
 *
 * Corre dentro del mismo proceso que el bot y usa la misma configuración en memoria, así que un
 * cambio en el panel se ve al instante en Discord. Escucha solo en 127.0.0.1; en producción va
 * detrás de Caddy, que pone el HTTPS.
 *
 * Variables de entorno: PANEL_URL, PANEL_PORT, DISCORD_CLIENT_SECRET, SESSION_SECRET y las de
 * Mercado Pago y Polar (ver src/payments/mercadopago.ts y src/payments/polar.ts).
 */
import fs from 'fs';
import path from 'path';
import Fastify, { FastifyReply, FastifyRequest } from 'fastify';
import cookie from '@fastify/cookie';
import rateLimit from '@fastify/rate-limit';
import fastifyStatic from '@fastify/static';
import { Client, Guild, PermissionFlagsBits } from 'discord.js';
import { allItems } from '../data/items';
import { ConfigManager } from '../utils/configManager';
import { reportError } from '../utils/alerts';
import { AUDIT_KEEP_DAYS, listAudit, recordAudit } from '../utils/audit';
import { recordInviteClick } from '../utils/growth';
import { roleSetupDenied } from '../utils/roleSafety';
import { PanelEnv } from './discordOAuth';
import { getSession, openSessionStore, PanelSession, SESSION_COOKIE } from './sessions';
import { snowflake } from './validation';
import { GuildConfig } from '../types/ping';
import { PanelContext } from './context';
import { HttpError } from './http';
import { registerAdminRoutes } from './routes/admin';
import { registerAlbionRoutes } from './routes/albion';
import { registerAuthRoutes } from './routes/auth';
import { registerBankRoutes } from './routes/bank';
import { registerBrandingRoutes } from './routes/branding';
import { registerCallerPanelRoutes } from './routes/callerPanel';
import { registerContentRoutes } from './routes/contents';
import { registerGuildRoutes } from './routes/guild';
import { registerKillfeedRoutes } from './routes/killfeed';
import { registerLootRoutes } from './routes/loot';
import { registerMembershipRoutes } from './routes/membership';
import { registerPaymentRoutes } from './routes/payments';
import { registerPingRoutes } from './routes/pings';
import { registerPointsRoutes } from './routes/points';
import { registerPublicWebRoutes } from './routes/publicWeb';
import { registerRegearRoutes } from './routes/regear';
import { registerTicketRoutes } from './routes/tickets';
import { registerVoteRoutes } from './routes/votes';

const DIST = path.join(process.cwd(), 'dashboard', 'dist');

// Caché de 1 min del permiso real del miembro, para no consultar a Discord en cada clic.
const permCache = new Map<string, { ok: boolean; at: number }>();

/**
 * Arranca el servidor del panel. Si falta alguna variable obligatoria, lo indica en el log y no
 * arranca, sin afectar al bot.
 */
export async function startPanel(client: Client) {
  const built = await buildPanel(client);
  if (!built) return;
  await built.app.listen({ port: built.port, host: '127.0.0.1' });
  console.log(`🖥️ Panel web escuchando en http://127.0.0.1:${built.port} (público: ${built.panelUrl})`);
}

/**
 * Monta el servidor del panel con todas sus rutas, sin ponerlo a escuchar (los tests lo usan con
 * app.inject). Devuelve null si falta alguna variable obligatoria.
 */
export async function buildPanel(client: Client) {
  const panelUrl = process.env.PANEL_URL?.replace(/\/$/, '');
  const clientSecret = process.env.DISCORD_CLIENT_SECRET;
  const sessionSecret = process.env.SESSION_SECRET;
  const clientId = process.env.CLIENT_ID;
  if (!panelUrl || !clientSecret || !sessionSecret || !clientId) {
    console.log('ℹ️ Panel web desactivado (faltan PANEL_URL, DISCORD_CLIENT_SECRET o SESSION_SECRET en .env).');
    return null;
  }
  if (sessionSecret.length < 32) {
    console.error('❌ SESSION_SECRET debe tener al menos 32 caracteres. Panel desactivado.');
    return null;
  }

  const env: PanelEnv = { clientId, clientSecret, panelUrl };
  const panelOrigin = new URL(panelUrl).origin;
  const secureCookies = panelUrl.startsWith('https://');
  const port = Number(process.env.PANEL_PORT) || 3000;

  const app = Fastify({ logger: false, bodyLimit: 7 * 1024 * 1024, trustProxy: 'loopback' }); // Solo se cree la IP que manda Caddy, que está en esta máquina.
  openSessionStore(sessionSecret);
  await app.register(cookie, { secret: sessionSecret });
  await app.register(rateLimit, { max: 300, timeWindow: '1 minute' });
  // ---------- Cabeceras de seguridad ----------
  app.addHook('onSend', async (_req, reply, payload) => {
    reply.header('X-Content-Type-Options', 'nosniff');
    reply.header('X-Frame-Options', 'DENY');
    reply.header('Referrer-Policy', 'strict-origin-when-cross-origin');
    reply.header(
      'Content-Security-Policy',
      [
        "default-src 'self'",
        // Los pagos con Mercado Pago y Polar son una redirección a su web, así que no hace falta cargar scripts de terceros.
        "script-src 'self'",
        "style-src 'self' 'unsafe-inline' https://fonts.googleapis.com",
        "font-src 'self' https://fonts.gstatic.com",
        "img-src 'self' data: https://cdn.discordapp.com https://render.albiononline.com",
        "connect-src 'self'",
        "frame-ancestors 'none'",
        "base-uri 'none'",
        "form-action 'self'",
      ].join('; ')
    );
    if (secureCookies) reply.header('Strict-Transport-Security', 'max-age=31536000');
    return payload;
  });

  // ---------- Sesión y protección CSRF ----------
  app.addHook('preHandler', async (req) => {
    const raw = req.cookies[SESSION_COOKIE];
    const unsigned = raw ? req.unsignCookie(raw) : null;
    req.panelSession = unsigned?.valid ? getSession(unsigned.value ?? undefined) : undefined;

    // Protección CSRF: toda petición que cambie datos tiene que venir del propio panel.
    if (req.url.startsWith('/api/') && !['GET', 'HEAD', 'OPTIONS'].includes(req.method)) {
      const origin = req.headers.origin;
      if (origin !== panelOrigin) throw new HttpError(403, 'Origen no permitido');
    }
  });

  app.setErrorHandler((err, req, reply) => {
    const e = err as Error & { status?: number; statusCode?: number };
    const status = e instanceof HttpError ? e.status : e.statusCode && e.statusCode < 500 ? e.statusCode : 500;
    if (status >= 500) void reportError(`Panel ${req.method} ${req.routeOptions.url ?? req.url.split('?')[0]}`, err);
    reply.status(status).send({ error: status >= 500 ? 'Error interno' : e.message });
  });

  const requireSession = (req: FastifyRequest): PanelSession => {
    if (!req.panelSession) throw new HttpError(401, 'Inicia sesión');
    return req.panelSession;
  };

  // Comprueba con los datos reales del servidor (no con la lista del login) que el usuario puede
  // gestionarlo y que el bot está dentro.
  const requireGuild = async (req: FastifyRequest): Promise<{ guild: Guild; config: GuildConfig; session: PanelSession }> => {
    const session = requireSession(req);
    const id = (req.params as { guildId?: string }).guildId;
    if (!id || !snowflake.safeParse(id).success) throw new HttpError(400, 'Servidor no válido');
    const guild = client.guilds.cache.get(id);
    if (!guild) throw new HttpError(404, 'El bot no está en ese servidor');

    const key = `${id}:${session.userId}`;
    const cached = permCache.get(key);
    let ok = cached && Date.now() - cached.at < 60_000 ? cached.ok : undefined;
    if (ok === undefined) {
      const member = await guild.members.fetch(session.userId).catch(() => null);
      ok = Boolean(member?.permissions.has(PermissionFlagsBits.ManageGuild));
      if (permCache.size >= 5000) for (const [k, v] of permCache) if (Date.now() - v.at >= 60_000) permCache.delete(k);
      permCache.set(key, { ok, at: Date.now() });
    }
    if (!ok) throw new HttpError(403, 'Necesitas el permiso Gestionar servidor');
    return { guild, config: ConfigManager.getConfig(guild.id, guild.name), session };
  };

  // Quien elige qué roles da o quita el bot necesita poder darlos a mano. Se lee el miembro de nuevo:
  // sin el intent de miembros la caché no se entera de los cambios de roles.
  const requireRoleSetup = async (guild: Guild, userId: string, give: string[], take: string[] = []) => {
    if (!give.length && !take.length) return;
    const member = await guild.members.fetch({ user: userId, force: true }).catch(() => null);
    const why = roleSetupDenied(guild, member, give, take);
    if (why) throw new HttpError(403, why);
  };
  const roleNames = (guild: Guild, ids: Iterable<string>) => [...new Set(ids)].map((id) => `@${guild.roles.cache.get(id)?.name ?? id}`).join(', ');

  // ---------- Registro de cambios ----------
  // Se apunta todo cambio guardado en un servidor, menos lo que no cambia nada en él.
  const AUDIT_SKIP = new Set(['/killfeed/test', '/checkout', '/contents/:contentId/share']);
  app.addHook('onSend', async (req, reply, payload) => {
    const route = req.routeOptions.url ?? '';
    const prefix = '/api/guilds/:guildId';
    if (!req.panelSession || req.method === 'GET' || reply.statusCode >= 300 || !route.startsWith(`${prefix}/`)) return payload;
    const action = route.slice(prefix.length);
    if (AUDIT_SKIP.has(action)) return payload;
    try {
      const { userId, globalName, username } = req.panelSession;
      recordAudit((req.params as { guildId: string }).guildId, { userId, userName: globalName || username, action: `${req.method} ${action}`, detail: req.auditDetail });
    } catch (err) {
      void reportError('Registro de cambios del panel', err); // El cambio ya está guardado: no se pierde por esto.
    }
    return payload;
  });
  app.get('/api/guilds/:guildId/audit', async (req) => {
    const { guild } = await requireGuild(req);
    return { entries: listAudit(guild.id), keepDays: AUDIT_KEEP_DAYS };
  });
  // ---------- Estado, para monitores como UptimeRobot ----------
  // 200 si el bot está conectado a Discord y 503 si no. No expone datos de los servidores.
  app.get('/health', { config: { rateLimit: { max: 60, timeWindow: '1 minute' } } }, async (_req, reply) => {
    const ready = client.isReady();
    reply.header('Cache-Control', 'no-store');
    return reply.status(ready ? 200 : 503).send({
      ok: ready,
      discord: ready ? 'conectado' : 'desconectado',
      ping: ready && client.ws.ping >= 0 ? client.ws.ping : null,
      uptime: Math.round(process.uptime()),
    });
  });

  // El número de permisos es la suma de BOT_PERMISSIONS de src/index.ts: si cambia allí, hay que actualizarlo aquí.
  const invite = `https://discord.com/oauth2/authorize?client_id=${clientId}&permissions=395539893264&integration_type=0&scope=bot+applications.commands`;

  // Invitación con origen (/invitar/tiktok): suma un clic y sigue a Discord. Si el origen no vale, sigue igual.
  app.get('/invitar/:origen', { config: { rateLimit: { max: 30, timeWindow: '1 minute' } } }, async (req, reply) => {
    const isBot = /bot|crawl|spider|preview|facebookexternalhit/i.test(req.headers['user-agent'] ?? '');
    if (req.method === 'GET' && !isBot) recordInviteClick((req.params as { origen: string }).origen);
    return reply.header('Cache-Control', 'no-store').redirect(invite);
  });

  // ---------- Rutas ----------
  const ctx: PanelContext = { app, client, env, panelUrl, secureCookies, invite, requireSession, requireGuild, requireRoleSetup, roleNames };
  registerAuthRoutes(ctx);
  registerGuildRoutes(ctx);
  registerTicketRoutes(ctx);
  registerCallerPanelRoutes(ctx);
  registerContentRoutes(ctx);
  registerBrandingRoutes(ctx);
  registerPingRoutes(ctx);
  registerPointsRoutes(ctx);
  registerLootRoutes(ctx);
  registerAlbionRoutes(ctx);
  registerKillfeedRoutes(ctx);
  registerRegearRoutes(ctx);
  registerBankRoutes(ctx);
  registerMembershipRoutes(ctx);
  await registerPaymentRoutes(ctx);
  registerVoteRoutes(ctx);
  registerPublicWebRoutes(ctx);
  registerAdminRoutes(ctx);

  // ---------- Catálogo de ítems ----------
  // Se serializa una vez al arrancar: el catálogo solo cambia con npm run items:update y un reinicio.
  const itemsJson = JSON.stringify(allItems());
  app.get('/api/items', async (req, reply) => {
    requireSession(req);
    reply.header('Cache-Control', 'private, max-age=3600').type('application/json');
    return itemsJson;
  });

  // ---------- Archivos del panel (aplicación React compilada) ----------
  if (fs.existsSync(DIST)) {
    // Con wildcard (el valor por defecto) se sirven también los archivos creados después de
    // arrancar, así que recompilar el panel no obliga a reiniciar el bot.
    await app.register(fastifyStatic, {
      root: DIST,
      index: 'index.html',
      // Vite pone un hash en el nombre de los archivos de assets/: si cambian, cambia la URL.
      setHeaders: (reply, file) => {
        if (path.dirname(file) === path.join(DIST, 'assets')) reply.header('Cache-Control', 'public, max-age=31536000, immutable');
      },
    });
    // Enrutado del lado del cliente: cualquier GET que no sea de la API devuelve la aplicación.
    app.setNotFoundHandler((req, reply: FastifyReply) => {
      if (req.method === 'GET' && !req.url.startsWith('/api/') && !req.url.startsWith('/auth/')) {
        return reply.type('text/html').sendFile('index.html');
      }
      return reply.status(404).send({ error: 'No encontrado' });
    });
  } else {
    console.warn('⚠️ No existe dashboard/dist: compila el panel con "npm run panel:build".');
  }

  return { app, port, panelUrl };
}
