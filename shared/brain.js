/* FONI — cerveau comportemental du chien.
 * Machine à états : repos, balade, sieste dans le panier, gamelle, jeu (rapporter la balle), roulé sur le dos, caresses, réveil.
 * Logique pure (aucun accès DOM) : testable sous Node. Unités : pixels écran ; le sol est à y = floorY.
 * UMD : window.TT.brain ou require(). */
(function (root, factory) {
  var cat = (typeof module === 'object' && module.exports) ? require('./catalog.js') : root.TT.catalog;
  var api = factory(cat);
  if (typeof module === 'object' && module.exports) module.exports = api;
  else { root.TT = root.TT || {}; root.TT.brain = api; }
})(typeof self !== 'undefined' ? self : this, function (catalog) {
  'use strict';

  function clamp(v, a, b) { return v < a ? a : v > b ? b : v; }
  function sm(t) { t = clamp(t, 0, 1); return t * t * (3 - 2 * t); }

  var SPEED = { walk: 62, trot: 190, run: 340 };            // unités chien / s (comme le moteur de rendu)
  // r = rayon (unités) ; bounce = rebond ; roll = roule (balles) ou glisse (os)
  var TOY_UNITS = { tennis: { r: 6, bounce: 0.58, roll: true }, spiky: { r: 6.4, bounce: 0.5, roll: true }, yarn: { r: 6.8, bounce: 0.3, roll: true }, bone: { r: 9, bounce: 0.22, roll: false }, whitebone: { r: 9, bounce: 0.22, roll: false }, soccer: { r: 6.4, bounce: 0.62, roll: true }, redball: { r: 6.2, bounce: 0.66, roll: true } };
  var BASKET_UNITS = { w: 192, h: 36, lift: 13 };
  var BOWL_UNITS = { w: 84, h: 14, cup: 19 };       // double gamelle : croquettes à gauche (−cup), eau à droite (+cup)

  // Le chien ne parle pas : seulement des aboiements. kind -> variantes (vide = pas de bulle).
  var BARKS = {
    greet: ['Wouf !', 'Waf waf !', 'Ouaf !', 'Waf !'], play: ['Waf waf !', 'Ouaf ouaf !', 'Wouf !'], back: ['Wouf wouf !', 'Waf waf !'], sleep: [], hungry: ['Waf !', 'Waf waf !', 'Wouf !'],
    thirsty: ['Waf !', 'Waf waf !'], yum: [], got: ['Waf waf waf !', 'Ouaf !', 'Wouf wouf !'], treat: ['Waf !', 'Ouaf !'], here: ['Wouf !', 'Waf !'], pet: [], idle: ['Wouf !', 'Waf !']
  };

  function create(opts) {
    var spd = { walk: SPEED.walk, trot: SPEED.trot, run: SPEED.run };   // vitesses propres à ce chien (le chien « Réel » impose celles de son pack)
    var rnd = opts.rng || Math.random, cfg = catalog.sanitize(opts.config), demo = !!opts.demo, W = opts.width, floorY = opts.floorY;
    var api = opts.dog;                                      // { scale(): px par unité, halfLen(): unités, mouthOffset(pose): {x,h} }
    var T = demo ? 0.4 : 1;                                  // en démo tout va plus vite
    var name = cfg.name;
    function S() { return api.scale(); }
    function P() { return api.prop ? api.prop() : api.scale(); }   // échelle des accessoires (indépendante de la croissance du chien)
    function margin() { return api.halfLen() * S() * 0.8 + 6; }
    function R(a, b) { return a + (b - a) * rnd(); }
    function pickFrom(arr) { return arr[Math.floor(rnd() * arr.length) % arr.length]; }
    function say(kind) {
      var arr = BARKS[kind]; if (!arr || !arr.length) return;
      st.bark = 1;                                              // la gueule s'ouvre même si les bulles sont désactivées
      if (cfg.speech) st.bubble = { text: pickFrom(arr), t: 0, life: 1.7 };
    }

    var st = {
      x: W * 0.5, facing: 1, pose: 'stand', speed: 0, wag: 0.12, excite: 0, bark: 0, lift: 0, look: null, carrying: null, drinking: false,
      panting: false, eating: false, eyeClosed: false, bubble: null, events: [], mode: 'idle', energy: 0.85, thirst: 0.2, hunger: 0.35, happy: 0.5, bowlLevel: 0, ask: null, hand: null, hop: 0
    };
    var objs = { basket: null, bowl: null }, toys = [], kibbles = [], bowlKeep = { food: 0, water: 0 };
    var act = { mode: 'idle', t: 0, dur: 3, sub: '', tx: 0, n: 0, wait: 0 };
    var heartT = 0, hoverT = 0, idleChatT = R(40, 90) * T, lastIdle = 0, wasIdleLong = false, playUrgeT = R(25, 70) * T, throwsLeft = 0;
    var petHold = 0, grow = null;
    var basketFrac = (typeof cfg.basketX === 'number' && cfg.basketX >= 0 && cfg.basketX <= 1) ? cfg.basketX : null, lieCaress = 0, leaveBasket = false, petBlock = 0, pendingToy = false;
    var bowlFrac = (typeof cfg.bowlX === 'number' && cfg.bowlX >= 0 && cfg.bowlX <= 1) ? cfg.bowlX : null, dragging = null;
    function clampBasket(x) { var hw = BASKET_UNITS.w * P() * 0.5 + 4; return clamp(x, hw, Math.max(hw, W - hw)); }
    function clampBowl(x) { var hw = BOWL_UNITS.w * P() * 0.5 + 70 * P(); return clamp(x, hw, Math.max(hw, W - hw)); }
    /** emplacement initial de la double gamelle : de l'autre côté du panier. */
    function bowlHome() { var bx = objs.basket ? objs.basket.x : (cfg.basketSide === 'left' ? W * 0.26 : W * 0.74); return clampBowl(bx < W / 2 ? W * 0.74 : W * 0.26); }
    /** le panier et la double gamelle ne peuvent pas se superposer (au repos). */
    function overlapBB(bx, wx) { return Math.abs(bx - wx) < (BASKET_UNITS.w * 0.5 + BOWL_UNITS.w * 0.5) * P() + 8; }
    var heartQ = [], sinceCaress = R(10, 40), sinceToy = R(5, 30), askCool = R(300, 600) * T, wantNow = null, reactDone = false;

    // ---- cœurs : toujours UN par un (un cœur, puis un autre un peu plus haut, sur le côté…), jamais en grappe ----
    function heartSeq(n, gap, o) {
      var t = (o && o.delay) || 0, side = rnd() < 0.5 ? -1 : 1;
      for (var k = 0; k < n; k++) { heartQ.push({ d: t, ox: side * (4 + rnd() * 14) + (k ? 0 : 0), oy: -6 - k * (12 + rnd() * 6), k: k }); side = -side; t += gap * (0.8 + rnd() * 0.5); }
    }
    /** cœurs « occasionnels » (il joue, mange, boit) : pas à chaque fois ; 1, 2, 3 cœurs ou parfois toute une série. */
    function maybeHearts(p) {
      if (rnd() > (p == null ? 0.55 : p)) return;
      var r = rnd(); heartSeq(r < 0.4 ? 1 : r < 0.68 ? 2 : r < 0.88 ? 3 : 5 + Math.floor(rnd() * 3), 0.3);
    }
    /** cœurs « câlin » : à chaque caresse, série complète. */
    function caressHearts() { heartSeq(4 + Math.floor(rnd() * 3), 0.3); }

    function layout() {
      var s = P(), m = margin();
      objs.basket = cfg.basket ? { id: cfg.basket, lift: ((catalog.BASKETS.filter(function (b) { return b.id === cfg.basket; })[0]) || {}).lift || BASKET_UNITS.lift, x: cfg.basketSide === 'left' ? Math.max(m, BASKET_UNITS.w * s * 0.6) : W - Math.max(m, BASKET_UNITS.w * s * 0.6), side: cfg.basketSide } : null;
      if (objs.basket && basketFrac != null) objs.basket.x = clampBasket(basketFrac * W);
      objs.bowl = (cfg.bowlFood || cfg.bowlWater || cfg.bowl) ? { x: bowlHome(), food: bowlKeep.food, water: bowlKeep.water } : null;
      if (objs.bowl && bowlFrac != null) objs.bowl.x = clampBowl(bowlFrac * W);
      if (objs.bowl && objs.basket && overlapBB(objs.basket.x, objs.bowl.x)) { bowlFrac = null; objs.bowl.x = bowlHome(); }     // position mémorisée devenue invalide (écran plus petit…)
      if (objs.bowl) objs.bowl.tx = objs.bowl.x;
      if (objs.basket) objs.basket.tx = objs.basket.x;
      if (cfg.toy && !toys.length) toys.push({ kind: cfg.toy, x: W * (0.45 + 0.1 * rnd()), y: floorY - TOY_UNITS[cfg.toy].r * s, vx: 0, vy: 0, rot: 0, vr: 0, drag: false, carried: false, r: TOY_UNITS[cfg.toy].r });
      toys.forEach(function (t) { t.r = (TOY_UNITS[t.kind] || TOY_UNITS.tennis).r; });
    }
    layout();
    st.x = objs.basket ? objs.basket.x + (objs.basket.side === 'left' ? 1 : -1) * 120 * S() : W * 0.5;
    st.x = clamp(st.x, margin(), W - margin());

    function setMode(m, o) {
      if (act && act.mode === 'ask' && m !== 'ask') askCool = R(420, 900) * T;
      act = { mode: m, t: 0, dur: 3, sub: '', tx: st.x, n: 0, wait: 0 };
      if (o) for (var k in o) act[k] = o[k];
      st.mode = m;
      st.drinking = false; st.eating = false; st.panting = false; st.eyeClosed = false; st.look = null; st.hop = 0;
      if (m !== 'ask') { st.ask = null; }
    }
    function inBounds(x) { return clamp(x, margin(), W - margin()); }

    /** Marche vers tx. Renvoie true une fois arrivé. */
    function moveTo(tx, dt, gait, slow) {
      var s = S(), dx = tx - st.x, d = Math.abs(dx);
      var vmax = (gait === 'run' ? spd.run : gait === 'trot' ? spd.trot : spd.walk) * s * (slow || 1);
      if (d < 3) { st.speed += (0 - st.speed) * Math.min(1, dt * 12); if (st.speed < 4) { st.speed = 0; return true; } return false; }
      var want = Math.min(vmax, Math.max(spd.walk * s * 0.35, d * 3.2));
      st.speed += (want - st.speed) * Math.min(1, dt * 5);
      if (d > 8) st.facing = dx > 0 ? 1 : -1;
      var step = Math.min(d, st.speed * dt); st.x += (dx > 0 ? 1 : -1) * step;
      return false;
    }
    // Une chose à la fois : quand l'utilisateur enchaîne les clics, les demandes (double-clic, jouet, panier) sont mises en file et jouées l'une après l'autre,
    // sans jamais couper l'action en cours. Une demande identique déjà en attente (ou en cours) est ignorée : cliquer 10 fois = une seule réaction.
    var intentQ = [], intentGap = 0, intentLast = {}, gT = 0;
    var poseSince = 0;
    var frozenMove = false, clipLen = {}, holdT = 0, lastPose = 'stand';            // durées des clips « transition » du chien Réel (se lève, roule…)
    function stopMoving(dt) { st.speed += (0 - st.speed) * Math.min(1, dt * 10); if (st.speed < 3) st.speed = 0; }
    function gaitFor(v) { return v > spd.trot * 1.1 * S() ? 'run' : v > spd.walk * 1.4 * S() ? 'trot' : 'walk'; }

    // ---- décision ------------------------------------------------------------------------------------------
    function pick(input) {
      var e = st.energy, c = [], idle = input && input.userIdle || 0;
      c.push(['idle', 2.2]); c.push(['sit', 1.6]); c.push(['walk', 2.5 * e + 0.6]); c.push(['sniff', 0.9]); c.push(['shake', 0.35]); c.push(['down', 1.4 * (1.3 - e)]);
      if (e > 0.35) c.push(['roll', 0.45 + 0.4 * st.happy]);
      c.push(['sleep', (0.9 - e) * 3.2 + (idle > 150 ? 6 : 0) + (objs.basket ? 0.8 : 0)]);
      if (objs.bowl) {
        var bw0 = objs.bowl;
        if (bw0.water > 0.05) c.push(['drink', st.thirst > 0.45 ? st.thirst * 9 : st.thirst * 1.2]);
        if (bw0.food > 0.04) c.push(['eat', st.hunger > 0.45 ? st.hunger * 12 : st.hunger * 1.5 + 0.1]);
      }
      if (toys.length) { c.push(['chew', 0.6]); if (e > 0.3) c.push(['play', 1.4 * e + (playUrgeT <= 0 ? 6 : 0)]); }
      c.push(['bark', 0.25]);
      if (e > 0.55) c.push(['zoom', 0.9 + 2 * st.happy * e]);
      if (askCool <= 0 && wantList().length) c.push(['ask', 2.2 + 3 * Math.max(st.hunger - 0.4, st.thirst - 0.45, 0)]);
      var tot = 0, i; for (i = 0; i < c.length; i++) tot += Math.max(0.01, c[i][1]);
      var r = rnd() * tot;
      for (i = 0; i < c.length; i++) { r -= Math.max(0.01, c[i][1]); if (r <= 0) return c[i][0]; }
      return 'idle';
    }
    /** ce que le chien peut vouloir maintenant (un seul à la fois : on en tire UN). */
    function wantList() {
      var o = [], bw = objs.bowl;
      if (bw && bw.food <= 0.04 && st.hunger > 0.4) o.push(['food', 1 + (st.hunger - 0.4) * 5]);
      if (bw && bw.water <= 0.05 && st.thirst > 0.45) o.push(['water', 1 + (st.thirst - 0.45) * 5]);
      if (sinceCaress > 600 && st.happy < 0.85) o.push(['pet', 1.2]);
      if (toys.length && sinceToy > 480 && st.energy > 0.35) o.push(['toy', 1.2]);
      return o;
    }
    function pickWant() { var l = wantList(), t = 0, i; if (!l.length) return null; for (i = 0; i < l.length; i++) t += l[i][1]; var r = rnd() * t; for (i = 0; i < l.length; i++) { r -= l[i][1]; if (r <= 0) return l[i][0]; } return l[0][0]; }
    function start(m, input) {
      var s = S(), toy = toys[0];
      switch (m) {
        case 'idle': setMode('idle', { dur: R(3, 8) * T, pose: pickFrom(['stand', 'stand', 'alert', 'stand', 'pant']) }); break;
        case 'shake': setMode('idle', { dur: 2.4 * T, pose: 'shake' }); break;
        case 'sit': setMode('idle', { dur: R(5, 12) * T, pose: 'sit' }); break;
        case 'down': setMode('idle', { dur: R(8, 20) * T, pose: 'down' }); break;
        case 'sniff': setMode('walk', { tx: inBounds(st.x + (rnd() < 0.5 ? -1 : 1) * R(120, 380) * s), pose: 'sniff', slow: 0.7 }); break;
        case 'walk': setMode('walk', { tx: inBounds(R(margin(), W - margin())), pose: 'stand', trot: st.energy > 0.55 && rnd() < 0.4 }); break;
        case 'roll': setMode('roll', { dur: Math.max(R(3.2, 5) * (demo ? 0.8 : 1), (clipLen.roll || 0) + 0.15), sub: 'down' }); break;
        case 'sleep': setMode('sleep', { sub: objs.basket ? 'goto' : 'lie', dur: R(30, 90) * T }); say('sleep'); break;
        case 'drink': setMode('drink', { sub: 'goto', dur: R(3.5, 6) * (demo ? 0.7 : 1) }); break;
        case 'eat': if (objs.bowl && objs.bowl.food > 0.02) setMode('eat', { sub: 'goto' }); else start('idle'); break;
        case 'beg': case 'ask': {
          var wnt = wantNow || pickWant(); wantNow = null; if (!wnt) { start('idle'); break; }
          var mn = forcedManner || pickFrom(['sit', 'sit', 'down', 'bark', 'bark']);                       // la manière de demander est tirée au hasard, indépendamment de ce qu'il veut
          setMode('ask', { sub: (wnt === 'food' || wnt === 'water') && objs.bowl ? 'goto' : 'show', want: wnt, manner: mn, dur: R(16, 26) * T, barkT: R(0.6, 1.4) });
          if (act.sub === 'show') st.ask = { want: wnt, manner: mn, t: 0 };
          break;
        }
        case 'react': startReact(); break;
        case 'zoom': setMode('walk', { tx: inBounds(st.x < W / 2 ? W - margin() - R(0, 200) * s : margin() + R(0, 200) * s), pose: 'stand', run: true, legs: 1 + Math.floor(R(0, 2.99)) }); st.wag = 1; st.excite = 1; say('play'); break;
        case 'chew': sinceToy = 0; if (toy) setMode('chew', { sub: 'goto', dur: R(5, 10) * T }); else start('idle'); break;
        case 'play': sinceToy = 0; if (toy) { setMode('play', { sub: 'fetchidle', n: 0 }); throwsLeft = 6; playUrgeT = R(60, 150) * T; } else start('idle'); break;
        case 'bark': setMode('idle', { dur: 2.2, pose: 'alert', bark: true }); st.bark = 1; say('greet'); break;
        default: start('idle');
      }
    }

    /** double-clic sur le panier : le chien arrête ce qu'il fait, y va, monte dedans et dort 30 s à 1 min 30. */
    function sendToBasket() {
      if (!objs.basket) return false; if (st.carrying) dropToy(); st.ask = null; st.hop = 0;
      if (act.mode === 'sleep') return true;
      setMode('sleep', { sub: 'goto', dur: R(30, 90) }); st.wag = 0.4; return true;
    }
    /** le panier suit la souris sur la ligne du sol, sans jamais sortir de l'écran. */
    function moveBasket(x) {
      var b = objs.basket; if (!b) return null;
      if (!dragging || dragging.kind !== 'basket') dragging = { kind: 'basket', x0: b.x };
      b.x = clampBasket(x); b.tx = b.x; return b.x / W;
    }
    /** la double gamelle suit la souris ; le chien qui mange / boit / attend la suit aussi. */
    function moveBowl(x) {
      var w = objs.bowl; if (!w) return null;
      if (!dragging || dragging.kind !== 'bowl') dragging = { kind: 'bowl', x0: w.x };
      var nx = clampBowl(x), moved = Math.abs(nx - w.x) > 1.5; w.x = nx; w.tx = nx;
      if (moved && (act.mode === 'eat' || act.mode === 'drink' || act.mode === 'ask' || act.mode === 'beg') && act.sub !== 'goto') { act.sub = 'goto'; act.t = 0; st.ask = null; st.eating = false; st.drinking = false; }
      return nx / W;
    }
    /** relâché : si l'objet est devant l'autre (panier / gamelles), il retourne à sa place d'avant ; sinon la nouvelle position est gardée. */
    function endDrag(kind) {
      var d = dragging; dragging = null; var b = objs.basket, w = objs.bowl;
      if (!d || d.kind !== kind) {                                            // pas de glissement en cours : on vérifie quand même que rien n'est superposé
        if (b && w && overlapBB(b.tx != null ? b.tx : b.x, w.tx != null ? w.tx : w.x)) {
          var cand = (kind === 'bowl' ? [bowlHome(), clampBowl(W * 0.26), clampBowl(W * 0.74)] : [clampBasket(W * 0.86), clampBasket(W * 0.14), clampBasket(W * 0.5)]), ok = null;
          cand.forEach(function (c) { if (ok == null && !overlapBB(kind === 'basket' ? c : (b.tx != null ? b.tx : b.x), kind === 'bowl' ? c : (w.tx != null ? w.tx : w.x))) ok = c; });
          if (ok != null) { if (kind === 'bowl') { w.tx = ok; bowlFrac = ok / W; } else { b.tx = ok; basketFrac = ok / W; } return { frac: ok / W, returned: true }; }
        }
        return { frac: kind === 'basket' ? basketFrac : bowlFrac, returned: false };
      }
      if (b && w && overlapBB(kind === 'basket' ? b.x : (b.tx != null ? b.tx : b.x), kind === 'bowl' ? w.x : (w.tx != null ? w.tx : w.x))) {
        if (kind === 'basket') { b.tx = d.x0; return { frac: basketFrac != null ? basketFrac : d.x0 / W, returned: true }; }
        w.tx = d.x0; return { frac: bowlFrac != null ? bowlFrac : d.x0 / W, returned: true };
      }
      if (kind === 'basket' && b) basketFrac = b.x / W; else if (kind === 'bowl' && w) bowlFrac = w.x / W;
      return { frac: kind === 'basket' ? basketFrac : bowlFrac, returned: false };
    }
    /** clic sur le jouet, ou jouet déplacé puis lâché : le chien y va en courant ou en trottinant (au hasard) et fait une des animations de jeu. */
    function toyPlay() {
      var toy = toys[0]; if (!toy) return false;
      if (st.carrying) dropToy(); st.ask = null; st.hop = 0;
      if (act.mode === 'sleep' || act.mode === 'roll') { pendingToy = true; wakeUp('up'); return true; }
      if (act.mode === 'pet' || act.mode === 'react') { st.hand = st.hand && { kind: 'leave', t: 0, dur: 0.5 }; }
      var gait = rnd() < 0.5 ? 'run' : 'trot', pick = ['fetch', 'chew', 'strut', 'bow'][Math.floor(rnd() * 3.999)];
      sinceToy = 0; playUrgeT = R(60, 150) * T; st.wag = 0.9; st.excite = 1;
      if (pick === 'chew' || pick === 'strut') setMode('chew', { sub: 'goto', dur: R(5, 10) * T, gait: gait, forceStrut: pick === 'strut' });
      else { setMode('play', { sub: 'rush', gait: gait, after: pick }); throwsLeft = 5; }
      return true;
    }
    function wakeUp(why) {
      if (act.mode !== 'sleep' && act.mode !== 'roll') return;
      setMode('wake', { dur: 1.5 });
      if (why === 'back') say('back'); else say('greet');
    }

    function toyAtRest(t) { return !!t && !t.carried && !t.drag && t.y >= floorY - t.r * P() - 3 && Math.abs(t.vy) < 60 && Math.abs(t.vx) < 30; }
    /** Va vers le jouet quand il est ARRÊTÉ : il attend (immobile, debout) tant que la balle roule ou vole ; puis allure selon la distance (course > trot > marche) et ralentit en arrivant. Renvoie true quand il est arrivé. */
    function goToToy(tx, dt) {
      var t = toys[0], s = S();
      if (!toyAtRest(t)) { stopMoving(dt); st.pose = 'stand'; st.wag = 0.8; act.g2 = null; return false; }
      var d = Math.abs(tx - st.x);
      if (act.g2 == null) { var u = d / s; act.g2 = u > 430 ? 'run' : u > 200 ? 'trot' : 'walk'; }
      var g = act.g2; if (g !== 'walk' && d < 120 * s) g = (g === 'run' && d > 70 * s) ? 'trot' : 'walk';
      return moveTo(tx, dt, g, 1);
    }
    function landingX(t) {                                     // prédit où atterrit un jouet lancé (pour courir au bon endroit)
      var g = 2300, fy = floorY - t.r * P(), h = Math.max(0, fy - t.y), vy = t.vy, disc = vy * vy + 2 * g * h;
      var tf = (vy + Math.sqrt(Math.max(0, disc))) / g; if (!isFinite(tf)) tf = 0;
      return clamp(t.x + t.vx * tf * 0.9, margin(), W - margin());
    }

    // ---- boucle --------------------------------------------------------------------------------------------
    function update(dt, input) {
      dt = Math.min(dt, 0.05); input = input || {}; input_last = input;
      var s = S(), toy = toys[0], cur = input.cursor || null, i;
      st.events.length = 0;
      st.energy = clamp(st.energy + (act.mode === 'sleep' && act.sub === 'rest' ? 0.02 : act.mode === 'idle' && (act.pose === 'down' || act.pose === 'sit') ? 0.004 : -0.0035 * (st.speed > 0 ? 2 : 0.6)) * dt * (demo ? 2 : 1), 0.05, 1);
      st.thirst = clamp(st.thirst + 0.0006 * dt * (demo ? 2 : 1), 0, 1); st.hunger = clamp(st.hunger + 0.0004 * dt * (demo ? 2 : 1), 0, 1); st.happy = clamp(st.happy - 0.0006 * dt, 0, 1);      // soif / faim / envie de câlins : seulement de temps en temps (≈ 12–20 min)
      playUrgeT -= dt; idleChatT -= dt;
      if (st.bubble) { st.bubble.t += dt; if (st.bubble.t > st.bubble.life) st.bubble = null; }
      if (st.bark > 0) st.bark = Math.max(0, st.bark - dt * 3);

      var idleSec = input.userIdle || 0;
      if (idleSec > 120) wasIdleLong = true;
      if (wasIdleLong && idleSec < 4) { wasIdleLong = false; if (act.mode === 'sleep') wakeUp('back'); else { say('back'); st.wag = 1; } }

      // ----- entrées utilisateur (priorités) -----
      gT += dt; petBlock = Math.max(0, petBlock - dt);
      var petting = !!(input.hover && input.pressing) && petBlock <= 0, grabbed = toys.some(function (t) { return t.drag; });
      var cursorNear = cur && Math.abs(cur.x - st.x) < 90 * s && cur.y > floorY - 170 * s;
      hoverT = input.hover ? hoverT + dt : 0;
      sinceCaress += dt; sinceToy += dt; askCool -= dt; reactLock -= dt;
      if (input.basketDbl && objs.basket) enqueue('basket');
      if (input.dbl && act.mode === 'sleep' && !userBusy()) { leaveBasket = true; petBlock = 0.9; wakeUp('up'); st.hand = { kind: 'land', t: 0, dur: 1.6 }; caressHearts(); lieCaress = 0; }
      else if (input.dbl && !grabbed) { enqueue('react'); }
      else if (petting && act.mode === 'sleep') {           // allongé : on le caresse sans le réveiller (main + cœurs)
        if (lieCaress <= 0) { st.hand = { kind: 'follow', t: 0, dur: 99 }; caressHearts(); heartT = 0.4; } lieCaress = 1.4; sinceCaress = 0;
        heartT -= dt; if (!heartQ.length && heartT <= 0) { heartT = 0.35 + rnd() * 0.4; heartSeq(3 + Math.floor(rnd() * 3), 0.3); }
      }
      else if (petting && reactLock <= 0 && act.mode !== 'pet' && act.mode !== 'react' && act.mode !== 'sleep') { if (act.mode === 'sleep' || act.mode === 'roll') { wakeUp(); } setMode('pet', { sub: 'enter' }); petHold = 0; sinceCaress = 0; st.hand = { kind: 'follow', t: 0, dur: 99 }; caressHearts(); }
      if (act.mode === 'pet' && !petting) { petHold += dt; if (petHold > 1.4) { setMode('idle', { dur: 3, pose: 'sit' }); st.happy = 1; say('pet'); if (st.hand && st.hand.kind === 'follow') st.hand = { kind: 'leave', t: 0, dur: 0.6 }; } } else if (act.mode === 'pet') petHold = 0;
      if (st.hand) { st.hand.t += dt; if (lieCaress > 0) { lieCaress -= dt; if (lieCaress <= 0) st.hand = { kind: 'leave', t: 0, dur: 0.6 }; } else if (st.hand.kind === 'follow' && act.mode !== 'pet') st.hand = { kind: 'leave', t: 0, dur: 0.6 }; else if (st.hand.t > st.hand.dur) st.hand = null; }
      // file des cœurs : un à la fois
      for (i = heartQ.length - 1; i >= 0; i--) { heartQ[i].d -= dt; if (heartQ[i].d <= 0) { var hq = heartQ.splice(i, 1)[0]; st.events.push({ type: 'heart', ox: hq.ox, oy: hq.oy, k: hq.k, x: st.x + st.facing * 20 * s, y: floorY - 110 * s }); } }
      if (input.poke) { st.wag = 1; st.excite = 1; if (act.mode === 'sleep') { /* caresse, il ne se réveille pas */ } else if (act.mode === 'idle' || act.mode === 'walk') { st.bark = 1; say('greet'); } }

      // ----- croquettes / friandises : physique -----
      for (i = kibbles.length - 1; i >= 0; i--) {
        var kb = kibbles[i];
        if (kb.delay > 0) { kb.delay -= dt; continue; }
        kb.vy += 2300 * dt; kb.x += kb.vx * dt; kb.y += kb.vy * dt; kb.rot += kb.vr * dt;
        var bowl = objs.bowl;
        if (kb.liquid) {                                         // filet d'eau qui tombe dans la gamelle de droite
          if (bowl && Math.abs(kb.x - (bowl.x + BOWL_UNITS.cup * P())) < 12 * P() && kb.y >= floorY - BOWL_UNITS.h * 0.9 * P()) { bowl.water = clamp(bowl.water + 0.07, 0, 1); bowlKeep.water = bowl.water; kibbles.splice(i, 1); st.events.push({ type: 'splash', x: kb.x, y: floorY - (BOWL_UNITS.h + 1) * P() }); continue; }
          if (kb.y >= floorY - 2 * P()) { kibbles.splice(i, 1); continue; }
        } else if (kb.treat) {
          if (kb.y >= floorY - 5 * P()) { kb.y = floorY - 5 * P(); if (Math.abs(kb.vy) > 200) { kb.vy = -kb.vy * 0.3; kb.vx *= 0.5; } else { kb.vy = 0; kb.vx *= 0.8; kb.landed = true; } }
        } else if (bowl && Math.abs(kb.x - (bowl.x - BOWL_UNITS.cup * P())) < 15 * P() && kb.y >= floorY - (BOWL_UNITS.h * 0.55 + 4 + bowl.food * 6) * P()) {
          bowl.food = clamp(bowl.food + 0.075, 0, 1); bowlKeep.food = bowl.food; kibbles.splice(i, 1); st.events.push({ type: 'tick', x: kb.x, y: kb.y }); continue;
        } else if (kb.y >= floorY - 3 * P()) { kibbles.splice(i, 1); continue; }
        if (kb.x < 0 || kb.x > W) kibbles.splice(i, 1);
      }
      // ----- jouets : physique -----
      toys.forEach(function (t) {
        var r = t.r * P(), fy = floorY - r;
        if (t.carried) return;
        if (t.drag) { t.vx = t.vy = 0; t.y = Math.min(t.y, fy); return; }
        var TU = TOY_UNITS[t.kind] || TOY_UNITS.tennis;
        t.vy += 2300 * dt; t.x += t.vx * dt; t.y += t.vy * dt; t.rot += t.vr * dt;
        if (t.y >= fy) { t.y = fy; if (Math.abs(t.vy) > 160) { t.vy = -t.vy * TU.bounce; t.vr *= 0.8; } else t.vy = 0; var fr = TU.roll ? 0.9 : 5; t.vx -= t.vx * Math.min(1, fr * dt); if (Math.abs(t.vx) < 6) t.vx = 0; t.vr = TU.roll ? t.vx / r : t.vr * 0.9; }
        if (t.x < r) { t.x = r; t.vx = Math.abs(t.vx) * 0.6; } if (t.x > W - r) { t.x = W - r; t.vx = -Math.abs(t.vx) * 0.6; }
      });
      if (input.toyRelease && toy) enqueue({ k: 'toy', fast: Math.hypot(input.toyRelease.vx, input.toyRelease.vy) > 260 });
      intentGap -= dt;
      if (intentQ.length && intentGap <= 0 && !userBusy()) {
        var it = intentQ.shift(), ik = it.k || it; intentGap = 0.35; intentLast[ik] = gT;
        if (ik === 'basket') sendToBasket();
        else if (ik === 'react') { if (act.mode === 'sleep' && gT - (intentLast.basket || -99) < 8) { /* il vient de s'installer au panier : on le laisse dormir */ } else if (act.mode === 'sleep') { leaveBasket = true; petBlock = 0.9; wakeUp('up'); st.hand = { kind: 'land', t: 0, dur: 1.6 }; caressHearts(); lieCaress = 0; } else startReact(); }
        else if (ik === 'toy' && toy) {
          if (it.fast && st.energy > 0.12 && act.mode !== 'sleep') { setMode('play', { sub: 'chase', gait: 'run' }); throwsLeft = Math.max(throwsLeft, 5); }
          else toyPlay();                                 // simple clic ou jouet reposé : il y va (en courant ou en trottinant) et joue
        }
      }
      if (grabbed && (act.mode === 'idle' || act.mode === 'walk' || act.mode === 'play' && act.sub === 'wait')) { st.look = { x: toy.x - st.x, y: toy.y - (floorY - 60 * s) }; }

      // ----- modes -----
      var xBefore = st.x; act.t += dt;
      var m = act.mode;
      if (wakeAfter > 0) { wakeAfter -= dt; if (wakeAfter <= 0 && objs.bowl && (m === 'idle' || m === 'walk' || m === 'ask' || m === 'beg')) start(wakeMode); }
      if (!dragging) {                                                                // retour en douceur à la position d'avant (déposé devant l'autre objet)
        ['bowl', 'basket'].forEach(function (k) { var o = objs[k]; if (o && o.tx != null && Math.abs(o.tx - o.x) > 0.5) { o.x += (o.tx - o.x) * Math.min(1, dt * 5); if (Math.abs(o.tx - o.x) <= 0.5) o.x = o.tx; } });
      }
      st.bowlLevel = objs.bowl ? objs.bowl.food : 0; m = act.mode;
      st.wag = Math.max(0.1, st.wag - dt * 0.5); st.excite = Math.max(0, st.excite - dt * 0.4);
      st.lift += (liftTarget() - st.lift) * Math.min(1, dt * 9);
      function liftTarget() {            // le chien monte progressivement par-dessus le bord du panier, et redescend en en sortant
        var b = objs.basket; if (!b || !(act.mode === 'sleep' || act.mode === 'wake' && act.t < 0.8)) return 0;
        var hw = BASKET_UNITS.w * 0.5 * s * 0.8, dxb = Math.abs(st.x - b.x); return b.lift * clamp((hw - dxb) / (26 * s) + 0.0, 0, 1);
      }

      if (m === 'idle') {
        stopMoving(dt); st.pose = act.pose || 'stand'; if (st.carrying) st.pose = 'carry';
        if (cur && !grabbed) { var dx = cur.x - st.x, dyy = cur.y - (floorY - 70 * s); if (Math.abs(dx) < 420 * s) { st.look = { x: dx, y: dyy }; if (Math.abs(dx) > 40 * s && act.t > 0.6 && rnd() < dt * 0.6) st.facing = dx > 0 ? 1 : -1; } }
        if (input.hover) { st.wag = Math.max(st.wag, 0.55); if (st.pose === 'down') st.pose = 'sit'; }
        if (cfg.speech && !st.bubble && idleChatT <= 0 && !input.hover) { idleChatT = R(70, 160) * T; say(rnd() < 0.6 ? 'idle' : 'greet'); }
        if (act.t > act.dur) start(pick(input), input);
      } else if (m === 'walk') {
        st.pose = act.pose || 'stand'; if (st.carrying) st.pose = 'carry';
        var arrived = moveTo(act.tx, dt, act.run ? 'run' : act.trot ? 'trot' : 'walk', act.slow);
        if ((arrived || act.t > 30) && act.run && act.legs > 1) { act.legs--; act.t = 0; act.tx = inBounds(st.x < W / 2 ? W - margin() - R(0, 120) * s : margin() + R(0, 120) * s); }
        else if (arrived || act.t > 30) { if (act.run) { setMode('idle', { dur: R(2, 3.5), pose: pickFrom(['joy', 'pant', 'pant']) }); st.wag = 1; maybeHearts(0.5); } else if (st.pose === 'sniff' && rnd() < 0.7) { setMode('idle', { dur: R(2, 4) * T, pose: 'sniff' }); } else start(pick(input), input); }
      } else if (m === 'sleep') {
        var b = objs.basket;
        if (b && act.sub !== 'goto' && act.sub !== 'lie') { st.x = b.x; st.speed = 0; }          // le chien suit le panier si on le déplace
        if (act.sub === 'goto') {
          st.pose = 'stand'; var be = api.bedEnter ? api.bedEnter() : null;
          if (be && be.len > 0) {        // vrai clip : le chien s'arrête à côté du panier, puis monte dedans (le clip est ancré sur la position couchée)
            if (act.face == null || act.t < 0.05) act.face = st.x <= b.x ? 1 : -1;
            var okb = moveTo(b.x + act.face * be.dx * s, dt, 'walk', 0.9);
            if (okb) { act.sub = 'enter'; act.t = 0; st.facing = act.face; st.x = b.x; st.speed = 0; st.wag = 0.3; }
          } else {
            var ok = moveTo(b.x, dt, 'walk', 0.9);
            if (ok) { act.sub = 'settle'; act.t = 0; st.facing = b.side === 'right' ? -1 : 1; }
          }
        } else if (act.sub === 'enter') { stopMoving(dt); st.pose = 'bed_enter'; st.x = b.x; if (act.t > (api.bedEnter().len || 3) + 0.05) { act.sub = 'rest'; act.t = 0; }
        } else if (act.sub === 'lie') { stopMoving(dt); st.pose = 'down'; if (act.t > 2.2) { act.sub = 'rest'; act.t = 0; } }
        else if (act.sub === 'settle') { stopMoving(dt); st.pose = act.t < 1.0 ? 'sit' : 'down'; if (act.t > 2.4) { act.sub = 'rest'; act.t = 0; } }
        else { stopMoving(dt); st.pose = 'sleep'; st.eyeClosed = true; st.wag = 0.05; st.energy = clamp(st.energy + 0.01 * dt * (demo ? 3 : 1), 0, 1); if (act.t > act.dur) wakeUp(); }
      } else if (m === 'wake') {
        stopMoving(dt); st.pose = 'stretch'; st.wag = Math.max(st.wag, 0.4);
        if (act.t > act.dur) {
          st.wag = 0.8;
          if (pendingToy) { pendingToy = false; leaveBasket = false; toyPlay(); }
          else if (leaveBasket && objs.basket) { leaveBasket = false; var ob = objs.basket, dirO = ob.x < W / 2 ? 1 : -1; setMode('walk', { tx: inBounds(ob.x + dirO * (BASKET_UNITS.w * 0.5 * s + 90 * s)), pose: 'stand', slow: 0.9 }); }
          else setMode('idle', { dur: R(2, 4) * T, pose: 'alert' });
        }
      } else if (m === 'drink') {
        var bw = objs.bowl, mo = api.mouthOffset('drink') || { x: 60 }, off = mo.x * s, wx = bw.x + BOWL_UNITS.cup * P(), face = st.x < wx ? 1 : -1, tx = wx - face * (off - 9 * s);
        if (act.sub === 'goto') { st.pose = 'stand'; if (moveTo(inBounds(tx), dt, 'walk', 1)) { st.facing = face; act.sub = 'drink'; act.t = 0; } }
        else { stopMoving(dt); st.facing = face; st.pose = 'drink'; st.drinking = true; bw.water = Math.max(0, bw.water - dt * 0.05); bowlKeep.water = bw.water; if (act.t > act.dur) { st.thirst = 0; setMode('idle', { dur: 3, pose: 'stand' }); st.wag = 0.5; } }
      } else if (m === 'eat') {
        var bw2 = objs.bowl; if (!bw2) { start('idle'); }
        else {
          var mo2 = api.mouthOffset('eat') || api.mouthOffset('drink') || { x: 60 }, off2 = (mo2.x - 9) * s, fx2 = bw2.x - BOWL_UNITS.cup * P(), face2 = st.x < fx2 ? 1 : -1;
          if (act.sub === 'goto') { st.pose = 'stand'; st.wag = Math.max(st.wag, 0.6); if (moveTo(inBounds(fx2 - face2 * off2), dt, st.hunger > 0.6 ? 'trot' : 'walk', 1)) { st.facing = face2; act.sub = 'eat'; act.t = 0; } }
          else if (act.sub === 'eat') {
            stopMoving(dt); st.facing = face2; st.pose = 'drink'; st.eating = true; st.wag = 0.35;
            if (act.food0 == null) act.food0 = bw2.food; bw2.food = Math.max(0, act.food0 * (1 - clamp(act.t / (demo ? 4 : 8), 0, 1))); bowlKeep.food = bw2.food;      // les croquettes disparaissent peu à peu : gamelle vide à la fin st.hunger = clamp(st.hunger - dt * 0.12, 0, 1);
            heartT -= dt; if (heartT <= 0) { heartT = 0.16 + rnd() * 0.12; st.events.push({ type: 'crumb', x: fx2 + (rnd() - 0.5) * 22 * P(), y: floorY - 12 * P(), dir: face2 }); }
            if (bw2.food <= 0.02) { bw2.food = 0; bowlKeep.food = 0; act.sub = 'lick'; act.t = 0; st.eating = false; }
          } else {                                        // lèche la gamelle
            stopMoving(dt); st.facing = face2; st.pose = 'drink'; st.wag = 0.6; st.jaw = 0.3;
            if (act.t > 1.4) { st.hunger = 0; st.happy = 1; setMode('idle', { dur: 4, pose: 'sit' }); st.wag = 1; say('yum'); maybeHearts(0.6); }
          }
        }
      } else if (m === 'beg') {
        // gamelle vide : il se place à côté, assis, et aboie en regardant la personne derrière l'écran
        var bw3 = objs.bowl;
        var needF = bw3 && st.hunger > 0.35 && bw3.food <= 0.04, needW = bw3 && st.thirst > 0.4 && bw3.water <= 0.05;
        if (!bw3) start('idle');
        else if (bw3.food > 0.04 && st.hunger > 0.25) start('eat');
        else if (bw3.water > 0.05 && st.thirst > 0.25 && !needF) start('drink');
        else if (!needF && !needW) setMode('idle', { dur: 3, pose: 'sit' });
        else {
          var side = bw3.x < W / 2 ? 1 : -1;                              // côté du centre de l'écran
          if (act.sub === 'goto') {
            st.pose = 'stand';
            if (moveTo(inBounds(bw3.x + side * (BOWL_UNITS.w * 0.5 * P() + 52 * s)), dt, 'walk', 1)) { act.sub = 'sit'; act.t = 0; st.facing = -side; act.barkT = 0.7; }
          } else {
            stopMoving(dt); st.pose = 'sit'; st.wag = 0.55; st.facing = -side;
            st.look = cur ? { x: cur.x - st.x, y: cur.y - (floorY - 70 * s) } : { x: -side * 20, y: -140 };
            act.barkT -= dt; if (act.barkT <= 0) { say(needF ? 'hungry' : 'thirsty'); act.barkT = R(3.2, 5.2) * (demo ? 0.6 : 1); }
            if (act.t > act.dur) setMode('idle', { dur: 4, pose: 'down' });
          }
        }
      } else if (m === 'treat') {
        var tr = null; for (i = 0; i < kibbles.length; i++) if (kibbles[i].treat) { tr = kibbles[i]; break; }
        if (act.sub === 'wait') {
          stopMoving(dt); st.pose = 'sit'; st.wag = 1; st.excite = 1; if (tr) st.look = { x: tr.x - st.x, y: tr.y - (floorY - 120 * s) };
          if (tr && tr.landed) { act.sub = 'snap'; act.t = 0; st.facing = tr.x > st.x ? 1 : -1; }
          if (!tr || act.t > 6) setMode('idle', { dur: 3, pose: 'sit' });
        } else if (act.sub === 'snap') {
          st.pose = 'stand'; if (tr && moveTo(inBounds(tr.x - (tr.x > st.x ? 1 : -1) * 44 * s), dt, 'trot', 1)) { act.sub = 'eat'; act.t = 0; } else if (!tr) setMode('idle', { dur: 3, pose: 'sit' });
        } else {
          stopMoving(dt); st.pose = 'chew'; st.eating = false;
          if (act.t < 0.4 && tr) { kibbles.splice(kibbles.indexOf(tr), 1); st.events.push({ type: 'crumb', x: st.x + st.facing * 50 * s, y: floorY - 14 * s, dir: st.facing }); }
          if (act.t > 1.8) { st.hunger = clamp(st.hunger - 0.15, 0, 1); st.happy = 1; st.wag = 1; setMode('idle', { dur: 3, pose: 'sit' }); say('yum'); maybeHearts(0.6); }
        }
      } else if (m === 'call') {
        st.pose = 'stand'; st.wag = 0.9; st.excite = 0.8;
        var tg = cur ? clamp(cur.x + (st.x < cur.x ? -1 : 1) * 120 * s, margin(), W - margin()) : (act.tx || W * 0.5);
        if (moveTo(tg, dt, Math.abs(tg - st.x) > 500 * s ? 'run' : 'trot', 1) || act.t > 14) { st.facing = cur ? (cur.x > st.x ? 1 : -1) : st.facing; st.happy = 1; setMode('idle', { dur: 6, pose: 'sit' }); st.wag = 1; say('here'); }
      } else if (m === 'roll') {
        stopMoving(dt); st.pose = (clipLen.roll > 0 || act.t >= 0.6) ? 'roll' : 'down'; st.wag = 0.7; st.eyeClosed = false;
        if (act.t > act.dur) { st.happy = 1; setMode('idle', { dur: 3, pose: 'stand' }); }
      } else if (m === 'chew') {
        if (!toy) start('idle');
        else if (act.sub === 'goto') { st.pose = 'stand'; if (goToToy(inBounds(toy.x - (toy.x > st.x ? 1 : -1) * reachU() * s), dt)) { act.sub = 'pickup'; act.t = 0; st.facing = toy.x > st.x ? 1 : -1; } else if (act.t > 20) setMode('idle', { dur: 3, pose: 'stand' }); }
        else if (act.sub === 'pickup') { stopMoving(dt); st.pose = 'chew'; if (act.t > (clipLen.pickup || 0.9)) { toy.carried = true; st.carrying = toy; act.t = 0; if (act.forceStrut != null ? act.forceStrut : R(0, 1) < 0.6) { act.sub = 'strut'; act.legs = 2 + Math.floor(R(0, 2.99)); act.tx = strutTarget(s); } else act.sub = 'chew'; } }
        else if (act.sub === 'strut') { st.pose = 'carry'; st.wag = 0.8; if (moveTo(act.tx, dt, 'walk', 1) || act.t > 14) { act.legs--; act.t = 0; if (act.legs <= 0) { if (api.hasDrop && api.hasDrop()) { act.sub = 'drop'; act.t = 0; } else { dropToy(); st.happy = 1; setMode('idle', { dur: 3, pose: 'stand' }); } } else act.tx = strutTarget(s); } }
        else if (act.sub === 'drop') { stopMoving(dt); st.pose = 'stand'; st.wag = 0.5; if ((!st.carrying && api.dropDone && api.dropDone()) || act.t > (clipLen.drop || 1.2) + 2) { if (st.carrying) dropToy(); st.happy = 1; setMode('idle', { dur: 3, pose: 'stand' }); } }
        else { stopMoving(dt); st.pose = 'chew'; if (act.t > act.dur) { if (api.hasDrop && api.hasDrop()) { act.sub = 'drop'; act.t = 0; } else { dropToy(); setMode('idle', { dur: 3, pose: 'stand' }); } } }
      } else if (m === 'ask') {
        var bwA = objs.bowl, wnt = act.want;
        if (wnt === 'food' && bwA && bwA.food > 0.04) { st.happy = Math.max(st.happy, 0.8); start('eat'); }
        else if (wnt === 'water' && bwA && bwA.water > 0.05) { start('drink'); }
        else if (wnt === 'toy' && (!toy || grabbed)) { if (!toy) start('idle'); else { st.look = { x: toy.x - st.x, y: toy.y - (floorY - 60 * s) }; stopMoving(dt); st.pose = 'ask_sit'; st.wag = 1; } }
        else if (act.sub === 'goto') {
          st.pose = 'stand'; var sideA = bwA.x < W / 2 ? 1 : -1;
          if (moveTo(inBounds(bwA.x + sideA * (BOWL_UNITS.w * 0.5 * P() + 52 * s)), dt, 'walk', 1)) { act.sub = 'show'; act.t = 0; st.ask = { want: wnt, manner: act.manner, t: 0 }; }
        } else {
          stopMoving(dt); st.look = cur ? { x: cur.x - st.x, y: cur.y - (floorY - 70 * s) } : { x: 0, y: -140 };
          if (!st.ask) st.ask = { want: wnt, manner: act.manner, t: 0 }; st.ask.t = act.t;
          if (act.manner === 'down') { st.pose = 'down'; st.wag = 0.3; }
          else { st.pose = 'ask_sit'; st.wag = act.manner === 'bark' ? 0.8 : 0.5; }
          act.barkT -= dt;
          if (act.barkT <= 0) {
            if (act.manner === 'bark') { say(wnt === 'water' ? 'thirsty' : wnt === 'food' ? 'hungry' : 'here'); act.barkT = R(2.4, 4.2) * (demo ? 0.6 : 1); }
            else { act.barkT = R(9, 14); if (rnd() < 0.5) say('here'); }            // calme : un petit « waf » de temps en temps seulement
          }
          if (act.t > act.dur) setMode('idle', { dur: 4, pose: 'down' });
        }
      } else if (m === 'react') {
        stopMoving(dt); st.wag = 1; st.excite = 1;
        if (act.sub === 'pet') { st.pose = 'pet'; if (!heartQ.length) { heartT -= dt; if (heartT <= 0) { heartT = 0.35 + rnd() * 0.4; heartSeq(3 + Math.floor(rnd() * 3), 0.3); } } }
        else if (act.sub === 'jump') {
          st.pose = 'stand'; var ph = act.t / 0.6; st.hop = act.t < 2.4 ? 24 * Math.abs(Math.sin(Math.PI * ph)) : 0;
          var hn = Math.floor(ph); if (hn !== act.lastHop && act.t < 2.4) { act.lastHop = hn; st.bark = 1; if (cfg.speech && !st.bubble) say('play'); }
        } else { st.pose = 'joy'; act.barkT = (act.barkT == null ? 0.3 : act.barkT) - dt; if (act.barkT <= 0) { say('play'); act.barkT = 1.3; } if (!heartQ.length) { heartT -= dt; if (heartT <= 0) { heartT = 0.8; heartSeq(2, 0.3); } } }
        if (act.t > act.dur) { st.hop = 0; setMode('idle', { dur: R(2.5, 4), pose: pickFrom(['sit', 'stand', 'alert']) }); st.happy = 1; }
      } else if (m === 'pet') {
        stopMoving(dt); st.pose = 'pet'; st.wag = 1; st.excite = 1;
        if (!heartQ.length) { heartT -= dt; if (heartT <= 0) { heartT = 0.35 + rnd() * 0.4; heartSeq(3 + Math.floor(rnd() * 3), 0.3); } }       // en continu tant qu'on le caresse, toujours un cœur à la fois
        if (act.t > 1.2 && !st.bubble && cfg.speech && rnd() < dt * 0.3) say('pet');
      } else if (m === 'play') {
        playTick(dt, toy, cur, s, input);
      }
      // le chien finit de se lever (clip « get_up ») avant de repartir : on le garde sur place, debout
      poseSince += dt;
      if (holdT <= 0 && (lastPose === 'sit' || lastPose === 'down') && st.pose !== lastPose && poseSince < 2.2 && act.mode !== 'sleep' && act.mode !== 'wake' && act.mode !== 'pet' && act.mode !== 'react' && act.mode !== 'roll' && !grabbed) { st.pose = lastPose; st.speed = 0; st.x = xBefore; }       // minimum 2 s dans une posture
      if (frozenMove) { st.speed = 0; st.x = xBefore; }                 // le chien est en plein geste (se lever, s'asseoir, manger…) : il ne glisse pas
      if (holdT > 0) { holdT -= dt; st.speed = 0; st.x = xBefore; st.pose = 'stand'; lastPose = 'stand'; poseSince = 0; }
      else {
        if (lastPose === 'sit' && st.pose !== 'sit' && st.pose !== 'down' && st.pose !== 'sleep' && act.mode !== 'sleep' && act.mode !== 'pet' && clipLen.get_up > 0) { holdT = clipLen.get_up; st.speed = 0; st.x = xBefore; st.pose = 'stand'; }
        else if (lastPose === 'down' && st.pose !== 'down' && st.pose !== 'sleep' && st.pose !== 'roll' && act.mode !== 'sleep' && act.mode !== 'wake' && act.mode !== 'pet' && clipLen.lie_up > 0) { holdT = clipLen.lie_up + ((st.pose === 'sit') ? 0 : (clipLen.get_up || 0) * 0.6); st.speed = 0; st.x = xBefore; if (st.pose !== 'sit') st.pose = 'stand'; }
        if (st.pose !== lastPose) poseSince = 0;
        lastPose = st.pose;
      }
      // anti-sortie d'écran
      st.x = clamp(st.x, margin() * 0.5, W - margin() * 0.5);
      // le jouet porté suit la gueule : géré par la scène (elle connaît la gueule) ; ici on ne met que l'état
      return st;
    }

    /** Actions déclenchées par l'utilisateur (dock). Renvoie false si l'action n'est pas possible. */
    function userAction(name, arg) {
      var s = S(), bw = objs.bowl, toy = toys[0];
      if (name === 'feed') {
        if (!bw) return false;
        for (var k = 0; k < 14; k++) kibbles.push({ x: bw.x - BOWL_UNITS.cup * P() + (rnd() - 0.5) * 16 * P(), y: floorY - (300 + rnd() * 110) * P(), vx: (rnd() - 0.5) * 30, vy: 0, rot: rnd() * 6, vr: (rnd() - 0.5) * 12, delay: k * 0.085, tone: rnd() });
        if (act.mode === 'sleep' || act.mode === 'roll') wakeUp();
        st.wag = 1; st.excite = 1; if (act.mode === 'idle' || act.mode === 'walk' || act.mode === 'wake') { setMode('idle', { dur: 1.6, pose: 'alert' }); st.look = { x: bw.x - st.x, y: -80 }; }
        st.hunger = Math.max(st.hunger, 0.55); st.bark = 1; say('hungry');
        wakeMode = 'eat'; wakeAfter = 1.6; return true;
      }
      if (name === 'water') {
        if (!bw) return false;
        for (var w = 0; w < 14; w++) kibbles.push({ x: bw.x + BOWL_UNITS.cup * P() + (rnd() - 0.5) * 8 * P(), y: floorY - (300 + rnd() * 60) * P(), vx: 0, vy: 0, rot: 0, vr: 0, delay: w * 0.07, liquid: true, tone: 0 });
        st.thirst = Math.max(st.thirst, 0.5);
        if (act.mode === 'ask' || act.mode === 'beg' || act.mode === 'idle' || act.mode === 'walk') { wakeMode = 'drink'; wakeAfter = 2.2; st.wag = 1; }
        return true;
      }
      if (name === 'ball' || name === 'toy') {
        if (!toy) return false;
        if (toy.carried) dropToy(); toy.drag = false;
        var from = arg && arg.from === 'left' ? 'left' : arg && arg.from === 'right' ? 'right' : (st.x < W / 2 ? 'right' : 'left');
        var ox = from === 'left' ? 30 : W - 30, oy = floorY - (330 + R(0, 60)) * P();
        var far = R(0.3, 0.7) * W, lx = clamp(st.x + (st.x < W / 2 ? 1 : -1) * far, 80, W - 80), tf = R(0.9, 1.15), g = 2300, fy = floorY - toy.r * P();
        toy.x = ox; toy.y = oy; toy.vx = (lx - ox) / tf; toy.vy = (fy - oy - 0.5 * g * tf * tf) / tf; toy.vr = toy.vx / (toy.r * P() * 2);
        if (act.mode === 'sleep' || act.mode === 'roll') wakeUp();
        setMode('play', { sub: 'chase' }); throwsLeft = 6; st.excite = 1; st.wag = 1; st.energy = Math.max(st.energy, 0.5); st.bark = 1; return true;
      }
      if (name === 'treat') {
        if (act.mode === 'sleep' || act.mode === 'roll') wakeUp();
        if (st.carrying) dropToy();
        var tx = st.x + st.facing * 70 * s;
        kibbles.push({ x: clamp(tx, 40, W - 40), y: floorY - 320 * P(), vx: 0, vy: 0, rot: 0, vr: 6, treat: true, landed: false, delay: 0, tone: 0 });
        setMode('treat', { sub: 'wait' }); st.excite = 1; say('treat'); return true;
      }
      if (name === 'call') { if (act.mode === 'sleep' || act.mode === 'roll') wakeUp(); if (st.carrying) dropToy(); setMode('call', { tx: input_last.cursor ? input_last.cursor.x : W * 0.5 }); st.wag = 1; st.bark = 1; return true; }
      if (name === 'sleep') { if (st.carrying) dropToy(); start('sleep'); return true; }
      if (name === 'roll') { if (st.carrying) dropToy(); start('roll'); return true; }
      if (name === 'sit') { if (st.carrying) dropToy(); setMode('idle', { dur: 8, pose: 'sit' }); st.wag = 0.6; return true; }
      return false;
    }
    var wakeAfter = 0, wakeMode = 'eat', input_last = {};
    function dropToy() { var t = st.carrying; if (!t) return; t.carried = false; st.carrying = null; t.vx = st.facing * 30; t.vy = -80; }

    function strutTarget(s) { var d = (st.x < W * 0.3 ? 1 : st.x > W * 0.7 ? -1 : (R(0, 1) < 0.5 ? -1 : 1)); return inBounds(st.x + d * (200 + R(0, 280)) * s); }
    var reactLock = 0, lastReact = '', forcedManner = null, forcedReact = null;
    /** double-clic sur le chien : la main se pose, puis réaction tirée au hasard (caresse vidéo, saut de joie, roulade, aboiement joyeux) — toujours avec des cœurs. */
    /** le chien est occupé par une réaction demandée par l'utilisateur (ou en train de se relever / s'allonger) : on ne l'interrompt pas. */
    function userBusy() {
      var m = act.mode;
      if (holdT > 0 || reactLock > 0) return true;
      if (m === 'react' || m === 'play' || m === 'roll' || m === 'pet' || m === 'wake') return true;
      if (m === 'chew') return true;
      if (m === 'sleep') return act.sub === 'goto' || act.sub === 'enter' || act.sub === 'lie';
      return false;
    }
    function enqueue(k) {
      var kind = k.k || k;
      if (kind === 'toy' && intentQ.some(function (q) { return (q.k || q) === 'toy'; })) { for (var i = 0; i < intentQ.length; i++) if ((intentQ[i].k || intentQ[i]) === 'toy') intentQ[i] = k; return; }   // jouet : on garde le dernier geste
      if (intentQ.some(function (q) { return (q.k || q) === kind; })) return;                      // déjà en attente
      if (kind === 'toy' && (act.mode === 'play' || act.mode === 'chew')) return;                    // déjà en train de jouer avec
      if (intentLast[kind] != null && gT - intentLast[kind] < 2.5) return;                           // même geste juste après : c'est un rebond de clics
      if (kind === 'react' && act.mode === 'react') return;                                          // déjà en train de réagir
      if (kind === 'basket' && act.mode === 'sleep') return;                                         // déjà au panier
      if (intentQ.length >= 3) return;
      intentQ.push(k);
    }
    function startReact() {
      var ks = ['pet', 'pet', 'jump', 'roll', 'joy'].filter(function (k) { return k !== lastReact; }); var k = forcedReact || pickFrom(ks); lastReact = k;
      if (st.carrying) dropToy();
      st.hand = { kind: 'land', t: 0, dur: k === 'pet' ? 3.4 : 2.7 }; sinceCaress = 0; st.happy = 1; st.wag = 1; st.excite = 1; heartQ.length = 0;
      if (k === 'roll') { start('roll'); reactLock = act.dur + 0.3; caressHearts(); return; }
      setMode('react', { sub: k, dur: k === 'pet' ? R(5.5, 8) : k === 'jump' ? 2.7 : 3.6, lastHop: 0 }); reactLock = 0.6;
      if (k !== 'pet') caressHearts();
    }
    function reachU() { var r = api.pickupReach ? api.pickupReach() : 0; return r > 10 ? r : 50; }
    /** appelé par la scène quand le clip « ramasse » arrive au moment où la gueule saisit la balle : le jouet suit alors la gueule. */
    function putDownToy() { var t = st.carrying; if (!t) return; t.carried = false; st.carrying = null; t.vx = st.facing * 6; t.vy = -12; }
    function attachToy() { var t = toys[0]; if (t && !t.carried && ((act.mode === 'chew' && act.sub === 'pickup') || (act.mode === 'play' && act.sub === 'grab'))) { t.carried = true; st.carrying = t; } }
    function playTick(dt, toy, cur, s, input) {
      if (!toy) { start('idle'); return; }
      var sub = act.sub;
      if (sub === 'fetchidle') {                      // prend le jouet et l'apporte à l'utilisateur
        st.pose = 'stand'; st.look = null;
        var ok = goToToy(inBounds(toy.x - (toy.x > st.x ? 1 : -1) * reachU() * s), dt);
        if (ok) { st.facing = toy.x > st.x ? 1 : -1; act.sub = 'grab'; act.t = 0; }
      } else if (sub === 'grab') {
        stopMoving(dt); st.pose = 'sniff'; if (act.t > (clipLen.pickup || 0.7)) { toy.carried = true; st.carrying = toy; act.sub = 'bring'; act.t = 0; st.wag = 1; st.happy = 1; say('got'); }
      } else if (sub === 'bring') {
        st.pose = 'carry'; st.wag = 0.8;
        var target = cur ? clamp(cur.x + (st.x < cur.x ? -1 : 1) * 130 * s, margin(), W - margin()) : W * 0.5;
        if (moveTo(target, dt, 'trot', 1) && act.t > 1.4) { st.facing = cur && cur.x < st.x ? -1 : 1; if (api.hasDrop && api.hasDrop()) { act.sub = 'putdown'; act.t = 0; } else { dropToy(); toy.vx = st.facing * 80; act.sub = 'invite'; act.t = 0; say('play'); } }
      } else if (sub === 'putdown') {                 // il pose la balle devant l'utilisateur (clip « drop » : tête baissée, balle lâchée), puis l'invite à jouer
        stopMoving(dt); st.pose = 'stand'; st.wag = 0.8;
        if ((!st.carrying && api.dropDone && api.dropDone()) || act.t > (clipLen.drop || 1.2) + 2) { if (st.carrying) dropToy(); act.sub = 'invite'; act.t = 0; say('play'); }
      } else if (sub === 'invite') {
        stopMoving(dt); st.pose = act.t < 3.5 ? 'bow' : 'alert'; st.wag = 1; st.excite = 1; st.look = cur ? { x: cur.x - st.x, y: cur.y - (floorY - 60 * s) } : null;
        if (act.t > 1 && act.t < 1.1) st.bark = 1;
        if (act.t > (demo ? 7 : 14)) { setMode('idle', { dur: 3, pose: 'sit' }); }
      } else if (sub === 'chase') {                   // le jouet vole : on court là où il retombe
        var t = toy; st.pose = 'stand'; st.wag = 0.7; st.excite = 1;
        var onGround = t.y >= floorY - t.r * P() - 3 && Math.abs(t.vy) < 60;
        var lx = onGround ? t.x : landingX(t);
        var near = Math.abs(t.x - st.x) < 46 * s && toyAtRest(t);
        if (near) { st.facing = t.x > st.x ? 1 : -1; act.sub = 'grab'; act.t = 0; }
        else goToToy(inBounds(lx), dt);
        if (act.t > 20) { setMode('idle', { dur: 3, pose: 'stand' }); }
      } else if (sub === 'rush') {                    // clic / jouet reposé : course (ou trot) vers le jouet, puis animation au hasard
        st.pose = 'stand'; st.wag = 0.8; st.excite = 1;
        var tr = toy, grd = tr.y >= floorY - tr.r * P() - 3 && Math.abs(tr.vy) < 60, rx = grd ? tr.x : landingX(tr);
        if (toyAtRest(tr) && Math.abs(tr.x - st.x) < 46 * s) { st.facing = tr.x > st.x ? 1 : -1; if (act.after === 'bow') { act.sub = 'bowplay'; act.t = 0; } else { act.sub = 'grab'; act.t = 0; } }
        else goToToy(inBounds(rx), dt);
        if (act.t > 20) setMode('idle', { dur: 3, pose: 'stand' });
      } else if (sub === 'bowplay') {                 // révérence de jeu devant le jouet, un petit « wouf », puis il le prend
        stopMoving(dt); st.pose = 'bow'; st.wag = 1; st.excite = 1; if (act.t > 0.7 && act.t < 0.8) st.bark = 1;
        if (act.t > 2.4) { act.sub = 'grab'; act.t = 0; }
      } else if (sub === 'tired') {
        stopMoving(dt); st.pose = 'down'; st.panting = true; if (act.t > 6) setMode('idle', { dur: 5, pose: 'down' });
      } else { act.sub = 'fetchidle'; }
      // après le retour : quand l'utilisateur relance (chase) la logique recommence ; fatigue
      if (sub === 'bring' && st.energy < 0.18) { dropToy(); act.sub = 'tired'; act.t = 0; }
    }

    // ---- interactions avec les jouets (appelées par la scène / l'overlay) ----
    function grabToy(i, x, y) { var t = toys[i]; if (!t) return; if (t.carried) { dropToy(); } t.drag = true; t.x = x; t.y = y; t.vx = t.vy = 0; }
    function dragToy(i, x, y) { var t = toys[i]; if (!t || !t.drag) return; t.x = clamp(x, t.r, W - t.r); t.y = clamp(y, 20, floorY - t.r * P()); }
    function releaseToy(i, vx, vy) {
      var t = toys[i]; if (!t) return; t.drag = false; t.vx = clamp(vx, -2600, 2600); t.vy = clamp(vy, -2600, 1200); t.vr = t.vx / (t.r * P() * 1.5);
      return { vx: t.vx, vy: t.vy };
    }
    function resize(w, fy) { W = w; floorY = fy; var old = objs.basket; layout(); st.x = inBounds(st.x); toys.forEach(function (t) { t.x = clamp(t.x, t.r, W - t.r); t.y = Math.min(t.y, floorY - t.r * P()); }); }
    function reconfigure(newCfg) {
      cfg = catalog.sanitize(newCfg); name = cfg.name;
      // le jouet en cours (au sol, lancé ou dans la gueule) reste là : seul son style change ; il disparaît seulement si on le retire
      if (!cfg.toy) { toys.length = 0; st.carrying = null; }
      else { toys.forEach(function (t) { t.kind = cfg.toy; t.r = (TOY_UNITS[cfg.toy] || TOY_UNITS.tennis).r; }); }
      if (typeof cfg.basketX === 'number') basketFrac = cfg.basketX; if (typeof cfg.bowlX === 'number') bowlFrac = cfg.bowlX;
      layout(); st.x = inBounds(st.x);
      if (act.mode === 'sleep' && !objs.basket) { setMode('sleep', { sub: 'rest', dur: R(12, 40) * T }); }              // panier retiré pendant la sieste : il continue de dormir sur place
      else if (((act.mode === 'eat' || act.mode === 'drink' || act.mode === 'ask' || act.mode === 'beg') && !objs.bowl)) { st.ask = null; setMode('idle', { dur: 2, pose: 'stand' }); }
    }

    // la première image : le chien arrive et dit bonjour
    st.bubble = null; setMode('idle', { dur: 2, pose: 'alert' }); say('greet');

    return {
      startReact: function () { startReact(); }, moveBasket: moveBasket, moveBowl: moveBowl, toyPlay: toyPlay, endDrag: endDrag, sendToBasket: sendToBasket, bowlFrac: function () { return bowlFrac; }, basketFrac: function () { return basketFrac; }, state: st, objs: objs, toys: toys, kibbles: kibbles, act: userAction, update: update, grabToy: grabToy, dragToy: dragToy, releaseToy: releaseToy, resize: resize, reconfigure: reconfigure,
      forceMode: function (m) { var p = String(m).split(':'); wantNow = p[0] === 'ask' ? (p[1] || null) : null; forcedManner = p[0] === 'ask' ? p[2] || null : null; forcedReact = p[0] === 'react' ? p[1] || null : null; start(p[0], {}); forcedManner = forcedReact = null; }, wake: wakeUp,
      attachToy: attachToy, putDownToy: putDownToy,
      freezeMove: function (f) { frozenMove = !!f; }, holdFor: function (sec) { holdT = Math.max(holdT, sec || 0); },
      nudge: function (dx) { st.x = inBounds(st.x + dx); if (act) act.tx = st.x; },
      setClipLen: function (o) { if (!o) return; ['roll', 'get_up', 'sit_down', 'lie_up', 'lie_down', 'pickup', 'drop'].forEach(function (k) { if (o[k] >= 0) clipLen[k] = o[k]; }); },
      setSpeeds: function (o) { if (!o) return; if (o.walk > 0) spd.walk = o.walk; if (o.trot > 0) spd.trot = o.trot; if (o.run > 0) spd.run = o.run; },
      get mode() { return act.mode; }, get sub() { return act.sub; }, units: { TOY: TOY_UNITS, BASKET: BASKET_UNITS, BOWL: BOWL_UNITS }, SPEED: SPEED
    };
  }

  return { create: create, SPEED: SPEED, TOY_UNITS: TOY_UNITS, BASKET_UNITS: BASKET_UNITS, BOWL_UNITS: BOWL_UNITS };
});
