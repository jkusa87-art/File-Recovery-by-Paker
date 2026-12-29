'use strict';
// Nośniki, z których można odzyskiwać. Okno dostaje tylko opis i id; ścieżki urządzeń zostają w głównym procesie.
const path = require('path');

// Temperatura i zwykłe zużycie nie przeszkadzają w odzyskiwaniu; ostrzegamy przy oznakach uszkodzenia.
const hurt = (d) => ((d.smartInfo && d.smartInfo.findings) || []).some((f) => (f.level === 'bad' && f.key !== 'temp' && f.key !== 'wear') || (f.key === 'errors' && f.level === 'warn'));

function isSystem(mount, env = process.env, platform = process.platform) {
  if (platform === 'win32') return !!env.SystemDrive && mount.slice(0, 2).toUpperCase() === env.SystemDrive.toUpperCase();
  return mount === '/' || mount === '/home';
}

/** drives: wynik lib/drives.js. Zwraca Map id → źródło. */
function build(drives, { env, platform = process.platform } = {}) {
  const map = new Map();
  for (const d of drives) {
    const vols = (d.volumes || []).map((v) => {
      const win = platform === 'win32', letter = win ? v.mount.charAt(0).toUpperCase() : '';
      /* Rozmiar partycji, nie ten z systemu plików: dla FAT Windows podaje sam obszar danych (bez początku i tablic), a bez systemu plików nic.
         Koniec, którego przez literę dysku nie da się odczytać, odcina layout() w volumes.js. */
      return { id: win ? `vol:${letter}` : `vol:${v.dev}`, type: 'volume', drive: d.id, index: d.index, print: d.print || '', letter, mount: v.mount, dev: v.dev || '', under: v.under || [], path: win ? `\\\\.\\${letter}:` : v.dev, label: v.label || '', fs: v.fs || '', size: v.psize || v.size || 0, free: v.free, system: isSystem(v.mount || '', env, platform) };
    });
    map.set(d.id, { id: d.id, type: 'drive', drive: d.id, index: d.index, print: d.print || '', path: d.devicePath, under: d.under || [], size: d.sizeBytes, label: d.model || '', system: vols.some((v) => v.system), info: d });
    for (const v of vols) map.set(v.id, v);
  }
  return map;
}
function image(file, size) { return { id: 'img:' + file, type: 'image', path: file, size, label: path.basename(file), system: false }; }

function describe(map) {
  const drives = [], images = [];
  for (const s of map.values()) {
    if (s.type === 'image') images.push({ id: s.id, type: s.type, label: s.label, size: s.size });
    else if (s.type === 'drive') drives.push({ id: s.id, type: s.type, label: s.label, size: s.size, bus: s.info.busType, media: s.info.mediaType, system: s.system, hurt: hurt(s.info), smart: s.info.smartInfo ? s.info.smartInfo.status : 'unknown', volumes: [] });
    else drives[drives.length - 1].volumes.push({ id: s.id, type: s.type, name: s.letter ? s.letter + ':' : path.basename(s.dev), label: s.label, fs: s.fs, size: s.size, system: s.system });
  }
  return { drives, images };
}
module.exports = { build, image, describe, hurt, isSystem };
