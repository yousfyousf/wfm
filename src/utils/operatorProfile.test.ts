import test from 'node:test';
import assert from 'node:assert/strict';
import {
  checkAppUpdates,
  compareSemver,
  normalizePhoneNumber,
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

test('compareSemver accurately detects newer, equal, and older versions', () => {
  assert.ok(compareSemver('1.0.0', '1.0.1') > 0);
  assert.ok(compareSemver('1.0.0', '1.1.0') > 0);
  assert.ok(compareSemver('1.0.0', '2.0.0') > 0);
  assert.equal(compareSemver('1.0.0', '1.0.0'), 0);
  assert.ok(compareSemver('1.1.0', '1.0.9') < 0);
  assert.ok(compareSemver('v1.0.0', 'v1.0.5') > 0);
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

test('checkAppUpdates reads ./version.json first and detects server update without hitting GitHub when valid', async () => {
  const originalFetch = globalThis.fetch;
  let requestedUrls: string[] = [];
  globalThis.fetch = (async (input: RequestInfo | URL) => {
    const url = String(input);
    requestedUrls.push(url);
    if (url.includes('version.json')) {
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
    throw new Error(`Unexpected fallback fetch to ${url}`);
  }) as typeof fetch;

  try {
    const newer = await checkAppUpdates('1.0.0');
    assert.equal(newer.hasUpdate, true);
    assert.equal(newer.latestVersion, '1.2.5');
    assert.equal(newer.exeDownloadUrl, '/api/download-exe?v=1.2.5');
    assert.equal(newer.apkDownloadUrl, '/api/download-apk?v=1.2.5');
    assert.deepEqual(requestedUrls, ['./version.json']);

    requestedUrls = [];
    const equal = await checkAppUpdates('1.2.5');
    assert.equal(equal.hasUpdate, false);
    assert.equal(equal.latestVersion, '1.2.5');
    assert.deepEqual(requestedUrls, ['./version.json']);
  } finally {
    globalThis.fetch = originalFetch;
  }
});

