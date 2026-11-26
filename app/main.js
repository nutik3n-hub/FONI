'use strict';
/* FONI — processus principal.
 *  - fenêtre « overlay » transparente, sans bordure, toujours au-dessus, qui laisse passer les clics (sauf sur le chien / le menu)
 *  - démarrage automatique à l'ouverture de session
 *  - impossible de quitter autrement que via « Désactiver » dans le panneau (menu, Cmd+Q, fermeture de fenêtre… ne font que masquer)
 *  - lien magique foni://setup?c=… venant du site */
const { app, BrowserWindow, Tray, Menu, screen, ipcMain, powerMonitor, nativeImage, shell } = require('electron');
const path = require('path');
const fs = require('fs');
const catalog = require('./shared/catalog.js');

const IS_MAC = process.platform === 'darwin', IS_WIN = process.platform === 'win32';
const TEST = process.env.FONI_TEST === '1';
const OVERLAY_H = 460;
const log = (...a) => { if (TEST || process.env.FONI_DEBUG) console.log('[foni]', ...a); };

if (TEST && process.env.FONI_USER_DATA) app.setPath('userData', process.env.FONI_USER_DATA);

// ---------- instance unique + lien profond ----------------------------------------------------------------------
const gotLock = app.requestSingleInstanceLock();
if (!gotLock) { app.quit(); process.exit(0); }
if (!TEST) { try { if (process.defaultApp && process.argv.length >= 2) app.setAsDefaultProtocolClient('foni', process.execPath, [path.resolve(process.argv[1])]); else app.setAsDefaultProtocolClient('foni'); } catch (e) { /* noop */ } }

let allowQuit = false, S = { cfg: catalog.sanitize({}), active: false }, panel = null, overlay = null, tray = null, tickTimer = null, pendingUrl = null, ready = false;

// ---------- stockage --------------------------------------------------------------------------------------------
const storePath = () => path.join(app.getPath('userData'), 'foni.json');
function load() {
  try {
    const j = JSON.parse(fs.readFileSync(storePath(), 'utf8'));
    S.cfg = catalog.sanitize(j && j.cfg); S.active = !!(j && j.active === true); S.first = false;
    if (S.cfg.age === 'grow' && !S.cfg.born) S.cfg.born = Date.now();
  } catch (e) { S = { cfg: catalog.sanitize({}), active: false, first: true }; }       // pas de fichier = tout premier lancement : on demande d'abord le nom du chien
}
function save() {
  try {
    fs.mkdirSync(app.getPath('userData'), { recursive: true });
    const tmp = storePath() + '.tmp'; fs.writeFileSync(tmp, JSON.stringify({ v: 1, cfg: S.cfg, active: S.active }, null, 2)); fs.renameSync(tmp, storePath()); S.first = false;
  } catch (e) { log('save error', e.message); }
}
/** Valide une configuration reçue de l'interface ; conserve ou crée la date de naissance (mode « grandit tout seul »). */
function normalize(next, prev) {
  const c = catalog.sanitize(next);
  if (c.age === 'grow') c.born = (prev && prev.age === 'grow' && prev.born) ? prev.born : Date.now(); else c.born = null;
  return c;
}
const publicState = () => ({ cfg: S.cfg, active: S.active, first: !!S.first, version: app.getVersion(), platform: process.platform, packaged: app.isPackaged, now: Date.now() });

// ---------- démarrage avec l'ordinateur ---------------------------------------------------------------------------
function setLoginItem(on) {
  if (TEST || !app.isPackaged) { log('login item (ignoré hors appli installée):', on); return; }
  try { app.setLoginItemSettings({ openAtLogin: on, openAsHidden: true, args: ['--hidden'] }); } catch (e) { log('login item error', e.message); }
}
const startedHidden = () => process.argv.includes('--hidden') || (IS_MAC && (() => { try { return app.getLoginItemSettings().wasOpenedAtLogin; } catch (e) { return false; } })());

// ---------- overlay ---------------------------------------------------------------------------------------------
function overlayBounds() {
  const wa = screen.getPrimaryDisplay().workArea, h = Math.min(OVERLAY_H, wa.height);
  return { x: wa.x, y: wa.y + wa.height - h, width: wa.width, height: h };
}
const webPrefs = () => ({ preload: path.join(__dirname, 'preload.js'), contextIsolation: true, sandbox: true, nodeIntegration: false, backgroundThrottling: false, spellcheck: false, webSecurity: true });

function lockDown(win) {
  win.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  win.webContents.on('will-navigate', (e, url) => { if (!url.startsWith('file://')) e.preventDefault(); });
  win.webContents.session.setPermissionRequestHandler((_wc, _p, cb) => cb(false));
}

function createOverlay() {
  if (overlay && !overlay.isDestroyed()) return;
  const b = overlayBounds();
  overlay = new BrowserWindow(Object.assign({}, b, {
    transparent: true, frame: false, hasShadow: false, resizable: false, movable: false, minimizable: false, maximizable: false, closable: false, fullscreenable: false,
    focusable: false, skipTaskbar: true, alwaysOnTop: true, show: false, backgroundColor: '#00000000', title: 'FONI',
    type: IS_MAC ? 'panel' : undefined, webPreferences: webPrefs()
  }));
  lockDown(overlay);
  overlay.setAlwaysOnTop(true, IS_MAC ? 'screen-saver' : 'screen-saver', 1);
  try { overlay.setVisibleOnAllWorkspaces(true, { visibleOnFullScreen: true, skipTransformProcessType: true }); } catch (e) { /* noop */ }
  overlay.setIgnoreMouseEvents(true, { forward: true });
  overlay.loadFile(path.join(__dirname, 'overlay', 'index.html'));
  overlay.once('ready-to-show', () => { overlay.showInactive(); overlay.setBounds(overlayBounds()); log('overlay shown'); });
  overlay.on('session-end', () => { allowQuit = true; });
  overlay.webContents.on('render-process-gone', () => { log('overlay crashed -> reload'); setTimeout(() => { if (overlay && !overlay.isDestroyed()) overlay.reload(); }, 800); });
  overlay.on('closed', () => { overlay = null; if (S.active && !allowQuit) setTimeout(createOverlay, 600); });
  if (!tickTimer) tickTimer = setInterval(tick, 80);
}
function destroyOverlay() {
  if (tickTimer) { clearInterval(tickTimer); tickTimer = null; }
  if (overlay && !overlay.isDestroyed()) { const w = overlay; overlay = null; w.setClosable(true); w.destroy(); }
  overlay = null;
}
function tick() {
  if (!overlay || overlay.isDestroyed() || !overlay.isVisible()) return;
  const p = screen.getCursorScreenPoint(), b = overlay.getBounds();
  let idle = 0; try { idle = powerMonitor.getSystemIdleTime(); } catch (e) { /* noop */ }
  overlay.webContents.send('tt:tick', { x: p.x - b.x, y: p.y - b.y, idle });
}
function relayout() { if (overlay && !overlay.isDestroyed()) overlay.setBounds(overlayBounds()); }

// ---------- panneau ---------------------------------------------------------------------------------------------
function createPanel() {
  panel = new BrowserWindow({
    width: 1080, height: 780, minWidth: 920, minHeight: 640, show: false, icon: path.join(__dirname, 'assets', 'icon.png'), title: 'FONI', backgroundColor: '#fff7ea', autoHideMenuBar: true,
    titleBarStyle: IS_MAC ? 'hiddenInset' : 'default', trafficLightPosition: { x: 16, y: 16 }, webPreferences: webPrefs()
  });
  lockDown(panel);
  panel.loadFile(path.join(__dirname, 'panel', 'index.html'));
  panel.once('ready-to-show', () => { panel.show(); });
  panel.on('close', (e) => { if (!allowQuit) { e.preventDefault(); panel.hide(); } });
  panel.on('session-end', () => { allowQuit = true; });
}
function showPanel() {
  if (!panel || panel.isDestroyed()) createPanel();
  else { if (panel.isMinimized()) panel.restore(); panel.show(); panel.focus(); }
  if (IS_MAC) app.focus({ steal: true });
}
const toPanel = (ch, data) => { if (panel && !panel.isDestroyed() && !panel.webContents.isDestroyed()) panel.webContents.send(ch, data); };
const toOverlay = (ch, data) => { if (overlay && !overlay.isDestroyed()) overlay.webContents.send(ch, data); };

// ---------- barre de menus / zone de notification -----------------------------------------------------------------
function trayMenu() {
  const act = (a) => () => toOverlay('tt:action', a), on = S.active;
  // volontairement : pas d'entrée « Quitter » (on ne peut l'enlever que depuis le panneau)
  return Menu.buildFromTemplate([
    { label: 'Ouvrir FONI…', click: showPanel }, { type: 'separator' },
    { label: 'Donner des croquettes', enabled: on && S.cfg.bowl, click: act('feed') }, { label: 'Remplir l’eau', enabled: on && S.cfg.bowl, click: act('water') },
    { label: 'Friandise', enabled: on, click: act('treat') }, { label: 'Lancer le jouet', enabled: on && !!S.cfg.toy, click: act('ball') },
    { label: 'Appeler ' + S.cfg.name, enabled: on, click: act('call') }, { label: 'Faire une sieste', enabled: on, click: act('sleep') }, { type: 'separator' },
    { label: 'Style de ' + S.cfg.name, submenu: [
      { label: 'Golden réaliste', type: 'radio', checked: S.cfg.look === 'real', click: () => setLook('real') },
      { label: 'Petit chien animé', type: 'radio', checked: S.cfg.look === 'animated', click: () => setLook('animated') }
    ] }
  ]);
}
/** Passe du golden réaliste au petit chien animé (ou l'inverse), tout de suite, depuis la barre de menus. */
function setLook(look) {
  if (S.cfg.look === look) return;
  S.cfg = normalize(Object.assign({}, S.cfg, { look: look }), S.cfg); save(); refreshTray();
  if (S.active) toOverlay('tt:config', S.cfg);
  toPanel('tt:look', S.cfg);
}
const refreshTray = () => { if (tray) { try { tray.setContextMenu(trayMenu()); } catch (e) { /* noop */ } } };
function createTray() {
  if (tray) return;
  const dir = path.join(__dirname, 'assets');
  const file = IS_MAC ? 'trayTemplate.png' : 'tray.png';
  let img = nativeImage.createFromPath(path.join(dir, file));
  if (img.isEmpty()) img = nativeImage.createEmpty();
  if (IS_MAC) img.setTemplateImage(true);
  try {
    tray = new Tray(img); tray.setToolTip('FONI');
    tray.setContextMenu(trayMenu());
    tray.on('click', showPanel);
  } catch (e) { log('tray error', e.message); }
}
function buildMenu() {
  if (!IS_MAC) { Menu.setApplicationMenu(null); return; }
  Menu.setApplicationMenu(Menu.buildFromTemplate([
    { label: 'FONI', submenu: [{ label: 'Fermer la fenêtre', accelerator: 'Cmd+W', click: () => { if (panel && !panel.isDestroyed()) panel.hide(); } }] },
    { role: 'editMenu' }
  ]));
}

// ---------- liens profonds -----------------------------------------------------------------------------------------
function handleUrl(url) {
  const cfg = catalog.parseDeepLink(url);
  log('deeplink', cfg ? 'ok' : 'invalide');
  if (!cfg) return;
  showPanel();
  const send = () => toPanel('tt:deeplink', cfg);
  if (panel.webContents.isLoading()) panel.webContents.once('did-finish-load', () => setTimeout(send, 150)); else send();
}
app.on('open-url', (e, url) => { e.preventDefault(); if (ready) handleUrl(url); else pendingUrl = url; });
app.on('second-instance', (_e, argv) => {
  const url = argv.find((a) => /^foni:/i.test(a));
  if (url) handleUrl(url); else showPanel();
});

// ---------- IPC ----------------------------------------------------------------------------------------------------
const trusted = (e) => { try { return e.senderFrame && /^file:\/\//.test(e.senderFrame.url); } catch (x) { return false; } };
ipcMain.handle('tt:get-state', (e) => (trusted(e) ? publicState() : null));
ipcMain.handle('tt:import-code', (e, code) => (trusted(e) ? catalog.decode(code) : null));
ipcMain.handle('tt:save-config', (e, cfg) => {
  if (!trusted(e)) return null;
  S.cfg = normalize(cfg, S.cfg); save(); refreshTray(); if (S.active) toOverlay('tt:config', S.cfg);
  return publicState();
});
ipcMain.handle('tt:activate', (e, cfg) => {
  if (!trusted(e)) return null;
  S.cfg = normalize(cfg || S.cfg, null); S.active = true; save(); setLoginItem(true); createOverlay(); refreshTray();
  log('activated', S.cfg.name, S.cfg.age);
  return publicState();
});
ipcMain.handle('tt:deactivate', (e) => {
  if (!trusted(e)) return null;
  S.active = false; save(); setLoginItem(false); destroyOverlay(); refreshTray();
  log('deactivated');
  return publicState();
});
ipcMain.handle('tt:grow-now', (e) => {
  if (!trusted(e)) return null;
  S.cfg = catalog.sanitize(Object.assign({}, S.cfg, { age: 'adult', born: null })); save();
  if (S.active) toOverlay('tt:grow-now', S.cfg);
  return publicState();
});
ipcMain.handle('tt:quit', (e) => {
  if (!trusted(e)) return null;
  if (S.active) return { ok: false, reason: 'active' };
  allowQuit = true; setImmediate(() => app.quit()); return { ok: true };
});
ipcMain.handle('tt:open-external', (e, url) => { if (trusted(e) && /^https:\/\//.test(String(url))) shell.openExternal(String(url)); });
ipcMain.on('tt:interactive', (e, v) => { if (trusted(e) && overlay && !overlay.isDestroyed() && e.sender === overlay.webContents) overlay.setIgnoreMouseEvents(!v, { forward: true }); });

// ---------- nouveautés & mises à jour (catalogue distant) -----------------------------------------------------------
/* Le fichier store.json est hébergé avec le site : en le modifiant, tu « envoies » des nouveautés (objets, couleurs, animaux — gratuits ou payants)
 * et l'annonce d'une nouvelle version de l'appli, sans que personne n'ait à réinstaller. Adresse : package.json → foni.storeUrl (ou variable FONI_STORE_URL). */
const STORE_URL = process.env.FONI_STORE_URL || ((() => { try { return require('../package.json').foni.storeUrl; } catch (e) { return ''; } })() || '');
const KINDS = ['object', 'coat', 'animal', 'other'], STATUSES = ['free', 'paid', 'soon'];
const cut = (v, n) => String(v == null ? '' : v).replace(/[\u0000-\u001f<>]/g, ' ').trim().slice(0, n);
const httpsUrl = (v) => { try { const u = new URL(String(v)); return u.protocol === 'https:' ? u.href : ''; } catch (e) { return ''; } };
function cleanStore(j) {
  if (!j || typeof j !== 'object' || j.schema !== 1 || !Array.isArray(j.items)) return null;
  const items = j.items.slice(0, 60).map((it) => it && typeof it === 'object' ? {
    id: cut(it.id, 40), kind: KINDS.includes(it.kind) ? it.kind : 'other', name: cut(it.name, 60), text: cut(it.text, 200),
    status: STATUSES.includes(it.status) ? it.status : 'soon', price: cut(it.price, 14), url: httpsUrl(it.url), isNew: it.new === true
  } : null).filter((it) => it && it.id && it.name);
  const a = j.app && typeof j.app === 'object' ? j.app : {};
  return { updated: cut(j.updated, 12), items, app: { latest: /^\d+\.\d+\.\d+$/.test(String(a.latest)) ? String(a.latest) : '', url: httpsUrl(a.url), notes: cut(a.notes, 300) } };
}
const newer = (a, b) => { const x = a.split('.').map(Number), y = b.split('.').map(Number); for (let i = 0; i < 3; i++) { if ((x[i] || 0) !== (y[i] || 0)) return (x[i] || 0) > (y[i] || 0); } return false; };
async function loadStore() {
  const cachePath = path.join(app.getPath('userData'), 'store-cache.json'); let data = null, source = 'bundled';
  try {
    if (STORE_URL && /^https:\/\//.test(STORE_URL)) {
      const r = await fetch(STORE_URL, { signal: AbortSignal.timeout(6000), cache: 'no-store' });
      if (r.ok) { const raw = await r.json(); data = cleanStore(raw); if (data) { source = 'online'; try { fs.mkdirSync(app.getPath('userData'), { recursive: true }); fs.writeFileSync(cachePath, JSON.stringify(raw)); } catch (e) { /* noop */ } } }
    }
  } catch (e) { log('store hors ligne', e.message); }
  if (!data) { try { data = cleanStore(JSON.parse(fs.readFileSync(cachePath, 'utf8'))); if (data) source = 'cache'; } catch (e) { /* pas de cache */ } }
  if (!data) { try { data = cleanStore(JSON.parse(fs.readFileSync(path.join(__dirname, 'shared', 'store.json'), 'utf8'))); } catch (e) { /* noop */ } }
  data = data || { updated: '', items: [], app: { latest: '', url: '', notes: '' } };
  const cur = app.getVersion();
  return Object.assign({ source, configured: !!STORE_URL, current: cur, appUpdate: !!(data.app.latest && newer(data.app.latest, cur)) }, data);
}
ipcMain.handle('tt:get-store', async (e) => (trusted(e) ? loadStore() : null));

// ---------- cycle de vie ------------------------------------------------------------------------------------------
app.on('before-quit', (e) => { if (!allowQuit) { e.preventDefault(); log('quit bloqué'); } });
app.on('window-all-closed', () => { /* on reste en vie : le chien doit rester là */ });
app.on('activate', () => { if (ready) showPanel(); });
try { powerMonitor.on('shutdown', () => { allowQuit = true; }); } catch (e) { /* avant ready sur certaines plateformes */ }

app.whenReady().then(() => {
  ready = true;
  load(); buildMenu(); createTray();
  if (IS_MAC && app.dock) app.dock.hide();
  powerMonitor.on('shutdown', () => { allowQuit = true; });
  for (const ev of ['display-metrics-changed', 'display-added', 'display-removed']) screen.on(ev, relayout);
  if (S.active) { createOverlay(); setLoginItem(true); if (!startedHidden()) showPanel(); } else showPanel();
  const url = pendingUrl || process.argv.find((a) => /^foni:/i.test(a)); pendingUrl = null;
  if (url) setTimeout(() => handleUrl(url), 600);
  log('ready active=' + S.active);
});
