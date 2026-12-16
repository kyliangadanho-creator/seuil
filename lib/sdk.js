// Un « appareil » de test : le vrai SDK (comptes + base), branché sur les simulateurs, hors navigateur.
const path = require('path');
const { initializeApp, deleteApp } = require('firebase/app');
const A = require('firebase/auth');
const L = require('firebase/firestore/lite');
const emu = require('./emu.js');
const paths = require('./paths.js');

L.setLogLevel('silent');
let n = 0;

// Charge le socle de l'app (sans DOM) et le pont vers la base hébergée.
function loadSeuil(today) {
  delete globalThis.Seuil;
  const app = path.join(paths.APP, 'js');
  const web = paths.WEB;
  for (const f of [path.join(app, 'core.js'), path.join(app, 'compute.js'), path.join(app, 'csv.js'), path.join(app, 'demo.js'), path.join(app, 'store.js'), path.join(web, 'remote.js')]) {
    delete require.cache[require.resolve(f)];
    require(f);
  }
  const S = globalThis.Seuil;
  if (today) S.now = () => new Date(+today.slice(0, 4), +today.slice(5, 7) - 1, +today.slice(8, 10), 12);
  return S;
}

// Crée (ou rouvre) un compte et renvoie de quoi parler à la base en son nom.
async function client(email, password, opts) {
  opts = Object.assign({ create: true, verified: true }, opts);
  const app = initializeApp({ projectId: emu.PROJECT, apiKey: 'fake-api-key' }, 'appareil-' + ++n);
  const auth = A.initializeAuth(app);
  A.connectAuthEmulator(auth, emu.AUTH, { disableWarnings: true });
  const cred = opts.create ? await A.createUserWithEmailAndPassword(auth, email, password) : await A.signInWithEmailAndPassword(auth, email, password);
  if (opts.verified && !cred.user.emailVerified) {
    await A.sendEmailVerification(cred.user);
    await emu.openLink(await emu.clickLink(email, 'VERIFY_EMAIL'));
    await A.reload(cred.user);
    await A.getIdToken(cred.user, true);
  }
  const fdb = L.initializeFirestore(app, { ignoreUndefinedProperties: true });
  L.connectFirestoreEmulator(fdb, '127.0.0.1', 8080);
  return { app, auth, user: cred.user, uid: cred.user.uid, fdb, fs: L, root: 'users/' + cred.user.uid + '/seuil', close: () => deleteApp(app) };
}

const memStorage = () => {
  const m = new Map();
  return { getItem: (k) => (m.has(k) ? m.get(k) : null), setItem: (k, v) => m.set(k, String(v)), removeItem: (k) => m.delete(k), _m: m };
};
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

module.exports = { loadSeuil, client, memStorage, sleep, A, L };
