// Assemble Seuil en un seul fichier : la feuille de style et les scripts sont recopiés dans index.html.
// Claude ne permet d'inviter quelqu'un, ni de dupliquer une app, que si elle tient en un seul fichier.
//   node claude/build.js   →   claude/dist/index.html
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const SRC = path.join(__dirname, '..', 'app');
const OUT = path.join(__dirname, 'dist');
const NOTICES = {
  'vendor/preact.umd.js': 'Preact 10.29.8 — licence MIT, © Jason Miller et les contributeurs de Preact',
  'vendor/hooks.umd.js': 'Preact Hooks 10.29.8 — licence MIT, © Jason Miller et les contributeurs de Preact',
  'vendor/htm.umd.js': 'htm 3.1.1 — licence Apache-2.0, © Google LLC',
};

const read = (rel) => fs.readFileSync(path.join(SRC, rel), 'utf8');
// Un bloc recopié ne doit rien contenir qui referme ou détourne la balise qui le porte.
function safe(rel, text, kind) {
  const bad = kind === 'style' ? /<\/style|<!--/i : /<\/script|<!--|<script/i;
  const m = bad.exec(text);
  if (m) throw new Error(rel + ' contient « ' + m[0] + ' » : impossible de le recopier tel quel dans la page.');
  return text.replace(/\s+$/, '');
}

let html = read('index.html');
const used = [];

html = html.replace(/^([ \t]*)<link rel="stylesheet" href="([^"]+)" \/>[ \t]*$/gm, (all, pad, href) => {
  used.push(href);
  return pad + '<style>\n' + safe(href, read(href), 'style') + '\n' + pad + '</style>';
});
html = html.replace(/^([ \t]*)<script defer src="([^"]+)"><\/script>[ \t]*$/gm, (all, pad, src) => {
  used.push(src);
  let code = read(src).replace(/^\/\/# sourceMappingURL=.*$/gm, '');
  code = safe(src, code, 'script');
  const note = NOTICES[src] ? '/* ' + NOTICES[src] + ' */\n' : '';
  return pad + '<script>\n' + note + code + '\n' + pad + '</script>';
});

// Rien ne doit plus pointer vers un autre fichier (une adresse écrite en dur ; celles calculées à l'affichage ne comptent pas).
const left = html.match(/<(?:script|link|img|source)\b[^>]*\b(?:src|href)=["'](?!data:|#)[^"']*["']/gi);
if (left) throw new Error('Références restantes : ' + left.join(' '));
const expected = ['css/app.css', 'vendor/preact.umd.js', 'vendor/hooks.umd.js', 'vendor/htm.umd.js']
  .concat(['core', 'compute', 'csv', 'demo', 'store', 'ui', 'charts', 'sheets', 'screens', 'report', 'settings', 'app'].map((n) => 'js/' + n + '.js'));
if (JSON.stringify(used) !== JSON.stringify(expected)) throw new Error('Fichiers inattendus ou dans le désordre : ' + used.join(', '));
// Tous les fichiers de l'app doivent avoir été repris.
const all = [];
(function walk(dir) {
  for (const name of fs.readdirSync(path.join(SRC, dir)).sort()) {
    const rel = dir ? dir + '/' + name : name;
    if (fs.statSync(path.join(SRC, rel)).isDirectory()) walk(rel);
    else all.push(rel);
  }
})('');
const missed = all.filter((f) => f !== 'index.html' && !used.includes(f));
if (missed.length) throw new Error('Fichiers non repris : ' + missed.join(', '));

fs.rmSync(OUT, { recursive: true, force: true });
fs.mkdirSync(OUT, { recursive: true });
fs.writeFileSync(path.join(OUT, 'index.html'), html);
const sha = crypto.createHash('sha256').update(html).digest('hex');
console.log(JSON.stringify({ out: path.join(OUT, 'index.html'), bytes: Buffer.byteLength(html), files: used.length, sha256: sha }));
