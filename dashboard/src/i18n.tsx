/**
 * Idiomas del panel: español (el texto original del código), inglés y portugués.
 *
 * - Los textos se escriben en español en el código y se pasan por t('Texto'). Los diccionarios
 *   de i18n/en.ts e i18n/pt.ts traducen cada texto; si falta uno, se muestra en español.
 * - Variables con llaves: t('Hace {n} días', { n: 3 }). La clave es el texto con las llaves.
 * - El idioma se elige con ?lang=en|pt|es en la URL (la web lo pasa al abrir el panel), con el
 *   selector de la cabecera (se guarda en localStorage) o, si no, con el idioma del navegador.
 * - Al cambiarlo se carga su diccionario y se vuelve a montar la aplicación (LangProvider usa el
 *   idioma como key). Los diccionarios van en archivos aparte para que el español no los descargue.
 */
import { createContext, ReactNode, useCallback, useContext, useEffect, useState } from 'react';

export type Lang = 'es' | 'en' | 'pt';
export const LANGS: { id: Lang; label: string; locale: string }[] = [
  { id: 'es', label: 'Español', locale: 'es' },
  { id: 'en', label: 'English', locale: 'en' },
  { id: 'pt', label: 'Português', locale: 'pt-BR' },
];

const STORAGE_KEY = 'massup-lang';
// Los diccionarios se cargan aparte (import dinámico) para no engordar el panel en español.
const DICTS: Partial<Record<Lang, Record<string, string>>> = {};
const LOADERS: Record<Exclude<Lang, 'es'>, () => Promise<Record<string, string>>> = {
  en: () => import('./i18n/en').then((m) => m.en),
  pt: () => import('./i18n/pt').then((m) => m.pt),
};

/** Carga el diccionario de un idioma si hace falta. Si falla, el panel sigue en español. */
async function loadDict(l: Lang): Promise<void> {
  if (l === 'es' || DICTS[l]) return;
  try {
    DICTS[l] = await LOADERS[l]();
  } catch {
    // Sin red o sin el archivo: t() devuelve el texto en español.
  }
}

/** Para main.tsx: espera al diccionario del idioma inicial antes de pintar el panel. */
export const ready = (): Promise<void> => loadDict(current);

const isLang = (v: unknown): v is Lang => v === 'es' || v === 'en' || v === 'pt';

function detect(): Lang {
  const fromUrl = new URLSearchParams(window.location.search).get('lang');
  if (isLang(fromUrl)) {
    try {
      localStorage.setItem(STORAGE_KEY, fromUrl);
    } catch {
      // Sin almacenamiento: solo dura esta visita.
    }
    return fromUrl;
  }
  try {
    const stored = localStorage.getItem(STORAGE_KEY);
    if (isLang(stored)) return stored;
  } catch {
    // Sin almacenamiento.
  }
  const nav = (navigator.languages?.[0] ?? navigator.language ?? 'es').toLowerCase();
  if (nav.startsWith('pt')) return 'pt';
  if (nav.startsWith('en')) return 'en';
  return 'es';
}

let current: Lang = detect();

/** Idioma activo, para código fuera de los componentes. */
export const getLang = (): Lang => current;

/** Locale para fechas y números del idioma activo ('es', 'en', 'pt-BR'). */
export const locale = (): string => LANGS.find((l) => l.id === current)!.locale;

/** Traduce un texto escrito en español y sustituye las {variables}. */
export function t(text: string, vars?: Record<string, string | number>): string {
  const out = DICTS[current]?.[text] ?? text;
  if (!vars) return out;
  return out.replace(/\{(\w+)\}/g, (m, k: string) => (k in vars ? String(vars[k]) : m));
}

/** Escapa texto para meterlo en una traducción que se muestra como HTML. */
export const esc = (s: string): string =>
  s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!);

/** Nombre de un ítem del catálogo: en español si el panel está en español, si no el oficial en inglés. */
export const itemName = (i: { name: string; en?: string }): string => (current === 'es' ? i.name : i.en || i.name);

/** Formatea un número con el separador del idioma activo. */
export const num = (n: number, opts?: Intl.NumberFormatOptions): string => n.toLocaleString(locale(), opts);

const Ctx = createContext<{ lang: Lang; setLang: (l: Lang) => Promise<void> }>({ lang: current, setLang: async () => {} });

/** Envuelve la aplicación; al cambiar de idioma la vuelve a montar para que todo se traduzca. */
export function LangProvider({ children }: { children: ReactNode }) {
  const [lang, setLangState] = useState<Lang>(current);
  useEffect(() => {
    document.documentElement.lang = LANGS.find((l) => l.id === lang)!.locale;
  }, [lang]);
  const setLang = useCallback(async (l: Lang) => {
    await loadDict(l);
    current = l;
    try {
      localStorage.setItem(STORAGE_KEY, l);
    } catch {
      // Sin almacenamiento.
    }
    setLangState(l);
  }, []);
  return (
    <Ctx.Provider value={{ lang, setLang }}>
      <div key={lang} style={{ display: 'contents' }}>
        {children}
      </div>
    </Ctx.Provider>
  );
}

/** Selector de idioma para la cabecera. */
export function LangSelect({ className = '' }: { className?: string }) {
  const { lang, setLang } = useContext(Ctx);
  return (
    <select
      className={`lang-select ${className}`.trim()}
      value={lang}
      aria-label={t('Idioma')}
      title={t('Idioma')}
      onChange={(e) => void setLang(e.target.value as Lang)}
    >
      {LANGS.map((l) => (
        <option key={l.id} value={l.id}>
          {l.label}
        </option>
      ))}
    </select>
  );
}
