"""Décode + détoure une vidéo → /tmp/work/<tag>_keyed.npy ; planches numérotées /tmp/work/gait/<tag>_s*.png.
usage : python3 tools/prep/gen_prep.py <tag> <motif_fichier> [largeur=1280] [t0=0] [t1=10.1] [chroma|rembg] [pas_planche=4]"""
import sys, glob, numpy as np, cv2, os
sys.path.insert(0, os.path.join(os.path.dirname(__file__), '..')); import ingest_lib as L, chroma
tag, pat = sys.argv[1], sys.argv[2]; width = int(sys.argv[3]) if len(sys.argv) > 3 else 1280
t0 = float(sys.argv[4]) if len(sys.argv) > 4 else 0; t1 = float(sys.argv[5]) if len(sys.argv) > 5 else 10.1; mode = sys.argv[6] if len(sys.argv) > 6 else 'chroma'; step = int(sys.argv[7]) if len(sys.argv) > 7 else 4
E = glob.glob('/mnt/user-data/uploads/' + pat + '*')[0]
fr, fps = L.decode(E, t0, t1, width); print(tag, len(fr), 'images', fps, 'fps', fr[0].shape)
keyed = L.key_frames(fr, mode) if mode == 'rembg' else [chroma.key(f) for f in fr]
np.save(f'/tmp/work/{tag}_keyed.npy', np.array(keyed))
def sheet(idx, out, cols=6, w=300):
    tiles = []
    for i in idx:
        f = keyed[i]; bg = np.full(f.shape[:2] + (3,), (70, 72, 84), np.uint8); a = f[..., 3:4] / 255.
        im = (f[..., :3] * a + bg * (1 - a)).astype(np.uint8); im = cv2.resize(im, (w, int(w * f.shape[0] / f.shape[1]))); cv2.putText(im, str(i), (6, 22), cv2.FONT_HERSHEY_SIMPLEX, .7, (255, 255, 0), 2); tiles.append(im)
    while len(tiles) % cols: tiles.append(np.zeros_like(tiles[0]))
    cv2.imwrite(out, cv2.cvtColor(np.vstack([np.hstack(tiles[r:r + cols]) for r in range(0, len(tiles), cols)]), cv2.COLOR_RGB2BGR))
n = len(keyed); per = 36 * step
for k, s in enumerate(range(0, n, per)): sheet(range(s, min(n, s + per), step), f'/tmp/work/gait/{tag}_s{k}.png')
print('planches', (n + per - 1) // per)
