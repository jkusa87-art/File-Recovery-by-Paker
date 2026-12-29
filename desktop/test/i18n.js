'use strict';
// Każdy polski tekst okna ma 14 tłumaczeń, a pola {0} zgadzają się we wszystkich językach.
const fs = require('fs'), path = require('path'), assert = require('assert'), R = (f) => fs.readFileSync(path.join(__dirname, '..', 'renderer', f), 'utf8');
const rows = /var RAW = `([\s\S]*?)`;/.exec(R('i18n.js'))[1].split('\n').map((l) => l.split('|')), keys = new Set(rows.map((r) => r[0]));
for (const r of rows) { assert.equal(r.length, 14, r[0]); const f = (s) => (s.match(/\{\d\}/g) || []).sort().join(); for (const c of r) { assert(c.trim(), r[0]); assert.equal(f(c), f(r[0]), c); } }
const miss = [...R('index.html').matchAll(/>([^<>]+)</g)].map((m) => m[1].trim()).filter((t) => t && !keys.has(t) && !['File Recovery', 'File Recovery by Paker'].includes(t));
for (const m of R('app.js').matchAll(/'([^'\n]*)'/g)) if (/[ąćęłńóśźż]/i.test(m[1]) && !keys.has(m[1]) && !m[1].startsWith('Odzyskiwanie') && !/^Ob|^Récup|^Recupera/.test(m[1])) miss.push(m[1]);
assert.deepEqual(miss, []); console.log('teksty: ' + rows.length + ' × 14 języków OK');
