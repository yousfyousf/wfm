import assert from 'node:assert/strict';
import test from 'node:test';
import {
  buildFlowmeterInsights,
  computeFlowmeterAnalysis,
  previousMonthKey,
} from './flowmeterAnalysis';
import { monthDayDates, type FlowmeterMonthData } from './flowmeterMonthlyTemplate';

const regions = [
  { city: 'A', name: 'منطقة أ' },
  { city: 'B', name: 'منطقة ب' },
  { city: 'C', name: 'منطقة ج' },
];
const dates = monthDayDates(2026, 12);

function sampleData(): FlowmeterMonthData {
  return {
    'منطقة أ': {
      '2026-12-01': { before: 0, after: 100 },
      '2026-12-02': { before: 100, after: 200 },
      '2026-12-03': { before: 200, after: 300 },
      '2026-12-04': { before: 300, after: 1300 },
    },
    'منطقة ب': {
      '2026-12-01': { before: 50, after: 80 },
      '2026-12-02': { before: 80, after: 70 },
    },
  };
}

test('analysis aggregates: total, daily trend, ranking, completion, unfilled', () => {
  const a = computeFlowmeterAnalysis({ data: sampleData(), dates, regions });
  assert.equal(a.total, 1320);
  assert.equal(a.readingsCount, 6);
  assert.equal(a.filledRegions, 2);
  assert.equal(a.regionsCount, 3);
  assert.deepEqual(a.unfilledRegions, ['منطقة ج']);
  assert.equal(a.dailyTotals[0].total, 130);
  assert.equal(a.dailyTotals[0].filledRegions, 2);
  assert.equal(a.peakDay?.date, '2026-12-04');
  assert.equal(a.peakDay?.total, 1000);
  assert.equal(a.lowDay?.date, '2026-12-02');
  assert.equal(a.topRegion?.name, 'منطقة أ');
  assert.equal(a.lowestRegion?.name, 'منطقة ب');
  assert.equal(a.ranking[0].sharePercent, Math.round((1300 / 1320) * 10000) / 100);
  assert.equal(a.dailyAverage, 330);
});

test('analysis flags negative readings and spikes vs region average', () => {
  const a = computeFlowmeterAnalysis({ data: sampleData(), dates, regions });
  assert.equal(a.negatives.length, 1);
  assert.equal(a.negatives[0].region, 'منطقة ب');
  assert.equal(a.negatives[0].quantity, -10);
  assert.equal(a.spikes.length, 1);
  assert.equal(a.spikes[0].region, 'منطقة أ');
  assert.equal(a.spikes[0].quantity, 1000);
  const insights = buildFlowmeterInsights(a);
  assert.ok(insights.some((s) => s.includes('قراءات سالبة')));
  assert.ok(insights.some((s) => s.includes('قفزات شاذة')));
  assert.ok(insights.some((s) => s.includes('مناطق لم تُعبأ')));
  assert.ok(insights.some((s) => s.includes('لا توجد بيانات للشهر السابق')));
  const english = buildFlowmeterInsights(a, 'en');
  assert.ok(english.some((s) => s.includes('Top location: “منطقة أ”')));
  assert.ok(english.some((s) => s.includes('Negative readings')));
  assert.ok(english.some((s) => s.includes('Unusual spikes')));
  assert.ok(english.every((s) => !s.includes('أعلى منطقة')));
});

test('previous month comparison: totals and per-region change', () => {
  const prevDates = monthDayDates(2026, 11);
  const previousData: FlowmeterMonthData = {
    'منطقة أ': { '2026-11-01': { before: 0, after: 650 } },
    'منطقة ب': { '2026-11-01': { before: 0, after: 10 } },
  };
  const a = computeFlowmeterAnalysis({
    data: sampleData(), dates, regions, previousData, previousDates: prevDates,
  });
  assert.equal(a.previous.hasData, true);
  assert.equal(a.previous.total, 660);
  assert.equal(a.previous.changePercent, 100);
  assert.equal(a.ranking[0].previousTotal, 650);
  assert.equal(a.ranking[0].changePercent, 100);
  assert.ok(buildFlowmeterInsights(a).some((s) => s.includes('مقارنة بالشهر السابق')));
});

test('empty month: zeros, no crash, clear insight', () => {
  const a = computeFlowmeterAnalysis({ data: {}, dates, regions });
  assert.equal(a.total, 0);
  assert.equal(a.topRegion, null);
  assert.equal(a.peakDay, null);
  assert.equal(a.completionPercent, 0);
  assert.equal(a.unfilledRegions.length, 3);
  assert.equal(a.previous.hasData, false);
  const insights = buildFlowmeterInsights(a);
  assert.equal(insights.length, 1);
  assert.ok(insights[0].includes('لا توجد قراءات'));
});

test('previousMonthKey wraps year boundary', () => {
  assert.deepEqual(previousMonthKey(2026, 1), { year: 2025, month: 12, key: '2025-12' });
  assert.deepEqual(previousMonthKey(2026, 12), { year: 2026, month: 11, key: '2026-11' });
});

test('partial readings are counted separately from complete readings without changing totals', () => {
  const data: FlowmeterMonthData = {
    'منطقة أ': {
      '2026-12-01': { before: 0, after: 100 },
      '2026-12-02': { before: 100, after: null },
      '2026-12-03': { before: null, after: 300 },
      '2026-12-04': { before: null, after: null },
    },
    'منطقة ب': {
      '2026-12-01': { before: 50, after: 80 },
    },
  };
  const a = computeFlowmeterAnalysis({ data, dates, regions });
  assert.equal(a.readingsCount, 2); // complete only: quantity-bearing
  assert.equal(a.partialReadingsCount, 2); // before-only + after-only
  assert.equal(a.total, 130); // partials contribute no quantity
  const insights = buildFlowmeterInsights(a);
  assert.ok(
    insights.some((s) => s.includes('2 قراءة كاملة') && s.includes('2 ناقصة بلا كمية')),
    insights.join(' | ')
  );
});

test('month with only partial readings reports them instead of claiming no readings', () => {
  const data: FlowmeterMonthData = {
    'منطقة أ': { '2026-12-01': { before: 10, after: null } },
  };
  const a = computeFlowmeterAnalysis({ data, dates, regions });
  assert.equal(a.readingsCount, 0);
  assert.equal(a.partialReadingsCount, 1);
  const insights = buildFlowmeterInsights(a);
  assert.ok(insights[0].includes('1 قراءة ناقصة'), insights[0]);
});

test('audit 2.0.77: completion excludes meter none; negative region cannot push share over 100%', () => {
  const withNone = [
    { city: 'A', name: 'منطقة أ', meter: 'own' as const },
    { city: 'B', name: 'منطقة ب', meter: 'own' as const },
    { city: 'C', name: 'منطقة ج', meter: 'none' as const },
  ];
  const data: FlowmeterMonthData = {
    'منطقة أ': { '2026-12-01': { before: 0, after: 100 } },
    'منطقة ب': { '2026-12-01': { before: 100, after: 50 } },
  };
  const a = computeFlowmeterAnalysis({ data, dates: ['2026-12-01'], regions: withNone });
  assert.equal(a.eligibleRegionsCount, 2);
  assert.equal(a.completionPercent, 100); // 2 filled / (2 eligible x 1 day)
  const top = a.ranking.find((r) => r.name === 'منطقة أ');
  assert.ok((top?.sharePercent ?? 101) <= 100, String(top?.sharePercent));
  assert.equal(top?.sharePercent, 100);
  assert.ok(a.ranking.every((r) => r.sharePercent <= 100 && r.sharePercent >= -100));
});
