#!/usr/bin/env python3
"""Efface le collier (et la médaille / le reste de bandana) des images des clips où il apparaît, par retouche (inpainting) autour du cou.
  python3 tools/remove_collar.py packs/golden-caramel-adult
Les zones à retoucher sont détectées par la couleur (sombre = collier, rose/rouge = bandana) dans une zone du cou placée par rapport à la tête (`head` du manifeste)."""
import json, os, sys
import numpy as np, cv2
from PIL import Image

pack = sys.argv[1]
s = open(os.path.join(pack, 'manifest.js'), encoding='utf-8').read()
man = json.loads(s[s.index('register(') + 9:s.rindex(')')])
# clip -> (type, zone du cou relative à la tête : x0,x1,y0,y1 en rayons de tête)
CLIPS = {'walk': ('dark', (-2.8, -1.1, 0.1, 2.8)), 'stand': ('dark', (-2.8, -1.1, 0.1, 2.8)), 'walk_b': ('dark', (-2.8, -1.1, 0.1, 2.8)),
         'trot': ('pink', (-2.2, -0.6, -0.5, 1.2)), 'run': ('pink', (-2.2, -0.6, -0.5, 1.2))}
only = sys.argv[2:] or list(CLIPS)
for clip in only:
    kind, (x0, x1, y0, y1) = CLIPS[clip]
    cl = man['clips'][clip]; hx, hy, r = cl['head']; d = os.path.join(pack, cl.get('src', clip)); n = 0
    hxs = [m[0] for m in cl['mouths']] if cl.get('mouths') else None
    for fn in sorted(os.listdir(d)):
        im = np.array(Image.open(os.path.join(d, fn)).convert('RGBA')); rgb = im[..., :3].astype(np.int32); a = im[..., 3]
        i = int(fn.split('.')[0]) - 1
        # la tête bouge : on suit le museau de l'image
        cx, cy = hx, hy
        if cl.get('mouths') and i < len(cl['mouths']): mx, my = cl['mouths'][i]; cx = mx - (cl['mouth'][0] - hx); cy = my - (cl['mouth'][1] - hy)
        X0, X1, Y0, Y1 = int(cx + x0 * r), int(cx + x1 * r), int(cy + y0 * r), int(cy + y1 * r)
        X0, Y0 = max(X0, 0), max(Y0, 0); X1, Y1 = min(X1, im.shape[1]), min(Y1, im.shape[0])
        if X1 <= X0 or Y1 <= Y0: continue
        sub = rgb[Y0:Y1, X0:X1]; lum = (0.299 * sub[..., 0] + 0.587 * sub[..., 1] + 0.114 * sub[..., 2])
        if kind == 'dark': m = (lum < (122 if clip == 'walk_b' else 108)) & (a[Y0:Y1, X0:X1] > 200)
        else: m = ((sub[..., 0] - sub[..., 1]) > 38) & ((sub[..., 0] - sub[..., 2]) < 120) & (a[Y0:Y1, X0:X1] > 120)
        m = m.astype(np.uint8) * 255
        m = cv2.morphologyEx(m, cv2.MORPH_OPEN, np.ones((2, 2), np.uint8)); m = cv2.dilate(m, np.ones((5, 5), np.uint8), iterations=1)
        if m.sum() == 0: continue
        full = np.zeros(a.shape, np.uint8); full[Y0:Y1, X0:X1] = m; full[a < 128] = 0
        out = cv2.inpaint(np.ascontiguousarray(im[..., :3][..., ::-1]), full, 5, cv2.INPAINT_TELEA)[..., ::-1]
        res = im.copy(); res[..., :3] = np.where(full[..., None] > 0, out, im[..., :3])
        Image.fromarray(res).save(os.path.join(d, fn), 'WEBP', quality=92, method=4, exact=True); n += 1
    print(clip, 'images retouchées :', n)
