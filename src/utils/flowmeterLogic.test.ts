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
  assert.equal(isFlowmeterTemplate({ programName: 'نظام المتابعة' }), false);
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

import {
  FLOWMETER_METER_ID_CUSTOM_KEY,
  GAZALA_WATER_DISTRIBUTION_CONFIG,
  GAZALA_WATER_LOCATIONS,
  buildFlowmeterMonthlyMatrix,
  isValidAllowedFlowmeterLocation,
} from './flowmeterLogic';

test('GAZALA_WATER_LOCATIONS contains exact 37 sites and GAZALA_WATER_DISTRIBUTION_CONFIG matches specification', () => {
  assert.equal(GAZALA_WATER_LOCATIONS.length, 37);
  assert.equal(new Set(GAZALA_WATER_LOCATIONS).size, 37);
  assert.equal(GAZALA_WATER_LOCATIONS[0], 'الغزالة المخطط الشمالي');
  assert.equal(GAZALA_WATER_LOCATIONS[36], 'السليمي FS');
  assert.equal(GAZALA_WATER_DISTRIBUTION_CONFIG.id, 'gazala-water-distribution');
  assert.equal(GAZALA_WATER_DISTRIBUTION_CONFIG.name, 'كمية المياه الموزعة بالغزالة');
  assert.equal(GAZALA_WATER_DISTRIBUTION_CONFIG.firstColumnHeader, 'اسم المدينة/ قرية');
  assert.equal(GAZALA_WATER_DISTRIBUTION_CONFIG.requiredCitySelectionFromListOrCustom, true);
  assert.equal(GAZALA_WATER_DISTRIBUTION_CONFIG.defaultCitiesAndVillages.length, 37);
  assert.equal(GAZALA_WATER_DISTRIBUTION_CONFIG.totalColumn.bottomOrColumnLabel, 'TOTAL');
  assert.equal(GAZALA_WATER_DISTRIBUTION_CONFIG.isolatedFromOtherTemplates, true);
  assert.equal(GAZALA_WATER_DISTRIBUTION_CONFIG.calculationRules.askReadingBeforeAndAfterExplicitly, true);
  assert.equal(GAZALA_WATER_DISTRIBUTION_CONFIG.calculationRules.allowSingleOrBothBeforeAfterImages, true);
  assert.equal(GAZALA_WATER_DISTRIBUTION_CONFIG.calculationRules.readLcdAndMeterValueFromImage, true);
  assert.equal(GAZALA_WATER_DISTRIBUTION_CONFIG.calculationRules.allowManualEditOfReadingCells, true);
  assert.equal(GAZALA_WATER_DISTRIBUTION_CONFIG.calculationRules.consumedFormula, 'readingAfter - readingBefore');
  assert.equal(GAZALA_WATER_DISTRIBUTION_CONFIG.calculationRules.carryForwardLastReadingOnUnrecordedDays, true);
  assert.equal(GAZALA_WATER_DISTRIBUTION_CONFIG.calculationRules.unrecordedDayConsumedQuantity, 0);
  assert.equal(GAZALA_WATER_DISTRIBUTION_CONFIG.calculationRules.warnWhenReadingAfterLessThanReadingBefore, true);
  assert.equal(GAZALA_WATER_DISTRIBUTION_CONFIG.calculationRules.floatingImageInExcelAnchoredToCell, true);
  // Backwards-compatible aliases
  assert.equal(GAZALA_WATER_DISTRIBUTION_CONFIG.templateId, 'gazala-water-distribution');
  assert.equal(GAZALA_WATER_DISTRIBUTION_CONFIG.templateName, 'كمية المياه الموزعة بالغزالة');
  assert.equal(GAZALA_WATER_DISTRIBUTION_CONFIG.fixedFirstColumn.header, 'اسم المدينة/ قرية');
  assert.equal(GAZALA_WATER_DISTRIBUTION_CONFIG.fixedFirstColumn.locations.length, 37);
  assert.equal(GAZALA_WATER_DISTRIBUTION_CONFIG.summaryColumn.label, 'TOTAL');
});

test('isValidAllowedFlowmeterLocation enforces approved Gazala/custom list and rejects empty or invented cities', () => {
  assert.equal(isValidAllowedFlowmeterLocation('', GAZALA_WATER_LOCATIONS).valid, false);
  assert.equal(isValidAllowedFlowmeterLocation('قرية مخترعة غير معتمدة', GAZALA_WATER_LOCATIONS).valid, false);
  const validExact = isValidAllowedFlowmeterLocation('السليمي FS', GAZALA_WATER_LOCATIONS);
  assert.equal(validExact.valid, true);
  assert.equal(validExact.matchedCanonical, 'السليمي FS');
  const validExtraSpaces = isValidAllowedFlowmeterLocation('ريع البكر  والجنفاء ', GAZALA_WATER_LOCATIONS);
  assert.equal(validExtraSpaces.valid, true);
  assert.equal(validExtraSpaces.matchedCanonical, 'ريع البكر والجنفاء');
});

test('applyFlowmeterCarryForward and previewFlowmeterDraftDelta link shared locations on the same flowmeter', () => {
  const sharedGroups = {
    'الروضة الجديدة': 'FM-RAWDA-SHARED',
    'الروضه القديمة': 'FM-RAWDA-SHARED',
  };
  const r1 = makeRec({
    id: 'sh1',
    location: 'الروضة الجديدة',
    operationDate: '01-12-2026',
    customValues: {
      [FLOWMETER_READING_CUSTOM_KEY]: '5000',
      [FLOWMETER_METER_ID_CUSTOM_KEY]: 'FM-RAWDA-SHARED',
    },
  });
  const r2 = makeRec({
    id: 'sh2',
    location: 'الروضه القديمة',
    operationDate: '02-12-2026',
    customValues: {
      [FLOWMETER_READING_CUSTOM_KEY]: '5320',
      [FLOWMETER_METER_ID_CUSTOM_KEY]: 'FM-RAWDA-SHARED',
    },
  });
  const carry = applyFlowmeterCarryForward([r1, r2], [], sharedGroups);
  assert.equal(carry.byRecordId.sh2.previousReading, 5000);
  assert.equal(carry.byRecordId.sh2.dailyQuantity, 320);
  assert.equal(carry.totalQuantity, 320);

  const negDraft = previewFlowmeterDraftDelta(
    {
      operationDate: '03-12-2026',
      location: 'الروضة الجديدة',
      customValues: { [FLOWMETER_READING_CUSTOM_KEY]: '5200' },
      reportIssue: '',
      beforeImageDataUrl: '',
    },
    [r1, r2],
    null,
    [],
    sharedGroups
  );
  assert.equal(negDraft.previousReading, 5320);
  assert.equal(negDraft.expectedQuantity, -120);
  assert.equal(negDraft.isNegativeWarning, true);
});

test('buildFlowmeterMonthlyMatrix carries forward previous reading on completely unrecorded date columns with consumed=0', () => {
  const recDay1 = makeRec({
    id: 'g1',
    location: 'الغزالة المخطط الشمالي',
    operationDate: '01-12-2026',
    customValues: { [FLOWMETER_READING_CUSTOM_KEY]: '1000' },
  });
  const otherSiteDay2 = makeRec({
    id: 'g2',
    location: 'السليمي FS',
    operationDate: '02-12-2026',
    customValues: { [FLOWMETER_READING_CUSTOM_KEY]: '500' },
  });
  const recDay3 = makeRec({
    id: 'g3',
    location: 'الغزالة المخطط الشمالي',
    operationDate: '03-12-2026',
    customValues: { [FLOWMETER_READING_CUSTOM_KEY]: '1450' },
  });

  const matrix = buildFlowmeterMonthlyMatrix({
    records: [recDay3, recDay1, otherSiteDay2],
    locations: GAZALA_WATER_LOCATIONS,
    customColumns: [],
  });

  assert.deepEqual(matrix.isoDates, ['2026-12-01', '2026-12-02', '2026-12-03']);
  // Day 2 had no record for الغزالة المخطط الشمالي, so reading=1000 must carry forward with consumed=0
  assert.equal(matrix.cells['الغزالة المخطط الشمالي']['02-12-2026'].reading, 1000);
  assert.equal(matrix.cells['الغزالة المخطط الشمالي']['02-12-2026'].dailyQuantity, 0);
  assert.equal(matrix.cells['الغزالة المخطط الشمالي']['02-12-2026'].isCarriedForward, true);

  assert.equal(matrix.cells['الغزالة المخطط الشمالي']['03-12-2026'].reading, 1450);
  assert.equal(matrix.cells['الغزالة المخطط الشمالي']['03-12-2026'].dailyQuantity, 450);
  assert.equal(matrix.siteTotals['الغزالة المخطط الشمالي'], 450);
  assert.equal(matrix.grandTotal, 450);
});

test('audit 2.0.77: first reading with explicit قبل counts بعد−قبل, not zero baseline', () => {
  const rec = makeRec({
    id: 'first-before',
    customValues: { [FLOWMETER_READING_CUSTOM_KEY]: '1500', flowmeter_reading_before: '1000' },
  });
  const out = applyFlowmeterCarryForward([rec], []);
  assert.equal(out.rows[0].dailyQuantity, 500);
  assert.equal(out.rows[0].previousReading, 1000);
  assert.equal(out.rows[0].isBaseline, false);
  assert.equal(out.totalQuantity, 500);
  const rec2 = makeRec({ id: 'first-before-2', readingBefore: 200, readingAfter: 350,
    customValues: { [FLOWMETER_READING_CUSTOM_KEY]: '350' } });
  assert.equal(applyFlowmeterCarryForward([rec2], []).totalQuantity, 150);
});

test('audit 2.0.77: matrix grandTotal equals site totals; no-location row visible; duplicate id not doubled', () => {
  const a1 = makeRec({ id: 'a1', location: 'الغزالة', operationDate: '01-12-2026',
    customValues: { [FLOWMETER_READING_CUSTOM_KEY]: '1100', flowmeter_reading_before: '1000' } });
  const a1dup = { ...a1 };
  const noLoc = makeRec({ id: 'n1', location: '', operationDate: '01-12-2026',
    customValues: { [FLOWMETER_READING_CUSTOM_KEY]: '260', flowmeter_reading_before: '200' } });
  const matrix = buildFlowmeterMonthlyMatrix({
    records: [a1, a1dup, noLoc], locations: ['الغزالة'], customColumns: [], monthYear: '2026-12',
  });
  assert.ok(matrix.locations.includes('غير محدد'));
  assert.equal(matrix.siteTotals['الغزالة'], 100);
  assert.equal(matrix.siteTotals['غير محدد'], 60);
  assert.equal(matrix.grandTotal, 160);
  assert.equal(
    matrix.grandTotal,
    Object.values(matrix.siteTotals).reduce((sum, v) => sum + v, 0)
  );
});
