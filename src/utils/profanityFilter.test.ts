import test from 'node:test';
import assert from 'node:assert/strict';
import {
  censorProfanity,
  collapseSpacedSingleLetters,
  containsProfanity,
  getCustomProfanityRules,
  normalizeArabicText,
  setCustomProfanityRules,
} from './profanityFilter';

test('profanityFilter catches direct, tatweel, zero-width, spaced-letter, and leetspeak evasion', () => {
  // Direct Arabic & English
  assert.equal(containsProfanity('رسالة فيها كسم'), true);
  assert.equal(containsProfanity('انت شرموط'), true);
  assert.equal(containsProfanity('what the fuck is this'), true);

  // Zero-width & BiDi evasion
  assert.equal(containsProfanity('ك\u200Bس\u200Cم'), true);
  assert.equal(containsProfanity('f\u200Bu\u200Dc\u200Ek'), true);

  // Spaced single-letter evasion
  assert.equal(collapseSpacedSingleLetters('ك س م'), 'كسم');
  assert.equal(containsProfanity('ك س م'), true);
  assert.equal(containsProfanity('f u c k'), true);

  // Punctuation / Tatweel / Leetspeak evasion
  assert.equal(containsProfanity('شــرمــوط'), true);
  assert.equal(containsProfanity('ك.س.م'), true);
  assert.equal(containsProfanity('sh1t happens'), true);
  assert.equal(containsProfanity('b1tch'), true);
});

test('profanityFilter avoids false positives on normal operational Arabic & English text', () => {
  assert.equal(containsProfanity('تسجيل دخول مشغل المحطة بنجاح'), false);
  assert.equal(containsProfanity('مراجعة بلاغ المقاول الخريف في منطقة الصفا'), false);
  assert.equal(containsProfanity('شكراً على المتابعة السريعة والممتازة'), false);
  assert.equal(containsProfanity('تواصل مع الزبون قبل الإغلاق'), false);
  assert.equal(containsProfanity('Check pumping station 05 status'), false);
});

test('normalizeArabicText & censorProfanity clean text accurately', () => {
  assert.equal(normalizeArabicText('إِبْـنَ\u200B'), 'ابن');
  const censored = censorProfanity('تم الرد بكلمة حقير في النص');
  assert.ok(!censored.includes('حقير'));
  assert.ok(censored.includes('***'));
});

test('setCustomProfanityRules supports dynamic owner-defined blocked and allowed exceptions', () => {
  try {
    setCustomProfanityRules({
      blockedWords: ['كلمةممنوعة'],
      allowedWords: ['حقير'],
    });
    assert.deepEqual(getCustomProfanityRules().blockedWords, ['كلمةممنوعة']);
    assert.equal(containsProfanity('هذا نص يحتوي كلمةممنوعة فقط'), true);
    assert.equal(containsProfanity('تم السماح بكلمة حقير استثنائياً'), false);
  } finally {
    setCustomProfanityRules({ blockedWords: [], allowedWords: [] });
  }
});
