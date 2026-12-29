/**
 * Servidor estático mínimo para previsualizar web/ en local, sin dependencias.
 * Entiende las URL limpias de Vercel: /comandos es comandos.html y /en es en/index.html.
 * Uso: node scripts/serveWeb.js (puerto 4321, o PORT).
 */
const http = require('http');
const fs = require('fs');
const path = require('path');
const root = path.join(__dirname, '..', 'web');
const types = { '.html': 'text/html; charset=utf-8', '.css': 'text/css', '.png': 'image/png', '.js': 'text/javascript', '.svg': 'image/svg+xml', '.webp': 'image/webp', '.woff2': 'font/woff2', '.json': 'application/json' };
const port = Number(process.env.PORT) || 4321;
http
  .createServer((req, res) => {
    const urlPath = decodeURIComponent((req.url || '/').split('?')[0]);
    const base = path.normalize(path.join(root, urlPath));
    const isFile = (f) => fs.existsSync(f) && fs.statSync(f).isFile();
    const file = [base, `${base}.html`, path.join(base, 'index.html')].find(isFile);
    // Rechaza rutas que salgan de web/ (p. ej. /../.env).
    if (!file || !file.startsWith(root + path.sep)) {
      res.writeHead(404);
      return res.end('No encontrado');
    }
    res.writeHead(200, { 'Content-Type': types[path.extname(file)] || 'application/octet-stream' });
    fs.createReadStream(file).pipe(res);
  })
  .listen(port, () => console.log(`Web en http://localhost:${port}`));
