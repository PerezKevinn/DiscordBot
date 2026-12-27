/**
 * Vigila las copias de seguridad: deploy/backup.sh deja en data/backup-status.json cuándo hizo la
 * última y si también salió del VPS. Avisa si hace más de 36 h de la última (cada día) o si no salen
 * del VPS (cada semana). Solo en producción.
 */
import fs from 'fs';
import path from 'path';
import { reportError } from './alerts';

const FILE = path.join(process.cwd(), 'data', 'backup-status.json');
const HOUR_MS = 60 * 60 * 1000;
const STALE_MS = 36 * HOUR_MS;

export interface BackupStatus {
  at: number;
  offsite: boolean;
}

/** Qué falla con las copias, o null si todo está bien. */
export function backupProblem(s: BackupStatus | null, now = Date.now()): 'missing' | 'stale' | 'local-only' | null {
  if (!s || !Number.isFinite(s.at)) return 'missing';
  if (now - s.at > STALE_MS) return 'stale';
  return s.offsite === true ? null : 'local-only';
}

const TEXT = {
  missing: 'No hay ninguna copia de seguridad de data/. Ejecuta deploy/backup.sh y revisa el cron (crontab -l).',
  stale: 'La última copia de seguridad tiene más de 36 h. Revisa el cron (crontab -l) y ~/backups/backup.log.',
  'local-only': 'Las copias solo están en el VPS: si se pierde el disco, se pierden también. Configura rclone y pon RCLONE_REMOTE en el .env.',
};

function read(): BackupStatus | null {
  try {
    const raw = JSON.parse(fs.readFileSync(FILE, 'utf-8')) as { at: number; offsite: boolean };
    return { at: raw.at * 1000, offsite: raw.offsite }; // El script guarda segundos.
  } catch {
    return null;
  }
}

export function startBackupCheck(): void {
  if (process.env.NODE_ENV !== 'production') return;
  let lastLocalOnly = 0;
  const run = () => {
    const p = backupProblem(read());
    if (!p) return;
    if (p === 'local-only') {
      if (Date.now() - lastLocalOnly < 7 * 24 * HOUR_MS) return;
      lastLocalOnly = Date.now();
    }
    void reportError('Copias de seguridad', new Error(TEXT[p]));
  };
  setTimeout(run, 10 * 60 * 1000).unref();
  setInterval(run, 24 * HOUR_MS).unref();
}
