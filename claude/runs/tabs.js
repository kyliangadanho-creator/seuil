// Parcourt les onglets et capture chaque écran en entier.
const { open } = require('../lib/harness.js');
(async () => {
  const dark = process.argv.includes('--dark');
  const t = await open({ dark });
  const { page, errors } = t;
  const tag = dark ? 'd' : 'l';
  const out = {};
  for (const [route, name] of [['operations', '03-operations'], ['budgets', '04-budgets'], ['bilan', '05-bilan'], ['reglages', '06-reglages']]) {
    await page.evaluate((r) => window.Seuil.go(r), route);
    await page.waitForTimeout(500);
    out[route] = await t.full(name + '-' + tag);
  }
  // Bilan annuel
  await page.evaluate(() => window.Seuil.go('bilan'));
  await page.waitForTimeout(300);
  const seg = page.locator('.seg button, .segmented button').filter({ hasText: 'Année' }).first();
  if (await seg.count()) {
    await seg.click();
    await page.waitForTimeout(500);
    out.annee = await t.full('07-bilan-annee-' + tag);
  } else out.annee = 'segmented introuvable';
  console.log(JSON.stringify({ out, errors }, null, 1));
  await t.close();
})().catch((e) => { console.error(e); process.exit(1); });
