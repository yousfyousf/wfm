const { app, BrowserWindow, Notification, dialog, ipcMain, shell, Tray, Menu, safeStorage } = require('electron');
const path = require('path');
const fs = require('fs');
const crypto = require('crypto');
const http = require('http');
const https = require('https');
const net = require('net');
const { spawn } = require('child_process');
const { createResumableDownload } = require('./resumableDownload.cjs');
const { resolveDataDir } = require('./dataDir.cjs');

// Must match "appId" in desktop-electron/package.json: Windows only shows
// notifications for the AppUserModelID registered by the installer shortcut.
const APP_ID = 'com.balaghat.tracker';
const RELEASES_URL = 'https://github.com/yousfyousf/wfm/releases/latest';
const PYTHON_SOURCE_URL = 'https://github.com/yousfyousf/wfm/tree/main/python_app';
const EXTERNAL_PROTOCOLS = new Set(['http:', 'https:', 'mailto:', 'whatsapp:']);

// User-facing program name everywhere; APP_ID/productName stay unchanged so
// updates, shortcuts and notification registration keep working.
app.setName('نظام المتابعة');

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

// Adopt whichever known location already holds the user's storage
// (portable beside-EXE or setup %APPDATA%), else one stable location —
// launching a downloaded EXE from a new folder must not start empty.
const customDataPath =
  resolveDataDir({
    appDataDir: (() => { try { return app.getPath('appData'); } catch { return ''; } })(),
    portableDir: process.env.PORTABLE_EXECUTABLE_DIR || '',
  }) || resolvePortableDataDir();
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
    tray.setToolTip('نظام المتابعة');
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

const SECURE_VAULT_FILE = path.join(customDataPath, 'secure-vault.json');

function getVaultFallbackKey() {
  const seed = `${app.getPath('userData')}|${process.platform}|${APP_ID}`;
  return crypto.createHash('sha256').update(seed, 'utf8').digest();
}

function readSecureVaultMap() {
  try {
    if (!fs.existsSync(SECURE_VAULT_FILE)) return {};
    const raw = fs.readFileSync(SECURE_VAULT_FILE, 'utf8');
    if (!raw || !raw.trim()) return {};
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? parsed : {};
  } catch {
    return {};
  }
}

function writeSecureVaultMap(map) {
  fs.mkdirSync(path.dirname(SECURE_VAULT_FILE), { recursive: true });
  const tmpPath = `${SECURE_VAULT_FILE}.tmp-${process.pid}-${crypto.randomBytes(4).toString('hex')}`;
  fs.writeFileSync(tmpPath, JSON.stringify(map, null, 2), { encoding: 'utf8', mode: 0o600 });
  fs.renameSync(tmpPath, SECURE_VAULT_FILE);
}

function encryptVaultValue(plainText) {
  const text = String(plainText || '');
  if (safeStorage && typeof safeStorage.isEncryptionAvailable === 'function' && safeStorage.isEncryptionAvailable()) {
    const buf = safeStorage.encryptString(text);
    return `dpapi:${buf.toString('base64')}`;
  }
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', getVaultFallbackKey(), iv);
  const encrypted = Buffer.concat([cipher.update(text, 'utf8'), cipher.final()]);
  const tag = cipher.getAuthTag();
  return `aes:${iv.toString('base64')}:${tag.toString('base64')}:${encrypted.toString('base64')}`;
}

function decryptVaultValue(stored) {
  if (typeof stored !== 'string' || !stored) return null;
  if (stored.startsWith('dpapi:')) {
    if (!safeStorage || typeof safeStorage.decryptString !== 'function') return null;
    try {
      const buf = Buffer.from(stored.slice(6), 'base64');
      return safeStorage.decryptString(buf);
    } catch {
      return null;
    }
  }
  if (stored.startsWith('aes:')) {
    try {
      const parts = stored.slice(4).split(':');
      if (parts.length !== 3) return null;
      const iv = Buffer.from(parts[0], 'base64');
      const tag = Buffer.from(parts[1], 'base64');
      const data = Buffer.from(parts[2], 'base64');
      const decipher = crypto.createDecipheriv('aes-256-gcm', getVaultFallbackKey(), iv);
      decipher.setAuthTag(tag);
      const decrypted = Buffer.concat([decipher.update(data), decipher.final()]);
      return decrypted.toString('utf8');
    } catch {
      return null;
    }
  }
  return null;
}

ipcMain.handle('secure-storage-get', async (_event, key) => {
  try {
    const cleanKey = typeof key === 'string' ? key.trim().slice(0, 120) : '';
    if (!cleanKey) return null;
    const map = readSecureVaultMap();
    if (!Object.prototype.hasOwnProperty.call(map, cleanKey)) return null;
    return decryptVaultValue(map[cleanKey]);
  } catch {
    return null;
  }
});

ipcMain.handle('secure-storage-set', async (_event, key, value) => {
  try {
    const cleanKey = typeof key === 'string' ? key.trim().slice(0, 120) : '';
    if (!cleanKey || typeof value !== 'string') return false;
    const map = readSecureVaultMap();
    map[cleanKey] = encryptVaultValue(value);
    writeSecureVaultMap(map);
    return true;
  } catch {
    return false;
  }
});

ipcMain.handle('secure-storage-delete', async (_event, key) => {
  try {
    const cleanKey = typeof key === 'string' ? key.trim().slice(0, 120) : '';
    if (!cleanKey) return false;
    const map = readSecureVaultMap();
    if (Object.prototype.hasOwnProperty.call(map, cleanKey)) {
      delete map[cleanKey];
      writeSecureVaultMap(map);
    }
    return true;
  } catch {
    return false;
  }
});

const ALLOWED_BACKEND_METHODS = new Set(['GET', 'POST', 'PUT', 'PATCH', 'DELETE']);
const ALLOWED_FORWARDED_HEADER_KEYS = new Set([
  'content-type',
  'authorization',
  'x-requested-with',
  'x-device-id',
  // Required by the server to verify the approved device (sync-session
  // renewal, approval status, linked-device entry, password set/change).
  // Dropping it made every such Windows request fail device_secret_invalid.
  'x-device-secret',
  'x-operator-phone',
  'x-operator-token',
  'accept',
  'cache-control',
]);
const MAX_BACKEND_RESPONSE_BYTES = 15 * 1024 * 1024;

function isPrivateOrBlockedHostname(hostname) {
  const lower = String(hostname || '').trim().toLowerCase().replace(/^\[|\]$/g, '');
  if (!lower) return true;
  if (
    lower === 'localhost' ||
    lower === 'metadata.google.internal' ||
    lower.endsWith('.local') ||
    lower.endsWith('.internal')
  ) {
    return true;
  }
  const ipVer = net.isIP(lower);
  if (ipVer === 4) {
    const octets = lower.split('.').map((n) => Number(n));
    if (octets.length !== 4 || octets.some((n) => !Number.isInteger(n) || n < 0 || n > 255)) {
      return true;
    }
    const [a, b] = octets;
    if (a === 0 || a === 10 || a === 127) return true;
    if (a === 169 && b === 254) return true;
    if (a === 172 && b >= 16 && b <= 31) return true;
    if (a === 192 && b === 168) return true;
    if (a === 100 && b >= 64 && b <= 127) return true;
    if (a >= 224) return true;
    return false;
  }
  if (ipVer === 6) {
    if (
      lower === '::' ||
      lower === '::1' ||
      lower.startsWith('fc') ||
      lower.startsWith('fd') ||
      lower.startsWith('fe80') ||
      lower.startsWith('::ffff:')
    ) {
      return true;
    }
    return false;
  }
  return false;
}

function isAllowedBackendRequestUrl(rawUrl) {
  if (typeof rawUrl !== 'string' || !rawUrl.trim()) return false;
  let parsed;
  try {
    parsed = new URL(rawUrl.trim());
  } catch {
    return false;
  }
  const hostname = parsed.hostname.toLowerCase();
  if (parsed.protocol === 'http:') {
    const isLocalDevHost = hostname === 'localhost' || hostname === '127.0.0.1';
    const isLocalDevPort = parsed.port === '3000' || parsed.port === '5173';
    return isLocalDevHost && isLocalDevPort;
  }
  if (parsed.protocol !== 'https:') {
    return false;
  }
  return !isPrivateOrBlockedHostname(hostname);
}

function sanitizeBackendHeaders(rawHeaders) {
  const clean = {
    'User-Agent': `BalaghatTracker-Electron/${app.getVersion() || '2.0'}`,
    Accept: 'application/json, text/plain, */*',
  };
  if (!rawHeaders || typeof rawHeaders !== 'object' || Array.isArray(rawHeaders)) {
    return clean;
  }
  for (const [k, v] of Object.entries(rawHeaders)) {
    const keyLower = String(k || '').trim().toLowerCase();
    if (!ALLOWED_FORWARDED_HEADER_KEYS.has(keyLower)) continue;
    if (typeof v !== 'string') continue;
    const safeVal = v.replace(/[\r\n\0]/g, '').trim();
    if (!safeVal) continue;
    clean[keyLower] = safeVal;
  }
  return clean;
}

function executeMainBackendRequest(options, redirectsLeft = 2) {
  const { url: rawUrl, method, headers, body, timeoutMs } = options;
  return new Promise((resolve) => {
    if (!isAllowedBackendRequestUrl(rawUrl)) {
      resolve({
        ok: false,
        status: 403,
        text: '',
        contentType: '',
        error: 'Blocked disallowed backend URL',
      });
      return;
    }

    let parsed;
    try {
      parsed = new URL(rawUrl);
    } catch {
      resolve({
        ok: false,
        status: 400,
        text: '',
        contentType: '',
        error: 'Invalid backend URL',
      });
      return;
    }

    const transport = parsed.protocol === 'http:' ? http : https;
    const clampedTimeout = Math.max(1500, Math.min(45_000, Number(timeoutMs) || 15_000));
    const reqHeaders = sanitizeBackendHeaders(headers);
    const hasBody = typeof body === 'string' && method !== 'GET' && method !== 'DELETE';
    if (hasBody) {
      reqHeaders['content-length'] = String(Buffer.byteLength(body, 'utf8'));
    }

    let settled = false;
    const finish = (result) => {
      if (settled) return;
      settled = true;
      resolve(result);
    };

    const req = transport.request(
      parsed,
      {
        method,
        headers: reqHeaders,
        timeout: clampedTimeout,
      },
      (res) => {
        const status = Number(res.statusCode || 500);
        const contentType = String(res.headers['content-type'] || '');

        if (status >= 300 && status < 400 && res.headers.location) {
          res.resume();
          let nextUrl = '';
          try {
            nextUrl = new URL(res.headers.location, parsed).toString();
          } catch {
            nextUrl = '';
          }
          const lowerNext = nextUrl.toLowerCase();
          if (
            !nextUrl ||
            lowerNext.includes('accounts.google.com') ||
            lowerNext.includes('__cookie_check.html') ||
            !isAllowedBackendRequestUrl(nextUrl)
          ) {
            finish({
              ok: false,
              status: 401,
              text: '',
              redirectedToAuth: true,
              contentType,
            });
            return;
          }
          const nextOrigin = new URL(nextUrl).origin;
          if (nextOrigin === parsed.origin && redirectsLeft > 0) {
            const nextMethod = status === 307 || status === 308 ? method : 'GET';
            const nextBody = nextMethod === 'GET' ? undefined : body;
            executeMainBackendRequest(
              { url: nextUrl, method: nextMethod, headers, body: nextBody, timeoutMs: clampedTimeout },
              redirectsLeft - 1
            ).then(finish);
            return;
          }
          finish({
            ok: false,
            status: 401,
            text: '',
            redirectedToAuth: true,
            contentType,
          });
          return;
        }

        const chunks = [];
        let totalBytes = 0;
        let overflowed = false;
        res.on('data', (chunk) => {
          totalBytes += chunk.length;
          if (totalBytes > MAX_BACKEND_RESPONSE_BYTES) {
            overflowed = true;
            res.destroy();
            return;
          }
          chunks.push(chunk);
        });
        res.on('end', () => {
          if (overflowed) {
            finish({
              ok: false,
              status: 413,
              text: '',
              contentType,
              error: 'Backend response exceeded size limit',
            });
            return;
          }
          const text = Buffer.concat(chunks).toString('utf8');
          const lowerCt = contentType.toLowerCase();
          const trimmed = text.trimStart().slice(0, 128).toLowerCase();
          const looksLikeHtmlAuth =
            lowerCt.includes('text/html') ||
            trimmed.startsWith('<!doctype html') ||
            trimmed.startsWith('<html');
          finish({
            ok: status >= 200 && status < 300 && !looksLikeHtmlAuth,
            status: looksLikeHtmlAuth && status < 400 ? 401 : status,
            text,
            redirectedToAuth: looksLikeHtmlAuth,
            contentType,
          });
        });
      }
    );

    req.on('timeout', () => {
      req.destroy(new Error('timeout'));
      finish({
        ok: false,
        status: 504,
        text: '',
        contentType: '',
        error: 'Request timeout',
      });
    });

    req.on('error', (err) => {
      finish({
        ok: false,
        status: 502,
        text: '',
        contentType: '',
        error: err instanceof Error ? err.message : String(err),
      });
    });

    if (hasBody) {
      req.write(body, 'utf8');
    }
    req.end();
  });
}

ipcMain.handle('backend-request', async (_event, payload) => {
  if (!payload || typeof payload !== 'object') {
    return {
      ok: false,
      status: 400,
      text: '',
      contentType: '',
      error: 'Invalid request payload',
    };
  }
  const method = String(payload.method || 'GET').toUpperCase();
  if (!ALLOWED_BACKEND_METHODS.has(method)) {
    return {
      ok: false,
      status: 405,
      text: '',
      contentType: '',
      error: 'Disallowed HTTP method',
    };
  }
  return executeMainBackendRequest({
    url: typeof payload.url === 'string' ? payload.url : '',
    method,
    headers: payload.headers,
    body: typeof payload.body === 'string' ? payload.body : undefined,
    timeoutMs: typeof payload.timeoutMs === 'number' ? payload.timeoutMs : 15_000,
  });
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
    title: 'نظام المتابعة',
    icon: resolveWindowIcon(),
    backgroundColor: '#f8fafc',
    show: false,
    autoHideMenuBar: true,
    webPreferences: {
      preload: path.join(__dirname, 'preload.cjs'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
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
  } else if (app.isPackaged) {
    // A packaged build without dist/ is corrupt; never point the installed
    // app at whatever happens to listen on localhost:3000.
    dialog.showErrorBox(
      'نظام المتابعة',
      'ملفات البرنامج غير مكتملة (dist/index.html مفقود). أعد تثبيت البرنامج.'
    );
    performFinalQuit();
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
        title: String(title || 'نظام المتابعة'),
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
    if (parsed.hostname.toLowerCase() !== 'github.com') return false;
    return /^\/yousfyousf\/wfm\/releases\/download\/[^/]+\/[^/]+\.exe$/i.test(
      parsed.pathname
    );
  } catch {
    return false;
  }
}

// GitHub redirects release downloads to a signed githubusercontent URL.
// Those hosts must never be accepted as a starting URL (anyone can host an
// EXE there), only as a redirect hop from a pinned release URL above.
function isGitHubReleaseRedirectUrl(rawUrl) {
  try {
    const parsed = new URL(rawUrl);
    if (parsed.protocol !== 'https:') return false;
    const host = parsed.hostname.toLowerCase();
    return (
      host === 'objects.githubusercontent.com' ||
      host === 'release-assets.githubusercontent.com'
    );
  } catch {
    return false;
  }
}

function downloadFileWithProgress(url, destPath, onProgress, redirectsLeft = 6, isRedirectHop = false) {
  return new Promise((resolve, reject) => {
    if (!isPinnedGitHubReleaseUrl(url) && !(isRedirectHop && isGitHubReleaseRedirectUrl(url))) {
      reject(new Error('رابط التحديث غير مصرح به — المستودع المثبت هو yousfyousf/wfm فقط.'));
      return;
    }
    const req = https.get(
      url,
      { headers: { 'User-Agent': 'BalaghatTracker-Updater' }, timeout: 45000 },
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
          downloadFileWithProgress(nextUrl, destPath, onProgress, redirectsLeft - 1, true)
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
          if (receivedBytes > 500 * 1024 * 1024) {
            req.destroy(new Error('ملف التحديث أكبر من الحد المسموح.'));
            return;
          }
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
    req.on('timeout', () => {
      req.destroy(new Error('انتهت مهلة تنزيل ملف التحديث بسبب بطء الشبكة.'));
    });
    req.on('error', reject);
  });
}

async function downloadFileWithRetry(url, destPath, onProgress, maxRetries = 3) {
  let lastErr = null;
  for (let attempt = 1; attempt <= maxRetries; attempt++) {
    try {
      return await downloadFileWithProgress(url, destPath, onProgress);
    } catch (err) {
      lastErr = err;
      if (attempt < maxRetries) {
        if (onProgress) {
          onProgress(
            15,
            `ضعف في الاتصال، جاري إعادة المحاولة تلقائياً (${attempt}/${maxRetries})...`
          );
        }
        await new Promise((r) => setTimeout(r, attempt * 1200));
      }
    }
  }
  throw lastErr || new Error('فشل تنزيل ملف التحديث بعد عدة محاولات.');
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
  const wanted = isPortableRuntime() ? 'portable' : 'setup';
  // Exact flavour only: falling back to any .exe could pick the PyQt6
  // build, which is not an Electron update at all.
  const exeAsset = assets.find(
    (a) =>
      typeof a?.name === 'string' &&
      a.name.toLowerCase().includes(wanted) &&
      a.name.toLowerCase().endsWith('.exe')
  );

  if (exeAsset && isPinnedGitHubReleaseUrl(exeAsset.browser_download_url)) {
    const digest =
      typeof exeAsset.digest === 'string' &&
      /^sha256:[0-9a-f]{64}$/i.test(exeAsset.digest)
        ? exeAsset.digest.slice('sha256:'.length).toLowerCase()
        : '';
    return { url: exeAsset.browser_download_url, sha256: digest, size: typeof exeAsset.size === 'number' ? exeAsset.size : 0 };
  }
  throw new Error('لم يتم العثور على ملف تثبيت EXE في الإصدار الأحدث.');
}

let activeUpdateDownload = null;
ipcMain.handle('pause-in-app-update', async () => { if (activeUpdateDownload) activeUpdateDownload.pause(); return { ok: true }; });
ipcMain.handle('resume-in-app-update', async () => { if (activeUpdateDownload) activeUpdateDownload.resume(); return { ok: true }; });
ipcMain.handle('install-in-app-update', async (event, { downloadUrl, expectedSizeBytes, expectedSha256, portableDownloadUrl, portableExpectedSizeBytes, portableExpectedSha256 } = {}) => {
  const sendProgress = (percent, message) => {
    try {
      event.sender.send('in-app-update-progress', { percent, message });
    } catch {
      // ignore if window closed
    }
  };

  try {
    sendProgress(5, 'جاري تجهيز حزمة التحديث داخل البرنامج...');
    // A portable copy must not "update" into the NSIS installer (its data
    // lives beside the portable EXE), and vice versa. Pick the flavour
    // that matches this runtime, with ITS size/SHA — verifying a portable
    // download against the Setup size/digest always failed.
    const portable = isPortableRuntime();
    let resolvedUrl =
      typeof (portable ? portableDownloadUrl : downloadUrl) === 'string' &&
      isPinnedGitHubReleaseUrl(portable ? portableDownloadUrl : downloadUrl)
        ? portable ? portableDownloadUrl : downloadUrl
        : '';
    if (
      resolvedUrl &&
      portable !== /portable/i.test(new URL(resolvedUrl).pathname)
    ) {
      resolvedUrl = '';
    }
    const flavourSize = portable ? portableExpectedSizeBytes : expectedSizeBytes;
    const flavourSha = portable ? portableExpectedSha256 : expectedSha256;
    let expectedSizeChecked =
      resolvedUrl && Number.isFinite(flavourSize) && flavourSize > 0 ? flavourSize : 0;
    let expectedSha256Checked =
      resolvedUrl && typeof flavourSha === 'string' && /^[0-9a-f]{64}$/i.test(flavourSha)
        ? flavourSha.toLowerCase()
        : '';

    if (!resolvedUrl) {
      try {
        const asset = await fetchGitHubLatestExeAsset();
        resolvedUrl = asset.url;
        expectedSha256Checked = asset.sha256 || '';
        expectedSizeChecked = asset.size || 0;
      } catch {
        return {
          ok: false,
          error:
            'تعذر الوصول إلى ملف التحديث على GitHub حالياً — تحقق من الاتصال ثم أعد المحاولة، أو نزّل النسخة الجديدة يدوياً من نافذة التحديث.',
        };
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
    const tempRoot = path.resolve(
      isPortableRuntime() ? process.env.PORTABLE_EXECUTABLE_DIR : app.getPath('temp')
    );
    // Beside the running portable EXE the download needs a different name:
    // Windows locks the running executable against overwriting.
    const destFileName = isPortableRuntime()
      ? safeFileName.replace(/\.exe$/i, '-update.exe')
      : safeFileName;
    const tempInstallerPath = path.resolve(tempRoot, destFileName);
    if (!tempInstallerPath.startsWith(tempRoot + path.sep)) {
      return { ok: false, error: 'مسار ملف التحديث غير آمن.' };
    }

    sendProgress(10, 'جاري تحميل التحديث داخل البرنامج...');
    activeUpdateDownload = createResumableDownload({
      url: resolvedUrl,
      destPath: tempInstallerPath,
      expectedSizeBytes: expectedSizeChecked,
      expectedSha256: expectedSha256Checked,
      validateUrl: (u, isRedirectHop) => isPinnedGitHubReleaseUrl(u) || (isRedirectHop && isGitHubReleaseRedirectUrl(u)),
      onProgress: (p) => {
        try {
          event.sender.send('in-app-update-progress', {
            percent: Math.max(0, p.percent),
            message: p.message || `جاري تنزيل التحديث (${p.percent}%)...`,
            receivedBytes: p.receivedBytes, totalBytes: p.totalBytes,
            speedBytesPerSec: p.speedBytesPerSec, etaSeconds: p.etaSeconds,
          });
        } catch { /* window closed */ }
      },
    });
    await activeUpdateDownload.run();
    activeUpdateDownload = null;
    // Size mismatch (stale partial from another version / asset
    // replaced): discard and download once more from zero instead
    // of dead-ending at 100% with an error.
    if (expectedSizeChecked > 0 && fs.statSync(tempInstallerPath).size !== expectedSizeChecked) {
      try { fs.unlinkSync(tempInstallerPath); } catch { /* ignore */ }
      try { fs.unlinkSync(`${tempInstallerPath}.part`); } catch { /* ignore */ }
      try { fs.unlinkSync(`${tempInstallerPath}.part.json`); } catch { /* ignore */ }
      sendProgress(10, 'حجم النسخة المنزّلة غير مطابق — إعادة التنزيل من الصفر تلقائيًا...');
      activeUpdateDownload = createResumableDownload({
        url: resolvedUrl,
        destPath: tempInstallerPath,
        expectedSizeBytes: expectedSizeChecked,
        expectedSha256: expectedSha256Checked,
        validateUrl: (u, isRedirectHop) => isPinnedGitHubReleaseUrl(u) || (isRedirectHop && isGitHubReleaseRedirectUrl(u)),
        onProgress: (p) => {
          try {
            event.sender.send('in-app-update-progress', {
              percent: Math.max(0, p.percent),
              message: p.message || `جاري تنزيل التحديث (${p.percent}%)...`,
              receivedBytes: p.receivedBytes, totalBytes: p.totalBytes,
              speedBytesPerSec: p.speedBytesPerSec, etaSeconds: p.etaSeconds,
            });
          } catch { /* window closed */ }
        },
      });
      await activeUpdateDownload.run();
      activeUpdateDownload = null;
    }

    // Verify the download is really a Windows PE executable before running
    // it, and — when GitHub published a digest for the asset — that its
    // SHA-256 matches. (The EXE itself is unsigned; see signExecutable.)
    const downloaded = fs.readFileSync(tempInstallerPath);
    if (
      expectedSizeChecked > 0 && downloaded.length !== expectedSizeChecked
    ) {
      return { ok: false, error: `حجم ملف التحديث المنزّل (${downloaded.length}) لا يطابق الحجم المنشور (${expectedSizeChecked}) حتى بعد إعادة التنزيل — نزّل النسخة يدويًا من نافذة التحديث.` };
    }
    sendProgress(99, 'جاري التحقق من بصمة SHA-256 لملف التحديث...');
    if (downloaded[0] !== 0x4d || downloaded[1] !== 0x5a) {
      try { fs.unlinkSync(tempInstallerPath); } catch { /* ignore */ }
      return { ok: false, error: 'ملف التحديث المنزّل ليس ملفاً تنفيذياً صالحاً.' };
    }
    if (expectedSha256Checked) {
      const actualSha256 = crypto
        .createHash('sha256')
        .update(downloaded)
        .digest('hex');
      if (actualSha256 !== expectedSha256Checked) {
        try { fs.unlinkSync(tempInstallerPath); } catch { /* ignore */ }
        return { ok: false, error: 'بصمة ملف التحديث لا تطابق البصمة المنشورة على GitHub.' };
      }
    }
    sendProgress(100, 'جاري تثبيت التحديث وإعادة تشغيل البرنامج...');
    // Flush the renderer's local data to disk before quitting for the
    // update, so the newest records survive the restart.
    try {
      if (mainWindowRef && !mainWindowRef.isDestroyed()) {
        await mainWindowRef.webContents.executeJavaScript(
          "window.dispatchEvent(new Event('wfm:flush-local-data'))"
        );
        await new Promise((resolve) => setTimeout(resolve, 1200));
      }
    } catch {
      // renderer busy/gone: stored data is already guarded against loss
    }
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
