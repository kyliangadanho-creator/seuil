// Petit serveur de fichiers pour les essais : sert un dossier sous un sous-chemin, comme l'hébergeur le fera.
// opts.cache : valeur de l'en-tête Cache-Control (par exemple « max-age=600 », comme GitHub Pages).
const http = require('http');
const fs = require('fs');
const path = require('path');
const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.png': 'image/png', '.svg': 'image/svg+xml', '.webmanifest': 'application/manifest+json', '.txt': 'text/plain; charset=utf-8', '.json': 'application/json' };

module.exports = function serve(dir, opts) {
  opts = opts || {};
  const base = opts.base || '/seuil/';
  const state = { down: false, hits: [] };
  const server = http.createServer((req, res) => {
    const url = new URL(req.url, 'http://x');
    state.hits.push(url.pathname);
    if (state.down) return req.socket.destroy(); // panne simulée de l'hébergeur
    if (!url.pathname.startsWith(base)) {
      res.writeHead(404);
      return res.end('introuvable');
    }
    let rel = decodeURIComponent(url.pathname.slice(base.length)) || 'index.html';
    if (rel.endsWith('/')) rel += 'index.html';
    const file = path.join(dir, rel);
    if (!file.startsWith(path.resolve(dir)) || !fs.existsSync(file) || fs.statSync(file).isDirectory()) {
      res.writeHead(404);
      return res.end('introuvable');
    }
    const headers = { 'content-type': TYPES[path.extname(file)] || 'application/octet-stream', 'cache-control': opts.cache || 'no-cache' };
    if (opts.cache) {
      // Comme un hébergeur réel : le navigateur peut garder le fichier un moment, puis demander s'il a changé.
      const stat = fs.statSync(file);
      headers.etag = '"' + stat.size.toString(16) + '-' + Math.floor(stat.mtimeMs).toString(16) + '"';
      if (req.headers['if-none-match'] === headers.etag) {
        res.writeHead(304, headers);
        return res.end();
      }
    }
    res.writeHead(200, headers);
    fs.createReadStream(file).pipe(res);
  });
  return new Promise((resolve) => {
    server.listen(opts.port || 0, '127.0.0.1', () => {
      const port = server.address().port;
      resolve({ url: 'http://127.0.0.1:' + port + base, port, state, close: () => new Promise((r) => server.close(r)) });
      server.unref();
    });
  });
};
