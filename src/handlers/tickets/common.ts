/**
 * Piezas comunes de los tickets: errores, ajustes, permisos del staff y carga de un ticket.
 */
import {
  ButtonInteraction,
  ButtonStyle,
  ChannelType,
  ChatInputCommandInteraction,
  Client,
  Guild,
  Interaction,
  MessageFlags,
  ModalSubmitInteraction,
  PermissionFlagsBits,
  StringSelectMenuInteraction,
  TextChannel,
  ThreadChannel,
} from 'discord.js';
import { GuildConfig, TicketPanel, TicketSettings, TicketType } from '../../types/ping';
import { isGuildManager } from '../../utils/permissions';
import { getLimits } from '../../utils/plans';
import { dangerousRoleText, isDangerousRole } from '../../utils/roleSafety';
import { defaultTicketSettings, getTicket, Ticket, ticketNumber } from '../../utils/tickets';

export type TicketChannel = TextChannel | ThreadChannel;

/** Error con un mensaje apto para mostrar al usuario tal cual. */
export class TicketError extends Error {}

export const BUTTON_STYLE: Record<TicketType['buttonStyle'], ButtonStyle> = {
  primary: ButtonStyle.Primary,
  secondary: ButtonStyle.Secondary,
  success: ButtonStyle.Success,
  danger: ButtonStyle.Danger,
};

/** Preguntas como máximo por tipo: Discord admite 5 campos por formulario y el reclutamiento usa 2. */
export const MAX_QUESTIONS = 5;
export const MAX_RECRUIT_QUESTIONS = 3;

/** Ajustes de tickets del servidor (los valores por defecto si nunca se configuraron). */
export function ticketSettings(config: GuildConfig): TicketSettings {
  return config.tickets ?? defaultTicketSettings();
}

/**
 * Tipos y paneles que se pueden usar con el plan actual: los primeros de cada lista. Los sobrantes se
 * guardan, pero no abren tickets nuevos ni se publican. Los tickets ya abiertos siguen funcionando.
 */
export function usableTicketTypes(config: GuildConfig): TicketType[] {
  return ticketSettings(config).types.slice(0, getLimits(config).maxTicketTypes);
}
export function usableTicketPanels(config: GuildConfig): TicketPanel[] {
  return ticketSettings(config).panels.slice(0, getLimits(config).maxTicketPanels);
}

// Permisos del aspirante y el staff dentro de un canal de ticket.
export const MEMBER_ALLOW = [
  PermissionFlagsBits.ViewChannel,
  PermissionFlagsBits.SendMessages,
  PermissionFlagsBits.ReadMessageHistory,
  PermissionFlagsBits.AttachFiles,
  PermissionFlagsBits.EmbedLinks,
];

// ---------- Permisos ----------

function memberRoleIds(interaction: Interaction): string[] {
  const roles = interaction.member?.roles;
  if (!roles) return [];
  return Array.isArray(roles) ? roles : [...roles.cache.keys()];
}

/** Staff del ticket: quien tiene uno de sus roles de staff o Gestionar servidor. */
function isStaff(interaction: Interaction, type: TicketType | undefined): boolean {
  if (isGuildManager(interaction)) return true;
  if (!type) return false;
  const roles = memberRoleIds(interaction);
  return type.staffRoleIds.some((r) => roles.includes(r));
}

/**
 * Problemas de permisos del bot para los tickets configurados, en texto para el panel. Lista vacía
 * si está todo bien.
 */
export function ticketPermissionIssues(guild: Guild, settings: TicketSettings): string[] {
  const me = guild.members.me;
  if (!me) return [];
  const issues: string[] = [];
  const need = (flag: bigint, label: string, why: string) => {
    if (!me.permissions.has(flag)) issues.push(`Falta el permiso **${label}**: ${why}.`);
  };
  if (settings.types.some((t) => t.mode === 'channel')) {
    need(PermissionFlagsBits.ManageChannels, 'Gestionar canales', 'para crear los canales de los tickets');
    need(PermissionFlagsBits.ManageRoles, 'Gestionar roles', 'para dar acceso al aspirante y cerrar el canal');
  }
  if (settings.types.some((t) => t.mode === 'thread')) {
    need(PermissionFlagsBits.CreatePrivateThreads, 'Crear hilos privados', 'para los tickets en hilo');
    need(PermissionFlagsBits.ManageThreads, 'Gestionar hilos', 'para cerrar los hilos');
  }
  const recruit = settings.types.filter((t) => t.recruitment);
  if (recruit.some((t) => t.acceptRoleIds.length > 0 || t.removeRoleIds.length > 0)) {
    need(PermissionFlagsBits.ManageRoles, 'Gestionar roles', 'para dar los roles al aceptar');
    const top = me.roles.highest.position;
    const high = new Set<string>();
    for (const t of recruit) {
      for (const id of [...t.acceptRoleIds, ...t.removeRoleIds]) {
        const role = guild.roles.cache.get(id);
        if (role && role.position >= top) high.add(role.name);
        if (role && t.acceptRoleIds.includes(id) && isDangerousRole(role)) issues.push(dangerousRoleText(role.name));
      }
    }
    if (high.size > 0) issues.push(`Mi rol está por debajo de **${[...high].join(', ')}**: súbelo en Ajustes del servidor > Roles para poder darlos.`);
  }
  if (recruit.some((t) => t.setNickname)) need(PermissionFlagsBits.ManageNicknames, 'Gestionar apodos', 'para poner el nombre del personaje');
  if (settings.logChannelId) {
    const log = guild.channels.cache.get(settings.logChannelId);
    const perms = log && me && log.permissionsFor(me);
    if (!perms || !perms.has([PermissionFlagsBits.ViewChannel, PermissionFlagsBits.SendMessages, PermissionFlagsBits.AttachFiles])) {
      issues.push('No puedo enviar mensajes con archivos en el canal de registro.');
    }
  }
  return [...new Set(issues)];
}

export async function replyError(interaction: ButtonInteraction | StringSelectMenuInteraction | ModalSubmitInteraction | ChatInputCommandInteraction, text: string) {
  const content = `⚠️ ${text}`;
  if (interaction.deferred || interaction.replied) await interaction.followUp({ content, flags: MessageFlags.Ephemeral }).catch(() => null);
  else await interaction.reply({ content, flags: MessageFlags.Ephemeral }).catch(() => null);
}

// Ticket y tipo a partir del id, comprobando que existe y que quien pulsa puede tocarlo.
export function loadTicket(
  interaction: Interaction,
  config: GuildConfig,
  ticketId: string,
  who: 'staff' | 'owner-or-staff'
): { ticket: Ticket; type: TicketType | undefined } {
  const ticket = getTicket(config.guildId, ticketId);
  if (!ticket) throw new TicketError('Este ticket ya no está registrado.');
  const type = ticketSettings(config).types.find((t) => t.id === ticket.typeId);
  const staff = isStaff(interaction, type);
  if (who === 'staff' && !staff) throw new TicketError('Solo el staff del ticket puede hacer esto.');
  if (who === 'owner-or-staff' && !staff && interaction.user.id !== ticket.userId) throw new TicketError('Solo el autor del ticket o el staff pueden hacer esto.');
  return { ticket, type };
}

export async function ticketChannel(client: Client, ticket: Ticket): Promise<TicketChannel | null> {
  const ch = await client.channels.fetch(ticket.channelId).catch(() => null);
  if (ch && (ch.type === ChannelType.GuildText || ch.type === ChannelType.PrivateThread)) return ch as TicketChannel;
  return null;
}


/**
 * Nombre del canal o hilo del ticket: el personaje de Albion en los de reclutamiento
 * ("deischl-0011") y el tipo en los demás ("soporte-0012"). Cerrado lleva delante "cerrado-".
 */
export function ticketChannelName(ticket: Pick<Ticket, 'number' | 'typeName' | 'albion'>, closed = false): string {
  const base = ticket.albion?.name || ticket.typeName;
  const slug = base.toLowerCase().normalize('NFD').replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 20) || 'ticket';
  return `${closed ? 'cerrado-' : ''}${slug}-${ticketNumber(ticket.number)}`;
}
