/* FONI — « scène » prête à monter dans une page : canvas HiDPI, boucle d'animation, pointeur, menu d'actions.
 * Utilisée par l'overlay (fenêtre transparente), l'aperçu du panneau et le configurateur du site.
 *   var st = TT.stage.mount({ container, config, demo, floorMargin, dock, onWantsPointer(bool), seed })
 *   st.scene · st.setConfig(cfg) · st.setCursor(x,y|null) · st.destroy() */
(function (root, factory) {
  var api = factory(root.TT);
  if (typeof module === 'object' && module.exports) module.exports = api;
  else { root.TT = root.TT || {}; root.TT.stage = api; }
})(typeof self !== 'undefined' ? self : this, function (TT) {
  'use strict';

  function mount(o) {
    var box = o.container, doc = box.ownerDocument, win = doc.defaultView;
    var canvas = doc.createElement('canvas');
    canvas.style.cssText = 'position:absolute;inset:0;width:100%;height:100%;display:block;touch-action:none;';
    box.appendChild(canvas);
    var ctx = canvas.getContext('2d'), dpr = 1, W = 10, H = 10, fm = o.floorMargin != null ? o.floorMargin : 6;
    function measure() {
      var r = box.getBoundingClientRect(); W = Math.max(50, Math.round(r.width)); H = Math.max(50, Math.round(r.height)); dpr = Math.min(3, win.devicePixelRatio || 1);
      canvas.width = Math.round(W * dpr); canvas.height = Math.round(H * dpr);
    }
    measure();
    if (TT.scene.preloadFx) TT.scene.preloadFx();
    var scene = TT.scene.create({ config: o.config, width: W, height: H, floorY: H - fm, demo: !!o.demo, rng: o.seed != null ? seeded(o.seed) : undefined });
    var dock = null, wants = false, raf = 0, last = 0, dead = false, paused = false, idle = 0;
    function seeded(s) { return function () { s = (s * 16807) % 2147483647; return (s - 1) / 2147483646; }; }

    if (o.dock) dock = TT.dock.create({ parent: box, scene: scene, position: o.dockPosition, onHover: function (h) { if (o.onWantsPointer) o.onWantsPointer(h || wants); wantsDock = h; }, onAction: function () { idle = 0; } });
    var wantsDock = false;

    function pos(e) { var r = canvas.getBoundingClientRect(); return [e.clientX - r.left, e.clientY - r.top]; }
    function setWants(v) { v = v || wantsDock || menuOpen; if (v !== wants) { wants = v; if (o.onWantsPointer) o.onWantsPointer(v); } }
    function onMove(e) { var p = pos(e); scene.pointerMove(p[0], p[1]); idle = 0; setWants(scene.wantsPointer(p[0], p[1])); canvas.style.cursor = scene.wantsPointer(p[0], p[1]) ? (e.buttons ? 'grabbing' : 'grab') : 'default'; }
    function onDown(e) { var p = pos(e); var r = scene.pointerDown(p[0], p[1]); if (r) { try { canvas.setPointerCapture(e.pointerId); } catch (x) { /* noop */ } } }
    function onUp(e) { var p = pos(e); scene.pointerUp(p[0], p[1]); try { canvas.releasePointerCapture(e.pointerId); } catch (x) { /* noop */ } }
    function onLeave() { scene.pointerLeave(); setWants(false); }
    // clic droit sur le panier ou le jouet : « Enlever … » (on les remet depuis l'appli : onglets Panier / Jouet)
    var menu = null, menuT = 0, menuOpen = false;
    function closeMenu() { if (menu && menu.parentNode) menu.parentNode.removeChild(menu); menu = null; clearTimeout(menuT); if (menuOpen) { menuOpen = false; setWants(false); } }
    function removeThing(kind) {
      closeMenu();
      if (o.onRemove) o.onRemove(kind);
      else { var c = Object.assign({}, scene.config); c[kind] = null; scene.setConfig(c); if (dock) dock.setConfig(); }
    }
    function onContext(e) {
      var p = pos(e), kind = scene.contextAt && scene.contextAt(p[0], p[1]); if (!kind) return;
      e.preventDefault(); closeMenu();
      menu = doc.createElement('div'); menu.setAttribute('role', 'menu');
      menu.style.cssText = 'position:absolute;z-index:30;background:#fffdf8;color:#3b2a1e;border:1px solid rgba(90,60,30,.18);border-radius:12px;box-shadow:0 10px 28px rgba(60,35,10,.28);padding:5px;font:600 13.5px ui-rounded,system-ui,-apple-system,"Segoe UI",sans-serif;';
      var it = doc.createElement('button'); it.type = 'button'; it.setAttribute('role', 'menuitem'); it.textContent = kind === 'toy' ? 'Enlever le jouet' : 'Enlever le panier';
      it.style.cssText = 'all:unset;display:block;cursor:pointer;padding:9px 14px;border-radius:8px;white-space:nowrap;';
      it.onmouseenter = function () { it.style.background = '#fde6d6'; }; it.onmouseleave = function () { it.style.background = 'transparent'; };
      it.onclick = function (ev) { ev.stopPropagation(); removeThing(kind); };
      menu.appendChild(it); box.appendChild(menu);
      var bw = box.getBoundingClientRect(), mw = 170, mh = 44; menu.style.left = Math.max(2, Math.min(p[0], bw.width - mw - 2)) + 'px'; menu.style.top = Math.max(2, Math.min(p[1] - mh, bw.height - mh - 2)) + 'px';
      menuOpen = true; setWants(true); menuT = win.setTimeout(closeMenu, 7000); try { it.focus(); } catch (x) { /* noop */ }
    }
    canvas.addEventListener('contextmenu', onContext);
    canvas.addEventListener('pointerdown', function () { if (menu) closeMenu(); }, true);
    doc.addEventListener('keydown', function (e) { if (e.key === 'Escape') closeMenu(); });
    win.addEventListener('blur', closeMenu);
    canvas.addEventListener('pointermove', onMove); canvas.addEventListener('pointerdown', onDown); canvas.addEventListener('pointerup', onUp);
    canvas.addEventListener('pointercancel', onUp); canvas.addEventListener('pointerleave', onLeave);
    // en overlay, le système ne nous envoie les événements que quand la fenêtre est interactive ; on garde aussi la souris « globale »
    var ro = (typeof win.ResizeObserver === 'function') ? new win.ResizeObserver(function () { measure(); scene.resize(W, H, H - fm); }) : null;
    if (ro) ro.observe(box); else win.addEventListener('resize', function () { measure(); scene.resize(W, H, H - fm); });

    function frame(ts) {
      if (dead || paused) return;
      raf = win.requestAnimationFrame(frame);
      var dt = last ? (ts - last) / 1000 : 1 / 60; last = ts; dt = Math.min(dt, 0.05);
      idle += dt;
      scene.update(dt, { userIdle: o.getIdle ? o.getIdle() : idle });
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0); ctx.clearRect(0, 0, W, H);
      scene.draw(ctx);
    }
    raf = win.requestAnimationFrame(frame);

    return {
      scene: scene, dock: dock, canvas: canvas,
      setConfig: function (c) { scene.setConfig(c); if (dock) dock.setConfig(); },
      setCursor: function (x, y) { scene.setCursor(x, y); },
      /** Zones cliquables (pixels CSS) : sert à l'overlay pour décider s'il faut capter la souris. */
      wantsPointer: function (x, y) { var d = dock && dock.rect(); var inDock = d && x >= d.x && x <= d.x + d.w && y >= d.y && y <= d.y + d.h; return !!inDock || scene.wantsPointer(x, y); },
      pause: function () { paused = true; win.cancelAnimationFrame(raf); },
      resume: function () { if (paused && !dead) { paused = false; last = 0; raf = win.requestAnimationFrame(frame); } },
      destroy: function () { dead = true; win.cancelAnimationFrame(raf); if (ro) ro.disconnect(); if (dock) dock.destroy(); if (canvas.parentNode) canvas.parentNode.removeChild(canvas); }
    };
  }
  return { mount: mount };
});
