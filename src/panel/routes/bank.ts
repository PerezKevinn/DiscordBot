/** Banco del gremio: movimientos, retiros y CSV. */
import { ChannelType, Guild, PermissionFlagsBits } from 'discord.js';
import { ConfigManager } from '../../utils/configManager';
import { fromTier, getLimits, historyDaysFor } from '../../utils/plans';
import { bankMoveSchema, bankSettingsSchema, bankWithdrawalSchema } from '../validation';
import { GuildConfig } from '../../types/ping';
import { settleWithdrawal } from '../../handlers/bankHandler';
import {
  adjust as bankAdjust,
  bankCsv,
  BankError,
  bankHistory,
  bankRanking,
  bankSettings,
  bankTotals,
  deposit as bankDeposit,
  listWithdrawals,
  lootMove as bankLoot,
  treasuryMove,
  updateBankSettings,
} from '../../utils/bank';
import { PanelContext } from '../context';
import { HttpError, parse } from '../http';

export function registerBankRoutes({ app, client, requireGuild }: PanelContext) {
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
      historyDays: historyDaysFor(config, 'bankPro'),
      issues,
      totals: bankTotals(guild.id),
      accounts: bankRanking(guild.id).map((r) => ({ ...r, name: nameOf(r.userId, r.name), avatar: avatarOf(r.userId) })),
      withdrawals: listWithdrawals(guild.id, 'pending').map((w) => ({
        id: w.id,
        userId: w.userId,
        name: nameOf(w.userId, w.name),
        avatar: avatarOf(w.userId),
        amount: w.amount,
        currency: w.currency,
        createdAt: w.createdAt,
        messageUrl: w.message ? `https://discord.com/channels/${guild.id}/${w.message.channelId}/${w.message.messageId}` : null,
      })),
      history: bankHistory(guild.id, { sinceDays: historyDaysFor(config, 'bankPro'), limit: pro ? 500 : 200 }).map((t) => ({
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
      req.auditDetail = String(body.amount);
      bankCall(() => treasuryMove(config, body.amount, session.userId, note));
    } else {
      const member = await guild.members.fetch(body.userId!).catch(() => null);
      if (!member) throw new HttpError(400, 'Ese usuario no está en el servidor');
      if (member.user.bot) throw new HttpError(400, 'Los bots no tienen cuenta en el banco');
      req.auditDetail = `${member.displayName} · ${body.amount}`;
      if (body.kind === 'deposit') bankCall(() => bankDeposit(config, member.id, member.displayName, body.amount, session.userId, note));
      else if (body.kind === 'loot') bankCall(() => bankLoot(config, member.id, member.displayName, body.amount, session.userId, note));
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
    if (!getLimits(config).bankPro) throw new HttpError(403, `Exportar el historial está disponible ${fromTier('bankPro')}`);
    reply.header('Content-Type', 'text/csv; charset=utf-8').header('Content-Disposition', 'attachment; filename="banco.csv"');
    // BOM para que Excel lea bien las tildes.
    return '\uFEFF' + bankCsv(bankHistory(guild.id));
  });
}
