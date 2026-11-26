/* FONI — menu d'actions à l'écran (« Croquettes », « Lancer la balle », …).
 * Un petit bouton patte qui s'ouvre en pastille. Utilisé par l'overlay de l'appli et par l'aperçu du site.
 * dock = TT.dock.create({ parent, scene, onHover(bool) }) ; dock.setConfig(cfg) ; dock.rect() ; dock.destroy() */
(function (root, factory) {
  var api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  else { root.TT = root.TT || {}; root.TT.dock = api; }
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  var ICONS = {
    paw: '<svg viewBox="0 0 24 24" width="22" height="22"><g fill="currentColor"><ellipse cx="12" cy="16.2" rx="5.2" ry="4.3"/><ellipse cx="5.2" cy="11" rx="2.1" ry="2.8" transform="rotate(-18 5.2 11)"/><ellipse cx="9.3" cy="6.4" rx="2.2" ry="3"/><ellipse cx="14.7" cy="6.4" rx="2.2" ry="3"/><ellipse cx="18.8" cy="11" rx="2.1" ry="2.8" transform="rotate(18 18.8 11)"/></g></svg>',
    feed: '<svg viewBox="0 0 24 24" width="22" height="22"><path d="M4 11h16l-1.6 7.2a2 2 0 0 1-2 1.6H7.6a2 2 0 0 1-2-1.6z" fill="currentColor"/><g fill="currentColor" opacity=".85"><circle cx="8" cy="8.2" r="1.6"/><circle cx="12" cy="6.6" r="1.7"/><circle cx="16" cy="8.2" r="1.6"/><circle cx="10" cy="9.6" r="1.4"/><circle cx="14" cy="9.6" r="1.4"/></g></svg>',
    water: '<svg viewBox="0 0 24 24" width="22" height="22"><path d="M12 3.2c3.4 4.1 6 7.1 6 10.4a6 6 0 0 1-12 0c0-3.3 2.6-6.3 6-10.4z" fill="currentColor"/></svg>',
    ball: '<svg viewBox="0 0 24 24" width="22" height="22"><circle cx="12" cy="12" r="8.6" fill="currentColor"/><path d="M5 6.5c4 1.5 4.8 9.5 .6 12M19 6.5c-4 1.5-4.8 9.5-.6 12" stroke="#fff" stroke-width="1.5" fill="none" opacity=".85"/></svg>',
    bone: '<svg viewBox="0 0 24 24" width="22" height="22"><path d="M6.4 5.2a2.6 2.6 0 0 0-2.1 4 2.6 2.6 0 0 0 3.4 3.6l3.6 3.6a2.6 2.6 0 0 0 3.6 3.4 2.6 2.6 0 0 0 4-2.1 2.6 2.6 0 0 0-1.9-2.5 2.6 2.6 0 0 0-2.5-1.9L10.9 8.9A2.6 2.6 0 0 0 9 5.2a2.6 2.6 0 0 0-2.6 0z" fill="currentColor"/></svg>',
    frisbee: '<svg viewBox="0 0 24 24" width="22" height="22"><ellipse cx="12" cy="13" rx="9.5" ry="4.2" fill="currentColor"/><ellipse cx="12" cy="11.6" rx="6" ry="2" fill="#fff" opacity=".4"/></svg>',
    duck: '<svg viewBox="0 0 24 24" width="22" height="22"><path d="M5 14.5c0-3 2.4-4.4 4.4-4.4V8.2a3.4 3.4 0 1 1 6.8 0c0 1 0 1.6 1.4 1.9 1.9.4 3.4 1.6 3.4 3.4 0 3.2-3.1 5.5-7.6 5.5S5 17.7 5 14.5z" fill="currentColor"/></svg>',
    treat: '<svg viewBox="0 0 24 24" width="22" height="22"><path d="M6.6 6.4a2.4 2.4 0 0 0-2 3.7 2.4 2.4 0 0 0 3.1 3.3l3.3 3.3a2.4 2.4 0 0 0 3.3 3.1 2.4 2.4 0 0 0 3.7-2 2.4 2.4 0 0 0-1.7-2.3 2.4 2.4 0 0 0-2.3-1.7l-3.3-3.3A2.4 2.4 0 0 0 9 6.4a2.4 2.4 0 0 0-2.4 0z" fill="currentColor" opacity=".9"/></svg>',
    call: '<svg viewBox="0 0 24 24" width="22" height="22"><path d="M3 10.5v3a1 1 0 0 0 1 1h2.6l4.6 3.7a.8.8 0 0 0 1.3-.6V6.4a.8.8 0 0 0-1.3-.6L6.6 9.5H4a1 1 0 0 0-1 1z" fill="currentColor"/><path d="M15.5 8.5a5 5 0 0 1 0 7M18 6a8.4 8.4 0 0 1 0 12" stroke="currentColor" stroke-width="1.8" fill="none" stroke-linecap="round"/></svg>',
    sleep: '<svg viewBox="0 0 24 24" width="22" height="22"><path d="M20 14.5A8.5 8.5 0 0 1 9.5 4a8.5 8.5 0 1 0 10.5 10.5z" fill="currentColor"/></svg>',
    roll: '<svg viewBox="0 0 24 24" width="22" height="22"><path d="M12 4a8 8 0 1 0 8 8" stroke="currentColor" stroke-width="2.4" fill="none" stroke-linecap="round"/><path d="M12 .8l4.2 3.4L12 7.6z" fill="currentColor"/></svg>',
    close: '<svg viewBox="0 0 24 24" width="18" height="18"><path d="M6 6l12 12M18 6L6 18" stroke="currentColor" stroke-width="2.4" stroke-linecap="round"/></svg>'
  };

  var CSS = '' +
    '.tt-dock{position:absolute;right:16px;bottom:12px;display:flex;align-items:center;gap:6px;padding:6px;border-radius:999px;background:rgba(255,249,238,.94);' +
    'box-shadow:0 8px 28px rgba(60,35,10,.22),0 1px 0 rgba(255,255,255,.8) inset;backdrop-filter:blur(14px);-webkit-backdrop-filter:blur(14px);font:600 12px/1 ui-rounded,"SF Pro Rounded",system-ui,-apple-system,"Segoe UI",sans-serif;color:#4a3626;user-select:none;-webkit-user-select:none;' +
    'transition:opacity .25s,transform .25s;z-index:20}' +
    '.tt-dock.tt-top{bottom:auto;top:12px}.tt-dock.tt-top button .tt-tip{bottom:auto;top:50px}.tt-dock.tt-idle{opacity:.55}.tt-dock.tt-idle:hover,.tt-dock.tt-open{opacity:1}' +
    '.tt-dock button{all:unset;box-sizing:border-box;position:relative;width:40px;height:40px;border-radius:50%;display:grid;place-items:center;cursor:pointer;color:#6b4a30;background:rgba(255,255,255,.0);transition:transform .15s,background .15s,color .15s}' +
    '.tt-dock button:hover{background:#fff;color:#d9703b;transform:translateY(-2px)}.tt-dock button:active{transform:scale(.92)}' +
    '.tt-dock button[disabled]{opacity:.35;cursor:default;transform:none}' +
    '.tt-dock .tt-main{background:#d9703b;color:#fff;width:44px;height:44px}.tt-dock .tt-main:hover{background:#c65f2d;color:#fff}' +
    '.tt-dock .tt-items{display:none;gap:2px;align-items:center}.tt-dock.tt-open .tt-items{display:flex;animation:tt-pop .22s ease-out}' +
    '.tt-dock button .tt-tip{position:absolute;bottom:50px;left:50%;transform:translateX(-50%) translateY(4px);white-space:nowrap;background:#3b2a1e;color:#fff;padding:6px 10px;border-radius:9px;font-size:12px;opacity:0;pointer-events:none;transition:.15s}' +
    '.tt-dock button:hover .tt-tip{opacity:1;transform:translateX(-50%)}' +
    '.tt-dock .tt-sep{width:1px;height:22px;background:rgba(90,60,30,.18);margin:0 3px}' +
    '@keyframes tt-pop{from{opacity:0;transform:translateX(10px) scale(.96)}to{opacity:1;transform:none}}';

  function root_TT() { return (typeof window !== 'undefined' && window.TT) || {}; }
  /** Petite icône dessinée avec le même code que le jouet à l'écran. */
  function toyIcon(id) {
    try {
      var c = document.createElement('canvas'); c.width = c.height = 44; var x = c.getContext('2d'); x.translate(22, 22);
      root_TT().scene.drawToy(x, { kind: id, x: 0, y: 0, rot: id.indexOf('bone') >= 0 ? -0.6 : 0 }, 2.0);
      return '<img alt="" width="24" height="24" src="' + c.toDataURL() + '">';
    } catch (e) { return ICONS.ball; }
  }
  function injectCss(doc) {
    if (doc.getElementById('tt-dock-css')) return;
    var s = doc.createElement('style'); s.id = 'tt-dock-css'; s.textContent = CSS; doc.head.appendChild(s);
  }

  function create(o) {
    var doc = o.parent.ownerDocument; injectCss(doc);
    var scene = o.scene, cfg = scene.config, el = doc.createElement('div'), closeT = null, open = false;
    el.className = 'tt-dock tt-idle' + (o.position === 'top' ? ' tt-top' : '');
    var main = doc.createElement('button'); main.className = 'tt-main'; main.innerHTML = ICONS.paw + '<span class="tt-tip">Jouer avec ' + '' + '</span>';
    var items = doc.createElement('div'); items.className = 'tt-items';
    el.appendChild(items); el.appendChild(main); o.parent.appendChild(el);

    function btn(icon, label, action, arg) {
      var b = doc.createElement('button'); b.innerHTML = icon + '<span class="tt-tip">' + label + '</span>';
      b.addEventListener('click', function (e) { e.stopPropagation(); scene.act(action, arg); keepOpen(); if (o.onAction) o.onAction(action); });
      return b;
    }
    function build() {
      cfg = scene.config; items.innerHTML = '';
      main.querySelector('.tt-tip').textContent = 'Jouer avec ' + cfg.name;
      if (cfg.bowl) { items.appendChild(btn(ICONS.feed, 'Donner des croquettes', 'feed')); items.appendChild(btn(ICONS.water, 'Remplir la gamelle d’eau', 'water')); }
      items.appendChild(btn(ICONS.treat, 'Friandise', 'treat'));
      if (cfg.toy) { var tl = (root_TT().catalog.TOYS.filter(function (x) { return x.id === cfg.toy; })[0] || {}).label || 'Lancer le jouet'; items.appendChild(btn(toyIcon(cfg.toy), tl, 'ball')); }
      var sep = doc.createElement('span'); sep.className = 'tt-sep'; items.appendChild(sep);
      items.appendChild(btn(ICONS.call, 'Appeler ' + cfg.name, 'call'));
      items.appendChild(btn(ICONS.roll, 'Roulade !', 'roll'));
      items.appendChild(btn(ICONS.sleep, 'Faire une sieste', 'sleep'));
    }
    function setOpen(v) {
      open = v; el.classList.toggle('tt-open', v); main.innerHTML = (v ? ICONS.close : ICONS.paw) + '<span class="tt-tip">' + (v ? 'Fermer' : 'Jouer avec ' + cfg.name) + '</span>';
      clearTimeout(closeT); if (v) keepOpen();
    }
    function keepOpen() { clearTimeout(closeT); closeT = setTimeout(function () { if (!el.matches(':hover')) setOpen(false); else keepOpen(); }, 7000); }
    main.addEventListener('click', function (e) { e.stopPropagation(); setOpen(!open); });
    el.addEventListener('mouseenter', function () { el.classList.remove('tt-idle'); if (o.onHover) o.onHover(true); });
    el.addEventListener('mouseleave', function () { el.classList.add('tt-idle'); if (o.onHover) o.onHover(false); });
    build();

    return {
      el: el, setConfig: function () { build(); if (open) setOpen(true); },
      rect: function () { var r = el.getBoundingClientRect(); return { x: r.left, y: r.top, w: r.width, h: r.height }; },
      open: function () { setOpen(true); }, close: function () { setOpen(false); },
      destroy: function () { clearTimeout(closeT); if (el.parentNode) el.parentNode.removeChild(el); }
    };
  }
  return { create: create, ICONS: ICONS };
});
