import test from 'node:test';
import assert from 'node:assert/strict';
import { createSocialStore, normalizeCanonicalPhoneDigits } from './socialStore';
import { getCustomProfanityRules, setCustomProfanityRules } from '../src/utils/profanityFilter';

test('normalizeCanonicalPhoneDigits standardizes Egyptian/Saudi/Arabic-numeral numbers', () => {
  assert.equal(normalizeCanonicalPhoneDigits('٠٥٠١٢٣٤٥٦٧'), '966501234567');
  assert.equal(normalizeCanonicalPhoneDigits('+966 50 123 4567'), '966501234567');
  assert.equal(normalizeCanonicalPhoneDigits('00966501234567'), '966501234567');
});

test('cross-device author can update and delete their own post via matching phone number', () => {
  const store = createSocialStore();

  const created = store.createPost({
    deviceId: 'dev_A',
    operatorName: 'أحمد',
    operatorPhone: '0501234567',
    text: 'منشور تجريبي للمتابعة',
  });

  // Same user on a different device (dev_B) with equivalent phone format
  const updatedRes = store.updatePost({
    postId: created.id,
    callerKey: 'dev_B',
    callerDeviceId: 'dev_B',
    callerPhone: '+966501234567',
    text: 'منشور محدّث بنجاح',
  });
  assert.equal(updatedRes.ok, true);
  assert.equal(updatedRes.status, 200);
  assert.equal(updatedRes.post?.text, 'منشور محدّث بنجاح');

  // Unrelated user cannot delete
  const forbiddenDel = store.deletePost({
    postId: created.id,
    callerKey: 'dev_C',
    callerDeviceId: 'dev_C',
    callerPhone: '0599999999',
  });
  assert.equal(forbiddenDel.ok, false);
  assert.equal(forbiddenDel.status, 403);

  // Author on dev_B can delete
  const allowedDel = store.deletePost({
    postId: created.id,
    callerKey: 'dev_B',
    callerDeviceId: 'dev_B',
    callerPhone: '+966501234567',
  });
  assert.equal(allowedDel.ok, true);
  assert.equal(store.listPosts().length, 0);
});

test('chat messages enforce runtime profanity filter and support owner update/delete', () => {
  const previousRules = getCustomProfanityRules();
  try {
    setCustomProfanityRules({
      blockedWords: ['كلمة_محظورة_اختبار'],
      allowedWords: [],
    });

    const store = createSocialStore();
    assert.throws(
      () =>
        store.sendMessage({
          callerKey: 'phone_966501111111',
          senderName: 'سعد',
          recipientKey: 'phone_966502222222',
          recipientName: 'خالد',
          text: 'هذا النص يحتوي على كلمة_محظورة_اختبار مرفوضة',
        }),
      /ألفاظ مسيئة/
    );

    const msg = store.sendMessage({
      callerKey: 'phone_966501111111',
      senderName: 'سعد',
      recipientKey: 'phone_966502222222',
      recipientName: 'خالد',
      text: 'رسالة عمل سليمة',
    });

    const badEdit = store.updateChatMessage({
      messageId: msg.id,
      text: 'تعديل فيه كلمة_محظورة_اختبار',
    });
    assert.equal(badEdit.ok, false);
    assert.equal(badEdit.status, 400);

    const goodEdit = store.updateChatMessage({
      messageId: msg.id,
      text: 'رسالة عمل محدّثة',
    });
    assert.equal(goodEdit.ok, true);
    assert.equal(goodEdit.message?.text, 'رسالة عمل محدّثة');

    assert.equal(store.deleteChatMessage(msg.id), true);
    assert.equal(store.listAllChatMessages().length, 0);
  } finally {
    setCustomProfanityRules(previousRules);
  }
});
