import test from 'node:test';
import assert from 'node:assert/strict';
import {
  applyDynamicColumnFilters,
  collectFilterableColumns,
  collectUniqueColumnValuesWithCounts,
  DELAY_MINUTES_FILTER_KEY,
  FLOWMETER_DAILY_QTY_FILTER_KEY,
  type DynamicColumnFilterCondition,
} from './tableFilterLogic';
import { INITIAL_SEED_REPORTS, type ReportRecord } from './reportLogic';
import { applyFlowmeterCarryForward, FLOWMETER_READING_CUSTOM_KEY } from './flowmeterLogic';

function makeSampleRecords(): ReportRecord[] {
  const base = INITIAL_SEED_REPORTS[0];
  return [
    {
      ...base,
      id: 'row_1',
      contractor: 'الخريف',
      reportType: 'كسر في الشبكة',
      location: 'الغزالة',
      workOrder: 'WO-101',
      operationDate: '10-11-2026',
      assignmentDelayMinutes: 10,
      reportIssue: 'تسريب مياه رئيسي',
      customValues: {
        [FLOWMETER_READING_CUSTOM_KEY]: '1000',
        col_zone: 'الحي الشمالي',
      },
    },
    {
      ...base,
      id: 'row_2',
      contractor: 'اليمامة',
      reportType: 'طفح صرف صحي',
      location: 'الشملي',
      workOrder: 'WO-102',
      operationDate: '11-11-2026',
      assignmentDelayMinutes: 25,
      reportIssue: 'انسداد خط فرعي',
      customValues: {
        [FLOWMETER_READING_CUSTOM_KEY]: '',
        col_zone: 'الحي الغربي',
      },
    },
    {
      ...base,
      id: 'row_3',
      contractor: 'الخريف',
      reportType: 'طفح صرف صحي',
      location: 'الغزالة',
      workOrder: 'WO-103',
      operationDate: '12-11-2026',
      assignmentDelayMinutes: 25,
      reportIssue: 'تنظيف منهل',
      customValues: {
        [FLOWMETER_READING_CUSTOM_KEY]: '1150',
        col_zone: 'الحي الجنوبي',
      },
    },
  ];
}

test('collectFilterableColumns includes core, custom, delay, and flowmeter daily quantity columns while respecting hiddenColumns', () => {
  const cols = collectFilterableColumns({
    columnTitles: { الموقع: 'القرية' },
    customColumns: [
      { id: 'col_zone', name: 'المنطقة', type: 'text' },
      { id: 'col_img', name: 'صورة', type: 'image' },
    ],
    hiddenColumns: ['وقت الاستلام بالواتساب'],
    isFlowmeterMode: false,
    language: 'ar',
  });

  assert.equal(cols.some((c) => c.key === 'الموقع' && c.label === 'القرية'), true);
  assert.equal(cols.some((c) => c.key === 'col_zone' && c.label === 'المنطقة'), true);
  assert.equal(cols.some((c) => c.key === DELAY_MINUTES_FILTER_KEY), true);
  assert.equal(cols.some((c) => c.key === 'وقت الاستلام بالواتساب'), false);
  assert.equal(cols.some((c) => c.key === 'col_img'), false);

  const fmCols = collectFilterableColumns({
    customColumns: [{ id: FLOWMETER_READING_CUSTOM_KEY, name: 'قراءة الفولوميتر', type: 'number' }],
    isFlowmeterMode: true,
    language: 'ar',
  });
  assert.equal(fmCols.some((c) => c.key === FLOWMETER_DAILY_QTY_FILTER_KEY), true);
  assert.equal(fmCols.some((c) => c.key === 'المقاول'), false);
});

test('collectUniqueColumnValuesWithCounts extracts strictly existing values with counts and zero fabricated defaults', () => {
  const records = makeSampleRecords();
  const locations = collectUniqueColumnValuesWithCounts({
    records,
    columnKey: 'الموقع',
  });
  assert.deepEqual(locations, [
    { value: 'الغزالة', count: 2 },
    { value: 'الشملي', count: 1 },
  ]);

  const emptyResult = collectUniqueColumnValuesWithCounts({
    records: [],
    columnKey: 'الموقع',
  });
  assert.deepEqual(emptyResult, []);
});

test('applyDynamicColumnFilters supports any column, stacked multi-conditions, custom fields, and flowmeter carried values', () => {
  const records = makeSampleRecords();
  const customCols = [{ id: 'col_zone', name: 'المنطقة', type: 'text' as const }];

  // 1. Single condition on custom column
  const south = applyDynamicColumnFilters(records, [], {
    columnKey: 'col_zone',
    columnLabel: 'المنطقة',
    operator: 'contains',
    value: 'الجنوبي',
  });
  assert.deepEqual(
    south.map((r) => r.id),
    ['row_3']
  );

  // 2. Stacked multi-column conditions (Location = الغزالة AND Delay = 25)
  const conditions: DynamicColumnFilterCondition[] = [
    {
      id: 'c1',
      columnKey: 'الموقع',
      columnLabel: 'الموقع',
      operator: 'equals',
      value: 'الغزالة',
    },
    {
      id: 'c2',
      columnKey: DELAY_MINUTES_FILTER_KEY,
      columnLabel: 'التسجيل&للاسناد',
      operator: 'equals',
      value: '25',
    },
  ];
  const matched = applyDynamicColumnFilters(records, conditions);
  assert.deepEqual(
    matched.map((r) => r.id),
    ['row_3']
  );

  // 3. Flowmeter carried-forward reading & daily qty filtering
  const fmCols = [{ id: FLOWMETER_READING_CUSTOM_KEY, name: 'قراءة الفولوميتر', type: 'number' as const }];
  const fmCarry = applyFlowmeterCarryForward(records, fmCols);
  const zeroQtyRows = applyDynamicColumnFilters(
    records,
    [
      {
        id: 'c_fm',
        columnKey: FLOWMETER_DAILY_QTY_FILTER_KEY,
        columnLabel: 'الكمية اليومية',
        operator: 'equals',
        value: '0',
      },
    ],
    null,
    fmCarry
  );
  // row_1 is baseline (0) and row_2 is carried-forward (0)
  assert.equal(zeroQtyRows.some((r) => r.id === 'row_2'), true);
  assert.equal(zeroQtyRows.some((r) => r.id === 'row_3'), false);

  // Avoid unused import warning if any
  assert.equal(customCols.length, 1);
});
