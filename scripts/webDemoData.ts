/**
 * Datos de la demo de comandos de la web, que genera `npm run web:build`:
 *   - web/demo/zones.json: zonas del mapa para el autocompletado de /ruta buscar.
 *   - web/demo/examples.json y web/demo/ping-*.webp: respuestas de ejemplo, hechas con el código del bot,
 *     para enseñarlas (marcadas como ejemplo) si el bot no contesta.
 */
import fs from 'fs';
import path from 'path';
import { cloneDefaultContentTypes } from '../src/data/defaultTemplates';
import { allZones, zoneLabel } from '../src/data/zones';
import { DemoReply, demoLoot, demoPing, demoRoute, profileReply } from '../src/panel/demoReplies';
import type { PlayerProfile } from '../src/utils/albion';

/** Hora fija: así los archivos solo cambian si cambia el bot. La web la mueve al momento de la visita. */
const NOW = Date.UTC(2026, 0, 1, 20, 40);
const PING = 'gank_ava';

const PROFILE: PlayerProfile = {
  server: 'americas', id: 'ejemplo', name: 'Veyrik',
  guild: { id: 'ejemplo', name: 'Cuervos de Morgana', allianceTag: 'CRVO' },
  pvp: { killFame: 12_400_000, deathFame: 8_100_000, ratio: 1.53 },
  pve: { total: 41_300_000, royal: 6_200_000, outlands: 18_700_000, avalon: 9_800_000, hellgate: 1_100_000, corrupted: 2_400_000, mists: 3_100_000 },
  gathering: { total: 7_900_000, fiber: 2_600_000, hide: 1_900_000, ore: 1_800_000, rock: 400_000, wood: 1_200_000 },
  crafting: 3_200_000, fishing: 240_000, farming: 610_000, crystalLeague: 0,
  updatedAt: NOW, pastGuilds: [], links: [{ label: 'Killboard oficial', url: 'https://albiononline.com/killboard' }],
};

export async function writeDemoData(web: string, log: (file: string) => void) {
  // El mensaje del ping mira la hora para decir si está abierto o saliendo: que sea también la fija.
  const clock = Date.now;
  Date.now = () => NOW;
  try {
    await generate(web, log);
  } finally {
    Date.now = clock;
  }
}

async function generate(web: string, log: (file: string) => void) {
  const dir = path.join(web, 'demo');
  fs.mkdirSync(dir, { recursive: true });
  const write = (file: string, data: string | Buffer) => {
    fs.writeFileSync(path.join(dir, file), data);
    log(`demo/${file}`);
  };

  const zones: Record<string, string[]> = {};
  for (const z of allZones()) {
    if (/^\d/.test(z.name)) continue; // Zonas de pruebas del juego.
    (zones[zoneLabel(z).split(' ')[0]] ??= []).push(z.name);
  }
  write('zones.json', JSON.stringify(Object.entries(zones)));

  // Con un rol elegido hay un jugador más: basta un banner para «sin anotarse» y otro para «anotado».
  const roles = cloneDefaultContentTypes().find((c) => c.id === PING)!.roles.map((r) => r.id);
  const pings: Record<string, Record<string, DemoReply>> = {};
  for (const lang of ['es', 'pt'] as const) {
    pings[lang] = {};
    for (const role of ['', ...roles]) {
      const reply = (await demoPing(PING, role || undefined, lang, NOW))!;
      const file = `ping-${lang}${role ? '-in' : ''}.webp`;
      if (!role || role === roles[0]) write(file, Buffer.from(reply.image!.split(',')[1], 'base64'));
      pings[lang][role] = { ...reply, image: `/demo/${file}` };
    }
  }
  const start = /<t:(\d+):R>/.exec(pings.es[''].embeds![0].description!)![1];
  const examples = {
    start: Number(start),
    stats: profileReply(PROFILE),
    route: demoRoute('Thetford', 'Lymhurst', false),
    loot: demoLoot({ total: '28m', tax: '10', seller: '2', players: '7' }, NOW),
    ping: pings,
  };
  write('examples.json', JSON.stringify(examples));
}
