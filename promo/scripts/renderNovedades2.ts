/**
 * Material del video «Novedades de diciembre», hecho con el código real del bot:
 *  - public/kill-card.png: tarjeta de una kill (src/utils/killfeedCard.ts) con iconos oficiales.
 *  - public/compo-card.png: tarjeta de builds de la compo que se comparte con un código.
 *  - src/videos/routeDemo.json: una ruta calculada con el mapa del bot (src/utils/routes.ts) y
 *    tres portales de Avalon de ejemplo.
 *   npx tsx promo/scripts/renderNovedades2.ts   (desde la raíz del repo)
 * Los jugadores, gremios, valores y portales son de ejemplo; el formato es el del bot.
 */
import fs from 'fs';
import path from 'path';
import { cloneDefaultContentTypes } from '../../src/data/defaultTemplates';
import { zoneById, zoneByName, zoneLabel } from '../../src/data/zones';
import { EventPlayer, KillEvent } from '../../src/utils/albion';
import { generateBuildCard } from '../../src/utils/buildCard';
import { generateKillCard } from '../../src/utils/killfeedCard';
import { EventValue } from '../../src/utils/marketPrices';
import { Connection, findRoute } from '../../src/utils/routes';

const PUBLIC = path.resolve(__dirname, '..', 'public');

const it = (type: string, quality = 2, count = 1) => ({ type, quality, count });

async function killCard() {
  const killer: EventPlayer = {
    id: 'k',
    name: 'Kaelthorn',
    guildName: 'Iron Wolves',
    allianceTag: 'NPCT',
    ip: 1384,
    damage: 4120,
    healing: 0,
    equipment: {
      MainHand: it('T8_2H_CLAYMORE@1', 3),
      Head: it('T8_HEAD_PLATE_SET3@1'),
      Armor: it('T8_ARMOR_LEATHER_MORGANA@1', 3),
      Shoes: it('T8_SHOES_LEATHER_SET3@1'),
      Cape: it('T8_CAPEITEM_FW_BRECILIEN@1'),
      Bag: it('T8_BAG'),
      Mount: it('T8_MOUNT_ARMORED_HORSE'),
      Potion: it('T6_POTION_COOLDOWN', 1, 5),
      Food: it('T8_MEAL_STEW', 1, 7),
    },
  };
  const victim: EventPlayer = {
    id: 'v',
    name: 'Zyrex',
    guildName: 'Dark Order',
    allianceTag: 'DRK',
    ip: 1297,
    damage: 1460,
    equipment: {
      MainHand: it('T8_2H_BOW_KEEPER@1', 2),
      Head: it('T8_HEAD_LEATHER_SET2@1'),
      Armor: it('T8_ARMOR_CLOTH_SET3@1', 3),
      Shoes: it('T8_SHOES_CLOTH_SET1@1'),
      Cape: it('T8_CAPEITEM_FW_LYMHURST@1'),
      Bag: it('T8_BAG'),
      Mount: it('T5_MOUNT_COUGAR_KEEPER'),
      Potion: it('T6_POTION_HEAL', 1, 4),
      Food: it('T7_MEAL_OMELETTE', 1, 9),
    },
  };
  const helper = (id: string, name: string, damage: number, healing: number, weapon: string): EventPlayer => ({
    id,
    name,
    guildName: 'Iron Wolves',
    allianceTag: 'NPCT',
    ip: 1320,
    damage,
    healing,
    equipment: { MainHand: it(weapon) },
  });
  const participants = [
    killer,
    helper('a', 'Aurelia', 0, 3480, 'T8_MAIN_HOLYSTAFF@1'),
    helper('n', 'Nyx', 2210, 0, 'T8_MAIN_RAPIER_MORGANA@1'),
    helper('d', 'Draven', 1870, 0, 'T8_2H_KNUCKLES_SET2@1'),
    helper('b', 'Bruno', 640, 0, 'T8_MAIN_CURSEDSTAFF_AVALON@1'),
  ];
  const inventory = [
    it('T8_RUNE', 1, 38),
    it('T8_SOUL', 1, 12),
    it('T6_HIDE', 1, 140),
    it('T7_2H_ARCANESTAFF@1', 2),
    it('T6_POTION_HEAL', 1, 6),
    it('T8_MEAL_STEW', 1, 5),
  ];
  const e: KillEvent = {
    id: 1,
    server: 'americas',
    at: Date.now(),
    fame: 412_000,
    killer,
    victim,
    participants,
    groupSize: 5,
    inventoryCount: inventory.length,
    inventory,
  };
  const value: EventValue = { total: 4_870_000, equipment: 4_120_000, inventory: 750_000, inventoryItems: inventory.map((x) => ({ ...x, unit: 0, total: 0 })), unpriced: 0 };
  fs.writeFileSync(path.join(PUBLIC, 'kill-card.png'), await generateKillCard(e, 'kill', value));
}

async function compoCard() {
  const content = cloneDefaultContentTypes().find((c) => c.id === 'gank_ava')!;
  const role = (id: string) => content.roles.find((r) => r.id === id)!;
  Object.assign(role('catch_ava'), {
    build: { weapon: '2H_MACE', head: 'HEAD_PLATE_SET3', armor: 'ARMOR_PLATE_SET2', shoes: 'SHOES_PLATE_SET3', cape: 'CAPEITEM_FW_BRECILIEN', potion: 'T6_POTION_COOLDOWN' },
  });
  Object.assign(role('healer_ava_gank'), {
    build: { weapon: 'MAIN_HOLYSTAFF', head: 'HEAD_CLOTH_SET2', armor: 'ARMOR_LEATHER_SET2', shoes: 'SHOES_LEATHER_SET2', cape: 'CAPEITEM_FW_BRECILIEN' },
  });
  Object.assign(role('purge_ava'), {
    build: { weapon: 'MAIN_CURSEDSTAFF_AVALON', head: 'HEAD_PLATE_HELL', armor: 'ARMOR_LEATHER_SET3', shoes: 'SHOES_LEATHER_SET3', cape: 'CAPEITEM_FW_BRECILIEN' },
  });
  Object.assign(role('dps_ava_gank'), {
    build: { weapon: 'MAIN_RAPIER_MORGANA', head: 'HEAD_LEATHER_MORGANA', armor: 'ARMOR_LEATHER_MORGANA', shoes: 'SHOES_LEATHER_MORGANA', cape: 'CAPEITEM_FW_BRECILIEN', potion: 'T6_POTION_COOLDOWN' },
  });
  const card = await generateBuildCard(content.name, content.roles);
  if (!card) throw new Error('No se generó la tarjeta de la compo');
  fs.writeFileSync(path.join(PUBLIC, 'compo-card.png'), card);
  return { name: content.name, emoji: content.emoji, roles: content.roles.map((r) => ({ emoji: r.emoji, label: r.label, slots: r.maxSlots })) };
}

function route() {
  const z = (name: string) => {
    const zone = zoneByName(name);
    if (!zone) throw new Error(`Zona desconocida: ${name}`);
    return zone;
  };
  const now = Date.now();
  const H = 3600_000;
  const portal = (a: string, b: string, hours: number, by: string): Connection =>
    ({ id: `${a}-${b}`, a: z(a).id, b: z(b).id, expiresAt: now + hours * H, addedAt: now, addedBy: '0', addedByName: by }) as Connection;
  const conns = [
    portal('Birchcopse', 'Qiient-Al-Nusom', 3.3, 'Vortex'),
    portal('Qiient-Al-Nusom', 'Qiient-Et-Odetis', 5.1, 'Aurelia'),
    portal('Qiient-Et-Odetis', 'Brecilien Weald', 2.2, 'Nyx'),
  ];
  const origin = z('Lymhurst');
  const target = z('Brecilien');
  const r = findRoute(origin.id, (id) => id === target.id, conns, {}, now);
  if (!r) throw new Error('No hay ruta');
  const hoursLeft = (ms?: number) => (ms ? Math.round(((ms - now) / H) * 10) / 10 : null);
  return {
    origin: zoneLabel(origin),
    target: target.name,
    steps: r.steps.map((s) => ({ zone: zoneLabel(zoneById(s.to)!), portalHours: hoursLeft(s.conn?.expiresAt) })),
    portals: conns.map((c) => ({ a: zoneLabel(zoneById(c.a)!), b: zoneLabel(zoneById(c.b)!), hours: hoursLeft(c.expiresAt), by: c.addedByName })),
  };
}

async function main() {
  fs.mkdirSync(PUBLIC, { recursive: true });
  await killCard();
  const compo = await compoCard();
  const demo = { route: route(), compo };
  fs.writeFileSync(path.resolve(__dirname, '..', 'src', 'videos', 'novedades2Data.json'), JSON.stringify(demo, null, 2) + '\n');
  console.log(JSON.stringify(demo, null, 2));
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
