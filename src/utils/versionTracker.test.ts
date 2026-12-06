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
} from './versionTracker';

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
