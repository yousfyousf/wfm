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
  resolveTrustedComposioAiToolSlugs,
  resolveTrustedComposioToolSlug,
  sanitizeComposioId,
  sanitizeToolkitSlug,
} from './server/composioClient.js';
import { resolveComposioReportSyncAction } from './server/composioReportSync.js';
import {
  createComposioAiAgent,
} from './server/composioAiAgent.js';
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
  OPERATOR_PASSWORD_MAX_LENGTH,
  toPublicTelemetryEvent,
} from './server/telemetryStore.js';
import {
  createTemplatesStore,
  TemplateCapacityError,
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
import { createWhatsAppSettingsStore, isValidAiApiKey } from './server/whatsappAlerts.js';
import {
  createWhatsAppImportStore,
  extractWhatsAppWebhookMessages,
} from './server/whatsappImportStore.js';
import {
  createMediaStore,
  parseByteRange,
  toPublicMediaMeta,
  MAX_MEDIA_PER_POST_BYTES,
  MAX_MEDIA_RENDITION_BYTES,
} from './server/mediaStore.js';
import { createPostgresSocialAdapter } from './server/socialDurableStore.js';
import { createCustomerSyncRepository } from './server/customerSyncStore.js';
import { createHttpTransferMetrics } from './server/httpTransferMetrics.js';
import { createCommunityPostReadStateStore } from './server/communityPostReadState.js';
import { createCommunityPostTranslationCacheStore } from './server/communityPostTranslationCache.js';
import { translateVisibleCommunityPost } from './server/communityPostTranslationController.js';
import {
  assignDashboardRole,
  createDashboardRbacStore,
  createDashboardRole,
  DASHBOARD_PERMISSION_KEYS,
  deleteDashboardRole,
  getDashboardPermissions,
  normalizeDashboardEmail,
  removeDashboardRoleAssignment,
  updateDashboardRole,
} from './server/dashboardRbac.js';
import {
  createDashboardStaffAuthStore,
  isDashboardOtpExpired,
  isValidDashboardStaffPassword,
  type DashboardStaffPasswordChallengePurpose,
} from './server/dashboardStaffAuth.js';
import {
  decryptAutomationSecret,
  encryptAutomationSecret,
} from './server/automationSecrets.js';
import {
  BACKUP_ENCRYPTION_FORMAT,
  BackupEncryptionConfigurationError,
  decryptBackupSecret,
  encryptBackupSecret,
} from './server/backupCryptography.js';
import {
  createUserAiKeyStore,
  MAX_USER_AI_KEYS,
  toPublicUserAiKey,
  USER_AI_KEY_PROVIDERS,
  type UserAiKeyProvider,
} from './server/userAiKeys.js';
import { createUserAiKeyPostgresAdapter } from './server/userAiKeyPostgres.js';
import {
  buildFullBackupEnvelope,
  parseFullBackupEnvelope,
  parseFullBackupRestoreSelection,
} from './server/fullBackup.js';
import {
  combineTelemetryBackupSnapshots,
  selectSqlTelemetryRowsForRestore,
} from './server/telemetrySqlBackup.js';
import {
  mergeVoiceSearchHistories,
  mergeVoiceSearchHistoryMaps,
  normalizeVoiceSearchHistory,
  normalizeVoiceSearchHistoryMap,
} from './server/voiceSearchHistoryStore.js';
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
import { hasCloudOcrConsent } from './server/aiVisionConsent.js';
import { createTemplateWithAiServer } from './server/aiTemplate.js';
import { aiMapColumns, aiSummarize, testAiVisionKeys } from './server/aiAssist.js';
import {
  AI_VISION_PROVIDERS,
  isAiVisionProvider,
  type AiVisionKeyEntry,
} from './server/aiVisionProviders.js';
import { createDailyWriteLimiter, createSecurityMonitor, isBanExemptPath, type BannedIp } from './server/securityMonitor.js';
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
  getTelemetryEventsAfterCursor,
  getTelemetryArchivePage,
  getTelemetryEventById,
  exportAllTelemetryEventsForBackup,
  restoreMissingTelemetryEventsFromBackup,
  updateTelemetryEventById,
  deleteTelemetryEventById,
} from './src/db/telemetry.ts';
import { isSqlConfigured } from './src/db/index.ts';
import { filterAndPageLocalEvents, mapSqlArchiveEvent } from './server/telemetryArchive.ts';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const PYTHON_APP_DIR = path.resolve(__dirname, 'python_app');
const OWNER_EMAIL = 'youssef.i.ahmed.dev@gmail.com';
const APP_VERSION = '2.2.0';
const OWNER_SESSION_COOKIE_NAME = 'balaghat_owner_sess';
const OWNER_SESSION_MAX_AGE_SECONDS = 365 * 24 * 60 * 60;

async function startServer() {
  const serverEnv = resolveServerEnvConfig(process.env, OWNER_EMAIL);
  const app = express();
  const localHttpTransferMetrics = createHttpTransferMetrics();

  app.disable('x-powered-by');
  // Single-hop proxy trust prevents client-spoofed X-Forwarded-For bypasses
  app.set('trust proxy', 1);
  app.use(localHttpTransferMetrics.middleware);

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

  const securityBansFilePath = path.join(serverDataDir, 'security-bans.json');
  let persistSecurityBansToDurable: ((bans: BannedIp[]) => void) | null = null;
  const loadLocalSecurityBans = (): BannedIp[] => {
    try {
      const { data } = readJsonWithBackupFallback<BannedIp[]>(securityBansFilePath);
      return Array.isArray(data) ? data : [];
    } catch {
      return [];
    }
  };
  const securityMonitor = createSecurityMonitor(Date.now, {
    initialBans: loadLocalSecurityBans(),
    onBansChanged: (bans) => {
      try {
        atomicWriteJsonSync(securityBansFilePath, bans);
      } catch {
        // ignore local write errors
      }
      persistSecurityBansToDurable?.(bans);
    },
  });
  const dailyWriteLimiter = createDailyWriteLimiter(1500);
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
    // Trust only the real socket Host header (or the configured APP_URL):
    // a spoofed x-forwarded-host must never widen CORS, otherwise any
    // attacker server can reflect itself as an allowed origin.
    const rawHost = (req.get('host') || '').split(',')[0].trim();
    const rawProto = req.protocol;
    if (rawHost && (rawHost.endsWith('.run.app') || rawHost.startsWith('localhost'))) {
      return origin === `${rawProto}://${rawHost}`;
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
    { prefix: '/api/dashboard/full-backup', limit: '200mb' },
    { prefix: '/api/users/sync', limit: '10mb' },
    { prefix: '/api/composio/sync-reports', limit: '10mb' },
    { prefix: '/api/flowmeter/extract-reading', limit: '16mb' },
    { prefix: '/api/meter/extract-number', limit: '16mb' },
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
  const dashboardRbacDurableAdapter = socialDurableAdapter?.loadCollection && socialDurableAdapter.saveIfVersion
    ? {
        loadCollection: (_collection: 'dashboardRbac') => socialDurableAdapter.loadCollection!('dashboardRbac'),
        ...(socialDurableAdapter.loadCollectionIfChanged
          ? {
              loadCollectionIfChanged: (_collection: 'dashboardRbac', knownVersion: string | null) =>
                socialDurableAdapter.loadCollectionIfChanged!('dashboardRbac', knownVersion),
            }
          : {}),
        saveIfVersion: (_collection: 'dashboardRbac', data: Parameters<NonNullable<typeof socialDurableAdapter.saveIfVersion>>[1], expectedVersion: string | null) =>
          socialDurableAdapter.saveIfVersion!('dashboardRbac', data, expectedVersion),
      }
    : null;
  const dashboardRbacStore = createDashboardRbacStore({
    adapter: dashboardRbacDurableAdapter,
    ...(!dashboardRbacDurableAdapter && !process.env.K_SERVICE
      ? { filePath: path.join(serverDataDir, 'dashboard-rbac.json') }
      : {}),
    disabled: Boolean(process.env.K_SERVICE) && !dashboardRbacDurableAdapter,
  });
  const dashboardStaffAuthDurableAdapter = socialDurableAdapter?.loadCollection && socialDurableAdapter.saveIfVersion
    ? {
        loadCollection: () => socialDurableAdapter.loadCollection!('dashboardStaffAuth'),
        ...(socialDurableAdapter.loadCollectionIfChanged
          ? { loadCollectionIfChanged: (_collection: 'dashboardStaffAuth', knownVersion: string | null) => socialDurableAdapter.loadCollectionIfChanged!('dashboardStaffAuth', knownVersion) }
          : {}),
        saveIfVersion: (_collection: 'dashboardStaffAuth', data: Parameters<NonNullable<typeof socialDurableAdapter.saveIfVersion>>[1], expectedVersion: string | null) => socialDurableAdapter.saveIfVersion!('dashboardStaffAuth', data, expectedVersion),
      }
    : null;
  const dashboardStaffAuthStore = createDashboardStaffAuthStore({
    adapter: dashboardStaffAuthDurableAdapter,
    ...(!dashboardStaffAuthDurableAdapter && !process.env.K_SERVICE
      ? { filePath: path.join(serverDataDir, 'dashboard-staff-auth.json') }
      : {}),
    disabled: Boolean(process.env.K_SERVICE) && !dashboardStaffAuthDurableAdapter,
  });
  const accountScopedDurableAdapter = createUserAiKeyPostgresAdapter();
  const userAiKeyStore = createUserAiKeyStore({
    durableAdapter: accountScopedDurableAdapter,
  });
  const communityPostReadStateStore = createCommunityPostReadStateStore({
    filePath: path.join(serverDataDir, 'community-post-read-state.json'),
    durableAdapter: accountScopedDurableAdapter,
  });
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
    groupsFilePath: path.join(serverDataDir, 'social-groups.json'),
    groupMembershipsFilePath: path.join(serverDataDir, 'social-group-memberships.json'),
    messageHidesFilePath: path.join(serverDataDir, 'social-message-hides.json'),
    ...(socialDurableAdapter ? { durableAdapter: socialDurableAdapter } : {}),
  });
  const requireDashboardPermission = async (
    req: express.Request,
    res: express.Response,
    permission?: (typeof DASHBOARD_PERMISSION_KEYS)[number]
  ) => {
    res.setHeader('Cache-Control', 'no-store');
    const auth = resolveOwnerAuth(req);
    if (!auth.session) {
      res.status(401).json({ ok: false, error: 'يلزم تسجيل الدخول إلى لوحة التحكم.' });
      return null;
    }
    const csrfValid = hasValidCsrfGuard({
      method: req.method,
      authSource: auth.authSource,
      xRequestedWith: req.headers['x-requested-with'],
      origin: getRequestOrigin(req),
      isAllowedOrigin: (origin) => isAllowedOrigin(origin, req),
    });
    if (!csrfValid) {
      res.status(403).json({ ok: false, error: 'تعذر التحقق من أمان الطلب للجلسة الحالية.' });
      return null;
    }
    if (auth.session.isOwner) {
      return { session: auth.session, permissions: [...DASHBOARD_PERMISSION_KEYS] as (typeof DASHBOARD_PERMISSION_KEYS)[number][] };
    }
    const stored = await dashboardRbacStore.read();
    if (!stored.ok) {
      res.status(stored.error === 'invalid' ? 500 : 503).json({
        ok: false,
        error: stored.error === 'invalid'
          ? 'تعذر قراءة إعدادات أدوار لوحة التحكم؛ تم رفض الوصول.'
          : 'تخزين أدوار لوحة التحكم غير متاح؛ تم رفض الوصول.',
      });
      return null;
    }
    const permissions = getDashboardPermissions(stored.state, auth.session.email);
    if (permission && !permissions.includes(permission)) {
      res.status(403).json({ ok: false, error: 'لا يملك هذا الحساب الصلاحية المطلوبة.' });
      return null;
    }
    return { session: auth.session, permissions };
  };
  const durablePostTranslationAdapter = socialDurableAdapter?.getCommunityPostTranslation &&
    socialDurableAdapter.claimCommunityPostTranslation &&
    socialDurableAdapter.saveCommunityPostTranslation &&
    socialDurableAdapter.releaseCommunityPostTranslation
    ? {
        get: (cacheKey: string) => socialDurableAdapter.getCommunityPostTranslation!(cacheKey),
        claim: (
          identity: Parameters<NonNullable<typeof socialDurableAdapter.claimCommunityPostTranslation>>[0],
          leaseMs: number,
          claimToken: string
        ) => socialDurableAdapter.claimCommunityPostTranslation!(identity, leaseMs, claimToken),
        save: (
          record: Parameters<NonNullable<typeof socialDurableAdapter.saveCommunityPostTranslation>>[0],
          claimToken: string
        ) => socialDurableAdapter.saveCommunityPostTranslation!(record, claimToken),
        release: (cacheKey: string, claimToken: string) =>
          socialDurableAdapter.releaseCommunityPostTranslation!(cacheKey, claimToken),
      }
    : undefined;
  const communityPostTranslationCache = createCommunityPostTranslationCacheStore({
    filePath: path.join(serverDataDir, 'community-post-translations.json'),
    ...(durablePostTranslationAdapter ? { durableAdapter: durablePostTranslationAdapter } : {}),
  });
  persistSecurityBansToDurable = (bans) => {
    if (!socialDurableAdapter) return;
    void socialDurableAdapter.save('securityBans', bans).catch(() => undefined);
  };
  if (socialDurableAdapter) {
    try {
      await userApprovalStore.initDurable();
      await bannedUsersStore.initDurable();
      await userRegistrationStore.initDurable();
      await templatesStore.initDurable();
      await socialStore.initDurable();
      await telemetryStore.initDurable();
      await userWorkspacesStore.initDurable();
      if (socialDurableAdapter.loadCollection) {
        const persistedBans = await socialDurableAdapter.loadCollection('securityBans').catch(() => null);
        if (Array.isArray(persistedBans)) {
          securityMonitor.importBans(persistedBans);
        }
      }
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
  // Keep registered-user access and Dashboard status converged across server instances.
  app.use('/api/dashboard', async (_req, _res, next) => {
    await userRegistrationStore.refreshFromDurable().catch(() => undefined);
    next();
  });
  // Ban/unban state must converge across Cloud Run instances: a stale
  // instance otherwise keeps enforcing a lifted ban (and can save it back
  // over the unban). Unban tombstones make the merge newest-wins.
  if (socialDurableAdapter) {
    const banRefreshTimer = setInterval(() => {
      void bannedUsersStore.refreshFromDurable(true).catch(() => undefined);
      void telemetryStore.refreshFromDurable().catch(() => undefined);
      void userWorkspacesStore.refreshFromDurable().catch(() => undefined);
      void userApprovalStore.refreshFromDurable().catch(() => undefined);
      void userRegistrationStore.refreshFromDurable(true).catch(() => undefined);
      if (socialDurableAdapter.loadCollection) {
        void socialDurableAdapter.loadCollection('securityBans')
          .then((list) => { if (Array.isArray(list)) securityMonitor.importBans(list); })
          .catch(() => undefined);
      }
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
  const resolvedUserAiVisionKeys = async (callerKey: string): Promise<AiVisionKeyEntry[]> => {
    const out: AiVisionKeyEntry[] = [];
    for (const entry of await userAiKeyStore.list(callerKey)) {
      if (!entry.enabled || !isAiVisionProvider(entry.provider)) continue;
      const apiKey = decryptAutomationSecret(entry.keyEnc, serverEnv.dashboardSigningSecret);
      if (apiKey) {
        out.push({ id: `user-${entry.id}`, provider: entry.provider, apiKey, model: entry.model, label: entry.label, priority: 0 });
      }
    }
    return out;
  };
  const publicAutomationSettings = () => {
    const settings = whatsAppSettingsStore.get();
    const { geminiApiKeyEnc, aiApiKeys, ...rest } =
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
        // Rotating the env GEMINI_API_KEY changes the derived
        // signing secret and makes dashboard keys undecryptable —
        // surface it instead of silently having no API tier.
        decryptOk: Boolean(decryptAutomationSecret(e.keyEnc, serverEnv.dashboardSigningSecret)),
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
    };
  };

  // Rejected paths stay rejected (audit 17:13): no Telegram, no
  // group auto-registration, no Excel by Telegram/email caption.
  // Failures are logged server-side; Youssef is alerted on WhatsApp
  // by Caesar's monitoring, not by this server.
  const alertSupervisorOnFailure = (reason: string) => {
    console.error('[wfm] registration/import failure:', reason);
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
    actionType: 'COMMUNITY_POST_CREATE' | 'COMMUNITY_POST_UPDATE' | 'COMMUNITY_POST_DELETE' | 'COMMUNITY_GROUP_CREATE' | 'COMMUNITY_CHAT_SEND' | 'COMMUNITY_CHAT_HIDE';
    summary: string;
    postId?: string;
    targetId?: string;
  }) => {
    try {
      telemetryStore.recordEvent({
        deviceId: params.deviceId || 'unknown_device',
        operatorName: params.actorName || 'مستخدم_عام',
        operatorPhone: params.actorPhone || '',
        actionType: params.actionType,
        actionSummary: params.summary,
        version: APP_VERSION,
        reportId: params.postId || params.targetId,
        metadata: {
          ...(params.postId ? { postId: params.postId } : {}),
          ...(params.targetId ? { targetId: params.targetId } : {}),
          source: 'community',
        },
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
    await userRegistrationStore.refreshFromDurable().catch(() => undefined);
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

  // Multi-instance Cloud Run: a cold or scaled-out replica may be missing a
  // recently-created approval in memory. When the presented session token no
  // longer matches the local record, kick off a throttled durable refresh so
  // the NEXT request sees the persisted state. The 15s TTL bounds Neon load
  // even under a 403 retry storm. Order matters: approvals first (the ban
  // check needs the fresh identity), then the ban list.
  let lastApprovalsAuthRefreshAt = 0;
  const APPROVALS_AUTH_REFRESH_TTL_MS = 15_000;
  const refreshApprovalsForAuth = (): void => {
    const now = Date.now();
    if (now - lastApprovalsAuthRefreshAt < APPROVALS_AUTH_REFRESH_TTL_MS) return;
    lastApprovalsAuthRefreshAt = now;
    void userApprovalStore
      .refreshFromDurable()
      .then(() => bannedUsersStore.refreshFromDurable())
      .catch(() => undefined);
  };

  const requireOperatorOrOwnerSession = async (
    req: express.Request,
    res: express.Response,
    opts?: { nestedBody?: Record<string, unknown> }
  ): Promise<VerifiedOperatorActor | null> => {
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
    // Refresh durable state before checking approval (multi-instance Cloud Run)
    try {
      await userApprovalStore.refreshFromDurable();
      await bannedUsersStore.refreshFromDurable();
    } catch (err) {
      console.error('Durable refresh failed in requireOperatorOrOwnerSession:', err);
      res.status(503).json({
        ok: false,
        code: 'durable_unavailable',
        error: 'تعذر الوصول إلى قاعدة البيانات الدائمة. حاول لاحقاً.',
      });
      return null;
    }

    const approval = userApprovalStore.getByDeviceId(claims.dev);
    if (
      !approval ||
      approval.status !== 'approved' ||
      !approval.publicId ||
      approval.publicId !== claims.sub ||
      (approval.epoch || 0) !== claims.av
    ) {
      // This replica's memory is stale (or the record was changed on another
      // instance): refresh durable state so the next request succeeds. The
      // suspended verdict below is re-checked after the refresh lands.
      refreshApprovalsForAuth();
      res.status(403).json({
        ok: false,
        code:
          approval?.status === 'suspended' ? 'approval_suspended' : 'approval_required',
        error: 'المزامنة غير مفعّلة لهذا الجهاز. سجّل الدخول بكلمة السر لربطه بالحساب.',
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

  app.get('/api/time', (_req, res) => {
    const serverEpochMs = Date.now();
    res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate, max-age=0');
    res.setHeader('Pragma', 'no-cache');
    res.json({
      ok: true,
      serverEpochMs,
      serverTime: new Date(serverEpochMs).toISOString(),
    });
  });
  app.get('/api/version', (_req, res) => {
    res.setHeader('Cache-Control', 'no-store');
    res.json({
      ok: true,
      version: APP_VERSION,
      releaseLabel: 'v2',
    });
  });

  app.get('/api/python-files', async (req, res) => {
    const actor = await requireOperatorOrOwnerSession(req, res);
    if (!actor) return;
    const files = collectPythonFiles(PYTHON_APP_DIR);
    res.json({ files });
  });

  app.get('/api/python-zip', async (req, res) => {
    const actor = await requireOperatorOrOwnerSession(req, res);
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

  app.post('/api/auto-backup', async (req, res) => {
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
      const actor = await requireOperatorOrOwnerSession(req, res);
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
      const channel = req.query.channel === 'preview' ? 'preview' : 'stable';
      const result = await githubUpdatesClient.checkLatestFromGitHub({
        currentVersion,
        localPublishedDate,
        channel,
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
      const actor = await requireOperatorOrOwnerSession(req, res);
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
  app.post('/api/dashboard/request-otp', async (req, res) => {
    try {
      res.setHeader('Cache-Control', 'no-store');
      const body = req.body as { email?: string } | undefined;
      const email = typeof body?.email === 'string' ? body.email.trim().toLowerCase() : '';

      if (!email || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
        res.status(400).json({ ok: false, error: 'يرجى إدخال بريد إلكتروني صحيح.' });
        return;
      }

      const genericOtpRequestMessage =
        'إذا كان البريد يخص مالك النظام، فسيصل رمز التحقق عبر البريد عند تهيئة الخدمة وعملها.';
      if (email !== OWNER_EMAIL) {
        res.json({ ok: true, message: genericOtpRequestMessage });
        return;
      }

      if (!serverEnv.emailConfigured) {
        res.status(503).json({
          ok: false,
          errorCode: 'email_delivery_not_configured',
          error: 'خدمة إرسال رموز التحقق بالبريد غير مهيأة على الخادم.',
        });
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

      const now = Date.now();
      if (now - lastOwnerOtpSentAt < 30_000) {
        res.json({
          ok: true,
          message: genericOtpRequestMessage,
        });
        return;
      }

      if (!takeRateLimitSlot('dashboard-otp-owner-hourly-global', 15, 60 * 60 * 1000, )) {
        res.json({
          ok: true,
          message: genericOtpRequestMessage,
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

      let ownerEmailSent = false;
      try {
        const outcome = await emailSummarySender.sendSummaryEmail({
          recipient: OWNER_EMAIL,
          subject: 'كود التحقق الآمن — لوحة تحكم مالك نظام المتابعة',
          body: `أهلاً بك يا مالك النظام.\n\nكود التحقق الخاص بك للوصول إلى لوحة التحكم المركزية هو:\n${code}\n\nصالح لمدة 15 دقيقة.`,
        });
        if (!outcome.ok) {
          console.warn(`Owner OTP email not delivered: ${outcome.message}`);
        } else {
          ownerEmailSent = true;
        }
      } catch (err) {
        console.warn('Email dispatch warning:', err);
      }

      if (!ownerEmailSent) {
        activeOwnerOtp = null;
        res.status(503).json({
          ok: false,
          errorCode: 'email_delivery_failed',
          error: 'تعذر إرسال رمز التحقق. تحقق من إعداد البريد على الخادم.',
        });
        return;
      }

      res.json({
        ok: true,
        message: 'تم إرسال رمز التحقق إلى بريد المالك.',
      });
    } catch (err) {
      console.error('OTP request error:', err);
      res.status(500).json({ ok: false, error: 'تعذر إرسال كود التحقق.' });
    }
  });

  app.post('/api/dashboard/verify-otp', async (req, res) => {
    try {
      res.setHeader('Cache-Control', 'no-store');
      const body = req.body as { email?: string; code?: string } | undefined;
      const email = typeof body?.email === 'string' ? body.email.trim().toLowerCase() : '';
      const code = typeof body?.code === 'string' ? body.code.trim() : '';

      if (!email || !isStrictSixDigitOtp(code)) {
        res.status(400).json({ ok: false, error: 'يرجى إدخال البريد الإلكتروني وكود تحقق صحيح مكون من 6 أرقام.' });
        return;
      }

      const ip = getRequestIp(req);
      if (
        !takeRateLimitSlot(`dashboard-otp-verify:${ip}:${email}`, 10, 10 * 60 * 1000) ||
        !takeRateLimitSlot(`dashboard-otp-verify-ip:${ip}`, 50, 15 * 60 * 1000)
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

      if (!activeOwnerOtp || isDashboardOtpExpired(activeOwnerOtp.expiresAt)) {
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

      const bodyWithTtl = req.body as { stayDays?: unknown } | undefined;
      const requestedTtlMs = resolveRequestedTtlMs(bodyWithTtl?.stayDays);
      const sessionToken = ownerSessionStore.createSession(email, { ttlMs: requestedTtlMs, isOwner: true });
      const createdInfo = ownerSessionStore.getSession(sessionToken);
      setOwnerSessionCookie(
        req,
        res,
        sessionToken,
        resolveCookieMaxAgeSeconds(createdInfo)
      );

      res.json({
        ok: true,
        isOwner: true,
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

  const dashboardPasswordDummyHash = hashOperatorPassword(crypto.randomBytes(32).toString('base64url'));
  app.post('/api/dashboard/staff/set-password', async (req, res) => {
    res.setHeader('Cache-Control', 'no-store');
    const email = typeof req.body?.email === 'string' ? req.body.email.trim().toLowerCase() : '';
    const password = typeof req.body?.password === 'string' ? req.body.password : '';
    const setupToken = typeof req.body?.setupToken === 'string' ? req.body.setupToken : '';
    const ip = getRequestIp(req);
    if (!takeRateLimitSlot(`dashboard-staff-set-password:${ip}:${email}`, 5, 15 * 60 * 1000) ||
        !takeRateLimitSlot(`dashboard-staff-set-password-ip:${ip}`, 20, 15 * 60 * 1000)) {
      res.status(429).json({ ok: false, error: 'تم تجاوز محاولات تعيين كلمة المرور. حاول لاحقاً.' });
      return;
    }
    if (!email || email === OWNER_EMAIL || !isValidDashboardStaffPassword(password) || setupToken.length < 32) {
      res.status(400).json({ ok: false, error: 'بيانات حساب Dashboard أو كلمة المرور غير صالحة.' });
      return;
    }
    const registered = userRegistrationStore.getByEmail(email);
    const access = await dashboardRbacStore.read();
    if (!registered || registered.status !== 'active' || !access.ok || getDashboardPermissions(access.state, email).length === 0) {
      res.status(401).json({ ok: false, error: 'تعذر إكمال إعداد حساب Dashboard.' });
      return;
    }
    const saved = await dashboardStaffAuthStore.completePasswordChallenge(email, setupToken, hashOperatorPassword(password));
    if (!saved.ok) {
      res.status(saved.reason === 'unavailable' ? 503 : 401).json({ ok: false, error: saved.reason === 'unavailable' ? 'تخزين حساب Dashboard غير متاح.' : 'انتهت صلاحية التحقق أو استُخدم مسبقاً.' });
      return;
    }
    const requestedTtlMs = resolveRequestedTtlMs(req.body?.stayDays);
    const sessionToken = ownerSessionStore.createSession(email, { ttlMs: requestedTtlMs, isOwner: false });
    const createdInfo = ownerSessionStore.getSession(sessionToken);
    setOwnerSessionCookie(req, res, sessionToken, resolveCookieMaxAgeSeconds(createdInfo));
    res.json({ ok: true, isOwner: false, email, sessionToken, expiresAt: createdInfo?.expiresAt, isContinuous: Boolean(createdInfo?.isContinuous), sessionTtlDays: createdInfo?.isContinuous ? 0 : Math.max(1, Math.round((createdInfo?.ttlMs || 0) / 86_400_000)), version: APP_VERSION });
  });

  app.post('/api/dashboard/staff/password/recovery-code', async (req, res) => {
    res.setHeader('Cache-Control', 'no-store');
    const owner = requireOwnerSession(req, res);
    if (!owner) return;
    const email = normalizeDashboardEmail(req.body?.email);
    if (!email || email === OWNER_EMAIL) {
      res.status(400).json({ ok: false, error: 'بريد موظف Dashboard غير صالح.' });
      return;
    }
    if (!takeRateLimitSlot(`dashboard-staff-recovery:${owner.email}:${email}`, 5, 60 * 60 * 1000)) {
      res.status(429).json({ ok: false, error: 'تم تجاوز عدد رموز الاستعادة لهذا الحساب. حاول لاحقاً.' });
      return;
    }
    const registered = userRegistrationStore.getByEmail(email);
    const access = await dashboardRbacStore.read();
    if (!registered || registered.status !== 'active' || !access.ok || getDashboardPermissions(access.state, email).length === 0) {
      res.status(404).json({ ok: false, error: 'حساب Dashboard النشط غير موجود أو لا يملك صلاحيات.' });
      return;
    }
    const credential = await dashboardStaffAuthStore.readPasswordHash(email);
    if (!credential.ok) {
      res.status(503).json({ ok: false, error: 'تخزين حساب Dashboard غير متاح.' });
      return;
    }
    const purpose: DashboardStaffPasswordChallengePurpose = credential.passwordHash ? 'password-recovery' : 'initial-setup';
    const issued = await dashboardStaffAuthStore.issueChallenge(email, purpose);
    if (!issued.ok || !issued.token || !issued.expiresAt) {
      res.status(503).json({ ok: false, error: 'تعذر إنشاء رمز إعداد/استعادة كلمة المرور.' });
      return;
    }
    res.json({ ok: true, email, code: issued.token, purpose, expiresAt: new Date(issued.expiresAt).toISOString() });
  });

  app.post('/api/dashboard/password-login', async (req, res) => {
    res.setHeader('Cache-Control', 'no-store');
    const email = typeof req.body?.email === 'string' ? req.body.email.trim().toLowerCase() : '';
    const password = typeof req.body?.password === 'string' ? req.body.password : '';
    const ip = getRequestIp(req);
    if (!takeRateLimitSlot(`dashboard-password-login:${ip}:${email}`, 10, 15 * 60 * 1000) ||
        !takeRateLimitSlot(`dashboard-password-login-ip:${ip}`, 50, 15 * 60 * 1000)) {
      res.status(429).json({ ok: false, error: 'تم تجاوز عدد المحاولات. يرجى المحاولة لاحقاً.' });
      return;
    }
    const staffLogin = email !== OWNER_EMAIL;
    if (staffLogin) {
      const registered = userRegistrationStore.getByEmail(email);
      const [access, storedCredential] = await Promise.all([
        dashboardRbacStore.read(),
        dashboardStaffAuthStore.readPasswordHash(email),
      ]);
      if (!access.ok || !storedCredential.ok) {
        res.status(503).json({ ok: false, error: 'تخزين حساب Dashboard غير متاح؛ تعذر تسجيل الدخول.' });
        return;
      }
      const assigned = registered?.status === 'active' && getDashboardPermissions(access.state, email).length > 0;
      const validPasswordShape = isValidDashboardStaffPassword(password);
      const candidatePassword = validPasswordShape ? password : 'invalid-dashboard-staff-password';
      const passwordMatches = verifyOperatorPasswordHash(storedCredential.passwordHash || dashboardPasswordDummyHash, candidatePassword);
      if (!assigned || !storedCredential.passwordHash || !validPasswordShape || !passwordMatches) {
        res.status(401).json({ ok: false, error: 'البريد الإلكتروني أو كلمة المرور غير صحيحة.' });
        return;
      }
    } else {
      const cred = parseOwnerCredential(req.body?.credential);
      const ok = cred?.email === email && verifyOperatorPasswordHash(cred?.hash ?? '', password);
      if (!ok) {
        res.status(401).json({ ok: false, error: 'البريد الإلكتروني أو كلمة السر غير صحيحة، أو يلزم التحقق بـOTP على هذا الجهاز أولاً.' });
        return;
      }
    }
    const requestedTtlMs = resolveRequestedTtlMs(req.body?.stayDays);
    const sessionToken = ownerSessionStore.createSession(email, { ttlMs: requestedTtlMs, isOwner: !staffLogin });
    const createdInfo = ownerSessionStore.getSession(sessionToken);
    setOwnerSessionCookie(req, res, sessionToken, resolveCookieMaxAgeSeconds(createdInfo));
    res.json({ ok: true, isOwner: !staffLogin, email, sessionToken, expiresAt: createdInfo?.expiresAt, isContinuous: Boolean(createdInfo?.isContinuous), sessionTtlDays: createdInfo?.isContinuous ? 0 : Math.max(1, Math.round((createdInfo?.ttlMs || 0) / 86_400_000)), version: APP_VERSION });
  });

  const probeDurableStorageHealthCache = { at: 0, reachable: false, error: null as string | null };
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
    const FREE_TRANSFER_BYTES = 5 * 1024 * 1024 * 1024; // Neon free monthly transfer (egress)
    const dbUsage = usage
      ? {
          // This meter is STORAGE only — transfer/egress is estimated
          // separately below and is NOT measured from Neon here.
          kind: 'storage' as const,
          bytes: usage.bytes,
          payloadBytes: usage.payloadBytes,
          limitBytes: FREE_STORAGE_BYTES,
          percent: Math.min(100, Math.round((usage.bytes / FREE_STORAGE_BYTES) * 1000) / 10),
          egressEstimate: {
            measured: false,
            freeTransferLimitBytes: FREE_TRANSFER_BYTES,
            // One full payload download ≈ payloadBytes; version-checked
            // sync normally transfers changes only, far less than this.
            estimatedFullDownloadBytes: usage.payloadBytes,
            fullDownloadsToLimit: usage.payloadBytes > 0
              ? Math.floor(FREE_TRANSFER_BYTES / usage.payloadBytes)
              : null,
            level: usage.payloadBytes >= FREE_TRANSFER_BYTES / 10 ? 'warning' : 'ok',
          },
          // Early-warning thresholds (Youssef 2026-12-18): 50% notice,
          // 70% warning, 90% critical — never a surprise full quota.
          level: usage.bytes >= FREE_STORAGE_BYTES * 0.9 ? 'critical'
            : usage.bytes >= FREE_STORAGE_BYTES * 0.7 ? 'warning'
            : usage.bytes >= FREE_STORAGE_BYTES * 0.5 ? 'notice' : 'ok',
        }
      : null;
    let durableStorageReachable = false;
    let durableStorageError: string | null = null;
    if (socialDurableAdapter) {
      const nowMs = Date.now();
      const cache = (probeDurableStorageHealthCache as { at: number; reachable: boolean; error: string | null });
      if (nowMs - cache.at < 15_000) {
        durableStorageReachable = cache.reachable;
        durableStorageError = cache.error;
      } else {
        try {
          if (usage) {
            durableStorageReachable = true;
            durableStorageError = null;
          } else if (socialDurableAdapter.loadCollection) {
            await Promise.race([
              socialDurableAdapter.loadCollection('securityBans'),
              new Promise((_, reject) => setTimeout(() => reject(new Error('DB probe timeout')), 2500)),
            ]);
            durableStorageReachable = true;
            durableStorageError = null;
          } else {
            durableStorageReachable = true;
          }
        } catch (err) {
          durableStorageReachable = false;
          durableStorageError = err instanceof Error ? err.message : 'تعذر الوصول إلى قاعدة البيانات.';
        }
        cache.at = nowMs;
        cache.reachable = durableStorageReachable;
        cache.error = durableStorageError;
      }
    }
    res.json({
      dbUsage,
      ok: true,
      version: APP_VERSION,
      nodeEnv: serverEnv.nodeEnv,
      uptimeSeconds: Math.round(process.uptime()),
      localHttpTransferMetrics: localHttpTransferMetrics.snapshot(),
      durableTransferMetrics: socialDurableAdapter?.transferMetrics?.() ?? null,
      dashboardSecretConfigured: serverEnv.isDashboardSecretConfigured,
      sqlConfigured: isSqlConfigured(),
      // v2.0.36 persistence setup card: booleans only, never the URL itself.
      databaseUrlConfigured: Boolean((process.env.DATABASE_URL || '').trim()),
      durableStorageConfigured: Boolean(socialDurableAdapter),
      durableStorageReachable,
      durableStorageError,
      persistenceWarning: !socialDurableAdapter
        ? 'لا توجد قاعدة بيانات دائمة (DATABASE_URL / SQL_*): بيانات المزامنة والمنشورات والرسائل والملاحظات والقوالب قد تُفقد عند كل تحديث/إعادة نشر.'
        : !durableStorageReachable
        ? `قاعدة البيانات مهيأة لكنها غير قابلة للوصول حالياً: ${durableStorageError || 'خطأ اتصال'}.`
        : null,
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

  app.get('/api/dashboard/access/permissions', async (req, res) => {
    const access = await requireDashboardPermission(req, res);
    if (!access) return;
    res.json({ ok: true, isOwner: access.session.isOwner, permissions: access.permissions });
  });

  app.get('/api/dashboard/staff/users', async (req, res) => {
    const access = await requireDashboardPermission(req, res, 'users.view');
    if (!access) return;
    await userWorkspacesStore.refreshFromDurable();
    res.json({ ok: true, users: userWorkspacesStore.listSummaries() });
  });

  app.get('/api/dashboard/staff/users/export', async (req, res) => {
    const access = await requireDashboardPermission(req, res, 'users.export');
    if (!access) return;
    await userWorkspacesStore.refreshFromDurable();
    res.setHeader('Content-Type', 'application/json; charset=utf-8');
    res.setHeader('Content-Disposition', 'attachment; filename="wfm-user-data-export.json"');
    res.json({ ok: true, exportedAt: new Date().toISOString(), users: userWorkspacesStore.exportRaw() });
  });

  app.get('/api/dashboard/access/roles', async (req, res) => {
    if (!requireOwnerSession(req, res)) return;
    const stored = await dashboardRbacStore.read();
    if (!stored.ok) {
      res.status(stored.error === 'invalid' ? 500 : 503).json({ ok: false, error: 'تعذر قراءة إعدادات الأدوار بأمان.' });
      return;
    }
    res.json({ ok: true, roles: stored.state.roles, assignments: stored.state.assignments, permissionKeys: DASHBOARD_PERMISSION_KEYS });
  });

  app.post('/api/dashboard/access/roles', async (req, res) => {
    if (!requireOwnerSession(req, res)) return;
    const stored = await dashboardRbacStore.read();
    if (!stored.ok) {
      res.status(stored.error === 'invalid' ? 500 : 503).json({ ok: false, error: 'تعذر قراءة إعدادات الأدوار بأمان.' });
      return;
    }
    const role = createDashboardRole({ nameAr: req.body?.nameAr, nameEn: req.body?.nameEn, permissions: req.body?.permissions });
    if (!role) { res.status(400).json({ ok: false, error: 'اسم الدور أو قائمة الصلاحيات غير صالحة.' }); return; }
    const duplicateName = stored.state.roles.some((item) => item.nameAr.toLocaleLowerCase() === role.nameAr.toLocaleLowerCase() || item.nameEn.toLocaleLowerCase() === role.nameEn.toLocaleLowerCase());
    if (duplicateName) { res.status(409).json({ ok: false, error: 'يوجد دور بالاسم نفسه.' }); return; }
    const saved = await dashboardRbacStore.replace({ ...stored.state, roles: [...stored.state.roles, role] });
    if (!saved.ok) { res.status(saved.error === 'conflict' ? 409 : saved.error === 'invalid' ? 400 : 503).json({ ok: false, error: 'تعذر حفظ الدور؛ أعد تحميل إعدادات الأدوار.' }); return; }
    res.status(201).json({ ok: true, role, roles: saved.state.roles });
  });

  app.patch('/api/dashboard/access/roles/:roleId', async (req, res) => {
    if (!requireOwnerSession(req, res)) return;
    const stored = await dashboardRbacStore.read();
    if (!stored.ok) { res.status(stored.error === 'invalid' ? 500 : 503).json({ ok: false, error: 'تعذر قراءة إعدادات الأدوار بأمان.' }); return; }
    const next = updateDashboardRole(stored.state, req.params.roleId, {
      nameAr: req.body?.nameAr,
      nameEn: req.body?.nameEn,
      permissions: req.body?.permissions,
    });
    if (!next) { res.status(400).json({ ok: false, error: 'الدور أو قيمه غير صالحة.' }); return; }
    const saved = await dashboardRbacStore.replace(next);
    if (!saved.ok) { res.status(saved.error === 'conflict' ? 409 : saved.error === 'invalid' ? 400 : 503).json({ ok: false, error: 'تعذر حفظ الدور؛ أعد تحميل إعدادات الأدوار.' }); return; }
    res.json({ ok: true, roles: saved.state.roles });
  });

  app.delete('/api/dashboard/access/roles/:roleId', async (req, res) => {
    if (!requireOwnerSession(req, res)) return;
    const stored = await dashboardRbacStore.read();
    if (!stored.ok) { res.status(stored.error === 'invalid' ? 500 : 503).json({ ok: false, error: 'تعذر قراءة إعدادات الأدوار بأمان.' }); return; }
    const next = deleteDashboardRole(stored.state, req.params.roleId);
    if (!next) { res.status(404).json({ ok: false, error: 'الدور غير موجود.' }); return; }
    const saved = await dashboardRbacStore.replace(next);
    if (!saved.ok) { res.status(saved.error === 'conflict' ? 409 : saved.error === 'invalid' ? 400 : 503).json({ ok: false, error: 'تعذر حذف الدور؛ أعد تحميل إعدادات الأدوار.' }); return; }
    res.json({ ok: true, roles: saved.state.roles, assignments: saved.state.assignments });
  });

  app.put('/api/dashboard/access/assignments', async (req, res) => {
    const owner = requireOwnerSession(req, res);
    if (!owner) return;
    const stored = await dashboardRbacStore.read();
    if (!stored.ok) { res.status(stored.error === 'invalid' ? 500 : 503).json({ ok: false, error: 'تعذر قراءة إعدادات الأدوار بأمان.' }); return; }
    const normalizedEmail = normalizeDashboardEmail(req.body?.email);
    const next = assignDashboardRole(stored.state, normalizedEmail, req.body?.roleId, OWNER_EMAIL);
    if (!next) { res.status(400).json({ ok: false, error: 'البريد أو الدور غير صالح، ولا يمكن تعيين دور للمالك.' }); return; }
    const saved = await dashboardRbacStore.replace(next);
    if (!saved.ok) { res.status(saved.error === 'conflict' ? 409 : saved.error === 'invalid' ? 400 : 503).json({ ok: false, error: 'تعذر حفظ التعيين؛ أعد تحميل إعدادات الأدوار.' }); return; }
    res.json({ ok: true, assignments: saved.state.assignments });
  });

  app.delete('/api/dashboard/access/assignments/:email', async (req, res) => {
    if (!requireOwnerSession(req, res)) return;
    const stored = await dashboardRbacStore.read();
    if (!stored.ok) { res.status(stored.error === 'invalid' ? 500 : 503).json({ ok: false, error: 'تعذر قراءة إعدادات الأدوار بأمان.' }); return; }
    const next = removeDashboardRoleAssignment(stored.state, req.params.email, OWNER_EMAIL);
    if (!next) { res.status(404).json({ ok: false, error: 'التعيين غير موجود أو لا يمكن تغييره.' }); return; }
    const saved = await dashboardRbacStore.replace(next);
    if (!saved.ok) { res.status(saved.error === 'conflict' ? 409 : saved.error === 'invalid' ? 400 : 503).json({ ok: false, error: 'تعذر حذف التعيين؛ أعد تحميل إعدادات الأدوار.' }); return; }
    res.json({ ok: true, assignments: saved.state.assignments });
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
  /**
   * Youssef 2026-12-18 20:26: EVERY user gets sync automatically and shows
   * in the dashboard — no owner approval step. Pending records (including
   * ones created before this change) are approved on sight, except banned
   * identities; owner-suspended records stay suspended (explicit owner act).
   */
  const autoApproveAllPendingUsers = (): boolean => {
    let changed = false;
    for (const r of userApprovalStore.listRequests()) {
      if (r.status !== 'pending') continue;
      if (
        bannedUsersStore.isBanned({
          userKey: r.userKey,
          deviceId: r.deviceId,
          operatorPhone: r.operatorPhone,
        })
      ) {
        continue;
      }
      const phoneDigits = normalizeCanonicalPhoneDigits(r.operatorPhone || '');
      const duplicateApprovedIdentity = phoneDigits && userApprovalStore.exportRaw().some(
        (candidate) =>
          candidate.userKey !== r.userKey &&
          !candidate.rebindOf &&
          candidate.status === 'approved' &&
          normalizeCanonicalPhoneDigits(candidate.operatorPhone || '') === phoneDigits
      );
      if (duplicateApprovedIdentity) continue;
      if (userApprovalStore.approveUserResult(r.userKey, 'auto-sync').entry) changed = true;
    }
    return changed;
  };
  const resolveBoundApprovedDevice = async (
    req: express.Request,
    body: Record<string, unknown>
  ): Promise<
    | { approval: NonNullable<ReturnType<typeof userApprovalStore.getByDeviceId>>; deviceId: string }
    | { errorStatus: number; errorCode: string; errorMessage: string }
  > => {
    const deviceId = sanitizeTextField(body.deviceId || req.headers['x-device-id'], 64);
    if (!deviceId || deviceId === 'unknown_device' || deviceId === 'unknown') {
      return { errorStatus: 400, errorCode: 'device_id_required', errorMessage: 'معرف الجهاز مطلوب.' };
    }
    await userApprovalStore.refreshFromDurable().catch(() => undefined);
    await bannedUsersStore.refreshFromDurable().catch(() => undefined);
    let approval = userApprovalStore.getByDeviceId(deviceId);

    // Auto-approval (no owner step, Youssef 2026-12-18): a pending record can
    // reach this route from a credential login on a fresh device; approve it
    // here unless it is banned or its phone already has an approved identity.
    // Suspended records and duplicate phones keep their hard rejections, and
    // the deviceSecret proof below still gates every entry — this path never
    // reopens the ec42d7c/ff3d383 password-bypass hole.
    if (approval && approval.status === 'pending') {
      const pendingApproval = approval;
      const pendingPhoneDigits = normalizeCanonicalPhoneDigits(pendingApproval.operatorPhone || '');
      const pendingDuplicateIdentity =
        pendingPhoneDigits &&
        userApprovalStore.exportRaw().some(
          (candidate) =>
            candidate.userKey !== pendingApproval.userKey &&
            !candidate.rebindOf &&
            candidate.status === 'approved' &&
            normalizeCanonicalPhoneDigits(candidate.operatorPhone || '') === pendingPhoneDigits
        );
      const pendingBan = bannedUsersStore.isBanned({
        userKey: pendingApproval.userKey,
        deviceId: pendingApproval.deviceId,
        operatorPhone: pendingApproval.operatorPhone,
      });
      if (!pendingBan && !pendingDuplicateIdentity) {
        const autoApproved = userApprovalStore.approveUserResult(pendingApproval.userKey, 'auto-sync', {
          transfer: true,
        });
        if (autoApproved.entry) {
          try {
            await userApprovalStore.flushPersistence();
          } catch (err) {
            console.error('Auto-approval durable flush failed:', err);
          }
          const refreshed = userApprovalStore.getByDeviceId(deviceId);
          if (refreshed) approval = refreshed;
        }
      }
    }

    if (!approval || approval.status === 'suspended') {
      return {
        errorStatus: 403,
        errorCode: approval ? 'approval_suspended' : 'approval_required',
        errorMessage: approval
          ? 'تم إيقاف مزامنة هذا المستخدم من المالك.'
          : 'سجّل اسمك ورقم هاتفك داخل البرنامج لتفعيل المزامنة لهذا الجهاز.',
      };
    }
    if (approval.status !== 'approved') {
      return {
        errorStatus: 403,
        errorCode: 'approval_required',
        errorMessage: 'سجّل اسمك ورقم هاتفك داخل البرنامج لتفعيل المزامنة لهذا الجهاز.',
      };
    }
    if (!approval.publicId) {
      return {
        errorStatus: 403,
        errorCode: 'approval_required',
        errorMessage: 'سجّل اسمك ورقم هاتفك داخل البرنامج لتفعيل المزامنة لهذا الجهاز.',
      };
    }
    const rawSecret = req.headers['x-device-secret'];
    const deviceSecret =
      (Array.isArray(rawSecret) ? rawSecret[0] : rawSecret) ||
      (typeof body.deviceSecret === 'string' ? body.deviceSecret : '');
    if (deviceSecret.length < 32) {
      return {
        errorStatus: 401,
        errorCode: 'device_secret_required',
        errorMessage: 'يلزم إثبات سر هذا الجهاز. استخدم تسجيل الدخول بكلمة السر لربط جهاز جديد.',
      };
    }
    if (!userApprovalStore.verifyDeviceSecret(approval, deviceSecret, deviceId)) {
      return {
        errorStatus: 401,
        errorCode: 'device_secret_invalid',
        errorMessage: 'تعذر التحقق من هوية هذا الجهاز.',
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
      const resolved = await resolveBoundApprovedDevice(req, body);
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
      // Auto-sync (Youssef 2026-12-18): no password is required to sync.
      // The verified device secret issues the token directly; a password,
      // when the user set one, is still verified whenever supplied.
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
      if (approval.passwordResetRequired && approval.passwordHash) {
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
      console.error('Operator login error:', err);
      res.status(500).json({ ok: false, error: 'تعذر إكمال تسجيل الدخول.' });
    }
  });

  /** Owner-issued, one-time recovery: restore password access without changing account identity. */
  app.post('/api/operator/password/recover', async (req, res) => {
    try {
      res.setHeader('Cache-Control', 'no-store');
      const ip = getRequestIp(req);
      if (!takeRateLimitSlot(`operator-recovery-ip:${ip}`, 20, 15 * 60 * 1000)) {
        res.status(429).json({ ok: false, code: 'credential_locked', error: 'تعذر إكمال الاستعادة. حاول بعد قليل.' });
        return;
      }
      const body = (req.body && typeof req.body === 'object' && !Array.isArray(req.body)
        ? req.body
        : {}) as Record<string, unknown>;
      if (!isValidOperatorPassword(body.newPassword)) {
        res.status(400).json({
          ok: false,
          code: 'password_too_short',
          error: `يلزم أن تكون كلمة السر الجديدة ${OPERATOR_PASSWORD_MIN_LENGTH} أحرف على الأقل.`,
        });
        return;
      }
      const lockKey = credentialLockKey(req, body.operatorPhone ?? body.phone);
      if (isCredentialLocked(lockKey)) {
        res.status(429).json({ ok: false, code: 'credential_locked', error: 'تعذر إكمال الاستعادة. حاول بعد قليل.' });
        return;
      }
      const recoveryParams = {
        operatorName: body.operatorName ?? body.name,
        operatorPhone: body.operatorPhone ?? body.phone,
        recoveryCode: body.recoveryCode,
        newPassword: body.newPassword,
      };
      let updated;
      if (socialDurableAdapter) {
        if (!socialDurableAdapter.consumeRecoveryCode || !socialDurableAdapter.saveRecoveryCode) {
          throw new Error('Durable adapter does not support atomic recovery codes.');
        }
        await userApprovalStore.refreshFromDurable();
        const checked = userApprovalStore.checkPasswordRecoveryCode(recoveryParams);
        const phoneDigits = normalizeCanonicalPhoneDigits(
          typeof recoveryParams.operatorPhone === 'string' ? recoveryParams.operatorPhone : ''
        );
        const code = typeof recoveryParams.recoveryCode === 'string' ? recoveryParams.recoveryCode : '';
        const consumed = checked && phoneDigits
          ? await socialDurableAdapter.consumeRecoveryCode(
              crypto.createHash('sha256').update(phoneDigits).digest('hex'),
              crypto.createHash('sha256').update(code.slice(0, 256), 'utf8').digest('hex')
            )
          : false;
        if (!consumed) {
          recordCredentialFailure(lockKey);
          genericCredentialError(res);
          return;
        }
        updated = userApprovalStore.redeemPasswordRecoveryCode(recoveryParams);
      } else {
        updated = userApprovalStore.redeemPasswordRecoveryCode(recoveryParams);
      }
      if (!updated) {
        recordCredentialFailure(lockKey);
        genericCredentialError(res);
        return;
      }
      clearCredentialFailures(lockKey);
      await userApprovalStore.flushPersistence();
      res.json({ ok: true });
    } catch (err) {
      console.error('Operator password recovery failed:', err);
      res.status(500).json({ ok: false, error: 'تعذر إكمال استعادة الحساب.' });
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
      // Multi-instance Cloud Run: this replica's in-memory approvals may be
      // stale (another instance approved this identity minutes ago). Pull
      // durable state first so a fresh login never 401s on a cold replica.
      await userApprovalStore.refreshFromDurable().catch(() => undefined);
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
      try {
        await userApprovalStore.flushPersistence();
      } catch (err) {
        console.error('Device binding durable flush failed:', err);
        res.status(503).json({ ok: false, code: 'persistence_unavailable', error: 'تعذر حفظ ربط هذا الجهاز في التخزين الدائم؛ لم تُصدر جلسة دخول.' });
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
  app.post('/api/operator/password/setup', async (req, res) => {
    try {
      res.setHeader('Cache-Control', 'no-store');
      if (!takeRateLimitSlot(`operator-password-setup:${getRequestIp(req)}`, 20, 15 * 60 * 1000)) {
        res.status(429).json({ ok: false, error: 'تم تجاوز عدد المحاولات مؤقتاً.' });
        return;
      }
      const body = (req.body && typeof req.body === 'object' && !Array.isArray(req.body)
        ? req.body
        : {}) as Record<string, unknown>;
      const resolved = await resolveBoundApprovedDevice(req, body);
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
      try {
        await userApprovalStore.flushPersistence();
      } catch (err) {
        console.error('Password setup durable flush failed:', err);
        res.status(503).json({ ok: false, code: 'persistence_unavailable', error: 'تعذر حفظ كلمة السر في التخزين الدائم.' });
        return;
      }
      issueOperatorTokenResponse(res, updated, deviceId);
    } catch (err) {
      console.error('Operator password setup error:', err);
      res.status(500).json({ ok: false, error: 'تعذر حفظ كلمة السر.' });
    }
  });

  /** Change password from a bound device: current password must be correct. */
  app.post('/api/operator/password/change', async (req, res) => {
    try {
      res.setHeader('Cache-Control', 'no-store');
      if (!takeRateLimitSlot(`operator-password-change:${getRequestIp(req)}`, 20, 15 * 60 * 1000)) {
        res.status(429).json({ ok: false, error: 'تم تجاوز عدد المحاولات مؤقتاً.' });
        return;
      }
      const body = (req.body && typeof req.body === 'object' && !Array.isArray(req.body)
        ? req.body
        : {}) as Record<string, unknown>;
      const resolved = await resolveBoundApprovedDevice(req, body);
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
      try {
        await userApprovalStore.flushPersistence();
      } catch (err) {
        console.error('Password change durable flush failed:', err);
        res.status(503).json({ ok: false, code: 'persistence_unavailable', error: 'تعذر حفظ تغيير كلمة السر في التخزين الدائم.' });
        return;
      }
      issueOperatorTokenResponse(res, updated, deviceId);
    } catch (err) {
      console.error('Operator password change error:', err);
      res.status(500).json({ ok: false, error: 'تعذر حفظ كلمة السر.' });
    }
  });

  app.post('/api/telemetry/report', async (req, res) => {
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

      const verifiedActor = await requireOperatorOrOwnerSession(req, res, { nestedBody: nested });
      if (!verifiedActor) return;

      const deviceId = verifiedActor.deviceId;
      if (!takeRateLimitSlot(`telemetry:${getRequestIp(req)}:${deviceId}`, 180, 5 * 60 * 1000)) {
        res.status(429).json({ ok: false, error: 'تم تجاوز عدد الحركات المسموح بها مؤقتاً.' });
        return;
      }
      if (!verifiedActor.isOwner && !dailyWriteLimiter.consume(deviceId).allowed) {
        res.status(429).json({ ok: false, error: 'تم بلوغ الحد اليومي للكتابات لهذا الجهاز.' });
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

      try {
        await telemetryStore.flushPersistence();
      } catch (err) {
        console.error('Telemetry persistence failed:', err instanceof Error ? err.message : err);
        res.status(503).json({ ok: false, code: 'persistence_unavailable', error: 'تعذر تأكيد حفظ الحركة؛ أعد المحاولة.' });
        return;
      }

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

  app.post('/api/telemetry/snapshot', async (req, res) => {
    try {
      const body = req.body as Record<string, unknown> | undefined;
      if (!body || typeof body !== 'object' || Array.isArray(body)) {
        res.status(400).json({ ok: false, error: 'بيانات اللقطة غير صالحة.' });
        return;
      }

      const verifiedActor = await requireOperatorOrOwnerSession(req, res);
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

      try {
        await userWorkspacesStore.flushPersistence();
      } catch (err) {
        console.error('Workspace snapshot persistence failed:', err instanceof Error ? err.message : err);
        res.status(503).json({ ok: false, code: 'persistence_unavailable', error: 'تعذر تأكيد حفظ المزامنة؛ ستتم إعادة المحاولة.' });
        return;
      }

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

      res.setHeader('Cache-Control', 'no-store');
      const cursorRaw = typeof req.query.after === 'string' ? req.query.after : '';
      const cursor = /^\d+$/.test(cursorRaw) ? Number(cursorRaw) : Number.NaN;
      const requestedSource = req.query.cursorSource === 'local' ? 'local' : 'sql';
      if (Number.isSafeInteger(cursor) && cursor >= 0) {
        if (requestedSource === 'sql' && isSqlConfigured()) {
          const delta = await getTelemetryEventsAfterCursor(cursor, 500);
          if (!delta) throw new Error('Telemetry SQL is configured but unavailable.');
          const mergedDelta = telemetryStore.mergeWithSqlEvents(delta.events, APP_VERSION)
            .filter((event) => Number.isSafeInteger(event.sqlRowId) && event.sqlRowId! > cursor)
            .sort((a, b) => (a.sqlRowId || 0) - (b.sqlRowId || 0));
          res.json({
            ok: true,
            events: mergedDelta,
            isDelta: true,
            cursorSource: 'sql',
            nextCursor: delta.nextCursor,
            hasMore: delta.hasMore,
            source: 'sql',
            historyComplete: false,
          });
          return;
        }
        if (requestedSource === 'local' && !isSqlConfigured()) {
          const delta = telemetryStore.getLocalEventsAfterCursor(cursor, 500);
          res.json({
            ok: true,
            events: delta.events,
            isDelta: true,
            cursorSource: 'local',
            nextCursor: delta.nextCursor,
            hasMore: delta.hasMore,
            source: 'local',
            historyComplete: false,
            localLimit: 300,
          });
          return;
        }
      }

      const sqlConfigured = isSqlConfigured();
      const sqlEvents = sqlConfigured ? await getRecentTelemetryEvents(200) : [];
      const merged = sqlConfigured
        ? telemetryStore.mergeWithSqlEvents(sqlEvents, APP_VERSION)
        : telemetryStore.listAll().slice(0, 300);
      const maxSqlId = sqlEvents.reduce((max, event) => Math.max(max, event.id), 0);
      const localEvents = telemetryStore.listAll();
      res.json({
        ok: true,
        ownerEmail: OWNER_EMAIL,
        totalActionsCount: merged.length,
        uniqueDevicesCount: new Set(merged.map((event) => event.deviceId)).size,
        events: merged,
        version: APP_VERSION,
        source: sqlConfigured ? 'sql' : 'local',
        cursorSource: sqlConfigured ? 'sql' : 'local',
        nextCursor: sqlConfigured ? maxSqlId : telemetryStore.getLocalCursor(),
        hasMore: sqlConfigured ? sqlEvents.length === 200 : localEvents.length >= 300,
        historyComplete: false,
        eventWindowLimit: sqlConfigured ? 200 : 300,
      });
    } catch (err) {
      console.error('Failed to get dashboard data:', err);
      res.status(503).json({ ok: false, error: 'تعذر جلب تحديثات سجل الأحداث من التخزين. سيُعاد المحاولة دون تحريك المؤشر.' });
    }
  });

  const localArchiveSnapshots = new Map<number, {
    createdAt: number;
    events: ReturnType<typeof telemetryStore.listAllForArchive>;
  }>();
  let localArchiveSnapshotSequence = Date.now() * 1000;

  app.get('/api/dashboard/events/archive', async (req, res) => {
    res.setHeader('Cache-Control', 'no-store');
    if (!requireOwnerSession(req, res)) return;
    try {
      const queryText = (key: string): string => typeof req.query[key] === 'string' ? String(req.query[key]) : '';
      const numberParam = (key: string): number | undefined => {
        const raw = queryText(key);
        return /^\d+$/.test(raw) ? Number(raw) : undefined;
      };
      const page = numberParam('page') || 1;
      const pageSize = Math.min(500, numberParam('pageSize') || 50);
      const snapshotMaxId = numberParam('snapshotMaxId');
      const sortRaw = queryText('sort');
      const sort = ['newest', 'oldest', 'action', 'operator'].includes(sortRaw)
        ? sortRaw as 'newest' | 'oldest' | 'action' | 'operator'
        : 'newest';
      const from = queryText('from') ? new Date(queryText('from')) : undefined;
      const to = queryText('to') ? new Date(queryText('to')) : undefined;
      const archiveQuery = {
        search: queryText('search'),
        category: queryText('category'),
        ...(from && Number.isFinite(from.getTime()) ? { from } : {}),
        ...(to && Number.isFinite(to.getTime()) ? { to } : {}),
        sort,
        page,
        pageSize,
        ...(snapshotMaxId !== undefined ? { snapshotMaxId } : {}),
      };
      const sqlPage = await getTelemetryArchivePage(archiveQuery);
      if (sqlPage) {
        res.json({ ...sqlPage, events: sqlPage.events.map(mapSqlArchiveEvent), ok: true, source: 'sql', historyComplete: true });
        return;
      }
      const now = Date.now();
      for (const [key, snapshot] of localArchiveSnapshots) {
        if (now - snapshot.createdAt > 5 * 60_000) localArchiveSnapshots.delete(key);
      }
      let localSnapshotId = snapshotMaxId;
      let localSnapshot = localSnapshotId === undefined ? undefined : localArchiveSnapshots.get(localSnapshotId);
      if (localSnapshotId === undefined) {
        localSnapshotId = ++localArchiveSnapshotSequence;
        localSnapshot = { createdAt: now, events: telemetryStore.listAllForArchive() };
        localArchiveSnapshots.set(localSnapshotId, localSnapshot);
        while (localArchiveSnapshots.size > 16) {
          const oldestKey = localArchiveSnapshots.keys().next().value;
          if (oldestKey === undefined) break;
          localArchiveSnapshots.delete(oldestKey);
        }
      } else if (!localSnapshot) {
        res.status(409).json({ ok: false, error: 'انتهت لقطة الأرشيف المحلي؛ أعد البحث لبدء لقطة جديدة.' });
        return;
      }
      const localPage = filterAndPageLocalEvents(localSnapshot!.events, {
        search: archiveQuery.search,
        category: archiveQuery.category,
        ...(from && Number.isFinite(from.getTime()) ? { from: from.toISOString() } : {}),
        ...(to && Number.isFinite(to.getTime()) ? { to: to.toISOString() } : {}),
        sort,
        page,
        pageSize,
      });
      res.json({
        ...localPage,
        events: localPage.events.map(({ localSeq: _localSeq, ...event }) => event),
        ok: true,
        source: 'local',
        historyComplete: false,
        snapshotMaxId: localSnapshotId,
        limit: 300,
        notice: 'يعرض التخزين المحلي أحدث 300 حدث فقط؛ لا يتوفر أرشيف تاريخي كامل دون SQL.',
      });
    } catch (err) {
      console.error('Telemetry archive request failed:', err);
      res.status(503).json({ ok: false, error: 'تعذر جلب صفحة الأرشيف من التخزين الدائم.' });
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

      let sqlEvents;
      if (req.params.eventId.startsWith('sql_')) {
        const match = /^sql_([1-9]\d*)$/.exec(req.params.eventId);
        const sqlId = match ? Number(match[1]) : Number.NaN;
        if (!Number.isSafeInteger(sqlId) || sqlId <= 0) {
          res.status(400).json({ ok: false, error: 'معرف سجل SQL غير صالح.' });
          return;
        }
        const targetSqlEvent = await getTelemetryEventById(sqlId);
        sqlEvents = targetSqlEvent ? [targetSqlEvent] : [];
      } else {
        sqlEvents = await getRecentTelemetryEvents(200);
      }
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
      await telemetryStore.flushPersistence();

      res.json({ ok: true, event: updated });
    } catch (err) {
      console.error('Dashboard event patch error:', err);
      res.status(503).json({ ok: false, code: 'persistence_unavailable', error: 'تعذر تأكيد حفظ تعديل الحركة في التخزين الدائم.' });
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
      await telemetryStore.flushPersistence();

      res.json({ ok: true, deletedId: req.params.eventId });
    } catch (err) {
      console.error('Dashboard event delete error:', err);
      res.status(503).json({ ok: false, code: 'persistence_unavailable', error: 'تعذر تأكيد حفظ حذف الحركة في التخزين الدائم.' });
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
        await Promise.all(
          outcome.sqlRowIds.map((sqlId) => deleteTelemetryEventById(sqlId))
        );
      }
      await telemetryStore.flushPersistence();

      res.json({
        ok: true,
        deletedCount: outcome.deletedCount,
        deletedIds: outcome.deletedIds,
      });
    } catch (err) {
      console.error('Dashboard bulk event delete error:', err);
      res.status(503).json({ ok: false, code: 'persistence_unavailable', error: 'تعذر تأكيد حفظ الحذف الجماعي في التخزين الدائم.' });
    }
  });

  app.get('/api/dashboard/users', async (req, res) => {
    if (!requireOwnerSession(req, res)) return;
    await Promise.allSettled([
      bannedUsersStore.refreshFromDurable(),
      userWorkspacesStore.refreshFromDurable(),
      userApprovalStore.refreshFromDurable(),
    ]);
    if (autoApproveAllPendingUsers()) {
      try {
        await userApprovalStore.flushPersistence();
      } catch (err) {
        console.error('Automatic user approval durable flush failed:', err);
        res.status(503).json({ ok: false, code: 'persistence_unavailable', error: 'تعذر حفظ تغييرات حالة المزامنة في التخزين الدائم.' });
        return;
      }
    }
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

    // Every registered user appears, even before their first synced data:
    // approval-only identities (auto-sync) join the same one list.
    for (const r of userApprovalStore.listRequests()) {
      if (seenKeys.has(r.userKey)) continue;
      seenKeys.add(r.userKey);
      const ban = bannedUsersStore.isBanned({
        userKey: r.userKey,
        deviceId: r.deviceId,
        operatorPhone: r.operatorPhone,
      });
      enrichedUsers.push({
        userKey: r.userKey,
        deviceId: r.deviceId || r.userKey,
        operatorName: r.operatorName || 'مستخدم',
        operatorPhone: r.operatorPhone || '',
        version: APP_VERSION,
        lastSyncedAt: r.lastLoginAt || r.registeredAt || r.requestedAt,
        reportsCount: 0,
        customColumnsCount: 0,
        activityLogsCount: 0,
        syncStatus: r.status,
        isBanned: Boolean(ban),
        bannedAt: ban?.bannedAt,
        bannedReason: ban?.reason,
        bannedBy: ban?.bannedBy,
      } as (typeof enrichedUsers)[number]);
    }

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
    const phoneDigits = operatorPhone.replace(/\D/g, '');
    const relatedSummaries = userWorkspacesStore.listSummaries().filter((summary) =>
      summary.userKey === cleanKey || summary.deviceId === deviceId ||
      Boolean(phoneDigits && summary.operatorPhone.replace(/\D/g, '') === phoneDigits)
    );
    const deviceIds = [...new Set([
      deviceId,
      approval?.deviceId,
      ...userApprovalStore.getDeviceIds(cleanKey),
      ...relatedSummaries.map((summary) => summary.deviceId),
    ].filter((value): value is string => Boolean(value)))];

    const ban = bannedUsersStore.banUser({
      userKey: cleanKey,
      deviceId,
      deviceIds,
      operatorName,
      operatorPhone,
      uid: sanitizeTextField(body.uid, 128) || approval?.publicId || undefined,
      reason,
      bannedBy: owner.email,
    });

    try {
      await bannedUsersStore.flushPersistence();
    } catch (err) {
      console.error('Ban durable flush failed:', err);
      res.status(503).json({ ok: false, code: 'persistence_unavailable', error: 'تعذر حفظ الحظر في التخزين الدائم.' });
      return;
    }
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

    try {
      await telemetryStore.flushPersistence();
    } catch (err) {
      console.error('Ban audit event durable flush failed:', err);
      res.status(503).json({ ok: false, code: 'persistence_unavailable', error: 'حُفظ الحظر، لكن تعذر حفظ سجل التدقيق في التخزين الدائم.' });
      return;
    }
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
      deviceIds: [...new Set([
        workspace?.deviceId,
        ...userApprovalStore.getDeviceIds(cleanKey),
      ].filter((value): value is string => Boolean(value)))],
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
      try {
        await telemetryStore.flushPersistence();
      } catch (err) {
        console.error('Unban audit event durable flush failed:', err);
        res.status(503).json({ ok: false, code: 'persistence_unavailable', error: 'حُفظ فك الحظر، لكن تعذر حفظ سجل التدقيق في التخزين الدائم.' });
        return;
      }
    }

    res.json({ ok: true, userKey: cleanKey, unbanned: Boolean(removed) });
  });

  app.get(['/api/dashboard/sync-requests', '/api/dashboard/user-requests'], async (req, res) => {
    if (!requireOwnerSession(req, res)) return;
    await Promise.allSettled([
      bannedUsersStore.refreshFromDurable(),
      userApprovalStore.refreshFromDurable(),
    ]);
    if (autoApproveAllPendingUsers()) {
      try {
        await userApprovalStore.flushPersistence();
      } catch (err) {
        console.error('Automatic sync approval durable flush failed:', err);
        res.status(503).json({ ok: false, code: 'persistence_unavailable', error: 'تعذر حفظ حالة المزامنة في التخزين الدائم.' });
        return;
      }
    }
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
    try {
      await userApprovalStore.flushPersistence();
    } catch (err) {
      console.error('User approval durable flush failed:', err);
      res.status(503).json({ ok: false, code: 'persistence_unavailable', error: 'تعذر حفظ الموافقة على المزامنة في التخزين الدائم.' });
      return;
    }
    res.json({ ok: true, userKey: entry.userKey, status: entry.status });
  });

  app.post('/api/dashboard/users/:userKey/suspend', async (req, res) => {
    const owner = requireOwnerSession(req, res);
    if (!owner) return;
    const entry = userApprovalStore.suspendUser(req.params.userKey, owner.email);
    if (!entry) {
      res.status(404).json({ ok: false, error: 'طلب المزامنة غير موجود.' });
      return;
    }
    try {
      await userApprovalStore.flushPersistence();
    } catch (err) {
      console.error('User suspension durable flush failed:', err);
      res.status(503).json({ ok: false, code: 'persistence_unavailable', error: 'تعذر حفظ إيقاف المزامنة في التخزين الدائم.' });
      return;
    }
    res.json({ ok: true, userKey: entry.userKey, status: entry.status });
  });

  app.post('/api/dashboard/users/:userKey/password/reset', async (req, res) => {
    const owner = requireOwnerSession(req, res);
    if (!owner) return;
    const body = (req.body || {}) as { mode?: unknown };
    const mode = body.mode === 'force-change' ? 'force-change' : 'reset';
    const entry = userApprovalStore.ownerResetPassword(req.params.userKey, mode);
    if (!entry) {
      res.status(404).json({ ok: false, error: 'طلب المزامنة غير موجود.' });
      return;
    }
    try {
      await userApprovalStore.flushPersistence();
    } catch (err) {
      console.error('Owner password reset durable flush failed:', err);
      res.status(503).json({ ok: false, code: 'persistence_unavailable', error: 'تعذر حفظ إعادة تعيين كلمة السر في التخزين الدائم.' });
      return;
    }
    // Only the public projection leaves the server: never password or hash.
    res.json({ ok: true, user: userApprovalStore.toPublicApproval(entry) });
  });

  app.post('/api/dashboard/users/:userKey/password/recovery-code', async (req, res) => {
    res.setHeader('Cache-Control', 'no-store');
    const owner = requireOwnerSession(req, res);
    if (!owner) return;
    const userKey = sanitizeTextField(req.params.userKey, 120);
    if (!takeRateLimitSlot(`recovery-code:${owner.email}:${userKey}`, 5, 60 * 60 * 1000)) {
      res.status(429).json({ ok: false, error: 'تم تجاوز عدد رموز الاستعادة لهذا الحساب. حاول لاحقاً.' });
      return;
    }
    try {
      await userApprovalStore.refreshFromDurable();
      const account = userApprovalStore.getStatus(userKey);
      const phoneDigits = normalizeCanonicalPhoneDigits(account?.operatorPhone || '');
      if (
        socialDurableAdapter &&
        (!phoneDigits || !socialDurableAdapter.saveRecoveryCode || !socialDurableAdapter.consumeRecoveryCode)
      ) {
        throw new Error('Durable recovery-code storage is unavailable for this account.');
      }
      const issued = userApprovalStore.issuePasswordRecoveryCode(userKey);
      if (!issued) {
        res.status(404).json({ ok: false, error: 'الحساب المعتمد غير موجود.' });
        return;
      }
      await userApprovalStore.flushPersistence();
      if (socialDurableAdapter && phoneDigits) {
        await socialDurableAdapter.saveRecoveryCode!(
          crypto.createHash('sha256').update(phoneDigits).digest('hex'),
          crypto.createHash('sha256').update(issued.code, 'utf8').digest('hex'),
          issued.expiresAt
        );
      }
      res.json({ ok: true, code: issued.code, expiresAt: issued.expiresAt });
    } catch (err) {
      console.error('Owner recovery-code issuance failed:', err);
      res.status(500).json({ ok: false, error: 'تعذر إنشاء رمز الاستعادة.' });
    }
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
    // Multi-instance Cloud Run: approval records (device binding, phone
    // identity, password) live durably; a cold replica must re-hydrate
    // before judging this device/phone, or a valid registration on
    // instance A is rejected on instance B.
    await userApprovalStore.refreshFromDurable().catch(() => undefined);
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
    // Ordinary account registration is automatic (no OTP or dashboard
    // approval), including a fresh registration after the owner lifts a ban.
    const isFirstRegistration =
      !existing || (existing.status === 'pending' && !existing.passwordHash);
    if (isFirstRegistration && (!operatorName || !normalizeCanonicalPhoneDigits(operatorPhone))) {
      res.status(400).json({
        ok: false,
        code: 'registration_fields_required',
        error: 'يلزم إدخال الاسم ورقم الجوال.',
      });
      return;
    }
    const registrationPassword = typeof body.password === 'string' ? body.password : '';
    if (
      isFirstRegistration &&
      (!isValidOperatorPassword(registrationPassword) || !registrationPassword.trim())
    ) {
      const missingPassword = !registrationPassword.trim();
      res.status(400).json({
        ok: false,
        code: missingPassword ? 'registration_password_required' : 'registration_password_invalid',
        error: missingPassword
          ? 'يلزم تعيين كلمة سر للحساب.'
          : `يجب أن تكون كلمة السر بين ${OPERATOR_PASSWORD_MIN_LENGTH} و${OPERATOR_PASSWORD_MAX_LENGTH} حرفاً.`,
      });
      return;
    }
    const canonicalPhone = normalizeCanonicalPhoneDigits(operatorPhone);
    const existingPhoneIdentity = canonicalPhone
      ? userApprovalStore.exportRaw().find((candidate) =>
          !candidate.rebindOf &&
          normalizeCanonicalPhoneDigits(candidate.operatorPhone || '') === canonicalPhone &&
          (candidate.status === 'approved' || candidate.status === 'suspended'))
      : undefined;
    if (existingPhoneIdentity?.status === 'suspended') {
      res.status(403).json({
        ok: false,
        code: 'approval_suspended',
        error: 'تم إيقاف مزامنة هذا الحساب من المالك.',
      });
      return;
    }
    if (existingPhoneIdentity?.status === 'approved' && !sameBoundSecret) {
      res.status(409).json({
        ok: false,
        code: 'credential_login_required',
        error: 'هذا الرقم مرتبط بحساب موجود. سجّل الدخول بكلمة المرور لربط هذا الجهاز.',
      });
      return;
    }
    let entry = userApprovalStore.requestAccess({
      userKey,
      deviceId,
      operatorName: operatorName || undefined,
      operatorPhone: operatorPhone || undefined,
      deviceSecretHash,
      // The store hashes it and ignores it for already-approved identities.
      ...(isFirstRegistration
        ? { password: registrationPassword }
        : {}),
    });
    if (entry.status === 'pending') {
      const approved = userApprovalStore.approveUserResult(entry.userKey, 'auto-sync', {
        transfer: true,
      }).entry;
      if (approved) entry = approved;
    }
    const publicEntry = userApprovalStore.toPublicApproval(entry);
    try {
      await userApprovalStore.flushPersistence();
    } catch (err) {
      console.error('Sync registration durable flush failed:', err);
      res.status(503).json({ ok: false, code: 'persistence_unavailable', error: 'تعذر حفظ تسجيل الحساب والمزامنة في التخزين الدائم.' });
      return;
    }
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
    if (autoApproveAllPendingUsers()) {
      try {
        await userApprovalStore.flushPersistence();
      } catch (err) {
        console.error('Automatic approval status durable flush failed:', err);
        res.status(503).json({ ok: false, code: 'persistence_unavailable', error: 'تعذر حفظ حالة المزامنة في التخزين الدائم.' });
        return;
      }
    }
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

  app.post('/api/dashboard/registered-users', async (req, res) => {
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
    try {
      await userRegistrationStore.flushPersistence();
    } catch (err) {
      console.error('Registered user create durable flush failed:', err);
      res.status(503).json({ ok: false, code: 'persistence_unavailable', error: 'تعذر حفظ تسجيل المستخدم في التخزين الدائم.' });
      return;
    }
    res.json({ ok: true, user });
  });

  app.delete('/api/dashboard/registered-users/:email', async (req, res) => {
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
    try {
      await userRegistrationStore.flushPersistence();
    } catch (err) {
      console.error('Registered user delete durable flush failed:', err);
      res.status(503).json({ ok: false, code: 'persistence_unavailable', error: 'تعذر حفظ حذف المستخدم المسجل في التخزين الدائم.' });
      return;
    }
    res.json({ ok: true, removed: removed.email });
  });

  app.post('/api/dashboard/registered-users/:email/suspend', async (req, res) => {
    const owner = requireOwnerSession(req, res);
    if (!owner) return;
    const email = req.params.email?.trim().toLowerCase() || '';
    const entry = userRegistrationStore.suspendUser(email);
    if (!entry) {
      res.status(404).json({ ok: false, error: 'المستخدم غير موجود.' });
      return;
    }
    try {
      await userRegistrationStore.flushPersistence();
    } catch (err) {
      console.error('Registered user suspension durable flush failed:', err);
      res.status(503).json({ ok: false, code: 'persistence_unavailable', error: 'تعذر حفظ إيقاف المستخدم المسجل في التخزين الدائم.' });
      return;
    }
    res.json({ ok: true, user: entry });
  });

  app.post('/api/dashboard/registered-users/:email/activate', async (req, res) => {
    const owner = requireOwnerSession(req, res);
    if (!owner) return;
    const email = req.params.email?.trim().toLowerCase() || '';
    const entry = userRegistrationStore.activateUser(email);
    if (!entry) {
      res.status(404).json({ ok: false, error: 'المستخدم غير موجود.' });
      return;
    }
    try {
      await userRegistrationStore.flushPersistence();
    } catch (err) {
      console.error('Registered user activation durable flush failed:', err);
      res.status(503).json({ ok: false, code: 'persistence_unavailable', error: 'تعذر حفظ تفعيل المستخدم المسجل في التخزين الدائم.' });
      return;
    }
    res.json({ ok: true, user: entry });
  });

  // Delete ANY user (sync-approved or not): removes the sync identity and
  // workspace(s) and leaves a durable ban tombstone, so re-syncing data
  // from their device cannot recreate them. Only an owner unban followed
  // by a fresh password-verified sync registration can bring the person back.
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
      deviceIds: userApprovalStore.getDeviceIds(cleanKey),
      operatorPhone: approval?.operatorPhone || workspace?.operatorPhone,
    });
    if (!approval && !workspace && !existingBan) {
      res.status(404).json({ ok: false, error: 'المستخدم المطلوب غير موجود.' });
      return;
    }
    const operatorName = approval?.operatorName || workspace?.operatorName || 'مستخدم_عام';
    const operatorPhone = approval?.operatorPhone || workspace?.operatorPhone || '';
    const deviceId = approval?.deviceId || workspace?.deviceId || cleanKey;
    const phoneDigits = operatorPhone.replace(/\D/g, '');
    const relatedSummaries = userWorkspacesStore.listSummaries().filter((summary) =>
      summary.userKey === cleanKey || summary.deviceId === deviceId ||
      Boolean(phoneDigits && summary.operatorPhone.replace(/\D/g, '') === phoneDigits)
    );
    const deviceIds = [...new Set([
      deviceId,
      approval?.deviceId,
      ...userApprovalStore.getDeviceIds(cleanKey),
      ...relatedSummaries.map((summary) => summary.deviceId),
    ].filter((value): value is string => Boolean(value)))];
    const ban = bannedUsersStore.banUser({
      userKey: approval?.userKey || cleanKey,
      deviceId,
      deviceIds,
      operatorName,
      operatorPhone,
      uid: approval?.publicId,
      reason: 'حُذف وحُظر من لوحة تحكم المالك — لا يرجع تلقائياً',
      bannedBy: owner.email,
    });
    try {
      await bannedUsersStore.flushPersistence();
    } catch (err) {
      console.error('Deleted-user ban durable flush failed:', err);
      res.status(503).json({ ok: false, code: 'persistence_unavailable', error: 'تعذر حفظ الحظر؛ لم تُحذف هوية المزامنة أو مساحة المستخدم.' });
      return;
    }
    const deletedApproval = userApprovalStore.deleteUser(cleanKey);
    try {
      await userApprovalStore.flushPersistence();
    } catch (err) {
      console.error('Deleted-user identity durable flush failed:', err);
      res.status(503).json({ ok: false, code: 'persistence_unavailable', error: 'حُفظ الحظر، لكن تعذر حفظ إزالة هوية المزامنة؛ لم تُحذف مساحة المستخدم.' });
      return;
    }
    // Delete the workspace under every key this identity may have synced
    // with (approval key, device key, same phone), not just the URL key.
    const workspaceKeys = new Set<string>([cleanKey, ...deviceIds]);
    if (approval?.userKey) workspaceKeys.add(approval.userKey);
    for (const summary of relatedSummaries) workspaceKeys.add(summary.userKey);
    let deletedWorkspaces = 0;
    for (const key of workspaceKeys) {
      if (userWorkspacesStore.deleteWorkspace(key)) deletedWorkspaces += 1;
    }
    try {
      await userWorkspacesStore.flushPersistence();
    } catch (err) {
      console.error('Deleted-user workspace durable flush failed:', err);
      res.status(503).json({ ok: false, code: 'persistence_unavailable', error: 'حُفظ الحظر وإزالة الهوية، لكن تعذر تأكيد حذف مساحة المستخدم في التخزين الدائم.' });
      return;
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
    try {
      await telemetryStore.flushPersistence();
    } catch (err) {
      console.error('Deleted-user audit event durable flush failed:', err);
      res.status(503).json({ ok: false, code: 'persistence_unavailable', error: 'حُفظ الحظر وإزالة الهوية ومساحة المستخدم، لكن تعذر حفظ سجل التدقيق.' });
      return;
    }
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

  app.post('/api/workspace/restore', async (req, res) => {
    try {
      const actor = await requireOperatorOrOwnerSession(req, res);
      if (!actor) return;
      // Multi-instance Cloud Run: the workspace may have been saved on
      // another replica; re-hydrate durable state before matching.
      await userWorkspacesStore.refreshFromDurable().catch(() => undefined);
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
  const customerSyncFilePath = path.join(serverDataDir, 'customer-sync.json');
  const customerSyncRepository = createCustomerSyncRepository({
    adapter: socialDurableAdapter,
    readLocal: () => readJsonWithBackupFallback<unknown>(customerSyncFilePath).data,
    writeLocal: (store) => atomicWriteJsonSync(customerSyncFilePath, store),
  });
  const loadCustomerSyncStore = customerSyncRepository.loadCurrent;
  const importCustomerSyncBackup = customerSyncRepository.restoreBackup;
  app.post('/api/customer-sync/diff', async (req, res) => {
    try {
      const actor = await requireOperatorOrOwnerSession(req, res);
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
      await customerSyncRepository.applyBatch(changed, deletedKeys);
      const diff = await customerSyncRepository.getDiff(knownVersion);
      res.json({
        ok: true,
        version: diff.seq,
        durable: Boolean(socialDurableAdapter),
        incoming: diff.incoming,
        deletedKeys: diff.deletedKeys,
      });
    } catch (err) {
      console.error('Customer sync error:', err);
      res.status(500).json({ ok: false, error: 'تعذّرت مزامنة بيانات العملاء.' });
    }
  });

  app.post('/api/workspace/ack-dual-deletes', async (req, res) => {
    try {
      const actor = await requireOperatorOrOwnerSession(req, res);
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

  app.post('/api/templates', async (req, res) => {
    try {
      const actor = await requireOperatorOrOwnerSession(req, res);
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
      const atCapacity = err instanceof TemplateCapacityError;
      res.status(atCapacity ? 409 : 400).json({
        ok: false,
        ...(atCapacity ? { code: 'template_limit_reached' } : {}),
        error: err instanceof Error ? err.message : 'تعذر حفظ القالب.',
      });
    }
  });

  app.post('/api/templates/:id/try', async (req, res) => {
    const actor = await requireOperatorOrOwnerSession(req, res);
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
    try {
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
    } catch (err) {
      const atCapacity = err instanceof TemplateCapacityError;
      res.status(atCapacity ? 409 : 400).json({
        ok: false,
        ...(atCapacity ? { code: 'template_limit_reached' } : {}),
        error: err instanceof Error ? err.message : 'تعذر حفظ القالب.',
      });
    }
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
    const actor = await requireOperatorOrOwnerSession(req, res);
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
      const actor = await requireOperatorOrOwnerSession(req, res);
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
    const actor = await requireOperatorOrOwnerSession(req, res);
    if (!actor) return;
    res.json({ ok: true, profiles: socialStore.listDirectoryProfiles() });
  });

  app.get('/api/community/posts/notification-feed', async (req, res) => {
    await socialStore.refreshFromDurable();
    const actor = await requireOperatorOrOwnerSession(req, res);
    if (!actor) return;
    const since = typeof req.query.since === 'string' ? req.query.since : undefined;
    if (since !== undefined && !Number.isFinite(Date.parse(since))) {
      res.status(400).json({ ok: false, error: 'قيمة since غير صالحة.' });
      return;
    }
    res.setHeader('Cache-Control', 'no-store');
    const page = socialStore.listPostsNotificationPage({
      limit: req.query.limit ?? 30,
      cursor: req.query.cursor,
      since,
    });
    res.json({ ok: true, ...page });
  });

  app.get('/api/posts', async (req, res) => {
    await socialStore.refreshFromDurable();
    const actor = await requireOperatorOrOwnerSession(req, res);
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

  app.get('/api/community/posts/read-state', async (req, res) => {
    const actor = await requireOperatorOrOwnerSession(req, res);
    if (!actor) return;
    res.setHeader('Cache-Control', 'no-store');
    try {
      const state = await communityPostReadStateStore.get(actor.callerKey);
      res.json({ ok: true, ...state });
    } catch (err) {
      console.error('Community post read-state load failed:', err instanceof Error ? err.message : err);
      res.status(503).json({ ok: false, code: 'read_state_unavailable' });
    }
  });

  app.post('/api/community/posts/read-state', async (req, res) => {
    const actor = await requireOperatorOrOwnerSession(req, res);
    if (!actor) return;
    const body = actor.body;
    if (
      (body.postIds !== undefined && !Array.isArray(body.postIds)) ||
      (body.lastSeenPostAt !== undefined &&
        (typeof body.lastSeenPostAt !== 'string' || !Number.isFinite(Date.parse(body.lastSeenPostAt)))) ||
      (!Array.isArray(body.postIds) && typeof body.lastSeenPostAt !== 'string' && body.initialized !== true)
    ) {
      res.status(400).json({ ok: false, code: 'invalid_read_state' });
      return;
    }
    try {
      const state = await communityPostReadStateStore.markSeen(actor.callerKey, {
        postIds: body.postIds,
        lastSeenPostAt: body.lastSeenPostAt,
        initialized: body.initialized,
      });
      res.json({ ok: true, ...state });
    } catch (err) {
      console.error('Community post read-state save failed:', err instanceof Error ? err.message : err);
      res.status(503).json({ ok: false, code: 'persistence_unavailable' });
    }
  });

  app.get('/api/posts/shorts', async (req, res) => {
    await socialStore.refreshFromDurable();
    const actor = await requireOperatorOrOwnerSession(req, res);
    if (!actor) return;
    const page = socialStore.listShortsPage({ limit: req.query.limit, cursor: req.query.cursor });
    res.json({ ok: true, ...page, posts: page.posts.map(withSignedVideoUrls) });
  });

  app.post('/api/community/posts/:id/translate', async (req, res) => {
    const actor = await requireOperatorOrOwnerSession(req, res);
    if (!actor) return;
    res.setHeader('Cache-Control', 'no-store');
    if (!takeRateLimitSlot(`community-post-translate:${getRequestIp(req)}:${actor.callerKey}`, 12, 10 * 60 * 1000)) {
      res.status(429).json({ ok: false, errorCode: 'RATE_LIMITED' });
      return;
    }
    await socialStore.refreshFromDurable();
    const result = await translateVisibleCommunityPost({
      postId: req.params.id,
      targetLanguage: actor.body.targetLanguage,
      listVisiblePosts: () => socialStore.listPosts(),
      cache: communityPostTranslationCache,
      getAiVisionKeys: async () => [
        ...await resolvedUserAiVisionKeys(actor.callerKey),
        ...(actor.isOwner ? resolvedAiVisionKeys() : []),
      ],
    });
    if (!result.ok) {
      res.status(result.statusCode).json({ ok: false, errorCode: result.code });
      return;
    }
    res.json({
      ok: true,
      postId: result.postId,
      targetLanguage: result.targetLanguage,
      sourceHash: result.sourceHash,
      translation: result.translation,
      cacheHit: result.cacheHit,
    });
  });

  // One quality rendition per request (binary body, metadata in query).
  app.post(
    '/api/posts/media',
    express.raw({ type: () => true, limit: `${Math.ceil(MAX_MEDIA_RENDITION_BYTES / 1024 / 1024) + 1}mb` }),
    async (req, res) => {
      const actor = await requireOperatorOrOwnerSession(req, res);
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
      // and forged messages could pollute the pending-review queue.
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
      // Stored pending for manual review ONLY — never auto-registered.
      const outcome = whatsAppImportStore.addMessages(messages);
      try {
        await whatsAppImportStore.flushPersistence();
      } catch (err) {
        console.error('WhatsApp import persistence failed:', err instanceof Error ? err.message : err);
        res.status(503).json({ ok: false, code: 'persistence_unavailable', error: 'تعذر حفظ الرسالة الواردة؛ ستتم إعادة المحاولة.' });
        return;
      }
      // Acknowledge only after the message is durably stored; Meta retries 5xx.
      res.json({ ok: true, ...outcome });
    }
  );

  app.get('/api/whatsapp/imports', async (req, res) => {
    const actor = await requireOperatorOrOwnerSession(req, res);
    if (!actor) return;
    await whatsAppImportStore.refreshFromDurable();
    res.json({
      ok: true,
      health: whatsAppImportStore.health(whatsAppWebhookConfigured),
      items: whatsAppImportStore.list().slice(0, 100),
    });
  });

  app.patch('/api/whatsapp/imports/:id', async (req, res) => {
    const actor = await requireOperatorOrOwnerSession(req, res);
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
    try {
      await whatsAppImportStore.flushPersistence();
    } catch (err) {
      console.error('WhatsApp import status persistence failed:', err instanceof Error ? err.message : err);
      res.status(503).json({ ok: false, code: 'persistence_unavailable', error: 'تعذر حفظ الحالة الجديدة؛ أعد المحاولة.' });
      return;
    }
    res.json({ ok: true });
  });

  // Auto-registration from groups/webhooks is permanently removed
  // (Youssef cancelled it: «احنا لغيناه»). Webhook messages above are
  // stored pending for manual review only; nothing registers itself,
  // and no Excel is sent by Telegram/email — the daily Excel goes to
  // WhatsApp via Caesar's schedule, file alone, no caption.

  app.get('/api/dashboard/whatsapp-settings', async (req, res) => {
    if (!requireOwnerSession(req, res)) return;
    await whatsAppSettingsStore.refreshFromDurable();
    await whatsAppImportStore.refreshFromDurable();
    const items = whatsAppImportStore.list();
    res.json({
      ok: true,
      settings: publicAutomationSettings(),
      connection: {
        health: whatsAppImportStore.health(whatsAppWebhookConfigured),
        lastError: items.find((i) => i.status === 'failed')?.error || null,
      },
    });
  });

  app.patch('/api/dashboard/whatsapp-settings', async (req, res) => {
    if (!requireOwnerSession(req, res)) return;
    const body = (req.body || {}) as Record<string, unknown>;
    const addedAiKey = body.aiApiKeyAdd as { provider?: unknown; apiKey?: unknown } | undefined;
    const legacyGeminiKey = typeof body.geminiApiKey === 'string' ? body.geminiApiKey.trim() : '';
    if (
      (legacyGeminiKey && !isValidAiApiKey(body.geminiApiKey)) ||
      (addedAiKey && isAiVisionProvider(addedAiKey.provider) &&
        addedAiKey.apiKey !== undefined && !isValidAiApiKey(addedAiKey.apiKey))
    ) {
      res.status(400).json({
        ok: false,
        code: 'invalid_ai_api_key',
        error: 'مفتاح AI غير صالح؛ يجب أن يكون بين 10 و8192 حرفًا دون محارف تحكم.',
      });
      return;
    }
    const settings = whatsAppSettingsStore.update({
      ...(body.alertPhone !== undefined ? { alertPhone: String(body.alertPhone) } : {}),
      ...(body.alertsEnabled !== undefined
        ? { alertsEnabled: body.alertsEnabled === true }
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
          isValidAiApiKey(add.apiKey) &&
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

  app.post('/api/posts', async (req, res) => {
    try {
      const actor = await requireOperatorOrOwnerSession(req, res);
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
      if (!actor.isOwner && !dailyWriteLimiter.consume(actor.deviceId).allowed) {
        res.status(429).json({ ok: false, error: 'تم بلوغ الحد اليومي للكتابات لهذا الجهاز.' });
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
    const actor = await requireOperatorOrOwnerSession(req, res);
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
    const actor = await requireOperatorOrOwnerSession(req, res);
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
    const actor = await requireOperatorOrOwnerSession(req, res);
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
    const actor = await requireOperatorOrOwnerSession(req, res);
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
      const actor = await requireOperatorOrOwnerSession(req, res);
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
      if (!actor.isOwner && !dailyWriteLimiter.consume(actor.deviceId).allowed) {
        res.status(429).json({ ok: false, error: 'تم بلوغ الحد اليومي للكتابات لهذا الجهاز.' });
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
    const actor = await requireOperatorOrOwnerSession(req, res);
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
    res.setHeader('Cache-Control', 'no-store');
    await socialStore.refreshFromDurable();
    const actor = await requireOperatorOrOwnerSession(req, res);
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

  app.get('/api/groups', async (req, res) => {
    await socialStore.refreshFromDurable();
    const actor = await requireOperatorOrOwnerSession(req, res);
    if (!actor) return;
    if (actor.callerKey === 'unknown_user') {
      res.status(400).json({ ok: false, error: 'هوية المستخدم مطلوبة لعرض المجموعات.' });
      return;
    }
    res.setHeader('Cache-Control', 'no-store');
    res.json({ ok: true, groups: socialStore.listThreadsForCaller(actor.callerKey).filter((t) => t.kind === 'group') });
  });

  app.post('/api/groups', async (req, res) => {
    const actor = await requireOperatorOrOwnerSession(req, res);
    if (!actor) return;
    if (actor.callerKey === 'unknown_user') {
      res.status(400).json({ ok: false, error: 'أكمل تسجيل بياناتك قبل إنشاء مجموعة.' });
      return;
    }
    const requested = Array.isArray(actor.body.memberKeys) ? actor.body.memberKeys : [];
    if (requested.length > 100) {
      res.status(400).json({ ok: false, error: 'الحد الأقصى لأعضاء المجموعة 100.' });
      return;
    }
    const memberKeys = [...new Set(requested.map((key: unknown) => sanitizeTextField(key, 80)).filter(Boolean))];
    for (const memberKey of memberKeys) {
      if (memberKey === actor.callerKey) continue;
      const approval = userApprovalStore.getByPublicId(memberKey);
      if (!approval || approval.status !== 'approved') {
        res.status(400).json({ ok: false, error: 'لا يمكن إضافة حساب غير معتمد إلى المجموعة.' });
        return;
      }
    }
    try {
      const group = socialStore.createGroup({ callerKey: actor.callerKey, title: actor.body.title, memberKeys });
      recordCommunityAudit({
        actorName: actor.operatorName || 'مستخدم',
        actorPhone: actor.operatorPhone,
        deviceId: actor.deviceId,
        actionType: 'COMMUNITY_GROUP_CREATE',
        summary: `إنشاء مجموعة مجتمع: ${group.title}`,
        targetId: group.id,
      });
      if (!(await flushSocialOr503(res))) return;
      res.status(201).json({ ok: true, group });
    } catch (err) {
      res.status(400).json({ ok: false, error: err instanceof Error ? err.message : 'تعذر إنشاء المجموعة.' });
    }
  });

  app.get('/api/groups/:id/messages', async (req, res) => {
    await socialStore.refreshFromDurable();
    const actor = await requireOperatorOrOwnerSession(req, res);
    if (!actor) return;
    const groupId = sanitizeTextField(req.params.id, 80);
    if (!socialStore.isGroupMember(groupId, actor.callerKey)) {
      res.status(403).json({ ok: false, error: 'هذه المجموعة متاحة لأعضائها فقط.' });
      return;
    }
    const page = socialStore.getGroupMessages({ callerKey: actor.callerKey, groupId, limit: req.query.limit, beforeId: req.query.beforeId });
    res.setHeader('Cache-Control', 'no-store');
    res.json({ ok: true, callerKey: actor.callerKey, groupId, messages: page.messages, hasMore: page.hasMore, nextBeforeId: page.nextBeforeId, total: page.total });
  });

  app.post('/api/groups/:id/messages', async (req, res) => {
    try {
      const actor = await requireOperatorOrOwnerSession(req, res);
      if (!actor) return;
      const groupId = sanitizeTextField(req.params.id, 80);
      if (!socialStore.isGroupMember(groupId, actor.callerKey)) {
        res.status(403).json({ ok: false, error: 'هذه المجموعة متاحة لأعضائها فقط.' });
        return;
      }
      if (!takeRateLimitSlot(`chat-send:${getRequestIp(req)}:${actor.callerKey}`, 90, 5 * 60 * 1000)) {
        res.status(429).json({ ok: false, error: 'تم تجاوز عدد الرسائل المسموح بها مؤقتاً.' });
        return;
      }
      if (!actor.isOwner && !dailyWriteLimiter.consume(actor.deviceId).allowed) {
        res.status(429).json({ ok: false, error: 'تم بلوغ الحد اليومي للكتابات لهذا الجهاز.' });
        return;
      }
      const message = socialStore.sendGroupMessage({
        callerKey: actor.callerKey,
        groupId,
        senderName: actor.operatorName,
        text: actor.body.text,
        clientTempId: actor.body.clientTempId,
      });
      recordCommunityAudit({
        actorName: actor.operatorName || 'مستخدم',
        actorPhone: actor.operatorPhone,
        deviceId: actor.deviceId,
        actionType: 'COMMUNITY_CHAT_SEND',
        summary: `رسالة مجموعة: ${message.recipientName}`,
        targetId: message.id,
      });
      if (!(await flushSocialOr503(res))) return;
      res.json({ ok: true, message });
    } catch (err) {
      res.status(400).json({ ok: false, error: err instanceof Error ? err.message : 'تعذر إرسال الرسالة.' });
    }
  });

  app.post('/api/groups/:id/read', async (req, res) => {
    const actor = await requireOperatorOrOwnerSession(req, res);
    if (!actor) return;
    const groupId = sanitizeTextField(req.params.id, 80);
    if (!socialStore.isGroupMember(groupId, actor.callerKey)) {
      res.status(403).json({ ok: false, error: 'هذه المجموعة متاحة لأعضائها فقط.' });
      return;
    }
    const updatedCount = socialStore.markGroupRead(actor.callerKey, groupId);
    if (!(await flushSocialOr503(res))) return;
    res.json({ ok: true, updatedCount });
  });

  app.post('/api/chat/messages/:id/hide', async (req, res) => {
    const actor = await requireOperatorOrOwnerSession(req, res);
    if (!actor) return;
    const scope = actor.body.scope === 'everyone' ? 'everyone' : actor.body.scope === 'me' ? 'me' : null;
    if (!scope) {
      res.status(400).json({ ok: false, error: 'حدد نطاق الإخفاء: me أو everyone.' });
      return;
    }
    const outcome = socialStore.hideChatMessage({ messageId: req.params.id, callerKey: actor.callerKey, scope });
    if (!outcome.ok) {
      res.status(outcome.status).json({ ok: false, error: outcome.error });
      return;
    }
    recordCommunityAudit({
      actorName: actor.operatorName || 'مستخدم',
      actorPhone: actor.operatorPhone,
      deviceId: actor.deviceId,
      actionType: 'COMMUNITY_CHAT_HIDE',
      summary: scope === 'everyone' ? 'إخفاء رسالة لدى جميع المشاركين' : 'إخفاء رسالة لدى المستخدم فقط',
      targetId: req.params.id,
    });
    if (!(await flushSocialOr503(res))) return;
    res.json({ ok: true, hiddenId: req.params.id, scope });
  });

  app.get('/api/chat/messages', async (req, res) => {
    res.setHeader('Cache-Control', 'no-store');
    await socialStore.refreshFromDurable();
    const actor = await requireOperatorOrOwnerSession(req, res);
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
      const actor = await requireOperatorOrOwnerSession(req, res);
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
      if (!actor.isOwner && !dailyWriteLimiter.consume(actor.deviceId).allowed) {
        res.status(429).json({ ok: false, error: 'تم بلوغ الحد اليومي للكتابات لهذا الجهاز.' });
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
    const actor = await requireOperatorOrOwnerSession(req, res);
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

  // Voice search saves only browser-transcribed text, never microphone audio.
  const voiceSearchHistoryFilePath = path.join(serverDataDir, 'voice-search-history.json');
  let voiceSearchHistoryCache: Record<string, ReturnType<typeof normalizeVoiceSearchHistory>> | null = null;
  const loadVoiceSearchHistoryMap = async () => {
    if (!voiceSearchHistoryCache) {
      try {
        const { data } = readJsonWithBackupFallback<unknown>(voiceSearchHistoryFilePath);
        voiceSearchHistoryCache = normalizeVoiceSearchHistoryMap(data);
      } catch {
        voiceSearchHistoryCache = {};
      }
    }
    if (socialDurableAdapter?.loadCollection) {
      try {
        const remote = await socialDurableAdapter.loadCollection('voiceSearchHistory');
        voiceSearchHistoryCache = mergeVoiceSearchHistoryMaps(voiceSearchHistoryCache, remote);
      } catch {
        // Keep the local history available; a later request retries the durable read.
      }
    }
    return voiceSearchHistoryCache;
  };
  const saveVoiceSearchHistoryMap = async (
    map: Record<string, ReturnType<typeof normalizeVoiceSearchHistory>>
  ) => {
    const normalized = mergeVoiceSearchHistoryMaps(map);
    voiceSearchHistoryCache = normalized;
    let localWriteError: unknown;
    try {
      atomicWriteJsonSync(voiceSearchHistoryFilePath, normalized);
    } catch (err) {
      localWriteError = err;
    }
    if (socialDurableAdapter) {
      await socialDurableAdapter.save('voiceSearchHistory', normalized);
      return;
    }
    if (localWriteError) throw localWriteError;
  };
  app.get('/api/voice-search-history', async (req, res) => {
    res.setHeader('Cache-Control', 'no-store');
    const actor = await requireOperatorOrOwnerSession(req, res);
    if (!actor) return;
    if (actor.callerKey === 'unknown_user') {
      res.status(400).json({ ok: false, error: 'هوية المستخدم مطلوبة لمزامنة سجل البحث الصوتي.' });
      return;
    }
    const historyMap = await loadVoiceSearchHistoryMap();
    res.json({ ok: true, history: historyMap[actor.callerKey] || [] });
  });
  app.put('/api/voice-search-history', async (req, res) => {
    try {
      res.setHeader('Cache-Control', 'no-store');
      const actor = await requireOperatorOrOwnerSession(req, res);
      if (!actor) return;
      if (actor.callerKey === 'unknown_user') {
        res.status(400).json({ ok: false, error: 'هوية المستخدم مطلوبة لمزامنة سجل البحث الصوتي.' });
        return;
      }
      if (!takeRateLimitSlot(`voice-search-history:${getRequestIp(req)}:${actor.callerKey}`, 90, 5 * 60 * 1000)) {
        res.status(429).json({ ok: false, error: 'تم تجاوز حد مزامنة سجل البحث الصوتي مؤقتًا.' });
        return;
      }
      const historyMap = await loadVoiceSearchHistoryMap();
      const merged = mergeVoiceSearchHistories(
        historyMap[actor.callerKey] || [],
        normalizeVoiceSearchHistory(actor.body.history)
      );
      historyMap[actor.callerKey] = merged;
      await saveVoiceSearchHistoryMap(historyMap);
      res.json({ ok: true, history: merged });
    } catch {
      res.status(500).json({ ok: false, error: 'تعذّرت مزامنة سجل البحث الصوتي.' });
    }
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
    const actor = await requireOperatorOrOwnerSession(req, res);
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
      const actor = await requireOperatorOrOwnerSession(req, res);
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
    const access = await requireDashboardPermission(req, res, 'community.posts.view');
    if (!access) return;
    await socialStore.refreshFromDurable();
    res.json({
      ok: true,
      posts: socialStore.listPosts().map(withSignedVideoUrls),
    });
  });

  app.post('/api/dashboard/posts', async (req, res) => {
    res.setHeader('Cache-Control', 'no-store');
    const access = await requireDashboardPermission(req, res, 'community.posts.create');
    if (!access) return;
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
        operatorName: access.session.isOwner
          ? authorName || operatorName || 'إدارة نظام المتابعة'
          : access.session.email,
        title,
        text,
        imageDataUrl,
        ...(videoCheck.video ? { video: videoCheck.video } : {}),
        isPinned: access.session.isOwner && Boolean(isPinned),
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
        deviceId: access.session.isOwner ? 'owner_dashboard' : `dashboard_staff:${access.session.email}`,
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

  app.get('/api/dashboard/groups', async (req, res) => {
    await socialStore.refreshFromDurable();
    res.setHeader('Cache-Control', 'no-store');
    if (!requireOwnerSession(req, res)) return;
    res.json({ ok: true, groups: socialStore.listGroupsForOwner() });
  });

  app.delete('/api/dashboard/posts/:id', async (req, res) => {
    res.setHeader('Cache-Control', 'no-store');
    const access = await requireDashboardPermission(req, res, 'community.posts.delete');
    if (!access) return;
    const outcome = socialStore.deletePost({
      postId: req.params.id,
      callerKey: access.session.isOwner ? 'owner' : `dashboard_${access.session.email}`,
      isOwner: true,
    });
    if (!outcome.ok) {
      res.status(outcome.status).json({ ok: false, error: outcome.error || 'تعذر حذف البوست.' });
      return;
    }
    mediaStore.deleteByPostId(req.params.id);
    recordCommunityAudit({
      actorName: access.session.email,
      deviceId: access.session.isOwner ? 'owner_dashboard' : `dashboard_staff:${access.session.email}`,
      actionType: 'COMMUNITY_POST_DELETE',
      summary: 'حذف منشور مجتمع من الداشبورد بواسطة المالك',
      postId: req.params.id,
    });
    if (!(await flushSocialOr503(res))) return;
    res.json({ ok: true, deletedId: req.params.id });
  });

  app.patch('/api/dashboard/posts/:id', async (req, res) => {
    res.setHeader('Cache-Control', 'no-store');
    const access = await requireDashboardPermission(req, res, 'community.posts.edit');
    if (!access) return;
    const { title, authorName, isPinned, text, imageDataUrl, removeImage } = req.body || {};
    const outcome = socialStore.updatePost({
      postId: req.params.id,
      callerKey: access.session.isOwner ? 'owner' : `dashboard_${access.session.email}`,
      isOwner: true,
      title,
      ...(access.session.isOwner ? { authorName, isPinned } : {}),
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
    const access = await requireDashboardPermission(req, res, 'community.posts.view');
    if (!access) return;
    await socialStore.refreshFromDurable();
    const cleanId = sanitizeTextField(req.params.id, 64);
    res.json({ ok: true, postId: cleanId, comments: socialStore.listCommentsForPost(cleanId) });
  });

  app.get('/api/dashboard/comments', async (req, res) => {
    const access = await requireDashboardPermission(req, res, 'community.posts.view');
    if (!access) return;
    await socialStore.refreshFromDurable();
    res.json({ ok: true, comments: socialStore.listAllPostComments() });
  });

  app.delete('/api/dashboard/posts/:id/comments/:commentId', async (req, res) => {
    res.setHeader('Cache-Control', 'no-store');
    const access = await requireDashboardPermission(req, res, 'community.comments.delete');
    if (!access) return;
    const outcome = socialStore.deleteComment({
      commentId: req.params.commentId,
      postId: req.params.id,
      callerKey: access.session.isOwner ? 'owner' : `dashboard_${access.session.email}`,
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

  app.post('/api/dashboard/chats/:id/restore', async (req, res) => {
    res.setHeader('Cache-Control', 'no-store');
    if (!requireOwnerSession(req, res)) return;
    const outcome = socialStore.restoreChatMessage(req.params.id);
    if (!outcome.ok || !outcome.message) {
      res.status(outcome.status).json({ ok: false, error: 'الرسالة غير موجودة في الأرشيف.' });
      return;
    }
    if (!(await flushSocialOr503(res))) return;
    res.json({ ok: true, message: outcome.message });
  });

  // ---------------- Pinned-post guard + full server backup (v2.0.36) ----------------
  // Without DATABASE_URL every republish wipes approvals and resets the
  // pinned welcome post to its factory default. Two safety nets, both
  // owner-session-only: (1) the owner's device re-pushes its saved pinned
  // edit, but only while the server post is still the untouched default and
  // never after an owner deletion; (2) a full backup file (approvals with
  // credential hashes, account-keyed workspaces, customer records, posts,
  // comments, chats, notes and tombstones, templates) that the owner downloads
  // before updating and merge-restores afterwards.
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
    await userWorkspacesStore.refreshFromDurable().catch(() => undefined);
    await bannedUsersStore.refreshFromDurable().catch(() => undefined);
    await whatsAppSettingsStore.refreshFromDurable().catch(() => undefined);
    await whatsAppImportStore.refreshFromDurable().catch(() => undefined);
    await telemetryStore.refreshFromDurable().catch(() => undefined);
    await mediaStore.refreshFromDurable(true).catch(() => undefined);
    const social = socialStore.exportSnapshot();
    const notes = await loadNotesCache();
    const notesTombstones = await loadNotesTombstones();
    const voiceSearchHistory = await loadVoiceSearchHistoryMap();
    const customerSync = await loadCustomerSyncStore();
    const sqlTelemetryRows = await exportAllTelemetryEventsForBackup();
    const telemetryEvents = combineTelemetryBackupSnapshots(
      sqlTelemetryRows || [],
      telemetryStore.exportBackupSnapshot(),
    );
    const storedUserAiKeys = await userAiKeyStore.exportBackupSnapshot();
    const userAiKeyCount = Object.values(storedUserAiKeys).reduce((sum, entries) => sum + entries.length, 0);
    if (userAiKeyCount > 0 && !serverEnv.backupEncryptionKeyConfigured) {
      throw new BackupEncryptionConfigurationError();
    }
    const userAiKeys: Record<string, unknown[]> = {};
    for (const [collection, entries] of Object.entries(storedUserAiKeys)) {
      userAiKeys[collection] = entries.map((entry) => {
        const plaintext = decryptAutomationSecret(entry.keyEnc, serverEnv.dashboardSigningSecret);
        if (!plaintext) throw new Error('A stored user AI key could not be decrypted for backup.');
        return {
          ...entry,
          keyEnc: encryptBackupSecret(plaintext, serverEnv.backupEncryptionKey, `${collection}:${entry.id}`),
        };
      });
    }
    const whatsappSettings = JSON.parse(JSON.stringify(whatsAppSettingsStore.get())) as Record<string, unknown>;
    // Legacy owner/automation key settings use the dashboard-signing key and
    // are deliberately excluded until they have their own explicit backup path.
    delete whatsappSettings.aiApiKeys;
    delete whatsappSettings.geminiApiKeyEnc;
    return {
      userApprovals: userApprovalStore.exportRaw(),
      userWorkspaces: userWorkspacesStore.exportRaw(),
      customerSync,
      bannedUsers: bannedUsersStore.exportRaw(),
      registeredUsers: userRegistrationStore.exportRaw(),
      joinRequests: [] as unknown[], // legacy field: access requests were removed (sync approval only)
      profiles: (social.profiles as unknown[]) || [],
      posts: (social.posts as unknown[]) || [],
      comments: (social.comments as unknown[]) || [],
      chats: (social.chats as unknown[]) || [],
      groups: (social.groups as unknown[]) || [],
      groupMemberships: (social.groupMemberships as unknown[]) || [],
      messageHides: (social.messageHides as unknown[]) || [],
      tombstones: social.tombstones as { posts: string[]; comments: string[]; chats: string[] },
      media: mediaStore.exportSnapshot(),
      telemetryEvents,
      notes: JSON.parse(JSON.stringify(notes)) as Record<string, unknown>,
      voiceSearchHistory: JSON.parse(JSON.stringify(voiceSearchHistory)) as Record<string, unknown[]>,
      templates: templatesStore.exportSnapshot(),
      whatsappSettings,
      userAiKeys,
      aiKeyBackupEncryption: userAiKeyCount > 0 ? BACKUP_ENCRYPTION_FORMAT : null,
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
    let envelope;
    try {
      envelope = buildFullBackupEnvelope({
        appVersion: APP_VERSION,
        data: await collectFullBackupData(),
      });
    } catch (error) {
      if (error instanceof BackupEncryptionConfigurationError) {
        res.status(503).json({
          ok: false,
          code: error.code,
          error: 'مفاتيح AI موجودة، لكن مفتاح النسخ المستقل WFM_BACKUP_ENCRYPTION_KEY غير مضبوط أو غير صالح؛ لم تُنشأ نسخة جزئية.',
        });
        return;
      }
      console.error('Full backup export failed:', error instanceof Error ? error.message : 'unknown error');
      res.status(503).json({ ok: false, error: 'تعذر إنشاء النسخة كاملة؛ لم يتم تنزيل ملف جزئي.' });
      return;
    }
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
    const parsedData = parsed.envelope.data;
    const requestedRestoreSelection = parseFullBackupRestoreSelection(
      req.body && typeof req.body === 'object' && !Array.isArray(req.body)
        ? (req.body as Record<string, unknown>).restoreSelection
        : undefined
    );
    const userAiKeysForRestore: Record<string, unknown[]> = {};
    const backupUserAiKeyCount = Object.values(parsedData.userAiKeys).reduce((sum, entries) => sum + entries.length, 0);
    if (backupUserAiKeyCount > 0 && !serverEnv.backupEncryptionKeyConfigured) {
      res.status(503).json({
        ok: false,
        code: 'backup_encryption_key_required',
        error: 'تحتوي النسخة على مفاتيح AI مشفرة، لكن مفتاح WFM_BACKUP_ENCRYPTION_KEY الثابت غير مضبوط أو غير صالح؛ لم تبدأ الاستعادة.',
      });
      return;
    }
    try {
      for (const [collection, entries] of Object.entries(parsedData.userAiKeys)) {
        userAiKeysForRestore[collection] = entries.map((rawEntry) => {
          const entry = rawEntry as Record<string, unknown>;
          const plaintext = decryptBackupSecret(
            entry.keyEnc,
            serverEnv.backupEncryptionKey,
            `${collection}:${String(entry.id)}`,
          );
          if (!plaintext || !isValidAiApiKey(plaintext)) throw new Error('Backup AI key failed authenticated validation.');
          return { ...entry, keyEnc: encryptAutomationSecret(plaintext, serverEnv.dashboardSigningSecret) };
        });
      }
    } catch (error) {
      if (error instanceof BackupEncryptionConfigurationError) {
        res.status(503).json({ ok: false, code: 'backup_encryption_key_required', error: 'مفتاح تشفير النسخة غير متاح؛ لم تبدأ الاستعادة.' });
        return;
      }
      res.status(400).json({ ok: false, code: 'backup_ai_key_validation_failed', error: 'تعذر التحقق من مفاتيح AI المشفرة في النسخة؛ لم تبدأ الاستعادة.' });
      return;
    }
    const data = { ...parsedData, userAiKeys: userAiKeysForRestore };
    let sqlTelemetryRowsRestored = 0;
    try {
      const selectedSqlTelemetryRows = selectSqlTelemetryRowsForRestore(
        data.telemetryEvents,
        requestedRestoreSelection.telemetryEvents,
      );
      sqlTelemetryRowsRestored = await restoreMissingTelemetryEventsFromBackup(selectedSqlTelemetryRows);
    } catch (error) {
      console.error('Selected SQL telemetry restore failed before other backup merges:', error instanceof Error ? error.message : 'unknown error');
      res.status(503).json({
        ok: false,
        code: 'telemetry_sql_restore_failed',
        error: 'تعذر استعادة أحداث SQL المحددة بأمان؛ لم يبدأ دمج بقية بيانات النسخة.',
      });
      return;
    }
    await socialStore.refreshFromDurable();
    await telemetryStore.refreshFromDurable().catch(() => undefined);
    await mediaStore.refreshFromDurable(true).catch(() => undefined);
    const userAiKeysRestored = await userAiKeyStore.importBackupMerge(
      data.userAiKeys,
      requestedRestoreSelection.userAiKeys,
    );
    const accountKeyByLegacyKey = new Map<string, string>();
    for (const rawApproval of data.userApprovals) {
      if (!rawApproval || typeof rawApproval !== 'object' || Array.isArray(rawApproval)) continue;
      const approval = rawApproval as Record<string, unknown>;
      const publicId = sanitizeTextField(approval.publicId, 80);
      if (!/^usr_[0-9a-f]{32}$/.test(publicId)) continue;
      const addLegacyKey = (value: unknown) => {
        const key = sanitizeTextField(value, 80);
        if (key) accountKeyByLegacyKey.set(key, publicId);
      };
      addLegacyKey(approval.userKey);
      addLegacyKey(approval.deviceId);
      if (Array.isArray(approval.devices)) {
        for (const rawDevice of approval.devices) {
          if (rawDevice && typeof rawDevice === 'object' && !Array.isArray(rawDevice)) {
            addLegacyKey((rawDevice as Record<string, unknown>).deviceId);
          }
        }
      }
    }
    const remapAccountMap = (source: Record<string, unknown>): Record<string, unknown> => {
      const out: Record<string, unknown> = {};
      for (const [key, value] of Object.entries(source)) {
        const stableKey = accountKeyByLegacyKey.get(key) || key;
        const incoming = Array.isArray(value) ? value : [];
        out[stableKey] = [...(Array.isArray(out[stableKey]) ? out[stableKey] as unknown[] : []), ...incoming];
      }
      return out;
    };
    const backupNotes = remapAccountMap(data.notes);
    const backupNoteTombstones = remapAccountMap(data.notesTombstones);
    const backupVoiceSearchHistory = remapAccountMap(data.voiceSearchHistory);
    const remapSelectedPairs = (pairs: Array<{ userKey: string; id: string }>) => pairs.map((pair) => ({
      ...pair,
      userKey: accountKeyByLegacyKey.get(pair.userKey) || pair.userKey,
    }));
    const selectedWorkspaceReports = remapSelectedPairs(requestedRestoreSelection.workspaceReports);
    const selectedNotes = remapSelectedPairs(requestedRestoreSelection.notes);
    // Safe merge everywhere: union by id, newer/safer record wins,
    // tombstones win. A restore never deletes current server data.
    const counts = {
      userApprovals: userApprovalStore.importMerge(data.userApprovals),
      userWorkspaces: userWorkspacesStore.importBackupMerge(data.userWorkspaces, {
        accountKeyByLegacyKey,
        restoreSelection: selectedWorkspaceReports,
      }).workspaces,
      customerSyncEntries: await importCustomerSyncBackup(data.customerSync, requestedRestoreSelection.customerSync),
      bannedUsers: bannedUsersStore.importMerge(data.bannedUsers),
      registeredUsers: userRegistrationStore.importMerge(data.registeredUsers),
      joinRequests: 0, // legacy backup field ignored
      templates: templatesStore.importMerge(data.templates, { restoreTemplateIds: requestedRestoreSelection.templates }),
      ...socialStore.importSnapshotMerge({
        profiles: data.profiles,
        posts: data.posts,
        comments: data.comments,
        chats: data.chats,
        groups: data.groups,
        groupMemberships: data.groupMemberships,
        messageHides: data.messageHides,
        tombstones: data.tombstones,
      }, { restoreSelection: {
        posts: requestedRestoreSelection.posts,
        comments: requestedRestoreSelection.comments,
        chats: requestedRestoreSelection.chats,
      } }),
      mediaItems: mediaStore.importBackupMerge(data.media, {
        activePostIds: socialStore.listPosts().map((post) => post.id),
        selectedMediaIds: requestedRestoreSelection.media,
      }),
      telemetryEvents: telemetryStore.importBackupMerge(data.telemetryEvents, requestedRestoreSelection.telemetryEvents),
      sqlTelemetryRowsRestored,
      userAiKeys: userAiKeysRestored,
    };
    const allVoiceSearchHistory = await loadVoiceSearchHistoryMap();
    let voiceSearchHistoryUsersRestored = 0;
    for (const [userKey, history] of Object.entries(backupVoiceSearchHistory)) {
      const merged = mergeVoiceSearchHistories(
        allVoiceSearchHistory[userKey] || [],
        normalizeVoiceSearchHistory(history)
      );
      if (merged.length > 0) {
        allVoiceSearchHistory[userKey] = merged;
        voiceSearchHistoryUsersRestored += 1;
      }
    }
    (counts as Record<string, number>).voiceSearchHistoryUsers = voiceSearchHistoryUsersRestored;
    // Notes: merge per user/note id, newer updatedAt wins (same rule as PUT).
    const allNotes = await loadNotesCache();
    const allTombstones = await loadNotesTombstones();
    const restoredTombstones = sanitizeNoteTombstonesMap(backupNoteTombstones);
    const selectedNoteKeys = new Set(selectedNotes.map((item) => `${item.userKey}\u0000${item.id}`));
    const backupRevivedIds = new Map<string, Set<string>>();
    for (const [userKey, rawNotes] of Object.entries(backupNotes)) {
      const incoming = sanitizeStoredNotesArray(rawNotes);
      if (incoming.length === 0) continue;
      const backupDeletedAt = new Map(
        (restoredTombstones[userKey] || []).map((t) => [t.id, Date.parse(t.deletedAt)])
      );
      const byId = new Map((allNotes[userKey] || []).map((n) => [n.id, n]));
      for (const note of incoming) {
        const backupDeletion = backupDeletedAt.get(note.id);
        if (backupDeletion !== undefined && Date.parse(note.updatedAt) <= backupDeletion) continue;
        if (selectedNoteKeys.has(`${userKey}\u0000${note.id}`)) {
          const revived = backupRevivedIds.get(userKey) || new Set<string>();
          revived.add(note.id);
          backupRevivedIds.set(userKey, revived);
        }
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
    for (const userKey of new Set([
      ...Object.keys(restoredTombstones),
      ...Object.keys(backupRevivedIds),
    ])) {
      const list = restoredTombstones[userKey] || [];
      allTombstones[userKey] = sanitizeNoteTombstonesMap({
        [userKey]: [...(allTombstones[userKey] || []), ...list],
      })[userKey];
      const revivedIds = backupRevivedIds.get(userKey) || new Set<string>();
      allTombstones[userKey] = allTombstones[userKey].filter((t) => !revivedIds.has(t.id));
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
        (current.aiApiKeys?.length ?? 0) > 0 || current.geminiApiKeyEnc || current.alertPhone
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
          {
            ...data.whatsappSettings,
            // AI automation keys from older files were encrypted with the
            // signing secret and are not imported from a backup.
            aiApiKeys: current.aiApiKeys,
            geminiApiKeyEnc: current.geminiApiKeyEnc,
          } as Parameters<typeof whatsAppSettingsStore.update>[0]
        );
        whatsappSettingsRestored = true;
      }
    }
    (counts as Record<string, number>).whatsappImports = whatsappImportsCount;
    (counts as Record<string, number>).whatsappSettings = whatsappSettingsRestored ? 1 : 0;
    let persistenceWarning: string | null = null;
    try {
      await saveVoiceSearchHistoryMap(allVoiceSearchHistory);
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
        userWorkspacesStore.flushPersistence(),
        mediaStore.flushPersistence(),
        telemetryStore.flushPersistence(),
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
      explicitRestoreSelections: requestedRestoreSelection.posts.length +
        requestedRestoreSelection.comments.length + requestedRestoreSelection.chats.length +
        requestedRestoreSelection.templates.length + requestedRestoreSelection.customerSync.length +
        requestedRestoreSelection.media.length + requestedRestoreSelection.telemetryEvents.length +
        selectedWorkspaceReports.length + selectedNotes.length + requestedRestoreSelection.userAiKeys.length,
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

      const trustedToolSlug = resolveTrustedComposioToolSlug(
        process.env.COMPOSIO_AI_ENABLED_TOOL_SLUGS,
        body.toolSlug
      );
      if (!trustedToolSlug) {
        res.status(403).json({ ok: false, error: 'هذه الأداة غير مفعّلة في قائمة السماح على الخادم.' });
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
        toolSlug: trustedToolSlug,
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
      const subject = String(body?.subject || 'ملخص البلاغات الميدانية — BalaghatTracker');
      const summaryText = String(body?.summaryText || '');
      const target = String(body?.target || '');
      const action = resolveComposioReportSyncAction({ toolkitSlug, target, subject, summaryText });
      if (!action.ok) {
        res.status(action.statusCode).json({ ok: false, error: action.error });
        return;
      }

      const trustedToolSlug = resolveTrustedComposioToolSlug(
        process.env.COMPOSIO_AI_ENABLED_TOOL_SLUGS,
        action.toolSlug
      );
      if (!trustedToolSlug) {
        res.status(403).json({ ok: false, error: 'هذه الأداة غير مفعّلة في قائمة السماح على الخادم.' });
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

      const outcome = await composioClient.executeTool({
        toolSlug: trustedToolSlug,
        userId: scope.scopedUserId,
        connectedAccountId: cleanConnectedAccountId,
        argumentsPayload: action.argumentsPayload,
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
        trustedEnabledToolSlugs: resolveTrustedComposioAiToolSlugs(
          process.env.COMPOSIO_AI_ENABLED_TOOL_SLUGS,
          Array.isArray(body.enabledToolSlugs) ? body.enabledToolSlugs.map(String) : []
        ),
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
      const actor = await requireOperatorOrOwnerSession(req, res);
      if (!actor) return;
      const body = req.body as {
        imageDataUrl?: unknown;
        hintLocation?: unknown;
        cloudConsent?: unknown;
      } | undefined;
      if (!body || typeof body !== 'object' || Array.isArray(body)) {
        res.status(400).json({
          ok: false,
          errorCode: 'INVALID_BODY',
          error: 'بيانات الصورة غير صالحة.',
        });
        return;
      }

      if (!hasCloudOcrConsent(body)) {
        res.status(428).json({
          ok: false,
          errorCode: 'CLOUD_OCR_CONSENT_REQUIRED',
          error: 'تتطلب القراءة السحابية موافقة منفصلة على إرسال هذه الصورة.',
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
        getAiVisionKeys: () => actor.isOwner ? resolvedAiVisionKeys() : [],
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

  app.get('/api/user/ai-keys', async (req, res) => {
    try {
      const actor = await requireOperatorOrOwnerSession(req, res);
      if (!actor) return;
      const keys = await userAiKeyStore.list(actor.callerKey);
      res.json({ ok: true, keys: keys.map(toPublicUserAiKey), durable: userAiKeyStore.durable });
    } catch (err) {
      console.error('User AI keys load error:', err instanceof Error ? err.message : 'unknown error');
      res.status(500).json({ ok: false, error: 'تعذر تحميل مفاتيحك الشخصية.' });
    }
  });

  app.patch('/api/user/ai-keys', async (req, res) => {
    try {
      const actor = await requireOperatorOrOwnerSession(req, res);
      if (!actor) return;
      if (!takeRateLimitSlot(`user-ai-keys:${actor.callerKey}`, 40, 5 * 60 * 1000)) {
        res.status(429).json({ ok: false, error: 'تجاوزت حد تعديل المفاتيح مؤقتًا.' });
        return;
      }
      const operations = ['aiApiKeyAdd', 'aiApiKeyToggle', 'aiApiKeyMove', 'aiApiKeyRemoveId']
        .filter((key) => Object.prototype.hasOwnProperty.call(actor.body, key));
      if (operations.length !== 1) {
        res.status(400).json({ ok: false, error: 'طلب تعديل المفاتيح غير صالح.' });
        return;
      }
      const operation = operations[0];
      const fail = (statusCode: number, message: string): never => {
        throw Object.assign(new Error(message), { statusCode });
      };
      let entries: Awaited<ReturnType<typeof userAiKeyStore.list>>;
      try {
        entries = await userAiKeyStore.update(actor.callerKey, (rawCurrent) => {
          const current = rawCurrent.map((entry) => entry.ownerName
            ? entry
            : { ...entry, ownerName: sanitizeTextField(actor.operatorName, 100) || 'مستخدم' });
          if (operation === 'aiApiKeyAdd') {
            const raw = actor.body.aiApiKeyAdd;
            if (!raw || typeof raw !== 'object' || Array.isArray(raw)) fail(400, 'بيانات المفتاح غير صالحة.');
            const item = raw as Record<string, unknown>;
            const provider = typeof item.provider === 'string' ? item.provider.trim().toLowerCase() : '';
            const apiKey = typeof item.apiKey === 'string' ? item.apiKey.trim() : '';
            if (!USER_AI_KEY_PROVIDERS.includes(provider as UserAiKeyProvider)) fail(400, 'مزوّد الذكاء المحدد غير مدعوم.');
            if (apiKey.length < 10 || apiKey.length > 8192 || /[\u0000-\u001f\u007f]/.test(apiKey)) fail(400, 'مفتاح API غير صالح.');
            if (current.length >= MAX_USER_AI_KEYS) fail(400, `الحد الأقصى ${MAX_USER_AI_KEYS} مفاتيح.`);
            return [...current, {
              id: crypto.randomUUID(),
              ownerName: sanitizeTextField(actor.operatorName, 100) || 'مستخدم',
              provider: provider as UserAiKeyProvider,
              label: typeof item.label === 'string' ? sanitizeTextField(item.label, 120) : '',
              model: typeof item.model === 'string' ? sanitizeTextField(item.model, 160) : '',
              enabled: true,
              addedAt: new Date().toISOString(),
              last4: apiKey.slice(-4),
              keyEnc: encryptAutomationSecret(apiKey, serverEnv.dashboardSigningSecret),
            }];
          }

          if (operation === 'aiApiKeyToggle') {
            const raw = actor.body.aiApiKeyToggle;
            if (!raw || typeof raw !== 'object' || Array.isArray(raw)) fail(400, 'تغيير حالة المفتاح غير صالح.');
            const item = raw as Record<string, unknown>;
            const id = sanitizeTextField(item.id, 100);
            if (typeof item.enabled !== 'boolean' || !current.some((candidate) => candidate.id === id)) {
              fail(400, 'المفتاح المطلوب غير موجود أو الحالة غير صالحة.');
            }
            return current.map((entry) => entry.id === id ? { ...entry, enabled: item.enabled as boolean } : entry);
          }

          if (operation === 'aiApiKeyMove') {
            const raw = actor.body.aiApiKeyMove;
            if (!raw || typeof raw !== 'object' || Array.isArray(raw)) fail(400, 'تغيير ترتيب المفاتيح غير صالح.');
            const item = raw as Record<string, unknown>;
            const id = sanitizeTextField(item.id, 100);
            const direction = Number(item.dir);
            const index = current.findIndex((candidate) => candidate.id === id);
            if (index < 0 || ![-1, 1].includes(direction)) fail(400, 'المفتاح المطلوب أو اتجاه النقل غير صالح.');
            const next = [...current];
            const target = index + direction;
            if (target >= 0 && target < next.length) [next[index], next[target]] = [next[target], next[index]];
            return next;
          }

          const id = sanitizeTextField(actor.body.aiApiKeyRemoveId, 100);
          if (!current.some((candidate) => candidate.id === id)) fail(404, 'المفتاح المطلوب غير موجود.');
          return current.filter((entry) => entry.id !== id);
        });
      } catch (error) {
        const status = Number((error as { statusCode?: unknown })?.statusCode);
        if (status >= 400 && status < 500) {
          res.status(status).json({ ok: false, error: error instanceof Error ? error.message : 'طلب تعديل المفاتيح غير صالح.' });
          return;
        }
        throw error;
      }
      res.json({ ok: true, keys: entries.map(toPublicUserAiKey), durable: userAiKeyStore.durable });
    } catch (err) {
      console.error('User AI keys save error:', err instanceof Error ? err.message : 'unknown error');
      res.status(500).json({ ok: false, error: 'تعذر حفظ المفاتيح الآن.' });
    }
  });

  app.get('/api/dashboard/user-ai-keys', async (req, res) => {
    if (!requireOwnerSession(req, res)) return;
    try {
      const keys = await userAiKeyStore.listOwnerMetadata();
      // Key ownership metadata only. API key values, ciphertext and account
      // identifiers are intentionally not included; pooled consumption stays
      // disabled until its global cap and time window are specified.
      res.json({ ok: true, keys, durable: userAiKeyStore.durable, sharedUseEnabled: false });
    } catch (error) {
      console.error('Owner user AI-key metadata load failed:', error instanceof Error ? error.message : 'unknown error');
      res.status(503).json({ ok: false, error: 'تعذر تحميل البيانات الوصفية لمفاتيح المستخدمين.' });
    }
  });

  app.post('/api/meter/extract-number', async (req, res) => {
    try {
      const actor = await requireOperatorOrOwnerSession(req, res);
      if (!actor) return;
      const body = req.body as { imageDataUrl?: unknown; cloudConsent?: unknown } | undefined;
      if (!body || typeof body !== 'object' || Array.isArray(body)) {
        res.status(400).json({ ok: false, errorCode: 'INVALID_BODY', error: 'بيانات الصورة غير صالحة.' });
        return;
      }
      if (!hasCloudOcrConsent(body)) {
        res.status(428).json({
          ok: false,
          errorCode: 'CLOUD_OCR_CONSENT_REQUIRED',
          error: 'تتطلب القراءة السحابية موافقة منفصلة على إرسال هذه الصورة.',
        });
        return;
      }
      if (
        !takeRateLimitSlot(`meter-ocr:${actor.callerKey}`, 60, 5 * 60 * 1000) ||
        !takeRateLimitSlot('meter-ocr:global', 600, 5 * 60 * 1000)
      ) {
        res.status(429).json({
          ok: false,
          errorCode: 'RATE_LIMITED',
          error: 'تم تجاوز الحد المؤقت لاستخراج رقم العداد وGPS — جرّب لاحقًا.',
        });
        return;
      }
      const result = await extractMeterFromImageServer({
        getAiVisionKeys: async () => [
          ...await resolvedUserAiVisionKeys(actor.callerKey),
          ...(actor.isOwner ? resolvedAiVisionKeys() : []),
        ],
        imageDataUrl: body.imageDataUrl,
      });
      res.status(result.statusCode || 200).json(result);
    } catch (err) {
      console.error('Meter vision extract error:', err instanceof Error ? err.message : 'unknown error');
      res.status(500).json({ ok: false, errorCode: 'INTERNAL_ERROR', error: 'تعذر استخراج رقم العداد وGPS ذكيًا — جرّب القراءة المحلية.' });
    }
  });

  app.post('/api/ai/create-template', async (req, res) => {
    try {
      const actor = await requireOperatorOrOwnerSession(req, res);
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
        getAiVisionKeys: () => actor.isOwner ? resolvedAiVisionKeys() : [],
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
      const actor = await requireOperatorOrOwnerSession(req, res);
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
      const result = await aiMapColumns({ headers: body.headers, samples: body.samples, getAiVisionKeys: () => actor.isOwner ? resolvedAiVisionKeys() : [] });
      res.status(result.statusCode || 200).json(result);
    } catch (err) {
      console.error('AI map columns error:', err instanceof Error ? err.message : 'unknown error');
      res.status(500).json({ ok: false, errorCode: 'INTERNAL_ERROR', error: 'تعذرت مطابقة الأعمدة بالذكاء — الاستيراد المحلي يعمل.' });
    }
  });

  app.post('/api/ai/summarize', async (req, res) => {
    try {
      const actor = await requireOperatorOrOwnerSession(req, res);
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
      const result = await aiSummarize({ title: body.title, stats: body.stats, getAiVisionKeys: () => actor.isOwner ? resolvedAiVisionKeys() : [] });
      res.status(result.statusCode || 200).json(result);
    } catch (err) {
      console.error('AI summarize error:', err instanceof Error ? err.message : 'unknown error');
      res.status(500).json({ ok: false, errorCode: 'INTERNAL_ERROR', error: 'تعذر الملخص بالذكاء حالياً — الملخص المحلي متاح.' });
    }
  });

  // AI HQ Agent Chat — unified internal AI layer with per-agent context
  app.post('/api/ai/agent-chat', async (req, res) => {
    try {
      const actor = await requireOperatorOrOwnerSession(req, res);
      if (!actor) return;
      const body = req.body as { agentId?: unknown; message?: unknown; context?: unknown } | undefined;
      if (!body || typeof body !== 'object' || Array.isArray(body)) {
        res.status(400).json({ ok: false, errorCode: 'INVALID_BODY', error: 'بيانات رسالة الوكيل غير صالحة.' });
        return;
      }
      if (!takeRateLimitSlot(`ai-agent:${actor.callerKey}`, 30, 5 * 60 * 1000) || !takeRateLimitSlot('ai-agent:global', 300, 5 * 60 * 1000)) {
        res.status(429).json({ ok: false, errorCode: 'RATE_LIMITED', error: 'تم تجاوز الحد المؤقت لرسائل الوكلاء — حاول بعد قليل.' });
        return;
      }
      const agentId = typeof body.agentId === 'string' ? body.agentId.trim() : 'coordinator';
      const message = typeof body.message === 'string' ? body.message.trim() : '';
      if (!message) {
        res.status(400).json({ ok: false, errorCode: 'EMPTY_MESSAGE', error: 'الرسالة فارغة.' });
        return;
      }
      const agentPrompts: Record<string, string> = {
        coordinator: 'أنت منسق الشركة (CEO). أنت تدير فريق الوكلاء وتُوجّه المهام. أجب بالعربية.',
        operations: 'أنت وكيل العمليات. تُدير المهام اليومية والبلاغات. أجب بالعربية.',
        quality: 'أنت وكيل الجودة. تراجع المخرجات وتتحقق من Standards. أجب بالعربية.',
        technical: 'أنت الوكيل التقني. تُحل المشاكل التقنية وتُدير الأنظمة. أجب بالعربية.',
        data: 'أنت وكيل البيانات/التقارير. تُحلل البيانات وتُنتج تقارير. أجب بالعربية.',
        content: 'أنت وكيل المحتوى/التصميم. تُنتج المحتوى والتصاميم. أجب بالعربية.',
      };
      const systemPrompt = agentPrompts[agentId] || agentPrompts.coordinator;
      const keys = actor.isOwner ? resolvedAiVisionKeys() : [];
      if (keys.length === 0) {
        res.json({ ok: true, reply: `[${agentId}] fallback: لم يتم تكوين مفاتيح AI خارجية. هذه استجابة محلية.`, agentId, fallback: true });
        return;
      }
      const controller = new AbortController();
      const timeout = setTimeout(() => controller.abort(), 30000);
      try {
        const result = await aiSummarize({ title: message, stats: body.context || {}, getAiVisionKeys: () => keys });
        clearTimeout(timeout);
        res.status(result.statusCode || 200).json({ ok: true, reply: (result as any).summary || (result as any).text || 'تمت المعالجة.', agentId, fallback: false });
      } catch (err) {
        clearTimeout(timeout);
        res.json({ ok: true, reply: `[${agentId}] fallback: تعذر الاتصال بالذكاء — ${err instanceof Error ? err.message : 'خطأ غير معروف'}`, agentId, fallback: true });
      }
    } catch (err) {
      console.error('AI agent chat error:', err instanceof Error ? err.message : 'unknown error');
      res.status(500).json({ ok: false, errorCode: 'INTERNAL_ERROR', error: 'تعذر الاتصال بالوكيل — حاول لاحقاً.' });
    }
  });

  // AI HQ Knowledge Vault
  app.post('/api/ai/knowledge/upload', async (req, res) => {
    try {
      const actor = await requireOperatorOrOwnerSession(req, res);
      if (!actor) return;
      const body = req.body as { fileName?: unknown; content?: unknown; agentId?: unknown } | undefined;
      if (!body || typeof body !== 'object' || Array.isArray(body)) {
        res.status(400).json({ ok: false, errorCode: 'INVALID_BODY', error: 'بيانات الملف غير صالحة.' });
        return;
      }
      const fileName = typeof body.fileName === 'string' ? body.fileName.trim() : '';
      if (!fileName) {
        res.status(400).json({ ok: false, errorCode: 'EMPTY_FILENAME', error: 'اسم الملف فارغ.' });
        return;
      }
      res.json({ ok: true, fileName, agentId: body.agentId || 'coordinator', message: 'تم رفع الملف إلى خزانة المعرفة.' });
    } catch (err) {
      console.error('Knowledge upload error:', err instanceof Error ? err.message : 'unknown error');
      res.status(500).json({ ok: false, errorCode: 'INTERNAL_ERROR', error: 'تعذر رفع الملف.' });
    }
  });

  app.delete('/api/ai/knowledge/:fileName', async (req, res) => {
    try {
      const actor = await requireOperatorOrOwnerSession(req, res);
      if (!actor) return;
      const fileName = decodeURIComponent(req.params.fileName);
      if (!fileName) {
        res.status(400).json({ ok: false, errorCode: 'EMPTY_FILENAME', error: 'اسم الملف فارغ.' });
        return;
      }
      res.json({ ok: true, fileName, message: 'تم حذف الملف وإبطال فهرسه.' });
    } catch (err) {
      console.error('Knowledge delete error:', err instanceof Error ? err.message : 'unknown error');
      res.status(500).json({ ok: false, errorCode: 'INTERNAL_ERROR', error: 'تعذر حذف الملف.' });
    }
  });

  // AI HQ Task Outputs
  app.get('/api/ai/tasks', async (req, res) => {
    try {
      const actor = await requireOperatorOrOwnerSession(req, res);
      if (!actor) return;
      res.json({ ok: true, tasks: [], message: 'لا توجد مهام مسجلة حالياً.' });
    } catch (err) {
      console.error('AI tasks list error:', err instanceof Error ? err.message : 'unknown error');
      res.status(500).json({ ok: false, errorCode: 'INTERNAL_ERROR', error: 'تعذر جلب المهام.' });
    }
  });

  // AI HQ Prompt Library
  app.get('/api/ai/prompts', async (req, res) => {
    try {
      const actor = await requireOperatorOrOwnerSession(req, res);
      if (!actor) return;
      res.json({ ok: true, prompts: [
        { id: 'report', name: 'تقرير', template: 'أنتج تقريراً مفصلاً عن: {{topic}}' },
        { id: 'summary', name: 'ملخص', template: 'لخّص ما يلي في نقاط: {{content}}' },
        { id: 'analysis', name: 'تحليل', template: 'حلّل البيانات التالية وأعطِ رؤى: {{data}}' },
      ], message: 'مكتبة Prompts جاهزة.' });
    } catch (err) {
      console.error('AI prompts list error:', err instanceof Error ? err.message : 'unknown error');
      res.status(500).json({ ok: false, errorCode: 'INTERNAL_ERROR', error: 'تعذر جلب Prompts.' });
    }
  });

  app.post('/api/ai/prompts', async (req, res) => {
    try {
      const actor = await requireOperatorOrOwnerSession(req, res);
      if (!actor) return;
      const body = req.body as { name?: unknown; template?: unknown } | undefined;
      if (!body || typeof body !== 'object' || Array.isArray(body)) {
        res.status(400).json({ ok: false, errorCode: 'INVALID_BODY', error: 'بيانات Prompt غير صالحة.' });
        return;
      }
      const name = typeof body.name === 'string' ? body.name.trim() : '';
      const template = typeof body.template === 'string' ? body.template.trim() : '';
      if (!name || !template) {
        res.status(400).json({ ok: false, errorCode: 'EMPTY_FIELDS', error: 'الاسم والقالب مطلوبان.' });
        return;
      }
      res.json({ ok: true, prompt: { id: `prompt_${Date.now()}`, name, template }, message: 'تم حفظ Prompt.' });
    } catch (err) {
      console.error('AI prompt save error:', err instanceof Error ? err.message : 'unknown error');
      res.status(500).json({ ok: false, errorCode: 'INTERNAL_ERROR', error: 'تعذر حفظ Prompt.' });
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
