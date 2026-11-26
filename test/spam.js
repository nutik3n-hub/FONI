// Clics en rafale : le chien ne doit jamais être coupé ; les demandes passent l'une après l'autre, les doublons sont ignorés.
const scene = require('../shared/scene.js');
let seed = 3; const rng = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
let fails = 0; const fail = m => { fails++; console.log('ÉCHEC', m); };
const s = scene.create({ config: { breed: 'golden', color: 'caramel', age: 'adult', name: 'FONI', basket: 'wicker', bowl: 'red', toy: 'tennis' }, width: 1440, height: 400, floorY: 396, demo: false, rng });
for (let i = 0; i < 60 * 8; i++) s.update(1 / 60, { userIdle: 0 });          // laisse-le s'installer
const eps = []; let last = null, t0 = 0;
const T = 60 * 70;
for (let i = 0; i < T; i++) {
  if (i < 120) { if (i % 6 === 0) s.ptrState.dbl = true; if (i % 9 === 0) s.ptrState.release = { vx: 0, vy: 0 }; if (i % 20 === 0) s.ptrState.bkDbl = true; }   // 2 s de clics frénétiques
  s.update(1 / 60, { userIdle: 0 });
  const m = s.brain.mode + (s.brain.sub ? '/' + s.brain.sub : '');
  if (m !== last) { if (last) eps.push([last, +(i / 60 - t0).toFixed(1)]); last = m; t0 = i / 60; }
}
const names = eps.map(e => e[0] + ':' + e[1]).join('  ');
console.log(names.slice(0, 900));
const reacts = eps.filter(e => e[0].startsWith('react')), plays = eps.filter(e => e[0].startsWith('play') || e[0].startsWith('chew'));
const gotos = eps.filter(e => e[0] === 'sleep/goto');
console.log('réactions', reacts.length, 'jeux', plays.length, 'vers le panier', gotos.length);
if (reacts.length > 2) fail('trop de réactions : ' + reacts.length);
if (gotos.length > 1) fail('panier demandé plusieurs fois');
reacts.forEach(e => { if (e[1] < 2.0) fail('réaction coupée (' + e[1] + ' s)'); });
console.log(fails ? 'ÉCHEC' : 'OK'); process.exit(fails ? 1 : 0);
