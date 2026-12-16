// Charge les fichiers sans DOM de l'app dans Node, avec une date « aujourd'hui » fixée.
const path = require('path');
const APP = path.join(__dirname, '..', '..', 'app', 'js');
module.exports = function load(today, files) {
  delete globalThis.Seuil;
  for (const f of files || ['core.js', 'compute.js', 'csv.js', 'demo.js']) {
    delete require.cache[require.resolve(path.join(APP, f))];
    require(path.join(APP, f));
  }
  const S = globalThis.Seuil;
  if (today) S.now = () => new Date(+today.slice(0, 4), +today.slice(5, 7) - 1, +today.slice(8, 10), 12);
  return S;
};
