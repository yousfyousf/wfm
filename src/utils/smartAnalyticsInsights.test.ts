import assert from 'node:assert/strict';
import test from 'node:test';
import { buildSmartAnalyticsSummary } from './smartAnalyticsInsights';
import type { ReportRecord } from './reportLogic';

let seq = 0;
function rec(partial: Partial<ReportRecord>): ReportRecord {
  seq += 1;
  return {
    id: `r${seq}`,
    contractor: 'مقاول أ',
    reportType: 'تسرب عداد',
    location: 'الغزالة',
    workOrder: `WO-${seq}`,
    operationDate: '2026-12-01',
    operationStartTime: '08:00',
    whatsappReceivedTime: '',
    assignmentDate: '2026-12-01',
    assignmentTime: '08:10',
    reportIssue: '',
    assignmentDelayMinutes: 10,
    assignmentIssue: '',
    beforeImageDataUrl: '',
    beforeImageName: '',
    afterImageDataUrl: '',
    afterImageName: '',
    monthYear: '2026-12',
    createdAt: '2026-12-01T08:00:00.000Z',
    ...partial,
  };
}

test('smart analytics: rising trend, forecast, concentration, delay risk', () => {
  const records: ReportRecord[] = [];
  // 60 يوماً: أول 30 بمعدل 1/يوم، آخر 30 بمعدل 3/يوم، أغلبها موقع واحد
  for (let day = 0; day < 60; day += 1) {
    const date = new Date(2026, 9, 1 + day);
    const iso = `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;
    const count = day < 30 ? 1 : 3;
    for (let i = 0; i < count; i += 1) {
      records.push(
        rec({
          operationDate: iso,
          assignmentDate: iso,
          location: i === 0 && day % 5 === 0 ? 'الروضة' : 'الغزالة',
          assignmentDelayMinutes: day >= 30 && i === 0 ? 60 : 10,
        })
      );
    }
  }
  const summary = buildSmartAnalyticsSummary(records, { thresholdMinutes: 15 });
  assert.equal(summary.total, 120);
  assert.ok(summary.trendChangePercent !== null && summary.trendChangePercent > 100);
  assert.ok(summary.forecastNext7Days !== null && summary.forecastNext7Days >= 14);
  const ids = summary.insights.map((i) => i.id);
  assert.ok(ids.includes('trend-30d'));
  assert.ok(ids.includes('forecast-7d'));
  assert.ok(ids.includes('concentration-location'));
  assert.ok(ids.includes('delay-risk'));
  // مرتبة بالأهمية: الأعلى خطورة أولاً
  assert.equal(summary.insights[0].severity, 'high');
});

test('smart analytics: anomaly day, duplicates and missing data flagged', () => {
  const records: ReportRecord[] = [];
  for (let day = 0; day < 30; day += 1) {
    const iso = `2026-11-${String(day + 1).padStart(2, '0')}`;
    records.push(rec({ operationDate: iso, assignmentDate: iso }));
  }
  for (let i = 0; i < 25; i += 1) {
    records.push(
      rec({
        operationDate: '2026-11-15',
        assignmentDate: '2026-11-15',
        workOrder: 'WO-DUP',
        location: i < 3 ? '' : 'الغزالة',
      })
    );
  }
  const summary = buildSmartAnalyticsSummary(records);
  assert.ok(summary.anomalyDays.some((d) => d.date === '2026-11-15'));
  const quality = summary.insights.find((i) => i.id === 'data-quality');
  assert.ok(quality && quality.detailAr.includes('مكرر'));
});

test('smart analytics: empty input invents nothing', () => {
  const summary = buildSmartAnalyticsSummary([]);
  assert.equal(summary.total, 0);
  assert.deepEqual(summary.insights, []);
  assert.equal(summary.forecastNext7Days, null);
});
