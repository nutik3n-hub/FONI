// Capture du panneau hors Electron (API simulée) : node test/panel-shot.js out.png [active] [cat]
const puppeteer = require('puppeteer-core'), path = require('path');
(async () => {
  const [out, active, cat] = process.argv.slice(2);
  const b = await puppeteer.launch({ executablePath: '/usr/bin/google-chrome', args: ['--no-sandbox', '--disable-gpu', '--allow-file-access-from-files'], headless: 'new' });
  const p = await b.newPage(); p.on('pageerror', e => console.log('PAGEERROR', e.message)); p.on('console', m => { if (m.type() === 'error') console.log('CONSOLE', m.text()); });
  await p.setViewport({ width: 1080, height: +(process.env.H || 780), deviceScaleFactor: 1 });
  await p.evaluateOnNewDocument((act) => {
    let st = { cfg: { v: 1, breed: 'golden', color: 'caramel', name: 'Nougat', basket: 'linen', basketSide: 'right', bowl: 'red', bowlFood: 'red', bowlWater: 'red', toy: 'tennis', collar: 'red', bandana: null, size: 1.3, speech: true, age: 'adult', sex: 'male', look: 'real' }, active: act === 'active', version: '1', platform: 'linux', packaged: false, now: Date.now() };
    window.foni = new Proxy({ getState: async () => st, saveConfig: async c => { st = Object.assign({}, st, { cfg: c }); return st; }, activate: async c => { st = Object.assign({}, st, { cfg: c, active: true }); return st; }, deactivate: async () => { st = Object.assign({}, st, { active: false }); return st; }, importCode: async () => null, getStore: async () => ({ source: 'online', configured: true, current: '1.0.0', appUpdate: true, updated: '2026-12-01', app: { latest: '1.1.0', url: 'https://example.org/dl', notes: 'Nouveaux paniers et correctifs.' }, items: [{ id: 'a', kind: 'object', name: 'Panier velours', text: 'Un panier doux et chic.', status: 'free', price: '', url: 'https://example.org/a', isNew: true }, { id: 'b', kind: 'coat', name: 'Pelage roux', text: 'Un golden roux.', status: 'paid', price: '1,99 €', url: 'https://example.org/b' }, { id: 'c', kind: 'animal', name: 'Autres animaux', text: 'Bientôt.', status: 'soon' }] }) }, { get: (t, k) => k in t ? t[k] : (() => {}) });
  }, active);
  await p.goto('file://' + path.resolve(__dirname, '../app/panel/index.html'));
  await new Promise(r => setTimeout(r, 1500));
  if (cat) { await p.evaluate(c => document.querySelectorAll('.cat')[+c].click(), cat); await new Promise(r => setTimeout(r, 300)); await p.evaluate(() => document.querySelectorAll('.tile')[1].click()); await new Promise(r => setTimeout(r, 600)); }
  await p.screenshot({ path: out }); await b.close(); console.log('ok', out);
})();
