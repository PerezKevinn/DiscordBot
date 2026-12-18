/**
 * Comandos /ticket (dentro de un ticket) y /stats (ficha de cualquier jugador).
 */
import { ChatInputCommandInteraction, MessageFlags, StringSelectMenuInteraction, TextChannel } from 'discord.js';
import { GuildConfig } from '../../types/ping';
import {
  ALBION_NAME_RE,
  ALBION_SERVERS,
  AlbionError,
  AlbionServer,
  exactMatch,
  getPlayerProfile,
  searchPlayers,
  SERVER_LABEL,
} from '../../utils/albion';
import { cleanUserText, takeCooldown } from '../../utils/security';
import { getTicket, ticketNumber } from '../../utils/tickets';
import { reportError } from '../../utils/alerts';
import { TicketError, ticketSettings, replyError, loadTicket, ticketChannel } from './common';
import { closeTicket } from './controls';
import { pickRow, buildProfileEmbed } from './profile';

// ---------- Comandos ----------

/** /ticket añadir|quitar|renombrar|cerrar, dentro del canal o hilo de un ticket. */
export async function handleTicketCommand(interaction: ChatInputCommandInteraction, config: GuildConfig) {
  try {
    const sub = interaction.options.getSubcommand();
    const ticket = getTicket(config.guildId, interaction.channelId);
    if (!ticket) throw new TicketError('Usa este comando dentro del canal de un ticket.');
    loadTicket(interaction, config, ticket.id, sub === 'cerrar' ? 'owner-or-staff' : 'staff');
    const channel = await ticketChannel(interaction.client, ticket);
    if (!channel) throw new TicketError('No encuentro el canal del ticket.');

    if (sub === 'cerrar') {
      await interaction.deferReply();
      await closeTicket(interaction, config, ticket, cleanUserText(interaction.options.getString('motivo') ?? '', 500));
      return;
    }
    if (sub === 'renombrar') {
      const name = interaction.options.getString('nombre', true).toLowerCase().replace(/[^a-z0-9ñ-]+/g, '-').slice(0, 90);
      await channel.setName(name || `ticket-${ticketNumber(ticket.number)}`);
      await interaction.reply({ content: `✏️ Ticket renombrado a **${name}**.`, flags: MessageFlags.Ephemeral });
      return;
    }
    const user = interaction.options.getUser('usuario', true);
    if (user.bot) throw new TicketError('No se puede añadir un bot.');
    if (sub === 'añadir') {
      if (channel.isThread()) await channel.members.add(user.id);
      else await (channel as TextChannel).permissionOverwrites.edit(user.id, { ViewChannel: true, SendMessages: true, ReadMessageHistory: true, AttachFiles: true, EmbedLinks: true });
      await interaction.reply({ content: `➕ <@${user.id}> añadido al ticket.`, allowedMentions: { users: [user.id] } });
      return;
    }
    if (sub === 'quitar') {
      if (user.id === ticket.userId) throw new TicketError('No puedes quitar al autor del ticket; ciérralo.');
      if (channel.isThread()) await channel.members.remove(user.id);
      else await (channel as TextChannel).permissionOverwrites.delete(user.id);
      await interaction.reply({ content: `➖ <@${user.id}> quitado del ticket.`, allowedMentions: { parse: [] } });
      return;
    }
  } catch (err) {
    if (err instanceof TicketError) return replyError(interaction, err.message);
    throw err;
  }
}

/** /stats personaje [servidor]: ficha de cualquier jugador, fuera de los tickets. */
export async function handleStatsCommand(interaction: ChatInputCommandInteraction, config: GuildConfig) {
  const name = interaction.options.getString('personaje', true).trim();
  const def = ticketSettings(config).albionServer;
  const server = (interaction.options.getString('servidor') as AlbionServer | null) ?? (def === 'ask' ? 'americas' : def);
  if (!ALBION_NAME_RE.test(name)) return replyError(interaction, 'Los nombres de Albion tienen de 3 a 16 letras o números, sin espacios.');
  const wait = takeCooldown(`stats:${interaction.user.id}`, 10_000);
  if (wait) return replyError(interaction, `Espera ${wait} s antes de otra consulta.`);

  await interaction.deferReply();
  try {
    const matches = await searchPlayers(server, name);
    const exact = exactMatch(matches, name);
    if (exact) {
      await interaction.editReply({ embeds: [buildProfileEmbed(config, await getPlayerProfile(server, exact.id))] });
    } else if (matches.length > 0) {
      await interaction.editReply({
        content: `🔎 No hay nadie llamado exactamente **${name}** en ${SERVER_LABEL[server]}. ¿Es alguno de estos?`,
        components: [pickRow(`tk_stats:${server}:${interaction.user.id}`, matches)],
      });
    } else {
      await interaction.editReply({ content: `🔎 No encontré a **${name}** en ${SERVER_LABEL[server]}.` });
    }
  } catch (err) {
    if (!(err instanceof AlbionError)) void reportError('/stats', err);
    await interaction.editReply({ content: `⚠️ ${err instanceof AlbionError ? err.message : 'No pude consultar la API de Albion.'}` });
  }
}

export async function onStatsPick(interaction: StringSelectMenuInteraction, config: GuildConfig, server: AlbionServer, userId: string) {
  if (interaction.user.id !== userId) throw new TicketError('Solo quien hizo la consulta puede elegir.');
  if (!ALBION_SERVERS.includes(server)) throw new TicketError('Servidor no válido.');
  await interaction.deferUpdate();
  try {
    const profile = await getPlayerProfile(server, interaction.values[0]);
    await interaction.editReply({ content: '', embeds: [buildProfileEmbed(config, profile)], components: [] });
  } catch (err) {
    await interaction.editReply({ content: `⚠️ ${err instanceof AlbionError ? err.message : 'No pude consultar la API de Albion.'}`, components: [] });
  }
}
