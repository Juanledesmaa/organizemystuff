const { contextBridge, ipcRenderer } = require('electron');

const invoke = (ch) => (...args) => ipcRenderer.invoke(ch, ...args);
const on = (ch) => (cb) => {
  const h = (_e, p) => cb(p);
  ipcRenderer.on(ch, h);
  return () => ipcRenderer.removeListener(ch, h);
};

contextBridge.exposeInMainWorld('api', {
  load: invoke('state:load'),
  saveState: invoke('state:save'),
  listDrives: invoke('drives:list'),
  checklist: invoke('checklist:get'),
  pickFolders: invoke('dialog:pickFolders'),
  pickDest: invoke('dialog:pickDest'),
  exportCsv: (text, name) => ipcRenderer.invoke('export:save', { text, name }),
  startScan: invoke('scan:start'),
  cancelScan: invoke('scan:cancel'),
  onScanProgress: on('scan:progress'),
  verifyDupes: invoke('dup:verify'),
  thumb: invoke('file:thumb'),
  peek: invoke('file:peek'),
  open: invoke('file:open'),
  reveal: invoke('file:reveal'),
  diskFree: invoke('disk:free'),
  backup: (plan, dest) => ipcRenderer.invoke('exec:backup', { plan, dest }),
  queueTrash: (paths, delay) => ipcRenderer.invoke('trash:queue', { paths, delay }),
  cancelTrash: invoke('trash:cancel'),
  openRecycleBin: invoke('recycle:open'),
  onTrashDone: on('trash:done'),
  cancelExec: invoke('exec:cancel'),
  onExecProgress: on('exec:progress'),
});
