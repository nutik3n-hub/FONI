'use strict';
/* Overlay : le chien vit ici. La fenêtre laisse passer les clics ; elle ne capte la souris que sur le chien, un jouet ou le menu. */
(async function () {
  var T = window.foni, st0 = await T.getState();
  if (!st0) return;
  var idle = 0, interactive = false, current = st0.cfg;

  var stage = TT.stage.mount({
    container: document.getElementById('root'), config: current, demo: false, floorMargin: 19, dock: true, dockPosition: 'top',
    getIdle: function () { return idle; },
    onWantsPointer: function (v) { setInteractive(v); },
    onRemove: function (kind) {                         // clic droit → « Enlever le panier / le jouet » : effet immédiat, enregistré ; on les remet depuis l'appli
      current = Object.assign({}, current); current[kind] = null; stage.setConfig(current); T.saveConfig(current);
    }
  });

  function setInteractive(v) { v = !!v; if (v !== interactive) { interactive = v; T.setInteractive(v); } }

  // La fenêtre est « transparente aux clics » mais reçoit quand même les déplacements (forward:true) : on décide ici si on capte la souris.
  window.addEventListener('mousemove', function (e) {
    if (e.target && e.target.closest && e.target.closest('.tt-dock')) { setInteractive(true); return; }
    setInteractive(stage.wantsPointer(e.clientX, e.clientY));
  }, true);
  document.addEventListener('mouseleave', function () { if (!stage.scene.brain.toys.some(function (t) { return t.drag; })) setInteractive(false); });
  window.addEventListener('blur', function () { /* fenêtre non focalisable : rien à faire */ });

  // Position globale du curseur + inactivité de l'utilisateur (envoyés par le processus principal)
  T.onTick(function (d) { idle = d.idle || 0; stage.setCursor(d.x, d.y); });

  T.onConfig(function (cfg) {
    var a = current;
    if (JSON.stringify(cfg) === JSON.stringify(a)) return;                  // écho de notre propre enregistrement : rien à refaire
    if ((cfg.basketX !== a.basketX || cfg.bowlX !== a.bowlX) && Object.keys(cfg).every(function (k) { return k === 'basketX' || k === 'bowlX' || JSON.stringify(a[k]) === JSON.stringify(cfg[k]); })) { current = cfg; return; }   // simple déplacement du panier : on ne recrée pas le chien
    var same = ['color', 'name', 'basket', 'basketSide', 'bowl', 'bowlFood', 'bowlWater', 'toy', 'bandana', 'collar', 'size', 'speech'].every(function (k) { return a[k] === cfg[k]; });
    if (same && cfg.age === 'adult' && a.age !== 'adult' && !stage.scene.growing) stage.scene.growUp(); else stage.setConfig(cfg);
    current = cfg;
  });
  // le panier posé par l'utilisateur est mémorisé (position relative à la largeur de l'écran)
  stage.scene.on('basket', function (frac) {
    if (typeof frac !== 'number') return;
    current = Object.assign({}, current, { basketX: Math.round(frac * 1000) / 1000 });
    T.saveConfig(current);
  });
  stage.scene.on('bowl', function (frac) {
    if (typeof frac !== 'number') return;
    current = Object.assign({}, current, { bowlX: Math.round(frac * 1000) / 1000 });
    T.saveConfig(current);
  });
  T.onAction(function (a) { stage.scene.act(a); });
  T.onGrowNow(function (cfg) { stage.scene.growUp(); current = cfg; });
  // quand la croissance animée se termine, la scène ne change rien au fichier : le principal a déjà enregistré « adulte »
})();
