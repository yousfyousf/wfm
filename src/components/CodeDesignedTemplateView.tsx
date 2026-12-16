import React, { useEffect, useRef, useState } from 'react';
import { Camera, Download, Trash2 } from 'lucide-react';
import type { CodeTemplateDefinition } from '../utils/templatesClient';
import { computeCodeIndicator } from '../utils/flowmeterMonthlyTemplate';
import { exportCodeTemplateToExcelBlob } from '../utils/flowmeterMonthlyExcel';
import { triggerBlobDownload } from '../utils/whatsappShare';
import { compressPhotoToDataUrl } from './FlowmeterMonthlyTemplateView';
import { collectGridColumnSuggestions } from '../utils/cellSuggestions';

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

      <div className="overflow-x-auto rounded-2xl border border-slate-200 dark:border-slate-700">
        <table className="w-full text-[11px] border-collapse">
          <thead className="bg-slate-800 text-white">
            <tr>
              <th className="px-3 py-2 border border-slate-700 text-start">الصف / المنطقة</th>
              {definition.columns.map((col) => (
                <th key={col.id} className="px-3 py-2 border border-slate-700 text-start whitespace-nowrap">
                  {col.name}{col.required ? ' *' : ''}
                </th>
              ))}
            </tr>
          </thead>
          <tbody className="bg-white dark:bg-slate-900">
            {rows.map((rowLabel) => (
              <tr key={rowLabel}>
                <td className="px-3 py-1.5 border border-slate-200 dark:border-slate-800 font-semibold whitespace-nowrap">{rowLabel}</td>
                {definition.columns.map((col) => {
                  const value = values[rowLabel]?.[col.id] ?? '';
                  const inputKey = `${rowLabel}|${col.id}`;
                  return (
                    <td key={col.id} className="px-2 py-1 border border-slate-200 dark:border-slate-800 text-center">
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
                      ) : (
                        <input
                          list={col.type === 'text' || col.type === 'number' ? `code-suggestions-${col.id}` : undefined}
                          type={col.type === 'number' ? 'number' : col.type === 'date' ? 'date' : col.type === 'time' ? 'time' : 'text'}
                          step={col.type === 'number' ? 'any' : undefined}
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

      {definition.columns
        .filter((col) => col.type === 'text' || col.type === 'number')
        .map((col) => (
          <datalist key={col.id} id={`code-suggestions-${col.id}`}>
            {collectGridColumnSuggestions(values, col.id, rows, { limit: 100 }).map((v) => (
              <option key={v} value={v} />
            ))}
          </datalist>
        ))}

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
