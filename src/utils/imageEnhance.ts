/**
 * تحسين صورة العداد تلقائيًا قبل القراءة والحفظ (طلب يوسف
 * 2026-12-18 19:25): بدل ما البرنامج يقوله «الصورة مش كويسة»
 * وينبّه على كل الصور، هو يظبط الصورة بنفسه — إضاءة وتباين
 * وحدّة — بحيث البيانات تطلع منها صح.
 *
 * Adaptive, local-only enhancement (no key, no service):
 *  - histogram percentile contrast stretch (p1..p99),
 *  - gamma exposure correction toward a readable mid-tone,
 *  - mild saturation lift when contrast was low,
 *  - denoise blend for dark/noisy photos, then unsharp masking
 *    whose strength follows the measured blur.
 * A photo that is already good is touched only lightly, so the
 * proven reading recipe on Youssef's samples is not degraded.
 */

import { analyzeGrayPixels, type ImageQualityMetrics } from './imageQuality';

export interface EnhancePlan {
  /** 0..1 how strongly tone correction is applied */
  toneStrength: number;
  blackPoint: number;
  whitePoint: number;
  /** gamma exponent applied as (x/255)^exponent */
  exponent: number;
  saturation: number;
  /** 0..1 blend toward a 3x3 blur before sharpening (dark noise) */
  denoise: number;
  /** unsharp amount */
  sharpen: number;
  before: ImageQualityMetrics;
}

export interface EnhanceResult {
  plan: EnhancePlan;
  after: ImageQualityMetrics;
}

function clamp(v: number, lo: number, hi: number): number {
  return Math.min(hi, Math.max(lo, v));
}

/** Decide the correction from the grayscale histogram + metrics. Pure. */
export function planEnhancement(
  gray: ArrayLike<number>,
  width: number,
  height: number,
): EnhancePlan {
  const before = analyzeGrayPixels(gray, width, height);
  const hist = new Float64Array(256);
  const n = Math.min(gray.length, width * height);
  for (let i = 0; i < n; i++) hist[clamp(Math.round(gray[i]), 0, 255)]++;
  const percentile = (q: number): number => {
    if (n === 0) return q < 0.5 ? 0 : 255;
    let acc = 0;
    for (let v = 0; v < 256; v++) {
      acc += hist[v];
      if (acc >= q * n) return v;
    }
    return 255;
  };
  let blackPoint = percentile(0.01);
  let whitePoint = percentile(0.99);
  // Never stretch a nearly-flat histogram into noise: keep a
  // minimum span and cap the stretch gain.
  if (whitePoint - blackPoint < 64) {
    const mid = (whitePoint + blackPoint) / 2;
    blackPoint = clamp(mid - 32, 0, 255);
    whitePoint = clamp(mid + 32, 0, 255);
  }
  const needsTone =
    before.brightness < 70 || before.brightness > 190 || before.contrast < 38;
  const toneStrength = needsTone ? 0.9 : 0.35;
  // Exposure: exponent <1 brightens dark photos, >1 tames burnt ones.
  const meanNorm = clamp(before.brightness / 255, 0.02, 0.98);
  const rawExponent = clamp(Math.log(0.5) / Math.log(meanNorm), 0.5, 1.7);
  const exponent = 1 + (rawExponent - 1) * toneStrength;
  const saturation = before.contrast < 38 ? 1.12 : 1.04;
  const denoise = before.brightness < 60 ? 0.35 : before.brightness < 90 ? 0.18 : 0;
  const sharpen =
    before.sharpness < 60 ? 1.0
    : before.sharpness < 120 ? 0.7
    : before.sharpness < 400 ? 0.35
    : 0.15;
  return { toneStrength, blackPoint, whitePoint, exponent, saturation, denoise, sharpen, before };
}

/**
 * Enhance RGBA pixels in place. Pure (no DOM) so it is unit-testable
 * and mirrorable in the offline sample evaluation.
 */
export function enhanceRgbaPixels(
  data: Uint8ClampedArray,
  width: number,
  height: number,
): EnhanceResult {
  const count = width * height;
  const gray = new Float32Array(count);
  for (let i = 0, p = 0; p < count; i += 4, p++) {
    gray[p] = 0.299 * data[i] + 0.587 * data[i + 1] + 0.114 * data[i + 2];
  }
  const plan = planEnhancement(gray, width, height);
  const span = Math.max(1, plan.whitePoint - plan.blackPoint);
  // Tone LUT: percentile stretch blended by strength, then gamma.
  const lut = new Float32Array(256);
  for (let v = 0; v < 256; v++) {
    const stretched = clamp(((v - plan.blackPoint) * 255) / span, 0, 255);
    const blended = v + (stretched - v) * plan.toneStrength;
    lut[v] = 255 * Math.pow(clamp(blended / 255, 0, 1), plan.exponent);
  }
  // Working float RGB so denoise/sharpen do not quantise twice.
  const rgb = new Float32Array(count * 3);
  const toneGray = new Float32Array(count);
  for (let i = 0, p = 0; p < count; i += 4, p++) {
    let r = lut[data[i]];
    let g = lut[data[i + 1]];
    let b = lut[data[i + 2]];
    if (plan.saturation !== 1) {
      const l = 0.299 * r + 0.587 * g + 0.114 * b;
      r = l + (r - l) * plan.saturation;
      g = l + (g - l) * plan.saturation;
      b = l + (b - l) * plan.saturation;
    }
    rgb[p * 3] = r;
    rgb[p * 3 + 1] = g;
    rgb[p * 3 + 2] = b;
    toneGray[p] = 0.299 * r + 0.587 * g + 0.114 * b;
  }
  // 3x3 box blur of luminance for denoise + unsharp detail.
  const blur = new Float32Array(count);
  for (let y = 0; y < height; y++) {
    const y0 = Math.max(0, y - 1), y1 = Math.min(height - 1, y + 1);
    for (let x = 0; x < width; x++) {
      const x0 = Math.max(0, x - 1), x1 = Math.min(width - 1, x + 1);
      let sum = 0, c = 0;
      for (let yy = y0; yy <= y1; yy++) {
        for (let xx = x0; xx <= x1; xx++) { sum += toneGray[yy * width + xx]; c++; }
      }
      blur[y * width + x] = sum / c;
    }
  }
  const outGray = new Float32Array(count);
  for (let i = 0, p = 0; p < count; i += 4, p++) {
    const detail = toneGray[p] - blur[p];
    // Denoise pulls each channel toward its blurred luminance ratio;
    // unsharp then adds the (cleaned) detail back, stronger.
    const base = plan.denoise > 0
      ? toneGray[p] + (blur[p] - toneGray[p]) * plan.denoise
      : toneGray[p];
    const target = base + detail * plan.sharpen * (plan.denoise > 0 ? 0.75 : 1);
    const delta = target - toneGray[p];
    data[i] = clamp(rgb[p * 3] + delta, 0, 255);
    data[i + 1] = clamp(rgb[p * 3 + 1] + delta, 0, 255);
    data[i + 2] = clamp(rgb[p * 3 + 2] + delta, 0, 255);
    outGray[p] = 0.299 * data[i] + 0.587 * data[i + 1] + 0.114 * data[i + 2];
  }
  return { plan, after: analyzeGrayPixels(outGray, width, height) };
}

/** Enhance a canvas in place; returns metrics, or null on failure.
 * Never throws — enhancement must never block reading or saving. */
export function enhanceCanvasInPlace(canvas: HTMLCanvasElement): EnhanceResult | null {
  try {
    const ctx = canvas.getContext('2d', { willReadFrequently: true });
    if (!ctx || canvas.width < 3 || canvas.height < 3) return null;
    const image = ctx.getImageData(0, 0, canvas.width, canvas.height);
    const result = enhanceRgbaPixels(image.data, canvas.width, canvas.height);
    ctx.putImageData(image, 0, 0);
    return result;
  } catch {
    return null;
  }
}

/**
 * Return an enhanced copy of an image file (JPEG, capped side),
 * preserving the original name so meter-number file names still
 * resolve. Falls back to the original file on any failure.
 */
export async function enhanceImageFile(
  file: File | Blob,
  maxSide = 2000,
): Promise<File | Blob> {
  try {
    const bitmap = await createImageBitmap(file);
    try {
      const scale = Math.min(1, maxSide / Math.max(bitmap.width, bitmap.height));
      const canvas = document.createElement('canvas');
      canvas.width = Math.max(1, Math.round(bitmap.width * scale));
      canvas.height = Math.max(1, Math.round(bitmap.height * scale));
      const ctx = canvas.getContext('2d', { willReadFrequently: true });
      if (!ctx) return file;
      ctx.imageSmoothingEnabled = true;
      ctx.imageSmoothingQuality = 'high';
      ctx.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
      enhanceCanvasInPlace(canvas);
      const blob = await new Promise<Blob | null>((resolve) =>
        canvas.toBlob(resolve, 'image/jpeg', 0.92),
      );
      if (!blob) return file;
      const name = (file as File).name || 'photo.jpg';
      return new File([blob], name, { type: 'image/jpeg' });
    } finally {
      bitmap.close?.();
    }
  } catch {
    return file;
  }
}
