import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Search, Upload, Download, Plus, Trash2, Pencil, Camera, X, Droplets, Gauge, Waves, AlertTriangle } from 'lucide-react';
import {
  parseCustomerRows,
  customerIndicators,
  customerAlerts,
  diffCustomerRecords,
  mergeCustomerImport,
  filterCustomerRecords,
  emptyCustomerInfoState,
  type CustomerInfoState,
  type CustomerRecord,
  type CustomerDiff,
} from '../utils/customerInfoTemplate';
import { loadIdbValue, saveIdbValue } from '../utils/appStorage';
import { compressImageFileToDataUrl } from '../utils/socialClient';

const PAGE_SIZE = 50;
const PHOTO_FIELDS = [
  { key: 'meter', label: 'صورة العداد' },
  { key: 'panel', label: 'صورة الطبلون' },
  { key: 'location', label: 'صورة موقع العداد على البيت' },
] as const;

/**
 * قالب «بيانات العملاء والعدادات»: رفع Excel دوري، مؤشرات Active،
 * بحث فوري برقم العداد/الحساب/الاسم، ثلاثة أعمدة صور، ومقارنة ذكية
 * قبل اعتماد كل رفع جديد. البيانات في IndexedDB محليًا.
 */
export function CustomerInfoTemplateView({
  templateTabId,
  onNotify,
}: {
  templateTabId: string;
  onNotify?: (type: 'success' | 'info' | 'error', message: string) => void;
}) {
  const storageKey = `balaghat_idb_customer_info_${templateTabId}_v1`;
  const [state, setState] = useState<CustomerInfoState>(emptyCustomerInfoState);
  const [loaded, setLoaded] = useState(false);
  const [query, setQuery] = useState('');
  const [district, setDistrict] = useState('');
  const [waterStatus, setWaterStatus] = useState('');
  const [meterStatus, setMeterStatus] = useState('');
  const [sewerStatus, setSewerStatus] = useState('');
  const [smart, setSmart] = useState('');
  const [customerClass, setCustomerClass] = useState('');
  const [premiseType, setPremiseType] = useState('');
  const [branch, setBranch] = useState('');
  const [noMeter, setNoMeter] = useState(false);
  const [staleRead, setStaleRead] = useState(false);
  const [page, setPage] = useState(0);
  const [pending, setPending] = useState<{ records: CustomerRecord[]; headers: string[]; executionDate: string | null; sourceName: string; diff: CustomerDiff } | null>(null);
  const [editing, setEditing] = useState<CustomerRecord | null>(null);
  const [busy, setBusy] = useState(false);
  const fileRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    let alive = true;
    loadIdbValue<CustomerInfoState>(storageKey).then((saved) => {
      if (alive && saved && Array.isArray(saved.records)) setState(saved);
      if (alive) setLoaded(true);
    });
    return () => { alive = false; };
  }, [storageKey]);

  const persist = async (next: CustomerInfoState) => {
    setState(next);
    await saveIdbValue(storageKey, next);
  };

  const indicators = useMemo(() => customerIndicators(state.records), [state.records]);
  const alerts = useMemo(() => customerAlerts(state.records, state.executionDate), [state.records, state.executionDate]);
  const filtered = useMemo(() => {
    let list = filterCustomerRecords(state.records, { query, district, branch, waterStatus, meterStatus, sewerStatus });
    if (smart) list = list.filter((r) => r.smartMeter.trim().toUpperCase() === smart);
    if (customerClass) list = list.filter((r) => r.customerClass === customerClass);
    if (premiseType) list = list.filter((r) => r.premiseType === premiseType);
    if (noMeter) list = list.filter((r) => !r.meterId);
    if (staleRead) {
      const staleKeys = new Set(alerts.staleRead30.map((r) => r.key));
      list = list.filter((r) => staleKeys.has(r.key));
    }
    return list;
  }, [state.records, query, district, branch, waterStatus, meterStatus, sewerStatus, smart, customerClass, premiseType, noMeter, staleRead, alerts]);
  const pageRecords = filtered.slice(page * PAGE_SIZE, (page + 1) * PAGE_SIZE);
  const districts = useMemo(
    () => Object.keys(indicators.byDistrict).sort((a, b) => a.localeCompare(b, 'ar')),
    [indicators]
  );

  const handleUpload = async (file: File) => {
    setBusy(true);
    try {
      const ExcelJS = (await import('exceljs')).default;
      const wb = new ExcelJS.Workbook();
      await wb.xlsx.load(await file.arrayBuffer());
      const ws = wb.worksheets[0];
      const rows: unknown[][] = [];
      ws.eachRow({ includeEmpty: true }, (row) => {
        const vals = (row.values as unknown[]).slice(1).map((v: any) => {
          if (v && typeof v === 'object') {
            if (v instanceof Date) return v.toISOString();
            if ('result' in v) return v.result;
            if (Array.isArray(v.richText)) return v.richText.map((t: any) => t.text || '').join('');
            if ('text' in v) return v.text;
          }
          return v ?? '';
        });
        rows.push(vals);
      });
      const parsed = parseCustomerRows(rows);
      const diff = diffCustomerRecords(state.records, parsed.records);
      setPending({ records: parsed.records, headers: parsed.headers, executionDate: parsed.executionDate, sourceName: file.name, diff });
    } catch (e) {
      onNotify?.('error', e instanceof Error ? e.message : 'تعذّرت قراءة الملف.');
    } finally {
      setBusy(false);
    }
  };

  const approveImport = async () => {
    if (!pending) return;
    await persist({
      records: mergeCustomerImport(state.records, pending.records),
      headers: pending.headers,
      importedAt: new Date().toISOString(),
      sourceName: pending.sourceName,
      executionDate: pending.executionDate,
    });
    setPending(null);
    setPage(0);
    onNotify?.('success', 'تم اعتماد الرفع الجديد مع الحفاظ على الصور والتعديلات اليدوية.');
  };

  const updateRecord = async (next: CustomerRecord) => {
    await persist({
      ...state,
      records: state.records.map((r) => (r.key === next.key ? { ...next, manual: true, updatedAt: new Date().toISOString() } : r)),
    });
  };

  const addRecord = async () => {
    const rec: CustomerRecord = {
      key: `manual:${Date.now()}`, accountId: '', customerName: '', street: '', branch: '', district: '',
      customerClass: '', premiseType: '', meterId: '', meterStatus: '', lastMeterRead: '', lastMeterReadDate: '',
      dailyAverage: null, noOfWaterSa: null, waterSaStatus: '', waterSaClass: '', noOfSewerSa: null,
      sewerSaStatus: '', sewerSaClass: '', smartMeter: '', currentBalance: null, dueAmount: null,
      lastMeterChangeDate: '', activeHighBillComplaint: '', paymentArrangement: '', raw: {}, photos: {}, manual: true,
    };
    await persist({ ...state, records: [rec, ...state.records] });
    setEditing(rec);
  };

  const deleteRecord = async (rec: CustomerRecord) => {
    await persist({ ...state, records: state.records.filter((r) => r.key !== rec.key) });
    setEditing(null);
  };

  const setPhoto = async (rec: CustomerRecord, field: (typeof PHOTO_FIELDS)[number]['key'], file: File | null) => {
    const photos = { ...rec.photos };
    if (file) photos[field] = await compressImageFileToDataUrl(file, { maxSide: 900, maxDataUrlLength: 350_000 });
    else delete photos[field];
    const next = { ...rec, photos };
    await updateRecord(next);
    if (editing?.key === rec.key) setEditing(next);
  };

  const exportExcel = async (records: CustomerRecord[] = state.records) => {
    setBusy(true);
    try {
      const ExcelJS = (await import('exceljs')).default;
      const wb = new ExcelJS.Workbook();
      const ws = wb.addWorksheet('بيانات العملاء والعدادات');
      const baseHeaders = state.headers.length ? state.headers : ['ACCOUNT ID', 'CUSTOMER NAME', 'METER ID', 'METER STATUS', 'WATER SA STATUS', 'SEWER SA STATUS'];
      ws.addRow([...baseHeaders, ...PHOTO_FIELDS.map((f) => f.label)]);
      ws.getRow(1).font = { bold: true };
      records.forEach((r, i) => {
        const row = ws.addRow(baseHeaders.map((h) => r.raw[h] ?? ''));
        const hasPhoto = PHOTO_FIELDS.some((f) => r.photos[f.key]);
        if (hasPhoto) row.height = 72;
        PHOTO_FIELDS.forEach((f, j) => {
          const dataUrl = r.photos[f.key];
          if (!dataUrl) return;
          const base64 = dataUrl.split(',')[1];
          if (!base64) return;
          const imageId = wb.addImage({ base64, extension: dataUrl.includes('image/png') ? 'png' : 'jpeg' });
          ws.addImage(imageId, {
            tl: { col: baseHeaders.length + j, row: i + 1 },
            ext: { width: 96, height: 72 },
          } as any);
        });
      });
      PHOTO_FIELDS.forEach((_, j) => { ws.getColumn(baseHeaders.length + j + 1).width = 16; });
      const buf = await wb.xlsx.writeBuffer();
      const url = URL.createObjectURL(new Blob([buf], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' }));
      const a = document.createElement('a');
      a.href = url;
      a.download = `بيانات العملاء والعدادات${records.length !== state.records.length ? ' - مفلترة' : ''} - ${new Date().toISOString().slice(0, 10)}.xlsx`;
      a.click();
      URL.revokeObjectURL(url);
    } finally {
      setBusy(false);
    }
  };

  const kpi = (label: string, value: number, icon: React.ReactNode, tone: string) => (
    <div className={`rounded-2xl border p-3.5 ${tone}`}>
      <div className="flex items-center gap-1.5 text-[11px] font-bold opacity-80">{icon}{label}</div>
      <div className="text-2xl font-extrabold font-mono tabular-nums mt-1">{value.toLocaleString('en-US')}</div>
    </div>
  );

  if (!loaded) return <div className="glass-surface rounded-3xl p-6 text-center text-sm font-bold text-slate-500">جاري التحميل…</div>;

  return (
    <div className="space-y-4" data-testid="customer-info-template">
      {/* محرك بحث بارز */}
      <div className="glass-surface rounded-3xl p-4 sm:p-5 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="text-base font-extrabold text-slate-900 dark:text-white">بيانات العملاء والعدادات</h2>
          <div className="flex flex-wrap gap-2">
            <button type="button" disabled={busy} onClick={() => fileRef.current?.click()} className="inline-flex items-center gap-1.5 rounded-xl bg-sky-600 text-white px-3.5 py-2 text-xs font-bold hover:bg-sky-500 disabled:opacity-50">
              <Upload className="w-4 h-4" /> رفع ملف Excel جديد
            </button>
            <input ref={fileRef} type="file" accept=".xlsx,.xls" className="hidden" data-testid="customer-info-upload"
              onChange={(e) => { const f = e.target.files?.[0]; if (f) void handleUpload(f); e.target.value = ''; }} />
            <button type="button" disabled={busy || state.records.length === 0} onClick={() => void exportExcel()} className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-600 text-white px-3.5 py-2 text-xs font-bold hover:bg-emerald-500 disabled:opacity-50">
              <Download className="w-4 h-4" /> تصدير Excel بالصور
            </button>
            <button type="button" onClick={() => void addRecord()} className="inline-flex items-center gap-1.5 rounded-xl border border-slate-300 dark:border-slate-600 px-3.5 py-2 text-xs font-bold text-slate-700 dark:text-slate-200">
              <Plus className="w-4 h-4" /> إضافة سجل
            </button>
          </div>
        </div>
        <div className="relative">
          <Search className="w-5 h-5 text-sky-500 absolute top-1/2 -translate-y-1/2 start-3 pointer-events-none" />
          <input
            data-testid="customer-info-search"
            value={query}
            onChange={(e) => { setQuery(e.target.value); setPage(0); }}
            placeholder="ابحث برقم العداد أو رقم الحساب أو اسم العميل…"
            className="w-full rounded-2xl border-2 border-sky-300 dark:border-sky-700 bg-white dark:bg-slate-900 ps-11 pe-4 py-3.5 text-base font-semibold text-slate-900 dark:text-white focus:outline-none focus:border-sky-500"
          />
        </div>
        <div className="flex flex-wrap gap-2 text-xs">
          <select value={district} onChange={(e) => { setDistrict(e.target.value); setPage(0); }} className="rounded-lg border border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-900 px-2 py-1.5">
            <option value="">كل الأحياء</option>
            {districts.map((d) => <option key={d} value={d}>{d} ({indicators.byDistrict[d]})</option>)}
          </select>
          <select value={waterStatus} onChange={(e) => { setWaterStatus(e.target.value); setPage(0); }} className="rounded-lg border border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-900 px-2 py-1.5">
            <option value="">حالة المياه: الكل</option>
            {['Active', 'Pending Start', 'Stopped', 'Canceled', 'Closed'].map((s) => <option key={s} value={s}>{s}</option>)}
          </select>
          <select value={sewerStatus} onChange={(e) => { setSewerStatus(e.target.value); setPage(0); }} className="rounded-lg border border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-900 px-2 py-1.5">
            <option value="">حالة الصرف: الكل</option>
            {['Active', 'Pending Start', 'Stopped', 'Canceled', 'Closed'].map((s) => <option key={s} value={s}>{s}</option>)}
          </select>
          <select value={meterStatus} onChange={(e) => { setMeterStatus(e.target.value); setPage(0); }} className="rounded-lg border border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-900 px-2 py-1.5">
            <option value="">حالة العداد: الكل</option>
            <option value="ON">ON</option>
            <option value="OFF">OFF</option>
          </select>
          <select value={smart} onChange={(e) => { setSmart(e.target.value); setPage(0); }} className="rounded-lg border border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-900 px-2 py-1.5">
            <option value="">ذكي/عادي: الكل</option>
            <option value="Y">عداد ذكي</option>
            <option value="N">عداد عادي</option>
          </select>
          <select value={customerClass} onChange={(e) => { setCustomerClass(e.target.value); setPage(0); }} className="rounded-lg border border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-900 px-2 py-1.5">
            <option value="">تصنيف العميل: الكل</option>
            {Object.entries(indicators.byClass).map(([k, v]) => <option key={k} value={k}>{k} ({v})</option>)}
          </select>
          <select value={premiseType} onChange={(e) => { setPremiseType(e.target.value); setPage(0); }} className="rounded-lg border border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-900 px-2 py-1.5">
            <option value="">نوع المبنى: الكل</option>
            {Object.entries(indicators.byPremiseType).map(([k, v]) => <option key={k} value={k}>{k} ({v})</option>)}
          </select>
          <label className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 dark:border-slate-600 px-2.5 py-1.5 font-bold cursor-pointer">
            <input type="checkbox" checked={noMeter} onChange={(e) => { setNoMeter(e.target.checked); setPage(0); }} /> بلا عداد
          </label>
          <label className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 dark:border-slate-600 px-2.5 py-1.5 font-bold cursor-pointer">
            <input type="checkbox" checked={staleRead} onChange={(e) => { setStaleRead(e.target.checked); setPage(0); }} /> قراءة قديمة (+30 يوم)
          </label>
          <span className="self-center font-extrabold text-sky-700 dark:text-sky-300" data-testid="customer-info-total">
            Total النتائج المطابقة: {filtered.length.toLocaleString('en-US')} من {state.records.length.toLocaleString('en-US')}
            {state.executionDate ? ` · تاريخ تنفيذ الملف: ${state.executionDate}` : ''}
          </span>
          <button type="button" disabled={busy || filtered.length === 0} onClick={() => void exportExcel(filtered)} className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-600/15 text-emerald-700 dark:text-emerald-300 border border-emerald-500/40 px-3 py-1.5 font-bold disabled:opacity-50">
            <Download className="w-3.5 h-3.5" /> تصدير النتائج المفلترة ({filtered.length.toLocaleString('en-US')})
          </button>
        </div>
      </div>

      {/* مؤشرات */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3" data-testid="customer-info-kpis">
        {kpi('إجمالي السجلات', indicators.total, <Search className="w-3.5 h-3.5" />, 'border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-800 dark:text-slate-100')}
        {kpi('Water Active', indicators.waterActive, <Droplets className="w-3.5 h-3.5" />, 'border-sky-300/60 bg-sky-50 dark:bg-sky-500/10 text-sky-900 dark:text-sky-100')}
        {kpi('عدادات ON (Active)', indicators.metersOn, <Gauge className="w-3.5 h-3.5" />, 'border-emerald-300/60 bg-emerald-50 dark:bg-emerald-500/10 text-emerald-900 dark:text-emerald-100')}
        {kpi('Sewer Active', indicators.sewerActive, <Waves className="w-3.5 h-3.5" />, 'border-amber-300/60 bg-amber-50 dark:bg-amber-500/10 text-amber-900 dark:text-amber-100')}
      </div>
      <div className="glass-surface rounded-2xl p-4 text-xs leading-6 text-slate-700 dark:text-slate-200" data-testid="customer-info-summary">
        <strong>ملخص تنفيذي:</strong> مياه — Active {indicators.waterActive}، Pending {indicators.waterPending}، Stopped {indicators.waterStopped}،
        Canceled {indicators.waterCanceled}، Closed {indicators.waterClosed}، فارغ {indicators.waterBlank} (مجموع اشتراكات المياه {indicators.waterSaTotal}).
        صرف — Active {indicators.sewerActive}، Pending {indicators.sewerPending}، Canceled {indicators.sewerCanceled}، Stopped {indicators.sewerStopped}،
        Closed {indicators.sewerClosed}، فارغ {indicators.sewerBlank} (مجموع اشتراكات الصرف {indicators.sewerSaTotal}).
        عدادات — ON {indicators.metersOn}، OFF {indicators.metersOff}، بلا حالة {indicators.metersNoStatus}، بلا رقم عداد {indicators.noMeterId}،
        ذكية {indicators.smartYes} / غير ذكية {indicators.smartNo}.
        تصنيفات: {Object.entries(indicators.byClass).map(([k, v]) => `${k} ${v}`).join('، ')}.
      </div>

      {/* تنبيهات */}
      {(alerts.staleRead30.length > 0 || alerts.duplicateMeters.length > 0 || alerts.highBill.length > 0) && (
        <div className="rounded-2xl border border-amber-400/50 bg-amber-50 dark:bg-amber-500/10 p-4 text-xs text-amber-900 dark:text-amber-100 space-y-1.5" data-testid="customer-info-alerts">
          <div className="font-extrabold flex items-center gap-1.5"><AlertTriangle className="w-4 h-4" /> تنبيهات تستحق المتابعة</div>
          <p>قراءات أقدم من 30 يومًا: {alerts.staleRead30.length} (أقدم من 90 يومًا: {alerts.staleRead90}، أقدم من سنة: {alerts.staleRead365}) · بلا تاريخ قراءة: {alerts.noReadDate}</p>
          <p>أرقام عداد مكررة على أكثر من حساب: {indicators.duplicateMeterIds} رقمًا ({alerts.duplicateMeters.length} سجلًا) · شكاوى فاتورة عالية نشطة: {indicators.highBillComplaints} · ترتيبات سداد: {indicators.paymentArrangements}</p>
          <p>متوسط الاستهلاك اليومي متاح لـ{indicators.dailyAverageAvailable} سجلًا، أعلى قيمة {indicators.dailyAverageMax ?? '—'}.</p>
        </div>
      )}

      {/* مقارنة قبل الاعتماد */}
      {pending && (
        <div className="rounded-3xl border-2 border-sky-400 bg-sky-50 dark:bg-sky-500/10 p-4 sm:p-5 space-y-3" data-testid="customer-info-diff">
          <h3 className="font-extrabold text-slate-900 dark:text-white">المقارنة الذكية — {pending.sourceName} ({pending.records.length.toLocaleString('en-US')} سجلًا)</h3>
          {pending.diff.indicatorDelta.length > 0 && (
            <p className="text-xs font-bold text-slate-700 dark:text-slate-200">
              تغيّر المؤشرات: {pending.diff.indicatorDelta.map((d) => `${d.labelAr}: ${d.before} ← ${d.after}`).join(' · ')}
            </p>
          )}
          <ul className="text-xs leading-6 text-slate-700 dark:text-slate-200">
            <li>سجلات جديدة: {pending.diff.added.length} · سجلات اختفت من الملف: {pending.diff.removed.length}</li>
            <li>انتقالات حالة المياه: {pending.diff.waterTransitions.length} · الصرف: {pending.diff.sewerTransitions.length} · العداد ON/OFF: {pending.diff.meterTransitions.length}</li>
            <li>عدادات مستبدلة (رقم عداد تغيّر): {pending.diff.meterReplaced.length} · قراءات تغيّرت: {pending.diff.readingChanged} · قراءات توقفت رغم ON: {pending.diff.readingStopped.length}</li>
            <li>أرصدة تغيّرت: {pending.diff.balanceChanged} · قفزات متوسط استهلاك يومي غير طبيعية: {pending.diff.dailyAverageSpikes.length}</li>
          </ul>
          {[
            ['انتقالات المياه', pending.diff.waterTransitions],
            ['انتقالات الصرف', pending.diff.sewerTransitions],
            ['انتقالات العداد', pending.diff.meterTransitions],
            ['عدادات مستبدلة', pending.diff.meterReplaced],
          ].map(([title, list]: any) => list.length > 0 && (
            <details key={title} className="text-xs">
              <summary className="font-bold cursor-pointer">{title} ({list.length})</summary>
              <ul className="mt-1 space-y-0.5 max-h-40 overflow-auto">
                {list.slice(0, 100).map((t: any, i: number) => (
                  <li key={i} className="font-mono tabular-nums">{t.record.accountId || t.record.key} · {t.record.customerName} · {t.from} ← {t.to}</li>
                ))}
              </ul>
            </details>
          ))}
          <p className="text-[11px] text-slate-500">الاعتماد يحافظ على الصور الثلاث والتعديلات اليدوية؛ السجلات اليدوية لا تُحذف حتى لو غابت عن الملف.</p>
          <div className="flex gap-2">
            <button type="button" onClick={() => void approveImport()} className="rounded-xl bg-sky-600 text-white px-4 py-2 text-xs font-bold hover:bg-sky-500">اعتماد الرفع الجديد</button>
            <button type="button" onClick={() => setPending(null)} className="rounded-xl border border-slate-300 dark:border-slate-600 px-4 py-2 text-xs font-bold">إلغاء</button>
          </div>
        </div>
      )}

      {/* الجدول + أعمدة الصور */}
      {state.records.length === 0 ? (
        <div className="glass-surface rounded-3xl p-8 text-center text-sm text-slate-500">
          ارفع ملف Customer Information Details لبدء القالب؛ سيتم اكتشاف صف العناوين تلقائيًا.
        </div>
      ) : (
        <div className="glass-surface rounded-3xl p-3 sm:p-4 overflow-x-auto">
          <table className="w-full text-xs min-w-[980px]" data-testid="customer-info-table">
            <thead>
              <tr className="text-slate-500 dark:text-slate-400 border-b border-slate-200 dark:border-slate-700">
                {['رقم الحساب', 'العميل', 'الحي / الشارع', 'رقم العداد', 'حالة العداد', 'المياه', 'الصرف', 'آخر قراءة', 'الرصيد'].map((h) => (
                  <th key={h} className="py-2 px-2 text-start font-bold whitespace-nowrap">{h}</th>
                ))}
                {PHOTO_FIELDS.map((f) => <th key={f.key} className="py-2 px-2 text-start font-bold whitespace-nowrap">{f.label}</th>)}
                <th className="py-2 px-2" />
              </tr>
            </thead>
            <tbody>
              {pageRecords.map((r) => (
                <tr key={r.key} className="border-b border-slate-100 dark:border-slate-800 align-middle hover:bg-sky-50/60 dark:hover:bg-sky-500/5">
                  <td className="py-2 px-2 font-mono tabular-nums font-bold" dir="ltr">{r.accountId || '—'}</td>
                  <td className="py-2 px-2 font-semibold text-slate-800 dark:text-slate-100">{r.customerName || '—'}{r.manual ? ' ✎' : ''}</td>
                  <td className="py-2 px-2">{r.district}{r.street ? ` / ${r.street}` : ''}</td>
                  <td className="py-2 px-2 font-mono tabular-nums" dir="ltr">{r.meterId || '—'}</td>
                  <td className="py-2 px-2 font-bold">{r.meterStatus || '—'}{r.smartMeter === 'Y' ? ' · ذكي' : ''}</td>
                  <td className="py-2 px-2">{r.waterSaStatus || '—'}</td>
                  <td className="py-2 px-2">{r.sewerSaStatus || '—'}</td>
                  <td className="py-2 px-2 font-mono tabular-nums whitespace-nowrap">{r.lastMeterReadDate.slice(0, 10) || '—'}</td>
                  <td className="py-2 px-2 font-mono tabular-nums">{r.currentBalance ?? '—'}</td>
                  {PHOTO_FIELDS.map((f) => (
                    <td key={f.key} className="py-2 px-2">
                      {r.photos[f.key] ? (
                        <span className="relative inline-block">
                          <img src={r.photos[f.key]} alt={f.label} className="w-14 h-11 object-cover rounded-lg border border-slate-200 dark:border-slate-700" />
                          <button type="button" aria-label={`حذف ${f.label}`} onClick={() => void setPhoto(r, f.key, null)} className="absolute -top-1.5 -end-1.5 bg-red-600 text-white rounded-full p-0.5"><X className="w-3 h-3" /></button>
                        </span>
                      ) : (
                        <label className="inline-flex items-center gap-1 rounded-lg border border-dashed border-slate-300 dark:border-slate-600 px-2 py-1.5 cursor-pointer text-[11px] font-bold text-slate-500 hover:text-sky-600">
                          <Camera className="w-3.5 h-3.5" /> إضافة
                          <input type="file" accept="image/*" className="hidden" onChange={(e) => { const file = e.target.files?.[0]; if (file) void setPhoto(r, f.key, file); e.target.value = ''; }} />
                        </label>
                      )}
                    </td>
                  ))}
                  <td className="py-2 px-2">
                    <button type="button" onClick={() => setEditing(r)} className="inline-flex items-center gap-1 rounded-lg bg-sky-600/10 text-sky-700 dark:text-sky-300 px-2.5 py-1.5 font-bold">
                      <Pencil className="w-3.5 h-3.5" /> فتح
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
          <div className="flex items-center justify-between pt-3 text-xs font-bold text-slate-600 dark:text-slate-300">
            <button type="button" disabled={page === 0} onClick={() => setPage((p) => p - 1)} className="rounded-lg border border-slate-300 dark:border-slate-600 px-3 py-1.5 disabled:opacity-40">السابق</button>
            <span>صفحة {page + 1} من {Math.max(1, Math.ceil(filtered.length / PAGE_SIZE))}</span>
            <button type="button" disabled={(page + 1) * PAGE_SIZE >= filtered.length} onClick={() => setPage((p) => p + 1)} className="rounded-lg border border-slate-300 dark:border-slate-600 px-3 py-1.5 disabled:opacity-40">التالي</button>
          </div>
        </div>
      )}

      {/* فتح/تعديل سجل */}
      {editing && (
        <div className="fixed inset-0 z-50 bg-black/50 flex items-end sm:items-center justify-center p-3" role="dialog" aria-label="سجل العميل">
          <div className="bg-white dark:bg-slate-900 rounded-3xl w-full max-w-2xl max-h-[92dvh] overflow-auto p-5 space-y-4">
            <div className="flex items-center justify-between">
              <h3 className="font-extrabold text-slate-900 dark:text-white">{editing.customerName || 'سجل عميل'}</h3>
              <button type="button" onClick={() => setEditing(null)} aria-label="إغلاق"><X className="w-5 h-5" /></button>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
              {([
                ['accountId', 'رقم الحساب'], ['customerName', 'اسم العميل'], ['meterId', 'رقم العداد'],
                ['meterStatus', 'حالة العداد (ON/OFF)'], ['waterSaStatus', 'حالة المياه'], ['sewerSaStatus', 'حالة الصرف'],
                ['district', 'الحي'], ['street', 'الشارع'], ['branch', 'الفرع'], ['smartMeter', 'عداد ذكي (Y/N)'],
              ] as Array<[keyof CustomerRecord, string]>).map(([field, label]) => (
                <label key={field} className="space-y-1">
                  <span className="font-bold text-slate-600 dark:text-slate-300">{label}</span>
                  <input
                    value={String(editing[field] ?? '')}
                    onChange={(e) => setEditing({ ...editing, [field]: e.target.value })}
                    className="w-full rounded-xl border border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-800 px-3 py-2 text-sm"
                  />
                </label>
              ))}
            </div>
            <div className="grid grid-cols-3 gap-3">
              {PHOTO_FIELDS.map((f) => (
                <div key={f.key} className="space-y-1.5 text-center">
                  <div className="text-[11px] font-bold text-slate-600 dark:text-slate-300">{f.label}</div>
                  {editing.photos[f.key] ? (
                    <img src={editing.photos[f.key]} alt={f.label} className="w-full h-28 object-cover rounded-2xl border border-slate-200 dark:border-slate-700" />
                  ) : (
                    <div className="w-full h-28 rounded-2xl border border-dashed border-slate-300 dark:border-slate-600 flex items-center justify-center text-slate-400"><Camera className="w-6 h-6" /></div>
                  )}
                  <label className="inline-block rounded-lg bg-sky-600 text-white px-3 py-1.5 text-[11px] font-bold cursor-pointer">
                    {editing.photos[f.key] ? 'استبدال' : 'إضافة صورة'}
                    <input type="file" accept="image/*" className="hidden" onChange={(e) => { const file = e.target.files?.[0]; if (file) void setPhoto(editing, f.key, file); e.target.value = ''; }} />
                  </label>
                  {editing.photos[f.key] && (
                    <button type="button" onClick={() => void setPhoto(editing, f.key, null)} className="block mx-auto text-[11px] font-bold text-red-600">حذف الصورة</button>
                  )}
                </div>
              ))}
            </div>
            <div className="flex flex-wrap gap-2">
              <button type="button" onClick={() => { void updateRecord(editing); setEditing(null); onNotify?.('success', 'تم حفظ السجل.'); }} className="rounded-xl bg-emerald-600 text-white px-4 py-2 text-xs font-bold">حفظ</button>
              <button type="button" onClick={() => void deleteRecord(editing)} className="inline-flex items-center gap-1 rounded-xl bg-red-600 text-white px-4 py-2 text-xs font-bold"><Trash2 className="w-3.5 h-3.5" /> حذف السجل</button>
              <button type="button" onClick={() => setEditing(null)} className="rounded-xl border border-slate-300 dark:border-slate-600 px-4 py-2 text-xs font-bold">إغلاق</button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
