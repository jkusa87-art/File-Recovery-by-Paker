'use strict';
// Czy początek pliku pasuje do rozszerzenia? true / false / null (nie wiadomo, bo tego typu nie znamy).
const has = (b, o, s) => b.length >= o + s.length && b.toString('latin1', o, o + s.length) === s;
const zip = (b) => has(b, 0, 'PK\x03\x04') || has(b, 0, 'PK\x05\x06');
const ole = (b) => has(b, 0, '\xD0\xCF\x11\xE0');
const tiff = (b) => has(b, 0, 'II*\0') || has(b, 0, 'MM\0*');
const ftyp = (b) => ['ftyp', 'moov', 'mdat', 'wide', 'free', 'skip', 'pnot'].some((s) => has(b, 4, s));
const riff = (t) => (b) => has(b, 0, 'RIFF') && has(b, 8, t);
const M = {
  jpg: (b) => b[0] === 0xFF && b[1] === 0xD8 && b[2] === 0xFF, png: (b) => has(b, 0, '\x89PNG\r\n'), gif: (b) => has(b, 0, 'GIF8'), bmp: (b) => has(b, 0, 'BM'),
  webp: riff('WEBP'), wav: riff('WAVE'), avi: riff('AVI '), heic: ftyp, mp4: ftyp, tif: tiff, cr3: ftyp,
  pdf: (b) => b.toString('latin1', 0, 1024).includes('%PDF-'), zip, doc: (b) => ole(b) || has(b, 0, '{\\rtf') || zip(b), rtf: (b) => has(b, 0, '{\\rtf'),
  '7z': (b) => has(b, 0, '7z\xBC\xAF'), rar: (b) => has(b, 0, 'Rar!'), exe: (b) => has(b, 0, 'MZ'), gz: (b) => b[0] === 0x1F && b[1] === 0x8B,
  mp3: (b) => has(b, 0, 'ID3') || (b[0] === 0xFF && (b[1] & 0xE0) === 0xE0), ogg: (b) => has(b, 0, 'OggS'), flac: (b) => has(b, 0, 'fLaC') || has(b, 0, 'ID3'),
  mkv: (b) => has(b, 0, '\x1A\x45\xDF\xA3'), psd: (b) => has(b, 0, '8BPS'), db: (b) => has(b, 0, 'SQLite format 3')
};
const ALIAS = { jpeg: 'jpg', jpe: 'jpg', jfif: 'jpg', heif: 'heic', avif: 'heic', mov: 'mp4', m4v: 'mp4', m4a: 'mp4', '3gp': 'mp4', tiff: 'tif', cr2: 'tif', nef: 'tif', arw: 'tif', dng: 'tif',
  docx: 'zip', xlsx: 'zip', pptx: 'zip', odt: 'zip', ods: 'zip', odp: 'zip', epub: 'zip', apk: 'zip', jar: 'zip', xls: 'doc', ppt: 'doc', msg: 'doc', dll: 'exe', webm: 'mkv', opus: 'ogg', sqlite: 'db' };
delete ALIAS.db; delete M.db; // „.db” bywa też innym formatem
M.sqlite = (b) => has(b, 0, 'SQLite format 3'); ALIAS.sqlite = 'sqlite';
function matches(ext, b) { const f = M[ALIAS[ext] || ext]; return f && b.length ? !!f(b) : null; }
module.exports = { matches };
