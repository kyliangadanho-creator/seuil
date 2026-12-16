# Seuil — le site autonome

Seuil aide à suivre ses dépenses par catégories, avec un « stop loss » (plafond) sur chacune.
Ce dépôt contient la version **site web** : chacun crée son compte avec son adresse e-mail,
retrouve son espace privé sur tous ses appareils, et peut installer le site sur son téléphone.

## Ce qu'il y a dans ce dossier

| Dossier / fichier | Rôle |
|---|---|
| `app/` | L'application elle-même (écrans, calculs, graphiques). |
| `web/` | Ce qui est propre au site : connexion, compte, données en ligne, installation. |
| `config/site.json` | Les réglages **publics** du service de comptes (voir plus bas). |
| `firestore.rules` | Les règles d'accès à la base : chacun ne lit et n'écrit que son espace. |
| `docs/` | Le site assemblé, prêt à être servi tel quel par l'hébergeur. |
| `tools/build.js` | Assemble `docs/` à partir de `app/`, `web/` et `config/site.json`. |
| `tests/`, `lib/` | Les essais automatiques (calculs de l'app, règles, données, parcours dans un navigateur). |
| `claude/` | La variante qui vit dans Claude : assemblage en un seul fichier et parcours de vérification. |

## Mettre le site en service

1. **Créer le service de comptes** sur [console.firebase.google.com](https://console.firebase.google.com) (offre gratuite) :
   - créer un projet (sans Google Analytics) ;
   - *Authentication* → *Commencer* → activer **Adresse e-mail/Mot de passe** ;
   - *Firestore Database* → *Créer une base de données* (région `eur3`, mode production) ;
   - onglet *Règles* de Firestore : coller le contenu de `firestore.rules`, puis *Publier* ;
   - *Paramètres du projet* → *Vos applications* → ajouter une application **Web** et relever son `firebaseConfig`.
2. **Renseigner `config/site.json`** avec ces valeurs (elles sont publiques par nature : ce sont les
   règles d'accès qui protègent les données, pas ces identifiants) :

   ```json
   { "firebase": { "apiKey": "…", "authDomain": "….firebaseapp.com", "projectId": "…", "appId": "…" } }
   ```

3. **Assembler** : `npm install` puis `npm run build` (le dossier `docs/` est régénéré).
4. **Héberger `docs/`** sur n'importe quel hébergeur de fichiers en HTTPS (GitHub Pages : *Settings → Pages →
   Deploy from a branch → `main` / `docs`*).
5. Facultatif : dans *Authentication → Paramètres → Domaines autorisés*, ajouter le domaine du site pour que
   les e-mails de confirmation proposent un lien de retour vers lui.

Tant que `config/site.json` contient `{ "firebase": null }`, le site ne montre que l'exemple (aucun compte).

## Essais

- `npm run test:app` : les calculs, l'import de relevés et l'enregistrement des données (sans navigateur).
- `npm run test:site` : lance les simulateurs locaux de Firebase (comptes et base), puis vérifie les règles
  d'accès, la couche de données, et treize parcours complets dans un navigateur au format téléphone
  (inscription, confirmation par e-mail, deux appareils, deux personnes, mot de passe oublié, hors connexion,
  mise à jour, suppression du compte). Ces parcours demandent [Playwright](https://playwright.dev) et Java 21.
- `npm test` enchaîne les deux.

## Vie privée, en clair

- Les données de chaque personne sont rangées sous son identifiant, et les règles refusent tout accès aux autres.
- Le mot de passe n'est jamais vu ni gardé par Seuil : il part directement au service de comptes.
- Une copie des données reste sur l'appareil pour l'usage hors connexion ; elle est effacée à la déconnexion.
- La personne qui gère le projet Firebase peut techniquement consulter la base depuis sa console :
  c'est dit dans les réglages du site.
- Le site ne contacte que le service de comptes et la base de données ; aucun traceur, aucune publicité.
