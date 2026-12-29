'use strict';
// Całe zadanie: skan, lista wyników, zaznaczenia, zapis i wczytanie sesji. Działa w osobnym wątku (worker.js).
const zlib = require('zlib'), fs = require('fs'), { promisify } = require('util');
const { Reader } = require('./reader'), { layout, listDeleted } = require('./volumes'), { carve } = require('./carve'), { rateAll, rate } = require('./quality'), { recoverAll, data } = require('./recover'), { makeImage } = require('./image'), { kindOf } = require('./util');
const gz = promisify(zlib.gzip), ungz = promisify(zlib.gunzip);

class Engine {
  constructor(send = () => {}) { this.send = send; this.ctl = { cancelled: false }; this.reset(); }
  reset() { this.files = []; this.sel = new Set(); this.src = null; this.resume = null; this.view = null; }
  cancel() { this.ctl.cancelled = true; }
  add(f) { f.id = this.files.length; if (!f.name) f.name = `${f.ext}_${String(f.id + 1).padStart(6, '0')}.${f.ext}`; f.kind = kindOf(f.ext); this.files.push(f); this.view = null; }
  open() { return Reader.open(this.src.path, this.src.size); }
  async scan({ source, deep, resume }) {
    this.ctl = { cancelled: false }; const from = resume ? this.resume : null; if (!from) this.reset(); if (source) this.src = source;
    const rd = await this.open(); let bad = 0;
    try {
      const parts = await layout(rd); if (parts.length && parts.every((p) => p.vol && p.vol.locked)) throw new Error('LOCKED');
      const usable = parts.filter((p) => !(p.vol && p.vol.locked)), info = usable.map((p) => ({ fs: p.vol ? p.vol.fs : '', size: p.size, off: p.off, serial: p.vol && p.vol.serial }));
      const print = JSON.stringify([rd.size, info]); if (from && from.print !== print) throw new Error('OTHER_DRIVE');
      this.src.locked = parts.length - usable.length; this.src.parts = info; this.src.size = rd.size; this.src.print = print;
      if (!from) {
        for (const p of usable) { if (!p.vol || this.ctl.cancelled) continue; const multi = usable.length > 1; const l = await listDeleted(rd, p.vol, (x, n) => this.send({ stage: 'names', p: x * 0.7, found: this.files.length + n }), this.ctl);
          await rateAll(rd, l.map((f) => ({ f, vol: p.vol })), (x) => this.send({ stage: 'names', p: 0.7 + x * 0.3, found: this.files.length + l.length }), this.ctl); for (const f of l) { if (multi) f.dir = [`${p.vol.fs}-${usable.indexOf(p) + 1}`, ...f.dir]; this.add(f); } }
        if (this.ctl.cancelled) return this.summary(true);
      }
      if (deep) {
        const known = new Set(); for (const f of this.files) if (f.runs.length && (f.src === 'content' || f.q === 'good' || f.q === 'partial')) known.add(f.runs[0].off);
        const sum = usable.reduce((a, p) => a + p.size, 0); let acc = 0;
        for (let i = 0; i < usable.length; i++) { const p = usable[i]; if (from && i < from.part) { acc += p.size; continue; }
          await carve(rd, p.vol, p.off, p.size, { known, from: from && i === from.part ? from.at : 0 }, (f) => { f.q = f.broken ? 'partial' : 'good'; this.add(f); }, (x, n, at) => { if (at) this.resume = { part: i, at, print }; this.send({ stage: 'content', p: (acc + x * p.size) / sum, found: this.files.length }); }, this.ctl);
          acc += p.size; if (this.ctl.cancelled) { if (!this.resume || this.resume.part !== i) this.resume = { part: i, at: p.off, print }; return this.summary(true); } }
        this.resume = null; this.src.deep = true;
      }
      return this.summary(false);
    } finally { bad = rd.badBytes; this.src.bad = bad; await rd.close(); }
  }
  summary(cancelled) { const kinds = {}, left = {}, q = {}; for (const f of this.files) { kinds[f.kind] = (kinds[f.kind] || 0) + 1; if (f.q !== 'bad') left[f.kind] = (left[f.kind] || 0) + 1; q[f.q] = (q[f.q] || 0) + 1; } return { cancelled: !!cancelled, count: this.files.length, kinds, left, quality: q, canResume: !!this.resume, deep: !!this.src.deep, source: { id: this.src.id, label: this.src.label, locked: this.src.locked || 0, size: this.src.size, parts: this.src.parts, bad: this.src.bad || 0 } }; }
  list({ text = '', kind = '', hideBad = false, sort = 'path', dir = 1 } = {}) {
    const key = JSON.stringify([text, kind, hideBad, sort, dir]); if (this.view && this.view.key === key) return this.view.rows; const t = text.trim().toLowerCase(), R = { good: 0, unknown: 1, partial: 2, bad: 3 };
    const rows = this.files.filter((f) => (!kind || f.kind === kind) && (!hideBad || f.q !== 'bad') && (!t || (f.name + ' ' + (f.dir || []).join('\\')).toLowerCase().includes(t)));
    const col = new Intl.Collator(undefined, { numeric: true, sensitivity: 'base' }), by = { name: (a, b) => col.compare(a.name, b.name), size: (a, b) => a.size - b.size, mtime: (a, b) => (a.mtime || 0) - (b.mtime || 0), q: (a, b) => R[a.q] - R[b.q], path: (a, b) => a.id - b.id }[sort];
    rows.sort((a, b) => dir * by(a, b) || a.id - b.id); this.view = { key, rows }; return rows;
  }
  query(o) { const rows = this.list(o), a = o.offset || 0; return { total: rows.length, selected: this.sel.size, rows: rows.slice(a, a + Math.min(500, o.limit || 100)).map((f) => ({ id: f.id, name: f.name, dir: (f.dir || []).join('\\'), size: f.size, mtime: f.mtime || null, q: f.q, kind: f.kind, ext: f.ext, src: f.src, sel: this.sel.has(f.id) })), ...this.picked() }; }
  picked() { let n = 0; for (const i of this.sel) n += this.files[i].size; let here = 0; if (this.view && this.sel.size) for (const f of this.view.rows) if (this.sel.has(f.id)) here++; return { selected: this.sel.size, bytes: n, here }; }
  select({ ids, all, on }) { const l = ids ? ids.filter((i) => this.files[i]) : this.list(all).map((f) => f.id); for (const i of l) on ? this.sel.add(i) : this.sel.delete(i); return this.picked(); }
  async preview(id) { const f = this.files[id]; if (!f || f.kind !== 'image' || f.size > 40 << 20 || f.q === 'bad') return null; const mime = { jpg: 'jpeg', jpeg: 'jpeg', jpe: 'jpeg', jfif: 'jpeg', png: 'png', gif: 'gif', bmp: 'bmp', webp: 'webp', avif: 'avif' }[f.ext]; if (!mime) return null; const rd = await this.open(); try { const l = []; for await (const b of data(rd, f)) l.push(Buffer.from(b)); return `data:image/${mime};base64,` + Buffer.concat(l).toString('base64'); } finally { await rd.close(); } }
  async recover({ dest, folders }) { this.ctl = { cancelled: false }; const rd = await this.open(), l = [...this.sel].sort((a, b) => a - b).map((i) => this.files[i]); try { return await recoverAll(rd, l, dest, { folders }, (p, n, name) => this.send({ stage: 'save', p, found: n, name }), this.ctl); } finally { await rd.close(); } }
  async image({ source, dest }) { this.ctl = { cancelled: false }; const rd = await Reader.open(source.path, source.size); try { await layout(rd); return await makeImage(rd, dest, (p, n) => this.send({ stage: 'image', p, found: n }), this.ctl); } finally { await rd.close(); } }
  async save(file) { await fs.promises.writeFile(file, await gz(JSON.stringify({ format: 'paker-recovery', v: 1, src: this.src, resume: this.resume, files: this.files }))); return true; }
  async load({ file, sources }) { // plik sesji jest niezaufany: sprawdzamy kształt i nośnik
    const o = JSON.parse((await ungz(await fs.promises.readFile(file), { maxOutputLength: Math.min(1 << 30, require('buffer').constants.MAX_LENGTH) })).toString('utf8')); const n = (x) => Number.isSafeInteger(x) && x >= 0;
    if (o.format !== 'paker-recovery' || o.v !== 1 || !o.src || typeof o.src.print !== 'string' || !Array.isArray(o.files)) throw new Error('SESSION');
    let src = null; for (const s of sources) { let rd; try { rd = await Reader.open(s.path, s.size); const p = (await layout(rd)).filter((x) => !(x.vol && x.vol.locked)); if (JSON.stringify([rd.size, p.map((x) => ({ fs: x.vol ? x.vol.fs : '', size: x.size, off: x.off, serial: x.vol && x.vol.serial }))]) === o.src.print) src = s; } catch { /* inny nośnik */ } finally { if (rd) await rd.close(); } if (src) break; }
    if (!src) throw new Error('OTHER_DRIVE'); this.reset(); this.src = { ...src, print: o.src.print, parts: JSON.parse(o.src.print)[1], deep: !!o.src.deep };
    for (const f of o.files) { if (typeof f.name !== 'string' || typeof f.ext !== 'string' || !n(f.size) || !Array.isArray(f.runs) || !f.runs.every((r) => (r.off === -1 || n(r.off)) && n(r.len))) continue; this.add({ src: f.src === 'content' ? 'content' : 'name', name: f.name, dir: Array.isArray(f.dir) ? f.dir.map(String) : [], ext: f.ext.slice(0, 12), size: f.size, mtime: n(f.mtime) ? f.mtime : null, runs: f.runs, q: ['good', 'partial', 'bad', 'unknown'].includes(f.q) ? f.q : 'unknown', resident: typeof f.resident === 'string' ? f.resident : undefined, unit: n(f.unit) && f.unit ? f.unit : undefined, init: n(f.init) ? f.init : undefined, encrypted: f.encrypted ? true : undefined, broken: f.broken ? true : undefined }); }
    if (o.resume && n(o.resume.part) && n(o.resume.at)) this.resume = { part: o.resume.part, at: o.resume.at, print: o.src.print }; return this.summary(false);
  }
}
module.exports = { Engine, rate };
