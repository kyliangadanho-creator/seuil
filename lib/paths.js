// Où se trouvent les sources : l'app (partagée avec la version Claude) et les fichiers propres au site.
const path = require('path');
const ROOT = path.join(__dirname, '..');
module.exports = { ROOT, APP: process.env.SEUIL_APP || path.join(ROOT, 'app'), WEB: path.join(ROOT, 'web') };
