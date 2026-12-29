/** Vínculo de Albion: ajustes, aprobaciones y revisión de roles. */
import { ChannelType, Guild } from 'discord.js';
import { ConfigManager } from '../../utils/configManager';
import { getLimits } from '../../utils/plans';
import { albionGuildSearchSchema, albionSettingsSchema, albionSyncSchema, snowflake } from '../validation';
import { AlbionRoleRule, AlbionSettings, GuildConfig } from '../../types/ping';
import { getAllianceInfo, getGuildInfo, searchGuilds } from '../../utils/albion';
import { albionSettings, listLinks, syncState } from '../../utils/albionLinks';
import { albionRoleIssues, MANUAL_SYNC_COOLDOWN_MS, syncNow, unlinkMember } from '../../utils/albionSync';
import { approveLink, rejectLink } from '../../handlers/albionHandler';
import { PanelContext } from '../context';
import { HttpError, albionCall, parse } from '../http';

export function registerAlbionRoutes({ app, client, requireGuild, requireRoleSetup, roleNames }: PanelContext) {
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

  app.get('/api/guilds/:guildId/albion', async (req) => {
    const { guild, config } = await requireGuild(req);
    return serializeAlbion(guild, config);
  });

  app.put('/api/guilds/:guildId/albion/settings', { config: { rateLimit: { max: 20, timeWindow: '1 minute' } } }, async (req) => {
    const { guild, config, session } = await requireGuild(req);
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
    // Roles que este cambio daría a gente nueva: reglas o rol de vinculado nuevos, y todos si se quita la aprobación.
    const current = albionSettings(config);
    const loosened = current.requireApproval && !body.requireApproval;
    const give = body.rules
      .filter((r) => loosened || !current.rules.some((o) => o.kind === r.kind && o.albionId === r.albionId && o.roleId === r.roleId))
      .map((r) => r.roleId);
    if (body.linkedRoleId && (loosened || body.linkedRoleId !== current.linkedRoleId)) give.push(body.linkedRoleId);
    await requireRoleSetup(guild, session.userId, give);
    if (give.length) req.auditDetail = `+ ${roleNames(guild, give)}`;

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
}
