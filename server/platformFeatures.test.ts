import test from 'node:test';
import assert from 'node:assert/strict';
import {
  createUserWorkspacesStore,
  normalizeCanonicalPhoneForMatch,
} from '../server/telemetryStore';
import { createTemplatesStore, toPublicSharedTemplate } from '../server/templatesStore';
import { createSocialStore, resolveCanonicalUserKey } from '../server/socialStore';
import { createGitHubUpdatesClient } from '../server/githubUpdates';
import {
  isSqlConfigured,
  isTransientPoolDisconnectError,
  attachPoolErrorHandler,
  createPool,
  getDb,
} from '../src/db/index';
import { createWebhookSyncClient } from '../server/webhookSync';

test('user deletion is isolated locally while owner dashboard_only and dashboard_and_user deletion work properly', () => {
  const wsStore = createUserWorkspacesStore();

  // 1. User syncs 2 reports
  wsStore.upsertWorkspace({
    deviceId: 'dev_u1',
    operatorName: 'أحمد محمد',
    operatorPhone: '0551234567',
    programName: 'نظام متابعة البلاغات',
    reports: [
      { id: 'rep_1', workOrder: 'WO-1' },
      { id: 'rep_2', workOrder: 'WO-2' },
    ],
  });

  // 2. Normal user deletes rep_1 locally and syncs snapshot containing only rep_2:
  // Dashboard MUST still preserve rep_1 (additive preservation)!
  const afterLocalDelete = wsStore.upsertWorkspace({
    deviceId: 'dev_u1',
    operatorName: 'أحمد محمد',
    operatorPhone: '0551234567',
    reports: [{ id: 'rep_2', workOrder: 'WO-2' }],
  });
  assert.equal(afterLocalDelete.reportsCount, 2);

  // 3. Owner deletes rep_1 using 'dashboard_only'
  const delDashOnly = wsStore.deleteWorkspaceReport({
    userKey: afterLocalDelete.userKey,
    reportId: 'rep_1',
    mode: 'dashboard_only',
  });
  assert.equal(delDashOnly.ok, true);
  assert.equal(delDashOnly.removed, true);
  assert.equal(delDashOnly.workspace!.reports.length, 1);
  // dashboard_only must NOT queue deletion on user's device!
  assert.equal(delDashOnly.workspace!.pendingDualDeleteIds || undefined, undefined);

  // Even if user re-syncs stale rep_1, dashboard tombstone keeps it hidden from dashboard
  const resyncAfterDashOnly = wsStore.upsertWorkspace({
    deviceId: 'dev_u1',
    operatorName: 'أحمد محمد',
    operatorPhone: '0551234567',
    reports: [
      { id: 'rep_1', workOrder: 'WO-1' },
      { id: 'rep_2', workOrder: 'WO-2' },
    ],
  });
  assert.equal(resyncAfterDashOnly.reportsCount, 1);
  assert.equal(wsStore.getWorkspace(resyncAfterDashOnly.userKey)?.reports[0].id, 'rep_2');

  // 4. Owner deletes rep_2 using 'dashboard_and_user'
  const delDual = wsStore.deleteWorkspaceReport({
    userKey: afterLocalDelete.userKey,
    reportId: 'rep_2',
    mode: 'dashboard_and_user',
  });
  assert.equal(delDual.ok, true);
  assert.deepEqual(delDual.workspace!.pendingDualDeleteIds, ['rep_2']);

  // Next user sync receives pendingDualDeleteIds = ['rep_2']
  const syncAckTrigger = wsStore.upsertWorkspace({
    deviceId: 'dev_u1',
    operatorName: 'أحمد محمد',
    operatorPhone: '0551234567',
    reports: [{ id: 'rep_2', workOrder: 'WO-2' }],
  });
  assert.deepEqual(syncAckTrigger.pendingDualDeleteIds, ['rep_2']);
  assert.equal(syncAckTrigger.reportsCount, 0);

  // Once user ACKs, queue is cleared
  wsStore.ackDualDeletes(afterLocalDelete.userKey, ['rep_2']);
  const wsAfterAck = wsStore.getWorkspace(afterLocalDelete.userKey);
  assert.equal(wsAfterAck?.pendingDualDeleteIds, undefined);
});

test('restoreByIdentity normalizes Saudi phone variants and Arabic numerals and strictly isolates per user', () => {
  const wsStore = createUserWorkspacesStore();

  assert.equal(normalizeCanonicalPhoneForMatch('٠٥٥١٢٣٤٥٦٧'), '966551234567');
  assert.equal(normalizeCanonicalPhoneForMatch('+966 55 123 4567'), '966551234567');

  wsStore.upsertWorkspace({
    deviceId: 'dev_a',
    operatorName: 'خالد علي',
    operatorPhone: '0551234567',
    programName: 'نظام الضخ',
    reports: [{ id: 'rep_khaled', workOrder: 'WO-777' }],
  });

  wsStore.upsertWorkspace({
    deviceId: 'dev_b',
    operatorName: 'سعيد حسن',
    operatorPhone: '0509998888',
    reports: [{ id: 'rep_saeed', workOrder: 'WO-888' }],
  });

  // Restore using +966 format & Arabic spaces
  const matchKhaled = wsStore.restoreByIdentity({
    operatorName: '  خالد علي ',
    operatorPhone: '+966 55 123 4567',
  });
  assert.equal(matchKhaled.matched, true);
  assert.equal(matchKhaled.reports.length, 1);
  assert.equal(matchKhaled.reports[0].id, 'rep_khaled');
  assert.equal(matchKhaled.programName, 'نظام الضخ');

  // Wrong phone for Khaled must NOT match or leak Saeed's data
  const mismatch = wsStore.restoreByIdentity({
    operatorName: 'خالد علي',
    operatorPhone: '0509998888',
  });
  assert.equal(mismatch.matched, false);
  assert.equal(mismatch.reports.length, 0);
});

test('templatesStore isolates operational data, manages active visibility, and tracks user trials', () => {
  const store = createTemplatesStore();

  const created = store.createTemplate({
    name: 'قالب كميات الضخ اليومي',
    description: 'قالب واجهة لمتابعة الآبار بدون بيانات',
    category: 'pumping',
    programName: 'نظام مراقبة كميات الضخ',
    columnTitles: { المقاول: 'المحطة' },
    customColumns: [{ id: 'c1', name: 'قراءة العداد', type: 'number' }],
    excelStyle: { presetId: 'zebra', headerColor: '#0F766E' },
    // Simulate unwanted private/operational payloads sent accidentally
    reports: [{ id: 'leak' }],
    bio: 'private bio',
    avatarDataUrl: 'data:image/png;base64,AAA',
    createdByName: 'مهندس طارق',
    createdByPhone: '0554443332',
    createdByDeviceId: 'dev_t1',
  } as unknown as Parameters<typeof store.createTemplate>[0]);

  assert.equal((created as unknown as Record<string, unknown>).reports, undefined);
  assert.equal((created as unknown as Record<string, unknown>).bio, undefined);
  assert.equal((created as unknown as Record<string, unknown>).avatarDataUrl, undefined);

    // A newly shared template must NOT be force-activated for anyone:
    // it starts inactive (hidden from the public gallery) until the owner
    // explicitly enables it in the dashboard, and each user then chooses
    // whether to apply it («كل قالب على روحه»).
    assert.equal(created.isActive, false);
    assert.equal(
      store.listPublicTemplates().some((t) => t.id === created.id),
      false
    );

    // Owner explicitly enables it → becomes visible in the public gallery.
    const activated = store.updateTemplate(created.id, { isActive: true });
    assert.equal(activated?.isActive, true);
    assert.equal(
      store.listPublicTemplates().some((t) => t.id === created.id),
      true
    );

    // Trial tracking (only possible once a user chooses to try/apply it)
  const tried = store.recordTrial(created.id, {
    deviceId: 'dev_u9',
    operatorName: 'محمد',
    operatorPhone: '0551112223',
  });
  assert.equal(tried?.trialsCount, 1);
  assert.equal(tried?.triedBy.length, 1);

  const pub = toPublicSharedTemplate(tried!);
  assert.equal((pub as unknown as Record<string, unknown>).triedBy, undefined);
  assert.equal((pub as unknown as Record<string, unknown>).createdByPhone, undefined);

  // Built-in Gazala Water Distribution template is available by default
  assert.ok(
    store.listPublicTemplates().some((t) => t.id === 'builtin_al_ghazalah_water_distribution')
  );

  // Disabling template hides it from public list while keeping it in owner list
  store.updateTemplate(created.id, { isActive: false, name: 'قالب الضخ المعتمد' });
  assert.equal(
    store.listPublicTemplates().some((t) => t.id === created.id),
    false
  );
  const updatedOwnerCopy = store.listOwnerTemplates().find((t) => t.id === created.id);
  assert.ok(updatedOwnerCopy);
  assert.equal(updatedOwnerCopy.name, 'قالب الضخ المعتمد');
});

test('socialStore enforces author-only post edits/deletes and strict 1-to-1 participant chat isolation', () => {
  const social = createSocialStore();

  const aliceKey = resolveCanonicalUserKey({ operatorPhone: '0550001111', deviceId: 'dev_a' });
  const bobKey = resolveCanonicalUserKey({ operatorPhone: '0550002222', deviceId: 'dev_b' });
  const charlieKey = resolveCanonicalUserKey({ operatorPhone: '0550003333', deviceId: 'dev_c' });

  social.upsertProfile({
    deviceId: 'dev_a',
    operatorName: 'أليس',
    operatorPhone: '0550001111',
    bio: 'مهندسة متابعة',
  });

  const post = social.createPost({
    deviceId: 'dev_a',
    operatorName: 'أليس',
    operatorPhone: '0550001111',
    text: 'تحديث ميداني جديد',
  });

  // Bob cannot edit or delete Alice's post
  const bobEdit = social.updatePost({
    postId: post.id,
    callerKey: bobKey,
    callerDeviceId: 'dev_b',
    text: 'محاولة تعديل',
  });
  assert.equal(bobEdit.ok, false);
  assert.equal(bobEdit.status, 403);

  // Alice can edit her own post
  const aliceEdit = social.updatePost({
    postId: post.id,
    callerKey: aliceKey,
    callerDeviceId: 'dev_a',
    text: 'تحديث ميداني معدل',
  });
  assert.equal(aliceEdit.ok, true);
  assert.equal(aliceEdit.post?.text, 'تحديث ميداني معدل');

  // Strict 1-to-1 chat isolation + idempotent clientTempId
  const msg1 = social.sendMessage({
    callerKey: aliceKey,
    senderName: 'أليس',
    recipientKey: bobKey,
    recipientName: 'بوب',
    text: 'مرحباً بوب',
    clientTempId: 'tmp_1',
  });
  const msgDup = social.sendMessage({
    callerKey: aliceKey,
    senderName: 'أليس',
    recipientKey: bobKey,
    recipientName: 'بوب',
    text: 'مرحباً بوب',
    clientTempId: 'tmp_1',
  });
  assert.equal(msg1.id, msgDup.id);

  // Charlie MUST see 0 threads and 0 messages from Alice <-> Bob
  assert.equal(social.listThreadsForCaller(charlieKey).length, 0);
  assert.equal(social.getThreadMessages({ callerKey: charlieKey, peerKey: bobKey }).length, 0);
  assert.equal(social.getThreadMessages({ callerKey: bobKey, peerKey: aliceKey }).length, 1);

  // Mark read clears Bob's unread count
  assert.equal(social.listThreadsForCaller(bobKey)[0].unreadCount, 1);
  social.markThreadRead(bobKey, aliceKey);
  assert.equal(social.listThreadsForCaller(bobKey)[0].unreadCount, 0);
});

test('githubUpdates reads exact EXE & APK release asset sizes and published date', async () => {
  const client = createGitHubUpdatesClient({
    getEnv: () => ({ GITHUB_REPO: 'yousfyousf/wfm' }),
    fetchImpl: (async (url: string) => {
      if (url.includes('/releases/latest')) {
        return new Response(
          JSON.stringify({
            tag_name: 'v2.1.0',
            name: 'الإصدار 2.1.0',
            body: 'تحسينات شاملة',
            published_at: '2026-12-05T14:30:00Z',
            assets: [
              {
                name: 'wfm-setup-2.1.0.exe',
                size: 84_500_120,
                browser_download_url: 'https://github.com/yousfyousf/wfm/releases/download/v2.1.0/wfm-setup-2.1.0.exe',
              },
              {
                name: 'wfm-android-2.1.0.apk',
                size: 14_250_000,
                browser_download_url: 'https://github.com/yousfyousf/wfm/releases/download/v2.1.0/wfm-android-2.1.0.apk',
              },
            ],
          }),
          { status: 200 }
        );
      }
      return new Response('{}', { status: 404 });
    }) as typeof fetch,
  });

  const res = await client.checkLatestFromGitHub({ currentVersion: '2.0.0' });
  assert.equal(res.ok, true);
  assert.equal(res.latestVersion, '2.1.0');
  assert.equal(res.hasUpdate, true);
  assert.equal(res.exeSizeBytes, 84_500_120);
  assert.equal(res.apkSizeBytes, 14_250_000);
  assert.equal(res.publishedDate, '2026-12-05');
});

test('SQL pool handles unconfigured environments gracefully and recovers quietly from transient idle disconnects', () => {
  assert.equal(isSqlConfigured({}), false);
  assert.equal(isSqlConfigured({ SQL_HOST: '   ' }), false);
  assert.equal(isSqlConfigured({ SQL_HOST: '127.0.0.1' }), true);

  // When SQL_HOST is unset in local dev, pool creation returns null cleanly instead of throwing
  const prevSqlHost = process.env.SQL_HOST;
  delete process.env.SQL_HOST;
  try {
    assert.equal(createPool(), null);
    assert.equal(getDb(), null);
  } finally {
    if (prevSqlHost !== undefined) process.env.SQL_HOST = prevSqlHost;
  }

  assert.equal(
    isTransientPoolDisconnectError(new Error('Connection terminated unexpectedly')),
    true
  );
  assert.equal(isTransientPoolDisconnectError({ code: '57P01', message: 'admin shutdown' }), true);
  assert.equal(isTransientPoolDisconnectError(new Error('syntax error')), false);

  // attachPoolErrorHandler handles idle client errors safely and resets pool handle
  let errorListener: ((err: Error) => void) | undefined;
  let resetCalls = 0;
  attachPoolErrorHandler(
    {
      on: ((event: string, fn: (err: Error) => void) => {
        if (event === 'error') errorListener = fn;
      }) as unknown as NonNullable<ReturnType<typeof createPool>>['on'],
    },
    () => {
      resetCalls += 1;
    }
  );
  assert.ok(errorListener);
  assert.doesNotThrow(() => errorListener!(new Error('Connection terminated unexpectedly')));
  assert.equal(resetCalls, 1);
});

test('webhookSync falls back safely when unconfigured and blocks client webhookUrl unless opted in', async () => {
  const unconfiguredClient = createWebhookSyncClient({
    getEnv: () => ({}),
    fetchImpl: (async () => {
      throw new Error('fetch should not be called');
    }) as typeof fetch,
  });

  const outcome = await unconfiguredClient.sendActionWebhook({
    action: 'test_action',
    webhookUrl: 'https://evil.example.com/hook',
  });
  assert.equal(outcome.ok, true);
  assert.equal(outcome.configured, false);
});
