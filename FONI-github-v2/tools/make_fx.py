"""Main + cœurs : détourage des images fournies (damier incrusté / fond blanc), nettoyage, légère retouche d'esthétique.
sortie : shared/fx/hand.png, shared/fx/heart_<n>.png (chaque cœur du planche, trié par taille)"""
import numpy as np, cv2, os, sys
ROOT = os.path.join(os.path.dirname(__file__), '..'); OUT = os.path.join(ROOT, 'shared', 'fx'); os.makedirs(OUT, exist_ok=True)

def hand():
    im = cv2.imread(os.path.join(ROOT, 'assets-src', 'hand-src.png'), cv2.IMREAD_UNCHANGED)[..., :3][..., ::-1].copy()
    hsv = cv2.cvtColor(im, cv2.COLOR_RGB2HSV).astype(np.int16); r, g, b = [im[..., i].astype(np.int16) for i in range(3)]
    sat = hsv[..., 1]; chroma = np.maximum(np.maximum(r, g), b) - np.minimum(np.minimum(r, g), b)
    skin = ((chroma > 18) | (np.maximum(np.maximum(r, g), b) < 200)).astype(np.uint8)       # damier = blanc / gris clair sans teinte
    skin = cv2.morphologyEx(skin, cv2.MORPH_OPEN, np.ones((3, 3), np.uint8)); n, lab, st, _ = cv2.connectedComponentsWithStats(skin, 8)
    big = 1 + int(np.argmax(st[1:, cv2.CC_STAT_AREA])); m = (lab == big).astype(np.uint8)
    m = cv2.morphologyEx(m, cv2.MORPH_CLOSE, cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (9, 9)))
    pad = np.pad(m, 1); cv2.floodFill(pad, None, (0, 0), 2); m = ((pad[1:-1, 1:-1] != 2)).astype(np.uint8)            # trous intérieurs remplis
    # damier enfermé entre les doigts : composantes claires sans teinte assez grandes → fond (transparent)
    br = ((chroma < 16) & (np.maximum(np.maximum(r, g), b) > 200)).astype(np.uint8); n2, lab2, st2, _ = cv2.connectedComponentsWithStats(br, 8)
    for j in range(1, n2):
        if st2[j, cv2.CC_STAT_AREA] > 90: m[cv2.dilate((lab2 == j).astype(np.uint8), np.ones((3, 3), np.uint8)) > 0] = 0
    # filigranes : pixels clairs peu saturés à l'intérieur de la main → réparés
    inner = cv2.erode(m, np.ones((5, 5), np.uint8)); wm = ((chroma < 24) & (np.maximum(np.maximum(r, g), b) > 214) & (inner > 0)).astype(np.uint8)
    wm = cv2.dilate(wm, np.ones((5, 5), np.uint8)) & inner
    bgr = cv2.cvtColor(im, cv2.COLOR_RGB2BGR); bgr = cv2.inpaint(bgr, wm * 255, 4, cv2.INPAINT_TELEA); im = cv2.cvtColor(bgr, cv2.COLOR_BGR2RGB)
    # filigrane en teinte plus claire : lissage local doux des zones « laiteuses »
    # retouche d'esthétique : peau un peu plus chaude / moins rosée, contours un peu plus fins, ombre portée douce dans l'ombre légère du poignet
    f = im.astype(np.float32); f[..., 0] *= 0.985; f[..., 1] *= 0.975; f[..., 2] *= 0.93; f = np.clip(f, 0, 255)
    soft = cv2.GaussianBlur(m.astype(np.float32), (0, 0), 1.2); a = np.clip(soft * 1.2 - 0.1, 0, 1)
    ys0, xs0 = np.where(m > 0); yb = ys0.max(); fade = np.clip((yb - np.arange(m.shape[0])) / 55.0, 0, 1)[:, None]; a = a * fade   # poignet : fondu (l'image d'origine est coupée net)
    out = np.dstack([f.astype(np.uint8), (a * 255).astype(np.uint8)])
    ys, xs = np.where(out[..., 3] > 8); out = out[ys.min():ys.max() + 1, xs.min():xs.max() + 1]
    cv2.imwrite(os.path.join(OUT, 'hand.png'), cv2.cvtColor(out, cv2.COLOR_RGBA2BGRA)); print('main', out.shape)

def hearts():
    im = cv2.imread(os.path.join(ROOT, 'assets-src', 'hearts-src.jpg'))[..., ::-1].copy()
    r, g, b = [im[..., i].astype(np.int16) for i in range(3)]
    red = ((r - np.maximum(g, b)) > 40).astype(np.uint8)
    red = cv2.morphologyEx(red, cv2.MORPH_CLOSE, np.ones((5, 5), np.uint8))
    n, lab, st, _ = cv2.connectedComponentsWithStats(red, 8); items = [(st[j, cv2.CC_STAT_AREA], j) for j in range(1, n) if st[j, cv2.CC_STAT_AREA] > 250]
    items.sort(reverse=True); print(len(items), 'cœurs')
    for k, (area, j) in enumerate(items):
        x, y, w, h = st[j, :4]; pad = 4; x0, y0 = max(0, x - pad), max(0, y - pad); x1, y1 = min(im.shape[1], x + w + pad), min(im.shape[0], y + h + pad)
        m = (lab[y0:y1, x0:x1] == j).astype(np.uint8); m = cv2.morphologyEx(m, cv2.MORPH_CLOSE, cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (7, 7)))
        pad_ = np.pad(m, 1); cv2.floodFill(pad_, None, (0, 0), 2); m = (pad_[1:-1, 1:-1] != 2).astype(np.uint8)
        ring = (m > 0) & (cv2.erode(m, cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (5, 5))) == 0)      # liseré clair hérité du fond blanc → recoloré depuis l'intérieur
        base = cv2.inpaint(np.ascontiguousarray(im[y0:y1, x0:x1][..., ::-1]), ring.astype(np.uint8) * 255, 3, cv2.INPAINT_TELEA)[..., ::-1]
        m = cv2.erode(m, cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (5, 5)))
        crop = base.astype(np.float32)
        crop[..., 0] *= 1.0; crop[..., 1] *= 1.12; crop[..., 2] *= 1.22; crop = np.clip(crop, 0, 255)           # rouge un peu plus rosé / vif
        soft = cv2.GaussianBlur(m.astype(np.float32), (0, 0), 0.9); a = np.clip(soft * 1.2 - 0.1, 0, 1)
        out = np.dstack([crop.astype(np.uint8), (a * 255).astype(np.uint8)])
        cv2.imwrite(os.path.join(OUT, f'heart_{k}.png'), cv2.cvtColor(out, cv2.COLOR_RGBA2BGRA)); print(k, out.shape[:2], area)
    return len(items)

def bundle():
    """Embarque la main et les cœurs (data-URI) dans shared/fx-assets.js : aucun chargement de fichier, marche partout (site, appli, tests)."""
    import base64, json
    def enc(p, maxd):
        im = cv2.imread(p, cv2.IMREAD_UNCHANGED); h, w = im.shape[:2]; k = min(1.0, maxd / max(h, w))
        if k < 1: im = cv2.resize(im, (int(w * k), int(h * k)), interpolation=cv2.INTER_AREA)
        ok, buf = cv2.imencode('.png', im, [cv2.IMWRITE_PNG_COMPRESSION, 9]); return 'data:image/png;base64,' + base64.b64encode(buf.tobytes()).decode(), im.shape[1], im.shape[0]
    hd = enc(os.path.join(OUT, 'hand.png'), 260); hs = [enc(os.path.join(OUT, f'heart_{i}.png'), 72) for i in range(10)]
    js = {'hand': {'src': hd[0], 'w': hd[1], 'h': hd[2]}, 'hearts': [{'src': a, 'w': b, 'h': c} for a, b, c in hs]}
    with open(os.path.join(ROOT, 'shared', 'fx-assets.js'), 'w') as f:
        f.write('/* généré par tools/make_fx.py à partir de assets-src/ : main + cœurs (data-URI) */\n(function (root) { (root.TT = root.TT || {}).fxAssets = ' + json.dumps(js) + '; })(typeof window !== "undefined" ? window : this);\n')
    print('fx-assets.js', os.path.getsize(os.path.join(ROOT, 'shared', 'fx-assets.js')) // 1024, 'Ko')

if __name__ == '__main__':
    hand(); hearts(); bundle()
