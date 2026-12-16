// Finitions : liseré des cartes, fond rouge seulement pendant le glissement, boutons des boîtes de dialogue.
const { open } = require('../lib/harness.js');
(async () => {
  const t = await open({ hash: '#operations', dpr: 3 });
  const { page } = t;
  const log = (...a) => console.log(...a);
  await page.waitForTimeout(500);
  const card = await page.locator('.card.list').first().boundingBox();
  await t.shot('p1-fringe-rest', { clip: { x: 0, y: Math.max(0, card.y - 6), width: 140, height: 84 } });
  const count = () => page.evaluate(() => window.Seuil.session.getState().data.txs.length);
  const swiping = () => page.evaluate(() => document.querySelectorAll('.swipe.swiping').length);
  const n0 = await count();

  // 1) glissement partiel puis relâché : la ligne revient, le fond rouge disparaît
  const row = page.locator('.swipe .row').nth(1);
  const box = await row.boundingBox();
  const y = box.y + box.height / 2;
  await page.mouse.move(box.x + box.width - 30, y);
  await page.mouse.down();
  for (let i = 1; i <= 5; i++) { await page.mouse.move(box.x + box.width - 30 - i * 14, y); await page.waitForTimeout(40); }
  await page.waitForTimeout(250); // pause : la vitesse retombe à zéro
  await page.mouse.move(box.x + box.width - 30 - 71, y);
  await page.waitForTimeout(60);
  log('mid-drag swiping =', await swiping());
  await t.shot('p2-swipe-mid', { clip: { x: 0, y: box.y - 20, width: 390, height: 110 } });
  await page.mouse.up();
  await page.waitForTimeout(150);
  log('just after release swiping =', await swiping(), '(still animating back)');
  await page.waitForTimeout(400);
  log('after settle swiping =', await swiping(), 'txs', await count(), '(expected', n0 + ')');
  await t.shot('p3-swipe-back', { clip: { x: 0, y: box.y - 20, width: 390, height: 110 } });

  // 2) glissement complet : suppression, puis Annuler
  const b2 = await page.locator('.swipe .row').nth(1).boundingBox();
  const y2 = b2.y + b2.height / 2;
  await page.mouse.move(b2.x + b2.width - 30, y2);
  await page.mouse.down();
  for (let i = 1; i <= 12; i++) { await page.mouse.move(b2.x + b2.width - 30 - i * 20, y2); await page.waitForTimeout(12); }
  await t.shot('p4-swipe-full', { clip: { x: 0, y: b2.y - 20, width: 390, height: 110 } });
  await page.mouse.up();
  await page.waitForTimeout(700);
  log('after delete txs', await count(), 'swiping', await swiping());
  await page.getByRole('button', { name: 'Annuler' }).click();
  await page.waitForTimeout(600);
  log('after undo txs', await count(), 'swiping', await swiping());

  // 3) clic simple sur une ligne après ces gestes : ouvre bien la fiche
  await page.locator('.swipe .row').nth(2).click();
  await page.waitForTimeout(600);
  log('sheet open after tap =', await page.evaluate(() => !!document.querySelector('.sheet-root[data-state="open"], .sheet[data-state="open"], .sheet')));
  await page.keyboard.press('Escape');
  await page.waitForTimeout(500);

  // 4) boîte de dialogue « Tu es dans l'exemple »
  await page.locator('button[aria-label="Ajouter une opération"]').click();
  await page.waitForTimeout(500);
  const m = await page.evaluate(() => [...document.querySelectorAll('.dialog-actions .btn')].map((b) => { const r = b.getBoundingClientRect(); const range = document.createRange(); range.selectNodeContents(b); const tr = range.getBoundingClientRect(); return { label: b.innerText, w: Math.round(r.width), text: Math.round(tr.width), padL: Math.round(tr.left - r.left), padR: Math.round(r.right - tr.right) }; }));
  log('dialog buttons', JSON.stringify(m));
  await t.shot('p5-dialog');
  await page.getByRole('button', { name: 'Essayer ici' }).click();
  await page.waitForTimeout(600);
  await page.keyboard.press('Escape');
  await page.waitForTimeout(400);

  // 5) une boîte « Annuler / Supprimer » (libellés courts : deux moitiés égales)
  await page.evaluate(() => { window.Seuil.confirm({ title: 'Supprimer cet objectif ?', confirmLabel: 'Supprimer', danger: true }); });
  await page.waitForTimeout(500);
  log('short dialog', JSON.stringify(await page.evaluate(() => [...document.querySelectorAll('.dialog-actions .btn')].map((b) => ({ label: b.innerText, w: Math.round(b.getBoundingClientRect().width) })))));
  await t.shot('p6-dialog-short');
  await page.keyboard.press('Escape');
  await page.waitForTimeout(300);
  // 6) la boîte avec « Maintenir » (Tout effacer)
  await page.evaluate(() => { window.Seuil.confirm({ title: 'Tout effacer ?', text: 'Tes opérations, tes catégories et tes réglages seront supprimés définitivement.', confirmLabel: 'Tout effacer', danger: true, hold: true }); });
  await page.waitForTimeout(500);
  log('hold dialog', JSON.stringify(await page.evaluate(() => [...document.querySelectorAll('.dialog-actions .btn')].map((b) => ({ label: b.innerText.replace(/\n/g, '|'), w: Math.round(b.getBoundingClientRect().width) })))));
  await t.shot('p7-dialog-hold');
  log(t.errors.length ? t.errors : 'no errors');
  await t.close();

  // 7) petit écran (320 px) : la boîte de dialogue ne déborde pas
  const s = await open({ viewport: { width: 320, height: 640 }, dpr: 2 });
  await s.page.waitForTimeout(400);
  await s.page.locator('button[aria-label="Ajouter une opération"]').click();
  await s.page.waitForTimeout(500);
  log('320px dialog', JSON.stringify(await s.page.evaluate(() => { const d = document.querySelector('.dialog').getBoundingClientRect(); return { dialog: [Math.round(d.left), Math.round(d.width)], btns: [...document.querySelectorAll('.dialog-actions .btn')].map((b) => { const r = b.getBoundingClientRect(); return [Math.round(r.left), Math.round(r.right)]; }), scrollW: document.documentElement.scrollWidth }; })));
  await s.shot('p8-dialog-320');
  log(s.errors.length ? s.errors : 'no errors');
  await s.close();
})();
