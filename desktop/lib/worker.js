'use strict';
const { parentPort } = require('worker_threads'); const { Engine } = require('./engine');
const e = new Engine((p) => parentPort.postMessage({ progress: p }));
const CMD = new Set(['scan', 'query', 'select', 'preview', 'recover', 'image', 'save', 'load', 'summary', 'picked', 'reset']);
parentPort.on('message', async (m) => {
  if (m.cmd === 'cancel') { e.cancel(); return; }
  try { if (!CMD.has(m.cmd)) throw new Error('CMD'); parentPort.postMessage({ id: m.id, ok: await e[m.cmd](m.arg) }); } catch (x) { parentPort.postMessage({ id: m.id, error: x.code || x.message }); }
});
