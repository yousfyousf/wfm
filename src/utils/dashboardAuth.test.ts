import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import {
  DASHBOARD_SESSION_STORAGE_KEY,
  LEGACY_DASHBOARD_SESSION_KEY,
  canSafelyMutateBrowserPath,
  checkDashboardServerSession,
  clearDashboardSessionStorage,
  hydrateDashboardSessionVault,
  isDashboardPathRequested,
  isDashboardSessionExpired,
  isStrictSixDigitOtpInput,
  isValidEmailAddress,
  issueStaffDashboardPasswordCode,
  loadPersistedDashboardSession,
  loadOwnerCredential,
  logoutDashboardServerSession,
  loginDashboardWithPassword,
  requestDashboardOtpCode,
  resolveEffectiveAccessRole,
  resolveDashboardStaffSections,
  resolveDashboardViewKind,
  shouldRequireOwnerPasswordSetup,
  savePersistedDashboardSession,
  syncDashboardLocationBar,
  verifyDashboardOtpCode,
  completeStaffDashboardPasswordSetup,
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
      isDashboardOwner: false,
      operatorName: 'أي مشغل',
      operatorPhone: '0500000000',
    }),
    'operator'
  );
  assert.equal(
    resolveEffectiveAccessRole({ isDashboardAuthenticated: true, isDashboardOwner: true }),
    'owner_admin'
  );
  assert.equal(
    resolveEffectiveAccessRole({ isDashboardAuthenticated: true }),
    'guest',
    'authentication without an explicit owner flag must not imply owner privileges'
  );
});

test('staff sessions route to the isolated staff dashboard and never the owner dashboard', () => {
  assert.equal(resolveDashboardViewKind({ isOwnerVerified: false, isStaffVerified: true }), 'staff');
  assert.equal(resolveDashboardViewKind({ isOwnerVerified: true, isStaffVerified: false }), 'owner');
  assert.equal(resolveDashboardViewKind({ isOwnerVerified: false, isStaffVerified: false }), 'owner');
  assert.equal(resolveDashboardViewKind({ isOwnerVerified: true, isStaffVerified: true }), 'owner');

  const appSource = readFileSync(fileURLToPath(new URL('../App.tsx', import.meta.url)), 'utf8');
  const staffRouteIndex = appSource.indexOf("resolveDashboardViewKind({");
  const staffComponentIndex = appSource.indexOf('<DashboardStaffView', staffRouteIndex);
  const ownerComponentIndex = appSource.indexOf('<OwnerDashboardView', staffComponentIndex);
  assert.ok(staffRouteIndex >= 0 && staffComponentIndex > staffRouteIndex && ownerComponentIndex > staffComponentIndex);

  const staffViewSource = readFileSync(fileURLToPath(new URL('../components/DashboardStaffView.tsx', import.meta.url)), 'utf8');
  assert.match(staffViewSource, /sectionAccess\.userExport && <section/);
  assert.match(staffViewSource, /sectionAccess\.userSummaries && <section/);
  assert.match(staffViewSource, /sectionAccess\.communityPosts && <section/);
});

test('users.export alone exposes only the full-export section, not user summaries or community posts', () => {
  assert.deepEqual(resolveDashboardStaffSections(['users.export']), {
    communityPosts: false,
    userSummaries: false,
    userExport: true,
  });
  assert.deepEqual(resolveDashboardStaffSections(['users.view']), {
    communityPosts: false,
    userSummaries: true,
    userExport: false,
  });
});

test('owner password setup is required for first login or explicit recovery, never for non-owners', () => {
  assert.equal(shouldRequireOwnerPasswordSetup(true, false, false), true);
  assert.equal(shouldRequireOwnerPasswordSetup(true, true, true), true);
  assert.equal(shouldRequireOwnerPasswordSetup(true, true, false), false);
  assert.equal(shouldRequireOwnerPasswordSetup(false, false, true), false);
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

test('client password login and owner-issued staff code use separate routes without OTP login', async () => {
  const prevWindow = (globalThis as { window?: unknown }).window;
  const prevFetch = globalThis.fetch;
  const localStorage = createMemoryStorage();
  const sessionStorage = createMemoryStorage();
  const requests: Array<{ url: string; body: Record<string, unknown> }> = [];
  try {
    resetBackendClientStateForTests();
    (globalThis as { window?: unknown }).window = {
      location: { protocol: 'https:', host: 'example.test', hostname: 'example.test', pathname: '/', hash: '', search: '', href: 'https://example.test/' },
      localStorage,
      sessionStorage,
      dispatchEvent: () => true,
    };
    globalThis.fetch = (async (url: string | URL | Request, init?: RequestInit) => {
      const urlText = String(url);
      const body = JSON.parse(String(init?.body || '{}')) as Record<string, unknown>;
      requests.push({ url: urlText, body });
      const responseBody = urlText.endsWith('/api/dashboard/password-login')
        ? { ok: true, email: 'analyst@example.com', isOwner: false, sessionToken: 'staff-password-session-1234567890' }
        : { ok: true, email: 'analyst@example.com', isOwner: false, sessionToken: 'staff-setup-session-1234567890' };
      return new Response(JSON.stringify(responseBody), { status: 200, headers: { 'Content-Type': 'application/json' } });
    }) as typeof fetch;

    const login = await loginDashboardWithPassword({ email: 'analyst@example.com', password: 'Correct-Horse-Battery-47', stayDays: 7 });
    assert.equal(login.ok, true);
    assert.equal(login.isOwner, false);
    const setup = await completeStaffDashboardPasswordSetup({
      email: 'analyst@example.com',
      password: 'Another-Strong-Password-99',
      code: 'owner-issued-once',
      stayDays: 7,
    });
    assert.equal(setup.ok, true);
    assert.equal(setup.isOwner, false);
    assert.deepEqual(requests.map((request) => request.url), [
      '/api/dashboard/password-login',
      '/api/dashboard/staff/set-password',
    ]);
    assert.equal(requests[0].body.password, 'Correct-Horse-Battery-47');
    assert.equal(requests[1].body.setupToken, 'owner-issued-once');
    assert.equal(requests[1].body.password, 'Another-Strong-Password-99');
  } finally {
    globalThis.fetch = prevFetch;
    resetBackendClientStateForTests();
    if (prevWindow === undefined) delete (globalThis as { window?: unknown }).window;
    else (globalThis as { window?: unknown }).window = prevWindow;
  }
});

test('client blocks OTP for staff and blocks staff-code issuance for the owner before network calls', async () => {
  const prevFetch = globalThis.fetch;
  let networkCalls = 0;
  globalThis.fetch = (async () => {
    networkCalls += 1;
    return new Response('{}', { status: 200, headers: { 'Content-Type': 'application/json' } });
  }) as typeof fetch;
  try {
    const staffRequest = await requestDashboardOtpCode('analyst@example.com');
    const staffVerify = await verifyDashboardOtpCode({ email: 'analyst@example.com', code: '123456', stayDays: 7 });
    const ownerStaffCode = await issueStaffDashboardPasswordCode('youssef.i.ahmed.dev@gmail.com');
    assert.equal(staffRequest.ok, false);
    assert.equal(staffVerify.ok, false);
    assert.equal(ownerStaffCode.ok, false);
    assert.equal(networkCalls, 0);
  } finally {
    globalThis.fetch = prevFetch;
  }
});

test('hydrates the owner password credential from the Electron secure vault for routine password sign-in', async () => {
  const prevWindow = (globalThis as { window?: unknown }).window;
  const values = new Map<string, string>([['balaghat_owner_credential_v1', 'cred_v1.test-owner-device-credential']]);
  try {
    (globalThis as { window?: unknown }).window = {
      electronPlatform: {
        isElectron: true,
        secureStorageGet: async (key: string) => values.get(key) ?? null,
        secureStorageSet: async (key: string, value: string) => { values.set(key, value); return true; },
        secureStorageDelete: async (key: string) => values.delete(key),
      },
      localStorage: createMemoryStorage(),
      sessionStorage: createMemoryStorage(),
    };
    await hydrateDashboardSessionVault();
    assert.equal(loadOwnerCredential(), 'cred_v1.test-owner-device-credential');
  } finally {
    resetBackendClientStateForTests();
    if (prevWindow === undefined) delete (globalThis as { window?: unknown }).window;
    else (globalThis as { window?: unknown }).window = prevWindow;
  }
});

test('Dashboard login interface defaults to password and keeps email OTP in owner-only UI', () => {
  const source = readFileSync(fileURLToPath(new URL('../components/DashboardLoginModal.tsx', import.meta.url)), 'utf8');
  assert.match(source, /useState<LoginMode>\('password'\)/);
  assert.match(source, /data-testid="direct-login-password-form"/);
  assert.match(source, /mode === 'staff-code'/);
  assert.match(source, /mode === 'owner-otp'/);
  assert.match(source, /if \(cleanEmail !== OWNER_EMAIL\)/);
  assert.match(source, /data-testid="dashboard-password-recovery-btn"/);
  assert.match(source, /data-testid="dashboard-owner-otp-setup-btn"/);
});
