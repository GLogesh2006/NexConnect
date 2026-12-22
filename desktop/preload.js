const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('nexDesktop', {
  isElectron: true,
  setControlEnabled(enabled) {
    return ipcRenderer.invoke('nex:set-control-enabled', Boolean(enabled));
  },
  sendInput(event) {
    if (!event || typeof event !== 'object') return;
    ipcRenderer.send('nex:remote-input', event);
  },
  releaseAll() {
    return ipcRenderer.invoke('nex:release-all');
  }
});
