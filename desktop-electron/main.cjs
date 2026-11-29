const { app, BrowserWindow, Notification, dialog, ipcMain, shell } = require('electron');
const path = require('path');
const fs = require('fs');

let mainWindowRef = null;

function createMainWindow() {
  const mainWindow = new BrowserWindow({
    width: 1400,
    height: 880,
    minWidth: 1024,
    minHeight: 700,
    title: 'نظام متابعة البلاغات',
    autoHideMenuBar: true,
    webPreferences: {
      preload: path.join(__dirname, 'preload.cjs'),
      contextIsolation: true,
      nodeIntegration: false,
    },
  });
  mainWindowRef = mainWindow;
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

  mainWindow.webContents.setWindowOpenHandler(({ url }) => {
    if (
      url.startsWith('https://') ||
      url.startsWith('http://') ||
      url.startsWith('whatsapp://')
    ) {
      shell.openExternal(url);
    }
    return { action: 'deny' };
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
          if (mainWindowRef.isMinimized()) mainWindowRef.restore();
          mainWindowRef.show();
          mainWindowRef.focus();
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
