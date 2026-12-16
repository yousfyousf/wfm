import React, { useEffect, useMemo, useState } from 'react';
import { Layers, Sparkles, X, CheckCircle2, AlertCircle } from 'lucide-react';
import type { CustomColumn, ReportRecord } from '../utils/reportLogic';
import {
  applyBulkEditToReports,
  collectBulkEditableColumns,
  collectExistingValuesForColumn,
  type BulkEditSnapshot,
} from '../utils/bulkEditLogic';
import { useLanguage } from '../utils/i18n';
import { filterRankedSuggestions } from '../utils/cellSuggestions';
import { resolveTemplateLabels, type TemplateKind } from '../utils/templateLabels';

interface BulkEditModalProps {
  isOpen: boolean;
  targetRecords: ReportRecord[];
  columnTitles?: Record<string, string>;
  customColumns?: CustomColumn[];
  hiddenColumns?: string[];
  isFlowmeterMode?: boolean;
  templateKind?: TemplateKind;
  maxDelayThreshold?: number;
  templateSampleRows?: Array<Record<string, unknown>>;
  allReferenceRecords?: ReportRecord[];
  onApply: (updatedRecords: ReportRecord[], snapshot: BulkEditSnapshot) => void;
  onClose: () => void;
}

export const BulkEditModal: React.FC<BulkEditModalProps> = ({
  isOpen,
  targetRecords,
  columnTitles,
  customColumns,
  hiddenColumns,
  isFlowmeterMode = false,
  templateKind,
  maxDelayThreshold = 15,
  templateSampleRows,
  allReferenceRecords,
  onApply,
  onClose,
}) => {
  const { language, isRtl } = useLanguage();
  const isEn = language === 'en';
  const tplLabels = resolveTemplateLabels(
    isFlowmeterMode ? 'flowmeter' : templateKind || 'reports',
    isEn
  );

  const editableColumns = useMemo(
    () =>
      collectBulkEditableColumns({
        columnTitles,
        customColumns,
        hiddenColumns,
        isFlowmeterMode,
        language,
      }),
    [columnTitles, customColumns, hiddenColumns, isFlowmeterMode, language]
  );

  const [selectedColumnKey, setSelectedColumnKey] = useState<string>('');
  const [newValue, setNewValue] = useState<string>('');
  const [allowEmpty, setAllowEmpty] = useState<boolean>(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  useEffect(() => {
    if (!isOpen) return;
    setSelectedColumnKey((prev) =>
      prev && editableColumns.some((c) => c.key === prev)
        ? prev
        : editableColumns[0]?.key || ''
    );
    setNewValue('');
    setAllowEmpty(false);
    setErrorMsg(null);
  }, [isOpen, editableColumns]);

  const activeColumn = useMemo(
    () => editableColumns.find((c) => c.key === selectedColumnKey) || editableColumns[0],
    [editableColumns, selectedColumnKey]
  );

  const existingValueSuggestions = useMemo(() => {
    if (!activeColumn) return [];
    const pool =
      allReferenceRecords && allReferenceRecords.length > 0
        ? allReferenceRecords
        : targetRecords;
    return collectExistingValuesForColumn({
      records: pool,
      columnKey: activeColumn.key,
      columnLabel: activeColumn.label,
      sampleRows: templateSampleRows,
      limit: 24,
    });
  }, [activeColumn, allReferenceRecords, targetRecords, templateSampleRows]);

  // أثناء الكتابة تُرشَّح القيم الفعلية الموجودة لنفس العمود (البادئة أولاً)
  const typedValueSuggestions = newValue.trim()
    ? filterRankedSuggestions(existingValueSuggestions, newValue, 24)
    : existingValueSuggestions;

  if (!isOpen) return null;

  const handleApply = (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeColumn) {
      setErrorMsg(isEn ? 'No editable column available.' : 'لا توجد أعمدة قابلة للتعديل.');
      return;
    }

    const result = applyBulkEditToReports({
      allReports: targetRecords,
      targetIds: targetRecords.map((r) => r.id),
      columnKey: activeColumn.key,
      columnLabel: activeColumn.label,
      columnType: activeColumn.type,
      newValue,
      allowEmpty,
      maxDelayThreshold,
    });

    if (result.error) {
      setErrorMsg(result.error);
      return;
    }

    onApply(result.updatedRecords, result.snapshot);
    onClose();
  };

  return (
    <div
      data-testid="bulk-edit-modal"
      role="dialog"
      aria-modal="true"
      aria-labelledby="bulk-edit-modal-title"
      dir={isRtl ? 'rtl' : 'ltr'}
      className="fixed inset-0 z-[75] flex items-center justify-center bg-slate-950/60 backdrop-blur-xs p-3 sm:p-4"
    >
      <form
        onSubmit={handleApply}
        className="w-full max-w-lg rounded-2xl glass-surface border border-white/20 dark:border-white/10 shadow-2xl overflow-hidden text-slate-900 dark:text-slate-100"
      >
        <div className="px-5 py-4 border-b border-slate-200/70 dark:border-white/10 flex items-center justify-between gap-3">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="w-9 h-9 rounded-xl accent-btn flex items-center justify-center text-white shrink-0">
              <Layers className="w-4.5 h-4.5" />
            </div>
            <div className="min-w-0">
              <h2 id="bulk-edit-modal-title" className="text-sm sm:text-base font-bold truncate">
                {isEn
                  ? `Bulk Edit Selected ${tplLabels.nounPlural}`
                  : `التعديل الجماعي لـ${tplLabels.nounPlural} المحددة`}
              </h2>
              <p className="text-[11px] text-slate-500 dark:text-slate-400">
                {isEn ? `Affected ${tplLabels.nounPlural} count:` : `عدد ${tplLabels.nounPlural} المتأثرة:`}{' '}
                <strong
                  data-testid="bulk-edit-affected-count"
                  className="font-mono-num text-sky-600 dark:text-sky-400"
                >
                  {targetRecords.length}
                </strong>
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

        <div className="p-5 space-y-4">
          {errorMsg && (
            <div
              role="alert"
              data-testid="bulk-edit-error-banner"
              className="flex items-center gap-2 rounded-xl border border-rose-500/40 bg-rose-500/15 px-3 py-2 text-xs font-semibold text-rose-700 dark:text-rose-300"
            >
              <AlertCircle className="w-4 h-4 shrink-0" />
              <span>{errorMsg}</span>
            </div>
          )}

          <div className="space-y-1.5">
            <label
              htmlFor="bulk-edit-column-select"
              className="block text-xs font-bold text-slate-800 dark:text-slate-200"
            >
              {isEn ? 'Target Column in Active Template:' : 'اختر العمود المراد تعديله في القالب الحالي:'}
            </label>
            <select
              id="bulk-edit-column-select"
              data-testid="bulk-edit-column-select"
              value={activeColumn?.key || ''}
              onChange={(e) => {
                setSelectedColumnKey(e.target.value);
                setNewValue('');
                setErrorMsg(null);
              }}
              className="w-full min-h-[42px] rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2 text-xs sm:text-sm font-semibold text-slate-900 dark:text-slate-100 focus:outline-none"
            >
              {editableColumns.map((col) => (
                <option key={col.key} value={col.key}>
                  {col.label} ({col.type})
                </option>
              ))}
            </select>
          </div>

          <div className="space-y-1.5">
            <label
              htmlFor="bulk-edit-value-input"
              className="block text-xs font-bold text-slate-800 dark:text-slate-200"
            >
              {isEn ? 'New Value:' : 'القيمة الجديدة:'}
              {activeColumn?.type === 'date' && (
                <span className="ms-1.5 text-[11px] font-normal text-slate-500">(DD-MM-YYYY)</span>
              )}
              {activeColumn?.type === 'time' && (
                <span className="ms-1.5 text-[11px] font-normal text-slate-500">(HH:MM)</span>
              )}
            </label>
            <input
              id="bulk-edit-value-input"
              data-testid="bulk-edit-value-input"
              list="bulk-edit-existing-values-list"
              type={activeColumn?.type === 'number' ? 'text' : 'text'}
              inputMode={activeColumn?.type === 'number' ? 'decimal' : 'text'}
              disabled={allowEmpty}
              value={allowEmpty ? '' : newValue}
              onChange={(e) => {
                setNewValue(e.target.value);
                if (errorMsg) setErrorMsg(null);
              }}
              placeholder={
                allowEmpty
                  ? isEn
                    ? 'Field will be cleared across selected rows'
                    : 'سيتم تفريغ الحقل في جميع الصفوف المحددة'
                  : isEn
                  ? `Enter new value for "${activeColumn?.label || ''}"`
                  : `أدخل القيمة الجديدة لحقل "${activeColumn?.label || ''}"`
              }
              className="w-full min-h-[42px] rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3.5 py-2 text-sm text-slate-900 dark:text-slate-100 disabled:opacity-50 focus:outline-none"
            />
          </div>

          <datalist id="bulk-edit-existing-values-list">
            {typedValueSuggestions.map((val) => (
              <option key={val} value={val} />
            ))}
          </datalist>
          {typedValueSuggestions.length > 0 && !allowEmpty && (
            <div className="space-y-1.5" data-testid="bulk-edit-existing-values-box">
              <div className="flex items-center gap-1.5 text-[11px] font-bold text-slate-600 dark:text-slate-300">
                <Sparkles className="w-3.5 h-3.5 text-sky-500 shrink-0" />
                <span>
                  {isEn
                    ? 'Existing values in this template / log:'
                    : 'اختيار سريع من القيم الموجودة فعلياً في القالب والسجل:'}
                </span>
              </div>
              <div className="flex flex-wrap gap-1.5 max-h-28 overflow-y-auto p-1">
                {existingValueSuggestions.map((val) => (
                  <button
                    key={val}
                    type="button"
                    data-testid="bulk-edit-existing-value-chip"
                    onClick={() => {
                      setNewValue(val);
                      if (errorMsg) setErrorMsg(null);
                    }}
                    className={`rounded-lg border px-2.5 py-1 text-[11px] font-semibold transition-colors cursor-pointer ${
                      newValue === val
                        ? 'accent-btn text-white border-transparent'
                        : 'glass-subtle border-slate-300/70 dark:border-slate-700 text-slate-800 dark:text-slate-200 hover:border-sky-500'
                    }`}
                  >
                    {val}
                  </button>
                ))}
              </div>
            </div>
          )}

          <label className="flex items-center gap-2 text-xs text-slate-700 dark:text-slate-300 cursor-pointer">
            <input
              type="checkbox"
              data-testid="bulk-edit-allow-empty-checkbox"
              checked={allowEmpty}
              onChange={(e) => {
                setAllowEmpty(e.target.checked);
                if (errorMsg) setErrorMsg(null);
              }}
              className="w-4 h-4 rounded accent-sky-600"
            />
            <span>
              {isEn
                ? 'Clear existing field value (set empty)'
                : 'تفريغ قيمة هذا الحقل في الصفوف المحددة'}
            </span>
          </label>
        </div>

        <div className="px-5 py-3.5 border-t border-slate-200/70 dark:border-white/10 flex flex-wrap items-center justify-end gap-2">
          <button
            type="button"
            onClick={onClose}
            className="rounded-xl border border-slate-300 dark:border-slate-700 px-4 py-2 text-xs font-semibold text-slate-700 dark:text-slate-300"
          >
            {isEn ? 'Cancel' : 'إلغاء'}
          </button>
          <button
            type="submit"
            data-testid="bulk-edit-apply-btn"
            className="accent-btn inline-flex items-center gap-1.5 rounded-xl px-5 py-2 text-xs font-bold text-white cursor-pointer"
          >
            <CheckCircle2 className="w-4 h-4 shrink-0" />
            <span>
              {isEn
                ? `Apply to ${targetRecords.length} ${tplLabels.nounPlural}`
                : `تطبيق التعديل على ${targetRecords.length} ${tplLabels.noun}`}
            </span>
          </button>
        </div>
      </form>
    </div>
  );
};
