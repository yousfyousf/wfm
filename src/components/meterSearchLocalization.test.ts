import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { setStoredLanguage } from '../utils/i18n';

const componentSource = readFileSync(new URL('./MeterSearchView.tsx', import.meta.url), 'utf8');

test('MeterSearchView switches fixed copy and direction with the central Arabic/English setting', () => {
  const originalDocument = Object.getOwnPropertyDescriptor(globalThis, 'document');
  const originalWindow = Object.getOwnPropertyDescriptor(globalThis, 'window');
  const originalCustomEvent = Object.getOwnPropertyDescriptor(globalThis, 'CustomEvent');
  const documentElement = { lang: '', dir: '' };
  const dispatched: Array<{ type: string; detail?: { language?: string } }> = [];

  class TestCustomEvent {
    type: string;
    detail?: { language?: string };
    constructor(type: string, init?: { detail?: { language?: string } }) {
      this.type = type;
      this.detail = init?.detail;
    }
  }

  Object.defineProperty(globalThis, 'document', { configurable: true, value: { documentElement } });
  Object.defineProperty(globalThis, 'window', {
    configurable: true,
    value: { dispatchEvent: (event: TestCustomEvent) => { dispatched.push(event); return true; } },
  });
  Object.defineProperty(globalThis, 'CustomEvent', { configurable: true, value: TestCustomEvent });

  try {
    assert.match(componentSource, /useLanguage\(\)/, 'view reads the central language hook');
    assert.match(componentSource, /const tr = \(ar: string, en: string\) => language === 'ar' \? ar : en/);
    assert.match(componentSource, /data-testid="meter-search-template" dir=\{dir\}/, 'view direction follows the selected language');
    assert.match(componentSource, /tr\('تصدير كل العدادات', 'Export all meters'\)/);
    assert.match(componentSource, /tr\('قراءة باركود العداد', 'Scan meter barcode'\)/);

    setStoredLanguage('ar');
    assert.equal(documentElement.lang, 'ar');
    assert.equal(documentElement.dir, 'rtl');
    assert.equal(dispatched.at(-1)?.detail?.language, 'ar');

    setStoredLanguage('en');
    assert.equal(documentElement.lang, 'en');
    assert.equal(documentElement.dir, 'ltr');
    assert.equal(dispatched.at(-1)?.detail?.language, 'en');
  } finally {
    if (originalDocument) Object.defineProperty(globalThis, 'document', originalDocument);
    else Reflect.deleteProperty(globalThis, 'document');
    if (originalWindow) Object.defineProperty(globalThis, 'window', originalWindow);
    else Reflect.deleteProperty(globalThis, 'window');
    if (originalCustomEvent) Object.defineProperty(globalThis, 'CustomEvent', originalCustomEvent);
    else Reflect.deleteProperty(globalThis, 'CustomEvent');
  }
});
