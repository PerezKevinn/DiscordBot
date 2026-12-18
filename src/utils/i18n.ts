/**
 * Idioma de las respuestas del bot en un servidor: español (por defecto) o portugués.
 *
 * Cada texto lleva sus dos versiones al lado, con t(lang, 'español', 'português'), para que al
 * cambiar uno se vea el otro. Los comandos se traducen aparte (commands/localizations.ts) y el
 * panel web y la web tienen sus propios archivos de idioma.
 *
 * Lo que escribe el servidor (contenidos, roles, textos del panel de Callers) no se traduce.
 */
export type Lang = 'es' | 'pt';
export const LANGS: readonly Lang[] = ['es', 'pt'];

export const LANG_NAMES: Record<Lang, string> = { es: '🇪🇸 Español', pt: '🇧🇷 Português' };

/** Idioma del servidor; sin elegir, español. */
export function langOf(config: { language?: Lang } | null | undefined): Lang {
  return config?.language === 'pt' ? 'pt' : 'es';
}

/** Elige el texto del idioma. */
export function t(lang: Lang, es: string, pt: string): string {
  return lang === 'pt' ? pt : es;
}

/** Idioma que corresponde a un locale de Discord ("pt-BR" -> pt), o undefined si no hay traducción. */
export function langFromLocale(locale: string | null | undefined): Lang | undefined {
  const l = (locale ?? '').toLowerCase();
  if (l.startsWith('pt')) return 'pt';
  if (l.startsWith('es')) return 'es';
  return undefined;
}

/** Locale para formatear números. */
export function numberLocale(lang: Lang): string {
  return lang === 'pt' ? 'pt-BR' : 'es-ES';
}
