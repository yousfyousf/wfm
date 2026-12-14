import React, { useEffect, useMemo, useRef, useState } from 'react';
import { ImagePlus, Trash2, Clock, AlertTriangle, Eye, Pencil, Droplets } from 'lucide-react';
import {
  DEFAULT_CONTRACTORS,
  DEFAULT_REPORT_TYPES,
  calculateAssignmentMinutes,
  evaluateDraftAlert,
  filterIssueSuggestions,
  normalizeCustomColumnType,
  type CustomColumn,
  type OneDriveSettings,
  type ReportDraft,
  type ReportRecord,
} from '../utils/reportLogic';
import { playResolvedAlertAudio } from '../utils/alertAudio';
import { CalendarDatePicker } from './CalendarDatePicker';
import { useLanguage } from '../utils/i18n';
import { resolveDynamicFormModel } from '../utils/dynamicTemplateForm';
import {
  FLOWMETER_PHOTO_CUSTOM_KEY,
  FLOWMETER_READING_CUSTOM_KEY,
  previewFlowmeterDraftDelta,
  resolveFlowmeterReadingColumnId,
} from '../utils/flowmeterLogic';

interface ReportFormProps {
  draft: ReportDraft;
  editingId: string | null;
  knownLocations: string[];
  knownReportIssues?: string[];
  knownAssignmentIssues?: string[];
  alertSettings: Pick<
    OneDriveSettings,
    | 'alertsEnabled'
    | 'maxDelayMinutesThreshold'
    | 'approachingMinutesWindow'
    | 'criticalAudioAlertsEnabled'
    | 'criticalAlertSoundType'
    | 'criticalRepeatEnabled'
    | 'alertAudioVolume'
    | 'customTypeAlerts'
  >;
  notifSoundEnabled?: boolean;
  validationErrors: string[];
  customColumns?: CustomColumn[];
  columnTitles?: Record<string, string>;
  hiddenColumns?: string[];
  programName?: string;
  templateCategory?: string;
  existingReports?: ReportRecord[];
  isFlowmeterMode?: boolean;
  flexibleWorkOrder?: boolean;
  duplicateWorkOrderRecord?: ReportRecord | null;
  onViewDuplicateRecord?: (rec: ReportRecord) => void;
  onEditDuplicateRecord?: (rec: ReportRecord) => void;
  onChange: (patch: Partial<ReportDraft>, isManualAssignDate?: boolean) => void;
  onSubmit: (e: React.FormEvent) => void;
  onReset: () => void;
}

function fileToResizedDataUrl(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      const img = new Image();
      img.onload = () => {
        const maxW = 360;
        const maxH = 260;
        let w = img.width;
        let h = img.height;
        const ratio = Math.min(maxW / w, maxH / h, 1);
        w = Math.round(w * ratio);
        h = Math.round(h * ratio);

        const canvas = document.createElement('canvas');
        canvas.width = w;
        canvas.height = h;
        const ctx = canvas.getContext('2d');
        if (!ctx) {
          resolve(String(reader.result));
          return;
        }
        ctx.drawImage(img, 0, 0, w, h);
        resolve(canvas.toDataURL('image/jpeg', 0.85));
      };
      img.onerror = () => resolve(String(reader.result));
      img.src = String(reader.result);
    };
    reader.onerror = () => reject(new Error('تعذر قراءة الصورة'));
    reader.readAsDataURL(file);
  });
}

export const ReportForm: React.FC<ReportFormProps> = ({
  draft,
  editingId,
  knownLocations,
  knownReportIssues = [],
  knownAssignmentIssues = [],
  alertSettings,
  notifSoundEnabled = true,
  validationErrors,
  customColumns = [],
  columnTitles = {},
  hiddenColumns = [],
  programName,
  templateCategory,
  existingReports = [],
  isFlowmeterMode = false,
  flexibleWorkOrder = false,
  duplicateWorkOrderRecord = null,
  onViewDuplicateRecord,
  onEditDuplicateRecord,
  onChange,
  onSubmit,
  onReset,
}) => {
  const { language, isRtl } = useLanguage();
  const isEn = language === 'en';
  const colLabel = (key: string, enDefault: string) => {
    const custom = columnTitles?.[key];
    if (custom && custom !== key) return custom;
    return isEn ? enDefault : key;
  };
  const formModel = useMemo(
    () =>
      resolveDynamicFormModel({
        programName,
        templateCategory,
        columnTitles,
        customColumns,
        hiddenColumns,
        forceFlowmeterMode: isFlowmeterMode,
      }),
    [programName, templateCategory, columnTitles, customColumns, hiddenColumns, isFlowmeterMode]
  );
  const flowmeterPreview = useMemo(
    () =>
      formModel.mode === 'flowmeter'
        ? previewFlowmeterDraftDelta(draft, existingReports, editingId, customColumns)
        : null,
    [formModel.mode, draft, existingReports, editingId, customColumns]
  );
  const readingColId = useMemo(
    () => resolveFlowmeterReadingColumnId(customColumns),
    [customColumns]
  );
  const extraVisibleCustomColumns = useMemo(() => {
    if (formModel.mode !== 'flowmeter') return formModel.visibleCustomColumns;
    return formModel.visibleCustomColumns.filter(
      (c) =>
        c.id !== FLOWMETER_READING_CUSTOM_KEY &&
        c.id !== FLOWMETER_PHOTO_CUSTOM_KEY &&
        c.id !== readingColId
    );
  }, [formModel.mode, formModel.visibleCustomColumns, readingColId]);
  const beforeInputRef = useRef<HTMLInputElement>(null);
  const afterInputRef = useRef<HTMLInputElement>(null);
  const locationContainerRef = useRef<HTMLDivElement>(null);
  const reportIssueContainerRef = useRef<HTMLDivElement>(null);
  const assignIssueContainerRef = useRef<HTMLDivElement>(null);
  const [locationFocused, setLocationFocused] = useState(false);
  const [reportIssueFocused, setReportIssueFocused] = useState(false);
  const [assignIssueFocused, setAssignIssueFocused] = useState(false);
  const [dropdownBounds, setDropdownBounds] = useState<{
    openAbove: boolean;
    maxHeight: number;
  }>({ openAbove: false, maxHeight: 192 });
  const lastDraftChimeSigRef = useRef<string>('');

  const locationSuggestions = useMemo(() => {
    if (!locationFocused || !knownLocations || knownLocations.length === 0) {
      return [];
    }
    const query = draft.location.trim().toLowerCase();
    if (!query) {
      return knownLocations.slice(0, 100);
    }
    const matches = knownLocations.filter((loc) =>
      loc.toLowerCase().includes(query)
    );
    if (matches.length === 1 && matches[0].trim().toLowerCase() === query) {
      return [];
    }
    return matches.slice(0, 100);
  }, [locationFocused, knownLocations, draft.location]);

  const reportIssueSuggestions = reportIssueFocused
    ? filterIssueSuggestions(knownReportIssues, draft.reportIssue)
    : [];
  const assignIssueSuggestions = assignIssueFocused
    ? filterIssueSuggestions(knownAssignmentIssues, draft.assignmentIssue)
    : [];

  const activeAnchoredField: 'location' | 'reportIssue' | 'assignIssue' | null =
    locationFocused && locationSuggestions.length > 0
      ? 'location'
      : reportIssueFocused && reportIssueSuggestions.length > 0
      ? 'reportIssue'
      : assignIssueFocused && assignIssueSuggestions.length > 0
      ? 'assignIssue'
      : null;

  useEffect(() => {
    if (!activeAnchoredField || typeof window === 'undefined') {
      return;
    }

    const getAnchorElement = () => {
      if (activeAnchoredField === 'location') return locationContainerRef.current;
      if (activeAnchoredField === 'reportIssue') return reportIssueContainerRef.current;
      return assignIssueContainerRef.current;
    };

    const recomputeBounds = () => {
      const container = getAnchorElement();
      if (!container) return;
      const rect = container.getBoundingClientRect();
      const vv = window.visualViewport;
      const viewportTop = vv ? vv.offsetTop : 0;
      const viewportHeight = vv ? vv.height : window.innerHeight;
      const viewportBottom = viewportTop + viewportHeight;

      const spaceBelow = Math.floor(viewportBottom - rect.bottom - 12);
      const spaceAbove = Math.floor(rect.top - viewportTop - 12);
      const shouldOpenAbove = spaceBelow < 112 && spaceAbove > spaceBelow;
      const available = shouldOpenAbove ? spaceAbove : spaceBelow;
      const maxHeight = Math.max(96, Math.min(208, available > 0 ? available : 160));

      setDropdownBounds((prev) =>
        prev.openAbove === shouldOpenAbove && prev.maxHeight === maxHeight
          ? prev
          : { openAbove: shouldOpenAbove, maxHeight }
      );
    };

    recomputeBounds();
    const vv = window.visualViewport;
    vv?.addEventListener('resize', recomputeBounds);
    vv?.addEventListener('scroll', recomputeBounds);
    window.addEventListener('resize', recomputeBounds);
    window.addEventListener('scroll', recomputeBounds, { passive: true, capture: true });

    return () => {
      vv?.removeEventListener('resize', recomputeBounds);
      vv?.removeEventListener('scroll', recomputeBounds);
      window.removeEventListener('resize', recomputeBounds);
      window.removeEventListener('scroll', recomputeBounds, true);
    };
  }, [activeAnchoredField]);

  const scrollFieldIntoVisualViewport = (el: HTMLElement | null) => {
    if (!el || typeof window === 'undefined') return;
    window.setTimeout(() => {
      if (typeof el.scrollIntoView === 'function') {
        el.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
      }
    }, 110);
  };

  const liveMinutes = calculateAssignmentMinutes(
    draft.operationDate,
    draft.operationStartTime,
    draft.assignmentDate,
    draft.assignmentTime
  );
  const liveDraftAlert = evaluateDraftAlert(draft, alertSettings);

  useEffect(() => {
    if (!liveDraftAlert) {
      lastDraftChimeSigRef.current = '';
      return;
    }
    if (liveDraftAlert.delayTier !== 'critical_breach') {
      return;
    }
    const sig = `${draft.workOrder}|${liveDraftAlert.delayTier}|${liveMinutes ?? ''}`;
    if (lastDraftChimeSigRef.current === sig) return;
    lastDraftChimeSigRef.current = sig;
    playResolvedAlertAudio({
      alert: {
        id: `draft_${draft.workOrder || 'new'}`,
        workOrder: draft.workOrder,
        reportType: draft.reportType,
        priority: 'high',
        severity: 'exceeded',
        delayMinutes: liveMinutes ?? (alertSettings.maxDelayMinutesThreshold || 15) + 1,
        delayTier: 'critical_breach',
      },
      settings: {
        ...alertSettings,
        criticalRepeatEnabled: false,
      },
      masterSoundEnabled: notifSoundEnabled,
    });
  }, [liveDraftAlert, draft.workOrder, draft.reportType, liveMinutes, alertSettings, notifSoundEnabled]);

  const handleImagePick = async (
    slot: 'before' | 'after',
    file: File | undefined
  ) => {
    if (!file) return;
    const dataUrl = await fileToResizedDataUrl(file);
    if (slot === 'before') {
      onChange({ beforeImageDataUrl: dataUrl, beforeImageName: file.name });
    } else {
      onChange({ afterImageDataUrl: dataUrl, afterImageName: file.name });
    }
  };

  return (
    <section
      id="report-form"
      dir={isRtl ? 'rtl' : 'ltr'}
      data-action="new-report"
      aria-labelledby="form-heading"
      className="glass-surface rounded-2xl p-4 sm:p-5 transition-colors"
    >
      <div className="flex flex-wrap items-center justify-between gap-3 sm:gap-4 pb-4 mb-4 border-b border-slate-200/70 dark:border-white/10">
        <div className="min-w-0">
          <h2 id="form-heading" className="text-base font-bold text-slate-900 dark:text-slate-100 flex items-center gap-2">
            {formModel.mode === 'flowmeter' && (
              <Droplets className="w-4 h-4 text-sky-600 dark:text-sky-400 shrink-0" aria-hidden="true" />
            )}
            <span>
              {formModel.mode === 'flowmeter'
                ? editingId
                  ? isEn
                    ? 'Edit Flowmeter Reading'
                    : 'تعديل قراءة الفولوميتر'
                  : isEn
                  ? 'Flowmeter Reading & Water Distribution Form'
                  : 'نموذج تسجيل قراءة الفولوميتر وتوزيع المياه'
                : editingId
                ? isEn
                  ? 'Edit Selected Report'
                  : 'تعديل بيانات البلاغ المحدد'
                : formModel.mode === 'custom_template'
                ? isEn
                  ? `Dynamic Entry Form — ${programName || 'Template'}`
                  : `نموذج الإدخال الديناميكي${programName ? ` — ${programName}` : ''}`
                : isEn
                ? 'New Report Registration Form'
                : 'نموذج تسجيل بلاغ جديد'}
            </span>
          </h2>
          <p className="text-xs text-slate-600 dark:text-slate-400 mt-0.5">
            {formModel.mode === 'flowmeter'
              ? isEn
                ? 'Leave reading empty for automatic Carry-Forward (Qty = 0). Total consumption sums daily deltas automatically.'
                : 'اترك القراءة فارغة للترحيل التلقائي (الكمية = 0)، ويُحسب إجمالي TOTAL من الفروقات اليومية تلقائياً.'
              : isEn
              ? 'Fields adapt dynamically to active template & columns · Fields marked with (*) are required'
              : 'يتكيّف النموذج تلقائياً مع القالب والأعمدة النشطة · الحقول المعلّمة بـ (*) إلزامية'}
          </p>
        </div>

        {formModel.mode === 'flowmeter' && flowmeterPreview ? (
          <div
            data-testid="flowmeter-live-delta-badge"
            className={`flex flex-wrap items-center gap-2.5 rounded-xl px-3.5 py-2 shrink-0 border text-xs ${
              flowmeterPreview.isNegativeWarning
                ? 'border-rose-400/60 bg-rose-500/12 text-rose-800 dark:text-rose-200'
                : 'glass-subtle border-sky-400/40 text-slate-800 dark:text-slate-100'
            }`}
          >
            <span>
              {isEn ? 'Prev. Carried:' : 'القراءة السابقة المرحلة:'}{' '}
              <strong className="font-mono-num">
                {flowmeterPreview.previousReading !== null ? flowmeterPreview.previousReading : '—'}
              </strong>
            </span>
            <span className="opacity-40">|</span>
            <span>
              {isEn ? 'Daily Qty:' : 'الكمية اليومية:'}{' '}
              <strong
                className={`font-mono-num ${
                  flowmeterPreview.isNegativeWarning
                    ? 'text-rose-600 dark:text-rose-400'
                    : 'text-emerald-700 dark:text-emerald-400'
                }`}
              >
                {flowmeterPreview.expectedQuantity !== null ? flowmeterPreview.expectedQuantity : 0}
              </strong>
            </span>
            {flowmeterPreview.isCarriedForwardIfEmpty && (
              <span className="rounded bg-amber-500/20 px-1.5 py-0.5 text-[10px] font-bold text-amber-800 dark:text-amber-300">
                {isEn ? 'Auto Carry-Forward' : 'ترحيل تلقائي'}
              </span>
            )}
          </div>
        ) : (
          (formModel.isCoreVisible('تاريخ الإسناد') || formModel.isCoreVisible('وقت إسناد العملية')) && (
            <div className="flex items-center gap-2 glass-subtle rounded-xl px-3.5 py-2 shrink-0">
              <Clock className="w-4 h-4 text-[#1E3A5F] dark:text-sky-400" aria-hidden="true" />
              <span className="text-xs font-medium text-slate-600 dark:text-slate-300">
                {isEn ? 'Assign Velocity:' : 'التسجيل & للإسناد:'}
              </span>
              <span
                data-testid="live-delay-minutes"
                className="font-mono-num text-sm font-bold text-[#1E3A5F] dark:text-sky-400"
              >
                {liveMinutes !== null
                  ? `${liveMinutes} ${isEn ? 'min' : 'دقيقة'}`
                  : isEn ? '-- min' : '-- دقيقة'}
              </span>
            </div>
          )
        )}
      </div>

      {validationErrors.length > 0 && (
        <div
          role="alert"
          className="mb-4 rounded-lg border border-red-200 dark:border-red-900/60 bg-red-50 dark:bg-red-950/50 px-4 py-3 text-xs text-red-800 dark:text-red-200 space-y-1"
        >
          {validationErrors.map((err, i) => (
            <div key={i}>• {err}</div>
          ))}
        </div>
      )}

      {duplicateWorkOrderRecord && (
        <div
          role="alert"
          data-testid="duplicate-work-order-banner"
          className="mb-4 rounded-xl border border-amber-300 dark:border-amber-700 bg-amber-50/90 dark:bg-amber-950/50 px-4 py-3 text-xs text-amber-950 dark:text-amber-100 space-y-2.5"
        >
          <div className="flex items-start gap-2.5">
            <AlertTriangle className="w-4 h-4 text-amber-600 dark:text-amber-400 shrink-0 mt-0.5" aria-hidden="true" />
            <div className="min-w-0 flex-1 space-y-1">
              <div className="font-bold text-amber-900 dark:text-amber-100">
                {isEn ? 'Notice: Work Order ' : 'تنبيه: رقم أمر العمل '}
                <span dir="ltr" className="font-mono-num underline">
                  {duplicateWorkOrderRecord.workOrder}
                </span>{' '}
                {isEn ? 'is already registered and cannot be duplicated.' : 'مسجل مسبقاً ولن يتم تسجيله مرة أخرى.'}
              </div>
              <div className="text-[11px] text-amber-800 dark:text-amber-200 flex flex-wrap items-center gap-x-3 gap-y-0.5">
                <span>{colLabel('المقاول', 'Contractor')}: <strong>{duplicateWorkOrderRecord.contractor}</strong></span>
                <span>{colLabel('نوع البلاغ', 'Report Type')}: <strong>{duplicateWorkOrderRecord.reportType}</strong></span>
                <span>{colLabel('الموقع', 'Location')}: <strong>{duplicateWorkOrderRecord.location}</strong></span>
                <span>{colLabel('تاريخ العملية', 'Date')}: <strong className="font-mono-num">{duplicateWorkOrderRecord.operationDate}</strong></span>
                <span>{isEn ? 'Delay' : 'مدة الإسناد'}: <strong className="font-mono-num">{duplicateWorkOrderRecord.assignmentDelayMinutes} {isEn ? 'min' : 'دقيقة'}</strong></span>
              </div>
            </div>
          </div>
          <div className="flex flex-wrap items-center gap-2 pt-0.5">
            <span className="text-[11px] font-semibold text-amber-900 dark:text-amber-200">
              {isEn ? 'Open the existing report instead of registering a duplicate?' : 'هل ترغب في فتح البلاغ المسجل بدلاً من إعادة تسجيله؟'}
            </span>
            {onViewDuplicateRecord && (
              <button
                type="button"
                data-testid="duplicate-view-btn"
                onClick={() => onViewDuplicateRecord(duplicateWorkOrderRecord)}
                className="inline-flex items-center gap-1.5 rounded-lg border border-amber-400 dark:border-amber-600 bg-white dark:bg-slate-900 px-3 py-1.5 text-[11px] font-bold text-amber-900 dark:text-amber-200 hover:bg-amber-100 dark:hover:bg-amber-900/60 transition-colors"
              >
                <Eye className="w-3.5 h-3.5" aria-hidden="true" />
                {isEn ? 'View Existing' : 'عرض الطلب المسجل'}
              </button>
            )}
            {onEditDuplicateRecord && (
              <button
                type="button"
                data-testid="duplicate-edit-btn"
                onClick={() => onEditDuplicateRecord(duplicateWorkOrderRecord)}
                className="inline-flex items-center gap-1.5 rounded-lg bg-[#1E3A5F] px-3 py-1.5 text-[11px] font-bold text-white hover:bg-[#162D4A] transition-colors"
              >
                <Pencil className="w-3.5 h-3.5" aria-hidden="true" />
                {isEn ? 'Open for Edit' : 'فتح الطلب للتعديل'}
              </button>
            )}
          </div>
        </div>
      )}

      {liveDraftAlert && (
        <div
          role="status"
          data-testid="live-draft-alert"
          className="mb-4 flex items-center gap-2 rounded-lg border border-red-200 dark:border-red-900/60 bg-red-50 dark:bg-red-950/50 px-4 py-2.5 text-xs font-semibold text-red-800 dark:text-red-200"
        >
          <AlertTriangle className="w-4 h-4 shrink-0" aria-hidden="true" />
          <span>{liveDraftAlert.message}</span>
        </div>
      )}

      <form onSubmit={onSubmit} className="space-y-4">
        {formModel.mode === 'flowmeter' ? (
          <div data-testid="flowmeter-entry-form" className="space-y-4">
            {flowmeterPreview?.isNegativeWarning && (
              <div
                role="alert"
                data-testid="flowmeter-negative-warning"
                className="flex items-center gap-2 rounded-xl border border-rose-300 dark:border-rose-800 bg-rose-50 dark:bg-rose-950/50 px-3.5 py-2.5 text-xs font-semibold text-rose-800 dark:text-rose-200"
              >
                <AlertTriangle className="w-4 h-4 text-rose-600 shrink-0" />
                <span>
                  {isEn
                    ? `Warning: Current reading (${flowmeterPreview.currentReading}) is lower than previous carried-forward reading (${flowmeterPreview.previousReading}). Daily quantity is negative (${flowmeterPreview.expectedQuantity}).`
                    : `تنبيه: القراءة المدخلة (${flowmeterPreview.currentReading}) أقل من القراءة السابقة المرحلة (${flowmeterPreview.previousReading}) — الكمية المحتسبة (${flowmeterPreview.expectedQuantity}). يرجى التحقق!`}
                </span>
              </div>
            )}
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
              {/* Date */}
              <div>
                <label
                  htmlFor="field-op-date"
                  className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5"
                >
                  {colLabel('تاريخ العملية', 'Reading Date')} * (DD-MM-YYYY)
                </label>
                <CalendarDatePicker
                  id="field-op-date"
                  label={colLabel('تاريخ العملية', 'Reading Date')}
                  value={draft.operationDate}
                  onChange={(nextDate) => onChange({ operationDate: nextDate })}
                  showTodayButton
                />
              </div>

              {/* Location / City / Village */}
              <div ref={locationContainerRef} className="relative">
                <label
                  htmlFor="field-location"
                  className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5"
                >
                  {colLabel('الموقع', 'Location / City / Village')} * ({isEn ? 'Autocomplete' : 'المدينة / القرية'})
                </label>
                <input
                  id="field-location"
                  autoComplete="off"
                  role="combobox"
                  aria-expanded={locationSuggestions.length > 0}
                  aria-autocomplete="list"
                  aria-controls="location-suggestions-listbox"
                  value={draft.location}
                  onFocus={(e) => {
                    setLocationFocused(true);
                    scrollFieldIntoVisualViewport(e.currentTarget);
                  }}
                  onBlur={() => setLocationFocused(false)}
                  onKeyDown={(e) => {
                    if (e.key === 'Escape') {
                      setLocationFocused(false);
                    }
                  }}
                  onChange={(e) => {
                    onChange({ location: e.target.value });
                    if (!locationFocused) setLocationFocused(true);
                  }}
                  className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-3 py-2 text-sm text-slate-900 dark:text-slate-100 focus:border-[#1E3A5F] dark:focus:border-sky-500 focus:outline-none focus:ring-2 focus:ring-[#1E3A5F]/15"
                  placeholder={isEn ? 'e.g., Al-Ghazalah...' : 'مثال: الغزالة، حائل...'}
                />
                {locationSuggestions.length > 0 && (
                  <div
                    id="location-suggestions-listbox"
                    role="listbox"
                    data-testid="location-suggestions-listbox"
                    data-placement={dropdownBounds.openAbove ? 'top' : 'bottom'}
                    style={{ maxHeight: `${dropdownBounds.maxHeight}px` }}
                    className={`absolute inset-x-0 ${
                      dropdownBounds.openAbove ? 'bottom-full mb-1' : 'top-full mt-1'
                    } z-40 overflow-y-auto overscroll-contain rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 shadow-xl py-1`}
                  >
                    {locationSuggestions.map((loc) => (
                      <button
                        key={loc}
                        type="button"
                        role="option"
                        aria-selected={draft.location.trim() === loc}
                        onMouseDown={(e) => e.preventDefault()}
                        onClick={() => {
                          onChange({ location: loc });
                          setLocationFocused(false);
                        }}
                        className={`w-full px-3 py-2 text-xs ${
                          isEn ? 'text-left' : 'text-right'
                        } text-slate-800 dark:text-slate-100 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors truncate`}
                      >
                        {loc}
                      </button>
                    ))}
                  </div>
                )}
              </div>

              {/* Current Flowmeter Reading */}
              <div>
                <label
                  htmlFor="field-flowmeter-reading"
                  className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5"
                >
                  {isEn ? 'Current Flowmeter Reading' : 'قراءة الفولوميتر الحالية'} ({isEn ? 'Optional = Carry-Forward' : 'فارغ = ترحيل تلقائي'})
                </label>
                <input
                  id="field-flowmeter-reading"
                  data-testid="flowmeter-reading-input"
                  type="number"
                  step="any"
                  dir="ltr"
                  inputMode="decimal"
                  value={
                    draft.customValues?.[FLOWMETER_READING_CUSTOM_KEY] ??
                    (readingColId ? draft.customValues?.[readingColId] : undefined) ??
                    ''
                  }
                  onChange={(e) => {
                    const nextVal = e.target.value;
                    const nextCustom: Record<string, string> = {
                      ...(draft.customValues || {}),
                      [FLOWMETER_READING_CUSTOM_KEY]: nextVal,
                    };
                    if (readingColId && readingColId !== FLOWMETER_READING_CUSTOM_KEY) {
                      nextCustom[readingColId] = nextVal;
                    }
                    onChange({ customValues: nextCustom });
                  }}
                  className="w-full font-mono-num text-left rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-3 py-2 text-sm text-slate-900 dark:text-slate-100 focus:border-[#1E3A5F] dark:focus:border-sky-500 focus:outline-none focus:ring-2 focus:ring-[#1E3A5F]/15"
                  placeholder={
                    flowmeterPreview?.previousReading !== null && flowmeterPreview?.previousReading !== undefined
                      ? `${isEn ? 'Prev:' : 'السابقة:'} ${flowmeterPreview.previousReading}`
                      : '1000'
                  }
                />
              </div>

              {/* Notes */}
              <div>
                <label
                  htmlFor="field-report-issue"
                  className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5"
                >
                  {isEn ? 'Reading Notes (Optional)' : 'ملاحظات القراءة (اختياري)'}
                </label>
                <input
                  id="field-report-issue"
                  value={draft.reportIssue}
                  onChange={(e) => onChange({ reportIssue: e.target.value })}
                  className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-3 py-2 text-sm text-slate-900 dark:text-slate-100 focus:border-[#1E3A5F] dark:focus:border-sky-500 focus:outline-none focus:ring-2 focus:ring-[#1E3A5F]/15"
                  placeholder={isEn ? 'Optional operational note...' : 'أي ملاحظة عن العداد أو الضخ...'}
                />
              </div>
            </div>
          </div>
        ) : (
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
          {/* المقاول */}
          {formModel.isCoreVisible('المقاول') && (
          <div>
            <label
              htmlFor="field-contractor"
              className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5"
            >
              {colLabel('المقاول', 'Contractor')} *
            </label>
            <input
              id="field-contractor"
              list="contractors-list"
              value={draft.contractor}
              onChange={(e) => onChange({ contractor: e.target.value })}
              className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-3 py-2 text-sm text-slate-900 dark:text-slate-100 placeholder:text-slate-400 dark:placeholder:text-slate-500 focus:border-[#1E3A5F] dark:focus:border-sky-500 focus:outline-none focus:ring-2 focus:ring-[#1E3A5F]/15 dark:focus:ring-sky-500/20"
              placeholder={
                columnTitles?.['المقاول'] && columnTitles['المقاول'] !== 'المقاول'
                  ? (isEn ? `Enter ${columnTitles['المقاول']}...` : `أدخل ${columnTitles['المقاول']}...`)
                  : (isEn ? 'Enter contractor...' : 'الخريف')
              }
            />
            <datalist id="contractors-list">
              {DEFAULT_CONTRACTORS.map((c) => (
                <option key={c} value={c} />
              ))}
            </datalist>
          </div>
          )}

          {/* نوع البلاغ */}
          {formModel.isCoreVisible('نوع البلاغ') && (
          <div>
            <label
              htmlFor="field-report-type"
              className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5"
            >
              {colLabel('نوع البلاغ', 'Report Type')} *
            </label>
            <input
              id="field-report-type"
              list="report-types-list"
              value={draft.reportType}
              onChange={(e) => onChange({ reportType: e.target.value })}
              className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-3 py-2 text-sm text-slate-900 dark:text-slate-100 placeholder:text-slate-400 dark:placeholder:text-slate-500 focus:border-[#1E3A5F] dark:focus:border-sky-500 focus:outline-none focus:ring-2 focus:ring-[#1E3A5F]/15 dark:focus:ring-sky-500/20"
              placeholder={
                columnTitles?.['نوع البلاغ'] && columnTitles['نوع البلاغ'] !== 'نوع البلاغ'
                  ? (isEn ? `Choose or type ${columnTitles['نوع البلاغ']}` : `اختر أو اكتب ${columnTitles['نوع البلاغ']}`)
                  : (isEn ? 'Choose or type report type' : 'اختر أو اكتب نوع البلاغ')
              }
            />
            <datalist id="report-types-list">
              {DEFAULT_REPORT_TYPES.map((t) => (
                <option key={t} value={t} />
              ))}
            </datalist>
          </div>
          )}

          {/* الموقع */}
          {formModel.isCoreVisible('الموقع') && (
          <div ref={locationContainerRef} className="relative">
            <label
              htmlFor="field-location"
              dir={isRtl ? 'rtl' : 'ltr'}
              className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5"
            >
              <span>{`${colLabel('الموقع', 'Location')} * (${isEn ? 'Autocomplete' : 'إكمال تلقائي'})`}</span>
            </label>
            <input
              id="field-location"
              autoComplete="off"
              role="combobox"
              aria-expanded={locationSuggestions.length > 0}
              aria-autocomplete="list"
              aria-controls="location-suggestions-listbox"
              value={draft.location}
              onFocus={(e) => {
                setLocationFocused(true);
                scrollFieldIntoVisualViewport(e.currentTarget);
              }}
              onBlur={() => setLocationFocused(false)}
              onKeyDown={(e) => {
                if (e.key === 'Escape') {
                  setLocationFocused(false);
                }
              }}
              onChange={(e) => {
                onChange({ location: e.target.value });
                if (!locationFocused) setLocationFocused(true);
              }}
              className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-3 py-2 text-sm text-slate-900 dark:text-slate-100 placeholder:text-slate-400 dark:placeholder:text-slate-500 focus:border-[#1E3A5F] dark:focus:border-sky-500 focus:outline-none focus:ring-2 focus:ring-[#1E3A5F]/15 dark:focus:ring-sky-500/20"
              placeholder={
                columnTitles?.['الموقع'] && columnTitles['الموقع'] !== 'الموقع'
                  ? (isEn ? `Enter ${columnTitles['الموقع']}...` : `أدخل ${columnTitles['الموقع']}...`)
                  : (isEn ? 'e.g., North Sector, Main Zone...' : 'مثال: حائل، الشملي، الشنان...')
              }
            />
            {locationSuggestions.length > 0 && (
              <div
                id="location-suggestions-listbox"
                role="listbox"
                data-testid="location-suggestions-listbox"
                data-placement={dropdownBounds.openAbove ? 'top' : 'bottom'}
                style={{ maxHeight: `${dropdownBounds.maxHeight}px` }}
                className={`absolute inset-x-0 ${
                  dropdownBounds.openAbove ? 'bottom-full mb-1' : 'top-full mt-1'
                } z-40 overflow-y-auto overscroll-contain rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 shadow-xl py-1`}
              >
                {locationSuggestions.map((loc) => (
                  <button
                    key={loc}
                    type="button"
                    role="option"
                    aria-selected={draft.location.trim() === loc}
                    onMouseDown={(e) => e.preventDefault()}
                    onClick={() => {
                      onChange({ location: loc });
                      setLocationFocused(false);
                    }}
                    className={`w-full px-3 py-2 text-xs ${
                      isEn ? 'text-left' : 'text-right'
                    } text-slate-800 dark:text-slate-100 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors truncate`}
                  >
                    {loc}
                  </button>
                ))}
              </div>
            )}
          </div>
          )}

          {/* أمر العمل \ العملية */}
          {formModel.isCoreVisible('أمر العمل \\ العملية') && (
          <div>
            <div className="flex items-center justify-between mb-1.5">
              <label
                htmlFor="field-work-order"
                className="block text-xs font-semibold text-slate-700 dark:text-slate-300"
              >
                {colLabel('أمر العمل \\ العملية', 'Work Order / Process')} *
              </label>
              <span className="font-mono-num text-[11px] text-slate-500 dark:text-slate-400">
                {flexibleWorkOrder ? `${draft.workOrder.length} ${isEn ? 'chars' : 'حرف'}` : `${draft.workOrder.length}/14`}
              </span>
            </div>
            <input
              id="field-work-order"
              dir="ltr"
              inputMode={flexibleWorkOrder ? 'text' : 'numeric'}
              maxLength={flexibleWorkOrder ? 40 : 14}
              value={draft.workOrder}
              onChange={(e) =>
                onChange({
                  workOrder: flexibleWorkOrder
                    ? e.target.value
                    : e.target.value.replace(/\D/g, ''),
                })
              }
              className={`w-full font-mono-num text-left rounded-lg border px-3 py-2 text-sm text-slate-900 dark:text-slate-100 placeholder:text-slate-400 dark:placeholder:text-slate-500 focus:outline-none focus:ring-2 ${
                duplicateWorkOrderRecord
                  ? 'border-amber-500 dark:border-amber-500 bg-amber-50/50 dark:bg-amber-950/20 focus:border-amber-600 focus:ring-amber-500/20'
                  : 'border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 focus:border-[#1E3A5F] dark:focus:border-sky-500 focus:ring-[#1E3A5F]/15 dark:focus:ring-sky-500/20'
              }`}
              placeholder={
                columnTitles?.['أمر العمل \\ العملية'] &&
                columnTitles['أمر العمل \\ العملية'] !== 'أمر العمل \\ العملية'
                  ? (isEn ? `Enter ${columnTitles['أمر العمل \\ العملية']}...` : `أدخل ${columnTitles['أمر العمل \\ العملية']}...`)
                  : '15027062015550'
              }
            />
            {duplicateWorkOrderRecord && (
              <p className="mt-1 text-[11px] font-semibold text-amber-800 dark:text-amber-300">
                {isEn
                  ? `Already exists (${duplicateWorkOrderRecord.location} · ${duplicateWorkOrderRecord.operationDate})`
                  : `الرقم موجود مسبقاً (${duplicateWorkOrderRecord.location} · ${duplicateWorkOrderRecord.operationDate})`}
              </p>
            )}
          </div>
          )}

          {/* تاريخ العملية */}
          {formModel.isCoreVisible('تاريخ العملية') && (
          <div>
            <label
              htmlFor="field-op-date"
              className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5"
            >
              {colLabel('تاريخ العملية', 'Operation Date')} * (DD-MM-YYYY)
            </label>
            <CalendarDatePicker
              id="field-op-date"
              label={colLabel('تاريخ العملية', 'Operation Date')}
              value={draft.operationDate}
              onChange={(nextDate) => onChange({ operationDate: nextDate })}
              showTodayButton
            />
          </div>
          )}

          {/* وقت بدء العملية */}
          {formModel.isCoreVisible('وقت بدء العملية') && (
          <div>
            <label
              htmlFor="field-op-time"
              className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5"
            >
              {colLabel('وقت بدء العملية', 'Start Time')} * ({isEn ? '24h HH:MM' : '24 ساعة HH:MM'})
            </label>
            <input
              id="field-op-time"
              dir="ltr"
              maxLength={5}
              value={draft.operationStartTime}
              onChange={(e) => onChange({ operationStartTime: e.target.value })}
              className="w-full font-mono-num text-center rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-3 py-2 text-sm text-slate-900 dark:text-slate-100 placeholder:text-slate-400 dark:placeholder:text-slate-500 focus:border-[#1E3A5F] dark:focus:border-sky-500 focus:outline-none focus:ring-2 focus:ring-[#1E3A5F]/15 dark:focus:ring-sky-500/20"
              placeholder="08:15"
            />
          </div>
          )}

          {/* وقت الاستلام بالواتساب */}
          {formModel.isCoreVisible('وقت الاستلام بالواتساب') && (
          <div>
            <label
              htmlFor="field-wa-time"
              dir={isRtl ? 'rtl' : 'ltr'}
              className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5"
            >
              <span>{`${colLabel('وقت الاستلام بالواتساب', 'WhatsApp Received Time')} (${isEn ? 'Optional' : 'اختياري'})`}</span>
            </label>
            <input
              id="field-wa-time"
              dir="ltr"
              maxLength={5}
              value={draft.whatsappReceivedTime}
              onChange={(e) => onChange({ whatsappReceivedTime: e.target.value })}
              className="w-full font-mono-num text-center rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-3 py-2 text-sm text-slate-900 dark:text-slate-100 placeholder:text-slate-400 dark:placeholder:text-slate-500 focus:border-[#1E3A5F] dark:focus:border-sky-500 focus:outline-none focus:ring-2 focus:ring-[#1E3A5F]/15 dark:focus:ring-sky-500/20"
              placeholder="HH:MM"
            />
          </div>
          )}

          {/* تاريخ الإسناد */}
          {formModel.isCoreVisible('تاريخ الإسناد') && (
          <div>
            <label
              htmlFor="field-assign-date"
              className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5"
            >
              {colLabel('تاريخ الإسناد', 'Assignment Date')} * (DD-MM-YYYY)
            </label>
            <CalendarDatePicker
              id="field-assign-date"
              label={colLabel('تاريخ الإسناد', 'Assignment Date')}
              value={draft.assignmentDate}
              onChange={(nextDate) => onChange({ assignmentDate: nextDate }, true)}
            />
          </div>
          )}

          {/* وقت إسناد العملية */}
          {formModel.isCoreVisible('وقت إسناد العملية') && (
          <div>
            <label
              htmlFor="field-assign-time"
              className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5"
            >
              {colLabel('وقت إسناد العملية', 'Assignment Time')} * ({isEn ? '24h HH:MM' : '24 ساعة HH:MM'})
            </label>
            <input
              id="field-assign-time"
              dir="ltr"
              maxLength={5}
              value={draft.assignmentTime}
              onChange={(e) => onChange({ assignmentTime: e.target.value })}
              className="w-full font-mono-num text-center rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-3 py-2 text-sm text-slate-900 dark:text-slate-100 placeholder:text-slate-400 dark:placeholder:text-slate-500 focus:border-[#1E3A5F] dark:focus:border-sky-500 focus:outline-none focus:ring-2 focus:ring-[#1E3A5F]/15 dark:focus:ring-sky-500/20"
              placeholder="08:47"
            />
          </div>
          )}

          {/* مشكلة البلاغ */}
          {formModel.isCoreVisible('مشكلة البلاغ') && (
          <div ref={reportIssueContainerRef} className="relative">
            <label
              htmlFor="field-report-issue"
              dir={isRtl ? 'rtl' : 'ltr'}
              className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5"
            >
              <span>{`${colLabel('مشكلة البلاغ', 'Report Issue')} (${isEn ? 'Editable' : 'قابل للكتابة'})`}</span>
            </label>
            <input
              id="field-report-issue"
              autoComplete="off"
              role="combobox"
              aria-expanded={reportIssueSuggestions.length > 0}
              aria-autocomplete="list"
              aria-controls="report-issue-suggestions-listbox"
              value={draft.reportIssue}
              onFocus={(e) => {
                setReportIssueFocused(true);
                scrollFieldIntoVisualViewport(e.currentTarget);
              }}
              onBlur={() => setReportIssueFocused(false)}
              onKeyDown={(e) => {
                if (e.key === 'Escape') {
                  setReportIssueFocused(false);
                }
              }}
              onChange={(e) => {
                onChange({ reportIssue: e.target.value });
                if (!reportIssueFocused) setReportIssueFocused(true);
              }}
              className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-3 py-2 text-sm text-slate-900 dark:text-slate-100 placeholder:text-slate-400 dark:placeholder:text-slate-500 focus:border-[#1E3A5F] dark:focus:border-sky-500 focus:outline-none focus:ring-2 focus:ring-[#1E3A5F]/15 dark:focus:ring-sky-500/20"
              placeholder={
                columnTitles?.['مشكلة البلاغ'] && columnTitles['مشكلة البلاغ'] !== 'مشكلة البلاغ'
                  ? (isEn ? `Enter ${columnTitles['مشكلة البلاغ']} (or leave blank)` : `أدخل ${columnTitles['مشكلة البلاغ']} (أو اتركه فارغاً)`)
                  : (isEn ? 'Enter report issue (or leave blank)' : 'اكتب مشكلة البلاغ (أو اتركه فارغاً)')
              }
            />
            {reportIssueSuggestions.length > 0 && (
              <div
                id="report-issue-suggestions-listbox"
                role="listbox"
                data-testid="report-issue-suggestions"
                data-placement={dropdownBounds.openAbove ? 'top' : 'bottom'}
                style={{ maxHeight: `${dropdownBounds.maxHeight}px` }}
                className={`absolute inset-x-0 ${
                  dropdownBounds.openAbove ? 'bottom-full mb-1' : 'top-full mt-1'
                } z-40 overflow-y-auto overscroll-contain rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 shadow-xl py-1`}
              >
                {reportIssueSuggestions.map((item) => (
                  <button
                    key={item}
                    type="button"
                    role="option"
                    aria-selected={draft.reportIssue.trim() === item}
                    onMouseDown={(e) => e.preventDefault()}
                    onClick={() => {
                      onChange({ reportIssue: item });
                      setReportIssueFocused(false);
                    }}
                    className={`w-full px-3 py-2 text-xs ${
                      isEn ? 'text-left' : 'text-right'
                    } text-slate-800 dark:text-slate-100 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors truncate`}
                  >
                    {item}
                  </button>
                ))}
              </div>
            )}
          </div>
          )}

          {/* مشكلة الإسناد */}
          {formModel.isCoreVisible('مشكلة الإسناد') && (
          <div className="lg:col-span-2 relative">
            {(() => {
              const effectiveThreshold = Math.min(
                15,
                alertSettings.maxDelayMinutesThreshold > 0
                  ? alertSettings.maxDelayMinutesThreshold
                  : 15
              );
              const isOverThreshold =
                liveMinutes !== null && liveMinutes > effectiveThreshold;
              const missingReason =
                isOverThreshold && !draft.assignmentIssue.trim();
              const assignIssueTitle = colLabel('مشكلة الإسناد', 'Assignment Issue');
              return (
                <>
                  <label
                    htmlFor="field-assign-issue"
                    className={`block text-xs font-semibold mb-1.5 ${
                      missingReason
                        ? 'text-red-700 dark:text-red-400'
                        : 'text-slate-700 dark:text-slate-300'
                    }`}
                  >
                    {isOverThreshold
                      ? (isEn
                          ? `Why did it exceed ${effectiveThreshold} min? (${assignIssueTitle}) *`
                          : `لماذا تجاوز ${effectiveThreshold} دقيقة؟ (${assignIssueTitle}) *`)
                      : (isEn
                          ? `${assignIssueTitle} (Editable — optional under ${effectiveThreshold}m)`
                          : `${assignIssueTitle} (قابل للكتابة — اختياري حتى ${effectiveThreshold} د)`)}
                  </label>
                  <div ref={assignIssueContainerRef} className="relative">
                    <input
                      id="field-assign-issue"
                      autoComplete="off"
                      role="combobox"
                      aria-expanded={assignIssueSuggestions.length > 0}
                      aria-autocomplete="list"
                      aria-controls="assign-issue-suggestions-listbox"
                      value={draft.assignmentIssue}
                      onFocus={(e) => {
                        setAssignIssueFocused(true);
                        scrollFieldIntoVisualViewport(e.currentTarget);
                      }}
                      onBlur={() => setAssignIssueFocused(false)}
                      onKeyDown={(e) => {
                        if (e.key === 'Escape') {
                          setAssignIssueFocused(false);
                        }
                      }}
                      onChange={(e) => {
                        onChange({ assignmentIssue: e.target.value });
                        if (!assignIssueFocused) setAssignIssueFocused(true);
                      }}
                      className={`w-full rounded-lg border px-3 py-2 text-sm text-slate-900 dark:text-slate-100 placeholder:text-slate-400 dark:placeholder:text-slate-500 focus:outline-none focus:ring-2 ${
                        missingReason
                          ? 'border-amber-400 dark:border-amber-500 bg-amber-50/40 dark:bg-amber-950/20 focus:border-amber-600 focus:ring-amber-500/20'
                          : 'border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 focus:border-[#1E3A5F] dark:focus:border-sky-500 focus:ring-[#1E3A5F]/15 dark:focus:ring-sky-500/20'
                      }`}
                      placeholder={
                        isOverThreshold
                          ? (isEn
                              ? `Required: Enter reason for exceeding ${effectiveThreshold} min...`
                              : `إلزامي: اكتب مبرر تجاوز ${effectiveThreshold} دقيقة...`)
                          : (isEn
                              ? `Enter ${assignIssueTitle} (optional within limit)`
                              : `اكتب ${assignIssueTitle} (اختياري ضمن الحد)`)
                      }
                    />
                    {assignIssueSuggestions.length > 0 && (
                      <div
                        id="assign-issue-suggestions-listbox"
                        role="listbox"
                        data-testid="assign-issue-suggestions"
                        data-placement={dropdownBounds.openAbove ? 'top' : 'bottom'}
                        style={{ maxHeight: `${dropdownBounds.maxHeight}px` }}
                        className={`absolute inset-x-0 ${
                          dropdownBounds.openAbove ? 'bottom-full mb-1' : 'top-full mt-1'
                        } z-40 overflow-y-auto overscroll-contain rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 shadow-xl py-1`}
                      >
                        {assignIssueSuggestions.map((item) => (
                          <button
                            key={item}
                            type="button"
                            role="option"
                            aria-selected={draft.assignmentIssue.trim() === item}
                            onMouseDown={(e) => e.preventDefault()}
                            onClick={() => {
                              onChange({ assignmentIssue: item });
                              setAssignIssueFocused(false);
                            }}
                            className={`w-full px-3 py-2 text-xs ${isEn ? 'text-left' : 'text-right'} text-slate-800 dark:text-slate-100 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors truncate`}
                          >
                            {item}
                          </button>
                        ))}
                      </div>
                    )}
                  </div>
                  {missingReason && (
                    <p
                      data-testid="assign-issue-required-hint"
                      className="mt-1 text-[11px] font-semibold text-red-700 dark:text-red-400"
                    >
                      {isEn
                        ? `Required: Delay (${liveMinutes} min) exceeded ${effectiveThreshold} min — please state a reason before saving.`
                        : `إلزامي: مدة الإسناد (${liveMinutes} دقيقة) تجاوزت ${effectiveThreshold} دقيقة — يجب كتابة المبرر قبل الحفظ.`}
                    </p>
                  )}
                  {isOverThreshold && knownAssignmentIssues.length > 0 && (
                    <div
                      data-testid="form-delay-reason-chips"
                      className="mt-1.5 flex flex-wrap items-center gap-1"
                    >
                      <span className="text-[11px] font-semibold text-amber-800 dark:text-amber-300 ml-1">
                        {isEn ? 'Recent:' : 'مكتوبة سابقاً:'}
                      </span>
                      {knownAssignmentIssues.map((item) => (
                        <button
                          key={item}
                          type="button"
                          onClick={() => onChange({ assignmentIssue: item })}
                          className={`rounded-md border px-2 py-0.5 text-[11px] font-semibold transition-colors ${
                            draft.assignmentIssue.trim() === item
                              ? 'border-[#1E3A5F] bg-[#1E3A5F] text-white dark:border-sky-400 dark:bg-sky-600'
                              : 'border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-700'
                          }`}
                        >
                          {item}
                        </button>
                      ))}
                    </div>
                  )}
                </>
              );
            })()}
          </div>
          )}
        </div>
        )}

        {/* Custom Columns Inputs */}
        {extraVisibleCustomColumns.length > 0 && (
          <div className="pt-2 border-t border-slate-100 dark:border-slate-800">
            <div className="text-xs font-bold text-slate-700 dark:text-slate-300 mb-2">
              {isEn ? 'Additional Custom Fields:' : 'الحقول الإضافية المخصصة:'}
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
              {extraVisibleCustomColumns.map((col) => {
                const title =
                  (columnTitles && columnTitles[col.id]) ||
                  (columnTitles && columnTitles[col.name]) ||
                  col.name;
                const val =
                  draft.customValues?.[col.id] ??
                  draft.customValues?.[col.name] ??
                  '';
                const colType = normalizeCustomColumnType(col.type);
                const updateCustomVal = (nextVal: string) => {
                  const nextCustom = {
                    ...(draft.customValues || {}),
                    [col.id]: nextVal,
                  };
                  onChange({ customValues: nextCustom });
                };

                if (colType === 'image') {
                  return (
                    <div
                      key={col.id}
                      data-testid={`custom-field-image-${col.id}`}
                      className="sm:col-span-2 lg:col-span-2"
                    >
                      <span className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5">
                        {title} ({isEn ? 'Image' : 'صورة'})
                      </span>
                      <div className="flex items-center gap-3 rounded-lg border border-dashed border-slate-300 dark:border-slate-700 bg-slate-50/70 dark:bg-slate-800/60 p-2.5">
                        <div className="w-16 h-12 rounded-md bg-slate-200 dark:bg-slate-700 overflow-hidden flex items-center justify-center shrink-0">
                          {val && val.startsWith('data:image/') ? (
                            <img
                              src={val}
                              alt={`${title}`}
                              className="w-full h-full object-cover"
                            />
                          ) : (
                            <span className="text-[10px] text-slate-500 dark:text-slate-400">
                              {isEn ? 'None' : 'لا توجد'}
                            </span>
                          )}
                        </div>
                        <div className="min-w-0 flex-1">
                          <div className="flex items-center gap-2">
                            <input
                              id={`field-custom-${col.id}`}
                              type="file"
                              accept="image/*"
                              className="hidden"
                              onChange={async (e) => {
                                const file = e.target.files?.[0];
                                if (!file) return;
                                const dataUrl = await fileToResizedDataUrl(file);
                                updateCustomVal(dataUrl);
                              }}
                            />
                            <label
                              htmlFor={`field-custom-${col.id}`}
                              className="cursor-pointer inline-flex items-center gap-1.5 whitespace-nowrap rounded-md bg-white dark:bg-slate-800 border border-slate-300 dark:border-slate-600 px-2.5 py-1.5 text-xs font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-700"
                            >
                              <ImagePlus className="w-3.5 h-3.5" aria-hidden="true" />
                              {isEn ? `Attach ${title}` : `إرفاق ${title}`}
                            </label>
                            {val && (
                              <button
                                type="button"
                                aria-label={isEn ? `Remove ${title}` : `إزالة ${title}`}
                                onClick={() => updateCustomVal('')}
                                className="p-1.5 rounded-md text-red-600 dark:text-red-400 hover:bg-red-50 dark:hover:bg-red-950/60"
                              >
                                <Trash2 className="w-3.5 h-3.5" />
                              </button>
                            )}
                          </div>
                          <p className="text-[11px] text-slate-500 dark:text-slate-400 truncate mt-1">
                            {val ? (isEn ? 'Image attached successfully' : 'تم إرفاق الصورة بنجاح') : (isEn ? 'No image selected' : 'لم يتم اختيار صورة')}
                          </p>
                        </div>
                      </div>
                    </div>
                  );
                }

                if (colType === 'date') {
                  return (
                    <div key={col.id} data-testid={`custom-field-date-${col.id}`}>
                      <label
                        htmlFor={`field-custom-${col.id}`}
                        className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5"
                      >
                        {title} ({isEn ? 'Date DD-MM-YYYY' : 'تاريخ DD-MM-YYYY'})
                      </label>
                      <CalendarDatePicker
                        id={`field-custom-${col.id}`}
                        label={title}
                        value={val}
                        onChange={(nextDate) => updateCustomVal(nextDate)}
                        showTodayButton
                      />
                    </div>
                  );
                }

                if (colType === 'time') {
                  return (
                    <div key={col.id} data-testid={`custom-field-time-${col.id}`}>
                      <label
                        htmlFor={`field-custom-${col.id}`}
                        className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5"
                      >
                        {title} ({isEn ? 'Time HH:MM' : 'وقت HH:MM'})
                      </label>
                      <input
                        id={`field-custom-${col.id}`}
                        type="text"
                        dir="ltr"
                        maxLength={5}
                        value={val}
                        onChange={(e) => updateCustomVal(e.target.value)}
                        className="w-full font-mono-num text-center rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-3 py-2 text-sm text-slate-900 dark:text-slate-100 placeholder:text-slate-400 dark:placeholder:text-slate-500 focus:border-[#1E3A5F] dark:focus:border-sky-500 focus:outline-none focus:ring-2 focus:ring-[#1E3A5F]/15 dark:focus:ring-sky-500/20"
                        placeholder="HH:MM"
                      />
                    </div>
                  );
                }

                if (colType === 'number') {
                  return (
                    <div key={col.id} data-testid={`custom-field-number-${col.id}`}>
                      <label
                        htmlFor={`field-custom-${col.id}`}
                        className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5"
                      >
                        {title} ({isEn ? 'Number' : 'رقم'})
                      </label>
                      <input
                        id={`field-custom-${col.id}`}
                        type="number"
                        dir="ltr"
                        inputMode="decimal"
                        value={val}
                        onChange={(e) => updateCustomVal(e.target.value)}
                        className="w-full font-mono-num text-left rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-3 py-2 text-sm text-slate-900 dark:text-slate-100 placeholder:text-slate-400 dark:placeholder:text-slate-500 focus:border-[#1E3A5F] dark:focus:border-sky-500 focus:outline-none focus:ring-2 focus:ring-[#1E3A5F]/15 dark:focus:ring-sky-500/20"
                        placeholder="0"
                      />
                    </div>
                  );
                }

                return (
                  <div key={col.id} data-testid={`custom-field-text-${col.id}`}>
                    <label
                      htmlFor={`field-custom-${col.id}`}
                      className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5"
                    >
                      {title}
                    </label>
                    <input
                      id={`field-custom-${col.id}`}
                      type="text"
                      value={val}
                      onChange={(e) => updateCustomVal(e.target.value)}
                      className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-3 py-2 text-sm text-slate-900 dark:text-slate-100 placeholder:text-slate-400 dark:placeholder:text-slate-500 focus:border-[#1E3A5F] dark:focus:border-sky-500 focus:outline-none focus:ring-2 focus:ring-[#1E3A5F]/15 dark:focus:ring-sky-500/20"
                      placeholder={isEn ? `Enter ${title}...` : `أدخل ${title}...`}
                    />
                  </div>
                );
              })}
            </div>
          </div>
        )}

        {/* Attachments & Actions */}
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-4 pt-2 border-t border-slate-200/70 dark:border-white/10 items-stretch">
          {/* صورة قبل / صورة قراءة الفولوميتر */}
          {formModel.showBeforePhoto && (
          <div className="flex items-center gap-3 rounded-xl border border-dashed border-slate-300/80 dark:border-white/15 glass-subtle p-3">
            <div className="w-16 h-12 rounded-md bg-slate-200 dark:bg-slate-700 overflow-hidden flex items-center justify-center shrink-0">
              {draft.beforeImageDataUrl ? (
                <img
                  src={draft.beforeImageDataUrl}
                  alt={
                    formModel.mode === 'flowmeter'
                      ? isEn ? 'Flowmeter Photo' : 'صورة قراءة الفولوميتر'
                      : colLabel('صورة قبل', 'Before Photo')
                  }
                  className="w-full h-full object-cover"
                />
              ) : (
                <span className="text-[10px] text-slate-500 dark:text-slate-400">
                  {isEn ? 'None' : 'لا توجد'}
                </span>
              )}
            </div>
            <div className="min-w-0 flex-1">
              <div className="flex items-center gap-2">
                <input
                  ref={beforeInputRef}
                  data-testid={formModel.mode === 'flowmeter' ? 'flowmeter-photo-input' : 'before-photo-input'}
                  type="file"
                  accept="image/*"
                  className="hidden"
                  onChange={async (e) => {
                    const file = e.target.files?.[0];
                    await handleImagePick('before', file);
                    if (file && formModel.mode === 'flowmeter') {
                      const dataUrl = await fileToResizedDataUrl(file);
                      onChange({
                        beforeImageDataUrl: dataUrl,
                        beforeImageName: file.name,
                        customValues: {
                          ...(draft.customValues || {}),
                          [FLOWMETER_PHOTO_CUSTOM_KEY]: dataUrl,
                        },
                      });
                    }
                  }}
                />
                <button
                  type="button"
                  onClick={() => beforeInputRef.current?.click()}
                  className="inline-flex items-center gap-1.5 whitespace-nowrap rounded-md bg-white dark:bg-slate-800 border border-slate-300 dark:border-slate-600 px-2.5 py-1.5 text-xs font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-700"
                >
                  <ImagePlus className="w-3.5 h-3.5" aria-hidden="true" />
                  {formModel.mode === 'flowmeter'
                    ? isEn ? 'Attach Reading Photo' : 'إرفاق صورة قراءة الفولوميتر'
                    : isEn
                    ? `Attach ${colLabel('صورة قبل', 'Before Photo')}`
                    : `إرفاق ${colLabel('صورة قبل', 'Before Photo')}`}
                </button>
                {draft.beforeImageDataUrl && (
                  <button
                    type="button"
                    aria-label={isEn ? 'Remove photo' : 'إزالة الصورة'}
                    onClick={() =>
                      onChange({
                        beforeImageDataUrl: '',
                        beforeImageName: '',
                        customValues: {
                          ...(draft.customValues || {}),
                          [FLOWMETER_PHOTO_CUSTOM_KEY]: '',
                        },
                      })
                    }
                    className="p-1.5 rounded-md text-red-600 dark:text-red-400 hover:bg-red-50 dark:hover:bg-red-950/60"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                )}
              </div>
              <p className="text-[11px] text-slate-500 dark:text-slate-400 truncate mt-1">
                {draft.beforeImageName || (isEn ? 'No photo selected' : 'لم يتم اختيار صورة')}
              </p>
            </div>
          </div>
          )}

          {/* صورة بعد */}
          {formModel.showAfterPhoto && (
          <div className="flex items-center gap-3 rounded-xl border border-dashed border-slate-300/80 dark:border-white/15 glass-subtle p-3">
            <div className="w-16 h-12 rounded-md bg-slate-200 dark:bg-slate-700 overflow-hidden flex items-center justify-center shrink-0">
              {draft.afterImageDataUrl ? (
                <img
                  src={draft.afterImageDataUrl}
                  alt={colLabel('صورة بعد', 'After Photo')}
                  className="w-full h-full object-cover"
                />
              ) : (
                <span className="text-[10px] text-slate-500 dark:text-slate-400">
                  {isEn ? 'None' : 'لا توجد'}
                </span>
              )}
            </div>
            <div className="min-w-0 flex-1">
              <div className="flex items-center gap-2">
                <input
                  ref={afterInputRef}
                  type="file"
                  accept="image/*"
                  className="hidden"
                  onChange={(e) =>
                    handleImagePick('after', e.target.files?.[0])
                  }
                />
                <button
                  type="button"
                  onClick={() => afterInputRef.current?.click()}
                  className="inline-flex items-center gap-1.5 whitespace-nowrap rounded-md bg-white/85 dark:bg-slate-800/85 border border-slate-300 dark:border-slate-600 px-2.5 py-1.5 text-xs font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-700"
                >
                  <ImagePlus className="w-3.5 h-3.5" aria-hidden="true" />
                  {isEn ? `Attach ${colLabel('صورة بعد', 'After Photo')}` : `إرفاق ${colLabel('صورة بعد', 'After Photo')}`}
                </button>
                {draft.afterImageDataUrl && (
                  <button
                    type="button"
                    aria-label={isEn ? `Remove ${colLabel('صورة بعد', 'After Photo')}` : `إزالة ${colLabel('صورة بعد', 'After Photo')}`}
                    onClick={() =>
                      onChange({ afterImageDataUrl: '', afterImageName: '' })
                    }
                    className="p-1.5 rounded-md text-red-600 dark:text-red-400 hover:bg-red-50 dark:hover:bg-red-950/60"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                )}
              </div>
              <p className="text-[11px] text-slate-500 dark:text-slate-400 truncate mt-1">
                {draft.afterImageName || (isEn ? 'No photo selected' : 'لم يتم اختيار صورة')}
              </p>
            </div>
          </div>
          )}

          {/* أزرار الحفظ */}
          <div className="flex flex-wrap items-center justify-end gap-2.5">
            <button
              type="button"
              onClick={onReset}
              className="flex-1 sm:flex-none min-h-[42px] whitespace-nowrap rounded-xl border border-slate-300 dark:border-slate-700 bg-white/80 dark:bg-slate-800/80 px-4 py-2 text-sm font-semibold text-slate-700 dark:text-slate-200 hover:bg-white dark:hover:bg-slate-700 transition-colors cursor-pointer"
            >
              {isEn ? 'Clear Fields' : 'إفراغ الحقول'}
            </button>
            <button
              type="submit"
              disabled={Boolean(duplicateWorkOrderRecord)}
              title={
                duplicateWorkOrderRecord
                  ? (isEn
                      ? 'Work Order already registered — open existing report to view or edit'
                      : 'رقم أمر العمل مسجل مسبقاً — افتح الطلب المسجل للعرض أو التعديل')
                  : undefined
              }
              className="accent-btn flex-1 sm:flex-none min-h-[42px] whitespace-nowrap rounded-xl px-5 py-2 text-sm font-bold text-white disabled:opacity-50 disabled:cursor-not-allowed transition-all shadow-sm cursor-pointer"
            >
              {editingId ? (isEn ? 'Update Report' : 'تحديث البلاغ') : (isEn ? 'Save Report' : 'حفظ البلاغ')}
            </button>
          </div>
        </div>
      </form>
    </section>
  );
};
