# FONI 🐕

Un golden retriever qui vit sur ton bureau (Mac et Windows) — et un site pour le créer, l'activer et télécharger l'appli.

- **Site** (`site/`) : configurateur (nom, sexe, pelage, taille, panier, gamelles nourriture/eau, jouet…), aperçu en direct, téléchargement.
- **Appli** (`app/`, Electron) : le chien se promène par-dessus tes fenêtres (transparent, toujours au premier plan, on clique « à travers »), icône dans la barre de menu / zone de notification, démarrage automatique. **On ne peut la quitter que par « Désactiver » dans le panneau.**
- **Chien « Réel »** (`packs/`) : séquences d'images tirées de vidéos de vrais goldens, détourées et recolorées (caramel). Voir `docs/PACKS-REEL.md`.

## Ce que fait le chien

Marche, trot, course (versions accélérées) · demi-tours · s'assoit / se relève · se couche (de face), dort dans son panier · se roule par terre · mange (croquettes dans la gamelle choisie) · boit · **renifle, ramasse et porte la balle / l'os / le jouet choisi** · réclame (aboie en regardant l'écran quand il a faim ou soif). Son comportement est tiré au hasard à partir de ses envies (faim, soif, énergie, envie de jouer) et de ce que tu fais (caresses, appel, jouet lancé) : jamais deux fois la même suite.

**Pour l'instant : golden adulte uniquement.** Le chiot, « il grandit en 3 semaines » et « il reste chiot » sont marqués *Bientôt disponible* (voir « Activer le chiot » plus bas).

## Utilisation (ce que voit la personne)

1. **Site** : elle choisit le nom, le sexe, le pelage… → « Ton chien est prêt » → elle télécharge l'appli (Mac / Windows).
2. **Appli** : une fenêtre de contrôle s'ouvre. Un seul gros bouton : **« Faire apparaître *Prénom* »**. Une fois le chien sur l'écran, le bouton devient **« Mettre *Prénom* au repos »** (doux, sans confirmation effrayante : on le refait apparaître quand on veut). Le chien revient tout seul au démarrage de l'ordinateur tant qu'il n'est pas mis au repos.
3. **« Sa déco »** : taille (Petit / Standard / Grand + curseur, bornée pour ne jamais être minuscule ni envahissante), puis quatre onglets — **gamelle de croquettes, gamelle d'eau, jouet, panier** — avec des vignettes dessinées. L'aperçu à gauche change tout de suite ; l'écran, lui, ne change qu'au clic sur **« Appliquer les modifications »** (ou « Annuler »).

### À la souris, directement sur l'écran
| Geste | Effet |
|---|---|
| Clic maintenu sur le **panier** puis glisser | il suit la souris le long de la ligne (≈ 0,5 cm au-dessus de la barre des tâches / du Dock), sur toute la largeur de l'écran, sans jamais en sortir |
| **Double-clic sur le panier** | le chien arrête ce qu'il fait, y va, s'y couche et dort 30 s à 1 min 30 |
| **Clic sur le chien** (aussi couché) | caresse : une main + des cœurs, un par un |
| **Double-clic sur le chien** | réaction au hasard : vidéo de caresse, saut, roulade, joie… ; s'il est couché au panier : il se lève et sort du panier |
| Clic maintenu sur les **gamelles** puis glisser | la double gamelle (croquettes + eau, indissociables) se déplace sur la même ligne. Relâchée devant le panier → elle revient où elle était (la traverser en glissant ne pose aucun problème) ; idem pour le panier relâché devant les gamelles |
| **Clic sur le jouet** | le chien y va en courant ou en trottinant (au hasard) et fait une des animations (le prendre et le rapporter, le mâchouiller, se promener avec, révérence de jeu) |
| Jouet attrapé, déplacé, **relâché** | idem : il va le chercher ; lancé fort, il court là où il retombe |

Le chien est **toujours au premier plan** : gamelles, panier et jouets sont derrière lui ; passer devant ne déclenche rien et ne le bloque jamais (il ne monte dans le panier que pour y dormir). Les positions du panier et des gamelles sont mémorisées. Quand il veut quelque chose il s'assoit face à l'écran avec une bulle (croquettes, eau, caresse, jouet), jamais plus d'une demande à la fois.

## Envoyer des nouveautés / mises à jour
Carte *Nouveautés* du panneau, alimentée par un `store.json` hébergé avec le site : extras gratuits ou payants, nouvelles couleurs, autres animaux, annonce de nouvelle version. Voir **`docs/MISES-A-JOUR.md`** (ce qui marche, et ce qui reste à construire : installation en un clic, paiement, mise à jour silencieuse signée).

## Logo et icônes
Le logo (faon + « FONI ») est `assets-src/foni-logo.jpg`. `python3 tools/make_brand.py` en fabrique l'icône de l'appli (`build/icon.icns` Mac, `build/icon.ico` Windows), l'icône de la barre de menu / zone de notification, le favicon du site et les images `shared/foni-mark.png` / `foni-logo.png`. L'icône utilise le faon seul sur carré blanc (le mot « FONI » serait illisible à 16 px).

## Lancer

```bash
npm install
npm start              # l'appli (synchronise d'abord shared/ et packs/ vers app/ et site/)
npm run site           # le site sur http://localhost:8080
npm test               # tests du catalogue + simulation longue du comportement
```

Tests supplémentaires (écran virtuel requis pour Electron) : `node test/electron-smoke.js`, `node test/site-shot.js /tmp/site`.

## Héberger le site

`site/` est un site **statique** (aucun serveur nécessaire) : dépose le dossier tel quel sur n'importe quel hébergement (Netlify, Vercel, GitHub Pages, OVH, etc.).
Avant : `npm run sync` (copie `shared/` et `packs/` dans `site/` — ≈ 55 Mo de packs). Le site charge les packs en HTTP : active la compression et le cache sur `/packs/`.

## Faire les téléchargements

```bash
npm run build:mac      # sur un Mac    → dist/FONI-….dmg
npm run build:win      # sur Windows  → dist/FONI Setup ….exe
```

Ou sans Mac ni PC : pousse le dépôt sur GitHub, crée un tag `v1.0.0` — le workflow `.github/workflows/release.yml` construit les deux versions et les joint à la *Release*. Mets ensuite les liens dans `site/config.js` (`downloads.macArm`, `macIntel`, `windows`) ; tant qu'un lien est vide, le bouton affiche « bientôt ».

**À savoir avant de publier**
- Les installateurs ne sont **pas signés** : macOS (Gatekeeper) et Windows (SmartScreen) afficheront un avertissement. Pour l'éviter : certificat Apple Developer (+ notarisation) et certificat de signature de code Windows ; le workflow lit `CSC_LINK` / `CSC_KEY_PASSWORD` s'ils sont définis.
- L'appli n'a **pas été testée sur un vrai Mac ni un vrai Windows** : les tests tournent sous Linux (Electron sous écran virtuel). Fais un essai sur les deux avant de communiquer.
- « Impossible de quitter autrement que par Désactiver » : l'appli refuse la fermeture normale, mais le Moniteur d'activité (macOS) / Gestionnaire des tâches (Windows) peuvent toujours tuer le processus — aucune appli ne peut l'empêcher.
- Les vidéos sources (stock / IA) : vérifie que leur licence autorise l'usage commercial et la redistribution d'images dérivées.

## Activer le chiot (plus tard)

1. Fabriquer les packs `golden-<pelage>-puppy` (même pipeline, voir `docs/PACKS-REEL.md`).
2. Les ajouter à la liste dans `packs/index.js`.
3. Ajouter `'puppy'` (et `'grow'`) à `AGES_READY` dans `shared/catalog.js` : les boutons se réactivent d'eux-mêmes.

## Organisation

```
shared/    cerveau (brain), scène, moteur de sprites, catalogue, configurateur (copiés dans app/ et site/ par `npm run sync`)
packs/     pack « Réel » v2 généré (golden-caramel-adult, un seul chien) + index.js
app/       Electron : main.js, panneau, overlay
site/      site statique
tools/     fabrication des packs (ingest.py, compose.py, ingest_lib.py, chroma.py, prep/)
test/      tests
docs/      PACKS-REEL.md
```


## Deux styles de chien
- **Réel** : le golden filmé (packs d'images, `packs/golden-caramel-adult`).
- **Animé** : « Toutou », un petit chien tout rond dessiné en vectoriel (`shared/dog-renderer.js`, fonction `toonDraw`), avec 7 pelages (`BREEDS[toon]` dans `shared/catalog.js`) et des expressions du visage (`toonMood` : yeux brillants, bouche « o », langue, joues roses, sourcils…). Même cerveau, mêmes animations. Le style se change dans le configurateur (site) et dans le panneau de l'appli.
