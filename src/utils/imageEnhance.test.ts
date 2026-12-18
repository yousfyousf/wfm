import { test } from 'node:test';
import assert from 'node:assert/strict';
import { enhanceRgbaPixels, planEnhancement } from './imageEnhance';
import { analyzeGrayPixels } from './imageQuality';

/** Synthetic meter-like photo: dark digits/bars on a panel. */
function synthetic(width: number, height: number, panel: number, ink: number, blurPasses = 0) {
  const gray = new Float32Array(width * height).fill(panel);
  for (let y = 10; y < height - 10; y++) {
    for (let x = 8; x < width - 8; x++) {
      // digit-like vertical bars with gaps
      if ((x % 16) < 7 && y > height * 0.3 && y < height * 0.7) gray[y * width + x] = ink;
      if ((y % 24) < 3) gray[y * width + x] = ink; // barcode-ish rows
    }
  }
  let plane = gray;
  for (let pass = 0; pass < blurPasses; pass++) {
    const next = new Float32Array(plane.length);
    for (let y = 0; y < height; y++) {
      for (let x = 0; x < width; x++) {
        let sum = 0, c = 0;
        for (let yy = Math.max(0, y - 1); yy <= Math.min(height - 1, y + 1); yy++) {
          for (let xx = Math.max(0, x - 1); xx <= Math.min(width - 1, x + 1); xx++) {
            sum += plane[yy * width + xx]; c++;
          }
        }
        next[y * width + x] = sum / c;
      }
    }
    plane = next;
  }
  const data = new Uint8ClampedArray(width * height * 4);
  for (let p = 0; p < width * height; p++) {
    data[p * 4] = plane[p];
    data[p * 4 + 1] = plane[p];
    data[p * 4 + 2] = plane[p];
    data[p * 4 + 3] = 255;
  }
  return data;
}

test('dark low-contrast photo is brightened and contrast-stretched', () => {
  const data = synthetic(160, 120, 38, 12);
  const { plan, after } = enhanceRgbaPixels(data, 160, 120);
  assert.ok(plan.before.brightness < 45, `before ${plan.before.brightness}`);
  assert.ok(after.brightness > plan.before.brightness + 40, `after ${after.brightness}`);
  assert.ok(after.contrast > plan.before.contrast * 1.8, `contrast ${plan.before.contrast} -> ${after.contrast}`);
});

test('burnt/overexposed photo is pulled back down', () => {
  const data = synthetic(160, 120, 248, 205);
  const { plan, after } = enhanceRgbaPixels(data, 160, 120);
  assert.ok(plan.before.brightness > 225);
  assert.ok(after.brightness < plan.before.brightness - 25, `after ${after.brightness}`);
  assert.ok(after.contrast > plan.before.contrast, 'contrast should grow');
});

test('blurry photo gets stronger sharpening and sharpness rises', () => {
  const data = synthetic(160, 120, 200, 40, 6);
  const { plan, after } = enhanceRgbaPixels(data, 160, 120);
  assert.ok(plan.sharpen >= 0.7, `sharpen ${plan.sharpen}`);
  assert.ok(after.sharpness > plan.before.sharpness * 1.5,
    `sharpness ${plan.before.sharpness} -> ${after.sharpness}`);
});

test('already-good photo is only lightly touched', () => {
  const data = synthetic(160, 120, 205, 35);
  const before = analyzeGrayPixels(
    Float32Array.from({ length: 160 * 120 }, (_, p) => data[p * 4]), 160, 120);
  const { plan, after } = enhanceRgbaPixels(data, 160, 120);
  assert.equal(plan.toneStrength, 0.35);
  assert.ok(Math.abs(after.brightness - before.brightness) < 35,
    `brightness ${before.brightness} -> ${after.brightness}`);
  assert.ok(after.contrast >= before.contrast * 0.9);
});

test('flat/blank image does not explode into noise', () => {
  const data = synthetic(80, 60, 128, 128);
  const { after } = enhanceRgbaPixels(data, 80, 60);
  assert.ok(after.contrast < 12, `contrast ${after.contrast}`);
  assert.ok(after.brightness > 90 && after.brightness < 170);
});

test('plan: dark photo brightens (exponent<1), bright photo darkens (exponent>1)', () => {
  const dark = planEnhancement(new Float32Array(100 * 100).fill(30), 100, 100);
  const bright = planEnhancement(new Float32Array(100 * 100).fill(240), 100, 100);
  assert.ok(dark.exponent < 0.8, `dark exponent ${dark.exponent}`);
  assert.ok(bright.exponent > 1.2, `bright exponent ${bright.exponent}`);
  assert.ok(dark.denoise > 0);
});
