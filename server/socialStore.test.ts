import test from 'node:test';
import assert from 'node:assert/strict';
import {
  WELCOME_PINNED_POST_ID,
  WELCOME_PINNED_POST_TEXT,
  createSocialStore,
  normalizeCanonicalPhoneDigits,
} from './socialStore';
import {
  getCustomProfanityRules,
  getScopedProfanityRules,
  setCustomProfanityRules,
  setScopedProfanityRules,
} from '../src/utils/profanityFilter';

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
      /فلتر المحادثات/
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
    setScopedProfanityRules({
      posts: { enabled: true, blockedWords: previousRules.blockedWords, allowedWords: previousRules.allowedWords },
      chat: { enabled: true, blockedWords: previousRules.blockedWords, allowedWords: previousRules.allowedWords },
    });
  }
});

test('createSocialStore enforces separate posts vs chat filter scopes and deduplicates offline post retries via clientTempId', () => {
  const prevScoped = getScopedProfanityRules();
  try {
    setScopedProfanityRules({
      posts: { enabled: true, blockedWords: ['ممنوع_بوست'], allowedWords: [] },
      chat: { enabled: true, blockedWords: ['ممنوع_شات'], allowedWords: [] },
    });

    const store = createSocialStore();

    // Post filter blocks post-specific word while chat allows it
    assert.throws(
      () =>
        store.createPost({
          deviceId: 'dev_1',
          operatorName: 'فني',
          text: 'تجربة ممنوع_بوست هنا',
        }),
      /فلتر البوستات/
    );
    const chatWithPostWord = store.sendMessage({
      callerKey: 'phone_966501111111',
      senderName: 'فني',
      recipientKey: 'phone_966502222222',
      recipientName: 'مشرف',
      text: 'كلمة ممنوع_بوست مسموحة في المحادثة',
    });
    assert.ok(chatWithPostWord.id);

    // Offline outbox flush deduplication on clientTempId
    const first = store.createPost({
      deviceId: 'dev_1',
      operatorName: 'فني',
      operatorPhone: '0501111111',
      text: 'بوست من طابور عدم الاتصال',
      clientTempId: 'offline_temp_1',
    });
    const duplicate = store.createPost({
      deviceId: 'dev_1',
      operatorName: 'فني',
      operatorPhone: '0501111111',
      text: 'بوست من طابور عدم الاتصال',
      clientTempId: 'offline_temp_1',
    });
    assert.equal(first.id, duplicate.id);
    assert.equal(store.listPosts().length, 1);
  } finally {
    setScopedProfanityRules(prevScoped);
  }
});

test('ensureWelcomePost seeds pinned welcome post once without duplicates, enforces official copy, and updates legacy posts in-place', () => {
  const store = createSocialStore();
  assert.equal(store.listPosts().length, 0);

  assert.match(WELCOME_PINNED_POST_TEXT, /إدارة نظام المتابعة/);
  assert.match(WELCOME_PINNED_POST_TEXT, /سرعة التقارير اليومية/);

  const w1 = store.ensureWelcomePost();
  const w2 = store.ensureWelcomePost();
  assert.equal(w1.id, WELCOME_PINNED_POST_ID);
  assert.equal(w1.authorName, 'إدارة نظام المتابعة');
  assert.equal(w1.isPinned, true);
  assert.equal(w1.text, WELCOME_PINNED_POST_TEXT);
  assert.equal(w2.id, w1.id);
  assert.equal(store.listPosts().length, 1);

  // Legacy welcome post updated via ensureWelcomePost migrates cleanly in-place
  store.updatePost({
    postId: WELCOME_PINNED_POST_ID,
    callerKey: 'system_admin',
    isOwner: true,
    text: 'نص قديم للترحيب',
  });
  const migrated = store.ensureWelcomePost();
  assert.equal(migrated.id, WELCOME_PINNED_POST_ID);
  assert.equal(migrated.authorName, 'إدارة نظام المتابعة');
  assert.equal(migrated.text, WELCOME_PINNED_POST_TEXT);
  assert.equal(store.listPosts().length, 1);

  const userPost = store.createPost({
    deviceId: 'dev_user',
    operatorName: 'محمد',
    text: 'تحديث جديد بعد الترحيب',
  });
  const feed = store.listPosts();
  assert.equal(feed.length, 2);
  assert.equal(feed[0].id, WELCOME_PINNED_POST_ID);
  assert.equal(feed[0].isPinned, true);
  assert.equal(feed[1].id, userPost.id);

  // Regular user cannot delete pinned welcome post
  const delAttempt = store.deletePost({
    postId: WELCOME_PINNED_POST_ID,
    callerKey: 'dev_user',
    callerDeviceId: 'dev_user',
    isOwner: false,
  });
  assert.equal(delAttempt.ok, false);
  assert.equal(delAttempt.status, 403);
});

test('owner dashboard can publish complete posts and add/change/remove images when editing', () => {
  const store = createSocialStore();
  const imgA = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==';
  const imgB = 'data:image/jpeg;base64,/9j/4AAQSkZJRgABAQEASABIAAD/';

  const created = store.createPost({
    deviceId: 'owner_dashboard',
    operatorName: 'إدارة نظام المتابعة',
    title: 'إعلان هام للمشغلين',
    text: 'يرجى تحديث قراءات الفولوميتر قبل الساعة 5 مساءً',
    imageDataUrl: imgA,
    isPinned: true,
    isOwner: true,
  });

  assert.equal(created.title, 'إعلان هام للمشغلين');
  assert.equal(created.imageDataUrl, imgA);
  assert.equal(created.isPinned, true);

  // Change image & title on existing post
  const replaced = store.updatePost({
    postId: created.id,
    callerKey: 'owner_dashboard',
    isOwner: true,
    title: 'إعلان محدّث',
    imageDataUrl: imgB,
  });
  assert.equal(replaced.ok, true);
  assert.equal(replaced.post?.title, 'إعلان محدّث');
  assert.equal(replaced.post?.imageDataUrl, imgB);

  // Remove image from existing post
  const removed = store.updatePost({
    postId: created.id,
    callerKey: 'owner_dashboard',
    isOwner: true,
    removeImage: true,
  });
  assert.equal(removed.ok, true);
  assert.equal(removed.post?.imageDataUrl, undefined);

  // Add image back to existing text-only post
  const addedBack = store.updatePost({
    postId: created.id,
    callerKey: 'owner_dashboard',
    isOwner: true,
    imageDataUrl: imgA,
  });
  assert.equal(addedBack.ok, true);
  assert.equal(addedBack.post?.imageDataUrl, imgA);
});

