/**
 * Genera el arte de la portada:
 *   - web/img/gear.webp: tira con los iconos de web-src/icons.ts.
 *   - web/img/party/<arma>.webp: el arma de cada plaza del ping de ejemplo.
 *   - web/img/hero.webp: el fondo de la portada y del cierre, dibujado aquí mismo.
 * Los objetos salen del servicio público de imágenes de Albion Online, el mismo que usa el bot, y los iconos
 * de la interfaz del juego, de https://render.jesucristo69.com.
 * Uso: npm run web:art   (con «-- fondo» o «-- iconos» hace solo esa parte)
 */
import fs from 'fs';
import path from 'path';
import { Canvas, createCanvas, Image, loadImage, SKRSContext2D } from '@napi-rs/canvas';
import { GEAR, PARTY } from '../web-src/icons';

const IMG = path.join(process.cwd(), 'web', 'img');

async function save(file: string, canvas: Canvas, quality: number) {
  const data = await canvas.encode('webp', quality);
  fs.mkdirSync(path.dirname(path.join(IMG, file)), { recursive: true });
  fs.writeFileSync(path.join(IMG, file), data);
  console.log(`web/img/${file} · ${canvas.width}x${canvas.height} · ${Math.round(data.length / 1024)} KB`);
}

// ---------- Iconos ----------

async function item(id: string) {
  const res = await fetch(`https://render.albiononline.com/v1/item/${encodeURIComponent(id)}.png?size=217`);
  if (!res.ok) throw new Error(`${id}: el servicio de imágenes responde ${res.status}`);
  return loadImage(Buffer.from(await res.arrayBuffer()));
}

/** Icono de la interfaz del juego. */
async function gameIcon(id: string) {
  const res = await fetch(`https://render.jesucristo69.com/icons/png/${id}.png`);
  if (!res.ok) throw new Error(`${id}: responde ${res.status}`);
  return loadImage(Buffer.from(await res.arrayBuffer()));
}

/** Parte dibujada de una imagen, sin el margen transparente. */
function drawn(img: Image) {
  const probe = createCanvas(img.width, img.height).getContext('2d');
  probe.drawImage(img, 0, 0);
  const { data } = probe.getImageData(0, 0, img.width, img.height);
  let [left, top, right, bottom] = [img.width, img.height, 0, 0];
  for (let i = 3, p = 0; i < data.length; i += 4, p++) {
    if (data[i] < 120) continue;
    const [x, y] = [p % img.width, Math.floor(p / img.width)];
    [left, right, top, bottom] = [Math.min(left, x), Math.max(right, x + 1), Math.min(top, y), Math.max(bottom, y + 1)];
  }
  return { x: left, y: top, w: right - left, h: bottom - top };
}

/**
 * Medallón de lado `size`. Los iconos que ya son redondos lo llenan; las figuras sueltas (icons/ y props/) van
 * sobre un disco de cuero, y a los logros (sa/) se les quita su propio aro.
 */
function medal(ctx: SKRSContext2D, id: string, img: Image, left: number, size: number) {
  const mid = left + size / 2;
  const loose = /^(icons|props)\//.test(id);
  const box = id.startsWith('sa/') ? { x: img.width * 0.18, y: img.height * 0.18, w: img.width * 0.64, h: img.height * 0.64 } : drawn(img);
  ctx.save();
  ctx.beginPath();
  ctx.arc(mid, size / 2, size / 2, 0, 7);
  ctx.clip();
  if (loose) {
    const disc = ctx.createRadialGradient(mid, size * 0.35, 4, mid, size / 2, size / 2);
    disc.addColorStop(0, '#7a5638');
    disc.addColorStop(1, '#38251a');
    ctx.fillStyle = disc;
    ctx.fillRect(left, 0, size, size);
  }
  const k = loose ? (size * 0.66) / Math.max(box.w, box.h) : (size * 1.03) / Math.min(box.w, box.h);
  ctx.drawImage(img, box.x, box.y, box.w, box.h, mid - (box.w * k) / 2, size / 2 - (box.h * k) / 2, box.w * k, box.h * k);
  ctx.restore();
}

/** Los objetos traen unos 16 px de aire alrededor de su casilla, donde caen brillos y puntas: se recorta la mitad. */
const AIR = 7;

async function icons() {
  const ids: string[] = Object.values(GEAR);
  const gear = await Promise.all(ids.map((id) => (id.includes('/') ? gameIcon(id) : item(id))));
  const S = 112;
  const strip = createCanvas(S * gear.length, S);
  const ctx = strip.getContext('2d');
  ctx.imageSmoothingQuality = 'high';
  gear.forEach((img, i) => {
    if (ids[i].includes('/')) medal(ctx, ids[i], img, i * S, S);
    else ctx.drawImage(img, AIR, AIR, img.width - AIR * 2, img.height - AIR * 2, i * S, 0, S, S);
  });
  await save('gear.webp', strip, 82);
  for (const id of PARTY.flat()) {
    const canvas = createCanvas(192, 192);
    const c = canvas.getContext('2d');
    c.imageSmoothingQuality = 'high';
    c.drawImage(await item(id), 0, 0, 192, 192);
    await save(`party/${id}.webp`, canvas, 86);
  }
}

// ---------- Fondo: un asedio al anochecer, en siluetas ----------

const W = 2400;
const H = 1350;
/** Números al azar, pero siempre los mismos: el dibujo no cambia de una vez a otra. */
function dice(seed: number) {
  let s = seed;
  return () => {
    s = (s * 1664525 + 1013904223) % 4294967296;
    return s / 4294967296;
  };
}
/** Perfil de montes: suma de ondas con un poco de grano. */
function ridge(seed: number, base: number, height: number, rough: number) {
  const rnd = dice(seed);
  const waves = Array.from({ length: 7 }, (_, i) => ({ f: (0.7 + rnd() * 0.6) * 1.9 ** i, a: rough ** i, p: rnd() * 6.283 }));
  const total = waves.reduce((n, w) => n + w.a, 0);
  return (x: number) => base - (height * waves.reduce((n, w) => n + w.a * Math.sin((x / W) * 6.283 * w.f + w.p), 0)) / total;
}
function land(ctx: SKRSContext2D, y: (x: number) => number, top: string, bottom: string, width = W) {
  const g = ctx.createLinearGradient(0, H - 680, 0, H);
  g.addColorStop(0, top);
  g.addColorStop(1, bottom);
  ctx.fillStyle = g;
  ctx.beginPath();
  ctx.moveTo(0, H + 4);
  for (let x = 0; x <= width; x += 4) ctx.lineTo(x, y(x));
  ctx.lineTo(width, H + 4);
  ctx.fill();
}
/** Bruma cálida entre dos planos. */
function haze(ctx: SKRSContext2D, y: number, height: number, color: string) {
  const g = ctx.createLinearGradient(0, y, 0, y + height);
  g.addColorStop(0, 'rgba(0,0,0,0)');
  g.addColorStop(0.6, color);
  g.addColorStop(1, 'rgba(0,0,0,0)');
  ctx.fillStyle = g;
  ctx.fillRect(0, y, W, height);
}
function tower(ctx: SKRSContext2D, x: number, foot: number, w: number, h: number, roof = 0) {
  const top = foot - h;
  ctx.fillRect(x - w / 2, top, w, h + 60);
  ctx.fillRect(x - w * 0.62, top - w * 0.16, w * 1.24, w * 0.3);
  if (roof) {
    ctx.beginPath();
    ctx.moveTo(x - w * 0.66, top - w * 0.14);
    ctx.lineTo(x, top - roof);
    ctx.lineTo(x + w * 0.66, top - w * 0.14);
    ctx.fill();
    return top - roof;
  }
  const n = 4;
  const m = (w * 1.24) / (n * 2 - 1);
  for (let i = 0; i < n; i++) ctx.fillRect(x - w * 0.62 + i * 2 * m, top - w * 0.42, m, w * 0.3);
  return top - w * 0.42;
}
function wall(ctx: SKRSContext2D, x0: number, x1: number, foot: number, h: number) {
  ctx.fillRect(x0, foot - h, x1 - x0, h + 60);
  for (let x = x0; x < x1 - 8; x += 22) ctx.fillRect(x, foot - h - 11, 12, 12);
}
/** Asta con pendón al viento. `long` es el largo de la tela y `lean` la inclinación del asta. */
function pennant(ctx: SKRSContext2D, x: number, foot: number, h: number, long: number, cloth: string, pole: string, lean = 0, wave = 0) {
  const tx = x + lean;
  const ty = foot - h;
  const t = Math.max(1.6, h / 90);
  ctx.strokeStyle = pole;
  ctx.lineWidth = t;
  ctx.beginPath();
  ctx.moveTo(x, foot);
  ctx.lineTo(tx, ty);
  ctx.stroke();
  ctx.fillStyle = pole;
  ctx.beginPath();
  ctx.moveTo(tx - t * 1.6, ty);
  ctx.lineTo(tx + lean * 0.05, ty - t * 8);
  ctx.lineTo(tx + t * 1.6, ty);
  ctx.fill();
  const deep = long * 0.42;
  const top = ty + t * 3;
  const s = (k: number) => Math.sin(k * 5 + wave) * long * 0.07 * k;
  ctx.fillStyle = cloth;
  ctx.beginPath();
  ctx.moveTo(tx, top);
  for (let k = 0; k <= 1.001; k += 0.05) ctx.lineTo(tx + long * k, top + s(k) + long * 0.05 * k);
  ctx.lineTo(tx + long * 0.74, top + deep / 2 + s(0.74));
  for (let k = 1; k >= -0.001; k -= 0.05) ctx.lineTo(tx + long * k, top + deep + s(k) - long * 0.03 * k);
  ctx.fill();
}
/** Fila de tropa vista de lejos: cabezas, hombros y lanzas. */
function troops(ctx: SKRSContext2D, y: (x: number) => number, from: number, to: number, size: number, color: string, cloth: string, seed: number) {
  const rnd = dice(seed);
  for (let x = from; x < to; x += size * (0.75 + rnd() * 0.5)) {
    const foot = y(x) + size * 0.7;
    const s = size * (0.85 + rnd() * 0.3);
    ctx.fillStyle = color;
    ctx.beginPath();
    ctx.ellipse(x, foot - s * 1.72, s * 0.17, s * 0.2, 0, 0, 7);
    ctx.fill();
    ctx.beginPath();
    ctx.ellipse(x, foot - s * 0.8, s * 0.42, s * 0.76, 0, 0, 7);
    ctx.fill();
    const r = rnd();
    if (r < 0.42) {
      ctx.strokeStyle = color;
      ctx.lineWidth = Math.max(1.4, s * 0.06);
      ctx.beginPath();
      ctx.moveTo(x + s * 0.3, foot);
      ctx.lineTo(x + s * (0.45 + rnd() * 0.3), foot - s * (3 + rnd() * 0.9));
      ctx.stroke();
    } else if (r < 0.5) pennant(ctx, x + s * 0.3, foot, s * (4.2 + rnd()), s * 1.7, cloth, color, s * 0.2, rnd() * 6);
  }
}

async function scene() {
  const canvas = createCanvas(W, H);
  const ctx = canvas.getContext('2d');
  const rnd = dice(7);
  const SUN = { x: 1010, y: 760 };

  const sky = ctx.createLinearGradient(0, 0, 0, 980);
  for (const [at, c] of [[0, '#2b2130'], [0.3, '#573038'], [0.58, '#a34a30'], [0.8, '#dd8340'], [1, '#f6c06a']] as const) sky.addColorStop(at, c);
  ctx.fillStyle = sky;
  ctx.fillRect(0, 0, W, H);
  const glow = ctx.createRadialGradient(SUN.x, SUN.y, 10, SUN.x, SUN.y, 900);
  for (const [at, c] of [[0, 'rgba(255,238,190,0.95)'], [0.07, 'rgba(255,220,150,0.75)'], [0.3, 'rgba(246,160,80,0.32)'], [1, 'rgba(200,80,40,0)']] as const) glow.addColorStop(at, c);
  ctx.fillStyle = glow;
  ctx.fillRect(0, 0, W, H);

  // Nubes: bandas de pinceladas largas, más encendidas por abajo cuanto más cerca del sol.
  for (let i = 0; i < 520; i++) {
    const band = Math.floor(rnd() * 9);
    const y = 60 + band * 74 + (rnd() - 0.5) * 60;
    const x = rnd() * W;
    const near = Math.max(0, 1 - Math.hypot(x - SUN.x, (y - SUN.y) * 1.6) / 1300);
    const len = 90 + rnd() * 330;
    ctx.save();
    ctx.translate(x, y);
    ctx.rotate(-0.05 + rnd() * 0.05);
    const lit = rnd() < 0.3 + near * 0.45;
    ctx.fillStyle = lit ? `rgba(255,${150 + Math.round(near * 80)},${90 + Math.round(near * 60)},${0.05 + near * 0.1})` : `rgba(52,28,38,${0.05 + rnd() * 0.07})`;
    ctx.beginPath();
    ctx.ellipse(0, 0, len, 5 + rnd() * 17, 0, 0, 7);
    ctx.fill();
    ctx.restore();
  }

  land(ctx, ridge(21, 800, 120, 0.62), '#b4603c', '#d88a4c');
  haze(ctx, 700, 260, 'rgba(255,196,120,0.4)');
  land(ctx, ridge(5, 880, 84, 0.58), '#8b4531', '#b0603a');

  // Castillo sobre su peña, a contraluz. En la portada cae entre el titular y el ping.
  const rock = (x: number) => 912 - 128 * Math.exp(-(((x - 1410) / 300) ** 4)) + Math.sin(x / 17) * 2 + Math.sin(x / 41) * 5;
  ctx.save();
  ctx.translate(-330, 0);
  ctx.fillStyle = '#5c2c25';
  const foot = 806;
  wall(ctx, 1235, 1595, foot + 14, 56);
  tower(ctx, 1240, foot + 24, 46, 104, 74);
  tower(ctx, 1592, foot + 24, 50, 96);
  tower(ctx, 1330, foot, 40, 176, 86);
  tower(ctx, 1500, foot, 44, 150, 82);
  wall(ctx, 1340, 1490, foot, 104);
  const keep = tower(ctx, 1412, foot, 84, 262);
  tower(ctx, 1446, foot - 236, 26, 66, 54);
  pennant(ctx, 1396, keep + 14, 92, 74, '#a8301c', '#5c2c25', 0, 1);
  pennant(ctx, 1240, foot - 150, 50, 40, '#a8301c', '#5c2c25', 0, 3);
  pennant(ctx, 1592, foot - 90, 54, 44, '#a8301c', '#5c2c25', 0, 5);
  land(ctx, rock, '#5c2c25', '#7a3c2b', W + 340);
  ctx.fillStyle = '#ffcf7a';
  for (const [x, y] of [[1404, 600], [1422, 640], [1404, 690], [1330, 668], [1500, 694], [1372, 744], [1450, 750]]) ctx.fillRect(x, y, 5, 11);
  ctx.restore();

  haze(ctx, 800, 240, 'rgba(240,150,84,0.42)');
  // Dos ejércitos, uno a cada lado del valle, y el primer plano.
  const far = ridge(33, 985, 34, 0.6);
  troops(ctx, far, 60, 1120, 15, '#5a2b25', '#b23a22', 3);
  troops(ctx, far, 1480, 2360, 15, '#5a2b25', '#3f6f93', 4);
  land(ctx, far, '#5a2b25', '#4a241f');
  haze(ctx, 940, 190, 'rgba(214,112,62,0.3)');
  const mid = ridge(48, 1085, 38, 0.6);
  troops(ctx, mid, -20, 860, 30, '#3a1d19', '#a8301c', 11);
  troops(ctx, mid, 1660, 2420, 30, '#3a1d19', '#355f80', 12);
  land(ctx, mid, '#3a1d19', '#2f1814');
  haze(ctx, 1050, 160, 'rgba(150,70,44,0.22)');

  const front = (x: number) => 1215 - 46 * Math.cos((x / W) * 6.283) + Math.sin(x / 90) * 7;
  for (const [x, h, long, lean, cloth] of [[58, 560, 250, 34, '#8e2817'], [214, 380, 170, 20, '#7d2415'], [2196, 420, 150, -24, '#2c4e69'], [2330, 540, 170, -36, '#335a78']] as const) pennant(ctx, x, front(x) + 60, h, long, cloth, '#211310', lean, x);
  for (let i = 0; i < 34; i++) {
    const x = i < 20 ? rnd() * 640 : W - rnd() * 520;
    ctx.strokeStyle = '#211310';
    ctx.lineWidth = 5;
    const top = front(x) - 190 - rnd() * 170;
    const tip = x + (rnd() - 0.4) * 60;
    ctx.beginPath();
    ctx.moveTo(x, front(x) + 40);
    ctx.lineTo(tip, top);
    ctx.stroke();
    ctx.fillStyle = '#211310';
    ctx.beginPath();
    ctx.moveTo(tip - 8, top - 6);
    ctx.lineTo(tip + 1, top - 46);
    ctx.lineTo(tip + 9, top - 6);
    ctx.lineTo(tip + 1, top + 8);
    ctx.fill();
  }
  land(ctx, front, '#291a13', '#291b13');
  // Hierba del primer plano y pavesas.
  ctx.strokeStyle = '#291a13';
  ctx.lineWidth = 3;
  for (let i = 0; i < 1100; i++) {
    const x = rnd() * W;
    ctx.beginPath();
    ctx.moveTo(x, front(x) + 6);
    ctx.quadraticCurveTo(x + 3, front(x) - 10, x + (rnd() - 0.3) * 22, front(x) - 10 - rnd() * 24);
    ctx.stroke();
  }
  for (let i = 0; i < 150; i++) {
    ctx.fillStyle = `rgba(255,${170 + Math.round(rnd() * 60)},90,${0.25 + rnd() * 0.6})`;
    ctx.beginPath();
    ctx.arc(rnd() * W, 420 + rnd() * 780, 0.9 + rnd() * 2, 0, 7);
    ctx.fill();
  }
  await save('hero.webp', canvas, 78);
}

async function main() {
  const only = process.argv[2];
  if (only !== 'fondo') await icons();
  if (only !== 'iconos') await scene();
}
void main().catch((err) => {
  console.error(err);
  process.exit(1);
});
