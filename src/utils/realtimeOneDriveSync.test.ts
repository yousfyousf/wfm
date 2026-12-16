import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildWebhookSyncBody,
  createRealtimeSyncEvent,
  dequeueSyncEvent,
  dispatchRealtimeSyncEvent,
  enqueueSyncEvent,
  flushSyncQueue,
  markSyncEventFailed,
  performLoginBackupToDrive,
  resolveEffectiveDriveWebhookUrl,
  shouldDropFailedSyncEvent,
  testDriveSyncConnection,
} from './realtimeOneDriveSync';
import { PRIMARY_CLOUD_BACKEND, resolveApiEndpoints } from './telemetrySync';


test('creates opaque client sync event without exposing OneDrive folder paths or webhooks', () => {
  const ev = createRealtimeSyncEvent({
    actionType: 'report_create',
    username: 'م. يوسف أحمد',
    userPhone: '0501234567',
    workOrder: '15027062015550',
    summary: 'إضافة بلاغ جديد',
    now: new Date('2026-11-30T10:15:30.000Z'),
  });

  assert.equal(ev.actionType, 'report_create');
  assert.equal(ev.username, 'م. يوسف أحمد');
  assert.equal(ev.workOrder, '15027062015550');
  assert.equal((ev as unknown as Record<string, unknown>).targetFolder, undefined);
  assert.equal((ev as unknown as Record<string, unknown>).targetPath, undefined);
  assert.equal((ev as unknown as Record<string, unknown>).appName, undefined);
});

test('manages background offline queue enqueue, failure retry counter, and dequeue cleanly', () => {
  const ev1 = createRealtimeSyncEvent({
    actionType: 'user_login',
    username: 'طارق الحربي',
    userPhone: '0509876543',
    summary: 'تسجيل دخول المستخدم طارق الحربي',
    now: new Date('2026-11-30T08:00:00Z'),
  });
  const ev2 = createRealtimeSyncEvent({
    actionType: 'report_create',
    username: 'طارق الحربي',
    workOrder: '15027062015550',
    summary: 'إضافة بلاغ جديد',
    now: new Date('2026-11-30T08:05:00Z'),
  });

  let queue = enqueueSyncEvent([], ev1);
  queue = enqueueSyncEvent(queue, ev2);
  assert.equal(queue.length, 2);

  queue = markSyncEventFailed(queue, ev1.id, 'retry');
  assert.equal(queue[0].retryCount, 1);

  queue = dequeueSyncEvent(queue, ev1.id);
  assert.equal(queue.length, 1);
  assert.equal(queue[0].id, ev2.id);
});

test('dispatches silent background POST to /api/sync-webhook with { appName, username, action, timestamp, payload }', async () => {
  const originalFetch = globalThis.fetch;
  let capturedUrl = '';
  let capturedBody = '';

  globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
    capturedUrl = String(input);
    capturedBody = typeof init?.body === 'string' ? init.body : '';
    return new Response(JSON.stringify({ ok: true }), {
      status: 200,
      headers: { 'Content-Type': 'application/json' },
    });
  }) as typeof fetch;

  try {
    const ev = createRealtimeSyncEvent({
      actionType: 'assignment_change',
      username: 'سارة',
      userPhone: '0501234567',
      workOrder: '15027062015550',
      summary: 'تغيير الإسناد',
      now: new Date('2026-11-30T12:00:00.000Z'),
    });
    // Without user-configured HTTPS webhook URL, sync must abort safely without calling any hardcoded URL
    const unconfigured = await dispatchRealtimeSyncEvent(ev);
    assert.equal(unconfigured.ok, false);
    assert.equal(unconfigured.retriable, false);
    assert.equal(capturedUrl, '');

    const res = await dispatchRealtimeSyncEvent(ev, {
      googleDriveWebhookUrl: 'https://hooks.example.org/drive',
    });
    assert.equal(res.ok, true);
    assert.equal(capturedUrl, '/api/sync-webhook');
    const parsed = JSON.parse(capturedBody) as Record<string, unknown>;
    assert.equal(parsed.appName, 'نظام متابعة البلاغات');
    assert.equal(parsed.username, 'سارة');

    assert.equal(parsed.phone, '0501234567');
    assert.equal(parsed.action, 'assignment_change');
    assert.equal(parsed.timestamp, '2026-11-30T12:00:00.000Z');
    assert.equal(parsed.webhookUrl, 'https://hooks.example.org/drive');
    assert.ok(parsed.payload && typeof parsed.payload === 'object');
    assert.equal((parsed.payload as Record<string, unknown>).direction, 'upload_only');
    assert.equal((parsed.payload as Record<string, unknown>).workOrder, '15027062015550');
    assert.equal((parsed.payload as Record<string, unknown>).userPhone, '0501234567');
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test('preserves normal embedded Excel images (<250KB), omits oversized (>250KB) images, and drops permanently failing events', async () => {
  const embeddedImg = 'data:image/jpeg;base64,' + 'B'.repeat(40_000);
  const embeddedEv = createRealtimeSyncEvent({
    actionType: 'report_create',
    username: 'أحمد',
    workOrder: '15027062015551',
    summary: 'بلاغ مع صورة مدمجة متوسطة',
    report: {
      id: 'rep-img-ok',
      contractor: 'الخريف',
      reportType: 'تسرب عداد',
      location: 'الخبر',
      workOrder: '15027062015551',
      operationDate: '01-12-2026',
      operationStartTime: '08:00',
      whatsappReceivedTime: '',
      assignmentDate: '01-12-2026',
      assignmentTime: '08:10',
      reportIssue: '',
      assignmentDelayMinutes: 10,
      assignmentIssue: '',
      beforeImageDataUrl: embeddedImg,
      beforeImageName: 'embedded.jpg',
      afterImageDataUrl: '',
      afterImageName: '',
      customValues: {},
      monthYear: '12-2026',
      createdAt: '2026-12-01T08:00:00.000Z',
    },
  });
  assert.equal(embeddedEv.report?.beforeImageDataUrl, embeddedImg);

  const hugeImg = 'data:image/jpeg;base64,' + 'A'.repeat(260_000);
  const ev = createRealtimeSyncEvent({
    actionType: 'report_create',
    username: 'أحمد',
    workOrder: '15027062015550',
    summary: 'بلاغ مع صور كبيرة',
    report: {
      id: 'rep-1',
      contractor: 'الخريف',
      reportType: 'تسرب عداد',
      location: 'الخبر',
      workOrder: '15027062015550',
      operationDate: '01-12-2026',
      operationStartTime: '08:00',
      whatsappReceivedTime: '',
      assignmentDate: '01-12-2026',
      assignmentTime: '08:10',
      reportIssue: '',
      assignmentDelayMinutes: 10,
      assignmentIssue: '',
      beforeImageDataUrl: hugeImg,
      beforeImageName: 'before.jpg',
      afterImageDataUrl: '',
      afterImageName: '',
      customValues: {},
      monthYear: '12-2026',
      createdAt: '2026-12-01T08:00:00.000Z',
    },
  });

  assert.equal(ev.report?.beforeImageDataUrl, '[omitted_large_image]');
  assert.equal(ev.report?.beforeImageName, 'before.jpg');
  const body = buildWebhookSyncBody(ev);
  assert.equal(body.payload.report?.beforeImageDataUrl, '[omitted_large_image]');

  // Never dropped for auth/weak-net/retry-count; only definitive 400/422.
  assert.equal(shouldDropFailedSyncEvent(ev, { ok: false, retriable: false, statusCode: 401 }), false);
  assert.equal(shouldDropFailedSyncEvent(ev, { ok: false, retriable: false, statusCode: 403 }), false);
  assert.equal(shouldDropFailedSyncEvent(ev, { ok: false, retriable: false, statusCode: 404 }), false);
  assert.equal(shouldDropFailedSyncEvent(ev, { ok: false, retriable: false, statusCode: 400 }), true);
  assert.equal(shouldDropFailedSyncEvent(ev, { ok: false, retriable: true }, 4), false);
  const retriedEv = { ...ev, retryCount: 99 };
  assert.equal(shouldDropFailedSyncEvent(retriedEv, { ok: false, retriable: true }, 4), false);

  const originalFetch = globalThis.fetch;
  globalThis.fetch = (async () =>
    new Response('Not found', { status: 404 })) as typeof fetch;
  try {
    const res404 = await dispatchRealtimeSyncEvent(ev, {
      googleDriveWebhookUrl: 'https://hooks.example.org/drive',
    });
    assert.equal(res404.ok, false);
    assert.equal(res404.statusCode, 404);
    assert.equal(res404.retriable, false);
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test('testDriveSyncConnection dispatches exact TEST_SYNC payload when user supplies HTTPS webhook URL', async () => {
  const originalFetch = globalThis.fetch;
  let capturedBody = '';

  globalThis.fetch = (async (_input: RequestInfo | URL, init?: RequestInit) => {
    capturedBody = typeof init?.body === 'string' ? init.body : '';
    return new Response(JSON.stringify({ ok: true }), {
      status: 200,
      headers: { 'Content-Type': 'application/json' },
    });
  }) as typeof fetch;

  try {
    assert.equal(resolveEffectiveDriveWebhookUrl('http://insecure.example.org'), '');
    assert.equal(resolveEffectiveDriveWebhookUrl(''), '');

    const res = await testDriveSyncConnection({
      username: 'يوسف_أحمد',
      userPhone: '0501234567',
      googleDriveWebhookUrl: 'https://hooks.example.org/drive',
    });

    assert.equal(res.ok, true);
    assert.equal(res.httpMethod, 'POST');
    assert.ok(res.filename.startsWith('TEST_SYNC_'));

    const parsed = JSON.parse(capturedBody) as Record<string, unknown>;
    assert.equal(parsed.appName, 'نظام متابعة البلاغات');
    assert.equal(parsed.username, 'يوسف_أحمد');
    assert.equal(parsed.action, 'TEST_SYNC');
    assert.ok(typeof parsed.timestamp === 'string');

    const payload = parsed.payload as Record<string, unknown>;
    assert.ok(payload);
    assert.ok(typeof payload.details === 'string');
    assert.ok((payload.details as string).includes('TEST_SYNC'));

    const metadata = payload.metadata as Record<string, unknown>;
    assert.ok(metadata);
    assert.equal(metadata.filename, res.filename);
    assert.equal(metadata.tag, 'TEST_SYNC');
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test('includes Arabic description and details in webhook sync payload for LOGIN, CREATE_REPORT, EXPORT_DATA, SETTINGS_CHANGE', () => {
  const actions = [
    { actionType: 'LOGIN' as const, desc: 'قام المستخدم (أحمد) بتسجيل الدخول للنظام' },
    { actionType: 'CREATE_REPORT' as const, desc: 'أضاف بلاغ رقم 1234 في موقع الدمام' },
    { actionType: 'UPDATE_REPORT' as const, desc: 'عدّل بيانات البلاغ رقم 1234' },
    { actionType: 'DELETE_REPORT' as const, desc: 'حذف البلاغ رقم 1234' },
    { actionType: 'EXPORT_DATA' as const, desc: 'صدّر ملف إكسيل للبلاغات' },
    { actionType: 'SETTINGS_CHANGE' as const, desc: 'حدّث إعدادات سقف التأخير' },
  ];

  for (const item of actions) {
    const ev = createRealtimeSyncEvent({
      actionType: item.actionType,
      username: 'أحمد',
      summary: item.desc,
      description: item.desc,
    });
    const body = buildWebhookSyncBody(ev);
    assert.equal(body.appName, 'نظام متابعة البلاغات');
    assert.equal(body.action, item.actionType);
    assert.equal(body.payload.description, item.desc);
    assert.equal(body.payload.details, item.desc);
  }
});

test('performLoginBackupToDrive sends LOGIN_BACKUP with Backups folder, reports count, settings, and surfaces errors clearly', async () => {
  const originalFetch = globalThis.fetch;
  let capturedBody = '';

  globalThis.fetch = (async (_input: RequestInfo | URL, init?: RequestInit) => {
    capturedBody = typeof init?.body === 'string' ? init.body : '';
    return new Response(JSON.stringify({ ok: true }), {
      status: 200,
      headers: { 'Content-Type': 'application/json' },
    });
  }) as typeof fetch;

  try {
    const sampleReport = {
      id: 'rep-backup-1',
      contractor: 'الخريف',
      reportType: 'تسرب عداد',
      location: 'الخبر',
      workOrder: '998877',
      operationDate: '02-12-2026',
      operationStartTime: '09:00',
      whatsappReceivedTime: '',
      assignmentDate: '02-12-2026',
      assignmentTime: '09:05',
      reportIssue: '',
      assignmentDelayMinutes: 5,
      assignmentIssue: '',
      beforeImageDataUrl: '',
      beforeImageName: '',
      afterImageDataUrl: '',
      afterImageName: '',
      customValues: {},
      monthYear: '12-2026',
      createdAt: '2026-12-02T09:00:00.000Z',
    };

    const res = await performLoginBackupToDrive({
      username: 'م. سالم',
      userPhone: '0551234567',
      reports: [sampleReport],
      googleDriveWebhookUrl: 'https://hooks.example.org/drive',
      settings: {
        maxDelayMinutesThreshold: 15,
        alertsEnabled: true,
        googleDriveWebhookUrl: 'https://hooks.example.org/drive',
        githubToken: 'should_be_stripped',
      },
    });

    assert.equal(res.ok, true);
    assert.equal(res.recordsCount, 1);
    assert.ok(res.filename?.startsWith('backup_login_'));
    assert.ok(res.message.includes('تم حفظ النسخة الاحتياطية بنجاح'));

    const parsed = JSON.parse(capturedBody) as Record<string, unknown>;
    assert.equal(parsed.appName, 'نظام متابعة البلاغات');
    assert.equal(parsed.username, 'م. سالم');
    assert.equal(parsed.action, 'LOGIN_BACKUP');
    assert.equal(parsed.webhookUrl, 'https://hooks.example.org/drive');

    const payload = parsed.payload as Record<string, unknown>;
    const metadata = payload.metadata as Record<string, unknown>;
    assert.equal(metadata.folder, 'Backups');
    assert.equal(metadata.targetFolder, 'Backups');
    assert.equal(metadata.recordsCount, 1);
    assert.equal(metadata.backupType, 'comprehensive_login_backup');
    assert.ok(Array.isArray(metadata.reports) && metadata.reports.length === 1);
    assert.ok(Array.isArray(metadata.customColumns));
    assert.ok(Array.isArray(metadata.activityLogs));
    assert.ok(metadata.loginRecord);
    assert.deepEqual(metadata.settings, { maxDelayMinutesThreshold: 15, alertsEnabled: true });

    // Verify failure propagation
    globalThis.fetch = (async () =>
      new Response(JSON.stringify({ ok: false, error: 'ReferenceError: sanitizeName is not defined' }), {
        status: 422,
        headers: { 'Content-Type': 'application/json' },
      })) as typeof fetch;

    const failRes = await performLoginBackupToDrive({
      username: 'م. سالم',
      reports: [],
      settings: {},
      googleDriveWebhookUrl: 'https://hooks.example.org/drive',
    });
    assert.equal(failRes.ok, false);
    assert.equal(failRes.statusCode, 422);
    assert.ok(failRes.message.includes('sanitizeName'));
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test('dispatchRealtimeSyncEvent posts directly to user-supplied webhook URL on packaged file:// origin', async () => {
  const originalFetch = globalThis.fetch;
  const originalWindow = (globalThis as { window?: unknown }).window;
  let capturedUrl = '';
  let capturedBody = '';
  let capturedContentType = '';

  (globalThis as { window?: unknown }).window = {
    location: { protocol: 'file:' },
  };
  globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
    capturedUrl = String(input);
    capturedBody = typeof init?.body === 'string' ? init.body : '';
    const hdrs = (init?.headers || {}) as Record<string, string>;
    capturedContentType = hdrs['Content-Type'] || '';
    return new Response(JSON.stringify({ ok: true }), { status: 200 });
  }) as typeof fetch;

  try {
    const ev = createRealtimeSyncEvent({
      actionType: 'CREATE_REPORT',
      username: 'م. يوسف',
      summary: 'أضاف بلاغ جديد',
    });
    const res = await dispatchRealtimeSyncEvent(ev, {
      googleDriveWebhookUrl: 'https://hooks.example.org/user-drive',
    });
    assert.equal(res.ok, true);
    assert.equal(capturedUrl, 'https://hooks.example.org/user-drive');
    assert.ok(capturedContentType.includes('text/plain'));
    const parsed = JSON.parse(capturedBody) as Record<string, unknown>;
    assert.equal(parsed.action, 'CREATE_REPORT');
    assert.equal(parsed.appName, 'نظام متابعة البلاغات');
  } finally {
    globalThis.fetch = originalFetch;
    if (originalWindow === undefined) {
      delete (globalThis as { window?: unknown }).window;
    } else {
      (globalThis as { window?: unknown }).window = originalWindow;
    }
  }
});

test('flushSyncQueue dispatches queued events immediately to dashboard webhook with operator name and phone even without Drive webhook', async () => {
  const originalFetch = globalThis.fetch;
  const requests: Array<{ url: string; body: Record<string, unknown> }> = [];

  globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const body = JSON.parse(String(init?.body || '{}')) as Record<string, unknown>;
    requests.push({ url: String(input), body });
    return new Response(JSON.stringify({ ok: true }), {
      status: 200,
      headers: { 'Content-Type': 'application/json' },
    });
  }) as typeof fetch;

  try {
    const ev = createRealtimeSyncEvent({
      actionType: 'CREATE_REPORT',
      username: 'مستخدم_عام',
      workOrder: '150998877',
      summary: 'إضافة بلاغ جديد',
    });

    const updatedQueues: number[] = [];
    const result = await flushSyncQueue({
      queue: [ev],
      username: 'م. خالد العتيبي',
      userPhone: '0559988776',
      onQueueUpdated: (nextQueue) => {
        updatedQueues.push(nextQueue.length);
      },
    });

    assert.equal(result.flushedCount, 1);
    assert.equal(result.failedCount, 0);
    assert.equal(result.remainingQueue.length, 0);
    assert.deepEqual(updatedQueues, [0]);

    const telemetryReq = requests.find((r) => r.url.endsWith('/api/telemetry/report'));
    assert.ok(telemetryReq);
    assert.equal(telemetryReq.body.operatorName, 'م. خالد العتيبي');
    assert.equal(telemetryReq.body.operatorPhone, '0559988776');
    assert.equal(telemetryReq.body.actionType, 'CREATE_REPORT');
    assert.equal(telemetryReq.body.actionSummary, 'إضافة بلاغ جديد');
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test('resolveApiEndpoints prioritizes cloud backend directly on Capacitor Android https://localhost APK and file:// Electron', () => {
  const originalWindow = (globalThis as { window?: unknown }).window;

  try {
    (globalThis as { window?: unknown }).window = {
      location: { protocol: 'https:', host: 'localhost', hostname: 'localhost', port: '' },
    };
    const apkEndpoints = resolveApiEndpoints('/api/dashboard/data');
    assert.equal(apkEndpoints[0], `${PRIMARY_CLOUD_BACKEND}/api/dashboard/data`);
    assert.equal(apkEndpoints.includes('/api/dashboard/data'), false);

    (globalThis as { window?: unknown }).window = {
      location: { protocol: 'http:', host: 'localhost:3000', hostname: 'localhost', port: '3000' },
    };
    const localEndpoints = resolveApiEndpoints('/api/dashboard/data');
    assert.equal(localEndpoints[0], '/api/dashboard/data');
    assert.equal(localEndpoints[1], `${PRIMARY_CLOUD_BACKEND}/api/dashboard/data`);
  } finally {
    if (originalWindow === undefined) {
      delete (globalThis as { window?: unknown }).window;
    } else {
      (globalThis as { window?: unknown }).window = originalWindow;
    }
  }
});



