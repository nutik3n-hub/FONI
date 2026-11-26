#!/usr/bin/env python3
"""Passe finale de lumière : ramène la couleur moyenne du pelage de CHAQUE image de CHAQUE clip maître v2 sur la référence (2 itérations : le poids « pelage » dépend lui-même de la couleur).
Lissage temporel pour ne pas clignoter ; textures et contrastes conservés (décalage de couleur seulement)."""
import os, sys, glob, numpy as np
sys.path.insert(0, os.path.dirname(__file__)); import newdog as N
D = N.OUT
for p in sorted(glob.glob(os.path.join(D, '*.npz'))):
    n = os.path.basename(p)[:-4]
    if n.endswith('_full') or n.startswith('stand'): continue
    d = np.load(p, allow_pickle=True); out = {k: d[k] for k in d.files}; fr = [f.copy() for f in d['frames']]
    for it in range(2): fr, st = N.normalize_fur(fr)
    out['frames'] = np.array(fr); np.savez_compressed(p, **out); print(f'{n:16s} L {st[:,0].min():6.1f}-{st[:,0].max():6.1f} (avant dernière passe)')
