export type CustomCursorStyle =
  | 'system'
  | 'ethereal-orb'
  | 'precision-dot'
  | 'soft-ring'
  | 'wameed-mini';

export interface CursorStyleOption {
  id: CustomCursorStyle;
  labelAr: string;
  labelEn: string;
  descAr: string;
  descEn: string;
  previewColor: string;
}

export const CUSTOM_CURSOR_OPTIONS: CursorStyleOption[] = [
  {
    id: 'system',
    labelAr: 'افتراضي النظام',
    labelEn: 'System Default',
    descAr: 'مؤشر نظام التشغيل القياسي بدون تعديل',
    descEn: 'Standard native OS cursor',
    previewColor: '#64748b',
  },
  {
    id: 'ethereal-orb',
    labelAr: 'هالة وميض الأثيرية',
    labelEn: 'Ethereal Halo Orb',
    descAr: 'دائرة سماوية متوهجة تتحول للأخضر على الأزرار',
    descEn: 'Luminous sky orb with emerald interactive target',
    previewColor: '#0ea5e9',
  },
  {
    id: 'precision-dot',
    labelAr: 'نقطة الدقة والتصويب',
    labelEn: 'Precision Dot',
    descAr: 'نقطة مركزية دقيقة مريحة لجداول البيانات',
    descEn: 'Crisp fine-reticle dot built for dense tables',
    previewColor: '#2563eb',
  },
  {
    id: 'soft-ring',
    labelAr: 'الحلقة الهادئة',
    labelEn: 'Soft Minimal Ring',
    descAr: 'حلقة زجاجية خفيفة بحواف واضحة بدون تشتيت',
    descEn: 'Minimal translucent pointer ring',
    previewColor: '#10b981',
  },
  {
    id: 'wameed-mini',
    labelAr: 'شعلة وميض المصغّرة',
    labelEn: 'Mini Wameed Flame',
    descAr: 'مؤشر على هيئة شعلة وميض المضيئة',
    descEn: 'Mini glowing Wameed teardrop flame cursor',
    previewColor: '#38bdf8',
  },
];

const VALID_CURSOR_STYLES = new Set<CustomCursorStyle>(
  CUSTOM_CURSOR_OPTIONS.map((o) => o.id)
);

export const DEFAULT_CUSTOM_CURSOR_STYLE: CustomCursorStyle = 'ethereal-orb';

export function sanitizeCursorStyle(
  input: unknown,
  fallback: CustomCursorStyle = DEFAULT_CUSTOM_CURSOR_STYLE
): CustomCursorStyle {
  if (typeof input === 'string' && VALID_CURSOR_STYLES.has(input as CustomCursorStyle)) {
    return input as CustomCursorStyle;
  }
  return fallback;
}

export interface CursorRuntimeCapabilities {
  hasWindow?: boolean;
  hasFinePointer?: boolean;
  canHover?: boolean;
  isTouchOnly?: boolean;
  isCapacitorNative?: boolean;
  userAgent?: string;
  viewportWidth?: number;
}

/**
 * Custom cursors are strictly limited to Desktop / Windows / Electron fine-pointer devices.
 * Always returns false on Android APK, phones, touch-only tablets, and narrow viewports.
 */
export function isCustomCursorSupportedRuntime(
  caps?: CursorRuntimeCapabilities
): boolean {
  if (!caps) {
    if (typeof window === 'undefined') return false;
    const ua = typeof navigator !== 'undefined' ? navigator.userAgent || '' : '';
    const hasMatchMedia = typeof window.matchMedia === 'function';
    const hasFinePointer = hasMatchMedia
      ? window.matchMedia('(pointer: fine)').matches
      : false;
    const canHover = hasMatchMedia ? window.matchMedia('(hover: hover)').matches : false;
    const isCoarsePointer = hasMatchMedia
      ? window.matchMedia('(pointer: coarse)').matches
      : false;
    const isCapacitorNative = Boolean(
      (window as unknown as { Capacitor?: { isNativePlatform?: () => boolean } }).Capacitor
        ?.isNativePlatform?.() ||
        window.location?.protocol === 'capacitor:' ||
        window.location?.protocol === 'ionic:'
    );
    const maxTouchPoints =
      typeof navigator !== 'undefined' ? navigator.maxTouchPoints || 0 : 0;
    const isTouchOnly = (isCoarsePointer && !hasFinePointer) || (maxTouchPoints > 0 && !hasFinePointer);
    return isCustomCursorSupportedRuntime({
      hasWindow: true,
      hasFinePointer,
      canHover,
      isTouchOnly,
      isCapacitorNative,
      userAgent: ua,
      viewportWidth: window.innerWidth,
    });
  }

  if (caps.hasWindow === false) return false;
  if (caps.isCapacitorNative) return false;

  const vw = caps.viewportWidth ?? 1280;
  if (vw < 768) return false;

  const ua = (caps.userAgent || '').toLowerCase();
  const isMobileUa = /android|iphone|ipad|ipod|mobile|harmonyos/i.test(ua);
  if (isMobileUa) return false;

  if (caps.isTouchOnly) return false;
  return Boolean(caps.hasFinePointer && caps.canHover);
}

export function applyCursorAttributesToDocument(
  cursorStyle: CustomCursorStyle,
  caps?: CursorRuntimeCapabilities,
  cursorEnabled = true
): void {
  if (typeof document === 'undefined') return;
  const root = document.documentElement;
  const normalized = sanitizeCursorStyle(cursorStyle);
  const supported = isCustomCursorSupportedRuntime(caps);
  const enabled = supported && cursorEnabled && normalized !== 'system';

  root.dataset.cursorStyle = normalized;
  root.dataset.cursorEnabled = enabled ? 'true' : 'false';
}
