/**
 * Archivos de datos dañados. Los almacenes empiezan de cero si su JSON no se puede leer, para no
 * tumbar el bot, pero el siguiente guardado machacaría el archivo: antes se aparta una copia en
 * data/danados/ y se avisa, para poder recuperar a mano el banco, los puntos o los pagos.
 */
import fs from 'fs';
import path from 'path';
import { reportError } from './alerts';

const DIR = path.join(process.cwd(), 'data', 'danados');

/** Copia el archivo dañado y avisa. Nunca lanza. No hace nada si el archivo no existe. */
export function keepDamagedFile(file: string, label: string, err: unknown): void {
  let where = 'no se pudo guardar una copia';
  try {
    if (!fs.existsSync(file)) return;
    fs.mkdirSync(DIR, { recursive: true });
    // La carpeta de origen distingue p. ej. points/<id>.json de bank/<id>.json.
    const name = `${path.basename(path.dirname(file))}-${path.basename(file, '.json')}-${Date.now()}.json`;
    fs.copyFileSync(file, path.join(DIR, name));
    where = `copia en data/danados/${name}`;
  } catch (copyErr) {
    console.error('No se pudo apartar el archivo dañado:', copyErr);
  }
  void reportError(`Datos dañados · ${label}`, new Error(`${(err as Error)?.message ?? String(err)} (${where})`));
}

/** Borra las copias de un servidor (retención de datos). */
export function purgeDamagedFiles(guildId: string): void {
  if (!/^\d{5,25}$/.test(guildId) || !fs.existsSync(DIR)) return;
  for (const f of fs.readdirSync(DIR)) if (f.includes(`-${guildId}-`)) fs.unlinkSync(path.join(DIR, f));
}
