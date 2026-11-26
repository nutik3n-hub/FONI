'use strict';
/* Panneau de contrôle : faire apparaître / remettre au repos le chien, choisir le style de ses objets et « Appliquer les modifications ».
 * Seule la personne devant l'ordinateur peut l'ouvrir. L'écran ne change qu'au clic sur « Appliquer » (l'aperçu, lui, bouge tout de suite). */
(async function () {
  var T = window.foni, $ = function (id) { return document.getElementById(id); }, C = TT.catalog;
  var state = await T.getState(); if (!state) return;
  var applied = state.cfg, draft = Object.assign({}, applied), active = state.active, prevT = null, toastT = null, curCat = 'food', fromSite = false, first = !!state.first, nameTyped = !state.first;

  function previewCfg(c) { return Object.assign({}, c, { size: Math.max(0.6, c.size * 0.72), born: c.age === 'grow' ? (c.born || Date.now()) : null }); }
  var stage = TT.stage.mount({ container: $('stage'), config: previewCfg(draft), demo: true, floorMargin: 44, dock: true, dockPosition: 'top', seed: 11,
    onRemove: function (kind) { draft = C.sanitize(Object.assign({}, draft, (function () { var p = {}; p[kind] = null; return p; })())); form.setConfig(draft); stage.setConfig(previewCfg(draft)); render(); } });
  var OBJ_KEYS = ['basket', 'bowlFood', 'bowlWater', 'bowl', 'toy', 'basketX', 'bowlX'];
  var WATCH = ['color', 'name', 'sex', 'age', 'size', 'basket', 'bowlFood', 'bowlWater', 'toy', 'bandana', 'collar', 'speech', 'look'];

  var form = TT.configurator.create({
    container: $('form'), config: draft, objects: false, size: false, noAge: true,
    onChange: function (c) {
      var keep = {}; OBJ_KEYS.forEach(function (k) { keep[k] = draft[k]; });
      draft = C.sanitize(Object.assign({}, c, keep, { born: applied.born })); schedulePreview(); render();
    }
  });

  $('form').addEventListener('input', function (e) { if (e.target && e.target.classList && e.target.classList.contains('tt-input')) { nameTyped = !!String(e.target.value).trim(); render(); } });
  function dirty(key) { return key ? JSON.stringify(draft[key]) !== JSON.stringify(applied[key]) : WATCH.some(function (k) { return JSON.stringify(draft[k]) !== JSON.stringify(applied[k]); }); }
  function schedulePreview() { clearTimeout(prevT); prevT = setTimeout(function () { stage.setConfig(previewCfg(draft)); }, 160); }
  function toast(msg) { var t = $('toast'); t.textContent = msg; t.hidden = false; clearTimeout(toastT); toastT = setTimeout(function () { t.hidden = true; }, 3200); }
  function esc(s) { return String(s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); }
  function btn(label, cls, fn) { var b = document.createElement('button'); b.type = 'button'; b.className = 'tt-btn ' + (cls || ''); b.textContent = label; b.onclick = fn; return b; }

  function confirmBox(title, text, okLabel) {
    return new Promise(function (res) {
      $('mTitle').textContent = title; $('mText').textContent = text; $('mOk').textContent = okLabel; $('modal').hidden = false; $('mCancel').focus();
      function done(v) { $('modal').hidden = true; $('mOk').onclick = $('mCancel').onclick = null; document.removeEventListener('keydown', onKey); res(v); }
      function onKey(e) { if (e.key === 'Escape') done(false); }
      document.addEventListener('keydown', onKey);
      $('mOk').onclick = function () { done(true); }; $('mCancel').onclick = function () { done(false); };
    });
  }

  // ---------- taille (chien + objets) ----------
  var SZ = [{ id: 1.0, t: 'Petit' }, { id: C.SIZE_STD, t: 'Standard' }, { id: 1.45, t: 'Grand' }], rng = $('szRange');
  rng.min = C.SIZE_MIN; rng.max = C.SIZE_MAX;
  function sizeName(v) { return v < 1.05 ? 'Petit' : v < 1.3 ? 'Standard' : v < 1.5 ? 'Grand' : 'Très grand'; }
  function setSize(v) { draft = C.sanitize(Object.assign({}, draft, { size: v })); form.setConfig(draft); schedulePreview(); render(); }
  rng.addEventListener('input', function () { setSize(+rng.value); });
  SZ.forEach(function (z) { var b = document.createElement('button'); b.type = 'button'; b.className = 'tt-chip'; b.textContent = z.t; b.dataset.v = z.id; b.onclick = function () { setSize(z.id); }; $('szPresets').appendChild(b); });
  function syncSize() {
    if (document.activeElement !== rng) rng.value = draft.size; else if (+rng.value !== draft.size) rng.value = draft.size;
    $('szLabel').textContent = sizeName(draft.size) + (Math.abs(draft.size - C.SIZE_STD) < 0.03 ? ' · recommandé' : '');
    [].forEach.call($('szPresets').children, function (b) { b.classList.toggle('tt-on', Math.abs(+b.dataset.v - draft.size) < 0.03); });
  }

  // ---------- objets : icônes de catégories + vignettes de choix ----------
  var ICON = {
    food: '<svg viewBox="0 0 40 40" aria-hidden="true"><ellipse cx="20" cy="31" rx="14" ry="3" fill="#00000014"/><path d="M6 20h28l-3 11a3 3 0 0 1-3 2H12a3 3 0 0 1-3-2z" fill="#d9703b"/><ellipse cx="20" cy="20" rx="14" ry="3.6" fill="#a8461c"/><g fill="#8a5226"><circle cx="13" cy="17" r="2.4"/><circle cx="19" cy="14.6" r="2.6"/><circle cx="25.5" cy="16.6" r="2.4"/><circle cx="21" cy="18.4" r="2.2"/></g></svg>',
    water: '<svg viewBox="0 0 40 40" aria-hidden="true"><ellipse cx="20" cy="31" rx="14" ry="3" fill="#00000014"/><path d="M6 20h28l-3 11a3 3 0 0 1-3 2H12a3 3 0 0 1-3-2z" fill="#6eaae0"/><ellipse cx="20" cy="20" rx="14" ry="3.6" fill="#4a86c4"/><path d="M20 6c4 5 6 8 6 11a6 6 0 0 1-12 0c0-3 2-6 6-11z" fill="#9ddcf8" stroke="#4aa6de" stroke-width="1.4"/></svg>',
    toy: '<svg viewBox="0 0 40 40" aria-hidden="true"><circle cx="20" cy="21" r="13" fill="#d6e84a"/><path d="M8.5 15c6 4 6 14 0 18M31.5 9c-6 4-6 14 0 18" fill="none" stroke="#fff" stroke-width="2" transform="translate(0 -1)"/><ellipse cx="14" cy="14" rx="4" ry="2.4" fill="#fff" opacity=".35"/></svg>',
    basket: '<svg viewBox="0 0 40 40" aria-hidden="true"><ellipse cx="20" cy="32" rx="16" ry="3" fill="#00000014"/><path d="M4 22c0-5 4-8 8-8h16c4 0 8 3 8 8v8a3 3 0 0 1-3 3H7a3 3 0 0 1-3-3z" fill="#c8996a"/><path d="M8 22c0-3 2-5 5-5h14c3 0 5 2 5 5v4H8z" fill="#e3c39b"/><path d="M4 26h32" stroke="#a87a4a" stroke-width="1.6"/></svg>'
  };
  var CATS = [
    { id: 'food', label: 'Croquettes', key: 'bowlFood', none: false },
    { id: 'water', label: 'Eau', key: 'bowlWater', none: false },
    { id: 'toy', label: 'Jouet', key: 'toy', none: true },
    { id: 'basket', label: 'Panier', key: 'basket', none: true }
  ];
  function drawTile(cat, id, cv) {
    var x = cv.getContext('2d'), S = TT.scene; cv.width = 216; cv.height = 128; x.scale(2, 2);
    x.fillStyle = 'rgba(0,0,0,0.045)'; x.fillRect(0, 54, 108, 10);
    try {
      if (id == null) { x.fillStyle = '#b9a893'; x.font = '700 30px system-ui'; x.textAlign = 'center'; x.textBaseline = 'middle'; x.fillText('∅', 54, 32); return; }
      if (cat.id === 'food') S.drawBowl(x, id, { x: 54, food: 1, water: 0 }, 1.0, 54, 0, draft.bowlWater);
      else if (cat.id === 'water') S.drawBowl(x, draft.bowlFood, { x: 54, food: 0, water: 1 }, 1.0, 54, 0, id);
      else if (cat.id === 'toy') { x.translate(54, 33); S.drawToy(x, { kind: id, x: 0, y: 0, rot: id.indexOf('bone') >= 0 ? -0.55 : 0 }, 2.7); }
      else S.drawBasket(x, id, 54, 0.5, 56, null);
    } catch (e) { x.fillStyle = '#b9a893'; x.fillText('?', 54, 32); }
  }
  function options(cat) {
    var list = cat.id === 'food' || cat.id === 'water' ? C.BOWLS : cat.id === 'toy' ? C.TOYS : C.BASKETS;
    var o = list.map(function (b) { return { id: b.id, name: b.name }; });
    return cat.none ? [{ id: null, name: cat.id === 'toy' ? 'Aucun jouet' : 'Aucun panier' }].concat(o) : o;
  }
  function renderObjects() {
    var cats = $('cats'), tiles = $('tiles'); cats.innerHTML = ''; tiles.innerHTML = ''; [].forEach.call(document.querySelectorAll('#deco .removed'), function (n) { n.remove(); });
    CATS.forEach(function (cat) {
      var b = document.createElement('button'); b.type = 'button'; b.className = 'cat'; b.setAttribute('role', 'tab'); b.setAttribute('aria-selected', String(cat.id === curCat));
      b.innerHTML = ICON[cat.id] + '<span>' + esc(cat.label) + '</span><span class="chg">' + (dirty(cat.key) ? 'à appliquer' : '') + '</span>';
      b.onclick = function () { curCat = cat.id; renderObjects(); };
      cats.appendChild(b);
    });
    var cur = CATS.filter(function (c) { return c.id === curCat; })[0];
    if (cur.none && draft[cur.key] == null) {
      var note = document.createElement('p'); note.className = 'removed';
      note.textContent = cur.id === 'toy' ? 'Le jouet est retiré de l’écran. Choisis un modèle ci-dessous pour le remettre.' : 'Le panier est retiré de l’écran : ' + (draft.name || 'ton chien') + ' s’allonge directement par terre. Choisis un modèle ci-dessous pour le remettre.';
      tiles.parentNode.insertBefore(note, tiles);
    }
    options(cur).forEach(function (o) {
      var t = document.createElement('button'); t.type = 'button'; t.className = 'tile' + (draft[cur.key] === o.id ? ' on' : ''); t.setAttribute('aria-pressed', String(draft[cur.key] === o.id)); t.setAttribute('aria-label', o.name);
      var cv = document.createElement('canvas'); t.appendChild(cv); var l = document.createElement('span'); l.textContent = o.name; t.appendChild(l);
      t.onclick = function () {
        draft = C.sanitize(Object.assign({}, draft, (function () { var p = {}; p[cur.key] = o.id; if (cur.key === 'bowlFood') p.bowl = o.id; return p; })()));
        form.setConfig(draft); schedulePreview(); render();
      };
      tiles.appendChild(t); drawTile(cur, o.id, cv);
    });
  }

  // ---------- colonne de gauche + barre « Appliquer » ----------
  function render() {
    var name = draft.name || 'Biscuit', now = Date.now(), PR = C.pronouns(draft), aName = applied.name || 'Biscuit';
    $('title').textContent = active ? aName : 'Bienvenue 👋';
    $('subtitle').textContent = active ? C.ageLabel(applied, now) : 'Ton compagnon est prêt à apparaître.';
    $('status').innerHTML = active
      ? '<span class="dot on"></span><b>' + esc(aName) + ' est sur ton écran.</b><small>' + C.pronouns(applied).Il + ' revient tout seul à chaque démarrage de l’ordinateur.</small>'
      : '<span class="dot"></span><b>' + esc(name) + ' t’attend.</b><small>Clique sur le bouton pour ' + PR.le + ' faire apparaître sur ton écran. Tu pourras ' + PR.le + ' remettre au repos quand tu veux.</small>';
    var needName = first && !active && !nameTyped;
    $('ident').classList.toggle('first', !active);
    $('identTitle').textContent = active ? 'Son nom et son style' : 'Comment s’appelle ton chien ?';
    $('identHint').innerHTML = active ? 'Change son nom, ou passe du golden réaliste au petit chien animé (et inversement) quand tu veux : choisis, puis clique sur « Appliquer les modifications ».'
      : 'Choisis son <b>nom</b> et son <b>style</b> : un vrai golden filmé, ou un petit chien animé tout mignon, en plusieurs couleurs. Tu pourras tout changer plus tard, ici.' + (needName ? ' <span class="need-name">Écris d’abord son nom.</span>' : '');
    var a = $('actions'); a.innerHTML = '';
    if (!active) {
      var goBtn = btn('Faire apparaître ' + name, 'tt-accent', async function () {
        var s = await T.activate(draft); if (s) { state = s; applied = s.cfg; draft = Object.assign({}, applied); active = true; first = false; form.setConfig(draft); render(); toast(esc2(applied.name) + ' arrive sur ton écran 🐾'); }
      });
      goBtn.disabled = needName; a.appendChild(goBtn);
      a.appendChild(btn('Quitter l’application', 'tt-ghost', async function () { await T.quit(); }));
    } else if (applied.age !== 'adult' && C.growthAt(applied, now) < 1) {
      a.appendChild(btn(C.pronouns(applied).Le + ' faire grandir maintenant', 'tt-ghost', async function () {
        if (!(await confirmBox(C.pronouns(applied).Le + ' faire grandir maintenant ?', aName + ' deviendra adulte tout de suite. Ça ne se défait pas.', 'Oui, ' + C.pronouns(applied).il + ' grandit'))) return;
        var s = await T.growNow(); if (s) { state = s; applied = s.cfg; draft = Object.assign({}, applied); form.setConfig(draft); stage.setConfig(previewCfg(draft)); stage.scene.growUp(3); render(); }
      }));
    }
    var r = $('rest'); r.hidden = !active;
    if (active) {
      var PA = C.pronouns(applied);
      r.innerHTML = '<b>Besoin de calme ?</b>' + esc(aName) + ' peut aller se reposer : ' + PA.il + ' disparaît de l’écran. ' + PA.Il + ' reste prêt' + PA.e + ' : tu peux ' + PA.le + ' faire réapparaître à tout moment, ici.';
      r.appendChild(btn('Mettre ' + aName + ' au repos', 'tt-ghost', async function () {
        var s = await T.deactivate(); if (s) { state = s; active = false; render(); toast(aName + ' se repose. Fais-' + PA.le + ' réapparaître quand tu veux 💤'); }
      }));
    }
    var isDirty = dirty();
    $('applybar').hidden = !isDirty;
    $('applyMsg').textContent = fromSite ? 'Chien du site reçu : à appliquer' : 'Modifications pas encore appliquées';
    $('applyBtn').disabled = !isDirty;
    syncSize(); renderObjects();
  }
  function esc2(s) { return String(s || 'Biscuit'); }

  $('applyBtn').onclick = async function () {
    var fresh = await T.getState(); var pos = fresh && fresh.cfg ? fresh.cfg : {};
    var next = Object.assign({}, draft, { basketX: pos.basketX == null ? null : pos.basketX, bowlX: pos.bowlX == null ? null : pos.bowlX, born: applied.born });   // les positions posées à la souris sont conservées
    var s = await T.saveConfig(next); if (!s) return;
    state = s; applied = s.cfg; draft = Object.assign({}, applied); fromSite = false; form.setConfig(draft); render(); toast(active ? 'C’est appliqué : regarde ton écran ✨' : 'Enregistré 👍');
  };
  $('cancelBtn').onclick = function () { draft = Object.assign({}, applied); fromSite = false; form.setConfig(draft); stage.setConfig(previewCfg(draft)); render(); };

  function loadFromSite(c) {
    if (!c) return false;
    draft = Object.assign({}, c, { born: applied.born, basketX: applied.basketX, bowlX: applied.bowlX }); fromSite = true; if (c.name && c.name !== 'Biscuit') nameTyped = true;
    form.setConfig(draft); stage.setConfig(previewCfg(draft)); render(); toast('Chien du site chargé 🐕' + (active ? ' : clique sur « Appliquer »' : ''));
    return true;
  }
  $('codeBtn').onclick = async function () {
    var c = await T.importCode($('code').value), m = $('codeMsg');
    if (c) { m.textContent = 'Code reconnu !'; m.className = 'tt-hint ok'; loadFromSite(c); $('code').value = ''; } else { m.textContent = 'Code illisible. Copie-le en entier depuis le site.'; m.className = 'tt-hint err'; }
  };
  $('code').addEventListener('keydown', function (e) { if (e.key === 'Enter') $('codeBtn').click(); });
  T.onDeepLink(function (c) { loadFromSite(c); });
  // ---------- nouveautés & mises à jour (catalogue envoyé depuis le site) ----------
  var KIND_ICON = { object: '🧺', coat: '🎨', animal: '🐾', other: '✨' };
  async function loadNews(manual) {
    var s = null; try { s = await T.getStore(); } catch (e) { /* noop */ }
    var list = $('newsList'), ban = $('updBanner'), msg = $('newsMsg'); list.innerHTML = '';
    if (!s) { msg.textContent = 'Impossible de lire les nouveautés pour l’instant.'; return; }
    ban.hidden = !s.appUpdate;
    if (s.appUpdate) {
      ban.innerHTML = '<span>Une nouvelle version de FONI est disponible (' + esc(s.app.latest) + ').<small>' + esc(s.app.notes || 'Tu as la version ' + s.current + '.') + '</small></span>';
      if (s.app.url) ban.appendChild(btn('Télécharger', 'tt-accent', function () { T.openExternal(s.app.url); }));
    }
    s.items.forEach(function (it) {
      var d = document.createElement('div'); d.className = 'ni';
      d.innerHTML = '<span class="ic">' + (KIND_ICON[it.kind] || '✨') + '</span><div><b>' + esc(it.name) + (it.isNew ? '<span class="badge new">Nouveau</span>' : '') + '</b><small>' + esc(it.text) + '</small></div>';
      var right = document.createElement('div'); right.style.cssText = 'display:flex;gap:8px;align-items:center';
      var bd = document.createElement('span'); bd.className = 'badge ' + it.status; bd.textContent = it.status === 'free' ? 'Gratuit' : it.status === 'paid' ? (it.price || 'Payant') : 'Bientôt'; right.appendChild(bd);
      if (it.url && it.status !== 'soon') right.appendChild(btn(it.status === 'free' ? 'Obtenir' : 'Découvrir', 'tt-ghost', function () { T.openExternal(it.url); }));
      d.appendChild(right); list.appendChild(d);
    });
    msg.textContent = s.source === 'online' ? 'À jour (' + (s.updated || '') + ').' : s.configured ? 'Hors ligne : dernière liste connue affichée.' : 'Liste incluse dans l’appli. Les nouveautés arriveront ici dès qu’elles seront publiées.';
    if (manual) toast(s.appUpdate ? 'Nouvelle version disponible !' : 'Tout est à jour 👍');
  }
  $('newsBtn').onclick = function () { loadNews(true); };
  loadNews(false); setInterval(function () { loadNews(false); }, 6 * 3600 * 1000);
  // quand le panier ou le jouet est enlevé / déplacé directement sur l'écran (clic droit, glisser), le panneau le sait
  async function syncFromMain() {
    var s = null; try { s = await T.getState(); } catch (e) { /* noop */ } if (!s || !s.cfg) return;
    var changed = false; applied = Object.assign({}, applied);
    ['basket', 'toy', 'basketX', 'bowlX', 'look', 'color', 'breed'].forEach(function (k) {
      if (JSON.stringify(s.cfg[k]) !== JSON.stringify(applied[k])) { if (JSON.stringify(draft[k]) === JSON.stringify(applied[k])) draft[k] = s.cfg[k]; applied[k] = s.cfg[k]; changed = true; }
    });
    active = s.active; if (changed) { form.setConfig(draft); schedulePreview(); render(); }
  }
  T.onLook(function (c) { applied = Object.assign({}, applied, { look: c.look, color: c.color, breed: c.breed }); draft = Object.assign({}, draft, { look: c.look, color: c.color, breed: c.breed }); form.setConfig(draft); stage.setConfig(previewCfg(draft)); render(); });
  window.addEventListener('focus', syncFromMain); setInterval(syncFromMain, 4000);
  setInterval(function () { if (!dirty()) render(); }, 60000);                      // met à jour « adulte dans N jours »
  render();
})();
