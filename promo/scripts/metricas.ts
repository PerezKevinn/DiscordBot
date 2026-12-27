/**
 * Números de cada video, para repetir lo que funciona.
 *
 *   npm run metricas -- <video> <plataforma> vistas=1200 ret3=45 completo=12 comentarios=8 seguidores=3
 *   npm run metricas            → tabla por formato y mejores videos
 *
 * ret3 = % que sigue a los 3 s; completo = % que lo ve entero. Si repites video y plataforma, se
 * actualizan solo los números que pases. Se guarda en shorts/metricas.json.
 */
import fs from 'node:fs';
import path from 'node:path';

const KEYS = ['vistas', 'ret3', 'completo', 'comentarios', 'seguidores'] as const;
type Key = (typeof KEYS)[number];
type Row = { video: string; plataforma: string; formato: string; actualizado: string } & Partial<Record<Key, number>>;

const dir = path.join(__dirname, '..', 'shorts');
const FILE = path.join(dir, 'metricas.json');
const rows: Row[] = fs.existsSync(FILE) ? JSON.parse(fs.readFileSync(FILE, 'utf8')) : [];
const [video, plataforma, ...pairs] = process.argv.slice(2);

function formatOf(id: string): string {
  if (id.includes('clip-')) return 'clip';
  const ideas: Array<{ id: string; formato?: string }> = JSON.parse(fs.readFileSync(path.join(dir, 'ideas.json'), 'utf8'));
  const idea = ideas.find((i) => id === i.id || id.endsWith(`-${i.id}`));
  return idea ? (idea.formato ?? 'clasico') : 'otro';
}

if (video) {
  const nums: Partial<Record<Key, number>> = {};
  for (const p of pairs) {
    const [k, raw] = p.split('=');
    const n = Number(raw);
    if (!KEYS.includes(k as Key) || !raw || !Number.isFinite(n) || n < 0) {
      console.error(`No entiendo «${p}». Usa: ${KEYS.map((x) => `${x}=N`).join(' ')}`);
      process.exit(1);
    }
    nums[k as Key] = n;
  }
  if (!['tiktok', 'youtube', 'instagram'].includes(plataforma) || !pairs.length) {
    console.error('Uso: npm run metricas -- <video> <tiktok|youtube|instagram> vistas=N ret3=N comentarios=N');
    process.exit(1);
  }
  const old = rows.find((r) => r.video === video && r.plataforma === plataforma);
  const base = { video, plataforma, formato: formatOf(video), actualizado: new Date().toISOString().slice(0, 10) };
  if (old) Object.assign(old, base, nums);
  else rows.push({ ...base, ...nums });
  fs.writeFileSync(FILE, JSON.stringify(rows, null, 2) + '\n');
  console.log(`✓ ${video} en ${plataforma}`);
}

if (!rows.length) {
  console.log('Aún no hay números. Ejemplo: npm run metricas -- gremio-nuevo tiktok vistas=1200 ret3=45 comentarios=8');
} else {
  const median = (xs: number[]) => {
    const s = xs.sort((a, b) => a - b);
    return s.length ? (s.length % 2 ? s[(s.length - 1) / 2] : (s[s.length / 2 - 1] + s[s.length / 2]) / 2) : null;
  };
  const get = (list: Row[], k: Key) => list.map((r) => r[k]).filter((n): n is number => n !== undefined);
  const table: Record<string, object> = {};
  for (const key of [...new Set(rows.map((r) => `${r.formato} · ${r.plataforma}`))].sort()) {
    const list = rows.filter((r) => `${r.formato} · ${r.plataforma}` === key);
    const withBoth = list.filter((r) => r.vistas && r.comentarios !== undefined);
    const views = withBoth.reduce((n, r) => n + r.vistas!, 0);
    table[key] = {
      videos: list.length,
      'vistas (mediana)': median(get(list, 'vistas')) ?? '—',
      'ret. 3 s %': median(get(list, 'ret3')) ?? '—',
      'coment. por 1.000': views ? +((1000 * withBoth.reduce((n, r) => n + r.comentarios!, 0)) / views).toFixed(1) : '—',
    };
  }
  console.table(table);
  console.log('Mejores por vistas:');
  for (const r of [...rows].sort((a, b) => (b.vistas ?? 0) - (a.vistas ?? 0)).slice(0, 5)) console.log(`  ${r.vistas ?? '—'} · ${r.video} (${r.plataforma})`);
  console.log('Con menos de 5 videos por formato, la diferencia puede ser suerte.');
}
