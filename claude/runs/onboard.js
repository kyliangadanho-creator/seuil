// Création de l'espace, première dépense, import d'un relevé, rechargement.
const { open } = require('../lib/harness.js');
const CSV = [
  'Date;Libellé;Montant',
  '14/12/2026;CB CARREFOUR MARKET PARIS 11;-42,37',
  '13/12/2026;CB SNCF INTERNET;-64,00',
  '12/12/2026;PRLV FREE MOBILE;-15,99',
  '10/12/2026;CB BOULANGERIE DU COIN;-3,20',
  '08/12/2026;VIR SALAIRE DECEMBRE ACME;2400,00',
  '05/12/2026;CB UBER EATS;-27,80',
  '03/12/2026;PRLV LOYER DECEMBRE;-780,00',
  '02/12/2026;CB PHARMACIE LAFAYETTE;-12,45',
  '20/12/2026;CB FUTUR;-5,00',
  'ligne cassée',
].join('\n');
(async () => {
  const t = await open({});
  const { page, errors } = t;
  const log = [];
  const step = async (name, fn) => { try { await fn(); log.push('ok  ' + name); } catch (e) { log.push('ERR ' + name + ' : ' + String(e.message).split('\n')[0]); } };
  const state = () => page.evaluate(() => { const s = window.Seuil.session.getState(); return { mode: s.mode, storage: s.storage, txs: s.data ? s.data.txs.length : null, cats: s.data ? s.data.catList.length : null, sync: s.data ? s.data.sync.state : null }; });
  await step('créer mon espace', async () => { await page.locator('.banner .btn, .demo-banner .btn, button', { hasText: 'Créer mon espace' }).first().click(); await page.waitForTimeout(800); await t.shot('40-ob-devise'); });
  await step('continuer 1', async () => { await page.getByRole('button', { name: 'Continuer' }).click(); await page.waitForTimeout(500); });
  await step('revenus', async () => { await page.fill('#ob-income', '2400'); await page.waitForTimeout(200); await page.getByRole('button', { name: 'Mettre 80 % de mes revenus' }).click(); await page.waitForTimeout(300); await t.shot('41-ob-cadre'); });
  await step('continuer 2', async () => { await page.getByRole('button', { name: 'Continuer' }).click(); await page.waitForTimeout(500); await t.shot('42-ob-cats'); });
  await step('créer', async () => { await page.locator('.sheet-ft .btn-primary', { hasText: 'Créer mon espace' }).click(); await page.waitForTimeout(1200); await t.shot('43-accueil-vide'); });
  log.push('état : ' + JSON.stringify(await state()));
  await step('accueil vide entier', async () => { await page.waitForTimeout(3500); await t.full('44-accueil-vide'); });
  for (const r of ['operations', 'budgets', 'bilan']) await step('vide ' + r, async () => { await page.evaluate((x) => window.Seuil.go(x), r); await page.waitForTimeout(400); await t.shot('45-vide-' + r); });
  await step('première dépense', async () => {
    await page.evaluate(() => window.Seuil.go('accueil')); await page.waitForTimeout(300);
    await page.click('.tab-add'); await page.waitForTimeout(700);
    for (const k of ['2', '3', ',', '9']) { await page.locator('.keypad button', { hasText: new RegExp('^' + k + '$') }).first().click(); await page.waitForTimeout(50); }
    await page.locator('.chips .chip', { hasText: 'Courses' }).first().click(); await page.waitForTimeout(200);
    await page.fill('input[aria-label="Note"]', 'Monoprix'); await page.waitForTimeout(200);
    await t.shot('46-premiere-depense');
    await page.locator('.sheet-ft .btn-primary').click(); await page.waitForTimeout(900);
    await t.shot('47-accueil-1-depense');
  });
  log.push('état : ' + JSON.stringify(await state()));
  await step('import : ouvrir', async () => { await page.evaluate(() => window.Seuil.go('operations')); await page.waitForTimeout(300); await page.getByRole('button', { name: 'Importer un relevé' }).click(); await page.waitForTimeout(800); await t.shot('48-import'); });
  await step('import : coller', async () => { await page.fill('#csv-text', CSV); await page.waitForTimeout(200); await page.getByRole('button', { name: 'Analyser' }).click(); await page.waitForTimeout(800); await t.shot('49-import-apercu'); });
  await step('import : valider', async () => { await page.locator('.sheet-ft .btn-primary').click(); await page.waitForTimeout(1000); await t.shot('50-apres-import'); });
  log.push('état : ' + JSON.stringify(await state()));
  await step('accueil après import', async () => { await page.evaluate(() => window.Seuil.go('accueil')); await page.waitForTimeout(4500); await t.full('51-accueil-reel'); });
  await step('rechargement', async () => { await page.reload(); await page.waitForSelector('.tabbar'); await page.waitForTimeout(800); await t.shot('52-recharge'); });
  log.push('état après rechargement : ' + JSON.stringify(await state()));
  console.log(log.join('\n')); console.log(JSON.stringify(errors));
  await t.close();
})().catch((e) => { console.error(e); process.exit(1); });
