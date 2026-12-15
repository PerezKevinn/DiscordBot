/**
 * Alertas rápidas: ajustes por servidor y límites de uso. Las lanzan /alerta y el botón 🚨 del
 * panel fijo de Callers (handlers/alertHandler.ts) y se configuran en el panel web (Ajustes).
 */
import type { AlertMention, AlertSettings, GuildConfig } from '../types/ping';

export const DEFAULT_ALERTS: AlertSettings = { enabled: true, mention: 'everyone', allowOverride: true, cooldownSeconds: 30, maxPerHour: 0 };
export const MAX_ALERT_COOLDOWN = 3600;
export const MAX_ALERTS_PER_HOUR = 60;
const HOUR = 3_600_000;

export function alertSettings(config: GuildConfig): AlertSettings {
  return { ...DEFAULT_ALERTS, ...config.alerts };
}

/** Aplica un cambio parcial desde el panel (null quita el rol). Los números se recortan a su rango. */
export function updateAlertSettings(
  config: GuildConfig,
  patch: Partial<Omit<AlertSettings, 'roleId' | 'launcherRoleId'>> & { roleId?: string | null; launcherRoleId?: string | null }
): AlertSettings {
  const next: AlertSettings = { ...alertSettings(config) };
  if (patch.enabled !== undefined) next.enabled = patch.enabled;
  if (patch.mention !== undefined) next.mention = patch.mention;
  if (patch.allowOverride !== undefined) next.allowOverride = patch.allowOverride;
  if (patch.cooldownSeconds !== undefined) next.cooldownSeconds = clamp(patch.cooldownSeconds, 0, MAX_ALERT_COOLDOWN);
  if (patch.maxPerHour !== undefined) next.maxPerHour = clamp(patch.maxPerHour, 0, MAX_ALERTS_PER_HOUR);
  if (patch.roleId !== undefined) next.roleId = patch.roleId ?? undefined;
  if (patch.launcherRoleId !== undefined) next.launcherRoleId = patch.launcherRoleId ?? undefined;
  // Mencionar a un rol sin rol elegido sería no mencionar a nadie sin decirlo.
  if (next.mention === 'role' && !next.roleId) next.mention = 'none';
  config.alerts = next;
  return next;
}

const clamp = (n: number, min: number, max: number) => Math.min(max, Math.max(min, Math.round(n)));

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
  const list = (recent.get(guildId) ?? []).filter((t) => now - t < HOUR);
  list.push(now);
  recent.set(guildId, list);
}

/** Solo para los tests. */
export function resetAlertQuota(): void {
  recent.clear();
}
