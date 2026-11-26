// Tests du catalogue : configuration par défaut, nettoyage (sanitize), encodage / décodage du lien profond, identifiants valides.
const assert = require('assert'), catalog = require('../shared/catalog.js');
let n = 0; const ok = (c, m) => { assert(c, m); n++; };
const d = catalog.defaultConfig();
ok(d.breed === 'golden', 'golden uniquement'); ok(['caramel'].includes(d.color), 'pelage valide'); ok(d.look === 'real', 'style réel par défaut');
ok(catalog.BREEDS.length === 2 && catalog.getBreed('golden').colors.length === 1, 'golden : 1 pelage (caramel)');
ok(catalog.getBreed('toon').colors.length >= 6, 'toutou animé : plusieurs pelages');
const an = catalog.sanitize({ look: 'animated', color: 'caramel' }); ok(an.breed === 'toon' && catalog.getBreed('toon').colors.some(c => c.id === an.color), 'animé -> toutou, pelage valide');
const an2 = catalog.sanitize({ look: 'animated', color: 'roux' }); ok(an2.color === 'roux', 'pelage animé conservé');
ok(catalog.sanitize({ look: 'real', color: 'roux' }).breed === 'golden' && catalog.sanitize({ look: 'real', color: 'roux' }).color === 'caramel', 'réel -> golden caramel');
ok(catalog.BASKETS.length === 4 && catalog.BOWLS.length === 5 && catalog.TOYS.length === 7, 'paniers / gamelles / jouets');
for (const a of ['grow', 'puppy', 'adult']) ok(catalog.AGES.includes(a), 'âge ' + a);
// sanitize : valeurs inconnues -> valeurs valides
const bad = catalog.sanitize({ breed: 'poodle', color: 'blue', basket: 'nope', bowl: 'x', toy: 'ball', name: '  <b>Rex</b>  ', size: 99, age: 'old', sex: 'robot' });
ok(bad.breed === 'golden' && ['caramel'].includes(bad.color), 'race / couleur'); ok(catalog.BASKETS.some(b => b.id === bad.basket), 'panier ' + bad.basket);
ok(catalog.BOWLS.some(b => b.id === bad.bowl) || bad.bowl === null, 'gamelle'); ok(catalog.TOYS.some(t => t.id === bad.toy), 'jouet ' + bad.toy);
ok(bad.size <= catalog.SIZE_MAX && bad.size >= catalog.SIZE_MIN, 'taille'); ok(catalog.AGES.includes(bad.age), 'âge'); ok(!/[<>]/.test(bad.name) && bad.name.length <= catalog.NAME_MAX, 'nom');
ok(catalog.sanitize({ basket: null }).basket === null, 'pas de panier'); ok(catalog.sanitize({ bowl: null }).bowl === null, 'pas de gamelle');
// aller-retour du lien profond
for (const color of ['caramel']) for (const age of ['grow', 'puppy', 'adult']) { const want = catalog.AGES_READY.includes(age) ? age : 'adult';
  const c = catalog.sanitize({ color, age, name: 'FONI', basket: 'teddy', bowl: 'cherry', toy: 'bone', sex: 'female', basketSide: 'left' });
  const u = catalog.deepLink ? catalog.deepLink(c) : null; if (u) { const r = catalog.parseDeepLink(u); ok(r && r.color === color && r.age === want && r.basket === 'teddy' && r.bowl === 'cherry' && r.toy === 'bone', 'lien profond ' + color + age); }
  const e = catalog.encode(c), back = catalog.decode(e); ok(back.color === color && back.age === want && back.name === 'FONI', 'encode/decode ' + color + age);
  if (age !== 'adult') ok(c.age === 'adult', 'âge pas prêt → adulte (' + age + ')');
}
// croissance : 0 → 1 en GROW_DAYS jours
const born = Date.now() - catalog.GROW_DAYS * 864e5; ok(catalog.growthAt({ age: 'grow', born }, Date.now()) >= 0.99, 'adulte après la croissance');
ok(catalog.growthAt({ age: 'grow', born: Date.now() }, Date.now()) <= 0.01, 'chiot au début'); ok(catalog.growthAt({ age: 'puppy' }, Date.now()) === 0, 'reste chiot'); ok(catalog.growthAt({ age: 'adult' }, Date.now()) === 1, 'adulte');

// --- double gamelle, positions, taille ---
{ const x = catalog.sanitize({ bowl: 'steel' }); ok(x.bowlFood === 'steel' && x.bowlWater === 'steel', 'ancienne config : une seule gamelle → les deux');
  const y = catalog.sanitize({ bowlFood: 'blue', bowlWater: 'orange' }); ok(y.bowlFood === 'blue' && y.bowlWater === 'orange' && y.bowl === 'blue', 'chaque gamelle a son style');
  const z = catalog.sanitize({ bowl: null }); ok(z.bowlFood === null && z.bowlWater === null && z.bowl === null, 'sans gamelle (ancienne config)');
  ok(catalog.sanitize({ bowlFood: 'zzz', bowlWater: 'zzz' }).bowlFood === 'red', 'gamelle inconnue → défaut');
  ok(catalog.sanitize({ basketX: 0.4, bowlX: 0.7 }).bowlX === 0.7 && catalog.sanitize({ basketX: 9, bowlX: -1 }).basketX === null && catalog.sanitize({ bowlX: 'a' }).bowlX === null, 'positions mémorisées bornées');
  ok(catalog.sanitize({}).size === catalog.SIZE_STD && catalog.sanitize({ size: 9 }).size === catalog.SIZE_MAX && catalog.sanitize({ size: 0.1 }).size === catalog.SIZE_MIN, 'taille standard et bornes'); }
console.log('catalog.test : ' + n + ' vérifications OK');
