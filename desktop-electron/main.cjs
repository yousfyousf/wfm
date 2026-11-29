const { app, BrowserWindow, Notification, dialog, ipcMain, shell } = require('electron');
const path = require('path');
const fs = require('fs');

// Must match "appId" in desktop-electron/package.json: Windows only shows
// notifications for the AppUserModelID registered by the installer shortcut.
const APP_ID = 'com.balaghat.tracker';
const RELEASES_URL = 'https://github.com/yousfyousf/wfm/releases/latest';
const PYTHON_SOURCE_URL = 'https://github.com/yousfyousf/wfm/tree/main/python_app';
const EXTERNAL_PROTOCOLS = new Set(['http:', 'https:', 'mailto:', 'whatsapp:']);

if (process.platform === 'win32') {
  app.setAppUserModelId(APP_ID);
}

let mainWindowRef = null;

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
    },
  });
  mainWindowRef = mainWindow;
  mainWindow.once('ready-to-show', () => mainWindow.show());
  // Safety net: never stay invisible if the first paint is slow or fails.
  setTimeout(() => {
    if (!mainWindow.isDestroyed() && !mainWindow.isVisible()) mainWindow.show();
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
    const defaultPath = path.join(app.getPath('downloads'), item.getFilename());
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
      const targetDir =
        typeof localDir === 'string' && localDir.trim()
          ? path.resolve(localDir.trim())
          : path.join(app.getPath('documents'), 'BalaghatTrackerBackups');
      fs.mkdirSync(targetDir, { recursive: true });

      const safeName = path
        .basename(sqlFilename || `balaghat_sqlite_backup_${backupDate || 'today'}.sql`)
        .replace(/[\\/:*?"<>|]/g, '_');
      const sqlPath = path.join(targetDir, safeName);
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

    app.on('activate', () => {
      if (BrowserWindow.getAllWindows().length === 0) {
        createMainWindow();
      }
    });
  });

  app.on('window-all-closed', () => {
    if (process.platform !== 'darwin') {
      app.quit();
    }
  });
}
