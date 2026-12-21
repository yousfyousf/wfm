import assert from 'node:assert/strict';
import test from 'node:test';
import { classifyProviderError, toProviderFacingError } from './providerError';

test('classifies only known stable provider failure reasons', () => {
  assert.equal(classifyProviderError({ errorCode: 'NETWORK_ERROR' }), 'connection');
  assert.equal(classifyProviderError(new Error('request timed out')), 'timeout');
  assert.equal(classifyProviderError({ statusCode: 415 }), 'file_rejected');
  assert.equal(classifyProviderError({ errorCode: 'INVALID_IMAGE', message: 'invalid image' }), 'file_rejected');
  assert.equal(classifyProviderError({ status: 429 }), 'usage_limit');
  assert.equal(classifyProviderError({ code: 'RESOURCE_EXHAUSTED' }), 'usage_limit');
  assert.equal(classifyProviderError('HTTP 429 from map service'), 'usage_limit');
  assert.equal(classifyProviderError('تجاوزت الخدمة حد الاستخدام'), 'usage_limit');
  assert.equal(classifyProviderError('الملف ليس صورة.'), 'file_rejected');
  assert.equal(classifyProviderError({ statusCode: 401 }), 'invalid_authentication');
  assert.equal(classifyProviderError({ error: { code: 'PERMISSION_DENIED' } }), 'permission_denied');
  assert.equal(classifyProviderError({ code: 'auth/popup-blocked' }), 'popup_blocked');
  const popupBlockedError = Object.assign(new Error('Firebase: Error (auth/popup-blocked).'), { code: 'auth/popup-blocked' });
  assert.equal(classifyProviderError(popupBlockedError), 'popup_blocked');
  assert.equal(classifyProviderError('HTTP 503 service unavailable'), 'service_unavailable');
  assert.equal(classifyProviderError('provider failed with an unrecognized response'), 'unknown');
});

test('maps recognized causes to clear Arabic and English messages', () => {
  const cases = [
    [{ errorCode: 'NETWORK_ERROR' }, 'تعذر الاتصال بالخدمة. تحقق من الاتصال وحاول مرة أخرى.', 'Could not connect to the service. Check your connection and try again.'],
    [{ errorCode: 'TIMEOUT' }, 'انتهت مهلة استجابة الخدمة. حاول مرة أخرى.', 'The service response timed out. Please try again.'],
    [{ errorCode: 'UNSUPPORTED_FILE' }, 'رفضت الخدمة الملف. تحقق من صيغته وحجمه ثم حاول مرة أخرى.', 'The service rejected the file. Check its format and size, then try again.'],
    [{ statusCode: 429 }, 'تم بلوغ حد الاستخدام لدى الخدمة. حاول لاحقًا أو استخدم مزودًا آخر مُعدًا.', 'The service usage limit was reached. Try later or use another configured provider.'],
    [{ statusCode: 401 }, 'رفضت الخدمة بيانات المصادقة أو انتهت صلاحيتها. سجّل الدخول مجددًا أو تحقق من المفتاح المُعد.', 'The service rejected the authentication or it expired. Sign in again or check the configured key.'],
    [{ statusCode: 403 }, 'لا تسمح صلاحيات الحساب بهذه العملية. تحقق من أذونات التكامل.', 'The account does not have permission for this operation. Check the integration permissions.'],
  ] as const;
  for (const [raw, arabic, english] of cases) {
    assert.equal(toProviderFacingError(raw, 'تعذر إكمال العملية.', false), arabic);
    assert.equal(toProviderFacingError(raw, 'Could not complete the operation.', true), english);
  }
});

test('localizes Firebase popup-blocked errors and gives a safe mobile fallback', () => {
  const raw = { code: 'auth/popup-blocked', message: 'Firebase: Error (auth/popup-blocked).' };
  assert.equal(
    toProviderFacingError(raw, 'تعذر تسجيل الدخول.', false),
    'حُظرت نافذة تسجيل Google. على الهاتف، افتح التطبيق في متصفح عادي واسمح بالنوافذ المنبثقة، ثم أعد المحاولة.'
  );
  assert.equal(
    toProviderFacingError(raw, 'Could not sign in.', true),
    'The Google sign-in popup was blocked. On a phone, open the app in a regular browser and allow pop-ups, then try again.'
  );
});

test('unknown errors use action fallback without leaking raw diagnostics or translating user content', () => {
  const arFallback = 'تعذر قراءة الصورة.';
  const enFallback = 'Could not read the image.';
  assert.equal(toProviderFacingError('opaque_vendor_code_7', arFallback, false), arFallback);
  assert.equal(toProviderFacingError('[web] POST https://provider.invalid/v1?key=secret NET_ERR', arFallback, false), 'تعذر الاتصال بالخادم، حاول لاحقاً.');
  assert.equal(toProviderFacingError('Please retry with a different photo.', enFallback, true), 'Please retry with a different photo.');
  const userText = 'العداد مكتوب عليه رقم يدوي 12345';
  assert.equal(toProviderFacingError(userText, arFallback, false), userText);
});
