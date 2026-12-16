import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Camera, Download, Trash2 } from 'lucide-react';
import {
  FLOWMETER_MONTHLY_REGIONS,
  computeRegionIndicators,
  flowmeterQuantity,
  monthDayDates,
  type FlowmeterMonthData,
} from '../utils/flowmeterMonthlyTemplate';
import { exportFlowmeterMonthlyToExcelBlob } from '../utils/flowmeterMonthlyExcel';
import { triggerBlobDownload } from '../utils/whatsappShare';

const MAX_PHOTO_BYTES = 350_000;

export async function compressPhotoToDataUrl(file: File): Promise<string> {
  if (!file.type.startsWith('image/')) throw new Error('الملف ليس صورة.');
  const bitmap = await createImageBitmap(file);
  const scale = Math.min(1, 1024 / Math.max(bitmap.width, bitmap.height));
  const canvas = document.createElement('canvas');
  canvas.width = Math.max(1, Math.round(bitmap.width * scale));
  canvas.height = Math.max(1, Math.round(bitmap.height * scale));
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('تعذر معالجة الصورة.');
  ctx.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
  let quality = 0.72;
  let dataUrl = canvas.toDataURL('image/jpeg', quality);
  while (dataUrl.length > MAX_PHOTO_BYTES * 1.37 && quality > 0.35) {
    quality -= 0.12;
    dataUrl = canvas.toDataURL('image/jpeg', quality);
  }
  if (dataUrl.length > MAX_PHOTO_BYTES * 1.37) {
    throw new Error('الصورة كبيرة جداً حتى بعد الضغط؛ اختر صورة أصغر.');
  }
  return dataUrl;
}

interface StoredState {
  data: Record<string, FlowmeterMonthData>;
  photos: Record<string, Record<string, string>>;
}

function loadStored(key: string): StoredState {
  try {
    const raw = localStorage.getItem(key);
    if (raw) {
      const parsed = JSON.parse(raw) as StoredState;
      if (parsed && typeof parsed === 'object') {
        return { data: parsed.data || {}, photos: parsed.photos || {} };
      }
    }
  } catch { /* ignore */ }
  return { data: {}, photos: {} };
}

export const FlowmeterMonthlyTemplateView: React.FC<{
  templateTabId: string;
  onNotify?: (type: 'success' | 'info' | 'error', message: string) => void;
}> = ({ templateTabId, onNotify }) => {
  const now = new Date();
  const [year, setYear] = useState(now.getFullYear());
  const [month, setMonth] = useState(now.getMonth() + 1);
  const storageKey = `balaghat_flowmeter_monthly_${templateTabId}_v1`;
  const [stored, setStored] = useState<StoredState>(() => loadStored(storageKey));
  const [exporting, setExporting] = useState(false);
  const fileInputs = useRef<Record<string, HTMLInputElement | null>>({});

  const monthKey = `${year}-${String(month).padStart(2, '0')}`;
  const dates = useMemo(() => monthDayDates(year, month), [year, month]);
  const data: FlowmeterMonthData = stored.data[monthKey] || {};
  const photos = stored.photos[monthKey] || {};

  useEffect(() => {
    try {
      localStorage.setItem(storageKey, JSON.stringify(stored));
    } catch {
      onNotify?.('error', 'مساحة التخزين المحلية ممتلئة؛ احذف بعض الصور أو صدّر Excel كنسخة احتياطية.');
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [stored, storageKey]);

  const setEntry = (region: string, date: string, field: 'before' | 'after', raw: string) => {
    const value = raw.trim() === '' ? null : Number(raw);
    if (value !== null && !Number.isFinite(value)) return;
    setStored((prev) => {
      const monthData = { ...(prev.data[monthKey] || {}) };
      const regionData = { ...(monthData[region] || {}) };
      regionData[date] = { ...(regionData[date] || { before: null, after: null }), [field]: value };
      monthData[region] = regionData;
      return { ...prev, data: { ...prev.data, [monthKey]: monthData } };
    });
  };

  const setPhoto = async (region: string, file: File | undefined) => {
    if (!file) return;
    try {
      const dataUrl = await compressPhotoToDataUrl(file);
      setStored((prev) => ({
        ...prev,
        photos: {
          ...prev.photos,
          [monthKey]: { ...(prev.photos[monthKey] || {}), [region]: dataUrl },
        },
      }));
      onNotify?.('success', `تم حفظ صورة قراءة «${region}».`);
    } catch (e) {
      onNotify?.('error', e instanceof Error ? e.message : 'تعذر حفظ الصورة.');
    }
  };

  const removePhoto = (region: string) => {
    setStored((prev) => {
      const next = { ...(prev.photos[monthKey] || {}) };
      delete next[region];
      return { ...prev, photos: { ...prev.photos, [monthKey]: next } };
    });
  };

  const handleExport = async () => {
    setExporting(true);
    try {
      const blob = await exportFlowmeterMonthlyToExcelBlob({
        year,
        month,
        regions: FLOWMETER_MONTHLY_REGIONS,
        data,
        photos,
      });
      triggerBlobDownload(blob, `قراءة-الفلوميتر-والكمية-${monthKey}.xlsx`);
      onNotify?.('success', 'تم تصدير Excel بصيغ حية ومؤشرات وصور القراءة المضمّنة.');
    } catch {
      onNotify?.('error', 'تعذر تصدير Excel.');
    } finally {
      setExporting(false);
    }
  };

  const grandTotal = FLOWMETER_MONTHLY_REGIONS.reduce(
    (sum, r) => sum + computeRegionIndicators(data[r.name], dates).total,
    0
  );

  return (
    <div data-testid="flowmeter-monthly-view" className="space-y-4">
      <div className="glass-surface rounded-2xl p-4 flex flex-wrap items-end gap-3">
        <div className="space-y-1">
          <label className="block text-[11px] font-bold">الشهر</label>
          <select
            data-testid="flowmeter-month-select"
            value={month}
            onChange={(e) => setMonth(Number(e.target.value))}
            className="rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2 text-xs font-bold"
          >
            {Array.from({ length: 12 }, (_, i) => i + 1).map((m) => (
              <option key={m} value={m}>{m}</option>
            ))}
          </select>
        </div>
        <div className="space-y-1">
          <label className="block text-[11px] font-bold">السنة</label>
          <input
            data-testid="flowmeter-year-input"
            type="number"
            value={year}
            min={2000}
            max={2100}
            onChange={(e) => setYear(Number(e.target.value) || now.getFullYear())}
            className="w-24 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2 text-xs font-bold"
          />
        </div>
        <div className="text-xs font-bold">
          {dates.length} يوم · {FLOWMETER_MONTHLY_REGIONS.length} منطقة · TOTAL:{' '}
          <span className="font-mono-num text-emerald-700 dark:text-emerald-300">{grandTotal.toLocaleString('en-US')}</span>
        </div>
        <button
          type="button"
          data-testid="flowmeter-export-excel-btn"
          disabled={exporting}
          onClick={() => void handleExport()}
          className="accent-btn ms-auto inline-flex items-center gap-1.5 rounded-xl px-4 py-2 text-xs font-bold text-white disabled:opacity-50"
        >
          <Download className="w-3.5 h-3.5" />
          <span>{exporting ? 'جاري التصدير…' : 'تصدير Excel'}</span>
        </button>
        <p className="w-full text-[11px] text-slate-500 dark:text-slate-400">
          عبّئ «قبل» و«بعد» لكل منطقة ويوم، والكمية تُحسب تلقائياً (بعد − قبل). صورة القراءة لكل منطقة تُضغط وتُحفظ محلياً وتُضمّن في Excel.
        </p>
      </div>

      <div className="overflow-auto max-h-[70vh] rounded-2xl border border-slate-200 dark:border-slate-700">
        <table className="text-[11px] border-collapse min-w-max">
          <thead className="sticky top-0 z-20 bg-slate-800 text-white">
            <tr>
              <th rowSpan={2} className="px-3 py-2 border border-slate-700 sticky start-0 bg-slate-800 z-30">CITY</th>
              <th rowSpan={2} className="px-3 py-2 border border-slate-700 sticky start-[9rem] bg-slate-800 z-30">اسم المدينة/ قرية</th>
              {dates.map((d) => (
                <th key={d} colSpan={3} className="px-2 py-1.5 border border-slate-700 text-center font-mono-num">{d}</th>
              ))}
              <th rowSpan={2} className="px-3 py-2 border border-slate-700">TOTAL</th>
              <th rowSpan={2} className="px-3 py-2 border border-slate-700">صورة القراءة</th>
            </tr>
            <tr>
              {dates.map((d) => (
                <React.Fragment key={`${d}-sub`}>
                  <th className="px-2 py-1 border border-slate-700">قبل</th>
                  <th className="px-2 py-1 border border-slate-700">بعد</th>
                  <th className="px-2 py-1 border border-slate-700">الكمية</th>
                </React.Fragment>
              ))}
            </tr>
          </thead>
          <tbody className="bg-white dark:bg-slate-900">
            {FLOWMETER_MONTHLY_REGIONS.map((region) => {
              const indicators = computeRegionIndicators(data[region.name], dates);
              const photo = photos[region.name];
              return (
                <tr key={region.name} className="hover:bg-slate-50 dark:hover:bg-slate-800/60">
                  <td className="px-3 py-1.5 border border-slate-200 dark:border-slate-800 sticky start-0 bg-white dark:bg-slate-900 whitespace-nowrap" dir="ltr">{region.city || '—'}</td>
                  <td className="px-3 py-1.5 border border-slate-200 dark:border-slate-800 sticky start-[9rem] bg-white dark:bg-slate-900 font-semibold whitespace-nowrap">{region.name}</td>
                  {dates.map((date) => {
                    const entry = data[region.name]?.[date];
                    const qty = flowmeterQuantity(entry);
                    return (
                      <React.Fragment key={`${region.name}-${date}`}>
                        {(['before', 'after'] as const).map((field) => (
                          <td key={field} className="px-1 py-1 border border-slate-200 dark:border-slate-800 text-center">
                            <input
                              type="number"
                              step="any"
                              dir="ltr"
                              aria-label={`${field === 'before' ? 'قبل' : 'بعد'} ${region.name} ${date}`}
                              defaultValue={entry?.[field] ?? ''}
                              key={`${monthKey}|${region.name}|${date}|${field}|${entry?.[field] ?? ''}`}
                              onBlur={(e) => setEntry(region.name, date, field, e.currentTarget.value)}
                              onKeyDown={(e) => { if (e.key === 'Enter') e.currentTarget.blur(); }}
                              className="w-20 text-center rounded border border-slate-200 dark:border-slate-700 bg-transparent px-1 py-0.5 font-mono-num focus:border-sky-500 focus:outline-none"
                            />
                          </td>
                        ))}
                        <td className={`px-2 py-1 border border-slate-200 dark:border-slate-800 text-center font-mono-num font-bold ${qty !== null && qty < 0 ? 'text-rose-600' : 'text-sky-700 dark:text-sky-300'}`}>
                          {qty ?? '—'}
                        </td>
                      </React.Fragment>
                    );
                  })}
                  <td className="px-3 py-1.5 border border-slate-200 dark:border-slate-800 text-center font-mono-num font-bold text-emerald-700 dark:text-emerald-300">
                    {indicators.total}
                  </td>
                  <td className="px-2 py-1 border border-slate-200 dark:border-slate-800 text-center">
                    <input
                      ref={(el) => { fileInputs.current[region.name] = el; }}
                      type="file"
                      accept="image/*"
                      className="hidden"
                      aria-label={`صورة قراءة ${region.name}`}
                      onChange={(e) => {
                        void setPhoto(region.name, e.target.files?.[0]);
                        e.target.value = '';
                      }}
                    />
                    {photo ? (
                      <span className="inline-flex items-center gap-1">
                        <img src={photo} alt={`صورة قراءة ${region.name}`} className="w-10 h-10 object-cover rounded" />
                        <button type="button" aria-label={`حذف صورة ${region.name}`} onClick={() => removePhoto(region.name)} className="p-1 text-rose-500">
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </span>
                    ) : (
                      <button
                        type="button"
                        data-testid={`flowmeter-photo-btn-${region.name}`}
                        onClick={() => fileInputs.current[region.name]?.click()}
                        className="inline-flex items-center gap-1 rounded-lg border border-sky-500/40 bg-sky-500/10 px-2 py-1 text-[10px] font-bold text-sky-700 dark:text-sky-300"
                      >
                        <Camera className="w-3.5 h-3.5" /> رفع صورة
                      </button>
                    )}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>

      <div data-testid="flowmeter-region-indicators" className="glass-surface rounded-2xl p-4 space-y-3">
        <div className="text-xs font-bold">مؤشرات كل منطقة — {monthKey}</div>
        <div className="overflow-x-auto rounded-xl border border-slate-200 dark:border-slate-700">
          <table className="w-full text-[11px] border-collapse">
            <thead className="bg-slate-800 text-white">
              <tr>
                {['المنطقة', 'إجمالي الشهر', 'المتوسط اليومي', 'أعلى يوم', 'الأيام المعبأة', 'نسبة الاكتمال', 'آخر قراءة'].map((h) => (
                  <th key={h} className="px-3 py-2 border border-slate-700 text-start whitespace-nowrap">{h}</th>
                ))}
              </tr>
            </thead>
            <tbody className="bg-white dark:bg-slate-900">
              {FLOWMETER_MONTHLY_REGIONS.map((region) => {
                const ind = computeRegionIndicators(data[region.name], dates);
                return (
                  <tr key={region.name}>
                    <td className="px-3 py-1.5 border border-slate-200 dark:border-slate-800 font-semibold whitespace-nowrap">{region.name}</td>
                    <td className="px-3 py-1.5 border border-slate-200 dark:border-slate-800 font-mono-num">{ind.total}</td>
                    <td className="px-3 py-1.5 border border-slate-200 dark:border-slate-800 font-mono-num">{Math.round(ind.dailyAverage * 100) / 100}</td>
                    <td className="px-3 py-1.5 border border-slate-200 dark:border-slate-800 font-mono-num">{ind.maxDay ? `${ind.maxDay.quantity} (${ind.maxDay.date})` : '—'}</td>
                    <td className="px-3 py-1.5 border border-slate-200 dark:border-slate-800 font-mono-num">{ind.filledDays}/{dates.length}</td>
                    <td className="px-3 py-1.5 border border-slate-200 dark:border-slate-800 font-mono-num">{ind.completionPercent}%</td>
                    <td className="px-3 py-1.5 border border-slate-200 dark:border-slate-800 font-mono-num">{ind.lastReading ? `${ind.lastReading.value} (${ind.lastReading.date})` : '—'}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
};
