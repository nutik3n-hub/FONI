#!/usr/bin/env python3
"""Construit un pack « Réel » à partir de vidéos de golden (une vidéo par action).

  pip install pillow rembg onnxruntime      # rembg = détourage (supprime le fond)
  python3 tools/build-pack.py --color caramel --age adult --videos mes_videos/ --out packs/

mes_videos/ contient un fichier par action, nommé comme le clip : stand.mp4, walk.mp4, sit.mp4, ... (voir docs/PACKS-REEL.md).
Chaque vidéo : chien de PROFIL tourné vers la DROITE, caméra fixe, fond uni, pieds au même endroit (marche « sur place »).
Options utiles : --fps 24  --height 420  --withers 210 (hauteur du garrot en px, sinon estimée)  --no-rembg (vidéos déjà détourées : PNG/WebP avec alpha dans un dossier <clip>/).
"""
import argparse, json, os, shutil, subprocess, sys, tempfile, glob
from PIL import Image

CLIPS = ['stand','alert','sit','down','sleep','drink','eat','happy','bow','stretch','sniff','chew','roll','walk','trot','run']
LOOP_FALSE = {'roll'}
LOCOMOTION = {'walk','trot','run'}

def extract(video, outdir, fps, height):
    os.makedirs(outdir, exist_ok=True)
    subprocess.run(['ffmpeg','-v','error','-y','-i',video,'-vf',f'fps={fps},scale=-2:{height}',os.path.join(outdir,'%04d.png')], check=True)
    return sorted(glob.glob(os.path.join(outdir,'*.png')))

def cutout(paths, no_rembg):
    if no_rembg:
        return [Image.open(p).convert('RGBA') for p in paths]
    try:
        from rembg import remove, new_session
    except ImportError:
        sys.exit("rembg n'est pas installé : pip install rembg onnxruntime  (ou utilise --no-rembg avec des images déjà détourées)")
    sess = new_session('isnet-general-use')
    return [remove(Image.open(p).convert('RGBA'), session=sess, alpha_matting=False) for p in paths]

def union_bbox(frames):
    x0=y0=10**9; x1=y1=-1
    for im in frames:
        b = im.getchannel('A').point(lambda v: 255 if v>24 else 0).getbbox()
        if b: x0=min(x0,b[0]); y0=min(y0,b[1]); x1=max(x1,b[2]); y1=max(y1,b[3])
    return (x0,y0,x1,y1)

def main():
    ap = argparse.ArgumentParser()
    ap.add_argument('--color', required=True, choices=['white','caramel','brown']); ap.add_argument('--age', required=True, choices=['adult','puppy'])
    ap.add_argument('--videos', required=True); ap.add_argument('--out', default='packs'); ap.add_argument('--fps', type=int, default=24)
    ap.add_argument('--height', type=int, default=420); ap.add_argument('--withers', type=float, default=0); ap.add_argument('--no-rembg', action='store_true')
    ap.add_argument('--quality', type=int, default=88)
    a = ap.parse_args()
    pid = f'golden-{a.color}-{a.age}'; out = os.path.join(a.out, pid); os.makedirs(out, exist_ok=True)
    tmp = tempfile.mkdtemp(prefix='foni-pack-')
    clips_frames = {}
    for name in CLIPS:
        v = next((p for p in glob.glob(os.path.join(a.videos, name + '.*')) if os.path.isfile(p)), None)
        d = os.path.join(a.videos, name)
        if v: paths = extract(v, os.path.join(tmp, name), a.fps, a.height)
        elif os.path.isdir(d): paths = sorted(glob.glob(os.path.join(d, '*.png')) + glob.glob(os.path.join(d, '*.webp')))
        else: print(f'  (absent) {name}'); continue
        if not paths: continue
        print(f'  {name}: {len(paths)} images'); clips_frames[name] = cutout(paths, a.no_rembg)
    if 'stand' not in clips_frames: sys.exit('Il faut au minimum la vidéo stand.')
    # Cadre commun : emprise de TOUTES les images, pieds alignés sur le bas, chien centré sur le milieu de l'emprise de « stand »
    bx0, by0, bx1, by1 = union_bbox([im for fr in clips_frames.values() for im in fr]); pad = 12
    sx0, sy0, sx1, sy1 = union_bbox(clips_frames['stand'])
    W = (bx1 - bx0) + 2*pad; H = (by1 - by0) + 2*pad; ax = (sx0+sx1)//2 - bx0 + pad; ay = (sy1 - by0) + pad
    manifest = {'id': pid, 'color': a.color, 'age': a.age, 'ext': 'webp', 'w': W, 'h': H, 'anchor': {'x': ax, 'y': ay}, 'fps': a.fps, 'clips': {}, 'speed': {}}
    stand_h = sy1 - sy0
    manifest['withers'] = round(a.withers or stand_h * 0.74)           # estimation : le haut de la tête dépasse le garrot d'environ un tiers
    for name, frames in clips_frames.items():
        cdir = os.path.join(out, name); shutil.rmtree(cdir, ignore_errors=True); os.makedirs(cdir)
        for i, im in enumerate(frames):
            canvas = Image.new('RGBA', (W, H), (0,0,0,0)); canvas.paste(im.crop((bx0-pad, by0-pad, bx1+pad, by1+pad)), (0,0))
            canvas.save(os.path.join(cdir, f'{i+1:04d}.webp'), 'WEBP', quality=a.quality, method=6)
        manifest['clips'][name] = {'n': len(frames), 'loop': name not in LOOP_FALSE, 'fps': a.fps}
    # vitesse du tapis roulant : à régler à la main si la marche glisse (px-image par seconde) ; valeurs de départ proportionnelles à la taille
    k = manifest['withers']; manifest['speed'] = {'walk': round(k*0.65), 'trot': round(k*1.9), 'run': round(k*3.4)}
    with open(os.path.join(out, 'manifest.js'), 'w', encoding='utf-8') as f:
        f.write('/* généré par tools/build-pack.py — ajuste « speed » si les pattes glissent au sol */\n(window.TT = window.TT || {}).sprite && window.TT.sprite.register(' + json.dumps(manifest, ensure_ascii=False) + ');\n')
    shutil.rmtree(tmp, ignore_errors=True)
    print(f'Pack {pid} écrit dans {out}  ({W}x{H}, garrot ≈ {manifest["withers"]} px)')
    print('Pense à l\'ajouter à packs/index.js (voir docs/PACKS-REEL.md).')

if __name__ == '__main__': main()
