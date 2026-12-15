/**
 * Alertas rápidas ("@everyone gente de TG") sin armar un ping: /alerta y el botón 🚨 del panel
 * fijo de Callers (/panel-ping), que abre un modal. A quién se menciona, quién puede lanzarlas,
 * la espera entre alertas y el máximo por hora se configuran en el panel web (Ajustes).
 * El bot nunca amplía lo que el Caller ya puede hacer en Discord: @everyone, @here y los roles no
 * mencionables exigen que tenga "Mencionar @everyone".
 */
import {
  ButtonInteraction,
  ChatInputCommandInteraction,
  Interaction,
  LabelBuilder,
  MessageFlags,
  MessageMentionOptions,
  ModalBuilder,
  ModalSubmitInteraction,
  PermissionFlagsBits,
  StringSelectMenuBuilder,
  TextInputBuilder,
  TextInputStyle,
} from 'discord.js';
import type { AlertMention, AlertSettings, GuildConfig } from '../types/ping';
import { alertMentionLabel, alertSettings, hourlyWait, recordAlert } from '../utils/guildAlerts';
import { canCreatePings, canMentionEveryone, isGuildManager, memberRoleIds } from '../utils/permissions';
import { ALERT_BUTTON_ID } from '../utils/panelBuilder';
import { cleanUserText, clearCooldown, peekCooldown, takeCooldown } from '../utils/security';

const MODAL_ID = 'alr_modal';

export type AlertTarget = { kind: 'everyone' } | { kind: 'here' } | { kind: 'none' } | { kind: 'role'; id: string; mentionable: boolean };

/** Texto y menciones permitidas de la alerta: Discord solo avisa a quien se pone aquí. */
export function buildAlert(target: AlertTarget, message: string): { content: string; allowedMentions: MessageMentionOptions } {
  if (target.kind === 'role') return { content: `🚨 <@&${target.id}> ${message}`, allowedMentions: { roles: [target.id] } };
  if (target.kind === 'none') return { content: `🚨 ${message}`, allowedMentions: { parse: [] } };
  return { content: `🚨 @${target.kind} ${message}`, allowedMentions: { parse: ['everyone'] } };
}

/** Motivo por el que el Caller no puede lanzar esa alerta, o null si puede. */
export function alertDenied(target: AlertTarget, callerCanMentionEveryone: boolean, botCanMentionEveryone: boolean): string | null {
  if (target.kind === 'none' || (target.kind === 'role' && target.mentionable)) return null;
  if (!callerCanMentionEveryone) {
    return target.kind === 'role'
      ? '⛔ Ese rol no es mencionable y no tienes el permiso **Mencionar @everyone, @here y todos los roles**.'
      : `⛔ Para avisar con @${target.kind} necesitas el permiso **Mencionar @everyone, @here y todos los roles** en Discord.`;
  }
  if (!botCanMentionEveryone) {
    return '❌ Me falta el permiso **Mencionar @everyone, @here y todos los roles** en este canal: la alerta saldría sin avisar a nadie.';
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

/** Comprueba permisos y límites y publica la alerta como respuesta a la interacción (en ese canal). */
async function launch(interaction: ChatInputCommandInteraction | ModalSubmitInteraction, config: GuildConfig, target: AlertTarget, rawMessage: string) {
  const deny = (content: string) => interaction.reply({ content, flags: MessageFlags.Ephemeral });
  const s = alertSettings(config);
  const message = cleanUserText(rawMessage, 1500);
  if (!message) return deny('⚠️ Escribe qué pasa.');

  const why = alertDenied(target, canMentionEveryone(interaction), Boolean(interaction.appPermissions?.has(PermissionFlagsBits.MentionEveryone)));
  if (why) return deny(why);

  const hourly = hourlyWait(config.guildId, s.maxPerHour);
  if (hourly > 0) {
    return deny(`⏳ Este servidor ya lanzó ${s.maxPerHour} alerta${s.maxPerHour === 1 ? '' : 's'} en la última hora. Podrás lanzar otra en ${Math.ceil(hourly / 60)} min.`);
  }
  const key = cooldownKey(config.guildId, interaction.user.id);
  if (s.cooldownSeconds > 0) {
    const wait = takeCooldown(key, s.cooldownSeconds * 1000);
    if (wait > 0) return deny(`⏳ Acabas de lanzar una alerta. Espera ${wait} s.`);
  }

  try {
    await interaction.reply(buildAlert(target, message));
    recordAlert(config.guildId);
  } catch (err) {
    clearCooldown(key);
    throw err;
  }
}

/** Primeras comprobaciones comunes: activadas y con permiso. Devuelve el motivo o null. */
function precheck(interaction: Interaction, config: GuildConfig, s: AlertSettings): string | null {
  if (!s.enabled) return '🔕 Las alertas están desactivadas en este servidor. Un admin puede activarlas en el panel web (Ajustes).';
  if (!canLaunchAlerts(interaction, config, s)) {
    return s.launcherRoleId
      ? `⛔ Solo <@&${s.launcherRoleId}> (o los admins) pueden lanzar alertas en este servidor.`
      : '⛔ Solo los Callers (o admins) pueden lanzar alertas en este servidor.';
  }
  return null;
}

export async function handleAlertCommand(interaction: ChatInputCommandInteraction, config: GuildConfig) {
  const s = alertSettings(config);
  const why = precheck(interaction, config, s);
  if (why) return interaction.reply({ content: why, flags: MessageFlags.Ephemeral, allowedMentions: { parse: [] } });

  const role = interaction.options.getRole('rol');
  const aviso = interaction.options.getString('aviso') as AlertMention | null;
  let target = targetFor(interaction, s.mention, s.roleId);
  if (role || aviso) {
    if (!s.allowOverride) {
      return interaction.reply({
        content: `⛔ En este servidor las alertas siempre mencionan a **${mentionName(interaction, s)}**. Lanza la alerta sin \`aviso\` ni \`rol\`.`,
        flags: MessageFlags.Ephemeral,
        allowedMentions: { parse: [] },
      });
    }
    // Elegir el rol @everyone en `rol` es lo mismo que avisar con @everyone.
    target = role
      ? role.id === interaction.guildId
        ? { kind: 'everyone' }
        : { kind: 'role', id: role.id, mentionable: Boolean(role.mentionable) }
      : targetFor(interaction, aviso!, s.roleId);
  }
  return launch(interaction, config, target, interaction.options.getString('mensaje', true));
}

const mentionName = (interaction: Interaction, s: AlertSettings) =>
  alertMentionLabel(s.mention, s.roleId ? interaction.guild?.roles.cache.get(s.roleId)?.name : undefined);

/** Botón 🚨 del panel de Callers: abre el modal con el mensaje (y a quién mencionar, si se permite elegir). */
export async function handleAlertButton(interaction: ButtonInteraction, config: GuildConfig) {
  const s = alertSettings(config);
  const why = precheck(interaction, config, s);
  if (why) return interaction.reply({ content: why, flags: MessageFlags.Ephemeral, allowedMentions: { parse: [] } });
  const wait = s.cooldownSeconds > 0 ? peekCooldown(cooldownKey(config.guildId, interaction.user.id)) : 0;
  if (wait > 0) return interaction.reply({ content: `⏳ Acabas de lanzar una alerta. Espera ${wait} s.`, flags: MessageFlags.Ephemeral });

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
    const options = mentionOptions(interaction, s);
    modal.addLabelComponents(
      new LabelBuilder()
        .setLabel('A quién mencionar')
        .setStringSelectMenuComponent(
          new StringSelectMenuBuilder()
            .setCustomId('target')
            .setRequired(true)
            .addOptions(options.map((o) => ({ label: o.label, value: o.value, default: o.value === s.mention })))
        )
    );
  }
  await interaction.showModal(modal);
}

/** Opciones del modal: @everyone y @here solo si el Caller tiene el permiso; el rol, si hay uno elegido. */
function mentionOptions(interaction: Interaction, s: AlertSettings): Array<{ label: string; value: AlertMention }> {
  const out: Array<{ label: string; value: AlertMention }> = [];
  const role = s.roleId ? interaction.guild?.roles.cache.get(s.roleId) : undefined;
  if (role) out.push({ label: `@${role.name}`.slice(0, 100), value: 'role' });
  if (canMentionEveryone(interaction) || s.mention === 'everyone') out.push({ label: '@everyone', value: 'everyone' });
  if (canMentionEveryone(interaction) || s.mention === 'here') out.push({ label: '@here', value: 'here' });
  out.push({ label: 'Sin mención', value: 'none' });
  return out;
}

export async function handleAlertModal(interaction: ModalSubmitInteraction, config: GuildConfig) {
  const s = alertSettings(config);
  const why = precheck(interaction, config, s);
  if (why) return interaction.reply({ content: why, flags: MessageFlags.Ephemeral, allowedMentions: { parse: [] } });
  let mention = s.mention;
  if (s.allowOverride) {
    let picked: AlertMention | undefined;
    try {
      picked = interaction.fields.getStringSelectValues('target')[0] as AlertMention | undefined;
    } catch {
      // Modal abierto antes de que un admin desactivara elegir la mención: se usa la configurada.
    }
    if (picked && ['everyone', 'here', 'role', 'none'].includes(picked)) mention = picked;
  }
  return launch(interaction, config, targetFor(interaction, mention, s.roleId), interaction.fields.getTextInputValue('msg'));
}

export function isAlertInteraction(customId: string): boolean {
  return customId === ALERT_BUTTON_ID || customId === MODAL_ID;
}
