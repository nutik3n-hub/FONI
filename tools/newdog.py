#!/usr/bin/env python3
"""Nouveau chien (v2) : fabrique les clips maîtres à partir des vidéos tournées avec LE MÊME chien (fond vert).
  python3 tools/newdog.py stand <video.mp4> [--t0 45] [--t1 240] [--loop 72-150]

Étapes : décodage → effacement d'un éventuel bouton « lecture ▶ » incrusté → détourage fond vert → un seul chien, sans ombre ni sol
         → échelle : la hauteur du dos (sol → dos, colonnes centrales) du chien debout vaut B_REF px, quelle que soit la distance de la caméra
         → boucle sans couture → rognage / ancrage (pieds posés sur la ligne du sol) → build/masters/v2/adult/<clip>.npz
Les clips maîtres alimentent tools/compose.py (variable d'environnement MASTERS_SUB=v2)."""
import os, sys, json, argparse
import numpy as np, cv2
sys.path.insert(0, os.path.dirname(__file__))
import chroma, ingest_lib as L

ROOT = os.path.join(os.path.dirname(__file__), '..')
OUT = os.path.join(ROOT, 'build', 'masters', 'v2', 'adult')
B_REF = 254.0            # hauteur du dos (sol → dos) du chien debout, en pixels de pack (même taille à l'écran que l'ancien pack)
FINAL_WITHERS = 230.0
def log(*a): print(*a, flush=True)

def decode_all(path):
    cap = cv2.VideoCapture(path); fps = cap.get(cv2.CAP_PROP_FPS); fr = []
    while True:
        ok, im = cap.read()
        if not ok: break
        fr.append(im)
    return np.array(fr), fps

def remove_overlay(fr):
    """Cherche un élément blanc fixe (bouton lecture ▶, logo) présent sur toutes les images et le retouche."""
    mn = fr[::2].min(axis=3).astype(np.float32); med = np.median(mn, axis=0); sd = mn.std(axis=0)
    cand = ((med > 205) & (sd < 12)).astype(np.uint8)
    n, lab, st, _ = cv2.connectedComponentsWithStats(cand, 8); m = np.zeros_like(cand)
    for j in range(1, n):
        if 30 < st[j, cv2.CC_STAT_AREA] < 6000: m[lab == j] = 255          # petit élément seulement (pas le fond)
    if m.sum() == 0: return fr, False
    m = cv2.dilate(m, np.ones((7, 7), np.uint8)); log(f'  élément incrusté effacé ({int((m > 0).sum())} px)')
    return np.array([cv2.inpaint(f, m, 4, cv2.INPAINT_TELEA) for f in fr]), True

def clean(f, floor_min=None):
    """Un seul chien. Silhouette = clé brute (composante principale, trous comblés : le ventre crème n'est pas « orange »),
    sauf près du sol où l'on garde seulement le pelage/les pattes (ombres, reflets, miettes de fond retirés)."""
    f = f.copy(); f[:14, :, 3] = 0                                                # bandeau noir en haut de ces vidéos
    g = L.dog_only(f, floor_y=None); a = f[..., 3] > 128
    core = g[..., 3] > 128
    n, lab, st, _ = cv2.connectedComponentsWithStats(core.astype(np.uint8), 8)
    if n < 2: return g
    big = 1 + int(np.argmax(st[1:, cv2.CC_STAT_AREA])); dog = (lab == big)
    floor = float(np.percentile(np.where(dog)[0], 99.7)); FLOORS.append(floor)
    if floor_min is not None: floor = max(floor, floor_min)      # tête baissée : le test « chien seul » peut perdre les pattes → sol connu du clip
    sil = cv2.morphologyEx(a.astype(np.uint8), cv2.MORPH_OPEN, np.ones((5, 5), np.uint8))
    n2, lab2, st2, _ = cv2.connectedComponentsWithStats(sil, 8); keepc = np.zeros_like(sil)
    for j in range(1, n2):
        if (lab2[dog] == j).any(): keepc[lab2 == j] = 1                      # les composantes de la clé qui contiennent le chien
    ff = cv2.morphologyEx(keepc, cv2.MORPH_CLOSE, cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (9, 9)))
    inv = (1 - ff).astype(np.uint8); n3, lab3, st3, _ = cv2.connectedComponentsWithStats(inv, 4)
    holes = np.zeros_like(ff)
    for j in range(1, n3):
        x0, y0, w0, h0 = st3[j, 0], st3[j, 1], st3[j, 2], st3[j, 3]
        if st3[j, cv2.CC_STAT_AREA] < 30000 and x0 > 0 and y0 > 0 and x0 + w0 < f.shape[1] and y0 + h0 < floor - 60: holes[lab3 == j] = 1   # trous intérieurs seulement
    S = (ff | holes) > 0
    yy = np.arange(f.shape[0])[:, None]; low = yy > floor - 45
    near = cv2.dilate(dog.astype(np.uint8), np.ones((3, 3), np.uint8)) > 0
    r_, g_, b_ = [f[..., i].astype(np.int16) for i in range(3)]; v_ = np.maximum(np.maximum(r_, g_), b_)
    solid = (((r_ - g_) > 14) & (b_ < g_ + 2)) | (v_ < 85)       # sol : l'ombre est gris-olive (r≈g), le pelage est orangé (r>g), les coussinets sont sombres
    solid = cv2.morphologyEx(solid.astype(np.uint8), cv2.MORPH_OPEN, np.ones((2, 2), np.uint8)) > 0                                                    # ombres du sol = pixels semi-transparents : retirés près du sol
    Ml = S & near & solid
    Ml = cv2.morphologyEx(Ml.astype(np.uint8), cv2.MORPH_OPEN, cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (9, 9))) > 0     # traînées fines d'ombre sous les pattes
    M = np.where(low, Ml, S) & (yy <= floor + 3)
    out = f.copy(); soft = cv2.GaussianBlur(M.astype(np.float32), (0, 0), 1.0)
    out[..., 3] = (f[..., 3].astype(np.float32) * np.clip(soft * 1.15, 0, 1)).astype(np.uint8)
    # sur les trous comblés, la clé était transparente : on rend ces pixels opaques
    hh = (holes > 0) & ~a & M
    if hh.any():
        rgb = cv2.inpaint(np.ascontiguousarray(f[..., :3]), cv2.dilate(hh.astype(np.uint8), np.ones((3, 3), np.uint8)) * 255, 5, cv2.INPAINT_TELEA); out[..., :3] = rgb
        out[..., 3] = np.where(hh, 255, out[..., 3])
    return out

def top_back(frames, w_lo=0.30, w_hi=0.72):
    hs = []
    for f in frames:
        a = f[..., 3] > 128; ys, xs = np.where(a); x0, x1 = xs.min(), xs.max(); cols = a[:, int(x0 + w_lo * (x1 - x0)):int(x0 + w_hi * (x1 - x0))]
        top = np.where(cols.any(1))[0].min(); hs.append(np.percentile(ys, 99.5) - top)
    return float(np.median(hs))

AREA_REF = 41094.0       # surface du corps (sans la queue) du chien debout `stand` en px de pack : tous les clips sont calés dessus (même chien = même corpulence)
def body_area(frames, step=3):
    r = []
    for f in frames[::step]:
        a = f[..., 3] > 128; ys, xs = np.where(a); x0, x1 = xs.min(), xs.max(); r.append(a[:, int(x0 + 0.28 * (x1 - x0)):].sum())
    return float(np.median(r))

def calib_scale(seq, scale, ref=None):
    """Affine l'échelle (déduite du dos) pour que la surface du corps égale celle de `stand` : les vidéos générées n'ont pas toutes exactement les mêmes proportions."""
    sm = [cv2.resize(f, None, fx=scale, fy=scale, interpolation=cv2.INTER_AREA) for f in seq[::4]]
    k = ((ref or AREA_REF) / body_area(sm, 1)) ** 0.5; log(f'  calage corpulence : ×{k:.3f} (échelle {scale:.3f} → {scale * k:.3f})'); return scale * k

FLOORS = []
def ball_mask(bgr):
    """Balle de tennis jaune-vert de la vidéo (teinte entre le fond vert et le pelage orangé) : retirée, le moteur dessine la vraie balle."""
    hsv = cv2.cvtColor(bgr, cv2.COLOR_BGR2HSV); h, s_, v = hsv[..., 0], hsv[..., 1], hsv[..., 2]
    m = ((h >= 27) & (h <= 44) & (s_ > 110) & (v > 140)).astype(np.uint8)
    return cv2.dilate(m, cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (9, 9))) > 0

def keyed_clean(path, cache):
    if os.path.exists(cache): return np.load(cache)
    fr, fps = decode_all(path); log(f'  {len(fr)} images @ {fps:g} fps, {fr.shape[2]}x{fr.shape[1]}')
    fr, _ = remove_overlay(fr)
    keys = []
    for f in fr:
        kf = chroma.key(f[..., ::-1].copy())
        if os.environ.get('BALL'):
            bm = ball_mask(f); kf = kf.copy(); kf[..., 3][bm] = 0
        keys.append(kf)
    del FLOORS[:]; k = [clean(kf) for kf in keys]
    if os.environ.get('FLOORFIX'):
        fm = float(np.percentile(FLOORS, 70)); log(f'  sol de référence {fm:.0f}')
        k = [clean(kf, fm) if fl < fm - 4 else kk for kf, kk, fl in zip(keys, k, list(FLOORS))]
    k = np.array(k); np.save(cache, k); return k

FUR_REF = (128.6, 9.2, 25.8)      # (L, a, b) moyens du pelage de `stand` : référence de couleur de tous les clips
def normalize_fur(frames):
    """Même pelage partout : ramène la couleur moyenne du pelage de CHAQUE image à la référence (lumière différente d'une vidéo / d'un moment à l'autre).
    Décalage de couleur seulement (texture et contraste conservés), lissé dans le temps pour ne pas clignoter."""
    st = []
    for f in frames:
        lab = cv2.cvtColor(f[..., :3], cv2.COLOR_RGB2LAB).astype(np.float32); w = L.fur_weight(lab) * (f[..., 3] > 200)
        sw = max(float(w.sum()), 1.0); st.append([(lab[..., 0] * w).sum() / sw, ((lab[..., 1] - 128) * w).sum() / sw, ((lab[..., 2] - 128) * w).sum() / sw])
    st = np.array(st); from scipy.ndimage import gaussian_filter1d
    sm = gaussian_filter1d(st, 2.5, axis=0, mode='nearest'); d = np.array(FUR_REF)[None, :] - sm
    out = []
    for f, dd in zip(frames, d):
        lab = cv2.cvtColor(f[..., :3], cv2.COLOR_RGB2LAB).astype(np.float32); w = L.fur_weight(lab)[..., None]
        lab2 = lab + w * np.array([dd[0], dd[1], dd[2]], np.float32)[None, None, :]
        rgb = cv2.cvtColor(np.clip(lab2, 0, 255).astype(np.uint8), cv2.COLOR_LAB2RGB); out.append(np.dstack([rgb, f[..., 3]]))
    return out, st

def finish(name, seq, fps, scale, floor, kind='side', extra=None):
    out = [cv2.resize(f, None, fx=scale, fy=scale, interpolation=cv2.INTER_AREA) for f in seq]
    for f in out:                                                    # reste d'ombre sous les pattes : fine bande grise semi-transparente tout en bas
        a = f[..., 3]; ys = np.where((a > 128).any(1))[0]
        if len(ys) == 0: continue
        y1 = ys.max(); r_, g_ = f[..., 0].astype(np.int16), f[..., 1].astype(np.int16)
        zone = np.zeros(a.shape, bool); zone[max(0, y1 - 9):] = True
        f[..., 3] = np.where(zone & (a < 225) & (np.abs(r_ - g_) < 10), 0, a)
    for f in out:                                                    # miettes isolées
        m = (f[..., 3] > 40).astype(np.uint8); n_, lab_, st_, _ = cv2.connectedComponentsWithStats(m, 8)
        if n_ > 2:
            big = st_[1:, cv2.CC_STAT_AREA].max(); kill = np.isin(lab_, [j for j in range(1, n_) if st_[j, cv2.CC_STAT_AREA] < 0.01 * big]); f[..., 3][kill] = 0
    out, st0 = normalize_fur(out); log('  pelage avant calage (L,a,b) min/max : %s / %s' % (np.round(st0.min(0), 1), np.round(st0.max(0), 1)))
    bx0 = by0 = 10**9; bx1 = by1 = -1
    for f in out:
        ys, xs = np.where(f[..., 3] > 10)
        if len(xs): bx0 = min(bx0, xs.min()); bx1 = max(bx1, xs.max()); by0 = min(by0, ys.min()); by1 = max(by1, ys.max())
    pad = 6; bx0 = max(0, bx0 - pad); by0 = max(0, by0 - pad); bx1 += pad; by1 += pad
    out = [np.ascontiguousarray(f[by0:by1 + 1, bx0:bx1 + 1]) for f in out]
    cxs = [np.where(f[..., 3] > 128)[1].mean() for f in out if (f[..., 3] > 128).any()]
    ax = float(np.median(cxs)); ay = float(floor * scale - by0)
    os.makedirs(OUT, exist_ok=True)
    np.savez_compressed(os.path.join(OUT, name + '.npz'), frames=np.array(out), ax=ax, ay=ay, kind=kind, fps=fps, withers=FINAL_WITHERS, src_fur=np.array(L.fur_stats(out)), **(extra or {}))
    L.save_preview([out[i] for i in np.linspace(0, len(out) - 1, 8).astype(int)], os.path.join(OUT, name + '_preview.png'), bg=(60, 62, 74), cols=4, scale=0.5)
    log(f'  → {name}: {len(out)} images {out[0].shape[1]}x{out[0].shape[0]}, ancre ({ax:.0f},{ay:.0f}), échelle {scale:.3f}')

def cmd_stand(a):
    k = keyed_clean(a.video, '/tmp/nd/stand_a73959d2_clean.npy')
    seq = list(k[a.t0:a.t1]); fps = 24.0
    floor = float(np.median([np.where(f[..., 3] > 128)[0].max() for f in seq]))
    back = top_back(seq[::6]); scale = B_REF / back; log(f'  sol y={floor:.0f}, dos {back:.0f}px → échelle {scale:.3f}')
    # boucle : début s, longueur Lg dont la dernière image ressemble à la première
    sc = [cv2.resize(f, None, fx=scale, fy=scale, interpolation=cv2.INTER_AREA) for f in seq]
    sigs = [L.signature(f) for f in sc]; lo, hi = [int(v) for v in a.loop.split('-')]; res = []
    for Lg in range(lo, hi, 2):
        for s in range(2, len(sc) - Lg - 3, 2):
            res.append((L.frame_dist(sigs[s], sigs[s + Lg]) + 0.5 * (L.frame_dist(sigs[s - 1], sigs[s + Lg - 1]) + L.frame_dist(sigs[s + 1], sigs[s + Lg + 1])) - 0.00004 * Lg, s, Lg))
    res.sort(); c, s, Lg = res[0]; log(f'  boucle : début {s}, {Lg} images ({Lg / fps:.1f} s), coût {c:.3f}')
    loop = L.loop_blend(seq, s, Lg, 10)
    finish('stand', loop, fps, scale, floor)

def cmd_loop(a):
    """Clip bouclé générique (stand_b, …) : même échelle que `stand` (dos du chien debout), boucle choisie automatiquement."""
    seq = prep_seq(a); fps = 24.0
    floor = float(np.median([np.percentile(np.where(f[..., 3] > 128)[0], 99.5) for f in seq]))
    back = top_back(seq[::6]) if a.back <= 0 else a.back
    if a.refclip:                                                    # clip assis : surface du corps = celle du chien assis de `sit_down` (même pose → comparable)
        rf = np.load(os.path.join(OUT, a.refclip + '.npz'))['frames']; scale = calib_scale(seq, B_REF / back, ref=body_area(list(rf[-15:]), 1))
    else: scale = calib_scale(seq, B_REF / back)
    log(f'  sol y={floor:.0f}, dos {back:.0f}px → échelle {scale:.3f}')
    sc = [cv2.resize(f, None, fx=scale, fy=scale, interpolation=cv2.INTER_AREA) for f in seq]
    sigs = [L.signature(f) for f in sc]; lo, hi = [int(v) for v in a.loop.split('-')]; res = []
    for Lg in range(lo, hi, 2):
        for s in range(2, len(sc) - Lg - 3, 2):
            res.append((L.frame_dist(sigs[s], sigs[s + Lg]) + 0.5 * (L.frame_dist(sigs[s - 1], sigs[s + Lg - 1]) + L.frame_dist(sigs[s + 1], sigs[s + Lg + 1])) - 0.00004 * Lg, s, Lg))
    res.sort(); c, s, Lg = res[0]; log(f'  boucle : début {s}, {Lg} images ({Lg / fps:.1f} s), coût {c:.3f}')
    sg = [L.signature(f) for f in seq]; stp = float(np.mean([L.frame_dist(sg[i], sg[i + 1]) for i in range(len(seq) - 1)]))
    seam = L.frame_dist(sg[s], sg[s + Lg]); log(f'  couture {seam:.3f} (pas moyen {stp:.3f})')
    loop = [f.copy() for f in seq[s:s + Lg]] if seam < 1.5 * stp else L.loop_blend(seq, s, Lg, 10)      # couture déjà invisible : aucun fondu (pas de fantômes)
    finish(a.name or a.cmd, loop, fps, scale, floor)

def ground_speed(frames, fps):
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

def cmd_gait(a):
    """Allure bouclée (walk, trot, run) : chien suivi par la caméra → on stabilise la dérive lente, on mesure la vitesse au sol, on boucle sur 1 ou 2 cycles."""
    k = keyed_clean(a.video, '/tmp/nd/' + a.name + '_' + os.path.basename(a.video)[:8] + '_clean.npy')
    seq = [f.copy() for f in k[a.t0:a.t1]]
    for f in seq: f[:14, :, 3] = 0                                   # bandeau noir du haut de la vidéo
    if a.feather_top:                                                # queue coupée par le haut : on l'estompe sur `feather_top` px
        rr = np.clip((np.arange(f.shape[0]) - 14) / float(a.feather_top), 0, 1); rr = rr * rr * (3 - 2 * rr)
        for f in seq:
            m0 = f[14:17, :, 3] > 128
            if m0.any():
                xs_ = np.where(f[..., 3].max(0) > 128)[0]; xcut = xs_.min() + 0.45 * (xs_.max() - xs_.min())      # seulement la queue (partie arrière)
                cx = np.where(m0.any(0))[0]
                if cx.min() < xcut:
                    cw = np.clip((xcut + 30 - np.arange(f.shape[1])) / 60.0, 0, 1)
                    mult = 1 - cw[None, :] * (1 - rr[:, None]); f[..., 3] = (f[..., 3] * mult).astype(np.uint8)
    if a.feather:                                                    # bout de queue coupé par le bord gauche : on l'estompe sur `feather` px (pointe de poils qui s'efface)
        ramp = np.clip(np.arange(f.shape[1]) / float(a.feather), 0, 1); ramp = ramp * ramp * (3 - 2 * ramp)
        for f in seq:
            if (f[:, :3, 3] > 128).any(): f[..., 3] = (f[..., 3] * ramp[None, :]).astype(np.uint8)
    fps = 24.0; H, W = seq[0].shape[:2]
    floor = float(np.median([np.percentile(np.where(f[..., 3] > 128)[0], 99.5) for f in seq]))
    seq = L.stabilize(seq, W * 0.5, floor, sx=10, sy=4)
    back = top_back(seq[::4]) if a.back <= 0 else a.back; scale = calib_scale(seq, B_REF / back)
    gs = ground_speed(seq, fps) * scale; log(f'  dos {back:.0f}px → échelle {scale:.3f} ; vitesse au sol ≈ {gs:.0f} px/s')
    sigs = [L.signature(f) for f in seq]; n = len(seq); T = L.find_period(sigs, fps, lo=0.3, hi=1.6); log(f'  période ≈ {T} images ({T / fps:.2f} s)')
    res = []
    for Lg in (T - 1, T, T + 1, 2 * T - 1, 2 * T, 2 * T + 1):
        for s0 in range(3, n - Lg - 3):
            d1 = L.frame_dist(sigs[s0], sigs[s0 + Lg]) + 0.5 * (L.frame_dist(sigs[s0 - 1], sigs[s0 + Lg - 1]) + L.frame_dist(sigs[s0 + 1], sigs[s0 + Lg + 1]))
            res.append((d1 + 0.0004 * Lg, s0, Lg))
    step = float(np.mean([L.frame_dist(sigs[i], sigs[i + 1]) for i in range(n - 1)]))
    raw = sorted((L.frame_dist(sigs[s_], sigs[s_ + g_]), s_, g_) for g_ in range(max(10, T - 3), min(n - 8, 3 * T + 4)) for s_ in range(3, n - g_ - 3))[:6]
    log('  couture brute (≈ pas moyen %.3f) : ' % step + ' '.join('Lg%d@%d=%.3f' % (g_, s_, c_) for c_, s_, g_ in raw))
    res.sort(); c, s0, Lg = res[0]; log(f'  boucle auto : début {s0}, {Lg} images, coût {c:.3f}')
    if a.legs:                                                       # boucle choisie sur les PATTES (phase de la foulée) : la queue seule ne doit pas décider
        def legsig(f): y1 = int(floor) + 1; g = f[max(0, y1 - int(0.42 * back)):y1].copy(); return L.signature(g)
        ls = [legsig(f) for f in seq]; cand = []
        for g_ in range(14, min(n - 8, 60)):
            for s_ in range(3, n - g_ - 3):
                dl = L.frame_dist(ls[s_], ls[s_ + g_]) + 0.5 * (L.frame_dist(ls[s_ - 1], ls[s_ + g_ - 1]) + L.frame_dist(ls[s_ + 1], ls[s_ + g_ + 1]))
                cand.append((dl + 0.6 * L.frame_dist(sigs[s_], sigs[s_ + g_]) - 0.0005 * g_, s_, g_))
        cand.sort(); log('  pattes : ' + ' '.join('Lg%d@%d=%.3f' % (g_, s_, c_) for c_, s_, g_ in cand[:6]))
        if not a.lg: _, s0, Lg = cand[0]; a.lg, a.s0 = Lg, s0
    if a.lg: Lg, s0 = a.lg, a.s0; log(f'  boucle imposée : début {s0}, {Lg} images')
    loop = L.loop_blend(seq, s0, Lg, a.xf) if a.xf else [f.copy() for f in seq[s0:s0 + Lg]]
    finish(a.name, loop, fps, scale, floor, extra=dict(gspeed=gs))

def prep_seq(a):
    k = keyed_clean(a.video, '/tmp/nd/' + a.name + '_' + os.path.basename(a.video)[:8] + '_clean.npy')
    seq = [f.copy() for f in k[a.t0:a.t1]]
    for f in seq: f[:14, :, 3] = 0
    if a.feather_top:
        rr = np.clip((np.arange(seq[0].shape[0]) - 14) / float(a.feather_top), 0, 1); rr = rr * rr * (3 - 2 * rr)
        for f in seq:
            m0 = f[14:17, :, 3] > 128
            if m0.any():
                xs_ = np.where(f[..., 3].max(0) > 128)[0]; xcut = xs_.min() + 0.45 * (xs_.max() - xs_.min()); cx = np.where(m0.any(0))[0]
                if cx.min() < xcut:
                    cw = np.clip((xcut + 30 - np.arange(f.shape[1])) / 60.0, 0, 1); f[..., 3] = (f[..., 3] * (1 - cw[None, :] * (1 - rr[:, None]))).astype(np.uint8)
    if a.feather:
        ramp = np.clip(np.arange(seq[0].shape[1]) / float(a.feather), 0, 1); ramp = ramp * ramp * (3 - 2 * ramp)
        for f in seq:
            if (f[:, :3, 3] > 128).any(): f[..., 3] = (f[..., 3] * ramp[None, :]).astype(np.uint8)
    for f in seq:                                                    # queue coupée par le bord droit (chien qui marche vers la gauche)
        if (f[:, -3:, 3] > 128).any():
            ramp = np.clip((f.shape[1] - 1 - np.arange(f.shape[1])) / 60.0, 0, 1); ramp = ramp * ramp * (3 - 2 * ramp); f[..., 3] = (f[..., 3] * ramp[None, :]).astype(np.uint8)
    return seq

def cmd_trans(a):
    """Clip non bouclé (walk_stop, walk_start, …) : même traitement que l'allure, sans boucle ; l'échelle se cale sur la corpulence de `stand`."""
    seq = prep_seq(a); fps = 24.0; H, W = seq[0].shape[:2]
    floor = float(np.median([np.percentile(np.where(f[..., 3] > 128)[0], 99.5) for f in seq]))
    trk_x, trk_y = L.track(seq, 10, 4)
    seq = L.stabilize(seq, W * 0.5, floor, sx=10, sy=4)
    cs = slice(*[int(v) if v else None for v in a.calib.split(':')]); back = top_back(seq[cs][::3]); scale = calib_scale(seq[cs], B_REF / back, ref=(body_area(list(np.load(os.path.join(OUT, a.ref + '.npz'))['frames'][-15:]), 1) if a.ref else None))
    if a.calib2:                                                     # clip qui relie deux poses (debout / assis) : compromis entre le calage de chaque extrémité
        c2 = slice(*[int(v) if v else None for v in a.calib2.split(':')]); s2 = calib_scale(seq[c2], B_REF / top_back(seq[c2][::3]), ref=(body_area(list(np.load(os.path.join(OUT, a.ref2 + '.npz'))['frames'][-15:]), 1) if a.ref2 else None)); log(f'  calage extrémité 2 : {s2:.3f}'); scale = (scale * s2) ** 0.5
    if a.front:                                                      # vue de face : la surface du corps n'est pas comparable à celle du profil → on cale la HAUTEUR (sol → sommet de la tête, chien debout) sur celle de `stand`
        hh = lambda fr: float(np.median([np.percentile(np.where(f[..., 3] > 128)[0], 99.5) - np.percentile(np.where(f[..., 3] > 128)[0], 0.3) for f in fr]))
        ref_h = hh(list(np.load(os.path.join(OUT, (a.ref or 'stand') + '.npz'))['frames'])[::4]); my_h = hh(seq[cs][::2]); scale = ref_h / my_h * a.k; log(f'  vue de face : hauteur calée sur stand ({my_h:.0f}px → {ref_h:.0f}px) échelle {scale:.3f}')
    gs = ground_speed(seq[:a.gs_n], fps) * scale
    log(f'  {len(seq)} images, échelle {scale:.3f}, vitesse au sol au début ≈ {gs:.0f} px/s')
    finish(a.name, seq, fps, scale, floor, kind=('front' if a.front else 'side'), extra=dict(gspeed=gs, trk_x=np.array(trk_x) * scale))

if __name__ == '__main__':
    ap = argparse.ArgumentParser(); sp = ap.add_subparsers(dest='cmd')
    p = sp.add_parser('stand'); p.add_argument('video'); p.add_argument('--t0', type=int, default=45); p.add_argument('--t1', type=int, default=240); p.add_argument('--loop', default='72-150')
    p = sp.add_parser('loop'); p.add_argument('video'); p.add_argument('--name', default='stand_b'); p.add_argument('--t0', type=int, default=0); p.add_argument('--t1', type=int, default=241); p.add_argument('--loop', default='72-150'); p.add_argument('--back', type=float, default=0); p.add_argument('--refclip', default=''); p.add_argument('--feather', type=int, default=0); p.add_argument('--feather_top', type=int, default=0)
    p = sp.add_parser('gait'); p.add_argument('video'); p.add_argument('--name', default='trot'); p.add_argument('--t0', type=int, default=12); p.add_argument('--t1', type=int, default=121); p.add_argument('--back', type=float, default=0); p.add_argument('--lg', type=int, default=0); p.add_argument('--s0', type=int, default=0); p.add_argument('--xf', type=int, default=0); p.add_argument('--feather', type=int, default=0); p.add_argument('--feather_top', type=int, default=0); p.add_argument('--legs', type=int, default=0)
    p = sp.add_parser('trans'); p.add_argument('video'); p.add_argument('--name', required=True); p.add_argument('--t0', type=int, default=2); p.add_argument('--t1', type=int, default=121); p.add_argument('--feather', type=int, default=0); p.add_argument('--feather_top', type=int, default=0); p.add_argument('--gs_n', type=int, default=40); p.add_argument('--calib', default=':'); p.add_argument('--ref', default=''); p.add_argument('--calib2', default=''); p.add_argument('--ref2', default=''); p.add_argument('--front', type=int, default=0); p.add_argument('--k', type=float, default=1.0)
    a = ap.parse_args()
    {'trans': cmd_trans, 'stand': cmd_stand, 'loop': cmd_loop, 'gait': cmd_gait}[a.cmd](a)
