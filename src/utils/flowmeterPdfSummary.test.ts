import assert from 'node:assert/strict';
import test from 'node:test';
import { buildFlowmeterPdfSummaryHtml } from './flowmeterPdfSummary';
import type { FlowmeterMonthData } from './flowmeterMonthlyTemplate';

const regions = [
  { city: 'Al Narjis', name: 'حي النرجس' },
  { city: '', name: 'الروضة FS' },
  { city: '', name: '<script>alert(1)</script>' },
];

const data: FlowmeterMonthData = {
  'حي النرجس': {
    '2026-12-01': { before: 100, after: 160 },
    '2026-12-02': { before: 160, after: 230 },
  },
  'الروضة FS': {
    '2026-12-01': { before: 50, after: 40 },
  },
};

test('pdf summary: presentation page with KPIs, trend, ranking, indicators', () => {
  const html = buildFlowmeterPdfSummaryHtml({
    year: 2026,
    month: 12,
    regions,
    data,
    generatedAt: new Date('2026-12-17T00:00:00Z'),
  });
  assert.ok(html.startsWith('<!DOCTYPE html>'));
  assert.ok(html.includes('dir="rtl"'));
  assert.ok(html.includes('ملخص قراءة الفلوميتر + الكمية'));
  assert.ok(html.includes('ديسمبر 2026'));
  // total = 60 + 70 - 10 = 120, top region حي النرجس
  assert.ok(html.includes('إجمالي كمية الشهر'));
  assert.ok(html.includes('120'));
  assert.ok(html.includes('حي النرجس'));
  assert.ok(html.includes('اتجاه إجمالي الكمية اليومي'));
  assert.ok(html.includes('<svg'));
  assert.ok(html.includes('ترتيب المناطق حسب إجمالي كمية الشهر'));
  assert.ok(html.includes('مؤشرات كل منطقة'));
  assert.ok(html.includes('التحليل والتنبيهات التلقائية'));
  assert.ok(html.includes('@page'));
});

test('pdf summary: escapes region names and handles an empty month', () => {
  const html = buildFlowmeterPdfSummaryHtml({
    year: 2026,
    month: 12,
    regions,
    data: {},
  });
  assert.ok(!html.includes('<script>alert(1)</script>'));
  assert.ok(html.includes('&lt;script&gt;'));
  assert.ok(html.includes('لا توجد قراءات كاملة'));
});
