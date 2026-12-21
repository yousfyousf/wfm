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
import { adaptExcelStyleForTemplate, type ExcelTableStyleConfig } from '../utils/excelStyleConfig';
import { useLanguage } from '../utils/i18n';
import { toProviderFacingError } from '../utils/providerError';

export const CodeDesignedTemplateView: React.FC<{
  templateTabId: string;
  definition: CodeTemplateDefinition;
  onNotify?: (type: 'success' | 'info' | 'error', message: string) => void;
  /** Read-only page preview before saving (designer): no storage, no export. */
  preview?: boolean;
  /** Excel formatting chosen for this template in the Excel hub. */
  excelStyle?: ExcelTableStyleConfig;
}> = ({ templateTabId, definition, onNotify, preview = false, excelStyle }) => {
  const { language, dir } = useLanguage();
  const isEn = language === 'en';
  const tr = (ar: string, en: string) => isEn ? en : ar;
  const storageKey = `balaghat_code_template_${templateTabId}_v1`;
  const [values, setValues] = useState<Record<string, Record<string, string>>>(() => {
    if (preview) return {};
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
    if (preview) return;
    try {
      localStorage.setItem(storageKey, JSON.stringify(values));
    } catch {
      onNotify?.('error', tr('مساحة التخزين المحلية ممتلئة؛ احذف بعض الصور.', 'Local storage is full; delete some photos.'));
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
      onNotify?.('error', tr('لا توجد خلايا قابلة للتطبيق (تحقق أن القيمة رقمية للأعمدة الرقمية).', 'No applicable cells. Check that values in number columns are numeric.'));
      return;
    }
    const { values: next, changed } = applyAssignmentsToStringGrid(values, valid);
    setValues(next);
    onNotify?.('success', isEn
      ? `${verb} ${changed} cell(s) in template “${definition.name}” and saved locally.`
      : `${verb} ${changed} خلية في قالب «${definition.name}» وحُفظت محلياً.`);
  };

  const setValue = (row: string, colId: string, value: string) => {
    setValues((prev) => ({ ...prev, [row]: { ...(prev[row] || {}), [colId]: value } }));
  };

  const handleExport = async () => {
    setExporting(true);
    try {
      const blob = await exportCodeTemplateToExcelBlob({
        definition,
        values,
        language,
        styleConfig: adaptExcelStyleForTemplate(excelStyle, {
          name: definition.page?.title || definition.name,
          labels: [
            ...definition.columns.map((c) => c.name),
            ...definition.indicators.map((i) => i.label || i.column),
            ...(definition.page?.sections.map((sec) => sec.title || '') || []),
          ],
        }),
      });
      triggerBlobDownload(blob, `${definition.name}.xlsx`);
      onNotify?.('success', tr('تم تصدير Excel للقالب المصمم بالكود.', 'Code-designed template exported to Excel.'));
    } catch {
      onNotify?.('error', tr('تعذر تصدير Excel.', 'Could not export Excel.'));
    } finally {
      setExporting(false);
    }
  };


  const page = definition.page;
  const themeAccent =
    page?.theme === 'emerald' ? 'from-emerald-600 to-teal-600'
    : page?.theme === 'violet' ? 'from-violet-600 to-fuchsia-600'
    : page?.theme === 'slate' ? 'from-slate-700 to-slate-900'
    : 'from-sky-600 to-indigo-700';
  const numericSeries = (column: string) => {
    const col = definition.columns.find((c) => c.name === column || c.id === column);
    return rows.map((r) => {
      const raw = col ? values[r]?.[col.id] ?? '' : '';
      const n = Number(raw);
      return { label: r, value: raw !== '' && Number.isFinite(n) ? n : 0 };
    });
  };
  const renderChart = (section: NonNullable<CodeTemplateDefinition['page']>['sections'][number]) => {
    if (!section.chart) return null;
    const data = numericSeries(section.chart.column);
    const max = Math.max(1, ...data.map((d) => d.value));
    const total = data.reduce((a, d) => a + Math.max(0, d.value), 0);
    return (
      <div data-testid={`code-template-chart-${section.id}`} className="glass-surface rounded-2xl p-4 space-y-3">
        <div className="text-xs font-bold">{section.title || section.chart.label || section.chart.column}</div>
        {section.chart.kind === 'pie' ? (
          <div className="flex flex-wrap items-center gap-4">
            <div
              aria-hidden
              className="h-28 w-28 rounded-full shrink-0"
              style={{
                background: total > 0
                  ? `conic-gradient(${data.map((d, i) => {
                      const start = data.slice(0, i).reduce((a, x) => a + Math.max(0, x.value), 0) / total * 360;
                      const end = start + Math.max(0, d.value) / total * 360;
                      const colors = ['#0284c7', '#059669', '#7c3aed', '#d97706', '#e11d48', '#0891b2'];
                      return `${colors[i % colors.length]} ${start}deg ${end}deg`;
                    }).join(', ')})`
                  : '#e2e8f0',
              }}
            />
            <ul className="text-[11px] space-y-1">
              {data.map((d) => (
                <li key={d.label}>{d.label}: <strong className="tabular-nums">{d.value}</strong>{total > 0 ? ` (${Math.round(Math.max(0, d.value) / total * 100)}%)` : ''}</li>
              ))}
            </ul>
          </div>
        ) : section.chart.kind === 'line' ? (
          <svg viewBox="0 0 320 120" className="w-full h-32" role="img" aria-label={section.title || section.chart.column}>
            <polyline
              fill="none" stroke="#0284c7" strokeWidth="3" strokeLinejoin="round" strokeLinecap="round"
              points={data.map((d, i) => `${data.length > 1 ? i / (data.length - 1) * 300 + 10 : 160},${105 - d.value / max * 90}`).join(' ')}
            />
            {data.map((d, i) => (
              <g key={d.label}>
                <circle cx={data.length > 1 ? i / (data.length - 1) * 300 + 10 : 160} cy={105 - d.value / max * 90} r="4" fill="#0284c7" />
                <text x={data.length > 1 ? i / (data.length - 1) * 300 + 10 : 160} y="118" fontSize="8" textAnchor="middle" fill="currentColor">{d.label}</text>
              </g>
            ))}
          </svg>
        ) : (
          <div className="space-y-1.5">
            {data.map((d) => (
              <div key={d.label} className="grid grid-cols-[7rem_1fr_3rem] items-center gap-2 text-[11px]">
                <span className="truncate font-semibold">{d.label}</span>
                <span className="h-4 rounded bg-slate-500/10 overflow-hidden">
                  <span className={`block h-full rounded bg-gradient-to-r ${themeAccent}`} style={{ width: `${Math.max(0, d.value) / max * 100}%` }} />
                </span>
                <span className="tabular-nums font-bold">{d.value}</span>
              </div>
            ))}
          </div>
        )}
      </div>
    );
  };
  const indicatorsSection = definition.indicators.length > 0 ? (
<div data-testid="code-template-indicators" className="glass-surface rounded-2xl p-4 space-y-2">
          <div className="text-xs font-bold">{tr('المؤشرات', 'Indicators')}</div>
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
  ) : null;
  const tableSection = (
    <div className="space-y-3">
      <p className="text-[11px] text-slate-500 dark:text-slate-400">
        {tr(
          'تحديد متعدد: Ctrl+نقرة لإضافة خلايا، Shift+نقرة لنطاق، نقرة على عنوان عمود لتحديده كاملاً، وعلى اسم الصف لتحديده كاملاً — ثم نسخ/تعبئة/لصق/مسح من الشريط. أثناء الكتابة تظهر قيم سابقة لنفس العمود كاقتراحات.',
          'Multi-select: Ctrl-click to add cells, Shift-click to select a range, click a column heading to select the column, or a row label to select the row. Then copy, fill/paste, or clear from the toolbar. Previous values in the same column appear as you type.'
        )}
      </p>
      <CellSelectionBar
        count={cellSelection.size}
        unitLabel={tr('خلية', 'cell(s)')}
        fillPlaceholder={tr('قيمة التعبئة / الصق هنا', 'Fill value / paste here')}
        hint={tr('يمكن لصق شبكة TSV مباشرة في التحديد.', 'A TSV grid can be pasted directly into the selection.')}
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
            onNotify?.(ok ? 'success' : 'error', ok
              ? (isEn ? `Copied ${cellSelection.size} cell(s) (TSV, ready to paste into Excel).` : `تم نسخ ${cellSelection.size} خلية (TSV يصلح للصق في Excel).`)
              : tr('تعذر النسخ.', 'Could not copy.'))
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
            tr('تمت تعبئة/لصق', 'Filled/pasted')
          );
        }}
        onClearCells={() => applyCellAssignments(selectedAssignments(''), tr('تم مسح', 'Cleared'))}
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
                  title={tr('تحديد كل الخلايا القابلة للتحرير', 'Select all editable cells')}
                  onClick={() => setCellSelection(cellsToSelection(allCells(rows.length, editableColumns.length)))}
                  className="hover:underline"
                >
                  {tr('الصف / المنطقة ☐', 'Row / area ☐')}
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
                        title={isEn ? `Select entire column “${col.name}”` : `تحديد عمود «${col.name}» كاملاً`}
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
                    title={isEn ? `Select entire row “${rowLabel}”` : `تحديد صف «${rowLabel}» كاملاً`}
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
                                  onNotify?.('error', toProviderFacingError(err, tr('تعذر حفظ الصورة.', 'Could not save the image.'), isEn))
                                );
                            }}
                          />
                          {value.startsWith('data:image/') ? (
                            <span className="inline-flex items-center gap-1">
                              <img src={value} alt={`${col.name} ${rowLabel}`} className="w-10 h-10 object-cover rounded" />
                              <button type="button" aria-label={isEn ? `Delete ${col.name} ${rowLabel}` : `حذف ${col.name} ${rowLabel}`} onClick={() => setValue(rowLabel, col.id, '')} className="p-1 text-rose-500">
                                <Trash2 className="w-3.5 h-3.5" />
                              </button>
                            </span>
                          ) : (
                            <button
                              type="button"
                              onClick={() => fileInputs.current[inputKey]?.click()}
                              className="inline-flex items-center gap-1 rounded-lg border border-sky-500/40 bg-sky-500/10 px-2 py-1 text-[10px] font-bold text-sky-700 dark:text-sky-300"
                            >
                              <Camera className="w-3.5 h-3.5" /> {tr('رفع صورة', 'Upload photo')}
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


    </div>
  );
  const defaultSections: NonNullable<CodeTemplateDefinition['page']>['sections'] = [
    ...(definition.indicators.length > 0 ? [{ id: 'indicators', type: 'indicators' as const, span: 2 as const }] : []),
    { id: 'table', type: 'table' as const, span: 2 as const },
  ];
  const sections = page?.sections?.length ? page.sections : defaultSections;

  return (
    <div data-testid="code-template-view" className="space-y-4" dir={dir} lang={language}>
      <div className={`rounded-2xl p-4 flex flex-wrap items-center gap-3 text-white bg-gradient-to-l ${themeAccent}`}>
        <div className="text-sm font-extrabold">{page?.title || definition.name}</div>
        {(page?.subtitle || definition.description) && (
          <p className="w-full text-[11px] text-white/85">{page?.subtitle || definition.description}</p>
        )}
        {!preview && (<button
          type="button"
          data-testid="code-template-export-btn"
          disabled={exporting}
          onClick={() => void handleExport()}
          className="accent-btn ms-auto inline-flex items-center gap-1.5 rounded-xl px-4 py-2 text-xs font-bold text-white disabled:opacity-50"
        >
          <Download className="w-3.5 h-3.5" />
          <span>{exporting ? tr('جاري التصدير…', 'Exporting…') : tr('تصدير Excel', 'Export Excel')}</span>
        </button>)}
      </div>

      <div className={`grid grid-cols-1 lg:grid-cols-2 ${page?.density === 'compact' ? 'gap-2' : 'gap-4'}`}>
        {sections.map((section) => (
          <div key={section.id} data-testid={`code-template-section-${section.id}`} className={section.span === 2 ? 'lg:col-span-2' : ''}>
            {section.type === 'indicators' ? indicatorsSection
              : section.type === 'chart' ? renderChart(section)
              : section.type === 'text' ? (
                <div className="glass-surface rounded-2xl p-4 space-y-1.5 h-full">
                  {section.title && <div className="text-xs font-bold">{section.title}</div>}
                  <p className="text-[11px] leading-relaxed text-slate-600 dark:text-slate-300">{section.text}</p>
                </div>
              ) : (
                <div className="space-y-2">
                  {section.title && <div className="text-xs font-bold">{section.title}</div>}
                  {tableSection}
                </div>
              )}
          </div>
        ))}
      </div>
    </div>
  );
};
