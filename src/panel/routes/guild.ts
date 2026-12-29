/** Datos y ajustes generales de un servidor. */
import { ChannelType } from 'discord.js';
import { missingPingPermissions } from '../../utils/pingChannel';
import { ConfigManager } from '../../utils/configManager';
import { getLimits } from '../../utils/plans';
import { settingsSchema } from '../validation';
import { AlertMention, AlertSettings, GuildConfig } from '../../types/ping';
import {
  alertChannelProblem,
  alertChannelProblemText,
  alertSettings,
  AlertSettingsError,
  mentionNeedsEveryone,
  updateAlertSettings,
} from '../../utils/guildAlerts';
import { isButtonEmoji } from '../../utils/emoji';
import { applyContentMention } from '../contentMention';
import { PanelContext } from '../context';
import { HttpError, parse } from '../http';
import { serializeGuild } from '../serializeGuild';

export function registerGuildRoutes({ app, requireGuild, roleNames }: PanelContext) {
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
    if (body.pingTargetChannelId && body.pingTargetChannelId !== config.pingTargetChannelId) {
      const ch = guild.channels.cache.get(body.pingTargetChannelId)!;
      const missing = missingPingPermissions(ch, guild.members.me);
      if (missing.length) throw new HttpError(400, `Al bot le faltan permisos en #${ch.name}: ${missing.join(', ')}`);
    }
    if (!catOk(body.voiceCategoryId)) throw new HttpError(400, 'Categoría no válida');
    if (body.callerRoleId !== undefined && (body.callerRoleId ?? undefined) !== config.callerRoleId) {
      req.auditDetail = `Caller: ${body.callerRoleId ? roleNames(guild, [body.callerRoleId]) : '-'}`;
    }

    if (body.callerRoleId !== undefined) config.callerRoleId = body.callerRoleId ?? undefined;
    if (body.defaultPingRoleId !== undefined) config.defaultPingRoleId = body.defaultPingRoleId ?? undefined;
    if (body.pingTargetChannelId !== undefined) config.pingTargetChannelId = body.pingTargetChannelId ?? undefined;
    if (body.voiceCategoryId !== undefined) config.voiceCategoryId = body.voiceCategoryId ?? undefined;
    if (body.pingRoles) {
      const contentIds = new Set(config.contentTypes.map((c) => c.id));
      for (const [contentId, target] of Object.entries(body.pingRoles)) {
        if (!contentIds.has(contentId)) continue;
        applyContentMention(guild, config, contentId, target);
      }
    }
    if (body.alerts) {
      const prev = alertSettings(config);
      // Se aplica sobre una copia para validar los canales nuevos antes de guardar nada.
      const draft: GuildConfig = { ...config, alerts: { ...prev } };
      let next: AlertSettings;
      try {
        next = updateAlertSettings(draft, body.alerts);
      } catch (err) {
        if (err instanceof AlertSettingsError) throw new HttpError(err.status, err.message);
        throw err;
      }
      // Solo se exige que el canal funcione al elegirlo: si luego cambian los permisos, el panel
      // lo avisa (channelIssues) sin impedir guardar otros ajustes.
      const me = guild.members.me;
      const needs = (mention: AlertMention, roleId?: string) => mentionNeedsEveryone(mention, roleId ? guild.roles.cache.get(roleId)?.mentionable : undefined);
      const typeChannels = getLimits(config).alertTypeChannels;
      const checkChannel = (channelId: string, needsEveryone: boolean, label?: string) => {
        const channel = guild.channels.cache.get(channelId);
        const problem = alertChannelProblem(channel as unknown as Parameters<typeof alertChannelProblem>[0], me, needsEveryone);
        if (problem) throw new HttpError(400, alertChannelProblemText(problem, channel?.name, label));
      };
      const before = new Map(prev.presets.map((p) => [p.id, p.channelId]));
      for (const p of next.presets) {
        if (p.channelId && typeChannels && p.channelId !== before.get(p.id)) checkChannel(p.channelId, needs(p.mention, p.roleId), p.label);
      }
      if (next.channelId && next.channelId !== prev.channelId) {
        const viaGeneral = next.presets.filter((p) => !(p.channelId && typeChannels));
        checkChannel(next.channelId, (next.allowCustom && needs(next.mention, next.roleId)) || viaGeneral.some((p) => needs(p.mention, p.roleId)));
      }
      config.alerts = next;
    }
    ConfigManager.saveConfig(config);
    return serializeGuild(guild, config);
  });
}
