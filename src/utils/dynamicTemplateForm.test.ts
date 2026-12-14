import test from 'node:test';
import assert from 'node:assert/strict';
import {
  prepareDraftForDynamicSubmit,
  resolveDynamicFormModel,
  validateDynamicTemplateDraft,
} from './dynamicTemplateForm';
import { FLOWMETER_READING_CUSTOM_KEY } from './flowmeterLogic';
import type { ReportDraft } from './reportLogic';

function makeBaseDraft(overrides: Partial<ReportDraft> = {}): ReportDraft {
  return {
    contractor: '',
    reportType: '',
    location: 'الغزالة',
    workOrder: '',
    operationDate: '05-12-2026',
    operationStartTime: '',
    whatsappReceivedTime: '',
    assignmentDate: '05-12-2026',
    assignmentTime: '',
    reportIssue: '',
    assignmentIssue: '',
    beforeImageDataUrl: '',
    beforeImageName: '',
    afterImageDataUrl: '',
    afterImageName: '',
    customValues: {},
    ...overrides,
  };
}

test('resolveDynamicFormModel detects flowmeter mode and respects hiddenColumns', () => {
  const fmModel = resolveDynamicFormModel({
    programName: 'كمية المياه الموزعة بالغزالة',
    hiddenColumns: ['المقاول'],
  });
  assert.equal(fmModel.mode, 'flowmeter');
  assert.equal(fmModel.isCoreVisible('المقاول'), false);
  assert.equal(fmModel.showAfterPhoto, false);
  assert.equal(fmModel.showBeforePhoto, true);

  const customModel = resolveDynamicFormModel({
    programName: 'فحص المحطات',
    hiddenColumns: ['وقت الاستلام بالواتساب', 'أمر العمل \\ العملية'],
    customColumns: [{ id: 'c1', name: 'ضغط الخط', type: 'number' }],
  });
  assert.equal(customModel.mode, 'custom_template');
  assert.equal(customModel.isCoreVisible('وقت الاستلام بالواتساب'), false);
  assert.equal(customModel.isCoreVisible('أمر العمل \\ العملية'), false);
  assert.equal(customModel.visibleCustomColumns.length, 1);
});

test('prepareDraftForDynamicSubmit and validateDynamicTemplateDraft allow empty flowmeter reading for carry-forward without 14-digit CCB error', () => {
  const model = resolveDynamicFormModel({
    programName: 'قراءة الفولوميتر',
  });
  const prepared = prepareDraftForDynamicSubmit(
    makeBaseDraft({ customValues: { [FLOWMETER_READING_CUSTOM_KEY]: '' } }),
    model,
    2
  );
  assert.ok(prepared.workOrder.startsWith('FM-'));
  const errs = validateDynamicTemplateDraft(prepared, model);
  assert.equal(errs.length, 0);

  const badReading = prepareDraftForDynamicSubmit(
    makeBaseDraft({ customValues: { [FLOWMETER_READING_CUSTOM_KEY]: 'abc-xyz' } }),
    model,
    2
  );
  const badErrs = validateDynamicTemplateDraft(badReading, model);
  assert.equal(badErrs.length, 1);
});

test('validateDynamicTemplateDraft respects hidden core columns in custom templates', () => {
  const model = resolveDynamicFormModel({
    programName: 'نموذج مخصص',
    hiddenColumns: ['المقاول', 'أمر العمل \\ العملية', 'نوع البلاغ'],
    customColumns: [{ id: 'c_pressure', name: 'الضغط', type: 'number' }],
  });
  const prepared = prepareDraftForDynamicSubmit(
    makeBaseDraft({
      location: 'حائل',
      customValues: { c_pressure: '4.5' },
    }),
    model,
    0
  );
  const errs = validateDynamicTemplateDraft(prepared, model, { flexibleWorkOrder: true });
  assert.equal(errs.length, 0);
});

import { GAZALA_WATER_LOCATIONS } from './flowmeterLogic';

test('validateDynamicTemplateDraft blocks empty or invented locations for Gazala Water Distribution template', () => {
  const model = resolveDynamicFormModel({
    programName: 'كمية المياه الموزعة بالغزالة',
  });

  const emptyPrepared = prepareDraftForDynamicSubmit(
    makeBaseDraft({ location: '   ' }),
    model,
    0,
    GAZALA_WATER_LOCATIONS
  );
  assert.equal(emptyPrepared.location, '');
  const emptyErrs = validateDynamicTemplateDraft(emptyPrepared, model, {
    allowedFlowmeterLocations: GAZALA_WATER_LOCATIONS,
    requireAllowedFlowmeterLocation: true,
  });
  assert.equal(emptyErrs.length, 1);

  const inventedPrepared = prepareDraftForDynamicSubmit(
    makeBaseDraft({ location: 'مدينة غير معتمدة' }),
    model,
    0,
    GAZALA_WATER_LOCATIONS
  );
  const inventedErrs = validateDynamicTemplateDraft(inventedPrepared, model, {
    allowedFlowmeterLocations: GAZALA_WATER_LOCATIONS,
    requireAllowedFlowmeterLocation: true,
  });
  assert.equal(inventedErrs.length, 1);

  const validPrepared = prepareDraftForDynamicSubmit(
    makeBaseDraft({ location: 'السليمي FS', customValues: { [FLOWMETER_READING_CUSTOM_KEY]: '1200' } }),
    model,
    0,
    GAZALA_WATER_LOCATIONS
  );
  const validErrs = validateDynamicTemplateDraft(validPrepared, model, {
    allowedFlowmeterLocations: GAZALA_WATER_LOCATIONS,
    requireAllowedFlowmeterLocation: true,
  });
  assert.equal(validErrs.length, 0);
});
