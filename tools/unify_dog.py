#!/usr/bin/env python3
"""Rend le chien « Réel » cohérent : garde uniquement les clips qui montrent LE MÊME chien (celui de stand_real / sit / pet…),
les autres vidéos montrent d'autres chiens (corpulence, tête, oreilles différentes) et le chien « change » d'une animation à l'autre.

  python3 tools/unify_dog.py <dossier_pack_source> <dossier_pack_sortie>

- les clips de la liste KEEP sont repris tels quels ;
- ALIAS : un clip du bon chien joue le rôle d'un autre (ex. walk_carry sert de « walk », accéléré pour trot/run) — `src` = dossier d'images à lire ;
- tout le reste est retiré (manifeste ET images).
Quand de nouvelles vidéos du MÊME chien arrivent : les ajouter à KEEP (ou retirer l'alias correspondant) et relancer."""
import json, os, shutil, sys

KEEP = ['stand_real', 'sit', 'sit_down', 'get_up', 'happy_sit', 'sit_pant', 'lie_down', 'lie', 'lie_up', 'sleep',
        'eat', 'drink', 'pickup', 'pet_in', 'pet', 'pet_out', 'roll', 'front_sit', 'front_sit_down', 'front_get_up', 'front_bark', 'walk_carry', 'turn']
# nouveau nom -> (clip source, facteur de vitesse de marche : multiplie la vitesse d'appui au sol pour trot / course)
ALIAS = {'stand': ('stand_real', None), 'walk': ('walk_carry', None), 'trot': ('walk_carry', 1.5), 'run': ('walk_carry', 2.05)}

src, dst = sys.argv[1], sys.argv[2]
s = open(os.path.join(src, 'manifest.js'), encoding='utf-8').read()
a = s.index('register(') + len('register('); b = s.rindex(')')
head, pack, tail = s[:a], json.loads(s[a:b]), s[b:]
clips = {}
for k in KEEP:
    if k in pack['clips']: clips[k] = pack['clips'][k]
for new, (old, f) in ALIAS.items():
    c = dict(pack['clips'][old]); c['src'] = old
    if new == 'walk': c['gs'] = c.get('gs') or pack['speed']['walk']
    clips[new] = c
    if f: c['gs'] = pack['clips']['walk_carry'].get('gs', 160)
gs = pack['clips']['walk_carry'].get('gs', 160)
pack['speed'] = {'walk': gs, 'trot': round(gs * 1.5), 'run': round(gs * 2.05)}
pack['clips'] = clips
os.makedirs(dst, exist_ok=True)
for k in set(c.get('src', k) for k, c in clips.items()):
    d = os.path.join(dst, k)
    if os.path.exists(d): shutil.rmtree(d)
    shutil.copytree(os.path.join(src, k), d)
open(os.path.join(dst, 'manifest.js'), 'w', encoding='utf-8').write(head + json.dumps(pack) + tail)
print('clips :', ', '.join(sorted(clips)))
