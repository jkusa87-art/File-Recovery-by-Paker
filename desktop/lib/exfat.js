'use strict';
// exFAT (duże pendrive'y i karty): usunięte zestawy wpisów, mapa zajętości, łańcuchy FAT.
const { tick, u64, dosTime, extOf } = require('./util');

function parseBoot(b) {
  if (b.length < 512 || b.toString('latin1', 3, 11) !== 'EXFAT   ') return null;
  const bs = b[108], cs = b[109]; if (bs < 9 || bs > 12 || bs + cs > 25) return null;
  const bps = 2 ** bs;
  return { bps, cluster: 2 ** (bs + cs), clusters: b.readUInt32LE(92), fatOff: b.readUInt32LE(80) * bps, fatLen: b.readUInt32LE(84) * bps, dataOff: b.readUInt32LE(88) * bps, rootCl: b.readUInt32LE(96), size: u64(b, 72) * bps, serial: b.toString('hex', 100, 104) };
}
async function open(rd, base) {
  let boot = parseBoot(await rd.read(base, 512)); if (!boot) boot = parseBoot(await rd.read(base + 12 * 512, 512)) || parseBoot(await rd.read(base + 12 * 4096, 512));
  if (!boot) return null;
  const vol = { fs: 'exFAT', base, ...boot, dataBase: base + boot.dataOff, firstCluster: 2 };
  const fat = await rd.read(base + vol.fatOff, Math.min(vol.fatLen, (vol.clusters + 2) * 4));
  vol.next = (c) => (c * 4 + 4 <= fat.length ? fat.readUInt32LE(c * 4) : 0xFFFFFFFF);
  vol.valid = (c) => c >= 2 && c < vol.clusters + 2; vol.off = (c) => vol.dataBase + (c - 2) * vol.cluster;
  const root = await rd.readRuns(chain(vol, vol.rootCl, 1024), 0, Math.min(1024 * vol.cluster, 1 << 24));
  for (let o = 0; o + 32 <= root.length && root[o]; o += 32) {
    if (root[o] === 0x81) { const c = root.readUInt32LE(o + 20), n = u64(root, o + 24); if (vol.valid(c)) { const map = await rd.readRuns(chain(vol, c, Math.ceil(n / vol.cluster)), 0, Math.min(n, Math.ceil(vol.clusters / 8))); vol.isFree = (i) => i < vol.clusters && !(map[i >> 3] & (1 << (i & 7))); } }
    if (root[o] === 0x83) vol.label = root.toString('utf16le', o + 2, o + 2 + Math.min(11, root[o + 1]) * 2);
  }
  return vol;
}
function chain(vol, c, max) { const r = []; for (let n = 0; vol.valid(c) && n < max; n++) { r.push({ off: vol.off(c), len: vol.cluster }); c = vol.next(c); } return r; }
function parseDir(b) {
  const out = [];
  for (let o = 0; o + 96 <= b.length; o += 32) {
    const t = b[o]; if (t !== 0x85 && t !== 0x05) continue;
    const n = b[o + 1], s = o + 32, live = t & 0x80; if (n < 2 || n > 18 || o + (n + 1) * 32 > b.length || b[s] !== (live | 0x40)) continue;
    const len = b[s + 3]; let name = '', ok = len > 0;
    for (let i = 2; i <= n; i++) { const p = o + i * 32; if (b[p] !== (live | 0x41)) { ok = i > 2 && name.length >= len; break; } name += b.toString('utf16le', p + 2, p + 32); }
    if (!ok || name.length < len) continue; name = name.slice(0, len);
    if (/[\x00-\x1f"*/:<>?\\|]/.test(name)) continue;
    out.push({ del: !live, dir: !!(b.readUInt16LE(o + 4) & 0x10), name, contiguous: !!(b[s + 1] & 2), valid: u64(b, s + 8), cl: b.readUInt32LE(s + 20), size: u64(b, s + 24), mtime: dosTime(b.readUInt16LE(o + 14), b.readUInt16LE(o + 12)) });
    o += n * 32;
  }
  return out;
}
async function listDeleted(rd, vol, onProgress, ctl) {
  const out = [], seen = new Set([vol.rootCl]);
  const layout = (e) => { // ciąg klastrów pliku; zwraca też, czy to tylko przypuszczenie
    const n = Math.ceil(e.size / vol.cluster);
    if (!e.contiguous) { const r = []; const once = new Set(); let c = e.cl; while (vol.valid(c) && r.length < n && !once.has(c)) { once.add(c); r.push({ off: vol.off(c), len: vol.cluster }); c = vol.next(c); } if (r.length === n) return [r, false]; }
    const fit = Math.min(n, vol.clusters + 2 - e.cl); return [[{ off: vol.off(e.cl), len: fit * vol.cluster }], !e.contiguous, fit < n];
  };
  const queue = [{ path: [], del: false, runs: chain(vol, vol.rootCl, 65536) }];
  for (let done = 0; queue.length && !ctl.cancelled; done++) {
    const q = queue.shift(), len = Math.min(64 << 20, q.runs.reduce((a, r) => a + r.len, 0)), buf = await rd.readRuns(q.runs, 0, len);
    for (const e of parseDir(buf)) {
      if (!e.size || !vol.valid(e.cl)) continue;
      if (e.dir) { if (seen.has(e.cl) || q.path.length > 40 || seen.size > 200000 || e.size > 256 << 20) continue; seen.add(e.cl); queue.push({ path: [...q.path, e.name], del: q.del || e.del, runs: layout(e)[0] }); }
      else if ((e.del || q.del) && e.size <= vol.clusters * vol.cluster) {
        const [r, guess, broken] = layout(e); let left = e.size; const runs = []; for (const x of r) { const n = Math.min(left, x.len); if (!n) break; const l = runs[runs.length - 1]; if (l && l.off + l.len === x.off) l.len += n; else runs.push({ off: x.off, len: n }); left -= n; }
        const f = { src: 'name', name: e.name, dir: q.path, ext: extOf(e.name), size: e.size, mtime: e.mtime, runs };
        if (guess) f.guess = true; if (broken) f.broken = true; if (e.valid < e.size) f.init = e.valid; out.push(f);
      }
    }
    onProgress(done / (done + queue.length + 1), out.length); if (done % 20 === 0) await tick();
  }
  return out;
}
module.exports = { open, listDeleted, parseDir, parseBoot };
