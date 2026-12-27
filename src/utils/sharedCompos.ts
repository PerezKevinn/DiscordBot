/**
 * Compos compartidas: un contenido (roles, cupos, builds y swaps) se guarda con un código corto
 * ("MU-7KQ3-PX9A") que cualquier servidor puede ver e importar, desde Discord (/compo) o el panel.
 *
 * Al importar, la compo pasa por la misma validación que el panel (contentSchema): ítems del
 * catálogo en su hueco, textos limpios y límites de roles y cupos.
 *
 * Estado en data/compos-compartidas.json: { codes: { <código>: SharedCompo } }. La misma compo
 * compartida dos veces devuelve el mismo código. Los códigos sin usar en UNUSED_TTL_MS se borran.
 */
import crypto from 'crypto';
import fs from 'fs';
import path from 'path';
import { keepDamagedFile } from './damagedFiles';
import { ContentTypeConfig, GuildConfig } from '../types/ping';
import { ContentInput, contentSchema, firstIssue, newContentId, toContentType } from '../panel/validation';
import { splitRoleLabel } from './ui';

const STORE = path.join(process.cwd(), 'data', 'compos-compartidas.json');
const UNUSED_TTL_MS = 180 * 24 * 60 * 60 * 1000;
const MAX_CODES = 20_000;
const CODE_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'; // Sin 0/O ni 1/I, que se confunden al copiarlos.
const CODE_RE = /^MU-[A-HJ-NP-Z2-9]{4}-[A-HJ-NP-Z2-9]{4}$/;

/** Compo guardada con su código. */
export interface SharedCompo {
  code: string;
  /** La compo tal como la acepta el panel (ContentInput sin validar, que se valida al importar). */
  content: Record<string, unknown>;
  /** Huella del contenido, para devolver el mismo código si se comparte otra vez. */
  hash: string;
  /** Nombre del servidor que la compartió, para mostrar de dónde viene. */
  fromGuild: string;
  createdAt: number;
  lastUsedAt: number;
  imports: number;
}

interface Store {
  codes: Record<string, SharedCompo>;
}

/** Error con un mensaje apto para mostrar al usuario tal cual. */
export class ShareError extends Error {}

// ---------- Formato ----------

/** Pasa una plantilla del bot al formato que acepta el panel, que es el que viaja en el código. */
export function toShareable(c: ContentTypeConfig): Record<string, unknown> {
  return {
    name: c.name,
    emoji: c.emoji,
    subtitle: c.subtitle,
    accentColor: c.accentColor,
    defaultGearTier: c.defaultGearTier,
    defaultMount: c.defaultMount,
    defaultZone: c.defaultZone,
    roles: c.roles.map((r) => {
      const { name, weapons } = splitRoleLabel(r.label);
      // El encantamiento solo si lo hay, para que una compo ya compartida siga dando el mismo código.
      return {
        name,
        weapons: weapons ?? '',
        emoji: r.emoji,
        maxSlots: r.maxSlots,
        description: r.description ?? '',
        build: r.build ?? {},
        ...(r.enchant && Object.keys(r.enchant).length ? { enchant: r.enchant } : {}),
        swaps: r.swaps ?? [],
      };
    }),
    partySize: c.partySize ?? null,
    createVoice: c.createVoice ?? true,
    // Solo si tiene límite, para que una compo ya compartida siga dando el mismo código.
    ...(c.voiceLimit ? { voiceLimit: c.voiceLimit } : {}),
    createThread: c.createThread ?? true,
  };
}

/** Valida una compo compartida. Lanza ShareError con el primer problema si no es válida. */
export function validateShared(content: Record<string, unknown>): ContentInput {
  const r = contentSchema.safeParse(content);
  if (!r.success) throw new ShareError(`La compo del código no es válida: ${firstIssue(r.error)}`);
  return r.data;
}

/** Normaliza lo que escribe el usuario: "mu 7kq3 px9a" → "MU-7KQ3-PX9A". Devuelve null si no lo parece. */
export function normalizeCode(raw: string): string | null {
  const chars = raw.toUpperCase().replace(/[^A-Z0-9]/g, '');
  const body = chars.startsWith('MU') ? chars.slice(2) : chars;
  if (body.length !== 8) return null;
  const code = `MU-${body.slice(0, 4)}-${body.slice(4)}`;
  return CODE_RE.test(code) ? code : null;
}

// ---------- Almacenamiento ----------

let store: Store | null = null;

function load(): Store {
  if (store) return store;
  try {
    store = fs.existsSync(STORE) ? (JSON.parse(fs.readFileSync(STORE, 'utf-8')) as Store) : { codes: {} };
    store.codes ||= {};
  } catch (err) {
    keepDamagedFile(STORE, 'compos compartidas', err);
    store = { codes: {} };
  }
  return store;
}

function persist(now = Date.now()) {
  const s = load();
  // Fuera los códigos sin usar hace mucho y, si sobran, los usados hace más tiempo.
  for (const [code, c] of Object.entries(s.codes)) if (now - c.lastUsedAt > UNUSED_TTL_MS) delete s.codes[code];
  const all = Object.values(s.codes);
  if (all.length > MAX_CODES) {
    for (const c of all.sort((a, b) => a.lastUsedAt - b.lastUsedAt).slice(0, all.length - MAX_CODES)) delete s.codes[c.code];
  }
  try {
    fs.mkdirSync(path.dirname(STORE), { recursive: true });
    fs.writeFileSync(`${STORE}.tmp`, JSON.stringify(s), 'utf-8');
    fs.renameSync(`${STORE}.tmp`, STORE);
  } catch (err) {
    console.error('No se pudieron guardar las compos compartidas:', err);
  }
}

function randomCode(): string {
  const chars = [...crypto.randomBytes(8)].map((b) => CODE_ALPHABET[b % CODE_ALPHABET.length]).join('');
  return `MU-${chars.slice(0, 4)}-${chars.slice(4)}`;
}

/** Comparte un contenido y devuelve su código. La misma compo devuelve siempre el mismo código. */
export function shareContent(c: ContentTypeConfig, fromGuild: string, now = Date.now()): string {
  const content = toShareable(c);
  validateShared(content);
  const hash = crypto.createHash('sha256').update(JSON.stringify(content)).digest('hex').slice(0, 32);
  const s = load();
  const existing = Object.values(s.codes).find((x) => x.hash === hash);
  if (existing) {
    existing.lastUsedAt = now;
    persist(now);
    return existing.code;
  }
  let code = randomCode();
  while (s.codes[code]) code = randomCode();
  s.codes[code] = { code, content, hash, fromGuild: fromGuild.slice(0, 100), createdAt: now, lastUsedAt: now, imports: 0 };
  persist(now);
  return code;
}

/** Compo de un código, o null si no existe (o ya caducó). Acepta el código como lo escriba el usuario. */
export function getShared(raw: string): SharedCompo | null {
  const code = normalizeCode(raw);
  return code ? (load().codes[code] ?? null) : null;
}

/**
 * Importa la compo de un código en un servidor: como contenido nuevo o sustituyendo uno existente
 * (se conserva su id, así que los pings y los ajustes que lo usan siguen funcionando).
 * @param maxContents límite de contenidos del plan, para no pasarse al crear uno nuevo.
 * @returns el contenido ya listo para guardar con ConfigManager.upsertContentType.
 */
export function importShared(raw: string, config: GuildConfig, opts: { replaceId?: string; maxContents: number }, now = Date.now()): ContentTypeConfig {
  const shared = getShared(raw);
  if (!shared) throw new ShareError('No existe ese código, o caducó por no usarse en meses. Pide uno nuevo a quien te lo pasó.');
  // El canal de publicación es de cada servidor: nunca viaja en un código.
  const { channelId: _ignored, ...input } = validateShared(shared.content);
  let id: string;
  if (opts.replaceId) {
    if (!config.contentTypes.some((c) => c.id === opts.replaceId)) throw new ShareError('Ese contenido ya no existe.');
    id = opts.replaceId;
  } else {
    if (config.contentTypes.length >= opts.maxContents) {
      throw new ShareError(`Tu plan permite ${opts.maxContents} contenidos y ya los tienes. Importa sustituyendo uno, o borra alguno.`);
    }
    id = newContentId(input.name, config.contentTypes);
  }
  shared.imports++;
  shared.lastUsedAt = now;
  persist(now);
  // Al sustituir un contenido se conserva su canal de publicación.
  const keepChannel = opts.replaceId ? config.contentTypes.find((c) => c.id === opts.replaceId)?.channelId : undefined;
  return toContentType(id, { ...input, channelId: keepChannel ?? null });
}
