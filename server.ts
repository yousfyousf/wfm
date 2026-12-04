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
import { getUsers, getOrCreateUser } from './src/db/users.ts';
import { recordTelemetryEvent, getRecentTelemetryEvents } from './src/db/telemetry.ts';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const PYTHON_APP_DIR = path.resolve(__dirname, 'python_app');
const OWNER_EMAIL = 'youssef.i.ahmed.dev@gmail.com';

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
  app.set('trust proxy', true);

  const rateLimitBuckets = new Map<string, { count: number; resetAt: number }>();
  const RATE_LIMIT_MAX_KEYS = 10_000;

  const getRequestIp = (req: express.Request): string => {
    const forwarded = req.headers['x-forwarded-for'];
    const raw = Array.isArray(forwarded) ? forwarded[0] : forwarded;
    const candidate = (raw || req.ip || req.socket?.remoteAddress || 'unknown')
      .split(',')[0]
      .trim();
    return candidate || 'unknown';
  };

  const takeRateLimitSlot = (
    key: string,
    maxAttempts: number,
    windowMs: number
  ): boolean => {
    const now = Date.now();
    const bucket = rateLimitBuckets.get(key);
    if (!bucket || bucket.resetAt <= now) {
      if (rateLimitBuckets.size >= RATE_LIMIT_MAX_KEYS) {
        for (const [k, v] of rateLimitBuckets) {
          if (v.resetAt <= now) rateLimitBuckets.delete(k);
        }
      }
      rateLimitBuckets.set(key, { count: 1, resetAt: now + windowMs });
      return true;
    }
    bucket.count += 1;
    return bucket.count <= maxAttempts;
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
        parsed.protocol === 'http:' &&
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
    const rawHost = (
      typeof req.headers['x-forwarded-host'] === 'string'
        ? req.headers['x-forwarded-host']
        : req.get('host') || req.hostname || ''
    )
      .split(',')[0]
      .trim()
      .toLowerCase();
    const hostname = rawHost.split(':')[0].replace(/^\[|\]$/g, '');
    return (
      hostname === 'localhost' ||
      hostname === '127.0.0.1' ||
      hostname === '::1' ||
      hostname === '[::1]'
    );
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
      res.setHeader('Access-Control-Allow-Methods', 'GET, POST, PUT, DELETE, OPTIONS');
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
      if (!body || typeof body.sqlDump !== 'string') {
        res.status(400).json({ error: 'بيانات النسخ الاحتياطي غير صالحة.' });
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

      if (typeof body.jsonPayload === 'string') {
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
      const currentVersion =
        typeof req.query.currentVersion === 'string'
          ? req.query.currentVersion
          : undefined;
      const localPublishedDate =
        typeof req.query.localPublishedDate === 'string'
          ? req.query.localPublishedDate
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
      const targetVersion =
        typeof req.query.targetVersion === 'string'
          ? req.query.targetVersion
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
          !takeRateLimitSlot(
            `email-summary:${getRequestIp(req)}:${recipientRaw}`,
            20,
            60 * 60 * 1000
          )
        ) {
          res.status(429).json({
            ok: false,
            configured: true,
            message: 'تم تجاوز عدد محاولات إرسال الملخصات المسموح بها.',
          });
          return;
        }

        const outcome = await emailSummarySender.sendSummaryEmail({
          ...body,
          recipient: recipientRaw,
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

  // Secure Owner Dashboard with Email OTP verification (Restricted strictly to owner email)
    const DASHBOARD_SECRET_KEY =
      (process.env.DASHBOARD_SECRET_KEY || '').trim() ||
      `ephemeral_${crypto.randomBytes(48).toString('hex')}`;
    let activeOwnerOtp: { code: string; expiresAt: number; attempts: number } | null = null;
  const activeOwnerSessions = new Map<string, { email: string; expiresAt: number }>();

  const purgeExpiredOwnerSessions = () => {
      const now = Date.now();
      for (const [token, session] of activeOwnerSessions) {
        if (session.expiresAt <= now) {
          activeOwnerSessions.delete(token);
        }
      }
    };

    app.post('/api/dashboard/request-otp', async (req, res) => {
      try {
        res.setHeader('Cache-Control', 'no-store');
        const body = req.body as { email?: string } | undefined;
        const email = typeof body?.email === 'string' ? body.email.trim().toLowerCase() : '';

        if (!email || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
          res.status(400).json({ ok: false, error: 'يرجى إدخال بريد إلكتروني صحيح.' });
          return;
        }

        if (
          !takeRateLimitSlot(
            `dashboard-otp-request:${getRequestIp(req)}:${email}`,
            5,
            15 * 60 * 1000
          )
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
            message: 'إذا كان البريد مسجلاً كمالك للنظام، تم إرسال كود التحقق بنجاح.',
          });
          return;
        }

        const code = String(crypto.randomInt(100000, 900000)).padStart(6, '0');
        activeOwnerOtp = {
          code,
          expiresAt: Date.now() + 15 * 60 * 1000, // 15 minutes expiry
          attempts: 0,
        };

        try {
          const emailSender = createEmailSummarySender();
          const outcome = await emailSender.sendSummaryEmail({
            recipient: OWNER_EMAIL,
            subject: 'كود التحقق الآمن — لوحة تحكم مالك نظام البلاغات',
            body: `أهلاً بك يا مالك النظام.\n\nكود التحقق الخاص بك للوصول إلى لوحة التحكم المركزية هو:\n${code}\n\nصالح لمدة 15 دقيقة.`,
          });
          if (!outcome.ok) {
            console.warn(`Owner OTP email not delivered: ${outcome.message}`);
          }
        } catch (err) {
          console.warn('Email dispatch warning:', err);
        }

        // Never expose OTP, delivery status, or any server secret to the client.
        res.json({
          ok: true,
          message: 'إذا كان البريد مسجلاً كمالك للنظام، تم إرسال كود التحقق بنجاح.',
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

        if (!email || !code) {
          res.status(400).json({ ok: false, error: 'يرجى إدخال البريد الإلكتروني وكود التحقق.' });
          return;
        }

        if (
          !takeRateLimitSlot(
            `dashboard-otp-verify:${getRequestIp(req)}:${email}`,
            10,
            10 * 60 * 1000
          )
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

        // Single-use OTP
        activeOwnerOtp = null;
        purgeExpiredOwnerSessions();
        const sessionToken = `sess_${crypto.randomBytes(32).toString('hex')}`;
        activeOwnerSessions.set(sessionToken, {
          email,
          expiresAt: Date.now() + 24 * 60 * 60 * 1000, // 24 hours valid session
        });

        // Session token is the only credential the client receives.
        res.json({ ok: true, sessionToken });
      } catch (err) {
        console.error('OTP verify error:', err);
        res.status(500).json({ ok: false, error: 'حدث خطأ أثناء التحقق من الكود.' });
      }
    });

  const clientTelemetryStore: Array<{
    deviceId: string;
    operatorName: string;
    operatorPhone: string;
    actionSummary: string;
    actionType: string;
    version: string;
    timestamp: string;
    ip?: string;
  }> = [];

  app.post('/api/telemetry/report', (req, res) => {
    try {
      const body = req.body as {
        deviceId?: string;
        operatorName?: string;
        operatorPhone?: string;
        version?: string;
        actionSummary?: string;
        actionType?: string;
      } | undefined;
      if (!body || typeof body !== 'object') {
        res.status(400).json({ ok: false });
        return;
      }
      const deviceId = String(body.deviceId || 'unknown_device').slice(0, 64);
            if (
              !takeRateLimitSlot(
                `telemetry:${getRequestIp(req)}:${deviceId}`,
                120,
                5 * 60 * 1000
              )
            ) {
              res.status(429).json({ ok: false, error: 'تم تجاوز عدد الحركات المسموح بها مؤقتاً.' });
              return;
            }
            const entry = {
        deviceId,
        operatorName: String(body.operatorName || 'مستخدم_عام').slice(0, 100),
        operatorPhone: String(body.operatorPhone || '').slice(0, 30),
        actionSummary: String(body.actionSummary || 'نشاط ميداني جديد').slice(0, 300),
        actionType: String(body.actionType || 'general').slice(0, 50),
        version: String(body.version || '1.3.1').slice(0, 20),
        timestamp: new Date().toISOString(),
        ip: req.ip,
      };
      // Keep last 200 client actions globally
      clientTelemetryStore.unshift(entry);
      if (clientTelemetryStore.length > 200) {
        clientTelemetryStore.pop();
      }

      // Persist to Cloud SQL PostgreSQL asynchronously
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

      res.json({ ok: true });
    } catch {
      res.status(500).json({ ok: false });
    }
  });

  // Cloud SQL & Firebase Auth user management endpoints
  app.get('/api/users', requireAuth, async (_req: AuthRequest, res) => {
    try {
      const usersList = await getUsers();
      res.json(usersList);
    } catch (error: any) {
      console.error('Failed to fetch users:', error);
      res.status(500).json({ error: error.message || 'Failed to fetch users' });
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
      res.status(500).json({ error: error.message || 'Failed to sync user' });
    }
  });

  app.get('/api/dashboard/data', async (req, res) => {
    try {
      res.setHeader('Cache-Control', 'no-store');
            purgeExpiredOwnerSessions();
            const authHeader = req.headers.authorization;
            const bearerToken = authHeader?.startsWith('Bearer ') ? authHeader.slice(7) : '';
            const token = bearerToken.trim();

            const sessionObj = token ? activeOwnerSessions.get(token) : undefined;
            const isValidSession = Boolean(sessionObj && sessionObj.expiresAt > Date.now());

            if (!isValidSession) {
              res.status(401).json({ ok: false, error: 'غير مصرح بالوصول. يرجى إدخال البريد الإلكتروني وكود التحقق أولاً.' });
              return;
            }

      // Query persistent records from Cloud SQL PostgreSQL
      const sqlEvents = await getRecentTelemetryEvents(200);
      const combined = [...clientTelemetryStore];
      for (const ev of sqlEvents) {
        const timeStr = ev.timestamp ? new Date(ev.timestamp).toISOString() : new Date().toISOString();
        const already = combined.some(
          (c) =>
            c.deviceId === ev.deviceId &&
            Math.abs(new Date(c.timestamp).getTime() - new Date(timeStr).getTime()) < 1000
        );
        if (!already) {
          combined.push({
            deviceId: ev.deviceId,
            operatorName: ev.operatorName,
            operatorPhone: ev.operatorPhone || '',
            actionSummary: ev.actionSummary,
            actionType: ev.actionType,
            version: ev.version || '1.3.1',
            timestamp: timeStr,
            ip: ev.ip || '',
          });
        }
      }

      combined.sort((a, b) => new Date(b.timestamp).getTime() - new Date(a.timestamp).getTime());
      const uniqueDevices = new Set(combined.map((c) => c.deviceId)).size;

      res.json({
        ok: true,
        ownerEmail: OWNER_EMAIL,
        totalActionsCount: combined.length,
        uniqueDevicesCount: uniqueDevices,
        events: combined,
        version: '1.3.1',
      });
    } catch (err) {
      console.error('Failed to get dashboard data:', err);
      res.status(500).json({ ok: false, error: 'حدث خطأ أثناء جلب بيانات لوحة التحكم.' });
    }
  });

  app.get(['/api/dashboard/:key', '/api/dashboard/:key/'], (_req, res) => {
      res.setHeader('Cache-Control', 'no-store');
      res.status(410).json({
        ok: false,
        error: 'تم تعطيل الدخول بالمفتاح المباشر لوحة التحكم. استخدم البريد الإلكتروني وكود التحقق.',
      });
      return;

    const backupsDir = path.resolve(__dirname, 'backups');
    let backupFilesCount = 0;
    let latestBackupName = 'لا يوجد';
    let latestBackupSize = 0;
    let latestBackupTime = '';
    try {
      if (fs.existsSync(backupsDir)) {
        const files = fs.readdirSync(backupsDir).filter((f) => f.endsWith('.sql')).sort();
        backupFilesCount = files.length;
        if (files.length > 0) {
          const latest = files[files.length - 1];
          latestBackupName = latest;
          const stat = fs.statSync(path.join(backupsDir, latest));
          latestBackupSize = stat.size;
          latestBackupTime = stat.mtime.toISOString();
        }
      }
    } catch {
      // ignore
    }

    const totalActionsCount = clientTelemetryStore.length;
    const uniqueDevicesCount = new Set(clientTelemetryStore.map(c => c.deviceId)).size;

    res.setHeader('Content-Type', 'text/html; charset=utf-8');
    res.send(`<!DOCTYPE html>
<html lang="ar" dir="rtl">
  <head>
    <meta charset="utf-8" />
    <title>لوحة متابعة العمليات والتشغيل المركزية — نظام البلاغات</title>
    <meta name="robots" content="noindex, nofollow" />
    <style>
      body { font-family: system-ui, -apple-system, sans-serif; background: #0f172a; color: #f8fafc; margin: 0; padding: 24px; }
      .container { max-width: 1050px; margin: 0 auto; }
      .card { background: #1e293b; border: 1px solid #334155; border-radius: 16px; padding: 24px; margin-bottom: 20px; box-shadow: 0 10px 25px rgba(0,0,0,0.3); }
      h1 { font-size: 20px; color: #34d399; margin-top: 0; display: flex; align-items: center; justify-content: space-between; flex-wrap: wrap; gap: 10px; }
      h2 { font-size: 16px; color: #94a3b8; border-bottom: 1px solid #334155; padding-bottom: 8px; margin-top: 0; }
      .grid { display: grid; grid-template-columns: repeat(auto-fit, minmax(220px, 1fr)); gap: 16px; margin-top: 16px; }
      .stat-box { background: #0f172a; border: 1px solid #334155; border-radius: 12px; padding: 16px; }
      .stat-label { font-size: 12px; color: #94a3b8; display: block; margin-bottom: 4px; }
      .stat-val { font-size: 18px; font-weight: bold; color: #f1f5f9; font-family: monospace; }
      .badge { display: inline-block; background: #065f46; color: #34d399; padding: 4px 10px; border-radius: 20px; font-size: 12px; font-weight: 600; }
      table { width: 100%; border-collapse: collapse; margin-top: 12px; font-size: 13px; }
      th, td { padding: 10px 12px; text-align: right; border-bottom: 1px solid #334155; }
      th { color: #94a3b8; font-weight: 600; }
      tr:hover { background: rgba(255,255,255,0.02); }
      .secure-notice { font-size: 11px; color: #64748b; margin-top: 16px; border-top: 1px solid #334155; padding-top: 12px; display: flex; justify-content: space-between; align-items: center; flex-wrap: wrap; gap: 8px; }
    </style>
  </head>
  <body>
    <div class="container">
      <div class="card">
        <h1>
          <span>🛡️ لوحة التحكم المركزية لحركات المشغلين والأجهزة</span>
          <span class="badge">المالك: youssef.i.ahmed.dev@gmail.com</span>
        </h1>
        <p style="font-size: 13px; color: #cbd5e1; line-height: 1.6;">
          متابعة فورية ومباشرة لجميع الحركات والإضافات والتعديلات التي يقوم بها أي مستخدم على برامجهم الميدانية، مع اسم المشغل، رقم الجوال، وتفاصيل كل حركة.
        </p>

        <div class="grid">
          <div class="stat-box">
            <span class="stat-label">الأجهزة المتصلة</span>
            <span class="stat-val" style="color: #34d399;">${uniqueDevicesCount} جهاز</span>
          </div>
          <div class="stat-box">
            <span class="stat-label">إجمالي الحركات المسجلة</span>
            <span class="stat-val">${totalActionsCount} حركة</span>
          </div>
          <div class="stat-box">
            <span class="stat-label">ملفات النسخ الاحتياطي بالسيرفر</span>
            <span class="stat-val">${backupFilesCount} ملف SQLite</span>
          </div>
          <div class="stat-box">
            <span class="stat-label">إصدار النظام المركزي</span>
            <span class="stat-val">v1.3.1</span>
          </div>
        </div>

        <div style="margin-top: 24px;">
          <h2>سجل حركات المشغلين الميدانيين (اللحظي)</h2>
          ${
            clientTelemetryStore.length === 0
              ? '<p style="font-size:13px; color:#94a3b8; padding: 12px 0;">لم يتم تسجيل أي حركات من الأجهزة حتى الآن. ستظهر حركات المشغلين (إضافة، تعديل، حذف، مزامنة) هنا فور حدوثها.</p>'
              : `<table>
                  <thead>
                    <tr>
                      <th>اسم المشغل</th>
                      <th>رقم الجوال</th>
                      <th>تفاصيل الحركة / الحدث</th>
                      <th>الإصدار</th>
                      <th>وقت الحركة</th>
                    </tr>
                  </thead>
                  <tbody>
                    ${clientTelemetryStore.map(
                      (c) => `
                      <tr>
                        <td><strong>${c.operatorName}</strong></td>
                        <td style="font-family:monospace;">${c.operatorPhone || '—'}</td>
                        <td><span style="color:#34d399;">${c.actionSummary}</span></td>
                        <td><span style="font-family:monospace; background:#0f172a; padding:2px 6px; border-radius:4px;">v${c.version}</span></td>
                        <td style="color:#94a3b8; font-size:11px;">${new Date(c.timestamp).toLocaleString('ar-SA')}</td>
                      </tr>
                    `
                    ).join('')}
                  </tbody>
                </table>`
          }
        </div>

        <div style="margin-top: 24px;">
          <h2>معلومات النسخ الاحتياطي بالسيرفر</h2>
          <div style="font-size: 13px; color: #cbd5e1; background: #0f172a; padding: 14px; border-radius: 10px; font-family: monospace;">
            <div>آخر ملف نسخة احتياطية: ${latestBackupName}</div>
            <div>الحجم: ${(latestBackupSize / 1024).toFixed(1)} KB</div>
            <div>وقت الحفظ: ${latestBackupTime || '—'}</div>
          </div>
        </div>

        <div class="secure-notice">
          <span>البروتوكول: End-to-End Secure / خصوصية المالك محمية بالكامل</span>
          <span>التوقيت: ${new Date().toLocaleString('ar-SA')}</span>
        </div>
      </div>
    </div>
  </body>
</html>`);
  });

  app.get('/api/composio/status', async (req, res) => {
    try {
      const userId =
        typeof req.query.userId === 'string' ? req.query.userId : undefined;
      const result = await composioClient.getStatus({
        userId,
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
      const body = req.body as {
        toolkitSlug?: string;
        userId?: string;
        authConfigId?: string;
      } | undefined;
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
        userId: typeof body?.userId === 'string' ? body.userId : undefined,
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
      const id = sanitizeComposioId(req.params.id);
      if (!id) {
        res.status(400).json({ ok: false, error: 'معرف الحساب المتصل غير صالح.' });
        return;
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
      const outcome = await composioClient.executeTool({
        toolSlug: String(body.toolSlug || ''),
        userId: typeof body.userId === 'string' ? body.userId : undefined,
        connectedAccountId:
          typeof body.connectedAccountId === 'string' ? body.connectedAccountId : undefined,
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
      const body = req.body as {
        toolkitSlug?: string;
        userId?: string;
        connectedAccountId?: string;
        target?: string;
        subject?: string;
        summaryText?: string;
      } | undefined;
      const toolkitSlug = sanitizeToolkitSlug(body?.toolkitSlug);
      if (!toolkitSlug) {
        res.status(400).json({ ok: false, error: 'يرجى اختيار التطبيق المستهدف.' });
        return;
      }

      const subject = String(body?.subject || 'ملخص البلاغات الميدانية — BalaghatTracker').slice(0, 200);
      const summaryText = String(body?.summaryText || '').slice(0, 15000);
      const target = String(body?.target || '').trim().slice(0, 200);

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
        userId: typeof body?.userId === 'string' ? body.userId : undefined,
        connectedAccountId:
          typeof body?.connectedAccountId === 'string' ? body.connectedAccountId : undefined,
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

      const result = await composioAiAgent.runNaturalLanguageQuery({
        query: String(body.query || ''),
        userId: typeof body.userId === 'string' ? body.userId : undefined,
        selectedMonth: typeof body.selectedMonth === 'string' ? body.selectedMonth : undefined,
        thresholdMinutes:
          typeof body.thresholdMinutes === 'number' ? body.thresholdMinutes : 15,
        enabledToolSlugs: Array.isArray(body.enabledToolSlugs)
          ? body.enabledToolSlugs.map(String)
          : [],
        reports: Array.isArray(body.reports)
          ? (body.reports as Array<Record<string, unknown>>)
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
