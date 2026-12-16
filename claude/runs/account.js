// Carte « Compte », partage et visite : l'app reçoit un faux Claude (propriétaire, invité, accès refusé).
const { open } = require('../lib/harness.js');
const AVATAR = 'data:image/svg+xml,' + encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 40 40"><rect width="40" height="40" fill="#c96442"/><text x="20" y="26" font-size="16" text-anchor="middle" fill="#fff" font-family="sans-serif">KG</text></svg>');
const fake = (who) => `
  window.__who = ${JSON.stringify(who)};
  window.claude = { use: async (name) => {
    const who = window.__who;
    if (name === 'user') return {
      id: async () => who.id === undefined ? 'u_test' : who.id,
      can: async () => who.can === undefined ? null : who.can,
      me: async () => ({ id: who.id || 'u_test', name: who.name || '', avatarUrl: who.avatar || '', color: '#c96442', email: null, isOwner: !!who.owner, canEdit: !!who.owner }),
      profiles: async (ids) => Object.fromEntries([].concat(ids).map((id) => [id, { id, name: who.name || '', guest: !!who.guest }])),
    };
    if (name === 'db') return window.Seuil.makeLocalDb({ before: (op) => {
      if (who.refuse && op !== 'get' && op !== 'listen') { const e = new Error('refused'); e.code = who.refuse; throw e; }
    } });
    return null;
  } };
`;
const state = (page) => page.evaluate(() => { const s = window.Seuil.session.getState(); return { mode: s.mode, canCreate: s.canCreate, readOnly: s.readOnly, owner: s.owner, guest: s.guest, storage: s.storage }; });
const banners = (page) => page.evaluate(() => [...document.querySelectorAll('.banner')].map((e) => e.innerText.replace(/\s+/g, ' ').trim()));
const toasts = (page) => page.evaluate(() => [...document.querySelectorAll('.toast')].map((e) => e.innerText.replace(/\s+/g, ' ').trim()));
const sheetTitle = (page) => page.evaluate(() => [...document.querySelectorAll('.sheet h2, .sheet .sheet-title')].map((e) => e.innerText.trim()));

(async () => {
  const dark = process.argv.includes('--dark');
  const tag = dark ? 'd' : 'l';
  const log = [];
  const step = async (name, fn) => { try { const r = await fn(); log.push('ok  ' + name + (r !== undefined ? ' → ' + JSON.stringify(r) : '')); } catch (e) { log.push('ERR ' + name + ' : ' + String(e.message).split('\n')[0]); } };

  // 1. Propriétaire
  let t = await open({ dark, init: fake({ owner: true, can: true, name: 'Camille D.', avatar: AVATAR }) });
  let page = t.page;
  await step('propriétaire : état', async () => state(page));
  await step('propriétaire : bandeaux accueil', async () => banners(page));
  await step('propriétaire : réglages', async () => { await page.evaluate(() => window.Seuil.go('reglages')); await page.waitForTimeout(500); await t.shot('90-compte-proprio-' + tag); return page.evaluate(() => { const c = document.querySelector('.account'); return c ? c.innerText.replace(/\s+/g, ' ').trim() : null; }); });
  await step('propriétaire : feuille Partager', async () => { await page.getByRole('button', { name: /Partager Seuil/ }).click(); await page.waitForTimeout(700); await t.shot('91-partager-' + tag); return sheetTitle(page); });
  await step('propriétaire : fermer', async () => { await page.getByRole('button', { name: 'Compris' }).click(); await page.waitForTimeout(500); return page.evaluate(() => document.querySelectorAll('.sheet').length); });
  await step('propriétaire : créer un espace', async () => {
    await page.evaluate(() => window.Seuil.go('accueil')); await page.waitForTimeout(300);
    await page.locator('.banner .btn', { hasText: 'Créer mon espace' }).first().click(); await page.waitForTimeout(700);
    await page.getByRole('button', { name: 'Continuer' }).click(); await page.waitForTimeout(400);
    await page.getByRole('button', { name: 'Continuer' }).click(); await page.waitForTimeout(400);
    await page.locator('.sheet-ft .btn-primary', { hasText: 'Créer mon espace' }).click(); await page.waitForTimeout(1000);
    return { state: await state(page), toasts: await toasts(page) };
  });
  await step('propriétaire : réglages avec espace', async () => { await page.evaluate(() => window.Seuil.go('reglages')); await page.waitForTimeout(500); await t.full('92-reglages-proprio-' + tag); });
  log.push(JSON.stringify(t.errors)); await t.close();

  // 2. Personne invitée (consultation seule annoncée par Claude)
  t = await open({ dark, init: fake({ can: false, guest: true, name: 'Sam', avatar: '' }) });
  page = t.page;
  await step('invité : état', async () => state(page));
  await step('invité : bandeaux accueil', async () => { await t.shot('93-visite-accueil-' + tag); return banners(page); });
  await step('invité : « Avoir le mien »', async () => { await page.locator('.banner .btn', { hasText: 'Avoir le mien' }).first().click(); await page.waitForTimeout(700); await t.shot('94-avoir-le-mien-' + tag); return sheetTitle(page); });
  await step('invité : fermer', async () => { await page.getByRole('button', { name: 'Compris' }).click(); await page.waitForTimeout(500); });
  await step('invité : bouton +', async () => { await page.click('.tab-add'); await page.waitForTimeout(500); await t.shot('95-visite-plus-' + tag); return page.evaluate(() => { const d = document.querySelector('.dialog'); return d ? d.innerText.replace(/\s+/g, ' ').trim() : null; }); });
  await step('invité : essayer ici', async () => { await page.getByRole('button', { name: 'Essayer ici' }).click(); await page.waitForTimeout(700); return sheetTitle(page); });
  await step('invité : réglages', async () => { await page.evaluate(() => window.Seuil.closeAllSheets()); await page.waitForTimeout(500); await page.evaluate(() => window.Seuil.go('reglages')); await page.waitForTimeout(500); await t.full('96-reglages-visite-' + tag); return page.evaluate(() => { const c = document.querySelector('.account'); return c ? c.innerText.replace(/\s+/g, ' ').trim() : null; }); });
  await step('invité : importer', async () => { await page.evaluate(() => window.Seuil.go('operations')); await page.waitForTimeout(400); await page.getByRole('button', { name: 'Importer un relevé' }).click(); await page.waitForTimeout(500); return page.evaluate(() => { const d = document.querySelector('.dialog'); return d ? d.innerText.replace(/\s+/g, ' ').trim() : null; }); });
  log.push(JSON.stringify(t.errors)); await t.close();

  // 3. Claude ne dit rien, et le serveur refuse l'écriture
  t = await open({ dark, init: fake({ refuse: 'invalid_argument', name: 'Alex' }) });
  page = t.page;
  await step('refus : état de départ', async () => state(page));
  await step('refus : parcours de création', async () => {
    await page.locator('.banner .btn', { hasText: 'Créer mon espace' }).first().click(); await page.waitForTimeout(700);
    await page.getByRole('button', { name: 'Continuer' }).click(); await page.waitForTimeout(400);
    await page.getByRole('button', { name: 'Continuer' }).click(); await page.waitForTimeout(400);
    await page.locator('.sheet-ft .btn-primary', { hasText: 'Créer mon espace' }).click(); await page.waitForTimeout(1200);
    await t.shot('97-refus-' + tag);
    return { state: await state(page), toasts: await toasts(page), sheet: await sheetTitle(page), banners: await banners(page) };
  });
  await step('refus : après rechargement', async () => { await page.reload(); await page.waitForSelector('.tabbar'); await page.waitForTimeout(700); return state(page); });
  log.push(JSON.stringify(t.errors)); await t.close();

  // 4. Claude ne reconnaît pas la personne (pas d'identifiant)
  t = await open({ dark, init: fake({ id: null, name: '' }) });
  page = t.page;
  await step('sans identifiant : état', async () => state(page));
  await step('sans identifiant : bandeaux', async () => { await t.shot('98-sans-id-' + tag); return banners(page); });
  await step('sans identifiant : réglages', async () => { await page.evaluate(() => window.Seuil.go('reglages')); await page.waitForTimeout(500); await t.shot('99-reglages-sans-id-' + tag); return page.evaluate(() => { const c = document.querySelector('.account'); return c ? c.innerText.replace(/\s+/g, ' ').trim() : null; }); });
  log.push(JSON.stringify(t.errors)); await t.close();
  console.log(log.join('\n'));
})().catch((e) => { console.error(e); process.exit(1); });
