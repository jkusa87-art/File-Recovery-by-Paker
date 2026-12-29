'use strict';
// Blokada zapisu na skanowanym nośniku i lista źródeł. Układ dysków jest udawany, więc test działa na każdym systemie.
const assert = require('assert'), path = require('path');
const G = require('../lib/guard'), S = require('../lib/sources'), D = require('../lib/drives');
let ok = 0; const jobs = []; const t = (n, f) => jobs.push([n, f]);
const enoent = () => Object.assign(new Error('ENOENT'), { code: 'ENOENT' });

// C: i E: na dysku 0, D: na dysku 1; G: to dysk wirtualny (chmura), którego nie ma na liście
const DEV = { C: 1n, E: 2n, D: 3n, G: 4n }, letters = { C: 0, E: 0, D: 1 };
function winIo(map = {}) { // map: prawdziwe ścieżki i numery woluminów dla wyjątków
  return {
    realpath: async (p) => { if (map[p] === null) throw enoent(); return map[p] ? map[p][0] : p; },
    stat: async (p) => { for (const k in map) if (map[k] && map[k][0] === p) return { dev: map[k][1] }; const l = /^([A-Z]):/i.exec(p); if (!l || DEV[l[1].toUpperCase()] == null) throw enoent(); return { dev: DEV[l[1].toUpperCase()] }; }
  };
}
const vol = (letter) => ({ type: 'volume', letter, index: letters[letter] }), drive = (index) => ({ type: 'drive', index });
const real = path.resolve; const W = async (s, d, m) => { path.resolve = (x) => x; const dn = path.dirname; path.dirname = path.win32.dirname; try { return await G.checkWindows(s, d, letters, winIo(m), 'SERWIS'); } finally { path.resolve = real; path.dirname = dn; } };

t('ten sam wolumin zablokowany, inny dozwolony', async () => { assert.equal(await W(vol('C'), 'C:\\Users\\a'), 'SAME'); assert.equal(await W(vol('C'), 'c:\\x'), 'SAME'); assert.equal(await W(vol('C'), 'D:\\x'), ''); assert.equal(await W(vol('C'), 'E:\\x'), ''); });
t('przy szukaniu na całym dysku zablokowane są wszystkie jego litery', async () => { assert.equal(await W(drive(0), 'C:\\x'), 'SAME'); assert.equal(await W(drive(0), 'E:\\x'), 'SAME'); assert.equal(await W(drive(0), 'D:\\x'), ''); });
t('folder, którego jeszcze nie ma, sprawdzany po istniejącym rodzicu', async () => assert.equal(await W(vol('C'), 'C:\\nowy\\a', { 'C:\\nowy\\a': null, 'C:\\nowy': null }), 'SAME'));
t('dowiązanie z D: prowadzące na C:', async () => assert.equal(await W(vol('C'), 'D:\\skrot', { 'D:\\skrot': ['C:\\cel', 1n] }), 'SAME'));
t('C: udostępniony przez sieć', async () => { assert.equal(await W(vol('C'), 'Z:\\x', { 'Z:\\x': ['\\\\inny\\c$\\x', 1n] }), 'SAME'); assert.equal(await W(vol('C'), 'Z:\\x', { 'Z:\\x': ['\\\\serwis\\d\\x', 9n] }), 'UNKNOWN'); assert.equal(await W(vol('C'), 'Z:\\x', { 'Z:\\x': ['\\\\localhost\\d\\x', 9n] }), 'UNKNOWN'); });
t('prawdziwy dysk sieciowy dozwolony', async () => assert.equal(await W(vol('C'), 'Z:\\x', { 'Z:\\x': ['\\\\nas\\kopie\\x', 9n] }), ''));
t('dysk wirtualny i folder bez dostępu: odmowa', async () => { assert.equal(await W(vol('C'), 'G:\\x'), 'UNKNOWN'); assert.equal(await W(vol('C'), 'Q:\\x'), 'UNKNOWN'); });
t('nośnik podpięty jako folder na innym dysku', async () => assert.equal(await W(drive(1), 'C:\\nosnik', { 'C:\\nosnik': ['C:\\nosnik', 7n] }), 'UNKNOWN'));

const lin = { '/dev/sdb': [100n], '/dev/sdb1': [101n], '/dev/dm-0': [102n], '/dev/mapper/tajne': [102n, '/dev/dm-0'], '/dev/sda1': [50n] };
const lio = (devs) => ({ realpath: async (p) => (lin[p] && lin[p][1]) || p, stat: async (p) => { if (lin[p]) return { rdev: lin[p][0], dev: 1n }; for (const k in devs) if (p.startsWith(k)) return { dev: devs[k], rdev: 0n }; throw enoent(); } });
const L = async (s, d, dev, m) => { path.resolve = (x) => x; try { return await G.checkLinux(s, d, lio({ '/': dev }), async () => m); } finally { path.resolve = real; } };
const sdb = { type: 'drive', path: '/dev/sdb', under: ['/dev/sdb', '/dev/sdb1', '/dev/mapper/tajne'] };
t('Linux: partycja, zaszyfrowany wolumin i btrfs na skanowanym dysku', async () => { assert.equal(await L(sdb, '/mnt/x', 101n, { source: '/dev/sdb1', fstype: 'ext4' }), 'SAME'); assert.equal(await L(sdb, '/mnt/x', 102n, null), 'SAME'); assert.equal(await L(sdb, '/mnt/x', 55n, { source: '/dev/sdb1[/dom]', fstype: 'btrfs' }), 'SAME'); });
t('Linux: inny dysk dozwolony, nieznane miejsce nie', async () => { assert.equal(await L(sdb, '/home/x', 50n, { source: '/dev/sda1', fstype: 'ext4' }), ''); assert.equal(await L(sdb, '/x', 9n, { source: 'overlay', fstype: 'overlay' }), 'UNKNOWN'); assert.equal(await L(sdb, '/x', 9n, null), 'UNKNOWN'); });

t('źródła: ścieżek nie widać w opisie dla okna, rozmiar partycji bez systemu plików', async () => {
  const drives = D.normalizeWindows({ drives: [{ index: 0, model: 'ACME', serial: 'S1', size: 1000000, iface: 'IDE', pnp: '', pd: { MediaType: 'SSD', Size: 1000448 }, volumes: [{ letter: 'C', fs: 'NTFS', size: 900000, free: 1, psize: 950000 }, { letter: 'F', fs: null, size: null, psize: 40960 }] }] });
  assert.equal(drives[0].sizeBytes, 1000448); const m = S.build(drives, { env: { SystemDrive: 'C:' }, platform: 'win32' });
  assert.equal(m.get('vol:C').path, '\\\\.\\C:'); assert.equal(m.get('vol:C').system, true); assert.equal(m.get('vol:F').size, 40960); assert.equal(m.get('vol:C').size, 950000); assert.equal(m.get('win:0').system, true); assert.equal(m.get('win:0').print, 'ACME|S1|1000000');
  m.set('i', S.image('/tajne/kopia.img', 5)); const d = S.describe(m); assert(!/\\\\\.|PHYSICALDRIVE|tajne/i.test(JSON.stringify([d.drives, d.images.map((i) => i.label)]))); assert.equal(d.drives[0].volumes.length, 2);
});
t('ostrzeżenie o stanie dysku tylko przy uszkodzeniu', async () => { const f = (level, key) => S.hurt({ smartInfo: { findings: [{ level, key }] } }); assert.equal(f('bad', 'temp'), false); assert.equal(f('warn', 'wear'), false); assert.equal(f('bad', 'smart'), true); assert.equal(f('warn', 'errors'), true); assert.equal(f('info', 'errors'), false); /* brak danych to nie uszkodzenie */ });
(async () => { for (const [n, f] of jobs) { try { await f(); ok++; console.log('ok   ' + n); } catch (e) { console.log('BŁĄD ' + n + '\n' + e.stack); } } console.log(`${ok}/${jobs.length}`); process.exit(ok === jobs.length ? 0 : 1); })();
