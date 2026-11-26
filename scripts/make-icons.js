#!/usr/bin/env node
/* Génère les icônes (app 1024px, barre de menus, favicon) depuis un SVG, via Chrome headless (puppeteer-core). */
const puppeteer = require('puppeteer-core'), fs = require('fs'), path = require('path');
const root = path.resolve(__dirname, '..');
const paw = (fill) => `<g fill="${fill}"><ellipse cx="32" cy="42" rx="13" ry="11"/><ellipse cx="14" cy="29" rx="5.5" ry="7.5" transform="rotate(-18 14 29)"/><ellipse cx="25" cy="17" rx="5.5" ry="8"/><ellipse cx="39" cy="17" rx="5.5" ry="8"/><ellipse cx="50" cy="29" rx="5.5" ry="7.5" transform="rotate(18 50 29)"/></g>`;
const icon = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64"><defs><linearGradient id="g" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#f08a52"/><stop offset="1" stop-color="#d0602d"/></linearGradient></defs><rect x="2" y="2" width="60" height="60" rx="14" fill="url(#g)"/><g transform="translate(32 32) scale(.78) translate(-32 -33)">${paw('#fff7ea')}</g></svg>`;
const tray = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64">${paw('#000')}</svg>`;
(async () => {
  const b = await puppeteer.launch({ executablePath: '/usr/bin/google-chrome', args: ['--no-sandbox'], headless: 'new' }), p = await b.newPage();
  async function png(svg, size, out) { await p.setViewport({ width: size, height: size }); await p.setContent(`<body style="margin:0;background:transparent">${svg.replace('<svg ', `<svg width="${size}" height="${size}" `)}</body>`); await p.screenshot({ path: out, omitBackground: true, clip: { x: 0, y: 0, width: size, height: size } }); console.log('écrit', path.relative(root, out)); }
  fs.mkdirSync(path.join(root, 'build'), { recursive: true }); fs.mkdirSync(path.join(root, 'app/assets'), { recursive: true });
  await png(icon, 1024, path.join(root, 'build/icon.png'));
  await png(icon, 256, path.join(root, 'app/assets/icon.png'));
  await png(tray, 22, path.join(root, 'app/assets/trayTemplate.png')); await png(tray, 44, path.join(root, 'app/assets/trayTemplate@2x.png'));
  await png(icon, 32, path.join(root, 'app/assets/tray.png'));
  await b.close();
})();
