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
  var GAIT = { walk: 1, sniff: 1, walk_b: 1, walk_carry: 1, trot: 1, run: 1 };
  var BUSY = { get_up: 1, front_get_up: 1, sit_down: 1, sit_down_b: 1, lie_down: 1, lie_down_b: 1, lie_down_c: 1, lie_up: 1, wake: 1, eat_down: 1, eat_up: 1, drink_down: 1, drink_up: 1, pickup: 1, drop: 1, shake: 1, play_bow: 1, lie_to_sleep: 1 };
  function isTurn(n) { return n === 'turn' || n === 'turn_walk' || n === 'turn_walk_c' || n === 'turn_stand'; }
  var TURN_RATE = 1.6;                              // le demi-tour (vidéo de 2,4 s) est joué un peu plus vite : ~1,5 s, à CHAQUE changement de sens
  var WITHERS_UNITS = 97;                           // hauteur au garrot du chien dessiné (pour garder la même échelle écran)
  var POSE_CLIP = { stand: 'stand', alert: 'alert', sit: 'sit', down: 'down', sleep: 'sleep', bow: 'bow', shake: 'shake', drink: 'drink', happy: 'happy', sniff: 'sniff', carry: 'carry', stretch: 'stretch', chew: 'chew', roll: 'roll', eat: 'eat', bed_enter: 'bed_enter', pet: 'pet', joy: 'joy', pant: 'pant', ask_sit: 'ask_sit' };
  // Pour chaque action : la liste des clips possibles, du meilleur au plus approximatif (les clips « front_* » montrent le chien de face).
  var CHAIN = {
    pet: ['pet', 'happy', 'happy_sit', 'sit_pant', 'front_sit', 'sit', 'stand_real', 'stand'], joy: ['bark_up', 'happy', 'alert', 'stand_real', 'stand'], pant: ['pant_stand', 'stand_real', 'stand'], ask_sit: ['front_sit', 'sit', 'front_stand', 'stand_real', 'stand'],
    stand: ['stand_real', 'stand', 'front_stand', 'walk'], alert: ['alert', 'stand_real', 'stand', 'front_stand'], carry: ['carry', 'stand_real', 'stand', 'walk'],
    sit: ['sit', 'front_sit', 'front_stand', 'stand_real', 'stand'], happy: ['happy', 'happy_sit', 'sit_pant', 'front_sit', 'sit', 'stand_real', 'stand'], bow: ['play_bow', 'bow', 'stand_real', 'stand'], shake: ['shake', 'stand_real', 'stand'],
    down: ['lie', 'down', 'stand_real', 'stand'], sleep: ['sleep', 'down', 'stand_real', 'stand'], bed_enter: ['bed_enter', 'sleep', 'down', 'stand_real', 'stand'], roll: ['roll', 'down', 'stand_real', 'stand'], chew: ['chew', 'down', 'stand_real', 'stand'], stretch: ['stretch', 'stand_real', 'stand'],
    drink: ['drink', 'eat', 'stand_real', 'stand'], eat: ['eat', 'drink', 'stand_real', 'stand'], sniff: ['sniff', 'walk', 'stand_real', 'stand'],
    walk: ['walk', 'stand_real', 'stand'], trot: ['trot', 'walk', 'stand_real', 'stand'], run: ['run', 'trot', 'walk', 'stand_real', 'stand']
  };
  // Plusieurs animations pour la même action : le moteur en choisit une au hasard, et en change de temps en temps (clips absents du pack ignorés).
  var VARIANTS = { stand: ['stand', 'stand_b', 'stand_c'], walk: ['walk', 'walk_b'], front_stand: ['front_stand', 'front_stand_wag'], front_sit: ['front_sit', 'front_sit_b'], stand_real: ['stand_real'], sit: ['sit', 'sit_b'], trot: ['trot', 'trot_b'], sleep: ['sleep', 'sleep_c', 'sleep_b'] };
  // Transitions jouées une seule fois quand l'action change : s'assoit (profil / face) et se relève
  var SIT_SIDE = { sit: 1, pet_sit: 1, happy_sit: 1, sit_down: 1, get_up: 1 }, SIT_FRONT = { front_sit: 1, sit_pant: 1, front_sit_down: 1, front_get_up: 1 }, LYING = { down: 1, lie: 1, lie_down: 1, lie_up: 1, sleep: 1, roll: 1, chew: 1, drink: 1, eat: 1, bow: 1, stretch: 1, sniff: 1 };
  /** Liste des clips « transition » à jouer (une fois chacun) pour passer du clip `from` au clip `to`, ou null. */
  var CANON = { sleep_b: 'sleep', sleep_c: 'sleep', stand_b: 'stand', stand_c: 'stand', sit_b: 'sit', front_sit_b: 'front_sit', trot_b: 'trot' };
  function transitionFor(pack, from, to) {
    from = CANON[from] || from; to = CANON[to] || to;
    var c = pack.clips, q = [], i, fromSit = SIT_SIDE[from] || SIT_FRONT[from], toSit = SIT_SIDE[to] || SIT_FRONT[to], fromLie = (from === 'lie'), toLie = (to === 'lie');
    function has(n) { return !!c[n]; }
    function LD() { return (has('lie_down_c') && Math.random() < 0.5) ? 'lie_down_c' : 'lie_down'; }                                                          // deux façons de se coucher (variété)
    if (has('side_to_front') && has('front_to_side')) {                                                                                                             // vue de face : on se tourne vraiment (demi-tour filmé), on ne « saute » jamais de profil à face
      var FR = { front_stand: 1, front_sit: 1, front_bark: 1, front_sit_down: 1, front_get_up: 1, front_stand_wag: 1, sit_pant: 1 }, SITF = { front_sit: 1, front_bark: 1, sit_pant: 1, front_sit_down: 1 };
      if (FR[to] && !FR[from]) { var pre0 = (from === 'stand' || from === 'stand_real') ? [] : (transitionFor(pack, from, 'stand') || []); var qf = pre0.concat(['side_to_front']); if (SITF[to] && has('front_sit_down')) qf.push('front_sit_down'); return qf; }
      if (FR[from] && !FR[to]) { var qs = []; if (SITF[from] && has('front_get_up')) qs.push('front_get_up'); qs.push('front_to_side'); var rs = transitionFor(pack, 'stand', to); return qs.concat(rs || []); }
      if (FR[from] && FR[to]) {
        if (SITF[from] && !SITF[to] && has('front_get_up')) return ['front_get_up'];
        if (!SITF[from] && SITF[to] && has('front_sit_down')) return ['front_sit_down'];
        return null;
      }
    }
    var fromSleep = (from === 'sleep' || from === 'sleep_b'), toSleep = (to === 'sleep'), standing = !LYING[to] && !SIT_SIDE[to] && !SIT_FRONT[to];
    if (GAIT[from] && has('walk_stop') && !GAIT[to] && (toSit || toLie || toSleep) && !(from === 'sniff' && false)) {                                                    // il s'arrête d'abord, puis s'assoit / se couche
      var rest = transitionFor(pack, 'stand', to); return ['walk_stop'].concat(rest || []);
    }
    var EAT2 = { eat: 1, drink: 1 };
    if (EAT2[to] && has(to + '_down') && from !== to) {                                                                                                          // il baisse la tête vers la gamelle (debout d'abord : arrêt / lever / réveil si besoin)
      if (EAT2[from] && has(from + '_up')) return [from + '_up', to + '_down'];
      var pre = (from === 'stand' || from === 'stand_real') ? [] : (transitionFor(pack, from, 'stand') || []);
      return pre.concat([to + '_down']);
    }
    if (EAT2[from] && !EAT2[to] && has(from + '_up')) {                                                                                                            // il relève la tête, puis s'assoit / se couche si besoin
      q.push(from + '_up'); var rest2 = transitionFor(pack, 'stand', to); return q.concat(rest2 || []);
    }
    if (GAIT[from] && !GAIT[to] && !LYING[to] && !toSit && has('walk_stop') && (to === 'stand' || to === 'stand_real' || to === 'pickup' || to === 'drop')) return ['walk_stop'];                      // il s'arrête en marchant (freinage naturel)
    if (toSleep && !fromSleep && has('lie_to_sleep') && has('lie_down')) {                                                                                          // vers le sommeil : couché d'abord, puis la tête se pose
      if (from === 'lie') return ['lie_to_sleep'];
      if (!LYING[from]) return [(fromSit && SIT_SIDE[from] && has('lie_down_b')) ? 'lie_down_b' : LD(), 'lie_to_sleep'];
    }
    if (fromSleep && !LYING[to] && has('wake')) { q.push('wake'); if (toSit && has('sit_down')) q.push('sit_down'); return q; }                                       // il se réveille, s'étire, se lève (puis s'assoit si besoin)
    if (from === 'lie' && !LYING[to] && has('lie_up')) { q.push('lie_up'); if (toSit && SIT_SIDE[to] && has('sit_down')) q.push('sit_down'); else if (!toSit && !LYING[to] && has('front_get_up') && !has('get_up')) q.push('front_get_up'); return q; }
    if (toLie && fromSit && SIT_SIDE[from] && has('lie_down_b')) return ['lie_down_b'];
    if (to === 'pet' && from !== 'pet' && has('pet_in')) q.push('pet_in');
    else if (from === 'pet' && to !== 'pet' && !LYING[to] && has('pet_out')) q.push('pet_out');
    else if (toLie && has('lie_down')) { if (!fromSit && !LYING[from] && has('front_sit_down') && !has('side_to_front')) q.push('front_sit_down'); if (!LYING[from] || from === 'down') q.push(LD()); }
    else if (fromLie && !(LYING[to] && to !== 'lie') && has('lie_up')) { q.push('lie_up'); if (!toSit && !LYING[to] && has('front_get_up') && !has('side_to_front')) q.push('front_get_up'); }
    else if ((to === 'sit' || to === 'happy_sit') && has('sit_down') && !fromSit && !LYING[from]) q.push((has('sit_down_b') && Math.random() < 0.5) ? 'sit_down_b' : 'sit_down');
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

  function frameUrl(pack, clip, i) { var cl = pack.clips[clip] || {}; return (pack.base != null ? pack.base : BASE + pack.id + '/') + (cl.src || clip) + '/' + ('0000' + (i + 1)).slice(-4) + '.' + (pack.ext || 'webp'); }
  function loadClip(pack, name) {
    var cl = pack.clips[name]; if (!cl) return null;
    if (cl._img) return cl._img;
    var key = cl.src || name, store = pack._imgs || (pack._imgs = {});     // plusieurs noms peuvent lire les mêmes images (src) : on ne les charge qu'une fois
    if (store[key]) return (cl._img = store[key]);
    var imgs = [], i; store[key] = cl._img = imgs;
    for (i = 0; i < cl.n; i++) { var im = new Image(); im.decoding = 'async'; im.src = frameUrl(pack, name, i); imgs.push(im); }
    return imgs;
  }
  /** vrai quand TOUTES les images du clip sont arrivées : on ne joue jamais un clip à moitié chargé (images manquantes = chien coupé / qui disparaît). */
  function clipReady(pack, name) {
    var cl = pack.clips[name]; if (!cl) return false;
    if (cl._ok) return true;
    var imgs = cl._img; if (!imgs) return false;
    for (var i = 0; i < imgs.length; i++) if (!imgs[i].complete || !imgs[i].naturalWidth) return false;
    cl._ok = true; return true;
  }
  // Ordre de chargement : d'abord ce qu'il faut pour qu'il vive (debout, marche, s'asseoir, se coucher), ensuite le reste.
  var PRIORITY = ['stand', 'stand_real', 'walk', 'sit_down', 'sit', 'get_up', 'lie_down', 'lie_down_c', 'down', 'lie', 'lie_up', 'trot', 'turn_walk', 'turn_walk_c', 'turn_stand', 'walk_stop', 'drop', 'front_stand', 'front_sit_down', 'front_sit', 'front_get_up', 'front_to_side', 'side_to_front', 'front_bark', 'bark', 'lie_to_sleep', 'wake', 'turn', 'eat_down', 'eat', 'eat_up', 'drink_down', 'drink', 'drink_up', 'pet_in', 'pet', 'pet_out', 'pickup', 'walk_carry', 'sleep', 'run', 'roll', 'front_stand', 'front_sit_down', 'front_sit', 'front_get_up', 'front_bark', 'happy_sit', 'sit_pant', 'bark_up', 'pant_stand', 'walk_b', 'front_stand_wag', 'sleep_b', 'bed_enter'];
  function loadClipAsync(pack, name) {
    var imgs = loadClip(pack, name); if (!imgs) return Promise.resolve();
    return Promise.all(imgs.map(function (im) {
      return new Promise(function (res) {
        if (im.complete) return res();
        im.addEventListener('load', function () { res(); }); im.addEventListener('error', function () { res(); });
      }).then(function () { return im.decode ? im.decode().catch(function () {}) : null; });
    }));
  }
  function loadPack(pack, names) {
    if (pack._loading && !names) return pack._loading;
    var all = Object.keys(pack.clips), order = (names || PRIORITY.filter(function (n) { return all.indexOf(n) >= 0; }).concat(all.filter(function (n) { return PRIORITY.indexOf(n) < 0; }))).slice();
    var next = 0, LANES = 14;
    function lane() { if (next >= order.length) return Promise.resolve(); var n = order[next++]; return loadClipAsync(pack, n).then(lane); }
    var lanes = []; for (var k = 0; k < LANES; k++) lanes.push(lane());
    var pr = Promise.all(lanes); if (!names) { pack._loading = pr; pack._t0 = Date.now(); pr.then(function () { pack._loadDone = true; }); } return pr;
  }
  /** Précharge les images, par ordre de priorité (ou seulement `names`). Promesse résolue quand tout est arrivé (les erreurs sont ignorées). */
  function preload(cfg, names) {
    var jobs = [];
    ['puppy', 'adult'].forEach(function (age) { var p = find(cfg, age); if (p) jobs.push(loadPack(p, names)); });
    return Promise.all(jobs);
  }
  /** clip réellement jouable : on prend le premier de la liste qui est entièrement chargé. */
  function pickClip(pack, name) {
    var ch = CHAIN[name] || [name, 'stand'], i;
    for (i = 0; i < ch.length; i++) if (pack.clips[ch[i]] && clipReady(pack, ch[i])) return ch[i];
    var fb = ['stand', 'stand_real', 'walk']; for (i = 0; i < fb.length; i++) if (pack.clips[fb[i]] && clipReady(pack, fb[i])) return fb[i];
    for (i = 0; i < ch.length; i++) if (pack.clips[ch[i]]) return ch[i];
    return Object.keys(pack.clips)[0];
  }

  var REST = { pickup: 'stand', drop: 'stand', play_bow: 'stand', shake: 'stand', eat_up: 'stand', drink_up: 'stand', get_up: 'stand', wake: 'stand', lie_up: 'stand', walk_stop: 'stand', turn_stand: 'stand', turn_walk: 'stand', turn_walk_c: 'stand', turn: 'stand', front_get_up: 'front_stand', side_to_front: 'front_stand', front_to_side: 'stand', front_sit_down: 'front_sit', sit_down: 'sit', sit_down_b: 'sit', lie_down: 'lie', lie_down_b: 'lie', lie_down_c: 'lie', lie_to_sleep: 'sleep', eat_down: 'eat', drink_down: 'drink' };
  var POSTURE = { get_up: 1, front_get_up: 1, sit_down: 1, sit_down_b: 1, lie_down: 1, lie_down_b: 1, lie_down_c: 1, lie_up: 1, wake: 1, lie_to_sleep: 1, eat_down: 1, eat_up: 1, drink_down: 1, drink_up: 1, pickup: 1, drop: 1, play_bow: 1, shake: 1, side_to_front: 1, front_to_side: 1, front_sit_down: 1 };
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
    function gaitByV(p, v) {
      var sp = p.speed; if (!sp || !sp.walk || !sp.trot) return v > 250 ? 'run' : v > 120 ? 'trot' : 'walk';
      var px = dog.drawScale(cfg.size), w = sp.walk * px, t = Math.max(sp.trot, sp.walk * 1.6) * px, r = Math.max(sp.run || 0, Math.max(sp.trot, sp.walk * 1.6) * 1.5) * px;
      return v > (t + r) / 2 ? 'run' : v > (w + t) / 2 ? 'trot' : 'walk';
    }
    function gaits() {
      var p = dog.pack, W = (p && p.speed && p.speed.walk) ? p.speed.walk * WITHERS_UNITS / p.withers : 62;
      var T0 = (p && p.speed && p.speed.trot) ? p.speed.trot * WITHERS_UNITS / p.withers : W * 1.5, R0 = (p && p.speed && p.speed.run) ? p.speed.run * WITHERS_UNITS / p.withers : W * 1.85;
      var T1 = Math.max(T0, W * 1.6); dog.gaitUnits = { walk: W, trot: T1, run: Math.max(R0, T1 * 1.5) };               // la course avance toujours plus vite que le trot (sinon « il court à la vitesse de la marche »)
    }
    function clipLens() {
      var p = dog.pack, c = (p && p.clips) || {}, o = {};
      ['roll', 'sit_down', 'get_up', 'lie_down', 'lie_up', 'eat_down', 'eat_up', 'drink_down', 'drink_up'].forEach(function (k) { if (c[k]) o[k] = c[k].n / (c[k].fps || p.fps || 24); });
      if (c.drop) o.drop = c.drop.n / (c.drop.fps || 24) + (c.walk_stop ? c.walk_stop.n / (c.walk_stop.fps || 24) : 0);
      if (c.pickup && c.pickup.wait) o.pickup = c.pickup.wait + (c.walk_stop ? c.walk_stop.n / (c.walk_stop.fps || 24) : 0);                                                                                                // v2 : le chien attend la fin du clip (balle saisie, tête relevée) avant de repartir
      if (c.front_get_up && !(o.get_up > 0)) o.get_up = c.front_get_up.n / (c.front_get_up.fps || 24);
      if (c.turn) o.turn = c.turn.n / ((c.turn.fps || 24) * TURN_RATE);
      if (c.turn_walk) o.turn_walk = c.turn_walk.n / ((c.turn_walk.fps || 24) * TURN_RATE);
      if (c.turn_walk_c) o.turn_walk_c = c.turn_walk_c.n / ((c.turn_walk_c.fps || 24) * TURN_RATE);
      if (c.turn_stand) o.turn_stand = c.turn_stand.n / ((c.turn_stand.fps || 24) * TURN_RATE);
      if (c.pickup && !c.pickup.wait) o.pickup = c.pickup.n / (c.pickup.fps || 24);
      if (c.bed_enter) o.bed_enter = c.bed_enter.n / (c.bed_enter.fps || 24);
      dog.clipLen = o;
    }
    applyScale(); gaits(); clipLens();

    dog.setGrowth = function (g) { dog.growth = clamp(g, 0, 1); var p = packFor(); if (p !== dog.pack) { dog.pack = p; dog.cur = dog.prev = null; dog.trans = null; gaits(); clipLens(); } applyScale(); };

    function vary(p, name) {
      var list = VARIANTS[name]; if (!list) return name;
      var avail = list.filter(function (c) { return p.clips[c] && clipReady(p, c); }); if (avail.length < 2) return name;
      var vv = dog.vary || (dog.vary = {}), e = vv[name];
      if (!e || dog.t >= e.until || avail.indexOf(e.pick) < 0) { e = vv[name] = { pick: avail[Math.floor(Math.random() * avail.length)], until: dog.t + 6 + Math.random() * 10 }; }
      return e.pick;
    }
    function chooseClip(it) {
      var p = dog.pack, v = it.speed || 0, name;
      if (it.pose === 'bed_enter' && p.clips.bed_enter && clipReady(p, 'bed_enter')) { dog.bedB = true; return 'bed_enter'; }
      if (it.pose === 'sleep' && dog.bedB && p.clips.sleep_b && clipReady(p, 'sleep_b')) return 'sleep_b';       // après être monté dans le panier : même vidéo, raccord parfait
      if (it.pose !== 'sleep') dog.bedB = false;
      var BK = (p.clips.bark && clipReady(p, 'bark')) ? 'bark' : 'front_bark'; if (p.clips.front_bark && clipReady(p, 'front_bark') && dog.cur && (p.clips[dog.cur.name] || {}).view === 'front' && dog.cur.name !== 'front_to_side') BK = 'front_bark'; if (dog.barkUntil > dog.t + ((dog.cur && dog.cur.name === BK) ? 0 : 0.45) && BK && p.clips[BK] && clipReady(p, BK) && v <= 8 && !(dog.cur && ((GAIT[dog.cur.name] && dog.cur.name !== 'sniff') || isTurn(dog.cur.name) || dog.cur.name === 'pickup' || dog.cur.name === 'walk_stop')) && !(it.mode === 'walk' && !(dog.cur && dog.cur.name === BK)) && !it.carrying && !it.dropping && !it.eating && !it.drinking && !it.grabbing && it.pose !== 'sleep' && it.pose !== 'down' && it.pose !== 'roll' && it.pose !== 'pet' && it.pose !== 'joy' && !(it.lift > 1.5)) return BK;
      if (v > 8) { name = gaitByV(p, v); if (it.carrying && p.clips.walk_carry && clipReady(p, 'walk_carry')) name = 'walk_carry'; }
      else if (it.eating) name = 'eat'; else if (it.drinking) name = 'drink'; else if (it.grabbing) name = (p.clips.pickup && clipReady(p, 'pickup')) ? 'pickup' : 'eat'; else if (it.dropping && p.clips.drop && clipReady(p, 'drop')) name = 'drop';
      else name = POSE_CLIP[it.pose] || 'stand';
      if (name === 'sniff' && v <= 8 && p.clips.sniff && p.clips.sniff.gs) name = 'stand';                                                                 // le renifle est un clip « en marche » : à l'arrêt, il se tient debout
      if (name === 'pet') {                                                                                                                                         // caresse : assis si le chien était assis quand elle a commencé, debout sinon (jusqu'à la fin de la caresse)
        if (dog.petSit == null) dog.petSit = !!(dog.cur && SIT_SIDE[CANON[dog.cur.name] || dog.cur.name] && p.clips.pet_sit && clipReady(p, 'pet_sit'));
        if (dog.petSit) name = 'pet_sit';
      } else dog.petSit = null;
      if (it.panting && name === 'down') name = 'down';
      return vary(p, pickClip(p, name));
    }
    function v0(it) { return it.speed || 0; }
    function pickTurn(p, it) {
      var walking = ((it.speed || 0) > 8) || (dog.cur && GAIT[dog.cur.name]), order = walking ? ['turn_walk', 'turn_stand', 'turn'] : ['turn_stand', 'turn_walk', 'turn'];
      if (walking && p.clips.turn_walk_c && clipReady(p, 'turn_walk_c') && Math.random() < 0.5) order.unshift('turn_walk_c');
      for (var i = 0; i < order.length; i++) if (p.clips[order[i]] && clipReady(p, order[i])) return order[i];
      return null;
    }
    dog.update = function (dt, it) {
      it = it || {}; dt = Math.min(dt, 1 / 20); dog.t += dt;
      var p = dog.pack; if (!p) return;
      dog.facing = it.facing === -1 ? -1 : 1; dog.poseName = it.pose || 'stand';
      // demi-tour : quand le chien change de direction en marchant / debout, on joue le clip « turn » (retourné pour l'autre sens)
      dog.turnStarted = false; dog.sinceTurn = (dog.sinceTurn == null ? 99 : dog.sinceTurn) + dt;
      if (dog.turn) { var tcl0 = p.clips[dog.turn.clip || 'turn']; if (!tcl0 || dog.turn.t >= tcl0.n - 1) { dog.turnPrevFlip = dog.turn.flip; dog.turn = null; dog.turnEnd = dog.t; } }
      // le demi-tour attend la fin d'un geste en cours (se lever, s'asseoir, ramasser, boire…) : on garde l'ancien sens à l'écran, puis le demi-tour se joue normalement
      var busyC = !!(dog.cur && ((BUSY[dog.cur.name] && p.clips[dog.cur.name] && dog.cur.t < (p.clips[dog.cur.name].n || 1) - 2) || /^(sit|lie|sleep|pet_sit|eat|drink)/.test(dog.cur.name) && !(BUSY[dog.cur.name]) || it.pose === 'sit' || it.pose === 'down' || it.pose === 'sleep' || it.pose === 'roll' || it.pose === 'pet' || (dog.trans && dog.trans.q.some(function (q) { return POSTURE[q]; }))));
      if (dog.prevFacing != null && dog.facing !== dog.prevFacing && busyC && !dog.turn && dog.pendFace == null) dog.pendFace = dog.prevFacing;
      dog.holdFace = null;
      if (dog.pendFace != null) { if (dog.facing === dog.pendFace) dog.pendFace = null; else { dog.prevFacing = dog.pendFace; if (busyC) dog.holdFace = dog.pendFace; else dog.pendFace = null; } }
      if (dog.prevFacing != null && dog.facing !== dog.prevFacing && !dog.turn && pickTurn(p, it) && dog.sinceTurn > 0.6 && !(it.lift > 14) && it.pose !== 'sit' && it.pose !== 'down' && it.pose !== 'sleep' && it.pose !== 'roll' && it.pose !== 'pet' && ((it.speed || 0) > 8 || !dog.cur || !/^(sit|lie_(?!up)|lie$|sleep|pet|eat|drink|front)/.test(dog.cur.name)) && (!dog.cur || (p.clips[dog.cur.name] || {}).view !== 'front')) {
        dog.turn = { t: 0, flip: dog.prevFacing, clip: pickTurn(p, it) }; dog.turnLen = (dog.clipLen || {})[dog.turn.clip]; dog.turnStarted = true; dog.sinceTurn = 0; dog.trans = null;
      }
      if (dog.prevFacing != null && dog.facing !== dog.prevFacing && !dog.turn && dog.pendFace == null && (!dog.cur || (p.clips[dog.cur.name] || {}).view !== 'front')) dog.flip = { t: 0, from: dog.prevFacing };     // pas de vidéo de demi-tour : il pivote vite (corps qui se resserre puis se rouvre)
      if (dog.flip) { dog.flip.t += dt; if (dog.flip.t >= 0.24) dog.flip = null; }
      dog.prevFacing = dog.pendFace != null ? dog.pendFace : dog.facing;
      if (it.bark && p.clips.front_bark) dog.barkUntil = dog.t + ((p.clips.front_bark.n || 30) / (p.clips.front_bark.fps || 24)) * 1.0;
      var target = dog.turn ? dog.turn.clip : chooseClip(it), name = target;
      if (dog.trans) {
        var qc = p.clips[dog.trans.q[dog.trans.i]];
        if (!qc) dog.trans = null;
        else if (dog.cur && dog.cur.name === dog.trans.q[dog.trans.i] && dog.cur.t >= qc.n - 1) { var fin = dog.cur.name; dog.trans.i++; if (dog.trans.i >= dog.trans.q.length) { dog.lastTarget = dog.trans.target; dog.trans = null; } else if (dog.trans.target !== target && REST[fin]) { dog.lastTarget = REST[fin]; dog.trans = null; } }
      }
      if (dog.trans && dog.trans.target && dog.trans.target !== target && dog.trans.q[dog.trans.i] === 'pet_in') { dog.trans = null; }       // on lâche la caresse : pas d'attente
      // après un demi-tour, ou en s'arrêtant de marcher : on ne passe par « debout » que si l'arrêt dure (sinon un éclair d'une image entre deux clips)
      if (!dog.trans && !dog.turn && (target === 'stand_real' || (CANON[target] || target) === 'stand') && dog.cur && (GAIT[dog.cur.name] || isTurn(dog.cur.name))) {
        if (dog.standSince == null) dog.standSince = dog.t;
        if (dog.t - dog.standSince < 0.14) { target = dog.cur.name; name = target; }
      } else dog.standSince = null;
      if (!dog.trans && !dog.turn && dog.lastTarget && dog.lastTarget !== target) { var tr = transitionFor(p, dog.lastTarget, target); if (tr && !tr.every(function (n) { return clipReady(p, n); })) tr = null; if (tr && tr[0] === 'walk_stop' && !dog.moveFree && !it.carrying && target !== 'eat' && target !== 'drink' && target !== 'pickup' && target !== 'drop') tr = null; if (tr) dog.trans = { q: tr, i: 0, target: target }; }
      // pas de « clignotement » d'allure : une fois lancée, une marche / un trot / une course dure au moins 0,7 s (l'allure suit la vitesse sans changer de clip à chaque image)
      if (!dog.trans && !dog.turn && dog.cur && GAIT[dog.cur.name] && target !== dog.cur.name && GAIT[target] && v0(it) > 8 && dog.t - (dog.curSince || 0) < 0.7) { target = dog.cur.name; name = target; }
      if (!dog.trans && !dog.turn && it.carrying && v0(it) <= 8 && dog.cur && dog.cur.name === 'pickup') { target = 'pickup'; name = 'pickup'; }
      if (dog.cur && GAIT[dog.cur.name]) dog.moveFree = (it.mode === 'walk' || it.mode === 'idle') && !it.carrying;
      if (!dog.trans && !dog.turn) {                         // pas d'image figée : un clip non bouclé arrivé au bout bascule sur son animation de repos (qui bouge : respiration, queue)
        if (dog.restFor && target === dog.restFor) { target = name = dog.restTo; }
        else {
          dog.restFor = null; var cc = dog.cur && p.clips[dog.cur.name], rn = dog.cur && (REST[dog.cur.name] || 'stand');
          if (cc && cc.loop === false && target === dog.cur.name && dog.cur.t >= (cc.n || 1) - 1 && p.clips[rn] && clipReady(p, rn)) { dog.restFor = target; dog.restTo = rn; target = name = rn; }
        }
      }
      dog.lastTarget = target; if (dog.trans) name = dog.trans.q[dog.trans.i];
      if (!dog.cur || dog.cur.name !== name) {
        if (dog.cur) { var ocl = p.clips[dog.cur.name]; if (ocl && ocl.travel && ocl.travel.length) { var gi0 = clamp(Math.floor(dog.cur.t), 0, ocl.travel.length - 1); dog.commit = (dog.commit || 0) + ocl.travel[gi0] * dog.drawScale(cfg.size) * (dog.glideDir || dog.facing); } dog.glide = 0; dog.prev = { name: dog.cur.name, t: dog.cur.t }; dog.fade = 0; }
        dog.fadeDur = (dog.prev && ((p.clips[dog.prev.name] || {}).view !== (p.clips[name] || {}).view)) ? 0.26 : 0.14;
        dog.cur = { name: name, t: 0 }; dog.curSince = dog.t; loadClip(p, name);
      }
      var cl = p.clips[name], fps = cl.fps || p.fps || 24, rate = 1;
      if (name === 'pet_in' || name === 'pet_out') rate = 1.25;
      if (isTurn(name)) rate = TURN_RATE;
      var gm = /^(walk|trot|run|sniff)(_b|_carry)?$/.exec(name);
      if (gm) { var sp = cl.gs || ((p.speed && p.speed[gm[1]]) || 0); var px = dog.drawScale(cfg.size); if (sp > 0) rate = clamp((it.speed || 0) / (sp * px), 0.35, 2.5); }
      dog.cur.t += dt * fps * rate; dog.grabReady = dog.cur.name === 'pickup' && dog.cur.t >= ((p.clips.pickup || {}).grab || 0); dog.dropReady = dog.cur.name === 'drop' && dog.cur.t >= ((p.clips.drop || {}).release || 0); if (dog.cur.name === 'drop' && dog.cur.t >= (p.clips.drop.n || 1) - 1.5) dog.dropDone = true; else if (!it.dropping) dog.dropDone = false; if (dog.turn) dog.turn.t = isTurn(dog.cur.name) ? dog.cur.t : 0;
      if (dog.fade < 1) { dog.fade = Math.min(1, dog.fade + dt / (dog.fadeDur || 0.14)); if (dog.prev) dog.prev.t += dt * (p.clips[dog.prev.name].fps || p.fps || 24); }
      if (cl.travel && cl.travel.length) { var gi = clamp(Math.floor(dog.cur.t), 0, cl.travel.length - 1); if (dog.glideClip !== name) { dog.glideClip = name; dog.glideDir = dog.facing; } dog.glide = cl.travel[gi] * dog.drawScale(cfg.size) * dog.glideDir; } else { dog.glide = 0; dog.glideClip = null; }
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

    dog.takeCommit = function () { var c = dog.commit || 0; dog.commit = 0; return c; };
    dog.draw = function (ctx, X, floorY, S) {
      var p = dog.pack; if (!p || !dog.cur) return dog.geom;
      X += dog.glide || 0;                                                // freinage : le chien glisse un peu vers l'avant (position validée à la fin du clip)
      var k = dog.drawScale(S), f = dog.turn ? dog.turn.flip : (dog.holdFace != null ? dog.holdFace : dog.facing), lift = ((dog._it && dog._it.lift) || 0) * S * dog.sh.scale;
      floorY -= lift;
      ctx.save(); ctx.translate(X, floorY);
      // ombre douce
      var sw = ((p.clips[dog.cur.name] || {}).view === 'front') ? 0.42 : 0.72;
      ctx.fillStyle = 'rgba(0,0,0,0.13)'; ctx.beginPath(); ctx.ellipse(0, 1, p.withers * k * sw, p.withers * k * 0.075, 0, 0, Math.PI * 2); ctx.fill();
      function layer(name, t, a) { var fr = (p.clips[name] || {}).view === 'front' ? 1 : (isTurn(name) ? (dog.turn ? dog.turn.flip : (dog.turnPrevFlip != null ? dog.turnPrevFlip : f)) : f); if (dog.flip && fr === f) { var e = dog.flip.t / 0.24; fr = (e < 0.5 ? dog.flip.from : f) * (0.42 + 0.58 * Math.abs(2 * e - 1)); } ctx.save(); ctx.scale(fr * k, k); drawFrame(ctx, p, name, t, a); ctx.restore(); }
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
    /** vrai tant que le chien n'a pas ses premières images (il apparaît ensuite d'un coup, entier). */
    dog.loading = function () { var p = dog.pack; return !p || !(clipReady(p, 'stand') || clipReady(p, 'stand_real') || clipReady(p, 'walk')); };
    dog.mouthOffset = function (poseName) {
      var p = dog.pack; if (!p) return { x: 60, h: 20 }; var cl = p.clips[pickClip(p, POSE_CLIP[poseName] || 'stand')] || {}, wd = p.withers;
      var cax = cl.ax != null ? cl.ax : p.anchor.x, cay = cl.ay != null ? cl.ay : p.anchor.y;
      var mx = cl.mouth ? (cl.mouth[0] - cax) / wd : 0.62, my = cl.mouth ? (cay - cl.mouth[1]) / wd : 0.2;
      return { x: mx * WITHERS_UNITS, h: my * WITHERS_UNITS };
    };
    /** distance (unités chien) entre le point d'appui du chien et la balle au début du clip « ramasse » ; 0 si pas de clip. */
    /** vrai tant que les images du pack arrivent encore (réseau) : le chien reste debout, il ne commence rien (sinon : images manquantes, enchaînements coupés). Jamais plus de 120 s. */
    dog.waitLoad = function () { var p = dog.pack; if (!p || !p._loading || p._loadDone) return false; if (Date.now() - (p._t0 || 0) > 120000) { p._loadDone = true; return false; } return true; };
    dog.loadProgress = function () { var p = dog.pack; if (!p) return 1; var n = 0, ok = 0; Object.keys(p.clips).forEach(function (k) { n++; if (clipReady(p, k)) ok++; }); return n ? ok / n : 1; };
    dog.postureBusy = function () {
      var p = dog.pack; if (!p || !dog.cur) return false;
      if (dog.trans && dog.trans.q.some(function (q) { return POSTURE[q]; })) return true;
      var cl = p.clips[dog.cur.name]; return !!(POSTURE[dog.cur.name] && cl && dog.cur.t < cl.n - 1);
    };
    dog.hasDrop = function () { var p = dog.pack; return !!(p && p.clips.drop && clipReady(p, 'drop')); };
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

  return { transitionFor: transitionFor, create: create, preload: preload, register: register, has: has, hasAny: hasAny, colors: colors, find: find, setBase: function (b) { BASE = b || ''; }, clipReady: clipReady, packs: packs, POSE_CLIP: POSE_CLIP };
});
