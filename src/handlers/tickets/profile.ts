/**
 * Fichas de Albion: la del personaje dentro del ticket (tk_pick, tk_refresh, tk_char*) y el
 * embed de la ficha que también usa /stats.
 */
import {
  ActionRowBuilder,
  ButtonBuilder,
  ButtonInteraction,
  ButtonStyle,
  EmbedBuilder,
  escapeMarkdown,
  LabelBuilder,
  ModalBuilder,
  ModalSubmitInteraction,
  StringSelectMenuBuilder,
  StringSelectMenuInteraction,
  TextInputBuilder,
  TextInputStyle,
} from 'discord.js';
import { GuildConfig } from '../../types/ping';
import {
  ALBION_NAME_RE,
  ALBION_SERVERS,
  AlbionError,
  AlbionServer,
  exactMatch,
  getPlayerProfile,
  PlayerMatch,
  PlayerProfile,
  searchPlayers,
  SERVER_LABEL,
  shortNumber,
} from '../../utils/albion';
import { botBrandName, fromTier, getLimits } from '../../utils/plans';
import { takeCooldown } from '../../utils/security';
import { saveTicket, Ticket } from '../../utils/tickets';
import { baseEmbed } from '../../utils/ui';
import { reportError } from '../../utils/alerts';
import { TicketError, ticketSettings, loadTicket, ticketChannel, ticketChannelName } from './common';

// ---------- Ficha de Albion en el ticket ----------

function statsButtons(ticket: Ticket) {
  return new ActionRowBuilder<ButtonBuilder>().addComponents(
    new ButtonBuilder().setCustomId(`tk_refresh:${ticket.id}`).setLabel('Actualizar').setEmoji('🔄').setStyle(ButtonStyle.Secondary),
    new ButtonBuilder().setCustomId(`tk_char:${ticket.id}`).setLabel('Cambiar personaje').setEmoji('✏️').setStyle(ButtonStyle.Secondary)
  );
}

export function statsErrorPayload(ticket: Ticket, err: unknown) {
  const text = err instanceof AlbionError ? err.message : 'No pude consultar la API de Albion.';
  if (!(err instanceof AlbionError)) void reportError('Ficha de Albion', err);
  return { content: `⚠️ ${text}`, embeds: [], components: [statsButtons(ticket)] };
}

/** Ficha del personaje del ticket, o un menú si hay varios con nombre parecido. */
export async function recruitStatsPayload(config: GuildConfig, ticket: Ticket, fresh = false) {
  const a = ticket.albion!;
  let playerId = a.playerId;
  if (!playerId) {
    const matches = await searchPlayers(a.server, a.name);
    const exact = exactMatch(matches, a.name);
    if (!exact) {
      if (matches.length === 0) {
        return { content: `🔎 No encontré a **${a.name}** en ${SERVER_LABEL[a.server]}. Revisa el nombre o el servidor.`, embeds: [], components: [statsButtons(ticket)] };
      }
      return { content: `🔎 No hay nadie llamado exactamente **${a.name}** en ${SERVER_LABEL[a.server]}. ¿Es alguno de estos?`, embeds: [], components: [pickRow(`tk_pick:${ticket.id}`, matches), statsButtons(ticket)] };
    }
    playerId = exact.id;
    a.playerId = playerId;
    saveTicket(config.guildId, ticket);
  }
  const profile = await getPlayerProfile(a.server, playerId, fresh);
  if (profile.name !== a.name) {
    a.name = profile.name;
    saveTicket(config.guildId, ticket);
  }
  return { content: '', embeds: [buildProfileEmbed(config, profile)], components: [statsButtons(ticket)] };
}

export function pickRow(customId: string, matches: PlayerMatch[]) {
  return new ActionRowBuilder<StringSelectMenuBuilder>().addComponents(
    new StringSelectMenuBuilder()
      .setCustomId(customId)
      .setPlaceholder('Elige el personaje')
      .addOptions(
        matches.slice(0, 25).map((m) => ({
          label: m.name,
          value: m.id,
          description: `${m.guildName || 'Sin gremio'} · ${shortNumber(m.killFame)} fama PvP`.slice(0, 100),
        }))
      )
  );
}

export async function onPick(interaction: StringSelectMenuInteraction, config: GuildConfig, ticketId: string) {
  const { ticket } = loadTicket(interaction, config, ticketId, 'owner-or-staff');
  if (!ticket.albion) throw new TicketError('Este ticket no tiene personaje.');
  await interaction.deferUpdate();
  ticket.albion.playerId = interaction.values[0];
  saveTicket(config.guildId, ticket);
  await interaction.editReply(await recruitStatsPayload(config, ticket).catch((err) => statsErrorPayload(ticket, err)));
}

export async function onRefresh(interaction: ButtonInteraction, config: GuildConfig, ticketId: string) {
  const { ticket } = loadTicket(interaction, config, ticketId, 'owner-or-staff');
  if (!ticket.albion) throw new TicketError('Este ticket no tiene personaje.');
  const wait = takeCooldown(`tkrefresh:${ticket.id}`, 2 * 60_000);
  if (wait) throw new TicketError(`La ficha se actualizó hace poco. Prueba en ${wait} s.`);
  await interaction.deferUpdate();
  await interaction.editReply(await recruitStatsPayload(config, ticket, true).catch((err) => statsErrorPayload(ticket, err)));
}

export async function showCharacterModal(interaction: ButtonInteraction, config: GuildConfig, ticketId: string) {
  const { ticket } = loadTicket(interaction, config, ticketId, 'owner-or-staff');
  const current = ticket.albion?.server ?? (ticketSettings(config).albionServer === 'ask' ? 'americas' : (ticketSettings(config).albionServer as AlbionServer));
  const modal = new ModalBuilder()
    .setCustomId(`tk_charform:${ticket.id}`)
    .setTitle('Personaje de Albion')
    .addLabelComponents(
      new LabelBuilder()
        .setLabel('Nombre del personaje')
        .setTextInputComponent(
          new TextInputBuilder().setCustomId('char').setStyle(TextInputStyle.Short).setMinLength(3).setMaxLength(16).setRequired(true).setValue(ticket.albion?.name ?? '')
        ),
      new LabelBuilder()
        .setLabel('Servidor')
        .setStringSelectMenuComponent(
          new StringSelectMenuBuilder()
            .setCustomId('server')
            .setRequired(true)
            .addOptions(ALBION_SERVERS.map((s) => ({ label: SERVER_LABEL[s], value: s, default: s === current })))
        )
    );
  await interaction.showModal(modal);
}

export async function onCharacterForm(interaction: ModalSubmitInteraction, config: GuildConfig, ticketId: string) {
  const { ticket } = loadTicket(interaction, config, ticketId, 'owner-or-staff');
  const name = interaction.fields.getTextInputValue('char').trim();
  const server = interaction.fields.getStringSelectValues('server')[0] as AlbionServer;
  if (!ALBION_NAME_RE.test(name)) throw new TicketError('El nombre del personaje tiene de 3 a 16 letras o números, sin espacios.');
  if (!ALBION_SERVERS.includes(server)) throw new TicketError('Servidor de Albion no válido.');
  const renamed = ticket.albion?.name.toLowerCase() !== name.toLowerCase();
  ticket.albion = { server, name };
  saveTicket(config.guildId, ticket);
  // El canal lleva el nombre del personaje: si cambia, se renombra (Discord permite 2 cambios cada 10 min).
  if (renamed && ticket.status === 'open') {
    const channel = await ticketChannel(interaction.client, ticket);
    void channel?.setName(ticketChannelName(ticket)).catch(() => null);
  }
  const payload = async () => recruitStatsPayload(config, ticket).catch((err) => statsErrorPayload(ticket, err));
  if (interaction.isFromMessage()) {
    await interaction.deferUpdate();
    await interaction.editReply(await payload());
  } else {
    await interaction.deferReply();
    await interaction.editReply(await payload());
  }
}

// ---------- Ficha ----------

const MONTH_FMT = new Intl.DateTimeFormat('es-ES', { month: 'short', year: 'numeric', timeZone: 'UTC' });

/** Embed con la ficha del jugador, con los colores y la marca del servidor. */
export function buildProfileEmbed(config: GuildConfig, p: PlayerProfile): EmbedBuilder {
  const limits = getLimits(config);
  const esc = (s: string) => escapeMarkdown(s);
  const guildLine = p.guild
    ? `🛡️ **${esc(p.guild.name)}**${p.guild.allianceTag ? ` · [${esc(p.guild.allianceTag)}]` : ''}${p.guild.allianceName ? ` ${esc(p.guild.allianceName)}` : ''}${p.guild.members ? ` · ${p.guild.members} miembros` : ''}`
    : '🛡️ Sin gremio';
  const ratio = p.pvp.ratio.toLocaleString('es-ES', { maximumFractionDigits: 2 });

  const zones = (pairs: Array<[string, number]>) =>
    pairs
      .filter(([, v]) => v > 0)
      .sort((a, b) => b[1] - a[1])
      .map(([k, v]) => `${k} **${shortNumber(v)}**`)
      .join('\n');

  const embed = baseEmbed(config, 'Ficha de Albion')
    .setTitle(`⚔️ ${p.name} · ${SERVER_LABEL[p.server]}`)
    .setDescription(guildLine)
    .addFields(
      { name: '⚔️ PvP', value: `Kills **${shortNumber(p.pvp.killFame)}**\nMuertes **${shortNumber(p.pvp.deathFame)}**\nRatio **${ratio}**`, inline: true },
      {
        name: `🐉 PvE · ${shortNumber(p.pve.total)}`,
        value:
          zones([
            ['Avalon', p.pve.avalon],
            ['Outlands', p.pve.outlands],
            ['Royal', p.pve.royal],
            ['Hellgate', p.pve.hellgate],
            ['Corrupted', p.pve.corrupted],
            ['Mists', p.pve.mists],
          ]) || '-# Sin fama PvE',
        inline: true,
      },
      {
        name: `⛏️ Recolección · ${shortNumber(p.gathering.total)}`,
        value:
          zones([
            ['Fibra', p.gathering.fiber],
            ['Piel', p.gathering.hide],
            ['Mineral', p.gathering.ore],
            ['Piedra', p.gathering.rock],
            ['Madera', p.gathering.wood],
          ]) || '-# Sin recolección',
        inline: true,
      }
    );

  const others = zones([
    ['Crafteo', p.crafting],
    ['Pesca', p.fishing],
    ['Granja', p.farming],
    ['Crystal League', p.crystalLeague],
  ]).replace(/\n/g, ' · ');
  if (others) embed.addFields({ name: '🔨 Otros', value: others });

  if (limits.albionGuildHistory) {
    const lines = p.pastGuilds.slice(0, 6).map((g) => {
      const from = MONTH_FMT.format(g.firstSeen);
      const to = MONTH_FMT.format(g.lastSeen);
      return `**${esc(g.name)}**${g.allianceName ? ` [${esc(g.allianceName)}]` : ''} · ${from === to ? from : `${from} – ${to}`}`;
    });
    embed.addFields({
      name: '📜 Gremios anteriores',
      value: lines.length ? `${lines.join('\n')}\n-# Según sus últimos kills y muertes y las consultas de ${botBrandName()}.` : '-# No aparece en otros gremios en sus kills y muertes recientes.',
    });
  } else {
    embed.addFields({ name: '📜 Gremios anteriores', value: `-# 💎 ${fromTier('albionGuildHistory').replace(/^d/, 'D')}, la ficha muestra en qué gremios estuvo antes.` });
  }

  embed.addFields({ name: '🔗 Perfiles', value: p.links.map((l) => `[${l.label}](${l.url})`).join(' · ') });
  embed.setFooter({ text: `Datos de la API pública de Albion · ${botBrandName()}` });
  if (p.updatedAt) embed.setTimestamp(p.updatedAt);
  return embed;
}
