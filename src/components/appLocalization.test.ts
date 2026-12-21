import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const appSource = readFileSync(new URL('../App.tsx', import.meta.url), 'utf8');

test('App language toggle switches the document between Arabic RTL and English LTR', async () => {
  const { getStoredLanguage, setStoredLanguage } = await import('../utils/i18n');
  const previousGlobals = new Map<string, PropertyDescriptor | undefined>();
  const setGlobal = (key: string, value: unknown) => {
    previousGlobals.set(key, Object.getOwnPropertyDescriptor(globalThis, key));
    Object.defineProperty(globalThis, key, { configurable: true, writable: true, value });
  };

  const values = new Map<string, string>();
  const documentElement = { lang: '', dir: '' };
  setGlobal('localStorage', {
    getItem: (key: string) => values.get(key) ?? null,
    setItem: (key: string, value: string) => values.set(key, value),
  });
  setGlobal('document', { documentElement });
  setGlobal('window', { dispatchEvent: () => true });
  setGlobal('CustomEvent', class extends Event {
    detail: unknown;
    constructor(type: string, init?: { detail?: unknown }) {
      super(type);
      this.detail = init?.detail;
    }
  });

  try {
    assert.match(appSource, /data-testid="header-language-toggle"[\s\S]*?onClick=\{toggleLanguage\}/);
    assert.match(appSource, /dir=\{isRtl \? 'rtl' : 'ltr'\}/);

    setStoredLanguage('en');
    assert.equal(getStoredLanguage(), 'en');
    assert.equal(documentElement.lang, 'en');
    assert.equal(documentElement.dir, 'ltr');

    setStoredLanguage('ar');
    assert.equal(getStoredLanguage(), 'ar');
    assert.equal(documentElement.lang, 'ar');
    assert.equal(documentElement.dir, 'rtl');
  } finally {
    for (const [key, descriptor] of previousGlobals) {
      if (descriptor) Object.defineProperty(globalThis, key, descriptor);
      else delete (globalThis as Record<string, unknown>)[key];
    }
  }
});
