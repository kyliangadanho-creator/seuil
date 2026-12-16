// Règles d'accès : chacun son espace, adresse vérifiée obligatoire, rien d'autre n'est permis.
const test = require('node:test');
const assert = require('node:assert/strict');
const emu = require('../lib/emu.js');
const { db } = emu;

const APP = { v: 1, s: { cur: 'EUR', budget: 180000 }, cats: { c_courses: { n: 'Courses', lim: 40000 } }, rec: {}, goals: {}, rules: {} };
const MONTH = { v: 1, items: { t1: { a: 1250, t: 'x', c: 'c_courses', d: '2026-12-16', n: 'Monoprix', ts: 1 } } };
const ok = (r, what) => assert.equal(r.status, 200, what + ' → ' + r.status + ' ' + r.error);
const denied = (r, what) => assert.equal(r.status, 403, what + ' devrait être refusé → ' + r.status + ' ' + r.error);

let alice, bob, pending;
test.before(async () => {
  await emu.reset();
  alice = await emu.verify(await emu.signUp('alice@example.com', 'motdepasse-a'));
  bob = await emu.verify(await emu.signUp('bob@example.com', 'motdepasse-b'));
  pending = await emu.signUp('pasverifie@example.com', 'motdepasse-c'); // adresse jamais vérifiée
});

test('sans compte : tout est refusé', async () => {
  denied(await db.get(null, 'users/' + alice.uid + '/seuil/app'), 'lecture');
  denied(await db.set(null, 'users/' + alice.uid + '/seuil/app', APP), 'écriture');
  denied(await db.list(null, 'users/' + alice.uid + '/seuil/app/m'), 'liste');
});

test('adresse non vérifiée : son propre espace reste fermé', async () => {
  denied(await db.set(pending, 'users/' + pending.uid + '/seuil/app', APP), 'écriture');
  denied(await db.get(pending, 'users/' + pending.uid + '/seuil/app'), 'lecture');
  denied(await db.list(pending, 'users/' + pending.uid + '/seuil/app/m'), 'liste');
});

test('adresse vérifiée : la personne lit et écrit son espace', async () => {
  const base = 'users/' + alice.uid + '/seuil/app';
  ok(await db.set(alice, base, APP), 'création des réglages');
  const got = await db.get(alice, base);
  ok(got, 'lecture');
  assert.deepEqual(got.data, APP);
  ok(await db.set(alice, base, Object.assign({}, APP, { s: { cur: 'CHF', budget: 0 } })), 'modification');
  ok(await db.set(alice, base + '/m/2026-12', MONTH), 'création du mois');
  ok(await db.set(alice, base + '/m/2026-11', MONTH), 'autre mois');
  const list = await db.list(alice, base + '/m');
  ok(list, 'liste des mois');
  assert.deepEqual(list.ids.sort(), ['2026-11', '2026-12']);
  ok(await db.del(alice, base + '/m/2026-11'), 'suppression d’un mois');
});

test('une autre personne ne peut ni lire, ni écrire, ni lister, ni supprimer', async () => {
  const base = 'users/' + alice.uid + '/seuil/app';
  denied(await db.get(bob, base), 'lecture des réglages');
  denied(await db.get(bob, base + '/m/2026-12'), 'lecture d’un mois');
  denied(await db.list(bob, base + '/m'), 'liste des mois');
  denied(await db.set(bob, base, APP), 'écriture des réglages');
  denied(await db.set(bob, base + '/m/2026-12', MONTH), 'écriture d’un mois');
  denied(await db.del(bob, base), 'suppression des réglages');
  denied(await db.del(bob, base + '/m/2026-12'), 'suppression d’un mois');
  // Les données d'Alice sont intactes.
  const got = await db.get(emu.ADMIN, base + '/m/2026-12');
  assert.deepEqual(got.data, MONTH);
});

test('seule la forme prévue est acceptée', async () => {
  const base = 'users/' + alice.uid + '/seuil/app';
  denied(await db.set(alice, base, Object.assign({}, APP, { autre: 'x' })), 'clé inconnue dans les réglages');
  denied(await db.set(alice, base + '/m/2026-12', Object.assign({}, MONTH, { autre: 1 })), 'clé inconnue dans un mois');
  denied(await db.set(alice, base + '/m/2026-13', MONTH), 'mois 13');
  denied(await db.set(alice, base + '/m/2026-00', MONTH), 'mois 00');
  denied(await db.set(alice, base + '/m/nimporte', MONTH), 'identifiant de mois libre');
  denied(await db.set(alice, base + '/m/2026-12/sous/doc', { a: 1 }), 'sous-document');
});

test('rien n’est permis en dehors de l’espace prévu', async () => {
  denied(await db.set(alice, 'users/' + alice.uid, { a: 1 }), 'document utilisateur');
  denied(await db.set(alice, 'users/' + alice.uid + '/seuil/autre', { a: 1 }), 'autre document');
  denied(await db.set(alice, 'users/' + alice.uid + '/autre/app', APP), 'autre collection');
  denied(await db.set(alice, 'public/x', { a: 1 }), 'collection libre');
  denied(await db.list(alice, 'users'), 'liste des utilisateurs');
  denied(await db.get(alice, 'users/' + bob.uid), 'document d’un autre');
});

test('chacun peut supprimer son propre espace', async () => {
  const base = 'users/' + alice.uid + '/seuil/app';
  ok(await db.del(alice, base + '/m/2026-12'), 'suppression du mois');
  ok(await db.del(alice, base), 'suppression des réglages');
  const got = await db.get(emu.ADMIN, base);
  assert.equal(got.status, 404);
});
