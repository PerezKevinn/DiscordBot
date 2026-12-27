/**
 * Documentos JSON guardados en SQLite (tabla documents de data/massup.db), uno por espacio y clave.
 * Sustituye a los archivos que cada módulo escribía en data/: los módulos siguen trabajando con su
 * objeto en memoria y aquí solo cambia dónde se guarda. Cada escritura es atómica (una fila).
 *
 * Al primer uso se importan los JSON antiguos de LEGACY y se archivan en data/json-migrado/.
 */
import fs from 'fs';
import path from 'path';
import { getDb, transaction } from './db';

/** Clave de los almacenes que son un único documento (no uno por servidor). */
export const SINGLE = 'global';

/**
 * Dónde estaba cada espacio antes de SQLite, relativo a data/. Una carpeta tiene un <clave>.json por
 * servidor; un archivo es un único documento con clave SINGLE.
 */
const LEGACY: Record<string, { dir: string } | { file: string }> = {
  points: { dir: 'points' },
  loot: { dir: 'loot' },
  bank: { dir: 'bank' },
  tickets: { dir: 'tickets' },
  regears: { dir: 'regears' },
  routes: { dir: 'routes' },
  'albion-links': { dir: 'albion/links' },
  killstats: { dir: 'albion/killstats' },
  votes: { file: 'votes.json' },
  memberships: { file: 'memberships.json' },
  'status-message': { file: 'status-message.json' },
  novedades: { file: 'novedades-publicadas.json' },
  killfeed: { file: 'albion/killfeed.json' },
  'albion-players': { file: 'albion/players.json' },
  'compos-compartidas': { file: 'compos-compartidas.json' },
  crecimiento: { file: 'crecimiento.json' },
};

export type DocNamespace = keyof typeof LEGACY;

let importChecked = false;

function db() {
  const conn = getDb();
  if (!importChecked) {
    importChecked = true;
    importLegacyJson();
  }
  return conn;
}

/** Documento guardado, o null si no existe. Lanza si el JSON guardado está dañado. */
export function readDoc<T>(ns: DocNamespace, key = SINGLE): T | null {
  const row = db().prepare('SELECT data FROM documents WHERE namespace = ? AND key = ?').get(ns, key) as { data: string } | undefined;
  return row ? (JSON.parse(row.data) as T) : null;
}

/** Texto JSON guardado tal cual, o null si no existe (para que el módulo lo analice a su manera). */
export function readDocText(ns: DocNamespace, key = SINGLE): string | null {
  const row = db().prepare('SELECT data FROM documents WHERE namespace = ? AND key = ?').get(ns, key) as { data: string } | undefined;
  return row ? row.data : null;
}

/** Guarda (o sustituye) el documento. */
export function writeDoc(ns: DocNamespace, key: string, data: unknown): void {
  db()
    .prepare(
      `INSERT INTO documents (namespace, key, data, updated_at) VALUES (?, ?, ?, ?)
       ON CONFLICT (namespace, key) DO UPDATE SET data = excluded.data, updated_at = excluded.updated_at`
    )
    .run(ns, key, JSON.stringify(data), Date.now());
}

export function deleteDoc(ns: DocNamespace, key = SINGLE): void {
  db().prepare('DELETE FROM documents WHERE namespace = ? AND key = ?').run(ns, key);
}

/** Claves guardadas en un espacio (p. ej. los servidores con rutas). */
export function listDocKeys(ns: DocNamespace): string[] {
  const rows = db().prepare('SELECT key FROM documents WHERE namespace = ? ORDER BY key').all(ns) as { key: string }[];
  return rows.map((r) => r.key);
}

/**
 * Importa los JSON antiguos que queden en data/ y los mueve a data/json-migrado/ (misma ruta
 * relativa). No pisa documentos que ya estén en la base, así que repetirlo es seguro. Los archivos
 * dañados no se importan pero también se archivan, para revisarlos a mano.
 */
export function importLegacyJson(): { imported: number; skipped: string[] } {
  importChecked = true;
  const dataDir = path.join(process.cwd(), 'data');
  const archiveDir = path.join(dataDir, 'json-migrado');
  const result = { imported: 0, skipped: [] as string[] };

  // [espacio, clave, ruta relativa a data/] de cada archivo que hay que importar.
  const pending: [string, string, string][] = [];
  for (const [ns, src] of Object.entries(LEGACY)) {
    if ('file' in src) {
      if (fs.existsSync(path.join(dataDir, src.file))) pending.push([ns, SINGLE, src.file]);
      continue;
    }
    const dir = path.join(dataDir, src.dir);
    if (!fs.existsSync(dir)) continue;
    for (const f of fs.readdirSync(dir)) {
      if (/^\d{5,25}\.json$/.test(f)) pending.push([ns, f.slice(0, -5), path.join(src.dir, f)]);
    }
  }
  if (pending.length === 0) return result;

  const conn = getDb();
  const insert = conn.prepare(
    'INSERT INTO documents (namespace, key, data, updated_at) VALUES (?, ?, ?, ?) ON CONFLICT (namespace, key) DO NOTHING'
  );
  transaction(() => {
    for (const [ns, key, rel] of pending) {
      let text: string;
      try {
        text = fs.readFileSync(path.join(dataDir, rel), 'utf-8');
        JSON.parse(text); // Solo se guarda JSON válido.
      } catch {
        result.skipped.push(rel);
        continue;
      }
      result.imported += Number(insert.run(ns, key, text, Date.now()).changes);
    }
  }, conn);

  // Solo tras confirmar la transacción: si algo falla, los archivos siguen donde estaban.
  for (const [, , rel] of pending) {
    let dest = path.join(archiveDir, rel);
    if (fs.existsSync(dest)) dest = `${dest}.${Date.now()}`;
    fs.mkdirSync(path.dirname(dest), { recursive: true });
    fs.renameSync(path.join(dataDir, rel), dest);
  }
  // Las carpetas que quedan vacías sobran (data/albion/ solo si ya no tiene nada, p. ej. sin la caché).
  for (const src of Object.values(LEGACY)) {
    if (!('dir' in src)) continue;
    for (const dir of [src.dir, path.dirname(src.dir)]) {
      const full = path.join(dataDir, dir);
      if (dir !== '.' && fs.existsSync(full) && fs.readdirSync(full).every((f) => f.endsWith('.tmp'))) fs.rmSync(full, { recursive: true });
    }
  }
  console.log(
    `📦 ${result.imported} archivos JSON importados a SQLite.` +
      (result.skipped.length ? ` Sin importar (dañados): ${result.skipped.join(', ')}.` : '') +
      ' Los originales quedan en data/json-migrado/.'
  );
  return result;
}
