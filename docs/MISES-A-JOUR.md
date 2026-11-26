# Envoyer des nouveautés et des mises à jour quand tu veux

## Ce qui marche déjà : le canal « Nouveautés »

L'appli lit un petit fichier `store.json` **hébergé avec ton site** (au lancement, toutes les 6 h, et au clic sur « Vérifier » dans la carte *Nouveautés* du panneau). Pour envoyer une annonce : tu modifies ce fichier sur ton hébergement — personne n'a rien à réinstaller.

1. Avant de construire l'appli, mets l'adresse du fichier dans `package.json` : `"foni": { "storeUrl": "https://ton-site.fr/shared/store.json" }` (le fichier source est `shared/store.json` ; `npm run sync` le copie dans `site/shared/`, donc il part avec le site). Sans adresse, l'appli affiche la liste incluse (« Bientôt… »).
2. Format (schéma 1) :

```json
{ "schema": 1, "updated": "2026-12-01",
  "app":   { "latest": "1.1.0", "url": "https://ton-site.fr/telecharger", "notes": "Nouveaux paniers." },
  "items": [ { "id": "panier-velours", "kind": "object", "name": "Panier velours", "text": "Un panier doux.",
               "status": "free", "price": "", "url": "https://ton-site.fr/extras/panier-velours", "new": true } ] }
```

- `kind` : `object` (panier, gamelle, jouet), `coat` (pelage), `animal`, `other`. `status` : `free` (badge *Gratuit*, bouton *Obtenir*), `paid` (badge avec `price`, bouton *Découvrir*), `soon` (badge *Bientôt*).
- `app.latest` plus récent que la version installée → bandeau « Nouvelle version disponible » + bouton *Télécharger* (ouvre `app.url`).
- Sécurité : seules les adresses `https://` sont gardées, les textes sont nettoyés et bornés, au plus 60 éléments. Hors ligne, la dernière liste reçue (cache) est affichée.

## Ce qui n'est PAS encore fait (honnêtement)

- **Installer** un extra directement depuis l'appli : aujourd'hui le bouton ouvre la page de l'extra (téléchargement / achat sur ton site). L'installation en un clic demande un chargeur de « paquets d'extras » (téléchargement, vérification de signature, rechargement du catalogue) — à construire avec le premier vrai extra.
- **Paiement** : rien n’est encodé (ni compte, ni licence). Pour du payant : un prestataire (Stripe, Lemon Squeezy, Paddle…) + une clé de licence vérifiée par l'appli.
- **Mise à jour automatique de l'appli** (silencieuse) : elle demande des installateurs **signés** (certificat Apple Developer + certificat Windows) puis `electron-updater` ; sans signature, macOS et Windows bloquent ou avertissent. En attendant, le bandeau renvoie vers la page de téléchargement.

## Comment ajouter un contenu (aujourd'hui, dans le code)

- Nouveau panier / gamelle / jouet : une entrée dans `BASKETS` / `BOWLS` / `TOYS` de `shared/catalog.js` (+ son dessin dans `shared/scene.js`) → il apparaît tout seul dans les vignettes du panneau et du site. Nouveau pelage : une couleur dans `BREEDS` + un pack (`tools/compose.py`, voir `docs/PACKS-REEL.md`). Autre animal : nouvelle entrée de `BREEDS` + ses packs + ses états dans `shared/brain.js`.
- Livraison : publie une nouvelle version de l'appli (le contenu code est dans l'appli) et annonce-la via `app.latest`. Le but du futur chargeur d'extras est de pouvoir livrer ces contenus **sans** nouvelle version.


## Nom, style et changement d'esthétique
- Premier lancement de l'appli : le panneau demande d'abord le **nom** du chien (le bouton « Faire apparaître » reste grisé tant qu'il n'est pas écrit) et le **style** (golden réaliste ou petit chien animé + pelage).
- À tout moment : panneau → « Son nom et son style » → choisir → « Appliquer les modifications », ou barre de menus → « Style de <nom> » (changement immédiat).
