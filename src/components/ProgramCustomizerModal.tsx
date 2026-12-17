import React, { useEffect, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import {
  AlertCircle,
  CheckCircle2,
  Download,
  Droplets,
  FileSpreadsheet,
  FileUp,
  History,
  Layers,
  Plus,
  RefreshCw,
  RotateCcw,
  Share2,
  ShieldCheck,
  Sparkles,
  Trash2,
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
import type { CustomColumn, CustomColumnType } from '../utils/reportLogic';
import type { ExcelTableStyleConfig } from '../utils/excelStyleConfig';
import type { AnalyticsPanelConfigItem } from '../utils/analyticsConfig';
import {
  buildCustomTemplateFromScratch,
  buildPortableTemplateJson,
  createDeterministicColumnId,
  extractTemplateFromSpreadsheetBuffer,
  inferCustomColumnTypeFromHeader,
  loadPreviousTemplateSnapshot,
  normalizeAndEnsureTemplateCompatibility,
  parseAndValidateTemplateJson,
  parseSmartTemplateFromText,
  savePreviousTemplateSnapshot,
  toApplicableSharedTemplate,
  type ImportedTemplateSummary,
  type PortableTemplateSchema,
  type ScratchTemplateColumnInput,
  type TemplateRollbackSnapshot,
} from '../utils/templateSchema';
import {
  FLOWMETER_MONTHLY_BUILTIN_TEMPLATE,
  canHideReportsBoard,
} from '../utils/flowmeterMonthlyTemplate';
import { CodeTemplateDesigner } from './CodeTemplateDesigner';
import {
  LOCAL_BUILTIN_TEMPLATES,
  mergeGalleryWithBuiltins,
} from '../utils/builtinTemplates';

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
  // Local built-ins (customer info + meter search) are always listed so
  // they open even before/without a gallery session; server results merge
  // over them and owner deletions hide them.
  const [publicTemplates, setPublicTemplates] = useState<PublicSharedTemplate[]>(
    LOCAL_BUILTIN_TEMPLATES
  );
  // Owner permanently deleted these from the dashboard: hide even the
  // hard-coded built-in cards. Already-applied tabs/data stay untouched.
  const [deletedTemplateIds, setDeletedTemplateIds] = useState<Set<string>>(new Set());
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
  const [newImportColName, setNewImportColName] = useState('');
  const [newImportColType, setNewImportColType] = useState<CustomColumnType>('text');
  const [smartImportNameHint, setSmartImportNameHint] = useState('');
  const [smartImportText, setSmartImportText] = useState('');
  const [prevSnapshot, setPrevSnapshot] = useState<TemplateRollbackSnapshot | null>(null);

  // Create From Scratch State
  const [scratchName, setScratchName] = useState('');
  const [scratchMode, setScratchMode] = useState<'custom' | 'flowmeter' | 'complaints'>('custom');
  const [scratchColumns, setScratchColumns] = useState<
    Array<{
      uid: string;
      name: string;
      type: CustomColumnType;
      role: NonNullable<ScratchTemplateColumnInput['role']>;
    }>
  >([
    { uid: 'sc_1', name: 'التاريخ', type: 'date', role: 'date' },
    { uid: 'sc_2', name: 'القرية / المدينة', type: 'text', role: 'location' },
  ]);
  const [scratchNewColName, setScratchNewColName] = useState('');
  const [scratchNewColType, setScratchNewColType] = useState<CustomColumnType>('text');
  const [scratchPublishToGallery, setScratchPublishToGallery] = useState(false);

  useEffect(() => {
    if (!isOpen) return;
    setDraftName(programName);
    setDraftTitles(columnTitles);
    setFeedback(null);
    setPendingImport(null);
    setPublishAfterImport(false);
    setNewImportColName('');
    setNewImportColType('text');
    setSmartImportNameHint('');
    setSmartImportText('');
    setPrevSnapshot(loadPreviousTemplateSnapshot());
    let active = true;
    setLoadingTemplates(true);
    fetchPublicTemplates()
      .then((res) => {
        if (!active) return;
        const deleted = new Set(res.deletedTemplateIds || []);
        setDeletedTemplateIds(deleted);
        // Even on fetch failure the local built-ins stay openable.
        setPublicTemplates(
          mergeGalleryWithBuiltins(res.ok ? res.templates : [], deleted)
        );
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

  const handleParseSmartText = () => {
    setFeedback(null);
    const outcome = parseSmartTemplateFromText(smartImportText, {
      lang: language,
      templateNameHint: smartImportNameHint,
      excelStyle,
    });
    if (!outcome.ok || !outcome.template || !outcome.summary) {
      setPendingImport(null);
      setFeedback({
        type: 'error',
        text:
          outcome.error ||
          (isEn
            ? 'Could not parse smart template description.'
            : 'تعذر تحليل وصف القالب الذكي — تأكد من كتابة أسماء الأعمدة.'),
      });
      return;
    }
    const normalizedTpl = normalizeAndEnsureTemplateCompatibility(outcome.template);
    setPendingImport({
      template: normalizedTpl,
      summary: outcome.summary,
      fileName: isEn ? 'Smart Schema Input' : 'استيراد ذكي مباشر',
    });
    setFeedback({
      type: 'success',
      text: isEn
        ? `Extracted ${outcome.summary.detectedHeaders.length} columns for "${normalizedTpl.name}". Review the preview below and click Apply.`
        : `تم تحليل واستخراج ${outcome.summary.detectedHeaders.length} أعمدة لقالب «${normalizedTpl.name}» بنجاح — راجع المعاينة أدناه ثم اضغط اعتماد.`,
    });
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
    onClose();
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

  const handleSelectScratchMode = (mode: 'custom' | 'flowmeter' | 'complaints') => {
    setScratchMode(mode);
    if (mode === 'flowmeter') {
      setScratchColumns([
        { uid: 'sc_fm_date', name: 'التاريخ', type: 'date', role: 'date' },
        { uid: 'sc_fm_loc', name: 'القرية / المدينة', type: 'text', role: 'location' },
        { uid: 'sc_fm_read', name: 'قراءة الفولوميتر', type: 'number', role: 'meter_reading' },
        { uid: 'sc_fm_photo', name: 'صورة القراءة', type: 'image', role: 'meter_photo' },
      ]);
    } else if (mode === 'custom' && scratchColumns.length === 0) {
      setScratchColumns([
        { uid: 'sc_1', name: 'التاريخ', type: 'date', role: 'date' },
        { uid: 'sc_2', name: 'القرية / المدينة', type: 'text', role: 'location' },
      ]);
    }
  };

  const handleAddScratchColumn = () => {
    const clean = scratchNewColName.trim();
    if (!clean) return;
    const resolvedType =
      scratchNewColType === 'text' ? inferCustomColumnTypeFromHeader(clean) : scratchNewColType;
    setScratchColumns((prev) => [
      ...prev,
      {
        uid: `sc_${Date.now().toString(36)}_${prev.length}`,
        name: clean,
        type: resolvedType,
        role: 'auto',
      },
    ]);
    setScratchNewColName('');
    setScratchNewColType('text');
  };

  const handleCreateScratchTemplate = async () => {
    const cleanName = scratchName.trim();
    if (!cleanName) {
      setFeedback({
        type: 'error',
        text: isEn
          ? 'Please enter a name for the new template.'
          : 'يرجى كتابة اسم القالب الجديد أولاً.',
      });
      return;
    }
    const validCols = scratchColumns.filter((c) => c.name.trim().length > 0);
    if (validCols.length === 0) {
      setFeedback({
        type: 'error',
        text: isEn
          ? 'Please add at least one column to build the template.'
          : 'يرجى إضافة عمود واحد على الأقل لبناء القالب.',
      });
      return;
    }

    const builtSchema = buildCustomTemplateFromScratch({
      name: cleanName,
      mode: scratchMode,
      columns: validCols.map((c) => ({
        name: c.name.trim(),
        type: c.type,
        role: c.role,
      })),
      excelStyle,
      analyticsPanels,
    });
    snapshotCurrentForRollback(builtSchema.name);
    const applicable = toApplicableSharedTemplate(builtSchema);
    onApplySharedTemplate(applicable);

    if (scratchPublishToGallery) {
      const pubRes = await publishUiTemplate({
        name: applicable.name,
        description: applicable.description,
        category: applicable.category,
        programName: applicable.programName,
        columnTitles: applicable.columnTitles,
        customColumns: applicable.customColumns,
        hiddenColumns: applicable.hiddenColumns,
        excelStyle: { ...excelStyle, ...(applicable.excelStyle || {}) },
        analyticsLayout: {
          panels: applicable.analyticsLayout?.panels || analyticsPanels,
        },
      });
      if (pubRes.ok && pubRes.template) {
        setPublicTemplates((prev) => [pubRes.template!, ...prev]);
      }
    }

    setScratchName('');
    setScratchNewColName('');
    setFeedback({
      type: 'success',
      text: isEn
        ? `Created and activated "${builtSchema.name}" with ${
            builtSchema.hiddenColumns?.length || 0
          } foreign columns auto-hidden.`
        : `تم إنشاء وتطبيق قالب "${builtSchema.name}" بنجاح${
            builtSchema.category === 'pumping'
              ? ' مع تفعيل الترحيل التلقائي للفولوميتر وحساب TOTAL'
              : ''
          }.`,
    });
    onClose();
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

                {/* Smart Text / Column Schema Paste Importer */}
                <div
                  data-testid="smart-template-text-box"
                  className="rounded-xl border border-slate-200/80 dark:border-slate-700/80 bg-white/70 dark:bg-slate-900/60 p-3 space-y-2"
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="text-[11px] font-bold text-slate-800 dark:text-slate-100">
                      {isEn
                        ? 'Or Paste JSON / Column Schema Description Directly:'
                        : 'أو الصق الأعمدة / وصف القالب / كود JSON مباشرة:'}
                    </span>
                    <input
                      type="text"
                      data-testid="smart-import-name-input"
                      value={smartImportNameHint}
                      onChange={(e) => setSmartImportNameHint(e.target.value)}
                      placeholder={isEn ? 'Template name (optional)...' : 'اسم القالب (اختياري)...'}
                      className="min-w-[180px] rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-2.5 py-1 text-[11px] font-semibold"
                    />
                  </div>
                  <textarea
                    rows={3}
                    data-testid="smart-template-text-input"
                    value={smartImportText}
                    onChange={(e) => setSmartImportText(e.target.value)}
                    placeholder={
                      isEn
                        ? 'Example:\nTemplate: Transformer Inspection\nColumns: Date, Location, Transformer # (number), Status, Photo (image), Notes'
                        : 'مثال: اكتب الأعمدة مفصولة بفاصلة أو سطر جديد، أو الصق كود JSON:\nاسم القالب: متابعة المحولات\nالأعمدة: التاريخ، الموقع، رقم المحول (رقم)، صورة الفحص (صورة)، ملاحظات'
                    }
                    className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-xs text-slate-900 dark:text-slate-100 resize-y"
                  />
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="text-[10px] text-slate-500 dark:text-slate-400">
                      {isEn
                        ? 'Only matching/described columns are created; unrelated Complaints fields are auto-hidden.'
                        : 'يتم توليد القالب والأعمدة المطلوبة بدقة فقط مع إخفاء أي أعمدة بلاغات غير مطابقة.'}
                    </span>
                    <button
                      type="button"
                      data-testid="smart-template-text-parse-btn"
                      onClick={handleParseSmartText}
                      className="inline-flex items-center gap-1.5 rounded-lg border border-sky-500/40 bg-sky-500/15 px-3 py-1.5 text-xs font-bold text-sky-700 dark:text-sky-300 hover:bg-sky-500/25 cursor-pointer"
                    >
                      <Sparkles className="w-3.5 h-3.5" />
                      <span>
                        {isEn ? 'Analyze & Preview Template' : 'تحليل ومعاينة القالب الذكي'}
                      </span>
                    </button>
                  </div>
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
                      <div className="space-y-2" data-testid="imported-template-columns-editor">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <span className="text-[11px] font-semibold text-slate-600 dark:text-slate-300">
                            {isEn
                              ? 'Review & Customize Extracted Columns Before Applying:'
                              : 'مراجعة وتعديل الأعمدة المستخرجة قبل التطبيق:'}
                          </span>
                          {(pendingImport.template.hiddenColumns?.length || 0) > 0 && (
                            <span
                              data-testid="imported-template-autohide-badge"
                              className="text-[10px] font-bold px-2 py-0.5 rounded-md bg-sky-500/15 text-sky-700 dark:text-sky-300 border border-sky-500/30"
                            >
                              {isEn
                                ? `${pendingImport.template.hiddenColumns?.length} non-matching columns auto-hidden`
                                : `تم إخفاء ${pendingImport.template.hiddenColumns?.length} عمود بلاغات غير مطابق تلقائياً`}
                            </span>
                          )}
                        </div>

                        <div className="space-y-1.5 max-h-48 overflow-y-auto pe-1">
                          {Object.entries(pendingImport.template.columnTitles).map(([coreKey, label]) => (
                            <div
                              key={`core-${coreKey}`}
                              className="flex items-center gap-2 rounded-lg bg-slate-100/80 dark:bg-slate-800/70 px-2.5 py-1.5 text-[11px]"
                            >
                              <span className="px-1.5 py-0.5 rounded bg-sky-500/15 text-sky-700 dark:text-sky-300 font-bold shrink-0">
                                {isEn ? 'Mapped' : 'مطابق'}
                              </span>
                              <input
                                type="text"
                                value={label}
                                onChange={(e) => {
                                  const nextVal = e.target.value;
                                  setPendingImport((prev) =>
                                    prev
                                      ? {
                                          ...prev,
                                          template: {
                                            ...prev.template,
                                            columnTitles: {
                                              ...prev.template.columnTitles,
                                              [coreKey]: nextVal,
                                            },
                                          },
                                        }
                                      : prev
                                  );
                                }}
                                aria-label={coreKey}
                                className="flex-1 min-w-0 rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-2 py-1 text-xs font-semibold"
                              />
                              <button
                                type="button"
                                title={isEn ? 'Hide this column' : 'إخفاء هذا العمود'}
                                onClick={() => {
                                  setPendingImport((prev) => {
                                    if (!prev) return prev;
                                    const nextTitles = { ...prev.template.columnTitles };
                                    delete nextTitles[coreKey];
                                    const nextHidden = Array.from(
                                      new Set([...(prev.template.hiddenColumns || []), coreKey])
                                    );
                                    return {
                                      ...prev,
                                      template: {
                                        ...prev.template,
                                        columnTitles: nextTitles,
                                        hiddenColumns: nextHidden,
                                      },
                                    };
                                  });
                                }}
                                className="p-1 text-slate-400 hover:text-rose-500 cursor-pointer shrink-0"
                              >
                                <Trash2 className="w-3.5 h-3.5" />
                              </button>
                            </div>
                          ))}

                          {pendingImport.template.customColumns.map((col, idx) => (
                            <div
                              key={col.id}
                              className="flex flex-wrap sm:flex-nowrap items-center gap-1.5 rounded-lg bg-slate-100/80 dark:bg-slate-800/70 px-2.5 py-1.5 text-[11px]"
                            >
                              <input
                                type="text"
                                value={col.name}
                                onChange={(e) => {
                                  const val = e.target.value;
                                  setPendingImport((prev) => {
                                    if (!prev) return prev;
                                    const nextCols = prev.template.customColumns.map((c, i) =>
                                      i === idx ? { ...c, name: val } : c
                                    );
                                    return {
                                      ...prev,
                                      template: { ...prev.template, customColumns: nextCols },
                                    };
                                  });
                                }}
                                className="flex-1 min-w-[120px] rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-2 py-1 text-xs font-semibold"
                              />
                              <select
                                value={col.type}
                                onChange={(e) => {
                                  const nextType = e.target.value as CustomColumnType;
                                  setPendingImport((prev) => {
                                    if (!prev) return prev;
                                    const nextCols = prev.template.customColumns.map((c, i) =>
                                      i === idx ? { ...c, type: nextType } : c
                                    );
                                    return {
                                      ...prev,
                                      template: { ...prev.template, customColumns: nextCols },
                                    };
                                  });
                                }}
                                className="rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-2 py-1 text-[11px]"
                              >
                                <option value="text">{isEn ? 'Text' : 'نص'}</option>
                                <option value="number">{isEn ? 'Number' : 'رقم'}</option>
                                <option value="date">{isEn ? 'Date' : 'تاريخ'}</option>
                                <option value="time">{isEn ? 'Time' : 'وقت'}</option>
                                <option value="image">{isEn ? 'Photo' : 'صورة'}</option>
                              </select>
                              <button
                                type="button"
                                aria-label={isEn ? `Delete ${col.name}` : `حذف ${col.name}`}
                                onClick={() => {
                                  setPendingImport((prev) => {
                                    if (!prev) return prev;
                                    const nextCols = prev.template.customColumns.filter(
                                      (_, i) => i !== idx
                                    );
                                    return {
                                      ...prev,
                                      template: { ...prev.template, customColumns: nextCols },
                                    };
                                  });
                                }}
                                className="p-1 text-slate-400 hover:text-rose-500 cursor-pointer shrink-0"
                              >
                                <Trash2 className="w-3.5 h-3.5" />
                              </button>
                            </div>
                          ))}
                        </div>

                        <div className="flex flex-wrap items-center gap-1.5 pt-1">
                          <input
                            type="text"
                            data-testid="imported-template-add-col-input"
                            value={newImportColName}
                            onChange={(e) => setNewImportColName(e.target.value)}
                            placeholder={isEn ? 'Add extra column...' : 'إضافة عمود إضافي للمعاينة...'}
                            className="flex-1 min-w-[140px] rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-2.5 py-1.5 text-xs"
                          />
                          <select
                            value={newImportColType}
                            onChange={(e) => setNewImportColType(e.target.value as CustomColumnType)}
                            className="rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-2 py-1.5 text-xs"
                          >
                            <option value="text">{isEn ? 'Text' : 'نص'}</option>
                            <option value="number">{isEn ? 'Number' : 'رقم'}</option>
                            <option value="date">{isEn ? 'Date' : 'تاريخ'}</option>
                            <option value="time">{isEn ? 'Time' : 'وقت'}</option>
                            <option value="image">{isEn ? 'Photo' : 'صورة'}</option>
                          </select>
                          <button
                            type="button"
                            onClick={() => {
                              const clean = newImportColName.trim();
                              if (!clean) return;
                              setPendingImport((prev) => {
                                if (!prev) return prev;
                                const nextId = createDeterministicColumnId(
                                  clean,
                                  prev.template.customColumns.length
                                );
                                return {
                                  ...prev,
                                  template: {
                                    ...prev.template,
                                    customColumns: [
                                      ...prev.template.customColumns,
                                      { id: nextId, name: clean, type: newImportColType },
                                    ],
                                  },
                                };
                              });
                              setNewImportColName('');
                            }}
                            className="inline-flex items-center gap-1 rounded-lg border border-sky-500/40 bg-sky-500/12 px-2.5 py-1.5 text-xs font-bold text-sky-700 dark:text-sky-300 cursor-pointer"
                          >
                            <Plus className="w-3.5 h-3.5" />
                            <span>{isEn ? 'Add' : 'إضافة'}</span>
                          </button>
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

              {/* Built-in Official Al-Ghazalah Template Card */}
              {!deletedTemplateIds.has('builtin_al_ghazalah_water_distribution') && (
              <div
                data-testid="builtin-al-ghazalah-card"
                className="glass-subtle rounded-2xl p-4 space-y-3 border border-sky-500/40 bg-sky-500/10"
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2 text-xs font-bold text-slate-900 dark:text-slate-100">
                    <Droplets className="w-4 h-4 text-sky-600 dark:text-sky-400 shrink-0" />
                    <span>
                      {isEn
                        ? 'Official Built-In Template: «Al-Ghazalah Water Distribution»'
                        : 'القالب الرسمي الجاهز — «كمية المياه الموزعة بالغزالة» (37 موقع)'}
                    </span>
                  </div>
                  <span className="inline-flex items-center gap-1 rounded-md bg-emerald-500/15 border border-emerald-500/35 px-2.5 py-0.5 text-[10px] font-bold text-emerald-700 dark:text-emerald-300">
                    <CheckCircle2 className="w-3 h-3" />
                    <span>{isEn ? 'No .xlsx Upload Required' : 'جاهز فوراً بدون رفع ملف'}</span>
                  </span>
                </div>
                <p className="text-xs text-slate-600 dark:text-slate-300 leading-relaxed">
                  {isEn
                    ? 'Instantly activate the 37-site Al-Ghazalah water distribution matrix with automated flowmeter carry-forward, decreasing-reading alerts, and monthly TOTAL sums.'
                    : 'فعّل فوراً جدول كميات المياه لـ 37 قرية ومدينة بالغزالة مع الترحيل التلقائي للقراءات وتنبيهات النقص وحساب مجاميع TOTAL الشهرية.'}
                </p>
                <button
                  type="button"
                  data-testid="activate-al-ghazalah-builtin-btn"
                  onClick={() => {
                    const tpl = {
                      id: 'builtin_al_ghazalah_water_distribution',
                      name: 'كمية المياه الموزعة بالغزالة',
                      description: 'قالب رسمي لمتابعة كميات المياه الموزعة لـ 37 موقع بمدن وقرى الغزالة',
                      category: 'pumping' as const,
                      programName: 'كمية المياه الموزعة بالغزالة',
                      columnTitles: {
                        'الموقع': 'اسم المدينة/ قرية',
                        'تاريخ العملية': 'التاريخ',
                        'أمر العمل \\ العملية': 'رقم الدورة',
                      },
                      customColumns: [
                        { id: 'flowmeter_reading', name: 'قرائة الفلومياتر', type: 'number' as const },
                        { id: 'flowmeter_photo', name: 'صوره الفولمياتر', type: 'image' as const },
                      ],
                      hiddenColumns: ['المقاول', 'نوع البلاغ', 'وقت بدء العملية', 'وقت الاستلام بالواتساب', 'تاريخ الإسناد', 'وقت إسناد العملية', 'مشكلة البلاغ', 'التسجيل&للاسناد', 'مشكلة الإسناد', 'صورة قبل', 'صورة بعد'],
                      excelStyle: {
                        presetId: 'summary_totals' as const,
                        headerColor: '#1E3A5F',
                        freezeHeader: true,
                        autoColumnWidth: true,
                        includeSummaryRow: true,
                      },
                      createdByName: 'إدارة نظام المتابعة',
                      createdAt: '2026-01-01T00:00:00.000Z',
                      updatedAt: '2026-12-13T00:00:00.000Z',
                      isActive: true,
                      trialsCount: 142,
                    };
                    snapshotCurrentForRollback(tpl.name);
                    onApplySharedTemplate(tpl);
                    setDraftName(tpl.programName);
                    setDraftTitles(tpl.columnTitles);
                    setFeedback({
                      type: 'success',
                      text: isEn
                        ? 'Activated Al-Ghazalah template with 37 sites and carry-forward engine successfully!'
                        : 'تم تفعيل قالب «كمية المياه الموزعة بالغزالة» (37 موقع) ومحرك الترحيل التلقائي بنجاح!',
                    });
                    onClose();
                  }}
                  className="accent-btn inline-flex items-center gap-1.5 rounded-xl px-4 py-2 text-xs font-bold text-white cursor-pointer"
                >
                  <Sparkles className="w-3.5 h-3.5" />
                  <span>
                    {isEn
                      ? 'Activate Al-Ghazalah Template Now'
                      : 'تفعيل قالب «كمية المياه الموزعة بالغزالة» (37 موقع)'}
                  </span>
                </button>
              </div>

              )}
              {/* Optional Flowmeter Monthly Template (قراءة الفلوميتر + الكمية) */}
              {!deletedTemplateIds.has(FLOWMETER_MONTHLY_BUILTIN_TEMPLATE.id) && (
              <div
                data-testid="builtin-flowmeter-monthly-card"
                className="glass-subtle rounded-2xl p-4 space-y-3 border border-emerald-500/40 bg-emerald-500/10"
              >
                <div className="flex items-center gap-2 text-xs font-bold text-slate-900 dark:text-slate-100">
                  <Droplets className="w-4 h-4 text-emerald-600 dark:text-emerald-400 shrink-0" />
                  <span>
                    {isEn
                      ? 'Optional Template: «Flowmeter Reading + Quantity» (37 regions)'
                      : 'قالب اختياري — «قراءة الفلوميتر + الكمية» (37 منطقة)'}
                  </span>
                </div>
                <p className="text-xs text-slate-600 dark:text-slate-300 leading-relaxed">
                  {isEn
                    ? 'Fill before/after readings for every day of a month; quantity is calculated automatically, with a reading photo and indicators per region, and Excel export with live formulas. Add it only if you want it, and delete it from its board anytime.'
                    : 'عبّئ قراءات قبل/بعد لكل يوم في الشهر والكمية تُحسب تلقائياً، مع صورة قراءة ومؤشرات لكل منطقة وتصدير Excel بصيغ حية. أضفه فقط إذا أردته، واحذفه من لوحته في أي وقت.'}
                </p>
                <button
                  type="button"
                  data-testid="activate-flowmeter-monthly-btn"
                  onClick={() => {
                    snapshotCurrentForRollback(FLOWMETER_MONTHLY_BUILTIN_TEMPLATE.name);
                    onApplySharedTemplate(FLOWMETER_MONTHLY_BUILTIN_TEMPLATE);
                    setFeedback({
                      type: 'success',
                      text: isEn
                        ? 'Added the Flowmeter Reading + Quantity template.'
                        : 'تمت إضافة قالب «قراءة الفلوميتر + الكمية».',
                    });
                    onClose();
                  }}
                  className="accent-btn inline-flex items-center gap-1.5 rounded-xl px-4 py-2 text-xs font-bold text-white cursor-pointer"
                >
                  <Sparkles className="w-3.5 h-3.5" />
                  <span>{isEn ? 'Add Flowmeter Monthly Template' : 'إضافة قالب قراءة الفلوميتر الشهري'}</span>
                </button>
              </div>
              )}

              {/* Design a template with code (safe declarative JSON) */}
              <CodeTemplateDesigner
                isEn={isEn}
                onApplyTemplate={(tpl) => {
                  snapshotCurrentForRollback(tpl.name);
                  onApplySharedTemplate(tpl);
                  setFeedback({
                    type: 'success',
                    text: isEn ? `Added code-designed template "${tpl.name}".` : `تمت إضافة القالب المصمم بالكود «${tpl.name}».`,
                  });
                  onClose();
                }}
              />

              {/* Create Custom Template From Scratch Section */}
              <div
                data-testid="create-template-scratch-section"
                className="glass-subtle rounded-2xl p-4 space-y-3 border border-emerald-500/25"
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2 text-xs font-bold text-slate-900 dark:text-slate-100">
                    <Sparkles className="w-4 h-4 text-emerald-500 shrink-0" />
                    <span>
                      {isEn
                        ? 'Create New Template From Scratch (Exact Columns & Carry-Forward)'
                        : 'إنشاء قالب ذكي جديد من الصفر (مطابق للأعمدة المطلوبة فقط)'}
                    </span>
                  </div>
                  {scratchMode === 'flowmeter' && (
                    <span className="inline-flex items-center gap-1 rounded-md bg-sky-500/15 border border-sky-500/30 px-2 py-0.5 text-[10px] font-bold text-sky-700 dark:text-sky-300">
                      <Droplets className="w-3 h-3" />
                      <span>
                        {isEn
                          ? 'Carry-Forward + TOTAL Enabled'
                          : 'ترحيل تلقائي (Qty=0) + حساب TOTAL'}
                      </span>
                    </span>
                  )}
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                  <div className="space-y-1">
                    <label className="block text-[11px] font-bold text-slate-700 dark:text-slate-300">
                      {isEn ? 'Template Name:' : 'اسم القالب الجديد:'}
                    </label>
                    <input
                      type="text"
                      data-testid="scratch-template-name-input"
                      value={scratchName}
                      onChange={(e) => setScratchName(e.target.value)}
                      placeholder={
                        isEn
                          ? 'e.g. Water Flowmeter Readings — Village A'
                          : 'مثال: كمية المياه الموزعة — الغزالة'
                      }
                      className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2 text-xs font-bold text-slate-900 dark:text-slate-100"
                    />
                  </div>
                  <div className="space-y-1">
                    <label className="block text-[11px] font-bold text-slate-700 dark:text-slate-300">
                      {isEn ? 'Operational Engine Mode:' : 'نوع القالب ومحرك الحساب:'}
                    </label>
                    <select
                      data-testid="scratch-template-mode-select"
                      value={scratchMode}
                      onChange={(e) =>
                        handleSelectScratchMode(
                          e.target.value as 'custom' | 'flowmeter' | 'complaints'
                        )
                      }
                      className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2 text-xs font-bold text-slate-900 dark:text-slate-100"
                    >
                      <option value="custom">
                        {isEn
                          ? 'Custom Table (Hide unrelated Complaints columns)'
                          : 'قالب مخصص (بأعمدة القالب فقط بدون أعمدة البلاغات)'}
                      </option>
                      <option value="flowmeter">
                        {isEn
                          ? 'Water Flowmeter (Carry-Forward + Diff + TOTAL + Photo)'
                          : 'قالب فولوميتر / كمية مياه (ترحيل تلقائي + TOTAL + صورة)'}
                      </option>
                      <option value="complaints">
                        {isEn
                          ? 'Complaints / Work Orders (Full tracking)'
                          : 'متابعة بلاغات وأوامر عمل (كامل أعمدة البلاغات)'}
                      </option>
                    </select>
                  </div>
                </div>

                <div className="space-y-1.5">
                  <div className="text-[11px] font-bold text-slate-700 dark:text-slate-300">
                    {isEn ? 'Template Columns:' : 'أعمدة القالب المطلوبة:'}
                  </div>
                  <div className="space-y-1.5 max-h-44 overflow-y-auto pe-1">
                    {scratchColumns.map((col, idx) => (
                      <div
                        key={col.uid}
                        className="flex flex-wrap sm:flex-nowrap items-center gap-1.5 rounded-lg bg-white/75 dark:bg-slate-900/75 border border-slate-200/70 dark:border-slate-700/70 px-2.5 py-1.5"
                      >
                        <input
                          type="text"
                          value={col.name}
                          onChange={(e) => {
                            const val = e.target.value;
                            setScratchColumns((prev) =>
                              prev.map((c, i) => (i === idx ? { ...c, name: val } : c))
                            );
                          }}
                          className="flex-1 min-w-[120px] rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-2 py-1 text-xs font-semibold"
                        />
                        <select
                          value={col.type}
                          onChange={(e) => {
                            const nextType = e.target.value as CustomColumnType;
                            setScratchColumns((prev) =>
                              prev.map((c, i) => (i === idx ? { ...c, type: nextType } : c))
                            );
                          }}
                          className="rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-2 py-1 text-[11px]"
                        >
                          <option value="text">{isEn ? 'Text' : 'نص'}</option>
                          <option value="number">{isEn ? 'Number' : 'رقم'}</option>
                          <option value="date">{isEn ? 'Date' : 'تاريخ'}</option>
                          <option value="time">{isEn ? 'Time' : 'وقت'}</option>
                          <option value="image">{isEn ? 'Photo' : 'صورة'}</option>
                        </select>
                        <button
                          type="button"
                          aria-label={isEn ? `Remove ${col.name}` : `حذف ${col.name}`}
                          onClick={() =>
                            setScratchColumns((prev) => prev.filter((_, i) => i !== idx))
                          }
                          className="p-1 text-slate-400 hover:text-rose-500 cursor-pointer shrink-0"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    ))}
                  </div>

                  <div className="flex flex-wrap items-center gap-1.5 pt-1">
                    <input
                      type="text"
                      data-testid="scratch-add-col-name-input"
                      value={scratchNewColName}
                      onChange={(e) => setScratchNewColName(e.target.value)}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter') {
                          e.preventDefault();
                          handleAddScratchColumn();
                        }
                      }}
                      placeholder={isEn ? 'New column name...' : 'اسم العمود الجديد (مثال: ملاحظات)...'}
                      className="flex-1 min-w-[140px] rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-2.5 py-1.5 text-xs"
                    />
                    <select
                      data-testid="scratch-add-col-type-select"
                      value={scratchNewColType}
                      onChange={(e) => setScratchNewColType(e.target.value as CustomColumnType)}
                      className="rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-2 py-1.5 text-xs"
                    >
                      <option value="text">{isEn ? 'Text (Auto)' : 'نص (أو استنتاج ذكي)'}</option>
                      <option value="number">{isEn ? 'Number' : 'رقم'}</option>
                      <option value="date">{isEn ? 'Date' : 'تاريخ'}</option>
                      <option value="time">{isEn ? 'Time' : 'وقت'}</option>
                      <option value="image">{isEn ? 'Photo' : 'صورة'}</option>
                    </select>
                    <button
                      type="button"
                      data-testid="scratch-add-col-btn"
                      onClick={handleAddScratchColumn}
                      className="inline-flex items-center gap-1 rounded-lg border border-emerald-500/40 bg-emerald-500/12 px-3 py-1.5 text-xs font-bold text-emerald-700 dark:text-emerald-300 cursor-pointer"
                    >
                      <Plus className="w-3.5 h-3.5" />
                      <span>{isEn ? 'Add Column' : 'إضافة عمود'}</span>
                    </button>
                  </div>
                </div>

                <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                  <label className="flex items-center gap-2 text-[11px] text-slate-600 dark:text-slate-300 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={scratchPublishToGallery}
                      onChange={(e) => setScratchPublishToGallery(e.target.checked)}
                      className="w-3.5 h-3.5 rounded accent-emerald-600"
                    />
                    <span>
                      {isEn
                        ? 'Also save to Shared Templates Gallery'
                        : 'حفظ القالب في المعرض المشترك أيضاً'}
                    </span>
                  </label>
                  <button
                    type="button"
                    data-testid="scratch-create-apply-btn"
                    onClick={() => void handleCreateScratchTemplate()}
                    className="accent-btn inline-flex items-center gap-1.5 rounded-xl px-4 py-2 text-xs font-bold text-white cursor-pointer"
                  >
                    <CheckCircle2 className="w-3.5 h-3.5" />
                    <span>
                      {isEn ? 'Create & Apply Template Now' : 'إنشاء وتطبيق القالب الآن'}
                    </span>
                  </button>
                </div>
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
                      disabled={!isDefaultWorkspaceHidden && !canHideReportsBoard(hasTemplateTabs ? 1 : 0)}
                      onClick={() => {
                        if (!isDefaultWorkspaceHidden) {
                          const ok = window.confirm(
                            isEn
                              ? 'Delete the Reports Board tab? This is only possible because another template board exists, and records stay preserved and restorable.'
                              : 'حذف تبويب «لوحة البلاغات»؟ هذا ممكن فقط لوجود قالب آخر، وستبقى السجلات محفوظة وقابلة للاستعادة.'
                          );
                          if (!ok) return;
                        }
                        onToggleDefaultWorkspaceHidden(!isDefaultWorkspaceHidden);
                      }}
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
                        ? 'Delete Reports Board Tab'
                        : 'حذف تبويب «لوحة البلاغات»'}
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
