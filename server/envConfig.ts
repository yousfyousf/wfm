import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { atomicWriteTextSync, resolveServerDataDir } from './persistentJsonStore.js';

export interface ServerEnvConfig {
  nodeEnv: string;
  isProduction: boolean;
  port: number;
  appUrl: string;
  dashboardSigningSecret: string;
  isDashboardSecretConfigured: boolean;
  isDashboardSecretEphemeral: boolean;
  allowedOrigins: string[];
  allowedSummaryRecipients: string[];
  syncAllowClientWebhooks: boolean;
  syncWebhookUrl: string;
  syncAppName: string;
  githubRepo: string;
  githubTokenConfigured: boolean;
  emailConfigured: boolean;
  resendConfigured: boolean;
  smtpConfigured: boolean;
  composioConfigured: boolean;
  composioDefaultUserId: string;
  sqlConfigured: boolean;
  geminiConfigured: boolean;
  backupEncryptionKey: string;
  backupEncryptionKeyConfigured: boolean;
  backupEncryptionKeyInvalid: boolean;
  dashboardSessionTtlDays: number;
}

export interface IntegrationsReadinessStatus {
  dashboardSecretConfigured: boolean;
  emailConfigured: boolean;
  resendConfigured: boolean;
  smtpConfigured: boolean;
  composioConfigured: boolean;
  webhookConfigured: boolean;
  clientWebhookOverrideEnabled: boolean;
  githubTokenConfigured: boolean;
  sqlConfigured: boolean;
  geminiConfigured: boolean;
  backupEncryptionKeyConfigured: boolean;
}

const DEFAULT_GITHUB_REPO = 'yousfyousf/wfm';
const DEFAULT_SYNC_APP_NAME = 'نظام متابعة البلاغات';
const DEFAULT_COMPOSIO_USER_ID = 'balaghat_operator';
const DEFAULT_SECRET_FILE_PATH = path.join(resolveServerDataDir(), '.dashboard-signing-secret');
const DEFAULT_ALLOWED_ORIGINS = [
  'http://localhost:3000',
  'https://localhost:3000',
  'http://127.0.0.1:3000',
  'https://127.0.0.1:3000',
  'https://localhost',
  'http://localhost',
  'capacitor://localhost',
  'ionic://localhost',
  'app://.',
  'file://',
  'https://ais-dev-5xgoswgywaamau2vi3qkdp-456117033054.europe-west2.run.app',
  'https://ais-pre-5xgoswgywaamau2vi3qkdp-456117033054.europe-west2.run.app',
  'https://ais-dev-6fzr6u57hpponr4nvkrr3a-637089368129.europe-west3.run.app',
  'https://ais-pre-6fzr6u57hpponr4nvkrr3a-637089368129.europe-west3.run.app',
  'https://ais-dev-xbsff7yjxcuwog4rpkttwp-893107686929.europe-west2.run.app',
  'https://ais-pre-xbsff7yjxcuwog4rpkttwp-893107686929.europe-west2.run.app',
  'https://service-99999999999999999-171805764837.asia-southeast1.run.app',
  'https://service-99999999999999999.ai.studio',
];

const persistentSecretMemo = new Map<string, string>();

function getOrCreatePersistentSecret(secretFilePath = DEFAULT_SECRET_FILE_PATH): string {
  const cached = persistentSecretMemo.get(secretFilePath);
  if (cached) return cached;

  try {
    for (const candidate of [secretFilePath, `${secretFilePath}.bak`]) {
      if (fs.existsSync(candidate)) {
        const existing = fs.readFileSync(candidate, 'utf-8').trim();
        if (existing.length >= 32) {
          persistentSecretMemo.set(secretFilePath, existing);
          return existing;
        }
      }
    }
  } catch {
    // ignore read failure and generate/persist fresh key
  }

  const generated = crypto.randomBytes(32).toString('hex');
  try {
    atomicWriteTextSync(secretFilePath, `${generated}\n`, { mode: 0o600 });
  } catch {
    // fallback cleanly to in-memory secret if filesystem is read-only
  }
  persistentSecretMemo.set(secretFilePath, generated);
  return generated;
}

export function parseCsvEnvList(
  rawValues: Array<string | undefined>,
  options?: { lowercase?: boolean }
): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const raw of rawValues) {
    if (typeof raw !== 'string' || !raw.trim()) continue;
    for (const part of raw.split(',')) {
      const cleaned = options?.lowercase ? part.trim().toLowerCase() : part.trim();
      if (!cleaned || seen.has(cleaned)) continue;
      seen.add(cleaned);
      out.push(cleaned);
    }
  }
  return out;
}

export function parseBooleanEnv(rawValues: Array<string | undefined>, defaultValue = false): boolean {
  for (const raw of rawValues) {
    if (typeof raw !== 'string') continue;
    const norm = raw.trim().toLowerCase();
    if (!norm) continue;
    if (norm === 'true' || norm === '1' || norm === 'yes') return true;
    if (norm === 'false' || norm === '0' || norm === 'no') return false;
  }
  return defaultValue;
}

export function parsePortEnv(raw: string | undefined, fallback = 3000): number {
  const num = Number(raw);
  if (!Number.isFinite(num) || num <= 0 || num > 65535) return fallback;
  return Math.trunc(num);
}

export function parseDashboardSessionTtlDays(raw: string | undefined, fallback = 7): number {
  if (typeof raw !== 'string') return fallback;
  const trimmed = raw.trim().toLowerCase();
  if (!trimmed) return fallback;
  if (
    trimmed === '0' ||
    trimmed === 'continuous' ||
    trimmed === 'infinite' ||
    trimmed === 'unlimited' ||
    trimmed === 'never'
  ) {
    return 0;
  }
  const num = Number(trimmed);
  if (!Number.isFinite(num) || num < 0 || num > 3650) return fallback;
  return Math.max(1, Math.trunc(num));
}

function cleanOptionalEnv(raw: string | undefined, placeholder?: string): string {
  if (typeof raw !== 'string') return '';
  const trimmed = raw.trim();
  if (!trimmed) return '';
  if (placeholder && trimmed === placeholder) return '';
  return trimmed;
}

export function resolveServerEnvConfig(
  env: Record<string, string | undefined> = process.env,
  ownerEmail = 'youssef.i.ahmed.dev@gmail.com',
  options?: { secretFilePath?: string }
): ServerEnvConfig {
  const nodeEnv = cleanOptionalEnv(env.NODE_ENV) || 'development';
  const isProduction = nodeEnv === 'production';

  const resolvedSecretPath =
    options?.secretFilePath || path.join(resolveServerDataDir(env), '.dashboard-signing-secret');
  const explicitDashboardSecret = cleanOptionalEnv(env.DASHBOARD_SECRET_KEY);
  // AI Studio / Cloud Run publishes do not set DASHBOARD_SECRET_KEY, and the
  // container filesystem (where the fallback secret file lives) is wiped on
  // every publish, which used to invalidate every continuous dashboard
  // session. Derive a stable signing secret from another server-side secret
  // that the publish environment already provides (e.g. GEMINI_API_KEY in
  // AI Studio) using domain-separated HMAC, so sessions survive republishes
  // without exposing or reusing the source secret directly. Rotating that
  // source secret intentionally invalidates dashboard sessions.
  // Order is append-only: existing deployments keep deriving from the same
  // source (their live tokens stay valid). DATABASE_URL / SQL_PASSWORD were
  // added after v2.0.34 — a Cloud Run publish whose only stable secret is
  // the durable-DB URL previously fell back to a random file secret under
  // /tmp, so every republish changed the signing secret and every operator
  // token failed verification ("يلزم توثيق جلسة المستخدم…") with no silent
  // recovery. Deriving from the DB credential (domain-separated HMAC, never
  // reused directly) makes those tokens survive republishes too.
  const stableSourceSecret =
    cleanOptionalEnv(env.GEMINI_API_KEY, 'MY_GEMINI_API_KEY') ||
    cleanOptionalEnv(env.RESEND_API_KEY) ||
    cleanOptionalEnv(env.SMTP_PASS) ||
    cleanOptionalEnv(env.COMPOSIO_API_KEY) ||
    cleanOptionalEnv(env.DATABASE_URL) ||
    cleanOptionalEnv(env.SQL_PASSWORD);
  const derivedDashboardSecret = stableSourceSecret
    ? crypto.createHmac('sha256', stableSourceSecret).update('wfm-dashboard-session-signing-v1').digest('hex')
    : '';
  const isDashboardSecretConfigured = explicitDashboardSecret.length > 0 || derivedDashboardSecret.length > 0;
  const dashboardSigningSecret = explicitDashboardSecret || derivedDashboardSecret || getOrCreatePersistentSecret(resolvedSecretPath);

  const explicitOrigins = parseCsvEnvList([env.ALLOWED_ORIGINS, env.ALLOWED_ORIGIN]);
  const appUrlClean = cleanOptionalEnv(env.APP_URL, 'MY_APP_URL');
  const allowedOrigins =
    explicitOrigins.length > 0
      ? explicitOrigins
      : parseCsvEnvList([...DEFAULT_ALLOWED_ORIGINS, appUrlClean || undefined]);
  const allowedSummaryRecipients = parseCsvEnvList(
    [ownerEmail, env.ALLOWED_SUMMARY_RECIPIENTS],
    { lowercase: true }
  );

  // Canonical variable is SYNC_ALLOW_CLIENT_WEBHOOKS; keep fallback alias silent for compatibility
  const syncAllowClientWebhooks = parseBooleanEnv(
    [env.SYNC_ALLOW_CLIENT_WEBHOOKS, env.SYNC_ALLOW_CLIENT_WEBHOOK_URL],
    false
  );
  const syncWebhookUrl = cleanOptionalEnv(env.SYNC_WEBHOOK_URL);
  const syncAppName = cleanOptionalEnv(env.SYNC_APP_NAME) || DEFAULT_SYNC_APP_NAME;

  const githubRepo = cleanOptionalEnv(env.GITHUB_REPO) || DEFAULT_GITHUB_REPO;
  const githubTokenConfigured = Boolean(
    cleanOptionalEnv(env.GITHUB_TOKEN) || cleanOptionalEnv(env.GH_TOKEN)
  );

  const resendConfigured = Boolean(cleanOptionalEnv(env.RESEND_API_KEY));
  const smtpHost = cleanOptionalEnv(env.SMTP_HOST);
  const smtpUser = cleanOptionalEnv(env.SMTP_USER);
  const smtpPass = cleanOptionalEnv(env.SMTP_PASS);
  const smtpConfigured = Boolean(smtpHost && smtpUser && smtpPass);
  const emailConfigured = resendConfigured || smtpConfigured;

  const composioConfigured = Boolean(cleanOptionalEnv(env.COMPOSIO_API_KEY));
  const composioDefaultUserId =
    cleanOptionalEnv(env.COMPOSIO_DEFAULT_USER_ID) || DEFAULT_COMPOSIO_USER_ID;

  const sqlConfigured = Boolean(cleanOptionalEnv(env.DATABASE_URL) || cleanOptionalEnv(env.SQL_HOST));
  const geminiConfigured = Boolean(cleanOptionalEnv(env.GEMINI_API_KEY, 'MY_GEMINI_API_KEY'));
  const rawBackupEncryptionKey = cleanOptionalEnv(env.WFM_BACKUP_ENCRYPTION_KEY);
  const backupEncryptionKeyConfigured = /^[0-9a-fA-F]{64}$/.test(rawBackupEncryptionKey);
  const backupEncryptionKeyInvalid = rawBackupEncryptionKey.length > 0 && !backupEncryptionKeyConfigured;
  const appUrl = cleanOptionalEnv(env.APP_URL, 'MY_APP_URL');
  const dashboardSessionTtlDays = parseDashboardSessionTtlDays(env.DASHBOARD_SESSION_TTL_DAYS, 7);

  return {
    nodeEnv,
    isProduction,
    port: parsePortEnv(env.PORT, 3000),
    appUrl,
    dashboardSigningSecret,
    isDashboardSecretConfigured,
    isDashboardSecretEphemeral: !isDashboardSecretConfigured,
    allowedOrigins,
    allowedSummaryRecipients,
    syncAllowClientWebhooks,
    syncWebhookUrl,
    syncAppName,
    githubRepo,
    githubTokenConfigured,
    emailConfigured,
    resendConfigured,
    smtpConfigured,
    composioConfigured,
    composioDefaultUserId,
    sqlConfigured,
    geminiConfigured,
    backupEncryptionKey: backupEncryptionKeyConfigured ? rawBackupEncryptionKey.toLowerCase() : '',
    backupEncryptionKeyConfigured,
    backupEncryptionKeyInvalid,
    dashboardSessionTtlDays,
  };
}

export function getOptionalIntegrationsStatus(
  env: Record<string, string | undefined> = process.env
): IntegrationsReadinessStatus {
  const cfg = resolveServerEnvConfig(env);
  return {
    dashboardSecretConfigured: cfg.isDashboardSecretConfigured,
    emailConfigured: cfg.emailConfigured,
    resendConfigured: cfg.resendConfigured,
    smtpConfigured: cfg.smtpConfigured,
    composioConfigured: cfg.composioConfigured,
    webhookConfigured: Boolean(cfg.syncWebhookUrl),
    clientWebhookOverrideEnabled: cfg.syncAllowClientWebhooks,
    githubTokenConfigured: cfg.githubTokenConfigured,
    sqlConfigured: cfg.sqlConfigured,
    geminiConfigured: cfg.geminiConfigured,
    backupEncryptionKeyConfigured: cfg.backupEncryptionKeyConfigured,
  };
}
