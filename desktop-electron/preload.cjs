const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('electronPlatform', {
  isElectron: true,
  platform: process.platform,
  shareExcelToWhatsApp: (payload) =>
    ipcRenderer.invoke('export-and-open-whatsapp', payload),
});
