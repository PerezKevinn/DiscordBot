/** Tickets: ajustes y publicación de sus paneles. */
import { ChannelType } from 'discord.js';
import { ConfigManager } from '../../utils/configManager';
import { getLimits } from '../../utils/plans';
import { ticketsSchema } from '../validation';
import { TicketSettings } from '../../types/ping';
import { publishTicketPanel, TicketError, ticketSettings } from '../../handlers/ticketHandler';
import { PanelContext } from '../context';
import { HttpError, parse } from '../http';
import { serializeGuild } from '../serializeGuild';

export function registerTicketRoutes({ app, client, requireGuild, requireRoleSetup, roleNames }: PanelContext) {
  // ---------- Tickets ----------

  app.put('/api/guilds/:guildId/tickets', async (req) => {
    const { guild, config, session } = await requireGuild(req);
    const body = parse(ticketsSchema, req.body);
    const limits = getLimits(config);
    // Si bajó el plan (o bajaron los límites), lo que ya tenía se conserva, pero no puede crecer y solo se usan los primeros.
    const current = ticketSettings(config);
    if (body.types.length > limits.maxTicketTypes && body.types.length > current.types.length) {
      throw new HttpError(403, `Tu plan permite ${limits.maxTicketTypes} tipos de ticket`);
    }
    if (body.panels.length > limits.maxTicketPanels && body.panels.length > current.panels.length) {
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

    // Roles que este cambio empezaría a dar o quitar (los que ya estaban en ese tipo no cuentan).
    const give: string[] = [];
    const take: string[] = [];
    for (const t of body.types) {
      if (!t.recruitment) continue;
      const old = current.types.find((o) => o.id === t.id && o.recruitment);
      give.push(...t.acceptRoleIds.filter((id) => !old?.acceptRoleIds.includes(id)));
      take.push(...t.removeRoleIds.filter((id) => !old?.removeRoleIds.includes(id)));
    }
    await requireRoleSetup(guild, session.userId, give, take);
    if (give.length || take.length) req.auditDetail = [give.length && `+ ${roleNames(guild, give)}`, take.length && `− ${roleNames(guild, take)}`].filter(Boolean).join(' · ');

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
}
