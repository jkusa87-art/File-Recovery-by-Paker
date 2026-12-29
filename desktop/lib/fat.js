'use strict';
// FAT12/16/32: usunięte wpisy katalogów (0xE5), długie nazwy, odtworzenie początku pliku skasowanego przez Windows.
const { tick, dosTime, extOf } = require('./util');
const { matches } = require('./magic');

function parseBoot(b) {
  if (b.length < 512 || b[510] !== 0x55 || b[511] !== 0xAA || !(b[0] === 0xEB || b[0] === 0xE9)) return null;
  const bps = b.readUInt16LE(11), spc = b[13], res = b.readUInt16LE(14), nf = b[16], root = b.readUInt16LE(17);
  if (![512, 1024, 2048, 4096].includes(bps) || !spc || spc & (spc - 1) || !res || nf < 1 || nf > 2) return null;
  const total = b.readUInt16LE(19) || b.readUInt32LE(32), fz = b.readUInt16LE(22) || b.readUInt32LE(36);
  if (!total || !fz) return null;
  const rootSec = Math.ceil(root * 32 / bps), data = res + nf * fz + rootSec, clusters = Math.floor((total - data) / spc);
  if (clusters < 1) return null;
  const bits = b.readUInt16LE(22) === 0 && !root ? 32 : clusters < 4085 ? 12 : 16;
  return { bps, cluster: bps * spc, clusters, bits, fatOff: res * bps, fatLen: fz * bps, rootOff: (res + nf * fz) * bps, rootLen: root * 32, rootCl: bits === 32 ? b.readUInt32LE(44) : 0, dataOff: data * bps, size: total * bps, serial: b.toString('hex', bits === 32 ? 67 : 39, bits === 32 ? 71 : 43) };
}
async function open(rd, base, size) {
  let boot = parseBoot(await rd.read(base, 512));
  if (!boot) { const c = parseBoot(await rd.read(base + 6 * 512, 512)); if (c && c.bits === 32) boot = c; } // zapasowy sektor FAT32
  if (!boot || (size && boot.size > size * 1.01 + 1048576)) return null;
  const vol = { fs: boot.bits === 32 ? 'FAT32' : 'FAT' + boot.bits, base, ...boot, dataBase: base + boot.dataOff, firstCluster: 2 };
  const fat = await rd.read(base + vol.fatOff, vol.fatLen);
  const M = vol.bits === 32 ? 0x0FFFFFF7 : vol.bits === 16 ? 0xFFF7 : 0xFF7;
  vol.next = (c) => { // 0 = wolny, -1 = koniec
    let v; if (vol.bits === 32) v = c * 4 + 4 <= fat.length ? fat.readUInt32LE(c * 4) & 0x0FFFFFFF : M; else if (vol.bits === 16) v = c * 2 + 2 <= fat.length ? fat.readUInt16LE(c * 2) : M; else { const o = c + (c >> 1); v = o + 2 <= fat.length ? (c & 1 ? fat.readUInt16LE(o) >> 4 : fat.readUInt16LE(o) & 0xFFF) : M; }
    return v === 0 ? 0 : v >= M || v < 2 ? -1 : v;
  };
  vol.isFree = (i) => vol.next(i + 2) === 0; // numeracja od 0, jak w mapie
  vol.off = (c) => vol.dataBase + (c - 2) * vol.cluster;
  vol.valid = (c) => c >= 2 && c < vol.clusters + 2;
  return vol;
}
const lfnChars = (b, o) => b.toString('utf16le', o + 1, o + 11) + b.toString('utf16le', o + 14, o + 26) + b.toString('utf16le', o + 28, o + 32);
const sfnSum = (b, o, first) => { let s = 0; for (let i = 0; i < 11; i++) s = (((s & 1) << 7) + (s >> 1) + (i || first == null ? b[o + i] : first)) & 255; return s; };
const CP = "ÇüéâäůćçłëŐőîŹÄĆÉĹĺôöĽľŚśÖÜŤťŁ×čáíóúĄąŽžĘę¬źČş«»░▒▓│┤ÁÂĚŞ╣║╗╝Żż┐└┴┬├─┼Ăă╚╔╩╦╠═╬¤đĐĎËďŇÍÎě┘┌█▄ŢŮ▀ÓßÔŃńňŠšŔÚŕŰýÝţ´­˝˛ˇ˘§÷¸°¨˙űŘř■\u00a0";
const oem = (b, a, z) => { let s = ''; for (let i = a; i < z; i++) s += b[i] < 128 ? String.fromCharCode(b[i]) : CP[b[i] - 128] || '_'; return s; };

function parseDir(b) {
  const out = []; let lfn = [], lfnDel = false;
  for (let o = 0; o + 32 <= b.length; o += 32) {
    const f = b[o], attr = b[o + 11];
    if (f === 0) { lfn = []; if (o + 64 <= b.length && b.readUInt32LE(o + 32) === 0) break; continue; }
    const del = f === 0xE5;
    if ((attr & 0x3F) === 0x0F) {
      if (del !== lfnDel || (!del && f & 0x40)) lfn = []; lfnDel = del;
      lfn.push([lfnChars(b, o), b[o + 13]]); if (lfn.length > 20) lfn.shift(); continue;
    }
    if (attr & 0x08) { lfn = []; continue; }
    const hi = b.readUInt16LE(o + 20), lo = b.readUInt16LE(o + 26), size = b.readUInt32LE(o + 28);
    let long = '', first = null;
    if (lfn.length && lfnDel === del) {
      const sum = lfn[lfn.length - 1][1]; let k = lfn.length - 1; while (k >= 0 && lfn[k][1] === sum) k--; const use = lfn.slice(k + 1);
      if (del) { for (let c = 0x21; c < 256; c++) if (sfnSum(b, o, c) === sum) { first = c; break; } } else if (sfnSum(b, o) === sum) first = f;
      if (first != null) long = use.reverse().map((x) => x[0]).join('').split('\0')[0].replace(/\uFFFF+$/, '');
    }
    const p = Buffer.from(b.subarray(o, o + 11)); if (del) p[0] = first && first < 128 ? first : 0x5F; else if (f === 5) p[0] = 0xE5;
    let s1 = oem(p, 0, 8).trimEnd(), s2 = oem(p, 8, 11).trimEnd(); if (b[o + 12] & 8) s1 = s1.toLowerCase(); if (b[o + 12] & 16) s2 = s2.toLowerCase(); const short = s2 ? s1 + '.' + s2 : s1;
    lfn = [];
    if (/[\x00-\x1f"*+,/:;<=>?[\\\]|]/.test(short)) continue;
    if (s1 === '.' || s1 === '..') continue;
    out.push({ del, dir: !!(attr & 0x10), name: long || short, hi, lo, size, mtime: dosTime(b.readUInt16LE(o + 24), b.readUInt16LE(o + 22)), long: !!long });
  }
  return out;
}

async function listDeleted(rd, vol, onProgress, ctl) {
  const out = [], seen = new Set();
  const live = async (c) => { const p = []; for (let n = 0; vol.valid(c) && n < 65536; n++) { p.push({ off: vol.off(c), len: vol.cluster }); const x = vol.next(c); if (x <= 0 || p.length * vol.cluster > 64 << 20) break; c = x; } return rd.readRuns(p, 0, p.length * vol.cluster); };
  const isDir = async (c) => { const b = await rd.read(vol.off(c), 64); return b.length === 64 && b.toString('latin1', 0, 11) === '.          ' && b.toString('latin1', 32, 43) === '..         '; };
  // Windows przy kasowaniu na FAT32 zeruje starszą połowę numeru klastra: szukamy właściwego początku.
  const starts = (e, near) => { const c = e.hi * 65536 + e.lo; if (e.hi || vol.bits !== 32 || vol.clusters < 65536) return [c]; const l = []; for (let k = 0; k * 65536 + e.lo < vol.clusters + 2; k++) l.push(k * 65536 + e.lo); return l.sort((a, b) => Math.abs(a - near) - Math.abs(b - near)); };
  const queue = [{ path: [], del: false, near: vol.rootCl, buf: vol.bits === 32 ? await live(vol.rootCl) : await rd.read(vol.base + vol.rootOff, vol.rootLen) }];
  for (let done = 0; queue.length && !ctl.cancelled; done++) {
    const q = queue.shift(), buf = q.buf || await q.load(); if (!buf) continue;
    for (const e of parseDir(buf)) {
      if (e.dir) {
        const deleted = q.del || e.del; let c = 0;
        for (const x of starts(e, q.near)) if (vol.valid(x) && (await isDir(x))) { c = x; break; }
        if (!c || seen.has(c) || seen.size > 200000) continue; seen.add(c);
        const p = [...q.path, e.name]; if (p.length > 40) continue;
        queue.push({ path: p, del: deleted, near: c, load: () => deleted && vol.next(c) === 0 ? rd.read(vol.off(c), Math.min(vol.cluster, 1 << 20)) : live(c) });
      } else if ((e.del || q.del) && e.size && e.size <= vol.clusters * vol.cluster) {
        const ext = extOf(e.name), cand = starts(e, q.near).filter((c) => vol.valid(c)); let c = cand[0], sure = cand.length === 1;
        if (!c) continue;
        if (cand.length > 1) for (const x of cand) if (vol.next(x) === 0 && matches(ext, await rd.read(vol.off(x), 1024))) { c = x; sure = true; break; }
        // plik zwykle leżał w jednym ciągu; miejsca zajęte dziś przez inne pliki omijamy
        const runs = []; let need = Math.ceil(e.size / vol.cluster), left = e.size, broken = vol.next(c) !== 0;
        for (let x = c; need > 0 && vol.valid(x); x++) { if (!broken && vol.next(x) !== 0) continue; const n = Math.min(left, vol.cluster), l = runs[runs.length - 1]; if (l && l.off + l.len === vol.off(x)) l.len += n; else runs.push({ off: vol.off(x), len: n }); left -= n; need--; }
        const f = { src: 'name', name: e.name, dir: q.path, ext, size: e.size, mtime: e.mtime, runs };
        if (need || !sure || runs.length > 1) f.guess = true; if (need) f.broken = true;
        out.push(f);
      }
    }
    onProgress(done / (done + queue.length + 1), out.length); if (done % 20 === 0) await tick();
  }
  return out;
}
module.exports = { open, listDeleted, parseDir, parseBoot };
