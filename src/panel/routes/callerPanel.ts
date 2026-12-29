/** Panel fijo de Callers (/panel-ping). */
import { ConfigManager } from '../../utils/configManager';
import { callerPanelPublishSchema, callerPanelSchema } from '../validation';
import { isButtonEmoji } from '../../utils/emoji';
import { CallerPanelError, callerPanelSettings, updateCallerPanel } from '../../utils/callerPanel';
import { PanelPublishError, publishCallerPanel, refreshCallerPanels, removeCallerPanel } from '../../handlers/callerPanelPublisher';
import { PanelContext } from '../context';
import { HttpError, parse } from '../http';
import { serializeGuild } from '../serializeGuild';

export function registerCallerPanelRoutes({ app, client, requireGuild }: PanelContext) {
  // ---------- Panel de Callers (/panel-ping) ----------

  // Los paneles publicados muestran contenidos, roles de aviso, alertas y la marca: tras cambiar
  // algo de eso se vuelven a dibujar. Se agrupan los cambios seguidos de un servidor (3 s).
  const AFFECTS_PANEL = /^\/api\/guilds\/(\d{15,25})\/(settings|branding|logo|contents(\/[^/]+(\/activate)?)?)$/;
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
}
