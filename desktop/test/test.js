'use strict';
const assert = require('assert/strict'), fs = require('fs'), path = require('path'), os = require('os'), zlib = require('zlib');
const { lznt1, readBin, decodeRuns } = require('../lib/ntfs'), { safe, target, recoverAll } = require('../lib/recover'), { Reader } = require('../lib/reader'), { Engine } = require('../lib/engine'), { crc32, mergeRuns } = require('../lib/util'), { makeImage } = require('../lib/image'), { parseDir } = require('../lib/fat');
const T = []; const test = (n, f) => T.push([n, f]); const W = fs.mkdtempSync(path.join(os.tmpdir(), 'fr-'));

test('LZNT1: przykład z dokumentacji Microsoftu', () => {
  const src = Buffer.from('38b08846232000204720410010a24701a045204400084501507900c045200524138805b4024a44ef0358028c091601484500be009e000401189000', 'hex');
  assert.equal(lznt1(src, 142).toString('latin1').replace(/\0+$/, ''), 'F# F# G A A G F# E D D E F# F# E E F# F# G A A G F# E D D E F# E D D E E F# D E F# G F# D E F# G F# E D E A F# F# G A A G F# E D D E F# E D D');
});
test('ciągi klastrów: ujemne przesunięcie, dziura, przekroczenie zakresu', () => {
  assert.deepEqual(decodeRuns(Buffer.from('21181034' + '1105f0' + '0103' + '00', 'hex'), 0, 10, 1e6), [{ lcn: 0x3410, len: 24 }, { lcn: 0x3400, len: 5 }, { lcn: -1, len: 3 }]);
  assert.equal(decodeRuns(Buffer.from('2118103400', 'hex'), 0, 5, 100), null);
});
test('opis z Kosza: obie wersje', () => {
  const s = 'C:\\Users\\Ola\\Zdjęcia\\kot.jpg', a = Buffer.alloc(544), b = Buffer.alloc(28 + s.length * 2 + 2);
  a.writeUInt32LE(1); a.write(s, 24, 'utf16le'); b.writeUInt32LE(2); b.writeUInt32LE(s.length + 1, 24); b.write(s, 28, 'utf16le');
  assert.equal(readBin(a), 'Users\\Ola\\Zdjęcia\\kot.jpg'); assert.equal(readBin(b), 'Users\\Ola\\Zdjęcia\\kot.jpg'); assert.equal(readBin(Buffer.alloc(100, 7)), null);
});
test('nazwy plików nie wychodzą poza folder zapisu', () => {
  assert.equal(safe('..'), '_'); assert.equal(safe('a/b\\c:d'), 'a_b_c_d'); assert.equal(safe('CON.txt'), '_CON.txt'); assert.equal(safe('koniec. '), 'koniec'); assert.equal(safe('x'.repeat(300)).length, 200);
  const d = path.resolve(W, 'cel'), t = target(d, { src: 'name', dir: ['..', '..', '?'], name: '../../x' }); assert.ok(path.join(t.dir, t.name).startsWith(d + path.sep));
});
test('nigdy nie nadpisuje istniejącego pliku', async () => {
  const d = path.join(W, 'kolizja'); fs.mkdirSync(d); fs.writeFileSync(path.join(d, 'a.txt'), 'stary'); const f = { src: 'name', dir: [], name: 'a.txt', ext: 'txt', size: 3, runs: [], resident: Buffer.from('new').toString('base64') };
  const r = await recoverAll(null, [f, f], d, {}, () => {}, {}); assert.equal(r.ok, 2); assert.equal(fs.readFileSync(path.join(d, 'a.txt'), 'utf8'), 'stary'); assert.equal(fs.readFileSync(path.join(d, 'a (2).txt'), 'utf8'), 'new'); assert.ok(fs.existsSync(path.join(d, 'a (3).txt')));
});
const badHandle = (buf, from, to) => ({ read: async (b, o, n, p) => { if (p < to && p + n > from) throw Object.assign(new Error('x'), { code: 'EIO' }); return { bytesRead: buf.copy(b, o, p, Math.min(buf.length, p + n)) }; }, close: async () => {} });
test('uszkodzone sektory: reszta danych zostaje', async () => {
  const buf = require('crypto').randomBytes(1 << 20), rd = new Reader(badHandle(buf, 100000, 100001), buf.length, 'x'), got = await rd.read(0, buf.length), want = Buffer.from(buf); want.fill(0, 98304, 102400);
  assert.ok(got.equals(want)); assert.equal(rd.badBytes, 4096);
  const p = path.join(W, 'kopia.img'), r = await makeImage(rd, p, () => {}, {}); assert.equal(r.badBytes, 4096); assert.ok(fs.readFileSync(p).equals(want));
  await assert.rejects(makeImage(rd, p, () => {}, {}), /EEXIST/); assert.ok(fs.existsSync(p));
});
test('przerwana kopia nośnika nie zostawia pliku', async () => { const p = path.join(W, 'stop.img'); await makeImage(new Reader(badHandle(Buffer.alloc(5e6), -1, -1), 5e6, 'x'), p, () => {}, { cancelled: true }); assert.ok(!fs.existsSync(p)); });
test('FAT: długa nazwa skasowanego pliku odzyskana w całości', () => {
  const sum = (s) => { let x = 0; for (const c of Buffer.from(s, 'latin1')) x = (((x & 1) << 7) + (x >> 1) + c) & 255; return x; }, S = 'WAKACJ~1JPG', b = Buffer.alloc(96), l = Buffer.from('wakacje.jpg\0', 'utf16le'), full = Buffer.concat([l, Buffer.alloc(26 - l.length, 255)]);
  b[0] = 0xE5; b[11] = 15; b[13] = sum(S); full.copy(b, 1, 0, 10); full.copy(b, 14, 10, 22); full.copy(b, 28, 22, 26); b.write(S, 32, 'latin1'); b[32] = 0xE5; b[43] = 32; b.writeUInt16LE(5, 58); b.writeUInt32LE(9, 60);
  const [e] = parseDir(b); assert.equal(e.name, 'wakacje.jpg'); assert.equal(e.del, true); assert.equal(e.lo, 5);
});
const chunk = (t, d) => { const h = Buffer.alloc(8), c = Buffer.alloc(4); h.writeUInt32BE(d.length); h.write(t, 4); c.writeUInt32BE(crc32(Buffer.concat([Buffer.from(t), d]))); return Buffer.concat([h, d, c]); };
const png = (n) => Buffer.concat([Buffer.from('89504e470d0a1a0a', 'hex'), chunk('IHDR', Buffer.alloc(13, 1)), chunk('IDAT', require('crypto').randomBytes(n)), chunk('IEND', Buffer.alloc(0))]);
test('nośnik bez systemu plików: wznowienie, zapis i wczytanie sesji', async () => {
  const files = [png(3e6), png(50000), png(4.5e6), png(9)], img = Buffer.alloc(40 << 20); [512, 9 << 20, 17 << 20, 39 << 20].forEach((o, i) => files[i].copy(img, o)); const p = path.join(W, 'surowy.img'); fs.writeFileSync(p, img);
  const src = { path: p, label: 't' }, e = new Engine((x) => { if (stop && x.stage === 'content' && x.found >= 2) e.cancel(); }); let stop = true; const now = Date.now; let t = now(); Date.now = () => (t += 500);
  const a = await e.scan({ source: src, deep: true }); assert.ok(a.cancelled && a.canResume && a.count < 4); const s = path.join(W, 's.paker-odzysk'); await e.save(s);
  const e2 = new Engine(); await e2.load({ file: s, sources: [src] }); const b = await e2.scan({ deep: true, resume: true }); Date.now = now; assert.equal(b.cancelled, false); assert.equal(b.count, 4); assert.deepEqual(e2.files.map((f) => f.size), files.map((f) => f.length));
  const other = path.join(W, 'inny.img'); fs.writeFileSync(other, Buffer.alloc(1e6)); await assert.rejects(new Engine().load({ file: s, sources: [{ path: other }] }), /OTHER_DRIVE/);
  const o = JSON.parse(zlib.gunzipSync(fs.readFileSync(s))); o.files.push({ name: 'x', ext: 'x', size: 5, runs: [{ off: -7, len: 5 }] }); fs.writeFileSync(s, zlib.gzipSync(JSON.stringify(o))); const n = (await new Engine().load({ file: s, sources: [src] })).count; assert.equal(n, a.count);
});
test('przypadkowe dane nie zawieszają programu i nie udają plików', async () => {
  const b = require('crypto').randomBytes(16 << 20); for (let i = 0; i < b.length; i += 65536) Buffer.from(['ffd8ffe0', '25504446', '504b0304', 'd0cf11e0', '49492a00', '1a45dfa3', '424d0000', '52494646', '4f676753', '494433'][(i / 65536) % 10], 'hex').copy(b, i);
  const p = path.join(W, 'los.img'); fs.writeFileSync(p, b); const e = new Engine(), s = await e.scan({ source: { path: p }, deep: true }); assert.ok(s.count <= 3, 'fałszywe pliki: ' + s.count);
});
test('zaszyfrowany BitLockerem nośnik daje jasny błąd', async () => { const b = Buffer.alloc(1 << 20); b.write('-FVE-FS-', 3); const p = path.join(W, 'bl.img'); fs.writeFileSync(p, b); await assert.rejects(new Engine().scan({ source: { path: p }, deep: true }), /LOCKED/); });
test('silnik nie otwiera skanowanego nośnika do zapisu', () => { for (const f of fs.readdirSync(path.join(__dirname, '../lib'))) if (!['recover.js', 'image.js', 'engine.js', 'store.js'].includes(f)) assert.ok(!/writeFile|createWriteStream|\.write\(|unlink|'r\+'|, 'wx?'/.test(fs.readFileSync(path.join(__dirname, '../lib', f), 'utf8')), f); assert.match(fs.readFileSync(path.join(__dirname, '../lib/reader.js'), 'utf8'), /open\(p, 'r'\)/); });
test('scalanie odcinków', () => assert.deepEqual(mergeRuns([{ off: 0, len: 5 }, { off: 5, len: 5 }, { off: -1, len: 2 }, { off: -1, len: 1 }]), [{ off: 0, len: 10 }, { off: -1, len: 3 }]));
(async () => { let bad = 0; for (const [n, f] of T) { try { await f(); console.log('ok   ' + n); } catch (e) { bad++; console.log('BŁĄD ' + n + '\n' + e.stack); } } fs.rmSync(W, { recursive: true, force: true }); console.log(`${T.length - bad}/${T.length}`); process.exit(bad ? 1 : 0); })();
