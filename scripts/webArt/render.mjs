/**
 * Genera el arte de la web a partir de paquetes gratuitos y de uso comercial:
 *   - web/img/scene.webp: el valle de la portada y del cierre.
 *   - web/img/party/*.webp: un personaje por rol.
 *   - web/img/icons.webp: tira de iconos pintados (el orden está en web-src/icons.ts).
 *   - web/img/items.webp: el equipo de la demo del regear.
 * Los créditos salen en el pie de la web y en README.md. Los paquetes no van en el repositorio: hay que
 * bajarlos y pasar la carpeta que los contiene, con estos nombres:
 *   personajes/  KayKit Adventurers 1.0 (CC0): Characters/gltf y Assets/gltf, todo junto
 *                https://github.com/KayKit-Game-Assets/KayKit-Character-Pack-Adventures-1.0
 *   medieval/    KayKit Medieval Hexagon Pack 1.0 (CC0): Assets/gltf, todo junto
 *                https://github.com/KayKit-Game-Assets/KayKit-Medieval-Hexagon-Pack-1.0
 *   ravenmore/   Fantasy Icon Pack de Ravenmore (CC BY 3.0): la carpeta 512
 *                https://opengameart.org/content/fantasy-icon-pack-by-ravenmore-0
 *   game-icons/  SVG de https://game-icons.net (CC BY 3.0), con el nombre autor_icono.svg
 *   three/       el paquete three de npm (probado con la 0.188)
 * Uso: npm run web:art -- <carpeta>   (con Chrome instalado, o su ruta en CHROME_PATH)
 */
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { createCanvas, loadImage } from '@napi-rs/canvas';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const IMG = path.join(HERE, '..', '..', 'web', 'img');
const PACKS = process.argv[2] && path.resolve(process.argv[2]);
const CHROME = process.env.CHROME_PATH || 'C:/Program Files/Google/Chrome/Application/chrome.exe';
if (!PACKS || !fs.existsSync(path.join(PACKS, 'three'))) {
  console.error('Uso: npm run web:art -- <carpeta con los paquetes> (ver scripts/webArt/render.mjs)');
  process.exit(1);
}

// ---------- Renders en 3D: Chrome sin ventana, con un perfil temporal ----------

const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.gltf': 'model/gltf+json', '.glb': 'model/gltf-binary', '.png': 'image/png' };

function render3d(query) {
  return new Promise((resolve, reject) => {
    const images = {};
    let chrome;
    const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'massup-render-'));
    const finish = (err) => {
      clearTimeout(timer);
      server.close();
      chrome.once('exit', () => fs.rmSync(profile, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 }));
      chrome.kill();
      if (err) reject(new Error(err));
      else resolve(images);
    };
    const timer = setTimeout(() => finish(`el render ${query} no terminó a tiempo`), 90_000);
    const server = http.createServer((req, res) => {
      const url = decodeURIComponent(new URL(req.url, 'http://localhost').pathname);
      if (req.method === 'POST') {
        const chunks = [];
        req.on('data', (d) => chunks.push(d)).on('end', () => {
          const body = Buffer.concat(chunks).toString();
          res.end();
          if (url === '/done') finish(body);
          else images[url.split('/').pop()] = Buffer.from(body.split(',')[1], 'base64');
        });
        return;
      }
      const root = url.startsWith('/packs/') ? PACKS : HERE;
      const file = path.join(root, url.replace(/^\/packs/, ''));
      if (!file.startsWith(root + path.sep) || !fs.existsSync(file)) return res.writeHead(404).end();
      res.writeHead(200, { 'Content-Type': TYPES[path.extname(file)] ?? 'application/octet-stream' });
      fs.createReadStream(file).pipe(res);
    });
    server.listen(0, '127.0.0.1', () => {
      const page = `http://127.0.0.1:${server.address().port}/page.html?${query}`;
      chrome = spawn(CHROME, ['--headless=new', `--user-data-dir=${profile}`, '--no-first-run', '--disable-extensions', '--remote-debugging-port=0', page], { stdio: 'ignore' });
      chrome.once('error', (err) => finish(err.message));
    });
  });
}

// ---------- Composición ----------

async function save(file, canvas, quality) {
  const buf = await canvas.encode('webp', quality);
  fs.mkdirSync(path.dirname(path.join(IMG, file)), { recursive: true });
  fs.writeFileSync(path.join(IMG, file), buf);
  console.log(`web/img/${file}: ${Math.round(buf.length / 1024)} KB`);
}

async function scene() {
  const { valley } = await render3d('scene');
  const W = 2400;
  const H = 1200;
  const canvas = createCanvas(W, H);
  const ctx = canvas.getContext('2d');
  const sky = ctx.createLinearGradient(0, 0, 0, H * 0.74);
  for (const [at, color] of [[0, '#0d171c'], [0.3, '#14272f'], [0.58, '#2a4a52'], [0.8, '#6d7a68'], [0.93, '#c9965a'], [1, '#e8b36a']]) sky.addColorStop(at, color);
  ctx.fillStyle = sky;
  ctx.fillRect(0, 0, W, H);
  const sun = ctx.createRadialGradient(W * 0.72, H * 0.66, 0, W * 0.72, H * 0.66, 900);
  for (const [at, color] of [[0, 'rgba(255,190,110,.55)'], [0.4, 'rgba(240,160,90,.18)'], [1, 'rgba(240,160,90,0)']]) sun.addColorStop(at, color);
  ctx.fillStyle = sun;
  ctx.fillRect(0, 0, W, H);
  let seed = 5;
  const random = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  for (let i = 0; i < 220; i++) {
    const y = random() ** 1.6 * H * 0.42;
    ctx.fillStyle = `rgba(230,238,236,${(0.15 + random() * 0.5) * (1 - y / (H * 0.45))})`;
    ctx.beginPath();
    ctx.arc(random() * W, y, random() < 0.1 ? 1.7 : 1, 0, 7);
    ctx.fill();
  }
  ctx.drawImage(await loadImage(valley), 0, 0);
  await save('scene.webp', canvas, 80);
}

/** Todos con el mismo encuadre y los pies a la misma altura, para ponerlos en fila. */
async function party() {
  const K = 0.38;
  for (const [name, png] of Object.entries(await render3d('party'))) {
    const img = await loadImage(png);
    const canvas = createCanvas(320, 340);
    canvas.getContext('2d').drawImage(img, 160 - (img.width / 2) * K, 334 - 988 * K, img.width * K, img.height * K);
    await save(`party/${name}.webp`, canvas, 88);
  }
}

/** Icono de Ravenmore dibujado en un cuadro de lado `size`. Cada uno trae un margen distinto: se recorta para que todos llenen el cuadro. */
async function painted(ctx, name, x, y, size) {
  const img = await loadImage(path.join(PACKS, 'ravenmore', `${name}.png`));
  const probe = createCanvas(img.width, img.height).getContext('2d');
  probe.drawImage(img, 0, 0);
  const { data } = probe.getImageData(0, 0, img.width, img.height);
  // Una fila o columna cuenta si tiene unos cuantos puntos: algún icono trae motas sueltas lejos del dibujo.
  const rows = new Uint16Array(img.height);
  const cols = new Uint16Array(img.width);
  for (let i = 3, p = 0; i < data.length; i += 4, p++) {
    if (data[i] < 100) continue;
    rows[Math.floor(p / img.width)]++;
    cols[p % img.width]++;
  }
  const solid = (n) => n > 5;
  const [left, right] = [cols.findIndex(solid), cols.findLastIndex(solid) + 1];
  const [top, bottom] = [rows.findIndex(solid), rows.findLastIndex(solid) + 1];
  const [w, h] = [right - left, bottom - top];
  const k = size / Math.max(w, h);
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(img, left, top, w, h, x + (size - w * k) / 2, y + (size - h * k) / 2, w * k, h * k);
}

async function icons() {
  const source = fs.readFileSync(path.join(HERE, '..', '..', 'web-src', 'icons.ts'), 'utf8');
  const names = [...source.match(/PAINTED = \[([\s\S]*?)\]/)[1].matchAll(/'(\w+)'/g)].map((m) => m[1]);
  const S = 112;
  const canvas = createCanvas(S * names.length, S);
  const ctx = canvas.getContext('2d');
  for (const [i, name] of names.entries()) await painted(ctx, name, i * S + 4, 4, S - 8);
  await save('icons.webp', canvas, 86);
}

/** Equipo del regear: seis huecos de la build y, al final, la armadura y las botas que no cuadran. */
async function items() {
  const ITEMS = ['upg_dagger', 'upg_helmet', 'upg_armor', 'lorc_leather-boot', 'delapouite_cape', 'delapouite_horse-head', 'armor', 'lorc_boots'];
  const S = 96;
  const canvas = createCanvas(S * ITEMS.length, S);
  const ctx = canvas.getContext('2d');
  for (const [i, name] of ITEMS.entries()) {
    const x = i * S;
    const tile = ctx.createRadialGradient(x + S / 2, S * 0.4, 4, x + S / 2, S / 2, S * 0.75);
    tile.addColorStop(0, '#4a4234');
    tile.addColorStop(1, '#221d17');
    ctx.fillStyle = tile;
    ctx.fillRect(x, 0, S, S);
    const svg = path.join(PACKS, 'game-icons', `${name}.svg`);
    if (!fs.existsSync(svg)) {
      await painted(ctx, name, x + 11, 11, S - 22);
      continue;
    }
    // Los de Game-icons son blancos sobre negro: se quita el fondo y se tiñen de cuero o de acero.
    const text = fs.readFileSync(svg, 'utf8').replace('<path d="M0 0h512v512H0z"/>', '').replace('<svg ', '<svg width="256" height="256" ');
    const tint = createCanvas(256, 256);
    const t = tint.getContext('2d');
    t.drawImage(await loadImage(Buffer.from(text)), 0, 0);
    t.globalCompositeOperation = 'source-in';
    const color = t.createLinearGradient(0, 0, 90, 256);
    for (const [at, c] of name === 'lorc_boots' ? [[0, '#c3cbd1'], [1, '#6f7a83']] : [[0, '#e2b06a'], [1, '#8a5527']]) color.addColorStop(at, c);
    t.fillStyle = color;
    t.fillRect(0, 0, 256, 256);
    ctx.drawImage(tint, x + 13, 13, S - 26, S - 26);
  }
  await save('items.webp', canvas, 88);
}

await items();
await icons();
await party();
await scene();
