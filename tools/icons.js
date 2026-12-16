// Dessine les icônes du site (écran d'accueil, onglet) à partir du signe de Seuil.
//   node tools/icons.js   →   web/icons/*.png
// À relancer seulement si le dessin change : les images sont gardées avec les sources.
const path = require('path');
const { chromium } = require('playwright');

const OUT = path.join(__dirname, '..', 'web', 'icons');
const INK = '#191919';
const PAPER = '#f9f9f9';
const svg = (rx) =>
  `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 48 48" width="100%" height="100%" style="display:block">` +
  `<rect width="48" height="48" rx="${rx}" fill="${INK}"/>` +
  `<path d="M11 14.5h26" stroke="${PAPER}" stroke-width="3" stroke-linecap="round" fill="none"/>` +
  `<rect x="11.5" y="27.5" width="6" height="10" rx="2" fill="${PAPER}"/>` +
  `<rect x="21" y="20.5" width="6" height="17" rx="2" fill="${PAPER}"/>` +
  `<rect x="30.5" y="24.5" width="6" height="13" rx="2" fill="${PAPER}"/></svg>`;
// [fichier, côté en pixels, arrondi] — arrondi 0 : le système découpe lui-même l'icône (iPhone, icône adaptable).
const ICONS = [
  ['icon-192.png', 192, 13],
  ['icon-512.png', 512, 13],
  ['maskable-512.png', 512, 0],
  ['apple-touch-icon.png', 180, 0],
];

(async () => {
  const browser = await chromium.launch();
  const page = await browser.newPage({ deviceScaleFactor: 1 });
  for (const [name, size, rx] of ICONS) {
    await page.setViewportSize({ width: size, height: size });
    await page.setContent(`<!DOCTYPE html><html><body style="margin:0;background:transparent;width:${size}px;height:${size}px">${svg(rx)}</body></html>`);
    await page.screenshot({ path: path.join(OUT, name), omitBackground: rx > 0, clip: { x: 0, y: 0, width: size, height: size } });
    console.log(name, size + 'px');
  }
  await browser.close();
})();
