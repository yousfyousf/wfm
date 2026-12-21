import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Search, Upload, Download, Plus, Trash2, Pencil, Camera, X, Droplets, Gauge, Waves, AlertTriangle, Mic, Undo2, Printer, ScanBarcode, History } from 'lucide-react';
import {
  parseCustomerRows,
  customerIndicators,
  customerAlerts,
  diffCustomerRecords,
  mergeCustomerImport,
  mergeCustomerImportCounted,
  buildCustomerTimeline,
  buildTimelinePresentationHtml,
  parseLooseDate,
  type CustomerTimelineEntry,
  customerHistory,
  missingPhotoRecords,
  suspiciousCoordinateRecords,
  followUpPriority,
  uploadGuardWarnings,
  parseSupplementaryRows,
  applySupplementaryImport,
  identityCompleteness,
  parseReadingRows,
  applyReadingsImport,
  analyzeMeterReadings,
  filterCustomerRecords,
  emptyCustomerInfoState,
  type CustomerInfoState,
  type CustomerRecord,
  type CustomerDiff,
  parseCoordinateRows,
  applyCoordinateImport,
  repairSwappedCustomerCoords,
  repairCoords,
  ensureLatestFileApplied,
  compareExecutionDates,
  sortSnapshotsByExecutionDate,
  stoppedReadingMeters,
  bulkEditCustomerRecords,
  bulkEditCustomerRecordsMulti,
  visibleTimelineEntries,
  latestFileSummary,
  duplicateAccountGroups,
  findAccountConflict,
  mergeDuplicateAccountGroup,
  normalizeAccountId,
  duplicateCustomerGroups,
  dedupeCustomersKeepNewest,
  customerRecordUpdatedAt,
  type BulkEditableField,
  replacedMeterColumnCount,
  customerExportGroups,
  isCustomerDataComplete,
  detectGenericCustomerMapping,
  parseGenericCustomerRows,
  applyGenericCustomerImport,
  GENERIC_FIELD_LABELS_AR,
  type GenericCustomerRow,
  type GenericMapping,
  customerQualityScore,
  isArchivedCustomer,
  customersWithoutMobile,
  customerMonthlyAchievement,
  customerExcelPlaceColumns,
  customerExcelRow,
} from '../utils/customerInfoTemplate';
import { enhanceImageFile } from '../utils/imageEnhance';
import { aiMapColumnsClient, aiSummarizeClient } from '../utils/aiAssistClient';
import { loadIdbValue, loadIdbValueResult, saveIdbValue } from '../utils/appStorage';
import { compressImageFileToDataUrl } from '../utils/socialClient';
import { decodeMeterBarcode, meterNumberFromFileName, createBarcodeOnlyReader } from '../utils/meterBarcode';
import { readMeterNumberByOcr } from '../utils/meterOcr';
import { SatelliteMeterMap } from './SatelliteMeterMap';
import { reverseGeocodePlace, placeProposalFor, applyPlaceProposals, needsMapPlaceNames, type PlaceProposal } from '../utils/reverseGeocode';
import { startBackgroundJob, updateBackgroundJob, finishBackgroundJob, setBackgroundJobCancel } from '../utils/backgroundJobs';
import { parseCustomerFilesFast, readWorkbookSheetsFast, applySupplementaryFileFast, cancelExcelImport, ExcelImportCancelled, type ParsedCustomerFile } from '../utils/excelImportPool';
import { CustomerImportCheckpoint, type ResumableImport } from '../utils/customerImportCheckpoint';
import { getDashboardClockNow } from '../utils/dashboardClock';
import {
  diffSyncRecords, mergeSyncedCustomerRecords,
  isDataSaverOn, setDataSaver, photoCompressionBudget,
} from '../utils/customerSync';
import { postJsonToBackendEndpoints } from '../utils/telemetrySync';
import { buildCustomerCardPrintHtml, buildCustomerTimelinePrintHtml } from '../utils/customerPrintHtml';
import {
  appendVoiceSearchTranscript,
  loadLocalVoiceSearchHistory,
  mergeVoiceSearchHistories,
  saveLocalVoiceSearchHistory,
  syncVoiceSearchHistory,
  type VoiceSearchTranscript,
} from '../utils/voiceSearchHistory';
import { useLanguage } from '../utils/i18n';
import {
  customerFollowUpReasonText,
  customerImportPreviewText,
  customerMappingText,
  customerReadingAnomalyText,
  customerUploadGuardText,
} from '../utils/customerDataLocalization';

const PHOTO_FIELDS = [
  { key: 'meter', label: 'صورة العداد' },
  { key: 'panel', label: 'صورة الطبلون' },
  { key: 'location', label: 'صورة موقع العداد على البيت' },
] as const;

const CUSTOMER_COLUMNS = [
  { id: 'account', label: 'رقم الحساب' },
  { id: 'customer', label: 'العميل' },
  { id: 'districtStreet', label: 'الحي / الشارع' },
  { id: 'meter', label: 'رقم العداد' },
  { id: 'replaced', label: 'العداد المستبدل' },
  { id: 'meterStatus', label: 'حالة العداد' },
  { id: 'water', label: 'المياه' },
  { id: 'sewer', label: 'الصرف' },
  { id: 'lastRead', label: 'آخر قراءة' },
  { id: 'balance', label: 'الرصيد' },
  { id: 'nationalId', label: 'الهوية' },
  { id: 'mobile', label: 'الجوال' },
  { id: 'birth', label: 'الميلاد' },
  { id: 'photos', label: 'الصور' },
] as const;
type CustomerColumnId = (typeof CUSTOMER_COLUMNS)[number]['id'];

interface CustomerFilterSnapshot {
  query: string; district: string; branch: string; waterStatus: string;
  sewerStatus: string; meterStatus: string; smart: string; customerClass: string;
  premiseType: string; completeness: string; noMeter: boolean; staleRead: boolean;
  missingPhotosOnly: boolean; suspiciousOnly: boolean; reviewOnly: boolean;
  dupAccountOnly: boolean; dupCustomerOnly: boolean; noMobile: boolean; showArchived: boolean;
}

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
  const { language, dir } = useLanguage();
  const tr = (ar: string, en: string) => language === 'ar' ? ar : en;
  const indicatorLabel = (label: string) => tr(label, ({
    'إجمالي السجلات': 'Total records', 'Water Active': 'Water active', 'Water Pending': 'Water pending',
    'Sewer Active': 'Sewer active', 'Sewer Pending': 'Sewer pending', 'عدادات ON': 'Meters ON',
    'عدادات OFF': 'Meters OFF', 'بلا رقم عداد': 'No meter number', 'عدادات ذكية': 'Smart meters',
    'أرقام حساب مكررة': 'Duplicate account numbers',
  } as Record<string, string>)[label] ?? label);
  const qualityLabel = (label: string) => tr(label, ({
    'الحقول الأساسية (حساب/اسم/عداد/حي/شارع)': 'Core fields (account/name/meter/district/street)',
    'الصور الثلاث': 'Three photos', 'الإحداثيات': 'Coordinates',
    'الجوال والهوية': 'Mobile and national ID', 'بلا تكرار حساب/عداد': 'No duplicate accounts/meters',
  } as Record<string, string>)[label] ?? label);
  const exportGroupLabel = (id: string, label: string) => tr(label, ({
    'meter-on': 'Meters ON', 'meter-off': 'Meters OFF', 'water-active': 'Water active',
    'water-not-active': 'Water not active', 'sewer-active': 'Sewer active',
    'sewer-not-active': 'Sewer not active', complete: 'Complete data', incomplete: 'Incomplete data',
  } as Record<string, string>)[id] ?? label);
  const columnLabel = (id: CustomerColumnId) => tr(CUSTOMER_COLUMNS.find((c) => c.id === id)!.label, ({ account: 'Account number', customer: 'Customer', districtStreet: 'District / street', meter: 'Meter number', replaced: 'Replaced meter', meterStatus: 'Meter status', water: 'Water', sewer: 'Sewer', lastRead: 'Last reading', balance: 'Balance', nationalId: 'National ID', mobile: 'Mobile', birth: 'Birth date', photos: 'Photos' } as Record<CustomerColumnId, string>)[id]);
  const photoLabel = (key: (typeof PHOTO_FIELDS)[number]['key']) => { const f = PHOTO_FIELDS.find((item) => item.key === key)!; return tr(f.label, ({ meter: 'Meter photo', panel: 'Meter panel photo', location: 'Meter location photo' } as const)[key]); };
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
  // Alerts bar (2026-12-18 18:28): collapsed by default so the
  // page is not one long scroll; one bar opens all, one hides.
  const [alertsOpen, setAlertsOpen] = useState<boolean>(() => {
    try { return localStorage.getItem('balaghat_customer_alerts_open') === '1'; } catch { return false; }
  });
  const toggleAlerts = () => setAlertsOpen((v) => {
    try { localStorage.setItem('balaghat_customer_alerts_open', v ? '0' : '1'); } catch { /* ignore */ }
    return !v;
  });
  const fileRef = useRef<HTMLInputElement>(null);
  const coordFileRef = useRef<HTMLInputElement>(null);
  const [coordSummary, setCoordSummary] = useState<string | null>(null);
  const [showMap, setShowMap] = useState(false);
  const [placeProposals, setPlaceProposals] = useState<PlaceProposal[] | null>(null);
  const [placeApproved, setPlaceApproved] = useState<Set<string>>(new Set());
  const [placeBusy, setPlaceBusy] = useState('');
  const [editingPlace, setEditingPlace] = useState('');
  const [timeline, setTimeline] = useState<CustomerTimelineEntry[] | null>(null);
  const [timelineVisible, setTimelineVisible] = useState(2);
  const [pageSize, setPageSize] = useState(50);
  const [bulkUpdates, setBulkUpdates] = useState<Array<{ field: BulkEditableField; value: string }>>([{ field: 'district', value: '' }]);
  const lastSelectedIndexRef = useRef<number | null>(null);
  const [missingPhotosOnly, setMissingPhotosOnly] = useState(false);
  const [suspiciousOnly, setSuspiciousOnly] = useState(false);
  const [compareA, setCompareA] = useState('');
  const [compareB, setCompareB] = useState('');
  const [showLastSummary, setShowLastSummary] = useState(false);
  const [reviewOnly, setReviewOnly] = useState(false);
  const [dupAccountOnly, setDupAccountOnly] = useState(false);
  const [dupCustomerOnly, setDupCustomerOnly] = useState(false);
  const [completeness, setCompleteness] = useState('');
  const [listening, setListening] = useState(false);
  const [voiceSearchHistory, setVoiceSearchHistory] = useState<VoiceSearchTranscript[]>([]);
  const [showVoiceSearchHistory, setShowVoiceSearchHistory] = useState(false);
  const voiceSearchHistoryRef = useRef<VoiceSearchTranscript[]>([]);
  const [dataSaver, setDataSaverState] = useState(isDataSaverOn());
  const [syncStatus, setSyncStatus] = useState('');
  const [resumeCheckpoint, setResumeCheckpoint] = useState<ResumableImport | null>(null);
  const [revealed, setRevealed] = useState<Set<string>>(new Set());
  const [selectedKeys, setSelectedKeys] = useState<Set<string>>(new Set());
  const [scannerOpen, setScannerOpen] = useState(false);
  const [scannedCode, setScannedCode] = useState<string | null>(null);
  const videoRef = useRef<HTMLVideoElement>(null);
  const scannerControlsRef = useRef<{ stop: () => void } | null>(null);
  const barcodeFileRef = useRef<HTMLInputElement>(null);
  const backupFileRef = useRef<HTMLInputElement>(null);
  const timelineFileRef = useRef<HTMLInputElement>(null);
  const suppFileRef = useRef<HTMLInputElement>(null);
  const genericFileRef = useRef<HTMLInputElement>(null);
  const [genericPending, setGenericPending] = useState<{ fileName: string; mappingText: string; rows: GenericCustomerRow[]; preview: string; viaAi: boolean } | null>(null);
  const [aiSummary, setAiSummary] = useState('');
  const [aiSummaryBusy, setAiSummaryBusy] = useState(false);
  const readingsFileRef = useRef<HTMLInputElement>(null);
  const [noMobile, setNoMobile] = useState(false);
  const [showArchived, setShowArchived] = useState(false);
  const [fieldMode, setFieldMode] = useState(false);
  const [fieldNote, setFieldNote] = useState('');
  const [columnOrder, setColumnOrder] = useState<CustomerColumnId[]>(() => {
    try {
      const raw = JSON.parse(localStorage.getItem(`wfm_customer_columns_${templateTabId}`) || 'null');
      const ids = CUSTOMER_COLUMNS.map((c) => c.id) as CustomerColumnId[];
      const order = Array.isArray(raw?.order) ? raw.order.filter((id: string) => ids.includes(id as CustomerColumnId)) : [];
      return [...order, ...ids.filter((id) => !order.includes(id))];
    } catch { return CUSTOMER_COLUMNS.map((c) => c.id); }
  });
  const [hiddenColumns, setHiddenColumns] = useState<CustomerColumnId[]>(() => {
    try {
      const raw = JSON.parse(localStorage.getItem(`wfm_customer_columns_${templateTabId}`) || 'null');
      return Array.isArray(raw?.hidden) ? raw.hidden : [];
    } catch { return []; }
  });
  const [sortState, setSortState] = useState<{ id: CustomerColumnId; dir: 1 | -1 } | null>(() => {
    try {
      const raw = JSON.parse(localStorage.getItem(`wfm_customer_columns_${templateTabId}`) || 'null');
      return raw?.sort?.id ? raw.sort : null;
    } catch { return null; }
  });
  const [favoriteFilters, setFavoriteFilters] = useState<Array<{ name: string; snapshot: CustomerFilterSnapshot }>>(() => {
    try { return JSON.parse(localStorage.getItem(`wfm_customer_favorite_filters_${templateTabId}`) || '[]'); }
    catch { return []; }
  });
  useEffect(() => {
    try {
      localStorage.setItem(`wfm_customer_columns_${templateTabId}`,
        JSON.stringify({ order: columnOrder, hidden: hiddenColumns, sort: sortState }));
    } catch { /* storage full/blocked: table still works unsaved */ }
  }, [columnOrder, hiddenColumns, sortState, templateTabId]);
  useEffect(() => {
    try {
      localStorage.setItem(`wfm_customer_favorite_filters_${templateTabId}`, JSON.stringify(favoriteFilters));
    } catch { /* ignore */ }
  }, [favoriteFilters, templateTabId]);

  useEffect(() => {
    let alive = true;
    const syncHistory = async () => {
      const local = await loadLocalVoiceSearchHistory();
      if (!alive) return;
      const mergedLocal = mergeVoiceSearchHistories(voiceSearchHistoryRef.current, local);
      voiceSearchHistoryRef.current = mergedLocal;
      setVoiceSearchHistory(mergedLocal);
      const outcome = await syncVoiceSearchHistory(mergedLocal).catch(() => ({
        synced: false,
        history: mergedLocal,
      }));
      if (!alive || !outcome.synced) return;
      const latest = mergeVoiceSearchHistories(voiceSearchHistoryRef.current, outcome.history);
      voiceSearchHistoryRef.current = latest;
      setVoiceSearchHistory(latest);
      void saveLocalVoiceSearchHistory(latest);
    };
    void syncHistory();
    window.addEventListener('online', syncHistory);
    return () => {
      alive = false;
      window.removeEventListener('online', syncHistory);
    };
  }, []);

  useEffect(() => {
    let alive = true;
    CustomerImportCheckpoint.load().then((cp) => {
      if (alive && cp) setResumeCheckpoint(cp);
    });
    loadIdbValueResult<CustomerInfoState>(storageKey).then((result: any) => {
      const saved = result.value;
      if (!result.ok) {
        // Load failed: keep the loading state (persist is unreachable)
        // instead of showing an empty template whose next save would
        // overwrite the stored customer data.
        if (alive) {
          onNotify?.('error', tr('تعذّرت قراءة بيانات العملاء المحفوظة محليًا، فلم يُكتب فوقها حتى لا تضيع. أعد فتح القالب أو أعد تشغيل البرنامج.', 'Could not read locally saved customer data. It was left untouched to prevent data loss. Reopen the template or restart the app.'));
        }
        return;
      }
      if (alive && saved && Array.isArray(saved.records)) {
        // Already-stored swapped coords (map showed another country)
        // are repaired once; manual confirmed coords untouched.
        const { records: repairedRecords, repaired } = repairSwappedCustomerCoords(saved.records);
        const repairedState = repaired ? { ...saved, records: repairedRecords } : saved;
        // Persons always show the newest file by in-file Execution
        // Date — never stuck on an older upload.
        const { state: next, applied: latestApplied } = ensureLatestFileApplied(repairedState);
        if (latestApplied) {
          setCoordSummary(tr(`بيانات الأشخاص محدّثة من أحدث ملف (تاريخ التنفيذ ${next.executionDate}) — لا تثبت على ملف قديم.`, `Customer records are shown from the newest file (execution date ${next.executionDate}), never an older file.`));
        }
        if (repaired || latestApplied) {
          void saveIdbValue(storageKey, next);
          setCoordSummary(tr(`تم تصحيح ${repaired.toLocaleString('en-US')} إحداثيًا كان مقروءًا بالعكس (خارج السعودية) وإرجاعه داخل السعودية. الإحداثيات اليدوية لم تُمس.`, `Corrected ${repaired.toLocaleString('en-US')} reversed coordinates that fell outside Saudi Arabia. Manual coordinates were left untouched.`));
        }
        setState(next);
        void syncCustomers(next.records);
      }
      if (alive) setLoaded(true);
    });
    return () => { alive = false; };
  }, [storageKey]);

  const syncMetaKey = `${storageKey}_sync_meta`;
  const syncCustomers = async (records: CustomerRecord[]) => {
    try {
      const meta = await loadIdbValue<{ version: number; hashes: Record<string, string> }>(syncMetaKey);
      const includePhotos = !isDataSaverOn();
      const diff = diffSyncRecords(records as any, meta?.hashes ?? {}, includePhotos);
      if (!diff.changed.length && !diff.deletedKeys.length && meta) return;
      const outcome = await postJsonToBackendEndpoints('/api/customer-sync/diff', {
        knownVersion: meta?.version ?? 0,
        changed: diff.changed,
        deletedKeys: diff.deletedKeys,
      }, { timeoutMs: 20_000 });
      if (!outcome.ok || !outcome.data?.ok) {
        setSyncStatus(tr('المزامنة مؤجلة — ستتم عند عودة الاتصال/اعتماد الجهاز.', 'Sync is deferred until the connection returns or the device is approved.'));
        return;
      }
      await saveIdbValue(syncMetaKey, { version: outcome.data.version, hashes: diff.hashes });
      setSyncStatus(tr(`تمت مزامنة التغييرات فقط (${diff.changed.length} سجل)${includePhotos ? '' : ' — الصور مؤجلة لوضع توفير البيانات'}.`, `Only changes were synced (${diff.changed.length} records)${includePhotos ? '' : ' — photos deferred in data saver mode'}.`));
      const incoming = (outcome.data.incoming ?? []) as unknown as CustomerRecord[];
      const incomingDeleted = (outcome.data.deletedKeys ?? []) as string[];
      if (incoming.length || incomingDeleted.length) {
        setState((prev) => {
          const merged = mergeSyncedCustomerRecords(prev.records as any, incoming as any, incomingDeleted) as unknown as CustomerRecord[];
          const next = { ...prev, records: merged };
          void saveIdbValue(storageKey, next);
          return next;
        });
      }
    } catch {
      setSyncStatus(tr('المزامنة مؤجلة — ستتم عند عودة الاتصال.', 'Sync is deferred until the connection returns.'));
    }
  };

  const persist = async (next: CustomerInfoState) => {
    setState(next);
    await saveIdbValue(storageKey, next);
    void syncCustomers(next.records);
  };
  const withAudit = (next: CustomerInfoState, what: string): CustomerInfoState => ({
    ...next,
    auditLog: [{ at: getDashboardClockNow().toISOString(), who: 'يوسف أحمد', what }, ...(next.auditLog ?? state.auditLog ?? [])].slice(0, 200),
  });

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
    if (missingPhotosOnly) {
      const keys = new Set(missingPhotoRecords(state.records).map((r) => r.key));
      list = list.filter((r) => keys.has(r.key));
    }
    if (reviewOnly) list = list.filter((r) => !r.meterId || !r.accountId);
    if (dupAccountOnly) {
      const keys = new Set(alerts.duplicateAccounts.flatMap((g) => g.records.map((r) => r.key)));
      list = list.filter((r) => keys.has(r.key));
    }
    if (dupCustomerOnly) {
      const keys = new Set(duplicateCustomerGroups(state.records).flatMap((g) => g.records.map((r) => r.key)));
      list = list.filter((r) => keys.has(r.key));
    }
    if (noMobile) list = customersWithoutMobile(list);
    // Canceled/Closed archived: hidden by default unless explicitly
    // shown or that exact status filter is chosen.
    if (!showArchived && !['Canceled', 'Closed'].includes(waterStatus) && !['Canceled', 'Closed'].includes(sewerStatus)) {
      list = list.filter((r) => !isArchivedCustomer(r));
    }
    if (completeness === 'complete') list = list.filter(isCustomerDataComplete);
    if (completeness === 'incomplete') list = list.filter((r) => !isCustomerDataComplete(r));
    if (suspiciousOnly) {
      const keys = new Set(suspiciousCoordinateRecords(state.records).map((r) => r.key));
      list = list.filter((r) => keys.has(r.key));
    }
    return list;
  }, [state.records, query, district, branch, waterStatus, meterStatus, sewerStatus, smart, customerClass, premiseType, noMeter, staleRead, missingPhotosOnly, suspiciousOnly, reviewOnly, dupAccountOnly, dupCustomerOnly, completeness, noMobile, showArchived, alerts]);
  const sortedFiltered = useMemo(() => {
    if (!sortState) return filtered;
    const value = (r: CustomerRecord): string | number => {
      switch (sortState.id) {
        case 'account': return r.accountId; case 'customer': return r.customerName;
        case 'districtStreet': return `${r.district} ${r.street}`; case 'meter': return r.meterId;
        case 'replaced': return r.replacedMeters?.length ?? 0; case 'meterStatus': return r.meterStatus;
        case 'water': return r.waterSaStatus; case 'sewer': return r.sewerSaStatus;
        case 'lastRead': return r.lastMeterReadDate; case 'balance': return r.currentBalance ?? -Infinity;
        case 'nationalId': return r.nationalId ?? ''; case 'mobile': return r.mobile ?? '';
        case 'birth': return r.birthDate ?? '';
        case 'photos': return [r.photos.meter, r.photos.panel, r.photos.location].filter(Boolean).length;
        default: return '';
      }
    };
    return [...filtered].sort((a, b) => {
      const va = value(a); const vb = value(b);
      const cmp = typeof va === 'number' && typeof vb === 'number'
        ? va - vb : String(va).localeCompare(String(vb), 'ar', { numeric: true });
      return cmp * sortState.dir;
    });
  }, [filtered, sortState]);
  const pageRecords = sortedFiltered.slice(page * pageSize, (page + 1) * pageSize);
  const branches = useMemo(() => [...new Set(state.records.map((r) => r.branch).filter(Boolean))].sort((a, b) => a.localeCompare(b, 'ar')), [state.records]);
  const districts = useMemo(
    () => Object.keys(indicators.byDistrict).sort((a, b) => a.localeCompare(b, 'ar')),
    [indicators]
  );

  const clearCheckpoint = () => { setResumeCheckpoint(null); void new CustomerImportCheckpoint().clear(); };

  const finishMultiImport = async (
    snapshots: ParsedCustomerFile[],
    totalFiles: number,
    failures: Array<{ name: string; error: string }> = [],
  ) => {
    // Timeline diffs chunked with yields: never freeze the UI.
    const sorted = [...snapshots].sort((a, b) =>
      (parseLooseDate(a.executionDate || '') ?? 0) - (parseLooseDate(b.executionDate || '') ?? 0) || a.label.localeCompare(b.label));
    await new Promise((r) => setTimeout(r, 0));
    const entries: CustomerTimelineEntry[] = buildCustomerTimeline(sorted);
    setTimeline(entries);
    setTimelineVisible(2);
    const newest = sorted.at(-1)!;
    const diff = diffCustomerRecords(state.records, newest.records);
    setPending({ records: newest.records, headers: newest.headers, executionDate: newest.executionDate, sourceName: newest.label, diff });
    if (!failures.length) {
      clearCheckpoint();
      onNotify?.('success', tr(`تم تحليل ${totalFiles} ملفات وبناء التقرير الزمني — راجع مقارنة أحدث ملف (${newest.label}) للاعتماد.`, `Analyzed ${totalFiles} files and built the timeline. Review the newest file (${newest.label}) comparison before approving.`));
      finishBackgroundJob('customer-excel-import', tr(`تم تحليل ${totalFiles} ملفات وبناء التقرير الزمني.`, `Analyzed ${totalFiles} files and built the timeline.`));
    } else {
      // Partial success proceeds; failed files stay in the checkpoint
      // so «نكمل» retries only them, named with the reason.
      onNotify?.('error', tr(`تم تحليل ${snapshots.length} من ${totalFiles} ملفات وبناء التقرير الزمني، وتعذرت قراءة ${failures.length} ملفات أخرى.`, `Analyzed ${snapshots.length} of ${totalFiles} files and could not read ${failures.length} other file(s).`));
      finishBackgroundJob('customer-excel-import', tr(`تعذرت قراءة ${failures.length} ملفات.`, `Could not read ${failures.length} file(s).`), true);
      const cp = await CustomerImportCheckpoint.load();
      if (cp) setResumeCheckpoint(cp);
    }
  };

  const runCustomerFiles = async (
    allFiles: File[],
    alreadyDone: Map<number, ParsedCustomerFile> = new Map(),
  ) => {
    setBusy(true);
    const total = allFiles.length;
    startBackgroundJob('customer-excel-import', tr('استيراد ملفات Excel العملاء', 'Import customer Excel files'), total);
    setBackgroundJobCancel('customer-excel-import', () => cancelExcelImport());
    updateBackgroundJob('customer-excel-import', alreadyDone.size, alreadyDone.size ? tr(`استكمال من ${alreadyDone.size} من ${total} — المنجز لا يُعاد`, `Resuming ${alreadyDone.size} of ${total}; completed files will not be repeated`) : undefined);
    const checkpoint = new CustomerImportCheckpoint();
    try {
      // Per-file checkpoint: source files stored once, each finished
      // file under its own key. Resume never re-parses finished work.
      await checkpoint.begin(allFiles, alreadyDone);
      const remaining = allFiles
        .map((file, index) => ({ index, file }))
        .filter(({ index }) => !alreadyDone.has(index));
      let parsedCount = 0;
      const outcome = await parseCustomerFilesFast(
        remaining,
        async (doneCount, _t, snapshot, index) => {
          parsedCount = doneCount;
          updateBackgroundJob('customer-excel-import', alreadyDone.size + doneCount, snapshot.label);
          await checkpoint.markDone(index, snapshot);
        },
        (name) => updateBackgroundJob(
          'customer-excel-import',
          alreadyDone.size + parsedCount,
          tr(`بنحاول قراءة «${name}» بطريقة بديلة…`, `Trying another method to read “${name}”…`),
        ),
      );
      const allSnapshots = [...alreadyDone.values(), ...outcome.snapshots.map((s) => s.snapshot)];
      if (!allSnapshots.length) {
        throw new Error(tr('تعذّرت قراءة الملفات؛ تحقق من صيغة الملفات وحاول مرة أخرى.', 'Could not read the files. Check their format and try again.'));
      }
      await finishMultiImport(allSnapshots, total, outcome.failures);
      if (!outcome.failures.length) await checkpoint.clear();
    } catch (e) {
      if (e instanceof ExcelImportCancelled) {
        onNotify?.('info', tr('أُوقفت عملية الاستيراد — نقطة الاستكمال محفوظة، افتح القالب وستجد «نكمل؟».', 'Import was stopped. A resume point was saved; reopen the template to continue.'));
        finishBackgroundJob('customer-excel-import', tr('أُوقفت العملية — الاستكمال محفوظ.', 'Operation stopped; progress saved for resuming.'), true);
        const cp = await CustomerImportCheckpoint.load();
        if (cp) setResumeCheckpoint(cp);
      } else {
        onNotify?.('error', tr('تعذّرت قراءة الملفات؛ تحقق من صيغة الملفات وحاول مرة أخرى.', 'Could not read the files. Check their format and try again.'));
        finishBackgroundJob('customer-excel-import', tr('تعذّرت قراءة الملفات.', 'Could not read the files.'), true);
        const cp = await CustomerImportCheckpoint.load();
        if (cp) setResumeCheckpoint(cp);
      }
    } finally {
      setBackgroundJobCancel('customer-excel-import', null);
      setBusy(false);
    }
  };

  const handleUpload = async (file: File) => {
    setBusy(true);
    startBackgroundJob('customer-excel-import', tr('استيراد ملف Excel العملاء', 'Import customer Excel file'), 1);
    setBackgroundJobCancel('customer-excel-import', () => cancelExcelImport());
    try {
      const outcome = await parseCustomerFilesFast(
        [file],
        () => updateBackgroundJob('customer-excel-import', 1, file.name),
        (name) => updateBackgroundJob('customer-excel-import', 0, tr(`بنحاول قراءة «${name}» بطريقة بديلة…`, `Trying another method to read “${name}”…`)),
      );
      if (!outcome.snapshots.length) {
        throw new Error(tr('تعذّرت قراءة الملف؛ تحقق من صيغته وحاول مرة أخرى.', 'Could not read the file. Check its format and try again.'));
      }
      const parsed = outcome.snapshots[0].snapshot;
      const diff = diffCustomerRecords(state.records, parsed.records);
      setPending({ records: parsed.records, headers: parsed.headers, executionDate: parsed.executionDate, sourceName: file.name, diff });
      finishBackgroundJob('customer-excel-import', tr(`تم تحليل ${file.name}.`, `Analyzed ${file.name}.`));
    } catch (e) {
      if (!(e instanceof ExcelImportCancelled)) onNotify?.('error', tr('تعذّرت قراءة الملف؛ تحقق من صيغته وحاول مرة أخرى.', 'Could not read the file. Check its format and try again.'));
      finishBackgroundJob('customer-excel-import', e instanceof ExcelImportCancelled ? tr('أُوقفت العملية.', 'Operation stopped.') : tr('تعذّرت قراءة الملف.', 'Could not read the file.'), true);
    } finally {
      setBackgroundJobCancel('customer-excel-import', null);
      setBusy(false);
    }
  };

  const handleCoordUpload = async (file: File) => {
    setBusy(true);
    try {
      let rows: unknown[][];
      if (/\.csv$/i.test(file.name)) {
        const text = await file.text();
        rows = text.split(/\r?\n/).map((line) => line.split(',').map((c) => c.replace(/^"|"$/g, '')));
      } else {
        rows = (await readWorkbookSheetsFast(file))[0]?.rows ?? [];
      }
      const parsed = parseCoordinateRows(rows);
      const { records: nextRecords, summary } = applyCoordinateImport(state.records, parsed.coords, parsed.invalid);
      await persist({ ...state, records: nextRecords });
      setCoordSummary(
        tr(
          `استيراد الإحداثيات: إجمالي ${summary.total} · طُبّق على ${summary.matched} عداد · غير موجود في العملاء ${summary.notInCustomers} · مكرر ${summary.duplicates} · إحداثي غير صالح ${summary.invalid}` +
          (summary.corrected ? ` · صُحّح ${summary.corrected} إحداثيًا مقروءًا بالعكس وأُرجع داخل السعودية` : '') +
          (summary.conflicts.length ? ` · تعارض مع تعديل يدوي سابق (لم يُكتب فوقه): ${summary.conflicts.length} — ${summary.conflicts.slice(0, 5).map((c) => c.meterId).join('، ')}` : ''),
          `Coordinate import: ${summary.total} total · applied to ${summary.matched} meters · ${summary.notInCustomers} not in customer records · ${summary.duplicates} duplicates · ${summary.invalid} invalid coordinates` +
          (summary.corrected ? ` · corrected ${summary.corrected} reversed coordinates and restored them to Saudi Arabia` : '') +
          (summary.conflicts.length ? ` · ${summary.conflicts.length} conflicts with prior manual edits (not overwritten): ${summary.conflicts.slice(0, 5).map((c) => c.meterId).join(', ')}` : '')
        )
      );
      onNotify?.('success', tr('تم استيراد الإحداثيات ومطابقتها برقم العداد.', 'Coordinates imported and matched by meter number.'));
    } catch (e) {
      onNotify?.('error', tr('تعذّر استيراد الإحداثيات؛ تحقق من ملف الإحداثيات وحاول مرة أخرى.', 'Could not import coordinates. Check the coordinate file and try again.'));
    } finally { setBusy(false); }
  };

  const readWorkbookRows = async (file: File): Promise<unknown[][]> =>
    (await readWorkbookSheetsFast(file))[0]?.rows ?? [];

  /**
   * Main upload accepts many files at once (Youssef 2026-12-18): one
   * file keeps the smart-diff approval flow; several files also build
   * the timeline report from the same selection, and the newest file
   * (by execution date) becomes the pending diff to approve. Parsing
   * runs in parallel Web Workers — the UI never freezes.
   */
  const handleUploadFiles = async (files: FileList) => {
    const list = Array.from(files);
    if (list.length === 1) { await handleUpload(list[0]); return; }
    await runCustomerFiles(list);
  };

  const handleTimelineUpload = async (files: FileList) => {
    const list = Array.from(files);
    if (list.length < 2) { onNotify?.('error', tr('اختر ملفين على الأقل لبناء التقرير الزمني.', 'Select at least two files to build the timeline report.')); return; }
    await runCustomerFiles(list);
  };

  const handleSupplementaryUpload = async (file: File) => {
    setBusy(true);
    startBackgroundJob('customer-supplementary-import', tr('استيراد الملف التكميلي', 'Import supplementary file'), 1);
    setBackgroundJobCancel('customer-supplementary-import', () => cancelExcelImport());
    try {
      const outcome = await applySupplementaryFileFast(file, state.records);
      if (outcome.total === 0) throw new Error(tr('لم أجد بيانات تكميلية مطابقة في أي ورقة.', 'No matching supplementary data found in any sheet.'));
      await persist({ ...state, records: outcome.records });
      setCoordSummary(tr(
        `الملف التكميلي: إجمالي ${outcome.total} · مطابق ${outcome.matched} (منها بالاسم ${outcome.matchedByName}) · كُمّل نقص في ${outcome.filled} سجلًا · غير موجود في العملاء ${outcome.notInCustomers} · تعارضات للمراجعة (لم تُكتب فوق الموجود) ${outcome.conflicts}` +
        (outcome.ambiguousNames.length ? ` · أسماء متشابهة لم تُطبق وتحتاج تأكيدك: ${outcome.ambiguousNames.slice(0, 8).map((x) => `${x.name} (${x.candidates})`).join('، ')}` : '') + '.',
        `Supplementary file: ${outcome.total} total · ${outcome.matched} matched (${outcome.matchedByName} by name) · missing data filled in ${outcome.filled} records · ${outcome.notInCustomers} not in customer records · ${outcome.conflicts} conflicts for review (existing values not overwritten)` +
        (outcome.ambiguousNames.length ? ` · Similar names not applied; confirmation needed: ${outcome.ambiguousNames.slice(0, 8).map((x) => `${x.name} (${x.candidates})`).join(', ')}` : '') + '.'
      ));
      onNotify?.('success', tr('تم تكميل البيانات الناقصة فقط دون الكتابة فوق الموجود.', 'Only missing data was filled; existing values were not overwritten.'));
      finishBackgroundJob('customer-supplementary-import', tr('تم استيراد الملف التكميلي.', 'Supplementary file imported.'));
    } catch (e) {
      if (!(e instanceof ExcelImportCancelled)) onNotify?.('error', tr('تعذّر استيراد الملف التكميلي؛ تحقق من صيغته وحاول مرة أخرى.', 'Could not import the supplementary file. Check its format and try again.'));
      finishBackgroundJob('customer-supplementary-import', e instanceof ExcelImportCancelled ? tr('أُوقفت العملية.', 'Operation stopped.') : tr('تعذّر الاستيراد.', 'Import failed.'), true);
    } finally {
      setBackgroundJobCancel('customer-supplementary-import', null);
      setBusy(false);
    }
  };

  /**
   * أي Excel بأي تصميم (يوسف 2026-12-18 16:57): اكتشاف محلي للأعمدة
   * (عناوين عربي/إنجليزي أو شكل القيم)، وإن عجز فالذكاء بالمفاتيح
   * يقترح المطابقة وتُتحقق محليًا. معاينة ثم تأكيد قبل التطبيق على
   * الموجود — الصور واليدوي لا يُكتب فوقهما.
   */
  const handleGenericUpload = async (file: File) => {
    setBusy(true);
    try {
      const sheets = await readWorkbookSheetsFast(file);
      let best: { mapping: GenericMapping; rows: GenericCustomerRow[] } | null = null;
      for (const sheet of sheets) {
        const mapping = detectGenericCustomerMapping(sheet.rows);
        if (!mapping) continue;
        const parsed = parseGenericCustomerRows(sheet.rows, mapping);
        if (!best || parsed.rows.length > best.rows.length) best = { mapping, rows: parsed.rows };
      }
      let viaAi = false;
      if (!best || Object.keys(best.mapping.columns).length < 2) {
        const rows = sheets[0]?.rows ?? [];
        let headerRow = 0; let widest = -1;
        rows.slice(0, 10).forEach((r, i) => { const n = (r || []).filter((c) => String(c ?? '').trim()).length; if (n > widest) { widest = n; headerRow = i; } });
        const headers = (rows[headerRow] || []).map((c) => String(c ?? ''));
        const samples = rows.slice(headerRow + 1, headerRow + 6).map((r) => (r || []).map((c) => String(c ?? '')));
        const aiCols = await aiMapColumnsClient(headers, samples);
        if (aiCols) {
          const mapping: GenericMapping = { headerRow, columns: aiCols as GenericMapping['columns'], headers, source: {} };
          best = { mapping, rows: parseGenericCustomerRows(rows, mapping).rows };
          viaAi = true;
        }
      }
      if (!best || best.rows.length === 0) throw new Error(tr('لم أتعرف على بيانات عملاء/عدادات في هذا الملف لا محليًا ولا بالذكاء. تأكد أن فيه حسابًا أو عدادًا أو اسمًا.', 'No customer or meter data could be recognized in this file. Make sure it contains an account number, meter number, or name.'));
      const dry = applyGenericCustomerImport(state.records, best.rows);
      const sm = dry.summary;
      const mappingText = customerMappingText(best.mapping, GENERIC_FIELD_LABELS_AR, language);
      setGenericPending({
        fileName: file.name, mappingText, rows: best.rows, viaAi,
        preview: customerImportPreviewText(sm, sm.ambiguousNames, language),
      });
    } catch (e) {
      onNotify?.('error', tr('تعذّر مطابقة أعمدة الملف أو قراءة بياناته؛ تحقق من وجود حساب أو عداد أو اسم.', 'Could not match the file columns or read its data. Make sure it contains an account number, meter number, or name.'));
    } finally { setBusy(false); }
  };

  const confirmGenericImport = async () => {
    if (!genericPending) return;
    const applied = applyGenericCustomerImport(state.records, genericPending.rows);
    await persist(withAudit({ ...state, records: applied.records, undoState: state }, `استيراد أي Excel «${genericPending.fileName}»${genericPending.viaAi ? ' (مطابقة أعمدة بالذكاء)' : ''}: مطابق ${applied.summary.matched} · جديد ${applied.summary.added} · محدّث ${applied.summary.updated}`));
    setCoordSummary(tr(`تم تطبيق «${genericPending.fileName}» على الموجود: ${genericPending.preview}. الصور والتعديلات اليدوية لم تُمس.`, `Applied “${genericPending.fileName}” to existing records: ${genericPending.preview}. Photos and manual edits were left untouched.`));
    setGenericPending(null);
    onNotify?.('success', tr('تم تطبيق الملف على بيانات العملاء الموجودة.', 'File applied to the existing customer records.'));
  };

  /** ملخص مظبوط بالذكاء من المؤشرات الحالية (يوسف 16:58). */
  const runAiSummary = async () => {
    setAiSummaryBusy(true);
    try {
      const stats = {
        executionDate: state.executionDate, total: state.records.length,
        waterActive: indicators.waterActive, sewerActive: indicators.sewerActive,
        metersOn: indicators.metersOn, metersOff: indicators.metersOff,
        noMeterId: indicators.noMeterId, duplicateMeters: indicators.duplicateMeterIds,
        duplicateAccounts: indicators.duplicateAccountIds,
        complete: state.records.filter(isCustomerDataComplete).length,
        incomplete: state.records.filter((r) => !isCustomerDataComplete(r)).length,
        staleReads30: alerts.staleRead30.length,
        byDistrict: indicators.byDistrict,
      };
      const { summary } = await aiSummarizeClient('ملخص بيانات العملاء والعدادات', stats);
      if (summary) setAiSummary(summary);
      else onNotify?.('error', tr('تعذر إنشاء ملخص الذكاء الاصطناعي؛ يمكنك استخدام الملخص المحلي في «ملخص آخر رفع».', 'The AI summary is unavailable. You can use the local summary under “Last upload summary”.'));
    } finally { setAiSummaryBusy(false); }
  };

  const handleReadingsUpload = async (file: File) => {
    setBusy(true);
    try {
      let rows: unknown[][];
      if (/\.csv$/i.test(file.name)) {
        rows = (await file.text()).split(/\r?\n/).map((l) => l.split(',').map((c) => c.replace(/^"|"$/g, '')));
      } else {
        rows = await readWorkbookRows(file);
      }
      const parsed = parseReadingRows(rows);
      const applied = applyReadingsImport(state.records, state.readings ?? {}, parsed.readings, parsed.invalid);
      await persist({ ...state, readings: applied.readings });
      const sm = applied.summary;
      setCoordSummary(
        tr(
          `ملف القراءات: إجمالي ${sm.total} قراءة · عدادات مطابقة ${sm.matchedMeters} (استهلك ${sm.consumed}، ما استهلكش ${sm.notConsumed}) · عدادات غير موجودة ${sm.unmatchedMeters} (لم تُنشأ سجلات — الإضافة من Customer Info وGIZA فقط) · غير صالح ${sm.invalid} · شذوذ/رجوع ${sm.anomalies}.`,
          `Readings file: ${sm.total} total · ${sm.matchedMeters} meters matched (${sm.consumed} consumed, ${sm.notConsumed} with no consumption) · ${sm.unmatchedMeters} unmatched meters (no records created; add them from Customer Info and GIZA) · ${sm.invalid} invalid · ${sm.anomalies} anomalies/rollbacks.`
        )
      );
      onNotify?.('success', tr('تم تطبيق القراءات على العدادات الموجودة فقط.', 'Readings were applied to existing meters only.'));
    } catch (e) {
      onNotify?.('error', tr('تعذّر استيراد القراءات؛ تحقق من ملف القراءات وحاول مرة أخرى.', 'Could not import readings. Check the readings file and try again.'));
    } finally { setBusy(false); }
  };

  const stopScanner = () => {
    scannerControlsRef.current?.stop();
    scannerControlsRef.current = null;
    setScannerOpen(false);
  };

  const startScanner = async () => {
    setScannedCode(null);
    setScannerOpen(true);
    try {
      const reader = await createBarcodeOnlyReader();
      // Wait a tick for the video element to mount.
      await new Promise((r) => setTimeout(r, 60));
      if (!videoRef.current) return;
      scannerControlsRef.current = await reader.decodeFromVideoDevice(undefined, videoRef.current, (result: any) => {
        if (result) {
          setScannedCode(result.getText());
          scannerControlsRef.current?.stop();
        }
      });
    } catch {
      onNotify?.('error', tr('تعذّر فتح الكاميرا — جرّب رفع صورة العداد بدلًا من ذلك.', 'Could not open the camera. Try uploading a meter photo instead.'));
    }
  };

  const decodeBarcodeImage = async (file: File) => {
    setBusy(true);
    try {
      // Multi-attempt local decode (rotations/crops/contrast), then the
      // numeric file name as fallback — no API key anywhere.
      const code = (await decodeMeterBarcode(file).catch(() => null)) || (await readMeterNumberByOcr(file).catch(() => '')) || meterNumberFromFileName(file.name);
      if (code) { setScannedCode(code); setScannerOpen(true); return; }
      onNotify?.('error', tr('لم أستطع قراءة باركود من الصورة — قرّب الكاميرا من الباركود المطبوع على العداد أو اكتب الرقم يدويًا.', 'Could not read a barcode from the image. Point the camera at the meter barcode or enter the number manually.'));
    } finally { setBusy(false); }
  };

  const voiceSearch = () => {
    const SR = (window as any).SpeechRecognition || (window as any).webkitSpeechRecognition;
    if (!SR) {
      onNotify?.('info', tr('البحث الصوتي غير مدعوم في هذا المتصفح/الجهاز — يعمل في Chrome وEdge دون أي مفتاح API.', 'Voice search is not supported by this browser/device. It works in Chrome and Edge without an API key.'));
      return;
    }
    const rec = new SR();
    rec.lang = 'ar-SA';
    rec.interimResults = false;
    setListening(true);
    rec.onresult = (e: any) => {
      const text = e.results?.[0]?.[0]?.transcript || '';
      const transcript = text.trim();
      if (!transcript) return;
      setQuery(transcript);
      setPage(0);
      const nextHistory = appendVoiceSearchTranscript(voiceSearchHistoryRef.current, transcript);
      voiceSearchHistoryRef.current = nextHistory;
      setVoiceSearchHistory(nextHistory);
      void saveLocalVoiceSearchHistory(nextHistory);
      void syncVoiceSearchHistory(nextHistory).then(async (outcome) => {
        if (!outcome.synced) return;
        const merged = mergeVoiceSearchHistories(voiceSearchHistoryRef.current, outcome.history);
        voiceSearchHistoryRef.current = merged;
        setVoiceSearchHistory(merged);
        await saveLocalVoiceSearchHistory(merged);
      }).catch(() => undefined);
    };
    rec.onend = () => setListening(false);
    rec.onerror = () => setListening(false);
    rec.start();
  };

  /** Export meters stopped/no readings for months, from the current
   *  file or any pending uploaded file (reference = its Execution Date). */
  const exportStoppedReadings = async (
    records: CustomerRecord[] = state.records,
    referenceDate: string | null = state.executionDate,
      sourceLabel = state.sourceName || tr('الملف الحالي', 'Current file')
  ) => {
    const stopped = stoppedReadingMeters(records, referenceDate);
    if (stopped.length === 0) {
      onNotify?.('info', tr('لا عدادات واقفة عن القراءة منذ 90 يومًا فأكثر في هذا الملف.', 'No meters in this file have gone 90 days or more without a reading.'));
      return;
    }
    setBusy(true);
    try {
      const ExcelJS = (await import('exceljs')).default;
      const wb = new ExcelJS.Workbook();
      const ws = wb.addWorksheet(tr('عدادات واقفة عن القراءة', 'Meters without recent readings'));
      ws.addRow([tr('رقم العداد', 'Meter number'), tr('رقم الحساب', 'Account number'), tr('العميل', 'Customer'), tr('الحي', 'District'), tr('الشارع', 'Street'), tr('الجوال', 'Mobile'), tr('حالة العداد', 'Meter status'), tr('ذكي', 'Smart'), tr('حالة المياه', 'Water status'), tr('آخر قراءة', 'Last reading'), tr('تاريخ آخر قراءة', 'Last reading date'), tr('مدة التوقف (يوم)', 'Days stopped'), tr('مدة التوقف (شهر)', 'Months stopped'), tr('سبب الوقوف', 'Reason stopped'), tr('متوسط الاستهلاك اليومي', 'Daily average consumption'), tr('تاريخ تنفيذ الملف', 'File execution date')]);
      ws.getRow(1).font = { bold: true };
      for (const item of stopped) {
        const r = item.record;
        ws.addRow([
          r.meterId, r.accountId, r.customerName, r.district, r.street, r.mobile || '',
          r.meterStatus, r.smartMeter, r.waterSaStatus, item.lastRead, item.lastReadDate,
          item.daysStopped ?? tr('غير معروف', 'Unknown'), item.monthsStopped ?? tr('غير معروف', 'Unknown'),
          item.reason, r.dailyAverage ?? '', referenceDate || '',
        ]);
      }
      ws.columns.forEach((c) => { c.width = 18; });
      const buf = await wb.xlsx.writeBuffer();
      const url = URL.createObjectURL(new Blob([buf], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' }));
      const a = document.createElement('a');
      a.href = url;
      a.download = `${tr('العدادات الواقفة عن القراءة', 'Meters without recent readings')} - ${referenceDate || new Date().toISOString().slice(0, 10)}.xlsx`;
      a.click();
      URL.revokeObjectURL(url);
      onNotify?.('success', tr(`تم تصدير ${stopped.length} عدادًا واقفًا عن القراءة من ${sourceLabel}.`, `Exported ${stopped.length} meters with stopped readings from ${sourceLabel}.`));
    } finally {
      setBusy(false);
    }
  };

  const exportFullBackup = () => {
    const url = URL.createObjectURL(new Blob([JSON.stringify({ kind: 'wfm-customer-info-backup', exportedAt: new Date().toISOString(), state }, null, 2)], { type: 'application/json' }));
    const a = document.createElement('a');
    a.href = url;
    a.download = `${tr('نسخة بيانات العملاء الكاملة', 'Full customer data backup')} - ${new Date().toISOString().slice(0, 10)}.json`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const importFullBackup = async (file: File) => {
    try {
      const parsed = JSON.parse(await file.text());
      if (parsed?.kind !== 'wfm-customer-info-backup' || !Array.isArray(parsed.state?.records)) {
        throw new Error(tr('الملف ليس نسخة بيانات عملاء كاملة صالحة.', 'This is not a valid full customer data backup.'));
      }
      await persist(withAudit({ ...parsed.state, undoState: { ...state, undoState: null } }, tr('استعادة نسخة بيانات العملاء الكاملة', 'Restore full customer data backup')));
      onNotify?.('success', tr('تمت استعادة نسخة بيانات العملاء الكاملة.', 'Full customer data backup restored.'));
    } catch (e) {
      onNotify?.('error', tr('تعذّرت استعادة النسخة الاحتياطية؛ تحقق من الملف وحاول مرة أخرى.', 'Could not restore the backup. Check the file and try again.'));
    }
  };

  const undoLastImport = async () => {
    if (!state.undoState) return;
    await persist(withAudit({ ...state.undoState, auditLog: state.auditLog }, tr('تراجع عن آخر استيراد', 'Undo last import')));
    onNotify?.('success', tr('تم التراجع عن آخر استيراد.', 'Undid the last import.'));
  };

  const printCustomerCard = (r: CustomerRecord) => {
    const w = window.open('', '_blank');
    if (!w) return;
    w.document.write(buildCustomerCardPrintHtml(r));
    w.document.close();
  };

  const printCustomerPdf = () => {
    const w = window.open('', '_blank');
    if (!w) return;
    w.document.write(buildCustomerTimelinePrintHtml(timeline, indicators));
    w.document.close();
  };

  const approveImport = async () => {
    if (!pending) return;
    // Newest-by-Execution-Date always wins: an older file must not
    // overwrite the persons shown from a newer one.
    if (compareExecutionDates(pending.executionDate, state.executionDate) < 0) {
      onNotify?.('error', tr(`هذا الملف أقدم (تاريخ التنفيذ ${pending.executionDate}) من المعروض حاليًا (${state.executionDate}) — لن يُكتب فوق الأشخاص؛ الأحدث يظهر دائمًا.`, `This file is older (execution date ${pending.executionDate}) than the current file (${state.executionDate}). It will not overwrite records; the newest file is always shown.`));
      setPending(null);
      return;
    }
    const counted = mergeCustomerImportCounted(state.records, pending.records, pending.executionDate);
    const summaryText = tr(
      `آخر رفع: ${pending.sourceName} (${pending.executionDate || 'بدون تاريخ تنفيذ'}) — جديد ${pending.diff.added.length}، اختفى ${pending.diff.removed.length}، انتقالات مياه ${pending.diff.waterTransitions.length}، صرف ${pending.diff.sewerTransitions.length}، عداد ${pending.diff.meterTransitions.length}، مستبدل ${pending.diff.meterReplaced.length}، قراءات توقفت ${pending.diff.readingStopped.length}، قفزات استهلاك ${pending.diff.dailyAverageSpikes.length}، أرقام حساب مكررة في الملف ${pending.diff.duplicateAccounts.length}. كُتب ${counted.changed} سجلًا متغيرًا وثبت ${counted.unchanged} دون إعادة كتابة.`,
      `Last upload: ${pending.sourceName} (${pending.executionDate || 'no execution date'}) — ${pending.diff.added.length} added, ${pending.diff.removed.length} removed, ${pending.diff.waterTransitions.length} water transitions, ${pending.diff.sewerTransitions.length} sewer transitions, ${pending.diff.meterTransitions.length} meter transitions, ${pending.diff.meterReplaced.length} replaced meters, ${pending.diff.readingStopped.length} stopped readings, ${pending.diff.dailyAverageSpikes.length} consumption spikes, ${pending.diff.duplicateAccounts.length} duplicate account numbers in file. ${counted.changed} changed records written; ${counted.unchanged} left untouched.`
    );
    await persist(withAudit({
      ...state,
      undoState: { ...state, undoState: null },
      records: counted.records,
      headers: pending.headers,
      importedAt: new Date().toISOString(),
      sourceName: pending.sourceName,
      executionDate: pending.executionDate,
      snapshots: sortSnapshotsByExecutionDate([
        ...(state.snapshots ?? []),
        { label: pending.sourceName, executionDate: pending.executionDate, importedAt: new Date().toISOString(), records: pending.records },
      ]).slice(-12),
      lastSummary: summaryText,
    }, tr(`اعتماد رفع ${pending.sourceName}`, `Approve upload ${pending.sourceName}`)));
    setPending(null);
    setPage(0);
    onNotify?.('success', tr(`تم اعتماد الرفع: تغيّر ${counted.changed} سجلًا وثبت ${counted.unchanged} دون إعادة كتابة. الصور والإحداثيات اليدوية محفوظة.`, `Upload approved: ${counted.changed} records changed and ${counted.unchanged} were left untouched. Photos and manually edited coordinates were preserved.`));
  };


  // Map naming (Youssef 2026-12-18 16:10): district/street names from
  // the map for the filtered points, shown as proposals for his
  // approval; manual district/street are never overwritten.
  const proposePlaceNames = async (targets: CustomerRecord[]) => {
    const withCoords = targets.filter((r) => r.coords);
    if (!withCoords.length) { onNotify?.('error', tr('لا إحداثيات في النتائج الحالية لتسميتها من الخريطة.', 'There are no coordinates in the current results to name from the map.')); return; }
    const missingNames = withCoords.filter(needsMapPlaceNames);
    if (!missingNames.length) { onNotify?.('success', tr('حقلا الحي والشارع مكتملان في النتائج الحالية بالفعل.', 'District and street are already filled for all current results.')); return; }
    setPlaceBusy(tr(`جارٍ ملء الحقول الناقصة من الخريطة… 0 من ${missingNames.length.toLocaleString('en-US')}`, `Filling missing fields from the map… 0 of ${missingNames.length.toLocaleString('en-US')}`));
    const proposals: PlaceProposal[] = [];
    let failed = 0;
    for (let i = 0; i < missingNames.length; i += 1) {
      const r = missingNames[i];
      const shown = repairCoords(r.coords)!;
      try {
        const proposal = placeProposalFor(r, await reverseGeocodePlace(shown.lat, shown.lng), true);
        if (proposal) proposals.push(proposal);
      } catch { failed += 1; }
      if (i % 5 === 4 || i === missingNames.length - 1) {
        setPlaceBusy(tr(`جارٍ ملء الحقول الناقصة من الخريطة… ${(i + 1).toLocaleString('en-US')} من ${missingNames.length.toLocaleString('en-US')}`, `Filling missing fields from the map… ${(i + 1).toLocaleString('en-US')} of ${missingNames.length.toLocaleString('en-US')}`));
      }
    }
    setPlaceBusy('');
    setPlaceProposals(proposals);
    setPlaceApproved(new Set(proposals.map((x) => x.key)));
    onNotify?.(proposals.length ? 'success' : 'error',
      proposals.length
        ? tr(`وصلت تسمية الخريطة لـ ${proposals.length.toLocaleString('en-US')} سجلًا — راجعها ووافق على اللي يعجبك قبل الحفظ.${failed ? ` تعذّر جلب ${failed.toLocaleString('en-US')} (اتصال/حد الخدمة المجانية).` : ''}`, `Map labels are ready for ${proposals.length.toLocaleString('en-US')} records — review and approve them before saving.${failed ? ` Could not fetch ${failed.toLocaleString('en-US')} (connection/free-service limit).` : ''}`)
        : tr(`الخريطة ما عندهاش تسمية مختلفة للنتائج الحالية.${failed ? ` تعذّر جلب ${failed.toLocaleString('en-US')} (اتصال/حد الخدمة المجانية).` : ''}`, `The map has no different labels for the current results.${failed ? ` Could not fetch ${failed.toLocaleString('en-US')} (connection/free-service limit).` : ''}`));
  };
  const applyApprovedPlaceNames = async () => {
    if (!placeProposals?.length) return;
    const { records, changed } = applyPlaceProposals(state.records, placeProposals, placeApproved);
    if (!changed) { onNotify?.('error', tr('ما اتغيّرش حاجة — اختر مقترحًا واحدًا على الأقل للموافقة.', 'Nothing changed. Approve at least one proposal.')); return; }
    await persist(withAudit({ ...state, records }, tr(`تسمية الحي/الشارع من الخريطة لـ ${changed} سجلًا بموافقة يوسف`, `Add map district/street labels to ${changed} records with approval`)));
    setPlaceProposals(null);
    onNotify?.('success', tr(`اتحفظت تسمية الخريطة في ${changed.toLocaleString('en-US')} سجلًا (الحي/الشارع) وبقت محمية من الكتابة فوقها عند رفع ملف جديد.`, `Map labels were saved to ${changed.toLocaleString('en-US')} records (district/street) and are protected from being overwritten by future uploads.`));
  };
  const updateRecord = async (next: CustomerRecord): Promise<boolean> => {
    // Account number must never repeat (Youssef 2026-12-18): manual
    // add/edit is blocked when another record already carries it.
    const conflict = findAccountConflict(state.records, next);
    if (conflict) {
      onNotify?.('error', tr(`رقم الحساب ${normalizeAccountId(next.accountId)} موجود أصلًا على سجل «${conflict.customerName || conflict.meterId || conflict.key}» — رقم الحساب لا يتكرر، عدّل الرقم أو ادمج السجلين من تنبيهات الحسابات المكررة.`, `Account ${normalizeAccountId(next.accountId)} already exists on “${conflict.customerName || conflict.meterId || conflict.key}”. Account numbers must be unique; edit the number or merge the records from the duplicate-account alerts.`));
      return false;
    }
    const previous = state.records.find((r) => r.key === next.key);
    const photoCount = (r?: CustomerRecord) => r ? [r.photos.meter, r.photos.panel, r.photos.location].filter(Boolean).length : 0;
    const what = photoCount(next) > photoCount(previous)
      ? `إضافة صورة لسجل ${next.accountId || next.meterId || next.customerName}`
      : previous && JSON.stringify(previous.coords ?? null) !== JSON.stringify(next.coords ?? null)
        ? `تصحيح إحداثيات سجل ${next.accountId || next.meterId || next.customerName}`
        : `تعديل سجل ${next.accountId || next.meterId || next.customerName}`;
    await persist(withAudit({
      ...state,
      records: state.records.map((r) => (r.key === next.key ? { ...next, manual: true, updatedAt: getDashboardClockNow().toISOString() } : r)),
    }, what));
    return true;
  };

  // Merge a duplicate-account group into the record Youssef keeps;
  // removed twins go to the trash (never silently deleted) and
  // their photos/manual data are folded into the kept record.
  const mergeDuplicateAccount = async (accountId: string, keepKey: string) => {
    const group = duplicateAccountGroups(state.records).find((g) => g.accountId === accountId);
    const keep = group?.records.find((r) => r.key === keepKey);
    if (!group || !keep) return;
    if (!window.confirm(tr(`دمج ${group.records.length} سجلات برقم الحساب ${accountId} في سجل «${keep.customerName || keep.meterId || keep.key}»؟ الصور والتعديلات اليدوية تُحفظ، والسجلات الأخرى تذهب إلى سلة المهملات ويمكن استرجاعها.`, `Merge ${group.records.length} records for account ${accountId} into “${keep.customerName || keep.meterId || keep.key}”? Photos and manual edits will be preserved; other records will go to Trash and can be restored.`))) return;
    const merged = mergeDuplicateAccountGroup(state.records, accountId, keepKey);
    if (!merged) return;
    const notes = { ...(state.notes ?? {}) };
    for (const r of merged.removed) {
      if (notes[r.key] && !notes[keepKey]) notes[keepKey] = notes[r.key];
      delete notes[r.key];
    }
    await persist(withAudit({
      ...state,
      records: merged.records,
      notes,
      trash: [
        ...merged.removed.map((record) => ({ record, deletedAt: getDashboardClockNow().toISOString() })),
        ...(state.trash ?? []),
      ].slice(0, 100),
    }, `دمج حساب مكرر ${accountId} في سجل ${keep.customerName || keepKey}`));
    onNotify?.('success', tr(`تم دمج الحساب ${accountId} في سجل واحد؛ ${merged.removed.length} سجلًا في سلة المهملات.`, `Account ${accountId} was merged into one record; ${merged.removed.length} records moved to Trash.`));
  };

  // تصفية التكرار (حساب أو عداد): إبقاء الأحدث آخر تحديث، ودمج
  // الباقي فيه والذهاب بهم لسلة المهملات — العداد المنتقل لعميل
  // آخر يبقى على الأحدث والسابق يُحفظ في سجل العداد.
  const dedupeKeepNewest = async () => {
    const groups = duplicateCustomerGroups(state.records);
    if (!groups.length) { onNotify?.('success', tr('لا يوجد تكرار برقم حساب أو رقم عداد.', 'No duplicate account or meter numbers found.')); return; }
    const extra = groups.reduce((a, g) => a + g.records.length - 1, 0);
    if (!window.confirm(tr(`تصفية ${groups.length} مجموعة مكررة (حساب/عداد) وإبقاء الأحدث آخر تحديث في كل مجموعة؟ ${extra} سجلًا أقدم سيُدمج في الأحدث ويذهب إلى سلة المهملات (قابل للاسترجاع)، والصور والتعديلات اليدوية وسجل العداد تُحفظ.`, `Deduplicate ${groups.length} account/meter groups, keeping the most recently updated record in each? ${extra} older records will be merged into the newest and moved to restorable Trash. Photos, manual edits, and meter history will be preserved.`))) return;
    const result = dedupeCustomersKeepNewest(state.records);
    const notes = { ...(state.notes ?? {}) };
    for (const r of result.removed) delete notes[r.key];
    await persist(withAudit({
      ...state,
      records: result.records,
      notes,
      trash: [
        ...result.removed.map((record) => ({ record, deletedAt: getDashboardClockNow().toISOString() })),
        ...(state.trash ?? []),
      ].slice(0, 100),
    }, `تصفية تكرار العملاء: ${result.groups} مجموعة، أُبقي الأحدث ودُمج ${result.removed.length}`));
    onNotify?.('success', tr(`تمت التصفية: ${result.groups} مجموعة مكررة، أُبقي الأحدث في كل واحدة و${result.removed.length} سجلًا في سلة المهملات.`, `Deduplicated ${result.groups} groups, kept the newest record in each, and moved ${result.removed.length} records to Trash.`));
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
    if (!window.confirm(tr(`حذف سجل ${rec.customerName || rec.accountId || rec.meterId}؟ سيذهب إلى سلة المهملات ويمكن استرجاعه.`, `Delete record ${rec.customerName || rec.accountId || rec.meterId}? It will be moved to Trash and can be restored.`))) return;
    await persist(withAudit({
      ...state,
      records: state.records.filter((r) => r.key !== rec.key),
      trash: [{ record: rec, deletedAt: getDashboardClockNow().toISOString() }, ...(state.trash ?? [])].slice(0, 100),
    }, `حذف سجل ${rec.accountId || rec.meterId}`));
    setEditing(null);
  };
  const restoreFromTrash = async (key: string) => {
    const item = (state.trash ?? []).find((t) => t.record.key === key);
    if (!item) return;
    const conflict = findAccountConflict(state.records, item.record);
    if (conflict) {
      onNotify?.('error', tr(`لا يمكن الاسترجاع: رقم الحساب ${normalizeAccountId(item.record.accountId)} موجود الآن على سجل «${conflict.customerName || conflict.key}» — رقم الحساب لا يتكرر.`, `Cannot restore: account ${normalizeAccountId(item.record.accountId)} is now on “${conflict.customerName || conflict.key}”. Account numbers must be unique.`));
      return;
    }
    await persist(withAudit({
      ...state,
      records: [item.record, ...state.records],
      trash: (state.trash ?? []).filter((t) => t.record.key !== key),
    }, `استرجاع سجل ${item.record.accountId || item.record.meterId} من السلة`));
  };

  const setPhoto = async (rec: CustomerRecord, field: (typeof PHOTO_FIELDS)[number]['key'], file: File | null) => {
    if (file && rec.meterId) {
      // Verify the barcode printed on the meter in the photo matches the
      // table meter number before saving; warn on mismatch (no API key).
      try {
        const enhanced = await enhanceImageFile(file);
        const code = (await decodeMeterBarcode(enhanced).catch(() => null)) || (await readMeterNumberByOcr(enhanced).catch(() => ''));
        if (code && code.replace(/\D/g, '').replace(/^0+(?=\d)/, '') !== rec.meterId.replace(/\D/g, '').replace(/^0+(?=\d)/, '')) {
          const proceed = window.confirm(
            tr(`تنبيه: رقم العداد المقروء من الصورة (${code}) لا يطابق رقم العداد في الجدول (${rec.meterId}). حفظ الصورة رغم ذلك؟`, `Warning: meter number read from the photo (${code}) does not match the table (${rec.meterId}). Save the photo anyway?`)
          );
          if (!proceed) return;
        }
      } catch { /* unreadable barcode: save photo without blocking */ }
    }
    const photos = { ...rec.photos };
    if (file) photos[field] = await compressImageFileToDataUrl(file, { ...photoCompressionBudget(), enhance: true });
    else delete photos[field];
    const next = { ...rec, photos };
    await updateRecord(next);
    if (editing?.key === rec.key) setEditing(next);
  };

  const exportExcel = async (records: CustomerRecord[] = state.records, label?: string) => {
    setBusy(true);
    try {
      const ExcelJS = (await import('exceljs')).default;
      const wb = new ExcelJS.Workbook();
      const ws = wb.addWorksheet(tr('بيانات العملاء والعدادات', 'Customer and meter data'));
      const baseHeaders = state.headers.length ? state.headers : ['ACCOUNT ID', 'CUSTOMER NAME', 'METER ID', 'METER STATUS', 'WATER SA STATUS', 'SEWER SA STATUS'];
      const replacedCols = replacedMeterColumnCount(records);
      // تسمية الحي/الشارع من الخريطة تطلع في Excel: القيم الحالية في
      // أعمدتها الأصلية، أو عمودا «الحي»/«الشارع» لو الملف ما فيهوش
      const placeCols = customerExcelPlaceColumns(baseHeaders);
      const placeLabels = placeCols.map((c) => (c === 'district' ? 'الحي' : 'الشارع'));
      ws.addRow([...baseHeaders, ...placeLabels.map((label) => tr(label, label === 'الحي' ? 'District' : 'Street')), ...Array.from({ length: replacedCols }, (_, i) => tr(`العداد المستبدل ${i + 1}`, `Replaced meter ${i + 1}`)), ...PHOTO_FIELDS.map((f) => photoLabel(f.key))]);
      ws.getRow(1).font = { bold: true };
      records.forEach((r, i) => {
        const row = ws.addRow([...customerExcelRow(r, baseHeaders, placeCols), ...Array.from({ length: replacedCols }, (_, i) => { const rep = r.replacedMeters?.[i]; return rep ? `${rep.meterId} (${rep.replacedAt})` : ''; })]);
        const hasPhoto = PHOTO_FIELDS.some((f) => r.photos[f.key]);
        if (hasPhoto) row.height = 72;
        PHOTO_FIELDS.forEach((f, j) => {
          const dataUrl = r.photos[f.key];
          if (!dataUrl) return;
          const base64 = dataUrl.split(',')[1];
          if (!base64) return;
          const imageId = wb.addImage({ base64, extension: dataUrl.includes('image/png') ? 'png' : 'jpeg' });
          // Floating image anchored to the cell (moves/resizes with
          // column/row) for compatibility with all Excel versions.
          ws.addImage(imageId, {
            tl: { col: baseHeaders.length + placeCols.length + replacedCols + j, row: i + 1 },
            br: { col: baseHeaders.length + placeCols.length + replacedCols + j + 1, row: i + 2 },
            editAs: 'twoCell',
          } as any);
        });
      });
      PHOTO_FIELDS.forEach((_, j) => { ws.getColumn(baseHeaders.length + placeCols.length + replacedCols + j + 1).width = 16; });
      const buf = await wb.xlsx.writeBuffer();
      const url = URL.createObjectURL(new Blob([buf], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' }));
      const a = document.createElement('a');
      a.href = url;
      a.download = `${tr('بيانات العملاء والعدادات', 'Customer and meter data')}${label ? ` - ${label}` : records.length !== state.records.length ? ` - ${tr('مفلترة', 'filtered')}` : ''} - ${new Date().toISOString().slice(0, 10)}.xlsx`;
      a.click();
      URL.revokeObjectURL(url);
    } finally {
      setBusy(false);
    }
  };

  const maskValue = (key: string, value?: string) => {
    if (!value) return '—';
    if (revealed.has(key)) return value;
    return value.length <= 4 ? '••••' : `${value.slice(0, 2)}••••${value.slice(-2)}`;
  };
  const toggleReveal = (key: string) =>
    setRevealed((prev) => { const next = new Set(prev); if (next.has(key)) next.delete(key); else next.add(key); return next; });

  const kpi = (label: string, value: number, icon: React.ReactNode, tone: string) => (
    <div className={`rounded-2xl border p-3.5 ${tone}`}>
      <div className="flex items-center gap-1.5 text-[11px] font-bold opacity-80">{icon}{label}</div>
      <div className="text-2xl font-extrabold font-mono tabular-nums mt-1">{value.toLocaleString('en-US')}</div>
    </div>
  );

  if (!loaded) return <div dir={dir} lang={language} className="glass-surface rounded-3xl p-6 text-center text-sm font-bold text-slate-500">{tr('جارٍ التحميل…', 'Loading…')}</div>;

  return (
    <div className="space-y-4" data-testid="customer-info-template" dir={dir} lang={language}>
      {syncStatus && <p className="text-[11px] font-bold text-slate-500" data-testid="customer-sync-status">{syncStatus}</p>}
      {resumeCheckpoint && !busy && (
        <div className="glass-surface rounded-3xl p-4 border-2 border-amber-400 flex flex-wrap items-center gap-3" data-testid="customer-import-resume">
          <p className="text-sm font-extrabold text-slate-900 dark:text-white">
            {tr('توقفنا عند', 'Paused at')} {resumeCheckpoint.done.size} {tr('من', 'of')} {resumeCheckpoint.total} {tr('ملفات — نكمل من نقطة التوقف؟', 'files — resume from this point?')}
          </p>
          <button type="button" className="rounded-xl bg-amber-500 text-white px-4 py-2 text-xs font-extrabold hover:bg-amber-400"
            onClick={() => { const cp = resumeCheckpoint; setResumeCheckpoint(null); const all: File[] = new Array(cp.total); for (const { index, file } of cp.remaining) all[index] = file; void runCustomerFiles(all, cp.done); }}>
            {tr('استئناف', 'Resume')}
          </button>
          <button type="button" className="rounded-xl border border-slate-300 dark:border-slate-600 px-4 py-2 text-xs font-bold text-slate-600 dark:text-slate-300"
            onClick={clearCheckpoint}>
            {tr('إلغاء والبدء من جديد', 'Cancel and start over')}
          </button>
        </div>
      )}
      <details className="glass-surface rounded-3xl p-4 text-xs leading-6 text-slate-600 dark:text-slate-300" data-testid="customer-guide">
        <summary className="font-extrabold cursor-pointer text-slate-900 dark:text-white">{tr('دليل استخدام قالب بيانات العملاء والعدادات', 'Customer and meter template guide')}</summary>
        <p>{tr('ارفع ملف معلومات العملاء (أو عدة ملفات) ليقارن البرنامج البيانات ويعرض التغييرات قبل اعتمادها. ابحث برقم العداد أو الحساب أو الاسم أو رقم الجوال، واستخدم المرشحات لتضييق النتائج. أضف صور العداد ولوحة التوصيلات والموقع من الجدول، وعدّل الإحداثيات من الخريطة أو السجل. لا يستبدل الاستيراد تعديلاتك اليدوية أو صورك. تقتصر المزامنة بين الأجهزة على التغييرات، ويؤجل وضع توفير البيانات مزامنة الصور ويقلّص حجمها.', 'Upload one or more customer information files to compare records and review changes before approval. Search by meter number, account, name, or mobile number, and use filters to narrow results. Add meter, panel, and location photos from the table, and edit coordinates from the map or record. Imports never overwrite your manual edits or photos. Device sync sends changes only; data saver delays photo sync and reduces image sizes.')}</p>
      </details>
      {/* محرك بحث بارز */}
      <div className="glass-surface rounded-3xl p-4 sm:p-5 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="text-base font-extrabold text-slate-900 dark:text-white">{tr('بيانات العملاء والعدادات', 'Customer and meter records')}</h2>
          <label className="inline-flex items-center gap-2 text-xs font-bold text-slate-600 dark:text-slate-300">
            <input type="checkbox" checked={dataSaver} data-testid="data-saver-toggle"
              onChange={(e) => { setDataSaver(e.target.checked); setDataSaverState(e.target.checked); }} />
            {tr('وضع توفير البيانات (صور أصغر، مزامنة التغييرات فقط، تأجيل الصور)', 'Data saver (smaller images, sync changes only, delay photos)')}
          </label>
          <div className="flex flex-wrap gap-2">
            <button type="button" disabled={busy} onClick={() => fileRef.current?.click()} className="inline-flex items-center gap-1.5 rounded-xl bg-sky-600 text-white px-3.5 py-2 text-xs font-bold hover:bg-sky-500 disabled:opacity-50">
              <Upload className="w-4 h-4" /> {tr('رفع ملف Excel جديد (أو عدة ملفات)', 'Upload Excel file(s)')}
            </button>
            <input ref={fileRef} type="file" accept=".xlsx,.xls" multiple className="hidden" data-testid="customer-info-upload"
              onChange={(e) => { if (e.target.files?.length) void handleUploadFiles(e.target.files); e.target.value = ''; }} />
            <button type="button" disabled={busy || state.records.length === 0} onClick={() => void exportExcel()} className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-600 text-white px-3.5 py-2 text-xs font-bold hover:bg-emerald-500 disabled:opacity-50">
              <Download className="w-4 h-4" /> {tr('تصدير Excel بالصور', 'Export Excel with photos')}
            </button>
            <button type="button" disabled={busy} onClick={() => coordFileRef.current?.click()} className="inline-flex items-center gap-1.5 rounded-xl bg-violet-600 text-white px-3.5 py-2 text-xs font-bold hover:bg-violet-500 disabled:opacity-50">
              <Upload className="w-4 h-4" /> {tr('استيراد الإحداثيات (CSV/Excel)', 'Import coordinates (CSV/Excel)')}
            </button>
            <input ref={coordFileRef} type="file" accept=".csv,.xlsx,.xls" className="hidden" data-testid="customer-info-coord-upload"
              onChange={(e) => { const f = e.target.files?.[0]; if (f) void handleCoordUpload(f); e.target.value = ''; }} />
            <button type="button" onClick={() => setShowMap((v) => !v)} className="inline-flex items-center gap-1.5 rounded-xl border border-violet-400 text-violet-700 dark:text-violet-300 px-3.5 py-2 text-xs font-bold">
              {showMap ? tr('إخفاء الخريطة', 'Hide map') : tr('خريطة مواقع العدادات', 'Meter locations map')}
            </button>
            <button type="button" disabled={busy} onClick={() => timelineFileRef.current?.click()} className="inline-flex items-center gap-1.5 rounded-xl bg-indigo-600 text-white px-3.5 py-2 text-xs font-bold hover:bg-indigo-500 disabled:opacity-50">
              <Upload className="w-4 h-4" /> {tr('تقرير زمني (ملفات متعددة)', 'Timeline report (multiple files)')}
            </button>
            <input ref={timelineFileRef} type="file" accept=".xlsx,.xls" multiple className="hidden" data-testid="customer-info-timeline-upload"
              onChange={(e) => { if (e.target.files?.length) void handleTimelineUpload(e.target.files); e.target.value = ''; }} />
            <button type="button" disabled={busy} onClick={() => suppFileRef.current?.click()} className="inline-flex items-center gap-1.5 rounded-xl bg-teal-600 text-white px-3.5 py-2 text-xs font-bold hover:bg-teal-500 disabled:opacity-50">
              <Upload className="w-4 h-4" /> {tr('ملف تكميلي (الهوية/الجوال/تاريخ الميلاد)', 'Supplementary file (ID/mobile/birth date)')}
            </button>
            <input ref={suppFileRef} type="file" accept=".xlsx,.xls,.csv" className="hidden" data-testid="customer-info-supp-upload"
              onChange={(e) => { const f = e.target.files?.[0]; if (f) void handleSupplementaryUpload(f); e.target.value = ''; }} />
            <button type="button" disabled={busy} onClick={() => genericFileRef.current?.click()} className="inline-flex items-center gap-1.5 rounded-xl bg-fuchsia-600 text-white px-3.5 py-2 text-xs font-bold hover:bg-fuchsia-500 disabled:opacity-50" data-testid="customer-info-generic-import">
              <Upload className="w-4 h-4" /> {tr('أي ملف Excel وبأي تصميم (يُطبّق على السجلات الموجودة)', 'Any Excel layout (apply to existing records)')}
            </button>
            <input ref={genericFileRef} type="file" accept=".xlsx,.xls,.csv" className="hidden" data-testid="customer-info-generic-upload"
              onChange={(e) => { const f = e.target.files?.[0]; if (f) void handleGenericUpload(f); e.target.value = ''; }} />
            <button type="button" disabled={busy} onClick={() => readingsFileRef.current?.click()} className="inline-flex items-center gap-1.5 rounded-xl bg-orange-600 text-white px-3.5 py-2 text-xs font-bold hover:bg-orange-500 disabled:opacity-50">
              <Upload className="w-4 h-4" /> {tr('ملف القراءات', 'Readings file')}
            </button>
            <input ref={readingsFileRef} type="file" accept=".xlsx,.xls,.csv" className="hidden" data-testid="customer-info-readings-upload"
              onChange={(e) => { const f = e.target.files?.[0]; if (f) void handleReadingsUpload(f); e.target.value = ''; }} />
            <button type="button" onClick={exportFullBackup} className="inline-flex items-center gap-1.5 rounded-xl border border-teal-500 text-teal-700 dark:text-teal-300 px-3.5 py-2 text-xs font-bold">
              <Download className="w-4 h-4" /> {tr('تصدير نسخة كاملة', 'Export full backup')}
            </button>
            <button type="button" onClick={() => backupFileRef.current?.click()} className="inline-flex items-center gap-1.5 rounded-xl border border-teal-500 text-teal-700 dark:text-teal-300 px-3.5 py-2 text-xs font-bold">
              <Upload className="w-4 h-4" /> {tr('استعادة نسخة كاملة', 'Restore full backup')}
            </button>
            <input ref={backupFileRef} type="file" accept=".json" className="hidden"
              onChange={(e) => { const f = e.target.files?.[0]; if (f) void importFullBackup(f); e.target.value = ''; }} />
            <button type="button" disabled={!state.undoState} onClick={() => void undoLastImport()} className="inline-flex items-center gap-1.5 rounded-xl border border-red-400 text-red-700 dark:text-red-300 px-3.5 py-2 text-xs font-bold disabled:opacity-40">
              <Undo2 className="w-4 h-4" /> {tr('التراجع عن آخر استيراد', 'Undo last import')}
            </button>
            <button type="button" onClick={printCustomerPdf} className="inline-flex items-center gap-1.5 rounded-xl border border-indigo-400 text-indigo-700 dark:text-indigo-300 px-3.5 py-2 text-xs font-bold">
              {tr('تقرير العملاء PDF', 'Customer PDF report')}
            </button>
            <button type="button" onClick={() => void addRecord()} className="inline-flex items-center gap-1.5 rounded-xl border border-slate-300 dark:border-slate-600 px-3.5 py-2 text-xs font-bold text-slate-700 dark:text-slate-200">
              <Plus className="w-4 h-4" /> {tr('إضافة سجل', 'Add record')}
            </button>
          </div>
        </div>
        <div className="relative">
          <Search className="w-5 h-5 text-sky-500 absolute top-1/2 -translate-y-1/2 start-3 pointer-events-none" />
          <input
            data-testid="customer-info-search"
            value={query}
            onChange={(e) => { setQuery(e.target.value); setPage(0); }}
            placeholder={tr('ابحث برقم العداد أو الحساب أو الاسم أو الحي أو الشارع أو الجوال أو الحالة… (تُطبّق جميع الكلمات)', 'Search meter, account, name, district, street, mobile, or status… (all terms must match)')}
            className="w-full rounded-2xl border-2 border-sky-300 dark:border-sky-700 bg-white dark:bg-slate-900 ps-11 pe-24 py-3.5 text-base font-semibold text-slate-900 dark:text-white focus:outline-none focus:border-sky-500"
          />
          <button type="button" onClick={() => void startScanner()} aria-label={tr('قراءة باركود العداد', 'Scan meter barcode')} title={tr('قراءة باركود العداد بالكاميرا (محليًا، دون مفتاح)', 'Scan the meter barcode with the camera (on-device; no API key)')}
            className="absolute top-1/2 -translate-y-1/2 end-14 rounded-full p-2 bg-violet-600/10 text-violet-700 dark:text-violet-300">
            <ScanBarcode className="w-5 h-5" />
          </button>
          <button type="button" onClick={voiceSearch} aria-label={tr('بحث صوتي', 'Voice search')} title={tr('بحث صوتي (دون مفتاح API)', 'Voice search (no API key)')}
            className={`absolute top-1/2 -translate-y-1/2 end-3 rounded-full p-2 ${listening ? 'bg-red-600 text-white animate-pulse' : 'bg-sky-600/10 text-sky-700 dark:text-sky-300'}`}>
            <Mic className="w-5 h-5" />
          </button>
        </div>
        {voiceSearchHistory.length > 0 && (
          <div className="mt-2">
            <button type="button" onClick={() => setShowVoiceSearchHistory((open) => !open)}
              aria-expanded={showVoiceSearchHistory} aria-controls="customer-voice-search-history"
              className="inline-flex items-center gap-1.5 rounded-lg px-2 py-1 text-xs font-semibold text-sky-700 dark:text-sky-300 hover:bg-sky-50 dark:hover:bg-slate-800">
              <History className="h-3.5 w-3.5" /> {tr('سجل البحث الصوتي', 'Voice search history')} · {voiceSearchHistory.length}
            </button>
            {showVoiceSearchHistory && (
              <div id="customer-voice-search-history" className="mt-1 flex flex-wrap gap-2" data-testid="customer-voice-search-history">
                {voiceSearchHistory.slice(0, 5).map((item) => (
                  <button key={item.id} type="button" onClick={() => { setQuery(item.text); setPage(0); }}
                    title={new Date(item.createdAt).toLocaleString(language === 'ar' ? 'ar-SA' : 'en-US')}
                    className="max-w-full truncate rounded-full border border-sky-200 bg-white px-3 py-1.5 text-xs text-slate-700 dark:border-sky-800 dark:bg-slate-900 dark:text-slate-200">
                    {item.text}
                  </button>
                ))}
              </div>
            )}
          </div>
        )}
        <div className="flex flex-wrap gap-2 text-xs">
          <select value={district} onChange={(e) => { setDistrict(e.target.value); setPage(0); }} className="rounded-lg border border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-900 px-2 py-1.5">
            <option value="">{tr('كل الأحياء', 'All districts')}</option>
            {districts.map((d) => <option key={d} value={d}>{d} ({indicators.byDistrict[d]})</option>)}
          </select>
          <select value={branch} onChange={(e) => { setBranch(e.target.value); setPage(0); }} className="rounded-lg border border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-900 px-2 py-1.5">
            <option value="">{tr('كل الفروع', 'All branches')}</option>
            {branches.map((b) => <option key={b} value={b}>{b}</option>)}
          </select>
          <select value={waterStatus} onChange={(e) => { setWaterStatus(e.target.value); setPage(0); }} className="rounded-lg border border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-900 px-2 py-1.5">
            <option value="">{tr('حالة المياه: الكل', 'Water status: all')}</option>
            {['Active', 'Pending Start', 'Stopped', 'Canceled', 'Closed'].map((s) => <option key={s} value={s}>{s}</option>)}
          </select>
          <select value={sewerStatus} onChange={(e) => { setSewerStatus(e.target.value); setPage(0); }} className="rounded-lg border border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-900 px-2 py-1.5">
            <option value="">{tr('حالة الصرف: الكل', 'Sewer status: all')}</option>
            {['Active', 'Pending Start', 'Stopped', 'Canceled', 'Closed'].map((s) => <option key={s} value={s}>{s}</option>)}
          </select>
          <select value={meterStatus} onChange={(e) => { setMeterStatus(e.target.value); setPage(0); }} className="rounded-lg border border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-900 px-2 py-1.5">
            <option value="">{tr('حالة العداد: الكل', 'Meter status: all')}</option>
            <option value="ON">ON</option>
            <option value="OFF">OFF</option>
          </select>
          <select value={completeness} onChange={(e) => { setCompleteness(e.target.value); setPage(0); }} className="rounded-lg border border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-900 px-2 py-1.5" data-testid="customer-info-completeness-filter">
            <option value="">{tr('اكتمال البيانات: الكل', 'Data completeness: all')}</option>
            <option value="complete">{tr('بيانات مكتملة', 'Complete data')}</option>
            <option value="incomplete">{tr('بيانات غير مكتملة', 'Incomplete data')}</option>
          </select>
          <select value={smart} onChange={(e) => { setSmart(e.target.value); setPage(0); }} className="rounded-lg border border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-900 px-2 py-1.5">
            <option value="">{tr('ذكي/عادي: الكل', 'Smart/standard: all')}</option>
            <option value="Y">{tr('عداد ذكي', 'Smart meter')}</option>
            <option value="N">{tr('عداد عادي', 'Standard meter')}</option>
          </select>
          <select value={customerClass} onChange={(e) => { setCustomerClass(e.target.value); setPage(0); }} className="rounded-lg border border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-900 px-2 py-1.5">
            <option value="">{tr('تصنيف العميل: الكل', 'Customer class: all')}</option>
            {Object.entries(indicators.byClass).map(([k, v]) => <option key={k} value={k}>{k} ({v})</option>)}
          </select>
          <select value={premiseType} onChange={(e) => { setPremiseType(e.target.value); setPage(0); }} className="rounded-lg border border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-900 px-2 py-1.5">
            <option value="">{tr('نوع المبنى: الكل', 'Premise type: all')}</option>
            {Object.entries(indicators.byPremiseType).map(([k, v]) => <option key={k} value={k}>{k} ({v})</option>)}
          </select>
          <label className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 dark:border-slate-600 px-2.5 py-1.5 font-bold cursor-pointer">
            <input type="checkbox" checked={noMeter} onChange={(e) => { setNoMeter(e.target.checked); setPage(0); }} /> {tr('بلا عداد', 'No meter')}
          </label>
          <label className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 dark:border-slate-600 px-2.5 py-1.5 font-bold cursor-pointer">
            <input type="checkbox" checked={staleRead} onChange={(e) => { setStaleRead(e.target.checked); setPage(0); }} /> {tr('قراءة قديمة (+30 يوم)', 'Stale reading (+30 days)')}
          </label>
          <label className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 dark:border-slate-600 px-2.5 py-1.5 font-bold cursor-pointer">
            <input type="checkbox" checked={missingPhotosOnly} onChange={(e) => { setMissingPhotosOnly(e.target.checked); setPage(0); }} />
            {tr('صور ناقصة للـ Active', 'Missing photos for active records')} ({missingPhotoRecords(state.records).length})
          </label>
          <label className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 dark:border-slate-600 px-2.5 py-1.5 font-bold cursor-pointer">
            <input type="checkbox" checked={suspiciousOnly} onChange={(e) => { setSuspiciousOnly(e.target.checked); setPage(0); }} />
            {tr('إحداثيات مشبوهة', 'Suspicious coordinates')} ({suspiciousCoordinateRecords(state.records).length})
          </label>
          <label className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 dark:border-slate-600 px-2.5 py-1.5 font-bold cursor-pointer">
            <input type="checkbox" checked={reviewOnly} onChange={(e) => { setReviewOnly(e.target.checked); setPage(0); }} />
            {tr('مراجعة: عداد بلا حساب / حساب بلا عداد', 'Review: meter without account / account without meter')} ({state.records.filter((r) => !r.meterId || !r.accountId).length})
          </label>
          <label className="inline-flex items-center gap-1.5 rounded-lg border border-red-400/60 px-2.5 py-1.5 font-bold cursor-pointer">
            <input type="checkbox" checked={dupAccountOnly} onChange={(e) => { setDupAccountOnly(e.target.checked); setPage(0); }} />
            {tr('أرقام حساب مكررة', 'Duplicate account numbers')} ({indicators.duplicateAccountIds} {tr('رقمًا', 'numbers')})
          </label>
          <label className="inline-flex items-center gap-1.5 rounded-lg border border-red-400/60 px-2.5 py-1.5 font-bold cursor-pointer" data-testid="customer-info-dup-filter">
            <input type="checkbox" checked={dupCustomerOnly} onChange={(e) => { setDupCustomerOnly(e.target.checked); setPage(0); }} />
            {tr('مكرر حساب/عداد', 'Duplicate account/meter')} ({duplicateCustomerGroups(state.records).length} {tr('مجموعة', 'groups')})
          </label>
          <label className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 dark:border-slate-600 px-2.5 py-1.5 font-bold cursor-pointer" data-testid="customer-info-no-mobile-filter">
            <input type="checkbox" checked={noMobile} onChange={(e) => { setNoMobile(e.target.checked); setPage(0); }} />
            {tr('بلا جوال', 'No mobile number')} ({customersWithoutMobile(state.records).length.toLocaleString('en-US')})
          </label>
          <label className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 dark:border-slate-600 px-2.5 py-1.5 font-bold cursor-pointer" data-testid="customer-info-show-archived">
            <input type="checkbox" checked={showArchived} onChange={(e) => { setShowArchived(e.target.checked); setPage(0); }} />
            {tr('إظهار المؤرشف Canceled/Closed', 'Show archived Canceled/Closed')} ({state.records.filter(isArchivedCustomer).length.toLocaleString('en-US')})
          </label>
          <button type="button" data-testid="customer-info-field-mode" onClick={() => setFieldMode((v) => !v)}
            className={`rounded-xl px-3 py-1.5 font-bold ${fieldMode ? 'bg-emerald-600 text-white' : 'border border-emerald-500 text-emerald-700 dark:text-emerald-300'}`}>
            {fieldMode ? tr('إغلاق الوضع الميداني السريع', 'Close quick field mode') : tr('وضع ميداني سريع', 'Quick field mode')}
          </button>
          <button type="button" data-testid="customer-info-dedupe-keep-newest" onClick={() => void dedupeKeepNewest()}
            className="rounded-xl bg-red-600 text-white px-3 py-1.5 font-bold">
            {tr('تصفية التكرار: إبقاء الأحدث', 'Deduplicate: keep newest')}
          </button>
          <button type="button" onClick={() => setShowLastSummary((v) => !v)} className="rounded-xl border border-sky-400 text-sky-700 dark:text-sky-300 px-3 py-1.5 font-bold">{tr('ملخص آخر رفع', 'Last upload summary')}</button>
          <button type="button" disabled={aiSummaryBusy || state.records.length === 0} onClick={() => void runAiSummary()} className="rounded-xl border border-fuchsia-400 text-fuchsia-700 dark:text-fuchsia-300 px-3 py-1.5 font-bold disabled:opacity-50" data-testid="customer-info-ai-summary">
            {aiSummaryBusy ? tr('الذكاء يلخّص…', 'AI is summarizing…') : tr('ملخص بالذكاء', 'AI summary')}
          </button>
          <button type="button" className="rounded-xl border border-slate-300 dark:border-slate-600 px-3 py-1.5 font-bold"
            onClick={() => { setQuery(''); setDistrict(''); setBranch(''); setWaterStatus(''); setSewerStatus(''); setMeterStatus(''); setSmart(''); setCustomerClass(''); setPremiseType(''); setNoMeter(false); setStaleRead(false); setMissingPhotosOnly(false); setSuspiciousOnly(false); setReviewOnly(false); setDupAccountOnly(false); setDupCustomerOnly(false); setCompleteness(''); setNoMobile(false); setShowArchived(false); setPage(0); }}>
            {tr('مسح كل الفلاتر', 'Clear all filters')}
          </button>
          <label className="inline-flex items-center gap-1.5 font-bold">{tr('صفوف الصفحة', 'Rows per page')}
            <select value={pageSize} onChange={(e) => { setPageSize(Number(e.target.value)); setPage(0); }} className="rounded-lg border border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-900 px-2 py-1.5">
              {[20, 50, 100, 200].map((n) => <option key={n} value={n}>{n}</option>)}
            </select>
          </label>
          <span className="self-center font-extrabold text-sky-700 dark:text-sky-300" data-testid="customer-info-total">
            {tr('إجمالي النتائج المطابقة:', 'Matching records:')} {filtered.length.toLocaleString('en-US')} من {state.records.length.toLocaleString('en-US')}
            {state.executionDate ? ` · ${tr('الأشخاص من أحدث ملف — تاريخ التنفيذ:', 'Records from newest file — execution date:')} ${state.executionDate}` : ''}
          </span>
          <button type="button" disabled={busy || filtered.length === 0} onClick={() => void exportExcel(filtered)} className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-600/15 text-emerald-700 dark:text-emerald-300 border border-emerald-500/40 px-3 py-1.5 font-bold disabled:opacity-50">
            <Download className="w-3.5 h-3.5" /> {tr('قائمة مهام Excel من الفلتر', 'Export filtered list to Excel')} ({filtered.length.toLocaleString('en-US')})
          </button>
          {customerExportGroups(state.records).map((group) => (
            <button key={group.id} type="button" disabled={busy || group.records.length === 0}
              onClick={() => void exportExcel(group.records, group.label)}
              data-testid={`customer-info-export-${group.id}`}
              className="inline-flex items-center gap-1.5 rounded-xl bg-sky-600/15 text-sky-700 dark:text-sky-300 border border-sky-500/40 px-3 py-1.5 font-bold disabled:opacity-50">
              <Download className="w-3.5 h-3.5" /> {tr('تصدير', 'Export')} {exportGroupLabel(group.id, group.label)} ({group.records.length.toLocaleString('en-US')})
            </button>
          ))}
          <button type="button" disabled={busy || state.records.length === 0} onClick={() => void exportStoppedReadings()} data-testid="customer-info-stopped-export" className="inline-flex items-center gap-1.5 rounded-xl bg-red-600/15 text-red-700 dark:text-red-300 border border-red-500/40 px-3 py-1.5 font-bold disabled:opacity-50">
            <Download className="w-3.5 h-3.5" /> {tr('تصدير العدادات الواقفة عن القراءة', 'Export stopped-reading meters')} ({stoppedReadingMeters(state.records, state.executionDate).length.toLocaleString('en-US')})
          </button>
        </div>
      </div>

      {/* فلاتر مفضلة محفوظة */}
      <div className="glass-surface rounded-3xl p-3 flex flex-wrap items-center gap-2 text-xs" data-testid="customer-info-favorite-filters">
        <span className="font-extrabold">{tr('فلاتر مفضلة:', 'Saved filters:')}</span>
        {favoriteFilters.length === 0 && <span className="text-slate-500">{tr('لا يوجد — اضبط الفلاتر ثم احفظها باسم.', 'None yet. Set filters and save them with a name.')}</span>}
        {favoriteFilters.map((fav) => (
          <span key={fav.name} className="inline-flex items-center gap-1 rounded-xl border border-amber-400/60 px-2 py-1">
            <button type="button" className="font-bold" onClick={() => {
              const f = fav.snapshot;
              setQuery(f.query); setDistrict(f.district); setBranch(f.branch); setWaterStatus(f.waterStatus);
              setSewerStatus(f.sewerStatus); setMeterStatus(f.meterStatus); setSmart(f.smart);
              setCustomerClass(f.customerClass); setPremiseType(f.premiseType); setCompleteness(f.completeness);
              setNoMeter(f.noMeter); setStaleRead(f.staleRead); setMissingPhotosOnly(f.missingPhotosOnly);
              setSuspiciousOnly(f.suspiciousOnly); setReviewOnly(f.reviewOnly); setDupAccountOnly(f.dupAccountOnly);
              setDupCustomerOnly(f.dupCustomerOnly); setNoMobile(f.noMobile); setShowArchived(f.showArchived); setPage(0);
            }}>{fav.name}</button>
            <button type="button" aria-label={`${tr('حذف الفلتر', 'Delete filter')} ${fav.name}`} className="font-extrabold text-red-600"
              onClick={() => setFavoriteFilters((prev) => prev.filter((x) => x.name !== fav.name))}>×</button>
          </span>
        ))}
        <button type="button" className="rounded-xl bg-amber-500 text-white px-3 py-1.5 font-bold" data-testid="customer-info-save-favorite-filter"
          onClick={() => {
            const name = window.prompt(tr('اسم الفلتر المفضل:', 'Name this saved filter:'))?.trim();
            if (!name) return;
            const snapshot: CustomerFilterSnapshot = {
              query, district, branch, waterStatus, sewerStatus, meterStatus, smart, customerClass,
              premiseType, completeness, noMeter, staleRead, missingPhotosOnly, suspiciousOnly,
              reviewOnly, dupAccountOnly, dupCustomerOnly, noMobile, showArchived,
            };
            setFavoriteFilters((prev) => [...prev.filter((x) => x.name !== name), { name, snapshot }].slice(-20));
          }}>
          {tr('حفظ الفلاتر الحالية كمفضلة', 'Save current filters')}
        </button>
      </div>

      {/* وضع ميداني سريع: بحث + صورة + ملاحظة + حفظ مبسط */}
      {fieldMode && (() => {
        const rec = sortedFiltered[0];
        return (
          <div className="rounded-3xl border-2 border-emerald-500 bg-emerald-50 dark:bg-emerald-500/10 p-4 space-y-3" data-testid="customer-info-field-panel">
            <div className="font-extrabold text-emerald-900 dark:text-emerald-100">{tr('وضع ميداني سريع — ابحث فوق، وأول نتيجة هنا جاهزة للصورة والملاحظة والحفظ', 'Quick field mode — search above; the first result is ready for a photo, note, and save')}</div>
            {!rec ? <p className="text-xs font-bold">{tr('لا توجد نتيجة مطابقة للبحث الحالي.', 'No results match the current search.')}</p> : (
              <div className="space-y-2 text-xs">
                <div className="font-extrabold text-sm">{rec.customerName || 'بلا اسم'} · حساب <span dir="ltr" className="font-mono">{rec.accountId || '—'}</span> · عداد <span dir="ltr" className="font-mono">{rec.meterId || '—'}</span> · {rec.district || '—'} / {rec.street || '—'}</div>
                {rec.photos.meter && <img src={rec.photos.meter} alt={photoLabel('meter')} className="w-36 h-28 object-cover rounded-2xl border" />}
                <label className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-600 text-white px-4 py-2.5 font-bold cursor-pointer">
                  <Camera className="w-4 h-4" /> {rec.photos.meter ? tr('استبدال صورة العداد', 'Replace meter photo') : tr('تصوير/إضافة صورة العداد', 'Take/add meter photo')}
                  <input type="file" accept="image/*" capture="environment" className="hidden" data-testid="customer-info-field-photo"
                    onChange={(e) => { const f = e.target.files?.[0]; if (f) void setPhoto(rec, 'meter', f); e.target.value = ''; }} />
                </label>
                <textarea rows={2} value={fieldNote} onChange={(e) => setFieldNote(e.target.value)}
                  placeholder={state.notes?.[rec.key] || tr('ملاحظة ميدانية سريعة…', 'Quick field note…')}
                  className="w-full rounded-xl border border-emerald-300 dark:border-emerald-700 bg-white dark:bg-slate-900 px-3 py-2 text-sm" data-testid="customer-info-field-note" />
                <button type="button" className="rounded-xl bg-emerald-700 text-white px-5 py-2.5 font-extrabold" data-testid="customer-info-field-save"
                  onClick={() => {
                    void persist(withAudit(
                      { ...state, notes: { ...(state.notes ?? {}), [rec.key]: fieldNote.trim() || state.notes?.[rec.key] || '' } },
                      `ملاحظة ميدانية سريعة لسجل ${rec.accountId || rec.meterId}`
                    )).then(() => { setFieldNote(''); onNotify?.('success', tr('اتحفظت الملاحظة الميدانية.', 'Field note saved.')); });
                  }}>
                  {tr('حفظ مبسط', 'Quick save')}
                </button>
              </div>
            )}
          </div>
        );
      })()}

      {/* مؤشرات */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3" data-testid="customer-info-kpis">
        {kpi(tr('إجمالي السجلات', 'Total records'), indicators.total, <Search className="w-3.5 h-3.5" />, 'border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-800 dark:text-slate-100')}
        {kpi(tr('المياه النشطة', 'Water active'), indicators.waterActive, <Droplets className="w-3.5 h-3.5" />, 'border-sky-300/60 bg-sky-50 dark:bg-sky-500/10 text-sky-900 dark:text-sky-100')}
        {kpi(tr('عدادات ON (Active)', 'Meters ON (active)'), indicators.metersOn, <Gauge className="w-3.5 h-3.5" />, 'border-emerald-300/60 bg-emerald-50 dark:bg-emerald-500/10 text-emerald-900 dark:text-emerald-100')}
        {kpi(tr('الصرف النشط', 'Sewer active'), indicators.sewerActive, <Waves className="w-3.5 h-3.5" />, 'border-amber-300/60 bg-amber-50 dark:bg-amber-500/10 text-amber-900 dark:text-amber-100')}
      </div>
      {(() => {
        const quality = customerQualityScore(state.records);
        const achievement = customerMonthlyAchievement(state.auditLog);
        return (
          <div className="glass-surface rounded-2xl p-4 text-xs leading-6" data-testid="customer-info-quality">
            <div className="flex flex-wrap items-center gap-3">
              <span className="text-sm font-extrabold">{tr('نسبة جودة البيانات المركبة:', 'Overall data quality:')} <span className="font-mono tabular-nums text-lg" dir="ltr">{quality.percent}%</span></span>
              <span className="font-bold text-emerald-700 dark:text-emerald-300" data-testid="customer-info-monthly-achievement">
                {tr(`إنجاز هذا الشهر (${achievement.monthKey}) من سجل التعديلات: صور مضافة ${achievement.photosAdded} · إحداثيات مصححة ${achievement.coordsCorrected}`, `This month (${achievement.monthKey}) in the change log: ${achievement.photosAdded} photos added · ${achievement.coordsCorrected} coordinates corrected`)}
              </span>
            </div>
            <div className="mt-1 text-slate-600 dark:text-slate-300">
              {quality.components.map((c) => `${qualityLabel(c.labelAr)}: ${c.percent}% (${tr('وزن', 'weight')} ${c.weight}%)`).join(' · ')}
            </div>
          </div>
        );
      })()}
      <div className="glass-surface rounded-2xl p-4 text-xs leading-6 text-slate-700 dark:text-slate-200" data-testid="customer-info-summary">
        {tr(
          `ملخص تنفيذي: مياه — Active ${indicators.waterActive}، Pending (منتظر استكمال بيانات/تحديث) ${indicators.waterPending}، Stopped ${indicators.waterStopped}، Canceled ${indicators.waterCanceled}، Closed ${indicators.waterClosed}، فارغ ${indicators.waterBlank} (مجموع اشتراكات المياه ${indicators.waterSaTotal}). صرف — Active ${indicators.sewerActive}، Pending (منتظر استكمال بيانات/تحديث) ${indicators.sewerPending}، Canceled ${indicators.sewerCanceled}، Stopped ${indicators.sewerStopped}، Closed ${indicators.sewerClosed}، فارغ ${indicators.sewerBlank} (مجموع اشتراكات الصرف ${indicators.sewerSaTotal}). عدادات — ON ${indicators.metersOn}، OFF ${indicators.metersOff}، بلا حالة ${indicators.metersNoStatus}، بلا رقم عداد ${indicators.noMeterId}، ذكية ${indicators.smartYes} / غير ذكية ${indicators.smartNo}. تصنيفات: ${Object.entries(indicators.byClass).map(([k, v]) => `${k} ${v}`).join('، ')}. اكتمال البيانات: هوية ${identityCompleteness(state.records).nationalId} · جوال ${identityCompleteness(state.records).mobile} · تاريخ ميلاد ${identityCompleteness(state.records).birthDate} · مكتمل الثلاثة ${identityCompleteness(state.records).complete} من ${state.records.length}.`,
          `Executive summary: Water — Active ${indicators.waterActive}, Pending ${indicators.waterPending}, Stopped ${indicators.waterStopped}, Canceled ${indicators.waterCanceled}, Closed ${indicators.waterClosed}, blank ${indicators.waterBlank} (total water subscriptions ${indicators.waterSaTotal}). Sewer — Active ${indicators.sewerActive}, Pending ${indicators.sewerPending}, Canceled ${indicators.sewerCanceled}, Stopped ${indicators.sewerStopped}, Closed ${indicators.sewerClosed}, blank ${indicators.sewerBlank} (total sewer subscriptions ${indicators.sewerSaTotal}). Meters — ON ${indicators.metersOn}, OFF ${indicators.metersOff}, no status ${indicators.metersNoStatus}, no meter number ${indicators.noMeterId}, smart ${indicators.smartYes} / standard ${indicators.smartNo}. Classes: ${Object.entries(indicators.byClass).map(([k, v]) => `${k} ${v}`).join(', ')}. Data completeness: national ID ${identityCompleteness(state.records).nationalId} · mobile ${identityCompleteness(state.records).mobile} · birth date ${identityCompleteness(state.records).birthDate} · all three ${identityCompleteness(state.records).complete} of ${state.records.length}.`
        )}
      </div>

      {/* تنبيهات */}
      {state.records.length > 0 && (
        <div className="rounded-2xl border border-amber-400/50 bg-amber-50 dark:bg-amber-500/10 p-4 text-xs text-amber-900 dark:text-amber-100 space-y-1.5" data-testid="customer-info-alerts">
          <button type="button" onClick={toggleAlerts} aria-expanded={alertsOpen}
            className="w-full font-extrabold flex items-center justify-between gap-2 text-start" data-testid="customer-info-alerts-toggle">
            <span className="flex items-center gap-1.5"><AlertTriangle className="w-4 h-4" /> {tr('تنبيهات تستحق المتابعة — على آخر ملف', 'Alerts to review — latest file')}{state.executionDate ? ` (${tr('تاريخ التنفيذ', 'Execution date')} ${state.executionDate})` : ''}</span>
            <span className="shrink-0 rounded-lg border border-amber-500/50 px-2.5 py-1">{alertsOpen ? tr('إخفاء التنبيهات ▲', 'Hide alerts ▲') : tr('عرض الكل ▼', 'Show all ▼')}</span>
          </button>
          {!alertsOpen && (
            <p>{tr(`قراءات قديمة ${alerts.staleRead30.length.toLocaleString('en-US')} · حسابات مكررة ${indicators.duplicateAccountIds} · عدادات مكررة ${indicators.duplicateMeterIds} — اضغط «عرض الكل» لفتحها، و«إخفاء» لطيّها.`, `Stale readings ${alerts.staleRead30.length.toLocaleString('en-US')} · duplicate accounts ${indicators.duplicateAccountIds} · duplicate meters ${indicators.duplicateMeterIds} — select “Show all” to expand or “Hide” to collapse.`)}</p>
          )}
          {alertsOpen && (<>
          {(() => { const sum = latestFileSummary(state.records, state.executionDate); return (
            <p data-testid="customer-info-latest-summary">
              {tr('ملخص آخر ملف: متوسط الكمية اليومية', 'Latest file: average daily quantity')} <strong>{sum.averageDailyQuantity.toLocaleString('en-US')}</strong> ·
              {tr('الكمية الإجمالية اليومية', 'Total daily quantity')} <strong>{sum.totalDailyQuantity.toLocaleString('en-US')}</strong> ({tr('من', 'from')} {sum.quantityRecords.toLocaleString('en-US')} {tr('سجلًا له متوسط', 'records with an average')}) ·
              {tr('عملاء عليهم مديونيات', 'Customers with debt')} <strong>{sum.debtorsCount.toLocaleString('en-US')}</strong> {tr('عميلًا بمبلغ إجمالي', 'customers; total amount')} <strong>{sum.debtorsTotal.toLocaleString('en-US')}</strong>
              {sum.dueTotal > 0 ? ` · ${tr('إجمالي المستحق', 'Total due')} ${sum.dueTotal.toLocaleString('en-US')}` : ''}.
            </p>
          ); })()}
          <p>{tr('قراءات أقدم من 30 يومًا:', 'Readings older than 30 days:')} {alerts.staleRead30.length} ({tr('أقدم من 90 يومًا:', 'older than 90 days:')} {alerts.staleRead90}، {tr('أقدم من سنة:', 'older than one year:')} {alerts.staleRead365}) · {tr('بلا تاريخ قراءة:', 'No reading date:')} {alerts.noReadDate}</p>
          <p>{tr('أرقام حساب مكررة', 'Duplicate account numbers')} ({tr('المفروض صفر — رقم الحساب لا يتشابه', 'should be zero — account numbers must be unique')}): <strong>{indicators.duplicateAccountIds}</strong> {tr('رقمًا على', 'numbers across')} {alerts.duplicateAccounts.reduce((a, g) => a + g.records.length, 0)} {tr('سجلًا', 'records')}</p>
          {alerts.duplicateAccounts.length > 0 && (
            <div className="space-y-2 max-h-72 overflow-auto" data-testid="customer-info-duplicate-accounts">
              {alerts.duplicateAccounts.slice(0, 50).map((g) => (
                <div key={g.accountId} className="rounded-xl border border-red-400/50 bg-white/60 dark:bg-slate-900/40 p-2.5 space-y-1.5">
                  <div className="font-extrabold">{tr('حساب', 'Account')} <span className="font-mono tabular-nums" dir="ltr">{g.accountId}</span> {tr(`مكرر على ${g.records.length} سجلات — اختر السجل الذي يبقى ويُدمج الباقي فيه:`, `is duplicated across ${g.records.length} records — choose which record to keep:`)}</div>
                  {g.records.map((r) => (
                    <div key={r.key} className="flex flex-wrap items-center gap-2">
                      <button type="button" className="font-bold underline" onClick={() => setEditing(r)}>{r.customerName || tr('بلا اسم', 'Unnamed')}</button>
                      <span>{tr('عداد', 'Meter')} <span className="font-mono tabular-nums" dir="ltr">{r.meterId || '—'}</span> ({r.meterStatus || '—'}) · {r.district || '—'} · {tr('مياه', 'Water')} {r.waterSaStatus || '—'}{r.manual ? ` · ${tr('يدوي', 'Manual')}` : ''}</span>
                      <button type="button" onClick={() => void mergeDuplicateAccount(g.accountId, r.key)}
                        className="rounded-lg bg-red-600 text-white px-2.5 py-1 font-bold">
                        {tr('إبقاء هذا ودمج الباقي فيه', 'Keep this and merge the others into it')}
                      </button>
                    </div>
                  ))}
                </div>
              ))}
              {alerts.duplicateAccounts.length > 50 && <p>{tr(`…و${alerts.duplicateAccounts.length - 50} رقمًا مكررًا آخر — فعّل فلتر «أرقام حساب مكررة» لعرضها كلها في الجدول.`, `…and ${alerts.duplicateAccounts.length - 50} more duplicate numbers — enable the “Duplicate account numbers” filter to show them all.`)}</p>}
            </div>
          )}
          {duplicateCustomerGroups(state.records).length > 0 && (
            <div className="space-y-2 max-h-72 overflow-auto" data-testid="customer-info-duplicate-groups">
              <div className="font-extrabold">{tr('مسجل أكثر من مرة (حساب أو عداد):', 'Duplicate records (account or meter):')} {duplicateCustomerGroups(state.records).length} {tr('مجموعة — الأحدث آخر تحديث هو الذي يبقى:', 'groups — the most recently updated record is kept:')}</div>
              {duplicateCustomerGroups(state.records).slice(0, 50).map((g) => (
                <div key={g.id} className="rounded-xl border border-red-400/50 bg-white/60 dark:bg-slate-900/40 p-2.5 space-y-1">
                  <div className="font-bold">{g.reason === 'meter' ? tr('نفس رقم العداد', 'Same meter number') : g.reason === 'both' ? tr('نفس الحساب والعداد', 'Same account and meter') : tr('نفس رقم الحساب', 'Same account number')} {tr(`على ${g.records.length} سجلات:`, `across ${g.records.length} records:`)}</div>
                  {g.records.map((r, i) => (
                    <div key={r.key} className="flex flex-wrap items-center gap-2">
                      <span>{i === 0 ? tr('✅ الأحدث (يبقى):', '✅ Newest (kept):') : tr('أقدم:', 'Older:')}</span>
                      <button type="button" className="font-bold underline" onClick={() => setEditing(r)}>{r.customerName || tr('بلا اسم', 'Unnamed')}</button>
                      <span>{tr('حساب', 'Account')} <span className="font-mono tabular-nums" dir="ltr">{r.accountId || '—'}</span> · {tr('عداد', 'Meter')} <span className="font-mono tabular-nums" dir="ltr">{r.meterId || '—'}</span> · {tr('آخر تحديث:', 'Last updated:')} {customerRecordUpdatedAt(r) ? new Date(customerRecordUpdatedAt(r)).toLocaleDateString(language === 'ar' ? 'ar-EG' : 'en-US') : (r.lastMeterReadDate || '—')}</span>
                    </div>
                  ))}
                </div>
              ))}
            </div>
          )}
          <p>{tr('أرقام عداد مكررة على أكثر من حساب:', 'Meter numbers used by multiple accounts:')} {indicators.duplicateMeterIds} {tr('رقمًا', 'numbers')} ({alerts.duplicateMeters.length} {tr('سجلًا', 'records')}) · {tr('شكاوى فاتورة عالية نشطة:', 'Active high-bill complaints:')} {indicators.highBillComplaints} · {tr('ترتيبات سداد:', 'Payment arrangements:')} {indicators.paymentArrangements}</p>
          <p>{tr(`متوسط الاستهلاك اليومي متاح لـ${indicators.dailyAverageAvailable} سجلًا، أعلى قيمة`, `Daily average consumption is available for ${indicators.dailyAverageAvailable} records; highest value`)} {indicators.dailyAverageMax ?? '—'}.</p>
          <button type="button" onClick={toggleAlerts} className="w-full rounded-lg border border-amber-500/50 px-2.5 py-1.5 font-extrabold">{tr('إخفاء التنبيهات ▲', 'Hide alerts ▲')}</button>
          </>)}
        </div>
      )}

      {/* مقارنة قبل الاعتماد */}
      {pending && (
        <div className="rounded-3xl border-2 border-sky-400 bg-sky-50 dark:bg-sky-500/10 p-4 sm:p-5 space-y-3" data-testid="customer-info-diff">
          <h3 className="font-extrabold text-slate-900 dark:text-white">{tr('المقارنة الذكية', 'Smart comparison')} — {pending.sourceName} ({pending.records.length.toLocaleString('en-US')} {tr('سجلًا', 'records')})</h3>
          {pending.diff.indicatorDelta.length > 0 && (
            <p className="text-xs font-bold text-slate-700 dark:text-slate-200">
              {tr('تغيّر المؤشرات:', 'Indicator changes:')} {pending.diff.indicatorDelta.map((d) => `${indicatorLabel(d.labelAr)}: ${d.before} ← ${d.after}`).join(' · ')}
            </p>
          )}
          <ul className="text-xs leading-6 text-slate-700 dark:text-slate-200">
            <li>{tr('سجلات جديدة:', 'New records:')} {pending.diff.added.length} · {tr('سجلات اختفت من الملف:', 'Records missing from file:')} {pending.diff.removed.length}</li>
            <li>{tr(`كتابة التغييرات فقط: سيتغيّر ${mergeCustomerImportCounted(state.records, pending.records).changed} سجلًا، ويثبت ${mergeCustomerImportCounted(state.records, pending.records).unchanged} دون إعادة كتابة (الصور والإحداثي اليدوي لا يُمسان أبدًا).`, `Only changed records are written: ${mergeCustomerImportCounted(state.records, pending.records).changed} records will change; ${mergeCustomerImportCounted(state.records, pending.records).unchanged} remain untouched (photos and manually edited coordinates are never overwritten).`)}</li>
            <li>{tr('انتقالات حالة المياه:', 'Water status transitions:')} {pending.diff.waterTransitions.length} · {tr('الصرف:', 'sewer:')} {pending.diff.sewerTransitions.length} · {tr('العداد ON/OFF:', 'meter ON/OFF:')} {pending.diff.meterTransitions.length}</li>
            <li>{tr('عدادات مستبدلة (رقم عداد تغيّر):', 'Replaced meters (meter number changed):')} {pending.diff.meterReplaced.length} · {tr('قراءات تغيّرت:', 'Changed readings:')} {pending.diff.readingChanged} · {tr('قراءات توقفت رغم ON:', 'Readings stopped despite ON status:')} {pending.diff.readingStopped.length}</li>
            <li className={pending.diff.duplicateAccounts.length ? 'font-extrabold text-red-700 dark:text-red-300' : ''}>
              {tr('أرقام حساب مكررة داخل هذا الملف:', 'Duplicate account numbers in this file:')} {pending.diff.duplicateAccounts.length} {tr('رقمًا', 'numbers')}
              {pending.diff.duplicateAccounts.length > 0
                ? ` (${pending.diff.duplicateAccounts.slice(0, 10).map((g) => `${g.accountId} ×${g.records.length}`).join(language === 'ar' ? '، ' : ', ')}${pending.diff.duplicateAccounts.length > 10 ? '…' : ''}) — ${tr('الاعتماد لا يحذف شيئًا؛ بعد الاعتماد ادمج كل مجموعة باختيارك من تنبيهات الحسابات المكررة.', 'approval does not delete anything; after approval, merge groups of your choice from the duplicate-account alerts.')}`
                : ` — ${tr('رقم الحساب فريد في الملف ✓', 'Account numbers are unique in this file ✓')}`}
            </li>
            <li>{tr('أرصدة تغيّرت:', 'Changed balances:')} {pending.diff.balanceChanged} · {tr('قفزات متوسط استهلاك يومي غير طبيعية:', 'Unusual daily-average consumption spikes:')} {pending.diff.dailyAverageSpikes.length}</li>
          </ul>
          {[
            [tr('انتقالات المياه', 'Water transitions'), pending.diff.waterTransitions],
            [tr('انتقالات الصرف', 'Sewer transitions'), pending.diff.sewerTransitions],
            [tr('انتقالات العداد', 'Meter transitions'), pending.diff.meterTransitions],
            [tr('عدادات مستبدلة', 'Replaced meters'), pending.diff.meterReplaced],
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
          {([
            [tr('سجلات جديدة', 'New records'), pending.diff.added.map((r) => `${r.accountId || r.key} · ${r.customerName} · ${tr('عداد', 'Meter')} ${r.meterId || '—'} · ${r.district || '—'}`)],
            [tr('سجلات اختفت من الملف (محذوفة)', 'Records missing from file (removed)'), pending.diff.removed.map((r) => `${r.accountId || r.key} · ${r.customerName} · ${tr('عداد', 'Meter')} ${r.meterId || '—'}`)],
            [tr('قفزات استهلاك', 'Consumption spikes'), pending.diff.dailyAverageSpikes.map((x) => `${x.record.accountId || x.record.key} · ${x.record.customerName} · ${tr('متوسط يومي', 'Daily average')} ${x.from} ← ${x.to}`)],
            [tr('قراءات توقفت رغم ON', 'Readings stopped despite ON status'), pending.diff.readingStopped.map((r) => `${r.accountId || r.key} · ${r.customerName} · ${tr('عداد', 'Meter')} ${r.meterId || '—'} · ${tr('آخر قراءة', 'Last reading')} ${r.lastMeterReadDate.slice(0, 10) || '—'}`)],
            [tr('أرصدة تغيّرت', 'Changed balances'), (pending.diff.balanceChanges ?? []).map((x) => `${x.record.accountId || x.record.key} · ${x.record.customerName} · ${tr('رصيد', 'Balance')} ${x.from ?? '—'} ← ${x.to ?? '—'}`)],
          ] as Array<[string, string[]]>).map(([title, list]) => list.length > 0 && (
            <details key={title} className="text-xs" data-testid={`customer-info-diff-list-${title}`}>
              <summary className="font-bold cursor-pointer">{title} ({list.length.toLocaleString('en-US')}) — {tr('اضغط للفتح', 'click to expand')}</summary>
              <ul className="mt-1 space-y-0.5 max-h-48 overflow-auto">
                {list.slice(0, 200).map((line, i) => <li key={i} className="font-mono tabular-nums">{line}</li>)}
                {list.length > 200 && <li>{tr(`…و${(list.length - 200).toLocaleString('en-US')} أخرى`, `…and ${(list.length - 200).toLocaleString('en-US')} more`)}</li>}
              </ul>
            </details>
          ))}
          {uploadGuardWarnings(state, pending).map((w) => (
            <p key={w} className="rounded-xl border border-red-400/60 bg-red-50 dark:bg-red-500/10 px-3 py-2 text-xs font-bold text-red-800 dark:text-red-200">{customerUploadGuardText(w, language)}</p>
          ))}
          <p className="text-xs font-bold text-red-700 dark:text-red-300">
            {tr('عدادات واقفة عن القراءة منذ 90 يومًا فأكثر في هذا الملف:', 'Meters without readings for 90+ days in this file:')} {stoppedReadingMeters(pending.records, pending.executionDate).length.toLocaleString('en-US')}
            <button type="button" disabled={busy} onClick={() => void exportStoppedReadings(pending.records, pending.executionDate, pending.sourceName)} className="ms-2 rounded-lg border border-red-500/50 px-2 py-1 font-bold disabled:opacity-50">{tr('تصديرها Excel', 'Export to Excel')}</button>
          </p>
          <p className="text-[11px] text-slate-500">{tr('الاعتماد يحافظ على الصور الثلاث والتعديلات اليدوية؛ السجلات اليدوية لا تُحذف حتى لو غابت عن الملف. الأشخاص يظهرون دائمًا من أحدث ملف بتاريخ التنفيذ داخل الملف.', 'Approval preserves all three photos and manual edits; manual records are not deleted when absent from a file. Records always come from the file with the newest execution date.')}</p>
          <div className="flex gap-2">
            <button type="button" onClick={() => void approveImport()} className="rounded-xl bg-sky-600 text-white px-4 py-2 text-xs font-bold hover:bg-sky-500">{tr('اعتماد الرفع الجديد', 'Approve new upload')}</button>
            <button type="button" onClick={() => setPending(null)} className="rounded-xl border border-slate-300 dark:border-slate-600 px-4 py-2 text-xs font-bold">{tr('إلغاء', 'Cancel')}</button>
          </div>
        </div>
      )}

      {showLastSummary && (
        <div className="rounded-2xl border border-sky-400/50 bg-sky-50 dark:bg-sky-500/10 p-4 text-xs font-bold text-sky-900 dark:text-sky-100" data-testid="customer-info-last-summary">
          {state.lastSummary || tr('لا يوجد رفع معتمد بعد.', 'No approved upload yet.')}
          {(state.snapshots?.length ?? 0) > 0 && (
            <span className="block mt-1 font-semibold">{tr('نسخ محفوظة من الرفعات:', 'Saved upload snapshots:')} {state.snapshots!.map((x) => `${x.label} (${x.executionDate || x.importedAt.slice(0, 10)})`).join(' · ')}</span>
          )}
        </div>
      )}

      {(state.snapshots?.length ?? 0) >= 2 && (() => {
        const snaps = state.snapshots!;
        const max = Math.max(...snaps.map((x) => customerIndicators(x.records).waterActive), 1);
        return (
          <div className="glass-surface rounded-3xl p-4 space-y-2" data-testid="customer-info-monthly-chart">
            <div className="text-xs font-extrabold text-slate-700 dark:text-slate-200">{tr('لوحة مؤشرات عبر الرفعات — Water Active', 'Water active across uploads')}</div>
            <div className="flex items-end gap-2 h-32">
              {snaps.map((x, i) => {
                const ind = customerIndicators(x.records);
                return (
                  <div key={i} className="flex-1 flex flex-col items-center gap-1 min-w-0">
                    <span className="text-[10px] font-mono font-bold">{ind.waterActive}</span>
                    <div className="w-full rounded-t-lg bg-sky-500/80" style={{ height: `${Math.max(4, (ind.waterActive / max) * 90)}px` }} />
                    <span className="text-[10px] truncate w-full text-center">{x.executionDate || x.importedAt.slice(0, 10)}</span>
                  </div>
                );
              })}
            </div>
          </div>
        );
      })()}

      {state.records.length > 0 && (() => {
        const follow = followUpPriority(state.records, state.executionDate);
        const smartStale = follow.filter((f) => f.reasons.includes('عداد ذكي لا يرسل')).length;
        return follow.length > 0 ? (
          <details className="rounded-2xl border border-orange-400/50 bg-orange-50 dark:bg-orange-500/10 p-4 text-xs text-orange-900 dark:text-orange-100" data-testid="customer-info-followup">
            <summary className="font-extrabold cursor-pointer">{tr(`أولوية متابعة تلقائية: ${follow.length} سجلًا (منها عداد ذكي لا يرسل: ${smartStale})`, `Automatic follow-up priority: ${follow.length} records (including ${smartStale} smart meters not reporting)`)}</summary>
            <ul className="mt-2 space-y-1 max-h-56 overflow-auto">
              {follow.slice(0, 100).map((f) => (
                <li key={f.record.key}>
                  <button type="button" className="font-bold underline" onClick={() => setEditing(f.record)}>{f.record.customerName || f.record.accountId}</button>
                  {' '}· {tr('عداد', 'Meter')} {f.record.meterId || '—'} · {f.reasons.map((reason) => customerFollowUpReasonText(reason, language)).join(language === 'ar' ? '، ' : ', ')}
                </li>
              ))}
            </ul>
          </details>
        ) : null;
      })()}

      {districts.length >= 2 && (
        <div className="glass-surface rounded-3xl p-4 space-y-2 text-xs" data-testid="customer-info-district-compare">
          <div className="font-extrabold text-slate-700 dark:text-slate-200">{tr('مقارنة حيين/منطقتين', 'Compare two districts/areas')}</div>
          <div className="flex flex-wrap gap-2">
            {[compareA, compareB].map((val, i) => (
              <select key={i} value={val} onChange={(e) => (i === 0 ? setCompareA : setCompareB)(e.target.value)}
                className="rounded-lg border border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-900 px-2 py-1.5">
                <option value="">{tr('اختر حيًا…', 'Select a district…')}</option>
                {districts.map((d) => <option key={d} value={d}>{d}</option>)}
              </select>
            ))}
          </div>
          {compareA && compareB && [compareA, compareB].map((d) => {
            const ind = customerIndicators(state.records.filter((r) => r.district === d));
            return <p key={d} className="font-semibold">{tr(`${d}: إجمالي ${ind.total} · Water Active ${ind.waterActive} · Sewer Active ${ind.sewerActive} · عدادات ON ${ind.metersOn} · بلا عداد ${ind.noMeterId}`, `${d}: Total ${ind.total} · Water active ${ind.waterActive} · Sewer active ${ind.sewerActive} · Meters ON ${ind.metersOn} · No meter ${ind.noMeterId}`)}</p>;
          })}
        </div>
      )}

      {(state.trash?.length ?? 0) > 0 && (
        <details className="glass-surface rounded-3xl p-4 text-xs" data-testid="customer-info-trash">
          <summary className="font-extrabold cursor-pointer text-slate-700 dark:text-slate-200">{tr('سلة المهملات', 'Trash')} ({state.trash!.length})</summary>
          <ul className="mt-2 space-y-1.5">
            {state.trash!.map((t) => (
              <li key={t.record.key} className="flex flex-wrap items-center gap-2">
                <span className="font-bold">{t.record.customerName || t.record.accountId || t.record.meterId}</span>
                <span className="opacity-60">{tr('حُذف', 'Deleted')} {t.deletedAt.slice(0, 16).replace('T', ' ')}</span>
                <button type="button" onClick={() => void restoreFromTrash(t.record.key)} className="rounded-lg bg-emerald-600 text-white px-2.5 py-1 font-bold">{tr('استرجاع', 'Restore')}</button>
              </li>
            ))}
          </ul>
        </details>
      )}

      {(state.auditLog?.length ?? 0) > 0 && (
        <details className="glass-surface rounded-3xl p-4 text-xs" data-testid="customer-info-audit">
          <summary className="font-extrabold cursor-pointer text-slate-700 dark:text-slate-200">{tr('سجل التعديلات', 'Change log')} ({state.auditLog!.length})</summary>
          <ul className="mt-2 space-y-1 max-h-48 overflow-auto text-slate-600 dark:text-slate-300">
            {state.auditLog!.map((a, i) => <li key={i}><span className="font-mono tabular-nums">{a.at.slice(0, 16).replace('T', ' ')}</span> · {a.who} · {a.what}</li>)}
          </ul>
        </details>
      )}

      {timeline && (
        <div className="glass-surface rounded-3xl p-4 sm:p-5 space-y-3" data-testid="customer-info-timeline">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h3 className="font-extrabold text-slate-900 dark:text-white">{tr('التقرير الزمني — ما حصل من فترة لفترة', 'Timeline report — changes over time')}</h3>
            <button type="button" onClick={() => {
              const html = buildTimelinePresentationHtml(timeline);
              const url = URL.createObjectURL(new Blob([html], { type: 'text/html;charset=utf-8' }));
              const a = document.createElement('a');
              a.href = url;
              a.download = `${tr('تقرير استعراضي - العملاء والعدادات', 'Customer and meter presentation report')} - ${new Date().toISOString().slice(0, 10)}.html`;
              a.click();
              URL.revokeObjectURL(url);
            }} className="inline-flex items-center gap-1.5 rounded-xl bg-indigo-600 text-white px-3.5 py-2 text-xs font-bold hover:bg-indigo-500">
              <Download className="w-4 h-4" /> {tr('تصدير عرض تقديمي', 'Export presentation')}
            </button>
          </div>
          <p className="text-[11px] text-slate-500">{tr('الترتيب والإحصائيات بتاريخ تنفيذ كل ملف (Execution Date) من داخله، لا بتاريخ الرفع. يعرض أحدث فترتين افتراضيًا حتى لا تطول الصفحة — وسّع عند الحاجة.', 'Ordering and statistics use each file’s internal execution date, not its upload date. The two latest periods are shown by default; expand when needed.')}</p>
          <div className="flex flex-wrap items-center gap-2 text-xs font-bold" data-testid="customer-info-timeline-controls">
            <span>{tr('المعروض', 'Showing')} {Math.min(timelineVisible, timeline.length).toLocaleString('en-US')} {tr('من', 'of')} {timeline.length.toLocaleString('en-US')} {tr('فترة (الأحدث)', 'periods (newest first)')}</span>
            {timelineVisible < timeline.length && (
              <>
                <button type="button" className="rounded-lg border border-indigo-400 text-indigo-700 dark:text-indigo-300 px-3 py-1.5"
                  onClick={() => setTimelineVisible((v) => Math.min(timeline.length, v + 2))}>
                  {tr('عرض فترتين أقدم', 'Show two older periods')}
                </button>
                <button type="button" className="rounded-lg border border-indigo-400 text-indigo-700 dark:text-indigo-300 px-3 py-1.5"
                  onClick={() => setTimelineVisible(timeline.length)}>
                  {tr('عرض كل الفترات', 'Show all periods')}
                </button>
              </>
            )}
            {timelineVisible > 2 && (
              <button type="button" className="rounded-lg border border-slate-300 dark:border-slate-600 px-3 py-1.5"
                onClick={() => setTimelineVisible(2)}>
                {tr('طي — أحدث فترتين فقط', 'Collapse — latest two only')}
              </button>
            )}
          </div>
          {visibleTimelineEntries(timeline, timelineVisible).map((t) => { const i = timeline.indexOf(t); return (
            <div key={`${t.label}-${i}`} className="rounded-2xl border border-slate-200 dark:border-slate-700 p-3.5 text-xs leading-6 text-slate-700 dark:text-slate-200">
              <div className="font-extrabold text-sm text-slate-900 dark:text-white">{t.executionDate || t.label}</div>
              <div>{tr(`إجمالي ${t.indicators.total} · Water Active ${t.indicators.waterActive} · Water Pending (منتظر استكمال بيانات) ${t.indicators.waterPending} · Sewer Active ${t.indicators.sewerActive} · Sewer Pending ${t.indicators.sewerPending} · عدادات ON ${t.indicators.metersOn} / OFF ${t.indicators.metersOff} · بلا عداد ${t.indicators.noMeterId}`, `Total ${t.indicators.total} · Water active ${t.indicators.waterActive} · Water pending ${t.indicators.waterPending} · Sewer active ${t.indicators.sewerActive} · Sewer pending ${t.indicators.sewerPending} · Meters ON ${t.indicators.metersOn} / OFF ${t.indicators.metersOff} · No meter ${t.indicators.noMeterId}`)}</div>
              {t.diffFromPrevious ? (
                <div>
                  {tr(`منذ الفترة السابقة: جديد ${t.diffFromPrevious.added.length} · اختفى ${t.diffFromPrevious.removed.length} · انتقالات مياه ${t.diffFromPrevious.waterTransitions.length} · صرف ${t.diffFromPrevious.sewerTransitions.length} · عداد ON/OFF ${t.diffFromPrevious.meterTransitions.length} · عدادات مستبدلة ${t.diffFromPrevious.meterReplaced.length} · قراءات تغيّرت ${t.diffFromPrevious.readingChanged} · توقفت ${t.diffFromPrevious.readingStopped.length} · أرصدة تغيّرت ${t.diffFromPrevious.balanceChanged} · قفزات استهلاك ${t.diffFromPrevious.dailyAverageSpikes.length}`, `Since previous period: ${t.diffFromPrevious.added.length} added · ${t.diffFromPrevious.removed.length} removed · water transitions ${t.diffFromPrevious.waterTransitions.length} · sewer transitions ${t.diffFromPrevious.sewerTransitions.length} · meter ON/OFF transitions ${t.diffFromPrevious.meterTransitions.length} · replaced meters ${t.diffFromPrevious.meterReplaced.length} · readings changed ${t.diffFromPrevious.readingChanged} · stopped ${t.diffFromPrevious.readingStopped.length} · balances changed ${t.diffFromPrevious.balanceChanged} · consumption spikes ${t.diffFromPrevious.dailyAverageSpikes.length}`)}
                  {t.diffFromPrevious.indicatorDelta.length > 0 && <> · {tr('المؤشرات:', 'Indicators:')} {t.diffFromPrevious.indicatorDelta.map((d) => `${indicatorLabel(d.labelAr)} ${d.before}←${d.after}`).join(language === 'ar' ? '، ' : ', ')}</>}
                </div>
              ) : <div>{tr('الفترة الأولى — أساس المقارنة.', 'First period — comparison baseline.')}</div>}
            </div>
          ); })}
          <p className="text-[11px] text-slate-500">{tr('التقرير تحليلي فقط ولا يكتب فوق بياناتك أو صورك أو إحداثياتك اليدوية. زر «PDF العملاء» يصدّره منفصلًا.', 'This report is analytical only and does not overwrite data, photos, or manually entered coordinates. Use “Customer PDF” to export it separately.')}</p>
        </div>
      )}

      {coordSummary && (
        <div className="rounded-2xl border border-violet-400/50 bg-violet-50 dark:bg-violet-500/10 p-4 text-xs font-bold text-violet-900 dark:text-violet-100" data-testid="customer-info-coord-summary">{coordSummary}</div>
      )}

      {genericPending && (
        <div className="rounded-2xl border-2 border-fuchsia-400 bg-fuchsia-50 dark:bg-fuchsia-500/10 p-4 space-y-2" data-testid="customer-info-generic-preview">
          <div className="text-sm font-extrabold text-fuchsia-900 dark:text-fuchsia-100">
            {tr('معاينة', 'Preview')} «{genericPending.fileName}»{genericPending.viaAi ? tr(' — مطابقة الأعمدة بالذكاء (متحقق منها محليًا)', ' — AI column matching (validated locally)') : tr(' — أعمدة مكتشفة محليًا', ' — columns detected locally')} {tr('قبل التطبيق على الموجود', 'before applying to existing records')}
          </div>
          <div className="text-xs font-bold text-slate-700 dark:text-slate-200">{genericPending.mappingText}</div>
          <div className="text-xs font-bold text-slate-700 dark:text-slate-200">{genericPending.preview}. {tr('الصور والتعديلات اليدوية لن تُمس، ويمكن التراجع بعد التطبيق.', 'Photos and manual edits will be preserved; the import can be undone.')}</div>
          <div className="flex gap-2">
            <button type="button" onClick={() => void confirmGenericImport()} className="rounded-xl bg-fuchsia-600 text-white px-4 py-2 text-xs font-bold" data-testid="customer-info-generic-confirm">{tr('تطبيق على الموجود', 'Apply to existing records')}</button>
            <button type="button" onClick={() => setGenericPending(null)} className="rounded-xl border border-slate-300 dark:border-slate-600 px-4 py-2 text-xs font-bold">{tr('إلغاء', 'Cancel')}</button>
          </div>
        </div>
      )}

      {aiSummary && (
        <div className="rounded-2xl border border-fuchsia-400/50 bg-fuchsia-50 dark:bg-fuchsia-500/10 p-4 text-sm font-semibold whitespace-pre-wrap text-fuchsia-950 dark:text-fuchsia-50" data-testid="customer-info-ai-summary-text">
          <div className="font-extrabold mb-1">{tr('ملخص الذكاء (من مؤشرات أحدث ملف', 'AI summary (from latest file indicators')}{state.executionDate ? ` — ${state.executionDate}` : ''})</div>
          {aiSummary}
        </div>
      )}

      {showMap && (() => {
        const pts = filtered.filter((r) => r.coords);
        if (pts.length === 0) return <div className="glass-surface rounded-3xl p-6 text-center text-sm text-slate-500">{tr('لا إحداثيات في النتائج الحالية — ارفع ملف العملاء (XYZ) أو استورد ملف إحداثيات.', 'No coordinates in the current results — upload a customer file (XYZ) or import a coordinates file.')}</div>;
        const byKey = new Map(pts.map((r) => [r.key, r]));
        return (
          <div className="glass-surface rounded-3xl p-4 space-y-2" data-testid="customer-info-map">
            <div className="text-xs font-bold text-slate-600 dark:text-slate-300">
              {tr(`خريطة قمر صناعي لمواقع العدادات (${pts.length.toLocaleString('en-US')} نقطة من النتائج المفلترة) — اسحب للتحريك وعجلة الفأرة أو الأزرار للتقريب، واضغط نقطة لفتح السجل وتعديل إحداثيه يدويًا؛ التعديل اليدوي محفوظ ولا يضيع عند رفع ملف جديد.`, `Satellite map of meter locations (${pts.length.toLocaleString('en-US')} points from filtered results) — drag to pan, use the mouse wheel or controls to zoom, and select a point to open its record and edit coordinates. Manual edits are saved and preserved across uploads.`)}
            </div>
            <SatelliteMeterMap
              points={pts.map((r) => {
                const shown = repairCoords(r.coords)!;
                return {
                key: r.key,
                lat: shown.lat,
                lng: shown.lng,
                manual: r.coords!.source === 'manual',
                color: r.coords!.source === 'manual' ? '#7c3aed' : r.meterStatus === 'ON' ? '#059669' : '#64748b',
                radius: r.coords!.source === 'manual' ? 5 : 3.5,
                title: `${r.customerName} · ${r.meterId} · ${shown.lat.toFixed(6)}, ${shown.lng.toFixed(6)}${shown.corrected ? ` · ${tr('صُحّح (كان مقروءًا بالعكس)', 'corrected (coordinates were reversed)')}` : ''}`,
                };
              })}
              onPointClick={(key) => { const rec = byKey.get(key); if (rec) setEditing(rec); }}
            />
            <div className="text-[11px] text-slate-500">{tr('أخضر: عداد ON · رمادي: غير ذلك · بنفسجي: إحداثي معدّل يدويًا أو مجموعة عدادات مجمّعة (اضغطها للتقريب)', 'Green: meter ON · gray: other status · purple: manually edited coordinate or clustered meters (select to zoom)')}</div>
            <div className="flex flex-wrap items-center gap-2">
              <button type="button" disabled={Boolean(placeBusy)} onClick={() => void proposePlaceNames(pts)}
                className="rounded-xl bg-teal-600 text-white px-3 py-2 text-xs font-bold disabled:opacity-50">
                {tr('ملء الحي والشارع الناقصين من الخريطة', 'Fill missing district and street from map')}
              </button>
              {placeBusy && <span className="text-xs font-bold text-teal-700 dark:text-teal-300">{placeBusy}</span>}
              <span className="text-[11px] text-slate-500">{tr('يجلب الحقول الناقصة فقط لتقليل الطلبات، من OpenStreetMap بالعربي؛ تظهر للموافقة قبل الحفظ ولا يكتب فوق القيم اليدوية. الحقول الممتلئة لا تُحدّث تلقائيًا.', 'Only missing fields are requested from OpenStreetMap to reduce requests. Suggestions require approval before saving and never overwrite manual values; filled fields are not updated automatically.')}</span>
            </div>
            {placeProposals && placeProposals.length > 0 && (
              <div className="rounded-2xl border border-teal-400/50 bg-teal-50 dark:bg-teal-500/10 p-3 space-y-2" data-testid="customer-info-place-proposals">
                <div className="flex flex-wrap items-center gap-2 text-xs font-extrabold">
                  <span>{tr(`تسمية الخريطة المقترحة (${placeProposals.length.toLocaleString('en-US')} سجلًا) — وافق على اللي يعجبك:`, `Suggested map labels (${placeProposals.length.toLocaleString('en-US')} records) — approve the ones you want:`)}</span>
                  <button type="button" className="rounded-lg border border-teal-500 px-2 py-1 font-bold" onClick={() => setPlaceApproved(new Set(placeProposals.map((x) => x.key)))}>{tr('موافقة على الكل', 'Approve all')}</button>
                  <button type="button" className="rounded-lg border border-slate-400 px-2 py-1 font-bold" onClick={() => setPlaceApproved(new Set())}>{tr('إلغاء الكل', 'Clear all')}</button>
                  <button type="button" className="rounded-lg bg-emerald-600 text-white px-3 py-1.5 font-bold" onClick={() => void applyApprovedPlaceNames()}>{tr('حفظ الموافق عليه', 'Save approved')} ({placeApproved.size.toLocaleString('en-US')})</button>
                  <button type="button" className="rounded-lg border border-slate-400 px-2 py-1 font-bold" onClick={() => setPlaceProposals(null)}>{tr('إغلاق دون حفظ', 'Close without saving')}</button>
                </div>
                <div className="max-h-64 overflow-auto space-y-1 text-xs">
                  {placeProposals.slice(0, 200).map((x) => (
                    <label key={x.key} className="flex flex-wrap items-center gap-2 rounded-xl bg-white/70 dark:bg-slate-800/70 px-2 py-1.5">
                      <input type="checkbox" checked={placeApproved.has(x.key)}
                        onChange={(e) => setPlaceApproved((prev) => { const next = new Set(prev); if (e.target.checked) next.add(x.key); else next.delete(x.key); return next; })} />
                      <span className="font-bold">{x.customerName || x.meterId}</span>
                      <span>{tr('الحي:', 'District:')} {x.currentDistrict || '—'} ← <b>{x.proposedDistrict || '—'}</b>{x.districtLocked ? ` (${tr('يدوي، محفوظ', 'manual, protected')})` : ''}</span>
                      <span>{tr('الشارع:', 'Street:')} {x.currentStreet || '—'} ← <b>{x.proposedStreet || '—'}</b>{x.streetLocked ? ` (${tr('يدوي، محفوظ', 'manual, protected')})` : ''}</span>
                      {x.area && <span className="text-slate-500">{tr('المنطقة:', 'Area:')} {x.area}</span>}
                    </label>
                  ))}
                  {placeProposals.length > 200 && <p className="text-slate-500">{tr(`و${(placeProposals.length - 200).toLocaleString('en-US')} سجلًا آخر — «موافقة على الكل» تشملهم.`, `And ${(placeProposals.length - 200).toLocaleString('en-US')} more records — “Approve all” includes them.`)}</p>}
                </div>
              </div>
            )}
          </div>
        );
      })()}

      {/* تعديل جماعي: عدة أعمدة لعدة صفوف بعد الفلاتر */}
      <div className="glass-surface rounded-3xl p-3 space-y-2 text-xs" data-testid="customer-info-bulk-edit">
        <div className="flex flex-wrap items-center gap-2">
          <span className="font-extrabold">{tr('تعديل جماعي: محدد', 'Bulk edit: selected')} {selectedKeys.size.toLocaleString('en-US')} صفًا</span>
          <button type="button" className="rounded-lg border border-slate-300 dark:border-slate-600 px-2 py-1.5 font-bold"
            onClick={() => setSelectedKeys(new Set(filtered.map((r) => r.key)))}>
            {tr('تحديد كل نتائج الفلتر', 'Select all filtered results')} ({filtered.length.toLocaleString('en-US')})
          </button>
          {[20, 100].map((n) => (
            <button key={n} type="button" className="rounded-lg border border-slate-300 dark:border-slate-600 px-2 py-1.5 font-bold"
              onClick={() => setSelectedKeys(new Set(filtered.slice(0, n).map((r) => r.key)))}>
              {tr(`تحديد أول ${n} من الفلتر`, `Select first ${n} filtered`)}
            </button>
          ))}
          <button type="button" className="rounded-lg border border-slate-300 dark:border-slate-600 px-2 py-1.5 font-bold"
            onClick={() => setSelectedKeys(new Set(pageRecords.map((r) => r.key)))}>
            {tr('تحديد الصفحة', 'Select page')} ({pageRecords.length.toLocaleString('en-US')})
          </button>
          <button type="button" className="rounded-lg border border-slate-300 dark:border-slate-600 px-2 py-1.5 font-bold"
            onClick={() => { setSelectedKeys(new Set()); lastSelectedIndexRef.current = null; }}>
            {tr('إلغاء التحديد', 'Clear selection')}
          </button>
          <span className="text-slate-500">{tr('تلميح: Shift + تحديد صف يحدد كل الصفوف بينهما.', 'Tip: Shift-click a row to select every row between.')}</span>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {bulkUpdates.map((u, idx) => (
            <span key={idx} className="inline-flex items-center gap-1.5 rounded-xl border border-violet-300/60 dark:border-violet-700/60 px-2 py-1">
              <select value={u.field} aria-label={tr('عمود التعديل الجماعي', 'Bulk edit column')}
                onChange={(e) => setBulkUpdates((prev) => prev.map((x, i) => i === idx ? { ...x, field: e.target.value as BulkEditableField } : x))}
                className="rounded-lg border border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-800 px-2 py-1.5 font-bold">
                <option value="district">{tr('الحي', 'District')}</option>
                <option value="street">{tr('الشارع', 'Street')}</option>
                <option value="branch">{tr('الفرع', 'Branch')}</option>
                <option value="meterStatus">{tr('حالة العداد', 'Meter status')}</option>
                <option value="waterSaStatus">{tr('حالة المياه', 'Water status')}</option>
                <option value="sewerSaStatus">{tr('حالة الصرف', 'Sewer status')}</option>
                <option value="customerClass">{tr('تصنيف العميل', 'Customer class')}</option>
                <option value="smartMeter">{tr('عداد ذكي', 'Smart meter')}</option>
              </select>
              <input value={u.value} aria-label={tr('القيمة الجديدة', 'New value')}
                onChange={(e) => setBulkUpdates((prev) => prev.map((x, i) => i === idx ? { ...x, value: e.target.value } : x))}
                placeholder={tr('القيمة الجديدة', 'New value')}
                className="rounded-lg border border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-800 px-2 py-1.5 font-bold min-w-36" />
              {bulkUpdates.length > 1 && (
                <button type="button" aria-label={tr('حذف عمود التعديل', 'Remove edit column')} className="font-extrabold text-red-600 px-1"
                  onClick={() => setBulkUpdates((prev) => prev.filter((_, i) => i !== idx))}>×</button>
              )}
            </span>
          ))}
          <button type="button" className="rounded-lg border border-violet-400 text-violet-700 dark:text-violet-300 px-2.5 py-1.5 font-bold"
            onClick={() => setBulkUpdates((prev) => {
              const used = new Set(prev.map((x) => x.field));
              const nextField = (['street', 'branch', 'meterStatus', 'waterSaStatus', 'sewerSaStatus', 'customerClass', 'smartMeter', 'district'] as BulkEditableField[])
                .find((f) => !used.has(f)) ?? 'district';
              return [...prev, { field: nextField, value: '' }];
            })}>
            {tr('+ عمود آخر', '+ Add another column')}
          </button>
          <button type="button"
            disabled={busy || selectedKeys.size === 0 || !bulkUpdates.some((u) => u.value.trim())}
            className="rounded-lg bg-violet-600 text-white px-3 py-1.5 font-bold disabled:opacity-50"
            onClick={() => {
              const updates: Partial<Record<BulkEditableField, string>> = {};
              for (const u of bulkUpdates) if (u.value.trim()) updates[u.field] = u.value.trim();
              const label = Object.entries(updates).map(([f, v]) => `${f}=«${v}»`).join('، ');
              if (!window.confirm(`تعديل ${selectedKeys.size} صفًا دفعة واحدة (${label})؟`)) return;
              const { records: next, changed } = bulkEditCustomerRecordsMulti(state.records, selectedKeys, updates);
              void persist(withAudit({ ...state, records: next }, `تعديل جماعي متعدد الأعمدة (${label}) لـ${changed} سجلًا`));
              onNotify?.('success', tr(`تم تعديل ${changed.toLocaleString('en-US')} صفًا في ${Object.keys(updates).length} عمود/أعمدة دفعة واحدة.`, `Updated ${changed.toLocaleString('en-US')} rows across ${Object.keys(updates).length} column(s).`));
              setSelectedKeys(new Set());
              lastSelectedIndexRef.current = null;
              setBulkUpdates([{ field: 'district', value: '' }]);
            }}>
            {tr('طبّق كل الأعمدة على المحدد', 'Apply all columns to selection')}
          </button>
        </div>
      </div>

      {/* أعمدة الجدول: ترتيب/إخفاء/فرز محفوظة */}
      <details className="glass-surface rounded-3xl p-3 text-xs" data-testid="customer-info-columns">
        <summary className="font-extrabold cursor-pointer">{tr('أعمدة الجدول — ترتيب وإخفاء وفرز (محفوظة على الجهاز)', 'Table columns — reorder, hide, and sort (saved on this device)')}</summary>
        <div className="mt-2 flex flex-wrap gap-2">
          {columnOrder.map((id, idx) => {
            const col = CUSTOMER_COLUMNS.find((c) => c.id === id)!;
            const hidden = hiddenColumns.includes(id);
            return (
              <span key={id} className="inline-flex items-center gap-1 rounded-xl border border-slate-300 dark:border-slate-600 px-2 py-1">
                <label className="inline-flex items-center gap-1 font-bold cursor-pointer">
                  <input type="checkbox" checked={!hidden} onChange={(e) =>
                    setHiddenColumns((prev) => e.target.checked ? prev.filter((x) => x !== id) : [...prev, id])} />
                  {columnLabel(id)}
                </label>
                <button type="button" aria-label={`تقديم عمود ${columnLabel(id)}`} disabled={idx === 0}
                  className="font-extrabold disabled:opacity-30"
                  onClick={() => setColumnOrder((prev) => { const n = [...prev]; [n[idx - 1], n[idx]] = [n[idx], n[idx - 1]]; return n; })}>↑</button>
                <button type="button" aria-label={`تأخير عمود ${columnLabel(id)}`} disabled={idx === columnOrder.length - 1}
                  className="font-extrabold disabled:opacity-30"
                  onClick={() => setColumnOrder((prev) => { const n = [...prev]; [n[idx + 1], n[idx]] = [n[idx], n[idx + 1]]; return n; })}>↓</button>
              </span>
            );
          })}
          <button type="button" className="rounded-xl border border-slate-300 dark:border-slate-600 px-3 py-1 font-bold"
            onClick={() => { setColumnOrder(CUSTOMER_COLUMNS.map((c) => c.id)); setHiddenColumns([]); setSortState(null); }}>
            {tr('إعادة الأعمدة والفرز للافتراضي', 'Reset columns and sorting')}
          </button>
        </div>
        <p className="mt-1 text-slate-500">{tr('الفرز: اضغط عنوان أي عمود في الجدول (تصاعدي/تنازلي) ويُحفظ مع الترتيب والإخفاء.', 'Sorting: click any table header to sort ascending/descending. Sort order and hidden columns are saved.')}</p>
      </details>

      {/* الجدول + أعمدة الصور */}
      {state.records.length === 0 ? (
        <div className="glass-surface rounded-3xl p-8 text-center text-sm text-slate-500">
          {tr('ارفع ملف Customer Information Details لبدء القالب؛ سيتم اكتشاف صف العناوين تلقائيًا.', 'Upload a Customer Information Details file to begin; the header row will be detected automatically.')}
        </div>
      ) : (
        <div className="glass-surface rounded-3xl p-3 sm:p-4 overflow-x-auto">
          <table className="w-full text-xs min-w-[980px]" data-testid="customer-info-table">
            <thead>
              <tr className="text-slate-500 dark:text-slate-400 border-b border-slate-200 dark:border-slate-700">
                <th className="py-2 px-2"><input type="checkbox" aria-label={tr('تحديد الصفحة', 'Select page')}
                  checked={pageRecords.length > 0 && pageRecords.every((r) => selectedKeys.has(r.key))}
                  onChange={(e) => setSelectedKeys(e.target.checked ? new Set(pageRecords.map((r) => r.key)) : new Set())} /></th>
                {columnOrder.filter((id) => !hiddenColumns.includes(id)).flatMap((id) => {
                  const col = CUSTOMER_COLUMNS.find((c) => c.id === id)!;
                  const sortMark = sortState?.id === id ? (sortState.dir === 1 ? ' ↑' : ' ↓') : '';
                      const header = (label: string, key: string) => (
                    <th key={key} className="py-2 px-2 text-start font-bold whitespace-nowrap">
                      <button type="button" className="font-bold" title={tr('اضغط للفرز', 'Click to sort')}
                        onClick={() => { setSortState((prev) => prev?.id === id ? { id, dir: prev.dir === 1 ? -1 : 1 } : { id, dir: 1 }); setPage(0); }}>
                        {label}{sortMark}
                      </button>
                    </th>
                  );
                  if (id === 'replaced') return Array.from({ length: replacedMeterColumnCount(state.records) }, (_, i) => header(tr(`العداد المستبدل ${i + 1}`, `Replaced meter ${i + 1}`), `replaced-${i}`));
                  if (id === 'photos') return PHOTO_FIELDS.map((f) => header(photoLabel(f.key), `photo-${f.key}`));
                  return [header(columnLabel(id), id)];
                })}
                <th className="py-2 px-2" />
              </tr>
            </thead>
            <tbody>
              {pageRecords.map((r) => (
                <tr key={r.key} className="border-b border-slate-100 dark:border-slate-800 align-middle hover:bg-sky-50/60 dark:hover:bg-sky-500/5">
                  <td className="py-2 px-2"><input type="checkbox" aria-label={tr('تحديد السجل', 'Select record')} checked={selectedKeys.has(r.key)}
                    onChange={(e) => {
                      const idx = sortedFiltered.findIndex((x) => x.key === r.key);
                      const anchor = lastSelectedIndexRef.current;
                      const shift = (e.nativeEvent as MouseEvent).shiftKey;
                      setSelectedKeys((prev) => {
                        const next = new Set(prev);
                        if (shift && anchor !== null && idx >= 0) {
                          const [from, to] = anchor < idx ? [anchor, idx] : [idx, anchor];
                          for (let i = from; i <= to; i++) {
                            if (e.target.checked) next.add(sortedFiltered[i].key); else next.delete(sortedFiltered[i].key);
                          }
                        } else if (e.target.checked) next.add(r.key); else next.delete(r.key);
                        return next;
                      });
                      if (idx >= 0) lastSelectedIndexRef.current = idx;
                    }} /></td>
                  {columnOrder.filter((id) => !hiddenColumns.includes(id)).flatMap((id) => {
                    switch (id) {
                      case 'account': return [<td key={id} className="py-2 px-2 font-mono tabular-nums font-bold" dir="ltr">{r.accountId || '—'}</td>];
                      case 'customer': return [<td key={id} className="py-2 px-2 font-semibold text-slate-800 dark:text-slate-100">{r.customerName || '—'}{r.manual ? ' ✎' : ''}</td>];
                      case 'districtStreet': return [(
                        <td key={id} className="py-2 px-2">
                          <span className="flex flex-col gap-1 min-w-32">
                            <input key={`d-${r.key}-${r.district}`} defaultValue={r.district} aria-label={tr('الحي — عدّل في الصف نفسه', 'District — edit in this row')}
                              title={tr('الحي: عدّل هنا واضغط Enter أو اخرج من الخانة للحفظ', 'District: edit here, then press Enter or leave the field to save')}
                              className="rounded-md border border-transparent hover:border-slate-300 focus:border-sky-400 bg-transparent px-1.5 py-0.5 font-semibold focus:outline-none"
                              onKeyDown={(e) => { if (e.key === 'Enter') (e.target as HTMLInputElement).blur(); }}
                              onBlur={(e) => {
                                const v = e.target.value.trim();
                                if (v === r.district) return;
                                const { records: next } = bulkEditCustomerRecords(state.records, new Set([r.key]), 'district', v);
                                void persist(withAudit({ ...state, records: next }, `تعديل حي ${r.accountId || r.customerName} إلى «${v}» من الصف`));
                              }} />
                            <input key={`s-${r.key}-${r.street}`} defaultValue={r.street} aria-label={tr('الشارع — عدّل في الصف نفسه', 'Street — edit in this row')}
                              placeholder={tr('الشارع…', 'Street…')}
                              title={tr('الشارع: عدّل هنا واضغط Enter أو اخرج من الخانة للحفظ (محمي من الاستيراد)', 'Street: edit here, then press Enter or leave the field to save (protected from imports)')}
                              className="rounded-md border border-transparent hover:border-slate-300 focus:border-sky-400 bg-transparent px-1.5 py-0.5 text-slate-500 focus:outline-none"
                              onKeyDown={(e) => { if (e.key === 'Enter') (e.target as HTMLInputElement).blur(); }}
                              onBlur={(e) => {
                                const v = e.target.value.trim();
                                if (v === r.street) return;
                                const { records: next } = bulkEditCustomerRecords(state.records, new Set([r.key]), 'street', v);
                                void persist(withAudit({ ...state, records: next }, `تعديل شارع ${r.accountId || r.customerName} إلى «${v}» من الصف`));
                              }} />
                          </span>
                        </td>
                      )];
                      case 'meter': return [<td key={id} className="py-2 px-2 font-mono tabular-nums" dir="ltr">{r.meterId || '—'}</td>];
                      case 'replaced': return Array.from({ length: replacedMeterColumnCount(state.records) }, (_, i) => {
                        const rep = r.replacedMeters?.[i];
                        return (
                          <td key={`replaced-${i}`} className="py-2 px-2 font-mono tabular-nums whitespace-nowrap" dir="ltr" title={rep ? `${tr('استُبدل بتاريخ', 'Replaced on')} ${rep.replacedAt}` : undefined}>
                            {rep ? <>{rep.meterId}<span className="block text-[10px] text-slate-500">{rep.replacedAt}</span></> : '—'}
                          </td>
                        );
                      });
                      case 'meterStatus': return [<td key={id} className="py-2 px-2 font-bold">{r.meterStatus || '—'}{r.smartMeter === 'Y' ? ` · ${tr('ذكي', 'Smart')}` : ''}</td>];
                      case 'water': return [<td key={id} className="py-2 px-2">{r.waterSaStatus || '—'}</td>];
                      case 'sewer': return [<td key={id} className="py-2 px-2">{r.sewerSaStatus || '—'}</td>];
                      case 'lastRead': return [<td key={id} className="py-2 px-2 font-mono tabular-nums whitespace-nowrap">{r.lastMeterReadDate.slice(0, 10) || '—'}</td>];
                      case 'balance': return [<td key={id} className="py-2 px-2 font-mono tabular-nums">{r.currentBalance ?? '—'}</td>];
                      case 'nationalId': return [<td key={id} className="py-2 px-2 font-mono tabular-nums" dir="ltr"><button type="button" title={tr('اضغط للإظهار/الإخفاء', 'Click to show/hide')} onClick={() => toggleReveal(`${r.key}:id`)}>{maskValue(`${r.key}:id`, r.nationalId)}</button></td>];
                      case 'mobile': return [<td key={id} className="py-2 px-2 font-mono tabular-nums" dir="ltr"><button type="button" title={tr('اضغط للإظهار/الإخفاء', 'Click to show/hide')} onClick={() => toggleReveal(`${r.key}:mobile`)}>{maskValue(`${r.key}:mobile`, r.mobile)}</button></td>];
                      case 'birth': return [<td key={id} className="py-2 px-2 font-mono tabular-nums">{r.birthDate || '—'}</td>];
                      case 'photos': return PHOTO_FIELDS.map((f) => (
                        <td key={`photo-${f.key}`} className="py-2 px-2">
                          {r.photos[f.key] ? (
                            <span className="relative inline-block">
                              <img src={r.photos[f.key]} alt={photoLabel(f.key)} className="w-14 h-11 object-cover rounded-lg border border-slate-200 dark:border-slate-700" />
                              <button type="button" aria-label={`${tr('حذف', 'Delete')} ${photoLabel(f.key)}`} onClick={() => void setPhoto(r, f.key, null)} className="absolute -top-1.5 -end-1.5 bg-red-600 text-white rounded-full p-0.5"><X className="w-3 h-3" /></button>
                            </span>
                          ) : (
                            <label className="inline-flex items-center gap-1 rounded-lg border border-dashed border-slate-300 dark:border-slate-600 px-2 py-1.5 cursor-pointer text-[11px] font-bold text-slate-500 hover:text-sky-600">
                              <Camera className="w-3.5 h-3.5" /> {tr('إضافة', 'Add')}
                              <input type="file" accept="image/*" className="hidden" onChange={(e) => { const file = e.target.files?.[0]; if (file) void setPhoto(r, f.key, file); e.target.value = ''; }} />
                            </label>
                          )}
                        </td>
                      ));
                      default: return [];
                    }
                  })}
                  <td className="py-2 px-2">
                    <button type="button" onClick={() => setEditing(r)} className="inline-flex items-center gap-1 rounded-lg bg-sky-600/10 text-sky-700 dark:text-sky-300 px-2.5 py-1.5 font-bold">
                      <Pencil className="w-3.5 h-3.5" /> {tr('فتح', 'Open')}
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
          <div className="flex items-center justify-between pt-3 text-xs font-bold text-slate-600 dark:text-slate-300">
            <button type="button" disabled={page === 0} onClick={() => setPage((p) => p - 1)} className="rounded-lg border border-slate-300 dark:border-slate-600 px-3 py-1.5 disabled:opacity-40">{tr('السابق', 'Previous')}</button>
            <span>{tr('صفحة', 'Page')} {page + 1} {tr('من', 'of')} {Math.max(1, Math.ceil(sortedFiltered.length / pageSize))}</span>
            <button type="button" disabled={(page + 1) * pageSize >= sortedFiltered.length} onClick={() => setPage((p) => p + 1)} className="rounded-lg border border-slate-300 dark:border-slate-600 px-3 py-1.5 disabled:opacity-40">{tr('التالي', 'Next')}</button>
          </div>
        </div>
      )}

      {scannerOpen && (
        <div className="fixed inset-0 z-50 bg-black/70 flex items-center justify-center p-3" role="dialog" aria-label={tr('قراءة باركود العداد', 'Scan meter barcode')}>
          <div className="bg-white dark:bg-slate-900 rounded-3xl w-full max-w-md p-5 space-y-3">
            <div className="flex items-center justify-between">
              <h3 className="font-extrabold text-slate-900 dark:text-white">{tr('قراءة باركود العداد', 'Scan meter barcode')}</h3>
              <button type="button" onClick={stopScanner} aria-label={tr('إغلاق', 'Close')}><X className="w-5 h-5" /></button>
            </div>
            {!scannedCode ? (
              <>
                <video ref={videoRef} className="w-full rounded-2xl bg-black aspect-[4/3] object-cover" muted playsInline />
                <p className="text-xs text-slate-500">{tr('وجّه الكاميرا إلى الباركود المطبوع على العداد. القراءة محلية على الجهاز دون أي مفتاح API.', 'Point the camera at the barcode printed on the meter. Scanning runs locally without an API key.')}</p>
                <label className="inline-block rounded-xl border border-violet-400 text-violet-700 dark:text-violet-300 px-4 py-2 text-xs font-bold cursor-pointer">
                  {tr('أو ارفع صورة عداد', 'Or upload a meter photo')}
                  <input ref={barcodeFileRef} type="file" accept="image/*" className="hidden"
                    onChange={(e) => { const f = e.target.files?.[0]; if (f) void decodeBarcodeImage(f); e.target.value = ''; }} />
                </label>
              </>
            ) : (
              <>
                <p className="text-sm">{tr('الرقم المقروء:', 'Scanned number:')} <strong className="font-mono tabular-nums text-lg" dir="ltr">{scannedCode}</strong></p>
                <div className="flex gap-2">
                  <button type="button" onClick={() => { setQuery(scannedCode); setPage(0); stopScanner(); }}
                    className="rounded-xl bg-emerald-600 text-white px-4 py-2 text-xs font-bold">{tr('تأكيد والبحث بهذا الرقم', 'Confirm and search this number')}</button>
                  <button type="button" onClick={() => { setScannedCode(null); void startScanner(); }}
                    className="rounded-xl border border-slate-300 dark:border-slate-600 px-4 py-2 text-xs font-bold">{tr('إعادة القراءة', 'Scan again')}</button>
                </div>
              </>
            )}
          </div>
        </div>
      )}

      {/* فتح/تعديل سجل */}
      {editing && (
        <div className="fixed inset-0 z-50 bg-black/50 flex items-end sm:items-center justify-center p-3" role="dialog" aria-label={tr('سجل العميل', 'Customer record')}>
          <div className="bg-white dark:bg-slate-900 rounded-3xl w-full max-w-2xl max-h-[92dvh] overflow-auto p-5 space-y-4">
            <div className="flex items-center justify-between">
              <h3 className="font-extrabold text-slate-900 dark:text-white">{editing.customerName || tr('سجل عميل', 'Customer record')}</h3>
              <button type="button" onClick={() => setEditing(null)} aria-label={tr('إغلاق', 'Close')}><X className="w-5 h-5" /></button>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
              {([
                ['accountId', tr('رقم الحساب', 'Account number')], ['customerName', tr('اسم العميل', 'Customer name')], ['meterId', tr('رقم العداد', 'Meter number')],
                ['meterStatus', tr('حالة العداد (ON/OFF)', 'Meter status (ON/OFF)')], ['waterSaStatus', tr('حالة المياه', 'Water status')], ['sewerSaStatus', tr('حالة الصرف', 'Sewer status')],
                ['district', tr('الحي', 'District')], ['street', tr('الشارع', 'Street')], ['branch', tr('الفرع', 'Branch')], ['smartMeter', tr('عداد ذكي (Y/N)', 'Smart meter (Y/N)')],
                ['nationalId', tr('رقم البطاقة / الآي دي', 'National ID')], ['mobile', tr('رقم الجوال', 'Mobile number')], ['birthDate', tr('تاريخ الميلاد', 'Birth date')],
              ] as Array<[keyof CustomerRecord, string]>).map(([field, label]) => (
                <label key={field} className="space-y-1">
                  <span className="font-bold text-slate-600 dark:text-slate-300">{label}</span>
                  <input
                    value={String(editing[field] ?? '')}
                    onChange={(e) => setEditing({ ...editing, [field]: e.target.value, identityManual: editing.identityManual || ['nationalId', 'mobile', 'birthDate'].includes(field as string), streetManual: editing.streetManual || field === 'street', districtManual: editing.districtManual || field === 'district' })}
                    className="w-full rounded-xl border border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-800 px-3 py-2 text-sm"
                  />
                </label>
              ))}
            </div>
            <div className="grid grid-cols-2 gap-3 text-xs">
              <label className="space-y-1">
                <span className="font-bold text-slate-600 dark:text-slate-300">{tr('خط العرض (Latitude)', 'Latitude')}</span>
                <input dir="ltr" inputMode="decimal" value={editing.coords?.lat ?? ''}
                  onChange={(e) => setEditing({ ...editing, coords: { lat: Number(e.target.value) || 0, lng: editing.coords?.lng ?? 0, source: 'manual' } })}
                  className="w-full rounded-xl border border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-800 px-3 py-2 text-sm font-mono" />
              </label>
              <label className="space-y-1">
                <span className="font-bold text-slate-600 dark:text-slate-300">{tr('خط الطول (Longitude)', 'Longitude')}</span>
                <input dir="ltr" inputMode="decimal" value={editing.coords?.lng ?? ''}
                  onChange={(e) => setEditing({ ...editing, coords: { lat: editing.coords?.lat ?? 0, lng: Number(e.target.value) || 0, source: 'manual' } })}
                  className="w-full rounded-xl border border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-800 px-3 py-2 text-sm font-mono" />
              </label>
              <p className="col-span-2 text-[11px] text-slate-500">{tr('تعديل الإحداثي هنا يدوي ومحفوظ: لا يُكتب فوقه عند رفع ملف عملاء أو إحداثيات جديد، وأي تعارض يظهر في ملخص الاستيراد.', 'Coordinates edited here are saved manually and protected from customer or coordinate imports; any conflict appears in the import summary.')}</p>
              <div className="col-span-2 flex flex-wrap items-center gap-2">
                <button type="button" disabled={!editing.coords || Boolean(editingPlace)}
                  onClick={() => {
                    if (!editing.coords) return;
                    setEditingPlace(tr('جارٍ جلب التسمية من الخريطة…', 'Getting a place name from the map…'));
                    const shown = repairCoords(editing.coords)!;
                    void reverseGeocodePlace(shown.lat, shown.lng).then((place) => {
                      setEditingPlace('');
                      if (!place) { onNotify?.('error', tr('الخريطة ما عندهاش تسمية عند الإحداثي ده.', 'The map has no place name for these coordinates.')); return; }
                      setEditing((prev) => prev ? {
                        ...prev,
                        district: prev.districtManual && prev.district ? prev.district : (place.district || prev.district),
                        street: prev.streetManual && prev.street ? prev.street : (place.street || prev.street),
                        districtManual: true,
                        streetManual: true,
                      } : prev);
                      onNotify?.('success', tr(`تسمية الخريطة: الحي «${place.district || '—'}» · الشارع «${place.street || '—'}»${place.area ? ` · المنطقة «${place.area}»` : ''} — راجعها واضغط حفظ.`, `Map suggestion: district “${place.district || '—'}” · street “${place.street || '—'}”${place.area ? ` · area “${place.area}”` : ''} — review and press Save.`));
                    }).catch(() => { setEditingPlace(''); onNotify?.('error', tr('تعذّر جلب التسمية من الخريطة (اتصال/حد الخدمة المجانية) — جرّب تاني بعد شوية.', 'Could not get a place name from the map (connection or free-service limit). Try again later.')); });
                  }}
                  className="rounded-xl bg-teal-600 text-white px-3 py-2 text-xs font-bold disabled:opacity-50">
                  {tr('تسمية الحي والشارع من الخريطة', 'Get district and street from map')}
                </button>
                {editingPlace && <span className="text-xs font-bold text-teal-700 dark:text-teal-300">{editingPlace}</span>}
              </div>
            </div>
            <div className="grid grid-cols-3 gap-3">
              {PHOTO_FIELDS.map((f) => (
                <div key={f.key} className="space-y-1.5 text-center">
                  <div className="text-[11px] font-bold text-slate-600 dark:text-slate-300">{photoLabel(f.key)}</div>
                  {editing.photos[f.key] ? (
                    <img src={editing.photos[f.key]} alt={photoLabel(f.key)} className="w-full h-28 object-cover rounded-2xl border border-slate-200 dark:border-slate-700" />
                  ) : (
                    <div className="w-full h-28 rounded-2xl border border-dashed border-slate-300 dark:border-slate-600 flex items-center justify-center text-slate-400"><Camera className="w-6 h-6" /></div>
                  )}
                  <label className="inline-block rounded-lg bg-sky-600 text-white px-3 py-1.5 text-[11px] font-bold cursor-pointer">
                    {editing.photos[f.key] ? tr('استبدال', 'Replace') : tr('إضافة صورة', 'Add photo')}
                    <input type="file" accept="image/*" className="hidden" onChange={(e) => { const file = e.target.files?.[0]; if (file) void setPhoto(editing, f.key, file); e.target.value = ''; }} />
                  </label>
                  {editing.photos[f.key] && (
                    <button type="button" onClick={() => void setPhoto(editing, f.key, null)} className="block mx-auto text-[11px] font-bold text-red-600">{tr('حذف الصورة', 'Delete photo')}</button>
                  )}
                </div>
              ))}
            </div>
            {editing.meterId && (state.readings?.[editing.meterId]?.length ?? 0) > 0 && (() => {
              const a = analyzeMeterReadings(state.readings![editing.meterId]);
              return (
                <div className="text-xs space-y-1" data-testid="customer-info-readings">
                  <div className="font-extrabold text-slate-700 dark:text-slate-200">
                    {tr('قراءات العداد:', 'Meter readings:')} {a.consumed ? `${tr('استهلك', 'Consumed')} ${a.totalConsumption}` : tr('ما استهلكش', 'No consumption')} ({a.readings.length} {tr('قراءة', 'readings')})
                  </div>
                  {a.readings.map((r, i) => <p key={i} className="font-mono tabular-nums">{r.date}: {r.value}</p>)}
                  {a.anomalies.map((x) => <p key={x} className="font-bold text-red-600">{customerReadingAnomalyText(x, language)}</p>)}
                </div>
              );
            })()}
            <label className="block space-y-1 text-xs">
              <span className="font-bold text-slate-600 dark:text-slate-300">{tr('ملاحظات حرة على العميل (محفوظة، لا تتأثر بالرفع)', 'Customer notes (saved; unaffected by imports)')}</span>
              <textarea rows={2} value={state.notes?.[editing.key] ?? ''}
                onChange={(e) => void persist({ ...state, notes: { ...(state.notes ?? {}), [editing.key]: e.target.value } })}
                className="w-full rounded-xl border border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-800 px-3 py-2 text-sm" />
            </label>
            {customerHistory(state.snapshots ?? [], editing.key).length > 0 && (
              <div className="text-xs space-y-1" data-testid="customer-info-history">
                <div className="font-extrabold text-slate-700 dark:text-slate-200">{tr('تاريخ العميل عبر الرفعات', 'Customer history across uploads')}</div>
                {customerHistory(state.snapshots ?? [], editing.key).map((h, i) => (
                  <p key={i} className="font-mono tabular-nums">{h.executionDate || h.label}: {tr('مياه', 'Water')} {h.waterSaStatus || '—'} · {tr('صرف', 'Sewer')} {h.sewerSaStatus || '—'} · {tr('عداد', 'Meter')} {h.meterId || '—'} ({h.meterStatus || '—'}) · {tr('آخر قراءة', 'Last reading')} {h.lastMeterReadDate.slice(0, 10) || '—'} · {tr('رصيد', 'Balance')} {h.currentBalance ?? '—'}</p>
                ))}
              </div>
            )}
            <div className="flex flex-wrap gap-2">
              <button type="button" onClick={() => { void updateRecord(editing).then((ok) => { if (ok) { setEditing(null); onNotify?.('success', tr('تم حفظ السجل.', 'Record saved.')); } }); }} className="rounded-xl bg-emerald-600 text-white px-4 py-2 text-xs font-bold">{tr('حفظ', 'Save')}</button>
              <button type="button" onClick={() => printCustomerCard(editing)} className="inline-flex items-center gap-1 rounded-xl border border-indigo-400 text-indigo-700 dark:text-indigo-300 px-4 py-2 text-xs font-bold"><Printer className="w-3.5 h-3.5" /> {tr('طباعة بطاقة العميل', 'Print customer card')}</button>
              <button type="button" onClick={() => void deleteRecord(editing)} className="inline-flex items-center gap-1 rounded-xl bg-red-600 text-white px-4 py-2 text-xs font-bold"><Trash2 className="w-3.5 h-3.5" /> {tr('حذف السجل', 'Delete record')}</button>
              <button type="button" onClick={() => setEditing(null)} className="rounded-xl border border-slate-300 dark:border-slate-600 px-4 py-2 text-xs font-bold">{tr('إغلاق', 'Close')}</button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
