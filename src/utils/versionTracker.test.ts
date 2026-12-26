import test from 'node:test';
import assert from 'node:assert/strict';
import {
  CURRENT_APP_VERSION,
  buildCount,
  compareVersions,
  extractSemver,
  formatVersion,
  getCurrentVersion,
  isNewerVersion,
  notifyUserOfUpdateVersion,
  verifyVersionAgainstRemote,
  fetchRemoteVersionJson,
  comparePublishTimestamps,
  evaluateUpdateAvailability,
  saveInstalledPublishedTimestamp,
  loadInstalledPublishedTimestamp,
  getUpdateChannelPreference,
  saveUpdateChannelPreference,
} from './versionTracker';
import {
  STORAGE_APP_VERSION_MARKER_KEY,
  runSafeUpgradeMigrationIfNeeded,
} from './appStorage';

test('getCurrentVersion returns current tracked Version 2 (2.0.0x)', () => {
  const ver = getCurrentVersion();
  assert.match(ver, /^2\.0\.\d+$/);
  assert.equal(ver, CURRENT_APP_VERSION);
  assert.ok(CURRENT_APP_VERSION.startsWith('2.0.'));
  assert.equal(buildCount, 2);
});

test('formatVersion adds v prefix and handles already formatted or arbitrary text', () => {
  assert.equal(formatVersion('1.2.7'), 'v1.2.7');
  assert.equal(formatVersion('v1.2.7'), 'v1.2.7');
  assert.equal(formatVersion('release-1.3.0'), 'v1.3.0');
  assert.equal(formatVersion(''), `v${CURRENT_APP_VERSION}`);
});

test('extractSemver extracts clean version digits correctly', () => {
  assert.equal(extractSemver('1.2.6'), '1.2.6');
  assert.equal(extractSemver('v1.2.7-beta.1'), '1.2.7');
  assert.equal(extractSemver('إصدار 2.0.1 الجديد'), '2.0.1');
  assert.equal(extractSemver('latest-build'), '');
});

test('compareVersions accurately compares semver strings', () => {
  assert.equal(compareVersions('1.2.6', '1.2.6'), 0);
  assert.equal(compareVersions('1.2.6', '1.2.7'), 1);
  assert.equal(compareVersions('1.2.6', '1.2.5'), -1);
  assert.equal(compareVersions('1.2.6', '1.3.0'), 1);
  assert.equal(compareVersions('1.2.6', '2.0.0'), 1);
  assert.equal(compareVersions('v1.2.6', 'v1.2.7'), 1);
});

test('isNewerVersion returns true only when remote is strictly greater', () => {
  assert.equal(isNewerVersion('1.2.6', '1.2.7'), true);
  assert.equal(isNewerVersion('1.2.6', '1.2.6'), false);
  assert.equal(isNewerVersion('1.2.6', '1.2.5'), false);
});

test('verifyVersionAgainstRemote verifies against remote version.json and returns status', async () => {
  const originalFetch = globalThis.fetch;

  globalThis.fetch = (async (input: RequestInfo | URL) => {
    const url = String(input);
    if (url.includes('/api/github-updates')) {
      return new Response(
        JSON.stringify({
          ok: true,
          latestVersion: '1.2.7',
          releaseTitle: 'الإصدار 1.2.7 الجديد',
          releaseNotes: 'تحسينات وإصلاحات',
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } }
      );
    }
    return new Response('Not Found', { status: 404 });
  }) as typeof fetch;

  try {
    const result = await verifyVersionAgainstRemote({ currentVersion: '1.2.6' });
    assert.equal(result.isNewer, true);
    assert.equal(result.currentVersion, '1.2.6');
    assert.equal(result.remoteVersion, '1.2.7');
    assert.equal(result.formattedTargetVersion, 'v1.2.7');
    assert.equal(result.formattedCurrentVersion, 'v1.2.6');
    assert.equal(result.status, 'update_available');
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test('verifyVersionAgainstRemote detects already_latest when remote matches current version', async () => {
  const originalFetch = globalThis.fetch;

  globalThis.fetch = (async (input: RequestInfo | URL) => {
    const url = String(input);
    if (url.includes('/api/github-updates')) {
      return new Response(
        JSON.stringify({
          ok: true,
          latestVersion: '1.2.6',
          hasUpdate: false,
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } }
      );
    }
    if (url.includes('raw.githubusercontent.com')) {
      return new Response(JSON.stringify({ version: '1.2.6' }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      });
    }
    return new Response('Not Found', { status: 404 });
  }) as typeof fetch;

  try {
    const result = await verifyVersionAgainstRemote({ currentVersion: '1.2.6' });
    assert.equal(result.isNewer, false);
    assert.equal(result.currentVersion, '1.2.6');
    assert.equal(result.remoteVersion, '1.2.6');
    assert.equal(result.status, 'already_latest');
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test('fetchRemoteVersionJson falls back to GitHub contents public/version.json', async () => {
  const originalFetch = globalThis.fetch;
  const requestedUrls: string[] = [];

  globalThis.fetch = (async (input: RequestInfo | URL) => {
    const url = String(input);
    requestedUrls.push(url);
    if (url.includes('/api/github-updates')) {
      return new Response('Server Error', { status: 500 });
    }
    if (url.includes('/contents/public/version.json')) {
      const manifestJson = JSON.stringify({
        version: '1.2.8',
        releaseTitle: 'إصدار 1.2.8 من مستودع GitHub',
      });
      const encoded = Buffer.from(manifestJson, 'utf-8').toString('base64');
      return new Response(JSON.stringify({ content: encoded }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      });
    }
    return new Response('Not Found', { status: 404 });
  }) as typeof fetch;

  try {
    const manifest = await fetchRemoteVersionJson({ currentVersion: '1.2.6' });
    assert.ok(manifest);
    assert.equal(manifest?.version, '1.2.8');
    assert.equal(manifest?.releaseTitle, 'إصدار 1.2.8 من مستودع GitHub');
    assert.ok(
      requestedUrls.some((u) =>
        u.includes('repos/yousfyousf/wfm/contents/public/version.json')
      )
    );
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test('notifyUserOfUpdateVersion builds notification payload with formatted versions', () => {
  const payload = notifyUserOfUpdateVersion({
    newVersion: '1.2.7',
    currentVersion: '1.2.6',
    releaseTitle: 'تحديث رئيسي v1.2.7',
  });

  assert.equal(payload.newVersion, '1.2.7');
  assert.equal(payload.formattedNewVersion, 'v1.2.7');
  assert.equal(payload.currentVersion, '1.2.6');
  assert.equal(payload.formattedCurrentVersion, 'v1.2.6');
  assert.equal(payload.releaseTitle, 'تحديث رئيسي v1.2.7');
});

test('runSafeUpgradeMigrationIfNeeded detects clean fresh install and losslessly preserves existing data on upgrade', () => {
  const store = new Map<string, string>();
  const mockLocalStorage = {
    getItem: (k: string) => store.get(k) ?? null,
    setItem: (k: string, v: string) => {
      store.set(k, String(v));
    },
    removeItem: (k: string) => {
      store.delete(k);
    },
  };
  const origWindow = (globalThis as any).window;
  const origStorage = (globalThis as any).localStorage;
  (globalThis as any).window = {};
  (globalThis as any).localStorage = mockLocalStorage;

  try {
    const fresh = runSafeUpgradeMigrationIfNeeded('2.0.07');
    assert.equal(fresh.isFreshInstall, true);
    assert.equal(fresh.migrated, false);
    assert.deepEqual(fresh.preservedKeys, []);
    assert.equal(store.get(STORAGE_APP_VERSION_MARKER_KEY), '2.0.07');

    // Simulate existing user data before upgrade
    const reportsPayload = JSON.stringify([{ id: 'r1', workOrder: '15027062015550' }]);
    const customColsPayload = JSON.stringify([{ id: 'c1', name: 'الضخ', type: 'number' }]);
    const templatesPayload = JSON.stringify({ tpl_1: { columnTitles: { المقاول: 'المحطة' } } });
    store.set('balaghat_reports_v1', reportsPayload);
    store.set('balaghat_custom_columns_v1', customColsPayload);
    store.set('balaghat_template_schemas_v1', templatesPayload);

    const upgraded = runSafeUpgradeMigrationIfNeeded('2.0.08');
    assert.equal(upgraded.isFreshInstall, false);
    assert.equal(upgraded.migrated, true);
    assert.equal(upgraded.previousVersion, '2.0.07');
    assert.equal(upgraded.currentVersion, '2.0.08');
    assert.ok(upgraded.preservedKeys.includes('balaghat_reports_v1'));
    assert.ok(upgraded.preservedKeys.includes('balaghat_custom_columns_v1'));
    assert.ok(upgraded.preservedKeys.includes('balaghat_template_schemas_v1'));
    // Zero data loss
    assert.equal(store.get('balaghat_reports_v1'), reportsPayload);
    assert.equal(store.get('balaghat_custom_columns_v1'), customColsPayload);
    assert.equal(store.get('balaghat_template_schemas_v1'), templatesPayload);
    assert.equal(store.get(STORAGE_APP_VERSION_MARKER_KEY), '2.0.08');
  } finally {
    (globalThis as any).window = origWindow;
    (globalThis as any).localStorage = origStorage;
  }
});

test('all package/public manifests share one version and Capacitor routes updates via HTTPS cloud backend', async () => {
  const fs = await import('node:fs');
  const path = await import('node:path');
  const readVersion = (rel: string) =>
    JSON.parse(fs.readFileSync(path.join(process.cwd(), rel), 'utf-8')).version;
  const expectedVersion = readVersion('package.json');
  console.log('CURRENT_APP_VERSION:', CURRENT_APP_VERSION);
  console.log('expectedVersion:', expectedVersion);

  assert.equal(CURRENT_APP_VERSION, expectedVersion);
  assert.equal(readVersion('desktop-electron/package.json'), expectedVersion);
  assert.equal(readVersion('mobile-android/package.json'), expectedVersion);
  assert.equal(readVersion('public/version.json'), expectedVersion);
  const packageLock = JSON.parse(fs.readFileSync(path.join(process.cwd(), 'package-lock.json'), 'utf-8'));
  console.log('desktop-electron version:', JSON.parse(fs.readFileSync(path.join(process.cwd(), 'desktop-electron/package.json'), 'utf-8')).version);
  console.log('process.cwd():', process.cwd());
  assert.equal(packageLock.version, expectedVersion);
  assert.equal(packageLock.packages[''].version, expectedVersion);

  const prevWindow = (globalThis as { window?: unknown }).window;
  const prevFetch = globalThis.fetch;
  const requestedUrls: string[] = [];

  try {
    (globalThis as { window?: unknown }).window = {
      location: { protocol: 'https:', host: 'localhost', hostname: 'localhost', port: '' },
      Capacitor: { isNativePlatform: () => true },
    };

    globalThis.fetch = (async (input: RequestInfo | URL) => {
      const url = String(input);
      requestedUrls.push(url);
      if (url.startsWith('https://ais-dev-') && url.includes('/api/github-updates')) {
        return new Response(
          JSON.stringify({
            ok: true,
            latestVersion: '2.0.21',
            releaseTitle: 'v2.0.21',
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } }
        );
      }
      return new Response('Not found', { status: 404 });
    }) as typeof fetch;

    const manifest = await fetchRemoteVersionJson({ currentVersion: '2.0.20' });
    assert.ok(manifest);
    assert.equal(manifest?.version, '2.0.21');
    assert.equal(
      requestedUrls.some((u) => u.startsWith('https://ais-dev-') && u.includes('/api/github-updates')),
      true
    );
    assert.equal(
      requestedUrls.some((u) => u.startsWith('/api/')),
      false
    );
  } finally {
    globalThis.fetch = prevFetch;
    if (prevWindow === undefined) delete (globalThis as { window?: unknown }).window;
    else (globalThis as { window?: unknown }).window = prevWindow;
  }
});

test('evaluateUpdateAvailability and verifyVersionAgainstRemote detect newer publish date even when semver matches', async () => {
  assert.equal(comparePublishTimestamps('2026-12-10', '2026-12-13'), 'remote_newer');
  assert.equal(comparePublishTimestamps('2026-12-13', '2026-12-13T18:00:00Z'), 'same');
  assert.equal(comparePublishTimestamps('2026-12-13T12:00:00Z', '2026-12-13T18:00:00Z'), 'remote_newer');

  const equalSemverNewerDate = evaluateUpdateAvailability({
    currentVersion: '2.0.28',
    remoteVersion: '2.0.28',
    localPublishedAt: '2026-12-10T10:00:00Z',
    remotePublishedAt: '2026-12-13T12:00:00Z',
  });
  assert.equal(equalSemverNewerDate.hasUpdate, true);
  assert.equal(equalSemverNewerDate.reason, 'newer_publish_date');

  const store = new Map<string, string>();
  const origStorage = (globalThis as { localStorage?: unknown }).localStorage;
  const origFetch = globalThis.fetch;
  (globalThis as { localStorage?: unknown }).localStorage = {
    getItem: (k: string) => store.get(k) ?? null,
    setItem: (k: string, v: string) => store.set(k, String(v)),
    removeItem: (k: string) => store.delete(k),
  };

  try {
    saveInstalledPublishedTimestamp('2.0.28', '2026-12-10T10:00:00Z');
    assert.equal(loadInstalledPublishedTimestamp('2.0.28'), '2026-12-10T10:00:00Z');

    globalThis.fetch = (async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url.includes('/api/github-updates')) {
        return new Response(
          JSON.stringify({
            ok: true,
            latestVersion: '2.0.28',
            publishedAt: '2026-12-13T15:00:00Z',
            publishedDate: '2026-12-13',
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } }
        );
      }
      return new Response('Not Found', { status: 404 });
    }) as typeof fetch;

    const verifyRes = await verifyVersionAgainstRemote({ currentVersion: '2.0.28' });
    assert.equal(verifyRes.isNewer, true);
    assert.equal(verifyRes.isNewerByDate, true);
    assert.equal(verifyRes.status, 'update_available');
  } finally {
    globalThis.fetch = origFetch;
    if (origStorage === undefined) delete (globalThis as { localStorage?: unknown }).localStorage;
    else (globalThis as { localStorage?: unknown }).localStorage = origStorage;
  }
});

test('update channel preference defaults to stable and persists preview choice', () => {
  const originalStorage = (globalThis as { localStorage?: unknown }).localStorage;
  const store = new Map<string, string>();
  (globalThis as { localStorage?: unknown }).localStorage = {
    getItem: (key: string) => store.get(key) ?? null,
    setItem: (key: string, value: string) => store.set(key, value),
  };
  try {
    assert.equal(getUpdateChannelPreference(), 'stable');
    saveUpdateChannelPreference('preview');
    assert.equal(getUpdateChannelPreference(), 'preview');
    saveUpdateChannelPreference('stable');
    assert.equal(getUpdateChannelPreference(), 'stable');
  } finally {
    if (originalStorage === undefined) delete (globalThis as { localStorage?: unknown }).localStorage;
    else (globalThis as { localStorage?: unknown }).localStorage = originalStorage;
  }
});

test('preview lookup selects a GitHub prerelease and never falls back to stable manifest', async () => {
  const originalFetch = globalThis.fetch;
  const requestedUrls: string[] = [];
  globalThis.fetch = (async (input: RequestInfo | URL) => {
    const url = String(input);
    requestedUrls.push(url);
    if (url.includes('/api/github-updates')) return new Response('Unavailable', { status: 503 });
    if (url.includes('/releases?per_page=30')) {
      return new Response(JSON.stringify([
        { tag_name: 'v2.0.97', name: 'Stable v2.0.97', prerelease: false, draft: false },
        {
          tag_name: 'v2.0.99-preview.1', name: 'Preview v2.0.99', prerelease: true, draft: false,
          published_at: '2026-12-21T00:20:00Z',
          assets: [{ name: 'BalaghatTracker-Setup-x64.exe', size: 100, browser_download_url: 'https://github.com/yousfyousf/wfm/releases/download/v2.0.99-preview.1/setup.exe' }],
        },
        {
          tag_name: 'v2.0.96-beta.2',
          name: 'Preview v2.0.96',
          prerelease: true,
          draft: false,
          published_at: '2026-12-20T18:00:00Z',
          updated_at: '2026-12-20T18:10:00Z',
          assets: [
            { name: 'BalaghatTracker-Setup-x64.exe', size: 100, browser_download_url: 'https://github.com/yousfyousf/wfm/releases/download/v2.0.96-beta.2/BalaghatTracker-Setup-x64.exe', updated_at: '2026-12-21T00:15:00Z' },
            { name: 'BalaghatTracker-Android.apk', size: 200, browser_download_url: 'https://github.com/yousfyousf/wfm/releases/download/v2.0.96-beta.2/BalaghatTracker-Android.apk' },
          ],
        },
        {
          tag_name: 'v2.0.96-beta.1', name: 'Preview v2.0.96 beta 1', prerelease: true, draft: false,
          published_at: '2026-12-20T12:00:00Z', updated_at: '2026-12-20T12:10:00Z',
          assets: [
            { name: 'BalaghatTracker-Setup-x64.exe', size: 100, browser_download_url: 'https://github.com/yousfyousf/wfm/releases/download/v2.0.96-beta.1/setup.exe' },
            { name: 'BalaghatTracker-Android.apk', size: 200, browser_download_url: 'https://github.com/yousfyousf/wfm/releases/download/v2.0.96-beta.1/app.apk' },
          ],
        },
      ]), { status: 200, headers: { 'Content-Type': 'application/json' } });
    }
    return new Response('Not Found', { status: 404 });
  }) as typeof fetch;
  try {
    const manifest = await fetchRemoteVersionJson({ currentVersion: '2.0.95', channel: 'preview' });
    assert.ok(manifest);
    assert.equal(manifest.channel, 'preview');
    assert.equal(manifest.isPrerelease, true);
    assert.equal(manifest.version, '2.0.96');
    assert.equal(manifest.releaseTag, 'v2.0.96-beta.2');
    assert.equal(manifest.publishedAt, '2026-12-21T00:15:00Z');
    assert.equal(manifest.publishedDate, '2026-12-21');
    assert.ok(manifest.exeDownloadUrl?.includes('/v2.0.96-beta.2/'));
    assert.equal(requestedUrls.some((url) => url.includes('raw.githubusercontent.com')), false);
    assert.equal(requestedUrls.some((url) => url.includes('/contents/')), false);
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test('preview lookup returns null when no prerelease exists', async () => {
  const originalFetch = globalThis.fetch;
  globalThis.fetch = (async (input: RequestInfo | URL) => {
    const url = String(input);
    if (url.includes('/api/github-updates')) return new Response('Unavailable', { status: 503 });
    if (url.includes('/releases?per_page=30')) {
      return new Response(JSON.stringify([
        { tag_name: 'v2.0.97', prerelease: false, draft: false },
        {
          tag_name: 'v2.0.99-preview.1', prerelease: true, draft: false,
          published_at: '2026-12-21T00:20:00Z',
          assets: [{ name: 'BalaghatTracker-Setup-x64.exe', size: 100, browser_download_url: 'https://github.com/yousfyousf/wfm/releases/download/v2.0.99-preview.1/setup.exe' }],
        },
      ]), { status: 200, headers: { 'Content-Type': 'application/json' } });
    }
    return new Response('Not Found', { status: 404 });
  }) as typeof fetch;
  try {
    assert.equal(await fetchRemoteVersionJson({ currentVersion: '2.0.95', channel: 'preview' }), null);
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test('preview manifest verification ignores a proxy response explicitly tagged stable', async () => {
  const originalFetch = globalThis.fetch;
  const requestedUrls: string[] = [];
  globalThis.fetch = (async (input: RequestInfo | URL) => {
    const url = String(input);
    requestedUrls.push(url);
    if (url.includes('/api/github-updates')) {
      return new Response(JSON.stringify({
        ok: true,
        latestVersion: '9.9.9',
        channel: 'stable',
      }), { status: 200, headers: { 'Content-Type': 'application/json' } });
    }
    if (url.includes('/releases?per_page=30')) {
      return new Response(JSON.stringify([
        {
          tag_name: 'v2.0.96-preview.1',
          name: 'Preview 2.0.96',
          prerelease: true,
          draft: false,
          published_at: '2026-12-21T00:15:00Z',
          assets: [
            { name: 'BalaghatTracker-Setup-x64.exe', size: 100, browser_download_url: 'https://github.com/yousfyousf/wfm/releases/download/v2.0.96-preview.1/setup.exe' },
            { name: 'BalaghatTracker-Android.apk', size: 200, browser_download_url: 'https://github.com/yousfyousf/wfm/releases/download/v2.0.96-preview.1/app.apk' },
          ],
        },
      ]), { status: 200, headers: { 'Content-Type': 'application/json' } });
    }
    return new Response('Not Found', { status: 404 });
  }) as typeof fetch;
  try {
    const manifest = await fetchRemoteVersionJson({ currentVersion: '2.0.95', channel: 'preview' });
    assert.ok(manifest);
    assert.equal(manifest.channel, 'preview');
    assert.equal(manifest.version, '2.0.96');
    assert.ok(requestedUrls.some((url) => url.includes('/releases?per_page=30')));
  } finally {
    globalThis.fetch = originalFetch;
  }
});
