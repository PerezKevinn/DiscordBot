/**
 * Mensajes del flujo de creación de pings en Discord: el panel fijo de Callers que queda en un
 * canal y el asistente privado donde el Caller arma el ping.
 */
import {
  ActionRowBuilder,
  type Guild,
  ButtonBuilder,
  ButtonStyle,
  StringSelectMenuBuilder,
  StringSelectMenuOptionBuilder,
} from 'discord.js';
import { ContentTypeConfig, DraftPingSession, GuildConfig, MentionType } from '../types/ping';
import { panelUrl } from './panelLink';
import { componentEmoji } from './emoji';
import { draftSlot, formatUtc, MINUTE_STEP, nextUtcStartUnix } from './pingTime';
import { baseEmbed, fitEmbed, formatCompo, formatCompoInline, hexToInt } from './ui';
import { partyMax, voiceLimitLabel } from './party';
import { alertSettings, PANEL_PRESET_BUTTONS, usablePresets } from './guildAlerts';
import { effectiveCallerPanel } from './callerPanel';
import { getLimits, usableContents } from './plans';
import { previewPingChannel } from './pingChannel';
import { Lang, langOf, t } from './i18n';

/** customId del botón 🚨 del panel de Callers (lo atiende handlers/alertHandler.ts). */
export const ALERT_BUTTON_ID = 'alr_open';
/** customId de los botones de plantilla: alr_p:<id>. */
export const ALERT_PRESET_PREFIX = 'alr_p:';

/** Rol que se mencionará para un contenido: el suyo propio o, si no tiene, el rol por defecto. */
export function resolvePingRoleId(config: GuildConfig, contentTypeId: string): string | undefined {
  return config.pingRoles[contentTypeId] || config.defaultPingRoleId;
}

/**
 * Avisos que puede elegir el Caller para un ping, en el orden en que los recorre el botón 🔔 del
 * asistente: el rol del contenido (si tiene), @everyone y @here (solo si el Caller ya tiene ese
 * permiso en Discord) y sin aviso.
 */
export function mentionChoices(config: GuildConfig, contentTypeId: string, callerCanMentionEveryone: boolean): MentionType[] {
  const out: MentionType[] = [];
  const fixed = trustedMention(config, contentTypeId);
  if (resolvePingRoleId(config, contentTypeId)) out.push('ROLE');
  // Si un admin eligió @everyone o @here para este contenido en el panel, cualquier Caller puede usarlo.
  if (callerCanMentionEveryone || fixed === 'everyone') out.push('EVERYONE');
  if (callerCanMentionEveryone || fixed === 'here') out.push('HERE');
  out.push('NONE');
  return out;
}

/**
 * El @everyone o @here que un admin eligió para el contenido, si vale para cualquier Caller. Sin rol
 * de Caller cualquier miembro lanza pings, así que entonces hace falta tener el permiso en Discord.
 */
export function trustedMention(config: GuildConfig, contentTypeId: string): 'everyone' | 'here' | undefined {
  return config.callerRoleId ? config.pingMentions?.[contentTypeId] : undefined;
}

/** Aviso con el que empieza el asistente para un contenido: el que eligió un admin en el panel. */
export function defaultMentionFor(config: GuildConfig, contentTypeId: string): MentionType {
  const fixed = config.pingMentions?.[contentTypeId];
  if (fixed === 'everyone') return 'EVERYONE';
  if (fixed === 'here') return 'HERE';
  return resolvePingRoleId(config, contentTypeId) ? 'ROLE' : 'NONE';
}

/** Siguiente aviso al pulsar 🔔; si el actual ya no vale (p. ej. se quitó el rol), el primero. */
export function nextMention(current: MentionType, choices: MentionType[]): MentionType {
  const i = choices.indexOf(current);
  return choices[(i + 1) % choices.length] ?? 'NONE';
}

/** Aviso que saldrá de verdad: ROLE sin rol configurado no menciona a nadie. */
export function effectiveMention(draft: DraftPingSession, config: GuildConfig): MentionType {
  if (draft.mentionType === 'ROLE' && !resolvePingRoleId(config, draft.contentTypeId)) return 'NONE';
  return draft.mentionType;
}

const HOUR_OPTIONS = Array.from({ length: 24 }, (_, h) => h);
const MINUTE_OPTIONS = Array.from({ length: 60 / MINUTE_STEP }, (_, i) => i * MINUTE_STEP);
const pad2 = (n: number) => String(n).padStart(2, '0');

/**
 * Menús de hora y minuto (UTC) con `slot` preseleccionado. Los usa el Mando del Caller
 * para cambiar la hora de un ping ya publicado; los ids los pone quien llama.
 */
export function utcTimeSelects(hourCustomId: string, minuteCustomId: string, slot: { hour: number; minute: number }, lang: Lang = 'es') {
  const hour = new StringSelectMenuBuilder()
    .setCustomId(hourCustomId)
    .setPlaceholder(t(lang, 'Hora de salida (UTC)', 'Hora de saída (UTC)'))
    .addOptions(
      HOUR_OPTIONS.map((h) =>
        new StringSelectMenuOptionBuilder().setLabel(`${pad2(h)}:xx UTC`).setValue(String(h)).setDefault(h === slot.hour)
      )
    );
  const minute = new StringSelectMenuBuilder()
    .setCustomId(minuteCustomId)
    .setPlaceholder(t(lang, 'Minuto', 'Minuto'))
    .addOptions(
      MINUTE_OPTIONS.map((m) =>
        new StringSelectMenuOptionBuilder()
          .setLabel(`${pad2(slot.hour)}:${pad2(m)} UTC`)
          .setValue(String(m))
          .setDefault(m === slot.minute)
      )
    );
  return [
    new ActionRowBuilder<StringSelectMenuBuilder>().addComponents(hour),
    new ActionRowBuilder<StringSelectMenuBuilder>().addComponents(minute),
  ];
}

/**
 * Panel fijo de Callers que se deja en un canal con /panel-ping. Textos, botones y qué se muestra
 * salen de los ajustes del panel web; color, imagen y emojis propios solo con Premium.
 */
export function buildFixedCallerPanel(config: GuildConfig) {
  const p = effectiveCallerPanel(config);
  const lang = langOf(config);
  const alerts = p.showAlertButton && alertSettings(config).enabled;
  const embed = baseEmbed(config, t(lang, 'Mesa de Callers', 'Mesa de Callers'))
    .setTitle(p.title.slice(0, 256))
    .setDescription(p.description.slice(0, 4000));
  if (p.color) embed.setColor(hexToInt(p.color));
  if (p.imageUrl) embed.setImage(p.imageUrl);
  if (getLimits(config).hideBotFooter) embed.setFooter(null);

  // Contenidos en dos columnas para que el panel no sea una lista eterna.
  if (p.showContents) {
    const lines = usableContents(config).map((c) => {
      const fixed = config.pingMentions?.[c.id];
      const roleId = config.pingRoles[c.id];
      return `${c.emoji} ${c.name}${fixed ? ` · @${fixed}` : roleId ? ` · <@&${roleId}>` : ''}`;
    });
    const half = Math.ceil(lines.length / 2);
    const cols = [lines.slice(0, half), lines.slice(half)].filter((c) => c.length);
    cols.forEach((col, i) =>
      embed.addFields({ name: i === 0 ? t(lang, 'Contenidos', 'Conteúdos') : '​', value: col.join('\n').slice(0, 1024), inline: true })
    );
  }

  const row = new ActionRowBuilder<ButtonBuilder>().addComponents(
    new ButtonBuilder()
      .setCustomId('panel_start_ping_wizard')
      .setLabel(p.createLabel.slice(0, 80))
      .setEmoji(componentEmoji(p.createEmoji) ?? '⚔️')
      .setStyle(ButtonStyle.Success),
    ...(alerts
      ? [
          new ButtonBuilder()
            .setCustomId(ALERT_BUTTON_ID)
            .setLabel(p.alertLabel.slice(0, 80))
            .setEmoji(componentEmoji(p.alertEmoji) ?? '🚨')
            .setStyle(ButtonStyle.Danger),
        ]
      : []),
    new ButtonBuilder().setCustomId('panel_refresh').setEmoji('🔄').setStyle(ButtonStyle.Secondary)
  );
  // La configuración (contenidos, compos, builds, avisos) se hace en el panel web.
  const url = p.showPanelLink ? panelUrl(config.guildId, 'contenidos') : null;
  if (url) {
    row.addComponents(new ButtonBuilder().setStyle(ButtonStyle.Link).setURL(url).setLabel(t(lang, 'Configurar', 'Configurar')).setEmoji('🖥️'));
  }

  // Plantillas de alerta como botones: un clic y sale la alerta.
  const components = [row];
  const presets = alertSettings(config).enabled && alertSettings(config).presetButtons ? usablePresets(config).slice(0, PANEL_PRESET_BUTTONS) : [];
  if (presets.length) {
    components.push(
      new ActionRowBuilder<ButtonBuilder>().addComponents(
        presets.map((pr) => {
          const b = new ButtonBuilder().setCustomId(`${ALERT_PRESET_PREFIX}${pr.id}`).setLabel(pr.label.slice(0, 80)).setStyle(ButtonStyle.Secondary);
          const emoji = componentEmoji(pr.emoji);
          return emoji ? b.setEmoji(emoji) : b;
        })
      )
    );
  }

  return { embeds: [fitEmbed(embed)], components };
}

/**
 * Vista privada (efímera) del asistente mientras el Caller arma el ping. Si el contenido del
 * borrador ya no existe, usa el primero de la lista.
 */
export function buildWizardStepMessage(draft: DraftPingSession, config: GuildConfig, guild?: Guild | null) {
  const content: ContentTypeConfig =
    usableContents(config).find((c) => c.id === draft.contentTypeId) || config.contentTypes[0];
  const roles = content.roles;
  const pingRoleId = resolvePingRoleId(config, content.id);
  const slots = partyMax(roles, content.partySize);
  const slot = draftSlot(draft);
  const startUnix = nextUtcStartUnix(slot);
  const editUrl = panelUrl(config.guildId, 'contenidos');
  const lang = langOf(config);
  const mention = effectiveMention(draft, config);
  const noMention = t(lang, 'Sin aviso', 'Sem aviso');
  const notice = t(lang, 'Aviso', 'Aviso');
  const mentionText =
    mention === 'ROLE' && pingRoleId ? `<@&${pingRoleId}>` : mention === 'EVERYONE' ? '📢 @everyone' : mention === 'HERE' ? '📣 @here' : `🔕 ${noMention}`;
  const mentionLabel =
    mention === 'ROLE' ? `${notice}: ${t(lang, 'rol', 'cargo')}` : mention === 'EVERYONE' ? `${notice}: @everyone` : mention === 'HERE' ? `${notice}: @here` : noMention;

  // El canal lo fija un admin en el panel para cada contenido; aquí solo se muestra.
  // Si un canal configurado ya no existe o al bot le faltan permisos, se avisa antes de publicar.
  const where = previewPingChannel(config, content.id, guild);
  const channelText = [
    where.source === 'here' ? t(lang, 'Este canal', 'Este canal') : where.source === 'content' ? `<#${where.channelId}>` : `<#${where.channelId}>\n-# ${t(lang, 'Por defecto', 'Padrão')}`,
    where.skipped === 'content'
      ? t(lang, '⚠️ El canal de este contenido ya no existe', '⚠️ O canal deste conteúdo não existe mais')
      : where.skipped === 'default'
        ? t(lang, '⚠️ El canal por defecto ya no existe', '⚠️ O canal padrão não existe mais')
        : '',
    where.missing.length ? `${t(lang, '⚠️ Me faltan permisos', '⚠️ Me faltam permissões')}: ${where.missing.join(', ')}` : '',
  ]
    .filter(Boolean)
    .join('\n');

  const voice = t(lang, 'Voz temporal', 'Voz temporária');
  const embed = baseEmbed(config, t(lang, 'Nuevo ping', 'Novo ping'))
    .setColor(hexToInt(content.accentColor))
    .setTitle(`${content.emoji}  ${content.name.toUpperCase()}`.slice(0, 256))
    .setDescription(
      t(
        lang,
        '-# Solo tú ves esto. Elige contenido y hora de salida en **UTC**, y pulsa **Publicar ping**.',
        '-# Só você vê isto. Escolha o conteúdo e a hora de saída em **UTC**, e clique em **Publicar ping**.'
      )
    )
    .addFields(
      { name: `⏰ ${t(lang, 'Salida', 'Saída')}`, value: `**${formatUtc(slot)}**
<t:${startUnix}:t> ${t(lang, 'tu hora', 'seu horário')} · <t:${startUnix}:R>`, inline: true },
      { name: `📍 ${t(lang, 'Maseo en', 'Mass em')}`, value: content.defaultZone || '—', inline: true },
      { name: '🛡️ IP / Build', value: content.defaultGearTier || '—', inline: true },
      { name: `🐎 ${t(lang, 'Montura', 'Montaria')}`, value: content.defaultMount || '—', inline: true },
      { name: `🔔 ${notice}`, value: mentionText, inline: true },
      { name: '📺 Canal', value: channelText, inline: true },
      {
        name: '🔊 Extras',
        value: `${content.createVoice !== false ? `✅ ${voice} (${voiceLimitLabel(content.voiceLimit, roles, content.partySize)})` : `❌ ${voice}`} · ${content.createThread !== false ? '✅' : '❌'} ${t(lang, 'Hilo de builds', 'Tópico de builds')}`,
        inline: false,
      }
    );

  embed.addFields({
    name: `👥 Compo${slots ? ` · party ${t(lang, 'de', 'de')} ${slots}` : ''}`,
    value: formatCompo(roles).slice(0, 1024),
    inline: false,
  });

  embed.addFields({
    name: '​',
    value: pingRoleId
      ? t(
          lang,
          '-# Pulsa **🔔 Aviso** para cambiar a quién se menciona: el rol, @everyone, @here o nadie.\n-# El canal de cada contenido lo elige un admin en el panel web (`/panel` → Contenidos).',
          '-# Clique em **🔔 Aviso** para mudar quem é mencionado: o cargo, @everyone, @here ou ninguém.\n-# O canal de cada conteúdo é escolhido por um admin no painel web (`/panel` → Conteúdos).'
        )
      : t(
          lang,
          '-# Pulsa **🔔 Aviso** para mencionar a @everyone o @here. Un admin puede poner un rol de aviso a este contenido en el panel web (`/panel`).\n-# El canal de cada contenido lo elige un admin en el panel web (`/panel` → Contenidos).',
          '-# Clique em **🔔 Aviso** para mencionar @everyone ou @here. Um admin pode definir um cargo de aviso para este conteúdo no painel web (`/panel`).\n-# O canal de cada conteúdo é escolhido por um admin no painel web (`/panel` → Conteúdos).'
        ),
  });

  const contentSelect = new StringSelectMenuBuilder()
    .setCustomId('wizard_select_content')
    .setPlaceholder(t(lang, '¿Qué contenido sale?', 'Qual conteúdo vai sair?'));
  for (const c of usableContents(config).slice(0, 25)) {
    const opt = new StringSelectMenuOptionBuilder()
      .setLabel(c.name.slice(0, 100))
      .setValue(c.id)
      .setDescription(formatCompoInline(c.roles).slice(0, 100))
      .setDefault(c.id === content.id);
    const emoji = componentEmoji(c.emoji);
    if (emoji) opt.setEmoji(emoji);
    contentSelect.addOptions(opt);
  }

  const hourSelect = new StringSelectMenuBuilder()
    .setCustomId('wizard_select_hour')
    .setPlaceholder(t(lang, 'Hora de salida (UTC)', 'Hora de saída (UTC)'))
    .addOptions(
      HOUR_OPTIONS.map((h) =>
        new StringSelectMenuOptionBuilder()
          .setLabel(`${pad2(h)}:xx UTC`)
          .setValue(String(h))
          .setEmoji('⏰')
          .setDefault(h === slot.hour)
      )
    );

  const minuteSelect = new StringSelectMenuBuilder()
    .setCustomId('wizard_select_minute')
    .setPlaceholder(t(lang, 'Minuto', 'Minuto'))
    .addOptions(
      MINUTE_OPTIONS.map((m) =>
        new StringSelectMenuOptionBuilder()
          .setLabel(`${pad2(slot.hour)}:${pad2(m)} UTC`)
          .setValue(String(m))
          .setDefault(m === slot.minute)
      )
    );

  return {
    embeds: [fitEmbed(embed)],
    components: [
      new ActionRowBuilder<StringSelectMenuBuilder>().addComponents(contentSelect),
      new ActionRowBuilder<StringSelectMenuBuilder>().addComponents(hourSelect),
      new ActionRowBuilder<StringSelectMenuBuilder>().addComponents(minuteSelect),
      new ActionRowBuilder<ButtonBuilder>().addComponents(
        new ButtonBuilder()
          .setCustomId('wizard_btn_launch_ping')
          .setLabel('Publicar ping')
          .setEmoji('🚀')
          .setStyle(ButtonStyle.Success),
        new ButtonBuilder()
          .setCustomId('wizard_btn_cycle_mention')
          .setLabel(mentionLabel)
          .setEmoji(mention === 'NONE' ? '🔕' : '🔔')
          .setStyle(ButtonStyle.Secondary),
        new ButtonBuilder().setCustomId('wizard_btn_cancel').setLabel(t(lang, 'Cancelar', 'Cancelar')).setStyle(ButtonStyle.Danger),
        ...(editUrl
          ? [new ButtonBuilder().setStyle(ButtonStyle.Link).setURL(editUrl).setLabel(t(lang, 'Editar contenido', 'Editar conteúdo')).setEmoji('🖥️')]
          : [])
      ),
    ],
  };
}
