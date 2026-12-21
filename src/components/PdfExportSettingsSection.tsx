import React, { useEffect, useMemo, useState } from 'react';
import { FileText, RotateCcw } from 'lucide-react';
import {
  DEFAULT_PDF_EXPORT_CONFIG,
  PDF_EXPORT_CONFIG_EVENT,
  PDF_MARGIN_MAX_MM,
  PDF_MARGIN_MIN_MM,
  PDF_MARGIN_PRESETS,
  clampPdfMarginMm,
  formatPdfMarginSummary,
  isDefaultPdfExportConfig,
  loadPdfExportConfig,
  normalizePdfExportConfig,
  persistPdfExportConfig,
  type PdfExportConfig,
  type PdfHeaderTextAlign,
  type PdfPageOrientation,
  type PdfPaperSizeId,
} from '../utils/pdfExportConfig';

export interface PdfExportSettingsSectionProps {
  isEn?: boolean;
  value?: PdfExportConfig;
  onChange?: (next: PdfExportConfig) => void;
  programName?: string;
}

const inputCls =
  'w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-2.5 py-1.5 text-xs text-slate-800 dark:text-slate-100';
const labelCls = 'block text-[11px] font-bold text-slate-600 dark:text-slate-300';

/**
 * Dedicated configuration section for default PDF export margins, paper layout,
 * headers, and footers — persisted locally and synced live across PrintPdfReport
 * and standalone HTML/PDF summaries.
 */
export const PdfExportSettingsSection: React.FC<PdfExportSettingsSectionProps> = ({
  isEn = false,
  value,
  onChange,
  programName,
}) => {
  const [internalConfig, setInternalConfig] = useState<PdfExportConfig>(() =>
    loadPdfExportConfig()
  );

  const config = value ?? internalConfig;

  useEffect(() => {
    if (value) return;
    const handleSync = (ev: Event) => {
      const detail = (ev as CustomEvent<PdfExportConfig>).detail;
      setInternalConfig(detail ? normalizePdfExportConfig(detail) : loadPdfExportConfig());
    };
    window.addEventListener(PDF_EXPORT_CONFIG_EVENT, handleSync);
    return () => window.removeEventListener(PDF_EXPORT_CONFIG_EVENT, handleSync);
  }, [value]);

  const update = (next: PdfExportConfig) => {
    const saved = persistPdfExportConfig(next);
    if (!value) setInternalConfig(saved);
    onChange?.(saved);
  };

  const setField = <K extends keyof PdfExportConfig>(key: K, fieldVal: PdfExportConfig[K]) => {
    update({ ...config, [key]: fieldVal });
  };

  const isDefault = useMemo(() => isDefaultPdfExportConfig(config), [config]);

  const activePresetId = useMemo(() => {
    return (
      PDF_MARGIN_PRESETS.find(
        (p) =>
          p.margins.marginTopMm === config.marginTopMm &&
          p.margins.marginRightMm === config.marginRightMm &&
          p.margins.marginBottomMm === config.marginBottomMm &&
          p.margins.marginLeftMm === config.marginLeftMm
      )?.id ?? null
    );
  }, [config]);

  const marginSummary = useMemo(() => formatPdfMarginSummary(config), [config]);

  // Scale 0..40mm into visual padding percentages for the mini page preview
  const previewPadStyle: React.CSSProperties = {
    paddingTop: `${Math.min(28, Math.max(4, config.marginTopMm * 0.7))}%`,
    paddingRight: `${Math.min(28, Math.max(4, config.marginRightMm * 0.7))}%`,
    paddingBottom: `${Math.min(28, Math.max(4, config.marginBottomMm * 0.7))}%`,
    paddingLeft: `${Math.min(28, Math.max(4, config.marginLeftMm * 0.7))}%`,
  };

  const headerAlignCls =
    config.headerTextAlign === 'center'
      ? 'text-center'
      : config.headerTextAlign === 'end'
        ? 'text-end'
        : 'text-start';

  const displayProgram = programName?.trim() || (isEn ? 'Operations System' : 'نظام المتابعة');
  const previewTitle =
    config.headerTitle ||
    (isEn ? 'Monthly Operations Report' : 'تقرير متابعة البلاغات الميدانية');
  const previewSubtitle =
    config.headerSubtitle ||
    (isEn ? 'Scope summary & delay overview' : 'ملخص النطاق ومتوسط زمن الإسناد');

  return (
    <section
      data-testid="pdf-export-settings-section"
      dir={isEn ? 'ltr' : 'rtl'}
      className="rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50/70 dark:bg-slate-800/40 p-4 space-y-4"
    >
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div className="flex items-start gap-2.5">
          <div className="mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-[#1E3A5F]/15 text-[#1E3A5F] dark:bg-sky-500/15 dark:text-sky-300">
            <FileText className="h-4 w-4" aria-hidden="true" />
          </div>
          <div>
            <h3 className="text-xs sm:text-sm font-bold text-slate-900 dark:text-slate-100">
              {isEn
                ? 'Default PDF Export Margins & Headers'
                : 'إعدادات تصدير PDF الافتراضية (الهوامش والترويسة)'}
            </h3>
            <p className="text-[11px] text-slate-500 dark:text-slate-400">
              {isEn
                ? 'Applies automatically to Print / Save as PDF previews and downloadable summary sheets.'
                : 'تُطبَّق تلقائياً عند الطباعة أو الحفظ كـ PDF وفي تقارير الملخص القابلة للتنزيل.'}
            </p>
          </div>
        </div>
        <button
          type="button"
          data-testid="pdf-config-reset-btn"
          disabled={isDefault}
          onClick={() => update({ ...DEFAULT_PDF_EXPORT_CONFIG })}
          className="inline-flex items-center gap-1 rounded-lg border border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-900 px-2.5 py-1.5 text-[11px] font-bold text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 disabled:opacity-45 cursor-pointer"
        >
          <RotateCcw className="h-3 w-3" aria-hidden="true" />
          <span>{isEn ? 'Reset PDF defaults' : 'استعادة افتراضي PDF'}</span>
        </button>
      </div>

      {/* Margin presets */}
      <div className="flex flex-wrap items-center gap-2">
        <span className="text-[11px] font-bold text-slate-600 dark:text-slate-300">
          {isEn ? 'Margin presets:' : 'قوالب الهوامش:'}
        </span>
        {PDF_MARGIN_PRESETS.map((preset) => {
          const active = activePresetId === preset.id;
          return (
            <button
              key={preset.id}
              type="button"
              data-testid={`pdf-margin-preset-${preset.id}`}
              onClick={() => update({ ...config, ...preset.margins })}
              className={`rounded-lg border px-2.5 py-1 text-[11px] font-bold transition-colors cursor-pointer ${
                active
                  ? 'border-sky-500 bg-sky-600 text-white'
                  : 'border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-200 hover:border-sky-400'
              }`}
            >
              {isEn ? preset.labelEn : preset.labelAr}
            </button>
          );
        })}
        <span
          data-testid="pdf-margin-summary"
          className="ms-auto text-[10.5px] font-mono text-slate-500 dark:text-slate-400"
          dir="ltr"
        >
          {marginSummary}
        </span>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
        {/* Controls (2 cols on desktop) */}
        <div className="lg:col-span-2 space-y-3">
          {/* Page & Margins */}
          <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
            <label className="space-y-1">
              <span className={labelCls}>{isEn ? 'Paper size' : 'حجم الورقة'}</span>
              <select
                data-testid="pdf-config-paper-size"
                className={inputCls}
                value={config.paperSize}
                onChange={(e) => setField('paperSize', e.target.value as PdfPaperSizeId)}
              >
                <option value="A4">A4</option>
                <option value="A3">A3</option>
                <option value="Letter">Letter</option>
              </select>
            </label>
            <label className="space-y-1">
              <span className={labelCls}>{isEn ? 'Orientation' : 'اتجاه الصفحة'}</span>
              <select
                data-testid="pdf-config-orientation"
                className={inputCls}
                value={config.pageOrientation}
                onChange={(e) =>
                  setField('pageOrientation', e.target.value as PdfPageOrientation)
                }
              >
                <option value="landscape">{isEn ? 'Landscape' : 'أفقي'}</option>
                <option value="portrait">{isEn ? 'Portrait' : 'عمودي'}</option>
              </select>
            </label>
            <label className="space-y-1">
              <span className={labelCls}>{isEn ? 'Header alignment' : 'محاذاة الترويسة'}</span>
              <select
                data-testid="pdf-config-header-align"
                className={inputCls}
                value={config.headerTextAlign}
                onChange={(e) =>
                  setField('headerTextAlign', e.target.value as PdfHeaderTextAlign)
                }
              >
                <option value="start">{isEn ? 'Start' : 'بداية السطر'}</option>
                <option value="center">{isEn ? 'Center' : 'وسط'}</option>
                <option value="end">{isEn ? 'End' : 'نهاية السطر'}</option>
              </select>
            </label>
          </div>

          {/* 4-side Margins */}
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
            {(
              [
                ['marginTopMm', isEn ? 'Top (mm)' : 'الهامش العلوي (مم)'],
                ['marginRightMm', isEn ? 'Right (mm)' : 'الهامش الأيمن (مم)'],
                ['marginBottomMm', isEn ? 'Bottom (mm)' : 'الهامش السفلي (مم)'],
                ['marginLeftMm', isEn ? 'Left (mm)' : 'الهامش الأيسر (مم)'],
              ] as const
            ).map(([key, label]) => (
              <label key={key} className="space-y-1">
                <span className={labelCls}>{label}</span>
                <input
                  type="number"
                  data-testid={`pdf-config-${key}`}
                  min={PDF_MARGIN_MIN_MM}
                  max={PDF_MARGIN_MAX_MM}
                  step={0.5}
                  value={config[key]}
                  onChange={(e) =>
                    setField(key, clampPdfMarginMm(e.target.value, config[key]))
                  }
                  className={`${inputCls} font-mono`}
                  dir="ltr"
                />
              </label>
            ))}
          </div>

          {/* Header & Footer text */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <label className="space-y-1">
              <span className={labelCls}>
                {isEn ? 'Default header title' : 'عنوان الترويسة الافتراضي'}
              </span>
              <input
                type="text"
                data-testid="pdf-config-header-title"
                dir="auto"
                value={config.headerTitle}
                onChange={(e) => setField('headerTitle', e.target.value)}
                placeholder={
                  isEn
                    ? 'Leave empty to use report default title'
                    : 'اتركه فارغاً لاستخدام عنوان التقرير التلقائي'
                }
                className={inputCls}
              />
            </label>
            <label className="space-y-1">
              <span className={labelCls}>
                {isEn ? 'Default header subtitle' : 'العنوان الفرعي للترويسة'}
              </span>
              <input
                type="text"
                data-testid="pdf-config-header-subtitle"
                dir="auto"
                value={config.headerSubtitle}
                onChange={(e) => setField('headerSubtitle', e.target.value)}
                placeholder={
                  isEn
                    ? 'e.g. Operations & Maintenance Dept.'
                    : 'مثال: إدارة التشغيل والصيانة'
                }
                className={inputCls}
              />
            </label>
            <label className="space-y-1">
              <span className={labelCls}>
                {isEn ? 'Default footer text' : 'نص تذييل الصفحة الافتراضي'}
              </span>
              <input
                type="text"
                data-testid="pdf-config-footer-text"
                dir="auto"
                value={config.footerText}
                onChange={(e) => setField('footerText', e.target.value)}
                placeholder={
                  isEn ? 'e.g. Internal Operational Report' : 'مثال: تقرير تشغيلي داخلي'
                }
                className={inputCls}
              />
            </label>
            <label className="space-y-1">
              <span className={labelCls}>
                {isEn ? 'Header accent line color' : 'لون خط الترويسة'}
              </span>
              <div className="flex items-center gap-2">
                <input
                  type="color"
                  data-testid="pdf-config-header-border-color"
                  value={config.headerBorderColor}
                  onChange={(e) => setField('headerBorderColor', e.target.value)}
                  className="h-8 w-10 cursor-pointer rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 p-0.5"
                />
                <input
                  type="text"
                  value={config.headerBorderColor}
                  onChange={(e) => setField('headerBorderColor', e.target.value)}
                  className={`${inputCls} font-mono`}
                  dir="ltr"
                  aria-label={isEn ? 'Header border hex color' : 'كود لون خط الترويسة'}
                />
              </div>
            </label>
          </div>

          {/* Toggles */}
          <div className="flex flex-wrap items-center gap-4 pt-1">
            <label className="inline-flex items-center gap-2 text-xs font-semibold text-slate-700 dark:text-slate-200 cursor-pointer">
              <input
                type="checkbox"
                data-testid="pdf-config-show-program-name"
                checked={config.showProgramName}
                onChange={(e) => setField('showProgramName', e.target.checked)}
                className="h-4 w-4 accent-sky-600 rounded"
              />
              <span>
                {isEn ? 'Show program name in header' : 'إظهار اسم البرنامج في الترويسة'}
              </span>
            </label>
            <label className="inline-flex items-center gap-2 text-xs font-semibold text-slate-700 dark:text-slate-200 cursor-pointer">
              <input
                type="checkbox"
                data-testid="pdf-config-show-export-date"
                checked={config.showExportDate}
                onChange={(e) => setField('showExportDate', e.target.checked)}
                className="h-4 w-4 accent-sky-600 rounded"
              />
              <span>
                {isEn ? 'Show export date in header' : 'إظهار تاريخ التصدير في الترويسة'}
              </span>
            </label>
          </div>
        </div>

        {/* Live scaled PDF page preview */}
        <div className="flex flex-col items-center justify-center rounded-xl border border-dashed border-slate-300 dark:border-slate-600 bg-slate-200/60 dark:bg-slate-900/60 p-3">
          <div className="mb-2 text-[10.5px] font-bold text-slate-600 dark:text-slate-300">
            {isEn ? 'Live Page Margin Preview' : 'معاينة حية للهوامش والترويسة'} ({config.paperSize}{' '}
            · {config.pageOrientation === 'landscape' ? (isEn ? 'Landscape' : 'أفقي') : isEn ? 'Portrait' : 'عمودي'})
          </div>
          <div
            data-testid="pdf-config-preview-page"
            className={`relative bg-white text-slate-900 shadow-md border border-slate-300 rounded-xs transition-all ${
              config.pageOrientation === 'landscape' ? 'w-full max-w-[260px] aspect-[297/210]' : 'w-[155px] aspect-[210/297]'
            }`}
          >
            <div
              className="h-full w-full flex flex-col justify-between bg-sky-50/70"
              style={previewPadStyle}
            >
              <div className="flex-1 flex flex-col justify-between bg-white border border-dashed border-sky-300 p-1.5 overflow-hidden">
                {/* Header preview */}
                <div
                  className={`pb-1 mb-1 ${headerAlignCls}`}
                  style={{ borderBottom: `2px solid ${config.headerBorderColor}` }}
                >
                  <div className="flex items-start justify-between gap-1">
                    <div className="flex-1 min-w-0">
                      {config.showProgramName && (
                      <div dir="auto" className="text-[7px] font-bold text-sky-700 truncate">
                          {displayProgram}
                        </div>
                      )}
                      <div
                        dir="auto"
                        className="text-[8.5px] font-bold truncate"
                        style={{ color: config.headerBorderColor }}
                      >
                        {previewTitle}
                      </div>
                      <div dir="auto" className="text-[6.5px] text-slate-500 truncate">
                        {previewSubtitle}
                      </div>
                    </div>
                    {config.showExportDate && (
                      <div className="text-[6.5px] font-mono text-slate-400 shrink-0">
                        20/12/2026
                      </div>
                    )}
                  </div>
                </div>

                {/* Body skeleton */}
                <div className="space-y-1 flex-1">
                  <div className="h-2 rounded-[1px] bg-slate-200/90" />
                  <div className="h-1.5 rounded-[1px] bg-slate-100" />
                  <div className="h-1.5 rounded-[1px] bg-slate-100" />
                  <div className="h-1.5 rounded-[1px] bg-slate-100 w-4/5" />
                </div>

                {/* Footer preview */}
                {config.footerText && (
                  <div dir="auto" className="mt-1 pt-0.5 border-t border-slate-200 text-[6.5px] text-slate-500 truncate text-center">
                    {config.footerText}
                  </div>
                )}
              </div>
            </div>
          </div>
        </div>
      </div>
    </section>
  );
};
