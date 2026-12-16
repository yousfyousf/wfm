import React, { useState } from 'react';
import { ClipboardPaste, Copy, Eraser, PaintBucket, X } from 'lucide-react';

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
  unitLabel = 'خلية',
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

  if (count === 0) return null;

  return (
    <div
      data-testid="cell-selection-bar"
      className="flex flex-wrap items-center gap-2 rounded-2xl border border-sky-400/50 bg-sky-500/10 px-3 py-2 text-xs font-bold"
      role="toolbar"
      aria-label="إجراءات الخلايا المحددة"
    >
      <span data-testid="cell-selection-count">
        تم تحديد {count} {unitLabel}
      </span>
      <button
        type="button"
        data-testid="cell-selection-copy-btn"
        onClick={onCopy}
        className="inline-flex items-center gap-1 rounded-lg border border-sky-500/40 bg-white/70 dark:bg-slate-900/70 px-2.5 py-1.5"
      >
        <Copy className="w-3.5 h-3.5" /> نسخ
      </button>
      <span className="inline-flex items-center gap-1">
        <input
          data-testid="cell-selection-fill-input"
          list="cell-selection-fill-suggestions"
          value={fillValue}
          onChange={(e) => setFillValue(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter') {
              e.preventDefault();
              onFill(fillValue);
            }
          }}
          placeholder={fillPlaceholder || 'قيمة التعبئة / الصق هنا'}
          className="w-44 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-2.5 py-1.5 text-xs font-bold"
        />
        <datalist id="cell-selection-fill-suggestions">
          {fillSuggestions.map((v) => (
            <option key={v} value={v} />
          ))}
        </datalist>
        <button
          type="button"
          data-testid="cell-selection-fill-btn"
          onClick={() => onFill(fillValue)}
          className="inline-flex items-center gap-1 rounded-lg border border-emerald-500/50 bg-emerald-500/10 px-2.5 py-1.5 text-emerald-700 dark:text-emerald-300"
        >
          <PaintBucket className="w-3.5 h-3.5" />
          <ClipboardPaste className="w-3.5 h-3.5" /> تعبئة/لصق في المحدد
        </button>
      </span>
      {confirmingClear ? (
        <span
          data-testid="cell-selection-clear-confirm"
          className="inline-flex flex-wrap items-center gap-1.5 rounded-lg border border-rose-400/60 bg-rose-500/10 px-2.5 py-1.5 text-rose-700 dark:text-rose-300"
        >
          مسح قيم {count} {unitLabel} نهائياً من الجدول؟
          <button
            type="button"
            data-testid="cell-selection-clear-confirm-btn"
            onClick={() => {
              setConfirmingClear(false);
              onClearCells();
            }}
            className="rounded-md bg-rose-600 px-2 py-1 text-white"
          >
            تأكيد مسح {count}
          </button>
          <button
            type="button"
            onClick={() => setConfirmingClear(false)}
            className="rounded-md border border-slate-300 dark:border-slate-600 px-2 py-1"
          >
            إلغاء
          </button>
        </span>
      ) : (
        <button
          type="button"
          data-testid="cell-selection-clear-btn"
          onClick={() => setConfirmingClear(true)}
          className="inline-flex items-center gap-1 rounded-lg border border-rose-400/50 bg-rose-500/10 px-2.5 py-1.5 text-rose-700 dark:text-rose-300"
        >
          <Eraser className="w-3.5 h-3.5" /> مسح المحدد
        </button>
      )}
      <button
        type="button"
        data-testid="cell-selection-deselect-btn"
        onClick={onDeselect}
        className="inline-flex items-center gap-1 rounded-lg border border-slate-300 dark:border-slate-700 px-2.5 py-1.5"
      >
        <X className="w-3.5 h-3.5" /> إلغاء التحديد
      </button>
      {hint && <span className="w-full text-[11px] font-semibold text-slate-500 dark:text-slate-400">{hint}</span>}
    </div>
  );
};
