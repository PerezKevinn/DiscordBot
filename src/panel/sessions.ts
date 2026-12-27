/**
 * Sesiones del panel. Se guardan cifradas (AES-256-GCM, clave derivada de SESSION_SECRET) para que un
 * despliegue no cierre la sesión de todos. El token de acceso de Discord nunca se escribe en disco:
 * una sesión recuperada funciona sin él, y solo se vuelve a pedir el login cuando hay que renovar la
 * lista de servidores. El archivo va en data/cache, que no entra en las copias de seguridad.
 */
import crypto from 'crypto';
import fs from 'fs';
import path from 'path';

/** Servidor tal como lo devuelve GET /users/@me/guilds; permissions es un bitfield en texto. */
export interface DiscordGuildSummary {
  id: string;
  name: string;
  icon: string | null;
  owner: boolean;
  permissions: string;
}

/** Sesión de un usuario del panel. La cookie solo lleva el id; el resto se queda en el servidor. */
export interface PanelSession {
  id: string;
  userId: string;
  username: string;
  globalName: string | null;
  avatar: string | null;
  /** Vacío en las sesiones recuperadas tras un reinicio. */
  accessToken: string;
  tokenExpiresAt: number;
  /** Lista de servidores en caché; server.ts la refresca cuando caduca. */
  guilds: DiscordGuildSummary[];
  guildsFetchedAt: number;
  createdAt: number;
  lastSeenAt: number;
}

/** Nombre de la cookie firmada que lleva el id de sesión. */
export const SESSION_COOKIE = 'massup_session';
/** Duración máxima de una sesión desde el login. */
export const SESSION_TTL_MS = 7 * 24 * 60 * 60 * 1000;
// Una sesión sin actividad durante un día caduca aunque no haya llegado a SESSION_TTL_MS.
const IDLE_TTL_MS = 24 * 60 * 60 * 1000;

const sessions = new Map<string, PanelSession>();

// ---------- Guardado ----------
const FILE = path.join(process.cwd(), 'data', 'cache', 'panel-sessions.bin');
let key: Buffer | null = null;
let dirty = false;

function save() {
  if (!key) return;
  dirty = false;
  try {
    const plain = JSON.stringify([...sessions.values()].map((s) => ({ ...s, accessToken: '' })));
    const iv = crypto.randomBytes(12);
    const cipher = crypto.createCipheriv('aes-256-gcm', key, iv);
    const body = Buffer.concat([cipher.update(plain, 'utf-8'), cipher.final()]);
    fs.mkdirSync(path.dirname(FILE), { recursive: true });
    fs.writeFileSync(`${FILE}.tmp`, Buffer.concat([iv, cipher.getAuthTag(), body]), { mode: 0o600 });
    fs.renameSync(`${FILE}.tmp`, FILE);
  } catch (err) {
    console.warn('[Panel] No se pudieron guardar las sesiones:', (err as Error).message);
  }
}

/**
 * Activa el guardado y recupera las sesiones del arranque anterior. Si el archivo no se puede
 * descifrar (cambió SESSION_SECRET o está dañado), se empieza sin sesiones: solo hay que volver a entrar.
 */
export function openSessionStore(secret: string): number {
  key = Buffer.from(crypto.hkdfSync('sha256', secret, '', 'massup-panel-sessions', 32));
  if (!fs.existsSync(FILE)) return 0;
  try {
    const raw = fs.readFileSync(FILE);
    const d = crypto.createDecipheriv('aes-256-gcm', key, raw.subarray(0, 12), { authTagLength: 16 });
    d.setAuthTag(raw.subarray(12, 28));
    const list = JSON.parse(Buffer.concat([d.update(raw.subarray(28)), d.final()]).toString('utf-8')) as PanelSession[];
    for (const s of list) {
      if (sessions.has(s.id)) continue;
      sessions.set(s.id, s);
      if (expired(s, Date.now())) sessions.delete(s.id);
    }
  } catch {
    console.warn('[Panel] Sesiones guardadas ilegibles: habrá que volver a iniciar sesión.');
  }
  return sessions.size;
}

// La última actividad no se guarda en cada petición: cada 5 min y al apagarse.
setInterval(() => dirty && save(), 5 * 60 * 1000).unref();
process.on('exit', () => {
  if (dirty && fs.existsSync(path.dirname(FILE))) save();
});

function expired(s: PanelSession, now: number): boolean {
  return now - s.createdAt > SESSION_TTL_MS || now - s.lastSeenAt > IDLE_TTL_MS || now > s.tokenExpiresAt;
}

/** Crea una sesión con un id aleatorio de 256 bits. */
export function createSession(data: Omit<PanelSession, 'id' | 'createdAt' | 'lastSeenAt'>): PanelSession {
  const id = crypto.randomBytes(32).toString('base64url');
  const now = Date.now();
  const session: PanelSession = { ...data, id, createdAt: now, lastSeenAt: now };
  sessions.set(id, session);
  save();
  return session;
}

/**
 * Devuelve la sesión si sigue vigente y renueva su última actividad. Borra la sesión si caducó
 * por tiempo total, por inactividad o porque venció el token de Discord.
 */
export function getSession(id: string | undefined): PanelSession | undefined {
  if (!id) return undefined;
  const s = sessions.get(id);
  if (!s) return undefined;
  const now = Date.now();
  if (expired(s, now)) {
    sessions.delete(id);
    dirty = true;
    return undefined;
  }
  s.lastSeenAt = now;
  dirty = true;
  return s;
}

/** Cierra la sesión (logout). */
export function destroySession(id: string | undefined): void {
  if (id && sessions.delete(id)) save();
}

// Limpieza periódica de las sesiones caducadas: getSession las borra al consultarlas.
// Con expired y no con getSession, que contaría como actividad y la sesión nunca caducaría.
setInterval(() => {
  for (const [id, s] of sessions) if (expired(s, Date.now()) && sessions.delete(id)) dirty = true;
}, 60 * 60 * 1000).unref();
