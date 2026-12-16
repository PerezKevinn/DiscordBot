/**
 * Alertas rápidas: ajustes por servidor, plantillas y límites de uso. Las lanzan /alerta, las
 * plantillas del panel fijo de Callers y su botón 🚨 (handlers/alertHandler.ts), y se configuran en
 * el panel web (pestaña Alertas).
 */
import { ChannelType, PermissionFlagsBits } from 'discord.js';
import type { AlertMention, AlertPreset, AlertSettings, GuildConfig } from '../types/ping';
import { fromTier, getLimits } from './plans';

export const DEFAULT_ALERTS: AlertSettings = {
  enabled: true,
  mention: 'everyone',
  allowOverride: true,
  cooldownSeconds: 30,
  maxPerHour: 0,
  serverCooldownSeconds: 0,
  presets: [],
  presetButtons: true,
  allowCustom: true,
};
/** Plantillas que se muestran como botones en el panel de Callers (una fila de Discord). */
export const PANEL_PRESET_BUTTONS = 5;
export const MAX_ALERT_COOLDOWN = 3600;
export const MAX_ALERTS_PER_HOUR = 60;
const HOUR = 3_600_000;

const SNOWFLAKE = /^\d{15,25}$/;
const validChannel = (id: unknown): id is string => typeof id === 'string' && SNOWFLAKE.test(id);

/**
 * Ajustes de alertas con los valores por defecto. Los servidores guardados antes de existir los
 * canales de alertas no tienen channelId (ni general ni por tipo) y siguen publicando donde se
 * lanzan; un valor que no sea un id válido se descarta en vez de romper la alerta.
 */
export function alertSettings(config: GuildConfig): AlertSettings {
  const s: AlertSettings = { ...DEFAULT_ALERTS, ...config.alerts };
  if (s.channelId !== undefined && !validChannel(s.channelId)) delete s.channelId;
  if (s.presets.some((p) => p.channelId !== undefined && !validChannel(p.channelId))) {
    s.presets = s.presets.map(({ channelId, ...p }) => (validChannel(channelId) ? { ...p, channelId } : p));
  }
  return s;
}

/**
 * Canales donde publicar una alerta, de más a menos preferido: el de su tipo (si el plan lo
 * permite) y el general. Vacío = en el canal donde se lanza, como siempre. Los mensajes propios
 * (sin plantilla) solo usan el general.
 */
export function alertChannelChain(config: GuildConfig, preset?: AlertPreset | null): string[] {
  const s = alertSettings(config);
  const own = preset ? s.presets.find((p) => p.id === preset.id)?.channelId ?? preset.channelId : undefined;
  const chain: string[] = [];
  if (own && validChannel(own) && getLimits(config).alertTypeChannels) chain.push(own);
  if (s.channelId && !chain.includes(s.channelId)) chain.push(s.channelId);
  return chain;
}

/** Problema que impide publicar alertas en un canal. */
export type AlertChannelProblem = 'missing' | 'type' | 'view' | 'send' | 'embed' | 'mention';

/** Lo mínimo de un canal de discord.js que hace falta para revisarlo (así se puede probar sin Discord). */
export interface AlertChannelLike {
  name?: string;
  type: ChannelType;
  permissionsFor(member: never): { has(perm: bigint): boolean } | null;
}

/**
 * Revisa si el bot puede publicar alertas en un canal: que exista, que sea de texto o de anuncios y
 * que tenga Ver canal, Enviar mensajes, Insertar enlaces y, si la alerta menciona a @everyone, @here
 * o a un rol no mencionable, Mencionar a todos. Sin miembro del bot (caché incompleta) no se
 * revisan los permisos.
 */
export function alertChannelProblem(channel: AlertChannelLike | null | undefined, me: unknown, needsEveryone: boolean): AlertChannelProblem | null {
  if (!channel) return 'missing';
  if (channel.type !== ChannelType.GuildText && channel.type !== ChannelType.GuildAnnouncement) return 'type';
  if (!me) return null;
  const perms = channel.permissionsFor(me as never);
  if (!perms?.has(PermissionFlagsBits.ViewChannel)) return 'view';
  if (!perms.has(PermissionFlagsBits.SendMessages)) return 'send';
  if (!perms.has(PermissionFlagsBits.EmbedLinks)) return 'embed';
  if (needsEveryone && !perms.has(PermissionFlagsBits.MentionEveryone)) return 'mention';
  return null;
}

/** Mensaje de un problema de canal para la API (el panel lo traduce con tServer). */
export function alertChannelProblemText(problem: AlertChannelProblem, channelName: string | undefined, presetLabel?: string): string {
  const ch = channelName ? `#${channelName}` : 'ese canal';
  const where = presetLabel ? ` (alerta «${presetLabel}»)` : ' (canal general de alertas)';
  const text: Record<AlertChannelProblem, string> = {
    missing: 'El canal de alertas ya no existe',
    type: `${ch} no es un canal de texto ni de anuncios`,
    view: `No puedo ver ${ch}`,
    send: `No puedo enviar mensajes en ${ch}`,
    embed: `Me falta el permiso Insertar enlaces en ${ch}`,
    mention: `Me falta el permiso Mencionar @everyone en ${ch}`,
  };
  return text[problem] + where;
}

/** Si una mención exige el permiso Mencionar a todos (@everyone, @here o un rol no mencionable). */
export function mentionNeedsEveryone(mention: AlertMention, roleMentionable: boolean | undefined): boolean {
  if (mention === 'everyone' || mention === 'here') return true;
  return mention === 'role' && roleMentionable === false;
}

/** Lo mínimo de un servidor de discord.js para revisar los canales de alertas. */
export interface AlertGuildLike {
  channels: { cache: { get(id: string): AlertChannelLike | undefined } };
  roles: { cache: { get(id: string): { mentionable: boolean } | undefined } };
  members: { me: unknown };
}

export interface AlertChannelIssue {
  /** Plantilla del canal por tipo, o null para el canal general. */
  presetId: string | null;
  channelId: string;
  problem: AlertChannelProblem;
}

/**
 * Problemas de los canales de alertas configurados, para avisar en el panel (los permisos pueden
 * cambiar después de guardar). El general necesita Mencionar a todos si la mención por defecto o
 * alguna plantilla que sale por él lo exige.
 */
export function alertChannelIssues(guild: AlertGuildLike, config: GuildConfig): AlertChannelIssue[] {
  const s = alertSettings(config);
  const typeChannels = getLimits(config).alertTypeChannels;
  const needs = (mention: AlertMention, roleId?: string) => mentionNeedsEveryone(mention, roleId ? guild.roles.cache.get(roleId)?.mentionable : undefined);
  const issues: AlertChannelIssue[] = [];
  let generalNeedsEveryone = s.allowCustom && needs(s.mention, s.roleId);
  for (const p of usablePresets(config)) {
    if (p.channelId && typeChannels) {
      const problem = alertChannelProblem(guild.channels.cache.get(p.channelId), guild.members.me, needs(p.mention, p.roleId));
      if (problem) issues.push({ presetId: p.id, channelId: p.channelId, problem });
    } else if (needs(p.mention, p.roleId)) {
      generalNeedsEveryone = true;
    }
  }
  if (s.channelId) {
    const problem = alertChannelProblem(guild.channels.cache.get(s.channelId), guild.members.me, generalNeedsEveryone);
    if (problem) issues.unshift({ presetId: null, channelId: s.channelId, problem });
  }
  return issues;
}

/** Plantillas que se pueden usar con el plan actual (si baja el plan, las sobrantes se guardan pero no salen). */
export function usablePresets(config: GuildConfig): AlertPreset[] {
  return alertSettings(config).presets.slice(0, getLimits(config).maxAlertPresets);
}

export type AlertPresetInput = Omit<AlertPreset, 'id' | 'emoji' | 'roleId' | 'channelId'> & {
  id?: string | null;
  emoji?: string | null;
  roleId?: string | null;
  /** undefined conserva el canal que tuviera la plantilla (paneles abiertos antes de esta opción); null lo quita. */
  channelId?: string | null;
};

export class AlertSettingsError extends Error {
  constructor(public status: number, message: string) {
    super(message);
  }
}

/** Aplica un cambio parcial desde el panel (null quita el rol). Los números se recortan a su rango. */
export function updateAlertSettings(
  config: GuildConfig,
  patch: Partial<Omit<AlertSettings, 'roleId' | 'launcherRoleId' | 'presets' | 'channelId'>> & {
    roleId?: string | null;
    launcherRoleId?: string | null;
    /** Canal general de alertas; null vuelve a publicar donde se lanzan. */
    channelId?: string | null;
    presets?: AlertPresetInput[];
  }
): AlertSettings {
  const next: AlertSettings = { ...alertSettings(config) };
  if (patch.enabled !== undefined) next.enabled = patch.enabled;
  if (patch.mention !== undefined) next.mention = patch.mention;
  if (patch.allowOverride !== undefined) next.allowOverride = patch.allowOverride;
  if (patch.cooldownSeconds !== undefined) next.cooldownSeconds = clamp(patch.cooldownSeconds, 0, MAX_ALERT_COOLDOWN);
  if (patch.maxPerHour !== undefined) next.maxPerHour = clamp(patch.maxPerHour, 0, MAX_ALERTS_PER_HOUR);
  if (patch.roleId !== undefined) next.roleId = patch.roleId ?? undefined;
  if (patch.launcherRoleId !== undefined) next.launcherRoleId = patch.launcherRoleId ?? undefined;
  if (patch.serverCooldownSeconds !== undefined) next.serverCooldownSeconds = clamp(patch.serverCooldownSeconds, 0, MAX_ALERT_COOLDOWN);
  if (patch.presetButtons !== undefined) next.presetButtons = patch.presetButtons;
  if (patch.allowCustom !== undefined) next.allowCustom = patch.allowCustom;
  if (patch.channelId !== undefined) {
    if (patch.channelId) next.channelId = patch.channelId;
    else delete next.channelId;
  }
  if (patch.presets !== undefined) {
    const max = getLimits(config).maxAlertPresets;
    // Si bajó el plan, las que sobran se pueden conservar (no se usan), pero no añadir más.
    if (patch.presets.length > max && patch.presets.length > next.presets.length) {
      throw new AlertSettingsError(403, `Tu plan permite ${max} alertas guardadas`);
    }
    const used = new Set<string>();
    const before = new Map(next.presets.map((p) => [p.id, p]));
    const typeChannels = getLimits(config).alertTypeChannels;
    next.presets = patch.presets.map((p) => {
      let id = p.id && /^[a-z0-9]{4,16}$/.test(p.id) && !used.has(p.id) ? p.id : newPresetId();
      while (used.has(id)) id = newPresetId();
      used.add(id);
      const mention = p.mention === 'role' && !p.roleId ? 'none' : p.mention;
      const oldChannel = p.id ? before.get(p.id)?.channelId : undefined;
      const channelId = p.channelId === undefined ? oldChannel : p.channelId ?? undefined;
      // Si bajó el plan, el canal que ya tenía se conserva (no se usa), pero no se puede poner otro.
      if (channelId && channelId !== oldChannel && !typeChannels) {
        throw new AlertSettingsError(403, `El canal por tipo de alerta está disponible ${fromTier('alertTypeChannels')}`);
      }
      return {
        id,
        label: p.label.trim() || p.message.trim().slice(0, 40) || 'Alerta',
        message: p.message.trim(),
        mention,
        ...(p.emoji?.trim() ? { emoji: p.emoji.trim() } : {}),
        ...(mention === 'role' && p.roleId ? { roleId: p.roleId } : {}),
        ...(channelId ? { channelId } : {}),
      };
    });
  }
  // Mencionar a un rol sin rol elegido sería no mencionar a nadie sin decirlo.
  if (next.mention === 'role' && !next.roleId) next.mention = 'none';
  config.alerts = next;
  return next;
}

const clamp = (n: number, min: number, max: number) => Math.min(max, Math.max(min, Math.round(n)));
const newPresetId = () => Math.random().toString(36).slice(2, 10).padEnd(6, '0');

/** Etiqueta corta de una mención, para el modal y los mensajes. */
export function alertMentionLabel(mention: AlertMention, roleName?: string): string {
  if (mention === 'everyone') return '@everyone';
  if (mention === 'here') return '@here';
  if (mention === 'role') return roleName ? `@${roleName}` : 'Rol';
  return 'Sin mención';
}

// Alertas recientes por servidor, para el máximo por hora. En memoria: un reinicio lo pone a cero.
const recent = new Map<string, number[]>();

/** Segundos que faltan para poder lanzar otra alerta en el servidor (0 = puede). No la registra. */
export function hourlyWait(guildId: string, maxPerHour: number, now = Date.now()): number {
  if (maxPerHour <= 0) return 0;
  const list = (recent.get(guildId) ?? []).filter((t) => now - t < HOUR);
  recent.set(guildId, list);
  if (list.length < maxPerHour) return 0;
  return Math.ceil((list[0] + HOUR - now) / 1000);
}

export function recordAlert(guildId: string, now = Date.now()): void {
  lastInGuild.set(guildId, now);
  const list = (recent.get(guildId) ?? []).filter((t) => now - t < HOUR);
  list.push(now);
  recent.set(guildId, list);
}

// Última alerta de cada servidor, para la espera entre alertas de todo el servidor.
const lastInGuild = new Map<string, number>();

/** Segundos que faltan para la siguiente alerta del servidor (0 = puede). No la registra. */
export function serverWait(guildId: string, cooldownSeconds: number, now = Date.now()): number {
  if (cooldownSeconds <= 0) return 0;
  const last = lastInGuild.get(guildId) ?? 0;
  return Math.max(0, Math.ceil((last + cooldownSeconds * 1000 - now) / 1000));
}

/** Solo para los tests. */
export function resetAlertQuota(): void {
  recent.clear();
  lastInGuild.clear();
}
