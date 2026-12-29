/** Regear: ajustes, estados y CSV. */
import { ChannelType, Guild, PermissionFlagsBits } from 'discord.js';
import { ConfigManager } from '../../utils/configManager';
import { fromTier, getLimits, historyDaysFor } from '../../utils/plans';
import { regearSettingsSchema, regearStatusSchema } from '../validation';
import { GuildConfig } from '../../types/ping';
import { eventItemName } from '../../utils/killfeedCard';
import { listRegears, RegearError, regearsCsv, regearSettings } from '../../utils/regear';
import { canPayInSilver, changeRegearStatus, deliverRegearInSilver } from '../../handlers/regearHandler';
import { BankError } from '../../utils/bank';
import { albionSettings } from '../../utils/albionLinks';
import { PanelContext } from '../context';
import { HttpError, parse } from '../http';

export function registerRegearRoutes({ app, client, requireGuild }: PanelContext) {
  // ---------- Regear ----------

  const serializeRegear = (guild: Guild, config: GuildConfig) => {
    const s = regearSettings(config);
    const pro = getLimits(config).regearPro;
    const historyDays = historyDaysFor(config, 'regearPro');
    const since = historyDays == null ? 0 : Date.now() - historyDays * 24 * 60 * 60 * 1000;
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
      historyDays,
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
    if (!getLimits(config).regearPro) throw new HttpError(403, `Exportar el historial está disponible ${fromTier('regearPro')}`);
    reply.header('Content-Type', 'text/csv; charset=utf-8').header('Content-Disposition', 'attachment; filename="regears.csv"');
    // BOM para que Excel lea bien las tildes.
    return '﻿' + regearsCsv(listRegears(guild.id));
  });
}
