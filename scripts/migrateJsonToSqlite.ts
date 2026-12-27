/**
 * Importa a SQLite (data/massup.db) todos los JSON que sigan en data/ (config y pings de cada
 * servidor, puntos, banco, tickets, membresías…) y los archiva en data/json-migrado/. El bot lo hace
 * solo al arrancar; esto sirve para hacerlo a mano antes o comprobar el resultado. Repetirlo es
 * seguro: no pisa lo que ya está en la base.
 *   npm run db:migrate
 */
import { ConfigManager } from '../src/utils/configManager';
import { closeDb, getDb } from '../src/utils/db';
import { importLegacyJson } from '../src/utils/docStore';

const configs = ConfigManager.importJsonFiles();
const docs = importLegacyJson();
const db = getDb();
const total = (sql: string) => (db.prepare(sql).get() as { n: number }).n;
console.log(`Importados ahora: ${configs.configs} configs, ${configs.pings} pings y ${docs.imported} documentos.`);
console.log(
  `En la base: ${total('SELECT COUNT(*) AS n FROM guild_configs')} configs, ${total('SELECT COUNT(*) AS n FROM pings')} pings y ` +
    `${total('SELECT COUNT(*) AS n FROM documents')} documentos.`
);
const rows = db.prepare('SELECT namespace, COUNT(*) AS n FROM documents GROUP BY namespace ORDER BY namespace').all() as { namespace: string; n: number }[];
for (const r of rows) console.log(`  ${r.namespace}: ${r.n}`);
const skipped = [...configs.skipped, ...docs.skipped];
if (skipped.length) console.log(`Archivos dañados sin importar (siguen en data/json-migrado/): ${skipped.join(', ')}`);
closeDb();
