import test from 'node:test';
import assert from 'node:assert/strict';
import {
  PRIMARY_CLOUD_BACKEND,
  clearSyncDiagnostics,
  detectClientRuntimeKind,
  formatSyncDiagnosticSummary,
  getJsonFromBackendEndpoints,
  getLastSyncDiagnostic,
  getNetworkQualitySnapshot,
  getOriginBackoffState,
  isWrapperGatewayHost,
  mergeRestoredReportsSafely,
  postJsonToBackendEndpoints,
  resetAdaptiveNetworkBackoff,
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

test('Capacitor & Electron exclude 127.0.0.1 / relative /api paths and route posts/chat/restore/updates/composio/email to PRIMARY_CLOUD_BACKEND', () => {
  const prevWindow = (globalThis as { window?: unknown }).window;
  const prevStorage = (globalThis as { localStorage?: unknown }).localStorage;

  const store = new Map<string, string>();
  const mockLocalStorage = {
    getItem: (k: string) => store.get(k) ?? null,
    setItem: (k: string, v: string) => store.set(k, String(v)),
    removeItem: (k: string) => store.delete(k),
  };

  try {
    assert.equal(
      PRIMARY_CLOUD_BACKEND,
      'https://service-99999999999999999-171805764837.asia-southeast1.run.app'
    );

    (globalThis as { localStorage?: unknown }).localStorage = mockLocalStorage;
    (globalThis as { window?: unknown }).window = {
      location: { protocol: 'https:', host: 'localhost', hostname: 'localhost', port: '' },
      Capacitor: { isNativePlatform: () => true },
    };

    const paths = [
      '/api/posts?limit=20',
      '/api/chat/threads?deviceId=dev1',
      '/api/workspace/restore',
      '/api/send-email-summary',
      '/api/github-updates?current=2.0.21',
      '/api/python-files',
      '/api/composio/status',
    ];

    for (const p of paths) {
      const eps = resolveApiEndpoints(p);
      assert.ok(eps.length > 0, `Expected endpoints for ${p}`);
      assert.equal(eps[0], `${PRIMARY_CLOUD_BACKEND}${p}`);
      assert.equal(
        eps.some((u) => u.startsWith('/api/')),
        false,
        `Relative /api path must not appear on Capacitor for ${p}`
      );
      assert.equal(
        eps.some((u) => u.includes('127.0.0.1') || u.startsWith('http://')),
        false,
        `Cleartext or 127.0.0.1 URL must not appear on Capacitor for ${p}`
      );
    }

    // Electron runtime also never falls back to http://127.0.0.1:3000
    (globalThis as { window?: unknown }).window = {
      location: { protocol: 'file:', host: '', hostname: '', port: '' },
      electronPlatform: { isElectron: true },
    };
    const electronEps = resolveApiEndpoints('/api/posts?limit=20');
    assert.equal(electronEps[0], `${PRIMARY_CLOUD_BACKEND}/api/posts?limit=20`);
    assert.equal(
      electronEps.some((u) => u.includes('127.0.0.1')),
      false
    );
  } finally {
    resetBackendClientStateForTests();
    if (prevWindow === undefined) delete (globalThis as { window?: unknown }).window;
    else (globalThis as { window?: unknown }).window = prevWindow;
    if (prevStorage === undefined) delete (globalThis as { localStorage?: unknown }).localStorage;
    else (globalThis as { localStorage?: unknown }).localStorage = prevStorage;
  }
});

test('Capacitor native CapacitorHttp plugin handles JSON success and blocks __cookie_check.html 302 redirects cleanly', async () => {
  const prevWindow = (globalThis as { window?: unknown }).window;
  const calledUrls: string[] = [];

  try {
    resetBackendClientStateForTests();
    clearSyncDiagnostics();

    let callIndex = 0;
    (globalThis as { window?: unknown }).window = {
      location: { protocol: 'https:', host: 'localhost', hostname: 'localhost', port: '' },
      Capacitor: {
        isNativePlatform: () => true,
        Plugins: {
          CapacitorHttp: {
            request: async (opts: { url: string; method: string }) => {
              callIndex += 1;
              calledUrls.push(opts.url);
              if (callIndex === 1) {
                return {
                  status: 302,
                  headers: { Location: '/__cookie_check.html' },
                  data: '',
                };
              }
              return {
                status: 200,
                headers: { 'Content-Type': 'application/json' },
                data: { ok: true, threads: [] },
              };
            },
          },
        },
      },
    };

    const outcome = await postJsonToBackendEndpoints('/api/social/posts', { text: 'cap-http' });
    assert.equal(outcome.ok, true);
    assert.equal(calledUrls.length, 2);
    assert.equal(calledUrls[0], `${PRIMARY_CLOUD_BACKEND}/api/social/posts`);
  } finally {
    resetBackendClientStateForTests();
    if (prevWindow === undefined) delete (globalThis as { window?: unknown }).window;
    else (globalThis as { window?: unknown }).window = prevWindow;
  }
});

test('ai.studio wrapper gateway skips auth-redirected same-origin and 127.0.0.1, routes directly to PRIMARY_CLOUD_BACKEND', () => {
  const prevWindow = (globalThis as { window?: unknown }).window;
  const prevStorage = (globalThis as { localStorage?: unknown }).localStorage;
  try {
    resetBackendClientStateForTests();
    assert.equal(isWrapperGatewayHost('service-99999999999999999.ai.studio'), true);
    assert.equal(isWrapperGatewayHost('service-99999999999999999-171805764837.asia-southeast1.run.app'), false);

    const store = new Map<string, string>([
      ['balaghat_custom_backend_url', 'http://127.0.0.1:3000'],
    ]);
    (globalThis as { localStorage?: unknown }).localStorage = {
      getItem: (k: string) => store.get(k) ?? null,
      setItem: (k: string, v: string) => store.set(k, String(v)),
      removeItem: (k: string) => store.delete(k),
    };
    (globalThis as { window?: unknown }).window = {
      location: {
        protocol: 'https:',
        host: 'service-99999999999999999.ai.studio',
        hostname: 'service-99999999999999999.ai.studio',
        port: '',
      },
    };

    const eps = resolveApiEndpoints('/api/chat/threads');
    assert.equal(eps[0], `${PRIMARY_CLOUD_BACKEND}/api/chat/threads`);
    assert.equal(eps.some((u) => u.startsWith('/api/')), false);
    assert.equal(eps.some((u) => u.includes('127.0.0.1')), false);
  } finally {
    resetBackendClientStateForTests();
    if (prevWindow === undefined) delete (globalThis as { window?: unknown }).window;
    else (globalThis as { window?: unknown }).window = prevWindow;
    if (prevStorage === undefined) delete (globalThis as { localStorage?: unknown }).localStorage;
    else (globalThis as { localStorage?: unknown }).localStorage = prevStorage;
  }
});

test('getJsonFromBackendEndpoints deduplicates identical concurrent GET calls and tracks adaptive backoff on 5xx errors', async () => {
  const prevWindow = (globalThis as { window?: unknown }).window;
  const prevFetch = globalThis.fetch;
  let fetchCount = 0;

  try {
    resetBackendClientStateForTests();
    (globalThis as { window?: unknown }).window = {
      location: { protocol: 'https:', host: 'service-99999999999999999.ai.studio', hostname: 'service-99999999999999999.ai.studio', port: '' },
    };

    globalThis.fetch = (async () => {
      fetchCount += 1;
      await new Promise((r) => setTimeout(r, 15));
      if (fetchCount === 1) {
        return new Response(JSON.stringify({ ok: false, error: 'upstream_busy' }), {
          status: 503,
          headers: { 'Content-Type': 'application/json' },
        });
      }
      return new Response(JSON.stringify({ ok: true, threads: [{ peerKey: 'p1' }] }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      });
    }) as typeof fetch;

    const [r1, r2] = await Promise.all([
      getJsonFromBackendEndpoints('/api/chat/threads'),
      getJsonFromBackendEndpoints('/api/chat/threads'),
    ]);
    assert.equal(r1.ok, true);
    assert.equal(r2.ok, true);
    assert.equal(fetchCount, 2); // 1 fail on primary + 1 success on shared, shared by both concurrent callers
    assert.equal(getOriginBackoffState(PRIMARY_CLOUD_BACKEND).inCooldown, true);

    resetAdaptiveNetworkBackoff();
    assert.equal(getOriginBackoffState(PRIMARY_CLOUD_BACKEND).inCooldown, false);
  } finally {
    globalThis.fetch = prevFetch;
    resetBackendClientStateForTests();
    if (prevWindow === undefined) delete (globalThis as { window?: unknown }).window;
    else (globalThis as { window?: unknown }).window = prevWindow;
  }
});

test('getNetworkQualitySnapshot detects weak 2g/3g/saveData connections to defer heavy images and increase poll interval', () => {
  const prevNavigator = (globalThis as { navigator?: unknown }).navigator;
  try {
    Object.defineProperty(globalThis, 'navigator', {
      configurable: true,
      value: {
        onLine: true,
        connection: { effectiveType: '2g', saveData: true, rtt: 950, downlink: 0.4 },
      },
    });
    const weak = getNetworkQualitySnapshot();
    assert.equal(weak.isWeakNetwork, true);
    assert.equal(weak.shouldDeferHeavyImages, true);
    assert.ok(weak.recommendedPollIntervalMs >= 20_000);
    assert.ok(weak.recommendedTimeoutMs >= 15_000);
  } finally {
    Object.defineProperty(globalThis, 'navigator', {
      configurable: true,
      value: prevNavigator,
    });
  }
});

