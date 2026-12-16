// Interactions : recherche, filtres, glisser-supprimer, tableau jumeau, navigation bilan → opérations, réglages, exports.
const { open, SHOTS } = require('../lib/harness.js');
(async () => {
  // Espace réel (stockage local) prérempli avec l'exemple, pour tester sur de vraies écritures.
  const t = await open({});
  const { page, errors } = t;
  const log = [];
  const step = async (name, fn) => { try { const r = await fn(); log.push('ok  ' + name + (r !== undefined ? ' → ' + JSON.stringify(r) : '')); } catch (e) { log.push('ERR ' + name + ' : ' + String(e.message).split('\n')[0]); } };
  const S = (fn, arg) => page.evaluate(fn, arg);
  await step('créer un espace réel depuis une sauvegarde de l’exemple', async () => {
    return S(async () => {
      const s = window.Seuil; const st = s.session.getState();
      const dump = st.store.dump();
      s.session.create(s.starterConfig({ cur: 'EUR', income: 215000, budget: 180000, cats: s.STARTER_CATS.map((c) => Object.assign({ on: true, lim: 0 }, c)) }));
      await new Promise((r) => setTimeout(r, 300));
      const real = s.session.getState();
      await real.store.restore(dump);
      await new Promise((r) => setTimeout(r, 300));
      const d = s.session.getState();
      return { mode: d.mode, txs: d.data.txs.length, cats: d.data.catList.length, rec: Object.keys(d.data.rec).length, goals: Object.keys(d.data.goals).length };
    });
  });
  await page.waitForTimeout(500);
  await S(() => window.Seuil.go('operations')); await page.waitForTimeout(500);
  await step('recherche « franprix »', async () => { await page.fill('input[type="search"], .search input', 'franprix'); await page.waitForTimeout(400); await t.shot('70-recherche'); return S(() => document.querySelectorAll('.scroller .row').length); });
  await step('recherche montant « 68,40 »', async () => { await page.fill('input[type="search"], .search input', '68,40'); await page.waitForTimeout(400); return S(() => [...document.querySelectorAll('.scroller .row .row-title')].map((e) => e.textContent)); });
  await step('vider la recherche', async () => { await page.fill('input[type="search"], .search input', ''); await page.waitForTimeout(300); });
  await step('filtre Revenus', async () => { await page.locator('.chips .chip', { hasText: 'Revenus' }).first().click(); await page.waitForTimeout(400); await t.shot('71-revenus'); return S(() => document.querySelector('.hd-sub, .header-sub, header p')?.textContent); });
  await step('filtre Tout', async () => { await page.locator('.chips .chip', { hasText: 'Tout' }).first().click(); await page.waitForTimeout(300); });
  await step('filtre Catégorie', async () => { await page.locator('.chips .chip', { hasText: 'Catégorie' }).first().click(); await page.waitForTimeout(700); await t.shot('72-catpick'); await page.locator('.sheet .chip', { hasText: 'Restaurants' }).first().click(); await page.waitForTimeout(700); await t.shot('73-filtre-cat'); return S(() => document.querySelectorAll('.scroller .row').length); });
  await step('retirer le filtre', async () => { await S(() => window.Seuil.go('operations', {})); await page.waitForTimeout(200); const chip = page.locator('.chips .chip[aria-pressed="true"]', { hasText: 'Restaurants' }).first(); if (await chip.count()) await chip.click(); await page.waitForTimeout(300); });
  await step('glisser pour supprimer + annuler', async () => {
    await S(() => { window.Seuil.setKept && 0; });
    const before = await S(() => window.Seuil.session.getState().data.txs.length);
    const row = page.locator('.scroller .row').first();
    const box = await row.boundingBox();
    const y = box.y + box.height / 2;
    await page.mouse.move(box.x + box.width - 30, y);
    await page.mouse.down();
    for (let i = 1; i <= 12; i++) { await page.mouse.move(box.x + box.width - 30 - i * 20, y); await page.waitForTimeout(12); }
    await t.shot('74-swipe');
    await page.mouse.up();
    await page.waitForTimeout(700);
    const mid = await S(() => window.Seuil.session.getState().data.txs.length);
    await t.shot('75-swipe-toast');
    await page.locator('.toast .toast-btn').first().click();
    await page.waitForTimeout(500);
    const after = await S(() => window.Seuil.session.getState().data.txs.length);
    return { before, mid, after };
  });
  await step('bilan : tableau jumeau', async () => { await S(() => window.Seuil.go('bilan')); await page.waitForTimeout(500); await page.locator('.table-btn').first().click(); await page.waitForTimeout(300); await page.locator('.table-btn').first().scrollIntoViewIfNeeded(); await t.shot('76-tableau'); await page.locator('.table-btn').first().click(); });
  await step('bilan : catégorie → opérations filtrées', async () => { await page.locator('button.rank').first().click(); await page.waitForTimeout(600); await t.shot('77-depuis-bilan'); return S(() => ({ hash: location.hash, rows: document.querySelectorAll('.scroller .row').length, chips: [...document.querySelectorAll('.chips .chip[aria-pressed="true"]')].map((e) => e.textContent.trim()) })); });
  await step('bilan : jour du calendrier → opérations', async () => {
    await S(() => window.Seuil.go('bilan')); await page.waitForTimeout(500);
    await page.locator('.heat-cell:not([disabled])').nth(2).click(); await page.waitForTimeout(300);
    await page.locator('.heat-detail .btn').click(); await page.waitForTimeout(600);
    await t.shot('78-jour');
    return S(() => ({ rows: document.querySelectorAll('.scroller .row').length, chips: [...document.querySelectorAll('.chips .chip[aria-pressed="true"]')].map((e) => e.textContent.trim()) }));
  });
  await step('bilan : mois précédent', async () => { await S(() => window.Seuil.go('bilan')); await page.waitForTimeout(400); await page.getByRole('button', { name: 'Période précédente' }).click(); await page.waitForTimeout(500); await t.full('79-bilan-nov'); });
  await step('réglages : mode alerte', async () => { await S(() => window.Seuil.go('reglages')); await page.waitForTimeout(400); await page.locator('button', { hasText: 'Alerter seulement' }).click(); await page.waitForTimeout(300); return S(() => window.Seuil.session.getState().data.settings.stopMode); });
  await step('réglages : seuil 60 %', async () => { await page.locator('input[type="range"]').first().fill('60'); await page.waitForTimeout(300); return S(() => window.Seuil.session.getState().data.settings.alertPct); });
  await step('export CSV (hors Claude : téléchargement)', async () => {
    const [dl] = await Promise.all([page.waitForEvent('download', { timeout: 5000 }), page.locator('button.row', { hasText: 'Exporter mes opérations' }).click()]);
    const p = await dl.path(); const txt = require('fs').readFileSync(p, 'utf8');
    return { name: dl.suggestedFilename(), lines: txt.split('\r\n').length, head: txt.slice(0, 80) };
  });
  await step('sauvegarde JSON', async () => {
    const [dl] = await Promise.all([page.waitForEvent('download', { timeout: 5000 }), page.locator('button.row', { hasText: 'Sauvegarde complète' }).click()]);
    const p = await dl.path(); const j = JSON.parse(require('fs').readFileSync(p, 'utf8'));
    require('fs').copyFileSync(p, require('path').join(SHOTS, 'backup.json'));
    return { name: dl.suggestedFilename(), keys: Object.keys(j), months: j.months ? Object.keys(j.months).length : null };
  });
  await page.waitForTimeout(4000);
  await step('tout effacer (maintien)', async () => {
    const b = page.locator('button', { hasText: 'Tout effacer' }).first();
    await b.scrollIntoViewIfNeeded(); await b.click(); await page.waitForTimeout(600); await t.shot('80-effacer-confirm');
    const hold = page.locator('.hold').last(); const box = await hold.boundingBox();
    await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2); await page.mouse.down(); await page.waitForTimeout(2000); await page.mouse.up();
    await page.waitForTimeout(1200); await t.shot('81-apres-effacement');
    return S(() => { const s = window.Seuil.session.getState(); return { mode: s.mode, txs: s.data ? s.data.txs.length : null, local: Object.keys(localStorage) }; });
  });
  console.log(log.join('\n')); console.log(JSON.stringify(errors));
  await t.close();
})().catch((e) => { console.error(e); process.exit(1); });
