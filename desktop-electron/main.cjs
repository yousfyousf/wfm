const { app, BrowserWindow, Notification, dialog, ipcMain, shell, Tray, Menu } = require('electron');
const path = require('path');
const fs = require('fs');
const http = require('http');
const https = require('https');
const { spawn } = require('child_process');

// Must match "appId" in desktop-electron/package.json: Windows only shows
// notifications for the AppUserModelID registered by the installer shortcut.
const APP_ID = 'com.balaghat.tracker';
const RELEASES_URL = 'https://github.com/yousfyousf/wfm/releases/latest';
const PYTHON_SOURCE_URL = 'https://github.com/yousfyousf/wfm/tree/main/python_app';
const EXTERNAL_PROTOCOLS = new Set(['http:', 'https:', 'mailto:', 'whatsapp:']);

if (process.platform === 'win32') {
  app.setAppUserModelId(APP_ID);
}

// Portable EXE support check for USER data directory
function isPortableRuntime() {
  return Boolean(process.env.PORTABLE_EXECUTABLE_DIR);
}

function resolvePortableDataDir() {
  const portableDir = process.env.PORTABLE_EXECUTABLE_DIR;
  if (portableDir) {
    return path.join(portableDir, 'BalaghatTrackerData');
  }
  return path.join(app.getPath('userData'), 'BalaghatTrackerData');
}

function resolveDefaultBackupDir() {
  const portableDir = process.env.PORTABLE_EXECUTABLE_DIR;
  if (portableDir) {
    return path.join(portableDir, 'BalaghatTrackerData', 'Backups');
  }
  return path.join(app.getPath('documents'), 'BalaghatTrackerBackups');
}

const customDataPath = resolvePortableDataDir();
try {
  fs.mkdirSync(customDataPath, { recursive: true });
  app.setPath('userData', customDataPath);
} catch {
  // ignore
}

const BG_SETTINGS_FILE = path.join(customDataPath, 'desktop-background.json');

function loadDesktopBgSettings() {
  try {
    if (fs.existsSync(BG_SETTINGS_FILE)) {
      const data = JSON.parse(fs.readFileSync(BG_SETTINGS_FILE, 'utf8'));
      return {
        closeBehavior: data.closeBehavior === 'full_quit' ? 'full_quit' : 'background_tray',
        minimizeToTray: Boolean(data.minimizeToTray),
        lowSpecMode: Boolean(data.lowSpecMode),
      };
    }
  } catch {
    // ignore
  }
  return {
    closeBehavior: 'background_tray',
    minimizeToTray: false,
    lowSpecMode: false,
  };
}

function saveDesktopBgSettings(settings) {
  try {
    const clean = {
      closeBehavior: settings.closeBehavior === 'full_quit' ? 'full_quit' : 'background_tray',
      minimizeToTray: Boolean(settings.minimizeToTray),
      lowSpecMode: Boolean(settings.lowSpecMode),
    };
    fs.writeFileSync(BG_SETTINGS_FILE, JSON.stringify(clean, null, 2), 'utf8');
    return clean;
  } catch {
    return settings;
  }
}

let desktopBgSettings = loadDesktopBgSettings();
let mainWindowRef = null;
let trayInstance = null;
let isExplicitQuitting = false;

function performFinalQuit() {
  isExplicitQuitting = true;
  if (trayInstance) {
    try {
      trayInstance.destroy();
    } catch {
      // ignore
    }
    trayInstance = null;
  }
  app.quit();
}

function updateTrayContextMenu() {
  if (!trayInstance) return;
  const isBgEnabled = desktopBgSettings.closeBehavior === 'background_tray';
  const contextMenu = Menu.buildFromTemplate([
    {
      label: 'فتح نظام المتابعة',
      click: () => {
        focusMainWindow();
      },
    },
    {
      label: 'مزامنة البيانات الآن',
      click: () => {
        if (mainWindowRef && !mainWindowRef.isDestroyed()) {
          mainWindowRef.webContents.send('trigger-background-sync');
        }
      },
    },
    { type: 'separator' },
    {
      label: 'الاستمرار في الخلفية عند الإغلاق',
      type: 'checkbox',
      checked: isBgEnabled,
      click: (item) => {
        desktopBgSettings.closeBehavior = item.checked ? 'background_tray' : 'full_quit';
        saveDesktopBgSettings(desktopBgSettings);
        if (mainWindowRef && !mainWindowRef.isDestroyed()) {
          mainWindowRef.webContents.send('background-mode-changed', desktopBgSettings);
        }
      },
    },
    { type: 'separator' },
    {
      label: 'خروج نهائي من البرنامج',
      click: () => {
        performFinalQuit();
      },
    },
  ]);
  trayInstance.setContextMenu(contextMenu);
}

function createSystemTray(mainWindow) {
  if (trayInstance) return trayInstance;
  try {
    const iconPath = resolveWindowIcon() || path.join(__dirname, 'assets', 'icon.png');
    if (!fs.existsSync(iconPath)) return null;

    const tray = new Tray(iconPath);
    tray.setToolTip('نظام متابعة البلاغات');
    trayInstance = tray;
    updateTrayContextMenu();

    tray.on('click', () => {
      focusMainWindow();
    });
    tray.on('double-click', () => {
      focusMainWindow();
    });

    return tray;
  } catch {
    return null;
  }
}

ipcMain.handle('quit-app-fully', async () => {
  performFinalQuit();
  return { ok: true };
});

ipcMain.handle('show-main-window', async () => {
  focusMainWindow();
  return { ok: true };
});

ipcMain.handle('get-background-mode-state', async () => {
  return {
    settings: desktopBgSettings,
    isTrayActive: Boolean(trayInstance),
    isWindowVisible: Boolean(mainWindowRef && mainWindowRef.isVisible()),
  };
});

ipcMain.handle('set-background-mode-settings', async (_event, payload) => {
  if (payload && typeof payload === 'object') {
    desktopBgSettings = saveDesktopBgSettings({
      ...desktopBgSettings,
      ...payload,
    });
    updateTrayContextMenu();
    if (payload.lowSpecMode !== undefined && mainWindowRef && !mainWindowRef.isDestroyed()) {
      mainWindowRef.webContents.setBackgroundThrottling(!payload.lowSpecMode);
    }
  }
  return { ok: true, settings: desktopBgSettings };
});

ipcMain.handle('get-runtime-info', async () => {
  return {
    isElectron: true,
    isPortable: isPortableRuntime(),
    portableDir: process.env.PORTABLE_EXECUTABLE_DIR || '',
    dataDir: customDataPath,
    backupDir: resolveDefaultBackupDir(),
    version: app.getVersion(),
  };
});

function focusMainWindow() {
  if (!mainWindowRef) return;
  if (mainWindowRef.isMinimized()) mainWindowRef.restore();
  mainWindowRef.show();
  mainWindowRef.focus();
}

/**
 * Links such as "/api/download-exe" only exist on the web server version.
 * Inside the installed app they would resolve to file:///api/... and leave a
 * blank window, so map them to the matching GitHub page instead.
 * Returns the URL to open in the system browser, or null to ignore the link.
 */
function resolveExternalUrl(rawUrl) {
  let parsed;
  try {
    parsed = new URL(rawUrl);
  } catch {
    return null;
  }

  if (EXTERNAL_PROTOCOLS.has(parsed.protocol)) {
    return rawUrl;
  }

  if (parsed.protocol === 'file:') {
    if (/\/api\/(download-exe|download-apk)$/i.test(parsed.pathname)) {
      return RELEASES_URL;
    }
    if (/\/api\/python-(zip|files)$/i.test(parsed.pathname)) {
      return PYTHON_SOURCE_URL;
    }
  }

  return null;
}

function isSameAppPage(currentUrl, targetUrl) {
  try {
    const current = new URL(currentUrl);
    const target = new URL(targetUrl);
    return (
      current.protocol === target.protocol &&
      current.host === target.host &&
      current.pathname === target.pathname
    );
  } catch {
    return false;
  }
}

function resolveWindowIcon() {
  const iconPath = path.join(__dirname, 'assets', 'icon.png');
  return fs.existsSync(iconPath) ? iconPath : undefined;
}

function createMainWindow() {
  const mainWindow = new BrowserWindow({
    width: 1400,
    height: 880,
    minWidth: 1024,
    minHeight: 700,
    title: 'نظام متابعة البلاغات',
    icon: resolveWindowIcon(),
    backgroundColor: '#f8fafc',
    show: false,
    autoHideMenuBar: true,
    webPreferences: {
      preload: path.join(__dirname, 'preload.cjs'),
      contextIsolation: true,
      nodeIntegration: false,
      backgroundThrottling: false,
    },
  });
  mainWindowRef = mainWindow;
  try {
    mainWindow.webContents.setBackgroundThrottling(false);
  } catch {
    // ignore
  }

  mainWindow.on('close', (event) => {
    if (isExplicitQuitting) {
      return;
    }
    if (desktopBgSettings.closeBehavior === 'background_tray') {
      event.preventDefault();
      mainWindow.hide();
      if (!trayInstance) {
        createSystemTray(mainWindow);
      }
      try {
        mainWindow.webContents.send('window-background-hidden', {
          pendingSyncCount: 0,
        });
      } catch {
        // ignore
      }
      if (!desktopBgSettings.lowSpecMode && Notification.isSupported()) {
        try {
          const trayNotif = new Notification({
            title: 'نظام المتابعة يعمل في الخلفية',
            body: 'يواصل النظام مزامنة البلاغات واستقبال التنبيهات من شريط المهام.',
            silent: true,
          });
          trayNotif.on('click', () => focusMainWindow());
          trayNotif.show();
        } catch {
          // ignore
        }
      }
    } else {
      performFinalQuit();
    }
  });

  mainWindow.on('minimize', (event) => {
    if (desktopBgSettings.minimizeToTray) {
      event.preventDefault();
      mainWindow.hide();
      if (!trayInstance) {
        createSystemTray(mainWindow);
      }
    }
  });

  mainWindow.once('ready-to-show', () => {
    try {
      mainWindow.setOpacity(1);
    } catch {
      // ignore
    }
    mainWindow.show();
  });
  // Safety net: never stay invisible if the first paint is slow or fails.
  setTimeout(() => {
    if (!mainWindow.isDestroyed() && !mainWindow.isVisible()) {
      try {
        mainWindow.setOpacity(1);
      } catch {
        // ignore
      }
      mainWindow.show();
    }
  }, 4000);
  mainWindow.on('closed', () => {
    if (mainWindowRef === mainWindow) mainWindowRef = null;
  });

  // Load built dist/index.html (either inside desktop-electron/dist or ../dist)
  const localDist = path.join(__dirname, 'dist', 'index.html');
  const rootDist = path.join(__dirname, '..', 'dist', 'index.html');
  const targetHtml = fs.existsSync(localDist) ? localDist : rootDist;

  if (fs.existsSync(targetHtml)) {
    mainWindow.loadFile(targetHtml);
  } else {
    mainWindow.loadURL('http://localhost:3000');
  }

  // Handle Excel / PDF / ZIP file downloads cleanly via native Windows Save dialog
  mainWindow.webContents.session.on('will-download', (_event, item) => {
    const safeDownloadName =
      path.basename(item.getFilename() || 'download').replace(/[\\/:*?"<>|]/g, '_') ||
      'download';
    const defaultPath = path.join(app.getPath('downloads'), safeDownloadName);
    const chosen = dialog.showSaveDialogSync(mainWindow, {
      title: 'حفظ الملف',
      defaultPath,
    });
    if (chosen) {
      item.setSavePath(chosen);
    } else {
      item.cancel();
    }
  });

  // Keep the app window on the app itself: plain <a href> clicks to web pages
  // or server-only routes open in the system browser instead of replacing the UI.
  mainWindow.webContents.on('will-navigate', (event, url) => {
    if (isSameAppPage(mainWindow.webContents.getURL(), url)) {
      return;
    }
    event.preventDefault();
    const externalUrl = resolveExternalUrl(url);
    if (externalUrl) {
      shell.openExternal(externalUrl);
    }
  });

  mainWindow.webContents.setWindowOpenHandler(({ url }) => {
    const externalUrl = resolveExternalUrl(url);
    if (externalUrl) {
      shell.openExternal(externalUrl);
    }
    return { action: 'deny' };
  });

  // If the page process crashes, reload (a few times at most) instead of
  // leaving a blank window.
  let crashReloads = 0;
  mainWindow.webContents.on('render-process-gone', (_event, details) => {
    if (details.reason === 'clean-exit' || mainWindow.isDestroyed()) return;
    if (crashReloads < 3) {
      crashReloads += 1;
      mainWindow.reload();
    }
  });
}

ipcMain.handle(
  'export-and-open-whatsapp',
  async (_event, { filename, base64Data, whatsappUrl }) => {
    try {
      const safeName = path.basename(filename || 'reports.xlsx').replace(
        /[\\/:*?"<>|]/g,
        '_'
      );
      const downloadsDir = app.getPath('downloads');
      const targetPath = path.join(downloadsDir, safeName);
      const buffer = Buffer.from(base64Data || '', 'base64');
      fs.writeFileSync(targetPath, buffer);
      shell.showItemInFolder(targetPath);

      if (
        typeof whatsappUrl === 'string' &&
        (whatsappUrl.startsWith('whatsapp://') ||
          whatsappUrl.startsWith('https://wa.me/'))
      ) {
        await shell.openExternal(whatsappUrl);
      }

      return { ok: true, savedPath: targetPath };
    } catch (err) {
      return {
        ok: false,
        error: err instanceof Error ? err.message : String(err),
      };
    }
  }
);

ipcMain.handle(
  'save-auto-backup',
  async (_event, { backupDate, localDir, sqlFilename, sqlDump, jsonPayload }) => {
    try {
      const defaultDir = path.resolve(resolveDefaultBackupDir());
      let targetDir = defaultDir;
      if (typeof localDir === 'string' && localDir.trim()) {
        const cleaned = localDir.trim();
        if (
          cleaned !== 'backups/' &&
          cleaned !== 'backups' &&
          !path.isAbsolute(cleaned) &&
          !/^[A-Za-z]:/.test(cleaned)
        ) {
          const candidateDir = path.resolve(defaultDir, cleaned);
          if (
            candidateDir === defaultDir ||
            candidateDir.startsWith(defaultDir + path.sep)
          ) {
            targetDir = candidateDir;
          }
        }
      }
      fs.mkdirSync(targetDir, { recursive: true });

      const rawName = path
        .basename(sqlFilename || `balaghat_sqlite_backup_${backupDate || 'today'}.sql`)
        .replace(/[^a-zA-Z0-9._-]/g, '_')
        .replace(/^\.+/, '');
      const safeName = rawName.toLowerCase().endsWith('.sql')
        ? rawName
        : `${rawName || 'balaghat_sqlite_backup'}.sql`;
      const sqlPath = path.resolve(targetDir, safeName);
      if (!sqlPath.startsWith(targetDir + path.sep)) {
        return { ok: false, error: 'مسار النسخ الاحتياطي غير صالح.' };
      }
      fs.writeFileSync(sqlPath, String(sqlDump || ''), 'utf-8');

      if (typeof jsonPayload === 'string' && jsonPayload.trim()) {
        const jsonPath = sqlPath.replace(/\.sql$/i, '.json');
        fs.writeFileSync(jsonPath, jsonPayload, 'utf-8');
      }

      const files = fs
        .readdirSync(targetDir)
        .filter((f) => f.startsWith('balaghat_sqlite_backup_') && f.endsWith('.sql'))
        .sort();
      while (files.length > 14) {
        const oldest = files.shift();
        if (oldest) {
          try {
            fs.unlinkSync(path.join(targetDir, oldest));
            const oldJson = path.join(targetDir, oldest.replace(/\.sql$/i, '.json'));
            if (fs.existsSync(oldJson)) fs.unlinkSync(oldJson);
          } catch {
            // ignore
          }
        }
      }

      return { ok: true, savedPath: sqlPath };
    } catch (err) {
      return {
        ok: false,
        error: err instanceof Error ? err.message : String(err),
      };
    }
  }
);

ipcMain.handle(
  'show-native-notification',
  async (_event, { title, body, reportId, workOrder, monthYear }) => {
    try {
      if (!Notification.isSupported()) {
        return { ok: false, error: 'Notifications not supported' };
      }
      const notif = new Notification({
        title: String(title || 'تنبيه البلاغات'),
        body: String(body || ''),
        urgency: 'critical',
      });
      notif.on('click', () => {
        if (mainWindowRef) {
          focusMainWindow();
          mainWindowRef.webContents.send('open-report-from-notification', {
            reportId: String(reportId || ''),
            workOrder: String(workOrder || ''),
            monthYear: String(monthYear || ''),
          });
        }
      });
      notif.show();
      return { ok: true };
    } catch (err) {
      return {
        ok: false,
        error: err instanceof Error ? err.message : String(err),
      };
    }
  }
);

function isPinnedGitHubReleaseUrl(rawUrl) {
  if (typeof rawUrl !== 'string' || !rawUrl.trim()) return false;
  try {
    const parsed = new URL(rawUrl.trim());
    if (parsed.protocol !== 'https:') return false;
    const host = parsed.hostname.toLowerCase();
    if (host === 'github.com') {
      return parsed.pathname.toLowerCase().startsWith('/yousfyousf/wfm/');
    }
    return host === 'objects.githubusercontent.com' || host === 'release-assets.githubusercontent.com';
  } catch {
    return false;
  }
}

function downloadFileWithProgress(url, destPath, onProgress, redirectsLeft = 6) {
  return new Promise((resolve, reject) => {
    if (!isPinnedGitHubReleaseUrl(url)) {
      reject(new Error('رابط التحديث غير مصرح به — المستودع المثبت هو yousfyousf/wfm فقط.'));
      return;
    }
    const req = https.get(
      url,
      { headers: { 'User-Agent': 'BalaghatTracker-Updater' } },
      (res) => {
        if (
          res.statusCode &&
          res.statusCode >= 300 &&
          res.statusCode < 400 &&
          res.headers.location &&
          redirectsLeft > 0
        ) {
          res.resume();
          const nextUrl = new URL(res.headers.location, url).toString();
          downloadFileWithProgress(nextUrl, destPath, onProgress, redirectsLeft - 1)
            .then(resolve)
            .catch(reject);
          return;
        }
        if (!res.statusCode || res.statusCode < 200 || res.statusCode >= 300) {
          res.resume();
          reject(new Error(`HTTP ${res.statusCode || 'ERR'}`));
          return;
        }

        const totalBytes = parseInt(res.headers['content-length'] || '0', 10) || 0;
        let receivedBytes = 0;
        const fileStream = fs.createWriteStream(destPath);

        res.on('data', (chunk) => {
          receivedBytes += chunk.length;
          if (onProgress) {
            const percent =
              totalBytes > 0 ? Math.min(99, Math.round((receivedBytes / totalBytes) * 100)) : 50;
            onProgress(percent, receivedBytes, totalBytes);
          }
        });

        res.pipe(fileStream);
        fileStream.on('finish', () => {
          fileStream.close(() => {
            if (onProgress) onProgress(100, receivedBytes, totalBytes || receivedBytes);
            resolve({ destPath, size: receivedBytes });
          });
        });
        fileStream.on('error', (err) => {
          try {
            fs.unlinkSync(destPath);
          } catch {
            // ignore
          }
          reject(err);
        });
      }
    );
    req.on('error', reject);
  });
}

function fetchGitHubReleaseJson(apiUrl) {
  return new Promise((resolve, reject) => {
    const req = https.get(
      apiUrl,
      {
        headers: {
          Accept: 'application/vnd.github.v3+json',
          'User-Agent': 'BalaghatTracker-Updater',
        },
      },
      (res) => {
        let raw = '';
        res.on('data', (chunk) => {
          raw += chunk;
        });
        res.on('end', () => {
          try {
            const parsed = JSON.parse(raw || '{}');
            resolve({ ok: Boolean(res.statusCode && res.statusCode >= 200 && res.statusCode < 300), status: res.statusCode || 500, data: parsed });
          } catch (err) {
            reject(err);
          }
        });
      }
    );
    req.on('error', reject);
  });
}

async function fetchGitHubLatestExeAsset() {
  let releaseData = null;
  const latestRes = await fetchGitHubReleaseJson(
    'https://api.github.com/repos/yousfyousf/wfm/releases/latest'
  );
  if (latestRes.ok && latestRes.data && typeof latestRes.data === 'object') {
    releaseData = latestRes.data;
  } else {
    const listRes = await fetchGitHubReleaseJson(
      'https://api.github.com/repos/yousfyousf/wfm/releases?per_page=5'
    );
    if (listRes.ok && Array.isArray(listRes.data) && listRes.data.length > 0) {
      releaseData = listRes.data[0];
    }
  }

  const assets = Array.isArray(releaseData?.assets) ? releaseData.assets : [];
  const exeAsset =
    assets.find(
      (a) =>
        typeof a?.name === 'string' &&
        a.name.toLowerCase().includes('setup') &&
        a.name.toLowerCase().endsWith('.exe')
    ) ||
    assets.find(
      (a) => typeof a?.name === 'string' && a.name.toLowerCase().endsWith('.exe')
    );

  if (exeAsset && exeAsset.browser_download_url) {
    return exeAsset.browser_download_url;
  }
  throw new Error('لم يتم العثور على ملف تثبيت EXE في الإصدار الأحدث.');
}

ipcMain.handle('install-in-app-update', async (event, { downloadUrl } = {}) => {
  const sendProgress = (percent, message) => {
    try {
      event.sender.send('in-app-update-progress', { percent, message });
    } catch {
      // ignore if window closed
    }
  };

  try {
    sendProgress(5, 'جاري تجهيز حزمة التحديث داخل البرنامج...');
    let resolvedUrl =
      typeof downloadUrl === 'string' &&
      isPinnedGitHubReleaseUrl(downloadUrl) &&
      /\.exe(\?.*)?$/i.test(downloadUrl)
        ? downloadUrl
        : '';

    if (!resolvedUrl) {
      try {
        resolvedUrl = await fetchGitHubLatestExeAsset();
      } catch {
        // fallback: clear HTTP cache and reload the app window in-place
        if (mainWindowRef && !mainWindowRef.isDestroyed()) {
          await mainWindowRef.webContents.session.clearCache();
          mainWindowRef.webContents.reloadIgnoringCache();
        }
        return { ok: true, mode: 'reloaded' };
      }
    }

    const safeBaseName =
      path
        .basename(new URL(resolvedUrl).pathname || 'BalaghatTracker-Setup.exe')
        .replace(/[^a-zA-Z0-9._-]/g, '_')
        .replace(/^\.+/, '') || 'BalaghatTracker-Setup.exe';
    const safeFileName = safeBaseName.toLowerCase().endsWith('.exe')
      ? safeBaseName
      : `${safeBaseName}.exe`;
    const tempRoot = path.resolve(app.getPath('temp'));
    const tempInstallerPath = path.resolve(tempRoot, safeFileName);
    if (!tempInstallerPath.startsWith(tempRoot + path.sep)) {
      return { ok: false, error: 'مسار ملف التحديث غير آمن.' };
    }

    sendProgress(10, 'جاري تحميل التحديث داخل البرنامج...');
    await downloadFileWithProgress(resolvedUrl, tempInstallerPath, (percent) => {
      sendProgress(percent, `جاري تنزيل التحديث (${percent}%)...`);
    });

    sendProgress(100, 'جاري تثبيت التحديث وإعادة تشغيل البرنامج...');
    const isSetupInstaller = /setup/i.test(safeFileName);
    const child = isSetupInstaller
      ? spawn(tempInstallerPath, ['/S'], {
          detached: true,
          stdio: 'ignore',
        })
      : spawn(tempInstallerPath, [], {
          detached: true,
          stdio: 'ignore',
        });
    child.unref();

    setTimeout(() => {
      app.quit();
    }, 600);

    return { ok: true, mode: 'installer', path: tempInstallerPath };
  } catch (err) {
    return {
      ok: false,
      error: err instanceof Error ? err.message : String(err),
    };
  }
});

// Allow only one running copy: opening the shortcut again focuses the
// existing window instead of starting a second app writing the same data.
if (!app.requestSingleInstanceLock()) {
  app.quit();
} else {
  app.on('second-instance', () => {
    focusMainWindow();
  });

  app.whenReady().then(() => {
    createMainWindow();
    createSystemTray(mainWindowRef);

    app.on('activate', () => {
      if (BrowserWindow.getAllWindows().length === 0) {
        createMainWindow();
      } else {
        focusMainWindow();
      }
    });
  });

  app.on('window-all-closed', () => {
    if (desktopBgSettings.closeBehavior === 'background_tray') {
      return;
    }
    if (process.platform !== 'darwin') {
      performFinalQuit();
    }
  });

  app.on('before-quit', () => {
    isExplicitQuitting = true;
  });
}
