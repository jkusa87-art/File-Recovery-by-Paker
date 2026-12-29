'use strict';
// Zapis odzyskanych plików do wybranego folderu (zawsze poza przeszukiwanym nośnikiem – pilnuje tego main.js).
const fs = require('fs'), path = require('path');
const { readCompressed } = require('./ntfs');
const { kindOf } = require('./util');
const RES = /^(con|prn|aux|nul|com[0-9]|lpt[0-9])(\.|$)/i;
function safe(n) { n = String(n).replace(/[\x00-\x1f<>:"/\\|?*]/g, '_').replace(/[. ]+$/, ''); if (!n || /^\.+$/.test(n)) n = '_'; if (RES.test(n)) n = '_' + n; return n.length > 200 ? n.slice(0, 190) + n.slice(-10) : n; }
async function* data(rd, f) {
  if (f.resident) { yield Buffer.from(f.resident, 'base64'); return; }
  if (f.unit) { yield* readCompressed(rd, f); return; }
  const init = f.init == null ? f.size : f.init, have = f.runs.reduce((a, r) => a + r.len, 0), end = Math.min(f.size, have);
  for (let p = 0; p < end; p += 4194304) { const n = Math.min(4194304, end - p); let b = await rd.readRuns(f.runs, p, n); if (p + n > init) { b = Buffer.from(b); b.fill(0, Math.max(0, init - p)); } yield b; }
}
const FOLDER = { image: 'Images', video: 'Video', audio: 'Audio', doc: 'Documents', archive: 'Archives', other: 'Other' };
function target(dest, f, folders = FOLDER) { const parts = f.src === 'name' ? f.dir.map((d) => (d === '?' ? '_' : safe(d))) : [folders[kindOf(f.ext)], f.ext.toUpperCase()]; return { dir: path.join(dest, ...parts), name: safe(f.name) }; }
// Windows odmawia (EPERM) utworzenia katalogu głównego dysku, np. E:\, choć on już istnieje
async function makeDir(d) { const is = async () => { try { return (await fs.promises.stat(d)).isDirectory(); } catch { return false; } }; if (await is()) return; try { await fs.promises.mkdir(d, { recursive: true }); } catch (e) { if (!(await is())) throw e; } }
async function create(dir, name) { // nigdy nie nadpisuje istniejących plików
  await makeDir(dir); const e = path.extname(name), b = name.slice(0, name.length - e.length);
  for (let i = 1; i < 100000; i++) { const p = path.join(dir, i === 1 ? name : `${b} (${i})${e}`); try { return [await fs.promises.open(p, 'wx'), p]; } catch (x) { if (x.code !== 'EEXIST') throw x; } } throw new Error('NAME');
}
async function recoverAll(rd, files, dest, { folders } = {}, onProgress, ctl) {
  const total = files.reduce((a, f) => a + f.size, 0), errors = []; let done = 0, ok = 0, last = 0;
  for (const f of files) {
    if (ctl.cancelled) break; let fh, p, n = 0;
    try {
      const t = target(dest, f, folders); [fh, p] = await create(t.dir, t.name);
      for await (const b of data(rd, f)) { if (ctl.cancelled) throw Object.assign(new Error('CANCELLED'), { cancel: true }); let w = 0; while (w < b.length) w += (await fh.write(b, w, b.length - w)).bytesWritten; n += b.length; if (Date.now() - last > 200) { last = Date.now(); onProgress((done + n) / Math.max(1, total), ok, f.name); } }
      await fh.close(); fh = null; if (f.mtime) await fs.promises.utimes(p, new Date(), new Date(f.mtime)).catch(() => {}); ok++;
    } catch (e) { if (fh) await fh.close().catch(() => {}); if (p) await fs.promises.unlink(p).catch(() => {}); if (e.cancel) break; errors.push({ name: f.name, code: e.code || e.message }); if (e.code === 'ENOSPC') break; }
    done += f.size;
  }
  return { ok, errors, cancelled: !!ctl.cancelled, total: files.length };
}
module.exports = { recoverAll, makeDir, data, target, safe };
