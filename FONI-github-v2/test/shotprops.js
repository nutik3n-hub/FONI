const puppeteer = require('puppeteer-core'), path = require('path');
(async () => {
  const b = await puppeteer.launch({ executablePath: '/usr/bin/google-chrome', args: ['--no-sandbox', '--allow-file-access-from-files'] });
  const pg = await b.newPage(); await pg.setViewport({ width: 1500, height: 760, deviceScaleFactor: +(process.argv[4] || 1) });
  await pg.goto('file://' + path.resolve(__dirname, process.argv[2] || 'props.html')); await pg.waitForFunction('window.__done', { timeout: 20000 });
  console.log('erreurs:', JSON.stringify(await pg.evaluate('window.__errors')));
  await pg.screenshot({ path: process.argv[3] || '/tmp/props.png' }); await b.close();
})();
