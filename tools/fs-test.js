'use strict';
// Próba na prawdziwych systemach plików (Linux, root): utwórz obraz, wgraj pliki, skasuj, odzyskaj, porównaj SHA-256.
const fs = require('fs'), path = require('path'), os = require('os'), { execFileSync } = require('child_process'), crypto = require('crypto');
const { Engine } = require('../desktop/lib/engine');
const SRC = process.argv[2], W = fs.mkdtempSync(path.join(os.tmpdir(), 'frt-')), sh = (c, ...a) => execFileSync(c, a, { stdio: ['ignore', 'pipe', 'pipe'] });
const sha = (p) => crypto.createHash('sha256').update(fs.readFileSync(p)).digest('hex');
const walk = (d, r = '') => fs.readdirSync(path.join(d, r), { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? walk(d, path.join(r, e.name)) : [path.join(r, e.name)]));
const want = new Map(walk(SRC).map((f) => [f, sha(path.join(SRC, f))]));
const FS = { NTFS: ['mkfs.ntfs', '-q', '-F', '-f'], FAT32: ['mkfs.vfat', '-F', '32', '-s', '1'], FAT16: ['mkfs.vfat', '-F', '16'], exFAT: ['mkfs.exfat'] };
async function run(name, mode) {
  const img = path.join(W, name + '.img'), mnt = path.join(W, 'mnt'); fs.mkdirSync(mnt, { recursive: true }); fs.writeFileSync(img, ''); fs.truncateSync(img, 128 << 20); sh(...FS[name], img);
  const mount = () => (name === 'exFAT' ? (() => { const l = sh('losetup', '--find', '--show', img).toString().trim(); try { sh('mount', '-t', 'exfat', l, mnt); } catch { sh('mount.exfat-fuse', l, mnt); } return l; })() : (sh('mount', '-o', 'loop', img, mnt), null));
  const big = path.join(W, 'zostaje.bin'); fs.writeFileSync(big, crypto.randomBytes(3e6)); const keep = sha(big);
  if (name.startsWith('FAT')) { // przez mtools; Windows przy kasowaniu na FAT32 zeruje starszą połowę numeru klastra, co tu naśladujemy
    sh('mcopy', '-i', img, big, '::'); sh('mcopy', '-s', '-m', '-i', img, ...fs.readdirSync(SRC).map((f) => path.join(SRC, f)), '::');
    for (const e of fs.readdirSync(SRC, { withFileTypes: true })) sh(e.isDirectory() ? 'mdeltree' : 'mdel', '-i', img, '::' + e.name);
    if (name === 'FAT32') { const b = fs.readFileSync(img); let n = 0; const d = b.readUInt16LE(14) * 512 + 2 * b.readUInt32LE(36) * 512; for (let o = d; o + 32 <= b.length; o += 32) if (b[o] === 0xE5 && b[o + 11] !== 15 && !(b[o + 11] & 0xC0) && /^[A-Z0-9~_ -]{10}$/.test(b.toString('latin1', o + 1, o + 11)) && b.readUInt16LE(o + 20) < 8) { if (b.readUInt16LE(o + 20)) n++; b.writeUInt16LE(0, o + 20); } fs.writeFileSync(img, b); if (mode === 'fast') console.log('  wyzerowane numery klastrów: ' + n); }
  } else {
    let l = mount(); const um = () => { sh('sync'); sh('umount', mnt); if (l) sh('losetup', '-d', l); };
    fs.copyFileSync(big, path.join(mnt, 'zostaje.bin')); sh('cp', '-r', SRC + '/.', mnt); um();
    l = mount(); for (const e of fs.readdirSync(mnt)) if (e !== 'zostaje.bin' && e !== 'System Volume Information') fs.rmSync(path.join(mnt, e), { recursive: true }); um();
  }
  if (mode === 'format') sh(...FS[name], img);
  const before = sha(img), e = new Engine(), s = await e.scan({ source: { path: img, label: name }, deep: mode !== 'fast' }); const dest = path.join(W, name + mode); e.select({ all: {}, on: true }); const r = await e.recover({ dest });
  if (sha(img) !== before) throw new Error('skan zmienił nośnik!');
  const got = new Map(walk(dest).map((f) => [f, sha(path.join(dest, f))])), by = new Set(got.values()); let names = 0, content = 0; const miss = [];
  for (const [f, h] of want) { if (got.get(f) === h) names++; else if (by.has(h)) content++; else miss.push(f); }
  if (mode !== 'format' && by.has(keep)) throw new Error('odzyskano istniejący plik');
  console.log(`${name.padEnd(6)}${mode.padEnd(7)} pliki ${want.size}: z nazwą i folderem ${names}, tylko zawartość ${content}, brak ${miss.length} ${miss.join(', ')} | wyniki ${s.count} ${JSON.stringify(s.quality)} błędy ${r.errors.length}`); return { names, content, miss };
}
(async () => { let bad = 0; const only = process.argv[3]; for (const n of Object.keys(FS)) for (const m of ['fast', 'deep', 'format']) { if (only && n !== only) continue; try { const r = await run(n, m); if (process.env.DUMP) console.log(r); if (m === 'deep' && r.names + r.content < want.size - 1) bad++; } catch (e) { bad++; console.log(n, m, 'BŁĄD', e.stderr ? e.stderr.toString() : e.stack); try { sh('umount', path.join(W, 'mnt')); } catch { /* nie był podłączony */ } } } fs.rmSync(W, { recursive: true, force: true }); process.exit(bad ? 1 : 0); })();
