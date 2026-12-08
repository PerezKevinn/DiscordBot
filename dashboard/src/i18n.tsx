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
import { createContext, ReactNode, useCallback, useContext, useEffect, useRef, useState } from 'react';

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

// Plantillas del diccionario (claves con {variables}) convertidas en expresiones, por idioma.
const PATTERNS: Partial<Record<Lang, Array<[RegExp, string]>>> = {};

/**
 * Traduce un aviso que llega del servidor. Además de los textos exactos, reconoce las claves con
 * {variables}: «El bot no puede publicar en #{canal}…» traduce cualquier canal.
 */
export function tServer(text: string): string {
  const dict = DICTS[current];
  if (!dict) return text;
  if (dict[text]) return dict[text];
  const patterns = (PATTERNS[current] ??= Object.keys(dict)
    .filter((k) => k.includes('{'))
    .map((k): [RegExp, string] => {
      const rx = k.split(/(\{\w+\})/).map((p) => (/^\{\w+\}$/.test(p) ? `(?<${p.slice(1, -1)}>.+?)` : p.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'))).join('');
      return [new RegExp(`^${rx}$`, 's'), dict[k]];
    })
    // Primero las plantillas con más texto fijo: son las más concretas.
    .sort((x, y) => y[0].source.replace(/\(\?<\w+>\.\+\?\)/g, '').length - x[0].source.replace(/\(\?<\w+>\.\+\?\)/g, '').length));
  for (const [rx, out] of patterns) {
    const m = rx.exec(text);
    if (m) return out.replace(/\{(\w+)\}/g, (s, k: string) => m.groups?.[k] ?? s);
  }
  return text;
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

/** Bandera de cada idioma (SVG, porque los emojis de bandera no se ven en Windows). */
export function Flag({ lang }: { lang: Lang }) {
  const common = { className: 'flag', viewBox: '0 0 30 20', 'aria-hidden': true } as const;
  if (lang === 'es') {
    // España, sin escudo: rojo, amarillo (el doble de alto) y rojo.
    return (
      <svg {...common}>
        <rect width="30" height="20" fill="#c60b1e" />
        <rect y="5" width="30" height="10" fill="#ffc400" />
      </svg>
    );
  }
  if (lang === 'en') {
    // Estados Unidos, simplificada: franjas y cantón azul.
    return (
      <svg {...common}>
        <rect width="30" height="20" fill="#fff" />
        {[0, 2, 4, 6, 8, 10, 12].map((i) => (
          <rect key={i} y={(i * 20) / 13} width="30" height={20 / 13} fill="#b22234" />
        ))}
        <rect width="13" height={(7 * 20) / 13} fill="#3c3b6e" />
      </svg>
    );
  }
  // Brasil: rombo amarillo y círculo azul sobre verde.
  return (
    <svg {...common}>
      <rect width="30" height="20" fill="#009c3b" />
      <path d="M15 2.5 27.5 10 15 17.5 2.5 10z" fill="#ffdf00" />
      <circle cx="15" cy="10" r="4.6" fill="#002776" />
    </svg>
  );
}

/** Selector de idioma para la cabecera: botón con la bandera y menú con los tres idiomas. */
export function LangSelect({ className = '' }: { className?: string }) {
  const { lang, setLang } = useContext(Ctx);
  const [open, setOpen] = useState(false);
  const box = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const onDown = (e: MouseEvent) => !box.current?.contains(e.target as Node) && setOpen(false);
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && setOpen(false);
    document.addEventListener('mousedown', onDown);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('mousedown', onDown);
      document.removeEventListener('keydown', onKey);
    };
  }, [open]);

  const choose = (l: Lang) => {
    setOpen(false);
    if (l !== lang) void setLang(l);
  };

  return (
    <div className={`lang-menu ${className}`.trim()} ref={box}>
      <button
        type="button"
        className="lang-btn btn-ghost btn-sm"
        aria-haspopup="menu"
        aria-expanded={open}
        aria-label={t('Idioma')}
        title={t('Idioma')}
        onClick={() => setOpen(!open)}
      >
        <Flag lang={lang} />
        <span className="lang-code">{lang.toUpperCase()}</span>
        <svg className="lang-caret" viewBox="0 0 24 24" aria-hidden="true">
          <path d="M6 9l6 6 6-6" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" />
        </svg>
      </button>
      {open && (
        <div className="lang-list" role="menu">
          {LANGS.map((l) => (
            <button
              key={l.id}
              type="button"
              role="menuitemradio"
              aria-checked={l.id === lang}
              className={l.id === lang ? 'on' : ''}
              lang={l.locale}
              onClick={() => choose(l.id)}
            >
              <Flag lang={l.id} />
              <span>{l.label}</span>
              {l.id === lang && <span className="lang-check" aria-hidden="true">✓</span>}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
