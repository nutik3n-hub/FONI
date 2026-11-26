/* FONI — catalogue des races, couleurs, accessoires + validation/encodage de la configuration.
 * Fichier UMD : fonctionne dans le navigateur (window.TT.catalog) et dans Node (require).
 * Tout est « data-driven » : pour ajouter une race/couleur/accessoire, on édite ce fichier. */
(function (root, factory) {
  var api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  else { root.TT = root.TT || {}; root.TT.catalog = api; }
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  // Palette : chaque région = [clair, base, ombre]
  // shape : proportions de la race (unités canoniques : garrot du berger allemand = 100)
  // Pelage « dessin animé » : une teinte de base + ventre/museau clairs + contour ; les trois nuances habituelles sont dérivées.
  function toonColor(id, name, t) {
    function tri(b, a) { return [mixHex(b, '#ffffff', 0.28), b, mixHex(b, a || '#3a2010', 0.28)]; }
    return { id: id, name: name, swatch: t.patch || t.base, toon: t,
      body: tri(t.base), belly: tri(t.belly), leg: tri(t.sock || t.base), head: tri(t.base), muzzle: tri(t.muzzle), ear: tri(t.ear), tail: tri(t.base),
      nose: '#2a1e1c', eye: '#241410', feather: t.base };
  }
  function mixHex(a, b, k) {
    function p(h) { h = h.replace('#', ''); return [parseInt(h.substr(0, 2), 16), parseInt(h.substr(2, 2), 16), parseInt(h.substr(4, 2), 16)]; }
    var x = p(a), y = p(b), o = x.map(function (v, i) { return Math.round(v + (y[i] - v) * k); });
    return '#' + o.map(function (v) { return (v < 16 ? '0' : '') + v.toString(16); }).join('');
  }
  var BREEDS = [
    {
      id: 'golden', name: 'Golden Retriever', emoji: '🐕',
      blurb: 'Doux, joueur, tout en plumes.',
      shape: {
        scale: 0.98, torso: 108, chest: 62, tuck: 6, slope: 0.0, neck: 36, neckW: 47, legScale: 0.9,
        head: { skull: 24, skullL: 35, muzzle: 30, muzzleH: 15.5, stop: 0.6, jowl: 1.0 },
        ear: { type: 'floppy', len: 40, w: 24, set: 0.35 },
        tail: { len: 72, w: 15, type: 'plume', carry: 0.12, feather: 1 },
        legs: { fw: 12.5, hw: 20, paw: 1.2 },
        feather: 1.0, ruff: 0.7, wavy: 0.7
      },
      colors: [
        { id: 'caramel', name: 'Caramel', swatch: '#D6A25E',
          body: ['#F0CB8C', '#DCAA64', '#B07B36'], belly: ['#F6D9A3', '#E6BC7C', '#BF8D4B'], leg: ['#EDC684', '#D8A25A', '#AA7430'],
          head: ['#EBC07C', '#D69F56', '#A8732F'], muzzle: ['#F5DDB0', '#EAC992', '#C99C5E'], ear: ['#DDAA64', '#C48A40', '#945D1F'], tail: ['#F3D096', '#E0B070', '#B6803C'],
          nose: '#241d1b', eye: '#34200f', feather: '#F7DCA6' }
      ]
    },
    {
      // Version « animée » : un petit chien tout mignon, dessiné (pas un golden). Même squelette, mêmes animations.
      id: 'toon', name: 'Toutou', emoji: '🐶', toon: true,
      blurb: 'Un petit chien tout doux, tout rond.',
      shape: {
        scale: 1.15, torso: 38, chest: 44, tuck: 2, slope: 0.0, neck: 14, neckW: 60, legScale: 0.68, toon: true,
        head: { skull: 33, skullL: 40, muzzle: 14, muzzleH: 12, stop: 0.6, jowl: 0 },
        ear: { type: 'floppy', len: 40, w: 30, set: 0.35 },
        tail: { len: 30, w: 14, type: 'sickle', carry: 0.3, feather: 0 },
        legs: { fw: 17, hw: 19, paw: 1.15 },
        feather: 0, ruff: 0, wavy: 0
      },
      colors: [
        toonColor('blanc', 'Blanc', { base: '#FBFBFD', belly: '#FFFFFF', muzzle: '#FFFFFF', ear: '#D9DCE3', edge: '#CDD2DC', cheek: 1 }),
        toonColor('creme', 'Crème', { base: '#F6DFB4', belly: '#FFF4DD', muzzle: '#FFF6E6', ear: '#E5BF86', edge: '#D2AE78', sock: '#FFF4DD' }),
        toonColor('roux', 'Roux', { base: '#F0A25A', belly: '#FFE8C8', muzzle: '#FFEAD0', ear: '#D77A36', edge: '#C47A3C', sock: '#FFE8C8' }),
        toonColor('choco', 'Chocolat', { base: '#9A6642', belly: '#D9B48C', muzzle: '#E6C7A0', ear: '#74452A', edge: '#7B4E30', sock: '#D9B48C' }),
        toonColor('noir', 'Noir et blanc', { base: '#FAFAFC', belly: '#FFFFFF', muzzle: '#FFFFFF', ear: '#34343E', edge: '#C9CDD6', patch: '#34343E', marks: ['back', 'eye', 'tail'] }),
        toonColor('gris', 'Gris bleuté', { base: '#B1BBC9', belly: '#E9EEF4', muzzle: '#F3F6FA', ear: '#8793A6', edge: '#8F9BAE', sock: '#E9EEF4' }),
        toonColor('tache', 'Blanc et caramel', { base: '#FDFAF4', belly: '#FFFFFF', muzzle: '#FFFFFF', ear: '#DDA46A', edge: '#D8D2C6', patch: '#DDA46A', marks: ['back', 'hip', 'eye'] })
      ]
    }
  ];

  // Paniers (vue de côté, légèrement plongeante). wall = hauteur de la paroi avant (unités chien), lift = hauteur dont le chien « monte » dessus.
  var BASKETS = [
    { id: 'wicker', name: 'Osier', kind: 'wicker', swatch: '#c8996a', wall: 22, lift: 9 },
    { id: 'linen', name: 'Lin beige', kind: 'linen', swatch: '#c9ad94', wall: 18, lift: 8 },
    { id: 'plush', name: 'Gris moelleux', kind: 'plush', swatch: '#8f8f95', wall: 21, lift: 10 },
    { id: 'teddy', name: 'Bouclette', kind: 'teddy', swatch: '#c9b59d', wall: 25, lift: 12 }
  ];
  var DEFAULT_BASKET = 'linen';

  // Gamelles (vue de côté, légèrement plongeante) : une double gamelle croquettes + eau, du même modèle. Toujours vides au départ.
  var BOWLS = [
    { id: 'red', name: 'Rouge', kind: 'plastic', body: ['#ee5a49', '#d93c2c', '#ac281c'], rim: '#f4786a', inner: '#a3231a', paw: '#ffffff', swatch: '#d93c2c' },
    { id: 'steel', name: 'Inox', kind: 'steel', body: ['#f4f6f9', '#c3cad3', '#8b94a0'], rim: '#e9edf2', inner: '#7c8591', paw: null, mat: '#9aa1ab', swatch: '#b4bcc6' },
    { id: 'blue', name: 'Bleu ciel', kind: 'ceramic', body: ['#b9e0f8', '#93c8ef', '#6eaae0'], rim: '#cfe9fa', inner: '#78b2e2', paw: '#cde8fb', swatch: '#8cc4ee' },
    { id: 'orange', name: 'Orange', kind: 'plastic', body: ['#ffa43a', '#f78410', '#d4630a'], rim: '#ffe4ac', inner: '#e8700a', paw: '#ffe9bb', swatch: '#f78410' },
    { id: 'cherry', name: 'Rouge laqué', kind: 'glossy', body: ['#e23a33', '#c0221b', '#8f1410'], rim: '#ee524a', inner: '#7a100c', paw: '#6e100c', swatch: '#c0221b' }
  ];
  var TOYS = [
    { id: 'tennis', name: 'Balle de tennis', label: 'Lancer la balle' },
    { id: 'spiky', name: 'Balle à picots', label: 'Lancer la balle à picots' },
    { id: 'yarn', name: 'Pelote de laine', label: 'Lancer la pelote' },
    { id: 'bone', name: 'Os à mâcher', label: 'Lancer l’os' },
    { id: 'whitebone', name: 'Os blanc', label: 'Lancer l’os blanc' },
    { id: 'soccer', name: 'Balle rouge texturée', label: 'Lancer la balle rouge' },
    { id: 'redball', name: 'Balle rouge', label: 'Lancer la balle rouge' }
  ];
  var LEGACY_TOY = { ball: 'tennis', frisbee: 'tennis', duck: 'tennis' };

  var TINTS = [
    { id: 'red', name: 'Rouge', hex: '#d9453b' },
    { id: 'blue', name: 'Bleu', hex: '#3b78d9' },
    { id: 'green', name: 'Vert', hex: '#3fa56a' },
    { id: 'yellow', name: 'Jaune', hex: '#e8b92f' },
    { id: 'pink', name: 'Rose', hex: '#e87aa6' },
    { id: 'purple', name: 'Violet', hex: '#8a5bd6' },
    { id: 'black', name: 'Noir', hex: '#2a2a2e' },
    { id: 'white', name: 'Blanc', hex: '#f4f1ea' }
  ];

  var SIZE_MIN = 0.9, SIZE_MAX = 1.7, SIZE_STD = 1.2, NAME_MAX = 20, GROW_DAYS = 21, AGES = ['grow', 'puppy', 'adult'], AGES_READY = ['adult'];       // chiot et « grandit » : bientôt (packs d'images chiot pas encore faits)

  function byId(list, id) { for (var i = 0; i < list.length; i++) if (list[i].id === id) return list[i]; return null; }
  function getBreed(id) { return byId(BREEDS, id) || BREEDS[0]; }
  function getColor(breedId, colorId) { var b = getBreed(breedId); return byId(b.colors, colorId) || b.colors[0]; }

  /** Niveau de croissance 0 (chiot) … 1 (adulte) à l'instant `now` (ms). En mode « grow », born = moment de l'activation. */
  function growthAt(cfg, now) {
    if (!cfg || cfg.age === 'adult') return 1;
    if (cfg.age === 'puppy') return 0;
    if (!cfg.born) return 0;
    var g = (now - cfg.born) / (GROW_DAYS * 86400000);
    return g < 0 ? 0 : g > 1 ? 1 : g;
  }
  /** Âge lisible en français : « 9 jours », « 2 semaines »… */
  function ageLabel(cfg, now) {
    var g = growthAt(cfg, now);
    if (g >= 1) return 'adulte';
    if (cfg.age === 'puppy') return 'chiot';
    var days = Math.floor(g * GROW_DAYS), left = GROW_DAYS - days;
    return 'chiot · adulte dans ' + left + ' jour' + (left > 1 ? 's' : '');
  }

  /** Mots accordés selon le sexe : p.il = « il »/« elle », p.Il, p.e = « »/« e » (prêt/prête), p.lui… */
  function pronouns(cfg) {
    var f = cfg && cfg.sex === 'female';
    return f ? { il: 'elle', Il: 'Elle', e: 'e', lui: 'elle', son: 'sa', Son: 'Sa', le: 'la', Le: 'La', mot: 'une chienne' } : { il: 'il', Il: 'Il', e: '', lui: 'lui', son: 'son', Son: 'Son', le: 'le', Le: 'Le', mot: 'un chien' };
  }

  function cleanName(s) {
    s = String(s == null ? '' : s).replace(/[\u0000-\u001f\u007f<>&"`\\]/g, ' ').replace(/\s+/g, ' ').trim();
    var arr = Array.from(s); // ne coupe pas un emoji en deux
    if (arr.length > NAME_MAX) arr = arr.slice(0, NAME_MAX);
    return arr.join('').trim();
  }

  function defaultConfig() {
    return { v: 1, breed: 'golden', color: 'caramel', name: 'Biscuit', basket: 'linen', basketSide: 'right', bowl: 'red', bowlFood: 'red', bowlWater: 'red',
      toy: 'tennis', bandana: null, collar: null, size: SIZE_STD, speech: true, age: 'adult', born: null, sex: 'male', look: 'real' };
  }

  /** Valide et complète n'importe quelle entrée : renvoie toujours une configuration sûre. */
  function sanitize(input) {
    var d = defaultConfig(), c = (input && typeof input === 'object') ? input : {};
    var out = {};
    out.v = 1;
    out.look = c.look === 'animated' ? 'animated' : 'real';
    var breed = getBreed(out.look === 'animated' ? 'toon' : 'golden');        // animé = petit chien dessiné ; réel = golden (vraies vidéos)
    out.breed = breed.id;
    out.color = byId(breed.colors, c.color) ? c.color : breed.colors[0].id;          // « real » = vrais chiens (packs d'images) ; « animated » = chien dessiné
    out.sex = c.sex === 'female' ? 'female' : 'male';          // purement affectif : aucun effet sur l'apparence
    var nm = cleanName(c.name);
    out.name = nm || d.name;
    out.basket = (c.basket === null || c.basket === false || c.basket === 'none') ? null : (byId(BASKETS, c.basket) ? c.basket : DEFAULT_BASKET);
    out.basketSide = c.basketSide === 'left' ? 'left' : 'right';
    out.basketX = (typeof c.basketX === 'number' && c.basketX >= 0 && c.basketX <= 1) ? c.basketX : null;
    var noB = function (v) { return v === null || v === false || v === 'none'; };
    if ((noB(c.bowl) && c.bowlFood === undefined && c.bowlWater === undefined) || (noB(c.bowlFood) && noB(c.bowlWater))) { out.bowlFood = out.bowlWater = out.bowl = null; }
    else {                                                              // double gamelle : chaque gamelle a son propre style (nourriture / eau)
      var lb = byId(BOWLS, c.bowl) ? c.bowl : d.bowl;
      out.bowlFood = byId(BOWLS, c.bowlFood) ? c.bowlFood : lb; out.bowlWater = byId(BOWLS, c.bowlWater) ? c.bowlWater : lb; out.bowl = out.bowlFood;
    }
    out.bowlX = (typeof c.bowlX === 'number' && c.bowlX >= 0 && c.bowlX <= 1) ? c.bowlX : null;
    if (typeof c.toy === 'string' && LEGACY_TOY[c.toy]) c = Object.assign({}, c, { toy: LEGACY_TOY[c.toy] });
    out.toy = (c.toy === null || c.toy === false || c.toy === 'none') ? null : (byId(TOYS, c.toy) ? c.toy : (c.toy === undefined ? d.toy : null));
    out.bandana = null;                                           // plus de bandana ni de collier : option retirée
    out.collar = null;
    var sz = Number(c.size); if (!isFinite(sz)) sz = d.size;
    out.size = Math.round(Math.min(SIZE_MAX, Math.max(SIZE_MIN, sz)) * 100) / 100;
    out.speech = c.speech === undefined ? d.speech : !!c.speech;
    out.age = AGES_READY.indexOf(c.age) >= 0 ? c.age : d.age;            // grow = chiot qui grandit en 3 semaines ; puppy = reste chiot ; adult = déjà adulte
    var bn = Number(c.born); out.born = (out.age === 'grow' && isFinite(bn) && bn > 1e12 && bn < 4e12) ? Math.round(bn) : null;
    return out;
  }

  // --- Code partageable (site -> appli) -----------------------------------------------------
  function toB64Url(str) {
    var bytes = new TextEncoder().encode(str), bin = '';
    for (var i = 0; i < bytes.length; i++) bin += String.fromCharCode(bytes[i]);
    var b64 = (typeof btoa === 'function') ? btoa(bin) : Buffer.from(bin, 'binary').toString('base64');
    return b64.replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
  }
  function fromB64Url(s) {
    s = String(s).replace(/-/g, '+').replace(/_/g, '/');
    while (s.length % 4) s += '=';
    var bin = (typeof atob === 'function') ? atob(s) : Buffer.from(s, 'base64').toString('binary');
    var bytes = new Uint8Array(bin.length);
    for (var i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
    return new TextDecoder().decode(bytes);
  }
  function encode(cfg) { return 'TT1.' + toB64Url(JSON.stringify(sanitize(cfg))); }
  /** Retourne une configuration valide ou null si le code est illisible. */
  function decode(code) {
    try {
      code = String(code || '').trim();
      var m = /^TT1\.([A-Za-z0-9_-]{4,2000})$/.exec(code);
      if (!m) return null;
      var obj = JSON.parse(fromB64Url(m[1]));
      if (!obj || typeof obj !== 'object') return null;
      return sanitize(obj);
    } catch (e) { return null; }
  }
  function deepLink(cfg) { return 'foni://setup?c=' + encodeURIComponent(encode(cfg)); }
  function parseDeepLink(url) {
    try {
      var u = new URL(String(url));
      if (u.protocol !== 'foni:') return null;
      var c = u.searchParams.get('c');
      return c ? decode(c) : null;
    } catch (e) { return null; }
  }

  return {
    BREEDS: BREEDS, BASKETS: BASKETS, BOWLS: BOWLS, TOYS: TOYS, TINTS: TINTS, SIZE_MIN: SIZE_MIN, SIZE_MAX: SIZE_MAX, SIZE_STD: SIZE_STD, NAME_MAX: NAME_MAX, GROW_DAYS: GROW_DAYS, AGES: AGES, AGES_READY: AGES_READY, pronouns: pronouns, growthAt: growthAt, ageLabel: ageLabel,
    getBreed: getBreed, getColor: getColor, byId: byId, cleanName: cleanName,
    defaultConfig: defaultConfig, sanitize: sanitize, encode: encode, decode: decode, deepLink: deepLink, parseDeepLink: parseDeepLink
  };
});
