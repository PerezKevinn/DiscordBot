/** Killboard: ajustes y envío de prueba. */
import { ChannelType, Guild, PermissionFlagsBits } from 'discord.js';
import { ConfigManager } from '../../utils/configManager';
import { getLimits } from '../../utils/plans';
import { killfeedSchema } from '../validation';
import { GuildConfig, KillfeedSettings } from '../../types/ping';
import { getGuildEvents, getGuildInfo } from '../../utils/albion';
import { classifyEvent, killfeedSettings, MAX_LINKED_PLAYERS, postTestEvent } from '../../utils/killfeed';
import { purgeStats } from '../../utils/killStats';
import { albionSettings, listLinks } from '../../utils/albionLinks';
import { PanelContext } from '../context';
import { HttpError, albionCall, parse } from '../http';

export function registerKillfeedRoutes({ app, client, requireGuild }: PanelContext) {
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
}
