# Lecteur

Le mode Lecteur de Safari, porté sur Chrome. Isole le texte d'un article, le
compose dans une colonne lisible, et laisse choisir le thème, la police, la
taille, l'interligne et la largeur. Les images de l'article sont conservées.

## Installation

L'extension n'est pas publiée sur le Chrome Web Store : elle se charge en local,
et le chargement persiste d'un redémarrage de Chrome à l'autre.

1. Ouvrir `chrome://extensions`
2. Activer **Mode développeur** (en haut à droite)
3. **Charger l'extension non empaquetée** → choisir ce dossier
4. Épingler « Lecteur » dans la barre d'outils

## Utilisation

Un clic sur l'icône ouvre le lecteur, un second le referme (`Échap` aussi).

Le bouton **AA** ouvre le panneau de réglages :

| Réglage | Valeurs |
|---|---|
| Thème | Blanc · Sépia · Gris · Nuit |
| Police | San Francisco, New York, Georgia, Palatino, Iowan Old Style, Charter, Athelas, Seravek, Avenir Next, Times New Roman |
| Taille | 14 → 32 px |
| Interligne | 1,3 → 2,0 |
| Largeur | curseur, de 480 px à la pleine largeur de la fenêtre |

Les réglages sont enregistrés dans `chrome.storage.sync` : ils suivent d'un
onglet, d'une page et d'une machine à l'autre.

Dans le lecteur, `+` et `−` ajustent la taille, `Espace` et les flèches font
défiler, `⌘P` imprime le seul article.

Les polices sont celles installées avec macOS ; sur un autre système, chaque
entrée retombe sur une police de la même famille.

### Ce que l'extension ne fait pas

Sur une page qui n'est pas un article — application web, page de résultats — un
message le signale et rien ne s'ouvre. Sur une page de sommaire (accueil d'un
journal), le lecteur s'ouvre quand même et affiche ce qu'il trouve : le test est
volontairement permissif, refuser un vrai article étant bien plus gênant.

Chrome interdit toute injection sur ses propres pages (`chrome://`, le Chrome
Web Store) : l'icône affiche alors un badge et ne fait rien.

## Architecture

```
manifest.json          MV3, permissions scripting/storage/activeTab
src/background.js      sonde l'onglet puis injecte ou bascule
src/reader/
  prefs.js             chrome.storage.sync, avec repli localStorage
  readability.js       @mozilla/readability 0.6.0, vendoré tel quel
  readerable.js        isProbablyReaderable, du même paquet
  extract.js           nettoyage amont, Readability, assainissement
  reader.js            overlay en shadow DOM, panneau de réglages
  reader.css           styles du lecteur
```

L'article est rendu dans un **shadow root posé sur `<html>`**, la page d'origine
restant en place derrière. C'est ce qui permet aux URLs relatives et aux
`srcset` des images de continuer à se résoudre, et ce qui empêche le CSS du site
et celui du lecteur de se contaminer.

La feuille de style est récupérée en `fetch` puis insérée en `<style>` dans le
shadow root plutôt que référencée en `<link>` : un `<link>` vers une ressource
`chrome-extension://` se fait bloquer par les CSP strictes (GitHub, X).

`activeTab` suffit — l'extension n'obtient l'accès à une page qu'au clic sur son
icône. Chrome n'affiche donc aucun avertissement « peut lire toutes vos données
sur tous les sites ».

## Développement

```sh
tools/vendor-readability.sh [version]   # refige la bibliothèque vendorée
node tools/make-icons.mjs               # régénère les icônes
node tools/build-bundle.mjs             # bundle injectable (build/)
node tools/make-harness.mjs <nom> <url> # page de test à partir d'un vrai article
node tools/serve.mjs                    # sert build/ sur :8765, sans cache
```

La boucle de mise au point consiste à générer un harnais depuis un article réel
puis à l'ouvrir sur `http://localhost:8765/<nom>.html` : le bundle s'y exécute
comme dans l'extension, mais sans avoir à la recharger entre deux itérations
(`prefs.js` retombe alors sur `localStorage`).

## Licence

Le lecteur est sous licence MIT (`LICENSE`). `src/reader/readability.js` et
`src/reader/readerable.js` viennent de [@mozilla/readability](https://github.com/mozilla/readability),
sous licence Apache 2.0 — voir `LICENSE-readability.md`.

## Test de non-régression

`test/article.html` est une page fabriquée qui réunit les pièges rencontrés sur
de vrais sites, ou signalés en revue de code. Elle se sert avec
`node tools/build-bundle.mjs && node tools/serve.mjs` puis s'ouvre sur
`http://localhost:8765/article.html`.

Extraction :

- image chargée en `data-src`, menu déplié en `display:none`, modale
  d'abonnement masquée, JSON-LD enfoui sous un conteneur masqué, titre suffixé
  du nom du site.
- Attendu : titre sans le suffixe, « Revue de test · la rédaction » en
  sous-titre, deux images affichées, aucune trace du menu ni de la modale.

Assainissement, section « Pièges d'assainissement » :

- `href="jav&#9;ascript:…"` — Chrome retire les caractères de contrôle avant
  d'analyser une URL, un simple test du mot « javascript » en tête ne voit rien.
- `href="data:text/html,…"`, `<iframe src="https://pisteur.example/x//youtube.com/">`
  (adresse tierce déguisée en hôte autorisé), `<iframe srcdoc>` sur une adresse
  pourtant autorisée, `style="position:fixed;inset:0"` qui recouvrirait le
  lecteur jusqu'au bouton fermer.
- Attendu : ces quatre `href`/`src` disparaissent, le seul lien conservé est
  `https://example.org/suite`, l'iframe YouTube garde son `src` et perd son
  `srcdoc`, et aucun attribut `style` ne subsiste dans l'article.
