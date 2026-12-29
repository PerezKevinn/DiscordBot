/** Contenidos, compos y builds, y las compos compartidas. */
import { Guild } from 'discord.js';
import { cloneDefaultContentTypes } from '../../data/defaultTemplates';
import { isPingChannel, missingPingPermissions } from '../../utils/pingChannel';
import { ConfigManager } from '../../utils/configManager';
import { CONTENT_LOCKED, getLimits, isContentLocked } from '../../utils/plans';
import { getShared, importShared, shareContent, ShareError, toShareable, validateShared } from '../../utils/sharedCompos';
import { activateContentSchema, contentSchema, importCompoSchema, newContentId, toContentType } from '../validation';
import { GuildConfig } from '../../types/ping';
import { applyContentMention, checkMentionTarget } from '../contentMention';
import { PanelContext } from '../context';
import { HttpError, parse } from '../http';
import { serializeGuild } from '../serializeGuild';

export function registerContentRoutes({ app, requireSession, requireGuild }: PanelContext) {
  // ---------- Contenidos, compos y builds ----------
  // Canal de publicación de un contenido: tiene que existir, ser de texto o anuncios y el bot tiene
  // que poder publicar ahí. Si no cambia respecto a lo guardado no se revisa otra vez (el panel avisa
  // de los permisos que falten), para no bloquear cambios en la compo por un permiso quitado después.
  const checkContentChannel = (guild: Guild, channelId: string | null | undefined, previous?: string) => {
    if (!channelId || channelId === previous) return;
    const ch = guild.channels.cache.get(channelId);
    if (!ch || !isPingChannel(ch)) throw new HttpError(400, 'El canal de publicación no existe o no es de texto ni de anuncios');
    const missing = missingPingPermissions(ch, guild.members.me);
    if (missing.length) throw new HttpError(400, `Al bot le faltan permisos en #${ch.name}: ${missing.join(', ')}`);
  };

  const setContentPingRole = (guild: Guild, config: GuildConfig, contentId: string, target: string | null | undefined) => {
    if (target === undefined) return;
    applyContentMention(guild, config, contentId, target);
    ConfigManager.saveConfig(config);
  };

  app.post('/api/guilds/:guildId/contents', async (req) => {
    const { guild, config } = await requireGuild(req);
    if (config.contentTypes.length >= getLimits(config).maxContentTypes) {
      throw new HttpError(403, `Tu plan permite ${getLimits(config).maxContentTypes} contenidos`);
    }
    const input = parse(contentSchema, req.body);
    checkContentChannel(guild, input.channelId);
    checkMentionTarget(guild, input.pingRoleId);
    const id = newContentId(input.name, config.contentTypes);
    ConfigManager.upsertContentType(guild.id, toContentType(id, input));
    setContentPingRole(guild, ConfigManager.getConfig(guild.id), id, input.pingRoleId);
    return serializeGuild(guild, ConfigManager.getConfig(guild.id));
  });

  app.put('/api/guilds/:guildId/contents/:contentId', async (req) => {
    const { guild, config } = await requireGuild(req);
    const { contentId } = req.params as { contentId: string };
    const current = config.contentTypes.find((c) => c.id === contentId);
    if (!current) throw new HttpError(404, 'Contenido no encontrado');
    if (isContentLocked(config, contentId)) throw new HttpError(403, CONTENT_LOCKED);
    const input = parse(contentSchema, req.body);
    checkContentChannel(guild, input.channelId, current.channelId);
    checkMentionTarget(guild, input.pingRoleId);
    // Sin channelId en el cuerpo se conserva el canal que tenía; null lo quita.
    if (input.channelId === undefined) input.channelId = current.channelId ?? null;
    ConfigManager.upsertContentType(guild.id, toContentType(contentId, input));
    setContentPingRole(guild, ConfigManager.getConfig(guild.id), contentId, input.pingRoleId);
    return serializeGuild(guild, ConfigManager.getConfig(guild.id));
  });

  app.delete('/api/guilds/:guildId/contents/:contentId', async (req) => {
    const { guild, config } = await requireGuild(req);
    const { contentId } = req.params as { contentId: string };
    if (config.contentTypes.length <= 1) throw new HttpError(400, 'Debe quedar al menos un contenido');
    if (!ConfigManager.deleteContentType(guild.id, contentId)) throw new HttpError(404, 'Contenido no encontrado');
    return serializeGuild(guild, ConfigManager.getConfig(guild.id));
  });

  // Elegir qué contenidos quedan activos cuando hay más de los que permite el plan.
  app.post('/api/guilds/:guildId/contents/:contentId/activate', async (req) => {
    const { guild, config } = await requireGuild(req);
    const { contentId } = req.params as { contentId: string };
    const { replaceId } = parse(activateContentSchema, req.body);
    if (!config.contentTypes.some((c) => c.id === contentId) || !config.contentTypes.some((c) => c.id === replaceId)) throw new HttpError(404, 'Contenido no encontrado');
    if (!isContentLocked(config, contentId) || isContentLocked(config, replaceId)) throw new HttpError(400, 'Elige un contenido bloqueado y uno activo');
    ConfigManager.swapContentTypes(guild.id, contentId, replaceId);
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
}
