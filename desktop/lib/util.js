'use strict';
const tick = () => new Promise((r) => setImmediate(r));
const u64 = (b, o) => b.readUInt32LE(o) + b.readUInt32LE(o + 4) * 4294967296;
const u64be = (b, o) => b.readUInt32BE(o) * 4294967296 + b.readUInt32BE(o + 4);
const fileTime = (b, o) => { const v = u64(b, o); const t = v / 10000 - 11644473600000; return t > 0 && t < 4102444800000 ? Math.round(t) : null; };
function dosTime(d, t) {
  if (!d) return null;
  const x = new Date(1980 + (d >> 9), ((d >> 5) & 15) - 1, d & 31, t >> 11, (t >> 5) & 63, (t & 31) * 2).getTime();
  return Number.isFinite(x) ? x : null;
}
const extOf = (n) => { const m = /\.([^.\\/ ]{1,10})$/.exec(n || ''); return m ? m[1].toLowerCase() : ''; };
let table;
function crc32(buf) {
  if (!table) { table = new Uint32Array(256); for (let i = 0; i < 256; i++) { let c = i; for (let k = 0; k < 8; k++) c = c & 1 ? (c >>> 1) ^ 0xEDB88320 : c >>> 1; table[i] = c >>> 0; } }
  let c = 0xFFFFFFFF; for (let i = 0; i < buf.length; i++) c = table[(c ^ buf[i]) & 255] ^ (c >>> 8); return (c ^ 0xFFFFFFFF) >>> 0;
}
// łączy sąsiednie odcinki
function mergeRuns(runs) {
  const o = [];
  for (const r of runs) { if (!r.len) continue; const l = o[o.length - 1]; if (l && ((r.off < 0 && l.off < 0) || (r.off >= 0 && l.off >= 0 && l.off + l.len === r.off))) l.len += r.len; else o.push({ off: r.off, len: r.len }); }
  return o;
}
function cutRuns(runs, size) { const o = []; for (const r of runs) { if (size <= 0) break; const n = Math.min(r.len, size); o.push({ off: r.off, len: n }); size -= n; } return o; }
const KINDS = {
  image: 'jpg jpeg jpe jfif png gif bmp webp heic heif avif tif tiff cr2 cr3 nef arw dng raf orf rw2 pef srw psd ico svg', video: 'mp4 mov m4v 3gp avi mkv webm mts m2ts wmv mpg mpeg flv vob',
  audio: 'mp3 wav m4a ogg opus flac aac wma mid aiff', doc: 'pdf doc docx xls xlsx ppt pptx odt ods odp rtf txt csv epub mobi xml html htm md pst msg eml',
  archive: 'zip 7z rar tar gz bz2 xz iso cab apk jar'
};
const KIND = {}; for (const k of Object.keys(KINDS)) for (const e of KINDS[k].split(' ')) KIND[e] = k;
const kindOf = (ext) => KIND[ext] || 'other';
module.exports = { tick, u64, u64be, fileTime, dosTime, extOf, crc32, mergeRuns, cutRuns, kindOf };
