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
  pauseInAppUpdate: () => ipcRenderer.invoke('pause-in-app-update'),
  resumeInAppUpdate: () => ipcRenderer.invoke('resume-in-app-update'),
  onInAppUpdateProgress: (callback) => {
    const listener = (_event, data) => callback(data);
    ipcRenderer.on('in-app-update-progress', listener);
    return () => ipcRenderer.removeListener('in-app-update-progress', listener);
  },
  getRuntimeInfo: () =>
    ipcRenderer.invoke('get-runtime-info'),
  backendRequest: (payload) =>
    ipcRenderer.invoke('backend-request', payload),
  secureStorageGet: (key) =>
    ipcRenderer.invoke('secure-storage-get', key),
  secureStorageSet: (key, value) =>
    ipcRenderer.invoke('secure-storage-set', key, value),
  secureStorageDelete: (key) =>
    ipcRenderer.invoke('secure-storage-delete', key),
  setBackgroundModeSettings: (payload) =>
    ipcRenderer.invoke('set-background-mode-settings', payload),
  getBackgroundModeState: () =>
    ipcRenderer.invoke('get-background-mode-state'),
  showMainWindow: () =>
    ipcRenderer.invoke('show-main-window'),
  quitAppFully: () =>
    ipcRenderer.invoke('quit-app-fully'),
  onBackgroundModeChanged: (callback) => {
    const listener = (_event, data) => callback(data);
    ipcRenderer.on('background-mode-changed', listener);
    return () => ipcRenderer.removeListener('background-mode-changed', listener);
  },
  onTriggerBackgroundSync: (callback) => {
    const listener = () => callback();
    ipcRenderer.on('trigger-background-sync', listener);
    return () => ipcRenderer.removeListener('trigger-background-sync', listener);
  },
  onWindowBackgroundHidden: (callback) => {
    const listener = (_event, data) => callback(data);
    ipcRenderer.on('window-background-hidden', listener);
    return () => ipcRenderer.removeListener('window-background-hidden', listener);
  },
});

