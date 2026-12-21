import assert from 'node:assert/strict';
import test from 'node:test';
import { getStoredLanguage, setStoredLanguage } from './i18n';
import { GENERIC_FIELD_LABELS_AR } from './customerInfoTemplate';
import {
  customerFieldLabel,
  customerImportPreviewText,
  customerMappingText,
  customerReadingAnomalyText,
  customerUploadGuardText,
  meterBulkReportText,
  meterPhotoReasonText,
} from './customerDataLocalization';
import type { GenericMapping } from './customerInfoTemplate';

test('customer and meter data messages switch Arabic/English while preserving user values and RTL/LTR direction', () => {
  const originalDocument = Object.getOwnPropertyDescriptor(globalThis, 'document');
  const originalWindow = Object.getOwnPropertyDescriptor(globalThis, 'window');
  const originalCustomEvent = Object.getOwnPropertyDescriptor(globalThis, 'CustomEvent');
  const documentElement = { lang: '', dir: '' };
  class TestCustomEvent {
    type: string;
    detail?: { language?: string };
    constructor(type: string, init?: { detail?: { language?: string } }) { this.type = type; this.detail = init?.detail; }
  }
  Object.defineProperty(globalThis, 'document', { configurable: true, value: { documentElement } });
  Object.defineProperty(globalThis, 'window', { configurable: true, value: { dispatchEvent: () => true } });
  Object.defineProperty(globalThis, 'CustomEvent', { configurable: true, value: TestCustomEvent });
  try {
    const warning = 'تنبيه: أغلب سجلات الملف الجديد من «حي النخيل» بينما الحالي من «حي الندى» — قد يكون ملف منطقة أخرى.';
    const anomaly = 'قراءة راجعة في 2026-11-01: 180 ← 165';
    const mapping: GenericMapping = {
      headerRow: 0,
      columns: { customerName: 1, meterId: 2 },
      headers: ['unused', 'Customer Name', 'رقم الساعة'],
      source: { customerName: 'header', meterId: 'values' },
    };
    const summary = { total: 4, matched: 2, matchedByName: 1, updated: 1, filled: 1, added: 1, conflicts: 0, skipped: 0 };
    const ambiguous = [{ name: 'سارة العتيبي', candidates: 2 }];
    const uncertain = 'اسم الملف يقترح الرقم 12345678 لكن لم يطابقه مصدر مستقل من الصورة — راجع الرقم. مقارنة OCR — المحلي: 12345678؛ السحابي: لا قراءة (محلي فقط).';
    const bulkReport = 'معالجة 3 صورة: سُجّل في قائمة العدادات 2 (باركود 1 · تعرّف الرقم من الصورة 1 · اسم ملف 0) · مكرر 0 · تحتاج تأكيدك/توضيحك 1 · إحداثيات غير مقروءة 2 · صور لم يُقرأ رقمها 0. مقارنة OCR المحلي/السحابي: اتفاق 1 · اختلاف/غموض 1 · محلي فقط 1 · سحابي فقط 0 · بلا قراءة 0. · 1 صورة مؤكدة من قبل سُجّلت فورًا دون سؤال تنبيه: نفس الصورة مسجلة لعدادين مختلفين: 12345678 و 87654321 — راجعها. تنبيه: تعذر تشغيل محرك قراءة الأرقام المحلي؛ استمر التسجيل باستخدام المصادر المتاحة. تنبيه: تعذر الوصول إلى خدمة التعرف على الصور؛ استمر التسجيل باستخدام المصادر المتاحة.';

    setStoredLanguage('ar');
    assert.equal(documentElement.lang, 'ar');
    assert.equal(documentElement.dir, 'rtl');
    assert.equal(getStoredLanguage(), 'ar');
    assert.match(customerUploadGuardText(warning, getStoredLanguage()), /حي النخيل/);
    assert.equal(customerFieldLabel('meterId', 'رقم العداد', getStoredLanguage()), 'رقم العداد');
    assert.match(customerMappingText(mapping, GENERIC_FIELD_LABELS_AR, getStoredLanguage()), /Customer Name/);
    assert.match(customerReadingAnomalyText(anomaly, getStoredLanguage()), /قراءة راجعة/);
    assert.match(customerImportPreviewText(summary, ambiguous, getStoredLanguage()), /سارة العتيبي/);
    assert.match(meterPhotoReasonText(uncertain, getStoredLanguage()), /اسم الملف يقترح الرقم/);
    assert.match(meterBulkReportText(bulkReport, getStoredLanguage()), /معالجة 3 صورة/);

    setStoredLanguage('en');
    assert.equal(documentElement.lang, 'en');
    assert.equal(documentElement.dir, 'ltr');
    assert.equal(getStoredLanguage(), 'en');
    const englishWarning = customerUploadGuardText(warning, getStoredLanguage());
    assert.match(englishWarning, /Warning: most records/);
    assert.match(englishWarning, /حي النخيل/);
    assert.equal(customerFieldLabel('meterId', 'رقم العداد', getStoredLanguage()), 'Meter number');
    const englishMapping = customerMappingText(mapping, GENERIC_FIELD_LABELS_AR, getStoredLanguage());
    assert.match(englishMapping, /Name ← «Customer Name»/);
    assert.match(englishMapping, /Meter number/);
    assert.match(englishMapping, /رقم الساعة/);
    assert.match(customerReadingAnomalyText(anomaly, getStoredLanguage()), /Reading decreased on 2026-11-01: 180 → 165/);
    const englishPreview = customerImportPreviewText(summary, ambiguous, getStoredLanguage());
    assert.match(englishPreview, /4 rows total/);
    assert.match(englishPreview, /سارة العتيبي \(2\)/);
    assert.match(meterPhotoReasonText(uncertain, getStoredLanguage()), /The filename suggests meter number 12345678/);
    const englishBulkReport = meterBulkReportText(bulkReport, getStoredLanguage());
    assert.match(englishBulkReport, /Processed 3 photo\(s\)/);
    assert.match(englishBulkReport, /12345678 and 87654321/);
    assert.match(englishBulkReport, /previously confirmed photo\(s\) registered without asking/);
    assert.match(englishBulkReport, /local number-reading engine could not start/);
    assert.match(englishBulkReport, /image-recognition service was unavailable/);
    assert.doesNotMatch(englishBulkReport, /TimeoutError|HTTP 503|https?:\/\//);
    assert.doesNotMatch(meterPhotoReasonText(uncertain, getStoredLanguage()), /اسم الملف يقترح/);
  } finally {
    if (originalDocument) Object.defineProperty(globalThis, 'document', originalDocument); else Reflect.deleteProperty(globalThis, 'document');
    if (originalWindow) Object.defineProperty(globalThis, 'window', originalWindow); else Reflect.deleteProperty(globalThis, 'window');
    if (originalCustomEvent) Object.defineProperty(globalThis, 'CustomEvent', originalCustomEvent); else Reflect.deleteProperty(globalThis, 'CustomEvent');
    setStoredLanguage('ar');
  }
});
