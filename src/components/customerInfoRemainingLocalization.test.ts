import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const componentSource = readFileSync(new URL('./CustomerInfoTemplateView.tsx', import.meta.url), 'utf8');

test('customer info remaining surfaces localize to the selected language and direction', async () => {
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
    const arabic = renderToString(React.createElement(CustomerInfoTemplateView, { templateTabId: 'remaining-localization-test' }));
    assert.match(arabic, /dir="rtl"/);
    assert.match(arabic, /lang="ar"/);
    assert.match(arabic, /جارٍ التحميل/);

    store.set(languageKey, 'en');
    const english = renderToString(React.createElement(CustomerInfoTemplateView, { templateTabId: 'remaining-localization-test' }));
    assert.match(english, /dir="ltr"/);
    assert.match(english, /lang="en"/);
    assert.match(english, /Loading/);
    assert.doesNotMatch(english, /جارٍ التحميل/);
  } finally {
    delete (globalThis as Record<string, unknown>).window;
    delete (globalThis as Record<string, unknown>).localStorage;
  }

  // Static checks cover the loaded-only surfaces that server rendering
  // cannot reach because their state is loaded from IndexedDB in an effect.
  assert.match(componentSource, /qualityLabel\(c\.labelAr\)/);
  assert.match(componentSource, /indicatorLabel\(d\.labelAr\)/);
  assert.match(componentSource, /data-testid="customer-info-summary"[\s\S]*?Executive summary:/);
  assert.match(componentSource, /data-testid="customer-info-alerts"[\s\S]*?Alerts to review/);
  assert.match(componentSource, /data-testid="customer-info-diff"[\s\S]*?Smart comparison/);
  assert.match(componentSource, /header\(columnLabel\(id\), id\)/);
  assert.match(componentSource, /photoLabel\(f\.key\), `photo-/);
  assert.match(componentSource, /lang=\{language\}/);
});
