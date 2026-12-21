import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { setStoredLanguage } from '../utils/i18n';

test('template views follow Arabic/English switches and the corresponding RTL/LTR direction', () => {
  const root = process.cwd();
  const activeTemplate = fs.readFileSync(path.join(root, 'src/components/ActiveTemplateInspectionView.tsx'), 'utf8');
  const codeTemplateView = fs.readFileSync(path.join(root, 'src/components/CodeDesignedTemplateView.tsx'), 'utf8');
  const codeTemplateDesigner = fs.readFileSync(path.join(root, 'src/components/CodeTemplateDesigner.tsx'), 'utf8');

  assert.match(activeTemplate, /useLanguage\(\)/);
  assert.match(activeTemplate, /dir=\{isRtl \? 'rtl' : 'ltr'\}/);
  assert.match(activeTemplate, /lang=\{language\}/);
  assert.match(codeTemplateView, /useLanguage\(\)/);
  assert.match(codeTemplateView, /dir=\{dir\} lang=\{language\}/);
  assert.match(codeTemplateDesigner, /useLanguage\(\)/);
  assert.match(codeTemplateDesigner, /dir=\{dir\}/);
  assert.match(codeTemplateDesigner, /lang=\{language\}/);
  assert.match(codeTemplateView, /tr\('تصدير Excel', 'Export Excel'\)/);
  assert.match(codeTemplateView, /tr\('رفع صورة', 'Upload photo'\)/);
  assert.match(codeTemplateDesigner, /'Design a Template with Code \(JSON\)'/);

  const originalDocument = Object.getOwnPropertyDescriptor(globalThis, 'document');
  const originalWindow = Object.getOwnPropertyDescriptor(globalThis, 'window');
  const originalStorage = Object.getOwnPropertyDescriptor(globalThis, 'localStorage');
  const documentStub = { documentElement: { lang: '', dir: '' } };
  const events: CustomEvent<{ language?: string }>[] = [];
  const values = new Map<string, string>();
  const windowStub = {
    dispatchEvent(event: Event) {
      events.push(event as CustomEvent<{ language?: string }>);
      return true;
    },
  };
  const storageStub = {
    getItem(key: string) { return values.get(key) ?? null; },
    setItem(key: string, value: string) { values.set(key, value); },
  };

  Object.defineProperty(globalThis, 'document', { configurable: true, value: documentStub });
  Object.defineProperty(globalThis, 'window', { configurable: true, value: windowStub });
  Object.defineProperty(globalThis, 'localStorage', { configurable: true, value: storageStub });
  try {
    setStoredLanguage('ar');
    assert.equal(documentStub.documentElement.lang, 'ar');
    assert.equal(documentStub.documentElement.dir, 'rtl');
    assert.equal(events.at(-1)?.detail?.language, 'ar');

    setStoredLanguage('en');
    assert.equal(documentStub.documentElement.lang, 'en');
    assert.equal(documentStub.documentElement.dir, 'ltr');
    assert.equal(events.at(-1)?.detail?.language, 'en');
  } finally {
    if (originalDocument) Object.defineProperty(globalThis, 'document', originalDocument);
    else delete (globalThis as { document?: unknown }).document;
    if (originalWindow) Object.defineProperty(globalThis, 'window', originalWindow);
    else delete (globalThis as { window?: unknown }).window;
    if (originalStorage) Object.defineProperty(globalThis, 'localStorage', originalStorage);
    else delete (globalThis as { localStorage?: unknown }).localStorage;
  }
});
