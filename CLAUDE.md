# Seuil — repères pour travailler dans ce dépôt

Seuil est une app de suivi des dépenses (catégories, « stop loss » par catégorie), en français, pensée pour le téléphone.
Deux variantes partagent `app/` : le site autonome (`web/` → `docs/`) et la variante qui vit dans Claude (`claude/`).

## Commandes

- `npm run build` : assemble `docs/`. À refaire, et à committer, après tout changement dans `app/`, `web/` ou `config/site.json`.
- `npm run test:app` : calculs et données, sans navigateur. `npm run test:site` : simulateurs Firebase (Java 21) et parcours Playwright. `npm test` : les deux.
- `npm run build:claude` : assemble `claude/dist/index.html` (un seul fichier). `node claude/runs/<nom>.js` : parcours de vérification de cette variante.

## Conventions

- Interface en français, tutoiement, phrases courtes. Montants en centimes entiers.
- Pas de framework ni d'étape de compilation dans `app/` : scripts classiques sous `window.Seuil`, Preact et htm fournis dans `app/vendor/`.
- Style : animations courtes (moins de 300 ms, ease-out), appui à l'échelle 0,97, cibles d'au moins 44 px, champs d'au moins 16 px, `prefers-reduced-motion` respecté, jamais `transition: all`.
- `config/site.json` ne contient que les valeurs publiques de Firebase. Aucun secret dans le dépôt.
- La page n'exécute aucun script écrit en ligne (politique de sécurité stricte) : tout script passe par `tools/build.js`.

## Pièges connus

- htm ne décode pas les entités HTML, et `${0 && …}` affiche « 0 ».
- Un `<button>` sans `type` dans un `<form>` l'envoie : garder les contrôles segmentés hors des formulaires.
- Firestore : `update` échoue si le document n'existe pas ; les règles n'acceptent que les clés prévues (`firestore.rules`).
- Playwright : `waitForFunction` n'attend pas une promesse. Pour une condition asynchrone, boucler sur `page.evaluate`.
- Les essais du site partagent les simulateurs : toujours `--test-concurrency=1`.
- GitHub Pages laisse le navigateur garder chaque fichier dix minutes (`max-age=600`). Le service worker redemande donc toujours la page, et ses fichiers à l'installation, avec `cache: 'no-cache'` ; sinon une ancienne page peut ressortir après une mise en ligne.
- Le vrai service de comptes est plus strict que le simulateur : il refuse un lien de retour vers un domaine absent de ses « domaines autorisés », compte quand même cette demande, et rejette la suivante dans la minute (`TOO_MANY_ATTEMPTS_TRY_LATER`). Ne jamais enchaîner deux demandes d'e-mail ; `strictMail` (dans `tests/site.e2e.js`) rejoue ce comportement.
- Playwright force le proxy même pour `127.0.0.1` : pour un navigateur d'essai qui doit joindre à la fois un serveur local et Internet, lancer avec `PLAYWRIGHT_DISABLE_FORCED_CHROMIUM_PROXIED_LOOPBACK=1`.
