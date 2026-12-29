/**
 * Genera los dibujos de la portada de la web:
 *   - web/img/scene.webp: valle de noche con la fortaleza al fondo (portada y cierre). Es un dibujo
 *     propio hecho con ruido y siluetas: no usa arte de Albion Online.
 *   - web/img/items.webp: tira de iconos de equipo recortados de builds.webp, para la demo del regear.
 * Uso: npm run web:scene (después de web:images si cambian las builds).
 */
import fs from 'fs';
import path from 'path';
import { createCanvas, loadImage, SKRSContext2D } from '@napi-rs/canvas';

const IMG = path.join(process.cwd(), 'web', 'img');
const W = 2400;
const H = 1200;

/** Generador con semilla: el dibujo sale igual cada vez. */
function rng(seed: number) {
  return () => {
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Perfil de una sierra: suma de ondas de ruido suavizado. */
function ridge(seed: number, base: number, amp: number, scale: number, octaves = 5) {
  const r = rng(seed);
  const tables = Array.from({ length: octaves }, () => Array.from({ length: 512 }, r));
  return (x: number) => {
    let y = 0;
    let a = 1;
    let sum = 0;
    let f = 1 / scale;
    for (const t of tables) {
      const p = x * f + 40;
      const i = Math.floor(p);
      const u = p - i;
      const s = u * u * (3 - 2 * u);
      y += a * (t[i & 511] * (1 - s) + t[(i + 1) & 511] * s);
      sum += a;
      a *= 0.48;
      f *= 2.1;
    }
    return base - (y / sum) * amp;
  };
}

function fillRidge(ctx: SKRSContext2D, y: (x: number) => number, top: string, bottom: string, from: number, to: number) {
  const g = ctx.createLinearGradient(0, from, 0, to);
  g.addColorStop(0, top);
  g.addColorStop(1, bottom);
  ctx.fillStyle = g;
  ctx.beginPath();
  ctx.moveTo(0, H);
  for (let x = 0; x <= W; x += 3) ctx.lineTo(x, y(x));
  ctx.lineTo(W, H);
  ctx.fill();
}

/** Conífera: ramas escalonadas con un poco de desorden. */
function tree(ctx: SKRSContext2D, x: number, y: number, h: number, r: () => number) {
  const w = h * (0.2 + r() * 0.08);
  const levels = 7 + Math.floor(r() * 4);
  ctx.beginPath();
  ctx.moveTo(x, y - h);
  for (let i = 1; i <= levels; i++) {
    const t = i / levels;
    ctx.lineTo(x + w * t * (0.85 + r() * 0.3), y - h * (1 - t * 0.94) + h * 0.03);
    ctx.lineTo(x + w * t * 0.45, y - h * (1 - t * 0.94) - h * 0.005);
  }
  ctx.lineTo(x + h * 0.015, y + 6);
  ctx.lineTo(x - h * 0.015, y + 6);
  for (let i = levels; i >= 1; i--) {
    const t = i / levels;
    ctx.lineTo(x - w * t * 0.45, y - h * (1 - t * 0.94) - h * 0.005);
    ctx.lineTo(x - w * t * (0.85 + r() * 0.3), y - h * (1 - t * 0.94) + h * 0.03);
  }
  ctx.fill();
}

function forest(ctx: SKRSContext2D, y: (x: number) => number, seed: number, color: string, step: number, hMin: number, hMax: number, dense: (x: number) => number) {
  const r = rng(seed);
  ctx.fillStyle = color;
  for (let x = -20; x < W + 20; x += step * (0.5 + r())) {
    if (r() > dense(x)) continue;
    tree(ctx, x, y(x) + 6, hMin + (hMax - hMin) * r() * r() + hMin * 0.4 * r(), r);
  }
}

/** Bruma entre capas: una franja que se desvanece. */
function fog(ctx: SKRSContext2D, y: number, h: number, rgb: string, alpha: number) {
  const g = ctx.createLinearGradient(0, y - h, 0, y + h);
  g.addColorStop(0, `rgba(${rgb},0)`);
  g.addColorStop(0.55, `rgba(${rgb},${alpha})`);
  g.addColorStop(1, `rgba(${rgb},0)`);
  ctx.fillStyle = g;
  ctx.fillRect(0, y - h, W, h * 2);
}

/** Torre con almenas, tejado opcional y ventanas encendidas. */
function tower(ctx: SKRSContext2D, x: number, base: number, w: number, h: number, roof: number, color: string) {
  ctx.fillStyle = color;
  ctx.beginPath();
  ctx.moveTo(x - w * 0.56, base);
  ctx.lineTo(x - w * 0.46, base - h);
  ctx.lineTo(x + w * 0.46, base - h);
  ctx.lineTo(x + w * 0.56, base);
  ctx.fill();
  ctx.fillRect(x - w * 0.6, base - h - w * 0.14, w * 1.2, w * 0.2);
  for (let i = 0; i < 4; i++) ctx.fillRect(x - w * 0.6 + i * w * 0.333, base - h - w * 0.32, w * 0.2, w * 0.2);
  if (roof) {
    ctx.beginPath();
    ctx.moveTo(x - w * 0.58, base - h - w * 0.1);
    ctx.lineTo(x, base - h - roof);
    ctx.lineTo(x + w * 0.58, base - h - w * 0.1);
    ctx.fill();
  }
}

function fortress(ctx: SKRSContext2D, cx: number, base: number, s: number, color: string) {
  const r = rng(7);
  const t = (dx: number, w: number, h: number, roof: number) => tower(ctx, cx + dx * s, base + 14 * s, w * s, h * s, roof * s, color);
  ctx.fillStyle = color;
  ctx.fillRect(cx - 150 * s, base - 52 * s, 300 * s, 80 * s);
  for (let i = 0; i < 20; i++) ctx.fillRect(cx - 150 * s + i * 15.4 * s, base - 61 * s, 8 * s, 10 * s);
  t(-150, 38, 92, 0);
  t(150, 40, 100, 0);
  t(-84, 34, 134, 62);
  t(74, 32, 122, 58);
  t(-14, 56, 178, 0);
  t(12, 26, 232, 66);
  // Estandarte en la torre más alta.
  ctx.fillRect(cx + 11 * s, base - 330 * s, 2 * s, 60 * s);
  ctx.beginPath();
  ctx.moveTo(cx + 13 * s, base - 328 * s);
  ctx.quadraticCurveTo(cx + 34 * s, base - 336 * s, cx + 54 * s, base - 322 * s);
  ctx.lineTo(cx + 44 * s, base - 314 * s);
  ctx.lineTo(cx + 54 * s, base - 304 * s);
  ctx.quadraticCurveTo(cx + 34 * s, base - 316 * s, cx + 13 * s, base - 308 * s);
  ctx.fill();
  // Ventanas
  const lights: Array<[number, number]> = [[-150, 60], [150, 66], [-84, 92], [-84, 60], [74, 86], [-26, 128], [-2, 128], [-14, 96], [12, 196], [12, 168], [-40, 24], [40, 24], [110, 22], [-112, 22]];
  for (const [dx, dy] of lights) {
    const x = cx + dx * s;
    const y = base - dy * s;
    const g = ctx.createRadialGradient(x, y, 0, x, y, 16 * s);
    g.addColorStop(0, `rgba(255,196,96,${0.35 + r() * 0.2})`);
    g.addColorStop(1, 'rgba(255,170,70,0)');
    ctx.fillStyle = g;
    ctx.fillRect(x - 16 * s, y - 16 * s, 32 * s, 32 * s);
    ctx.fillStyle = '#ffd58a';
    ctx.fillRect(x - 1.8 * s, y - 4 * s, 3.6 * s, 8 * s);
  }
}

async function scene() {
  const canvas = createCanvas(W, H);
  const ctx = canvas.getContext('2d');

  // Cielo
  const sky = ctx.createLinearGradient(0, 0, 0, H * 0.86);
  sky.addColorStop(0, '#0a1218');
  sky.addColorStop(0.32, '#0f222c');
  sky.addColorStop(0.62, '#1d4249');
  sky.addColorStop(0.84, '#5a7467');
  sky.addColorStop(1, '#c79a5b');
  ctx.fillStyle = sky;
  ctx.fillRect(0, 0, W, H);

  // Resplandor detrás de la fortaleza
  const glow = (x: number, y: number, rad: number, color: string, a: number) => {
    const g = ctx.createRadialGradient(x, y, 0, x, y, rad);
    g.addColorStop(0, `rgba(${color},${a})`);
    g.addColorStop(0.5, `rgba(${color},${a * 0.32})`);
    g.addColorStop(1, `rgba(${color},0)`);
    ctx.fillStyle = g;
    ctx.fillRect(x - rad, y - rad, rad * 2, rad * 2);
  };
  glow(660, 960, 820, '246,190,104', 0.46);
  glow(660, 960, 380, '255,214,140', 0.5);

  // Estrellas
  const r = rng(21);
  for (let i = 0; i < 620; i++) {
    const y = Math.pow(r(), 1.7) * H * 0.6;
    ctx.fillStyle = `rgba(226,238,236,${(0.12 + r() * 0.6) * (1 - y / (H * 0.66))})`;
    const s = r() < 0.06 ? 2.6 : 1.3;
    ctx.fillRect(r() * W, y, s, s);
  }

  // Sierras, de lejos a cerca, con bruma entre ellas
  const far = ridge(3, 860, 330, 420);
  fillRidge(ctx, far, '#24505a', '#6f8577', 560, 900);
  fog(ctx, 880, 150, '214,176,116', 0.3);
  const mid = ridge(11, 940, 260, 330);
  fillRidge(ctx, mid, '#1a3d46', '#4c675f', 700, 980);
  fog(ctx, 930, 110, '206,170,112', 0.26);

  const hill = (x: number) => 988 - 92 * Math.exp(-Math.pow((x - 660) / 300, 2)) - 40 * Math.exp(-Math.pow((x - 2050) / 420, 2));
  fortress(ctx, 660, 925, 0.74, '#122d34');
  const near = ridge(29, 0, 70, 180);
  const hillY = (x: number) => hill(x) + near(x) + 30;
  fillRidge(ctx, hillY, '#122d34', '#2b4a49', 860, 1050);
  forest(ctx, hillY, 5, '#10292f', 15, 24, 66, (x) => (Math.abs(x - 660) < 170 ? 0 : 0.8));
  fog(ctx, 1030, 90, '170,160,120', 0.3);

  // Bosque cercano: más alto en los lados, para enmarcar
  const edge = (x: number) => Math.pow(Math.abs(x - W / 2) / (W / 2), 2.2);
  const front = ridge(41, 1120, 90, 380);
  const frontY = (x: number) => front(x) - edge(x) * 90;
  forest(ctx, frontY, 9, '#0c2026', 20, 60, 150, (x) => (x > 430 && x < 1180 ? 0.06 : 0.4 + edge(x) * 0.6)); // Claro donde se reúne la party
  fillRidge(ctx, frontY, '#0c2026', '#0b171c', 1020, 1180);
  const close = (x: number) => 1200 - edge(x) * 120;
  forest(ctx, close, 13, '#0a171c', 46, 170, 620, (x) => Math.max(0, edge(x) - 0.22) * 1.5);

  // Oscurece arriba (texto) y remata abajo con el color de la página
  const top = ctx.createLinearGradient(0, 0, 0, 260);
  top.addColorStop(0, 'rgba(11,18,22,0.75)');
  top.addColorStop(1, 'rgba(11,18,22,0)');
  ctx.fillStyle = top;
  ctx.fillRect(0, 0, W, 260);
  const end = ctx.createLinearGradient(0, 1090, 0, H);
  end.addColorStop(0, 'rgba(11,18,22,0)');
  end.addColorStop(1, 'rgba(11,18,22,1)');
  ctx.fillStyle = end;
  ctx.fillRect(0, 1090, W, H - 1090);

  // Grano fino: evita las bandas del degradado
  const data = ctx.getImageData(0, 0, W, H);
  const n = rng(99);
  for (let i = 0; i < data.data.length; i += 4) {
    const d = (n() - 0.5) * 7;
    data.data[i] += d;
    data.data[i + 1] += d;
    data.data[i + 2] += d;
  }
  ctx.putImageData(data, 0, 0);
  return canvas.encode('webp', 76);
}

/** Iconos que usa la demo del regear, en este orden: [fila del rol, columna del hueco] de builds.webp. */
const ITEM_CELLS: Array<[number, number]> = [
  [3, 0], [3, 2], [3, 3], [3, 4], [3, 5], [3, 8], // DPS: arma, cabeza, armadura, botas, capa y montura
  [1, 3], [1, 4], // Healer: armadura y botas, para el equipo que no cuadra
];

async function itemStrip() {
  const card = await loadImage(path.join(IMG, 'builds.webp'));
  const S = 58;
  const canvas = createCanvas(S * ITEM_CELLS.length, S);
  const ctx = canvas.getContext('2d');
  ITEM_CELLS.forEach(([row, col], i) => ctx.drawImage(card, 237 + col * 72, 75 + row * 94, S, S, i * S, 0, S, S));
  return canvas.encode('webp', 90);
}

(async () => {
  for (const [name, make] of [['scene.webp', scene], ['items.webp', itemStrip]] as const) {
    const buf = await make();
    fs.writeFileSync(path.join(IMG, name), buf);
    console.log(`web/img/${name}: ${Math.round(buf.length / 1024)} KB`);
  }
})();
