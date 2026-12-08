import test from 'node:test';
import assert from 'node:assert/strict';
import {
  CUSTOM_CURSOR_OPTIONS,
  DEFAULT_CUSTOM_CURSOR_STYLE,
  applyCursorAttributesToDocument,
  isCustomCursorSupportedRuntime,
  sanitizeCursorStyle,
} from './cursor';

test('sanitizeCursorStyle validates all desktop cursor presets safely', () => {
  assert.equal(DEFAULT_CUSTOM_CURSOR_STYLE, 'ethereal-orb');
  assert.equal(CUSTOM_CURSOR_OPTIONS.length, 5);

  assert.equal(sanitizeCursorStyle('wameed-mini'), 'wameed-mini');
  assert.equal(sanitizeCursorStyle('precision-dot'), 'precision-dot');
  assert.equal(sanitizeCursorStyle('soft-ring'), 'soft-ring');
  assert.equal(sanitizeCursorStyle('system'), 'system');
  assert.equal(sanitizeCursorStyle('invalid-style'), DEFAULT_CUSTOM_CURSOR_STYLE);
  assert.equal(sanitizeCursorStyle(undefined), DEFAULT_CUSTOM_CURSOR_STYLE);
});

test('isCustomCursorSupportedRuntime restricts custom cursor strictly to desktop fine-pointer environments', () => {
  assert.equal(
    isCustomCursorSupportedRuntime({
      hasWindow: true,
      viewportWidth: 1440,
      hasFinePointer: true,
      canHover: true,
      isTouchOnly: false,
      userAgent: 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/130.0',
      isCapacitorNative: false,
    }),
    true
  );

  // Android / mobile browsers & Capacitor APK MUST disable custom cursor completely
  assert.equal(
    isCustomCursorSupportedRuntime({
      hasWindow: true,
      viewportWidth: 390,
      hasFinePointer: false,
      canHover: false,
      isTouchOnly: true,
      userAgent: 'Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 Mobile Safari/537.36',
      isCapacitorNative: true,
    }),
    false
  );

  // Android UA even with wide tablet screen or external pointer stays disabled
  assert.equal(
    isCustomCursorSupportedRuntime({
      hasWindow: true,
      viewportWidth: 1280,
      hasFinePointer: true,
      canHover: true,
      isTouchOnly: false,
      userAgent: 'Mozilla/5.0 (Linux; Android 14; Tablet) AppleWebKit/537.36',
      isCapacitorNative: false,
    }),
    false
  );

  // Small viewport (<768px) stays disabled
  assert.equal(
    isCustomCursorSupportedRuntime({
      hasWindow: true,
      viewportWidth: 640,
      hasFinePointer: true,
      canHover: true,
      isTouchOnly: false,
      userAgent: 'Mozilla/5.0 (Windows NT 10.0; Win64; x64)',
      isCapacitorNative: false,
    }),
    false
  );
});

test('applyCursorAttributesToDocument honors cursorEnabled toggle on desktop and forces false on touch devices', () => {
  const prevDoc = (globalThis as { document?: unknown }).document;
  const dataset: Record<string, string> = {};
  (globalThis as { document?: unknown }).document = { documentElement: { dataset } };
  try {
    const desktopCaps = {
      hasWindow: true,
      viewportWidth: 1440,
      hasFinePointer: true,
      canHover: true,
      isTouchOnly: false,
      userAgent: 'Mozilla/5.0 (Windows NT 10.0; Win64; x64)',
      isCapacitorNative: false,
    };
    const touchCaps = {
      hasWindow: true,
      viewportWidth: 390,
      hasFinePointer: false,
      canHover: false,
      isTouchOnly: true,
      userAgent: 'Mozilla/5.0 (Linux; Android 14; Pixel 8)',
      isCapacitorNative: true,
    };

    applyCursorAttributesToDocument('wameed-mini', desktopCaps, true);
    assert.equal(dataset.cursorStyle, 'wameed-mini');
    assert.equal(dataset.cursorEnabled, 'true');

    applyCursorAttributesToDocument('wameed-mini', desktopCaps, false);
    assert.equal(dataset.cursorStyle, 'wameed-mini');
    assert.equal(dataset.cursorEnabled, 'false');

    applyCursorAttributesToDocument('wameed-mini', touchCaps, true);
    assert.equal(dataset.cursorEnabled, 'false');
  } finally {
    (globalThis as { document?: unknown }).document = prevDoc;
  }
});
