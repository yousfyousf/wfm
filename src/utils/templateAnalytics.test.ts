import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  customerAnalyticsRecords,
  meterRegistryAnalyticsRecords,
  summarizeTemplateAnalytics,
  buildAnalyticsPresentationHtml,
} from './templateAnalytics';
import type { CustomerRecord } from './customerInfoTemplate';

const cust = (patch: Partial<CustomerRecord>): CustomerRecord => ({
  key: 'k', accountId: '1', customerName: 'عميل', street: '', branch: 'الغزالة',
  district: 'الغزالة', customerClass: 'RES', premiseType: 'Home', meterId: '10603429',
  meterStatus: 'ON', lastMeterRead: '', lastMeterReadDate: '2025-10-01', dailyAverage: null,
  noOfWaterSa: 1, waterSaStatus: 'Active', waterSaClass: '', noOfSewerSa: 0,
  sewerSaStatus: '', sewerSaClass: '', smartMeter: 'Y', currentBalance: null,
  dueAmount: null, lastMeterChangeDate: '', activeHighBillComplaint: '',
  paymentArrangement: '', raw: {}, photos: {}, ...patch,
});

test('customer and registry records adapt into analytics rows', () => {
  const rows = customerAnalyticsRecords([
    cust({ key: 'a' }),
    cust({ key: 'b', waterSaStatus: 'Pending Start', district: 'الحفير', lastMeterReadDate: '2025-11-02' }),
  ]);
  assert.equal(rows[0].reportType, 'Active');
  assert.equal(rows[1].location, 'الحفير');
  const reg = meterRegistryAnalyticsRecords([{
    meterNumber: '10603429', source: 'filename', photo: 'x', fileName: '10603429.jpeg',
    registeredAt: '2026-12-18T00:00:00Z', matchedCustomerKey: null,
  }]);
  assert.equal(reg[0].reportType, 'غير مطابق بعد');
  assert.equal(reg[0].contractor, 'اسم الملف');
});

test('summary + presentation are per-template with KPIs, charts, period summary', () => {
  const rows = customerAnalyticsRecords([
    cust({ key: 'a' }), cust({ key: 'b' }),
    cust({ key: 'c', waterSaStatus: 'Stopped', lastMeterReadDate: '2025-11-05' }),
  ]);
  const summary = summarizeTemplateAnalytics('بيانات العملاء والعدادات', rows);
  assert.equal(summary.total, 3);
  assert.equal(summary.topType, 'Active');
  assert.equal(summary.periodLabel, '2025-10 ← 2025-11');
  const html = buildAnalyticsPresentationHtml(summary);
  assert.ok(html.includes('بيانات العملاء والعدادات'));
  assert.ok(html.includes('ما حدث في الفترة'));
  assert.ok(html.includes('bar-fill'));
  assert.equal((html.match(/class="slide/g) || []).length, 6);
});

test('audit 2.0.77: MM-YYYY reports and YYYY-MM templates share one month trend', () => {
  const rows = [
    ...customerAnalyticsRecords([cust({ key: 'a', lastMeterReadDate: '2026-12-01' })]),
  ];
  const report = { ...rows[0], id: 'r1', monthYear: '12-2026', operationDate: '15-12-2026' };
  const summary = summarizeTemplateAnalytics('مختلط', [rows[0], report]);
  assert.deepEqual(summary.byMonth, [{ month: '2026-12', count: 2 }]);
});

test('audit 2.0.77: breakdown over 8 gains أخرى and true distinct location count', () => {
  const records = Array.from({ length: 12 }, (_, i) =>
    cust({ key: `k${i}`, district: `حي ${i}`, branch: 'فرع', lastMeterReadDate: '2026-12-01' })
  );
  const summary = summarizeTemplateAnalytics('عملاء', customerAnalyticsRecords(records));
  assert.equal(summary.locationCount, 12);
  assert.equal(summary.byLocation.length, 9);
  assert.equal(summary.byLocation.at(-1)?.label, 'أخرى');
  assert.equal(summary.byLocation.at(-1)?.count, 4);
  assert.equal(summary.byLocation.reduce((sum, x) => sum + x.count, 0), 12);
  assert.ok(buildAnalyticsPresentationHtml(summary).includes('>12</div><div class="kpi-l">مواقع/أحياء'));
});
