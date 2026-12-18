import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildCustomerCardPrintHtml,
  buildCustomerTimelinePrintHtml,
  safePrintImageSrc,
} from './customerPrintHtml';
import type { CustomerRecord } from './customerInfoTemplate';

const rec = (patch: Partial<CustomerRecord>): CustomerRecord => ({
  key: '1', accountId: '1', customerName: 'عميل', street: '', branch: '',
  district: '', customerClass: '', premiseType: '', meterId: '10603429',
  meterStatus: 'ON', lastMeterRead: '', lastMeterReadDate: '', dailyAverage: null,
  noOfWaterSa: null, waterSaStatus: '', waterSaClass: '', noOfSewerSa: null,
  sewerSaStatus: '', sewerSaClass: '', smartMeter: '', currentBalance: null,
  dueAmount: null, lastMeterChangeDate: '', activeHighBillComplaint: '',
  paymentArrangement: '', raw: {}, photos: {}, ...patch,
});

test('audit 2.0.77: customer card print escapes fields and restricts photo src', () => {
  const html = buildCustomerCardPrintHtml(rec({
    customerName: '<script>alert(1)</script>',
    district: '"><img src=x onerror=alert(2)>',
    street: "a'b\"c",
    photos: {
      meter: 'javascript:alert(3)',
      panel: 'data:image/png;base64,iVBORw0KGgo=',
      location: 'https://example.com/a.jpg" onerror="alert(4)',
    },
  }));
  assert.ok(!html.includes('<script>alert(1)</script>'));
  assert.ok(html.includes('&lt;script&gt;alert(1)&lt;/script&gt;'));
  assert.ok(!html.includes('onerror=alert(2)>'));
  assert.ok(!html.includes('javascript:alert(3)'));
  assert.ok(html.includes('data:image/png;base64,iVBORw0KGgo='));
  assert.ok(!html.includes('" onerror="alert(4)'));
  assert.equal(safePrintImageSrc('http://example.com/a.jpg'), '');
  assert.equal(safePrintImageSrc('https://example.com/a.jpg'), 'https://example.com/a.jpg');
  assert.equal(safePrintImageSrc('data:text/html;base64,PHNjcmlwdD4='), '');
});

test('audit 2.0.77: timeline print escapes labels', () => {
  const html = buildCustomerTimelinePrintHtml(
    [{
      label: '<b>x</b>', executionDate: '<script>alert(1)</script>',
      indicators: { total: 1 } as never, diffFromPrevious: null,
    }],
    { total: 1, waterActive: 1, sewerActive: 0, metersOn: 1 }
  );
  assert.ok(!html.includes('<script>alert(1)</script>'));
  assert.ok(html.includes('&lt;script&gt;'));
});
