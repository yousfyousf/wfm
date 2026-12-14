import test from 'node:test';
import assert from 'node:assert/strict';
import {
  FLOWMETER_PHOTO_CUSTOM_KEY,
  FLOWMETER_READING_CUSTOM_KEY,
  applyFlowmeterCarryForward,
  isFlowmeterTemplate,
  previewFlowmeterDraftDelta,
  resolveFlowmeterFieldValues,
} from './flowmeterLogic';
import type { ReportRecord } from './reportLogic';

function makeRec(overrides: Partial<ReportRecord>): ReportRecord {
  return {
    id: overrides.id || `r-${Math.random().toString(36).slice(2, 7)}`,
    contractor: 'الخريف',
    reportType: 'قراءة الفولوميتر',
    location: 'الغزالة',
    workOrder: 'FM-1',
    operationDate: '01-12-2026',
    operationStartTime: '08:00',
    whatsappReceivedTime: '',
    assignmentDate: '01-12-2026',
    assignmentTime: '08:00',
    reportIssue: '',
    assignmentDelayMinutes: 0,
    assignmentIssue: '',
    beforeImageDataUrl: '',
    beforeImageName: '',
    afterImageDataUrl: '',
    afterImageName: '',
    monthYear: '12-2026',
    createdAt: '2026-12-01T08:00:00.000Z',
    customValues: {},
    ...overrides,
  };
}

test('isFlowmeterTemplate detects Arabic & English flowmeter/water distribution templates', () => {
  assert.equal(isFlowmeterTemplate({ programName: 'كمية المياه الموزعة بالغزالة' }), true);
  assert.equal(isFlowmeterTemplate({ programName: 'قراءة الفولوميتر الأسبوعي' }), true);
  assert.equal(
    isFlowmeterTemplate({
      programName: 'نظام المتابعة',
      customColumns: [{ id: 'c1', name: 'قراءة العداد الحالية', type: 'number' }],
    }),
    true
  );
  assert.equal(isFlowmeterTemplate({ programName: 'نظام متابعة البلاغات' }), false);
});

test('applyFlowmeterCarryForward computes Day 1=1000 -> Day 2 empty (carries 1000, qty=0) -> Day 3=1500 (qty=500) => TOTAL=500', () => {
  const day1 = makeRec({
    id: 'd1',
    operationDate: '01-12-2026',
    location: 'الغزالة',
    customValues: { [FLOWMETER_READING_CUSTOM_KEY]: '١٠٠٠' },
  });
  const day2 = makeRec({
    id: 'd2',
    operationDate: '02-12-2026',
    location: 'الغزالة',
    customValues: { [FLOWMETER_READING_CUSTOM_KEY]: '' },
  });
  const day3 = makeRec({
    id: 'd3',
    operationDate: '03-12-2026',
    location: 'الغزالة',
    customValues: { [FLOWMETER_READING_CUSTOM_KEY]: '1500' },
  });

  // Intentionally pass out-of-order to verify chronological sorting
  const res = applyFlowmeterCarryForward([day3, day1, day2]);
  assert.equal(res.byRecordId.d1.effectiveReading, 1000);
  assert.equal(res.byRecordId.d1.dailyQuantity, 0);
  assert.equal(res.byRecordId.d1.isBaseline, true);

  assert.equal(res.byRecordId.d2.effectiveReading, 1000);
  assert.equal(res.byRecordId.d2.dailyQuantity, 0);
  assert.equal(res.byRecordId.d2.isCarriedForward, true);

  assert.equal(res.byRecordId.d3.effectiveReading, 1500);
  assert.equal(res.byRecordId.d3.previousReading, 1000);
  assert.equal(res.byRecordId.d3.dailyQuantity, 500);
  assert.equal(res.byRecordId.d3.isNegativeDelta, false);

  assert.equal(res.totalQuantity, 500);
  assert.equal(res.carriedForwardCount, 1);
  assert.equal(res.negativeWarningsCount, 0);
});

test('applyFlowmeterCarryForward isolates locations and flags negative reading deltas', () => {
  const locA1 = makeRec({
    id: 'a1',
    location: 'الغزالة',
    operationDate: '01-12-2026',
    customValues: { [FLOWMETER_READING_CUSTOM_KEY]: '2000' },
  });
  const locA2 = makeRec({
    id: 'a2',
    location: 'الغزالة',
    operationDate: '02-12-2026',
    customValues: { [FLOWMETER_READING_CUSTOM_KEY]: '1800' },
  });
  const locB1 = makeRec({
    id: 'b1',
    location: 'الشنان',
    operationDate: '01-12-2026',
    customValues: { [FLOWMETER_READING_CUSTOM_KEY]: '500' },
  });
  const locB2 = makeRec({
    id: 'b2',
    location: 'الشنان',
    operationDate: '02-12-2026',
    customValues: { [FLOWMETER_READING_CUSTOM_KEY]: '850' },
  });

  const res = applyFlowmeterCarryForward([locA1, locA2, locB1, locB2]);
  assert.equal(res.byRecordId.a2.dailyQuantity, -200);
  assert.equal(res.byRecordId.a2.isNegativeDelta, true);
  assert.equal(res.byRecordId.b2.dailyQuantity, 350);
  assert.equal(res.byRecordId.b2.isNegativeDelta, false);
  assert.equal(res.negativeWarningsCount, 1);
  assert.equal(res.totalQuantity, 150);
});

test('previewFlowmeterDraftDelta computes live expected quantity, carry-forward status, and photo lookup', () => {
  const existing = [
    makeRec({
      id: 'e1',
      location: 'الغزالة',
      operationDate: '01-12-2026',
      customValues: {
        [FLOWMETER_READING_CUSTOM_KEY]: '1000',
        [FLOWMETER_PHOTO_CUSTOM_KEY]: 'data:image/png;base64,AAA',
      },
    }),
    makeRec({
      id: 'e2',
      location: 'الغزالة',
      operationDate: '02-12-2026',
      customValues: { [FLOWMETER_READING_CUSTOM_KEY]: '' },
    }),
  ];

  const photoVals = resolveFlowmeterFieldValues(existing[0]);
  assert.equal(photoVals.photoDataUrl, 'data:image/png;base64,AAA');

  const emptyDraftPreview = previewFlowmeterDraftDelta(
    {
      operationDate: '03-12-2026',
      location: 'الغزالة',
      customValues: { [FLOWMETER_READING_CUSTOM_KEY]: '' },
      reportIssue: '',
      beforeImageDataUrl: '',
    },
    existing
  );
  assert.equal(emptyDraftPreview.previousReading, 1000);
  assert.equal(emptyDraftPreview.isCarriedForwardIfEmpty, true);
  assert.equal(emptyDraftPreview.expectedQuantity, 0);

  const negativePreview = previewFlowmeterDraftDelta(
    {
      operationDate: '03-12-2026',
      location: 'الغزالة',
      customValues: { [FLOWMETER_READING_CUSTOM_KEY]: '900' },
      reportIssue: '',
      beforeImageDataUrl: '',
    },
    existing
  );
  assert.equal(negativePreview.expectedQuantity, -100);
  assert.equal(negativePreview.isNegativeWarning, true);
});
