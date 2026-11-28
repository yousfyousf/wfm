import React, { useState } from 'react';
import { Plus, Trash2, X } from 'lucide-react';
import type { CustomColumn } from '../utils/reportLogic';

interface CustomColumnsModalProps {
  isOpen: boolean;
  columns: CustomColumn[];
  onClose: () => void;
  onAddColumn: (name: string) => string | undefined;
  onRenameColumn: (id: string, name: string) => string | undefined;
  onDeleteColumn: (id: string) => void;
}

export const CustomColumnsModal: React.FC<CustomColumnsModalProps> = ({
  isOpen,
  columns,
  onClose,
  onAddColumn,
  onRenameColumn,
  onDeleteColumn,
}) => {
  const [newName, setNewName] = useState('');
  const [error, setError] = useState('');

  if (!isOpen) return null;

  const handleAdd = (e: React.FormEvent) => {
    e.preventDefault();
    const err = onAddColumn(newName);
    if (err) {
      setError(err);
      return;
    }
    setNewName('');
    setError('');
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="custom-columns-modal-title"
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/55 p-4"
    >
      <div className="w-full max-w-lg rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 shadow-xl overflow-hidden">
        <div className="flex items-center justify-between px-5 py-4 border-b border-slate-200 dark:border-slate-800">
          <div>
            <h2
              id="custom-columns-modal-title"
              className="text-base font-bold text-slate-900 dark:text-slate-100"
            >
              إدارة الأعمدة الإضافية في الجدول
            </h2>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
              أضف أي أعمدة إضافية بالاسم الذي تريده لتظهر في النموذج والجدول وملف الإكسيل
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

        <div className="p-5 space-y-4">
          <form onSubmit={handleAdd} className="space-y-2">
            <label
              htmlFor="new-custom-col-name"
              className="block text-xs font-semibold text-slate-700 dark:text-slate-300"
            >
              اسم العمود الجديد
            </label>
            <div className="flex items-center gap-2">
              <input
                id="new-custom-col-name"
                type="text"
                value={newName}
                onChange={(e) => {
                  setNewName(e.target.value);
                  if (error) setError('');
                }}
                placeholder="مثال: اسم الفني، رقم الهاتف، ملاحظات..."
                className="flex-1 rounded-lg border border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-800 px-3 py-2 text-sm text-slate-900 dark:text-slate-100 focus:border-[#1E3A5F] focus:outline-none focus:ring-2 focus:ring-[#1E3A5F]/15"
              />
              <button
                type="submit"
                className="inline-flex items-center gap-1.5 whitespace-nowrap rounded-lg bg-[#1E3A5F] px-4 py-2 text-xs font-semibold text-white hover:bg-[#162D4A] transition-colors"
              >
                <Plus className="w-3.5 h-3.5" aria-hidden="true" />
                إضافة العمود
              </button>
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
              <div className="rounded-lg border border-dashed border-slate-200 dark:border-slate-700 bg-slate-50/70 dark:bg-slate-800/50 py-6 text-center text-xs text-slate-500 dark:text-slate-400">
                لم تقم بإضافة أي أعمدة إضافية بعد.
              </div>
            ) : (
              <ul className="space-y-2 max-h-60 overflow-y-auto">
                {columns.map((col, idx) => (
                  <li
                    key={col.id}
                    className="flex items-center gap-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50/60 dark:bg-slate-800/60 p-2"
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
                      className="flex-1 rounded-md border border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-900 px-2.5 py-1 text-xs font-medium text-slate-900 dark:text-slate-100 focus:border-[#1E3A5F] focus:outline-none"
                    />
                    <button
                      type="button"
                      aria-label={`حذف العمود ${col.name}`}
                      onClick={() => onDeleteColumn(col.id)}
                      className="inline-flex items-center gap-1 rounded-md border border-red-200 dark:border-red-900/60 bg-red-50 dark:bg-red-950/40 px-2.5 py-1 text-[11px] font-semibold text-red-700 dark:text-red-300 hover:bg-red-100 dark:hover:bg-red-950"
                    >
                      <Trash2 className="w-3 h-3" aria-hidden="true" />
                      حذف
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </div>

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
