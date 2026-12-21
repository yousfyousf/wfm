import test from 'node:test';
import assert from 'node:assert/strict';
import { hasCloudOcrConsent } from './aiVisionConsent';

test('cloud OCR server consent accepts only an explicit per-request boolean', () => {
  assert.equal(hasCloudOcrConsent({ cloudConsent: true }), true);
  assert.equal(hasCloudOcrConsent({ cloudConsent: false }), false);
  assert.equal(hasCloudOcrConsent({ cloudConsent: 'true' }), false);
  assert.equal(hasCloudOcrConsent({}), false);
  assert.equal(hasCloudOcrConsent(null), false);
  assert.equal(hasCloudOcrConsent([]), false);
});
