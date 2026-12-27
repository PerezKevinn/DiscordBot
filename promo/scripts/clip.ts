/**
 * Corto «¿Cuánto perdió?» con una grabación tuya del juego.
 *
 *   npm run clip -- "C:/ruta/pelea.mp4" --valor 4870000
 *
 * Opciones:
 *   --valor N          valor en plata que se revela (obligatorio; el de la tarjeta del killboard)
 *   --tarjeta archivo  PNG de la tarjeta de esa kill, descargada de Discord
 *   --desde N          segundo donde empieza (0) · --dur N  segundos de clip, de 5 a 20 (7)
 *   --foco N           al recortar a vertical: 0 izquierda, 0.5 centro (por defecto), 1 derecha
 *   --titulo "…"       --pregunta "…"       --opciones "A) 800 K|B) 5 M|C) 15 M"
 *   --voz archivo      narración grabada por ti (el sonido del clip baja solo)
 *
 * Sale en out/diario/<fecha>-clip-<nombre>/ con video.mp4 y publicacion.md.
 */
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { parseArgs } from 'node:util';
import { ClipProps, clipTimeline } from '../src/shorts/clipTimeline';

const fail = (msg: string): never => {
  console.error(msg);
  process.exit(1);
};

const str = { type: 'string' } as const;
const { values: v, positionals } = parseArgs({
  allowPositionals: true,
  options: { valor: str, tarjeta: str, desde: str, dur: str, foco: str, titulo: str, pregunta: str, opciones: str, voz: str },
});

const num = (name: 'valor' | 'desde' | 'dur' | 'foco', def: number | null, min: number, max: number): number => {
  const raw = v[name];
  const n = raw === undefined ? def : Number(raw);
  if (n === null || !Number.isFinite(n) || n < min || n > max) return fail(`--${name} tiene que ser un número entre ${min} y ${max}.`);
  return n;
};
const file = (p: string | undefined, what: string): string => {
  if (!p) return fail(`Falta ${what}. Ejemplo: npm run clip -- "C:/ruta/pelea.mp4" --valor 4870000`);
  const abs = path.resolve(process.env.INIT_CWD ?? process.cwd(), p);
  return fs.existsSync(abs) ? abs : fail(`No existe ${what}: ${abs}`);
};

const root = path.join(__dirname, '..');
const clip = file(positionals[0], 'el clip');
const valor = num('valor', null, 1, 1e11);
const short = (n: number) => (n >= 1e6 ? `${(n / 1e6).toLocaleString('es-CO', { maximumFractionDigits: 1 })} M` : `${Math.round(n / 1e3)} K`);
/** Tres opciones con la correcta en un sitio que depende del valor, para que no sea siempre la B */
const autoOptions = () => {
  const sets = [[1, 2.6, 6], [0.3, 1, 3], [0.15, 0.4, 1]];
  return sets[Math.round(valor / 1000) % 3].map((k, i) => `${'ABC'[i]}) ${short(valor * k)}`);
};

const work = path.join(root, 'public', 'tmp-clip');
fs.rmSync(work, { recursive: true, force: true });
fs.mkdirSync(work, { recursive: true });
const bring = (src: string, name: string) => {
  const dest = `${name}${path.extname(src).toLowerCase()}`;
  fs.copyFileSync(src, path.join(work, dest));
  return `tmp-clip/${dest}`;
};

const props: ClipProps = {
  clip: bring(clip, 'clip'),
  desde: num('desde', 0, 0, 36_000),
  dur: num('dur', 7, 5, 20),
  foco: num('foco', 0.5, 0, 1),
  title: v.titulo ?? '¿Cuánto *perdió* este tipo?',
  options: v.opciones ? v.opciones.split('|').map((o) => o.trim()).filter(Boolean).slice(0, 4) : autoOptions(),
  valor,
  tarjeta: v.tarjeta ? bring(file(v.tarjeta, 'la tarjeta'), 'tarjeta') : undefined,
  ask: v.pregunta ?? '¿Le das *regear*?',
  sfx: 'tmp-clip/efectos.wav',
  voz: v.voz ? bring(file(v.voz, 'la voz'), 'voz') : undefined,
};

const d = new Date();
const today = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
const slug = path.basename(clip, path.extname(clip)).normalize('NFD').replace(/[^\w-]+/g, '-').toLowerCase().slice(0, 40) || 'clip';
const dir = path.join(root, 'out', 'diario', `${today}-clip-${slug}`);
fs.mkdirSync(dir, { recursive: true });

const run = (args: string[]) => {
  const r = spawnSync(process.execPath, args, { cwd: root, stdio: 'inherit' });
  if (r.status !== 0) throw new Error(`Falló: ${args.join(' ')}`);
};

try {
  const timing = path.join(work, 'tiempos.json');
  const propsFile = path.join(dir, 'props.json');
  fs.writeFileSync(timing, JSON.stringify(clipTimeline(props).audio));
  fs.writeFileSync(propsFile, JSON.stringify(props, null, 2));
  run(['scripts/synthAudio.js', 'short', timing, path.join(work, 'efectos.wav')]);
  run(['node_modules/@remotion/cli/remotion-cli.js', 'render', 'Clip', path.join(dir, 'video.mp4'), `--props=${propsFile}`, '--log=error']);
} finally {
  fs.rmSync(work, { recursive: true, force: true });
}

const plain = (s: string) => s.replace(/\*/g, '');
fs.writeFileSync(
  path.join(dir, 'publicacion.md'),
  `# ${plain(props.title)}

Antes de subirlo: tapa el nombre de la víctima si no es de tu gremio o no te dio permiso.

## Descripción

\`\`\`
${plain(props.title)} ${props.options.join(' · ')} 👇

#AlbionOnline #AlbionLatam #MMORPG
\`\`\`

## Comentario para fijar

\`\`\`
${plain(props.ask)} Sí o no, y por qué 👇
\`\`\`

- Contenido promocional → Tu marca: activado.
- Mañana apunta los números: npm run metricas -- ${today}-clip-${slug} tiktok vistas=… ret3=… comentarios=…
`
);
console.log(`\n✓ ${path.relative(root, dir)} (${(clipTimeline(props).total / 30).toFixed(1)} s)`);
