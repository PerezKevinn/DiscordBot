/**
 * Servidor estático mínimo para previsualizar web/ en local, sin dependencias.
 * Entiende las URL limpias de Vercel: /comandos es comandos.html y /en es en/index.html.
 * Lo que haya en web-local/ (fuera del repositorio) sustituye al archivo del mismo nombre de web/: sirve
 * para probar arte que aún no se puede publicar, p. ej. web-local/img/hero.webp.
 * Uso: node scripts/serveWeb.js (puerto 4321, o PORT).
 */
const http = require('http');
const fs = require('fs');
const path = require('path');
const root = path.join(__dirname, '..', 'web');
const local = path.join(__dirname, '..', 'web-local');
const types = { '.html': 'text/html; charset=utf-8', '.css': 'text/css', '.png': 'image/png', '.js': 'text/javascript', '.svg': 'image/svg+xml', '.webp': 'image/webp', '.woff2': 'font/woff2', '.json': 'application/json' };
const port = Number(process.env.PORT) || 4321;
http
  .createServer((req, res) => {
    const urlPath = decodeURIComponent((req.url || '/').split('?')[0]);
    const base = path.normalize(path.join(root, urlPath));
    const isFile = (f) => fs.existsSync(f) && fs.statSync(f).isFile();
    const file = [path.normalize(path.join(local, urlPath)), base, `${base}.html`, path.join(base, 'index.html')].find(isFile);
    // Rechaza rutas que salgan de web/ o web-local/ (p. ej. /../.env).
    if (!file || ![root, local].some((dir) => file.startsWith(dir + path.sep))) {
      res.writeHead(404);
      return res.end('No encontrado');
    }
    res.writeHead(200, { 'Content-Type': types[path.extname(file)] || 'application/octet-stream' });
    fs.createReadStream(file).pipe(res);
  })
  .listen(port, () => console.log(`Web en http://localhost:${port}`));
