import React, { useState } from 'react';
import {
  DndContext,
  closestCenter,
  KeyboardSensor,
  PointerSensor,
  useSensor,
  useSensors,
  type DragEndEvent,
} from '@dnd-kit/core';
import {
  arrayMove,
  SortableContext,
  sortableKeyboardCoordinates,
  useSortable,
  verticalListSortingStrategy,
} from '@dnd-kit/sortable';
import { CSS } from '@dnd-kit/utilities';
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
  RotateCcw,
  Type,
  Image as ImageIcon,
  Calendar,
  Hash,
  Clock,
} from 'lucide-react';
import {
  CUSTOM_COLUMN_TYPE_LABELS,
  resolveAllColumns,
  type ColumnMeta,
  type CustomColumn,
  type CustomColumnType,
} from '../utils/reportLogic';

export interface ExcelSpecViewProps {
  customColumns: CustomColumn[];
  onAddCustomColumn: (rawName: string, type?: CustomColumnType) => string | undefined;
  onRenameCustomColumn: (columnId: string, rawName: string) => string | undefined;
  onChangeCustomColumnType?: (columnId: string, type: CustomColumnType) => void;
  onDeleteCustomColumn: (columnId: string) => void;
  columnOrder?: string[];
  onChangeColumnOrder?: (newOrder: string[]) => void;
  columnTitles?: Record<string, string>;
  onRenameColumn?: (columnKey: string, newTitle: string) => string | undefined;
  hiddenColumns?: string[];
  onDeleteAnyColumn?: (colKey: string, isCustom: boolean, customId?: string) => void;
  onRestoreHiddenColumn?: (colKey: string) => void;
  onRestoreAllColumns?: () => void;
}

export const STORAGE_CUSTOM_EXCEL_ORDER_KEY = 'balaghat_custom_excel_col_order_v1';
export const STORAGE_COLUMN_TITLES_KEY = 'balaghat_column_titles_override_v1';
export const STORAGE_HIDDEN_EXCEL_COLUMNS_KEY = 'balaghat_hidden_excel_columns_v1';
export const IDB_CUSTOM_EXCEL_ORDER_KEY = 'balaghat_idb_custom_excel_col_order_v1';
export const IDB_COLUMN_TITLES_KEY = 'balaghat_idb_column_titles_override_v1';
export const IDB_HIDDEN_EXCEL_COLUMNS_KEY = 'balaghat_idb_hidden_excel_columns_v1';

interface SortableColumnRowProps {
  col: ColumnMeta;
  idx: number;
  totalCount: number;
  isEditing: boolean;
  editingName: string;
  onEditingNameChange: (val: string) => void;
  onStartRename: (colKey: string, currentTitle: string) => void;
  onSaveRename: (colKey: string) => void;
  onCancelRename: () => void;
  onMoveColumn: (fromIdx: number, toIdx: number) => void;
  onDeleteColumnRow: (col: ColumnMeta) => void;
  onChangeCustomColumnType?: (columnId: string, type: CustomColumnType) => void;
}

const SortableColumnRow: React.FC<SortableColumnRowProps> = ({
  col,
  idx,
  totalCount,
  isEditing,
  editingName,
  onEditingNameChange,
  onStartRename,
  onSaveRename,
  onCancelRename,
  onMoveColumn,
  onDeleteColumnRow,
  onChangeCustomColumnType,
}) => {
  const {
    attributes,
    listeners,
    setNodeRef,
    transform,
    transition,
    isDragging,
  } = useSortable({ id: col.key });

  const style: React.CSSProperties = {
    transform: CSS.Transform.toString(transform),
    transition,
    zIndex: isDragging ? 20 : undefined,
    position: isDragging ? 'relative' : undefined,
  };

  const colLetter = String.fromCharCode(65 + (idx % 26));

  let spec = 'نص موسط مع حدود رفيعة وترويسة ملونة';
  if (idx === 0 && col.key === 'م') spec = 'ترقيم تلقائي تسلسلي (1، 2، 3...)';
  else if (col.key.includes('أمر العمل')) spec = 'نص صريح (@) لحفظ 14 خانة دون صيغة علمية';
  else if (col.key.includes('التسجيل')) spec = 'معادلة إكسيل ديناميكية تحسب الفرق بالدقائق لأقرب عدد صحيح';
  else if (col.key.includes('صورة')) spec = 'صورة عائمة فوق الخلية متوافقة مع Excel 2010 و365';
  else if (col.isCustom) {
    const typeLabel =
      col.customType === 'image'
        ? 'صورة (تُرفع في النموذج وتُدرج داخل خلية الإكسيل)'
        : col.customType === 'date'
        ? 'تاريخ بصيغة DD-MM-YYYY'
        : col.customType === 'number'
        ? 'رقم'
        : col.customType === 'time'
        ? 'وقت بصيغة 24 ساعة HH:MM'
        : 'نص قابل للكتابة';
    spec = `عمود مخصص — ${typeLabel}`;
  }

  return (
    <tr
      ref={setNodeRef}
      style={style}
      data-testid={`excel-spec-row-${col.key}`}
      className={`transition-colors ${
        isDragging
          ? 'bg-sky-50 dark:bg-sky-950/60 shadow-lg ring-1 ring-[#1E3A5F] dark:ring-sky-400'
          : 'even:bg-slate-50/60 dark:even:bg-slate-800/40 hover:bg-slate-100/60 dark:hover:bg-slate-800/70'
      }`}
    >
      <td className="px-3 py-2.5 text-slate-400 dark:text-slate-500">
        <button
          type="button"
          {...attributes}
          {...listeners}
          aria-label={`سحب وإفلات لإعادة ترتيب عمود ${col.title}`}
          data-testid={`drag-handle-${col.key}`}
          className="inline-flex items-center justify-center gap-1 cursor-grab active:cursor-grabbing rounded p-1 hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-500 dark:text-slate-400 touch-none"
        >
          <GripVertical className="w-4 h-4" />
          <span className="font-mono-num text-[11px]">{idx + 1}</span>
        </button>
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
              onChange={(e) => onEditingNameChange(e.target.value)}
              aria-label={`تعديل اسم عمود ${col.title}`}
              className="rounded border border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-800 px-2 py-1 text-xs text-slate-900 dark:text-slate-100 focus:outline-none"
              autoFocus
              onKeyDown={(e) => {
                if (e.key === 'Enter') {
                  e.preventDefault();
                  onSaveRename(col.key);
                } else if (e.key === 'Escape') {
                  onCancelRename();
                }
              }}
            />
            <button
              type="button"
              onClick={() => onSaveRename(col.key)}
              aria-label={`حفظ تسمية عمود ${col.title}`}
              title="حفظ التسمية"
              className="p-1 rounded bg-emerald-600 text-white hover:bg-emerald-700"
            >
              <Check className="w-3.5 h-3.5" />
            </button>
            <button
              type="button"
              onClick={onCancelRename}
              aria-label="إلغاء التعديل"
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
        <div className="flex flex-wrap items-center justify-between gap-2">
          <span>{spec}</span>
          {col.isCustom && col.customId && onChangeCustomColumnType && (
            <select
              aria-label={`نوع بيانات عمود ${col.title}`}
              data-testid={`excel-spec-col-type-${col.customId}`}
              value={col.customType || 'text'}
              onChange={(e) =>
                onChangeCustomColumnType(
                  col.customId!,
                  e.target.value as CustomColumnType
                )
              }
              className="rounded border border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-800 px-2 py-0.5 text-[11px] font-semibold text-slate-700 dark:text-slate-200 focus:outline-none"
            >
              {(Object.keys(CUSTOM_COLUMN_TYPE_LABELS) as CustomColumnType[]).map(
                (typeKey) => (
                  <option key={typeKey} value={typeKey}>
                    {CUSTOM_COLUMN_TYPE_LABELS[typeKey]}
                  </option>
                )
              )}
            </select>
          )}
        </div>
      </td>
      <td className="px-3 py-2.5">
        <div className="flex items-center justify-center gap-1">
          <button
            type="button"
            onClick={() => onMoveColumn(idx, idx - 1)}
            disabled={idx === 0}
            aria-label={`تحريك عمود ${col.title} لأعلى`}
            title="تحريك لأعلى"
            className="p-1 rounded border border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-400 hover:bg-slate-200 dark:hover:bg-slate-700 disabled:opacity-30"
          >
            <ArrowUp className="w-3 h-3" />
          </button>
          <button
            type="button"
            onClick={() => onMoveColumn(idx, idx + 1)}
            disabled={idx === totalCount - 1}
            aria-label={`تحريك عمود ${col.title} لأسفل`}
            title="تحريك لأسفل"
            className="p-1 rounded border border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-400 hover:bg-slate-200 dark:hover:bg-slate-700 disabled:opacity-30"
          >
            <ArrowDown className="w-3 h-3" />
          </button>

          {!isEditing && (
            <button
              type="button"
              onClick={() => onStartRename(col.key, col.title)}
              aria-label={`إعادة تسمية عمود ${col.title}`}
              title="إعادة تسمية"
              className="p-1 rounded border border-slate-200 dark:border-slate-700 text-sky-600 dark:text-sky-400 hover:bg-sky-50 dark:hover:bg-sky-950"
            >
              <Pencil className="w-3 h-3" />
            </button>
          )}

          {!isEditing && (
            <button
              type="button"
              disabled={totalCount <= 1}
              data-testid={`delete-excel-col-${col.key}`}
              onClick={() => onDeleteColumnRow(col)}
              aria-label={`حذف عمود ${col.title}`}
              title={totalCount <= 1 ? 'يجب بقاء عمود واحد على الأقل' : 'حذف العمود'}
              className="p-1 rounded border border-red-200 dark:border-red-900/60 text-red-600 dark:text-red-400 hover:bg-red-50 dark:hover:bg-red-950 disabled:opacity-30"
            >
              <Trash2 className="w-3 h-3" />
            </button>
          )}
        </div>
      </td>
    </tr>
  );
};

export const ExcelSpecView: React.FC<ExcelSpecViewProps> = ({
  customColumns,
  onAddCustomColumn,
  onRenameCustomColumn,
  onChangeCustomColumnType,
  onDeleteCustomColumn,
  columnOrder = [],
  onChangeColumnOrder,
  columnTitles = {},
  onRenameColumn,
  hiddenColumns = [],
  onDeleteAnyColumn,
  onRestoreHiddenColumn,
  onRestoreAllColumns,
}) => {
  const [addPromptOpen, setAddPromptOpen] = useState<boolean>(false);
  const [newColName, setNewColName] = useState<string>('');
  const [newColType, setNewColType] = useState<CustomColumnType>('text');
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [editingKey, setEditingKey] = useState<string | null>(null);
  const [editingName, setEditingName] = useState<string>('');

  const resolvedColumns = resolveAllColumns(
    columnOrder,
    columnTitles,
    customColumns,
    hiddenColumns
  );

  const handleDeleteColumnRow = (col: ColumnMeta) => {
    if (resolvedColumns.length <= 1) return;
    if (onDeleteAnyColumn) {
      onDeleteAnyColumn(col.key, col.isCustom, col.customId);
      return;
    }
    if (col.isCustom && col.customId) {
      onDeleteCustomColumn(col.customId);
    }
  };

  const sensors = useSensors(
    useSensor(PointerSensor, {
      activationConstraint: {
        distance: 5,
      },
    }),
    useSensor(KeyboardSensor, {
      coordinateGetter: sortableKeyboardCoordinates,
    })
  );

  const handleDragEnd = (event: DragEndEvent) => {
    const { active, over } = event;
    if (!over || active.id === over.id) return;
    const keys = resolvedColumns.map((c) => c.key);
    const oldIndex = keys.indexOf(String(active.id));
    const newIndex = keys.indexOf(String(over.id));
    if (oldIndex !== -1 && newIndex !== -1 && onChangeColumnOrder) {
      onChangeColumnOrder(arrayMove(keys, oldIndex, newIndex));
    }
  };

  const handleAddSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const clean = newColName.trim();
    if (!clean) {
      setErrorMsg('يرجى إدخال اسم العمود الجديد.');
      return;
    }
    const err = onAddCustomColumn(clean, newColType);
    if (err) {
      setErrorMsg(err);
    } else {
      setErrorMsg(null);
      setNewColName('');
      setNewColType('text');
      setAddPromptOpen(false);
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
    const keys = resolvedColumns.map((c) => c.key);
    if (onChangeColumnOrder) {
      onChangeColumnOrder(arrayMove(keys, fromIdx, toIdx));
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
            إدارة الأعمدة المخصصة، السحب والإفلات لتغيير الترتيب عبر النظام بالكامل، وإعادة تسمية الأعمدة.
          </p>
        </div>

        <button
          type="button"
          data-testid="add-excel-column-btn"
          onClick={() => {
            setErrorMsg(null);
            setNewColName('');
            setNewColType('text');
            setAddPromptOpen(true);
          }}
          className="inline-flex items-center gap-1.5 rounded-lg bg-[#1E3A5F] px-3.5 py-2 text-xs font-bold text-white hover:bg-[#162D4A] transition-colors shadow-xs whitespace-nowrap"
        >
          <Plus className="w-4 h-4" />
          إضافة عمود
        </button>
      </div>

      {addPromptOpen && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="add-col-prompt-title"
          data-testid="add-column-prompt-modal"
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 backdrop-blur-xs p-4"
          onClick={() => setAddPromptOpen(false)}
        >
          <div
            className="w-full max-w-lg rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 p-5 shadow-2xl space-y-4"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between">
              <h3
                id="add-col-prompt-title"
                className="text-sm font-bold text-slate-900 dark:text-slate-100"
              >
                إضافة عمود جديد إلى النظام وملف Excel
              </h3>
              <button
                type="button"
                aria-label="إغلاق نافذة إضافة عمود"
                onClick={() => setAddPromptOpen(false)}
                className="p-1 rounded-md text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <form onSubmit={handleAddSubmit} className="space-y-4">
              <div>
                <label
                  htmlFor="prompt-new-col-name"
                  className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5"
                >
                  عنوان العمود الجديد
                </label>
                <input
                  id="prompt-new-col-name"
                  type="text"
                  autoFocus
                  data-testid="new-excel-column-input"
                  value={newColName}
                  onChange={(e) => setNewColName(e.target.value)}
                  placeholder="مثال: اسم المراقب، صورة إضافية، تاريخ المتابعة..."
                  className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-3 py-2 text-sm text-slate-900 dark:text-slate-100 placeholder:text-slate-400 focus:border-[#1E3A5F] focus:outline-none focus:ring-2 focus:ring-[#1E3A5F]/15"
                />
              </div>

              <div>
                <span className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5">
                  تخصيص نوع بيانات العمود
                </span>
                <div
                  className="grid grid-cols-2 sm:grid-cols-5 gap-1.5"
                  role="radiogroup"
                  aria-label="تخصيص نوع بيانات العمود"
                >
                  {(
                    [
                      { value: 'text', label: 'نص', hint: 'كتابة حرة', Icon: Type },
                      { value: 'image', label: 'صورة', hint: 'إرفاق صورة', Icon: ImageIcon },
                      { value: 'date', label: 'تاريخ', hint: 'DD-MM-YYYY', Icon: Calendar },
                      { value: 'number', label: 'رقم', hint: 'قيمة رقمية', Icon: Hash },
                      { value: 'time', label: 'وقت', hint: 'HH:MM', Icon: Clock },
                    ] as Array<{
                      value: CustomColumnType;
                      label: string;
                      hint: string;
                      Icon: React.ComponentType<{ className?: string }>;
                    }>
                  ).map(({ value, label, hint, Icon }) => {
                    const active = newColType === value;
                    return (
                      <button
                        key={value}
                        type="button"
                        role="radio"
                        aria-checked={active}
                        data-testid={`new-excel-column-type-${value}`}
                        onClick={() => setNewColType(value)}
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
                <p className="mt-1.5 text-[11px] text-slate-500 dark:text-slate-400">
                  النوع المختار: <strong className="text-slate-800 dark:text-slate-200">{CUSTOM_COLUMN_TYPE_LABELS[newColType]}</strong>
                </p>
              </div>

              {errorMsg && (
                <div className="rounded-lg bg-red-50 dark:bg-red-950/50 border border-red-200 dark:border-red-900/60 p-2.5 text-xs text-red-700 dark:text-red-300">
                  {errorMsg}
                </div>
              )}

              <div className="flex items-center justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setAddPromptOpen(false)}
                  className="rounded-lg border border-slate-300 dark:border-slate-700 px-3 py-1.5 text-xs font-semibold text-slate-700 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800"
                >
                  إلغاء
                </button>
                <button
                  type="submit"
                  data-testid="confirm-add-excel-column-btn"
                  className="inline-flex items-center gap-1.5 rounded-lg bg-[#1E3A5F] px-4 py-1.5 text-xs font-bold text-white hover:bg-[#162D4A]"
                >
                  <Plus className="w-3.5 h-3.5" />
                  إضافة العمود
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {errorMsg && !addPromptOpen && (
        <div className="rounded-lg bg-red-50 dark:bg-red-950/50 border border-red-200 dark:border-red-900/60 p-3 text-xs text-red-700 dark:text-red-300">
          {errorMsg}
        </div>
      )}

      <div className="w-full max-w-full overflow-x-auto overscroll-x-contain scroll-smooth touch-pan-x [-webkit-overflow-scrolling:touch] border border-slate-200 dark:border-slate-700 rounded-lg">
        <DndContext
          sensors={sensors}
          collisionDetection={closestCenter}
          onDragEnd={handleDragEnd}
        >
          <table className="w-full min-w-max text-xs text-center border-collapse">
            <thead>
              <tr className="bg-[#1E3A5F] text-white">
                <th className="px-3 py-2.5 w-16">الترتيب</th>
                <th className="px-3 py-2.5 w-14">العمود</th>
                <th className="px-3 py-2.5">اسم العمود في الإكسيل</th>
                <th className="px-3 py-2.5">النوع والتنسيق</th>
                <th className="px-3 py-2.5 w-32">إجراءات</th>
              </tr>
            </thead>
            <SortableContext
              items={resolvedColumns.map((c) => c.key)}
              strategy={verticalListSortingStrategy}
            >
              <tbody className="divide-y divide-slate-200 dark:divide-slate-800">
                {resolvedColumns.map((col, idx) => (
                  <SortableColumnRow
                    key={col.key}
                    col={col}
                    idx={idx}
                    totalCount={resolvedColumns.length}
                    isEditing={editingKey === col.key}
                    editingName={editingName}
                    onEditingNameChange={setEditingName}
                    onStartRename={startRename}
                    onSaveRename={saveRename}
                    onCancelRename={() => {
                      setEditingKey(null);
                      setEditingName('');
                    }}
                    onMoveColumn={moveColumn}
                    onDeleteColumnRow={handleDeleteColumnRow}
                    onChangeCustomColumnType={onChangeCustomColumnType}
                  />
                ))}
              </tbody>
            </SortableContext>
          </table>
        </DndContext>
      </div>

      {hiddenColumns.length > 0 && (
        <div
          data-testid="deleted-excel-columns-panel"
          className="rounded-lg border border-amber-200 dark:border-amber-900/60 bg-amber-50/60 dark:bg-amber-950/20 p-4 space-y-2.5"
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="text-xs font-bold text-amber-900 dark:text-amber-200">
              الأعمدة المحذوفة من الجدول وملف الإكسيل ({hiddenColumns.length}):
            </span>
            {onRestoreAllColumns && (
              <button
                type="button"
                data-testid="restore-all-excel-columns-btn"
                onClick={onRestoreAllColumns}
                className="inline-flex items-center gap-1 rounded-md border border-amber-300 dark:border-amber-700 bg-white dark:bg-slate-800 px-2.5 py-1 text-[11px] font-semibold text-amber-900 dark:text-amber-200 hover:bg-amber-100/70 dark:hover:bg-slate-700 transition-colors"
              >
                <RotateCcw className="w-3 h-3" />
                استعادة كل الأعمدة المحذوفة
              </button>
            )}
          </div>
          <div className="flex flex-wrap gap-1.5">
            {hiddenColumns.map((colKey) => {
              const title = (columnTitles && columnTitles[colKey]) || colKey;
              return (
                <span
                  key={colKey}
                  className="inline-flex items-center gap-1.5 rounded-md border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-2.5 py-1 text-xs text-slate-700 dark:text-slate-200"
                >
                  <span>{title}</span>
                  {onRestoreHiddenColumn && (
                    <button
                      type="button"
                      data-testid={`restore-excel-col-${colKey}`}
                      onClick={() => onRestoreHiddenColumn(colKey)}
                      className="text-[11px] font-bold text-emerald-700 dark:text-emerald-400 hover:underline"
                    >
                      استعادة
                    </button>
                  )}
                </span>
              );
            })}
          </div>
        </div>
      )}
    </section>
  );
};
