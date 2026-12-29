/**
 * Banner de la ficha de top.gg en cada idioma: web/img/topgg/banner-<idioma>.webp (1600x520).
 * Fondo: el castillo de la portada (web/img/hero.webp, dibujado por scripts/generateWebArt.ts), nunca
 * arte oficial de Albion. Logo: assets/avatar-cuerno.png. Letra: Cinzel (licencia OFL).
 * Uso: npm run topgg:banner
 */
import fs from 'fs';
import path from 'path';
import { createCanvas, GlobalFonts, loadImage, SKRSContext2D } from '@napi-rs/canvas';
import { FONT_STACK } from '../src/utils/fonts';

const ROOT = process.cwd();
const DISPLAY = 'MassUp Display';
GlobalFonts.registerFromPath(path.join(ROOT, 'assets', 'fonts', 'Cinzel.ttf'), DISPLAY);

const W = 1600;
const H = 520;
const TEXT_X = 480;

const TEXTS = {
  es: { tagline: 'Bot de Discord para Albion Online', features: ['Pings', 'Killboard', 'Regear', 'Rutas', 'Loot'] },
  en: { tagline: 'Discord bot for Albion Online', features: ['Pings', 'Killboard', 'Regears', 'Routes', 'Loot'] },
  pt: { tagline: 'Bot de Discord para Albion Online', features: ['Pings', 'Killboard', 'Regear', 'Rotas', 'Loot'] },
};

function gold(ctx: SKRSContext2D, y0: number, y1: number) {
  const g = ctx.createLinearGradient(0, y0, 0, y1);
  g.addColorStop(0, '#FFF6CF');
  g.addColorStop(0.45, '#F3CE5A');
  g.addColorStop(0.55, '#C9982A');
  g.addColorStop(1, '#F7DC83');
  return g;
}

async function draw(text: (typeof TEXTS)['es']): Promise<Buffer> {
  const canvas = createCanvas(W, H);
  const ctx = canvas.getContext('2d');

  // 1. Paisaje en espejo, para que el castillo quede a la derecha y el texto a la izquierda
  const hero = await loadImage(path.join(ROOT, 'web', 'img', 'hero.webp'));
  ctx.save();
  ctx.translate(2400 + 20, -395);
  ctx.scale(-1, 1);
  ctx.drawImage(hero, 0, 0, 2420, 1350);
  ctx.restore();

  // 2. Sombra detrás del texto y viñeta abajo
  const shade = ctx.createLinearGradient(0, 0, W, 0);
  shade.addColorStop(0, 'rgba(9,6,10,0.94)');
  shade.addColorStop(0.5, 'rgba(9,6,10,0.80)');
  shade.addColorStop(0.75, 'rgba(9,6,10,0.18)');
  shade.addColorStop(1, 'rgba(9,6,10,0.10)');
  ctx.fillStyle = shade;
  ctx.fillRect(0, 0, W, H);
  const bottom = ctx.createLinearGradient(0, H * 0.6, 0, H);
  bottom.addColorStop(0, 'rgba(9,6,10,0)');
  bottom.addColorStop(1, 'rgba(9,6,10,0.75)');
  ctx.fillStyle = bottom;
  ctx.fillRect(0, 0, W, H);

  // 3. Medallón del cuerno, recortado en círculo y con resplandor
  const cx = 262;
  const cy = H / 2;
  const r = 158;
  const glow = ctx.createRadialGradient(cx, cy, r * 0.8, cx, cy, r * 1.6);
  glow.addColorStop(0, 'rgba(243,206,90,0.40)');
  glow.addColorStop(1, 'rgba(243,206,90,0)');
  ctx.fillStyle = glow;
  ctx.fillRect(0, 0, 560, H);
  const horn = await loadImage(path.join(ROOT, 'assets', 'avatar-cuerno.png'));
  ctx.save();
  ctx.beginPath();
  ctx.arc(cx, cy, r, 0, Math.PI * 2);
  ctx.clip();
  const size = (r * 2 * 1024) / 956; // el aro del logo mide 956 de 1024
  ctx.drawImage(horn, cx - size / 2, cy - size / 2, size, size);
  ctx.restore();

  // 4. Nombre
  ctx.textAlign = 'left';
  ctx.textBaseline = 'alphabetic';
  ctx.save();
  ctx.font = `900 158px "${DISPLAY}"`;
  ctx.shadowColor = 'rgba(0,0,0,0.85)';
  ctx.shadowBlur = 26;
  ctx.shadowOffsetY = 8;
  ctx.fillStyle = gold(ctx, 130, 250);
  // Un trazo del mismo dorado engorda la letra
  ctx.strokeStyle = ctx.fillStyle;
  ctx.lineWidth = 4;
  ctx.lineJoin = 'miter';
  ctx.miterLimit = 3;
  ctx.strokeText('MASSUP', TEXT_X - 2, 248);
  ctx.shadowColor = 'transparent';
  ctx.fillText('MASSUP', TEXT_X - 2, 248);
  const nameWidth = ctx.measureText('MASSUP').width;
  ctx.restore();

  // 5. Lema al ancho del nombre
  ctx.shadowColor = 'rgba(0,0,0,0.9)';
  ctx.shadowBlur = 12;
  let px = 48;
  do ctx.font = `700 ${px}px "${DISPLAY}"`;
  while (ctx.measureText(text.tagline).width > nameWidth - 10 && --px > 24);
  ctx.fillStyle = '#FFF1D2';
  ctx.strokeStyle = '#FFF1D2';
  ctx.lineWidth = 1.2;
  ctx.strokeText(text.tagline, TEXT_X, 322);
  ctx.fillText(text.tagline, TEXT_X, 322);

  // 6. Funciones, separadas por rombos
  ctx.font = `bold 27px ${FONT_STACK}`;
  let x = TEXT_X;
  text.features.forEach((f, i) => {
    if (i) {
      ctx.save();
      ctx.translate(x + 20, 382);
      ctx.rotate(Math.PI / 4);
      ctx.fillStyle = '#D4AF37';
      ctx.fillRect(-5, -5, 10, 10);
      ctx.restore();
      x += 40;
    }
    ctx.fillStyle = '#F3CE5A';
    ctx.fillText(f, x, 392);
    x += ctx.measureText(f).width;
  });
  ctx.shadowColor = 'transparent';

  // 7. Marco dorado con rombos en las esquinas
  ctx.strokeStyle = gold(ctx, 0, H);
  ctx.lineWidth = 5;
  ctx.strokeRect(12, 12, W - 24, H - 24);
  ctx.strokeStyle = 'rgba(243,206,90,0.4)';
  ctx.lineWidth = 1.5;
  ctx.strokeRect(24, 24, W - 48, H - 48);
  for (const [dx, dy] of [[24, 24], [W - 24, 24], [24, H - 24], [W - 24, H - 24]]) {
    ctx.save();
    ctx.translate(dx, dy);
    ctx.rotate(Math.PI / 4);
    ctx.fillStyle = '#F3CE5A';
    ctx.fillRect(-8, -8, 16, 16);
    ctx.restore();
  }
  return canvas.encode('webp', 88);
}

async function main(): Promise<void> {
  const dir = path.join(ROOT, 'web', 'img', 'topgg');
  fs.mkdirSync(dir, { recursive: true });
  for (const [lang, text] of Object.entries(TEXTS)) {
    const file = path.join(dir, `banner-${lang}.webp`);
    fs.writeFileSync(file, await draw(text));
    console.log(`✅ ${path.relative(ROOT, file)} (${Math.round(fs.statSync(file).size / 1024)} KB)`);
  }
}

main().catch((err) => {
  console.error('❌', err);
  process.exitCode = 1;
});
