"""Détourage « fond vert » pour chiens dorés : le pelage est toujours plus rouge que vert, le fond toujours plus vert que rouge/bleu."""
import numpy as np

def bg_strength(img, border=0.06):
    """Force du vert du fond, mesurée sur les bords de l'image (médiane de g - max(r,b))."""
    a = img.astype(np.float32); h, w = a.shape[:2]; bh, bw = max(2, int(h*border)), max(2, int(w*border))
    strips = [a[:bh], a[-bh:], a[:, :bw].reshape(-1,3), a[:, -bw:].reshape(-1,3)]
    d = []
    for s in strips:
        s = s.reshape(-1,3); d.append(s[:,1] - np.maximum(s[:,0], s[:,2]))
    d = np.concatenate(d); return float(np.percentile(d, 60))

def key(img_rgb, strength=None, lo=0.18, hi=0.62):
    """img_rgb : uint8 HxWx3 → RGBA uint8 (alpha doux, vert résiduel retiré)."""
    a = img_rgb.astype(np.float32); r, g, b = a[...,0], a[...,1], a[...,2]
    d = g - np.maximum(r, b)
    s = max(8.0, strength if strength is not None else bg_strength(img_rgb))
    alpha = 1.0 - np.clip((d - lo*s) / ((hi-lo)*s), 0, 1)
    # le pelage : r > g ; sécurité : un pixel où le rouge domine nettement reste opaque
    alpha = np.where(r - g > 6, np.maximum(alpha, 0.98), alpha)
    # couleur du fond local (convolution normalisée sur les pixels de fond sûrs), pour « démélanger » les bords semi-transparents
    import cv2
    # couleur du fond local : estimée sur une version réduite (rapide), puis agrandie
    H0, W0 = a.shape[:2]; sc = 1.0 / max(1, int(round(max(H0, W0) / 240)))
    a_s = cv2.resize(a, None, fx=sc, fy=sc, interpolation=cv2.INTER_AREA); al_s = cv2.resize(alpha, (a_s.shape[1], a_s.shape[0]), interpolation=cv2.INTER_AREA)
    sure = (al_s < 0.03).astype(np.float32); k = max(5, int(min(a_s.shape[:2]) * 0.06) | 1)
    num = cv2.GaussianBlur(a_s * sure[..., None], (0, 0), k); den = cv2.GaussianBlur(sure, (0, 0), k)[..., None]
    B = cv2.resize(num / np.maximum(den, 1e-3), (W0, H0), interpolation=cv2.INTER_LINEAR)
    al = np.maximum(alpha, 0.001)[..., None]
    F = (a - (1 - al) * B) / al                                  # C = αF + (1-α)B
    F = np.where(al > 0.9, a, F).clip(0, 255)
    # despill résiduel : le vert ne dépasse jamais le rouge/bleu dans un pelage doré
    F[..., 1] = np.minimum(F[..., 1], np.maximum(F[..., 0], F[..., 2]) + 2)
    edge = (alpha < 0.985)[..., None]
    cap = 0.55 * F[..., 0:1] + 0.45 * F[..., 2:3] + np.where(edge, 6, 10)   # un vert nettement au-dessus de la teinte dorée est du fond (reflet vert sur le pelage clair compris)
    F[..., 1:2] = np.minimum(F[..., 1:2], cap)
    alpha = np.where(alpha < 0.08, 0, alpha)
    return np.dstack([F, alpha * 255]).clip(0, 255).astype(np.uint8)
