import React, { useEffect, useState } from 'react';
import {
  AlertTriangle,
  Check,
  CheckCircle2,
  SkipForward,
  Sparkles,
  X,
} from 'lucide-react';
import {
  calculateAssignmentMinutes,
  extractMonthYear,
  validateReportDraft,
  type CustomColumn,
  type ReportRecord,
} from '../utils/reportLogic';
import type { ExcelImportRowReview } from '../utils/excelImport';
import type { TemplateKind } from '../utils/templateLabels';
import { collectSuggestions } from '../utils/cellSuggestions';

type RowAction = 'import' | 'overwrite' | 'skip';

interface EditableReviewRowState {
  item: ExcelImportRowReview;
  edited: ReportRecord;
  action: RowAction;
}

export interface ExcelImportResolutionPayload {
  recordsToAdd: ReportRecord[];
  recordsToUpdate: Array<{ targetId: string; record: ReportRecord }>;
  newCustomColumns: CustomColumn[];
  skippedCount: number;
}

interface ExcelImportReviewModalProps {
  isOpen: boolean;
  fileName: string;
  reviewRows: ExcelImportRowReview[];
  newCustomColumns: CustomColumn[];
  maxDelayThreshold?: number;
  knownAssignmentIssues?: string[];
  imageSyncWarnings?: string[];
  onClose: () => void;
  onConfirm: (payload: ExcelImportResolutionPayload) => void;
  templateKind?: TemplateKind;
}

function buildInitialState(
  reviewRows: ExcelImportRowReview[]
): EditableReviewRowState[] {
  return reviewRows.map((item) => {
    const isDuplicate =
      Boolean(item.duplicateTargetId) || item.duplicateSource === 'file';
    return {
      item,
      // Keep exact raw values for problematic rows so nothing is silently altered
      edited:
        item.issues.length === 0 ? { ...item.suggestedRecord } : { ...item.rawRecord },
      action: isDuplicate ? 'skip' : 'import',
    };
  });
}

function recomputeDerived(rec: ReportRecord): ReportRecord {
  const delay = calculateAssignmentMinutes(
    rec.operationDate,
    rec.operationStartTime,
    rec.assignmentDate,
    rec.assignmentTime
  );
  const monthYear = extractMonthYear(rec.operationDate) || rec.monthYear;
  return {
    ...rec,
    assignmentDelayMinutes: delay !== null ? delay : rec.assignmentDelayMinutes,
    monthYear,
  };
}

export const ExcelImportReviewModal: React.FC<ExcelImportReviewModalProps> = ({
  isOpen,
  fileName,
  reviewRows,
  newCustomColumns,
  maxDelayThreshold = 15,
  knownAssignmentIssues = [],
  imageSyncWarnings = [],
  onClose,
  onConfirm,
  templateKind = 'reports',
}) => {
  const isFlowmeter = templateKind === 'flowmeter';
  const effectiveThreshold = maxDelayThreshold > 0 ? maxDelayThreshold : 15;
  const [rowsState, setRowsState] = useState<EditableReviewRowState[]>(() =>
    buildInitialState(reviewRows)
  );
  const [submitError, setSubmitError] = useState<string>('');

  useEffect(() => {
    if (isOpen) {
      setRowsState(buildInitialState(reviewRows));
      setSubmitError('');
    }
  }, [isOpen, reviewRows]);

  if (!isOpen) return null;

  const cleanRows = rowsState.filter((r) => r.item.issues.length === 0);
  const issueRows = rowsState.filter((r) => r.item.issues.length > 0);

  const updateRowField = (
    rowKey: string,
    patch: Partial<ReportRecord>,
    nextAction?: RowAction
  ) => {
    setSubmitError('');
    setRowsState((prev) =>
      prev.map((entry) => {
        if (entry.item.rowKey !== rowKey) return entry;
        const merged = recomputeDerived({ ...entry.edited, ...patch });
        return {
          ...entry,
          edited: merged,
          action: nextAction ?? entry.action,
        };
      })
    );
  };

  const applySuggestionForRow = (rowKey: string) => {
    setSubmitError('');
    setRowsState((prev) =>
      prev.map((entry) => {
        if (entry.item.rowKey !== rowKey) return entry;
        const isExistingDup = Boolean(entry.item.duplicateTargetId);
        const isFileDup = entry.item.duplicateSource === 'file';
        return {
          ...entry,
          edited: recomputeDerived({ ...entry.item.suggestedRecord }),
          action: isExistingDup ? 'overwrite' : isFileDup ? 'skip' : 'import',
        };
      })
    );
  };

  const applyAllSuggestions = () => {
    setSubmitError('');
    setRowsState((prev) =>
      prev.map((entry) => {
        if (entry.item.issues.length === 0) return entry;
        const isExistingDup = Boolean(entry.item.duplicateTargetId);
        const isFileDup = entry.item.duplicateSource === 'file';
        return {
          ...entry,
          edited: recomputeDerived({ ...entry.item.suggestedRecord }),
          action: isExistingDup ? 'overwrite' : isFileDup ? 'skip' : 'import',
        };
      })
    );
  };

  const skipAllIssueRows = () => {
    setSubmitError('');
    setRowsState((prev) =>
      prev.map((entry) =>
        entry.item.issues.length > 0 ? { ...entry, action: 'skip' } : entry
      )
    );
  };

  const setRowAction = (rowKey: string, action: RowAction) => {
    setSubmitError('');
    setRowsState((prev) =>
      prev.map((entry) =>
        entry.item.rowKey === rowKey ? { ...entry, action } : entry
      )
    );
  };

  const handleConfirm = () => {
    const invalidActive: number[] = [];
    const seenWorkOrdersInBatch = new Set<string>();
    const duplicateWorkOrdersInBatch: number[] = [];

    for (const entry of rowsState) {
      if (entry.action === 'skip') continue;
      const errs = validateReportDraft(
        {
          ...entry.edited,
          customValues: entry.edited.customValues || {},
        },
        {
          requireDelayReason: !isFlowmeter,
          maxDelayThreshold: effectiveThreshold,
        }
      );
      if (errs.length > 0) {
        invalidActive.push(entry.item.rowNumber);
        continue;
      }

      const wo = entry.edited.workOrder.trim();
      const unchangedDuplicate =
        entry.action === 'import' &&
        (Boolean(entry.item.duplicateTargetId) || entry.item.duplicateSource === 'file') &&
        wo === entry.item.suggestedRecord.workOrder.trim();
      if (unchangedDuplicate || seenWorkOrdersInBatch.has(wo)) {
        duplicateWorkOrdersInBatch.push(entry.item.rowNumber);
      } else {
        seenWorkOrdersInBatch.add(wo);
      }
    }

    if (invalidActive.length > 0) {
      setSubmitError(
        `الصفوف (${invalidActive.join('، ')}) ما زالت تحتوي على بيانات ناقصة أو غير صالحة. يمكنك الموافقة على التعديل المقترح أو تعديلها يدوياً أو اختيار "تجاهل الصف".`
      );
      return;
    }

    if (duplicateWorkOrdersInBatch.length > 0) {
      setSubmitError(
        `الصفوف (${duplicateWorkOrdersInBatch.join('، ')}) تحتوي على رقم CCB / أمر عمل مكرر ولا يمكن إضافته أكثر من مرة. اختر "تحديث الموجود" أو "تجاهل الصف" أو غيّر الرقم.`
      );
      return;
    }

    const recordsToAdd: ReportRecord[] = [];
    const recordsToUpdate: Array<{ targetId: string; record: ReportRecord }> = [];
    let skippedCount = 0;

    for (const entry of rowsState) {
      if (entry.action === 'skip') {
        skippedCount += 1;
        continue;
      }
      const finalRecord = recomputeDerived(entry.edited);
      if (entry.action === 'overwrite' && entry.item.duplicateTargetId) {
        recordsToUpdate.push({
          targetId: entry.item.duplicateTargetId,
          record: finalRecord,
        });
      } else {
        recordsToAdd.push(finalRecord);
      }
    }

    onConfirm({
      recordsToAdd,
      recordsToUpdate,
      newCustomColumns,
      skippedCount,
    });
  };

  const willAddCount = rowsState.filter((r) => r.action === 'import').length;
  const willUpdateCount = rowsState.filter((r) => r.action === 'overwrite').length;
  const willSkipCount = rowsState.filter((r) => r.action === 'skip').length;

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="import-review-title"
      data-testid="excel-import-review-modal"
      className="no-print fixed inset-0 z-50 flex items-center justify-center bg-slate-900/60 p-4"
    >
      <div className="w-full max-w-5xl max-h-[92vh] flex flex-col rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 shadow-2xl overflow-hidden">
        {/* Header */}
        <div className="flex items-start justify-between gap-4 px-5 py-4 border-b border-slate-200 dark:border-slate-800">
          <div className="space-y-1">
            <h2
              id="import-review-title"
              className="text-base font-bold text-slate-900 dark:text-slate-100"
            >
              مراجعة ملاحظات استيراد ملف الإكسيل ({fileName})
            </h2>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              تم رصد{' '}
              <strong className="font-mono-num text-amber-700 dark:text-amber-400">
                {issueRows.length}
              </strong>{' '}
              صف يحتاج قرارك · و{' '}
              <strong className="font-mono-num text-emerald-700 dark:text-emerald-400">
                {cleanRows.length}
              </strong>{' '}
              صف سليم وجاهز للاستيراد. لن يتم تجاهل أو تعديل أي سجل إلا بموافقتك.
            </p>
          </div>

          <button
            type="button"
            aria-label="إغلاق نافذة مراجعة الاستيراد"
            onClick={onClose}
            className="p-1.5 rounded-lg text-slate-500 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Bulk decision bar */}
        <div className="flex flex-wrap items-center justify-between gap-3 px-5 py-3 bg-slate-50 dark:bg-slate-800/70 border-b border-slate-200 dark:border-slate-800">
          <div className="text-xs text-slate-600 dark:text-slate-300">
            يمكنك الموافقة على الاقتراح لكل صف أو تعديل أي خانة يدوياً قبل الحفظ.
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              data-testid="accept-all-suggestions-btn"
              onClick={applyAllSuggestions}
              className="inline-flex items-center gap-1.5 rounded-lg bg-[#1E3A5F] px-3 py-1.5 text-xs font-semibold text-white hover:bg-[#162D4A]"
            >
              <Sparkles className="w-3.5 h-3.5" aria-hidden="true" />
              الموافقة على جميع المقترحات
            </button>
            <button
              type="button"
              onClick={skipAllIssueRows}
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-800 px-3 py-1.5 text-xs font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-700"
            >
              <SkipForward className="w-3.5 h-3.5" aria-hidden="true" />
              تجاهل الصفوف ذات المشاكل
            </button>
          </div>
        </div>

        {/* Body */}
        <div className="flex-1 overflow-y-auto p-5 space-y-4">
          {imageSyncWarnings.length > 0 && (
            <div
              role="status"
              data-testid="excel-import-image-warning"
              className="rounded-lg border border-amber-300 dark:border-amber-800 bg-amber-50 dark:bg-amber-950/40 px-4 py-2.5 text-xs font-semibold text-amber-900 dark:text-amber-200"
            >
              {imageSyncWarnings.join(' · ')}
            </div>
          )}

          {submitError && (
            <div
              role="alert"
              className="rounded-lg border border-red-200 dark:border-red-900/60 bg-red-50 dark:bg-red-950/50 px-4 py-3 text-xs font-semibold text-red-800 dark:text-red-200"
            >
              {submitError}
            </div>
          )}

                {/* اقتراحات من قيم ملف Excel نفسه في نفس العمود */}
          <datalist id="import-review-contractors">
            {collectSuggestions(rowsState.map((r) => r.edited.contractor)).map((v) => (
              <option key={v} value={v} />
            ))}
          </datalist>
          <datalist id="import-review-report-types">
            {collectSuggestions(rowsState.map((r) => r.edited.reportType)).map((v) => (
              <option key={v} value={v} />
            ))}
          </datalist>
          <datalist id="import-review-locations">
            {collectSuggestions(rowsState.map((r) => r.edited.location)).map((v) => (
              <option key={v} value={v} />
            ))}
          </datalist>

          {issueRows.map((entry) => {
            const { item, edited, action } = entry;
            const currentErrors =
              action === 'skip'
                ? []
                : validateReportDraft(
                    {
                      ...edited,
                      customValues: edited.customValues || {},
                    },
                    {
                      requireDelayReason: !isFlowmeter,
                      maxDelayThreshold: effectiveThreshold,
                    }
                  );
            const isReady = action === 'skip' || currentErrors.length === 0;
            const hasExistingDuplicate = Boolean(item.duplicateTargetId);
            const hasIntraFileDuplicate = item.duplicateSource === 'file';
            const isDuplicateUnchanged =
              (hasExistingDuplicate || hasIntraFileDuplicate) &&
              edited.workOrder.trim() === item.suggestedRecord.workOrder.trim();

            return (
              <div
                key={item.rowKey}
                data-testid={`review-row-${item.rowNumber}`}
                className={`rounded-xl border p-4 space-y-3 transition-colors ${
                  action === 'skip'
                    ? 'border-slate-200 dark:border-slate-800 bg-slate-50/60 dark:bg-slate-800/30 opacity-75'
                    : isReady
                    ? 'border-emerald-200 dark:border-emerald-900/60 bg-white dark:bg-slate-900'
                    : 'border-amber-200 dark:border-amber-900/60 bg-amber-50/30 dark:bg-amber-950/20'
                }`}
              >
                {/* Row Header */}
                <div className="flex flex-wrap items-center justify-between gap-3 pb-2.5 border-b border-slate-100 dark:border-slate-800">
                  <div className="flex flex-wrap items-center gap-2.5">
                    <span className="font-mono-num text-xs font-bold text-[#1E3A5F] dark:text-sky-400">
                      ورقة: {item.sheetName} · صف {item.rowNumber}
                    </span>
                    {action === 'skip' ? (
                      <span className="text-[11px] font-semibold text-slate-500 dark:text-slate-400">
                        (سيتم تجاهل هذا الصف)
                      </span>
                    ) : isReady ? (
                      <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-emerald-700 dark:text-emerald-400">
                        <CheckCircle2 className="w-3.5 h-3.5" aria-hidden="true" />
                        جاهز للاعتماد
                      </span>
                    ) : (
                      <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-amber-800 dark:text-amber-300">
                        <AlertTriangle className="w-3.5 h-3.5" aria-hidden="true" />
                        يحتاج تصحيح أو موافقة
                      </span>
                    )}
                    {(() => {
                      const imgCount =
                        (edited.beforeImageDataUrl ? 1 : 0) +
                        (edited.afterImageDataUrl ? 1 : 0) +
                        Object.values(edited.customValues || {}).filter(
                          (v) => typeof v === 'string' && v.startsWith('data:image/')
                        ).length;
                      return imgCount > 0 ? (
                        <span className="font-mono-num text-[11px] font-semibold text-sky-700 dark:text-sky-300">
                          · {imgCount} صورة مدمجة
                        </span>
                      ) : null;
                    })()}
                  </div>

                  <div className="flex flex-wrap items-center gap-2">
                    {!hasIntraFileDuplicate && (
                      <button
                        type="button"
                        onClick={() => applySuggestionForRow(item.rowKey)}
                        className="inline-flex items-center gap-1 rounded-md bg-[#1E3A5F] px-2.5 py-1 text-[11px] font-semibold text-white hover:bg-[#162D4A]"
                      >
                        <Check className="w-3 h-3" aria-hidden="true" />
                        {hasExistingDuplicate ? 'تحديث الموجود بالمقترح' : 'موافقة على التعديل المقترح'}
                      </button>
                    )}

                    {hasExistingDuplicate ? (
                      <button
                        type="button"
                        onClick={() => setRowAction(item.rowKey, 'overwrite')}
                        className={`rounded-md border px-2.5 py-1 text-[11px] font-semibold ${
                          action === 'overwrite'
                            ? 'border-emerald-700 bg-emerald-700 text-white'
                            : 'border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-700 dark:text-slate-200'
                        }`}
                      >
                        تحديث الموجود
                      </button>
                    ) : !isDuplicateUnchanged ? (
                      <button
                        type="button"
                        onClick={() => setRowAction(item.rowKey, 'import')}
                        className={`rounded-md border px-2.5 py-1 text-[11px] font-semibold ${
                          action === 'import'
                            ? 'border-emerald-700 bg-emerald-700 text-white'
                            : 'border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-700 dark:text-slate-200'
                        }`}
                      >
                        اعتماد وإضافة
                      </button>
                    ) : null}

                    <button
                      type="button"
                      onClick={() => setRowAction(item.rowKey, 'skip')}
                      className={`rounded-md border px-2.5 py-1 text-[11px] font-semibold ${
                        action === 'skip'
                          ? 'border-red-600 bg-red-600 text-white'
                          : 'border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-700 dark:text-slate-200'
                      }`}
                    >
                      تجاهل الصف
                    </button>
                  </div>
                </div>

                {/* Detected issues list */}
                <div className="rounded-lg bg-amber-50 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-900/50 p-3 space-y-1.5 text-xs">
                  {item.issues.map((issue, idx) => (
                    <div
                      key={`${issue.field}-${idx}`}
                      className="flex flex-wrap items-center justify-between gap-2 text-amber-950 dark:text-amber-200"
                    >
                      <span>
                        <strong>{issue.label}:</strong> {issue.reason}
                        {issue.rawValue ? (
                          <span className="font-mono-num opacity-80">
                            {' '}
                            (في الملف: "{issue.rawValue}")
                          </span>
                        ) : null}
                      </span>
                      {issue.suggestedValue && (
                        <span className="font-mono-num text-[11px] font-semibold text-[#1E3A5F] dark:text-sky-300">
                          المقترح: {issue.suggestedValue}
                        </span>
                      )}
                    </div>
                  ))}
                </div>

                {/* Editable Fields */}
                {action !== 'skip' && (
                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5 text-xs">
                    {!isFlowmeter && (
                      <>
                    <div>
                      <label className="block text-[11px] font-semibold text-slate-600 dark:text-slate-300 mb-1">
                        المقاول
                      </label>
                      <input
                        type="text"
                        list="import-review-contractors"
                        value={edited.contractor}
                        onChange={(e) =>
                          updateRowField(item.rowKey, { contractor: e.target.value })
                        }
                        className="w-full rounded-md border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-2.5 py-1.5 text-xs text-slate-900 dark:text-slate-100"
                      />
                    </div>
                    <div>
                      <label className="block text-[11px] font-semibold text-slate-600 dark:text-slate-300 mb-1">
                        نوع البلاغ
                      </label>
                      <input
                        type="text"
                        list="import-review-report-types"
                        value={edited.reportType}
                        onChange={(e) =>
                          updateRowField(item.rowKey, { reportType: e.target.value })
                        }
                        className="w-full rounded-md border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-2.5 py-1.5 text-xs text-slate-900 dark:text-slate-100"
                      />
                    </div>
                      </>
                    )}
                    <div>
                      <label className="block text-[11px] font-semibold text-slate-600 dark:text-slate-300 mb-1">
                        {isFlowmeter ? 'المنطقة' : 'الموقع'}
                      </label>
                      <input
                        type="text"
                        list="import-review-locations"
                        value={edited.location}
                        onChange={(e) =>
                          updateRowField(item.rowKey, { location: e.target.value })
                        }
                        className="w-full rounded-md border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-2.5 py-1.5 text-xs text-slate-900 dark:text-slate-100"
                      />
                    </div>
                    <div>
                      <label className="block text-[11px] font-semibold text-slate-600 dark:text-slate-300 mb-1">
                        {isFlowmeter ? 'معرف القراءة' : 'أمر العمل (14 خانة)'}
                      </label>
                      <input
                        type="text"
                        dir="ltr"
                        maxLength={14}
                        value={edited.workOrder}
                        onChange={(e) =>
                          updateRowField(item.rowKey, {
                            workOrder: e.target.value.replace(/\D/g, ''),
                          })
                        }
                        className="w-full font-mono-num rounded-md border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-2.5 py-1.5 text-xs text-slate-900 dark:text-slate-100"
                      />
                    </div>
                    <div>
                      <label className="block text-[11px] font-semibold text-slate-600 dark:text-slate-300 mb-1">
                        {isFlowmeter ? 'تاريخ القراءة' : 'تاريخ العملية'}
                      </label>
                      <input
                        type="text"
                        dir="ltr"
                        maxLength={10}
                        value={edited.operationDate}
                        onChange={(e) =>
                          updateRowField(item.rowKey, {
                            operationDate: e.target.value,
                          })
                        }
                        placeholder="DD-MM-YYYY"
                        className="w-full font-mono-num text-center rounded-md border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-2.5 py-1.5 text-xs text-slate-900 dark:text-slate-100"
                      />
                    </div>
                    <div>
                      <label className="block text-[11px] font-semibold text-slate-600 dark:text-slate-300 mb-1">
                        وقت البدء
                      </label>
                      <input
                        type="text"
                        dir="ltr"
                        maxLength={5}
                        value={edited.operationStartTime}
                        onChange={(e) =>
                          updateRowField(item.rowKey, {
                            operationStartTime: e.target.value,
                          })
                        }
                        placeholder="HH:MM"
                        className="w-full font-mono-num text-center rounded-md border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-2.5 py-1.5 text-xs text-slate-900 dark:text-slate-100"
                      />
                    </div>
                    {!isFlowmeter && (
                      <>
                    <div>
                      <label className="block text-[11px] font-semibold text-slate-600 dark:text-slate-300 mb-1">
                        تاريخ الإسناد
                      </label>
                      <input
                        type="text"
                        dir="ltr"
                        maxLength={10}
                        value={edited.assignmentDate}
                        onChange={(e) =>
                          updateRowField(item.rowKey, {
                            assignmentDate: e.target.value,
                          })
                        }
                        placeholder="DD-MM-YYYY"
                        className="w-full font-mono-num text-center rounded-md border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-2.5 py-1.5 text-xs text-slate-900 dark:text-slate-100"
                      />
                    </div>
                    <div>
                      <label className="block text-[11px] font-semibold text-slate-600 dark:text-slate-300 mb-1">
                        وقت الإسناد
                      </label>
                      <input
                        type="text"
                        dir="ltr"
                        maxLength={5}
                        value={edited.assignmentTime}
                        onChange={(e) =>
                          updateRowField(item.rowKey, {
                            assignmentTime: e.target.value,
                          })
                        }
                        placeholder="HH:MM"
                        className="w-full font-mono-num text-center rounded-md border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-2.5 py-1.5 text-xs text-slate-900 dark:text-slate-100"
                      />
                    </div>
                      </>
                    )}
                    {!isFlowmeter && (
                    <div className="col-span-2 sm:col-span-4">
                      <label
                        className={`block text-[11px] font-semibold mb-1 ${
                          edited.assignmentDelayMinutes > effectiveThreshold &&
                          !edited.assignmentIssue.trim()
                            ? 'text-red-700 dark:text-red-400'
                            : 'text-slate-600 dark:text-slate-300'
                        }`}
                      >
                        {edited.assignmentDelayMinutes > effectiveThreshold
                          ? `لماذا تجاوز ${effectiveThreshold} دقيقة (${edited.assignmentDelayMinutes} د)؟ — سبب تأخر الإسناد *`
                          : 'مشكلة الإسناد (سبب التأخير)'}
                      </label>
                      {(() => {
                        const availableReasonSuggestions = Array.from(
                          new Set([
                            ...knownAssignmentIssues.map((x) => x.trim()).filter(Boolean),
                            ...rowsState
                              .map((r) => (r.edited.assignmentIssue || '').trim())
                              .filter(Boolean),
                          ])
                        );
                        const matchingTypedSuggestions = edited.assignmentIssue.trim()
                          ? availableReasonSuggestions.filter(
                              (opt) =>
                                opt !== edited.assignmentIssue.trim() &&
                                opt
                                  .toLowerCase()
                                  .includes(edited.assignmentIssue.trim().toLowerCase())
                            )
                          : [];
                        return (
                          <>
                            <input
                              type="text"
                              autoComplete="off"
                              data-testid={`review-row-assign-issue-${item.rowNumber}`}
                              value={edited.assignmentIssue}
                              onChange={(e) =>
                                updateRowField(item.rowKey, {
                                  assignmentIssue: e.target.value,
                                })
                              }
                              placeholder={
                                edited.assignmentDelayMinutes > effectiveThreshold
                                  ? `مطلوب: اكتب سبب تأخير التسجيل&للاسناد...`
                                  : 'اكتب سبب التأخير'
                              }
                              className={`w-full rounded-md border px-2.5 py-1.5 text-xs text-slate-900 dark:text-slate-100 ${
                                edited.assignmentDelayMinutes > effectiveThreshold &&
                                !edited.assignmentIssue.trim()
                                  ? 'border-amber-400 dark:border-amber-500 bg-amber-50/40 dark:bg-amber-950/20'
                                  : 'border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800'
                              }`}
                            />
                            {matchingTypedSuggestions.length > 0 && (
                              <div className="mt-1 flex flex-wrap gap-1">
                                {matchingTypedSuggestions.map((reasonOpt) => (
                                  <button
                                    key={reasonOpt}
                                    type="button"
                                    onClick={() =>
                                      updateRowField(item.rowKey, {
                                        assignmentIssue: reasonOpt,
                                      })
                                    }
                                    className="rounded border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 px-2 py-0.5 text-[10px] font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-100 transition-colors"
                                  >
                                    {reasonOpt}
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

                {action !== 'skip' && currentErrors.length > 0 && (
                  <div className="text-[11px] text-red-700 dark:text-red-400 font-medium">
                    ملاحظة التحقق: {currentErrors.join(' · ')}
                  </div>
                )}
              </div>
            );
          })}
        </div>

        {/* Footer */}
        <div className="flex flex-wrap items-center justify-between gap-3 px-5 py-3.5 border-t border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-800/60">
          <div className="text-xs text-slate-600 dark:text-slate-300">
            إضافة: <strong className="font-mono-num">{willAddCount}</strong> · تحديث:{' '}
            <strong className="font-mono-num">{willUpdateCount}</strong> · تجاهل:{' '}
            <strong className="font-mono-num">{willSkipCount}</strong>
          </div>
          <div className="flex items-center gap-2.5">
            <button
              type="button"
              onClick={onClose}
              className="rounded-lg border border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-800 px-4 py-2 text-xs font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-700"
            >
              إلغاء الاستيراد
            </button>
            <button
              type="button"
              data-testid="confirm-import-review-btn"
              onClick={handleConfirm}
              className="rounded-lg bg-emerald-700 px-5 py-2 text-xs font-semibold text-white hover:bg-emerald-800"
            >
              تنفيذ الاستيراد النهائي
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
