import React, { useRef, useState } from 'react';
import { ImagePlus, Trash2, Clock, AlertTriangle, Eye, Pencil } from 'lucide-react';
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
import { CalendarDatePicker } from './CalendarDatePicker';

interface ReportFormProps {
  draft: ReportDraft;
  editingId: string | null;
  knownLocations: string[];
  knownReportIssues?: string[];
  knownAssignmentIssues?: string[];
  alertSettings: Pick<
    OneDriveSettings,
    'alertsEnabled' | 'maxDelayMinutesThreshold' | 'approachingMinutesWindow'
  >;
  validationErrors: string[];
  customColumns?: CustomColumn[];
  columnTitles?: Record<string, string>;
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
  validationErrors,
  customColumns = [],
  columnTitles = {},
  duplicateWorkOrderRecord = null,
  onViewDuplicateRecord,
  onEditDuplicateRecord,
  onChange,
  onSubmit,
  onReset,
}) => {
  const beforeInputRef = useRef<HTMLInputElement>(null);
  const afterInputRef = useRef<HTMLInputElement>(null);
  const [reportIssueFocused, setReportIssueFocused] = useState(false);
  const [assignIssueFocused, setAssignIssueFocused] = useState(false);

  const reportIssueSuggestions = reportIssueFocused
    ? filterIssueSuggestions(knownReportIssues, draft.reportIssue)
    : [];
  const assignIssueSuggestions = assignIssueFocused
    ? filterIssueSuggestions(knownAssignmentIssues, draft.assignmentIssue)
    : [];

  const liveMinutes = calculateAssignmentMinutes(
    draft.operationDate,
    draft.operationStartTime,
    draft.assignmentDate,
    draft.assignmentTime
  );
  const liveDraftAlert = evaluateDraftAlert(draft, alertSettings);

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
      data-action="new-report"
      aria-labelledby="form-heading"
      className="glass-surface rounded-2xl p-4 sm:p-5 transition-colors"
    >
      <div className="flex flex-wrap items-center justify-between gap-3 sm:gap-4 pb-4 mb-4 border-b border-slate-200/70 dark:border-white/10">
        <div className="min-w-0">
          <h2 id="form-heading" className="text-base font-bold text-slate-900 dark:text-slate-100">
            {editingId ? 'تعديل بيانات البلاغ المحدد' : 'نموذج تسجيل بلاغ جديد'}
          </h2>
          <p className="text-xs text-slate-600 dark:text-slate-400 mt-0.5">
            الحقول المعلّمة بعلامة (*) إلزامية · رقم أمر العمل يُحفظ كنص لتفادي الصيغة العلمية في Excel
          </p>
        </div>

        <div className="flex items-center gap-2 glass-subtle rounded-xl px-3.5 py-2 shrink-0">
          <Clock className="w-4 h-4 text-[#1E3A5F] dark:text-sky-400" aria-hidden="true" />
          <span className="text-xs font-medium text-slate-600 dark:text-slate-300">
            التسجيل &amp; للإسناد:
          </span>
          <span
            data-testid="live-delay-minutes"
            className="font-mono-num text-sm font-bold text-[#1E3A5F] dark:text-sky-400"
          >
            {liveMinutes !== null ? `${liveMinutes} دقيقة` : '-- دقيقة'}
          </span>
        </div>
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
                تنبيه: رقم أمر العمل{' '}
                <span dir="ltr" className="font-mono-num underline">
                  {duplicateWorkOrderRecord.workOrder}
                </span>{' '}
                مسجل مسبقاً ولن يتم تسجيله مرة أخرى.
              </div>
              <div className="text-[11px] text-amber-800 dark:text-amber-200 flex flex-wrap items-center gap-x-3 gap-y-0.5">
                <span>المقاول: <strong>{duplicateWorkOrderRecord.contractor}</strong></span>
                <span>نوع البلاغ: <strong>{duplicateWorkOrderRecord.reportType}</strong></span>
                <span>الموقع: <strong>{duplicateWorkOrderRecord.location}</strong></span>
                <span>التاريخ: <strong className="font-mono-num">{duplicateWorkOrderRecord.operationDate}</strong></span>
                <span>مدة الإسناد: <strong className="font-mono-num">{duplicateWorkOrderRecord.assignmentDelayMinutes} دقيقة</strong></span>
              </div>
            </div>
          </div>
          <div className="flex flex-wrap items-center gap-2 pt-0.5">
            <span className="text-[11px] font-semibold text-amber-900 dark:text-amber-200">
              هل ترغب في فتح البلاغ المسجل بدلاً من إعادة تسجيله؟
            </span>
            {onViewDuplicateRecord && (
              <button
                type="button"
                data-testid="duplicate-view-btn"
                onClick={() => onViewDuplicateRecord(duplicateWorkOrderRecord)}
                className="inline-flex items-center gap-1.5 rounded-lg border border-amber-400 dark:border-amber-600 bg-white dark:bg-slate-900 px-3 py-1.5 text-[11px] font-bold text-amber-900 dark:text-amber-200 hover:bg-amber-100 dark:hover:bg-amber-900/60 transition-colors"
              >
                <Eye className="w-3.5 h-3.5" aria-hidden="true" />
                عرض الطلب المسجل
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
                فتح الطلب للتعديل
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
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
          {/* المقاول */}
          <div>
            <label
              htmlFor="field-contractor"
              className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5"
            >
              {(columnTitles && columnTitles['المقاول']) || 'المقاول'} *
            </label>
            <input
              id="field-contractor"
              list="contractors-list"
              value={draft.contractor}
              onChange={(e) => onChange({ contractor: e.target.value })}
              className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-3 py-2 text-sm text-slate-900 dark:text-slate-100 placeholder:text-slate-400 dark:placeholder:text-slate-500 focus:border-[#1E3A5F] dark:focus:border-sky-500 focus:outline-none focus:ring-2 focus:ring-[#1E3A5F]/15 dark:focus:ring-sky-500/20"
              placeholder="الخريف"
            />
            <datalist id="contractors-list">
              {DEFAULT_CONTRACTORS.map((c) => (
                <option key={c} value={c} />
              ))}
            </datalist>
          </div>

          {/* نوع البلاغ */}
          <div>
            <label
              htmlFor="field-report-type"
              className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5"
            >
              {(columnTitles && columnTitles['نوع البلاغ']) || 'نوع البلاغ'} *
            </label>
            <input
              id="field-report-type"
              list="report-types-list"
              value={draft.reportType}
              onChange={(e) => onChange({ reportType: e.target.value })}
              className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-3 py-2 text-sm text-slate-900 dark:text-slate-100 placeholder:text-slate-400 dark:placeholder:text-slate-500 focus:border-[#1E3A5F] dark:focus:border-sky-500 focus:outline-none focus:ring-2 focus:ring-[#1E3A5F]/15 dark:focus:ring-sky-500/20"
              placeholder="اختر أو اكتب نوع البلاغ"
            />
            <datalist id="report-types-list">
              {DEFAULT_REPORT_TYPES.map((t) => (
                <option key={t} value={t} />
              ))}
            </datalist>
          </div>

          {/* الموقع */}
          <div>
            <label
              htmlFor="field-location"
              className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5"
            >
              {(columnTitles && columnTitles['الموقع']) || 'الموقع'} * (إكمال تلقائي)
            </label>
            <input
              id="field-location"
              list="locations-list"
              value={draft.location}
              onChange={(e) => onChange({ location: e.target.value })}
              className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-3 py-2 text-sm text-slate-900 dark:text-slate-100 placeholder:text-slate-400 dark:placeholder:text-slate-500 focus:border-[#1E3A5F] dark:focus:border-sky-500 focus:outline-none focus:ring-2 focus:ring-[#1E3A5F]/15 dark:focus:ring-sky-500/20"
              placeholder="مثال: حائل، الشملي، الشنان..."
            />
            <datalist id="locations-list">
              {knownLocations.map((loc) => (
                <option key={loc} value={loc} />
              ))}
            </datalist>
          </div>

          {/* أمر العمل \ العملية */}
          <div>
            <div className="flex items-center justify-between mb-1.5">
              <label
                htmlFor="field-work-order"
                className="block text-xs font-semibold text-slate-700 dark:text-slate-300"
              >
                {(columnTitles && columnTitles['أمر العمل \\ العملية']) || 'أمر العمل \\ العملية'} *
              </label>
              <span className="font-mono-num text-[11px] text-slate-500 dark:text-slate-400">
                {draft.workOrder.length}/14
              </span>
            </div>
            <input
              id="field-work-order"
              dir="ltr"
              inputMode="numeric"
              maxLength={14}
              value={draft.workOrder}
              onChange={(e) =>
                onChange({ workOrder: e.target.value.replace(/\D/g, '') })
              }
              className={`w-full font-mono-num text-left rounded-lg border px-3 py-2 text-sm text-slate-900 dark:text-slate-100 placeholder:text-slate-400 dark:placeholder:text-slate-500 focus:outline-none focus:ring-2 ${
                duplicateWorkOrderRecord
                  ? 'border-amber-500 dark:border-amber-500 bg-amber-50/50 dark:bg-amber-950/20 focus:border-amber-600 focus:ring-amber-500/20'
                  : 'border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 focus:border-[#1E3A5F] dark:focus:border-sky-500 focus:ring-[#1E3A5F]/15 dark:focus:ring-sky-500/20'
              }`}
              placeholder="15027062015550"
            />
            {duplicateWorkOrderRecord && (
              <p className="mt-1 text-[11px] font-semibold text-amber-800 dark:text-amber-300">
                الرقم موجود مسبقاً ({duplicateWorkOrderRecord.location} · {duplicateWorkOrderRecord.operationDate})
              </p>
            )}
          </div>

          {/* تاريخ العملية */}
          <div>
            <label
              htmlFor="field-op-date"
              className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5"
            >
              {(columnTitles && columnTitles['تاريخ العملية']) || 'تاريخ العملية'} * (DD-MM-YYYY)
            </label>
            <CalendarDatePicker
              id="field-op-date"
              label={(columnTitles && columnTitles['تاريخ العملية']) || 'تاريخ العملية'}
              value={draft.operationDate}
              onChange={(nextDate) => onChange({ operationDate: nextDate })}
              showTodayButton
            />
          </div>

          {/* وقت بدء العملية */}
          <div>
            <label
              htmlFor="field-op-time"
              className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5"
            >
              {(columnTitles && columnTitles['وقت بدء العملية']) || 'وقت بدء العملية'} * (24 ساعة HH:MM)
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

          {/* وقت الاستلام بالواتساب */}
          <div>
            <label
              htmlFor="field-wa-time"
              className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5"
            >
              {(columnTitles && columnTitles['وقت الاستلام بالواتساب']) || 'وقت الاستلام بالواتساب'} (اختياري)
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

          {/* تاريخ الإسناد */}
          <div>
            <label
              htmlFor="field-assign-date"
              className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5"
            >
              {(columnTitles && columnTitles['تاريخ الإسناد']) || 'تاريخ الإسناد'} * (DD-MM-YYYY)
            </label>
            <CalendarDatePicker
              id="field-assign-date"
              label={(columnTitles && columnTitles['تاريخ الإسناد']) || 'تاريخ الإسناد'}
              value={draft.assignmentDate}
              onChange={(nextDate) => onChange({ assignmentDate: nextDate }, true)}
            />
          </div>

          {/* وقت إسناد العملية */}
          <div>
            <label
              htmlFor="field-assign-time"
              className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5"
            >
              {(columnTitles && columnTitles['وقت إسناد العملية']) || 'وقت إسناد العملية'} * (24 ساعة HH:MM)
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

          {/* مشكلة البلاغ */}
          <div className="relative">
            <label
              htmlFor="field-report-issue"
              className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5"
            >
              {(columnTitles && columnTitles['مشكلة البلاغ']) || 'مشكلة البلاغ'} (قابل للكتابة)
            </label>
            <input
              id="field-report-issue"
              autoComplete="off"
              role="combobox"
              aria-expanded={reportIssueSuggestions.length > 0}
              aria-autocomplete="list"
              aria-controls="report-issue-suggestions-listbox"
              value={draft.reportIssue}
              onFocus={() => setReportIssueFocused(true)}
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
              placeholder="اكتب مشكلة البلاغ (أو اتركه فارغاً)"
            />
            {reportIssueSuggestions.length > 0 && (
              <div
                id="report-issue-suggestions-listbox"
                role="listbox"
                data-testid="report-issue-suggestions"
                className="absolute right-0 left-0 top-full mt-1 z-30 max-h-48 overflow-y-auto rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 shadow-lg py-1"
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
                    className="w-full px-3 py-1.5 text-xs text-right text-slate-800 dark:text-slate-100 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors truncate"
                  >
                    {item}
                  </button>
                ))}
              </div>
            )}
          </div>

          {/* مشكلة الإسناد */}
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
              const assignIssueTitle =
                (columnTitles && columnTitles['مشكلة الإسناد']) || 'مشكلة الإسناد';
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
                      ? `لماذا تجاوز ${effectiveThreshold} دقيقة؟ (${assignIssueTitle}) *`
                      : `${assignIssueTitle} (قابل للكتابة — اختياري حتى ${effectiveThreshold} د)`}
                  </label>
                  <div className="relative">
                    <input
                      id="field-assign-issue"
                      autoComplete="off"
                      role="combobox"
                      aria-expanded={assignIssueSuggestions.length > 0}
                      aria-autocomplete="list"
                      aria-controls="assign-issue-suggestions-listbox"
                      value={draft.assignmentIssue}
                      onFocus={() => setAssignIssueFocused(true)}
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
                          ? `إلزامي: اكتب مبرر تجاوز ${effectiveThreshold} دقيقة...`
                          : 'اكتب سبب تأخر الإسناد (اختياري ضمن الحد)'
                      }
                    />
                    {assignIssueSuggestions.length > 0 && (
                      <div
                        id="assign-issue-suggestions-listbox"
                        role="listbox"
                        data-testid="assign-issue-suggestions"
                        className="absolute right-0 left-0 top-full mt-1 z-30 max-h-48 overflow-y-auto rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 shadow-lg py-1"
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
                            className="w-full px-3 py-1.5 text-xs text-right text-slate-800 dark:text-slate-100 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors truncate"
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
                      إلزامي: مدة الإسناد ({liveMinutes} دقيقة) تجاوزت {effectiveThreshold} دقيقة — يجب كتابة المبرر قبل الحفظ.
                    </p>
                  )}
                  {isOverThreshold && knownAssignmentIssues.length > 0 && (
                    <div
                      data-testid="form-delay-reason-chips"
                      className="mt-1.5 flex flex-wrap items-center gap-1"
                    >
                      <span className="text-[11px] font-semibold text-amber-800 dark:text-amber-300 ml-1">
                        مكتوبة سابقاً:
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
        </div>

        {/* Custom Columns Inputs */}
        {customColumns && customColumns.length > 0 && (
          <div className="pt-2 border-t border-slate-100 dark:border-slate-800">
            <div className="text-xs font-bold text-slate-700 dark:text-slate-300 mb-2">
              الحقول الإضافية المخصصة:
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
              {customColumns.map((col) => {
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
                        {title} (صورة)
                      </span>
                      <div className="flex items-center gap-3 rounded-lg border border-dashed border-slate-300 dark:border-slate-700 bg-slate-50/70 dark:bg-slate-800/60 p-2.5">
                        <div className="w-16 h-12 rounded-md bg-slate-200 dark:bg-slate-700 overflow-hidden flex items-center justify-center shrink-0">
                          {val && val.startsWith('data:image/') ? (
                            <img
                              src={val}
                              alt={`معاينة ${title}`}
                              className="w-full h-full object-cover"
                            />
                          ) : (
                            <span className="text-[10px] text-slate-500 dark:text-slate-400">
                              لا توجد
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
                              إرفاق {title}
                            </label>
                            {val && (
                              <button
                                type="button"
                                aria-label={`إزالة ${title}`}
                                onClick={() => updateCustomVal('')}
                                className="p-1.5 rounded-md text-red-600 dark:text-red-400 hover:bg-red-50 dark:hover:bg-red-950/60"
                              >
                                <Trash2 className="w-3.5 h-3.5" />
                              </button>
                            )}
                          </div>
                          <p className="text-[11px] text-slate-500 dark:text-slate-400 truncate mt-1">
                            {val ? 'تم إرفاق الصورة بنجاح' : 'لم يتم اختيار صورة'}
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
                        {title} (تاريخ DD-MM-YYYY)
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
                        {title} (وقت HH:MM)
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
                        {title} (رقم)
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
                      placeholder={`أدخل ${title}...`}
                    />
                  </div>
                );
              })}
            </div>
          </div>
        )}

        {/* Attachments & Actions */}
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-4 pt-2 border-t border-slate-200/70 dark:border-white/10 items-stretch">
          {/* صورة قبل */}
          <div className="flex items-center gap-3 rounded-xl border border-dashed border-slate-300/80 dark:border-white/15 glass-subtle p-3">
            <div className="w-16 h-12 rounded-md bg-slate-200 dark:bg-slate-700 overflow-hidden flex items-center justify-center shrink-0">
              {draft.beforeImageDataUrl ? (
                <img
                  src={draft.beforeImageDataUrl}
                  alt="معاينة صورة قبل"
                  className="w-full h-full object-cover"
                />
              ) : (
                <span className="text-[10px] text-slate-500 dark:text-slate-400">لا توجد</span>
              )}
            </div>
            <div className="min-w-0 flex-1">
              <div className="flex items-center gap-2">
                <input
                  ref={beforeInputRef}
                  type="file"
                  accept="image/*"
                  className="hidden"
                  onChange={(e) =>
                    handleImagePick('before', e.target.files?.[0])
                  }
                />
                <button
                  type="button"
                  onClick={() => beforeInputRef.current?.click()}
                  className="inline-flex items-center gap-1.5 whitespace-nowrap rounded-md bg-white dark:bg-slate-800 border border-slate-300 dark:border-slate-600 px-2.5 py-1.5 text-xs font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-700"
                >
                  <ImagePlus className="w-3.5 h-3.5" aria-hidden="true" />
                  إرفاق {(columnTitles && columnTitles['صورة قبل']) || 'صورة قبل'}
                </button>
                {draft.beforeImageDataUrl && (
                  <button
                    type="button"
                    aria-label={`إزالة ${(columnTitles && columnTitles['صورة قبل']) || 'صورة قبل'}`}
                    onClick={() =>
                      onChange({ beforeImageDataUrl: '', beforeImageName: '' })
                    }
                    className="p-1.5 rounded-md text-red-600 dark:text-red-400 hover:bg-red-50 dark:hover:bg-red-950/60"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                )}
              </div>
              <p className="text-[11px] text-slate-500 dark:text-slate-400 truncate mt-1">
                {draft.beforeImageName || 'لم يتم اختيار صورة'}
              </p>
            </div>
          </div>

          {/* صورة بعد */}
          <div className="flex items-center gap-3 rounded-xl border border-dashed border-slate-300/80 dark:border-white/15 glass-subtle p-3">
            <div className="w-16 h-12 rounded-md bg-slate-200 dark:bg-slate-700 overflow-hidden flex items-center justify-center shrink-0">
              {draft.afterImageDataUrl ? (
                <img
                  src={draft.afterImageDataUrl}
                  alt={`معاينة ${(columnTitles && columnTitles['صورة بعد']) || 'صورة بعد'}`}
                  className="w-full h-full object-cover"
                />
              ) : (
                <span className="text-[10px] text-slate-500 dark:text-slate-400">لا توجد</span>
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
                  إرفاق {(columnTitles && columnTitles['صورة بعد']) || 'صورة بعد'}
                </button>
                {draft.afterImageDataUrl && (
                  <button
                    type="button"
                    aria-label={`إزالة ${(columnTitles && columnTitles['صورة بعد']) || 'صورة بعد'}`}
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
                {draft.afterImageName || 'لم يتم اختيار صورة'}
              </p>
            </div>
          </div>

          {/* أزرار الحفظ */}
          <div className="flex flex-wrap items-center justify-end gap-2.5">
            <button
              type="button"
              onClick={onReset}
              className="flex-1 sm:flex-none min-h-[42px] whitespace-nowrap rounded-xl border border-slate-300 dark:border-slate-700 bg-white/80 dark:bg-slate-800/80 px-4 py-2 text-sm font-semibold text-slate-700 dark:text-slate-200 hover:bg-white dark:hover:bg-slate-700 transition-colors cursor-pointer"
            >
              إفراغ الحقول
            </button>
            <button
              type="submit"
              disabled={Boolean(duplicateWorkOrderRecord)}
              title={
                duplicateWorkOrderRecord
                  ? 'رقم أمر العمل مسجل مسبقاً — افتح الطلب المسجل للعرض أو التعديل'
                  : undefined
              }
              className="accent-btn flex-1 sm:flex-none min-h-[42px] whitespace-nowrap rounded-xl px-5 py-2 text-sm font-bold text-white disabled:opacity-50 disabled:cursor-not-allowed transition-all shadow-sm cursor-pointer"
            >
              {editingId ? 'تحديث البلاغ' : 'حفظ البلاغ'}
            </button>
          </div>
        </div>
      </form>
    </section>
  );
};
