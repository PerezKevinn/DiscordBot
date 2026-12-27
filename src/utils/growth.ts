/**
 * De dónde vienen las instalaciones, para saber qué canal funciona (TikTok, YouTube, un creador…).
 *
 * - <PANEL_URL>/invitar/<origen> suma un clic y lleva a la invitación de Discord.
 * - Cada servidor nuevo o que expulsa al bot se cuenta por día.
 * - Los lunes se manda el resumen de la semana al canal de alertas (ALERT_WEBHOOK_URL).
 *
 * Solo se guardan totales por día en data/crecimiento.json: ni IPs ni usuarios. Discord no dice de
 * qué enlace viene cada servidor, así que clics e instalaciones se comparan por fechas.
 */
import fs from 'fs';
import path from 'path';
import { Client } from 'discord.js';
import { reportInfo } from './alerts';
import { keepDamagedFile } from './damagedFiles';

const STORE = path.join(process.cwd(), 'data', 'crecimiento.json');
const DAY_MS = 24 * 60 * 60 * 1000;
const KEEP_DAYS = 400;
/** Orígenes distintos por día como mucho: la ruta es pública y no debe poder llenar el archivo. */
const MAX_SOURCES_PER_DAY = 40;
export const SOURCE_RE = /^[a-z0-9-]{2,24}$/;

/** Servidores a partir de los que hay algo que hacer. */
const MILESTONES: Array<[number, string]> = [
  [75, 'Ya puedes pedir la verificación del bot en el Developer Portal. Hazlo cuanto antes: sin verificar, Discord no deja pasar de 100 servidores.'],
  [90, 'Quedan 10 servidores para el límite de los bots sin verificar. Si no has pedido la verificación, es urgente.'],
  [500, 'Buen momento para pasar los datos de archivos JSON a una base de datos SQLite.'],
];

interface Day {
  clicks: Record<string, number>;
  installs: number;
  leaves: number;
}
interface Store {
  days: Record<string, Day>;
  milestones: number[];
  lastWeekly?: string;
}

let store: Store | null = null;

function load(): Store {
  if (store) return store;
  store = { days: {}, milestones: [] };
  try {
    if (fs.existsSync(STORE)) store = { ...store, ...(JSON.parse(fs.readFileSync(STORE, 'utf-8')) as Partial<Store>) };
  } catch (err) {
    keepDamagedFile(STORE, 'crecimiento', err);
  }
  return store;
}

function save() {
  const s = load();
  const keys = Object.keys(s.days).sort();
  for (const k of keys.slice(0, Math.max(0, keys.length - KEEP_DAYS))) delete s.days[k];
  try {
    fs.mkdirSync(path.dirname(STORE), { recursive: true });
    fs.writeFileSync(`${STORE}.tmp`, JSON.stringify(s), 'utf-8');
    fs.renameSync(`${STORE}.tmp`, STORE);
  } catch (err) {
    console.error('No se pudo guardar el crecimiento:', err);
  }
}

const dayKey = (at: number) => new Date(at).toISOString().slice(0, 10);

function day(at: number): Day {
  return (load().days[dayKey(at)] ??= { clicks: {}, installs: 0, leaves: 0 });
}

/** Suma un clic en la invitación. Devuelve false si el origen no es válido o ya hay demasiados hoy. */
export function recordInviteClick(source: string, at = Date.now()): boolean {
  if (!SOURCE_RE.test(source)) return false;
  const { clicks } = day(at);
  if (!Object.hasOwn(clicks, source) && Object.keys(clicks).length >= MAX_SOURCES_PER_DAY) return false;
  clicks[source] = (Object.hasOwn(clicks, source) ? clicks[source] : 0) + 1;
  save();
  return true;
}

/** Cuenta un servidor nuevo y avisa, una sola vez, al llegar a cada hito. */
export function recordInstall(totalGuilds: number, at = Date.now()): void {
  day(at).installs++;
  const s = load();
  for (const [n, text] of MILESTONES) {
    if (totalGuilds < n || s.milestones.includes(n)) continue;
    s.milestones.push(n);
    void reportInfo(`📈 **${totalGuilds} servidores.** ${text}`);
  }
  save();
}

export function recordLeave(at = Date.now()): void {
  day(at).leaves++;
  save();
}

/** Resumen de los 7 días anteriores a `now` (sin contar hoy). */
export function weeklyText(totalGuilds: number, now = Date.now()): string {
  const sum: Day = { clicks: {}, installs: 0, leaves: 0 };
  for (let i = 1; i <= 7; i++) {
    const d = load().days[dayKey(now - i * DAY_MS)];
    if (!d) continue;
    sum.installs += d.installs;
    sum.leaves += d.leaves;
    for (const [k, n] of Object.entries(d.clicks)) sum.clicks[k] = (sum.clicks[k] ?? 0) + n;
  }
  const clicks = Object.entries(sum.clicks).sort((a, b) => b[1] - a[1]).slice(0, 10);
  return [
    `📊 **Semana de MassUp** · ${totalGuilds} servidores`,
    `Nuevos: **${sum.installs}** · Se fueron: **${sum.leaves}**`,
    clicks.length ? `Clics en la invitación: ${clicks.map(([k, n]) => `${k} **${n}**`).join(' · ')}` : 'Sin clics en los enlaces con origen.',
  ].join('\n');
}

/** Los lunes a partir de las 12:00 UTC, una vez. */
export function weeklyDue(now = Date.now()): boolean {
  const d = new Date(now);
  return d.getUTCDay() === 1 && d.getUTCHours() >= 12 && load().lastWeekly !== dayKey(now);
}

export function startGrowth(client: Client): void {
  const run = () => {
    if (!weeklyDue()) return;
    load().lastWeekly = dayKey(Date.now());
    save();
    void reportInfo(weeklyText(client.guilds.cache.size));
  };
  run();
  setInterval(run, 60 * 60 * 1000).unref();
}
