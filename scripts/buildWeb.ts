/**
 * Genera la web pública a partir de web-src/:
 *   - La portada en los tres idiomas (web/index.html, web/en/index.html y web/pt/index.html), de una
 *     sola plantilla con los textos de web-src/texts/<idioma>.json.
 *   - La cabecera y el pie de las demás páginas (comandos, privacidad y términos). Su contenido se
 *     edita directamente en web/.
 *   - Los datos de la demo de comandos (scripts/webDemoData.ts).
 * El resultado se guarda en el repositorio: Vercel publica web/ tal cual, sin compilar nada.
 * Uso: npm run web:build
 */
import fs from 'fs';
import path from 'path';
import { home } from '../web-src/home';
import { footer, header, Lang, LANGS, Page, TEXTS } from '../web-src/layout';
import { writeDemoData } from './webDemoData';

const WEB = path.join(process.cwd(), 'web');

/** Comprueba que un idioma tiene los mismos textos que el español. Los huecos sin traducir no se publican. */
function sameShape(a: unknown, b: unknown, where: string): string[] {
  if (typeof a !== typeof b || Array.isArray(a) !== Array.isArray(b)) return [`${where}: tipo distinto`];
  if (a === null || typeof a !== 'object') return a === '' || b !== '' ? [] : [`${where}: vacío`];
  const x = a as Record<string, unknown>;
  const y = b as Record<string, unknown>;
  return [...new Set([...Object.keys(x), ...Object.keys(y)])].flatMap((k) =>
    k in x && k in y ? sameShape(x[k], y[k], `${where}.${k}`) : [`${where}.${k}: falta en ${k in x ? 'la traducción' : 'el español'}`],
  );
}
/** Listas que pueden tener otra longitud: cada idioma tiene sus precios y sus preguntas. */
const comparable = (lang: Lang) => {
  const { faq, plans, ...rest } = TEXTS[lang];
  return { ...rest, table: plans.table.map((g) => g.rows.length), questions: faq.title };
};
const problems = LANGS.filter((l) => l !== 'es').flatMap((l) => sameShape(comparable('es'), comparable(l), l));
if (problems.length) {
  console.error(`Textos que no cuadran entre idiomas:\n  ${problems.join('\n  ')}`);
  process.exit(1);
}

function write(file: string, html: string) {
  fs.writeFileSync(path.join(WEB, file), html);
  console.log(`web/${file}`);
}

for (const lang of LANGS) {
  write(lang === 'es' ? 'index.html' : `${lang}/index.html`, home(lang));
  for (const page of ['commands', 'privacy', 'terms'] as Exclude<Page, 'home'>[]) {
    const file = `${TEXTS[lang].paths[page].slice(1)}.html`;
    const html = fs.readFileSync(path.join(WEB, file), 'utf8');
    const swap = (s: string, re: RegExp, block: string) => {
      if (!re.test(s)) throw new Error(`web/${file}: no encuentro ${re}`);
      return s.replace(re, () => block);
    };
    write(file, swap(swap(html, /<header class="nav">[\s\S]*?<\/header>/, header(lang, page)), /<footer>[\s\S]*?<\/footer>/, footer(lang, page)));
  }
}

void writeDemoData(WEB, (file) => console.log(`web/${file}`)).catch((err) => {
  console.error(err);
  process.exit(1);
});
