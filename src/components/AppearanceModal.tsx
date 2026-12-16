import React, { useEffect, useState } from 'react';
import {
  Bell,
  Check,
  History,
  Languages,
  Lock,
  MousePointer2,
  Moon,
  Palette,
  PlugZap,
  RotateCcw,
  Settings,
  ShieldCheck,
  SlidersHorizontal,
  Sparkles,
  Sun,
  Wrench,
  X,
} from 'lucide-react';
import {
  ACCENT_SWATCHES,
  BRAND_ICON_OPTIONS,
  STAT_CARD_PALETTES,
  THEME_PRESETS,
  getLastAutoLowSpecEvaluation,
  type AppearancePreferences,
  type BrandIconId,
  type GlassIntensity,
  type StatCardPaletteId,
  type ThemePresetId,
} from '../utils/appearance';
import {
  collectDeviceCapabilitySnapshot,
  evaluateDeviceCapabilities,
  type DeviceCapabilityEvaluation,
} from '../utils/deviceCapabilities';
import {
  CUSTOM_CURSOR_OPTIONS,
  isCustomCursorSupportedRuntime,
  type CustomCursorStyle,
} from '../utils/cursor';
import { BrandLogoIcon } from './BrandLogoIcon';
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
    ? 'Settings: Appearance, Language & Tools'
    : 'الإعدادات: المظهر واللغة والأدوات';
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

export type SettingsModalTabId = 'appearance' | 'tools';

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
  onOpenProgramCustomizer?: () => void;
  onOpenExcelStyle?: () => void;
  onOpenExcelSubsection?: (sub: 'templates' | 'style' | 'editor' | 'analytics') => void;
  onOpenComposio?: () => void;
  onOpenDataProtection?: () => void;
  onLockAppNow?: () => void;
  onOpenActivityLog?: () => void;
  onOpenDashboardLogin?: () => void;
  isDashboardOwnerVerified?: boolean;
  dashboardOwnerEmail?: string;
  isAppLockEnabled?: boolean;
  activityLogsCount?: number;
  autoLowSpecEvaluation?: DeviceCapabilityEvaluation | null;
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
  onOpenProgramCustomizer,
  onOpenExcelStyle,
  onOpenExcelSubsection,
  onOpenComposio,
  onOpenDataProtection,
  onLockAppNow,
  onOpenActivityLog,
  onOpenDashboardLogin,
  isDashboardOwnerVerified = false,
  dashboardOwnerEmail = '',
  isAppLockEnabled = false,
  activityLogsCount = 0,
  autoLowSpecEvaluation: controlledAutoLowSpecEval = null,
}) => {
  const { language, setLanguage, isRtl } = useLanguage();
  const isEn = language === 'en';
  const hasToolsSection = Boolean(
    onOpenAlertsBackupSettings ||
      onOpenProgramCustomizer ||
      onOpenComposio ||
      (isAppLockEnabled && onOpenDataProtection) ||
      onOpenActivityLog ||
      onOpenDashboardLogin
  );
  const [activeSectionTab, setActiveSectionTab] = useState<SettingsModalTabId>(initialTab);

  useEffect(() => {
    if (isOpen) {
      setActiveSectionTab(initialTab);
    }
  }, [isOpen, initialTab]);

  const [autoCapabilityNotice, setAutoCapabilityNotice] = useState<DeviceCapabilityEvaluation>(
    () =>
      controlledAutoLowSpecEval ||
      getLastAutoLowSpecEvaluation() ||
      evaluateDeviceCapabilities(collectDeviceCapabilitySnapshot())
  );

  useEffect(() => {
    if (controlledAutoLowSpecEval) {
      setAutoCapabilityNotice(controlledAutoLowSpecEval);
    } else if (isOpen) {
      setAutoCapabilityNotice(
        getLastAutoLowSpecEvaluation() ||
          evaluateDeviceCapabilities(collectDeviceCapabilitySnapshot())
      );
    }
  }, [isOpen, controlledAutoLowSpecEval]);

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
                  ? 'System Settings: Appearance & Tools'
                  : 'إعدادات النظام: المظهر والأدوات'}
              </h2>
              <p className="text-[11px] text-slate-500 dark:text-slate-400 truncate">
                {isEn
                  ? 'Applied immediately across workspace and Owner Dashboard'
                  : 'يُطبق فوراً على البرنامج ولوحة المالك واللغة'}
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
            hasToolsSection ? 'grid-cols-2' : 'grid-cols-1'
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
                        ? 'Switches labels and RTL/LTR layout immediately'
                        : 'يبدّل الواجهة والاتجاه (RTL / LTR) فوراً'}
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
                          onNotify?.(
                            isEn ? `Activated "${preset.labelEn}"` : `تم تفعيل ثيم "${preset.label}"`
                          );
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
                        <div className="text-xs font-bold text-slate-900 dark:text-white">
                          {isEn ? preset.labelEn : preset.label}
                        </div>
                        <div className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5 line-clamp-2">
                          {isEn ? preset.descriptionEn : preset.description}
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
                          onNotify?.(
                            isEn ? `Selected accent ${swatch.labelEn}` : `تم اختيار اللون: ${swatch.label}`
                          );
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
                        <span className="text-[10px] font-semibold truncate max-w-full">
                          {isEn ? swatch.labelEn : swatch.label}
                        </span>
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* Prominent Reports Stat Cards Color Palette */}
              <div className="space-y-2.5" data-testid="stat-card-palette-section">
                <div className="flex items-center justify-between gap-2">
                  <h3 className="text-xs font-bold text-slate-700 dark:text-slate-200">
                    {isEn
                      ? 'Top Reports Stat Cards Palette'
                      : 'ألوان بطاقات الإحصائيات البارزة في أعلى لوحة البلاغات'}
                  </h3>
                  <span className="text-[10px] font-semibold text-slate-500 dark:text-slate-400">
                    {isEn ? 'Live workspace KPI strip' : 'تتغير فوراً أعلى الجدول'}
                  </span>
                </div>
                <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
                  {STAT_CARD_PALETTES.map((pal) => {
                    const selected = (appearance.statCardPalette || 'default') === pal.id;
                    return (
                      <button
                        key={pal.id}
                        type="button"
                        data-testid={`appearance-stat-palette-${pal.id}`}
                        onClick={() => {
                          onUpdateAppearance({ statCardPalette: pal.id as StatCardPaletteId });
                          onNotify?.(
                            isEn
                              ? `Stat cards color: ${pal.labelEn}`
                              : `تم تغيير ألوان بطاقات الإحصائيات إلى: ${pal.labelAr}`
                          );
                        }}
                        className={`flex items-center justify-between gap-2 rounded-xl border px-3 py-2 text-start transition-all cursor-pointer ${
                          selected
                            ? 'bg-white/85 dark:bg-slate-800/90 ring-1'
                            : 'glass-subtle hover:border-slate-400/60'
                        }`}
                        style={
                          selected
                            ? {
                                borderColor: appearance.accentColor,
                                boxShadow: `0 0 0 1px ${appearance.accentColor}`,
                              }
                            : undefined
                        }
                      >
                        <div className="min-w-0">
                          <div className="text-xs font-bold truncate text-slate-900 dark:text-white">
                            {isEn ? pal.labelEn : pal.labelAr}
                          </div>
                          <div className="flex items-center gap-1 mt-1">
                            {pal.swatches.map((hex, idx) => (
                              <span
                                key={idx}
                                className="w-3 h-3 rounded-full border border-white/50"
                                style={{ backgroundColor: hex }}
                              />
                            ))}
                          </div>
                        </div>
                        {selected && <Check className="w-3.5 h-3.5 text-emerald-500 shrink-0" />}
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

              {/* Low-Spec / Auto Low-Spec Device Mode Toggle */}
              <div className="glass-subtle rounded-2xl p-4 space-y-2.5 border border-slate-200/70 dark:border-white/10">
                <div className="flex items-center justify-between gap-4">
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      <h3 className="text-xs font-bold text-slate-900 dark:text-white">
                        {isEn ? 'Low-Spec / Lite Device Mode' : 'وضع الأجهزة الضعيفة (Lite / Low-Spec Mode)'}
                      </h3>
                      {appearance.lowSpecMode && appearance.lowSpecModeSource === 'auto' && (
                        <span className="rounded-md bg-amber-500/15 px-2 py-0.5 text-[10px] font-bold text-amber-700 dark:text-amber-300">
                          {isEn ? 'Auto-Activated' : 'مُفعّل تلقائياً'}
                        </span>
                      )}
                    </div>
                    <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">
                      {isEn
                        ? 'Reduces heavy blur and idle animations for smoother performance.'
                        : 'تخفيف المؤثرات الثقيلة والضبابية مع ضمان ثبات الأداء.'}
                    </p>
                  </div>
                  <button
                    type="button"
                    role="switch"
                    aria-checked={appearance.lowSpecMode}
                    data-testid="appearance-low-spec-toggle"
                    onClick={() => {
                      const next = !appearance.lowSpecMode;
                      onUpdateAppearance({ lowSpecMode: next, lowSpecModeSource: 'manual' });
                      onNotify?.(
                        isEn
                          ? next
                            ? 'Low-Spec mode enabled manually'
                            : 'Low-Spec mode disabled manually'
                          : next
                          ? 'تم تفعيل وضع الأجهزة الضعيفة يدوياً'
                          : 'تم إيقاف وضع الأجهزة الضعيفة يدوياً'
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

                {/* Clear Auto Low-Spec Detection Notification & Manual Re-Check */}
                <div
                  data-testid="auto-low-spec-notice"
                  className={`flex flex-wrap items-center justify-between gap-2 rounded-xl px-3 py-2 text-[11px] border ${
                    appearance.lowSpecMode && appearance.lowSpecModeSource === 'auto'
                      ? 'bg-amber-500/10 border-amber-400/40 text-amber-800 dark:text-amber-200'
                      : 'bg-white/50 dark:bg-slate-900/40 border-slate-200/60 dark:border-white/10 text-slate-600 dark:text-slate-300'
                  }`}
                >
                  <span className="flex-1 min-w-[200px]">
                    {appearance.lowSpecModeSource === 'manual'
                      ? isEn
                        ? 'Manual setting active — you can switch anytime or re-run auto-detection.'
                        : 'الوضع مضبوط يدوياً — يمكنك التبديل في أي وقت أو إعادة الفحص التلقائي لإمكانيات الجهاز.'
                      : isEn
                      ? autoCapabilityNotice.summaryEn
                      : autoCapabilityNotice.summaryAr}
                  </span>
                  <button
                    type="button"
                    data-testid="recheck-auto-low-spec-btn"
                    onClick={() => {
                      const freshEval = evaluateDeviceCapabilities(
                        collectDeviceCapabilitySnapshot()
                      );
                      setAutoCapabilityNotice(freshEval);
                      onUpdateAppearance({
                        lowSpecMode: freshEval.isLowSpec,
                        lowSpecModeSource: 'auto',
                      });
                      onNotify?.(isEn ? freshEval.summaryEn : freshEval.summaryAr);
                    }}
                    className="rounded-lg border border-slate-300/80 dark:border-white/15 bg-white/80 dark:bg-slate-800/80 px-2.5 py-1 text-[10px] font-bold hover:opacity-90 cursor-pointer shrink-0"
                  >
                    {isEn ? 'Auto-Detect Device' : 'فحص إمكانيات الجهاز تلقائياً'}
                  </button>
                </div>
              </div>

              {/* Official Locked Brand Emblem (cannot be replaced or altered) */}
              <div
                data-testid="locked-brand-logo-section"
                className="rounded-2xl glass-subtle p-3.5 border border-sky-400/35 flex items-center justify-between gap-3"
              >
                <div className="flex items-center gap-3 min-w-0">
                  <BrandLogoIcon iconId="shield" size="md" />
                  <div className="min-w-0">
                    <div className="text-xs font-bold text-slate-900 dark:text-white flex items-center gap-1.5">
                      <span>{isEn ? 'Official «Follow-Up System» Emblem' : 'الشعار الرسمي المعتمد — «نظام المتابعة»'}</span>
                    </div>
                    <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">
                      {isEn
                        ? 'Permanently locked Blue Shield logo for consistent brand identity across all screens & updates.'
                        : 'تم تثبيت شعار الدرع الأزرق الأصلي ومنع تغييره أو استبداله حفاظاً على هوية النظام.'}
                    </p>
                  </div>
                </div>
                <span className="inline-flex items-center gap-1 rounded-lg bg-sky-500/15 border border-sky-500/35 px-2.5 py-1 text-[10px] font-bold text-sky-700 dark:text-sky-300 shrink-0">
                  <Lock className="w-3 h-3" aria-hidden="true" />
                  <span>{isEn ? 'Locked' : 'مثبّت رسمياً'}</span>
                </span>
              </div>

              {/* Dedicated Cursor Settings Panel (Desktop Browsers/Apps Only; Ignored on Touch/Android) */}
              <div
                className="rounded-2xl glass-subtle p-4 space-y-3 border border-slate-200/70 dark:border-white/10"
                data-testid="cursor-settings-panel"
              >
                <div
                  className="flex flex-wrap items-center justify-between gap-2.5"
                  data-testid="appearance-cursor-section"
                >
                  <div className="min-w-0">
                    <h3 className="text-xs font-bold text-slate-900 dark:text-white flex items-center gap-1.5">
                      <MousePointer2 className="w-4 h-4 shrink-0" style={{ color: appearance.accentColor }} />
                      <span>
                        {isEn ? 'Cursor Settings (Desktop Only)' : 'إعدادات مؤشر الماوس (Cursor Settings — سطح المكتب فقط)'}
                      </span>
                    </h3>
                    <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">
                      {isCustomCursorSupportedRuntime()
                        ? isEn
                          ? 'Active on desktop mouse environments · Automatically ignored on touch devices'
                          : 'يعمل حصرياً عبر CSS على متصفحات وأجهزة سطح المكتب · مُتجاهَل تماماً على شاشات اللمس'
                        : isEn
                        ? 'Ignored automatically on touch / Android screens'
                        : 'مُتجاهَل تلقائياً على شاشات اللمس والأندرويد'}
                    </p>
                  </div>

                  {/* Custom Cursor ON/OFF Switch */}
                  <div className="flex items-center gap-2 shrink-0">
                    <span className="text-[11px] font-bold text-slate-700 dark:text-slate-200">
                      {appearance.cursorEnabled
                        ? isEn
                          ? 'Enabled'
                          : 'مُفعّل'
                        : isEn
                        ? 'Disabled'
                        : 'متوقف'}
                    </span>
                    <button
                      type="button"
                      role="switch"
                      aria-checked={appearance.cursorEnabled}
                      data-testid="cursor-enabled-toggle"
                      onClick={() => {
                        const nextEnabled = !appearance.cursorEnabled;
                        const nextStyle =
                          nextEnabled && appearance.cursorStyle === 'system'
                            ? 'ethereal-orb'
                            : appearance.cursorStyle;
                        onUpdateAppearance({
                          cursorEnabled: nextEnabled,
                          cursorStyle: nextStyle,
                        });
                        onNotify?.(
                          isEn
                            ? nextEnabled
                              ? 'Custom desktop cursor enabled'
                              : 'Switched back to standard system cursor'
                            : nextEnabled
                            ? 'تم تفعيل مؤشر الماوس المخصص لسطح المكتب'
                            : 'تم إيقاف المؤشر المخصص والعودة لمؤشر النظام'
                        );
                      }}
                      className={`relative inline-flex h-6 w-11 shrink-0 cursor-pointer rounded-full border-2 border-transparent transition-colors duration-200 ease-in-out focus:outline-none ${
                        appearance.cursorEnabled ? 'bg-emerald-600' : 'bg-slate-300 dark:bg-slate-700'
                      }`}
                    >
                      <span
                        className={`pointer-events-none inline-block h-5 w-5 transform rounded-full bg-white shadow-lg ring-0 transition duration-200 ease-in-out ${
                          appearance.cursorEnabled
                            ? isRtl
                              ? '-translate-x-5'
                              : 'translate-x-5'
                            : 'translate-x-0'
                        }`}
                      />
                    </button>
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2.5">
                  {CUSTOM_CURSOR_OPTIONS.map((opt) => {
                    const selected =
                      opt.id === 'system'
                        ? !appearance.cursorEnabled || appearance.cursorStyle === 'system'
                        : appearance.cursorEnabled && appearance.cursorStyle === opt.id;
                    return (
                      <button
                        key={opt.id}
                        type="button"
                        data-testid={`appearance-cursor-${opt.id}`}
                        onClick={() => {
                          onUpdateAppearance({
                            cursorStyle: opt.id as CustomCursorStyle,
                            cursorEnabled: opt.id !== 'system',
                          });
                          onNotify?.(
                            isEn
                              ? `Cursor style updated: ${opt.labelEn}`
                              : `تم اختيار شكل المؤشر: ${opt.labelAr}`
                          );
                        }}
                        className={`flex items-start gap-2.5 rounded-xl border p-2.5 min-h-[56px] text-start transition-all cursor-pointer ${
                          selected
                            ? 'bg-white/85 dark:bg-slate-800/90'
                            : 'glass-subtle hover:border-slate-400/60'
                        }`}
                        style={
                          selected
                            ? { borderColor: appearance.accentColor, boxShadow: `0 0 0 1px ${appearance.accentColor}` }
                            : undefined
                        }
                      >
                        <span
                          className="w-7 h-7 rounded-lg flex items-center justify-center shrink-0 border border-slate-200/70 dark:border-white/15 bg-slate-900/5 dark:bg-white/5"
                          aria-hidden="true"
                        >
                          {opt.id === 'system' ? (
                            <MousePointer2 className="w-3.5 h-3.5 text-slate-500" />
                          ) : opt.id === 'precision-dot' ? (
                            <span className="w-2.5 h-2.5 rounded-full ring-2 ring-blue-400/60 bg-blue-600" />
                          ) : opt.id === 'soft-ring' ? (
                            <span className="w-4 h-4 rounded-full border-2 border-emerald-500 bg-emerald-500/15" />
                          ) : opt.id === 'wameed-mini' ? (
                            <span className="w-3.5 h-4 rounded-b-full rounded-tr-full rotate-[-25deg] bg-sky-100 border-2 border-sky-500" />
                          ) : (
                            <span className="w-3.5 h-3.5 rounded-full bg-sky-500 ring-2 ring-sky-300/60" />
                          )}
                        </span>
                        <div className="min-w-0 flex-1">
                          <div className="text-xs font-bold text-slate-900 dark:text-white truncate">
                            {isEn ? opt.labelEn : opt.labelAr}
                          </div>
                          <div className="text-[10px] text-slate-500 dark:text-slate-400 line-clamp-2 mt-0.5">
                            {isEn ? opt.descEn : opt.descAr}
                          </div>
                        </div>
                      </button>
                    );
                  })}
                </div>
              </div>
            </>
          ) : (
            <div className="space-y-3.5 text-xs" data-testid="settings-tools-panel">
              <div className="rounded-2xl glass-subtle p-3.5 border border-slate-200/70 dark:border-white/10">
                <h3 className="text-xs font-bold text-slate-900 dark:text-white">
                  {isEn ? 'System Tools, Backups & Security' : 'إعدادات النظام والنسخ الاحتياطي والأمان'}
                </h3>
                <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">
                  {isEn
                    ? 'All operational tools are organized here so the main workspace remains clean and focused.'
                    : 'تم جمع أدوات النسخ والتكاملات هنا لتبقى الواجهة الرئيسية نظيفة ومركّزة. تنسيق Excel في تبويبه الخاص.'}
                </p>
              </div>

              <div data-testid="settings-templates-excel-group" className="flex flex-col gap-3">
                {onOpenProgramCustomizer && (
                  <button
                    type="button"
                    data-testid="settings-modal-program-customizer-btn"
                    onClick={() => {
                      onClose();
                      onOpenProgramCustomizer();
                    }}
                    className="w-full rounded-2xl glass-subtle border border-violet-400/50 dark:border-violet-700/60 p-4 text-start hover:border-violet-500 transition-colors cursor-pointer flex items-start gap-3"
                  >
                    <div className="p-2.5 rounded-xl bg-violet-500/15 text-violet-700 dark:text-violet-300 shrink-0">
                      <SlidersHorizontal className="w-4 h-4" />
                    </div>
                    <div className="min-w-0">
                      <div className="font-bold text-slate-900 dark:text-white">
                        {isEn
                          ? 'Program Name, Domain & Template'
                          : 'تخصيص اسم البرنامج والمجال والقالب'}
                      </div>
                      <div className="text-[11px] text-slate-500 dark:text-slate-400 mt-1">
                        {isEn
                          ? 'Rename program, pick domain presets, smart-import Excel/JSON/described templates, or create from scratch'
                          : 'تغيير اسم البرنامج والمجال، استيراد القالب الذكي (Excel/JSON/نص موصوف)، أو إنشاء قالب جديد من الصفر'}
                      </div>
                    </div>
                  </button>
                )}

              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">

                {onOpenDashboardLogin && (
                  <button
                    type="button"
                    data-testid="settings-modal-dashboard-login-btn"
                    data-dashboard-authenticated={String(isDashboardOwnerVerified)}
                    onClick={() => {
                      onClose();
                      onOpenDashboardLogin();
                    }}
                    className={`rounded-2xl glass-subtle border p-4 text-start transition-colors cursor-pointer flex items-start gap-3 ${
                      isDashboardOwnerVerified
                        ? 'border-emerald-400/60 hover:border-emerald-500'
                        : 'border-sky-300/60 dark:border-sky-800/60 hover:border-sky-400'
                    }`}
                  >
                    <div
                      className={`p-2.5 rounded-xl shrink-0 ${
                        isDashboardOwnerVerified
                          ? 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300'
                          : 'bg-sky-500/15 text-sky-700 dark:text-sky-300'
                      }`}
                    >
                      <ShieldCheck className="w-4 h-4" />
                    </div>
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center justify-between gap-2">
                        <span className="font-bold text-slate-900 dark:text-white">
                          {isDashboardOwnerVerified
                            ? isEn
                              ? 'Open Owner Dashboard'
                              : 'فتح لوحة تحكم المالك (الداش بورد)'
                            : isEn
                            ? 'Dashboard Login'
                            : 'تسجيل الدخول للداش بورد'}
                        </span>
                        <span
                          className={`text-[10px] font-bold px-1.5 py-0.5 rounded-md ${
                            isDashboardOwnerVerified
                              ? 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300'
                              : 'bg-slate-200/80 dark:bg-slate-800 text-slate-600 dark:text-slate-300'
                          }`}
                        >
                          {isDashboardOwnerVerified
                            ? isEn
                              ? 'Verified'
                              : 'موثّق'
                            : isEn
                            ? 'Admin'
                            : 'المالك'}
                        </span>
                      </div>
                      <div className="text-[11px] text-slate-500 dark:text-slate-400 mt-1">
                        {isDashboardOwnerVerified && dashboardOwnerEmail
                          ? isEn
                            ? `Signed in as ${dashboardOwnerEmail}`
                            : `تم التحقق: ${dashboardOwnerEmail}`
                          : isEn
                          ? 'Access Owner Dashboard (users, telemetry, templates & permissions)'
                          : 'إدارة المستخدمين والقوالب وسجل المزامنة والنسخ الاحتياطية'}
                      </div>
                    </div>
                  </button>
                )}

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
                        {isEn ? 'Backup & System Settings' : 'إعدادات النسخ الاحتياطي والنظام'}
                      </div>
                      <div className="text-[11px] text-slate-500 dark:text-slate-400 mt-1">
                        {isEn
                          ? 'Automatic backups and system options; the fixed 15-minute delay reason stays in report registration'
                          : 'النسخ الاحتياطي التلقائي وخيارات النظام؛ سبب تأخير 15 دقيقة ثابت داخل تسجيل البلاغ'}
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

                {onOpenDataProtection && isAppLockEnabled && (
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
