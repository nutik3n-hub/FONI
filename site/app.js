'use strict';
/* Site FONI : aperçu en direct + création du code / lien d'activation + téléchargement. */
(function () {
  var C = TT.catalog, $ = function (id) { return document.getElementById(id); };
  var cfg = C.sanitize({ color: 'caramel', age: 'adult', sex: 'male' });
  var site = window.FONI_SITE || { downloads: {} }, dl = site.downloads || {};
  $('year').textContent = new Date().getFullYear();

  // ---- faux bureau ----
  function buildDesk(box, opts) {
    var dockColors = ['#6cb4ff', '#ff7a6b', '#ffd36b', '#8be0a4', '#c59bff', '#ff9ec7', '#9fb5c9'];
    box.innerHTML = '<div class="menubar"><b></b><span>Fichier</span><span>Édition</span><span>Fenêtre</span></div>' +
      '<div class="win w1"><div class="bar"><i></i><i></i><i></i></div><div class="ln l"></div><div class="ln m"></div><div class="ph"></div><div class="ln s"></div></div>' +
      '<div class="win w2"><div class="bar"><i></i><i></i><i></i></div><div class="ph"></div><div class="ln l"></div><div class="ln m"></div><div class="ln l"></div></div>' +
      '<div class="fakedock">' + dockColors.map(function (c) { return '<i style="background:' + c + '"></i>'; }).join('') + '</div><div class="layer"></div>';
    return box.querySelector('.layer');
  }
  function mount(boxId, config, seed) {
    var layer = buildDesk($(boxId)), box = $(boxId);
    return TT.stage.mount({ container: layer, config: config, demo: true, floorMargin: 46, dock: true, dockPosition: 'top', seed: seed });
  }
  function previewCfg(c, g) {
    var out = Object.assign({}, c);
    if (c.age === 'grow') { out.age = 'grow'; out.born = Date.now() - (g == null ? 0 : g) * C.GROW_DAYS * 86400000; }
    out.size = Math.min(1.0, Math.max(0.62, c.size * 0.72));        // le faux écran est plus petit qu'un vrai écran
    return out;
  }

  // ---- hero ----
  var hero = mount('heroDesk', previewCfg(C.sanitize({ color: 'caramel', age: 'adult', name: 'Biscuit' })), 5);

  // ---- configurateur ----
  var growG = 0, st = null, timer = null;
  var stage = mount('desk', previewCfg(cfg, growG), 9);
  var form = TT.configurator.create({ container: $('form'), config: cfg, onChange: function (c) { cfg = c; update(); } });

  function update() {
    clearTimeout(timer);
    timer = setTimeout(function () { stage.setConfig(previewCfg(cfg, growG)); }, 200);
    var pr = C.pronouns(cfg);
    $('growbar').hidden = cfg.age !== 'grow';
    $('growbar').querySelector('span').textContent = 'Voir comment ' + pr.il + ' grandit :';
    $('openApp').textContent = 'Ouvrir ' + (cfg.name || 'Biscuit') + ' dans mon appli';
    var code = C.encode(cfg); $('codeOut').textContent = code;
  }
  [].forEach.call($('growbar').querySelectorAll('button'), function (b) {
    b.addEventListener('click', function () { growG = +b.dataset.g; setSeg(); stage.setConfig(previewCfg(cfg, growG)); });
  });
  function setSeg() { [].forEach.call($('growbar').querySelectorAll('button'), function (b) { b.classList.toggle('on', +b.dataset.g === growG); }); }
  setSeg();

  // ---- téléchargement ----
  var ua = navigator.userAgent || '', isWin = /Windows/i.test(ua), isMac = /Mac/i.test(ua) && !/iPhone|iPad|iPod/i.test(ua), isMobile = /iPhone|iPad|iPod|Android/i.test(ua);
  function dlBtn(label, url, accent) {
    var el = document.createElement(url ? 'a' : 'button'); el.className = 'tt-btn' + (accent ? ' tt-accent' : ' tt-ghost');
    if (url) { el.href = url; el.setAttribute('download', ''); el.rel = 'noopener'; } else { el.disabled = true; el.type = 'button'; label += ' — bientôt'; }
    el.textContent = label; return el;
  }
  var btns = $('dlBtns');
  var mac = dlBtn('Télécharger pour Mac', dl.macArm, !isWin), win = dlBtn('Télécharger pour Windows', dl.windows, isWin);
  btns.appendChild(isWin ? win : mac); btns.appendChild(isWin ? mac : win);
  $('dlSub').innerHTML = isMobile ? 'FONI s’installe sur un <b>ordinateur</b> (Mac ou Windows). Crée ton chien ici, copie ton code, puis ouvre cette page sur ton ordinateur.' :
    'Mac : puce Apple (M1 et +). ' + (dl.macIntel ? '<a href="' + dl.macIntel + '" download>Mac Intel</a> · ' : '') + 'macOS 12 ou plus · Windows 10/11.';

  $('openApp').addEventListener('click', function () {
    var msg = $('copyMsg'); msg.textContent = 'Ouverture de FONI… (si rien ne se passe : installe l’appli puis colle ton code)';
    window.location.href = C.deepLink(cfg);
  });
  $('copyCode').addEventListener('click', function () {
    var code = C.encode(cfg), msg = $('copyMsg');
    function ok() { msg.textContent = 'Code copié ! Colle-le dans l’appli FONI.'; }
    function fallback() { var r = document.createRange(); r.selectNodeContents($('codeOut')); var s = getSelection(); s.removeAllRanges(); s.addRange(r); msg.textContent = 'Sélectionne le code ci-dessous et copie-le (Ctrl/Cmd + C).'; }
    if (navigator.clipboard && navigator.clipboard.writeText) navigator.clipboard.writeText(code).then(ok, fallback); else fallback();
  });

  // pause des aperçus hors écran (économie de batterie)
  if ('IntersectionObserver' in window) {
    var io = new IntersectionObserver(function (es) { es.forEach(function (e) { var s = e.target.id === 'heroDesk' ? hero : stage; if (e.isIntersecting) s.resume(); else s.pause(); }); }, { threshold: 0.05 });
    io.observe($('heroDesk')); io.observe($('desk'));
  }
  document.addEventListener('visibilitychange', function () { if (document.hidden) { hero.pause(); stage.pause(); } else { hero.resume(); stage.resume(); } });
  update();
})();
