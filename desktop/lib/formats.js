'use strict';
// Rozpoznawanie plików po zawartości. Każda funkcja sprawdza budowę pliku i zwraca { ext, size, partial?, name? } albo null.
// s.get(pozycja, długość) czyta od początku pliku po wolnym miejscu; s.max to koniec wolnego miejsca.
const { u64, u64be, crc32 } = require('./util');
const MB = 1048576, GB = 1024 * MB;
const str = (b, a, n) => b.toString('latin1', a, a + n);

async function* chunks(s, from, cap, over = 64) { // okna z zakładką, do szukania znaczników
  for (let p = from; p < cap; p += 524288 - over) { const b = await s.get(p, 524288); if (b.length < 4) return; yield [p, b]; if (b.length < 524288) return; }
}
async function jpg(s) {
  let p = 2, sof = false, sos = false; const cap = Math.min(s.max, 200 * MB);
  for (let n = 0; n < 5000; n++) {
    const h = await s.get(p, 4); if (h.length < 4 || h[0] !== 0xFF) return sos ? { ext: 'jpg', size: p, partial: true } : null;
    const m = h[1]; if (m === 0xFF) { p++; continue; }
    if (m === 0xD9) return sof && sos ? { ext: 'jpg', size: p + 2 } : null;
    if (m === 0x01 || (m >= 0xD0 && m <= 0xD7)) { p += 2; continue; }
    if (m < 0xC0) return sos ? { ext: 'jpg', size: p, partial: true } : null;
    const len = h.readUInt16BE(2); if (len < 2) return null;
    if (m >= 0xC0 && m <= 0xCF && ![0xC4, 0xC8, 0xCC].includes(m)) { const f = await s.get(p + 4, 5); if (f.length < 5 || !f.readUInt16BE(3)) return null; sof = true; }
    p += 2 + len;
    if (m !== 0xDA) continue;
    if (!sof) return null; sos = true; let found = -1, bad = false;
    outer: for await (const [q, b] of chunks(s, p, cap, 2)) for (let i = b.indexOf(0xFF); i >= 0 && i + 1 < b.length; i = b.indexOf(0xFF, i + 1)) {
      const c = b[i + 1]; if (c === 0 || c === 0xFF || (c >= 0xD0 && c <= 0xD7)) continue;
      found = q + i; bad = !(c === 0xD9 || c === 0xDA || c === 0xC4 || c === 0xDB || c === 0xDD || c === 0xFE || (c >= 0xE0 && c <= 0xEF)); break outer;
    }
    if (found < 0) return null; if (bad) return { ext: 'jpg', size: found, partial: true }; p = found;
  }
  return null;
}
async function png(s) {
  let p = 8; for (let n = 0; n < 1e5; n++) {
    const h = await s.get(p, 8); if (h.length < 8) return null; const len = h.readUInt32BE(0), t = str(h, 4, 4);
    if ((!n && t !== 'IHDR') || !/^[A-Za-z]{4}$/.test(t) || len > 0x7FFFFFFF) return n > 1 ? { ext: 'png', size: p, partial: true } : null;
    p += 12 + len; if (p > s.max) return null; if (t === 'IEND') return { ext: 'png', size: p };
  } return null;
}
async function gif(s) {
  const h = await s.get(0, 13); let p = 13 + (h[10] & 128 ? 3 * 2 ** ((h[10] & 7) + 1) : 0), img = 0;
  const sub = async () => { for (;;) { const b = await s.get(p, 1); if (!b.length) return false; p += 1 + b[0]; if (!b[0]) return true; if (p > 100 * MB) return false; } };
  for (;;) {
    const b = await s.get(p, 10); if (!b.length) return null;
    if (b[0] === 0x3B) return img ? { ext: 'gif', size: p + 1 } : null;
    if (b[0] === 0x21) { p += 2; if (!(await sub())) return null; } else if (b[0] === 0x2C && b.length === 10) { p += 11 + (b[9] & 128 ? 3 * 2 ** ((b[9] & 7) + 1) : 0); if (!(await sub())) return null; img++; } else return img ? { ext: 'gif', size: p, partial: true } : null;
  }
}
async function bmp(s) {
  const h = await s.get(0, 54); if (h.length < 54) return null; const size = h.readUInt32LE(2), off = h.readUInt32LE(10), dib = h.readUInt32LE(14), w = h.readInt32LE(18), ht = Math.abs(h.readInt32LE(22)), bpp = h.readUInt16LE(28);
  if (h.readUInt32LE(6) || ![40, 56, 108, 124].includes(dib) || h.readUInt16LE(26) !== 1 || ![1, 4, 8, 16, 24, 32].includes(bpp) || w < 1 || w > 65535 || ht < 1 || ht > 65535 || off < 54 || off > 2048 || size < off || size > GB) return null;
  if (!h.readUInt32LE(30) && size < off + Math.floor((w * bpp + 31) / 32) * 4 * ht) return null; return { ext: 'bmp', size };
}
async function riff(s) {
  const h = await s.get(0, 12), t = str(h, 8, 4), ext = { 'WAVE': 'wav', 'AVI ': 'avi', 'WEBP': 'webp' }[t]; if (!ext) return null;
  let size = h.readUInt32LE(4) + 8; if (size < 28) return null; size += size & 1;
  if (ext === 'avi') for (;;) { const n = await s.get(size, 12); if (n.length < 12 || str(n, 0, 4) !== 'RIFF' || str(n, 8, 4) !== 'AVIX') break; size += n.readUInt32LE(4) + 8; }
  return { ext, size };
}
async function pdf(s) {
  const cap = Math.min(s.max, GB), h = await s.get(0, 1024), lin = /\/Linearized[^>]*\/L\s+(\d+)/.exec(str(h, 0, 1024));
  if (lin) { const L = +lin[1]; const t = await s.get(Math.max(0, L - 1024), 1030); if (str(t, 0, 1030).includes('%%EOF')) return { ext: 'pdf', size: L }; }
  let end = 0;
  for await (const [q, b] of chunks(s, 0, cap, 64)) {
    for (let i = b.indexOf('%%EOF'); i >= 0; i = b.indexOf('%%EOF', i + 5)) {
      const at = q + i, back = str(await s.get(Math.max(0, at - 64), Math.min(64, at)), 0, 64), m = /startxref\s+(\d+)\s*$/.exec(back); if (!m) continue;
      const x = +m[1]; if (x > at) continue; if (x) { const y = str(await s.get(x, 24), 0, 24); if (!/^\s*(xref|\d+\s+\d+\s+obj)/.test(y)) continue; }
      const tail = await s.get(at + 5, 32); let e = 0; while (e < 2 && (tail[e] === 13 || tail[e] === 10)) e++; end = at + 5 + e;
      if (!/^\s*(\d+\s+\d+\s+obj|xref)/.test(str(tail, 0, 32))) return { ext: 'pdf', size: end }; // dalej nie ma kolejnej poprawki dokumentu
    }
    if (end && q > end + 16 * MB) break;
  }
  return end ? { ext: 'pdf', size: end } : null;
}
async function zip(s) {
  let p = 0, first = '', mime = ''; const cap = Math.min(s.max, 8 * GB); let scan = false;
  for (let n = 0; n < 2e5; n++) {
    const h = await s.get(p, 30); if (h.length < 22) return null; const sig = h.readUInt32LE(0);
    if (sig !== 0x04034B50) { if (sig !== 0x02014B50 && sig !== 0x06054B50 && sig !== 0x08064B50) { if (!n) return null; scan = true; } break; }
    const fl = h.readUInt16LE(6), cs = h.readUInt32LE(18), nl = h.readUInt16LE(26), xl = h.readUInt16LE(28);
    if (!n) { if (!nl || nl > 1024) return null; first = (await s.get(30, nl)).toString('utf8'); if (first === 'mimetype' && cs < 200) mime = str(await s.get(30 + nl + xl, cs), 0, cs); }
    if (fl & 8 || cs === 0xFFFFFFFF) { scan = true; break; } p += 30 + nl + xl + cs;
  }
  const limit = scan ? Math.min(cap, p + 512 * MB) : cap;
  for await (const [q, b] of chunks(s, p, limit, 64)) for (let i = b.indexOf('PK\x05\x06', 0, 'latin1'); i >= 0; i = b.indexOf('PK\x05\x06', i + 4, 'latin1')) {
    const at = q + i, e = await s.get(at, 22); if (e.length < 22) return null; const cds = e.readUInt32LE(12), cdo = e.readUInt32LE(16);
    if (cdo !== 0xFFFFFFFF && cdo + cds !== at) continue;
    const cd = str(await s.get(cdo === 0xFFFFFFFF ? Math.max(0, at - 65536) : cdo, Math.min(cds, 262144)), 0, 262144); let ext = 'zip';
    if (/opendocument\.text/.test(mime)) ext = 'odt'; else if (/opendocument\.spreadsheet/.test(mime)) ext = 'ods'; else if (/opendocument\.presentation/.test(mime)) ext = 'odp'; else if (/epub/.test(mime)) ext = 'epub';
    else if (cd.includes('[Content_Types].xml')) ext = cd.includes('word/document') ? 'docx' : cd.includes('xl/workbook') ? 'xlsx' : cd.includes('ppt/presentation') ? 'pptx' : 'zip';
    else if (cd.includes('AndroidManifest.xml')) ext = 'apk'; else if (first.startsWith('META-INF/')) ext = 'jar';
    return { ext, size: at + 22 + e.readUInt16LE(20) };
  }
  return null;
}
const BOX = new Set('ftyp moov mdat free skip wide uuid moof mfra sidx styp meta udta pnot emsg ssix prft pdin beam'.split(' '));
async function mp4(s) {
  const h = await s.get(0, 16); if (h.length < 16) return null; const brand = str(h, 8, 4); let p = 0, moov = false, mdat = 0, meta = false, partial = false;
  if (h.readUInt32BE(0) < 8 || h.readUInt32BE(0) > 4096) return null;
  for (let n = 0; n < 2e5; n++) {
    const b = await s.get(p, 16); if (b.length < 8) break; let len = b.readUInt32BE(0); const t = str(b, 4, 4); if (!BOX.has(t)) break;
    if (n && t === 'ftyp') break;
    if (len === 1) { if (b.length < 16) break; len = u64be(b, 8); if (len < 16) break; } else if (len < 8) break; // długość 0 = „do końca”, a końca nie znamy
    if (p + len > s.max) { partial = true; break; }
    if (t === 'moov') { const k = str(await s.get(p + (b.readUInt32BE(0) === 1 ? 16 : 8), 8), 4, 4); if (!['mvhd', 'udta', 'trak', 'iods', 'cmov', 'meta', 'uuid', 'free'].includes(k)) break; moov = true; }
    if (t === 'mdat') mdat = p + len; if (t === 'meta') meta = true; p += len;
  }
  const heif = /^(heic|heix|hevc|mif1|msf1|avif|avis)$/.test(brand); if (heif ? !(meta && p > 64) : !(moov && (mdat || p > 1024)) && !mdat) return null;
  const ext = heif ? (brand.startsWith('avi') ? 'avif' : 'heic') : brand === 'qt  ' ? 'mov' : /^M4A/.test(brand) ? 'm4a' : /^3g/.test(brand) ? '3gp' : /^crx/.test(brand) ? 'cr3' : 'mp4';
  // bez „moov” film nie ruszy, ale dane obrazu są, więc plik da się jeszcze naprawiać innym narzędziem
  return { ext, size: p, partial: partial || (!heif && !moov) || undefined };
}
async function sevenz(s) { const h = await s.get(0, 32); if (h.length < 32 || crc32(h.subarray(12, 32)) !== h.readUInt32LE(8)) return null; const size = 32 + u64(h, 12) + u64(h, 20); return size > 32 ? { ext: '7z', size } : null; }
async function rar(s) {
  const h = await s.get(0, 8); if (h[6] === 0) { // RAR 4
    let p = 7; for (let n = 0; n < 1e6; n++) { const b = await s.get(p, 11); if (b.length < 7) return null; const t = b[2], f = b.readUInt16LE(3), z = b.readUInt16LE(5); if (t < 0x72 || t > 0x7B || z < 7) return n > 2 ? { ext: 'rar', size: p, partial: true } : null; p += z + (f & 0x8000 || t === 0x74 ? b.readUInt32LE(7) : 0); if (t === 0x7B) return { ext: 'rar', size: p }; } return null;
  }
  if (h[6] !== 1 || h[7]) return null; let p = 8;
  for (let n = 0; n < 1e6; n++) {
    const b = await s.get(p, 64); if (b.length < 8) return null; let o = 4; const v = () => { let r = 0, m = 1; for (let i = 0; i < 9 && o < b.length; i++) { const x = b[o++]; r += (x & 127) * m; if (!(x & 128)) return r; m *= 128; } return NaN; };
    const hs = v(), at = o, t = v(), f = v(); let data = 0; if (f & 1) v(); if (f & 2) data = v(); if (!(t >= 1 && t <= 5) || !(hs > 0 && hs < 2097152) || Number.isNaN(data)) return n > 2 ? { ext: 'rar', size: p, partial: true } : null;
    p += at + hs + data; if (t === 5) return { ext: 'rar', size: p };
  } return null;
}
async function sqlite(s) { const h = await s.get(0, 100); if (h.length < 100) return null; let z = h.readUInt16BE(16); if (z === 1) z = 65536; const n = h.readUInt32BE(28); return z >= 512 && !(z & (z - 1)) && n ? { ext: 'sqlite', size: z * n } : null; }
async function ole(s) { // stare pliki Office
  const h = await s.get(0, 512); if (h.length < 512 || h.readUInt16LE(28) !== 0xFFFE) return null; const ss = 2 ** h.readUInt16LE(30), nf = h.readUInt32LE(44); if (![512, 4096].includes(ss) || !nf || nf > 1e5) return null;
  const list = []; for (let i = 0; i < 109 && list.length < nf; i++) list.push(h.readUInt32LE(76 + i * 4));
  let d = h.readUInt32LE(68); for (let g = 0; list.length < nf && d < 0xFFFFFFFA && g < 2000; g++) { const b = await s.get((d + 1) * ss, ss); if (b.length < ss) return null; for (let i = 0; i < ss / 4 - 1 && list.length < nf; i++) list.push(b.readUInt32LE(i * 4)); d = b.readUInt32LE(ss - 4); }
  let top = -1; for (let k = list.length - 1; k >= 0 && top < 0; k--) { if (list[k] > 0xFFFFFF) return null; const b = await s.get((list[k] + 1) * ss, ss); if (b.length < ss) return null; for (let i = ss / 4 - 1; i >= 0; i--) if (b.readUInt32LE(i * 4) !== 0xFFFFFFFF) { top = k * ss / 4 + i; break; } }
  if (top < 0) return null; const dir = (await s.get((h.readUInt32LE(48) + 1) * ss, 4096)).toString('utf16le');
  const ext = dir.includes('WordDocument') ? 'doc' : /Workbook|Book\0/.test(dir) ? 'xls' : dir.includes('PowerPoint Document') ? 'ppt' : dir.includes('__properties_version1') ? 'msg' : 'ole'; return { ext, size: (top + 2) * ss };
}
async function tiff(s) { // także zdjęcia RAW z aparatów
  const h = await s.get(0, 16); if (h.length < 16) return null; const le = h[0] === 0x49, r2 = (b, o) => (le ? b.readUInt16LE(o) : b.readUInt16BE(o)), r4 = (b, o) => (le ? b.readUInt32LE(o) : b.readUInt32BE(o));
  const Z = { 1: 1, 2: 1, 3: 2, 4: 4, 5: 8, 7: 1, 9: 4, 10: 8, 13: 4 }; let end = 8, make = '', dng = false, strips = 0; const todo = [r4(h, 4)], seen = new Set();
  while (todo.length && seen.size < 64) {
    const at = todo.shift(); if (!at || seen.has(at) || at > 4 * GB) continue; seen.add(at); const c = await s.get(at, 2); if (c.length < 2) return null; const n = r2(c, 0); if (!n || n > 1000) { if (seen.size === 1) return null; continue; }
    const b = await s.get(at + 2, n * 12 + 4); if (b.length < n * 12) return null; end = Math.max(end, at + 6 + n * 12); let so = null, sc = null, prev = 0;
    for (let i = 0; i < n; i++) {
      const o = i * 12, tag = r2(b, o), ty = r2(b, o + 2), ct = r4(b, o + 4), sz = (Z[ty] || 0) * ct; if (!Z[ty] || tag < prev - 40000) { if (seen.size === 1) return null; continue; } prev = tag;
      const p = sz > 4 ? r4(b, o + 8) : at + 2 + o + 8; if (sz > 4) end = Math.max(end, p + sz);
      const vals = async () => { const v = await s.get(p, Math.min(sz, 1 << 20)); const r = []; for (let k = 0; k + Z[ty] <= v.length; k += Z[ty]) r.push(Z[ty] === 2 ? r2(v, k) : r4(v, k)); return r; };
      if ([273, 324, 513].includes(tag)) so = await vals(); if ([279, 325, 514].includes(tag)) sc = await vals();
      if ([330, 34665, 34853].includes(tag) && [4, 13].includes(ty)) todo.push(...(await vals()).slice(0, 16)); if (tag === 271) make = str(await s.get(p, Math.min(sz, 32)), 0, 32); if (tag === 50706) dng = true;
      if (so && sc && so.length === sc.length) { for (let k = 0; k < so.length; k++) end = Math.max(end, so[k] + sc[k]); strips++; so = sc = null; }
    }
    if (b.length >= n * 12 + 4) todo.push(r4(b, n * 12));
  }
  if (!strips || end > 2 * GB) return null; const ext = str(h, 8, 2) === 'CR' ? 'cr2' : dng ? 'dng' : /^NIKON/i.test(make) ? 'nef' : /^SONY/i.test(make) ? 'arw' : /^PENTAX/i.test(make) ? 'pef' : 'tif'; return { ext, size: end };
}
async function mkv(s) {
  const h = await s.get(0, 128), vint = (b, o) => { if (o >= b.length || !b[o]) return null; const n = Math.clz32(b[o]) - 23; let v = b[o] & (0xFF >> n), all = v === (0xFF >> n); for (let i = 1; i < n; i++) { v = v * 256 + b[o + i]; if (b[o + i] !== 255) all = false; } return [all ? -1 : v, n]; };
  const a = vint(h, 4); if (!a) return null; const q = 4 + a[1] + a[0], g = await s.get(q, 16); if (g.length < 12 || g.readUInt32BE(0) !== 0x18538067) return null; const z = vint(g, 4); if (!z || z[0] < 0) return null; return { ext: str(h, 0, 128).includes('webm') ? 'webm' : 'mkv', size: q + 4 + z[1] + z[0] };
}
async function ogg(s) {
  let p = 0, ext = 'ogg'; for (let n = 0; n < 5e6; n++) { const h = await s.get(p, 27); if (h.length < 27 || str(h, 0, 4) !== 'OggS') return n > 2 ? { ext, size: p } : null; const g = await s.get(p + 27, h[26]); let z = 27 + h[26]; for (const x of g) z += x; if (!n && str(await s.get(p + 27 + h[26], 8), 0, 8) === 'OpusHead') ext = 'opus'; p += z; } return null;
}
const BR = [0, 32, 40, 48, 56, 64, 80, 96, 112, 128, 160, 192, 224, 256, 320], BR2 = [0, 8, 16, 24, 32, 40, 48, 56, 64, 80, 96, 112, 128, 144, 160], SR = [44100, 48000, 32000];
async function mp3(s) {
  const h = await s.get(0, 10); let p = 0; if (str(h, 0, 3) === 'ID3') { if (h[3] > 4 || (h[6] | h[7] | h[8] | h[9]) & 128) return null; p = 10 + (h[6] << 21 | h[7] << 14 | h[8] << 7 | h[9]); }
  let n = 0; for (; n < 5e5; n++) { const b = await s.get(p, 4); if (b.length < 4 || b[0] !== 0xFF || (b[1] & 0xE6) !== 0xE2) break; const v = (b[1] >> 3) & 3, br = b[2] >> 4, sr = (b[2] >> 2) & 3; if (v === 1 || !br || br === 15 || sr === 3) break; const rate = SR[sr] / (v === 3 ? 1 : v === 2 ? 2 : 4); p += Math.floor((v === 3 ? 144000 * BR[br] : 72000 * BR2[br]) / rate) + ((b[2] >> 1) & 1); }
  if (n < 30) return null; if (str(await s.get(p, 3), 0, 3) === 'TAG') p += 128; return { ext: 'mp3', size: p };
}
/** Szybki test pierwszych bajtów: zwraca funkcję sprawdzającą albo null. */
function detect(b, o) {
  const w = b.readUInt32BE(o);
  switch (w) {
    case 0x89504E47: return png; case 0x47494638: return gif; case 0x52494646: return riff; case 0x25504446: return pdf; case 0x504B0304: return zip; case 0x377ABCAF: return sevenz; case 0x52617221: return rar;
    case 0x53514C69: return sqlite; case 0xD0CF11E0: return ole; case 0x49492A00: case 0x4D4D002A: return tiff; case 0x1A45DFA3: return mkv; case 0x4F676753: return ogg;
  }
  if (w >>> 8 === 0xFFD8FF) return jpg; if (w >>> 16 === 0x424D) return bmp; if (w >>> 8 === 0x494433) return mp3;
  if (b.readUInt32BE(o + 4) === 0x66747970) return mp4; return null;
}
module.exports = { detect };
