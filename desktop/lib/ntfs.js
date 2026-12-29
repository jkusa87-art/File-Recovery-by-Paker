'use strict';
// NTFS: usunięte wpisy z tablicy MFT (z nazwami i folderami), mapa zajętości, kompresja LZNT1.
const { tick, u64, fileTime, extOf, mergeRuns, cutRuns } = require('./util');

function parseBoot(b) {
  if (b.length < 512 || b.toString('latin1', 3, 11) !== 'NTFS    ') return null;
  const bps = b.readUInt16LE(11); let spc = b[13]; if (spc > 128) spc = 2 ** (256 - spc);
  if (![512, 1024, 2048, 4096].includes(bps) || !spc) return null;
  const cluster = bps * spc, r = b.readInt8(64), rec = r < 0 ? 2 ** -r : r * cluster;
  if (cluster > 2097152 || rec < 512 || rec > 65536) return null;
  const size = u64(b, 40) * bps;
  return { bps, cluster, rec, size, clusters: Math.floor(size / cluster), mft: u64(b, 48), mirr: u64(b, 56), serial: b.toString('hex', 72, 80) };
}
function fixup(rec, bps) { // numery kontrolne na końcu każdego sektora rekordu
  const off = rec.readUInt16LE(4), n = rec.readUInt16LE(6), step = 512;
  if (off + n * 2 > rec.length || n < 2 || (n - 1) * step > rec.length) return false;
  const usn = rec.readUInt16LE(off);
  for (let i = 1; i < n; i++) { const p = i * step - 2; if (rec.readUInt16LE(p) !== usn) return false; rec.writeUInt16LE(rec.readUInt16LE(off + i * 2), p); }
  return true;
}
function decodeRuns(b, o, end, max) {
  const out = []; let lcn = 0;
  while (o < end && b[o]) {
    const ln = b[o] & 15, on = b[o] >> 4; o++;
    if (!ln || ln > 6 || on > 6 || o + ln + on > end) return null;
    const len = b.readUIntLE(o, ln); o += ln;
    if (!on) out.push({ lcn: -1, len });
    else { lcn += b.readIntLE(o, on); o += on; if (lcn < 0 || lcn + len > max) return null; out.push({ lcn, len }); }
    if (!len) return null;
  }
  return out;
}
function parseRecord(rec, vol) {
  if (rec.toString('latin1', 0, 4) !== 'FILE' || !fixup(rec, vol.bps)) return null;
  const flags = rec.readUInt16LE(22), used = Math.min(rec.readUInt32LE(24), rec.length);
  const r = { seq: rec.readUInt16LE(16), inUse: !!(flags & 1), dir: !!(flags & 2), base: rec.readUIntLE(32, 6), baseSeq: rec.readUInt16LE(38), name: null, parent: 0, parentSeq: 0, mtime: null, data: [] };
  let o = rec.readUInt16LE(20), rank = 9;
  while (o + 16 <= used) {
    const type = rec.readUInt32LE(o); if (type === 0xFFFFFFFF) break;
    const len = rec.readUInt32LE(o + 4); if (len < 16 || o + len > used) break;
    const nonres = rec[o + 8], nameLen = rec[o + 9], af = rec.readUInt16LE(o + 12);
    if (!nonres && len >= 24) {
      const cl = rec.readUInt32LE(o + 16), c = o + rec.readUInt16LE(o + 20);
      if (c + cl <= o + len) {
        if (type === 0x10 && cl >= 32) r.mtime = fileTime(rec, c + 8);
        else if (type === 0x30 && cl >= 66) {
          const n = rec[c + 64], ns = rec[c + 65], q = { 1: 0, 3: 1, 0: 2, 2: 3 }[ns];
          if (q < rank && 66 + n * 2 <= cl) { rank = q; r.name = rec.toString('utf16le', c + 66, c + 66 + n * 2); r.parent = rec.readUIntLE(c, 6); r.parentSeq = rec.readUInt16LE(c + 6); }
        } else if (type === 0x80 && !nameLen) r.data.push({ resident: Buffer.from(rec.subarray(c, c + cl)), size: cl, vcn: 0, flags: af });
      }
    } else if (nonres && type === 0x80 && !nameLen && len >= 64) {
      const vcn = u64(rec, o + 16), runs = decodeRuns(rec, o + rec.readUInt16LE(o + 32), o + len, vol.clusters);
      r.data.push({ vcn, runs, flags: af, unit: rec.readUInt16LE(o + 34), size: vcn ? 0 : u64(rec, o + 48), init: vcn ? 0 : u64(rec, o + 56) });
    }
    o += len;
  }
  return r;
}
// Część danych bywa w rekordach dodatkowych (mocno pofragmentowane pliki).
function joinData(parts, vol) {
  parts = parts.slice().sort((a, b) => a.vcn - b.vcn);
  const h = parts[0]; if (!h || h.vcn) return null;
  if (h.resident) return { size: h.size, resident: h.resident, runs: [] };
  let next = 0, whole = true; const runs = [];
  for (const p of parts) { if (!p.runs) { whole = false; break; } if (p.vcn !== next) { if (p.vcn < next) continue; whole = false; break; } for (const r of p.runs) { runs.push({ off: r.lcn < 0 ? -1 : vol.base + r.lcn * vol.cluster, len: r.len * vol.cluster }); next += r.len; } }
  if (next * vol.cluster < h.size) whole = false;
  return { size: h.size, init: h.init, runs, whole, compressed: !!(h.flags & 0xFF), encrypted: !!(h.flags & 0x4000), unit: h.unit };
}

function lznt1(src, outLen) {
  const out = Buffer.alloc(outLen); let s = 0, d = 0;
  while (s + 2 <= src.length && d < outLen) {
    const h = src.readUInt16LE(s); s += 2; if (!h) break;
    const n = (h & 0xFFF) + 1, end = Math.min(s + n, src.length), start = d;
    if (!(h & 0x8000)) { src.copy(out, d, s, end); d += end - s; s = end; continue; }
    while (s < end && d < outLen) {
      const fl = src[s++];
      for (let i = 0; i < 8 && s < end && d < outLen; i++) {
        if (!((fl >> i) & 1)) { out[d++] = src[s++]; continue; }
        if (s + 2 > end) { s = end; break; }
        const t = src.readUInt16LE(s); s += 2; const pos = d - start;
        let bits = 4; while (bits < 12 && (1 << bits) < pos) bits++;
        const dist = (t >> (16 - bits)) + 1; let l = (t & ((1 << (16 - bits)) - 1)) + 3;
        if (dist > pos) return out; // uszkodzone dane
        while (l-- && d < outLen) { out[d] = out[d - dist]; d++; }
      }
    }
    s = end; d = Math.min(outLen, start + 4096);
  }
  return out;
}

async function open(rd, base, size) {
  let boot = parseBoot(await rd.read(base, 512));
  if (!boot && size > 512) boot = parseBoot(await rd.read(base + size - 512, 512)); // kopia na końcu partycji
  if (!boot) return null;
  const vol = { fs: 'NTFS', base, ...boot, dataBase: base, firstCluster: 0 };
  const recAt = async (off) => { const b = Buffer.from(await rd.read(off, vol.rec)); return b.length === vol.rec ? parseRecord(b, vol) : null; };
  let r0 = await recAt(base + vol.mft * vol.cluster);
  if (!r0 || !r0.data.length) r0 = await recAt(base + vol.mirr * vol.cluster);
  if (!r0 || !r0.data.length) return Object.assign(vol, { mftRuns: null, count: 0, isFree: null });
  let mft = joinData(r0.data, vol);
  // dalsze fragmenty samej tablicy MFT leżą w jej początkowych rekordach
  if (mft && !mft.whole) {
    const extra = r0.data.slice();
    for (let i = 1; i < Math.min(4096, Math.floor(mft.runs.reduce((a, r) => a + r.len, 0) / vol.rec)); i++) { const b = Buffer.from(await rd.readRuns(mft.runs, i * vol.rec, vol.rec)); const r = b.length === vol.rec && parseRecord(b, vol); if (r && r.inUse && r.base === 0 && r.baseSeq === r0.seq && r.data.length) extra.push(...r.data); }
    mft = joinData(extra, vol);
  }
  vol.mftRuns = mergeRuns(mft.runs); vol.count = Math.floor(Math.min(mft.size, vol.mftRuns.reduce((a, r) => a + r.len, 0)) / vol.rec);
  const b6 = Buffer.from(await rd.readRuns(vol.mftRuns, 6 * vol.rec, vol.rec)), r6 = b6.length === vol.rec && parseRecord(b6, vol);
  const bm = r6 && joinData(r6.data, vol);
  if (bm && bm.runs.length) { const map = await rd.readRuns(bm.runs, 0, Math.min(bm.size, Math.ceil(vol.clusters / 8))); vol.isFree = (c) => c < vol.clusters && !(map[c >> 3] & (1 << (c & 7))); }
  return vol;
}

const BIN = /^\$I([A-Z0-9]{6})(\..*)?$/i;
function readBin(buf) { // opis pliku z Kosza: skąd pochodził
  if (!buf || buf.length < 28) return null;
  const v = u64(buf, 0); let s;
  if (v === 1) s = buf.toString('utf16le', 24, Math.min(buf.length, 544)); else if (v === 2) s = buf.toString('utf16le', 28, Math.min(buf.length, 28 + buf.readUInt32LE(24) * 2)); else return null;
  s = s.split('\0')[0]; return /^[A-Z]:\\/i.test(s) ? s.slice(3) : null;
}

/** Po szybkim formatowaniu nowa tablica MFT jest krótka, a za nią leżą jeszcze rekordy starej: stąd nazwy i foldery. */
async function oldRecords(rd, vol, ctl) {
  const l = vol.mftRuns[vol.mftRuns.length - 1]; if (!l) return 0; const start = l.off + l.len, room = vol.base + vol.size - start; let hit = 0, miss = 0;
  for (let o = 0; o < room && !ctl.cancelled; o += 1048576) {
    const b = await rd.read(start + o, 1048576); let any = false;
    for (let i = 0; i + vol.rec <= b.length; i += vol.rec) if (b.toString('latin1', i, i + 4) === 'FILE' && b.readUInt32LE(i + 28) === vol.rec) { any = true; hit = o + i + vol.rec; }
    if (any) miss = 0; else if (++miss >= 4) break;
  }
  return hit ? { off: start, len: hit } : null;
}

async function listDeleted(rd, vol, onProgress, ctl) {
  if (!vol.mftRuns) return [];
  const own = vol.count, mftLen = vol.mftRuns.reduce((a, r) => a + r.len, 0), old = vol.mftRuns.length === 1 ? await oldRecords(rd, vol, ctl) : null;
  if (old) vol = { ...vol, mftRuns: [...vol.mftRuns, old], count: Math.floor((mftLen + old.len) / vol.rec) };
  const dirs = new Map(), files = [], parts = new Map(), bin = new Map(), step = Math.max(1, Math.floor(1048576 / vol.rec));
  for (let i = 0; i < vol.count && !ctl.cancelled; i += step) {
    const n = Math.min(step, vol.count - i), buf = Buffer.from(await rd.readRuns(vol.mftRuns, i * vol.rec, n * vol.rec));
    for (let k = 0; k < n; k++) {
      let r = null; try { r = parseRecord(buf.subarray(k * vol.rec, (k + 1) * vol.rec), vol); } catch { continue; }
      const no = i + k; if (!r) continue;
      if (r.base) { if (r.data.length) { const l = parts.get(r.base) || []; l.push({ seq: r.baseSeq, inUse: r.inUse, data: r.data }); parts.set(r.base, l); } continue; }
      if (!r.name) continue;
      if (r.dir) dirs.set(no, r);
      else {
        const m = BIN.exec(r.name);
        if (m && r.data[0] && r.data[0].resident) { const s = readBin(r.data[0].resident); if (s) bin.set(r.parent + '/' + (m[1] + (m[2] || '')).toUpperCase(), s); }
        if ((!r.inUse || no >= own) && no >= 24) files.push([no, r]);
      }
    }
    onProgress(Math.min(1, (i + n) / vol.count), files.length); await tick();
  }
  const memo = new Map();
  const pathOf = (no, seq, depth = 0) => { // [części, pewność]
    if (no === 5) return []; if (depth > 60) return ['?'];
    const d = dirs.get(no); if (!d || !(d.seq === seq || (!d.inUse && d.seq === ((seq + 1) & 0xFFFF)))) return ['?'];
    if (memo.has(no)) return memo.get(no);
    memo.set(no, ['?']);
    const m = /^\$R([A-Z0-9]{6})(\..*)?$/i.exec(d.name), orig = m && bin.get(d.parent + '/' + (m[1] + (m[2] || '')).toUpperCase());
    const p = orig ? orig.split('\\') : [...pathOf(d.parent, d.parentSeq, depth + 1), d.name]; memo.set(no, p); return p;
  };
  const out = [];
  for (const [no, r] of files) {
    if (BIN.test(r.name)) continue;
    const old = (r.seq - 1) & 0xFFFF, more = (parts.get(no) || []).filter((p) => (!p.inUse || no >= own) && (p.seq === old || p.seq === r.seq)).flatMap((p) => p.data);
    const d = joinData(r.data.concat(more), vol); if (!d || !d.size || d.size > vol.size) continue;
    let name = r.name, dir = pathOf(r.parent, r.parentSeq);
    const m = /^\$R([A-Z0-9]{6})(\..*)?$/i.exec(name), orig = m && bin.get(r.parent + '/' + (m[1] + (m[2] || '')).toUpperCase());
    if (orig) { const a = orig.split('\\'); name = a.pop(); dir = a; }
    const f = { src: 'name', name, dir, ext: extOf(name), size: d.size, mtime: r.mtime };
    if (d.resident) f.resident = d.resident.toString('base64'), f.runs = [];
    else {
      f.runs = d.compressed ? d.runs : cutRuns(mergeRuns(d.runs), d.size);
      if (d.compressed) f.unit = 2 ** (d.unit || 4) * vol.cluster;
      if (d.init < d.size) f.init = d.init;
      if (d.encrypted) f.encrypted = true;
      if (!d.whole) f.broken = true;
    }
    out.push(f);
  }
  return out;
}

// Plik skompresowany przez NTFS: jednostki po 16 klastrów; jednostka bez „dziury” na końcu jest zapisana zwykle.
async function* readCompressed(rd, f) {
  let left = f.size; const total = f.runs.reduce((a, r) => a + r.len, 0);
  for (let p = 0; p < total && left > 0; p += f.unit) {
    let pos = 0, real = 0; const len = Math.min(f.unit, total - p);
    for (const r of f.runs) { const a = Math.max(p, pos), b = Math.min(p + len, pos + r.len); if (b > a && r.off >= 0) real += b - a; pos += r.len; }
    const n = Math.min(left, len);
    if (!real) yield Buffer.alloc(n); else { const raw = await rd.readRuns(f.runs, p, real); yield (real === len ? raw : lznt1(raw, len)).subarray(0, n); }
    left -= n;
  }
}
module.exports = { open, listDeleted, readCompressed, lznt1, parseBoot, readBin, decodeRuns };
