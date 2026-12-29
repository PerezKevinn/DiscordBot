/** Administración del bot, solo para su dueño (BOT_OWNER_ID). */
import { FastifyRequest } from 'fastify';
import { ConfigManager } from '../../utils/configManager';
import {
  getEffectiveTier,
  hasActiveSubscription,
  hasTimedPremium,
  PAID_TIERS,
  premiumEndsAt,
  premiumSkuId,
  tierRank,
  timedTier,
} from '../../utils/plans';
import {
  codeStatus,
  createCodes,
  deleteCode,
  extendPremium,
  getHistory,
  grantPremium,
  listCodes,
  listOrders,
  RedeemCode,
  revokePremium,
  setCodeDisabled,
} from '../../utils/memberships';
import { recordAudit } from '../../utils/audit';
import { PanelSession } from '../sessions';
import { adminPlanSchema, codeUpdateSchema, createCodesSchema, snowflake } from '../validation';
import { PanelContext } from '../context';
import { HttpError, membershipCall, parse } from '../http';
import { paymentMethods } from '../paymentMethods';

export function registerAdminRoutes({ app, client, requireSession }: PanelContext) {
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
      timedTier: hasTimedPremium(config) ? timedTier(config) : null,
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
      .sort((a, b) => tierRank(b.tier) - tierRank(a.tier) || Number(b.botPresent) - Number(a.botPresent) || a.name.localeCompare(b.name));
    const present = guilds.filter((g) => g.botPresent);
    const premium = present.filter((g) => g.tier !== 'free');
    const soon = Date.now() + 7 * 24 * 60 * 60 * 1000;
    return {
      stats: {
        guilds: present.length,
        premium: premium.length,
        byTier: Object.fromEntries(PAID_TIERS.map((t) => [t, premium.filter((g) => g.tier === t).length])),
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
        // Por moneda: pesos de Mercado Pago y dólares de Polar no se suman.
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
      if (body.action === 'grant') grantPremium(config, body.days, session.userId, body.note, body.tier);
      else if (body.action === 'extend') extendPremium(config, body.days, session.userId, body.note);
      else revokePremium(config, session.userId, body.note);
    });
    recordAudit(guildId, { userId: session.userId, userName: 'MassUp', action: 'POST /plan', detail: getEffectiveTier(config) });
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
}
