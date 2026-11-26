#!/usr/bin/env python3
"""Clips dérivés des clips maîtres v2 (aucune nouvelle vidéo) : lie_up = « couché éveillé → debout » = la fin de `wake` (à partir du moment où la tête se lève)."""
import os, numpy as np
D = os.path.join(os.path.dirname(__file__), '..', 'build', 'masters', 'v2', 'adult')
d = np.load(os.path.join(D, 'wake.npz')); out = {k: d[k] for k in d.files}; out['frames'] = d['frames'][8:]
np.savez_compressed(os.path.join(D, 'lie_up.npz'), **out); print('lie_up', len(out['frames']), 'images')

# walk_stop : on ne garde que la fin de la marche + le freinage ; profil de vitesse au sol (mesuré sur les pattes d'appui : ≈160 px/s puis freinage en ~0,8 s)
import shutil
raw = os.path.join(D, '..', 'raw'); os.makedirs(raw, exist_ok=True)
src = os.path.join(raw, 'walk_stop.npz')
if not os.path.exists(src): shutil.copy(os.path.join(D, 'walk_stop.npz'), src)
d = np.load(src); out = {k: d[k] for k in d.files}; fr = d['frames'][50:]; out['frames'] = fr; n = len(fr)
v = np.zeros(n); V0 = 160.0
for i in range(n):
    if i < 20: v[i] = V0
    elif i < 42: u = (i - 20) / 22.0; v[i] = V0 * (1 - u * u * (3 - 2 * u))
out['travel'] = np.cumsum(v) / 24.0; out['gspeed'] = V0
np.savez_compressed(os.path.join(D, 'walk_stop.npz'), **out); print('walk_stop', n, 'images, glisse de', round(float(out['travel'][-1])), 'px')

# eat / drink : une vidéo = « il s'approche, baisse la tête, mange/boit, relève la tête » → 3 clips : <n>_down (debout → tête au sol), <n> (boucle), <n>_up (tête au sol → debout)
import sys; sys.path.insert(0, os.path.dirname(__file__)); import ingest_lib as L
def split3(name, down, region, up, lens=(26, 72)):
    d = np.load(os.path.join(D, name + '_full.npz')); fr = d['frames']; base = {k: d[k] for k in d.files if k not in ('frames', 'gspeed', 'trk_x', 'travel')}
    sg = [L.signature(f) for f in fr]; a, b = region; best = None
    for i in range(a, b - lens[0]):
        for j in range(i + lens[0], min(b, i + lens[1])):
            s = L.frame_dist(sg[i], sg[j]) + 0.7 * L.frame_dist(sg[i + 1], sg[j + 1]) + 0.7 * L.frame_dist(sg[i - 1], sg[j - 1]) - 0.0004 * (j - i)
            if best is None or s < best[0]: best = (s, i, j)
    _, i, j = best
    for nm, sl in ((name + '_down', slice(*down)), (name, slice(i, j)), (name + '_up', slice(*up))):
        out = dict(base); out['frames'] = fr[sl]; np.savez_compressed(os.path.join(D, nm + '.npz'), **out); print(nm, len(out['frames']), 'images', sl)
split3('eat', (22, 66), (66, 170), (172, 241), lens=(38, 80))
split3('drink', (18, 62), (62, 132), (134, 193), lens=(38, 70))

# pickup : on s'arrête quand la tête est relevée avec la balle (la suite = walk_carry) ; la balle quitte le sol à l'image 49
src = os.path.join(raw, 'pickup.npz')
if not os.path.exists(src): shutil.copy(os.path.join(D, 'pickup.npz'), src)
d = np.load(src); out = {k: d[k] for k in d.files}; out['frames'] = d['frames'][:64]
np.savez_compressed(os.path.join(D, 'pickup.npz'), **out); print('pickup', len(out['frames']), 'images')
# drop (poser la balle) = le ramassage à l'envers : la tête descend avec la balle, il la lâche à l'image 14 (= 63-49), se redresse
out2 = dict(out); out2['frames'] = out['frames'][::-1].copy(); np.savez_compressed(os.path.join(D, 'drop.npz'), **out2); print('drop', len(out2['frames']), 'images')

# bark : 1er aboiement (museau entier) bouclé : tête qui monte, gueule ouverte, retour ; on cherche la meilleure couture (début 10-18, fin 32-46)
import cv2
d = np.load(os.path.join(D, 'bark_full.npz')); fr = d['frames']; sg = [L.signature(f) for f in fr]; best = None
for i in range(10, 19):
    for j in range(i + 24, 47):
        s = L.frame_dist(sg[i], sg[j]) + 0.7 * (L.frame_dist(sg[i + 1], sg[j + 1]) + L.frame_dist(sg[i - 1], sg[j - 1]))
        if best is None or s < best[0]: best = (s, i, j)
_, i, j = best; out = {k: d[k] for k in d.files if k not in ('frames', 'gspeed', 'trk_x', 'travel')}; seg = [f.copy() for f in fr[i:j]]
# petite marque blanche (▶ incrusté) sur le corps : retouchée
for f in seg:
    rgb = f[..., :3]; mn = rgb.min(2); white = ((mn > 214) & (f[..., 3] > 200)).astype(np.uint8)
    n, lab, st, _ = cv2.connectedComponentsWithStats(white, 8); m = np.zeros_like(white)
    for k in range(1, n):
        if st[k, cv2.CC_STAT_AREA] < 90: m[lab == k] = 1
    if m.any(): f[..., :3] = cv2.inpaint(np.ascontiguousarray(rgb), cv2.dilate(m, np.ones((5, 5), np.uint8)) * 255, 4, cv2.INPAINT_TELEA)
out['frames'] = np.array(seg); np.savez_compressed(os.path.join(D, 'bark.npz'), **out); print('bark', len(seg), 'images', i, j, 'couture', round(best[0], 3))

# play_bow : la vidéo est au ralenti → lecture accélérée (×1,5)
d = np.load(os.path.join(D, 'play_bow.npz')); out = {k: d[k] for k in d.files}; out['fps'] = np.array(36.0)
np.savez_compressed(os.path.join(D, 'play_bow.npz'), **out); print('play_bow fps 36')

# shake : vidéo au ralenti → lecture ×1,7
d = np.load(os.path.join(D, 'shake.npz')); out = {k: d[k] for k in d.files}; out['fps'] = np.array(40.0)
np.savez_compressed(os.path.join(D, 'shake.npz'), **out); print('shake fps 40')

# lie_down_c : retire la bande verticale (bord du décor de studio, à droite) restée accolée au museau : tout ce qui dépasse à droite du corps plein
import cv2
d = np.load(os.path.join(D, 'lie_down_c.npz')); out = {k: d[k] for k in d.files}; fr = d['frames'].copy(); nrm = 0
for f in fr:
    body = cv2.morphologyEx((f[..., 3] > 128).astype(np.uint8), cv2.MORPH_OPEN, np.ones((9, 9), np.uint8))
    if not body.any(): continue
    xb = int(np.where(body.any(0))[0].max())
    if (f[:, xb + 4:, 3] > 0).any(): f[:, xb + 4:, 3] = 0; nrm += 1
out['frames'] = fr; np.savez_compressed(os.path.join(D, 'lie_down_c.npz'), **out); print('lie_down_c : bande retirée sur', nrm, 'images')

# turn_walk_c : demi-tour en marchant (vidéo « demi-tour ») : de la marche vers la droite (image 52) jusqu'à la marche vers la gauche (image 134)
src = os.path.join(raw, 'turn_walk_c.npz')
if not os.path.exists(src) and os.path.exists(os.path.join(D, 'turn_walk_c.npz')): shutil.copy(os.path.join(D, 'turn_walk_c.npz'), src)
d = np.load(src); out = {k: d[k] for k in d.files if k not in ('travel',)}; out['frames'] = d['frames'][52:134]
np.savez_compressed(os.path.join(D, 'turn_walk_c.npz'), **out); print('turn_walk_c', len(out['frames']), 'images')

# vue de face (vidéo « assis puis levé » de face) → front_stand (boucle), front_sit_down, front_sit (boucle), front_get_up
def loopsplit(d, a, b, lens):
    fr = d['frames']; sg = [L.signature(f) for f in fr]; best = None
    for i in range(a, b - lens[0]):
        for j in range(i + lens[0], min(b, i + lens[1])):
            s = L.frame_dist(sg[i], sg[j]) + 0.7 * (L.frame_dist(sg[i + 1], sg[j + 1]) + L.frame_dist(sg[i - 1], sg[j - 1])) - 0.0004 * (j - i)
            if best is None or s < best[0]: best = (s, i, j)
    return best
d = np.load(os.path.join(D, 'front_full.npz')); base = {k: d[k] for k in d.files if k not in ('frames', 'gspeed', 'trk_x', 'travel')}; fr = d['frames']
def save(nm, frames):
    o = dict(base); o['frames'] = frames; np.savez_compressed(os.path.join(D, nm + '.npz'), **o); print(nm, len(frames), 'images')
b1 = loopsplit(d, 2, 20, (10, 18)); save('front_stand', fr[b1[1]:b1[2]]); print('  couture front_stand', round(b1[0], 3))
save('front_sit_down', fr[14:46])
b2 = loopsplit(d, 46, 74, (18, 28)); save('front_sit', fr[b2[1]:b2[2]]); print('  couture front_sit', round(b2[0], 3))
save('front_get_up', fr[72:104])

# demi-tour de face ↔ profil (même vidéo : le chien de face se tourne vers la droite) ; l'aller (profil → face) = la même séquence à l'envers
if os.path.exists(os.path.join(D, 'front_turn_full.npz')):
    dt = np.load(os.path.join(D, 'front_turn_full.npz')); b0 = {k: dt[k] for k in dt.files if k not in ('frames', 'gspeed', 'trk_x', 'travel')}; ft = dt['frames'][10:82]
    b0['kind'] = np.array('side')                                                              # le profil est à la fin : le moteur retourne le clip selon la direction du chien
    o = dict(b0); o['frames'] = ft; np.savez_compressed(os.path.join(D, 'front_to_side.npz'), **o)
    o = dict(b0); o['frames'] = ft[::-1].copy(); np.savez_compressed(os.path.join(D, 'side_to_front.npz'), **o); print('front_to_side / side_to_front', len(ft), 'images')
# aboiement assis de face : boucle sur la partie assise (images 50-150)
if os.path.exists(os.path.join(D, 'front_bark_full.npz')):
    d = np.load(os.path.join(D, 'front_bark_full.npz')); b = loopsplit(d, 50, 148, (26, 66)); base = {k: d[k] for k in d.files if k not in ('frames', 'gspeed', 'trk_x', 'travel')}
    o = dict(base); o['frames'] = d['frames'][b[1]:b[2]]; np.savez_compressed(os.path.join(D, 'front_bark.npz'), **o); print('front_bark', b[2] - b[1], 'images couture', round(b[0], 3))
