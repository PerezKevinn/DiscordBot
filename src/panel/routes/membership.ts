/** Canje de códigos y prueba gratis. */
import { MembershipError, redeemCode, startTrial, trialBlocker } from '../../utils/memberships';
import { isSupportMember } from '../../utils/community';
import { redeemSchema } from '../validation';
import { PanelContext } from '../context';
import { HttpError, parse } from '../http';
import { serializeGuild } from '../serializeGuild';

export function registerMembershipRoutes({ app, client, requireGuild }: PanelContext) {
  // ---------- Plan y membresía del servidor ----------
  app.post('/api/guilds/:guildId/redeem', { config: { rateLimit: { max: 10, timeWindow: '1 minute' } } }, async (req) => {
    const { guild, config, session } = await requireGuild(req);
    const { code } = parse(redeemSchema, req.body);
    try {
      redeemCode(code, config, session.userId);
    } catch (err) {
      if (err instanceof MembershipError) throw new HttpError(400, err.message);
      throw err;
    }
    return serializeGuild(guild, config);
  });

  // Prueba de Premium por unirse al servidor de soporte.
  app.post('/api/guilds/:guildId/trial', { config: { rateLimit: { max: 5, timeWindow: '1 minute' } } }, async (req) => {
    const { guild, config, session } = await requireGuild(req);
    const blocker = trialBlocker(config, session.userId);
    if (blocker) throw new HttpError(400, blocker);
    const member = await isSupportMember(client, session.userId);
    if (member === null) throw new HttpError(503, 'La prueba no está disponible ahora mismo. Inténtalo más tarde.');
    if (!member) throw new HttpError(400, 'Únete primero al servidor de soporte y vuelve a pulsar el botón.');
    try {
      startTrial(config, session.userId);
    } catch (err) {
      if (err instanceof MembershipError) throw new HttpError(400, err.message);
      throw err;
    }
    return serializeGuild(guild, config);
  });
}
