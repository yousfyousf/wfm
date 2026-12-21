import test from 'node:test';
import assert from 'node:assert/strict';
import {
  localizeExcelImportIssue,
  localizeExcelReviewValidationError,
} from './excelImportLocalization';
import type { ExcelImportIssue } from './excelImport';

const issue = (overrides: Partial<ExcelImportIssue>): ExcelImportIssue => ({
  field: 'operationDate',
  label: 'تاريخ العملية',
  rawValue: '31/02/2026',
  reason: 'صيغة التاريخ "31/02/2026" غير معروفة (المطلوب DD-MM-YYYY)',
  suggestedValue: '01-03-2026',
  ...overrides,
});

test('Excel import issue labels and fixed reasons localize while file values stay unchanged', () => {
  const ar = issue({});
  assert.deepEqual(localizeExcelImportIssue(ar, 'ar'), ar);
  const en = localizeExcelImportIssue(ar, 'en');
  assert.equal(en.label, 'Operation date');
  assert.equal(en.reason, 'Unrecognized date format "31/02/2026" (expected DD-MM-YYYY).');
  assert.equal(en.rawValue, '31/02/2026');
  assert.equal(en.suggestedValue, '01-03-2026');

  const duplicate = localizeExcelImportIssue(issue({
    field: 'duplicate',
    label: 'تكرار CCB موجود مسبقاً',
    rawValue: '12345678901234',
    reason: 'رقم CCB / أمر العمل 12345678901234 مسجل مسبقاً (حائل · 01-12-2026) ولا يمكن إضافته أكثر من مرة',
    suggestedValue: 'تحديث السجل الموجود أو تجاهل الصف',
  }), 'en');
  assert.equal(duplicate.label, 'Duplicate CCB / work order');
  assert.equal(duplicate.reason, 'CCB / work order 12345678901234 is already registered (حائل · 01-12-2026) and cannot be added twice.');
  assert.equal(duplicate.suggestedValue, 'Update the existing record or skip the row');
});

test('validation text localizes application-owned words and preserves configured field titles', () => {
  assert.equal(
    localizeExcelReviewValidationError('رقم أمر العمل \\ العملية يجب أن يتكون من 14 خانة (الحالي: 12).', 'en'),
    'Work-order number must contain 14 digits (currently 12).',
  );
  assert.equal(
    localizeExcelReviewValidationError('مدة التسجيل & للإسناد (30 دقيقة) تجاوزت 15 دقيقة — يجب توضيح سبب التأخير (سبب مخصص).', 'en'),
    'Entry-to-assignment duration (30 min) exceeds 15 min — explain the delay (سبب مخصص).',
  );
  assert.equal(
    localizeExcelReviewValidationError('يرجى إدخال اسم عمود مخصص.', 'en'),
    'Please enter اسم عمود مخصص.',
  );
  const ar = 'صيغة تاريخ العملية يجب أن تكون DD-MM-YYYY.';
  assert.equal(localizeExcelReviewValidationError(ar, 'ar'), ar);
});
