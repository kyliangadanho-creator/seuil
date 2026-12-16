// Navigateur de test au format téléphone, avec relevé des erreurs de la page.
const { chromium } = require('playwright');

async function launch() {
  return chromium.launch();
}
// Un « téléphone » : contexte isolé (son propre stockage), 390 × 844, tactile.
async function phone(browser, opts) {
  opts = opts || {};
  const context = await browser.newContext({
    viewport: opts.viewport || { width: 390, height: 844 },
    deviceScaleFactor: opts.scale || 1,
    isMobile: opts.mobile !== false,
    hasTouch: opts.mobile !== false,
    locale: 'fr-FR',
    timezoneId: 'Europe/Paris',
    colorScheme: opts.dark ? 'dark' : 'light',
    reducedMotion: opts.reducedMotion ? 'reduce' : 'no-preference',
    serviceWorkers: opts.serviceWorkers || 'allow',
  });
  const page = await context.newPage();
  const errors = [];
  page.on('console', (m) => {
    if (m.type() === 'error') errors.push('console: ' + m.text().slice(0, 300) + ' [' + ((m.location() && m.location().url) || '').slice(0, 120) + ']');
  });
  page.on('pageerror', (e) => errors.push('page: ' + String(e && e.stack ? e.stack : e).slice(0, 400)));
  return { context, page, errors };
}
module.exports = { launch, phone };
