import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { applyLanguageToDocument, getStoredLanguage, setStoredLanguage, useLanguage } from '../utils/i18n';

const dashboardSource = readFileSync(
  fileURLToPath(new URL('./OwnerDashboardView.tsx', import.meta.url)),
  'utf8',
);

test('owner dashboard switches Arabic and English copy and direction, with localized accessible labels', async () => {
  const React = (await import('react')).default;
  const { renderToStaticMarkup } = await import('react-dom/server');
  const originalWindow = Object.getOwnPropertyDescriptor(globalThis, 'window');
  const originalDocument = Object.getOwnPropertyDescriptor(globalThis, 'document');
  const originalCustomEvent = Object.getOwnPropertyDescriptor(globalThis, 'CustomEvent');
  const savedLanguage = getStoredLanguage();
  const storage = new Map<string, string>();
  const fakeDocument = { documentElement: { lang: '', dir: '' } };

  Object.defineProperty(globalThis, 'window', {
    configurable: true,
    value: {
      localStorage: {
        getItem: (key: string) => storage.get(key) ?? null,
        setItem: (key: string, value: string) => storage.set(key, value),
      },
      dispatchEvent: () => true,
    },
  });
  Object.defineProperty(globalThis, 'document', { configurable: true, value: fakeDocument });
  Object.defineProperty(globalThis, 'CustomEvent', {
    configurable: true,
    value: class {
      detail: unknown;
      constructor(_type: string, init: { detail?: unknown }) {
        this.detail = init.detail;
      }
    },
  });

  let switchLanguage: (() => void) | undefined;
  const LanguageProbe = () => {
    const { language, dir, toggleLanguage } = useLanguage();
    switchLanguage = toggleLanguage;
    return React.createElement('div', { 'data-language': language, dir }, language);
  };

  try {
    setStoredLanguage('ar');
    const arabicMarkup = renderToStaticMarkup(React.createElement(LanguageProbe));
    assert.equal(getStoredLanguage(), 'ar');
    assert.match(arabicMarkup, /data-language="ar"/);
    assert.match(arabicMarkup, /dir="rtl"/);
    assert.equal(fakeDocument.documentElement.lang, 'ar');
    assert.equal(fakeDocument.documentElement.dir, 'rtl');

    assert.ok(switchLanguage, 'the language hook exposes its toggle action');
    switchLanguage();
    const englishMarkup = renderToStaticMarkup(React.createElement(LanguageProbe));
    assert.equal(getStoredLanguage(), 'en');
    assert.match(englishMarkup, /data-language="en"/);
    assert.match(englishMarkup, /dir="ltr"/);
    assert.equal(fakeDocument.documentElement.lang, 'en');
    assert.equal(fakeDocument.documentElement.dir, 'ltr');

    assert.match(dashboardSource, /const \{ language, toggleLanguage, isRtl \} = useLanguage\(\)/);
    assert.match(dashboardSource, /dir=\{isRtl \? 'rtl' : 'ltr'\}/);
    assert.match(dashboardSource, /data-testid="dashboard-lang-toggle-btn"[\s\S]*?onClick=\{toggleLanguage\}/);
    assert.match(dashboardSource, /aria-label=\{isEn \? 'Switch to Arabic' : 'التبديل إلى الإنجليزية'\}/);
    assert.match(dashboardSource, /join\(isEn \? ', ' : '، '\)/);
    assert.match(dashboardSource, /aria-label=\{isEn \? 'Search sender, recipient, or message' : 'البحث بالمرسل أو المستلم أو نص الرسالة'\}/);
  } finally {
    setStoredLanguage(savedLanguage);
    if (originalWindow) Object.defineProperty(globalThis, 'window', originalWindow);
    else delete (globalThis as { window?: unknown }).window;
    if (originalDocument) Object.defineProperty(globalThis, 'document', originalDocument);
    else delete (globalThis as { document?: unknown }).document;
    if (originalCustomEvent) Object.defineProperty(globalThis, 'CustomEvent', originalCustomEvent);
    else delete (globalThis as { CustomEvent?: unknown }).CustomEvent;
  }

  // Also assert the direction helper explicitly, independent of component rendering.
  const originalDocumentAfter = Object.getOwnPropertyDescriptor(globalThis, 'document');
  const directionDocument = { documentElement: { lang: '', dir: '' } };
  Object.defineProperty(globalThis, 'document', { configurable: true, value: directionDocument });
  try {
    applyLanguageToDocument('ar');
    assert.equal(directionDocument.documentElement.dir, 'rtl');
    applyLanguageToDocument('en');
    assert.equal(directionDocument.documentElement.dir, 'ltr');
  } finally {
    if (originalDocumentAfter) Object.defineProperty(globalThis, 'document', originalDocumentAfter);
    else delete (globalThis as { document?: unknown }).document;
  }
});
