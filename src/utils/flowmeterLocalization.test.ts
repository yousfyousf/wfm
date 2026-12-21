import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { translateFlowmeterImportMessage } from './flowmeterExcelImport';
import { translateFlowmeterTemplateMessage } from './flowmeterMonthlyTemplate';

const source = (path: string) => readFileSync(new URL(path, import.meta.url), 'utf8');

test('flowmeter import messages use Arabic and English without changing the data/error identity', () => {
  const arabic = 'الملف فارغ أو الورقة لا تحتوي على بيانات.';
  assert.equal(translateFlowmeterImportMessage(arabic, 'ar'), arabic);
  assert.equal(translateFlowmeterImportMessage(arabic, 'en'), 'The file is empty or the worksheet contains no data.');
  assert.equal(
    translateFlowmeterImportMessage('تم تجاهل 2 يوم من شهور أخرى؛ يُستورد شهر واحد في كل مرة (2026-12).', 'en'),
    'Skipped 2 day(s) from other months; only one month is imported at a time (2026-12).',
  );
});

test('flowmeter service validation messages are classified and translated without translating user data', () => {
  assert.equal(translateFlowmeterTemplateMessage('اختر المنطقة/المدينة.', 'ar'), 'اختر المنطقة/المدينة.');
  assert.equal(translateFlowmeterTemplateMessage('اختر المنطقة/المدينة.', 'en'), 'Select a location/city.');
  assert.equal(translateFlowmeterTemplateMessage('قراءة بعد يجب أن تكون رقماً.', 'en'), 'The After reading must be a number.');
  assert.equal(translateFlowmeterTemplateMessage('الحد الأقصى 200 مكاناً في القالب.', 'en'), 'The template limit is 200 locations.');
  assert.equal(
    translateFlowmeterTemplateMessage('قراءة «الغزالة FS» بتاريخ 2026-12-01 بلا «قبل» فلا يمكن ضبط كميتها.', 'en'),
    'Reading for “الغزالة FS” on 2026-12-01 has no Before value, so its quantity cannot be set.',
  );
  assert.equal(translateFlowmeterTemplateMessage('Unclassified application error', 'en'), 'Unclassified application error');
});

test('owned UI components read the central language and bind layout direction to it', () => {
  const files = [
    '../components/CustomerInfoTemplateView.tsx',
    '../components/MeterSearchView.tsx',
    '../components/FlowmeterMonthlyTemplateView.tsx',
    '../components/ExcelImportReviewModal.tsx',
  ];
  for (const path of files) {
    const view = source(path);
    assert.match(view, /useLanguage\(\)/, `${path} uses the central language setting`);
    assert.match(view, /dir=\{dir\}/, `${path} binds its direction to the selected language`);
  }
  const flowmeter = source('../components/FlowmeterMonthlyTemplateView.tsx');
  assert.match(flowmeter, /dir=\{dir\} lang=\{language\}/);
  assert.match(flowmeter, /translateFlowmeterTemplateMessage\(err, language\)/);
  assert.match(flowmeter, /language,\s*styleConfig:/);
  const modal = source('../components/ExcelImportReviewModal.tsx');
  assert.match(modal, /'Review Excel import'/);
  assert.match(modal, /'مراجعة استيراد ملف Excel'/);
  assert.match(modal, /tr\('المقاول', 'Contractor'\)/);
  assert.match(modal, /tr\('نوع البلاغ', 'Report type'\)/);
  assert.match(modal, /Assignment delay reason/);
  assert.match(modal, /Required: enter the assignment delay reason/);
});
