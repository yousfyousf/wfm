import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Search, ScanBarcode, X, Download } from 'lucide-react';
import { loadIdbValue, loadIdbValueResult, listIdbKeys, saveIdbValue } from '../utils/appStorage';
import { compressImageFileToDataUrl } from '../utils/socialClient';
import type { CustomerInfoState, CustomerRecord } from '../utils/customerInfoTemplate';
import type { ReportRecord } from '../utils/reportLogic';
import {
  decodeMeterBarcode, classifyBulkPhoto, normalizeMeterNumber,
  mergeMeterRegistry, matchableRegistryEntries, METER_SOURCE_LABELS, gpsDistanceMeters,
  EMPTY_METER_REGISTRY,
  type MeterRegistryEntry, type MeterRegistryState,
} from '../utils/meterBarcode';
import { readMeterPhotoByOcr, readPhotoGps } from '../utils/meterOcr';
import {
  startMeterBulkJob, resumeMeterBulkJobIfAny, subscribeMeterBulkJob,
  getMeterBulkJobState, dropMeterBulkUnclearAt, REGISTRY_KEY as BULK_REGISTRY_KEY,
  type BulkUnclearPhoto,
  saveMeterConfirmation, saveMeterSkipped,
} from '../utils/meterBulkJob';
import { photoContentHash, createBarcodeOnlyReader } from '../utils/meterBarcode';
import { photoCompressionBudget } from '../utils/customerSync';
import { scanValueForMeters, meterSourceLabelForKey, extractMeterNumbers, type MeterIndexEntry } from '../utils/meterIndex';
import { getLocalDateISO, isReportOnLocalDay } from '../utils/browserNotification';

const REGISTRY_KEY = BULK_REGISTRY_KEY;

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
    report.beforeImageName, report.afterImageName, report.contractor, report.reportType,
    ...Object.values(report.customValues || {}),
  ];
  if (fields.some((f) => f && idMatch(String(f), query))) return true;
  // Exact 8-digit meter numbers anywhere in the report text.
  const q = query.replace(/\D/g, '');
  return q.length >= 4 && fields.some((f) => f && extractMeterNumbers(String(f)).some((m) => m.includes(q)));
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
  const [bulkJob, setBulkJob] = useState(getMeterBulkJobState());
  const bulkProgress = bulkJob.running ? { done: bulkJob.done, total: bulkJob.total } : null;
  const bulkReport = bulkJob.report;
  const bulkExcluded = bulkJob.excluded;
  const [registry, setRegistry] = useState<MeterRegistryState>(EMPTY_METER_REGISTRY);
  const unclear: BulkUnclearPhoto[] = bulkJob.unclear;
  const [unclearIndex, setUnclearIndex] = useState(0);
  const [manualNumber, setManualNumber] = useState('');
  const [matchPrompt, setMatchPrompt] = useState<number | null>(null);
  const [gpsProposals, setGpsProposals] = useState<Array<{
    key: string; meterNumber: string;
    current: { lat: number; lng: number; source: string } | null;
    proposed: { lat: number; lng: number; corrected?: boolean };
    distanceMeters: number | null;
  }>>([]);
  const bulkFileRef = useRef<HTMLInputElement>(null);
  const [reports, setReports] = useState<ReportRecord[]>([]);
  const [meterIndex, setMeterIndex] = useState<MeterIndexEntry[]>([]);
  const [loaded, setLoaded] = useState(false);
  const [scannerOpen, setScannerOpen] = useState(false);
  const [scannedCode, setScannedCode] = useState<string | null>(null);
  const videoRef = useRef<HTMLVideoElement>(null);
  const controlsRef = useRef<{ stop: () => void } | null>(null);

  useEffect(() => {
    void resumeMeterBulkJobIfAny();
    return subscribeMeterBulkJob(() => {
      const next = getMeterBulkJobState();
      setBulkJob(next);
      if (!next.running && next.finishedAt) {
        void loadIdbValue<MeterRegistryState>(REGISTRY_KEY).then((saved) => {
          if (saved?.entries) setRegistry(saved);
        });
      }
    });
  }, []);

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
      const pushReports = (value: unknown) => {
        // Reports are stored as an array, a JSON string, or wrapped
        // in an object depending on the save path/version — accept
        // every shape or report meters silently never appear.
        let v: unknown = value;
        if (typeof v === 'string') { try { v = JSON.parse(v); } catch { return; } }
        if (Array.isArray(v)) allReports.push(...(v as ReportRecord[]));
        else if (v && typeof v === 'object') {
          const obj = v as Record<string, unknown>;
          for (const field of ['reports', 'records', 'items', 'data']) {
            if (Array.isArray(obj[field])) allReports.push(...(obj[field] as ReportRecord[]));
          }
        }
      };
      for (const key of keys.filter((k) => k.includes('reports'))) {
        pushReports(await loadIdbValue<unknown>(key));
      }
      try {
        pushReports(localStorage.getItem('balaghat_reports_v1'));
        for (let i = 0; i < localStorage.length; i++) {
          const key = localStorage.key(i) || '';
          if (key.includes('reports')) pushReports(localStorage.getItem(key));
        }
      } catch { /* ignore */ }
      const seen = new Set<string>();
      allReports = allReports.filter((r) => {
        if (!r?.id || seen.has(r.id)) return false;
        seen.add(r.id);
        return true;
      });
      const registryResult = await loadIdbValueResult<MeterRegistryState>(REGISTRY_KEY);
      const savedRegistry = registryResult.value;
      // Universal meter index: gather 8-digit meter numbers from EVERY
      // template's stored data (reports, customers, quantities, any
      // custom template) so any meter search finds it with its source.
      const index = new Map<string, MeterIndexEntry>();
      scanValueForMeters(allReports, 'البلاغات المسجلة', index);
      scanValueForMeters(customerStates, 'قالب بيانات العملاء والعدادات', index);
      for (const key of keys) {
        if (key.includes('customer_info') || key.includes('reports') || key.includes('checkpoint')) continue;
        try {
          const value = await loadIdbValue<unknown>(key);
          if (value) scanValueForMeters(value, meterSourceLabelForKey(key), index);
        } catch { /* unreadable key: skip */ }
        await new Promise((r) => setTimeout(r, 0)); // breathe between keys
      }
      try {
        for (let i = 0; i < localStorage.length; i++) {
          const key = localStorage.key(i) || '';
          if (!/template|tpl_|flowmeter|quantit|pumping|workspace/.test(key)) continue;
          const raw = localStorage.getItem(key);
          if (raw && raw.length < 5_000_000) {
            try { scanValueForMeters(JSON.parse(raw), meterSourceLabelForKey(key), index); } catch { /* not JSON */ }
          }
        }
      } catch { /* storage unavailable */ }
      if (!alive) return;
      setMeterIndex([...index.values()].sort((a, b) => a.meterNumber.localeCompare(b.meterNumber)));
      // Actually register collected meters (reports/quantities/other
      // templates) into «بحث العدادات» itself — not just a search
      // index — so they appear in the list/Excel and can match
      // customers (Youssef 2026-12-18: «لم يجلب عدادات البلاغات
      // ويطبقها/يسجلها في قالب العدادات»).
      const collected: MeterRegistryEntry[] = [];
      for (const entry of index.values()) {
        const origin = entry.sources.find((src) =>
          src.source !== 'قالب بيانات العملاء والعدادات' &&
          src.source !== 'قائمة بحث العدادات المسجلة');
        if (!origin) continue;
        collected.push({
          meterNumber: entry.meterNumber,
          source: 'template',
          photo: '',
          fileName: '',
          registeredAt: new Date().toISOString(),
          matchedCustomerKey: null,
          origin: origin.context ? `${origin.source} · ${origin.context}` : origin.source,
        });
      }
      const baseRegistry = savedRegistry?.entries ? savedRegistry : EMPTY_METER_REGISTRY;
      const mergedRegistry = mergeMeterRegistry(baseRegistry, collected);
      if (mergedRegistry.added > 0 && registryResult.ok) {
        await saveIdbValue(REGISTRY_KEY, mergedRegistry.state);
      }
      if (!registryResult.ok) {
        onNotify?.('error', 'تعذّرت قراءة سجل العدادات المحفوظ محليًا، فلم يُكتب فوقه حتى لا تضيع الصور المسجلة. أعد فتح القالب أو أعد تشغيل البرنامج.');
      }
      setRegistry(mergedRegistry.state);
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
  const matchedIndex = useMemo(() => {
    const q = query.replace(/\D/g, '');
    if (!q) return [];
    return meterIndex.filter((e) => e.meterNumber.includes(q)).slice(0, 50);
  }, [meterIndex, query]);
  const matchedReports = useMemo(
    () => (query.trim() ? reports.filter((r) => reportMentionsMeter(r, query)) : []),
    [reports, query]
  );
  // Permanent later-matching (Youssef 2026-12-18): photos registered
  // without pressing match stay matchable any time from this page.
  const unmatchedRegistry = useMemo(
    () => registry.entries.filter((e) => !e.matchedCustomerKey),
    [registry.entries]
  );
  const matchableNow = useMemo(
    () => matchableRegistryEntries(registry.entries, customers.map((r) => r.meterId)),
    [registry.entries, customers]
  );

  const persistRegistry = async (next: MeterRegistryState) => {
    setRegistry(next);
    await saveIdbValue(REGISTRY_KEY, next);
  };

  /**
   * Bulk registration runs as a background job (module-level, with an
   * IndexedDB checkpoint): switching pages/templates never stops it,
   * progress floats at the app root, and an interruption resumes.
   * Registration stays independent of customer data; matching into
   * customer rows is a later, optional step he approves.
   */
  const handleBulkPhotos = async (files: FileList) => {
    setMatchPrompt(null);
    setUnclearIndex(0);
    await startMeterBulkJob(files, customers.map((r) => r.meterId));
    onNotify?.('info', 'بدأ تسجيل الصور في الخلفية — تنقّل في البرنامج عادي والمعالجة مكملة.');
  };

  const resolveUnclear = async (skip: boolean, chosen?: { value: string; source: string }) => {
    const current = unclear[unclearIndex];
    if (!current) return;
    if (skip) {
      // Skipped = decided: never ask about this photo again.
      await saveMeterSkipped(current.blobHash ?? '', current.fileName, { phash: current.phash, fileSize: current.fileSize });
    }
    if (!skip) {
      const rawDigits = String(chosen?.value ?? manualNumber).replace(/\D/g, '');
      const number = rawDigits.length === 8 ? rawDigits : normalizeMeterNumber(rawDigits);
      if (!/^\d{8}$/.test(number)) { onNotify?.('error', 'رقم العداد لازم يكون 8 أرقام بالضبط — صحّحه أو تخطَّ الصورة.'); return; }
      const entry: MeterRegistryEntry = {
        meterNumber: number,
        source: (chosen?.source as MeterRegistryEntry['source']) || 'manual',
        photo: current.photo,
        photoHash: photoContentHash(current.photo),
        gps: current.gps ?? null,
        fileName: current.fileName,
        registeredAt: new Date().toISOString(),
        matchedCustomerKey: null,
      };
      const merged = mergeMeterRegistry(registry, [entry]);
      await persistRegistry(merged.state);
      // Confirmation is permanent: same photo never asked again.
      await saveMeterConfirmation(current.blobHash ?? '', number, current.fileName, { phash: current.phash, fileSize: current.fileSize });
      if (merged.duplicatePhotos.length > 0) {
        onNotify?.('error', `تنبيه: نفس الصورة مسجلة لعدادين مختلفين: ${merged.duplicatePhotos.map((d) => d.meters.join(' و ')).join('؛ ')}`);
      } else {
        onNotify?.(merged.added ? 'success' : 'info',
          merged.added ? `سُجّل العداد ${number}.` : `العداد ${number} مسجل من قبل — لم تُستبدل صورته.`);
      }
      const matchable = matchableRegistryEntries(merged.state.entries, customers.map((r) => r.meterId));
      if (matchable.length > 0) setMatchPrompt(matchable.length);
    }
    dropMeterBulkUnclearAt(unclearIndex);
    setManualNumber('');
  };

  /** Optional step, only on Youssef's approval: copy registry photos
   * into matching customer rows. */
  const applyRegistryMatch = async () => {
    if (!customerStateKey) { onNotify?.('error', 'لا توجد بيانات عملاء محفوظة بعد للمطابقة.'); return; }
    const byMeter = new Map<string, CustomerRecord>();
    for (const r of customers) {
      const n = normalizeMeterNumber(r.meterId);
      if (n && !byMeter.has(n)) byMeter.set(n, r);
    }
    const photoByKey = new Map<string, string>();
    const nextEntries = registry.entries.map((e) => {
      const target = byMeter.get(e.meterNumber);
      if (!target || e.matchedCustomerKey) return e;
      // Collected-from-template entries have no photo: match them
      // without ever blanking the customer's existing meter photo.
      if (e.photo) photoByKey.set(target.key, e.photo);
      return { ...e, matchedCustomerKey: target.key };
    });
    const newlyMatched = nextEntries.filter(
      (e, i) => e.matchedCustomerKey && !registry.entries[i].matchedCustomerKey,
    ).length;
    if (newlyMatched === 0) {
      setMatchPrompt(null);
      onNotify?.('info', unmatchedRegistry.length > 0
        ? `لا يوجد عميل مطابق بعد لـ${unmatchedRegistry.length.toLocaleString('en-US')} عدادًا مسجلًا — الصور محفوظة في قائمة العدادات، واعمل مطابقة دلوقتي بعد رفع بيانات العملاء.`
        : 'كل العدادات المسجلة مطابقة مع العملاء بالفعل.');
      return;
    }
    const saved = await loadIdbValue<CustomerInfoState>(customerStateKey);
    if (saved?.records) {
      const nextRecords = saved.records.map((r) =>
        photoByKey.has(r.key) ? { ...r, photos: { ...r.photos, meter: photoByKey.get(r.key) } } : r
      );
      await saveIdbValue(customerStateKey, { ...saved, records: nextRecords });
      setCustomers(nextRecords);
    }
    await persistRegistry({ entries: nextEntries });
    setMatchPrompt(null);
    const remaining = nextEntries.filter((e) => !e.matchedCustomerKey).length;
    onNotify?.('success', `تمت مطابقة ${newlyMatched.toLocaleString('en-US')} عدادًا مع العملاء، وتعبئة ${photoByKey.size.toLocaleString('en-US')} صورة في صفوف بيانات العملاء.${remaining > 0 ? ` باقي ${remaining.toLocaleString('en-US')} عدادًا مسجلًا بلا عميل مطابق بعد.` : ''}`);
    // GPS stamped on the photos (any corner): propose only. Nothing
    // is replaced until Youssef confirms each proposal, and a manual
    // coordinate stays protected until he approves.
    const proposals: typeof gpsProposals = [];
    for (const e of nextEntries) {
      if (!e.matchedCustomerKey || !e.photo) continue;
      const target = customers.find((r) => r.key === e.matchedCustomerKey);
      if (!target) continue;
      let gps = e.gps ?? null;
      if (!gps) {
        try {
          const blob = await (await fetch(e.photo)).blob();
          gps = await readPhotoGps(blob).catch(() => null);
        } catch { gps = null; }
      }
      if (!gps) continue;
      const cur = target.coords;
      const distance = cur ? gpsDistanceMeters(cur, gps) : null;
      // Same place within GPS noise: no proposal, no nagging.
      if (distance !== null && distance <= 25) continue;
      proposals.push({
        key: target.key, meterNumber: e.meterNumber,
        current: cur ? { lat: cur.lat, lng: cur.lng, source: cur.source } : null,
        proposed: gps,
        distanceMeters: distance,
      });
    }
    if (proposals.length > 0) {
      setGpsProposals(proposals);
      onNotify?.('info', `إحداثيات ${proposals.length.toLocaleString('en-US')} صورة تختلف عن الموجودة في ملف العملاء — راجعها ووافق على تغييرها في الملف نفسه.`);
    }
  };

  const decideGpsProposal = async (key: string, approve: boolean) => {
    const proposal = gpsProposals.find((p) => p.key === key);
    setGpsProposals((prev) => prev.filter((p) => p.key !== key));
    if (!approve || !proposal || !customerStateKey) return;
    const saved = await loadIdbValue<CustomerInfoState>(customerStateKey);
    if (!saved?.records) return;
    const nextRecords = saved.records.map((r) =>
      r.key === key
        ? { ...r, coords: { lat: proposal.proposed.lat, lng: proposal.proposed.lng, source: 'manual' as const, updatedAt: new Date().toISOString() } }
        : r
    );
    await saveIdbValue(customerStateKey, { ...saved, records: nextRecords });
    setCustomers(nextRecords);
    onNotify?.('success', `تم تحديث إحداثي العداد ${proposal.meterNumber} بموافقتك.`);
  };

  const exportRegistry = async () => {
    const ExcelJS = (await import('exceljs')).default;
    const wb = new ExcelJS.Workbook();
    const ws = wb.addWorksheet('عدادات مسجلة من الصور');
    ws.addRow(['رقم العداد', 'مصدر الرقم', 'اسم الملف', 'تاريخ التسجيل', 'طُوبق مع عميل', 'صورة العداد']);
    ws.getRow(1).font = { bold: true };
    registry.entries.forEach((e, i) => {
      const row = ws.addRow([
        e.meterNumber, METER_SOURCE_LABELS[e.source], e.fileName,
        e.registeredAt.slice(0, 10), e.matchedCustomerKey ? 'نعم' : 'لا',
      ]);
      row.height = 72;
      const base64 = e.photo.split(',')[1];
      if (base64) {
        const imageId = wb.addImage({ base64, extension: e.photo.includes('image/png') ? 'png' : 'jpeg' });
        ws.addImage(imageId, { tl: { col: 5, row: i + 1 }, br: { col: 6, row: i + 2 }, editAs: 'twoCell' } as any);
      }
    });
    ws.getColumn(6).width = 16;
    const buf = await wb.xlsx.writeBuffer();
    const url = URL.createObjectURL(new Blob([buf], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' }));
    const a = document.createElement('a');
    a.href = url;
    a.download = `عدادات مسجلة من الصور - ${new Date().toISOString().slice(0, 10)}.xlsx`;
    a.click();
    URL.revokeObjectURL(url);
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

  /** Search by photo: read the meter number from one photo and show
   * its customer record and previous reports. */
  const handleSearchPhoto = async (file: File) => {
    onNotify?.('info', 'جارٍ قراءة رقم العداد من الصورة…');
    const code = await decodeMeterBarcode(file).catch(() => null);
    const ocr = code ? null : await readMeterPhotoByOcr(file).catch(() => null);
    const number = normalizeMeterNumber(code) || ocr?.number || '';
    if (number) {
      setQuery(number);
      onNotify?.('success', `قُرئ العداد ${number} من الصورة.`);
    } else if (ocr?.candidates?.length) {
      setQuery(ocr.candidates[0]);
      onNotify?.('info', `القراءة غير مؤكدة، الأقرب: ${ocr.candidates.join(' أو ')} — تحقق منها.`);
    } else {
      onNotify?.('error', 'لم يُقرأ رقم عداد من هذه الصورة.');
    }
  };

  const startScanner = async () => {
    setScannedCode(null);
    setScannerOpen(true);
    try {
      const { BrowserMultiFormatReader } = await import('@zxing/browser');
      await new Promise((r) => setTimeout(r, 60));
      if (!videoRef.current) return;
      controlsRef.current = await (await createBarcodeOnlyReader()).decodeFromVideoDevice(
        undefined, videoRef.current,
        (result: any) => { if (result) { setScannedCode(result.getText()); controlsRef.current?.stop(); } }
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
        <details className="text-xs leading-6 text-slate-600 dark:text-slate-300" data-testid="meter-search-guide">
          <summary className="font-bold cursor-pointer">دليل استخدام بحث العدادات</summary>
          <p>ابحث برقم العداد كتابة أو بالباركود في العملاء والبلاغات معًا. لتسجيل صور كثيرة حدّدها دفعة واحدة: يُقرأ الرقم من الباركود أو المطبوع على العداد، وإن تعذّر يُقترح اسم الملف الرقمي لتأكيده، والصور بلا عداد تُستثنى في تقريرها. التسجيل مستقل أولًا، والمطابقة مع العملاء باختيارك بعدها.</p>
        </details>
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
        <label className="inline-block rounded-xl border border-violet-400 text-violet-700 dark:text-violet-300 px-4 py-2 text-xs font-bold cursor-pointer" data-testid="meter-search-by-photo">
          بحث بصورة عداد
          <input type="file" accept="image/*" className="hidden"
            onChange={(e) => { const f = e.target.files?.[0]; if (f) void handleSearchPhoto(f); e.target.value = ''; }} />
        </label>
        <p className="text-xs text-slate-500">
          {!loaded ? 'جاري تحميل العدادات والبلاغات…'
            : `العدادات في قالب العملاء: ${customers.length.toLocaleString('en-US')} · البلاغات المحفوظة: ${reports.length.toLocaleString('en-US')}`}
        </p>
      </div>

      {(() => {
        // Local (Riyadh) day, not UTC; report dates are DD-MM-YYYY.
        const today = getLocalDateISO();
        const todayDDMMYYYY = `${today.slice(8, 10)}-${today.slice(5, 7)}-${today.slice(0, 4)}`;
        const month = today.slice(0, 7);
        const regLocalDay = (e: (typeof registry.entries)[number]) =>
          getLocalDateISO(new Date(e.registeredAt));
        const regToday = registry.entries.filter((e) => regLocalDay(e) === today).length;
        const regMonth = registry.entries.filter((e) => regLocalDay(e).startsWith(month)).length;
        const matchedMonth = registry.entries.filter((e) => e.matchedCustomerKey && regLocalDay(e).startsWith(month)).length;
        const reportsToday = reports.filter((r) => isReportOnLocalDay(r, todayDDMMYYYY, today)).length;
        const withPhotos = customers.filter((r) => r.photos.meter).length;
        const withCoords = customers.filter((r) => r.coords).length;
        return (
          <div className="glass-surface rounded-3xl p-4 sm:p-5 space-y-2" data-testid="meter-daily-summary">
            <h3 className="font-extrabold text-slate-900 dark:text-white">إيه اللي حصل النهاردة؟</h3>
            <p className="text-xs leading-6 text-slate-600 dark:text-slate-300">
              صور عدادات سُجّلت اليوم: <strong>{regToday.toLocaleString('en-US')}</strong> ·
              بلاغات مسجلة اليوم: <strong>{reportsToday.toLocaleString('en-US')}</strong> ·
              إجمالي العدادات المسجلة من الصور: <strong>{registry.entries.length.toLocaleString('en-US')}</strong>
            </p>
            <h4 className="font-bold text-sm text-slate-900 dark:text-white">إنجازك الشهري</h4>
            <p className="text-xs leading-6 text-slate-600 dark:text-slate-300">
              صور سُجّلت هذا الشهر: <strong>{regMonth.toLocaleString('en-US')}</strong> ·
              طُوبقت مع العملاء: <strong>{matchedMonth.toLocaleString('en-US')}</strong> ·
              عملاء بصورة عداد: <strong>{withPhotos.toLocaleString('en-US')}</strong> ·
              عملاء بإحداثي: <strong>{withCoords.toLocaleString('en-US')}</strong>
            </p>
          </div>
        );
      })()}

      <div className="glass-surface rounded-3xl p-4 sm:p-5 space-y-3" data-testid="meter-bulk-photos">
        <h3 className="font-extrabold text-slate-900 dark:text-white">تسجيل صور العدادات دفعة واحدة</h3>
        <p className="text-xs text-slate-500">حدّد مجموعة صور كبيرة (1,000–2,000 صورة): يسحب البرنامج رقم كل عداد من باركوده أو من الرقم المطبوع على العداد نفسه، وإن لم يُقرأ فمن اسم الملف إن كان رقم العداد، ويسجّله في قائمة هذا القالب المستقلة — لا يشترط وجود بيانات عملاء. المطابقة مع العملاء خطوة لاحقة باختيارك، وغير الواضحة فقط تُعرض عليك لتوضيح رقمها.</p>
        <div className="flex flex-wrap gap-2">
          <label className="inline-block rounded-xl bg-violet-600 text-white px-4 py-2.5 text-xs font-bold cursor-pointer hover:bg-violet-500">
            اختيار صور العدادات
            <input ref={bulkFileRef} type="file" accept="image/*" multiple className="hidden" data-testid="meter-bulk-upload"
              onChange={(e) => { if (e.target.files?.length) void handleBulkPhotos(e.target.files); e.target.value = ''; }} />
          </label>
          <button type="button" disabled={registry.entries.length === 0} onClick={() => void exportRegistry()}
            className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-600 text-white px-4 py-2.5 text-xs font-bold disabled:opacity-50">
            <Download className="w-4 h-4" /> تصدير Excel العدادات المسجلة ({registry.entries.length.toLocaleString('en-US')})
          </button>
          <button type="button" disabled={registry.entries.length === 0} onClick={() => void applyRegistryMatch()}
            data-testid="meter-match-now"
            className="inline-flex items-center gap-1.5 rounded-xl bg-sky-600 text-white px-4 py-2.5 text-xs font-bold disabled:opacity-50">
            اعمل مطابقة دلوقتي ({matchableNow.length.toLocaleString('en-US')} من {unmatchedRegistry.length.toLocaleString('en-US')} غير مطابق)
          </button>
        </div>
        {registry.entries.length > 0 && (
          <p className="text-[11px] text-slate-500">
            المسجل من الصور: {registry.entries.length.toLocaleString('en-US')} · مطابَق مع العملاء: {(registry.entries.length - unmatchedRegistry.length).toLocaleString('en-US')} · غير مطابق بعد: {unmatchedRegistry.length.toLocaleString('en-US')} — المطابقة اللاحقة متاحة في أي وقت من الزر ده، حتى لو ما ضغطتش مطابقة وقت رفع الصور.
          </p>
        )}
        {bulkProgress && (
          <div>
            <div className="h-3 rounded-full bg-slate-200 dark:bg-slate-700 overflow-hidden">
              <div className="h-full bg-violet-600 transition-all" style={{ width: `${bulkProgress.total ? (bulkProgress.done / bulkProgress.total) * 100 : 0}%` }} />
            </div>
            <p className="text-xs font-bold mt-1">جارٍ المعالجة: {bulkProgress.done} من {bulkProgress.total}</p>
          </div>
        )}
        {bulkReport && <p className="text-xs font-bold text-slate-700 dark:text-slate-200">{bulkReport}</p>}
        {matchPrompt !== null && matchPrompt > 0 && (
          <div className="rounded-2xl border border-emerald-300 dark:border-emerald-700 bg-emerald-50 dark:bg-emerald-500/10 p-3.5 space-y-2" data-testid="meter-match-prompt">
            <p className="text-xs font-bold">يمكنك مطابقة {matchPrompt.toLocaleString('en-US')} عدادًا مسجلًا مع العملاء وإضافة صوره في صفوفهم. هل تريد المطابقة الآن؟</p>
            <div className="flex gap-2">
              <button type="button" onClick={() => void applyRegistryMatch()}
                className="rounded-xl bg-emerald-600 text-white px-4 py-2 text-xs font-bold">نعم، طابِق وأضف الصور</button>
              <button type="button" onClick={() => setMatchPrompt(null)}
                className="rounded-xl border border-slate-300 dark:border-slate-600 px-4 py-2 text-xs font-bold">لا، اتركها في قائمة العدادات</button>
            </div>
          </div>
        )}
        {gpsProposals.length > 0 && (
          <div className="rounded-2xl border border-sky-300 dark:border-sky-700 bg-sky-50 dark:bg-sky-500/10 p-3.5 space-y-2" data-testid="meter-gps-proposals">
            <p className="text-xs font-extrabold">إحداثيات GPS مقروءة من الصور — هل تريد استبدال الإحداثيات؟ وهل الإحداثيات صحيحة؟</p>
            <p className="text-[11px] text-slate-500">لن يُستبدل شيء تلقائيًا؛ الإحداثي الحالي (ولو يدويًا) يبقى محميًا حتى توافق.</p>
            {gpsProposals.map((p) => (
              <div key={p.key} className="flex flex-wrap items-center gap-2 text-xs">
                <span>العداد <strong className="font-mono" dir="ltr">{p.meterNumber}</strong>:
                  الحالي {p.current ? <span className="font-mono" dir="ltr">{p.current.lat.toFixed(6)}, {p.current.lng.toFixed(6)}</span> : 'لا يوجد'}
                  {' '}← المقترح من الصورة <strong className="font-mono" dir="ltr">{p.proposed.lat.toFixed(6)}, {p.proposed.lng.toFixed(6)}</strong>
                  {p.distanceMeters !== null ? ` — الاختلاف ${Math.round(p.distanceMeters).toLocaleString('en-US')} متر` : ' — لا يوجد إحداثي حالي'}
                  {p.proposed.corrected ? ' (كان مقروءًا بالعكس وصُحّح داخل السعودية)' : ''}
                </span>
                <button type="button" onClick={() => void decideGpsProposal(p.key, true)}
                  className="rounded-xl bg-sky-600 text-white px-3 py-1.5 font-bold">أيوه، صحيحة — استبدل</button>
                <button type="button" onClick={() => void decideGpsProposal(p.key, false)}
                  className="rounded-xl border border-slate-300 dark:border-slate-600 px-3 py-1.5 font-bold">لا، اترك الحالي</button>
              </div>
            ))}
          </div>
        )}
        {unclearIndex < unclear.length && (
          <div className="rounded-2xl border border-amber-300 dark:border-amber-700 bg-amber-50 dark:bg-amber-500/10 p-3.5 space-y-2" data-testid="meter-unclear-clarify">
            <p className="text-xs font-extrabold">
              صورة تحتاج تأكيدك {unclearIndex + 1} من {unclear.length}
            </p>
            <p className="text-[11px] text-slate-500">{unclear[unclearIndex].reason} · {unclear[unclearIndex].fileName}</p>
            <img src={unclear[unclearIndex].photo} alt="صورة عداد غير واضحة الرقم"
              className="max-h-64 w-auto rounded-xl border border-slate-200 dark:border-slate-700" />
            {unclear[unclearIndex].options.length > 0 && (
              <div className="flex flex-wrap gap-2">
                {unclear[unclearIndex].options.map((o) => (
                  <button key={o.value + o.source} type="button"
                    onClick={() => void resolveUnclear(false, o)}
                    className="rounded-xl bg-emerald-600 text-white px-4 py-2 text-xs font-bold">
                    {unclear[unclearIndex].kind === 'confirm-filename'
                      ? `أيوه، صح: ${o.value}`
                      : `${o.value} (${METER_SOURCE_LABELS[o.source as keyof typeof METER_SOURCE_LABELS] ?? o.source})`}
                  </button>
                ))}
                {unclear[unclearIndex].kind === 'confirm-filename' && (
                  <span className="text-[11px] font-bold self-center">لو مش صح اكتب الرقم الصحيح تحت أو تخطَّ.</span>
                )}
              </div>
            )}
            <div className="flex flex-wrap gap-2">
              <input value={manualNumber} onChange={(e) => setManualNumber(e.target.value)}
                inputMode="numeric" dir="ltr" placeholder="رقم العداد"
                className="rounded-xl border-2 border-amber-300 dark:border-amber-700 bg-white dark:bg-slate-900 px-3.5 py-2 text-sm font-mono font-bold"
                onKeyDown={(e) => { if (e.key === 'Enter') void resolveUnclear(false); }} />
              <button type="button" onClick={() => void resolveUnclear(false)}
                className="rounded-xl bg-amber-600 text-white px-4 py-2 text-xs font-bold">حفظ وربط</button>
              <button type="button" onClick={() => void resolveUnclear(true)}
                className="rounded-xl border border-slate-300 dark:border-slate-600 px-4 py-2 text-xs font-bold">تخطي</button>
            </div>
          </div>
        )}
        {bulkJob.finishedAt && unclear.length === 0 && bulkReport && (
          <p className="text-xs font-bold text-emerald-700 dark:text-emerald-300">انتهى تأكيد/توضيح الصور.</p>
        )}
        {bulkExcluded.length > 0 && (
          <details className="text-xs" data-testid="meter-bulk-excluded">
            <summary className="font-bold cursor-pointer">صور مستثناة بلا عداد ({bulkExcluded.length.toLocaleString('en-US')})</summary>
            <ul className="mt-1.5 space-y-0.5 font-mono" dir="ltr">
              {bulkExcluded.slice(0, 200).map((n) => <li key={n}>{n}</li>)}
            </ul>
            {bulkExcluded.length > 200 && <p className="text-[11px] text-slate-500">يُعرض أول 200 اسم.</p>}
          </details>
        )}
        {registry.entries.length > 0 && (
          <details className="text-xs" data-testid="meter-registry-list">
            <summary className="font-bold cursor-pointer">قائمة العدادات المسجلة من الصور ({registry.entries.length.toLocaleString('en-US')})</summary>
            <div className="overflow-x-auto max-h-72 overflow-y-auto mt-2">
              <table className="w-full text-xs min-w-[520px]">
                <thead><tr className="text-slate-500 border-b border-slate-200 dark:border-slate-700">
                  {['رقم العداد', 'المصدر', 'اسم الملف', 'التسجيل', 'مطابق عميل'].map((h) => (
                    <th key={h} className="py-2 px-2 text-start font-bold whitespace-nowrap">{h}</th>
                  ))}
                </tr></thead>
                <tbody>
                  {registry.entries.slice(0, 200).map((e) => (
                    <tr key={e.meterNumber} className="border-b border-slate-100 dark:border-slate-800 cursor-pointer hover:bg-sky-50/60 dark:hover:bg-sky-500/5"
                      onClick={() => setQuery(e.meterNumber)}>
                      <td className="py-2 px-2 font-mono tabular-nums font-bold" dir="ltr">{e.meterNumber}</td>
                      <td className="py-2 px-2 font-bold">{METER_SOURCE_LABELS[e.source]}</td>
                      <td className="py-2 px-2 font-mono" dir="ltr">{e.fileName}</td>
                      <td className="py-2 px-2">{e.registeredAt.slice(0, 10)}</td>
                      <td className="py-2 px-2">{e.matchedCustomerKey ? 'نعم' : 'لا'}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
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

          <div className="glass-surface rounded-3xl p-4 sm:p-5 space-y-3" data-testid="meter-index-results">
            <h3 className="font-extrabold text-slate-900 dark:text-white">
              في كل القوالب (لمّينا {meterIndex.length.toLocaleString('en-US')} عداد من البلاغات والعملاء والكميات وكل قالب): {matchedIndex.length > 0 ? `موجود (${matchedIndex.length})` : 'غير موجود'}
            </h3>
            {matchedIndex.map((e) => (
              <div key={e.meterNumber} className="rounded-2xl border border-slate-200 dark:border-slate-700 p-3.5 text-xs leading-6 text-slate-700 dark:text-slate-200">
                <span className="font-mono font-extrabold" dir="ltr">{e.meterNumber}</span>
                {e.sources.map((src, i) => (
                  <div key={i}>· {src.source}{src.context ? ` — ${src.context}` : ''}</div>
                ))}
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
              <h3 className="font-extrabold text-slate-900 dark:text-white">قراءة باركود العداد</h3>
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
