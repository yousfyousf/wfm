import React, { useEffect, useRef, useState } from 'react';
import { Camera, Download, Trash2 } from 'lucide-react';
import type { CodeTemplateDefinition } from '../utils/templatesClient';
import { computeCodeIndicator } from '../utils/flowmeterMonthlyTemplate';
import { exportCodeTemplateToExcelBlob } from '../utils/flowmeterMonthlyExcel';
import { triggerBlobDownload } from '../utils/whatsappShare';
import { compressPhotoToDataUrl } from '../utils/photoCompress';
import { collectGridColumnSuggestions } from '../utils/cellSuggestions';
import {
  allCells,
  applyAssignmentsToStringGrid,
  applyCellClick,
  cellKey,
  cellsToSelection,
  columnCells,
  pasteAssignments,
  rowCells,
  selectionCoords,
  selectionToTsv,
  type CellCoord,
} from '../utils/cellSelection';
import { CellSelectionBar } from './CellSelectionBar';
import { SuggestionInput } from './SuggestionInput';
import { copyTextToClipboard } from '../utils/bulkExport';

export const CodeDesignedTemplateView: React.FC<{
  templateTabId: string;
  definition: CodeTemplateDefinition;
  onNotify?: (type: 'success' | 'info' | 'error', message: string) => void;
}> = ({ templateTabId, definition, onNotify }) => {
  const storageKey = `balaghat_code_template_${templateTabId}_v1`;
  const [values, setValues] = useState<Record<string, Record<string, string>>>(() => {
    try {
      const raw = localStorage.getItem(storageKey);
      if (raw) return JSON.parse(raw) as Record<string, Record<string, string>>;
    } catch { /* ignore */ }
    return {};
  });
  const [exporting, setExporting] = useState(false);
  const [cellSelection, setCellSelection] = useState<Set<string>>(new Set());
  const [cellAnchor, setCellAnchor] = useState<CellCoord | null>(null);
  const editableColumns = definition.columns.filter((c) => c.type !== 'image');
  const fileInputs = useRef<Record<string, HTMLInputElement | null>>({});
  const rows = definition.rows.length > 0 ? definition.rows : ['صف 1'];

  useEffect(() => {
    try {
      localStorage.setItem(storageKey, JSON.stringify(values));
    } catch {
      onNotify?.('error', 'مساحة التخزين المحلية ممتلئة؛ احذف بعض الصور.');
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [values, storageKey]);

  const handleCellClick = (rowIdx: number, colIdx: number, e: React.MouseEvent) => {
    const mode = e.shiftKey ? 'range' : e.ctrlKey || e.metaKey ? 'toggle' : 'single';
    // النقرة العادية داخل حقل التحرير للكتابة؛ التحديد المتعدد بـ Ctrl/Shift أو نقرة على إطار الخلية
    if (mode === 'single' && (e.target as HTMLElement).tagName === 'INPUT') return;
    const next = applyCellClick(cellSelection, cellAnchor, { row: rowIdx, col: colIdx }, mode);
    setCellSelection(next.selection);
    setCellAnchor(next.anchor);
  };

  const selectedAssignments = (value: string) =>
    selectionCoords(cellSelection)
      .filter((c) => rows[c.row] && editableColumns[c.col])
      .map((c) => ({ rowKey: rows[c.row], colKey: editableColumns[c.col].id, value }));

  const applyCellAssignments = (
    assignments: Array<{ rowKey: string; colKey: string; value: string }>,
    verb: string
  ) => {
    const valid = assignments.filter((a) => {
      const col = definition.columns.find((c) => c.id === a.colKey);
      if (!col || col.type === 'image') return false;
      if (col.type === 'number' && a.value.trim() !== '' && !Number.isFinite(Number(a.value))) return false;
      return true;
    });
    if (valid.length === 0) {
      onNotify?.('error', 'لا توجد خلايا قابلة للتطبيق (تحقق أن القيمة رقمية للأعمدة الرقمية).');
      return;
    }
    const { values: next, changed } = applyAssignmentsToStringGrid(values, valid);
    setValues(next);
    onNotify?.('success', `${verb} ${changed} خلية في قالب «${definition.name}» وحُفظت محلياً.`);
  };

  const setValue = (row: string, colId: string, value: string) => {
    setValues((prev) => ({ ...prev, [row]: { ...(prev[row] || {}), [colId]: value } }));
  };

  const handleExport = async () => {
    setExporting(true);
    try {
      const blob = await exportCodeTemplateToExcelBlob({ definition, values });
      triggerBlobDownload(blob, `${definition.name}.xlsx`);
      onNotify?.('success', 'تم تصدير Excel للقالب المصمم بالكود.');
    } catch {
      onNotify?.('error', 'تعذر تصدير Excel.');
    } finally {
      setExporting(false);
    }
  };

  return (
    <div data-testid="code-template-view" className="space-y-4">
      <div className="glass-surface rounded-2xl p-4 flex flex-wrap items-center gap-3">
        <div className="text-xs font-bold">{definition.name}</div>
        {definition.description && (
          <p className="w-full text-[11px] text-slate-500 dark:text-slate-400">{definition.description}</p>
        )}
        <button
          type="button"
          data-testid="code-template-export-btn"
          disabled={exporting}
          onClick={() => void handleExport()}
          className="accent-btn ms-auto inline-flex items-center gap-1.5 rounded-xl px-4 py-2 text-xs font-bold text-white disabled:opacity-50"
        >
          <Download className="w-3.5 h-3.5" />
          <span>{exporting ? 'جاري التصدير…' : 'تصدير Excel'}</span>
        </button>
      </div>

      <p className="text-[11px] text-slate-500 dark:text-slate-400">
        تحديد متعدد: Ctrl+نقرة لإضافة خلايا، Shift+نقرة لنطاق، نقرة على عنوان عمود لتحديده كاملاً،
        وعلى اسم الصف لتحديده كاملاً — ثم نسخ/تعبئة/لصق/مسح من الشريط. أثناء الكتابة تظهر قيم سابقة لنفس العمود كاقتراحات.
      </p>
      <CellSelectionBar
        count={cellSelection.size}
        fillSuggestions={
          selectionCoords(cellSelection).length > 0 &&
          new Set(selectionCoords(cellSelection).map((c) => c.col)).size === 1 &&
          editableColumns[selectionCoords(cellSelection)[0].col]
            ? collectGridColumnSuggestions(
                values,
                editableColumns[selectionCoords(cellSelection)[0].col].id,
                rows,
                { limit: 50 }
              )
            : []
        }
        onCopy={() => {
          const tsv = selectionToTsv(cellSelection, (r, c) =>
            editableColumns[c] ? values[rows[r]]?.[editableColumns[c].id] ?? '' : ''
          );
          void copyTextToClipboard(tsv).then((ok) =>
            onNotify?.(ok ? 'success' : 'error', ok ? `تم نسخ ${cellSelection.size} خلية (TSV يصلح للصق في Excel).` : 'تعذر النسخ.')
          );
        }}
        onFill={(value) => {
          const coords = selectionCoords(cellSelection);
          if (coords.length === 0) return;
          applyCellAssignments(
            pasteAssignments({
              text: value,
              anchor: coords[0],
              rowKeys: rows,
              colKeys: editableColumns.map((c) => c.id),
              selection: cellSelection,
            }),
            'تمت تعبئة/لصق'
          );
        }}
        onClearCells={() => applyCellAssignments(selectedAssignments(''), 'تم مسح')}
        onDeselect={() => setCellSelection(new Set())}
      />

      <div className="overflow-x-auto rounded-2xl border border-slate-200 dark:border-slate-700">
        <table className="w-full text-[11px] border-collapse">
          <thead className="bg-slate-800 text-white">
            <tr>
              <th className="px-3 py-2 border border-slate-700 text-start">
                <button
                  type="button"
                  data-testid="code-template-select-all-btn"
                  title="تحديد كل الخلايا القابلة للتحرير"
                  onClick={() => setCellSelection(cellsToSelection(allCells(rows.length, editableColumns.length)))}
                  className="hover:underline"
                >
                  الصف / المنطقة ☐
                </button>
              </th>
              {definition.columns.map((col) => {
                const editableIdx = editableColumns.findIndex((c) => c.id === col.id);
                return (
                  <th key={col.id} className="px-3 py-2 border border-slate-700 text-start whitespace-nowrap">
                    {editableIdx >= 0 ? (
                      <button
                        type="button"
                        data-testid={`code-template-select-column-${col.id}`}
                        title={`تحديد عمود «${col.name}» كاملاً`}
                        onClick={() => setCellSelection(cellsToSelection(columnCells(editableIdx, rows.length)))}
                        className="hover:underline"
                      >
                        {col.name}{col.required ? ' *' : ''}
                      </button>
                    ) : (
                      <>{col.name}{col.required ? ' *' : ''}</>
                    )}
                  </th>
                );
              })}
            </tr>
          </thead>
          <tbody className="bg-white dark:bg-slate-900">
            {rows.map((rowLabel, rowIdx) => (
              <tr key={rowLabel}>
                <td className="px-3 py-1.5 border border-slate-200 dark:border-slate-800 font-semibold whitespace-nowrap">
                  <button
                    type="button"
                    data-testid={`code-template-select-row-${rowIdx}`}
                    title={`تحديد صف «${rowLabel}» كاملاً`}
                    onClick={() => setCellSelection(cellsToSelection(rowCells(rowIdx, editableColumns.length)))}
                    className="hover:underline"
                  >
                    {rowLabel}
                  </button>
                </td>
                {definition.columns.map((col) => {
                  const value = values[rowLabel]?.[col.id] ?? '';
                  const inputKey = `${rowLabel}|${col.id}`;
                  const editableIdx = editableColumns.findIndex((c) => c.id === col.id);
                  const isCellSelected =
                    editableIdx >= 0 && cellSelection.has(cellKey(rowIdx, editableIdx));
                  return (
                    <td
                      key={col.id}
                      data-selected={isCellSelected ? 'true' : undefined}
                      onClick={
                        editableIdx >= 0
                          ? (e) => handleCellClick(rowIdx, editableIdx, e)
                          : undefined
                      }
                      className={`px-2 py-1 border border-slate-200 dark:border-slate-800 text-center ${
                        isCellSelected ? 'bg-sky-500/20 ring-2 ring-inset ring-sky-500' : ''
                      }`}
                    >
                      {col.type === 'image' ? (
                        <>
                          <input
                            ref={(el) => { fileInputs.current[inputKey] = el; }}
                            type="file"
                            accept="image/*"
                            className="hidden"
                            aria-label={`${col.name} ${rowLabel}`}
                            onChange={(e) => {
                              const file = e.target.files?.[0];
                              e.target.value = '';
                              if (!file) return;
                              void compressPhotoToDataUrl(file)
                                .then((dataUrl) => setValue(rowLabel, col.id, dataUrl))
                                .catch((err: unknown) =>
                                  onNotify?.('error', err instanceof Error ? err.message : 'تعذر حفظ الصورة.')
                                );
                            }}
                          />
                          {value.startsWith('data:image/') ? (
                            <span className="inline-flex items-center gap-1">
                              <img src={value} alt={`${col.name} ${rowLabel}`} className="w-10 h-10 object-cover rounded" />
                              <button type="button" aria-label={`حذف ${col.name} ${rowLabel}`} onClick={() => setValue(rowLabel, col.id, '')} className="p-1 text-rose-500">
                                <Trash2 className="w-3.5 h-3.5" />
                              </button>
                            </span>
                          ) : (
                            <button
                              type="button"
                              onClick={() => fileInputs.current[inputKey]?.click()}
                              className="inline-flex items-center gap-1 rounded-lg border border-sky-500/40 bg-sky-500/10 px-2 py-1 text-[10px] font-bold text-sky-700 dark:text-sky-300"
                            >
                              <Camera className="w-3.5 h-3.5" /> رفع صورة
                            </button>
                          )}
                        </>
                      ) : col.type === 'text' || col.type === 'number' ? (
                          <SuggestionInput
                            suggestions={collectGridColumnSuggestions(values, col.id, rows, { limit: 100 })}
                            type={col.type === 'number' ? 'number' : 'text'}
                            step={col.type === 'number' ? 'any' : undefined}
                            ariaLabel={`${col.name} ${rowLabel}`}
                            value={value}
                            onValueChange={(v) => setValue(rowLabel, col.id, v)}
                            wrapperClassName="relative w-full min-w-[7rem]"
                            className="w-full min-w-[7rem] text-center rounded border border-slate-200 dark:border-slate-700 bg-transparent px-1.5 py-1 focus:border-sky-500 focus:outline-none"
                          />
                        ) : (
                          <input
                            type={col.type === 'date' ? 'date' : 'time'}
                            aria-label={`${col.name} ${rowLabel}`}
                            defaultValue={value}
                            key={`${inputKey}|${value}`}
                            onBlur={(e) => setValue(rowLabel, col.id, e.currentTarget.value)}
                            onKeyDown={(e) => { if (e.key === 'Enter') e.currentTarget.blur(); }}
                            className="w-full min-w-[7rem] text-center rounded border border-slate-200 dark:border-slate-700 bg-transparent px-1.5 py-1 focus:border-sky-500 focus:outline-none"
                          />
                        )}
                    </td>
                  );
                })}
              </tr>
            ))}
          </tbody>
        </table>
      </div>


      {definition.indicators.length > 0 && (
        <div data-testid="code-template-indicators" className="glass-surface rounded-2xl p-4 space-y-2">
          <div className="text-xs font-bold">المؤشرات</div>
          <div className="flex flex-wrap gap-2">
            {definition.indicators.map((ind, idx) => {
              const col = definition.columns.find((c) => c.name === ind.column || c.id === ind.column);
              const nums = rows.map((r) => {
                const raw = col ? values[r]?.[col.id] ?? '' : '';
                const n = Number(raw);
                return raw !== '' && Number.isFinite(n) ? n : null;
              });
              const result = computeCodeIndicator(nums, ind.kind, rows.length);
              return (
                <span key={idx} className="rounded-lg bg-sky-500/10 border border-sky-500/30 px-3 py-1.5 text-xs font-bold">
                  {ind.label || `${ind.column} (${ind.kind})`}:{' '}
                  <span className="font-mono-num">{Math.round(result * 100) / 100}{ind.kind === 'completion' ? '%' : ''}</span>
                </span>
              );
            })}
          </div>
        </div>
      )}
    </div>
  );
};
