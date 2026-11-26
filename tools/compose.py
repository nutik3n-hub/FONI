#!/usr/bin/env python3
"""Étape 2 : à partir des clips maîtres (build/masters/<age>/), fabrique les packs des 3 robes (caramel, blanc crème, marron).
  python3 tools/compose.py adult            → packs/golden-caramel-adult, golden-white-adult, golden-brown-adult
Chaque clip est recoloré depuis la couleur de SA source vers la robe visée (même moyenne LAB que les autres clips → même chien partout)."""
import os, sys, json, glob, shutil, numpy as np, cv2
from PIL import Image
sys.path.insert(0, os.path.dirname(__file__))
import ingest_lib as L

ROOT = os.path.join(os.path.dirname(__file__), '..')
MASTERS = os.path.join(ROOT, 'build', 'masters', 'v2') if os.environ.get('COMPOSE_V2') else os.path.join(ROOT, 'build', 'masters')
SUFFIX = ''
V2 = bool(os.environ.get('COMPOSE_V2'))
PACKS = os.path.join(ROOT, 'packs')
COATS = ['caramel']                      # d'autres pelages : ajouter ici (white, brown…) et relancer compose.py
LOOP_FALSE = {'drop', 'front_to_side', 'side_to_front', 'turn_walk_c', 'lie_down_c', 'shake', 'play_bow', 'eat_down', 'eat_up', 'drink_down', 'drink_up', 'walk_stop', 'turn_walk', 'turn_stand', 'sit_down_b', 'lie_to_sleep', 'lie_down_b', 'wake', 'lie_to_sit', 'front_get_up', 'front_sit_down', 'lie_up', 'pet_in', 'pet_out', 'pickup', 'roll', 'bed_enter', 'sit_down', 'lie_down', 'get_up', 'stretch', 'turn', 'bark', 'pickup', 'drink_end', 'eat_end'}
SPEED = {'adult': ({'walk': 156, 'trot': 290, 'run': 200} if os.environ.get('COMPOSE_V2') else {'walk': 215, 'trot': 285, 'run': 385}), 'puppy': {'walk': 150}}   # trot/course : vitesse d'appui mesurée avec la même méthode que la marche, ramenée à l'échelle de la marche (×0,65)          # px-image/s (échelle finale, garrot = 230 px) mesuré sur le déplacement des pattes d'appui

CLIP_GS = {'walk_carry': 160}      # vitesse d'appui propre au clip « marche en portant » (px/s, échelle de la marche) : cadence un peu plus lente que la marche seule
def mouth_track(frames, frac=0.6):
    """Pointe du museau de chaque image (profil, tourné vers la droite), lissée."""
    pts = []
    for f in frames:
        m = f[..., 3] > 128; ys, xs = np.where(m); top, bot = ys.min(), ys.max(); band = m[top:top + int(frac * (bot - top))]; yy, xx = np.where(band)
        xr = np.percentile(xx, 99.7); sel = np.abs(xx - xr) < 3; ny = yy[sel].mean() + top if sel.any() else top + 0.3 * (bot - top); pts.append((xr - 3, ny + 3))
    pts = np.array(pts); from scipy.ndimage import uniform_filter1d
    return np.stack([uniform_filter1d(pts[:, 0], 3, mode='wrap'), uniform_filter1d(pts[:, 1], 3, mode='wrap')], 1)

def head_points(frames, kind, ax, ay, name=''):
    """Museau (bouche) et centre de la tête, en pixels du clip : médiane sur quelques images."""
    mouths, heads = [], []
    for f in frames[::max(1, len(frames) // 8)]:
        m = f[..., 3] > 128; ys, xs = np.where(m)
        if len(xs) == 0: continue
        top, bot = ys.min(), ys.max(); H = bot - top
        if kind == 'front':
            hy = top + 0.13 * H; mouths.append((ax, top + 0.2 * H)); heads.append((ax, hy, 0.12 * H))
        else:
            band = m[top:top + int((1.0 if name in ('eat', 'drink') else 0.6) * H)]; yy, xx = np.where(band)
            xr = np.percentile(xx, 99.7); sel = np.abs(xx - xr) < 3; ny = yy[sel].mean() + top if sel.any() else top + 0.3 * H
            mouths.append((xr - 3, ny + 3)); heads.append((xr - 0.075 * H * 1.6, ny - 0.02 * H, 0.14 * H))
    mo = np.median(np.array(mouths), axis=0); he = np.median(np.array(heads), axis=0)
    return [round(float(mo[0])), round(float(mo[1]))], [round(float(he[0])), round(float(he[1])), round(float(he[2]))]

def main():
    age = sys.argv[1] if len(sys.argv) > 1 else 'adult'
    only = sys.argv[2:] or None
    files = [f for f in sorted(glob.glob(os.path.join(MASTERS, age, '*.npz'))) if not f.endswith('_full.npz')]
    clips = {}
    for p in files:
        name = os.path.basename(p)[:-4]
        if only and name not in only: continue
        d = np.load(p); clips[name] = dict(frames=d['frames'], ax=float(d['ax']), ay=float(d['ay']), kind=str(d['kind']), fps=float(d['fps']), src=tuple(d['src_fur']), mouths=(d['mouths'] if 'mouths' in d.files else None), ball_r=(float(d['ball_r']) if 'ball_r' in d.files else None), gs=(float(d['gspeed']) if 'gspeed' in d.files else 0.0), travel=(d['travel'] if 'travel' in d.files else None), cx0=(float(d['cx0']) if 'cx0' in d.files else None), foot0=(float(d['foot0']) if 'foot0' in d.files else None))
    print('clips maîtres :', ', '.join(f'{k}({len(v["frames"])})' for k, v in clips.items()))
    for coat in COATS:
        pid = f'golden-{coat}-{age}{SUFFIX}'; out = os.path.join(PACKS, pid)
        man = {'id': pid, 'color': coat, 'age': age, 'ext': 'webp', 'fps': 24, 'withers': 230, 'clips': {}, 'speed': SPEED[age], 'mode': 'real'}
        W = H = AX = AY = 0
        if only and os.path.exists(os.path.join(out, 'manifest.js')):       # recomposition partielle : on garde les autres clips
            t = open(os.path.join(out, 'manifest.js'), encoding='utf-8').read(); man = json.loads(t[t.index('register(') + 9:t.rindex(');')])
            W, H, AX, AY = man['w'], man['h'], man['anchor']['x'], man['anchor']['y']
        else: shutil.rmtree(out, ignore_errors=True); os.makedirs(out, exist_ok=True)
        for name, c in clips.items():
            fr = c['frames']; h, w = fr.shape[1:3]; AX = max(AX, c['ax']); AY = max(AY, c['ay']); W = max(W, w); H = max(H, h)
            cdir = os.path.join(out, name); shutil.rmtree(cdir, ignore_errors=True); os.makedirs(cdir)
            for i, f in enumerate(fr):
                g = L.recolor(f, coat, c['src'])
                Image.fromarray(g, 'RGBA').save(os.path.join(cdir, f'{i+1:04d}.webp'), 'WEBP', quality=84, method=4, exact=False)
            mouth, head = head_points(fr, c['kind'], c['ax'], c['ay'], name)
            e = {'n': len(fr), 'fps': round(c['fps'], 2), 'loop': name not in LOOP_FALSE, 'w': int(w), 'h': int(h), 'ax': round(c['ax']), 'ay': round(c['ay']), 'mouth': mouth, 'head': head}
            if c['kind'] == 'front': e['view'] = 'front'
            mt = c['mouths']
            if mt is None and c['kind'] == 'side' and name in ('walk', 'trot', 'run', 'walk_b', 'sniff', 'walk_carry'): mt = mouth_track(fr)
            if mt is None and c['kind'] == 'side' and name in ('pickup', 'drop'): mt = mouth_track(fr, 1.0)             # museau image par image (le jouet porté suit la tête qui balance)
            if mt is not None: e['mouths'] = [[round(float(x)), round(float(y))] for x, y in mt]
            if c['cx0'] is not None: e['cx0'] = round(c['cx0']); e['foot0'] = round(c['foot0'])
            if c['ball_r']: e['ball_r'] = round(c['ball_r'], 1)
            if name == 'pickup' and V2 and mt is not None: e['grab'] = 49; e['wait'] = round(len(fr) / c['fps'], 2)                                       # v2 : la balle quitte le sol à l'image 49 (mesuré sur la vidéo)
            elif name == 'pickup' and mt is not None:                                          # image où la gueule saisit la balle = 1re image où la balle quitte le sol
                d0 = np.hypot(mt[:, 0] - mt[0, 0], mt[:, 1] - mt[0, 1]); e['grab'] = int(np.argmax(d0 > 9)) if (d0 > 9).any() else len(fr) // 2
            if name == 'drop' and mt is not None: e['release'] = len(fr) - 1 - 49
            if c.get('travel') is not None: e['travel'] = [round(float(x), 1) for x in c['travel']]
            if c['gs'] > 0 and name not in ('walk', 'trot', 'run') and c.get('travel') is None: e['gs'] = round(c['gs'])
            if name in CLIP_GS: e['gs'] = CLIP_GS[name]
            man['clips'][name] = e
        man['w'] = int(W); man['h'] = int(H); man['anchor'] = {'x': round(AX), 'y': round(AY)}
        with open(os.path.join(out, 'manifest.js'), 'w', encoding='utf-8') as f:
            f.write('/* généré par tools/compose.py */\n(window.TT = window.TT || {}).sprite && window.TT.sprite.register(' + json.dumps(man, ensure_ascii=False) + ');\n')
        size = sum(os.path.getsize(os.path.join(dp, fn)) for dp, _, fns in os.walk(out) for fn in fns) / 1e6
        print(f'  {pid}: {size:.1f} Mo')
    # planche de contrôle : 1ère image de chaque clip, pour chaque robe
    rows = []
    for coat in COATS:
        tiles = []
        for name, c in clips.items():
            im = L.recolor(c['frames'][len(c['frames']) // 3], coat, c['src']); tiles.append(cv2.resize(im, None, fx=0.55, fy=0.55, interpolation=cv2.INTER_AREA))
        hmax = max(t.shape[0] for t in tiles); tiles = [np.pad(t, ((hmax - t.shape[0], 0), (6, 6), (0, 0))) for t in tiles]; rows.append(np.hstack(tiles))
    wmax = max(r.shape[1] for r in rows); rows = [np.pad(r, ((0, 0), (0, wmax - r.shape[1]), (0, 0))) for r in rows]
    L.save_preview([np.vstack(rows)], os.path.join(ROOT, 'build', f'sheet_{age}.png'), bg=(222, 216, 206), cols=1, scale=1.0)

if __name__ == '__main__': main()
