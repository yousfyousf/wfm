import test from 'node:test';
import assert from 'node:assert/strict';
import {
  CLOUD_OCR_CONSENT_AR,
  CLOUD_OCR_CONSENT_EN,
  confirmCloudOcrConsent,
} from './cloudOcrConsent';

test('cloud OCR asks with localized provider and one-photo scope before consent', () => {
  let message = '';
  assert.equal(confirmCloudOcrConsent(false, (text) => { message = text; return true; }), true);
  assert.equal(message, CLOUD_OCR_CONSENT_AR);
  assert.match(message, /صورة فقط/);
  assert.match(message, /Gemini.*OpenRouter.*Groq.*Mistral/);

  assert.equal(confirmCloudOcrConsent(true, (text) => { message = text; return false; }), false);
  assert.equal(message, CLOUD_OCR_CONSENT_EN);
  assert.match(message, /this photo only/);
});

test('missing browser confirmation UI cannot grant cloud OCR consent', () => {
  const originalWindow = globalThis.window;
  try {
    Object.defineProperty(globalThis, 'window', { configurable: true, value: undefined });
    assert.equal(confirmCloudOcrConsent(true), false);
  } finally {
    Object.defineProperty(globalThis, 'window', { configurable: true, value: originalWindow });
  }
});
