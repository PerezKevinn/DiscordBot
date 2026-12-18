/**
 * Importa a SQLite (data/massup.db) la config y los pings que sigan en data/guilds/ y data/pings/,
 * y archiva esas carpetas en data/json-migrado/. El bot lo hace solo al arrancar; esto sirve para
 * hacerlo a mano antes o comprobar el resultado. Repetirlo es seguro: no pisa lo que ya está en la base.
 *   npm run db:migrate
 */
import { ConfigManager } from '../src/utils/configManager';
import { closeDb, getDb } from '../src/utils/db';

const { configs, pings, skipped } = ConfigManager.importJsonFiles();
const db = getDb();
const total = (table: string) => (db.prepare(`SELECT COUNT(*) AS n FROM ${table}`).get() as { n: number }).n;
console.log(`Importados ahora: ${configs} configs y ${pings} pings.`);
console.log(`En la base: ${total('guild_configs')} configs y ${total('pings')} pings.`);
if (skipped.length) console.log(`Archivos dañados sin importar (siguen en data/json-migrado/): ${skipped.join(', ')}`);
closeDb();
