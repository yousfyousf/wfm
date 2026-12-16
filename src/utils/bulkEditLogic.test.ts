import test from 'node:test';
import assert from 'node:assert/strict';
import {
  applyBulkEditToReports,
  collectBulkEditableColumns,
  collectExistingValuesForColumn,
  undoBulkEditSnapshot,
} from './bulkEditLogic';
import { INITIAL_SEED_REPORTS, type ReportRecord } from './reportLogic';
import { FLOWMETER_READING_CUSTOM_KEY } from './flowmeterLogic';

function makeManyReports(count: number): ReportRecord[] {
  const base = INITIAL_SEED_REPORTS[0];
  return Array.from({ length: count }, (_, idx) => ({
    ...base,
    id: `bulk_row_${idx + 1}`,
    sequenceNumber: idx + 1,
    workOrder: `WO-${1000 + idx}`,
    contractor: idx % 2 === 0 ? 'الخريف' : 'المقاول ب',
    location: idx % 3 === 0 ? 'حائل' : 'الغزالة',
    operationDate: '10-11-2026',
    monthYear: '11-2026',
    operationStartTime: '08:00',
    assignmentDate: '10-11-2026',
    assignmentTime: '08:10',
    assignmentDelayMinutes: 10,
    customValues: {
      col_note: idx % 2 === 0 ? 'سابقاً' : '',
      [FLOWMETER_READING_CUSTOM_KEY]: String(100 + idx * 5),
    },
  }));
}

test('collectBulkEditableColumns respects active template columns, hiddenColumns, and Flowmeter rules', () => {
  const cols = collectBulkEditableColumns({
    columnTitles: { الموقع: 'القرية' },
    customColumns: [
      { id: 'c_qty', name: 'الكمية', type: 'number' },
      { id: 'c_img', name: 'صورة القراءة', type: 'image' },
    ],
    hiddenColumns: ['المقاول', 'وقت الاستلام بالواتساب'],
    isFlowmeterMode: false,
    language: 'ar',
  });

  assert.equal(cols.some((c) => c.key === 'المقاول'), false);
  assert.equal(cols.some((c) => c.key === 'وقت الاستلام بالواتساب'), false);
  assert.equal(cols.find((c) => c.key === 'الموقع')?.label, 'القرية');
  assert.equal(cols.find((c) => c.key === 'c_qty')?.type, 'number');
  // Image columns are excluded from text/value bulk edit
  assert.equal(cols.some((c) => c.key === 'c_img'), false);
});

test('collectExistingValuesForColumn pulls unique values strictly from records and template sampleRows without inventing defaults', () => {
  const rows = makeManyReports(5);
  const existing = collectExistingValuesForColumn({
    records: rows,
    columnKey: 'الموقع',
    sampleRows: [{ الموقع: 'الشملي' }, { الموقع: 'الغزالة' }],
  });

  // مرتبة بالأكثر تكراراً في البيانات الفعلية: الغزالة (عينة + 3 سجلات) ثم حائل (2) ثم الشملي (عينة فقط)
  assert.deepEqual(existing, ['الغزالة', 'حائل', 'الشملي']);

  // Empty data yields empty suggestions (no invented fallback values)
  const emptyVals = collectExistingValuesForColumn({
    records: [],
    columnKey: 'الموقع',
    sampleRows: [],
  });
  assert.deepEqual(emptyVals, []);
});

test('applyBulkEditToReports updates 60 selected/filtered rows immediately, updates delays/months, and supports 1-click Undo', () => {
  const reports = makeManyReports(65);
  const target60Ids = reports.slice(0, 60).map((r) => r.id);

  // 1. Bulk edit a core text column across 60 rows
  const resLocation = applyBulkEditToReports({
    allReports: reports,
    targetIds: target60Ids,
    columnKey: 'الموقع',
    columnLabel: 'الموقع',
    columnType: 'text',
    newValue: 'موقق',
  });

  assert.equal(resLocation.error, undefined);
  assert.equal(resLocation.updatedRecords.length, 60);
  assert.equal(resLocation.snapshot.affectedCount, 60);
  assert.equal(resLocation.snapshot.previousRecords.length, 60);
  assert.equal(
    resLocation.nextReports.filter((r) => r.location === 'موقق').length,
    60
  );
  // Untouched 5 rows remain unchanged
  assert.equal(resLocation.nextReports[60].location, reports[60].location);

  // 2. Undo restores exact original 60 rows cleanly
  const undone = undoBulkEditSnapshot(resLocation.nextReports, resLocation.snapshot);
  assert.equal(undone.restoredCount, 60);
  for (let i = 0; i < 65; i += 1) {
    assert.equal(undone.nextReports[i].location, reports[i].location);
  }

  // 3. Bulk edit a date/time field recalculates delay & monthYear
  const resTime = applyBulkEditToReports({
    allReports: reports,
    targetIds: target60Ids.slice(0, 50),
    columnKey: 'وقت إسناد العملية',
    columnType: 'time',
    newValue: '08:35',
    maxDelayThreshold: 15,
  });
  assert.equal(resTime.error, undefined);
  assert.equal(resTime.updatedRecords.length, 50);
  assert.equal(resTime.nextReports[0].assignmentDelayMinutes, 35);
  assert.equal(resTime.nextReports[0].assignmentDelayMinutes > 15, true);
  assert.equal(resTime.nextReports[50].assignmentDelayMinutes, 10);

  // 4. Bulk edit a custom Flowmeter numeric column across 50 rows
  const resCustom = applyBulkEditToReports({
    allReports: reports,
    targetIds: target60Ids.slice(0, 50),
    columnKey: FLOWMETER_READING_CUSTOM_KEY,
    columnLabel: 'قراءة الفولوميتر',
    columnType: 'number',
    newValue: '2500',
  });
  assert.equal(resCustom.error, undefined);
  assert.equal(resCustom.nextReports[10].customValues?.[FLOWMETER_READING_CUSTOM_KEY], '2500');
  assert.equal(
    resCustom.nextReports[55].customValues?.[FLOWMETER_READING_CUSTOM_KEY],
    reports[55].customValues?.[FLOWMETER_READING_CUSTOM_KEY]
  );
});

test('applyMultiCellEditToReports fills/clears across columns with one undo snapshot', async () => {
  const { applyMultiCellEditToReports, undoBulkEditSnapshot: undo } = await import('./bulkEditLogic');
  const rows = makeManyReports(3);
  const result = applyMultiCellEditToReports({
    allReports: rows,
    assignments: [
      { recordId: rows[0].id, columnKey: 'الموقع', value: 'الشنان' },
      { recordId: rows[1].id, columnKey: 'الموقع', value: 'الشنان' },
      { recordId: rows[1].id, columnKey: 'مشكلة البلاغ', value: '' },
    ],
    columnMeta: {
      'الموقع': { label: 'الموقع', type: 'text' },
      'مشكلة البلاغ': { label: 'مشكلة البلاغ', type: 'text' },
    },
  });
  assert.equal(result.error, undefined);
  assert.equal(result.updatedRecords.length, 2);
  assert.equal(result.nextReports[0].location, 'الشنان');
  assert.equal(result.nextReports[1].reportIssue, '');
  assert.equal(result.snapshot.previousRecords.length, 2);

  const undone = undo(result.nextReports, result.snapshot);
  assert.equal(undone.restoredCount, 2);
  assert.equal(undone.nextReports[0].location, rows[0].location);
  assert.equal(undone.nextReports[1].reportIssue, rows[1].reportIssue);

  const invalid = applyMultiCellEditToReports({
    allReports: rows,
    assignments: [{ recordId: rows[0].id, columnKey: 'تاريخ العملية', value: 'ليس تاريخاً' }],
    columnMeta: { 'تاريخ العملية': { label: 'تاريخ العملية', type: 'date' } },
  });
  assert.ok(invalid.error);
  assert.equal(invalid.nextReports, rows); // لا تطبيق جزئي عند الخطأ
});
