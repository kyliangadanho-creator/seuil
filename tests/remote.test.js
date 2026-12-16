// Le pont vers la base hébergée (web/remote.js), essayé avec le vrai SDK contre les simulateurs :
// même contrat que la base de Claude, copie locale, relectures, et le magasin de l'app par-dessus.
const test = require('node:test');
const assert = require('node:assert/strict');
const emu = require('../lib/emu.js');
const { loadSeuil, client, memStorage, sleep } = require('../lib/sdk.js');

const TODAY = '2026-12-15';
const S = loadSeuil(TODAY);
S.setCurrency('EUR');
const config = () => S.starterConfig({ cur: 'EUR', budget: 180000, income: 215000, cats: S.STARTER_CATS.map((c) => Object.assign({}, c, { lim: 10000 })) });
const until = async (fn, ms) => {
  const t0 = Date.now();
  while (Date.now() - t0 < (ms || 4000)) {
    if (fn()) return true;
    await sleep(15);
  }
  return false;
};
const ready = async (store) => {
  await until(() => store.getState().phase !== 'loading');
  return store.getState();
};
// Lecture brute, hors règles, pour vérifier ce qui est réellement enregistré.
const raw = async (c, sub) => (await emu.db.get(emu.ADMIN, c.root + '/' + sub)).data;
const open = (c, extra) => {
  const storage = (extra && extra.storage) || memStorage();
  const db = S.makeRemoteDb(Object.assign({ fs: c.fs, db: c.fdb, storage, cacheKey: 'seuil:cache:' + c.uid }, extra && extra.remote));
  const store = S.createStore(Object.assign({ db, root: c.root, kind: 'cloud', outboxKey: 'seuil:outbox:' + c.uid, storage, timeoutMs: 3000, cacheReadyMs: 150, monthMaxItems: 1500 }, extra && extra.store));
  return { storage, db, store };
};

let alice, bob;
const clients = [];
const device = async (...args) => {
  const c = await client(...args);
  clients.push(c);
  return c;
};
test.before(async () => {
  await emu.reset();
  alice = await device('alice@example.com', 'motdepasse-a');
  bob = await device('bob@example.com', 'motdepasse-b');
});
test.after(async () => {
  for (const c of clients) await c.close();
});

test('contrat : lire, créer, fusionner en profondeur, supprimer', async () => {
  const db = S.makeRemoteDb({ fs: alice.fs, db: alice.fdb });
  const app = db.doc(alice.root + '/app');
  assert.equal(app.id, 'app');
  const none = await app.get();
  assert.equal(none.exists, false);
  assert.equal(none.metadata.fromCache, false);
  // modifier un document absent : même refus que la base de Claude
  await assert.rejects(app.update({ s: { budget: 1 } }), { code: 'invalid_argument' });
  await assert.rejects(app.update({}), { code: 'invalid_argument' });
  await app.set({ v: 1, s: { cur: 'EUR', budget: 100 }, cats: {}, rec: {}, goals: {}, rules: {} });
  const label = 'café l’été. 50 %/2 `x` \\ ~*[]';
  await app.update({ s: { budget: 250 }, cats: { c_a: { n: 'A', lim: 0, arch: false } }, rules: { [label]: 'c_a' }, rec: {} });
  let got = (await app.get()).data();
  assert.deepEqual(got, { v: 1, s: { cur: 'EUR', budget: 250 }, cats: { c_a: { n: 'A', lim: 0, arch: false } }, rec: {}, goals: {}, rules: { [label]: 'c_a' } });
  assert.deepEqual(await raw(alice, 'app'), got);
  // une entrée supprimée devient null ; la recréer repart d'une fiche neuve
  await app.update({ cats: { c_a: null }, rules: { [label]: null } });
  got = (await app.get()).data();
  assert.equal(got.cats.c_a, null);
  assert.equal(got.rules[label], null);
  await app.update({ cats: { c_a: { n: 'B' } } });
  assert.deepEqual((await app.get()).data().cats.c_a, { n: 'B' });
  // un correctif vide ne change rien, mais le document doit exister
  await app.update({});
  assert.deepEqual((await app.get()).data().s, { cur: 'EUR', budget: 250 });
  await assert.rejects(app.update({ cats: { '': { n: 'x' } } }), { code: 'invalid_argument' });
  await assert.rejects(app.update({ cats: { __x__: { n: 'x' } } }), { code: 'invalid_argument' });
  // collection des mois
  const months = db.collection(alice.root + '/app/m');
  assert.equal((await months.get()).empty, true);
  await months.doc('2026-12').set({ v: 1, items: { t1: { a: 100, d: '2026-12-01' } } });
  await months.doc('2026-11').set({ v: 1, items: {} });
  const list = await months.get();
  assert.deepEqual(list.docs.map((d) => d.id), ['2026-11', '2026-12']);
  assert.equal(list.docs[1].data().items.t1.a, 100);
  await months.doc('2026-11').delete();
  await months.doc('2026-12').delete();
  await app.delete();
  assert.equal((await app.get()).exists, false);
  assert.equal((await months.get()).size, 0);
  db.close();
});

test('refus : l’espace d’un autre, un mois mal nommé, un champ inconnu', async () => {
  const db = S.makeRemoteDb({ fs: bob.fs, db: bob.fdb });
  await assert.rejects(db.doc(alice.root + '/app').get(), { code: 'permission_denied' });
  await assert.rejects(db.doc(alice.root + '/app').set({ v: 1 }), { code: 'permission_denied' });
  await assert.rejects(db.collection(alice.root + '/app/m').get(), { code: 'permission_denied' });
  await assert.rejects(db.doc(bob.root + '/app/m/decembre').set({ v: 1, items: {} }), { code: 'permission_denied' });
  await assert.rejects(db.doc(bob.root + '/app').set({ v: 1, autre: 1 }), { code: 'permission_denied' });
  // une écoute refusée le dit, sans rien livrer
  const errors = [];
  const snaps = [];
  const off = db.doc(alice.root + '/app').onSnapshot((s) => snaps.push(s), (e) => errors.push(e.code));
  await until(() => errors.length > 0);
  assert.deepEqual(errors, ['permission_denied']);
  assert.equal(snaps.length, 0);
  off();
  db.close();
});

test('le magasin de l’app par-dessus : création, opérations, suppression, import, sauvegarde', async () => {
  const { db, store, storage } = open(alice, { remote: { chunkSize: 40 } });
  let st = await ready(store);
  assert.equal(st.phase, 'ready');
  assert.equal(st.exists, false);
  assert.equal(st.offline, false);
  assert.equal(store.create(config()), true);
  const id = store.saveTx({ a: 1250, t: 'x', c: 'c_courses', d: TODAY, n: '  Lidl  ' });
  await store.settle();
  assert.equal((await raw(alice, 'app')).s.budget, 180000);
  assert.deepEqual(Object.keys(await raw(alice, 'app')).sort(), ['cats', 'goals', 'rec', 'rules', 's', 'v']);
  assert.equal((await raw(alice, 'app/m/2026-12')).items[id].n, 'Lidl');
  // modifier, puis effacer un drapeau
  let tx = store.getState().txs[0];
  store.saveTx(Object.assign({}, tx, { a: 2000, ov: 1 }), tx);
  await store.settle();
  assert.equal((await raw(alice, 'app/m/2026-12')).items[id].ov, 1);
  tx = store.getState().txs[0];
  store.saveTx(Object.assign({}, tx, { ov: 0 }), tx);
  await store.settle();
  assert.equal((await raw(alice, 'app/m/2026-12')).items[id].ov, 0);
  // changer de mois : la fiche part dans l'autre document
  tx = store.getState().txs[0];
  store.saveTx(Object.assign({}, tx, { d: '2026-11-28' }), tx);
  await store.settle();
  assert.equal((await raw(alice, 'app/m/2026-12')).items[id], null);
  assert.equal((await raw(alice, 'app/m/2026-11')).items[id].a, 2000);
  // supprimer puis annuler
  tx = store.getState().txs[0];
  store.deleteTx(tx);
  await store.settle();
  assert.equal((await raw(alice, 'app/m/2026-11')).items[id], null);
  store.saveTx(tx, null);
  await store.settle();
  assert.equal((await raw(alice, 'app/m/2026-11')).items[id].a, 2000);
  assert.equal(store.getState().txs.length, 1);
  // catégorie, règle de classement au libellé tordu, réglages
  store.saveCat('c_perso', { n: 'Perso', e: '🎯', t: 'x', g: 'want', lim: 5000, per: 'w', o: 99 });
  store.saveRule('sncf. paris/lyon `tgv`', 'c_perso');
  store.saveSettings({ budget: 200000, alertPct: 70 });
  await store.settle();
  const app = await raw(alice, 'app');
  assert.equal(app.cats.c_perso.per, 'w');
  assert.equal(app.rules['sncf. paris/lyon `tgv`'], 'c_perso');
  assert.equal(app.s.alertPct, 70);
  assert.equal(app.s.cur, 'EUR'); // le reste des réglages n'a pas bougé
  // import groupé : 130 opérations sur un mois, envoyées en plusieurs paquets
  const many = [];
  for (let i = 0; i < 130; i++) many.push({ a: 100 + i, t: 'x', c: 'c_courses', d: '2026-10-' + String(1 + (i % 28)).padStart(2, '0'), n: 'Import ' + i, src: 'csv' });
  store.importTxs(many);
  await store.settle(15000);
  assert.equal(Object.keys((await raw(alice, 'app/m/2026-10')).items).length, 130);
  assert.equal(store.getState().txs.length, 131);
  assert.equal(store.getState().sync.state, 'idle');
  // la copie gardée sur l'appareil suit ce qui est enregistré
  db.flush();
  const cache = JSON.parse(storage.getItem('seuil:cache:' + alice.uid));
  assert.equal(Object.keys(cache.docs[alice.root + '/app/m/2026-10'].items).length, 130);
  assert.equal(cache.docs[alice.root + '/app'].s.budget, 200000);
  // sauvegarde, tout effacer, restaurer
  const dump = JSON.parse(JSON.stringify(store.dump()));
  await store.wipe();
  await sleep(30);
  assert.equal(store.getState().exists, false);
  assert.equal(await raw(alice, 'app'), null);
  assert.equal((await emu.db.list(emu.ADMIN, alice.root + '/app/m')).ids.length, 0);
  await store.restore(dump);
  await until(() => store.getState().exists && store.getState().txs.length === 131);
  st = store.getState();
  assert.equal(st.exists, true);
  assert.equal(st.txs.length, 131);
  assert.equal(st.cats.c_perso.per, 'w');
  assert.equal(st.settings.budget, 200000);
  store.destroy();
  db.close();
});

test('deux appareils : le second retrouve tout, puis voit les changements à la relecture', async () => {
  const one = open(alice);
  await ready(one.store);
  const phone = await device('alice@example.com', 'motdepasse-a', { create: false });
  assert.equal(phone.uid, alice.uid);
  const two = open(phone);
  let st = await ready(two.store);
  assert.equal(st.exists, true);
  assert.equal(st.txs.length, 131);
  const id = one.store.saveTx({ a: 4242, t: 'x', c: 'c_courses', d: TODAY, n: 'Depuis l’ordinateur' });
  await one.store.settle();
  assert.equal(two.store.getState().txs.some((t) => t.id === id), false);
  two.db.refresh(); // ce que fait le retour au premier plan
  assert.equal(await until(() => two.store.getState().txs.some((t) => t.id === id)), true);
  // et dans l'autre sens : une suppression
  two.store.deleteTx(two.store.getState().txs.find((t) => t.id === id));
  await two.store.settle();
  one.db.refresh();
  assert.equal(await until(() => !one.store.getState().txs.some((t) => t.id === id)), true);
  one.store.destroy();
  two.store.destroy();
  one.db.close();
  two.db.close();
});

test('chacun son espace : un autre compte ne voit rien', async () => {
  const b = open(bob);
  const st = await ready(b.store);
  assert.equal(st.phase, 'ready');
  assert.equal(st.exists, false);
  assert.equal(st.txs.length, 0);
  b.store.destroy();
  b.db.close();
});

test('adresse non vérifiée : l’espace reste fermé, l’app le dit', async () => {
  const c = await device('pasverifie@example.com', 'motdepasse-c', { verified: false });
  const { db, store } = open(c);
  const st = await ready(store);
  assert.equal(st.phase, 'error');
  assert.equal(st.errorCode, 'permission_denied');
  store.destroy();
  db.close();
});

// Un réseau que l'on peut couper : les fonctions du SDK échouent comme lors d'une panne.
function flaky(c) {
  const state = { down: false, delay: 0, calls: 0 };
  const netErr = () => Object.assign(new Error('Request failed with error: undefined'), { code: 'unknown' });
  const wrap = (fn) => async (...args) => {
    state.calls++;
    if (state.delay) await sleep(state.delay);
    if (state.down) throw netErr();
    return fn(...args);
  };
  const fs = Object.assign({}, c.fs);
  for (const name of ['getDoc', 'getDocs', 'setDoc', 'updateDoc', 'deleteDoc']) fs[name] = wrap(c.fs[name]);
  // (Object.assign ne recopie pas les classes non énumérables : on les repose à la main.)
  fs.doc = c.fs.doc;
  fs.collection = c.fs.collection;
  fs.FieldPath = c.fs.FieldPath;
  return { state, client: Object.assign({}, c, { fs }) };
}

test('hors connexion : la copie de l’appareil s’affiche, les modifications attendent puis partent', async () => {
  const storage = memStorage();
  const first = open(alice, { storage });
  await ready(first.store);
  const before = first.store.getState().txs.length;
  first.db.flush();
  first.store.destroy();
  first.db.close();
  assert.ok(storage.getItem('seuil:cache:' + alice.uid));

  const net = flaky(alice);
  net.state.down = true;
  const { db, store } = open(net.client, { storage });
  let st = await ready(store);
  assert.equal(st.phase, 'ready'); // la copie locale, sans attendre le délai de chargement
  assert.equal(st.offline, true);
  assert.equal(st.txs.length, before);
  const id = store.saveTx({ a: 777, t: 'x', c: 'c_courses', d: TODAY, n: 'Sans réseau' });
  await sleep(120);
  st = store.getState();
  assert.equal(st.txs.some((t) => t.id === id), true); // visible tout de suite
  assert.equal(st.sync.waiting, 1);
  assert.equal((await raw(alice, 'app/m/2026-12')).items[id], undefined);
  assert.ok(JSON.parse(storage.getItem('seuil:outbox:' + alice.uid)).docs['m/2026-12']);
  // le réseau revient
  net.state.down = false;
  store.retry();
  await store.settle(8000);
  assert.equal((await raw(alice, 'app/m/2026-12')).items[id].a, 777);
  st = store.getState();
  assert.equal(st.offline, false);
  assert.equal(st.sync.state, 'idle');
  assert.equal(storage.getItem('seuil:outbox:' + alice.uid), null);
  store.destroy();
  db.close();
});

test('hors connexion sans copie locale : écran d’erreur, puis reprise quand le réseau revient', async () => {
  const net = flaky(alice);
  net.state.down = true;
  const { db, store } = open(net.client);
  let st = await ready(store);
  assert.equal(st.phase, 'error');
  assert.equal(st.errorCode, 'unavailable');
  net.state.down = false;
  store.retry();
  st = await ready(store);
  assert.equal(st.phase, 'ready');
  assert.equal(st.exists, true);
  store.destroy();
  db.close();
});

test('réseau lent : la copie locale s’affiche en attendant, puis le serveur confirme', async () => {
  const storage = memStorage();
  const first = open(alice, { storage });
  await ready(first.store);
  first.db.flush();
  first.store.destroy();
  first.db.close();
  const net = flaky(alice);
  net.state.delay = 600;
  const { db, store } = open(net.client, { storage });
  await sleep(300);
  let st = store.getState();
  assert.equal(st.phase, 'ready');
  assert.equal(st.offline, true);
  assert.equal(await until(() => !store.getState().offline, 4000), true);
  st = store.getState();
  assert.equal(st.phase, 'ready');
  assert.equal(st.listenError, null);
  store.destroy();
  db.close();
});

test('une relecture qui croise une écriture ne ramène jamais un état dépassé', async () => {
  const net = flaky(alice);
  const { db, store } = open(net.client);
  await ready(store);
  net.state.delay = 250; // lectures et écritures lentes : elles se chevauchent
  db.refresh();
  await sleep(40);
  const id = store.saveTx({ a: 999, t: 'x', c: 'c_courses', d: TODAY, n: 'Pendant la relecture' });
  let lost = false;
  const off = store.subscribe(() => {
    if (!store.getState().txs.some((t) => t.id === id)) lost = true;
  });
  await store.settle(8000);
  await sleep(900); // laisser arriver les relectures en cours
  off();
  assert.equal(lost, false);
  assert.equal(store.getState().txs.some((t) => t.id === id), true);
  assert.equal((await raw(alice, 'app/m/2026-12')).items[id].a, 999);
  store.destroy();
  db.close();
});

test('mois plein : au-delà du nombre maximal d’opérations, refus net', async () => {
  const { db, store } = open(bob, { store: { monthMaxItems: 5 } });
  await ready(store);
  store.create(config());
  for (let i = 0; i < 5; i++) store.saveTx({ a: 100 + i, t: 'x', c: 'c_courses', d: TODAY, n: 'n' + i });
  assert.throws(() => store.saveTx({ a: 1, t: 'x', c: 'c_courses', d: TODAY, n: 'de trop' }), { code: 'month_full' });
  // corriger ou supprimer une opération existante reste possible
  const tx = store.getState().txs[0];
  store.saveTx(Object.assign({}, tx, { a: 5555 }), tx);
  store.deleteTx(store.getState().txs[1]);
  await store.settle();
  assert.equal(store.getState().txs.length, 4);
  // un autre mois reste ouvert
  store.saveTx({ a: 1, t: 'x', c: 'c_courses', d: '2026-11-02', n: 'autre mois' });
  await store.settle();
  await assert.rejects(store.restore({ format: 'seuil', v: 1, app: config(), months: { '2026-09': { v: 1, items: { a: { a: 1, d: '2026-09-01' }, b: { a: 1, d: '2026-09-01' }, c: { a: 1, d: '2026-09-01' }, d: { a: 1, d: '2026-09-01' }, e: { a: 1, d: '2026-09-01' }, f: { a: 1, d: '2026-09-01' } } } } }), { code: 'bad_backup' });
  assert.equal(store.getState().txs.length, 5); // rien n'a été touché
  store.destroy();
  db.close();
});

test('sauvegarde venue d’ailleurs : remise en forme avant d’écrire', async () => {
  const { db, store } = open(bob);
  await ready(store);
  const dump = {
    format: 'seuil',
    v: 1,
    app: Object.assign(config(), { intrus: { x: 1 }, cats: { c_ok: { n: 'Ok', lim: 100, niche: { a: [[1]] } }, '': { n: 'vide' }, __bad__: { n: 'réservé' }, c_liste: [1, 2] }, rules: { carrefour: 'c_ok', faux: 12 } }),
    months: { '2026-08': { v: 1, items: { t_ok: { a: 500, t: 'x', c: 'c_ok', d: '2026-08-03', n: 'ok', tableau: [[1]] }, t_gone: null, t_liste: [1], '': { a: 1 } } } },
  };
  await store.restore(dump);
  const app = await raw(bob, 'app');
  assert.deepEqual(Object.keys(app).sort(), ['cats', 'goals', 'rec', 'rules', 's', 'v']);
  assert.deepEqual(app.cats, { c_ok: { n: 'Ok', lim: 100 } });
  assert.deepEqual(app.rules, { carrefour: 'c_ok' });
  assert.deepEqual((await raw(bob, 'app/m/2026-08')).items, { t_ok: { a: 500, t: 'x', c: 'c_ok', d: '2026-08-03', n: 'ok' }, t_gone: null });
  assert.equal((await emu.db.list(emu.ADMIN, bob.root + '/app/m')).ids.join(), '2026-08');
  await until(() => store.getState().txs.length === 1);
  assert.equal(store.getState().txs.length, 1);
  await assert.rejects(store.restore({ format: 'seuil', v: 1, app: config(), months: { '2026-13': { v: 1, items: {} } } }), { code: 'bad_backup' });
  store.destroy();
  db.close();
});
