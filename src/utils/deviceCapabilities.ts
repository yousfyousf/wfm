export type LowSpecReasonCode =
  | 'low_cores'
  | 'low_memory'
  | 'reduced_motion'
  | 'low_fps'
  | 'compact_low_power';

export interface DeviceCapabilitySnapshot {
  hardwareConcurrency?: number;
  deviceMemoryGb?: number;
  prefersReducedMotion?: boolean;
  screenWidth?: number;
  screenHeight?: number;
  devicePixelRatio?: number;
  measuredFps?: number;
}

export interface DeviceCapabilityEvaluation {
  isLowSpec: boolean;
  reasons: LowSpecReasonCode[];
  summaryAr: string;
  summaryEn: string;
}

export function collectDeviceCapabilitySnapshot(
  measuredFps?: number
): DeviceCapabilitySnapshot {
  if (typeof window === 'undefined' || typeof navigator === 'undefined') {
    return measuredFps !== undefined ? { measuredFps } : {};
  }

  const nav = navigator as Navigator & { deviceMemory?: number };
  const prefersReducedMotion =
    typeof window.matchMedia === 'function'
      ? window.matchMedia('(prefers-reduced-motion: reduce)').matches
      : false;

  const hardwareConcurrency =
    typeof navigator.hardwareConcurrency === 'number' &&
    Number.isFinite(navigator.hardwareConcurrency) &&
    navigator.hardwareConcurrency > 0
      ? navigator.hardwareConcurrency
      : undefined;

  const deviceMemoryGb =
    typeof nav.deviceMemory === 'number' &&
    Number.isFinite(nav.deviceMemory) &&
    nav.deviceMemory > 0
      ? nav.deviceMemory
      : undefined;

  const screenWidth =
    typeof window.innerWidth === 'number' && window.innerWidth > 0
      ? window.innerWidth
      : typeof window.screen?.width === 'number'
      ? window.screen.width
      : undefined;

  const screenHeight =
    typeof window.innerHeight === 'number' && window.innerHeight > 0
      ? window.innerHeight
      : typeof window.screen?.height === 'number'
      ? window.screen.height
      : undefined;

  const devicePixelRatio =
    typeof window.devicePixelRatio === 'number' && Number.isFinite(window.devicePixelRatio)
      ? window.devicePixelRatio
      : undefined;

  return {
    hardwareConcurrency,
    deviceMemoryGb,
    prefersReducedMotion,
    screenWidth,
    screenHeight,
    devicePixelRatio,
    measuredFps,
  };
}

export function evaluateDeviceCapabilities(
  snapshot: DeviceCapabilitySnapshot
): DeviceCapabilityEvaluation {
  const reasons: LowSpecReasonCode[] = [];
  const reasonTextsAr: string[] = [];
  const reasonTextsEn: string[] = [];

  if (snapshot.prefersReducedMotion) {
    reasons.push('reduced_motion');
    reasonTextsAr.push('تفضيل تقليل الحركة بالنظام');
    reasonTextsEn.push('system reduced-motion preference');
  }

  const cores = snapshot.hardwareConcurrency;
  const mem = snapshot.deviceMemoryGb;

  if (typeof cores === 'number' && cores > 0 && cores <= 2) {
    reasons.push('low_cores');
    reasonTextsAr.push(`أنوية معالج محدودة (${cores})`);
    reasonTextsEn.push(`low CPU cores (${cores})`);
  }

  if (typeof mem === 'number' && mem > 0 && mem <= 2) {
    reasons.push('low_memory');
    reasonTextsAr.push(`ذاكرة محدودة (${mem} GB)`);
    reasonTextsEn.push(`low RAM (${mem} GB)`);
  }

  // Mid-low combined heuristic: <= 4 cores AND <= 4 GB RAM
  if (
    !reasons.includes('low_cores') &&
    !reasons.includes('low_memory') &&
    typeof cores === 'number' &&
    cores > 0 &&
    cores <= 4 &&
    typeof mem === 'number' &&
    mem > 0 &&
    mem <= 4
  ) {
    reasons.push('compact_low_power');
    reasonTextsAr.push(`موارد متوسطة/محدودة (${cores} أنوية · ${mem} GB)`);
    reasonTextsEn.push(`constrained CPU/RAM (${cores} cores · ${mem} GB)`);
  }

  if (
    typeof snapshot.measuredFps === 'number' &&
    Number.isFinite(snapshot.measuredFps) &&
    snapshot.measuredFps > 0 &&
    snapshot.measuredFps < 36
  ) {
    reasons.push('low_fps');
    const roundedFps = Math.round(snapshot.measuredFps);
    reasonTextsAr.push(`انخفاض معدل الإطارات (${roundedFps} FPS)`);
    reasonTextsEn.push(`low frame rate (${roundedFps} FPS)`);
  }

  const isLowSpec = reasons.length > 0;
  return {
    isLowSpec,
    reasons,
    summaryAr: isLowSpec
      ? `تم تفعيل وضع الأجهزة الضعيفة تلقائياً بسبب: ${reasonTextsAr.join('، ')}`
      : 'إمكانيات الجهاز جيدة — يعمل الوضع الرسومي الكامل بسلاسة',
    summaryEn: isLowSpec
      ? `Auto Low-Spec Mode activated due to: ${reasonTextsEn.join(', ')}`
      : 'Device capabilities look strong — full visual effects active',
  };
}

export function measureStartupFpsSample(
  durationMs = 1000
): Promise<number | null> {
  if (
    typeof window === 'undefined' ||
    typeof requestAnimationFrame !== 'function' ||
    typeof performance === 'undefined'
  ) {
    return Promise.resolve(null);
  }

  return new Promise((resolve) => {
    let rafId = 0;
    let frames = 0;
    const start = performance.now();
    const minFrames = 6;

    const tick = (now: number) => {
      frames += 1;
      const elapsed = now - start;
      if (elapsed >= durationMs && frames >= minFrames) {
        const fps = (frames * 1000) / Math.max(1, elapsed);
        resolve(fps);
        return;
      }
      if (elapsed >= durationMs * 2) {
        resolve(frames > 1 ? (frames * 1000) / Math.max(1, elapsed) : null);
        return;
      }
      rafId = requestAnimationFrame(tick);
    };

    rafId = requestAnimationFrame(tick);
    window.setTimeout(() => {
      if (rafId) cancelAnimationFrame(rafId);
      const elapsed = performance.now() - start;
      if (frames >= 3 && elapsed > 120) {
        resolve((frames * 1000) / elapsed);
      } else {
        resolve(null);
      }
    }, durationMs * 2 + 150);
  });
}
