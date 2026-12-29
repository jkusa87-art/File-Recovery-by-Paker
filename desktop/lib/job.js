'use strict';
// Rozmowa z wątkiem, w którym działa silnik. Gdy wątek padnie, oczekujące polecenia dostają błąd, a następne uruchamia go od nowa.
const path = require('path'), { Worker } = require('worker_threads');
const FILE = path.join(__dirname, 'worker.js').replace(/app\.asar(?=[\\/])/, 'app.asar.unpacked');
class Job {
  constructor(onProgress, onCrash = () => {}) { this.onProgress = onProgress; this.onCrash = onCrash; this.w = null; this.n = 0; this.wait = new Map(); }
  start() {
    const w = this.w = new Worker(FILE);
    w.on('message', (m) => { if (m.progress) { this.onProgress(m.progress); return; } const p = this.wait.get(m.id); if (!p) return; this.wait.delete(m.id); m.error ? p.no(new Error(m.error)) : p.ok(m.ok); });
    const gone = (e) => { if (this.w !== w) return; this.w = null; for (const p of this.wait.values()) p.no(new Error(e && e.code === 'ERR_WORKER_OUT_OF_MEMORY' ? 'MEMORY' : 'WORKER')); this.wait.clear(); this.onCrash(); };
    w.on('error', gone); w.on('exit', () => gone());
  }
  run(cmd, arg) { if (!this.w) this.start(); return new Promise((ok, no) => { const id = ++this.n; this.wait.set(id, { ok, no }); this.w.postMessage({ id, cmd, arg }); }); }
  cancel() { if (this.w) this.w.postMessage({ cmd: 'cancel' }); }
  stop() { const w = this.w; this.w = null; this.wait.clear(); return w ? w.terminate() : null; }
}
module.exports = { Job, FILE };
