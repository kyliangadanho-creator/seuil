/* Seuil — service worker : garde l'app sur l'appareil pour qu'elle s'ouvre sans réseau.
 * Ne touche qu'aux fichiers du site. Les échanges avec le service de comptes et la base de
 * données ne passent jamais par ce cache.
 */
const VERSION = '4cf2f1ecd9';
const CACHE = 'seuil-' + VERSION;
const ASSETS = ["./","seuil.84c7a6615c.css","config.51393a0981.js","firebase.d779ad6a91.js","seuil.8abd75659b.js","manifest.webmanifest","icons/apple-touch-icon.png","icons/favicon.svg","icons/icon-192.png","icons/icon-512.png","icons/maskable-512.png"];

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches
      .open(CACHE)
      // « no-cache » : chaque fichier est redemandé à l'hébergeur, pour ne jamais ranger ici une ancienne
      // page que le navigateur aurait encore en réserve.
      .then((cache) => cache.addAll(ASSETS.map((url) => new Request(url, { cache: 'no-cache' }))))
      .then(() => self.skipWaiting())
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) => Promise.all(keys.filter((k) => k.indexOf('seuil-') === 0 && k !== CACHE).map((k) => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

const shell = () => caches.match('./', { cacheName: CACHE });

self.addEventListener('fetch', (event) => {
  const req = event.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  if (url.origin !== self.location.origin) return;
  if (req.mode === 'navigate') {
    // La page : le réseau d'abord (pour recevoir les mises à jour), la copie gardée s'il tarde ou manque.
    // On demande chaque fois à l'hébergeur si la page a changé : sinon le navigateur peut resservir pendant
    // plusieurs minutes une ancienne page, dont les fichiers n'existent parfois plus.
    let ask = req;
    try {
      ask = new Request(req, { cache: 'no-cache' });
    } catch (e) {
      ask = req;
    }
    event.respondWith(
      new Promise((resolve) => {
        let done = false;
        const finish = (res) => {
          if (done || !res) return;
          done = true;
          resolve(res);
        };
        const fallback = () =>
          shell().then((res) => {
            if (res) finish(res);
            return res;
          });
        const timer = setTimeout(fallback, 3000);
        fetch(ask)
          .then((res) => {
            clearTimeout(timer);
            if (res && res.ok) finish(res);
            else return fallback().then((cached) => cached || finish(res));
            return null;
          })
          .catch(() => {
            clearTimeout(timer);
            return fallback().then((cached) => cached || finish(Response.error()));
          });
      })
    );
    return;
  }
  // Les autres fichiers portent une empreinte dans leur nom : la copie gardée est toujours la bonne.
  event.respondWith(caches.match(req, { cacheName: CACHE }).then((hit) => hit || fetch(req)));
});
