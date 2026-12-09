import { useCallback, useEffect, useRef, useState } from 'react';
import {
  applyCursorAttributesToDocument,
  sanitizeCursorStyle,
  type CustomCursorStyle,
} from './cursor.ts';

import {
  collectDeviceCapabilitySnapshot,
  evaluateDeviceCapabilities,
  measureStartupFpsSample,
  type DeviceCapabilityEvaluation,
} from './deviceCapabilities.ts';

export type ThemePresetId =
  | 'dark-glass'
  | 'light-glass'
  | 'royal-blue'
  | 'emerald-glass'
  | 'violet-glass'
  | 'amber-glass';

export type BrandIconId =
  | 'shield'
  | 'activity'
  | 'clipboard'
  | 'layers'
  | 'zap'
  | 'compass'
  | 'wrench'
  | 'building';

export type GlassIntensity = 'subtle' | 'balanced' | 'vivid';
export type LowSpecModeSource = 'auto' | 'manual';

export interface AppearancePreferences {
  preset: ThemePresetId;
  accentColor: string;
  brandIcon: BrandIconId;
  glassIntensity: GlassIntensity;
  lowSpecMode: boolean;
  lowSpecModeSource: LowSpecModeSource;
  cursorStyle: CustomCursorStyle;
  cursorEnabled: boolean;
}

export interface ThemePresetDefinition {
  id: ThemePresetId;
  label: string;
  labelEn: string;
  description: string;
  descriptionEn: string;
  isDark: boolean;
  defaultAccent: string;
  bgBase: string;
  mesh1: string;
  mesh2: string;
  mesh3: string;
  previewSwatches: [string, string, string];
}

export const APPEARANCE_STORAGE_KEY = 'balaghat_appearance_v2';
export const APPEARANCE_EVENT_NAME = 'balaghat:appearance-change';
const THEME_STORAGE_KEY = 'balaghat_theme_preference_v2';

export const THEME_PRESETS: ThemePresetDefinition[] = [
  {
    id: 'dark-glass',
    label: 'الوضع الزجاجي الداكن',
    labelEn: 'Dark Glass',
    description: 'خلفية داكنة مع إضاءة سماوية ومكونات زجاجية',
    descriptionEn: 'Deep dark backdrop with cyan glow & frosted glass cards',
    isDark: true,
    defaultAccent: '#0ea5e9',
    bgBase: '#050b16',
    mesh1: 'rgba(14, 165, 233, 0.28)',
    mesh2: 'rgba(20, 184, 166, 0.22)',
    mesh3: 'rgba(99, 102, 241, 0.18)',
    previewSwatches: ['#050b16', '#0ea5e9', '#14b8a6'],
  },
  {
    id: 'light-glass',
    label: 'الوضع الزجاجي الفاتح',
    labelEn: 'Light Glass',
    description: 'زجاج ناصع بتوهج أزرق ونعناع ناعم',
    descriptionEn: 'Crisp bright glass with soft sky blue & mint tint',
    isDark: false,
    defaultAccent: '#1E3A5F',
    bgBase: '#eef4fb',
    mesh1: 'rgba(14, 165, 233, 0.20)',
    mesh2: 'rgba(16, 185, 129, 0.16)',
    mesh3: 'rgba(99, 102, 241, 0.14)',
    previewSwatches: ['#eef4fb', '#1E3A5F', '#38bdf8'],
  },
  {
    id: 'royal-blue',
    label: 'الأزرق الملكي',
    labelEn: 'Royal Blue',
    description: 'تدرج ياقوتي عميق مع لمسات كوبالت',
    descriptionEn: 'Deep sapphire gradient with cobalt highlights',
    isDark: true,
    defaultAccent: '#3b82f6',
    bgBase: '#060c20',
    mesh1: 'rgba(59, 130, 246, 0.34)',
    mesh2: 'rgba(56, 189, 248, 0.22)',
    mesh3: 'rgba(37, 99, 235, 0.22)',
    previewSwatches: ['#060c20', '#3b82f6', '#60a5fa'],
  },
  {
    id: 'emerald-glass',
    label: 'الأخضر الزمردي',
    labelEn: 'Emerald Glass',
    description: 'زجاج زمردي متباين ومريح للعين',
    descriptionEn: 'Balanced emerald glass designed for calm focus',
    isDark: true,
    defaultAccent: '#10b981',
    bgBase: '#041411',
    mesh1: 'rgba(16, 185, 129, 0.30)',
    mesh2: 'rgba(20, 184, 166, 0.22)',
    mesh3: 'rgba(6, 182, 212, 0.16)',
    previewSwatches: ['#041411', '#10b981', '#2dd4bf'],
  },
  {
    id: 'violet-glass',
    label: 'البنفسجي الفاخر',
    labelEn: 'Royal Violet',
    description: 'أرجواني عميق بتدرجات نيون هادئة',
    descriptionEn: 'Rich deep violet with soft subtle neon gradients',
    isDark: true,
    defaultAccent: '#8b5cf6',
    bgBase: '#0c081c',
    mesh1: 'rgba(139, 92, 246, 0.32)',
    mesh2: 'rgba(217, 70, 239, 0.20)',
    mesh3: 'rgba(59, 130, 246, 0.18)',
    previewSwatches: ['#0c081c', '#8b5cf6', '#e879f9'],
  },
  {
    id: 'amber-glass',
    label: 'الكهرماني الدافئ',
    labelEn: 'Warm Amber',
    description: 'داكن دافئ بلمسات ذهبية وكهرمانية',
    descriptionEn: 'Warm dark canvas with gold and amber accents',
    isDark: true,
    defaultAccent: '#f59e0b',
    bgBase: '#130c06',
    mesh1: 'rgba(245, 158, 11, 0.28)',
    mesh2: 'rgba(249, 115, 22, 0.20)',
    mesh3: 'rgba(234, 179, 8, 0.16)',
    previewSwatches: ['#130c06', '#f59e0b', '#fb923c'],
  },
];

export const ACCENT_SWATCHES: Array<{ color: string; label: string; labelEn: string }> = [
  { color: '#0ea5e9', label: 'سماوي', labelEn: 'Sky' },
  { color: '#1E3A5F', label: 'كحلي رسمي', labelEn: 'Navy' },
  { color: '#2563eb', label: 'أزرق ملكي', labelEn: 'Royal' },
  { color: '#10b981', label: 'زمردي', labelEn: 'Emerald' },
  { color: '#0d9488', label: 'تركوازي', labelEn: 'Teal' },
  { color: '#8b5cf6', label: 'بنفسجي', labelEn: 'Violet' },
  { color: '#f59e0b', label: 'كهرماني', labelEn: 'Amber' },
  { color: '#e11d48', label: 'ياقوتي', labelEn: 'Ruby' },
];

export const BRAND_ICON_OPTIONS: Array<{ id: BrandIconId; label: string; labelEn: string }> = [
  { id: 'shield', label: 'درع المتابعة', labelEn: 'System Shield' },
  { id: 'activity', label: 'نبض العمليات', labelEn: 'Ops Pulse' },
  { id: 'clipboard', label: 'سجل البلاغات', labelEn: 'Report Log' },
  { id: 'layers', label: 'طبقات التحكم', labelEn: 'Control Layers' },
  { id: 'zap', label: 'سرعة الإسناد', labelEn: 'Fast Dispatch' },
  { id: 'compass', label: 'توجيه ميداني', labelEn: 'Field Compass' },
  { id: 'wrench', label: 'صيانة وفنيون', labelEn: 'Maintenance' },
  { id: 'building', label: 'إدارة المنشآت', labelEn: 'Facilities' },
];

export const DEFAULT_APPEARANCE: AppearancePreferences = {
  preset: 'violet-glass',
  accentColor: '#8b5cf6',
  brandIcon: 'shield',
  glassIntensity: 'balanced',
  lowSpecMode: false,
  lowSpecModeSource: 'auto',
  cursorStyle: 'ethereal-orb',
  cursorEnabled: false,
};

let lastAutoLowSpecEvaluation: DeviceCapabilityEvaluation | null = null;

export function getLastAutoLowSpecEvaluation(): DeviceCapabilityEvaluation | null {
  return lastAutoLowSpecEvaluation;
}

export function sanitizeHexColor(input: unknown, fallback = '#0ea5e9'): string {
  if (typeof input !== 'string') return fallback;
  const trimmed = input.trim();
  if (/^#[0-9a-fA-F]{6}$/.test(trimmed)) return trimmed;
  if (/^#[0-9a-fA-F]{3}$/.test(trimmed)) {
    const r = trimmed[1];
    const g = trimmed[2];
    const b = trimmed[3];
    return `#${r}${r}${g}${g}${b}${b}`;
  }
  return fallback;
}

export function hexToRgb(hex: string): { r: number; g: number; b: number } {
  const clean = sanitizeHexColor(hex).slice(1);
  return {
    r: parseInt(clean.slice(0, 2), 16),
    g: parseInt(clean.slice(2, 4), 16),
    b: parseInt(clean.slice(4, 6), 16),
  };
}

export function darkenHex(hex: string, factor = 0.2): string {
  const { r, g, b } = hexToRgb(hex);
  const clamp = (n: number) => Math.max(0, Math.min(255, Math.round(n)));
  const nr = clamp(r * (1 - factor));
  const ng = clamp(g * (1 - factor));
  const nb = clamp(b * (1 - factor));
  return `#${nr.toString(16).padStart(2, '0')}${ng.toString(16).padStart(2, '0')}${nb.toString(16).padStart(2, '0')}`;
}

export function getPresetById(presetId: ThemePresetId): ThemePresetDefinition {
  return THEME_PRESETS.find((p) => p.id === presetId) || THEME_PRESETS[0];
}

export function normalizeAppearance(
  raw: Partial<AppearancePreferences> | null | undefined,
  fallbackSystemDark?: boolean
): AppearancePreferences {
  const defaultPreset: ThemePresetId =
    fallbackSystemDark === false ? 'light-glass' : 'violet-glass';
  const presetCandidate = raw?.preset;
  const validPreset = THEME_PRESETS.some((p) => p.id === presetCandidate)
    ? (presetCandidate as ThemePresetId)
    : defaultPreset;
  const presetDef = getPresetById(validPreset);
  const brandIconCandidate = raw?.brandIcon;
  const validIcon = BRAND_ICON_OPTIONS.some((o) => o.id === brandIconCandidate)
    ? (brandIconCandidate as BrandIconId)
    : 'shield';
  const glassCandidate = raw?.glassIntensity;
  const validGlass: GlassIntensity =
    glassCandidate === 'subtle' || glassCandidate === 'balanced' || glassCandidate === 'vivid'
      ? glassCandidate
      : 'balanced';

  const cursorStyle = sanitizeCursorStyle(raw?.cursorStyle, 'ethereal-orb');
  const cursorEnabled =
    typeof raw?.cursorEnabled === 'boolean' ? raw.cursorEnabled : cursorStyle !== 'system';
  const lowSpecModeSource: LowSpecModeSource =
    raw?.lowSpecModeSource === 'manual' ? 'manual' : 'auto';

  return {
    preset: validPreset,
    accentColor: sanitizeHexColor(raw?.accentColor, presetDef.defaultAccent),
    brandIcon: validIcon,
    glassIntensity: validGlass,
    lowSpecMode: Boolean(raw?.lowSpecMode),
    lowSpecModeSource,
    cursorStyle,
    cursorEnabled,
  };
}

export function loadAppearancePreferences(): AppearancePreferences {
  if (typeof window === 'undefined') return DEFAULT_APPEARANCE;
  try {
    const saved = window.localStorage.getItem(APPEARANCE_STORAGE_KEY);
    let resolved: AppearancePreferences;
    if (saved) {
      const parsed = JSON.parse(saved) as Partial<AppearancePreferences>;
      resolved = normalizeAppearance(parsed);
    } else {
      const legacyTheme = window.localStorage.getItem(THEME_STORAGE_KEY);
      if (legacyTheme === 'light') {
        resolved = {
          ...DEFAULT_APPEARANCE,
          preset: 'light-glass',
          accentColor: '#1E3A5F',
        };
      } else if (legacyTheme === 'dark') {
        resolved = {
          ...DEFAULT_APPEARANCE,
          preset: 'dark-glass',
          accentColor: '#0ea5e9',
        };
      } else {
        const prefersDark = window.matchMedia?.('(prefers-color-scheme: dark)').matches;
        resolved = normalizeAppearance(undefined, prefersDark);
      }
    }

    // Immediate startup hardware check when user has not manually locked Low-Spec mode
    if (resolved.lowSpecModeSource === 'auto') {
      const evaluation = evaluateDeviceCapabilities(collectDeviceCapabilitySnapshot());
      lastAutoLowSpecEvaluation = evaluation;
      if (evaluation.isLowSpec) {
        return {
          ...resolved,
          lowSpecMode: true,
          lowSpecModeSource: 'auto',
        };
      }
    }
    return resolved;
  } catch {
    return DEFAULT_APPEARANCE;
  }
}

export function buildFaviconSvgDataUrl(iconId: BrandIconId, accentHex: string): string {
  const accent = sanitizeHexColor(accentHex, '#0ea5e9');
  const darkAccent = darkenHex(accent, 0.24);
  let innerPath = '';
  switch (iconId) {
    case 'activity':
      innerPath = `<path d="M12 34h9l5-13 8 24 6-15 4 4h8" fill="none" stroke="white" stroke-width="4" stroke-linecap="round" stroke-linejoin="round"/>`;
      break;
    case 'clipboard':
      innerPath = `<rect x="19" y="16" width="26" height="34" rx="4" fill="none" stroke="white" stroke-width="3.5"/><path d="M26 16v-3a3 3 0 0 1 3-3h6a3 3 0 0 1 3 3v3" fill="none" stroke="white" stroke-width="3.5"/><path d="M25 29h14M25 37h10" stroke="white" stroke-width="3.5" stroke-linecap="round"/>`;
      break;
    case 'layers':
      innerPath = `<path d="M32 14L14 23l18 9 18-9-18-9z" fill="none" stroke="white" stroke-width="3.5" stroke-linejoin="round"/><path d="M14 32l18 9 18-9M14 41l18 9 18-9" fill="none" stroke="white" stroke-width="3.5" stroke-linecap="round" stroke-linejoin="round"/>`;
      break;
    case 'zap':
      innerPath = `<path d="M35 12L17 35h13l-2 17 19-24H34l1-16z" fill="white"/>`;
      break;
    case 'compass':
      innerPath = `<circle cx="32" cy="32" r="17" fill="none" stroke="white" stroke-width="3.5"/><polygon points="38,24 27,29 24,40 35,35" fill="white"/>`;
      break;
    case 'wrench':
      innerPath = `<path d="M40 16a10 10 0 0 0-12.4 12.6L16 40.2a3.5 3.5 0 0 0 5 5l11.6-11.6A10 10 0 0 0 46 21l-5.6 5.6-4.8-1.2-1.2-4.8L40 16z" fill="none" stroke="white" stroke-width="3.3" stroke-linejoin="round"/>`;
      break;
    case 'building':
      innerPath = `<rect x="17" y="14" width="30" height="36" rx="3" fill="none" stroke="white" stroke-width="3.5"/><path d="M25 22h4M35 22h4M25 30h4M35 30h4M28 50v-9h8v9" fill="none" stroke="white" stroke-width="3.2" stroke-linecap="round"/>`;
      break;
    case 'shield':
    default:
      innerPath = `<path d="M32 13L48 20v12c0 10.5-6.8 18.6-16 21-9.2-2.4-16-10.5-16-21V20l16-7z" fill="none" stroke="white" stroke-width="3.5" stroke-linejoin="round"/><path d="M25 33l5 5 10-11" fill="none" stroke="white" stroke-width="3.5" stroke-linecap="round" stroke-linejoin="round"/>`;
      break;
  }

  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64"><defs><linearGradient id="g" x1="0%" y1="0%" x2="100%" y2="100%"><stop offset="0%" stop-color="${accent}"/><stop offset="100%" stop-color="${darkAccent}"/></linearGradient></defs><rect width="64" height="64" rx="16" fill="url(#g)"/>${innerPath}</svg>`;
  return `data:image/svg+xml,${encodeURIComponent(svg)}`;
}

export function applyAppearanceToDocument(prefs: AppearancePreferences): void {
  if (typeof document === 'undefined') return;
  const presetDef = getPresetById(prefs.preset);
  const accent = sanitizeHexColor(prefs.accentColor, presetDef.defaultAccent);
  const { r, g, b } = hexToRgb(accent);
  const root = document.documentElement;

  if (presetDef.isDark) {
    root.classList.add('dark');
  } else {
    root.classList.remove('dark');
  }

  if (prefs.lowSpecMode) {
    root.classList.add('low-spec-mode');
  } else {
    root.classList.remove('low-spec-mode');
  }

  root.dataset.themePreset = prefs.preset;
  root.dataset.glassIntensity = prefs.glassIntensity;
  root.dataset.lowSpecMode = String(prefs.lowSpecMode);
  root.dataset.lowSpecSource = prefs.lowSpecModeSource;
  applyCursorAttributesToDocument(prefs.cursorStyle, undefined, prefs.cursorEnabled);

  const glassAlpha =
    prefs.glassIntensity === 'vivid'
      ? presetDef.isDark
        ? 0.44
        : 0.62
      : prefs.glassIntensity === 'subtle'
      ? presetDef.isDark
        ? 0.78
        : 0.90
      : presetDef.isDark
      ? 0.56
      : 0.76;

  const subtleAlpha =
    prefs.glassIntensity === 'vivid'
      ? presetDef.isDark
        ? 0.34
        : 0.50
      : prefs.glassIntensity === 'subtle'
      ? presetDef.isDark
        ? 0.68
        : 0.84
      : presetDef.isDark
      ? 0.44
      : 0.66;

  const blurPx = prefs.lowSpecMode
    ? '0px'
    : prefs.glassIntensity === 'vivid'
    ? '24px'
    : prefs.glassIntensity === 'subtle'
    ? '10px'
    : '18px';

  root.style.setProperty('--app-accent', accent);
  root.style.setProperty('--app-accent-strong', darkenHex(accent, 0.18));
  root.style.setProperty('--app-accent-soft', `rgba(${r}, ${g}, ${b}, ${presetDef.isDark ? 0.18 : 0.12})`);
  root.style.setProperty('--app-accent-border', `rgba(${r}, ${g}, ${b}, ${presetDef.isDark ? 0.42 : 0.30})`);
  root.style.setProperty('--app-accent-rgb', `${r}, ${g}, ${b}`);
  root.style.setProperty('--app-bg-base', presetDef.bgBase);
  root.style.setProperty('--app-mesh-1', presetDef.mesh1);
  root.style.setProperty('--app-mesh-2', presetDef.mesh2);
  root.style.setProperty('--app-mesh-3', presetDef.mesh3);
  root.style.setProperty(
    '--glass-bg',
    presetDef.isDark
      ? `rgba(15, 23, 42, ${glassAlpha})`
      : `rgba(255, 255, 255, ${glassAlpha})`
  );
  root.style.setProperty(
    '--glass-subtle-bg',
    presetDef.isDark
      ? `rgba(30, 41, 59, ${subtleAlpha})`
      : `rgba(248, 250, 252, ${subtleAlpha})`
  );
  root.style.setProperty(
    '--glass-border',
    presetDef.isDark ? 'rgba(255, 255, 255, 0.14)' : 'rgba(148, 163, 184, 0.34)'
  );
  root.style.setProperty('--glass-blur', blurPx);

  const faviconEl = document.getElementById('app-dynamic-favicon') as HTMLLinkElement | null;
  if (faviconEl) {
    faviconEl.href = buildFaviconSvgDataUrl(prefs.brandIcon, accent);
  }
  const themeMeta = document.querySelector('meta[name="theme-color"]');
  if (themeMeta) {
    themeMeta.setAttribute('content', presetDef.bgBase);
  }
}

export function saveAppearancePreferences(prefs: AppearancePreferences): AppearancePreferences {
  const normalized = normalizeAppearance(prefs);
  if (typeof window !== 'undefined') {
    try {
      window.localStorage.setItem(APPEARANCE_STORAGE_KEY, JSON.stringify(normalized));
      const isDark = getPresetById(normalized.preset).isDark;
      window.localStorage.setItem(THEME_STORAGE_KEY, isDark ? 'dark' : 'light');
      applyAppearanceToDocument(normalized);
      const emit = () => {
        try {
          window.dispatchEvent(
            new CustomEvent<AppearancePreferences>(APPEARANCE_EVENT_NAME, { detail: normalized })
          );
        } catch {
          // ignore
        }
      };
      if (typeof queueMicrotask === 'function') {
        queueMicrotask(emit);
      } else {
        emit();
      }
    } catch {
      // ignore storage failure
    }
  }
  return normalized;
}

export function useAppearance() {
  const [appearance, setAppearanceState] = useState<AppearancePreferences>(() =>
    loadAppearancePreferences()
  );
  const [autoLowSpecEvaluation, setAutoLowSpecEvaluation] =
    useState<DeviceCapabilityEvaluation | null>(() => lastAutoLowSpecEvaluation);
  const appearanceRef = useRef<AppearancePreferences>(appearance);
  appearanceRef.current = appearance;

  useEffect(() => {
    applyAppearanceToDocument(appearance);
  }, [appearance]);

  // Background startup capability + short FPS probe for Auto Low-Spec Mode
  useEffect(() => {
    if (typeof window === 'undefined') return;
    let cancelled = false;

    const runAutoProbe = async () => {
      const initialEval = evaluateDeviceCapabilities(collectDeviceCapabilitySnapshot());
      if (cancelled) return;
      if (initialEval.isLowSpec) {
        lastAutoLowSpecEvaluation = initialEval;
        setAutoLowSpecEvaluation(initialEval);
        if (appearanceRef.current.lowSpecModeSource === 'auto' && !appearanceRef.current.lowSpecMode) {
          const updated = saveAppearancePreferences({
            ...appearanceRef.current,
            lowSpecMode: true,
            lowSpecModeSource: 'auto',
          });
          appearanceRef.current = updated;
          setAppearanceState(updated);
        }
        return;
      }

      const fps = await measureStartupFpsSample(1050);
      if (cancelled) return;
      const fpsEval = evaluateDeviceCapabilities(
        collectDeviceCapabilitySnapshot(fps ?? undefined)
      );
      lastAutoLowSpecEvaluation = fpsEval;
      setAutoLowSpecEvaluation(fpsEval);
      if (
        fpsEval.isLowSpec &&
        appearanceRef.current.lowSpecModeSource === 'auto' &&
        !appearanceRef.current.lowSpecMode
      ) {
        const updated = saveAppearancePreferences({
          ...appearanceRef.current,
          lowSpecMode: true,
          lowSpecModeSource: 'auto',
        });
        appearanceRef.current = updated;
        setAppearanceState(updated);
      }
    };

    void runAutoProbe();
    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => {
    const handleSyncEvent = (event: Event) => {
      const custom = event as CustomEvent<AppearancePreferences>;
      const next = custom.detail
        ? normalizeAppearance(custom.detail)
        : loadAppearancePreferences();
      appearanceRef.current = next;
      setAppearanceState(next);
    };
    const handleStorage = (event: StorageEvent) => {
      if (event.key === APPEARANCE_STORAGE_KEY || event.key === THEME_STORAGE_KEY) {
        const next = loadAppearancePreferences();
        appearanceRef.current = next;
        setAppearanceState(next);
      }
    };
    window.addEventListener(APPEARANCE_EVENT_NAME, handleSyncEvent);
    window.addEventListener('storage', handleStorage);
    return () => {
      window.removeEventListener(APPEARANCE_EVENT_NAME, handleSyncEvent);
      window.removeEventListener('storage', handleStorage);
    };
  }, []);

  const updateAppearance = useCallback((patch: Partial<AppearancePreferences>) => {
    const next = normalizeAppearance({ ...appearanceRef.current, ...patch });
    const saved = saveAppearancePreferences(next);
    appearanceRef.current = saved;
    setAppearanceState(saved);
  }, []);

  const recheckAutoLowSpec = useCallback(() => {
    const evaluation = evaluateDeviceCapabilities(collectDeviceCapabilitySnapshot());
    lastAutoLowSpecEvaluation = evaluation;
    setAutoLowSpecEvaluation(evaluation);
    const next = saveAppearancePreferences({
      ...appearanceRef.current,
      lowSpecMode: evaluation.isLowSpec,
      lowSpecModeSource: 'auto',
    });
    appearanceRef.current = next;
    setAppearanceState(next);
    return evaluation;
  }, []);

  const selectPreset = useCallback((presetId: ThemePresetId) => {
    const presetDef = getPresetById(presetId);
    const next = normalizeAppearance({
      ...appearanceRef.current,
      preset: presetId,
      accentColor: presetDef.defaultAccent,
    });
    const saved = saveAppearancePreferences(next);
    appearanceRef.current = saved;
    setAppearanceState(saved);
  }, []);

  const toggleLightDark = useCallback(() => {
    const prev = appearanceRef.current;
    const currentlyDark = getPresetById(prev.preset).isDark;
    const nextPreset: ThemePresetId = currentlyDark ? 'light-glass' : 'dark-glass';
    const nextAccent = currentlyDark ? '#1E3A5F' : '#0ea5e9';
    const next = normalizeAppearance({
      ...prev,
      preset: nextPreset,
      accentColor: nextAccent,
    });
    const saved = saveAppearancePreferences(next);
    appearanceRef.current = saved;
    setAppearanceState(saved);
  }, []);

  const resetAppearance = useCallback(() => {
    saveAppearancePreferences(DEFAULT_APPEARANCE);
    appearanceRef.current = DEFAULT_APPEARANCE;
    setAppearanceState(DEFAULT_APPEARANCE);
  }, []);

  const isDarkMode = getPresetById(appearance.preset).isDark;

  return {
    appearance,
    isDarkMode,
    autoLowSpecEvaluation,
    updateAppearance,
    recheckAutoLowSpec,
    selectPreset,
    toggleLightDark,
    resetAppearance,
  };
}
