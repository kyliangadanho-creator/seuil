// Parcours « ajouter une dépense » dans l'exemple : dialogue, clavier, stop loss, maintien, notification.
const { open } = require('../lib/harness.js');
(async () => {
  const t = await open({});
  const { page, errors } = t;
  const log = [];
  const step = async (name, fn) => { try { await fn(); log.push('ok  ' + name); } catch (e) { log.push('ERR ' + name + ' : ' + String(e.message).split('\n')[0]); } };
  await step('ouvrir +', async () => { await page.click('.tab-add'); await page.waitForTimeout(500); await t.shot('10-confirm-exemple'); });
  await step('essayer ici', async () => { await page.getByRole('button', { name: 'Essayer ici' }).click(); await page.waitForTimeout(700); await t.shot('11-tx-vide'); });
  await step('taper 12,50', async () => {
    for (const k of ['1', '2', ',', '5', '0']) { await page.locator('.keypad button', { hasText: new RegExp('^' + (k === ',' ? ',' : k) + '$') }).first().click(); await page.waitForTimeout(60); }
    await page.waitForTimeout(200); await t.shot('12-tx-montant');
  });
  await step('catégorie Courses', async () => { await page.locator('.chips .chip', { hasText: 'Courses' }).first().click(); await page.waitForTimeout(250); await t.shot('13-tx-courses'); });
  await step('catégorie Restaurants (stop)', async () => { await page.locator('.chips .chip', { hasText: 'Restaurants' }).first().click(); await page.waitForTimeout(250); await t.shot('14-tx-stop'); });
  await step('maintenir pour dépasser', async () => {
    const b = page.locator('.sheet-footer .btn, .sheet .btn-crit').filter({ hasText: 'Maintenir' }).first();
    const box = await b.boundingBox();
    await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
    await page.mouse.down();
    await page.waitForTimeout(600); await t.shot('15-tx-maintien');
    await page.waitForTimeout(1400);
    await page.mouse.up();
    await page.waitForTimeout(700); await t.shot('16-tx-toast');
  });
  log.push('sheets ouvertes : ' + (await page.evaluate(() => window.Seuil.sheetsOpen())));
  log.push('toasts : ' + JSON.stringify(await page.evaluate(() => [...document.querySelectorAll('.toast')].map((e) => e.innerText.replace(/\n/g, ' | ')))));
  await step('annuler via toast', async () => { await page.locator('.toast .toast-btn').first().click(); await page.waitForTimeout(500); await t.shot('17-apres-annuler'); });
  console.log(log.join('\n')); console.log(JSON.stringify(errors));
  await t.close();
})().catch((e) => { console.error(e); process.exit(1); });
