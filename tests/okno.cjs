/* Prawdziwe okno programu na obrazie nośnika: szukanie, filtry, podgląd, odzyskanie, zapis i wczytanie wyników, kopia dysku, blokada zapisu.
   Działa też na Electronie 22 (wydanie dla Windows 7). Użycie: cd desktop && <electron> ../tests/okno.cjs <obraz> [folder na zrzuty] */
const { app, BrowserWindow, dialog, shell } = require('electron'), assert = require('assert'), fs = require('fs'), os = require('os'), path = require('path');
const args = process.argv.slice(process.argv.findIndex((a) => a.endsWith('okno.cjs')) + 1), IMG = path.resolve(args[0]), SHOTS = args[1] && path.resolve(args[1]);
const W = fs.mkdtempSync(path.join(os.tmpdir(), 'paker-okno-')); app.setPath('userData', path.join(W, 'dane')); app.setPath('desktop', path.join(W, 'pulpit'));
process.on('unhandledRejection', (e) => { console.error(e); process.exit(1); }); setTimeout(() => { console.error('Za długo'); process.exit(1); }, 240000);
const wait = (ms) => new Promise((r) => setTimeout(r, ms)), errs = [];
app.on('web-contents-created', (_e, wc) => { wc.on('console-message', (e, l, m) => { if (l > 2 && !/net::|Failed to load resource|ResizeObserver loop/.test(m)) errs.push(m); }); wc.on('preload-error', (e, p, x) => errs.push('preload: ' + x)); });
// udawane dyski (jeden jest obrazem) – tylko poza Windows; w Windows test pokazuje prawdziwą listę
const APP = process.env.PAKER_APP ? path.resolve(process.env.PAKER_APP) : path.join(__dirname, '..', 'desktop'); // PAKER_APP: zbudowany app.asar
const drives = require(path.join(APP, 'lib/drives')), guard = require(path.join(APP, 'lib/guard'));
if (process.platform !== 'win32') {
  const sz = fs.statSync(IMG).size, d = (i, o) => ({ id: 'lin:' + i, index: i, sizeBytes: 5e11, devicePath: '/dev/null', busType: 'SATA', under: [], smartInfo: { status: 'good', findings: [] }, ...o });
  drives.listDrives = async () => ({ admin: true, drives: [d(0, { model: 'Samsung SSD 980 1TB', mediaType: 'SSD', sizeBytes: 1e12, volumes: [{ mount: '/', label: 'Windows', fs: 'NTFS', size: 9.3e11, dev: '/dev/c', under: [] }] }), d(1, { model: 'WDC WD10EZEX', mediaType: 'HDD', sizeBytes: 1e12, smartInfo: { status: 'bad', findings: [{ level: 'bad', key: 'errors' }] }, volumes: [{ mount: '', label: 'Zdjęcia', fs: 'NTFS', size: sz, dev: IMG, under: [] }] }), d(2, { model: 'Kingston DataTraveler', mediaType: 'Wymienny', sizeBytes: 6.4e10, volumes: [{ mount: '', label: '', fs: '', size: 6.4e10, dev: '/dev/e', under: [] }] })] });
  drives.readSmart = async (x) => x;
}
let open = null, save = null; dialog.showOpenDialog = async () => ({ canceled: !open, filePaths: open ? [open] : [] }); dialog.showSaveDialog = async () => ({ canceled: !save, filePath: save }); shell.openPath = async () => '';
require(path.join(APP, 'main.js'));
(async () => {
  await app.whenReady(); let w; for (let i = 0; i < 60 && !((w = BrowserWindow.getAllWindows()[0]) && !w.webContents.isLoading()); i++) await wait(300);
  const js = (c) => w.webContents.executeJavaScript(c, true), until = async (c, what) => { for (let i = 0; i < 160; i++) { if (await js(`!!(${c})`)) return; await wait(250); } console.error(await js('document.body.innerText')); throw new Error('Brak: ' + what); };
  const click = (s) => js(`document.querySelector(${JSON.stringify(s)}).click()`), shot = async (n) => { if (SHOTS) { await wait(400); fs.mkdirSync(SHOTS, { recursive: true }); fs.writeFileSync(path.join(SHOTS, n + '.png'), (await w.webContents.capturePage()).toPNG()); } };
  const fits = async (what) => assert.deepEqual(await js(`[...document.querySelectorAll('button,h3,h4,.chk')].filter((e) => e.offsetParent && !e.closest('.sources,.scroll,.start') && (e.getBoundingClientRect().right > innerWidth + 1 || e.getBoundingClientRect().bottom > innerHeight + 1 || e.scrollWidth > e.clientWidth + 2)).map((e) => e.id + ':' + e.textContent)`), [], what);
  const modal = "!document.querySelector('#modal').hidden", ok = async (n = 1) => { await click(`#mBtns button:nth-child(${n})`); await wait(100); };
  await until("!document.querySelector('#refresh').disabled && document.querySelectorAll('.src').length", 'lista dysków'); await shot('1-start');
  if (process.platform !== 'win32') { await js("document.querySelectorAll('.src')[0].click()"); await shot('2-ssd-systemowy'); await js("document.querySelectorAll('.src')[4].click()"); await shot('2-bez-systemu-plikow'); }
  await click('#howTo'); await until("document.querySelector('.guide iframe').src.includes('app=file-recovery&embed=1&g=')", 'instrukcja'); await click('.gx'); assert(!(await js("!!document.querySelector('.guide')")));
  open = IMG; await click('#openImage'); await until("document.querySelector('.src[aria-pressed=true]') && document.querySelector('.src[aria-pressed=true]').dataset.id.startsWith('img:') && !document.querySelector('#fast').disabled", 'otwarty obraz');
  await click('#fast'); await until("!document.querySelector('#vResults').hidden", 'wyniki szybkie'); await until("document.querySelectorAll('#rows .row span').length", 'wiersze'); await shot('3-szybkie');
  await click('#more'); await until("!document.querySelector('#vResults').hidden && document.querySelector('#more').hidden", 'wyniki głębokie');
  assert.equal(await js("document.querySelector('#go').disabled"), true); await click('#allBox'); await until("!document.querySelector('#go').disabled", 'można odzyskać');
  await js("[...document.querySelectorAll('#kinds button')].find((b) => b.dataset.k === 'image').click()"); await until("document.querySelector('#kinds [data-k=image]').getAttribute('aria-pressed') === 'true' && document.querySelector('#rows .row span')", 'zdjęcia'); await wait(400);
  await js("[...document.querySelectorAll('#rows .row')].find((r) => /png|jpg/i.test(r.innerText)).click()"); await until("document.querySelector('#side img')", 'podgląd'); await shot('4-wyniki'); await fits('wyniki');
  assert(!fs.existsSync(path.join(W, 'pulpit')), 'samo szukanie nie tworzy folderu na pulpicie');
  open = path.join(W, 'odzyskane'); await click('#pickDest'); await until(`document.querySelector('#destText').textContent.includes(${JSON.stringify(path.basename(open))})`, 'folder'); await click('#go'); await until(modal, 'koniec zapisu'); await shot('5-gotowe');
  const files = []; (function walk(d) { for (const e of fs.readdirSync(d, { withFileTypes: true })) e.isDirectory() ? walk(path.join(d, e.name)) : files.push(path.join(d, e.name)); })(open); assert(files.length >= 3, 'pliki na dysku: ' + files.length); console.log('odzyskane: ' + files.length); await ok(2);
  save = path.join(W, 'wyniki'); await click('#saveSession'); await until(modal, 'zapis wyników'); await ok(); assert(fs.existsSync(save + '.pakerodz'));
  const n = await js("document.querySelector('#kinds button').textContent"); await click('#back'); await until("!document.querySelector('#vStart').hidden", 'początek');
  open = IMG; await click('#loadSession'); await until(modal, 'zły plik wyników'); await ok(); // obraz to nie plik wyników
  open = save + '.pakerodz'; await click('#loadSession'); await until("!document.querySelector('#vResults').hidden", 'wczytane wyniki'); assert.equal(await js("document.querySelector('#kinds button').textContent"), n);
  save = IMG.replace(/\.[^.]*$/, '') + '.pakerodz'; await click('#back'); await until("!document.querySelector('#vStart').hidden", 'początek po wczytaniu');
  if (process.platform === 'linux') { // źródło z listy dysków: blokada zapisu i kopia nośnika
    await js("[...document.querySelectorAll('.src')].find((b) => /Zdjęcia/.test(b.innerText)).click()"); await shot('6-uszkodzony'); const real = guard.check;
    guard.check = async () => 'SAME'; save = path.join(W, 'kopia'); await click('#copy'); await until(modal, 'blokada kopii'); await shot('7-blokada'); await ok(); assert(!fs.existsSync(save + '.img'));
    await click('#fast'); await until("!document.querySelector('#vResults').hidden && document.querySelector('#destWhy').textContent", 'blokada w wynikach'); await until("document.querySelectorAll('#rows .row span').length", 'wiersze'); await click('#allBox'); await wait(300); assert.equal(await js("document.querySelector('#go').disabled"), true); assert(!fs.existsSync(path.join(W, 'pulpit')), 'zablokowany folder nie powstał');
    assert.equal((await js('window.paker.recover({})')).error, 'SAME'); // także z pominięciem przycisku
    guard.check = async () => ''; await click('#back'); await until(modal, 'niezapisane wyniki'); await shot('8-porzucic'); await ok(2); await until("!document.querySelector('#vStart').hidden", 'początek');
    await click('#copy'); await until(modal, 'kopia gotowa'); await shot('9-kopia'); await ok(1); assert(fs.readFileSync(save + '.img').equals(fs.readFileSync(IMG)), 'kopia identyczna'); guard.check = real;
  }
  for (const l of ['de', 'fr', 'ru', 'zh', 'en', 'pl']) for (const [x, y] of [[900, 620], [1100, 720]]) for (const th of ['light', 'dark']) {
    w.setContentSize(x, y); await js(`localStorage.setItem('paker-lang','${l}'); localStorage.setItem('paker-theme','${th}'); location.reload()`); await wait(300); await until("document.readyState === 'complete' && !document.querySelector('#refresh').disabled && document.querySelectorAll('.src').length", 'okno ' + l);
    assert.equal(await js('document.documentElement.lang + document.documentElement.dataset.theme'), l + th); await js("document.querySelectorAll('.src')[0].click()"); await wait(150); await fits(l + x); assert(await js('document.documentElement.scrollHeight <= innerHeight'), 'bez przewijania strony'); if (l !== 'pl') assert(!/[ąęłśż]/i.test((await js("document.body.innerText")).replace(/Zdjęcia/g, '')), 'polski tekst w ' + l + ': ' + await js("document.body.innerText"));
    if (th === (x === 900 ? 'dark' : 'light')) await shot('jezyk-' + l + '-' + x);
    if (l === 'de' || l === 'ru' || l === 'fr') { await js("[...document.querySelectorAll('.src')].find((b) => /\\.img/.test(b.innerText)).click()"); await click('#fast'); await until("!document.querySelector('#vResults').hidden && document.querySelectorAll('#rows .row span').length", 'wyniki ' + l); await fits('wyniki ' + l + x); assert(await js("(() => { const s = document.querySelector('#scroll'), h = document.querySelector('#thead'); return s.scrollWidth <= s.clientWidth && h.scrollWidth <= h.clientWidth; })()"), 'kolumny się mieszczą'); await shot(`wyniki-${l}-${x}-${th}`); await click('#back'); await until(modal, 'pytanie'); await fits('pytanie ' + l); await ok(2); }
  }
  assert.deepEqual(errs, []); console.log('Okno programu: OK (Electron ' + process.versions.electron + ')'); app.exit(0);
})().catch((e) => { console.error(e, errs); process.exit(1); });
