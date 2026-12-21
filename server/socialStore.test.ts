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

test('cross-device author can update own post, but only owner dashboard can delete any post', () => {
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

  // Even the author cannot delete: deletion is owner-dashboard only
  const authorDel = store.deletePost({
    postId: created.id,
    callerKey: 'dev_B',
    callerDeviceId: 'dev_B',
    callerPhone: '+966501234567',
  });
  assert.equal(authorDel.ok, false);
  assert.equal(authorDel.status, 403);
  assert.equal(store.listPosts().length, 1);

  const allowedDel = store.deletePost({
    postId: created.id,
    callerKey: 'owner',
    isOwner: true,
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
    assert.equal(store.listAllChatMessages().length, 1);
    assert.equal(store.listAllChatMessages()[0].hiddenForEveryoneAt !== undefined, true);
    assert.equal(store.listAllChatMessages()[0].text, 'رسالة عمل محدّثة');
  } finally {
    setScopedProfanityRules({
      posts: { enabled: true, blockedWords: previousRules.blockedWords, allowedWords: previousRules.allowedWords },
      chat: { enabled: true, blockedWords: previousRules.blockedWords, allowedWords: previousRules.allowedWords },
    });
  }
});

test('group access, per-user hides, global hides, owner recovery, and restart persistence', async () => {
  const fs = await import('node:fs');
  const os = await import('node:os');
  const path = await import('node:path');
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'wfm-social-groups-'));
  const files = {
    profilesFilePath: path.join(dir, 'social-profiles.json'),
    postsFilePath: path.join(dir, 'social-posts.json'),
    chatsFilePath: path.join(dir, 'social-chats.json'),
    commentsFilePath: path.join(dir, 'social-comments.json'),
  };
  const store = createSocialStore(files);
  store.upsertProfile({ callerKey: 'usr_a', deviceId: 'dev_a', operatorName: 'أحمد' });
  store.upsertProfile({ callerKey: 'usr_b', deviceId: 'dev_b', operatorName: 'سارة' });
  const group = store.createGroup({ callerKey: 'usr_a', title: 'فريق البلاغات', memberKeys: ['usr_b'] });

  assert.equal(store.listThreadsForCaller('usr_a').some((thread) => thread.groupId === group.id), true);
  assert.equal(store.listThreadsForCaller('usr_b').some((thread) => thread.groupId === group.id), true);
  assert.equal(store.listThreadsForCaller('usr_outside').some((thread) => thread.groupId === group.id), false);
  assert.equal(store.getGroupMessages({ callerKey: 'usr_outside', groupId: group.id }).status, 403);

  const message = store.sendGroupMessage({
    callerKey: 'usr_a', groupId: group.id, text: 'تحديث للمجموعة', clientTempId: 'group-send-1',
  });
  assert.equal(store.getGroupMessages({ callerKey: 'usr_b', groupId: group.id }).messages[0]?.id, message.id);
  assert.equal(store.getGroupMessages({ callerKey: 'usr_outside', groupId: group.id }).messages.length, 0);

  assert.equal(store.hideChatMessage({ messageId: message.id, callerKey: 'usr_b', scope: 'me' }).ok, true);
  assert.equal(store.getGroupMessages({ callerKey: 'usr_b', groupId: group.id }).messages.length, 0);
  assert.equal(store.getGroupMessages({ callerKey: 'usr_a', groupId: group.id }).messages.length, 1);
  assert.deepEqual(store.listAllChatMessages()[0].hiddenForMeBy, ['usr_b']);
  assert.equal(store.hideChatMessage({ messageId: message.id, callerKey: 'usr_b', scope: 'everyone' }).status, 403);

  assert.equal(store.hideChatMessage({ messageId: message.id, callerKey: 'usr_a', scope: 'everyone' }).ok, true);
  assert.equal(store.getGroupMessages({ callerKey: 'usr_a', groupId: group.id }).messages.length, 0);
  assert.equal(store.getGroupMessages({ callerKey: 'usr_b', groupId: group.id }).messages.length, 0);
  assert.ok(store.listGroupsForOwner()[0].participants.some((member) => member.name === 'سارة'));
  assert.ok(store.listAllChatMessages()[0].hiddenForEveryoneAt);
  assert.equal(store.restoreChatMessage(message.id).ok, true);
  assert.equal(store.listAllChatMessages()[0].hiddenForEveryoneAt, undefined);
  assert.deepEqual(store.listAllChatMessages()[0].hiddenForMeBy, []);

  await store.flushPersistence();
  const restarted = createSocialStore(files);
  assert.equal(restarted.listThreadsForCaller('usr_b').some((thread) => thread.groupId === group.id), true);
  assert.equal(restarted.getGroupMessages({ callerKey: 'usr_b', groupId: group.id }).messages[0]?.id, message.id);
  assert.equal(restarted.listAllChatMessages()[0].text, 'تحديث للمجموعة');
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

test('ensureWelcomePost seeds once, preserves owner edits across restarts, and never resurrects after owner deletion', () => {
  const store = createSocialStore();
  assert.equal(store.listPosts().length, 0);

  assert.match(WELCOME_PINNED_POST_TEXT, /إدارة نظام المتابعة/);
  assert.match(WELCOME_PINNED_POST_TEXT, /سرعة التقارير اليومية/);

  const w1 = store.ensureWelcomePost();
  const w2 = store.ensureWelcomePost();
  assert.ok(w1 && w2);
  assert.equal(w1.id, WELCOME_PINNED_POST_ID);
  assert.equal(w1.authorName, 'إدارة نظام المتابعة');
  assert.equal(w1.isPinned, true);
  assert.equal(w1.text, WELCOME_PINNED_POST_TEXT);
  assert.equal(w2.id, w1.id);
  assert.equal(store.listPosts().length, 1);

  // Owner edit must survive ensureWelcomePost (restart/update) unchanged
  store.updatePost({
    postId: WELCOME_PINNED_POST_ID,
    callerKey: 'system_admin',
    isOwner: true,
    text: 'نص ترحيبي عدّله المالك',
  });
  const migrated = store.ensureWelcomePost();
  assert.ok(migrated);
  assert.equal(migrated.id, WELCOME_PINNED_POST_ID);
  assert.equal(migrated.text, 'نص ترحيبي عدّله المالك');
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


test('posts keep title (incl. title-only) across reload from disk files', async () => {
  const fs = await import('node:fs');
  const os = await import('node:os');
  const path = await import('node:path');
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'wfm-social-'));
  const files = {
    profilesFilePath: path.join(dir, 'social-profiles.json'),
    postsFilePath: path.join(dir, 'social-posts.json'),
    chatsFilePath: path.join(dir, 'social-chats.json'),
    commentsFilePath: path.join(dir, 'social-comments.json'),
  };
  const a = createSocialStore(files);
  a.createPost({ isOwner: true, title: 'عنوان فقط', text: '' });
  a.createPost({ deviceId: 'd1', operatorName: 'سعد', title: 'عنوان ونص', text: 'محتوى' });
  await a.flushPersistence();
  const b = createSocialStore(files); // simulated server restart
  const titles = b.listPosts().map((p) => p.title).sort();
  assert.deepEqual(titles, ['عنوان فقط', 'عنوان ونص']);
});

test('durable adapter: data survives new instance, deletions never resurrect from stale snapshot, owner-only comment delete', async () => {
  const backing = new Map<string, unknown>();
  const adapter = {
    load: async () => Object.fromEntries(backing),
    save: async (collection: string, data: unknown) => { backing.set(collection, JSON.parse(JSON.stringify(data))); },
  };
  const a = createSocialStore({ durableAdapter: adapter });
  await a.initDurable();
  const post = a.createPost({ deviceId: 'd1', operatorName: 'سعد', title: 'بوست دائم', text: 'يبقى بعد التحديث' });
  const msg = a.sendMessage({ callerKey: 'usr_a', senderName: 'سعد', recipientKey: 'usr_b', recipientName: 'خالد', text: 'رسالة دائمة' });
  const comment = a.addComment({ postId: post.id, callerKey: 'usr_a', callerName: 'سعد', text: 'تعليق' });
  await a.flushPersistence();

  // New server instance (deploy/restart) with empty local state
  const b = createSocialStore({ durableAdapter: adapter });
  await b.initDurable();
  assert.equal(b.listPosts().some((p) => p.id === post.id && p.title === 'بوست دائم'), true);
  assert.equal(b.listAllChatMessages().some((m) => m.id === msg.id), true);

  // Author cannot delete own comment; owner can
  assert.equal(b.deleteComment({ commentId: comment.id, postId: post.id, callerKey: 'usr_a' }).ok, false);
  assert.equal(b.deleteComment({ commentId: comment.id, postId: post.id, callerKey: 'owner', isOwner: true }).ok, true);
  // Owner deletes post; stale instance A still holds it in memory
  assert.equal(b.deletePost({ postId: post.id, callerKey: 'owner', isOwner: true }).ok, true);
  await b.flushPersistence();
  await a.refreshFromDurable(true);
  assert.equal(a.listPosts().some((p) => p.id === post.id), false);
  // Stale A writing something else must not resurrect the deleted post
  a.createPost({ deviceId: 'd2', operatorName: 'خالد', text: 'بوست آخر' });
  await a.flushPersistence();
  const c = createSocialStore({ durableAdapter: adapter });
  await c.initDurable();
  assert.equal(c.listPosts().some((p) => p.id === post.id), false);
  assert.equal(c.listPosts().some((p) => p.text === 'بوست آخر'), true);
});
