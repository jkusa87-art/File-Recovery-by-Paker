/* Próba na prawdziwym Windows: dyski VHD z NTFS, FAT32, exFAT i partycją bez systemu plików. Pliki są kasowane, a program odzyskuje je przez swoje okno.
   Sprawdza też blokadę zapisu. Litery podaje tests/dyski.ps1. Użycie (administrator): <electron> tests/windows.cjs N F E R */
const { app, BrowserWindow, dialog, shell } = require('electron'), assert = require('assert'), fs = require('fs'), os = require('os'), path = require('path'), crypto = require('crypto'), { execFileSync } = require('child_process');
const [N, F, X, R] = process.argv.slice(-4), W = fs.mkdtempSync(path.join(os.tmpdir(), 'paker-win-')), APP = process.env.PAKER_APP ? path.resolve(process.env.PAKER_APP) : path.join(__dirname, '..', 'desktop');
app.setPath('userData', path.join(W, 'dane')); process.on('unhandledRejection', (e) => { console.error(e); process.exit(1); }); setTimeout(() => { console.error('Za długo'); process.exit(1); }, 420000);
let open = null, save = null; dialog.showOpenDialog = async () => ({ canceled: !open, filePaths: [open] }); dialog.showSaveDialog = async () => ({ canceled: !save, filePath: save }); shell.openPath = async () => '';
const wait = (ms) => new Promise((r) => setTimeout(r, ms)), sha = (b) => crypto.createHash('sha256').update(b).digest('hex'), walk = (d) => fs.readdirSync(d, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? walk(path.join(d, e.name)) : [path.join(d, e.name)]));
const flush = (l) => execFileSync('powershell.exe', ['-NoProfile', '-Command', `Write-VolumeCache -DriveLetter ${l}`], { stdio: 'inherit' });
const files = { 'Wakacje/żółta łódź.png': Buffer.concat([Buffer.from('89504e470d0a1a0a0000000d49484452', 'hex'), crypto.randomBytes(300000), Buffer.from('0000000049454e44ae426082', 'hex')]), 'Dokumenty/faktura.pdf': Buffer.concat([Buffer.from('%PDF-1.4\n'), crypto.randomBytes(90000), Buffer.from('\n%%EOF\n')]), 'notatka.txt': Buffer.from('krótka notatka') };
require(path.join(APP, 'main.js'));
(async () => {
  await app.whenReady(); let w; for (let i = 0; i < 80 && !((w = BrowserWindow.getAllWindows()[0]) && !w.webContents.isLoading()); i++) await wait(300);
  const api = async (n, a) => { const r = await w.webContents.executeJavaScript(`window.paker.${n}(${JSON.stringify(a) || ''})`, true); return r; }, ok = async (n, a) => { const r = await api(n, a); assert(!r.error, n + ': ' + r.error); return r.ok; };
  let L; for (let i = 0; i < 60; i++) { L = await api('list'); if (L.ok) break; await wait(1000); } L = L.ok; console.log(JSON.stringify(L.drives, null, 1)); assert.equal(L.admin, true);
  const vol = (l) => L.drives.flatMap((d) => d.volumes).find((v) => v.id === 'vol:' + l), diskOf = (l) => L.drives.find((d) => d.volumes.some((v) => v.id === 'vol:' + l)).id;
  assert(vol('C').system, 'C: systemowy'); assert.equal(vol(N).fs, 'NTFS'); assert.equal(vol(F).fs, 'FAT32'); assert.equal(vol(X).fs, 'exFAT'); assert(vol(R) && !vol(R).fs && vol(R).size > 1e6, 'partycja bez systemu plików ma rozmiar');
  for (const l of [N, F, X]) { for (const f in files) { const p = path.join(l + ':\\', f); if (path.dirname(p).length > 3) fs.mkdirSync(path.dirname(p), { recursive: true }); fs.writeFileSync(p, files[f]); } flush(l); for (const f in files) fs.unlinkSync(path.join(l + ':\\', f)); flush(l); }
  const link = path.join(W, 'skrot'); fs.symlinkSync(N + ':\\', link, 'junction'); execFileSync('subst', ['Q:', N + ':\\']);
  for (const [id, l] of [['vol:' + N, N], ['vol:' + F, F], ['vol:' + X, X], [diskOf(N), N], [diskOf(F), F]]) {
    const s = await ok('scan', { id, deep: true }); assert.equal(s.source.bad, 0, 'nieczytelne: ' + s.source.bad); await ok('select', { all: { hideBad: false }, on: true });
    for (const bad of [l + ':\\', l + ':\\nowy\\folder', l === N ? link : l + ':\\', l === N ? 'Q:\\x' : l + ':\\', '\\\\localhost\\' + l + '$\\x']) { open = bad; const d = await ok('pickDest'); assert(d.why === 'SAME' || d.why === 'UNKNOWN', bad + ' → ' + d.why); const r = await api('recover', {}); assert(['SAME', 'UNKNOWN'].includes(r.error), 'zapis na ' + bad + ': ' + JSON.stringify(r)); } assert(!fs.existsSync(l + ':\\nowy'));
    save = l + ':\\wyniki.pakerodz'; assert.equal((await api('save')).error, 'SAME'); assert(!fs.existsSync(save));
    open = path.join(W, 'odzyskane-' + id.replace(/\W/g, '')); assert.equal((await ok('pickDest')).why, '', 'C: dozwolony'); const r = await ok('recover', {}); const got = walk(open).map((f) => [path.relative(open, f), sha(fs.readFileSync(f))]);
    console.log(id, JSON.stringify(s.quality), 'zapisane', r.ok, got.map((g) => g[0]).join(' | ')); for (const f in files) assert(got.some((g) => g[1] === sha(files[f])), `${id}: brak ${f}`); if (l !== F) assert(got.some((g) => g[0].endsWith(path.join('Wakacje', 'żółta łódź.png'))), 'nazwa i folder');
  }
  await ok('scan', { id: 'vol:' + N }); await ok('select', { all: {}, on: true }); open = X + ':\\'; assert.equal((await ok('pickDest')).why, ''); const root = await ok('recover', {}); assert(root.ok >= 3 && !root.errors.length, 'zapis wprost na dysku ' + open + ': ' + JSON.stringify(root)); assert(fs.existsSync(X + ':\\notatka.txt')); // katalog główny pendrive'a
  const raw = await ok('scan', { id: 'vol:' + R, deep: true }); console.log('bez systemu plików:', JSON.stringify(raw));
  save = N + ':\\kopia.img'; assert.equal((await api('makeImage', 'vol:' + N)).error, 'SAME'); save = path.join(W, 'kopia.img'); const im = await ok('makeImage', 'vol:' + N); assert.equal(im.badBytes, 0); const s = await ok('scan', { id: im.id }); assert(s.count >= 3, 'szukanie w kopii');
  save = path.join(W, 'wyniki.pakerodz'); await ok('scan', { id: 'vol:' + N }); await ok('save'); open = save; const back = await ok('load'); assert.equal(back.source.id, 'vol:' + N, 'wczytane wyniki wskazują nośnik'); open = N + ':\\'; assert.equal((await ok('pickDest')).why, 'SAME', 'blokada po wczytaniu');
  execFileSync('subst', ['Q:', '/D']); console.log('Windows: OK (Electron ' + process.versions.electron + ')'); app.exit(0);
})().catch((e) => { try { execFileSync('subst', ['Q:', '/D']); } catch { /* nie było */ } console.error(e); process.exit(1); });
