/**
 * Publica y actualiza el panel fijo de Callers desde el panel web. Los mensajes publicados (con
 * /panel-ping o desde la web) se editan al cambiar su aspecto, los contenidos o los avisos.
 */
import { ChannelType, Client, DiscordAPIError, PermissionFlagsBits, RESTJSONErrorCodes } from 'discord.js';
import type { GuildConfig } from '../types/ping';
import { ConfigManager } from '../utils/configManager';
import { buildFixedCallerPanel } from '../utils/panelBuilder';
import { callerPanelSettings, trackCallerPanel, untrackCallerPanel } from '../utils/callerPanel';

export class PanelPublishError extends Error {}

/** Publica un panel nuevo en el canal y lo recuerda. Devuelve el enlace al mensaje. */
export async function publishCallerPanel(client: Client, config: GuildConfig, channelId: string): Promise<string> {
  const channel = await client.channels.fetch(channelId).catch(() => null);
  if (!channel || (channel.type !== ChannelType.GuildText && channel.type !== ChannelType.GuildAnnouncement) || channel.guildId !== config.guildId) {
    throw new PanelPublishError('Ese canal no existe o no es de texto.');
  }
  const me = channel.guild.members.me;
  if (!me || !channel.permissionsFor(me).has([PermissionFlagsBits.ViewChannel, PermissionFlagsBits.SendMessages, PermissionFlagsBits.EmbedLinks])) {
    throw new PanelPublishError(`No puedo escribir en #${channel.name}: me faltan Ver canal, Enviar mensajes o Insertar enlaces.`);
  }
  const message = await channel.send(buildFixedCallerPanel(config));
  trackCallerPanel(config, channel.id, message.id);
  ConfigManager.saveConfig(config);
  return message.url;
}

const gone = (err: unknown) =>
  err instanceof DiscordAPIError &&
  [RESTJSONErrorCodes.UnknownMessage, RESTJSONErrorCodes.UnknownChannel, RESTJSONErrorCodes.MissingAccess].includes(err.code as number);

/**
 * Vuelve a dibujar todos los paneles publicados. Los que ya no existen (borrados a mano o sin
 * acceso) se olvidan. Devuelve cuántos se actualizaron.
 */
export async function refreshCallerPanels(client: Client, config: GuildConfig): Promise<number> {
  const posted = callerPanelSettings(config).posted ?? [];
  if (!posted.length) return 0;
  const payload = buildFixedCallerPanel(config);
  let updated = 0;
  let forgot = false;
  for (const p of posted) {
    try {
      const channel = await client.channels.fetch(p.channelId);
      if (!channel?.isTextBased()) throw Object.assign(new Error('canal'), { forget: true });
      const message = await channel.messages.fetch(p.messageId);
      await message.edit(payload);
      updated++;
    } catch (err) {
      if (gone(err) || (err as { forget?: boolean }).forget) {
        untrackCallerPanel(config, p.messageId);
        forgot = true;
      } else {
        console.warn(`[${config.guildId}] No se pudo actualizar el panel de Callers ${p.messageId}:`, (err as Error).message);
      }
    }
  }
  if (forgot) ConfigManager.saveConfig(config);
  return updated;
}

/** Quita un panel publicado: borra el mensaje (si se puede) y deja de recordarlo. */
export async function removeCallerPanel(client: Client, config: GuildConfig, messageId: string): Promise<boolean> {
  const p = (callerPanelSettings(config).posted ?? []).find((x) => x.messageId === messageId);
  if (!p) return false;
  const channel = await client.channels.fetch(p.channelId).catch(() => null);
  if (channel?.isTextBased()) await channel.messages.delete(p.messageId).catch(() => null);
  untrackCallerPanel(config, messageId);
  ConfigManager.saveConfig(config);
  return true;
}
