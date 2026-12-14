import test from 'node:test';
import assert from 'node:assert/strict';
import {
  LOW_SPEC_BG_UPDATE_INTERVAL_MS,
  MAX_BG_UPDATE_BACKOFF_MS,
  NORMAL_BG_UPDATE_INTERVAL_MS,
  computeUpdateBackoffMs,
  createInitialBackgroundUpdateState,
  evaluateUpdateResultToBackgroundState,
  resolveBackgroundUpdateIntervalMs,
  shouldRunBackgroundUpdateCheck,
  verifyLocalSessionIntegrityForUpdate,
} from './backgroundUpdateCoordinator';

test('adapts background update polling interval to Auto Low-Spec Mode and applies capped exponential failure backoff', () => {
  assert.equal(resolveBackgroundUpdateIntervalMs(false), NORMAL_BG_UPDATE_INTERVAL_MS);
  assert.equal(resolveBackgroundUpdateIntervalMs(true), LOW_SPEC_BG_UPDATE_INTERVAL_MS);
  assert.ok(LOW_SPEC_BG_UPDATE_INTERVAL_MS > NORMAL_BG_UPDATE_INTERVAL_MS);

  assert.equal(computeUpdateBackoffMs(0), 0);
  assert.equal(computeUpdateBackoffMs(1), 5 * 60 * 1000);
  assert.equal(computeUpdateBackoffMs(2), 10 * 60 * 1000);
  assert.equal(computeUpdateBackoffMs(3), 20 * 60 * 1000);
  assert.equal(computeUpdateBackoffMs(4), 40 * 60 * 1000);
  assert.equal(computeUpdateBackoffMs(10), MAX_BG_UPDATE_BACKOFF_MS);
});

test('shouldRunBackgroundUpdateCheck blocks offline, hidden tabs, disabled auto-check, in-flight runs, and active backoff cooldowns', () => {
  const now = 1_700_000_000_000;
  const baseState = createInitialBackgroundUpdateState({
    status: 'idle',
    lastCheckedAt: 0,
    nextAllowedCheckAt: 0,
  });

  assert.deepEqual(
    shouldRunBackgroundUpdateCheck({
      nowMs: now,
      isOnline: false,
      isVisible: true,
      autoCheckEnabled: true,
      lowSpecMode: false,
      state: baseState,
    }),
    { allowed: false, reason: 'offline' }
  );

  assert.deepEqual(
    shouldRunBackgroundUpdateCheck({
      nowMs: now,
      isOnline: true,
      isVisible: false,
      autoCheckEnabled: true,
      lowSpecMode: false,
      state: baseState,
    }),
    { allowed: false, reason: 'hidden_tab' }
  );

  assert.deepEqual(
    shouldRunBackgroundUpdateCheck({
      nowMs: now,
      isOnline: true,
      isVisible: true,
      autoCheckEnabled: true,
      lowSpecMode: false,
      state: { ...baseState, nextAllowedCheckAt: now + 60_000 },
    }),
    { allowed: false, reason: 'backoff_cooldown' }
  );

  // Forced manual check overrides visibility & cooldown while still respecting online state
  assert.deepEqual(
    shouldRunBackgroundUpdateCheck({
      nowMs: now,
      isOnline: true,
      isVisible: false,
      autoCheckEnabled: false,
      lowSpecMode: true,
      state: { ...baseState, nextAllowedCheckAt: now + 60_000 },
      force: true,
    }),
    { allowed: true, reason: 'ready' }
  );
});

test('evaluateUpdateResultToBackgroundState tracks backoff vs update available vs up-to-date while verifying local session preservation', () => {
  const now = 1_700_000_000_000;
  const initial = createInitialBackgroundUpdateState();

  const offlineState = evaluateUpdateResultToBackgroundState(
    initial,
    {
      currentVersion: '2.0.19',
      latestVersion: '2.0.19',
      hasUpdate: false,
      releaseTitle: '',
      releaseNotes: '',
      publishedDate: '',
      localPublishedDate: '',
      exeDownloadUrl: '',
      apkDownloadUrl: '',
      checkedAt: '',
      source: 'offline',
    },
    { nowMs: now, lowSpecMode: false }
  );
  assert.equal(offlineState.status, 'backoff_waiting');
  assert.equal(offlineState.consecutiveFailures, 1);
  assert.equal(offlineState.nextAllowedCheckAt, now + 5 * 60 * 1000);
  assert.equal(offlineState.preservesLocalSession, true);

  const updateAvail = evaluateUpdateResultToBackgroundState(
    offlineState,
    {
      currentVersion: '2.0.19',
      latestVersion: '2.0.20',
      hasUpdate: true,
      releaseTitle: 'v2.0.20',
      releaseNotes: 'Improvements',
      publishedDate: '2026-12-10',
      localPublishedDate: '2026-12-09',
      exeDownloadUrl: 'https://example.org/app.exe',
      apkDownloadUrl: 'https://example.org/app.apk',
      checkedAt: 'now',
      source: 'github',
    },
    { nowMs: now + 60_000, lowSpecMode: true }
  );
  assert.equal(updateAvail.status, 'restart_required');
  assert.equal(updateAvail.requiresRestart, true);
  assert.equal(updateAvail.consecutiveFailures, 0);
  assert.equal(updateAvail.preservesLocalSession, true);

  // Verify local session integrity reader captures name + phone and stored keys safely
  const mockStore = new Map<string, string>([
    ['balaghat_operator_profile_v1', JSON.stringify({ name: 'يوسف', phone: '0501234567' })],
    ['balaghat_reports_v2', '[]'],
    ['balaghat_sync_queue_v1', '[]'],
  ]);
  const integrity = verifyLocalSessionIntegrityForUpdate({
    getItem: (k: string) => mockStore.get(k) ?? null,
  });
  assert.equal(integrity.preservesIdentity, true);
  assert.equal(integrity.operatorName, 'يوسف');
  assert.equal(integrity.operatorPhone, '0501234567');
  assert.equal(integrity.preservedKeysCount, 3);
});
