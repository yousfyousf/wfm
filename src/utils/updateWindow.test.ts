import test from 'node:test';
import assert from 'node:assert/strict';
import {
  cleanReleaseNotes,
  formatUpdateEta,
  formatUpdateSpeed,
  parseGitHubAssetDigest,
} from './operatorProfile';

test('update window: speed and ETA are human-readable', () => {
  assert.equal(formatUpdateSpeed(512 * 1024, 'ar'), '512 كيلو/ث');
  assert.equal(formatUpdateSpeed(2.5 * 1048576, 'en'), '2.5 MB/s');
  assert.equal(formatUpdateSpeed(0), null);
  assert.equal(formatUpdateEta(45, 'ar'), 'متبقي ~45 ثانية');
  assert.equal(formatUpdateEta(125, 'ar'), 'متبقي ~2 دقيقة و5 ثانية');
  assert.equal(formatUpdateEta(3720, 'en'), '~1h 2m left');
  assert.equal(formatUpdateEta(null), null);
});

test('update window: release notes markdown is cleaned', () => {
  const cleaned = cleanReleaseNotes(
    '## ما الجديد\n- **إصلاح** `المزامنة`\n- [رابط](https://example.com)\n\n\n- بند أخير'
  );
  assert.equal(cleaned, 'ما الجديد\n• إصلاح المزامنة\n• رابط\n• بند أخير');
  assert.equal(cleanReleaseNotes(''), '');
  assert.equal(cleanReleaseNotes(undefined), '');
});

test('update window: only well-formed GitHub SHA-256 digests are trusted', () => {
  const hex = 'a'.repeat(64);
  assert.equal(parseGitHubAssetDigest(`sha256:${hex}`), hex);
  assert.equal(parseGitHubAssetDigest(`sha256:${'A'.repeat(64)}`), hex);
  assert.equal(parseGitHubAssetDigest('sha256:xyz'), undefined);
  assert.equal(parseGitHubAssetDigest(undefined), undefined);
  assert.equal(parseGitHubAssetDigest(42), undefined);
});
