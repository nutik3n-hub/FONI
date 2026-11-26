#!/usr/bin/env node
/* Exporte le chien DESSINÉ sous forme de pack d'images « Réel » (webp transparents + manifest.js).
 * Sert (1) de pack de démonstration, (2) de test de bout en bout du format décrit dans docs/PACKS-REEL.md.
 * Usage : node tools/export-procedural-pack.js <white|caramel|brown> <adult|puppy> [dossier-de-sortie=packs] */
const puppeteer = require('puppeteer-core'), fs = require('fs'), path = require('path');
const root = path.resolve(__dirname, '..');
const [color = 'caramel', age = 'adult', outRoot = path.join(root, 'packs')] = process.argv.slice(2);
const id = `golden-${color}-${age}`, dir = path.join(outRoot, id), W = 800, H = 420, AX = 420, AY = 392, S = 2.2, FPS = 30;
(async () => {
  const b = await puppeteer.launch({ executablePath: '/usr/bin/google-chrome', args: ['--no-sandbox', '--disable-gpu'], headless: 'new' }), p = await b.newPage();
  await p.setContent('<body></body>');
  for (const f of ['catalog', 'dog-renderer']) await p.addScriptTag({ path: path.join(root, 'shared', f + '.js') });
  const meta = await p.evaluate(async (cfgIn, W, H, AX, AY, S, FPS) => {
    const out = { clips: {}, frames: {} };
    const cv = document.createElement('canvas'); cv.width = W; cv.height = H; const ctx = cv.getContext('2d');
    function mk(extra) { return TT.renderer.createDog(Object.assign({ breed: 'golden', name: 'x', collar: 'red', bandana: null }, cfgIn, extra || {})); }
    function snap(dog) { ctx.clearRect(0, 0, W, H); const g = dog.draw(ctx, AX, AY, S); return { url: cv.toDataURL('image/webp', 0.92), mouth: g ? [g.mouth.x, g.mouth.y] : null, head: g ? [g.head.x, g.head.y, 36] : null }; }
    // [nom, pose, vitesse, nbImages|null (cycle de marche), options d'update, boucle]
    const defs = [
      ['stand', 'stand', 0, 43, { wag: 0.15 }, true], ['alert', 'alert', 0, 43, { wag: 0.3 }, true], ['sit', 'sit', 0, 43, { wag: 0.2 }, true], ['down', 'down', 0, 43, { wag: 0.1 }, true],
      ['sleep', 'sleep', 0, 79, { wag: 0.02, eyeClosed: true }, true], ['drink', 'drink', 0, 26, { drinking: true, wag: 0.3 }, true], ['eat', 'drink', 0, 26, { eating: true, wag: 0.35 }, true],
      ['happy', 'happy', 0, 40, { wag: 1, excite: 1 }, true], ['bow', 'bow', 0, 40, { wag: 0.9 }, true], ['stretch', 'stretch', 0, 40, { wag: 0.4 }, true], ['sniff', 'sniff', 0, 43, { wag: 0.3 }, true],
      ['chew', 'chew', 0, 30, { wag: 0.3 }, true], ['roll', 'roll', 0, 110, { wag: 0.7 }, false],
      ['walk', 'stand', 62, null, { wag: 0.3 }, true], ['trot', 'stand', 190, null, { wag: 0.5 }, true], ['run', 'stand', 340, null, { wag: 0.8, panting: true }, true]
    ];
    for (const [name, pose, v, n, o, loop] of defs) {
      const dog = mk(); const it = Object.assign({ pose, speed: v, facing: 1 }, o);
      for (let i = 0; i < FPS * 3; i++) dog.update(1 / FPS, it);                 // laisse les ressorts se stabiliser
      let count = n, frames = [], mouth = null, head = null;
      if (!n) { const cyc = dog.gait.SL / (dog.gait.duty * v * 1); count = Math.max(8, Math.round(cyc * FPS)); }   // un cycle de marche exact
      if (!n) { dog.phase = 0; }
      for (let i = 0; i < count; i++) {
        if (!n) { dog.phase = i / count; dog.update(0.0001, it); dog.phase = i / count; } else dog.update(1 / FPS, it);
        const s = snap(dog); frames.push(s.url); if (!mouth && s.mouth) { mouth = s.mouth; head = s.head; }
      }
      const unitPx = S * dog.sh.scale;
      out.clips[name] = { n: count, loop, fps: FPS, mouth, head }; out.frames[name] = frames;
      if (v) { out.speed = out.speed || {}; out.speed[name] = v * unitPx; }
    }
    // hauteur au garrot en pixels
    const d0 = mk(); d0.update(0.5, { pose: 'stand' }); out.withers = 97 * S * d0.sh.scale;
    return out;
  }, { color, age }, W, H, AX, AY, S, FPS);
  fs.mkdirSync(dir, { recursive: true });
  let total = 0;
  for (const [name, frames] of Object.entries(meta.frames)) {
    fs.mkdirSync(path.join(dir, name), { recursive: true });
    frames.forEach((u, i) => { fs.writeFileSync(path.join(dir, name, String(i + 1).padStart(4, '0') + '.webp'), Buffer.from(u.split(',')[1], 'base64')); total++; });
  }
  const manifest = { id, color, age, ext: 'webp', w: W, h: H, anchor: { x: AX, y: AY }, withers: Math.round(meta.withers), fps: FPS, speed: meta.speed, clips: meta.clips, credit: 'Chien dessiné (pack de démonstration)' };
  fs.writeFileSync(path.join(dir, 'manifest.js'), '/* généré par tools/export-procedural-pack.js */\n(window.TT = window.TT || {}).sprite && window.TT.sprite.register(' + JSON.stringify(manifest) + ');\n');
  console.log(`pack ${id} : ${total} images, ${(fs.readFileSync(path.join(dir, 'manifest.js')).length / 1024).toFixed(1)} Ko de manifest → ${path.relative(root, dir)}`);
  await b.close();
})().catch(e => { console.error(e); process.exit(1); });
