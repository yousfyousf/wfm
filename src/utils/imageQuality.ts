/**
 * قياس مؤشرات صورة العداد (إضاءة/تباين/حدّة) محليًا بالكامل.
 * المؤشرات دي بتقود التحسين التلقائي في imageEnhance (طلب يوسف
 * 2026-12-18 19:25: يظبط الصورة بنفسه بدل ما ينبّه عليها) —
 * مفيش تنبيهات جودة للمستخدم بعد كده.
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
  // Recompute each Laplacian for the variance pass instead of retaining one
  // JS number per pixel; meter photos can be several million pixels wide.
  let lapSum = 0;
  let lapCount = 0;
  for (let y = 1; y < height - 1; y++) {
    for (let x = 1; x < width - 1; x++) {
      const i = y * width + x;
      const lap = 4 * gray[i] - gray[i - 1] - gray[i + 1] - gray[i - width] - gray[i + width];
      lapSum += lap;
      lapCount++;
    }
  }
  const lapMean = lapCount ? lapSum / lapCount : 0;
  let lapVar = 0;
  for (let y = 1; y < height - 1; y++) {
    for (let x = 1; x < width - 1; x++) {
      const i = y * width + x;
      const lap = 4 * gray[i] - gray[i - 1] - gray[i + 1] - gray[i - width] - gray[i + width];
      lapVar += (lap - lapMean) ** 2;
    }
  }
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
