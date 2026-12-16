// Zoom sur les bords des cartes de la liste d'opérations (frange de couleur ?).
const { open } = require('../lib/harness.js');
(async () => {
  for (const dark of [false, true]) {
    const t = await open({ hash: '#operations', dpr: 3, dark });
    await t.page.waitForTimeout(500);
    const box = await t.page.locator('.card.list').first().boundingBox();
    await t.shot('fringe-' + (dark ? 'dark' : 'light'), { clip: { x: 0, y: Math.max(0, box.y - 6), width: 140, height: 84 } });
    const box2 = await t.page.locator('.card.list').nth(1).boundingBox();
    await t.shot('fringe2-' + (dark ? 'dark' : 'light'), { clip: { x: 250, y: Math.max(0, box2.y - 6), width: 140, height: 84 } });
    console.log(dark ? 'dark' : 'light', JSON.stringify(box), t.errors.length ? t.errors : 'no errors');
    await t.close();
  }
})();
