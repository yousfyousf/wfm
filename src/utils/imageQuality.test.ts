import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  analyzeGrayPixels, assessImageQuality, qualityWarningText,
} from './imageQuality';

const plane = (w: number, h: number, fn: (x: number, y: number) => number) => {
  const gray = new Float32Array(w * h);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) gray[y * w + x] = fn(x, y);
  return gray;
};

test('sharp checkerboard passes quality', () => {
  const gray = plane(64, 64, (x, y) => ((x + y) % 2 ? 220 : 30));
  const result = assessImageQuality(analyzeGrayPixels(gray, 64, 64));
  assert.equal(result.ok, true, JSON.stringify(result));
});

test('flat dark image flagged dark + low contrast + blurry', () => {
  const gray = plane(64, 64, () => 20);
  const result = assessImageQuality(analyzeGrayPixels(gray, 64, 64));
  assert.equal(result.ok, false);
  assert.match(result.issues.join(' '), /الإضاءة ضعيفة/);
  assert.match(result.issues.join(' '), /ضبابية/);
});

test('smooth gradient (blurry, mid brightness) flagged blurry only-ish', () => {
  const gray = plane(64, 64, (x) => 60 + x * 2);
  const result = assessImageQuality(analyzeGrayPixels(gray, 64, 64));
  assert.equal(result.ok, false);
  assert.match(result.issues.join(' '), /ضبابية/);
  assert.doesNotMatch(result.issues.join(' '), /الإضاءة ضعيفة/);
});

test('overexposed flat white flagged', () => {
  const gray = plane(64, 64, () => 250);
  const result = assessImageQuality(analyzeGrayPixels(gray, 64, 64));
  assert.match(result.issues.join(' '), /الإضاءة زائدة/);
});

test('warning text: same before/after, and null when fine', () => {
  assert.match(qualityWarningText(null, true) || '', /نفس صورة «قبل»/);
  assert.equal(qualityWarningText({ ok: true, issues: [], metrics: { brightness: 120, contrast: 50, sharpness: 500 } }), null);
  assert.equal(qualityWarningText(null, false), null);
});
