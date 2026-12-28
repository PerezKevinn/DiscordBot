/**
 * Panel de tickets: un botón por tipo, y su publicación desde el panel web.
 */
import { ActionRowBuilder, ButtonBuilder, ChannelType, Client, Message, PermissionFlagsBits } from 'discord.js';
import { GuildConfig, TicketPanel, TicketType } from '../../types/ping';
import { ConfigManager } from '../../utils/configManager';
import { baseEmbed } from '../../utils/ui';
import { TicketError, BUTTON_STYLE, ticketSettings, usableTicketPanels, usableTicketTypes } from './common';

// ---------- Panel ----------

/** Mensaje del panel: un botón por tipo de ticket, de 5 en 5. */
export function buildTicketPanelMessage(config: GuildConfig, panel: TicketPanel) {
  const usable = usableTicketTypes(config);
  const types = panel.typeIds.map((id) => usable.find((t) => t.id === id)).filter((t): t is TicketType => Boolean(t));
  const lines = types.map((t) => `${t.emoji} **${t.name}**${t.description ? `\n-# ${t.description}` : ''}`);
  const embed = baseEmbed(config, 'Tickets')
    .setTitle(panel.title || 'Tickets')
    .setDescription([panel.description, lines.join('\n')].filter(Boolean).join('\n\n').slice(0, 4000) || 'Pulsa un botón para abrir un ticket.');
  const rows: ActionRowBuilder<ButtonBuilder>[] = [];
  for (let i = 0; i < types.length && rows.length < 5; i += 5) {
    rows.push(
      new ActionRowBuilder<ButtonBuilder>().addComponents(
        types.slice(i, i + 5).map((t) =>
          new ButtonBuilder()
            .setCustomId(`tk_open:${t.id}`)
            .setLabel(t.name.slice(0, 80))
            .setStyle(BUTTON_STYLE[t.buttonStyle])
            .setEmoji(t.emoji)
        )
      )
    );
  }
  return { embeds: [embed], components: rows };
}

/**
 * Publica el panel o edita el mensaje que ya se publicó. Devuelve el enlace al mensaje.
 * @throws TicketError con un mensaje apto para el panel web.
 */
export async function publishTicketPanel(client: Client, config: GuildConfig, panelId: string): Promise<string> {
  const settings = ticketSettings(config);
  const panel = settings.panels.find((p) => p.id === panelId);
  if (!panel) throw new TicketError('Ese panel no existe. Guarda los cambios antes de publicar.');
  if (!usableTicketPanels(config).some((p) => p.id === panelId)) throw new TicketError('Este panel está bloqueado por el límite de tu plan.');
  if (!panel.typeIds.some((id) => settings.types.some((t) => t.id === id))) throw new TicketError('El panel no tiene ningún tipo de ticket.');
  if (!panel.typeIds.some((id) => usableTicketTypes(config).some((t) => t.id === id))) throw new TicketError('Todos los tipos de ticket de este panel están bloqueados por el límite de tu plan.');
  const channel = await client.channels.fetch(panel.channelId).catch(() => null);
  if (!channel || channel.type !== ChannelType.GuildText || channel.guildId !== config.guildId) throw new TicketError('El canal del panel no existe.');
  const me = channel.guild.members.me;
  if (!me || !channel.permissionsFor(me).has([PermissionFlagsBits.ViewChannel, PermissionFlagsBits.SendMessages, PermissionFlagsBits.EmbedLinks])) {
    throw new TicketError(`No puedo escribir en #${channel.name}.`);
  }
  const payload = buildTicketPanelMessage(config, panel);
  let message: Message | null = null;
  if (panel.messageId) {
    const old = await channel.messages.fetch(panel.messageId).catch(() => null);
    if (old) message = await old.edit(payload);
  }
  if (!message) message = await channel.send(payload);
  panel.messageId = message.id;
  ConfigManager.saveConfig(config);
  return message.url;
}
