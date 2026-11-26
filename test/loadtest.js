// Connexion lente simulée : le chien ne doit jamais jouer un clip à moitié chargé (sinon : coupures, images manquantes, pas de transition).
const puppeteer = require('puppeteer-core'), path = require('path');
(async () => {
  const b = await puppeteer.launch({ executablePath: '/usr/bin/google-chrome', args: ['--no-sandbox', '--disable-gpu', '--allow-file-access-from-files'], headless: 'new' });
  const p = await b.newPage(); await p.setRequestInterception(true);
  p.on('request', r => { if (/\.webp/.test(r.url())) setTimeout(() => r.continue(), 15 + Math.random() * 45); else r.continue(); });
  p.on('pageerror', e => console.log('PAGEERROR', e.message));
  await p.goto('file://' + path.resolve(__dirname, 'loadtest.html'));
  await p.waitForFunction('window.__done === true', { timeout: 90000 });
  const r = await p.evaluate('window.__r'); console.log(JSON.stringify(r));
  await b.close();
  if (r.bad > 0) { console.log('ÉCHEC : clips joués avant d\'être chargés :', r.bad); process.exit(1); }
  console.log('OK : aucun clip joué à moitié chargé ; premier affichage à', r.firstReady && r.firstReady.toFixed(1), 's');
})().catch(e => { console.error(e); process.exit(1); });
