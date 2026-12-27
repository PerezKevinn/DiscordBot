/**
 * /rival gremio [servidor]: informe de inteligencia de un gremio de Albion (ver utils/rivalIntel.ts).
 * Si el nombre no coincide exacto, ofrece un menú con los gremios parecidos (prefijo rv_).
 */
import { ActionRowBuilder, ChatInputCommandInteraction, EmbedBuilder, escapeMarkdown, StringSelectMenuBuilder, StringSelectMenuInteraction } from 'discord.js';
import { GuildConfig } from '../types/ping';
import { ALBION_SERVERS, AlbionError, AlbionServer, getGuildInfo, GuildInfo, GuildMatch, searchGuilds, SERVER_LABEL, shortNumber } from '../utils/albion';
import { albionSettings } from '../utils/albionLinks';
import { reportError } from '../utils/alerts';
import { killfeedSettings } from '../utils/killfeed';
import { kdRatio, statsBetween } from '../utils/killStats';
import { analyzeRival, fetchRivalEvents, headToHead, HeadToHead, RivalReport } from '../utils/rivalIntel';
import { takeCooldown } from '../utils/security';
import { baseEmbed, fitEmbed, UI_COLORS } from '../utils/ui';
import { replyError } from './tickets/common';

export const RIVAL_PREFIX = 'rv_';
const PICK = `${RIVAL_PREFIX}pick`;
/** Días del histórico del killboard que se miran para el cara a cara (lo que guarda killstats). */
const H2H_DAYS = 35;

const esc = (s: string) => escapeMarkdown(s);
const BARS = ' ▁▂▃▄▅▆▇█';

/** Las 24 horas en una línea de barras, de 00 a 23 UTC. */
export function hoursChart(hours: number[]): string {
  const max = Math.max(...hours);
  if (!max) return '';
  const bars = hours.map((n) => (n ? BARS[Math.max(1, Math.round((n / max) * 8))] : '·')).join('');
  return `\`\`\`\n${bars}\n00    06    12    18   23\n\`\`\``;
}

function rankLines(list: Array<[string, number]>, unit: (n: number) => string): string {
  return list.map(([name, n], i) => `${i + 1}. **${esc(name)}** · ${unit(n)}`).join('\n');
}

const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;
const pct = (n: number, total: number) => (total ? Math.round((n / total) * 100) : 0);

/** Lectura corta del estilo del gremio según el tamaño de sus grupos. */
export function styleLabel(r: RivalReport): string {
  const { small, group, mass } = r.styles;
  const total = small + group + mass;
  if (!total) return '—';
  const top = Math.max(small, group, mass);
  const kind = top === mass ? '🏰 Sobre todo masa (ZvZ)' : top === group ? '👥 Sobre todo grupos medianos' : '🗡️ Sobre todo gankeo y grupos pequeños';
  return `${kind}\n1-5: **${pct(small, total)} %** · 6-20: **${pct(group, total)} %** · 21+: **${pct(mass, total)} %**`;
}

/** Embed del informe. h2h solo si el servidor tiene el killboard activo. */
export function buildRivalEmbed(config: GuildConfig, server: AlbionServer, info: GuildInfo, r: RivalReport, h2h: HeadToHead | null): EmbedBuilder {
  const tag = info.allianceTag ? `[${info.allianceTag}] ` : '';
  const embed = baseEmbed(config, 'Inteligencia').setTitle(`🛡️ ${esc(tag + info.name)}`.slice(0, 256));
  const head = [`👥 **${info.memberCount}** miembros · ${SERVER_LABEL[server]}`];
  if (info.allianceName) head.push(`🤝 Alianza: **${esc(info.allianceName)}**`);

  if (!r.events) {
    head.push('', 'No tiene kills recientes en el killboard: o está inactivo, o no hace PvP.');
    embed.setDescription(head.join('\n'));
  } else {
    const range = r.from && r.to ? ` entre <t:${Math.floor(r.from / 1000)}:d> y <t:${Math.floor(r.to / 1000)}:d>` : '';
    head.push(`🔎 Basado en sus **${plural(r.events, 'kill', 'kills')}** más recientes${range}.`);
    head.push(`⚔️ IP media **${r.avgIp || '—'}** · grupo típico **${r.medianGroup}** · fama **${shortNumber(r.fame)}**`);
    embed.setDescription(head.join('\n'));
    if (r.peakHour !== undefined) {
      const end = (r.peakHour + 3) % 24;
      embed.addFields({
        name: '🕒 Cuándo salen (hora del juego, UTC)',
        value: `Más activos de **${String(r.peakHour).padStart(2, '0')}:00 a ${String(end).padStart(2, '0')}:00** UTC\n${hoursChart(r.hours)}`,
      });
    }
    embed.addFields({ name: '🎯 Estilo', value: styleLabel(r) });
    if (r.weapons.length) embed.addFields({ name: '🗡️ Armas más usadas', value: rankLines(r.weapons, (n) => `${n}×`), inline: true });
    if (r.players.length) embed.addFields({ name: '☠️ Más peligrosos', value: rankLines(r.players, (n) => plural(n, 'kill', 'kills')), inline: true });
    if (r.victims.length) embed.addFields({ name: '🩸 A quién cazan', value: rankLines(r.victims, (n) => plural(n, 'kill', 'kills')), inline: true });
  }

  if (h2h) {
    if (!h2h.kills && !h2h.deaths) {
      embed.addFields({ name: `⚖️ Contra nosotros (${H2H_DAYS} días)`, value: 'Sin cruces en el killboard del servidor.' });
    } else {
      const lines = [`⚔️ Les matamos **${h2h.kills}** · nos mataron **${h2h.deaths}** · K/D **${kdRatio(h2h.kills, h2h.deaths)}**`];
      if (h2h.valueWon || h2h.valueLost) lines.push(`💰 Plata ≈ **${shortNumber(h2h.valueWon)}** ganada · **${shortNumber(h2h.valueLost)}** perdida`);
      if (h2h.threats.length) lines.push(`🚨 Nos cazan: ${h2h.threats.map(([n, c]) => `**${esc(n)}** (${c})`).join(', ')}`);
      if (h2h.prey.length) lines.push(`🎯 Les cazamos: ${h2h.prey.map(([n, c]) => `**${esc(n)}** (${c})`).join(', ')}`);
      const color = h2h.kills > h2h.deaths ? UI_COLORS.success : h2h.kills < h2h.deaths ? UI_COLORS.danger : undefined;
      if (color !== undefined) embed.setColor(color);
      embed.addFields({ name: `⚖️ Contra nosotros (${H2H_DAYS} días)`, value: lines.join('\n') });
    }
  }
  embed.setFooter({ text: 'Datos de la API pública de Albion · solo cuenta sus kills, no sus muertes' });
  return fitEmbed(embed);
}

function pickRow(server: AlbionServer, userId: string, matches: GuildMatch[]) {
  return new ActionRowBuilder<StringSelectMenuBuilder>().addComponents(
    new StringSelectMenuBuilder()
      .setCustomId(`${PICK}:${server}:${userId}`)
      .setPlaceholder('Elige el gremio')
      .addOptions(matches.slice(0, 25).map((m) => ({ label: m.name.slice(0, 100), value: m.id })))
  );
}

/** Informe completo de un gremio ya identificado. */
async function report(config: GuildConfig, server: AlbionServer, guildId: string): Promise<EmbedBuilder | string> {
  const info = await getGuildInfo(server, guildId);
  if (!info) return 'Ese gremio ya no existe en el juego.';
  const r = analyzeRival(info.id, await fetchRivalEvents(server, info.id));
  const kf = killfeedSettings(config);
  const now = Date.now();
  const h2h = kf.enabled ? headToHead(statsBetween(config.guildId, now - H2H_DAYS * 86_400_000, now + 1), info.name) : null;
  return buildRivalEmbed(config, server, info, r, h2h);
}

const apiFail = (err: unknown) => `⚠️ ${err instanceof AlbionError ? err.message : 'No pude consultar la API de Albion.'}`;

export async function handleRivalCommand(interaction: ChatInputCommandInteraction, config: GuildConfig) {
  const query = interaction.options.getString('gremio', true).trim();
  const server = (interaction.options.getString('servidor') as AlbionServer | null) ?? albionSettings(config).server;
  if (query.length < 2) return replyError(interaction, 'Escribe al menos 2 letras del nombre del gremio.');
  const wait = takeCooldown(`rival:${interaction.user.id}`, 15_000);
  if (wait) return replyError(interaction, `Espera ${wait} s antes de otra consulta.`);

  await interaction.deferReply();
  try {
    const matches = await searchGuilds(server, query);
    const exact = matches.find((m) => m.name.toLowerCase() === query.toLowerCase());
    if (exact || matches.length === 1) {
      const out = await report(config, server, (exact ?? matches[0]).id);
      await interaction.editReply(typeof out === 'string' ? { content: `⚠️ ${out}` } : { embeds: [out] });
    } else if (matches.length) {
      await interaction.editReply({
        content: `🔎 No hay ningún gremio llamado exactamente **${esc(query)}** en ${SERVER_LABEL[server]}. ¿Es alguno de estos?`,
        components: [pickRow(server, interaction.user.id, matches)],
      });
    } else {
      await interaction.editReply({ content: `🔎 No encontré ningún gremio llamado **${esc(query)}** en ${SERVER_LABEL[server]}.` });
    }
  } catch (err) {
    if (!(err instanceof AlbionError)) void reportError('/rival', err);
    await interaction.editReply({ content: apiFail(err), components: [] });
  }
}

export async function handleRivalInteraction(interaction: StringSelectMenuInteraction, config: GuildConfig) {
  const [action, server, userId] = interaction.customId.split(':');
  if (action !== PICK) return;
  if (interaction.user.id !== userId) return replyError(interaction, 'Solo quien hizo la consulta puede elegir.');
  if (!ALBION_SERVERS.includes(server as AlbionServer)) return replyError(interaction, 'Servidor no válido.');
  await interaction.deferUpdate();
  try {
    const out = await report(config, server as AlbionServer, interaction.values[0]);
    await interaction.editReply(typeof out === 'string' ? { content: `⚠️ ${out}`, components: [] } : { content: '', embeds: [out], components: [] });
  } catch (err) {
    if (!(err instanceof AlbionError)) void reportError('/rival', err);
    await interaction.editReply({ content: apiFail(err), components: [] });
  }
}
