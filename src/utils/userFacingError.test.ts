import assert from 'node:assert/strict';
import test from 'node:test';
import { CONNECTION_ERROR_AR, toUserFacingError } from './userFacingError';

const FALLBACK = 'تعذر تحميل البوستات الآن.';

test('collapses raw fetch + sync diagnostic banner to a short Arabic connection message', () => {
  const raw =
    'Failed to fetch ([web] GET https://service-123.asia-southeast1.run.app/api/profile?deviceId=dev_abc123 (NET_ERR: Failed to fetch))';
  const shown = toUserFacingError(raw, FALLBACK);
  assert.equal(shown, CONNECTION_ERROR_AR);
  assert.ok(!shown.includes('http'));
  assert.ok(!shown.includes('deviceId'));
});

test('collapses bare transport failures and HTTP codes', () => {
  assert.equal(toUserFacingError('Failed to fetch', FALLBACK), CONNECTION_ERROR_AR);
  assert.equal(toUserFacingError(new TypeError('NetworkError when attempting to fetch resource.'), FALLBACK), CONNECTION_ERROR_AR);
  assert.equal(toUserFacingError('انتهت مهلة الاتصال بالخادم', FALLBACK), CONNECTION_ERROR_AR);
  assert.equal(toUserFacingError('HTTP 503', FALLBACK), FALLBACK);
  assert.equal(toUserFacingError('upstream_busy', FALLBACK), FALLBACK);
  assert.equal(toUserFacingError('', FALLBACK), FALLBACK);
  assert.equal(toUserFacingError(null, FALLBACK), FALLBACK);
  assert.equal(toUserFacingError(undefined, FALLBACK), FALLBACK);
});

test('passes human Arabic server messages through unchanged', () => {
  const profanity = 'تعذر النشر: يحتوي البوست على كلمات محظورة أو غير لائقة وفق فلتر البوستات.';
  assert.equal(toUserFacingError(profanity, FALLBACK), profanity);
  const queued = 'لا يوجد اتصال — تم حفظ المنشور في صندوق الانتظار وسيُنشر فور عودة الاتصال.';
  assert.equal(toUserFacingError(queued, FALLBACK), queued);
});

test('does not leak raw English into the Arabic UI, and honors English UI', () => {
  assert.equal(toUserFacingError('Something unexpected happened', FALLBACK), FALLBACK);
  assert.equal(
    toUserFacingError('Failed to fetch', 'Failed to load posts feed.', true),
    'Could not connect to the server. Please try again later.'
  );
  assert.equal(
    toUserFacingError('Post blocked by Posts filter rules.', 'Could not publish post.', true),
    'Post blocked by Posts filter rules.'
  );
});

test('returns language-matched safe messages for raw transport errors in both UI languages', () => {
  const arabicFallback = 'تعذر حفظ البلاغ. يرجى المحاولة مرة أخرى.';
  const englishFallback = 'Could not save the report. Please try again.';
  const raw = '[web] POST https://api.example.test/report?deviceId=secret NET_ERR';

  const arabic = toUserFacingError(raw, arabicFallback, false);
  const english = toUserFacingError(raw, englishFallback, true);

  assert.equal(arabic, CONNECTION_ERROR_AR);
  assert.equal(english, 'Could not connect to the server. Please try again later.');
  assert.ok(!arabic.includes('api.example.test'));
  assert.ok(!english.includes('api.example.test'));
});

test('caps overly long messages so banners cannot overflow', () => {
  const long = `خطأ ${'طويل '.repeat(120)}`;
  const shown = toUserFacingError(long, FALLBACK);
  assert.ok(shown.length <= 220);
  assert.ok(shown.endsWith('…'));
});
