'use strict';const LOG=(...a)=>{try{require('fs').appendFileSync('C:/diag.log',new Date().toISOString().slice(11,23)+' '+a.join(' ')+'\n')}catch{}};
require('electron').app.on('child-process-gone',(e,d)=>LOG('child gone',JSON.stringify(d))).on('web-contents-created',(e,w)=>{for(const n of ['did-start-loading','dom-ready','did-finish-load','did-fail-load','render-process-gone','unresponsive','preload-error'])w.on(n,(...a)=>LOG(n,JSON.stringify(a.slice(1)).slice(0,300)));w.on('console-message',(e,l,m)=>LOG('console',m));});
const { app, BrowserWindow, ipcMain, dialog, shell, powerSaveBlocker } = require('electron');
/* Program działa jako administrator, a jego odizolowane procesy okna mają obniżone uprawnienia. Bez tego Windows może żądać dla nich ponownej zgody
   administratora: żaden się wtedy nie uruchamia i program zamyka się po 2 sekundach. Izolacja zostaje włączona. */
if (!process.env.PROBA_BEZ) process.env.__COMPAT_LAYER = 'RunAsInvoker';
require('./menu-pol.js'); // Wklej pod prawym przyciskiem
const calm = require('./zajete.js'); // przed pierwszym ipcMain.handle
const fs = require('fs'), path = require('path');
const saveDir = require('./paker-folder')('Odzyskiwanie plików', 'File Recovery'); // Pulpit/Paker/<nazwa>, do zmiany w ustawieniach
const drivesLib = require('./lib/drives'), sources = require('./lib/sources'), guard = require('./lib/guard');
const { Job } = require('./lib/job'), { freeSpace } = require('./lib/free'), { safe, makeDir } = require('./lib/recover');

const SITE = 'https://pakersoft.com/';
let win = null, list = new Map(), images = new Map(), admin = false;
let source = null;      // nośnik, którego dotyczą bieżące wyniki; jego pilnuje blokada zapisu
let dest = null;        // folder wybrany przez użytkownika w tej sesji (null = folder zapisu z ustawień)
let busy = '', stopping = false, dirty = false, closing = false;

const send = (ch, x) => { try { if (win && !win.isDestroyed()) win.webContents.send(ch, x); } catch { /* okno zamknięte */ } };
const job = new Job((p) => { send('progress', p); if (win && !win.isDestroyed()) win.setProgressBar(p.p > 0 ? Math.min(1, p.p) : 0.001); }, () => { source = null; dirty = false; });
const fail = (code) => { throw new Error(code); };

function createWindow() {
  win = new BrowserWindow({
    width: 1240, height: 860, minWidth: 900, minHeight: 620, backgroundColor: '#455a64',
    title: 'File Recovery by Paker', icon: path.join(__dirname, 'build', 'icon.png'), autoHideMenuBar: true,
    webPreferences: { preload: path.join(__dirname, 'preload.js'), contextIsolation: true, nodeIntegration: false, sandbox: true }
  });
  win.removeMenu();
  win.loadFile(path.join(__dirname, 'renderer', 'index.html'));
  win.webContents.setWindowOpenHandler(({ url }) => { if (url.startsWith('https://')) shell.openExternal(url); return { action: 'deny' }; });
  const page = () => win.webContents.getURL().split('#')[0];
  win.webContents.on('will-navigate', (e, url) => { if (url.split('#')[0] !== page()) e.preventDefault(); }); // zmiana języka przeładowuje własną stronę
  // szukanie potrafi trwać godzinami, więc przypadkowe zamknięcie okna najpierw pyta (drugie kliknięcie X zamyka bez pytania)
  win.on('close', (e) => { if (closing || !(busy || dirty)) return; e.preventDefault(); closing = true; send('ask-close', !!busy); });
  win.on('closed', () => { win = null; });
}

// ───────── polecenia z okna: wynik {ok} albo {error: kod} ─────────
const on = (ch, fn) => ipcMain.handle(ch, async (_e, a) => { try { return { ok: await fn(a) }; } catch (e) { return { error: e.code || e.message || String(e) }; } });
/** Jedno zadanie naraz. Komputer nie zasypia w trakcie. */
async function task(name, fn) {
  if (busy) fail('BUSY');
  busy = name; stopping = false; const block = powerSaveBlocker.start('prevent-app-suspension');
  try { return await fn(); } finally { busy = ''; powerSaveBlocker.stop(block); if (win && !win.isDestroyed()) win.setProgressBar(-1); }
}
const all = () => new Map([...list, ...images]);
const find = (id) => all().get(id) || fail('GONE');
const forJob = (s) => ({ id: s.id, label: s.label, path: s.path, size: s.type === 'image' ? 0 : s.size });
const stampOf = async (s) => { if (s.type !== 'volume' || !s.mount) return ''; try { return String((await fs.promises.stat(s.mount, { bigint: true })).dev); } catch { return ''; } };
const lettersNow = () => { const o = {}; for (const s of list.values()) if (s.type === 'volume' && s.letter) o[s.letter] = s.index; return o; };

/** Ostatnie sprawdzenie tuż przed zapisem: świeża lista liter i pewność, że to wciąż ten sam nośnik. */
async function mustBeElsewhere(src, dir) {
  if (src.type === 'image') return;
  let letters = null;
  if (process.platform === 'win32') {
    let m; try { m = await drivesLib.volumeMap(); } catch { fail('UNKNOWN'); }
    letters = m.letters; if (src.print && m.disks[src.index] !== src.print) fail('OTHER_DRIVE');
    if (src.type === 'volume' && letters[src.letter] !== src.index) fail('OTHER_DRIVE');
  }
  if (src.stamp != null && (await stampOf(src)) !== src.stamp) fail('OTHER_DRIVE');
  const r = await guard.check(src, dir, letters); if (r) fail(r);
}

on('list', async () => {
  if (busy) fail('BUSY');
  const r = await drivesLib.listDrives(); list = sources.build(r.drives); admin = r.admin;
  return { ...sources.describe(all()), admin, platform: process.platform };
});
on('smart', async (id) => { const s = find(id), d = find(s.drive); d.info = await drivesLib.readSmart(d.info); return { id: d.id, hurt: sources.hurt(d.info), smart: d.info.smartInfo.status }; });
async function addImage(file) { const st = await fs.promises.stat(file); if (!st.isFile() || !st.size) fail('SIZE_UNKNOWN'); const s = sources.image(file, st.size); images.set(s.id, s); return s.id; }
on('image:open', async () => {
  const r = await dialog.showOpenDialog(win, { properties: ['openFile'], filters: [{ name: 'IMG', extensions: ['img', 'dd', 'raw', 'bin', 'ima', '001'] }, { name: '*', extensions: ['*'] }] });
  if (r.canceled || !r.filePaths[0]) return null;
  const id = await addImage(r.filePaths[0]); return { id, ...sources.describe(all()) };
});

on('scan', ({ id, deep, resume }) => task('scan', async () => {
  let s = source;
  if (resume) { if (!s) fail('GONE'); } else { s = { ...find(id) }; if (!s.size) fail('SIZE_UNKNOWN'); s.stamp = await stampOf(s); if (stopping) return null; if (!source || source.id !== s.id) dest = null; source = s; dirty = false; }
  const r = await job.run('scan', { source: resume ? undefined : forJob(s), deep: !!deep, resume: !!resume });
  dirty = r.count > 0; return r;
}));
on('stop', () => { stopping = true; job.cancel(); return true; });
const idle = () => { if (busy) fail('BUSY'); };
on('query', (o) => { idle(); return job.run('query', o || {}); });
on('select', (o) => { idle(); return job.run('select', { ids: Array.isArray(o.ids) ? o.ids : undefined, all: o.all, on: !!o.on }); });
on('preview', (id) => { idle(); return job.run('preview', id); });
on('reset', async () => { idle(); await job.run('reset'); source = null; dirty = false; dest = null; return true; });

// ───────── folder zapisu ─────────
/* Tu tylko sprawdzamy. Folder powstaje dopiero przy odzyskiwaniu, bo domyślny leży na pulpicie, czyli zwykle na dysku systemowym,
   a jego utworzenie byłoby już zapisem na nośniku, z którego odzyskujemy. */
async function destState() {
  if (!source) return null;
  const dir = dest || saveDir.current(), why = await guard.check(source, dir, lettersNow());
  if (why && !dest) return { dir: '', why: 'NONE' };
  let free = null; if (!why) { try { free = await freeSpace(await guard.realPlace(dir)); } catch { /* sprawdzi zapis */ } }
  return { dir, why, free };
}
on('dest', destState);
on('dest:pick', async () => {
  const o = { properties: ['openDirectory', 'createDirectory'] }; if (dest) o.defaultPath = dest;
  const r = await dialog.showOpenDialog(win, o); if (!r.canceled && r.filePaths[0]) dest = r.filePaths[0];
  return destState();
});
on('dest:open', async () => { const d = dest || saveDir.current(); if (fs.existsSync(d)) await shell.openPath(d); return true; });

on('recover', ({ folders }) => task('recover', async () => {
  if (!source) fail('GONE');
  const dir = dest || saveDir.current();
  await mustBeElsewhere(source, dir);
  await makeDir(dir);
  await mustBeElsewhere(source, dir); // po utworzeniu: folder jest naprawdę tam, gdzie miał być
  const need = await job.run('picked'), free = await freeSpace(dir); if (free != null && free < need.bytes) fail('ENOSPC');
  const names = {}; for (const k of ['image', 'video', 'audio', 'doc', 'archive', 'other']) names[k] = safe((folders && folders[k]) || k);
  if (stopping) return null;
  return { ...(await job.run('recover', { dest: dir, folders: names })), dir };
}));

const stampName = () => { const d = new Date(), p = (n) => String(n).padStart(2, '0'); return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`; };
/** Okno „Zapisz jako” dla kopii dysku i wyników szukania; zaczyna w folderze, w którym wolno zapisać. */
async function pickFile(src, name, ext, max) {
  let start = dest || saveDir.current(); if (!fs.existsSync(start)) start = path.dirname(path.dirname(start));
  const ok = !(await guard.check(src, start, lettersNow()));
  const r = await dialog.showSaveDialog(win, { defaultPath: ok ? path.join(start, name) : name, filters: [{ name: ext.toUpperCase(), extensions: [ext] }] });
  if (r.canceled || !r.filePath) return null;
  const file = path.extname(r.filePath).toLowerCase() === '.' + ext ? r.filePath : r.filePath + '.' + ext, dir = path.dirname(file);
  await mustBeElsewhere(src, dir);
  if (max) {
    const free = await freeSpace(dir); if (free != null && free < max) fail('ENOSPC');
    const letter = /^([a-z]):/i.exec(await guard.realPlace(dir)), v = letter && list.get('vol:' + letter[1].toUpperCase()); if (v && /^FAT/i.test(v.fs) && max >= 4294967296) fail('EFBIG');
  }
  return file;
}
on('image:make', (id) => task('image', async () => {
  const s = { ...find(id) }; if (s.type === 'image') fail('GONE'); if (!s.size) fail('SIZE_UNKNOWN'); s.stamp = await stampOf(s);
  const name = safe((s.letter || s.label || 'disk') + '-' + stampName()) + '.img', file = await pickFile(s, name, 'img', s.size); if (!file || stopping) return null;
  if (fs.existsSync(file)) fail('EEXIST');
  const r = await job.run('image', { source: forJob(s), dest: file }); if (r.cancelled) return { cancelled: true };
  return { ...r, id: await addImage(file), file, ...sources.describe(all()) };
}));
on('session:save', () => task('save', async () => {
  if (!source) fail('GONE');
  const file = await pickFile(source, safe((source.letter || source.label || 'disk') + '-' + stampName()) + '.pakerodz', 'pakerodz'); if (!file) return null;
  if (source.type === 'image' && await guard.sameFile(source.path, file)) fail('SAME');
  await job.run('save', file); dirty = false; return true;
}));
on('session:load', () => task('load', async () => {
  const r = await dialog.showOpenDialog(win, { properties: ['openFile'], filters: [{ name: 'PAKERODZ', extensions: ['pakerodz'] }] }); if (r.canceled || !r.filePaths[0]) return null;
  const can = [...all().values()].filter((s) => s.size); send('state', 'load');
  const s = await job.run('load', { file: r.filePaths[0], sources: can.map(forJob) }); // przy błędzie poprzednie wyniki zostają
  const found = find(s.source.id); source = { ...found, stamp: await stampOf(found) }; dest = null; dirty = false; return s;
}));

on('site', () => shell.openExternal(SITE));
on('close', (yes) => { if (!yes) { closing = false; return false; } closing = true; job.cancel(); if (win) win.close(); return true; });

if (!app.requestSingleInstanceLock()) app.quit();
else {
  app.on('second-instance', () => { if (win) { if (win.isMinimized()) win.restore(); win.focus(); } });
  app.whenReady().then(() => {
    createWindow();
    // znalezionych plików nie zapisujemy po cichu: kopia mogłaby trafić na dysk, z którego odzyskujemy, i coś na nim nadpisać. Z wynikami program odmawia.
    const work = require('./praca.js')({ app, window: () => win, idle: calm, may: () => !busy && !dirty, end: () => job.stop() }); work.restore(); // aktualizacja otwartego programu
    require('./wznowienie.js')(app, work.save);
    app.on('activate', () => { if (!BrowserWindow.getAllWindows().length) createWindow(); });
  });
  // zatrzymany zapis zdąży usunąć niedokończony plik
  app.on('window-all-closed', async () => { for (let i = 0; i < 50 && busy; i++) await new Promise((r) => setTimeout(r, 100)); await job.stop(); app.quit(); });
}
