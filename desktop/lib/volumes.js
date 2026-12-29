'use strict';
// Rozpoznanie systemu plików i partycji na dysku lub w obrazie.
const { u64 } = require('./util');
const ntfs = require('./ntfs'), fat = require('./fat'), exfat = require('./exfat');
const LIB = { NTFS: ntfs, exFAT: exfat, FAT32: fat, FAT16: fat, FAT12: fat };

async function openVolume(rd, base, size) {
  const b = await rd.read(base, 512), id = b.length >= 11 ? b.toString('latin1', 3, 11) : '';
  if (id === '-FVE-FS-') return { fs: 'BitLocker', locked: true, base };
  for (const m of [ntfs, exfat, fat]) { let v = null; try { v = await m.open(rd, base, size); } catch { /* uszkodzony opis */ } if (v) return v; }
  return null;
}
async function partitions(rd) {
  const b = await rd.read(0, 512); if (b.length < 512 || b[510] !== 0x55 || b[511] !== 0xAA) return [];
  const out = [], ent = (o, base) => ({ type: b0[o + 4], start: base + b0.readUInt32LE(o + 8), n: b0.readUInt32LE(o + 12) }); let b0 = b;
  const first = [0, 1, 2, 3].map((i) => ent(446 + i * 16, 0));
  if (first.some((e) => e.type === 0xEE)) {
    for (const ss of [512, 4096]) { const h = await rd.read(ss, 512); if (h.toString('latin1', 0, 8) !== 'EFI PART') continue; const n = Math.min(256, h.readUInt32LE(80)), z = h.readUInt32LE(84); if (z < 128 || z > 1024) continue; const t = await rd.read(u64(h, 72) * ss, n * z); for (let i = 0; (i + 1) * z <= t.length; i++) { const a = u64(t, i * z + 32), e = u64(t, i * z + 40); if (a && e >= a && !t.subarray(i * z, i * z + 16).every((x) => !x)) out.push({ off: a * ss, size: (e - a + 1) * ss }); } break; }
  } else for (const e of first) {
    if (!e.type || !e.n) continue;
    if ([5, 15, 0x85].includes(e.type)) { let at = e.start; for (let k = 0; k < 64 && at; k++) { b0 = await rd.read(at * 512, 512); if (b0.length < 512 || b0[510] !== 0x55) break; const l = ent(446, at), nx = ent(462, e.start); if (l.type && l.n) out.push({ off: l.start * 512, size: l.n * 512 }); at = nx.type && nx.n ? nx.start : 0; } b0 = b; } else out.push({ off: e.start * 512, size: e.n * 512 });
  }
  return out.filter((p) => p.off < rd.size).map((p) => ({ off: p.off, size: Math.min(p.size, rd.size - p.off) }));
}
/** Lista obszarów do przeszukania. Cały nośnik bez rozpoznanego systemu plików też jest obszarem (głębokie szukanie). */
async function layout(rd) {
  const whole = await openVolume(rd, 0, rd.size); if (whole) { if (/^\\\\\.\\[a-z]:$/i.test(rd.path) && whole.size > 0) rd.size = Math.min(rd.size, whole.fs === 'NTFS' ? whole.clusters * whole.cluster : whole.size); // Windows przez literę dysku czyta tylko do końca systemu plików (na NTFS do ostatniego pełnego klastra)
    return [{ off: 0, size: rd.size, vol: whole }]; }
  const out = []; for (const p of await partitions(rd)) out.push({ ...p, vol: await openVolume(rd, p.off, p.size) });
  return out.length ? out : [{ off: 0, size: rd.size, vol: null }];
}
const listDeleted = (rd, vol, onProgress, ctl) => LIB[vol.fs].listDeleted(rd, vol, onProgress, ctl);
module.exports = { layout, openVolume, partitions, listDeleted };
