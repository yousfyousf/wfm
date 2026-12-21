import test from 'node:test';
import assert from 'node:assert/strict';
import {
  getOptionalIntegrationsStatus,
  parseBooleanEnv,
  parseCsvEnvList,
  parseDashboardSessionTtlDays,
  parsePortEnv,
  resolveServerEnvConfig,
} from './envConfig';

test('resolveServerEnvConfig supplies safe defaults when optional env vars are unset', () => {
  const cfg = resolveServerEnvConfig({});

  assert.equal(cfg.port, 3000);
  assert.equal(cfg.isProduction, false);
  assert.equal(cfg.isDashboardSecretConfigured, false);
  assert.equal(cfg.isDashboardSecretEphemeral, true);
  assert.ok(cfg.dashboardSigningSecret.length >= 32);

  assert.ok(cfg.allowedOrigins.length > 0);
  assert.ok(cfg.allowedOrigins.includes('http://localhost:3000'));
  assert.deepEqual(cfg.allowedSummaryRecipients, ['youssef.i.ahmed.dev@gmail.com']);
  assert.equal(cfg.syncAllowClientWebhooks, false);
  assert.equal(cfg.emailConfigured, false);
  assert.equal(cfg.composioConfigured, false);
  assert.equal(cfg.sqlConfigured, false);
  assert.equal(cfg.githubTokenConfigured, false);
  assert.equal(cfg.geminiConfigured, false);
  assert.equal(cfg.backupEncryptionKeyConfigured, false);
  assert.equal(cfg.backupEncryptionKeyInvalid, false);
  assert.equal(cfg.backupEncryptionKey, '');
  assert.equal(cfg.dashboardSessionTtlDays, 7);
  assert.equal(cfg.appUrl, '');
  assert.equal(cfg.githubRepo, 'yousfyousf/wfm');
});

test('resolveServerEnvConfig honors explicit DASHBOARD_SECRET_KEY and merges CSV aliases cleanly', () => {
  const cfg = resolveServerEnvConfig({
    NODE_ENV: 'production',
    PORT: '8080',
    DASHBOARD_SECRET_KEY: 'super_secret_key_for_test_only',
    ALLOWED_ORIGINS: 'https://example.com, https://app.example.com',
    ALLOWED_ORIGIN: 'https://example.com,https://legacy.example.com',
    ALLOWED_SUMMARY_RECIPIENTS: 'Ops@Example.com, youssef.i.ahmed.dev@gmail.com',
    SYNC_ALLOW_CLIENT_WEBHOOKS: 'true',
    RESEND_API_KEY: 're_test_123',
    SQL_HOST: '10.0.0.5',
    COMPOSIO_API_KEY: 'cmp_test',
    GEMINI_API_KEY: 'MY_GEMINI_API_KEY',
    DASHBOARD_SESSION_TTL_DAYS: '4',
  });

  assert.equal(cfg.isProduction, true);
  assert.equal(cfg.port, 8080);
  assert.equal(cfg.isDashboardSecretConfigured, true);
  assert.equal(cfg.isDashboardSecretEphemeral, false);
  assert.equal(cfg.dashboardSigningSecret, 'super_secret_key_for_test_only');
  assert.equal(cfg.dashboardSessionTtlDays, 4);

  assert.deepEqual(cfg.allowedOrigins, [
    'https://example.com',
    'https://app.example.com',
    'https://legacy.example.com',
  ]);
  assert.deepEqual(cfg.allowedSummaryRecipients, [
    'youssef.i.ahmed.dev@gmail.com',
    'ops@example.com',
  ]);
  assert.equal(cfg.syncAllowClientWebhooks, true);
  assert.equal(cfg.emailConfigured, true);
  assert.equal(cfg.sqlConfigured, true);
  assert.equal(cfg.composioConfigured, true);
  // Default placeholder must not be treated as a configured secret
  assert.equal(cfg.geminiConfigured, false);
});

test('getOptionalIntegrationsStatus exposes only booleans and never leaks secret strings', () => {
  const status = getOptionalIntegrationsStatus({
    DASHBOARD_SECRET_KEY: 'secret_val_123456',
    WFM_BACKUP_ENCRYPTION_KEY: 'a'.repeat(64),
    SMTP_HOST: 'smtp.example.com',
    SMTP_USER: 'mailer',
    SMTP_PASS: 'pass_value',
    COMPOSIO_API_KEY: 'cmp_secret_xyz',
  });

  assert.equal(status.dashboardSecretConfigured, true);
  assert.equal(status.emailConfigured, true);
  assert.equal(status.smtpConfigured, true);
  assert.equal(status.composioConfigured, true);
  assert.equal(status.backupEncryptionKeyConfigured, true);

  const serialized = JSON.stringify(status);
  assert.ok(!serialized.includes('secret_val_123456'));
  assert.ok(!serialized.includes('pass_value'));
  assert.ok(!serialized.includes('cmp_secret_xyz'));
  assert.ok(!serialized.includes('a'.repeat(64)));
});

test('backup encryption key is independent, stable, and rejects missing or malformed configuration', () => {
  const valid = 'aB'.repeat(32);
  const configured = resolveServerEnvConfig({ WFM_BACKUP_ENCRYPTION_KEY: valid });
  assert.equal(configured.backupEncryptionKeyConfigured, true);
  assert.equal(configured.backupEncryptionKey, valid.toLowerCase());
  assert.equal(configured.backupEncryptionKeyInvalid, false);

  const invalid = resolveServerEnvConfig({ WFM_BACKUP_ENCRYPTION_KEY: 'short' });
  assert.equal(invalid.backupEncryptionKeyConfigured, false);
  assert.equal(invalid.backupEncryptionKeyInvalid, true);
  assert.equal(invalid.backupEncryptionKey, '');
});

test('env parser utilities handle edge values gracefully', () => {
  assert.equal(parsePortEnv('invalid', 3000), 3000);
  assert.equal(parsePortEnv('-5', 3000), 3000);
  assert.equal(parsePortEnv('4500', 3000), 4500);
  assert.equal(parseDashboardSessionTtlDays(undefined, 7), 7);
  assert.equal(parseDashboardSessionTtlDays('0', 7), 0);
  assert.equal(parseDashboardSessionTtlDays('continuous', 7), 0);
  assert.equal(parseDashboardSessionTtlDays('14', 7), 14);
  assert.equal(parseBooleanEnv([undefined, '', 'false'], true), false);
  assert.equal(parseBooleanEnv([undefined, 'true'], false), true);
  assert.deepEqual(parseCsvEnvList([' a , b ', 'b, c']), ['a', 'b', 'c']);
});

test('dashboard signing secret is stable across republishes when only GEMINI_API_KEY is set (AI Studio)', async () => {
  const { createOwnerSessionStore } = await import('./securityUtils');
  const env = { GEMINI_API_KEY: 'test-gemini-key-for-derivation-only' };
  const a = resolveServerEnvConfig(env);
  const b = resolveServerEnvConfig(env);
  assert.equal(a.dashboardSigningSecret, b.dashboardSigningSecret);
  assert.notEqual(a.dashboardSigningSecret, env.GEMINI_API_KEY);
  assert.equal(a.isDashboardSecretEphemeral, false);
  // Continuous (ttlMs=0) session issued before "republish" validates after,
  // even with a wiped session file, because the derived secret is stable.
  const before = createOwnerSessionStore({ signingSecret: a.dashboardSigningSecret, ttlMs: 0 });
  const tok = before.createSession('owner@example.com', { ttlMs: 0, isOwner: true });
  const after = createOwnerSessionStore({ signingSecret: b.dashboardSigningSecret, ttlMs: 0 });
  const info = after.getSession(tok);
  assert.ok(info && info.isContinuous && info.isOwner);
});

test('signing secret is stable when only DATABASE_URL is set (v2.0.34 Cloud Run), and existing source precedence is preserved', () => {
  const dbOnly = { DATABASE_URL: 'postgres://user:pass@host/db' };
  const a = resolveServerEnvConfig(dbOnly);
  const b = resolveServerEnvConfig(dbOnly);
  assert.equal(a.dashboardSigningSecret, b.dashboardSigningSecret);
  assert.equal(a.isDashboardSecretEphemeral, false);
  assert.notEqual(a.dashboardSigningSecret, dbOnly.DATABASE_URL);
  // A deployment that already derived from GEMINI_API_KEY must keep the
  // exact same secret after DATABASE_URL is added (live tokens stay valid).
  const geminiOnly = resolveServerEnvConfig({ GEMINI_API_KEY: 'gemini-key-123' });
  const geminiPlusDb = resolveServerEnvConfig({
    GEMINI_API_KEY: 'gemini-key-123',
    DATABASE_URL: 'postgres://user:pass@host/db',
  });
  assert.equal(geminiOnly.dashboardSigningSecret, geminiPlusDb.dashboardSigningSecret);
});
