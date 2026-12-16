/**
 * Alertas rápidas ("@everyone gente de TG") sin armar un ping. Se lanzan de cuatro formas:
 * - un botón de plantilla en el panel fijo de Callers (/panel-ping): un clic y sale;
 * - el botón 🚨 del panel, que abre un menú con todas las plantillas (o escribir otro mensaje);
 * - el formulario de "otro mensaje";
 * - /alerta, con las plantillas en autocompletado o un mensaje propio.
 * Plantillas, a quién mencionan, quién puede lanzarlas, las esperas y el máximo por hora se
 * configuran en el panel web (pestaña Alertas), igual que el canal donde se publican: el de su tipo
 * (plan de pago), si no el canal general y, si tampoco hay, el canal donde se lanza. Si sale en otro
 * canal, quien la lanzó recibe en privado el enlace al mensaje. El bot nunca amplía lo que el Caller ya puede hacer
 * en Discord: @everyone, @here y los roles no mencionables exigen que tenga "Mencionar @everyone".
 */
import {
  ActionRowBuilder,
  AutocompleteInteraction,
  ButtonInteraction,
  ChatInputCommandInteraction,
  GuildMember,
  Interaction,
  LabelBuilder,
  MessageFlags,
  MessageMentionOptions,
  ModalBuilder,
  NewsChannel,
  ModalSubmitInteraction,
  PermissionFlagsBits,
  StringSelectMenuBuilder,
  StringSelectMenuInteraction,
  StringSelectMenuOptionBuilder,
  TextChannel,
  TextInputBuilder,
  TextInputStyle,
} from 'discord.js';
import type { AlertMention, AlertPreset, AlertSettings, GuildConfig } from '../types/ping';
import {
  alertChannelChain,
  alertChannelProblem,
  alertMentionLabel,
  alertSettings,
  hourlyWait,
  recordAlert,
  serverWait,
  usablePresets,
} from '../utils/guildAlerts';
import { componentEmoji } from '../utils/emoji';
import { canCreatePings, canMentionEveryone, isGuildManager, memberRoleIds } from '../utils/permissions';
import { ALERT_BUTTON_ID, ALERT_PRESET_PREFIX } from '../utils/panelBuilder';
import { cleanUserText, clearCooldown, peekCooldown, takeCooldown } from '../utils/security';

const MODAL_ID = 'alr_modal';
const PICK_ID = 'alr_pick';
const CUSTOM_VALUE = '__custom';

export type AlertTarget = { kind: 'everyone' } | { kind: 'here' } | { kind: 'none' } | { kind: 'role'; id: string; mentionable: boolean };

/** Texto y menciones permitidas de la alerta: Discord solo avisa a quien se pone aquí. */
export function buildAlert(target: AlertTarget, message: string, emoji = '🚨'): { content: string; allowedMentions: MessageMentionOptions } {
  if (target.kind === 'role') return { content: `${emoji} <@&${target.id}> ${message}`, allowedMentions: { roles: [target.id] } };
  if (target.kind === 'none') return { content: `${emoji} ${message}`, allowedMentions: { parse: [] } };
  return { content: `${emoji} @${target.kind} ${message}`, allowedMentions: { parse: ['everyone'] } };
}

/** Motivo por el que el Caller no puede lanzar esa alerta, o null si puede. `channelId`: canal donde se publica, si no es el de la interacción. */
export function alertDenied(target: AlertTarget, callerCanMentionEveryone: boolean, botCanMentionEveryone: boolean, channelId?: string): string | null {
  if (target.kind === 'none' || (target.kind === 'role' && target.mentionable)) return null;
  if (!callerCanMentionEveryone) {
    return target.kind === 'role'
      ? '⛔ Ese rol no es mencionable y no tienes el permiso **Mencionar @everyone, @here y todos los roles**.'
      : `⛔ Para avisar con @${target.kind} necesitas el permiso **Mencionar @everyone, @here y todos los roles** en Discord.`;
  }
  if (!botCanMentionEveryone) {
    return `❌ Me falta el permiso **Mencionar @everyone, @here y todos los roles** en ${channelId ? `<#${channelId}>` : 'este canal'}: la alerta saldría sin avisar a nadie.`;
  }
  return null;
}

/** Quién puede lanzar alertas: el rol elegido en el panel (o admins) o, si no hay, quien puede tirar pings. */
export function canLaunchAlerts(interaction: Interaction, config: GuildConfig, s: AlertSettings): boolean {
  if (!s.launcherRoleId) return canCreatePings(interaction, config);
  return isGuildManager(interaction) || memberRoleIds(interaction).includes(s.launcherRoleId);
}

/** Convierte una mención configurada (o elegida) en destino, comprobando que el rol sigue existiendo. */
function targetFor(interaction: Interaction, mention: AlertMention, roleId: string | undefined): AlertTarget {
  if (mention === 'role') {
    const role = roleId ? interaction.guild?.roles.cache.get(roleId) : undefined;
    return role ? { kind: 'role', id: role.id, mentionable: role.mentionable } : { kind: 'none' };
  }
  return { kind: mention };
}

const cooldownKey = (guildId: string, userId: string) => `alert:${guildId}:${userId}`;
const ephemeral = (content: string) => ({ content, flags: MessageFlags.Ephemeral as const, allowedMentions: { parse: [] as [] } });

/** Primeras comprobaciones comunes: activadas y con permiso. Devuelve el motivo o null. */
function precheck(interaction: Interaction, config: GuildConfig, s: AlertSettings): string | null {
  if (!s.enabled) return '🔕 Las alertas están desactivadas en este servidor. Un admin puede activarlas en el panel web (Alertas).';
  if (!canLaunchAlerts(interaction, config, s)) {
    return s.launcherRoleId
      ? `⛔ Solo <@&${s.launcherRoleId}> (o los admins) pueden lanzar alertas en este servidor.`
      : '⛔ Solo los Callers (o admins) pueden lanzar alertas en este servidor.';
  }
  return null;
}

/** Espera pendiente (del Caller o del servidor) sin registrar nada, o null si puede lanzar. */
function pendingWait(config: GuildConfig, userId: string, s: AlertSettings): string | null {
  const own = s.cooldownSeconds > 0 ? peekCooldown(cooldownKey(config.guildId, userId)) : 0;
  if (own > 0) return `⏳ Acabas de lanzar una alerta. Espera ${own} s.`;
  const server = serverWait(config.guildId, s.serverCooldownSeconds);
  if (server > 0) return `⏳ Hace poco salió otra alerta en este servidor. Espera ${server} s.`;
  const hourly = hourlyWait(config.guildId, s.maxPerHour);
  if (hourly > 0) {
    return `⏳ Este servidor ya lanzó ${s.maxPerHour} alerta${s.maxPerHour === 1 ? '' : 's'} en la última hora. Podrás lanzar otra en ${Math.ceil(hourly / 60)} min.`;
  }
  return null;
}

type Launchable = ChatInputCommandInteraction | ModalSubmitInteraction | ButtonInteraction | StringSelectMenuInteraction;
type AlertChannel = TextChannel | NewsChannel;

/**
 * Dónde se publica la alerta: el primer canal configurado (tipo → general) donde el bot puede
 * escribir, o null para el canal de la interacción (sin canal configurado, o si es ese mismo).
 * `skipped` son los canales configurados que no se pudieron usar, para avisar a quien la lanza.
 */
export function pickAlertChannel(
  chain: string[],
  currentChannelId: string | null,
  usable: (id: string) => boolean
): { channelId: string | null; skipped: string[] } {
  const skipped: string[] = [];
  for (const id of chain) {
    if (id === currentChannelId) return { channelId: null, skipped };
    if (usable(id)) return { channelId: id, skipped };
    skipped.push(id);
  }
  return { channelId: null, skipped };
}

/** Respuesta privada tras publicar la alerta en otro canal. */
export function postedElsewhereText(channelId: string, url: string, skipped: string[] = []): string {
  const warn = skipped.length ? `\n-# ⚠️ No pude publicar en ${skipped.map((id) => `<#${id}>`).join(', ')}: un admin puede revisarlo en el panel web (Alertas).` : '';
  return `✅ Alerta publicada en <#${channelId}>: ${url}${warn}`;
}

/** Aviso privado cuando el canal configurado no se pudo usar y la alerta salió donde se lanzó. */
export const fallbackHereText = (skipped: string[]) =>
  `⚠️ No pude publicar en ${skipped.map((id) => `<#${id}>`).join(', ')} y la alerta salió aquí. Un admin puede revisar el canal en el panel web (Alertas).`;

/**
 * Comprueba permisos y esperas y publica la alerta: en el canal configurado para ella (su tipo o el
 * general) o, si no hay, en el canal de la interacción. `via` = 'reply' responde a la interacción en
 * público; 'followUp' sirve cuando la respuesta ya fue el menú privado.
 */
async function launch(
  interaction: Launchable,
  config: GuildConfig,
  target: AlertTarget,
  rawMessage: string,
  emoji: string | undefined,
  via: 'reply' | 'followUp',
  preset?: AlertPreset
) {
  const fail = (content: string) =>
    via === 'reply' ? interaction.reply(ephemeral(content)) : interaction.followUp(ephemeral(content));
  const s = alertSettings(config);
  const message = cleanUserText(rawMessage, 1500);
  if (!message) return fail('⚠️ Escribe qué pasa.');

  // Canal de publicación: tipo → general → donde se lanza. Un canal que no existe, donde el bot no
  // puede escribir o donde no puede mencionar a quien pide la alerta se salta: la alerta sale igual
  // en el siguiente y se avisa a quien la lanzó.
  const guild = interaction.guild;
  const me = guild?.members.me;
  const needsEveryone = target.kind === 'everyone' || target.kind === 'here' || (target.kind === 'role' && !target.mentionable);
  const { channelId: destId, skipped } = pickAlertChannel(alertChannelChain(config, preset), interaction.channelId, (id) => {
    const ch = guild?.channels.cache.get(id);
    return Boolean(ch && me && !alertChannelProblem(ch as AlertChannel, me, needsEveryone));
  });
  const dest = destId ? (guild!.channels.cache.get(destId) as AlertChannel) : null;

  const callerCan = dest ? memberCanMentionEveryone(interaction, dest) : canMentionEveryone(interaction);
  const botCan = dest ? true : Boolean(interaction.appPermissions?.has(PermissionFlagsBits.MentionEveryone));
  const why = alertDenied(target, callerCan, botCan, dest?.id);
  if (why) return fail(why);
  const wait = pendingWait(config, interaction.user.id, s);
  if (wait) return fail(wait);

  const key = cooldownKey(config.guildId, interaction.user.id);
  if (s.cooldownSeconds > 0) takeCooldown(key, s.cooldownSeconds * 1000);
  recordAlert(config.guildId);
  const payload = buildAlert(target, message, componentEmoji(emoji) ?? '🚨');
  const signed = { ...payload, content: `${payload.content}\n-# Alerta de <@${interaction.user.id}>` };

  if (dest) {
    // En otro canal: se publica allí y quien la lanzó recibe el enlace en privado.
    let sent: { url: string } | null = null;
    try {
      sent = await dest.send(signed);
    } catch (err) {
      // El canal desapareció o perdió permisos después de la última revisión: la alerta sale aquí.
      console.warn(`[Alertas] No se pudo publicar en ${dest.id}; sale donde se lanzó:`, (err as Error).message);
      skipped.push(dest.id);
    }
    if (sent) {
      const text = postedElsewhereText(dest.id, sent.url, skipped);
      await (via === 'reply' ? interaction.reply(ephemeral(text)) : interaction.followUp(ephemeral(text))).catch(() => null);
      return;
    }
  }

  try {
    if (via === 'reply') await interaction.reply(payload);
    else await interaction.followUp(signed);
  } catch (err) {
    clearCooldown(key);
    throw err;
  }
  if (skipped.length) await interaction.followUp(ephemeral(fallbackHereText(skipped))).catch(() => null);
}

/** Si quien lanza la alerta puede mencionar a todos en el canal de destino (si no se puede saber, sus permisos de la interacción). */
function memberCanMentionEveryone(interaction: Launchable, channel: AlertChannel): boolean {
  const member = interaction.member;
  if (member instanceof GuildMember) return Boolean(channel.permissionsFor(member)?.has(PermissionFlagsBits.MentionEveryone));
  return canMentionEveryone(interaction);
}

const launchPreset = (interaction: Launchable, config: GuildConfig, p: AlertPreset, via: 'reply' | 'followUp') =>
  launch(interaction, config, targetFor(interaction, p.mention, p.roleId), p.message, p.emoji, via, p);

// ---------- /alerta ----------

export async function handleAlertCommand(interaction: ChatInputCommandInteraction, config: GuildConfig) {
  const s = alertSettings(config);
  const why = precheck(interaction, config, s);
  if (why) return interaction.reply(ephemeral(why));

  const presetId = interaction.options.getString('plantilla');
  if (presetId) {
    const p = usablePresets(config).find((x) => x.id === presetId || x.label.toLowerCase() === presetId.toLowerCase());
    if (!p) return interaction.reply(ephemeral('⚠️ Esa plantilla no existe. Elige una de la lista.'));
    return launchPreset(interaction, config, p, 'reply');
  }

  const message = interaction.options.getString('mensaje');
  if (!message) {
    return interaction.reply(ephemeral(usablePresets(config).length ? '⚠️ Elige una `plantilla` o escribe un `mensaje`.' : '⚠️ Escribe qué pasa en `mensaje`.'));
  }
  if (!s.allowCustom) return interaction.reply(ephemeral('⛔ En este servidor solo se pueden lanzar las alertas guardadas: elige una `plantilla`.'));

  const role = interaction.options.getRole('rol');
  const aviso = interaction.options.getString('aviso') as AlertMention | null;
  let target = targetFor(interaction, s.mention, s.roleId);
  if (role || aviso) {
    if (!s.allowOverride) {
      return interaction.reply(ephemeral(`⛔ En este servidor las alertas siempre mencionan a **${mentionName(interaction, s)}**. Lanza la alerta sin \`aviso\` ni \`rol\`.`));
    }
    // Elegir el rol @everyone en `rol` es lo mismo que avisar con @everyone.
    target = role
      ? role.id === interaction.guildId
        ? { kind: 'everyone' }
        : { kind: 'role', id: role.id, mentionable: Boolean(role.mentionable) }
      : targetFor(interaction, aviso!, s.roleId);
  }
  return launch(interaction, config, target, message, undefined, 'reply');
}

/** Autocompletado de `plantilla` en /alerta. */
export async function handleAlertAutocomplete(interaction: AutocompleteInteraction, config: GuildConfig) {
  const q = interaction.options.getFocused().toLowerCase();
  const roles = interaction.guild?.roles.cache;
  const options = usablePresets(config)
    .filter((p) => !q || p.label.toLowerCase().includes(q) || p.message.toLowerCase().includes(q))
    .slice(0, 25)
    .map((p) => ({
      name: `${p.emoji ? `${p.emoji} ` : ''}${p.label} → ${alertMentionLabel(p.mention, p.roleId ? roles?.get(p.roleId)?.name : undefined)}`.slice(0, 100),
      value: p.id,
    }));
  await interaction.respond(options);
}

const mentionName = (interaction: Interaction, s: AlertSettings) =>
  alertMentionLabel(s.mention, s.roleId ? interaction.guild?.roles.cache.get(s.roleId)?.name : undefined);

// ---------- Panel de Callers ----------

/** Botón de una plantilla en el panel de Callers: la lanza al momento. */
async function handlePresetButton(interaction: ButtonInteraction, config: GuildConfig, presetId: string) {
  const s = alertSettings(config);
  const why = precheck(interaction, config, s);
  if (why) return interaction.reply(ephemeral(why));
  const p = usablePresets(config).find((x) => x.id === presetId);
  if (!p) return interaction.reply(ephemeral('⚠️ Esa alerta ya no existe. Pulsa 🔄 en el panel para actualizarlo.'));
  return launchPreset(interaction, config, p, 'reply');
}

/** Botón 🚨: menú con las plantillas (y "otro mensaje"), o directamente el formulario si no hay plantillas. */
async function handleAlertButton(interaction: ButtonInteraction, config: GuildConfig) {
  const s = alertSettings(config);
  const why = precheck(interaction, config, s);
  if (why) return interaction.reply(ephemeral(why));
  const wait = pendingWait(config, interaction.user.id, s);
  if (wait) return interaction.reply(ephemeral(wait));

  const presets = usablePresets(config);
  if (!presets.length) {
    if (!s.allowCustom) return interaction.reply(ephemeral('⚠️ No hay alertas guardadas. Un admin puede crearlas en el panel web (Alertas).'));
    return interaction.showModal(customModal(interaction, s));
  }
  const roles = interaction.guild?.roles.cache;
  const select = new StringSelectMenuBuilder().setCustomId(PICK_ID).setPlaceholder('¿Qué alerta lanzas?');
  for (const p of presets.slice(0, 24)) {
    const opt = new StringSelectMenuOptionBuilder()
      .setLabel(p.label.slice(0, 100))
      .setValue(p.id)
      .setDescription(`${alertMentionLabel(p.mention, p.roleId ? roles?.get(p.roleId)?.name : undefined)} · ${p.message}`.slice(0, 100));
    const emoji = componentEmoji(p.emoji);
    if (emoji) opt.setEmoji(emoji);
    select.addOptions(opt);
  }
  if (s.allowCustom) {
    select.addOptions(new StringSelectMenuOptionBuilder().setLabel('Escribir otro mensaje').setValue(CUSTOM_VALUE).setEmoji('✏️'));
  }
  await interaction.reply({ components: [new ActionRowBuilder<StringSelectMenuBuilder>().addComponents(select)], flags: MessageFlags.Ephemeral });
}

/** Elección en el menú del 🚨. */
async function handlePick(interaction: StringSelectMenuInteraction, config: GuildConfig) {
  const s = alertSettings(config);
  const why = precheck(interaction, config, s);
  if (why) return interaction.update({ content: why, components: [], allowedMentions: { parse: [] } });
  const value = interaction.values[0];
  if (value === CUSTOM_VALUE) {
    if (!s.allowCustom) return interaction.update({ content: '⛔ Solo se pueden lanzar las alertas guardadas.', components: [] });
    return interaction.showModal(customModal(interaction, s));
  }
  const p = usablePresets(config).find((x) => x.id === value);
  if (!p) return interaction.update({ content: '⚠️ Esa alerta ya no existe.', components: [] });
  await interaction.update({ content: `✅ ${p.emoji ?? '🚨'} **${p.label}**`, components: [] });
  return launchPreset(interaction, config, p, 'followUp');
}

/** Formulario de "otro mensaje": el texto y, si se permite elegir, a quién mencionar. */
function customModal(interaction: Interaction, s: AlertSettings) {
  const modal = new ModalBuilder().setCustomId(MODAL_ID).setTitle('🚨 Alerta rápida');
  modal.addLabelComponents(
    new LabelBuilder()
      .setLabel('¿Qué pasa?')
      .setTextInputComponent(
        new TextInputBuilder()
          .setCustomId('msg')
          .setStyle(TextInputStyle.Paragraph)
          .setMaxLength(1500)
          .setRequired(true)
          .setPlaceholder('gente de TG · 7.3 gankers · pelea para el WB')
      )
  );
  if (s.allowOverride) {
    modal.addLabelComponents(
      new LabelBuilder()
        .setLabel('A quién mencionar')
        .setStringSelectMenuComponent(
          new StringSelectMenuBuilder()
            .setCustomId('target')
            .setRequired(true)
            .addOptions(mentionOptions(interaction, s).map((o) => ({ label: o.label, value: o.value, default: o.value === s.mention })))
        )
    );
  }
  return modal;
}

/** Opciones del formulario: @everyone y @here solo si el Caller tiene el permiso; el rol, si hay uno elegido. */
function mentionOptions(interaction: Interaction, s: AlertSettings): Array<{ label: string; value: AlertMention }> {
  const out: Array<{ label: string; value: AlertMention }> = [];
  const role = s.roleId ? interaction.guild?.roles.cache.get(s.roleId) : undefined;
  if (role) out.push({ label: `@${role.name}`.slice(0, 100), value: 'role' });
  if (canMentionEveryone(interaction) || s.mention === 'everyone') out.push({ label: '@everyone', value: 'everyone' });
  if (canMentionEveryone(interaction) || s.mention === 'here') out.push({ label: '@here', value: 'here' });
  out.push({ label: 'Sin mención', value: 'none' });
  return out;
}

async function handleAlertModal(interaction: ModalSubmitInteraction, config: GuildConfig) {
  const s = alertSettings(config);
  const why = precheck(interaction, config, s);
  if (why) return interaction.reply(ephemeral(why));
  let mention = s.mention;
  if (s.allowOverride) {
    let picked: AlertMention | undefined;
    try {
      picked = interaction.fields.getStringSelectValues('target')[0] as AlertMention | undefined;
    } catch {
      // Formulario abierto antes de que un admin desactivara elegir la mención: se usa la configurada.
    }
    if (picked && ['everyone', 'here', 'role', 'none'].includes(picked)) mention = picked;
  }
  return launch(interaction, config, targetFor(interaction, mention, s.roleId), interaction.fields.getTextInputValue('msg'), undefined, 'reply');
}

/** Botones, menú y formulario de las alertas (prefijo alr_). */
export async function handleAlertInteraction(interaction: Interaction, config: GuildConfig) {
  if (interaction.isButton()) {
    if (interaction.customId === ALERT_BUTTON_ID) return handleAlertButton(interaction, config);
    if (interaction.customId.startsWith(ALERT_PRESET_PREFIX)) return handlePresetButton(interaction, config, interaction.customId.slice(ALERT_PRESET_PREFIX.length));
  }
  if (interaction.isStringSelectMenu() && interaction.customId === PICK_ID) return handlePick(interaction, config);
  if (interaction.isModalSubmit() && interaction.customId === MODAL_ID) return handleAlertModal(interaction, config);
}

export function isAlertInteraction(customId: string): boolean {
  return customId.startsWith('alr_');
}
