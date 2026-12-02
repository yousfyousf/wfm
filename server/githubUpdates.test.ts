import test from 'node:test';
import assert from 'node:assert/strict';
import {
  createGitHubUpdatesClient,
  extractSemverFromText,
  normalizeGitHubRepoSlug,
} from './githubUpdates';

test('normalizeGitHubRepoSlug cleans repo URLs and owner/repo slugs safely', () => {
  assert.equal(normalizeGitHubRepoSlug('yousfyousf/wfm'), 'yousfyousf/wfm');
  assert.equal(
    normalizeGitHubRepoSlug('https://github.com/yousfyousf/wfm.git'),
    'yousfyousf/wfm'
  );
  assert.equal(normalizeGitHubRepoSlug(''), 'yousfyousf/wfm');
});

test('extractSemverFromText extracts semantic versions from tags and Arabic titles', () => {
  assert.equal(extractSemverFromText('v1.2.4'), '1.2.4');
  assert.equal(extractSemverFromText('أحدث نسخة 1.3.0 — بناء رقم 18'), '1.3.0');
  assert.equal(extractSemverFromText('latest-build'), '');
});

test('createGitHubUpdatesClient reports private_or_not_found when repository returns 404 across endpoints', async () => {
  const client = createGitHubUpdatesClient({
    getEnv: () => ({}),
    fetchImpl: (async () => new Response('Not Found', { status: 404 })) as typeof fetch,
  });

  const res = await client.checkLatestFromGitHub({
    currentVersion: '1.2.0',
  });

  assert.equal(res.ok, false);
  assert.equal(res.status, 'private_or_not_found');
  assert.equal(res.hasUpdate, false);
  assert.equal(res.exeDownloadUrl, '/api/download-exe');
  assert.equal(res.apkDownloadUrl, '/api/download-apk');
});

test('createGitHubUpdatesClient sends GITHUB_TOKEN and detects newer release and assets', async () => {
  let capturedAuth = '';
  const client = createGitHubUpdatesClient({
    getEnv: () => ({ GITHUB_TOKEN: 'ghp_test123' }),
    fetchImpl: (async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      const headers = init?.headers as Record<string, string>;
      capturedAuth = headers.Authorization || '';
      if (url.endsWith('/releases/latest')) {
        return new Response(
          JSON.stringify({
            tag_name: 'latest-build',
            name: 'أحدث نسخة 1.3.0 — بناء رقم 25',
            published_at: '2026-12-01T10:00:00Z',
            html_url: 'https://github.com/yousfyousf/wfm/releases/tag/latest-build',
            assets: [
              {
                name: 'BalaghatTracker-Setup-x64.exe',
                browser_download_url: 'https://github.com/yousfyousf/wfm/releases/download/latest-build/BalaghatTracker-Setup-x64.exe',
              },
              {
                name: 'BalaghatTracker-Android.apk',
                browser_download_url: 'https://github.com/yousfyousf/wfm/releases/download/latest-build/BalaghatTracker-Android.apk',
              },
            ],
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } }
        );
      }
      if (url.endsWith('/commits/main')) {
        return new Response(
          JSON.stringify({
            sha: 'abc1234567',
            commit: { message: 'تحديث المزايا', committer: { date: '2026-12-01T10:00:00Z' } },
          }),
          { status: 200 }
        );
      }
      return new Response('Not Found', { status: 404 });
    }) as typeof fetch,
  });

  const res = await client.checkLatestFromGitHub({
    currentVersion: '1.2.0',
  });

  assert.equal(capturedAuth, 'Bearer ghp_test123');
  assert.equal(res.ok, true);
  assert.equal(res.status, 'ok');
  assert.equal(res.latestVersion, '1.3.0');
  assert.equal(res.hasUpdate, true);
  assert.equal(res.commitSha, 'abc1234');
  assert.ok(res.exeDownloadUrl.endsWith('BalaghatTracker-Setup-x64.exe'));
  assert.ok(res.apkDownloadUrl.endsWith('BalaghatTracker-Android.apk'));

  // Older 1.1.0 remote release must NOT trigger update when currentVersion is 1.2.0
  const olderRemoteClient = createGitHubUpdatesClient({
    getEnv: () => ({}),
    fetchImpl: (async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url.endsWith('/releases/latest')) {
        return new Response(
          JSON.stringify({
            tag_name: 'latest-build',
            name: 'الإصدار 1.1.0',
            published_at: '2026-12-01T09:00:00Z',
          }),
          { status: 200 }
        );
      }
      return new Response('Not Found', { status: 404 });
    }) as typeof fetch,
  });

  const olderRes = await olderRemoteClient.checkLatestFromGitHub({
    currentVersion: '1.2.0',
  });
  assert.equal(olderRes.ok, true);
  assert.equal(olderRes.hasUpdate, false);
  assert.equal(olderRes.latestVersion, '1.1.0');
});

test('downloadLatestGithubFiles fetches release metadata and repository update files cleanly', async () => {
  const client = createGitHubUpdatesClient({
    getEnv: () => ({}),
    fetchImpl: (async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url.endsWith('/releases/latest')) {
        return new Response(
          JSON.stringify({
            tag_name: 'v1.4.0',
            name: 'الإصدار 1.4.0',
            published_at: '2026-12-02T12:00:00Z',
          }),
          { status: 200 }
        );
      }
      if (url.includes('/contents/public/version.json')) {
        return new Response(
          JSON.stringify({
            path: 'public/version.json',
            sha: 'sha-ver',
            content: Buffer.from(JSON.stringify({ version: '1.4.0' })).toString('base64'),
          }),
          { status: 200 }
        );
      }
      if (url.includes('/contents/package.json')) {
        return new Response(
          JSON.stringify({
            path: 'package.json',
            sha: 'sha-pkg',
            content: Buffer.from(JSON.stringify({ version: '1.4.0' })).toString('base64'),
          }),
          { status: 200 }
        );
      }
      if (url.includes('/contents/index.html')) {
        return new Response(
          JSON.stringify({
            path: 'index.html',
            sha: 'sha-html',
            content: Buffer.from('<html></html>').toString('base64'),
          }),
          { status: 200 }
        );
      }
      return new Response('Not Found', { status: 404 });
    }) as typeof fetch,
  });

  const res = await client.downloadLatestGithubFiles({ targetVersion: '1.3.0' });
  assert.equal(res.ok, true);
  assert.equal(res.latestVersion, '1.4.0');
  assert.equal(res.downloadedFiles.length, 3);
  assert.deepEqual(
    res.downloadedFiles.map((f) => f.path),
    ['public/version.json', 'package.json', 'index.html']
  );
});

test('supports custom repo and token in checkLatestFromGitHub and downloadLatestGithubFiles', async () => {
  let capturedUrl = '';
  let capturedAuth = '';
  const client = createGitHubUpdatesClient({
    getEnv: () => ({}),
    fetchImpl: (async (input: RequestInfo | URL, init?: RequestInit) => {
      capturedUrl = String(input);
      const headers = init?.headers as Record<string, string>;
      capturedAuth = headers?.Authorization || '';
      return new Response(JSON.stringify({ tag_name: 'v1.5.0', name: 'إصدار جديد' }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      });
    }) as typeof fetch,
  });

  const res = await client.checkLatestFromGitHub({
    currentVersion: '1.2.5',
    repo: 'custom-org/custom-repo',
    token: 'custom_token_abc',
  });

  assert.equal(res.ok, true);
  assert.equal(res.latestVersion, '1.5.0');
  assert.ok(capturedUrl.includes('custom-org/custom-repo'));
  assert.equal(capturedAuth, 'Bearer custom_token_abc');
});

