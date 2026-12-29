'use strict';
// Ocena szans: czy miejsce pliku zajął ktoś inny, czy dane nie są wyzerowane (TRIM), czy początek pasuje do rozszerzenia.
const { tick } = require('./util');
const { matches } = require('./magic');
function occupied(vol, f) {
  if (!vol || !vol.isFree || !f.runs.length) return 0; let n = 0, all = 0;
  for (const r of f.runs) { if (r.off < 0) continue; const a = Math.floor((r.off - vol.dataBase) / vol.cluster), z = Math.floor((r.off + r.len - 1 - vol.dataBase) / vol.cluster), st = Math.max(1, Math.floor((z - a + 1) / 4096)); for (let c = a; c <= z; c += st) { all++; if (!vol.isFree(c)) n++; } }
  return all ? n / all : 0;
}
async function rate(rd, vol, f) {
  if (f.encrypted) return 'bad'; if (f.src === 'content') return f.broken ? 'partial' : 'good'; if (f.resident) return 'good';
  if (!f.runs.length) return 'bad';
  const o = occupied(vol, f); if (o >= 0.999) return 'bad';
  const h = f.unit ? null : await rd.readRuns(f.runs, 0, Math.min(4096, f.size)); let m = null;
  if (h) { if (f.size >= 512 && h.every((x) => !x)) { const mid = Math.floor(f.size / 2), c = await rd.readRuns(f.runs, mid, Math.min(4096, f.size - mid)); if (c.every((x) => !x)) return 'bad'; } m = matches(f.ext, h); }
  if (m === false) return 'bad'; if (o > 0 || f.broken) return 'partial'; if (f.guess) return m ? 'good' : 'unknown'; return m === null && vol.isFree == null ? 'unknown' : 'good';
}
async function rateAll(rd, items, onProgress, ctl, cap = 60000) { // items: [{f, vol}] – w kolejności na nośniku, żeby głowica nie skakała
  const l = items.slice().sort((a, b) => ((a.f.runs[0] || {}).off || 0) - ((b.f.runs[0] || {}).off || 0)); let last = 0;
  for (let i = 0; i < l.length; i++) { const { f, vol } = l[i]; if (ctl.cancelled || i > cap) { const o = occupied(vol, f); f.q = f.resident ? 'good' : o >= 0.999 || f.encrypted ? 'bad' : o > 0 || f.broken ? 'partial' : 'unknown'; } else f.q = await rate(rd, vol, f); if (Date.now() - last > 200) { last = Date.now(); onProgress(i / l.length); await tick(); } }
}
module.exports = { rate, rateAll, occupied };
