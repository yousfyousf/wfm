import test from 'node:test';
import assert from 'node:assert/strict';
import {
  collectFlowmeterReadingSuggestions,
  collectFlowmeterRegionSuggestions,
  collectGridColumnSuggestions,
  collectRecordFieldSuggestions,
  collectSuggestions,
  filterRankedSuggestions,
} from './cellSuggestions';

test('collectSuggestions: dedupes, skips empties/data-urls, frequent first then newest', () => {
  const out = collectSuggestions([
    'حائل',
    'الغزالة',
    ' حائل ',
    '',
    null,
    'data:image/png;base64,xxx',
    'الشنان',
  ]);
  // حائل تكررت مرتين أولاً، ثم الأحدث (الشنان) قبل الغزالة
  assert.deepEqual(out, ['حائل', 'الشنان', 'الغزالة']);
});

test('collectSuggestions: query prefers prefix matches and can exclude exact', () => {
  const values = ['تسرب شبكة', 'عداد تسرب', 'تسرب عداد', 'طفح صرف'];
  assert.deepEqual(collectSuggestions(values, { query: 'تسرب' }), [
    'تسرب عداد',
    'تسرب شبكة',
    'عداد تسرب',
  ]);
  assert.deepEqual(
    collectSuggestions(values, { query: 'تسرب عداد', excludeExactQuery: true }),
    []
  );
});

test('collectSuggestions: timestamps drive recency when counts tie', () => {
  const out = collectSuggestions([
    { value: 'أ', timestamp: 300 },
    { value: 'ب', timestamp: 100 },
    { value: 'ج', timestamp: 200 },
  ]);
  assert.deepEqual(out, ['أ', 'ج', 'ب']);
});

test('filterRankedSuggestions keeps ranked order, prefix before contains', () => {
  assert.deepEqual(filterRankedSuggestions(['xحائل', 'حائل', 'الغزالة'], 'حا'), [
    'حائل',
    'xحائل',
  ]);
  assert.deepEqual(filterRankedSuggestions(['أ', 'ب'], ''), ['أ', 'ب']);
});

test('collectRecordFieldSuggestions reads only the same field from real records', () => {
  const records = [
    { contractor: 'الخريف', location: 'حائل', ts: 1 },
    { contractor: 'مقاول ب', location: 'الغزالة', ts: 2 },
    { contractor: 'الخريف', location: 'حائل', ts: 3 },
  ];
  assert.deepEqual(
    collectRecordFieldSuggestions(records, (r) => r.contractor, {
      getTimestamp: (r) => r.ts,
    }),
    ['الخريف', 'مقاول ب']
  );
  assert.deepEqual(collectRecordFieldSuggestions([], (r: { x: string }) => r.x), []);
});

test('collectGridColumnSuggestions scopes to one code-template column', () => {
  const values = {
    'صف 1': { c1: 'أحمر', c2: 'كبير' },
    'صف 2': { c1: 'أزرق', c2: 'صغير' },
    'صف 3': { c1: 'أحمر', c2: 'كبير' },
  };
  assert.deepEqual(collectGridColumnSuggestions(values, 'c1', ['صف 1', 'صف 2', 'صف 3']), [
    'أحمر',
    'أزرق',
  ]);
});

const flowData = {
  '2026-11': {
    'الغزالة': {
      '2026-11-01': { before: 100, after: 130 },
      '2026-11-02': { before: 130, after: 170 },
    },
    'حائل': { '2026-11-01': { before: 50, after: 60 } },
  },
  '2026-12': {
    'الغزالة': { '2026-12-01': { before: 170, after: 210 } },
  },
};

test('flowmeter region suggestions: used regions first, then template regions, none invented', () => {
  const out = collectFlowmeterRegionSuggestions(flowData, ['حائل', 'الغزالة', 'الشنان']);
  assert.deepEqual(out, ['الغزالة', 'حائل', 'الشنان']);
  assert.deepEqual(collectFlowmeterRegionSuggestions({}, ['حائل']), ['حائل']);
});

test('flowmeter reading suggestions: previous values for the same region only', () => {
  const before = collectFlowmeterReadingSuggestions(flowData, 'الغزالة', 'before');
  // 170 تكررت (بعد 11-02 وقبل 12-01) أولاً، و210 (آخر بعد) مرشحة لقبل
  assert.equal(before[0], '170');
  assert.ok(before.includes('210'));
  assert.ok(!before.includes('50')); // منطقة أخرى
  const after = collectFlowmeterReadingSuggestions(flowData, 'الغزالة', 'after');
  assert.deepEqual(new Set(after), new Set(['130', '170', '210']));
  assert.deepEqual(collectFlowmeterReadingSuggestions(flowData, 'غير موجودة', 'before'), []);
  assert.deepEqual(collectFlowmeterReadingSuggestions(flowData, '', 'before'), []);
});
