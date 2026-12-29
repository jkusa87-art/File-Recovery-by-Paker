'use strict';
// Kopia nośnika do pliku .img: najpierw miejsca zdrowe, dopiero potem trudne, żeby nie męczyć słabego dysku.
const fs = require('fs');
async function makeImage(rd, dest, onProgress, ctl, block = 1048576) {
  const fh = await fs.promises.open(dest, 'wx'), hard = []; let bad = 0, last = 0, done = false; const buf = Buffer.alloc(block);
  const put = async (b, at) => { let w = 0; while (w < b.length) w += (await fh.write(b, w, b.length - w, at + w)).bytesWritten; };
  try {
    for (let p = 0; p < rd.size; p += block) {
      if (ctl.cancelled) return { cancelled: true }; const n = Math.min(block, rd.size - p), b = buf.subarray(0, n);
      let good = false; try { good = (await rd.raw(p, b)) === n; } catch { /* do drugiego przejścia */ } if (good) await put(b, p); else hard.push([p, n]);
      if (Date.now() - last > 200) { last = Date.now(); onProgress(p / rd.size, hard.length); }
    }
    for (let i = 0; i < hard.length; i++) { if (ctl.cancelled) return { cancelled: true }; const [p, n] = hard[i], was = rd.badBytes, b = await rd.aligned(p, n); await put(b, p); bad += rd.badBytes - was; onProgress(1, hard.length - i); }
    await fh.truncate(rd.size); done = true; return { size: rd.size, badBytes: bad };
  } finally { await fh.close(); if (!done) await fs.promises.unlink(dest).catch(() => {}); }
}
module.exports = { makeImage };
