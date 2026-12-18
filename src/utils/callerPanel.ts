/**
 * Panel fijo de Callers (/panel-ping) personalizable desde el panel web: textos, botones y qué se
 * muestra (gratis); color, imagen y emojis de los botones (Premium). Lleva la cuenta de los
 * mensajes publicados para actualizarlos al guardar los cambios.
 */
import type { CallerPanelSettings, GuildConfig } from '../types/ping';
import { fromTier, getLimits } from './plans';

export const DEFAULT_PANEL_DESCRIPTION = [
  'Arma un ping con roster por roles, aviso al rol del contenido, voz temporal e hilo de builds.',
  '',
  '**1.** Pulsa **Crear ping**',
  '**2.** Elige contenido, hora de salida (UTC) y canal',
  '**3.** Pulsa **Publicar** y la gente se anota en su rol',
].join('\n');

export const DEFAULT_CALLER_PANEL: CallerPanelSettings = {
  title: '⚔️ ¿Qué sale hoy?',
  description: DEFAULT_PANEL_DESCRIPTION,
  showContents: true,
  createLabel: 'Crear ping',
  alertLabel: 'Alerta',
  showAlertButton: true,
  showPanelLink: true,
};

/** Paneles publicados que se recuerdan para actualizarlos (los más recientes). */
export const MAX_TRACKED_PANELS = 10;

/** Campos que solo se aplican con Premium. */
export const PREMIUM_PANEL_FIELDS = ['color', 'imageUrl', 'createEmoji', 'alertEmoji'] as const;

export const DEFAULT_CALLER_PANEL_PT: Pick<CallerPanelSettings, 'title' | 'description' | 'createLabel' | 'alertLabel'> = {
  title: '⚔️ O que sai hoje?',
  description: [
    'Monte um ping com roster por função, aviso ao cargo do conteúdo, voz temporária e tópico de builds.',
    '',
    '**1.** Clique em **Criar ping**',
    '**2.** Escolha o conteúdo, a hora de saída (UTC) e o canal',
    '**3.** Clique em **Publicar** e a galera entra na sua função',
  ].join('\n'),
  createLabel: 'Criar ping',
  alertLabel: 'Alerta',
};

export function callerPanelSettings(config: GuildConfig): CallerPanelSettings {
  return { ...DEFAULT_CALLER_PANEL, ...config.callerPanel };
}

/** Textos con los que se dibuja: en portugués, los que siguen siendo los de por defecto se traducen. */
function localizedPanel(config: GuildConfig, s: CallerPanelSettings): CallerPanelSettings {
  if (config.language !== 'pt') return s;
  const out = { ...s };
  for (const k of ['title', 'description', 'createLabel', 'alertLabel'] as const) {
    if (out[k] === DEFAULT_CALLER_PANEL[k]) out[k] = DEFAULT_CALLER_PANEL_PT[k];
  }
  return out;
}

/**
 * Ajustes con los que se dibuja el panel: los Premium solo cuentan si el servidor lo es. Se
 * guardan aunque venza el plan, para que vuelvan solos si se renueva.
 */
export function effectiveCallerPanel(config: GuildConfig): CallerPanelSettings {
  const s = localizedPanel(config, callerPanelSettings(config));
  if (getLimits(config).callerPanelPro) return s;
  const out = { ...s };
  for (const k of PREMIUM_PANEL_FIELDS) delete out[k];
  return out;
}

export type CallerPanelPatch = Partial<Omit<CallerPanelSettings, 'posted' | (typeof PREMIUM_PANEL_FIELDS)[number]>> & {
  color?: string | null;
  imageUrl?: string | null;
  createEmoji?: string | null;
  alertEmoji?: string | null;
};

export class CallerPanelError extends Error {
  constructor(public status: number, message: string) {
    super(message);
  }
}

/** Aplica los cambios del panel web. Cambiar un campo Premium sin Premium da 403. */
export function updateCallerPanel(config: GuildConfig, patch: CallerPanelPatch): CallerPanelSettings {
  const current = callerPanelSettings(config);
  const pro = getLimits(config).callerPanelPro;
  const next: CallerPanelSettings = { ...current };
  for (const k of ['title', 'description', 'createLabel', 'alertLabel'] as const) {
    if (patch[k] !== undefined) next[k] = patch[k]!.trim() || DEFAULT_CALLER_PANEL[k];
  }
  for (const k of ['showContents', 'showAlertButton', 'showPanelLink'] as const) {
    if (patch[k] !== undefined) next[k] = patch[k]!;
  }
  for (const k of PREMIUM_PANEL_FIELDS) {
    if (patch[k] === undefined) continue;
    const value = patch[k]?.trim() || undefined;
    if (value === current[k]) continue;
    if (!pro) throw new CallerPanelError(403, `El color, la imagen y los emojis del panel están disponibles ${fromTier('callerPanelPro')}`);
    next[k] = value;
  }
  config.callerPanel = next;
  return next;
}

/** Recuerda un panel recién publicado (los más recientes primero, sin duplicados). */
export function trackCallerPanel(config: GuildConfig, channelId: string, messageId: string): void {
  const s = callerPanelSettings(config);
  const posted = [{ channelId, messageId }, ...(s.posted ?? []).filter((p) => p.messageId !== messageId)].slice(0, MAX_TRACKED_PANELS);
  config.callerPanel = { ...s, posted };
}

export function untrackCallerPanel(config: GuildConfig, messageId: string): boolean {
  const s = callerPanelSettings(config);
  const posted = (s.posted ?? []).filter((p) => p.messageId !== messageId);
  const changed = posted.length !== (s.posted ?? []).length;
  config.callerPanel = { ...s, posted };
  return changed;
}
