// Simulation sans affichage : le cerveau + le moteur de rendu (squelette) tournent pendant longtemps.
const catalog = require('../shared/catalog.js'), scene = require('../shared/scene.js');
let seed = 1; const rng = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
let fails = 0; const fail = m => { fails++; console.log('ÉCHEC', m); };
const combos = []; for (const color of ['white', 'caramel', 'brown']) for (const age of ['adult', 'puppy', 'grow']) combos.push(['golden', color, age]);
const BOWLS = catalog.BOWLS.map(b => b.id), BASKETS = catalog.BASKETS.map(b => b.id), TOYS = catalog.TOYS.map(t => t.id);
let ci = 0;
for (const [breed, color, age] of combos) for (const demo of [true, false]) {
  ci++; const col = color;
  const s = scene.create({ config: { breed, color: col, age, name: 'FONI', basket: BASKETS[ci % BASKETS.length], bowl: BOWLS[ci % BOWLS.length], toy: TOYS[ci % TOYS.length] }, width: 1440, height: 400, floorY: 396, demo, rng });
  const modes = {}, subs = {}; let minX = 1e9, maxX = -1e9, evs = {};
  const steps = 60 * 60 * (demo ? 8 : 12);
  for (let i = 0; i < steps; i++) {
    const t = i / 60;
    if (i % 1800 === 700) s.act('feed');
    if (i % 2500 === 1500) s.act('ball');
    if (i % 3700 === 2600) s.act('treat');
    if (i % 5000 === 4200) s.act('call');
    if (i % 6100 === 3000) s.act('water');
    if (i === 20000 && age === 'puppy') s.growUp(3);
    if (i % 2300 === 900) s.brain.moveBasket(rng() * 1700 - 130);              // glisser le panier (même hors écran : doit être borné)
    if (i % 2700 === 1300) { s.brain.moveBowl(rng() * 1700 - 130); const r = s.brain.endDrag('bowl'); if (r.frac != null && !(r.frac >= 0 && r.frac <= 1)) { fail(`fraction gamelle ${r.frac}`); break; } }
    if (i % 2300 === 1100) { const r = s.brain.endDrag('basket'); if (r.frac != null && !(r.frac >= 0 && r.frac <= 1)) { fail(`fraction panier ${r.frac}`); break; } }
    if (i % 4001 === 3999 && (i % 2300 < 900 || i % 2300 > 1100) && s.brain.objs.basket && s.brain.objs.bowl) { const bb = s.brain.objs.basket, ww = s.brain.objs.bowl; if (Math.abs(bb.tx - ww.tx) < 100) { fail(`panier et gamelles superposés ${bb.tx | 0}/${ww.tx | 0} @${i}`); break; } }
    if (i % 3300 === 2100) s.ptrState.release = { vx: (rng() - 0.5) * 120, vy: 0 };            // clic / jouet reposé : le chien y va et joue
    if (i % 3100 === 1700) s.ptrState.bkDbl = true;                              // double-clic sur le panier
    if (i % 2900 === 2000) s.ptrState.dbl = true;                                // double-clic sur le chien (réaction, ou lever du panier)
    if (s.brain.objs.bowl) { const wx = s.brain.objs.bowl.x; if (!(wx >= 0 && wx <= 1440)) { fail(`gamelles hors écran ${wx} @${i}`); break; } }
    if (s.brain.objs.basket) { const bx = s.brain.objs.basket.x; if (!(bx >= 0 && bx <= 1440)) { fail(`panier hors écran ${bx} @${i}`); break; } }
    const st = s.update(1 / 60, { userIdle: (i % 9000) > 6000 ? 200 : 0 });
    st.events.forEach(e => evs[e.type] = (evs[e.type] || 0) + 1);
    modes[st.mode] = (modes[st.mode] || 0) + 1;
    for (const k of ['x', 'speed', 'wag', 'lift']) if (!isFinite(st[k])) { fail(`${breed} NaN ${k} @${i}`); break; }
    minX = Math.min(minX, st.x); maxX = Math.max(maxX, st.x);
    const t0 = s.brain.toys[0]; if (t0 && (!isFinite(t0.x) || !isFinite(t0.y) || t0.x < -5 || t0.x > 1445 || t0.y > 420)) { fail(`jouet hors champ ${t0.x},${t0.y} @${i}`); break; }
    const d = s.dog; if (d.G) { const g = JSON.stringify(d.G.P || {}); if (/null|NaN/.test(g)) { fail(`pose NaN ${breed} @${i}`); break; } }
  }
  if (minX < 0 || maxX > 1440) fail(`${breed} sort de l'écran ${minX}..${maxX}`);
  const need = ['idle', 'walk', 'sleep', 'drink', 'eat', 'play', 'treat', 'call'];
  const miss = need.filter(m => !modes[m]);
  console.log(`${breed}/${col}/${age} ${demo ? 'démo' : 'réel'}: x ${minX | 0}..${maxX | 0} modes`, Object.keys(modes).join(','), miss.length ? '| MANQUE ' + miss : '', JSON.stringify(evs));
  if (miss.length && demo) fail('modes manquants ' + miss);
}
console.log(fails ? fails + ' échec(s)' : 'OK');
process.exit(fails ? 1 : 0);
