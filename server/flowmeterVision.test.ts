import test from 'node:test';
import assert from 'node:assert/strict';
import {
  extractFlowmeterReadingFromImageServer,
  FLOWMETER_OCR_SYSTEM_INSTRUCTION,
  FLOWMETER_VISION_MODEL,
  parseFlowmeterImageDataUrl,
  parseFlowmeterVisionJson,
} from './flowmeterVision';

const TINY_PNG_DATA_URL =
  'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==';

test('parseFlowmeterImageDataUrl validates MIME types and base64 payload safely', () => {
  assert.equal(parseFlowmeterImageDataUrl('').ok, false);
  assert.equal(parseFlowmeterImageDataUrl('https://example.com/a.png').ok, false);
  assert.equal(parseFlowmeterImageDataUrl('data:image/svg+xml;base64,AAAA').ok, false);

  const valid = parseFlowmeterImageDataUrl(TINY_PNG_DATA_URL);
  assert.equal(valid.ok, true);
  if (valid.ok) {
    assert.equal(valid.mimeType, 'image/png');
    assert.ok(valid.base64Data.length > 32);
  }
});

test('parseFlowmeterVisionJson normalizes valid readings and strictly refuses unclear digits without hallucinating', () => {
  const clearResult = parseFlowmeterVisionJson(
    '```json\n{"reading":"١٢٤٥٠,٧٥","rawDisplayText":"∑+ 12450,75 m3 / Q 18.2","meterType":"شاشة LCD سطرين Q/∑+","multiplierApplied":"لا يوجد","isClear":true,"confidence":0.95,"warningAr":""}\n```'
  );
  assert.equal(clearResult.isClear, true);
  assert.equal(clearResult.reading, 12450.75);
  assert.equal(clearResult.meterType, 'شاشة LCD سطرين Q/∑+');

  const unclearResult = parseFlowmeterVisionJson(
    JSON.stringify({
      reading: 9999,
      rawDisplayText: '???',
      meterType: 'R100HV',
      multiplierApplied: 'x10',
      isClear: false,
      confidence: 0.25,
      warningAr: 'الخانة الأخيرة مغطاة بالطين ولا يمكن الجزم بها.',
    })
  );
  assert.equal(unclearResult.isClear, false);
  assert.equal(unclearResult.reading, null);
  assert.match(unclearResult.warningAr, /الطين/);
});

test('parseFlowmeterVisionJson follows clear x10 face markings across model variants', () => {
  for (const meterType of ['R100HV', 'Mechanical Model B', 'غير محدد']) {
    const accepted = parseFlowmeterVisionJson(JSON.stringify({
      reading: 45210,
      rawDisplayText: '4521.0 x10',
      meterType,
      multiplierApplied: 'x10',
      isClear: true,
      confidence: 0.92,
    }));
    assert.equal(accepted.isClear, true, meterType);
    assert.equal(accepted.reading, 45210, meterType);
  }

  for (const { rawDisplayText, multiplierApplied } of [
    { rawDisplayText: '4521.0', multiplierApplied: 'x10' },
    { rawDisplayText: '4521.0 x10', multiplierApplied: 'لا يوجد' },
  ]) {
    const rejected = parseFlowmeterVisionJson(JSON.stringify({
      reading: 45210,
      rawDisplayText,
      meterType: 'Mechanical Model B',
      multiplierApplied,
      isClear: true,
      confidence: 0.99,
    }));
    assert.equal(rejected.isClear, false);
    assert.equal(rejected.reading, null);
    assert.match(rejected.warningAr, /علامة ×10/);
  }
});

test('extractFlowmeterReadingFromImageServer returns 503 when GEMINI_API_KEY is missing and uses gemini-2.5-flash with multi-meter prompt when configured', async () => {
  const missingKeyRes = await extractFlowmeterReadingFromImageServer({
    imageDataUrl: TINY_PNG_DATA_URL,
    getGeminiKey: () => '',
  });
  assert.equal(missingKeyRes.ok, false);
  assert.equal(missingKeyRes.statusCode, 503);
  assert.equal(missingKeyRes.errorCode, 'MISSING_GEMINI_API_KEY');

  let capturedModel = '';
  const successRes = await extractFlowmeterReadingFromImageServer({
    imageDataUrl: TINY_PNG_DATA_URL,
    hintLocation: 'الغزالة المخطط الشمالي',
    getGeminiKey: () => 'test-key-123',
    createAiClient: () => ({
      models: {
        generateContent: async (args: Record<string, unknown>) => {
          capturedModel = String(args.model || '');
          return {
            text: JSON.stringify({
              reading: 45210,
              rawDisplayText: '4521.0 x10',
              meterType: 'R100HV',
              multiplierApplied: 'x10',
              isClear: true,
              confidence: 0.92,
              warningAr: '',
            }),
          };
        },
      },
    }),
  });

  assert.equal(capturedModel, FLOWMETER_VISION_MODEL);
  assert.equal(capturedModel, 'gemini-2.5-flash');
  assert.equal(successRes.ok, true);
  assert.equal(successRes.extraction?.reading, 45210);
  assert.equal(successRes.extraction?.multiplierApplied, 'x10');
  assert.match(FLOWMETER_OCR_SYSTEM_INSTRUCTION, /Badger Meter M5000/);
  assert.match(FLOWMETER_OCR_SYSTEM_INSTRUCTION, /SIEMENS SITRANS FM MAG 8000/);
  assert.match(FLOWMETER_OCR_SYSTEM_INSTRUCTION, /R100HV/);
  assert.match(FLOWMETER_OCR_SYSTEM_INSTRUCTION, /بغض النظر عن اسم الموديل/);
  assert.match(FLOWMETER_OCR_SYSTEM_INSTRUCTION, /فقط عندما تكون علامة ×10 واضحة/);
  assert.match(FLOWMETER_OCR_SYSTEM_INSTRUCTION, /∑\+/);
});
