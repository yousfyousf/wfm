/**
 * فحص جودة صورة العداد قبل الحفظ (طلب يوسف 2026-12-18 19:13،
 * الاقتراح 11 فقط): ضباب / إضاءة ضعيفة أو زائدة / تباين ضعيف،
 * حتى يعيد التصوير وهو لسه في الموقع. تحليل محلي بالكامل على
 * بكسلات مصغّرة — بلا أي مفتاح أو خدمة.
 */

export interface ImageQualityMetrics {
  /** متوسط الإضاءة 0..255 */
  brightness: number;
  /** الانحراف المعياري للإضاءة (التباين) */
  contrast: number;
  /** تباين لابلاسيان: كل ما قلّ، الصورة أضبب */
  sharpness: number;
}

export interface ImageQualityAssessment {
  ok: boolean;
  /** أسباب عربية جاهزة للعرض */
  issues: string[];
  metrics: ImageQualityMetrics;
}

export const QUALITY_THRESHOLDS = {
  minBrightness: 45,
  maxBrightness: 225,
  minContrast: 18,
  minSharpness: 120,
} as const;

/** Pure pixel analysis on a grayscale plane (row-major). */
export function analyzeGrayPixels(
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

  // Laplacian variance over interior pixels (classic blur measure).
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

export function assessImageQuality(metrics: ImageQualityMetrics): ImageQualityAssessment {
  const issues: string[] = [];
  if (metrics.brightness < QUALITY_THRESHOLDS.minBrightness) {
    issues.push('الإضاءة ضعيفة جدًا (الصورة غامقة)');
  } else if (metrics.brightness > QUALITY_THRESHOLDS.maxBrightness) {
    issues.push('الإضاءة زائدة (الصورة محروقة/بيضاء)');
  }
  if (metrics.contrast < QUALITY_THRESHOLDS.minContrast) {
    issues.push('التباين ضعيف، الرقم ممكن ما يبانش');
  }
  if (metrics.sharpness < QUALITY_THRESHOLDS.minSharpness) {
    issues.push('الصورة ضبابية/مهزوزة');
  }
  return { ok: issues.length === 0, issues, metrics };
}

/** Decode an image source to a small grayscale plane and assess it.
 * Returns null when the image cannot be decoded (never block saving). */
export async function checkImageQuality(
  source: File | Blob | string,
): Promise<ImageQualityAssessment | null> {
  try {
    const url = typeof source === 'string' ? source : URL.createObjectURL(source);
    try {
      const img = await new Promise<HTMLImageElement>((resolve, reject) => {
        const el = new Image();
        el.onload = () => resolve(el);
        el.onerror = reject;
        el.src = url;
      });
      const maxSide = 320;
      const scale = Math.min(1, maxSide / Math.max(img.naturalWidth || 1, img.naturalHeight || 1));
      const width = Math.max(3, Math.round((img.naturalWidth || 3) * scale));
      const height = Math.max(3, Math.round((img.naturalHeight || 3) * scale));
      const canvas = document.createElement('canvas');
      canvas.width = width;
      canvas.height = height;
      const ctx = canvas.getContext('2d', { willReadFrequently: true });
      if (!ctx) return null;
      ctx.drawImage(img, 0, 0, width, height);
      const data = ctx.getImageData(0, 0, width, height).data;
      const gray = new Float32Array(width * height);
      for (let i = 0, p = 0; i < data.length; i += 4, p++) {
        gray[p] = 0.299 * data[i] + 0.587 * data[i + 1] + 0.114 * data[i + 2];
      }
      return assessImageQuality(analyzeGrayPixels(gray, width, height));
    } finally {
      if (typeof source !== 'string') URL.revokeObjectURL(url);
    }
  } catch {
    return null;
  }
}

/** Warning text shown before saving; null when quality is fine. */
export function qualityWarningText(
  assessment: ImageQualityAssessment | null,
  sameAsBefore = false,
): string | null {
  const issues = [...(assessment && !assessment.ok ? assessment.issues : [])];
  if (sameAsBefore) issues.push('صورة «بعد» هي نفس صورة «قبل» بالضبط');
  if (issues.length === 0) return null;
  return `تنبيه جودة الصورة: ${issues.join('، ')}. يُفضّل تعيد التصوير وانت لسه في الموقع. حفظ الصورة رغم ذلك؟`;
}
