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
  assert.equal(res.exeDownloadUrl, 'https://github.com/yousfyousf/wfm/releases/download/latest-build/BalaghatTracker-Setup-x64.exe');
  assert.equal(res.apkDownloadUrl, 'https://github.com/yousfyousf/wfm/releases/download/latest-build/BalaghatTracker-Android.apk');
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

test('pins update repository to yousfyousf/wfm and rejects untrusted external release download URLs', async () => {
  let capturedUrl = '';
  const client = createGitHubUpdatesClient({
    getEnv: () => ({}),
    fetchImpl: (async (input: RequestInfo | URL) => {
      capturedUrl = String(input);
      return new Response(
        JSON.stringify({
          tag_name: 'v1.5.0',
          name: 'إصدار جديد',
          assets: [
            {
              name: 'BalaghatTracker-Setup-x64.exe',
              browser_download_url: 'https://evil.example.org/payload.exe',
            },
            {
              name: 'BalaghatTracker-Android.apk',
              browser_download_url: 'https://github.com/yousfyousf/wfm/releases/download/v1.5.0/app.apk',
            },
          ],
        }),
        {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        }
      );
    }) as typeof fetch,
  });

  const res = await client.checkLatestFromGitHub({
    currentVersion: '1.2.5',
  });

  assert.equal(res.ok, true);
  assert.equal(res.latestVersion, '1.5.0');
  assert.ok(capturedUrl.includes('repos/yousfyousf/wfm/'));
  // Untrusted asset URL must be rejected and fall back to /api/download-exe
  assert.equal(res.exeDownloadUrl, 'https://github.com/yousfyousf/wfm/releases/download/latest-build/BalaghatTracker-Setup-x64.exe');
  // Trusted official repository asset URL is accepted
  assert.equal(
    res.apkDownloadUrl,
    'https://github.com/yousfyousf/wfm/releases/download/v1.5.0/app.apk'
  );
});

test('triggers update when publish date is newer even with equal semver, and avoids false update when dates match or local is ahead', async () => {
  // 1) Same version (1.2.7 === 1.2.7) with newer published_at (2026-12-03 > 2026-12-02) triggers update via newer_publish_date
  const sameVersionClient = createGitHubUpdatesClient({
    getEnv: () => ({}),
    fetchImpl: (async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url.endsWith('/releases/latest')) {
        return new Response(
          JSON.stringify({
            tag_name: 'latest-build',
            name: 'الإصدار 1.2.7',
            published_at: '2026-12-03T18:00:00Z',
          }),
          { status: 200 }
        );
      }
      if (url.includes('/contents/public/version.json')) {
        return new Response(
          JSON.stringify({
            content: Buffer.from(JSON.stringify({ version: '1.2.7', publishedDate: '2026-12-03' })).toString('base64'),
          }),
          { status: 200 }
        );
      }
      return new Response('Not Found', { status: 404 });
    }) as typeof fetch,
  });

  const newerDateRes = await sameVersionClient.checkLatestFromGitHub({
    currentVersion: '1.2.7',
    localPublishedDate: '2026-12-02',
  });
  assert.equal(newerDateRes.ok, true);
  assert.equal(newerDateRes.latestVersion, '1.2.7');
  assert.equal(newerDateRes.hasUpdate, true);
  assert.equal(newerDateRes.updateReason, 'newer_publish_date');

  // When local publish date matches or is newer than remote, no update should trigger
  const sameDateRes = await sameVersionClient.checkLatestFromGitHub({
    currentVersion: '1.2.7',
    localPublishedDate: '2026-12-04',
  });
  assert.equal(sameDateRes.ok, true);
  assert.equal(sameDateRes.latestVersion, '1.2.7');
  assert.equal(sameDateRes.hasUpdate, false);

  // 2) Local 1.2.7 ahead of GitHub 1.2.6 must NOT trigger update
  const aheadClient = createGitHubUpdatesClient({
    getEnv: () => ({}),
    fetchImpl: (async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url.includes('/contents/public/version.json')) {
        return new Response(
          JSON.stringify({
            content: Buffer.from(JSON.stringify({ version: '1.2.6', publishedDate: '2026-12-02' })).toString('base64'),
          }),
          { status: 200 }
        );
      }
      return new Response('Not Found', { status: 404 });
    }) as typeof fetch,
  });

  const aheadRes = await aheadClient.checkLatestFromGitHub({
    currentVersion: '1.2.7',
  });
  assert.equal(aheadRes.ok, true);
  assert.equal(aheadRes.latestVersion, '1.2.6');
  assert.equal(aheadRes.hasUpdate, false);

  // 3) Strictly newer GitHub version (1.2.8 > 1.2.7) from public/version.json triggers update
  const newerClient = createGitHubUpdatesClient({
    getEnv: () => ({}),
    fetchImpl: (async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url.includes('/contents/public/version.json')) {
        return new Response(
          JSON.stringify({
            content: Buffer.from(JSON.stringify({ version: '1.2.8', publishedDate: '2026-12-04' })).toString('base64'),
          }),
          { status: 200 }
        );
      }
      return new Response('Not Found', { status: 404 });
    }) as typeof fetch,
  });

  const newerRes = await newerClient.checkLatestFromGitHub({
    currentVersion: '1.2.7',
  });
  assert.equal(newerRes.ok, true);
  assert.equal(newerRes.latestVersion, '1.2.8');
  assert.equal(newerRes.hasUpdate, true);
});



test('raw manifest sees newer version even when GitHub API is throttled (live 2.0.47 vs 2.0.48)', async () => {
  const client = createGitHubUpdatesClient({
    getEnv: () => ({}),
    fetchImpl: (async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url.includes('raw.githubusercontent.com')) {
        return new Response(JSON.stringify({ version: '2.0.48', publishedDate: '2026-12-17' }), { status: 200 });
      }
      return new Response('rate limited', { status: 403 });
    }) as typeof fetch,
  });
  const res = await client.checkLatestFromGitHub({ currentVersion: '2.0.47' });
  assert.equal(res.status, 'ok');
  assert.equal(res.latestVersion, '2.0.48');
  assert.equal(res.hasUpdate, true);
});

test('throttled GitHub API with no manifest is an error, never ok/no-update', async () => {
  const client = createGitHubUpdatesClient({
    getEnv: () => ({}),
    fetchImpl: (async () => new Response('rate limited', { status: 403 })) as typeof fetch,
  });
  const res = await client.checkLatestFromGitHub({ currentVersion: '2.0.47' });
  assert.equal(res.ok, false);
  assert.equal(res.status, 'rate_limited');
});

test('preview channel selects only a published prerelease and accepts a newer same-version build', async () => {
  const requestedUrls: string[] = [];
  const client = createGitHubUpdatesClient({
    getEnv: () => ({}),
    fetchImpl: (async (input: RequestInfo | URL) => {
      const url = String(input);
      requestedUrls.push(url);
      if (url.includes('/releases?per_page=30')) {
        return new Response(JSON.stringify([
          { tag_name: 'v2.0.96', name: 'Stable 2.0.96', prerelease: false, draft: false },
          {
            tag_name: 'v2.0.99-preview.1', name: 'Preview 2.0.99', prerelease: true, draft: false,
            published_at: '2026-12-21T11:00:00Z',
            assets: [{ name: 'BalaghatTracker-Setup-x64.exe', size: 100, browser_download_url: 'https://github.com/yousfyousf/wfm/releases/download/v2.0.99-preview.1/setup.exe' }],
          },
          {
            tag_name: 'v2.0.95-beta.2',
            name: 'Preview 2.0.95 beta 2',
            prerelease: true,
            draft: false,
            published_at: '2026-12-21T10:00:00Z',
            assets: [
              { name: 'BalaghatTracker-Setup-x64.exe', size: 100, browser_download_url: 'https://github.com/yousfyousf/wfm/releases/download/v2.0.95-beta.2/BalaghatTracker-Setup-x64.exe' },
              { name: 'BalaghatTracker-Android.apk', size: 200, browser_download_url: 'https://github.com/yousfyousf/wfm/releases/download/v2.0.95-beta.2/BalaghatTracker-Android.apk' },
            ],
          },
          {
            tag_name: 'v2.0.95-beta.1', name: 'Preview 2.0.95 beta 1', prerelease: true, draft: false,
            published_at: '2026-12-20T10:00:00Z', updated_at: '2026-12-20T10:10:00Z',
            assets: [
              { name: 'BalaghatTracker-Setup-x64.exe', size: 100, browser_download_url: 'https://github.com/yousfyousf/wfm/releases/download/v2.0.95-beta.1/setup.exe' },
              { name: 'BalaghatTracker-Android.apk', size: 200, browser_download_url: 'https://github.com/yousfyousf/wfm/releases/download/v2.0.95-beta.1/app.apk' },
            ],
          },
        ]), { status: 200, headers: { 'Content-Type': 'application/json' } });
      }
      return new Response('Not Found', { status: 404 });
    }) as typeof fetch,
  });

  const res = await client.checkLatestFromGitHub({
    currentVersion: '2.0.95',
    localPublishedDate: '2026-12-20T10:00:00Z',
    channel: 'preview',
  });

  assert.equal(res.ok, true);
  assert.equal(res.channel, 'preview');
  assert.equal(res.isPrerelease, true);
  assert.equal(res.releaseTag, 'v2.0.95-beta.2');
  assert.equal(res.hasUpdate, true);
  assert.equal(res.updateReason, 'newer_publish_date');
  assert.ok(res.exeDownloadUrl.includes('/v2.0.95-beta.2/'));
  assert.equal(requestedUrls.some((url) => url.includes('/releases/latest')), false);
  assert.equal(requestedUrls.some((url) => url.includes('/contents/')), false);
  assert.equal(requestedUrls.some((url) => url.includes('raw.githubusercontent.com')), false);
});

test('preview channel reports no prerelease and never falls back to stable release metadata', async () => {
  const requestedUrls: string[] = [];
  const client = createGitHubUpdatesClient({
    getEnv: () => ({}),
    fetchImpl: (async (input: RequestInfo | URL) => {
      const url = String(input);
      requestedUrls.push(url);
      if (url.includes('/releases?per_page=30')) {
        return new Response(JSON.stringify([
          { tag_name: 'v2.0.96', name: 'Stable 2.0.96', prerelease: false, draft: false },
          {
            tag_name: 'v2.0.99-preview.1', name: 'Preview 2.0.99', prerelease: true, draft: false,
            published_at: '2026-12-21T11:00:00Z',
            assets: [{ name: 'BalaghatTracker-Setup-x64.exe', size: 100, browser_download_url: 'https://github.com/yousfyousf/wfm/releases/download/v2.0.99-preview.1/setup.exe' }],
          },
        ]), { status: 200, headers: { 'Content-Type': 'application/json' } });
      }
      return new Response('Not Found', { status: 404 });
    }) as typeof fetch,
  });

  const res = await client.checkLatestFromGitHub({ currentVersion: '2.0.95', channel: 'preview' });
  assert.equal(res.ok, true);
  assert.equal(res.channel, 'preview');
  assert.equal(res.isPrerelease, false);
  assert.equal(res.hasUpdate, false);
  assert.equal(res.latestVersion, '2.0.95');
  assert.match(res.releaseTitle, /لا يوجد إصدار معاينة/);
  assert.ok(res.exeDownloadUrl.includes('/preview-build/'));
  assert.equal(requestedUrls.some((url) => url.includes('/releases/latest')), false);
  assert.equal(requestedUrls.some((url) => url.includes('/contents/')), false);
  assert.equal(requestedUrls.some((url) => url.includes('raw.githubusercontent.com')), false);
});
