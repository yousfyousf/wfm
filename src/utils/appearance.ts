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
export type StatCardPaletteId =
  | 'default'
  | 'ocean'
  | 'emerald'
  | 'violet'
  | 'amber'
  | 'rose';

export interface StatCardPaletteDefinition {
  id: StatCardPaletteId;
  labelAr: string;
  labelEn: string;
  swatches: [string, string, string, string];
}

export const STAT_CARD_PALETTES: StatCardPaletteDefinition[] = [
  {
    id: 'default',
    labelAr: 'افتراضي النظام',
    labelEn: 'System Default',
    swatches: ['#0ea5e9', '#10b981', '#ef4444', '#8b5cf6'],
  },
  {
    id: 'ocean',
    labelAr: 'أزرق محيطي',
    labelEn: 'Ocean Blue',
    swatches: ['#0284c7', '#06b6d4', '#2563eb', '#0ea5e9'],
  },
  {
    id: 'emerald',
    labelAr: 'أخضر زمردي',
    labelEn: 'Emerald Mint',
    swatches: ['#059669', '#10b981', '#14b8a6', '#34d399'],
  },
  {
    id: 'violet',
    labelAr: 'بنفسجي ملكي',
    labelEn: 'Royal Violet',
    swatches: ['#7c3aed', '#8b5cf6', '#a855f7', '#6366f1'],
  },
  {
    id: 'amber',
    labelAr: 'ذهبي كهرماني',
    labelEn: 'Warm Amber',
    swatches: ['#d97706', '#f59e0b', '#ea580c', '#eab308'],
  },
  {
    id: 'rose',
    labelAr: 'وردي ياقوتي',
    labelEn: 'Ruby Rose',
    swatches: ['#e11d48', '#f43f5e', '#ec4899', '#be123c'],
  },
];

export interface StatCardToneStyle {
  container: string;
  iconBg: string;
  valueText: string;
  badgeText: string;
}

export interface StatCardPaletteStyleSet {
  total: StatCardToneStyle;
  onTime: StatCardToneStyle;
  delayed: StatCardToneStyle;
  compliance: StatCardToneStyle;
}

export function getStatCardPaletteStyles(
  palette: StatCardPaletteId = 'default'
): StatCardPaletteStyleSet {
  switch (palette) {
    case 'ocean':
      return {
        total: {
          container:
            'border-sky-300/70 dark:border-sky-500/35 bg-gradient-to-br from-sky-500/12 via-cyan-500/6 to-transparent',
          iconBg: 'bg-sky-500/15 text-sky-700 dark:text-sky-300',
          valueText: 'text-sky-900 dark:text-sky-100',
          badgeText: 'text-sky-700 dark:text-sky-300',
        },
        onTime: {
          container:
            'border-cyan-300/70 dark:border-cyan-500/35 bg-gradient-to-br from-cyan-500/12 via-teal-500/6 to-transparent',
          iconBg: 'bg-cyan-500/15 text-cyan-700 dark:text-cyan-300',
          valueText: 'text-cyan-900 dark:text-cyan-100',
          badgeText: 'text-cyan-700 dark:text-cyan-300',
        },
        delayed: {
          container:
            'border-blue-300/70 dark:border-blue-500/35 bg-gradient-to-br from-blue-600/12 via-indigo-500/6 to-transparent',
          iconBg: 'bg-blue-600/15 text-blue-700 dark:text-blue-300',
          valueText: 'text-blue-900 dark:text-blue-100',
          badgeText: 'text-blue-700 dark:text-blue-300',
        },
        compliance: {
          container:
            'border-indigo-300/70 dark:border-indigo-500/35 bg-gradient-to-br from-indigo-500/12 via-sky-500/6 to-transparent',
          iconBg: 'bg-indigo-500/15 text-indigo-700 dark:text-indigo-300',
          valueText: 'text-indigo-900 dark:text-indigo-100',
          badgeText: 'text-indigo-700 dark:text-indigo-300',
        },
      };
    case 'emerald':
      return {
        total: {
          container:
            'border-emerald-300/70 dark:border-emerald-500/35 bg-gradient-to-br from-emerald-500/12 via-teal-500/6 to-transparent',
          iconBg: 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300',
          valueText: 'text-emerald-900 dark:text-emerald-100',
          badgeText: 'text-emerald-700 dark:text-emerald-300',
        },
        onTime: {
          container:
            'border-teal-300/70 dark:border-teal-500/35 bg-gradient-to-br from-teal-500/12 via-emerald-500/6 to-transparent',
          iconBg: 'bg-teal-500/15 text-teal-700 dark:text-teal-300',
          valueText: 'text-teal-900 dark:text-teal-100',
          badgeText: 'text-teal-700 dark:text-teal-300',
        },
        delayed: {
          container:
            'border-green-300/70 dark:border-green-500/35 bg-gradient-to-br from-green-500/12 via-lime-500/6 to-transparent',
          iconBg: 'bg-green-500/15 text-green-700 dark:text-green-300',
          valueText: 'text-green-900 dark:text-green-100',
          badgeText: 'text-green-700 dark:text-green-300',
        },
        compliance: {
          container:
            'border-cyan-300/70 dark:border-cyan-500/35 bg-gradient-to-br from-cyan-500/12 via-emerald-500/6 to-transparent',
          iconBg: 'bg-cyan-500/15 text-cyan-700 dark:text-cyan-300',
          valueText: 'text-cyan-900 dark:text-cyan-100',
          badgeText: 'text-cyan-700 dark:text-cyan-300',
        },
      };
    case 'violet':
      return {
        total: {
          container:
            'border-violet-300/75 dark:border-violet-500/40 bg-gradient-to-br from-violet-500/14 via-purple-500/6 to-transparent',
          iconBg: 'bg-violet-500/15 text-violet-700 dark:text-violet-300',
          valueText: 'text-violet-900 dark:text-violet-100',
          badgeText: 'text-violet-700 dark:text-violet-300',
        },
        onTime: {
          container:
            'border-purple-300/75 dark:border-purple-500/40 bg-gradient-to-br from-purple-500/14 via-fuchsia-500/6 to-transparent',
          iconBg: 'bg-purple-500/15 text-purple-700 dark:text-purple-300',
          valueText: 'text-purple-900 dark:text-purple-100',
          badgeText: 'text-purple-700 dark:text-purple-300',
        },
        delayed: {
          container:
            'border-fuchsia-300/75 dark:border-fuchsia-500/40 bg-gradient-to-br from-fuchsia-500/14 via-pink-500/6 to-transparent',
          iconBg: 'bg-fuchsia-500/15 text-fuchsia-700 dark:text-fuchsia-300',
          valueText: 'text-fuchsia-900 dark:text-fuchsia-100',
          badgeText: 'text-fuchsia-700 dark:text-fuchsia-300',
        },
        compliance: {
          container:
            'border-indigo-300/75 dark:border-indigo-500/40 bg-gradient-to-br from-indigo-500/14 via-violet-500/6 to-transparent',
          iconBg: 'bg-indigo-500/15 text-indigo-700 dark:text-indigo-300',
          valueText: 'text-indigo-900 dark:text-indigo-100',
          badgeText: 'text-indigo-700 dark:text-indigo-300',
        },
      };
    case 'amber':
      return {
        total: {
          container:
            'border-amber-300/75 dark:border-amber-500/40 bg-gradient-to-br from-amber-500/14 via-yellow-500/6 to-transparent',
          iconBg: 'bg-amber-500/15 text-amber-700 dark:text-amber-300',
          valueText: 'text-amber-900 dark:text-amber-100',
          badgeText: 'text-amber-700 dark:text-amber-300',
        },
        onTime: {
          container:
            'border-yellow-300/75 dark:border-yellow-500/40 bg-gradient-to-br from-yellow-500/14 via-amber-500/6 to-transparent',
          iconBg: 'bg-yellow-500/15 text-yellow-700 dark:text-yellow-300',
          valueText: 'text-yellow-900 dark:text-yellow-100',
          badgeText: 'text-yellow-700 dark:text-yellow-300',
        },
        delayed: {
          container:
            'border-orange-300/75 dark:border-orange-500/40 bg-gradient-to-br from-orange-500/14 via-red-500/6 to-transparent',
          iconBg: 'bg-orange-500/15 text-orange-700 dark:text-orange-300',
          valueText: 'text-orange-900 dark:text-orange-100',
          badgeText: 'text-orange-700 dark:text-orange-300',
        },
        compliance: {
          container:
            'border-lime-300/75 dark:border-lime-500/40 bg-gradient-to-br from-lime-500/12 via-amber-500/6 to-transparent',
          iconBg: 'bg-lime-500/15 text-lime-700 dark:text-lime-300',
          valueText: 'text-lime-900 dark:text-lime-100',
          badgeText: 'text-lime-700 dark:text-lime-300',
        },
      };
    case 'rose':
      return {
        total: {
          container:
            'border-rose-300/75 dark:border-rose-500/40 bg-gradient-to-br from-rose-500/14 via-pink-500/6 to-transparent',
          iconBg: 'bg-rose-500/15 text-rose-700 dark:text-rose-300',
          valueText: 'text-rose-900 dark:text-rose-100',
          badgeText: 'text-rose-700 dark:text-rose-300',
        },
        onTime: {
          container:
            'border-pink-300/75 dark:border-pink-500/40 bg-gradient-to-br from-pink-500/14 via-rose-500/6 to-transparent',
          iconBg: 'bg-pink-500/15 text-pink-700 dark:text-pink-300',
          valueText: 'text-pink-900 dark:text-pink-100',
          badgeText: 'text-pink-700 dark:text-pink-300',
        },
        delayed: {
          container:
            'border-red-300/75 dark:border-red-500/40 bg-gradient-to-br from-red-500/14 via-rose-500/6 to-transparent',
          iconBg: 'bg-red-500/15 text-red-700 dark:text-red-300',
          valueText: 'text-red-900 dark:text-red-100',
          badgeText: 'text-red-700 dark:text-red-300',
        },
        compliance: {
          container:
            'border-fuchsia-300/75 dark:border-fuchsia-500/40 bg-gradient-to-br from-fuchsia-500/14 via-rose-500/6 to-transparent',
          iconBg: 'bg-fuchsia-500/15 text-fuchsia-700 dark:text-fuchsia-300',
          valueText: 'text-fuchsia-900 dark:text-fuchsia-100',
          badgeText: 'text-fuchsia-700 dark:text-fuchsia-300',
        },
      };
    case 'default':
    default:
      return {
        total: {
          container:
            'border-sky-300/70 dark:border-sky-500/35 bg-gradient-to-br from-sky-500/12 via-blue-500/5 to-transparent',
          iconBg: 'bg-sky-500/15 text-sky-700 dark:text-sky-300',
          valueText: 'text-slate-900 dark:text-white',
          badgeText: 'text-sky-700 dark:text-sky-300',
        },
        onTime: {
          container:
            'border-emerald-300/70 dark:border-emerald-500/35 bg-gradient-to-br from-emerald-500/12 via-teal-500/5 to-transparent',
          iconBg: 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300',
          valueText: 'text-emerald-800 dark:text-emerald-200',
          badgeText: 'text-emerald-700 dark:text-emerald-300',
        },
        delayed: {
          container:
            'border-rose-300/70 dark:border-rose-500/35 bg-gradient-to-br from-rose-500/12 via-red-500/5 to-transparent',
          iconBg: 'bg-rose-500/15 text-rose-700 dark:text-rose-300',
          valueText: 'text-rose-800 dark:text-rose-200',
          badgeText: 'text-rose-700 dark:text-rose-300',
        },
        compliance: {
          container:
            'border-violet-300/70 dark:border-violet-500/35 bg-gradient-to-br from-violet-500/12 via-indigo-500/5 to-transparent',
          iconBg: 'bg-violet-500/15 text-violet-700 dark:text-violet-300',
          valueText: 'text-violet-900 dark:text-violet-200',
          badgeText: 'text-violet-700 dark:text-violet-300',
        },
      };
  }
}

export interface AppearancePreferences {
  preset: ThemePresetId;
  accentColor: string;
  brandIcon: BrandIconId;
  glassIntensity: GlassIntensity;
  lowSpecMode: boolean;
  lowSpecModeSource: LowSpecModeSource;
  cursorStyle: CustomCursorStyle;
  cursorEnabled: boolean;
  statCardPalette: StatCardPaletteId;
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
  cursorStyle: 'system',
  cursorEnabled: false,
  statCardPalette: 'default',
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

  const cursorStyle = sanitizeCursorStyle(raw?.cursorStyle, 'system');
  const cursorEnabled =
    typeof raw?.cursorEnabled === 'boolean' ? raw.cursorEnabled : false;
  const lowSpecModeSource: LowSpecModeSource =
    raw?.lowSpecModeSource === 'manual' ? 'manual' : 'auto';
  const statCardCandidate = raw?.statCardPalette;
  const statCardPalette: StatCardPaletteId = STAT_CARD_PALETTES.some(
    (p) => p.id === statCardCandidate
  )
    ? (statCardCandidate as StatCardPaletteId)
    : 'default';

  return {
    preset: validPreset,
    accentColor: sanitizeHexColor(raw?.accentColor, presetDef.defaultAccent),
    brandIcon: validIcon,
    glassIntensity: validGlass,
    lowSpecMode: Boolean(raw?.lowSpecMode),
    lowSpecModeSource,
    cursorStyle,
    cursorEnabled,
    statCardPalette,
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
    default: {
      const shieldSvg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64"><defs><linearGradient id="bg" x1="0%" y1="0%" x2="100%" y2="100%"><stop offset="0%" stop-color="#ffffff"/><stop offset="100%" stop-color="#e0ecf9"/></linearGradient><linearGradient id="sh" x1="15%" y1="90%" x2="88%" y2="10%"><stop offset="0%" stop-color="#143a78"/><stop offset="55%" stop-color="#0284c7"/><stop offset="100%" stop-color="#38bdf8"/></linearGradient></defs><rect width="64" height="64" rx="15" fill="url(#bg)"/><path d="M32 7.5L51 15.2v14.8c0 12.2-8.2 21.4-19 25.5C21.2 51.4 13 42.2 13 30V15.2L32 7.5z" fill="#eff6ff" stroke="url(#sh)" stroke-width="3.6" stroke-linejoin="round"/><path d="M18.6 42.8c1.1-8.5 5.4-14.8 11.6-17.8l-2.6-2.4 9.2-1.9-2.2 9.1-2.5-2.3c-4.8 2.4-7.9 7.4-8.8 14.3z" fill="#17386e"/><path d="M22.2 31.2l7.1 7.6c6.6-9.8 14.8-18.8 24.4-24.8-7.8 8.3-15.8 19.3-22.2 30.8-.7 1.2-2.3 1.4-3.2.4l-9.2-9.8c-.8-.9-.7-2.3.2-3.1.9-.9 2.2-.8 2.9-.1z" fill="url(#sh)"/><path d="M10.2 38.2c2.8 10.2 14.8 13.7 28.4 9.1 8.5-2.9 14.5-8.2 15.6-14.6-2.4 5.1-8.5 9.1-16.5 11.2-12.5 3.3-22.4.7-25.2-7.3z" fill="url(#sh)"/></svg>`;
      return `data:image/svg+xml,${encodeURIComponent(shieldSvg)}`;
    }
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
  root.dataset.statCardPalette = prefs.statCardPalette || 'default';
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
