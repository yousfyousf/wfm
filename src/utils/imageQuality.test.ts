import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  analyzeGrayPixels, assessImageQuality, type ImageQualityMetrics,
} from './imageQuality';

const plane = (w: number, h: number, fn: (x: number, y: number) => number) => {
  const gray = new Float32Array(w * h);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) gray[y * w + x] = fn(x, y);
  return gray;
};

function analyzeGrayPixelsAllocatingReference(
  gray: ArrayLike<number>,
  width: number,
  height: number,
): ImageQualityMetrics {
  const n = Math.min(gray.length, width * height);
  if (n === 0 || width < 3 || height < 3) {
    return { brightness: 0, contrast: 0, sharpness: 0 };
  }
  let sum = 0;
  for (let i = 0; i < n; i++) sum += gray[i];
  const mean = sum / n;
  let varSum = 0;
  for (let i = 0; i < n; i++) varSum += (gray[i] - mean) ** 2;
  const contrast = Math.sqrt(varSum / n);

  let lapSum = 0;
  let lapCount = 0;
  const laps: number[] = [];
  for (let y = 1; y < height - 1; y++) {
    for (let x = 1; x < width - 1; x++) {
      const i = y * width + x;
      const lap = 4 * gray[i] - gray[i - 1] - gray[i + 1] - gray[i - width] - gray[i + width];
      laps.push(lap);
      lapSum += lap;
      lapCount++;
    }
  }
  const lapMean = lapCount ? lapSum / lapCount : 0;
  let lapVar = 0;
  for (const lap of laps) lapVar += (lap - lapMean) ** 2;
  const sharpness = lapCount ? lapVar / lapCount : 0;
  return { brightness: mean, contrast, sharpness };
}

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

test('optimized analysis exactly matches the previous algorithm at representative image sizes', () => {
  const sizes = [
    { width: 3, height: 3 },
    { width: 64, height: 64 },
    { width: 640, height: 480 },
    { width: 1280, height: 720 },
    { width: 2000, height: 2000 },
  ];
  for (const { width, height } of sizes) {
    const gray = plane(width, height, (x, y) =>
      ((x * 17 + y * 31 + (x * y) % 97) % 255) + ((x + y) % 5) * 0.125,
    );
    assert.deepEqual(
      analyzeGrayPixels(gray, width, height),
      analyzeGrayPixelsAllocatingReference(gray, width, height),
      `${width}x${height}`,
    );
  }
});

test('empty, undersized, and partial planes keep the previous edge-case behavior', () => {
  const cases = [
    { gray: new Float32Array(0), width: 3, height: 3 },
    { gray: new Float32Array(4), width: 2, height: 2 },
    { gray: plane(3, 4, (x, y) => x + y * 3).subarray(0, 8), width: 3, height: 4 },
  ];
  for (const { gray, width, height } of cases) {
    assert.deepEqual(
      analyzeGrayPixels(gray, width, height),
      analyzeGrayPixelsAllocatingReference(gray, width, height),
      `${width}x${height}, length=${gray.length}`,
    );
  }
});
