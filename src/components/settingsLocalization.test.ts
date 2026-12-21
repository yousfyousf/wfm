import assert from 'node:assert/strict';
import test from 'node:test';

const LANGUAGE_STORAGE_KEY = 'balaghat_app_language_v2';

test('settings, registration, and update surfaces switch copy and direction with the selected language', async () => {
  const React = (await import('react')).default;
  const { renderToString } = await import('react-dom/server');
  const { UserRegistrationModal } = await import('./UserRegistrationModal');
  const UserAiKeySettings = (await import('./UserAiKeySettings')).default;
  const { AppUpdateModal } = await import('./AppUpdateModal');
  const { setStoredLanguage } = await import('../utils/i18n');

  const originalWindow = Object.getOwnPropertyDescriptor(globalThis, 'window');
  const originalStorage = Object.getOwnPropertyDescriptor(globalThis, 'localStorage');
  let selectedLanguage: 'ar' | 'en' = 'ar';
  const storage = {
    getItem: (key: string) => key === LANGUAGE_STORAGE_KEY ? selectedLanguage : null,
    setItem: (key: string, value: string) => {
      if (key === LANGUAGE_STORAGE_KEY) selectedLanguage = value as 'ar' | 'en';
    },
    removeItem: () => undefined,
    clear: () => undefined,
    key: () => null,
    get length() { return 0; },
  };
  Object.defineProperty(globalThis, 'window', {
    configurable: true,
    value: {
      localStorage: storage,
      addEventListener: () => undefined,
      removeEventListener: () => undefined,
      dispatchEvent: () => true,
    },
  });
  Object.defineProperty(globalThis, 'localStorage', {
    configurable: true,
    value: storage,
  });

  const renderForLanguage = (language: 'ar' | 'en') => {
    setStoredLanguage(language);
    const registration = renderToString(React.createElement(UserRegistrationModal, {
      isOpen: true,
      isFirstTime: true,
      profile: { name: '', phone: '' } as never,
      onSave: () => undefined,
      onClose: () => undefined,
    }));
    const aiSettings = renderToString(React.createElement(UserAiKeySettings));
    const update = renderToString(React.createElement(AppUpdateModal, {
      isOpen: true,
      isChecking: false,
      onClose: () => undefined,
      updateInfo: {
        currentVersion: '2.0.40',
        latestVersion: '2.0.45',
        hasUpdate: true,
        releaseTitle: 'Release 2.0.45',
        releaseNotes: 'Feature notes from the release feed',
        exeDownloadUrl: 'https://example.test/app.exe',
        apkDownloadUrl: 'https://example.test/app.apk',
        publishedDate: '2026-12-17',
        checkedAt: '2026-12-17',
        source: 'github' as const,
      },
    }));
    return { registration, aiSettings, update };
  };

  try {
    const arabic = renderForLanguage('ar');
    assert.match(arabic.registration, /data-testid="user-registration-modal"/);
    assert.match(arabic.registration, /dir="rtl"/);
    assert.match(arabic.registration, /نظام المتابعة/);
    assert.match(arabic.aiSettings, /data-testid="user-ai-key-settings"[^>]*dir="rtl"/);
    assert.match(arabic.aiSettings, /مفاتيح الذكاء الاصطناعي الشخصية لصور العدادات/);
    assert.match(arabic.update, /data-testid="app-update-modal"/);
    assert.match(arabic.update, /dir="rtl"/);
    assert.match(arabic.update, /يتوفر إصدار جديد من البرنامج/);
    assert.match(arabic.update, /data-testid="update-modal-release-notes"[^>]*>[\s\S]*?<p dir="auto"/);

    const english = renderForLanguage('en');
    assert.match(english.registration, /data-testid="user-registration-modal"/);
    assert.match(english.registration, /dir="ltr"/);
    assert.match(english.registration, /Follow-Up System/);
    assert.match(english.aiSettings, /data-testid="user-ai-key-settings"[^>]*dir="ltr"/);
    assert.match(english.aiSettings, /My AI keys for meter photos/);
    assert.match(english.update, /data-testid="app-update-modal"/);
    assert.match(english.update, /dir="ltr"/);
    assert.match(english.update, /New Software Update Available/);
    assert.match(english.update, /data-testid="update-modal-release-notes"[^>]*>[\s\S]*?<p dir="auto"/);
  } finally {
    if (originalWindow) Object.defineProperty(globalThis, 'window', originalWindow);
    else delete (globalThis as { window?: unknown }).window;
    if (originalStorage) Object.defineProperty(globalThis, 'localStorage', originalStorage);
    else delete (globalThis as { localStorage?: unknown }).localStorage;
  }
});
