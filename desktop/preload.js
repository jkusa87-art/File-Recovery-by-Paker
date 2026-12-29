'use strict';
const { contextBridge, ipcRenderer } = require('electron');
const inv = (ch) => (a) => ipcRenderer.invoke(ch, a);
contextBridge.exposeInMainWorld('paker', {
  list: inv('list'), smart: inv('smart'), openImage: inv('image:open'), makeImage: inv('image:make'),
  scan: inv('scan'), stop: inv('stop'), query: inv('query'), select: inv('select'), preview: inv('preview'), reset: inv('reset'),
  dest: inv('dest'), pickDest: inv('dest:pick'), openDest: inv('dest:open'), recover: inv('recover'),
  save: inv('session:save'), load: inv('session:load'), site: inv('site'), close: inv('close'),
  onProgress: (cb) => ipcRenderer.on('progress', (_e, p) => cb(p)),
  onState: (cb) => ipcRenderer.on('state', (_e, p) => cb(p)),
  onAskClose: (cb) => ipcRenderer.on('ask-close', (_e, p) => cb(p))
});
contextBridge.exposeInMainWorld('pakerFolder', (a) => ipcRenderer.invoke('paker-folder', a));
