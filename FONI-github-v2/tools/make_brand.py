#!/usr/bin/env python3
"""Fabrique toutes les images de marque FONI à partir de assets-src/foni-logo.jpg (le logo fourni : faon noir + mot FONI sur fond blanc).
   Sorties : shared/foni-mark.png (faon seul, fond transparent), shared/foni-logo.png (faon + mot), build/icon.{png,icns,ico},
   app/assets/{icon,tray,trayTemplate,trayTemplate@2x}.png, site/favicon.png, site/favicon-32.png, site/apple-touch-icon.png."""
from PIL import Image, ImageDraw, ImageChops
import numpy as np, os
root = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
P = lambda *a: os.path.join(root, *a)
src = Image.open(P('assets-src', 'foni-logo.jpg')).convert('L')
a = 255 - np.array(src).astype('int32')                       # noir sur blanc -> opacité
a = np.clip((a - 12) * 255 / (255 - 12), 0, 255).astype('uint8')
def black_alpha(box):
    m = Image.fromarray(a).crop(box); out = Image.new('RGBA', m.size, (0, 0, 0, 0)); out.putalpha(m); return out
def trim(im, pad=0):
    bb = im.getchannel('A').point(lambda v: 255 if v > 24 else 0).getbbox(); im = im.crop(bb)
    if pad: c = Image.new('RGBA', (im.width + 2 * pad, im.height + 2 * pad), (0, 0, 0, 0)); c.paste(im, (pad, pad)); im = c
    return im
mark = trim(black_alpha((200, 20, 830, 690)))                  # le faon (sans le mot)
full = trim(black_alpha((200, 20, 830, 980)))                  # faon + mot FONI
def fit(im, h):
    return im.resize((round(im.width * h / im.height), h), Image.LANCZOS)
fit(mark, 512).save(P('shared', 'foni-mark.png'), optimize=True)
fit(full, 640).save(P('shared', 'foni-logo.png'), optimize=True)

def icon(size, bg=(255, 255, 255, 255), margin=0.0976, radius=0.2237, art=0.62):
    """icône : carré arrondi blanc (marges au gabarit macOS) avec le faon centré."""
    s = size; im = Image.new('RGBA', (s, s), (0, 0, 0, 0)); m = int(s * margin); d = ImageDraw.Draw(im)
    d.rounded_rectangle((m, m, s - m - 1, s - m - 1), radius=int((s - 2 * m) * radius), fill=bg)
    box = s - 2 * m; mh = int(box * art); mk = fit(mark, mh); mk = mk if mk.width <= box * 0.8 else mk.resize((int(box * 0.8), int(mk.height * box * 0.8 / mk.width)), Image.LANCZOS)
    im.alpha_composite(mk, ((s - mk.width) // 2, m + (box - mk.height) // 2 + int(box * 0.015)))
    return im
big = icon(1024); os.makedirs(P('build'), exist_ok=True)
big.save(P('build', 'icon.png'))
big.save(P('build', 'icon.icns'))
w = icon(256, margin=0.03, radius=0.2); w.save(P('build', 'icon.ico'), sizes=[(16, 16), (24, 24), (32, 32), (48, 48), (64, 64), (128, 128), (256, 256)])
icon(256, margin=0.03, radius=0.2).save(P('app', 'assets', 'icon.png'))
icon(64, margin=0.02, radius=0.22).save(P('app', 'assets', 'tray.png'))                    # Windows / Linux : icône couleur
def tmpl(sz):                                                                               # macOS : « template » noir sur transparent (le système l'adapte au thème)
    t = fit(mark, sz - 2); c = Image.new('RGBA', (sz, sz), (0, 0, 0, 0)); c.alpha_composite(t, ((sz - t.width) // 2, (sz - t.height) // 2)); return c
tmpl(22).save(P('app', 'assets', 'trayTemplate.png')); tmpl(44).save(P('app', 'assets', 'trayTemplate@2x.png'))
icon(256, margin=0.02, radius=0.2).save(P('site', 'favicon.png'))
icon(32, margin=0.0, radius=0.2, art=0.8).save(P('site', 'favicon-32.png'))
icon(180, margin=0.0, radius=0.0, art=0.72).convert('RGB').save(P('site', 'apple-touch-icon.png'))
print('marque FONI générée')
