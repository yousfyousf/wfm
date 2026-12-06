import React from 'react';
import { Check, Palette, RotateCcw, Sparkles, Sun, Moon, X } from 'lucide-react';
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
  const { t } = useLanguage();
  return (
    <button
      type="button"
      data-testid={testId}
      data-action="theme-settings"
      onClick={onClick}
      title={t('appearanceBtn')}
      aria-label={t('appearanceBtn')}
      className="glass-subtle inline-flex items-center justify-center gap-1.5 rounded-xl px-2.5 sm:px-3 min-h-[40px] text-xs font-semibold text-slate-800 dark:text-slate-100 hover:opacity-95 transition-all cursor-pointer whitespace-nowrap shrink-0"
    >
      <span
        className="w-3 h-3 rounded-full ring-2 ring-white/70 dark:ring-slate-900/70 shrink-0"
        style={{ backgroundColor: appearance.accentColor }}
        aria-hidden="true"
      />
      <Palette className="w-4 h-4 shrink-0" style={{ color: appearance.accentColor }} aria-hidden="true" />
      {!compact && <span className="hidden 2xl:inline whitespace-nowrap">{t('appearanceBtn')}</span>}
    </button>
  );
};

interface AppearanceModalProps {
  isOpen: boolean;
  appearance: AppearancePreferences;
  isDarkMode: boolean;
  onSelectPreset: (preset: ThemePresetId) => void;
  onUpdateAppearance: (patch: Partial<AppearancePreferences>) => void;
  onToggleLightDark: () => void;
  onReset: () => void;
  onClose: () => void;
  onNotify?: (message: string) => void;
}

const GLASS_LEVELS: Array<{ id: GlassIntensity; label: string; desc: string }> = [
  { id: 'subtle', label: 'ناعم', desc: 'تباين أعلى وشفافية خفيفة' },
  { id: 'balanced', label: 'متوازن', desc: 'تأثير زجاجي قياسي' },
  { id: 'vivid', label: 'زجاجي قوي', desc: 'شفافية وضبابية واضحة' },
];

export const AppearanceModal: React.FC<AppearanceModalProps> = ({
  isOpen,
  appearance,
  isDarkMode,
  onSelectPreset,
  onUpdateAppearance,
  onToggleLightDark,
  onReset,
  onClose,
  onNotify,
}) => {
  const { language } = useLanguage();
  if (!isOpen) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 backdrop-blur-md p-3 sm:p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="appearance-modal-title"
      data-testid="appearance-modal"
    >
      <div className="glass-surface w-full max-w-2xl max-h-[92vh] rounded-2xl flex flex-col overflow-hidden text-slate-900 dark:text-slate-100">
        {/* Header */}
        <div className="flex items-center justify-between gap-3 px-4 sm:px-6 py-4 border-b border-slate-200/70 dark:border-white/10">
          <div className="flex items-center gap-3 min-w-0">
            <BrandLogoIcon iconId={appearance.brandIcon} accentColor={appearance.accentColor} size="md" />
            <div className="min-w-0">
              <h2 id="appearance-modal-title" className="text-sm sm:text-base font-bold truncate">
                تخصيص المظهر والألوان وأيقونة التطبيق
              </h2>
              <p className="text-[11px] text-slate-500 dark:text-slate-400 truncate">
                يُطبق فوراً على البرنامج ولوحة تحكم المالك والأيقونة العلوية
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="إغلاق نافذة المظهر"
            className="p-2 min-w-[40px] min-h-[40px] inline-flex items-center justify-center rounded-xl text-slate-500 hover:text-slate-900 dark:text-slate-400 dark:hover:text-white hover:bg-black/5 dark:hover:bg-white/10 transition-colors"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Body */}
        <div className="flex-1 overflow-y-auto p-4 sm:p-6 space-y-6">
          {/* Quick Dark/Light + Reset Row */}
          <div className="flex flex-wrap items-center justify-between gap-2.5 glass-subtle rounded-xl p-3">
            <div className="flex items-center gap-2 text-xs font-semibold">
              {isDarkMode ? (
                <Moon className="w-4 h-4 text-sky-400" />
              ) : (
                <Sun className="w-4 h-4 text-amber-500" />
              )}
              <span>الوضع الحالي: {isDarkMode ? 'الوضع الداكن الزجاجي' : 'الوضع الفاتح الزجاجي'}</span>
            </div>
            <div className="flex items-center gap-2">
              <button
                type="button"
                data-testid="appearance-quick-toggle-mode"
                onClick={() => {
                  onToggleLightDark();
                  onNotify?.(isDarkMode ? 'تم التحويل إلى الوضع الزجاجي الفاتح' : 'تم التحويل إلى الوضع الزجاجي الداكن');
                }}
                className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300/70 dark:border-white/15 px-3 py-1.5 min-h-[36px] text-xs font-semibold hover:bg-black/5 dark:hover:bg-white/10 transition-colors"
              >
                {isDarkMode ? <Sun className="w-3.5 h-3.5 text-amber-400" /> : <Moon className="w-3.5 h-3.5 text-sky-600" />}
                <span>{isDarkMode ? 'تبديل للفاتح' : 'تبديل للداكن'}</span>
              </button>
              <button
                type="button"
                data-testid="appearance-reset-btn"
                onClick={() => {
                  onReset();
                  onNotify?.('تمت استعادة المظهر الافتراضي');
                }}
                className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300/70 dark:border-white/15 px-3 py-1.5 min-h-[36px] text-xs font-semibold text-slate-600 dark:text-slate-300 hover:bg-black/5 dark:hover:bg-white/10 transition-colors"
              >
                <RotateCcw className="w-3.5 h-3.5" />
                <span>الافتراضي</span>
              </button>
            </div>
          </div>

          {/* Theme Presets */}
          <div className="space-y-2.5">
            <h3 className="text-xs font-bold text-slate-700 dark:text-slate-200 flex items-center gap-1.5">
              <Sparkles className="w-3.5 h-3.5" style={{ color: appearance.accentColor }} />
              <span>الثيمات الجاهزة</span>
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
                      onNotify?.(`تم تفعيل ثيم "${preset.label}"`);
                    }}
                    className={`text-right rounded-xl border p-3 transition-all cursor-pointer ${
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
                اللون الأساسي (الأزرار والتركيز والأيقونة)
              </h3>
              <label className="inline-flex items-center gap-2 text-[11px] font-mono-num text-slate-600 dark:text-slate-300 cursor-pointer">
                <span>لون مخصص</span>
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
                      onNotify?.(`تم اختيار اللون: ${swatch.label}`);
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
              درجة الشفافية الزجاجية (Glassmorphism)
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
                      onNotify?.(`تم ضبط الزجاجية: ${level.label}`);
                    }}
                    className={`rounded-xl border p-2.5 text-right transition-all cursor-pointer ${
                      selected
                        ? 'bg-white/85 dark:bg-slate-800/90'
                        : 'glass-subtle hover:border-slate-400/60'
                    }`}
                    style={selected ? { borderColor: appearance.accentColor, boxShadow: `0 0 0 1px ${appearance.accentColor}` } : undefined}
                  >
                    <div className="text-xs font-bold">{level.label}</div>
                    <div className="text-[10px] text-slate-500 dark:text-slate-400 mt-0.5">{level.desc}</div>
                  </button>
                );
              })}
            </div>
          </div>

          {/* Low-Spec / Lite Mode Toggle */}
          <div className="glass-subtle rounded-2xl p-4 flex items-center justify-between gap-4 border border-slate-200/70 dark:border-white/10">
            <div>
              <h3 className="text-xs font-bold text-slate-900 dark:text-white">
                وضع الأجهزة الضعيفة (Lite / Low-Spec Mode)
              </h3>
              <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">
                تخفيف المؤثرات الثقيلة والضبابية مع ضمان استقرار الأداء وظهور الشخصية التفاعلية بوضوح فائق.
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
                onNotify?.(next ? 'تم تفعيل وضع الأجهزة الضعيفة (Lite Mode)' : 'تم إيقاف وضع الأجهزة الضعيفة');
              }}
              className={`relative inline-flex h-6 w-11 shrink-0 cursor-pointer rounded-full border-2 border-transparent transition-colors duration-200 ease-in-out focus:outline-none ${
                appearance.lowSpecMode ? 'bg-emerald-600' : 'bg-slate-300 dark:bg-slate-700'
              }`}
            >
              <span
                className={`pointer-events-none inline-block h-5 w-5 transform rounded-full bg-white shadow-lg ring-0 transition duration-200 ease-in-out ${
                  appearance.lowSpecMode ? 'translate-x-5' : 'translate-x-0'
                }`}
              />
            </button>
          </div>

          {/* Interactive companion: the single home for editing / hiding / restoring it */}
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

          {/* Brand App Icon Picker */}
          <div className="space-y-2.5">
            <h3 className="text-xs font-bold text-slate-700 dark:text-slate-200">
              أيقونة وشعار النظام (الشريط العلوي والتبويب)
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
                      onNotify?.(`تم تغيير أيقونة التطبيق إلى: ${opt.label}`);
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
        </div>

        {/* Footer */}
        <div className="flex items-center justify-end px-4 sm:px-6 py-3.5 border-t border-slate-200/70 dark:border-white/10">
          <button
            type="button"
            onClick={onClose}
            className="accent-btn rounded-xl px-5 py-2 min-h-[40px] text-xs font-bold text-white shadow-sm cursor-pointer"
          >
            اعتماد وإغلاق
          </button>
        </div>
      </div>
    </div>
  );
};
