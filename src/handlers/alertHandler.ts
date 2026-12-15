/**
 * /alerta: aviso rápido en el canal ("@everyone gente de TG", "@here 7.3 gankers") sin armar un ping.
 * Lo usan los Callers. El bot nunca amplía lo que el Caller ya puede hacer en Discord: @everyone,
 * @here y los roles no mencionables exigen que tenga "Mencionar @everyone".
 */
import { ChatInputCommandInteraction, MessageFlags, MessageMentionOptions, PermissionFlagsBits } from 'discord.js';
import type { GuildConfig } from '../types/ping';
import { canCreatePings, canMentionEveryone } from '../utils/permissions';
import { cleanUserText, clearCooldown, COOLDOWNS, takeCooldown } from '../utils/security';

export type AlertTarget = { kind: 'everyone' } | { kind: 'here' } | { kind: 'role'; id: string; mentionable: boolean };

/** Texto y menciones permitidas de la alerta: Discord solo avisa a quien se pone aquí. */
export function buildAlert(target: AlertTarget, message: string): { content: string; allowedMentions: MessageMentionOptions } {
  if (target.kind === 'role') return { content: `🚨 <@&${target.id}> ${message}`, allowedMentions: { roles: [target.id] } };
  return { content: `🚨 @${target.kind} ${message}`, allowedMentions: { parse: ['everyone'] } };
}

/** Motivo por el que el Caller no puede lanzar esa alerta, o null si puede. */
export function alertDenied(target: AlertTarget, callerCanMentionEveryone: boolean, botCanMentionEveryone: boolean): string | null {
  const needsEveryone = target.kind !== 'role' || !target.mentionable;
  if (!needsEveryone) return null;
  if (!callerCanMentionEveryone) {
    return target.kind === 'role'
      ? '⛔ Ese rol no es mencionable y no tienes el permiso **Mencionar @everyone, @here y todos los roles**.'
      : `⛔ Para avisar con @${target.kind} necesitas el permiso **Mencionar @everyone, @here y todos los roles** en Discord. Puedes mencionar a un rol mencionable con la opción \`rol\`.`;
  }
  if (!botCanMentionEveryone) {
    return '❌ Me falta el permiso **Mencionar @everyone, @here y todos los roles** en este canal: la alerta saldría sin avisar a nadie.';
  }
  return null;
}

export async function handleAlertCommand(interaction: ChatInputCommandInteraction, config: GuildConfig) {
  const deny = (content: string) => interaction.reply({ content, flags: MessageFlags.Ephemeral });
  if (!canCreatePings(interaction, config)) return deny('⛔ Solo los Callers (o admins) pueden lanzar alertas en este servidor.');

  const message = cleanUserText(interaction.options.getString('mensaje', true), 1500);
  if (!message) return deny('⚠️ Escribe qué pasa en `mensaje`.');

  const role = interaction.options.getRole('rol');
  const kind = interaction.options.getString('aviso') === 'here' ? 'here' : 'everyone';
  // Elegir el rol @everyone en `rol` es lo mismo que avisar con @everyone.
  const target: AlertTarget =
    role && role.id !== interaction.guildId ? { kind: 'role', id: role.id, mentionable: Boolean(role.mentionable) } : { kind };

  const why = alertDenied(
    target,
    canMentionEveryone(interaction),
    Boolean(interaction.appPermissions?.has(PermissionFlagsBits.MentionEveryone))
  );
  if (why) return deny(why);

  const key = `alert:${config.guildId}:${interaction.user.id}`;
  const wait = takeCooldown(key, COOLDOWNS.alert);
  if (wait > 0) return deny(`⏳ Acabas de lanzar una alerta. Espera ${wait} s.`);

  try {
    await interaction.reply(buildAlert(target, message));
  } catch (err) {
    clearCooldown(key);
    throw err;
  }
}
