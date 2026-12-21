import test from 'node:test';
import assert from 'node:assert/strict';
import {
  checkAppUpdates,
  formatUpdateCheckedAt,
  compareSemver,
  normalizePhoneNumber,
  performInAppUpdate,
  mergeUpdateCheckResults,
  clearSkippedAppUpdateVersion,
  skipAppUpdateVersion,
  validateOperatorProfile,
} from './operatorProfile';

test('normalizePhoneNumber normalizes Arabic numerals and removes non-numeric symbols', () => {
  assert.equal(normalizePhoneNumber('٠٥٠١٢٣٤٥٦٧'), '0501234567');
  assert.equal(normalizePhoneNumber('+966-50-123-4567'), '+966501234567');
  assert.equal(normalizePhoneNumber('  055 987 6543  '), '0559876543');
});

test('validateOperatorProfile enforces non-empty name and valid phone number length', () => {
  const valid = validateOperatorProfile({
    name: 'م. أحمد الشمري',
    phone: '0501234567',
  });
  assert.equal(valid.isValid, true);
  assert.equal(valid.error, undefined);

  const missingName = validateOperatorProfile({
    name: '   ',
    phone: '0501234567',
  });
  assert.equal(missingName.isValid, false);
  assert.ok(missingName.error?.includes('اسم المستخدم'));

  const shortPhone = validateOperatorProfile({
    name: 'سالم',
    phone: '123',
  });
  assert.equal(shortPhone.isValid, false);
  assert.ok(shortPhone.error?.includes('رقم الهاتف'));
});

test('formatUpdateCheckedAt uses the selected language and keeps an explicit Gregorian date', () => {
  const timestamp = '2026-12-17T14:05:00.000Z';
  const english = formatUpdateCheckedAt(timestamp, 'en');
  const arabic = formatUpdateCheckedAt(timestamp, 'ar');
  assert.match(english, /2026/);
  assert.match(arabic, /٢٠٢٦/);
  assert.notEqual(arabic, english);
  assert.equal(formatUpdateCheckedAt('legacy timestamp', 'en'), 'legacy timestamp');
});

test('compareSemver accurately detects newer, equal, and older versions', () => {
  assert.ok(compareSemver('1.0.0', '1.0.1') > 0);
  assert.ok(compareSemver('1.0.0', '1.1.0') > 0);
  assert.ok(compareSemver('1.0.0', '2.0.0') > 0);
  assert.equal(compareSemver('1.0.0', '1.0.0'), 0);
  assert.ok(compareSemver('1.1.0', '1.0.9') < 0);
  assert.ok(compareSemver('v1.0.0', 'v1.0.5') > 0);
  assert.ok(compareSemver('1.2.0', '1.2.1') > 0);
  assert.ok(compareSemver('1.2.1', '1.2.1.2') > 0);
  assert.equal(compareSemver('1.2.1.2', '1.2.1.2'), 0);
});

test('checkAppUpdates returns update availability and download URLs', async () => {
  const resultWithUpdate = await checkAppUpdates('1.0.0', '1.1.0');
  assert.equal(resultWithUpdate.hasUpdate, true);
  assert.equal(resultWithUpdate.latestVersion, '1.1.0');
  assert.ok(resultWithUpdate.exeDownloadUrl.length > 0);
  assert.ok(resultWithUpdate.apkDownloadUrl.length > 0);

  const resultUpToDate = await checkAppUpdates('1.0.0', '1.0.0');
  assert.equal(resultUpToDate.hasUpdate, false);
  assert.equal(resultUpToDate.latestVersion, '1.0.0');
});

test('checkAppUpdates reads ./version.json when newer and falls through to GitHub when ./version.json matches current version', async () => {
  const originalFetch = globalThis.fetch;
  let requestedUrls: string[] = [];
  globalThis.fetch = (async (input: RequestInfo | URL) => {
    const url = String(input);
    requestedUrls.push(url);
    if (url.includes('./version.json')) {
      return new Response(
        JSON.stringify({
          version: '1.2.5',
          releaseTitle: 'إصدار تجريبي 1.2.5',
          releaseNotes: 'تحديث رئيسي',
          exeDownloadUrl: '/api/download-exe?v=1.2.5',
          apkDownloadUrl: '/api/download-apk?v=1.2.5',
          publishedDate: '2026-11-30',
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } }
      );
    }
    if (url.includes('/api/github-updates')) {
      return new Response(
        JSON.stringify({
          ok: true,
          status: 'ok',
          repo: 'yousfyousf/wfm',
          latestVersion: '1.3.0',
          hasUpdate: true,
          releaseTag: 'v1.3.0',
          releaseTitle: 'الإصدار 1.3.0 من GitHub',
          releaseNotes: 'تحسينات جديدة',
          releaseUrl: 'https://github.com/yousfyousf/wfm/releases/tag/v1.3.0',
          exeDownloadUrl: 'https://github.com/yousfyousf/wfm/releases/download/v1.3.0/app.exe',
          apkDownloadUrl: 'https://github.com/yousfyousf/wfm/releases/download/v1.3.0/app.apk',
          publishedDate: '2026-12-01',
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } }
      );
    }
    throw new Error(`Unexpected fallback fetch to ${url}`);
  }) as typeof fetch;

  try {
    const newer = await checkAppUpdates('1.0.0');
    assert.equal(newer.hasUpdate, true);
    assert.equal(newer.latestVersion, '1.2.5');
    assert.equal(newer.source, 'server_version');
    assert.deepEqual(requestedUrls, ['./version.json']);

    requestedUrls = [];
    const fromGithub = await checkAppUpdates('1.2.5');
    assert.equal(fromGithub.hasUpdate, true);
    assert.equal(fromGithub.latestVersion, '1.3.0');
    assert.equal(fromGithub.source, 'github');
    assert.ok(requestedUrls.some((u) => u.includes('/api/github-updates')));
    assert.ok(requestedUrls.every((u) => !u.includes('repo=')));
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test('checkAppUpdates surfaces github_private_or_not_found without exposing repository or GitHub page links', async () => {
  const originalFetch = globalThis.fetch;
  globalThis.fetch = (async (input: RequestInfo | URL) => {
    const url = String(input);
    if (url.includes('./version.json')) {
      return new Response(JSON.stringify({ version: '1.2.0' }), { status: 200 });
    }
    if (url.includes('/api/github-updates')) {
      return new Response(
        JSON.stringify({
          ok: false,
          status: 'private_or_not_found',
          latestVersion: '1.2.0',
          hasUpdate: false,
          releaseTitle: 'تعذر الوصول إلى خادم التحديثات التلقائية',
          releaseNotes: 'خدمة فحص التحديثات غير متاحة حالياً.',
        }),
        { status: 200 }
      );
    }
    return new Response('Not Found', { status: 404 });
  }) as typeof fetch;

  try {
    const res = await checkAppUpdates('1.2.0', undefined, { forceGithub: true });
    assert.equal(res.hasUpdate, false);
    assert.equal(res.source, 'github_private_or_not_found');
    assert.equal(res.exeDownloadUrl, 'https://github.com/yousfyousf/wfm/releases/download/latest-build/BalaghatTracker-Setup-x64.exe');
    assert.equal(res.apkDownloadUrl, 'https://github.com/yousfyousf/wfm/releases/download/latest-build/BalaghatTracker-Android.apk');
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test('performInAppUpdate downloads update files from GitHub endpoint and triggers reload cleanly', async () => {
  const originalFetch = globalThis.fetch;
  const requestedUrls: string[] = [];
  const progressSteps: number[] = [];

  globalThis.fetch = (async (input: RequestInfo | URL) => {
    const url = String(input);
    requestedUrls.push(url);
    if (url.includes('/api/github-download-files')) {
      return new Response(
        JSON.stringify({
          ok: true,
          latestVersion: '1.4.0',
          downloadedFiles: [
            { path: 'public/version.json', size: 120 },
            { path: 'package.json', size: 350 },
          ],
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } }
      );
    }
    return new Response('{}', { status: 200 });
  }) as typeof fetch;

  try {
    const outcome = await performInAppUpdate(
      {
        currentVersion: '1.2.3',
        latestVersion: '1.4.0',
        hasUpdate: true,
        releaseTitle: 'إصدار 1.4.0',
        releaseNotes: 'مزايا جديدة',
        exeDownloadUrl: '/api/download-exe',
        apkDownloadUrl: '/api/download-apk',
        publishedDate: '2026-12-02',
        checkedAt: '2026-12-02',
        source: 'github',
      },
      (p) => progressSteps.push(p.percent)
    );

    assert.equal(outcome.ok, true);
    assert.equal(outcome.mode, 'web_reload');
    assert.equal(outcome.updatedVersion, '1.4.0');
    assert.equal(outcome.downloadedFilesCount, 2);
    assert.ok(requestedUrls.some((u) => u.includes('/api/github-download-files')));
    assert.ok(progressSteps.includes(25));
    assert.ok(progressSteps.includes(95));
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test('checkAppUpdates and performInAppUpdate stay pinned without sending client repo or token', async () => {
  const originalFetch = globalThis.fetch;
  const capturedUrls: string[] = [];
  const capturedHeaders: Array<Record<string, string>> = [];

  globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
    capturedUrls.push(String(input));
    capturedHeaders.push((init?.headers as Record<string, string>) || {});
    return new Response(JSON.stringify({ ok: true, status: 'ok', latestVersion: '1.5.0', hasUpdate: true }), {
      status: 200,
      headers: { 'Content-Type': 'application/json' },
    });
  }) as typeof fetch;

  try {
    const res = await checkAppUpdates('1.2.5', undefined, {
      forceGithub: true,
    });
    assert.equal(res.hasUpdate, true);
    assert.equal(res.latestVersion, '1.5.0');
    assert.ok(capturedUrls.every((u) => !u.includes('repo=') && !u.includes('token=')));
    assert.ok(capturedHeaders.every((h) => !('x-github-token' in h)));

    await performInAppUpdate(res);
    assert.ok(capturedUrls.some((u) => u.includes('/api/github-download-files')));
    assert.ok(capturedUrls.every((u) => !u.includes('repo=') && !u.includes('token=')));
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test('performInAppUpdate applies smart versioning: avoids redundant download when already on latest version', async () => {
  const originalFetch = globalThis.fetch;
  let downloadEndpointCalled = false;

  globalThis.fetch = (async (input: RequestInfo | URL) => {
    const url = String(input);
    if (url.includes('/api/github-download-files')) {
      downloadEndpointCalled = true;
      return new Response(JSON.stringify({ ok: true, downloadedFiles: [] }), { status: 200 });
    }
    if (url.includes('/api/github-updates')) {
      return new Response(JSON.stringify({ ok: true, latestVersion: '1.2.6', hasUpdate: false }), { status: 200 });
    }
    return new Response('{}', { status: 200 });
  }) as typeof fetch;

  try {
    const outcome = await performInAppUpdate({
      currentVersion: '1.2.6',
      latestVersion: '1.2.6',
      hasUpdate: false,
      releaseTitle: 'إصدار 1.2.6',
      releaseNotes: 'نسخة حديثة',
      exeDownloadUrl: '/api/download-exe',
      apkDownloadUrl: '/api/download-apk',
      publishedDate: '2026-12-02',
      checkedAt: '2026-12-02',
      source: 'github',
    });

    assert.equal(outcome.ok, true);
    assert.equal(outcome.mode, 'already_latest');
    assert.equal(outcome.downloadedFilesCount, 0);
    assert.equal(outcome.updatedVersion, '1.2.6');
    assert.equal(downloadEndpointCalled, false);
    assert.ok(outcome.message.includes('أحدث إصدار بالفعل'));
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test('performInAppUpdate verifies against remote version.json and notifies user of specific version before proceeding', async () => {
  const originalFetch = globalThis.fetch;
  let notifiedPayload: any = null;
  const progressMessages: string[] = [];

  globalThis.fetch = (async (input: RequestInfo | URL) => {
    const url = String(input);
    if (url.includes('/api/github-updates')) {
      return new Response(
        JSON.stringify({
          ok: true,
          latestVersion: '1.2.7',
          releaseTitle: 'إصدار 1.2.7 الجديد',
          releaseNotes: 'تحسينات على مزامنة الدرايف والأداء',
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } }
      );
    }
    if (url.includes('/api/github-download-files')) {
      return new Response(
        JSON.stringify({
          ok: true,
          latestVersion: '1.2.7',
          downloadedFiles: [{ path: 'public/version.json', size: 120 }],
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } }
      );
    }
    return new Response('{}', { status: 200 });
  }) as typeof fetch;

  try {
    const outcome = await performInAppUpdate(
      {
        currentVersion: '1.2.6',
        latestVersion: '1.2.7',
        hasUpdate: true,
        releaseTitle: 'إصدار 1.2.7 الجديد',
        releaseNotes: 'تحديث رئيسي',
        exeDownloadUrl: '/api/download-exe',
        apkDownloadUrl: '/api/download-apk',
        publishedDate: '2026-12-02',
        checkedAt: '2026-12-02',
        source: 'github',
      },
      (p) => progressMessages.push(p.message),
      {
        onNotifyVersion: (payload) => {
          notifiedPayload = payload;
        },
      }
    );

    assert.equal(outcome.ok, true);
    assert.equal(outcome.mode, 'web_reload');
    assert.equal(outcome.updatedVersion, '1.2.7');
    assert.ok(outcome.message.includes('v1.2.7'));
    assert.ok(outcome.message.includes('v1.2.6'));

    // Check that user was explicitly notified of specific version v1.2.7
    assert.ok(notifiedPayload);
    assert.equal(notifiedPayload.formattedNewVersion, 'v1.2.7');
    assert.equal(notifiedPayload.formattedCurrentVersion, 'v1.2.6');

    // Check that progress reported the specific target version before download completed
    assert.ok(progressMessages.some((m) => m.includes('v1.2.7')));
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test('performInAppUpdate honors confirmBeforeProceed hook and aborts if user declines', async () => {
  const originalFetch = globalThis.fetch;
  let downloadAttempted = false;

  globalThis.fetch = (async (input: RequestInfo | URL) => {
    const url = String(input);
    if (url.includes('/api/github-download-files')) {
      downloadAttempted = true;
      return new Response(JSON.stringify({ ok: true }), { status: 200 });
    }
    if (url.includes('/api/github-updates')) {
      return new Response(JSON.stringify({ ok: true, latestVersion: '1.3.0' }), { status: 200 });
    }
    return new Response('{}', { status: 200 });
  }) as typeof fetch;

  try {
    const outcome = await performInAppUpdate(
      {
        currentVersion: '1.2.6',
        latestVersion: '1.3.0',
        hasUpdate: true,
        releaseTitle: 'إصدار 1.3.0',
        releaseNotes: 'مزايا جديدة',
        exeDownloadUrl: '/api/download-exe',
        apkDownloadUrl: '/api/download-apk',
        publishedDate: '2026-12-02',
        checkedAt: '2026-12-02',
        source: 'github',
      },
      undefined,
      {
        confirmBeforeProceed: async (targetVersion) => {
          assert.equal(targetVersion, 'v1.3.0');
          return false; // User chooses to postpone
        },
      }
    );

    assert.equal(outcome.ok, true);
    assert.equal(outcome.mode, 'already_latest');
    assert.equal(downloadAttempted, false);
    assert.ok(outcome.message.includes('إلغاء'));
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test('checkAppUpdates triggers update when publish date is newer even with equal semver, rejects same-date matching versions, and supports GitHub standalone fallback', async () => {
  const originalFetch = globalThis.fetch;

  // 1a) Same version (1.2.7 === 1.2.7) with matching publish date -> hasUpdate: false
  globalThis.fetch = (async (input: RequestInfo | URL) => {
    const url = String(input);
    if (url.includes('./version.json')) {
      return new Response(JSON.stringify({ version: '1.2.7', publishedDate: '2026-12-03' }), { status: 200 });
    }
    if (url.includes('/api/github-updates')) {
      return new Response(
        JSON.stringify({
          ok: true,
          status: 'ok',
          latestVersion: '1.2.7',
          hasUpdate: true,
          publishedDate: '2026-12-03',
        }),
        { status: 200 }
      );
    }
    return new Response('Not Found', { status: 404 });
  }) as typeof fetch;

  try {
    const sameDateRes = await checkAppUpdates('1.2.7', undefined, {
      forceGithub: true,
      localPublishedDate: '2026-12-03',
    });
    assert.equal(sameDateRes.hasUpdate, false);
    assert.equal(sameDateRes.latestVersion, '1.2.7');
  } finally {
    globalThis.fetch = originalFetch;
  }

  // 1b) Same version (1.2.7 === 1.2.7) with newer remote publish date (2026-12-03 > 2026-12-02) -> hasUpdate: true (newer_publish_date)
  globalThis.fetch = (async (input: RequestInfo | URL) => {
    const url = String(input);
    if (url.includes('./version.json')) {
      return new Response(JSON.stringify({ version: '1.2.7', publishedDate: '2026-12-02' }), { status: 200 });
    }
    if (url.includes('/api/github-updates')) {
      return new Response(
        JSON.stringify({
          ok: true,
          status: 'ok',
          latestVersion: '1.2.7',
          hasUpdate: true,
          updateReason: 'newer_publish_date',
          publishedDate: '2026-12-03',
        }),
        { status: 200 }
      );
    }
    return new Response('Not Found', { status: 404 });
  }) as typeof fetch;

  try {
    const newerDateRes = await checkAppUpdates('1.2.7', undefined, {
      forceGithub: true,
      localPublishedDate: '2026-12-02',
    });
    assert.equal(newerDateRes.hasUpdate, true);
    assert.equal(newerDateRes.updateReason, 'newer_publish_date');
    assert.equal(newerDateRes.latestVersion, '1.2.7');
  } finally {
    globalThis.fetch = originalFetch;
  }

  // 2) Standalone fallback reads GitHub public/version.json when proxy is unavailable
  globalThis.fetch = (async (input: RequestInfo | URL) => {
    const url = String(input);
    if (url.includes('/api/github-updates')) {
      return new Response('Unavailable', { status: 503 });
    }
    if (url.includes('/contents/public/version.json')) {
      return new Response(
        JSON.stringify({
          content: Buffer.from(
            JSON.stringify({ version: '1.2.8', releaseTitle: 'الإصدار 1.2.8', publishedDate: '2026-12-04' })
          ).toString('base64'),
        }),
        { status: 200 }
      );
    }
    return new Response('Not Found', { status: 404 });
  }) as typeof fetch;

  try {
    const res = await checkAppUpdates('1.2.7', undefined, { forceGithub: true });
    assert.equal(res.source, 'github');
    assert.equal(res.latestVersion, '1.2.8');
    assert.equal(res.hasUpdate, true);
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test('skipAppUpdateVersion suppresses update availability for skipped version', async () => {
  skipAppUpdateVersion('1.3.5');
  const originalFetch = globalThis.fetch;
  globalThis.fetch = (async (input: RequestInfo | URL) => {
    const url = String(input);
    if (url.includes('/api/github-updates')) {
      return new Response(
        JSON.stringify({
          ok: true,
          status: 'ok',
          latestVersion: '1.3.5',
          hasUpdate: true,
        }),
        { status: 200 }
      );
    }
    return new Response('Not Found', { status: 404 });
  }) as typeof fetch;

  try {
    const res = await checkAppUpdates('1.3.0', undefined, { forceGithub: true });
    assert.equal(res.latestVersion, '1.3.5');
    assert.equal(res.hasUpdate, false);
  } finally {
    globalThis.fetch = originalFetch;
    if (typeof localStorage !== 'undefined') {
      localStorage.removeItem('balaghat_skipped_version_v1');
    }
  }
});






test('manual check offers a previously skipped newer version again (2.0.40 -> 2.0.45)', async () => {
  skipAppUpdateVersion('2.0.45');
  const originalFetch = globalThis.fetch;
  globalThis.fetch = (async (input: RequestInfo | URL) => {
    const url = String(input);
    if (url.includes('/api/github-updates')) {
      return new Response(
        JSON.stringify({
          ok: true,
          status: 'ok',
          latestVersion: '2.0.45',
          hasUpdate: true,
          exeSizeBytes: 81.5 * 1024 * 1024,
        }),
        { status: 200 }
      );
    }
    return new Response('Not Found', { status: 404 });
  }) as typeof fetch;

  try {
    // Silent/background check: the skip still silences it, but the result
    // must admit a newer skipped version exists instead of "up to date".
    const silent = await checkAppUpdates('2.0.40', undefined, { forceGithub: true });
    assert.equal(silent.latestVersion, '2.0.45');
    assert.equal(silent.hasUpdate, false);
    assert.equal(silent.isSkippedVersion, true);

    // Manual check ("إعادة الفحص الآن"): the update is offered again.
    const manual = await checkAppUpdates('2.0.40', undefined, {
      forceGithub: true,
      ignoreSkippedVersion: true,
    });
    assert.equal(manual.latestVersion, '2.0.45');
    assert.equal(manual.hasUpdate, true);
    assert.equal(manual.updateReason, 'newer_version');
    assert.equal(manual.isSkippedVersion, false);
  } finally {
    globalThis.fetch = originalFetch;
    clearSkippedAppUpdateVersion();
  }
});

test('install click never downgrades a known newer update when re-verification returns stale current version (2.0.47 -> 2.0.48 screenshot)', async () => {
  const originalFetch = globalThis.fetch;
  const progressMessages: string[] = [];
  let downloadEndpointCalled = false;
  globalThis.fetch = (async (input: RequestInfo | URL) => {
    const url = String(input);
    if (url.includes('/api/github-updates')) {
      // Live primary backend behaviour on 2026-12-18: GitHub API access
      // from the cloud server fails, yet the proxy answers ok with the
      // caller's own version as "latest".
      return new Response(
        JSON.stringify({ ok: true, status: 'ok', latestVersion: '2.0.47', hasUpdate: false }),
        { status: 200, headers: { 'Content-Type': 'application/json' } }
      );
    }
    if (url.includes('api.github.com') || url.includes('raw.githubusercontent.com')) {
      return new Response('rate limited', { status: 403 });
    }
    if (url.includes('/api/github-download-files')) {
      downloadEndpointCalled = true;
      return new Response(JSON.stringify({ ok: true, downloadedFiles: [{ path: 'public/version.json', size: 120 }] }), { status: 200 });
    }
    return new Response('{}', { status: 200 });
  }) as typeof fetch;
  try {
    const outcome = await performInAppUpdate(
      {
        currentVersion: '2.0.47',
        latestVersion: '2.0.48',
        hasUpdate: true,
        releaseTitle: 'الإصدار v2.0.48',
        releaseNotes: 'إصلاح',
        exeDownloadUrl: 'https://github.com/yousfyousf/wfm/releases/download/latest-build/BalaghatTracker-Setup-x64.exe',
        apkDownloadUrl: 'https://github.com/yousfyousf/wfm/releases/download/latest-build/BalaghatTracker-Android.apk',
        publishedDate: '2026-12-17',
        checkedAt: '2026-12-18',
        source: 'github',
      },
      (p) => progressMessages.push(p.message)
    );
    assert.notEqual(outcome.mode, 'already_latest');
    assert.equal(outcome.updatedVersion, '2.0.48');
    assert.equal(downloadEndpointCalled, true);
    assert.ok(!progressMessages.some((m) => m.includes('محدث بالفعل')));
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test('mergeUpdateCheckResults keeps known 2.0.48 when install re-check comes back stale 2.0.47', () => {
  const known = {
    currentVersion: '2.0.47', latestVersion: '2.0.48', hasUpdate: true,
    releaseTitle: 'v2.0.48', releaseNotes: 'x',
    exeDownloadUrl: 'https://github.com/yousfyousf/wfm/releases/download/latest-build/BalaghatTracker-Setup-x64.exe',
    apkDownloadUrl: 'https://github.com/yousfyousf/wfm/releases/download/latest-build/BalaghatTracker-Android.apk',
    portableExeDownloadUrl: 'https://github.com/yousfyousf/wfm/releases/download/latest-build/BalaghatTracker-Portable-x64.exe',
    portableExeSizeBytes: 78116717,
    publishedDate: '2026-12-17', checkedAt: '2026-12-18', source: 'github' as const,
  };
  const stale = { ...known, latestVersion: '2.0.47', hasUpdate: false };
  const merged = mergeUpdateCheckResults(known, stale);
  assert.equal(merged.latestVersion, '2.0.48');
  assert.equal(merged.hasUpdate, true);
  assert.equal(merged.portableExeSizeBytes, 78116717);
});

test('preview direct fallback detects a same-version build when GitHub assets were refreshed', async () => {
  const originalFetch = globalThis.fetch;
  const assetUpdatedAt = '2026-12-21T00:15:00Z';
  globalThis.fetch = (async (input: RequestInfo | URL) => {
    const url = String(input);
    if (url.includes('/api/github-updates')) {
      return new Response('Unavailable', { status: 503 });
    }
    if (url.includes('/releases?per_page=30')) {
      return new Response(JSON.stringify([
        {
          tag_name: 'v2.0.96-preview.1',
          name: 'Preview v2.0.96',
          prerelease: true,
          draft: false,
          published_at: '2026-12-20T18:00:00Z',
          updated_at: '2026-12-20T18:10:00Z',
          assets: [
            {
              name: 'BalaghatTracker-Setup-x64.exe',
              size: 100,
              browser_download_url: 'https://github.com/yousfyousf/wfm/releases/download/v2.0.96-preview.1/BalaghatTracker-Setup-x64.exe',
              updated_at: assetUpdatedAt,
            },
            {
              name: 'BalaghatTracker-Android.apk',
              size: 200,
              browser_download_url: 'https://github.com/yousfyousf/wfm/releases/download/v2.0.96-preview.1/BalaghatTracker-Android.apk',
              updated_at: assetUpdatedAt,
            },
          ],
        },
      ]), { status: 200, headers: { 'Content-Type': 'application/json' } });
    }
    return new Response('Not Found', { status: 404 });
  }) as typeof fetch;

  try {
    const result = await checkAppUpdates('2.0.96', undefined, {
      forceGithub: true,
      channel: 'preview',
      localPublishedDate: '2026-12-20T18:00:00Z',
    });
    assert.equal(result.latestVersion, '2.0.96');
    assert.equal(result.hasUpdate, true);
    assert.equal(result.updateReason, 'newer_publish_date');
    assert.equal(result.publishedAt, assetUpdatedAt);
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test('preview proxy uses the stored installed timestamp to detect a newer same-semver build', async () => {
  const originalFetch = globalThis.fetch;
  const originalLocalStorage = Object.getOwnPropertyDescriptor(globalThis, 'localStorage');
  const storage = new Map<string, string>([
    ['balaghat_installed_published_at_v1', JSON.stringify({
      version: '2.0.95',
      publishedAt: '2026-12-19T18:00:00Z',
    })],
  ]);
  Object.defineProperty(globalThis, 'localStorage', {
    configurable: true,
    value: {
      getItem: (key: string) => storage.get(key) ?? null,
      setItem: (key: string, value: string) => storage.set(key, value),
      removeItem: (key: string) => storage.delete(key),
    },
  });
  let requestedUrl = '';
  globalThis.fetch = (async (input: RequestInfo | URL) => {
    requestedUrl = String(input);
    return new Response(JSON.stringify({
      ok: true,
      status: 'ok',
      latestVersion: '2.0.95',
      hasUpdate: true,
      updateReason: 'newer_publish_date',
      dateComparison: 'remote_newer',
      channel: 'preview',
      isPrerelease: true,
      publishedDate: '2026-12-20',
      publishedAt: '2026-12-20T18:00:00Z',
      exeDownloadUrl: 'https://github.com/yousfyousf/wfm/releases/download/preview-build/setup.exe',
      apkDownloadUrl: 'https://github.com/yousfyousf/wfm/releases/download/preview-build/app.apk',
    }), { status: 200, headers: { 'Content-Type': 'application/json' } });
  }) as typeof fetch;

  try {
    const result = await checkAppUpdates('2.0.95', undefined, {
      forceGithub: true,
      channel: 'preview',
    });
    const query = new URL(requestedUrl, 'https://wfm.test').searchParams;
    assert.equal(query.get('localPublishedDate'), '2026-12-19T18:00:00Z');
    assert.equal(result.hasUpdate, true);
    assert.equal(result.latestVersion, '2.0.95');
    assert.equal(result.updateReason, 'newer_publish_date');
    assert.equal(result.localPublishedDate, '2026-12-19T18:00:00Z');
  } finally {
    globalThis.fetch = originalFetch;
    if (originalLocalStorage) {
      Object.defineProperty(globalThis, 'localStorage', originalLocalStorage);
    } else {
      delete (globalThis as { localStorage?: Storage }).localStorage;
    }
  }
});

test('merging update checks never carries stable versions or assets into preview results', () => {
  const stable = {
    currentVersion: '2.0.95',
    latestVersion: '3.0.0',
    hasUpdate: true,
    releaseTitle: 'Stable release',
    releaseNotes: '',
    exeDownloadUrl: 'https://github.com/yousfyousf/wfm/releases/download/latest-build/stable.exe',
    apkDownloadUrl: 'https://github.com/yousfyousf/wfm/releases/download/latest-build/stable.apk',
    publishedDate: '2026-12-20',
    checkedAt: 'now',
    source: 'github' as const,
    channel: 'stable' as const,
  };
  const preview = {
    ...stable,
    latestVersion: '2.0.96',
    releaseTitle: 'Preview release',
    exeDownloadUrl: 'https://github.com/yousfyousf/wfm/releases/download/preview-build/preview.exe',
    apkDownloadUrl: 'https://github.com/yousfyousf/wfm/releases/download/preview-build/preview.apk',
    channel: 'preview' as const,
    isPrerelease: true,
  };

  const result = mergeUpdateCheckResults(stable, preview);
  assert.equal(result.channel, 'preview');
  assert.equal(result.latestVersion, '2.0.96');
  assert.match(result.exeDownloadUrl, /preview-build/);
  assert.match(result.apkDownloadUrl, /preview-build/);
});

test('preview checks reject an untagged stable proxy response and never use stable assets when prerelease assets are absent', async () => {
  const originalFetch = globalThis.fetch;
  const requestedUrls: string[] = [];
  globalThis.fetch = (async (input: RequestInfo | URL) => {
    const url = String(input);
    requestedUrls.push(url);
    if (url.includes('/api/github-updates')) {
      return new Response(JSON.stringify({
        ok: true,
        status: 'ok',
        latestVersion: '9.9.9',
        hasUpdate: true,
        channel: 'stable',
        exeDownloadUrl: 'https://github.com/yousfyousf/wfm/releases/download/latest-build/stable.exe',
        apkDownloadUrl: 'https://github.com/yousfyousf/wfm/releases/download/latest-build/stable.apk',
      }), { status: 200, headers: { 'Content-Type': 'application/json' } });
    }
    if (url.includes('/releases?per_page=30')) {
      return new Response(JSON.stringify([
        {
          tag_name: 'v2.0.96-preview.1',
          name: 'Preview v2.0.96',
          prerelease: true,
          draft: false,
          published_at: '2026-12-21T00:15:00Z',
          assets: [
            {
              name: 'BalaghatTracker-Setup-x64.exe',
              size: 100,
              browser_download_url: 'https://github.com/yousfyousf/wfm/releases/download/v2.0.96-preview.1/BalaghatTracker-Setup-x64.exe',
            },
          ],
        },
      ]), { status: 200, headers: { 'Content-Type': 'application/json' } });
    }
    return new Response('Not Found', { status: 404 });
  }) as typeof fetch;

  try {
    const result = await checkAppUpdates('2.0.95', undefined, {
      forceGithub: true,
      channel: 'preview',
    });
    assert.equal(result.channel, 'preview');
    assert.equal(result.latestVersion, '2.0.95');
    assert.equal(result.hasUpdate, false);
    assert.match(result.releaseTitle, /لا يوجد إصدار معاينة/);
    assert.match(result.exeDownloadUrl, /releases\/download\/preview-build\//);
    assert.match(result.apkDownloadUrl, /releases\/download\/preview-build\//);
    assert.doesNotMatch(result.exeDownloadUrl, /latest-build/);
    assert.doesNotMatch(result.apkDownloadUrl, /latest-build/);
    assert.ok(requestedUrls.some((url) => url.includes('/releases?per_page=30')));
  } finally {
    globalThis.fetch = originalFetch;
  }
});
