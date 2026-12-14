import React, { useState } from 'react';
import { Calendar, Clock, Hash, Image as ImageIcon, Plus, Trash2, Type, X } from 'lucide-react';
import {
  CUSTOM_COLUMN_TYPE_LABELS,
  normalizeCustomColumnType,
  type CustomColumn,
  type CustomColumnType,
} from '../utils/reportLogic';

interface CoreColumnOption {
  key: string;
  title: string;
  hidden: boolean;
}

interface CustomColumnsModalProps {
  isOpen: boolean;
  columns: CustomColumn[];
  coreColumns?: CoreColumnOption[];
  onToggleHideCoreColumn?: (key: string) => void;
  onRestoreAllColumns?: () => void;
  onClose: () => void;
  onAddColumn: (name: string, type?: CustomColumnType) => string | undefined;
  onRenameColumn: (id: string, name: string) => string | undefined;
  onChangeColumnType?: (id: string, type: CustomColumnType) => void;
  onDeleteColumn: (id: string) => void;
}

const COLUMN_TYPE_OPTIONS: Array<{
  value: CustomColumnType;
  label: string;
  hint: string;
  Icon: React.ComponentType<{ className?: string }>;
}> = [
  { value: 'text', label: 'نص', hint: 'كتابة حرة', Icon: Type },
  { value: 'image', label: 'صورة', hint: 'إرفاق صورة', Icon: ImageIcon },
  { value: 'date', label: 'تاريخ', hint: 'تقويم DD-MM-YYYY', Icon: Calendar },
  { value: 'number', label: 'رقم', hint: 'قيمة رقمية', Icon: Hash },
  { value: 'time', label: 'وقت', hint: 'ساعة HH:MM', Icon: Clock },
];

export const CustomColumnsModal: React.FC<CustomColumnsModalProps> = ({
  isOpen,
  columns,
  coreColumns,
  onToggleHideCoreColumn,
  onRestoreAllColumns,
  onClose,
  onAddColumn,
  onRenameColumn,
  onChangeColumnType,
  onDeleteColumn,
}) => {
  const [newName, setNewName] = useState('');
  const [newType, setNewType] = useState<CustomColumnType>('text');
  const [error, setError] = useState('');

  if (!isOpen) return null;

  const handleAdd = (e: React.FormEvent) => {
    e.preventDefault();
    const err = onAddColumn(newName, newType);
    if (err) {
      setError(err);
      return;
    }
    setNewName('');
    setNewType('text');
    setError('');
  };

  const hiddenCoreCount = (coreColumns || []).filter((c) => c.hidden).length;

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="custom-columns-modal-title"
      data-testid="custom-columns-modal"
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/55 p-4"
    >
      <div className="w-full max-w-xl max-h-[90vh] flex flex-col rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 shadow-xl overflow-hidden">
        <div className="flex items-center justify-between px-5 py-4 border-b border-slate-200 dark:border-slate-800 shrink-0">
          <div>
            <h2
              id="custom-columns-modal-title"
              className="text-base font-bold text-slate-900 dark:text-slate-100"
            >
              إدارة الأعمدة في النموذج والجدول
            </h2>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
              أضف أعمدة جديدة أو احذف/أخفِ أي عمود لينعكس فوراً في النموذج العلوي والجدول والتصدير
            </p>
          </div>
          <button
            type="button"
            aria-label="إغلاق نافذة الأعمدة الإضافية"
            onClick={onClose}
            className="p-1.5 rounded-lg text-slate-500 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-5 space-y-4 overflow-y-auto flex-1">
          <form onSubmit={handleAdd} className="space-y-3">
            <div>
              <label
                htmlFor="new-custom-col-name"
                className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5"
              >
                اسم العمود الجديد
              </label>
              <div className="flex items-center gap-2">
                <input
                  id="new-custom-col-name"
                  data-testid="modal-new-custom-col-name"
                  type="text"
                  value={newName}
                  onChange={(e) => {
                    setNewName(e.target.value);
                    if (error) setError('');
                  }}
                  placeholder="مثال: اسم الفني، قراءة العداد، صورة الموقع..."
                  className="flex-1 rounded-lg border border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-800 px-3 py-2 text-sm text-slate-900 dark:text-slate-100 focus:border-[#1E3A5F] focus:outline-none focus:ring-2 focus:ring-[#1E3A5F]/15"
                />
                <button
                  type="submit"
                  data-testid="modal-confirm-add-custom-col-btn"
                  className="inline-flex items-center gap-1.5 whitespace-nowrap rounded-lg bg-[#1E3A5F] px-4 py-2 text-xs font-semibold text-white hover:bg-[#162D4A] transition-colors"
                >
                  <Plus className="w-3.5 h-3.5" aria-hidden="true" />
                  إضافة العمود
                </button>
              </div>
            </div>

            <div>
              <span className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5">
                نوع بيانات العمود
              </span>
              <div className="grid grid-cols-2 sm:grid-cols-5 gap-1.5" role="radiogroup" aria-label="نوع بيانات العمود">
                {COLUMN_TYPE_OPTIONS.map(({ value, label, hint, Icon }) => {
                  const active = newType === value;
                  return (
                    <button
                      key={value}
                      type="button"
                      role="radio"
                      aria-checked={active}
                      data-testid={`modal-col-type-${value}`}
                      onClick={() => setNewType(value)}
                      className={`flex flex-col items-center justify-center rounded-lg border px-2 py-2 text-center transition-colors ${
                        active
                          ? 'border-[#1E3A5F] bg-[#1E3A5F]/10 text-[#1E3A5F] dark:border-sky-400 dark:bg-sky-950/60 dark:text-sky-300 font-bold'
                          : 'border-slate-200 dark:border-slate-700 bg-slate-50/70 dark:bg-slate-800/60 text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800'
                      }`}
                    >
                      <Icon className="w-3.5 h-3.5 mb-1" />
                      <span className="text-[11px]">{label}</span>
                      <span className="text-[9px] opacity-75">{hint}</span>
                    </button>
                  );
                })}
              </div>
            </div>

            {error && (
              <p role="alert" className="text-xs text-red-700 dark:text-red-400">
                {error}
              </p>
            )}
          </form>

          <div className="border-t border-slate-100 dark:border-slate-800 pt-3">
            <div className="flex items-center justify-between mb-2">
              <span className="text-xs font-semibold text-slate-700 dark:text-slate-300">
                الأعمدة المضافة حالياً
              </span>
              <span className="font-mono-num text-xs text-slate-500 dark:text-slate-400">
                {columns.length} عمود
              </span>
            </div>

            {columns.length === 0 ? (
              <div className="rounded-lg border border-dashed border-slate-200 dark:border-slate-700 bg-slate-50/70 dark:bg-slate-800/50 py-5 text-center text-xs text-slate-500 dark:text-slate-400">
                لم تقم بإضافة أي أعمدة إضافية بعد.
              </div>
            ) : (
              <ul className="space-y-2 max-h-52 overflow-y-auto">
                {columns.map((col, idx) => {
                  const colType = normalizeCustomColumnType(col.type);
                  return (
                    <li
                      key={col.id}
                      className="flex flex-wrap items-center gap-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50/60 dark:bg-slate-800/60 p-2"
                    >
                      <span className="font-mono-num text-xs text-slate-500 dark:text-slate-400 w-6 text-center">
                        {idx + 1}
                      </span>
                      <input
                        type="text"
                        aria-label={`تعديل اسم العمود ${col.name}`}
                        value={col.name}
                        onChange={(e) => {
                          const err = onRenameColumn(col.id, e.target.value);
                          if (err) setError(err);
                          else if (error) setError('');
                        }}
                        className="flex-1 min-w-[140px] rounded-md border border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-900 px-2.5 py-1 text-xs font-medium text-slate-900 dark:text-slate-100 focus:border-[#1E3A5F] focus:outline-none"
                      />
                      <select
                        aria-label={`نوع العمود ${col.name}`}
                        data-testid={`modal-existing-col-type-${col.id}`}
                        value={colType}
                        onChange={(e) =>
                          onChangeColumnType?.(
                            col.id,
                            e.target.value as CustomColumnType
                          )
                        }
                        className="rounded-md border border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-900 px-2 py-1 text-[11px] font-semibold text-slate-700 dark:text-slate-200 focus:border-[#1E3A5F] focus:outline-none"
                      >
                        {(Object.keys(CUSTOM_COLUMN_TYPE_LABELS) as CustomColumnType[]).map(
                          (typeKey) => (
                            <option key={typeKey} value={typeKey}>
                              {CUSTOM_COLUMN_TYPE_LABELS[typeKey]}
                            </option>
                          )
                        )}
                      </select>
                      <button
                        type="button"
                        data-testid={`modal-delete-custom-col-${col.id}`}
                        aria-label={`حذف العمود ${col.name}`}
                        onClick={() => onDeleteColumn(col.id)}
                        className="inline-flex items-center gap-1 rounded-md border border-red-200 dark:border-red-900/60 bg-red-50 dark:bg-red-950/40 px-2.5 py-1 text-[11px] font-semibold text-red-700 dark:text-red-300 hover:bg-red-100 dark:hover:bg-red-950"
                      >
                        <Trash2 className="w-3 h-3" aria-hidden="true" />
                        حذف
                      </button>
                    </li>
                  );
                })}
              </ul>
            )}
          </div>

          {coreColumns && coreColumns.length > 0 && onToggleHideCoreColumn && (
            <div
              data-testid="modal-core-columns-section"
              className="border-t border-slate-100 dark:border-slate-800 pt-3 space-y-2"
            >
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-semibold text-slate-700 dark:text-slate-300">
                  أعمدة اللوحة الأساسية (إزالة أو استعادة من النموذج والجدول)
                </span>
                {hiddenCoreCount > 0 && onRestoreAllColumns && (
                  <button
                    type="button"
                    data-testid="modal-restore-all-core-cols-btn"
                    onClick={onRestoreAllColumns}
                    className="rounded-md border border-sky-300 dark:border-sky-700 bg-sky-50 dark:bg-sky-950/40 px-2.5 py-1 text-[11px] font-semibold text-sky-700 dark:text-sky-300 hover:bg-sky-100"
                  >
                    استعادة الكل ({hiddenCoreCount})
                  </button>
                )}
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5 max-h-44 overflow-y-auto">
                {coreColumns.map((coreCol) => (
                  <div
                    key={coreCol.key}
                    className={`flex items-center justify-between gap-2 rounded-lg border px-2.5 py-1.5 text-xs ${
                      coreCol.hidden
                        ? 'border-rose-200 dark:border-rose-900/50 bg-rose-50/50 dark:bg-rose-950/20 text-slate-400'
                        : 'border-slate-200 dark:border-slate-700 bg-slate-50/60 dark:bg-slate-800/50 text-slate-800 dark:text-slate-200'
                    }`}
                  >
                    <span className={`truncate font-medium ${coreCol.hidden ? 'line-through' : ''}`}>
                      {coreCol.title}
                    </span>
                    <button
                      type="button"
                      data-testid={`modal-toggle-core-col-${coreCol.key}`}
                      onClick={() => onToggleHideCoreColumn(coreCol.key)}
                      className={`shrink-0 rounded px-2 py-0.5 text-[11px] font-semibold ${
                        coreCol.hidden
                          ? 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 hover:bg-emerald-500/25'
                          : 'bg-rose-500/15 text-rose-700 dark:text-rose-300 hover:bg-rose-500/25'
                      }`}
                    >
                      {coreCol.hidden ? 'استعادة' : 'حذف'}
                    </button>
                  </div>
                ))}
              </div>
            </div>
          )}

          <div className="flex justify-end pt-2 border-t border-slate-100 dark:border-slate-800">
            <button
              type="button"
              onClick={onClose}
              className="rounded-lg border border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-800 px-4 py-2 text-xs font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-700"
            >
              إغلاق
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
