/* FONI — mode « Réel » : un chien joué à partir de séquences d'images (frames détourées, généralement issues de vidéos de vrais goldens).
 * Même interface que le chien dessiné (dog-renderer.js) : la scène et le cerveau n'y voient aucune différence.
 *
 * Un « pack » (dossier packs/<id>/manifest.js) décrit des clips : { id, withers, w, h, anchor:{x,y}, fps, speed:{walk,trot,run}, clips:{ nom:{ n, fps?, loop?, mouth?:[x,y], head?:[x,y,r] } } }
 *   - frames : packs/<id>/<clip>/0001.webp … (même taille w×h partout ; chien tourné vers la DROITE ; pieds posés sur la ligne y = anchor.y)
 *   - clips de marche « sur place » (tapis roulant) ; speed = vitesse du tapis en pixels-image / seconde
 *   - mouth/head en pixels-image (facultatifs ; sinon valeurs par défaut)
 * Les packs s'enregistrent eux-mêmes : TT.sprite.register(pack). Voir docs/PACKS-REEL.md. */
(function (root, factory) {
  var api = factory((typeof module === 'object' && module.exports) ? require('./catalog.js') : root.TT.catalog);
  if (typeof module === 'object' && module.exports) module.exports = api;
  else { root.TT = root.TT || {}; root.TT.sprite = api; }
})(typeof self !== 'undefined' ? self : this, function (catalog) {
  'use strict';

  var packs = {};                                   // packs[couleur][age] = pack
  var BASE = '';                                    // préfixe d'URL des packs (défini par l'hôte : TT.sprite.setBase('../packs/'))
  var WITHERS_UNITS = 97;                           // hauteur au garrot du chien dessiné (pour garder la même échelle écran)
  var POSE_CLIP = { stand: 'stand', alert: 'alert', sit: 'sit', down: 'down', sleep: 'sleep', bow: 'bow', drink: 'drink', happy: 'happy', sniff: 'sniff', carry: 'carry', stretch: 'stretch', chew: 'chew', roll: 'roll', eat: 'eat', bed_enter: 'bed_enter', pet: 'pet', joy: 'joy', pant: 'pant', ask_sit: 'ask_sit' };
  // Pour chaque action : la liste des clips possibles, du meilleur au plus approximatif (les clips « front_* » montrent le chien de face).
  var CHAIN = {
    pet: ['pet', 'happy', 'happy_sit', 'sit_pant', 'front_sit', 'sit', 'stand_real', 'stand'], joy: ['bark_up', 'happy', 'alert', 'stand_real', 'stand'], pant: ['pant_stand', 'stand_real', 'stand'], ask_sit: ['front_sit', 'sit', 'front_stand', 'stand_real', 'stand'],
    stand: ['stand_real', 'stand', 'front_stand', 'walk'], alert: ['alert', 'front_stand', 'stand_real', 'stand'], carry: ['carry', 'stand_real', 'stand', 'walk'],
    sit: ['sit', 'front_sit', 'front_stand', 'stand_real', 'stand'], happy: ['happy', 'happy_sit', 'sit_pant', 'front_sit', 'sit', 'stand_real', 'stand'], bow: ['bow', 'happy', 'front_sit', 'stand_real', 'stand'],
    down: ['lie', 'down', 'stand_real', 'stand'], sleep: ['sleep', 'down', 'stand_real', 'stand'], bed_enter: ['bed_enter', 'sleep', 'down', 'stand_real', 'stand'], roll: ['roll', 'down', 'stand_real', 'stand'], chew: ['chew', 'down', 'stand_real', 'stand'], stretch: ['stretch', 'stand_real', 'stand'],
    drink: ['drink', 'eat', 'stand_real', 'stand'], eat: ['eat', 'drink', 'stand_real', 'stand'], sniff: ['sniff', 'walk', 'stand_real', 'stand'],
    walk: ['walk', 'stand_real', 'stand'], trot: ['trot', 'walk', 'stand_real', 'stand'], run: ['run', 'trot', 'walk', 'stand_real', 'stand']
  };
  // Plusieurs animations pour la même action : le moteur en choisit une au hasard, et en change de temps en temps (clips absents du pack ignorés).
  var VARIANTS = { walk: ['walk', 'walk_b'], front_stand: ['front_stand', 'front_stand_wag'], front_sit: ['front_sit', 'front_sit_b'], stand_real: ['stand_real'], sit: ['sit', 'sit_b'], trot: ['trot', 'trot_b'], sleep: ['sleep', 'sleep_b'] };
  // Transitions jouées une seule fois quand l'action change : s'assoit (profil / face) et se relève
  var SIT_SIDE = { sit: 1, happy_sit: 1, sit_down: 1, get_up: 1 }, SIT_FRONT = { front_sit: 1, sit_pant: 1, front_sit_down: 1, front_get_up: 1 }, LYING = { down: 1, lie: 1, lie_down: 1, lie_up: 1, sleep: 1, roll: 1, chew: 1, drink: 1, eat: 1, bow: 1, stretch: 1, sniff: 1 };
  /** Liste des clips « transition » à jouer (une fois chacun) pour passer du clip `from` au clip `to`, ou null. */
  function transitionFor(pack, from, to) {
    var c = pack.clips, q = [], i, fromSit = SIT_SIDE[from] || SIT_FRONT[from], toSit = SIT_SIDE[to] || SIT_FRONT[to], fromLie = (from === 'lie'), toLie = (to === 'lie');
    function has(n) { return !!c[n]; }
    if (to === 'pet' && from !== 'pet' && has('pet_in')) q.push('pet_in');
    else if (from === 'pet' && to !== 'pet' && !LYING[to] && has('pet_out')) q.push('pet_out');
    else if (toLie && has('lie_down')) { if (!fromSit && !LYING[from] && has('front_sit_down')) q.push('front_sit_down'); if (!LYING[from] || from === 'down') q.push('lie_down'); }
    else if (fromLie && has('lie_up')) { q.push('lie_up'); if (!toSit && !LYING[to] && has('front_get_up')) q.push('front_get_up'); }
    else if ((to === 'sit' || to === 'happy_sit') && has('sit_down') && !fromSit && !LYING[from]) q.push('sit_down');
    else if ((from === 'sit' || from === 'happy_sit') && has('get_up') && !toSit && !LYING[to]) q.push('get_up');
    else if ((to === 'front_sit' || to === 'sit_pant') && has('front_sit_down') && !fromSit && !LYING[from]) q.push('front_sit_down');
    else if ((from === 'front_sit' || from === 'sit_pant') && has('front_get_up') && !toSit && !LYING[to]) q.push('front_get_up');
    return q.length ? q : null;
  }
  function clamp(v, a, b) { return v < a ? a : v > b ? b : v; }
  function lerp(a, b, t) { return a + (b - a) * t; }

  function register(pack) {
    if (!pack || !pack.color || !pack.age || !pack.clips) return;
    (packs[pack.color] = packs[pack.color] || {})[pack.age] = pack;
  }
  function find(cfg, age) { var c = packs[cfg.color]; return c ? (c[age] || null) : null; }
  function has(cfg) { var c = packs[cfg.color]; return !!(c && (c.adult || c.puppy)); }
  function hasAny() { for (var k in packs) return true; return false; }
  function colors() { return Object.keys(packs); }

  function frameUrl(pack, clip, i) { return (pack.base != null ? pack.base : BASE + pack.id + '/') + clip + '/' + ('0000' + (i + 1)).slice(-4) + '.' + (pack.ext || 'webp'); }
  function loadClip(pack, name) {
    var cl = pack.clips[name]; if (!cl) return null;
    if (cl._img) return cl._img;
    var imgs = [], i; cl._img = imgs;
    for (i = 0; i < cl.n; i++) { var im = new Image(); im.decoding = 'async'; im.src = frameUrl(pack, name, i); imgs.push(im); }
    return imgs;
  }
  /** Précharge les images (toutes les séquences, ou seulement `names`). Promesse résolue quand tout est décodé (les erreurs sont ignorées). */
  function preload(cfg, names) {
    var jobs = [];
    ['puppy', 'adult'].forEach(function (age) {
      var p = find(cfg, age); if (!p) return;
      (names || Object.keys(p.clips)).forEach(function (n) { var imgs = loadClip(p, n); (imgs || []).forEach(function (im) { jobs.push(im.decode ? im.decode().catch(function () {}) : Promise.resolve()); }); });
    });
    return Promise.all(jobs);
  }
  function pickClip(pack, name) { var ch = CHAIN[name] || [name, 'stand'], i; for (i = 0; i < ch.length; i++) if (pack.clips[ch[i]]) return ch[i]; return Object.keys(pack.clips)[0]; }

  function create(config) {
    var cfg = catalog.sanitize(config), g0 = catalog.growthAt(cfg, Date.now());
    var dog = {
      cfg: cfg, growth: g0, facing: 1, poseName: 'stand', geom: null, sh: { scale: 1 }, t: 0, flipY: 1, lastHead: null,
      cur: null, prev: null, fade: 1, frameT: 0, blinkT: 0
    };
    function packFor() { var wantAdult = dog.growth >= 0.5; return find(cfg, wantAdult ? 'adult' : 'puppy') || find(cfg, wantAdult ? 'puppy' : 'adult'); }
    dog.pack = packFor();
    function applyScale() {
      var p = dog.pack, g = dog.growth, v;
      if (!p || g >= 1) v = 1;
      else if (p.age === 'puppy') v = lerp(0.62, 0.9, clamp(g / 0.5, 0, 1));
      else if (find(cfg, 'puppy')) v = lerp(0.9, 1, clamp((g - 0.5) / 0.5, 0, 1));
      else v = lerp(0.62, 1, g);
      dog.sh.scale = v;
    }
    function gaits() {
      var p = dog.pack, W = (p && p.speed && p.speed.walk) ? p.speed.walk * WITHERS_UNITS / p.withers : 62;
      dog.gaitUnits = { walk: W, trot: (p && p.speed && p.speed.trot) ? p.speed.trot * WITHERS_UNITS / p.withers : W * 1.5, run: (p && p.speed && p.speed.run) ? p.speed.run * WITHERS_UNITS / p.withers : W * 1.85 };
    }
    function clipLens() {
      var p = dog.pack, c = (p && p.clips) || {}, o = {};
      ['roll', 'sit_down', 'get_up', 'lie_down', 'lie_up'].forEach(function (k) { if (c[k]) o[k] = c[k].n / (c[k].fps || p.fps || 24); });
      if (c.front_get_up && !(o.get_up > 0)) o.get_up = c.front_get_up.n / (c.front_get_up.fps || 24);
      if (c.turn) o.turn = c.turn.n / (c.turn.fps || 24);
      if (c.pickup) o.pickup = c.pickup.n / (c.pickup.fps || 24);
      if (c.bed_enter) o.bed_enter = c.bed_enter.n / (c.bed_enter.fps || 24);
      dog.clipLen = o;
    }
    applyScale(); gaits(); clipLens();

    dog.setGrowth = function (g) { dog.growth = clamp(g, 0, 1); var p = packFor(); if (p !== dog.pack) { dog.pack = p; dog.cur = dog.prev = null; dog.trans = null; gaits(); clipLens(); } applyScale(); };

    function vary(p, name) {
      var list = VARIANTS[name]; if (!list) return name;
      var avail = list.filter(function (c) { return p.clips[c]; }); if (avail.length < 2) return name;
      var vv = dog.vary || (dog.vary = {}), e = vv[name];
      if (!e || dog.t >= e.until || avail.indexOf(e.pick) < 0) { e = vv[name] = { pick: avail[Math.floor(Math.random() * avail.length)], until: dog.t + 6 + Math.random() * 10 }; }
      return e.pick;
    }
    function chooseClip(it) {
      var p = dog.pack, v = it.speed || 0, name;
      if (it.pose === 'bed_enter' && p.clips.bed_enter) { dog.bedB = true; return 'bed_enter'; }
      if (it.pose === 'sleep' && dog.bedB && p.clips.sleep_b) return 'sleep_b';       // après être monté dans le panier : même vidéo, raccord parfait
      if (it.pose !== 'sleep') dog.bedB = false;
      if (dog.barkUntil > dog.t && p.clips.front_bark && v <= 8 && !it.carrying && !it.eating && !it.drinking && !it.grabbing && it.pose !== 'sleep' && it.pose !== 'down' && it.pose !== 'roll' && it.pose !== 'pet' && it.pose !== 'joy' && !(it.lift > 1.5)) return 'front_bark';
      if (v > 8) { name = v > 250 ? 'run' : v > 120 ? 'trot' : 'walk'; if (name === 'walk' && it.carrying && p.clips.walk_carry) name = 'walk_carry'; }
      else if (it.eating) name = 'eat'; else if (it.drinking) name = 'drink'; else if (it.grabbing) name = p.clips.pickup ? 'pickup' : 'eat';
      else name = POSE_CLIP[it.pose] || 'stand';
      if (it.panting && name === 'down') name = 'down';
      return vary(p, pickClip(p, name));
    }
    dog.update = function (dt, it) {
      it = it || {}; dt = Math.min(dt, 1 / 20); dog.t += dt;
      var p = dog.pack; if (!p) return;
      dog.facing = it.facing === -1 ? -1 : 1; dog.poseName = it.pose || 'stand';
      // demi-tour : quand le chien change de direction en marchant / debout, on joue le clip « turn » (retourné pour l'autre sens)
      dog.turnStarted = false; dog.sinceTurn = (dog.sinceTurn == null ? 99 : dog.sinceTurn) + dt;
      if (dog.turn) { var tcl0 = p.clips.turn; if (!tcl0 || dog.turn.t >= tcl0.n - 1) dog.turn = null; }
      if (dog.prevFacing != null && dog.facing !== dog.prevFacing && !dog.turn && p.clips.turn && dog.sinceTurn > 5 && !it.carrying && !it.eating && !it.drinking && !it.grabbing && !(it.lift > 0.5) && (it.pose === 'stand' || it.pose === 'alert' || it.pose === 'sniff' || (it.speed || 0) > 8) && (!dog.cur || (p.clips[dog.cur.name] || {}).view !== 'front')) {
        dog.turn = { t: 0, flip: dog.prevFacing }; dog.turnStarted = true; dog.sinceTurn = 0; dog.trans = null;
      }
      dog.prevFacing = dog.facing;
      if (it.bark && p.clips.front_bark) dog.barkUntil = dog.t + ((p.clips.front_bark.n || 30) / (p.clips.front_bark.fps || 24)) * 1.0;
      var target = dog.turn ? 'turn' : chooseClip(it), name = target;
      if (dog.trans) {
        var qc = p.clips[dog.trans.q[dog.trans.i]];
        if (!qc) dog.trans = null;
        else if (dog.cur && dog.cur.name === dog.trans.q[dog.trans.i] && dog.cur.t >= qc.n - 1) { dog.trans.i++; if (dog.trans.i >= dog.trans.q.length) dog.trans = null; }
      }
      if (dog.trans && dog.trans.target && dog.trans.target !== target && dog.trans.q[dog.trans.i] === 'pet_in') { dog.trans = null; }       // on lâche la caresse : pas d'attente
      if (!dog.trans && !dog.turn && dog.lastTarget && dog.lastTarget !== target) { var tr = transitionFor(p, dog.lastTarget, target); if (tr) dog.trans = { q: tr, i: 0, target: target }; }
      dog.lastTarget = target; if (dog.trans) name = dog.trans.q[dog.trans.i];
      if (!dog.cur || dog.cur.name !== name) {
        if (dog.cur) { dog.prev = { name: dog.cur.name, t: dog.cur.t }; dog.fade = 0; }
        dog.fadeDur = (dog.prev && ((p.clips[dog.prev.name] || {}).view !== (p.clips[name] || {}).view)) ? 0.26 : 0.14;
        dog.cur = { name: name, t: 0 }; loadClip(p, name);
      }
      var cl = p.clips[name], fps = cl.fps || p.fps || 24, rate = 1;
      if (name === 'pet_in' || name === 'pet_out') rate = 1.25;
      var gm = /^(walk|trot|run)/.exec(name);
      if (gm) { var sp = cl.gs || ((p.speed && p.speed[gm[1]]) || 0); var px = dog.drawScale(cfg.size); if (sp > 0) rate = clamp((it.speed || 0) / (sp * px), 0.35, 2.5); }
      dog.cur.t += dt * fps * rate; dog.grabReady = dog.cur.name === 'pickup' && dog.cur.t >= ((p.clips.pickup || {}).grab || 0); if (dog.turn) dog.turn.t = dog.cur.name === 'turn' ? dog.cur.t : 0;
      if (dog.fade < 1) { dog.fade = Math.min(1, dog.fade + dt / (dog.fadeDur || 0.14)); if (dog.prev) dog.prev.t += dt * (p.clips[dog.prev.name].fps || p.fps || 24); }
      dog.flipY = it.pose === 'roll' ? 1 : 1;
      dog._it = it;
    };
    /** pixels écran par pixel d'image : le garrot du chien Réel a la même hauteur que celui du chien dessiné. */
    dog.drawScale = function (S) { var p = dog.pack; return p ? (S * dog.sh.scale * WITHERS_UNITS) / p.withers : 1; };

    function frameIdx(cl, t) { var n = cl.n; if (n <= 1) return 0; var i = Math.floor(t); return cl.loop === false ? clamp(i, 0, n - 1) : ((i % n) + n) % n; }
    function drawFrame(ctx, p, name, t, alpha) {
      var cl = p.clips[name]; if (!cl) return;
      var imgs = loadClip(p, name), i = frameIdx(cl, t), im = imgs && imgs[i];
      if (!im || !im.complete || !im.naturalWidth) { var j; for (j = i; j >= 0; j--) { if (imgs[j] && imgs[j].complete && imgs[j].naturalWidth) { im = imgs[j]; break; } } if (!im) return; }
      var gw = cl.w || p.w, gh = cl.h || p.h, gx = cl.ax != null ? cl.ax : p.anchor.x, gy = cl.ay != null ? cl.ay : p.anchor.y;
      ctx.globalAlpha = alpha; ctx.drawImage(im, -gx, -gy, gw, gh); ctx.globalAlpha = 1;
    }

    dog.draw = function (ctx, X, floorY, S) {
      var p = dog.pack; if (!p || !dog.cur) return dog.geom;
      var k = dog.drawScale(S), f = dog.facing, lift = ((dog._it && dog._it.lift) || 0) * S * dog.sh.scale;
      floorY -= lift;
      ctx.save(); ctx.translate(X, floorY);
      // ombre douce
      var sw = ((p.clips[dog.cur.name] || {}).view === 'front') ? 0.42 : 0.72;
      ctx.fillStyle = 'rgba(0,0,0,0.13)'; ctx.beginPath(); ctx.ellipse(0, 1, p.withers * k * sw, p.withers * k * 0.075, 0, 0, Math.PI * 2); ctx.fill();
      function layer(name, t, a) { var fr = (p.clips[name] || {}).view === 'front' ? 1 : (name === 'turn' && dog.turn ? dog.turn.flip : f); ctx.save(); ctx.scale(fr * k, k); drawFrame(ctx, p, name, t, a); ctx.restore(); }
      if (dog.prev && dog.fade < 1) { layer(dog.prev.name, dog.prev.t, 1); layer(dog.cur.name, dog.cur.t, dog.fade); } else layer(dog.cur.name, dog.cur.t, 1);
      ctx.restore();
      // géométrie pour le cerveau / la souris
      var cl = p.clips[dog.cur.name] || {}, wd = p.withers, fv = cl.view === 'front' ? 1 : f, cax = cl.ax != null ? cl.ax : p.anchor.x, cay = cl.ay != null ? cl.ay : p.anchor.y;
      function pt(a, dx, dy) { var ax = a ? a[0] : null; return ax == null ? { x: X + fv * dx * k * wd, y: floorY - dy * k * wd } : { x: X + fv * (a[0] - cax) * k, y: floorY - (cay - a[1]) * k }; }
      var mArr = cl.mouths && dog.cur ? cl.mouths[frameIdx(cl, dog.cur.t)] : null, mouth = pt(mArr || cl.mouth, 0.62, 0.62), head = pt(cl.head && [cl.head[0], cl.head[1]], 0.5, 0.78), r = (cl.head && cl.head[2] ? cl.head[2] : 0.2 * wd) * k, body = pt(null, 0, 0.42);
      var hit = [{ x: head.x, y: head.y, r: r }, { x: body.x, y: body.y, r: wd * 0.42 * k }, { x: body.x - fv * wd * 0.5 * k, y: body.y + wd * 0.02 * k, r: wd * 0.38 * k }, { x: mouth.x, y: mouth.y, r: r * 0.7 }];
      dog.geom = { exact: !!(mArr && cl.ball_r), mouth: mouth, nose: { x: mouth.x + fv * 4 * k, y: mouth.y }, head: head, body: body, hit: hit, headTop: head.y - r, scale: k };
      return dog.geom;
    };
    dog.mouthOffset = function (poseName) {
      var p = dog.pack; if (!p) return { x: 60, h: 20 }; var cl = p.clips[pickClip(p, POSE_CLIP[poseName] || 'stand')] || {}, wd = p.withers;
      var cax = cl.ax != null ? cl.ax : p.anchor.x, cay = cl.ay != null ? cl.ay : p.anchor.y;
      var mx = cl.mouth ? (cl.mouth[0] - cax) / wd : 0.62, my = cl.mouth ? (cay - cl.mouth[1]) / wd : 0.2;
      return { x: mx * WITHERS_UNITS, h: my * WITHERS_UNITS };
    };
    /** distance (unités chien) entre le point d'appui du chien et la balle au début du clip « ramasse » ; 0 si pas de clip. */
    dog.pickupReach = function () {
      var p = dog.pack, cl = p && p.clips.pickup; if (!cl || !cl.mouths) return 0;
      return Math.abs(cl.mouths[0][0] - cl.ax) / p.withers * WITHERS_UNITS;
    };
    /** clip « monte dans le panier » : décalage horizontal (unités chien) du chien à la 1re image par rapport au point d'ancrage (couché) ; null si absent. */
    dog.bedEnter = function () {
      var p = dog.pack, cl = p && p.clips.bed_enter; if (!cl || cl.cx0 == null) return null;
      return { len: cl.n / (cl.fps || 24), dx: (cl.cx0 - cl.ax) / p.withers * WITHERS_UNITS };
    };
    dog.halfLength = function () {                          // demi-longueur (unités chien) : la plus grande emprise horizontale d'un clip de profil
      var p = dog.pack; if (!p) return 95; var m = 0;
      Object.keys(p.clips).forEach(function (n) { var c = p.clips[n]; if (c.view === 'front' || !c.w) return; m = Math.max(m, Math.max(c.ax, c.w - c.ax)); });
      return m ? m / p.withers * WITHERS_UNITS * 0.92 : 95;
    };
    return dog;
  }

  return { create: create, preload: preload, register: register, has: has, hasAny: hasAny, colors: colors, find: find, setBase: function (b) { BASE = b || ''; }, packs: packs, POSE_CLIP: POSE_CLIP };
});
