import assert from 'node:assert/strict';
import test from 'node:test';
import {
  buildFlowmeterWorkspaceRecord,
  findDuplicateFlowmeterRecord,
  flowmeterCommandHelpText,
  isFlowmeterCommand,
  isReportCommand,
  parseFlowmeterCommand,
  looksLikeReportMessage,
} from './whatsappCommands.ts';
import { mergeFlowmeterTemplateReports } from '../src/utils/flowmeterMonthlyTemplate.ts';
import { createUserApprovalStore, hashDeviceSecret } from './telemetryStore.ts';

test('flowmeter command: labelled and compact forms compute quantity', () => {
  const labelled = parseFlowmeterCommand(
    'سجل قراءة فلوميتر\nالمنطقة: الروضة الجديدة\nقبل: ١٠٠٠\nبعد: 1250.5\nالتاريخ: 16/12/2026',
    { todayIso: '2026-12-16' }
  );
  assert.equal(labelled.ok, true, JSON.stringify(labelled));
  assert.deepEqual(labelled.data, {
    region: 'الروضة الجديدة',
    before: 1000,
    after: 1250.5,
    quantity: 250.5,
    date: '2026-12-16',
  });
  const compact = parseFlowmeterCommand('سجل قراءة الروضه الجديده قبل 10 بعد 60 تاريخ اليوم', {
    todayIso: '2026-12-16',
  });
  assert.equal(compact.ok, true, JSON.stringify(compact));
  assert.equal(compact.data?.quantity, 50);
  assert.equal(isFlowmeterCommand('سجل قراءة فلوميتر قبل 1 بعد 2'), true);
  assert.equal(isReportCommand('سجل بلاغ جديد'), true);
  assert.equal(isFlowmeterCommand('مرحباً كيف الحال'), false);
});

test('flowmeter command: missing, negative, unknown region, bad date are explained', () => {
  const missing = parseFlowmeterCommand('سجل قراءة فلوميتر\nالمنطقة: الروضة الجديدة', {
    todayIso: '2026-12-16',
  });
  assert.equal(missing.ok, false);
  assert.deepEqual(missing.missing, ['قراءة قبل', 'قراءة بعد', 'التاريخ']);
  assert.ok(flowmeterCommandHelpText(missing).includes('البيانات الناقصة'));

  const negativeQty = parseFlowmeterCommand(
    'سجل قراءة\nالمنطقة: الروضة الجديدة\nقبل: 500\nبعد: 400\nالتاريخ: 2026-12-16'
  );
  assert.equal(negativeQty.ok, false);
  assert.ok(negativeQty.errors.join(' ').includes('الكمية المحسوبة سالبة'));

  const negativeReading = parseFlowmeterCommand(
    'سجل قراءة\nالمنطقة: الروضة الجديدة\nقبل: -5\nبعد: 400\nالتاريخ: 2026-12-16'
  );
  assert.equal(negativeReading.ok, false);
  assert.ok(negativeReading.errors.join(' ').includes('سالبة'));

  const unknown = parseFlowmeterCommand(
    'سجل قراءة\nالمنطقة: مدينة غير موجودة\nقبل: 1\nبعد: 2\nالتاريخ: 2026-12-16'
  );
  assert.equal(unknown.ok, false);
  assert.ok(unknown.errors.join(' ').includes('غير موجودة'));

  const badDate = parseFlowmeterCommand(
    'سجل قراءة\nالمنطقة: الروضة الجديدة\nقبل: 1\nبعد: 2\nالتاريخ: 2026-02-31'
  );
  assert.equal(badDate.ok, false);
});

test('flowmeter command: duplicate detection + record + client grid merge', () => {
  const parsed = parseFlowmeterCommand(
    'سجل قراءة فلوميتر\nالمنطقة: القاعية\nقبل: 10\nبعد: 60\nالتاريخ: 2026-12-16'
  );
  assert.ok(parsed.data);
  const record = buildFlowmeterWorkspaceRecord(parsed.data!, {
    operatorPhone: '966551111111',
  }) as { location: string; operationDate: string; customValues: Record<string, string> };
  assert.equal(record.customValues.flowmeter_quantity, '50');
  assert.ok(findDuplicateFlowmeterRecord([record], parsed.data!));
  assert.equal(
    findDuplicateFlowmeterRecord([record], { ...parsed.data!, date: '2026-12-17' }),
    null
  );
  const { data, merged } = mergeFlowmeterTemplateReports({}, [record]);
  assert.equal(merged, 1);
  assert.equal(data['2026-12']?.['القاعية']?.['2026-12-16']?.after, 60);
  // Manual entry is never overwritten by a synced record.
  const manual = {
    '2026-12': { 'القاعية': { '2026-12-16': { before: 1, after: 2 } } },
  };
  const again = mergeFlowmeterTemplateReports(manual, [record]);
  assert.equal(again.merged, 0);
  assert.equal(again.data['2026-12']?.['القاعية']?.['2026-12-16']?.after, 2);
});

test('approvals survive via durable adapter (republish with wiped files)', async () => {
  const collections = new Map<string, unknown>();
  const adapter = {
    loadCollection: async (name: string) => collections.get(name) ?? null,
    save: async (name: string, data: unknown) => {
      collections.set(name, JSON.parse(JSON.stringify(data)));
    },
  };
  const first = createUserApprovalStore({ durableAdapter: adapter });
  await first.initDurable();
  first.requestAccess({
    userKey: 'dev_durable',
    deviceId: 'dev_durable',
    operatorName: 'أحمد محمد',
    operatorPhone: '0551111111',
    deviceSecretHash: hashDeviceSecret('a'.repeat(64)),
    password: 'correct horse battery',
  });
  first.approveUser('dev_durable', 'owner@example.com');
  await first.flushPersistence();

  // New instance, no local file (Cloud Run republish): approval + password
  // + bound device all come back from durable storage.
  const second = createUserApprovalStore({ durableAdapter: adapter });
  await second.initDurable();
  const entry = second.getByDeviceId('dev_durable');
  assert.equal(entry?.status, 'approved');
  assert.ok(entry?.publicId);
  assert.equal(second.verifyPassword(entry!, 'correct horse battery'), true);
  assert.equal(second.verifyDeviceSecret(entry!, 'a'.repeat(64), 'dev_durable'), true);
});

test('looksLikeReportMessage: report-shaped chat only', () => {
  assert.equal(looksLikeReportMessage('أمر العمل: WO-123 الموقع: الروضة'), true);
  assert.equal(looksLikeReportMessage('الموقع: الروضة نوع البلاغ: تسرب عداد'), true);
  assert.equal(looksLikeReportMessage('صباح الخير يا شباب'), false);
  assert.equal(looksLikeReportMessage(''), false);
});

test('approvals refresh from durable: user registered on another instance appears', async () => {
  const collections = new Map<string, unknown>();
  const adapter = {
    loadCollection: async (name: string) => collections.get(name) ?? null,
    save: async (name: string, data: unknown) => {
      collections.set(name, JSON.parse(JSON.stringify(data)));
    },
  };
  const dashboardInstance = createUserApprovalStore({ durableAdapter: adapter });
  await dashboardInstance.initDurable();
  assert.equal(dashboardInstance.listRequests().length, 0);
  const appInstance = createUserApprovalStore({ durableAdapter: adapter });
  await appInstance.initDurable();
  appInstance.requestAccess({
    userKey: 'dev_other_instance',
    deviceId: 'dev_other_instance',
    operatorName: 'يوسف أحمد',
    operatorPhone: '0552222222',
    deviceSecretHash: hashDeviceSecret('b'.repeat(64)),
  });
  await appInstance.flushPersistence();
  await dashboardInstance.refreshFromDurable();
  assert.equal(dashboardInstance.listRequests().length, 1);
  assert.equal(dashboardInstance.listRequests()[0].operatorName, 'يوسف أحمد');
});
