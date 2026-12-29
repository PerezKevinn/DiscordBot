/** Marca y logo del servidor (Premium). */
import { ConfigManager } from '../../utils/configManager';
import { deleteCustomLogo, readCustomLogo, saveCustomLogoBuffer } from '../../utils/logo';
import { fromTier, getLimits } from '../../utils/plans';
import { brandingSchema, logoSchema } from '../validation';
import { GuildConfig } from '../../types/ping';
import { PanelContext } from '../context';
import { HttpError, parse } from '../http';
import { serializeGuild } from '../serializeGuild';

export function registerBrandingRoutes({ app, requireGuild }: PanelContext) {
  // ---------- Marca y logo (Premium) ----------
  const requirePremium = (config: GuildConfig) => {
    if (!getLimits(config).customBranding) throw new HttpError(403, `Disponible ${fromTier('customBranding')}`);
  };

  app.patch('/api/guilds/:guildId/branding', async (req) => {
    const { guild, config } = await requireGuild(req);
    requirePremium(config);
    const body = parse(brandingSchema, req.body);
    if (body.guildName !== undefined && body.guildName) config.guildName = body.guildName.toUpperCase();
    if (body.guildTag !== undefined) config.guildTag = body.guildTag;
    if (body.motto !== undefined) config.motto = body.motto.toUpperCase();
    if (body.color) config.colors.embedHex = parseInt(body.color.slice(1), 16);
    ConfigManager.saveConfig(config);
    return serializeGuild(guild, config);
  });

  app.put('/api/guilds/:guildId/logo', { config: { rateLimit: { max: 10, timeWindow: '1 minute' } } }, async (req) => {
    const { guild, config } = await requireGuild(req);
    requirePremium(config);
    const { dataUrl } = parse(logoSchema, req.body);
    const buf = Buffer.from(dataUrl.slice(dataUrl.indexOf(',') + 1), 'base64');
    try {
      await saveCustomLogoBuffer(guild.id, buf);
    } catch (err) {
      throw new HttpError(400, `No pude usar esa imagen: ${(err as Error).message}`);
    }
    config.customLogo = true;
    ConfigManager.saveConfig(config);
    return serializeGuild(guild, config);
  });

  // Logo propio, para la vista previa de la pestaña Marca.
  app.get('/api/guilds/:guildId/logo', async (req, reply) => {
    const { guild } = await requireGuild(req);
    const png = readCustomLogo(guild.id);
    if (!png) throw new HttpError(404, 'Este servidor no tiene logo propio');
    reply.header('Cache-Control', 'private, max-age=60').type('image/png');
    return png;
  });

  app.delete('/api/guilds/:guildId/logo', async (req) => {
    const { guild, config } = await requireGuild(req);
    deleteCustomLogo(guild.id);
    config.customLogo = false;
    ConfigManager.saveConfig(config);
    return serializeGuild(guild, config);
  });
}
