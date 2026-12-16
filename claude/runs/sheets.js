// Parcours des fiches : détail de catégorie, création de catégorie, récurrence, objectif, date.
const { open } = require('../lib/harness.js');
(async () => {
  const t = await open({});
  const { page, errors } = t;
  const log = [];
  const step = async (name, fn) => { try { await fn(); log.push('ok  ' + name); } catch (e) { log.push('ERR ' + name + ' : ' + String(e.message).split('\n')[0]); } };
  const closeAll = async () => { await page.evaluate(() => window.Seuil.closeAllSheets()); await page.waitForTimeout(600); };
  await page.evaluate(() => window.Seuil.go('budgets'));
  await page.waitForTimeout(400);
  await step('détail Restaurants', async () => { await page.locator('button.cat').first().click(); await page.waitForTimeout(800); await t.shot('20-cat-detail'); });
  await step('détail : défiler', async () => {
    await page.evaluate(() => { const b = document.querySelector('.sheet-body'); if (b) b.scrollTop = 99999; });
    await page.waitForTimeout(300); await t.shot('21-cat-detail-bas');
  });
  await step('modifier la catégorie', async () => { await page.locator('.sheet-ft .btn', { hasText: 'Modifier' }).last().click(); await page.waitForTimeout(800); await t.shot('22-cat-edit'); });
  await step('modifier : défiler', async () => {
    await page.evaluate(() => { const b = [...document.querySelectorAll('.sheet-body')].pop(); if (b) b.scrollTop = 99999; });
    await page.waitForTimeout(300); await t.shot('23-cat-edit-bas');
  });
  await closeAll();
  await step('nouvelle catégorie', async () => { await page.getByRole('button', { name: 'Nouvelle' }).first().click(); await page.waitForTimeout(800); await t.shot('24-cat-new'); });
  await closeAll();
  await page.evaluate(() => window.Seuil.go('reglages'));
  await page.waitForTimeout(400);
  await step('nouvelle récurrence', async () => { await page.getByRole('button', { name: 'Ajouter', exact: true }).first().click(); await page.waitForTimeout(800); await t.shot('25-rec-new'); });
  await closeAll();
  await step('plafond et revenus', async () => { await page.locator('button.row', { hasText: 'Plafond de dépenses' }).click(); await page.waitForTimeout(800); await t.shot('26-limits'); });
  await closeAll();
  await step('devise', async () => { await page.locator('button.row', { hasText: 'Devise' }).click(); await page.waitForTimeout(800); await t.shot('27-devise'); });
  await closeAll();
  await page.evaluate(() => window.Seuil.go('accueil'));
  await page.waitForTimeout(400);
  await step('nouvel objectif', async () => { await page.evaluate(() => window.Seuil.openSheet(window.Seuil.GoalSheet, {})); await page.waitForTimeout(800); await t.shot('28-goal-new'); });
  await closeAll();
  await step('date', async () => { await page.evaluate(() => window.Seuil.pickDate({ value: window.Seuil.today(), max: window.Seuil.today(), onPick() {}, title: 'Date de l’opération' })); await page.waitForTimeout(800); await t.shot('29-date'); });
  await closeAll();
  await step('opération existante', async () => { await page.evaluate(() => window.Seuil.go('operations')); await page.waitForTimeout(400); await page.locator('.txrow, .row.tx, button.row').first().click(); await page.waitForTimeout(800); await t.shot('30-tx-edit'); });
  console.log(log.join('\n')); console.log(JSON.stringify(errors));
  await t.close();
})().catch((e) => { console.error(e); process.exit(1); });
