/** Piezas comunes a todas las páginas de la web: enlaces, cabecera, pie e iconos. */
import es from './texts/es.json';
import en from './texts/en.json';
import pt from './texts/pt.json';

export type Texts = typeof es;
export type Lang = 'es' | 'en' | 'pt';
export type Page = 'home' | 'commands' | 'privacy' | 'terms';

/** El español manda: si a otro idioma le falta un texto, no compila (npm run web:build lo comprueba). */
export const TEXTS: Record<Lang, Texts> = { es, en, pt };
export const LANGS: Lang[] = ['es', 'en', 'pt'];

export const SITE = 'https://www.massup.shop';
export const INVITE = 'https://discord.com/oauth2/authorize?client_id=1567335010954907720&permissions=395539893264&integration_type=0&scope=bot+applications.commands';
export const SUPPORT = 'https://discord.gg/PwePmR8gak';
export const panelUrl = (lang: Lang) => `https://panel.massup.shop/?lang=${lang}`;

/** Escapa un texto para meterlo en el HTML o en un atributo. */
export const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
/** Rellena los huecos {nombre} de un texto. */
export const fill = (s: string, v: Record<string, string | number>) => s.replace(/\{(\w+)\}/g, (_, k: string) => String(v[k]));

const NAMES: Record<Lang, string> = { es: 'Español', en: 'English', pt: 'Português' };
const FLAGS: Record<Lang, string> = {
  es: '<rect width="30" height="20" fill="#c60b1e"/><rect y="5" width="30" height="10" fill="#ffc400"/>',
  en: `<rect width="30" height="20" fill="#fff"/>${[0, 3.08, 6.15, 9.23, 12.31, 15.38, 18.46].map((y) => `<rect y="${y}" width="30" height="1.54" fill="#b22234"/>`).join('')}<rect width="13" height="10.77" fill="#3c3b6e"/>`,
  pt: '<rect width="30" height="20" fill="#009c3b"/><path d="M15 2.5 27.5 10 15 17.5 2.5 10z" fill="#ffdf00"/><circle cx="15" cy="10" r="4.6" fill="#002776"/>',
};
const flag = (l: Lang) => `<svg class="flag" viewBox="0 0 30 20" aria-hidden="true">${FLAGS[l]}</svg>`;

export const STAR = '<svg class="star" viewBox="0 0 24 24" aria-hidden="true"><path d="m12 2.6 2.9 6.1 6.7.9-4.9 4.6 1.2 6.6L12 17.6l-5.9 3.2 1.2-6.6L2.4 9.6l6.7-.9z"/></svg>';

export function header(lang: Lang, page: Page): string {
  const t = TEXTS[lang];
  const at = (id: string) => `${page === 'home' ? '' : t.paths.home}#${id}`;
  const current = (p: Page) => (p === page ? ' aria-current="page"' : '');
  const links = (opt: string) =>
    [
      `<a href="${at(t.anchors.features)}">${t.nav.features}</a>`,
      `<a${opt} href="${at(t.anchors.reviews)}">${t.nav.reviews}</a>`,
      `<a${opt} href="${at(t.anchors.start)}">${t.nav.start}</a>`,
      `<a href="${at(t.anchors.plans)}">${t.nav.plans}</a>`,
      `<a${opt} href="${at(t.anchors.faq)}">${t.nav.faq}</a>`,
      `<a href="${t.paths.commands}"${current('commands')}>${t.nav.commands}</a>`,
      `<a href="${panelUrl(lang)}">${t.nav.panel}</a>`,
    ].join('');
  const langs = LANGS.map((l) => `<a href="${TEXTS[l].paths[page]}" hreflang="${TEXTS[l].lang}" lang="${TEXTS[l].lang}"${l === lang ? ' aria-current="page"' : ''}>${flag(l)}<span>${NAMES[l]}</span></a>`).join('');
  return `<header class="nav">
    <div class="nav-bar">
      <a class="brand" href="${t.paths.home}"><img src="/img/avatar-96.webp" alt="" width="34" height="34" />MassUp</a>
      <nav class="nav-links" aria-label="${t.nav.sections}">${links(' class="nav-opt"')}</nav>
      <div class="nav-tools">
        <details class="lang-menu"><summary aria-label="${t.nav.language}" title="${t.nav.language}">${flag(lang)}<span class="lang-code">${lang.toUpperCase()}</span></summary><div class="lang-list">${langs}</div></details>
        <a class="f-btn f-btn-sm nav-cta" href="${esc(INVITE)}">${t.nav.add}</a>
        <details class="nav-menu"><summary aria-label="${t.nav.menu}" title="${t.nav.menu}"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 7h16M4 12h16M4 17h16"/></svg></summary><div class="nav-menu-list">${links('')}</div></details>
      </div>
    </div>
  </header>`;
}

/** Autores del arte de la web. Los iconos son CC BY 3.0, que pide nombrarlos y enlazar la licencia. */
const CREDITS = {
  kay: '<a href="https://kaylousberg.com" rel="noopener">KayKit</a>',
  raven: '<a href="https://opengameart.org/content/fantasy-icon-pack-by-ravenmore-0" rel="noopener">Ravenmore</a>',
  gi: '<a href="https://game-icons.net" rel="noopener">Game-icons.net</a>',
  cc: '<a href="https://creativecommons.org/licenses/by/3.0/" rel="license noopener">CC BY 3.0</a>',
};

export function footer(lang: Lang, page: Page): string {
  const t = TEXTS[lang];
  const home = page === 'home' ? '' : `\n        <a href="${t.paths.home}">${t.nav.home}</a>`;
  const langs = LANGS.map((l) => `<a href="${TEXTS[l].paths[page]}" hreflang="${TEXTS[l].lang}" lang="${TEXTS[l].lang}"${l === lang ? ' aria-current="page"' : ''}>${NAMES[l]}</a>`).join(' · ');
  return `<footer>
    <div class="container">
      <span class="foot-brand">© 2026 MassUp</span>
      <nav class="links">${home}
        <a href="${t.paths.commands}">${t.nav.commands}</a>
        <a href="${t.paths.privacy}">${t.nav.privacy}</a>
        <a href="${t.paths.terms}">${t.nav.terms}</a>
        <a href="${SUPPORT}">${t.nav.support}</a>
      </nav>
      <p class="lang-switch">${langs}</p>
      <p class="disclaimer">${t.disclaimer}</p>
      <p class="disclaimer">${fill(t.credits, CREDITS)}</p>
    </div>
  </footer>`;
}
