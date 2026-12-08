/**
 * Genera las imágenes con texto de la web en cada idioma:
 *   - banner.webp: banner de la portada (el mismo dibujo que el banner de perfil de Discord).
 *   - og.png: imagen que se ve al compartir el enlace (1200x630, el banner centrado).
 *   - ping-header.webp: cabecera de un ping de ejemplo, dibujada con el generador real del bot.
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
import { ActivePing, GuildConfig } from '../src/types/ping';

interface WebImageText {
  banner: BannerText;
  ping: { guildName: string; title: string; subtitle: string; motto: string };
  labels: PingBannerLabels;
}

const TEXTS: Record<'es' | 'en' | 'pt', WebImageText> = {
  es: {
    banner: BANNER_ES,
    ping: { guildName: 'TU GREMIO', title: 'Gankeo en Caminos de Avalon', subtitle: 'CAZA EN LOS CAMINOS DE AVALON', motto: 'ORO Y GLORIA' },
    labels: PING_BANNER_LABELS_ES,
  },
  en: {
    banner: { tagline: "YOUR GUILD'S COMMAND CENTER", motto: 'Organize  ·  Rally  ·  Conquer' },
    ping: { guildName: 'YOUR GUILD', title: 'Ganking in the Roads of Avalon', subtitle: 'HUNTING IN THE ROADS OF AVALON', motto: 'GOLD AND GLORY' },
    labels: { forming: 'FORMING PARTY / MASS UP', inParty: 'IN THE PARTY', status: { OPEN: 'MASS UP OPEN', IN_PROGRESS: 'ON THE WAY / ROAMING', CLOSED: 'GG / FINISHED', CANCELLED: 'CANCELLED' } },
  },
  pt: {
    banner: { tagline: 'A CENTRAL DE COMANDO DA SUA GUILDA', motto: 'Organize  ·  Convoque  ·  Conquiste' },
    ping: { guildName: 'SUA GUILDA', title: 'Gank nas Estradas de Avalon', subtitle: 'CAÇA NAS ESTRADAS DE AVALON', motto: 'OURO E GLÓRIA' },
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

/** Cabecera de un ping de ejemplo: 4 de 7 anotados en el gankeo de Caminos de Avalon. */
async function pingHeader(t: WebImageText['ping'], labels: PingBannerLabels): Promise<Buffer> {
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
    roster: { [content.roles[0].id]: [user(1), user(2)], [content.roles[1].id]: [user(3)], [content.roles[3].id]: [user(4)] },
    status: 'OPEN',
  } as unknown as ActivePing;
  return generatePingBanner(ping, content, config, labels);
}

async function main() {
  for (const [lang, t] of Object.entries(TEXTS)) {
    const dir = lang === 'es' ? IMG : path.join(IMG, lang);
    fs.mkdirSync(dir, { recursive: true });
    const banner = drawBanner(t.banner);
    fs.writeFileSync(path.join(dir, 'banner.webp'), await toWebp(banner, 1360, 480));
    fs.writeFileSync(path.join(dir, 'og.png'), await ogImage(banner));
    fs.writeFileSync(path.join(dir, 'ping-header.webp'), await toWebp(await pingHeader(t.ping, t.labels), 960, 200));
    console.log(`✅ ${path.relative(process.cwd(), dir)}: banner.webp, og.png, ping-header.webp`);
  }
}

void main();
