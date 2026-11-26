#!/usr/bin/env python3
"""Décode une vidéo et détoure chaque image (fond vert) → cache .npy (images RGBA) + planche de contrôle.
   python3 tools/prep/key_video.py <préfixe du fichier dans uploads> <nom> [largeur=1280] [mode=chroma|rembg] [t0 t1]"""
import sys, glob, numpy as np, cv2
sys.path.insert(0, 'tools'); import ingest_lib as L, chroma
pre, name = sys.argv[1], sys.argv[2]; width = int(sys.argv[3]) if len(sys.argv) > 3 else 1280; mode = sys.argv[4] if len(sys.argv) > 4 else 'chroma'
t0 = float(sys.argv[5]) if len(sys.argv) > 5 else 0.0; t1 = float(sys.argv[6]) if len(sys.argv) > 6 else 12.0
E = glob.glob('/mnt/user-data/uploads/' + pre + '*')[0]
fr, fps = L.decode(E, t0, t1, width); print(name, len(fr), fps, fr[0].shape, flush=True)
keyed = L.key_frames(fr, mode); np.save(f'/tmp/work/{name}_keyed.npy', np.array(keyed))
def sheet(idx, out, cols=6, w=300):
    tiles = []
    for i in idx:
        f = keyed[i]; bg = np.full(f.shape[:2] + (3,), (70, 72, 84), np.uint8); a = f[..., 3:4] / 255.
        im = (f[..., :3] * a + bg * (1 - a)).astype(np.uint8); im = cv2.resize(im, (w, int(w * f.shape[0] / f.shape[1]))); cv2.putText(im, str(i), (6, 22), cv2.FONT_HERSHEY_SIMPLEX, .7, (255, 255, 0), 2); tiles.append(im)
    while len(tiles) % cols: tiles.append(np.zeros_like(tiles[0]))
    cv2.imwrite(out, cv2.cvtColor(np.vstack([np.hstack(tiles[r:r + cols]) for r in range(0, len(tiles), cols)]), cv2.COLOR_RGB2BGR))
n = len(keyed); sheet(range(0, n, max(1, n // 36)), f'/tmp/work/gait/{name}.png')
print('ok', name)
