/**
 * Almacenamiento de la config y los pings de cada servidor en SQLite (data/massup.db, tablas
 * guild_configs y pings), con caché en memoria. Es el único módulo que lee y escribe esas tablas.
 * También guarda en memoria los borradores del asistente de pings.
 *
 * Hasta dic. 2026 todo esto vivía en data/guilds/*.json y data/pings/*.json. Al primer uso se
 * importan esos archivos a la base y las carpetas se mueven a data/json-migrado/ (ver importJsonFiles).
 */
import fs from 'fs';
import path from 'path';
import { getDb, transaction } from './db';
import { cloneDefaultContentTypes, starterContentTypes } from '../data/defaultTemplates';
import { getLimits, PLAN_LIMITS } from './plans';
import { ActivePing, ContentTypeConfig, DraftPingSession, GuildConfig, RoleTemplate } from '../types/ping';
import { evictPoints, purgePoints } from './points';
import { evictLoot, purgeLoot } from './loot';
import { evictBank, purgeBank } from './bank';
import { evictTickets, purgeTickets } from './tickets';
import { evictLinks, purgeLinks } from './albionLinks';
import { purgeKillfeed } from './killfeed';
import { purgeRoutes } from './routes';
import { keepDamagedText, purgeArchivedJson, purgeDamagedFiles } from './damagedFiles';
import { purgeAudit } from './audit';
import { purgeNetwork } from './network';
import { evictRegears, purgeRegears } from './regear';

const DATA_DIR = path.join(process.cwd(), 'data');
// Carpetas de JSON de antes de SQLite: se importan una vez y se archivan en MIGRATED_DIR.
const GUILDS_DIR = path.join(DATA_DIR, 'guilds');
const PINGS_DIR = path.join(DATA_DIR, 'pings');
const MIGRATED_DIR = path.join(DATA_DIR, 'json-migrado');

// Archivos de la versión anterior (un solo servidor). Se migran al primer arranque.
const LEGACY_CONFIG_PATH = path.join(DATA_DIR, 'config.json');
const LEGACY_PINGS_PATH = path.join(DATA_DIR, 'active_pings.json');

/** Tiempo que se conservan en disco los pings cerrados o cancelados. */
export const CLOSED_PING_TTL_MS =3 * 24 * 60 * 60 * 1000;

/** Paleta por defecto del banner y los embeds. */
export const DEFAULT_COLORS: GuildConfig['colors'] = {
  primaryBlack: '#0A0A0D',
  secondaryBlack: '#14141A',
  goldPrimary: '#D4AF37',
  goldLight: '#FFE57F',
  goldDark: '#8A6D1B',
  embedHex: 0xd4af37,
};

// Borradores de los Callers que están armando un ping, con clave `${guildId}:${userId}`.
// Caducan a los 45 min sin tocarlos para que la memoria no crezca sin límite.
const DRAFT_TTL_MS = 45 * 60 * 1000;
const draftSessions = new Map<string, { draft: DraftPingSession; at: number }>();
setInterval(() => {
  const now = Date.now();
  for (const [k, v] of draftSessions) if (now - v.at > DRAFT_TTL_MS) draftSessions.delete(k);
}, 10 * 60 * 1000).unref();

const configCache = new Map<string, GuildConfig>();
const pingsCache = new Map<string, Record<string, ActivePing>>();

// Los ids de servidor son snowflakes de Discord. Se validan igual que cuando eran nombres de archivo
// para no guardar basura con ids manipulados (y porque logos/ sigue usándolos como nombre).
function isValidGuildId(guildId: string): boolean {
  return /^\d{5,25}$/.test(guildId);
}

function checkGuildId(guildId: string): string {
  if (!isValidGuildId(guildId)) throw new Error(`guildId inválido: ${guildId}`);
  return guildId;
}

// --- Acceso a SQLite ---

let jsonImportChecked = false;

/** Conexión a la base. La primera vez importa los JSON antiguos, si quedan. */
function store() {
  const db = getDb();
  if (!jsonImportChecked) {
    jsonImportChecked = true;
    ConfigManager.importJsonFiles();
  }
  return db;
}

function readConfigRow(guildId: string): GuildConfig | null {
  const row = store().prepare('SELECT data FROM guild_configs WHERE guild_id = ?').get(checkGuildId(guildId)) as { data: string } | undefined;
  return row ? (JSON.parse(row.data) as GuildConfig) : null;
}

function writeConfigRow(config: GuildConfig) {
  store()
    .prepare(
      `INSERT INTO guild_configs (guild_id, data, updated_at) VALUES (?, ?, ?)
       ON CONFLICT (guild_id) DO UPDATE SET data = excluded.data, updated_at = excluded.updated_at`
    )
    .run(checkGuildId(config.guildId), JSON.stringify(config), Date.now());
}

function writePingRow(guildId: string, ping: ActivePing, ifMissing = false) {
  store()
    .prepare(
      `INSERT INTO pings (guild_id, ping_id, status, created_at, closed_at, data, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?)
       ON CONFLICT (guild_id, ping_id) DO ${ifMissing ? 'NOTHING' : `UPDATE SET status = excluded.status, created_at = excluded.created_at,
         closed_at = excluded.closed_at, data = excluded.data, updated_at = excluded.updated_at`}`
    )
    .run(checkGuildId(guildId), ping.id, ping.status ?? null, ping.createdAt ?? null, ping.closedAt ?? null, JSON.stringify(ping), Date.now());
}

function readJsonFile<T>(file: string): T | null {
  try {
    return JSON.parse(fs.readFileSync(file, 'utf-8')) as T;
  } catch (err) {
    console.warn(`⚠️ No se pudo leer ${path.relative(process.cwd(), file)}; se archiva sin importar:`, err);
    return null;
  }
}

// Mueve una carpeta de JSON ya importada a data/json-migrado/, sin pisar una archivada antes.
function archiveDir(dir: string) {
  fs.mkdirSync(MIGRATED_DIR, { recursive: true });
  let dest = path.join(MIGRATED_DIR, path.basename(dir));
  if (fs.existsSync(dest)) dest = `${dest}-${Date.now()}`;
  fs.renameSync(dir, dest);
}

function buildDefaultConfig(guildId: string, guildName: string): GuildConfig {
  return {
    guildId,
    guildName: guildName.toUpperCase().slice(0, 40),
    guildTag: '',
    motto: 'ARMEN PARTY • ANÓTENSE EN SU ROL',
    colors: { ...DEFAULT_COLORS },
    pingRoles: {},
    plan: 'free',
    // Un servidor nuevo es gratis: arranca con las plantillas que caben en Aprendiz.
    contentTypes: starterContentTypes(PLAN_LIMITS.free.maxContentTypes),
    createdAt: Date.now(),
  };
}

/** Acceso a la config, los pings y los borradores de cada servidor. Todos los métodos son estáticos. */
export class ConfigManager {
  /**
   * Migra config.json y active_pings.json de la versión de un solo servidor al servidor indicado
   * (GUILD_ID del .env). No hace nada si ya se migró o si ese servidor ya tiene config.
   */
  public static migrateLegacy(targetGuildId: string | undefined): void {
    store(); // Importa antes los JSON por servidor, por si ese servidor ya tenía config.
    if (!fs.existsSync(LEGACY_CONFIG_PATH)) return;
    if (!targetGuildId || !isValidGuildId(targetGuildId)) {
      console.warn('⚠️ Hay un data/config.json antiguo pero no hay GUILD_ID válido en .env para migrarlo.');
      return;
    }
    if (readConfigRow(targetGuildId)) return;

    const legacy = JSON.parse(fs.readFileSync(LEGACY_CONFIG_PATH, 'utf-8'));
    const migrated: GuildConfig = {
      ...buildDefaultConfig(targetGuildId, legacy.guildName || 'MI GREMIO'),
      guildName: legacy.guildName,
      guildTag: legacy.guildTag || '',
      motto: legacy.motto || '',
      colors: { ...DEFAULT_COLORS, ...(legacy.colors || {}) },
      voiceCategoryId: legacy.voiceCategoryId,
      pingTargetChannelId: legacy.pingTargetChannelId,
      defaultPingRoleId: legacy.defaultPingRoleId,
      contentTypes: legacy.contentTypes?.length ? legacy.contentTypes : cloneDefaultContentTypes(),
      // El servidor original del dueño ya tenía marca propia; se le da Premium para conservarla.
      plan: 'premium',
    };
    writeConfigRow(migrated);

    if (fs.existsSync(LEGACY_PINGS_PATH)) {
      try {
        const pings = JSON.parse(fs.readFileSync(LEGACY_PINGS_PATH, 'utf-8')) as Record<string, ActivePing>;
        transaction(() => {
          for (const p of Object.values(pings)) {
            p.guildId = targetGuildId;
            writePingRow(targetGuildId, p);
          }
        });
        fs.renameSync(LEGACY_PINGS_PATH, `${LEGACY_PINGS_PATH}.migrated`);
      } catch (err) {
        console.warn('No se pudieron migrar los pings antiguos:', err);
      }
    }
    fs.renameSync(LEGACY_CONFIG_PATH, `${LEGACY_CONFIG_PATH}.migrated`);
    console.log(`📦 Config antigua migrada al servidor ${targetGuildId}.`);
  }

  /**
   * Importa a SQLite los JSON de antes (data/guilds/*.json y data/pings/*.json) y mueve esas
   * carpetas a data/json-migrado/. Lo que ya esté en la base no se pisa, así que repetirlo es seguro.
   * Se ejecuta solo al primer uso; también a mano con `npm run db:migrate`.
   */
  public static importJsonFiles(): { configs: number; pings: number; skipped: string[] } {
    jsonImportChecked = true; // Lo que sigue usa store(): que no vuelva a entrar aquí.
    const result = { configs: 0, pings: 0, skipped: [] as string[] };
    const filesIn = (dir: string) =>
      fs.existsSync(dir) ? fs.readdirSync(dir).filter((f) => f.endsWith('.json')) : [];
    const guildFiles = filesIn(GUILDS_DIR);
    const pingFiles = filesIn(PINGS_DIR);
    if (!fs.existsSync(GUILDS_DIR) && !fs.existsSync(PINGS_DIR)) return result;

    const db = getDb();
    transaction(() => {
      for (const f of guildFiles) {
        const guildId = f.replace(/\.json$/, '');
        const config = isValidGuildId(guildId) ? readJsonFile<GuildConfig>(path.join(GUILDS_DIR, f)) : null;
        if (!config) {
          result.skipped.push(`guilds/${f}`);
          continue;
        }
        config.guildId = guildId;
        const inserted = db
          .prepare('INSERT INTO guild_configs (guild_id, data, updated_at) VALUES (?, ?, ?) ON CONFLICT (guild_id) DO NOTHING')
          .run(guildId, JSON.stringify(config), Date.now());
        result.configs += Number(inserted.changes);
      }
      for (const f of pingFiles) {
        const guildId = f.replace(/\.json$/, '');
        const pings = isValidGuildId(guildId) ? readJsonFile<Record<string, ActivePing>>(path.join(PINGS_DIR, f)) : null;
        if (!pings || typeof pings !== 'object') {
          result.skipped.push(`pings/${f}`);
          continue;
        }
        for (const [id, ping] of Object.entries(pings)) {
          if (!ping || typeof ping !== 'object') continue;
          ping.id ||= id;
          ping.guildId = guildId;
          const before = db.prepare('SELECT 1 FROM pings WHERE guild_id = ? AND ping_id = ?').get(guildId, ping.id);
          writePingRow(guildId, ping, true);
          if (!before) result.pings++;
        }
      }
    }, db);

    // Solo se archivan cuando la transacción terminó bien: si algo falla, los JSON siguen donde estaban.
    for (const dir of [GUILDS_DIR, PINGS_DIR]) if (fs.existsSync(dir)) archiveDir(dir);
    console.log(
      `📦 JSON importados a SQLite: ${result.configs} configs y ${result.pings} pings.` +
        (result.skipped.length ? ` Sin importar (dañados): ${result.skipped.join(', ')}.` : '') +
        ' Los originales quedan en data/json-migrado/.'
    );
    return result;
  }

  // --- Config por servidor ---

  /**
   * Devuelve la config del servidor, desde caché o disco. Si no existe la crea con los valores por
   * defecto y la guarda, así que nunca devuelve undefined.
   * @param guildNameHint Nombre que se usa solo al crear la config.
   */
  public static getConfig(guildId: string, guildNameHint = 'MI GREMIO'): GuildConfig {
    const cached = configCache.get(guildId);
    if (cached) return cached;

    let config = readConfigRow(guildId);
    if (config) {
      config.pingRoles ||= {};
      config.plan ||= 'free';
      config.colors = { ...DEFAULT_COLORS, ...(config.colors || {}) };
    } else {
      config = buildDefaultConfig(checkGuildId(guildId), guildNameHint);
      writeConfigRow(config);
    }
    configCache.set(guildId, config);
    return config;
  }

  /** Guarda la URL del icono actual del servidor (logo del banner en plan gratis) si cambió. */
  public static syncGuildIcon(config: GuildConfig, guild: { iconURL(options?: { extension?: 'png'; size?: 256 }): string | null }): void {
    const icon = guild.iconURL({ extension: 'png', size: 256 }) ?? undefined;
    if (config.iconUrl !== icon) {
      config.iconUrl = icon;
      this.saveConfig(config);
    }
  }

  /** Actualiza la caché y guarda la config en la base. */
  public static saveConfig(config: GuildConfig): void {
    configCache.set(config.guildId, config);
    writeConfigRow(config);
  }

  public static getContentType(guildId: string, id: string): ContentTypeConfig | undefined {
    return this.getConfig(guildId).contentTypes.find((c) => c.id === id);
  }

  /** Sustituye la plantilla de contenido con el mismo id o la añade al final. */
  public static upsertContentType(guildId: string, content: ContentTypeConfig): void {
    const config = this.getConfig(guildId);
    const index = config.contentTypes.findIndex((c) => c.id === content.id);
    if (index >= 0) config.contentTypes[index] = content;
    else config.contentTypes.push(content);
    this.saveConfig(config);
  }

  /** Intercambia dos plantillas de sitio (el orden decide cuáles se usan si el plan no las cubre todas). */
  public static swapContentTypes(guildId: string, a: string, b: string): boolean {
    const config = this.getConfig(guildId);
    const list = [...config.contentTypes];
    const i = list.findIndex((c) => c.id === a);
    const j = list.findIndex((c) => c.id === b);
    if (i < 0 || j < 0) return false;
    [list[i], list[j]] = [list[j], list[i]];
    config.contentTypes = list;
    this.saveConfig(config);
    return true;
  }

  /** Borra una plantilla y su rol de aviso. Devuelve false si no existía. */
  public static deleteContentType(guildId: string, id: string): boolean {
    const config = this.getConfig(guildId);
    const prevLen = config.contentTypes.length;
    config.contentTypes = config.contentTypes.filter((c) => c.id !== id);
    if (config.contentTypes.length === prevLen) return false;
    delete config.pingRoles[id];
    if (config.pingMentions) delete config.pingMentions[id];
    this.saveConfig(config);
    return true;
  }

  /** Sustituye la compo de roles de una plantilla. Devuelve false si la plantilla no existe. */
  public static updateContentRoles(guildId: string, contentId: string, roles: RoleTemplate[]): boolean {
    const config = this.getConfig(guildId);
    const content = config.contentTypes.find((c) => c.id === contentId);
    if (!content) return false;
    content.roles = roles;
    this.saveConfig(config);
    return true;
  }

  /** Vuelve a las plantillas por defecto y borra los roles de aviso por contenido (los canales de los que siguen se conservan). */
  public static resetContentTypes(guildId: string): void {
    const config = this.getConfig(guildId);
    // Los contenidos que siguen existiendo (mismo id) conservan su canal de publicación.
    const channels = new Map(config.contentTypes.filter((c) => c.channelId).map((c) => [c.id, c.channelId!]));
    // Solo las que caben en su plan; con un plan mayor, todas.
    config.contentTypes = starterContentTypes(getLimits(config).maxContentTypes).map((c) => (channels.has(c.id) ? { ...c, channelId: channels.get(c.id) } : c));
    config.pingRoles = {};
    config.pingMentions = {};
    this.saveConfig(config);
  }

  // --- Pings por servidor ---

  /**
   * Pings guardados del servidor, indexados por id. Incluye los cerrados que aún no han caducado.
   * Devuelve el objeto de la caché: modificarlo sin llamar a savePing no persiste el cambio.
   */
  public static getActivePings(guildId: string): Record<string, ActivePing> {
    const cached = pingsCache.get(guildId);
    if (cached) return cached;

    const rows = store().prepare('SELECT ping_id, data FROM pings WHERE guild_id = ?').all(checkGuildId(guildId)) as { ping_id: string; data: string }[];
    const pings: Record<string, ActivePing> = {};
    for (const row of rows) {
      try {
        pings[row.ping_id] = JSON.parse(row.data) as ActivePing;
      } catch (err) {
        // Fila dañada: se aparta una copia y se ignora ese ping en vez de tumbar el bot.
        keepDamagedText(`pings-${guildId}`, row.data, `ping ${row.ping_id} de ${guildId}`, err);
      }
    }
    pingsCache.set(guildId, pings);
    this.pruneClosedPings(guildId);
    return pings;
  }

  /**
   * Borra de memoria y de la base los pings cerrados hace más de CLOSED_PING_TTL_MS.
   * Se llama al cargar y periódicamente desde la limpieza automática. Devuelve cuántos borró.
   */
  public static pruneClosedPings(guildId: string, now = Date.now()): number {
    const pings = pingsCache.get(guildId);
    if (!pings) return 0;
    const expired: string[] = [];
    for (const [id, p] of Object.entries(pings)) {
      const done = p.status === 'CLOSED' || p.status === 'CANCELLED';
      if (done && now - (p.closedAt || p.createdAt) > CLOSED_PING_TTL_MS) expired.push(id);
    }
    if (expired.length === 0) return 0;
    const del = store().prepare('DELETE FROM pings WHERE guild_id = ? AND ping_id = ?');
    transaction(() => {
      for (const id of expired) del.run(guildId, id);
    });
    for (const id of expired) delete pings[id];
    return expired.length;
  }

  /** Pings abiertos o en ruta; es lo que cuenta para el límite del plan. */
  public static countOpenPings(guildId: string): number {
    return Object.values(this.getActivePings(guildId)).filter(
      (p) => p.status === 'OPEN' || p.status === 'IN_PROGRESS'
    ).length;
  }

  public static getPing(guildId: string, pingId: string): ActivePing | undefined {
    return this.getActivePings(guildId)[pingId];
  }

  /** Guarda el ping en la caché y su fila en la base. */
  public static savePing(guildId: string, ping: ActivePing): void {
    const pings = this.getActivePings(guildId);
    ping.guildId = guildId;
    writePingRow(guildId, ping);
    pings[ping.id] = ping;
  }

  /** Borra un ping que no llegó a publicarse. */
  public static deletePing(guildId: string, pingId: string): void {
    delete this.getActivePings(guildId)[pingId];
    store().prepare('DELETE FROM pings WHERE guild_id = ? AND ping_id = ?').run(guildId, pingId);
  }

  // --- Borradores del asistente paso a paso, separados por servidor ---

  /** Borrador en curso del Caller, o undefined si no hay o caducó. */
  public static getDraft(guildId: string, callerId: string): DraftPingSession | undefined {
    const entry = draftSessions.get(`${guildId}:${callerId}`);
    if (!entry) return undefined;
    if (Date.now() - entry.at > DRAFT_TTL_MS) {
      draftSessions.delete(`${guildId}:${callerId}`);
      return undefined;
    }
    return entry.draft;
  }

  public static setDraft(guildId: string, callerId: string, draft: DraftPingSession): void {
    draftSessions.set(`${guildId}:${callerId}`, { draft, at: Date.now() });
  }

  public static clearDraft(guildId: string, callerId: string): void {
    draftSessions.delete(`${guildId}:${callerId}`);
  }

  /** Libera la caché de un servidor (p. ej. cuando expulsan al bot). Los datos guardados se conservan. */
  public static evictGuild(guildId: string): void {
    configCache.delete(guildId);
    pingsCache.delete(guildId);
    evictPoints(guildId);
    evictLoot(guildId);
    evictTickets(guildId);
    evictLinks(guildId);
    evictRegears(guildId);
    evictBank(guildId);
  }

  // --- Retención de datos (ver utils/dataRetention.ts) ---

  /** IDs de todos los servidores con datos guardados. */
  public static listStoredGuildIds(): string[] {
    const rows = store().prepare('SELECT guild_id FROM guild_configs ORDER BY guild_id').all() as { guild_id: string }[];
    return rows.map((r) => r.guild_id);
  }

  /** Lee la config de la base sin crearla ni cachearla (null si no existe o está dañada). */
  public static peekConfig(guildId: string): GuildConfig | null {
    try {
      return readConfigRow(guildId);
    } catch {
      return null;
    }
  }

  /** Marca que el bot salió del servidor; sus datos se borran pasado el plazo de retención. */
  public static markGuildLeft(guildId: string, at = Date.now()): void {
    const config = configCache.get(guildId) ?? this.peekConfig(guildId);
    if (config && !config.leftAt) {
      config.leftAt = at;
      writeConfigRow(config);
    }
    this.evictGuild(guildId);
  }

  /** El bot volvió al servidor: se cancela el borrado pendiente. */
  public static clearGuildLeft(guildId: string): void {
    const config = this.peekConfig(guildId);
    if (config?.leftAt) {
      delete config.leftAt;
      delete config.planOnly;
      writeConfigRow(config);
      this.evictGuild(guildId);
    }
  }

  /** Borra los datos de un servidor que se fue y deja solo su plan por tiempo, por si vuelve antes de que venza. */
  public static purgeKeepingPlan(config: GuildConfig): void {
    this.purgeGuild(config.guildId);
    const { plan, premiumTier, premiumUntil, premiumSource, leftAt } = config;
    writeConfigRow({ ...buildDefaultConfig(config.guildId, config.guildName), plan, premiumTier, premiumUntil, premiumSource, leftAt, planOnly: true });
  }

  /** Borra todos los datos de un servidor: config, pings, logo, borradores, puntos, loot y tickets. El historial de Premium se conserva. */
  public static purgeGuild(guildId: string): void {
    this.evictGuild(guildId);
    checkGuildId(guildId);
    const db = store();
    transaction(() => {
      db.prepare('DELETE FROM pings WHERE guild_id = ?').run(guildId);
      db.prepare('DELETE FROM guild_configs WHERE guild_id = ?').run(guildId);
    });
    const logo = path.join(DATA_DIR, 'logos', `${guildId}.png`);
    if (fs.existsSync(logo)) fs.unlinkSync(logo);
    for (const key of [...draftSessions.keys()]) if (key.startsWith(`${guildId}:`)) draftSessions.delete(key);
    purgePoints(guildId);
    purgeLoot(guildId);
    purgeTickets(guildId);
    purgeLinks(guildId);
    purgeKillfeed(guildId);
    purgeRegears(guildId);
    purgeBank(guildId);
    purgeRoutes(guildId);
    purgeDamagedFiles(guildId);
    purgeArchivedJson(guildId);
    purgeNetwork(guildId);
    purgeAudit(guildId);
  }
}
