// Assemble le site autonome : une page, une feuille de style, trois scripts (réglages du site,
// service de comptes, app), les icônes, et le service worker qui garde le tout hors connexion.
//   node tools/build.js                                   →  docs/   (ce que l'hébergeur sert)
//   node tools/build.js --config config/test.json --out <dossier>   (site de test, branché sur les simulateurs)
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const esbuild = require('esbuild');
const { ROOT, APP, WEB } = require('../lib/paths.js');

const args = {};
for (let i = 2; i < process.argv.length; i += 2) args[process.argv[i].replace(/^--/, '')] = process.argv[i + 1];
const OUT = path.resolve(args.out || path.join(ROOT, 'docs'));
const CONFIG = path.resolve(args.config || path.join(ROOT, 'config', 'site.json'));
const TARGET = 'es2020';

const read = (file) => fs.readFileSync(file, 'utf8');
const hash = (data) => crypto.createHash('sha256').update(data).digest('hex').slice(0, 10);
const kb = (n) => Math.round(n / 102.4) / 10 + ' Ko';

/* ---------- Réglages du site : valeurs publiques du service de comptes ---------- */
const config = JSON.parse(read(CONFIG));
const fb = config.firebase && config.firebase.apiKey && config.firebase.projectId ? config.firebase : null;
if (config.firebase && !fb) throw new Error(CONFIG + ' : « firebase » doit contenir au moins apiKey et projectId (ou valoir null).');
// Seules les valeurs utiles au navigateur sont reprises ; rien de secret n'a sa place dans ce fichier.
const pub = { firebase: fb ? { apiKey: String(fb.apiKey), projectId: String(fb.projectId), authDomain: String(fb.authDomain || fb.projectId + '.firebaseapp.com'), appId: fb.appId ? String(fb.appId) : undefined } : null };
if (config.emulators) pub.emulators = { auth: String(config.emulators.auth), firestore: String(config.emulators.firestore) };
const configJs = '/* Seuil — réglages du site (valeurs publiques). */\nwindow.SEUIL_CONFIG = ' + JSON.stringify(pub) + ';\n';

/* ---------- Service de comptes et base de données : la partie du SDK réellement utilisée ---------- */
const sdk = esbuild.buildSync({ entryPoints: [path.join(WEB, 'firebase-entry.js')], bundle: true, format: 'iife', minify: true, target: TARGET, legalComments: 'none', write: false, absWorkingDir: ROOT, logLevel: 'error' });
const firebaseJs = '/* Firebase JavaScript SDK — licence Apache-2.0, © Google LLC. Voir licences.txt. */\n' + sdk.outputFiles[0].text;

/* ---------- L'app : bibliothèques d'affichage, socle partagé, puis ce qui est propre au site ---------- */
const VENDOR = [
  ['vendor/preact.umd.js', 'Preact 10.29.8 — licence MIT, © Jason Miller et les contributeurs de Preact'],
  ['vendor/hooks.umd.js', 'Preact Hooks 10.29.8 — licence MIT, © Jason Miller et les contributeurs de Preact'],
  ['vendor/htm.umd.js', 'htm 3.1.1 — licence Apache-2.0, © Google LLC'],
];
// L'ordre compte : chaque fichier s'appuie sur les précédents.
const SCRIPTS = [
  [APP, 'js/core.js'],
  [APP, 'js/compute.js'],
  [APP, 'js/csv.js'],
  [APP, 'js/demo.js'],
  [APP, 'js/store.js'],
  [WEB, 'remote.js'],
  [WEB, 'account.js'],
  [APP, 'js/ui.js'],
  [APP, 'js/charts.js'],
  [APP, 'js/sheets.js'],
  [APP, 'js/screens.js'],
  [APP, 'js/report.js'],
  [APP, 'js/settings.js'],
  [WEB, 'pwa.js'],
  [WEB, 'auth.js'],
  [APP, 'js/app.js'],
];
const minify = (code, loader) => esbuild.transformSync(code, { loader, minify: true, target: TARGET, legalComments: 'none' }).code.trim();
let appJs = '';
for (const [rel, note] of VENDOR) appJs += '/* ' + note + ' */\n' + read(path.join(APP, rel)).replace(/^\/\/# sourceMappingURL=.*$/gm, '').trim() + '\n';
for (const [dir, rel] of SCRIPTS) appJs += '/* ' + rel.replace(/^js\//, '') + ' */\n' + minify(read(path.join(dir, rel)), 'js') + '\n';
const css = '/* Seuil */\n' + minify(read(path.join(APP, 'css/app.css')) + '\n' + read(path.join(WEB, 'web.css')), 'css') + '\n';

// Tous les scripts de l'app et du site doivent être repris (un oubli casserait le site en silence).
const listed = new Set(SCRIPTS.map(([dir, rel]) => path.join(dir, rel)));
const present = fs
  .readdirSync(path.join(APP, 'js'))
  .map((f) => path.join(APP, 'js', f))
  .concat(fs.readdirSync(WEB).filter((f) => f.endsWith('.js') && f !== 'sw.js' && f !== 'firebase-entry.js').map((f) => path.join(WEB, f)));
const missed = present.filter((f) => !listed.has(f));
if (missed.length) throw new Error('Scripts non repris : ' + missed.join(', '));

/* ---------- Écriture ---------- */
const keep = ['CNAME'].filter((f) => fs.existsSync(path.join(OUT, f))).map((f) => [f, fs.readFileSync(path.join(OUT, f))]);
fs.rmSync(OUT, { recursive: true, force: true });
fs.mkdirSync(path.join(OUT, 'icons'), { recursive: true });
for (const [f, data] of keep) fs.writeFileSync(path.join(OUT, f), data);

const files = {
  config: 'config.' + hash(configJs) + '.js',
  firebase: 'firebase.' + hash(firebaseJs) + '.js',
  app: 'seuil.' + hash(appJs) + '.js',
  css: 'seuil.' + hash(css) + '.css',
};
fs.writeFileSync(path.join(OUT, files.config), configJs);
fs.writeFileSync(path.join(OUT, files.firebase), firebaseJs);
fs.writeFileSync(path.join(OUT, files.app), appJs);
fs.writeFileSync(path.join(OUT, files.css), css);

const icons = fs.readdirSync(path.join(WEB, 'icons')).sort();
for (const f of icons) fs.copyFileSync(path.join(WEB, 'icons', f), path.join(OUT, 'icons', f));
fs.copyFileSync(path.join(WEB, 'manifest.webmanifest'), path.join(OUT, 'manifest.webmanifest'));

// La page n'exécute que les scripts du site et ne parle qu'au service de comptes et à la base de données.
const connect = ["'self'", 'https://identitytoolkit.googleapis.com', 'https://securetoken.googleapis.com', 'https://firestore.googleapis.com'];
if (pub.emulators) connect.push(pub.emulators.auth, 'http://' + pub.emulators.firestore);
const csp = [
  "default-src 'none'",
  "script-src 'self'",
  "style-src 'self' 'unsafe-inline'",
  "img-src 'self' data: blob:",
  "font-src 'self'",
  'connect-src ' + connect.join(' '),
  "manifest-src 'self'",
  "worker-src 'self'",
  "base-uri 'none'",
  "form-action 'none'",
].join('; ');
let html = read(path.join(WEB, 'index.html'));
const fill = { __CSP__: csp, __CSS__: files.css, __CONFIG__: files.config, __FIREBASE__: files.firebase, __APP__: files.app };
for (const key in fill) {
  if (html.split(key).length !== 2) throw new Error('index.html : ' + key + ' attendu une fois exactement');
  html = html.replace(key, fill[key]);
}
if (/<script(?![^>]*\bsrc=)/i.test(html)) throw new Error('index.html : aucun script ne doit être écrit dans la page elle-même');
fs.writeFileSync(path.join(OUT, 'index.html'), html);

const assets = ['./', files.css, files.config, files.firebase, files.app, 'manifest.webmanifest'].concat(icons.map((f) => 'icons/' + f));
const version = hash(html + assets.join('|') + icons.map((f) => hash(fs.readFileSync(path.join(WEB, 'icons', f)))).join('|') + read(path.join(WEB, 'manifest.webmanifest')));
let sw = read(path.join(WEB, 'sw.js'));
for (const [key, value] of [['__VERSION__', version], ['__ASSETS__', JSON.stringify(assets)]]) {
  if (sw.split(key).length !== 2) throw new Error('sw.js : ' + key + ' attendu une fois exactement');
  sw = sw.replace(key, value);
}
fs.writeFileSync(path.join(OUT, 'sw.js'), sw);
fs.writeFileSync(path.join(OUT, '.nojekyll'), '');
fs.writeFileSync(
  path.join(OUT, 'licences.txt'),
  [
    'Seuil s’appuie sur ces bibliothèques libres :',
    '',
    '- Preact et Preact Hooks 10.29.8 — licence MIT — © Jason Miller et les contributeurs de Preact — https://preactjs.com',
    '- htm 3.1.1 — licence Apache-2.0 — © Google LLC — https://github.com/developit/htm',
    '- Firebase JavaScript SDK ' + require('firebase/package.json').version + ' — licence Apache-2.0 — © Google LLC — https://github.com/firebase/firebase-js-sdk',
    '',
    'Textes des licences : https://opensource.org/license/mit et https://www.apache.org/licenses/LICENSE-2.0',
    '',
  ].join('\n')
);

const size = (f) => fs.statSync(path.join(OUT, f)).size;
const gz = (f) => require('zlib').gzipSync(fs.readFileSync(path.join(OUT, f))).length;
console.log(
  JSON.stringify(
    {
      out: OUT,
      comptes: fb ? 'activés (' + fb.projectId + (pub.emulators ? ', simulateurs' : '') + ')' : 'non configurés : exemple seul',
      version,
      fichiers: Object.fromEntries(Object.values(files).map((f) => [f, kb(size(f)) + ' (' + kb(gz(f)) + ' compressé)'])),
    },
    null,
    2
  )
);
