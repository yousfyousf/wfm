import crypto from 'node:crypto';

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
}

const DEFAULT_GITHUB_REPO = 'yousfyousf/wfm';
const DEFAULT_SYNC_APP_NAME = 'نظام متابعة البلاغات';
const DEFAULT_COMPOSIO_USER_ID = 'balaghat_operator';

let ephemeralDevSecretMemo: string | null = null;

function getOrCreateEphemeralSecret(): string {
  if (!ephemeralDevSecretMemo) {
    ephemeralDevSecretMemo = crypto.randomBytes(32).toString('hex');
  }
  return ephemeralDevSecretMemo;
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

function cleanOptionalEnv(raw: string | undefined, placeholder?: string): string {
  if (typeof raw !== 'string') return '';
  const trimmed = raw.trim();
  if (!trimmed) return '';
  if (placeholder && trimmed === placeholder) return '';
  return trimmed;
}

export function resolveServerEnvConfig(
  env: Record<string, string | undefined> = process.env,
  ownerEmail = 'youssef.i.ahmed.dev@gmail.com'
): ServerEnvConfig {
  const nodeEnv = cleanOptionalEnv(env.NODE_ENV) || 'development';
  const isProduction = nodeEnv === 'production';

  const explicitDashboardSecret = cleanOptionalEnv(env.DASHBOARD_SECRET_KEY);
  const isDashboardSecretConfigured = explicitDashboardSecret.length > 0;
  const dashboardSigningSecret = isDashboardSecretConfigured
    ? explicitDashboardSecret
    : getOrCreateEphemeralSecret();

  const allowedOrigins = parseCsvEnvList([env.ALLOWED_ORIGINS, env.ALLOWED_ORIGIN]);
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

  const sqlConfigured = Boolean(cleanOptionalEnv(env.SQL_HOST));
  const geminiConfigured = Boolean(cleanOptionalEnv(env.GEMINI_API_KEY, 'MY_GEMINI_API_KEY'));
  const appUrl = cleanOptionalEnv(env.APP_URL, 'MY_APP_URL');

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
  };
}
