import test from 'node:test';
import assert from 'node:assert/strict';

test('update modal never claims up-to-date when GitHub is newer (2.0.40 vs 2.0.45, hasUpdate false)', async () => {
  const React = (await import('react')).default;
  const { renderToString } = await import('react-dom/server');
  const { AppUpdateModal } = await import('./AppUpdateModal');
  const html = renderToString(
    React.createElement(AppUpdateModal, {
      isOpen: true,
      isChecking: false,
      onClose: () => undefined,
      onCheckAgain: () => undefined,
      onRunInAppUpdate: async () => undefined,
      updateInfo: {
        currentVersion: '2.0.40',
        latestVersion: '2.0.45',
        // Stale/skipped result: this used to render "البرنامج محدث" with
        // no install button despite the newer GitHub version.
        hasUpdate: false,
        isSkippedVersion: true,
        releaseTitle: 'الإصدار v2.0.45',
        releaseNotes: 'تحسينات جديدة',
        exeDownloadUrl: 'https://github.com/yousfyousf/wfm/releases/download/latest-build/BalaghatTracker-Setup-x64.exe',
        apkDownloadUrl: 'https://github.com/yousfyousf/wfm/releases/download/latest-build/BalaghatTracker-Android.apk',
        exeSizeBytes: 81.5 * 1024 * 1024,
        publishedDate: '2026-12-17',
        checkedAt: '2026-12-17',
        source: 'github' as const,
      },
    })
  );
  assert.match(html, /data-testid="in-app-update-now-btn"/);
  assert.match(html, /يتوفر إصدار جديد من البرنامج/);
  assert.doesNotMatch(html, /البرنامج محدث — لا توجد تحديثات جديدة/);
  assert.doesNotMatch(html, /البرنامج محدث بالكامل/);
});

test('update modal still says up-to-date when versions really match', async () => {
  const React = (await import('react')).default;
  const { renderToString } = await import('react-dom/server');
  const { AppUpdateModal } = await import('./AppUpdateModal');
  const html = renderToString(
    React.createElement(AppUpdateModal, {
      isOpen: true,
      isChecking: false,
      onClose: () => undefined,
      updateInfo: {
        currentVersion: '2.0.45',
        latestVersion: '2.0.45',
        hasUpdate: false,
        releaseTitle: 'الإصدار v2.0.45',
        releaseNotes: '',
        exeDownloadUrl: '/api/download-exe',
        apkDownloadUrl: '/api/download-apk',
        publishedDate: '2026-12-17',
        checkedAt: '2026-12-17',
        source: 'github' as const,
      },
    })
  );
  assert.match(html, /البرنامج محدث — لا توجد تحديثات جديدة/);
  assert.doesNotMatch(html, /data-testid="in-app-update-now-btn"/);
});
