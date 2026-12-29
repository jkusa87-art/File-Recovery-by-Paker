'use strict';
// Odczyt nośnika (urządzenie lub plik obrazu). Tylko do odczytu: w tym module nie ma żadnego zapisu.
const fs = require('fs');
const ALIGN = 4096, CHUNK = 4 * 1024 * 1024;

// Node potrafi „poprawić” ścieżkę urządzenia i Windows zwraca wtedy EINVAL; ścieżka jako Buffer omija tę przeróbkę.
function candidates(p) {
  if (!p.startsWith('\\\\.\\')) return [p];
  return [Buffer.from(p), Buffer.from(p.replace('\\\\.\\', '\\\\?\\')), p];
}

class Reader {
  constructor(fh, size, path) { this.fh = fh; this.size = size; this.path = path; this.badBytes = 0; this.cache = new Map(); }

  static async open(path, size) {
    let fh, error;
    for (const p of candidates(path)) { try { fh = await fs.promises.open(p, 'r'); break; } catch (e) { error = error || e; } }
    if (!fh) throw error;
    if (!size) size = (await fh.stat()).size;
    if (!size) { await fh.close(); throw new Error('SIZE_UNKNOWN'); }
    return new Reader(fh, size, path);
  }
  close() { this.cache.clear(); return this.fh.close(); }

  async raw(off, buf) { // pełny odczyt albo wyjątek
    let done = 0;
    while (done < buf.length) {
      const { bytesRead } = await this.fh.read(buf, done, buf.length - done, off + done);
      if (!bytesRead) break;
      done += bytesRead;
    }
    return done;
  }

  // Uszkodzone miejsca: ponowny odczyt mniejszymi kawałkami, a to, czego nie da się przeczytać, zostaje zerami.
  async aligned(off, len) {
    const buf = Buffer.alloc(len);
    try { const n = await this.raw(off, buf); if (n === len || off + n >= this.size) return buf; } catch { /* niżej po kawałku */ }
    const bad = async (o, l) => {
      const part = buf.subarray(o, o + l);
      try { const n = await this.raw(off + o, part); if (n === l || off + o + n >= this.size) return; } catch { /* dziel dalej */ }
      if (l <= ALIGN) { part.fill(0); this.badBytes += l; return; }
      const half = Math.max(ALIGN, Math.floor(l / 2 / ALIGN) * ALIGN);
      await bad(o, half); await bad(o + half, l - half);
    };
    await bad(0, len);
    return buf;
  }

  /** Czyta [off, off+len); poza końcem nośnika zwraca krótszy bufor. */
  async read(off, len) {
    if (!(off >= 0) || !(len > 0) || off >= this.size) return Buffer.alloc(0);
    len = Math.min(len, this.size - off);
    const a = Math.floor(off / ALIGN) * ALIGN;
    const b = Math.min(this.size, Math.ceil((off + len) / ALIGN) * ALIGN);
    if (b - a <= 65536) { // małe odczyty struktur
      const key = a + ':' + b; let hit = this.cache.get(key);
      if (!hit) { hit = await this.aligned(a, b - a); if (this.cache.size > 256) this.cache.delete(this.cache.keys().next().value); this.cache.set(key, hit); }
      return hit.subarray(off - a, off - a + len);
    }
    const parts = [];
    for (let p = a; p < b; p += CHUNK) parts.push(await this.aligned(p, Math.min(CHUNK, b - p)));
    const all = parts.length === 1 ? parts[0] : Buffer.concat(parts);
    return all.subarray(off - a, off - a + len);
  }

  /** Czyta listę odcinków {off,len}; off = -1 oznacza zera (plik rzadki). */
  async readRuns(runs, start, len) {
    const out = []; let pos = 0, need = len;
    for (const r of runs) {
      if (need <= 0) break;
      if (start < pos + r.len) {
        const skip = Math.max(0, start - pos), n = Math.min(r.len - skip, need);
        if (r.off < 0) out.push(Buffer.alloc(n));
        else { const b = await this.read(r.off + skip, n); out.push(b); if (b.length < n) out.push(Buffer.alloc(n - b.length)); }
        start += n; need -= n;
      }
      pos += r.len;
    }
    return out.length === 1 ? out[0] : Buffer.concat(out);
  }
}
module.exports = { Reader, ALIGN };
