import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildSavedWorkbookRecord,
  mergePreservedActivityLogs,
  mergePreservedCustomColumns,
  mergePreservedReports,
} from './appStorage';
import { INITIAL_SEED_REPORTS, type ReportRecord } from './reportLogic';
import { createBlankExcelSheet } from './spreadsheetEngine';

test('mergePreservedReports preserves existing records across localStorage and IndexedDB without wiping or duplicating', () => {
  const recA: ReportRecord = { ...INITIAL_SEED_REPORTS[0], id: 'rep-a', workOrder: '15027062015551' };
  const recB: ReportRecord = { ...INITIAL_SEED_REPORTS[1], id: 'rep-b', workOrder: '15027062015552' };
  const recBStale: ReportRecord = { ...recB, location: 'موقع قديم' };
  const recCOnlyInIdb: ReportRecord = { ...INITIAL_SEED_REPORTS[2], id: 'rep-c', workOrder: '15027062015553' };

  const merged = mergePreservedReports([recA, recB], [recBStale, recCOnlyInIdb]);
  assert.equal(merged.length, 3);
  assert.equal(merged.find((r) => r.id === 'rep-b')?.location, recB.location);
  assert.equal(merged.find((r) => r.id === 'rep-c')?.workOrder, '15027062015553');
});

test('mergePreservedReports returns empty array when neither storage has records (clean fresh install)', () => {
  const merged = mergePreservedReports([], []);
  assert.deepEqual(merged, []);
});

test('mergePreservedActivityLogs and mergePreservedCustomColumns preserve prior entries cleanly', () => {
  const logs = mergePreservedActivityLogs(
    [
      {
        id: 'act-2',
        timestamp: '2026-11-30T10:00:00.000Z',
        displayDate: '30-11-2026',
        displayTime: '10:00:00',
        action: 'create',
        workOrder: '15027062015551',
        title: 'إضافة',
        summary: 'الأحدث',
      },
    ],
    [
      {
        id: 'act-1',
        timestamp: '2026-11-29T09:00:00.000Z',
        displayDate: '29-11-2026',
        displayTime: '09:00:00',
        action: 'import',
        workOrder: '—',
        title: 'استيراد',
        summary: 'الأقدم',
      },
    ]
  );
  assert.equal(logs.length, 2);
  assert.equal(logs[0].id, 'act-2');
  assert.equal(logs[1].id, 'act-1');

  const cols = mergePreservedCustomColumns(
    [{ id: 'col-1', name: 'رقم المنطقة' }],
    [
      { id: 'col-1-dup', name: 'رقم المنطقة' },
      { id: 'col-2', name: 'اسم المشرف' },
    ]
  );
  assert.equal(cols.length, 2);
  assert.equal(cols[1].name, 'اسم المشرف');
});

test('buildSavedWorkbookRecord stamps importedByUsername for user-scoped imports', () => {
  const sheet = createBlankExcelSheet('شهر نوفمبر');
  const wb = buildSavedWorkbookRecord({
    fileName: 'november.xlsx',
    sheets: [sheet],
    importedByUsername: 'م. خالد العتيبي',
  });
  assert.equal(wb.importedByUsername, 'م. خالد العتيبي');
});

test('large payloads drop the localStorage copy (IndexedDB/Neon hold them)', async () => {
  const { shouldDropLocalStorageCopy, LARGE_LOCAL_STORAGE_DROP_BYTES } = await import('./appStorage.ts');
  assert.equal(shouldDropLocalStorageCopy('x'.repeat(LARGE_LOCAL_STORAGE_DROP_BYTES)), false);
  assert.equal(shouldDropLocalStorageCopy('x'.repeat(LARGE_LOCAL_STORAGE_DROP_BYTES + 1)), true);
  assert.equal(shouldDropLocalStorageCopy('[]'), false);
});

test('empty-overwrite guard: failed hydration can never wipe stored data (2026-12-18)', async () => {
  const { emptyOverwriteBlocked, isEmptyStoredValue } = await import('./appStorage.ts');
  const stored902 = Array.from({ length: 902 }, (_, i) => ({ id: `r${i}` }));
  // Hydration fallback [] over the full stored copy: blocked.
  assert.equal(emptyOverwriteBlocked(stored902, []), true);
  assert.equal(emptyOverwriteBlocked({ records: stored902 }, { records: [] }), true);
  assert.equal(emptyOverwriteBlocked({ entries: stored902 }, { entries: [] }), true);
  assert.equal(emptyOverwriteBlocked(stored902, null), true);
  // Explicit user delete-all after a successful load: allowed.
  assert.equal(emptyOverwriteBlocked(stored902, [], true), false);
  // Normal saves and fresh installs: allowed.
  assert.equal(emptyOverwriteBlocked(stored902, stored902), false);
  assert.equal(emptyOverwriteBlocked(null, []), false);
  assert.equal(emptyOverwriteBlocked([], []), false);
  // Last customer deleted to trash: state object still holds data.
  assert.equal(isEmptyStoredValue({ records: [], trash: [{ record: { key: 'k' } }] }), false);
  assert.equal(isEmptyStoredValue({ records: [], trash: [], auditLog: [] }), true);
  assert.equal(isEmptyStoredValue({ data: {}, photos: {} }), false);
});

test('sharp-drop overwrite guard blocks sudden >20% shrinkage on populated datasets', async () => {
  const { extractRecordCount, sharpDropOverwriteBlocked } = await import('./appStorage.ts');
  const make = (n: number) => Array.from({ length: n }, (_, i) => ({ id: `r${i}` }));
  assert.equal(extractRecordCount(make(100)), 100);
  assert.equal(extractRecordCount({ records: make(50) }), 50);
  assert.equal(extractRecordCount({ entries: make(25) }), 25);
  assert.equal(extractRecordCount({ foo: 'bar' }), null);

  // Sharp drop (100 -> 50, 100 -> 79) blocked.
  assert.equal(sharpDropOverwriteBlocked(make(100), make(50)), true);
  assert.equal(sharpDropOverwriteBlocked({ records: make(100) }, { records: make(79) }), true);
  // Modest drop (100 -> 80) or growth (100 -> 105) allowed.
  assert.equal(sharpDropOverwriteBlocked(make(100), make(80)), false);
  assert.equal(sharpDropOverwriteBlocked(make(100), make(105)), false);
  // Small datasets (<10) allow normal deletions.
  assert.equal(sharpDropOverwriteBlocked(make(8), make(2)), false);
  // Explicit override allows intentional bulk purge.
  assert.equal(sharpDropOverwriteBlocked(make(100), make(5), true), false);
});
