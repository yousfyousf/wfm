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
