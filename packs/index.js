/* Liste des packs « Réel » installés. Ajoute ici le nom du dossier de chaque pack (voir docs/PACKS-REEL.md).
 * Les packs sont chargés au démarrage ; si la liste est vide, l'option « Réel » n'apparaît pas. */
(function () {
  var list = [
    'golden-caramel-adult', 'golden-white-adult', 'golden-brown-adult'
    // à venir : 'golden-caramel-puppy', 'golden-white-puppy', 'golden-brown-puppy'
  ];
  window.TT = window.TT || {};
  window.TT.packList = list;
  var base = (document.currentScript && document.currentScript.src || '').replace(/index\.js.*$/, '');
  if (window.TT.sprite && window.TT.sprite.setBase) window.TT.sprite.setBase(base);
  // charge le manifeste de chaque pack (enregistre le pack auprès du moteur) — pendant l'analyse de la page, donc avant le démarrage
  list.forEach(function (id) { document.write('<script src="' + base + id + '/manifest.js"><\/script>'); });
})();
