import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import test from 'node:test';
import { applyLanguageToDocument, setStoredLanguage, useLanguage } from '../utils/i18n';

test('report and analytics components follow Arabic RTL and English LTR when language changes', () => {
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

  const DirectionProbe = () => {
    const { language, dir } = useLanguage();
    return React.createElement('div', { dir, 'data-language': language }, language);
  };

  try {
    setStoredLanguage('ar');
    const arabicMarkup = renderToStaticMarkup(React.createElement(DirectionProbe));
    assert.match(arabicMarkup, /dir="rtl"/);
    assert.match(arabicMarkup, /data-language="ar"/);
    assert.equal(fakeDocument.documentElement.lang, 'ar');
    assert.equal(fakeDocument.documentElement.dir, 'rtl');

    setStoredLanguage('en');
    const englishMarkup = renderToStaticMarkup(React.createElement(DirectionProbe));
    assert.match(englishMarkup, /dir="ltr"/);
    assert.match(englishMarkup, /data-language="en"/);
    assert.equal(fakeDocument.documentElement.lang, 'en');
    assert.equal(fakeDocument.documentElement.dir, 'ltr');

    for (const file of [
      'ReportForm.tsx',
      'ReportsTable.tsx',
      'ReportsAnalyticsSection.tsx',
      'ComprehensiveAnalyticsView.tsx',
    ]) {
      const source = fs.readFileSync(path.join(process.cwd(), 'src/components', file), 'utf8');
      assert.match(source, /dir=\{isRtl \? 'rtl' : 'ltr'\}/, `${file} binds its surface direction to useLanguage()`);
    }
  } finally {
    if (originalWindow) Object.defineProperty(globalThis, 'window', originalWindow);
    else delete (globalThis as { window?: unknown }).window;
    if (originalDocument) Object.defineProperty(globalThis, 'document', originalDocument);
    else delete (globalThis as { document?: unknown }).document;
    if (originalLocalStorage) Object.defineProperty(globalThis, 'localStorage', originalLocalStorage);
    else delete (globalThis as { localStorage?: unknown }).localStorage;
  }
});

test('fixed analytics-only labels are bilingual while user-provided labels remain unchanged', () => {
  const reportsAnalytics = fs.readFileSync(
    path.join(process.cwd(), 'src/components/ReportsAnalyticsSection.tsx'),
    'utf8'
  );
  const comprehensiveAnalytics = fs.readFileSync(
    path.join(process.cwd(), 'src/components/ComprehensiveAnalyticsView.tsx'),
    'utf8'
  );
  for (const label of [
    'Fully documented (before and after)',
    'Partially documented (one photo)',
    'No photos',
    "'غير محدد': 'Unspecified'",
  ]) {
    assert.ok(reportsAnalytics.includes(label), `missing report analytics label: ${label}`);
  }
  assert.ok(comprehensiveAnalytics.includes("const unspecifiedLabel = isEn ? 'Unspecified' : 'غير محدد'"));
  assert.ok(comprehensiveAnalytics.includes('displayContractorName(name)'));
  assert.ok(comprehensiveAnalytics.includes('r.reportType.trim() || unspecifiedLabel'));
});
