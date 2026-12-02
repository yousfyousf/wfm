const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('electronPlatform', {
  isElectron: true,
  platform: process.platform,
  shareExcelToWhatsApp: (payload) =>
    ipcRenderer.invoke('export-and-open-whatsapp', payload),
  saveAutoBackup: (payload) =>
    ipcRenderer.invoke('save-auto-backup', payload),
  showNativeNotification: (payload) =>
    ipcRenderer.invoke('show-native-notification', payload),
  onNotificationOpenReport: (callback) => {
    const listener = (_event, data) => callback(data);
    ipcRenderer.on('open-report-from-notification', listener);
    return () => ipcRenderer.removeListener('open-report-from-notification', listener);
  },
  installInAppUpdate: (payload) =>
    ipcRenderer.invoke('install-in-app-update', payload),
  onInAppUpdateProgress: (callback) => {
    const listener = (_event, data) => callback(data);
    ipcRenderer.on('in-app-update-progress', listener);
    return () => ipcRenderer.removeListener('in-app-update-progress', listener);
  },
});
