/* FONI — moteur de rendu du chien (Canvas 2D, vectoriel, animé par squelette).
 *
 * Principe : un squelette 2D de profil (épaule, hanche, cou, tête, 4 pattes à 2 segments + IK, queue à 8 segments,
 * oreilles à ressort) est calculé à chaque image à partir d'une POSE (ressorts amortis) et d'une ALLURE (cycle de marche).
 * Le corps est ensuite peint : dégradés de pelage par région, marquages propres à la race (selle, masque, taches, mouchetures),
 * mèches de poils déterministes (pas de scintillement), plumes (golden), fraise (berger), ombre au sol.
 *
 * Repère local : unités « garrot du berger allemand = 100 », origine au sol, y vers le haut, chien regardant vers +x.
 * UMD : window.TT.renderer ou require().
 */
(function (root, factory) {
  var cat = (typeof module === 'object' && module.exports) ? require('./catalog.js') : root.TT.catalog;
  var api = factory(cat);
  if (typeof module === 'object' && module.exports) module.exports = api;
  else { root.TT = root.TT || {}; root.TT.renderer = api; }
})(typeof self !== 'undefined' ? self : this, function (catalog) {
  'use strict';

  var D2R = Math.PI / 180;
  function clamp(v, a, b) { return v < a ? a : v > b ? b : v; }
  function lerp(a, b, t) { return a + (b - a) * t; }
  function smooth(t) { t = clamp(t, 0, 1); return t * t * (3 - 2 * t); }
  function hash(n) { var s = Math.sin(n * 127.1 + 311.7) * 43758.5453; return s - Math.floor(s); }

  // ---------- couleurs --------------------------------------------------------------------------------------------
  function hex2rgb(h) { h = h.replace('#', ''); if (h.length === 3) h = h.split('').map(function (c) { return c + c; }).join(''); var n = parseInt(h, 16); return [(n >> 16) & 255, (n >> 8) & 255, n & 255]; }
  function rgb2hex(r) { return '#' + r.map(function (v) { v = Math.round(clamp(v, 0, 255)); return (v < 16 ? '0' : '') + v.toString(16); }).join(''); }
  function mix(a, b, t) { var A = hex2rgb(a), B = hex2rgb(b); return rgb2hex([lerp(A[0], B[0], t), lerp(A[1], B[1], t), lerp(A[2], B[2], t)]); }
  function rgba(h, a) { var c = hex2rgb(h); return 'rgba(' + c[0] + ',' + c[1] + ',' + c[2] + ',' + a + ')'; }

  // ---------- géométrie -------------------------------------------------------------------------------------------
  function catmull(pts, closed, seg) {
    var n = pts.length, out = [], spans = closed ? n : n - 1;
    function get(i) { return closed ? pts[(i + n) % n] : pts[clamp(i, 0, n - 1)]; }
    for (var i = 0; i < spans; i++) {
      var p0 = get(i - 1), p1 = get(i), p2 = get(i + 1), p3 = get(i + 2);
      for (var s = 0; s < seg; s++) {
        var t = s / seg, t2 = t * t, t3 = t2 * t;
        out.push([
          0.5 * (2 * p1[0] + (-p0[0] + p2[0]) * t + (2 * p0[0] - 5 * p1[0] + 4 * p2[0] - p3[0]) * t2 + (-p0[0] + 3 * p1[0] - 3 * p2[0] + p3[0]) * t3),
          0.5 * (2 * p1[1] + (-p0[1] + p2[1]) * t + (2 * p0[1] - 5 * p1[1] + 4 * p2[1] - p3[1]) * t2 + (-p0[1] + 3 * p1[1] - 3 * p2[1] + p3[1]) * t3)
        ]);
      }
    }
    if (!closed) out.push([pts[n - 1][0], pts[n - 1][1]]);
    return out;
  }
  /** Membre = ligne médiane lissée + largeur variable -> contour fermé. */
  function limb(pts, widths, seg) {
    var c = catmull(pts, false, seg || 5), n = c.length, spans = pts.length - 1, L = [], R = [], i, thFirst = 0, thLast = 0;
    for (i = 0; i < n; i++) {
      var f = i / (n - 1) * spans, k = Math.min(spans - 1, Math.floor(f)), t = f - k;
      var w = lerp(widths[k], widths[k + 1], smooth(t));
      var a = c[Math.max(i - 1, 0)], b = c[Math.min(i + 1, n - 1)];
      var tx = b[0] - a[0], ty = b[1] - a[1], m = Math.hypot(tx, ty) || 1; tx /= m; ty /= m;
      var nx = -ty, ny = tx;
      L.push([c[i][0] + nx * w / 2, c[i][1] + ny * w / 2]);
      R.push([c[i][0] - nx * w / 2, c[i][1] - ny * w / 2]);
      if (i === 0) thFirst = Math.atan2(ny, nx);
      if (i === n - 1) thLast = Math.atan2(ny, nx);
    }
    var poly = L.slice(), wl = lerp(widths[spans - 1], widths[spans], 1) / 2, wf = widths[0] / 2, j, th;
    for (j = 1; j <= 4; j++) { th = thLast - Math.PI * (j / 5); poly.push([c[n - 1][0] + Math.cos(th) * wl, c[n - 1][1] + Math.sin(th) * wl]); }
    for (i = n - 1; i >= 0; i--) poly.push(R[i]);
    for (j = 1; j <= 4; j++) { th = thFirst + Math.PI - Math.PI * (j / 5); poly.push([c[0][0] + Math.cos(th) * wf, c[0][1] + Math.sin(th) * wf]); }
    return { poly: poly, L: L, R: R, c: c };
  }
  function area(poly) { var a = 0; for (var i = 0, n = poly.length; i < n; i++) { var p = poly[i], q = poly[(i + 1) % n]; a += p[0] * q[1] - q[0] * p[1]; } return a / 2; }
  function polyPath(ctx, poly) { ctx.beginPath(); ctx.moveTo(poly[0][0], poly[0][1]); for (var i = 1; i < poly.length; i++) ctx.lineTo(poly[i][0], poly[i][1]); ctx.closePath(); }
  function bounds(poly) { var x0 = 1e9, y0 = 1e9, x1 = -1e9, y1 = -1e9; for (var i = 0; i < poly.length; i++) { var p = poly[i]; if (p[0] < x0) x0 = p[0]; if (p[0] > x1) x1 = p[0]; if (p[1] < y0) y0 = p[1]; if (p[1] > y1) y1 = p[1]; } return { x0: x0, y0: y0, x1: x1, y1: y1 }; }

  /** Mèches de poils le long d'un contour (positions stables : une décision par sommet). */
  function flicks(ctx, poly, o) {
    var n = poly.length, ccw = area(poly) > 0, i, k = 0, i0 = o.from || 0, i1 = o.to || n;
    ctx.beginPath();
    for (i = i0; i < i1; i++) {
      var h = hash(o.seed + i * 1.37);
      if (h > o.density) continue;
      if (o.mask && !o.mask(i, poly[i])) continue;
      var a = poly[i], b = poly[(i + 1) % n], pr = poly[(i + n - 1) % n];
      var dx = b[0] - pr[0], dy = b[1] - pr[1], m = Math.hypot(dx, dy) || 1;
      var nx = ccw ? dy / m : -dy / m, ny = ccw ? -dx / m : dx / m;
      var L = o.len * 0.5 * (0.55 + 0.9 * hash(o.seed + i * 5.19)), bx = (o.bx || 0), by = (o.by || 0);
      var sx = a[0] - nx * (o.inset == null ? 1.2 : o.inset), sy = a[1] - ny * (o.inset == null ? 1.2 : o.inset);
      var jit = (hash(o.seed + i * 9.7) - 0.5) * 0.9;
      var ex = a[0] + (nx + bx + jit * -ny) * L, ey = a[1] + (ny + by + jit * nx) * L;
      // touffe : petit triangle courbe (base large, pointe fine) -> lecture « pelage » plutôt que « poils de fil de fer »
      var wb = (o.lw || 1) * 1.7 * (0.7 + 0.6 * hash(o.seed + i * 3.3)), tx = -ny * wb * 0.5, ty = nx * wb * 0.5;
      var sx0 = a[0] - nx * (o.inset == null ? 1.2 : o.inset), sy0 = a[1] - ny * (o.inset == null ? 1.2 : o.inset);
      var cx = a[0] + nx * L * 0.5 + bx * L * 0.15, cy = a[1] + ny * L * 0.5 + by * L * 0.15;
      ctx.moveTo(sx0 - tx, sy0 - ty); ctx.quadraticCurveTo(cx - tx * 0.6, cy - ty * 0.6, ex, ey); ctx.quadraticCurveTo(cx + tx * 0.6, cy + ty * 0.6, sx0 + tx, sy0 + ty); ctx.closePath();
      k++;
    }
    ctx.fillStyle = o.col; ctx.globalAlpha = o.alpha == null ? 0.5 : o.alpha; ctx.fill(); ctx.globalAlpha = 1;
  }

  /** Poils intérieurs : n brins le long d'un générateur paramétrique (positions stables d'une image à l'autre). */
  function strandBatch(ctx, n, seed, gen, col, alpha, lw) {
    ctx.beginPath();
    for (var i = 0; i < n; i++) {
      var g = gen(hash(seed + i * 2.31), hash(seed + i * 4.77), hash(seed + i * 7.13));
      if (!g) continue;
      ctx.moveTo(g[0], g[1]); ctx.quadraticCurveTo(g[2], g[3], g[4], g[5]);
    }
    ctx.strokeStyle = col; ctx.globalAlpha = alpha; ctx.lineWidth = lw; ctx.lineCap = 'round'; ctx.stroke(); ctx.globalAlpha = 1;
  }
  /** Brins le long d'un membre/queue (lb = résultat de limb) : u le long, v en travers, r aléa. */
  function limbStrands(ctx, lb, n, seed, col, alpha, lw, len, flip) {
    var c = lb.c, m = c.length;
    strandBatch(ctx, n, seed, function (u, v, r) {
      var j = Math.min(m - 2, Math.floor(u * (m - 1))), a = lb.R[j], b = lb.L[j];
      var px = a[0] + (b[0] - a[0]) * v, py = a[1] + (b[1] - a[1]) * v;
      var tx = c[j + 1][0] - c[j][0], ty = c[j + 1][1] - c[j][1], tl = Math.hypot(tx, ty) || 1; tx /= tl; ty /= tl;
      if (flip) { tx = -tx; ty = -ty; }
      var l = len * (0.6 + r * 0.8), nx = -ty * (r - 0.5) * 1.4, ny = tx * (r - 0.5) * 1.4;
      return [px, py, px + tx * l * 0.5 + nx * 2, py + ty * l * 0.5 + ny * 2, px + tx * l + nx * 3, py + ty * l + ny * 3];
    }, col, alpha, lw);
  }

  function ik2(R, T, a, b, sign) {
    var dx = T[0] - R[0], dy = T[1] - R[1], d = Math.hypot(dx, dy);
    var dc = clamp(d, Math.abs(a - b) + 0.01, a + b - 0.01), th = Math.atan2(dy, dx);
    var A = Math.acos(clamp((a * a + dc * dc - b * b) / (2 * a * dc), -1, 1)) * sign;
    return { mid: [R[0] + a * Math.cos(th + A), R[1] + a * Math.sin(th + A)], end: [R[0] + dc * Math.cos(th), R[1] + dc * Math.sin(th)] };
  }

  // ---------- poses -----------------------------------------------------------------------------------------------
  var POSE_KEYS = ['shX', 'hipX', 'shH', 'hipH', 'arch', 'neckA', 'neckL', 'headA', 'jaw', 'tongue', 'earUp', 'tailA', 'tailCurl', 'eye', 'lift',
    'nfdx', 'nfh', 'nfm', 'ffdx', 'ffh', 'ffm', 'nhdx', 'nhh', 'nhm', 'fhdx', 'fhh', 'fhm'];
  var POSE_NAMES = ['stand', 'alert', 'sit', 'down', 'sleep', 'bow', 'drink', 'happy', 'sniff', 'carry', 'stretch', 'chew', 'roll'];

  /** Interpolation chiot -> adulte des proportions de la race. */
  function morph(b, g) {
    var s = JSON.parse(JSON.stringify(b)), L = function (a, c) { return lerp(a, c, g); };
    var lsB = b.legScale || 1;
    if (g >= 1) { s.legScale = lsB; s.eyeK = 1; return s; }
    s.scale = b.scale * L(0.62, 1); s.torso = b.torso * L(0.76, 1); s.chest = b.chest * L(1.02, 1); s.tuck = b.tuck * L(0.3, 1);
    s.legScale = lsB * (L(0.62, 1) + 0.09 * Math.sin(Math.PI * g)); s.eyeK   /* phase « ado » : pattes un peu trop longues vers 5-6 mois */ = L(1.4, 1); s.neck = b.neck * L(0.78, 1); s.neckW = b.neckW * L(1.05, 1);
    s.head.skull = b.head.skull * L(1.16, 1); s.head.skullL = b.head.skullL * L(1.0, 1); s.head.muzzle = b.head.muzzle * L(0.68, 1);
    s.head.muzzleH = b.head.muzzleH * L(1.02, 1); s.head.stop = Math.min(1, b.head.stop * L(1.5, 1)); s.head.jowl = b.head.jowl * L(0.7, 1);
    s.ear.len = b.ear.len * L(0.86, 1); s.ear.w = b.ear.w * L(1.1, 1);
    s.tail.len = b.tail.len * L(0.5, 1); s.tail.w = b.tail.w * L(0.85, 1);
    s.legs.fw = b.legs.fw * L(1.12, 1); s.legs.hw = b.legs.hw * L(0.95, 1); s.legs.paw = b.legs.paw * L(1.3, 1);
    s.feather = b.feather * L(0.55, 1); s.ruff = b.ruff * L(0.5, 1); s.slope = b.slope * L(0.2, 1);
    return s;
  }
  function tintPuppy(c, g, breedId) {
    if (g >= 1 || breedId !== 'golden') return c;
    var o = {}, k, p = (1 - g) * 0.2;
    for (k in c) o[k] = c[k];
    ['body', 'belly', 'leg', 'head', 'muzzle', 'ear', 'tail'].forEach(function (r) { o[r] = c[r].map(function (h) { return mix(h, '#F7E7C2', p); }); });
    o.feather = mix(c.feather, '#FBF0D6', p);
    return o;
  }

  function poseTable(sh) {
    var T = sh.torso / 2, sl = sh.slope, tailBase = 195 - sh.tail.carry * 100;
    var stand = {
      shX: T, hipX: -T, shH: 80, hipH: 80 - sl * 38, arch: 0, neckA: 50, neckL: 1, headA: -3, jaw: 0, tongue: 0, earUp: 0.55,
      tailA: tailBase, tailCurl: 0.3, eye: 1, lift: 0,
      nfdx: 2, nfh: 0, nfm: 2, ffdx: 12, ffh: 0, ffm: 2, nhdx: -4, nhh: 0, nhm: 9, fhdx: 6, fhh: 0, fhm: 9
    };
    function v(o) { var r = {}, k; for (k in stand) r[k] = stand[k]; for (k in o) r[k] = o[k]; return r; }
    var down = {
      shH: 36, hipH: 27, hipX: -T - 2, arch: 1, neckA: 58, headA: 2, earUp: 0.5, tailA: 200, tailCurl: 0.1,
      nfdx: 60, nfh: 0, nfm: 88, ffdx: 68, ffh: 0, ffm: 88, nhdx: 16, nhh: 0, nhm: 88, fhdx: 24, fhh: 0, fhm: 88
    };
    var sit = {
      shH: 72, hipH: 30, hipX: -T + 16, arch: -1, neckA: 66, headA: 4, earUp: 0.75, tailA: 203, tailCurl: 0.1,
      nfdx: 3, nfh: 0, nfm: 0, ffdx: 11, ffh: 0, ffm: 0, nhdx: 21, nhh: 0, nhm: 86, fhdx: 31, fhh: 0, fhm: 86
    };
    var P = {
      stand: v({}),
      alert: v({ neckA: 62, headA: 3, earUp: 1, tailA: tailBase - 22, tailCurl: 0.5 }),
      sit: v(sit),
      down: v(down),
      sleep: v({ shH: 32, hipH: 25, hipX: -T - 2, arch: 2, neckA: -2, neckL: 0.92, headA: -30, earUp: 0.05, eye: 0, tailA: 204, tailCurl: 0.1,
        nfdx: 62, nfh: 0, nfm: 88, ffdx: 70, ffh: 0, ffm: 88, nhdx: 16, nhh: 0, nhm: 88, fhdx: 24, fhh: 0, fhm: 88 }),
      bow: v({ shH: 38, hipH: 90, shX: T + 6, arch: 3, neckA: 8, neckL: 0.95, headA: -14, jaw: 0.5, tongue: 1, earUp: 0.9, tailA: 128, tailCurl: 0.6,
        nfdx: 58, nfh: 0, nfm: 78, ffdx: 66, ffh: 0, ffm: 78, nhdx: -6, nhh: 0, nhm: 6, fhdx: 4, fhh: 0, fhm: 6 }),
      drink: v({ shH: 70, neckA: -44, neckL: 1.0, headA: -58, earUp: 0.3, tailA: tailBase + 4 }),
      happy: v({ shH: 76, hipH: 25, hipX: -T - 5, neckA: 66, headA: 16, jaw: 0.42, tongue: 0.5, earUp: 0.4, eye: 0, tailA: 203, tailCurl: 0.1,
        nfdx: 3, nfh: 0, nfm: 0, ffdx: 11, ffh: 0, ffm: 0, nhdx: 21, nhh: 0, nhm: 86, fhdx: 31, fhh: 0, fhm: 86 }),
      sniff: v({ shH: 76, neckA: 6, headA: -42, earUp: 0.35 }),
      carry: v({ neckA: 56, headA: 8, earUp: 0.7 }),
      stretch: v({ shH: 38, hipH: 88, shX: T + 6, arch: 4, neckA: 6, headA: -4, jaw: 1, tongue: 0.7, earUp: 0.15, eye: 0, tailA: 140,
        nfdx: 60, nfh: 0, nfm: 78, ffdx: 68, ffh: 0, ffm: 78, nhdx: -6, nhh: 0, nhm: 6, fhdx: 4, fhh: 0, fhm: 6 }),
      roll: v({ shH: 38, hipH: 28, hipX: -T - 2, arch: 2, neckA: 40, neckL: 0.95, headA: 12, jaw: 0.55, tongue: 0.9, earUp: 0.2, eye: 1, tailA: 190, tailCurl: 0.1,
        nfdx: 18, nfh: -40, nfm: 10, ffdx: 30, ffh: -44, ffm: -5, nhdx: 8, nhh: -36, nhm: 20, fhdx: 22, fhh: -40, fhm: 5 }),
      chew: v(Object.assign({}, down, { neckA: 6, neckL: 0.95, headA: -52, earUp: 0.35, jaw: 0.1 }))
    };
    var hk = sh.toon ? (82 * (sh.legScale || 1) * 0.93 + 2) / 80 : (24 + 56 * (sh.legScale || 1)) / 80;       // dessin animé : le corps se pose à la hauteur que les pattes courtes peuvent atteindre
    Object.keys(P).forEach(function (n) { P[n].shH *= hk; P[n].hipH *= hk; });
    return P;
  }

  // Paramètres d'allure : walk -> trot -> run
  var GAITS = {
    walk: { SL: 34, duty: 0.62, lift: 10, bob: 1.1, off: { nh: 0, nf: 0.25, fh: 0.5, ff: 0.75 } },
    trot: { SL: 54, duty: 0.5, lift: 15, bob: 2.4, off: { nf: 0, fh: 0, ff: 0.5, nh: 0.5 } },
    run: { SL: 80, duty: 0.4, lift: 22, bob: 4.0, off: { nf: 0, fh: 0.08, ff: 0.5, nh: 0.58 } }
  };
  function gaitFor(v, lk) {
    var a, b, q;
    if (v <= 120) { a = GAITS.walk; b = GAITS.trot; q = smooth((v - 70) / 50); } else { a = GAITS.trot; b = GAITS.run; q = smooth((v - 200) / 110); }
    var o = {}; ['nf', 'ff', 'nh', 'fh'].forEach(function (k) { o[k] = lerp(a.off[k], b.off[k], q); });
    var sk = 0.55 + 0.45 * (lk == null ? 1 : lk);
    return { SL: lerp(a.SL, b.SL, q) * sk, duty: lerp(a.duty, b.duty, q), lift: lerp(a.lift, b.lift, q), bob: lerp(a.bob, b.bob, q), off: o };
  }
  var SPEED_WALK = 62, SPEED_TROT = 190, SPEED_RUN = 340; // unités canoniques / s (utilisées par le cerveau)

  // ---------- squelette -------------------------------------------------------------------------------------------
  var LEN = { f1: 32, f2: 38, fp: 12, h1: 40, h2: 38, h3: 26 };

  function footTarget(leg, g, S, Hp, phase, wG, P, sh) {
    // position de repos
    var isFront = leg.charAt(1) === 'f';
    var root = isFront ? S : Hp;
    var rx = root[0] + P[leg + 'dx'], rh = P[leg + 'h'], rm = P[leg + 'm'];
    if (wG < 0.001) return [rx, rh, rm];
    var u = (phase + g.off[leg]) % 1; if (u < 0) u += 1;
    var gx, gh, gm;
    var cx = root[0] + (isFront ? 4 : -2) + (leg.charAt(0) === 'f' ? 8 : 0) * 0; // centre de foulée
    if (u < g.duty) { var t = u / g.duty; gx = cx + g.SL * (0.5 - t); gh = 0; gm = lerp(isFront ? -6 : 12, isFront ? 8 : 4, t) * 0.5; }
    else {
      var s = (u - g.duty) / (1 - g.duty), e = smooth(s);
      gx = cx + g.SL * (-0.5 + e);
      gh = g.lift * Math.pow(Math.sin(Math.PI * s), 0.75);
      gm = isFront ? -50 * Math.sin(Math.PI * s) : -42 * Math.sin(Math.PI * Math.min(1, s * 1.1));
    }
    return [lerp(rx, gx, wG), lerp(rh, gh, wG), lerp(rm, gm, wG)];
  }

  function buildSkeleton(P, sh, dyn) {
    var G = {}, bobS = dyn.bobS || 0, bobH = dyn.bobH || 0;
    var S = [P.shX, P.shH + bobS], Hp = [P.hipX, P.hipH + bobH];
    G.S = S; G.Hp = Hp;
    var hd = sh.head;

    // cou
    var a = P.neckA * D2R, nl = sh.neck * P.neckL;
    var N0 = [S[0] + 10, S[1] + 6], N1 = [N0[0] + nl * Math.cos(a), N0[1] + nl * Math.sin(a)];
    var perp = [-Math.sin(a), Math.cos(a)], dir = [Math.cos(a), Math.sin(a)];
    var wb = sh.neckW * 1.1, wh = sh.neckW * 0.62, wm = (wb + wh) / 2;
    G.neck = { N0: N0, N1: N1, perp: perp, dir: dir, wb: wb, wh: wh };
    function npt(t, side) { var c = [lerp(N0[0], N1[0], t), lerp(N0[1], N1[1], t)], w = lerp(wb, wh, t) / 2 * (side < 0 ? 1 + sh.ruff * 0.3 * (1 - t * 0.4) : 1); return [c[0] + perp[0] * w * side, c[1] + perp[1] * w * side]; }
    G.npt = npt;

    // tronc + cou : contour unique
    var M = [(S[0] + Hp[0]) / 2, (S[1] + Hp[1]) / 2];
    var arch = P.arch;
    var chestBot = Math.max(S[1] + 17 - sh.chest, 3);
    var flankH = Math.max(chestBot + sh.tuck, 3);
    var W = [S[0] - 2, S[1] + 17];
    var top = [
      [Hp[0] - 21, Hp[1] + 10], [Hp[0] + 6, Hp[1] + 17 + arch * 0.3],
      [lerp(Hp[0], S[0], 0.28), lerp(Hp[1], S[1], 0.28) + 15 + arch * 0.6], [lerp(Hp[0], S[0], 0.62), lerp(Hp[1], S[1], 0.62) + 15.5 + arch * 0.4],
      W, npt(0.45, 1), npt(0.82, 1), npt(1.0, 1)
    ];
    var bot = [
      npt(1.0, -1), npt(0.7, -1), npt(0.3, -1), [S[0] + 25, Math.max(S[1] - 6, 3)],
      [S[0] + 12, chestBot + 1], [S[0] - 12, chestBot], [lerp(S[0], Hp[0], 0.45), lerp(chestBot, flankH, 0.5)],
      [Hp[0] + 22, flankH + 1], [Hp[0] - 4, Math.max(Hp[1] - 24, 3)], [Hp[0] - 22, Math.max(Hp[1] - 25, 3)], [Hp[0] - 32, Math.max(Hp[1] - 4, 3)]
    ];
    G.bodyPts = top.concat(bot);
    G.body = catmull(G.bodyPts, true, 5);
    G.M = M; G.W = W; G.chestBot = chestBot; G.flankH = flankH;

    // tête
    var J = [N1[0] + perp[0] * 1.5, N1[1] + perp[1] * 1.5];
    G.head = { x: J[0], y: J[1], ang: P.headA * D2R };
    var ca = Math.cos(G.head.ang), sa = Math.sin(G.head.ang);
    G.h2w = function (lx, ly) { return [J[0] + lx * ca - ly * sa, J[1] + lx * sa + ly * ca]; };
    G.mouth = G.h2w(hd.skullL + hd.muzzle * 0.78, -hd.muzzleH * 0.55);
    G.nose = G.h2w(hd.skullL + hd.muzzle + 3, hd.muzzleH * 0.3);

    // pattes
    var phase = dyn.phase || 0, wG = dyn.wG || 0, g = dyn.gait, legs = {};
    var names = ['fh', 'ff', 'nh', 'nf'];
    names.forEach(function (leg) {
      var ft = dyn.feet && dyn.feet[leg] ? dyn.feet[leg] : footTarget(leg, g, S, Hp, phase, wG, P, sh);
      var front = leg.charAt(1) === 'f', m = ft[2] * D2R, L = LEN, k = sh.legScale || 1, r;
      var paw = [ft[0], ft[1]], pts, widths, fw = sh.legs.fw, hw = sh.legs.hw;
      if (front) {
        var lp = L.fp * k, wr = [paw[0] - lp * Math.sin(m), paw[1] + lp * Math.cos(m)];
        r = ik2([S[0] - 2, S[1] - 2], wr, L.f1 * k, L.f2 * k, -1);
        var wrist = r.end; paw = [wrist[0] + lp * Math.sin(m), wrist[1] - lp * Math.cos(m)];
        pts = [[S[0] - 2, S[1] - 2], r.mid, wrist, paw];
        widths = [fw * 2.0, fw * 1.3, fw * 0.86, fw * 0.92];
      } else {
        var l3 = L.h3 * k, hk = [paw[0] - l3 * Math.sin(m), paw[1] + l3 * Math.cos(m)];
        r = ik2([Hp[0], Hp[1] - 1], hk, L.h1 * k, L.h2 * k, 1);
        var hock = r.end; paw = [hock[0] + l3 * Math.sin(m), hock[1] - l3 * Math.cos(m)];
        pts = [[Hp[0], Hp[1] - 1], r.mid, hock, paw];
        widths = [hw * 1.95, hw * 1.0, hw * 0.55, hw * 0.55];
      }
      legs[leg] = { pts: pts, widths: widths, paw: paw, front: front, m: ft[2], ground: ft[1] };
    });
    G.legs = legs;

    // queue
    var TB = [Hp[0] - 25, Hp[1] + 9], tl = sh.tail.len, N = 8, ta = P.tailA, pts2 = [TB.slice()], cur = TB.slice(), seg = tl / N;
    var curl = P.tailCurl * (sh.tail.type === 'sickle' ? 5 : sh.tail.type === 'plume' ? 3 : 1);
    for (var i = 0; i < N; i++) {
      var ang = (ta - curl * i + (dyn.tailWag || 0) * Math.sin((dyn.tailPhase || 0) - i * 0.5) * (0.2 + 0.8 * i / (N - 1))) * D2R;
      cur = [cur[0] + seg * Math.cos(ang), Math.max(cur[1] + seg * Math.sin(ang), 1.5)]; pts2.push(cur);
    }
    G.tail = pts2;
    return G;
  }

  // ---------- fabrique de chien -----------------------------------------------------------------------------------
  function createDog(config) {
    var cfg = catalog.sanitize(config), breed = catalog.getBreed(cfg.breed), baseCol = catalog.getColor(cfg.breed, cfg.color), baseSh = breed.shape;
    var g0 = catalog.growthAt(cfg, Date.now()), sh = morph(baseSh, g0), col = tintPuppy(baseCol, g0, cfg.breed);
    var table = poseTable(sh), seed = cfg.breed.length * 13 + cfg.color.length * 7 + 3;
    var cur = {}, vel = {}, tgt = {};
    POSE_KEYS.forEach(function (k) { cur[k] = table.stand[k]; vel[k] = 0; tgt[k] = table.stand[k]; });
    var dog = {
      cfg: cfg, breed: breed, col: col, sh: sh, growth: g0, S: 1, facing: 1, flip: 1, flipT: 0, G: null, poseName: 'stand',
      phase: 0, wG: 0, gait: gaitFor(60, 1), tailPhase: 0, tailWag: 0, wagAmp: 8, wagFreq: 1.2,
      earA: [0, 0], earV: [0, 0], lastHead: null, headVel: [0, 0], headAcc: [0, 0], blinkT: 2 + hash(seed) * 3, blink: 0,
      flipY: 1, t: 0, breath: 0, feet: null, look: [0, 0], lookS: [0, 0], barkT: 0, chewT: 0, twitch: 0, twitchT: 3, idleSway: 0
    };

    function springKey(k, dt) {
      var kk, c;
      if (k === 'eye') { kk = 500; c = 45; }
      else if (k === 'jaw' || k === 'tongue') { kk = 260; c = 30; }
      else if (/^(nf|ff|nh|fh)/.test(k)) { kk = 150; c = 24; }
      else if (k === 'headA' || k === 'neckA' || k === 'neckL') { kk = 85; c = 15; }
      else if (k === 'tailA' || k === 'tailCurl' || k === 'earUp') { kk = 70; c = 14; }
      else { kk = 100; c = 17; }
      vel[k] += ((tgt[k] - cur[k]) * kk - vel[k] * c) * dt;
      cur[k] += vel[k] * dt;
    }

    /** g = 0 (chiot) ... 1 (adulte). Recalcule proportions et couleurs ; les ressorts de pose lissent la transition. */
    dog.setGrowth = function (g) {
      g = clamp(g, 0, 1); if (Math.abs(g - dog.growth) < 1e-4) return;
      dog.growth = g; sh = morph(baseSh, g); col = tintPuppy(baseCol, g, cfg.breed); table = poseTable(sh); dog.sh = sh; dog.col = col;
    };
    dog.update = function (dt, it) {
      dt = Math.min(dt, 1 / 20); it = it || {};
      dog.t += dt;
      var pn = it.pose && table[it.pose] ? it.pose : 'stand', base = table[pn];
      dog.poseName = pn;
      var k, i;
      for (k in base) tgt[k] = base[k];
      // direction + virage (léger écrasement)
      var want = it.facing === -1 ? -1 : 1;
      if (want !== dog.facing && dog.flipT <= 0) { dog.flipT = 0.001; dog.nextFacing = want; }
      if (dog.flipT > 0) { dog.flipT += dt; if (dog.flipT >= 0.09 && dog.nextFacing) { dog.facing = dog.nextFacing; dog.nextFacing = 0; } if (dog.flipT >= 0.18) dog.flipT = 0; }
      // allure
      var v = Math.max(0, it.speed || 0);
      var moving = v > 8;
      dog.wG = approach(dog.wG, moving ? 1 : 0, dt * (moving ? 7 : 9));
      if (moving) { dog.gait = gaitFor(v, sh.legScale); dog.phase = (dog.phase + dt * dog.gait.duty * v / dog.gait.SL) % 1; }
      var bobAmp = dog.gait.bob * dog.wG, ph = dog.phase * Math.PI * 4;
      var dyn = { phase: dog.phase, wG: dog.wG, gait: dog.gait, bobS: bobAmp * Math.sin(ph + 0.5), bobH: bobAmp * Math.sin(ph - 0.35) };
      // en course : corps allongé, tête et queue
      if (moving && dog.wG > 0.2) {
        var run = smooth((v - 160) / 180);
        tgt.shH = base.shH - 4 * run; tgt.neckA = base.neckA - 14 * run; tgt.headA = base.headA - 6 * run + 3 * Math.sin(ph) * dog.wG;
        tgt.tailA = base.tailA - 18 * run; tgt.jaw = Math.max(tgt.jaw, 0.22 * run); tgt.tongue = Math.max(tgt.tongue, 0.8 * run); tgt.earUp = Math.min(tgt.earUp, 0.35);
        tgt.arch = base.arch + 3 * run * Math.sin(ph - 1.2);
        if (pn === 'sniff') tgt.headA = base.headA + 4 * Math.sin(ph * 2);
      }
      // roulé sur le dos : les pattes gigotent, le corps se retourne (flipY 1 -> -1)
      var rolled = pn === 'roll';
      dog.flipY = approach(dog.flipY, rolled ? -1 : 1, dt * 5.5);
      if (rolled || dog.flipY < 0.98) {
        var wg = rolled ? 1 : 0.0, w1 = Math.sin(dog.t * 6.2), w2 = Math.sin(dog.t * 5.1 + 1.3), w3 = Math.sin(dog.t * 7.0 + 2.2);
        tgt.nfh += wg * 9 * w1; tgt.nfdx += wg * 9 * w2; tgt.ffh += wg * 9 * w2; tgt.ffdx += wg * 8 * w3; tgt.nhh += wg * 7 * w3; tgt.nhdx += wg * 8 * w1; tgt.fhh += wg * 7 * w1; tgt.fhdx += wg * 8 * w2;
        tgt.arch += wg * 2.5 * Math.sin(dog.t * 3.1); tgt.headA += wg * 7 * Math.sin(dog.t * 2.3);
      }
      // regard
      var lk = it.look || null, ex = 0, ey = 0;
      if (lk) {
        var lx = lk[0] * dog.facing, ly = lk[1];
        ex = clamp(lx / 220, -1, 1); ey = clamp(ly / 160, -1, 1);
        tgt.headA += clamp(ey * 14, -12, 16) + (pn === 'sit' || pn === 'happy' || pn === 'stand' || pn === 'alert' ? clamp(ex * 3, -4, 6) : 0);
        tgt.neckA += clamp(ey * 8, -8, 10);
      }
      dog.look[0] = approach(dog.look[0], ex, dt * 8); dog.look[1] = approach(dog.look[1], ey, dt * 8);
      // respiration
      var breathRate = pn === 'sleep' ? 0.38 : (it.excite || 0) > 0.4 || pn === 'happy' ? 1.3 : 0.7;
      dog.breath += dt * breathRate * Math.PI * 2; var br = Math.sin(dog.breath) * (pn === 'sleep' ? 1.1 : 0.55);
      tgt.shH += br * 0.5; tgt.hipH += br * 0.25; tgt.neckA += br * 0.4;
      // balancement doux à l'arrêt
      dog.idleSway += dt; if (!moving) { tgt.headA += Math.sin(dog.idleSway * 0.7) * 1.8; }
      // aboiement / mâchonnement
      if (it.bark) dog.barkT = 0.45;
      if (dog.barkT > 0) { dog.barkT -= dt; var bp = Math.sin((0.45 - dog.barkT) * 38); tgt.jaw = Math.max(tgt.jaw, bp > 0 ? 0.85 : 0.1); tgt.headA += bp > 0 ? 7 : 0; tgt.shH += bp > 0 ? 1.2 : 0; }
      if (pn === 'chew') { dog.chewT += dt; tgt.jaw = 0.1 + 0.18 * (0.5 + 0.5 * Math.sin(dog.chewT * 11)); tgt.headA += Math.sin(dog.chewT * 5.5) * 3; }
      if (it.drinking) { tgt.jaw = 0.12 + 0.18 * (0.5 + 0.5 * Math.sin(dog.t * 14)); }
      if (it.eating) { dog.chewT += dt; var ch = 0.5 + 0.5 * Math.sin(dog.chewT * 17); tgt.jaw = 0.08 + 0.26 * ch; tgt.headA += 6 * Math.sin(dog.chewT * 8.5) - 2; tgt.neckA += 3 * Math.sin(dog.chewT * 8.5 + 0.6); tgt.tongue = 0.35 * (1 - ch); }
      if (it.carrying) { tgt.jaw = Math.max(tgt.jaw, 0.16); tgt.tongue = 0; }
      if (it.panting) { tgt.jaw = Math.max(tgt.jaw, 0.34 + 0.08 * Math.sin(dog.t * 10)); tgt.tongue = Math.max(tgt.tongue, 0.9); }
      if (typeof it.jaw === 'number') tgt.jaw = Math.max(tgt.jaw, it.jaw);
      if (it.lift != null) tgt.lift = it.lift;
      if (breed.toon) { toonUpdate(dt, it, pn, v); if (dog.expr.o > 0.3) tgt.jaw = Math.max(tgt.jaw, 0.05 + 0.12 * dog.expr.o); }
      // yeux : clignement
      dog.blinkT -= dt; if (dog.blinkT <= 0) { dog.blink = 0.14; dog.blinkT = 2.2 + hash(dog.t * 3.1) * 4.5; }
      if (dog.blink > 0) dog.blink -= dt;
      if (it.eyeClosed || pn === 'sleep' || pn === 'happy' || pn === 'stretch') tgt.eye = 0; else tgt.eye = dog.blink > 0 ? 0 : 1;
      // queue
      var wag = clamp(it.wag == null ? 0.05 : it.wag, 0, 1);
      dog.wagAmp = approach(dog.wagAmp, 5 + wag * 40, dt * 6); dog.wagFreq = approach(dog.wagFreq, 0.9 + wag * 6.4, dt * 5);
      dog.tailPhase += dt * dog.wagFreq * Math.PI * 2; dyn.tailWag = dog.wagAmp * (wag > 0.02 ? 1 : 0.3); dyn.tailPhase = dog.tailPhase;
      if (wag > 0.5) tgt.tailA -= 18 * wag;
      // ressorts (sous-pas pour la stabilité)
      var steps = 2, sdt = dt / steps, s;
      for (s = 0; s < steps; s++) for (i = 0; i < POSE_KEYS.length; i++) springKey(POSE_KEYS[i], sdt);
      // pattes : limiteur de vitesse -> pas de téléportation lors des changements d'allure/pose
      var feetT = {}, names = ['fh', 'ff', 'nh', 'nf'];
      names.forEach(function (leg) {
        var P2 = {}; POSE_KEYS.forEach(function (kk) { P2[kk] = cur[kk]; });
        feetT[leg] = footTarget(leg, dog.gait, [P2.shX, P2.shH], [P2.hipX, P2.hipH], dog.phase, dog.wG, P2, sh);
      });
      if (!dog.feet) dog.feet = feetT;
      else names.forEach(function (leg) {
        var o = dog.feet[leg], t = feetT[leg], maxStep = 1300 * dt;
        for (var j = 0; j < 3; j++) { var d = t[j] - o[j], lim = j === 2 ? 900 * dt : maxStep; o[j] += clamp(d, -lim, lim); }
      });
      dyn.feet = dog.feet;
      var P = {}; POSE_KEYS.forEach(function (kk) { P[kk] = cur[kk]; });
      var G = buildSkeleton(P, sh, dyn);
      G.P = P; G.dyn = dyn;
      // vitesse/accélération de la tête -> ressorts d'oreilles
      var hp = [G.head.x, G.head.y];
      if (dog.lastHead) {
        var vx = (hp[0] - dog.lastHead[0]) / Math.max(dt, 1e-4), vy = (hp[1] - dog.lastHead[1]) / Math.max(dt, 1e-4);
        dog.headAcc = [(vx - dog.headVel[0]) / Math.max(dt, 1e-4), (vy - dog.headVel[1]) / Math.max(dt, 1e-4)];
        dog.headVel = [vx, vy];
      }
      dog.lastHead = hp;
      dog.twitchT -= dt; if (dog.twitchT <= 0) { dog.twitch = 1; dog.twitchT = 2.5 + hash(dog.t * 1.7) * 6; } dog.twitch = Math.max(0, dog.twitch - dt * 5);
      var floppy = sh.ear.type === 'floppy';
      for (i = 0; i < 2; i++) {
        var rest, kk2 = floppy ? 55 : 120, cc = floppy ? 7 : 14;
        if (floppy) rest = -6 + P.earUp * 26 + (moving ? dog.wG * (14 + 8 * clamp(v / 300, 0, 1)) : 0) - (pn === 'sleep' ? 0 : 0);
        else rest = (1 - P.earUp) * -34 + (i === 1 ? 5 : 0) + (dog.twitch * Math.sin(dog.t * 60) * (i === 0 ? 5 : 0)) + (pn === 'happy' ? -10 : 0);
        var acc = floppy ? -dog.headAcc[0] * 0.012 * Math.cos(G.head.ang) + dog.headAcc[1] * 0.004 : -dog.headAcc[0] * 0.004;
        dog.earV[i] += ((rest - dog.earA[i]) * kk2 - dog.earV[i] * cc + clamp(acc, -400, 400) * 18) * dt;
        dog.earA[i] = clamp(dog.earA[i] + dog.earV[i] * dt, -75, 75);
      }
      dog.G = G;
      dog.cur = cur;
      return dog;
    };

    // ---- peinture ---------------------------------------------------------------------------------------------
    function grad(ctx, reg, y0, y1, dark) {
      var g = ctx.createLinearGradient(0, y1, 0, y0), c = col[reg];
      var L = c[0], B = c[1], D = c[2];
      if (dark) { L = mix(L, '#000', dark); B = mix(B, '#000', dark); D = mix(D, '#000', dark); }
      g.addColorStop(0, L); g.addColorStop(0.45, B); g.addColorStop(1, D);
      return g;
    }
    // y1 = haut ; y0 = bas (repère y-haut)
    function bodyGradient(ctx, G, dark) {
      var bb = bounds(G.body), g = ctx.createLinearGradient(0, bb.y1, 0, bb.y0);
      var c = col.body, b = col.belly;
      g.addColorStop(0, dark ? mix(c[0], '#000', dark) : c[0]); g.addColorStop(0.38, dark ? mix(c[1], '#000', dark) : c[1]);
      g.addColorStop(0.72, dark ? mix(c[1], '#000', dark) : mix(c[1], b[1], 0.55)); g.addColorStop(0.9, dark ? mix(b[1], '#000', dark) : b[1]); g.addColorStop(1, dark ? mix(b[2], '#000', dark) : b[2]);
      return g;
    }

    function drawShadow(ctx, G) {
      var len = sh.torso + 90, cx = (G.S[0] + G.Hp[0]) / 2 + 8;
      var g = ctx.createRadialGradient(cx, 0, 2, cx, 0, len * 0.62);
      g.addColorStop(0, 'rgba(10,8,6,0.34)'); g.addColorStop(0.6, 'rgba(10,8,6,0.16)'); g.addColorStop(1, 'rgba(10,8,6,0)');
      ctx.save(); ctx.translate(0, 0); ctx.scale(1, 0.1); ctx.fillStyle = g; ctx.beginPath(); ctx.arc(cx, 0, len * 0.62, 0, Math.PI * 2); ctx.fill(); ctx.restore();
    }

    function drawLeg(ctx, G, name, far) {
      var L = G.legs[name], reg = 'leg', dk = far ? 0.3 : 0;
      var lb = limb(L.pts, L.widths, 5);
      ctx.save();
      var bb = bounds(lb.poly), g = ctx.createLinearGradient(0, bb.y1, 0, bb.y0);
      var c = col.leg; g.addColorStop(0, far ? mix(c[0], '#000', dk) : c[0]); g.addColorStop(0.5, far ? mix(c[1], '#000', dk) : c[1]); g.addColorStop(1, far ? mix(c[2], '#000', dk) : c[2]);
      // pattes noires/feu : bas des pattes plus clair
      polyPath(ctx, lb.poly); ctx.fillStyle = g; ctx.fill();
      ctx.clip();
      // ombre le long du bord arrière (volume)
      var sg = ctx.createLinearGradient(L.pts[0][0] - 14, 0, L.pts[0][0] + 14, 0);
      sg.addColorStop(0, 'rgba(0,0,0,0.16)'); sg.addColorStop(1, 'rgba(0,0,0,0)');
      if (!far && !L.front) { ctx.fillStyle = 'rgba(0,0,0,0.08)'; }
      // mouchetures des chiens à marquages
      if (col.mark && col.mark.kind === 'patches') ticking(ctx, lb.poly, col.mark.ticking, 22, 91 + name.length * 7, 0.5);
      ctx.restore();
      // cuisse : même dégradé que le corps (fusion douce avec la croupe)
      if (!L.front) {
        var th = limb([L.pts[0], [lerp(L.pts[0][0], L.pts[1][0], 0.55), lerp(L.pts[0][1], L.pts[1][1], 0.55)], L.pts[1]], [L.widths[0] * 1.02, L.widths[0] * 0.95, L.widths[1] * 1.25], 5);
        ctx.save(); polyPath(ctx, th.poly); ctx.fillStyle = far ? mix(col.body[1], '#000', 0.3) : bodyGradient(ctx, G); ctx.fill(); ctx.clip();
        limbStrands(ctx, th, 40, seed + 77, rgba(col.body[2], 1), 0.2, 1.1, 14, false);
        limbStrands(ctx, th, 28, seed + 78, rgba(col.body[0], 1), 0.3, 1.0, 12, false);
        ctx.restore();
      }
      ctx.save(); polyPath(ctx, lb.poly); ctx.clip();
      limbStrands(ctx, lb, L.front ? 34 : 26, seed + 31 + name.charCodeAt(0), col.leg[2], far ? 0.14 : 0.22, 1.0, 9, false);
      limbStrands(ctx, lb, L.front ? 26 : 20, seed + 32 + name.charCodeAt(1), col.leg[0], far ? 0.2 : 0.34, 0.9, 8, false);
      ctx.restore();
      var feather = sh.feather, back = L.front ? [-0.6, -0.5] : [-0.4, -0.5];
      flicks(ctx, lb.poly, { seed: seed + (far ? 500 : 520) + name.charCodeAt(0), density: 0.5, len: 3.0 + feather * (L.front ? 2.6 : 1.6), col: mix(col.leg[2], '#000', far ? 0.35 : 0.0), alpha: 0.35, lw: 0.9, bx: 0, by: -0.25 });
      flicks(ctx, lb.poly, { seed: seed + 600 + name.charCodeAt(1), density: 0.4, len: 2.6 + feather * 1.5, col: col.leg[0], alpha: far ? 0.12 : 0.4, lw: 0.8, bx: 0, by: -0.2 });
      // plumes à l'arrière de la patte avant (golden / berger)
      if (L.front && sh.feather > 0.3) {
        var rl = lb.R; // côté droit = arrière pour une patte qui descend
        flicks(ctx, lb.poly, { seed: seed + 700, density: 0.7, len: 5 + sh.feather * 6, col: col.feather, alpha: far ? 0.3 : 0.7, lw: 1.1, bx: -0.5, by: -0.6, from: 0, to: Math.floor(lb.poly.length * 0.5), mask: function (i, p) { return p[1] > L.pts[0][1] - 50 && p[1] < L.pts[0][1] - 10 && p[0] < L.pts[1][0] + 4; } });
      }
      if (!L.front && sh.feather > 0.3) {
        flicks(ctx, lb.poly, { seed: seed + 740, density: 0.8, len: 5 + sh.feather * 7, col: col.feather, alpha: far ? 0.3 : 0.75, lw: 1.1, bx: -0.3, by: -0.6, mask: function (i, p) { return p[1] > 20 && p[0] < L.pts[1][0] + 2; } });
      }
      // contour doux
      polyPath(ctx, lb.poly); ctx.strokeStyle = 'rgba(30,20,10,' + (far ? 0.28 : 0.2) + ')'; ctx.lineWidth = 0.9; ctx.stroke();
      // patte
      var pw = L.paw, ps = sh.legs.paw, flat = Math.abs(L.m) > 55 && L.m > 0 && (pw[1] < 4);
      ctx.save(); ctx.translate(pw[0] + 4.2 * ps, (dog.poseName === 'roll' ? pw[1] : Math.max(pw[1], 0)) + 3.2 * ps);
      ctx.rotate(clamp(L.m, -80, 80) * D2R * 0.3 * (L.ground > 3 ? 1 : 0));
      var pg = ctx.createLinearGradient(0, 5, 0, -4), pc = col.leg;
      pg.addColorStop(0, far ? mix(pc[0], '#000', dk) : pc[0]); pg.addColorStop(1, far ? mix(pc[2], '#000', dk) : pc[1]);
      ctx.beginPath(); ctx.ellipse(0, 0, 8.4 * ps, 4.6 * ps, 0, 0, Math.PI * 2); ctx.fillStyle = pg; ctx.fill();
      ctx.strokeStyle = 'rgba(30,20,10,' + (far ? 0.3 : 0.22) + ')'; ctx.lineWidth = 0.8; ctx.stroke();
      ctx.strokeStyle = 'rgba(40,28,16,0.3)'; ctx.lineWidth = 0.7; ctx.beginPath();
      ctx.moveTo(2, 3.4 * ps); ctx.lineTo(3, -1 * ps); ctx.moveTo(5.2 * ps, 2.6 * ps); ctx.lineTo(5.8 * ps, -0.4 * ps); ctx.stroke();
      ctx.fillStyle = 'rgba(30,22,16,0.85)'; ctx.beginPath(); ctx.arc(8.4 * ps, -0.2, 0.9, 0, 6.3); ctx.arc(7.4 * ps, 2.2 * ps, 0.8, 0, 6.3); ctx.fill();
      ctx.restore();
    }

    function ticking(ctx, poly, cols, n, sd, alpha) {
      var bb = bounds(poly), i;
      ctx.save();
      for (i = 0; i < n; i++) {
        var x = lerp(bb.x0, bb.x1, hash(sd + i * 3.3)), y = lerp(bb.y0, bb.y1, hash(sd + i * 7.1)), r = 0.7 + hash(sd + i * 11.9) * 1.2;
        ctx.fillStyle = rgba(cols[i % cols.length], alpha * (0.6 + 0.4 * hash(sd + i)));
        ctx.beginPath(); ctx.ellipse(x, y, r * 1.3, r * 0.8, hash(sd + i) * 3, 0, 6.3); ctx.fill();
      }
      ctx.restore();
    }

    function drawTail(ctx, G, far) {
      var T = sh.tail, w = T.w;
      var prof = T.type === 'plume' ? [w * 0.9, w * 1.55, w * 1.7, w * 1.45, w * 1.1, w * 0.8, w * 0.55, w * 0.3, w * 0.2] :
        T.type === 'sickle' ? [w * 1.0, w * 1.15, w * 1.25, w * 1.3, w * 1.2, w * 1.0, w * 0.75, w * 0.45, w * 0.2] :
          T.type === 'bob' ? [w * 1.0, w * 1.0, w * 0.95, w * 0.9, w * 0.85, w * 0.8, w * 0.7, w * 0.6, w * 0.5] :
            [w, w, w, w, w, w * 0.8, w * 0.6, w * 0.4, w * 0.2];
      var lb = limb(G.tail, prof, 4), a = G.tail[0], b = G.tail[G.tail.length - 1];
      var g = ctx.createLinearGradient(a[0], a[1], b[0], b[1]), c = col.tail;
      g.addColorStop(0, c[1]); g.addColorStop(0.55, c[1]); g.addColorStop(1, c[2]);
      polyPath(ctx, lb.poly); ctx.fillStyle = g; ctx.fill();
      ctx.save(); polyPath(ctx, lb.poly); ctx.clip();
      var g2 = ctx.createLinearGradient(0, bounds(lb.poly).y1, 0, bounds(lb.poly).y0); g2.addColorStop(0, rgba(c[0], 0.5)); g2.addColorStop(0.5, 'rgba(255,255,255,0)'); g2.addColorStop(1, 'rgba(0,0,0,0.25)');
      ctx.fillStyle = g2; ctx.fillRect(-300, -50, 600, 300);
      if (col.mark && col.mark.kind === 'patches') ticking(ctx, lb.poly, col.mark.ticking, 8, seed + 33, 0.6);
      ctx.restore();
      ctx.save(); polyPath(ctx, lb.poly); ctx.clip();
      limbStrands(ctx, lb, 70, seed + 41, rgba(c[2], 1), 0.22, 1.1, 16, false);
      limbStrands(ctx, lb, 60, seed + 42, col.feather, 0.45, 1.0, 15, false);
      ctx.restore();
      var feather = T.feather;
      flicks(ctx, lb.poly, { seed: seed + 800, density: 0.8, len: 3 + feather * 9, col: col.feather, alpha: 0.7, lw: 1.1, bx: -0.2, by: -0.7 });
      flicks(ctx, lb.poly, { seed: seed + 830, density: 0.55, len: 2.5 + feather * 5, col: c[2], alpha: 0.35, lw: 1.0, bx: 0, by: -0.4 });
      polyPath(ctx, lb.poly); ctx.strokeStyle = 'rgba(30,20,10,0.18)'; ctx.lineWidth = 0.9; ctx.stroke();
    }

    function drawBody(ctx, G) {
      var poly = G.body, bb = bounds(poly);
      ctx.save();
      polyPath(ctx, poly); ctx.fillStyle = bodyGradient(ctx, G); ctx.fill();
      ctx.clip();
      var S = G.S, Hp = G.Hp, M = G.M;
      // marquages
      paintMarks(ctx, G);
      // lumière dorsale + ombre ventrale
      var lg = ctx.createLinearGradient(0, bb.y1, 0, bb.y1 - 38); lg.addColorStop(0, 'rgba(255,255,255,0.20)'); lg.addColorStop(1, 'rgba(255,255,255,0)');
      ctx.fillStyle = lg; ctx.fillRect(bb.x0 - 5, bb.y0 - 5, bb.x1 - bb.x0 + 10, bb.y1 - bb.y0 + 10);
      var ag = ctx.createRadialGradient(S[0] - 6, S[1] - 18, 2, S[0] - 6, S[1] - 18, 34); ag.addColorStop(0, 'rgba(0,0,0,0.20)'); ag.addColorStop(1, 'rgba(0,0,0,0)');
      ctx.fillStyle = ag; ctx.fillRect(S[0] - 50, S[1] - 60, 100, 90);
      var hg = ctx.createRadialGradient(Hp[0] + 8, Hp[1] - 18, 4, Hp[0] + 8, Hp[1] - 18, 40); hg.addColorStop(0, 'rgba(0,0,0,0.14)'); hg.addColorStop(1, 'rgba(0,0,0,0)');
      ctx.fillStyle = hg; ctx.fillRect(Hp[0] - 40, Hp[1] - 60, 100, 90);
      // poils longs sur le flanc
      hairLines(ctx, G);
      ctx.restore();
      // mèches de contour
      var n = poly.length;
      flicks(ctx, poly, { seed: seed + 10, density: 0.6, len: 3.6, col: col.body[2], alpha: 0.35, lw: 1.0, bx: -0.3, by: -0.25 });
      flicks(ctx, poly, { seed: seed + 11, density: 0.45, len: 3.2, col: col.body[0], alpha: 0.45, lw: 0.9, bx: -0.25, by: -0.2 });
      // fraise / poitrail / culotte plumeux
      if (sh.ruff > 0.1) {
        var ruff = sh.ruff;
        flicks(ctx, poly, { seed: seed + 20, density: 0.85, len: 5 + ruff * 9, col: col.feather, alpha: 0.75, lw: 1.2, bx: -0.2, by: -0.7,
          mask: function (i, p) { var nk = G.neck; return p[0] > S[0] + 6 && p[1] < nk.N1[1] - 2 && p[1] > G.chestBot - 6 && p[0] < S[0] + 60; } });
      }
      if (sh.feather > 0.3) {
        flicks(ctx, poly, { seed: seed + 30, density: 0.85, len: 5 + sh.feather * 8, col: col.feather, alpha: 0.7, lw: 1.2, bx: -0.35, by: -0.75, mask: function (i, p) { return p[1] <= G.flankH + 6 && p[0] > Hp[0] - 4 && p[0] < S[0] + 4; } });
        flicks(ctx, poly, { seed: seed + 40, density: 0.8, len: 4 + sh.feather * 7, col: col.feather, alpha: 0.7, lw: 1.1, bx: -0.6, by: -0.4, mask: function (i, p) { return p[0] < Hp[0] - 12 && p[1] > Hp[1] - 24; } });
      }
      polyPath(ctx, poly); ctx.strokeStyle = 'rgba(30,20,10,0.16)'; ctx.lineWidth = 0.9; ctx.stroke();
    }

    function hairLines(ctx, G) {
      var S = G.S, Hp = G.Hp, n = 96, i, bp = G.body;
      ctx.beginPath();
      for (i = 0; i < n; i++) {
        var u = hash(seed + i * 2.3), v = hash(seed + i * 4.1);
        var x = lerp(Hp[0] - 14, S[0] + 24, u), hb = lerp(Hp[1], S[1], clamp((x - Hp[0]) / (S[0] - Hp[0]), 0, 1)) + 14, hl = G.chestBot + 6;
        var y = lerp(hl, hb, v), len = 8 + hash(seed + i * 5.7) * 12;
        ctx.moveTo(x, y); ctx.quadraticCurveTo(x - len * 0.5, y + 1.6, x - len, y - 0.8);
      }
      ctx.strokeStyle = rgba(col.body[2], 0.16); ctx.lineWidth = 1.2; ctx.lineCap = 'round'; ctx.stroke();
      ctx.beginPath();
      for (i = 0; i < 64; i++) {
        var u2 = hash(seed + 90 + i * 2.9), v2 = hash(seed + 90 + i * 3.7);
        var x2 = lerp(Hp[0] - 10, S[0] + 20, u2), hb2 = lerp(Hp[1], S[1], clamp((x2 - Hp[0]) / (S[0] - Hp[0]), 0, 1)) + 14, y2 = lerp(G.chestBot + 8, hb2, v2), l2 = 6 + hash(seed + i) * 8;
        ctx.moveTo(x2, y2); ctx.quadraticCurveTo(x2 - l2 * 0.5, y2 + 1.2, x2 - l2, y2 - 0.5);
      }
      ctx.strokeStyle = rgba(col.body[0], 0.22); ctx.lineWidth = 1.0; ctx.stroke();
    }

    function paintMarks(ctx, G) {
      var mk = col.mark; if (!mk) return;
      var S = G.S, Hp = G.Hp, M = G.M, nk = G.neck, ext = mk.extent == null ? 1 : mk.extent, c = mk.color;
      if (mk.kind === 'saddle' || mk.kind === 'overlay') {
        var alpha = mk.kind === 'overlay' ? 0.92 : 1, e = ext;
        var lowS = S[1] - 4 * e - (mk.kind === 'saddle' ? 4 : 0), lowM = M[1] - 13 * e, lowH = Hp[1] - 6 * e;
        var pts = [
          [S[0] + 18, S[1] + 40], [S[0] + 12, S[1] + 4 * e], [S[0] - 8, lowS], [lerp(S[0], M[0], 0.7), lowM + 3 * e], [M[0], lowM - 1], [lerp(M[0], Hp[0], 0.5), lowM - 2],
          [Hp[0] + 14, lowH], [Hp[0] - 6, lowH - 4 * e], [Hp[0] - 28, Hp[1] - 2 * e], [Hp[0] - 40, Hp[1] + 30], [S[0] + 18, S[1] + 40]
        ];
        // le long du cou : selle remontant sur la nuque
        var neckFade = nk.N0[1] + 12;
        var sp = catmull(pts.slice(0, 10), false, 5);
        sp.push([Hp[0] - 40, Hp[1] + 30]); sp.push([S[0] + 18, S[1] + 40]);
        var g = ctx.createLinearGradient(0, S[1] + 25, 0, Math.min(lowM, lowS) - 6);
        g.addColorStop(0, c[1]); g.addColorStop(0.6, c[1]); g.addColorStop(1, c[2]);
        ctx.save(); ctx.globalAlpha = alpha;
        polyPath(ctx, sp); ctx.fillStyle = g; ctx.fill();
        ctx.restore();
        // bord doux : plusieurs traits décroissants + poils
        var edge = catmull(pts.slice(1, 9), false, 6);
        ctx.beginPath(); ctx.moveTo(edge[0][0], edge[0][1]); for (var i = 1; i < edge.length; i++) ctx.lineTo(edge[i][0], edge[i][1]);
        ctx.strokeStyle = rgba(c[1], 0.30); ctx.lineWidth = 9; ctx.lineJoin = 'round'; ctx.stroke();
        ctx.strokeStyle = rgba(c[1], 0.34); ctx.lineWidth = 5; ctx.stroke();
        var fl = []; for (i = 0; i < edge.length; i++) fl.push(edge[i]);
        // mèches sombres sur la zone claire
        ctx.beginPath();
        for (i = 0; i < fl.length; i++) {
          if (hash(seed + 300 + i * 1.7) > 0.75) continue;
          var p = fl[i], L = 3 + hash(seed + i * 4.7) * 6 * e;
          ctx.moveTo(p[0] + 0.5, p[1] + 2); ctx.quadraticCurveTo(p[0] - L * 0.3, p[1] - L * 0.5, p[0] - L * 0.8, p[1] - L * 1.1);
        }
        ctx.strokeStyle = rgba(c[1], 0.8); ctx.lineWidth = 1.1; ctx.stroke();
        // nuque
        var nt = [npt2(G, 0.0, 1), npt2(G, 0.35, 1), npt2(G, 0.7, 1), npt2(G, 0.85, 1)], wd = [nk.wb * 0.42 * ext, nk.wb * 0.34 * ext, nk.wb * 0.18 * ext, 2];
        var nl = limb(nt, wd, 4); var cutoff = mk.kind === 'saddle' ? 1 : 0.7;
        ctx.save(); ctx.globalAlpha = alpha * cutoff; polyPath(ctx, nl.poly); ctx.fillStyle = c[1]; ctx.fill(); ctx.restore();
      } else if (mk.kind === 'patches') {
        var P1 = [[M[0] - 6, M[1] + 12, 30, 17, -0.15], [Hp[0] + 6, Hp[1] + 1, 16, 14, 0.2], [S[0] - 6, S[1] + 2, 12, 9, 0.4], [Hp[0] - 22, Hp[1] + 6, 7, 6, 0.1]];
        P1.forEach(function (p, idx) {
          ctx.beginPath(); ctx.ellipse(p[0], p[1], p[2], p[3], p[4], 0, 6.3);
          var g = ctx.createRadialGradient(p[0] - 3, p[1] + 3, 2, p[0], p[1], p[2]);
          g.addColorStop(0, c[1]); g.addColorStop(0.75, c[1]); g.addColorStop(1, c[2]); ctx.fillStyle = g; ctx.fill();
          ctx.strokeStyle = rgba(c[1], 0.5); ctx.lineWidth = 4; ctx.stroke();
        });
        ticking(ctx, G.body, mk.ticking, 70, seed + 50, 0.55);
      }
    }
    function npt2(G, t, side) { return G.npt(t, side); }

    function drawEar(ctx, G, idx, far) {
      var hd = sh.head, E = sh.ear, A = dog.earA[idx] * D2R, c = col.ear, floppy = E.type === 'floppy';
      var ax = hd.skullL * (floppy ? 0.3 : 0.14) + (idx ? (floppy ? 3 : 4) : 0), ay = hd.skull * (floppy ? 0.62 : 0.82);
      if (floppy && idx) return; // oreille lointaine cachée
      ctx.save();
      ctx.translate(ax, ay);
      ctx.rotate(A);
      var poly, tip;
      if (floppy) {
        var up = G.P.earUp, len = E.len, w = E.w;
        var pts = [[0.5, 1.5], [-1.5, -len * 0.35], [-3.5 + up * 1.5, -len * 0.7], [-3 + up * 2, -len]];
        var lb = limb(pts, [w * 0.55, w * 0.95, w * 0.88, w * 0.45], 5); poly = lb.poly;
      } else {
        var len2 = E.len, w2 = E.w, bend = 2 + (idx ? 1 : 0);
        var base = [[-w2 * 0.55, -1], [-w2 * 0.42, len2 * 0.35], [-w2 * 0.12 - bend, len2 * 0.8], [w2 * 0.02 - bend, len2 * 1.0], [w2 * 0.3, len2 * 0.72], [w2 * 0.58, len2 * 0.3], [w2 * 0.5, -1]];
        poly = catmull(base, true, 4);
      }
      var bb = bounds(poly), dk = far ? 0.28 : 0;
      var g = ctx.createLinearGradient(0, bb.y1, 0, bb.y0);
      g.addColorStop(0, dk ? mix(c[1], '#000', dk) : c[1]); g.addColorStop(1, dk ? mix(c[2], '#000', dk) : c[2]);
      polyPath(ctx, poly); ctx.fillStyle = g; ctx.fill();
      ctx.save(); polyPath(ctx, poly); ctx.clip();
      // pavillon intérieur
      if (!floppy) {
        var inner = catmull([[-E.w * 0.3, 2], [-E.w * 0.2, E.len * 0.45], [-E.w * 0.08, E.len * 0.78], [E.w * 0.18, E.len * 0.55], [E.w * 0.3, 2]], true, 4);
        polyPath(ctx, inner); ctx.fillStyle = col.mark && /gsd|mal/.test(cfg.breed) ? 'rgba(80,50,40,0.55)' : 'rgba(150,95,80,0.35)'; ctx.fill();
        if (cfg.breed === 'gsd' && cfg.color !== 'black') { polyPath(ctx, inner); ctx.fillStyle = 'rgba(190,150,110,0.25)'; ctx.fill(); }
      } else {
        var sg = ctx.createLinearGradient(-8, 0, 8, 0); sg.addColorStop(0, 'rgba(255,255,255,0.12)'); sg.addColorStop(1, 'rgba(0,0,0,0.12)'); ctx.fillStyle = sg; ctx.fillRect(-30, -60, 60, 80);
        ticking(ctx, poly, col.mark && col.mark.ticking ? col.mark.ticking : ['#00000000'], col.mark && col.mark.kind === 'patches' ? 6 : 0, seed + 77, 0.45);
      }
      ctx.restore();
      flicks(ctx, poly, { seed: seed + 900 + idx * 40, density: floppy ? 0.7 : 0.35, len: floppy ? 5 + sh.feather * 6 : 2.6, col: floppy ? mix(c[1], c[0], 0.5) : c[2], alpha: floppy ? 0.55 : 0.3, lw: 1.0, bx: -0.1, by: floppy ? -0.7 : 0.1 });
      polyPath(ctx, poly); ctx.strokeStyle = 'rgba(25,15,8,0.28)'; ctx.lineWidth = 0.9; ctx.stroke();
      ctx.restore();
    }

    function drawHead(ctx, G) {
      var hd = sh.head, sk = hd.skull, sl = hd.skullL, m = hd.muzzle, mh = hd.muzzleH, st = hd.stop, jw = hd.jowl, P = G.P, jaw = clamp(P.jaw, 0, 1);
      ctx.save();
      ctx.translate(G.head.x, G.head.y); ctx.rotate(G.head.ang);
      var upper = catmull([
        [-8, -1], [-7, sk * 0.72], [sl * 0.28, sk], [sl * 0.7, sk * 0.97], [sl * 0.93, mh + 2.6 + (1 - st) * 4 + (sk - mh) * 0.26 * st], [sl + m * 0.35, mh + 1.7],
        [sl + m * 0.8, mh * 0.96], [sl + m + 2.6, mh * 0.62], [sl + m + 4.3, mh * 0.12], [sl + m + 2.4, -mh * 0.5], [sl + m * 0.75, -mh * 0.62],
        [sl + m * 0.4, -mh * 0.74 - jw * 1.6], [sl + 3, -mh * 0.7 - jw * 3.2], [sl - 7, -mh * 0.55 - jw * 4.6], [sl * 0.5, -sk * 0.55], [sl * 0.12, -sk * 0.66]
      ], true, 5);
      var hinge = [sl * 0.3, -sk * 0.46], jang = -jaw * 30 * D2R;
      // mâchoire inférieure (derrière)
      var lowerPts = [[sl * 0.1, -sk * 0.5], [sl * 0.4, -sk * 0.78 - jw * 2], [sl * 0.82, -mh * 1.28 - jw * 2.2], [sl + m * 0.62, -mh * 1.2], [sl + m - 1, -mh * 0.92], [sl + m + 1.2, -mh * 0.6],
        [sl + m * 0.6, -mh * 0.5], [sl + 2, -mh * 0.46], [sl * 0.4, -sk * 0.3]];
      ctx.save();
      ctx.translate(hinge[0], hinge[1]); ctx.rotate(jang); ctx.translate(-hinge[0], -hinge[1]);
      var lower = catmull(lowerPts, true, 4);
      polyPath(ctx, lower); var mc = col.muzzle; var lg = ctx.createLinearGradient(0, mh, 0, -mh * 1.4); lg.addColorStop(0, mc[1]); lg.addColorStop(1, mc[2]); ctx.fillStyle = lg; ctx.fill();
      if (cfg.breed === 'gsd' || cfg.breed === 'malinois') { var chin = col.id === 'black' ? col.muzzle[1] : '#1a1512'; polyPath(ctx, lower); ctx.fillStyle = rgba(chin, 0.75); ctx.fill(); }
      // intérieur de la bouche + langue
      if (jaw > 0.08) {
        var inside = catmull([[sl * 0.45, -sk * 0.2], [sl + m * 0.5, -mh * 0.5], [sl + m * 0.85, -mh * 0.62], [sl + m * 0.5, -mh * 1.0], [sl * 0.7, -mh * 1.1]], true, 4);
        polyPath(ctx, inside); ctx.fillStyle = '#6a2430'; ctx.fill();
        var tl = (P.tongue * 12 + jaw * 3), tw = 7 + P.tongue * 1.5;
        var tp = catmull([[sl * 0.6, -mh * 0.7], [sl + m * 0.3, -mh * 0.78], [sl + m * 0.62, -mh * 0.9 - tl * 0.4], [sl + m * 0.6 + 2, -mh * 1.1 - tl], [sl + m * 0.35, -mh * 1.15 - tl * 0.95], [sl * 0.7, -mh * 1.0]], true, 4);
        polyPath(ctx, tp); var tg = ctx.createLinearGradient(0, -mh, 0, -mh * 1.2 - tl); tg.addColorStop(0, '#d9677a'); tg.addColorStop(1, '#f08a98'); ctx.fillStyle = tg; ctx.fill();
        ctx.strokeStyle = 'rgba(150,50,70,0.5)'; ctx.lineWidth = 0.8; ctx.beginPath(); ctx.moveTo(sl + m * 0.3, -mh * 0.85); ctx.lineTo(sl + m * 0.58, -mh * 1.0 - tl * 0.8); ctx.stroke();
        // canine inférieure
        ctx.fillStyle = '#f6f1e6'; ctx.beginPath(); ctx.moveTo(sl + m * 0.86, -mh * 0.5); ctx.lineTo(sl + m * 0.9 + 0.8, -mh * 0.5 + 3.4 * jaw + 1.2); ctx.lineTo(sl + m * 0.78, -mh * 0.5); ctx.fill();
      }
      flicks(ctx, lower, { seed: seed + 950, density: 0.5, len: 2.2 + jw * 3, col: mc[2], alpha: 0.35, lw: 0.9, bx: -0.2, by: -0.3 });
      polyPath(ctx, lower); ctx.strokeStyle = 'rgba(25,15,8,0.3)'; ctx.lineWidth = 0.9; ctx.stroke();
      ctx.restore();

      // tête principale
      ctx.save();
      polyPath(ctx, upper);
      var hb = col.head, hg = ctx.createLinearGradient(0, sk, 0, -sk * 0.7); hg.addColorStop(0, hb[0]); hg.addColorStop(0.45, hb[1]); hg.addColorStop(1, hb[2]);
      ctx.fillStyle = hg; ctx.fill(); ctx.clip();
      // transition vers le museau (masque noir des bergers)
      var mg = ctx.createLinearGradient(sl * 0.7, 0, sl + m * 0.38, 0), mz = col.muzzle;
      var maskOn = !!(col.mark && (col.mark.kind === 'saddle' || col.mark.kind === 'overlay'));
      mg.addColorStop(0, rgba(mz[1], 0)); mg.addColorStop(1, rgba(mz[1], maskOn ? 0.97 : 0.9));
      ctx.fillStyle = mg; ctx.fillRect(sl * 0.6, -40, 100, 80);
      if (maskOn && cfg.color !== 'black') {
        // masque autour de l'œil + sous la mâchoire
        var eg = ctx.createRadialGradient(sl * 0.8, sk * 0.42, 1, sl * 0.8, sk * 0.42, sk * (cfg.breed === 'malinois' ? 1.3 : 0.9));
        eg.addColorStop(0, rgba(mz[1], cfg.breed === 'malinois' ? 0.85 : 0.6)); eg.addColorStop(1, rgba(mz[1], 0)); ctx.fillStyle = eg; ctx.fillRect(0, -30, 80, 70);
        var tg2 = ctx.createLinearGradient(0, sk, 0, sk * 0.4); tg2.addColorStop(0, rgba(col.body[2], cfg.breed === 'gsd' ? 0.55 : 0.4)); tg2.addColorStop(1, rgba(col.body[2], 0)); ctx.fillStyle = tg2; ctx.fillRect(-8, sk * 0.3, sl, sk);
      }
      if (col.mark && col.mark.kind === 'patches') {
        // liste blanche + tache d'œil + mouchetures
        var pc = col.mark.color;
        var pg = ctx.createRadialGradient(sl * 0.62, sk * 0.35, 1, sl * 0.62, sk * 0.35, sk * 1.15); pg.addColorStop(0, rgba(pc[1], 0.95)); pg.addColorStop(0.7, rgba(pc[1], 0.9)); pg.addColorStop(1, rgba(pc[1], 0));
        ctx.fillStyle = pg; ctx.fillRect(-10, -sk, sl, sk * 2.6);
        ticking(ctx, upper, col.mark.ticking, 26, seed + 61, 0.55);
      }
      var shd = ctx.createLinearGradient(0, -sk * 0.2, 0, -sk * 0.9); shd.addColorStop(0, 'rgba(0,0,0,0)'); shd.addColorStop(1, 'rgba(0,0,0,0.2)'); ctx.fillStyle = shd; ctx.fillRect(-10, -40, sl + m + 12, 40);
      var hl = ctx.createLinearGradient(0, sk, 0, sk * 0.5); hl.addColorStop(0, 'rgba(255,255,255,0.22)'); hl.addColorStop(1, 'rgba(255,255,255,0)'); ctx.fillStyle = hl; ctx.fillRect(-10, sk * 0.4, sl + m, sk);
      ctx.restore();
      flicks(ctx, upper, { seed: seed + 960, density: 0.55, len: 2.6, col: hb[2], alpha: 0.3, lw: 0.9, bx: -0.4, by: 0, mask: function (i, p) { return p[0] < sl * 1.0; } });
      if (hd.jowl > 0.6) flicks(ctx, upper, { seed: seed + 970, density: 0.8, len: 3 + sh.feather * 5, col: col.feather, alpha: 0.65, lw: 1.1, bx: -0.5, by: -0.6, mask: function (i, p) { return p[0] < sl * 0.95 && p[1] < 0; } });
      polyPath(ctx, upper); ctx.strokeStyle = 'rgba(25,15,8,0.3)'; ctx.lineWidth = 0.9; ctx.stroke();
      // ligne de la gueule
      ctx.beginPath(); var mouthY = -mh * 0.55;
      ctx.moveTo(sl + m + 1.5, -mh * 0.4); ctx.quadraticCurveTo(sl + m * 0.5, mouthY - 1.6, sl - 3, -mh * 0.45 - jw * 3.6);
      ctx.quadraticCurveTo(sl - 6, -mh * 0.3 - jw * 3.6 + 1.5, sl - 9, -mh * 0.2 - jw * 3);
      ctx.strokeStyle = 'rgba(25,12,8,0.7)'; ctx.lineWidth = 1.0; ctx.lineCap = 'round'; ctx.stroke();
      // truffe
      var nx = sl + m + 1.6, ny = mh * 0.3;
      ctx.save(); ctx.beginPath(); ctx.ellipse(nx, ny, 4.4, mh * 0.5 + 1.4, -0.12, 0, 6.3);
      var ng = ctx.createLinearGradient(nx - 4, ny + 5, nx + 3, ny - 5); ng.addColorStop(0, mix(col.nose, '#fff', 0.1)); ng.addColorStop(1, col.nose); ctx.fillStyle = ng; ctx.fill();
      ctx.fillStyle = 'rgba(255,255,255,0.35)'; ctx.beginPath(); ctx.ellipse(nx + 0.6, ny + mh * 0.22, 1.5, 0.9, -0.5, 0, 6.3); ctx.fill();
      ctx.fillStyle = 'rgba(0,0,0,0.55)'; ctx.beginPath(); ctx.ellipse(nx + 1.9, ny - 0.4, 0.9, 1.5, 0.3, 0, 6.3); ctx.fill();
      ctx.restore();
      // babines + moustaches
      ctx.strokeStyle = 'rgba(30,20,12,0.5)'; ctx.lineWidth = 0.6; ctx.beginPath();
      for (var w = 0; w < 3; w++) { ctx.moveTo(sl + m * 0.82, mh * 0.05 - w * 1.2); ctx.quadraticCurveTo(sl + m + 4, mh * 0.35 - w * 2.5, sl + m + 9 - w, mh * 0.2 - w * 3.2); }
      ctx.stroke();
      // œil
      var ex = sl * 0.8 + dog.look[0] * 1.3, ey = sk * 0.42 + dog.look[1] * 0.9, re = Math.max(2.4, sk * 0.17) * (sh.eyeK || 1) * (sk > 18 ? 1.08 : 1), open = clamp(P.eye, 0, 1);
      if (open > 0.15) {
        ctx.save();
        ctx.beginPath(); ctx.ellipse(sl * 0.8, sk * 0.42, re * 1.5, re * 1.15, -0.1, 0, 6.3); ctx.fillStyle = 'rgba(25,14,8,0.55)'; ctx.fill(); ctx.clip();
        ctx.beginPath(); ctx.arc(ex, ey, re, 0, 6.3); var ig = ctx.createRadialGradient(ex - re * 0.3, ey + re * 0.3, 0.3, ex, ey, re); ig.addColorStop(0, mix(col.eye, '#c8802a', 0.45)); ig.addColorStop(1, col.eye); ctx.fillStyle = ig; ctx.fill();
        ctx.fillStyle = '#0c0705'; ctx.beginPath(); ctx.arc(ex + dog.look[0] * 0.2, ey, re * 0.62, 0, 6.3); ctx.fill();
        ctx.fillStyle = 'rgba(255,255,255,0.95)'; ctx.beginPath(); ctx.arc(ex + re * 0.32, ey + re * 0.38, re * 0.3, 0, 6.3); ctx.fill();
        ctx.fillStyle = 'rgba(255,255,255,0.5)'; ctx.beginPath(); ctx.arc(ex - re * 0.35, ey - re * 0.35, re * 0.14, 0, 6.3); ctx.fill();
        if (open < 0.95) { ctx.fillStyle = hb[1]; ctx.fillRect(sl * 0.8 - re * 3, ey + re * (1.3 - 2.6 * open), re * 6, re * 3); }
        ctx.restore();
        ctx.beginPath(); ctx.ellipse(sl * 0.8, sk * 0.42, re * 1.5, re * 1.15, -0.1, Math.PI * 0.95, Math.PI * 2.05); ctx.strokeStyle = 'rgba(20,10,5,0.55)'; ctx.lineWidth = 0.9; ctx.stroke();
      } else {
        ctx.beginPath(); var happy = P.shH > 60 && (dog.poseName === 'happy');
        if (happy) { ctx.arc(sl * 0.8, sk * 0.36, re * 1.3, Math.PI * 1.1, Math.PI * 1.9); } else { ctx.moveTo(sl * 0.8 - re * 1.4, sk * 0.4); ctx.quadraticCurveTo(sl * 0.8, sk * 0.4 - re * 1.1, sl * 0.8 + re * 1.4, sk * 0.4 + 0.2); }
        ctx.strokeStyle = 'rgba(20,10,5,0.85)'; ctx.lineWidth = 1.3; ctx.lineCap = 'round'; ctx.stroke();
      }
      // sourcil clair des bergers (points feu)
      if (maskOn && cfg.color !== 'black' && cfg.breed === 'gsd') { ctx.fillStyle = rgba(col.body[0], 0.95); ctx.beginPath(); ctx.ellipse(sl * 0.8 + 1, sk * 0.42 + re * 2.3, 2.5, 1.4, -0.2, 0, 6.3); ctx.fill(); }
      // oreille proche (au-dessus de la tête)
      if (sh.ear.type === 'floppy') drawEar(ctx, G, 0, false);
      ctx.restore();
    }

    function drawEarErect(ctx, G, idx, far) {
      ctx.save(); ctx.translate(G.head.x, G.head.y); ctx.rotate(G.head.ang); drawEar(ctx, G, idx, far); ctx.restore();
    }

    function drawNeckWear(ctx, G) {
      var c = cfg;
      var nk = G.neck;
      function band(t, w, color, hl) {
        var A = G.npt(t, 1), B = G.npt(t, -1), d = nk.dir;
        var q = [[A[0] - d[0] * w, A[1] - d[1] * w], [A[0] + d[0] * w, A[1] + d[1] * w], [B[0] + d[0] * w, B[1] + d[1] * w], [B[0] - d[0] * w, B[1] - d[1] * w]];
        ctx.beginPath(); ctx.moveTo(q[0][0], q[0][1]); ctx.quadraticCurveTo((q[0][0] + q[3][0]) / 2 - d[0] * 0.5, (q[0][1] + q[3][1]) / 2 + 0, q[3][0], q[3][1]);
        ctx.lineTo(q[2][0], q[2][1]); ctx.quadraticCurveTo((q[1][0] + q[2][0]) / 2 + d[0] * 0.5, (q[1][1] + q[2][1]) / 2, q[1][0], q[1][1]); ctx.closePath();
        ctx.fillStyle = color; ctx.fill(); ctx.strokeStyle = 'rgba(0,0,0,0.25)'; ctx.lineWidth = 0.8; ctx.stroke();
        return { A: A, B: B, d: d };
      }
      if (c.bandana) {
        var tint = catalog.byId(catalog.TINTS, c.bandana).hex, r = band(0.42, 2.6, tint);
        var B = r.B, d = r.d;
        ctx.save();
        ctx.beginPath(); ctx.moveTo(B[0] - d[0] * 7.5, B[1] - d[1] * 7.5); ctx.quadraticCurveTo(B[0] + d[0] * 2 - 1, B[1] - 12, B[0] + d[0] * 1 + 3, B[1] - 23); ctx.quadraticCurveTo(B[0] + d[0] * 9 + 3, B[1] - 12, B[0] + d[0] * 9, B[1] - d[1] * 9 + 0.5); ctx.closePath();
        var g = ctx.createLinearGradient(B[0], B[1], B[0], B[1] - 22); g.addColorStop(0, mix(tint, '#fff', 0.12)); g.addColorStop(1, mix(tint, '#000', 0.22)); ctx.fillStyle = g; ctx.fill();
        ctx.clip(); ctx.fillStyle = 'rgba(255,255,255,0.8)';
        for (var i = 0; i < 7; i++) { ctx.beginPath(); ctx.arc(B[0] + d[0] * 1.5 + (hash(i * 3.3) - 0.5) * 7, B[1] - 4 - hash(i * 7.1) * 15, 0.9, 0, 6.3); ctx.fill(); }
        ctx.restore();
        ctx.beginPath(); ctx.moveTo(B[0] - d[0] * 7.5, B[1] - d[1] * 7.5); ctx.quadraticCurveTo(B[0] + d[0] * 2 - 1, B[1] - 12, B[0] + d[0] * 1 + 3, B[1] - 23); ctx.quadraticCurveTo(B[0] + d[0] * 9 + 3, B[1] - 12, B[0] + d[0] * 9, B[1] - d[1] * 9 + 0.5); ctx.strokeStyle = 'rgba(0,0,0,0.28)'; ctx.lineWidth = 0.8; ctx.stroke();
      }
      if (c.collar) {
        var ct = catalog.byId(catalog.TINTS, c.collar).hex, r2 = band(0.72, 1.7, ct), Bb = r2.B;
        ctx.beginPath(); ctx.arc(Bb[0] + 0.5, Bb[1] - 5.5, 2.7, 0, 6.3); var tg = ctx.createRadialGradient(Bb[0] - 0.3, Bb[1] - 4.6, 0.3, Bb[0] + 0.5, Bb[1] - 5.5, 3); tg.addColorStop(0, '#fff3b0'); tg.addColorStop(1, '#c9961f'); ctx.fillStyle = tg; ctx.fill();
        ctx.strokeStyle = 'rgba(90,60,10,0.6)'; ctx.lineWidth = 0.5; ctx.stroke();
      }
    }


    // ---- style « dessin animé » : petit chien tout rond, sans contour dur, gros yeux brillants, visage expressif -------------------
    function toonMood(it, pn, v) {
      // cible d'expression selon ce que fait le chien (lissée ensuite par des ressorts)
      var md = it.mode || 'idle', e = { big: 1, happy: 0, smile: 0.5, o: 0, blush: 0.25, brow: 0, spark: 0.35, tongue: 0, eyeShut: 0 };
      if (pn === 'sleep') { e.eyeShut = 1; e.smile = 0.25; e.blush = 0.35; e.spark = 0; }
      else if (pn === 'happy' || pn === 'pet' || it.eyeClosed || md === 'pet') { e.happy = 1; e.smile = 1; e.blush = 0.85; e.spark = 0; e.tongue = 0.25; }
      else if (it.bark) { e.o = 1; e.big = 1.18; e.brow = 0.8; e.spark = 0.8; e.blush = 0.1; }
      else if (it.panting || v > 190 || (it.excite || 0) > 0.7) { e.big = 1.12; e.smile = 1; e.tongue = 0.85; e.blush = 0.6; e.spark = 0.85; }
      else if (md === 'ask' || md === 'beg') { e.big = 1.32; e.smile = -0.35; e.brow = -1; e.spark = 1; e.blush = 0.3; e.o = 0.25; }
      else if (it.eating || pn === 'chew') { e.smile = 0.4; e.blush = 0.5; e.spark = 0.5; }
      else if (it.drinking || pn === 'drink') { e.big = 0.95; e.smile = 0.2; e.tongue = 0.6; }
      else if (it.carrying) { e.smile = 0.85; e.big = 1.08; e.blush = 0.5; e.spark = 0.7; }
      else if (pn === 'alert' || md === 'react' || md === 'call') { e.big = 1.2; e.o = 0.55; e.brow = 0.7; e.spark = 0.7; e.smile = 0.1; }
      else if (pn === 'bow' || md === 'play' || md === 'treat') { e.big = 1.1; e.smile = 1; e.tongue = 0.5; e.blush = 0.55; e.spark = 0.8; }
      else if (pn === 'sniff') { e.big = 1.0; e.smile = 0.3; e.spark = 0.3; }
      return e;
    }
    function toonUpdate(dt, it, pn, v) {
      var X = dog.expr || (dog.expr = { big: 1, happy: 0, smile: 0.5, o: 0, blush: 0.25, brow: 0, spark: 0.35, tongue: 0, eyeShut: 0, quirk: 0, quirkT: 6 + hash(seed) * 6 });
      var t = toonMood(it, pn, v), k;
      // petite facétie : tire la langue de temps en temps quand il ne fait rien de spécial
      X.quirkT -= dt; if (X.quirkT <= 0) { X.quirk = X.quirk > 0 ? 0 : 1; X.quirkT = X.quirk ? 1.6 : 7 + hash(dog.t * 2.3) * 9; }
      if (X.quirk && (it.mode === 'idle' || it.mode === 'walk') && !it.bark && pn !== 'sleep') { t.tongue = Math.max(t.tongue, 0.7); t.smile = Math.max(t.smile, 0.9); t.blush = Math.max(t.blush, 0.6); }
      for (k in t) X[k] = approach(X[k], t[k], dt * (k === 'o' ? 9 : k === 'happy' || k === 'eyeShut' ? 10 : 4.5) * (Math.abs(t[k] - X[k]) > 0.5 ? 1.4 : 1));
    }
    function toonDraw(ctx, G) {
      var T = col.toon || {}, edge = mix(T.edge || mix(T.base, '#6a4a30', 0.3), '#40485a', 0.14), P = G.P, jaw = clamp(P.jaw, 0, 1), hd = sh.head, sk = hd.skull, sl = hd.skullL, m = hd.muzzle, mh = hd.muzzleH;
      var marks = T.marks || [], patch = T.patch || null, X = dog.expr || {}, EW = 2.3;
      function dk(c, k) { return mix(c, '#3a2412', k); }
      function ell(cx, cy, rx, ry, rot) { ctx.beginPath(); ctx.ellipse(cx, cy, Math.max(0.1, rx), Math.max(0.1, ry), rot || 0, 0, 6.2832); }
      function blob(cx, cy, rx, ry, rot) { ctx.save(); ctx.translate(cx, cy); ctx.rotate(rot || 0); ctx.beginPath(); ctx.moveTo(-rx, 0); ctx.bezierCurveTo(-rx, ry * 1.1, -rx * 0.2, ry * 1.2, rx * 0.4, ry * 0.9); ctx.bezierCurveTo(rx * 1.2, ry * 0.6, rx * 1.1, -ry * 0.9, rx * 0.1, -ry); ctx.bezierCurveTo(-rx * 0.8, -ry * 1.1, -rx, -ry * 0.6, -rx, 0); ctx.restore(); }
      function soft(ctx2, c) { return c; }
      // boudin arrondi : bord doux + couleur + reflet
      function tube(pts, w, fill, far) {
        var sp = catmull(pts, false, 6), i, f = far ? dk(fill, 0.14) : fill;
        function path() { ctx.beginPath(); ctx.moveTo(sp[0][0], sp[0][1]); for (i = 1; i < sp.length; i++) ctx.lineTo(sp[i][0], sp[i][1]); }
        ctx.lineCap = 'round'; ctx.lineJoin = 'round';
        path(); ctx.lineWidth = w + EW; ctx.strokeStyle = far ? dk(edge, 0.1) : edge; ctx.stroke();
        path(); ctx.lineWidth = w; ctx.strokeStyle = f; ctx.stroke();
        if (!far) { ctx.save(); ctx.translate(-w * 0.12, w * 0.13); path(); ctx.lineWidth = w * 0.36; ctx.strokeStyle = 'rgba(255,255,255,0.3)'; ctx.stroke(); ctx.restore(); }
      }
      function leg(name, far) {
        var L = G.legs[name], q = L.front ? sh.legs.fw : sh.legs.hw, w = q * (L.front ? 1.2 : 1.1), r = w / 2;
        // patte de dessin animé : un boudin presque droit, de l'épaule/hanche jusqu'au pied (pas de genoux articulés) ; le bout rond pose exactement sur le sol
        var rt = L.pts[0], pw = [L.paw[0], Math.max(L.paw[1], 0) + r - 0.5], mid = [lerp(rt[0], pw[0], 0.5) + (L.front ? 2.5 : -2.5), lerp(rt[1], pw[1], 0.5)];
        var pt = [rt.slice(), mid, [lerp(rt[0], pw[0], 0.8), lerp(rt[1], pw[1], 0.8)], pw];
        if (!L.front) {                                     // cuisse ronde
          var hp = pt[0], rr = q * 1.02;
          ell(hp[0] - 1, hp[1] - 2, rr, rr * 1.15); ctx.lineWidth = EW; ctx.strokeStyle = far ? dk(edge, 0.1) : edge; ctx.stroke();
          var gg = ctx.createRadialGradient(hp[0] - rr * 0.3, hp[1] + rr * 0.3, 1, hp[0], hp[1], rr * 1.3); gg.addColorStop(0, far ? dk(mix(T.base, '#fff', 0.3), 0.14) : mix(T.base, '#fff', 0.45)); gg.addColorStop(0.6, far ? dk(T.base, 0.14) : T.base); gg.addColorStop(1, far ? dk(mix(T.base, edge, 0.35), 0.14) : mix(T.base, edge, 0.35)); ctx.fillStyle = gg; ctx.fill();
        }
        tube(pt, w, T.base, far);
        if (T.sock) tube([pt[2], pt[3]], w - 0.4, T.sock, far);
      }
      function tail() {
        var w = sh.tail.w, sp = G.tail;
        var pts = [sp[0], sp[2], sp[4], sp[6], sp[8]];
        tube(pts, w * 1.0, T.base, false);
        if (patch && marks.indexOf('tail') >= 0) tube([sp[6], sp[8]], w * 1.0 - 0.4, patch, false);
      }
      function body() {
        var S = G.S, Hp = G.Hp, nk = G.neck, chest = Math.max(S[1] + 17 - sh.chest, 4);
        var poly = catmull([
          [Hp[0] - 24, Hp[1] + 2], [Hp[0] - 12, Hp[1] + 17], [Hp[0] + 6, Hp[1] + 22], [lerp(Hp[0], S[0], 0.55), lerp(Hp[1], S[1], 0.55) + 22], [S[0] - 2, S[1] + 21], [S[0] + 14, S[1] + 14],
          [S[0] + 25, Math.max(S[1] - 10, chest + 6)], [S[0] + 18, chest + 1], [S[0] + 2, chest - 3], [lerp(S[0], Hp[0], 0.5), chest - 1], [Hp[0] + 10, Math.max(chest + sh.tuck, 5)],
          [Hp[0] - 8, Math.max(Hp[1] - 22, 4)], [Hp[0] - 22, Math.max(Hp[1] - 14, 4)], [Hp[0] - 29, Hp[1] - 6]
        ], true, 5), bb = bounds(poly);
        var neck = limb([nk.N0, nk.N1], [nk.wb * 0.82, nk.wh * 0.9], 4).poly;
        ctx.lineJoin = 'round'; ctx.lineWidth = EW * 2; ctx.strokeStyle = edge; polyPath(ctx, poly); ctx.stroke(); polyPath(ctx, neck); ctx.stroke();
        var g = ctx.createLinearGradient(0, bb.y1, 0, bb.y0); g.addColorStop(0, mix(T.base, '#ffffff', 0.35)); g.addColorStop(0.35, T.base); g.addColorStop(0.75, T.base); g.addColorStop(1, mix(T.base, edge, 0.4));
        ctx.fillStyle = g; polyPath(ctx, poly); ctx.fill(); ctx.fillStyle = T.base; polyPath(ctx, neck); ctx.fill();
        ctx.save(); polyPath(ctx, poly); ctx.clip();
        if (T.belly && T.belly !== T.base) { var bg = ctx.createLinearGradient(0, bb.y0 + 20, 0, bb.y0 + 4); bg.addColorStop(0, rgba(T.belly, 0)); bg.addColorStop(1, rgba(T.belly, 0.9)); ctx.fillStyle = bg; ctx.fillRect(bb.x0, bb.y0, bb.x1 - bb.x0, 22); }
        if (patch) {
          ctx.fillStyle = patch;
          if (marks.indexOf('back') >= 0) { blob(lerp(Hp[0], S[0], 0.45), bb.y1 - 7, 20, 15, 0.06); ctx.fill(); }
          if (marks.indexOf('hip') >= 0) { blob(Hp[0] - 8, Hp[1] + 2, 13, 11, -0.3); ctx.fill(); }
        }
        var hl = ctx.createRadialGradient(lerp(Hp[0], S[0], 0.4), bb.y1 - 4, 2, lerp(Hp[0], S[0], 0.4), bb.y1 - 4, 40); hl.addColorStop(0, 'rgba(255,255,255,0.35)'); hl.addColorStop(1, 'rgba(255,255,255,0)'); ctx.fillStyle = hl; ctx.fillRect(bb.x0, bb.y0, bb.x1 - bb.x0, bb.y1 - bb.y0);
        ctx.restore();
      }
      function earShape(idx, far) {
        var E = sh.ear, A = dog.earA[idx] * D2R, len = E.len, w = E.w;
        ctx.save();
        var hx = sl + m + 3 - 1.2 * sk;
        if (far) { ctx.translate(hx + sk * 1.2 * 0.62, sk * 0.78); ctx.rotate(A * 0.6 - 0.6); } else { ctx.translate(hx - sk * 1.2 * 0.86, sk * 0.66); ctx.rotate(A * 0.8 + 0.1); }
        var pts = [[0, 1], [-w * 0.5, -len * 0.2], [-w * 0.52, -len * 0.7], [-w * 0.1, -len * 1.02], [w * 0.38, -len * 0.7], [w * 0.5, -len * 0.2]];
        var poly = catmull(pts, true, 5), bb = bounds(poly);
        polyPath(ctx, poly); ctx.lineJoin = 'round'; ctx.lineWidth = EW; ctx.strokeStyle = far ? dk(edge, 0.1) : edge; ctx.stroke();
        var g = ctx.createLinearGradient(0, bb.y1, 0, bb.y0); g.addColorStop(0, far ? dk(mix(T.ear, '#fff', 0.1), 0.12) : mix(T.ear, '#ffffff', 0.18)); g.addColorStop(1, far ? dk(T.ear, 0.16) : mix(T.ear, edge, 0.3));
        ctx.fillStyle = g; ctx.fill();
        if (!far) { ctx.save(); polyPath(ctx, poly); ctx.clip(); ctx.fillStyle = 'rgba(255,255,255,0.22)'; ell(-w * 0.22, -len * 0.3, w * 0.16, len * 0.28, 0.1); ctx.fill(); ctx.restore(); }
        ctx.restore();
      }
      function eye(cx, cy, re, k, far) {
        // k = ouverture (0..1) ; le style change selon l'expression
        var happy = X.happy || 0, shut = X.eyeShut || 0, open = clamp(P.eye, 0, 1) * (1 - happy) * (1 - shut);
        var lx = dog.look[0] * 1.8, ly = dog.look[1] * 1.2, big = X.big || 1, R = re * big * (far ? 0.9 : 1);
        if (open > 0.12) {
          ctx.save(); ctx.translate(cx + lx, cy + ly); ctx.scale(far ? 0.82 : 1, 1);
          ell(0, 0, R, R * 1.12 * (0.3 + 0.7 * open)); var eg = ctx.createRadialGradient(-R * 0.25, R * 0.3, 0.5, 0, 0, R * 1.2); eg.addColorStop(0, '#3a3140'); eg.addColorStop(0.5, '#14101a'); eg.addColorStop(1, '#07050a'); ctx.fillStyle = eg; ctx.fill();
          var sp = X.spark || 0;
          ctx.fillStyle = '#fff'; ell(R * 0.3, R * 0.4 * open, R * (0.34 + 0.06 * sp), R * (0.34 + 0.06 * sp) * (0.5 + 0.5 * open)); ctx.fill();
          ell(-R * 0.34, -R * 0.3 * open, R * 0.17, R * 0.17 * (0.5 + 0.5 * open)); ctx.fill();
          if (sp > 0.6) { ctx.globalAlpha = (sp - 0.6) * 2; ell(R * 0.05, -R * 0.55 * open, R * 0.12, R * 0.12); ctx.fill(); ctx.globalAlpha = 1; }
          ctx.restore();
        }
        if (open <= 0.12 || happy > 0.05 || shut > 0.05) {
          var a = Math.max(happy, shut, open <= 0.12 ? 1 : 0);
          ctx.save(); ctx.translate(cx + lx * 0.5, cy); ctx.globalAlpha = clamp(a, 0, 1); ctx.strokeStyle = '#2a2230'; ctx.lineWidth = 2.1; ctx.lineCap = 'round'; ctx.beginPath();
          if (happy > shut || (open <= 0.12 && dog.poseName !== 'sleep')) ctx.arc(0, -R * 0.35, R * 0.95, Math.PI * 0.12, Math.PI * 0.88); else ctx.arc(0, R * 0.45, R * 0.95, Math.PI * 1.12, Math.PI * 1.88);
          ctx.stroke(); ctx.restore();
        }
        // sourcil minuscule : expression (surpris = haut, supplie = incliné)
        if (Math.abs(X.brow || 0) > 0.05 && open > 0.12) {
          ctx.save(); ctx.translate(cx + lx * 0.5, cy + R * 1.6 + (X.brow > 0 ? X.brow * 2.2 : 0)); ctx.rotate((far ? 1 : -1) * (X.brow < 0 ? -X.brow * 0.38 : 0));
          ctx.strokeStyle = rgba(dk(edge, 0.25), 0.55 * Math.abs(X.brow)); ctx.lineWidth = 1.5; ctx.lineCap = 'round'; ctx.beginPath(); ctx.moveTo(-R * 0.7, 0); ctx.quadraticCurveTo(0, R * 0.35, R * 0.7, 0); ctx.stroke(); ctx.restore();
        }
      }
      function head() {
        ctx.save(); ctx.translate(G.head.x, G.head.y); ctx.rotate(G.head.ang);
        var Rx = sk * 1.2, Ry = sk * 1.06, cx = sl + m - 1 - Rx + 4, cy = 1.5;                // grosse tête ronde ; le visage est vu de trois quarts
        var bb = { y1: cy + Ry, y0: cy - Ry };
        // contour + dégradé
        ell(cx, cy, Rx, Ry); ctx.lineWidth = EW; ctx.strokeStyle = edge; ctx.stroke();
        var g = ctx.createRadialGradient(cx - Rx * 0.25, cy + Ry * 0.45, 2, cx, cy, Rx * 1.15); g.addColorStop(0, mix(T.base, '#ffffff', 0.5)); g.addColorStop(0.55, T.base); g.addColorStop(1, mix(T.base, edge, 0.4)); ctx.fillStyle = g; ell(cx, cy, Rx, Ry); ctx.fill();
        if (patch && marks.indexOf('eye') >= 0) { ctx.save(); ell(cx, cy, Rx, Ry); ctx.clip(); ctx.fillStyle = patch; blob(cx - Rx * 0.35, cy + Ry * 0.2, Rx * 0.42, Ry * 0.5, 0.1); ctx.fill(); ctx.restore(); }
        if (T.muzzle && T.muzzle !== T.base) { ctx.save(); ell(cx, cy, Rx, Ry); ctx.clip(); var mg = ctx.createRadialGradient(cx + Rx * 0.7, cy - Ry * 0.3, 1, cx + Rx * 0.7, cy - Ry * 0.3, Rx * 0.6); mg.addColorStop(0, rgba(T.muzzle, 0.95)); mg.addColorStop(1, rgba(T.muzzle, 0)); ctx.fillStyle = mg; ctx.fillRect(cx, cy - Ry, Rx * 1.2, Ry * 2); ctx.restore(); }
        // joues
        var bl = X.blush || 0; if (bl > 0.02) { ctx.fillStyle = 'rgba(255,125,150,' + (0.5 * bl) + ')'; ell(cx - Rx * 0.5, cy - Ry * 0.18, Rx * 0.17, Ry * 0.12); ctx.fill(); ell(cx + Rx * 0.62, cy - Ry * 0.2, Rx * 0.12, Ry * 0.11); ctx.fill(); }
        // yeux (proche + lointain), truffe, bouche
        var re = sk * 0.27;
        eye(cx - Rx * 0.26, cy + Ry * 0.14, re, 1, false);
        eye(cx + Rx * 0.5, cy + Ry * 0.16, re, 1, true);
        var nx = cx + Rx * 0.76 + dog.look[0] * 0.8, ny = cy - Ry * 0.12;
        ctx.beginPath(); ctx.moveTo(nx - 4.2, ny + 2.6); ctx.quadraticCurveTo(nx, ny + 4.6, nx + 4.2, ny + 2.6); ctx.quadraticCurveTo(nx + 2.4, ny - 2.6, nx, ny - 3.2); ctx.quadraticCurveTo(nx - 2.4, ny - 2.6, nx - 4.2, ny + 2.6); ctx.closePath();
        ctx.fillStyle = '#2b2230'; ctx.fill(); ctx.fillStyle = 'rgba(255,255,255,0.6)'; ell(nx - 0.9, ny + 1.2, 1.4, 0.8, -0.2); ctx.fill();
        // bouche
        var mx = nx - 0.5, my = ny - 5.2, open = Math.max(jaw, (X.o || 0) * 0.7), sm = X.smile == null ? 0.5 : X.smile;
        ctx.strokeStyle = '#3a2830'; ctx.lineWidth = 1.5; ctx.lineCap = 'round'; ctx.lineJoin = 'round';
        if (open > 0.1 || (X.tongue || 0) > 0.3) {
          var ow = 2.4 + open * 3.2 + Math.max(0, sm) * (1 - (X.o || 0)) * 3.2, oh = 1.4 + open * 7.5 + (X.tongue || 0) * 1.2, rnd = 1 - Math.max(0, sm) * 0.5 * (1 - (X.o || 0));
          ctx.save(); ctx.translate(mx, my - oh * 0.5);
          ctx.beginPath(); ctx.moveTo(-ow, oh * 0.4 * (1 - rnd) + oh * 0.35); ctx.quadraticCurveTo(-ow, -oh, 0, -oh); ctx.quadraticCurveTo(ow, -oh, ow, oh * 0.4 * (1 - rnd) + oh * 0.35); ctx.quadraticCurveTo(ow * 0.6, oh * 0.5, 0, oh * 0.5); ctx.quadraticCurveTo(-ow * 0.6, oh * 0.5, -ow, oh * 0.4 * (1 - rnd) + oh * 0.35); ctx.closePath();
          ctx.fillStyle = '#5a1d2c'; ctx.fill();
          var tg = clamp((X.tongue || 0) + open * 0.5, 0, 1); if (tg > 0.1) { ctx.save(); ctx.clip(); ell(0, -oh * 0.95 - tg * 0.4, ow * 0.7, oh * 0.62 + tg * 1.4); ctx.fillStyle = '#ff8da1'; ctx.fill(); ctx.restore(); }
          ctx.lineWidth = 1.1; ctx.stroke(); ctx.restore();
        } else {
          // petit « ω » souriant : plus sm est grand, plus il sourit
          var c1 = 1.2 + sm * 2.6, cw = 3.3;
          ctx.beginPath(); ctx.moveTo(mx, ny - 3.4); ctx.lineTo(mx, my + 0.4);
          ctx.moveTo(mx, my + 0.4); ctx.quadraticCurveTo(mx - cw * 0.6, my - c1 * 0.2 - 0.6, mx - cw * 1.35, my + sm * 1.4 + 0.2);
          ctx.moveTo(mx, my + 0.4); ctx.quadraticCurveTo(mx + cw * 0.6, my - c1 * 0.2 - 0.6, mx + cw * 1.35, my + sm * 1.4 + 0.2);
          ctx.stroke();
        }
        earShape(0, false);
        ctx.restore();
      }

      drawShadow(ctx, G);
      ctx.translate(0, P.lift || 0);
      var fy = dog.flipY, Hf = ((G.W[1] + G.Hp[1] + 17) / 2 + 3) / 2;
      if (fy < 0.999) { ctx.translate(0, Hf); ctx.scale(1, fy); ctx.translate(0, -Hf); }
      leg('fh', true); leg('ff', true);
      ctx.save(); ctx.translate(G.head.x, G.head.y); ctx.rotate(G.head.ang); earShape(1, true); ctx.restore();
      tail(); body();
      leg('nh', false); leg('nf', false);
      head();
    }

    /** Dessine le chien : (X, floorY) = position écran du sol sous le centre du corps ; S = pixels par unité. */
    dog.draw = function (ctx, X, floorY, S) {
      var G = dog.G; if (!G) return null;
      var Sx = S * sh.scale, sx = dog.facing * Sx;
      var squash = dog.flipT > 0 ? 1 - 0.22 * Math.sin(Math.min(1, dog.flipT / 0.18) * Math.PI) : 1;
      ctx.save();
      ctx.translate(X, floorY); ctx.scale(sx * squash, -Sx);
      if (breed.toon) toonDraw(ctx, G); else {
      drawShadow(ctx, G);
      ctx.translate(0, G.P.lift || 0);
      var fy = dog.flipY, Hf = ((G.W[1] + G.Hp[1] + 17) / 2 + 3) / 2;
      if (fy < 0.999) { ctx.translate(0, Hf); ctx.scale(1, fy); ctx.translate(0, -Hf); }
      drawLeg(ctx, G, 'fh', true); drawLeg(ctx, G, 'ff', true);
      if (sh.ear.type === 'erect') drawEarErect(ctx, G, 1, true);
      drawTail(ctx, G, false);
      drawBody(ctx, G);
      drawLeg(ctx, G, 'nh', false); drawLeg(ctx, G, 'nf', false);
      drawNeckWear(ctx, G);
      drawHead(ctx, G);
      if (sh.ear.type === 'erect') drawEarErect(ctx, G, 0, false); }
      ctx.restore();
      // géométrie en pixels écran pour le cerveau / les clics
      var lift = G.P.lift || 0, fx = dog.facing * Sx * squash;
      var Hf2 = ((G.W[1] + G.Hp[1] + 17) / 2 + 3) / 2, fy2 = dog.flipY;
      function w2s(p) { var hh = fy2 < 0.999 ? Hf2 + (p[1] - Hf2) * fy2 : p[1]; return [X + p[0] * fx, floorY - (hh + lift) * Sx]; }
      var mouth = w2s(G.mouth), nose = w2s(G.nose), hc = w2s(G.h2w(sh.head.skullL * 0.6, 0)), bc = w2s(G.M);
      var hit = [
        { x: bc[0], y: bc[1], r: (sh.chest * 0.75 + 4) * Sx }, { x: w2s(G.Hp)[0], y: w2s(G.Hp)[1], r: (sh.chest * 0.72 + 4) * Sx }, { x: w2s(G.S)[0], y: w2s(G.S)[1], r: (sh.chest * 0.7 + 4) * Sx },
        { x: hc[0], y: hc[1], r: (sh.head.skull + 8) * Sx }, { x: nose[0], y: nose[1], r: (sh.head.muzzleH + 7) * Sx },
        { x: w2s(G.npt(0.5, 1))[0], y: w2s([(G.neck.N0[0] + G.neck.N1[0]) / 2, (G.neck.N0[1] + G.neck.N1[1]) / 2])[1], r: (sh.neckW * 0.6 + 4) * Sx }
      ];
      var e = w2s([G.head.x, G.head.y]);
      dog.geom = { mouth: { x: mouth[0], y: mouth[1] }, nose: { x: nose[0], y: nose[1] }, head: { x: hc[0], y: hc[1] }, body: { x: bc[0], y: bc[1] }, hit: hit, headTop: e[1] - sh.head.skull * Sx * 1.2, scale: Sx };
      return dog.geom;
    };

    /** Décalage (unités canoniques) de la bouche pour une pose figée : sert à placer la gamelle / le jouet. */
    dog.mouthOffset = function (poseName) {
      var base = table[poseName] || table.stand, P = {}; for (var k in base) P[k] = base[k];
      var G = buildSkeleton(P, sh, { gait: dog.gait, phase: 0, wG: 0 });
      return { x: G.mouth[0], h: G.mouth[1] };
    };
    dog.halfLength = function () { return sh.torso / 2 + 40; };
    return dog;
  }

  function approach(a, b, d) { return a < b ? Math.min(a + d, b) : Math.max(a - d, b); }

  return {
    createDog: createDog, POSE_NAMES: POSE_NAMES, SPEED_WALK: SPEED_WALK, SPEED_TROT: SPEED_TROT, SPEED_RUN: SPEED_RUN,
    util: { clamp: clamp, lerp: lerp, hash: hash, mix: mix, rgba: rgba, catmull: catmull, limb: limb, polyPath: polyPath, smooth: smooth, approach: approach }
  };
});
