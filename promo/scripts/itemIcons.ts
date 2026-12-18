/**
 * Baja a public/items/<id>.png los iconos oficiales de Albion (render.albiononline.com, el mismo
 * servicio que usa el bot) de los ítems que salen en las ruletas y versus de los retos.
 *
 *   node ../node_modules/tsx/dist/cli.mjs scripts/itemIcons.ts            → los de todas las ideas
 *   node ../node_modules/tsx/dist/cli.mjs scripts/itemIcons.ts props.json → los de un video
 *
 * Sin tier en el id (2H_CLAYMORE) se pide el T8. Los que ya están bajados no se vuelven a pedir.
 */
import fs from 'node:fs';
import path from 'node:path';

const root = path.join(__dirname, '..');
const outDir = path.join(root, 'public', 'items');

/** Ids de ítem de cualquier objeto: busca `icon` dentro de segmentos ruleta / versus */
export function iconsIn(value: unknown, acc = new Set<string>()): Set<string> {
  if (Array.isArray(value)) value.forEach((v) => iconsIn(v, acc));
  else if (value && typeof value === 'object') {
    for (const [k, v] of Object.entries(value)) {
      if (k === 'icon' && typeof v === 'string') acc.add(v);
      else iconsIn(v, acc);
    }
  }
  return acc;
}

export async function fetchIcons(ids: Iterable<string>) {
  fs.mkdirSync(outDir, { recursive: true });
  for (const id of ids) {
    const file = path.join(outDir, `${id}.png`);
    if (fs.existsSync(file)) continue;
    const type = /^T\d_/.test(id) ? id : `T8_${id}`;
    const url = `https://render.albiononline.com/v1/item/${encodeURIComponent(type)}.png?quality=4`;
    const res = await fetch(url);
    if (!res.ok) throw new Error(`Icono ${id}: HTTP ${res.status} (${url})`);
    fs.writeFileSync(file, Buffer.from(await res.arrayBuffer()));
    console.log(`  icono ${id}`);
  }
}

if (require.main === module) {
  const src = process.argv[2] ?? path.join(root, 'shorts', 'ideas.json');
  fetchIcons(iconsIn(JSON.parse(fs.readFileSync(src, 'utf8')))).catch((e) => {
    console.error(e.message);
    process.exit(1);
  });
}
