import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Bell,
  Check,
  Eye,
  EyeOff,
  History,
  Languages,
  Lock,
  MapPin,
  Moon,
  Palette,
  PlugZap,
  Plus,
  RotateCcw,
  Settings,
  ShieldCheck,
  Sparkles,
  Sun,
  Trash2,
  Wrench,
  X,
} from 'lucide-react';
import {
  ACCENT_SWATCHES,
  BRAND_ICON_OPTIONS,
  THEME_PRESETS,
  type AppearancePreferences,
  type BrandIconId,
  type GlassIntensity,
  type ThemePresetId,
} from '../utils/appearance';
import { BrandLogoIcon } from './BrandLogoIcon';
import { CompanionSettingsSection } from './CompanionSettingsSection';
import { useLanguage } from '../utils/i18n';

interface AppearanceTriggerButtonProps {
  appearance: AppearancePreferences;
  onClick: () => void;
  compact?: boolean;
  testId?: string;
}

export const AppearanceTriggerButton: React.FC<AppearanceTriggerButtonProps> = ({
  appearance,
  onClick,
  compact = false,
  testId = 'open-appearance-modal-btn',
}) => {
  const { language } = useLanguage();
  const isEn = language === 'en';
  const shortLabel = isEn ? 'Settings' : 'الإعدادات';
  const fullLabel = isEn
    ? 'Settings: Appearance, Language, Friend & Tools'
    : 'الإعدادات: المظهر واللغة والصديق والأدوات';
  return (
    <button
      type="button"
      data-testid={testId}
      data-action="theme-settings"
      onClick={onClick}
      title={fullLabel}
      aria-label={fullLabel}
      className="glass-subtle inline-flex items-center justify-center gap-1.5 rounded-xl px-2.5 sm:px-3 min-h-[40px] text-xs font-semibold text-slate-800 dark:text-slate-100 hover:opacity-95 transition-all cursor-pointer whitespace-nowrap shrink-0"
    >
      <Settings className="w-4 h-4 shrink-0" style={{ color: appearance.accentColor }} aria-hidden="true" />
      {!compact && <span className="hidden sm:inline whitespace-nowrap">{shortLabel}</span>}
    </button>
  );
};

export type SettingsModalTabId = 'appearance' | 'companion' | 'tools';

interface AppearanceModalProps {
  isOpen: boolean;
  appearance: AppearancePreferences;
  isDarkMode: boolean;
  initialTab?: SettingsModalTabId;
  onSelectPreset: (preset: ThemePresetId) => void;
  onUpdateAppearance: (patch: Partial<AppearancePreferences>) => void;
  onToggleLightDark: () => void;
  onReset: () => void;
  onResetThemeToSystem?: () => void;
  onClose: () => void;
  onNotify?: (message: string) => void;
  // Consolidated Top-Settings Tools (moved out of direct workspace toolbar)
  onOpenAlertsBackupSettings?: () => void;
  onOpenComposio?: () => void;
  onOpenDataProtection?: () => void;
  onLockAppNow?: () => void;
  onOpenActivityLog?: () => void;
  isAppLockEnabled?: boolean;
  activityLogsCount?: number;
}

const GLASS_LEVELS: Array<{ id: GlassIntensity; labelAr: string; labelEn: string; descAr: string; descEn: string }> = [
  { id: 'subtle', labelAr: 'ناعم', labelEn: 'Subtle', descAr: 'تباين أعلى وشفافية خفيفة', descEn: 'Higher contrast & soft tint' },
  { id: 'balanced', labelAr: 'متوازن', labelEn: 'Balanced', descAr: 'تأثير زجاجي قياسي', descEn: 'Standard frosted glass' },
  { id: 'vivid', labelAr: 'زجاجي قوي', labelEn: 'Vivid', descAr: 'شفافية وضبابية واضحة', descEn: 'Rich translucent depth' },
];

export const AppearanceModal: React.FC<AppearanceModalProps> = ({
  isOpen,
  appearance,
  isDarkMode,
  initialTab = 'appearance',
  onSelectPreset,
  onUpdateAppearance,
  onToggleLightDark,
  onReset,
  onResetThemeToSystem,
  onClose,
  onNotify,
  onOpenAlertsBackupSettings,
  onOpenComposio,
  onOpenDataProtection,
  onLockAppNow,
  onOpenActivityLog,
  isAppLockEnabled = false,
  activityLogsCount = 0,
}) => {
  const { language, setLanguage, isRtl } = useLanguage();
  const isEn = language === 'en';
  const hasToolsSection = Boolean(
    onOpenAlertsBackupSettings || onOpenComposio || onOpenDataProtection || onOpenActivityLog
  );
  const [activeSectionTab, setActiveSectionTab] = useState<SettingsModalTabId>(initialTab);

  useEffect(() => {
    if (isOpen) {
      setActiveSectionTab(initialTab);
    }
  }, [isOpen, initialTab]);

  if (!isOpen) return null;

  return (
    <div
      className={`fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-3 sm:p-4 ${
        appearance.lowSpecMode ? '' : 'backdrop-blur-md'
      }`}
      role="dialog"
      aria-modal="true"
      aria-labelledby="appearance-modal-title"
      dir={isRtl ? 'rtl' : 'ltr'}
      data-testid="appearance-modal"
    >
      <div className="glass-surface w-full max-w-2xl max-h-[92vh] rounded-2xl flex flex-col overflow-hidden text-slate-900 dark:text-slate-100">
        {/* Header */}
        <div className="flex items-center justify-between gap-3 px-4 sm:px-6 py-4 border-b border-slate-200/70 dark:border-white/10">
          <div className="flex items-center gap-3 min-w-0">
            <BrandLogoIcon iconId={appearance.brandIcon} accentColor={appearance.accentColor} size="md" />
            <div className="min-w-0">
              <h2 id="appearance-modal-title" className="text-sm sm:text-base font-bold truncate">
                {isEn
                  ? 'System Settings: Appearance, Friend & Tools'
                  : 'إعدادات النظام: المظهر، الصديق، والأدوات'}
              </h2>
              <p className="text-[11px] text-slate-500 dark:text-slate-400 truncate">
                {isEn
                  ? 'Applied immediately across workspace, Owner Dashboard, and your floating friend'
                  : 'يُطبق فوراً على البرنامج ولوحة المالك واللغة والصديق التفاعلي'}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label={isEn ? 'Close settings' : 'إغلاق نافذة الإعدادات'}
            className="p-2 min-w-[40px] min-h-[40px] inline-flex items-center justify-center rounded-xl text-slate-500 hover:text-slate-900 dark:text-slate-400 dark:hover:text-white hover:bg-black/5 dark:hover:bg-white/10 transition-colors cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Top Settings Modal Section Tabs */}
        <div
          className={`grid ${
            hasToolsSection ? 'grid-cols-3' : 'grid-cols-2'
          } gap-1.5 px-4 sm:px-6 py-2.5 bg-slate-100/70 dark:bg-slate-900/70 border-b border-slate-200/70 dark:border-white/10 shrink-0`}
        >
          <button
            type="button"
            data-testid="settings-tab-appearance"
            onClick={() => setActiveSectionTab('appearance')}
            className={`flex items-center justify-center gap-1.5 rounded-xl py-2 px-2.5 text-xs font-bold transition-all cursor-pointer ${
              activeSectionTab === 'appearance'
                ? 'text-white shadow-xs'
                : 'text-slate-700 dark:text-slate-300 hover:bg-white/60 dark:hover:bg-slate-800/70'
            }`}
            style={
              activeSectionTab === 'appearance'
                ? { backgroundColor: appearance.accentColor }
                : undefined
            }
          >
            <Palette className="w-3.5 h-3.5 shrink-0" />
            <span className="truncate">{isEn ? 'Theme & Language' : 'المظهر واللغة والأداء'}</span>
          </button>

          <button
            type="button"
            data-testid="settings-tab-companion"
            data-section="friend"
            onClick={() => setActiveSectionTab('companion')}
            className={`flex items-center justify-center gap-1.5 rounded-xl py-2 px-2.5 text-xs font-bold transition-all cursor-pointer ${
              activeSectionTab === 'companion'
                ? 'text-white shadow-xs'
                : 'text-slate-700 dark:text-slate-300 hover:bg-white/60 dark:hover:bg-slate-800/70'
            }`}
            style={
              activeSectionTab === 'companion'
                ? { backgroundColor: appearance.accentColor }
                : undefined
            }
          >
            <Sparkles className="w-3.5 h-3.5 shrink-0" />
            <span className="truncate">{isEn ? 'Friend' : 'الصديق'}</span>
          </button>

          {hasToolsSection && (
            <button
              type="button"
              data-testid="settings-tab-tools"
              onClick={() => setActiveSectionTab('tools')}
              className={`flex items-center justify-center gap-1.5 rounded-xl py-2 px-2.5 text-xs font-bold transition-all cursor-pointer ${
                activeSectionTab === 'tools'
                  ? 'text-white shadow-xs'
                  : 'text-slate-700 dark:text-slate-300 hover:bg-white/60 dark:hover:bg-slate-800/70'
              }`}
              style={
                activeSectionTab === 'tools'
                  ? { backgroundColor: appearance.accentColor }
                  : undefined
              }
            >
              <Wrench className="w-3.5 h-3.5 shrink-0" />
              <span className="truncate">{isEn ? 'Backup, Lock & Tools' : 'النسخ والحماية والتكاملات'}</span>
            </button>
          )}
        </div>

        {/* Body */}
        <div className="flex-1 overflow-y-auto p-4 sm:p-6 space-y-6">
          {activeSectionTab === 'appearance' ? (
            <>
              {/* Quick Dark/Light + System Sync + Reset Row + Language Switcher */}
              <div className="flex flex-wrap items-center justify-between gap-2.5 glass-subtle rounded-xl p-3">
                <div className="flex items-center gap-2 text-xs font-semibold">
                  {isDarkMode ? (
                    <Moon className="w-4 h-4 text-sky-400" />
                  ) : (
                    <Sun className="w-4 h-4 text-amber-500" />
                  )}
                  <span>
                    {isEn
                      ? `Current Mode: ${isDarkMode ? 'Glass Dark' : 'Glass Light'}`
                      : `الوضع الحالي: ${isDarkMode ? 'الوضع الداكن الزجاجي' : 'الوضع الفاتح الزجاجي'}`}
                  </span>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    data-testid="appearance-quick-toggle-mode"
                    onClick={() => {
                      onToggleLightDark();
                      onNotify?.(
                        isEn
                          ? isDarkMode
                            ? 'Switched to Glass Light mode'
                            : 'Switched to Glass Dark mode'
                          : isDarkMode
                          ? 'تم التحويل إلى الوضع الزجاجي الفاتح'
                          : 'تم التحويل إلى الوضع الزجاجي الداكن'
                      );
                    }}
                    className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300/70 dark:border-white/15 px-3 py-1.5 min-h-[36px] text-xs font-semibold hover:bg-black/5 dark:hover:bg-white/10 transition-colors cursor-pointer"
                  >
                    {isDarkMode ? <Sun className="w-3.5 h-3.5 text-amber-400" /> : <Moon className="w-3.5 h-3.5 text-sky-600" />}
                    <span>{isDarkMode ? (isEn ? 'Light Mode' : 'تبديل للفاتح') : isEn ? 'Dark Mode' : 'تبديل للداكن'}</span>
                  </button>
                  {onResetThemeToSystem && (
                    <button
                      type="button"
                      data-testid="settings-reset-theme-system-btn"
                      onClick={() => {
                        onResetThemeToSystem();
                        onNotify?.(
                          isEn
                            ? 'Synced theme automatically with system preferences'
                            : 'تمت استعادة المزامنة التلقائية مع وضع النظام'
                        );
                      }}
                      className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300/70 dark:border-white/15 px-3 py-1.5 min-h-[36px] text-xs font-semibold text-slate-600 dark:text-slate-300 hover:bg-black/5 dark:hover:bg-white/10 transition-colors cursor-pointer"
                    >
                      <RotateCcw className="w-3.5 h-3.5" />
                      <span>{isEn ? 'System Sync' : 'مزامنة النظام'}</span>
                    </button>
                  )}
                  <button
                    type="button"
                    data-testid="appearance-reset-btn"
                    onClick={() => {
                      onReset();
                      onNotify?.(isEn ? 'Default appearance restored' : 'تمت استعادة المظهر الافتراضي');
                    }}
                    className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300/70 dark:border-white/15 px-3 py-1.5 min-h-[36px] text-xs font-semibold text-slate-600 dark:text-slate-300 hover:bg-black/5 dark:hover:bg-white/10 transition-colors cursor-pointer"
                  >
                    <RotateCcw className="w-3.5 h-3.5" />
                    <span>{isEn ? 'Default' : 'الافتراضي'}</span>
                  </button>
                </div>
              </div>

              {/* Interface Language Switcher (Consolidated into Settings) */}
              <div
                className="flex flex-wrap items-center justify-between gap-3 glass-subtle rounded-xl p-3 border border-slate-200/70 dark:border-white/10"
                data-testid="settings-language-section"
              >
                <div className="flex items-center gap-2 text-xs font-semibold">
                  <Languages className="w-4 h-4 shrink-0" style={{ color: appearance.accentColor }} />
                  <div>
                    <div className="font-bold text-slate-900 dark:text-white">
                      {isEn ? 'Interface Language & Direction' : 'لغة الواجهة واتجاه العرض (AR / EN)'}
                    </div>
                    <div className="text-[11px] text-slate-500 dark:text-slate-400 font-normal">
                      {isEn
                        ? 'Switches labels, RTL/LTR layout, and companion replies immediately'
                        : 'يبدّل الواجهة والاتجاه (RTL / LTR) وردود الصديق التفاعلي فوراً'}
                    </div>
                  </div>
                </div>
                <div className="inline-flex items-center gap-1.5 rounded-xl bg-slate-200/60 dark:bg-slate-800/80 p-1">
                  <button
                    type="button"
                    data-testid="settings-language-ar-btn"
                    onClick={() => {
                      setLanguage('ar');
                      onNotify?.('تم التحويل إلى اللغة العربية (RTL)');
                    }}
                    className={`px-3 py-1.5 rounded-lg text-xs font-bold transition-colors cursor-pointer ${
                      language === 'ar'
                        ? 'text-white shadow-xs'
                        : 'text-slate-700 dark:text-slate-300 hover:bg-white/60 dark:hover:bg-slate-700/60'
                    }`}
                    style={language === 'ar' ? { backgroundColor: appearance.accentColor } : undefined}
                  >
                    العربية (RTL)
                  </button>
                  <button
                    type="button"
                    data-testid="settings-language-en-btn"
                    onClick={() => {
                      setLanguage('en');
                      onNotify?.('Switched interface language to English (LTR)');
                    }}
                    className={`px-3 py-1.5 rounded-lg text-xs font-bold transition-colors cursor-pointer ${
                      language === 'en'
                        ? 'text-white shadow-xs'
                        : 'text-slate-700 dark:text-slate-300 hover:bg-white/60 dark:hover:bg-slate-700/60'
                    }`}
                    style={language === 'en' ? { backgroundColor: appearance.accentColor } : undefined}
                  >
                    English (LTR)
                  </button>
                </div>
              </div>

              {/* Theme Presets */}
              <div className="space-y-2.5">
                <h3 className="text-xs font-bold text-slate-700 dark:text-slate-200 flex items-center gap-1.5">
                  <Sparkles className="w-3.5 h-3.5" style={{ color: appearance.accentColor }} />
                  <span>{isEn ? 'Theme Presets' : 'الثيمات الجاهزة'}</span>
                </h3>
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2.5">
                  {THEME_PRESETS.map((preset) => {
                    const isSelected = appearance.preset === preset.id;
                    return (
                      <button
                        key={preset.id}
                        type="button"
                        data-testid={`appearance-preset-${preset.id}`}
                        onClick={() => {
                          onSelectPreset(preset.id);
                          onNotify?.(isEn ? `Activated "${preset.label}"` : `تم تفعيل ثيم "${preset.label}"`);
                        }}
                        className={`text-start rounded-xl border p-3 transition-all cursor-pointer ${
                          isSelected
                            ? 'ring-2 ring-offset-1 ring-offset-transparent bg-white/75 dark:bg-slate-900/80'
                            : 'glass-subtle hover:border-slate-400/60 dark:hover:border-white/25'
                        }`}
                        style={
                          isSelected
                            ? { borderColor: preset.defaultAccent, boxShadow: `0 0 0 1px ${preset.defaultAccent}` }
                            : undefined
                        }
                      >
                        <div className="flex items-center justify-between gap-2 mb-1.5">
                          <div className="flex items-center gap-1">
                            {preset.previewSwatches.map((hex, i) => (
                              <span
                                key={i}
                                className="w-3.5 h-3.5 rounded-full border border-white/40"
                                style={{ backgroundColor: hex }}
                              />
                            ))}
                          </div>
                          {isSelected && <Check className="w-4 h-4 text-emerald-500 shrink-0" />}
                        </div>
                        <div className="text-xs font-bold text-slate-900 dark:text-white">{preset.label}</div>
                        <div className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5 line-clamp-2">
                          {preset.description}
                        </div>
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* Primary Accent Color */}
              <div className="space-y-2.5">
                <div className="flex items-center justify-between gap-2">
                  <h3 className="text-xs font-bold text-slate-700 dark:text-slate-200">
                    {isEn ? 'Primary Accent Color' : 'اللون الأساسي (الأزرار والتركيز والأيقونة)'}
                  </h3>
                  <label className="inline-flex items-center gap-2 text-[11px] font-mono-num text-slate-600 dark:text-slate-300 cursor-pointer">
                    <span>{isEn ? 'Custom' : 'لون مخصص'}</span>
                    <input
                      type="color"
                      data-testid="appearance-custom-color-input"
                      value={appearance.accentColor}
                      onChange={(e) => onUpdateAppearance({ accentColor: e.target.value })}
                      className="w-7 h-7 rounded-lg border border-slate-300 dark:border-white/20 bg-transparent cursor-pointer"
                    />
                  </label>
                </div>
                <div className="grid grid-cols-4 sm:grid-cols-8 gap-2">
                  {ACCENT_SWATCHES.map((swatch) => {
                    const selected = appearance.accentColor.toLowerCase() === swatch.color.toLowerCase();
                    return (
                      <button
                        key={swatch.color}
                        type="button"
                        data-testid={`appearance-accent-${swatch.color.replace('#', '')}`}
                        onClick={() => {
                          onUpdateAppearance({ accentColor: swatch.color });
                          onNotify?.(isEn ? `Selected accent ${swatch.color}` : `تم اختيار اللون: ${swatch.label}`);
                        }}
                        className={`flex flex-col items-center justify-center gap-1 rounded-xl border p-2 min-h-[54px] transition-all cursor-pointer ${
                          selected
                            ? 'bg-white/85 dark:bg-slate-800/90 border-slate-900 dark:border-white scale-[1.03]'
                            : 'glass-subtle hover:opacity-90'
                        }`}
                      >
                        <span
                          className="w-5 h-5 rounded-full border border-white/60 shadow-xs flex items-center justify-center"
                          style={{ backgroundColor: swatch.color }}
                        >
                          {selected && <Check className="w-3 h-3 text-white" />}
                        </span>
                        <span className="text-[10px] font-semibold truncate max-w-full">{swatch.label}</span>
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* Glassmorphism Intensity */}
              <div className="space-y-2.5">
                <h3 className="text-xs font-bold text-slate-700 dark:text-slate-200">
                  {isEn ? 'Glassmorphism Intensity' : 'درجة الشفافية الزجاجية (Glassmorphism)'}
                </h3>
                <div className="grid grid-cols-3 gap-2.5">
                  {GLASS_LEVELS.map((level) => {
                    const selected = appearance.glassIntensity === level.id;
                    return (
                      <button
                        key={level.id}
                        type="button"
                        data-testid={`appearance-glass-${level.id}`}
                        onClick={() => {
                          onUpdateAppearance({ glassIntensity: level.id });
                          onNotify?.(isEn ? `Glass: ${level.labelEn}` : `تم ضبط الزجاجية: ${level.labelAr}`);
                        }}
                        className={`rounded-xl border p-2.5 text-start transition-all cursor-pointer ${
                          selected
                            ? 'bg-white/85 dark:bg-slate-800/90'
                            : 'glass-subtle hover:border-slate-400/60'
                        }`}
                        style={selected ? { borderColor: appearance.accentColor, boxShadow: `0 0 0 1px ${appearance.accentColor}` } : undefined}
                      >
                        <div className="text-xs font-bold">{isEn ? level.labelEn : level.labelAr}</div>
                        <div className="text-[10px] text-slate-500 dark:text-slate-400 mt-0.5">
                          {isEn ? level.descEn : level.descAr}
                        </div>
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* Low-Spec / Lite Mode Toggle */}
              <div className="glass-subtle rounded-2xl p-4 flex items-center justify-between gap-4 border border-slate-200/70 dark:border-white/10">
                <div>
                  <h3 className="text-xs font-bold text-slate-900 dark:text-white">
                    {isEn ? 'Low-Spec / Lite Device Mode' : 'وضع الأجهزة الضعيفة (Lite / Low-Spec Mode)'}
                  </h3>
                  <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">
                    {isEn
                      ? 'Reduces heavy blur and idle animations while keeping the interactive companion crisp and visible.'
                      : 'تخفيف المؤثرات الثقيلة والضبابية مع ضمان ثبات الأداء وبقاء الشخصية التفاعلية ظاهرة بوضوح.'}
                  </p>
                </div>
                <button
                  type="button"
                  role="switch"
                  aria-checked={appearance.lowSpecMode}
                  data-testid="appearance-low-spec-toggle"
                  onClick={() => {
                    const next = !appearance.lowSpecMode;
                    onUpdateAppearance({ lowSpecMode: next });
                    onNotify?.(
                      isEn
                        ? next
                          ? 'Low-Spec mode enabled'
                          : 'Low-Spec mode disabled'
                        : next
                        ? 'تم تفعيل وضع الأجهزة الضعيفة (Lite Mode)'
                        : 'تم إيقاف وضع الأجهزة الضعيفة'
                    );
                  }}
                  className={`relative inline-flex h-6 w-11 shrink-0 cursor-pointer rounded-full border-2 border-transparent transition-colors duration-200 ease-in-out focus:outline-none ${
                    appearance.lowSpecMode ? 'bg-emerald-600' : 'bg-slate-300 dark:bg-slate-700'
                  }`}
                >
                  <span
                    className={`pointer-events-none inline-block h-5 w-5 transform rounded-full bg-white shadow-lg ring-0 transition duration-200 ease-in-out ${
                      appearance.lowSpecMode
                        ? isRtl
                          ? '-translate-x-5'
                          : 'translate-x-5'
                        : 'translate-x-0'
                    }`}
                  />
                </button>
              </div>

              {/* Brand App Icon Picker */}
              <div className="space-y-2.5">
                <h3 className="text-xs font-bold text-slate-700 dark:text-slate-200">
                  {isEn ? 'System Brand Icon' : 'أيقونة وشعار النظام (الشريط العلوي والتبويب)'}
                </h3>
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
                  {BRAND_ICON_OPTIONS.map((opt) => {
                    const selected = appearance.brandIcon === opt.id;
                    return (
                      <button
                        key={opt.id}
                        type="button"
                        data-testid={`appearance-icon-${opt.id}`}
                        onClick={() => {
                          onUpdateAppearance({ brandIcon: opt.id as BrandIconId });
                          onNotify?.(isEn ? `Updated icon: ${opt.label}` : `تم تغيير أيقونة التطبيق إلى: ${opt.label}`);
                        }}
                        className={`flex items-center gap-2.5 rounded-xl border p-2.5 min-h-[48px] transition-all cursor-pointer ${
                          selected
                            ? 'bg-white/85 dark:bg-slate-800/90'
                            : 'glass-subtle hover:border-slate-400/60'
                        }`}
                        style={selected ? { borderColor: appearance.accentColor, boxShadow: `0 0 0 1px ${appearance.accentColor}` } : undefined}
                      >
                        <BrandLogoIcon iconId={opt.id} accentColor={appearance.accentColor} size="sm" />
                        <span className="text-xs font-semibold truncate">{opt.label}</span>
                      </button>
                    );
                  })}
                </div>
              </div>
            </>
          ) : activeSectionTab === 'companion' ? (
            <div className="space-y-4 text-xs" data-testid="companion-settings-panel">
              <CompanionSettingsSection
                language={language}
                isDark={isDarkMode}
                accentColor={appearance.accentColor}
                lowSpecMode={appearance.lowSpecMode}
                onToggleLowSpec={(next) => {
                  onUpdateAppearance({ lowSpecMode: next });
                  onNotify?.(next ? 'تم تفعيل وضع الأجهزة الضعيفة (Lite Mode)' : 'تم إيقاف وضع الأجهزة الضعيفة');
                }}
                onNotify={onNotify}
              />
            </div>
          ) : (
            <div className="space-y-3.5 text-xs" data-testid="settings-tools-panel">
              <div className="rounded-2xl glass-subtle p-3.5 border border-slate-200/70 dark:border-white/10">
                <h3 className="text-xs font-bold text-slate-900 dark:text-white">
                  {isEn ? 'System Tools, Backups & Security' : 'إعدادات النظام والنسخ الاحتياطي والأمان'}
                </h3>
                <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">
                  {isEn
                    ? 'All operational tools are organized here so the main workspace remains clean and focused.'
                    : 'تم جمع أدوات التنبيهات والنسخ والتكاملات وحماية البيانات هنا لتبقى الواجهة الرئيسية نظيفة ومركّزة.'}
                </p>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                {onOpenAlertsBackupSettings && (
                  <button
                    type="button"
                    data-testid="settings-modal-open-alerts-backup-btn"
                    onClick={() => {
                      onClose();
                      onOpenAlertsBackupSettings();
                    }}
                    className="rounded-2xl glass-subtle border border-slate-200/80 dark:border-white/15 p-4 text-start hover:border-sky-400 dark:hover:border-sky-500 transition-colors cursor-pointer flex items-start gap-3"
                  >
                    <div className="p-2.5 rounded-xl bg-sky-500/12 text-sky-600 dark:text-sky-300 shrink-0">
                      <Bell className="w-4 h-4" />
                    </div>
                    <div className="min-w-0">
                      <div className="font-bold text-slate-900 dark:text-white">
                        {isEn ? 'Alerts & Backup Settings' : 'إعدادات التنبيهات والنسخ'}
                      </div>
                      <div className="text-[11px] text-slate-500 dark:text-slate-400 mt-1">
                        {isEn
                          ? 'Delay thresholds, OneDrive / SQLite backups, email & browser alerts'
                          : 'سقف التأخير، النسخ الاحتياطي السحابي وSQLite، وإشعارات النظام والبريد'}
                      </div>
                    </div>
                  </button>
                )}

                {onOpenComposio && (
                  <button
                    type="button"
                    data-testid="settings-modal-open-composio-btn"
                    onClick={() => {
                      onClose();
                      onOpenComposio();
                    }}
                    className="rounded-2xl glass-subtle border border-sky-300/60 dark:border-sky-800/60 p-4 text-start hover:border-sky-400 transition-colors cursor-pointer flex items-start gap-3"
                  >
                    <div className="p-2.5 rounded-xl bg-sky-500/15 text-sky-700 dark:text-sky-300 shrink-0">
                      <PlugZap className="w-4 h-4" />
                    </div>
                    <div className="min-w-0">
                      <div className="font-bold text-slate-900 dark:text-white">
                        {isEn ? 'Composio Integrations' : 'تكاملات Composio'}
                      </div>
                      <div className="text-[11px] text-slate-500 dark:text-slate-400 mt-1">
                        {isEn
                          ? 'Connect external workspaces, sheets, messaging & automated tools'
                          : 'ربط التطبيقات الخارجية وجداول البيانات وأدوات الأتمتة'}
                      </div>
                    </div>
                  </button>
                )}

                {onOpenDataProtection && (
                  <div className="rounded-2xl glass-subtle border border-slate-200/80 dark:border-white/15 p-4 flex flex-col justify-between gap-3">
                    <button
                      type="button"
                      data-testid="settings-modal-open-data-lock-btn"
                      onClick={() => {
                        onClose();
                        onOpenDataProtection();
                      }}
                      className="text-start flex items-start gap-3 cursor-pointer"
                    >
                      <div
                        className={`p-2.5 rounded-xl shrink-0 ${
                          isAppLockEnabled
                            ? 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300'
                            : 'bg-amber-500/12 text-amber-700 dark:text-amber-300'
                        }`}
                      >
                        <ShieldCheck className="w-4 h-4" />
                      </div>
                      <div className="min-w-0">
                        <div className="font-bold text-slate-900 dark:text-white">
                          {isAppLockEnabled
                            ? isEn
                              ? 'Data Encrypted & Locked'
                              : 'البيانات مشفّرة (حماية البيانات)'
                            : isEn
                            ? 'Data Protection'
                            : 'حماية البيانات'}
                        </div>
                        <div className="text-[11px] text-slate-500 dark:text-slate-400 mt-1">
                          {isEn
                            ? 'AES-256-GCM local encryption passcode & emergency wipe controls'
                            : 'تشفير محلي للبيانات برمز قفل AES-256-GCM والتحكم في القفل الفوري'}
                        </div>
                      </div>
                    </button>

                    {isAppLockEnabled && onLockAppNow && (
                      <button
                        type="button"
                        data-testid="settings-modal-lock-now-btn"
                        onClick={() => {
                          onClose();
                          onLockAppNow();
                        }}
                        className="w-full inline-flex items-center justify-center gap-1.5 rounded-xl border border-amber-400/60 bg-amber-500/15 px-3 py-1.5 text-[11px] font-bold text-amber-800 dark:text-amber-200 hover:bg-amber-500/25 cursor-pointer"
                      >
                        <Lock className="w-3.5 h-3.5" />
                        <span>{isEn ? 'Lock App Now' : 'قفل البرنامج فوراً'}</span>
                      </button>
                    )}
                  </div>
                )}

                {onOpenActivityLog && (
                  <button
                    type="button"
                    data-testid="settings-modal-open-activity-log-btn"
                    onClick={() => {
                      onClose();
                      onOpenActivityLog();
                    }}
                    className="rounded-2xl glass-subtle border border-slate-200/80 dark:border-white/15 p-4 text-start hover:border-emerald-400 transition-colors cursor-pointer flex items-start gap-3"
                  >
                    <div className="p-2.5 rounded-xl bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 shrink-0">
                      <History className="w-4 h-4" />
                    </div>
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center justify-between gap-2">
                        <span className="font-bold text-slate-900 dark:text-white">
                          {isEn ? 'Activity Log' : 'سجل النشاطات'}
                        </span>
                        {activityLogsCount > 0 && (
                          <span className="font-mono-num text-[10px] font-bold px-1.5 py-0.5 rounded-md bg-emerald-500/15 text-emerald-700 dark:text-emerald-300">
                            {activityLogsCount}
                          </span>
                        )}
                      </div>
                      <div className="text-[11px] text-slate-500 dark:text-slate-400 mt-1">
                        {isEn
                          ? 'Audit trail of additions, edits, exports, and sync operations'
                          : 'سجل التعديلات والعمليات السابقة لتتبع الأخطاء والمراجعة'}
                      </div>
                    </div>
                  </button>
                )}
              </div>
            </div>
          )}
        </div>

        {/* Footer */}
        <div className="flex items-center justify-end px-4 sm:px-6 py-3.5 border-t border-slate-200/70 dark:border-white/10">
          <button
            type="button"
            onClick={onClose}
            className="accent-btn rounded-xl px-5 py-2 min-h-[40px] text-xs font-bold text-white shadow-sm cursor-pointer"
          >
            {isEn ? 'Apply & Close' : 'اعتماد وإغلاق'}
          </button>
        </div>
      </div>
    </div>
  );
};
