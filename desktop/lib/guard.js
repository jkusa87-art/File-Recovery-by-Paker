'use strict';
/* Blokada zapisu na nośniku, z którego odzyskujemy pliki. Każdy zapisany tam bajt mógłby zniszczyć to, czego szukamy.
   Zasada: zapis przechodzi tylko wtedy, gdy na pewno wiemy, że folder leży gdzie indziej. Niepewność oznacza odmowę.
   Wynik: '' (wolno), 'SAME' (ten sam nośnik) albo 'UNKNOWN' (nie da się ustalić). */
const fs = require('fs'), os = require('os'), path = require('path'), { execFile } = require('child_process');

/** Prawdziwa ścieżka najbliższego istniejącego folderu: rozwija skróty, dowiązania, SUBST i dyski sieciowe. */
async function realPlace(p, io = fs.promises) {
  p = path.resolve(p);
  for (;;) {
    try { return await io.realpath(p); } catch (e) { if (e.code !== 'ENOENT') throw e; const up = path.dirname(p); if (up === p) throw e; p = up; }
  }
}
const devOf = async (p, io) => { try { return (await io.stat(p, { bigint: true })).dev; } catch { return null; } };
const LOCAL = /^(localhost|127\.|::1|0--1|\[::1\]|\.$|\?$)/i;

async function checkWindows(source, dest, letters, io = fs.promises, host = os.hostname()) {
  let real; try { real = await realPlace(dest, io); } catch { return 'UNKNOWN'; }
  const dev = await devOf(real, io); if (dev == null) return 'UNKNOWN';
  const blocked = source.type === 'volume' ? [source.letter] : Object.keys(letters).filter((l) => letters[l] === source.index);
  for (const l of blocked) if ((await devOf(l + ':\\', io)) === dev) return 'SAME';
  const m = /^(?:\\\\\?\\)?([a-z]):/i.exec(real);
  if (!m) {
    const unc = /^\\\\(?:\?\\UNC\\)?([^\\?.][^\\]*)\\/i.exec(real); if (!unc) return 'UNKNOWN';
    return LOCAL.test(unc[1]) || unc[1].split('.')[0].toLowerCase() === host.split('.')[0].toLowerCase() ? 'UNKNOWN' : '';
  }
  const letter = m[1].toUpperCase();
  if (blocked.includes(letter)) return 'SAME';
  if (letters[letter] == null) return 'UNKNOWN'; // dysk wirtualny, np. chmura z pamięcią podręczną na C:
  // nośnik podpięty jako folder: litera wskazuje co innego niż faktyczne miejsce
  return (await devOf(letter + ':\\', io)) === dev ? '' : 'UNKNOWN';
}

const findmnt = (p) => new Promise((ok) => execFile('findmnt', ['-J', '-o', 'SOURCE,FSTYPE', '-T', p], { timeout: 8000 }, (e, out) => { try { ok(JSON.parse(out).filesystems[0]); } catch { ok(null); } }));
async function checkLinux(source, dest, io = fs.promises, mount = findmnt) {
  let real; try { real = await realPlace(dest, io); } catch { return 'UNKNOWN'; }
  const dev = await devOf(real, io), blocked = new Set();
  for (const u of source.under.concat(source.path)) { try { const s = await io.stat(u, { bigint: true }); if (s.rdev === dev) return 'SAME'; blocked.add(await io.realpath(u)); } catch { /* urządzenie zniknęło */ } }
  const f = await mount(real); if (!f) return 'UNKNOWN';
  if (/^(tmpfs|nfs4?|cifs|smb3|fuse\.sshfs)$/.test(f.fstype)) return '';
  const src = String(f.source || '').replace(/\[.*$/, ''); if (!src.startsWith('/dev/')) return 'UNKNOWN';
  let node; try { node = await io.realpath(src); } catch { return 'UNKNOWN'; }
  return blocked.has(node) ? 'SAME' : '';
}

/** letters: { C: 0, D: 1 } – litera → numer dysku (tylko Windows). */
async function check(source, dest, letters) {
  if (!source || !dest) return 'UNKNOWN';
  if (source.type === 'image') return ''; // kopia dysku jest zwykłym plikiem; samego pliku pilnuje sameFile
  if (process.platform === 'win32') return letters ? checkWindows(source, dest, letters) : 'UNKNOWN';
  return process.platform === 'linux' ? checkLinux(source, dest) : 'UNKNOWN';
}
async function sameFile(a, b) {
  try { const [x, y] = await Promise.all([fs.promises.stat(a, { bigint: true }), fs.promises.stat(b, { bigint: true })]); return x.dev === y.dev && x.ino === y.ino; } catch { return false; }
}
module.exports = { check, checkWindows, checkLinux, realPlace, sameFile };
