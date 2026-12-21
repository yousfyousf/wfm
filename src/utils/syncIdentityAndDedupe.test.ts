import test from 'node:test';
import assert from 'node:assert/strict';
import {
  areIdentitiesStrictlyEqual,
  bindRecordToAccount,
  buildCanonicalAccountKey,
  classifyIncomingReport,
  computeAccountSnapshotDigest,
  deduplicateRecordsStrict,
  mergeAccountDeltaRecords,
  normalizeAccountPhone,
} from './syncIdentityAndDedupe';

const SAMPLE_PNG =
  'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==';

const makeReport = (overrides: Record<string, unknown> = {}) => ({
  id: 'rep-1',
  contractor: 'الخريف',
  reportType: 'تسرب عداد',
  location: 'حائل',
  workOrder: '15027062015550',
  operationDate: '10-12-2026',
  operationStartTime: '08:00',
  whatsappReceivedTime: '',
  assignmentDate: '10-12-2026',
  assignmentTime: '08:10',
  reportIssue: '',
  assignmentDelayMinutes: 10,
  assignmentIssue: '',
  beforeImageDataUrl: '',
  beforeImageName: '',
  afterImageDataUrl: '',
  afterImageName: '',
  customValues: {},
  monthYear: '12-2026',
  createdAt: '2026-12-10T08:10:00.000Z',
  ...overrides,
});

test('normalizes Arabic-Indic digits and Saudi phone formats to build strict canonical (name + phone) account keys', () => {
  assert.equal(normalizeAccountPhone('٠٥٥١٢٣٤٥٦٧'), '966551234567');
  assert.equal(normalizeAccountPhone('055-123-4567'), '966551234567');
  assert.equal(normalizeAccountPhone('+966 55 123 4567'), '966551234567');
  assert.equal(normalizeAccountPhone('00966551234567'), '966551234567');

  const keyA = buildCanonicalAccountKey('  م. أحمد الشمري  ', '0551234567');
  const keyB = buildCanonicalAccountKey('م. أحمد الشمري', '٠٥٥١٢٣٤٥٦٧');
  assert.equal(keyA, keyB);
  assert.ok(keyA.startsWith('acct:'));

  // Missing phone or generic fallback name never generates a valid binding key
  assert.equal(buildCanonicalAccountKey('مستخدم_عام', '0551234567'), '');
  assert.equal(buildCanonicalAccountKey('أحمد', '123'), '');

  assert.equal(
    areIdentitiesStrictlyEqual(
      { operatorName: 'م. خالد', operatorPhone: '0501112233' },
      { operatorName: 'م. خالد', operatorPhone: '966501112233' }
    ),
    true
  );
  assert.equal(
    areIdentitiesStrictlyEqual(
      { operatorName: 'م. خالد', operatorPhone: '0501112233' },
      { operatorName: 'م. خالد', operatorPhone: '0509998877' }
    ),
    false
  );
});

test('bindRecordToAccount attaches operatorName, operatorPhone, and accountKey cleanly without overwriting original creator', () => {
  const created = bindRecordToAccount(makeReport(), {
    operatorName: 'سالم الحربي',
    operatorPhone: '0554433221',
  });
  assert.equal(created.operatorName, 'سالم الحربي');
  assert.equal(created.operatorPhone, '0554433221');
  assert.ok(String(created.accountKey).startsWith('acct:'));

  // Subsequent edit preserves original creator while recording updatedByName/updatedByPhone
  const edited = bindRecordToAccount(
    created,
    { operatorName: 'مشرف النظام', operatorPhone: '0500001111' },
    { isUpdate: true }
  );
  assert.equal(edited.operatorName, 'سالم الحربي');
  assert.equal(edited.updatedByName, 'مشرف النظام');
  assert.equal(edited.updatedByPhone, '0500001111');
});

test('classifyIncomingReport & deduplicateRecordsStrict prevent duplicating identical data+date records across different IDs while preserving updates and images', () => {
  const existing = [
    makeReport({
      id: 'local-1',
      workOrder: '15027062015550',
      operationDate: '10-12-2026',
      updatedAt: '2026-12-10T09:00:00.000Z',
    }),
  ];

  // Same content + date + attachments even with different ID => exact duplicate (skip)
  const dupWithDiffId = makeReport({
    id: 'remote-99',
    workOrder: '15027062015550',
    operationDate: '10-12-2026',
  });
  const clsDup = classifyIncomingReport(existing, dupWithDiffId);
  assert.equal(clsDup.action, 'skip_exact_duplicate');

  // Same record enriched with a missing embedded Excel image => update_newer
  const withImage = makeReport({
    id: 'remote-99',
    workOrder: '15027062015550',
    operationDate: '10-12-2026',
    beforeImageDataUrl: SAMPLE_PNG,
    updatedAt: '2026-12-10T09:00:00.000Z',
  });
  const clsImage = classifyIncomingReport(existing, withImage);
  assert.equal(clsImage.action, 'update_newer');

  // Newer updatedAt timestamp modifying location => update_newer; older timestamp => skip_stale
  const olderEdit = makeReport({
    id: 'local-1',
    location: 'الشملي',
    updatedAt: '2026-12-10T08:30:00.000Z',
  });
  assert.equal(classifyIncomingReport(existing, olderEdit).action, 'skip_stale');

  const newerEdit = makeReport({
    id: 'local-1',
    location: 'الشملي',
    updatedAt: '2026-12-10T10:00:00.000Z',
  });
  assert.equal(classifyIncomingReport(existing, newerEdit).action, 'update_newer');

  // Batch strict deduplication collapses duplicates and preserves attached images from discarded copy
  const { deduped, duplicateRemovedCount } = deduplicateRecordsStrict(
    [
      makeReport({ id: 'a1', workOrder: '15027062015550', operationDate: '10-12-2026' }),
      makeReport({
        id: 'a2',
        workOrder: '15027062015550',
        operationDate: '10-12-2026',
        afterImageDataUrl: SAMPLE_PNG,
      }),
    ],
    { operatorName: 'أحمد', operatorPhone: '0551234567' }
  );
  assert.equal(deduped.length, 1);
  assert.equal(duplicateRemovedCount, 1);
  assert.equal(deduped[0].afterImageDataUrl, SAMPLE_PNG);
  assert.equal((deduped[0] as Record<string, unknown>).operatorName, 'أحمد');
});

test('mergeAccountDeltaRecords reports hasChanges=false when remote equals local and computes identical snapshot digests', () => {
  const r1 = makeReport({ id: 'r-1', workOrder: '15027062011111' });
  const r2 = makeReport({ id: 'r-2', workOrder: '15027062022222', operationDate: '11-12-2026' });

  const id = { operatorName: 'نورة', operatorPhone: '0558887766' };
  const noDiff = mergeAccountDeltaRecords([r1], [makeReport({ id: 'diff-id', workOrder: '15027062011111' })], [], id);
  assert.equal(noDiff.hasChanges, false);
  assert.equal(noDiff.merged.length, 1);
  assert.equal(noDiff.skippedDuplicatesCount, 1);

  const withAddition = mergeAccountDeltaRecords([r1], [r1, r2], [], id);
  assert.equal(withAddition.hasChanges, true);
  assert.equal(withAddition.addedCount, 1);
  assert.equal(withAddition.merged.length, 2);

  const digest1 = computeAccountSnapshotDigest({ accountKey: 'acct:noura::966558887766', reports: [r1, r2] });
  const digest2 = computeAccountSnapshotDigest({ accountKey: 'acct:noura::966558887766', reports: [r2, r1] });
  assert.equal(digest1, digest2);
});

test('snapshot digest changes when template schema, template definition, or note content changes', () => {
  const base = {
    accountKey: 'acct:noura::966558887766',
    reports: [],
    templateSchemas: {
      tpl_1: { revision: 1, columnTitles: { workOrder: 'أمر العمل' } },
    },
    customTemplates: [{ id: 'tpl_1', revision: 1, name: 'القالب' }],
    notes: [{ id: 'note_1', text: 'الملاحظة الأولى' }],
  };
  const original = computeAccountSnapshotDigest(base);
  const changedSchema = computeAccountSnapshotDigest({
    ...base,
    templateSchemas: {
      tpl_1: { revision: 2, columnTitles: { workOrder: 'رقم أمر العمل' } },
    },
  });
  const changedTemplate = computeAccountSnapshotDigest({
    ...base,
    customTemplates: [{ id: 'tpl_1', revision: 2, name: 'اسم أحدث' }],
  });
  const changedNote = computeAccountSnapshotDigest({
    ...base,
    notes: [{ id: 'note_1', text: 'ملاحظة معدلة' }],
  });

  assert.notEqual(changedSchema, original);
  assert.notEqual(changedTemplate, original);
  assert.notEqual(changedNote, original);
});
