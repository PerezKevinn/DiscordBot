/**
 * Genera el video corto del día a partir de la siguiente idea sin usar de shorts/ideas.json:
 * video vertical sin audio y con audio, portada de prueba y publicacion.md con descripción, CTA y
 * comentario para fijar. Guarda el historial en shorts/historial.json.
 *
 *   npm run daily                  → siguiente idea (si hoy ya hay video, no hace nada)
 *   npm run daily -- <id>          → una idea concreta
 *   npm run daily -- --force       → otro video aunque hoy ya haya uno
 *   npm run daily -- --fecha=2026-12-22 → el video de ese día (para dejarlo programado antes)
 */
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { ChatLine, ShortProps, TURN_DUR, shortTimeline } from '../src/shorts/timeline';
import { RetoProps, retoTimeline } from '../src/shorts/retoTimeline';
import { renderCover } from './portada';

type Idea = {
  id: string;
  /** «reto»: composición `Reto` (pide una respuesta en los comentarios); sin formato, el corto clásico */
  formato?: 'reto';
  /** Mensajes de la portada (los retos no tienen gancho con chat) */
  coverChat?: ChatLine[];
  /** Texto grande para la portada de TikTok (también se pone como texto en la app) */
  cover: string;
  props: ShortProps | RetoProps;
  /** Descripción sin hashtags; termina con la llamada a la acción */
  caption: string;
  hashtags: string[];
  /** Comentario para publicar y fijar */
  comment: string;
};

/**
 * Hashtags: TikTok recomienda 3–5 y pesa más que sean del nicho que el volumen. Mezcla:
 * 2 del juego (quien busca Albion) + 1 de comunidad latina + 1 de Discord + los 2–3 de la idea.
 */
const BASE_TAGS = ['#AlbionOnline', '#AlbionLatam', '#MMORPG', '#Discord'];
/** Para rotar a mano en la segunda publicación del día o en Reels / Shorts */
const ALT_TAGS = ['#Albion', '#AlbionOnlineMexico', '#AlbionColombia', '#BotDeDiscord', '#GamingEnEspañol', '#Gremios'];
/** Línea de búsqueda: TikTok indexa el texto de la descripción como en un buscador */
const SEO_LINE = '🔎 Bot de Discord para gremios de Albion Online · party, roster y reparto de loot';
const root = path.join(__dirname, '..');
const ideasFile = path.join(root, 'shorts', 'ideas.json');
const histFile = path.join(root, 'shorts', 'historial.json');

const args = process.argv.slice(2);
const force = args.includes('--force');
const wantedId = args.find((a) => !a.startsWith('--'));
const fechaArg = args.find((a) => a.startsWith('--fecha='))?.slice('--fecha='.length);
if (fechaArg && !/^\d{4}-\d{2}-\d{2}$/.test(fechaArg)) {
  console.error('Usa --fecha=AAAA-MM-DD');
  process.exit(2);
}

const ideas: Idea[] = JSON.parse(fs.readFileSync(ideasFile, 'utf8'));
const hist: Array<{ date: string; id: string; dir: string }> = fs.existsSync(histFile) ? JSON.parse(fs.readFileSync(histFile, 'utf8')) : [];

const d = new Date();
const today = fechaArg ?? `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
if (!wantedId && !force && hist.some((h) => h.date === today)) {
  console.log(`El ${today} ya tiene video: ${hist.find((h) => h.date === today)!.dir}`);
  process.exit(0);
}

const used = new Set(hist.map((h) => h.id));
/** Funciones del bot que enseña una idea (las escenas de su demostración) */
const features = (i: Idea): string[] =>
  i.formato === 'reto' ? (i.props as RetoProps).segs.flatMap((s) => (s.type === 'escena' ? [s.key] : [])) : (i.props as ShortProps).payoff;
// Rotación: entre las ideas sin usar, la que enseña funciones que hace más tiempo que no salen
// (o que no han salido nunca), para no repetir siempre el ping y el roster.
const lastShown = new Map<string, string>();
for (const h of [...hist].sort((a, b) => a.date.localeCompare(b.date))) {
  const used = ideas.find((i) => i.id === h.id);
  if (used) for (const f of features(used)) lastShown.set(f, h.date);
}
const freshness = (i: Idea) => features(i).reduce((m, f) => (lastShown.get(f) ?? '') > m ? lastShown.get(f)! : m, '');
const idea = wantedId
  ? ideas.find((i) => i.id === wantedId)
  : ideas
      .filter((i) => !used.has(i.id))
      .reduce<Idea | undefined>((best, i) => (!best || freshness(i) < freshness(best) ? i : best), undefined);
if (!idea) {
  console.error(wantedId ? `No existe la idea «${wantedId}».` : 'No quedan ideas sin usar: añade más a shorts/ideas.json.');
  process.exit(2);
}

const dirName = `${today}-${idea.id}`;
const dir = path.join(root, 'out', 'diario', dirName);
fs.mkdirSync(dir, { recursive: true });

const reto = idea.formato === 'reto';
const comp = reto ? 'Reto' : 'Short';
const timing = reto
  ? retoTimeline(idea.props as RetoProps).audio
  : (() => {
      const tl = shortTimeline(idea.props as ShortProps);
      return { total: tl.total, chat: tl.chat, turn: tl.turn, turnDur: TURN_DUR, scenes: tl.scenes.map((s) => s.from), outro: tl.outro };
    })();
const propsFile = path.join(dir, 'props.json');
const timingFile = path.join(dir, 'tiempos.json');
fs.writeFileSync(propsFile, JSON.stringify(idea.props, null, 2));
fs.writeFileSync(timingFile, JSON.stringify(timing));

const run = (cmd: string, a: string[]) => {
  const r = spawnSync(cmd, a, { cwd: root, stdio: 'inherit', shell: process.platform === 'win32' });
  if (r.status !== 0) {
    console.error(`Falló: ${cmd} ${a.join(' ')}`);
    process.exit(r.status ?? 1);
  }
};
const q = (p: string) => (process.platform === 'win32' ? `"${p}"` : p);

const silent = path.join(dir, 'video-sin-audio.mp4');
const withAudio = path.join(dir, 'video-con-audio.mp4');
const audio = path.join(dir, 'audio.wav');

// iconos de Albion de las ruletas y versus (public/items)
if (reto) run('node', ['../node_modules/tsx/dist/cli.mjs', 'scripts/itemIcons.ts', q(propsFile)]);
run('npx', ['remotion', 'render', comp, q(silent), `--props=${q(propsFile)}`, '--log=error']);
renderCover(dir, idea.cover, reto ? { chat: idea.coverChat ?? [] } : (idea.props as ShortProps).hook);
run('node', ['scripts/synthAudio.js', 'short', q(timingFile), q(audio)]);
run('npx', ['remotion', 'ffmpeg', '-v', 'error', '-i', q(silent), '-i', q(audio), '-map', '0:v', '-map', '1:a', '-c:v', 'copy', '-c:a', 'aac', '-b:a', '192k', '-shortest', '-movflags', '+faststart', '-y', q(withAudio)]);
fs.rmSync(audio, { force: true });

const tags = [...new Set([...BASE_TAGS, ...idea.hashtags])].slice(0, 6).join(' ');
const altTags = ALT_TAGS.filter((t) => !tags.includes(t)).slice(0, 4).join(' ');
const secs = (timing.total / 30).toFixed(1).replace('.', ',');
// YouTube Shorts: título de 100 caracteres como máximo; los 3 primeros hashtags salen sobre el título
const coverText = idea.cover.replace(/\*/g, '').replace(/\s+/g, ' ').trim();
const ytTitle = `${coverText} | Bot de Discord para Albion Online`.slice(0, 100);
const ytTags = ['#AlbionOnline', '#Shorts', ...idea.hashtags].slice(0, 3).join(' ');
// Instagram Reels: 3–5 hashtags del nicho
const igTags = [...new Set(['#AlbionOnline', '#AlbionLatam', ...idea.hashtags, '#BotDeDiscord'])].slice(0, 5).join(' ');
const md = `# Video del ${today} · ${idea.id}

- **Archivos:** \`video-con-audio.mp4\` (pista propia) y \`video-sin-audio.mp4\` (para ponerle un sonido en tendencia desde TikTok, al 20–30 %)
- **Duración:** ${secs} s · vertical 1080×1920
- **Hora de publicación:** todos los días a las 20:00 (hora de Colombia), programado en TikTok Studio y YouTube Studio

## Texto de portada

Portada personalizada: \`portada.png\` (misma plantilla en todos los videos). En TikTok: **Editar portada → Subir / Galería** y elige \`portada.png\`. Si tu versión de la app no deja subir imagen, súbelo desde TikTok Studio en la computadora, o elige el primer fotograma del video. Texto de la portada, por si lo necesitas:

\`\`\`
${idea.cover.replace(/\*/g, '')}
\`\`\`

## Descripción

\`\`\`
${idea.caption}

${SEO_LINE}

${tags}
\`\`\`

Hashtags para rotar (segunda publicación, Reels o Shorts): \`${altTags}\`

## Comentario para fijar

\`\`\`
${idea.comment}
\`\`\`

## YouTube Shorts

Sube \`video-con-audio.mp4\` desde YouTube Studio (computadora) o la app. La portada no se puede subir en Shorts: en la app elige el fotograma con el titular.

Título:

\`\`\`
${ytTitle}
\`\`\`

Descripción:

\`\`\`
${idea.caption.replace(/👉 busca massup\.shop/g, '👉 massup.shop (enlace en el canal)')}

${SEO_LINE}

${ytTags}
\`\`\`

- **Contenido para niños:** No · **Incluye promoción pagada:** No (es tu propio producto)
- Fija el comentario de arriba. En «Video relacionado», enlaza el video largo o el Short con más vistas.

## Instagram Reels

Sube \`video-con-audio.mp4\` (o \`video-sin-audio.mp4\` con un audio en tendencia de Instagram al 20–30 %). Nunca subas el video descargado de TikTok: Instagram deja de recomendar los Reels con marca de agua. **Portada:** \`portada.png\` (Editar portada → Agregar desde la galería).

\`\`\`
${idea.caption.replace(/👉 busca massup\.shop/g, '👉 enlace en la bio')}

${SEO_LINE}

${igTags}
\`\`\`

- Activa **Compartir también en Facebook** si tienes la página.
- Fija el comentario de arriba y compártelo en tus Historias con la pegatina de enlace a massup.shop.

## Ajustes

- **Contenido promocional → Tu marca:** activado
- **Comentarios, Dúo y Stitch:** activados

## Para que se mueva

- **Primeros 60 min:** responde todos los comentarios; los mejores, con un video de respuesta (otro corto gratis).
- **Sonido:** si el de \`video-sin-audio.mp4\` con un sonido en tendencia (volumen 20–30 %) supera al otro en 2 h, sigue con ese formato.
- **Repite el gancho:** si un video pasa de 2× tus vistas medias, sube otra idea con el mismo formato de gancho al día siguiente.
- **No lo borres** aunque arranque lento: TikTok vuelve a mover videos días después.
- Comparte el video en el Discord de tu gremio y en grupos de Albion (las primeras vistas de jugadores reales le enseñan a TikTok a quién mostrarlo).
`;
fs.writeFileSync(path.join(dir, 'publicacion.md'), md);

const i0 = hist.findIndex((h) => h.date === today && h.id === idea.id);
if (i0 >= 0) hist.splice(i0, 1);
hist.push({ date: today, id: idea.id, dir: path.relative(root, dir).replace(/\\/g, '/') });
fs.writeFileSync(histFile, JSON.stringify(hist, null, 2) + '\n');

const left = ideas.filter((i) => !new Set(hist.map((h) => h.id)).has(i.id)).length;
console.log(`\n✓ ${path.relative(root, dir)} (${secs} s)\n  Quedan ${left} ideas sin usar.`);
