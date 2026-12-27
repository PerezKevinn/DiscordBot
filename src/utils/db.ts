/**
 * Base de datos SQLite del bot (data/massup.db), con el módulo node:sqlite que trae Node 22: sin
 * dependencias nativas que compilar en el VPS ni en Windows.
 *
 * La conexión se abre al primer uso, con la ruta relativa a process.cwd() de ese momento (los tests
 * cambian de carpeta antes de importar los módulos). El esquema se versiona con PRAGMA user_version:
 * para cambiarlo, añade un paso al final de MIGRATIONS, nunca edites uno ya publicado.
 */
import fs from 'fs';
import path from 'path';
import type { DatabaseSync } from 'node:sqlite';

/** Pasos del esquema, en orden. El paso i deja la base en user_version = i + 1. */
const MIGRATIONS: string[] = [
  // 1: config y pings de cada servidor (antes data/guilds/*.json y data/pings/*.json).
  `
  CREATE TABLE guild_configs (
    guild_id   TEXT PRIMARY KEY,
    data       TEXT NOT NULL,
    updated_at INTEGER NOT NULL
  );
  CREATE TABLE pings (
    guild_id   TEXT NOT NULL,
    ping_id    TEXT NOT NULL,
    status     TEXT,
    created_at INTEGER,
    closed_at  INTEGER,
    data       TEXT NOT NULL,
    updated_at INTEGER NOT NULL,
    PRIMARY KEY (guild_id, ping_id)
  );
  `,
  // 2: el resto de almacenes, como documentos JSON por espacio y clave (ver docStore.ts).
  `
  CREATE TABLE documents (
    namespace  TEXT NOT NULL,
    key        TEXT NOT NULL,
    data       TEXT NOT NULL,
    updated_at INTEGER NOT NULL,
    PRIMARY KEY (namespace, key)
  );
  `,
  // 3: red de gremios (ver network.ts).
  `
  CREATE TABLE network_posts (
    id         TEXT PRIMARY KEY,
    guild_id   TEXT NOT NULL,
    status     TEXT NOT NULL,
    created_at INTEGER NOT NULL,
    expires_at INTEGER NOT NULL,
    data       TEXT NOT NULL
  );
  CREATE INDEX network_posts_guild ON network_posts (guild_id, status);
  CREATE INDEX network_posts_status ON network_posts (status, expires_at);
  CREATE TABLE network_deliveries (
    post_id    TEXT NOT NULL,
    guild_id   TEXT NOT NULL,
    channel_id TEXT NOT NULL,
    message_id TEXT NOT NULL,
    PRIMARY KEY (post_id, guild_id)
  );
  CREATE INDEX network_deliveries_guild ON network_deliveries (guild_id);
  CREATE TABLE network_reports (
    post_id  TEXT NOT NULL,
    user_id  TEXT NOT NULL,
    guild_id TEXT NOT NULL,
    at       INTEGER NOT NULL,
    PRIMARY KEY (post_id, user_id)
  );
  CREATE TABLE network_interest (
    post_id  TEXT NOT NULL,
    user_id  TEXT NOT NULL,
    guild_id TEXT NOT NULL,
    at       INTEGER NOT NULL,
    PRIMARY KEY (post_id, user_id)
  );
  CREATE TABLE network_bans (
    guild_id TEXT PRIMARY KEY,
    reason   TEXT NOT NULL,
    at       INTEGER NOT NULL
  );
  `,
];

let db: DatabaseSync | null = null;

/** Ruta del archivo de la base: data/massup.db bajo la carpeta de trabajo. */
export function dbPath(): string {
  return path.join(process.cwd(), 'data', 'massup.db');
}

// node:sqlite avisa en Node 22 de que es experimental, una vez por proceso. Es ruido en los logs de
// pm2, así que ese aviso concreto se calla al cargarlo; cualquier otro aviso sale como siempre.
function loadSqlite(): typeof import('node:sqlite') {
  const original = process.emitWarning;
  process.emitWarning = ((warning: string | Error, ...rest: unknown[]) => {
    const text = typeof warning === 'string' ? warning : warning.message;
    if (/SQLite is an experimental feature/i.test(text)) return;
    return (original as (...a: unknown[]) => void).call(process, warning, ...rest);
  }) as typeof process.emitWarning;
  try {
    return require('node:sqlite') as typeof import('node:sqlite');
  } finally {
    process.emitWarning = original;
  }
}

function migrate(conn: DatabaseSync) {
  const { user_version: current } = conn.prepare('PRAGMA user_version').get() as { user_version: number };
  if (current > MIGRATIONS.length) {
    throw new Error(`data/massup.db tiene el esquema v${current} y este código solo conoce hasta v${MIGRATIONS.length}. ¿Se desplegó una versión anterior?`);
  }
  for (let v = current; v < MIGRATIONS.length; v++) {
    transaction(() => {
      conn.exec(MIGRATIONS[v]);
      conn.exec(`PRAGMA user_version = ${v + 1}`);
    }, conn);
  }
}

/** Conexión abierta (la abre y aplica el esquema la primera vez). */
export function getDb(): DatabaseSync {
  if (db) return db;
  const file = dbPath();
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const { DatabaseSync } = loadSqlite();
  const conn = new DatabaseSync(file);
  // WAL: las lecturas no bloquean las escrituras y un corte a mitad de escritura no corrompe nada.
  conn.exec('PRAGMA journal_mode = WAL; PRAGMA synchronous = NORMAL; PRAGMA busy_timeout = 5000; PRAGMA foreign_keys = ON;');
  migrate(conn);
  db = conn;
  return conn;
}

/** Ejecuta fn dentro de una transacción: si lanza, no se guarda nada de lo que hizo. */
export function transaction<T>(fn: () => T, conn: DatabaseSync = getDb()): T {
  if (conn.isTransaction) return fn(); // Anidada: ya la cubre la de fuera.
  conn.exec('BEGIN IMMEDIATE');
  try {
    const result = fn();
    conn.exec('COMMIT');
    return result;
  } catch (err) {
    conn.exec('ROLLBACK');
    throw err;
  }
}

/** Cierra la conexión (tests y scripts). El siguiente getDb() la vuelve a abrir. */
export function closeDb(): void {
  db?.close();
  db = null;
}
