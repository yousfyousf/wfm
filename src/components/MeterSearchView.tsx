import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Search, ScanBarcode, X, Download } from 'lucide-react';
import { loadIdbValue, listIdbKeys, saveIdbValue } from '../utils/appStorage';
import { compressImageFileToDataUrl } from '../utils/socialClient';
import type { CustomerInfoState, CustomerRecord } from '../utils/customerInfoTemplate';
import type { ReportRecord } from '../utils/reportLogic';

const stripZeros = (v: string) => v.replace(/^0+(?=\d)/, '');
const idMatch = (value: string, query: string) => {
  const v = value.trim().toLowerCase();
  const q = query.trim().toLowerCase();
  if (!v || !q) return false;
  if (v.includes(q)) return true;
  const vd = v.replace(/\D/g, '');
  const qd = q.replace(/\D/g, '');
  return Boolean(qd) && stripZeros(vd).includes(stripZeros(qd));
};

function reportMentionsMeter(report: ReportRecord, query: string): boolean {
  const fields = [
    report.workOrder, report.location, report.reportIssue, report.assignmentIssue,
    ...Object.values(report.customValues || {}),
  ];
  return fields.some((f) => f && idMatch(String(f), query));
}

/**
 * «بحث العدادات» (طلب يوسف 2026-12-18): بحث برقم العداد كتابة أو
 * باركود في البلاغات وقالب العملاء معًا — هل العداد موجود في أيٍّ
 * منهما، بلاغاته السابقة، وبياناته من العملاء. عرض فقط: رقم العداد
 * لا يدخل تصدير Excel الخاص بالبلاغات.
 */
export function MeterSearchView({
  onNotify,
}: {
  onNotify?: (type: 'success' | 'info' | 'error', message: string) => void;
}) {
  const [query, setQuery] = useState('');
  const [customers, setCustomers] = useState<CustomerRecord[]>([]);
  const [customerStateKey, setCustomerStateKey] = useState<string | null>(null);
  const [bulkProgress, setBulkProgress] = useState<{ done: number; total: number } | null>(null);
  const [bulkReport, setBulkReport] = useState<string | null>(null);
  const [bulkFailed, setBulkFailed] = useState<string[]>([]);
  const bulkFileRef = useRef<HTMLInputElement>(null);
  const [reports, setReports] = useState<ReportRecord[]>([]);
  const [loaded, setLoaded] = useState(false);
  const [scannerOpen, setScannerOpen] = useState(false);
  const [scannedCode, setScannedCode] = useState<string | null>(null);
  const videoRef = useRef<HTMLVideoElement>(null);
  const controlsRef = useRef<{ stop: () => void } | null>(null);

  useEffect(() => {
    let alive = true;
    (async () => {
      const keys = await listIdbKeys();
      const customerStates: CustomerRecord[] = [];
      for (const key of keys.filter((k) => k.startsWith('balaghat_idb_customer_info_'))) {
        const saved = await loadIdbValue<CustomerInfoState>(key);
        if (saved?.records) {
          customerStates.push(...saved.records);
          if (alive) setCustomerStateKey(key);
        }
      }
      let allReports: ReportRecord[] = [];
      for (const key of keys.filter((k) => k.includes('reports'))) {
        const saved = await loadIdbValue<ReportRecord[]>(key);
        if (Array.isArray(saved)) allReports.push(...saved);
      }
      try {
        const raw = localStorage.getItem('balaghat_reports_v1');
        if (raw) {
          const parsed = JSON.parse(raw);
          if (Array.isArray(parsed)) allReports.push(...parsed);
        }
      } catch { /* ignore */ }
      const seen = new Set<string>();
      allReports = allReports.filter((r) => {
        if (!r?.id || seen.has(r.id)) return false;
        seen.add(r.id);
        return true;
      });
      if (!alive) return;
      setCustomers(customerStates);
      setReports(allReports);
      setLoaded(true);
    })();
    return () => { alive = false; controlsRef.current?.stop(); };
  }, []);

  const matchedCustomers = useMemo(
    () => (query.trim() ? customers.filter((r) => idMatch(r.meterId, query) || idMatch(r.accountId, query)) : []),
    [customers, query]
  );
  const matchedReports = useMemo(
    () => (query.trim() ? reports.filter((r) => reportMentionsMeter(r, query)) : []),
    [reports, query]
  );

  const handleBulkPhotos = async (files: FileList) => {
    const list = Array.from(files);
    if (!customerStateKey) { onNotify?.('error', 'افتح قالب العملاء وارفع ملفه أولًا حتى تُربط الصور بسجلاته.'); return; }
    const { BrowserMultiFormatReader } = await import('@zxing/browser');
    const reader = new BrowserMultiFormatReader();
    const Detector = (window as any).BarcodeDetector;
    const byMeter = new Map<string, CustomerRecord>();
    for (const r of customers) if (r.meterId) byMeter.set(r.meterId.replace(/\D/g, '').replace(/^0+(?=\d)/, ''), r);
    const seenCodes = new Set<string>();
    const updates = new Map<string, string>();
    const failed: string[] = [];
    let ok = 0, unreadable = 0, noMatch = 0, duplicates = 0;
    setBulkReport(null); setBulkFailed([]);
    for (let i = 0; i < list.length; i++) {
      const file = list[i];
      setBulkProgress({ done: i, total: list.length });
      let code: string | null = null;
      try {
        if (Detector) {
          const codes = await new Detector().detect(await createImageBitmap(file));
          code = codes?.[0]?.rawValue ? String(codes[0].rawValue) : null;
        }
        if (!code) {
          const url = URL.createObjectURL(file);
          try { code = (await reader.decodeFromImageUrl(url)).getText(); } catch { code = null; }
          URL.revokeObjectURL(url);
        }
      } catch { code = null; }
      if (!code) { unreadable += 1; failed.push(file.name); }
      else {
        const normCode = code.replace(/\D/g, '').replace(/^0+(?=\d)/, '');
        if (seenCodes.has(normCode)) { duplicates += 1; failed.push(file.name); }
        else {
          seenCodes.add(normCode);
          const target = byMeter.get(normCode);
          if (!target) { noMatch += 1; failed.push(file.name); }
          else {
            try {
              updates.set(target.key, await compressImageFileToDataUrl(file, { maxSide: 800, maxDataUrlLength: 220_000 }));
              ok += 1;
            } catch { unreadable += 1; failed.push(file.name); }
          }
        }
      }
      // Yield to the UI every few photos so 1,000-2,000 images never freeze it.
      if (i % 5 === 4) await new Promise((r) => setTimeout(r, 0));
    }
    setBulkProgress({ done: list.length, total: list.length });
    if (updates.size > 0) {
      const saved = await loadIdbValue<CustomerInfoState>(customerStateKey);
      if (saved?.records) {
        const nextRecords = saved.records.map((r) =>
          updates.has(r.key) ? { ...r, photos: { ...r.photos, meter: updates.get(r.key) } } : r
        );
        await saveIdbValue(customerStateKey, { ...saved, records: nextRecords });
        setCustomers(nextRecords);
      }
    }
    setBulkFailed(failed);
    setBulkReport(
      `معالجة ${list.length} صورة: نجح وارتبط بسجل العميل ${ok} · لم يُقرأ باركوده ${unreadable} · لا يطابق عميلًا ${noMatch} · مكرر ${duplicates}.`
    );
    setBulkProgress(null);
  };

  const exportMeters = async (records: CustomerRecord[], label: string) => {
    const ExcelJS = (await import('exceljs')).default;
    const wb = new ExcelJS.Workbook();
    const ws = wb.addWorksheet('العدادات المسجلة');
    const headers = ['رقم العداد', 'رقم الحساب', 'العميل', 'الحي', 'الشارع', 'حالة العداد', 'ذكي', 'حالة المياه', 'حالة الصرف', 'آخر قراءة', 'الإحداثي', 'صورة العداد', 'صورة الطبلون', 'صورة موقع العداد على البيت'];
    ws.addRow(headers);
    ws.getRow(1).font = { bold: true };
    records.forEach((r, i) => {
      const row = ws.addRow([
        r.meterId, r.accountId, r.customerName, r.district, r.street, r.meterStatus,
        r.smartMeter, r.waterSaStatus, r.sewerSaStatus, r.lastMeterReadDate.slice(0, 10),
        r.coords ? `${r.coords.lat.toFixed(6)}, ${r.coords.lng.toFixed(6)}` : '',
      ]);
      const photos = [r.photos.meter, r.photos.panel, r.photos.location];
      if (photos.some(Boolean)) row.height = 72;
      photos.forEach((dataUrl, j) => {
        if (!dataUrl) return;
        const base64 = dataUrl.split(',')[1];
        if (!base64) return;
        const imageId = wb.addImage({ base64, extension: dataUrl.includes('image/png') ? 'png' : 'jpeg' });
        // Floating two-cell anchor: moves/resizes with column/row.
        ws.addImage(imageId, { tl: { col: 11 + j, row: i + 1 }, br: { col: 12 + j, row: i + 2 }, editAs: 'twoCell' } as any);
      });
    });
    [11, 12, 13].forEach((c) => { ws.getColumn(c + 1).width = 16; });
    const buf = await wb.xlsx.writeBuffer();
    const url = URL.createObjectURL(new Blob([buf], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' }));
    const a = document.createElement('a');
    a.href = url;
    a.download = `${label} - ${new Date().toISOString().slice(0, 10)}.xlsx`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const startScanner = async () => {
    setScannedCode(null);
    setScannerOpen(true);
    try {
      const { BrowserMultiFormatReader } = await import('@zxing/browser');
      await new Promise((r) => setTimeout(r, 60));
      if (!videoRef.current) return;
      controlsRef.current = await new BrowserMultiFormatReader().decodeFromVideoDevice(
        undefined, videoRef.current,
        (result) => { if (result) { setScannedCode(result.getText()); controlsRef.current?.stop(); } }
      );
    } catch {
      onNotify?.('error', 'تعذّر فتح الكاميرا — اكتب رقم العداد يدويًا.');
    }
  };
  const stopScanner = () => { controlsRef.current?.stop(); controlsRef.current = null; setScannerOpen(false); };

  return (
    <div className="space-y-4" data-testid="meter-search-template">
      <div className="glass-surface rounded-3xl p-4 sm:p-5 space-y-3">
        <h2 className="text-base font-extrabold text-slate-900 dark:text-white">بحث العدادات</h2>
        <div className="relative">
          <Search className="w-5 h-5 text-sky-500 absolute top-1/2 -translate-y-1/2 start-3 pointer-events-none" />
          <input
            data-testid="meter-search-input"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="رقم العداد… (بحث فوري في البلاغات والعملاء)"
            className="w-full rounded-2xl border-2 border-sky-300 dark:border-sky-700 bg-white dark:bg-slate-900 ps-11 pe-14 py-3.5 text-base font-semibold text-slate-900 dark:text-white focus:outline-none focus:border-sky-500"
          />
          <button type="button" onClick={() => void startScanner()} aria-label="قراءة باركود العداد"
            className="absolute top-1/2 -translate-y-1/2 end-3 rounded-full p-2 bg-violet-600/10 text-violet-700 dark:text-violet-300">
            <ScanBarcode className="w-5 h-5" />
          </button>
        </div>
        <p className="text-xs text-slate-500">
          {!loaded ? 'جاري تحميل العدادات والبلاغات…'
            : `العدادات في قالب العملاء: ${customers.length.toLocaleString('en-US')} · البلاغات المحفوظة: ${reports.length.toLocaleString('en-US')}`}
        </p>
      </div>

      <div className="glass-surface rounded-3xl p-4 sm:p-5 space-y-3" data-testid="meter-bulk-photos">
        <h3 className="font-extrabold text-slate-900 dark:text-white">تسجيل صور العدادات دفعة واحدة</h3>
        <p className="text-xs text-slate-500">حدّد مجموعة صور كبيرة (1,000–2,000 صورة): يقرأ البرنامج باركود كل صورة محليًا، يطابقه مع العملاء، ويربط الصورة المضغوطة بسجل العداد الصحيح. المعالجة تدريجية دون تجميد الواجهة.</p>
        <label className="inline-block rounded-xl bg-violet-600 text-white px-4 py-2.5 text-xs font-bold cursor-pointer hover:bg-violet-500">
          اختيار صور العدادات
          <input ref={bulkFileRef} type="file" accept="image/*" multiple className="hidden" data-testid="meter-bulk-upload"
            onChange={(e) => { if (e.target.files?.length) void handleBulkPhotos(e.target.files); e.target.value = ''; }} />
        </label>
        {bulkProgress && (
          <div>
            <div className="h-3 rounded-full bg-slate-200 dark:bg-slate-700 overflow-hidden">
              <div className="h-full bg-violet-600 transition-all" style={{ width: `${bulkProgress.total ? (bulkProgress.done / bulkProgress.total) * 100 : 0}%` }} />
            </div>
            <p className="text-xs font-bold mt-1">جارٍ المعالجة: {bulkProgress.done} من {bulkProgress.total}</p>
          </div>
        )}
        {bulkReport && <p className="text-xs font-bold text-slate-700 dark:text-slate-200">{bulkReport}</p>}
        {bulkFailed.length > 0 && (
          <details className="text-xs">
            <summary className="font-bold cursor-pointer">صور فاشلة لإعادة المحاولة ({bulkFailed.length})</summary>
            <ul className="mt-1 max-h-40 overflow-auto space-y-0.5">{bulkFailed.slice(0, 200).map((n) => <li key={n} className="font-mono">{n}</li>)}</ul>
          </details>
        )}
      </div>

      <div className="glass-surface rounded-3xl p-4 sm:p-5 space-y-3" data-testid="meter-registered-list">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h3 className="font-extrabold text-slate-900 dark:text-white">
            العدادات المسجلة ({(query.trim() ? matchedCustomers : customers).length.toLocaleString('en-US')})
          </h3>
          <div className="flex flex-wrap gap-2">
            <button type="button" disabled={customers.length === 0} onClick={() => void exportMeters(customers, 'كل العدادات المسجلة')}
              className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-600 text-white px-3.5 py-2 text-xs font-bold disabled:opacity-50">
              <Download className="w-4 h-4" /> تصدير كل العدادات
            </button>
            <button type="button" disabled={!query.trim() || matchedCustomers.length === 0} onClick={() => void exportMeters(matchedCustomers, 'نتائج بحث العدادات')}
              className="inline-flex items-center gap-1.5 rounded-xl border border-emerald-500 text-emerald-700 dark:text-emerald-300 px-3.5 py-2 text-xs font-bold disabled:opacity-50">
              <Download className="w-4 h-4" /> تصدير نتائج البحث ({matchedCustomers.length})
            </button>
          </div>
        </div>
        <div className="overflow-x-auto max-h-[420px] overflow-y-auto">
          <table className="w-full text-xs min-w-[720px]">
            <thead><tr className="text-slate-500 dark:text-slate-400 border-b border-slate-200 dark:border-slate-700">
              {['رقم العداد', 'الحساب', 'العميل', 'الحي', 'الحالة', 'مياه', 'صرف', 'صور'].map((h) => (
                <th key={h} className="py-2 px-2 text-start font-bold whitespace-nowrap">{h}</th>
              ))}
            </tr></thead>
            <tbody>
              {(query.trim() ? matchedCustomers : customers).slice(0, 200).map((r) => (
                <tr key={r.key} className="border-b border-slate-100 dark:border-slate-800 cursor-pointer hover:bg-sky-50/60 dark:hover:bg-sky-500/5"
                  onClick={() => setQuery(r.meterId || r.accountId)}>
                  <td className="py-2 px-2 font-mono tabular-nums font-bold" dir="ltr">{r.meterId || '—'}</td>
                  <td className="py-2 px-2 font-mono tabular-nums" dir="ltr">{r.accountId || '—'}</td>
                  <td className="py-2 px-2 font-semibold">{r.customerName || '—'}</td>
                  <td className="py-2 px-2">{r.district}</td>
                  <td className="py-2 px-2 font-bold">{r.meterStatus || '—'}</td>
                  <td className="py-2 px-2">{r.waterSaStatus || '—'}</td>
                  <td className="py-2 px-2">{r.sewerSaStatus || '—'}</td>
                  <td className="py-2 px-2">{[r.photos.meter, r.photos.panel, r.photos.location].filter(Boolean).length}/3</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        {(query.trim() ? matchedCustomers : customers).length > 200 && (
          <p className="text-[11px] text-slate-500">يُعرض أول 200 — ابحث برقم العداد أو صدّر الكل.</p>
        )}
      </div>

      {query.trim() && loaded && (
        <div className="space-y-4" data-testid="meter-search-results">
          <div className="glass-surface rounded-3xl p-4 sm:p-5 space-y-3">
            <h3 className="font-extrabold text-slate-900 dark:text-white">
              في قالب العملاء: {matchedCustomers.length > 0 ? `موجود (${matchedCustomers.length})` : 'غير موجود'}
            </h3>
            {matchedCustomers.map((r) => (
              <div key={r.key} className="rounded-2xl border border-slate-200 dark:border-slate-700 p-3.5 text-xs leading-6 text-slate-700 dark:text-slate-200">
                <div className="font-extrabold text-sm text-slate-900 dark:text-white">{r.customerName || '—'}</div>
                <div>الحساب: <span className="font-mono" dir="ltr">{r.accountId || '—'}</span> · العداد: <span className="font-mono" dir="ltr">{r.meterId || '—'}</span> ({r.meterStatus || '—'}{r.smartMeter === 'Y' ? ' · ذكي' : ''})</div>
                <div>الحي: {r.district} · الشارع: {r.street} · مياه: {r.waterSaStatus || '—'} · صرف: {r.sewerSaStatus || '—'} · آخر قراءة: {r.lastMeterReadDate.slice(0, 10) || '—'} · الرصيد: {r.currentBalance ?? '—'}</div>
                <div>الإحداثي: {r.coords ? `${r.coords.lat.toFixed(6)}, ${r.coords.lng.toFixed(6)}` : '—'} · الصور: {[r.photos.meter && 'عداد', r.photos.panel && 'طبلون', r.photos.location && 'موقع'].filter(Boolean).join('، ') || 'لا صور بعد'}</div>
              </div>
            ))}
          </div>

          <div className="glass-surface rounded-3xl p-4 sm:p-5 space-y-3">
            <h3 className="font-extrabold text-slate-900 dark:text-white">
              في البلاغات: {matchedReports.length > 0 ? `عمل ${matchedReports.length} بلاغًا قبل كده` : 'لا بلاغات سابقة بهذا الرقم'}
            </h3>
            {matchedReports.map((r) => (
              <div key={r.id} className="rounded-2xl border border-slate-200 dark:border-slate-700 p-3.5 text-xs leading-6 text-slate-700 dark:text-slate-200">
                <div className="font-bold">{r.reportType || 'بلاغ'} · {r.location || '—'}</div>
                <div>تاريخ العملية: {r.operationDate} · الإسناد: {r.assignmentDate} · أمر العمل: <span className="font-mono" dir="ltr">{r.workOrder}</span> · المقاول: {r.contractor}</div>
                {r.reportIssue && <div>مشكلة البلاغ: {r.reportIssue}</div>}
              </div>
            ))}
            <p className="text-[11px] text-slate-500">البحث هنا للعرض فقط؛ رقم العداد لا يُضاف إلى تصدير Excel الخاص بالبلاغات.</p>
          </div>
        </div>
      )}

      {scannerOpen && (
        <div className="fixed inset-0 z-50 bg-black/70 flex items-center justify-center p-3" role="dialog" aria-label="قراءة باركود العداد">
          <div className="bg-white dark:bg-slate-900 rounded-3xl w-full max-w-md p-5 space-y-3">
            <div className="flex items-center justify-between">
              <h3 className="font-extrabold text-slate-900 dark:text-white">قراءة باركود/QR العداد</h3>
              <button type="button" onClick={stopScanner} aria-label="إغلاق"><X className="w-5 h-5" /></button>
            </div>
            {!scannedCode ? (
              <>
                <video ref={videoRef} className="w-full rounded-2xl bg-black aspect-[4/3] object-cover" muted playsInline />
                <p className="text-xs text-slate-500">وجّه الكاميرا إلى الباركود المطبوع على العداد — قراءة محلية دون أي مفتاح API.</p>
              </>
            ) : (
              <>
                <p className="text-sm">الرقم المقروء: <strong className="font-mono tabular-nums text-lg" dir="ltr">{scannedCode}</strong></p>
                <div className="flex gap-2">
                  <button type="button" onClick={() => { setQuery(scannedCode); stopScanner(); }}
                    className="rounded-xl bg-emerald-600 text-white px-4 py-2 text-xs font-bold">تأكيد والبحث</button>
                  <button type="button" onClick={() => { setScannedCode(null); void startScanner(); }}
                    className="rounded-xl border border-slate-300 dark:border-slate-600 px-4 py-2 text-xs font-bold">إعادة القراءة</button>
                </div>
              </>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
