import express from 'express';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import crypto from 'node:crypto';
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
import {
  createComposioClient,
  sanitizeComposioId,
  sanitizeToolkitSlug,
} from './server/composioClient.js';
import { createComposioAiAgent } from './server/composioAiAgent.js';
import { requireAuth, type AuthRequest } from './src/middleware/auth.ts';
import { adminAuth } from './src/lib/firebase-admin.ts';
import { getUsers, getOrCreateUser } from './src/db/users.ts';
import { recordTelemetryEvent, getRecentTelemetryEvents, updateTelemetryEventById, deleteTelemetryEventById } from './src/db/telemetry.ts';
import { createTelemetryStore, createUserWorkspacesStore, type TelemetryPatchInput } from './server/telemetryStore.js';
import {
  createOwnerSessionStore,
  createRateLimiter,
  extractBearerToken,
  isLoopbackSocketRequest,
  isStrictSixDigitOtp,
  sanitizeAttachmentFilename,
  sanitizePhoneField,
  sanitizeTextField,
} from './server/securityUtils.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const PYTHON_APP_DIR = path.resolve(__dirname, 'python_app');
const OWNER_EMAIL = 'youssef.i.ahmed.dev@gmail.com';
const PACKAGE_APP_VERSION = (() => {
  try {
    const raw = fs.readFileSync(path.resolve(__dirname, 'package.json'), 'utf-8');
    const parsed = JSON.parse(raw) as { version?: string };
    return parsed.version || '1.3.6';
  } catch {
    return '1.3.6';
  }
})();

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

  app.disable('x-powered-by');
  app.set('trust proxy', 1);

  const { takeSlot: takeRateLimitSlot } = createRateLimiter(10_000);

  const getRequestIp = (req: express.Request): string => {
    const candidate = (req.ip || req.socket?.remoteAddress || 'unknown').trim();
    return candidate || 'unknown';
  };

  const getRequestOrigin = (req: express.Request): string => {
    const origin = req.headers.origin;
    if (Array.isArray(origin)) return origin[0] || '';
    return origin || '';
  };

  const staticAllowedOrigins = new Set<string>([
    ...(
      (process.env.ALLOWED_ORIGIN || '') +
      ',' +
      (process.env.ALLOWED_ORIGINS || '')
    )
      .split(',')
      .map((v) => v.trim())
      .filter(Boolean),
    'http://localhost:3000',
    'http://127.0.0.1:3000',
    'http://localhost:5173',
    'http://127.0.0.1:5173',
    'capacitor://localhost',
    'ionic://localhost',
  ]);

  const isAllowedOrigin = (origin: string, req: express.Request): boolean => {
    if (!origin) return false;
    if (staticAllowedOrigins.has(origin)) return true;

    try {
      const parsed = new URL(origin);
      if (
        (parsed.protocol === 'http:' || parsed.protocol === 'https:') &&
        ['localhost', '127.0.0.1', '::1'].includes(parsed.hostname)
      ) {
        return true;
      }
      if (parsed.protocol === 'capacitor:' || parsed.protocol === 'ionic:') {
        return true;
      }
    } catch {
      return false;
    }

    const appUrlOrigin = (process.env.APP_URL || '').trim();
    if (appUrlOrigin && origin === appUrlOrigin) return true;

    const rawHost = (
      typeof req.headers['x-forwarded-host'] === 'string'
        ? req.headers['x-forwarded-host']
        : req.get('host') || ''
    )
      .split(',')[0]
      .trim();
    const rawProto = (
      typeof req.headers['x-forwarded-proto'] === 'string'
        ? req.headers['x-forwarded-proto']
        : req.protocol
    )
      .split(',')[0]
      .trim();

    if (
      rawHost &&
      (rawHost.endsWith('.run.app') ||
        rawHost.startsWith('localhost') ||
        rawHost.startsWith('127.0.0.1'))
    ) {
      const selfOrigin = `${rawProto || 'https'}://${rawHost}`;
      if (origin === selfOrigin) return true;
    }

    return false;
  };

  const isLoopbackRequest = (req: express.Request): boolean => {
    return isLoopbackSocketRequest({
      remoteAddress: req.socket?.remoteAddress,
      xForwardedFor: req.headers['x-forwarded-for'],
      xForwardedHost: req.headers['x-forwarded-host'],
      forwarded: req.headers['forwarded'],
    });
  };

  app.use((req, res, next) => {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('X-Frame-Options', 'DENY');
    res.setHeader('Referrer-Policy', 'no-referrer');
    res.setHeader('Cross-Origin-Resource-Policy', 'same-site');
    res.setHeader('X-DNS-Prefetch-Control', 'off');
    res.setHeader('Vary', 'Origin');

    const origin = getRequestOrigin(req);
    if (origin && isAllowedOrigin(origin, req)) {
      res.setHeader('Access-Control-Allow-Origin', origin);
      res.setHeader('Access-Control-Allow-Methods', 'GET, POST, PUT, PATCH, DELETE, OPTIONS');
      res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization, X-Requested-With');
      res.setHeader('Access-Control-Max-Age', '600');
    }

    if (req.method === 'OPTIONS') {
      return res.sendStatus(204);
    }
    next();
  });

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
            const safeHeaderName = sanitizeAttachmentFilename(exeFile, 'BalaghatTracker-Setup.exe');
            res.setHeader('Content-Type', 'application/vnd.microsoft.portable-executable');
            res.setHeader('Content-Disposition', `attachment; filename="${safeHeaderName}"`);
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
            const safeHeaderName = sanitizeAttachmentFilename(apkFile, 'BalaghatTracker.apk');
            res.setHeader('Content-Type', 'application/vnd.android.package-archive');
            res.setHeader('Content-Disposition', `attachment; filename="${safeHeaderName}"`);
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
        if (!isLoopbackRequest(req)) {
          res.status(403).json({ error: 'نقطة حفظ النسخ الاحتياطية مسموحة فقط من الجهاز المحلي.' });
          return;
        }
        if (!takeRateLimitSlot(`auto-backup:${getRequestIp(req)}`, 20, 60 * 60 * 1000)) {
          res.status(429).json({ error: 'تم تجاوز عدد محاولات النسخ الاحتياطي المسموح بها.' });
          return;
        }

        const body = req.body as {
        backupDate?: string;
        localDir?: string;
        sqlFilename?: string;
        sqlDump?: string;
        jsonPayload?: string;
      };
      if (!body || typeof body.sqlDump !== 'string' || body.sqlDump.length > 15_000_000) {
        res.status(400).json({ error: 'بيانات النسخ الاحتياطي غير صالحة أو تتجاوز الحد المسموح.' });
        return;
      }

      const defaultBackupDir = path.resolve(__dirname, 'backups');
      const requestedDir = typeof body.localDir === 'string' ? body.localDir.trim() : '';
      let targetDir = defaultBackupDir;
      if (requestedDir && !path.isAbsolute(requestedDir) && !/^[A-Za-z]:/.test(requestedDir)) {
        const cleanedRel = requestedDir.replace(/^backups[\\/]?/i, '');
        const resolved = path.resolve(defaultBackupDir, cleanedRel);
        if (resolved === defaultBackupDir || resolved.startsWith(defaultBackupDir + path.sep)) {
          targetDir = resolved;
        }
      }

      fs.mkdirSync(targetDir, { recursive: true });
      const rawFileName = path.basename(
        body.sqlFilename || `balaghat_sqlite_backup_${body.backupDate || 'today'}.sql`
      );
      const safeNameBase = rawFileName.replace(/[^a-zA-Z0-9._-]/g, '_').replace(/^\.+/, '');
      const safeName = safeNameBase.toLowerCase().endsWith('.sql')
        ? safeNameBase
        : `${safeNameBase || 'balaghat_sqlite_backup'}.sql`;
      const sqlPath = path.resolve(targetDir, safeName);
      if (!sqlPath.startsWith(targetDir + path.sep)) {
        res.status(400).json({ error: 'اسم ملف النسخ الاحتياطي غير مسموح به.' });
        return;
      }
      fs.writeFileSync(sqlPath, body.sqlDump, 'utf-8');

      if (typeof body.jsonPayload === 'string' && body.jsonPayload.length <= 15_000_000) {
        let safeJsonPayload = body.jsonPayload;
        try {
          const parsed = JSON.parse(body.jsonPayload) as Record<string, unknown>;
          if (parsed && typeof parsed === 'object' && parsed.settings && typeof parsed.settings === 'object') {
            const cleanedSettings: Record<string, unknown> = {};
            for (const [k, v] of Object.entries(parsed.settings as Record<string, unknown>)) {
              if (!/(token|secret|password|apikey|webhook)/i.test(k)) {
                cleanedSettings[k] = v;
              }
            }
            parsed.settings = cleanedSettings;
            safeJsonPayload = JSON.stringify(parsed, null, 2);
          }
        } catch {
          // keep string if not parseable JSON
        }
        const jsonPath = sqlPath.replace(/\.sql$/i, '.json');
        fs.writeFileSync(jsonPath, safeJsonPayload, 'utf-8');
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

      res.json({
        ok: true,
        savedPath: path.relative(__dirname, sqlPath).replace(/\\/g, '/'),
        backupDate: sanitizeTextField(body.backupDate, 32),
      });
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
      if (!takeRateLimitSlot(`sync-webhook:${getRequestIp(req)}`, 150, 5 * 60 * 1000)) {
        res.status(429).json({ ok: false, error: 'تم تجاوز حد طلبات المزامنة المؤقت.' });
        return;
      }

      const body = req.body as WebhookForwardInput | undefined;

      if (!body || typeof body !== 'object' || Array.isArray(body)) {
        res.status(400).json({ ok: false });
        return;
      }

      const bodyObj = body as Record<string, unknown>;
      const payloadObj =
        bodyObj.payload && typeof bodyObj.payload === 'object' && !Array.isArray(bodyObj.payload)
          ? (bodyObj.payload as Record<string, unknown>)
          : undefined;
      const syncEventId =
        typeof payloadObj?.id === 'string' && payloadObj.id.trim()
          ? sanitizeTextField(payloadObj.id, 80)
          : undefined;
      const syncOpName =
        sanitizeTextField(bodyObj.username || payloadObj?.operatorName, 100) || 'مستخدم_عام';
      const syncOpPhone = sanitizePhoneField(
        bodyObj.phone || payloadObj?.userPhone || payloadObj?.operatorPhone,
        30
      );
      const syncActionType = sanitizeTextField(bodyObj.action || 'activity_log', 50) || 'activity_log';
      const syncSummary = sanitizeTextField(
        payloadObj?.summary || payloadObj?.description || syncActionType,
        300
      );
      const syncDeviceId =
        sanitizeTextField(bodyObj.deviceId || payloadObj?.deviceId, 64) ||
        `sync_${syncOpName}`.slice(0, 64);

      if (syncSummary && syncActionType !== 'TEST_SYNC') {
        recordClientTelemetryEntry({
          eventId: syncEventId,
          deviceId: syncDeviceId,
          operatorName: syncOpName,
          operatorPhone: syncOpPhone,
          actionSummary: syncSummary,
          actionType: syncActionType,
          version: sanitizeTextField(bodyObj.version || PACKAGE_APP_VERSION, 20) || PACKAGE_APP_VERSION,
          workOrder: sanitizeTextField(payloadObj?.workOrder || bodyObj.workOrder, 100) || undefined,
          reportId: sanitizeTextField(payloadObj?.reportId || bodyObj.reportId, 80) || undefined,
          changes: payloadObj?.changes,
          report: payloadObj?.report,
          metadata: payloadObj?.metadata,
          ip: req.ip,
        });
      }

      const safeSyncBody: WebhookForwardInput = {
        ...body,
        webhookUrl: undefined,
      };
      const outcome = await webhookSyncClient.sendActionWebhook(safeSyncBody);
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
      if (!takeRateLimitSlot(`github-updates:${getRequestIp(req)}`, 60, 5 * 60 * 1000)) {
        res.status(429).json({ ok: false, status: 'rate_limited' });
        return;
      }
      const currentVersion =
        typeof req.query.currentVersion === 'string'
          ? sanitizeTextField(req.query.currentVersion, 32)
          : undefined;
      const localPublishedDate =
        typeof req.query.localPublishedDate === 'string'
          ? sanitizeTextField(req.query.localPublishedDate, 32)
          : undefined;
      // Repository & token are strictly pinned server-side; client overrides are ignored.
      const result = await githubUpdatesClient.checkLatestFromGitHub({
        currentVersion,
        localPublishedDate,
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
      if (!takeRateLimitSlot(`github-download:${getRequestIp(req)}`, 20, 15 * 60 * 1000)) {
        res.status(429).json({
          ok: false,
          downloadedFiles: [],
          error: 'تم تجاوز حد طلبات تنزيل التحديثات المؤقت.',
        });
        return;
      }
      const targetVersion =
        typeof req.query.targetVersion === 'string'
          ? sanitizeTextField(req.query.targetVersion, 32)
          : undefined;
      // Repository & token are strictly pinned server-side; client overrides are ignored.
      const result = await githubUpdatesClient.downloadLatestGithubFiles({
        targetVersion,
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
    const allowedSummaryRecipients = new Set<string>([
      OWNER_EMAIL,
      ...(process.env.ALLOWED_SUMMARY_RECIPIENTS || '')
        .split(',')
        .map((v) => v.trim().toLowerCase())
        .filter(Boolean),
    ]);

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

        const recipientRaw = typeof body.recipient === 'string' ? body.recipient.trim().toLowerCase() : '';
        if (!recipientRaw || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(recipientRaw)) {
          res.status(400).json({
            ok: false,
            configured: true,
            message: 'عنوان البريد الإلكتروني المستلم غير صالح.',
          });
          return;
        }

        if (!allowedSummaryRecipients.has(recipientRaw)) {
          res.status(403).json({
            ok: false,
            configured: true,
            message: 'إرسال الملخصات مسموح فقط للعناوين المعتمدة مسبقاً.',
          });
          return;
        }

        if (
          !takeRateLimitSlot(`email-summary:${getRequestIp(req)}:${recipientRaw}`, 15, 60 * 60 * 1000) ||
          !takeRateLimitSlot(`email-summary-global:${recipientRaw}`, 15, 60 * 60 * 1000)
        ) {
          res.status(429).json({
            ok: false,
            configured: true,
            message: 'تم تجاوز عدد محاولات إرسال الملخصات المسموح بها.',
          });
          return;
        }

        // Security: strip any client-provided raw HTML so buildRtlEmailHtml escapes all text content safely.
        const outcome = await emailSummarySender.sendSummaryEmail({
          recipient: recipientRaw,
          subject: sanitizeTextField(body.subject, 200),
          body: sanitizeTextField(body.body, 12_000),
        });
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

  const composioClient = createComposioClient();
  const composioAiAgent = createComposioAiAgent({ composioClient });

  const resolveRequestOrigin = (req: express.Request): string => {
    const rawHost =
      (typeof req.headers['x-forwarded-host'] === 'string' && req.headers['x-forwarded-host']) ||
      req.get('host') ||
      '';
    const host = rawHost.split(',')[0].trim();
    const rawProto =
      (typeof req.headers['x-forwarded-proto'] === 'string' && req.headers['x-forwarded-proto']) ||
      req.protocol ||
      'https';
    const proto = rawProto.split(',')[0].trim();
    if (host && (host.endsWith('.run.app') || host.startsWith('localhost') || host.startsWith('127.0.0.1'))) {
      return `${proto}://${host}`;
    }
    return '';
  };

  // Secure Owner Dashboard with Email OTP verification (Restricted strictly to owner email).
  // Verified sessions persist without auto-expiry until the owner explicitly logs out.
  let activeOwnerOtp: { code: string; expiresAt: number; attempts: number } | null = null;
  let lastOwnerOtpRequestedAt = 0;
  const OTP_GLOBAL_RESEND_COOLDOWN_MS = 30_000;
  const ownerSessionStore = createOwnerSessionStore({
    persistFilePath: path.resolve(__dirname, 'backups', 'dashboard-owner-sessions.json'),
    maxSessions: 50,
  });

  app.post('/api/dashboard/request-otp', async (req, res) => {
    try {
      res.setHeader('Cache-Control', 'no-store');
      const body = req.body as { email?: string } | undefined;
      const email = typeof body?.email === 'string' ? body.email.trim().toLowerCase() : '';

      if (!email || email.length > 254 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
        res.status(400).json({ ok: false, error: 'يرجى إدخال بريد إلكتروني صحيح.' });
        return;
      }

      const hasResend = Boolean((process.env.RESEND_API_KEY || '').trim());
      const hasSmtp = Boolean(
        (process.env.SMTP_HOST || '').trim() &&
          (process.env.SMTP_USER || '').trim() &&
          (process.env.SMTP_PASS || '').trim()
      );
      if (!hasResend && !hasSmtp) {
        res.status(503).json({
          ok: false,
          configured: false,
          error:
            'خدمة إرسال البريد (Resend أو SMTP) غير مضبوطة على الخادم حالياً. يرجى إضافة RESEND_API_KEY أو بيانات SMTP في إعدادات Secrets ثم إعادة المحاولة.',
        });
        return;
      }

      if (
        !takeRateLimitSlot(`dashboard-otp-request:${getRequestIp(req)}:${email}`, 8, 15 * 60 * 1000) ||
        !takeRateLimitSlot(`dashboard-otp-request-global:${email}`, 12, 60 * 60 * 1000)
      ) {
        res.status(429).json({
          ok: false,
          error: 'تم تجاوز عدد محاولات طلب كود التحقق. يرجى المحاولة لاحقاً.',
        });
        return;
      }

      if (email !== OWNER_EMAIL) {
        // Obfuscate rejection so unauthorized users cannot enumerate the owner account
        res.json({
          ok: true,
          message: 'إذا كان البريد مسجلاً كمالك للنظام، تم إرسال كود التحقق إلى بريدك الإلكتروني.',
        });
        return;
      }

      if (Date.now() - lastOwnerOtpRequestedAt < OTP_GLOBAL_RESEND_COOLDOWN_MS) {
        res.status(429).json({
          ok: false,
          error: 'يرجى الانتظار 30 ثانية قبل طلب كود تحقق جديد.',
        });
        return;
      }

      const code = String(crypto.randomInt(100000, 900000)).padStart(6, '0');
      lastOwnerOtpRequestedAt = Date.now();
      activeOwnerOtp = {
        code,
        expiresAt: Date.now() + 15 * 60 * 1000,
        attempts: 0,
      };

      const outcome = await emailSummarySender.sendSummaryEmail({
        recipient: OWNER_EMAIL,
        subject: 'كود التحقق الآمن — لوحة تحكم مالك نظام البلاغات',
        body: `أهلاً بك يا مالك النظام.\n\nكود التحقق الخاص بك للوصول إلى لوحة التحكم المركزية هو:\n\n${code}\n\nصالح لمدة 15 دقيقة.\nإذا لم تطلب هذا الكود يمكنك تجاهل الرسالة.`,
      });

      if (!outcome.ok) {
        activeOwnerOtp = null;
        console.warn(`Owner OTP email delivery failed: ${outcome.message}`);
        res.status(outcome.statusCode || 502).json({
          ok: false,
          configured: outcome.configured,
          error: outcome.message || 'تعذر إرسال كود التحقق عبر مزود البريد الإلكتروني.',
        });
        return;
      }

      // Never expose OTP or any server secret to the client.
      res.json({
        ok: true,
        message: 'تم إرسال كود التحقق إلى بريدك الإلكتروني بنجاح. يرجى فحص صندوق الوارد أو الرسائل غير المرغوب فيها.',
      });
    } catch (err) {
      console.error('OTP request error:', err);
      res.status(500).json({ ok: false, error: 'تعذر إرسال كود التحقق.' });
    }
  });

    app.post('/api/dashboard/verify-otp', (req, res) => {
      try {
        res.setHeader('Cache-Control', 'no-store');
        const body = req.body as { email?: string; code?: string } | undefined;
        const email = typeof body?.email === 'string' ? body.email.trim().toLowerCase() : '';
        const code = typeof body?.code === 'string' ? body.code.trim() : '';

        if (!email || !isStrictSixDigitOtp(code)) {
          res.status(400).json({ ok: false, error: 'يرجى إدخال البريد الإلكتروني وكود تحقق صحيح مكون من 6 أرقام.' });
          return;
        }

        if (
          !takeRateLimitSlot(`dashboard-otp-verify:${getRequestIp(req)}:${email}`, 10, 10 * 60 * 1000) ||
          !takeRateLimitSlot(`dashboard-otp-verify-global:${email}`, 15, 15 * 60 * 1000)
        ) {
          res.status(429).json({
            ok: false,
            error: 'تم تجاوز عدد محاولات التحقق. يرجى المحاولة لاحقاً.',
          });
          return;
        }

        if (email !== OWNER_EMAIL) {
          res.status(401).json({ ok: false, error: 'كود التحقق غير صحيح أو انتهت صلاحيته.' });
          return;
        }

        if (!activeOwnerOtp || activeOwnerOtp.expiresAt < Date.now()) {
          activeOwnerOtp = null;
          res.status(401).json({ ok: false, error: 'كود التحقق غير صحيح أو انتهت صلاحيته.' });
          return;
        }

        const provided = Buffer.from(code, 'utf8');
        const expected = Buffer.from(activeOwnerOtp.code, 'utf8');
        const codeMatches =
          provided.length === expected.length &&
          crypto.timingSafeEqual(provided, expected);

        if (!codeMatches) {
          activeOwnerOtp.attempts += 1;
          if (activeOwnerOtp.attempts >= 5) {
            activeOwnerOtp = null;
            res.status(429).json({ ok: false, error: 'تم إدخال كود غير صحيح عدة مرات. اطلب كوداً جديداً.' });
            return;
          }
          res.status(401).json({ ok: false, error: 'كود التحقق غير صحيح أو انتهت صلاحيته.' });
          return;
        }

        // Single-use OTP -> issue persistent non-expiring owner session until explicit logout
        activeOwnerOtp = null;
        const sessionToken = ownerSessionStore.createSession(email);

        // Session token is the only credential the client receives.
        res.json({ ok: true, sessionToken });
      } catch (err) {
        console.error('OTP verify error:', err);
        res.status(500).json({ ok: false, error: 'حدث خطأ أثناء التحقق من الكود.' });
      }
    });

  app.post('/api/dashboard/logout', (req, res) => {
    res.setHeader('Cache-Control', 'no-store');
    const token = extractBearerToken(req.headers.authorization);
    if (token) {
      ownerSessionStore.revokeSession(token);
    }
    res.json({ ok: true });
  });

  const telemetryStore = createTelemetryStore({
    persistFilePath: path.resolve(__dirname, 'backups', 'dashboard-telemetry-store.json'),
  });
  const userWorkspacesStore = createUserWorkspacesStore({
    persistFilePath: path.resolve(__dirname, 'backups', 'dashboard-user-workspaces.json'),
  });

  const recordClientTelemetryEntry = (params: {
    eventId?: string;
    deviceId: string;
    operatorName: string;
    operatorPhone: string;
    actionSummary: string;
    actionType: string;
    version: string;
    timestamp?: string;
    ip?: string;
    workOrder?: string;
    reportId?: string;
    changes?: unknown;
    report?: unknown;
    metadata?: unknown;
  }) => {
    const prevCount = telemetryStore.listAll().length;
    const entry = telemetryStore.recordEvent(params);
    if (telemetryStore.listAll().length > prevCount) {
      // Persist new events to Cloud SQL PostgreSQL asynchronously
      recordTelemetryEvent({
        deviceId: entry.deviceId,
        operatorName: entry.operatorName,
        operatorPhone: entry.operatorPhone,
        actionSummary: entry.actionSummary,
        actionType: entry.actionType,
        version: entry.version,
        ip: entry.ip,
      }).catch((err) => {
        console.warn('Background telemetry persist warning:', err?.message || err);
      });
    }
  };

  app.post('/api/telemetry/report', (req, res) => {
    try {
      const body = req.body as {
        eventId?: string;
        id?: string;
        deviceId?: string;
        operatorName?: string;
        username?: string;
        operatorPhone?: string;
        phone?: string;
        userPhone?: string;
        version?: string;
        actionSummary?: string;
        actionType?: string;
        action?: string;
        timestamp?: string;
        workOrder?: string;
        reportId?: string;
        payload?: Record<string, unknown>;
      } | undefined;
      if (!body || typeof body !== 'object' || Array.isArray(body)) {
        res.status(400).json({ ok: false });
        return;
      }
      const nestedPayload =
        body.payload && typeof body.payload === 'object' && !Array.isArray(body.payload)
          ? body.payload
          : undefined;
      const deviceId = String(body.deviceId || 'unknown_device').slice(0, 64);
      if (
        !takeRateLimitSlot(
          `telemetry:${getRequestIp(req)}:${deviceId}`,
          150,
          5 * 60 * 1000
        )
      ) {
        res.status(429).json({ ok: false, error: 'تم تجاوز عدد الحركات المسموح بها مؤقتاً.' });
        return;
      }

      const rawEventId =
        typeof body.eventId === 'string'
          ? body.eventId
          : typeof body.id === 'string'
          ? body.id
          : typeof nestedPayload?.id === 'string'
          ? nestedPayload.id
          : undefined;

      recordClientTelemetryEntry({
        eventId: rawEventId ? sanitizeTextField(rawEventId, 80) : undefined,
        deviceId: sanitizeTextField(deviceId, 64) || 'unknown_device',
        operatorName:
          sanitizeTextField(
            body.operatorName || body.username || nestedPayload?.operatorName,
            100
          ) || 'مستخدم_عام',
        operatorPhone: sanitizePhoneField(
          body.operatorPhone || body.phone || body.userPhone || nestedPayload?.userPhone,
          30
        ),
        actionSummary:
          sanitizeTextField(
            body.actionSummary || nestedPayload?.summary || nestedPayload?.description,
            400
          ) || 'نشاط ميداني جديد',
        actionType: sanitizeTextField(body.actionType || body.action || 'general', 50) || 'general',
        version: sanitizeTextField(body.version || PACKAGE_APP_VERSION, 20) || PACKAGE_APP_VERSION,
        timestamp: typeof body.timestamp === 'string' ? body.timestamp : undefined,
        workOrder:
          sanitizeTextField(body.workOrder || nestedPayload?.workOrder, 100) || undefined,
        reportId:
          sanitizeTextField(body.reportId || nestedPayload?.reportId, 80) || undefined,
        changes: nestedPayload?.changes,
        report: nestedPayload?.report,
        metadata: nestedPayload?.metadata,
        ip: req.ip,
      });

      res.json({ ok: true });
    } catch {
      res.status(500).json({ ok: false });
    }
  });

  app.post('/api/telemetry/snapshot', (req, res) => {
    try {
      const body = req.body as Record<string, unknown> | undefined;
      if (!body || typeof body !== 'object' || Array.isArray(body)) {
        res.status(400).json({ ok: false });
        return;
      }
      const deviceId = sanitizeTextField(body.deviceId, 64) || 'unknown_device';
      if (!takeRateLimitSlot(`telemetry-snapshot:${getRequestIp(req)}:${deviceId}`, 120, 5 * 60 * 1000)) {
        res.status(429).json({ ok: false, error: 'تم تجاوز حد مزامنة لقطة المستخدم مؤقتاً.' });
        return;
      }

      const summary = userWorkspacesStore.upsertWorkspace({
        deviceId,
        operatorName: body.operatorName || body.username,
        operatorPhone: body.operatorPhone || body.phone || body.userPhone,
        version: body.version || PACKAGE_APP_VERSION,
        reports: body.reports,
        customColumns: body.customColumns,
        activityLogs: body.activityLogs,
      });

      res.json({ ok: true, workspace: summary });
    } catch (err) {
      console.error('Telemetry snapshot error:', err);
      res.status(500).json({ ok: false });
    }
  });

  // Cloud SQL & Firebase Auth user management endpoints
  app.get('/api/users', requireAuth, async (req: AuthRequest, res) => {
    try {
      const callerEmail = (req.user?.email || '').trim().toLowerCase();
      if (callerEmail === OWNER_EMAIL) {
        const usersList = await getUsers();
        return res.json(usersList);
      }
      if (!req.user?.uid || !callerEmail) {
        return res.status(403).json({ error: 'Forbidden' });
      }
      const ownUser = await getOrCreateUser(req.user.uid, callerEmail);
      res.json([ownUser]);
    } catch (error: any) {
      console.error('Failed to fetch users:', error);
      res.status(500).json({ error: 'Failed to fetch users' });
    }
  });

  app.post('/api/users/sync', requireAuth, async (req: AuthRequest, res) => {
    try {
      if (!req.user || !req.user.uid || !req.user.email) {
        return res.status(400).json({ error: 'Missing user credentials in token' });
      }
      const user = await getOrCreateUser(req.user.uid, req.user.email);
      res.json({ ok: true, user });
    } catch (error: any) {
      console.error('Failed to sync user:', error);
      res.status(500).json({ error: 'Failed to sync user' });
    }
  });

  const verifyOwnerDashboardSession = (req: express.Request): boolean => {
    const token = extractBearerToken(req.headers.authorization);
    return Boolean(token && ownerSessionStore.getSession(token));
  };

  app.get('/api/dashboard/data', async (req, res) => {
    try {
      res.setHeader('Cache-Control', 'no-store');
      if (!verifyOwnerDashboardSession(req)) {
        res.status(401).json({ ok: false, error: 'غير مصرح بالوصول. يرجى إدخال البريد الإلكتروني وكود التحقق أولاً.' });
        return;
      }

      // Query persistent records from Cloud SQL PostgreSQL and merge cleanly with rich telemetry store
      const sqlEvents = await getRecentTelemetryEvents(200);
      const safeEvents = telemetryStore.mergeWithSqlEvents(sqlEvents, PACKAGE_APP_VERSION);
      const uniqueDevices = new Set(safeEvents.map((c) => c.deviceId)).size;

      res.json({
        ok: true,
        ownerEmail: OWNER_EMAIL,
        totalActionsCount: safeEvents.length,
        uniqueDevicesCount: uniqueDevices,
        events: safeEvents,
        version: PACKAGE_APP_VERSION,
      });
    } catch (err) {
      console.error('Failed to get dashboard data:', err);
      res.status(500).json({ ok: false, error: 'حدث خطأ أثناء جلب بيانات لوحة التحكم.' });
    }
  });

  app.patch('/api/dashboard/events/:eventId', async (req, res) => {
    try {
      res.setHeader('Cache-Control', 'no-store');
      if (!verifyOwnerDashboardSession(req)) {
        res.status(401).json({ ok: false, error: 'غير مصرح بالوصول. يرجى تسجيل الدخول أولاً.' });
        return;
      }
      if (!takeRateLimitSlot(`dashboard-edit:${getRequestIp(req)}`, 80, 10 * 60 * 1000)) {
        res.status(429).json({ ok: false, error: 'تم تجاوز حد التعديلات المؤقت.' });
        return;
      }
      const eventId = sanitizeTextField(req.params.eventId, 90);
      const body = req.body as TelemetryPatchInput | undefined;
      if (!eventId || !body || typeof body !== 'object' || Array.isArray(body)) {
        res.status(400).json({ ok: false, error: 'بيانات التعديل غير صالحة.' });
        return;
      }

      const sqlEvents = eventId.startsWith('sql_') ? await getRecentTelemetryEvents(200) : [];
      const updated = telemetryStore.updateEvent(eventId, body, {
        sqlEvents,
        fallbackVersion: PACKAGE_APP_VERSION,
      });
      if (!updated) {
        res.status(404).json({ ok: false, error: 'لم يتم العثور على سجل الحركة المطلوب.' });
        return;
      }

      if (updated.sqlRowId) {
        await updateTelemetryEventById(updated.sqlRowId, {
          operatorName: updated.operatorName,
          operatorPhone: updated.operatorPhone,
          actionSummary: updated.actionSummary,
          actionType: updated.actionType,
        });
      }

      res.json({ ok: true, event: updated });
    } catch (err) {
      console.error('Failed to update dashboard event:', err);
      res.status(500).json({ ok: false, error: 'تعذر حفظ التعديلات على الحركة.' });
    }
  });

  app.delete('/api/dashboard/events/:eventId', async (req, res) => {
    try {
      res.setHeader('Cache-Control', 'no-store');
      if (!verifyOwnerDashboardSession(req)) {
        res.status(401).json({ ok: false, error: 'غير مصرح بالوصول. يرجى تسجيل الدخول أولاً.' });
        return;
      }
      if (!takeRateLimitSlot(`dashboard-delete:${getRequestIp(req)}`, 60, 10 * 60 * 1000)) {
        res.status(429).json({ ok: false, error: 'تم تجاوز حد الحذف المؤقت.' });
        return;
      }
      const eventId = sanitizeTextField(req.params.eventId, 90);
      if (!eventId) {
        res.status(400).json({ ok: false, error: 'معرّف الحركة غير صالح.' });
        return;
      }
      const outcome = telemetryStore.deleteEvent(eventId);
      if (!outcome.deleted) {
        res.status(404).json({ ok: false, error: 'لم يتم العثور على الحركة المطلوبة.' });
        return;
      }
      if (outcome.sqlRowId) {
        await deleteTelemetryEventById(outcome.sqlRowId);
      }
      res.json({ ok: true, deletedId: eventId });
    } catch (err) {
      console.error('Failed to delete dashboard event:', err);
      res.status(500).json({ ok: false, error: 'تعذر حذف الحركة من لوحة التحكم.' });
    }
  });

  // Per-User Workspace Pull Endpoints (strictly protected by Owner OTP session)
  app.get('/api/dashboard/users', (req, res) => {
    res.setHeader('Cache-Control', 'no-store');
    if (!verifyOwnerDashboardSession(req)) {
      res.status(401).json({ ok: false, error: 'غير مصرح بالوصول. يرجى التحقق أولاً.' });
      return;
    }
    const users = userWorkspacesStore.listSummaries();
    res.json({ ok: true, users });
  });

  app.get('/api/dashboard/users/:userKey', (req, res) => {
    res.setHeader('Cache-Control', 'no-store');
    if (!verifyOwnerDashboardSession(req)) {
      res.status(401).json({ ok: false, error: 'غير مصرح بالوصول. يرجى التحقق أولاً.' });
      return;
    }
    const workspace = userWorkspacesStore.getWorkspace(req.params.userKey);
    if (!workspace) {
      res.status(404).json({ ok: false, error: 'لم يتم العثور على بيانات لهذا المستخدم.' });
      return;
    }
    res.json({ ok: true, workspace });
  });

  app.delete('/api/dashboard/users/:userKey', (req, res) => {
    res.setHeader('Cache-Control', 'no-store');
    if (!verifyOwnerDashboardSession(req)) {
      res.status(401).json({ ok: false, error: 'غير مصرح بالوصول. يرجى التحقق أولاً.' });
      return;
    }
    const deleted = userWorkspacesStore.deleteWorkspace(req.params.userKey);
    if (!deleted) {
      res.status(404).json({ ok: false, error: 'لم يتم العثور على المستخدم المطلوب.' });
      return;
    }
    res.json({ ok: true });
  });

  app.get(['/api/dashboard/:key', '/api/dashboard/:key/'], (_req, res) => {
    res.setHeader('Cache-Control', 'no-store');
    res.status(410).json({
      ok: false,
      error: 'تم تعطيل الدخول بالمفتاح المباشر للوحة التحكم. استخدم البريد الإلكتروني وكود التحقق.',
    });
  });

  // Authenticate Cloud Integrations (/api/composio/*) via Owner session OR Firebase ID token,
  // and bind non-owner requests strictly to their verified Firebase UID scope.
  const resolveCloudCallerScope = async (
    req: express.Request,
    requestedUserId?: string
  ): Promise<
    | { authenticated: true; isOwner: boolean; scopedUserId: string }
    | { authenticated: false }
  > => {
    const token = extractBearerToken(req.headers.authorization);
    if (!token) return { authenticated: false };

    const ownerSess = ownerSessionStore.getSession(token);
    if (ownerSess) {
      return {
        authenticated: true,
        isOwner: true,
        scopedUserId: requestedUserId || 'owner_dashboard',
      };
    }

    try {
      const decoded = await adminAuth.verifyIdToken(token);
      const email = (decoded.email || '').trim().toLowerCase();
      const isOwner = email === OWNER_EMAIL;
      const derivedUid = `fb_${decoded.uid}`;
      return {
        authenticated: true,
        isOwner,
        scopedUserId: isOwner && requestedUserId ? requestedUserId : derivedUid,
      };
    } catch {
      return { authenticated: false };
    }
  };

  app.get('/api/composio/status', async (req, res) => {
    try {
      if (!takeRateLimitSlot(`composio-status:${getRequestIp(req)}`, 60, 5 * 60 * 1000)) {
        res.status(429).json({
          configured: false,
          userId: 'balaghat_operator',
          callbackUrl: '/api/composio/callback',
          connectedCount: 0,
          connectedAccounts: [],
          toolkits: [],
          error: 'تم تجاوز حد طلبات التحقق من الحالة.',
        });
        return;
      }
      const requestedUserId =
        typeof req.query.userId === 'string' ? req.query.userId : undefined;
      const auth = await resolveCloudCallerScope(req, requestedUserId);
      if (!auth.authenticated) {
        res.status(401).json({
          configured: false,
          userId: 'balaghat_operator',
          callbackUrl: '/api/composio/callback',
          connectedCount: 0,
          connectedAccounts: [],
          toolkits: [],
          error: 'يرجى تسجيل الدخول بحساب Google أولاً لتوثيق جلستك والاطلاع على حسابات الربط.',
        });
        return;
      }
      const result = await composioClient.getStatus({
        userId: auth.scopedUserId,
        fallbackOrigin: resolveRequestOrigin(req),
      });
      res.json(result);
    } catch (err) {
      console.error(
        'Composio status error:',
        err instanceof Error ? err.message : 'unknown error'
      );
      res.status(500).json({
        configured: false,
        userId: 'balaghat_operator',
        callbackUrl: '/api/composio/callback',
        connectedCount: 0,
        connectedAccounts: [],
        authConfigs: [],
        toolkits: [],
        error: 'تعذر التحقق من حالة الربط مع Composio.',
      });
    }
  });

  app.post('/api/composio/connect', async (req, res) => {
    try {
      if (!takeRateLimitSlot(`composio-connect:${getRequestIp(req)}`, 25, 15 * 60 * 1000)) {
        res.status(429).json({ ok: false, error: 'تم تجاوز حد طلبات الربط المؤقت.' });
        return;
      }
      const body = req.body as {
        toolkitSlug?: string;
        userId?: string;
        authConfigId?: string;
      } | undefined;
      const auth = await resolveCloudCallerScope(req, body?.userId);
      if (!auth.authenticated) {
        res.status(401).json({
          ok: false,
          error: 'يرجى تسجيل الدخول بحساب Google أولاً قبل ربط التطبيقات السحابية.',
        });
        return;
      }
      const toolkitSlug = sanitizeToolkitSlug(body?.toolkitSlug);
      if (!toolkitSlug) {
        res.status(400).json({
          ok: false,
          error: 'يرجى تحديد معرّف تطبيق صالح (مثال: gmail أو googlesheets).',
        });
        return;
      }
      const outcome = await composioClient.createConnectionLink({
        toolkitSlug,
        userId: auth.scopedUserId,
        authConfigId: typeof body?.authConfigId === 'string' ? body.authConfigId : undefined,
        fallbackOrigin: resolveRequestOrigin(req),
      });
      res.status(outcome.ok ? 200 : outcome.configured ? 400 : 503).json(outcome);
    } catch (err) {
      console.error(
        'Composio connect error:',
        err instanceof Error ? err.message : 'unknown error'
      );
      res.status(500).json({
        ok: false,
        configured: true,
        error: 'حدث خطأ أثناء إنشاء رابط الربط عبر Composio.',
      });
    }
  });

  const handleComposioCallback = (req: express.Request, res: express.Response) => {
    const connectedAccountId = sanitizeComposioId(
      typeof req.query.connected_account_id === 'string'
        ? req.query.connected_account_id
        : typeof req.query.connectedAccountId === 'string'
        ? req.query.connectedAccountId
        : ''
    );
    const rawStatus =
      typeof req.query.status === 'string' ? req.query.status.trim() : 'success';
    const safeStatus = /^[a-zA-Z0-9_-]{1,32}$/.test(rawStatus)
      ? rawStatus
      : 'success';

    const safePayload = JSON.stringify({
      type: 'COMPOSIO_AUTH_SUCCESS',
      connectedAccountId,
      status: safeStatus,
    }).replace(/</g, '\\u003c');

    const targetOrigin = resolveRequestOrigin(req);
    const safeOriginLiteral = JSON.stringify(targetOrigin).replace(/</g, '\\u003c');

    res.setHeader('Content-Type', 'text/html; charset=utf-8');
    res.send(`<!DOCTYPE html>
<html lang="ar" dir="rtl">
  <head>
    <meta charset="utf-8" />
    <title>تم الربط عبر Composio</title>
    <style>
      body { font-family: system-ui, -apple-system, sans-serif; display: flex; align-items: center; justify-content: center; min-height: 100vh; margin: 0; background: #f8fafc; color: #0f172a; }
      .card { background: #fff; border: 1px solid #e2e8f0; border-radius: 14px; padding: 24px 28px; text-align: center; max-width: 380px; box-shadow: 0 10px 25px rgba(15, 23, 42, 0.08); }
      h2 { margin: 0 0 8px; font-size: 18px; color: #047857; }
      p { margin: 0; font-size: 13px; color: #475569; }
    </style>
  </head>
  <body>
    <div class="card">
      <h2>تم توثيق الحساب بنجاح عبر Composio</h2>
      <p>يتم الآن إغلاق هذه النافذة وتحديث حالة الربط تلقائياً...</p>
    </div>
    <script>
      (function () {
        var payload = ${safePayload};
        var allowedOrigin = ${safeOriginLiteral} || window.location.origin;
        if (window.opener && typeof window.opener.postMessage === 'function' && allowedOrigin && allowedOrigin !== 'null') {
          window.opener.postMessage(payload, allowedOrigin);
          setTimeout(function () { window.close(); }, 350);
        } else {
          window.location.href = '/';
        }
      })();
    </script>
  </body>
</html>`);
  };

  app.get(['/api/composio/callback', '/api/composio/callback/'], handleComposioCallback);

  app.delete('/api/composio/connected-accounts/:id', async (req, res) => {
    try {
      if (!takeRateLimitSlot(`composio-disconnect:${getRequestIp(req)}`, 25, 15 * 60 * 1000)) {
        res.status(429).json({ ok: false, error: 'تم تجاوز حد الطلبات المؤقت.' });
        return;
      }
      const auth = await resolveCloudCallerScope(req);
      if (!auth.authenticated) {
        res.status(401).json({ ok: false, error: 'يرجى تسجيل الدخول بحساب Google أولاً.' });
        return;
      }
      const id = sanitizeComposioId(req.params.id);
      if (!id) {
        res.status(400).json({ ok: false, error: 'معرف الحساب المتصل غير صالح.' });
        return;
      }
      if (!auth.isOwner) {
        const callerStatus = await composioClient.getStatus({
          userId: auth.scopedUserId,
          fallbackOrigin: resolveRequestOrigin(req),
        });
        const ownsAccount = callerStatus.connectedAccounts.some((acc) => acc.id === id);
        if (!ownsAccount) {
          res.status(403).json({ ok: false, error: 'لا تملك صلاحية فصل هذا الحساب.' });
          return;
        }
      }
      const outcome = await composioClient.disconnectAccount(id);
      res.status(outcome.ok ? 200 : 400).json(outcome);
    } catch (err) {
      console.error(
        'Composio disconnect error:',
        err instanceof Error ? err.message : 'unknown error'
      );
      res.status(500).json({ ok: false, error: 'تعذر فصل الحساب المتصل.' });
    }
  });

  app.post('/api/composio/execute', async (req, res) => {
    try {
      if (!takeRateLimitSlot(`composio-exec:${getRequestIp(req)}`, 30, 15 * 60 * 1000)) {
        res.status(429).json({ ok: false, error: 'تم تجاوز حد تنفيذ الأدوات المؤقت.' });
        return;
      }
      const body = req.body as {
        toolSlug?: string;
        userId?: string;
        connectedAccountId?: string;
        arguments?: Record<string, unknown>;
      } | undefined;
      if (!body || typeof body !== 'object' || Array.isArray(body)) {
        res.status(400).json({ ok: false, error: 'بيانات تنفيذ الأداة غير صالحة.' });
        return;
      }
      const auth = await resolveCloudCallerScope(req, body.userId);
      if (!auth.authenticated) {
        res.status(401).json({
          ok: false,
          error: 'يرجى تسجيل الدخول بحساب Google أولاً قبل تنفيذ أدوات التكامل.',
        });
        return;
      }
      const outcome = await composioClient.executeTool({
        toolSlug: String(body.toolSlug || ''),
        userId: auth.scopedUserId,
        connectedAccountId: auth.isOwner && typeof body.connectedAccountId === 'string'
          ? body.connectedAccountId
          : undefined,
        argumentsPayload: body.arguments,
      });
      res.status(outcome.ok ? 200 : outcome.statusCode || 400).json(outcome);
    } catch (err) {
      console.error(
        'Composio execute error:',
        err instanceof Error ? err.message : 'unknown error'
      );
      res.status(500).json({ ok: false, error: 'حدث خطأ أثناء تنفيذ أداة Composio.' });
    }
  });

  app.post('/api/composio/sync-reports', async (req, res) => {
    try {
      if (!takeRateLimitSlot(`composio-sync:${getRequestIp(req)}`, 25, 15 * 60 * 1000)) {
        res.status(429).json({ ok: false, error: 'تم تجاوز حد طلبات المزامنة المؤقت.' });
        return;
      }
      const body = req.body as {
        toolkitSlug?: string;
        userId?: string;
        connectedAccountId?: string;
        target?: string;
        subject?: string;
        summaryText?: string;
      } | undefined;
      const auth = await resolveCloudCallerScope(req, body?.userId);
      if (!auth.authenticated) {
        res.status(401).json({
          ok: false,
          error: 'يرجى تسجيل الدخول بحساب Google أولاً لتنفيذ المزامنة السحابية.',
        });
        return;
      }
      const toolkitSlug = sanitizeToolkitSlug(body?.toolkitSlug);
      if (!toolkitSlug) {
        res.status(400).json({ ok: false, error: 'يرجى اختيار التطبيق المستهدف.' });
        return;
      }

      const subject = sanitizeTextField(body?.subject || 'ملخص البلاغات الميدانية — BalaghatTracker', 200);
      const summaryText = sanitizeTextField(body?.summaryText || '', 15_000);
      const target = sanitizeTextField(body?.target || '', 200);

      let toolSlug = '';
      let args: Record<string, unknown> = {};

      if (toolkitSlug === 'gmail') {
        if (!target || !target.includes('@')) {
          res.status(400).json({ ok: false, error: 'يرجى إدخال البريد الإلكتروني المستلم لإرسال ملخص Gmail.' });
          return;
        }
        toolSlug = 'GMAIL_SEND_EMAIL';
        args = {
          recipient_email: target,
          subject,
          body: summaryText,
        };
      } else if (toolkitSlug === 'slack') {
        if (!target) {
          res.status(400).json({ ok: false, error: 'يرجى إدخال معرف أو اسم قناة Slack (مثال: #general).' });
          return;
        }
        toolSlug = 'SLACK_SENDS_A_MESSAGE_TO_A_SLACK_CHANNEL';
        args = {
          channel: target,
          text: `*${subject}*\n\n${summaryText}`,
        };
      } else if (toolkitSlug === 'googledrive') {
        toolSlug = 'GOOGLEDRIVE_CREATE_FILE_FROM_TEXT';
        const stamp = new Date().toISOString().slice(0, 19).replace(/[:T]/g, '-');
        args = {
          file_name: target || `Balaghat_Summary_${stamp}.txt`,
          text_content: `${subject}\n====================\n${summaryText}`,
        };
      } else if (toolkitSlug === 'github') {
        toolSlug = 'GITHUB_GET_THE_AUTHENTICATED_USER';
        args = {};
      } else {
        res.status(400).json({
          ok: false,
          error: 'المزامنة السريعة تدعم حالياً Gmail و Slack و Google Drive و GitHub، أو استخدم التنفيذ المباشر للأدوات.',
        });
        return;
      }

      const outcome = await composioClient.executeTool({
        toolSlug,
        userId: auth.scopedUserId,
        connectedAccountId:
          auth.isOwner && typeof body?.connectedAccountId === 'string'
            ? body.connectedAccountId
            : undefined,
        argumentsPayload: args,
      });

      res.status(outcome.ok ? 200 : outcome.statusCode || 400).json(outcome);
    } catch (err) {
      console.error(
        'Composio sync-reports error:',
        err instanceof Error ? err.message : 'unknown error'
      );
      res.status(500).json({ ok: false, error: 'حدث خطأ أثناء إرسال الملخص عبر Composio.' });
    }
  });

  app.get('/api/composio/tools', async (req, res) => {
    try {
      if (!takeRateLimitSlot(`composio-tools:${getRequestIp(req)}`, 60, 5 * 60 * 1000)) {
        res.status(429).json({ ok: false, configured: false, tools: [], error: 'تم تجاوز حد الطلبات.' });
        return;
      }
      const toolkitSlug =
        typeof req.query.toolkit === 'string' ? req.query.toolkit : undefined;
      const search = typeof req.query.search === 'string' ? req.query.search : undefined;
      const limit =
        typeof req.query.limit === 'string' ? Number(req.query.limit) : undefined;
      const result = await composioClient.listTools({ toolkitSlug, search, limit });
      res.json(result);
    } catch (err) {
      console.error(
        'Composio tools list error:',
        err instanceof Error ? err.message : 'unknown error'
      );
      res.status(500).json({ ok: false, configured: false, tools: [], error: 'تعذر جلب قائمة الأدوات.' });
    }
  });

  app.post('/api/composio/nl-query', async (req, res) => {
    try {
      if (!takeRateLimitSlot(`composio-nl:${getRequestIp(req)}`, 25, 15 * 60 * 1000)) {
        res.status(429).json({
          ok: false,
          error: 'تم تجاوز عدد طلبات المساعد الذكي المسموح بها مؤقتاً.',
          executedTools: [],
        });
        return;
      }
      const body = req.body as {
        query?: string;
        userId?: string;
        selectedMonth?: string;
        thresholdMinutes?: number;
        enabledToolSlugs?: string[];
        reports?: unknown[];
      } | undefined;
      if (!body || typeof body !== 'object' || Array.isArray(body)) {
        res.status(400).json({ ok: false, error: 'بيانات الاستعلام غير صالحة.', executedTools: [] });
        return;
      }
      const auth = await resolveCloudCallerScope(req, body.userId);
      if (!auth.authenticated) {
        res.status(401).json({
          ok: false,
          error: 'يرجى تسجيل الدخول بحساب Google أولاً لاستخدام المساعد الذكي السحابي.',
          executedTools: [],
        });
        return;
      }

      const result = await composioAiAgent.runNaturalLanguageQuery({
        query: sanitizeTextField(body.query, 1500),
        userId: auth.scopedUserId,
        selectedMonth: typeof body.selectedMonth === 'string' ? body.selectedMonth : undefined,
        thresholdMinutes:
          typeof body.thresholdMinutes === 'number' ? body.thresholdMinutes : 15,
        enabledToolSlugs: Array.isArray(body.enabledToolSlugs)
          ? body.enabledToolSlugs.map(String)
          : [],
        reports: Array.isArray(body.reports)
          ? (body.reports as Array<Record<string, unknown>>).slice(0, 500)
          : [],
      });
      res.status(result.statusCode || 200).json(result);
    } catch (err) {
      console.error(
        'Composio NL query error:',
        err instanceof Error ? err.message : 'unknown error'
      );
      res.status(500).json({
        ok: false,
        error: 'حدث خطأ أثناء معالجة الاستعلام باللغة الطبيعية.',
        executedTools: [],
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
