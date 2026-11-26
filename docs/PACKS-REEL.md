# Packs « Réel » : comment les vrais goldens sont fabriqués

Le chien « Réel » est un **pack** par pelage (`packs/golden-caramel-adult/`) : un dossier d'images WebP par clip + `manifest.js`. Les 3 pelages sortent **du même film** : le pelage est recoloré (espace LAB) en gardant ombres, reflets et texture, donc toutes les animations existent dans les 3 couleurs.

## Chaîne de fabrication

```
vidéo (fond vert) ──► tools/prep/*.py : décodage + détourage image par image (tools/chroma.py) ─► /tmp/work/*_keyed.npy
                 ──► tools/ingest.py <clip> : nettoyage, retrait des objets, queue complète, échelle, boucle ─► build/masters/adult/<clip>.npz
                 ──► tools/compose.py adult : recoloration ×3, WebP, manifest.js ─► packs/
                 ──► npm run sync : copie dans app/ et site/
```

Les scripts de `tools/prep/` écrivent des caches dans `/tmp/work` (perdus au redémarrage de la machine : relancer le script du clip). Les vidéos sont lues dans `/mnt/user-data/uploads/` (chemins dans `tools/ingest.py` et `tools/prep/`).

## Règles appliquées à chaque clip

- **Même taille** pour tous les clips : le garrot fait 230 px (`FINAL_WITHERS`) ; l'échelle est calée sur la hauteur du dos de la marche de référence.
- **Vitesse normale** : si une vidéo est au ralenti, elle est ré-échantillonnée (`speed`) ; une allure trop lente est accélérée (course = trot ×1,9, légèrement penchée).
- **Objets retirés** : gamelle, croquettes, collier, tapis/lit, balle rouge, portillon… Le moteur redessine ensuite l'objet **choisi par l'utilisateur** (autre gamelle, os, balle d'une autre couleur) à la bonne place.
- **Queue toujours complète** : si la queue est coupée par le bord de l'image ou absente, l'originale est effacée et remplacée par une queue entière prise sur la marche, qui se balance (`_tail_sprite`).
- **Boucles sans couture** : la boucle est choisie là où la 1re et la dernière image se ressemblent le plus ; fondu limité à la queue/croupe (pas de pattes fantômes).
- **Demi-tour** : un seul film (marche vers la droite → repart vers la gauche), retourné à l'exécution pour l'autre sens.

## Clips des packs adultes

| Clip | Contenu | Source |
|---|---|---|
| `walk`, `stand`, `stand_real` | marche en boucle ; debout (respiration) ; debout réel | AdobeStock / ingest `walk`, `stand` |
| `trot`, `run` | trot (boucle 14 i.) ; course = trot accéléré ×1,9 | 968e2de2 |
| `turn` | demi-tour en marchant (73 i., retourné à l'exécution) | 94c1a5b7 |
| `sit_down`, `sit`, `get_up` | s'assoit, assis, se relève (profil) | d89aba17 / 7618dba0 |
| `front_sit_down`, `front_sit`, `front_get_up`, `front_stand` | idem de face + debout de face | idem |
| `happy_sit`, `sit_pant` | assis content, assis qui halète | balle 2 / 08fd2eba |
| `lie_down`, `lie`, `lie_up` | se couche (sphinx, de face), couché, se relève | 08fd2eba |
| `down`, `sleep` | couché de profil ; dort sur le flanc (panier) | ced393f6 |
| `roll` | se roule par terre (montage de 2 vidéos, 118 i.) | f5d716f1 + db510c60 |
| `eat`, `drink` | mange / boit (gamelle retirée) | 135ad6e6 / e9ae4747 |
| `walk_b`, `front_stand_wag`, `front_bark` | 2e marche, debout de face qui remue la queue, aboiement assis de face | vidéos ajoutées |
| `bed_enter`, `sleep_b` | monte dans le panier ; dort dans le panier (variante) — fond du panier détouré | vidéo panier |
| `pet_in`, `pet`, `pet_out` | reçoit une caresse : arrivée, boucle, sortie (la main et les cœurs sont dessinés par la scène : `shared/fx/`) | vidéo caresse |
| `bark_up`, `pant_stand` | aboie en se dressant (joie) ; halète debout | vidéos ajoutées |
| `pickup` | renifle la balle, la saisit, relève la tête | 7efdaf1a |
| `walk_carry` | marche en portant l'objet (balle retirée) | 7efdaf1a |

### Objets portés / jouets
`pickup` et `walk_carry` portent dans le manifeste `mouths` : la position de la balle d'origine, **image par image**. Le moteur y dessine le jouet choisi (`sprite-dog.js` → `geom.mouth`). Pour `walk`, `trot`, `run`, `mouths` = pointe du museau image par image. Pour `pickup`, `grab` = image où la balle quitte le sol : le jouet reste au sol jusque-là, puis suit la gueule.

## Réglages à connaître

- `tools/compose.py` → `SPEED` : vitesse d'appui au sol (px/s) de chaque allure — c'est elle qui évite que les pattes glissent. `CLIP_GS` : vitesse propre de `walk_carry`. Mesurées avec `_ground_speed` (ingest.py) puis ramenées à l'échelle de la marche ; à ajuster à l'œil si un pied « patine ».
- `tools/compose.py` → `LOOP_FALSE` : clips joués une seule fois (roll, sit_down, get_up, turn, pickup…).
- `shared/sprite-dog.js` → `CHAIN` : ordre de repli quand un clip manque (ex. `run → trot → walk`). Un pack incomplet fonctionne quand même.

## Ajouter une vidéo / un clip

1. Détourer : adapter un script de `tools/prep/` (décodage `L.decode`, détourage `chroma.key`) → cache `.npy`.
2. Écrire `make_<clip>` dans `tools/ingest.py` (copier le clip le plus proche) et l'ajouter à la fin du fichier.
3. `python3 tools/ingest.py adult <clip>` puis regarder `build/masters/adult/<clip>_preview.png`.
4. `python3 tools/compose.py adult` (ne pas lancer `npm run sync` en même temps), puis `npm run sync`.
5. Si le clip a besoin d'un comportement : `chooseClip` / `transitionFor` dans `shared/sprite-dog.js`, états dans `shared/brain.js`.
6. Contrôle visuel : `node test/shot2.js out.png "look=real&pack=../packs/golden-caramel-adult&packbase=../packs/&color=caramel&mode=chew@0.2&shots=2,4,6&w=800&h=300&cols=3"`.

## Ce qui manque encore

- **Chiot** (caramel) et chiot qui grandit : pas de vidéos → `AGES_READY=['adult']` dans `shared/catalog.js`.
- `bed_enter` : franges de poils un peu irrégulières ; `bark_up` : léger liseré olive sur les pattes. Pas de vidéo de saut : la réaction « saut » est un bond calculé.
- Vraie course au galop (la « course » actuelle est un trot rapide), saut/attrape de la balle en l'air.
- Lâcher la balle : la physique du jouet est simulée (pas de clip dédié).
- Regard vers l'utilisateur : la fin de la vidéo 7efdaf1a (tête tournée vers la caméra) n'est pas encore extraite.

## Un seul chien, partout (`tools/unify_dog.py`)

Les vidéos d'origine montrent **plusieurs chiens différents** (corpulence, tête, oreilles, longueur du poil) : en les enchaînant, le chien « change » d'une animation à l'autre. Le pack publié ne garde donc que les clips du **même chien** (celui de `stand_real`, `sit`, `pet`, `eat`…). `tools/unify_dog.py` fabrique ce pack :

```
python3 tools/compose.py adult                                   # tous les clips (pack complet)
python3 tools/unify_dog.py packs/golden-caramel-adult /tmp/out/golden-caramel-adult   # ne garde que le bon chien, puis remplace packs/…
```

- `KEEP` : clips conservés ; `ALIAS` : un clip du bon chien sert de « walk », « trot » (×1,5) et « run » (×2,05) ; `stand` = `stand_real`.
- Retirés (autres chiens ou détourage abîmé) : stand, walk, walk_b, trot, run, down, bed_enter, sleep_b, bark_up, pant_stand, front_stand(+wag). Le demi-tour (`turn`) est conservé ; `dog.flip` (pivot rapide) ne sert que s'il manque.
- **Pour de nouvelles vidéos : les générer avec le MÊME chien** (même image de départ, même lumière), les ajouter via `tools/ingest.py`, puis les ajouter à `KEEP`.

## Chargement et fluidité

Le moteur ne joue **jamais** un clip dont toutes les images ne sont pas arrivées (`clipReady`) : sinon, sur Internet, le chien est coupé ou saute les transitions. Les images arrivent par ordre de priorité (debout, marche, s'asseoir, se coucher…) ; le chien apparaît dès ses premières images (« … arrive »). `node test/loadtest.js` simule une connexion lente.

## Pas de collier, pas de bandana
Ces options sont retirées. Les clips d'origine où un collier / un bandana apparaissait (walk, stand, walk_b, trot, run) sont retouchés par `python3 tools/remove_collar.py packs/golden-caramel-adult` (à relancer après chaque `compose.py`). De nouvelles vidéos doivent être tournées **sans collier** (voir `docs/VIDEOS-A-FAIRE.md`).

## Pack v2 (nouveau chien, un seul chien partout) — état et reconstruction

Pack `packs/golden-caramel-adult/` généré par la chaîne **v2** (`tools/newdog.py` + `tools/derive_v2.py` + `tools/lightfix.py` + `tools/edgefix.py` + `COMPOSE_V2=1 python3 tools/compose.py`). Rejouer toute la chaîne : `tools/newdog_all.sh` (l'ordre compte : maîtres → derive → lumière → bords → compose).

**Clips présents** : stand, stand_b, stand_c, walk, walk_b, walk_carry, trot, run, sniff, walk_stop, turn_stand, turn_walk, turn_walk_c, sit_down(_b), sit, get_up, lie_down(_b/_c), lie, lie_up, lie_to_sleep, sleep(_c), wake, eat(+_down/_up), drink(+_down/_up), pet, pet_sit, pickup, **drop** (= pickup joué à l'envers : la balle est lâchée à l'image 14, `release` dans le manifeste), bark, play_bow, shake, et la vue de face : front_stand, front_sit_down, front_sit, front_get_up, front_to_side, side_to_front, front_bark.

**Traitements communs** : échelle calibrée sur la surface du corps (même taille partout), pelage ramené image par image sur la même couleur (`lightfix.py`), bouts de queue coupés par le bord de la vidéo d'origine adoucis (`edgefix.py`), balle verte effacée (`BALL=1`), pattes conservées quand la tête est basse (`FLOORFIX=1`).

**Absents de cette version** (le moteur retombe sur un clip voisin) : `joy` (la vidéo coupe les pattes arrière), `bed_enter` / `sleep_b` (détourage chien/panier pas assez fiable : le chien se couche dans le panier avec `lie_down`), `roll`, `stretch`, `pant`, `happy_sit`.
