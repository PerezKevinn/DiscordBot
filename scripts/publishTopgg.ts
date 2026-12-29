/**
 * Publica la ficha de top.gg en inglés, español y portugués con los textos de docs/directorios-de-bots.md.
 *
 *   npm run topgg:publish                → solo comprueba los textos y enseña qué enviaría
 *   npm run topgg:publish -- --aplicar   → la publica (sustituye el titular y la descripción actuales)
 *
 * Necesita TOPGG_V1_TOKEN. Van siempre los tres idiomas juntos: la API no aclara si un idioma que
 * no se envía se conserva o se borra. La web de top.gg puede tardar hasta 1 h en enseñar el cambio.
 */
import 'dotenv/config';
import fs from 'fs';
import path from 'path';

const DOC = path.join(__dirname, '..', 'docs', 'directorios-de-bots.md');
const LOCALES = [
  { code: 'en', headline: 'Titular de top.gg en inglés', page: 'Descripción larga en inglés (Markdown)' },
  { code: 'es', headline: 'Titular de top.gg en español', page: 'Descripción larga (Markdown)' },
  { code: 'pt', headline: 'Titular de top.gg en portugués', page: 'Descripción larga en portugués (Markdown)' },
];

const doc = fs.readFileSync(DOC, 'utf8').replace(/\r\n/g, '\n');

/** Lo que hay justo debajo de un título «### …» del documento, según el patrón. */
function under(title: string, pattern: RegExp): string {
  const heading = `\n### ${title}\n`;
  const at = doc.indexOf(heading);
  const text = at < 0 ? undefined : pattern.exec(doc.slice(at + heading.length))?.[1].trim();
  if (!text) throw new Error(`Falta el texto de «${title}» en ${DOC}`);
  return text;
}

function checkLength(what: string, text: string, min: number, max: number): void {
  if (text.length < min || text.length > max) {
    throw new Error(`${what}: ${text.length} caracteres (top.gg pide entre ${min} y ${max})`);
  }
}

async function main(): Promise<void> {
  const headline: Record<string, string> = {};
  const page_content: Record<string, string> = {};
  for (const l of LOCALES) {
    headline[l.code] = under(l.headline, /^\n*> (.+)/);
    page_content[l.code] = under(l.page, /^\n*```markdown\n([\s\S]*?)\n```/);
    checkLength(`Titular (${l.code})`, headline[l.code], 3, 140);
    checkLength(`Descripción (${l.code})`, page_content[l.code], 300, 50_000);
    console.log(`${l.code} · ${headline[l.code]} (${headline[l.code].length})`);
    console.log(`     ${page_content[l.code].split('\n')[0]} … (${page_content[l.code].length})`);
  }

  if (!process.argv.includes('--aplicar')) {
    console.log('\nTextos correctos. No se ha enviado nada: añade --aplicar para publicar.');
    return;
  }
  const token = process.env.TOPGG_V1_TOKEN?.trim();
  if (!token) throw new Error('Falta TOPGG_V1_TOKEN en el .env');
  const res = await fetch('https://top.gg/api/v1/projects/@me', {
    method: 'PATCH',
    headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ headline, page_content }),
    signal: AbortSignal.timeout(15_000),
  });
  if (!res.ok) throw new Error(`top.gg respondió HTTP ${res.status}: ${(await res.text()).slice(0, 500)}`);
  console.log('\n✅ Ficha publicada en los tres idiomas. Puede tardar hasta 1 h en verse.');
}

main().catch((err) => {
  console.error('❌', err instanceof Error ? err.message : err);
  process.exitCode = 1;
});
