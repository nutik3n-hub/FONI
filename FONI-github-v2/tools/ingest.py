#!/usr/bin/env python3
"""Fabrique les « clips maîtres » à partir des vidéos de goldens (étape 1), puis les packs par robe (étape 2, compose.py).

  python3 tools/ingest.py adult walk down front_sit front_stand stand
Les sources sont décrites dans SOURCES ci-dessous (fichier, intervalle utile, détourage, sens, vitesse, taille du garrot dans l'image).
Sortie : build/masters/<age>/<clip>.npz  (images RGBA en robe caramel de référence, à l'échelle finale, ancre au sol)."""
import os, sys, json, numpy as np, cv2
sys.path.insert(0, os.path.dirname(__file__))
import ingest_lib as L
import chroma

UP = '/mnt/user-data/uploads/'
OUT = os.path.join(os.path.dirname(__file__), '..', 'build', 'masters')
FINAL_WITHERS = 230.0          # hauteur au garrot (px) dans les packs
FPS_OUT = 24

# kind : 'side' (profil, tourné vers la droite dans le pack) ou 'front' (de face) ; ratio = hauteur « sol → repère » / garrot
SOURCES = {
  'adult': {
    'walk':        dict(file='AdobeStock_2216444324.mov', t=(4.0, 9.5), key='chroma', flip=True, proc_w=960, withers=315, track=True, loop='period', kind='side', walk=True),
    'down':        dict(file='fae48ab4-vecteezy_portrait-of-a-dog-golden-retriever-play-outdoors-on-a-sunny_9542081.mp4', t=(3.0, 9.0), key='rembg', flip=False, proc_w=960, height_ratio=1.06, loop='free', kind='side'),
    'front_sit':   dict(file='vecteezy_happy-golden-retriever-running-and-smiling-towards-camera-on_76552308.mov', t=(0.0, 3.4), key='chroma', flip=False, proc_w=1920, height_ratio=1.13, loop='free', kind='front'),
    'front_stand': dict(file='aad10f0f-AdobeStock_2062248152.mov', t=(0.0, 3.4), key='chroma', flip=False, proc_w=1920, height_ratio=1.30, loop='free', kind='front'),
  },
}

def log(*a): print(*a, flush=True)

def make_clip(age, name):
    sp = SOURCES[age][name]; path = sp['file'] if os.path.isabs(sp['file']) else UP + sp['file']
    log(f'[{age}/{name}] décodage {sp["t"]} …')
    frames, fps = L.decode(path, sp['t'][0], sp['t'][1], sp['proc_w'])
    log(f'  {len(frames)} images @ {fps:g} fps ; détourage ({sp["key"]}) …')
    k = L.key_frames(frames, sp['key'])
    if sp.get('flip'): k = L.flip_h(k)
    H, W = k[0].shape[:2]
    # ---- mesures sur l'image (avant stabilisation) : sol, hauteur
    ys_all = []; 
    for im in k[::max(1, len(k)//10)]:
        ys, xs = np.where(im[..., 3] > 128)
        if len(ys): ys_all.append((np.percentile(ys, 0.3), np.percentile(ys, 99.6), xs.mean()))
    top = float(np.median([a[0] for a in ys_all])); floor = float(np.median([a[1] for a in ys_all]))
    withers = sp['withers'] if 'withers' in sp else (floor - top) / sp['height_ratio']
    scale = FINAL_WITHERS / withers
    log(f'  sol y={floor:.0f}, sommet y={top:.0f}, garrot ≈ {withers:.0f}px → échelle {scale:.3f}')
    # ---- stabilisation
    tx, ty = W * 0.5, floor
    if sp.get('track'): k = L.stabilize(k, tx, ty, sx=12, sy=5)
    else:
        # caméra fixe : on ne bouge rien (le mouvement naturel du chien est conservé)
        pass
    # ---- boucle
    sigs = [L.signature(i) for i in k]; n = len(k)
    if sp['loop'] == 'period':
        T = L.find_period(sigs, fps); log(f'  période de marche : {T} images = {T/fps:.2f} s')
        best = None
        regs = None
        cands = [T-1, T, T+1, 2*T-1, 2*T, 2*T+1]
        # coût renforcé sur l'arrière (queue + croupe), là où la boucle se voit le plus
        ys, xs = np.where(k[len(k)//2][..., 3] > 128); x0, x1, y0, y1 = xs.min(), xs.max(), ys.min(), ys.max()
        def reg(im):
            h, w = im.shape[:2]; a = cv2.resize(im, (160, int(h*160/w)), interpolation=cv2.INTER_AREA).astype(np.float32)/255
            X0 = int(160*(x0-40)/w); X1 = int(160*(x0+0.34*(x1-x0))/w); Y0 = int(a.shape[0]*(y0-20)/h); Y1 = int(a.shape[0]*(y0+0.62*(y1-y0))/h)
            return (a[Y0:Y1, X0:X1, :3]*a[Y0:Y1, X0:X1, 3:4], a[Y0:Y1, X0:X1, 3])
        regs = [reg(i) for i in k]
        res = []
        for Lg in cands:
            for s in range(8, n - Lg - 3):
                d1 = L.frame_dist(sigs[s], sigs[s+Lg]) + 0.5*(L.frame_dist(sigs[s-1], sigs[s+Lg-1]) + L.frame_dist(sigs[s+1], sigs[s+Lg+1]))
                d2 = L.frame_dist(regs[s], regs[s+Lg]) + 0.5*(L.frame_dist(regs[s-1], regs[s+Lg-1]) + L.frame_dist(regs[s+1], regs[s+Lg+1]))
                res.append((d1 + 3*d2 + 0.0004*Lg, s, Lg))
        res.sort(); c, s, Lg = res[0]; xf = 6
    else:
        lo, hi = int(1.2*fps), min(int(3.2*fps), n//2 - 2)
        res = []
        for Lg in range(lo, hi, 2):
            for s in range(8, n - Lg - 3, 2):
                res.append((L.frame_dist(sigs[s], sigs[s+Lg]) + 0.5*(L.frame_dist(sigs[s-1], sigs[s+Lg-1]) + L.frame_dist(sigs[s+1], sigs[s+Lg+1])) - 0.00005*Lg, s, Lg))
        res.sort(); c, s, Lg = res[0]; xf = max(6, Lg // 6)
    log(f'  boucle : début {s}, longueur {Lg} images ({Lg/fps:.2f} s), coût {c:.3f}, fondu {xf}')
    region = None
    if sp['loop'] == 'period':
        region = (x0 - 30, x0 + 0.30 * (x1 - x0), y0 - 30, y0 + 0.58 * (y1 - y0))      # queue + haut de la croupe
    loopf = L.loop_blend(k, s, Lg, xf, region)
    # ---- retime vers 24 i/s, en boucle (si la vitesse d'origine n'est pas normale : sp['speed'])
    out, fps_out = L.resample_loop(loopf, fps, FPS_OUT, sp.get('speed', 1.0))
    # ---- échelle finale + rognage (emprise commune de la boucle)
    out = [cv2.resize(f, None, fx=scale, fy=scale, interpolation=cv2.INTER_AREA) for f in out]
    bx0 = by0 = 10**9; bx1 = by1 = -1
    for f in out:
        ys, xs = np.where(f[..., 3] > 10)
        if len(xs): bx0 = min(bx0, xs.min()); bx1 = max(bx1, xs.max()); by0 = min(by0, ys.min()); by1 = max(by1, ys.max())
    pad = 6; bx0 -= pad; by0 -= pad; bx1 += pad; by1 += pad
    out = [np.ascontiguousarray(f[by0:by1+1, bx0:bx1+1]) for f in out]
    # ancres : sol = bas de l'emprise (moins la marge), centre x = emprise (marche) ou centre de masse (autres)
    cxs = []
    for f in out:
        ys, xs = np.where(f[..., 3] > 128)
        if len(xs): cxs.append(xs.mean())
    anchor_x = float(np.median(cxs)); anchor_y = float((floor*scale) - by0)
    os.makedirs(os.path.join(OUT, age), exist_ok=True)
    np.savez_compressed(os.path.join(OUT, age, name + '.npz'), frames=np.array(out), ax=anchor_x, ay=anchor_y, kind=sp['kind'], fps=fps_out, withers=FINAL_WITHERS, src_fur=np.array(L.fur_stats(out)))
    log(f'  → {len(out)} images {out[0].shape[1]}x{out[0].shape[0]}, ancre ({anchor_x:.0f},{anchor_y:.0f})')
    L.save_preview([out[i] for i in np.linspace(0, len(out)-1, 8).astype(int)], os.path.join(OUT, age, name + '_preview.png'), bg=(60, 62, 74), cols=4, scale=0.5)



def make_stand(age):
    """« Debout » de profil : on fige l'image de la marche où les 4 pattes sont le plus rassemblées, puis on lui donne une respiration
    (le dos et le poitrail montent/descendent, les pattes restent plantées) et un léger balancement de queue."""
    d = np.load(os.path.join(OUT, age, 'walk.npz')); fr = d['frames']; ax, ay = float(d['ax']), float(d['ay'])
    best = None
    for i, f in enumerate(fr):
        a = f[..., 3] > 128; H = a.shape[0]; band = a[int(ay) - 22:int(ay) + 2]
        ys, xs = np.where(band)
        if len(xs) < 50: continue
        mid = (xs.min() + xs.max()) / 2; fx, rx = xs[xs >= mid], xs[xs < mid]
        if len(fx) < 20 or len(rx) < 20: continue
        spread = (np.percentile(fx, 95) - np.percentile(fx, 5)) + (np.percentile(rx, 95) - np.percentile(rx, 5))     # pattes avant groupées + pattes arrière groupées
        if best is None or spread < best[0]: best = (spread, i)
    base = fr[best[1]]; H, W = base.shape[:2]; log(f'[{age}/stand] image de base #{best[1]} (écart des pattes {best[0]:.0f}px)')
    ys, xs = np.where(base[..., 3] > 128); x0, x1, y0, y1 = xs.min(), xs.max(), ys.min(), ys.max()
    yy, xx = np.mgrid[0:H, 0:W].astype(np.float32)
    g = np.clip((ay - yy) / (0.95 * FINAL_WITHERS), 0, 1) ** 1.6                 # 0 aux pieds → 1 en haut
    tail = np.clip(1 - (xx - x0) / (0.20 * (x1 - x0)), 0, 1) * np.clip(1 - (yy - y0) / (0.45 * (y1 - y0)), 0, 1)
    tail = cv2.GaussianBlur(tail, (0, 0), 6)
    n = 72; out = []
    for t in range(n):
        ph = 2 * np.pi * t / n
        dy = 2.0 * np.sin(ph) * g + 0.8 * np.sin(2 * ph + 1.0) * g              # respiration
        dx = 5.0 * np.sin(ph * 2 + 0.6) * tail                                  # queue
        dyt = 2.0 * np.sin(ph * 2 + 2.0) * tail
        m = cv2.remap(base, (xx + dx).astype(np.float32), (yy + dy + dyt).astype(np.float32), cv2.INTER_CUBIC, borderMode=cv2.BORDER_CONSTANT, borderValue=(0, 0, 0, 0))
        out.append(m)
    np.savez_compressed(os.path.join(OUT, age, 'stand.npz'), frames=np.array(out), ax=ax, ay=ay, kind='side', fps=24, withers=FINAL_WITHERS, src_fur=d['src_fur'])
    L.save_preview([out[i] for i in (0, 9, 18, 27, 36, 45, 54, 63)], os.path.join(OUT, age, 'stand_preview.png'), bg=(60, 62, 74), cols=4, scale=0.5)

if __name__ == '__main__' and False: pass

DRINK_FILE = 'e9ae4747-Je_veux_avoir_une_vid_o_tr_s_r_a_865864_95l.mp4'
def make_drink(age, floor_guess=626, t0=0.3, t1=4.4, tongue_f=0.74):
    """Clip « boit » (et « mange », même tête baissée) : chien seul, sans gamelle ni reflets ni gouttes, langue réduite, bord de queue adouci."""
    import chroma
    log('[adult/drink] décodage …'); frames, fps = L.decode(UP + DRINK_FILE, t0, t1, 1280)
    log(f'  {len(frames)} images ; détourage + nettoyage + langue …')
    out = []
    for f in frames:
        k = chroma.key(f, strength=20, lo=0.1, hi=0.5)
        k = k.copy(); r, g, b = [k[..., j].astype(np.int16) for j in range(3)]; a = k[..., 3]; v = np.maximum(np.maximum(r, g), b); sat = (v - np.minimum(np.minimum(r, g), b)) / np.maximum(v, 1)
        yy, xx = np.mgrid[0:k.shape[0], 0:k.shape[1]]
        R = (xx >= 720) & (yy >= 515) & (a > 20)                                   # gamelle en inox + eau : on ne garde que le museau
        tongue = (r > 140) & ((r - g) > 40) & (b > g * 0.8)
        core = cv2.morphologyEx((((v >= 150) & ((r - b) > 22) & (sat > 0.28)) | tongue).astype(np.uint8) & R.astype(np.uint8), cv2.MORPH_OPEN, np.ones((3, 3), np.uint8)) > 0
        near = cv2.dilate(core.astype(np.uint8), cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (13, 13))) > 0
        k[R & ~(core | (near & (v < 150) & (sat > 0.2))), 3] = 0
        k[yy >= floor_guess + 6, 3] = 0                                             # reflets sous les pattes
        m = (k[..., 3] > 60).astype(np.uint8); nn, lab, st, _ = cv2.connectedComponentsWithStats(m, 8)
        if nn > 2:
            big = st[1:, cv2.CC_STAT_AREA].max(); k[np.isin(lab, [j for j in range(1, nn) if st[j, cv2.CC_STAT_AREA] < 0.05 * big]), 3] = 0
        k = L.fade_cropped_edge(k, 'left', 40)
        k = L.shrink_tongue(k, tongue_f)
        out.append(k)
    H, W = out[0].shape[:2]; yy, xx = np.mgrid[0:H, 0:W]
    def left_profile(a):
        prof = np.full(H, np.nan, np.float32)
        for y in range(0, H):
            xs = np.where(a[y] > 128)[0]
            if len(xs): prof[y] = xs[0]
        return prof
    # queue d'origine (apparaît/disparaît, coupée par le bord) : on l'efface, puis on pose une queue complète qui se balance
    legs = slice(450, 560); profs = [left_profile(o[..., 3]) for o in out]
    xmins = np.array([np.nanmin(pf[:420]) for pf in profs]); thr = np.percentile(xmins, 80)
    refs = [i for i in range(len(out)) if xmins[i] >= thr - 12]; log(f'  images sans queue (référence croupe) : {len(refs)}')
    xl_ref = np.nanmedian(np.array([profs[i] for i in refs]), axis=0); ref_leg = np.nanmedian([np.nanmin(profs[i][legs]) for i in refs])
    clean = []
    for i, o in enumerate(out):
        pf = profs[i]; dx = float(np.nanmin(pf[legs]) - ref_leg); lim = np.nan_to_num(xl_ref + dx - 5, nan=0)[:, None]
        k = o.copy(); k[(yy < 420) & (xx < lim), 3] = 0; clean.append(k)
    out = clean
    tops = [np.where(o[..., 3] > 128)[0].min() for o in out]; top = float(np.median(tops)); withers = floor_guess - top; scale = FINAL_WITHERS / withers
    log(f'  sol y={floor_guess}, dos y={top:.0f}, garrot ≈ {withers:.0f}px → échelle {scale:.3f}')
    sigs = [L.signature(i) for i in out]; n = len(out)
    res = []
    for Lg in range(int(1.0 * fps), min(int(2.6 * fps), n // 2 - 2), 2):
        for s0 in range(6, n - Lg - 4, 2):
            res.append((L.frame_dist(sigs[s0], sigs[s0 + Lg]) + 0.5 * (L.frame_dist(sigs[s0 - 1], sigs[s0 + Lg - 1]) + L.frame_dist(sigs[s0 + 1], sigs[s0 + Lg + 1])) - 0.00005 * Lg, s0, Lg))
    res.sort(); c, s0, Lg = res[0]; xf = max(6, Lg // 5)
    log(f'  boucle : début {s0}, longueur {Lg} images ({Lg/fps:.2f} s), coût {c:.3f}')
    loopf = L.loop_blend(out, s0, Lg, xf)
    sc = [cv2.resize(f, None, fx=scale, fy=scale, interpolation=cv2.INTER_AREA) for f in loopf]
    Hs, Ws = sc[0].shape[:2]; PADL = 140; spr, root_sp = _tail_sprite(); final = []
    for j, f in enumerate(sc):
        canvas = np.zeros((Hs, Ws + PADL, 4), np.uint8); canvas[:, PADL:] = f
        m = f[..., 3] > 128; ys, xs = np.where(m); topj = ys.min(); yr = int(topj + 40)
        row = np.where(m[yr])[0]; xr = (row[0] if len(row) else xs.min()) + PADL
        ang = 10.0 + 7.0 * np.sin(2 * np.pi * j / Lg)
        M = cv2.getRotationMatrix2D((float(root_sp[0]), float(root_sp[1])), ang, 0.86)
        ts = cv2.warpAffine(spr, M, (spr.shape[1] + 60, spr.shape[0] + 60), flags=cv2.INTER_CUBIC, borderValue=(0, 0, 0, 0))
        tl = np.zeros_like(canvas); ox, oy = int(xr + 6 - root_sp[0]), int(yr - root_sp[1]); x0, y0 = max(0, ox), max(0, oy); sx0, sy0 = x0 - ox, y0 - oy
        h2 = min(ts.shape[0] - sy0, Hs - y0); w2 = min(ts.shape[1] - sx0, canvas.shape[1] - x0); tl[y0:y0 + h2, x0:x0 + w2] = ts[sy0:sy0 + h2, sx0:sx0 + w2]
        a_b = canvas[..., 3:4].astype(np.float32) / 255; a_t = tl[..., 3:4].astype(np.float32) / 255; ao = a_b + a_t * (1 - a_b)
        rgb = (canvas[..., :3] * a_b + tl[..., :3] * a_t * (1 - a_b)) / np.maximum(ao, 1e-3); final.append(np.dstack([rgb, ao * 255]).clip(0, 255).astype(np.uint8))
    bx0 = by0 = 10**9; bx1 = by1 = -1
    for f in final:
        ys, xs = np.where(f[..., 3] > 10)
        if len(xs): bx0 = min(bx0, xs.min()); bx1 = max(bx1, xs.max()); by0 = min(by0, ys.min()); by1 = max(by1, ys.max())
    pad = 6; bx0 = max(0, bx0 - pad); by0 = max(0, by0 - pad); bx1 = min(final[0].shape[1] - 1, bx1 + pad); by1 = min(final[0].shape[0] - 1, by1 + pad)
    loopf = [np.ascontiguousarray(f[by0:by1 + 1, bx0:bx1 + 1]) for f in final]
    ax = float(np.median([np.where(f[..., 3] > 128)[1].mean() for f in sc]) + PADL - bx0); ay = float(floor_guess * scale - by0)
    np.savez_compressed(os.path.join(OUT, age, 'drink.npz'), frames=np.array(loopf), ax=ax, ay=ay, kind='side', fps=fps, withers=FINAL_WITHERS, src_fur=np.array(L.fur_stats(loopf)))
    L.save_preview([loopf[i] for i in np.linspace(0, len(loopf) - 1, 8).astype(int)], os.path.join(OUT, age, 'drink_preview.png'), bg=(60, 62, 74), cols=4, scale=0.5)
    log(f'  → {len(loopf)} images {loopf[0].shape[1]}x{loopf[0].shape[0]}, ancre ({ax:.0f},{ay:.0f})')

SLEEP_FILE = 'ced393f6-Firefly_Reprend_exactement_cette_vid_o_ne_change_rien._je_veux_que_le_chien_ensuite___la_fin_dorme..mp4'
def make_sleep(age, t0=3.8, t1=8.0, target_w=360):
    """Clip « dort » (boucle, yeux fermés, respiration) : on retire le panier bleu + coussin, on annule le zoom de la caméra grâce à la largeur du panier."""
    log('[adult/sleep] décodage …'); frames, fps = L.decode(UP + SLEEP_FILE, t0, t1, 1280)
    log(f'  {len(frames)} images ; détourage, suivi du panier …')
    keyed = [chroma.key(f) for f in frames]
    ext = []
    for k in keyed:
        r, g, b = [k[..., i].astype(np.int16) for i in range(3)]; v = np.maximum(np.maximum(r, g), b)
        navy = ((k[..., 3] > 128) & (b > r + 6) & (v < 140)).astype(np.uint8); navy = cv2.morphologyEx(navy, cv2.MORPH_OPEN, np.ones((5, 5), np.uint8))
        ys, xs = np.where(navy > 0); ext.append((np.percentile(xs, 0.5), np.percentile(xs, 99.5), np.percentile(ys, 0.5)))
    ext = np.array(ext); w = ext[:, 1] - ext[:, 0]; wref = float(np.median(w))
    from scipy.ndimage import uniform_filter1d
    ws = uniform_filter1d(w, 7, mode='nearest'); cx = uniform_filter1d((ext[:, 0] + ext[:, 1]) / 2, 7, mode='nearest'); ty = uniform_filter1d(ext[:, 2], 7, mode='nearest')
    log(f'  largeur du panier : {w.min():.0f} → {w.max():.0f} (réf. {wref:.0f})')
    H, W = keyed[0].shape[:2]; out = []
    for i, k in enumerate(keyed):
        s = wref / ws[i]; M = np.float32([[s, 0, W / 2 - s * cx[i]], [0, s, H * 0.5 - s * ty[i]]])
        kk = cv2.warpAffine(k, M, (W, H), flags=cv2.INTER_AREA if s < 1 else cv2.INTER_CUBIC, borderValue=(0, 0, 0, 0))
        out.append(L.dog_in_bed(kk))
    sigs = [L.signature(i) for i in out]; n = len(out)
    res = []
    for Lg in range(int(2.2 * fps), min(int(3.6 * fps), n - 8), 2):
        for s0 in range(2, n - Lg - 3, 2):
            res.append((L.frame_dist(sigs[s0], sigs[s0 + Lg]) + 0.5 * (L.frame_dist(sigs[s0 - 1], sigs[s0 + Lg - 1]) + L.frame_dist(sigs[s0 + 1], sigs[s0 + Lg + 1])) - 0.00004 * Lg, s0, Lg))
    res.sort(); c, s0, Lg = res[0]; xf = max(6, Lg // 4)
    log(f'  boucle : début {s0}, longueur {Lg} images ({Lg/fps:.2f} s), coût {c:.3f}')
    loopf = L.loop_blend(out, s0, Lg, xf)
    bx0 = by0 = 10**9; bx1 = by1 = -1
    for f in loopf:
        ys, xs = np.where(f[..., 3] > 10)
        bx0 = min(bx0, xs.min()); bx1 = max(bx1, xs.max()); by0 = min(by0, ys.min()); by1 = max(by1, ys.max())
    sc = target_w / (bx1 - bx0 + 1); log(f'  largeur chien {bx1-bx0+1}px → échelle {sc:.3f}')
    loopf = [cv2.resize(np.ascontiguousarray(f[by0:by1 + 1, bx0:bx1 + 1]), None, fx=sc, fy=sc, interpolation=cv2.INTER_AREA) for f in loopf]
    loopf = [cv2.copyMakeBorder(f, 6, 6, 6, 6, cv2.BORDER_CONSTANT, value=(0, 0, 0, 0)) for f in loopf]
    ax = float(np.median([np.where(f[..., 3] > 128)[1].mean() for f in loopf])); ay = float(np.median([np.where(f[..., 3] > 128)[0].max() for f in loopf]))
    np.savez_compressed(os.path.join(OUT, age, 'sleep.npz'), frames=np.array(loopf), ax=ax, ay=ay, kind='side', fps=fps, withers=FINAL_WITHERS, src_fur=np.array(L.fur_stats(loopf)))
    L.save_preview([loopf[i] for i in np.linspace(0, len(loopf) - 1, 8).astype(int)], os.path.join(OUT, age, 'sleep_preview.png'), bg=(60, 62, 74), cols=4, scale=0.5)
    log(f'  → {len(loopf)} images {loopf[0].shape[1]}x{loopf[0].shape[0]}, ancre ({ax:.0f},{ay:.0f})')


def make_bed(age, f0=48, target_w=360):
    """Panier bleu (vidéo 9ae002e6) : clip « bed_enter » (le chien monte dans le panier, tourne, se couche) + boucle « sleep_b » issue de la MÊME vidéo
    (raccord parfait). Panier + coussin retirés (dog_in_bed), zoom de la caméra annulé grâce à la largeur du panier."""
    from scipy.ndimage import uniform_filter1d
    keyed = np.load('/tmp/work/bed_keyed.npy', mmap_mode='r'); n = len(keyed); fps = 24.0
    log(f'[adult/bed] {n} images ; suivi du panier …')
    ext = []
    for i in range(n):
        k = np.array(keyed[i]); r, g, b = [k[..., c].astype(np.int16) for c in range(3)]; v = np.maximum(np.maximum(r, g), b)
        navy = ((k[..., 3] > 128) & (b > r + 6) & (v < 140)).astype(np.uint8); navy[:, :int(0.0)] = 0
        navy = cv2.morphologyEx(navy, cv2.MORPH_OPEN, np.ones((5, 5), np.uint8)); nn, lb, stt, _ = cv2.connectedComponentsWithStats(navy, 8)
        if nn > 1: navy = (lb == 1 + int(np.argmax(stt[1:, cv2.CC_STAT_AREA]))).astype(np.uint8)          # le panier seulement (pas le pied d'éclairage)
        ys, xs = np.where(navy > 0)
        ext.append((np.percentile(xs, 0.5), np.percentile(xs, 99.5), np.percentile(ys, 0.5)) if len(xs) > 200 else (np.nan,) * 3)
    ext = np.array(ext)
    for c in range(3):  # trous / images sans panier (début) : on prolonge la 1re valeur valide
        col = ext[:, c]; ok = np.where(~np.isnan(col))[0]; col[:ok[0]] = col[ok[0]]; ext[:, c] = col
    w = ext[:, 1] - ext[:, 0]; wref = float(np.median(w[100:]))
    ws = uniform_filter1d(w, 7, mode='nearest'); cx = uniform_filter1d((ext[:, 0] + ext[:, 1]) / 2, 7, mode='nearest'); ty = uniform_filter1d(ext[:, 2], 7, mode='nearest')
    log(f'  largeur du panier {w.min():.0f} → {w.max():.0f} (réf. {wref:.0f})')
    Wc, Hc = 1800, 1500; out = []     # canvas élargi : le chien dressé (début) dépasse du cadre d'origine une fois le zoom annulé
    for i in range(f0, n):
        k = np.array(keyed[i]); s = wref / ws[i]; M = np.float32([[s, 0, Wc / 2 - s * cx[i]], [0, s, Hc * 0.62 - s * ty[i]]])
        kk = cv2.warpAffine(k, M, (Wc, Hc), flags=cv2.INTER_AREA if s < 1 else cv2.INTER_CUBIC, borderValue=(0, 0, 0, 0))
        out.append(L.dog_in_bed(kk, strict=True))
    sigs = [L.signature(i) for i in out]; m = len(out)
    res = []
    for Lg in range(int(1.6 * fps), int(3.4 * fps), 2):
        for s0 in range(int(80), m - Lg - 3, 2):
            res.append((L.frame_dist(sigs[s0], sigs[s0 + Lg]) + 0.5 * (L.frame_dist(sigs[s0 - 1], sigs[s0 + Lg - 1]) + L.frame_dist(sigs[s0 + 1], sigs[s0 + Lg + 1])) - 0.00004 * Lg, s0, Lg))
    res.sort(); c, s0, Lg = res[0]; xf = max(6, Lg // 4)
    log(f'  boucle sleep_b : début {s0} (vidéo {s0 + f0}), longueur {Lg} images, coût {c:.3f}')
    loopf = L.loop_blend(out, s0, Lg, xf); enter = out[:s0 + 1]
    allf = loopf + enter; bx0 = by0 = 10**9; bx1 = by1 = -1
    for f in allf:
        ys, xs = np.where(f[..., 3] > 10)
        bx0 = min(bx0, xs.min()); bx1 = max(bx1, xs.max()); by0 = min(by0, ys.min()); by1 = max(by1, ys.max())
    lw = []
    for f in loopf:
        xs = np.where(f[..., 3] > 10)[1]; lw.append(xs.max() - xs.min() + 1)
    sc = target_w / float(np.median(lw)); log(f'  largeur chien couché {np.median(lw):.0f}px → échelle {sc:.3f}')
    def fin(fs):
        fs = [cv2.resize(np.ascontiguousarray(f[by0:by1 + 1, bx0:bx1 + 1]), None, fx=sc, fy=sc, interpolation=cv2.INTER_AREA) for f in fs]
        return [cv2.copyMakeBorder(f, 6, 6, 6, 6, cv2.BORDER_CONSTANT, value=(0, 0, 0, 0)) for f in fs]
    loopf = fin(loopf); enter = fin(enter)
    ax = float(np.median([np.where(f[..., 3] > 128)[1].mean() for f in loopf])); ay = float(np.median([np.where(f[..., 3] > 128)[0].max() for f in loopf]))
    ys0, xs0 = np.where(enter[0][..., 3] > 128); cx0 = float(xs0.mean()); foot0 = float(ys0.max())
    log(f'  ancre ({ax:.0f},{ay:.0f}) ; 1re image : centre x {cx0:.0f}, pieds y {foot0:.0f}')
    np.savez_compressed(os.path.join(OUT, age, 'sleep_b.npz'), frames=np.array(loopf), ax=ax, ay=ay, kind='side', fps=fps, withers=FINAL_WITHERS, src_fur=np.array(L.fur_stats(loopf)))
    np.savez_compressed(os.path.join(OUT, age, 'bed_enter.npz'), frames=np.array(enter), ax=ax, ay=ay, kind='side', fps=fps, withers=FINAL_WITHERS, src_fur=np.array(L.fur_stats(enter)), cx0=cx0, foot0=foot0)
    for nm, fs in (('sleep_b', loopf), ('bed_enter', enter)):
        L.save_preview([fs[i] for i in np.linspace(0, len(fs) - 1, 12).astype(int)], os.path.join(OUT, age, nm + '_preview.png'), bg=(60, 62, 74), cols=4, scale=0.5)
    log(f'  → sleep_b {len(loopf)} images, bed_enter {len(enter)} images')

EAT_FILE = '135ad6e6-Je_veux_avoir_une_vid_o_tr_s_r_a_81930_CUZ.mp4'
def _tail_sprite():
    """Queue de golden complète prise sur le chien de la marche (image où elle est bien dégagée) → (sprite RGBA, racine)."""
    d = np.load(os.path.join(OUT, 'adult', 'walk.npz')); f = d['frames'][14].copy()
    sp = f[0:150, 30:162].copy(); sp[112:, 118:, 3] = 0                        # queue + un peu de croupe (cachée derrière le corps), sans la cuisse
    return sp, (158 - 30, 92)

def make_eat(age, w0=1280, floor_y=711, tail_ref=(8, 48, 56, 80, 88, 128, 136), windows=((38, 72), (78, 112)), tail_base=10.0, tail_amp=7.0):
    """Clip « mange » : chien seul (sans gamelle, sans collier), queue d'origine effacée et remplacée par une queue complète qui se balance."""
    cache = '/tmp/work/eat_keyed.npy'
    if os.path.exists(cache): keyed = list(np.load(cache))
    else:
        frames, fps = L.decode(UP + EAT_FILE, 0, 8.1, w0); keyed = [chroma.key(f) for f in frames]
    fps = 24.0; n = len(keyed); H, W = keyed[0].shape[:2]; log(f'[adult/eat] {n} images détourées')
    # contour gauche de la croupe (sans queue) : médiane sur les images où la queue est absente
    def left_profile(a):
        prof = np.full(H, np.nan, np.float32)
        for y in range(H):
            xs = np.where(a[y] > 128)[0]
            if len(xs): prof[y] = xs[0]
        return prof
    refs = np.array([left_profile(keyed[i][..., 3]) for i in tail_ref]); xl_ref = np.nanmedian(refs, axis=0)
    legs = slice(430, 520); ref_leg = np.nanmedian([np.nanmin(r[legs]) for r in refs])
    out = []
    yy, xx = np.mgrid[0:H, 0:W]
    for i, k in enumerate(keyed):
        k = k.copy(); r, g, b = [k[..., j].astype(np.int16) for j in range(3)]; a = k[..., 3]; v = np.maximum(np.maximum(r, g), b); sat = (v - np.minimum(np.minimum(r, g), b)) / np.maximum(v, 1)
        # gamelle + croquettes (zone fixe à droite en bas) : on ne garde que le museau (clair doré, rose, noir)
        R = (xx >= 740) & (yy >= 570) & (a > 20)
        tongue = (r > 140) & ((r - g) > 40) & (b > g * 0.8)
        core = (((v >= 150) & ((r - b) > 22) & (sat > 0.28)) | tongue) & R
        core = cv2.morphologyEx(core.astype(np.uint8), cv2.MORPH_OPEN, np.ones((3, 3), np.uint8)) > 0
        near = cv2.dilate(core.astype(np.uint8), cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (13, 13))) > 0
        dark_keep = R & near & (v < 150) & (sat > 0.2)
        drop = R & ~(core | dark_keep)
        # composante principale uniquement dans la zone (retire les miettes de gamelle)
        k[drop, 3] = 0
        # collier (bleu ou gris métal) → pelage voisin (inpainting) ; museau/yeux noirs et langue rose épargnés
        a2 = k[..., 3]; r, g, b = [k[..., j].astype(np.int16) for j in range(3)]; v = np.maximum(np.maximum(r, g), b)
        collar = ((a2 > 60) & (((b > r + 10) & (b > g + 2)) | ((((v - np.minimum(np.minimum(r, g), b)) < 0.30 * np.maximum(v, 1))) & (v > 62) & (v < 215) & (xx > 600) & (xx < 1000) & (yy < 520)))).astype(np.uint8)
        collar = cv2.morphologyEx(collar, cv2.MORPH_OPEN, np.ones((3, 3), np.uint8))
        if collar.sum() > 20:
            collar = cv2.dilate(collar, np.ones((7, 7), np.uint8)); rgb = cv2.inpaint(np.ascontiguousarray(k[..., :3]), collar * 255, 9, cv2.INPAINT_TELEA)
            rgb = np.where(collar[..., None] > 0, cv2.GaussianBlur(rgb, (0, 0), 1.0), rgb); k[..., :3] = np.where(collar[..., None] > 0, rgb, k[..., :3])
        # miettes (croquettes) détachées du chien
        m = (k[..., 3] > 60).astype(np.uint8); nn, lab, st, _ = cv2.connectedComponentsWithStats(m, 8)
        if nn > 2:
            big = st[1:, cv2.CC_STAT_AREA].max(); small = np.isin(lab, [j for j in range(1, nn) if st[j, cv2.CC_STAT_AREA] < 0.05 * big]); k[small, 3] = 0
        # queue d'origine : on efface tout ce qui dépasse à gauche du contour de croupe de référence
        pf = left_profile(k[..., 3]); dx = float(np.nanmin(pf[legs]) - ref_leg) if not np.isnan(pf[legs]).all() else 0.0
        lim = np.nan_to_num(xl_ref + dx - 5, nan=0)[:, None]; zone = (yy < 420) & (xx < lim); k[zone, 3] = 0
        out.append((k, dx))
    # --- choix de la boucle (fenêtres sans queue-dans-le-corps)
    sigs = [L.signature(o[0]) for o in out]; res = []
    for (w_lo, w_hi) in windows:
        for Lg in range(20, w_hi - w_lo - 1, 1):
            for s0 in range(max(2, w_lo), w_hi - Lg, 1):
                if s0 + Lg + 1 >= n: continue
                res.append((L.frame_dist(sigs[s0], sigs[s0 + Lg]) + 0.5 * (L.frame_dist(sigs[s0 - 1], sigs[s0 + Lg - 1]) + L.frame_dist(sigs[s0 + 1], sigs[s0 + Lg + 1])) - 0.0004 * Lg, s0, Lg))
    res.sort(); c, s0, Lg = res[0]; log(f'  boucle : début {s0}, longueur {Lg} images ({Lg/fps:.2f} s), coût {c:.3f}')
    loopf = L.loop_blend([o[0] for o in out], s0, Lg, 0)
    dxs = [out[s0 + j][1] for j in range(Lg)]
    # --- échelle (garrot) puis queue de remplacement
    tops = [np.where(f[..., 3] > 128)[0].min() for f in loopf]; withers = floor_y - float(np.median(tops)); scale = FINAL_WITHERS / withers
    log(f'  garrot ≈ {withers:.0f}px → échelle {scale:.3f}')
    sc = [cv2.resize(f, None, fx=scale, fy=scale, interpolation=cv2.INTER_AREA) for f in loopf]
    Hs, Ws = sc[0].shape[:2]; PADL = 140
    spr, root_sp = _tail_sprite(); top_sp = np.where(np.load(os.path.join(OUT, 'adult', 'walk.npz'))['frames'][14][..., 3] > 128)[0].min()
    final = []
    for j, f in enumerate(sc):
        canvas = np.zeros((Hs, Ws + PADL, 4), np.uint8); canvas[:, PADL:] = f
        m = f[..., 3] > 128; ys, xs = np.where(m); top = ys.min(); yr = int(top + 40)
        row = np.where(m[yr])[0]; xr = (row[0] if len(row) else xs.min()) + PADL
        ang = tail_base + tail_amp * np.sin(2 * np.pi * j / Lg)
        M = cv2.getRotationMatrix2D((float(root_sp[0]), float(root_sp[1])), ang, 0.86)
        ts = cv2.warpAffine(spr, M, (spr.shape[1] + 60, spr.shape[0] + 60), flags=cv2.INTER_CUBIC, borderValue=(0, 0, 0, 0))
        tl = np.zeros_like(canvas); ox, oy = int(xr + 6 - root_sp[0]), int(yr - root_sp[1])
        x0, y0 = max(0, ox), max(0, oy); sx0, sy0 = x0 - ox, y0 - oy
        h2 = min(ts.shape[0] - sy0, Hs - y0); w2 = min(ts.shape[1] - sx0, canvas.shape[1] - x0)
        tl[y0:y0 + h2, x0:x0 + w2] = ts[sy0:sy0 + h2, sx0:sx0 + w2]
        a_b = canvas[..., 3:4].astype(np.float32) / 255; a_t = tl[..., 3:4].astype(np.float32) / 255; ao = a_b + a_t * (1 - a_b)
        rgb = (canvas[..., :3] * a_b + tl[..., :3] * a_t * (1 - a_b)) / np.maximum(ao, 1e-3)
        final.append(np.dstack([rgb, ao * 255]).clip(0, 255).astype(np.uint8))
    bx0 = by0 = 10**9; bx1 = by1 = -1
    for f in final:
        ys, xs = np.where(f[..., 3] > 10); bx0 = min(bx0, xs.min()); bx1 = max(bx1, xs.max()); by0 = min(by0, ys.min()); by1 = max(by1, ys.max())
    pad = 6; bx0 = max(0, bx0 - pad); by0 = max(0, by0 - pad); bx1 = min(final[0].shape[1] - 1, bx1 + pad); by1 = min(final[0].shape[0] - 1, by1 + pad)
    final = [np.ascontiguousarray(f[by0:by1 + 1, bx0:bx1 + 1]) for f in final]
    ax = float(np.median([np.where(f[..., 3] > 128)[1].mean() for f in sc]) + PADL - bx0); ay = float(floor_y * scale - by0)
    np.savez_compressed(os.path.join(OUT, age, 'eat.npz'), frames=np.array(final), ax=ax, ay=ay, kind='side', fps=fps, withers=FINAL_WITHERS, src_fur=np.array(L.fur_stats(final)))
    L.save_preview([final[i] for i in np.linspace(0, len(final) - 1, 8).astype(int)], os.path.join(OUT, age, 'eat_preview.png'), bg=(60, 62, 74), cols=4, scale=0.6)
    log(f'  → {len(final)} images {final[0].shape[1]}x{final[0].shape[0]}, ancre ({ax:.0f},{ay:.0f})')

ROLL_FILE = 'db510c60-Je_veux_avoir_une_vid_o_tr_s_r_a_683745_kgO.mp4'
def make_roll(age, a_start=12, a_cut=(40, 43), a_ends=range(72, 81), b_starts=range(102, 113), b_cut=(140, 144), b_end=156, blend=4, floor_y=None):
    """Clip « roule » : montage propre. On garde les images cohérentes (debout → flaire → se couche → sur le dos → se relève), on saute la partie confuse (pattes en trop / tête absente) par un raccord entre deux poses « sur le dos » presque identiques, et on évite les images où la queue sort du cadre."""
    cache = '/tmp/work/roll2_keyed.npy'
    if os.path.exists(cache): keyed = list(np.load(cache))
    else:
        frames, fps = L.decode(UP + ROLL_FILE, 0, 10.1, 1280); keyed = [chroma.key(f) for f in frames]
    fps = 24.0; H, W = keyed[0].shape[:2]; log(f'[adult/roll] {len(keyed)} images détourées')
    def cen(i):
        ys, xs = np.where(keyed[i][..., 3] > 128); return xs.mean(), ys.mean()
    def sigc(i):   # signature après recentrage sur le centre de masse (pour comparer deux poses)
        cx, cy = cen(i); M = np.float32([[1, 0, W / 2 - cx], [0, 1, H / 2 - cy]]); return L.signature(cv2.warpAffine(keyed[i], M, (W, H)))
    best = None
    for ea in a_ends:
        sa = sigc(ea)
        for sb in b_starts:
            c = L.frame_dist(sa, sigc(sb))
            if best is None or c < best[0]: best = (c, ea, sb)
    c, ea, sb = best; log(f'  raccord : image {ea} → {sb} (distance {c:.3f})')
    seq = [i for i in range(a_start, ea + 1) if not (a_cut[0] <= i < a_cut[1])]; nA = len(seq)
    seq += [i for i in range(sb, b_end + 1) if not (b_cut[0] <= i < b_cut[1])]
    cxs = np.array([cen(i)[0] for i in seq]); from scipy.ndimage import uniform_filter1d
    sm = uniform_filter1d(cxs, 9, mode='nearest'); dxs = sm[0] - sm
    floor = float(np.median([np.where(keyed[i][..., 3] > 128)[0].max() for i in range(a_start, a_start + 16)])) if floor_y is None else floor_y
    frames_out = []
    for j, i in enumerate(seq):
        M = np.float32([[1, 0, dxs[j]], [0, 1, 0]]); frames_out.append(cv2.warpAffine(keyed[i], M, (W, H), flags=cv2.INTER_LINEAR))
        if j == nA - 1:                                            # raccord : fondu court entre les deux poses
            fa = frames_out[-1]; nb = seq[j + 1]; fb = cv2.warpAffine(keyed[nb], np.float32([[1, 0, dxs[j + 1]], [0, 1, 0]]), (W, H))
            for q in range(1, blend + 1):
                t = q / (blend + 1); a0 = fa[..., 3:4].astype(np.float32) / 255; a1 = fb[..., 3:4].astype(np.float32) / 255; ao = a0 * (1 - t) + a1 * t
                rgb = (fa[..., :3] * a0 * (1 - t) + fb[..., :3] * a1 * t) / np.maximum(ao, 1e-3); frames_out.append(np.dstack([rgb, ao * 255]).clip(0, 255).astype(np.uint8))
    top = float(np.median([np.where(keyed[i][..., 3] > 128)[0].min() for i in range(27, 34)])); withers = floor - top; scale = FINAL_WITHERS / withers
    log(f'  {len(frames_out)} images, sol y={floor:.0f}, garrot ≈ {withers:.0f}px → échelle {scale:.3f}')
    sc = [cv2.resize(f, None, fx=scale, fy=scale, interpolation=cv2.INTER_AREA) for f in frames_out]
    bx0 = by0 = 10**9; bx1 = by1 = -1
    for f in sc:
        ys, xs = np.where(f[..., 3] > 10); bx0 = min(bx0, xs.min()); bx1 = max(bx1, xs.max()); by0 = min(by0, ys.min()); by1 = max(by1, ys.max())
    pad = 6; bx0 = max(0, bx0 - pad); by0 = max(0, by0 - pad); bx1 = min(sc[0].shape[1] - 1, bx1 + pad); by1 = min(sc[0].shape[0] - 1, by1 + pad)
    sc = [np.ascontiguousarray(f[by0:by1 + 1, bx0:bx1 + 1]) for f in sc]
    ax = float(np.median([np.where(f[..., 3] > 128)[1].mean() for f in sc[:12]])); ay = float(floor * scale - by0)
    np.savez_compressed(os.path.join(OUT, age, 'roll.npz'), frames=np.array(sc), ax=ax, ay=ay, kind='side', fps=fps, withers=FINAL_WITHERS, src_fur=np.array(L.fur_stats(sc)))
    L.save_preview([sc[i] for i in np.linspace(0, len(sc) - 1, 16).astype(int)], os.path.join(OUT, age, 'roll_preview.png'), bg=(60, 62, 74), cols=4, scale=0.55)
    log(f'  → {len(sc)} images {sc[0].shape[1]}x{sc[0].shape[0]}, ancre ({ax:.0f},{ay:.0f})')

SIT_PROFILE = '7618dba0-Je_veux_avoir_une_vid_o_tr_s_r_a_713959_KcB.mp4'
SIT_FRONT = 'd89aba17-Je_veux_avoir_une_vid_o_tr_s_r_a_858872_Tlw.mp4'
TRANS = {
    'profile': dict(file=SIT_PROFILE, tag='sitp', kind='side', ref=(0, 8), ratio=None, clips=[
        dict(name='sit_down', frames=(16, 54)), dict(name='sit', frames=(50, 92), loop=(24, 40)), dict(name='get_up', frames=(90, 126)),
        dict(name='stand_real', frames=(128, 238), loop=(60, 100))]),
    'front': dict(file=SIT_FRONT, tag='sitf', kind='front', ref=(0, 6), ratio=1.30, clips=[
        dict(name='front_sit_down', frames=(20, 42)), dict(name='front_sit', frames=(40, 74), loop=(20, 32)), dict(name='front_get_up', frames=(70, 100))]),
}
def make_trans(age, which):
    sp = TRANS[which]; cache = f'/tmp/work/{sp["tag"]}_keyed.npy'
    if os.path.exists(cache): keyed = list(np.load(cache))
    else:
        frames, fps0 = L.decode(UP + sp['file'], 0, 10.1, 1280); keyed = [chroma.key(f) for f in frames]; np.save(cache, np.array(keyed))
    fps = 24.0; H, W = keyed[0].shape[:2]; log(f'[{age}/{which}] {len(keyed)} images détourées')
    ref = range(*sp['ref']); floor = float(np.median([np.percentile(np.where(keyed[i][..., 3] > 128)[0], 99.7) for i in ref]))
    if sp['kind'] == 'side':
        tops = []
        for i in ref:
            a = keyed[i][..., 3] > 128; ys, xs = np.where(a); x0, x1 = xs.min(), xs.max(); cols = a[:, int(x0 + .25 * (x1 - x0)):int(x0 + .70 * (x1 - x0))]; tops.append(np.where(cols.any(1))[0].min())
        withers = floor - float(np.median(tops))
    else:
        tops = [np.percentile(np.where(keyed[i][..., 3] > 128)[0], 0.3) for i in ref]; withers = (floor - float(np.median(tops))) / sp['ratio']
    scale = FINAL_WITHERS / withers; log(f'  sol y={floor:.0f}, garrot ≈ {withers:.0f}px → échelle {scale:.3f}')
    fx = []
    for i in ref:
        a = keyed[i][..., 3] > 128; ys, xs = np.where(a); sel = ys > floor - 0.12 * (floor - ys.min()); fx.append(xs[sel].mean())
    feet_x = float(np.median(fx))
    for c in sp['clips']:
        a, b = c['frames']; seq = [keyed[i] for i in range(a, b + 1)]
        if c.get('loop'):
            sigs = [L.signature(i) for i in seq]; n = len(seq); res = []
            for Lg in range(c['loop'][0], min(c['loop'][1], n - 6) + 1):
                for s0 in range(2, n - Lg - 2):
                    res.append((L.frame_dist(sigs[s0], sigs[s0 + Lg]) + 0.5 * (L.frame_dist(sigs[s0 - 1], sigs[s0 + Lg - 1]) + L.frame_dist(sigs[s0 + 1], sigs[s0 + Lg + 1])) - 0.0003 * Lg, s0, Lg))
            res.sort(); cost, s0, Lg = res[0]; xf = max(5, Lg // 5); log(f'  {c["name"]} : boucle début {a + s0}, {Lg} images ({Lg/fps:.2f} s), coût {cost:.3f}')
            seq = L.loop_blend(seq, s0, Lg, xf)
        sc = [cv2.resize(f, None, fx=scale, fy=scale, interpolation=cv2.INTER_AREA) for f in seq]
        bx0 = by0 = 10**9; bx1 = by1 = -1
        for f in sc:
            ys, xs = np.where(f[..., 3] > 10)
            if len(xs): bx0 = min(bx0, xs.min()); bx1 = max(bx1, xs.max()); by0 = min(by0, ys.min()); by1 = max(by1, ys.max())
        pad = 6; bx0 = max(0, bx0 - pad); by0 = max(0, by0 - pad); bx1 = min(sc[0].shape[1] - 1, bx1 + pad); by1 = min(sc[0].shape[0] - 1, by1 + pad)
        sc = [np.ascontiguousarray(f[by0:by1 + 1, bx0:bx1 + 1]) for f in sc]
        ax = feet_x * scale - bx0; ay = floor * scale - by0
        np.savez_compressed(os.path.join(OUT, age, c['name'] + '.npz'), frames=np.array(sc), ax=ax, ay=ay, kind=sp['kind'], fps=fps, withers=FINAL_WITHERS, src_fur=np.array(L.fur_stats(sc)))
        L.save_preview([sc[i] for i in np.linspace(0, len(sc) - 1, 8).astype(int)], os.path.join(OUT, age, c['name'] + '_preview.png'), bg=(60, 62, 74), cols=4, scale=0.5)
        log(f'  → {c["name"]} : {len(sc)} images {sc[0].shape[1]}x{sc[0].shape[0]}, ancre ({ax:.0f},{ay:.0f})')

def make_happy_sit(age, frames_rng=(203, 240), loop=(20, 34)):
    """Assis de profil, langue dehors (vidéo de balle 2, fin) : taille et pattes calées sur le clip « sit » pour que les fondus soient propres."""
    keyed = list(np.load('/tmp/work/ball2_keyed.npy')); H, W = keyed[0].shape[:2]
    ref = np.load(os.path.join(OUT, age, 'sit.npz')); rf = ref['frames']
    def metrics(f, thr=128):
        ys, xs = np.where(f[..., 3] > thr); top, bot = ys.min(), ys.max(); sel = ys > bot - 0.10 * (bot - top); return top, bot, np.percentile(xs[sel], 97)
    rm = [metrics(f) for f in rf]; h_ref = float(np.median([m[1] - m[0] for m in rm])); paw_ref = float(np.median([m[2] for m in rm])); ax_ref = float(ref['ax']); ay_ref = float(ref['ay'])
    seq = [keyed[i].copy() for i in range(frames_rng[0], frames_rng[1] + 1)]
    def _clean(f):
        m = (f[..., 3] > 3).astype(np.uint8); nn, lab, st, _ = cv2.connectedComponentsWithStats(m, 8)
        if nn > 2:
            big = st[1:, cv2.CC_STAT_AREA].max(); f[np.isin(lab, [j for j in range(1, nn) if st[j, cv2.CC_STAT_AREA] < 0.06 * big]), 3] = 0
        return f
    seq = [_clean(L.fade_cropped_edge(f, 'left', 60)) for f in seq]
    mm = [metrics(f) for f in seq]; h_src = float(np.median([m[1] - m[0] for m in mm])); scale = h_ref / h_src
    log(f'[adult/happy_sit] {len(seq)} images, hauteur {h_src:.0f}px → échelle {scale:.3f}')
    sigs = [L.signature(i) for i in seq]; n = len(seq); res = []
    for Lg in range(loop[0], min(loop[1], n - 6) + 1):
        for s0 in range(2, n - Lg - 2):
            res.append((L.frame_dist(sigs[s0], sigs[s0 + Lg]) + 0.5 * (L.frame_dist(sigs[s0 - 1], sigs[s0 + Lg - 1]) + L.frame_dist(sigs[s0 + 1], sigs[s0 + Lg + 1])) - 0.0003 * Lg, s0, Lg))
    res.sort(); cost, s0, Lg = res[0]; log(f'  boucle début {frames_rng[0] + s0}, {Lg} images, coût {cost:.3f}')
    lp = L.loop_blend(seq, s0, Lg, max(5, Lg // 5))
    sc = [cv2.resize(f, None, fx=scale, fy=scale, interpolation=cv2.INTER_AREA) for f in lp]
    pm = [metrics(f) for f in sc]; paw = float(np.median([m[2] for m in pm])); bot = float(np.median([m[1] for m in pm]))
    bx0 = by0 = 10**9; bx1 = by1 = -1
    for f in sc:
        ys, xs = np.where(f[..., 3] > 10)
        if len(xs): bx0 = min(bx0, xs.min()); bx1 = max(bx1, xs.max()); by0 = min(by0, ys.min()); by1 = max(by1, ys.max())
    pad = 6; bx0 = max(0, bx0 - pad); by0 = max(0, by0 - pad); bx1 = min(sc[0].shape[1] - 1, bx1 + pad); by1 = min(sc[0].shape[0] - 1, by1 + pad)
    sc = [np.ascontiguousarray(f[by0:by1 + 1, bx0:bx1 + 1]) for f in sc]
    ax = ax_ref + (paw - bx0) - paw_ref; ay = bot - by0 + 1
    np.savez_compressed(os.path.join(OUT, age, 'happy_sit.npz'), frames=np.array(sc), ax=ax, ay=ay, kind='side', fps=24.0, withers=FINAL_WITHERS, src_fur=np.array(L.fur_stats(sc)))
    L.save_preview([sc[i] for i in np.linspace(0, len(sc) - 1, 8).astype(int)], os.path.join(OUT, age, 'happy_sit_preview.png'), bg=(60, 62, 74), cols=4, scale=0.5)
    log(f'  → {len(sc)} images {sc[0].shape[1]}x{sc[0].shape[0]}, ancre ({ax:.0f},{ay:.0f})')

def make_turn(age, frames_rng=(62, 134), ref=(0, 8), play_fps=30.0):
    """Demi-tour en marchant (vue de profil, marche vers la droite → repart vers la gauche). Retourné à l'exécution pour l'autre sens."""
    keyed = list(np.load('/tmp/work/turn_keyed.npy')); H, W = keyed[0].shape[:2]
    floor = float(np.median([np.percentile(np.where(keyed[i][..., 3] > 128)[0], 99.7) for i in range(*ref)])); tops = []
    for i in range(*ref):
        a = keyed[i][..., 3] > 128; ys, xs = np.where(a); x0, x1 = xs.min(), xs.max(); cols = a[:, int(x0 + .25 * (x1 - x0)):int(x0 + .70 * (x1 - x0))]; tops.append(np.where(cols.any(1))[0].min())
    withers = floor - float(np.median(tops)); scale = FINAL_WITHERS / withers; log(f'[adult/turn] sol y={floor:.0f}, garrot ≈ {withers:.0f}px → échelle {scale:.3f}')
    idx = list(range(frames_rng[0], frames_rng[1] + 1)); seq = [keyed[i].copy() for i in idx]
    cx = np.array([np.where(f[..., 3] > 128)[1].mean() for f in seq]); from scipy.ndimage import uniform_filter1d
    sm = uniform_filter1d(cx, 11, mode='nearest'); dx = sm[0] - sm
    out = []
    for f, d in zip(seq, dx):
        f = L.fade_cropped_edge(f, 'left', 40); out.append(cv2.warpAffine(f, np.float32([[1, 0, d], [0, 1, 0]]), (W, H), flags=cv2.INTER_LINEAR))
    sc = [cv2.resize(f, None, fx=scale, fy=scale, interpolation=cv2.INTER_AREA) for f in out]
    bx0 = by0 = 10**9; bx1 = by1 = -1
    for f in sc:
        ys, xs = np.where(f[..., 3] > 10)
        if len(xs): bx0 = min(bx0, xs.min()); bx1 = max(bx1, xs.max()); by0 = min(by0, ys.min()); by1 = max(by1, ys.max())
    pad = 6; bx0 = max(0, bx0 - pad); by0 = max(0, by0 - pad); bx1 = min(sc[0].shape[1] - 1, bx1 + pad); by1 = min(sc[0].shape[0] - 1, by1 + pad)
    sc = [np.ascontiguousarray(f[by0:by1 + 1, bx0:bx1 + 1]) for f in sc]
    ax = float(np.median([np.where(f[..., 3] > 128)[1].mean() for f in sc[:10]])); ay = float(floor * scale - by0)
    np.savez_compressed(os.path.join(OUT, age, 'turn.npz'), frames=np.array(sc), ax=ax, ay=ay, kind='side', fps=play_fps, withers=FINAL_WITHERS, src_fur=np.array(L.fur_stats(sc)))
    L.save_preview([sc[i] for i in np.linspace(0, len(sc) - 1, 12).astype(int)], os.path.join(OUT, age, 'turn_preview.png'), bg=(60, 62, 74), cols=4, scale=0.5)
    log(f'  → {len(sc)} images {sc[0].shape[1]}x{sc[0].shape[0]}, ancre ({ax:.0f},{ay:.0f}), lecture {play_fps:g} i/s')

def make_lie(age):
    """Assis → se couche (sphinx, tête vers l'écran) → dort (yeux fermés) → se relève → assis haletant. Vue 3/4 face, non retournée."""
    keyed = list(np.load('/tmp/work/lie_keyed.npy')); H, W = keyed[0].shape[:2]
    from scipy.ndimage import uniform_filter1d
    ref = np.load(os.path.join(OUT, age, 'front_sit.npz')); rf = ref['frames']
    def hgt(f):
        ys, xs = np.where(f[..., 3] > 128); return ys.max() - ys.min()
    h_ref = float(np.median([hgt(f) for f in rf]))
    h_src = float(np.median([hgt(keyed[i]) for i in range(226, 238)])); scale = h_ref / h_src
    log(f'[adult/lie] hauteur assis {h_src:.0f}px → {h_ref:.0f}px, échelle {scale:.3f}')
    FLOOR = 716.0
    bot = np.array([min(np.percentile(np.where(k[..., 3] > 128)[0], 99.6), FLOOR) for k in keyed]); bot_s = uniform_filter1d(bot, 9, mode='nearest')
    cxs = np.array([np.where(k[..., 3] > 128)[1].mean() for k in keyed]); cx_s = uniform_filter1d(cxs, 15, mode='nearest')
    def prep(i):
        k = keyed[i]; M = np.float32([[1, 0, 640 - cx_s[i]], [0, 1, FLOOR - bot_s[i]]])
        return cv2.warpAffine(k, M, (W, H), flags=cv2.INTER_LINEAR)
    specs = [('lie_down', (14, 58), None), ('lie', (60, 130), (36, 66)), ('lie_up', (132, 190), None), ('sit_pant', (200, 238), (20, 32))]
    for name, (a, b), loop in specs:
        seq = [prep(i) for i in range(a, b + 1)]
        if loop:
            sigs = [L.signature(i) for i in seq]; n = len(seq); res = []
            for Lg in range(loop[0], min(loop[1], n - 6) + 1):
                for s0 in range(2, n - Lg - 2):
                    res.append((L.frame_dist(sigs[s0], sigs[s0 + Lg]) + 0.5 * (L.frame_dist(sigs[s0 - 1], sigs[s0 + Lg - 1]) + L.frame_dist(sigs[s0 + 1], sigs[s0 + Lg + 1])) - 0.0003 * Lg, s0, Lg))
            res.sort(); cost, s0, Lg = res[0]; log(f'  {name} : boucle début {a + s0}, {Lg} images ({Lg/24:.2f} s), coût {cost:.3f}')
            seq = L.loop_blend(seq, s0, Lg, max(6, Lg // 5))
        sc = [cv2.resize(f, None, fx=scale, fy=scale, interpolation=cv2.INTER_AREA) for f in seq]
        bx0 = by0 = 10**9; bx1 = by1 = -1
        for f in sc:
            ys, xs = np.where(f[..., 3] > 10)
            if len(xs): bx0 = min(bx0, xs.min()); bx1 = max(bx1, xs.max()); by0 = min(by0, ys.min()); by1 = max(by1, ys.max())
        pad = 6; bx0 = max(0, bx0 - pad); by0 = max(0, by0 - pad); bx1 = min(sc[0].shape[1] - 1, bx1 + pad); by1 = min(sc[0].shape[0] - 1, by1 + pad)
        sc = [np.ascontiguousarray(f[by0:by1 + 1, bx0:bx1 + 1]) for f in sc]
        ax = 640 * scale - bx0; ay = FLOOR * scale - by0
        np.savez_compressed(os.path.join(OUT, age, name + '.npz'), frames=np.array(sc), ax=ax, ay=ay, kind='front', fps=24.0, withers=FINAL_WITHERS, src_fur=np.array(L.fur_stats(sc)))
        L.save_preview([sc[i] for i in np.linspace(0, len(sc) - 1, 8).astype(int)], os.path.join(OUT, age, name + '_preview.png'), bg=(60, 62, 74), cols=4, scale=0.5)
        log(f'  → {name} : {len(sc)} images {sc[0].shape[1]}x{sc[0].shape[0]}, ancre ({ax:.0f},{ay:.0f})')

GAIT_KEYED = '/tmp/work/gait_keyed.npy'          # 968e2de2 : image par image, détourée (voir /tmp/work/gait_prep.py)
def _gait_clean(f):
    """Un seul chien (plus grosse composante), sans traces de sol ; collier foncé retiré (inpainting) — chien tourné vers la GAUCHE (avant retournement)."""
    a = (f[..., 3] > 128).astype(np.uint8); n, lab, st, _ = cv2.connectedComponentsWithStats(a, 8)
    if n < 2: return f
    big = 1 + int(np.argmax(st[1:, cv2.CC_STAT_AREA])); keep = (lab == big).astype(np.uint8)
    keep = cv2.dilate(keep, np.ones((5, 5), np.uint8)) & (f[..., 3] > 8)
    g = f.copy(); g[..., 3] = np.where(keep > 0, f[..., 3], 0)
    ys, xs = np.where(g[..., 3] > 128); x0, x1, y0, y1 = xs.min(), xs.max(), ys.min(), ys.max(); Lb = x1 - x0; Hh = y1 - y0
    yy, xx = np.mgrid[0:f.shape[0], 0:f.shape[1]]
    v = g[..., :3].max(2).astype(np.int16)
    zone = (xx > x0 + 0.13 * Lb) & (xx < x0 + 0.34 * Lb) & (yy < y0 + 0.42 * Hh)
    col = ((g[..., 3] > 100) & (v < 88) & zone).astype(np.uint8)
    col = cv2.morphologyEx(col, cv2.MORPH_OPEN, np.ones((2, 2), np.uint8))
    if col.sum() > 15:
        col = cv2.dilate(col, np.ones((9, 9), np.uint8)); rgb = cv2.inpaint(np.ascontiguousarray(g[..., :3]), col * 255, 11, cv2.INPAINT_TELEA)
        g[..., :3] = np.where(col[..., None] > 0, cv2.GaussianBlur(rgb, (0, 0), 1.2), g[..., :3])
    return g

def _top_back(frames, w_lo=0.30, w_hi=0.72):
    """Hauteur sol→dos (colonnes centrales du corps), médiane — sert à caler l'échelle sur le clip de marche de référence."""
    hs = []
    for f in frames:
        a = f[..., 3] > 128; ys, xs = np.where(a); x0, x1 = xs.min(), xs.max(); cols = a[:, int(x0 + w_lo * (x1 - x0)):int(x0 + w_hi * (x1 - x0))]
        top = np.where(cols.any(1))[0].min(); hs.append(np.percentile(ys, 99.5) - top)
    return float(np.median(hs))

def _ground_speed(frames, fps):
    """Vitesse du sol (px/s) d'après le déplacement des pattes d'appui (pattes qui touchent le sol, chien immobile dans le cadre, tourné vers la droite)."""
    dxs = []; prev = None
    for f in frames:
        a = f[..., 3] > 128; ys, xs = np.where(a); fl = np.percentile(ys, 99.5); band = a[int(fl) - 7:int(fl) + 1]
        cols = np.where(band.any(0))[0]
        if len(cols) == 0: prev = None; continue
        groups = np.split(cols, np.where(np.diff(cols) > 6)[0] + 1); cent = [g.mean() for g in groups if len(g) > 5]
        if prev is not None:
            for c in cent:
                d = [c - q for q in prev if abs(c - q) < 40]
                if d: dxs.append(min(d, key=abs))
        prev = cent
    dxs = np.array(dxs); neg = dxs[dxs < -0.5]
    return float(-np.median(neg) * fps) if len(neg) > 8 else 0.0

def make_gait(age, name, rng, speed=1.0, lean=0.0):
    """Allure (trot / course) à partir de la vidéo 968e2de2. Retournée vers la droite, nettoyée, stabilisée, mise à l'échelle de la marche de référence, bouclée.
    speed > 1 : version accélérée (cadence des pattes plus rapide) — la vitesse au sol enregistrée suit, pour que les pattes ne glissent pas."""
    keyed = np.load(GAIT_KEYED); seq = [_gait_clean(keyed[i]) for i in range(rng[0], rng[1] + 1)]
    seq = L.flip_h(seq); fps = 24.0
    ref = np.load(os.path.join(OUT, age, 'walk.npz'))['frames']; h_ref = _top_back(list(ref)); h_src = _top_back(seq); scale = h_ref / h_src
    log(f'[{age}/{name}] {len(seq)} images, dos→sol {h_src:.0f}px (réf. marche {h_ref:.0f}px) → échelle {scale:.3f}')
    H, W = seq[0].shape[:2]; floor = float(np.median([np.percentile(np.where(f[..., 3] > 128)[0], 99.5) for f in seq]))
    seq = L.stabilize(seq, W * 0.5, floor, sx=10, sy=4)
    gs = _ground_speed(seq, fps) * scale; log(f'  vitesse au sol mesurée ≈ {gs:.0f} px/s (échelle finale)')
    sigs = [L.signature(i) for i in seq]; n = len(seq); T = L.find_period(sigs, fps, lo=0.3, hi=1.6); log(f'  période ≈ {T} images ({T/fps:.2f} s)')
    res = []
    for Lg in (T - 1, T, T + 1, 2 * T - 1, 2 * T, 2 * T + 1):
        for s0 in range(3, n - Lg - 3):
            res.append((L.frame_dist(sigs[s0], sigs[s0 + Lg]) + 0.5 * (L.frame_dist(sigs[s0 - 1], sigs[s0 + Lg - 1]) + L.frame_dist(sigs[s0 + 1], sigs[s0 + Lg + 1])) + 0.0004 * Lg, s0, Lg))
    res.sort(); cost, s0, Lg = res[0]; log(f'  boucle : début {s0}, {Lg} images, coût {cost:.3f}')
    ys, xs = np.where(seq[s0 + Lg // 2][..., 3] > 128); x0, x1, y0, y1 = xs.min(), xs.max(), ys.min(), ys.max()
    loopf = L.loop_blend(seq, s0, Lg, 4, (x0 - 30, x0 + 0.30 * (x1 - x0), y0 - 30, y0 + 0.58 * (y1 - y0)))      # fondu limité à la queue / croupe : pas de tête ni de pattes fantômes
    out, fps_out = L.resample_loop(loopf, fps, 24, speed)
    out = [cv2.resize(f, None, fx=scale, fy=scale, interpolation=cv2.INTER_AREA) for f in out]
    if lean:
        fl = floor * scale; cx = W * 0.5 * scale; Hs, Ws = out[0].shape[:2]
        M = cv2.getRotationMatrix2D((cx, fl), lean, 1.0); out = [cv2.warpAffine(f, M, (Ws, Hs), flags=cv2.INTER_LINEAR) for f in out]
    bx0 = by0 = 10**9; bx1 = by1 = -1
    for f in out:
        ys, xs = np.where(f[..., 3] > 10)
        if len(xs): bx0 = min(bx0, xs.min()); bx1 = max(bx1, xs.max()); by0 = min(by0, ys.min()); by1 = max(by1, ys.max())
    pad = 6; bx0 = max(0, bx0 - pad); by0 = max(0, by0 - pad); bx1 = min(out[0].shape[1] - 1, bx1 + pad); by1 = min(out[0].shape[0] - 1, by1 + pad)
    out = [np.ascontiguousarray(f[by0:by1 + 1, bx0:bx1 + 1]) for f in out]
    ax = float(np.median([np.where(f[..., 3] > 128)[1].mean() for f in out])); ay = float(floor * scale - by0)
    np.savez_compressed(os.path.join(OUT, age, name + '.npz'), frames=np.array(out), ax=ax, ay=ay, kind='side', fps=fps_out, withers=FINAL_WITHERS, src_fur=np.array(L.fur_stats(out)), gspeed=gs * speed)
    L.save_preview([out[i] for i in np.linspace(0, len(out) - 1, 8).astype(int)], os.path.join(OUT, age, name + '_preview.png'), bg=(60, 62, 74), cols=4, scale=0.5)
    log(f'  → {len(out)} images {out[0].shape[1]}x{out[0].shape[0]}, ancre ({ax:.0f},{ay:.0f}), vitesse sol {gs*speed:.0f} px/s')

BALL_CLEAN = '/tmp/work/ball3_clean.npy'; BALL_TRACK = '/tmp/work/ball3_track.npy'     # 7efdaf1a : balle rouge retirée (voir /tmp/work/ball_prep2.py) + position de la balle image par image
def _crop_final(frames, floor_scaled):
    bx0 = by0 = 10**9; bx1 = by1 = -1
    for f in frames:
        ys, xs = np.where(f[..., 3] > 10)
        if len(xs): bx0 = min(bx0, xs.min()); bx1 = max(bx1, xs.max()); by0 = min(by0, ys.min()); by1 = max(by1, ys.max())
    pad = 6; bx0 = max(0, bx0 - pad); by0 = max(0, by0 - pad); bx1 = min(frames[0].shape[1] - 1, bx1 + pad); by1 = min(frames[0].shape[0] - 1, by1 + pad)
    return [np.ascontiguousarray(f[by0:by1 + 1, bx0:bx1 + 1]) for f in frames], bx0, by0

def make_pickup(age, f0=0, f1=52, tail_ref=(12, 34, 40), base=10.0, amp=8.0, period=30.0):
    """Renifle la balle, la saisit, relève la tête. Balle retirée ; `mouths` = trajectoire réelle de la balle (sol → gueule), dessinée par le moteur avec l'objet choisi.
    Queue d'origine (coupée par le bord de l'image) effacée et remplacée par une queue complète qui se balance."""
    clean = np.load(BALL_CLEAN, mmap_mode='r'); track = np.load(BALL_TRACK); keyed = [np.array(clean[i]) for i in range(f0, f1 + 1)]; n = len(keyed); H, W = keyed[0].shape[:2]
    for k in keyed:                                                  # portillon violet / noir à gauche du décor : on ne garde que le pelage (orange / crème) et ce qui y est relié
        r, b = k[..., 0].astype(np.int16), k[..., 2].astype(np.int16); junk = (np.arange(W)[None, :] < 90) & ((r - b) < 18); k[junk, 3] = 0
        nn, lab, st, _ = cv2.connectedComponentsWithStats((k[..., 3] > 60).astype(np.uint8), 8)
        if nn > 2: k[lab != 1 + int(np.argmax(st[1:, cv2.CC_STAT_AREA])), 3] = 0
    ref = np.load(os.path.join(OUT, age, 'walk.npz'))['frames']; scale = _top_back(list(ref)) / _top_back(keyed[:10]); fl = float(np.median([np.percentile(np.where(f[..., 3] > 128)[0], 99.5) for f in keyed[:10]]))
    log(f'[{age}/pickup] {n} images, échelle {scale:.3f}, sol y={fl:.0f}')
    def left_profile(a):
        prof = np.full(H, np.nan, np.float32)
        for y in range(H):
            xs = np.where(a[y] > 128)[0]
            if len(xs): prof[y] = xs[0]
        return prof
    refs = np.array([left_profile(keyed[i - f0][..., 3]) for i in tail_ref]); xl_ref = np.nanmedian(refs, axis=0)
    legs = slice(int(fl - 150), int(fl - 40)); ref_leg = np.nanmedian([np.nanmin(r[legs]) for r in refs])
    yy, xx = np.mgrid[0:H, 0:W]; top_all = np.median([np.where(f[..., 3] > 128)[0].min() for f in keyed[:10]]); zone_y = fl - 0.26 * (fl - top_all)
    cl = []
    for k in keyed:
        k = k.copy(); pf = left_profile(k[..., 3]); dx = float(np.nanmin(pf[legs]) - ref_leg)
        lim = np.nan_to_num(xl_ref + dx - 5, nan=0)[:, None]; k[(yy < zone_y) & (xx < lim), 3] = 0
        nn, lab, st, _ = cv2.connectedComponentsWithStats((k[..., 3] > 60).astype(np.uint8), 8)
        if nn > 2: k[lab != 1 + int(np.argmax(st[1:, cv2.CC_STAT_AREA])), 3] = 0
        cl.append(k)
    sc = [cv2.resize(f, None, fx=scale, fy=scale, interpolation=cv2.INTER_AREA) for f in cl]; Hs, Ws = sc[0].shape[:2]; PADL = 140
    spr, root_sp = _tail_sprite(); final = []
    for j, f in enumerate(sc):
        canvas = np.zeros((Hs, Ws + PADL, 4), np.uint8); canvas[:, PADL:] = f
        m = f[..., 3] > 128; ys, xs = np.where(m); x0, x1 = xs.min(), xs.max(); colm = m[:, x0:x0 + int(0.22 * (x1 - x0))]; top = np.where(colm.any(1))[0].min(); yr = int(top + 40)
        row = np.where(m[yr])[0]; xr = (row[0] if len(row) else x0) + PADL
        ang = base + amp * np.sin(2 * np.pi * j / period)
        M = cv2.getRotationMatrix2D((float(root_sp[0]), float(root_sp[1])), ang, 0.86)
        ts = cv2.warpAffine(spr, M, (spr.shape[1] + 60, spr.shape[0] + 60), flags=cv2.INTER_CUBIC, borderValue=(0, 0, 0, 0))
        tl = np.zeros_like(canvas); ox, oy = int(xr + 6 - root_sp[0]), int(yr - root_sp[1]); x0c, y0c = max(0, ox), max(0, oy); sx0, sy0 = x0c - ox, y0c - oy
        h2 = min(ts.shape[0] - sy0, Hs - y0c); w2 = min(ts.shape[1] - sx0, canvas.shape[1] - x0c); tl[y0c:y0c + h2, x0c:x0c + w2] = ts[sy0:sy0 + h2, sx0:sx0 + w2]
        a_b = canvas[..., 3:4].astype(np.float32) / 255; a_t = tl[..., 3:4].astype(np.float32) / 255; ao = a_b + a_t * (1 - a_b)
        rgb = (canvas[..., :3] * a_b + tl[..., :3] * a_t * (1 - a_b)) / np.maximum(ao, 1e-3)
        final.append(np.dstack([rgb, ao * 255]).clip(0, 255).astype(np.uint8))
    final, bx0, by0 = _crop_final(final, fl * scale)
    ax = float(np.median([np.where(f[..., 3] > 128)[1].mean() for f in sc[:10]]) + PADL - bx0); ay = float(fl * scale - by0)
    bt = track[f0:f1 + 1].copy(); ok = ~np.isnan(bt[:, 0])
    for c in (0, 1): bt[:, c] = np.interp(np.arange(n), np.where(ok)[0], bt[ok, c])
    mouths = np.stack([(bt[:, 0] * scale + PADL - bx0), (bt[:, 1] * scale - by0)], 1)
    np.savez_compressed(os.path.join(OUT, age, 'pickup.npz'), frames=np.array(final), ax=ax, ay=ay, kind='side', fps=24.0, withers=FINAL_WITHERS, src_fur=np.array(L.fur_stats(final)), mouths=mouths, ball_r=float(np.sqrt(5107 / np.pi) * scale))
    L.save_preview([final[i] for i in np.linspace(0, n - 1, 8).astype(int)], os.path.join(OUT, age, 'pickup_preview.png'), bg=(60, 62, 74), cols=4, scale=0.5)
    log(f'  → {n} images {final[0].shape[1]}x{final[0].shape[0]}, ancre ({ax:.0f},{ay:.0f}), balle départ ({mouths[0,0]:.0f},{mouths[0,1]:.0f}) → écart {mouths[0,0]-ax:.0f}px')

def make_carry(age, windows=((72, 99), (108, 127)), lmin=20, lmax=28):
    """Marche en portant la balle (balle retirée ; `mouths` = position de la balle image par image). Fenêtres choisies là où la queue est bien présente."""
    clean = np.load(BALL_CLEAN, mmap_mode='r'); track = np.load(BALL_TRACK); a, b = 70, 128; seq = [np.array(clean[i]) for i in range(a, b + 1)]; H, W = seq[0].shape[:2]
    for k in seq:
        r, bb = k[..., 0].astype(np.int16), k[..., 2].astype(np.int16); k[(np.arange(W)[None, :] < 90) & ((r - bb) < 18), 3] = 0
        nn, lab, st, _ = cv2.connectedComponentsWithStats((k[..., 3] > 60).astype(np.uint8), 8)
        if nn > 2: k[lab != 1 + int(np.argmax(st[1:, cv2.CC_STAT_AREA])), 3] = 0
    ref = np.load(os.path.join(OUT, age, 'walk.npz'))['frames']; k0 = [np.array(clean[i]) for i in range(0, 10)]
    scale = _top_back(list(ref)) / _top_back(k0); fl = float(np.median([np.percentile(np.where(f[..., 3] > 128)[0], 99.5) for f in seq]))
    cx, fy = L.track(seq, 10, 4); dxs = W * 0.5 - cx; dys = fl - fy; seq = [L._shift(f, dx, dy) for f, dx, dy in zip(seq, dxs, dys)]
    bt = track[a:b + 1].copy() + np.stack([dxs, dys], 1)
    sigs = [L.signature(i) for i in seq]; n = len(seq); res = []
    for (w0, w1) in windows:
        for Lg in range(lmin, lmax + 1):
            for s0 in range(max(2, w0 - a), w1 - a - Lg + 1):
                res.append((L.frame_dist(sigs[s0], sigs[s0 + Lg]) + 0.5 * (L.frame_dist(sigs[s0 - 1], sigs[s0 + Lg - 1]) + L.frame_dist(sigs[s0 + 1], sigs[s0 + Lg + 1])) - 0.0004 * Lg, s0, Lg))
    res.sort(); cost, s0, Lg = res[0]; log(f'[{age}/walk_carry] échelle {scale:.3f} ; boucle : début {a + s0}, {Lg} images, coût {cost:.3f}')
    ys, xs = np.where(seq[s0 + Lg // 2][..., 3] > 128); x0, x1, y0, y1 = xs.min(), xs.max(), ys.min(), ys.max()
    loopf = L.loop_blend(seq, s0, Lg, 3, (x0 - 30, x0 + 0.30 * (x1 - x0), y0 - 30, y0 + 0.58 * (y1 - y0)))
    mo = bt[s0:s0 + Lg]
    out = [cv2.resize(f, None, fx=scale, fy=scale, interpolation=cv2.INTER_AREA) for f in loopf]
    gs = _ground_speed(out, 24.0) * 0.65; log(f'  vitesse d\'appui ≈ {gs:.0f} px/s (échelle de la marche)')
    out, bx0, by0 = _crop_final(out, fl * scale)
    ax = float(np.median([np.where(f[..., 3] > 128)[1].mean() for f in out])); ay = float(fl * scale - by0)
    mouths = np.stack([mo[:, 0] * scale - bx0, mo[:, 1] * scale - by0], 1)
    np.savez_compressed(os.path.join(OUT, age, 'walk_carry.npz'), frames=np.array(out), ax=ax, ay=ay, kind='side', fps=24.0, withers=FINAL_WITHERS, src_fur=np.array(L.fur_stats(out)), mouths=mouths, gspeed=gs)
    L.save_preview([out[i] for i in np.linspace(0, len(out) - 1, 8).astype(int)], os.path.join(OUT, age, 'walk_carry_preview.png'), bg=(60, 62, 74), cols=4, scale=0.5)
    log(f'  → {len(out)} images {out[0].shape[1]}x{out[0].shape[0]}, ancre ({ax:.0f},{ay:.0f})')

def _graft_tail(f, ay_f, donors, split_frac=0.24, feather=14):
    """Greffe de queue : remplace la zone « queue + croupe » de f par celle de l'image du clip donneur (même chien, même taille) la plus proche par la pose des pattes et du corps."""
    best = None; H, W = f.shape[:2]; mf = (f[..., 3] > 128).astype(np.float32)
    ys, xs = np.where(mf > 0); fx0, fx1 = xs.min(), xs.max()
    for (d, ay_d) in donors:
        dy = int(round(ay_f - ay_d)); dm = np.zeros((H, W), np.float32); h = min(H, d.shape[0] + max(dy, 0)); 
        canvas = np.zeros((H, W, 4), np.uint8); y0 = max(dy, 0); sy0 = max(-dy, 0); hh = min(d.shape[0] - sy0, H - y0)
        if hh <= 0: continue
        w = min(d.shape[1], W); canvas[y0:y0 + hh, 0:w] = d[sy0:sy0 + hh, 0:w]
        dm = (canvas[..., 3] > 128).astype(np.float32); dys, dxs = np.where(dm > 0)
        if len(dxs) == 0: continue
        dx0, dx1 = dxs.min(), dxs.max(); sp = dx0 + split_frac * (dx1 - dx0)
        tpl = dm[:, int(sp + 25):int(dx1) + 1]                                # corps sans queue (la partie droite)
        # recherche du décalage horizontal (±60 px) qui superpose le mieux le corps
        fm = mf; bestlocal = None
        for sx in range(-60, 61, 3):
            xa = int(sp + 25) + sx + int(fx0 - dx0); xb = xa + tpl.shape[1]
            if xa < 0 or xb > W: continue
            err = float(np.abs(fm[:, xa:xb] - tpl).mean())
            if bestlocal is None or err < bestlocal[0]: bestlocal = (err, sx)
        if bestlocal and (best is None or bestlocal[0] < best[0]): best = (bestlocal[0], canvas, sp, bestlocal[1], dx0)
    if best is None: return f
    err, canvas, sp, sx, dx0 = best; shift = sx + int(fx0 - dx0)
    M = np.float32([[1, 0, shift], [0, 1, 0]]); can = cv2.warpAffine(canvas, M, (W, H), flags=cv2.INTER_LINEAR); xsplit = sp + shift
    xx = np.arange(W, dtype=np.float32)[None, :]; wd = np.clip((xsplit + feather - xx) / (2 * feather), 0, 1)[..., None]       # 1 à gauche (donneur) → 0 à droite (original)
    a_f = f[..., 3:4].astype(np.float32) / 255 * (1 - wd); a_d = can[..., 3:4].astype(np.float32) / 255 * wd; ao = a_f + a_d * (1 - a_f)
    rgb = (f[..., :3] * a_f + can[..., :3] * a_d * (1 - a_f)) / np.maximum(ao, 1e-3)
    return np.dstack([rgb, ao * 255]).clip(0, 255).astype(np.uint8)

def make_variant(age, name, cache, rng, flip=False, kind='side', ref='walk', fps_src=24.0, lo=0.4, hi=1.8, xf=4, speed=1.0, track=True, edge=3, tail_region=True, floor_pct=99.5, gs_cal=0.65, donor=None, pad=130, fur=False):
    """Variante d'un clip existant à partir d'une vidéo détourée (cache .npy) : retourne si besoin, nettoie, calibre sur le clip de référence.
    Les images où le chien est coupé par le bord (queue) sont réparées par greffe de queue depuis le clip `donor` (même chien), puis on cherche la meilleure boucle."""
    keyed = np.load(cache, mmap_mode='r'); idx = list(range(rng[0], rng[1] + 1)); seq = [_gait_keep(_fur_only(np.array(keyed[i])) if fur else np.array(keyed[i])) for i in idx]
    if flip: seq = L.flip_h(seq)
    H, W = seq[0].shape[:2]
    def valid(f):
        xs = np.where((f[..., 3] > 128).any(0))[0]; ys = np.where((f[..., 3] > 128).any(1))[0]
        return len(xs) > 0 and xs.min() > edge and xs.max() < W - 1 - edge and ys.max() < H - 1 - edge
    ok = np.array([valid(f) for f in seq]); log(f'[{age}/{name}] {len(seq)} images, {int(ok.sum())} entières (pas coupées par le bord)')
    refd = np.load(os.path.join(OUT, age, ref + '.npz'))
    if kind == 'side': scale = _top_back(list(refd['frames'])) / _top_back([f for f, o in zip(seq, ok) if o][:40])
    else:
        hh = lambda f: (lambda ys: ys.max() - ys.min())(np.where(f[..., 3] > 128)[0])
        scale = float(np.median([hh(f) for f in refd['frames']])) / float(np.median([hh(f) for f, o in zip(seq, ok) if o]))
    fl = float(np.median([np.percentile(np.where(f[..., 3] > 128)[0], floor_pct) for f, o in zip(seq, ok) if o]))
    if track: cx, fy = L.track(seq, 10, 4); seq = [L._shift(f, W * 0.5 - x, fl - y) for f, x, y in zip(seq, cx, fy)]
    seq = [cv2.resize(f, None, fx=scale, fy=scale, interpolation=cv2.INTER_AREA) for f in seq]; fls = fl * scale
    if donor and (~ok).any():
        dd = np.load(os.path.join(OUT, age, donor + '.npz')); donors = [(f, float(dd['ay'])) for f in dd['frames']]
        seq = [np.pad(f, ((0, 0), (pad, 0), (0, 0))) for f in seq]; n_fix = 0
        for i in range(len(seq)):
            if not ok[i]: seq[i] = _graft_tail(seq[i], fls, donors); n_fix += 1
        log(f'  {n_fix} queues greffées depuis « {donor} »'); ok[:] = True
    else: pad = 0
    Hs = seq[0].shape[0]
    sigs = [L.signature(i) for i in seq]; n = len(seq); T = L.find_period(sigs, fps_src, lo=lo, hi=hi); log(f'  échelle {scale:.3f}, période ≈ {T} images ({T/fps_src:.2f} s)')
    cands = sorted({max(6, int(T * m)) for m in (0.95, 1.0, 1.05, 2 * 0.95, 2.0, 2 * 1.05)})
    res = []
    for Lg in cands:
        for s0 in range(3, n - Lg - 3):
            if not ok[s0 - 2:s0 + Lg + 3].all(): continue
            res.append((L.frame_dist(sigs[s0], sigs[s0 + Lg]) + 0.5 * (L.frame_dist(sigs[s0 - 1], sigs[s0 + Lg - 1]) + L.frame_dist(sigs[s0 + 1], sigs[s0 + Lg + 1])) + 0.0004 * Lg, s0, Lg))
    if not res: raise SystemExit('aucune boucle entière')
    res.sort(); cost, s0, Lg = res[0]; log(f'  boucle : début {idx[0] + s0}, {Lg} images, coût {cost:.3f}')
    region = None
    if tail_region and kind == 'side':
        ys, xs = np.where(seq[s0 + Lg // 2][..., 3] > 128); x0, x1, y0, y1 = xs.min(), xs.max(), ys.min(), ys.max(); region = (x0 - 30, x0 + 0.30 * (x1 - x0), y0 - 30, y0 + 0.58 * (y1 - y0))
    loopf = L.loop_blend(seq, s0, Lg, xf, region)
    out, fps_out = L.resample_loop(loopf, fps_src, 24, speed)
    gs = _ground_speed(out, fps_out) * gs_cal if kind == 'side' else 0.0
    out, bx0, by0 = _crop_final(out, fls)
    ax = float(np.median([np.where(f[..., 3] > 128)[1].mean() for f in out])) if kind == 'side' else float((W * 0.5 * scale + pad) - bx0); ay = float(fls - by0)
    np.savez_compressed(os.path.join(OUT, age, name + '.npz'), frames=np.array(out), ax=ax, ay=ay, kind=kind, fps=fps_out, withers=FINAL_WITHERS, src_fur=np.array(L.fur_stats(out)), gspeed=gs)
    L.save_preview([out[i] for i in np.linspace(0, len(out) - 1, 8).astype(int)], os.path.join(OUT, age, name + '_preview.png'), bg=(60, 62, 74), cols=4, scale=0.5)
    log(f'  → {len(out)} images {out[0].shape[1]}x{out[0].shape[0]}, ancre ({ax:.0f},{ay:.0f}), appui ≈ {gs:.0f} px/s')

def make_pet(age, cache='/tmp/work/pet_keyed.npy', f_end=240, loop_from=70, ref='stand_real'):
    """Caresse (vidéo 56eeb4de) : « pet_in » (le chien baisse la tête, une fois), « pet » (boucle : tête basse, queue qui bat, langue) et « pet_out » (relève la tête = pet_in à l'envers).
    Les trois clips partagent le même cadrage et la même ancre : ils s'enchaînent sans saut. Chien retourné pour regarder à droite."""
    keyed = np.load(cache, mmap_mode='r'); seq = L.flip_h([_gait_keep(np.array(keyed[i])) for i in range(0, f_end + 1)])
    H, W = seq[0].shape[:2]; refd = np.load(os.path.join(OUT, age, ref + '.npz'))
    scale = _top_back(list(refd['frames'])) / _top_back(seq[:30])
    fl = float(np.median([np.percentile(np.where(f[..., 3] > 128)[0], 99.5) for f in seq]))
    cx, fy = L.track(seq, 10, 4); seq = [L._shift(f, W * 0.5 - x, fl - y) for f, x, y in zip(seq, cx, fy)]
    seq = [cv2.resize(f, None, fx=scale, fy=scale, interpolation=cv2.INTER_AREA) for f in seq]; fls = fl * scale
    sigs = [L.signature(i) for i in seq]; n = len(seq); fps = 24.0
    T = L.find_period(sigs[loop_from:], fps, lo=0.5, hi=2.0); log(f'[{age}/pet] échelle {scale:.3f}, période ≈ {T} images')
    res = []
    for m in (0.95, 1.0, 1.05, 2 * 0.95, 2.0, 2 * 1.05):
        Lg = max(8, int(T * m))
        for s0 in range(loop_from, min(n - Lg - 3, 82)):
            res.append((L.frame_dist(sigs[s0], sigs[s0 + Lg]) + 0.5 * (L.frame_dist(sigs[s0 - 1], sigs[s0 + Lg - 1]) + L.frame_dist(sigs[s0 + 1], sigs[s0 + Lg + 1])) + 0.0004 * Lg, s0, Lg))
    res.sort(); cost, s0, Lg = res[0]; log(f'  boucle : début {s0}, {Lg} images, coût {cost:.3f}')
    ys, xs = np.where(seq[s0 + Lg // 2][..., 3] > 128); x0, x1, y0, y1 = xs.min(), xs.max(), ys.min(), ys.max(); region = (x0 - 30, x0 + 0.30 * (x1 - x0), y0 - 30, y0 + 0.58 * (y1 - y0))
    loopf = L.loop_blend(seq, s0, Lg, 4, region); pin = seq[30:s0 + 1]
    allf, bx0, by0 = _crop_final(pin + loopf, fls); pin_c, loop_c = allf[:len(pin)], allf[len(pin):]
    ax = float(np.median([np.where(f[..., 3] > 128)[1].mean() for f in loop_c])); ay = float(fls - by0)
    pout = pin_c[:max(10, 72 - 30)][::-1]
    for nm, fs in (('pet_in', pin_c), ('pet', loop_c), ('pet_out', pout)):
        np.savez_compressed(os.path.join(OUT, age, nm + '.npz'), frames=np.array(fs), ax=ax, ay=ay, kind='side', fps=fps, withers=FINAL_WITHERS, src_fur=np.array(L.fur_stats(fs)))
        L.save_preview([fs[i] for i in np.linspace(0, len(fs) - 1, 8).astype(int)], os.path.join(OUT, age, nm + '_preview.png'), bg=(60, 62, 74), cols=4, scale=0.5)
    log(f'  → pet_in {len(pin_c)}, pet {len(loop_c)}, pet_out {len(pout)} images ; ancre ({ax:.0f},{ay:.0f})')

def _fur_only(k):
    """Studio gris (sol, pieds d'éclairage) : pelage + zones sombres/roses liées, sol olive retiré (teinte plus neutre que le pelage)."""
    f = L.dog_only(k); r, g, b = [f[..., i].astype(np.int16) for i in range(3)]; v = np.maximum(np.maximum(r, g), b)
    keep = ((r - b) >= 36) | (v < 120); keep = cv2.morphologyEx(keep.astype(np.uint8), cv2.MORPH_OPEN, np.ones((3, 3), np.uint8))
    f = f.copy(); f[..., 3] = np.where(keep > 0, f[..., 3], 0); return f

def _gait_keep(f):
    """Plus grosse composante seulement (retire ombres au sol, taches)."""
    a = (f[..., 3] > 100).astype(np.uint8); n, lab, st, _ = cv2.connectedComponentsWithStats(a, 8)
    if n < 3: return f
    big = 1 + int(np.argmax(st[1:, cv2.CC_STAT_AREA])); g = f.copy(); g[..., 3] = np.where(cv2.dilate((lab == big).astype(np.uint8), np.ones((5, 5), np.uint8)) > 0, f[..., 3], 0); return g

if __name__ == '__main__':
    age = sys.argv[1]
    for name in sys.argv[2:]:
        if name == 'stand': make_stand(age)
        elif name == 'drink': make_drink(age)
        elif name == 'sleep': make_sleep(age)
        elif name == 'bed': make_bed(age)
        elif name == 'pet': make_pet(age)
        elif name == 'bark_up': make_variant(age, 'bark_up', '/tmp/work/v5_keyed.npy', (80, 114), flip=True, ref='stand_real', fps_src=24.0, lo=0.7, hi=1.4, tail_region=False, fur=True)
        elif name == 'pant_stand': make_variant(age, 'pant_stand', '/tmp/work/v5_keyed.npy', (26, 72), flip=True, ref='stand_real', fps_src=24.0, lo=0.7, hi=1.9, fur=True)
        elif name == 'eat': make_eat(age)
        elif name == 'roll': make_roll(age)
        elif name == 'lie': make_lie(age)
        elif name == 'turn': make_turn(age)
        elif name == 'pickup': make_pickup(age)
        elif name == 'front_stand_wag': make_variant(age, 'front_stand_wag', '/tmp/work/fwag_keyed.npy', (0, 191), kind='front', ref='front_stand', lo=0.5, hi=2.0, track=False, tail_region=False)
        elif name == 'front_bark': make_variant(age, 'front_bark', '/tmp/work/n1_keyed.npy', (146, 186), kind='front', ref='front_sit', lo=1.0, hi=1.7, track=False, tail_region=False)
        elif name == 'walk_b': make_variant(age, 'walk_b', '/tmp/work/walk2_keyed.npy', (0, 299), fps_src=30.0, lo=0.5, hi=1.6, donor='walk')
        elif name == 'walk_carry': make_carry(age)
        elif name == 'trot': make_gait(age, 'trot', (130, 230), speed=1.4)
        elif name == 'run': make_gait(age, 'run', (130, 230), speed=1.9, lean=-2.5)
        elif name == 'happy_sit': make_happy_sit(age)
        elif name in ('sit_profile', 'sit_front'): make_trans(age, name.split('_')[1])
        else: make_clip(age, name)
