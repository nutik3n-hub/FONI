# Publier FONI : hébergement recommandé

## Choix : Cloudflare Pages (le site) + GitHub Releases (les installateurs)

| Besoin | Solution | Pourquoi |
|---|---|---|
| Site (configurateur, aperçu du chien) | **Cloudflare Pages**, offre gratuite | Site statique, bande passante des fichiers statiques non facturée, nom de domaine perso, usage commercial permis. Limites gratuites : 20 000 fichiers par site, 25 MiB par fichier — notre `site/` fait ≈ 4 300 fichiers / 78 Mo, aucun fichier > 20 Mo : ça passe. |
| Téléchargement `.dmg` / `.exe` (≈ 100 Mo chacun) | **GitHub Releases** (le workflow `.github/workflows/release.yml` les construit et les publie) | Les installateurs dépassent 25 MiB (limite Cloudflare Pages) ; une Release accepte de gros fichiers gratuitement. |
| Nouveautés / mises à jour (`store.json`) | Dans le site (Cloudflare Pages) | Tu modifies le fichier, tu redéploies : l'appli le lit. |
| Plus tard : extras payants, licences | Cloudflare Pages Functions / Workers + un prestataire de paiement (Stripe, Lemon Squeezy…) | Même compte, pas de serveur à gérer. |

À éviter pour ce projet : **Vercel (offre Hobby)**, réservée à l'usage personnel non commercial — gênant dès que tu vends des extras ; **GitHub Pages**, limité en taille et peu adapté à un produit commercial.

## Marche à suivre

1. `npm install` puis `npm run sync` (copie `shared/` et `packs/` dans `site/`).
2. Crée un compte Cloudflare → *Workers & Pages* → *Pages* → « Upload assets » (ou connecte le dépôt GitHub) → dépose le dossier **`site/`** → tu obtiens une adresse `xxx.pages.dev` ; ajoute ton nom de domaine dans *Custom domains*.
3. Dans `site/_headers` (à créer), active le cache long sur `/packs/*` : `Cache-Control: public, max-age=31536000, immutable`.
4. Pousse le code sur GitHub, puis crée un tag `v1.0.0` : le workflow construit le `.dmg` (Mac) et le `.exe` (Windows) et les met dans une Release. Copie leurs adresses dans `site/config.js` (`macArm`, `macIntel`, `windows`), redéploie le site.
5. Dans `package.json`, mets `"foni": { "storeUrl": "https://ton-domaine/shared/store.json" }` **avant** de construire l'appli (pour que les Nouveautés et l'annonce de mises à jour fonctionnent).
6. Teste le parcours complet : site → créer le chien → télécharger → installer → « Faire apparaître » → changer un objet → « Appliquer les modifications ».

La signature des installateurs viendra plus tard (avertissements « développeur non identifié » d'ici là).
