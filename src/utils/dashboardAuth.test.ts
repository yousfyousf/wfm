import test from 'node:test';
import assert from 'node:assert/strict';
import {
  DASHBOARD_SESSION_STORAGE_KEY,
  LEGACY_DASHBOARD_SESSION_KEY,
  canSafelyMutateBrowserPath,
  checkDashboardServerSession,
  clearDashboardSessionStorage,
  isDashboardPathRequested,
  isDashboardSessionExpired,
  isStrictSixDigitOtpInput,
  isValidEmailAddress,
  loadPersistedDashboardSession,
  logoutDashboardServerSession,
  requestDashboardOtpCode,
  resolveEffectiveAccessRole,
  savePersistedDashboardSession,
  syncDashboardLocationBar,
  verifyDashboardOtpCode,
} from './dashboardAuth';
import { resetBackendClientStateForTests } from './telemetrySync';

function createMemoryStorage() {
  const map = new Map<string, string>();
  return {
    getItem(key: string) {
      return map.has(key) ? map.get(key)! : null;
    },
    setItem(key: string, val: string) {
      map.set(key, String(val));
    },
    removeItem(key: string) {
      map.delete(key);
    },
    clear() {
      map.clear();
    },
  };
}

test('strict role separation: operator registration never grants owner_admin without server-verified dashboard auth', () => {
  assert.equal(
    resolveEffectiveAccessRole({
      isDashboardAuthenticated: false,
      operatorName: 'يوسف أحمد',
      operatorPhone: '0551234567',
    }),
    'operator'
  );
  assert.equal(
    resolveEffectiveAccessRole({
      isDashboardAuthenticated: false,
      operatorName: '',
      operatorPhone: '',
    }),
    'guest'
  );
  assert.equal(
    resolveEffectiveAccessRole({
      isDashboardAuthenticated: true,
      operatorName: 'أي مشغل',
      operatorPhone: '0500000000',
    }),
    'owner_admin'
  );
});

test('validates email format, OTP digits, and session expiration accurately', () => {
  assert.equal(isValidEmailAddress('youssef.i.ahmed.dev@gmail.com'), true);
  assert.equal(isValidEmailAddress('not-an-email'), false);
  assert.equal(isValidEmailAddress(''), false);

  assert.equal(isStrictSixDigitOtpInput('123456'), true);
  assert.equal(isStrictSixDigitOtpInput('12345'), false);
  assert.equal(isStrictSixDigitOtpInput('12ab56'), false);

  const past = new Date(Date.now() - 60_000).toISOString();
  const future = new Date(Date.now() + 600_000).toISOString();
  assert.equal(isDashboardSessionExpired({ stayDays: 7, isContinuous: false, expiresAt: past }), true);
  assert.equal(isDashboardSessionExpired({ stayDays: 7, isContinuous: false, expiresAt: future }), false);
  assert.equal(isDashboardSessionExpired({ stayDays: 0, isContinuous: true, expiresAt: past }), false);
});

test('persists verified dashboard session without storing passwords or OTPs and clears cleanly on logout', async () => {
  const prevWindow = (globalThis as { window?: unknown }).window;
  const prevFetch = globalThis.fetch;
  const localStorage = createMemoryStorage();
  const sessionStorage = createMemoryStorage();

  try {
    resetBackendClientStateForTests();
    localStorage.setItem(LEGACY_DASHBOARD_SESSION_KEY, 'stale-v1');
    const dispatched: Array<{ authenticated?: boolean; reason?: string }> = [];

    (globalThis as { window?: unknown }).window = {
      location: {
        protocol: 'https:',
        host: 'example.run.app',
        hostname: 'example.run.app',
        pathname: '/',
        hash: '',
        search: '',
        href: 'https://example.run.app/',
      },
      localStorage,
      sessionStorage,
      dispatchEvent: (ev: CustomEvent) => {
        dispatched.push(ev.detail);
        return true;
      },
    };
    (globalThis as { CustomEvent?: unknown }).CustomEvent = class MockCustomEvent {
      type: string;
      detail: unknown;
      constructor(type: string, init?: { detail?: unknown }) {
        this.type = type;
        this.detail = init?.detail;
      }
    };

    // Request OTP validates invalid emails client-side before sending network traffic
    const invalidOtpReq = await requestDashboardOtpCode('bad-email');
    assert.equal(invalidOtpReq.ok, false);

    // Mock server verify-otp & logout endpoints
    let sawAuthOnLogout = '';
    let sawCsrfHeader = '';
    globalThis.fetch = (async (url: string | URL | Request, init?: RequestInit) => {
      const urlStr = String(url);
      if (urlStr.endsWith('/api/dashboard/verify-otp')) {
        return new Response(
          JSON.stringify({
            ok: true,
            email: 'youssef.i.ahmed.dev@gmail.com',
            sessionToken: 'sess_verified_token_1234567890abcdef',
            expiresAt: new Date(Date.now() + 7 * 86_400_000).toISOString(),
            isContinuous: false,
            sessionTtlDays: 7,
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } }
        );
      }
      if (urlStr.endsWith('/api/dashboard/logout')) {
        const hdrs = (init?.headers || {}) as Record<string, string>;
        sawAuthOnLogout = hdrs.Authorization || hdrs.authorization || '';
        sawCsrfHeader = hdrs['X-Requested-With'] || '';
        return new Response(JSON.stringify({ ok: true }), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        });
      }
      return new Response(JSON.stringify({ ok: true, authenticated: false }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      });
    }) as typeof fetch;

    const verifyRes = await verifyDashboardOtpCode({
      email: 'youssef.i.ahmed.dev@gmail.com',
      code: '654321',
      stayDays: 7,
    });
    assert.equal(verifyRes.ok, true);
    assert.equal(verifyRes.token, 'sess_verified_token_1234567890abcdef');

    const rawStored = localStorage.getItem(DASHBOARD_SESSION_STORAGE_KEY) || '';
    assert.ok(rawStored.includes('sess_verified_token_1234567890abcdef'));
    assert.ok(!rawStored.includes('654321')); // OTP never persisted
    assert.equal(localStorage.getItem(LEGACY_DASHBOARD_SESSION_KEY), null);

    const loaded = loadPersistedDashboardSession();
    assert.ok(loaded);
    assert.equal(loaded.token, 'sess_verified_token_1234567890abcdef');

    await logoutDashboardServerSession();
    assert.equal(loadPersistedDashboardSession(), null);
    assert.equal(sawAuthOnLogout, 'Bearer sess_verified_token_1234567890abcdef');
    assert.equal(sawCsrfHeader, 'XMLHttpRequest');
    assert.ok(dispatched.some((d) => d.authenticated === false && d.reason === 'logout'));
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

test('cross-platform navigation bar updates preserve Electron file:// & Android Capacitor asset paths cleanly', async () => {
  const prevWindow = (globalThis as { window?: unknown }).window;
  const replacedUrls: string[] = [];

  try {
    // 1) Web runtime mutates /dashboard and /
    const webWin = {
      location: {
        protocol: 'https:',
        host: 'app.run.app',
        hostname: 'app.run.app',
        pathname: '/',
        hash: '',
        search: '',
        href: 'https://app.run.app/',
      },
      history: {
        replaceState: (_s: unknown, _t: string, url: string) => replacedUrls.push(url),
      },
    };
    (globalThis as { window?: unknown }).window = webWin;
    assert.equal(canSafelyMutateBrowserPath(webWin as never), true);
    syncDashboardLocationBar(true, webWin as never);
    assert.equal(replacedUrls[replacedUrls.length - 1], '/dashboard');
    syncDashboardLocationBar(false, {
      ...webWin,
      location: { ...webWin.location, pathname: '/dashboard' },
    } as never);
    assert.equal(replacedUrls[replacedUrls.length - 1], '/');

    // 2) Electron file:// NEVER replaces pathname with '/' (only hash #dashboard)
    const electronWin = {
      location: {
        protocol: 'file:',
        host: '',
        hostname: '',
        pathname: '/C:/App/dist/index.html',
        hash: '',
        search: '',
        href: 'file:///C:/App/dist/index.html',
      },
      electronPlatform: { isElectron: true },
      history: {
        replaceState: (_s: unknown, _t: string, url: string) => replacedUrls.push(url),
      },
    };
    (globalThis as { window?: unknown }).window = electronWin;
    assert.equal(canSafelyMutateBrowserPath(electronWin as never), false);
    syncDashboardLocationBar(true, electronWin as never);
    assert.equal(replacedUrls[replacedUrls.length - 1], 'file:///C:/App/dist/index.html#dashboard');
    syncDashboardLocationBar(false, electronWin as never);
    assert.equal(replacedUrls[replacedUrls.length - 1], 'file:///C:/App/dist/index.html');

    // 3) Android Capacitor APK hash routing check
    const androidWin = {
      location: {
        protocol: 'https:',
        host: 'localhost',
        hostname: 'localhost',
        pathname: '/',
        hash: '#dashboard',
        search: '',
        href: 'https://localhost/#dashboard',
      },
      Capacitor: { isNativePlatform: () => true },
      history: {
        replaceState: (_s: unknown, _t: string, url: string) => replacedUrls.push(url),
      },
    };
    (globalThis as { window?: unknown }).window = androidWin;
    assert.equal(canSafelyMutateBrowserPath(androidWin as never), false);
    assert.equal(isDashboardPathRequested(androidWin as never), true);

    // Electron IPC checkDashboardServerSession verifies against backend without CORS issues
    savePersistedDashboardSession({
      token: 'sess_electron_1234567890abcdef',
      stayDays: 7,
      expiresAt: new Date(Date.now() + 86_400_000).toISOString(),
    });
    clearDashboardSessionStorage();

    (electronWin as { electronPlatform: unknown }).electronPlatform = {
      isElectron: true,
      backendRequest: async () => ({
        ok: true,
        status: 200,
        text: JSON.stringify({
          ok: true,
          authenticated: true,
          email: 'youssef.i.ahmed.dev@gmail.com',
          isContinuous: false,
          sessionTtlDays: 7,
          expiresAt: new Date(Date.now() + 86_400_000).toISOString(),
        }),
        contentType: 'application/json',
      }),
    };
    (globalThis as { window?: unknown }).window = {
      ...electronWin,
      localStorage: createMemoryStorage(),
      sessionStorage: createMemoryStorage(),
    };
    const sessCheck = await checkDashboardServerSession({
      tokenOverride: 'sess_electron_1234567890abcdef',
    });
    assert.equal(sessCheck.authenticated, true);
    assert.equal(sessCheck.email, 'youssef.i.ahmed.dev@gmail.com');
  } finally {
    resetBackendClientStateForTests();
    if (prevWindow === undefined) {
      delete (globalThis as { window?: unknown }).window;
    } else {
      (globalThis as { window?: unknown }).window = prevWindow;
    }
  }
});

test('preserves continuous and non-expired multi-day dashboard sessions on transient auth redirects or restarted backend', async () => {
  const prevWindow = (globalThis as { window?: unknown }).window;
  const prevFetch = globalThis.fetch;
  const localStorage = createMemoryStorage();
  const sessionStorage = createMemoryStorage();

  try {
    resetBackendClientStateForTests();
    (globalThis as { window?: unknown }).window = {
      location: {
        protocol: 'https:',
        host: 'ais-dev-test.run.app',
        hostname: 'ais-dev-test.run.app',
        pathname: '/dashboard',
        hash: '',
        search: '',
        href: 'https://ais-dev-test.run.app/dashboard',
      },
      localStorage,
      sessionStorage,
      dispatchEvent: () => true,
    };

    // 1) Continuous session stays open even if same-origin redirects and secondary returns authenticated:false
    savePersistedDashboardSession({
      token: 'sess_v2.continuous_token_1234567890',
      stayDays: 0,
      isContinuous: true,
      email: 'youssef.i.ahmed.dev@gmail.com',
    });

    globalThis.fetch = (async (url: string | URL | Request) => {
      const urlStr = String(url);
      if (urlStr.startsWith('/api/dashboard/session')) {
        return new Response('<!DOCTYPE html><html>__cookie_check</html>', {
          status: 200,
          headers: { 'Content-Type': 'text/html' },
        });
      }
      return new Response(JSON.stringify({ ok: true, authenticated: false }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      });
    }) as typeof fetch;

    const contCheck = await checkDashboardServerSession();
    assert.equal(contCheck.authenticated, true);
    assert.equal(contCheck.isContinuous, true);
    assert.ok(loadPersistedDashboardSession()?.token);

    // 2) Valid non-expired multi-day session is also preserved if backend returns HTTP 200 authenticated:false
    savePersistedDashboardSession({
      token: 'sess_v2.multiday_token_1234567890',
      stayDays: 7,
      isContinuous: false,
      expiresAt: new Date(Date.now() + 5 * 86_400_000).toISOString(),
      email: 'youssef.i.ahmed.dev@gmail.com',
    });

    globalThis.fetch = (async () =>
      new Response(JSON.stringify({ ok: true, authenticated: false }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      })) as typeof fetch;

    const multiDayCheck = await checkDashboardServerSession();
    assert.equal(multiDayCheck.authenticated, true);
    assert.equal(multiDayCheck.offlineOrUnreachable, true);
    assert.equal(loadPersistedDashboardSession()?.token, 'sess_v2.multiday_token_1234567890');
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
