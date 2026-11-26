// Capture du site (bureau + mobile) pour vérification visuelle.
const puppeteer = require('puppeteer-core'), path = require('path'), http = require('http'), fs = require('fs');
const root = path.resolve(__dirname, '..', 'site'); const mime = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml' };
const srv = http.createServer((q, r) => { let p = path.join(root, decodeURIComponent(q.url.split('?')[0])); if (p.endsWith('/')) p += 'index.html'; fs.readFile(p, (e, d) => { if (e) { r.writeHead(404); r.end(); } else { r.writeHead(200, { 'Content-Type': mime[path.extname(p)] || 'application/octet-stream' }); r.end(d); } }); });
(async () => {
  await new Promise(r => srv.listen(0, r)); const port = srv.address().port, out = process.argv[2] || '/tmp/site';
  const b = await puppeteer.launch({ executablePath: '/usr/bin/google-chrome', args: ['--no-sandbox', '--disable-gpu'], headless: 'new' });
  const errs = []; 
  for (const [name, vp] of [['desktop', { width: 1360, height: 900 }], ['mobile', { width: 390, height: 844, isMobile: true, deviceScaleFactor: 2 }]]) {
    const p = await b.newPage(); p.on('pageerror', e => errs.push(name + ' ' + e.message)); p.on('console', m => { if (m.type() === 'error') errs.push(name + ' console: ' + m.text()); });
    await p.setViewport(vp); await p.goto('http://127.0.0.1:' + port + '/', { waitUntil: 'networkidle0' }); await new Promise(r => setTimeout(r, 4000));
    await p.screenshot({ path: out + '-' + name + '-hero.png' });
    await p.evaluate(() => document.getElementById('creer').scrollIntoView()); await new Promise(r => setTimeout(r, 3500));
    await p.screenshot({ path: out + '-' + name + '-build.png' });
    await p.close();
  }
  console.log(errs.length ? errs.join('\n') : 'aucune erreur JS'); await b.close(); srv.close();
})();
