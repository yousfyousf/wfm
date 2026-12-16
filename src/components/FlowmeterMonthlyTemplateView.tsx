import React, { useEffect, useMemo, useRef, useState } from 'react';
import { AlertTriangle, Camera, Download, Droplets, Eraser, Pencil, Save, Search, Trash2 } from 'lucide-react';
import {
  FLOWMETER_MONTHLY_REGIONS,
  computeRegionIndicators,
  deleteFlowmeterReading,
  flowmeterQuantity,
  listFlowmeterReadings,
  monthDayDates,
  upsertFlowmeterReading,
  validateFlowmeterReadingForm,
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
  const formPhotoInput = useRef<HTMLInputElement | null>(null);
  const formRef = useRef<HTMLFormElement | null>(null);
  const todayIso = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;
  const [formRegion, setFormRegion] = useState('');
  const [formDate, setFormDate] = useState(todayIso);
  const [formBefore, setFormBefore] = useState('');
  const [formAfter, setFormAfter] = useState('');
  const [formPhoto, setFormPhoto] = useState<string | null>(null);
  const [formPhotoTouched, setFormPhotoTouched] = useState(false);
  const [formErrors, setFormErrors] = useState<string[]>([]);
  const [editingKey, setEditingKey] = useState<string | null>(null);
  const [readingsSearch, setReadingsSearch] = useState('');
  const [showMonthlyTable, setShowMonthlyTable] = useState(false);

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


  const formQuantity =
    formBefore.trim() !== '' && formAfter.trim() !== '' &&
    Number.isFinite(Number(formBefore)) && Number.isFinite(Number(formAfter))
      ? Number(formAfter) - Number(formBefore)
      : null;

  const clearForm = () => {
    setFormRegion('');
    setFormDate(todayIso);
    setFormBefore('');
    setFormAfter('');
    setFormPhoto(null);
    setFormPhotoTouched(false);
    setFormErrors([]);
    setEditingKey(null);
  };

  const handleFormPhoto = async (file: File | undefined) => {
    if (!file) return;
    try {
      setFormPhoto(await compressPhotoToDataUrl(file));
      setFormPhotoTouched(true);
    } catch (e) {
      onNotify?.('error', e instanceof Error ? e.message : 'تعذر حفظ الصورة.');
    }
  };

  const handleSaveReading = (e: React.FormEvent) => {
    e.preventDefault();
    const errors = validateFlowmeterReadingForm({
      region: formRegion, date: formDate, before: formBefore, after: formAfter,
    });
    setFormErrors(errors);
    if (errors.length > 0) return;
    const targetMonthKey = formDate.slice(0, 7);
    const existing = stored.data[targetMonthKey]?.[formRegion]?.[formDate];
    const isSameEditing = editingKey === `${formRegion}|${formDate}`;
    if (existing && (existing.before !== null || existing.after !== null) && !isSameEditing) {
      const ok = window.confirm(
        `توجد قراءة مسجلة لمنطقة «${formRegion}» بتاريخ ${formDate} (قبل: ${existing.before ?? '—'}، بعد: ${existing.after ?? '—'}). هل تريد استبدالها بالقراءة الجديدة؟`
      );
      if (!ok) return;
    }
    setStored((prev) => {
      const monthData = prev.data[targetMonthKey] || {};
      const { data: nextMonthData } = upsertFlowmeterReading(monthData, formRegion, formDate, {
        before: Number(formBefore), after: Number(formAfter),
      });
      let nextPhotos = prev.photos;
      if (formPhotoTouched) {
        const monthPhotos = { ...(prev.photos[targetMonthKey] || {}) };
        if (formPhoto) monthPhotos[formRegion] = formPhoto;
        else delete monthPhotos[formRegion];
        nextPhotos = { ...prev.photos, [targetMonthKey]: monthPhotos };
      }
      return { data: { ...prev.data, [targetMonthKey]: nextMonthData }, photos: nextPhotos };
    });
    // اعرض شهر القراءة المحفوظة حتى تظهر فوراً في القائمة والجدول والمؤشرات
    setYear(Number(formDate.slice(0, 4)));
    setMonth(Number(formDate.slice(5, 7)));
    onNotify?.('success', isSameEditing
      ? `تم تحديث قراءة «${formRegion}» بتاريخ ${formDate}.`
      : `تم حفظ قراءة «${formRegion}» بتاريخ ${formDate} — الكمية ${formQuantity ?? '—'}.`);
    clearForm();
  };

  const editReading = (region: string, date: string, before: number | null, after: number | null) => {
    setFormRegion(region);
    setFormDate(date);
    setFormBefore(before === null ? '' : String(before));
    setFormAfter(after === null ? '' : String(after));
    setFormPhoto(photos[region] || null);
    setFormPhotoTouched(false);
    setFormErrors([]);
    setEditingKey(`${region}|${date}`);
    formRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  };

  const deleteReading = (region: string, date: string) => {
    if (!window.confirm(`حذف قراءة «${region}» بتاريخ ${date}؟ سيتم حذفها من الجدول الشهري والمؤشرات والتصدير.`)) return;
    setStored((prev) => ({
      ...prev,
      data: { ...prev.data, [monthKey]: deleteFlowmeterReading(prev.data[monthKey] || {}, region, date) },
    }));
    if (editingKey === `${region}|${date}`) clearForm();
    onNotify?.('success', `تم حذف قراءة «${region}» بتاريخ ${date}.`);
  };

  const readings = listFlowmeterReadings(data).filter((r) => {
    const q = readingsSearch.trim();
    return !q || r.region.includes(q) || r.date.includes(q);
  });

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
          سجّل القراءة من النموذج بالأسفل مثل البلاغات، أو من الجدول الشهري الواسع. الكمية تُحسب تلقائياً (بعد − قبل)، وصورة القراءة تُضغط وتُحفظ محلياً وتُضمّن في Excel.
        </p>
      </div>

      {/* نموذج تسجيل قراءة جديدة — مشابه لنموذج تسجيل بلاغ جديد */}
      <form
        ref={formRef}
        data-testid="flowmeter-reading-form"
        onSubmit={handleSaveReading}
        className="glass-surface rounded-2xl p-4 sm:p-5"
      >
        <div className="flex flex-wrap items-center justify-between gap-3 pb-4 mb-4 border-b border-slate-200/70 dark:border-white/10">
          <div className="min-w-0">
            <h2 className="text-base font-bold text-slate-900 dark:text-slate-100 flex items-center gap-2">
              <Droplets className="w-4 h-4 text-sky-600 dark:text-sky-400 shrink-0" aria-hidden="true" />
              <span>{editingKey ? 'تعديل قراءة الفلوميتر' : 'نموذج تسجيل قراءة جديدة'}</span>
            </h2>
            <p className="text-xs text-slate-600 dark:text-slate-400 mt-0.5">
              عبّئ المنطقة والتاريخ وقراءتي قبل وبعد، والكمية تُحسب تلقائياً · الحقول المعلّمة بـ (*) إلزامية
            </p>
          </div>
          <div
            data-testid="flowmeter-form-quantity-badge"
            className={`flex items-center gap-2 rounded-xl px-3.5 py-2 shrink-0 border text-xs font-bold ${
              formQuantity !== null && formQuantity < 0
                ? 'border-rose-400/60 bg-rose-500/10 text-rose-700 dark:text-rose-300'
                : 'glass-subtle border-sky-400/40 text-slate-800 dark:text-slate-100'
            }`}
          >
            الكمية:
            <span className="font-mono-num text-sm">{formQuantity ?? '—'}</span>
            {formQuantity !== null && formQuantity < 0 && (
              <span className="inline-flex items-center gap-1 text-[10px]">
                <AlertTriangle className="w-3.5 h-3.5" /> كمية سالبة — راجع القراءتين
              </span>
            )}
          </div>
        </div>

        {formErrors.length > 0 && (
          <div role="alert" className="mb-4 rounded-lg border border-red-200 dark:border-red-900/60 bg-red-50 dark:bg-red-950/50 px-4 py-3 text-xs text-red-800 dark:text-red-200 space-y-1">
            {formErrors.map((err) => <div key={err}>• {err}</div>)}
          </div>
        )}

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
          <div className="space-y-1">
            <label htmlFor="flowmeter-form-region" className="block text-[11px] font-bold">المنطقة / المدينة *</label>
            <input
              id="flowmeter-form-region"
              data-testid="flowmeter-form-region"
              list="flowmeter-regions-list"
              value={formRegion}
              onChange={(e) => setFormRegion(e.target.value)}
              placeholder="ابحث أو اختر المنطقة"
              className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2 text-xs font-bold"
            />
            <datalist id="flowmeter-regions-list">
              {FLOWMETER_MONTHLY_REGIONS.map((r) => (
                <option key={r.name} value={r.name}>{r.city}</option>
              ))}
            </datalist>
          </div>
          <div className="space-y-1">
            <label htmlFor="flowmeter-form-date" className="block text-[11px] font-bold">تاريخ القراءة *</label>
            <input
              id="flowmeter-form-date"
              data-testid="flowmeter-form-date"
              type="date"
              value={formDate}
              onChange={(e) => setFormDate(e.target.value)}
              className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2 text-xs font-bold font-mono-num"
            />
          </div>
          <div className="space-y-1">
            <label htmlFor="flowmeter-form-before" className="block text-[11px] font-bold">قراءة قبل *</label>
            <input
              id="flowmeter-form-before"
              data-testid="flowmeter-form-before"
              type="number"
              step="any"
              min="0"
              dir="ltr"
              value={formBefore}
              onChange={(e) => setFormBefore(e.target.value)}
              placeholder="0"
              className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2 text-xs font-bold font-mono-num text-center"
            />
          </div>
          <div className="space-y-1">
            <label htmlFor="flowmeter-form-after" className="block text-[11px] font-bold">قراءة بعد *</label>
            <input
              id="flowmeter-form-after"
              data-testid="flowmeter-form-after"
              type="number"
              step="any"
              min="0"
              dir="ltr"
              value={formAfter}
              onChange={(e) => setFormAfter(e.target.value)}
              placeholder="0"
              className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2 text-xs font-bold font-mono-num text-center"
            />
          </div>
        </div>

        <div className="mt-3 flex flex-wrap items-center gap-3">
          <input
            ref={formPhotoInput}
            type="file"
            accept="image/*"
            className="hidden"
            aria-label="صورة القراءة"
            onChange={(e) => { void handleFormPhoto(e.target.files?.[0]); e.target.value = ''; }}
          />
          {formPhoto ? (
            <span className="inline-flex items-center gap-2">
              <img src={formPhoto} alt="صورة القراءة" className="w-14 h-14 object-cover rounded-xl border border-slate-200 dark:border-slate-700" />
              <button
                type="button"
                data-testid="flowmeter-form-photo-remove"
                onClick={() => { setFormPhoto(null); setFormPhotoTouched(true); }}
                className="inline-flex items-center gap-1 rounded-lg border border-rose-400/50 bg-rose-500/10 px-2.5 py-1.5 text-[11px] font-bold text-rose-700 dark:text-rose-300"
              >
                <Trash2 className="w-3.5 h-3.5" /> حذف الصورة
              </button>
            </span>
          ) : (
            <button
              type="button"
              data-testid="flowmeter-form-photo-btn"
              onClick={() => formPhotoInput.current?.click()}
              className="inline-flex items-center gap-1.5 rounded-xl border border-sky-500/40 bg-sky-500/10 px-3 py-2 text-xs font-bold text-sky-700 dark:text-sky-300"
            >
              <Camera className="w-4 h-4" /> إرفاق صورة القراءة
            </button>
          )}
          <span className="text-[11px] text-slate-500 dark:text-slate-400">
            الكمية = بعد − قبل وتظهر فوراً بالأعلى. إن وُجدت قراءة لنفس المنطقة واليوم سنطلب تأكيدك قبل استبدالها.
          </span>
        </div>

        <div className="mt-4 flex flex-wrap items-center gap-2">
          <button
            type="submit"
            data-testid="flowmeter-form-save-btn"
            className="accent-btn inline-flex items-center gap-1.5 rounded-xl px-5 py-2.5 text-xs font-bold text-white"
          >
            <Save className="w-4 h-4" />
            <span>{editingKey ? 'حفظ التعديل' : 'حفظ القراءة'}</span>
          </button>
          <button
            type="button"
            data-testid="flowmeter-form-clear-btn"
            onClick={clearForm}
            className="inline-flex items-center gap-1.5 rounded-xl border border-slate-300 dark:border-slate-700 px-4 py-2.5 text-xs font-bold"
          >
            <Eraser className="w-4 h-4" /> إفراغ الحقول
          </button>
        </div>
      </form>

      {/* القراءات المسجلة للشهر المختار */}
      <div data-testid="flowmeter-readings-list" className="glass-surface rounded-2xl p-4 space-y-3">
        <div className="flex flex-wrap items-center gap-3">
          <div className="text-xs font-bold">القراءات المسجلة — {monthKey} ({readings.length})</div>
          <label className="ms-auto inline-flex items-center gap-1.5 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-1.5">
            <Search className="w-3.5 h-3.5 text-slate-400" />
            <input
              data-testid="flowmeter-readings-search"
              value={readingsSearch}
              onChange={(e) => setReadingsSearch(e.target.value)}
              placeholder="بحث بالمنطقة أو التاريخ"
              className="bg-transparent text-xs font-bold outline-none w-44"
            />
          </label>
        </div>
        {readings.length === 0 ? (
          <p className="text-xs text-slate-500 dark:text-slate-400">
            لا توجد قراءات مسجلة في هذا الشهر بعد. سجّل أول قراءة من النموذج بالأعلى.
          </p>
        ) : (
          <div className="overflow-x-auto rounded-xl border border-slate-200 dark:border-slate-700">
            <table className="w-full text-[11px] border-collapse">
              <thead className="bg-slate-800 text-white">
                <tr>
                  {['المنطقة', 'التاريخ', 'قبل', 'بعد', 'الكمية', 'صورة القراءة', 'إجراءات'].map((h) => (
                    <th key={h} className="px-3 py-2 border border-slate-700 text-start whitespace-nowrap">{h}</th>
                  ))}
                </tr>
              </thead>
              <tbody className="bg-white dark:bg-slate-900">
                {readings.map((r) => (
                  <tr key={`${r.region}|${r.date}`} className="hover:bg-slate-50 dark:hover:bg-slate-800/60">
                    <td className="px-3 py-1.5 border border-slate-200 dark:border-slate-800 font-semibold whitespace-nowrap">{r.region}</td>
                    <td className="px-3 py-1.5 border border-slate-200 dark:border-slate-800 font-mono-num whitespace-nowrap">{r.date}</td>
                    <td className="px-3 py-1.5 border border-slate-200 dark:border-slate-800 font-mono-num">{r.before ?? '—'}</td>
                    <td className="px-3 py-1.5 border border-slate-200 dark:border-slate-800 font-mono-num">{r.after ?? '—'}</td>
                    <td className={`px-3 py-1.5 border border-slate-200 dark:border-slate-800 font-mono-num font-bold ${r.quantity !== null && r.quantity < 0 ? 'text-rose-600' : 'text-sky-700 dark:text-sky-300'}`}>{r.quantity ?? '—'}</td>
                    <td className="px-3 py-1.5 border border-slate-200 dark:border-slate-800">
                      {photos[r.region] ? (
                        <img src={photos[r.region]} alt={`صورة قراءة ${r.region}`} className="w-10 h-10 object-cover rounded" />
                      ) : '—'}
                    </td>
                    <td className="px-3 py-1.5 border border-slate-200 dark:border-slate-800 whitespace-nowrap">
                      <button
                        type="button"
                        data-testid={`flowmeter-reading-edit-${r.region}-${r.date}`}
                        onClick={() => editReading(r.region, r.date, r.before, r.after)}
                        className="inline-flex items-center gap-1 rounded-lg border border-sky-500/40 bg-sky-500/10 px-2 py-1 text-[10px] font-bold text-sky-700 dark:text-sky-300 me-1"
                      >
                        <Pencil className="w-3 h-3" /> تعديل
                      </button>
                      <button
                        type="button"
                        data-testid={`flowmeter-reading-delete-${r.region}-${r.date}`}
                        onClick={() => deleteReading(r.region, r.date)}
                        className="inline-flex items-center gap-1 rounded-lg border border-rose-400/50 bg-rose-500/10 px-2 py-1 text-[10px] font-bold text-rose-700 dark:text-rose-300"
                      >
                        <Trash2 className="w-3 h-3" /> حذف
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      <button
        type="button"
        data-testid="flowmeter-toggle-monthly-table-btn"
        onClick={() => setShowMonthlyTable((v) => !v)}
        className="inline-flex items-center gap-1.5 rounded-xl border border-slate-300 dark:border-slate-700 px-4 py-2 text-xs font-bold"
      >
        {showMonthlyTable ? 'إخفاء الجدول الشهري الواسع' : 'عرض الجدول الشهري الواسع (معاينة شهرية)'}
      </button>

      {showMonthlyTable && (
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

      )}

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
