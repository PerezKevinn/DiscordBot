/**
 * Panel web de administración (https://panel.massup.shop): API REST, login con Discord, pagos con
 * Mercado Pago (Colombia, COP), Polar y PayPal (internacional, USD) y los archivos compilados de dashboard/.
 *
 * Corre dentro del mismo proceso que el bot y usa la misma configuración en memoria, así que un
 * cambio en el panel se ve al instante en Discord. Escucha solo en 127.0.0.1; en producción va
 * detrás de Caddy, que pone el HTTPS.
 *
 * Variables de entorno: PANEL_URL, PANEL_PORT, DISCORD_CLIENT_SECRET, SESSION_SECRET y las de
 * Mercado Pago, Polar y PayPal (ver src/payments/mercadopago.ts, polar.ts y paypal.ts).
 */
import { seasonEndEmbed } from '../handlers/pointsHandler';
import crypto from 'crypto';
import fs from 'fs';
import path from 'path';
import Fastify, { FastifyReply, FastifyRequest } from 'fastify';
import cookie from '@fastify/cookie';
import rateLimit from '@fastify/rate-limit';
import fastifyStatic from '@fastify/static';
import { ChannelType, Client, Guild, PermissionFlagsBits } from 'discord.js';
import { allItems } from '../data/items';
import { cloneDefaultContentTypes } from '../data/defaultTemplates';
import { ConfigManager } from '../utils/configManager';
import { deleteCustomLogo, readCustomLogo, saveCustomLogoBuffer } from '../utils/logo';
import { closePingExternally } from '../utils/pingSweeper';
import {
  botBrandName,
  getEffectiveTier,
  getLimits,
  hasActiveSubscription,
  hasTimedPremium,
  premiumEndsAt,
  premiumPackages,
  premiumSkuId,
  premiumStoreUrl,
} from '../utils/plans';
import { checkAccount, createPreference, credentialsMismatch, getPayment, isForeignAccountNotice, isValidSignature, mapStatus, mercadoPagoEnv, MpPayment, searchPayments } from '../payments/mercadopago';
import {
  capturePayPalOrder,
  captureOfOrder,
  checkPayPalCredentials,
  createPayPalOrder,
  formatUsd,
  getPayPalCapture,
  getPayPalOrder,
  mapCaptureStatus,
  PayPalCapture,
  PayPalError,
  payPalEnv,
  PayPalWebhookEvent,
  verifyWebhook,
  webhookTarget,
} from '../payments/paypal';
import {
  checkPolarSetup,
  createPolarCheckout,
  getPolarCheckout,
  getPolarOrder,
  listPolarOrdersByCheckout,
  mapPolarOrderStatus,
  PolarOrder,
  polarEnv,
  polarOrderMismatch,
  PolarWebhookEvent,
  polarWebhookTarget,
  verifyPolarWebhook,
} from '../payments/polar';
import {
  codeStatus,
  createCodes,
  createOrder,
  getOrder,
  listOrders,
  PaymentOrder,
  setProviderOrderId,
  settleOrder,
  deleteCode,
  extendPremium,
  getHistory,
  grantPremium,
  listCodes,
  MembershipError,
  redeemCode,
  RedeemCode,
  revokePremium,
  setCodeDisabled,
  startTrial,
  TRIAL_DAYS,
  trialBlocker,
} from '../utils/memberships';
import { isSupportMember, supportInviteUrl } from '../utils/community';
import { getShared, importShared, shareContent, ShareError, toShareable, validateShared } from '../utils/sharedCompos';
import { splitRoleLabel } from '../utils/ui';
import { reportError } from '../utils/alerts';
import { isValidVoteAuth, parseVote, recordVote, webhookSecret } from '../utils/botLists';
import { partyJoined, partyMax } from '../utils/party';
import {
  addAdjustment,
  deleteAward,
  getActivityAward,
  participantsOf,
  pointsSettings,
  PointsError,
  proposedEntries,
  ranking,
  recentAwards,
  seasonStart,
  setActivityAward,
  startSeason,
  currentSeasonName,
  pastSeason,
  pastSeasons,
  updatePointsSettings,
} from '../utils/points';
import { authorizeUrl, canManage, exchangeCode, fetchUser, fetchUserGuilds, PanelEnv } from './discordOAuth';
import { createSession, destroySession, getSession, PanelSession, SESSION_COOKIE, SESSION_TTL_MS } from './sessions';
import {
  brandingSchema,
  adminPlanSchema,
  checkoutSchema,
  closePingSchema,
  lootPaidSchema,
  lootSettingsSchema,
  pointsAdjustSchema,
  pointsAwardSchema,
  pointsSettingsSchema,
  seasonIdSchema,
  newSeasonSchema,
  codeUpdateSchema,
  contentSchema,
  createCodesSchema,
  redeemSchema,
  firstIssue,
  logoSchema,
  settingsSchema,
  snowflake,
  ticketsSchema,
  toContentType,
  newContentId,
  importCompoSchema,
  albionSettingsSchema,
  albionGuildSearchSchema,
  albionSyncSchema,
  killfeedSchema,
  regearSettingsSchema,
  regearStatusSchema,
  bankSettingsSchema,
  callerPanelSchema,
  callerPanelPublishSchema,
  bankMoveSchema,
  bankWithdrawalSchema,
} from './validation';
import { AlbionRoleRule, AlbionSettings, GuildConfig, KillfeedSettings, TicketSettings } from '../types/ping';
import { AlbionError, getAllianceInfo, getGuildEvents, getGuildInfo, searchGuilds } from '../utils/albion';
import { classifyEvent, killfeedSettings, MAX_LINKED_PLAYERS, postTestEvent } from '../utils/killfeed';
import { purgeStats } from '../utils/killStats';
import { eventItemName } from '../utils/killfeedCard';
import { FREE_REGEAR_HISTORY_DAYS, listRegears, RegearError, regearSettings, regearsCsv } from '../utils/regear';
import { canPayInSilver, changeRegearStatus, deliverRegearInSilver } from '../handlers/regearHandler';
import { settleWithdrawal } from '../handlers/bankHandler';
import { AlertSettingsError, alertSettings, updateAlertSettings } from '../utils/guildAlerts';
import { isButtonEmoji } from '../utils/emoji';
import { CallerPanelError, callerPanelSettings, updateCallerPanel } from '../utils/callerPanel';
import { PanelPublishError, publishCallerPanel, refreshCallerPanels, removeCallerPanel } from '../handlers/callerPanelPublisher';
import {
  adjust as bankAdjust,
  bankCsv,
  BankError,
  bankHistory,
  bankRanking,
  bankSettings,
  bankTotals,
  deposit as bankDeposit,
  FREE_BANK_HISTORY_DAYS,
  listWithdrawals,
  syncLootTax,
  treasuryMove,
  updateBankSettings,
} from '../utils/bank';
import { albionSettings, LinkError, listLinks, syncState } from '../utils/albionLinks';
import { albionRoleIssues, MANUAL_SYNC_COOLDOWN_MS, syncNow, unlinkMember } from '../utils/albionSync';
import { approveLink, rejectLink } from '../handlers/albionHandler';
import { publishTicketPanel, TicketError, ticketPermissionIssues, ticketSettings } from '../handlers/ticketHandler';
import { openTickets, ticketNumber } from '../utils/tickets';
import { amountFor, computeSplit, deleteSplit, FREE_HISTORY_DAYS, getSplit, listSplits, LootError, lootSettings, setPaid, splitsCsv, updateLootSettings } from '../utils/loot';
import { refreshLootMessage } from '../handlers/lootHandler';
import { z } from 'zod';

const STATE_COOKIE = 'massup_oauth_state';
const DIST = path.join(process.cwd(), 'dashboard', 'dist');
const GUILDS_REFRESH_MS = 5 * 60 * 1000;

declare module 'fastify' {
  interface FastifyRequest {
    panelSession?: PanelSession;
  }
}

// Error con código HTTP; el manejador de errores devuelve su mensaje al panel tal cual.
/** Pasarela de pago activa, tal como la ve el panel. */
interface PaymentMethod {
  id: 'mercadopago' | 'paypal' | 'polar';
  currency: 'COP' | 'USD';
  test: boolean;
}

/** Pasarelas configuradas en el .env: Mercado Pago (Colombia, COP), Polar y PayPal (internacional, USD). */
function paymentMethods(): PaymentMethod[] {
  const methods: PaymentMethod[] = [];
  const mp = mercadoPagoEnv();
  if (mp) methods.push({ id: 'mercadopago', currency: 'COP', test: mp.test });
  const pp = payPalEnv();
  if (pp) methods.push({ id: 'paypal', currency: 'USD', test: pp.test });
  const polar = polarEnv();
  if (polar) methods.push({ id: 'polar', currency: 'USD', test: polar.test });
  return methods;
}

class HttpError extends Error {
  constructor(public status: number, message: string) {
    super(message);
  }
}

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

  const app = Fastify({ logger: false, bodyLimit: 7 * 1024 * 1024, trustProxy: true });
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
        // Los pagos con Mercado Pago y PayPal son una redirección a su web, así que no hace falta cargar scripts de terceros.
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
      permCache.set(key, { ok, at: Date.now() });
    }
    if (!ok) throw new HttpError(403, 'Necesitas el permiso Gestionar servidor');
    return { guild, config: ConfigManager.getConfig(guild.id, guild.name), session };
  };

  const parse = <S extends z.ZodType>(schema: S, body: unknown): z.output<S> => {
    const r = schema.safeParse(body);
    if (!r.success) throw new HttpError(400, firstIssue(r.error));
    return r.data;
  };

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

  // ---------- Login con Discord ----------
  // El state aleatorio va en una cookie firmada y se compara en el callback (anti-CSRF del login).
  app.get('/auth/login', { config: { rateLimit: { max: 20, timeWindow: '1 minute' } } }, async (_req, reply) => {
    const state = crypto.randomBytes(24).toString('base64url');
    reply.setCookie(STATE_COOKIE, state, {
      path: '/auth',
      httpOnly: true,
      secure: secureCookies,
      sameSite: 'lax',
      signed: true,
      maxAge: 600,
    });
    return reply.redirect(authorizeUrl(env, state));
  });

  app.get('/auth/callback', { config: { rateLimit: { max: 20, timeWindow: '1 minute' } } }, async (req, reply) => {
    const { code, state } = req.query as { code?: string; state?: string };
    const raw = req.cookies[STATE_COOKIE];
    const expected = raw ? req.unsignCookie(raw) : null;
    reply.clearCookie(STATE_COOKIE, { path: '/auth' });
    if (!code || !state || !expected?.valid || expected.value !== state) {
      return reply.redirect('/?error=login');
    }
    try {
      const token = await exchangeCode(env, code);
      const [user, guilds] = await Promise.all([fetchUser(token.access_token), fetchUserGuilds(token.access_token)]);
      const session = createSession({
        userId: user.id,
        username: user.username,
        globalName: user.global_name,
        avatar: user.avatar,
        accessToken: token.access_token,
        tokenExpiresAt: Date.now() + token.expires_in * 1000,
        guilds,
        guildsFetchedAt: Date.now(),
      });
      reply.setCookie(SESSION_COOKIE, session.id, {
        path: '/',
        httpOnly: true,
        secure: secureCookies,
        sameSite: 'lax',
        signed: true,
        maxAge: Math.floor(SESSION_TTL_MS / 1000),
      });
      return reply.redirect('/');
    } catch (err) {
      console.warn('[Panel] Login fallido:', (err as Error).message);
      return reply.redirect('/?error=login');
    }
  });

  app.post('/api/logout', async (req, reply) => {
    destroySession(req.panelSession?.id);
    reply.clearCookie(SESSION_COOKIE, { path: '/' });
    return { ok: true };
  });

  // ---------- Usuario y servidores ----------
  app.get('/api/me', async (req) => {
    const session = requireSession(req);
    if (Date.now() - session.guildsFetchedAt > GUILDS_REFRESH_MS) {
      try {
        session.guilds = await fetchUserGuilds(session.accessToken);
        session.guildsFetchedAt = Date.now();
      } catch (err) {
        if ((err as { status?: number }).status === 401) {
          destroySession(session.id);
          throw new HttpError(401, 'La sesión caducó, vuelve a entrar');
        }
      }
    }
    // El número de permisos es la suma de BOT_PERMISSIONS de src/index.ts: si cambia allí, hay que actualizarlo aquí.
    const invite = `https://discord.com/oauth2/authorize?client_id=${clientId}&permissions=395539893264&integration_type=0&scope=bot+applications.commands`;
    return {
      user: {
        id: session.userId,
        name: session.globalName || session.username,
        avatar: session.avatar ? `https://cdn.discordapp.com/avatars/${session.userId}/${session.avatar}.png?size=64` : null,
        isOwner: Boolean(process.env.BOT_OWNER_ID && session.userId === process.env.BOT_OWNER_ID),
      },
      guilds: session.guilds
        .filter(canManage)
        .map((g) => ({
          id: g.id,
          name: g.name,
          icon: g.icon ? `https://cdn.discordapp.com/icons/${g.id}/${g.icon}.png?size=64` : null,
          botPresent: client.guilds.cache.has(g.id),
          inviteUrl: `${invite}&guild_id=${g.id}&disable_guild_select=true`,
        }))
        .sort((a, b) => Number(b.botPresent) - Number(a.botPresent) || a.name.localeCompare(b.name)),
      supportUrl: supportInviteUrl(),
    };
  });

  // ---------- Datos de un servidor ----------

  // Todo lo que necesita el panel de un servidor en una sola respuesta. Casi todas las rutas de
  // escritura devuelven esto mismo para que el panel se actualice sin otra petición.
  const serializeGuild = (guild: Guild, config: GuildConfig) => {
    const tier = getEffectiveTier(config);
    const limits = getLimits(config);
    const me = guild.members.me;
    const roles = [...guild.roles.cache.values()]
      .filter((r) => r.id !== guild.id && !r.managed)
      .sort((a, b) => b.position - a.position)
      .map((r) => ({ id: r.id, name: r.name, color: r.hexColor, mentionable: r.mentionable }));
    const channels = [...guild.channels.cache.values()]
      .filter((c) => c.type === ChannelType.GuildText || c.type === ChannelType.GuildAnnouncement)
      .sort((a, b) => ('position' in a && 'position' in b ? a.position - b.position : 0))
      .map((c) => ({ id: c.id, name: c.name, botCanSend: Boolean(me && c.permissionsFor(me)?.has(PermissionFlagsBits.SendMessages)) }));
    const categories = [...guild.channels.cache.values()]
      .filter((c) => c.type === ChannelType.GuildCategory)
      .map((c) => ({ id: c.id, name: c.name }));
    const pings = Object.values(ConfigManager.getActivePings(guild.id))
      .filter((p) => p.status === 'OPEN' || p.status === 'IN_PROGRESS')
      .sort((a, b) => b.createdAt - a.createdAt)
      .map((p) => ({
        id: p.id,
        title: p.title,
        contentName: p.contentName,
        status: p.status,
        callerName: p.callerName,
        startTimeUnix: p.startTimeUnix,
        channelId: p.channelId,
        url: `https://discord.com/channels/${guild.id}/${p.channelId}/${p.messageId}`,
        joined: partyJoined(p),
        max: partyMax(p.roles, p.partySize) ?? 0,
        contentEmoji: config.contentTypes.find((c) => c.id === p.contentTypeId)?.emoji ?? '⚔️',
        zone: p.departureLocation,
        gearTier: p.gearTier,
        mount: p.mountRequired,
        callerAvatar: p.callerAvatarUrl ?? null,
        threadUrl: p.threadId ? `https://discord.com/channels/${guild.id}/${p.threadId}` : null,
        hasVoice: Boolean(p.voiceChannelId),
        roles: p.roles.map((r) => ({
          id: r.id,
          emoji: r.emoji,
          label: r.label,
          max: r.maxSlots,
          players: (p.roster[r.id] ?? []).map((u) => u.displayName || u.username),
        })),
        bench: p.bench.map((u) => u.displayName || u.username),
        absent: p.absent.length,
      }));

    return {
      guild: { id: guild.id, name: guild.name, icon: guild.iconURL({ extension: 'png', size: 128 }) },
      plan: {
        tier,
        limits,
        premiumUntil: config.premiumUntil ?? null,
        endsAt: premiumEndsAt(config) ?? null,
        timed: hasTimedPremium(config) ? { source: config.premiumSource ?? 'manual', until: config.premiumUntil ?? null } : null,
        subscription: hasActiveSubscription(config) ? { endsAt: config.subscription!.endsAt ?? null } : null,
        storeUrl: premiumStoreUrl(),
        // La prueba por unirse al soporte; si el usuario ya usó una en otro servidor, lo dice al activarla.
        trial: { available: trialBlocker(config) === null, days: TRIAL_DAYS, supportUrl: supportInviteUrl() },
        // Pasarelas activas: Mercado Pago para Colombia (COP) y PayPal para el resto (USD).
        payments: paymentMethods().length
          ? {
              test: paymentMethods().some((m) => m.test),
              methods: paymentMethods(),
              packages: premiumPackages().map(({ id, label, days, priceCop, priceUsd }) => ({ id, label, days, priceCop, priceUsd })),
            }
          : null,
        history: getHistory({ guildId: guild.id, limit: 15 }).map(({ at, type, days, until, code }) => ({
          at,
          type,
          days,
          until,
          code: code ? `${code.slice(0, 5)}••••-${code.slice(-4)}` : undefined, // Enmascarado: lo ven todos los admins del servidor.
        })),
      },
      settings: {
        callerRoleId: config.callerRoleId ?? null,
        defaultPingRoleId: config.defaultPingRoleId ?? null,
        pingTargetChannelId: config.pingTargetChannelId ?? null,
        voiceCategoryId: config.voiceCategoryId ?? null,
        pingRoles: config.pingRoles,
        alerts: (() => {
          const a = alertSettings(config);
          return {
            ...a,
            roleId: a.roleId ?? null,
            launcherRoleId: a.launcherRoleId ?? null,
            presets: a.presets.map((p) => ({ ...p, emoji: p.emoji ?? null, roleId: p.roleId ?? null })),
          };
        })(),
      },
      branding: {
        guildName: config.guildName,
        guildTag: config.guildTag,
        motto: config.motto,
        color: `#${config.colors.embedHex.toString(16).padStart(6, '0').toUpperCase()}`,
        customLogo: Boolean(config.customLogo),
      },
      contents: config.contentTypes.map((c) => ({
        ...c,
        roles: c.roles.map((r) => {
          const { name, weapons } = splitRoleLabel(r.label);
          return { id: r.id, name, weapons: weapons ?? '', emoji: r.emoji, maxSlots: r.maxSlots, description: r.description ?? '', build: r.build ?? {}, enchant: r.enchant ?? {}, swaps: r.swaps ?? [] };
        }),
      })),
      discord: { roles, channels, categories },
      callerPanel: (() => {
        const p = callerPanelSettings(config);
        return {
          title: p.title,
          description: p.description,
          showContents: p.showContents,
          createLabel: p.createLabel,
          alertLabel: p.alertLabel,
          showAlertButton: p.showAlertButton,
          showPanelLink: p.showPanelLink,
          color: p.color ?? null,
          imageUrl: p.imageUrl ?? null,
          createEmoji: p.createEmoji ?? null,
          alertEmoji: p.alertEmoji ?? null,
          posted: (p.posted ?? []).map((x) => ({
            messageId: x.messageId,
            channelId: x.channelId,
            url: `https://discord.com/channels/${guild.id}/${x.channelId}/${x.messageId}`,
          })),
        };
      })(),
      pings,
      tickets: serializeTickets(guild, config),
    };
  };

  // Tickets: ajustes, tipos, paneles, tickets abiertos y avisos de permisos del bot.
  const serializeTickets = (guild: Guild, config: GuildConfig) => {
    const t = ticketSettings(config);
    return {
      logChannelId: t.logChannelId ?? null,
      albionServer: t.albionServer,
      dmUser: t.dmUser,
      types: t.types.map((x) => ({ ...x, categoryId: x.categoryId ?? null, threadChannelId: x.threadChannelId ?? null })),
      panels: t.panels.map((p) => ({
        id: p.id,
        channelId: p.channelId,
        title: p.title,
        description: p.description,
        typeIds: p.typeIds,
        url: p.messageId ? `https://discord.com/channels/${guild.id}/${p.channelId}/${p.messageId}` : null,
      })),
      open: openTickets(guild.id).map((x) => ({
        id: x.id,
        number: ticketNumber(x.number),
        typeName: x.typeName,
        userName: x.userName,
        createdAt: x.createdAt,
        claimed: Boolean(x.claimedBy),
        character: x.albion?.name ?? null,
        url: `https://discord.com/channels/${guild.id}/${x.channelId}`,
      })),
      issues: ticketPermissionIssues(guild, t),
    };
  };

  app.get('/api/guilds/:guildId', async (req) => {
    const { guild, config } = await requireGuild(req);
    return serializeGuild(guild, config);
  });

  app.patch('/api/guilds/:guildId/settings', async (req) => {
    const { guild, config } = await requireGuild(req);
    const body = parse(settingsSchema, req.body);
    const roleOk = (id: string | null | undefined) => !id || (guild.roles.cache.has(id) && id !== guild.id);
    const textOk = (id: string | null | undefined) => {
      if (!id) return true;
      const c = guild.channels.cache.get(id);
      return Boolean(c && (c.type === ChannelType.GuildText || c.type === ChannelType.GuildAnnouncement));
    };
    const catOk = (id: string | null | undefined) => !id || guild.channels.cache.get(id)?.type === ChannelType.GuildCategory;

    if (!roleOk(body.callerRoleId) || !roleOk(body.defaultPingRoleId)) throw new HttpError(400, 'Rol no válido');
    if (body.alerts && (!roleOk(body.alerts.roleId) || !roleOk(body.alerts.launcherRoleId))) throw new HttpError(400, 'Rol de alertas no válido');
    for (const p of body.alerts?.presets ?? []) {
      if (!roleOk(p.roleId)) throw new HttpError(400, `Rol no válido en la alerta «${p.label}»`);
      if (p.emoji?.trim() && !isButtonEmoji(p.emoji)) throw new HttpError(400, `Emoji no válido en la alerta «${p.label}»`);
    }
    if (!textOk(body.pingTargetChannelId)) throw new HttpError(400, 'Canal no válido');
    if (!catOk(body.voiceCategoryId)) throw new HttpError(400, 'Categoría no válida');

    if (body.callerRoleId !== undefined) config.callerRoleId = body.callerRoleId ?? undefined;
    if (body.defaultPingRoleId !== undefined) config.defaultPingRoleId = body.defaultPingRoleId ?? undefined;
    if (body.pingTargetChannelId !== undefined) config.pingTargetChannelId = body.pingTargetChannelId ?? undefined;
    if (body.voiceCategoryId !== undefined) config.voiceCategoryId = body.voiceCategoryId ?? undefined;
    if (body.pingRoles) {
      const contentIds = new Set(config.contentTypes.map((c) => c.id));
      for (const [contentId, roleId] of Object.entries(body.pingRoles)) {
        if (!contentIds.has(contentId)) continue;
        if (!roleOk(roleId)) throw new HttpError(400, 'Rol de aviso no válido');
        if (roleId) config.pingRoles[contentId] = roleId;
        else delete config.pingRoles[contentId];
      }
    }
    if (body.alerts) {
      try {
        updateAlertSettings(config, body.alerts);
      } catch (err) {
        if (err instanceof AlertSettingsError) throw new HttpError(err.status, err.message);
        throw err;
      }
    }
    ConfigManager.saveConfig(config);
    return serializeGuild(guild, config);
  });

  // ---------- Tickets ----------

  app.put('/api/guilds/:guildId/tickets', async (req) => {
    const { guild, config } = await requireGuild(req);
    const body = parse(ticketsSchema, req.body);
    const limits = getLimits(config);
    if (body.types.length > limits.maxTicketTypes) throw new HttpError(403, `Tu plan permite ${limits.maxTicketTypes} tipos de ticket`);
    if (body.panels.length > limits.maxTicketPanels) {
      throw new HttpError(403, `Tu plan permite ${limits.maxTicketPanels} panel${limits.maxTicketPanels === 1 ? '' : 'es'} de tickets`);
    }

    const roleOk = (id: string) => guild.roles.cache.has(id) && id !== guild.id;
    const isText = (id: string | null | undefined) => !id || guild.channels.cache.get(id)?.type === ChannelType.GuildText;
    const isCategory = (id: string | null | undefined) => !id || guild.channels.cache.get(id)?.type === ChannelType.GuildCategory;
    const unique = (ids: string[]) => new Set(ids).size === ids.length;
    if (!unique(body.types.map((t) => t.id)) || !unique(body.panels.map((p) => p.id))) throw new HttpError(400, 'Hay ids repetidos');
    if (!isText(body.logChannelId)) throw new HttpError(400, 'Canal de registro no válido');
    for (const t of body.types) {
      if (![...t.staffRoleIds, ...t.acceptRoleIds, ...t.removeRoleIds].every(roleOk)) throw new HttpError(400, `Rol no válido en «${t.name}»`);
      if (!isCategory(t.categoryId)) throw new HttpError(400, `Categoría no válida en «${t.name}»`);
      if (!isText(t.threadChannelId)) throw new HttpError(400, `Canal de hilos no válido en «${t.name}»`);
      if (!unique(t.questions.map((q) => q.id))) throw new HttpError(400, `Preguntas repetidas en «${t.name}»`);
    }
    for (const p of body.panels) if (!isText(p.channelId)) throw new HttpError(400, `Canal no válido en el panel «${p.title}»`);

    const typeIds = new Set(body.types.map((t) => t.id));
    const prev = ticketSettings(config);
    const next: TicketSettings = {
      logChannelId: body.logChannelId ?? undefined,
      albionServer: body.albionServer,
      dmUser: body.dmUser,
      types: body.types.map((t) => ({ ...t, categoryId: t.categoryId ?? undefined, threadChannelId: t.threadChannelId ?? undefined })),
      panels: body.panels.map((p) => {
        // Se conserva el mensaje publicado para editarlo al volver a publicar en el mismo canal.
        const old = prev.panels.find((o) => o.id === p.id && o.channelId === p.channelId);
        return { ...p, typeIds: p.typeIds.filter((id) => typeIds.has(id)), ...(old?.messageId ? { messageId: old.messageId } : {}) };
      }),
    };
    if (next.panels.some((p) => p.typeIds.length === 0)) throw new HttpError(400, 'Cada panel necesita al menos un tipo de ticket');
    config.tickets = next;
    ConfigManager.saveConfig(config);
    return serializeGuild(guild, config);
  });

  app.post('/api/guilds/:guildId/tickets/panels/:panelId/publish', { config: { rateLimit: { max: 10, timeWindow: '1 minute' } } }, async (req) => {
    const { guild, config } = await requireGuild(req);
    const { panelId } = req.params as { panelId: string };
    try {
      await publishTicketPanel(client, config, panelId);
    } catch (err) {
      if (err instanceof TicketError) throw new HttpError(400, err.message);
      throw err;
    }
    return serializeGuild(guild, config);
  });

  // ---------- Panel de Callers (/panel-ping) ----------

  // Los paneles publicados muestran contenidos, roles de aviso, alertas y la marca: tras cambiar
  // algo de eso se vuelven a dibujar. Se agrupan los cambios seguidos de un servidor (3 s).
  const AFFECTS_PANEL = /^\/api\/guilds\/(\d{15,25})\/(settings|branding|logo|contents(\/[^/]+)?)$/;
  const pendingRefresh = new Map<string, NodeJS.Timeout>();
  app.addHook('onResponse', async (req, reply) => {
    if (req.method === 'GET' || reply.statusCode >= 300) return;
    const m = AFFECTS_PANEL.exec(req.url.split('?')[0]);
    if (!m) return;
    const guildId = m[1];
    if (!(callerPanelSettings(ConfigManager.getConfig(guildId)).posted ?? []).length) return;
    clearTimeout(pendingRefresh.get(guildId));
    pendingRefresh.set(
      guildId,
      setTimeout(() => {
        pendingRefresh.delete(guildId);
        void refreshCallerPanels(client, ConfigManager.getConfig(guildId)).catch(() => null);
      }, 3000).unref()
    );
  });

  app.patch('/api/guilds/:guildId/caller-panel', async (req) => {
    const { guild, config } = await requireGuild(req);
    const body = parse(callerPanelSchema, req.body);
    for (const k of ['createEmoji', 'alertEmoji'] as const) {
      const e = body[k]?.trim();
      if (e && !isButtonEmoji(e)) throw new HttpError(400, 'Ese emoji no vale para un botón de Discord');
    }
    try {
      updateCallerPanel(config, body);
    } catch (err) {
      if (err instanceof CallerPanelError) throw new HttpError(err.status, err.message);
      throw err;
    }
    ConfigManager.saveConfig(config);
    await refreshCallerPanels(client, config);
    return serializeGuild(guild, config);
  });

  app.post('/api/guilds/:guildId/caller-panel/publish', { config: { rateLimit: { max: 10, timeWindow: '1 minute' } } }, async (req) => {
    const { guild, config } = await requireGuild(req);
    const { channelId } = parse(callerPanelPublishSchema, req.body);
    try {
      await publishCallerPanel(client, config, channelId);
    } catch (err) {
      if (err instanceof PanelPublishError) throw new HttpError(400, err.message);
      throw err;
    }
    return serializeGuild(guild, config);
  });

  app.delete('/api/guilds/:guildId/caller-panel/posted/:messageId', async (req) => {
    const { guild, config } = await requireGuild(req);
    const { messageId } = req.params as { messageId: string };
    if (!(await removeCallerPanel(client, config, messageId))) throw new HttpError(404, 'Ese panel no existe');
    return serializeGuild(guild, config);
  });

  // ---------- Contenidos, compos y builds ----------
  app.post('/api/guilds/:guildId/contents', async (req) => {
    const { guild, config } = await requireGuild(req);
    if (config.contentTypes.length >= getLimits(config).maxContentTypes) {
      throw new HttpError(403, `Tu plan permite ${getLimits(config).maxContentTypes} contenidos`);
    }
    const input = parse(contentSchema, req.body);
    ConfigManager.upsertContentType(guild.id, toContentType(newContentId(input.name, config.contentTypes), input));
    return serializeGuild(guild, ConfigManager.getConfig(guild.id));
  });

  app.put('/api/guilds/:guildId/contents/:contentId', async (req) => {
    const { guild, config } = await requireGuild(req);
    const { contentId } = req.params as { contentId: string };
    if (!config.contentTypes.some((c) => c.id === contentId)) throw new HttpError(404, 'Contenido no encontrado');
    const input = parse(contentSchema, req.body);
    ConfigManager.upsertContentType(guild.id, toContentType(contentId, input));
    return serializeGuild(guild, ConfigManager.getConfig(guild.id));
  });

  app.delete('/api/guilds/:guildId/contents/:contentId', async (req) => {
    const { guild, config } = await requireGuild(req);
    const { contentId } = req.params as { contentId: string };
    if (config.contentTypes.length <= 1) throw new HttpError(400, 'Debe quedar al menos un contenido');
    if (!ConfigManager.deleteContentType(guild.id, contentId)) throw new HttpError(404, 'Contenido no encontrado');
    return serializeGuild(guild, ConfigManager.getConfig(guild.id));
  });

  // Compos compartidas con código (ver utils/sharedCompos.ts).
  app.post('/api/guilds/:guildId/contents/:contentId/share', { config: { rateLimit: { max: 20, timeWindow: '1 minute' } } }, async (req) => {
    const { guild, config } = await requireGuild(req);
    const { contentId } = req.params as { contentId: string };
    const c = config.contentTypes.find((x) => x.id === contentId);
    if (!c) throw new HttpError(404, 'Contenido no encontrado');
    try {
      return { code: shareContent(c, guild.name) };
    } catch (err) {
      if (err instanceof ShareError) throw new HttpError(400, err.message);
      throw err;
    }
  });

  app.get('/api/shared-compos/:code', { config: { rateLimit: { max: 30, timeWindow: '1 minute' } } }, async (req) => {
    requireSession(req);
    const shared = getShared((req.params as { code: string }).code);
    if (!shared) throw new HttpError(404, 'No existe ese código, o caducó por no usarse en meses');
    try {
      const c = toContentType('vista', validateShared(shared.content));
      return { code: shared.code, fromGuild: shared.fromGuild, imports: shared.imports, content: toShareable(c) };
    } catch (err) {
      if (err instanceof ShareError) throw new HttpError(400, err.message);
      throw err;
    }
  });

  app.post('/api/guilds/:guildId/contents/import', { config: { rateLimit: { max: 10, timeWindow: '1 minute' } } }, async (req) => {
    const { guild, config } = await requireGuild(req);
    const { code, replaceId } = parse(importCompoSchema, req.body);
    try {
      ConfigManager.upsertContentType(guild.id, importShared(code, config, { replaceId: replaceId ?? undefined, maxContents: getLimits(config).maxContentTypes }));
    } catch (err) {
      if (err instanceof ShareError) throw new HttpError(400, err.message);
      throw err;
    }
    return serializeGuild(guild, ConfigManager.getConfig(guild.id));
  });

  app.post('/api/guilds/:guildId/contents/reset', async (req) => {
    const { guild } = await requireGuild(req);
    ConfigManager.resetContentTypes(guild.id);
    return serializeGuild(guild, ConfigManager.getConfig(guild.id));
  });

  app.get('/api/default-contents', async (req) => {
    requireSession(req);
    return cloneDefaultContentTypes().map((c) => ({ id: c.id, name: c.name, emoji: c.emoji }));
  });

  // ---------- Marca y logo (Premium) ----------
  const requirePremium = (config: GuildConfig) => {
    if (!getLimits(config).customBranding) throw new HttpError(403, 'Función Premium');
  };

  app.patch('/api/guilds/:guildId/branding', async (req) => {
    const { guild, config } = await requireGuild(req);
    requirePremium(config);
    const body = parse(brandingSchema, req.body);
    if (body.guildName !== undefined && body.guildName) config.guildName = body.guildName.toUpperCase();
    if (body.guildTag !== undefined) config.guildTag = body.guildTag;
    if (body.motto !== undefined) config.motto = body.motto.toUpperCase();
    if (body.color) config.colors.embedHex = parseInt(body.color.slice(1), 16);
    ConfigManager.saveConfig(config);
    return serializeGuild(guild, config);
  });

  app.put('/api/guilds/:guildId/logo', { config: { rateLimit: { max: 10, timeWindow: '1 minute' } } }, async (req) => {
    const { guild, config } = await requireGuild(req);
    requirePremium(config);
    const { dataUrl } = parse(logoSchema, req.body);
    const buf = Buffer.from(dataUrl.slice(dataUrl.indexOf(',') + 1), 'base64');
    try {
      await saveCustomLogoBuffer(guild.id, buf);
    } catch (err) {
      throw new HttpError(400, `No pude usar esa imagen: ${(err as Error).message}`);
    }
    config.customLogo = true;
    ConfigManager.saveConfig(config);
    return serializeGuild(guild, config);
  });

  // Logo propio, para la vista previa de la pestaña Marca.
  app.get('/api/guilds/:guildId/logo', async (req, reply) => {
    const { guild } = await requireGuild(req);
    const png = readCustomLogo(guild.id);
    if (!png) throw new HttpError(404, 'Este servidor no tiene logo propio');
    reply.header('Cache-Control', 'private, max-age=60').type('image/png');
    return png;
  });

  app.delete('/api/guilds/:guildId/logo', async (req) => {
    const { guild, config } = await requireGuild(req);
    deleteCustomLogo(guild.id);
    config.customLogo = false;
    ConfigManager.saveConfig(config);
    return serializeGuild(guild, config);
  });

  // ---------- Pings activos ----------
  app.post('/api/guilds/:guildId/pings/:pingId/close', async (req) => {
    const { guild, config, session } = await requireGuild(req);
    const { pingId } = req.params as { pingId: string };
    const { status } = parse(closePingSchema, req.body);
    const ping = ConfigManager.getPing(guild.id, pingId);
    if (!ping || (ping.status !== 'OPEN' && ping.status !== 'IN_PROGRESS')) throw new HttpError(404, 'Ping no encontrado');
    const member = guild.members.cache.get(session.userId);
    await closePingExternally(guild, ping, status, {
      id: session.userId,
      name: member?.displayName ?? session.globalName ?? session.username,
    });
    return serializeGuild(guild, config);
  });

  // ---------- Puntos de actividad ----------

  /** Tiempo que una salida ya puntuada sigue en "Salidas por puntuar" después del GG. */
  const AWARDED_VISIBLE_MS = 24 * 60 * 60 * 1000;

  // Convierte los PointsError en 400 con su mensaje; cualquier otro error sigue siendo un 500.
  const pointsCall = <T>(fn: () => T): T => {
    try {
      return fn();
    } catch (err) {
      if (err instanceof PointsError) throw new HttpError(400, err.message);
      throw err;
    }
  };

  const serializePoints = (guild: Guild, config: GuildConfig, seasonId: string) => {
    const limits = getLimits(config);
    const pro = limits.pointsPro;
    const past = seasonId !== 'current' ? pastSeason(guild.id, seasonId) : undefined;
    const current = ranking(guild.id);
    const rows = past ? past.ranking : current;
    const nameOf = (id: string) => guild.members.cache.get(id)?.displayName ?? null;
    // Las salidas sin puntos se ven mientras el ping siga guardado (3 días); las ya puntuadas solo
    // las primeras 24 h tras el GG, por si hay que corregir. Después se corrigen desde el historial.
    const now = Date.now();
    const pending = Object.values(ConfigManager.getActivePings(guild.id))
      .filter((ping) => ping.status === 'CLOSED')
      .map((ping) => ({ ping, award: getActivityAward(guild.id, ping.id) }))
      .filter(({ ping, award }) => !award || now - (ping.closedAt ?? ping.createdAt) < AWARDED_VISIBLE_MS)
      .sort((a, b) => (b.ping.closedAt ?? 0) - (a.ping.closedAt ?? 0))
      .map(({ ping, award }) => {
        return {
          pingId: ping.id,
          title: ping.title,
          contentName: ping.contentName,
          callerName: ping.callerName,
          closedAt: ping.closedAt ?? ping.createdAt,
          participants: participantsOf(ping).length,
          awarded: award ? award.entries.reduce((s, e) => s + e.points, 0) : null,
        };
      });
    return {
      settings: pointsSettings(config),
      pro,
      rankingSize: limits.pointsRankingSize,
      seasons: [
        { id: 'current', name: currentSeasonName(guild.id), start: seasonStart(guild.id), end: null },
        ...pastSeasons(guild.id).map((s) => ({ id: s.id, name: s.name, start: s.start, end: s.end })),
      ],
      season: past
        ? { id: past.id, name: past.name, start: past.start, end: past.end, players: past.players, totalPoints: past.totalPoints }
        : {
            id: 'current',
            name: currentSeasonName(guild.id),
            start: seasonStart(guild.id),
            end: null,
            players: current.length,
            totalPoints: current.reduce((n, r) => n + r.points, 0),
          },
      ranking: rows.slice(0, pro ? 200 : limits.pointsRankingSize),
      awards: recentAwards(guild.id, pro ? 100 : 10).map((a) => ({
        id: a.id,
        kind: a.kind,
        title: a.title,
        contentName: a.contentName ?? null,
        by: a.by,
        byName: nameOf(a.by),
        at: a.at,
        updatedAt: a.updatedAt ?? null,
        note: a.note ?? null,
        total: a.entries.reduce((s, e) => s + e.points, 0),
        entries: a.entries,
      })),
      pending,
    };
  };

  const periodOf = (req: FastifyRequest) => seasonIdSchema.parse((req.query as { season?: string }).season);

  app.get('/api/guilds/:guildId/points', async (req) => {
    const { guild, config } = await requireGuild(req);
    return serializePoints(guild, config, periodOf(req));
  });

  app.patch('/api/guilds/:guildId/points/settings', async (req) => {
    const { guild, config } = await requireGuild(req);
    const body = parse(pointsSettingsSchema, req.body);
    updatePointsSettings(config, body);
    ConfigManager.saveConfig(config);
    return serializePoints(guild, config, periodOf(req));
  });

  const closedPing = (guildId: string, pingId: string) => {
    const ping = ConfigManager.getPing(guildId, pingId);
    if (!ping) throw new HttpError(404, 'Esa salida ya no está guardada (se borran 3 días después de cerrarse)');
    return ping;
  };

  app.get('/api/guilds/:guildId/points/pings/:pingId', async (req) => {
    const { guild, config } = await requireGuild(req);
    const ping = closedPing(guild.id, (req.params as { pingId: string }).pingId);
    return {
      pingId: ping.id,
      title: ping.title,
      max: pointsSettings(config).maxPerActivity,
      entries: proposedEntries(config, ping),
    };
  });

  app.put('/api/guilds/:guildId/points/pings/:pingId', async (req) => {
    const { guild, config, session } = await requireGuild(req);
    const ping = closedPing(guild.id, (req.params as { pingId: string }).pingId);
    const { entries } = parse(pointsAwardSchema, req.body);
    // Solo se aceptan participantes o jugadores ya puntuados, y el nombre sale del servidor, no del navegador.
    const known = new Map(proposedEntries(config, ping).map((e) => [e.userId, e.name]));
    const clean = entries.filter((e) => known.has(e.userId)).map((e) => ({ ...e, name: known.get(e.userId)! }));
    pointsCall(() => setActivityAward(config, ping, clean, session.userId));
    return serializePoints(guild, config, periodOf(req));
  });

  app.post('/api/guilds/:guildId/points/adjust', { config: { rateLimit: { max: 30, timeWindow: '1 minute' } } }, async (req) => {
    const { guild, config, session } = await requireGuild(req);
    const body = parse(pointsAdjustSchema, req.body);
    const member = await guild.members.fetch(body.userId).catch(() => null);
    if (!member) throw new HttpError(400, 'Ese usuario no está en el servidor');
    if (member.user.bot) throw new HttpError(400, 'Los bots no tienen puntos');
    pointsCall(() => addAdjustment(config, member.id, member.displayName, body.points, session.userId, body.note));
    return serializePoints(guild, config, periodOf(req));
  });

  app.delete('/api/guilds/:guildId/points/awards/:awardId', async (req) => {
    const { guild, config } = await requireGuild(req);
    const { awardId } = req.params as { awardId: string };
    if (!/^[\w-]{1,40}$/.test(awardId)) throw new HttpError(400, 'Registro no válido');
    pointsCall(() => deleteAward(guild.id, awardId));
    return serializePoints(guild, config, periodOf(req));
  });

  app.post('/api/guilds/:guildId/points/season', async (req) => {
    const { guild, config } = await requireGuild(req);
    const { name, announceChannelId } = parse(newSeasonSchema, req.body ?? {});
    const channel = announceChannelId ? guild.channels.cache.get(announceChannelId) : undefined;
    if (announceChannelId && (!channel || !channel.isTextBased())) throw new HttpError(400, 'Canal no válido');
    const ended = pointsCall(() => startSeason(config, name));
    if (channel?.isTextBased()) {
      await channel
        .send({ embeds: [seasonEndEmbed(config, ended, currentSeasonName(guild.id))], allowedMentions: { parse: [] } })
        .catch(() => {
          throw new HttpError(400, 'La temporada se cerró, pero no pude publicar el anuncio en ese canal (revisa mis permisos).');
        });
    }
    return serializePoints(guild, config, 'current');
  });

  // ---------- Reparto de loot ----------

  // Convierte los LootError en 400 con su mensaje.
  const lootCall = <T>(fn: () => T): T => {
    try {
      return fn();
    } catch (err) {
      if (err instanceof LootError) throw new HttpError(400, err.message);
      throw err;
    }
  };

  const serializeLoot = (guild: Guild, config: GuildConfig) => {
    const pro = getLimits(config).lootPro;
    const nameOf = (id: string | undefined) => (id ? guild.members.cache.get(id)?.displayName ?? null : null);
    const splits = listSplits(guild.id, pro).slice(0, pro ? 500 : 100);
    const done = new Set(splits.map((s) => s.id));
    const pending = Object.values(ConfigManager.getActivePings(guild.id))
      .filter((p) => p.status === 'CLOSED' && !done.has(p.id) && !getSplit(guild.id, p.id))
      .sort((a, b) => (b.closedAt ?? 0) - (a.closedAt ?? 0))
      .map((p) => ({ pingId: p.id, title: p.title, contentName: p.contentName, callerName: p.callerName, closedAt: p.closedAt ?? p.createdAt }));
    return {
      settings: { ...lootSettings(config), managerRoleId: lootSettings(config).managerRoleId ?? null },
      pro,
      historyDays: pro ? null : FREE_HISTORY_DAYS,
      splits: splits.map((s) => {
        const b = computeSplit(s, s.members.length);
        return {
          id: s.id,
          title: s.title,
          contentName: s.contentName ?? null,
          at: s.at,
          callerName: nameOf(s.callerId),
          byName: nameOf(s.updatedBy ?? s.createdBy),
          sellerName: nameOf(s.sellerId),
          repairsName: nameOf(s.repairsUserId),
          guildTaxPct: s.guildTaxPct,
          sellerPct: s.sellerPct,
          breakdown: b,
          members: s.members.map((m) => ({ ...m, amount: amountFor(s, b, m.userId) })),
          looters: s.log?.looters.map((l) => ({ name: l.name, count: l.count })) ?? [],
          messageUrl: s.messageId && s.messageChannelId ? `https://discord.com/channels/${guild.id}/${s.messageChannelId}/${s.messageId}` : null,
        };
      }),
      pending,
    };
  };

  app.get('/api/guilds/:guildId/loot', async (req) => {
    const { guild, config } = await requireGuild(req);
    return serializeLoot(guild, config);
  });

  app.patch('/api/guilds/:guildId/loot/settings', async (req) => {
    const { guild, config } = await requireGuild(req);
    const body = parse(lootSettingsSchema, req.body);
    if (body.managerRoleId && !guild.roles.cache.has(body.managerRoleId)) throw new HttpError(400, 'Ese rol no existe');
    lootCall(() => updateLootSettings(config, body));
    ConfigManager.saveConfig(config);
    return serializeLoot(guild, config);
  });

  app.put('/api/guilds/:guildId/loot/splits/:splitId/paid', async (req) => {
    const { guild, config, session } = await requireGuild(req);
    const { splitId } = req.params as { splitId: string };
    const { userId, paid } = parse(lootPaidSchema, req.body);
    const split = lootCall(() => setPaid(guild.id, splitId, { [userId]: paid }, session.userId));
    await refreshLootMessage(client, config, split);
    return serializeLoot(guild, config);
  });

  app.delete('/api/guilds/:guildId/loot/splits/:splitId', async (req) => {
    const { guild, config, session } = await requireGuild(req);
    const { splitId } = req.params as { splitId: string };
    const removed = lootCall(() => deleteSplit(guild.id, splitId));
    // Se devuelve a la tesorería lo que el reparto había abonado.
    syncLootTax(config, removed, 0, session.userId);
    // El mensaje publicado se borra para que nadie lo tome por bueno.
    if (removed.messageId && removed.messageChannelId) {
      const channel = await client.channels.fetch(removed.messageChannelId).catch(() => null);
      if (channel?.isTextBased()) await channel.messages.delete(removed.messageId).catch(() => null);
    }
    return serializeLoot(guild, config);
  });

  app.get('/api/guilds/:guildId/loot/export.csv', async (req, reply) => {
    const { guild, config } = await requireGuild(req);
    if (!getLimits(config).lootPro) throw new HttpError(403, 'Exportar el historial es Premium');
    reply.header('Content-Type', 'text/csv; charset=utf-8').header('Content-Disposition', 'attachment; filename="loot.csv"');
    // BOM para que Excel lea bien las tildes.
    return '﻿' + splitsCsv(listSplits(guild.id, true));
  });

  // ---------- Vínculo de Albion ----------

  // Ajustes, vinculados, última revisión y avisos de permisos.
  const serializeAlbion = (guild: Guild, config: GuildConfig) => {
    const s = albionSettings(config);
    const limits = getLimits(config);
    const sync = syncState(guild.id);
    return {
      settings: {
        ...s,
        officerRoleId: s.officerRoleId ?? null,
        logChannelId: s.logChannelId ?? null,
        linkedRoleId: s.linkedRoleId ?? null,
      },
      limits: { maxRules: limits.albionRoleRules, syncHours: limits.albionSyncHours },
      links: listLinks(guild.id).map((l) => ({
        userId: l.userId,
        userName: guild.members.cache.get(l.userId)?.displayName ?? l.userName,
        server: l.server,
        playerId: l.playerId,
        name: l.name,
        status: l.status,
        guildName: l.guildName ?? null,
        allianceTag: l.allianceTag ?? null,
        createdAt: l.createdAt,
        verifiedAt: l.verifiedAt ?? null,
        verifiedBy: l.verifiedBy ?? null,
        checkedAt: l.checkedAt ?? null,
        losingRoles: Boolean(l.misses && Object.keys(l.misses).length),
      })),
      sync: {
        lastAt: sync.lastAt ?? null,
        last: sync.last ?? null,
        manualAvailableAt: sync.last ? sync.last.at + MANUAL_SYNC_COOLDOWN_MS : 0,
      },
      issues: s.enabled ? albionRoleIssues(guild, s) : [],
    };
  };

  const albionCall = async <T,>(fn: () => Promise<T>): Promise<T> => {
    try {
      return await fn();
    } catch (err) {
      if (err instanceof LinkError || err instanceof AlbionError) throw new HttpError(400, err.message);
      throw err;
    }
  };

  app.get('/api/guilds/:guildId/albion', async (req) => {
    const { guild, config } = await requireGuild(req);
    return serializeAlbion(guild, config);
  });

  app.put('/api/guilds/:guildId/albion/settings', { config: { rateLimit: { max: 20, timeWindow: '1 minute' } } }, async (req) => {
    const { guild, config } = await requireGuild(req);
    const body = parse(albionSettingsSchema, req.body);
    const limits = getLimits(config);
    if (body.rules.length > limits.albionRoleRules) {
      throw new HttpError(403, `Tu plan permite ${limits.albionRoleRules} regla${limits.albionRoleRules === 1 ? '' : 's'} de rol por gremio o alianza`);
    }
    const roleOk = (id: string | null | undefined) => !id || (guild.roles.cache.has(id) && id !== guild.id && !guild.roles.cache.get(id)!.managed);
    const textOk = (id: string | null | undefined) => {
      if (!id) return true;
      const c = guild.channels.cache.get(id);
      return Boolean(c && (c.type === ChannelType.GuildText || c.type === ChannelType.GuildAnnouncement));
    };
    if (!roleOk(body.officerRoleId) || !roleOk(body.linkedRoleId) || !body.rules.every((r) => roleOk(r.roleId))) throw new HttpError(400, 'Rol no válido');
    if (!textOk(body.logChannelId)) throw new HttpError(400, 'Canal de registro no válido');
    if (new Set(body.rules.map((r) => r.id)).size !== body.rules.length) throw new HttpError(400, 'Hay reglas repetidas');

    // Los nombres salen de la API: se reutilizan los de las reglas que ya estaban y solo se
    // consultan las nuevas o las de otro servidor de Albion.
    const prev = albionSettings(config);
    const rules: AlbionRoleRule[] = [];
    for (const r of body.rules) {
      const old = prev.server === body.server ? prev.rules.find((o) => o.kind === r.kind && o.albionId === r.albionId) : undefined;
      if (old) {
        rules.push({ ...old, id: r.id, roleId: r.roleId });
        continue;
      }
      if (r.kind === 'guild') {
        const g = await albionCall(() => getGuildInfo(body.server, r.albionId));
        if (!g) throw new HttpError(400, 'Uno de los gremios ya no existe en Albion');
        rules.push({ id: r.id, kind: 'guild', albionId: g.id, name: g.name, tag: g.allianceTag, roleId: r.roleId });
      } else {
        const a = await albionCall(() => getAllianceInfo(body.server, r.albionId));
        if (!a) throw new HttpError(400, 'Una de las alianzas ya no existe en Albion');
        rules.push({ id: r.id, kind: 'alliance', albionId: a.id, name: a.name, tag: a.tag || undefined, roleId: r.roleId });
      }
    }
    const next: AlbionSettings = {
      enabled: body.enabled,
      server: body.server,
      requireApproval: body.requireApproval,
      officerRoleId: body.officerRoleId ?? undefined,
      logChannelId: body.logChannelId ?? undefined,
      linkedRoleId: body.linkedRoleId ?? undefined,
      setNickname: body.setNickname,
      rules,
    };
    config.albion = next;
    ConfigManager.saveConfig(config);
    return serializeAlbion(guild, config);
  });

  app.get('/api/guilds/:guildId/albion/guilds', { config: { rateLimit: { max: 30, timeWindow: '1 minute' } } }, async (req) => {
    await requireGuild(req);
    const { server, q } = parse(albionGuildSearchSchema, req.query);
    const found = await albionCall(() => searchGuilds(server, q));
    // La búsqueda no trae el nombre de la alianza: se completa para los primeros resultados.
    const out = [];
    for (const g of found.slice(0, 10)) {
      const a = g.allianceId ? await getAllianceInfo(server, g.allianceId).catch(() => null) : null;
      out.push({ id: g.id, name: g.name, alliance: a ? { id: a.id, name: a.name, tag: a.tag } : null });
    }
    return out;
  });

  app.post('/api/guilds/:guildId/albion/links/:userId/approve', async (req) => {
    const { guild, config, session } = await requireGuild(req);
    const { userId } = req.params as { userId: string };
    if (!snowflake.safeParse(userId).success) throw new HttpError(400, 'Usuario no válido');
    const problems = await albionCall(() => approveLink(client, guild, config, userId, session.userId));
    return { ...serializeAlbion(guild, config), problems };
  });

  app.post('/api/guilds/:guildId/albion/links/:userId/reject', async (req) => {
    const { guild, config, session } = await requireGuild(req);
    const { userId } = req.params as { userId: string };
    if (!snowflake.safeParse(userId).success) throw new HttpError(400, 'Usuario no válido');
    await albionCall(() => rejectLink(client, guild, config, userId, session.userId));
    return serializeAlbion(guild, config);
  });

  app.delete('/api/guilds/:guildId/albion/links/:userId', async (req) => {
    const { guild, config } = await requireGuild(req);
    const { userId } = req.params as { userId: string };
    if (!snowflake.safeParse(userId).success) throw new HttpError(400, 'Usuario no válido');
    const removed = await unlinkMember(guild, config, userId, 'Vínculo de Albion quitado desde el panel');
    if (!removed) throw new HttpError(404, 'Ese usuario no tiene vínculo');
    return serializeAlbion(guild, config);
  });

  app.post('/api/guilds/:guildId/albion/sync', { config: { rateLimit: { max: 5, timeWindow: '1 minute' } } }, async (req) => {
    const { guild, config } = await requireGuild(req);
    const { confirmRemovals } = parse(albionSyncSchema, req.body ?? {});
    if (!albionSettings(config).enabled) throw new HttpError(400, 'El vínculo de Albion está desactivado');
    try {
      await syncNow(client, guild.id, confirmRemovals);
    } catch (err) {
      // syncNow lanza Error con el motivo (otra revisión en curso, enfriamiento).
      if (err instanceof Error && !(err instanceof HttpError)) throw new HttpError(429, err.message);
      throw err;
    }
    return serializeAlbion(guild, config);
  });

  // ---------- Killboard ----------

  const serializeKillfeed = (guild: Guild, config: GuildConfig) => {
    const s = killfeedSettings(config);
    const limits = getLimits(config);
    const server = albionSettings(config).server;
    const me = guild.members.me;
    const issues: string[] = [];
    for (const id of [s.channelId, limits.killfeedPro ? s.deathsChannelId : undefined]) {
      if (!id || !me) continue;
      const ch = guild.channels.cache.get(id);
      if (!ch) issues.push('Uno de los canales del killboard ya no existe.');
      else if (!ch.permissionsFor(me)?.has([PermissionFlagsBits.ViewChannel, PermissionFlagsBits.SendMessages, PermissionFlagsBits.EmbedLinks, PermissionFlagsBits.AttachFiles])) {
        issues.push(`El bot no puede publicar en #${ch.name} (necesita Ver canal, Enviar mensajes, Insertar enlaces y Adjuntar archivos).`);
      }
    }
    if (s.highlightValue > 0 && s.highlightRoleId && me) {
      const role = guild.roles.cache.get(s.highlightRoleId);
      if (!role) issues.push('El rol de los destacados ya no existe.');
      else if (!role.mentionable && !me.permissions.has(PermissionFlagsBits.MentionEveryone)) {
        issues.push(`@${role.name} no es mencionable: actívalo en el rol o da al bot el permiso Mencionar a todos, o no recibirán aviso.`);
      }
    }
    return {
      settings: { ...s, channelId: s.channelId ?? null, deathsChannelId: s.deathsChannelId ?? null, highlightRoleId: s.highlightRoleId ?? null },
      limits: { maxGuilds: limits.killfeedGuilds, pro: limits.killfeedPro, maxLinkedPlayers: MAX_LINKED_PLAYERS },
      server,
      linkedCount: listLinks(guild.id).filter((l) => l.status === 'verified').length,
      issues: s.enabled ? issues : [],
    };
  };

  app.get('/api/guilds/:guildId/killfeed', async (req) => {
    const { guild, config } = await requireGuild(req);
    return serializeKillfeed(guild, config);
  });

  app.put('/api/guilds/:guildId/killfeed', { config: { rateLimit: { max: 20, timeWindow: '1 minute' } } }, async (req) => {
    const { guild, config } = await requireGuild(req);
    const body = parse(killfeedSchema, req.body);
    const limits = getLimits(config);
    if (body.guildIds.length > limits.killfeedGuilds) {
      throw new HttpError(403, `Tu plan permite seguir ${limits.killfeedGuilds} gremio${limits.killfeedGuilds === 1 ? '' : 's'}`);
    }
    if (new Set(body.guildIds).size !== body.guildIds.length) throw new HttpError(400, 'Hay gremios repetidos');
    const textOk = (id: string | null | undefined) => {
      if (!id) return true;
      const c = guild.channels.cache.get(id);
      return Boolean(c && (c.type === ChannelType.GuildText || c.type === ChannelType.GuildAnnouncement));
    };
    if (!textOk(body.channelId) || !textOk(body.deathsChannelId)) throw new HttpError(400, 'Canal no válido');
    if (body.highlightRoleId && (!guild.roles.cache.has(body.highlightRoleId) || body.highlightRoleId === guild.id || guild.roles.cache.get(body.highlightRoleId)!.managed)) {
      throw new HttpError(400, 'Rol no válido');
    }
    if (body.enabled && !body.channelId) throw new HttpError(400, 'Elige el canal donde publicar');

    // Los nombres salen de la API; los gremios que ya estaban no se vuelven a consultar.
    const prev = killfeedSettings(config);
    const guilds: KillfeedSettings['guilds'] = [];
    for (const id of body.guildIds) {
      const old = prev.guilds.find((g) => g.albionId === id);
      if (old) {
        guilds.push(old);
        continue;
      }
      const g = await albionCall(() => getGuildInfo(albionSettings(config).server, id));
      if (!g) throw new HttpError(400, 'Uno de los gremios ya no existe en Albion');
      guilds.push({ albionId: g.id, name: g.name });
    }
    config.killfeed = {
      enabled: body.enabled,
      channelId: body.channelId ?? undefined,
      deathsChannelId: body.deathsChannelId ?? undefined,
      mode: body.mode,
      minFame: body.minFame,
      minIp: body.minIp,
      minValue: body.minValue,
      highlightValue: body.highlightValue,
      highlightRoleId: body.highlightRoleId ?? undefined,
      battleMinEvents: body.battleMinEvents,
      weeklySummary: body.weeklySummary,
      guilds,
      linkedOnly: body.linkedOnly,
      includeLinked: body.includeLinked,
    };
    // Sin resumen semanal el histórico de kills no se usa: se borra en el momento.
    if (!body.enabled || !body.weeklySummary) purgeStats(guild.id);
    ConfigManager.saveConfig(config);
    return serializeKillfeed(guild, config);
  });

  // Publica el evento más reciente del primer gremio seguido, sin filtros, para ver cómo queda.
  app.post('/api/guilds/:guildId/killfeed/test', { config: { rateLimit: { max: 3, timeWindow: '1 minute' } } }, async (req) => {
    const { guild, config } = await requireGuild(req);
    const s = killfeedSettings(config);
    const first = s.guilds[0];
    if (!first) throw new HttpError(400, 'Añade primero un gremio');
    const events = await albionCall(() => getGuildEvents(albionSettings(config).server, first.albionId, 0, 10));
    const tracked = { guildIds: new Set(s.guilds.map((g) => g.albionId)), playerIds: new Set<string>() };
    const pick = events.map((e) => ({ e, kind: classifyEvent(e, tracked) })).find((x) => x.kind);
    if (!pick) throw new HttpError(404, `La API no tiene kills ni muertes recientes de ${first.name}`);
    try {
      await postTestEvent(client, config, pick.e, pick.kind!);
    } catch (err) {
      throw new HttpError(400, `No pude publicar: ${(err as Error).message}`);
    }
    return serializeKillfeed(guild, config);
  });

  // ---------- Regear ----------

  const serializeRegear = (guild: Guild, config: GuildConfig) => {
    const s = regearSettings(config);
    const pro = getLimits(config).regearPro;
    const since = pro ? 0 : Date.now() - FREE_REGEAR_HISTORY_DAYS * 24 * 60 * 60 * 1000;
    const all = listRegears(guild.id);
    const nameOf = (id?: string) => (id ? guild.members.cache.get(id)?.displayName ?? null : null);
    // Las pendientes y aprobadas se ven siempre; el historial cerrado se recorta en gratis.
    const visible = all.filter((r) => r.status === 'pending' || r.status === 'approved' || r.createdAt >= since);
    const me = guild.members.me;
    const issues: string[] = [];
    if (s.enabled && s.channelId && me) {
      const ch = guild.channels.cache.get(s.channelId);
      if (!ch) issues.push('El canal de regear ya no existe.');
      else if (!ch.permissionsFor(me)?.has([PermissionFlagsBits.ViewChannel, PermissionFlagsBits.SendMessages, PermissionFlagsBits.EmbedLinks, PermissionFlagsBits.AttachFiles])) {
        issues.push(`El bot no puede publicar en #${ch.name} (necesita Ver canal, Enviar mensajes, Insertar enlaces y Adjuntar archivos).`);
      }
    }
    if (s.enabled && !albionSettings(config).enabled) issues.push('El vínculo de Albion está desactivado: los jugadores necesitan vincular su personaje para pedir regear.');
    return {
      settings: { ...s, channelId: s.channelId ?? null, managerRoleId: s.managerRoleId ?? null },
      pro,
      historyDays: pro ? null : FREE_REGEAR_HISTORY_DAYS,
      canPaySilver: canPayInSilver(config),
      issues,
      requests: visible.map((r) => ({
        id: r.id,
        userId: r.userId,
        userName: nameOf(r.userId) ?? r.userName,
        playerName: r.playerName,
        eventId: r.eventId,
        diedAt: r.diedAt,
        killerName: r.killerName,
        killerGuild: r.killerGuild ?? null,
        ip: r.ip,
        fame: r.fame,
        items: (['MainHand', 'OffHand', 'Head', 'Armor', 'Shoes', 'Cape', 'Mount'] as const)
          .filter((slot) => r.equipment[slot])
          .map((slot) => ({ slot, type: r.equipment[slot]!.type, quality: r.equipment[slot]!.quality, name: eventItemName(r.equipment[slot]), warn: r.warnSlots.includes(slot) })),
        ping: r.ping ? { title: r.ping.title, contentName: r.ping.contentName, roleName: r.ping.roleName ?? null, startTimeUnix: r.ping.startTimeUnix } : null,
        warnings: r.warnings,
        status: r.status,
        createdAt: r.createdAt,
        decidedByName: nameOf(r.decidedBy),
        decidedAt: r.decidedAt ?? null,
        deliveredByName: nameOf(r.deliveredBy),
        deliveredAt: r.deliveredAt ?? null,
        paidSilver: r.paidSilver ?? null,
        reason: r.reason ?? null,
        messageUrl: r.message ? `https://discord.com/channels/${guild.id}/${r.message.channelId}/${r.message.messageId}` : null,
      })),
    };
  };

  app.get('/api/guilds/:guildId/regear', async (req) => {
    const { guild, config } = await requireGuild(req);
    return serializeRegear(guild, config);
  });

  app.patch('/api/guilds/:guildId/regear/settings', async (req) => {
    const { guild, config } = await requireGuild(req);
    const body = parse(regearSettingsSchema, req.body);
    if (body.managerRoleId && !guild.roles.cache.has(body.managerRoleId)) throw new HttpError(400, 'Ese rol no existe');
    if (body.channelId) {
      const c = guild.channels.cache.get(body.channelId);
      if (!c || (c.type !== ChannelType.GuildText && c.type !== ChannelType.GuildAnnouncement)) throw new HttpError(400, 'Canal no válido');
    }
    const prev = regearSettings(config);
    config.regear = {
      enabled: body.enabled ?? prev.enabled,
      channelId: body.channelId === undefined ? prev.channelId : body.channelId ?? undefined,
      managerRoleId: body.managerRoleId === undefined ? prev.managerRoleId : body.managerRoleId ?? undefined,
      windowHours: body.windowHours ?? prev.windowHours,
      requireRoster: body.requireRoster ?? prev.requireRoster,
    };
    ConfigManager.saveConfig(config);
    return serializeRegear(guild, config);
  });

  app.post('/api/guilds/:guildId/regear/:regearId/status', async (req) => {
    const { guild, config, session } = await requireGuild(req);
    const { regearId } = req.params as { regearId: string };
    const { status, reason, silver } = parse(regearStatusSchema, req.body);
    try {
      if (status === 'delivered' && silver) await deliverRegearInSilver(client, guild, config, regearId, silver, session.userId);
      else await changeRegearStatus(client, guild, config, regearId, status, session.userId, reason || undefined);
    } catch (err) {
      if (err instanceof RegearError || err instanceof BankError) throw new HttpError(400, err.message);
      throw err;
    }
    return serializeRegear(guild, config);
  });

  app.get('/api/guilds/:guildId/regear/export.csv', async (req, reply) => {
    const { guild, config } = await requireGuild(req);
    if (!getLimits(config).regearPro) throw new HttpError(403, 'Exportar el historial es Premium');
    reply.header('Content-Type', 'text/csv; charset=utf-8').header('Content-Disposition', 'attachment; filename="regears.csv"');
    // BOM para que Excel lea bien las tildes.
    return '﻿' + regearsCsv(listRegears(guild.id));
  });

  // ---------- Banco del gremio ----------

  // Ajustes, totales, saldos, retiros pendientes e historial (recortado en gratis).
  const serializeBank = (guild: Guild, config: GuildConfig) => {
    const s = bankSettings(config);
    const pro = getLimits(config).bankPro;
    const nameOf = (id: string | undefined, fallback?: string) => (id ? guild.members.cache.get(id)?.displayName ?? fallback ?? null : null);
    const avatarOf = (id: string) => guild.members.cache.get(id)?.displayAvatarURL({ size: 64 }) ?? null;
    const issues: string[] = [];
    const me = guild.members.me;
    if (s.enabled && s.channelId && me) {
      const ch = guild.channels.cache.get(s.channelId);
      if (!ch) issues.push('El canal de retiros ya no existe.');
      else if (!ch.permissionsFor(me)?.has([PermissionFlagsBits.ViewChannel, PermissionFlagsBits.SendMessages, PermissionFlagsBits.EmbedLinks])) {
        issues.push(`El bot no puede publicar en #${ch.name} (necesita Ver canal, Enviar mensajes e Insertar enlaces).`);
      }
    }
    return {
      settings: { enabled: s.enabled, bankerRoleId: s.bankerRoleId ?? null, channelId: s.channelId ?? null },
      pro,
      historyDays: pro ? null : FREE_BANK_HISTORY_DAYS,
      issues,
      totals: bankTotals(guild.id),
      accounts: bankRanking(guild.id).map((r) => ({ ...r, name: nameOf(r.userId, r.name), avatar: avatarOf(r.userId) })),
      withdrawals: listWithdrawals(guild.id, 'pending').map((w) => ({
        id: w.id,
        userId: w.userId,
        name: nameOf(w.userId, w.name),
        avatar: avatarOf(w.userId),
        amount: w.amount,
        createdAt: w.createdAt,
        messageUrl: w.message ? `https://discord.com/channels/${guild.id}/${w.message.channelId}/${w.message.messageId}` : null,
      })),
      history: bankHistory(guild.id, { sinceDays: pro ? null : FREE_BANK_HISTORY_DAYS, limit: pro ? 500 : 200 }).map((t) => ({
        id: t.id,
        kind: t.kind,
        at: t.at,
        byName: nameOf(t.by),
        deltas: t.deltas.map((d) => ({ ...d, name: nameOf(d.userId, d.name) })),
        treasury: t.treasury,
        note: t.note ?? null,
      })),
    };
  };

  const bankCall = <T>(fn: () => T): T => {
    try {
      return fn();
    } catch (err) {
      if (err instanceof BankError) throw new HttpError(400, err.message);
      throw err;
    }
  };

  app.get('/api/guilds/:guildId/bank', async (req) => {
    const { guild, config } = await requireGuild(req);
    return serializeBank(guild, config);
  });

  // Buscador de miembros del servidor (para elegir a quién se le registra un movimiento). Sin bots.
  app.get('/api/guilds/:guildId/members/search', { config: { rateLimit: { max: 60, timeWindow: '1 minute' } } }, async (req) => {
    const { guild } = await requireGuild(req);
    const q = String((req.query as { q?: unknown }).q ?? '').trim().slice(0, 32);
    if (q.length < 2) return { members: [] };
    const found = /^\d{15,25}$/.test(q)
      ? [await guild.members.fetch(q).catch(() => null)].filter((m): m is NonNullable<typeof m> => Boolean(m))
      : [...(await guild.members.search({ query: q, limit: 15 }).catch(() => new Map())).values()];
    return {
      members: found
        .filter((m) => !m.user.bot)
        .slice(0, 10)
        .map((m) => ({ id: m.id, name: m.displayName, username: m.user.username, avatar: m.displayAvatarURL({ size: 64 }) })),
    };
  });

  app.patch('/api/guilds/:guildId/bank/settings', async (req) => {
    const { guild, config } = await requireGuild(req);
    const body = parse(bankSettingsSchema, req.body);
    if (body.bankerRoleId && !guild.roles.cache.has(body.bankerRoleId)) throw new HttpError(400, 'Ese rol no existe');
    if (body.channelId) {
      const c = guild.channels.cache.get(body.channelId);
      if (!c || (c.type !== ChannelType.GuildText && c.type !== ChannelType.GuildAnnouncement)) throw new HttpError(400, 'Canal no válido');
    }
    updateBankSettings(config, body);
    ConfigManager.saveConfig(config);
    return serializeBank(guild, config);
  });

  app.post('/api/guilds/:guildId/bank/moves', { config: { rateLimit: { max: 30, timeWindow: '1 minute' } } }, async (req) => {
    const { guild, config, session } = await requireGuild(req);
    const body = parse(bankMoveSchema, req.body);
    const note = body.note ?? '';
    if (body.kind === 'treasury') {
      bankCall(() => treasuryMove(config, body.amount, session.userId, note));
    } else {
      const member = await guild.members.fetch(body.userId!).catch(() => null);
      if (!member) throw new HttpError(400, 'Ese usuario no está en el servidor');
      if (member.user.bot) throw new HttpError(400, 'Los bots no tienen cuenta en el banco');
      if (body.kind === 'deposit') bankCall(() => bankDeposit(config, member.id, member.displayName, body.amount, session.userId, note));
      else bankCall(() => bankAdjust(config, member.id, member.displayName, body.amount, session.userId, note));
    }
    return serializeBank(guild, config);
  });

  app.post('/api/guilds/:guildId/bank/withdrawals/:withdrawalId', async (req) => {
    const { guild, config, session } = await requireGuild(req);
    const { withdrawalId } = req.params as { withdrawalId: string };
    const { action, reason } = parse(bankWithdrawalSchema, req.body);
    try {
      await settleWithdrawal(client, guild, config, withdrawalId, action, session.userId, reason || undefined);
    } catch (err) {
      if (err instanceof BankError) throw new HttpError(400, err.message);
      throw err;
    }
    return serializeBank(guild, config);
  });

  app.get('/api/guilds/:guildId/bank/export.csv', async (req, reply) => {
    const { guild, config } = await requireGuild(req);
    if (!getLimits(config).bankPro) throw new HttpError(403, 'Exportar el historial es Premium');
    reply.header('Content-Type', 'text/csv; charset=utf-8').header('Content-Disposition', 'attachment; filename="banco.csv"');
    // BOM para que Excel lea bien las tildes.
    return '\uFEFF' + bankCsv(bankHistory(guild.id));
  });

  // ---------- Plan y membresía del servidor ----------
  app.post('/api/guilds/:guildId/redeem', { config: { rateLimit: { max: 10, timeWindow: '1 minute' } } }, async (req) => {
    const { guild, config, session } = await requireGuild(req);
    const { code } = parse(redeemSchema, req.body);
    try {
      redeemCode(code, config, session.userId);
    } catch (err) {
      if (err instanceof MembershipError) throw new HttpError(400, err.message);
      throw err;
    }
    return serializeGuild(guild, config);
  });

  // Prueba de Premium por unirse al servidor de soporte.
  app.post('/api/guilds/:guildId/trial', { config: { rateLimit: { max: 5, timeWindow: '1 minute' } } }, async (req) => {
    const { guild, config, session } = await requireGuild(req);
    const blocker = trialBlocker(config, session.userId);
    if (blocker) throw new HttpError(400, blocker);
    const member = await isSupportMember(client, session.userId);
    if (member === null) throw new HttpError(503, 'La prueba no está disponible ahora mismo. Inténtalo más tarde.');
    if (!member) throw new HttpError(400, 'Únete primero al servidor de soporte y vuelve a pulsar el botón.');
    try {
      startTrial(config, session.userId);
    } catch (err) {
      if (err instanceof MembershipError) throw new HttpError(400, err.message);
      throw err;
    }
    return serializeGuild(guild, config);
  });

  const membershipCall = <T>(fn: () => T): T => {
    try {
      return fn();
    } catch (err) {
      if (err instanceof MembershipError) throw new HttpError(400, err.message);
      throw err;
    }
  };

  // ---------- Pagos (paquetes prepagados): Mercado Pago en COP y PayPal en USD ----------
  app.post('/api/guilds/:guildId/checkout', { config: { rateLimit: { max: 10, timeWindow: '1 minute' } } }, async (req) => {
    const { guild, config, session } = await requireGuild(req);
    const { packageId, provider, lang } = parse(checkoutSchema, req.body);
    const pkg = premiumPackages().find((p) => p.id === packageId);
    if (!pkg) throw new HttpError(400, 'Paquete no válido');
    if (hasTimedPremium(config) && !config.premiumUntil) throw new HttpError(400, 'Este servidor ya tiene Premium de por vida');
    const title = `${botBrandName()} Premium · ${pkg.label}`;
    const description = `Premium ${pkg.label} para ${guild.name}`;

    if (provider === 'polar') {
      const polar = polarEnv();
      if (!polar) throw new HttpError(404, 'Los pagos internacionales con tarjeta no están activados');
      const order = createOrder({
        guildId: guild.id,
        guildName: guild.name,
        userId: session.userId,
        packageId: pkg.id,
        days: pkg.days,
        amount: pkg.priceUsd,
        currency: 'USD',
        test: polar.test,
        provider: 'polar',
      });
      try {
        const { id, url } = await createPolarCheckout(polar, {
          invoice: order.invoice,
          guildId: guild.id,
          amount: pkg.priceUsd,
          successUrl: `${panelUrl}/pago/polar/${order.invoice}`,
          returnUrl: `${panelUrl}/#/g/${guild.id}/plan`,
          locale: lang === 'pt' ? 'pt' : lang === 'en' ? 'en' : lang === 'es' ? 'es' : undefined,
        });
        setProviderOrderId(order.invoice, id);
        return { url, test: polar.test, invoice: order.invoice };
      } catch (err) {
        void reportError('Polar · crear el pago', err);
        throw new HttpError(502, 'No se pudo iniciar el pago. Inténtalo en unos minutos.');
      }
    }

    if (provider === 'paypal') {
      const pp = payPalEnv();
      if (!pp) throw new HttpError(404, 'Los pagos con PayPal no están activados');
      const order = createOrder({
        guildId: guild.id,
        guildName: guild.name,
        userId: session.userId,
        packageId: pkg.id,
        days: pkg.days,
        amount: pkg.priceUsd,
        currency: 'USD',
        test: pp.test,
        provider: 'paypal',
      });
      try {
        const { id, approveUrl } = await createPayPalOrder(pp, {
          invoice: order.invoice,
          description: `${title} · ${guild.name}`,
          amount: pkg.priceUsd,
          brandName: botBrandName(),
          returnUrl: `${panelUrl}/pago/paypal/${order.invoice}`,
          cancelUrl: `${panelUrl}/pago/paypal/${order.invoice}?cancelado=1`,
          locale: lang === 'pt' ? 'pt-BR' : lang === 'en' ? 'en-US' : lang === 'es' ? 'es-XC' : undefined,
        });
        setProviderOrderId(order.invoice, id);
        return { url: approveUrl, test: pp.test, invoice: order.invoice };
      } catch (err) {
        void reportError('PayPal · crear el pago', err);
        throw new HttpError(502, 'No se pudo iniciar el pago. Inténtalo en unos minutos.');
      }
    }

    const pay = mercadoPagoEnv();
    if (!pay) throw new HttpError(404, 'Los pagos con Mercado Pago no están activados');
    const order = createOrder({
      guildId: guild.id,
      guildName: guild.name,
      userId: session.userId,
      packageId: pkg.id,
      days: pkg.days,
      amount: pkg.priceCop,
      currency: 'COP',
      test: pay.test,
      provider: 'mercadopago',
    });
    try {
      const url = await createPreference(pay, {
        invoice: order.invoice,
        title,
        description: description.slice(0, 250),
        amount: pkg.priceCop,
        returnUrl: `${panelUrl}/pago/respuesta/${order.invoice}`,
        // source_news=webhooks: solo avisos en formato Webhooks (firmados), no los IPN antiguos.
        notificationUrl: `${panelUrl}/webhooks/mercadopago?source_news=webhooks`,
      });
      return { url, test: pay.test, invoice: order.invoice };
    } catch (err) {
      void reportError('Mercado Pago · crear el pago', err);
      throw new HttpError(502, 'No se pudo iniciar el pago. Inténtalo en unos minutos.');
    }
  });

  app.get('/api/guilds/:guildId/orders/:invoice', async (req) => {
    const { guild } = await requireGuild(req);
    const { invoice } = req.params as { invoice: string };
    const order = getOrder(invoice);
    if (!order || order.guildId !== guild.id) throw new HttpError(404, 'Pago no encontrado');
    return { status: order.status, days: order.days, amount: order.amount };
  });

  // Consulta un pago a la API de Mercado Pago y lo aplica a su orden. Es la única vía que da o quita
  // Premium: el webhook y la vuelta del usuario solo aportan el id del pago.
  const syncMercadoPagoPayment = async (paymentId: string, source: string) => {
    const pay = mercadoPagoEnv();
    if (!pay || !/^\d{1,20}$/.test(paymentId)) return;
    const p = await getPayment(pay, paymentId);
    if (!p) {
      console.warn(`[Mercado Pago] ${source}: el pago ${paymentId} no existe o no es de esta cuenta.`);
      return;
    }
    applyMercadoPagoPayment(p, source);
  };

  // Pagos de prueba en órdenes reales ya avisados, para no repetir la alerta en cada revisión.
  const reportedTestPayments = new Set<number>();

  // Aplica a su orden un pago ya consultado a la API, nunca datos que vengan del navegador.
  // Descarta pagos de órdenes desconocidas, con otro importe o moneda, o de prueba en una orden real.
  const applyMercadoPagoPayment = (p: MpPayment, source: string) => {
    const order = getOrder(p.external_reference ?? '');
    if (!order) {
      console.warn(`[Mercado Pago] ${source}: pago ${p.id} de una orden desconocida (${p.external_reference ?? 'sin referencia'}).`);
      return;
    }
    if (Number(p.transaction_amount) !== order.amount || p.currency_id !== order.currency) {
      console.warn(`[Mercado Pago] ${order.invoice}: importe ${p.transaction_amount} ${p.currency_id} no coincide con ${order.amount} ${order.currency}.`);
      return;
    }
    // Una orden real (MP_TEST=false) solo se paga con dinero real: un pago de prueba no da Premium.
    if (!order.test && p.live_mode === false) {
      if (reportedTestPayments.has(p.id)) return; // La revisión periódica lo vuelve a ver; se avisa una vez.
      reportedTestPayments.add(p.id);
      void reportError(
        'Mercado Pago · pago de prueba en producción',
        new Error(`La orden ${order.invoice} recibió el pago de prueba ${p.id}; no se activa Premium. Revisa que MP_ACCESS_TOKEN sea de producción.`)
      );
      return;
    }
    const state = mapStatus(p.status);
    if (!state) return;
    const { changed } = membershipCall(() => settleOrder(order.invoice, state, { paymentRef: String(p.id) }));
    if (changed) console.log(`💳 Mercado Pago ${order.invoice} (${order.guildName ?? order.guildId}): ${state} · pago ${p.id}${order.test ? ' [prueba]' : ''} · vía ${source}.`);
  };

  // Página a la que vuelve el usuario tras pagar. Si trae el id del pago se consulta en el momento,
  // por si el webhook tarda; el resultado se toma de la API, nunca de los parámetros de la URL.
  app.get('/pago/respuesta/:invoice', async (req, reply) => {
    const { invoice } = req.params as { invoice: string };
    const order = /^MU-[0-9A-F]{12}$/.test(invoice) ? getOrder(invoice) : undefined;
    if (!order) return reply.redirect('/', 303);
    const q = req.query as Record<string, unknown>;
    const paymentId = String(q.payment_id ?? q.collection_id ?? '');
    if (paymentId && paymentId !== 'null') {
      await syncMercadoPagoPayment(paymentId, 'vuelta del usuario').catch((err) =>
        console.warn('[Mercado Pago] No se pudo consultar el pago al volver:', (err as Error).message)
      );
    }
    return reply.redirect(`/?pago=${order.invoice}#/g/${order.guildId}/plan`, 303);
  });

  // Avisos de Mercado Pago, servidor a servidor. Llegan en formato Webhooks (?data.id=&type=payment,
  // con cuerpo JSON) o IPN antiguo (?topic=payment&id=). Responder 500 hace que Mercado Pago reintente.
  //
  // El aviso solo trae un id y el Premium sale siempre de consultar el pago a la API con nuestro
  // token, así que un aviso falso no puede dar nada por sí solo. Aun así:
  //  - En producción (MP_TEST=false) con MP_WEBHOOK_SECRET la firma es obligatoria: los avisos sin
  //    firma válida, y los IPN, que no se firman, se rechazan y se avisa por el canal de alertas.
  //    MP_WEBHOOK_STRICT=false vuelve al modo tolerante.
  //  - En pruebas la firma se comprueba pero no bloquea, y se registra el detalle para diagnosticar.
  const strictSignature = (pay: NonNullable<ReturnType<typeof mercadoPagoEnv>>) =>
    Boolean(pay.webhookSecret && !pay.test && process.env.MP_WEBHOOK_STRICT !== 'false');
  // Comprobaciones de la configuración de Mercado Pago al arrancar; los problemas van al canal de alertas.
  {
    const pay = mercadoPagoEnv();
    if (pay && !pay.test && !pay.webhookSecret) {
      void reportError('Mercado Pago', new Error('Pagos en producción sin MP_WEBHOOK_SECRET: no se puede verificar la firma de los avisos.'));
    }
    const mismatch = pay && credentialsMismatch(pay);
    if (mismatch) void reportError('Mercado Pago', new Error(mismatch));
    else if (pay) {
      checkAccount(pay)
        .then((warning) => warning && void reportError('Mercado Pago · configuración', new Error(warning)))
        .catch((err) => console.warn('[Mercado Pago] No se pudo comprobar la cuenta al arrancar:', (err as Error).message));
    }
  }

  // Red de seguridad: si un aviso de Mercado Pago se pierde o se rechaza, la orden quedaría pendiente
  // para siempre (PSE y Efecty se aprueban horas después). Cada 20 min se buscan en la API los pagos
  // de las órdenes abiertas de los últimos 3 días y se aplican igual que un aviso.
  const reconcileOrders = async () => {
    const pay = mercadoPagoEnv();
    if (!pay) return;
    const since = Date.now() - 3 * 24 * 60 * 60 * 1000;
    const open = listOrders({ limit: 500 }).filter(
      (o) => o.provider === 'mercadopago' && (o.status === 'created' || o.status === 'pending') && o.createdAt >= since
    );
    for (const o of open) {
      try {
        const payments = await searchPayments(pay, o.invoice);
        // Del más antiguo al más reciente, para que el último estado sea el que cuente.
        for (const p of payments.reverse()) applyMercadoPagoPayment(p, 'revisión periódica');
      } catch (err) {
        void reportError('Mercado Pago · revisión de órdenes pendientes', err);
        return; // Si la API falla, se reintenta en la siguiente vuelta.
      }
    }
  };
  setTimeout(() => void reconcileOrders(), 60_000).unref();
  setInterval(() => void reconcileOrders(), 20 * 60_000).unref();

  // ---------- Polar (pagos internacionales con tarjeta en USD) ----------

  // Avisos de órdenes de Polar ya avisados por no cuadrar, para no repetir la alerta en cada revisión.
  const reportedPolarMismatch = new Set<string>();

  // Aplica a su orden una orden de Polar ya consultada a la API, nunca datos del navegador ni del aviso.
  // Descarta órdenes de otro checkout, de otra orden nuestra o con otro importe o moneda.
  const applyPolarOrder = (o: PolarOrder, source: string) => {
    const invoice = typeof o.metadata?.invoice === 'string' ? o.metadata.invoice : '';
    const order = getOrder(invoice);
    if (!order || order.provider !== 'polar') {
      console.warn(`[Polar] ${source}: orden ${o.id} de una orden desconocida (${invoice || 'sin referencia'}).`);
      return;
    }
    const mismatch =
      (o.checkout_id && order.providerOrderId && o.checkout_id !== order.providerOrderId ? `es del checkout ${o.checkout_id}, no de ${order.providerOrderId}` : null) ??
      polarOrderMismatch(o, order);
    if (mismatch) {
      if (!reportedPolarMismatch.has(o.id)) {
        reportedPolarMismatch.add(o.id);
        void reportError('Polar · orden que no cuadra', new Error(`${order.invoice}: la orden de Polar ${o.id} ${mismatch}. No se toca el Premium.`));
      }
      return;
    }
    if (o.status === 'partially_refunded' && !reportedPolarMismatch.has(`${o.id}:partial`)) {
      reportedPolarMismatch.add(`${o.id}:partial`);
      void reportError('Polar · reembolso parcial', new Error(`La orden ${order.invoice} (Polar ${o.id}) tiene un reembolso parcial: el Premium no se toca, revísalo a mano.`));
    }
    const state = mapPolarOrderStatus(o.status);
    if (!state) return;
    const { changed } = membershipCall(() => settleOrder(order.invoice, state, { paymentRef: o.id }));
    if (changed) console.log(`💳 Polar ${order.invoice} (${order.guildName ?? order.guildId}): ${state} · orden ${o.id}${order.test ? ' [sandbox]' : ''} · vía ${source}.`);
  };

  /** Lleva una orden nuestra al estado de su checkout de Polar: aplica sus órdenes o la marca rechazada si el pago falló. */
  const syncPolarCheckout = async (order: PaymentOrder, source: string) => {
    const polar = polarEnv();
    if (!polar || !order.providerOrderId) return;
    const orders = await listPolarOrdersByCheckout(polar, order.providerOrderId);
    if (orders.length) {
      for (const o of orders) applyPolarOrder(o, source);
      return;
    }
    const checkout = await getPolarCheckout(polar, order.providerOrderId);
    if (checkout?.status === 'failed' && (order.status === 'created' || order.status === 'pending')) {
      membershipCall(() => settleOrder(order.invoice, 'rejected', {}));
      console.warn(`[Polar] ${order.invoice}: el pago del checkout ${checkout.id} falló · vía ${source}.`);
    }
  };

  // Página a la que vuelve el usuario desde Polar tras pagar. El resultado sale de la API, no de la URL.
  app.get('/pago/polar/:invoice', { config: { rateLimit: { max: 30, timeWindow: '1 minute' } } }, async (req, reply) => {
    const { invoice } = req.params as { invoice: string };
    const order = /^MU-[0-9A-F]{12}$/.test(invoice) ? getOrder(invoice) : undefined;
    if (!order || order.provider !== 'polar') return reply.redirect('/', 303);
    await syncPolarCheckout(order, 'vuelta del usuario').catch((err) => console.warn('[Polar] No se pudo consultar el pago al volver:', (err as Error).message));
    return reply.redirect(`/?pago=${order.invoice}#/g/${order.guildId}/plan`, 303);
  });

  // Comprobación de la configuración de Polar al arrancar; los problemas van al canal de alertas.
  {
    const polar = polarEnv();
    if (polar && !polar.test && !polar.webhookSecret) {
      void reportError('Polar', new Error('Pagos en producción sin POLAR_WEBHOOK_SECRET: no se reciben los avisos y los pagos se detectan solo al volver o en la revisión periódica.'));
    }
    if (polar) {
      checkPolarSetup(polar)
        .then((warning) => warning && void reportError('Polar · configuración', new Error(warning)))
        .catch((err) => console.warn('[Polar] No se pudo comprobar la cuenta al arrancar:', (err as Error).message));
    }
  }

  // Red de seguridad: cada 20 min se consultan los checkouts de Polar abiertos de los últimos 3 días,
  // por si el usuario cerró la pestaña sin volver y el aviso no llegó.
  const reconcilePolar = async () => {
    if (!polarEnv()) return;
    const since = Date.now() - 3 * 24 * 60 * 60 * 1000;
    const open = listOrders({ limit: 500 }).filter(
      (o) => o.provider === 'polar' && o.providerOrderId && (o.status === 'created' || o.status === 'pending') && o.createdAt >= since
    );
    for (const o of open) {
      try {
        await syncPolarCheckout(o, 'revisión periódica');
      } catch (err) {
        void reportError('Polar · revisión de órdenes pendientes', err);
        return; // Si la API falla, se reintenta en la siguiente vuelta.
      }
    }
  };
  setTimeout(() => void reconcilePolar(), 120_000).unref();
  setInterval(() => void reconcilePolar(), 20 * 60_000).unref();

  // ---------- PayPal (pagos internacionales en USD) ----------

  // Aplica a su orden una captura ya consultada a la API, nunca datos del navegador ni del aviso.
  // Descarta capturas de órdenes desconocidas o con otro importe o moneda.
  const applyPayPalCapture = (capture: PayPalCapture, source: string, paypalOrderId?: string) => {
    const invoice = capture.custom_id ?? capture.invoice_id ?? '';
    const order = getOrder(invoice);
    if (!order || order.provider !== 'paypal') {
      console.warn(`[PayPal] ${source}: captura ${capture.id} de una orden desconocida (${invoice || 'sin referencia'}).`);
      return;
    }
    const ppOrderId = paypalOrderId ?? capture.supplementary_data?.related_ids?.order_id;
    if (ppOrderId && order.providerOrderId && ppOrderId !== order.providerOrderId) {
      console.warn(`[PayPal] ${order.invoice}: la captura ${capture.id} es de la orden ${ppOrderId}, no de ${order.providerOrderId}.`);
      return;
    }
    if (capture.amount?.currency_code !== order.currency || capture.amount.value !== formatUsd(order.amount)) {
      console.warn(`[PayPal] ${order.invoice}: importe ${capture.amount?.value ?? '?'} ${capture.amount?.currency_code ?? '?'} no coincide con ${formatUsd(order.amount)} ${order.currency}.`);
      return;
    }
    if (capture.status === 'PARTIALLY_REFUNDED') {
      void reportError('PayPal · reembolso parcial', new Error(`La orden ${order.invoice} (captura ${capture.id}) tiene un reembolso parcial: el Premium no se toca, revísalo a mano.`));
      return;
    }
    const state = mapCaptureStatus(capture.status);
    if (!state) return;
    const { changed } = membershipCall(() => settleOrder(order.invoice, state, { paymentRef: capture.id, transactionId: ppOrderId }));
    if (changed) console.log(`💳 PayPal ${order.invoice} (${order.guildName ?? order.guildId}): ${state} · captura ${capture.id}${order.test ? ' [sandbox]' : ''} · vía ${source}.`);
  };

  /**
   * Lleva una orden nuestra al estado de su orden de PayPal: si el usuario ya aprobó el pago y aún no
   * se cobró, la captura (aunque haya cerrado la pestaña antes de volver); si ya se cobró, aplica la
   * captura. Si PayPal rechaza la tarjeta o el saldo, la orden queda rechazada.
   */
  const syncPayPalOrder = async (order: PaymentOrder, source: string) => {
    const pp = payPalEnv();
    if (!pp || !order.providerOrderId) return;
    let ppOrder = await getPayPalOrder(pp, order.providerOrderId);
    if (!ppOrder) {
      console.warn(`[PayPal] ${source}: la orden ${order.providerOrderId} (${order.invoice}) no existe o no es de esta cuenta.`);
      return;
    }
    if (ppOrder.status === 'APPROVED') {
      try {
        ppOrder = await capturePayPalOrder(pp, ppOrder.id);
      } catch (err) {
        if (err instanceof PayPalError && err.status === 422) {
          // INSTRUMENT_DECLINED y similares: no se cobró nada. El usuario puede intentarlo de nuevo.
          console.warn(`[PayPal] ${order.invoice}: captura rechazada (${err.issue ?? err.status}) · vía ${source}.`);
          membershipCall(() => settleOrder(order.invoice, 'rejected', {}));
          return;
        }
        throw err;
      }
      if (!ppOrder) return;
    }
    if (ppOrder.status === 'VOIDED') {
      membershipCall(() => settleOrder(order.invoice, 'rejected', {}));
      return;
    }
    const capture = captureOfOrder(ppOrder);
    if (!capture) return; // CREATED o PAYER_ACTION_REQUIRED: el usuario aún no ha aprobado el pago.
    // La captura dentro de la orden no repite el custom_id en todas las versiones de la API.
    applyPayPalCapture({ ...capture, custom_id: capture.custom_id ?? order.invoice }, source, ppOrder.id);
  };

  // Página a la que vuelve el usuario desde PayPal (return_url y cancel_url). Al aprobar, aquí es
  // donde se cobra: PayPal solo autoriza, y el pago no existe hasta que se captura.
  app.get('/pago/paypal/:invoice', { config: { rateLimit: { max: 30, timeWindow: '1 minute' } } }, async (req, reply) => {
    const { invoice } = req.params as { invoice: string };
    const order = /^MU-[0-9A-F]{12}$/.test(invoice) ? getOrder(invoice) : undefined;
    if (!order || order.provider !== 'paypal') return reply.redirect('/', 303);
    const q = req.query as Record<string, unknown>;
    if (q.cancelado !== undefined) {
      // Canceló en PayPal: no se cobró nada. 'rejected' no es final, así que si aun así paga, cuenta.
      membershipCall(() => settleOrder(order.invoice, 'rejected', {}));
    } else {
      await syncPayPalOrder(order, 'vuelta del usuario').catch((err) => {
        void reportError('PayPal · cobrar al volver', err);
      });
    }
    return reply.redirect(`/?pago=${order.invoice}#/g/${order.guildId}/plan`, 303);
  });

  // Comprobación de la configuración de PayPal al arrancar; los problemas van al canal de alertas.
  {
    const pp = payPalEnv();
    if (pp && !pp.test && !pp.webhookId) {
      void reportError('PayPal', new Error('Pagos en producción sin PAYPAL_WEBHOOK_ID: no se verifican los avisos y los reembolsos se detectan solo en la revisión periódica.'));
    }
    if (pp) {
      checkPayPalCredentials(pp)
        .then((warning) => warning && void reportError('PayPal · configuración', new Error(warning)))
        .catch((err) => console.warn('[PayPal] No se pudo comprobar la cuenta al arrancar:', (err as Error).message));
    }
  }

  // Red de seguridad, como con Mercado Pago: cada 20 min se consultan las órdenes de PayPal abiertas
  // de los últimos 3 días, por si el usuario cerró la pestaña sin volver y el aviso no llegó.
  const reconcilePayPal = async () => {
    if (!payPalEnv()) return;
    const since = Date.now() - 3 * 24 * 60 * 60 * 1000;
    const open = listOrders({ limit: 500 }).filter(
      (o) => o.provider === 'paypal' && o.providerOrderId && (o.status === 'created' || o.status === 'pending') && o.createdAt >= since
    );
    for (const o of open) {
      try {
        await syncPayPalOrder(o, 'revisión periódica');
      } catch (err) {
        void reportError('PayPal · revisión de órdenes pendientes', err);
        return; // Si la API falla, se reintenta en la siguiente vuelta.
      }
    }
  };
  setTimeout(() => void reconcilePayPal(), 90_000).unref();
  setInterval(() => void reconcilePayPal(), 20 * 60_000).unref();

  // Avisos de PayPal. Necesitan el cuerpo tal cual llegó para verificar la firma, así que van en un
  // contexto propio con su propio parser de JSON. Como con Mercado Pago, del aviso solo se toma el id
  // y el Premium sale de consultar la API; con PAYPAL_WEBHOOK_ID, además, se rechazan los no verificados.
  await app.register(async (scope) => {
    scope.addContentTypeParser('application/json', { parseAs: 'string' }, (req, body, done) => {
      try {
        (req as FastifyRequest & { rawBody?: string }).rawBody = body as string;
        done(null, JSON.parse(body as string));
      } catch (err) {
        (err as Error & { statusCode?: number }).statusCode = 400;
        done(err as Error, undefined);
      }
    });
    // Avisos de Polar (Standard Webhooks). Sin POLAR_WEBHOOK_SECRET no se aceptan: la firma es la única
    // forma de saber que vienen de Polar. Aun así, del aviso solo se toma el id y se consulta la API.
    scope.post('/webhooks/polar', { config: { rateLimit: { max: 120, timeWindow: '1 minute' } } }, async (req, reply) => {
      const polar = polarEnv();
      if (!polar) return reply.status(404).send('pagos desactivados');
      if (!polar.webhookSecret) return reply.status(503).send('webhook sin configurar');
      const raw = (req as FastifyRequest & { rawBody?: string }).rawBody ?? '';
      if (!verifyPolarWebhook(polar.webhookSecret, req.headers, raw)) {
        console.warn(`[Polar] Aviso con firma inválida o caducada rechazado (${String(req.headers['webhook-id'] ?? '?')}).`);
        return reply.status(401).send('firma inválida');
      }
      const event = (req.body && typeof req.body === 'object' ? req.body : {}) as PolarWebhookEvent;
      const target = polarWebhookTarget(event);
      if (!target) return reply.status(202).send('ok'); // Eventos que no se usan.
      try {
        if (target.kind === 'order') {
          const o = await getPolarOrder(polar, target.id);
          if (o) applyPolarOrder(o, `webhook ${event.type}`);
          else console.warn(`[Polar] Aviso ${event.type}: la orden ${target.id} no existe o no es de esta organización.`);
        } else {
          const order = listOrders({ limit: 100000 }).find((o) => o.provider === 'polar' && o.providerOrderId === target.id);
          if (order) await syncPolarCheckout(order, `webhook ${event.type}`);
        }
      } catch (err) {
        void reportError('Polar · procesar el aviso', err);
        return reply.status(500).send('reintentar');
      }
      return reply.status(202).send('ok');
    });

    scope.post('/webhooks/paypal', { config: { rateLimit: { max: 120, timeWindow: '1 minute' } } }, async (req, reply) => {
      const pp = payPalEnv();
      if (!pp) return reply.status(404).send('pagos desactivados');
      const event = (req.body && typeof req.body === 'object' ? req.body : {}) as PayPalWebhookEvent;
      const target = webhookTarget(event);
      if (!target) return reply.send('ok'); // Eventos que no se usan.
      if (pp.webhookId) {
        const raw = (req as FastifyRequest & { rawBody?: string }).rawBody ?? '';
        const ok = await verifyWebhook(pp, req.headers, raw).catch((err) => {
          console.warn('[PayPal] No se pudo verificar el aviso:', (err as Error).message);
          return null;
        });
        if (ok === null) return reply.status(500).send('reintentar'); // API caída: PayPal reintenta.
        if (!ok) {
          void reportError('PayPal · webhook', new Error(`Aviso ${event.event_type ?? '?'} con firma inválida rechazado (${event.id ?? '?'}). Revisa PAYPAL_WEBHOOK_ID.`));
          return reply.status(401).send('firma inválida');
        }
      }
      try {
        if (target.kind === 'order') {
          const order = listOrders({ limit: 100000 }).find((o) => o.provider === 'paypal' && o.providerOrderId === target.id);
          if (order) await syncPayPalOrder(order, `webhook ${event.event_type}`);
          else console.warn(`[PayPal] Aviso ${event.event_type} de una orden desconocida (${target.id}).`);
        } else {
          const capture = await getPayPalCapture(pp, target.id);
          if (capture) applyPayPalCapture(capture, `webhook ${event.event_type}`);
          else console.warn(`[PayPal] Aviso ${event.event_type}: la captura ${target.id} no existe o no es de esta cuenta.`);
        }
      } catch (err) {
        void reportError('PayPal · procesar el aviso', err);
        return reply.status(500).send('reintentar');
      }
      return reply.send('ok');
    });
  });

  // ---------- Votos de los directorios de bots (top.gg, discordbotlist.com) ----------
  // Cada directorio manda la clave configurada en su web en la cabecera Authorization.
  for (const site of ['topgg', 'dbl'] as const) {
    app.post(`/webhooks/${site}`, { config: { rateLimit: { max: 120, timeWindow: '1 minute' } } }, async (req, reply) => {
      const secret = webhookSecret(site);
      if (!secret) return reply.status(404).send('votos desactivados');
      if (!isValidVoteAuth(req.headers.authorization, secret)) return reply.status(401).send('no autorizado');
      const vote = parseVote(site, req.body);
      if (!vote) return reply.status(400).send('voto no válido');
      if (!vote.test) recordVote(site, vote.userId);
      console.log(`🗳️ Voto ${vote.test ? 'de prueba ' : ''}en ${site} de ${vote.userId}`);
      return reply.send('ok');
    });
  }

  app.post('/webhooks/mercadopago', { config: { rateLimit: { max: 120, timeWindow: '1 minute' } } }, async (req, reply) => {
    const pay = mercadoPagoEnv();
    if (!pay) return reply.status(404).send('pagos desactivados');
    const q = req.query as Record<string, unknown>;
    const body = (req.body && typeof req.body === 'object' ? req.body : {}) as { type?: string; data?: { id?: unknown } };
    const type = String(q.type ?? q.topic ?? body.type ?? '');
    if (type !== 'payment') return reply.send('ok'); // merchant_order y demás no se usan.
    const dataId = String(q['data.id'] ?? body.data?.id ?? q.id ?? '');

    // Aviso de otra cuenta (p. ej. del vendedor de prueba): 200 para que no se reintente, sin alerta.
    const noticeUserId = (body as Record<string, unknown>).user_id;
    if (isForeignAccountNotice(noticeUserId)) {
      console.log(`[Mercado Pago] Aviso de otra cuenta ignorado (pago ${dataId || '?'}, user_id ${String(noticeUserId)}).`);
      return reply.send('ignorado');
    }

    // Los avisos IPN (?topic=&id=) no llevan la firma de Webhooks.
    const isIpn = q.topic !== undefined && q['data.id'] === undefined;
    const signature = req.headers['x-signature'];
    const strict = strictSignature(pay);
    if (strict && isIpn) return reply.send('ignorado'); // 200 para que no lo reintente; cuentan los Webhooks firmados.
    if (strict && typeof signature !== 'string') {
      void reportError('Mercado Pago · webhook', new Error(`Aviso sin firma rechazado (pago ${dataId || '?'}).`));
      return reply.status(401).send('firma requerida');
    }
    if (pay.webhookSecret && typeof signature === 'string' && !isIpn) {
      const requestId = typeof req.headers['x-request-id'] === 'string' ? req.headers['x-request-id'] : undefined;
      const secret = pay.webhookSecret;
      if (!isValidSignature(secret, signature, requestId, String(q['data.id'] ?? dataId))) {
        // Diagnóstico sin datos secretos: qué variante del manifiesto sí cuadraría.
        const variants: Record<string, boolean> = {
          'body.data.id': isValidSignature(secret, signature, requestId, String(body.data?.id ?? '')),
          'query.id': isValidSignature(secret, signature, requestId, String(q.id ?? '')),
          'sin request-id': isValidSignature(secret, signature, undefined, dataId),
          'sin data.id': isValidSignature(secret, signature, requestId, ''),
        };
        const match = Object.entries(variants).find(([, ok]) => ok)?.[0] ?? 'ninguna (¿clave de otra app o de Modo productivo?)';
        const b = body as Record<string, unknown>;
        const detail =
          `query=${JSON.stringify(q)} request-id=${requestId ? 'sí' : 'no'} ` +
          `ts=${/ts=([^,]+)/.exec(signature)?.[1] ?? '?'} action=${String(b.action ?? '?')} ` +
          `live_mode=${String(b.live_mode ?? '?')} user_id=${String(b.user_id ?? '?')} variante que cuadra: ${match}`;
        if (strict) {
          void reportError(
            'Mercado Pago · webhook',
            new Error(
              `Aviso con firma inválida rechazado (pago ${dataId || '?'}). Revisa que MP_WEBHOOK_SECRET sea la clave de la pestaña ` +
                `«Modo productivo»; mientras tanto puedes poner MP_WEBHOOK_STRICT=false. ${detail}.`
            )
          );
          return reply.status(401).send('firma inválida');
        }
        console.warn(`[Mercado Pago] Aviso con firma inválida (pago ${dataId || '?'}); se consulta igual a la API. ${detail}.`);
      }
    }
    try {
      await syncMercadoPagoPayment(dataId, 'webhook');
    } catch (err) {
      void reportError('Mercado Pago · procesar el aviso', err);
      return reply.status(500).send('reintentar');
    }
    return reply.send('ok');
  });

  // ---------- Administración, solo para el dueño del bot (BOT_OWNER_ID) ----------
  const ownerId = process.env.BOT_OWNER_ID;
  const isOwner = (s: PanelSession | undefined) => Boolean(ownerId && s?.userId === ownerId);
  const requireOwner = (req: FastifyRequest): PanelSession => {
    const session = requireSession(req);
    if (!isOwner(session)) throw new HttpError(403, 'Solo el dueño del bot');
    return session;
  };
  const adminGuildRow = (guildId: string) => {
    const config = ConfigManager.peekConfig(guildId);
    if (!config) return null;
    const guild = client.guilds.cache.get(guildId);
    const ends = premiumEndsAt(config);
    return {
      id: guildId,
      name: guild?.name ?? config.guildName,
      icon: guild?.iconURL({ extension: 'png', size: 64 }) ?? null,
      members: guild?.memberCount ?? null,
      botPresent: Boolean(guild),
      joinedAt: guild?.joinedTimestamp ?? config.createdAt,
      tier: getEffectiveTier(config),
      endsAt: ends === undefined ? null : ends, // null: no vence, o es gratis (se distingue con tier).
      lifetime: ends === null,
      timed: hasTimedPremium(config)
        ? { source: config.premiumSource ?? 'manual', until: config.premiumUntil ?? null }
        : null,
      subscription: config.subscription
        ? { active: hasActiveSubscription(config), endsAt: config.subscription.endsAt ?? null, userId: config.subscription.userId }
        : null,
    };
  };

  const serializeCode = (c: RedeemCode) => ({ ...c, status: codeStatus(c) });

  app.get('/api/admin/overview', async (req) => {
    requireOwner(req);
    const guilds = ConfigManager.listStoredGuildIds()
      .map(adminGuildRow)
      .filter((g): g is NonNullable<typeof g> => Boolean(g))
      .sort((a, b) => Number(b.tier === 'premium') - Number(a.tier === 'premium') || Number(b.botPresent) - Number(a.botPresent) || a.name.localeCompare(b.name));
    const present = guilds.filter((g) => g.botPresent);
    const premium = present.filter((g) => g.tier === 'premium');
    const soon = Date.now() + 7 * 24 * 60 * 60 * 1000;
    return {
      stats: {
        guilds: present.length,
        premium: premium.length,
        subscriptions: premium.filter((g) => g.subscription?.active).length,
        timed: premium.filter((g) => g.timed).length,
        expiringSoon: premium.filter((g) => g.endsAt && g.endsAt < soon).length,
      },
      skuConfigured: Boolean(premiumSkuId()),
      guilds,
      codes: listCodes().map(serializeCode),
      history: getHistory({ limit: 300 }),
      payments: {
        enabled: paymentMethods().length > 0,
        methods: paymentMethods(),
        orders: listOrders({ limit: 200 }).filter((o) => o.status !== 'created'),
        // Por moneda: pesos de Mercado Pago y dólares de PayPal no se suman.
        revenue30d: listOrders({ limit: 100000 })
          .filter((o) => o.status === 'paid' && !o.test && (o.paidAt ?? 0) > Date.now() - 30 * 24 * 60 * 60 * 1000)
          .reduce<Record<'COP' | 'USD', number>>((acc, o) => ({ ...acc, [o.currency]: Math.round((acc[o.currency] + o.amount) * 100) / 100 }), { COP: 0, USD: 0 }),
      },
    };
  });

  app.post('/api/admin/guilds/:guildId/plan', async (req) => {
    const session = requireOwner(req);
    const { guildId } = req.params as { guildId: string };
    if (!snowflake.safeParse(guildId).success || !ConfigManager.peekConfig(guildId)) throw new HttpError(404, 'Servidor no encontrado');
    const body = parse(adminPlanSchema, req.body);
    const config = ConfigManager.getConfig(guildId);
    membershipCall(() => {
      if (body.action === 'grant') grantPremium(config, body.days, session.userId, body.note);
      else if (body.action === 'extend') extendPremium(config, body.days, session.userId, body.note);
      else revokePremium(config, session.userId, body.note);
    });
    return { guild: adminGuildRow(guildId), history: getHistory({ limit: 300 }) };
  });

  app.post('/api/admin/codes', async (req) => {
    const session = requireOwner(req);
    const body = parse(createCodesSchema, req.body);
    const created = createCodes({ ...body, actorId: session.userId });
    return { created: created.map(serializeCode), codes: listCodes().map(serializeCode) };
  });

  app.patch('/api/admin/codes/:code', async (req) => {
    requireOwner(req);
    const { code } = req.params as { code: string };
    const { disabled } = parse(codeUpdateSchema, req.body);
    membershipCall(() => setCodeDisabled(code, disabled));
    return { codes: listCodes().map(serializeCode) };
  });

  app.delete('/api/admin/codes/:code', async (req) => {
    requireOwner(req);
    const { code } = req.params as { code: string };
    membershipCall(() => deleteCode(code));
    return { codes: listCodes().map(serializeCode) };
  });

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
    await app.register(fastifyStatic, { root: DIST, index: 'index.html' });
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
