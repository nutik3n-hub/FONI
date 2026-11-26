#!/usr/bin/env node
/* Copie shared/ vers app/shared et site/shared (l'appli et le site doivent être autonomes une fois empaquetés / hébergés).
 * Lancé automatiquement avant start / build. `node scripts/sync-shared.js --check` échoue si les copies sont périmées. */
const fs = require('fs'), path = require('path');
const root = path.resolve(__dirname, '..'), src = path.join(root, 'shared');
const targets = [path.join(root, 'app', 'shared'), path.join(root, 'site', 'shared')];
const check = process.argv.includes('--check');
let stale = 0;
for (const t of targets) {
  fs.mkdirSync(t, { recursive: true });
  for (const f of fs.readdirSync(src)) {
    const a = path.join(src, f); if (!fs.statSync(a).isFile()) continue;
    const b = path.join(t, f), same = fs.existsSync(b) && fs.readFileSync(a).equals(fs.readFileSync(b));
    if (!same) { stale++; if (!check) fs.copyFileSync(a, b); }
  }
  // fichiers supprimés dans shared/ -> supprimés aussi dans les copies
  for (const f of fs.readdirSync(t)) if (!fs.existsSync(path.join(src, f)) && fs.statSync(path.join(t, f)).isFile()) { stale++; if (!check) fs.unlinkSync(path.join(t, f)); }
}
// packs « Réel » (images) : copiés dans app/ et site/ pour que l'appli empaquetée et le site hébergé soient autonomes
function copyDir(a, b) { fs.mkdirSync(b, { recursive: true }); for (const f of fs.readdirSync(a)) { const x = path.join(a, f), y = path.join(b, f); if (fs.statSync(x).isDirectory()) copyDir(x, y); else if (!fs.existsSync(y) || fs.statSync(y).size !== fs.statSync(x).size || fs.statSync(y).mtimeMs < fs.statSync(x).mtimeMs) { stale++; if (!check) fs.copyFileSync(x, y); } } }
if (fs.existsSync(path.join(root, 'packs'))) for (const t of ['app', 'site']) { const d = path.join(root, t, 'packs'); if (!check && fs.existsSync(d)) fs.rmSync(d, { recursive: true, force: true }); copyDir(path.join(root, 'packs'), d); }
if (check) { if (stale) { console.error(stale + ' fichier(s) partagés périmés : lance `npm run sync`'); process.exit(1); } console.log('shared/ synchronisé'); }
else console.log('shared/ copié vers app/ et site/' + (stale ? ' (' + stale + ' fichier(s) mis à jour)' : ' (déjà à jour)'));
