import React, { useState } from 'react';
import {
  GripVertical,
  Plus,
  Pencil,
  Trash2,
  Check,
  X,
  FileSpreadsheet,
  ArrowUp,
  ArrowDown,
} from 'lucide-react';
import {
  BASE_EXCEL_SPEC_COLUMNS,
  resolveAllColumns,
  type CustomColumn,
} from '../utils/reportLogic';

export interface ExcelSpecViewProps {
  customColumns: CustomColumn[];
  onAddCustomColumn: (rawName: string) => string | undefined;
  onRenameCustomColumn: (columnId: string, rawName: string) => string | undefined;
  onDeleteCustomColumn: (columnId: string) => void;
  columnOrder?: string[];
  onChangeColumnOrder?: (newOrder: string[]) => void;
  columnTitles?: Record<string, string>;
  onRenameColumn?: (columnKey: string, newTitle: string) => string | undefined;
}

export const STORAGE_CUSTOM_EXCEL_ORDER_KEY = 'balaghat_custom_excel_col_order_v1';
export const STORAGE_COLUMN_TITLES_KEY = 'balaghat_column_titles_override_v1';
export const IDB_CUSTOM_EXCEL_ORDER_KEY = 'balaghat_idb_custom_excel_col_order_v1';
export const IDB_COLUMN_TITLES_KEY = 'balaghat_idb_column_titles_override_v1';

export const ExcelSpecView: React.FC<ExcelSpecViewProps> = ({
  customColumns,
  onAddCustomColumn,
  onRenameCustomColumn,
  onDeleteCustomColumn,
  columnOrder = [],
  onChangeColumnOrder,
  columnTitles = {},
  onRenameColumn,
}) => {
  const [newColName, setNewColName] = useState<string>('');
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [editingKey, setEditingKey] = useState<string | null>(null);
  const [editingName, setEditingName] = useState<string>('');
  const [draggedIndex, setDraggedIndex] = useState<number | null>(null);

  const resolvedColumns = resolveAllColumns(columnOrder, columnTitles, customColumns);

  const handleAdd = (e: React.FormEvent) => {
    e.preventDefault();
    const clean = newColName.trim();
    if (!clean) return;
    const err = onAddCustomColumn(clean);
    if (err) {
      setErrorMsg(err);
    } else {
      setErrorMsg(null);
      setNewColName('');
    }
  };

  const startRename = (colKey: string, currentTitle: string) => {
    setEditingKey(colKey);
    setEditingName(currentTitle);
    setErrorMsg(null);
  };

  const saveRename = (colKey: string) => {
    const clean = editingName.trim();
    if (!clean) return;

    if (onRenameColumn) {
      const err = onRenameColumn(colKey, clean);
      if (err) {
        setErrorMsg(err);
        return;
      }
    } else {
      // Fallback if onRenameColumn not supplied
      const customCol = customColumns.find((c) => c.id === colKey);
      if (customCol) {
        const err = onRenameCustomColumn(customCol.id, clean);
        if (err) {
          setErrorMsg(err);
          return;
        }
      }
    }

    setErrorMsg(null);
    setEditingKey(null);
    setEditingName('');
  };

  const moveColumn = (fromIdx: number, toIdx: number) => {
    if (toIdx < 0 || toIdx >= resolvedColumns.length) return;
    const next = resolvedColumns.map((c) => c.key);
    const [removed] = next.splice(fromIdx, 1);
    next.splice(toIdx, 0, removed);
    if (onChangeColumnOrder) {
      onChangeColumnOrder(next);
    }
  };

  return (
    <section
      aria-labelledby="excel-spec-heading"
      className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-6 space-y-6 transition-colors"
    >
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h2 id="excel-spec-heading" className="text-base font-bold text-slate-900 dark:text-slate-100 flex items-center gap-2">
            <FileSpreadsheet className="w-5 h-5 text-emerald-600 dark:text-emerald-400" />
            مواصفات ملف Excel المُصدّر والمرفوع (متابعة البلاغات.xlsx)
          </h2>
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
            إدارة الأعمدة المخصصة، سحب وإفلات لتغيير الترتيب، وإعادة تسمية الأعمدة في ملف الإكسيل التلقائي.
          </p>
        </div>

        <form onSubmit={handleAdd} className="flex items-center gap-2">
          <input
            type="text"
            data-testid="new-excel-column-input"
            value={newColName}
            onChange={(e) => setNewColName(e.target.value)}
            placeholder="اسم عمود إكسيل جديد..."
            className="rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-3 py-1.5 text-xs text-slate-900 dark:text-slate-100 placeholder:text-slate-400 focus:border-[#1E3A5F] focus:outline-none"
          />
          <button
            type="submit"
            data-testid="add-excel-column-btn"
            className="inline-flex items-center gap-1.5 rounded-lg bg-[#1E3A5F] px-3 py-1.5 text-xs font-bold text-white hover:bg-[#162D4A] transition-colors shadow-xs whitespace-nowrap"
          >
            <Plus className="w-3.5 h-3.5" />
            إضافة عمود
          </button>
        </form>
      </div>

      {errorMsg && (
        <div className="rounded-lg bg-red-50 dark:bg-red-950/50 border border-red-200 dark:border-red-900/60 p-3 text-xs text-red-700 dark:text-red-300">
          {errorMsg}
        </div>
      )}

      <div className="overflow-x-auto border border-slate-200 dark:border-slate-700 rounded-lg">
        <table className="w-full text-xs text-center border-collapse">
          <thead>
            <tr className="bg-[#1E3A5F] text-white">
              <th className="px-3 py-2.5 w-12">الترتيب</th>
              <th className="px-3 py-2.5 w-14">العمود</th>
              <th className="px-3 py-2.5">اسم العمود في الإكسيل</th>
              <th className="px-3 py-2.5">النوع والتنسيق</th>
              <th className="px-3 py-2.5 w-28">إجراءات</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-200 dark:divide-slate-800">
            {resolvedColumns.map((col, idx) => {
              const colLetter = String.fromCharCode(65 + (idx % 26));
              const isEditing = editingKey === col.key;

              let spec = 'نص موسط مع حدود رفيعة وترويسة ملونة';
              if (idx === 0 && col.key === 'م') spec = 'ترقيم تلقائي تسلسلي (1، 2، 3...)';
              else if (col.key.includes('أمر العمل')) spec = 'نص صريح (@) لحفظ 14 خانة دون صيغة علمية';
              else if (col.key.includes('التسجيل')) spec = 'معادلة إكسيل ديناميكية تحسب الفرق بالدقائق لأقرب عدد صحيح';
              else if (col.key.includes('صورة')) spec = 'صورة عائمة فوق الخلية متوافقة مع Excel 2010 و365';
              else if (col.isCustom) spec = 'عمود مخصص إضافي محفوظ مع بيانات البلاغ';

              return (
                <tr
                  key={`${col.key}-${idx}`}
                  draggable
                  onDragStart={() => setDraggedIndex(idx)}
                  onDragOver={(e) => e.preventDefault()}
                  onDrop={() => {
                    if (draggedIndex !== null && draggedIndex !== idx) {
                      moveColumn(draggedIndex, idx);
                      setDraggedIndex(null);
                    }
                  }}
                  className="even:bg-slate-50/60 dark:even:bg-slate-800/40 hover:bg-slate-100/60 dark:hover:bg-slate-800/70 transition-colors"
                >
                  <td className="px-3 py-2.5 text-slate-400 dark:text-slate-500 cursor-grab active:cursor-grabbing">
                    <div className="flex items-center justify-center gap-1">
                      <GripVertical className="w-4 h-4" />
                      <span className="font-mono-num text-[11px]">{idx + 1}</span>
                    </div>
                  </td>
                  <td className="px-3 py-2.5 font-mono-num font-bold text-[#1E3A5F] dark:text-sky-400">
                    {colLetter}
                  </td>
                  <td className="px-3 py-2.5 font-semibold text-slate-900 dark:text-slate-100">
                    {isEditing ? (
                      <div className="flex items-center justify-center gap-1.5">
                        <input
                          type="text"
                          value={editingName}
                          onChange={(e) => setEditingName(e.target.value)}
                          className="rounded border border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-800 px-2 py-1 text-xs text-slate-900 dark:text-slate-100 focus:outline-none"
                          autoFocus
                          onKeyDown={(e) => {
                            if (e.key === 'Enter') {
                              e.preventDefault();
                              saveRename(col.key);
                            } else if (e.key === 'Escape') {
                              setEditingKey(null);
                            }
                          }}
                        />
                        <button
                          type="button"
                          onClick={() => saveRename(col.key)}
                          title="حفظ التسمية"
                          className="p-1 rounded bg-emerald-600 text-white hover:bg-emerald-700"
                        >
                          <Check className="w-3.5 h-3.5" />
                        </button>
                        <button
                          type="button"
                          onClick={() => setEditingKey(null)}
                          title="إلغاء"
                          className="p-1 rounded bg-slate-300 dark:bg-slate-700 text-slate-700 dark:text-slate-200"
                        >
                          <X className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    ) : (
                      <div className="flex items-center justify-center gap-1">
                        <span>{col.title}</span>
                        {col.title !== col.key && !col.isCustom && (
                          <span className="text-[10px] text-slate-400">({col.key})</span>
                        )}
                      </div>
                    )}
                  </td>
                  <td className="px-3 py-2.5 text-slate-600 dark:text-slate-300 text-right">
                    {spec}
                  </td>
                  <td className="px-3 py-2.5">
                    <div className="flex items-center justify-center gap-1">
                      <button
                        type="button"
                        onClick={() => moveColumn(idx, idx - 1)}
                        disabled={idx === 0}
                        title="تحريك لأعلى"
                        className="p-1 rounded border border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-400 hover:bg-slate-200 dark:hover:bg-slate-700 disabled:opacity-30"
                      >
                        <ArrowUp className="w-3 h-3" />
                      </button>
                      <button
                        type="button"
                        onClick={() => moveColumn(idx, idx + 1)}
                        disabled={idx === resolvedColumns.length - 1}
                        title="تحريك لأسفل"
                        className="p-1 rounded border border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-400 hover:bg-slate-200 dark:hover:bg-slate-700 disabled:opacity-30"
                      >
                        <ArrowDown className="w-3 h-3" />
                      </button>

                      {!isEditing && (
                        <button
                          type="button"
                          onClick={() => startRename(col.key, col.title)}
                          title="إعادة تسمية"
                          className="p-1 rounded border border-slate-200 dark:border-slate-700 text-sky-600 dark:text-sky-400 hover:bg-sky-50 dark:hover:bg-sky-950"
                        >
                          <Pencil className="w-3 h-3" />
                        </button>
                      )}

                      {col.isCustom && col.customId && !isEditing && (
                        <button
                          type="button"
                          onClick={() => onDeleteCustomColumn(col.customId!)}
                          title="حذف العمود"
                          className="p-1 rounded border border-red-200 dark:border-red-900/60 text-red-600 dark:text-red-400 hover:bg-red-50 dark:hover:bg-red-950"
                        >
                          <Trash2 className="w-3 h-3" />
                        </button>
                      )}
                    </div>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </section>
  );
};
