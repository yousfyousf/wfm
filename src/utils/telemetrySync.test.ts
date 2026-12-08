import test from 'node:test';
import assert from 'node:assert/strict';
import {
  PRIMARY_CLOUD_BACKEND,
  clearSyncDiagnostics,
  detectClientRuntimeKind,
  formatSyncDiagnosticSummary,
  getLastSyncDiagnostic,
  mergeRestoredReportsSafely,
  postJsonToBackendEndpoints,
  resetBackendClientStateForTests,
  resolveApiEndpoints,
} from './telemetrySync';

test('Electron file:// runtime routes requests through backendRequest IPC bridge without failing on origin:null CORS', async () => {
  const prevWindow = (globalThis as { window?: unknown }).window;
  let ipcCalledWithUrl = '';

  try {
    resetBackendClientStateForTests();
    clearSyncDiagnostics();
    (globalThis as { window?: unknown }).window = {
      location: { protocol: 'file:', host: '', hostname: '', port: '' },
      electronPlatform: {
        isElectron: true,
        backendRequest: async (payload: { url: string; method: string }) => {
          ipcCalledWithUrl = payload.url;
          return {
            ok: true,
            status: 200,
            text: JSON.stringify({ ok: true, id: 'post-via-electron' }),
            contentType: 'application/json',
          };
        },
      },
    };

    assert.equal(detectClientRuntimeKind(), 'electron');
    const eps = resolveApiEndpoints('/api/social/posts');
    assert.equal(eps[0], `${PRIMARY_CLOUD_BACKEND}/api/social/posts`);

    const outcome = await postJsonToBackendEndpoints('/api/social/posts', { text: 'hello' });
    assert.equal(outcome.ok, true);
    assert.equal(ipcCalledWithUrl, `${PRIMARY_CLOUD_BACKEND}/api/social/posts`);
    const lastDiag = getLastSyncDiagnostic();
    assert.ok(lastDiag);
    assert.equal(lastDiag.runtime, 'electron');
    assert.equal(lastDiag.ok, true);
  } finally {
    resetBackendClientStateForTests();
    if (prevWindow === undefined) {
      delete (globalThis as { window?: unknown }).window;
    } else {
      (globalThis as { window?: unknown }).window = prevWindow;
    }
  }
});

test('treats HTML auth gateway / opaque cross-origin redirect as auth_redirect_blocked and falls back to working endpoint with [SyncDiag]', async () => {
  const prevWindow = (globalThis as { window?: unknown }).window;
  const prevFetch = globalThis.fetch;

  try {
    resetBackendClientStateForTests();
    clearSyncDiagnostics();
    (globalThis as { window?: unknown }).window = {
      location: { protocol: 'https:', host: 'localhost', hostname: 'localhost', port: '' },
      Capacitor: { isNativePlatform: () => true },
    };

    assert.equal(detectClientRuntimeKind(), 'capacitor');

    let attempt = 0;
    globalThis.fetch = (async () => {
      attempt += 1;
      if (attempt === 1) {
        return new Response('<!DOCTYPE html><html><title>Sign in</title></html>', {
          status: 200,
          headers: { 'Content-Type': 'text/html' },
        });
      }
      return new Response(JSON.stringify({ ok: true, synced: true }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      });
    }) as typeof fetch;

    const outcome = await postJsonToBackendEndpoints('/api/social/posts', { text: 'from-apk' });
    assert.equal(outcome.ok, true);
    assert.equal(attempt, 2);

    const summary = formatSyncDiagnosticSummary();
    assert.ok(summary.includes('[capacitor]'));
    assert.ok(summary.includes('/api/social/posts'));
  } finally {
    globalThis.fetch = prevFetch;
    resetBackendClientStateForTests();
    if (prevWindow === undefined) {
      delete (globalThis as { window?: unknown }).window;
    } else {
      (globalThis as { window?: unknown }).window = prevWindow;
    }
  }
});

test('mergeRestoredReportsSafely deduplicates across different IDs cleanly and indicates hasChanges accurately', () => {
  const local = [
    {
      id: 'local-1',
      contractor: 'الخريف',
      reportType: 'تسرب',
      location: 'حائل',
      workOrder: '15027062019999',
      operationDate: '12-12-2026',
      operationStartTime: '08:00',
      assignmentDate: '12-12-2026',
      assignmentTime: '08:10',
      assignmentDelayMinutes: 10,
      monthYear: '12-2026',
      createdAt: '2026-12-12T08:10:00.000Z',
    },
  ];
  const remoteDup = [{ ...local[0], id: 'cloud-55' }];
  const res = mergeRestoredReportsSafely(local, remoteDup, [], {
    operatorName: 'يوسف',
    operatorPhone: '0551234567',
  });
  assert.equal(res.hasChanges, false);
  assert.equal(res.skippedDuplicatesCount, 1);
  assert.equal(res.merged.length, 1);
});
