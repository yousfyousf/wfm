import test from 'node:test';
import assert from 'node:assert/strict';
import {
  ANDROID_LOW_SPEC_RESUME_COOLDOWN_MS,
  ANDROID_STANDARD_RESUME_COOLDOWN_MS,
  DEFAULT_ANDROID_BACKGROUND_SETTINGS,
  computeAndroidResumeBackoffMs,
  createInitialAndroidBackgroundRuntimeState,
  executeAndroidBoundedPauseFlush,
  executeAndroidResumeSyncCycle,
  isAndroidCapacitorRuntime,
  loadAndroidBackgroundSettings,
  normalizeAndroidBackgroundSettings,
  resolveAndroidPausePlan,
  saveAndroidBackgroundSettings,
  shouldTriggerAndroidResumeSync,
} from './androidBackgroundSync.ts';
import {
  getOutboxStatusSnapshot,
  resetOutboxCoordinatorStateForTests,
  runOrderedOutboxFlush,
} from './outboxQueue.ts';
import { mergeRestoredReportsSafely } from './telemetrySync.ts';

test('detects Capacitor/Android WebView runtime cleanly without false positives on desktop/web', () => {
  assert.equal(
    isAndroidCapacitorRuntime({ location: { protocol: 'capacitor:' } }),
    true
  );
  assert.equal(
    isAndroidCapacitorRuntime({ location: { protocol: 'ionic:' } }),
    true
  );
  assert.equal(
    isAndroidCapacitorRuntime({
      location: { protocol: 'https:' },
      Capacitor: { getPlatform: () => 'android', isNativePlatform: () => true },
    }),
    true
  );
  assert.equal(
    isAndroidCapacitorRuntime({
      location: { protocol: 'file:' },
      Capacitor: { getPlatform: () => 'electron', isNativePlatform: () => true },
    }),
    false
  );
  assert.equal(
    isAndroidCapacitorRuntime({
      location: { protocol: 'https:' },
      navigator: { userAgent: 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) Chrome/120' },
    }),
    false
  );
});

test('persists Android background sync settings and normalizes defaults cleanly', () => {
  const mem = new Map<string, string>();
  const mockStorage = {
    getItem: (k: string) => mem.get(k) ?? null,
    setItem: (k: string, v: string) => {
      mem.set(k, v);
    },
  };

  assert.deepEqual(
    loadAndroidBackgroundSettings(mockStorage),
    DEFAULT_ANDROID_BACKGROUND_SETTINGS
  );

  const saved = saveAndroidBackgroundSettings(
    {
      resumeSyncEnabled: true,
      backgroundFlushOnPause: false,
      pullDeltaOnResume: true,
      lowSpecMode: true,
    },
    mockStorage
  );
  assert.equal(saved.backgroundFlushOnPause, false);
  assert.equal(saved.lowSpecMode, true);
  assert.deepEqual(loadAndroidBackgroundSettings(mockStorage), saved);
  assert.equal(normalizeAndroidBackgroundSettings(null).resumeSyncEnabled, true);
});

test('respects Auto Low-Spec cooldown and exponential failure backoff while allowing immediate flush for pending outbox or network restoration', () => {
  const baseState = createInitialAndroidBackgroundRuntimeState();
  const now = 1_700_000_000_000;

  assert.equal(computeAndroidResumeBackoffMs(0), 0);
  assert.equal(computeAndroidResumeBackoffMs(1), 30_000);
  assert.equal(computeAndroidResumeBackoffMs(2), 60_000);
  assert.equal(computeAndroidResumeBackoffMs(3), 120_000);

  // Within 120s cooldown in Auto Low-Spec Mode with no pending outbox -> skip visibility noise
  const lowSpecSkipped = shouldTriggerAndroidResumeSync({
    nowMs: now + 30_000,
    isOnline: true,
    hasPendingOutbox: false,
    reason: 'app_resumed',
    settings: { ...DEFAULT_ANDROID_BACKGROUND_SETTINGS, lowSpecMode: true },
    state: { ...baseState, lastResumedAt: now },
  });
  assert.equal(lowSpecSkipped.allowed, false);
  assert.equal(lowSpecSkipped.reason, 'cooldown_active');
  assert.equal(ANDROID_LOW_SPEC_RESUME_COOLDOWN_MS, 120_000);
  assert.equal(ANDROID_STANDARD_RESUME_COOLDOWN_MS, 15_000);

  // Pending outbox present -> bypasses cooldown immediately on resume!
  const withPendingAllowed = shouldTriggerAndroidResumeSync({
    nowMs: now + 5_000,
    isOnline: true,
    hasPendingOutbox: true,
    reason: 'app_resumed',
    settings: { ...DEFAULT_ANDROID_BACKGROUND_SETTINGS, lowSpecMode: true },
    state: { ...baseState, lastResumedAt: now },
  });
  assert.equal(withPendingAllowed.allowed, true);

  // Active failure backoff blocks resume loops, but genuine network restoration triggers immediately
  const backoffState = {
    ...baseState,
    consecutiveFailures: 2,
    nextAllowedSyncAt: now + 60_000,
  };
  assert.equal(
    shouldTriggerAndroidResumeSync({
      nowMs: now + 10_000,
      isOnline: true,
      hasPendingOutbox: true,
      reason: 'visibility_visible',
      settings: DEFAULT_ANDROID_BACKGROUND_SETTINGS,
      state: backoffState,
    }).allowed,
    false
  );
  assert.equal(
    shouldTriggerAndroidResumeSync({
      nowMs: now + 10_000,
      isOnline: true,
      hasPendingOutbox: true,
      reason: 'network_restored',
      settings: DEFAULT_ANDROID_BACKGROUND_SETTINGS,
      state: backoffState,
    }).allowed,
    true
  );
});

test('bounded pause flush persists local state, enforces Low-Spec timeout, and resets lingering "جاري المزامنة" indicator', async () => {
  resetOutboxCoordinatorStateForTests();
  const plan = resolveAndroidPausePlan({
    settings: { ...DEFAULT_ANDROID_BACKGROUND_SETTINGS, lowSpecMode: true },
    isOnline: true,
    pendingCount: 2,
  });
  assert.equal(plan.shouldAttemptBoundedFlush, true);
  assert.equal(plan.timeoutMs, 2_500);

  let localPersisted = false;
  let uiResetCalled = false;

  // Simulate hung network socket during Android WebView pause
  const outcome = await executeAndroidBoundedPauseFlush({
    settings: { ...DEFAULT_ANDROID_BACKGROUND_SETTINGS, lowSpecMode: false },
    isOnline: true,
    pendingCount: 1,
    persistLocalSnapshot: () => {
      localPersisted = true;
    },
    flushOutbox: () => new Promise<boolean>(() => undefined),
    onGuaranteeUiReset: () => {
      uiResetCalled = true;
    },
  });

  assert.equal(localPersisted, true);
  assert.equal(outcome.uiResetApplied, true);
  assert.equal(uiResetCalled, true);
  assert.equal(getOutboxStatusSnapshot({ isOnline: true }).isSyncing, false);
});

test('executeAndroidResumeSyncCycle flushes outbox, pulls strict (name + phone) account delta without duplicating records, and clears syncing indicator even on error', async () => {
  resetOutboxCoordinatorStateForTests();
  const imgData =
    'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==';

  let localReports = [
    {
      id: 'loc-1',
      contractor: 'الخريف',
      reportType: 'تسرب عداد',
      location: 'حائل',
      workOrder: '15027062030001',
      operationDate: '15-12-2026',
      operationStartTime: '08:00',
      whatsappReceivedTime: '08:02',
      assignmentDate: '15-12-2026',
      assignmentTime: '08:05',
      reportIssue: '',
      assignmentDelayMinutes: 5,
      assignmentIssue: '',
      monthYear: '12-2026',
      beforeImageDataUrl: '',
      afterImageDataUrl: '',
      operatorName: 'أحمد الميداني',
      operatorPhone: '0551234567',
      updatedAt: '2026-12-15T08:05:00.000Z',
    },
  ];

  let outboxFlushed = false;
  let uiReset = false;

  const resumeRes = await executeAndroidResumeSyncCycle({
    reason: 'app_resumed',
    isOnline: true,
    hasPendingOutbox: true,
    settings: DEFAULT_ANDROID_BACKGROUND_SETTINGS,
    state: createInitialAndroidBackgroundRuntimeState(),
    operatorName: 'أحمد الميداني',
    operatorPhone: '٠٥٥١٢٣٤٥٦٧',
    flushOutbox: async () => {
      const batch = await runOrderedOutboxFlush(
        [
          {
            name: 'realtimeSync',
            run: async () => {
              outboxFlushed = true;
              return true;
            },
          },
        ],
        { isOnline: () => true }
      );
      return !batch.skippedOffline && batch.failedSteps.length === 0;
    },
    pullAccountDelta: async ({ accountKey }) => {
      assert.ok(accountKey.includes('966551234567'));
      // Remote returns a duplicate of loc-1 with different ID + missing image enriched, plus 1 new record
      const remote = [
        {
          ...localReports[0],
          id: 'remote-dup-id',
          beforeImageDataUrl: imgData,
        },
        {
          ...localReports[0],
          id: 'remote-new-2',
          workOrder: '15027062030002',
          location: 'الشنان',
        },
      ];
      const mergedRes = mergeRestoredReportsSafely(localReports, remote, [], {
        operatorName: 'أحمد الميداني',
        operatorPhone: '0551234567',
      });
      localReports = mergedRes.merged;
      return {
        ok: true,
        addedCount: mergedRes.addedCount,
        updatedCount: mergedRes.updatedCount,
      };
    },
    onGuaranteeUiReset: () => {
      uiReset = true;
    },
  });

  assert.equal(resumeRes.executed, true);
  assert.equal(outboxFlushed, true);
  assert.equal(uiReset, true);
  assert.equal(resumeRes.addedCount, 1);
  assert.equal(resumeRes.updatedCount, 1);
  assert.equal(localReports.length, 2);
  assert.equal(localReports[0].beforeImageDataUrl, imgData);
  assert.equal(resumeRes.nextState.status, 'synced');
  assert.equal(resumeRes.nextState.isRunning, false);

  // Verify failure triggers exponential backoff cleanly without throwing or leaving isRunning true
  const failedOutcome = await executeAndroidResumeSyncCycle({
    reason: 'network_restored',
    isOnline: true,
    hasPendingOutbox: true,
    settings: DEFAULT_ANDROID_BACKGROUND_SETTINGS,
    state: resumeRes.nextState,
    operatorName: 'أحمد الميداني',
    operatorPhone: '0551234567',
    flushOutbox: async () => false,
    onGuaranteeUiReset: () => {
      uiReset = true;
    },
  });
  assert.equal(failedOutcome.executed, true);
  assert.equal(failedOutcome.nextState.status, 'backoff_waiting');
  assert.equal(failedOutcome.nextState.consecutiveFailures, 1);
  assert.equal(failedOutcome.nextState.isRunning, false);
  assert.equal(getOutboxStatusSnapshot({ isOnline: true }).isSyncing, false);
});
