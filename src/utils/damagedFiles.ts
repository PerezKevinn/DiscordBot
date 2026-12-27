/**
 * Datos dañados. Los almacenes empiezan de cero si su JSON no se puede leer, para no tumbar el bot,
 * pero el siguiente guardado machacaría el documento: antes se aparta una copia en data/danados/ y
 * se avisa, para poder recuperar a mano el banco, los puntos o los pagos.
 */
import fs from 'fs';
import path from 'path';
import { reportError } from './alerts';
import { DocNamespace, readDocText } from './docStore';

const DATA_DIR = path.join(process.cwd(), 'data');
const DIR = path.join(DATA_DIR, 'danados');

/** Guarda el texto dañado en data/danados/<name>-<fecha>.json y avisa. Nunca lanza. */
export function keepDamagedText(name: string, text: string, label: string, err: unknown): void {
  let where = 'no se pudo guardar una copia';
  try {
    fs.mkdirSync(DIR, { recursive: true });
    const file = `${name}-${Date.now()}.json`;
    fs.writeFileSync(path.join(DIR, file), text, { mode: 0o600 });
    where = `copia en data/danados/${file}`;
  } catch (copyErr) {
    console.error('No se pudieron apartar los datos dañados:', copyErr);
  }
  void reportError(`Datos dañados · ${label}`, new Error(`${(err as Error)?.message ?? String(err)} (${where})`));
}

/** Aparta un documento de docStore que no se puede leer. No hace nada si no existe. */
export function keepDamagedDoc(ns: DocNamespace, key: string | undefined, label: string, err: unknown): void {
  let text: string | null = null;
  try {
    text = readDocText(ns, key);
  } catch (readErr) {
    // Ni siquiera se puede leer la fila: no hay nada que copiar, pero hay que saberlo.
    void reportError(`Datos dañados · ${label}`, readErr);
    return;
  }
  if (text !== null) keepDamagedText(key ? `${ns}-${key}` : String(ns), text, label, err);
}

/** Borra las copias de un servidor (retención de datos). */
export function purgeDamagedFiles(guildId: string): void {
  if (!/^\d{5,25}$/.test(guildId) || !fs.existsSync(DIR)) return;
  for (const f of fs.readdirSync(DIR)) if (f.includes(`-${guildId}-`)) fs.unlinkSync(path.join(DIR, f));
}

/** Borra los JSON de antes de SQLite de un servidor, archivados en data/json-migrado/ (retención de datos). */
export function purgeArchivedJson(guildId: string): void {
  const root = path.join(DATA_DIR, 'json-migrado');
  if (!/^\d{5,25}$/.test(guildId) || !fs.existsSync(root)) return;
  for (const f of fs.readdirSync(root, { recursive: true, encoding: 'utf-8' })) {
    if (path.basename(f).startsWith(`${guildId}.json`)) fs.unlinkSync(path.join(root, f));
  }
}
