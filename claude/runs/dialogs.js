// Boîtes de dialogue à plusieurs largeurs d'écran.
const { open } = require('../lib/harness.js');
(async () => {
  for (const w of [320, 360, 375, 390, 430]) {
    const s = await open({ viewport: { width: w, height: 700 }, dpr: 2 });
    await s.page.waitForTimeout(400);
    await s.page.locator('button[aria-label="Ajouter une opération"]').click();
    await s.page.waitForTimeout(500);
    const m = await s.page.evaluate(() => { const d = document.querySelector('.dialog').getBoundingClientRect(); return { dialog: [Math.round(d.left), Math.round(d.right)], btns: [...document.querySelectorAll('.dialog-actions .btn')].map((b) => { const r = b.getBoundingClientRect(); return b.innerText + ' ' + [Math.round(r.left), Math.round(r.top), Math.round(r.width)].join('/'); }), scrollW: document.documentElement.scrollWidth }; });
    console.log(w, JSON.stringify(m));
    await s.shot('dlg-' + w, { clip: { x: 0, y: 180, width: w, height: 340 } });
    await s.page.keyboard.press('Escape');
    await s.page.waitForTimeout(350);
    await s.page.evaluate(() => { window.Seuil.confirm({ title: 'Tout effacer ?', text: 'Tes opérations, tes catégories et tes réglages seront supprimés définitivement.', confirmLabel: 'Tout effacer', danger: true, hold: true }); });
    await s.page.waitForTimeout(450);
    console.log('   hold', JSON.stringify(await s.page.evaluate(() => [...document.querySelectorAll('.dialog-actions .btn')].map((b) => { const r = b.getBoundingClientRect(); return [Math.round(r.left), Math.round(r.top), Math.round(r.width)].join('/'); }))), s.errors.length ? s.errors : '');
    await s.close();
  }
})();
