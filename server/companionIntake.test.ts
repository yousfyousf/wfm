import test from 'node:test';
import assert from 'node:assert/strict';
import {
  isCompanionGroupAllowed,
  looksLikeReportMessage,
  parseCompanionPayload,
  verifyCompanionDeviceKey,
} from './companionIntake';

const KEY = 'test-device-key-0123456789abcdef';

test('device key: only long configured keys verify, constant-time path', () => {
  const env = { COMPANION_DEVICE_KEY: KEY } as NodeJS.ProcessEnv;
  assert.equal(verifyCompanionDeviceKey(KEY, env), true);
  assert.equal(verifyCompanionDeviceKey('wrong-key-wrong-key-wrong', env), false);
  assert.equal(verifyCompanionDeviceKey(undefined, env), false);
  // Short keys are ignored entirely (never a weak shared secret).
  assert.equal(
    verifyCompanionDeviceKey('short', { COMPANION_DEVICE_KEY: 'short' } as NodeJS.ProcessEnv),
    false
  );
  assert.equal(verifyCompanionDeviceKey(KEY, {} as NodeJS.ProcessEnv), false);
  const multi = { COMPANION_DEVICE_KEYS: `other-key-0123456789abcdef01, ${KEY}` } as NodeJS.ProcessEnv;
  assert.equal(verifyCompanionDeviceKey(KEY, multi), true);
});

test('group allowlist normalizes Arabic variants; unset allows all', () => {
  const env = { COMPANION_GROUP_NAMES: 'بلاغات الروضة, بلاغات الشمال' } as NodeJS.ProcessEnv;
  assert.equal(isCompanionGroupAllowed('بلاغات الروضه', env), true);
  assert.equal(isCompanionGroupAllowed('جروب العائلة', env), false);
  assert.equal(isCompanionGroupAllowed('أي جروب', {} as NodeJS.ProcessEnv), true);
});

test('report-shaped filter: chatter ignored, incomplete reports pass', () => {
  assert.equal(looksLikeReportMessage('السلام عليكم، كيف الحال؟'), false);
  assert.equal(looksLikeReportMessage('تم 👍'), false);
  assert.equal(
    looksLikeReportMessage('بلاغ جديد\nأمر العمل: WO-12345\nالموقع: الروضة'),
    true
  );
  assert.equal(looksLikeReportMessage('الموقع: الروضة\nتسرب مياه قرب المدرسة'), true);
  assert.equal(looksLikeReportMessage('WO-98765'), true);
  assert.equal(looksLikeReportMessage('الموقع: الروضة'), false);
  assert.equal(
    looksLikeReportMessage('سجل قراءة فلوميتر\nالمنطقة: الروضة\nقبل: 1000\nبعد: 1250'),
    true
  );
});

test('payload parsing: batch, deterministic dedupe id, limits', () => {
  const body = {
    messages: [
      {
        groupName: 'بلاغات الروضة',
        senderName: 'أحمد',
        text: 'أمر العمل: WO-1\nالموقع: الروضة',
        postedAt: '2026-12-16T05:00:00.000Z',
      },
      { text: '' },
      { messageId: 'given-id', text: 'أمر العمل: WO-2\nالموقع: الشمال' },
    ],
  };
  const parsed = parseCompanionPayload(body);
  assert.equal(parsed.length, 2);
  assert.match(parsed[0].messageId, /^cmp_[0-9a-f]{32}$/);
  assert.equal(parsed[1].messageId, 'given-id');
  // Same notification re-delivered -> same id (server dedupes).
  assert.equal(parseCompanionPayload(body)[0].messageId, parsed[0].messageId);
  assert.deepEqual(parseCompanionPayload(null), []);
  assert.equal(parseCompanionPayload({ text: 'أمر العمل: WO-3' }).length, 1);
});
