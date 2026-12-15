/**
 * Alertas rápidas: ajustes por servidor, plantillas y límites de uso. Las lanzan /alerta, las
 * plantillas del panel fijo de Callers y su botón 🚨 (handlers/alertHandler.ts), y se configuran en
 * el panel web (pestaña Alertas).
 */
import type { AlertMention, AlertPreset, AlertSettings, GuildConfig } from '../types/ping';
import { getLimits } from './plans';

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

export function alertSettings(config: GuildConfig): AlertSettings {
  return { ...DEFAULT_ALERTS, ...config.alerts };
}

/** Plantillas que se pueden usar con el plan actual (si baja el plan, las sobrantes se guardan pero no salen). */
export function usablePresets(config: GuildConfig): AlertPreset[] {
  return alertSettings(config).presets.slice(0, getLimits(config).maxAlertPresets);
}

export type AlertPresetInput = Omit<AlertPreset, 'id' | 'emoji' | 'roleId'> & { id?: string | null; emoji?: string | null; roleId?: string | null };

export class AlertSettingsError extends Error {
  constructor(public status: number, message: string) {
    super(message);
  }
}

/** Aplica un cambio parcial desde el panel (null quita el rol). Los números se recortan a su rango. */
export function updateAlertSettings(
  config: GuildConfig,
  patch: Partial<Omit<AlertSettings, 'roleId' | 'launcherRoleId' | 'presets'>> & {
    roleId?: string | null;
    launcherRoleId?: string | null;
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
  if (patch.presets !== undefined) {
    const max = getLimits(config).maxAlertPresets;
    // Si bajó el plan, las que sobran se pueden conservar (no se usan), pero no añadir más.
    if (patch.presets.length > max && patch.presets.length > next.presets.length) {
      throw new AlertSettingsError(403, `Tu plan permite ${max} alertas guardadas`);
    }
    const used = new Set<string>();
    next.presets = patch.presets.map((p) => {
      let id = p.id && /^[a-z0-9]{4,16}$/.test(p.id) && !used.has(p.id) ? p.id : newPresetId();
      while (used.has(id)) id = newPresetId();
      used.add(id);
      const mention = p.mention === 'role' && !p.roleId ? 'none' : p.mention;
      return {
        id,
        label: p.label.trim() || p.message.trim().slice(0, 40) || 'Alerta',
        message: p.message.trim(),
        mention,
        ...(p.emoji?.trim() ? { emoji: p.emoji.trim() } : {}),
        ...(mention === 'role' && p.roleId ? { roleId: p.roleId } : {}),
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
