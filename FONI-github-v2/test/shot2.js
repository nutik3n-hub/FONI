// Usage: node test/shot.js out.png "query" [width] [height]
const puppeteer = require('puppeteer-core');
const path = require('path');
(async () => {
  const [out, query, w, h] = process.argv.slice(2);
  const b = await puppeteer.launch({ executablePath: '/usr/bin/google-chrome', args: ['--no-sandbox', '--disable-gpu'], headless: 'new' });
  const p = await b.newPage();
  p.on('pageerror', e => console.log('PAGEERROR', e.message));
  p.on('console', m => { if (m.type() === 'error') console.log('CONSOLE', m.text()); });
  await p.setViewport({ width: +w || 1400, height: +h || 800, deviceScaleFactor: 1 });
  await p.goto('file://' + path.resolve(__dirname, 'scene.html') + '?' + query);
  await p.waitForFunction('window.__done === true', { timeout: 120000 });
  const errs = await p.evaluate('window.__errors'); if (errs.length) console.log('ERRORS:\n' + errs.join('\n'));
  const lg = await p.evaluate('window.__log || []'); if (lg.length) console.log(lg.join('\n'));
  const used = await p.evaluate('window.__used || {}'); if (process.env.USED) console.log('USED', JSON.stringify(used));
  const dim = await p.evaluate("[document.getElementById('c').width, document.getElementById('c').height]");
  await p.screenshot({ path: out, clip: { x: 0, y: 0, width: dim[0], height: dim[1] } });
  await b.close(); console.log('ok', out, dim.join('x'));
})().catch(e => { console.error(e); process.exit(1); });
