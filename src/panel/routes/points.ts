/** Puntos de actividad y temporadas. */
import { seasonEndEmbed } from '../../handlers/pointsHandler';
import { FastifyRequest } from 'fastify';
import { Guild } from 'discord.js';
import { ConfigManager } from '../../utils/configManager';
import { getLimits } from '../../utils/plans';
import {
  addAdjustment,
  currentSeasonName,
  deleteAward,
  getActivityAward,
  participantsOf,
  pastSeason,
  pastSeasons,
  PointsError,
  pointsSettings,
  proposedEntries,
  ranking,
  recentAwards,
  seasonStart,
  setActivityAward,
  startSeason,
  updatePointsSettings,
} from '../../utils/points';
import { newSeasonSchema, pointsAdjustSchema, pointsAwardSchema, pointsSettingsSchema, seasonIdSchema } from '../validation';
import { GuildConfig } from '../../types/ping';
import { PanelContext } from '../context';
import { HttpError, parse } from '../http';

export function registerPointsRoutes({ app, requireGuild }: PanelContext) {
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
}
