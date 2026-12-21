import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import test from 'node:test';
import { setStoredLanguage } from '../utils/i18n';
import {
  localizeActiveTemplateCopy,
  localizeActiveTemplateImportWarning,
  localizeActiveTemplateValidationMessage,
} from './activeTemplateMessages';
import { CellSelectionBar } from './CellSelectionBar';

test('active template and shared cell selection labels follow Arabic RTL and English LTR', () => {
  const originalWindow = Object.getOwnPropertyDescriptor(globalThis, 'window');
  const originalDocument = Object.getOwnPropertyDescriptor(globalThis, 'document');
  const originalLocalStorage = Object.getOwnPropertyDescriptor(globalThis, 'localStorage');
  const stored = new Map<string, string>();
  const fakeDocument = { documentElement: { lang: '', dir: '' } };
  const fakeWindow = {
    dispatchEvent: () => true,
    addEventListener: () => undefined,
    removeEventListener: () => undefined,
  };
  Object.defineProperty(globalThis, 'window', { configurable: true, value: fakeWindow });
  Object.defineProperty(globalThis, 'document', { configurable: true, value: fakeDocument });
  Object.defineProperty(globalThis, 'localStorage', {
    configurable: true,
    value: {
      getItem: (key: string) => stored.get(key) ?? null,
      setItem: (key: string, value: string) => stored.set(key, value),
    },
  });

  try {
    setStoredLanguage('ar');
    const arabicMarkup = renderToStaticMarkup(
      React.createElement(CellSelectionBar, {
        count: 2,
        onCopy: () => undefined,
        onFill: () => undefined,
        onClearCells: () => undefined,
        onDeselect: () => undefined,
      })
    );
    assert.match(arabicMarkup, /dir="rtl"/);
    assert.match(arabicMarkup, /lang="ar"/);
    assert.match(arabicMarkup, /إجراءات الخلايا المحددة/);
    assert.match(arabicMarkup, />\s*نسخ<\/button>/);
    assert.equal(fakeDocument.documentElement.dir, 'rtl');

    setStoredLanguage('en');
    const englishMarkup = renderToStaticMarkup(
      React.createElement(CellSelectionBar, {
        count: 2,
        unitLabel: 'خلية قراءة',
        fillPlaceholder: 'رقم التعبئة / الصق أرقاماً',
        onCopy: () => undefined,
        onFill: () => undefined,
        onClearCells: () => undefined,
        onDeselect: () => undefined,
      })
    );
    assert.match(englishMarkup, /dir="ltr"/);
    assert.match(englishMarkup, /lang="en"/);
    assert.match(englishMarkup, /Selected cell actions/);
    assert.match(englishMarkup, />\s*Copy<\/button>/);
    assert.match(englishMarkup, /Selected 2 reading cells/);
    assert.match(englishMarkup, /placeholder="Fill number \/ paste numbers"/);
    assert.equal(fakeDocument.documentElement.dir, 'ltr');

    const activeTemplate = fs.readFileSync(
      path.join(process.cwd(), 'src/components/ActiveTemplateInspectionView.tsx'),
      'utf8'
    );
    assert.match(activeTemplate, /dir=\{isRtl \? 'rtl' : 'ltr'\}/);
    assert.match(activeTemplate, /lang=\{language\}/);
    assert.ok(activeTemplate.includes("isEn ? 'Loading…' : 'جاري التحميل…'"));
    assert.match(activeTemplate, /localizeActiveTemplateValidationMessage\(message, isEn\)/);
    assert.match(activeTemplate, /isEn \? 'TOTAL' : 'الإجمالي'/);
  } finally {
    if (originalWindow) Object.defineProperty(globalThis, 'window', originalWindow);
    else delete (globalThis as { window?: unknown }).window;
    if (originalDocument) Object.defineProperty(globalThis, 'document', originalDocument);
    else delete (globalThis as { document?: unknown }).document;
    if (originalLocalStorage) Object.defineProperty(globalThis, 'localStorage', originalLocalStorage);
    else delete (globalThis as { localStorage?: unknown }).localStorage;
  }
});

test('active-template validation and import alerts use safe bilingual copy without translating entered values', () => {
  assert.equal(
    localizeActiveTemplateCopy('حُفظ السجل.', 'Record saved.', false),
    'حُفظ السجل.'
  );
  assert.equal(
    localizeActiveTemplateCopy('حُفظ السجل.', 'Record saved.', true),
    'Record saved.'
  );
  assert.equal(
    localizeActiveTemplateValidationMessage('يرجى إدخال اسم موقع أضافه المستخدم.', true),
    'Please enter اسم موقع أضافه المستخدم.'
  );
  assert.equal(
    localizeActiveTemplateValidationMessage(
      'صيغة تاريخ العملية يجب أن تكون DD-MM-YYYY.',
      true
    ),
    'Operation date must use DD-MM-YYYY format.'
  );
  assert.equal(
    localizeActiveTemplateValidationMessage(
      'الموقع "الحي الشرقي" غير مدرج في القائمة المعتمدة. اختر مدينة/قرية من القائمة أو أضفها للقائمة أولاً.',
      true
    ),
    'الموقع "الحي الشرقي" is not in the approved list. Choose a city/village from the list or add it first.'
  );
  assert.equal(
    localizeActiveTemplateValidationMessage(
      'قرائة الفلومياتر يجب أن تكون رقماً صالحاً (أو اتركها فارغة للترحيل التلقائي).',
      true
    ),
    'Meter reading must be a valid number, or leave it empty for automatic carry-forward.'
  );
  assert.equal(
    localizeActiveTemplateValidationMessage(
      'يرجى تحديد خلية قابلة للتحرير واحدة على الأقل.',
      true
    ),
    'Select at least one editable cell.'
  );
  assert.equal(
    localizeActiveTemplateValidationMessage(
      'مدة التسجيل & للإسناد (22 دقيقة) تجاوزت 15 دقيقة — يجب توضيح سبب التأخير (ملاحظة خاصة).',
      true
    ),
    'The registration-to-assignment time (22 min) exceeded 15 min — explain the delay in ملاحظة خاصة.'
  );
  assert.equal(
    localizeActiveTemplateImportWarning(
      'تم رصد 2 صورة مدمجة بحجم كبير تتجاوز حد المزامنة الفورية — تم الاحتفاظ بجميع السجلات وقد تُستثنى الصور الكبيرة عند الرفع السحابي.',
      true
    ),
    '2 embedded image(s) exceed the immediate sync size limit. All records were kept; large images may be excluded from cloud upload.'
  );
  const rawProviderError = 'ProviderX HTTP 503: upstream_busy https://provider.invalid/key';
  const englishWarning = localizeActiveTemplateImportWarning(rawProviderError, true);
  const arabicWarning = localizeActiveTemplateImportWarning(rawProviderError, false);
  assert.ok(!englishWarning.includes('ProviderX'));
  assert.ok(!englishWarning.includes('https://'));
  assert.ok(!arabicWarning.includes('ProviderX'));
  assert.ok(!arabicWarning.includes('https://'));
});
