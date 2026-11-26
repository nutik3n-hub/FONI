/* FONI — formulaire de personnalisation (pelage, âge, nom, taille, accessoires).
 * Partagé entre le site (étape de création) et le panneau de l'appli (réglages).
 *   var c = TT.configurator.create({ container, config, onChange(cfg), compact }) ; c.setConfig(cfg) ; c.getConfig() */
(function (root, factory) {
  var api = factory(root.TT.catalog);
  if (typeof module === 'object' && module.exports) module.exports = api;
  else { root.TT = root.TT || {}; root.TT.configurator = api; }
})(typeof self !== 'undefined' ? self : this, function (catalog) {
  'use strict';

  var AGE_OPTIONS = [
    { id: 'grow', title: 'Il grandit tout seul', text: 'Chiot au départ, adulte au bout de 3 semaines.', icon: '🌱' },
    { id: 'puppy', title: 'Il reste chiot', text: 'Un bébé golden pour toujours.', icon: '🐶' },
    { id: 'adult', title: 'Déjà adulte', text: 'Un grand chien dès le premier jour.', icon: '🐕' }
  ];
  var BASKET_NAMES = { wicker: 'Panier en osier', blue: 'Coussin bleu', rose: 'Coussin rose', green: 'Coussin sauge' };
  var BASKET_SWATCH = { wicker: '#b98a52', blue: '#6d8fb8', rose: '#d78a9c', green: '#8fae8a' };

  function toyImg(id) {
    try {
      var c = document.createElement('canvas'); c.width = c.height = 52; var x = c.getContext('2d'); x.translate(26, 26);
      root_TT().scene.drawToy(x, { kind: id, x: 0, y: 0, rot: id.indexOf('bone') >= 0 ? -0.55 : 0 }, 2.2);
      return '<img alt="" width="26" height="26" src="' + c.toDataURL() + '">';
    } catch (e) { return '<span class="tt-emo">●</span>'; }
  }
  function root_TT() { return (typeof window !== 'undefined' && window.TT) || {}; }
  function esc(s) { return String(s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); }

  function create(o) {
    var box = o.container, doc = box.ownerDocument, cfg = catalog.sanitize(o.config), change = o.onChange || function () {};
    var breed = catalog.BREEDS[0];
    box.classList.add('tt-form');

    function section(title, hint) { var s = doc.createElement('section'); s.className = 'tt-sec'; s.innerHTML = '<h3>' + esc(title) + '</h3>' + (hint ? '<p class="tt-hint">' + esc(hint) + '</p>' : ''); box.appendChild(s); return s; }
    function chips(parent, items, getSel, onPick, cls) {
      var row = doc.createElement('div'); row.className = 'tt-row ' + (cls || ''); parent.appendChild(row);
      items.forEach(function (it) {
        var b = doc.createElement('button'); b.type = 'button'; b.className = 'tt-chip'; b.dataset.id = it.id == null ? '' : it.id; b.setAttribute('aria-label', it.label || it.id || 'aucun');
        b.innerHTML = it.html; b.title = it.label || '';
        b.addEventListener('click', function () { onPick(it.id); refresh(); });
        row.appendChild(b);
      });
      return { row: row, sync: function () { var sel = getSel(); [].forEach.call(row.children, function (b) { b.classList.toggle('tt-on', b.dataset.id === String(sel == null ? '' : sel)); b.setAttribute('aria-pressed', b.dataset.id === String(sel == null ? '' : sel)); }); } };
    }
    var syncs = [];

    // 0. style : vrai golden (vidéos) ou petit chien dessiné (animé) — seulement si des packs « Réel » sont installés
    if (root_TT().sprite && root_TT().sprite.hasAny()) {
      var sS = section('Son style', 'Un vrai golden (réel) ou un petit chien tout mignon, dessiné (animé).');
      syncs.push(chips(sS, [{ id: 'real', label: 'Réel', html: '<span class="tt-emo">📷</span><span>Réel · golden</span>' }, { id: 'animated', label: 'Animé', html: '<span class="tt-emo">🎨</span><span>Animé · toutou</span>' }],
        function () { return cfg.look; }, function (id) { cfg.look = id; cfg = catalog.sanitize(cfg); emit(); }));
    }

    // 1. pelage : la liste dépend du style (golden caramel en « réel », plusieurs couleurs en « animé »)
    var s1 = section('Son pelage', ''), colRow = null, colFor = null, colSync = null, hintEl = s1.querySelector('.tt-hint');
    function buildColors() {
      var br = catalog.getBreed(catalog.sanitize(cfg).breed);
      if (colRow) { colRow.row.parentNode.removeChild(colRow.row); colRow = null; }
      colFor = br.id; s1.style.display = br.colors.length > 1 ? '' : 'none';
      if (br.colors.length > 1) colRow = chips(s1, br.colors.map(function (c) { return { id: c.id, label: c.name, html: '<span class="tt-sw" style="background:' + c.swatch + '"></span><span>' + esc(c.name) + '</span>' }; }),
        function () { return catalog.sanitize(cfg).color; }, function (id) { cfg.color = id; emit(); }, 'tt-colors');
    }
    buildColors();
    syncs.push({ sync: function () { if (colFor !== catalog.sanitize(cfg).breed) buildColors(); if (colRow) colRow.sync(); } });

    // 2. âge
    var s2 = section('Son âge', 'Pour l’instant : adulte. Le chiot (et le chiot qui grandit au fil des jours) arrive bientôt.');
    var ageRow = doc.createElement('div'); ageRow.className = 'tt-ages'; s2.appendChild(ageRow);
    AGE_OPTIONS.forEach(function (a) {
      var ready = !catalog.AGES_READY || catalog.AGES_READY.indexOf(a.id) >= 0;
      var b = doc.createElement('button'); b.type = 'button'; b.className = 'tt-age' + (ready ? '' : ' tt-soon'); b.dataset.id = a.id;
      b.innerHTML = '<span class="tt-age-i">' + a.icon + '</span><span><b>' + esc(a.title) + (ready ? '' : ' <em class="tt-badge">Bientôt disponible</em>') + '</b><small>' + esc(ready ? a.text : 'Le chiot arrive bientôt.') + '</small></span>';
      if (!ready) { b.disabled = true; b.setAttribute('aria-disabled', 'true'); }
      else b.addEventListener('click', function () { cfg.age = a.id; emit(); refresh(); });
      ageRow.appendChild(b);
    });
    syncs.push({ sync: function () { [].forEach.call(ageRow.children, function (b) { b.classList.toggle('tt-on', b.dataset.id === cfg.age); b.setAttribute('aria-pressed', b.dataset.id === cfg.age); }); } });

    if (o.noAge) box.removeChild(s2);
    // 3. nom + taille
    var s3 = section('Son nom et son sexe');
    var inp = doc.createElement('input'); inp.type = 'text'; inp.className = 'tt-input'; inp.maxLength = catalog.NAME_MAX; inp.placeholder = 'Biscuit'; inp.setAttribute('aria-label', 'Nom du chien'); inp.autocomplete = 'off'; inp.spellcheck = false;
    inp.addEventListener('input', function () { cfg.name = inp.value; emit(true); });
    inp.addEventListener('blur', function () { cfg = catalog.sanitize(cfg); inp.value = cfg.name; });
    s3.appendChild(inp);
    var sz = doc.createElement('div'); sz.className = 'tt-size'; sz.innerHTML = '<label>Taille</label><input type="range" min="' + catalog.SIZE_MIN + '" max="' + catalog.SIZE_MAX + '" step="0.05" aria-label="Taille du chien"><span class="tt-size-v"></span>';
    var sexWrap = doc.createElement('div'); sexWrap.style.marginTop = '12px'; s3.appendChild(sexWrap);
    syncs.push(chips(sexWrap, [{ id: 'male', label: 'Mâle', html: '<span class="tt-emo">♂</span><span>Mâle</span>' }, { id: 'female', label: 'Femelle', html: '<span class="tt-emo">♀</span><span>Femelle</span>' }], function () { return cfg.sex; }, function (id) { cfg.sex = id; emit(); }));
    if (o.size !== false) s3.appendChild(sz); var rng = sz.querySelector('input'), rv = sz.querySelector('.tt-size-v');
    rng.addEventListener('input', function () { cfg.size = +rng.value; emit(true); refresh(); });
    function sizeLabel(v) { return v < 1.05 ? 'Petit' : v < 1.3 ? 'Standard' : v < 1.5 ? 'Grand' : 'Très grand'; }

    // 4. accessoires
    var s4 = section('Ses accessoires');
    var lab = function (t) { var l = doc.createElement('div'); l.className = 'tt-sub'; l.textContent = t; s4.appendChild(l); };
    if (o.objects !== false) {
    lab('Panier (tu pourras le déplacer sur l’écran en le faisant glisser)');
    syncs.push(chips(s4, [{ id: null, label: 'Aucun panier', html: '<span class="tt-none">∅</span><span>Aucun</span>' }].concat(catalog.BASKETS.map(function (b) { return { id: b.id, label: BASKET_NAMES[b.id] || b.name, html: '<span class="tt-sw" style="background:' + (BASKET_SWATCH[b.id] || b.swatch || b.rim) + '"></span><span>' + esc(BASKET_NAMES[b.id] || b.name) + '</span>' }; })),
      function () { return cfg.basket; }, function (id) { cfg.basket = id; emit(); }));
    lab('Jouet');
    syncs.push(chips(s4, [{ id: null, label: 'Aucun jouet', html: '<span class="tt-none">∅</span><span>Aucun</span>' }].concat(catalog.TOYS.map(function (t) { return { id: t.id, label: t.name, html: toyImg(t.id) + '<span>' + esc(t.name) + '</span>' }; })),
      function () { return cfg.toy; }, function (id) { cfg.toy = id; emit(); }));
    var bowlItems = catalog.BOWLS.map(function (b) { return { id: b.id, label: b.name, html: '<span class="tt-sw" style="background:' + b.swatch + '"></span><span>' + esc(b.name) + '</span>' }; });
    lab('Gamelle de croquettes (à gauche, jumelée à la gamelle d’eau)');
    syncs.push(chips(s4, bowlItems, function () { return cfg.bowlFood; }, function (id) { cfg.bowlFood = id; cfg.bowl = id; emit(); }));
    lab('Gamelle d’eau (à droite)');
    syncs.push(chips(s4, bowlItems, function () { return cfg.bowlWater; }, function (id) { cfg.bowlWater = id; emit(); }));
    }

    // 5. bulles
    if (o.objects === false && !s4.querySelector('.tt-row')) box.removeChild(s4);
    var s5 = section('Comportement');
    var tg = doc.createElement('label'); tg.className = 'tt-toggle'; tg.innerHTML = '<input type="checkbox"><span class="tt-knob"></span><span>Il aboie (petites bulles « Waf ! »)</span>'; s5.appendChild(tg);
    var cb = tg.querySelector('input'); cb.addEventListener('change', function () { cfg.speech = cb.checked; emit(); });

    function refresh() {
      syncs.forEach(function (s) { s.sync(); });
      if (doc.activeElement !== inp) inp.value = cfg.name === 'Biscuit' && !userNamed ? '' : cfg.name;
      rng.value = cfg.size; rv.textContent = sizeLabel(cfg.size); cb.checked = !!cfg.speech;
    }
    var userNamed = false;
    function emit(typing) {
      if (typing) userNamed = true;
      var c = catalog.sanitize(Object.assign({}, cfg, { name: typing && !String(cfg.name).trim() ? 'Biscuit' : cfg.name }));
      change(c); if (!typing) refresh();
    }
    refresh();
    return {
      getConfig: function () { return catalog.sanitize(cfg); },
      setConfig: function (c) { cfg = catalog.sanitize(c); userNamed = cfg.name !== 'Biscuit'; refresh(); }
    };
  }
  return { create: create, AGE_OPTIONS: AGE_OPTIONS };
});
