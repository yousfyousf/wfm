import assert from 'node:assert/strict';
import test from 'node:test';
import {
  FLOWMETER_MONTHLY_REGIONS,
  canDeleteBoard,
  canHideReportsBoard,
  computeCodeIndicator,
  computeRegionIndicators,
  daysInMonth,
  flowmeterQuantity,
  monthDayDates,
  parseCodeTemplateDefinition,
  validateCodeTemplateDefinition,
  CODE_TEMPLATE_EXAMPLE,
} from './flowmeterMonthlyTemplate';

test('reference regions: 37 exact rows', () => {
  assert.equal(FLOWMETER_MONTHLY_REGIONS.length, 37);
  assert.equal(FLOWMETER_MONTHLY_REGIONS[0].name, 'الغزالة المخطط الشمالي');
  assert.equal(FLOWMETER_MONTHLY_REGIONS[36].name, 'السليمي FS');
  assert.equal(new Set(FLOWMETER_MONTHLY_REGIONS.map((r) => r.name)).size, 37);
});

test('month day generation handles leap years and invalid months', () => {
  assert.equal(daysInMonth(2026, 12), 31);
  assert.equal(daysInMonth(2024, 2), 29);
  assert.equal(daysInMonth(2026, 2), 28);
  assert.equal(daysInMonth(2026, 13), 0);
  const dates = monthDayDates(2026, 12);
  assert.equal(dates.length, 31);
  assert.equal(dates[0], '2026-12-01');
  assert.equal(dates[30], '2026-12-31');
});

test('quantity is after minus before and null when incomplete', () => {
  assert.equal(flowmeterQuantity({ before: 100, after: 145 }), 45);
  assert.equal(flowmeterQuantity({ before: 100, after: 90 }), -10);
  assert.equal(flowmeterQuantity({ before: null, after: 90 }), null);
  assert.equal(flowmeterQuantity(undefined), null);
});

test('region indicators: total, average, max day, completion, last reading', () => {
  const dates = monthDayDates(2026, 12);
  const ind = computeRegionIndicators(
    {
      '2026-12-01': { before: 100, after: 130 },
      '2026-12-02': { before: 130, after: 175 },
      '2026-12-03': { before: 175, after: null },
    },
    dates
  );
  assert.equal(ind.total, 75);
  assert.equal(ind.dailyAverage, 37.5);
  assert.deepEqual(ind.maxDay, { date: '2026-12-02', quantity: 45 });
  assert.equal(ind.filledDays, 2);
  assert.equal(ind.completionPercent, 6);
  assert.deepEqual(ind.lastReading, { date: '2026-12-02', value: 175 });
});

test('last board cannot be deleted; reports board needs another template', () => {
  assert.equal(canDeleteBoard(['workspace'], 'workspace'), false);
  assert.equal(canDeleteBoard(['workspace', 'tpl1'], 'workspace'), true);
  assert.equal(canDeleteBoard(['workspace', 'tpl1'], 'missing'), false);
  assert.equal(canHideReportsBoard(0), false);
  assert.equal(canHideReportsBoard(1), true);
  assert.equal(canHideReportsBoard(5), true);
});

test('code template definition: valid example parses', () => {
  const outcome = parseCodeTemplateDefinition(CODE_TEMPLATE_EXAMPLE);
  assert.equal(outcome.ok, true);
  assert.equal(outcome.definition?.columns.length, 3);
  assert.equal(outcome.definition?.rows.length, 3);
  assert.equal(outcome.definition?.indicators.length, 3);
  assert.equal(outcome.definition?.page?.sections.length, 4);
  assert.deepEqual(outcome.definition?.page?.sections.map((x) => x.type), ['indicators', 'chart', 'text', 'table']);
});

test('code template definition: strict validation errors', () => {
  assert.equal(parseCodeTemplateDefinition('not json').ok, false);
  assert.equal(validateCodeTemplateDefinition({ columns: [] }).ok, false);
  const badType = validateCodeTemplateDefinition({
    name: 'x',
    columns: [{ name: 'a', type: 'script' }],
  });
  assert.equal(badType.ok, false);
  assert.ok(badType.errors.some((e) => e.includes('غير مدعوم')));
  const badIndicator = validateCodeTemplateDefinition({
    name: 'x',
    columns: [{ name: 'a', type: 'number' }],
    indicators: [{ column: 'missing', kind: 'sum' }],
  });
  assert.equal(badIndicator.ok, false);
  const dup = validateCodeTemplateDefinition({
    name: 'x',
    columns: [
      { name: 'a', type: 'number' },
      { name: 'a', type: 'text' },
    ],
  });
  assert.equal(dup.ok, false);
});

test('code indicators compute correctly', () => {
  assert.equal(computeCodeIndicator([10, null, 20], 'sum', 3), 30);
  assert.equal(computeCodeIndicator([10, null, 20], 'average', 3), 15);
  assert.equal(computeCodeIndicator([10, null, 20], 'max', 3), 20);
  assert.equal(computeCodeIndicator([10, null, 20], 'completion', 3), 67);
});

test('reading form validation: required fields and valid date', async () => {
  const { validateFlowmeterReadingForm } = await import('./flowmeterMonthlyTemplate');
  assert.ok(validateFlowmeterReadingForm({ region: '', date: '', before: '', after: '' }).length >= 4);
  assert.deepEqual(
    validateFlowmeterReadingForm({ region: 'الغزالة FS', date: '2026-12-05', before: '100', after: '145' }),
    []
  );
  assert.ok(validateFlowmeterReadingForm({ region: 'الغزالة FS', date: '2026-02-30', before: '-1', after: 'x' }).length >= 3);
  assert.ok(validateFlowmeterReadingForm({ region: 'منطقة غير موجودة', date: '2026-12-05', before: '1', after: '2' }).length >= 1);
});

test('upsert/list/delete readings share the monthly data used by table and export', async () => {
  const { upsertFlowmeterReading, listFlowmeterReadings, deleteFlowmeterReading } =
    await import('./flowmeterMonthlyTemplate');
  const first = upsertFlowmeterReading({}, 'الروضة FS', '2026-12-02', { before: 100, after: 130 });
  assert.equal(first.replaced, false);
  const second = upsertFlowmeterReading(first.data, 'الروضة FS', '2026-12-02', { before: 100, after: 140 });
  assert.equal(second.replaced, true);
  const third = upsertFlowmeterReading(second.data, 'الغزالة FS', '2026-12-03', { before: 500, after: 560 });
  const list = listFlowmeterReadings(third.data);
  assert.equal(list.length, 2);
  assert.equal(list[0].region, 'الغزالة FS');
  assert.equal(list[0].quantity, 60);
  assert.equal(list[1].quantity, 40);
  const afterDelete = deleteFlowmeterReading(third.data, 'الروضة FS', '2026-12-02');
  assert.equal(listFlowmeterReadings(afterDelete).length, 1);
});

test('listFlowmeterReadings orders most recently added first for last-5 view', async () => {
  const { upsertFlowmeterReading, listFlowmeterReadings } = await import('./flowmeterMonthlyTemplate');
  let data = {};
  for (let i = 1; i <= 7; i++) {
    data = upsertFlowmeterReading(data, 'الروضة FS', `2026-12-0${i}`, { before: i * 10, after: i * 10 + 5, updatedAt: 1000 + i }).data;
  }
  const list = listFlowmeterReadings(data);
  assert.equal(list.length, 7);
  assert.deepEqual(list.slice(0, 5).map((r) => r.date), ['2026-12-07', '2026-12-06', '2026-12-05', '2026-12-04', '2026-12-03']);
});


test('code template page layout: strict chart/section validation', () => {
  const base = {
    name: 'x',
    columns: [{ id: 'n', name: 'قيمة', type: 'number' }, { id: 't', name: 'نص', type: 'text' }],
    rows: ['أ'],
    indicators: [],
  };
  assert.equal(validateCodeTemplateDefinition({ ...base, page: { sections: [{ id: 'c', type: 'chart', chart: { kind: 'bar', column: 'نص' } }] } }).ok, false);
  assert.equal(validateCodeTemplateDefinition({ ...base, page: { sections: [{ id: 'c', type: 'chart', chart: { kind: 'radar', column: 'قيمة' } }] } }).ok, false);
  assert.equal(validateCodeTemplateDefinition({ ...base, page: { sections: [{ id: 'a', type: 'table' }, { id: 'a', type: 'text', text: 'hi' }] } }).ok, false);
  assert.equal(validateCodeTemplateDefinition({ ...base, page: { theme: 'neon', sections: [{ id: 'a', type: 'table' }] } }).ok, false);
  const ok = validateCodeTemplateDefinition({ ...base, page: { theme: 'violet', sections: [{ id: 'c', type: 'chart', span: 2, chart: { kind: 'pie', column: 'قيمة' } }] } });
  assert.equal(ok.ok, true);
  assert.equal(ok.definition?.page?.theme, 'violet');
});

test('bulk delete removes only selected readings and reports the count', async () => {
  const { deleteFlowmeterReadings, listFlowmeterReadings } =
    await import('./flowmeterMonthlyTemplate');
  const data = {
    'الروضة FS': {
      '2026-12-01': { before: 100, after: 130 },
      '2026-12-02': { before: 130, after: 175 },
    },
    'الغزالة FS': { '2026-12-01': { before: 500, after: 560 } },
  };
  const result = deleteFlowmeterReadings(data, [
    { region: 'الروضة FS', date: '2026-12-01' },
    { region: 'الغزالة FS', date: '2026-12-01' },
    { region: 'الغزالة FS', date: '2026-12-01' },
    { region: 'غير موجودة', date: '2026-12-01' },
  ]);
  assert.equal(result.deleted, 2);
  const remaining = listFlowmeterReadings(result.data);
  assert.equal(remaining.length, 1);
  assert.equal(remaining[0].date, '2026-12-02');
  assert.equal(data['الروضة FS']['2026-12-01'].after, 130); // original untouched
});

test('bulk edit sets/deltas before, after and quantity atomically', async () => {
  const { bulkEditFlowmeterReadings, listFlowmeterReadings } =
    await import('./flowmeterMonthlyTemplate');
  const data = {
    'الروضة FS': {
      '2026-12-01': { before: 100, after: 130 },
      '2026-12-02': { before: 130, after: 175 },
    },
    'الغزالة FS': { '2026-12-01': { before: 500, after: null } },
  };
  const targets = [
    { region: 'الروضة FS', date: '2026-12-01' },
    { region: 'الروضة FS', date: '2026-12-02' },
  ];
  const setQty = bulkEditFlowmeterReadings(data, targets, {
    quantity: { mode: 'set', value: 50 },
  }, 999);
  assert.deepEqual(setQty.errors, []);
  assert.equal(setQty.updated, 2);
  assert.deepEqual(
    listFlowmeterReadings(setQty.data).filter((r) => r.region === 'الروضة FS').map((r) => r.quantity),
    [50, 50]
  );
  const delta = bulkEditFlowmeterReadings(data, targets, {
    before: { mode: 'delta', value: -10 },
    after: { mode: 'set', value: 200 },
  });
  assert.deepEqual(delta.errors, []);
  assert.equal(delta.data['الروضة FS']['2026-12-01'].before, 90);
  assert.equal(delta.data['الروضة FS']['2026-12-02'].after, 200);
  // Negative result aborts everything, original data returned unchanged
  const bad = bulkEditFlowmeterReadings(data, targets, {
    before: { mode: 'delta', value: -1000 },
  });
  assert.ok(bad.errors.length >= 1);
  assert.equal(bad.updated, 0);
  assert.equal(bad.data, data);
  // Quantity delta needs an existing after value
  const partial = bulkEditFlowmeterReadings(
    data,
    [{ region: 'الغزالة FS', date: '2026-12-01' }],
    { quantity: { mode: 'delta', value: 5 } }
  );
  assert.ok(partial.errors.length >= 1);
  assert.equal(partial.data, data);
  // No edit chosen is an error, not a silent no-op
  assert.ok(bulkEditFlowmeterReadings(data, targets, {}).errors.length >= 1);
});
