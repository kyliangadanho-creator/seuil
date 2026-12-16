// Notifications et feuilles : une simple confirmation s'efface à l'ouverture d'une feuille,
// une notification avec « Annuler » reste (et remonte en haut).
const { open } = require('../lib/harness.js');
(async () => {
  const t = await open({});
  const { page } = t;
  const toasts = () => page.evaluate(() => [...document.querySelectorAll('.toast')].map((x) => ({ text: x.innerText.replace(/\n+/g, ' | '), state: x.dataset.state, top: !!x.closest('.toaster.top') })));
  await page.locator('button', { hasText: 'Créer mon espace' }).first().click(); await page.waitForTimeout(700);
  await page.getByRole('button', { name: 'Continuer' }).click(); await page.waitForTimeout(400);
  await page.getByRole('button', { name: 'Continuer' }).click(); await page.waitForTimeout(400);
  await page.locator('.sheet-ft .btn-primary', { hasText: 'Créer mon espace' }).click(); await page.waitForTimeout(900);
  console.log('après création :', JSON.stringify(await toasts()));
  await t.shot('t1-espace-cree');
  await page.click('.tab-add'); await page.waitForTimeout(150);
  console.log('150 ms après « + » :', JSON.stringify(await toasts()));
  await page.waitForTimeout(600);
  console.log('750 ms après « + » :', JSON.stringify(await toasts()));
  await t.shot('t2-feuille-sans-toast');
  for (const k of ['1', '2']) { await page.locator('.keypad button', { hasText: new RegExp('^' + k + '$') }).first().click(); await page.waitForTimeout(50); }
  await page.locator('.chips .chip', { hasText: 'Courses' }).first().click(); await page.waitForTimeout(150);
  await page.locator('.sheet-ft .btn-primary').click(); await page.waitForTimeout(800);
  console.log('après ajout :', JSON.stringify(await toasts()));
  await page.click('.tab-add'); await page.waitForTimeout(700);
  console.log('feuille rouverte aussitôt :', JSON.stringify(await toasts()));
  await t.shot('t3-feuille-avec-annuler');
  await page.keyboard.press('Escape'); await page.waitForTimeout(500);
  console.log(t.errors.length ? t.errors : 'no errors');
  await t.close();
})();
