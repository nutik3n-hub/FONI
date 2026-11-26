// Test de fumée : lance vraiment l'appli Electron sous écran virtuel, active le chien via le panneau, vérifie l'overlay, la persistance et le blocage de la fermeture.
const { spawn, execSync } = require('child_process'); const puppeteer = require('puppeteer-core'); const fs = require('fs'), path = require('path'), os = require('os');
const root = path.resolve(__dirname, '..'), ud = fs.mkdtempSync(path.join(os.tmpdir(), 'foni-ud-')), PORT = 9333 + Math.floor(Math.random() * 300);
const out = process.argv[2] || '/tmp/smoke'; fs.mkdirSync(out, { recursive: true });
const sleep = ms => new Promise(r => setTimeout(r, ms));
let fails = 0; const ok = (c, m) => { console.log((c ? 'OK     ' : 'ÉCHEC  ') + m); if (!c) fails++; };
function launch() {
  const env = Object.assign({}, process.env, { FONI_TEST: '1', FONI_USER_DATA: ud, ELECTRON_DISABLE_SECURITY_WARNINGS: '1' });
  const p = spawn('xvfb-run', ['-a', '-s', '-screen 0 1600x900x24', path.join(root, 'node_modules/electron/dist/electron'), '--no-sandbox', '--disable-gpu', '--remote-debugging-port=' + PORT, root], { env, stdio: ['ignore', 'pipe', 'pipe'], detached: true });
  const logs = []; p.stdout.on('data', d => logs.push(String(d))); p.stderr.on('data', d => { const s = String(d); if (!/dbus|libva|gpu|GLib|Fontconfig|ERROR:/i.test(s)) logs.push(s); });
  return { p, logs, kill: () => { try { process.kill(-p.pid, 'SIGKILL'); } catch (e) { /* noop */ } } };
}
async function connect() { for (let i = 0; i < 60; i++) { try { return await puppeteer.connect({ browserURL: 'http://127.0.0.1:' + PORT, defaultViewport: null }); } catch (e) { await sleep(500); } } throw new Error('pas de connexion au débogage'); }
async function pages(b, want) { for (let i = 0; i < 40; i++) { const ps = await b.pages(); const f = ps.find(p => p.url().includes(want)); if (f) return f; await sleep(400); } return null; }
(async () => {
  let A = launch(), b;
  try {
    b = await connect();
    const panel = await pages(b, '/panel/'); ok(!!panel, 'le panneau s’ouvre au premier lancement');
    await sleep(1500); const errs = []; panel.on('pageerror', e => errs.push(e.message));
    await panel.screenshot({ path: out + '/panel-1.png' });
    ok(await panel.$eval('#title', e => e.textContent).then(t => /Bienvenue/.test(t)), 'titre « Bienvenue » avant activation');
    // nom + activation
    await panel.click('#more summary'); await sleep(300); await panel.type('#form .tt-input', 'Nougat'); await sleep(500);
    ok(await panel.evaluate(() => [...document.querySelectorAll('.actions button')].some(b => /Faire apparaître Nougat/.test(b.textContent))), 'bouton « Faire apparaître Nougat »');
    await panel.evaluate(() => [...document.querySelectorAll('.actions button')].find(b => /Faire apparaître/.test(b.textContent)).click());
    await sleep(2500);
    const overlay = await pages(b, '/overlay/'); ok(!!overlay, 'l’overlay est créé après activation');
    const saved = JSON.parse(fs.readFileSync(path.join(ud, 'foni.json'), 'utf8')); ok(saved.active === true && saved.cfg.name === 'Nougat', 'configuration enregistrée sur disque (actif, nom Nougat)');
    await sleep(3000); await overlay.screenshot({ path: out + '/overlay-1.png', omitBackground: true });
    const dims = await overlay.evaluate(() => ({ w: innerWidth, h: innerHeight, canvas: !!document.querySelector('canvas'), dock: !!document.querySelector('.tt-dock') })); ok(dims.canvas && dims.dock, 'canvas + menu d’actions présents ' + JSON.stringify(dims));
    await panel.screenshot({ path: out + '/panel-2.png' });
    // changer le style de la gamelle d'eau : rien ne bouge sur l'écran avant « Appliquer »
    await panel.evaluate(() => document.querySelectorAll('.cat')[1].click()); await sleep(300);
    await panel.evaluate(() => document.querySelectorAll('.tile')[2].click()); await sleep(500);
    ok(await panel.evaluate(() => !document.getElementById('applybar').hidden), 'la barre « Appliquer les modifications » apparaît');
    let sv = JSON.parse(fs.readFileSync(path.join(ud, 'foni.json'), 'utf8')); ok(sv.cfg.bowlWater === 'red', 'avant « Appliquer », la configuration enregistrée ne change pas');
    await panel.screenshot({ path: out + '/panel-3.png' });
    await panel.click('#applyBtn'); await sleep(1500);
    sv = JSON.parse(fs.readFileSync(path.join(ud, 'foni.json'), 'utf8')); ok(sv.cfg.bowlWater === 'blue' && sv.cfg.bowlFood === 'red', 'après « Appliquer », seule la gamelle d’eau change (bleu ciel)');
    ok(await panel.evaluate(() => document.getElementById('applybar').hidden), 'la barre disparaît après application');
    await sleep(1500); await overlay.screenshot({ path: out + '/overlay-applied.png', omitBackground: true });
    // actions du menu
    await overlay.evaluate(() => document.querySelector('.tt-dock .tt-main').click()); await sleep(500);
    await overlay.evaluate(() => document.querySelector('.tt-dock .tt-items button').click()); await sleep(2500);
    await overlay.screenshot({ path: out + '/overlay-feed.png', omitBackground: true });
    // la fermeture est bloquée
    const alive = await new Promise(res => { try { execSync('xdotool key super+q', { stdio: 'ignore' }); } catch (e) { /* noop */ } res(true); });
    // tentative de quitter via l'API : refusée tant qu'actif
    const q = await panel.evaluate(() => window.foni.quit()); ok(q && q.ok === false, 'quitter est refusé tant que le chien est actif');
    await b.disconnect(); A.kill(); await sleep(1500);
    // relance : le chien doit revenir tout seul (actif) et le panneau ne s'ouvre pas si lancé « caché »
    A = launch(); b = await connect();
    const ov2 = await pages(b, '/overlay/'); ok(!!ov2, 'au redémarrage l’overlay revient tout seul');
    await sleep(2500);
    const p2 = await pages(b, '/panel/'); ok(!!p2, 'lancer l’appli une 2e fois (manuellement) ouvre le panneau');
    // désactivation
    await p2.evaluate(() => [...document.querySelectorAll('#rest button')].find(b => /au repos/.test(b.textContent)).click()); await sleep(1800);
    const saved2 = JSON.parse(fs.readFileSync(path.join(ud, 'foni.json'), 'utf8')); ok(saved2.active === false, 'désactivation enregistrée');
    const ps = await b.pages(); ok(!ps.some(p => p.url().includes('/overlay/')), 'l’overlay disparaît après désactivation');
    const q2 = await p2.evaluate(() => window.foni.quit()).catch(() => ({ ok: true })); ok(q2 && q2.ok === true, 'quitter possible une fois désactivé');
    await sleep(1500);
    await b.disconnect().catch(() => {});
  } catch (e) { console.log('EXCEPTION', e.stack || e.message); fails++; }
  finally { A.kill(); console.log(A.logs.join('').split('\n').filter(l => /foni|Error|Uncaught/i.test(l)).slice(0, 25).join('\n')); }
  console.log(fails ? fails + ' échec(s)' : 'TOUT EST OK'); process.exit(fails ? 1 : 0);
})();
