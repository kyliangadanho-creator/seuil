// Restauration d'une sauvegarde, tableau jumeau, grand écran, mouvement réduit.
const { open, SHOTS } = require('../lib/harness.js');
(async () => {
  const log = [];
  const step = async (name, fn) => { try { const r = await fn(); log.push('ok  ' + name + (r !== undefined ? ' → ' + JSON.stringify(r) : '')); } catch (e) { log.push('ERR ' + name + ' : ' + String(e.message).split('\n')[0]); } };
  let t = await open({});
  let page = t.page;
  await step('restaurer depuis l’exemple', async () => {
    await page.evaluate(() => window.Seuil.go('reglages')); await page.waitForTimeout(400);
    await page.setInputFiles('input[type="file"]', require('path').join(SHOTS, 'backup.json'));
    await page.waitForTimeout(700); await t.shot('82-restaurer-confirm');
    const hold = page.locator('.hold').last(); const box = await hold.boundingBox();
    await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2); await page.mouse.down(); await page.waitForTimeout(2000); await page.mouse.up();
    await page.waitForTimeout(1500); await t.shot('83-restaure');
    return page.evaluate(() => { const s = window.Seuil.session.getState(); return { mode: s.mode, txs: s.data.txs.length, alertPct: s.data.settings.alertPct, stopMode: s.data.settings.stopMode }; });
  });
  await step('fichier illisible', async () => {
    await page.evaluate(() => window.Seuil.go('reglages')); await page.waitForTimeout(400);
    await page.setInputFiles('input[type="file"]', { name: 'x.json', mimeType: 'application/json', buffer: Buffer.from('{"pas":"une sauvegarde"}') });
    await page.waitForTimeout(600);
    return page.evaluate(() => [...document.querySelectorAll('.toast')].map((e) => e.innerText.replace(/\n/g, ' | ')));
  });
  await step('tableau jumeau', async () => {
    await page.evaluate(() => window.Seuil.go('bilan')); await page.waitForTimeout(500);
    const btn = page.locator('.table-btn').nth(1); await btn.scrollIntoViewIfNeeded(); await btn.click(); await page.waitForTimeout(300);
    await page.evaluate(() => { const el = document.querySelectorAll('.table-btn')[1]; el.scrollIntoView({ block: 'start' }); document.querySelector('.scroller').scrollTop -= 80; });
    await page.waitForTimeout(200); await t.shot('84-tableau');
  });
  log.push(JSON.stringify(t.errors)); await t.close();

  // Grand écran
  t = await open({ viewport: { width: 1280, height: 800 }, mobile: false }); page = t.page;
  await page.waitForTimeout(800);
  await step('bureau : accueil', async () => { await t.shot('85-bureau-accueil'); });
  await step('bureau : bilan', async () => { await page.evaluate(() => window.Seuil.go('bilan')); await page.waitForTimeout(500); await t.shot('86-bureau-bilan'); });
  await step('bureau : ajout', async () => { await page.click('.tab-add'); await page.waitForTimeout(500); await page.getByRole('button', { name: 'Essayer ici' }).click(); await page.waitForTimeout(700); await page.keyboard.type('12,5'); await page.waitForTimeout(200); await t.shot('87-bureau-ajout'); });
  await step('bureau : survol graphique', async () => {
    await page.evaluate(() => window.Seuil.closeAllSheets()); await page.waitForTimeout(500);
    await page.evaluate(() => window.Seuil.go('accueil')); await page.waitForTimeout(400);
    const svg = page.locator('.chart svg').first(); await svg.scrollIntoViewIfNeeded(); const box = await svg.boundingBox();
    await page.mouse.move(box.x + box.width * 0.3, box.y + box.height * 0.5); await page.waitForTimeout(300); await t.shot('88-bureau-survol');
  });
  log.push(JSON.stringify(t.errors)); await t.close();

  // Mouvement réduit
  t = await open({ reducedMotion: true }); page = t.page;
  await step('mouvement réduit : ajout', async () => { await page.click('.tab-add'); await page.waitForTimeout(150); await page.getByRole('button', { name: 'Essayer ici' }).click(); await page.waitForTimeout(250); await t.shot('89-reduit'); return page.evaluate(() => getComputedStyle(document.querySelector('.sheet')).transitionDuration); });
  log.push(JSON.stringify(t.errors)); await t.close();
  console.log(log.join('\n'));
})().catch((e) => { console.error(e); process.exit(1); });
