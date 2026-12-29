/**
 * /compo: compartir compos y builds entre servidores con un código corto (ver utils/sharedCompos.ts).
 *
 *   /compo compartir contenido [publicar]   genera el código de un contenido (Caller o admin)
 *   /compo ver codigo                       muestra la compo de un código, con la tarjeta de builds
 *   /compo importar codigo [sustituir]      la importa como contenido nuevo o sustituyendo uno (admin)
 *
 * La vista previa lleva un botón «Importar» (prefijo cs_) para importarla sin escribir el comando.
 */
import {
  ActionRowBuilder,
  AttachmentBuilder,
  AutocompleteInteraction,
  ButtonBuilder,
  ButtonInteraction,
  ButtonStyle,
  ChatInputCommandInteraction,
  escapeMarkdown,
  MessageFlags,
} from 'discord.js';
import { ContentTypeConfig, GuildConfig } from '../types/ping';
import { ConfigManager } from '../utils/configManager';
import { canCreatePings, isGuildManager } from '../utils/permissions';
import { getLimits } from '../utils/plans';
import { getShared, importShared, normalizeCode, shareContent, ShareError, validateShared } from '../utils/sharedCompos';
import { buildSummary, generateBuildCard } from '../utils/buildCard';
import { toContentType } from '../panel/validation';
import { baseEmbed } from '../utils/ui';
import { langOf } from '../utils/i18n';
import { panelUrl } from '../utils/panelLink';

const IMPORT_BUTTON = 'cs_imp';

function compoLines(c: ContentTypeConfig): string {
  return c.roles
    .map((r) => {
      const slots = r.maxSlots === 0 ? '∞' : `×${r.maxSlots}`;
      const build = buildSummary(r, 120);
      return `${r.emoji} **${escapeMarkdown(r.label)}** ${slots}${build ? `\n-# ${build}` : ''}`;
    })
    .join('\n')
    .slice(0, 3800);
}

/** Embed y tarjeta de builds de una compo, para compartirla o verla antes de importar. */
async function compoPreview(config: GuildConfig, c: ContentTypeConfig, code: string, from?: string, imports?: number) {
  const party = c.partySize ?? c.roles.reduce((n, r) => n + r.maxSlots, 0);
  const meta = [`🔑 Código: \`${code}\``, `👥 ${c.roles.length} roles${party ? ` · party de ${party}` : ''}`];
  if (from) meta.push(`🏰 Compartida por **${escapeMarkdown(from)}**${imports ? ` · importada ${imports} ${imports === 1 ? 'vez' : 'veces'}` : ''}`);
  const embed = baseEmbed(config, 'Compos')
    .setTitle(`${c.emoji} ${c.name}`.slice(0, 256))
    .setDescription(`${meta.join('\n')}\n\n${compoLines(c)}`.slice(0, 4096))
    .setFooter({ text: 'Impórtala con /compo importar o en el panel → Contenidos → Importar con código' });
  const files: AttachmentBuilder[] = [];
  const png = await generateBuildCard(c.name, c.roles, langOf(config)).catch(() => null);
  if (png) {
    files.push(new AttachmentBuilder(png, { name: 'compo.png' }));
    embed.setImage('attachment://compo.png');
  }
  return { embed, files };
}

function importButton(code: string) {
  return new ActionRowBuilder<ButtonBuilder>().addComponents(
    new ButtonBuilder().setCustomId(`${IMPORT_BUTTON}:${code}`).setLabel('Importar como contenido nuevo').setEmoji('📥').setStyle(ButtonStyle.Success)
  );
}

function importedText(c: ContentTypeConfig, replaced: boolean, guildId: string): string {
  const url = panelUrl(guildId, 'contenidos');
  return (
    `✅ ${replaced ? 'Contenido sustituido' : 'Contenido importado'}: ${c.emoji} **${escapeMarkdown(c.name)}** con ${c.roles.length} roles.\n` +
    `-# Ya sale en \`/ping\`${c.channelId ? `, en <#${c.channelId}>` : ', en el canal de pings por defecto'}.${url ? ` Puedes retocarlo y elegir su canal en el panel: ${url}` : ''}`
  );
}

/** Atiende /compo y sus subcomandos. */
export async function handleCompoCommand(interaction: ChatInputCommandInteraction, config: GuildConfig) {
  const sub = interaction.options.getSubcommand();
  const reply = (content: string) => interaction.reply({ content, flags: MessageFlags.Ephemeral, allowedMentions: { parse: [] } });

  if (sub === 'compartir') {
    if (!canCreatePings(interaction, config)) return reply('⛔ Solo los Callers y los admins pueden compartir compos.');
    const c = config.contentTypes.find((x) => x.id === interaction.options.getString('contenido', true));
    if (!c) return reply('No encuentro ese contenido. Elígelo de la lista.');
    let code: string;
    try {
      code = shareContent(c, interaction.guild?.name ?? config.guildName);
    } catch (err) {
      if (err instanceof ShareError) return reply(`⚠️ ${err.message}`);
      throw err;
    }
    if (interaction.options.getBoolean('publicar')) {
      await interaction.deferReply();
      const { embed, files } = await compoPreview(config, c, code, interaction.guild?.name);
      return interaction.editReply({ embeds: [embed], files, components: [importButton(code)] });
    }
    return reply(
      `🔑 Código de **${escapeMarkdown(c.name)}**: \`${code}\`\n` +
        'Pásalo a quien quieras: lo ve con `/compo ver` y lo importa con `/compo importar`, o en el panel → Contenidos → Importar con código.\n' +
        '-# Incluye roles, cupos, builds y swaps. No incluye nada de tu servidor (canales, roles de Discord…).'
    );
  }

  if (sub === 'ver') {
    const raw = interaction.options.getString('codigo', true);
    const shared = getShared(raw);
    if (!shared) return reply(normalizeCode(raw) ? 'No existe ese código, o caducó por no usarse en meses.' : 'Ese código no tiene el formato correcto (MU-XXXX-XXXX).');
    let c: ContentTypeConfig;
    try {
      c = toContentType('vista', validateShared(shared.content));
    } catch (err) {
      if (err instanceof ShareError) return reply(`⚠️ ${err.message}`);
      throw err;
    }
    await interaction.deferReply({ flags: MessageFlags.Ephemeral });
    const { embed, files } = await compoPreview(config, c, shared.code, shared.fromGuild, shared.imports);
    return interaction.editReply({ embeds: [embed], files, components: isGuildManager(interaction) ? [importButton(shared.code)] : [] });
  }

  if (sub === 'importar') {
    if (!isGuildManager(interaction)) return reply('⛔ Necesitas el permiso **Gestionar servidor** para importar compos.');
    const replaceId = interaction.options.getString('sustituir') ?? undefined;
    try {
      const c = importShared(interaction.options.getString('codigo', true), config, { replaceId, maxContents: getLimits(config).maxContentTypes });
      ConfigManager.upsertContentType(config.guildId, c);
      return reply(importedText(c, Boolean(replaceId), config.guildId));
    } catch (err) {
      if (err instanceof ShareError) return reply(`⚠️ ${err.message}`);
      throw err;
    }
  }
}

/** Botón «Importar» de la vista previa de una compo. */
export async function handleCompoShareButton(interaction: ButtonInteraction, config: GuildConfig) {
  const reply = (content: string) => interaction.reply({ content, flags: MessageFlags.Ephemeral, allowedMentions: { parse: [] } });
  if (!isGuildManager(interaction)) return reply('⛔ Necesitas el permiso **Gestionar servidor** para importar compos.');
  const code = interaction.customId.split(':')[1] ?? '';
  try {
    const c = importShared(code, config, { maxContents: getLimits(config).maxContentTypes });
    ConfigManager.upsertContentType(config.guildId, c);
    return reply(importedText(c, false, config.guildId));
  } catch (err) {
    if (err instanceof ShareError) return reply(`⚠️ ${err.message}`);
    throw err;
  }
}

/** Autocompletado de /compo: contenidos del servidor. */
export async function handleCompoAutocomplete(interaction: AutocompleteInteraction) {
  if (!interaction.guildId) return interaction.respond([]);
  const config = ConfigManager.getConfig(interaction.guildId);
  const q = String(interaction.options.getFocused()).toLowerCase();
  const choices = config.contentTypes
    .filter((c) => c.name.toLowerCase().includes(q))
    .slice(0, 25)
    .map((c) => ({ name: `${c.emoji} ${c.name}`.slice(0, 100), value: c.id }));
  return interaction.respond(choices);
}

/** Prefijo de los botones de compos compartidas. */
export const COMPO_SHARE_PREFIX = 'cs_';
