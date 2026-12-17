// Le site assemblé, dans un navigateur au format téléphone, contre les simulateurs :
// inscription par e-mail, confirmation, espace privé, plusieurs appareils, hors connexion, fin de compte.
//   ./with-emulators.sh node --test tests/site.e2e.js        (SHOTS=<dossier> pour garder des captures)
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const { execFileSync } = require('child_process');
const emu = require('../lib/emu.js');
const serve = require('../lib/serve.js');
const { launch, phone } = require('../lib/browser.js');

const ROOT = path.join(__dirname, '..');
const SITE = path.join(ROOT, '.site-test');
const SHOTS = process.env.SHOTS || null;
const PASS = 'motdepasse-1';
let browser, site;
const opened = [];

async function device(opts) {
  const d = await phone(browser, Object.assign({ scale: SHOTS ? 2 : 1 }, opts));
  opened.push(d);
  return d;
}
const shot = async (page, name) => {
  if (SHOTS) await page.screenshot({ path: path.join(SHOTS, name + '.png') });
};
const state = (page) =>
  page.evaluate(() => {
    const S = window.Seuil;
    const a = S.account.getState();
    const s = S.session ? S.session.getState() : null;
    const d = s && s.data;
    return { phase: a.phase, uid: a.uid, email: a.email, mode: s ? s.mode : null, storage: s ? s.storage : null, canCreate: s ? s.canCreate : null, txs: d ? d.txs.length : null, sync: d ? d.sync.state : null, waiting: d ? d.sync.waiting : null, offline: d ? d.offline : null };
  });
const until = (page, fn, arg, timeout) => page.waitForFunction(fn, arg, { timeout: timeout || 15000 });
// Comme `until`, pour une condition asynchrone (waitForFunction n'attend pas les promesses).
async function eventually(page, fn, arg, timeout) {
  const end = Date.now() + (timeout || 15000);
  for (;;) {
    if (await page.evaluate(fn, arg)) return;
    if (Date.now() > end) throw new Error('condition jamais remplie : ' + fn);
    await page.waitForTimeout(100);
  }
}
const real = (page) => until(page, () => window.Seuil.session && window.Seuil.session.getState().mode === 'real');
const idle = (page) => until(page, () => window.Seuil.session && window.Seuil.session.getState().mode === 'real' && window.Seuil.session.getState().data.sync.state === 'idle' && !window.Seuil.session.getState().data.offline);
const stored = async (uid, sub) => (await emu.db.get(emu.ADMIN, 'users/' + uid + '/seuil/' + sub)).data;
const keys = (page) => page.evaluate(() => Object.keys(localStorage).filter((k) => k.indexOf('seuil:') === 0).sort());

async function openSite(d) {
  await d.page.goto(site.url);
  await d.page.waitForSelector('.auth-box, .tabbar');
}
async function fillAuth(page, mode, email, password) {
  await page.waitForSelector('.auth-box');
  const tab = page.getByRole('tab', { name: mode === 'signup' ? 'Créer un compte' : 'Connexion' });
  if ((await tab.getAttribute('aria-selected')) !== 'true') await tab.click();
  await page.fill('#auth-email', email);
  await page.fill('#auth-password', password);
  await page.click('.auth-form button[type=submit]');
}
const confirmEmail = async (email) => emu.openLink(await emu.clickLink(email, 'VERIFY_EMAIL'));
async function signUp(d, email, password) {
  await openSite(d);
  await fillAuth(d.page, 'signup', email, password || PASS);
  await d.page.waitForSelector('text=Confirme ton adresse');
  await confirmEmail(email);
  await d.page.waitForSelector('.tabbar', { timeout: 15000 }); // la page s'en aperçoit toute seule
}
async function onboard(page) {
  await page.waitForSelector('.sheet >> text=Ta devise');
  await page.getByRole('button', { name: 'Continuer' }).click();
  await page.fill('#ob-income', '2400');
  await page.getByRole('button', { name: 'Continuer' }).click();
  await page.waitForTimeout(350);
  await page.locator('.sheet-ft .btn-primary', { hasText: 'Créer mon espace' }).click();
  await real(page);
}
async function addExpense(page, digits, cat, note) {
  await page.evaluate(() => window.Seuil.go('accueil'));
  await page.waitForTimeout(700); // laisser se fermer la feuille précédente
  await page.click('.tab-add');
  await page.waitForSelector('.keypad');
  await page.waitForTimeout(450);
  for (const k of digits) await page.locator('.keypad button', { hasText: new RegExp('^' + k + '$') }).first().click();
  await page.locator('.chips .chip', { hasText: cat }).first().click();
  await page.fill('input[aria-label="Note"]', note);
  await page.locator('.sheet-ft .btn-primary').click();
  await page.waitForTimeout(500);
}
const noErrors = (d, what) => assert.deepEqual(d.errors, [], 'erreurs dans la page (' + what + ')');

const build = (config, out) => execFileSync(process.execPath, [path.join(ROOT, 'tools', 'build.js'), '--config', config, '--out', out], { stdio: 'ignore' });

test.before(async () => {
  build(path.join(ROOT, 'config', 'test.json'), SITE);
  if (SHOTS) fs.mkdirSync(SHOTS, { recursive: true });
  await emu.reset();
  site = await serve(SITE);
  browser = await launch();
});
test.after(async () => {
  for (const d of opened) await d.context.close().catch(() => {});
  if (browser) await browser.close();
  if (site) await site.close();
});

let aliceUid = null;

test('inscription, confirmation par e-mail, création de l’espace, première dépense, rechargement, déconnexion', async () => {
  const d = await device();
  const { page } = d;
  const locales = [];
  let signUps = 0;
  page.on('request', (r) => {
    if (r.url().includes('accounts:sendOobCode')) locales.push(r.headers()['x-firebase-locale']);
    if (r.url().includes('accounts:signUp')) signUps++;
  });
  await openSite(d);
  await page.waitForTimeout(600);
  await shot(page, '01-connexion');
  assert.equal(await page.title(), 'Seuil');
  assert.equal((await state(page)).phase, 'signedOut');
  // mot de passe trop court : refus expliqué, rien ne part
  await fillAuth(page, 'signup', 'alice@example.com', 'court');
  await page.waitForSelector('.auth-msg.err');
  assert.match(await page.textContent('.auth-msg.err'), /8 caractères/);
  await page.waitForTimeout(450);
  await shot(page, '02-erreur');
  // adresse mal formée
  await fillAuth(page, 'signup', 'pas-une-adresse', PASS);
  await until(page, () => /n’a pas l’air valide/.test((document.querySelector('.auth-msg.err') || {}).textContent || ''));
  assert.equal(signUps, 0); // ces deux refus n'ont rien envoyé au service
  // inscription
  await fillAuth(page, 'signup', '  alice@example.com ', PASS);
  await page.waitForSelector('text=Confirme ton adresse');
  await page.waitForTimeout(500);
  await shot(page, '03-confirmation');
  let st = await state(page);
  assert.equal(st.phase, 'unverified');
  assert.equal(st.email, 'alice@example.com');
  assert.equal(signUps, 1);
  assert.deepEqual(locales, ['fr']); // l'e-mail est demandé en français
  assert.deepEqual(await keys(page), []); // rien n'est gardé sur l'appareil avant la confirmation
  // « J'ai ouvert le lien » trop tôt
  await page.getByRole('button', { name: 'J’ai ouvert le lien' }).click();
  await page.waitForSelector('.auth-msg.info');
  assert.match(await page.textContent('.auth-msg.info'), /Pas encore confirmée/);
  assert.equal(await page.getByRole('button', { name: /Renvoyer l’e-mail dans/ }).isDisabled(), true);
  // le lien reçu par e-mail est ouvert (ailleurs) : la page s'en aperçoit
  await confirmEmail('alice@example.com');
  await page.waitForSelector('.tabbar', { timeout: 15000 });
  st = await state(page);
  assert.equal(st.phase, 'ready');
  aliceUid = st.uid;
  // première connexion : la création de l'espace est proposée tout de suite
  await page.waitForSelector('.sheet >> text=Ta devise');
  await page.waitForTimeout(500);
  await shot(page, '04-bienvenue');
  assert.equal(await stored(aliceUid, 'app'), null);
  await onboard(page);
  await idle(page);
  const app = await stored(aliceUid, 'app');
  assert.equal(app.s.cur, 'EUR');
  assert.equal(app.s.income, 240000);
  assert.ok(Object.keys(app.cats).length >= 5);
  // première dépense
  await addExpense(page, ['2', '3', ',', '9'], 'Courses', 'Monoprix');
  await idle(page);
  st = await state(page);
  assert.equal(st.txs, 1);
  const month = await emu.db.list(emu.ADMIN, 'users/' + aliceUid + '/seuil/app/m');
  assert.equal(month.ids.length, 1);
  const items = Object.values((await stored(aliceUid, 'app/m/' + month.ids[0])).items);
  assert.equal(items.length, 1);
  assert.equal(items[0].a, 2390);
  assert.equal(items[0].n, 'Monoprix');
  await page.waitForTimeout(900);
  await shot(page, '05-accueil');
  // rechargement : toujours connectée, les données reviennent (copie locale, puis serveur)
  await page.reload();
  await page.waitForSelector('.tabbar');
  await real(page);
  await idle(page);
  st = await state(page);
  assert.equal(st.phase, 'ready');
  assert.equal(st.txs, 1);
  assert.deepEqual(await keys(page), ['seuil:cache:' + aliceUid, 'seuil:compte']);
  // réglages : la carte du compte
  await page.evaluate(() => window.Seuil.go('reglages'));
  await page.waitForSelector('text=Connecté · adresse confirmée');
  assert.equal((await page.textContent('.account-name')).trim(), 'alice@example.com');
  await page.waitForTimeout(500);
  await shot(page, '06-reglages-compte');
  // déconnexion : retour à l'écran de connexion, plus rien sur l'appareil
  await page.locator('button.row', { hasText: 'Se déconnecter' }).click();
  await page.locator('.dialog .btn', { hasText: 'Se déconnecter' }).click();
  await page.waitForSelector('.auth-box');
  await until(page, () => window.Seuil.account.getState().phase === 'signedOut');
  assert.deepEqual(await keys(page), []);
  assert.equal(await page.evaluate(() => !!window.Seuil.session), false);
  noErrors(d, 'parcours complet');
});

test('autre appareil : mauvais mot de passe refusé, puis les données sont là ; chaque appareil voit ce que fait l’autre', async () => {
  const a = await device();
  const b = await device();
  await openSite(a);
  await fillAuth(a.page, 'signin', 'alice@example.com', 'mauvais-mot-de-passe');
  await a.page.waitForSelector('.auth-msg.err');
  assert.equal((await a.page.textContent('.auth-msg.err')).trim(), 'Adresse e-mail ou mot de passe incorrect.');
  // compte inconnu : exactement le même message (on ne dit pas si un compte existe)
  await fillAuth(a.page, 'signin', 'inconnu@example.com', PASS);
  await until(a.page, () => !document.querySelector('.auth-form button[type=submit]').disabled);
  assert.equal((await a.page.textContent('.auth-msg.err')).trim(), 'Adresse e-mail ou mot de passe incorrect.');
  a.errors.length = 0; // deux refus du service : attendus
  await fillAuth(a.page, 'signin', 'alice@example.com', PASS);
  await a.page.waitForSelector('.tabbar');
  await real(a.page);
  let st = await state(a.page);
  assert.equal(st.uid, aliceUid);
  assert.equal(st.txs, 1);
  assert.equal(await a.page.locator('.sheet').count(), 0); // l'espace existe : pas de parcours de création
  // second appareil
  await openSite(b);
  await fillAuth(b.page, 'signin', 'alice@example.com', PASS);
  await real(b.page);
  await addExpense(b.page, ['1', '2'], 'Courses', 'Depuis le téléphone');
  await idle(b.page);
  assert.equal((await state(b.page)).txs, 2);
  // le premier appareil revient au premier plan : il relit
  assert.equal((await state(a.page)).txs, 1);
  await a.page.evaluate(() => window.dispatchEvent(new Event('online')));
  await until(a.page, () => window.Seuil.session.getState().data.txs.length === 2);
  noErrors(a, 'appareil A');
  noErrors(b, 'appareil B');
});

test('autre personne : son espace est vide, elle ne voit rien de la première', async () => {
  const d = await device();
  await signUp(d, 'bob@example.com');
  const st = await state(d.page);
  assert.notEqual(st.uid, aliceUid);
  assert.equal(st.canCreate, true);
  await onboard(d.page);
  await idle(d.page);
  assert.equal((await state(d.page)).txs, 0);
  assert.equal((await emu.db.list(emu.ADMIN, 'users/' + st.uid + '/seuil/app/m')).ids.length, 0);
  assert.equal((await emu.db.list(emu.ADMIN, 'users/' + aliceUid + '/seuil/app/m')).ids.length, 1);
  noErrors(d, 'autre personne');
  // et la base refuse qu'elle lise l'espace d'Alice, même en le demandant directement
  const denied = await d.page.evaluate(async (uid) => {
    try {
      await window.Seuil.account.space().db.doc('users/' + uid + '/seuil/app').get();
      return 'lu';
    } catch (e) {
      return e.code;
    }
  }, aliceUid);
  assert.equal(denied, 'permission_denied');
});

test('mot de passe oublié : lien par e-mail, nouveau mot de passe, l’ancien ne marche plus', async () => {
  const d = await device();
  const { page } = d;
  await openSite(d);
  await page.getByRole('button', { name: 'Mot de passe oublié ?' }).click();
  await page.waitForSelector('text=Saisis ton adresse');
  await page.waitForTimeout(400);
  await shot(page, '07-oubli');
  await page.fill('#auth-email', 'bob@example.com');
  await page.click('.auth-form button[type=submit]');
  await page.waitForSelector('text=Regarde ta boîte mail');
  await page.waitForTimeout(400);
  await shot(page, '08-oubli-envoye');
  await emu.openLink(await emu.clickLink('bob@example.com', 'PASSWORD_RESET'), 'nouveau-secret-2');
  // adresse inconnue : même écran, aucun e-mail
  await page.getByRole('button', { name: 'Retour à la connexion' }).click();
  await page.getByRole('button', { name: 'Mot de passe oublié ?' }).click();
  await page.fill('#auth-email', 'personne@example.com');
  await page.click('.auth-form button[type=submit]');
  await page.waitForSelector('text=Regarde ta boîte mail');
  assert.equal((await emu.oobCodes()).filter((c) => c.email === 'personne@example.com').length, 0);
  d.errors.length = 0; // le simulateur répond « adresse inconnue » ; le service réel ne dit rien
  await page.getByRole('button', { name: 'Retour à la connexion' }).click();
  await fillAuth(page, 'signin', 'bob@example.com', PASS);
  await page.waitForSelector('.auth-msg.err');
  d.errors.length = 0;
  await fillAuth(page, 'signin', 'bob@example.com', 'nouveau-secret-2');
  await page.waitForSelector('.tabbar');
  await real(page);
  noErrors(d, 'mot de passe oublié');
});

test('exemple sans compte : rien n’est enregistré, et l’on revient créer son compte', async () => {
  const d = await device();
  const { page } = d;
  await openSite(d);
  await page.getByRole('button', { name: 'Voir un exemple' }).click();
  await page.waitForSelector('.tabbar');
  await until(page, () => window.Seuil.session && window.Seuil.session.getState().mode === 'demo');
  let st = await state(page);
  assert.equal(st.phase, 'demo');
  assert.equal(st.storage, 'none');
  assert.ok(st.txs > 20);
  assert.match(await page.textContent('.banner'), /Ceci est un exemple/);
  await page.waitForTimeout(900);
  await shot(page, '09-exemple');
  // ajouter une dépense : on prévient que rien n'est gardé
  await page.click('.tab-add');
  await page.waitForSelector('.dialog');
  assert.match(await page.textContent('.dialog'), /Crée ton compte pour suivre tes vraies dépenses/);
  await page.locator('.dialog .btn', { hasText: 'Essayer ici' }).click();
  await page.waitForSelector('.keypad');
  await page.keyboard.press('Escape');
  await page.waitForTimeout(700);
  // réglages : pas de compte, deux boutons
  await page.evaluate(() => window.Seuil.go('reglages'));
  await page.waitForSelector('text=Pas encore de compte');
  await page.waitForTimeout(400);
  await shot(page, '10-exemple-reglages');
  await page.locator('.auth-pair .btn', { hasText: 'Créer mon compte' }).click();
  await page.waitForSelector('.auth-box');
  assert.equal(await page.getByRole('tab', { name: 'Créer un compte' }).getAttribute('aria-selected'), 'true');
  assert.deepEqual(await keys(page), []);
  assert.equal((await state(page)).phase, 'signedOut');
  noErrors(d, 'exemple');
});

test('hors connexion : l’app s’ouvre quand même, la dépense attend, puis part au retour du réseau', async () => {
  const d = await device();
  const { page, context } = d;
  await openSite(d);
  await fillAuth(page, 'signin', 'alice@example.com', PASS);
  await real(page);
  await idle(page);
  const before = (await state(page)).txs;
  // le service worker a gardé l'app sur l'appareil
  await page.evaluate(() => navigator.serviceWorker.ready.then(() => true));
  await eventually(page, () => caches.keys().then((k) => k.some((n) => n.indexOf('seuil-') === 0)));
  await page.evaluate(() => window.Seuil.account.space().db.flush());
  await context.setOffline(true);
  await page.reload();
  await page.waitForSelector('.tabbar', { timeout: 20000 });
  await real(page);
  let st = await state(page);
  assert.equal(st.phase, 'ready');
  assert.equal(st.offline, true);
  assert.equal(st.txs, before);
  await page.waitForSelector('.banner >> text=Hors connexion');
  await page.waitForTimeout(600);
  await shot(page, '11-hors-connexion');
  await addExpense(page, ['7'], 'Courses', 'Sans réseau');
  st = await state(page);
  assert.equal(st.txs, before + 1);
  assert.ok(st.waiting >= 1); // la dépense (et ce que l'app en a appris) attend le réseau
  const queued = st.waiting;
  assert.ok((await keys(page)).includes('seuil:outbox:' + aliceUid));
  // encore un rechargement sans réseau : la dépense en attente est toujours là
  await page.reload();
  await page.waitForSelector('.tabbar', { timeout: 20000 });
  await real(page);
  st = await state(page);
  assert.equal(st.txs, before + 1);
  assert.equal(st.waiting, queued);
  // le réseau revient
  d.errors.length = 0; // les requêtes échouées hors connexion sont attendues
  await context.setOffline(false);
  await page.evaluate(() => window.dispatchEvent(new Event('online')));
  await idle(page);
  st = await state(page);
  assert.equal(st.waiting, 0);
  const month = await emu.db.list(emu.ADMIN, 'users/' + aliceUid + '/seuil/app/m');
  const all = Object.values((await stored(aliceUid, 'app/m/' + month.ids[0])).items);
  assert.ok(all.some((t) => t && t.n === 'Sans réseau' && t.a === 700));
  assert.equal((await keys(page)).includes('seuil:outbox:' + aliceUid), false);
  noErrors(d, 'retour du réseau');
});

test('deux onglets : se déconnecter dans l’un referme l’autre', async () => {
  const d = await device();
  await openSite(d);
  await fillAuth(d.page, 'signin', 'alice@example.com', PASS);
  await real(d.page);
  const other = await d.context.newPage();
  await other.goto(site.url);
  await other.waitForSelector('.tabbar');
  await until(other, () => window.Seuil.session && window.Seuil.session.getState().mode === 'real');
  await other.evaluate(() => window.Seuil.account.signOut().catch(() => {}));
  await d.page.waitForSelector('.auth-box', { timeout: 15000 });
  assert.equal((await state(d.page)).phase, 'signedOut');
  assert.deepEqual(await keys(d.page), []);
  await other.waitForSelector('.auth-box');
  noErrors(d, 'deux onglets');
});

test('changer de mot de passe, puis supprimer son compte : données et compte disparaissent', async () => {
  const d = await device();
  const { page } = d;
  await signUp(d, 'carla@example.com');
  await onboard(page);
  await addExpense(page, ['5'], 'Courses', 'À effacer');
  await idle(page);
  const uid = (await state(page)).uid;
  assert.ok(await stored(uid, 'app'));
  await page.evaluate(() => window.Seuil.go('reglages'));
  // changer de mot de passe : l'actuel est exigé
  await page.locator('button.row', { hasText: 'Changer de mot de passe' }).click();
  await page.waitForSelector('#pw-current');
  await page.waitForTimeout(500);
  await page.fill('#pw-current', 'pas-le-bon');
  await page.fill('#pw-next', 'encore-un-secret-3');
  await shot(page, '12-mot-de-passe');
  await page.locator('.sheet-ft .btn-primary').click();
  await page.waitForSelector('.sheet .auth-msg.err');
  assert.match(await page.textContent('.sheet .auth-msg.err'), /incorrect/);
  d.errors.length = 0;
  await page.fill('#pw-current', PASS);
  await page.locator('.sheet-ft .btn-primary').click();
  await page.waitForSelector('.toast >> text=Mot de passe modifié');
  await page.waitForTimeout(800);
  // supprimer le compte : mot de passe + appui maintenu
  await page.locator('button.row', { hasText: 'Supprimer mon compte' }).click();
  await page.waitForSelector('#del-password');
  await page.waitForTimeout(500);
  const hold = page.locator('.sheet-ft .hold');
  assert.equal(await hold.isDisabled(), true); // sans mot de passe, rien ne part
  await page.fill('#del-password', 'encore-un-secret-3');
  await page.waitForTimeout(350);
  await shot(page, '13-suppression');
  const box = await hold.boundingBox();
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  await page.mouse.down();
  await page.waitForTimeout(1900);
  await page.mouse.up();
  await page.waitForSelector('.auth-box', { timeout: 20000 });
  await until(page, () => window.Seuil.account.getState().phase === 'signedOut');
  assert.equal(await stored(uid, 'app'), null);
  assert.equal((await emu.db.list(emu.ADMIN, 'users/' + uid + '/seuil/app/m')).ids.length, 0);
  assert.deepEqual(await keys(page), []);
  // le compte n'existe plus
  d.errors.length = 0;
  await fillAuth(page, 'signin', 'carla@example.com', 'encore-un-secret-3');
  await page.waitForSelector('.auth-msg.err');
  assert.match(await page.textContent('.auth-msg.err'), /incorrect/);
});

test('adresse déjà utilisée ; mauvaise adresse à l’inscription : on repart avec une autre', async () => {
  const d = await device();
  const { page } = d;
  await openSite(d);
  await fillAuth(page, 'signup', 'alice@example.com', PASS);
  await page.waitForSelector('.auth-msg.err');
  assert.match(await page.textContent('.auth-msg.err'), /Un compte existe déjà/);
  d.errors.length = 0;
  await fillAuth(page, 'signup', 'fautedefrape@example.com', PASS);
  await page.waitForSelector('text=Confirme ton adresse');
  await page.getByRole('button', { name: 'Utiliser une autre adresse' }).click();
  await page.waitForSelector('.auth-form');
  assert.equal(await page.getByRole('tab', { name: 'Créer un compte' }).getAttribute('aria-selected'), 'true');
  assert.equal((await state(page)).phase, 'signedOut');
  // l'adresse abandonnée est de nouveau libre
  await fillAuth(page, 'signup', 'fautedefrape@example.com', PASS);
  await page.waitForSelector('text=Confirme ton adresse');
  // rechargée sans avoir confirmé : la page redemande la confirmation, l'espace reste fermé
  await page.reload();
  await page.waitForSelector('text=Confirme ton adresse');
  assert.equal((await state(page)).phase, 'unverified');
  assert.equal(await page.evaluate(() => !!window.Seuil.session), false);
  noErrors(d, 'autre adresse');
});

test('compte supprimé depuis un autre appareil : celui resté ouvert ne recrée rien et revient à la connexion', async () => {
  const a = await device();
  const b = await device();
  await signUp(a, 'dora@example.com');
  await onboard(a.page);
  await addExpense(a.page, ['9'], 'Courses', 'Avant');
  await idle(a.page);
  const uid = (await state(a.page)).uid;
  // l'autre appareil se connecte et supprime le compte
  await openSite(b);
  await fillAuth(b.page, 'signin', 'dora@example.com', PASS);
  await real(b.page);
  await b.page.evaluate(() => window.Seuil.account.deleteAccount('motdepasse-1').catch(() => {}));
  await b.page.waitForSelector('.auth-box', { timeout: 20000 });
  assert.equal(await stored(uid, 'app'), null);
  // le premier appareil, encore ouvert avec un droit d'accès valable, revient au premier plan
  await a.page.evaluate(() => window.dispatchEvent(new Event('online')));
  await a.page.waitForSelector('.auth-box', { timeout: 20000 });
  await a.page.waitForSelector('.auth-msg.info');
  assert.match(await a.page.textContent('.auth-msg.info'), /Ta session a pris fin/);
  assert.equal(await a.page.getByRole('tab', { name: 'Connexion' }).getAttribute('aria-selected'), 'true');
  await a.page.waitForTimeout(500);
  await shot(a.page, '14-session-terminee');
  assert.equal((await state(a.page)).phase, 'signedOut');
  assert.deepEqual(await keys(a.page), []);
  // rien n'a été recréé au nom du compte disparu
  assert.equal(await stored(uid, 'app'), null);
  assert.equal((await emu.db.list(emu.ADMIN, 'users/' + uid + '/seuil/app/m')).ids.length, 0);
});

test('mode sombre et animations réduites ; feuilles « Inviter un proche » et « Installer »', async () => {
  const d = await device({ dark: true, reducedMotion: true });
  const { page, context } = d;
  await context.grantPermissions(['clipboard-read', 'clipboard-write']);
  await openSite(d);
  await page.waitForTimeout(400);
  await shot(page, '20-sombre-connexion');
  await fillAuth(page, 'signup', 'eve@example.com', 'court');
  await page.waitForSelector('.auth-msg.err');
  await page.waitForTimeout(300);
  await shot(page, '21-sombre-erreur');
  await fillAuth(page, 'signup', 'eve@example.com', PASS);
  await page.waitForSelector('text=Confirme ton adresse');
  await page.waitForTimeout(300);
  await shot(page, '22-sombre-confirmation');
  await confirmEmail('eve@example.com');
  await page.waitForSelector('.tabbar', { timeout: 15000 });
  await onboard(page);
  await idle(page);
  await page.evaluate(() => window.Seuil.go('reglages'));
  await page.waitForSelector('text=Connecté · adresse confirmée');
  await page.waitForTimeout(700);
  await shot(page, '23-sombre-reglages');
  // inviter : ce navigateur n'a pas de menu de partage, le lien est proposé à la copie
  await page.locator('button.row', { hasText: 'Inviter un proche' }).click();
  await page.waitForSelector('.sheet input[aria-label="Lien du site"]');
  assert.equal(await page.inputValue('.sheet input[aria-label="Lien du site"]'), site.url);
  await page.waitForTimeout(400);
  await shot(page, '24-sombre-inviter');
  await page.locator('.sheet-ft .btn-primary', { hasText: 'Copier le lien' }).click();
  await page.waitForSelector('.toast >> text=Lien copié');
  assert.equal(await page.evaluate(() => navigator.clipboard.readText()), site.url);
  await page.waitForTimeout(700);
  // installer : sans proposition du navigateur, la marche à suivre selon le téléphone
  await page.locator('button.row', { hasText: 'Installer sur mon téléphone' }).click();
  await page.waitForSelector('.sheet >> text=Installer Seuil');
  await page.waitForTimeout(400);
  await shot(page, '25-sombre-installer');
  await page.getByRole('tab', { name: 'iPhone' }).click();
  await page.waitForSelector('.sheet >> text=Safari');
  await page.waitForTimeout(300);
  await shot(page, '26-sombre-installer-iphone');
  await page.locator('.sheet-ft .btn-primary', { hasText: 'Compris' }).click();
  noErrors(d, 'mode sombre');
});

test('site pas encore relié à un service de comptes : seul l’exemple s’ouvre, rien ne part ailleurs', async () => {
  const out = path.join(ROOT, '.site-test-off');
  build(path.join(ROOT, 'config', 'none.json'), out);
  const off = await serve(out);
  try {
    const d = await device();
    const { page } = d;
    const elsewhere = [];
    page.on('request', (r) => {
      if (!r.url().startsWith(off.url)) elsewhere.push(r.url());
    });
    await page.goto(off.url);
    await page.waitForSelector('.auth-box');
    assert.match(await page.textContent('.auth-box'), /La connexion n’est pas encore activée/);
    assert.equal(await page.locator('#auth-email').count(), 0);
    await page.waitForTimeout(400);
    await shot(page, '30-non-configure');
    await page.getByRole('button', { name: 'Voir un exemple' }).click();
    await page.waitForSelector('.tabbar');
    await until(page, () => window.Seuil.session && window.Seuil.session.getState().mode === 'demo');
    assert.match(await page.textContent('.banner'), /Ceci est un exemple/);
    await page.evaluate(() => window.Seuil.go('reglages'));
    await page.waitForSelector('text=Compte');
    await page.waitForTimeout(600);
    await shot(page, '31-non-configure-reglages');
    assert.equal(await page.locator('.btn', { hasText: 'Créer mon compte' }).count(), 0); // pas de promesse intenable
    await page.waitForTimeout(1500);
    assert.deepEqual(elsewhere, []);
    assert.deepEqual(await keys(page), []);
    noErrors(d, 'site non configuré');
  } finally {
    await off.close();
  }
});

test('nouvelle version du site : une app déjà ouverte une fois la reçoit à l’ouverture suivante, même hors connexion ensuite', async () => {
  const out = path.join(ROOT, '.site-test-maj');
  const confFile = path.join(ROOT, '.site-test-maj.json');
  const conf = JSON.parse(fs.readFileSync(path.join(ROOT, 'config', 'test.json'), 'utf8'));
  const publish = (appId) => {
    conf.firebase.appId = appId;
    fs.writeFileSync(confFile, JSON.stringify(conf));
    build(confFile, out);
  };
  publish('version-1');
  const host = await serve(out);
  try {
    const d = await device();
    const { page, context } = d;
    const version = () => page.evaluate(() => window.SEUIL_CONFIG.firebase.appId);
    await page.goto(host.url);
    await page.waitForSelector('.auth-box');
    assert.equal(await version(), 'version-1');
    await page.evaluate(() => navigator.serviceWorker.ready.then(() => true));
    await eventually(page, () => caches.keys().then((k) => k.length === 1));
    const first = (await page.evaluate(() => caches.keys()))[0];
    publish('version-2'); // l'hébergeur sert maintenant la nouvelle version
    await page.reload();
    await page.waitForSelector('.auth-box');
    assert.equal(await version(), 'version-2');
    // peu après, la copie gardée sur l'appareil est remplacée par la nouvelle
    await eventually(page, (old) => caches.keys().then((k) => k.length === 1 && k[0] !== old), first, 30000);
    noErrors(d, 'mise à jour');
    await context.setOffline(true);
    await page.reload();
    await page.waitForSelector('.auth-box', { timeout: 20000 });
    assert.equal(await version(), 'version-2');
    // hébergeur en panne mais réseau présent : la copie gardée sert aussi
    await context.setOffline(false);
    host.state.down = true;
    await page.reload();
    await page.waitForSelector('.auth-box', { timeout: 20000 });
    assert.equal(await version(), 'version-2');
  } finally {
    await host.close();
    fs.rmSync(confFile, { force: true });
  }
});

test('hébergeur qui laisse le navigateur garder la page dix minutes (comme GitHub Pages) : la nouvelle version arrive dès l’ouverture suivante', async () => {
  const out = path.join(ROOT, '.site-test-cache');
  const confFile = path.join(ROOT, '.site-test-cache.json');
  const conf = JSON.parse(fs.readFileSync(path.join(ROOT, 'config', 'test.json'), 'utf8'));
  const publish = (appId) => {
    conf.firebase.appId = appId;
    fs.writeFileSync(confFile, JSON.stringify(conf));
    build(confFile, out);
  };
  publish('version-1');
  const host = await serve(out, { cache: 'max-age=600' });
  try {
    const d = await device();
    const { page } = d;
    const version = () => page.evaluate(() => window.SEUIL_CONFIG.firebase.appId);
    const open = async () => {
      await page.goto('about:blank');
      await page.goto(host.url); // une ouverture ordinaire, pas un rechargement
      await page.waitForSelector('.auth-box', { timeout: 20000 });
    };
    await open();
    assert.equal(await version(), 'version-1');
    await eventually(page, () => navigator.serviceWorker.getRegistration().then((r) => !!(r && r.active && navigator.serviceWorker.controller)));
    await eventually(page, () => caches.keys().then((k) => k.length === 1));
    const first = (await page.evaluate(() => caches.keys()))[0];
    // en se rangeant sur l'appareil, le site a redemandé la page à l'hébergeur au lieu de reprendre celle du navigateur
    assert.ok(host.state.hits.filter((p) => p === '/seuil/').length >= 2, 'page redemandée à l’installation');
    await open(); // la page passe maintenant par le service worker
    assert.equal(await version(), 'version-1');
    publish('version-2'); // l'hébergeur sert la nouvelle version ; le navigateur, lui, a encore l'ancienne page en réserve
    await open();
    assert.equal(await version(), 'version-2');
    await eventually(page, (old) => caches.keys().then((k) => k.length === 1 && k[0] !== old), first, 30000);
    noErrors(d, 'mise à jour avec une page gardée par le navigateur');
    // ouverture suivante, hébergeur en panne : c'est bien la nouvelle version qui est gardée sur l'appareil
    host.state.down = true;
    await open();
    assert.equal(await version(), 'version-2');
  } finally {
    await host.close();
    fs.rmSync(confFile, { force: true });
  }
});

// Le vrai service de comptes est plus strict que le simulateur. On lui fait jouer ici ce qui a été observé en vrai :
// il refuse un lien de retour vers un domaine qu'il n'a pas dans sa liste, compte quand même cette demande, et
// rejette la suivante si elle arrive dans la minute. `busy` : il demande de patienter dès la première demande.
async function strictMail(page, opts) {
  const seen = { calls: [], lookups: 0 };
  let last = opts.busy ? Date.now() : 0;
  const json = (route, status, body) => route.fulfill({ status, contentType: 'application/json', headers: { 'access-control-allow-origin': '*' }, body: JSON.stringify(body) });
  await page.route('**/v1/projects?key=*', (route) => {
    seen.lookups += 1;
    return json(route, 200, { projectId: '12345', authorizedDomains: opts.domains });
  });
  await page.route('**/accounts:sendOobCode?key=*', (route) => {
    const body = route.request().postDataJSON() || {};
    const host = body.continueUrl ? new URL(body.continueUrl).hostname : null;
    const refuse = (message) => json(route, 400, { error: { code: 400, message, errors: [{ message, domain: 'global', reason: 'invalid' }] } });
    const tooSoon = last && Date.now() - last < 60000;
    const unknown = host && !opts.domains.includes(host);
    last = Date.now();
    seen.calls.push({ type: body.requestType, returnTo: host, refused: tooSoon ? 'trop tôt' : unknown ? 'domaine' : null });
    if (tooSoon) return refuse('TOO_MANY_ATTEMPTS_TRY_LATER');
    if (unknown) return refuse('UNAUTHORIZED_DOMAIN : Domain not allowlisted by project');
    return route.continue();
  });
  return seen;
}
const mails = async (email, type) => (await emu.oobCodes()).filter((c) => c.email === email && c.requestType === type).length;

test('service réel, domaine du site pas encore autorisé : l’e-mail de confirmation part en une seule demande ; « mot de passe oublié » aussi', async () => {
  const d = await device();
  const { page } = d;
  const seen = await strictMail(page, { domains: ['localhost'] });
  await openSite(d);
  await fillAuth(page, 'signup', 'dora@example.com', PASS);
  await page.waitForSelector('text=Confirme ton adresse');
  assert.equal(await page.locator('.auth-msg.err').count(), 0, 'aucune erreur à l’écran');
  assert.deepEqual(seen.calls, [{ type: 'VERIFY_EMAIL', returnTo: null, refused: null }]);
  assert.equal(await mails('dora@example.com', 'VERIFY_EMAIL'), 1);
  assert.match(await page.textContent('.auth-text'), /Un lien vient de partir/);
  assert.equal(await page.getByRole('button', { name: /Renvoyer l’e-mail dans/ }).isDisabled(), true);
  noErrors(d, 'inscription, service strict');
  // « mot de passe oublié » pour ce compte, depuis un autre appareil
  const e = await device();
  const seen2 = await strictMail(e.page, { domains: ['localhost'] });
  await openSite(e);
  await e.page.getByRole('button', { name: 'Mot de passe oublié ?' }).click();
  await e.page.waitForSelector('text=Saisis ton adresse');
  await e.page.fill('#auth-email', 'dora@example.com');
  await e.page.click('.auth-form button[type=submit]');
  await e.page.waitForSelector('text=Regarde ta boîte mail');
  assert.deepEqual(seen2.calls, [{ type: 'PASSWORD_RESET', returnTo: null, refused: null }]);
  assert.equal(await mails('dora@example.com', 'PASSWORD_RESET'), 1);
  noErrors(e, 'mot de passe oublié, service strict');
});

test('domaine du site autorisé chez le service : l’e-mail propose le retour vers le site', async () => {
  const d = await device();
  const { page } = d;
  const seen = await strictMail(page, { domains: ['localhost', '127.0.0.1'] });
  await openSite(d);
  await fillAuth(page, 'signup', 'emile@example.com', PASS);
  await page.waitForSelector('text=Confirme ton adresse');
  assert.equal(await page.locator('.auth-msg.err').count(), 0, 'aucune erreur à l’écran');
  assert.deepEqual(seen.calls, [{ type: 'VERIFY_EMAIL', returnTo: '127.0.0.1', refused: null }]);
  assert.equal(seen.lookups, 1);
  assert.equal(await mails('emile@example.com', 'VERIFY_EMAIL'), 1);
  noErrors(d, 'inscription, domaine autorisé');
});

test('le service demande de patienter dès l’inscription : l’écran le dit, n’annonce pas d’e-mail parti et impose le délai avant un renvoi', async () => {
  const d = await device();
  const { page } = d;
  const seen = await strictMail(page, { domains: ['localhost'], busy: true });
  await openSite(d);
  await fillAuth(page, 'signup', 'fanny@example.com', PASS);
  await page.waitForSelector('text=Confirme ton adresse');
  await page.waitForSelector('.auth-msg.err');
  assert.match(await page.textContent('.auth-msg.err'), /n’a pas pu partir.*patienter/);
  assert.doesNotMatch(await page.textContent('.auth-text'), /vient de partir/);
  assert.equal(await page.getByRole('button', { name: /Renvoyer l’e-mail dans/ }).isDisabled(), true);
  assert.equal(seen.calls.length, 1, 'une seule demande : un nouvel essai immédiat serait refusé lui aussi');
  assert.equal(await mails('fanny@example.com', 'VERIFY_EMAIL'), 0);
  await page.waitForTimeout(450);
  await shot(page, '24-envoi-a-patienter');
});
