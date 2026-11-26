"""Briques communes de fabrication des packs « Réel » à partir de vidéos de goldens (détourage, recoloration, retiming, boucles)."""
import subprocess, json, os, sys
import numpy as np, cv2
sys.path.insert(0, os.path.dirname(__file__))
import chroma

def probe(path):
    r = subprocess.run(['ffprobe','-v','error','-select_streams','v:0','-show_entries','stream=width,height,r_frame_rate,duration','-of','json',path], capture_output=True, text=True)
    s = json.loads(r.stdout)['streams'][0]; n, d = s['r_frame_rate'].split('/')
    return int(s['width']), int(s['height']), float(n)/float(d), float(s['duration'])

def decode(path, t0, t1, width):
    """Images RGB (uint8) de [t0,t1] à la cadence d'origine, redimensionnées à `width` de large."""
    W, H, fps, dur = probe(path); h = int(round(H*width/W/2))*2
    cmd = ['ffmpeg','-v','error','-ss',str(t0),'-t',str(t1-t0),'-i',path,'-vf',f'scale={width}:{h}:flags=lanczos','-f','rawvideo','-pix_fmt','rgb24','-']
    raw = subprocess.run(cmd, capture_output=True).stdout
    fr = np.frombuffer(raw, np.uint8).reshape(-1, h, width, 3)
    return [f.copy() for f in fr], fps

_sess = None
def rembg_key(rgb):
    global _sess
    from rembg import new_session, remove
    if _sess is None: _sess = new_session('isnet-general-use')
    from PIL import Image
    out = np.array(remove(Image.fromarray(rgb), session=_sess).convert('RGBA'))
    a = out[..., 3].astype(np.float32)                       # resserre le contour d'1 pixel (supprime le liseré clair du décor) puis l'adoucit
    a = cv2.erode(a, cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (3, 3))); a = cv2.GaussianBlur(a, (0, 0), 0.7)
    out[..., 3] = np.clip((a - 12) * 1.08, 0, 255).astype(np.uint8)
    return out

def key_frames(frames, mode, strength=None):
    if mode == 'chroma':
        s = strength if strength else float(np.median([chroma.bg_strength(f) for f in frames[::max(1, len(frames)//8)]]))
        return [chroma.key(f, s) for f in frames]
    return [rembg_key(f) for f in frames]

def mask_stats(rgba):
    m = rgba[...,3] > 128; ys, xs = np.where(m)
    if len(xs) == 0: return None
    return xs.min(), xs.max(), ys.min(), ys.max()

def fur_weight(lab):
    """Poids « pelage » : orange/jaune (b > a), ni noir (truffe, yeux) ni rose (langue)."""
    L, a, b = lab[...,0], lab[...,1]-128, lab[...,2]-128
    w = np.clip((b - a - 2) / 14, 0, 1) * np.clip((L - 40) / 35, 0, 1)
    return cv2.GaussianBlur(w.astype(np.float32), (0,0), 1.2)

# robes cibles : (L, a, b) moyens du pelage (LAB OpenCV, a/b centrés) + contrastes (L, a, b) relatifs à la source
COATS = {
    'caramel': {'mean': (154, 4.3, 32.4), 'c': (1.0, 1.0, 1.0)},
    'white':   {'mean': (214, 2.0, 18.0), 'c': (0.55, 0.48, 0.56)},
    'brown':   {'mean': (122, 11.0, 27.0), 'c': (0.85, 1.25, 0.88)},
}
def fur_stats(frames):
    acc = np.zeros(4)
    for rgba in frames[::max(1, len(frames)//12)]:
        lab = cv2.cvtColor(rgba[..., :3], cv2.COLOR_RGB2LAB).astype(np.float32); w = fur_weight(lab) * (rgba[..., 3] > 200)
        acc += [w.sum(), (lab[..., 0]*w).sum(), ((lab[..., 1]-128)*w).sum(), ((lab[..., 2]-128)*w).sum()]
    return acc[1]/acc[0], acc[2]/acc[0], acc[3]/acc[0]

def recolor(rgba, coat, src):
    """Ramène le pelage de `rgba` à la robe `coat` (src = (L,a,b) moyens de la source), en gardant ombres, reflets et texture."""
    spec = COATS[coat]; Lt, at, bt = spec['mean']; cL, ca, cb = spec['c']
    lab = cv2.cvtColor(rgba[..., :3], cv2.COLOR_RGB2LAB).astype(np.float32); w = fur_weight(lab) * (rgba[..., 3] > 8)
    L, a, b = lab[..., 0], lab[..., 1]-128, lab[..., 2]-128
    L2 = Lt + (L - src[0]) * cL; a2 = at + (a - src[1]) * ca; b2 = bt + (b - src[2]) * cb
    lab2 = np.dstack([L*(1-w) + L2*w, 128 + a*(1-w) + a2*w, 128 + b*(1-w) + b2*w])
    out = cv2.cvtColor(np.clip(lab2, 0, 255).astype(np.uint8), cv2.COLOR_LAB2RGB)
    return np.dstack([out, rgba[..., 3]])

def fur_mean_L(rgba):
    lab = cv2.cvtColor(rgba[...,:3], cv2.COLOR_RGB2LAB).astype(np.float32); w = fur_weight(lab) * (rgba[...,3] > 200)
    return float((lab[...,0]*w).sum() / max(w.sum(), 1))

def save_preview(rgba_list, path, bg=(255, 0, 255), cols=4, scale=0.5):
    tiles = []
    for im in rgba_list:
        h, w = im.shape[:2]; a = im[...,3:4].astype(np.float32)/255; comp = (im[...,:3]*a + np.array(bg, np.float32)*(1-a)).astype(np.uint8)
        tiles.append(cv2.resize(comp, (int(w*scale), int(h*scale)), interpolation=cv2.INTER_AREA))
    rows = [np.hstack(tiles[i:i+cols] + [np.zeros_like(tiles[0])]*(cols-len(tiles[i:i+cols]))) for i in range(0, len(tiles), cols)]
    cv2.imwrite(path, cv2.cvtColor(np.vstack(rows), cv2.COLOR_RGB2BGR))


# ---------------------------------------------------------------- alignement, boucles, retiming
from scipy.ndimage import gaussian_filter1d

def _shift(rgba, dx, dy):
    h, w = rgba.shape[:2]; M = np.float32([[1, 0, dx], [0, 1, dy]])
    return cv2.warpAffine(rgba, M, (w, h), flags=cv2.INTER_CUBIC, borderMode=cv2.BORDER_CONSTANT, borderValue=(0, 0, 0, 0))

def flip_h(frames): return [np.ascontiguousarray(f[:, ::-1]) for f in frames]

def track(frames, sx=12, sy=5, mode='feet'):
    """Position lissée du chien (centre de masse x, ligne de sol y) → décalages pour le garder immobile dans le cadre."""
    cx, fy = [], []
    for im in frames:
        ys, xs = np.where(im[..., 3] > 128)
        cx.append(xs.mean() if len(xs) else np.nan); fy.append(np.percentile(ys, 99.5) if len(ys) else np.nan)
    cx = np.array(cx); fy = np.array(fy)
    cx = np.where(np.isnan(cx), np.nanmean(cx), cx); fy = np.where(np.isnan(fy), np.nanmean(fy), fy)
    return gaussian_filter1d(cx, sx, mode='nearest'), gaussian_filter1d(fy, sy, mode='nearest')

def stabilize(frames, target_x, target_y, sx=12, sy=5, keep_y=False):
    """Recentre chaque image sur (target_x, target_y). Suppression de la dérive lente (caméra qui suit le chien)."""
    cx, fy = track(frames, sx, sy)
    ref_x = float(np.mean(cx)); ref_y = float(np.mean(fy))
    out = []
    for im, x, y in zip(frames, cx, fy):
        out.append(_shift(im, target_x - x + (ref_x - ref_x), (target_y - y) if not keep_y else (target_y - ref_y)))
    return out

def signature(im, w=160):
    h = int(im.shape[0] * w / im.shape[1]); a = cv2.resize(im, (w, h), interpolation=cv2.INTER_AREA).astype(np.float32) / 255
    return a[..., :3] * a[..., 3:4], a[..., 3]

def frame_dist(sa, sb): return float(np.abs(sa[0] - sb[0]).mean() + 0.5 * np.abs(sa[1] - sb[1]).mean())

def find_period(sigs, fps, lo=0.5, hi=2.6):
    """Période de mouvement (en images) = premier creux marqué de l'autocorrélation."""
    n = len(sigs); res = []
    for lag in range(int(lo * fps), min(int(hi * fps), n - 4)):
        res.append((lag, np.mean([frame_dist(sigs[i], sigs[i + lag]) for i in range(0, n - lag, 2)])))
    lags = np.array([r[0] for r in res]); d = np.array([r[1] for r in res])
    best = None
    for i in range(1, len(d) - 1):
        if d[i] < d[i-1] and d[i] <= d[i+1] and (d[i] < 0.75 * np.median(d)):
            best = lags[i]; break
    return int(best) if best else int(lags[np.argmin(d)])

def best_loop(sigs, L_candidates, margin=2):
    """Meilleur (début, longueur) : la dernière image + 1 doit ressembler à la première (et les vitesses aussi)."""
    n = len(sigs); best = (1e9, 0, 0)
    for L in L_candidates:
        for s in range(margin, n - L - margin):
            c = frame_dist(sigs[s], sigs[s + L]) + 0.5 * (frame_dist(sigs[s-1], sigs[s+L-1]) + frame_dist(sigs[s+1], sigs[s+L+1]))
            if c < best[0]: best = (c, s, L)
    return best

def retime(frames, fps_src, fps_out, speed=1.0):
    """Rééchantillonne à fps_out ; speed>1 accélère (vidéo au ralenti → vitesse normale). Mélange linéaire entre images voisines."""
    n = len(frames); dur = (n - 1) / fps_src; m = int(dur * fps_out / speed)
    out = []
    for k in range(m):
        t = k * speed / fps_out * fps_src; i = int(t); f = t - i; j = min(i + 1, n - 1)
        if f < 0.02 or i == j: out.append(frames[i])
        else:
            a, b = frames[i].astype(np.float32), frames[j].astype(np.float32); al = a[..., 3:4] * (1 - f) + b[..., 3:4] * f
            rgb = (a[..., :3] * a[..., 3:4] * (1 - f) + b[..., :3] * b[..., 3:4] * f) / np.maximum(al, 1e-3)
            out.append(np.dstack([rgb, al]).clip(0, 255).astype(np.uint8))
    return out

def loop_crossfade(frames, k=3):
    """Adoucit la couture d'une boucle en fondant les k dernières images vers les k images qui précèdent la première."""
    return frames  # la sélection de la boucle est déjà « sans couture » ; réservé pour des cas difficiles


def loop_blend(frames, s, Lg, xf, region=None):
    """Boucle de Lg images à partir de s ; les xf dernières sont fondues vers les xf images qui précèdent s (couture invisible).
    region=(x0,x1,y0,y1) : le fondu ne s'applique que dans ce rectangle (adouci) — utile pour la queue d'un chien qui marche (les pattes ne doivent pas « fantômer »)."""
    M = None
    if region:
        h, w = frames[0].shape[:2]; M = np.zeros((h, w), np.float32); x0, x1, y0, y1 = [int(v) for v in region]; M[max(0, y0):y1, max(0, x0):x1] = 1
        M = cv2.GaussianBlur(M, (0, 0), 10)[..., None]
    out = []
    for j in range(Lg):
        f = frames[s + j].astype(np.float32)
        if j >= Lg - xf and s - Lg + j >= 0:
            w = (j - (Lg - xf) + 1) / (xf + 1); g = frames[s + j - Lg].astype(np.float32)
            if M is not None: w = w * M
            al = f[..., 3:4] * (1 - w) + g[..., 3:4] * w
            rgb = (f[..., :3] * f[..., 3:4] * (1 - w) + g[..., :3] * g[..., 3:4] * w) / np.maximum(al, 1e-3)
            f = np.dstack([rgb, al])
        out.append(f.clip(0, 255).astype(np.uint8))
    return out

def resample_loop(frames, fps_src, fps_out, speed=1.0):
    """Cadence de sortie : si la vitesse est normale on garde TOUTES les images d'origine (aucun mélange → pas de pattes fantômes) ;
    sinon, échantillonnage au plus proche (accélération d'une vidéo au ralenti), jamais de fondu entre images."""
    n = len(frames)
    if abs(speed - 1.0) < 1e-3: return list(frames), fps_src
    m = max(2, int(round(n / fps_src / speed * fps_out)))
    return [frames[int(k / m * n) % n] for k in range(m)], fps_out


# ---------------------------------------------------------------- vidéos « boit / mange » : retirer gamelle, reflets, gouttes ; réduire la langue
def dog_only(rgba, floor_y=None, dark_reach=16):
    """Garde uniquement le chien : pelage orangé, langue rose, et les zones sombres (truffe, yeux, babines) qui touchent le pelage.
    Retire la gamelle en inox, les reflets du sol, les gouttes d'eau. Renvoie l'image RGBA nettoyée."""
    r, g, b = [rgba[..., i].astype(np.int16) for i in range(3)]; a = rgba[..., 3]
    fur = (a > 100) & ((r - b) > 22) & (r > 90)
    tongue = (a > 100) & (r > 140) & ((r - g) > 40) & (b > g * 0.8)
    core = (fur | tongue).astype(np.uint8)
    core = cv2.morphologyEx(core, cv2.MORPH_OPEN, np.ones((3, 3), np.uint8))
    n, lab, stats, _ = cv2.connectedComponentsWithStats(core, 8)
    if n < 2: return rgba
    keep = np.zeros_like(core)
    areas = stats[1:, cv2.CC_STAT_AREA]; big = areas.max()
    for j in range(1, n):
        if stats[j, cv2.CC_STAT_AREA] > 0.04 * big: keep[lab == j] = 1                # le chien (+ gros morceaux liés : langue séparée…)
    reach = cv2.dilate(keep, cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (2 * dark_reach + 1, 2 * dark_reach + 1)))
    v = np.maximum(np.maximum(r, g), b)
    dark = (a > 100) & (v < 80) & (reach > 0)                                            # truffe, yeux, babines noires
    fg = ((keep > 0) | dark).astype(np.uint8)
    fg = cv2.morphologyEx(fg, cv2.MORPH_CLOSE, cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (7, 7)))
    soft = cv2.GaussianBlur(cv2.dilate(fg, np.ones((3, 3), np.uint8)).astype(np.float32), (0, 0), 1.2)
    out = rgba.copy(); out[..., 3] = (a.astype(np.float32) * np.clip(soft * 1.2, 0, 1)).astype(np.uint8)
    if floor_y is not None: out[int(floor_y) + 3:] = 0
    return out

def tongue_mask(rgba):
    r, g, b = [rgba[..., i].astype(np.int16) for i in range(3)]
    return ((rgba[..., 3] > 100) & (r > 140) & ((r - g) > 45) & (b > g * 0.82)).astype(np.uint8)

def shrink_tongue(rgba, factor=0.74, min_area=40):
    """Réduit la langue (rose) vers sa racine dans la gueule ; le vide laissé hors silhouette devient transparent, le vide dans la gueule est comblé."""
    t = tongue_mask(rgba)
    if t.sum() < min_area: return rgba
    t = cv2.dilate(t, np.ones((3, 3), np.uint8))
    n, lab, stats, _ = cv2.connectedComponentsWithStats(t, 8); j = 1 + np.argmax(stats[1:, cv2.CC_STAT_AREA]); comp = (lab == j)
    fg = rgba[..., 3] > 128; ys, xs = np.where(fg); x1 = xs.max()
    head = fg & (np.arange(fg.shape[1])[None, :] > x1 - 0.2 * (x1 - xs.min())); hy, hx = np.where(head); hc = (hx.mean(), hy.mean())
    cy, cx = np.where(comp); d = (cx - hc[0]) ** 2 + (cy - hc[1]) ** 2; k = np.argmin(d); root = (float(cx[k]), float(cy[k]))
    layer = rgba.copy(); layer[~comp] = 0
    M = np.float32([[factor, 0, root[0] * (1 - factor)], [0, factor, root[1] * (1 - factor)]])
    small = cv2.warpAffine(layer, M, (rgba.shape[1], rgba.shape[0]), flags=cv2.INTER_AREA)
    base = rgba.copy(); hole = comp & (np.hypot(np.arange(rgba.shape[1])[None, :] - root[0], np.arange(rgba.shape[0])[:, None] - root[1]) > 5)
    rest = fg & ~comp; closed = cv2.morphologyEx(rest.astype(np.uint8), cv2.MORPH_CLOSE, cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (19, 19))) > 0
    inside = hole & closed
    if inside.any():
        rgb = cv2.inpaint(np.ascontiguousarray(base[..., :3]), (inside * 255).astype(np.uint8), 4, cv2.INPAINT_TELEA); base[..., :3] = np.where(inside[..., None], rgb, base[..., :3])
    base[hole & ~inside, 3] = 0
    a0 = base[..., 3:4].astype(np.float32) / 255; a1 = small[..., 3:4].astype(np.float32) / 255; ao = a1 + a0 * (1 - a1)
    rgb = (small[..., :3] * a1 + base[..., :3] * a0 * (1 - a1)) / np.maximum(ao, 1e-3)
    return np.dstack([rgb, ao * 255]).clip(0, 255).astype(np.uint8)

def fade_cropped_edge(rgba, side='left', width=70):
    """Un élément coupé par le bord de l'image (queue) : on le fait disparaître en dégradé, comme un bout de queue emplumé."""
    h, w = rgba.shape[:2]; out = rgba.copy(); ramp = np.ones(w, np.float32)
    if side == 'left': ramp[:width] = np.linspace(0, 1, width) ** 1.3
    out[..., 3] = (out[..., 3] * ramp[None, :]).astype(np.uint8); return out


# ---------------------------------------------------------------- vidéo « dort dans un panier » : garder le chien, retirer panier bleu + coussin crème
def dog_in_bed(k, close=11, reach=7, strict=False, grow=7):
    """k : RGBA détouré du fond vert (chien + panier). Renvoie RGBA du chien seul : pelage doré + zones sombres liées (truffe, yeux, coussinets)."""
    r, g, b = [k[..., i].astype(np.int16) for i in range(3)]; a = k[..., 3]
    v = np.maximum(np.maximum(r, g), b); mn = np.minimum(np.minimum(r, g), b); sat = (v - mn) / np.maximum(v, 1)
    fur = (a > 128) & ((r - b) > 48) & (sat > 0.30) & (r > 110)
    if strict:   # graines strictes, étendues au pelage « tolérant » sur quelques pixels seulement : retire les miettes de coussin
        seed = ((a > 128) & ((r - b) > 62) & (sat > 0.40) & (r > 120)).astype(np.uint8); seed = cv2.morphologyEx(seed, cv2.MORPH_OPEN, np.ones((3, 3), np.uint8))
        near_seed = cv2.dilate(seed, cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (2 * grow + 1, 2 * grow + 1)))
        fur = fur & (near_seed > 0)
    m = cv2.morphologyEx(fur.astype(np.uint8), cv2.MORPH_OPEN, np.ones((3, 3), np.uint8))
    n, lab, st, _ = cv2.connectedComponentsWithStats(m, 8)
    if n < 2: return k
    big = st[1:, cv2.CC_STAT_AREA].max(); keep = np.zeros_like(m)
    for j in range(1, n):
        if st[j, cv2.CC_STAT_AREA] > 0.02 * big: keep[lab == j] = 1
    core = cv2.morphologyEx(keep, cv2.MORPH_CLOSE, cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (close, close)))
    # remplir les trous intérieurs (ventre clair pris pour du coussin)
    h, w = core.shape; ff = core.copy(); pad = np.pad(ff, 1); cv2.floodFill(pad, None, (0, 0), 2); holes = (pad[1:-1, 1:-1] == 0)
    core = (core | holes).astype(np.uint8)
    near = cv2.dilate(core, cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (2 * reach + 1, 2 * reach + 1)))
    navy = (b > r + 6) & (v < 140)
    dark = (a > 128) & (v < 95) & ~navy & (near > 0)
    fg = (core > 0) | dark
    fg = cv2.morphologyEx(fg.astype(np.uint8), cv2.MORPH_CLOSE, cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (5, 5)))
    soft = cv2.GaussianBlur(fg.astype(np.float32), (0, 0), 1.3)
    out = k.copy(); out[..., 3] = (np.minimum(a.astype(np.float32), 255) * np.clip(soft * 1.25 - 0.1, 0, 1)).astype(np.uint8)
    # le fond du « trou » rempli peut contenir du coussin/panier : on le teinte en pelage voisin
    bad = (core > 0) & ~fur & ((sat < 0.33) | navy)
    if bad.any():
        src = out[..., :3].copy(); msk = (bad * 255).astype(np.uint8)
        src[~((fur | dark))] = 0
        rgb = cv2.inpaint(np.ascontiguousarray(out[..., :3]), msk, 6, cv2.INPAINT_TELEA); out[..., :3] = np.where(bad[..., None], rgb, out[..., :3])
    return out
