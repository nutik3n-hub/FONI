#!/usr/bin/env python3
"""Bout de queue coupé net par le bord de la vidéo d'origine : fondu doux (14 px) là où le chien touche le bord de l'image. Marqué 'edgefix' pour ne jamais être appliqué deux fois."""
import os, sys, glob, numpy as np
sys.path.insert(0, os.path.dirname(__file__)); import newdog as N
R = 16
def sm(x): x = np.clip(x, 0, 1); return x * x * (3 - 2 * x)
for p in sorted(glob.glob(os.path.join(N.OUT, '*.npz'))):
    n = os.path.basename(p)[:-4]
    if n.endswith('_full'): continue
    d = np.load(p, allow_pickle=True)
    if 'edgefix' in d.files: continue
    fr = d['frames'].copy(); H, W = fr.shape[1:3]; cnt = 0
    for f in fr:
        a = f[..., 3]
        for side in ('L', 'T', 'R'):
            line = {'L': a[:, 0], 'T': a[0, :], 'R': a[:, -1]}[side] > 40
            if line.sum() < 3: continue
            idx = np.nonzero(line)[0]; lo, hi = max(0, idx.min() - 8), idx.max() + 9
            ramp = sm((np.arange(R) + 0.5) / R)
            if side == 'L': f[lo:hi, :R, 3] = (f[lo:hi, :R, 3] * ramp[None, :]).astype(np.uint8)
            if side == 'R': f[lo:hi, W - R:, 3] = (f[lo:hi, W - R:, 3] * ramp[::-1][None, :]).astype(np.uint8)
            if side == 'T': f[:R, lo:hi, 3] = (f[:R, lo:hi, 3] * ramp[:, None]).astype(np.uint8)
            cnt += 1
    if cnt:
        out = {k: d[k] for k in d.files}; out['frames'] = fr; out['edgefix'] = np.array(1); np.savez_compressed(p, **out); print(f'{n:15s} {cnt} bords adoucis')
