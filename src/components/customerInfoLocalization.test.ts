import test from 'node:test';
import assert from 'node:assert/strict';

test('customer info follows Arabic/English language changes and switches RTL/LTR', async () => {
  const React = (await import('react')).default;
  const { renderToString } = await import('react-dom/server');
  const { CustomerInfoTemplateView } = await import('./CustomerInfoTemplateView');
  const languageKey = 'balaghat_app_language_v2';
  const store = new Map<string, string>();
  (globalThis as Record<string, unknown>).window = {};
  (globalThis as Record<string, unknown>).localStorage = {
    getItem: (key: string) => store.get(key) ?? null,
    setItem: (key: string, value: string) => store.set(key, value),
  };
  try {
    store.set(languageKey, 'ar');
    const arabic = renderToString(React.createElement(CustomerInfoTemplateView, { templateTabId: 'localization-test' }));
    assert.match(arabic, /dir="rtl"/);
    assert.match(arabic, /جارٍ التحميل/);

    // Simulate the app's language switch, then render the same surface again.
    store.set(languageKey, 'en');
    const english = renderToString(React.createElement(CustomerInfoTemplateView, { templateTabId: 'localization-test' }));
    assert.match(english, /dir="ltr"/);
    assert.match(english, /Loading/);
    assert.doesNotMatch(english, /جارٍ التحميل/);
  } finally {
    delete (globalThis as Record<string, unknown>).window;
    delete (globalThis as Record<string, unknown>).localStorage;
  }
});
