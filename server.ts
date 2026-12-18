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
import { createEmailSummarySender } from './server/emailSummary.js';
import {
  createComposioClient,
  sanitizeComposioId,
  sanitizeToolkitSlug,
} from './server/composioClient.js';
import { createComposioAiAgent } from './server/composioAiAgent.js';
import {
  buildContentSecurityPolicy,
  createOwnerSessionStore,
  createRateLimiter,
  extractBearerToken,
  hasValidCsrfGuard,
  isLoopbackSocketRequest,
  isStrictSixDigitOtp,
  issueOperatorSessionToken,
  parseCookieValue,
  sanitizeAttachmentFilename,
  sanitizePhoneField,
  sanitizeTextField,
  verifyOperatorSessionToken,
} from './server/securityUtils.js';
import {
  createBannedUsersStore,
  createTelemetryStore,
  createUserWorkspacesStore,
  createUserApprovalStore,
  createUserRegistrationStore,
  hashDeviceSecret,
  hashOperatorPassword,
  verifyOperatorPasswordHash,
  isValidOperatorPassword,
  OPERATOR_PASSWORD_MIN_LENGTH,
  toPublicTelemetryEvent,
} from './server/telemetryStore.js';
import {
  createTemplatesStore,
  toPublicSharedTemplate,
} from './server/templatesStore.js';
import {
  createSocialStore,
  isDefaultWelcomePost,
  normalizeCanonicalPhoneDigits,
  resolveCanonicalUserKey,
  sanitizePostVideo,
  toPublicPost,
  type PublicPost,
} from './server/socialStore.js';
import { createWhatsAppSettingsStore } from './server/whatsappAlerts.js';
import {
  buildDailySummaryExcel,
  buildFullMonthExcel,
  isDailyExportDue,
  isMonthlyExportDue,
  previousMonthYear,
  previousDayIso,
  riyadhParts,
} from './server/dailyWhatsAppExport.js';
import {
  parseWhatsAppMessage,
  parsedToReportRecord,
  stripRegisterCommand,
} from './src/utils/whatsappImport.js';
import {
  createWhatsAppImportStore,
  extractWhatsAppWebhookMessages,
} from './server/whatsappImportStore.js';
import {
  buildFlowmeterWorkspaceRecord,
  findDuplicateFlowmeterRecord,
  flowmeterCommandHelpText,
  isFlowmeterCommand,
  isReportCommand,
  parseFlowmeterCommand,
  FLOWMETER_MONTHLY_TEMPLATE_ID,
  looksLikeReportMessage,
} from './server/whatsappCommands.js';
import {
  isTelegramConfigured,
  parseTelegramUpdate,
  sendTelegramDocument,
  sendTelegramMessage,
  telegramEnv,
  verifyTelegramWebhookSecret,
} from './server/telegramChannel.js';
import {
  createMediaStore,
  parseByteRange,
  toPublicMediaMeta,
  MAX_MEDIA_PER_POST_BYTES,
  MAX_MEDIA_RENDITION_BYTES,
} from './server/mediaStore.js';
import { createPostgresSocialAdapter } from './server/socialDurableStore.js';
import {
  decryptAutomationSecret,
  encryptAutomationSecret,
  generateWebhookSecret,
} from './server/automationSecrets.js';
import {
  buildFullBackupEnvelope,
  parseFullBackupEnvelope,
} from './server/fullBackup.js';
import {
  atomicWriteJsonSync,
  atomicWriteTextSync,
  createCloudBackupManager,
  readJsonWithBackupFallback,
  resolveServerDataDir,
} from './server/persistentJsonStore.js';
import {
  getOptionalIntegrationsStatus,
  resolveServerEnvConfig,
} from './server/envConfig.js';
import { extractFlowmeterReadingFromImageServer } from './server/flowmeterVision.js';
import { extractMeterFromImageServer } from './server/meterVision.js';
import { createTemplateWithAiServer } from './server/aiTemplate.js';
import { aiMapColumns, aiSummarize, testAiVisionKeys } from './server/aiAssist.js';
import {
  AI_VISION_PROVIDERS,
  isAiVisionProvider,
  type AiVisionKeyEntry,
} from './server/aiVisionProviders.js';
import { createSecurityMonitor, isBanExemptPath } from './server/securityMonitor.js';
import { collectPythonFiles } from './server/pythonAppFiles.js';
import {
  getCustomProfanityRules,
  getScopedProfanityRules,
  setCustomProfanityRules,
  setScopedProfanityRules,
  type ScopedProfanityRulesConfig,
} from './src/utils/profanityFilter.ts';
import { requireAuth, type AuthRequest } from './src/middleware/auth.ts';
import { adminAuth } from './src/lib/firebase-admin.ts';
import { getUsers, getOrCreateUser } from './src/db/users.ts';
import {
  recordTelemetryEvent,
  getRecentTelemetryEvents,
  updateTelemetryEventById,
  deleteTelemetryEventById,
} from './src/db/telemetry.ts';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const PYTHON_APP_DIR = path.resolve(__dirname, 'python_app');
const OWNER_EMAIL = 'youssef.i.ahmed.dev@gmail.com';
const APP_VERSION = '2.0.84';
const OWNER_SESSION_COOKIE_NAME = 'balaghat_owner_sess';
const OWNER_SESSION_MAX_AGE_SECONDS = 365 * 24 * 60 * 60;

async function startServer() {
  const serverEnv = resolveServerEnvConfig(process.env, OWNER_EMAIL);
  const app = express();

  app.disable('x-powered-by');
  // Single-hop proxy trust prevents client-spoofed X-Forwarded-For bypasses
  app.set('trust proxy', 1);

  const rateLimiter = createRateLimiter(10_000);
  const takeRateLimitSlot = (key: string, maxAttempts: number, windowMs: number): boolean =>
    rateLimiter.takeSlot(key, maxAttempts, windowMs);

  const getRequestIp = (req: express.Request): string => {
    const candidate = (req.ip || req.socket?.remoteAddress || 'unknown').trim();
    return candidate || 'unknown';
  };

  // Dashboard protection program: watches API responses for attack
  // patterns (failed-login bursts, path scanning, flooding, spoofed
  // webhooks) and reports a threat level to the owner dashboard.
  const defaultSessionTtlMs =
    serverEnv.dashboardSessionTtlDays > 0
      ? serverEnv.dashboardSessionTtlDays * 86_400_000
      : 0;
  const serverDataDir = resolveServerDataDir(process.env, path.resolve(__dirname, '.data'));
  const ownerSessionStore = createOwnerSessionStore({
    persistFilePath: path.join(serverDataDir, 'owner-sessions.json'),
    maxSessions: 50,
    ttlMs: defaultSessionTtlMs,
    signingSecret: serverEnv.dashboardSigningSecret,
  });
  // Authenticated owner session (bearer or cookie): never banned,
  // never counted as an attack, and self-heals a ban on his IP.
  const hasOwnerSession = (req: express.Request): boolean => {
    const bearer = extractBearerToken(req.headers.authorization);
    const token = bearer || parseCookieValue(req.headers.cookie, OWNER_SESSION_COOKIE_NAME);
    if (!token) return false;
    try {
      return Boolean(ownerSessionStore.getSession(token)?.isOwner);
    } catch {
      return false;
    }
  };

  const securityMonitor = createSecurityMonitor();
  app.use((req, res, next) => {
    // Full-access IP ban for attackers — but the owner dashboard
    // (page + all /api/dashboard/*, still behind owner auth) and any
    // request carrying a valid owner session are exempt FOREVER.
    // Youssef bans attackers, never himself (2026-12-18: /dashboard
    // answered ip_banned to the owner).
    const ownerSession = hasOwnerSession(req);
    if (ownerSession) securityMonitor.unbanIp(getRequestIp(req));
    const banExempt = ownerSession || isBanExemptPath(req.path);
    if (!banExempt && securityMonitor.isBannedIp(getRequestIp(req))) {
      res.status(403).json({ ok: false, code: 'ip_banned', error: 'تم حظر هذا العنوان بسبب محاولات هجوم متكررة.' });
      return;
    }
    if (req.path.startsWith('/api') && !ownerSession) {
      res.on('finish', () => {
        securityMonitor.record({
          method: req.method,
          path: req.path,
          status: res.statusCode,
          ip: getRequestIp(req),
          headers: req.headers,
        });
      });
    }
    next();
  });

  const getRequestOrigin = (req: express.Request): string => {
    const origin = req.headers.origin;
    if (Array.isArray(origin)) return origin[0] || '';
    return origin || '';
  };

  const staticAllowedOrigins = new Set<string>([
    ...serverEnv.allowedOrigins,
    'http://localhost:3000',
    'https://localhost:3000',
    'http://127.0.0.1:3000',
    'https://127.0.0.1:3000',
    'http://localhost:5173',
    'http://127.0.0.1:5173',
    'https://localhost',
    'http://localhost',
    'capacitor://localhost',
    'ionic://localhost',
    'app://.',
    'file://',
  ]);

  const isAllowedOrigin = (origin: string, req: express.Request): boolean => {
    if (!origin || origin === 'null') return false;
    if (staticAllowedOrigins.has(origin)) return true;
    if (serverEnv.appUrl && origin === serverEnv.appUrl) return true;
    try {
      const parsed = new URL(origin);
      if (
        (parsed.protocol === 'http:' || parsed.protocol === 'https:') &&
        ['localhost', '127.0.0.1', '::1', '[::1]'].includes(parsed.hostname)
      ) {
        return true;
      }
      if (
        (parsed.protocol === 'capacitor:' || parsed.protocol === 'ionic:') &&
        parsed.hostname === 'localhost'
      ) {
        return true;
      }
    } catch {
      return false;
    }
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
    if (rawHost && (rawHost.endsWith('.run.app') || rawHost.startsWith('localhost'))) {
      return origin === `${rawProto || 'https'}://${rawHost}`;
    }
    return false;
  };

  const isLoopbackRequest = (req: express.Request): boolean => {
    return isLoopbackSocketRequest({
      remoteAddress: req.socket?.remoteAddress,
      xForwardedFor: req.headers['x-forwarded-for'],
      xForwardedHost: req.headers['x-forwarded-host'],
      forwarded: req.headers.forwarded,
    });
  };

  const serverCspHeader = buildContentSecurityPolicy({
    isProduction: serverEnv.isProduction,
  });

  app.use((req, res, next) => {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    if (serverEnv.isProduction) {
      res.setHeader('Strict-Transport-Security', 'max-age=31536000; includeSubDomains');
    }
    res.setHeader('Referrer-Policy', 'no-referrer');
    res.setHeader('Content-Security-Policy', serverCspHeader);
    if (req.path.startsWith('/api')) {
      res.setHeader('X-Frame-Options', 'DENY');
    }
    // cross-origin ensures packaged Electron .exe, Android APK, and external web builds never hit CORS/CORP blocks
    res.setHeader('Cross-Origin-Resource-Policy', 'cross-origin');
    res.setHeader('X-DNS-Prefetch-Control', 'off');
    res.setHeader('Vary', 'Origin');

    const origin = getRequestOrigin(req);
    if (!origin || origin === 'null') {
      // Chromium rejects `Access-Control-Allow-Origin: *` combined with `Access-Control-Allow-Credentials: true`
      res.setHeader('Access-Control-Allow-Origin', '*');
      res.setHeader('Access-Control-Allow-Methods', 'GET, POST, PUT, PATCH, DELETE, OPTIONS');
      res.setHeader(
        'Access-Control-Allow-Headers',
        'Content-Type, Authorization, X-Requested-With, X-Device-Id, X-Device-Secret, X-Operator-Token, Cache-Control'
      );
      res.setHeader('Access-Control-Max-Age', '600');
    } else if (isAllowedOrigin(origin, req)) {
      res.setHeader('Access-Control-Allow-Origin', origin);
      res.setHeader('Access-Control-Allow-Credentials', 'true');
      res.setHeader('Access-Control-Allow-Methods', 'GET, POST, PUT, PATCH, DELETE, OPTIONS');
      res.setHeader(
        'Access-Control-Allow-Headers',
        'Content-Type, Authorization, X-Requested-With, X-Device-Id, X-Device-Secret, X-Operator-Token, Cache-Control'
      );
      res.setHeader('Access-Control-Max-Age', '600');
    }

    if (req.method === 'OPTIONS') {
      return res.sendStatus(204);
    }
    next();
  });

  const PAYLOAD_LIMIT_ROUTES: Array<{ prefix: string; limit: string }> = [
    { prefix: '/api/telemetry/snapshot', limit: '25mb' },
    { prefix: '/api/auto-backup', limit: '25mb' },
    { prefix: '/api/dashboard/full-backup', limit: '25mb' },
    { prefix: '/api/users/sync', limit: '10mb' },
    { prefix: '/api/composio/sync-reports', limit: '10mb' },
    { prefix: '/api/flowmeter/extract-reading', limit: '12mb' },
    { prefix: '/api/posts', limit: '2mb' },
    { prefix: '/api/profile', limit: '1mb' },
    { prefix: '/api/workspace/restore', limit: '1mb' },
  ];
  const parserByLimit = new Map<string, ReturnType<typeof express.json>>();
  const parserForLimit = (limit: string) => {
    let parser = parserByLimit.get(limit);
    if (!parser) {
      parser = express.json({ limit });
      parserByLimit.set(limit, parser);
    }
    return parser;
  };
  const standardJsonParser = parserForLimit('1mb');

  app.use((req, res, next) => {
    const reqPath = (req.path || '').toLowerCase();
    // Binary video upload + WhatsApp webhook (raw body for HMAC signature).
    if (
      req.method === 'POST' &&
      (reqPath === '/api/posts/media' || reqPath === '/api/whatsapp/webhook')
    ) {
      next();
      return;
    }
    const matched = PAYLOAD_LIMIT_ROUTES.find(
      (route) => reqPath === route.prefix || reqPath.startsWith(`${route.prefix}/`)
    );
    const parser = matched ? parserForLimit(matched.limit) : standardJsonParser;
    parser(req, res, (err: unknown) => {
      if (err) {
        const status =
          typeof (err as { status?: unknown }).status === 'number'
            ? (err as { status: number }).status
            : 400;
        if (status === 413 || (err as { type?: unknown }).type === 'entity.too.large') {
          res.status(413).json({
            ok: false,
            error: 'حجم البيانات المرسلة يتجاوز الحد المسموح لهذا المسار.',
          });
          return;
        }
        res.status(400).json({
          ok: false,
          error: 'صيغة JSON المرسلة غير صالحة.',
        });
        return;
      }
      next();
    });
  });

  // One durable adapter (free Neon/Postgres via DATABASE_URL) for
  // community + approvals + bans + telemetry events + user workspaces
  // (synced reports): without it data is forgotten on every Cloud Run
  // republish because the JSON files live in ephemeral /tmp.
  const socialDurableAdapter = createPostgresSocialAdapter();
  const bigDataDurableAdapter = socialDurableAdapter
    ? {
        loadCollection: (collection: string) =>
          socialDurableAdapter.loadCollection!(
            collection as 'telemetryEvents' | 'userWorkspaces'
          ),
        // Forward the version check too, or the 15s refresh timer would
        // keep re-downloading these two big payloads in full (Neon egress).
        loadCollectionIfChanged: (
          collection: string,
          knownVersion: string | null | undefined
        ) =>
          socialDurableAdapter.loadCollectionIfChanged!(
            collection as 'telemetryEvents' | 'userWorkspaces',
            knownVersion
          ),
        save: (collection: string, data: unknown) =>
          socialDurableAdapter.save(
            collection as 'telemetryEvents' | 'userWorkspaces',
            data
          ),
      }
    : undefined;
  const telemetryStore = createTelemetryStore({
    persistFilePath: path.join(serverDataDir, 'telemetry-events.json'),
    ...(bigDataDurableAdapter ? { durableAdapter: bigDataDurableAdapter } : {}),
  });
  const userWorkspacesStore = createUserWorkspacesStore({
    persistFilePath: path.join(serverDataDir, 'user-workspaces.json'),
    ...(bigDataDurableAdapter ? { durableAdapter: bigDataDurableAdapter } : {}),
  });
  const approvalDurableAdapter = socialDurableAdapter
    ? {
        loadCollection: (collection: string) =>
          socialDurableAdapter.loadCollection!(
            collection as
              | 'userApprovals'
              | 'bannedUsers'
              | 'templates'
              | 'registeredUsers'
              | 'joinRequests'
          ),
        loadCollectionIfChanged: (
          collection: string,
          knownVersion: string | null | undefined
        ) =>
          socialDurableAdapter.loadCollectionIfChanged!(
            collection as
              | 'userApprovals'
              | 'bannedUsers'
              | 'templates'
              | 'registeredUsers'
              | 'joinRequests',
            knownVersion
          ),
        save: (collection: string, data: unknown) =>
          socialDurableAdapter.save(
            collection as
              | 'userApprovals'
              | 'bannedUsers'
              | 'templates'
              | 'registeredUsers'
              | 'joinRequests',
            data
          ),
      }
    : undefined;
  const bannedUsersStore = createBannedUsersStore({
    persistFilePath: path.join(serverDataDir, 'banned-users.json'),
    ...(approvalDurableAdapter ? { durableAdapter: approvalDurableAdapter } : {}),
  });
  const userApprovalStore = createUserApprovalStore({
    persistFilePath: path.join(serverDataDir, 'user-approvals.json'),
    ...(approvalDurableAdapter ? { durableAdapter: approvalDurableAdapter } : {}),
  });
  const userRegistrationStore = createUserRegistrationStore({
    persistFilePath: path.join(serverDataDir, 'registered-users.json'),
    ...(approvalDurableAdapter ? { durableAdapter: approvalDurableAdapter } : {}),
  });
  const templatesStore = createTemplatesStore({
    persistFilePath: path.join(serverDataDir, 'templates.json'),
    ...(approvalDurableAdapter ? { durableAdapter: approvalDurableAdapter } : {}),
  });
  const socialStore = createSocialStore({
    profilesFilePath: path.join(serverDataDir, 'social-profiles.json'),
    postsFilePath: path.join(serverDataDir, 'social-posts.json'),
    chatsFilePath: path.join(serverDataDir, 'social-chats.json'),
    commentsFilePath: path.join(serverDataDir, 'social-comments.json'),
    tombstonesFilePath: path.join(serverDataDir, 'social-tombstones.json'),
    ...(socialDurableAdapter ? { durableAdapter: socialDurableAdapter } : {}),
  });
  if (socialDurableAdapter) {
    try {
      await userApprovalStore.initDurable();
      await bannedUsersStore.initDurable();
      await userRegistrationStore.initDurable();
      await templatesStore.initDurable();
      await socialStore.initDurable();
      await telemetryStore.initDurable();
      await userWorkspacesStore.initDurable();
      console.log('Community store: durable Postgres storage active (survives deploys/restarts).');
    } catch (err) {
      console.error(
        'Community store: Postgres configured but unreachable; serving local cache only until it recovers.',
        err instanceof Error ? err.message : err
      );
    }
  } else if (process.env.K_SERVICE) {
    console.warn(
      'Community store: no SQL database configured on Cloud Run; posts/messages AND user approvals/bans live in the ephemeral container filesystem and WILL be lost on deploy/restart (approved users will be forgotten and their session tokens rejected). Set DATABASE_URL (free Neon/Supabase Postgres) or SQL_HOST/SQL_USER/SQL_PASSWORD/SQL_DB_NAME (Cloud SQL), or mount a persistent volume at DATA_DIR.'
    );
  }
  socialStore.ensureWelcomePost();
  // Ban/unban state must converge across Cloud Run instances: a stale
  // instance otherwise keeps enforcing a lifted ban (and can save it back
  // over the unban). Unban tombstones make the merge newest-wins.
  if (socialDurableAdapter) {
    const banRefreshTimer = setInterval(() => {
      void bannedUsersStore.refreshFromDurable(true).catch(() => undefined);
      void telemetryStore.refreshFromDurable().catch(() => undefined);
      void userWorkspacesStore.refreshFromDurable().catch(() => undefined);
      void userApprovalStore.refreshFromDurable().catch(() => undefined);
    }, 15000);
    banRefreshTimer.unref?.();
  }
  const mediaStore = createMediaStore({
    filePath: path.join(serverDataDir, 'social-media.json'),
    durableAdapter: socialDurableAdapter,
  });
  void mediaStore.refreshFromDurable(true).catch(() => undefined);
  const whatsAppImportStore = createWhatsAppImportStore({
    filePath: path.join(serverDataDir, 'whatsapp-imports.json'),
    durableAdapter: socialDurableAdapter,
  });
  void whatsAppImportStore.refreshFromDurable(true).catch(() => undefined);
  const whatsAppWebhookConfigured = Boolean(
    process.env.WHATSAPP_WEBHOOK_VERIFY_TOKEN || process.env.WHATSAPP_APP_SECRET
  );
  const whatsAppSettingsStore = createWhatsAppSettingsStore({
    filePath: path.join(serverDataDir, 'whatsapp-settings.json'),
    durableAdapter: socialDurableAdapter,
  });
  void whatsAppSettingsStore.refreshFromDurable().catch(() => undefined);

  // Free automation activation from the dashboard (v2.0.39): selected
  // daily-email recipient and Telegram chat/token live in the durable settings collection, so activation
  // survives updates/republishes without editing publish env vars.
  // Env vars remain a fallback for older deployments. Secrets are stored
  // encrypted (token) or hashed (device key) and never returned.
  const resolvedTelegramEnv = () => {
    const settings = whatsAppSettingsStore.get();
    const fromEnv = telegramEnv();
    return {
      botToken:
        decryptAutomationSecret(settings.telegramBotTokenEnc, serverEnv.dashboardSigningSecret) ||
        fromEnv.botToken,
      chatId: settings.telegramChatId || fromEnv.chatId,
      webhookSecret:
        decryptAutomationSecret(settings.telegramWebhookSecretEnc, serverEnv.dashboardSigningSecret) ||
        fromEnv.webhookSecret,
    };
  };
  // Owner-entered Gemini key (dashboard, AES-GCM ciphertext in durable
  // settings) wins over the publish-env GEMINI_API_KEY. The key value is
  // never returned to any client — only configured/source flags.
  const resolvedGeminiKey = (): string =>
    decryptAutomationSecret(
      whatsAppSettingsStore.get().geminiApiKeyEnc,
      serverEnv.dashboardSigningSecret
    ) ||
    (process.env.GEMINI_API_KEY || '').trim();
  // All owner-entered free AI vision keys (several per provider allowed),
  // in dashboard order, then legacy single Gemini key, then env keys.
  // Values never leave the server.
  const resolvedAiVisionKeys = (): AiVisionKeyEntry[] => {
    const settings = whatsAppSettingsStore.get();
    const out: AiVisionKeyEntry[] = [];
    for (const e of settings.aiApiKeys ?? []) {
      if (!e.enabled || !isAiVisionProvider(e.provider)) continue;
      const apiKey = decryptAutomationSecret(e.keyEnc, serverEnv.dashboardSigningSecret);
      if (apiKey) out.push({ id: e.id, provider: e.provider, apiKey, model: e.model, label: e.label });
    }
    const legacy = decryptAutomationSecret(
      settings.geminiApiKeyEnc,
      serverEnv.dashboardSigningSecret
    );
    if (legacy && !out.some((e) => e.apiKey === legacy)) {
      out.push({ id: 'legacy-gemini', provider: 'gemini', apiKey: legacy });
    }
    for (const [provider, meta] of Object.entries(AI_VISION_PROVIDERS)) {
      const apiKey = (process.env[meta.envKey] || '').trim();
      if (apiKey && !out.some((e) => e.apiKey === apiKey)) {
        out.push({ id: `env-${provider}`, provider: provider as AiVisionKeyEntry['provider'], apiKey });
      }
    }
    return out;
  };
  const publicAutomationSettings = () => {
    const settings = whatsAppSettingsStore.get();
    const { telegramBotTokenEnc, telegramWebhookSecretEnc, geminiApiKeyEnc, aiApiKeys, ...rest } =
      settings;
    return {
      ...rest,
      // Metadata only — key values/ciphertext are never returned.
      aiApiKeys: (aiApiKeys ?? []).map((e) => ({
        id: e.id,
        provider: e.provider,
        label: e.label ?? '',
        model: e.model ?? '',
        enabled: e.enabled,
        addedAt: e.addedAt ?? null,
        // Last 4 chars only so the owner can tell keys apart / delete
        // the right one; legacy entries derive it server-side.
        last4:
          e.last4 ||
          (decryptAutomationSecret(e.keyEnc, serverEnv.dashboardSigningSecret) || '').slice(-4) ||
          '',
        source: 'dashboard',
      })),
      aiVisionConfigured: resolvedAiVisionKeys().length > 0,
      geminiKeyConfigured: Boolean(resolvedGeminiKey()),
      geminiKeySource: decryptAutomationSecret(
        geminiApiKeyEnc,
        serverEnv.dashboardSigningSecret
      )
        ? 'dashboard'
        : (process.env.GEMINI_API_KEY || '').trim()
          ? 'env'
          : null,
      telegramTokenConfigured: Boolean(
        decryptAutomationSecret(telegramBotTokenEnc, serverEnv.dashboardSigningSecret) ||
          telegramEnv().botToken
      ),
    };
  };

  // Supervisor alert on registration/import failure — free channels only
  // (Telegram; v2.0.36 removed the potentially-paid WhatsApp Business API
  // path from the UI/settings and from sending). Fire-and-forget with a
  // small cooldown so failures cannot spam.
  let lastSupervisorAlertAt = 0;
  const alertSupervisorOnFailure = (reason: string) => {
    const settings = whatsAppSettingsStore.get();
    if (!settings.alertsEnabled) return;
    const telegram = resolvedTelegramEnv();
    if (!isTelegramConfigured(telegram)) return;
    if (Date.now() - lastSupervisorAlertAt < 5 * 60 * 1000) return;
    lastSupervisorAlertAt = Date.now();
    void sendTelegramMessage({
      text: `تنبيه نظام المتابعة: حدثت مشكلة في تسجيل/استيراد البلاغات. ${reason}`,
      env: telegram,
    })
      .then((outcome) => {
        whatsAppSettingsStore.update(
          outcome.ok
            ? { lastAlertAt: new Date().toISOString(), lastAlertError: undefined }
            : { lastAlertError: outcome.error || 'فشل إرسال تنبيه تيليجرام' }
        );
      })
      .catch(() => undefined);
  };

  // Signed, expiring media URLs: <video> cannot send auth headers, so the
  // authenticated feed response carries a short-lived HMAC capability URL.
  const MEDIA_URL_TTL_MS = 6 * 60 * 60 * 1000;
  const signMediaUrl = (mediaId: string): string => {
    const exp = Date.now() + MEDIA_URL_TTL_MS;
    const sig = crypto
      .createHmac('sha256', serverEnv.dashboardSigningSecret)
      .update(`media.${mediaId}.${exp}`)
      .digest('base64url');
    return `/api/media/${encodeURIComponent(mediaId)}?exp=${exp}&sig=${sig}`;
  };
  const verifyMediaSignature = (mediaId: string, expRaw: unknown, sigRaw: unknown): boolean => {
    const exp = Number(expRaw);
    const sig = typeof sigRaw === 'string' ? sigRaw : '';
    if (!Number.isFinite(exp) || exp < Date.now() || !sig) return false;
    const expected = crypto
      .createHmac('sha256', serverEnv.dashboardSigningSecret)
      .update(`media.${mediaId}.${exp}`)
      .digest('base64url');
    const a = Buffer.from(sig);
    const b = Buffer.from(expected);
    return a.length === b.length && crypto.timingSafeEqual(a, b);
  };
  const withSignedVideoUrls = <T extends PublicPost>(post: T) => {
    if (!post.video) return post;
    return {
      ...post,
      video: {
        ...post.video,
        renditions: post.video.renditions.map((r) => ({ ...r, url: signMediaUrl(r.mediaId) })),
      },
    };
  };
  // Audit trail: community/dashboard post mutations land in the same
  // telemetry operations log the dashboard already renders (who + when).
  const recordCommunityAudit = (params: {
    actorName: string;
    actorPhone?: string;
    deviceId: string;
    actionType: 'COMMUNITY_POST_CREATE' | 'COMMUNITY_POST_UPDATE' | 'COMMUNITY_POST_DELETE';
    summary: string;
    postId: string;
  }) => {
    try {
      telemetryStore.recordEvent({
        deviceId: params.deviceId || 'unknown_device',
        operatorName: params.actorName || 'مستخدم_عام',
        operatorPhone: params.actorPhone || '',
        actionType: params.actionType,
        actionSummary: params.summary,
        version: APP_VERSION,
        reportId: params.postId,
        metadata: { postId: params.postId, source: 'community' },
      });
    } catch {
      // Auditing must never break the mutation itself.
    }
  };
  const validateVideoAttachment = (
    rawVideo: unknown,
    ownerKey: string,
    isOwner: boolean
  ): { video?: ReturnType<typeof sanitizePostVideo>; error?: string } => {
    if (rawVideo === undefined || rawVideo === null) return {};
    const video = sanitizePostVideo(rawVideo);
    if (!video) return { error: 'بيانات الفيديو غير صالحة أو تجاوزت الحدود المسموحة.' };
    let total = 0;
    for (const rendition of video.renditions) {
      const item = mediaStore.getMedia(rendition.mediaId);
      if (!item) return { error: 'إحدى نسخ الفيديو غير موجودة على الخادم. أعد الرفع.' };
      if (!isOwner && item.ownerKey !== ownerKey) {
        return { error: 'لا تملك صلاحية إرفاق فيديو رفعه مستخدم آخر.' };
      }
      if (item.postId) return { error: 'هذا الفيديو مرتبط بمنشور آخر بالفعل.' };
      total += item.sizeBytes;
    }
    if (total > MAX_MEDIA_PER_POST_BYTES) {
      return { error: 'إجمالي حجم نسخ الفيديو يتجاوز الحد الأقصى للمنشور (16MB).' };
    }
    return { video };
  };
  // Durable (SQL) persistence failure must not make editing impossible in
  // publishes without SQL (AI Studio): the change is already applied and
  // saved locally/in-memory, so succeed with an explicit warning header
  // instead of a blocking 503. Durability across republishes still needs
  // SQL_* (documented); nothing is silently pretended to be durable.
  const flushSocialOr503 = async (res: express.Response): Promise<boolean> => {
    try {
      await socialStore.flushPersistence();
    } catch (err) {
      console.error('Social durable persistence failed; change kept locally only:', err instanceof Error ? err.message : err);
      res.setHeader('X-Persistence-Warning', 'local-only; configure DATABASE_URL or SQL_* for durability across republishes');
    }
    return true;
  };

  const isHttpsRequest = (req: express.Request): boolean => {
    const xfProto = typeof req.headers['x-forwarded-proto'] === 'string'
      ? req.headers['x-forwarded-proto'].split(',')[0].trim().toLowerCase()
      : '';
    const xfHost = typeof req.headers['x-forwarded-host'] === 'string'
      ? req.headers['x-forwarded-host'].split(',')[0].trim().toLowerCase()
      : '';
    const host = (xfHost || String(req.get('host') || '')).toLowerCase();
    const origin = getRequestOrigin(req).toLowerCase();
    if (origin.startsWith('http://localhost') || origin.startsWith('http://127.0.0.1')) {
      return false;
    }
    return (
      req.secure ||
      xfProto === 'https' ||
      origin.startsWith('https://') ||
      host.endsWith('.run.app')
    );
  };

  const resolveRequestedTtlMs = (rawStayDays: unknown): number => {
    if (rawStayDays === undefined || rawStayDays === null || rawStayDays === '') {
      return defaultSessionTtlMs;
    }
    if (
      rawStayDays === 0 ||
      rawStayDays === '0' ||
      rawStayDays === 'continuous' ||
      rawStayDays === 'infinite'
    ) {
      return 0;
    }
    const parsedDays = Number(rawStayDays);
    if (!Number.isFinite(parsedDays) || parsedDays < 0) return defaultSessionTtlMs;
    if (parsedDays === 0) return 0;
    return Math.min(365, Math.max(1, Math.round(parsedDays))) * 86_400_000;
  };

  const resolveCookieMaxAgeSeconds = (session?: {
    ttlMs?: number;
    isContinuous?: boolean;
    expiresAt?: string;
  } | null): number => {
    if (!session || session.isContinuous || !session.ttlMs) {
      return OWNER_SESSION_MAX_AGE_SECONDS;
    }
    const expMs = session.expiresAt ? Date.parse(session.expiresAt) : NaN;
    if (!Number.isFinite(expMs)) return OWNER_SESSION_MAX_AGE_SECONDS;
    return Math.max(300, Math.min(OWNER_SESSION_MAX_AGE_SECONDS, Math.ceil((expMs - Date.now()) / 1000)));
  };

  const setOwnerSessionCookie = (
    req: express.Request,
    res: express.Response,
    token: string,
    maxAgeSeconds: number = OWNER_SESSION_MAX_AGE_SECONDS
  ) => {
    const encoded = encodeURIComponent(token);
    const cookieFlags = isHttpsRequest(req)
      ? `Path=/; HttpOnly; Secure; SameSite=None; Partitioned; Max-Age=${maxAgeSeconds}`
      : `Path=/; HttpOnly; SameSite=Lax; Max-Age=${maxAgeSeconds}`;
    res.setHeader('Set-Cookie', `${OWNER_SESSION_COOKIE_NAME}=${encoded}; ${cookieFlags}`);
  };

  const clearOwnerSessionCookie = (req: express.Request, res: express.Response) => {
    const cookieFlags = isHttpsRequest(req)
      ? 'Path=/; HttpOnly; Secure; SameSite=None; Partitioned; Max-Age=0'
      : 'Path=/; HttpOnly; SameSite=Lax; Max-Age=0';
    res.setHeader('Set-Cookie', `${OWNER_SESSION_COOKIE_NAME}=; ${cookieFlags}`);
  };

  const resolveOwnerAuth = (req: express.Request, opts?: { touch?: boolean }) => {
    const validateActiveSession = (
      session: ReturnType<typeof ownerSessionStore.getSession>
    ) => {
      if (!session) return null;
      if (!session.isOwner) {
        const regUser = userRegistrationStore.getByEmail(session.email);
        if (!regUser || regUser.status === 'suspended') {
          return null;
        }
      }
      return session;
    };
    const bearer = extractBearerToken(req.headers.authorization);
    if (bearer) {
      const session = validateActiveSession(ownerSessionStore.getSession(bearer, opts));
      return { token: bearer, authSource: 'bearer' as const, session };
    }
    const cookieToken = parseCookieValue(req.headers.cookie, OWNER_SESSION_COOKIE_NAME);
    if (cookieToken) {
      const session = validateActiveSession(ownerSessionStore.getSession(cookieToken, opts));
      return { token: cookieToken, authSource: 'cookie' as const, session };
    }
    return { token: '', authSource: 'none' as const, session: null };
  };

  const requireOwnerSession = (
    req: express.Request,
    res: express.Response
  ): { email: string; createdAt: string; expiresAt: string; isOwner: boolean } | null => {
    res.setHeader('Cache-Control', 'no-store');
    const auth = resolveOwnerAuth(req);
    if (!auth.session) {
      res.status(401).json({
        ok: false,
        error: 'غير مصرح بالوصول. يرجى إدخال البريد الإلكتروني وكود التحقق أولاً.',
      });
      return null;
    }

    if (!auth.session.isOwner) {
      res.status(403).json({
        ok: false,
        error: 'غير مصرح بالوصول. هذه الوظيفة متاحة للمالك فقط.',
      });
      return null;
    }

    const csrfValid = hasValidCsrfGuard({
      method: req.method,
      authSource: auth.authSource,
      xRequestedWith: req.headers['x-requested-with'],
      origin: getRequestOrigin(req),
      isAllowedOrigin: (o) => isAllowedOrigin(o, req),
    });

    if (!csrfValid) {
      res.status(403).json({
        ok: false,
        error: 'تعذر التحقق من أمان الطلب للجلسة الحالية.',
      });
      return null;
    }

    return auth.session;
  };

  const resolveCloudCallerScope = async (
    req: express.Request,
    res: express.Response,
    requestedUserId?: string
  ): Promise<{ isOwner: boolean; scopedUserId?: string } | null> => {
    const auth = resolveOwnerAuth(req);
    if (auth.session) {
      const csrfValid = hasValidCsrfGuard({
        method: req.method,
        authSource: auth.authSource,
        xRequestedWith: req.headers['x-requested-with'],
        origin: getRequestOrigin(req),
        isAllowedOrigin: (o) => isAllowedOrigin(o, req),
      });
      if (!csrfValid) {
        res.status(403).json({ ok: false, error: 'تعذر التحقق من مصدر الطلب للجلسة.' });
        return null;
      }
      if (auth.session.isOwner) {
        const cleanRequested = requestedUserId
          ? sanitizeTextField(requestedUserId, 80)
          : undefined;
        return { isOwner: true, scopedUserId: cleanRequested || undefined };
      }
      const regScopedKey = `email_${auth.session.email}`;
      const deviceIdHeader =
        typeof req.headers['x-device-id'] === 'string'
          ? req.headers['x-device-id']
          : typeof req.query.deviceId === 'string'
          ? req.query.deviceId
          : undefined;
      const activeBan = bannedUsersStore.isBanned({
        userKey: regScopedKey,
        deviceId: deviceIdHeader,
      });
      if (activeBan) {
        res.status(403).json({
          ok: false,
          banned: true,
          reason: activeBan.reason,
          error: 'تم حظر هذا الحساب من الوصول إلى خدمات الربط السحابي.',
        });
        return null;
      }
      return { isOwner: false, scopedUserId: regScopedKey };
    }

    const bearer = extractBearerToken(req.headers.authorization);
    if (!bearer) {
      res.status(401).json({ ok: false, error: 'يرجى تسجيل الدخول للمتابعة.' });
      return null;
    }

    try {
      const decoded = await adminAuth.verifyIdToken(bearer);
      const isVerifiedOwner =
        decoded.email?.toLowerCase() === OWNER_EMAIL && decoded.email_verified === true;
      if (isVerifiedOwner) {
        const cleanRequested = requestedUserId
          ? sanitizeTextField(requestedUserId, 80)
          : undefined;
        return { isOwner: true, scopedUserId: cleanRequested || undefined };
      }
      const deviceIdHeader =
        typeof req.headers['x-device-id'] === 'string'
          ? req.headers['x-device-id']
          : typeof req.query.deviceId === 'string'
          ? req.query.deviceId
          : undefined;
      const activeBan = bannedUsersStore.isBanned({
        uid: decoded.uid,
        userKey: `fb_${decoded.uid}`,
        deviceId: deviceIdHeader,
      });
      if (activeBan) {
        res.status(403).json({
          ok: false,
          banned: true,
          reason: activeBan.reason,
          error: 'تم حظر هذا الحساب من الوصول إلى خدمات الربط السحابي.',
        });
        return null;
      }
      return { isOwner: false, scopedUserId: `fb_${decoded.uid}` };
    } catch {
      res.status(401).json({ ok: false, error: 'رمز التحقق غير صالح أو منتهي الصلاحية.' });
      return null;
    }
  };

  interface VerifiedOperatorActor {
    isOwner: boolean;
    callerKey: string;
    deviceId: string;
    operatorPhone: string;
    operatorName: string;
    body: Record<string, unknown>;
  }

  const requireOperatorOrOwnerSession = (
    req: express.Request,
    res: express.Response,
    opts?: { nestedBody?: Record<string, unknown> }
  ): VerifiedOperatorActor | null => {
    const body = (req.body && typeof req.body === 'object' && !Array.isArray(req.body)
      ? req.body
      : {}) as Record<string, unknown>;
    const nested = opts?.nestedBody;
    const claimedDeviceId = sanitizeTextField(
      body.deviceId ||
        nested?.deviceId ||
        body.createdByDeviceId ||
        req.headers['x-device-id'] ||
        (typeof req.query.deviceId === 'string' ? req.query.deviceId : ''),
      64
    );
    const claimedPhoneRaw =
      body.operatorPhone ||
      body.phone ||
      body.userPhone ||
      nested?.operatorPhone ||
      body.createdByPhone ||
      (typeof req.query.operatorPhone === 'string' ? req.query.operatorPhone : '');
    const claimedPhone = sanitizePhoneField(claimedPhoneRaw, 30);
    const claimedOperatorName =
      sanitizeTextField(
        body.operatorName ||
          body.username ||
          nested?.operatorName ||
          body.createdByName ||
          (typeof req.query.operatorName === 'string' ? req.query.operatorName : ''),
        100
      ) || '';

    const ownerAuth = resolveOwnerAuth(req);
    if (ownerAuth.session?.isOwner) {
      const csrfValid = hasValidCsrfGuard({
        method: req.method,
        authSource: ownerAuth.authSource,
        xRequestedWith: req.headers['x-requested-with'],
        origin: getRequestOrigin(req),
        isAllowedOrigin: (o) => isAllowedOrigin(o, req),
      });
      if (!csrfValid) {
        res.status(403).json({ ok: false, error: 'تعذر التحقق من أمان الجلسة.' });
        return null;
      }
      return {
        isOwner: true,
        callerKey: 'system_admin',
        deviceId: claimedDeviceId || 'owner_dashboard',
        operatorPhone: claimedPhone,
        operatorName: claimedOperatorName || 'مالك النظام',
        body,
      };
    }

    const rawOpToken = req.headers['x-operator-token'];
    const tokenStr = Array.isArray(rawOpToken) ? rawOpToken[0] : rawOpToken;
    const claims = verifyOperatorSessionToken(tokenStr, serverEnv.dashboardSigningSecret);
    if (!claims) {
      res.status(401).json({
        ok: false,
        code: 'operator_token_required',
        error: 'يلزم توثيق جلسة المستخدم عبر رمز الجلسة الموقع.',
      });
      return null;
    }

    // Approval is enforced server-side on every operator route: the token
    // must still match an approved record, its public identity and epoch.
    const approval = userApprovalStore.getByDeviceId(claims.dev);
    if (
      !approval ||
      approval.status !== 'approved' ||
      !approval.publicId ||
      approval.publicId !== claims.sub ||
      (approval.epoch || 0) !== claims.av
    ) {
      res.status(403).json({
        ok: false,
        code:
          approval?.status === 'suspended' ? 'approval_suspended' : 'approval_required',
        error: 'المزامنة غير مفعّلة لهذا الجهاز: يلزم إرسال طلب مزامنة بكلمة السر وموافقة المالك عليه.',
      });
      return null;
    }

    const activeBan = bannedUsersStore.isBanned({
      userKey: approval.publicId,
      deviceId: claims.dev,
      operatorPhone: approval.operatorPhone,
    });
    if (activeBan) {
      res.status(403).json({
        ok: false,
        banned: true,
        reason: activeBan.reason,
        error: 'تم حظر هذا الحساب أو الجهاز من المزامنة والخدمات.',
      });
      return null;
    }

    if (
      claimedDeviceId &&
      claimedDeviceId !== 'unknown_device' &&
      claimedDeviceId !== 'unknown' &&
      claimedDeviceId !== claims.dev
    ) {
      res.status(403).json({
        ok: false,
        code: 'operator_identity_mismatch',
        error: 'تم رفض الطلب: معرف الجهاز المرسل لا يطابق هوية الجلسة الموقعة.',
      });
      return null;
    }

    const claimedCanonicalPhone = normalizeCanonicalPhoneDigits(claimedPhoneRaw);
    const approvalCanonicalPhone = normalizeCanonicalPhoneDigits(approval.operatorPhone || '');
    if (
      claimedCanonicalPhone &&
      approvalCanonicalPhone &&
      claimedCanonicalPhone !== approvalCanonicalPhone
    ) {
      res.status(403).json({
        ok: false,
        code: 'operator_identity_mismatch',
        error: 'تم رفض الطلب: رقم الهاتف المرسل لا يطابق هوية الجلسة الموقعة.',
      });
      return null;
    }

    return {
      isOwner: false,
      callerKey: approval.publicId,
      deviceId: claims.dev,
      operatorPhone: approval.operatorPhone || '',
      operatorName: approval.operatorName || claimedOperatorName,
      body,
    };
  };

  app.get('/api/version', (_req, res) => {
    res.setHeader('Cache-Control', 'no-store');
    res.json({
      ok: true,
      version: APP_VERSION,
      releaseLabel: 'v2',
    });
  });

  app.get('/api/python-files', (req, res) => {
    const actor = requireOperatorOrOwnerSession(req, res);
    if (!actor) return;
    const files = collectPythonFiles(PYTHON_APP_DIR);
    res.json({ files });
  });

  app.get('/api/python-zip', async (req, res) => {
    const actor = requireOperatorOrOwnerSession(req, res);
    if (!actor) return;
    if (!takeRateLimitSlot(`python-zip:${actor.callerKey}`, 10, 15 * 60 * 1000)) {
      res.status(429).json({ error: 'تم تجاوز حد تنزيل الحزمة مؤقتاً.' });
      return;
    }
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
            const safeDownloadName = sanitizeAttachmentFilename(exeFile, 'BalaghatTracker.exe');
            res.setHeader('Content-Type', 'application/vnd.microsoft.portable-executable');
            res.setHeader('Content-Disposition', `attachment; filename="${safeDownloadName}"`);
            return res.sendFile(filePath);
          }
        }
      }

      const zip = new JSZip();
      const folder = zip.folder('BalaghatTracker_Windows_Setup');
      if (folder) {
        folder.file(
          'تشغيل_البرنامج.bat',
          `@echo off\r\nchcp 65001 >nul\r\ntitle نظام المتابعة - مشغل الويندوز\r\necho جاري تشغيل نظام المتابعة...\r\nstart http://localhost:3000\r\nnpm run dev\r\npause\r\n`
        );
        folder.file(
          'تثبيت_المتطلبات.bat',
          `@echo off\r\nchcp 65001 >nul\r\ntitle نظام المتابعة - تثبيت المتطلبات\r\necho جاري تثبيت الحزم والمتطلبات...\r\nnpm install --legacy-peer-deps\r\necho تم التثبيت بنجاح!\r\npause\r\n`
        );
        folder.file(
          'تعليمات_التشغيل.txt',
          `نظام المتابعة - نسخة الويندوز\r\n=========================================\r\n1. تأكد من تثبيت Node.js من الرابط الرسمي: https://nodejs.org/\r\n2. قم بالضغط مرتين على ملف "تثبيت_المتطلبات.bat" للتثبيت التلقائي.\r\n3. للتشغيل المباشر اضغط على "تشغيل_البرنامج.bat".\r\n4. لبناء ملف EXE تنفيذي مستقل باستخدام NSIS Installer، شغّل الأمر: npm run dist:win\r\n`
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
            const safeDownloadName = sanitizeAttachmentFilename(apkFile, 'BalaghatTracker.apk');
            res.setHeader('Content-Type', 'application/vnd.android.package-archive');
            res.setHeader('Content-Disposition', `attachment; filename="${safeDownloadName}"`);
            return res.sendFile(filePath);
          }
        }
      }

      const zip = new JSZip();
      const folder = zip.folder('BalaghatTracker_Android_Package');
      if (folder) {
        folder.file(
          'README_ANDROID.txt',
          `نظام المتابعة - حزمة تطبيق الأندرويد APK\r\n=================================================\r\n1. التطبيق مهيأ بالكامل باستخدام Capacitor للأندرويد.\r\n2. لبناء ملف APK:\r\n   - افتح مجلد mobile-android\r\n   - شغّل الأمر: npm run cap:sync\r\n   - شغّل أمر البناء: ./gradlew assembleDebug\r\n3. سيتم إنشاء ملف APK جاهز للتثبيت الفوري في مسار outputs/apk/debug.\r\n`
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
      atomicWriteTextSync(sqlPath, body.sqlDump, { keepBackup: false, mode: 0o600 });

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
        atomicWriteTextSync(jsonPath, safeJsonPayload, { keepBackup: false, mode: 0o600 });
      }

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

      const relativeSavedPath = path.relative(__dirname, sqlPath).replace(/\\/g, '/');
      res.json({
        ok: true,
        savedPath: relativeSavedPath,
        backupDate: sanitizeTextField(body.backupDate || '', 32),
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
      const actor = requireOperatorOrOwnerSession(req, res);
      if (!actor) return;
      if (
        !takeRateLimitSlot(`sync-webhook:${actor.callerKey}`, 60, 5 * 60 * 1000) ||
        !takeRateLimitSlot('sync-webhook:global', 600, 5 * 60 * 1000)
      ) {
        res.status(429).json({ ok: false, error: 'تم تجاوز عدد محاولات المزامنة المؤقتة.' });
        return;
      }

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
const RUST_BACKEND_URL = 'http://localhost:3001';

async function proxyToRust(req: any, res: any): Promise<boolean> {
  // Short timeout: if something accepts on :3001 but never answers, the
  // update check must fall back to the JS client instead of hanging.
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 2_500);
  try {
    const response = await fetch(`${RUST_BACKEND_URL}${req.originalUrl || req.url}`, {
      signal: controller.signal,
    });
    const data = await response.json();
    res.status(response.status).json(data);
    return true;
  } catch (error) {
    return false;
  } finally {
    clearTimeout(timer);
  }
}

  app.get('/api/github-updates', async (req, res) => {
    try {
      // Rate limit before the Rust proxy too, so a running Rust backend
      // cannot be used to bypass the limit.
      if (!takeRateLimitSlot(`github-updates:${getRequestIp(req)}`, 60, 15 * 60 * 1000)) {
        res.status(429).json({ ok: false, status: 'rate_limited' });
        return;
      }
      if (await proxyToRust(req, res)) return;
      const currentVersion =
        typeof req.query.currentVersion === 'string'
          ? req.query.currentVersion
          : undefined;
      const localPublishedDate =
        typeof req.query.localPublishedDate === 'string'
          ? req.query.localPublishedDate
          : undefined;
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
      if (!takeRateLimitSlot(`github-files:${getRequestIp(req)}`, 30, 15 * 60 * 1000)) {
        res.status(429).json({
          ok: false,
          downloadedFiles: [],
          error: 'تم تجاوز عدد محاولات تنزيل التحديثات المسموح بها.',
        });
        return;
      }
      if (await proxyToRust(req, res)) return;
      const targetVersion =
        typeof req.query.targetVersion === 'string'
          ? req.query.targetVersion
          : undefined;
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
  const allowedSummaryRecipients = new Set<string>(serverEnv.allowedSummaryRecipients);

  app.get('/api/dashboard/integrations-status', (req, res) => {
    if (!requireOwnerSession(req, res)) return;
    res.json({
      ok: true,
      integrations: getOptionalIntegrationsStatus(process.env),
    });
  });

  app.post('/api/send-email-summary', async (req, res) => {
    try {
      const actor = requireOperatorOrOwnerSession(req, res);
      if (!actor) return;
      const body = req.body as { recipient?: unknown; subject?: unknown; body?: unknown } | undefined;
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
        !takeRateLimitSlot(`email-summary:${actor.callerKey}:${recipientRaw}`, 20, 60 * 60 * 1000) ||
        !takeRateLimitSlot(`email-summary-global:${recipientRaw}`, 40, 60 * 60 * 1000)
      ) {
        res.status(429).json({
          ok: false,
          configured: true,
          message: 'تم تجاوز عدد محاولات إرسال الملخصات المسموح بها.',
        });
        return;
      }

      // Only pass subject and plain-text body; ignore caller HTML overrides
      const outcome = await emailSummarySender.sendSummaryEmail({
        recipient: recipientRaw,
        subject: typeof body.subject === 'string' ? body.subject.slice(0, 300) : undefined,
        body: typeof body.body === 'string' ? body.body.slice(0, 50_000) : undefined,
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
  const composioAiAgent = createComposioAiAgent({ composioClient, getGeminiKey: resolvedGeminiKey });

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

  let activeOwnerOtp: { code: string; expiresAt: number; attempts: number } | null = null;
  let lastOwnerOtpSentAt = 0;
  const userOtpStore = new Map<string, { code: string; expiresAt: number; attempts: number; lastSentAt: number }>();

  app.post('/api/dashboard/request-otp', async (req, res) => {
    try {
      res.setHeader('Cache-Control', 'no-store');
      const body = req.body as { email?: string } | undefined;
      const email = typeof body?.email === 'string' ? body.email.trim().toLowerCase() : '';

      if (!email || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
        res.status(400).json({ ok: false, error: 'يرجى إدخال بريد إلكتروني صحيح.' });
        return;
      }

      const ip = getRequestIp(req);
      if (
        !takeRateLimitSlot(`dashboard-otp-request:${ip}:${email}`, 5, 15 * 60 * 1000) ||
        !takeRateLimitSlot(`dashboard-otp-request-ip:${ip}`, 10, 15 * 60 * 1000)
      ) {
        res.status(429).json({
          ok: false,
          error: 'تم تجاوز عدد محاولات طلب كود التحقق. يرجى المحاولة لاحقاً.',
        });
        return;
      }

      // Check if user is the owner or a registered user
      const isOwner = email === OWNER_EMAIL;
      const registeredUser = userRegistrationStore.getByEmail(email);
      if (!isOwner && (!registeredUser || registeredUser.status === 'suspended')) {
        res.json({
          ok: true,
          message: 'إذا كان البريد مسجلاً كمالك أو مستخدم معتمد للنظام، تم إرسال كود التحقق بنجاح.',
        });
        return;
      }

      if (isOwner) {

      const now = Date.now();
      if (now - lastOwnerOtpSentAt < 30_000) {
        res.json({
          ok: true,
          message: 'إذا كان البريد مسجلاً كمالك أو مستخدم معتمد للنظام، تم إرسال كود التحقق بنجاح.',
        });
        return;
      }

      if (!takeRateLimitSlot('dashboard-otp-owner-hourly-global', 15, 60 * 60 * 1000, )) {
        res.json({
          ok: true,
          message: 'إذا كان البريد مسجلاً كمالك أو مستخدم معتمد للنظام، تم إرسال كود التحقق بنجاح.',
        });
        return;
      }

      lastOwnerOtpSentAt = now;
      const code = String(crypto.randomInt(0, 1_000_000)).padStart(6, '0');
      activeOwnerOtp = {
        code,
        expiresAt: now + 15 * 60 * 1000,
        attempts: 0,
      };

      try {
        const outcome = await emailSummarySender.sendSummaryEmail({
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

      res.json({
        ok: true,
        message: 'إذا كان البريد مسجلاً كمالك أو مستخدم معتمد للنظام، تم إرسال كود التحقق بنجاح.',
      });
      } else {
        // For registered users
        const now = Date.now();
        let userOtp = userOtpStore.get(email);
        if (!userOtp) {
          userOtp = { code: '', expiresAt: 0, attempts: 0, lastSentAt: 0 };
        }
        if (now - userOtp.lastSentAt < 30_000) {
          res.status(429).json({
            ok: false,
            error: 'يرجى الانتظار 30 ثانية قبل إعادة إرسال كود التحقق.',
          });
          return;
        }

        if (!takeRateLimitSlot(`dashboard-otp-user-hourly:${email}`, 10, 60 * 60 * 1000)) {
          res.json({ ok: true, message: 'إذا كان البريد مسجلاً كمالك أو مستخدم معتمد للنظام، تم إرسال كود التحقق بنجاح.' });
          return;
        }

        const code = String(crypto.randomInt(0, 1_000_000)).padStart(6, '0');
        userOtp.code = code;
        userOtp.expiresAt = now + 15 * 60 * 1000;
        userOtp.attempts = 0;
        userOtp.lastSentAt = now;
        userOtpStore.set(email, userOtp);

        try {
          const outcome = await emailSummarySender.sendSummaryEmail({
            recipient: email,
            subject: 'كود التحقق الآمن — نظام البلاغات',
            body: `أهلاً بك.\n\nكود التحقق الخاص بك للوصول إلى لوحة التحكم هو:\n${code}\n\nصالح لمدة 15 دقيقة.`,
          });
          if (!outcome.ok) {
            console.warn(`User OTP email not delivered: ${outcome.message}`);
          }
        } catch (err) {
          console.warn('Email dispatch warning:', err);
        }

        res.json({
          ok: true,
          message: 'إذا كان البريد مسجلاً كمالك أو مستخدم معتمد للنظام، تم إرسال كود التحقق بنجاح.',
        });
      }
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
        !takeRateLimitSlot(`dashboard-otp-verify:${getRequestIp(req)}:${email}`, 10, 10 * 60 * 1000)
      ) {
        res.status(429).json({
          ok: false,
          error: 'تم تجاوز عدد محاولات التحقق. يرجى المحاولة لاحقاً.',
        });
        return;
      }

      const isOwner = email === OWNER_EMAIL;
      const registeredUser = userRegistrationStore.getByEmail(email);

      if (!isOwner && registeredUser?.status === 'suspended') {
        userOtpStore.delete(email);
        res.status(401).json({ ok: false, error: 'كود التحقق غير صحيح أو انتهت صلاحيته.' });
        return;
      }

      if (isOwner) {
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

        activeOwnerOtp = null;
      } else if (registeredUser && registeredUser.status !== 'suspended') {
        const userOtp = userOtpStore.get(email);
        if (!userOtp || userOtp.expiresAt < Date.now()) {
          userOtpStore.delete(email);
          res.status(401).json({ ok: false, error: 'كود التحقق غير صحيح أو انتهت صلاحيته.' });
          return;
        }

        const provided = Buffer.from(code, 'utf8');
        const expected = Buffer.from(userOtp.code, 'utf8');
        const codeMatches =
          provided.length === expected.length &&
          crypto.timingSafeEqual(provided, expected);

        if (!codeMatches) {
          userOtp.attempts += 1;
          if (userOtp.attempts >= 5) {
            userOtpStore.delete(email);
            res.status(429).json({ ok: false, error: 'تم إدخال كود غير صحيح عدة مرات. اطلب كوداً جديداً.' });
            return;
          }
          res.status(401).json({ ok: false, error: 'كود التحقق غير صحيح أو انتهت صلاحيته.' });
          return;
        }

        userOtpStore.delete(email);
      } else {
        res.status(401).json({ ok: false, error: 'كود التحقق غير صحيح أو انتهت صلاحيته.' });
        return;
      }

      const bodyWithTtl = req.body as { stayDays?: unknown } | undefined;
      const requestedTtlMs = resolveRequestedTtlMs(bodyWithTtl?.stayDays);
      const isOwnerSession = email === OWNER_EMAIL;
      const sessionToken = ownerSessionStore.createSession(email, { ttlMs: requestedTtlMs, isOwner: isOwnerSession });
      const createdInfo = ownerSessionStore.getSession(sessionToken);
      setOwnerSessionCookie(
        req,
        res,
        sessionToken,
        resolveCookieMaxAgeSeconds(createdInfo)
      );

      res.json({
        ok: true,
        isOwner: isOwnerSession,
        email,
        sessionToken,
        expiresAt: createdInfo?.expiresAt,
        isContinuous: Boolean(createdInfo?.isContinuous),
        sessionTtlDays: createdInfo?.isContinuous
          ? 0
          : Math.max(1, Math.round((createdInfo?.ttlMs || 0) / 86_400_000)),
        version: APP_VERSION,
      });
    } catch (err) {
      console.error('OTP verify error:', err);
      res.status(500).json({ ok: false, error: 'حدث خطأ أثناء التحقق من الكود.' });
    }
  });

  // ---- Owner dashboard password (OTP first time only) ----
  // The scrypt hash lives in a server-signed credential blob kept by the
  // owner's browser, so it survives republishes without a database and can
  // never be forged/tampered (HMAC with the dashboard signing secret).
  // Plaintext passwords are never stored or returned. A new device without
  // the blob uses OTP again (also the forgot-password path), then sets a
  // fresh password/blob.
  const signOwnerCredential = (email: string, passwordHash: string): string => {
    const payload = Buffer.from(JSON.stringify({ v: 1, email, hash: passwordHash, iat: Date.now() }), 'utf8').toString('base64url');
    const sig = crypto.createHmac('sha256', serverEnv.dashboardSigningSecret).update(`owner-cred.${payload}`).digest('base64url');
    return `cred_v1.${payload}.${sig}`;
  };
  const parseOwnerCredential = (blob: unknown): { email: string; hash: string } | null => {
    if (typeof blob !== 'string') return null;
    const parts = blob.split('.');
    if (parts.length !== 3 || parts[0] !== 'cred_v1') return null;
    const expected = crypto.createHmac('sha256', serverEnv.dashboardSigningSecret).update(`owner-cred.${parts[1]}`).digest('base64url');
    const a = Buffer.from(parts[2]); const b = Buffer.from(expected);
    if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) return null;
    try {
      const c = JSON.parse(Buffer.from(parts[1], 'base64url').toString('utf8')) as { email?: unknown; hash?: unknown };
      if (typeof c.email !== 'string' || typeof c.hash !== 'string') return null;
      return { email: c.email, hash: c.hash };
    } catch { return null; }
  };

  app.post('/api/dashboard/set-password', (req, res) => {
    res.setHeader('Cache-Control', 'no-store');
    const auth = requireOwnerSession(req, res);
    if (!auth) return;
    const password = typeof req.body?.password === 'string' ? req.body.password : '';
    if (!isValidOperatorPassword(password)) {
      res.status(400).json({ ok: false, error: `كلمة السر يجب أن تكون ${OPERATOR_PASSWORD_MIN_LENGTH} أحرف على الأقل.` });
      return;
    }
    res.json({ ok: true, credential: signOwnerCredential(auth.email, hashOperatorPassword(password)) });
  });

  app.post('/api/dashboard/password-login', (req, res) => {
    res.setHeader('Cache-Control', 'no-store');
    const email = typeof req.body?.email === 'string' ? req.body.email.trim().toLowerCase() : '';
    const password = typeof req.body?.password === 'string' ? req.body.password : '';
    if (!takeRateLimitSlot(`dashboard-password-login:${getRequestIp(req)}:${email}`, 10, 15 * 60 * 1000)) {
      res.status(429).json({ ok: false, error: 'تم تجاوز عدد المحاولات. يرجى المحاولة لاحقاً.' });
      return;
    }
    const cred = parseOwnerCredential(req.body?.credential);
    const ok = email === OWNER_EMAIL && cred?.email === email && verifyOperatorPasswordHash(cred?.hash ?? '', password);
    if (!ok) {
      res.status(401).json({ ok: false, error: 'البريد الإلكتروني أو كلمة السر غير صحيحة، أو يلزم التحقق بـOTP على هذا الجهاز أولاً.' });
      return;
    }
    const requestedTtlMs = resolveRequestedTtlMs(req.body?.stayDays);
    const sessionToken = ownerSessionStore.createSession(email, { ttlMs: requestedTtlMs, isOwner: true });
    const createdInfo = ownerSessionStore.getSession(sessionToken);
    setOwnerSessionCookie(req, res, sessionToken, resolveCookieMaxAgeSeconds(createdInfo));
    res.json({ ok: true, isOwner: true, email, sessionToken, expiresAt: createdInfo?.expiresAt, isContinuous: Boolean(createdInfo?.isContinuous), sessionTtlDays: createdInfo?.isContinuous ? 0 : Math.max(1, Math.round((createdInfo?.ttlMs || 0) / 86_400_000)), version: APP_VERSION });
  });

  // Join Requests Store & Endpoints
  app.get('/api/dashboard/system-status', async (req, res) => {
    const auth = requireOwnerSession(req, res);
    if (!auth) return;
    // Never let a slow/hung DB usage query block the security status:
    // race it against a short timeout and answer without dbUsage.
    const usage = socialDurableAdapter?.databaseUsage
      ? await Promise.race([
          socialDurableAdapter.databaseUsage().catch(() => null),
          new Promise<null>((resolve) => setTimeout(() => resolve(null), 2500)),
        ])
      : null;
    const FREE_STORAGE_BYTES = 1024 * 1024 * 1024; // Neon free plan storage
    const dbUsage = usage
      ? {
          bytes: usage.bytes,
          payloadBytes: usage.payloadBytes,
          limitBytes: FREE_STORAGE_BYTES,
          percent: Math.min(100, Math.round((usage.bytes / FREE_STORAGE_BYTES) * 1000) / 10),
          // Early-warning thresholds (Youssef 2026-12-18): 50% notice,
          // 70% warning, 90% critical — never a surprise full quota.
          level: usage.bytes >= FREE_STORAGE_BYTES * 0.9 ? 'critical'
            : usage.bytes >= FREE_STORAGE_BYTES * 0.7 ? 'warning'
            : usage.bytes >= FREE_STORAGE_BYTES * 0.5 ? 'notice' : 'ok',
        }
      : null;
    res.json({
      dbUsage,
      ok: true,
      version: APP_VERSION,
      nodeEnv: serverEnv.nodeEnv,
      uptimeSeconds: Math.round(process.uptime()),
      dashboardSecretConfigured: serverEnv.isDashboardSecretConfigured,
      sqlConfigured: serverEnv.sqlConfigured,
      // v2.0.36 persistence setup card: booleans only, never the URL itself.
      databaseUrlConfigured: Boolean((process.env.DATABASE_URL || '').trim()),
      durableStorageConfigured: Boolean(socialDurableAdapter),
      persistenceWarning: socialDurableAdapter
        ? null
        : 'لا توجد قاعدة بيانات دائمة (DATABASE_URL): طلبات المزامنة والمنشورات والرسائل والملاحظات والقوالب قد تُفقد عند كل تحديث/إعادة نشر.',
      emailConfigured: serverEnv.emailConfigured,
      geminiConfigured: resolvedAiVisionKeys().length > 0,
      dataDirWritable: (() => { try { fs.accessSync(serverDataDir, fs.constants.W_OK); return true; } catch { return false; } })(),
      security: securityMonitor.status(),
    });
  });

  // Lightweight owner-only security status: in-memory only, no DB
  // query, so the «الأمان ومصدر الهجوم» page (incl. banned IPs) loads
  // even when other dashboard endpoints/DB are slow.
  app.get('/api/dashboard/security-status', (req, res) => {
    if (!requireOwnerSession(req, res)) return;
    res.setHeader('Cache-Control', 'no-store');
    res.json({ ok: true, version: APP_VERSION, security: securityMonitor.status() });
  });

  app.post('/api/dashboard/security/unban', (req, res) => {
    if (!requireOwnerSession(req, res)) return;
    const ip = typeof req.body?.ip === 'string' ? req.body.ip.trim().slice(0, 64) : '';
    if (!ip) { res.status(400).json({ ok: false, error: 'عنوان IP مطلوب.' }); return; }
    const removed = securityMonitor.unbanIp(ip);
    res.json({ ok: true, removed, bannedIps: securityMonitor.status().bannedIps });
  });

  app.get('/api/dashboard/session', (req, res) => {
    res.setHeader('Cache-Control', 'no-store');
    const auth = resolveOwnerAuth(req, { touch: true });
    if (!auth.session) {
      res.status(200).json({
        ok: true,
        authenticated: false,
      });
      return;
    }
    if (auth.token) {
      setOwnerSessionCookie(req, res, auth.token, resolveCookieMaxAgeSeconds(auth.session));
    }
    res.json({
      ok: true,
      authenticated: true,
      isOwner: Boolean(auth.session.isOwner),
      email: auth.session.email,
      createdAt: auth.session.createdAt,
      expiresAt: auth.session.expiresAt,
      isContinuous: auth.session.isContinuous,
      sessionTtlDays: auth.session.isContinuous
        ? 0
        : Math.max(1, Math.round((auth.session.ttlMs || 0) / 86_400_000)),
      version: APP_VERSION,
    });
  });

  app.post('/api/dashboard/session/extend', (req, res) => {
    if (!requireOwnerSession(req, res)) return;
    const auth = resolveOwnerAuth(req);
    if (!auth.token || !auth.session) {
      res.status(401).json({ ok: false, error: 'الجلسة غير نشطة.' });
      return;
    }
    const nextTtlMs = resolveRequestedTtlMs((req.body as { stayDays?: unknown } | undefined)?.stayDays);
    const updated = ownerSessionStore.updateSessionTtl(auth.token, nextTtlMs);
    if (!updated) {
      res.status(401).json({ ok: false, error: 'تعذر تحديث مدة الجلسة.' });
      return;
    }
    setOwnerSessionCookie(req, res, auth.token, resolveCookieMaxAgeSeconds(updated));
    res.json({
      ok: true,
      email: updated.email,
      expiresAt: updated.expiresAt,
      isContinuous: updated.isContinuous,
      sessionTtlDays: updated.isContinuous
        ? 0
        : Math.max(1, Math.round((updated.ttlMs || 0) / 86_400_000)),
    });
  });

  app.post('/api/dashboard/logout', (req, res) => {
    res.setHeader('Cache-Control', 'no-store');
    const auth = resolveOwnerAuth(req);
    const csrfValid = hasValidCsrfGuard({
      method: req.method,
      authSource: auth.authSource,
      xRequestedWith: req.headers['x-requested-with'],
      origin: getRequestOrigin(req),
      isAllowedOrigin: (o) => isAllowedOrigin(o, req),
    });
    if (!csrfValid) {
      res.status(403).json({ ok: false, error: 'تعذر التحقق من مصدر طلب تسجيل الخروج.' });
      return;
    }

    if (auth.token) {
      ownerSessionStore.revokeSession(auth.token);
    }
    clearOwnerSessionCookie(req, res);
    res.json({ ok: true });
  });


  // --- Operator password login helpers -------------------------------------
  // Approval is granted once per person. Afterwards a bound device refreshes
  // silently with its valid token, a fresh login proves the password, and a
  // new device binds itself by proving name + phone + password. Credential
  // failures share one generic error and lock temporarily after repeats.
  const credentialFailures = new Map<
    string,
    { failures: number; windowStartedAt: number; lockedUntil: number }
  >();
  const credentialLockKey = (req: express.Request, phoneRaw: unknown): string =>
    `${getRequestIp(req)}:${normalizeCanonicalPhoneDigits(
      typeof phoneRaw === 'string' ? phoneRaw : ''
    )}`;
  const isCredentialLocked = (key: string): boolean => {
    const rec = credentialFailures.get(key);
    return Boolean(rec && rec.lockedUntil > Date.now());
  };
  const recordCredentialFailure = (key: string): void => {
    const now = Date.now();
    // Bound memory: an attacker spraying distinct phones must not grow
    // this map forever. Expired windows go first; hard cap after that.
    if (credentialFailures.size >= 10_000 && !credentialFailures.has(key)) {
      for (const [k, v] of credentialFailures) {
        if (now - v.windowStartedAt > 15 * 60 * 1000 && v.lockedUntil <= now) {
          credentialFailures.delete(k);
        }
      }
      if (credentialFailures.size >= 10_000) return;
    }
    const rec = credentialFailures.get(key);
    if (!rec || now - rec.windowStartedAt > 15 * 60 * 1000) {
      credentialFailures.set(key, { failures: 1, windowStartedAt: now, lockedUntil: 0 });
      return;
    }
    rec.failures += 1;
    if (rec.failures >= 5) rec.lockedUntil = now + 15 * 60 * 1000;
    credentialFailures.set(key, rec);
  };
  const clearCredentialFailures = (key: string): void => {
    credentialFailures.delete(key);
  };
  const genericCredentialError = (res: express.Response): void => {
    res.status(401).json({
      ok: false,
      code: 'invalid_credentials',
      error: 'بيانات الدخول غير صحيحة.',
    });
  };
  const issueOperatorTokenResponse = (
    res: express.Response,
    approval: NonNullable<ReturnType<typeof userApprovalStore.getByDeviceId>>,
    deviceId: string
  ): void => {
    userApprovalStore.markLogin(approval.userKey, deviceId);
    const issued = issueOperatorSessionToken({
      canonicalKey: approval.publicId as string,
      deviceId,
      approvalEpoch: approval.epoch || 0,
      signingSecret: serverEnv.dashboardSigningSecret,
    });
    res.json({
      ok: true,
      operatorToken: issued.token,
      canonicalKey: approval.publicId,
      deviceId: issued.claims.dev,
      operatorName: approval.operatorName || '',
      operatorPhone: approval.operatorPhone || '',
      expiresAt: issued.expiresAt,
    });
  };
  /** Resolve an approved identity from a bound device id + device secret. */
  const resolveBoundApprovedDevice = (
    req: express.Request,
    body: Record<string, unknown>
  ):
    | { approval: NonNullable<ReturnType<typeof userApprovalStore.getByDeviceId>>; deviceId: string }
    | { errorStatus: number; errorCode: string; errorMessage: string } => {
    const deviceId = sanitizeTextField(body.deviceId || req.headers['x-device-id'], 64);
    if (!deviceId || deviceId === 'unknown_device' || deviceId === 'unknown') {
      return { errorStatus: 400, errorCode: 'device_id_required', errorMessage: 'معرف الجهاز مطلوب.' };
    }
    const approval = userApprovalStore.getByDeviceId(deviceId);
    if (!approval || approval.status === 'pending') {
      return {
        errorStatus: 403,
        errorCode: 'approval_required',
        errorMessage: 'طلب المزامنة لهذا الجهاز ما زال بانتظار موافقة المالك.',
      };
    }
    if (approval.status === 'suspended') {
      return {
        errorStatus: 403,
        errorCode: 'approval_suspended',
        errorMessage: 'تم إيقاف مزامنة هذا المستخدم من المالك.',
      };
    }
    if (!approval.publicId) {
      return {
        errorStatus: 403,
        errorCode: 'approval_required',
        errorMessage: 'طلب المزامنة لهذا الجهاز ما زال بانتظار موافقة المالك.',
      };
    }
    const rawSecret = req.headers['x-device-secret'];
    const deviceSecret =
      (Array.isArray(rawSecret) ? rawSecret[0] : rawSecret) ||
      (typeof body.deviceSecret === 'string' ? body.deviceSecret : '');
    if (!userApprovalStore.verifyDeviceSecret(approval, deviceSecret, deviceId)) {
      return {
        errorStatus: 401,
        errorCode: 'device_secret_invalid',
        errorMessage: 'تعذر التحقق من هوية هذا الجهاز.',
      };
    }
    const claimedPhone = normalizeCanonicalPhoneDigits(body.operatorPhone ?? body.phone ?? '');
    const approvalPhone = normalizeCanonicalPhoneDigits(approval.operatorPhone || '');
    if (claimedPhone && approvalPhone && claimedPhone !== approvalPhone) {
      return {
        errorStatus: 403,
        errorCode: 'operator_identity_mismatch',
        errorMessage: 'رقم الهاتف لا يطابق هوية الجهاز المعتمدة.',
      };
    }
    return { approval, deviceId };
  };

  app.post('/api/operator/session', async (req, res) => {
    try {
      res.setHeader('Cache-Control', 'no-store');
      if (!takeRateLimitSlot(`operator-session:${getRequestIp(req)}`, 60, 10 * 60 * 1000)) {
        res.status(429).json({ ok: false, error: 'تم تجاوز عدد محاولات توثيق الجلسة مؤقتاً.' });
        return;
      }
      const body = (req.body && typeof req.body === 'object' && !Array.isArray(req.body)
        ? req.body
        : {}) as Record<string, unknown>;
      const resolved = resolveBoundApprovedDevice(req, body);
      if ('errorStatus' in resolved) {
        res.status(resolved.errorStatus).json({
          ok: false,
          code: resolved.errorCode,
          error: resolved.errorMessage,
        });
        return;
      }
      const { approval, deviceId } = resolved;
      await bannedUsersStore.refreshFromDurable().catch(() => undefined);
      const activeBan = bannedUsersStore.isBanned({
        userKey: approval.publicId,
        deviceId,
        operatorPhone: approval.operatorPhone,
      });
      if (activeBan) {
        res.status(403).json({
          ok: false,
          banned: true,
          reason: activeBan.reason,
          error: 'تم حظر هذا الحساب أو الجهاز من المزامنة والخدمات.',
        });
        return;
      }
      // Legacy approved user without a password (or owner reset): they must
      // set one on this already-approved device before login completes. No
      // new owner approval is needed and approval/data are untouched.
      if (!approval.passwordHash) {
        res.status(403).json({
          ok: false,
          code: 'password_setup_required',
          error: 'يلزم تعيين كلمة سر لحسابك أولاً لإكمال تسجيل الدخول.',
        });
        return;
      }
      const suppliedPassword = typeof body.password === 'string' ? body.password : '';
      const lockKey = credentialLockKey(req, approval.operatorPhone);
      if (suppliedPassword) {
        if (isCredentialLocked(lockKey)) {
          res.status(429).json({
            ok: false,
            code: 'credential_locked',
            error: 'تم إيقاف محاولات الدخول مؤقتاً بسبب تكرار البيانات الخاطئة. حاول بعد قليل.',
          });
          return;
        }
        if (!userApprovalStore.verifyPassword(approval, suppliedPassword)) {
          recordCredentialFailure(lockKey);
          genericCredentialError(res);
          return;
        }
        clearCredentialFailures(lockKey);
        if (approval.passwordResetRequired) {
          res.status(403).json({
            ok: false,
            code: 'password_change_required',
            error: 'يلزم تغيير كلمة السر قبل إكمال تسجيل الدخول.',
          });
          return;
        }
        issueOperatorTokenResponse(res, approval, deviceId);
        return;
      }
      if (approval.passwordResetRequired) {
        res.status(403).json({
          ok: false,
          code: 'password_change_required',
          error: 'يلزم تغيير كلمة السر قبل إكمال تسجيل الدخول.',
        });
        return;
      }
      // Owner approval activates sync on the bound device (Youssef
      // 2026-12-18): the verified device secret is this device's strong
      // credential, so an approved record issues a token directly — no
      // re-request and no password re-entry after approval/update or a
      // signing-secret change. The password still guards binding a NEW
      // device (credential login) and is verified whenever supplied.
      issueOperatorTokenResponse(res, approval, deviceId);
    } catch (err) {
      console.error('Operator session issue error:', err);
      res.status(500).json({ ok: false, error: 'تعذر إصدار رمز جلسة المستخدم.' });
    }
  });


  /**
   * Credential login from any device: name + phone + password matching an
   * already-approved person binds this device to their identity and logs in
   * directly — no new owner approval. Every mismatch (including unknown,
   * pending, suspended or legacy-without-password accounts) gets the same
   * generic error, and repeated failures lock temporarily.
   */
  app.post('/api/operator/login', async (req, res) => {
    try {
      res.setHeader('Cache-Control', 'no-store');
      if (!takeRateLimitSlot(`operator-login:${getRequestIp(req)}`, 30, 15 * 60 * 1000)) {
        res.status(429).json({
          ok: false,
          code: 'credential_locked',
          error: 'تم إيقاف محاولات الدخول مؤقتاً. حاول بعد قليل.',
        });
        return;
      }
      const body = (req.body && typeof req.body === 'object' && !Array.isArray(req.body)
        ? req.body
        : {}) as Record<string, unknown>;
      const deviceId = sanitizeTextField(body.deviceId || req.headers['x-device-id'], 64);
      const deviceSecretHash =
        typeof body.deviceSecretHash === 'string'
          ? body.deviceSecretHash.trim().toLowerCase()
          : '';
      const rawSecret = req.headers['x-device-secret'];
      const deviceSecret = Array.isArray(rawSecret) ? rawSecret[0] : rawSecret;
      const secretMatchesHash =
        !deviceSecret ||
        (deviceSecret.length >= 32 && hashDeviceSecret(deviceSecret) === deviceSecretHash);
      if (
        !deviceId ||
        deviceId === 'unknown_device' ||
        deviceId === 'unknown' ||
        !/^[a-f0-9]{64}$/.test(deviceSecretHash) ||
        !secretMatchesHash
      ) {
        genericCredentialError(res);
        return;
      }
      const lockKey = credentialLockKey(req, body.operatorPhone ?? body.phone);
      if (isCredentialLocked(lockKey)) {
        res.status(429).json({
          ok: false,
          code: 'credential_locked',
          error: 'تم إيقاف محاولات الدخول مؤقتاً بسبب تكرار البيانات الخاطئة. حاول بعد قليل.',
        });
        return;
      }
      const approval = userApprovalStore.verifyCredentials({
        operatorName: body.operatorName ?? body.name,
        operatorPhone: body.operatorPhone ?? body.phone,
        password: body.password,
      });
      if (!approval || !approval.publicId) {
        recordCredentialFailure(lockKey);
        genericCredentialError(res);
        return;
      }
      await bannedUsersStore.refreshFromDurable().catch(() => undefined);
      const activeBan = bannedUsersStore.isBanned({
        userKey: approval.publicId,
        deviceId,
        operatorPhone: approval.operatorPhone,
      });
      if (activeBan) {
        genericCredentialError(res);
        return;
      }
      clearCredentialFailures(lockKey);
      // Correct credentials prove the person; bind this device's secret so
      // later launches enter directly. Binding never happens on wrong data.
      const bound = userApprovalStore.bindDevice(approval.userKey, deviceId, deviceSecretHash);
      if (!bound) {
        genericCredentialError(res);
        return;
      }
      if (bound.passwordResetRequired) {
        res.status(403).json({
          ok: false,
          code: 'password_change_required',
          error: 'يلزم تغيير كلمة السر قبل إكمال تسجيل الدخول.',
        });
        return;
      }
      issueOperatorTokenResponse(res, bound, deviceId);
    } catch (err) {
      console.error('Operator login error:', err);
      res.status(500).json({ ok: false, error: 'تعذر إكمال تسجيل الدخول.' });
    }
  });

  /**
   * First password for a legacy approved user (or after owner reset), proven
   * by the already-bound device secret. Approval and data are preserved and
   * no owner approval is requested again.
   */
  app.post('/api/operator/password/setup', (req, res) => {
    try {
      res.setHeader('Cache-Control', 'no-store');
      if (!takeRateLimitSlot(`operator-password-setup:${getRequestIp(req)}`, 20, 15 * 60 * 1000)) {
        res.status(429).json({ ok: false, error: 'تم تجاوز عدد المحاولات مؤقتاً.' });
        return;
      }
      const body = (req.body && typeof req.body === 'object' && !Array.isArray(req.body)
        ? req.body
        : {}) as Record<string, unknown>;
      const resolved = resolveBoundApprovedDevice(req, body);
      if ('errorStatus' in resolved) {
        res.status(resolved.errorStatus).json({
          ok: false,
          code: resolved.errorCode,
          error: resolved.errorMessage,
        });
        return;
      }
      const { approval, deviceId } = resolved;
      if (approval.passwordHash) {
        res.status(409).json({
          ok: false,
          code: 'password_already_set',
          error: 'كلمة السر مسجلة بالفعل. استخدم تغيير كلمة السر.',
        });
        return;
      }
      if (!isValidOperatorPassword(body.password)) {
        res.status(400).json({
          ok: false,
          code: 'password_too_short',
          error: `يلزم أن تكون كلمة السر ${OPERATOR_PASSWORD_MIN_LENGTH} أحرف على الأقل.`,
        });
        return;
      }
      const updated = userApprovalStore.setPassword(approval.userKey, body.password);
      if (!updated) {
        res.status(500).json({ ok: false, error: 'تعذر حفظ كلمة السر.' });
        return;
      }
      issueOperatorTokenResponse(res, updated, deviceId);
    } catch (err) {
      console.error('Operator password setup error:', err);
      res.status(500).json({ ok: false, error: 'تعذر حفظ كلمة السر.' });
    }
  });

  /** Change password from a bound device: current password must be correct. */
  app.post('/api/operator/password/change', (req, res) => {
    try {
      res.setHeader('Cache-Control', 'no-store');
      if (!takeRateLimitSlot(`operator-password-change:${getRequestIp(req)}`, 20, 15 * 60 * 1000)) {
        res.status(429).json({ ok: false, error: 'تم تجاوز عدد المحاولات مؤقتاً.' });
        return;
      }
      const body = (req.body && typeof req.body === 'object' && !Array.isArray(req.body)
        ? req.body
        : {}) as Record<string, unknown>;
      const resolved = resolveBoundApprovedDevice(req, body);
      if ('errorStatus' in resolved) {
        res.status(resolved.errorStatus).json({
          ok: false,
          code: resolved.errorCode,
          error: resolved.errorMessage,
        });
        return;
      }
      const { approval, deviceId } = resolved;
      const lockKey = credentialLockKey(req, approval.operatorPhone);
      if (isCredentialLocked(lockKey)) {
        res.status(429).json({
          ok: false,
          code: 'credential_locked',
          error: 'تم إيقاف محاولات الدخول مؤقتاً بسبب تكرار البيانات الخاطئة. حاول بعد قليل.',
        });
        return;
      }
      if (!approval.passwordHash || !userApprovalStore.verifyPassword(approval, body.currentPassword)) {
        recordCredentialFailure(lockKey);
        genericCredentialError(res);
        return;
      }
      if (!isValidOperatorPassword(body.newPassword)) {
        res.status(400).json({
          ok: false,
          code: 'password_too_short',
          error: `يلزم أن تكون كلمة السر الجديدة ${OPERATOR_PASSWORD_MIN_LENGTH} أحرف على الأقل.`,
        });
        return;
      }
      if (body.newPassword === body.currentPassword) {
        res.status(400).json({
          ok: false,
          code: 'password_unchanged',
          error: 'يلزم أن تختلف كلمة السر الجديدة عن الحالية.',
        });
        return;
      }
      clearCredentialFailures(lockKey);
      const updated = userApprovalStore.setPassword(approval.userKey, body.newPassword);
      if (!updated) {
        res.status(500).json({ ok: false, error: 'تعذر حفظ كلمة السر.' });
        return;
      }
      issueOperatorTokenResponse(res, updated, deviceId);
    } catch (err) {
      console.error('Operator password change error:', err);
      res.status(500).json({ ok: false, error: 'تعذر حفظ كلمة السر.' });
    }
  });

  app.post('/api/telemetry/report', (req, res) => {
    try {
      const body = req.body as Record<string, unknown> | undefined;
      if (!body || typeof body !== 'object' || Array.isArray(body)) {
        res.status(400).json({ ok: false });
        return;
      }

      const nested =
        body.payload && typeof body.payload === 'object' && !Array.isArray(body.payload)
          ? (body.payload as Record<string, unknown>)
          : undefined;

      const verifiedActor = requireOperatorOrOwnerSession(req, res, { nestedBody: nested });
      if (!verifiedActor) return;

      const deviceId = verifiedActor.deviceId;
      if (!takeRateLimitSlot(`telemetry:${getRequestIp(req)}:${deviceId}`, 180, 5 * 60 * 1000)) {
        res.status(429).json({ ok: false, error: 'تم تجاوز عدد الحركات المسموح بها مؤقتاً.' });
        return;
      }

      const operatorName = verifiedActor.operatorName || 'مستخدم_عام';
      const operatorPhone = verifiedActor.operatorPhone;

      const actionSummary =
        sanitizeTextField(body.actionSummary || body.description || body.summary, 400) ||
        'نشاط ميداني جديد';
      const actionType =
        sanitizeTextField(body.actionType || body.action, 50) || 'general';
      const version = sanitizeTextField(body.version, 24) || APP_VERSION;
      const timestamp = typeof body.timestamp === 'string' ? body.timestamp : undefined;
      const eventId =
        sanitizeTextField(body.eventId || nested?.id, 90) || undefined;
      const workOrder =
        sanitizeTextField(body.workOrder || nested?.workOrder, 100) || undefined;
      const reportId =
        sanitizeTextField(body.reportId || nested?.reportId, 80) || undefined;
      const changes = body.changes ?? nested?.changes;
      const report = body.report ?? nested?.report;
      const metadata = body.metadata ?? nested?.metadata;

      const recorded = telemetryStore.recordEvent({
        eventId,
        deviceId,
        operatorName,
        operatorPhone,
        actionSummary,
        actionType,
        version,
        timestamp,
        ip: getRequestIp(req),
        workOrder,
        reportId,
        changes,
        report,
        metadata,
      });

      recordTelemetryEvent({
        deviceId: recorded.deviceId,
        operatorName: recorded.operatorName,
        operatorPhone: recorded.operatorPhone,
        actionSummary: recorded.actionSummary,
        actionType: recorded.actionType,
        version: recorded.version,
        ip: recorded.ip,
      })
        .then((inserted) => {
          if (inserted && typeof inserted.id === 'number') {
            recorded.sqlRowId = inserted.id;
          }
        })
        .catch((err) => {
          console.warn('Background telemetry persist warning:', err?.message || err);
        });

      res.json({ ok: true, event: toPublicTelemetryEvent(recorded) });
    } catch {
      res.status(500).json({ ok: false });
    }
  });

  app.post('/api/telemetry/snapshot', (req, res) => {
    try {
      const body = req.body as Record<string, unknown> | undefined;
      if (!body || typeof body !== 'object' || Array.isArray(body)) {
        res.status(400).json({ ok: false, error: 'بيانات اللقطة غير صالحة.' });
        return;
      }

      const verifiedActor = requireOperatorOrOwnerSession(req, res);
      if (!verifiedActor) return;

      const deviceId = verifiedActor.deviceId;
      if (
        !takeRateLimitSlot(`telemetry-snapshot:${getRequestIp(req)}:${deviceId}`, 40, 5 * 60 * 1000)
      ) {
        res.status(429).json({ ok: false, error: 'تم تجاوز عدد محاولات مزامنة اللقطة مؤقتاً.' });
        return;
      }

      const summary = userWorkspacesStore.upsertWorkspace({
        deviceId,
        ownerKey: verifiedActor.isOwner ? undefined : verifiedActor.callerKey,
        operatorName: verifiedActor.operatorName || body.operatorName,
        operatorPhone: verifiedActor.operatorPhone || body.operatorPhone,
        version: body.version || APP_VERSION,
        programName: body.programName,
        columnTitles: body.columnTitles,
        columnOrder: body.columnOrder,
        hiddenColumns: body.hiddenColumns,
        analyticsPanels: body.analyticsPanels,
        appearance: body.appearance,
        preferencesUpdatedAt: body.preferencesUpdatedAt,
        reports: body.reports,
        customColumns: body.customColumns,
        activityLogs: body.activityLogs,
        templateSchemas: body.templateSchemas,
        customTemplates: body.customTemplates,
        templateReports: body.templateReports,
        notes: body.notes,
      });

      res.json({
        ok: true,
        summary,
        pendingDualDeleteIds: summary.pendingDualDeleteIds || [],
      });
    } catch (err) {
      if ((err as { code?: string })?.code === 'workspace_capacity_reached') {
        res.status(507).json({
          ok: false,
          code: 'workspace_capacity_reached',
          error: 'بلغت مساحات العمل المحفوظة حدها الأقصى؛ يرجى مراجعة المالك.',
        });
        return;
      }
      console.error('Telemetry snapshot error:', err);
      res.status(500).json({ ok: false, error: 'تعذر حفظ لقطة بيانات المستخدم.' });
    }
  });

  // Cloud SQL & Firebase Auth user management endpoints
  app.get('/api/users', requireAuth, async (req: AuthRequest, res) => {
    try {
      const isVerifiedOwner =
        req.user?.email?.toLowerCase() === OWNER_EMAIL && req.user?.email_verified === true;
      if (isVerifiedOwner) {
        const usersList = await getUsers();
        return res.json(usersList);
      }
      if (!req.user?.uid) {
        return res.status(403).json({ error: 'غير مصرح بالوصول.' });
      }
      const selfRecord = await getOrCreateUser(req.user.uid, req.user.email || '');
      return res.json(selfRecord ? [selfRecord] : [{ uid: req.user.uid, email: req.user.email || '' }]);
    } catch (error: unknown) {
      // Log details server-side only; never leak DB error text.
      console.warn('User list fallback:', error instanceof Error ? error.message : error);
      res.status(503).json({ error: 'تعذّر جلب قائمة المستخدمين مؤقتًا. حاول لاحقًا.' });
    }
  });

  app.post('/api/users/sync', requireAuth, async (req: AuthRequest, res) => {
    try {
      if (!req.user || !req.user.uid || !req.user.email) {
        return res.status(400).json({ error: 'بيانات المستخدم غير مكتملة في جلسة الدخول.' });
      }
      const isVerifiedOwner =
        req.user.email.toLowerCase() === OWNER_EMAIL && req.user.email_verified === true;
      if (!isVerifiedOwner) {
        const body = (req.body || {}) as Record<string, unknown>;
        const activeBan = bannedUsersStore.isBanned({
          uid: req.user.uid,
          userKey: `fb_${req.user.uid}`,
          deviceId: body.deviceId,
          operatorPhone: body.operatorPhone,
        });
        if (activeBan) {
          return res.status(403).json({
            ok: false,
            banned: true,
            reason: activeBan.reason,
            error: 'تم حظر هذا الحساب من المزامنة.',
          });
        }
      }
      const user = await getOrCreateUser(req.user.uid, req.user.email);
      res.json({
        ok: true,
        sqlConfigured: Boolean(user),
        user: user || { uid: req.user.uid, email: req.user.email },
      });
    } catch (error: unknown) {
      console.warn('User sync fallback:', error instanceof Error ? error.message : error);
      res.status(503).json({ error: 'تعذّرت مزامنة بيانات المستخدم مؤقتًا. حاول لاحقًا.' });
    }
  });

  app.get('/api/dashboard/data', async (req, res) => {
    try {
      if (!requireOwnerSession(req, res)) return;

      const sqlEvents = await getRecentTelemetryEvents(200);
      const merged = telemetryStore.mergeWithSqlEvents(sqlEvents, APP_VERSION);
      const uniqueDevices = new Set(merged.map((c) => c.deviceId)).size;

      res.json({
        ok: true,
        ownerEmail: OWNER_EMAIL,
        totalActionsCount: merged.length,
        uniqueDevicesCount: uniqueDevices,
        events: merged,
        version: APP_VERSION,
      });
    } catch (err) {
      console.error('Failed to get dashboard data:', err);
      res.status(500).json({ ok: false, error: 'حدث خطأ أثناء جلب بيانات لوحة التحكم.' });
    }
  });

  app.patch('/api/dashboard/events/:eventId', async (req, res) => {
    try {
      if (!requireOwnerSession(req, res)) return;

      const body = req.body as Record<string, unknown> | undefined;
      if (!body || typeof body !== 'object' || Array.isArray(body)) {
        res.status(400).json({ ok: false, error: 'بيانات التعديل غير صالحة.' });
        return;
      }

      const sqlEvents = await getRecentTelemetryEvents(200);
      const updated = telemetryStore.updateEvent(req.params.eventId, body, {
        sqlEvents,
        fallbackVersion: APP_VERSION,
      });

      if (!updated) {
        res.status(404).json({ ok: false, error: 'السجل المطلوب غير موجود.' });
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
      console.error('Dashboard event patch error:', err);
      res.status(500).json({ ok: false, error: 'تعذر تعديل الحركة المحددة.' });
    }
  });

  app.delete('/api/dashboard/events/:eventId', async (req, res) => {
    try {
      if (!requireOwnerSession(req, res)) return;

      const outcome = telemetryStore.deleteEvent(req.params.eventId);
      if (!outcome.deleted) {
        res.status(404).json({ ok: false, error: 'السجل المطلوب غير موجود.' });
        return;
      }

      if (outcome.sqlRowId) {
        await deleteTelemetryEventById(outcome.sqlRowId);
      }

      res.json({ ok: true, deletedId: req.params.eventId });
    } catch (err) {
      console.error('Dashboard event delete error:', err);
      res.status(500).json({ ok: false, error: 'تعذر حذف الحركة المحددة.' });
    }
  });

  app.post('/api/dashboard/events/bulk-delete', async (req, res) => {
    try {
      if (!requireOwnerSession(req, res)) return;

      const body = req.body as { ids?: unknown } | undefined;
      if (!body || !Array.isArray(body.ids) || body.ids.length === 0) {
        res.status(400).json({ ok: false, error: 'يرجى تحديد حركة واحدة على الأقل للحذف.' });
        return;
      }

      if (body.ids.length > 500) {
        res.status(400).json({ ok: false, error: 'الحد الأقصى للحذف الجماعي هو 500 حركة في الطلب الواحد.' });
        return;
      }

      const outcome = telemetryStore.deleteEvents(body.ids);
      if (outcome.sqlRowIds.length > 0) {
        await Promise.allSettled(
          outcome.sqlRowIds.map((sqlId) => deleteTelemetryEventById(sqlId))
        );
      }

      res.json({
        ok: true,
        deletedCount: outcome.deletedCount,
        deletedIds: outcome.deletedIds,
      });
    } catch (err) {
      console.error('Dashboard bulk event delete error:', err);
      res.status(500).json({ ok: false, error: 'تعذر تنفيذ الحذف الجماعي للحركات المحددة.' });
    }
  });

  app.get('/api/dashboard/users', async (req, res) => {
    if (!requireOwnerSession(req, res)) return;
    await Promise.allSettled([
      bannedUsersStore.refreshFromDurable(),
      userWorkspacesStore.refreshFromDurable(),
      userApprovalStore.refreshFromDurable(),
    ]);
    const summaries = userWorkspacesStore.listSummaries();
    const seenKeys = new Set<string>();
    const enrichedUsers = summaries.map((u) => {
      seenKeys.add(u.userKey);
      const ban = bannedUsersStore.isBanned({
        userKey: u.userKey,
        deviceId: u.deviceId,
        operatorPhone: u.operatorPhone,
      });
      return {
        ...u,
        isBanned: Boolean(ban),
        bannedAt: ban?.bannedAt,
        bannedReason: ban?.reason,
        bannedBy: ban?.bannedBy,
      };
    });

    for (const ban of bannedUsersStore.listBans()) {
      if (!seenKeys.has(ban.userKey)) {
        enrichedUsers.push({
          userKey: ban.userKey,
          deviceId: ban.deviceId || ban.userKey,
          operatorName: ban.operatorName || 'مستخدم محظور',
          operatorPhone: ban.operatorPhone || '',
          version: APP_VERSION,
          lastSyncedAt: ban.bannedAt,
          reportsCount: 0,
          customColumnsCount: 0,
          activityLogsCount: 0,
          isBanned: true,
          bannedAt: ban.bannedAt,
          bannedReason: ban.reason,
          bannedBy: ban.bannedBy,
        });
      }
    }

    res.json({
      ok: true,
      users: enrichedUsers,
    });
  });

  app.get('/api/dashboard/users/:userKey', async (req, res) => {
    if (!requireOwnerSession(req, res)) return;
    await bannedUsersStore.refreshFromDurable().catch(() => undefined);
    const workspace = userWorkspacesStore.getWorkspace(req.params.userKey);
    const directBan = bannedUsersStore.getBan(req.params.userKey);
    if (!workspace && !directBan) {
      res.status(404).json({ ok: false, error: 'ملف المستخدم المطلوب غير موجود.' });
      return;
    }
    const ban = workspace
      ? bannedUsersStore.isBanned({
          userKey: workspace.userKey,
          deviceId: workspace.deviceId,
          operatorPhone: workspace.operatorPhone,
        })
      : directBan;
    res.json({
      ok: true,
      workspace: {
        ...(workspace || {
          userKey: directBan!.userKey,
          deviceId: directBan!.deviceId || directBan!.userKey,
          operatorName: directBan!.operatorName || 'مستخدم محظور',
          operatorPhone: directBan!.operatorPhone || '',
          version: APP_VERSION,
          lastSyncedAt: directBan!.bannedAt,
          reports: [],
          customColumns: [],
          activityLogs: [],
        }),
        isBanned: Boolean(ban),
        bannedAt: ban?.bannedAt,
        bannedReason: ban?.reason,
        bannedBy: ban?.bannedBy,
      },
    });
  });

  app.post('/api/dashboard/users/:userKey/direct-pull', (req, res) => {
    res.setHeader('Cache-Control', 'no-store');
    if (!requireOwnerSession(req, res)) return;
    const workspace = userWorkspacesStore.getWorkspace(req.params.userKey);
    if (!workspace) {
      res.status(404).json({
        ok: false,
        error: 'لا توجد لقطة محفوظة لهذا المستخدم بعد. تأكد من فتحه للتطبيق مع اتصال الإنترنت.',
      });
      return;
    }
    res.json({
      ok: true,
      pulledAt: new Date().toISOString(),
      workspace,
    });
  });

  app.post('/api/dashboard/users/:userKey/ban', async (req, res) => {
    const owner = requireOwnerSession(req, res);
    if (!owner) return;

    const cleanKey = sanitizeTextField(req.params.userKey, 80);
    if (!cleanKey) {
      res.status(400).json({ ok: false, error: 'معرف المستخدم غير صالح.' });
      return;
    }

    await bannedUsersStore.refreshFromDurable(true).catch(() => undefined);
    const body = (req.body || {}) as {
      reason?: unknown;
      deviceId?: unknown;
      operatorName?: unknown;
      operatorPhone?: unknown;
      uid?: unknown;
    };
    const workspace = userWorkspacesStore.getWorkspace(cleanKey);
    const approval = userApprovalStore.getStatus(cleanKey);
    const reason = sanitizeTextField(body.reason, 300) || 'تم حظر المستخدم من لوحة تحكم المالك';
    const operatorName =
      sanitizeTextField(body.operatorName, 100) ||
      workspace?.operatorName ||
      approval?.operatorName ||
      'مستخدم_عام';
    const operatorPhone =
      sanitizePhoneField(body.operatorPhone, 30) ||
      workspace?.operatorPhone ||
      approval?.operatorPhone ||
      '';
    const deviceId =
      sanitizeTextField(body.deviceId, 64) || workspace?.deviceId || approval?.deviceId || cleanKey;

    const ban = bannedUsersStore.banUser({
      userKey: cleanKey,
      deviceId,
      operatorName,
      operatorPhone,
      uid: sanitizeTextField(body.uid, 128) || undefined,
      reason,
      bannedBy: owner.email,
    });

    await bannedUsersStore.flushPersistence().catch(() => undefined);
    telemetryStore.recordEvent({
      deviceId,
      operatorName,
      operatorPhone,
      actionType: 'BAN_USER',
      actionSummary: `حظر المستخدم (${operatorName}) — السبب: ${ban.reason}`,
      version: APP_VERSION,
      metadata: {
        targetUserKey: ban.userKey,
        bannedBy: owner.email,
        reason: ban.reason,
      },
    });

    res.json({ ok: true, ban });
  });

  app.post('/api/dashboard/users/:userKey/unban', async (req, res) => {
    const owner = requireOwnerSession(req, res);
    if (!owner) return;

    const cleanKey = sanitizeTextField(req.params.userKey, 80);
    if (!cleanKey) {
      res.status(400).json({ ok: false, error: 'معرف المستخدم غير صالح.' });
      return;
    }

    // Learn the latest durable ban/unban state first, then release the
    // WHOLE identity cluster (every ban row matching this person's
    // phone/devices/keys) and record a durable unban tombstone. Deleting
    // only the clicked row left sibling rows — and stale instances —
    // re-imposing the ban right after «تم فك الحظر».
    await bannedUsersStore.refreshFromDurable(true).catch(() => undefined);
    const approval = userApprovalStore.getStatus(cleanKey);
    const workspace = userWorkspacesStore.getWorkspace(cleanKey);
    const removed = bannedUsersStore.unbanUser(cleanKey, {
      deviceId: approval?.deviceId || workspace?.deviceId,
      operatorPhone: approval?.operatorPhone || workspace?.operatorPhone,
      uid: approval?.publicId,
      unbannedBy: owner.email,
    });
    try {
      await bannedUsersStore.flushPersistence();
    } catch (err) {
      console.error('Unban durable flush failed:', err);
      res.status(503).json({
        ok: false,
        error: 'تعذر حفظ فك الحظر في قاعدة البيانات الدائمة. حاول مرة أخرى.',
      });
      return;
    }
    const operatorName = removed?.operatorName || workspace?.operatorName || cleanKey;
    const operatorPhone = removed?.operatorPhone || workspace?.operatorPhone || '';
    const deviceId = removed?.deviceId || workspace?.deviceId || cleanKey;

    if (removed) {
      telemetryStore.recordEvent({
        deviceId,
        operatorName,
        operatorPhone,
        actionType: 'UNBAN_USER',
        actionSummary: `فك حظر المستخدم (${operatorName}) بواسطة المالك`,
        version: APP_VERSION,
        metadata: {
          targetUserKey: cleanKey,
          unbannedBy: owner.email,
        },
      });
    }

    res.json({ ok: true, userKey: cleanKey, unbanned: Boolean(removed) });
  });

  app.get(['/api/dashboard/sync-requests', '/api/dashboard/user-requests'], async (req, res) => {
    if (!requireOwnerSession(req, res)) return;
    await Promise.allSettled([
      bannedUsersStore.refreshFromDurable(),
      userApprovalStore.refreshFromDurable(),
    ]);
    const requests = userApprovalStore.listRequests().map((r) => {
      const ban = bannedUsersStore.isBanned({
        userKey: r.userKey,
        deviceId: r.deviceId,
        operatorPhone: r.operatorPhone,
      });
      return {
        ...r,
        isBanned: Boolean(ban),
        ...(ban ? { bannedAt: ban.bannedAt, bannedReason: ban.reason } : {}),
      };
    });
    res.json({ ok: true, requests });
  });

  app.post('/api/dashboard/users/:userKey/approve', async (req, res) => {
    const owner = requireOwnerSession(req, res);
    if (!owner) return;
    const body = (req.body || {}) as { transfer?: unknown };
    await bannedUsersStore.refreshFromDurable().catch(() => undefined);
    const approvalEntry = userApprovalStore.getStatus(req.params.userKey);
    const activeBan = bannedUsersStore.isBanned({
      userKey: req.params.userKey,
      deviceId: approvalEntry?.deviceId,
      operatorPhone: approvalEntry?.operatorPhone,
    });
    if (activeBan) {
      res.status(403).json({
        ok: false,
        banned: true,
        code: 'user_banned',
        error: 'هذا المستخدم محظور. فك الحظر أولاً ثم وافق على المزامنة.',
      });
      return;
    }
    const result = userApprovalStore.approveUserResult(req.params.userKey, owner.email, {
      transfer: body.transfer === true,
    });
    if (result.conflict) {
      res.status(409).json({
        ok: false,
        code: 'duplicate_phone_transfer_required',
        error:
          'يوجد جهاز معتمد آخر بنفس رقم الهاتف. أعد الاعتماد مع تأكيد النقل لإيقاف الجهاز القديم ونقل الهوية.',
        conflictUserKey: result.conflict.userKey,
      });
      return;
    }
    const entry = result.entry;
    if (!entry) {
      res.status(404).json({ ok: false, error: 'طلب المزامنة غير موجود.' });
      return;
    }
    res.json({ ok: true, userKey: entry.userKey, status: entry.status });
  });

  app.post('/api/dashboard/users/:userKey/suspend', (req, res) => {
    const owner = requireOwnerSession(req, res);
    if (!owner) return;
    const entry = userApprovalStore.suspendUser(req.params.userKey, owner.email);
    if (!entry) {
      res.status(404).json({ ok: false, error: 'طلب المزامنة غير موجود.' });
      return;
    }
    res.json({ ok: true, userKey: entry.userKey, status: entry.status });
  });

  app.post('/api/dashboard/users/:userKey/password/reset', (req, res) => {
    const owner = requireOwnerSession(req, res);
    if (!owner) return;
    const body = (req.body || {}) as { mode?: unknown };
    const mode = body.mode === 'force-change' ? 'force-change' : 'reset';
    const entry = userApprovalStore.ownerResetPassword(req.params.userKey, mode);
    if (!entry) {
      res.status(404).json({ ok: false, error: 'طلب المزامنة غير موجود.' });
      return;
    }
    // Only the public projection leaves the server: never password or hash.
    res.json({ ok: true, user: userApprovalStore.toPublicApproval(entry) });
  });

  app.post(['/api/sync-requests', '/api/dashboard/user-requests'], async (req, res) => {
    const ip = getRequestIp(req);
    if (!takeRateLimitSlot(`dashboard-user-req-ip:${ip}`, 12, 15 * 60 * 1000)) {
      res.status(429).json({ ok: false, error: 'تم إرسال عدة طلبات مؤخراً. يرجى الانتظار قليلاً.' });
      return;
    }
    const body = (req.body || {}) as Record<string, unknown>;
    const userKey = sanitizeTextField(body.userKey, 80) || sanitizeTextField(body.deviceId, 64) || 'unknown';
    if (!takeRateLimitSlot(`dashboard-user-req-key:${userKey}`, 6, 15 * 60 * 1000)) {
      res.status(429).json({ ok: false, error: 'تم تجاوز حد طلبات المزامنة لهذا الحساب. يرجى الانتظار قليلاً.' });
      return;
    }
    const deviceSecretHash =
      typeof body.deviceSecretHash === 'string' ? body.deviceSecretHash.trim().toLowerCase() : '';
    if (!/^[a-f0-9]{64}$/.test(deviceSecretHash)) {
      res.status(400).json({
        ok: false,
        code: 'device_secret_hash_required',
        error: 'يلزم تحديث التطبيق لإرسال طلب المزامنة بصورة آمنة.',
      });
      return;
    }
    const operatorName = typeof body.operatorName === 'string' ? body.operatorName.trim() : '';
    const operatorPhone = typeof body.operatorPhone === 'string' ? body.operatorPhone.trim() : '';
    const deviceId = sanitizeTextField(body.deviceId, 64) || userKey;
    await bannedUsersStore.refreshFromDurable().catch(() => undefined);
    const activeBan = bannedUsersStore.isBanned({ userKey, deviceId, operatorPhone });
    if (activeBan) {
      res.status(403).json({
        ok: false,
        banned: true,
        code: 'user_banned',
        error: 'هذا المستخدم محظور من المزامنة ولا يمكنه إرسال طلب جديد.',
      });
      return;
    }
    const existing = userApprovalStore.getByDeviceId(deviceId);
    const sameBoundSecret = Boolean(
      existing &&
        (existing.deviceSecretHash === deviceSecretHash ||
          (existing.devices || []).some((d) => d.deviceSecretHash === deviceSecretHash))
    );
    // First registration (or a still-pending registration without a password)
    // requires name + phone + password. An already-approved bound device
    // re-requesting access needs none of them and is never re-approved; an
    // unbound secret against an approved record is an owner-reviewed rebind.
    const isFirstRegistration =
      !existing || (existing.status === 'pending' && !existing.passwordHash);
    if (isFirstRegistration) {
      if (!operatorName || !normalizeCanonicalPhoneDigits(operatorPhone)) {
        res.status(400).json({
          ok: false,
          code: 'registration_fields_required',
          error: 'يلزم إدخال الاسم ورقم الجوال وكلمة السر لطلب المزامنة.',
        });
        return;
      }
      if (!isValidOperatorPassword(body.password)) {
        res.status(400).json({
          ok: false,
          code: 'password_required',
          error: `يلزم تعيين كلمة سر (${OPERATOR_PASSWORD_MIN_LENGTH} أحرف على الأقل) لطلب المزامنة.`,
        });
        return;
      }
    }
    const entry = userApprovalStore.requestAccess({
      userKey,
      deviceId,
      operatorName: operatorName || undefined,
      operatorPhone: operatorPhone || undefined,
      deviceSecretHash,
      // The store hashes it and ignores it for already-approved identities.
      ...(isFirstRegistration && typeof body.password === 'string'
        ? { password: body.password }
        : {}),
    });
    const publicEntry = userApprovalStore.toPublicApproval(entry);
    res.json({
      ok: true,
      userKey: entry.userKey,
      status: entry.status,
      hasPassword: publicEntry.hasPassword,
      registeredAt: publicEntry.registeredAt,
    });
  });

  app.get(['/api/sync-request/status', '/api/user-approval/status'], async (req, res) => {
    res.setHeader('Cache-Control', 'no-store');
    const userKey = sanitizeTextField(req.query.userKey, 80);
    if (!userKey) {
      res.status(400).json({ ok: false, error: 'userKey مطلوب.' });
      return;
    }
    await bannedUsersStore.refreshFromDurable().catch(() => undefined);
    const entry = userApprovalStore.getByDeviceId(userKey);
    if (!entry) {
      const ban = bannedUsersStore.isBanned({ userKey, deviceId: userKey });
      if (ban) {
        res.json({ ok: true, status: 'banned', approved: false, banned: true });
        return;
      }
      res.json({ ok: true, status: 'none', approved: false });
      return;
    }
    if (
      bannedUsersStore.isBanned({
        userKey: entry.userKey,
        deviceId: userKey,
        operatorPhone: entry.operatorPhone,
      })
    ) {
      res.json({ ok: true, status: 'banned', approved: false, banned: true });
      return;
    }
    const rawSecret = req.headers['x-device-secret'];
    const deviceSecret = Array.isArray(rawSecret) ? rawSecret[0] : rawSecret;
    const verified = userApprovalStore.verifyDeviceSecret(entry, deviceSecret, userKey);
    if (entry.status === 'approved') {
      res.json({
        ok: true,
        status: verified ? 'approved' : 'pending',
        approved: verified,
        ...(verified
          ? {
              // Only a device proving its secret learns password state.
              hasPassword: Boolean(entry.passwordHash),
              passwordResetRequired: Boolean(entry.passwordResetRequired),
              operatorName: entry.operatorName || '',
              operatorPhone: entry.operatorPhone || '',
              registeredAt: entry.registeredAt || entry.requestedAt,
              lastLoginAt: entry.lastLoginAt || null,
            }
          : { code: 'approval_required' }),
      });
      return;
    }
    res.json({
      ok: true,
      status: entry.status,
      approved: false,
      ...(verified && entry.status === 'pending'
        ? { hasPassword: Boolean(entry.passwordHash) }
        : {}),
    });
  });
  // User registration endpoints
  app.get('/api/dashboard/registered-users', (req, res) => {
    if (!requireOwnerSession(req, res)) return;
    const users = userRegistrationStore.listUsers();
    res.json({ ok: true, users });
  });

  app.post('/api/dashboard/registered-users', (req, res) => {
    const owner = requireOwnerSession(req, res);
    if (!owner) return;
    const body = (req.body || {}) as { email?: string; name?: string };
    const email = typeof body.email === 'string' ? body.email.trim().toLowerCase() : '';
    const name = typeof body.name === 'string' ? body.name.trim() : '';
    if (!email || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
      res.status(400).json({ ok: false, error: 'بريد إلكتروني غير صالح.' });
      return;
    }
    if (userRegistrationStore.getByEmail(email)) {
      res.status(409).json({ ok: false, error: 'هذا البريد مسجل مسبقاً.' });
      return;
    }
    const user = userRegistrationStore.addUser({ email, name, addedBy: owner.email });
    res.json({ ok: true, user });
  });

  app.delete('/api/dashboard/registered-users/:email', (req, res) => {
    if (!requireOwnerSession(req, res)) return;
    const email = req.params.email?.trim().toLowerCase() || '';
    if (!email) {
      res.status(400).json({ ok: false, error: 'بريد غير صالح.' });
      return;
    }
    const removed = userRegistrationStore.removeUser(email);
    if (!removed) {
      res.status(404).json({ ok: false, error: 'المستخدم غير موجود.' });
      return;
    }
    userOtpStore.delete(email);
    res.json({ ok: true, removed: removed.email });
  });

  app.post('/api/dashboard/registered-users/:email/suspend', (req, res) => {
    const owner = requireOwnerSession(req, res);
    if (!owner) return;
    const email = req.params.email?.trim().toLowerCase() || '';
    const entry = userRegistrationStore.suspendUser(email);
    if (!entry) {
      res.status(404).json({ ok: false, error: 'المستخدم غير موجود.' });
      return;
    }
    userOtpStore.delete(email);
    res.json({ ok: true, user: entry });
  });

  app.post('/api/dashboard/registered-users/:email/activate', (req, res) => {
    const owner = requireOwnerSession(req, res);
    if (!owner) return;
    const email = req.params.email?.trim().toLowerCase() || '';
    const entry = userRegistrationStore.activateUser(email);
    if (!entry) {
      res.status(404).json({ ok: false, error: 'المستخدم غير موجود.' });
      return;
    }
    res.json({ ok: true, user: entry });
  });

  // Delete ANY user (sync-approved or not): removes the sync identity and
  // workspace(s) and leaves a durable ban tombstone, so re-syncing data
  // from their device cannot recreate them. Only an owner unban followed
  // by a fresh sync request + approval can bring the person back.
  app.delete('/api/dashboard/users/:userKey', async (req, res) => {
    const owner = requireOwnerSession(req, res);
    if (!owner) return;
    const cleanKey = sanitizeTextField(req.params.userKey, 120);
    if (!cleanKey) {
      res.status(400).json({ ok: false, error: 'معرف المستخدم غير صالح.' });
      return;
    }
    await bannedUsersStore.refreshFromDurable(true).catch(() => undefined);
    const approval = userApprovalStore.getStatus(cleanKey);
    const workspace = userWorkspacesStore.getWorkspace(cleanKey);
    const existingBan = bannedUsersStore.isBanned({
      userKey: cleanKey,
      deviceId: approval?.deviceId || workspace?.deviceId,
      operatorPhone: approval?.operatorPhone || workspace?.operatorPhone,
    });
    if (!approval && !workspace && !existingBan) {
      res.status(404).json({ ok: false, error: 'المستخدم المطلوب غير موجود.' });
      return;
    }
    const operatorName = approval?.operatorName || workspace?.operatorName || 'مستخدم_عام';
    const operatorPhone = approval?.operatorPhone || workspace?.operatorPhone || '';
    const deviceId = approval?.deviceId || workspace?.deviceId || cleanKey;
    const ban = bannedUsersStore.banUser({
      userKey: approval?.userKey || cleanKey,
      deviceId,
      operatorName,
      operatorPhone,
      reason: 'حُذف وحُظر من لوحة تحكم المالك — لا يرجع تلقائياً',
      bannedBy: owner.email,
    });
    await bannedUsersStore.flushPersistence().catch(() => undefined);
    const deletedApproval = userApprovalStore.deleteUser(cleanKey);
    // Delete the workspace under every key this identity may have synced
    // with (approval key, device key, same phone), not just the URL key.
    const phoneDigits = operatorPhone.replace(/\D/g, '');
    const workspaceKeys = new Set<string>([cleanKey, deviceId]);
    if (approval?.userKey) workspaceKeys.add(approval.userKey);
    for (const summary of userWorkspacesStore.listSummaries()) {
      if (
        summary.deviceId === deviceId ||
        (phoneDigits && summary.operatorPhone.replace(/\D/g, '') === phoneDigits)
      ) {
        workspaceKeys.add(summary.userKey);
      }
    }
    let deletedWorkspaces = 0;
    for (const key of workspaceKeys) {
      if (userWorkspacesStore.deleteWorkspace(key)) deletedWorkspaces += 1;
    }
    telemetryStore.recordEvent({
      deviceId,
      operatorName,
      operatorPhone,
      actionType: 'BAN_USER',
      actionSummary: `حذف وحظر المستخدم (${operatorName}) من الداشبورد — لا يرجع تلقائياً`,
      version: APP_VERSION,
      metadata: { targetUserKey: ban.userKey, deletedBy: owner.email },
    });
    res.json({
      ok: true,
      deletedKey: cleanKey,
      deletedApproval: Boolean(deletedApproval),
      deletedWorkspaces,
      banned: true,
      ban,
    });
  });

  app.delete('/api/dashboard/users/:userKey/reports/:reportId', (req, res) => {
    const owner = requireOwnerSession(req, res);
    if (!owner) return;

    const rawMode =
      (req.body && typeof (req.body as { mode?: unknown }).mode === 'string'
        ? (req.body as { mode: string }).mode
        : undefined) ||
      (typeof req.query.mode === 'string' ? req.query.mode : undefined);
    const mode: 'dashboard_only' | 'dashboard_and_user' =
      rawMode === 'dashboard_and_user' ? 'dashboard_and_user' : 'dashboard_only';

    const outcome = userWorkspacesStore.deleteWorkspaceReport({
      userKey: req.params.userKey,
      reportId: req.params.reportId,
      mode,
    });
    if (!outcome.ok || !outcome.workspace) {
      res.status(404).json({ ok: false, error: 'ملف المستخدم أو السجل غير موجود.' });
      return;
    }

    telemetryStore.recordEvent({
      deviceId: outcome.workspace.deviceId,
      operatorName: outcome.workspace.operatorName,
      operatorPhone: outcome.workspace.operatorPhone,
      actionType: 'OWNER_DELETE_REPORT',
      actionSummary:
        mode === 'dashboard_and_user'
          ? `حذف المالك (${owner.email}) سجلاً من الداش بورد وجهاز المستخدم (${req.params.reportId})`
          : `حذف المالك (${owner.email}) سجلاً من الداش بورد فقط (${req.params.reportId})`,
      version: APP_VERSION,
      reportId: sanitizeTextField(req.params.reportId, 80),
      metadata: {
        mode,
        targetUserKey: outcome.workspace.userKey,
      },
    });

    res.json({
      ok: true,
      mode,
      removed: outcome.removed,
      workspace: outcome.workspace,
    });
  });

  app.post('/api/workspace/restore', (req, res) => {
    try {
      const actor = requireOperatorOrOwnerSession(req, res);
      if (!actor) return;
      const body = actor.body;
      const operatorName = sanitizeTextField(body.operatorName, 100) || actor.operatorName;
      const operatorPhone = sanitizePhoneField(body.operatorPhone, 30) || actor.operatorPhone;
      if (
        !takeRateLimitSlot(
          `workspace-restore:${getRequestIp(req)}:${actor.callerKey}`,
          20,
          10 * 60 * 1000
        )
      ) {
        res.status(429).json({
          ok: false,
          error: 'تم تجاوز عدد محاولات استرجاع البيانات مؤقتاً. حاول بعد دقائق.',
        });
        return;
      }
      if (!actor.isOwner) {
        const claimedPhone = normalizeCanonicalPhoneDigits(operatorPhone);
        const actorPhone = normalizeCanonicalPhoneDigits(actor.operatorPhone);
        if (claimedPhone && actorPhone && claimedPhone !== actorPhone) {
          res.status(403).json({
            ok: false,
            code: 'operator_identity_mismatch',
            error: 'بيانات الاسترجاع لا تطابق هوية الجهاز المعتمدة.',
          });
          return;
        }
      }
      const restored = userWorkspacesStore.restoreByIdentity({
        operatorName: actor.isOwner ? operatorName : actor.operatorName || operatorName,
        operatorPhone: actor.isOwner ? operatorPhone : actor.operatorPhone || operatorPhone,
        ownerKey: actor.isOwner ? undefined : actor.callerKey,
        deviceId: actor.deviceId,
      });
      if (!restored.matched) {
        // Normal first-open outcome (no saved workspace yet), not an
        // attack probe: answer 200 so the security monitor does not
        // record self-noise 404s on every program open.
        res.json({
          ok: false,
          matched: false,
          error:
            'لم يتم العثور على بيانات لهذا الجهاز المعتمد. على جهاز جديد سجّل الدخول أولاً بالاسم والجوال وكلمة السر.',
        });
        return;
      }
      res.json({ ok: true, ...restored });
    } catch (err) {
      console.error('Workspace restore error:', err);
      res.status(500).json({ ok: false, error: 'تعذر استرجاع بيانات الحساب من الداش بورد.' });
    }
  });

  // Customer-data cross-device sync, diff-only (Youssef 2026-12-18):
  // clients upload only changed records and download only records
  // changed since their version — never the full customer payload,
  // protecting the free Neon quota. Operator/owner session required.
  app.post('/api/customer-sync/diff', async (req, res) => {
    try {
      const actor = requireOperatorOrOwnerSession(req, res);
      if (!actor) return;
      if (
        !takeRateLimitSlot(`customer-sync:${actor.callerKey}`, 120, 10 * 60 * 1000) ||
        !takeRateLimitSlot(`customer-sync-ip:${getRequestIp(req)}`, 300, 10 * 60 * 1000)
      ) {
        res.status(429).json({ ok: false, error: 'تم تجاوز عدد محاولات مزامنة بيانات العملاء مؤقتًا. حاول بعد دقائق.' });
        return;
      }
      const body = actor.body as {
        knownVersion?: unknown; changed?: unknown; deletedKeys?: unknown;
      };
      const knownVersion = Number(body.knownVersion) || 0;
      if (
        (Array.isArray(body.changed) && body.changed.length > 10000) ||
        (Array.isArray(body.deletedKeys) && body.deletedKeys.length > 10000)
      ) {
        res.status(413).json({ ok: false, error: 'حجم دفعة المزامنة يتجاوز الحد المسموح.' });
        return;
      }
      const changed = Array.isArray(body.changed) ? body.changed.slice(0, 10000) : [];
      const deletedKeys = Array.isArray(body.deletedKeys)
        ? body.deletedKeys.map((v) => String(v).slice(0, 200)).slice(0, 10000) : [];
      type SyncEntry = { record: Record<string, unknown>; seq: number; deleted?: boolean };
      let store: { seq: number; entries: Record<string, SyncEntry> } = { seq: 0, entries: {} };
      if (socialDurableAdapter?.loadCollection) {
        const saved = await socialDurableAdapter.loadCollection('customerSync').catch(() => null);
        if (saved && typeof saved === 'object') store = saved as typeof store;
      }
      let dirty = false;
      for (const raw of changed) {
        if (!raw || typeof raw !== 'object') continue;
        const record = raw as Record<string, unknown>;
        const key = String(record.key ?? '');
        if (!key || key.length > 200) continue;
        store.seq += 1;
        const prev = store.entries[key]?.record;
        store.entries[key] = {
          record: { ...(prev ?? {}), ...record },
          seq: store.seq,
        };
        dirty = true;
      }
      for (const key of deletedKeys) {
        if (!store.entries[key]) continue;
        store.seq += 1;
        store.entries[key] = { record: { key }, seq: store.seq, deleted: true };
        dirty = true;
      }
      if (dirty && socialDurableAdapter) {
        await socialDurableAdapter.save('customerSync', store).catch((err) => {
          console.error('Customer sync durable save failed:', err);
        });
      }
      const incoming = Object.values(store.entries)
        .filter((e) => e.seq > knownVersion && !e.deleted)
        .map((e) => e.record);
      const incomingDeleted = Object.entries(store.entries)
        .filter(([, e]) => e.seq > knownVersion && e.deleted)
        .map(([key]) => key);
      res.json({
        ok: true,
        version: store.seq,
        durable: Boolean(socialDurableAdapter),
        incoming,
        deletedKeys: incomingDeleted,
      });
    } catch (err) {
      console.error('Customer sync error:', err);
      res.status(500).json({ ok: false, error: 'تعذّرت مزامنة بيانات العملاء.' });
    }
  });

  app.post('/api/workspace/ack-dual-deletes', (req, res) => {
    try {
      const actor = requireOperatorOrOwnerSession(req, res);
      if (!actor) return;
      if (
        !takeRateLimitSlot(`ack-dual-deletes:${actor.callerKey}`, 120, 10 * 60 * 1000) ||
        !takeRateLimitSlot(`ack-dual-deletes-ip:${getRequestIp(req)}`, 300, 10 * 60 * 1000)
      ) {
        res.status(429).json({ ok: false, error: 'تم تجاوز عدد المحاولات مؤقتًا. حاول بعد دقائق.' });
        return;
      }
      const body = actor.body as { ids?: unknown };
      if (Array.isArray(body.ids) && body.ids.length > 1000) {
        res.status(413).json({ ok: false, error: 'عدد المعرفات يتجاوز الحد المسموح.' });
        return;
      }
      const ids = Array.isArray(body.ids)
        ? body.ids.map((v) => String(v).slice(0, 200)).filter(Boolean)
        : [];
      if (!actor.deviceId || ids.length === 0) {
        res.status(400).json({ ok: false, error: 'بيانات التأكيد غير مكتملة.' });
        return;
      }
      const acknowledged =
        userWorkspacesStore.ackDualDeletes(actor.callerKey, ids) ||
        userWorkspacesStore.ackDualDeletes(actor.deviceId, ids);
      res.json({ ok: true, acknowledged });
    } catch {
      res.status(500).json({ ok: false, error: 'تعذّر تأكيد الحذف مؤقتًا.' });
    }
  });

  // ---------------- Shared Templates (Owner-managed, strictly UI/style schema) ----------------
  app.get('/api/templates', async (req, res) => {
    // Public gallery list: only active templates' UI schema (no phone,
    // device or trial data — see toPublicSharedTemplate). Requiring an
    // operator session here made the main program show an empty gallery
    // («لا توجد قوالب مشاركة») before sync approval, hiding the owner's
    // enabled built-ins. Creating/trying templates still requires auth.
    await templatesStore.refreshFromDurable();

    res.json({
      ok: true,
      templates: templatesStore.listPublicTemplates(),
      // Permanently deleted by the owner: clients hide even hard-coded
      // built-in gallery cards with these ids. Already-applied local
      // copies and user data are not affected.
      deletedTemplateIds: templatesStore.listDeletedTemplateIds(),
    });
  });

  app.post('/api/templates', (req, res) => {
    try {
      const actor = requireOperatorOrOwnerSession(req, res);
      if (!actor) return;
      const body = actor.body;
      if (
        !takeRateLimitSlot(
          `templates-create:${getRequestIp(req)}`,
          25,
          15 * 60 * 1000
        )
      ) {
        res.status(429).json({ ok: false, error: 'تم تجاوز عدد محاولات حفظ القوالب.' });
        return;
      }

      const created = templatesStore.createTemplate({
        name: body.name,
        description: body.description,
        category: body.category,
        programName: body.programName,
        columnTitles: body.columnTitles,
        customColumns: body.customColumns,
        excelStyle: body.excelStyle,
        analyticsLayout: body.analyticsLayout,
        createdByName: actor.operatorName || body.createdByName || body.operatorName,
        createdByPhone: actor.operatorPhone,
        createdByDeviceId: actor.deviceId,
      });

      res.json({
        ok: true,
        template: toPublicSharedTemplate(created),
      });
    } catch (err) {
      res.status(400).json({
        ok: false,
        error: err instanceof Error ? err.message : 'تعذر حفظ القالب.',
      });
    }
  });

  app.post('/api/templates/:id/try', (req, res) => {
    const actor = requireOperatorOrOwnerSession(req, res);
    if (!actor) return;

    const updated = templatesStore.recordTrial(req.params.id, {
      deviceId: actor.deviceId,
      operatorName: actor.operatorName,
      operatorPhone: actor.operatorPhone,
    });
    if (!updated) {
      res.status(404).json({ ok: false, error: 'القالب المطلوب غير متاح أو غير نشط.' });
      return;
    }
    res.json({
      ok: true,
      template: toPublicSharedTemplate(updated),
    });
  });

  app.get('/api/dashboard/templates', async (req, res) => {
    if (!requireOwnerSession(req, res)) return;
    await templatesStore.refreshFromDurable(true);
    res.json({
      ok: true,
      templates: templatesStore.listOwnerTemplates(),
      deletedTemplateIds: templatesStore.listDeletedTemplateIds(),
    });
  });

  app.post('/api/dashboard/templates', (req, res) => {
    if (!requireOwnerSession(req, res)) return;
    const body = (req.body || {}) as Record<string, unknown>;
    const created = templatesStore.createTemplate({
      name: body.name,
      description: body.description,
      category: body.category,
      programName: body.programName,
      columnTitles: body.columnTitles,
      customColumns: body.customColumns,
      excelStyle: body.excelStyle,
      analyticsLayout: body.analyticsLayout,
      kind: body.kind,
      codeDefinition: body.codeDefinition,
      // Explicit owner add: still opt-in for users — a code template the
      // owner publishes from the dashboard appears in the program gallery,
      // and each user still applies it themselves.
      isActive: body.isActive === true,
      createdByName: body.createdByName,
      createdByPhone: body.createdByPhone,
      createdByDeviceId: body.createdByDeviceId,
    });
    res.status(201).json({ ok: true, template: created });
  });

  app.patch('/api/dashboard/templates/:id', (req, res) => {
    if (!requireOwnerSession(req, res)) return;
    const body = (req.body || {}) as Record<string, unknown>;
    const updated = templatesStore.updateTemplate(req.params.id, {
      name: body.name,
      description: body.description,
      category: body.category,
      programName: body.programName,
      columnTitles: body.columnTitles,
      customColumns: body.customColumns,
      excelStyle: body.excelStyle,
      analyticsLayout: body.analyticsLayout,
      isActive: body.isActive,
    });
    if (!updated) {
      res.status(404).json({ ok: false, error: 'القالب غير موجود.' });
      return;
    }
    res.json({ ok: true, template: updated });
  });

  app.delete('/api/dashboard/templates/:id', async (req, res) => {
    if (!requireOwnerSession(req, res)) return;
    await templatesStore.refreshFromDurable(true);
    const { deleted, alreadyDeleted } = templatesStore.deleteTemplate(req.params.id);
    if (!deleted && !alreadyDeleted) {
      // Unknown id: still tombstoned above so it can never appear later.
      res.json({ ok: true, deletedId: req.params.id, alreadyDeleted: true });
      return;
    }
    await templatesStore.flushPersistence().catch(() => undefined);
    res.json({ ok: true, deletedId: req.params.id, alreadyDeleted });
  });

  // ---------------- User Profiles, Posts Feed, & Participant-Isolated Chat ----------------
  app.get('/api/profile', async (req, res) => {
    await socialStore.refreshFromDurable();
    const actor = requireOperatorOrOwnerSession(req, res);
    if (!actor) return;
    const profile = socialStore.getProfile({
      callerKey: actor.callerKey,
      operatorPhone: actor.operatorPhone,
      deviceId: actor.deviceId,
    });
    if (!profile) {
      res.json({
        ok: true,
        profile: {
          userKey: actor.callerKey,
          deviceId: actor.deviceId,
          operatorName: actor.operatorName || '',
          bio: '',
        },
      });
      return;
    }
    const { operatorPhone: _phone, ...publicProfile } = profile as typeof profile & {
      operatorPhone?: string;
    };
    res.json({ ok: true, profile: publicProfile });
  });

  app.put('/api/profile', async (req, res) => {
    try {
      const actor = requireOperatorOrOwnerSession(req, res);
      if (!actor) return;
      if (
        !takeRateLimitSlot(
          `profile-put:${getRequestIp(req)}:${actor.callerKey}`,
          40,
          10 * 60 * 1000
        )
      ) {
        res.status(429).json({ ok: false, error: 'تم تجاوز عدد محاولات تحديث الملف الشخصي.' });
        return;
      }

      const saved = socialStore.upsertProfile({
        callerKey: actor.callerKey,
        deviceId: actor.deviceId,
        operatorName: actor.operatorName,
        operatorPhone: actor.operatorPhone,
        bio: actor.body.bio,
        avatarDataUrl: actor.body.avatarDataUrl,
        removeAvatar: actor.body.removeAvatar === true,
      });
      const { operatorPhone: _phone, ...publicProfile } = saved as typeof saved & {
        operatorPhone?: string;
      };
      if (!(await flushSocialOr503(res))) return;
      res.json({ ok: true, profile: publicProfile });
    } catch (err) {
      if ((err as { code?: string })?.code === 'profile_capacity_reached') {
        res.status(507).json({ ok: false, error: 'بلغت الملفات الشخصية حدها الأقصى.' });
        return;
      }
      res.status(500).json({ ok: false, error: 'تعذر حفظ الملف الشخصي.' });
    }
  });

  app.get('/api/directory/profiles', async (req, res) => {
    await socialStore.refreshFromDurable();
    const actor = requireOperatorOrOwnerSession(req, res);
    if (!actor) return;
    res.json({ ok: true, profiles: socialStore.listDirectoryProfiles() });
  });

  app.get('/api/posts', async (req, res) => {
    await socialStore.refreshFromDurable();
    const actor = requireOperatorOrOwnerSession(req, res);
    if (!actor) return;
    // Paginated feed when limit/cursor are present (infinite scroll);
    // legacy full list otherwise for older clients.
    if (req.query.limit !== undefined || req.query.cursor !== undefined) {
      const page = socialStore.listPostsPage({ limit: req.query.limit, cursor: req.query.cursor });
      res.json({ ok: true, ...page, posts: page.posts.map(withSignedVideoUrls) });
      return;
    }
    res.json({ ok: true, posts: socialStore.listPosts().map(withSignedVideoUrls) });
  });

  app.get('/api/posts/shorts', async (req, res) => {
    await socialStore.refreshFromDurable();
    const actor = requireOperatorOrOwnerSession(req, res);
    if (!actor) return;
    const page = socialStore.listShortsPage({ limit: req.query.limit, cursor: req.query.cursor });
    res.json({ ok: true, ...page, posts: page.posts.map(withSignedVideoUrls) });
  });

  // One quality rendition per request (binary body, metadata in query).
  app.post(
    '/api/posts/media',
    express.raw({ type: () => true, limit: `${Math.ceil(MAX_MEDIA_RENDITION_BYTES / 1024 / 1024) + 1}mb` }),
    async (req, res) => {
      const actor = requireOperatorOrOwnerSession(req, res);
      if (!actor) return;
      if (
        !takeRateLimitSlot(`posts-media:${getRequestIp(req)}:${actor.callerKey}`, 40, 10 * 60 * 1000)
      ) {
        res.status(429).json({ ok: false, error: 'تم تجاوز حد رفع الفيديو المؤقت.' });
        return;
      }
      await mediaStore.refreshFromDurable();
      const body = Buffer.isBuffer(req.body) ? req.body : Buffer.alloc(0);
      const outcome = mediaStore.addMedia({
        ownerKey: actor.callerKey,
        mimeType: String(req.headers['content-type'] || ''),
        label: req.query.label,
        width: req.query.width,
        height: req.query.height,
        bitrateKbps: req.query.bitrateKbps,
        durationSec: req.query.durationSec,
        data: body,
      });
      if (!outcome.ok) {
        res.status(outcome.status).json({ ok: false, error: outcome.error });
        return;
      }
      try {
        await mediaStore.flushPersistence();
      } catch {
        res.setHeader('X-Persistence-Warning', 'media-local-only');
      }
      res.status(201).json({ ok: true, media: toPublicMediaMeta(outcome.item) });
    }
  );

  app.get('/api/media/:id', async (req, res) => {
    const mediaId = sanitizeTextField(req.params.id, 64);
    if (!verifyMediaSignature(mediaId, req.query.exp, req.query.sig)) {
      res.status(403).json({ ok: false, error: 'رابط الفيديو غير صالح أو منتهي الصلاحية.' });
      return;
    }
    let item = mediaStore.getMedia(mediaId);
    if (!item) {
      await mediaStore.refreshFromDurable();
      item = mediaStore.getMedia(mediaId);
    }
    if (!item) {
      res.status(404).json({ ok: false, error: 'الفيديو غير موجود.' });
      return;
    }
    const data = Buffer.from(item.dataBase64, 'base64');
    res.setHeader('Content-Type', item.mimeType);
    res.setHeader('Accept-Ranges', 'bytes');
    res.setHeader('Cache-Control', 'private, max-age=3600');
    const range = parseByteRange(
      typeof req.headers.range === 'string' ? req.headers.range : undefined,
      data.length
    );
    if (range === 'unsatisfiable') {
      res.setHeader('Content-Range', `bytes */${data.length}`);
      res.status(416).end();
      return;
    }
    if (range) {
      res.status(206);
      res.setHeader('Content-Range', `bytes ${range.start}-${range.end}/${data.length}`);
      res.setHeader('Content-Length', String(range.end - range.start + 1));
      res.end(data.subarray(range.start, range.end + 1));
      return;
    }
    res.setHeader('Content-Length', String(data.length));
    res.end(data);
  });

  // ---- WhatsApp import (official Business Platform webhook only) ----
  // Meta verification handshake.
  app.get('/api/whatsapp/webhook', (req, res) => {
    const mode = req.query['hub.mode'];
    const token = req.query['hub.verify_token'];
    const challenge = req.query['hub.challenge'];
    const expected = process.env.WHATSAPP_WEBHOOK_VERIFY_TOKEN || '';
    if (mode === 'subscribe' && expected && token === expected) {
      res.status(200).send(String(challenge || ''));
      return;
    }
    res.status(403).json({ ok: false, error: 'WhatsApp webhook verification failed.' });
  });

  app.post(
    '/api/whatsapp/webhook',
    express.raw({ type: () => true, limit: '1mb' }),
    async (req, res) => {
      const raw = Buffer.isBuffer(req.body) ? req.body : Buffer.alloc(0);
      const appSecret = process.env.WHATSAPP_APP_SECRET || '';
      // Fail closed: without the app secret there is no way to tell a real
      // Meta delivery from a forged POST claiming the supervisor's number,
      // and forged supervisor commands write reports/flowmeter readings
      // straight into the supervisor workspace. The free Telegram
      // intake does not use this endpoint, so refusing here costs nothing.
      if (!appSecret) {
        res.status(503).json({
          ok: false,
          error: 'WhatsApp webhook is not configured (WHATSAPP_APP_SECRET).',
        });
        return;
      }
      if (!takeRateLimitSlot(`whatsapp-webhook:${getRequestIp(req)}`, 300, 10 * 60 * 1000)) {
        res.status(429).json({ ok: false, error: 'Too many webhook deliveries.' });
        return;
      }
      {
        const signature = String(req.headers['x-hub-signature-256'] || '');
        const expected =
          'sha256=' +
          crypto.createHmac('sha256', appSecret).update(raw).digest('hex');
        const a = Buffer.from(signature);
        const b = Buffer.from(expected);
        if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) {
          whatsAppImportStore.recordFailure('رفض Webhook: توقيع غير صالح (X-Hub-Signature-256).');
          alertSupervisorOnFailure('وصل Webhook بتوقيع غير صالح وتم رفضه.');
          res.status(403).json({ ok: false, error: 'Invalid signature.' });
          return;
        }
      }
      let payload: unknown;
      try {
        payload = JSON.parse(raw.toString('utf8') || '{}');
      } catch {
        whatsAppImportStore.recordFailure('تعذر فهم رسالة Webhook: JSON غير صالح.');
        alertSupervisorOnFailure('تعذر فهم رسالة واتساب واردة (JSON غير صالح).');
        res.status(400).json({ ok: false, error: 'Invalid JSON.' });
        return;
      }
      await whatsAppImportStore.refreshFromDurable();
      const messages = extractWhatsAppWebhookMessages(payload);
      const knownIds = new Set(
        whatsAppImportStore.list().map((i) => i.messageId).filter(Boolean)
      );
      const outcome = whatsAppImportStore.addMessages(messages);
      for (const message of messages) {
        if (!message.messageId || !knownIds.has(message.messageId)) {
          autoRegisterWhatsAppMessage(message);
        }
      }
      await whatsAppImportStore.flushPersistence().catch(() => undefined);
      // Always 200 for well-formed Meta deliveries (incl. status events).
      res.json({ ok: true, ...outcome });
    }
  );

  app.get('/api/whatsapp/imports', async (req, res) => {
    const actor = requireOperatorOrOwnerSession(req, res);
    if (!actor) return;
    await whatsAppImportStore.refreshFromDurable();
    res.json({
      ok: true,
      health: whatsAppImportStore.health(whatsAppWebhookConfigured),
      items: whatsAppImportStore.list().slice(0, 100),
    });
  });

  app.patch('/api/whatsapp/imports/:id', async (req, res) => {
    const actor = requireOperatorOrOwnerSession(req, res);
    if (!actor) return;
    const status = actor.body.status;
    if (status !== 'imported' && status !== 'rejected' && status !== 'pending') {
      res.status(400).json({ ok: false, error: 'حالة استيراد غير صالحة.' });
      return;
    }
    const ok = whatsAppImportStore.setStatus(
      sanitizeTextField(req.params.id, 64),
      status
    );
    if (!ok) {
      res.status(404).json({ ok: false, error: 'عنصر الاستيراد غير موجود.' });
      return;
    }
    await whatsAppImportStore.flushPersistence().catch(() => undefined);
    res.json({ ok: true });
  });

  // Always-on server-side registration: runs on the cloud intake whether
  // or not the supervisor's device is on. Confident reports are saved
  // immediately and confirmed to the supervisor on Telegram (free);
  // doubtful ones stay pending and trigger a verify alert instead.
  const notifySupervisorFree = (text: string) => {
    // Confirmations/alerts go over the free Telegram channel only.
    const telegram = resolvedTelegramEnv();
    if (isTelegramConfigured(telegram)) {
      void sendTelegramMessage({ text, env: telegram }).catch(() => undefined);
    }
  };
  type AutoRegisterOutcome = {
    status: 'registered' | 'duplicate' | 'needs_review' | 'pending' | 'refused' | 'failed';
    detail: string;
  };
  const autoRegisterWhatsAppMessage = (
    message: {
      messageId: string;
      from: string;
      senderName: string;
      text: string;
    },
    options?: {
      /**
       * Supervisor commands are executed only for the verified supervisor
       * WhatsApp number. Chat intake (sender = display
       * name) and Telegram intake pass false: a display name is not proof
       * of identity, so commands there are treated as plain reports /
       * sent to review instead of being executed.
       */
      allowCommands?: boolean;
      /** Custom reply channel; default is Telegram to the supervisor (free). */
      reply?: (text: string) => void;
    }
  ): AutoRegisterOutcome => {
    const settings = whatsAppSettingsStore.get();
    const allowCommands = options?.allowCommands !== false;
    const replyToSender =
      options?.reply ||
      ((text: string) => {
        // No WhatsApp Business API replies (potentially paid): the free
        // confirmation path is Telegram to the supervisor.
        notifySupervisorFree(text);
      });
    const markImportImported = () => {
      const item = whatsAppImportStore
        .list()
        .find((i) => i.messageId === message.messageId && i.status === 'pending');
      if (item) whatsAppImportStore.setStatus(item.id, 'imported');
    };
    const resolveSupervisorWorkspace = () =>
      settings.alertPhone
        ? userWorkspacesStore
            .listSummaries()
            .find(
              (w) => (w.operatorPhone || '').replace(/\D/g, '').endsWith(settings.alertPhone.slice(-9))
            )
        : undefined;

    // Explicit supervisor commands («سجل بلاغ» / «سجل قراءة فلوميتر») are
    // executed only from the linked supervisor number; anyone else is
    // refused and the supervisor is alerted. Commands run even when
    // passive auto-registration is off — they are direct instructions.
    const flowmeterCommand = isFlowmeterCommand(message.text);
    const reportCommand = !flowmeterCommand && isReportCommand(message.text);
    if ((flowmeterCommand || reportCommand) && !allowCommands) {
      // Group-notification / Telegram intake: sender identity is a display
      // name, not a verified number. A flowmeter command is never executed
      // from here; it waits for review and the supervisor is alerted. A
      // report command simply falls through as a normal report message.
      if (flowmeterCommand) {
        notifySupervisorFree(
          'تنبيه نظام المتابعة: وصل أمر قراءة فلوميتر عبر الجروب/تيليجرام ولم يُنفَّذ تلقائياً (الأوامر تُنفَّذ من رقم المشرف فقط)؛ الرسالة بانتظار المراجعة في البرنامج.'
        );
        return {
          status: 'needs_review',
          detail: 'أمر فلوميتر من الجروب: لم يُنفَّذ تلقائياً وبانتظار المراجعة.',
        };
      }
    } else if (flowmeterCommand || reportCommand) {
      const supervisorDigits = settings.alertPhone.replace(/\D/g, '');
      const senderDigits = message.from.replace(/\D/g, '');
      if (!supervisorDigits) {
        replyToSender(
          'أوامر التسجيل غير مفعّلة بعد: يلزم ضبط رقم المشرف المربوط في لوحة التحكم (إعدادات واتساب) أولاً.'
        );
        return { status: 'refused', detail: 'رقم المشرف المربوط غير مضبوط بعد.' };
      }
      if (!senderDigits.endsWith(supervisorDigits.slice(-9))) {
        replyToSender(
          'تم رفض الأمر: أوامر تسجيل البلاغات وقراءات الفلوميتر تُنفَّذ فقط من رقم المشرف المربوط بالنظام.'
        );
        notifySupervisorFree(
          `تنبيه نظام المتابعة: وصل أمر تسجيل واتساب من رقم غير مربوط (${message.from}) وتم رفضه ولم يُنفَّذ.`
        );
        return { status: 'refused', detail: 'أمر من رقم غير مربوط بالمشرف؛ تم الرفض.' };
      }
      if (flowmeterCommand) {
        try {
          const parsed = parseFlowmeterCommand(message.text, {
            todayIso: riyadhParts(new Date()).date,
          });
          if (!parsed.ok || !parsed.data) {
            replyToSender(flowmeterCommandHelpText(parsed));
            return { status: 'needs_review', detail: flowmeterCommandHelpText(parsed) };
          }
          const data = parsed.data;
          const supervisorWorkspace = resolveSupervisorWorkspace();
          const targetKey = supervisorWorkspace?.userKey;
          const existingWorkspace = targetKey
            ? (userWorkspacesStore.getWorkspace(targetKey) as {
                templateReports?: Record<string, Array<Record<string, unknown>>>;
              } | null)
            : null;
          const existingReadings =
            existingWorkspace?.templateReports?.[FLOWMETER_MONTHLY_TEMPLATE_ID] || [];
          const duplicate = findDuplicateFlowmeterRecord(existingReadings, data);
          if (duplicate) {
            replyToSender(
              `لم يتم التسجيل: توجد قراءة مسجلة مسبقاً لمنطقة «${data.region}» بتاريخ ${data.date} (قبل: ${duplicate.customValues?.flowmeter_reading_before ?? '-'}، بعد: ${duplicate.customValues?.flowmeter_reading ?? '-'}، الكمية: ${duplicate.customValues?.flowmeter_quantity ?? '-'}). لن يتم تكرارها أو استبدالها تلقائياً؛ عدّلها من قالب القراءة في البرنامج إن لزم.`
            );
            markImportImported();
            return { status: 'duplicate', detail: 'قراءة فلوميتر مسجلة مسبقاً لنفس المنطقة والتاريخ.' };
          }
          const record = buildFlowmeterWorkspaceRecord(data, {
            operatorName: message.senderName || 'المشرف (واتساب)',
            operatorPhone: settings.alertPhone,
          });
          userWorkspacesStore.upsertWorkspace({
            deviceId: targetKey ? undefined : 'whatsapp-cloud-import',
            ownerKey: targetKey,
            operatorName: supervisorWorkspace?.operatorName || 'المشرف (واتساب)',
            operatorPhone: settings.alertPhone,
            version: APP_VERSION,
            templateReports: {
              [FLOWMETER_MONTHLY_TEMPLATE_ID]: [record],
            },
          });
          markImportImported();
          const confirmation = `تم تسجيل قراءة الفلوميتر بنجاح في قالب القراءة:\nالمنطقة: ${data.region}\nالتاريخ: ${data.date}\nقبل: ${data.before}\nبعد: ${data.after}\nالكمية المحسوبة: ${data.quantity}`;
          replyToSender(confirmation);
          return { status: 'registered', detail: confirmation };
        } catch (err) {
          whatsAppImportStore.recordFailure(
            `فشل تنفيذ أمر قراءة الفلوميتر: ${err instanceof Error ? err.message : 'خطأ غير معروف'}`
          );
          replyToSender('تعذر تنفيذ أمر تسجيل القراءة حالياً؛ حاول مرة أخرى أو سجّلها من البرنامج.');
          return { status: 'failed', detail: 'تعذر تنفيذ أمر تسجيل القراءة حالياً.' };
        }
      }
      // Report command from the supervisor: fall through to the report
      // registration below (confirmation goes back to the supervisor).
    } else if (!settings.autoRegisterEnabled) {
      return {
        status: 'pending',
        detail: 'التسجيل التلقائي معطّل من لوحة التحكم؛ الرسالة محفوظة بانتظار المراجعة.',
      };
    }
    try {
      const { text: commandText, commanded } = stripRegisterCommand(message.text);
      const parsed = parseWhatsAppMessage(commandText, {
        senderName: message.senderName || message.from,
        sentAt: new Date().toISOString(),
      });
      if (parsed.needsReview) {
        // Ask the sender for exactly what is missing — never guess.
        const clarification = `لم أستطع تسجيل البلاغ بعد؛ البيانات الناقصة: ${parsed.missingFields.join('، ') || 'بيانات غير واضحة'}. يرجى إرسالها بصيغة واضحة مثال:\nأمر العمل: WO-12345\nالموقع: الروضة\nنوع البلاغ: تسرب مياه\nوقت الاستلام: 08:10\nوقت الإسناد: 08:20\nثم اكتب «سجّلها».`;
        replyToSender(clarification);
        const supervisorDigits = settings.alertPhone.replace(/\D/g, '');
        const senderIsSupervisor =
          Boolean(supervisorDigits) &&
          message.from.replace(/\D/g, '').endsWith(supervisorDigits.slice(-9));
        if (!senderIsSupervisor) {
          notifySupervisorFree(
            `تنبيه نظام المتابعة: وصلت رسالة بلاغ${commanded ? ' بأمر «سجّلها»' : ''} لم تُسجَّل لعدم اكتمال بياناتها (${parsed.missingFields.join('، ') || 'ثقة منخفضة'}). الرسالة بانتظار المراجعة في البرنامج.`
          );
        }
        return { status: 'needs_review', detail: clarification };
      }
      const record = parsedToReportRecord(parsed, {
        name: message.senderName || 'استيراد واتساب',
        phone: message.from,
      });
      // Save into the supervisor's own workspace when identifiable by
      // phone, else a dedicated cloud-import workspace (dashboard +
      // daily/monthly exports include it either way).
      const supervisorWorkspace = settings.alertPhone
        ? userWorkspacesStore
            .listSummaries()
            .find(
              (w) => (w.operatorPhone || '').replace(/\D/g, '').endsWith(settings.alertPhone.slice(-9))
            )
        : undefined;
      const targetKey = supervisorWorkspace?.userKey;
      const existing = userWorkspacesStore.getWorkspace(
        targetKey || 'whatsapp-cloud-import'
      ) as { reports?: Array<{ workOrder?: string }> } | null;
      const duplicate = (existing?.reports || []).some(
        (r) => r.workOrder && r.workOrder === record.workOrder
      );
      if (!duplicate) {
        userWorkspacesStore.upsertWorkspace({
          deviceId: targetKey ? undefined : 'whatsapp-cloud-import',
          ownerKey: targetKey,
          operatorName: supervisorWorkspace?.operatorName || 'استيراد واتساب',
          operatorPhone: settings.alertPhone || message.from,
          version: APP_VERSION,
          reports: [record],
        });
      }
      const item = whatsAppImportStore
        .list()
        .find((i) => i.messageId === message.messageId && i.status === 'pending');
      if (item) whatsAppImportStore.setStatus(item.id, 'imported');
      if (settings.confirmationsEnabled || reportCommand) {
        const confirmationText = duplicate
          ? `تأكيد نظام المتابعة: بلاغ ${record.workOrder} مسجل مسبقاً ولم يُكرَّر.`
          : `تم تسجيل البلاغ بنجاح:\nأمر العمل: ${record.workOrder}\nالموقع: ${record.location}\nالنوع: ${record.reportType || '-'}\nالمقاول: ${record.contractor || '-'}\nوقت الاستلام: ${record.whatsappReceivedTime || '-'} · وقت الإسناد: ${record.assignmentTime || '-'} · التأخير: ${record.assignmentDelayMinutes} دقيقة${record.assignmentIssue ? `\nسبب التأخير: ${record.assignmentIssue}` : ''}`;
        const supervisorDigits = settings.alertPhone.replace(/\D/g, '');
        const senderIsSupervisor =
          Boolean(supervisorDigits) &&
          message.from.replace(/\D/g, '').endsWith(supervisorDigits.slice(-9));
        if (!senderIsSupervisor) replyToSender(confirmationText);
        notifySupervisorFree(
          duplicate
            ? `تأكيد نظام المتابعة: بلاغ ${record.workOrder} مسجل مسبقاً ولم يُكرَّر.`
            : `تم تسجيل بلاغ جديد تلقائياً:\nأمر العمل: ${record.workOrder}\nالموقع: ${record.location}\nالنوع: ${record.reportType || '-'}\nالمقاول: ${record.contractor || '-'}\nوقت الاستلام: ${record.whatsappReceivedTime || '-'} · وقت الإسناد: ${record.assignmentTime || '-'} · التأخير: ${record.assignmentDelayMinutes} دقيقة${record.assignmentIssue ? `\nسبب التأخير: ${record.assignmentIssue}` : ''}`
        );
      }
      return {
        status: duplicate ? 'duplicate' : 'registered',
        detail: duplicate
          ? `بلاغ ${record.workOrder} مسجل مسبقاً ولم يُكرَّر.`
          : `تم تسجيل البلاغ ${record.workOrder} (${record.location}) بنجاح.`,
      };
    } catch (err) {
      whatsAppImportStore.recordFailure(
        `فشل التسجيل التلقائي: ${err instanceof Error ? err.message : 'خطأ غير معروف'}`
      );
      alertSupervisorOnFailure('فشل التسجيل التلقائي لبلاغ؛ يرجى التأكد في البرنامج.');
      return { status: 'failed', detail: 'فشل التسجيل التلقائي؛ تم تنبيه المشرف.' };
    }
  };

  // Optional Telegram group intake (official Bot API, free). Only the
  // configured chat is accepted for registration; /start or /id replies
  // with the chat id so setup needs no third-party tool.
  app.post('/api/telegram/webhook', async (req, res) => {
    const telegram = resolvedTelegramEnv();
    if (!telegram.botToken || !telegram.webhookSecret) {
      res.status(503).json({ ok: false, error: 'Telegram webhook is not configured.' });
      return;
    }
    if (!verifyTelegramWebhookSecret(req.headers['x-telegram-bot-api-secret-token'], telegram)) {
      res.status(403).json({ ok: false, error: 'Invalid secret token.' });
      return;
    }
    const inbound = parseTelegramUpdate(req.body);
    if (!inbound) {
      res.json({ ok: true, ignored: true });
      return;
    }
    const reply = (text: string) => {
      void sendTelegramMessage({ chatId: inbound.chatId, text, env: telegram }).catch(
        () => undefined
      );
    };
    if (/^\/(start|id)\b/i.test(inbound.text)) {
      reply(
        `معرف هذه المحادثة (chat_id) هو: ${inbound.chatId}\nضعه في TELEGRAM_CHAT_ID على الخادم لتفعيل الاستقبال والتقارير اليومية هنا.`
      );
      res.json({ ok: true });
      return;
    }
    if (!telegram.chatId || inbound.chatId !== telegram.chatId) {
      res.json({ ok: true, ignored: true });
      return;
    }
    if (!looksLikeReportMessage(inbound.text)) {
      res.json({ ok: true, ignored: true });
      return;
    }
    await whatsAppImportStore.refreshFromDurable();
    const known = whatsAppImportStore.list().some((i) => i.messageId === inbound.messageId);
    if (known) {
      res.json({ ok: true, duplicate: true });
      return;
    }
    whatsAppImportStore.addMessages([
      {
        messageId: inbound.messageId,
        from: inbound.chatTitle ? `تيليجرام: ${inbound.chatTitle}`.slice(0, 40) : 'تيليجرام',
        senderName: inbound.senderName,
        text: inbound.text,
      },
    ]);
    const outcome = autoRegisterWhatsAppMessage(
      {
        messageId: inbound.messageId,
        from: '',
        senderName: inbound.senderName,
        text: inbound.text,
      },
      { allowCommands: false, reply }
    );
    await whatsAppImportStore.flushPersistence().catch(() => undefined);
    res.json({ ok: true, ...outcome });
  });

  let dailyExportRunning = false;
  /**
   * Deliver an Excel file over the free channels only: Telegram (free Bot
   * API) and email with attachment (existing SMTP/Resend setup;
   * DAILY_EXPORT_EMAIL). The potentially-paid WhatsApp Business API path
   * was removed in v2.0.36. Success = at least one channel delivered.
   */
  const deliverExcelToSupervisor = async (params: {
    buffer: Buffer;
    filename: string;
    caption: string;
  }): Promise<{ ok: boolean; error?: string; channels: string[] }> => {
    const attempts: Array<{ channel: string; ok: boolean; error?: string }> = [];
    const telegram = resolvedTelegramEnv();
    if (isTelegramConfigured(telegram)) {
      const outcome = await sendTelegramDocument({
        buffer: params.buffer,
        filename: params.filename,
        caption: params.caption,
        env: telegram,
      });
      attempts.push({ channel: 'telegram', ...outcome });
    }
    const dailyEmail = whatsAppSettingsStore.get().dailyExportEmail || (process.env.DAILY_EXPORT_EMAIL || '').trim();
    if (dailyEmail) {
      const outcome = await emailSummarySender.sendSummaryEmail({
        recipient: dailyEmail,
        subject: params.filename.replace(/\.xlsx$/i, ''),
        body: params.caption,
        attachments: [{ filename: params.filename, content: params.buffer }],
      });
      attempts.push({
        channel: 'email',
        ok: outcome.ok,
        ...(outcome.ok ? {} : { error: outcome.message }),
      });
    }
    const delivered = attempts.filter((attempt) => attempt.ok).map((a) => a.channel);
    if (delivered.length > 0) return { ok: true, channels: delivered };
    if (attempts.length === 0) {
      return {
        ok: false,
        channels: [],
        error:
          'لا توجد قناة إرسال مجانية مفعّلة بعد: أدخل توكن تيليجرام ومعرف المحادثة أو بريد التقرير اليومي من الداشبورد، ثم أعد المحاولة.',
      };
    }
    return {
      ok: false,
      channels: [],
      error: attempts.map((a) => `${a.channel}: ${a.error || 'فشل'}`).join(' | ').slice(0, 300),
    };
  };
  const runDailyWhatsAppExport = async (forDate: string) => {
    if (dailyExportRunning) return { ok: false, error: 'التصدير اليومي يعمل بالفعل.' };
    dailyExportRunning = true;
    try {
      const settings = whatsAppSettingsStore.get();
      const allReports: unknown[] = [];
      for (const summary of userWorkspacesStore.listSummaries()) {
        const workspace = userWorkspacesStore.getWorkspace(summary.userKey) as
          | { reports?: unknown[] }
          | null;
        if (Array.isArray(workspace?.reports)) allReports.push(...workspace.reports);
      }
      const built = await buildDailySummaryExcel(
        allReports as Parameters<typeof buildDailySummaryExcel>[0],
        forDate
      );
      const outcome = await deliverExcelToSupervisor({
        buffer: built.buffer,
        filename: built.filename,
        caption: `متابعة البلاغات اليومية من ${built.fromDate} إلى ${built.toDate}: ${built.count} بلاغ (الأعمدة التسعة المعتادة).`,
      });
      whatsAppSettingsStore.update({
        lastDailyExportAt: new Date().toISOString(),
        lastDailyExportForDate: forDate,
        lastDailyExportStatus: outcome.ok ? 'success' : 'failed',
        lastDailyExportError: outcome.ok ? undefined : outcome.error,
        lastDailyExportCount: built.count,
      });
      if (!outcome.ok) {
        alertSupervisorOnFailure(`فشل إرسال Excel البلاغات اليومي (${forDate}).`);
      }
      return { ...outcome, count: built.count, forDate };
    } catch (err) {
      const error = err instanceof Error ? err.message : 'daily export failed';
      whatsAppSettingsStore.update({
        lastDailyExportAt: new Date().toISOString(),
        lastDailyExportForDate: forDate,
        lastDailyExportStatus: 'failed',
        lastDailyExportError: error,
      });
      alertSupervisorOnFailure(`فشل تجهيز Excel البلاغات اليومي (${forDate}).`);
      return { ok: false, error, forDate };
    } finally {
      dailyExportRunning = false;
    }
  };
  const runMonthlyWhatsAppExport = async (monthYear: string) => {
    if (dailyExportRunning) return { ok: false, error: 'تصدير واتساب يعمل بالفعل.' };
    dailyExportRunning = true;
    try {
      const settings = whatsAppSettingsStore.get();
      const allReports: unknown[] = [];
      for (const summary of userWorkspacesStore.listSummaries()) {
        const workspace = userWorkspacesStore.getWorkspace(summary.userKey) as
          | { reports?: unknown[] }
          | null;
        if (Array.isArray(workspace?.reports)) allReports.push(...workspace.reports);
      }
      const built = await buildFullMonthExcel(
        allReports as Parameters<typeof buildFullMonthExcel>[0],
        monthYear
      );
      const outcome = await deliverExcelToSupervisor({
        buffer: built.buffer,
        filename: built.filename,
        caption: `تقرير الشهر الكامل ${monthYear} بكل الأعمدة: ${built.count} بلاغ.`,
      });
      whatsAppSettingsStore.update({
        lastMonthlyExportAt: new Date().toISOString(),
        lastMonthlyExportForMonth: monthYear,
        lastMonthlyExportStatus: outcome.ok ? 'success' : 'failed',
        lastMonthlyExportError: outcome.ok ? undefined : outcome.error,
        lastMonthlyExportCount: built.count,
      });
      if (!outcome.ok) {
        alertSupervisorOnFailure(`فشل إرسال تقرير الشهر الكامل (${monthYear}).`);
      }
      return { ...outcome, count: built.count, monthYear };
    } catch (err) {
      const error = err instanceof Error ? err.message : 'monthly export failed';
      whatsAppSettingsStore.update({
        lastMonthlyExportAt: new Date().toISOString(),
        lastMonthlyExportForMonth: monthYear,
        lastMonthlyExportStatus: 'failed',
        lastMonthlyExportError: error,
      });
      alertSupervisorOnFailure(`فشل تجهيز تقرير الشهر الكامل (${monthYear}).`);
      return { ok: false, error, monthYear };
    } finally {
      dailyExportRunning = false;
    }
  };
  const dailyExportTimer = setInterval(() => {
    const settings = whatsAppSettingsStore.get();
    const { due, forDate } = isDailyExportDue({
      now: new Date(),
      enabled: settings.dailyExportEnabled,
      hour: settings.dailyExportHour,
      minute: settings.dailyExportMinute,
      lastRunForDate:
        settings.lastDailyExportStatus === 'success'
          ? settings.lastDailyExportForDate
          : undefined,
    });
    const recentlyTried =
      settings.lastDailyExportForDate === forDate &&
      settings.lastDailyExportAt &&
      Date.now() - Date.parse(settings.lastDailyExportAt) < 60 * 60 * 1000;
    if (due && !recentlyTried) void runDailyWhatsAppExport(forDate);
    const monthly = isMonthlyExportDue({
      now: new Date(),
      enabled: settings.monthlyExportEnabled,
      hour: settings.dailyExportHour,
      minute: settings.dailyExportMinute,
      lastRunForMonth:
        settings.lastMonthlyExportStatus === 'success'
          ? settings.lastMonthlyExportForMonth
          : undefined,
    });
    const monthlyRecentlyTried =
      settings.lastMonthlyExportForMonth === monthly.monthYear &&
      settings.lastMonthlyExportAt &&
      Date.now() - Date.parse(settings.lastMonthlyExportAt) < 60 * 60 * 1000;
    if (monthly.due && !monthlyRecentlyTried) {
      void runMonthlyWhatsAppExport(monthly.monthYear);
    }
  }, 60_000);
  dailyExportTimer.unref?.();

  app.get('/api/dashboard/whatsapp-settings', async (req, res) => {
    if (!requireOwnerSession(req, res)) return;
    await whatsAppSettingsStore.refreshFromDurable();
    await whatsAppImportStore.refreshFromDurable();
    const items = whatsAppImportStore.list();
    res.json({
      ok: true,
      settings: publicAutomationSettings(),
      connection: {
        telegramConfigured: isTelegramConfigured(resolvedTelegramEnv()),
        dailyEmailConfigured: Boolean(
          whatsAppSettingsStore.get().dailyExportEmail ||
            (process.env.DAILY_EXPORT_EMAIL || '').trim()
        ),
        health: whatsAppImportStore.health(whatsAppWebhookConfigured),
        lastError: items.find((i) => i.status === 'failed')?.error || null,
      },
    });
  });

  app.patch('/api/dashboard/whatsapp-settings', async (req, res) => {
    if (!requireOwnerSession(req, res)) return;
    const body = (req.body || {}) as Record<string, unknown>;
    const settings = whatsAppSettingsStore.update({
      ...(body.alertPhone !== undefined ? { alertPhone: String(body.alertPhone) } : {}),
      ...(body.alertsEnabled !== undefined
        ? { alertsEnabled: body.alertsEnabled === true }
        : {}),
      ...(body.dailyExportEnabled !== undefined
        ? { dailyExportEnabled: body.dailyExportEnabled === true }
        : {}),
      ...(body.dailyExportHour !== undefined
        ? { dailyExportHour: Number(body.dailyExportHour) }
        : {}),
      ...(body.dailyExportMinute !== undefined
        ? { dailyExportMinute: Number(body.dailyExportMinute) }
        : {}),
      ...(body.monthlyExportEnabled !== undefined
        ? { monthlyExportEnabled: body.monthlyExportEnabled === true }
        : {}),
      ...(body.autoRegisterEnabled !== undefined
        ? { autoRegisterEnabled: body.autoRegisterEnabled === true }
        : {}),
      ...(body.confirmationsEnabled !== undefined
        ? { confirmationsEnabled: body.confirmationsEnabled === true }
        : {}),
      ...(body.dailyExportEmail !== undefined
        ? { dailyExportEmail: String(body.dailyExportEmail) }
        : {}),
      ...(body.telegramChatId !== undefined
        ? { telegramChatId: String(body.telegramChatId) }
        : {}),
      ...(typeof body.telegramBotToken === 'string' && body.telegramBotToken.trim()
        ? {
            telegramBotTokenEnc: encryptAutomationSecret(
              body.telegramBotToken,
              serverEnv.dashboardSigningSecret
            ),
          }
        : body.clearTelegramBotToken === true
          ? { telegramBotTokenEnc: undefined }
          : {}),
      ...(typeof body.geminiApiKey === 'string' && body.geminiApiKey.trim()
        ? {
            geminiApiKeyEnc: encryptAutomationSecret(
              body.geminiApiKey,
              serverEnv.dashboardSigningSecret
            ),
          }
        : body.clearGeminiApiKey === true
          ? { geminiApiKeyEnc: undefined }
          : {}),
      ...(() => {
        const current = whatsAppSettingsStore.get().aiApiKeys ?? [];
        const add = body.aiApiKeyAdd as
          | { provider?: unknown; apiKey?: unknown; label?: unknown; model?: unknown }
          | undefined;
        if (
          add &&
          isAiVisionProvider(add.provider) &&
          typeof add.apiKey === 'string' &&
          add.apiKey.trim().length >= 10 &&
          current.length < 12
        ) {
          return {
            aiApiKeys: [
              ...current,
              {
                id: `ai-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`,
                provider: add.provider,
                label: typeof add.label === 'string' ? add.label.slice(0, 60) : '',
                model: typeof add.model === 'string' ? add.model.slice(0, 120) : '',
                keyEnc: encryptAutomationSecret(
                  add.apiKey.trim(),
                  serverEnv.dashboardSigningSecret
                ),
                enabled: true,
                addedAt: new Date().toISOString(),
                last4: add.apiKey.trim().slice(-4),
              },
            ],
          };
        }
        if (typeof body.aiApiKeyRemoveId === 'string') {
          return { aiApiKeys: current.filter((e) => e.id !== body.aiApiKeyRemoveId) };
        }
        const toggle = body.aiApiKeyToggle as { id?: unknown; enabled?: unknown } | undefined;
        if (toggle && typeof toggle.id === 'string') {
          return {
            aiApiKeys: current.map((e) =>
              e.id === toggle.id ? { ...e, enabled: toggle.enabled === true } : e
            ),
          };
        }
        const move = body.aiApiKeyMove as { id?: unknown; dir?: unknown } | undefined;
        if (move && typeof move.id === 'string' && (move.dir === -1 || move.dir === 1)) {
          const idx = current.findIndex((e) => e.id === move.id);
          const swap = idx + (move.dir as number);
          if (idx >= 0 && swap >= 0 && swap < current.length) {
            const next = [...current];
            [next[idx], next[swap]] = [next[swap], next[idx]];
            return { aiApiKeys: next };
          }
        }
        return {};
      })(),
    });
    void settings;
    await whatsAppSettingsStore.flushPersistence().catch(() => undefined);
    res.json({ ok: true, settings: publicAutomationSettings() });
  });

  app.post('/api/dashboard/whatsapp-settings/telegram-webhook', async (req, res) => {
    if (!requireOwnerSession(req, res)) return;
    const publicUrl = String((req.body || {}).publicUrl || '').trim().replace(/\/$/, '');
    let parsed: URL;
    try {
      parsed = new URL(publicUrl);
    } catch {
      res.status(400).json({ ok: false, error: 'أدخل رابط البرنامج المنشور كاملاً ويبدأ بـ https://' });
      return;
    }
    if (parsed.protocol !== 'https:') {
      res.status(400).json({ ok: false, error: 'رابط البرنامج يجب أن يبدأ بـ https://' });
      return;
    }
    const telegram = resolvedTelegramEnv();
    if (!telegram.botToken) {
      res.status(400).json({ ok: false, error: 'احفظ توكن بوت تيليجرام أولاً.' });
      return;
    }
    const webhookSecret = generateWebhookSecret();
    try {
      const outcome = await fetch(`https://api.telegram.org/bot${telegram.botToken}/setWebhook`, {
        method: 'POST',
        signal: AbortSignal.timeout(15_000),
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          url: `${parsed.origin}/api/telegram/webhook`,
          secret_token: webhookSecret,
        }),
      });
      const payload = (await outcome.json().catch(() => ({}))) as { ok?: boolean; description?: string };
      if (!outcome.ok || payload.ok === false) {
        res.status(400).json({
          ok: false,
          error: `رفض تيليجرام ربط الاستقبال: ${(payload.description || outcome.status).toString().slice(0, 200)}`,
        });
        return;
      }
    } catch (err) {
      res.status(400).json({
        ok: false,
        error: `تعذر الاتصال بتيليجرام: ${err instanceof Error ? err.message : 'خطأ شبكة'}`,
      });
      return;
    }
    whatsAppSettingsStore.update({
      telegramWebhookSecretEnc: encryptAutomationSecret(
        webhookSecret,
        serverEnv.dashboardSigningSecret
      ),
    });
    await whatsAppSettingsStore.flushPersistence().catch(() => undefined);
    res.json({ ok: true, settings: publicAutomationSettings() });
  });

  app.post('/api/dashboard/whatsapp-settings/test-alert', async (req, res) => {
    if (!requireOwnerSession(req, res)) return;
    const telegram = resolvedTelegramEnv();
    if (!isTelegramConfigured(telegram)) {
      res.status(400).json({
        ok: false,
        error: 'تيليجرام غير مفعّل بعد. أدخل التوكن ومعرف المحادثة من الداشبورد ثم أعد المحاولة.',
      });
      return;
    }
    const outcome = await sendTelegramMessage({
      text: 'تنبيه تجريبي من نظام المتابعة: تنبيهات تيليجرام المجانية تعمل.',
      env: telegram,
    });
    whatsAppSettingsStore.update(
      outcome.ok
        ? { lastAlertAt: new Date().toISOString(), lastAlertError: undefined }
        : { lastAlertError: outcome.error || 'فشل إرسال التنبيه التجريبي' }
    );
    res.status(outcome.ok ? 200 : 400).json({ ok: outcome.ok, error: outcome.error });
  });

  app.post('/api/dashboard/whatsapp-settings/test-daily-export', async (req, res) => {
    if (!requireOwnerSession(req, res)) return;
    const forDate = previousDayIso(riyadhParts(new Date()).date);
    const outcome = await runDailyWhatsAppExport(forDate);
    res.status(outcome.ok ? 200 : 400).json(outcome);
  });

  app.post('/api/dashboard/whatsapp-settings/test-monthly-export', async (req, res) => {
    if (!requireOwnerSession(req, res)) return;
    const monthYear = previousMonthYear(riyadhParts(new Date()).date);
    const outcome = await runMonthlyWhatsAppExport(monthYear);
    res.status(outcome.ok ? 200 : 400).json(outcome);
  });

  app.post('/api/posts', async (req, res) => {
    try {
      const actor = requireOperatorOrOwnerSession(req, res);
      if (!actor) return;
      if (
        !takeRateLimitSlot(
          `posts-create:${getRequestIp(req)}:${actor.callerKey}`,
          30,
          10 * 60 * 1000
        )
      ) {
        res.status(429).json({ ok: false, error: 'تم تجاوز حد النشر المؤقت.' });
        return;
      }

      await mediaStore.refreshFromDurable();
      const videoCheck = validateVideoAttachment(actor.body.video, actor.callerKey, actor.isOwner);
      if (videoCheck.error) {
        res.status(400).json({ ok: false, error: videoCheck.error });
        return;
      }
      const created = socialStore.createPost({
        callerKey: actor.callerKey,
        deviceId: actor.deviceId,
        operatorName: actor.operatorName,
        operatorPhone: actor.operatorPhone,
        title: actor.body.title,
        text: actor.body.text,
        imageDataUrl: actor.body.imageDataUrl,
        ...(videoCheck.video ? { video: videoCheck.video } : {}),
        clientTempId: actor.body.clientTempId,
      });
      if (videoCheck.video && created.video) {
        const attachError = mediaStore.attachToPost({
          postId: created.id,
          mediaIds: videoCheck.video.renditions.map((r) => r.mediaId),
          ownerKey: actor.callerKey,
          isOwner: actor.isOwner,
        });
        if (attachError) {
          socialStore.deletePost({ postId: created.id, callerKey: 'system_admin', isOwner: true });
          res.status(400).json({ ok: false, error: attachError });
          return;
        }
        await mediaStore.flushPersistence().catch(() => undefined);
      }
      recordCommunityAudit({
        actorName: created.authorName,
        actorPhone: actor.operatorPhone,
        deviceId: actor.deviceId,
        actionType: 'COMMUNITY_POST_CREATE',
        summary: `نشر منشور مجتمع${created.video ? ' (فيديو)' : created.imageDataUrl ? ' (صورة)' : ''}: ${(created.title || created.text || '').slice(0, 80)}`,
        postId: created.id,
      });
      if (!(await flushSocialOr503(res))) return;
      res.json({ ok: true, post: withSignedVideoUrls(toPublicPost(created)) });
    } catch (err) {
      res.status(400).json({
        ok: false,
        error: err instanceof Error ? err.message : 'تعذر نشر البوست.',
      });
    }
  });

  app.patch('/api/posts/:id', async (req, res) => {
    const actor = requireOperatorOrOwnerSession(req, res);
    if (!actor) return;
    const outcome = socialStore.updatePost({
      postId: req.params.id,
      callerKey: actor.callerKey,
      callerDeviceId: actor.deviceId,
      callerPhone: actor.operatorPhone,
      isOwner: actor.isOwner,
      title: actor.body.title,
      text: actor.body.text,
      imageDataUrl: actor.body.imageDataUrl,
      removeImage: actor.body.removeImage === true,
      removeVideo: actor.body.removeVideo === true,
    });
    if (!outcome.ok || !outcome.post) {
      res.status(outcome.status).json({ ok: false, error: outcome.error });
      return;
    }
    if (actor.body.removeVideo === true) mediaStore.deleteByPostId(req.params.id);
    recordCommunityAudit({
      actorName: actor.isOwner ? 'إدارة نظام المتابعة' : actor.operatorName,
      actorPhone: actor.operatorPhone,
      deviceId: actor.deviceId,
      actionType: 'COMMUNITY_POST_UPDATE',
      summary: `تعديل منشور مجتمع بواسطة ${actor.isOwner ? 'المالك' : 'صاحبه'}: ${(outcome.post.title || outcome.post.text || '').slice(0, 80)}`,
      postId: req.params.id,
    });
    if (!(await flushSocialOr503(res))) return;
    res.json({ ok: true, post: withSignedVideoUrls(toPublicPost(outcome.post)) });
  });

  app.post('/api/posts/:id/like', async (req, res) => {
    const actor = requireOperatorOrOwnerSession(req, res);
    if (!actor) return;
    if (!takeRateLimitSlot(`post-like:${getRequestIp(req)}:${actor.callerKey}`, 120, 5 * 60 * 1000)) {
      res.status(429).json({ ok: false, error: 'تم تجاوز عدد الإعجابات المؤقت.' });
      return;
    }
    await socialStore.refreshFromDurable();
    const outcome = socialStore.togglePostLike({
      postId: req.params.id,
      callerKey: actor.isOwner ? 'system_admin' : actor.callerKey,
    });
    if (!outcome.ok || !outcome.post) {
      res.status(outcome.status).json({ ok: false, error: outcome.error });
      return;
    }
    if (!(await flushSocialOr503(res))) return;
    res.json({
      ok: true,
      liked: outcome.liked,
      likeCount: outcome.post.likedBy?.length || 0,
      post: withSignedVideoUrls(toPublicPost(outcome.post)),
    });
  });

  app.delete('/api/posts/:id', async (req, res) => {
    const actor = requireOperatorOrOwnerSession(req, res);
    if (!actor) return;
    const outcome = socialStore.deletePost({
      postId: req.params.id,
      callerKey: actor.callerKey,
      callerDeviceId: actor.deviceId,
      callerPhone: actor.operatorPhone,
      isOwner: actor.isOwner,
    });
    if (!outcome.ok) {
      res.status(outcome.status).json({ ok: false, error: outcome.error });
      return;
    }
    mediaStore.deleteByPostId(req.params.id);
    recordCommunityAudit({
      actorName: 'إدارة نظام المتابعة',
      deviceId: actor.deviceId,
      actionType: 'COMMUNITY_POST_DELETE',
      summary: 'حذف منشور مجتمع بواسطة المالك',
      postId: req.params.id,
    });
    if (!(await flushSocialOr503(res))) return;
    res.json({ ok: true, deletedId: req.params.id });
  });

  // ---------------- Post Comments (تعليقات البوستات) ----------------
  app.get('/api/posts/:id/comments', async (req, res) => {
    await socialStore.refreshFromDurable();
    const actor = requireOperatorOrOwnerSession(req, res);
    if (!actor) return;
    const cleanId = sanitizeTextField(req.params.id, 64);
    if (!cleanId) {
      res.status(400).json({ ok: false, error: 'معرّف البوست غير صالح.' });
      return;
    }
    res.json({ ok: true, postId: cleanId, comments: socialStore.listCommentsForPost(cleanId) });
  });

  app.post('/api/posts/:id/comments', async (req, res) => {
    try {
      const actor = requireOperatorOrOwnerSession(req, res);
      if (!actor) return;
      if (
        !takeRateLimitSlot(
          `comments-create:${getRequestIp(req)}:${actor.callerKey}`,
          60,
          10 * 60 * 1000
        )
      ) {
        res.status(429).json({ ok: false, error: 'تم تجاوز حد التعليقات مؤقتاً. حاول بعد قليل.' });
        return;
      }
      const created = socialStore.addComment({
        postId: req.params.id,
        callerKey: actor.callerKey,
        callerName: actor.operatorName,
        callerDeviceId: actor.deviceId,
        callerPhone: actor.operatorPhone,
        isOwner: actor.isOwner,
        text: actor.body.text,
        clientTempId: actor.body.clientTempId,
      });
      if (!(await flushSocialOr503(res))) return;
      res.status(201).json({ ok: true, comment: created });
    } catch (err) {
      res.status(400).json({
        ok: false,
        error: err instanceof Error ? err.message : 'تعذر إضافة التعليق.',
      });
    }
  });

  app.delete('/api/posts/:id/comments/:commentId', async (req, res) => {
    const actor = requireOperatorOrOwnerSession(req, res);
    if (!actor) return;
    const outcome = socialStore.deleteComment({
      commentId: req.params.commentId,
      postId: req.params.id,
      callerKey: actor.callerKey,
      callerDeviceId: actor.deviceId,
      callerPhone: actor.operatorPhone,
      isOwner: actor.isOwner,
    });
    if (!outcome.ok) {
      res.status(outcome.status).json({ ok: false, error: outcome.error });
      return;
    }
    if (!(await flushSocialOr503(res))) return;
    res.json({ ok: true, deletedId: req.params.commentId });
  });

  app.get('/api/chat/threads', async (req, res) => {
    await socialStore.refreshFromDurable();
    const actor = requireOperatorOrOwnerSession(req, res);
    if (!actor) return;
    if (actor.callerKey === 'unknown_user') {
      res.status(400).json({ ok: false, error: 'هوية المستخدم مطلوبة لعرض المحادثات.' });
      return;
    }
    res.json({
      ok: true,
      callerKey: actor.callerKey,
      threads: socialStore.listThreadsForCaller(actor.callerKey),
    });
  });

  app.get('/api/chat/messages', async (req, res) => {
    await socialStore.refreshFromDurable();
    const actor = requireOperatorOrOwnerSession(req, res);
    if (!actor) return;
    const peerKey = typeof req.query.peerKey === 'string' ? req.query.peerKey : '';
    if (actor.callerKey === 'unknown_user' || !peerKey.trim()) {
      res.status(400).json({ ok: false, error: 'يرجى تحديد الطرفين لعرض المحادثة.' });
      return;
    }
    // Participant isolation: server restricts exclusively to messages between callerKey and peerKey.
    // Paginated when limit/beforeId are present: latest page first, scroll up for older.
    if (req.query.limit !== undefined || req.query.beforeId !== undefined) {
      const page = socialStore.getThreadMessagesPage({
        callerKey: actor.callerKey,
        peerKey,
        limit: req.query.limit,
        beforeId: req.query.beforeId,
      });
      res.json({
        ok: true,
        callerKey: actor.callerKey,
        peerKey: sanitizeTextField(peerKey, 80),
        ...page,
      });
      return;
    }
    res.json({
      ok: true,
      callerKey: actor.callerKey,
      peerKey: sanitizeTextField(peerKey, 80),
      messages: socialStore.getThreadMessages({
        callerKey: actor.callerKey,
        peerKey,
      }),
    });
  });

  app.post('/api/chat/messages', async (req, res) => {
    try {
      const actor = requireOperatorOrOwnerSession(req, res);
      if (!actor) return;
      if (actor.callerKey === 'unknown_user') {
        res.status(400).json({ ok: false, error: 'أكمل تسجيل بياناتك قبل إرسال الرسائل.' });
        return;
      }
      if (
        !takeRateLimitSlot(
          `chat-send:${getRequestIp(req)}:${actor.callerKey}`,
          90,
          5 * 60 * 1000
        )
      ) {
        res.status(429).json({ ok: false, error: 'تم تجاوز عدد الرسائل المسموح بها مؤقتاً.' });
        return;
      }

      const recipientKey = sanitizeTextField(actor.body.recipientKey, 80);
      const recipientApproval =
        recipientKey && recipientKey !== 'system_admin'
          ? userApprovalStore.getByPublicId(recipientKey)
          : null;
      if (
        recipientKey !== 'system_admin' &&
        (!recipientApproval || recipientApproval.status !== 'approved')
      ) {
        res.status(400).json({ ok: false, error: 'المستلم غير موجود أو غير معتمد.' });
        return;
      }
      const message = socialStore.sendMessage({
        callerKey: actor.callerKey,
        senderName: actor.operatorName,
        recipientKey: actor.body.recipientKey,
        recipientName: actor.body.recipientName,
        text: actor.body.text,
        clientTempId: actor.body.clientTempId,
      });
      if (!(await flushSocialOr503(res))) return;
      res.json({ ok: true, message });
    } catch (err) {
      res.status(400).json({
        ok: false,
        error: err instanceof Error ? err.message : 'تعذر إرسال الرسالة.',
      });
    }
  });

  app.post('/api/chat/read', async (req, res) => {
    const actor = requireOperatorOrOwnerSession(req, res);
    if (!actor) return;
    const peerKey = sanitizeTextField(actor.body.peerKey, 80);
    if (actor.callerKey === 'unknown_user' || !peerKey) {
      res.status(400).json({ ok: false });
      return;
    }
    const updatedCount = socialStore.markThreadRead(actor.callerKey, peerKey);
    if (!(await flushSocialOr503(res))) return;
    res.json({ ok: true, updatedCount });
  });

  // ---------------- User Samsung-Notes Cloud Auto-Save ----------------
  const userNotesFilePath = path.join(serverDataDir, 'user-notes.json');
  const sanitizeStoredNotesArray = (rawList: unknown): Array<{
    id: string;
    title: string;
    content: string;
    color: string;
    pinned: boolean;
    checklist: Array<{ id: string; text: string; checked: boolean }>;
    createdAt: string;
    updatedAt: string;
  }> => {
    if (!Array.isArray(rawList)) return [];
    const allowedColors = new Set(['amber', 'sky', 'emerald', 'violet', 'rose', 'slate']);
    return rawList.slice(0, 200).flatMap((raw) => {
      if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return [];
      const rec = raw as Record<string, unknown>;
      const id = sanitizeTextField(rec.id, 80);
      if (!id) return [];
      const checklistRaw = Array.isArray(rec.checklist) ? rec.checklist : [];
      const checklist = checklistRaw.slice(0, 100).flatMap((item) => {
        if (!item || typeof item !== 'object' || Array.isArray(item)) return [];
        const c = item as Record<string, unknown>;
        const cid = sanitizeTextField(c.id, 60);
        if (!cid) return [];
        return [
          {
            id: cid,
            text: sanitizeTextField(c.text, 500),
            checked: c.checked === true,
          },
        ];
      });
      const colorCandidate = typeof rec.color === 'string' ? rec.color.trim().toLowerCase() : 'amber';
      const createdAt =
        typeof rec.createdAt === 'string' && !Number.isNaN(Date.parse(rec.createdAt))
          ? new Date(rec.createdAt).toISOString()
          : new Date().toISOString();
      const updatedAt =
        typeof rec.updatedAt === 'string' && !Number.isNaN(Date.parse(rec.updatedAt))
          ? new Date(rec.updatedAt).toISOString()
          : createdAt;
      return [
        {
          id,
          title: sanitizeTextField(rec.title, 200),
          content: typeof rec.content === 'string' ? rec.content.slice(0, 20_000) : '',
          color: allowedColors.has(colorCandidate) ? colorCandidate : 'amber',
          pinned: rec.pinned === true,
          checklist,
          createdAt,
          updatedAt,
        },
      ];
    });
  };

  const readUserNotesMap = (): Record<string, ReturnType<typeof sanitizeStoredNotesArray>> => {
    try {
      const { data: parsed } = readJsonWithBackupFallback<unknown>(userNotesFilePath);
      if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return {};
      const out: Record<string, ReturnType<typeof sanitizeStoredNotesArray>> = {};
      for (const [k, v] of Object.entries(parsed as Record<string, unknown>)) {
        if (k && k !== '__proto__' && k !== 'constructor') {
          out[k] = sanitizeStoredNotesArray(v);
        }
      }
      return out;
    } catch {
      return {};
    }
  };

  let notesCache: Record<string, ReturnType<typeof sanitizeStoredNotesArray>> | null = null;
  const loadNotesCache = async () => {
    if (notesCache) return notesCache;
    notesCache = readUserNotesMap();
    if (socialDurableAdapter) {
      try {
        // Notes only: loading the whole social snapshot here dragged
        // posts/chats/profiles payloads along for one collection.
        const remoteNotes = socialDurableAdapter.loadCollection
          ? await socialDurableAdapter.loadCollection('notes')
          : (await socialDurableAdapter.load()).notes;
        if (remoteNotes && typeof remoteNotes === 'object' && !Array.isArray(remoteNotes)) {
          for (const [k, v] of Object.entries(remoteNotes as Record<string, unknown>)) {
            if (!k || k === '__proto__' || k === 'constructor') continue;
            const incoming = sanitizeStoredNotesArray(v);
            const byId = new Map((notesCache[k] || []).map((n) => [n.id, n]));
            for (const n of incoming) {
              const ex = byId.get(n.id);
              if (!ex || Date.parse(n.updatedAt) >= Date.parse(ex.updatedAt)) byId.set(n.id, n);
            }
            notesCache[k] = [...byId.values()].slice(0, 200);
          }
        }
      } catch {
        // local cache remains available; next save retries durable write
      }
    }
    return notesCache;
  };
  const writeUserNotesMap = async (map: Record<string, ReturnType<typeof sanitizeStoredNotesArray>>) => {
    notesCache = map;
    try {
      atomicWriteJsonSync(userNotesFilePath, map);
    } catch {
      if (!socialDurableAdapter) throw new Error('notes local write failed');
    }
    if (socialDurableAdapter) await socialDurableAdapter.save('notes', map);
  };

  // Note deletion tombstones: the merge above can never learn about a
  // deletion from a list that simply omits the note, so a deleted note used
  // to resurrect on the next cloud fetch. Clients report deleted ids; the
  // server remembers them (file + durable collection) and drops stale
  // copies, while a note edited after the deletion revives and clears its
  // tombstone.
  interface NoteTombstone { id: string; deletedAt: string }
  const userNotesTombstonesFilePath = path.join(serverDataDir, 'user-notes-tombstones.json');
  const sanitizeNoteTombstonesMap = (raw: unknown): Record<string, NoteTombstone[]> => {
    const out: Record<string, NoteTombstone[]> = {};
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return out;
    for (const [k, v] of Object.entries(raw as Record<string, unknown>)) {
      if (!k || k === '__proto__' || k === 'constructor' || k === 'prototype') continue;
      if (Object.keys(out).length >= 1000) break;
      const byId = new Map<string, NoteTombstone>();
      for (const item of Array.isArray(v) ? v : []) {
        const rec = item && typeof item === 'object' ? (item as Record<string, unknown>) : {};
        const id = sanitizeTextField(typeof item === 'string' ? item : rec.id, 80);
        if (!id) continue;
        const deletedAt =
          typeof rec.deletedAt === 'string' && !Number.isNaN(Date.parse(rec.deletedAt))
            ? new Date(rec.deletedAt).toISOString()
            : new Date().toISOString();
        const ex = byId.get(id);
        if (!ex || Date.parse(deletedAt) > Date.parse(ex.deletedAt)) byId.set(id, { id, deletedAt });
      }
      out[k] = [...byId.values()]
        .sort((a, b) => Date.parse(b.deletedAt) - Date.parse(a.deletedAt))
        .slice(0, 500);
    }
    return out;
  };
  let notesTombstonesCache: Record<string, NoteTombstone[]> | null = null;
  const loadNotesTombstones = async (): Promise<Record<string, NoteTombstone[]>> => {
    if (notesTombstonesCache) return notesTombstonesCache;
    try {
      const { data } = readJsonWithBackupFallback<unknown>(userNotesTombstonesFilePath);
      notesTombstonesCache = sanitizeNoteTombstonesMap(data);
    } catch {
      notesTombstonesCache = {};
    }
    if (socialDurableAdapter?.loadCollection) {
      try {
        const remote = sanitizeNoteTombstonesMap(
          await socialDurableAdapter.loadCollection('notesTombstones')
        );
        for (const [k, list] of Object.entries(remote)) {
          notesTombstonesCache[k] = sanitizeNoteTombstonesMap({
            [k]: [...(notesTombstonesCache[k] || []), ...list],
          })[k];
        }
      } catch {
        // local cache remains available; next save retries durable write
      }
    }
    return notesTombstonesCache;
  };
  const writeNotesTombstones = async (map: Record<string, NoteTombstone[]>) => {
    notesTombstonesCache = map;
    try {
      atomicWriteJsonSync(userNotesTombstonesFilePath, map);
    } catch {
      if (!socialDurableAdapter) throw new Error('notes tombstones local write failed');
    }
    if (socialDurableAdapter) await socialDurableAdapter.save('notesTombstones', map);
  };

  app.get('/api/notes', async (req, res) => {
    res.setHeader('Cache-Control', 'no-store');
    const actor = requireOperatorOrOwnerSession(req, res);
    if (!actor) return;
    if (actor.callerKey === 'unknown_user') {
      res.json({ ok: true, notes: [] });
      return;
    }
    const allNotes = await loadNotesCache();
    const tombstones = (await loadNotesTombstones())[actor.callerKey] || [];
    const deadAt = new Map(tombstones.map((t) => [t.id, Date.parse(t.deletedAt)]));
    res.json({
      ok: true,
      callerKey: actor.callerKey,
      notes: (allNotes[actor.callerKey] || []).filter(
        (n) => !(deadAt.has(n.id) && Date.parse(n.updatedAt) <= (deadAt.get(n.id) || 0))
      ),
      deletedNoteIds: tombstones.map((t) => t.id),
    });
  });

  app.put('/api/notes', async (req, res) => {
    try {
      res.setHeader('Cache-Control', 'no-store');
      const actor = requireOperatorOrOwnerSession(req, res);
      if (!actor) return;
      if (actor.callerKey === 'unknown_user') {
        res.status(400).json({ ok: false, error: 'هوية المستخدم مطلوبة لمزامنة الملاحظات.' });
        return;
      }
      if (!takeRateLimitSlot(`notes-put:${getRequestIp(req)}:${actor.callerKey}`, 90, 5 * 60 * 1000)) {
        res.status(429).json({ ok: false, error: 'تم تجاوز حد مزامنة الملاحظات المؤقت.' });
        return;
      }
      const incomingNotes = sanitizeStoredNotesArray(actor.body.notes);
      const deletedIds = new Set(
        (Array.isArray(actor.body.deletedNoteIds) ? actor.body.deletedNoteIds : [])
          .map((x: unknown) => sanitizeTextField(x, 80))
          .filter(Boolean)
      );
      const allNotes = await loadNotesCache();
      if (!(actor.callerKey in allNotes) && Object.keys(allNotes).length >= 1000) {
        res.status(507).json({ ok: false, error: 'بلغت مزامنة الملاحظات حدها الأقصى.' });
        return;
      }
      // Merge instead of replace: a stale client cannot revert newer notes.
      const allTombstones = await loadNotesTombstones();
      const tombById = new Map(
        (allTombstones[actor.callerKey] || []).map((t) => [t.id, t])
      );
      const nowIso = new Date().toISOString();
      for (const id of deletedIds) {
        if (!tombById.has(id)) tombById.set(id, { id, deletedAt: nowIso });
      }
      const byId = new Map((allNotes[actor.callerKey] || []).map((n) => [n.id, n]));
      for (const n of incomingNotes) {
        const tomb = tombById.get(n.id);
        if (tomb && Date.parse(n.updatedAt) <= Date.parse(tomb.deletedAt)) {
          // Stale copy of a deleted note: never resurrect it.
          continue;
        }
        if (tomb) tombById.delete(n.id); // edited after deletion: revived
        const ex = byId.get(n.id);
        if (!ex || Date.parse(n.updatedAt) >= Date.parse(ex.updatedAt)) byId.set(n.id, n);
      }
      for (const [id, tomb] of tombById) {
        const ex = byId.get(id);
        if (ex && Date.parse(ex.updatedAt) <= Date.parse(tomb.deletedAt)) byId.delete(id);
      }
      const nextNotes = [...byId.values()]
        .sort((a, b) => Date.parse(b.updatedAt) - Date.parse(a.updatedAt))
        .slice(0, 200);
      allNotes[actor.callerKey] = nextNotes;
      allTombstones[actor.callerKey] = [...tombById.values()]
        .sort((a, b) => Date.parse(b.deletedAt) - Date.parse(a.deletedAt))
        .slice(0, 500);
      await writeUserNotesMap(allNotes);
      await writeNotesTombstones(allTombstones);
      res.json({
        ok: true,
        callerKey: actor.callerKey,
        notes: nextNotes,
        deletedNoteIds: allTombstones[actor.callerKey].map((t) => t.id),
      });
    } catch {
      res.status(500).json({ ok: false, error: 'تعذر حفظ الملاحظات سحابياً.' });
    }
  });

  // ---------------- Owner Dashboard: Posts, Chats, & Moderation ----------------
  app.get('/api/dashboard/posts', async (req, res) => {
    await socialStore.refreshFromDurable();
    res.setHeader('Cache-Control', 'no-store');
    if (!requireOwnerSession(req, res)) return;
    res.json({
      ok: true,
      posts: socialStore.listPosts().map(withSignedVideoUrls),
    });
  });

  app.post('/api/dashboard/posts', async (req, res) => {
    res.setHeader('Cache-Control', 'no-store');
    if (!requireOwnerSession(req, res)) return;
    try {
      const { title, authorName, operatorName, text, imageDataUrl, isPinned, video } = req.body || {};
      await mediaStore.refreshFromDurable();
      const videoCheck = validateVideoAttachment(video, 'system_admin', true);
      if (videoCheck.error) {
        res.status(400).json({ ok: false, error: videoCheck.error });
        return;
      }
      const post = socialStore.createPost({
        isOwner: true,
        callerKey: 'system_admin',
        deviceId: 'system_admin',
        operatorName: authorName || operatorName || 'إدارة نظام المتابعة',
        title,
        text,
        imageDataUrl,
        ...(videoCheck.video ? { video: videoCheck.video } : {}),
        isPinned: Boolean(isPinned),
      });
      if (videoCheck.video && post.video) {
        mediaStore.attachToPost({
          postId: post.id,
          mediaIds: videoCheck.video.renditions.map((r) => r.mediaId),
          ownerKey: 'system_admin',
          isOwner: true,
        });
        await mediaStore.flushPersistence().catch(() => undefined);
      }
      recordCommunityAudit({
        actorName: post.authorName,
        deviceId: 'owner_dashboard',
        actionType: 'COMMUNITY_POST_CREATE',
        summary: `نشر منشور مجتمع من الداشبورد: ${(post.title || post.text || '').slice(0, 80)}`,
        postId: post.id,
      });
      if (!(await flushSocialOr503(res))) return;
      res.status(201).json({ ok: true, post: withSignedVideoUrls(toPublicPost(post)) });
    } catch (err) {
      res.status(400).json({
        ok: false,
        error: err instanceof Error ? err.message : 'تعذر نشر البوست من الداشبورد.',
      });
    }
  });

  app.get('/api/dashboard/chats', async (req, res) => {
    await socialStore.refreshFromDurable();
    res.setHeader('Cache-Control', 'no-store');
    if (!requireOwnerSession(req, res)) return;
    res.json({
      ok: true,
      messages: socialStore.listAllChatMessages(),
    });
  });

  app.delete('/api/dashboard/posts/:id', async (req, res) => {
    res.setHeader('Cache-Control', 'no-store');
    if (!requireOwnerSession(req, res)) return;
    const outcome = socialStore.deletePost({
      postId: req.params.id,
      callerKey: 'owner',
      isOwner: true,
    });
    if (!outcome.ok) {
      res.status(outcome.status).json({ ok: false, error: outcome.error || 'تعذر حذف البوست.' });
      return;
    }
    mediaStore.deleteByPostId(req.params.id);
    recordCommunityAudit({
      actorName: 'إدارة نظام المتابعة',
      deviceId: 'owner_dashboard',
      actionType: 'COMMUNITY_POST_DELETE',
      summary: 'حذف منشور مجتمع من الداشبورد بواسطة المالك',
      postId: req.params.id,
    });
    if (!(await flushSocialOr503(res))) return;
    res.json({ ok: true, deletedId: req.params.id });
  });

  app.patch('/api/dashboard/posts/:id', async (req, res) => {
    res.setHeader('Cache-Control', 'no-store');
    if (!requireOwnerSession(req, res)) return;
    const { title, authorName, isPinned, text, imageDataUrl, removeImage } = req.body || {};
    const outcome = socialStore.updatePost({
      postId: req.params.id,
      callerKey: 'owner',
      isOwner: true,
      title,
      authorName,
      isPinned,
      text,
      imageDataUrl,
      removeImage,
    });
    if (!outcome.ok) {
      res.status(outcome.status).json({ ok: false, error: outcome.error || 'تعذر تعديل البوست.' });
      return;
    }
    if (!(await flushSocialOr503(res))) return;
    res.json({ ok: true, post: outcome.post });
  });

  // إدارة التعليقات من الداشبورد (عرض + حذف) دون فقدانها
  app.get('/api/dashboard/posts/:id/comments', async (req, res) => {
    await socialStore.refreshFromDurable();
    res.setHeader('Cache-Control', 'no-store');
    if (!requireOwnerSession(req, res)) return;
    const cleanId = sanitizeTextField(req.params.id, 64);
    res.json({ ok: true, postId: cleanId, comments: socialStore.listCommentsForPost(cleanId) });
  });

  app.get('/api/dashboard/comments', async (req, res) => {
    await socialStore.refreshFromDurable();
    res.setHeader('Cache-Control', 'no-store');
    if (!requireOwnerSession(req, res)) return;
    res.json({ ok: true, comments: socialStore.listAllPostComments() });
  });

  app.delete('/api/dashboard/posts/:id/comments/:commentId', async (req, res) => {
    res.setHeader('Cache-Control', 'no-store');
    if (!requireOwnerSession(req, res)) return;
    const outcome = socialStore.deleteComment({
      commentId: req.params.commentId,
      postId: req.params.id,
      callerKey: 'owner',
      isOwner: true,
    });
    if (!outcome.ok) {
      res.status(outcome.status).json({ ok: false, error: outcome.error || 'تعذر حذف التعليق.' });
      return;
    }
    if (!(await flushSocialOr503(res))) return;
    res.json({ ok: true, deletedId: req.params.commentId });
  });

  app.patch('/api/dashboard/chats/:id', async (req, res) => {
    res.setHeader('Cache-Control', 'no-store');
    if (!requireOwnerSession(req, res)) return;
    const { text } = (req.body || {}) as { text?: unknown };
    const outcome = socialStore.updateChatMessage({
      messageId: req.params.id,
      text,
    });
    if (!outcome.ok || !outcome.message) {
      res.status(outcome.status).json({ ok: false, error: outcome.error || 'تعذر تعديل الرسالة.' });
      return;
    }
    if (!(await flushSocialOr503(res))) return;
    res.json({ ok: true, message: outcome.message });
  });

  app.delete('/api/dashboard/chats/:id', async (req, res) => {
    res.setHeader('Cache-Control', 'no-store');
    if (!requireOwnerSession(req, res)) return;
    const ok = socialStore.deleteChatMessage(req.params.id);
    if (!ok) {
      res.status(404).json({ ok: false, error: 'الرسالة غير موجودة.' });
      return;
    }
    if (!(await flushSocialOr503(res))) return;
    res.json({ ok: true, deletedId: req.params.id });
  });

  // ---------------- Pinned-post guard + full server backup (v2.0.36) ----------------
  // Without DATABASE_URL every republish wipes approvals and resets the
  // pinned welcome post to its factory default. Two safety nets, both
  // owner-session-only: (1) the owner's device re-pushes its saved pinned
  // edit, but only while the server post is still the untouched default and
  // never after an owner deletion; (2) a full backup file (approvals with
  // credential hashes, posts, comments, chats, notes, templates) that the
  // owner downloads before updating and merge-restores afterwards.
  // Composio Drive/Sheets are deliberately NOT used as this store: they need
  // a per-user connected account + API key and would park credential hashes
  // in a personal Drive/Sheet. See docs/persistence-and-backup.md.
  app.post('/api/dashboard/pinned-post/restore', async (req, res) => {
    res.setHeader('Cache-Control', 'no-store');
    if (!requireOwnerSession(req, res)) return;
    if (!takeRateLimitSlot(`pinned-restore:${getRequestIp(req)}`, 30, 15 * 60 * 1000)) {
      res.status(429).json({ ok: false, error: 'تم تجاوز عدد محاولات الاستعادة مؤقتاً.' });
      return;
    }
    await socialStore.refreshFromDurable();
    const body = (req.body || {}) as Record<string, unknown>;
    const outcome = socialStore.restoreWelcomePinnedPost({
      title: body.title,
      text: body.text,
      imageDataUrl: body.imageDataUrl,
      authorName: body.authorName,
    });
    if (!outcome.ok) {
      res.status(outcome.status).json({
        ok: false,
        code: outcome.code,
        error: outcome.error,
        ...(outcome.post ? { post: toPublicPost(outcome.post) } : {}),
      });
      return;
    }
    if (!(await flushSocialOr503(res))) return;
    res.json({
      ok: true,
      restored: Boolean(outcome.post && !isDefaultWelcomePost(outcome.post)),
      post: outcome.post ? withSignedVideoUrls(toPublicPost(outcome.post)) : null,
    });
  });

  const collectFullBackupData = async () => {
    await socialStore.refreshFromDurable();
    await bannedUsersStore.refreshFromDurable().catch(() => undefined);
    await whatsAppSettingsStore.refreshFromDurable().catch(() => undefined);
    await whatsAppImportStore.refreshFromDurable().catch(() => undefined);
    const social = socialStore.exportSnapshot();
    const notes = await loadNotesCache();
    const notesTombstones = await loadNotesTombstones();
    return {
      userApprovals: userApprovalStore.exportRaw(),
      bannedUsers: bannedUsersStore.exportRaw(),
      registeredUsers: userRegistrationStore.exportRaw(),
      joinRequests: [] as unknown[], // legacy field: access requests were removed (sync approval only)
      profiles: (social.profiles as unknown[]) || [],
      posts: (social.posts as unknown[]) || [],
      comments: (social.comments as unknown[]) || [],
      chats: (social.chats as unknown[]) || [],
      tombstones: social.tombstones as { posts: string[]; comments: string[]; chats: string[] },
      notes: JSON.parse(JSON.stringify(notes)) as Record<string, unknown>,
      templates: templatesStore.exportSnapshot(),
      // Automation activation must survive a wipe+restore too, otherwise
      // the owner re-does Telegram setup after every
      // republish without DATABASE_URL. Secrets stay encrypted/hashed.
      whatsappSettings: JSON.parse(
        JSON.stringify(whatsAppSettingsStore.get())
      ) as Record<string, unknown>,
      whatsappImports: whatsAppImportStore.list() as unknown[],
      notesTombstones: JSON.parse(JSON.stringify(notesTombstones)) as Record<
        string,
        unknown
      >,
    };
  };

  app.get('/api/dashboard/full-backup', async (req, res) => {
    res.setHeader('Cache-Control', 'no-store');
    if (!requireOwnerSession(req, res)) return;
    if (!takeRateLimitSlot(`full-backup:${getRequestIp(req)}`, 20, 60 * 60 * 1000)) {
      res.status(429).json({ ok: false, error: 'تم تجاوز عدد مرات تنزيل النسخة الاحتياطية مؤقتاً.' });
      return;
    }
    const envelope = buildFullBackupEnvelope({
      appVersion: APP_VERSION,
      data: await collectFullBackupData(),
    });
    const stamp = envelope.exportedAt.replace(/[:.]/g, '-').slice(0, 19);
    res.setHeader('Content-Type', 'application/json; charset=utf-8');
    res.setHeader(
      'Content-Disposition',
      `attachment; filename="wfm-server-backup-${stamp}.json"`
    );
    res.send(JSON.stringify(envelope, null, 2));
  });

  app.post('/api/dashboard/full-backup/restore', async (req, res) => {
    res.setHeader('Cache-Control', 'no-store');
    if (!requireOwnerSession(req, res)) return;
    if (!takeRateLimitSlot(`full-backup-restore:${getRequestIp(req)}`, 10, 60 * 60 * 1000)) {
      res.status(429).json({ ok: false, error: 'تم تجاوز عدد محاولات الاستعادة مؤقتاً.' });
      return;
    }
    const parsed = parseFullBackupEnvelope(req.body);
    if ('error' in parsed) {
      res.status(400).json({ ok: false, error: parsed.error });
      return;
    }
    const data = parsed.envelope.data;
    await socialStore.refreshFromDurable();
    // Safe merge everywhere: union by id, newer/safer record wins,
    // tombstones win. A restore never deletes current server data.
    const counts = {
      userApprovals: userApprovalStore.importMerge(data.userApprovals),
      bannedUsers: bannedUsersStore.importMerge(data.bannedUsers),
      registeredUsers: userRegistrationStore.importMerge(data.registeredUsers),
      joinRequests: 0, // legacy backup field ignored
      templates: templatesStore.importMerge(data.templates, { resurrectFromBackup: true }),
      ...socialStore.importSnapshotMerge({
        profiles: data.profiles,
        posts: data.posts,
        comments: data.comments,
        chats: data.chats,
        tombstones: data.tombstones,
      }),
    };
    // Notes: merge per user/note id, newer updatedAt wins (same rule as PUT).
    const allNotes = await loadNotesCache();
    for (const [userKey, rawNotes] of Object.entries(data.notes)) {
      const incoming = sanitizeStoredNotesArray(rawNotes);
      if (incoming.length === 0) continue;
      const byId = new Map((allNotes[userKey] || []).map((n) => [n.id, n]));
      for (const note of incoming) {
        const existing = byId.get(note.id);
        if (!existing || Date.parse(note.updatedAt) >= Date.parse(existing.updatedAt)) {
          byId.set(note.id, note);
        }
      }
      allNotes[userKey] = [...byId.values()]
        .sort((a, b) => Date.parse(b.updatedAt) - Date.parse(a.updatedAt))
        .slice(0, 200);
    }
    // Note tombstones + automation settings/imports from the backup.
    const allTombstones = await loadNotesTombstones();
    const restoredTombstones = sanitizeNoteTombstonesMap(data.notesTombstones);
    for (const [userKey, list] of Object.entries(restoredTombstones)) {
      allTombstones[userKey] = sanitizeNoteTombstonesMap({
        [userKey]: [...(allTombstones[userKey] || []), ...list],
      })[userKey];
      const deadAt = new Map(
        allTombstones[userKey].map((t) => [t.id, Date.parse(t.deletedAt)])
      );
      if (allNotes[userKey]) {
        allNotes[userKey] = allNotes[userKey].filter(
          (n) => !(deadAt.has(n.id) && Date.parse(n.updatedAt) <= (deadAt.get(n.id) || 0))
        );
      }
    }
    const whatsappImportsCount = whatsAppImportStore.importMerge(data.whatsappImports);
    let whatsappSettingsRestored = false;
    if (data.whatsappSettings) {
      const current = whatsAppSettingsStore.get();
      const currentConfigured = Boolean(
        current.telegramBotTokenEnc ||
          current.telegramChatId ||
          current.alertPhone
      );
      const backupUpdatedAt =
        typeof data.whatsappSettings.updatedAt === 'string'
          ? Date.parse(data.whatsappSettings.updatedAt)
          : NaN;
      // Apply on a fresh/wiped server (nothing configured yet) or when the
      // backup is newer; never silently revert live automation with an
      // older file.
      if (!currentConfigured || (Number.isFinite(backupUpdatedAt) && backupUpdatedAt >= Date.parse(current.updatedAt))) {
        whatsAppSettingsStore.update(
          data.whatsappSettings as Parameters<typeof whatsAppSettingsStore.update>[0]
        );
        whatsappSettingsRestored = true;
      }
    }
    (counts as Record<string, number>).whatsappImports = whatsappImportsCount;
    (counts as Record<string, number>).whatsappSettings = whatsappSettingsRestored ? 1 : 0;
    let persistenceWarning: string | null = null;
    try {
      await writeUserNotesMap(allNotes);
      await writeNotesTombstones(allTombstones);
      await whatsAppSettingsStore.flushPersistence().catch(() => undefined);
      await whatsAppImportStore.flushPersistence().catch(() => undefined);
      await Promise.all([
        socialStore.flushPersistence(),
        userApprovalStore.flushPersistence(),
        bannedUsersStore.flushPersistence(),
        userRegistrationStore.flushPersistence(),
        templatesStore.flushPersistence(),
      ]);
    } catch (err) {
      console.error(
        'Full-backup restore durable flush failed; merged data kept locally:',
        err instanceof Error ? err.message : err
      );
      persistenceWarning =
        'تم الدمج على الخادم الحالي، لكن الحفظ الدائم غير مفعّل/تعذر: البيانات قد تُفقد عند إعادة النشر ما لم يُضبط DATABASE_URL.';
    }
    if (!socialDurableAdapter && !persistenceWarning) {
      persistenceWarning =
        'تمت الاستعادة على الخادم الحالي، لكن لا توجد قاعدة دائمة (DATABASE_URL): قد تُفقد البيانات عند إعادة النشر التالية.';
    }
    res.json({
      ok: true,
      restoredFrom: {
        appVersion: parsed.envelope.appVersion,
        exportedAt: parsed.envelope.exportedAt,
        counts: parsed.envelope.counts,
      },
      counts,
      durableStorageConfigured: Boolean(socialDurableAdapter),
      persistenceWarning,
    });
  });

  // Live Scoped Profanity Rules Store & API (Posts vs Chat)
  const profanityRulesFilePath = path.join(serverDataDir, 'profanity-rules.json');
  const sanitizeScopeRuleInput = (raw: unknown) => {
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return undefined;
    const obj = raw as Record<string, unknown>;
    return {
      ...(typeof obj.enabled === 'boolean' ? { enabled: obj.enabled } : {}),
      ...(Array.isArray(obj.blockedWords)
        ? { blockedWords: obj.blockedWords.map((w) => sanitizeTextField(w, 80)).filter(Boolean) }
        : {}),
      ...(Array.isArray(obj.allowedWords)
        ? { allowedWords: obj.allowedWords.map((w) => sanitizeTextField(w, 80)).filter(Boolean) }
        : {}),
    };
  };
  const loadPersistedProfanityRules = () => {
    try {
      const { data: parsed } = readJsonWithBackupFallback<{
        posts?: unknown;
        chat?: unknown;
        blockedWords?: unknown;
        allowedWords?: unknown;
      }>(profanityRulesFilePath);
      if (parsed) {
        const postsScope = sanitizeScopeRuleInput(parsed?.posts);
        const chatScope = sanitizeScopeRuleInput(parsed?.chat);
        if (postsScope || chatScope) {
          setScopedProfanityRules({
            ...(postsScope ? { posts: postsScope } : {}),
            ...(chatScope ? { chat: chatScope } : {}),
          });
        } else {
          setCustomProfanityRules({
            blockedWords: Array.isArray(parsed?.blockedWords)
              ? parsed.blockedWords.map((w) => sanitizeTextField(w, 80)).filter(Boolean)
              : [],
            allowedWords: Array.isArray(parsed?.allowedWords)
              ? parsed.allowedWords.map((w) => sanitizeTextField(w, 80)).filter(Boolean)
              : [],
          });
        }
      }
    } catch {
      // ignore
    }
  };
  const savePersistedProfanityRules = (rules: ScopedProfanityRulesConfig) => {
    try {
      atomicWriteJsonSync(profanityRulesFilePath, {
        ...rules,
        updatedAt: new Date().toISOString(),
      });
    } catch {
      // ignore
    }
  };
  loadPersistedProfanityRules();

  const cloudBackupManager = createCloudBackupManager({
    dataDir: serverDataDir,
    intervalMs: 10 * 60 * 1000,
    maxSnapshots: 12,
    collectSnapshot: () => ({
      telemetry: telemetryStore.listAll().slice(0, 1000),
      workspaces: userWorkspacesStore.listSummaries(),
      templates: templatesStore.listOwnerTemplates(),
      bannedUsers: bannedUsersStore.listBans(),
      posts: socialStore.listPosts(),
      profiles: socialStore.listDirectoryProfiles(),
      joinRequests: [],
      userNotes: readUserNotesMap(),
    }),
  });
  cloudBackupManager.start();

  app.get('/api/social/profanity-rules', (_req, res) => {
    res.setHeader('Cache-Control', 'no-store');
    res.json({ ok: true, ...getScopedProfanityRules(), ...getCustomProfanityRules() });
  });

  app.get('/api/dashboard/profanity-rules', (req, res) => {
    res.setHeader('Cache-Control', 'no-store');
    if (!requireOwnerSession(req, res)) return;
    res.json({ ok: true, ...getScopedProfanityRules(), ...getCustomProfanityRules() });
  });

  app.put('/api/dashboard/profanity-rules', (req, res) => {
    res.setHeader('Cache-Control', 'no-store');
    if (!requireOwnerSession(req, res)) return;
    const body = (req.body || {}) as {
      posts?: unknown;
      chat?: unknown;
      blockedWords?: unknown;
      allowedWords?: unknown;
    };
    const postsInput = sanitizeScopeRuleInput(body.posts);
    const chatInput = sanitizeScopeRuleInput(body.chat);

    let updated: ScopedProfanityRulesConfig;
    if (postsInput || chatInput) {
      updated = setScopedProfanityRules({
        ...(postsInput ? { posts: postsInput } : {}),
        ...(chatInput ? { chat: chatInput } : {}),
      });
    } else {
      const nextBlocked = Array.isArray(body.blockedWords)
        ? body.blockedWords.map((w) => sanitizeTextField(w, 80)).filter(Boolean)
        : getCustomProfanityRules().blockedWords;
      const nextAllowed = Array.isArray(body.allowedWords)
        ? body.allowedWords.map((w) => sanitizeTextField(w, 80)).filter(Boolean)
        : getCustomProfanityRules().allowedWords;
      updated = setScopedProfanityRules({
        blockedWords: nextBlocked,
        allowedWords: nextAllowed,
      });
    }
    savePersistedProfanityRules(updated);
    res.json({ ok: true, ...updated, ...getCustomProfanityRules() });
  });

  app.get(['/api/dashboard/:key', '/api/dashboard/:key/'], (_req, res) => {
    res.setHeader('Cache-Control', 'no-store');
    res.status(410).json({
      ok: false,
      error: 'تم تعطيل الدخول بالمفتاح المباشر للوحة التحكم. استخدم البريد الإلكتروني وكود التحقق.',
    });
  });

  app.get('/api/composio/status', async (req, res) => {
    try {
      const requestedUserId =
        typeof req.query.userId === 'string' ? req.query.userId : undefined;
      const scope = await resolveCloudCallerScope(req, res, requestedUserId);
      if (!scope) return;

      if (!takeRateLimitSlot(`composio-status:${getRequestIp(req)}`, 120, 5 * 60 * 1000)) {
        res.status(429).json({
          configured: false,
          userId: scope.scopedUserId || 'balaghat_operator',
          callbackUrl: '/api/composio/callback',
          connectedCount: 0,
          connectedAccounts: [],
          toolkits: [],
          error: 'تم تجاوز عدد الطلبات المؤقتة.',
        });
        return;
      }

      const result = await composioClient.getStatus({
        userId: scope.scopedUserId,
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
      const scope = await resolveCloudCallerScope(
        req,
        res,
        typeof body?.userId === 'string' ? body.userId : undefined
      );
      if (!scope) return;

      if (!takeRateLimitSlot(`composio-connect:${getRequestIp(req)}`, 30, 15 * 60 * 1000)) {
        res.status(429).json({ ok: false, configured: true, error: 'تم تجاوز عدد محاولات الربط.' });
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
        userId: scope.scopedUserId,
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
      const scope = await resolveCloudCallerScope(req, res);
      if (!scope) return;

      if (!takeRateLimitSlot(`composio-disconnect:${getRequestIp(req)}`, 30, 15 * 60 * 1000)) {
        res.status(429).json({ ok: false, error: 'تم تجاوز عدد المحاولات.' });
        return;
      }

      const id = sanitizeComposioId(req.params.id);
      if (!id) {
        res.status(400).json({ ok: false, error: 'معرف الحساب المتصل غير صالح.' });
        return;
      }

      if (!scope.isOwner) {
        const status = await composioClient.getStatus({ userId: scope.scopedUserId });
        const ownsAccount = status.connectedAccounts.some((acc) => acc.id === id);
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

      const scope = await resolveCloudCallerScope(
        req,
        res,
        typeof body.userId === 'string' ? body.userId : undefined
      );
      if (!scope) return;

      if (!takeRateLimitSlot(`composio-exec:${getRequestIp(req)}`, 40, 10 * 60 * 1000)) {
        res.status(429).json({ ok: false, error: 'تم تجاوز عدد محاولات تنفيذ الأدوات.' });
        return;
      }

      const cleanConnectedAccountId =
        typeof body.connectedAccountId === 'string'
          ? sanitizeComposioId(body.connectedAccountId)
          : undefined;
      if (!scope.isOwner && cleanConnectedAccountId) {
        const status = await composioClient.getStatus({ userId: scope.scopedUserId });
        const ownsAccount = status.connectedAccounts.some((acc) => acc.id === cleanConnectedAccountId);
        if (!ownsAccount) {
          res.status(403).json({ ok: false, error: 'غير مصرح باستخدام هذا الحساب المتصل.' });
          return;
        }
      }

      const outcome = await composioClient.executeTool({
        toolSlug: String(body.toolSlug || ''),
        userId: scope.scopedUserId,
        connectedAccountId: cleanConnectedAccountId,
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

      const scope = await resolveCloudCallerScope(
        req,
        res,
        typeof body?.userId === 'string' ? body.userId : undefined
      );
      if (!scope) return;

      if (!takeRateLimitSlot(`composio-sync:${getRequestIp(req)}`, 30, 10 * 60 * 1000)) {
        res.status(429).json({ ok: false, error: 'تم تجاوز عدد محاولات المزامنة السريعة.' });
        return;
      }

      const toolkitSlug = sanitizeToolkitSlug(body?.toolkitSlug);
      if (!toolkitSlug) {
        res.status(400).json({ ok: false, error: 'يرجى اختيار التطبيق المستهدف.' });
        return;
      }

      const cleanConnectedAccountId =
        typeof body?.connectedAccountId === 'string'
          ? sanitizeComposioId(body.connectedAccountId)
          : undefined;
      if (!scope.isOwner && cleanConnectedAccountId) {
        const status = await composioClient.getStatus({ userId: scope.scopedUserId });
        const ownsAccount = status.connectedAccounts.some((acc) => acc.id === cleanConnectedAccountId);
        if (!ownsAccount) {
          res.status(403).json({ ok: false, error: 'غير مصرح باستخدام هذا الحساب المتصل.' });
          return;
        }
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
        userId: scope.scopedUserId,
        connectedAccountId: cleanConnectedAccountId,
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
      const scope = await resolveCloudCallerScope(req, res);
      if (!scope) return;

      if (!takeRateLimitSlot(`composio-tools:${getRequestIp(req)}`, 60, 5 * 60 * 1000)) {
        res.status(429).json({ ok: false, configured: false, tools: [], error: 'تم تجاوز عدد الطلبات.' });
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

      const scope = await resolveCloudCallerScope(
        req,
        res,
        typeof body.userId === 'string' ? body.userId : undefined
      );
      if (!scope) return;

      if (!takeRateLimitSlot(`composio-nl:${getRequestIp(req)}`, 30, 10 * 60 * 1000)) {
        res.status(429).json({ ok: false, error: 'تم تجاوز عدد استعلامات الذكاء الاصطناعي.', executedTools: [] });
        return;
      }

      const result = await composioAiAgent.runNaturalLanguageQuery({
        query: String(body.query || ''),
        userId: scope.scopedUserId,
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

  app.post('/api/flowmeter/extract-reading', async (req, res) => {
    try {
      const actor = requireOperatorOrOwnerSession(req, res);
      if (!actor) return;
      const body = req.body as {
        imageDataUrl?: unknown;
        hintLocation?: unknown;
      } | undefined;
      if (!body || typeof body !== 'object' || Array.isArray(body)) {
        res.status(400).json({
          ok: false,
          errorCode: 'INVALID_BODY',
          error: 'بيانات الصورة غير صالحة.',
        });
        return;
      }

      if (
        !takeRateLimitSlot(`flowmeter-ocr:${actor.callerKey}`, 20, 5 * 60 * 1000) ||
        !takeRateLimitSlot('flowmeter-ocr:global', 200, 5 * 60 * 1000)
      ) {
        res.status(429).json({
          ok: false,
          errorCode: 'RATE_LIMITED',
          error: 'تم تجاوز الحد المؤقت لقراءة صور العدادات — يرجى المحاولة بعد قليل أو إدخال القراءة يدوياً.',
        });
        return;
      }

      const result = await extractFlowmeterReadingFromImageServer({
        getAiVisionKeys: resolvedAiVisionKeys,
        imageDataUrl: body.imageDataUrl,
        hintLocation:
          typeof body.hintLocation === 'string' ? body.hintLocation : undefined,
      });
      res.status(result.statusCode || 200).json(result);
    } catch (err) {
      console.error(
        'Flowmeter vision extract error:',
        err instanceof Error ? err.message : 'unknown error'
      );
      res.status(500).json({
        ok: false,
        errorCode: 'INTERNAL_ERROR',
        error: 'تعذر قراءة صورة الفلوميتر حالياً — يمكنك إدخال القراءة يدوياً.',
      });
    }
  });

  app.post('/api/meter/extract-number', async (req, res) => {
    try {
      const actor = requireOperatorOrOwnerSession(req, res);
      if (!actor) return;
      const body = req.body as { imageDataUrl?: unknown } | undefined;
      if (!body || typeof body !== 'object' || Array.isArray(body)) {
        res.status(400).json({ ok: false, errorCode: 'INVALID_BODY', error: 'بيانات الصورة غير صالحة.' });
        return;
      }
      if (
        !takeRateLimitSlot(`meter-ocr:${actor.callerKey}`, 60, 5 * 60 * 1000) ||
        !takeRateLimitSlot('meter-ocr:global', 600, 5 * 60 * 1000)
      ) {
        res.status(429).json({
          ok: false,
          errorCode: 'RATE_LIMITED',
          error: 'تم تجاوز الحد المؤقت للقراءة الذكية — القراءة المحلية تعمل، وحاول بعد قليل.',
        });
        return;
      }
      const result = await extractMeterFromImageServer({
        getAiVisionKeys: resolvedAiVisionKeys,
        imageDataUrl: body.imageDataUrl,
      });
      res.status(result.statusCode || 200).json(result);
    } catch (err) {
      console.error('Meter vision extract error:', err instanceof Error ? err.message : 'unknown error');
      res.status(500).json({ ok: false, errorCode: 'INTERNAL_ERROR', error: 'تعذرت القراءة الذكية حالياً — القراءة المحلية تعمل.' });
    }
  });

  app.post('/api/ai/create-template', async (req, res) => {
    try {
      const actor = requireOperatorOrOwnerSession(req, res);
      if (!actor) return;
      const body = req.body as { description?: unknown; headers?: unknown; fileName?: unknown } | undefined;
      if (!body || typeof body !== 'object' || Array.isArray(body)) {
        res.status(400).json({ ok: false, errorCode: 'INVALID_BODY', error: 'بيانات إنشاء القالب غير صالحة.' });
        return;
      }
      if (
        !takeRateLimitSlot(`ai-template:${actor.callerKey}`, 20, 5 * 60 * 1000) ||
        !takeRateLimitSlot('ai-template:global', 200, 5 * 60 * 1000)
      ) {
        res.status(429).json({ ok: false, errorCode: 'RATE_LIMITED', error: 'تم تجاوز الحد المؤقت لإنشاء القوالب بالذكاء — حاول بعد قليل.' });
        return;
      }
      const result = await createTemplateWithAiServer({
        getAiVisionKeys: resolvedAiVisionKeys,
        description: body.description,
        headers: body.headers,
        fileName: body.fileName,
      });
      res.status(result.statusCode || 200).json(result);
    } catch (err) {
      console.error('AI template create error:', err instanceof Error ? err.message : 'unknown error');
      res.status(500).json({ ok: false, errorCode: 'INTERNAL_ERROR', error: 'تعذر إنشاء القالب بالذكاء حالياً.' });
    }
  });

  app.post('/api/ai/map-columns', async (req, res) => {
    try {
      const actor = requireOperatorOrOwnerSession(req, res);
      if (!actor) return;
      const body = req.body as { headers?: unknown; samples?: unknown } | undefined;
      if (!body || typeof body !== 'object' || Array.isArray(body)) {
        res.status(400).json({ ok: false, errorCode: 'INVALID_BODY', error: 'بيانات مطابقة الأعمدة غير صالحة.' });
        return;
      }
      if (!takeRateLimitSlot(`ai-map:${actor.callerKey}`, 20, 5 * 60 * 1000) || !takeRateLimitSlot('ai-map:global', 200, 5 * 60 * 1000)) {
        res.status(429).json({ ok: false, errorCode: 'RATE_LIMITED', error: 'تم تجاوز الحد المؤقت لمطابقة الأعمدة بالذكاء — حاول بعد قليل.' });
        return;
      }
      const result = await aiMapColumns({ headers: body.headers, samples: body.samples, getAiVisionKeys: resolvedAiVisionKeys });
      res.status(result.statusCode || 200).json(result);
    } catch (err) {
      console.error('AI map columns error:', err instanceof Error ? err.message : 'unknown error');
      res.status(500).json({ ok: false, errorCode: 'INTERNAL_ERROR', error: 'تعذرت مطابقة الأعمدة بالذكاء — الاستيراد المحلي يعمل.' });
    }
  });

  app.post('/api/ai/summarize', async (req, res) => {
    try {
      const actor = requireOperatorOrOwnerSession(req, res);
      if (!actor) return;
      const body = req.body as { title?: unknown; stats?: unknown } | undefined;
      if (!body || typeof body !== 'object' || Array.isArray(body)) {
        res.status(400).json({ ok: false, errorCode: 'INVALID_BODY', error: 'بيانات الملخص غير صالحة.' });
        return;
      }
      if (!takeRateLimitSlot(`ai-summary:${actor.callerKey}`, 20, 5 * 60 * 1000) || !takeRateLimitSlot('ai-summary:global', 200, 5 * 60 * 1000)) {
        res.status(429).json({ ok: false, errorCode: 'RATE_LIMITED', error: 'تم تجاوز الحد المؤقت للملخصات بالذكاء — حاول بعد قليل.' });
        return;
      }
      const result = await aiSummarize({ title: body.title, stats: body.stats, getAiVisionKeys: resolvedAiVisionKeys });
      res.status(result.statusCode || 200).json(result);
    } catch (err) {
      console.error('AI summarize error:', err instanceof Error ? err.message : 'unknown error');
      res.status(500).json({ ok: false, errorCode: 'INTERNAL_ERROR', error: 'تعذر الملخص بالذكاء حالياً — الملخص المحلي متاح.' });
    }
  });

  app.post('/api/dashboard/ai-vision-test', async (req, res) => {
    try {
      if (!requireOwnerSession(req, res)) return;
      const actor = { callerKey: 'owner' };
      const body = req.body as { imageDataUrl?: unknown; expected?: unknown } | undefined;
      if (!body || typeof body !== 'object' || Array.isArray(body)) {
        res.status(400).json({ ok: false, errorCode: 'INVALID_BODY', error: 'بيانات اختبار تحليل الصور غير صالحة.' });
        return;
      }
      if (!takeRateLimitSlot(`ai-vision-test:${actor.callerKey}`, 6, 5 * 60 * 1000) || !takeRateLimitSlot('ai-vision-test:global', 60, 5 * 60 * 1000)) {
        res.status(429).json({ ok: false, errorCode: 'RATE_LIMITED', error: 'تم تجاوز حد اختبار المفاتيح مؤقتًا — حاول بعد قليل.' });
        return;
      }
      const result = await testAiVisionKeys({ imageDataUrl: body.imageDataUrl, expected: body.expected, getAiVisionKeys: resolvedAiVisionKeys });
      res.status(result.statusCode || 200).json(result);
    } catch (err) {
      console.error('AI vision test error:', err instanceof Error ? err.message : 'unknown error');
      res.status(500).json({ ok: false, errorCode: 'INTERNAL_ERROR', error: 'تعذر اختبار مفاتيح تحليل الصور حالياً.' });
    }
  });

  // Unknown API routes must answer JSON 404, not fall through to the SPA
  // HTML fallback (which returned 200 text/html for GET /api/<unknown>).
  app.use('/api', (_req, res) => {
    res.setHeader('Cache-Control', 'no-store');
    res.status(404).json({ ok: false, code: 'not_found', error: 'المسار المطلوب غير موجود.' });
  });

  if (!serverEnv.isProduction) {
    app.use((req, res, next) => {
      const accept = String(req.headers.accept || '');
      if (
        req.path === '/' ||
        req.path.startsWith('/dashboard') ||
        req.path === '/version.json' ||
        accept.includes('text/html')
      ) {
        res.setHeader(
          'Cache-Control',
          'no-store, no-cache, must-revalidate, proxy-revalidate, max-age=0'
        );
        res.setHeader('Pragma', 'no-cache');
        res.setHeader('Expires', '0');
      }
      next();
    });
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true, allowedHosts: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distPath = path.resolve(__dirname, 'dist');
    app.use(
      express.static(distPath, {
        setHeaders: (res, filePath) => {
          if (filePath.endsWith('.html')) {
            res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate, proxy-revalidate, max-age=0');
            res.setHeader('Pragma', 'no-cache');
            res.setHeader('Expires', '0');
          } else if (/[/\\]ocr(-paddle)?[/\\]/.test(filePath)) {
            // Self-hosted OCR models/runtime (~36MB): cache hard so
            // field use does not re-download them every session.
            res.setHeader('Cache-Control', 'public, max-age=604800');
          }
        },
      })
    );
    app.get('*', (_req, res) => {
      res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate, proxy-revalidate, max-age=0');
      res.setHeader('Pragma', 'no-cache');
      res.setHeader('Expires', '0');
      res.sendFile(path.join(distPath, 'index.html'));
    });
  }

  const port = serverEnv.port;
  app.listen(port, '0.0.0.0', () => {
    console.log(`Server listening on http://0.0.0.0:${port}`);
  });
}

startServer();
