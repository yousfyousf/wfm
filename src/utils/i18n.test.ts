import assert from 'node:assert/strict';
import test from 'node:test';
import { applyLanguageToDocument, getTranslation, TRANSLATIONS } from './i18n';

test('Arabic and English dictionaries expose the same translation keys', () => {
  assert.deepEqual(Object.keys(TRANSLATIONS.en).sort(), Object.keys(TRANSLATIONS.ar).sort());
  for (const key of Object.keys(TRANSLATIONS.ar) as Array<keyof typeof TRANSLATIONS.ar>) {
    assert.equal(typeof TRANSLATIONS.ar[key], 'string');
    assert.equal(typeof TRANSLATIONS.en[key], 'string');
    if (key === 'appSubtitle') {
      assert.equal(getTranslation(key, 'ar'), '');
      assert.equal(getTranslation(key, 'en'), '');
      assert.notEqual(getTranslation(key, 'ar'), key);
      continue;
    }
    assert.notEqual(getTranslation(key, 'ar'), '');
    assert.notEqual(getTranslation(key, 'en'), '');
  }
});

test('language application sets the document direction consistently', () => {
  const originalDescriptor = Object.getOwnPropertyDescriptor(globalThis, 'document');
  const fakeDocument = { documentElement: { lang: '', dir: '' } };
  Object.defineProperty(globalThis, 'document', {
    configurable: true,
    value: fakeDocument,
  });
  try {
    applyLanguageToDocument('ar');
    assert.equal(fakeDocument.documentElement.lang, 'ar');
    assert.equal(fakeDocument.documentElement.dir, 'rtl');
    applyLanguageToDocument('en');
    assert.equal(fakeDocument.documentElement.lang, 'en');
    assert.equal(fakeDocument.documentElement.dir, 'ltr');
  } finally {
    if (originalDescriptor) Object.defineProperty(globalThis, 'document', originalDescriptor);
    else delete (globalThis as { document?: unknown }).document;
  }
});
