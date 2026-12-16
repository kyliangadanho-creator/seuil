const test = require('node:test');
const assert = require('node:assert/strict');
const load = require('./load');
const TODAY = '2026-12-15';
const S = load(TODAY, ['core.js', 'compute.js', 'csv.js', 'demo.js', 'store.js']);
S.setCurrency('EUR');

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const memStorage = () => {
  const m = new Map();
  return { getItem: (k) => (m.has(k) ? m.get(k) : null), setItem: (k, v) => m.set(k, String(v)), removeItem: (k) => m.delete(k), _m: m };
};
const ROOT = 'data/users/u1';
const config = () => S.starterConfig({ cur: 'EUR', budget: 180000, income: 215000, cats: S.STARTER_CATS.map((c) => Object.assign({}, c, { lim: 10000 })) });
async function ready(store) {
  for (let i = 0; i < 200 && store.getState().phase === 'loading'; i++) await sleep(5);
  return store.getState();
}
async function fresh(opts) {
  const storage = memStorage();
  const db = S.makeLocalDb(Object.assign({ storage, key: 'db' }, opts && opts.db));
  const store = S.createStore({ db, root: ROOT, kind: 'cloud', outboxKey: 'outbox', storage, timeoutMs: (opts && opts.timeoutMs) || 400 });
  await ready(store);
  return { storage, db, store };
}
const stored = (db, path) => db._docs()[ROOT + '/' + path];
// Comme l'écran : on attend que la session annonce un état stable.
async function settled(session) {
  for (let i = 0; i < 200 && session.getState().mode === 'loading'; i++) await sleep(5);
  return session.getState();
}

test('espace vide : rien n’est écrit tant que l’utilisateur ne l’a pas créé', async () => {
  const { db, store } = await fresh();
  const st = store.getState();
  assert.equal(st.phase, 'ready');
  assert.equal(st.exists, false);
  // des écritures parasites sans espace créé sont abandonnées, pas enregistrées
  store.saveSettings({ budget: 5 });
  store.saveTx({ a: 100, t: 'x', c: 'c_courses', d: TODAY, n: 'x' });
  await sleep(60);
  assert.deepEqual(db._docs(), {});
  assert.equal(store.getState().sync.state, 'idle');
  store.destroy();
});

test('création, ajout, modification, suppression, restauration', async () => {
  const { db, store } = await fresh();
  assert.equal(store.create(config()), true);
  assert.equal(store.getState().exists, true); // visible tout de suite
  const id = store.saveTx({ a: 1250, t: 'x', c: 'c_courses', d: TODAY, n: '  Lidl  ' });
  assert.equal(store.getState().txs.length, 1);
  await store.settle();
  assert.equal(stored(db, 'app').s.budget, 180000);
  assert.equal(stored(db, 'app/m/2026-12').items[id].a, 1250);
  assert.equal(stored(db, 'app/m/2026-12').items[id].n, 'Lidl');
  assert.equal(store.create(config()), false); // jamais deux fois
  const tx = store.getState().txs[0];
  store.saveTx(Object.assign({}, tx, { a: 2000, ov: 1 }), tx);
  await store.settle();
  assert.equal(stored(db, 'app/m/2026-12').items[id].a, 2000);
  assert.equal(stored(db, 'app/m/2026-12').items[id].ov, 1);
  // effacer un drapeau : la base fusionne, il faut l'écrire à 0
  const tx2 = store.getState().txs[0];
  store.saveTx(Object.assign({}, tx2, { ov: 0 }), tx2);
  await store.settle();
  assert.equal(stored(db, 'app/m/2026-12').items[id].ov, 0);
  assert.equal(store.getState().txs[0].ov, undefined);
  // suppression puis annulation
  const tx3 = store.getState().txs[0];
  store.deleteTx(tx3);
  assert.equal(store.getState().txs.length, 0);
  await store.settle();
  assert.equal(stored(db, 'app/m/2026-12').items[id], null);
  store.saveTx(tx3, null);
  await store.settle();
  assert.equal(store.getState().txs.length, 1);
  assert.equal(stored(db, 'app/m/2026-12').items[id].a, 2000);
  store.destroy();
});

test('changer la date d’une opération la déplace de mois sans la doubler', async () => {
  const { db, store } = await fresh();
  store.create(config());
  const id = store.saveTx({ a: 500, t: 'x', c: 'c_courses', d: '2026-12-02', n: 'a' });
  await store.settle();
  const tx = store.getState().txs[0];
  store.saveTx(Object.assign({}, tx, { d: '2026-11-30' }), tx);
  assert.equal(store.getState().txs.length, 1);
  assert.equal(store.getState().txs[0].d, '2026-11-30');
  await store.settle();
  assert.equal(stored(db, 'app/m/2026-12').items[id], null);
  assert.equal(stored(db, 'app/m/2026-11').items[id].d, '2026-11-30');
  // et retour
  const back = store.getState().txs[0];
  store.saveTx(Object.assign({}, back, { d: '2026-12-05' }), back);
  await store.settle();
  assert.equal(store.getState().txs.length, 1);
  assert.equal(stored(db, 'app/m/2026-12').items[id].d, '2026-12-05');
  assert.equal(stored(db, 'app/m/2026-11').items[id], null);
  store.destroy();
});

test('coupure réseau : affichage immédiat, renvoi automatique, rien de perdu', async () => {
  let down = false;
  const { db, store } = await fresh({ db: { before: async (op) => { if (down && op !== 'listen') throw S.mkErr('unavailable'); } } });
  store.create(config());
  await store.settle();
  down = true;
  const a = store.saveTx({ a: 100, t: 'x', c: 'c_courses', d: TODAY, n: 'hors ligne 1' });
  const b = store.saveTx({ a: 200, t: 'x', c: 'c_courses', d: TODAY, n: 'hors ligne 2' });
  store.saveSettings({ budget: 99900 });
  await sleep(120);
  let st = store.getState();
  assert.equal(st.txs.length, 2); // visibles malgré l'échec
  assert.equal(st.settings.budget, 99900);
  assert.equal(st.sync.state, 'retry');
  assert.equal(stored(db, 'app/m/2026-12'), undefined);
  down = false;
  store.retry();
  await store.settle();
  assert.equal(stored(db, 'app/m/2026-12').items[a].a, 100);
  assert.equal(stored(db, 'app/m/2026-12').items[b].a, 200);
  assert.equal(stored(db, 'app').s.budget, 99900);
  assert.equal(store.getState().sync.state, 'idle');
  store.destroy();
});

test('fermeture de l’app pendant une coupure : la file d’attente survit au rechargement', async () => {
  let down = false;
  const storage = memStorage();
  const before = async (op) => { if (down && op !== 'listen') throw S.mkErr('unavailable'); };
  const db = S.makeLocalDb({ storage, key: 'db', before });
  let store = S.createStore({ db, root: ROOT, kind: 'cloud', outboxKey: 'outbox', storage, timeoutMs: 400 });
  await ready(store);
  store.create(config());
  await store.settle();
  down = true;
  const id = store.saveTx({ a: 4200, t: 'x', c: 'c_courses', d: TODAY, n: 'avant fermeture' });
  await sleep(50);
  assert.ok(storage.getItem('outbox'), 'file conservée');
  store.destroy();
  // nouvelle session, réseau revenu
  down = false;
  store = S.createStore({ db: S.makeLocalDb({ storage, key: 'db' }), root: ROOT, kind: 'cloud', outboxKey: 'outbox', storage, timeoutMs: 400 });
  await ready(store);
  assert.equal(store.getState().txs.length, 1);
  await store.settle();
  assert.equal(JSON.parse(storage.getItem('db'))[ROOT + '/app/m/2026-12'].items[id].a, 4200);
  assert.equal(storage.getItem('outbox'), null);
  store.destroy();
});

test('erreur définitive : signalée, pas de boucle, modifications conservées jusqu’à décision', async () => {
  let refuse = false;
  const { db, store } = await fresh({ db: { before: async (op) => { if (refuse && (op === 'update' || op === 'set')) throw S.mkErr('quota_exceeded'); } } });
  store.create(config());
  await store.settle();
  refuse = true;
  store.saveTx({ a: 100, t: 'x', c: 'c_courses', d: TODAY, n: 'x' });
  await sleep(80);
  let st = store.getState();
  assert.equal(st.sync.state, 'blocked');
  assert.equal(st.sync.code, 'quota_exceeded');
  assert.equal(st.txs.length, 1);
  await assert.rejects(store.settle(200), { code: 'quota_exceeded' });
  store.discardPending();
  st = store.getState();
  assert.equal(st.txs.length, 0);
  assert.equal(st.sync.state, 'idle');
  store.destroy();
});

test('document supprimé ailleurs : recréé proprement, sans écraser', async () => {
  const { db, store } = await fresh();
  store.create(config());
  store.saveTx({ a: 100, t: 'x', c: 'c_courses', d: '2026-12-01', n: 'a' });
  await store.settle();
  // un autre appareil supprime le mois sans que l'écoute ne l'ait encore signalé
  const dbg = store._debug();
  delete db._docs()[ROOT + '/app/m/2026-12'];
  assert.ok(dbg.server.months['2026-12']);
  const id = store.saveTx({ a: 300, t: 'x', c: 'c_courses', d: '2026-12-02', n: 'b' });
  await store.settle();
  assert.equal(stored(db, 'app/m/2026-12').items[id].a, 300);
  store.destroy();
});

test('deux appareils : les ajouts se fusionnent, la suppression de l’un arrive chez l’autre', async () => {
  const storage = memStorage();
  const db = S.makeLocalDb({ storage, key: 'db' });
  const A = S.createStore({ db, root: ROOT, kind: 'cloud', timeoutMs: 400 });
  const B = S.createStore({ db, root: ROOT, kind: 'cloud', timeoutMs: 400 });
  await ready(A);
  await ready(B);
  A.create(config());
  await A.settle();
  await sleep(10);
  assert.equal(B.getState().exists, true);
  const a = A.saveTx({ a: 100, t: 'x', c: 'c_courses', d: TODAY, n: 'A' });
  const b = B.saveTx({ a: 200, t: 'x', c: 'c_courses', d: TODAY, n: 'B' });
  await Promise.all([A.settle(), B.settle()]);
  await sleep(10);
  assert.deepEqual(A.getState().txs.map((t) => t.id).sort(), [a, b].sort());
  assert.deepEqual(B.getState().txs.map((t) => t.id).sort(), [a, b].sort());
  B.deleteTx(B.getState().txs.find((t) => t.id === a));
  await B.settle();
  await sleep(10);
  assert.deepEqual(A.getState().txs.map((t) => t.id), [b]);
  // B efface tout : A retombe sur « espace inexistant »
  await B.wipe();
  await sleep(20);
  assert.equal(A.getState().exists, false);
  assert.deepEqual(db._docs(), {});
  A.destroy();
  B.destroy();
});

test('récurrences : créées une seule fois, une occurrence supprimée ne revient pas', async () => {
  const { db, store } = await fresh();
  store.create(config());
  await store.settle();
  const rid = store.saveRec(null, { n: 'Loyer', a: 78000, t: 'x', c: 'c_logement', day: 3, start: '2026-10-01', on: true });
  await store.settle();
  let txs = store.getState().txs;
  assert.deepEqual(txs.map((t) => t.d), ['2026-12-03', '2026-11-03', '2026-10-03']);
  assert.ok(txs.every((t) => t.src === 'rec' && t.rid === rid));
  store.deleteTx(txs[1]);
  await store.settle();
  store.saveSettings({ income: 1 }); // n'importe quel changement relance la vérification
  await store.settle();
  await sleep(20);
  assert.deepEqual(store.getState().txs.map((t) => t.d), ['2026-12-03', '2026-10-03']);
  // rechargement : toujours pas de doublon ni de retour
  const store2 = S.createStore({ db, root: ROOT, kind: 'cloud', timeoutMs: 400 });
  await ready(store2);
  await sleep(30);
  assert.deepEqual(store2.getState().txs.map((t) => t.d), ['2026-12-03', '2026-10-03']);
  store.destroy();
  store2.destroy();
});

test('import groupé : une écriture par mois ; réimporter ne double rien', async () => {
  let writes = 0;
  const { db, store } = await fresh({ db: { before: async (op) => { if (op === 'set' || op === 'update') writes++; } } });
  store.create(config());
  await store.settle();
  writes = 0;
  const list = S.assignImportIds([{ d: '2026-12-01', a: 1000, t: 'x', n: 'Lidl' }, { d: '2026-12-01', a: 1000, t: 'x', n: 'Lidl' }, { d: '2026-11-05', a: 500, t: 'x', n: 'Zara' }, { d: '2026-12-09', a: 215000, t: 'i', n: 'Salaire' }]);
  store.importTxs(list.map((t) => Object.assign({ c: 'c_courses', src: 'import' }, t)));
  await store.settle();
  assert.equal(writes, 2);
  assert.equal(store.getState().txs.length, 4);
  store.importTxs(list.map((t) => Object.assign({ c: 'c_courses', src: 'import' }, t)));
  await store.settle();
  assert.equal(store.getState().txs.length, 4);
  store.destroy();
});

test('données abîmées ou écrites ailleurs : l’écran ne casse pas', async () => {
  const storage = memStorage();
  storage.setItem('db', JSON.stringify({
    [ROOT + '/app']: { v: 1, s: { cur: 'ZZZ', budget: -5, alertPct: 'x', stopMode: 'nope' }, cats: { ok: { n: 'Ok', t: 'x', lim: 1000 }, bad: 'texte', gone: null, weird: { n: 42, lim: -3, per: 'q', g: 'zz' } }, rec: { r: { a: 'x' } }, goals: { g: 5 }, rules: { a: 7, b: 'ok' } },
    [ROOT + '/app/m/2026-12']: { v: 1, items: { a: { a: 1250.4, t: 'x', c: 'ok', d: '2026-12-01', n: 'bon' }, b: { a: -5, t: 'x', d: '2026-12-01' }, c: { a: 100, t: 'x', d: '2026-02-31' }, d: 'pas un objet', e: null, f: { a: 100, d: '2026-12-02', n: 5, c: 9, t: 'zz' }, g: { a: '100', d: '2026-12-03' } } },
    [ROOT + '/app/m/n-importe-quoi']: { items: { z: { a: 1, t: 'x', d: '2026-12-01' } } },
    [ROOT + '/app/m/2026-11']: 'corrompu',
  }));
  const store = S.createStore({ db: S.makeLocalDb({ storage, key: 'db' }), root: ROOT, kind: 'cloud', timeoutMs: 400 });
  const st = await ready(store);
  assert.equal(st.settings.cur, 'EUR');
  assert.equal(st.settings.budget, 0);
  assert.equal(st.settings.alertPct, 80);
  assert.equal(st.settings.stopMode, 'lock');
  assert.deepEqual(Object.keys(st.cats).sort(), ['ok', 'weird']);
  assert.equal(st.cats.weird.n, 'Catégorie');
  assert.equal(st.cats.weird.per, 'm');
  assert.deepEqual(st.rules, { b: 'ok' });
  assert.deepEqual(st.rec, {});
  assert.deepEqual(st.txs.map((t) => t.id).sort(), ['a', 'f']);
  assert.equal(st.txs.find((t) => t.id === 'a').a, 1250);
  assert.equal(st.txs.find((t) => t.id === 'f').t, 'x');
  assert.equal(st.txs.find((t) => t.id === 'f').n, '');
  assert.equal(st.invalid, 4);
  assert.equal(st.hasId('2026-12', 'e'), true);
  store.destroy();
});

test('chargement impossible : erreur signalée, nouvelle tentative possible, jamais d’écriture à l’aveugle', async () => {
  let hang = true;
  const storage = memStorage();
  const db = S.makeLocalDb({ storage, key: 'db', before: async (op) => { if (hang) await new Promise(() => {}); } });
  const store = S.createStore({ db, root: ROOT, kind: 'cloud', outboxKey: 'o', storage, timeoutMs: 80 });
  assert.equal(store.getState().phase, 'loading');
  assert.equal(store.create(config()), false); // rien n'est confirmé : on ne crée pas
  await sleep(140);
  assert.equal(store.getState().phase, 'error');
  assert.equal(store.getState().errorCode, 'timeout');
  hang = false;
  store.retry();
  const st = await ready(store);
  assert.equal(st.phase, 'ready');
  assert.equal(st.exists, false);
  assert.deepEqual(db._docs(), {});
  store.destroy();
});

test('sauvegarde et restauration complètes', async () => {
  const { db, store } = await fresh();
  store.create(config());
  store.saveTx({ a: 100, t: 'x', c: 'c_courses', d: '2026-12-01', n: 'a' });
  const gone = store.saveTx({ a: 200, t: 'x', c: 'c_courses', d: '2026-11-01', n: 'b' });
  store.saveCat('c_perso', { n: 'Perso', e: '🎯', t: 'x', g: 'want', lim: 5000, per: 'w', o: 99 });
  await store.settle();
  store.deleteTx(store.getState().txs.find((t) => t.id === gone));
  await store.settle();
  const dump = JSON.parse(JSON.stringify(store.dump()));
  assert.equal(dump.format, 'seuil');
  assert.deepEqual(Object.keys(dump.months), ['2026-12']); // les entrées supprimées ne sont pas exportées
  await store.wipe();
  await sleep(10);
  assert.equal(store.getState().exists, false);
  await store.restore(dump);
  await sleep(10);
  const st = store.getState();
  assert.equal(st.exists, true);
  assert.equal(st.txs.length, 1);
  assert.equal(st.cats.c_perso.per, 'w');
  await assert.rejects(store.restore({ format: 'autre' }), { code: 'bad_backup' });
  await assert.rejects(store.restore({ format: 'seuil', app: { v: 1 }, months: {} }), { code: 'bad_backup' });
  store.destroy();
});

test('mois saturé : refus net plutôt qu’un document rejeté par la base', async () => {
  const { store } = await fresh();
  store.create(config());
  const list = [];
  for (let i = 0; i < 1900; i++) list.push({ id: 'big' + i, a: 100 + i, t: 'x', c: 'c_courses', d: '2026-12-01', n: 'Libellé assez long pour peser dans le document ' + i });
  store.importTxs(list.slice(0, 900));
  assert.throws(() => store.importTxs(list.slice(900)), { code: 'month_full' });
  assert.equal(store.getState().txs.length, 900);
  store.destroy();
});

test('session : hors de Claude → stockage du navigateur ; exemple tant que rien n’est créé', async () => {
  const storage = memStorage();
  const session = S.createSession({ storage, timeoutMs: 400 });
  assert.equal(session.getState().mode, 'loading');
  await session.start();
  let changes = 0;
  session.subscribe(() => changes++);
  let st = await settled(session);
  assert.ok(changes > 0, 'la session prévient quand l’exemple est prêt');
  assert.equal(st.mode, 'demo');
  assert.equal(st.canCreate, true);
  assert.equal(st.storage, 'local');
  assert.ok(st.data.txs.length > 150);
  assert.equal(st.data.kind, 'demo');
  // on peut manipuler l'exemple : rien ne sort de la mémoire
  st.store.saveTx({ a: 100, t: 'x', c: 'c_courses', d: TODAY, n: 'essai' });
  await sleep(20);
  assert.equal(storage.getItem('seuil:local'), null);
  session.create(config());
  await sleep(30);
  st = await settled(session);
  assert.equal(st.mode, 'real');
  assert.equal(st.data.txs.length, 0);
  assert.equal(st.data.settings.budget, 180000);
  assert.ok(storage.getItem('seuil:local'));
});

test('session dans Claude : espace privé par utilisateur ; stockage refusé = exemple explicite', async () => {
  const storage = memStorage();
  const db = S.makeLocalDb({});
  const claude = { use: async (name) => (name === 'db' ? db : name === 'user' ? { id: async () => 'u_abc' } : null) };
  const s1 = S.createSession({ claude, storage, timeoutMs: 400 });
  await s1.start();
  assert.equal((await settled(s1)).mode, 'demo');
  assert.equal(s1.getState().storage, 'cloud');
  s1.create(config());
  await sleep(30);
  assert.ok(db._docs()['data/users/u_abc/app']);
  assert.equal(s1.getState().mode, 'real');
  const s2 = S.createSession({ claude: { use: async () => null }, storage, timeoutMs: 400 });
  await s2.start();
  assert.equal((await settled(s2)).mode, 'demo');
  assert.equal(s2.getState().storage, 'none');
  assert.equal(s2.getState().canCreate, false);
  assert.deepEqual(await s2.create(config()), { ok: false, code: 'unavailable' });
  const s3 = S.createSession({ claude: { use: async () => { throw S.mkErr('not_granted'); } }, storage, timeoutMs: 400 });
  await s3.start();
  assert.equal(s3.getState().reason, 'not_granted');
  assert.equal(s3.getState().canCreate, false);
});

/* ---------- Partage : qui peut enregistrer ---------- */
// Un faux Claude : `who` décrit la personne qui regarde, `before` permet de refuser ou ralentir une écriture.
function fakeClaude(who, before) {
  const db = S.makeLocalDb(before ? { before } : {});
  const user = {
    id: async () => (who.id === undefined ? 'u_abc' : who.id),
    can: async () => (who.can === undefined ? null : who.can),
    me: async () => ({ id: who.id === undefined ? 'u_abc' : who.id, name: who.name || '', avatarUrl: 'data:image/svg+xml,', isOwner: !!who.owner, canEdit: !!who.owner || !!who.editor }),
    profiles: async (ids) => Object.fromEntries([].concat(ids).map((id) => [id, { id, name: '', guest: !!who.guest }])),
  };
  return { db, claude: { use: async (name) => (name === 'db' ? db : name === 'user' ? user : null) } };
}
async function open(who, before, extra) {
  const storage = memStorage();
  const { db, claude } = fakeClaude(who, before);
  const session = S.createSession(Object.assign({ claude, storage, timeoutMs: 400 }, extra));
  await session.start();
  return { db, storage, claude, session, st: await settled(session) };
}

test('propriétaire : la création n’est annoncée qu’une fois acceptée par le serveur', async () => {
  let release;
  const gate = new Promise((r) => (release = r));
  const { db, session, st } = await open({ owner: true, can: true }, async (op) => {
    if (op === 'set') await gate;
  });
  assert.equal(st.mode, 'demo');
  assert.equal(st.canCreate, true);
  assert.equal(st.owner, true);
  assert.equal(st.readOnly, false);
  const p = session.create(config());
  await sleep(30);
  // tant que le serveur n'a pas répondu : toujours l'exemple, création en cours
  assert.equal(session.getState().mode, 'demo');
  assert.equal(session.getState().creating, true);
  assert.equal(session.getState().canCreate, false);
  assert.deepEqual(await session.create(config()), { ok: false, code: 'unavailable' }); // pas deux créations à la fois
  release();
  assert.deepEqual(await p, { ok: true });
  assert.equal(session.getState().mode, 'real');
  assert.equal(session.getState().creating, false);
  assert.ok(db._docs()['data/users/u_abc/app']);
});

test('accès en simple consultation : aucune création proposée, rien n’est écrit', async () => {
  const { db, storage, session, st } = await open({ can: false });
  assert.equal(st.mode, 'demo');
  assert.equal(st.readOnly, true);
  assert.equal(st.canCreate, false);
  assert.deepEqual(await session.create(config()), { ok: false, code: 'read_only' });
  assert.deepEqual(db._docs(), {});
  assert.equal(storage.getItem('seuil:outbox:u_abc'), null);
  assert.equal(session.getState().mode, 'demo');
});

test('personne invitée de l’extérieur : en visite, sauf si elle peut modifier l’app', async () => {
  const guest = await open({ guest: true });
  assert.equal(guest.st.readOnly, true);
  assert.equal(guest.st.guest, true);
  assert.equal(guest.st.canCreate, false);
  const editor = await open({ guest: true, editor: true });
  assert.equal(editor.st.readOnly, false);
  assert.equal(editor.st.canCreate, true);
  // Claude ne dit rien et la personne n'est pas invitée : on laisse l'écriture trancher
  const unknown = await open({});
  assert.equal(unknown.st.readOnly, false);
  assert.equal(unknown.st.canCreate, true);
});

test('création refusée par le serveur : pas de faux succès, retour à l’exemple, rien ne reste en attente', async () => {
  const deny = async (op) => {
    if (op === 'set' || op === 'update') throw S.mkErr('invalid_argument');
  };
  const { db, storage, claude, session, st } = await open({}, deny);
  assert.equal(st.canCreate, true);
  const res = await session.create(config());
  assert.deepEqual(res, { ok: false, code: 'read_only' });
  let now = session.getState();
  assert.equal(now.mode, 'demo');
  assert.equal(now.readOnly, true);
  assert.equal(now.canCreate, false);
  assert.equal(now.creating, false);
  assert.deepEqual(db._docs(), {});
  assert.equal(storage.getItem('seuil:outbox:u_abc'), null);
  // au rechargement : toujours l'exemple (rien n'a été gardé de côté)
  const again = S.createSession({ claude, storage, timeoutMs: 400 });
  await again.start();
  now = await settled(again);
  assert.equal(now.mode, 'demo');
});

test('création refusée pour une autre raison : on peut réessayer', async () => {
  let full = true;
  const { db, session } = await open({ owner: true }, async (op) => {
    if (op === 'set' && full) throw S.mkErr('quota_exceeded');
  });
  assert.deepEqual(await session.create(config()), { ok: false, code: 'quota_exceeded' });
  assert.equal(session.getState().mode, 'demo');
  assert.equal(session.getState().readOnly, false);
  assert.equal(session.getState().canCreate, true);
  full = false;
  assert.deepEqual(await session.create(config()), { ok: true });
  assert.equal(session.getState().mode, 'real');
  assert.ok(db._docs()['data/users/u_abc/app']);
});

test('réseau lent à la création : l’espace part en attente d’envoi, puis s’enregistre', async () => {
  const { db, session } = await open({ owner: true }, async (op) => {
    if (op === 'set') await sleep(250);
  });
  assert.deepEqual(await session.create(config(), 80), { ok: true, pending: true });
  assert.equal(session.getState().mode, 'real');
  assert.equal(session.getState().data.sync.state, 'saving');
  await sleep(300);
  assert.ok(db._docs()['data/users/u_abc/app']);
  assert.equal(session.getState().data.sync.state, 'idle');
});

test('si Claude tarde à dire qui regarde, l’app n’attend pas indéfiniment', async () => {
  const storage = memStorage();
  const db = S.makeLocalDb({});
  const user = { id: async () => 'u_abc', can: () => new Promise(() => {}), me: async () => ({ isOwner: false }), profiles: async () => ({}) };
  const session = S.createSession({ claude: { use: async (n) => (n === 'db' ? db : n === 'user' ? user : null) }, storage, timeoutMs: 400, accessMs: 60 });
  await session.start();
  const t0 = Date.now();
  await sleep(20);
  assert.equal(session.getState().mode, 'loading'); // on patiente un court instant
  const st = await settled(session);
  assert.ok(Date.now() - t0 < 400, 'attente bornée');
  assert.equal(st.mode, 'demo');
  assert.equal(st.canCreate, true);
});

test('un espace déjà créé s’affiche sans attendre de savoir qui regarde', async () => {
  const storage = memStorage();
  const db = S.makeLocalDb({ seed: { 'data/users/u_abc/app': config() } });
  const user = { id: async () => 'u_abc', can: () => new Promise(() => {}), me: () => new Promise(() => {}), profiles: () => new Promise(() => {}) };
  const session = S.createSession({ claude: { use: async (n) => (n === 'db' ? db : n === 'user' ? user : null) }, storage, timeoutMs: 400, accessMs: 5000 });
  await session.start();
  await sleep(40);
  assert.equal(session.getState().mode, 'real');
});

test('sans identifiant, pas d’espace personnel : la personne est en visite', async () => {
  const writes = [];
  const { session, st } = await open({ id: null, can: null }, (op) => {
    if (op !== 'get' && op !== 'listen') writes.push(op);
  });
  assert.equal(st.mode, 'demo');
  assert.equal(st.storage, 'none');
  assert.equal(st.reason, 'no_user');
  assert.equal(st.readOnly, true);
  assert.equal(st.canCreate, false);
  assert.deepEqual(await session.create(config()), { ok: false, code: 'read_only' });
  assert.deepEqual(writes, []); // rien n'est parti vers la base
  // Même si Claude dit que la personne peut modifier l'app, sans identifiant il n'y a pas d'espace à créer.
  const owner = await open({ id: null, can: true, owner: true });
  assert.equal(owner.st.readOnly, true);
  assert.equal(owner.st.canCreate, false);
});
