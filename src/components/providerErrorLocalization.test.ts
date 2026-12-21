import assert from 'node:assert/strict';
import test from 'node:test';
import React from 'react';
import { renderToString } from 'react-dom/server';
import GeminiKeySettings from './dashboard/GeminiKeySettings';
import { AiTemplateCreatorModal } from './AiTemplateCreatorModal';

const LANGUAGE_STORAGE_KEY = 'balaghat_app_language_v2';

test('AI provider and template surfaces follow Arabic RTL / English LTR language selection', () => {
  const originalWindow = Object.getOwnPropertyDescriptor(globalThis, 'window');
  const originalStorage = Object.getOwnPropertyDescriptor(globalThis, 'localStorage');
  let selectedLanguage: 'ar' | 'en' = 'ar';
  const storage = {
    getItem: (key: string) => key === LANGUAGE_STORAGE_KEY ? selectedLanguage : null,
    setItem: (key: string, value: string) => {
      if (key === LANGUAGE_STORAGE_KEY) selectedLanguage = value as 'ar' | 'en';
    },
  };
  Object.defineProperty(globalThis, 'window', {
    configurable: true,
    value: { localStorage: storage, addEventListener: () => undefined, removeEventListener: () => undefined },
  });
  Object.defineProperty(globalThis, 'localStorage', { configurable: true, value: storage });

  const render = (language: 'ar' | 'en') => {
    selectedLanguage = language;
    const aiKeys = renderToString(React.createElement(GeminiKeySettings, {
      isEn: language === 'en',
      authHeaders: () => undefined,
      showToast: () => undefined,
    }));
    const template = renderToString(React.createElement(AiTemplateCreatorModal, {
      open: true,
      onClose: () => undefined,
      onApprove: () => undefined,
    }));
    return { aiKeys, template };
  };

  try {
    const arabic = render('ar');
    assert.match(arabic.aiKeys, /data-testid="dashboard-gemini-key" dir="rtl"/);
    assert.match(arabic.aiKeys, /مفاتيح الذكاء المجانية للقراءة الذكية للصور/);
    assert.match(arabic.template, /data-testid="ai-template-creator"[^>]*lang="ar"/);
    assert.match(arabic.template, /dir="rtl"/);
    assert.match(arabic.template, /إنشاء قالب بالذكاء الاصطناعي/);

    const english = render('en');
    assert.match(english.aiKeys, /data-testid="dashboard-gemini-key" dir="ltr"/);
    assert.match(english.aiKeys, /Free AI keys for smart photo reading/);
    assert.match(english.template, /data-testid="ai-template-creator"[^>]*lang="en"/);
    assert.match(english.template, /dir="ltr"/);
    assert.match(english.template, /Create a template with AI/);
  } finally {
    if (originalWindow) Object.defineProperty(globalThis, 'window', originalWindow);
    else Reflect.deleteProperty(globalThis, 'window');
    if (originalStorage) Object.defineProperty(globalThis, 'localStorage', originalStorage);
    else Reflect.deleteProperty(globalThis, 'localStorage');
  }
});
