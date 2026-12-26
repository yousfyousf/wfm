import test from 'node:test';
import assert from 'node:assert/strict';
import {
  PRIMARY_CLOUD_BACKEND,
  areAllBackendEndpointsCoolingDown,
  clearSyncDiagnostics,
  detectClientRuntimeKind,
  ensureOperatorSessionToken,
  formatSyncDiagnosticSummary,
  hasCachedOperatorToken,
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
  saveOperatorSessionToken,
  setDirtyWorkspaceSnapshot,
  syncUserWorkspaceSnapshot,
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


test('when every backend is unreachable, retries collapse to a single probe endpoint during cooldown', async () => {
  const prevWindow = (globalThis as { window?: unknown }).window;
  const prevFetch = globalThis.fetch;
  let fetchCount = 0;

  try {
    resetBackendClientStateForTests();
    (globalThis as { window?: unknown }).window = {
      location: { protocol: 'https:', host: 'localhost', hostname: 'localhost', port: '' },
      Capacitor: { isNativePlatform: () => true },
    };
    globalThis.fetch = (async () => {
      fetchCount += 1;
      throw new TypeError('Failed to fetch');
    }) as typeof fetch;

    const allEndpoints = resolveApiEndpoints('/api/posts');
    assert.ok(allEndpoints.length >= 4, `expected multiple cloud endpoints, got ${allEndpoints.length}`);
    assert.equal(areAllBackendEndpointsCoolingDown(), false);

    // First attempt tries each origin once (fallback discovery intact).
    const first = await postJsonToBackendEndpoints('/api/posts', { text: 'x' });
    assert.equal(first.ok, false);
    assert.equal(first.retriable, true);
    assert.equal(fetchCount, allEndpoints.length);

    // Every origin is now in adaptive-backoff cooldown: background pollers
    // can skip ticks, and a repeated request probes only one endpoint
    // instead of firing one doomed fetch per backend origin.
    assert.equal(areAllBackendEndpointsCoolingDown(), true);
    assert.equal(resolveApiEndpoints('/api/posts').length, 1);

    const second = await postJsonToBackendEndpoints('/api/posts', { text: 'x' });
    assert.equal(second.ok, false);
    assert.equal(fetchCount, allEndpoints.length + 1);

    // 'online' recovery path: resetting backoff restores the full list.
    resetAdaptiveNetworkBackoff();
    assert.equal(areAllBackendEndpointsCoolingDown(), false);
    assert.equal(resolveApiEndpoints('/api/posts').length, allEndpoints.length);
  } finally {
    globalThis.fetch = prevFetch;
    resetBackendClientStateForTests();
    if (prevWindow === undefined) delete (globalThis as { window?: unknown }).window;
    else (globalThis as { window?: unknown }).window = prevWindow;
  }
});

test('a cooling origin is skipped while a ready origin remains', async () => {
  const prevWindow = (globalThis as { window?: unknown }).window;
  const prevFetch = globalThis.fetch;
  const attempted: string[] = [];

  try {
    resetBackendClientStateForTests();
    (globalThis as { window?: unknown }).window = {
      location: { protocol: 'https:', host: 'localhost', hostname: 'localhost', port: '' },
      Capacitor: { isNativePlatform: () => true },
    };
    globalThis.fetch = (async (input: unknown) => {
      const url = String(input);
      attempted.push(url);
      if (url.startsWith(PRIMARY_CLOUD_BACKEND)) {
        return new Response(JSON.stringify({ ok: false, error: 'upstream_busy' }), {
          status: 503,
          headers: { 'Content-Type': 'application/json' },
        });
      }
      return new Response(JSON.stringify({ ok: true }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      });
    }) as typeof fetch;

    const first = await postJsonToBackendEndpoints('/api/posts', { text: 'x' });
    assert.equal(first.ok, true);
    assert.equal(getOriginBackoffState(PRIMARY_CLOUD_BACKEND).inCooldown, true);

    // Next request must not waste an attempt on the cooling primary.
    attempted.length = 0;
    const second = await postJsonToBackendEndpoints('/api/posts', { text: 'y' });
    assert.equal(second.ok, true);
    assert.equal(attempted.length, 1);
    assert.ok(!attempted[0].startsWith(PRIMARY_CLOUD_BACKEND));
    assert.equal(areAllBackendEndpointsCoolingDown(), false);
  } finally {
    globalThis.fetch = prevFetch;
    resetBackendClientStateForTests();
    if (prevWindow === undefined) delete (globalThis as { window?: unknown }).window;
    else (globalThis as { window?: unknown }).window = prevWindow;
  }
});

test('a reachable probe response (404) falls through to cooldown-skipped origins', async () => {
  const prevWindow = (globalThis as { window?: unknown }).window;
  const prevFetch = globalThis.fetch;
  let phase: 'down' | 'partial' = 'down';
  let fetchCount = 0;

  try {
    resetBackendClientStateForTests();
    (globalThis as { window?: unknown }).window = {
      location: { protocol: 'https:', host: 'localhost', hostname: 'localhost', port: '' },
      Capacitor: { isNativePlatform: () => true },
    };
    globalThis.fetch = (async (input: unknown) => {
      fetchCount += 1;
      const url = String(input);
      if (phase === 'down') {
        return new Response('Server Error', { status: 500 });
      }
      if (url.startsWith(PRIMARY_CLOUD_BACKEND)) {
        return new Response('Not found', { status: 404 });
      }
      return new Response(JSON.stringify({ ok: true, latestVersion: '2.0.21' }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      });
    }) as typeof fetch;

    // All origins 500 -> all enter cooldown.
    const down = await getJsonFromBackendEndpoints('/api/github-updates');
    assert.equal(down.ok, false);
    assert.equal(areAllBackendEndpointsCoolingDown(), true);
    const afterDown = fetchCount;

    // Probe answers 404 (reachable, route missing there): the request must
    // still reach the next origin instead of failing on the probe alone.
    phase = 'partial';
    const recovered = await getJsonFromBackendEndpoints('/api/github-updates');
    assert.equal(recovered.ok, true);
    assert.equal(fetchCount - afterDown, 2); // probe 404 + next origin success
  } finally {
    globalThis.fetch = prevFetch;
    resetBackendClientStateForTests();
    if (prevWindow === undefined) delete (globalThis as { window?: unknown }).window;
    else (globalThis as { window?: unknown }).window = prevWindow;
  }
});

test('stale silent session refresh never clears a token saved by a login that completed mid-flight', async () => {
  const prevWindow = (globalThis as { window?: unknown }).window;
  const prevStorage = (globalThis as { localStorage?: unknown }).localStorage;
  const prevFetch = globalThis.fetch;
  const store = new Map<string, string>([
    ['balaghat_device_id_v2', 'dev-qa-race-1'],
    [
      'balaghat_operator_profile_v1',
      JSON.stringify({ name: 'QA', phone: '0500000011', hasCompletedOnboarding: true }),
    ],
  ]);
  const mockLocalStorage = {
    getItem: (k: string) => store.get(k) ?? null,
    setItem: (k: string, v: string) => store.set(k, String(v)),
    removeItem: (k: string) => store.delete(k),
  };
  try {
    resetBackendClientStateForTests();
    (globalThis as { localStorage?: unknown }).localStorage = mockLocalStorage;
    (globalThis as { window?: unknown }).window = {
      location: { protocol: 'http:', host: '127.0.0.1:3199', hostname: '127.0.0.1', port: '3199' },
      localStorage: mockLocalStorage,
      sessionStorage: mockLocalStorage,
      addEventListener: () => undefined,
    };
    // Silent refresh started before login: server verdict (about the
    // pre-login, unbound state) arrives after the login saved its token.
    globalThis.fetch = (async () => {
      await new Promise((r) => setTimeout(r, 60));
      return new Response(
        JSON.stringify({ ok: false, code: 'password_required', error: 'يلزم إدخال كلمة السر' }),
        { status: 401, headers: { 'Content-Type': 'application/json' } }
      );
    }) as typeof fetch;

    const refresh = ensureOperatorSessionToken({ operatorName: 'QA', operatorPhone: '0500000011' });
    await new Promise((r) => setTimeout(r, 15));
    saveOperatorSessionToken({
      token: 'op1.fresh-login-token',
      deviceId: 'dev-qa-race-1',
      operatorPhone: '0500000011',
    });

    assert.equal(await refresh, 'op1.fresh-login-token');
    assert.equal(hasCachedOperatorToken(), true);
  } finally {
    globalThis.fetch = prevFetch;
    resetBackendClientStateForTests();
    if (prevWindow === undefined) delete (globalThis as { window?: unknown }).window;
    else (globalThis as { window?: unknown }).window = prevWindow;
    if (prevStorage === undefined) delete (globalThis as { localStorage?: unknown }).localStorage;
    else (globalThis as { localStorage?: unknown }).localStorage = prevStorage;
  }
});

// Regression (fix/sync-restore-full-audit, 2026-12-26): a definitive
// approval_required verdict puts silent refreshes in a 5-minute cooldown that
// used to also block every manual action ("Sync now", profile save). Two
// rules now hold: manual actions may break the cooldown (bypassCooldown),
// while background loops stay blocked; and a successful login save lifts the
// cooldown entirely.
test('post-403 cooldown blocks background refreshes but manual bypass and a login save recover', async () => {
  const prevWindow = (globalThis as { window?: unknown }).window;
  const prevStorage = (globalThis as { localStorage?: unknown }).localStorage;
  const prevFetch = globalThis.fetch;
  const store = new Map<string, string>([
    ['balaghat_device_id_v2', 'dev-qa-cooldown-1'],
    [
      'balaghat_operator_profile_v1',
      JSON.stringify({ name: 'QA', phone: '0500000011', hasCompletedOnboarding: true }),
    ],
  ]);
  const mockLocalStorage = {
    getItem: (k: string) => store.get(k) ?? null,
    setItem: (k: string, v: string) => void store.set(k, String(v)),
    removeItem: (k: string) => void store.delete(k),
  };
  let sessionCalls = 0;
  let sessionStatus: 200 | 403 = 403;
  try {
    resetBackendClientStateForTests();
    setDirtyWorkspaceSnapshot(false);
    (globalThis as { localStorage?: unknown }).localStorage = mockLocalStorage;
    (globalThis as { window?: unknown }).window = {
      location: { protocol: 'http:', host: '127.0.0.1:3200', hostname: '127.0.0.1', port: '3200' },
      localStorage: mockLocalStorage,
      sessionStorage: mockLocalStorage,
      addEventListener: () => undefined,
    };
    globalThis.fetch = (async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url.includes('/api/operator/session')) {
        sessionCalls += 1;
        if (sessionStatus === 200) {
          return new Response(
            JSON.stringify({ ok: true, operatorToken: 'op1.cooldown-lifted' }),
            { status: 200, headers: { 'Content-Type': 'application/json' } }
          );
        }
        return new Response(
          JSON.stringify({ ok: false, code: 'approval_required', error: 'بانتظار موافقة المالك' }),
          { status: 403, headers: { 'Content-Type': 'application/json' } }
        );
      }
      return new Response('{}', { status: 404, headers: { 'Content-Type': 'application/json' } });
    }) as typeof fetch;

    // 1) A definitive verdict sets the 5-minute cooldown.
    const denied = await ensureOperatorSessionToken({
      forceRefresh: true,
      operatorName: 'QA',
      operatorPhone: '0500000011',
    });
    assert.equal(denied, null);
    assert.equal(sessionCalls, 1);

    // 2) Background refreshes stay blocked: no network call at all.
    const background = await ensureOperatorSessionToken({
      forceRefresh: true,
      operatorName: 'QA',
      operatorPhone: '0500000011',
    });
    assert.equal(background, null);
    assert.equal(sessionCalls, 1, 'background loop must not break the cooldown');

    // 3) A manual action may bypass the cooldown and re-prove the session.
    sessionStatus = 200;
    const manual = await ensureOperatorSessionToken({
      forceRefresh: true,
      bypassCooldown: true,
      operatorName: 'QA',
      operatorPhone: '0500000011',
    });
    assert.equal(manual, 'op1.cooldown-lifted');
    assert.equal(sessionCalls, 2, 'manual bypass must reach the session endpoint');

    // 4) A login save lifts the cooldown for everyone, including loops.
    saveOperatorSessionToken({
      token: 'op1.login-token',
      deviceId: 'dev-qa-cooldown-1',
      operatorPhone: '0500000011',
    });
    const afterLogin = await ensureOperatorSessionToken({
      forceRefresh: true,
      operatorName: 'QA',
      operatorPhone: '0500000011',
    });
    assert.equal(afterLogin, 'op1.cooldown-lifted');
    assert.equal(sessionCalls, 3, 'post-login refresh must run without bypass');
  } finally {
    globalThis.fetch = prevFetch;
    resetBackendClientStateForTests();
    if (prevWindow === undefined) delete (globalThis as { window?: unknown }).window;
    else (globalThis as { window?: unknown }).window = prevWindow;
    if (prevStorage === undefined) delete (globalThis as { localStorage?: unknown }).localStorage;
    else (globalThis as { localStorage?: unknown }).localStorage = prevStorage;
  }
});

// Regression (fix/sync-restore-full-audit, 2026-12-26): with no session token
// available the snapshot POST used to fire unauthenticated on every poll
// tick and 401 silently. The client now keeps the snapshot dirty and skips
// the request, surfacing the real gate reason instead.
test('syncUserWorkspaceSnapshot without a session skips the snapshot POST and keeps the snapshot dirty', async () => {
  const prevWindow = (globalThis as { window?: unknown }).window;
  const prevStorage = (globalThis as { localStorage?: unknown }).localStorage;
  const prevFetch = globalThis.fetch;
  const store = new Map<string, string>([
    ['balaghat_device_id_v2', 'dev-qa-snapshot-1'],
    [
      'balaghat_operator_profile_v1',
      JSON.stringify({ name: 'QA', phone: '0500000011', hasCompletedOnboarding: true }),
    ],
  ]);
  const mockLocalStorage = {
    getItem: (k: string) => store.get(k) ?? null,
    setItem: (k: string, v: string) => void store.set(k, String(v)),
    removeItem: (k: string) => void store.delete(k),
  };
  let snapshotPosts = 0;
  try {
    resetBackendClientStateForTests();
    setDirtyWorkspaceSnapshot(false);
    (globalThis as { localStorage?: unknown }).localStorage = mockLocalStorage;
    (globalThis as { window?: unknown }).window = {
      location: { protocol: 'http:', host: '127.0.0.1:3201', hostname: '127.0.0.1', port: '3201' },
      localStorage: mockLocalStorage,
      sessionStorage: mockLocalStorage,
      addEventListener: () => undefined,
      removeEventListener: () => undefined,
      dispatchEvent: () => true,
    };
    globalThis.fetch = (async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url.includes('/api/telemetry/snapshot')) {
        snapshotPosts += 1;
        return new Response(
          JSON.stringify({ ok: true }),
          { status: 200, headers: { 'Content-Type': 'application/json' } }
        );
      }
      if (url.includes('/api/operator/session')) {
        return new Response(
          JSON.stringify({ ok: false, code: 'approval_required', error: 'بانتظار موافقة المالك' }),
          { status: 403, headers: { 'Content-Type': 'application/json' } }
        );
      }
      return new Response('{}', { status: 404, headers: { 'Content-Type': 'application/json' } });
    }) as typeof fetch;

    const ok = await syncUserWorkspaceSnapshot({
      operatorName: 'QA',
      operatorPhone: '0500000011',
      reports: [],
      bypassSessionCooldown: true,
    });
    assert.equal(ok, false, 'the snapshot cannot be synced without a session');
    assert.equal(snapshotPosts, 0, 'no unauthenticated snapshot POST may be fired');
  } finally {
    globalThis.fetch = prevFetch;
    resetBackendClientStateForTests();
    if (prevWindow === undefined) delete (globalThis as { window?: unknown }).window;
    else (globalThis as { window?: unknown }).window = prevWindow;
    if (prevStorage === undefined) delete (globalThis as { localStorage?: unknown }).localStorage;
    else (globalThis as { localStorage?: unknown }).localStorage = prevStorage;
  }
});
