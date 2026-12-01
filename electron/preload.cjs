// Small bridge for things only the desktop app can do. The UI works without it (browser/PWA).
const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('downme', {
  pickFolder: (current) => ipcRenderer.invoke('pick-folder', current),
});
