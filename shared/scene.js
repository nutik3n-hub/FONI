/* FONI — scène : assemble le chien (rendu) + le cerveau + les accessoires, dessine tout et gère le pointeur.
 * Hôte (overlay Electron ou aperçu du site) : fournit un ctx 2D (pixels CSS), appelle update(dt) puis draw(ctx).
 * UMD : window.TT.scene. */
(function (root, factory) {
  var deps = (typeof module === 'object' && module.exports)
    ? { catalog: require('./catalog.js'), renderer: require('./dog-renderer.js'), brain: require('./brain.js'), sprite: require('./sprite-dog.js') }
    : { catalog: root.TT.catalog, renderer: root.TT.renderer, brain: root.TT.brain, sprite: root.TT.sprite };
  var api = factory(deps);
  if (typeof module === 'object' && module.exports) module.exports = api;
  else { root.TT = root.TT || {}; root.TT.scene = api; }
})(typeof self !== 'undefined' ? self : this, function (deps) {
  'use strict';
  var catalog = deps.catalog, renderer = deps.renderer, brainMod = deps.brain, sprite = deps.sprite;
  function makeDog(c) { if (c.look === 'real' && sprite && sprite.has(c)) { if (sprite.preload && typeof Image !== 'undefined') sprite.preload(c); return sprite.create(c); } return renderer.createDog(c); }
  var TAU = Math.PI * 2;

  var POSE_ALIAS = { pet: 'happy', joy: 'happy', pant: 'stand', shake: 'stand', ask_sit: 'sit', bed_enter: 'down' };
  function clamp(v, a, b) { return v < a ? a : v > b ? b : v; }
  function lerp(a, b, t) { return a + (b - a) * t; }
  function hash(n) { var x = Math.sin(n * 127.1 + 311.7) * 43758.5453; return x - Math.floor(x); }

  // ---------- dessin des accessoires ------------------------------------------------------------------------------
  function rr(ctx, x, y, w, h, r) { ctx.beginPath(); ctx.moveTo(x + r, y); ctx.arcTo(x + w, y, x + w, y + h, r); ctx.arcTo(x + w, y + h, x, y + h, r); ctx.arcTo(x, y + h, x, y, r); ctx.arcTo(x, y, x + w, y, r); ctx.closePath(); }

  // ======================================================================================================================
  // Paniers : 4 modèles (osier + coussin gris, lin beige liseré blanc, gris moelleux / noir, bouclette beige).
  // Dessinés une seule fois dans des calques hors-écran (arrière = fond + coussin ; avant = paroi avant), puis recopiés à chaque image.
  // Le chien est dessiné ENTRE les deux : la paroi avant cache ses pattes → il est « dans » le panier.
  var _layers = {}, _layerCount = 0;
  function bGeom(spec, P) {
    var W = (spec.kind === 'wicker' ? 200 : spec.kind === 'plush' ? 196 : 192) * P, wall = spec.wall * P, depth = (spec.kind === 'wicker' ? 20 : 19) * P;
    return { W: W, wall: wall, depth: depth, L: -W / 2, R: W / 2, lift: spec.lift * P };
  }
  function layerCanvas(ctx, key, g, draw) {
    if (typeof document === 'undefined') return null;
    var r = Math.max(1, ctx.getTransform ? ctx.getTransform().a : 1), k = key + '@' + r.toFixed(2), c = _layers[k];
    if (!c) {
      if (_layerCount > 40) { _layers = {}; _layerCount = 0; }
      var pad = 16, w = g.W + pad * 2, h = g.wall + g.depth * 1.6 + pad * 2;
      c = document.createElement('canvas'); c.width = Math.ceil(w * r); c.height = Math.ceil(h * r);
      var x = c.getContext('2d'); x.scale(r, r); x.translate(w / 2, h - pad); draw(x);
      c._w = w; c._h = h; c._ox = w / 2; c._oy = h - pad; _layers[k] = c; _layerCount++;
    }
    return c;
  }
  function paintLayer(ctx, key, b, g, draw) {
    var c = layerCanvas(ctx, key, g, draw);
    if (c) ctx.drawImage(c, b.x - c._ox, FLOOR_TMP - c._oy, c._w, c._h);
    else { ctx.save(); ctx.translate(b.x, FLOOR_TMP); draw(ctx); ctx.restore(); }
  }
  var FLOOR_TMP = 0;
  function curls(x, n, seed, x0, y0, x1, y1, size, cLight, cDark, rim) {          // petites boucles de bouclette / poils de peluche
    x.lineCap = 'round';
    for (var k = 0; k < n; k++) {
      var px = x0 + hash(k * 1.7 + seed) * (x1 - x0), py = y0 + hash(k * 2.9 + seed + 3) * (y1 - y0), a = hash(k * 4.1 + seed) * TAU, r = size * (0.6 + hash(k + seed) * 0.8);
      x.strokeStyle = hash(k * 6.1 + seed) > 0.5 ? cLight : cDark; x.lineWidth = Math.max(0.5, size * 0.38);
      x.beginPath(); x.arc(px, py, r, a, a + 4.2); x.stroke();
    }
  }
  function drawRect(spec, x, P, back) {
    var g = bGeom(spec, P), L = g.L, R = g.R, W = g.W, yfr = -g.wall, ybr = yfr - g.depth, kind = spec.kind, t = (kind === 'teddy' ? 11 : kind === 'plush' ? 9 : 8) * P;
    var cf = -g.lift + 1.2 * P, cb = -g.lift - g.depth * 0.82;                                 // bord avant / arrière du coussin
    var C = {
      linen: { wall: ['#d3bba5', '#c6ab94', '#ac8f76'], inner: '#b79d86', innerDark: '#9c826b', cush: ['#d6c0aa', '#c4a98f'], rim: ['#e0ccb8', '#c9ae96'], pipe: '#f6f2ea' },
      plush: { wall: ['#46464b', '#2f2f33', '#1d1d20'], inner: '#8e8e93', innerDark: '#6f6f75', cush: ['#b7b7bc', '#9a9aa0'], rim: ['#b4b4b9', '#8c8c92'], pipe: null },
      teddy: { wall: ['#dccab5', '#cdb9a2', '#ae9a83'], inner: '#bda78f', innerDark: '#a28d75', cush: ['#d6c4ad', '#c4b098'], rim: ['#e2d2bf', '#c5b098'], pipe: null }
    }[kind];
    if (back) {
      x.fillStyle = 'rgba(0,0,0,0.17)'; x.beginPath(); x.ellipse(0, 1.5 * P, W * 0.53, 4.6 * P, 0, 0, TAU); x.fill();           // ombre au sol
      // face intérieure de la paroi arrière
      var ig = x.createLinearGradient(0, ybr, 0, cb + 2 * P); ig.addColorStop(0, C.inner); ig.addColorStop(1, C.innerDark);
      x.fillStyle = ig; x.beginPath(); x.moveTo(L + 0.045 * W, ybr + t * 0.3); x.lineTo(R - 0.045 * W, ybr + t * 0.3); x.lineTo(R - 0.085 * W, cb + 1.5 * P); x.lineTo(L + 0.085 * W, cb + 1.5 * P); x.closePath(); x.fill();
      // parois latérales (faces intérieures)
      [-1, 1].forEach(function (sd) {
        var xo = sd * (W / 2 - 1 * P), xi = sd * (W / 2 - 0.1 * W);
        var sg = x.createLinearGradient(xo, 0, xi, 0); sg.addColorStop(0, C.innerDark); sg.addColorStop(1, C.inner); x.fillStyle = sg;
        x.beginPath(); x.moveTo(xo, yfr + t * 0.4); x.lineTo(xo * 0.985, ybr + t * 0.4); x.lineTo(xi * 0.93, cb); x.lineTo(sd * (W / 2 - 0.05 * W), cf - 1 * P); x.closePath(); x.fill();
      });
      // matelas / coussin
      var mg = x.createLinearGradient(0, cb, 0, cf); mg.addColorStop(0, C.cush[1]); mg.addColorStop(1, C.cush[0]);
      x.fillStyle = mg; rr(x, L + 0.06 * W, cb, W * 0.88, cf - cb, 5 * P); x.fill();
      if (kind === 'linen') {                                                                    // coussin plat posé dedans, couture + plis
        var cw = W * 0.64, cx0 = -cw / 2, cy0 = cb + 1.5 * P, ch = (cf - cb) - 1.5 * P;
        var pg = x.createLinearGradient(0, cy0, 0, cy0 + ch); pg.addColorStop(0, '#d9c5b0'); pg.addColorStop(1, '#c9ae96'); x.fillStyle = pg; rr(x, cx0, cy0, cw, ch, 6 * P); x.fill();
        x.strokeStyle = 'rgba(120,92,68,0.32)'; x.lineWidth = 1 * P; rr(x, cx0 + 2.4 * P, cy0 + 2.2 * P, cw - 4.8 * P, ch - 4.4 * P, 4.5 * P); x.stroke();
        x.fillStyle = 'rgba(255,255,255,0.18)'; x.beginPath(); x.ellipse(-cw * 0.15, cy0 + ch * 0.35, cw * 0.28, ch * 0.18, 0, 0, TAU); x.fill();
      } else if (kind === 'plush') {                                                             // 3 boudins longitudinaux
        for (var q = 0; q < 3; q++) {
          var yq = cb + (q + 0.55) * (cf - cb) / 3, hq = (cf - cb) / 3.1; var rg = x.createLinearGradient(0, yq - hq / 2, 0, yq + hq / 2); rg.addColorStop(0, '#c7c7cc'); rg.addColorStop(0.55, '#a4a4aa'); rg.addColorStop(1, '#84848a');
          x.fillStyle = rg; rr(x, L + 0.1 * W, yq - hq / 2, W * 0.8, hq, hq / 2); x.fill();
        }
        curls(x, 520, 7, L + 0.1 * W, cb, R - 0.1 * W, cf, 1.2 * P, 'rgba(235,235,240,0.45)', 'rgba(90,90,96,0.25)');
      } else {                                                                                   // bouclette : fond plat
        curls(x, 900, 11, L + 0.07 * W, cb, R - 0.07 * W, cf, 1.25 * P, 'rgba(240,230,216,0.5)', 'rgba(150,128,104,0.2)');
      }
      // boudins : fond (rebord arrière) et côtés
      var rimG = x.createLinearGradient(0, ybr - t / 2, 0, ybr + t / 2); rimG.addColorStop(0, C.rim[0]); rimG.addColorStop(1, C.rim[1]);
      x.lineCap = 'round'; x.strokeStyle = rimG; x.lineWidth = t; x.beginPath(); x.moveTo(L + 0.05 * W, ybr); x.lineTo(R - 0.05 * W, ybr); x.stroke();
      [-1, 1].forEach(function (sd) {
        var sg2 = x.createLinearGradient(sd * (W / 2 - t), 0, sd * (W / 2), 0); sg2.addColorStop(0, C.rim[0]); sg2.addColorStop(1, C.rim[1]);
        x.strokeStyle = sg2; x.lineWidth = t * 1.05; x.beginPath(); x.moveTo(sd * (W / 2 - t * 0.5), yfr); x.lineTo(sd * (W / 2 - t * 0.55), ybr); x.stroke();
      });
      if (kind === 'teddy') curls(x, 420, 21, L + 0.04 * W, ybr - t / 2, R - 0.04 * W, ybr + t / 2, 1.25 * P, 'rgba(244,236,224,0.5)', 'rgba(150,128,104,0.22)');
      if (C.pipe) { x.strokeStyle = C.pipe; x.lineWidth = 1.5 * P; x.beginPath(); x.moveTo(L + 0.045 * W, ybr - t / 2 + 0.6 * P); x.lineTo(R - 0.045 * W, ybr - t / 2 + 0.6 * P); x.stroke(); }
      return;
    }
    // ---------------- face avant (dessinée APRÈS le chien) ----------------
    var dip = (kind === 'teddy' ? 0 : 5.5) * P, top = function (u) { return yfr + dip * Math.exp(-Math.pow(u / (0.27 * W), 2)); };          // le bord avant plonge au milieu (entrée du chien)
    var n = 36, k2;
    function frontPath() {
      x.beginPath(); x.moveTo(L + 2 * P, top(L));
      for (k2 = 1; k2 <= n; k2++) { var u = L + 2 * P + (W - 4 * P) * k2 / n; x.lineTo(u, top(u)); }
      x.lineTo(R - 3.2 * P, -1.5 * P); x.quadraticCurveTo(0, 1.8 * P, L + 3.2 * P, -1.5 * P); x.closePath();
    }
    frontPath(); var wg = x.createLinearGradient(0, yfr, 0, 0); wg.addColorStop(0, C.wall[0]); wg.addColorStop(0.45, C.wall[1]); wg.addColorStop(1, C.wall[2]); x.fillStyle = wg; x.fill();
    x.save(); frontPath(); x.clip();
    var hg = x.createLinearGradient(L, 0, R, 0); hg.addColorStop(0, 'rgba(0,0,0,0.22)'); hg.addColorStop(0.12, 'rgba(0,0,0,0)'); hg.addColorStop(0.5, 'rgba(255,255,255,0.07)'); hg.addColorStop(0.88, 'rgba(0,0,0,0)'); hg.addColorStop(1, 'rgba(0,0,0,0.24)');
    x.fillStyle = hg; x.fillRect(L, yfr - 2, W, g.wall + 4);
    if (kind === 'linen') {                                                                      // trame du lin
      x.strokeStyle = 'rgba(120,92,68,0.10)'; x.lineWidth = 0.7 * P;
      for (k2 = 0; k2 < 46; k2++) { var yy = yfr + k2 * g.wall / 46; x.beginPath(); x.moveTo(L, yy); x.lineTo(R, yy + 0.4 * P); x.stroke(); }
      x.strokeStyle = 'rgba(255,255,255,0.07)'; for (k2 = 0; k2 < 90; k2++) { var xx = L + k2 * W / 90; x.beginPath(); x.moveTo(xx, yfr); x.lineTo(xx + 0.3 * P, 0); x.stroke(); }
    } else if (kind === 'plush') {                                                               // bas en tissu noir, haut peluche grise
      var split = yfr + g.wall * 0.46; x.fillStyle = '#2a2a2e'; x.fillRect(L, split, W, g.wall);
      var fg = x.createLinearGradient(0, yfr, 0, split); fg.addColorStop(0, '#b9b9be'); fg.addColorStop(1, '#8d8d93'); x.fillStyle = fg; x.fillRect(L, yfr - 3 * P, W, split - yfr + 3 * P);
      x.save(); x.beginPath(); x.rect(L, yfr - 4 * P, W, split - yfr + 4 * P); x.clip();
      curls(x, 700, 5, L, yfr - 2 * P, R, split, 1.2 * P, 'rgba(232,232,238,0.5)', 'rgba(70,70,76,0.28)'); x.restore();
      x.strokeStyle = 'rgba(255,255,255,0.05)'; x.lineWidth = 0.7 * P; for (k2 = 0; k2 < 40; k2++) { var xs = L + hash(k2 * 3.1) * W; x.beginPath(); x.moveTo(xs, split + 3 * P); x.lineTo(xs + 0.4 * P, 0); x.stroke(); }
      x.strokeStyle = 'rgba(0,0,0,0.5)'; x.lineWidth = 1 * P; x.beginPath(); x.moveTo(L, split + 0.5 * P); x.lineTo(R, split + 0.5 * P); x.stroke();
    } else {                                                                                     // bouclette
      curls(x, 2600, 31, L, yfr - 2 * P, R, 0, 1.3 * P, 'rgba(243,234,221,0.5)', 'rgba(139,117,92,0.22)');
    }
    x.restore();
    // boudin du rebord avant
    var rg2 = x.createLinearGradient(0, yfr - t, 0, yfr + t); rg2.addColorStop(0, C.rim[0]); rg2.addColorStop(1, C.rim[1]);
    x.lineCap = 'round'; x.lineJoin = 'round'; x.strokeStyle = rg2; x.lineWidth = t;
    x.beginPath(); x.moveTo(L + t * 0.55, top(L) - t * 0.05); for (k2 = 1; k2 <= n; k2++) { var u2 = L + t * 0.55 + (W - t * 1.1) * k2 / n; x.lineTo(u2, top(u2) - t * 0.05); } x.stroke();
    x.strokeStyle = 'rgba(255,255,255,0.28)'; x.lineWidth = 1.2 * P; x.beginPath(); x.moveTo(L + t, top(L) - t * 0.32); for (k2 = 1; k2 <= n; k2++) { var u3 = L + t + (W - t * 2) * k2 / n; x.lineTo(u3, top(u3) - t * 0.32); } x.stroke();
    if (kind === 'teddy') {
      curls(x, 700, 41, L + t, yfr - t * 0.5, R - t, yfr + t * 0.5, 1.25 * P, 'rgba(246,238,226,0.55)', 'rgba(139,117,92,0.25)');
      x.fillStyle = '#b3865a'; rr(x, R - 30 * P, yfr + 8 * P, 13 * P, 6.5 * P, 1.2 * P); x.fill(); x.strokeStyle = 'rgba(70,40,15,0.6)'; x.lineWidth = 0.7 * P; x.setLineDash([1.4 * P, 1 * P]); rr(x, R - 29.2 * P, yfr + 8.8 * P, 11.4 * P, 4.9 * P, 1 * P); x.stroke(); x.setLineDash([]);
    }
    if (C.pipe) {                                                                                // liseré blanc : rebord et côtés
      x.strokeStyle = C.pipe; x.lineWidth = 1.7 * P; x.beginPath(); x.moveTo(L + 2 * P, top(L) - t * 0.5); for (k2 = 1; k2 <= n; k2++) { var u4 = L + 2 * P + (W - 4 * P) * k2 / n; x.lineTo(u4, top(u4) - t * 0.5); } x.stroke();
      x.beginPath(); x.moveTo(L + 3 * P, top(L) + t * 0.4); x.lineTo(L + 3.4 * P, -2 * P); x.moveTo(R - 3 * P, top(R) + t * 0.4); x.lineTo(R - 3.4 * P, -2 * P); x.stroke();
    }
  }
  function drawWicker(spec, x, P, back) {
    var g = bGeom(spec, P), W = g.W, rx = W / 2, ry = g.depth * 0.62, yfr = -g.wall, cyr = yfr - ry, rx2 = rx * 0.9, cf = -g.lift + 1 * P;
    if (back) {
      x.fillStyle = 'rgba(0,0,0,0.17)'; x.beginPath(); x.ellipse(0, 1.5 * P, rx * 1.03, 5 * P, 0, 0, TAU); x.fill();
      // intérieur : paroi arrière en osier
      var bg2 = x.createLinearGradient(0, cyr - ry, 0, cyr + ry); bg2.addColorStop(0, '#9a6e40'); bg2.addColorStop(1, '#b98a58');
      x.fillStyle = bg2; x.beginPath(); x.ellipse(0, cyr, rx, ry, 0, 0, TAU); x.fill();
      x.strokeStyle = 'rgba(70,40,15,0.35)'; x.lineWidth = 0.9 * P; for (var q = 0; q < 26; q++) { var ang = Math.PI + q / 25 * Math.PI; x.beginPath(); x.moveTo(Math.cos(ang) * rx * 0.97, cyr + Math.sin(ang) * ry * 0.97); x.lineTo(Math.cos(ang) * rx * 0.9, cyr + Math.sin(ang) * ry * 0.4); x.stroke(); }
      // coussin gris foncé, bordé, avec petit oreiller central
      var cg = x.createLinearGradient(0, cf - ry * 1.4, 0, cf + 2 * P); cg.addColorStop(0, '#585653'); cg.addColorStop(1, '#6e6c69');
      x.fillStyle = cg; x.beginPath(); x.ellipse(0, cf - ry * 0.55, rx * 0.93, ry * 1.02, 0, 0, TAU); x.fill();
      var og = x.createRadialGradient(-rx * 0.15, cf - ry * 0.9, 2 * P, 0, cf - ry * 0.55, rx * 0.7); og.addColorStop(0, '#76736f'); og.addColorStop(1, '#4b4946');
      x.fillStyle = og; x.beginPath(); x.ellipse(0, cf - ry * 0.5, rx * 0.66, ry * 0.7, 0, 0, TAU); x.fill();
      x.strokeStyle = 'rgba(0,0,0,0.28)'; x.lineWidth = 1 * P; x.beginPath(); x.ellipse(0, cf - ry * 0.5, rx * 0.55, ry * 0.56, 0, 0, TAU); x.stroke();
      curls(x, 160, 3, -rx * 0.8, cf - ry * 1.4, rx * 0.8, cf, 1.3 * P, 'rgba(160,157,152,0.4)', 'rgba(30,29,28,0.3)');
      // rebord arrière tressé
      x.lineCap = 'round'; x.lineWidth = 6.5 * P; var rg = x.createLinearGradient(0, cyr - ry, 0, cyr + ry); rg.addColorStop(0, '#d9b384'); rg.addColorStop(1, '#a87a48'); x.strokeStyle = rg;
      x.beginPath(); x.ellipse(0, cyr, rx, ry, 0, Math.PI, TAU); x.stroke();
      return;
    }
    // face avant en osier tressé
    var dip = 6 * P, notch = function (a) { return Math.exp(-Math.pow((a - Math.PI / 2) / 0.3, 2)); };        // encoche d'entrée devant
    function bodyP() {
      x.beginPath(); var k;
      for (k = 0; k <= 40; k++) { var a = Math.PI * k / 40; var px = rx * Math.cos(a - 0) * -1 + 0, py = cyr + ry * Math.sin(a) + dip * notch(a); if (k === 0) x.moveTo(-rx, cyr); x.lineTo(-Math.cos(a) * rx, py); }
      x.bezierCurveTo(rx, cyr + g.wall * 0.5, rx2 + 2 * P, -g.wall * 0.2, rx2 - 3 * P, -2 * P);
      x.quadraticCurveTo(0, 2 * P + ry * 0.55, -rx2 + 3 * P, -2 * P);
      x.bezierCurveTo(-rx2 - 2 * P, -g.wall * 0.2, -rx, cyr + g.wall * 0.5, -rx, cyr); x.closePath();
    }
    bodyP(); var wg = x.createLinearGradient(-rx, 0, rx, 0); wg.addColorStop(0, '#9c6f40'); wg.addColorStop(0.2, '#d4a874'); wg.addColorStop(0.55, '#c99a64'); wg.addColorStop(1, '#8f6538'); x.fillStyle = wg; x.fill();
    x.save(); bodyP(); x.clip();
    var rows = 6, k3, cols;
    for (k3 = 0; k3 < rows; k3++) {                                                              // rangs de tressage : lattes verticales + brins horizontaux alternés
      var yy = cyr + ry * 0.7 + (g.wall * 0.95) * (k3 + 0.5) / rows; var rh = g.wall * 0.95 / rows; cols = 24;
      for (var c = 0; c < cols; c++) {
        var xx = -rx + (c + (k3 % 2) * 0.5) * (2 * rx / cols), ww = 2 * rx / cols * 0.9, over = (c + k3) % 2 === 0;
        var sg = x.createLinearGradient(0, yy - rh / 2, 0, yy + rh / 2); sg.addColorStop(0, over ? '#e6c18f' : '#b98c58'); sg.addColorStop(1, over ? '#b48650' : '#8e6437');
        x.fillStyle = sg; rr(x, xx, yy - rh / 2 + 0.4 * P, ww, rh - 0.8 * P, 1.2 * P); x.fill();
      }
    }
    x.fillStyle = 'rgba(0,0,0,0.16)'; var shade = x.createLinearGradient(0, -g.wall, 0, 0); shade.addColorStop(0, 'rgba(0,0,0,0)'); shade.addColorStop(1, 'rgba(0,0,0,0.25)'); x.fillStyle = shade; x.fillRect(-rx, -g.wall - 4, W, g.wall + 8);
    x.restore();
    // rebord : tresse torsadée
    x.lineCap = 'round'; x.lineWidth = 6.5 * P; var rg2 = x.createLinearGradient(0, cyr, 0, cyr + ry); rg2.addColorStop(0, '#e2bd8c'); rg2.addColorStop(1, '#b8895a'); x.strokeStyle = rg2;
    x.beginPath(); for (var a2 = 0; a2 <= 40; a2++) { var an = Math.PI * a2 / 40, ex = -Math.cos(an) * rx, ey = cyr + Math.sin(an) * ry + dip * notch(an); if (a2 === 0) x.moveTo(ex, ey); else x.lineTo(ex, ey); } x.stroke();
    x.strokeStyle = 'rgba(80,45,15,0.45)'; x.lineWidth = 0.9 * P; for (var a3 = 0; a3 < 64; a3++) { var an3 = Math.PI * (a3 + 0.5) / 64, ex3 = -Math.cos(an3) * rx, ey3 = cyr + Math.sin(an3) * ry + dip * notch(an3); x.beginPath(); x.moveTo(ex3 - 1.4 * P, ey3 - 2.6 * P); x.lineTo(ex3 + 1.4 * P, ey3 + 2.6 * P); x.stroke(); }
  }
  function basketLayer(ctx, b, spec, P, floorY, back) {
    FLOOR_TMP = floorY; var g = bGeom(spec, P), key = spec.id + (back ? 'B' : 'F') + P.toFixed(3);
    paintLayer(ctx, key, b, g, function (x) { (spec.kind === 'wicker' ? drawWicker : drawRect)(spec, x, P, back); });
  }
  function drawBasketBack(ctx, b, spec, P, floorY) { basketLayer(ctx, b, spec, P, floorY, true); }
  function drawBasketFront(ctx, b, spec, P, floorY) { basketLayer(ctx, b, spec, P, floorY, false); }

  function pawPrint(ctx, x, y, s, color) {
    ctx.fillStyle = color; ctx.beginPath(); ctx.ellipse(x, y + 2.3 * s, 3.5 * s, 2.9 * s, 0, 0, TAU); ctx.fill();
    [[-3.9, -1.1, -0.35], [-1.4, -3.5, -0.1], [1.4, -3.5, 0.1], [3.9, -1.1, 0.35]].forEach(function (t) { ctx.beginPath(); ctx.ellipse(x + t[0] * s, y + t[1] * s, 1.25 * s, 1.7 * s, t[2], 0, TAU); ctx.fill(); });
  }

  /** Double gamelle (croquettes à gauche, eau à droite), même modèle ; vue de côté légèrement plongeante. Vides tant qu'on ne les remplit pas. */
  function drawBowl(ctx, bw, specF, specW, P, floorY, t) {
    var u = brainMod.BOWL_UNITS, cup = u.cup * P, w = 34 * P, h = 14 * P, i, k, spec;
    for (i = 0; i < 2; i++) {
      spec = i ? specW : specF;
      var cx = bw.x + (i ? cup : -cup), baseY = floorY - (spec.mat ? 4.4 : 0.6) * P, top = baseY - h, rx = w / 2, ry = 3.7 * P, bx = rx * 0.8;
      if (spec.mat) {                                              // tapis en silicone sous la gamelle (modèle inox)
        var mw = w * 1.3, mh = 5.2 * P;
        ctx.fillStyle = 'rgba(0,0,0,0.18)'; rr(ctx, cx - mw / 2 + 1, floorY - mh + 2, mw, mh, 2.4 * P); ctx.fill();
        var mg = ctx.createLinearGradient(0, floorY - mh, 0, floorY); mg.addColorStop(0, '#b3bac3'); mg.addColorStop(1, spec.mat);
        ctx.fillStyle = mg; rr(ctx, cx - mw / 2, floorY - mh, mw, mh, 2.4 * P); ctx.fill();
        ctx.fillStyle = 'rgba(255,255,255,0.35)'; for (k = 0; k < 4; k++) { ctx.beginPath(); ctx.arc(cx - mw / 2 + mw * (k + 0.5) / 4, floorY - mh * 0.55, 1.1 * P, 0, TAU); ctx.fill(); }
      }
      ctx.save();
      // ombre portée de la gamelle
      ctx.fillStyle = 'rgba(0,0,0,0.12)'; ctx.beginPath(); ctx.ellipse(cx + 2 * P, baseY + 0.5, rx * 0.95, 2.4 * P, 0, 0, TAU); ctx.fill();
      // intérieur (paroi du fond)
      ctx.beginPath(); ctx.ellipse(cx, top, rx, ry, 0, 0, TAU);
      var ig = ctx.createLinearGradient(0, top - ry, 0, top + ry); ig.addColorStop(0, mixc(spec.inner, '#000000', 0.25)); ig.addColorStop(1, spec.inner); ctx.fillStyle = ig; ctx.fill();
      ctx.strokeStyle = spec.rim; ctx.lineWidth = 1.5 * P; ctx.beginPath(); ctx.ellipse(cx, top, rx, ry, 0, Math.PI, TAU); ctx.stroke();       // bord arrière
      if (i === 0) {
        // ---- croquettes : monticule ----
        var lv = clamp(bw.food, 0, 1);
        if (lv > 0.005) {
          var ph = (lv < 0.12 ? lv * 20 * 0.25 : 0.25 * 2.4 + (lv - 0.12) * 8.6) * P, yb = top + ry * (0.95 - Math.min(1, lv * 5) * 0.55);
          ctx.beginPath(); ctx.moveTo(cx - rx * 0.9, top + ry * 0.35); ctx.quadraticCurveTo(cx - rx * 0.55, top - ph * 1.05, cx, top - ph); ctx.quadraticCurveTo(cx + rx * 0.55, top - ph * 1.05, cx + rx * 0.9, top + ry * 0.35);
          ctx.quadraticCurveTo(cx, yb + ry * 0.9, cx - rx * 0.9, top + ry * 0.35); ctx.closePath();
          var kg = ctx.createLinearGradient(0, top - ph, 0, top + ry); kg.addColorStop(0, '#b27a44'); kg.addColorStop(1, '#6e4525'); ctx.fillStyle = kg; ctx.fill();
          var n = Math.round(8 + lv * 34);
          for (k = 0; k < n; k++) {
            var a = hash(k * 3.7 + 1), b2 = hash(k * 5.3 + 2), nx = (a - 0.5) * 1.7, kx = cx + nx * rx * 0.92, edge = 1 - nx * nx * 1.05;
            var ky = top + ry * 0.45 - b2 * (ph + ry * 0.5) * Math.max(0.12, edge), kr = (1.7 + hash(k + 9) * 0.9) * P;
            var kc = hash(k + 4) > 0.5 ? ['#d9a05c', '#a8692f'] : ['#c0824a', '#8a5226'];
            var kgx = ctx.createRadialGradient(kx - kr * 0.3, ky - kr * 0.35, kr * 0.1, kx, ky, kr * 1.15); kgx.addColorStop(0, kc[0]); kgx.addColorStop(1, kc[1]);
            ctx.fillStyle = kgx; ctx.beginPath(); ctx.ellipse(kx, ky, kr * 1.15, kr * 0.95, hash(k) * 3, 0, TAU); ctx.fill();
          }
        }
      } else {
        // ---- eau ----
        var wl = clamp(bw.water, 0, 1);
        if (wl > 0.005) {
          var sy = top + ry * (0.78 - 0.68 * wl), sr = rx * (0.72 + 0.17 * wl), sry = ry * (0.5 + 0.38 * wl);
          ctx.beginPath(); ctx.ellipse(cx, sy, sr, sry, 0, 0, TAU);
          var wg = ctx.createLinearGradient(cx - sr, sy - sry, cx + sr, sy + sry); wg.addColorStop(0, '#9ddcf8'); wg.addColorStop(1, '#4aa6de'); ctx.fillStyle = wg; ctx.fill();
          ctx.strokeStyle = 'rgba(255,255,255,0.7)'; ctx.lineWidth = 0.9 * P; ctx.beginPath(); ctx.ellipse(cx - sr * 0.15, sy - sry * 0.1, sr * (0.5 + 0.06 * Math.sin(t * 2)), sry * 0.5, 0, 3.5, 5.9); ctx.stroke();
          ctx.fillStyle = 'rgba(255,255,255,0.55)'; ctx.beginPath(); ctx.ellipse(cx - sr * 0.35, sy - sry * 0.25, sr * 0.22, sry * 0.2, -0.2, 0, TAU); ctx.fill();
        }
      }
      // ---- paroi avant ----
      var fp = function () { ctx.beginPath(); ctx.moveTo(cx - rx, top); ctx.bezierCurveTo(cx - rx * 0.97, top + h * 0.45, cx - bx * 1.04, baseY - h * 0.25, cx - bx, baseY); ctx.quadraticCurveTo(cx, baseY + 1.6 * P, cx + bx, baseY); ctx.bezierCurveTo(cx + bx * 1.04, baseY - h * 0.25, cx + rx * 0.97, top + h * 0.45, cx + rx, top); ctx.ellipse(cx, top, rx, ry, 0, 0, Math.PI); ctx.closePath(); };
      fp(); var bg = ctx.createLinearGradient(cx - rx, 0, cx + rx, 0);
      if (spec.kind === 'steel') { bg.addColorStop(0, '#8b94a0'); bg.addColorStop(0.18, '#f6f8fb'); bg.addColorStop(0.4, '#c9d0d9'); bg.addColorStop(0.62, '#eef1f5'); bg.addColorStop(0.85, '#aab2bd'); bg.addColorStop(1, '#7d8692'); }
      else { bg.addColorStop(0, spec.body[2]); bg.addColorStop(0.22, spec.body[0]); bg.addColorStop(0.55, spec.body[1]); bg.addColorStop(1, spec.body[2]); }
      ctx.fillStyle = bg; ctx.fill();
      ctx.save(); fp(); ctx.clip();
      if (spec.kind === 'glossy') { ctx.fillStyle = 'rgba(255,255,255,0.32)'; ctx.beginPath(); ctx.moveTo(cx - rx * 0.78, top + ry * 0.7); ctx.quadraticCurveTo(cx - rx * 0.52, top + h * 0.5, cx - bx * 0.62, baseY - h * 0.15); ctx.lineTo(cx - bx * 0.4, baseY - h * 0.15); ctx.quadraticCurveTo(cx - rx * 0.36, top + h * 0.5, cx - rx * 0.58, top + ry * 0.7); ctx.closePath(); ctx.fill(); }
      if (spec.kind === 'plastic') { ctx.fillStyle = 'rgba(255,255,255,0.22)'; ctx.beginPath(); ctx.ellipse(cx - rx * 0.55, top + h * 0.45, rx * 0.1, h * 0.28, 0.12, 0, TAU); ctx.fill(); }
      var shade = ctx.createLinearGradient(0, top, 0, baseY); shade.addColorStop(0, 'rgba(0,0,0,0)'); shade.addColorStop(1, 'rgba(0,0,0,0.2)'); ctx.fillStyle = shade; ctx.fillRect(cx - rx, top, w, h + 2);
      if (spec.paw) {                                             // empreinte de patte
        var py = top + h * 0.52, ps = 1.05 * P;
        if (spec.kind === 'ceramic') { pawPrint(ctx, cx + 0.5 * P, py + 0.7 * P, ps, 'rgba(60,110,160,0.35)'); pawPrint(ctx, cx, py, ps, spec.paw); }
        else if (spec.kind === 'glossy') { pawPrint(ctx, cx, py, ps, spec.paw); }
        else pawPrint(ctx, cx, py, ps, spec.paw);
      }
      ctx.restore();
      if (spec.kind === 'steel') { ctx.fillStyle = '#26262b'; rr(ctx, cx - bx * 1.12, baseY - 2.9 * P, bx * 2.24, 3.5 * P, 1.6 * P); ctx.fill(); ctx.fillStyle = 'rgba(255,255,255,0.25)'; ctx.fillRect(cx - bx * 1.0, baseY - 2.6 * P, bx * 0.9, 0.7 * P); }
      // bord avant
      ctx.lineCap = 'round'; ctx.strokeStyle = spec.rim; ctx.lineWidth = (spec.kind === 'plastic' && spec.id === 'orange' ? 2.8 : 1.9) * P; ctx.beginPath(); ctx.ellipse(cx, top, rx, ry, 0, 0.03, Math.PI - 0.03); ctx.stroke();
      ctx.strokeStyle = 'rgba(255,255,255,0.55)'; ctx.lineWidth = 0.8 * P; ctx.beginPath(); ctx.ellipse(cx, top - 0.5 * P, rx, ry, 0, 0.35, Math.PI - 0.5); ctx.stroke();
      ctx.restore();
    }
  }
  function mixc(a, b, t) { function p(h) { h = h.replace('#', ''); return [parseInt(h.substr(0, 2), 16), parseInt(h.substr(2, 2), 16), parseInt(h.substr(4, 2), 16)]; } var x = p(a), y = p(b); return 'rgb(' + Math.round(x[0] + (y[0] - x[0]) * t) + ',' + Math.round(x[1] + (y[1] - x[1]) * t) + ',' + Math.round(x[2] + (y[2] - x[2]) * t) + ')'; }

  function drawKibble(ctx, k, P) {
    ctx.save(); ctx.translate(k.x, k.y); ctx.rotate(k.rot);
    if (k.liquid) { ctx.fillStyle = 'rgba(112,190,240,0.92)'; ctx.beginPath(); ctx.ellipse(0, 0, 1.5 * P, 3.8 * P, 0, 0, TAU); ctx.fill(); ctx.fillStyle = 'rgba(255,255,255,0.7)'; ctx.beginPath(); ctx.ellipse(-0.4 * P, -1 * P, 0.4 * P, 1.2 * P, 0, 0, TAU); ctx.fill(); }
    else if (k.treat) {                                              // biscuit en forme d'os
      var s = P * 1.1; ctx.fillStyle = '#e4bd7c'; ctx.strokeStyle = '#b98a4a'; ctx.lineWidth = 1;
      rr(ctx, -9 * s, -2.8 * s, 18 * s, 5.6 * s, 2.6 * s); ctx.fill(); ctx.stroke();
      [[-9, -3], [-9, 3], [9, -3], [9, 3]].forEach(function (c) { ctx.beginPath(); ctx.arc(c[0] * s, c[1] * s, 3.2 * s, 0, TAU); ctx.fill(); ctx.stroke(); });
      ctx.fillStyle = '#e4bd7c'; rr(ctx, -9 * s, -2.4 * s, 18 * s, 4.8 * s, 2); ctx.fill();
    } else { ctx.fillStyle = k.tone > 0.5 ? '#c88a4a' : '#9a5f2d'; ctx.beginPath(); ctx.ellipse(0, 0, 2.6 * P, 1.9 * P, 0, 0, TAU); ctx.fill(); }
    ctx.restore();
  }

  function sphere(ctx, r, c0, c1, c2) {
    var g = ctx.createRadialGradient(-r * 0.38, -r * 0.42, r * 0.08, 0, 0, r * 1.05); g.addColorStop(0, c0); g.addColorStop(0.55, c1); g.addColorStop(1, c2);
    ctx.fillStyle = g; ctx.beginPath(); ctx.arc(0, 0, r, 0, TAU); ctx.fill();
  }
  function boneShape(ctx, hl, sh, kn) {                          // os : tige + 2 × 2 bosses
    ctx.beginPath(); ctx.moveTo(-hl + kn, -sh);
    ctx.lineTo(hl - kn, -sh); ctx.arc(hl - kn * 0.2, -sh - kn * 0.55, kn * 0.95, Math.PI * 0.62, Math.PI * 1.9, true);
    ctx.arc(hl + kn * 0.1, 0, kn * 0.55, -Math.PI * 0.45, Math.PI * 0.45, false); ctx.arc(hl - kn * 0.2, sh + kn * 0.55, kn * 0.95, -Math.PI * 1.9, -Math.PI * 0.62, true);
    ctx.lineTo(-hl + kn, sh); ctx.arc(-hl + kn * 0.2, sh + kn * 0.55, kn * 0.95, Math.PI * 0.38, Math.PI * 1.38, true);
    ctx.arc(-hl - kn * 0.1, 0, kn * 0.55, Math.PI * 0.55, Math.PI * 1.45, false); ctx.arc(-hl + kn * 0.2, -sh - kn * 0.55, kn * 0.95, -Math.PI * 1.38, -Math.PI * 0.38, true);
    ctx.closePath();
  }
  function drawToy(ctx, t, P) {
    ctx.save(); ctx.translate(t.x, t.y); ctx.rotate(t.rot || 0); var s = P, r = (brainMod.TOY_UNITS[t.kind] || brainMod.TOY_UNITS.tennis).r * s, k, a;
    if (t.kind === 'tennis') {                                   // balle orange, coutures blanches
      sphere(ctx, r, '#ffd25a', '#fba51e', '#e07f10');
      ctx.save(); ctx.beginPath(); ctx.arc(0, 0, r, 0, TAU); ctx.clip(); ctx.strokeStyle = 'rgba(255,255,255,0.92)'; ctx.lineWidth = r * 0.2; ctx.lineCap = 'round';
      ctx.beginPath(); ctx.arc(-r * 1.25, 0, r * 1.05, -0.95, 0.95); ctx.stroke(); ctx.beginPath(); ctx.arc(r * 1.25, 0, r * 1.05, Math.PI - 0.95, Math.PI + 0.95); ctx.stroke(); ctx.restore();
    } else if (t.kind === 'spiky') {                             // balle jaune à picots
      ctx.fillStyle = '#f2a21c'; for (k = 0; k < 11; k++) { a = k / 11 * TAU + 0.2; ctx.save(); ctx.rotate(a); ctx.beginPath(); ctx.moveTo(r * 0.78, -r * 0.2); ctx.lineTo(r * 1.34, 0); ctx.lineTo(r * 0.78, r * 0.2); ctx.closePath(); ctx.fill(); ctx.restore(); }
      sphere(ctx, r, '#ffe27a', '#fbc22a', '#e69a12');
      ctx.fillStyle = 'rgba(214,128,10,0.55)'; for (k = 0; k < 7; k++) { a = k / 7 * TAU + 0.9; ctx.beginPath(); ctx.arc(Math.cos(a) * r * 0.55, Math.sin(a) * r * 0.55, r * 0.13, 0, TAU); ctx.fill(); }
    } else if (t.kind === 'yarn') {                              // pelote bleue + fil
      ctx.strokeStyle = '#2f7fd0'; ctx.lineWidth = r * 0.16; ctx.lineCap = 'round'; ctx.beginPath(); ctx.moveTo(-r * 0.7, r * 0.75); ctx.bezierCurveTo(-r * 1.6, r * 1.4, -r * 2.0, r * 0.7, -r * 2.5, r * 1.25); ctx.stroke();
      sphere(ctx, r, '#5eb0f5', '#2a82da', '#1859a8');
      ctx.save(); ctx.beginPath(); ctx.arc(0, 0, r, 0, TAU); ctx.clip(); ctx.lineWidth = r * 0.12; ctx.lineCap = 'round';
      for (k = -3; k <= 3; k++) { ctx.strokeStyle = k % 2 ? 'rgba(20,70,150,0.55)' : 'rgba(150,210,255,0.55)'; ctx.beginPath(); ctx.ellipse(0, 0, r * (1.05 - Math.abs(k) * 0.05), r * (0.22 + Math.abs(k) * 0.2), 0.6 + k * 0.12, 0, TAU); ctx.stroke(); }
      ctx.restore();
    } else if (t.kind === 'soccer') {                            // balle rouge texturée à pastilles blanches
      sphere(ctx, r, '#f2503f', '#d6261c', '#98120d');
      ctx.save(); ctx.beginPath(); ctx.arc(0, 0, r, 0, TAU); ctx.clip(); ctx.strokeStyle = 'rgba(90,10,8,0.45)'; ctx.lineWidth = Math.max(0.8, r * 0.08);
      ctx.beginPath(); ctx.moveTo(-r, -r * 0.15); ctx.lineTo(-r * 0.3, -r * 0.1); ctx.lineTo(0, -r * 0.55); ctx.lineTo(r * 0.55, -r * 0.2); ctx.lineTo(r, -r * 0.3); ctx.moveTo(-r * 0.3, -r * 0.1); ctx.lineTo(-r * 0.45, r * 0.5); ctx.lineTo(r * 0.1, r * 0.7); ctx.lineTo(r * 0.55, r * 0.35); ctx.lineTo(r * 0.55, -r * 0.2); ctx.moveTo(0, -r * 0.55); ctx.lineTo(0, -r); ctx.stroke();
      ctx.fillStyle = 'rgba(255,255,255,0.92)'; for (k = 0; k < 9; k++) { a = hash(k * 2.1 + 3) * TAU; var rr0 = Math.sqrt(hash(k * 1.3 + 7)) * r * 0.85; ctx.beginPath(); ctx.arc(Math.cos(a) * rr0, Math.sin(a) * rr0, r * (0.07 + hash(k) * 0.07), 0, TAU); ctx.fill(); }
      ctx.restore();
    } else if (t.kind === 'redball') {                           // balle rouge lisse brillante
      sphere(ctx, r, '#ff5b4c', '#e02a22', '#a8130f');
      ctx.fillStyle = 'rgba(255,255,255,0.85)'; ctx.beginPath(); ctx.ellipse(-r * 0.36, -r * 0.42, r * 0.17, r * 0.1, -0.6, 0, TAU); ctx.fill();
    } else if (t.kind === 'bone' || t.kind === 'whitebone') {
      var hl = 7.6 * s, sh = 2.5 * s, kn = 2.7 * s, white = t.kind === 'whitebone';
      boneShape(ctx, hl, sh, kn);
      var bg = ctx.createLinearGradient(0, -sh - kn, 0, sh + kn);
      if (white) { bg.addColorStop(0, '#ffffff'); bg.addColorStop(0.6, '#eef0f6'); bg.addColorStop(1, '#c9cedb'); } else { bg.addColorStop(0, '#e3be84'); bg.addColorStop(0.5, '#cba167'); bg.addColorStop(1, '#a87c46'); }
      ctx.fillStyle = bg; ctx.fill(); ctx.lineWidth = Math.max(0.8, 0.5 * s); ctx.strokeStyle = white ? 'rgba(120,130,160,0.45)' : 'rgba(110,70,30,0.55)'; ctx.stroke();
      if (!white) { ctx.save(); boneShape(ctx, hl, sh, kn); ctx.clip(); ctx.fillStyle = 'rgba(120,75,30,0.22)'; for (k = 0; k < 9; k++) { ctx.beginPath(); ctx.ellipse((hash(k * 1.7) - 0.5) * hl * 2, (hash(k * 2.9 + 1) - 0.5) * (sh + kn) * 1.6, (1 + hash(k) * 1.6) * s, (0.6 + hash(k + 2)) * s, hash(k) * 3, 0, TAU); ctx.fill(); } ctx.restore(); }
      ctx.fillStyle = white ? 'rgba(255,255,255,0.9)' : 'rgba(255,240,205,0.45)'; ctx.beginPath(); ctx.ellipse(-hl * 0.35, -sh * 0.55, hl * 0.4, sh * 0.28, 0, 0, TAU); ctx.fill();
    }
    ctx.restore();
  }

  function drawHeart(ctx, x, y, s, a, rot) {
    ctx.save(); ctx.translate(x, y); ctx.rotate(rot); ctx.scale(s, s); ctx.globalAlpha = a;
    ctx.beginPath(); ctx.moveTo(0, 4); ctx.bezierCurveTo(-9, -2, -5, -9, 0, -4); ctx.bezierCurveTo(5, -9, 9, -2, 0, 4); ctx.closePath();
    var g = ctx.createLinearGradient(0, -8, 0, 5); g.addColorStop(0, '#ff8aa5'); g.addColorStop(1, '#ec3f6d'); ctx.fillStyle = g; ctx.fill();
    ctx.restore();
  }
  function drawBubble(ctx, text, x, y, a, W) {
    ctx.save(); ctx.font = '600 14px -apple-system, "Segoe UI", system-ui, sans-serif'; ctx.textBaseline = 'middle';
    var tw = ctx.measureText(text).width, w = tw + 24, h = 30, bx = clamp(x - w / 2, 8, W - w - 8), by = y - h - 12;
    ctx.globalAlpha = a; ctx.shadowColor = 'rgba(0,0,0,0.18)'; ctx.shadowBlur = 8; ctx.shadowOffsetY = 2;
    ctx.fillStyle = '#fff'; rr(ctx, bx, by, w, h, 15); ctx.fill();
    ctx.shadowColor = 'transparent'; var tx = clamp(x, bx + 14, bx + w - 14);
    ctx.beginPath(); ctx.moveTo(tx - 6, by + h - 1); ctx.lineTo(tx, by + h + 8); ctx.lineTo(tx + 6, by + h - 1); ctx.closePath(); ctx.fill();
    ctx.fillStyle = '#2b2622'; ctx.fillText(text, bx + 12, by + h / 2 + 0.5);
    ctx.restore();
  }


  // ---------- main, cœurs, bulle de demande ------------------------------------------------------------------------------
  var fxImgs = null;
  function fxImages() {
    if (fxImgs) return fxImgs;
    var A = (typeof window !== 'undefined' && window.TT && window.TT.fxAssets) || null; if (!A || typeof Image === 'undefined') return null;
    function mk(o) { var im = new Image(); im.src = o.src; im.nw = o.w; im.nh = o.h; return im; }
    fxImgs = { hand: mk(A.hand), hearts: A.hearts.map(mk) }; return fxImgs;
  }
  function imgOk(im) { return im && im.complete && im.naturalWidth > 0; }
  function easeOut(t) { return 1 - Math.pow(1 - clamp(t, 0, 1), 3); }
  /** cœur : apparaît d'un coup (petit rebond), monte un peu, disparaît en fondu — vite. */
  function drawHeartSprite(ctx, p, P) {
    var k = p.life / p.max, im = fxImages(), pop = k < 0.16 ? lerp(0.35, 1.18, easeOut(k / 0.16)) : k < 0.28 ? lerp(1.18, 1, (k - 0.16) / 0.12) : 1;
    var a = k < 0.1 ? k / 0.1 : k < 0.62 ? 1 : (1 - k) / 0.38, w = p.size * P * pop, x = p.x + Math.sin(p.life * 5 + p.ph) * 3 * P, y = p.y;
    var hi = im && im.hearts[p.img]; ctx.save(); ctx.globalAlpha = clamp(a, 0, 1);
    if (imgOk(hi)) { var h = w * hi.nh / hi.nw; ctx.translate(x, y); ctx.rotate(Math.sin(p.life * 3 + p.ph) * 0.18 + p.tilt); ctx.drawImage(hi, -w / 2, -h / 2, w, h); }
    else { ctx.restore(); drawHeart(ctx, x, y, 1.1 * pop * p.size / 22, clamp(a, 0, 1), Math.sin(p.life * 3 + p.ph) * 0.3); return; }
    ctx.restore();
  }
  /** la main : double-clic = elle se pose sur la tête, caresse, puis se lève et part ; clic maintenu = elle suit le pointeur. */
  function drawHand(ctx, hand, geom, cursor, floorY, facing, W) {
    var im = fxImages(); if (!hand || !imgOk(im && im.hand) || !geom) return;
    var hs = Math.max(60, floorY - geom.headTop), w = clamp(hs * 0.62, 46, 190), sc = w / im.hand.nw, h = im.hand.nh * sc, f = facing || 1;
    var tx = geom.head.x, ty = geom.headTop + hs * 0.07, a = 1, rot = -1.73, u;
    if (hand.kind === 'follow') {
      var cu = cursor || { x: tx, y: ty }; u = hand.t; var k = Math.min(1, u / 0.18);
      tx = lerp(tx + hs * 0.35, clamp(cu.x, geom.head.x - hs * 0.7, geom.head.x + hs * 0.7), easeOut(k)); ty = lerp(ty - hs * 0.55, clamp(cu.y, geom.headTop - hs * 0.1, geom.headTop + hs * 0.6), easeOut(k)); a = k; rot += Math.sin(u * 9) * 0.07;
    } else if (hand.kind === 'leave') { u = clamp(hand.t / hand.dur, 0, 1); ty -= hs * 0.8 * easeOut(u); tx += hs * 0.25 * u; a = 1 - u; }
    else {
      u = clamp(hand.t / hand.dur, 0, 1); var yoff = 0, xoff = 0;
      if (u < 0.14) { var q = easeOut(u / 0.14); xoff = hs * 0.55 * (1 - q); yoff = -hs * 0.8 * (1 - q); a = Math.min(1, u / 0.07); }
      else if (u < 0.2) { yoff = hs * 0.025 * Math.sin((u - 0.14) / 0.06 * Math.PI); }
      else if (u < 0.62) { var q2 = (u - 0.2) / 0.42; xoff = Math.sin(q2 * Math.PI * 5) * hs * 0.11; yoff = Math.sin(q2 * Math.PI * 5 + 1.2) * hs * 0.02; rot += Math.sin(q2 * Math.PI * 5) * 0.06; }
      else { var q3 = easeOut((u - 0.62) / 0.38); yoff = -hs * 0.95 * q3; xoff = hs * 0.3 * q3; a = 1 - q3; rot -= 0.25 * q3; }
      tx += xoff; ty += yoff;
    }
    ctx.save(); ctx.globalAlpha = clamp(a, 0, 1); ctx.shadowColor = 'rgba(40,20,10,0.28)'; ctx.shadowBlur = 10 * (w / 120); ctx.shadowOffsetY = 4;
    ctx.translate(clamp(tx, 10, W - 10), ty); ctx.scale(f, 1); ctx.rotate(rot); ctx.drawImage(im.hand, -0.30 * w, -0.30 * h, w, h); ctx.restore();
  }
  /** bulle d'envie : icône de ce que veut le chien (croquettes, eau, caresse, jouet). */
  function drawAsk(ctx, ask, x, y, size, a, toyId, W) {
    var t = ask.t, pop = t < 0.25 ? lerp(0.3, 1.12, easeOut(t / 0.25)) : t < 0.4 ? lerp(1.12, 1, (t - 0.25) / 0.15) : 1;
    var pulse = 1 + 0.045 * Math.sin(t * 5), bob = Math.sin(t * 3.2) * size * 0.05, w = size, h = size, bx = clamp(x - w / 2, 6, W - w - 6), by = y - h - 14 - bob;
    ctx.save(); ctx.globalAlpha = a; ctx.translate(bx + w / 2, by + h); ctx.scale(pop * pulse, pop * pulse); ctx.translate(-w / 2, -h);
    ctx.shadowColor = 'rgba(0,0,0,0.2)'; ctx.shadowBlur = 10; ctx.shadowOffsetY = 3; ctx.fillStyle = '#fff'; rr(ctx, 0, 0, w, h, w * 0.3); ctx.fill();
    var tx = clamp(x - bx, w * 0.28, w * 0.72); ctx.beginPath(); ctx.moveTo(tx - 7, h - 1); ctx.lineTo(tx + 1, h + 11); ctx.lineTo(tx + 8, h - 1); ctx.closePath(); ctx.fill();
    ctx.shadowColor = 'transparent'; ctx.translate(w / 2, h / 2); var u = w / 60;
    if (ask.want === 'food') {
      ctx.fillStyle = '#9a5b2e'; [[-9, -6], [-2, -10], [6, -7], [-5, -2], [3, -3], [11, -2], [-12, -1]].forEach(function (c) { ctx.beginPath(); ctx.arc(c[0] * u, c[1] * u, 4.6 * u, 0, TAU); ctx.fill(); });
      ctx.fillStyle = '#b97a45'; [[-4, -7], [5, -10], [0, -4]].forEach(function (c) { ctx.beginPath(); ctx.arc(c[0] * u, c[1] * u, 3.6 * u, 0, TAU); ctx.fill(); });
      ctx.fillStyle = '#d9d2c8'; ctx.beginPath(); ctx.moveTo(-19 * u, 0); ctx.lineTo(19 * u, 0); ctx.lineTo(14 * u, 13 * u); ctx.quadraticCurveTo(0, 17 * u, -14 * u, 13 * u); ctx.closePath(); ctx.fill();
      ctx.fillStyle = '#b9b1a6'; ctx.fillRect(-17 * u, -1 * u, 34 * u, 3.5 * u);
    } else if (ask.want === 'water') {
      ctx.fillStyle = '#d9d2c8'; ctx.beginPath(); ctx.moveTo(-19 * u, 1 * u); ctx.lineTo(19 * u, 1 * u); ctx.lineTo(14 * u, 14 * u); ctx.quadraticCurveTo(0, 18 * u, -14 * u, 14 * u); ctx.closePath(); ctx.fill();
      ctx.fillStyle = '#4aa3f0'; ctx.beginPath(); ctx.ellipse(0, 1 * u, 17 * u, 4 * u, 0, 0, TAU); ctx.fill(); ctx.fillStyle = 'rgba(255,255,255,0.55)'; ctx.beginPath(); ctx.ellipse(-5 * u, 0, 6 * u, 1.4 * u, 0, 0, TAU); ctx.fill();
      ctx.fillStyle = '#4aa3f0'; ctx.beginPath(); ctx.moveTo(0, -17 * u); ctx.bezierCurveTo(-8 * u, -6 * u, -6 * u, -1 * u, 0, -1 * u); ctx.bezierCurveTo(6 * u, -1 * u, 8 * u, -6 * u, 0, -17 * u); ctx.fill();
    } else if (ask.want === 'pet') {
      var im = fxImages();
      if (imgOk(im && im.hand)) { var hw = 30 * u, hh = im.hand.nh / im.hand.nw * hw; ctx.save(); ctx.translate(-4 * u, 3 * u); ctx.rotate(-0.3 + Math.sin(t * 4) * 0.12); ctx.drawImage(im.hand, -hw * 0.5, -hh * 0.5, hw, hh); ctx.restore(); }
      var hi = im && im.hearts[0]; if (imgOk(hi)) { var hz = 15 * u; ctx.drawImage(hi, 4 * u, -19 * u, hz, hz * hi.nh / hi.nw); } else drawHeart(ctx, 11 * u, -12 * u, 1.3 * u, 1, 0);
    } else {
      if (/bone/.test(toyId || '')) {
        ctx.save(); ctx.rotate(-0.5); ctx.fillStyle = toyId === 'whitebone' ? '#f3efe6' : '#d9a96a'; ctx.strokeStyle = toyId === 'whitebone' ? '#cfc8b8' : '#b07c3c'; ctx.lineWidth = 1.5 * u;
        ctx.beginPath(); ctx.rect(-12 * u, -3.5 * u, 24 * u, 7 * u); ctx.fill(); [[-1, -1], [-1, 1], [1, -1], [1, 1]].forEach(function (c) { ctx.beginPath(); ctx.arc(c[0] * 13 * u, c[1] * 4.2 * u, 5 * u, 0, TAU); ctx.fill(); ctx.stroke(); }); ctx.restore();
      } else {
        var col = toyId === 'redball' || toyId === 'soccer' ? '#d93a3a' : toyId === 'spiky' ? '#3aa0d9' : '#c9df3e'; ctx.fillStyle = col; ctx.beginPath(); ctx.arc(0, 1 * u, 15 * u, 0, TAU); ctx.fill();
        ctx.strokeStyle = 'rgba(255,255,255,0.85)'; ctx.lineWidth = 2 * u; ctx.beginPath(); ctx.arc(-13 * u, 1 * u, 13 * u, -0.9, 0.9); ctx.stroke(); ctx.beginPath(); ctx.arc(13 * u, 1 * u, 13 * u, Math.PI - 0.9, Math.PI + 0.9); ctx.stroke();
      }
    }
    ctx.restore();
  }

  // ---------- scène -----------------------------------------------------------------------------------------------
  function create(opts) {
    var W = opts.width, H = opts.height, floorY = opts.floorY != null ? opts.floorY : H - 4, demo = !!opts.demo, rng = opts.rng || Math.random;
    var cfg = catalog.sanitize(opts.config), dog = makeDog(cfg), time = 0;
    var P = function () { return cfg.size; };
    var api = {
      scale: function () { return cfg.size * dog.sh.scale; }, prop: function () { return cfg.size; },
      halfLen: function () { return dog.halfLength(); }, mouthOffset: function (p) { return dog.mouthOffset(p); }, pickupReach: function () { return dog.pickupReach ? dog.pickupReach() : 0; }, hasDrop: function () { return dog.hasDrop ? dog.hasDrop() : false; }, dropDone: function () { return !!dog.dropDone; }, bedEnter: function () { return dog.bedEnter ? dog.bedEnter() : null; }
    };
    var brain = brainMod.create({ config: cfg, width: W, floorY: floorY, demo: demo, rng: rng, dog: api });
    function syncGaits() { if (dog && dog.gaitUnits) brain.setSpeeds(dog.gaitUnits); if (dog && dog.clipLen && brain.setClipLen) brain.setClipLen(dog.clipLen); }
    syncGaits();
    var growTick = 0, fx = [], zT = 1.2, lastBark = 0, geom = null, growth = null, cursor = null, lastInput = 0, inputIdle = 0;
    var ptr = { lastDown: 0, dbl: false, x: -999, y: -999, down: false, downT: 0, hover: false, stroke: 0, toy: -1, hist: [], poke: false, release: null };
    var listeners = {};
    function emit(n, a) { (listeners[n] || []).forEach(function (f) { try { f(a); } catch (e) { /* noop */ } }); }

    function overDog(x, y, pad) {
      if (!geom) return false; pad = pad || 0;
      for (var i = 0; i < geom.hit.length; i++) { var h = geom.hit[i], dx = x - h.x, dy = y - h.y; if (dx * dx + dy * dy < (h.r + pad) * (h.r + pad)) return true; }
      return false;
    }
    function overBasket(x, y, pad) {
      var b = brain.objs.basket; if (!b) return false; pad = pad || 0;
      var hw = brain.units.BASKET.w * P() * 0.5 + pad;
      return Math.abs(x - b.x) < hw && y > floorY - 62 * P() - pad && y < floorY + 8 + pad;
    }
    function overBowl(x, y, pad) {
      var w = brain.objs.bowl; if (!w) return false; pad = pad || 0;
      var hw = brain.units.BOWL.w * P() * 0.5 + pad;
      return Math.abs(x - w.x) < hw && y > floorY - 36 * P() - pad && y < floorY + 8 + pad;
    }
    /** clic droit : sur quoi ? (le jouet posé passe avant, puis le panier, même si le chien est dessus) */
    function contextAt(x, y) {
      var ti = toyAt(x, y); if (ti >= 0 && !brain.toys[ti].carried && !overDog(x, y, -10)) return 'toy';
      if (overBasket(x, y, 2) && brain.objs.basket) return 'basket';
      return null;
    }
    function toyAt(x, y) {
      for (var i = 0; i < brain.toys.length; i++) { var t = brain.toys[i], r = t.r * P() + 10; if ((x - t.x) * (x - t.x) + (y - t.y) * (y - t.y) < r * r) return i; }
      return -1;
    }

    function update(dt, extra) {
      syncGaits();
      dt = Math.min(dt, 0.05); time += dt; extra = extra || {}; dipDt = dt;
      inputIdle = extra.userIdle != null ? extra.userIdle : inputIdle + dt;
      // caresses « au frottement » : on balaie le chien avec la souris sans cliquer
      ptr.stroke = Math.max(0, ptr.stroke - dt * 140);
      var petting = ptr.hover && (ptr.down || ptr.stroke > 90);
      var input = { cursor: cursor, hover: ptr.hover, pressing: petting, poke: ptr.poke, dbl: ptr.dbl, basketDbl: ptr.bkDbl, userIdle: inputIdle, toyRelease: ptr.release };
      ptr.poke = false; ptr.dbl = false; ptr.bkDbl = false; ptr.release = null;
      if (brain.freezeMove) brain.freezeMove(!!(dog.postureBusy && dog.postureBusy()));
      var st = (dog.waitLoad && dog.waitLoad()) ? brain.state : brain.update(dt, input);     // images du pack encore en route : il reste debout, il ne commence rien
      // croissance naturelle (mode « il grandit tout seul ») : on recalcule de temps en temps
      growTick -= dt;
      if (cfg.age === 'grow' && !growth && growTick <= 0) { growTick = 20; dog.setGrowth(catalog.growthAt(cfg, Date.now())); }
      // croissance animée
      if (growth) {
        growth.t += dt; var g = clamp(growth.t / growth.dur, 0, 1), e = g * g * (3 - 2 * g);
        dog.setGrowth(lerp(growth.from, growth.to, e));
        if (rng() < dt * 9) fx.push({ type: 'spark', x: (geom ? geom.body.x : W / 2) + (rng() - 0.5) * 130, y: (geom ? geom.body.y : floorY - 60) - rng() * 60, vx: (rng() - 0.5) * 30, vy: -20 - rng() * 40, life: 0, max: 0.9 + rng() * 0.6 });
        if (g >= 1) { var done = growth; growth = null; cfg = catalog.sanitize(Object.assign({}, cfg, { age: done.to >= 1 ? 'adult' : 'puppy' })); emit('grown', cfg); }
      }
      // chien
      var lk = st.look ? [st.look.x, st.look.y] : null, bark = st.bark > 0.9 && lastBark <= 0.9;
      lastBark = st.bark;
      dog.update(dt, { mode: brain.mode, pose: (dog.pack ? st.pose : (POSE_ALIAS[st.pose] || st.pose)), speed: st.speed, facing: st.facing, wag: st.wag, excite: st.excite, look: lk, bark: bark, panting: st.panting, eating: st.eating, drinking: st.drinking, carrying: !!st.carrying, grabbing: (brain.mode === 'chew' && brain.sub === 'pickup') || (brain.mode === 'play' && brain.sub === 'grab'), dropping: (brain.mode === 'chew' && brain.sub === 'drop') || (brain.mode === 'play' && brain.sub === 'putdown'), eyeClosed: st.eyeClosed, lift: st.lift + (st.hop || 0) });
      if (dog.takeCommit && brain.nudge) { var gc = dog.takeCommit(); if (gc) brain.nudge(gc); }
      if (dog.grabReady && brain.attachToy) brain.attachToy();
      if (dog.dropReady && brain.putDownToy) brain.putDownToy();
      if (dog.turnStarted && dog.turnLen && brain.holdFor) brain.holdFor(dog.turnLen);
      // le jouet porté suit la gueule (géométrie de l'image précédente)
      if (st.carrying && geom) {
        var t = st.carrying, mo = geom.mouth, f = st.facing;
        var ex = geom.exact ? 0 : 1; t.x += (mo.x + ex * f * 3 * P() - t.x) * Math.min(1, dt * 30); t.y += (mo.y + ex * 2 * P() - t.y) * Math.min(1, dt * 30);
        t.rot = ((brainMod.TOY_UNITS[t.kind] || {}).roll ? 0 : f > 0 ? 0.1 : -0.1) + Math.sin(time * 9) * 0.03; t.vx = t.vy = 0;
      }
      // événements du cerveau -> effets
      st.events.forEach(function (ev) {
        if (ev.type === 'heart') {
          var Pp = P(), hbx = geom ? geom.head.x : ev.x, hby = geom ? geom.headTop : ev.y;
          fx.push({ type: 'heart', x: hbx + (ev.ox || 0) * Pp, y: hby + ((ev.oy || 0) - 4) * Pp, vx: (ev.ox || 0) * 0.5 * Pp, vy: -30 * Pp, life: 0, max: 0.85, ph: rng() * 6, img: 1 + Math.floor(rng() * 9), size: 15 + rng() * 9, tilt: (rng() - 0.5) * 0.4 });
        }
        else if (ev.type === 'crumb') { for (var i = 0; i < 2; i++) fx.push({ type: 'crumb', x: ev.x, y: ev.y, vx: (ev.dir || 1) * (-30 + rng() * 80) + (rng() - 0.5) * 60, vy: -120 - rng() * 120, life: 0, max: 0.6, r: 1.5 + rng() * 1.5 }); }
        else if (ev.type === 'splash') { for (var j = 0; j < 8; j++) fx.push({ type: 'drop', x: ev.x + (rng() - 0.5) * 14, y: ev.y, vx: (rng() - 0.5) * 120, vy: -130 - rng() * 120, life: 0, max: 0.7 }); }
        else if (ev.type === 'tick') fx.push({ type: 'tick', x: ev.x, y: ev.y, life: 0, max: 0.25 });
      });
      // Zzz
      if (st.mode === 'sleep' && brain.sub === 'rest' && geom) { zT -= dt; if (zT <= 0) { zT = 1.5; fx.push({ type: 'z', x: geom.head.x + st.facing * 30 * P(), y: geom.head.y - 30 * P(), vx: 10, vy: -22, life: 0, max: 2.4, s: 0.8 + rng() * 0.3 }); } }
      // particules
      for (var i = fx.length - 1; i >= 0; i--) {
        var p = fx[i]; p.life += dt;
        if (p.life >= p.max) { fx.splice(i, 1); continue; }
        if (p.type === 'crumb' || p.type === 'drop') { p.vy += 1400 * dt; if (p.y > floorY && p.vy > 0) { p.y = floorY; p.vy = -p.vy * 0.3; p.vx *= 0.6; } }
        p.x += (p.vx || 0) * dt; p.y += (p.vy || 0) * dt;
      }
      return st;
    }

    var dip = 0, dipDt = 1 / 60;
    function draw(ctx) {
      var st = brain.state, s = P();
      var b = brain.objs.basket, spec = b ? catalog.BASKETS.filter(function (x) { return x.id === b.id; })[0] : null;
      if (b && spec) drawBasketBack(ctx, b, spec, s, floorY);
      if (brain.objs.bowl) { var bF = bowlSpec(cfg.bowlFood || cfg.bowl), bW = bowlSpec(cfg.bowlWater || cfg.bowl); drawBowl(ctx, brain.objs.bowl, bF, bW, s, floorY, time); }
      brain.kibbles.forEach(function (k) { if (!(k.delay > 0)) drawKibble(ctx, k, s); });
      // le chien est « dans » le panier (entre le fond et le bord avant) seulement quand il y monte / dort ; sinon il passe devant
      // premier plan : le chien. Les gamelles, le panier et les jouets sont derrière lui : il passe devant sans être gêné ni rien déclencher.
      var inB = b && spec && Math.abs(st.x - b.x) < brainMod.BASKET_UNITS.w * s * 0.5 && (st.lift > 0.05 || brain.mode === 'wake' || (brain.mode === 'sleep' && brain.sub !== 'goto'));
      if (b && spec && !inB) drawBasketFront(ctx, b, spec, s, floorY);
      if (!inB) brain.toys.forEach(function (t) { if (!t.carried) drawToy(ctx, t, s); });     // jouet posé : devant le panier, derrière le chien (toujours visible)
      // il mange / boit : le museau passe LÉGÈREMENT DERRIÈRE la gamelle (elle est redessinée par-dessus), comme s'il avait la tête dedans — le bas du museau (découpé dans la vidéo) est caché
      var feeding = (brain.mode === 'eat' || brain.mode === 'drink') && brain.sub !== 'goto' && brain.objs.bowl;
      dip += ((feeding ? 1 : 0) - dip) * Math.min(1, dipDt * 7);
      if (dip > 0.02) {
        ctx.save(); ctx.beginPath(); ctx.rect(-10, -2000, W + 20, 2000 + floorY + 1); ctx.clip();            // les pattes ne descendent pas sous le sol
        geom = dog.draw(ctx, st.x, floorY + dip * 8 * s, cfg.size) || geom;
        ctx.restore();
        var bF2 = bowlSpec(cfg.bowlFood || cfg.bowl), bW2 = bowlSpec(cfg.bowlWater || cfg.bowl); drawBowl(ctx, brain.objs.bowl, bF2, bW2, s, floorY, time);
      } else geom = dog.draw(ctx, st.x, floorY, cfg.size) || geom;
      if (dog.loading && dog.loading()) { ctx.save(); ctx.font = '600 13px system-ui, sans-serif'; ctx.textAlign = 'center'; ctx.fillStyle = 'rgba(60,60,70,0.75)'; ctx.fillText((cfg.name || 'Ton chien') + ' arrive…', st.x, floorY - 40 * s); ctx.restore(); }
      if (b && spec && inB) drawBasketFront(ctx, b, spec, s, floorY);
      if (inB) brain.toys.forEach(function (t) { if (!t.carried) drawToy(ctx, t, s); });      // pendant la sieste dans le panier, le jouet reste visible devant le bord
      brain.toys.forEach(function (t) { if (t.carried) drawToy(ctx, t, s); });                 // jouet dans la gueule : devant le chien
      // effets
      fx.forEach(function (p) {
        var k = p.life / p.max;
        if (p.type === 'heart') drawHeartSprite(ctx, p, P());
        else if (p.type === 'crumb') { ctx.fillStyle = '#a56a32'; ctx.globalAlpha = 1 - k * k; ctx.beginPath(); ctx.arc(p.x, p.y, p.r, 0, TAU); ctx.fill(); ctx.globalAlpha = 1; }
        else if (p.type === 'drop') { ctx.fillStyle = 'rgba(120,190,240,' + (1 - k) + ')'; ctx.beginPath(); ctx.arc(p.x, p.y, 2, 0, TAU); ctx.fill(); }
        else if (p.type === 'tick') { ctx.strokeStyle = 'rgba(255,255,255,' + (0.8 * (1 - k)) + ')'; ctx.lineWidth = 1.5; ctx.beginPath(); ctx.arc(p.x, p.y, 3 + k * 8, 0, TAU); ctx.stroke(); }
        else if (p.type === 'spark') { var a = Math.sin(k * Math.PI); ctx.save(); ctx.translate(p.x, p.y); ctx.rotate(p.life * 3); ctx.fillStyle = 'rgba(255,214,90,' + a + ')'; ctx.beginPath(); for (var q = 0; q < 8; q++) { var rad = q % 2 ? 2 : 6; ctx.lineTo(Math.cos(q * Math.PI / 4) * rad, Math.sin(q * Math.PI / 4) * rad); } ctx.closePath(); ctx.fill(); ctx.restore(); }
        else if (p.type === 'z') { ctx.save(); ctx.globalAlpha = Math.sin(k * Math.PI); ctx.fillStyle = '#6a7cc9'; ctx.font = '700 ' + Math.round(14 * p.s * (1 + k * 0.6)) + 'px -apple-system, system-ui, sans-serif'; ctx.fillText('z', p.x + Math.sin(p.life * 2) * 5, p.y); ctx.restore(); }
      });
      if (growth) { /* rien : les étincelles suffisent */ }
      // bulle
      if (st.hand && geom) drawHand(ctx, st.hand, geom, cursor, floorY, st.facing, W);
      var askSz = 0;
      if (st.ask && geom) { askSz = clamp((floorY - geom.headTop) * 0.34, 38, 64); drawAsk(ctx, st.ask, geom.head.x, geom.headTop, askSz, Math.min(1, st.ask.t / 0.15 + 0.01), cfg.toy, W); }
      if (st.bubble && geom && !st.hand) { var bb = st.bubble, a2 = Math.min(1, bb.t / 0.18) * Math.min(1, (bb.life - bb.t) / 0.3); drawBubble(ctx, bb.text, geom.head.x, geom.headTop - (askSz ? askSz + 28 : 0), a2, W); }
    }

    // ----- pointeur -----
    function pointerMove(x, y) {
      var dx = x - ptr.x, dy = y - ptr.y; ptr.px = ptr.x; ptr.x = x; ptr.y = y; cursor = { x: x, y: y };
      var over = overDog(x, y, 4); if (over && !ptr.hover) { ptr.stroke = 0; } if (over && ptr.px > -900) ptr.stroke = Math.min(220, ptr.stroke + Math.min(Math.abs(dx), 80) * 1.2 + Math.min(Math.abs(dy), 80) * 0.4);
      ptr.hover = over && ptr.toy < 0;
      inputIdle = 0;
      if (ptr.bk) {
        if (!ptr.bk.moved && Math.abs(x - ptr.bk.x0) > 5) ptr.bk.moved = true;
        if (ptr.bk.moved) { if (ptr.bk.kind === 'bowl') brain.moveBowl(x - ptr.bk.off); else brain.moveBasket(x - ptr.bk.off); }
        ptr.hover = false;
      }
      if (ptr.toy >= 0) { brain.dragToy(ptr.toy, x, y); var now = performance_now(); ptr.hist.push({ x: x, y: y, t: now }); while (ptr.hist.length > 6 || (ptr.hist.length > 1 && now - ptr.hist[0].t > 120)) ptr.hist.shift(); }
    }
    function performance_now() { return (typeof performance !== 'undefined' ? performance.now() : Date.now()) / 1000; }
    function pointerDown(x, y) {
      pointerMove(x, y); inputIdle = 0;
      var ti = toyAt(x, y);
      if (ti >= 0 && !overDog(x, y, -10)) { ptr.toy = ti; ptr.hover = false; brain.grabToy(ti, x, y); ptr.hist = [{ x: x, y: y, t: performance_now() }]; return 'toy'; }
      if (overDog(x, y, 4)) {
        var nowD = time; ptr.down = true; ptr.downT = nowD; ptr.hover = true;
        if (ptr.lastDown && nowD - ptr.lastDown < 0.5) { ptr.dbl = true; ptr.lastDown = 0; ptr.poke = false; } else ptr.lastDown = nowD;
        return 'dog';
      }
      if (overBowl(x, y, 4) && brain.objs.bowl) { ptr.bk = { kind: 'bowl', x0: x, off: x - brain.objs.bowl.x, moved: false }; ptr.hover = false; return 'bowl'; }
      if (overBasket(x, y, 4) && brain.objs.basket) { ptr.bk = { kind: 'basket', x0: x, off: x - brain.objs.basket.x, moved: false }; ptr.hover = false; return 'basket'; }
      return null;
    }
    function pointerUp(x, y) {
      inputIdle = 0;
      if (ptr.toy >= 0) {
        var h = ptr.hist, v = { vx: 0, vy: 0 };
        if (h.length > 1) { var a = h[0], b = h[h.length - 1], d = Math.max(0.016, b.t - a.t); v.vx = (b.x - a.x) / d; v.vy = (b.y - a.y) / d; }
        var r = brain.releaseToy(ptr.toy, v.vx, v.vy); ptr.release = r || v; ptr.toy = -1; ptr.hist = [];
      }
      if (ptr.bk) {
        var bk = ptr.bk; ptr.bk = null;
        if (bk.moved) { ptr.lastBk = 0; var r = brain.endDrag(bk.kind); emit(bk.kind, r.frac); }
        else if (bk.kind === 'basket') { if (ptr.lastBk && time - ptr.lastBk < 0.5) { ptr.bkDbl = true; ptr.lastBk = 0; } else ptr.lastBk = time; }
      }
      if (ptr.down) { if (time - ptr.downT < 0.22 && !ptr.dbl) ptr.poke = true; ptr.down = false; }
    }
    function pointerLeave() { ptr.hover = false; ptr.down = false; if (ptr.bk) pointerUp(ptr.x, ptr.y); if (ptr.toy >= 0) pointerUp(ptr.x, ptr.y); }
    function setCursor(x, y) { cursor = x == null ? null : { x: x, y: y }; }

    function resize(w, h, fy) { W = w; H = h; floorY = fy != null ? fy : h - 4; brain.resize(W, floorY); }
    function setConfig(next) {
      var prev = cfg, prevAge = cfg.age; cfg = catalog.sanitize(next);
      // le chien n'est recréé que si c'est LUI qui change (race, couleur, âge, style) : changer une balle, une gamelle ou un panier ne l'interrompt jamais
      var sameDog = ['breed', 'color', 'look', 'age', 'size'].every(function (k) { return prev[k] === cfg[k]; }) && (cfg.age !== 'grow' || Math.abs(catalog.growthAt(prev, Date.now()) - catalog.growthAt(cfg, Date.now())) < 0.02);
      if (!sameDog) { dog = makeDog(cfg); growth = null; } else if (dog) { dog.cfg = cfg; }
      brain.reconfigure(cfg); geom = null; if (!sameDog) fx.length = 0; return prevAge;
    }
    function setGrowth(g) { dog.setGrowth(g); }
    function growUp(seconds) {
      if (growth || dog.growth >= 0.999) return false;
      growth = { from: dog.growth, to: 1, t: 0, dur: seconds || (demo ? 4 : 7) };
      brain.state.bubble = { text: 'Je grandis ! ✨', t: 0, life: 3 }; return true;
    }

    return {
      update: update, draw: draw, resize: resize, setConfig: setConfig, growUp: growUp, setGrowth: setGrowth,
      pointerMove: pointerMove, pointerDown: pointerDown, pointerUp: pointerUp, pointerLeave: pointerLeave, setCursor: setCursor,
      /** Faut-il intercepter la souris ici ? (overlay : sinon le clic traverse jusqu'aux fenêtres) */
      contextAt: contextAt,
      wantsPointer: function (x, y) { return ptr.toy >= 0 || ptr.down || !!ptr.bk || overDog(x, y, 6) || toyAt(x, y) >= 0 || overBasket(x, y, 4) || overBowl(x, y, 4); },
      act: function (n, a) { return brain.act(n, a); }, brain: brain, get dog() { return dog; }, get config() { return cfg; }, get geom() { return geom; },
      get growing() { return !!growth; }, get fx() { return fx; }, get ptrState() { return ptr; },
      on: function (n, f) { (listeners[n] = listeners[n] || []).push(f); },
      forceMode: function (m) { brain.forceMode(m); },
      get size() { return { w: W, h: H, floorY: floorY }; }
    };
  }

  /** Dessin isolé d'une double gamelle (aperçus, tests). */
  function bowlSpec(id) { return catalog.BOWLS.filter(function (x) { return x.id === id; })[0] || catalog.BOWLS[0]; }
  function drawBowlById(ctx, id, bw, P, floorY, t, id2) { drawBowl(ctx, bw, bowlSpec(id), bowlSpec(id2 || id), P, floorY, t || 0); }
  /** Aperçu d'un panier : fond, (callback pour dessiner le chien), puis paroi avant. */
  function drawBasketById(ctx, id, x, P, floorY, between) {
    var spec = catalog.BASKETS.filter(function (v) { return v.id === id; })[0] || catalog.BASKETS[0], b = { x: x };
    drawBasketBack(ctx, b, spec, P, floorY); if (between) between(); drawBasketFront(ctx, b, spec, P, floorY);
  }
  /** précharge main + cœurs (les hôtes appellent ça au démarrage ; les tests aussi, car leur simulation ne rend jamais la main au navigateur). */
  function preloadFx() { var im = fxImages(); if (!im) return Promise.resolve(); return Promise.all([im.hand].concat(im.hearts).map(function (i) { return i.decode ? i.decode().catch(function () { /* noop */ }) : Promise.resolve(); })); }
  return { preloadFx: preloadFx, create: create, drawToy: drawToy, drawBubble: drawBubble, drawBowl: drawBowlById, drawBasket: drawBasketById };
});
