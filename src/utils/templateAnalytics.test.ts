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
