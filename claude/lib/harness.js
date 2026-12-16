// Banc d'essai : sert le dossier de l'app et ouvre une page de taille téléphone.
const http = require('http');
const fs = require('fs');
const path = require('path');
const { chromium } = require('playwright');
const ROOT = process.env.SEUIL_ROOT || path.join(__dirname, '..', '..', 'app');
// Les captures d'écran des parcours (dossier non versionné).
const SHOTS = process.env.SHOTS || path.join(__dirname, '..', 'shots');
fs.mkdirSync(SHOTS, { recursive: true });
const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.json': 'application/json' };

async function serve() {
  const server = http.createServer((req, res) => {
    let p = decodeURIComponent(req.url.split('?')[0]);
    if (p === '/') p = '/index.html';
    const file = path.join(ROOT, p);
    if (!file.startsWith(ROOT) || !fs.existsSync(file)) {
      res.writeHead(404);
      return res.end('not found');
    }
    res.writeHead(200, { 'content-type': TYPES[path.extname(file)] || 'application/octet-stream', 'cache-control': 'no-store' });
    fs.createReadStream(file).pipe(res);
  });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  return { server, url: 'http://127.0.0.1:' + server.address().port + '/' };
}

async function open(opts) {
  opts = opts || {};
  const { server, url } = await serve();
  const browser = await chromium.launch();
  const context = await browser.newContext({
    viewport: opts.viewport || { width: 390, height: 844 },
    deviceScaleFactor: opts.dpr || 1,
    isMobile: opts.mobile !== false,
    hasTouch: opts.mobile !== false,
    colorScheme: opts.dark ? 'dark' : 'light',
    locale: 'fr-FR',
    timezoneId: 'Europe/Paris',
    reducedMotion: opts.reducedMotion ? 'reduce' : 'no-preference',
  });
  const page = await context.newPage();
  const errors = [];
  page.on('console', (m) => {
    if (m.type() === 'error') errors.push('console: ' + m.text().slice(0, 400));
  });
  page.on('pageerror', (e) => errors.push('pageerror: ' + String(e.stack || e).slice(0, 700)));
  if (opts.init) await page.addInitScript(opts.init);
  await page.goto(url + (opts.hash || ''));
  await page.waitForSelector(opts.wait || '.tabbar', { timeout: 8000 }).catch(() => errors.push('timeout: ' + (opts.wait || '.tabbar')));
  const close = async () => {
    await browser.close();
    server.close();
  };
  const shot = (name, o) => page.screenshot(Object.assign({ path: path.join(SHOTS, name + '.png') }, o || {}));
  // Page entière, découpée en tranches lisibles.
  const full = async (name, slice) => {
    slice = slice || 1150;
    const tag = await page.addStyleTag({ content: 'html,body{height:auto!important;overflow:visible!important}#app,.shell,.scroller{height:auto!important;overflow:visible!important}.tabbar{position:fixed!important}' });
    await page.waitForTimeout(150);
    const total = await page.evaluate(() => document.documentElement.scrollHeight);
    const w = page.viewportSize().width;
    const files = [];
    for (let y = 0, i = 1; y < total; y += slice, i++) {
      const file = path.join(SHOTS, name + '-' + i + '.png');
      await page.screenshot({ path: file, fullPage: true, clip: { x: 0, y, width: w, height: Math.min(slice, total - y) } });
      files.push(file);
    }
    await tag.evaluate((el) => el.remove());
    return files;
  };
  return { page, context, errors, close, shot, full, url };
}
module.exports = { open, SHOTS };
