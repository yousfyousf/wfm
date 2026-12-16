import assert from 'node:assert/strict';
import test from 'node:test';
import {
  codeTemplateAnalyticsRecords,
  flowmeterMonthlyAnalyticsRecords,
  parseCodeTemplateValues,
} from './templateAnalyticsData';
import { DEFAULT_REPORT_TYPES } from './reportLogic';

test('report type suggestions are exactly the fixed five', () => {
  assert.deepEqual(DEFAULT_REPORT_TYPES, [
    'تسرب عداد',
    'تسرب شبكة المياه',
    'تسرب من توصيلة منزلية',
    'انقطاع مياه',
    'خدمات البيئة',
  ]);
});

test('flowmeter monthly analytics records carry quantity = after - before', () => {
  const records = flowmeterMonthlyAnalyticsRecords(
    {
      data: {
        '2026-12': {
          'الروضة FS': {
            '2026-12-01': { before: 100, after: 130 },
            '2026-12-02': { before: 130, after: 175 },
            '2026-12-03': { before: null, after: null },
          },
        },
        '2026-11': {
          'الغزالة FS': { '2026-11-30': { before: 500, after: 560 } },
        },
      },
      photos: {},
    },
    'tab-fm'
  );
  assert.equal(records.length, 3);
  assert.equal(records[0].location, 'الغزالة FS');
  assert.equal(records[0].consumption, 60);
  assert.equal(records[1].consumption, 30);
  assert.equal(records[2].consumption, 45);
  assert.equal(records[1].monthYear, '2026-12');
  assert.equal(records[1].customValues?.flowmeter_quantity, '30');
  assert.deepEqual(flowmeterMonthlyAnalyticsRecords(null, 'x'), []);
});

test('code template analytics records carry its own columns and rows', () => {
  const definition = {
    name: 'قالب كود',
    columns: [
      { id: 'qty', name: 'الكمية', type: 'number' as const },
      { id: 'day', name: 'اليوم', type: 'date' as const },
    ],
    rows: ['منطقة أ', 'منطقة ب'],
    indicators: [],
  };
  const records = codeTemplateAnalyticsRecords(
    definition,
    parseCodeTemplateValues(
      JSON.stringify({
        'منطقة أ': { qty: '42', day: '2026-12-05' },
        'منطقة ب': { qty: '', day: '' },
      })
    ),
    'tab-code'
  );
  assert.equal(records.length, 1);
  assert.equal(records[0].location, 'منطقة أ');
  assert.equal(records[0].customValues?.qty, '42');
  assert.equal(records[0].customValues?.['الكمية'], '42');
  assert.equal(records[0].monthYear, '2026-12');
  assert.deepEqual(parseCodeTemplateValues('not json'), {});
});
