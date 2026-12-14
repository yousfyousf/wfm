import React, { useEffect, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import {
  AlertCircle,
  CheckCircle2,
  Download,
  FileSpreadsheet,
  FileUp,
  History,
  Layers,
  RefreshCw,
  RotateCcw,
  Share2,
  ShieldCheck,
  Sparkles,
  X,
} from 'lucide-react';
import {
  DEFAULT_PROGRAM_NAME_AR,
  DEFAULT_PROGRAM_NAME_EN,
  DOMAIN_PRESETS,
} from '../utils/programProfile';
import { useLanguage } from '../utils/i18n';
import {
  fetchPublicTemplates,
  publishUiTemplate,
  recordTemplateTrial,
  type PublicSharedTemplate,
} from '../utils/templatesClient';
import type { CustomColumn } from '../utils/reportLogic';
import type { ExcelTableStyleConfig } from '../utils/excelStyleConfig';
import type { AnalyticsPanelConfigItem } from '../utils/analyticsConfig';
import {
  buildPortableTemplateJson,
  extractTemplateFromSpreadsheetBuffer,
  loadPreviousTemplateSnapshot,
  normalizeAndEnsureTemplateCompatibility,
  parseAndValidateTemplateJson,
  savePreviousTemplateSnapshot,
  toApplicableSharedTemplate,
  type ImportedTemplateSummary,
  type PortableTemplateSchema,
  type TemplateRollbackSnapshot,
} from '../utils/templateSchema';

const EDITABLE_CORE_FIELDS = [
  { key: 'المقاول', ar: 'المقاول / الجهة', en: 'Contractor / Entity' },
  { key: 'نوع البلاغ', ar: 'نوع البلاغ / العملية', en: 'Report / Category Type' },
  { key: 'الموقع', ar: 'الموقع / المحطة', en: 'Location / Site' },
  { key: 'أمر العمل \\ العملية', ar: 'أمر العمل / رقم القراءة', en: 'Work Order / Cycle #' },
  { key: 'مشكلة البلاغ', ar: 'وصف البلاغ / القراءة', en: 'Issue / Reading Details' },
  { key: 'مشكلة الإسناد', ar: 'سبب التأخير / الملاحظات', en: 'Delay / Operational Notes' },
];

interface ProgramCustomizerModalProps {
  isOpen: boolean;
  programName: string;
  columnTitles: Record<string, string>;
  customColumns: CustomColumn[];
  excelStyle: ExcelTableStyleConfig;
  analyticsPanels: AnalyticsPanelConfigItem[];
  onSaveProgramConfig: (next: {
    programName: string;
    columnTitles: Record<string, string>;
  }) => void;
  onApplySharedTemplate: (tpl: PublicSharedTemplate) => void;
  onRestorePreviousTemplate?: (snap: TemplateRollbackSnapshot) => void;
  hasTemplateTabs?: boolean;
  isDefaultWorkspaceHidden?: boolean;
  onToggleDefaultWorkspaceHidden?: (hide: boolean) => void;
  pinnedPrimaryTabId?: string;
  onPinPrimaryTab?: (tabId: string) => void;
  onClose: () => void;
}

export const ProgramCustomizerModal: React.FC<ProgramCustomizerModalProps> = ({
  isOpen,
  programName,
  columnTitles,
  customColumns,
  excelStyle,
  analyticsPanels,
  onSaveProgramConfig,
  onApplySharedTemplate,
  onRestorePreviousTemplate,
  hasTemplateTabs = false,
  isDefaultWorkspaceHidden = false,
  onToggleDefaultWorkspaceHidden,
  pinnedPrimaryTabId = 'workspace',
  onPinPrimaryTab,
  onClose,
}) => {
  const { language, isRtl } = useLanguage();
  const isEn = language === 'en';
  const fileInputRef = useRef<HTMLInputElement>(null);

  const [draftName, setDraftName] = useState(programName);
  const [draftTitles, setDraftTitles] = useState<Record<string, string>>(columnTitles);
  const [publicTemplates, setPublicTemplates] = useState<PublicSharedTemplate[]>([]);
  const [loadingTemplates, setLoadingTemplates] = useState(false);
  const [feedback, setFeedback] = useState<{
    type: 'success' | 'error';
    text: string;
  } | null>(null);
  const [shareBusy, setShareBusy] = useState(false);

  // Portable Import/Export State
  const [isParsingImport, setIsParsingImport] = useState(false);
  const [pendingImport, setPendingImport] = useState<{
    template: PortableTemplateSchema;
    summary: ImportedTemplateSummary;
    fileName: string;
  } | null>(null);
  const [publishAfterImport, setPublishAfterImport] = useState(false);
  const [prevSnapshot, setPrevSnapshot] = useState<TemplateRollbackSnapshot | null>(null);

  useEffect(() => {
    if (!isOpen) return;
    setDraftName(programName);
    setDraftTitles(columnTitles);
    setFeedback(null);
    setPendingImport(null);
    setPublishAfterImport(false);
    setPrevSnapshot(loadPreviousTemplateSnapshot());
    let active = true;
    setLoadingTemplates(true);
    fetchPublicTemplates()
      .then((res) => {
        if (active && res.ok) setPublicTemplates(res.templates);
      })
      .finally(() => {
        if (active) setLoadingTemplates(false);
      });
    return () => {
      active = false;
    };
  }, [isOpen, programName, columnTitles]);

  const snapshotCurrentForRollback = (appliedName: string) => {
    const saved = savePreviousTemplateSnapshot({
      appliedTemplateName: appliedName,
      programName,
      columnTitles: { ...columnTitles },
      customColumns: customColumns.map((c) => ({ ...c })),
      excelStyle: { ...excelStyle },
      analyticsPanels: analyticsPanels.map((p) => ({ ...p })),
    });
    setPrevSnapshot(saved);
  };

  const handleApplyDomainPreset = (presetId: 'complaints' | 'pumping' | 'levels') => {
    const preset = DOMAIN_PRESETS.find((p) => p.id === presetId) || DOMAIN_PRESETS[0];
    const nextName = isEn ? preset.programNameEn : preset.programNameAr;
    const nextTitles = isEn ? { ...preset.columnTitlesEn } : { ...preset.columnTitlesAr };
    setDraftName(nextName);
    setDraftTitles((prev) => ({ ...prev, ...nextTitles }));
    setFeedback({
      type: 'success',
      text: isEn
        ? `Loaded preset "${preset.nameEn}". Click Save to apply without losing records.`
        : `تم تحميل قالب "${preset.nameAr}". اضغط حفظ لتفعيله مع الاحتفاظ بكافة السجلات.`,
    });
  };

  const handleApplyCommunityTemplate = async (tpl: PublicSharedTemplate) => {
    snapshotCurrentForRollback(tpl.name);
    onApplySharedTemplate(tpl);
    setDraftName(tpl.programName);
    setDraftTitles(tpl.columnTitles || {});
    setFeedback({
      type: 'success',
      text: isEn
        ? `Applied template "${tpl.name}"! All your existing reports remain intact.`
        : `تم تطبيق قالب "${tpl.name}" بنجاح! جميع تقاريرك السابقة محفوظة بالكامل.`,
    });
    const res = await recordTemplateTrial(tpl.id);
    if (res.ok && res.template) {
      setPublicTemplates((prev) =>
        prev.map((item) => (item.id === tpl.id ? res.template! : item))
      );
    }
  };

  const handleShareCurrentAsTemplate = async () => {
    if (shareBusy) return;
    setShareBusy(true);
    const nameToSave =
      draftName.trim() ||
      (isEn ? DEFAULT_PROGRAM_NAME_EN : DEFAULT_PROGRAM_NAME_AR);
    const res = await publishUiTemplate({
      name: nameToSave,
      description: isEn
        ? `Custom workspace schema for ${nameToSave}`
        : `قالب مخصص لإعدادات وأعمدة ${nameToSave}`,
      category: 'custom',
      programName: nameToSave,
      columnTitles: draftTitles,
      customColumns,
      excelStyle,
      analyticsLayout: { panels: analyticsPanels },
    });
    setShareBusy(false);
    if (res.ok && res.template) {
      setPublicTemplates((prev) => [res.template!, ...prev]);
      setFeedback({
        type: 'success',
        text: isEn
          ? 'Current program setup saved & shared as a template!'
          : 'تمت مشاركة إعدادات البرنامج والأعمدة كقالب بنجاح!',
      });
    } else {
      setFeedback({
        type: 'error',
        text: res.error || (isEn ? 'Failed to share template.' : 'تعذر مشاركة القالب حالياً.'),
      });
    }
  };

  const handleExportTemplateJson = () => {
    const activeName =
      draftName.trim() ||
      programName.trim() ||
      (isEn ? DEFAULT_PROGRAM_NAME_EN : DEFAULT_PROGRAM_NAME_AR);
    const jsonString = buildPortableTemplateJson({
      name: activeName,
      description: isEn
        ? `Portable template exported from ${activeName}`
        : `قالب محمول مُصدّر من ${activeName}`,
      category: 'custom',
      programName: activeName,
      columnTitles: draftTitles,
      customColumns,
      excelStyle,
      analyticsPanels,
    });
    const safeSlug =
      activeName.replace(/[^\p{L}\p{N}_-]+/gu, '_').replace(/^_+|_+$/g, '').slice(0, 40) ||
      'workspace_template';
    const blob = new Blob([jsonString], { type: 'application/json;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `${safeSlug}.balaghat-template.json`;
    document.body.appendChild(link);
    link.click();
    link.remove();
    URL.revokeObjectURL(url);

    setFeedback({
      type: 'success',
      text: isEn
        ? 'Clean Template JSON exported (zero reports or personal data included).'
        : 'تم تصدير القالب كملف JSON نظيف (خالٍ تماماً من السجلات والبيانات الشخصية).',
    });
  };

  const handleTemplateFileSelected = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;

    setIsParsingImport(true);
    setFeedback(null);
    setPendingImport(null);

    try {
      const ext = (file.name.split('.').pop() || '').toLowerCase();
      if (ext === 'json') {
        const text = await file.text();
        const outcome = parseAndValidateTemplateJson(text, language);
        if (!outcome.ok || !outcome.template || !outcome.summary) {
          setFeedback({
            type: 'error',
            text:
              outcome.error ||
              (isEn ? 'Invalid JSON template file.' : 'ملف القالب JSON غير صالح.'),
          });
          return;
        }
        const normalizedTpl = normalizeAndEnsureTemplateCompatibility(outcome.template);
        setPendingImport({
          template: normalizedTpl,
          summary: outcome.summary,
          fileName: file.name,
        });
      } else if (ext === 'xlsx' || ext === 'csv') {
        const buf = await file.arrayBuffer();
        const outcome = await extractTemplateFromSpreadsheetBuffer(buf, file.name, {
          lang: language,
          excelStyle,
        });
        if (!outcome.ok || !outcome.template || !outcome.summary) {
          setFeedback({
            type: 'error',
            text:
              outcome.error ||
              (isEn ? 'Could not extract columns from file.' : 'تعذر استخراج الأعمدة من الملف.'),
          });
          return;
        }
        const normalizedTpl = normalizeAndEnsureTemplateCompatibility(outcome.template);
        setPendingImport({
          template: normalizedTpl,
          summary: outcome.summary,
          fileName: file.name,
        });
      } else {
        setFeedback({
          type: 'error',
          text: isEn
            ? 'Unsupported file type. Select a .json, .xlsx, or .csv template file.'
            : 'نوع الملف غير مدعوم — اختر ملف .json أو .xlsx أو .csv.',
        });
      }
    } catch {
      setFeedback({
        type: 'error',
        text: isEn
          ? 'Failed to read selected template file.'
          : 'تعذرت قراءة ملف القالب المختار.',
      });
    } finally {
      setIsParsingImport(false);
    }
  };

  const handleConfirmImportTemplate = async () => {
    if (!pendingImport) return;
    const schema = normalizeAndEnsureTemplateCompatibility(pendingImport.template);
    snapshotCurrentForRollback(schema.name);

    const applicable = toApplicableSharedTemplate(schema);
    onApplySharedTemplate(applicable);
    setDraftName(schema.programName);
    setDraftTitles((prev) => ({ ...prev, ...schema.columnTitles }));

    let sharedToGallery = false;
    if (publishAfterImport) {
      const pubRes = await publishUiTemplate({
        name: schema.name,
        description: schema.description,
        category: schema.category,
        programName: schema.programName,
        columnTitles: schema.columnTitles,
        customColumns: schema.customColumns,
        excelStyle: schema.excelStyle,
        analyticsLayout: schema.analyticsLayout,
      });
      if (pubRes.ok && pubRes.template) {
        sharedToGallery = true;
        setPublicTemplates((prev) => [pubRes.template!, ...prev]);
      }
    }

    setPendingImport(null);
    setPublishAfterImport(false);
    setFeedback({
      type: 'success',
      text: isEn
        ? `Auto-adapted UI, columns & export styles from "${schema.name}" without deleting any old records${
            sharedToGallery ? ' (also published to Templates gallery)' : ''
          }.`
        : `تم تطبيق قالب "${schema.name}" وضبط الأعمدة والإكسيل والتحليلات تلقائياً مع الحفاظ الكامل على سجلاتك القديمة${
            sharedToGallery ? ' ونشره في معرض القوالب' : ''
          }.`,
    });
  };

  const handleRestorePrevious = () => {
    if (!prevSnapshot) return;
    if (onRestorePreviousTemplate) {
      onRestorePreviousTemplate(prevSnapshot);
    } else {
      onApplySharedTemplate({
        id: 'rollback_prev',
        name: prevSnapshot.programName,
        description: '',
        category: 'custom',
        programName: prevSnapshot.programName,
        columnTitles: prevSnapshot.columnTitles,
        customColumns: prevSnapshot.customColumns.map((c) => ({
          id: c.id,
          name: c.name,
          type: c.type ?? 'text',
        })),
        excelStyle: prevSnapshot.excelStyle,
        analyticsLayout: { panels: prevSnapshot.analyticsPanels },
        createdByName: 'استعادة محلية',
        createdAt: prevSnapshot.savedAt,
        updatedAt: prevSnapshot.savedAt,
        isActive: true,
        trialsCount: 0,
      });
    }
    setDraftName(prevSnapshot.programName);
    setDraftTitles(prevSnapshot.columnTitles);
    setFeedback({
      type: 'success',
      text: isEn
        ? `Restored previous setup (${prevSnapshot.programName}) without modifying any reports.`
        : `تمت استعادة الإعداد السابق (${prevSnapshot.programName}) بأمان دون مساس بأي بيانات.`,
    });
  };

  const handleResetDefault = () => {
    snapshotCurrentForRollback('الوضع الافتراضي');
    const defaultName = isEn ? DEFAULT_PROGRAM_NAME_EN : DEFAULT_PROGRAM_NAME_AR;
    setDraftName(defaultName);
    setDraftTitles({});
    onSaveProgramConfig({ programName: defaultName, columnTitles: {} });
    setFeedback({
      type: 'success',
      text: isEn
        ? 'Reset to default program name and column titles.'
        : 'تمت استعادة الاسم والأعمدة الافتراضية.',
    });
  };

  return (
    <AnimatePresence>
      {isOpen && (
        <motion.div
          key="program-customizer-overlay"
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          dir={isRtl ? 'rtl' : 'ltr'}
          role="dialog"
          aria-modal="true"
          data-testid="program-customizer-modal"
          className="fixed inset-0 z-[70] flex items-center justify-center bg-slate-950/60 backdrop-blur-xs p-3 sm:p-4"
        >
          <motion.div
            initial={{ opacity: 0, scale: 0.95, y: 12 }}
            animate={{ opacity: 1, scale: 1, y: 0 }}
            exit={{ opacity: 0, scale: 0.96, y: 8 }}
            className="w-full max-w-2xl max-h-[90dvh] overflow-y-auto rounded-2xl glass-surface border border-white/20 dark:border-white/10 shadow-2xl"
          >
            <div className="sticky top-0 z-10 px-5 py-4 glass-surface border-b border-slate-200/60 dark:border-slate-700/60 flex items-center justify-between gap-3">
              <div className="flex items-center gap-3 min-w-0">
                <div className="w-10 h-10 rounded-xl accent-btn flex items-center justify-center text-white shrink-0">
                  <Layers className="w-5 h-5" />
                </div>
                <div className="min-w-0">
                  <h2 className="text-base font-bold text-slate-900 dark:text-slate-100 truncate">
                    {isEn
                      ? 'Program Identity, Templates & Import/Export'
                      : 'تخصيص اسم البرنامج والمجال واستيراد القوالب'}
                  </h2>
                  <p className="text-xs text-slate-500 dark:text-slate-400">
                    {isEn
                      ? 'Import JSON/XLSX/CSV templates or adapt labels without affecting old records'
                      : 'استورد قوالب JSON أو استخرجها من XLSX/CSV وضبط الواجهة تلقائياً دون فقدان السجلات'}
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={onClose}
                aria-label={isEn ? 'Close' : 'إغلاق'}
                className="p-2 rounded-xl text-slate-500 hover:text-slate-900 dark:text-slate-400 dark:hover:text-white glass-subtle shrink-0"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="p-5 space-y-5">
              {feedback && (
                <div
                  role={feedback.type === 'error' ? 'alert' : 'status'}
                  className={`flex items-center gap-2 rounded-xl border px-3.5 py-2.5 text-xs font-semibold ${
                    feedback.type === 'success'
                      ? 'border-emerald-500/40 bg-emerald-500/15 text-emerald-700 dark:text-emerald-300'
                      : 'border-rose-500/40 bg-rose-500/15 text-rose-700 dark:text-rose-300'
                  }`}
                >
                  {feedback.type === 'success' ? (
                    <CheckCircle2 className="w-4 h-4 shrink-0" />
                  ) : (
                    <AlertCircle className="w-4 h-4 shrink-0" />
                  )}
                  <span>{feedback.text}</span>
                </div>
              )}

              {/* Portable Import / Export Template Section */}
              <div className="glass-subtle rounded-2xl p-4 space-y-3 border border-sky-500/20">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2 text-xs font-bold text-slate-900 dark:text-slate-100">
                    <FileSpreadsheet className="w-4 h-4 text-sky-500 shrink-0" />
                    <span>
                      {isEn
                        ? 'Import & Export Portable Template (JSON / XLSX / CSV)'
                        : 'استيراد وتصدير القوالب الذكي (JSON / XLSX / CSV)'}
                    </span>
                  </div>
                  {prevSnapshot && (
                    <button
                      type="button"
                      data-testid="restore-previous-template-btn"
                      onClick={handleRestorePrevious}
                      className="inline-flex items-center gap-1.5 rounded-lg border border-amber-400/50 bg-amber-500/10 px-2.5 py-1 text-[11px] font-bold text-amber-700 dark:text-amber-300 hover:bg-amber-500/20 transition-colors"
                    >
                      <History className="w-3.5 h-3.5" />
                      <span>{isEn ? 'Restore Previous Setup' : 'استعادة القالب السابق'}</span>
                    </button>
                  )}
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    data-testid="import-template-file-btn"
                    disabled={isParsingImport}
                    onClick={() => fileInputRef.current?.click()}
                    className="min-h-[40px] inline-flex items-center gap-2 rounded-xl accent-btn px-4 py-2 text-xs font-bold text-white shadow-xs disabled:opacity-50"
                  >
                    {isParsingImport ? (
                      <RefreshCw className="w-4 h-4 animate-spin" />
                    ) : (
                      <FileUp className="w-4 h-4" />
                    )}
                    <span>
                      {isEn
                        ? 'Import Template (JSON / XLSX / CSV)'
                        : 'استيراد قالب (JSON / إكسيل / CSV)'}
                    </span>
                  </button>

                  <button
                    type="button"
                    data-testid="export-template-json-btn"
                    onClick={handleExportTemplateJson}
                    className="min-h-[40px] inline-flex items-center gap-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-white/80 dark:bg-slate-900/75 px-3.5 py-2 text-xs font-bold text-slate-800 dark:text-slate-100 hover:brightness-95 transition-all"
                  >
                    <Download className="w-4 h-4 text-emerald-600 dark:text-emerald-400" />
                    <span>{isEn ? 'Export Current Template (JSON)' : 'تصدير القالب الحالي (JSON)'}</span>
                  </button>

                  <input
                    ref={fileInputRef}
                    type="file"
                    accept=".json,.xlsx,.csv,application/json,text/csv,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
                    onChange={(e) => void handleTemplateFileSelected(e)}
                    className="hidden"
                  />
                </div>

                {/* Imported Template Preview Card */}
                {pendingImport && (
                  <div
                    data-testid="imported-template-preview"
                    className="rounded-xl border border-sky-500/40 bg-white/90 dark:bg-slate-900/90 p-3.5 space-y-3 shadow-sm"
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200/70 dark:border-slate-700/70 pb-2">
                      <div>
                        <h3 className="text-xs font-bold text-slate-900 dark:text-white">
                          {isEn ? 'Imported Template Preview:' : 'معاينة القالب المستورد قبل التطبيق:'}{' '}
                          <span className="text-sky-600 dark:text-sky-400">{pendingImport.template.name}</span>
                        </h3>
                        <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">
                          {pendingImport.fileName} · {pendingImport.summary.sourceFormat.toUpperCase()}
                        </p>
                      </div>
                      <span className="text-[10px] font-bold px-2 py-0.5 rounded-md bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 border border-emerald-500/30">
                        {isEn ? 'Schema Verified' : 'بنية سليمة وآمنة'}
                      </span>
                    </div>

                    <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 text-[11px]">
                      <div className="glass-subtle rounded-lg p-2">
                        <span className="block text-slate-500 dark:text-slate-400">
                          {isEn ? 'Program Title' : 'اسم النظام'}
                        </span>
                        <strong className="text-slate-900 dark:text-white truncate block">
                          {pendingImport.template.programName}
                        </strong>
                      </div>
                      <div className="glass-subtle rounded-lg p-2">
                        <span className="block text-slate-500 dark:text-slate-400">
                          {isEn ? 'Core Labels' : 'مسميات معرّفة'}
                        </span>
                        <strong className="font-mono-num text-slate-900 dark:text-white">
                          {pendingImport.summary.coreTitlesCount}
                        </strong>
                      </div>
                      <div className="glass-subtle rounded-lg p-2">
                        <span className="block text-slate-500 dark:text-slate-400">
                          {isEn ? 'Custom Columns' : 'أعمدة إضافية'}
                        </span>
                        <strong className="font-mono-num text-slate-900 dark:text-white">
                          {pendingImport.summary.customColumnsCount}
                        </strong>
                      </div>
                      <div className="glass-subtle rounded-lg p-2">
                        <span className="block text-slate-500 dark:text-slate-400">
                          {isEn ? 'Excel & Analytics' : 'تنسيق الإكسيل والتحليلات'}
                        </span>
                        <strong className="text-slate-900 dark:text-white">
                          {pendingImport.summary.hasExcelStyle || pendingImport.summary.hasAnalyticsLayout
                            ? isEn
                              ? 'Included'
                              : 'مُضمّن'
                            : isEn
                            ? 'Keep current'
                            : 'الإبقاء على الحالي'}
                        </strong>
                      </div>
                    </div>

                    {pendingImport.summary.detectedHeaders.length > 0 && (
                      <div className="space-y-1">
                        <span className="text-[11px] font-semibold text-slate-600 dark:text-slate-300">
                          {isEn ? 'Columns & Fields in Template:' : 'الأعمدة والحقول المستخرجة:'}
                        </span>
                        <div className="flex flex-wrap gap-1.5">
                          {pendingImport.summary.detectedHeaders.slice(0, 16).map((h, idx) => (
                            <span
                              key={`${h}-${idx}`}
                              className="px-2 py-0.5 rounded-md bg-slate-100 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-[11px] font-semibold text-slate-800 dark:text-slate-200"
                            >
                              {h}
                            </span>
                          ))}
                          {pendingImport.summary.detectedHeaders.length > 16 && (
                            <span className="text-[11px] text-slate-500">
                              +{pendingImport.summary.detectedHeaders.length - 16}
                            </span>
                          )}
                        </div>
                      </div>
                    )}

                    <div className="flex items-start gap-2 rounded-lg bg-emerald-500/10 border border-emerald-500/25 px-3 py-2 text-[11px] text-emerald-800 dark:text-emerald-200">
                      <ShieldCheck className="w-4 h-4 shrink-0 mt-0.5 text-emerald-600 dark:text-emerald-400" />
                      <span>
                        {isEn
                          ? 'Zero Data Loss Guarantee: All existing records and previous custom fields stay completely preserved.'
                          : 'حماية البيانات: كافة السجلات والبيانات القديمة والأعمدة السابقة ستبقى محفوظة بالكامل ولن يتم حذف أي منها.'}
                      </span>
                    </div>

                    <label className="flex items-center gap-2 text-xs text-slate-700 dark:text-slate-300 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={publishAfterImport}
                        onChange={(e) => setPublishAfterImport(e.target.checked)}
                        className="w-4 h-4 accent-sky-600 rounded"
                      />
                      <span>
                        {isEn
                          ? 'Also publish this schema to Shared Templates / Dashboard Templates'
                          : 'نشر وحفظ القالب أيضاً في معرض قوالب النظام والداش بورد'}
                      </span>
                    </label>

                    <div className="flex flex-wrap items-center justify-end gap-2 pt-1">
                      <button
                        type="button"
                        onClick={() => setPendingImport(null)}
                        className="rounded-lg border border-slate-300 dark:border-slate-700 px-3 py-1.5 text-xs font-semibold text-slate-700 dark:text-slate-300"
                      >
                        {isEn ? 'Cancel Preview' : 'إلغاء المعاينة'}
                      </button>
                      <button
                        type="button"
                        data-testid="confirm-import-template-btn"
                        onClick={() => void handleConfirmImportTemplate()}
                        className="accent-btn rounded-lg px-4 py-1.5 text-xs font-bold text-white"
                      >
                        {isEn ? 'Apply & Auto-Adapt Workspace' : 'اعتماد وضبط النظام الآن'}
                      </button>
                    </div>
                  </div>
                )}
              </div>

              {/* Template / Domain Title */}
              <div className="space-y-1.5">
                <label className="block text-xs font-bold text-slate-800 dark:text-slate-200">
                  {isEn
                    ? 'Template / Domain Name (added to navigation bar; keeps top system title fixed):'
                    : 'اسم القالب / التخصص (يُضاف كتبويب في الشريط السفلي ولا يغيّر «نظام المتابعة» في الأعلى):'}
                </label>
                <input
                  type="text"
                  data-testid="program-name-input"
                  value={draftName}
                  onChange={(e) => setDraftName(e.target.value)}
                  maxLength={70}
                  placeholder={isEn ? DEFAULT_PROGRAM_NAME_EN : DEFAULT_PROGRAM_NAME_AR}
                  className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3.5 py-2.5 text-sm font-bold text-slate-900 dark:text-slate-100"
                />
              </div>

              {/* Built-in Domain Presets */}
              <div className="space-y-2">
                <div className="text-xs font-bold text-slate-700 dark:text-slate-300">
                  {isEn ? 'Quick Domain Presets:' : 'قوالب المجالات الجاهزة:'}
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                  {DOMAIN_PRESETS.filter(
                    (p): p is typeof p & { id: 'complaints' | 'pumping' | 'levels' } =>
                      p.id === 'complaints' || p.id === 'pumping' || p.id === 'levels'
                  ).map((preset) => (
                    <button
                      key={preset.id}
                      type="button"
                      data-testid={`domain-preset-${preset.id}`}
                      onClick={() => handleApplyDomainPreset(preset.id)}
                      className="text-start glass-subtle rounded-xl p-3 border border-slate-200/70 dark:border-slate-700/60 hover:border-sky-500 transition-colors"
                    >
                      <div className="text-xs font-bold text-slate-900 dark:text-slate-100">
                        {isEn ? preset.nameEn : preset.nameAr}
                      </div>
                      <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-1 line-clamp-2">
                        {isEn ? preset.descriptionEn : preset.descriptionAr}
                      </p>
                    </button>
                  ))}
                </div>
              </div>

              {/* Editable Core Field Titles */}
              <div className="space-y-2">
                <div className="text-xs font-bold text-slate-700 dark:text-slate-300">
                  {isEn ? 'Customize Core Field Labels:' : 'تخصيص مسميات الحقول والأعمدة:'}
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                  {EDITABLE_CORE_FIELDS.map((field) => (
                    <div key={field.key} className="space-y-1">
                      <label className="block text-[11px] font-semibold text-slate-500 dark:text-slate-400">
                        {isEn ? field.en : field.ar}
                      </label>
                      <input
                        type="text"
                        value={draftTitles[field.key] ?? ''}
                        onChange={(e) =>
                          setDraftTitles((prev) => ({
                            ...prev,
                            [field.key]: e.target.value,
                          }))
                        }
                        placeholder={isEn ? field.en : field.key}
                        className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-1.5 text-xs"
                      />
                    </div>
                  ))}
                </div>
              </div>

              {/* Shared Community Templates */}
              <div className="glass-subtle rounded-xl p-3.5 space-y-2.5">
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-1.5 text-xs font-bold text-slate-800 dark:text-slate-100">
                    <Sparkles className="w-4 h-4 text-amber-500" />
                    <span>
                      {isEn ? 'Shared Templates Gallery' : 'قوالب النظام المتاحة للتجربة'}
                    </span>
                  </div>
                  <button
                    type="button"
                    disabled={shareBusy}
                    onClick={() => void handleShareCurrentAsTemplate()}
                    className="inline-flex items-center gap-1 text-[11px] font-bold text-sky-600 dark:text-sky-400 hover:underline disabled:opacity-50"
                  >
                    <Share2 className="w-3.5 h-3.5" />
                    <span>{isEn ? 'Share Current Setup' : 'مشاركة إعدادي الحالي كقالب'}</span>
                  </button>
                </div>

                {loadingTemplates ? (
                  <div className="py-4 text-center text-xs text-slate-500 flex items-center justify-center gap-2">
                    <RefreshCw className="w-3.5 h-3.5 animate-spin" />
                    <span>{isEn ? 'Loading templates...' : 'جاري تحميل القوالب...'}</span>
                  </div>
                ) : publicTemplates.length === 0 ? (
                  <div className="py-3 text-center text-[11px] text-slate-500 dark:text-slate-400">
                    {isEn
                      ? 'No community templates shared yet. Share your design to make it available.'
                      : 'لا توجد قوالب مشاركة حالياً — يمكنك مشاركة تنسيقك الحالي ليظهر هنا.'}
                  </div>
                ) : (
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 max-h-48 overflow-y-auto pr-1">
                    {publicTemplates.map((tpl) => (
                      <div
                        key={tpl.id}
                        className="rounded-lg border border-slate-200 dark:border-slate-700 bg-white/80 dark:bg-slate-900/80 p-2.5 flex flex-col justify-between gap-2"
                      >
                        <div>
                          <div className="text-xs font-bold text-slate-900 dark:text-slate-100">
                            {tpl.name}
                          </div>
                          <div className="text-[10px] text-slate-500 dark:text-slate-400 mt-0.5">
                            {tpl.programName} ·{' '}
                            {isEn ? `By ${tpl.createdByName}` : `بواسطة ${tpl.createdByName}`} ·{' '}
                            {tpl.trialsCount} {isEn ? 'uses' : 'تجربة'}
                          </div>
                        </div>
                        <button
                          type="button"
                          onClick={() => void handleApplyCommunityTemplate(tpl)}
                          className="accent-btn rounded-lg px-2.5 py-1.5 text-[11px] font-bold text-white self-start"
                        >
                          {isEn ? 'Try & Apply Template' : 'تجربة وتطبيق القالب'}
                        </button>
                      </div>
                    ))}
                  </div>
                )}
              </div>

              {/* Default Board Visibility & Primary Pin Control */}
              {(hasTemplateTabs || isDefaultWorkspaceHidden) && onToggleDefaultWorkspaceHidden && (
                <div
                  data-testid="program-workspace-visibility-box"
                  className="glass-subtle rounded-xl p-3.5 border border-slate-200/70 dark:border-slate-700/70 flex flex-wrap items-center justify-between gap-2.5"
                >
                  <div className="space-y-0.5 text-xs">
                    <div className="font-bold text-slate-900 dark:text-slate-100">
                      {isEn
                        ? 'Default «Reports Board» Tab Visibility & Primary Startup'
                        : 'إدارة ظهور تبويب «لوحة البلاغات» والواجهة الرئيسية'}
                    </div>
                    <p className="text-[11px] text-slate-500 dark:text-slate-400">
                      {isEn
                        ? 'Hide Reports Board when using another template, or restore it at any time without losing any records.'
                        : 'يمكنك إخفاء أو استعادة تبويب «لوحة البلاغات» في الشريط عند وجود قوالب أخرى مع حفظ كل السجلات.'}
                    </p>
                  </div>
                  <div className="flex flex-wrap items-center gap-2">
                    <button
                      type="button"
                      data-testid="toggle-default-workspace-visibility-btn"
                      disabled={!isDefaultWorkspaceHidden && !hasTemplateTabs}
                      onClick={() => onToggleDefaultWorkspaceHidden(!isDefaultWorkspaceHidden)}
                      className={`rounded-lg px-3 py-1.5 text-xs font-bold border transition-colors cursor-pointer ${
                        isDefaultWorkspaceHidden
                          ? 'border-emerald-500/40 bg-emerald-500/15 text-emerald-700 dark:text-emerald-300'
                          : 'border-rose-500/35 bg-rose-500/10 text-rose-700 dark:text-rose-300 disabled:opacity-45'
                      }`}
                    >
                      {isDefaultWorkspaceHidden
                        ? isEn
                          ? 'Restore Reports Board Tab'
                          : 'استعادة تبويب «لوحة البلاغات»'
                        : isEn
                        ? 'Hide Reports Board Tab'
                        : 'إخفاء تبويب «لوحة البلاغات»'}
                    </button>
                    {onPinPrimaryTab && pinnedPrimaryTabId !== 'workspace' && !isDefaultWorkspaceHidden && (
                      <button
                        type="button"
                        data-testid="pin-default-workspace-primary-btn"
                        onClick={() => onPinPrimaryTab('workspace')}
                        className="rounded-lg border border-sky-500/35 bg-sky-500/10 px-3 py-1.5 text-xs font-bold text-sky-700 dark:text-sky-300 hover:bg-sky-500/20 cursor-pointer"
                      >
                        {isEn ? 'Pin Reports Board as Primary' : 'تثبيت «لوحة البلاغات» كرئيسي'}
                      </button>
                    )}
                  </div>
                </div>
              )}

              <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-slate-200/60 dark:border-slate-700/60">
                <button
                  type="button"
                  onClick={handleResetDefault}
                  className="inline-flex items-center gap-1.5 rounded-xl border border-slate-300 dark:border-slate-700 px-3.5 py-2 text-xs font-semibold text-slate-700 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800"
                >
                  <RotateCcw className="w-3.5 h-3.5" />
                  <span>{isEn ? 'Reset Default' : 'استعادة الافتراضي'}</span>
                </button>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={onClose}
                    className="rounded-xl border border-slate-300 dark:border-slate-700 px-4 py-2 text-xs font-semibold text-slate-700 dark:text-slate-300"
                  >
                    {isEn ? 'Cancel' : 'إلغاء'}
                  </button>
                  <button
                    type="button"
                    data-testid="save-program-config-btn"
                    onClick={() => {
                      onSaveProgramConfig({
                        programName:
                          draftName.trim() ||
                          (isEn ? DEFAULT_PROGRAM_NAME_EN : DEFAULT_PROGRAM_NAME_AR),
                        columnTitles: draftTitles,
                      });
                      onClose();
                    }}
                    className="accent-btn rounded-xl px-5 py-2 text-xs font-bold text-white"
                  >
                    {isEn ? 'Save Changes' : 'حفظ التغييرات'}
                  </button>
                </div>
              </div>
            </div>
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  );
};
