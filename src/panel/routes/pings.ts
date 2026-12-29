/** Cierre de pings desde el panel. */
import { ConfigManager } from '../../utils/configManager';
import { closePingExternally } from '../../utils/pingSweeper';
import { closePingSchema } from '../validation';
import { PanelContext } from '../context';
import { HttpError, parse } from '../http';
import { serializeGuild } from '../serializeGuild';

export function registerPingRoutes({ app, requireGuild }: PanelContext) {
  // ---------- Pings activos ----------
  app.post('/api/guilds/:guildId/pings/:pingId/close', async (req) => {
    const { guild, config, session } = await requireGuild(req);
    const { pingId } = req.params as { pingId: string };
    const { status } = parse(closePingSchema, req.body);
    const ping = ConfigManager.getPing(guild.id, pingId);
    if (!ping || (ping.status !== 'OPEN' && ping.status !== 'IN_PROGRESS')) throw new HttpError(404, 'Ping no encontrado');
    const member = guild.members.cache.get(session.userId);
    await closePingExternally(guild, ping, status, {
      id: session.userId,
      name: member?.displayName ?? session.globalName ?? session.username,
    });
    return serializeGuild(guild, config);
  });
}
