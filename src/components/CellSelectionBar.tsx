import React, { useState } from 'react';
import { ClipboardPaste, Copy, Eraser, PaintBucket, X } from 'lucide-react';
import { useLanguage } from '../utils/i18n';
import { SuggestionInput } from './SuggestionInput';

/**
 * شريط إجراءات التحديد المتعدد للخلايا: نسخ، تعبئة/لصق قيمة واحدة
 * (أو شبكة TSV ملصوقة)، ومسح بتأكيد واضح بعدد الخلايا.
 */
export const CellSelectionBar: React.FC<{
  count: number;
  /** وصف وحدة التحديد، مثل «خلية» */
  unitLabel?: string;
  fillSuggestions?: string[];
  fillPlaceholder?: string;
  hint?: string;
  onCopy: () => void;
  onFill: (value: string) => void;
  onClearCells: () => void;
  onDeselect: () => void;
}> = ({
  count,
  unitLabel,
  fillSuggestions = [],
  fillPlaceholder,
  hint,
  onCopy,
  onFill,
  onClearCells,
  onDeselect,
}) => {
  const [fillValue, setFillValue] = useState('');
  const [confirmingClear, setConfirmingClear] = useState(false);
  const { language, isRtl } = useLanguage();
  const isEn = language === 'en';
  const resolvedUnitLabel = isEn
    ? unitLabel === 'خلية قراءة'
      ? count === 1 ? 'reading cell' : 'reading cells'
      : unitLabel === 'خلية'
        ? count === 1 ? 'cell' : 'cells'
        : unitLabel ?? (count === 1 ? 'cell' : 'cells')
    : unitLabel ?? 'خلية';
  const resolvedFillPlaceholder =
    isEn && fillPlaceholder === 'رقم التعبئة / الصق أرقاماً'
      ? 'Fill number / paste numbers'
      : fillPlaceholder || (isEn ? 'Fill value / paste here' : 'قيمة التعبئة / الصق هنا');

  if (count === 0) return null;

  return (
    <div
      data-testid="cell-selection-bar"
      className="flex flex-wrap items-center gap-2 rounded-2xl border border-sky-400/50 bg-sky-500/10 px-3 py-2 text-xs font-bold"
      role="toolbar"
      aria-label={isEn ? 'Selected cell actions' : 'إجراءات الخلايا المحددة'}
      dir={isRtl ? 'rtl' : 'ltr'}
      lang={language}
    >
      <span data-testid="cell-selection-count">
        {isEn ? 'Selected' : 'تم تحديد'} {count} {resolvedUnitLabel}
      </span>
      <button
        type="button"
        data-testid="cell-selection-copy-btn"
        onClick={onCopy}
        className="inline-flex items-center gap-1 rounded-lg border border-sky-500/40 bg-white/70 dark:bg-slate-900/70 px-2.5 py-1.5"
      >
        <Copy className="w-3.5 h-3.5" /> {isEn ? 'Copy' : 'نسخ'}
      </button>
      <span className="inline-flex items-center gap-1">
        <SuggestionInput
          testId="cell-selection-fill-input"
          suggestions={fillSuggestions}
          value={fillValue}
          onValueChange={(v) => setFillValue(v)}
          onKeyDown={(e) => {
            if (e.key === 'Enter') {
              e.preventDefault();
              onFill(fillValue);
            }
          }}
          placeholder={resolvedFillPlaceholder}
          wrapperClassName="relative w-44"
          className="w-44 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-2.5 py-1.5 text-xs font-bold"
        />
        <button
          type="button"
          data-testid="cell-selection-fill-btn"
          onClick={() => onFill(fillValue)}
          className="inline-flex items-center gap-1 rounded-lg border border-emerald-500/50 bg-emerald-500/10 px-2.5 py-1.5 text-emerald-700 dark:text-emerald-300"
        >
          <PaintBucket className="w-3.5 h-3.5" />
          <ClipboardPaste className="w-3.5 h-3.5" /> {isEn ? 'Fill / paste into selection' : 'تعبئة/لصق في المحدد'}
        </button>
      </span>
      {confirmingClear ? (
        <span
          data-testid="cell-selection-clear-confirm"
          className="inline-flex flex-wrap items-center gap-1.5 rounded-lg border border-rose-400/60 bg-rose-500/10 px-2.5 py-1.5 text-rose-700 dark:text-rose-300"
        >
          {isEn ? `Permanently clear ${count} ${resolvedUnitLabel} from the table?` : `مسح قيم ${count} ${resolvedUnitLabel} نهائياً من الجدول؟`}
          <button
            type="button"
            data-testid="cell-selection-clear-confirm-btn"
            onClick={() => {
              setConfirmingClear(false);
              onClearCells();
            }}
            className="rounded-md bg-rose-600 px-2 py-1 text-white"
          >
            {isEn ? `Confirm clear ${count}` : `تأكيد مسح ${count}`}
          </button>
          <button
            type="button"
            onClick={() => setConfirmingClear(false)}
            className="rounded-md border border-slate-300 dark:border-slate-600 px-2 py-1"
          >
            {isEn ? 'Cancel' : 'إلغاء'}
          </button>
        </span>
      ) : (
        <button
          type="button"
          data-testid="cell-selection-clear-btn"
          onClick={() => setConfirmingClear(true)}
          className="inline-flex items-center gap-1 rounded-lg border border-rose-400/50 bg-rose-500/10 px-2.5 py-1.5 text-rose-700 dark:text-rose-300"
        >
          <Eraser className="w-3.5 h-3.5" /> {isEn ? 'Clear selection' : 'مسح المحدد'}
        </button>
      )}
      <button
        type="button"
        data-testid="cell-selection-deselect-btn"
        onClick={onDeselect}
        className="inline-flex items-center gap-1 rounded-lg border border-slate-300 dark:border-slate-700 px-2.5 py-1.5"
      >
        <X className="w-3.5 h-3.5" /> {isEn ? 'Deselect' : 'إلغاء التحديد'}
      </button>
      {hint && <span className="w-full text-[11px] font-semibold text-slate-500 dark:text-slate-400">{hint}</span>}
    </div>
  );
};
