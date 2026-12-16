// Thème sombre : accueil, fiche d'ajout, détail de catégorie.
const { open } = require('../lib/harness.js');
(async () => {
  const t = await open({ dark: true });
  const { page, errors } = t;
  await page.waitForTimeout(900);
  await t.full('60-accueil-d');
  await page.click('.tab-add'); await page.waitForTimeout(500);
  await page.getByRole('button', { name: 'Essayer ici' }).click(); await page.waitForTimeout(700);
  for (const k of ['4', '5']) await page.locator('.keypad button', { hasText: new RegExp('^' + k + '$') }).first().click();
  await page.locator('.chips .chip', { hasText: 'Restaurants' }).first().click(); await page.waitForTimeout(300);
  await t.shot('61-tx-d');
  await page.evaluate(() => window.Seuil.closeAllSheets()); await page.waitForTimeout(600);
  await page.evaluate(() => window.Seuil.go('budgets')); await page.waitForTimeout(300);
  await page.locator('button.cat').nth(2).click(); await page.waitForTimeout(800);
  await t.shot('62-cat-detail-d');
  console.log(JSON.stringify(errors));
  await t.close();
})().catch((e) => { console.error(e); process.exit(1); });
