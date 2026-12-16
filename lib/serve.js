// Petit serveur de fichiers pour les essais : sert un dossier sous un sous-chemin, comme l'hébergeur le fera.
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
    res.writeHead(200, { 'content-type': TYPES[path.extname(file)] || 'application/octet-stream', 'cache-control': 'no-cache' });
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
