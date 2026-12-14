import React, { useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import {
  FileSpreadsheet,
  X,
  RotateCcw,
  Check,
  Palette,
  Share2,
  Sparkles,
  Layers,
  ChevronLeft,
  ChevronRight,
} from 'lucide-react';
import {
  EXCEL_STYLE_PRESETS,
  resolveEffectiveExcelHeaderColor,
  type ExcelTableStyleConfig,
} from '../utils/excelStyleConfig';
import { useLanguage } from '../utils/i18n';
import { ACCENT_SWATCHES } from '../utils/appearance';
import { publishUiTemplate } from '../utils/templatesClient';
import type { CustomColumn } from '../utils/reportLogic';
import type { AnalyticsPanelConfigItem } from '../utils/analyticsConfig';
import { getCycleTemplateTargetId } from '../utils/templateWorkspaceConfig';

interface ExcelStyleCustomizerModalProps {
  isOpen: boolean;
  config: ExcelTableStyleConfig;
  activeAccentColor: string;
  programName: string;
  domainName?: string;
  templateTitle?: string;
  columnTitles: Record<string, string>;
  customColumns: CustomColumn[];
  analyticsPanels: AnalyticsPanelConfigItem[];
  appliedTemplates?: Array<{ id: string; name: string }>;
  selectedTargetTemplateId?: string;
  onSelectTargetTemplateId?: (id: string) => void;
  onUpdateProgramName?: (name: string) => void;
  onUpdateDomainName?: (domain: string) => void;
  onUpdateTemplateTitle?: (title: string) => void;
  onChange: (next: ExcelTableStyleConfig) => void;
  onReset: () => void;
  onClose: () => void;
}

export const ExcelStyleCustomizerModal: React.FC<ExcelStyleCustomizerModalProps> = ({
  isOpen,
  config,
  activeAccentColor,
  programName,
  domainName,
  templateTitle,
  columnTitles,
  customColumns,
  analyticsPanels,
  appliedTemplates = [],
  selectedTargetTemplateId: controlledTargetId,
  onSelectTargetTemplateId,
  onUpdateProgramName,
  onUpdateDomainName,
  onUpdateTemplateTitle,
  onChange,
  onReset,
  onClose,
}) => {
  const { language, isRtl } = useLanguage();
  const isEn = language === 'en';

  const [internalTargetTemplateId, setInternalTargetTemplateId] = useState<string>('main_workspace');
  const selectedTargetTemplateId = controlledTargetId ?? internalTargetTemplateId;
  const handleSelectTarget = (nextId: string) => {
    setInternalTargetTemplateId(nextId);
    onSelectTargetTemplateId?.(nextId);
  };
  const switcherTargets = [
    {
      id: 'main_workspace',
      label: isEn ? 'Main Workspace (Reports Board)' : 'لوحة البلاغات (القالب الافتراضي)',
    },
    ...appliedTemplates.map((t) => ({ id: t.id, label: t.name })),
  ];
  const activeSwitcherIdx = Math.max(
    0,
    switcherTargets.findIndex((t) => t.id === selectedTargetTemplateId)
  );
  const [shareOpen, setShareOpen] = useState(false);
  const [tplName, setTplName] = useState('');
  const [tplDesc, setTplDesc] = useState('');
  const [tplBusy, setTplBusy] = useState(false);
  const [tplFeedback, setTplFeedback] = useState<{
    type: 'success' | 'error';
    text: string;
  } | null>(null);

  const effectiveHeaderColor = resolveEffectiveExcelHeaderColor(
    config,
    activeAccentColor
  );

  const handlePublishTemplate = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!tplName.trim() || tplBusy) return;
    setTplBusy(true);
    setTplFeedback(null);
    const outcome = await publishUiTemplate({
      name: tplName.trim(),
      description: tplDesc.trim(),
      category: 'excel_style',
      programName,
      columnTitles,
      customColumns,
      excelStyle: config,
      analyticsLayout: { panels: analyticsPanels },
    });
    setTplBusy(false);
    if (outcome.ok) {
      setTplFeedback({
        type: 'success',
        text: isEn
          ? 'Template saved and shared with the Dashboard!'
          : 'تم حفظ القالب ومشاركته بنجاح دون أي تداخل مع القوالب الأخرى!',
      });
      setTplName('');
      setTplDesc('');
    } else {
      setTplFeedback({
        type: 'error',
        text:
          outcome.error ||
          (isEn ? 'Could not save template.' : 'تعذر حفظ القالب حالياً.'),
      });
    }
  };

  return (
    <AnimatePresence>
      {isOpen && (
        <motion.div
          key="excel-style-customizer-overlay"
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          transition={{ duration: 0.18 }}
          dir={isRtl ? 'rtl' : 'ltr'}
          role="dialog"
          aria-modal="true"
          data-testid="excel-style-customizer-modal"
          className="fixed inset-0 z-[70] flex items-center justify-center bg-slate-950/60 backdrop-blur-xs p-3 sm:p-4"
        >
          <motion.div
            initial={{ opacity: 0, scale: 0.95, y: 12 }}
            animate={{ opacity: 1, scale: 1, y: 0 }}
            exit={{ opacity: 0, scale: 0.96, y: 8 }}
            className="w-full max-w-2xl max-h-[90vh] overflow-y-auto rounded-2xl glass-surface border border-white/20 dark:border-white/10 shadow-2xl"
          >
            {/* Header */}
            <div className="sticky top-0 z-10 px-5 py-4 glass-surface border-b border-slate-200/60 dark:border-slate-700/60 flex items-center justify-between gap-3">
              <div className="flex items-center gap-3">
                <div className="w-10 h-10 rounded-xl accent-btn flex items-center justify-center text-white shadow-sm shrink-0">
                  <FileSpreadsheet className="w-5 h-5" />
                </div>
                <div>
                  <h2 className="text-base font-bold text-slate-900 dark:text-slate-100">
                    {isEn
                      ? 'Excel Format & Table Style'
                      : 'تنسيق الإكسيل وشكل الجدول (مع عزل القوالب)'}
                  </h2>
                  <p className="text-xs text-slate-500 dark:text-slate-400">
                    {isEn
                      ? 'Customize exported .xlsx layout per isolated template without mixing'
                      : 'خصص وتبيّن تنسيق القالب المحدد بحرية كاملة دون أي دمج أو خلط بين القوالب'}
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={onClose}
                aria-label={isEn ? 'Close' : 'إغلاق'}
                className="p-2 rounded-xl text-slate-500 hover:text-slate-900 dark:text-slate-400 dark:hover:text-white glass-subtle"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="p-5 space-y-5">
              {/* Rectangular Template Switcher (Isolated Editing per Template) */}
              <div
                data-testid="excel-style-template-switcher-rect"
                className="rounded-2xl p-4 border-2 border-sky-500/35 bg-sky-50/70 dark:bg-sky-950/30 space-y-2.5"
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2 text-xs font-bold text-slate-900 dark:text-slate-100">
                    <Layers className="w-4 h-4 text-sky-500 shrink-0" />
                    <span>
                      {isEn
                        ? `Flip & Edit Templates (${switcherTargets.length}):`
                        : `مستطيل التقليب والتعديل بين القوالب (${switcherTargets.length}):`}
                    </span>
                  </div>

                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      data-testid="excel-style-prev-btn"
                      disabled={switcherTargets.length <= 1}
                      onClick={() =>
                        handleSelectTarget(
                          getCycleTemplateTargetId(
                            switcherTargets,
                            selectedTargetTemplateId,
                            'prev'
                          )
                        )
                      }
                      className="inline-flex items-center gap-1 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-2.5 py-1 text-[11px] font-bold text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-700 disabled:opacity-45 cursor-pointer"
                    >
                      <ChevronRight className="w-3.5 h-3.5" />
                      <span>{isEn ? 'Prev' : 'السابق'}</span>
                    </button>

                    <span className="font-mono-num text-[11px] font-bold px-2 text-[#1E3A5F] dark:text-sky-300">
                      {activeSwitcherIdx + 1} / {switcherTargets.length}
                    </span>

                    <button
                      type="button"
                      data-testid="excel-style-next-btn"
                      disabled={switcherTargets.length <= 1}
                      onClick={() =>
                        handleSelectTarget(
                          getCycleTemplateTargetId(
                            switcherTargets,
                            selectedTargetTemplateId,
                            'next'
                          )
                        )
                      }
                      className="inline-flex items-center gap-1 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-2.5 py-1 text-[11px] font-bold text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-700 disabled:opacity-45 cursor-pointer"
                    >
                      <span>{isEn ? 'Next' : 'التالي'}</span>
                      <ChevronLeft className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>

                <div className="flex items-center gap-2 overflow-x-auto pb-1 no-scrollbar">
                  {switcherTargets.map((target) => {
                    const isSelected = target.id === switcherTargets[activeSwitcherIdx]?.id;
                    return (
                      <button
                        key={target.id}
                        type="button"
                        data-testid={`excel-style-target-${target.id}`}
                        onClick={() => handleSelectTarget(target.id)}
                        className={`shrink-0 rounded-xl border px-3.5 py-2 text-xs font-bold transition-all cursor-pointer whitespace-nowrap ${
                          isSelected
                            ? 'border-[#1E3A5F] bg-[#1E3A5F] text-white shadow-sm'
                            : 'border-slate-300/80 dark:border-slate-700 bg-white/90 dark:bg-slate-900/90 text-slate-800 dark:text-slate-200 hover:border-sky-400'
                        }`}
                      >
                        {target.label}
                      </button>
                    );
                  })}
                </div>

                <p className="text-[11px] text-slate-600 dark:text-slate-400">
                  {isEn
                    ? 'Changes apply only to the highlighted template above without mixing.'
                    : 'كل تعديل يُحفظ في القالب المحدد أعلاه بشكل مستقل دون المساس بلوحة البلاغات أو القوالب الأخرى.'}
                </p>
              </div>

              {/* Presets */}
              <div>
                <h3 className="text-xs font-bold uppercase tracking-wider text-slate-600 dark:text-slate-300 mb-2.5">
                  {isEn ? 'Ready Table Presets' : 'الأنماط الجاهزة لجدول الإكسيل'}
                </h3>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                  {EXCEL_STYLE_PRESETS.map((preset) => {
                    const active = config.presetId === preset.id;
                    return (
                      <button
                        key={preset.id}
                        type="button"
                        data-testid={`excel-preset-${preset.id}`}
                        onClick={() =>
                          onChange({
                            ...preset.config,
                            syncHeaderWithTheme: config.syncHeaderWithTheme,
                          })
                        }
                        className={`text-start rounded-xl p-3 border transition-all ${
                          active
                            ? 'border-sky-500 bg-sky-500/10 dark:bg-sky-500/15 ring-1 ring-sky-500/40'
                            : 'glass-subtle border-slate-200/70 dark:border-slate-700/60 hover:border-slate-400'
                        }`}
                      >
                        <div className="flex items-center justify-between gap-2">
                          <span className="text-xs font-bold text-slate-900 dark:text-slate-100">
                            {isEn ? preset.labelEn : preset.labelAr}
                          </span>
                          <span
                            className="w-4 h-4 rounded-full border border-white/40 shrink-0 flex items-center justify-center"
                            style={{ backgroundColor: preset.config.headerColor }}
                          >
                            {active && <Check className="w-2.5 h-2.5 text-white" />}
                          </span>
                        </div>
                        <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-1">
                          {isEn ? preset.descriptionEn : preset.descriptionAr}
                        </p>
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* Header Color & Theme Sync */}
              <div className="glass-subtle rounded-xl p-4 space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2 text-xs font-bold text-slate-800 dark:text-slate-200">
                    <Palette className="w-4 h-4 text-sky-500" />
                    <span>
                      {isEn ? 'Table Header Color' : 'لون ترويسة الجدول في الإكسيل'}
                    </span>
                  </div>
                  <label className="inline-flex items-center gap-2 text-xs font-semibold text-slate-700 dark:text-slate-300 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={config.syncHeaderWithTheme}
                      onChange={(e) =>
                        onChange({
                          ...config,
                          syncHeaderWithTheme: e.target.checked,
                        })
                      }
                      className="rounded border-slate-400"
                    />
                    <span>
                      {isEn ? 'Sync with active theme color' : 'مزامنة مع لون الثيم النشط'}
                    </span>
                  </label>
                </div>

                {!config.syncHeaderWithTheme && (
                  <div className="flex flex-wrap items-center gap-2 pt-1">
                    {ACCENT_SWATCHES.map((sw) => (
                      <button
                        key={sw.color}
                        type="button"
                        title={sw.label}
                        onClick={() => onChange({ ...config, headerColor: sw.color })}
                        className={`w-7 h-7 rounded-lg border-2 transition-transform ${
                          config.headerColor.toLowerCase() === sw.color.toLowerCase()
                            ? 'scale-110 border-white ring-2 ring-sky-400 ring-offset-2 ring-offset-white dark:ring-offset-slate-900'
                            : 'border-slate-300/60 dark:border-white/30 hover:scale-105'
                        }`}
                        style={{ backgroundColor: sw.color }}
                      />
                    ))}
                    <input
                      type="color"
                      aria-label={isEn ? 'Pick header color' : 'اختر لوناً مخصصاً'}
                      value={config.headerColor}
                      onChange={(e) =>
                        onChange({ ...config, headerColor: e.target.value })
                      }
                      className="w-8 h-8 rounded-lg cursor-pointer bg-transparent border-0"
                    />
                  </div>
                )}
              </div>

              {/* Behavior Switches */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 text-xs">
                {[
                  {
                    key: 'showGridlines' as const,
                    ar: 'إظهار حدود الشبكة للخلايا',
                    en: 'Show cell gridlines & borders',
                  },
                  {
                    key: 'zebraStriping' as const,
                    ar: 'تظليل الصفوف المتناوبة (Zebra)',
                    en: 'Alternating row shading',
                  },
                  {
                    key: 'freezeHeader' as const,
                    ar: 'تجميد صف الترويسة عند التمرير',
                    en: 'Freeze top header row',
                  },
                  {
                    key: 'autoColumnWidth' as const,
                    ar: 'توسيع عرض الأعمدة تلقائياً',
                    en: 'Auto-fit column widths',
                  },
                  {
                    key: 'includeSummaryRow' as const,
                    ar: 'إضافة صف الإجمالي والمتوسط بالأسفل',
                    en: 'Append Summary & Totals row',
                  },
                ].map((opt) => (
                  <label
                    key={opt.key}
                    className="flex items-center justify-between gap-2 glass-subtle rounded-xl px-3.5 py-2.5 cursor-pointer"
                  >
                    <span className="font-semibold text-slate-800 dark:text-slate-200">
                      {isEn ? opt.en : opt.ar}
                    </span>
                    <input
                      type="checkbox"
                      checked={Boolean(config[opt.key])}
                      onChange={(e) =>
                        onChange({ ...config, [opt.key]: e.target.checked })
                      }
                      className="w-4 h-4 accent-sky-600 rounded"
                    />
                  </label>
                ))}
              </div>

              {/* Live Mini Preview */}
              <div className="space-y-1.5">
                <div className="text-[11px] font-bold text-slate-600 dark:text-slate-300">
                  {isEn ? 'Live Export Preview:' : 'معاينة فورية لشكل الجدول في Excel:'}
                </div>
                <div className="rounded-xl overflow-hidden border border-slate-300 dark:border-slate-600/80 bg-white text-slate-900 shadow-md text-[11px]">
                  <table className="w-full border-collapse">
                    <thead>
                      <tr style={{ backgroundColor: effectiveHeaderColor, color: '#ffffff' }}>
                        <th className="py-2 px-2 text-center font-bold">#</th>
                        <th className="py-2 px-2 text-center font-bold">
                          {columnTitles['المقاول'] || (isEn ? 'Entity' : 'المقاول')}
                        </th>
                        <th className="py-2 px-2 text-center font-bold">
                          {columnTitles['أمر العمل \\ العملية'] ||
                            (isEn ? 'Order #' : 'أمر العمل')}
                        </th>
                        <th className="py-2 px-2 text-center font-bold">
                          {isEn ? 'Delay' : 'الإسناد'}
                        </th>
                      </tr>
                    </thead>
                    <tbody>
                      {[1, 2, 3].map((rowIdx) => (
                        <tr
                          key={rowIdx}
                          style={{
                            backgroundColor:
                              config.zebraStriping && rowIdx % 2 === 0
                                ? '#F8FAFC'
                                : '#FFFFFF',
                            borderBottom: config.showGridlines
                              ? '1px solid #CBD5E1'
                              : '1px solid #F1F5F9',
                          }}
                        >
                          <td className="py-1.5 px-2 text-center font-mono-num">{rowIdx}</td>
                          <td className="py-1.5 px-2 text-center">
                            {isEn ? `Contractor ${rowIdx}` : `مقاول ${rowIdx}`}
                          </td>
                          <td className="py-1.5 px-2 text-center font-mono-num">
                            WO-20{rowIdx}4
                          </td>
                          <td className="py-1.5 px-2 text-center font-mono-num">
                            {rowIdx * 4}m
                          </td>
                        </tr>
                      ))}
                      {config.includeSummaryRow && (
                        <tr
                          style={{
                            backgroundColor: '#E2E8F0',
                            color: effectiveHeaderColor,
                            borderTop: `2px solid ${effectiveHeaderColor}`,
                          }}
                          className="font-bold"
                        >
                          <td className="py-1.5 px-2 text-center">
                            {isEn ? 'Total' : 'الإجمالي'}
                          </td>
                          <td className="py-1.5 px-2 text-center">
                            {isEn ? '3 records' : '3 سجل'}
                          </td>
                          <td className="py-1.5 px-2 text-center" />
                          <td className="py-1.5 px-2 text-center font-mono-num">
                            {isEn ? 'Avg: 8m' : 'متوسط: 8 د'}
                          </td>
                        </tr>
                      )}
                    </tbody>
                  </table>
                </div>
              </div>

              {/* Save as Shared System Template */}
              <div className="glass-subtle rounded-xl p-3.5 space-y-3">
                <button
                  type="button"
                  onClick={() => setShareOpen((v) => !v)}
                  className="w-full flex items-center justify-between text-xs font-bold text-slate-800 dark:text-slate-100"
                >
                  <span className="inline-flex items-center gap-2">
                    <Share2 className="w-4 h-4 text-emerald-500" />
                    <span>
                      {isEn
                        ? 'Save & Share Current Design as System Template'
                        : 'حفظ ومشاركة هذا التنسيق كقالب نظام مشترك'}
                    </span>
                  </span>
                  <span className="text-[11px] text-sky-500">
                    {shareOpen ? (isEn ? 'Hide' : 'إغلاق') : isEn ? 'Open' : 'فتح'}
                  </span>
                </button>

                {shareOpen && (
                  <form onSubmit={handlePublishTemplate} className="space-y-2.5 pt-2 border-t border-slate-200/60 dark:border-slate-700/60">
                    <p className="text-[11px] text-slate-500 dark:text-slate-400 flex items-center gap-1.5">
                      <Sparkles className="w-3.5 h-3.5 text-amber-500 shrink-0" />
                      <span>
                        {isEn
                          ? 'Only table layout and column labels are shared for this template.'
                          : 'يتم حفظ وتخصيص قالب التنسيق لهذا القالب المحدد حصراً دون خلط مع باقي القوالب.'}
                      </span>
                    </p>
                    <input
                      type="text"
                      required
                      value={tplName}
                      onChange={(e) => setTplName(e.target.value)}
                      placeholder={
                        isEn ? 'Template name...' : 'اسم القالب (مثال: تنسيق تقارير الضخ الرسمي)...'
                      }
                      className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2 text-xs"
                    />
                    <input
                      type="text"
                      value={tplDesc}
                      onChange={(e) => setTplDesc(e.target.value)}
                      placeholder={
                        isEn ? 'Short description (optional)...' : 'وصف مختصر للقالب (اختياري)...'
                      }
                      className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2 text-xs"
                    />
                    {tplFeedback && (
                      <div
                        className={`text-xs font-semibold px-3 py-2 rounded-lg ${
                          tplFeedback.type === 'success'
                            ? 'bg-emerald-500/15 text-emerald-600 dark:text-emerald-300'
                            : 'bg-red-500/15 text-red-600 dark:text-red-300'
                        }`}
                      >
                        {tplFeedback.text}
                      </div>
                    )}
                    <button
                      type="submit"
                      disabled={tplBusy || !tplName.trim()}
                      className="accent-btn inline-flex items-center gap-2 px-4 py-2 rounded-lg text-xs font-bold text-white disabled:opacity-50"
                    >
                      <Share2 className="w-3.5 h-3.5" />
                      <span>
                        {tplBusy
                          ? isEn
                            ? 'Publishing...'
                            : 'جاري الحفظ...'
                          : isEn
                          ? 'Save & Share Template'
                          : 'حفظ ومشاركة القالب'}
                      </span>
                    </button>
                  </form>
                )}
              </div>

              {/* Footer */}
              <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-slate-200/60 dark:border-slate-700/60">
                <button
                  type="button"
                  onClick={onReset}
                  className="inline-flex items-center gap-1.5 rounded-xl border border-slate-300 dark:border-slate-600 px-3.5 py-2 text-xs font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800/80 whitespace-nowrap"
                >
                  <RotateCcw className="w-3.5 h-3.5" />
                  <span>{isEn ? 'Reset Default Style' : 'استعادة التنسيق الافتراضي'}</span>
                </button>
                <button
                  type="button"
                  onClick={onClose}
                  className="accent-btn rounded-xl px-5 py-2 text-xs font-bold text-white whitespace-nowrap"
                >
                  {isEn ? 'Done' : 'حفظ وتطبيق'}
                </button>
              </div>
            </div>
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  );
};
