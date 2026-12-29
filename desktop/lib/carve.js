'use strict';
// Szukanie plików po zawartości, tylko w wolnym miejscu. Pliki istniejące są pomijane.
const { tick, mergeRuns } = require('./util');
const { detect } = require('./formats');

function freeExtents(vol, base, size) {
  if (!vol || !vol.isFree) return { ext: [{ off: base, len: size }], step: 512 };
  const ext = []; let a = -1;
  for (let i = 0; i <= vol.clusters; i++) { const f = i < vol.clusters && vol.isFree(i); if (f && a < 0) a = i; else if (!f && a >= 0) { ext.push({ off: vol.dataBase + a * vol.cluster, len: (i - a) * vol.cluster }); a = -1; } }
  return { ext, step: Math.min(vol.cluster, 4096) };
}
class FreeStream { // wolne miejsce widziane jako jeden ciąg
  constructor(rd, ext) { this.rd = rd; this.ext = ext; this.pos = []; let p = 0; for (const e of ext) { this.pos.push(p); p += e.len; } this.size = p; }
  find(p) { let a = 0, b = this.pos.length - 1; while (a < b) { const m = (a + b + 1) >> 1; if (this.pos[m] <= p) a = m; else b = m - 1; } return a; }
  runs(p, len) { const o = []; for (let i = this.find(p); len > 0 && i < this.ext.length; i++) { const s = p - this.pos[i], n = Math.min(len, this.ext[i].len - s); if (n <= 0) break; o.push({ off: this.ext[i].off + s, len: n }); p += n; len -= n; } return mergeRuns(o); }
  async read(p, len) { if (p >= this.size) return Buffer.alloc(0); const r = this.runs(p, Math.min(len, this.size - p)); return r.length === 1 ? this.rd.read(r[0].off, r[0].len) : this.rd.readRuns(r, 0, Math.min(len, this.size - p)); }
  logical(off) { let a = 0, b = this.ext.length; while (a < b) { const m = (a + b) >> 1; if (this.ext[m].off + this.ext[m].len <= off) a = m + 1; else b = m; } return a >= this.ext.length ? this.size : this.pos[a] + Math.max(0, off - this.ext[a].off); }
}
/** known: Set początków plików znalezionych już po nazwie (nie powtarzamy ich). from: miejsce wznowienia na nośniku. */
async function carve(rd, vol, base, size, { known = new Set(), from = 0 } = {}, emit, onProgress, ctl) {
  const { ext, step } = freeExtents(vol, base, size), st = new FreeStream(rd, ext), W = 4 * 1048576;
  let p = from ? st.logical(from) : 0, found = 0, last = 0; p = Math.ceil(p / step) * step;
  while (p < st.size && !ctl.cancelled) {
    const at = Math.floor(p / W) * W, buf = await st.read(at, W); let jump = 0;
    for (let o = p - at; o + 8 <= buf.length; o += step) {
      const fn = detect(buf, o); if (!fn) continue;
      const start = at + o, s = { max: st.size - start, get: (q, n) => (q + start >= at && q + start + n <= at + buf.length ? Promise.resolve(buf.subarray(q + start - at, q + start - at + n)) : st.read(start + q, n)) };
      let r = null; try { r = await fn(s); } catch { /* uszkodzona budowa pliku */ }
      if (!r || !(r.size > 0) || r.size > s.max) continue;
      const runs = st.runs(start, r.size);
      if (!known.has(runs[0].off)) { found++; emit({ src: 'content', ext: r.ext, size: r.size, runs, broken: r.partial || undefined }); }
      if (!r.partial) { jump = start + Math.ceil(r.size / step) * step; break; }
    }
    p = jump || at + W;
    if (Date.now() - last > 200) { last = Date.now(); const e = st.ext[st.find(Math.min(p, st.size - 1))]; onProgress(Math.min(1, p / st.size), found, e ? e.off + Math.min(p, st.size) - st.pos[st.find(Math.min(p, st.size - 1))] : 0); await tick(); }
  }
  onProgress(ctl.cancelled ? p / Math.max(1, st.size) : 1, found, 0); return { found, scanned: Math.min(p, st.size), total: st.size };
}
module.exports = { carve, freeExtents, FreeStream };
