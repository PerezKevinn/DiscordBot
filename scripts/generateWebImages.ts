/**
 * Genera las imágenes con texto de la web en cada idioma:
 *   - banner.webp: banner de la portada (el mismo dibujo que el banner de perfil de Discord).
 *   - og.png: imagen que se ve al compartir el enlace (1200x630, el banner centrado).
 *   - ping-header.webp: cabecera de un ping de ejemplo, dibujada con el generador real del bot.
 *   - ping-header-5/6/7.webp: la misma cabecera según se llena la party, para el ping interactivo (web/ping.js).
 *   - builds.webp: tarjeta del botón Builds de ese ping, en español y portugués, los idiomas del bot.
 *   - killcard.webp: tarjeta de una kill inventada, dibujada con el generador real del killboard, también
 *     en español y portugués. Descarga los iconos de los ítems la primera vez.
 * El español va en web/img/ y el resto en web/img/<idioma>/.
 * Uso: npm run web:images
 *
 * En la cabecera del ping también se traducen las etiquetas fijas («MASS UP ABIERTO», «EN LA PARTY»).
 */
import fs from 'fs';
import path from 'path';
import { createCanvas, loadImage } from '@napi-rs/canvas';
import { BannerText, BANNER_ES, drawBanner } from './generateBanner';
import { cloneDefaultContentTypes } from '../src/data/defaultTemplates';
import { generatePingBanner, PING_BANNER_LABELS_ES, PingBannerLabels } from '../src/utils/canvasGenerator';
import { DEFAULT_COLORS } from '../src/utils/configManager';
import { generateBuildCard } from '../src/utils/buildCard';
import { generateKillCard } from '../src/utils/killfeedCard';
import { EventItem, KillEvent } from '../src/utils/albion';
import { Lang, t as tr } from '../src/utils/i18n';
import { ActivePing, GuildConfig } from '../src/types/ping';

interface WebImageText {
  banner: BannerText;
  ping: { guildName: string; title: string; subtitle: string; motto: string };
  labels: PingBannerLabels;
}

const TEXTS: Record<'es' | 'en' | 'pt', WebImageText> = {
  es: {
    banner: BANNER_ES,
    ping: { guildName: 'TU GREMIO', title: 'Caminos de Avalon', subtitle: 'GANKEO EN GRUPO', motto: 'ORO Y GLORIA' },
    labels: PING_BANNER_LABELS_ES,
  },
  en: {
    banner: { tagline: "YOUR GUILD'S COMMAND CENTER", motto: 'Organize  ·  Rally  ·  Conquer' },
    ping: { guildName: 'YOUR GUILD', title: 'Roads of Avalon', subtitle: 'GROUP GANKING', motto: 'GOLD AND GLORY' },
    labels: { forming: 'FORMING PARTY / MASS UP', inParty: 'IN THE PARTY', status: { OPEN: 'MASS UP OPEN', IN_PROGRESS: 'ON THE WAY / ROAMING', CLOSED: 'GG / FINISHED', CANCELLED: 'CANCELLED' } },
  },
  pt: {
    banner: { tagline: 'A CENTRAL DE COMANDO DA SUA GUILDA', motto: 'Organize  ·  Convoque  ·  Conquiste' },
    ping: { guildName: 'SUA GUILDA', title: 'Estradas de Avalon', subtitle: 'GANK EM GRUPO', motto: 'OURO E GLÓRIA' },
    labels: { forming: 'MONTANDO PARTY / MASS UP', inParty: 'NA PARTY', status: { OPEN: 'MASS UP ABERTO', IN_PROGRESS: 'A CAMINHO / ROAMING', CLOSED: 'GG / ENCERRADO', CANCELLED: 'CANCELADO' } },
  },
};

const IMG = path.join(process.cwd(), 'web', 'img');

/** Redimensiona (si hace falta) y codifica en WebP. */
async function toWebp(png: Buffer, width: number, height: number): Promise<Buffer> {
  const img = await loadImage(png);
  const canvas = createCanvas(width, height);
  canvas.getContext('2d').drawImage(img, 0, 0, width, height);
  return canvas.encode('webp', 85);
}

/** Imagen para redes (1200x630): el banner a lo ancho sobre fondo oscuro. */
async function ogImage(bannerPng: Buffer): Promise<Buffer> {
  const img = await loadImage(bannerPng);
  const canvas = createCanvas(1200, 630);
  const ctx = canvas.getContext('2d');
  ctx.fillStyle = '#08080B';
  ctx.fillRect(0, 0, 1200, 630);
  const w = 1180;
  const h = Math.round((w * img.height) / img.width);
  ctx.drawImage(img, 10, Math.round((630 - h) / 2), w, h);
  return canvas.toBuffer('image/png');
}

/** Cabecera de un ping de ejemplo: de 4 a 7 anotados, de 7, en el gankeo de Caminos de Avalon. */
async function pingHeader(t: WebImageText['ping'], labels: PingBannerLabels, joined: number): Promise<Buffer> {
  const content = cloneDefaultContentTypes().find((c) => c.id === 'gank_ava')!;
  content.name = t.title;
  content.subtitle = t.subtitle;
  const config: GuildConfig = {
    guildId: '0',
    guildName: t.guildName,
    guildTag: '[TAG]',
    motto: t.motto,
    colors: { ...DEFAULT_COLORS },
    pingRoles: {},
    plan: 'premium',
    contentTypes: [content],
    createdAt: Date.now(),
  };
  const user = (n: number) => ({ id: String(n), name: `P${n}` });
  const ping = {
    id: 'DEMO',
    title: content.name,
    roles: content.roles,
    roster: {
      [content.roles[0].id]: [user(1), user(2)],
      [content.roles[1].id]: [user(3)],
      [content.roles[3].id]: [user(4), user(5), user(6)].slice(0, joined - 3),
      [content.roles[2].id]: joined > 6 ? [user(7)] : [],
    },
    status: 'OPEN',
  } as unknown as ActivePing;
  return generatePingBanner(ping, content, config, labels);
}

/** Builds del mismo ping, de una compo real de gankeo en Avalon, con los nombres de rol de la portada (web/index.html). */
async function buildsCard(lang: Lang): Promise<Buffer> {
  const content = cloneDefaultContentTypes().find((c) => c.id === 'gank_ava')!;
  const [stopper, healer, grial, dps] = content.roles;
  stopper.label = 'Stopper';
  healer.label = 'Healer';
  grial.label = 'Grial';
  dps.label = 'DPS';
  const common = { food: 'T7_MEAL_OMELETTE', potion: 'T8_POTION_COOLDOWN', mount: 'T8_MOUNT_MOABIRD_FW_BRIDGEWATCH_ELITE' };
  stopper.build = { ...common, weapon: 'MAIN_MACE', offhand: 'OFF_JESTERCANE_HELL', head: 'HEAD_PLATE_ROYAL', armor: 'ARMOR_PLATE_UNDEAD', shoes: 'SHOES_LEATHER_SET2', cape: 'CAPEITEM_FW_BRIDGEWATCH' };
  healer.build = { ...common, weapon: 'MAIN_HOLYSTAFF', offhand: 'OFF_SHIELD_AVALON', head: 'HEAD_CLOTH_ROYAL', armor: 'ARMOR_CLOTH_HELL', shoes: 'SHOES_PLATE_AVALON', cape: 'CAPEITEM_FW_MARTLOCK', potion: 'T7_POTION_REVIVE' };
  grial.build = { ...common, weapon: '2H_QUARTERSTAFF_AVALON', head: 'HEAD_PLATE_ROYAL', armor: 'ARMOR_LEATHER_SET3', shoes: 'SHOES_LEATHER_SET2', cape: 'CAPEITEM_DEMON' };
  dps.build = { ...common, weapon: '2H_DUALAXE_KEEPER', head: 'HEAD_PLATE_AVALON', armor: 'ARMOR_LEATHER_SET3', shoes: 'SHOES_CLOTH_ROYAL', cape: 'CAPEITEM_AVALON', food: 'T8_MEAL_STEW' };
  const card = await generateBuildCard(tr(lang, 'Caminos de Avalon', 'Estradas de Avalon'), content.roles, lang);
  if (!card) throw new Error('No se pudo generar la tarjeta de builds');
  return card;
}

/** Tarjeta de una kill de ejemplo, con jugadores, gremios y valores inventados. */
async function killCard(lang: Lang): Promise<Buffer> {
  const item = (type: string, count = 1, quality = 2): EventItem => ({ type, quality, count });
  const priced = (type: string, count: number, unit: number) => ({ ...item(type, count, 1), unit, total: unit * count });
  const nyx = {
    id: '1', name: 'Nyx', guildName: tr(lang, 'Tu gremio', 'Sua guilda'), ip: 1412, damage: 6840,
    equipment: {
      MainHand: item('T8_2H_CLAWPAIR@1'), Head: item('T8_HEAD_LEATHER_SET3@1'), Armor: item('T8_ARMOR_LEATHER_HELL@1'),
      Shoes: item('T8_SHOES_CLOTH_SET2@1'), Bag: item('T8_BAG'), Cape: item('T8_CAPE'), Mount: item('T5_MOUNT_COUGAR_KEEPER@1'),
    },
  };
  const victim = {
    id: '2', name: 'Korvath', guildName: tr(lang, 'Los Errantes', 'Os Errantes'), ip: 1365,
    equipment: {
      MainHand: item('T8_2H_ICECRYSTAL_UNDEAD'), Head: item('T8_HEAD_CLOTH_SET2'), Armor: item('T8_ARMOR_CLOTH_SET2@1'),
      Shoes: item('T8_SHOES_LEATHER_SET2'), Bag: item('T8_BAG'), Cape: item('T8_CAPE'), Mount: item('T8_MOUNT_HORSE'),
    },
  };
  const inventoryItems = [
    priced('T8_RELIC', 12, 48_000), priced('T7_RELIC', 34, 9_800), priced('T8_HIDE', 60, 4_100),
    priced('T7_SOUL', 41, 3_200), priced('T8_RUNE', 85, 1_150), priced('T7_ORE', 120, 640),
  ];
  const event: KillEvent = {
    id: 1, server: 'americas', at: Date.UTC(2026, 11, 20, 1, 12), fame: 284_600, killer: nyx, victim,
    participants: [
      nyx,
      { id: '3', name: 'Draven', ip: 1398, damage: 4210, equipment: {} },
      { id: '4', name: 'Aurelia', ip: 1380, healing: 3960, equipment: {} },
      { id: '5', name: 'Tormund', ip: 1401, damage: 1730, equipment: {} },
    ],
    groupSize: 7, inventoryCount: inventoryItems.length, inventory: inventoryItems,
  };
  const inventory = inventoryItems.reduce((n, it) => n + it.total, 0);
  const equipment = 3_180_000;
  return generateKillCard(event, 'kill', { total: equipment + inventory, equipment, inventory, inventoryItems, unpriced: 0 }, false, lang);
}

async function main() {
  for (const [lang, t] of Object.entries(TEXTS)) {
    const dir = lang === 'es' ? IMG : path.join(IMG, lang);
    fs.mkdirSync(dir, { recursive: true });
    const banner = drawBanner(t.banner);
    fs.writeFileSync(path.join(dir, 'banner.webp'), await toWebp(banner, 1360, 480));
    fs.writeFileSync(path.join(dir, 'og.png'), await ogImage(banner));
    for (const joined of [4, 5, 6, 7]) {
      const file = joined === 4 ? 'ping-header.webp' : `ping-header-${joined}.webp`;
      fs.writeFileSync(path.join(dir, file), await toWebp(await pingHeader(t.ping, t.labels, joined), 960, 200));
    }
    console.log(`✅ ${path.relative(process.cwd(), dir)}: banner.webp, og.png, ping-header*.webp`);
  }
  for (const lang of ['es', 'pt'] as const) {
    const dir = lang === 'es' ? IMG : path.join(IMG, lang);
    for (const [file, card] of [['builds.webp', await buildsCard(lang)], ['killcard.webp', await killCard(lang)]] as const) {
      const { width, height } = await loadImage(card);
      fs.writeFileSync(path.join(dir, file), await toWebp(card, width, height));
      console.log(`✅ ${path.relative(process.cwd(), path.join(dir, file))} (${width}x${height})`);
    }
  }
}

void main();
