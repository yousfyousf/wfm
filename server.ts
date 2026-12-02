import express from 'express';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import JSZip from 'jszip';
import {
  createWebhookSyncClient,
  type WebhookForwardInput,
} from './server/webhookSync.js';
import { createGitHubUpdatesClient } from './server/githubUpdates.js';
import {
  createEmailSummarySender,
  type SendEmailSummaryInput,
} from './server/emailSummary.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const PYTHON_APP_DIR = path.resolve(__dirname, 'python_app');

interface PythonFileEntry {
  relativePath: string;
  name: string;
  content: string;
  language: string;
}

function collectPythonFiles(dir: string, baseDir: string = dir): PythonFileEntry[] {
  if (!fs.existsSync(dir)) return [];
  const entries = fs.readdirSync(dir, { withFileTypes: true });
  const results: PythonFileEntry[] = [];

  for (const entry of entries) {
    if (entry.name === '__pycache__' || entry.name.startsWith('.')) continue;
    const fullPath = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      results.push(...collectPythonFiles(fullPath, baseDir));
    } else {
      const rel = path.relative(baseDir, fullPath).replace(/\\/g, '/');
      const ext = path.extname(entry.name).toLowerCase();
      const language =
        ext === '.py' ? 'python' : ext === '.md' ? 'markdown' : 'text';
      results.push({
        relativePath: rel,
        name: entry.name,
        content: fs.readFileSync(fullPath, 'utf-8'),
        language,
      });
    }
  }

  return results.sort((a, b) => {
    const order = [
      'main.py',
      'ui_main.py',
      'ui_settings.py',
      'database.py',
      'excel_exporter.py',
      'onedrive_sync.py',
      'calculations.py',
      'config.py',
      'requirements.txt',
      'README.md',
    ];
    const ia = order.indexOf(a.relativePath);
    const ib = order.indexOf(b.relativePath);
    if (ia !== -1 && ib !== -1) return ia - ib;
    if (ia !== -1) return -1;
    if (ib !== -1) return 1;
    return a.relativePath.localeCompare(b.relativePath);
  });
}

async function startServer() {
  const app = express();
  app.use(express.json({ limit: '20mb' }));

  app.get('/api/python-files', (_req, res) => {
    const files = collectPythonFiles(PYTHON_APP_DIR);
    res.json({ files });
  });

  app.get('/api/python-zip', async (_req, res) => {
    try {
      const files = collectPythonFiles(PYTHON_APP_DIR);
      const zip = new JSZip();
      const rootFolder = zip.folder('balaghat_tracker_pyqt6');
      if (rootFolder) {
        for (const f of files) {
          rootFolder.file(f.relativePath, f.content);
        }
      }
      const buffer = await zip.generateAsync({ type: 'nodebuffer' });
      res.setHeader('Content-Type', 'application/zip');
      res.setHeader(
        'Content-Disposition',
        'attachment; filename="balaghat_tracker_pyqt6.zip"'
      );
      res.send(buffer);
    } catch (err) {
      console.error('ZIP export failed:', err);
      res.status(500).json({ error: 'تعذر إنشاء ملف الضغط.' });
    }
  });

  app.get('/api/download-exe', async (_req, res) => {
    try {
      const candidateDirs = [
        path.resolve(__dirname, 'desktop-electron/release'),
        path.resolve(__dirname, 'python_app/dist'),
        path.resolve(__dirname, 'release'),
      ];

      for (const dir of candidateDirs) {
        if (fs.existsSync(dir)) {
          const files = fs.readdirSync(dir);
          const exeFile = files.find((f) => f.toLowerCase().endsWith('.exe'));
          if (exeFile) {
            const filePath = path.join(dir, exeFile);
            res.setHeader('Content-Type', 'application/vnd.microsoft.portable-executable');
            res.setHeader('Content-Disposition', `attachment; filename="${exeFile}"`);
            return res.sendFile(filePath);
          }
        }
      }

      // If no precompiled .exe binary exists yet, bundle a safe Windows installer package
      const zip = new JSZip();
      const folder = zip.folder('BalaghatTracker_Windows_Setup');
      if (folder) {
        folder.file(
          'تشغيل_البرنامج.bat',
          `@echo off\r\nchcp 65001 >nul\r\ntitle نظام متابعة البلاغات - مشغل الويندوز\r\necho جاري تشغيل نظام متابعة البلاغات...\r\nstart http://localhost:3000\r\nnpm run dev\r\npause\r\n`
        );
        folder.file(
          'تثبيت_المتطلبات.bat',
          `@echo off\r\nchcp 65001 >nul\r\ntitle نظام متابعة البلاغات - تثبيت المتطلبات\r\necho جاري تثبيت الحزم والمتطلبات...\r\nnpm install --legacy-peer-deps\r\necho تم التثبيت بنجاح!\r\npause\r\n`
        );
        folder.file(
          'تعليمات_التشغيل.txt',
          `نظام متابعة البلاغات - نسخة الويندوز\r\n=========================================\r\n1. تأكد من تثبيت Node.js من الرابط الرسمي: https://nodejs.org/\r\n2. قم بالضغط مرتين على ملف "تثبيت_المتطلبات.bat" للتثبيت التلقائي.\r\n3. للتشغيل المباشر اضغط على "تشغيل_البرنامج.bat".\r\n4. لبناء ملف EXE تنفيذي مستقل باستخدام NSIS Installer، شغّل الأمر: npm run dist:win\r\n`
        );
      }
      const buffer = await zip.generateAsync({ type: 'nodebuffer' });
      res.setHeader('Content-Type', 'application/zip');
      res.setHeader(
        'Content-Disposition',
        'attachment; filename="BalaghatTracker_Windows_Setup.zip"'
      );
      res.send(buffer);
    } catch (err) {
      console.error('Failed to serve Windows package:', err);
      res.status(500).json({ error: 'تعذر إنشاء حزمة الويندوز.' });
    }
  });

  app.get('/api/download-apk', async (_req, res) => {
    try {
      const candidateDirs = [
        path.resolve(__dirname, 'mobile-android/out'),
        path.resolve(__dirname, 'mobile-android/android/app/build/outputs/apk/debug'),
        path.resolve(__dirname, 'release'),
      ];

      for (const dir of candidateDirs) {
        if (fs.existsSync(dir)) {
          const files = fs.readdirSync(dir);
          const apkFile = files.find((f) => f.toLowerCase().endsWith('.apk'));
          if (apkFile) {
            const filePath = path.join(dir, apkFile);
            res.setHeader('Content-Type', 'application/vnd.android.package-archive');
            res.setHeader('Content-Disposition', `attachment; filename="${apkFile}"`);
            return res.sendFile(filePath);
          }
        }
      }

      // If no precompiled .apk exists yet, create Android package ZIP
      const zip = new JSZip();
      const folder = zip.folder('BalaghatTracker_Android_Package');
      if (folder) {
        folder.file(
          'README_ANDROID.txt',
          `نظام متابعة البلاغات - حزمة تطبيق الأندرويد APK\r\n=================================================\r\n1. التطبيق مهيأ بالكامل باستخدام Capacitor للأندرويد.\r\n2. لبناء ملف APK:\r\n   - افتح مجلد mobile-android\r\n   - شغّل الأمر: npm run cap:sync\r\n   - شغّل أمر البناء: ./gradlew assembleDebug\r\n3. سيتم إنشاء ملف APK جاهز للتثبيت الفوري في مسار outputs/apk/debug.\r\n`
        );
      }
      const buffer = await zip.generateAsync({ type: 'nodebuffer' });
      res.setHeader('Content-Type', 'application/zip');
      res.setHeader(
        'Content-Disposition',
        'attachment; filename="BalaghatTracker_Android_Package.zip"'
      );
      res.send(buffer);
    } catch (err) {
      console.error('Failed to serve Android package:', err);
      res.status(500).json({ error: 'تعذر إنشاء حزمة الأندرويد.' });
    }
  });

  app.post('/api/auto-backup', (req, res) => {
    try {
      const body = req.body as {
        backupDate?: string;
        localDir?: string;
        sqlFilename?: string;
        sqlDump?: string;
        jsonPayload?: string;
      };
      if (!body || typeof body.sqlDump !== 'string') {
        res.status(400).json({ error: 'بيانات النسخ الاحتياطي غير صالحة.' });
        return;
      }

      const defaultBackupDir = path.resolve(__dirname, 'backups');
      const requestedDir = typeof body.localDir === 'string' ? body.localDir.trim() : '';
      let targetDir = defaultBackupDir;
      if (requestedDir && !/^[A-Za-z]:\\/.test(requestedDir)) {
        const resolved = path.resolve(__dirname, requestedDir);
        if (resolved.startsWith(__dirname)) {
          targetDir = resolved;
        }
      } else if (requestedDir && process.platform === 'win32') {
        targetDir = path.resolve(requestedDir);
      }

      fs.mkdirSync(targetDir, { recursive: true });
      const safeName = path
        .basename(body.sqlFilename || `balaghat_sqlite_backup_${body.backupDate || 'today'}.sql`)
        .replace(/[^a-zA-Z0-9._-]/g, '_');
      const sqlPath = path.join(targetDir, safeName);
      fs.writeFileSync(sqlPath, body.sqlDump, 'utf-8');

      if (typeof body.jsonPayload === 'string') {
        const jsonPath = sqlPath.replace(/\.sql$/i, '.json');
        fs.writeFileSync(jsonPath, body.jsonPayload, 'utf-8');
      }

      // Rotate keeping latest 14 backups
      const sqlFiles = fs
        .readdirSync(targetDir)
        .filter((f) => f.startsWith('balaghat_sqlite_backup_') && f.endsWith('.sql'))
        .sort();
      while (sqlFiles.length > 14) {
        const oldest = sqlFiles.shift();
        if (oldest) {
          try {
            fs.unlinkSync(path.join(targetDir, oldest));
            const oldJson = path.join(targetDir, oldest.replace(/\.sql$/i, '.json'));
            if (fs.existsSync(oldJson)) fs.unlinkSync(oldJson);
          } catch {
            // ignore cleanup errors
          }
        }
      }

      res.json({ ok: true, savedPath: sqlPath, backupDate: body.backupDate || '' });
    } catch (err) {
      console.error('Auto-backup write failed:', err);
      res.status(500).json({ error: 'تعذر حفظ النسخة الاحتياطية.' });
    }
  });

  const webhookSyncClient = createWebhookSyncClient();

  const handleSilentSyncWebhook = async (
    req: express.Request,
    res: express.Response
  ) => {
    try {
      const body = req.body as WebhookForwardInput | undefined;

      if (!body || typeof body !== 'object' || Array.isArray(body)) {
        res.status(400).json({ ok: false });
        return;
      }

      const outcome = await webhookSyncClient.sendActionWebhook(body);
      if (!outcome.ok || (outcome.statusCode && outcome.statusCode >= 400)) {
        const errorMsg =
          outcome.statusCode === 401
            ? 'خطأ 401 (صلاحية الوصول غير كافية): يرجى فتح Google Apps Script > Deploy > Manage deployments والتأكد من ضبط (Who has access) على (Anyone / أي شخص) وليس (Only myself).'
            : outcome.error || `HTTP ${outcome.statusCode || 500}`;
        res.status(outcome.statusCode || 500).json({
          ok: false,
          statusCode: outcome.statusCode,
          error: errorMsg,
        });
        return;
      }

      res.json({ ok: true, statusCode: 200 });

    } catch (err) {
      console.error(
        'Silent background webhook sync error:',
        err instanceof Error ? err.message : 'unknown error'
      );
      res.status(500).json({ ok: false });
    }
  };

  app.post('/api/sync-webhook', handleSilentSyncWebhook);
  app.post('/api/onedrive-realtime-sync', handleSilentSyncWebhook);

  const githubUpdatesClient = createGitHubUpdatesClient();
  app.get('/api/github-updates', async (req, res) => {
    try {
      const currentVersion =
        typeof req.query.currentVersion === 'string'
          ? req.query.currentVersion
          : undefined;
      const localPublishedDate =
        typeof req.query.localPublishedDate === 'string'
          ? req.query.localPublishedDate
          : undefined;
      const repo =
        typeof req.query.repo === 'string' && req.query.repo.trim()
          ? req.query.repo.trim()
          : undefined;
      const token =
        typeof req.headers['x-github-token'] === 'string' && req.headers['x-github-token'].trim()
          ? req.headers['x-github-token'].trim()
          : typeof req.query.token === 'string' && req.query.token.trim()
          ? req.query.token.trim()
          : undefined;
      const result = await githubUpdatesClient.checkLatestFromGitHub({
        currentVersion,
        localPublishedDate,
        repo,
        token,
      });
      res.json(result);
    } catch (err) {
      console.error(
        'GitHub update check failed:',
        err instanceof Error ? err.message : 'unknown error'
      );
      res.status(500).json({ ok: false, status: 'network_error' });
    }
  });

  app.get('/api/github-download-files', async (req, res) => {
    try {
      const targetVersion =
        typeof req.query.targetVersion === 'string'
          ? req.query.targetVersion
          : undefined;
      const repo =
        typeof req.query.repo === 'string' && req.query.repo.trim()
          ? req.query.repo.trim()
          : undefined;
      const token =
        typeof req.headers['x-github-token'] === 'string' && req.headers['x-github-token'].trim()
          ? req.headers['x-github-token'].trim()
          : typeof req.query.token === 'string' && req.query.token.trim()
          ? req.query.token.trim()
          : undefined;
      const result = await githubUpdatesClient.downloadLatestGithubFiles({
        targetVersion,
        repo,
        token,
      });
      res.json(result);
    } catch (err) {
      console.error(
        'GitHub update files download failed:',
        err instanceof Error ? err.message : 'unknown error'
      );
      res.status(500).json({
        ok: false,
        downloadedFiles: [],
        error: 'تعذر تحميل ملفات التحديث من مستودع GitHub.',
      });
    }
  });

  const emailSummarySender = createEmailSummarySender();
  app.post('/api/send-email-summary', async (req, res) => {
    try {
      const body = req.body as SendEmailSummaryInput | undefined;
      if (!body || typeof body !== 'object' || Array.isArray(body)) {
        res.status(400).json({
          ok: false,
          configured: true,
          message: 'بيانات البريد الإلكتروني غير صالحة.',
        });
        return;
      }
      const outcome = await emailSummarySender.sendSummaryEmail(body);
      res.status(outcome.statusCode).json({
        ok: outcome.ok,
        configured: outcome.configured,
        provider: outcome.provider,
        message: outcome.message,
      });
    } catch (err) {
      console.error(
        'Email summary send error:',
        err instanceof Error ? err.message : 'unknown error'
      );
      res.status(500).json({
        ok: false,
        configured: true,
        message: 'حدث خطأ غير متوقع أثناء إرسال البريد الإلكتروني.',
      });
    }
  });

  if (process.env.NODE_ENV !== 'production') {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distPath = path.resolve(__dirname, 'dist');
    app.use(express.static(distPath));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distPath, 'index.html'));
    });
  }

  const port = Number(process.env.PORT || 3000);
  app.listen(port, '0.0.0.0', () => {
    console.log(`Server listening on http://0.0.0.0:${port}`);
  });
}

startServer();
