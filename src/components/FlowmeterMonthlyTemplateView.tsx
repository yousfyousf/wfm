import React, { useEffect, useMemo, useRef, useState } from 'react';
import { AlertTriangle, BarChart3, Camera, Download, Droplets, Eraser, FileSpreadsheet, FileText, Lightbulb, MapPin, Pencil, Plus, Save, Search, Trash2, TrendingDown, TrendingUp, Upload, X } from 'lucide-react';
import { Area, AreaChart, Bar, BarChart, CartesianGrid, Cell, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import {
  addFlowmeterRegion,
  bulkEditFlowmeterReadings,
  computeRegionIndicators,
  deleteFlowmeterReading,
  deleteFlowmeterReadings,
  deleteFlowmeterRegions,
  findSharedMeterLastReading,
  flowmeterSharedMeterGroups,
  flowmeterReadingKey,
  flowmeterQuantity,
  listFlowmeterReadings,
  mergeFlowmeterTemplateReports,
  FLOWMETER_MONTHLY_TEMPLATE_ID,
  monthDayDates,
  resolveAutomaticBeforeReading,
  resolveFlowmeterRegions,
  setFlowmeterRegionsMeter,
  translateFlowmeterTemplateMessage,
  type FlowmeterMeterKind,
  upsertFlowmeterReading,
  validateFlowmeterReadingForm,
  type FlowmeterBulkEditPatch,
  type FlowmeterMonthData,
} from '../utils/flowmeterMonthlyTemplate';
import { exportFlowmeterMonthlyToExcelBlob } from '../utils/flowmeterMonthlyExcel';
import { buildFlowmeterPdfSummaryHtml } from '../utils/flowmeterPdfSummary';
import { loadPdfExportConfig } from '../utils/pdfExportConfig';
import {
  applyFlowmeterImport,
  parseFlowmeterExcelFile,
  translateFlowmeterImportMessage,
  type FlowmeterImportMode,
  type FlowmeterImportPreview,
} from '../utils/flowmeterExcelImport';
import { buildFlowmeterInsights, computeFlowmeterAnalysis, previousMonthKey } from '../utils/flowmeterAnalysis';
import { triggerBlobDownload } from '../utils/whatsappShare';
import {
  collectFlowmeterReadingSuggestions,
  collectFlowmeterRegionSuggestions,
} from '../utils/cellSuggestions';
import {
  allCells,
  applyCellClick,
  cellKey,
  cellsToSelection,
  columnCells,
  parseClipboardGrid,
  rowCells,
  selectionCoords,
  selectionToTsv,
  type CellCoord,
} from '../utils/cellSelection';
import { CellSelectionBar } from './CellSelectionBar';
import { Collapsible } from './Collapsible';
import { SuggestionInput } from './SuggestionInput';
import { copyTextToClipboard } from '../utils/bulkExport';
import { compressPhotoToDataUrl } from '../utils/photoCompress';
import { readFlowmeterPhoto } from '../utils/flowmeterOcr';
import { confirmCloudOcrConsent } from '../utils/cloudOcrConsent';
import { adaptExcelStyleForTemplate, type ExcelTableStyleConfig } from '../utils/excelStyleConfig';
export { compressPhotoToDataUrl } from '../utils/photoCompress';
import {
  flowmeterLegacyKey,
  loadFlowmeterStored,
  mergeFlowmeterStates,
  parseFlowmeterStoredRaw,
  saveFlowmeterStored,
  type FlowmeterStoredState,
} from '../utils/flowmeterStorage';
import { useLanguage } from '../utils/i18n';

type StoredState = FlowmeterStoredState;

function loadStored(key: string): StoredState {
  try {
    return parseFlowmeterStoredRaw(localStorage.getItem(key)) || { data: {}, photos: {} };
  } catch { /* ignore */ }
  return { data: {}, photos: {} };
}

export const FlowmeterMonthlyTemplateView: React.FC<{
  templateTabId: string;
  onNotify?: (type: 'success' | 'info' | 'error', message: string) => void;
  excelStyle?: ExcelTableStyleConfig;
}> = ({ templateTabId, onNotify, excelStyle }) => {
  const { language, dir } = useLanguage();
  const tr = (ar: string, en: string) => language === 'ar' ? ar : en;
  const now = new Date();
  const [year, setYear] = useState(now.getFullYear());
  const [month, setMonth] = useState(now.getMonth() + 1);
  const storageKey = flowmeterLegacyKey(templateTabId);
  const [stored, setStored] = useState<StoredState>(() => loadStored(storageKey));
  // لا حفظ قبل اكتمال التحميل من IndexedDB/الاسترجاع، حتى لا تُكتب حالة
  // فارغة فوق قراءات موجودة فتظهر صفراً
  const [hydratedKey, setHydratedKey] = useState<string | null>(null);
  const saveFailureNotifiedRef = useRef(false);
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
  // قراءة الفلوميتر من الصورة المرفقة (محليًا): تُعبّأ في «بعد» إن
  // قُرئت بثقة، قابلة للتعديل قبل الحفظ، ولا تعبئة عند الغموض.
  const [photoReadingState, setPhotoReadingState] = useState<'idle' | 'reading' | 'filled' | 'ambiguous' | 'selected' | 'unreadable'>('idle');
  const [photoCandidates, setPhotoCandidates] = useState<number[]>([]);
  const photoReadRequestRef = useRef(0);
  const autoAfterValueRef = useRef<string | null>(null);
  const [formErrors, setFormErrors] = useState<string[]>([]);
  // «قبل» المعبأ تلقائياً من آخر قراءة على نفس الفلوميتر المشترك ومصدره
  const [autoBeforeSource, setAutoBeforeSource] = useState<{
    region: string;
    date: string;
    after: number;
    group: string;
  } | null>(null);
  const autoBeforeValueRef = useRef<string | null>(null);
  const beforeEditedManuallyRef = useRef(false);
  const [editingKey, setEditingKey] = useState<string | null>(null);
  const [readingsSearch, setReadingsSearch] = useState('');
  const [showAllReadings, setShowAllReadings] = useState(false);
  // تحديد متعدد لقراءات القائمة: مفاتيح «منطقة|تاريخ» لشهر العرض الحالي
  const [selectedReadingKeys, setSelectedReadingKeys] = useState<Set<string>>(new Set());
  const lastSelectedReadingIndexRef = useRef<number | null>(null);
  const [bulkEditOpen, setBulkEditOpen] = useState(false);
  const [bulkBeforeMode, setBulkBeforeMode] = useState<'keep' | 'set' | 'delta'>('keep');
  const [bulkBeforeValue, setBulkBeforeValue] = useState('');
  const [bulkAfterMode, setBulkAfterMode] = useState<'keep' | 'set' | 'delta'>('keep');
  const [bulkAfterValue, setBulkAfterValue] = useState('');
  const [bulkQuantityMode, setBulkQuantityMode] = useState<'keep' | 'set' | 'delta'>('keep');
  const [bulkQuantityValue, setBulkQuantityValue] = useState('');
  const [bulkEditErrors, setBulkEditErrors] = useState<string[]>([]);
  const [showMonthlyTable, setShowMonthlyTable] = useState(false);
  const [showAllRegionsChart, setShowAllRegionsChart] = useState(false);
  const importFileInput = useRef<HTMLInputElement | null>(null);
  const [importing, setImporting] = useState(false);
  const [importPreview, setImportPreview] = useState<FlowmeterImportPreview | null>(null);
  const [importFileName, setImportFileName] = useState('');
  const [importMode, setImportMode] = useState<FlowmeterImportMode>('merge');
  // تحديد خلايا الجدول الشهري: صف = منطقة، عمود = (يوم × قبل/بعد)
  // إدارة الأماكن/المناطق: تحديد متعدد لحذف عدة أماكن مرة واحدة + إضافة مكان
  const [showRegionsManager, setShowRegionsManager] = useState(false);
  const [selectedRegionNames, setSelectedRegionNames] = useState<Set<string>>(new Set());
  const lastSelectedRegionIndexRef = useRef<number | null>(null);
  const [newRegionName, setNewRegionName] = useState('');
  const [newRegionCity, setNewRegionCity] = useState('');
  const [newRegionMeter, setNewRegionMeter] = useState<FlowmeterMeterKind>('own');
  const [newRegionMeterGroup, setNewRegionMeterGroup] = useState('');
  const [assignMeterGroup, setAssignMeterGroup] = useState('');
  const [regionEditErrors, setRegionEditErrors] = useState<string[]>([]);
  const [cellSelection, setCellSelection] = useState<Set<string>>(new Set());
  const [cellAnchor, setCellAnchor] = useState<CellCoord | null>(null);

  const monthKey = `${year}-${String(month).padStart(2, '0')}`;
  // أماكن القالب الحالية: مخصصة إن أضاف/حذف المستخدم، وإلا الـ37 المدمجة
  const regions = useMemo(
    () => resolveFlowmeterRegions(stored.regions),
    [stored.regions]
  );
  const activeRegionNames = useMemo(
    () => new Set(regions.map((r) => r.name)),
    [regions]
  );
  // اقتراحات من القراءات الفعلية المخزنة (تشمل المستورد من Excel): مناطق مستخدمة أولاً،
  // ومقتصرة على أماكن القالب الحالية حتى لا تظهر أماكن محذوفة
  const regionSuggestions = useMemo(
    () =>
      collectFlowmeterRegionSuggestions(
        stored.data,
        regions.map((r) => r.name),
        { limit: 200 }
      ).filter((name) => activeRegionNames.has(name)),
    [stored.data, regions, activeRegionNames]
  );
  const beforeSuggestions = useMemo(
    () => collectFlowmeterReadingSuggestions(stored.data, formRegion, 'before'),
    [stored.data, formRegion]
  );
  const afterSuggestions = useMemo(
    () => collectFlowmeterReadingSuggestions(stored.data, formRegion, 'after'),
    [stored.data, formRegion]
  );
  const dates = useMemo(() => monthDayDates(year, month), [year, month]);
  const data: FlowmeterMonthData = stored.data[monthKey] || {};
  const photos = stored.photos[monthKey] || {};

  // Readings registered by supervisor WhatsApp command arrive via workspace
  // sync as template reports; merge them into the grid (empty cells only).
  useEffect(() => {
    const mergeSyncedReadings = () => {
      try {
        const records: Array<Record<string, unknown>> = [];
        for (let i = 0; i < localStorage.length; i += 1) {
          const key = localStorage.key(i) || '';
          if (!key.startsWith('balaghat_tpl_workspace_') || !key.endsWith('_reports')) continue;
          const parsed = JSON.parse(localStorage.getItem(key) || '[]') as unknown;
          if (Array.isArray(parsed)) {
            for (const item of parsed) {
              if (item && typeof item === 'object') records.push(item as Record<string, unknown>);
            }
          }
        }
        void FLOWMETER_MONTHLY_TEMPLATE_ID;
        if (records.length === 0) return;
        setStored((prev) => {
          const { data, merged } = mergeFlowmeterTemplateReports(
            prev.data,
            records as Array<{ location?: string; operationDate?: string; customValues?: Record<string, string> }>,
            resolveFlowmeterRegions(prev.regions)
          );
          return merged > 0 ? { ...prev, data } : prev;
        });
      } catch {
        // ignore malformed synced records
      }
    };
    mergeSyncedReadings();
    window.addEventListener('balaghat:template-reports-restored', mergeSyncedReadings);
    return () =>
      window.removeEventListener('balaghat:template-reports-restored', mergeSyncedReadings);
  }, []);

  // تحميل من IndexedDB مع ترحيل آمن من localStorage واسترجاع المفاتيح
  // اليتيمة/نسخة ما قبل الترقية؛ يندمج مع أي تعديل حدث أثناء التحميل
  const loadedKeyRef = useRef(storageKey);
  useEffect(() => {
    let cancelled = false;
    setHydratedKey(null);
    if (loadedKeyRef.current !== storageKey) {
      // تبديل تبويب: ابدأ من بيانات هذا التبويب لا من حالة التبويب السابق
      loadedKeyRef.current = storageKey;
      setStored(loadStored(storageKey));
    }
    void loadFlowmeterStored(templateTabId)
      .then((result) => {
        if (cancelled) return;
        setStored((prev) => mergeFlowmeterStates(prev, result.state));
        if (result.recoveredFrom.length > 0) {
          onNotify?.('success', tr('تم استرجاع قراءات فلوميتر سابقة من النسخة الاحتياطية المحلية وعرضها.', 'Previous flowmeter readings were restored from the local backup.'));
        }
      })
      .catch(() => {
        // يبقى المعروض من localStorage كما هو
      })
      .finally(() => {
        if (!cancelled) setHydratedKey(storageKey);
      });
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [storageKey, templateTabId]);

  useEffect(() => {
    if (hydratedKey !== storageKey) return;
    const timer = window.setTimeout(() => {
      void saveFlowmeterStored(templateTabId, stored).then((result) => {
        if (result.ok) {
          saveFailureNotifiedRef.current = false;
        } else if (!result.refusedEmptyOverwrite && !saveFailureNotifiedRef.current) {
          saveFailureNotifiedRef.current = true;
          onNotify?.(
            'error',
            tr('تعذر حفظ قراءات الفلوميتر محلياً (التخزين ممتلئ)؛ صدّر Excel كنسخة احتياطية قبل إغلاق التطبيق.', 'Could not save flowmeter readings locally (storage is full); export an Excel backup before closing the app.')
          );
        }
      });
    }, 300);
    return () => window.clearTimeout(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [stored, storageKey, hydratedKey]);

  const setEntry = (region: string, date: string, field: 'before' | 'after', raw: string) => {
    const value = raw.trim() === '' ? null : Number(raw);
    if (value !== null && !Number.isFinite(value)) return;
    setStored((prev) => {
      const monthData = { ...(prev.data[monthKey] || {}) };
      const regionData = { ...(monthData[region] || {}) };
      regionData[date] = { ...(regionData[date] || { before: null, after: null }), [field]: value, updatedAt: Date.now() };
      monthData[region] = regionData;
      return { ...prev, data: { ...prev.data, [monthKey]: monthData } };
    });
  };

  const flowCellValue = (row: number, col: number): string => {
    const region = regions[row]?.name;
    const date = dates[Math.floor(col / 2)];
    if (!region || !date) return '';
    const entry = data[region]?.[date];
    const v = entry?.[col % 2 === 0 ? 'before' : 'after'];
    return v === null || v === undefined ? '' : String(v);
  };

  const handleFlowCellClick = (row: number, col: number, e: React.MouseEvent) => {
    const mode = e.shiftKey ? 'range' : e.ctrlKey || e.metaKey ? 'toggle' : 'single';
    if (mode === 'single' && (e.target as HTMLElement).tagName === 'INPUT') return;
    const next = applyCellClick(cellSelection, cellAnchor, { row, col }, mode);
    setCellSelection(next.selection);
    setCellAnchor(next.anchor);
  };

  /** تعبئة/لصق/مسح جماعي لخلايا قراءات محددة — أرقام فقط، وحفظ واحد. */
  const applyFlowCellValues = (
    assignments: Array<{ row: number; col: number; raw: string }>,
    verb: string
  ) => {
    const valid: Array<{ region: string; date: string; field: 'before' | 'after'; value: number | null }> = [];
    let invalid = 0;
    for (const a of assignments) {
      const region = regions[a.row]?.name;
      const date = dates[Math.floor(a.col / 2)];
      if (!region || !date) continue;
      const raw = a.raw.trim();
      const value = raw === '' ? null : Number(raw);
      if (value !== null && !Number.isFinite(value)) {
        invalid += 1;
        continue;
      }
      valid.push({ region, date, field: a.col % 2 === 0 ? 'before' : 'after', value });
    }
    if (valid.length === 0) {
      onNotify?.('error', tr('لا توجد خلايا قراءة قابلة للتطبيق؛ التعبئة في جدول القراءات أرقام فقط.', 'No applicable reading cells. Only numbers can be entered in the readings grid.'));
      return;
    }
    setStored((prev) => {
      const monthData = { ...(prev.data[monthKey] || {}) };
      for (const v of valid) {
        const regionData = { ...(monthData[v.region] || {}) };
        regionData[v.date] = {
          ...(regionData[v.date] || { before: null, after: null }),
          [v.field]: v.value,
          updatedAt: Date.now(),
        };
        monthData[v.region] = regionData;
      }
      return { ...prev, data: { ...prev.data, [monthKey]: monthData } };
    });
    onNotify?.(
      'success',
      tr(`${verb} ${valid.length} خلية قراءة في شهر ${monthKey} وحُفظت محلياً${invalid ? ` (تُخطي ${invalid} قيمة غير رقمية)` : ''}.`, `${verb} ${valid.length} reading cell(s) in ${monthKey} and saved locally${invalid ? ` (${invalid} non-numeric value(s) skipped)` : ''}.`)
    );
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
      onNotify?.('success', tr(`تم حفظ صورة قراءة «${region}».`, `Reading photo for “${region}” was saved.`));
    } catch (e) {
      onNotify?.('error', translateFlowmeterTemplateMessage(e instanceof Error ? e.message : 'تعذر حفظ الصورة.', language));
    }
  };

  const removePhoto = (region: string) => {
    setStored((prev) => {
      const next = { ...(prev.photos[monthKey] || {}) };
      delete next[region];
      return { ...prev, photos: { ...prev.photos, [monthKey]: next } };
    });
  };


  // ---------- إدارة الأماكن/المناطق (إضافة + حذف فردي/جماعي) ----------
  const regionReadingsCount = (name: string) =>
    Object.values(stored.data).reduce(
      (sum, monthData) =>
        sum +
        Object.values(monthData[name] || {}).filter(
          (e) => e && (e.before !== null || e.after !== null)
        ).length,
      0
    );

  const applyRegionsChange = (nextRegions: typeof regions) => {
    setStored((prev) => ({
      ...prev,
      regions: nextRegions,
      regionsUpdatedAt: Date.now(),
    }));
    // صفوف الجدول الشهري تتغير فهارسها؛ ألغِ تحديد الخلايا حتى لا يمس مكاناً آخر
    setCellSelection(new Set());
    setCellAnchor(null);
  };

  const handleAddRegion = () => {
    const result = addFlowmeterRegion(regions, newRegionName, newRegionCity, {
      meter: newRegionMeter,
      meterGroup: newRegionMeterGroup,
    });
    setRegionEditErrors(result.errors);
    if (result.errors.length > 0) return;
    applyRegionsChange(result.regions);
    setNewRegionName('');
    setNewRegionCity('');
    setNewRegionMeterGroup('');
    onNotify?.(
      'success',
      tr(`تمت إضافة المكان «${result.changed[0]}» إلى القالب (${result.regions.length} مكاناً) وحُفظ.`, `Added “${result.changed[0]}” to the template (${result.regions.length} locations) and saved.`)
    );
  };

  const toggleRegionSelection = (index: number, shiftKey: boolean) => {
    const target = regions[index];
    if (!target) return;
    setSelectedRegionNames((prev) => {
      const next = new Set(prev);
      const selecting = !next.has(target.name);
      const anchorIndex = lastSelectedRegionIndexRef.current;
      if (shiftKey && anchorIndex !== null && anchorIndex !== index) {
        const [from, to] = anchorIndex < index ? [anchorIndex, index] : [index, anchorIndex];
        for (let i = from; i <= to; i += 1) {
          const r = regions[i];
          if (!r) continue;
          if (selecting) next.add(r.name);
          else next.delete(r.name);
        }
      } else if (selecting) {
        next.add(target.name);
      } else {
        next.delete(target.name);
      }
      return next;
    });
    lastSelectedRegionIndexRef.current = index;
  };

  const deleteRegionsWithConfirm = (names: string[]) => {
    if (names.length === 0) return;
    const result = deleteFlowmeterRegions(regions, names);
    if (result.errors.length > 0) {
      setRegionEditErrors(result.errors);
      onNotify?.('error', result.errors[0]);
      return;
    }
    const readings = result.changed.reduce(
      (sum, name) => sum + regionReadingsCount(name),
      0
    );
    const ok = window.confirm(
      `${tr('حذف', 'Delete')} ${result.changed.length} ${tr('مكان من القالب مرة واحدة؟', 'location(s) from the template at once?')}\n` +
        `${result.changed.join('، ')}\n\n` +
        tr('ستختفي من النموذج والجدول الشهري والمؤشرات وتصدير Excel وملخص PDF. ', 'They will be hidden from the form, monthly grid, indicators, Excel export, and PDF summary. ') +
        (readings > 0
          ? tr(`قراءاتها المسجلة (${readings} قراءة في كل الشهور) وصورها لن تُحذف من التخزين؛ تبقى مخفية وتعود لو أعدت إضافة نفس الاسم.`, `Their ${readings} saved reading(s) across all months and photos will remain in storage, hidden, and return if you add the same name again.`)
          : tr('لا توجد قراءات مسجلة لها.', 'There are no saved readings for them.'))
    );
    if (!ok) return;
    applyRegionsChange(result.regions);
    setSelectedRegionNames((prev) => {
      const next = new Set(prev);
      for (const name of result.changed) next.delete(name);
      return next;
    });
    if (result.changed.includes(formRegion)) setFormRegion('');
    setRegionEditErrors([]);
    onNotify?.(
      'success',
      tr(`تم حذف ${result.changed.length} مكان من القالب؛ بقي ${result.regions.length} مكاناً وحُفظ.`, `Removed ${result.changed.length} location(s) from the template; ${result.regions.length} remain. Saved.`)
    );
  };

  const restoreDefaultRegions = () => {
    const ok = window.confirm(
      tr('استعادة الأماكن الافتراضية الـ37 كما في الملف المرجعي؟ ستختفي الأماكن التي أضفتها من القالب، وتبقى كل القراءات والصور محفوظة وتعود لو أعدت إضافة نفس الاسم.', 'Restore the 37 default locations from the reference file? Locations you added will be hidden; all readings and photos remain saved and return if you add the same name again.')
    );
    if (!ok) return;
    applyRegionsChange(resolveFlowmeterRegions(null));
    setSelectedRegionNames(new Set());
    setRegionEditErrors([]);
    onNotify?.('success', tr('تمت استعادة الأماكن الافتراضية الـ37 في القالب وحُفظت.', 'The 37 default locations were restored and saved.'));
  };

  const assignSelectedRegionsMeter = (meter: FlowmeterMeterKind) => {
    const result = setFlowmeterRegionsMeter(
      regions,
      [...selectedRegionNames],
      meter,
      assignMeterGroup
    );
    setRegionEditErrors(result.errors);
    if (result.errors.length > 0) return;
    applyRegionsChange(result.regions);
    onNotify?.(
      'success',
      meter === 'shared'
        ? tr(`تم ربط ${result.changed.length} مكان بنفس الفلوميتر «${assignMeterGroup.trim()}» وحُفظ.`, `Linked ${result.changed.length} location(s) to the shared flowmeter “${assignMeterGroup.trim()}” and saved.`)
        : meter === 'none'
          ? tr(`تم تعيين ${result.changed.length} مكان «لا يوجد فلوميتر» وحُفظ.`, `Set ${result.changed.length} location(s) to “No flowmeter” and saved.`)
          : tr(`تم تعيين فلوميتر خاص لـ${result.changed.length} مكان وحُفظ.`, `Assigned a dedicated flowmeter to ${result.changed.length} location(s) and saved.`)
    );
  };

  const meterBadge = (region: (typeof regions)[number]) =>
    region.meter === 'shared'
      ? tr(`نفس الفلوميتر: ${region.meterGroup}`, `Shared flowmeter: ${region.meterGroup}`)
      : region.meter === 'none'
        ? tr('لا يوجد فلوميتر', 'No flowmeter')
        : tr('فلوميتر خاص', 'Dedicated flowmeter');

  /** ملخص PDF للعرض/التقديم: نافذة طباعة تحفظ PDF، أو تنزيل HTML عند تعذرها. */
  const handleExportPdfSummary = () => {
    const html = buildFlowmeterPdfSummaryHtml({
      year,
      month,
      regions,
      data,
      previousData: stored.data[previousMonthKey(year, month).key],
      pdfConfig: loadPdfExportConfig(),
    });
    const blob = new Blob([html], { type: 'text/html;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const win = window.open(url, '_blank');
    if (win) {
      win.addEventListener('load', () => {
        win.focus();
        win.print();
      });
      onNotify?.(
        'success',
        tr('فُتح ملخص PDF للعرض؛ من نافذة الطباعة اختر «حفظ بصيغة PDF».', 'The PDF summary is open. Choose “Save as PDF” in the print dialog.')
      );
    } else {
      triggerBlobDownload(blob, `${language === 'ar' ? 'ملخص-الفلوميتر' : 'flowmeter-summary'}-${monthKey}.html`);
      onNotify?.(
        'info',
        tr('تعذر فتح نافذة الطباعة فنزّلت ملخص العرض كملف HTML؛ افتحه واطبعه أو احفظه PDF.', 'Could not open the print window, so the summary was downloaded as HTML. Open it to print or save as PDF.')
      );
    }
    window.setTimeout(() => URL.revokeObjectURL(url), 60_000);
  };

  // مكان على فلوميتر مشترك: «قبل» = آخر «بعد» مسجل على نفس الفلوميتر
  // (مثال: أرينبه المرتفعة الأحد ثم المنخفضة الاثنين). لا نكتب فوق قيمة
  // كتبها المستخدم بنفسه؛ نحدّث فقط الفراغ أو القيمة التلقائية السابقة.
  useEffect(() => {
    const target = regions.find((r) => r.name === formRegion);
    const last =
      !editingKey && target?.meter === 'shared'
        ? findSharedMeterLastReading(stored.data, regions, formRegion, formDate)
        : null;
    const previousAutomatic = autoBeforeValueRef.current;
    const editedManually = beforeEditedManuallyRef.current;
    const nextAutomatic = last?.after ?? null;
    setFormBefore((prev) =>
      resolveAutomaticBeforeReading(prev, previousAutomatic, nextAutomatic, editedManually)
    );
    if (!last || !target?.meterGroup || editedManually) {
      setAutoBeforeSource(null);
      autoBeforeValueRef.current = null;
      return;
    }
    setAutoBeforeSource({ ...last, group: target.meterGroup });
    autoBeforeValueRef.current = String(last.after);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [formRegion, formDate, stored.data, regions, editingKey]);

  const formQuantity =
    formBefore.trim() !== '' && formAfter.trim() !== '' &&
    Number.isFinite(Number(formBefore)) && Number.isFinite(Number(formAfter))
      ? Number(formAfter) - Number(formBefore)
      : null;

  const clearForm = () => {
    photoReadRequestRef.current += 1;
    setFormRegion('');
    setFormDate(todayIso);
    setFormBefore('');
    setFormAfter('');
    setFormPhoto(null);
    setFormPhotoTouched(false);
    setPhotoReadingState('idle');
    setPhotoCandidates([]);
    autoAfterValueRef.current = null;
    setFormErrors([]);
    setEditingKey(null);
    setAutoBeforeSource(null);
    autoBeforeValueRef.current = null;
    beforeEditedManuallyRef.current = false;
  };

  const handleFormPhoto = async (file: File | undefined) => {
    if (!file) return;
    const allowCloud = confirmCloudOcrConsent(language === 'en');
    const requestId = ++photoReadRequestRef.current;
    setFormPhoto(null);
    setFormPhotoTouched(true);
    setPhotoCandidates([]);
    setPhotoReadingState('reading');
    try {
      const compressedPhoto = await compressPhotoToDataUrl(file);
      if (requestId !== photoReadRequestRef.current) return;
      setFormPhoto(compressedPhoto);
    } catch (e) {
      if (requestId !== photoReadRequestRef.current) return;
      setPhotoReadingState('unreadable');
      onNotify?.('error', translateFlowmeterTemplateMessage(e instanceof Error ? e.message : 'تعذر حفظ الصورة.', language));
      return;
    }
    // اقرأ القراءة من الصورة نفسها وعبّي «بعد» تلقائيًا إن قُرئت
    // بثقة — لا نكتب فوق قيمة كتبها يوسف بيده، ولا تعبئة عند الغموض.
    const beforeNum = formBefore.trim() !== '' && Number.isFinite(Number(formBefore))
      ? Number(formBefore) : null;
    const { value, candidates } = await readFlowmeterPhoto(file, beforeNum, { allowCloud })
      .catch(() => ({ value: null, candidates: [] }));
    if (requestId !== photoReadRequestRef.current) return;
    if (value === null) {
      const safeCandidates = candidates.filter((candidate) => Number.isFinite(candidate) && candidate > 0);
      setPhotoCandidates(safeCandidates);
      setPhotoReadingState(safeCandidates.length > 0 ? 'ambiguous' : 'unreadable');
      onNotify?.('info', safeCandidates.length > 0
        ? tr('ظهرت قراءات محتملة غير مؤكدة من الصورة — اختر الرقم المطابق أو اكتب القراءة يدويًا.', 'The photo contains possible, unconfirmed readings. Choose the matching number or enter the reading manually.')
        : tr('أُرفقت الصورة، لكن لم أستطع قراءة الرقم منها — اكتب قراءة «بعد» يدويًا.', 'The photo was attached, but its reading could not be recognized. Enter the “After” reading manually.'));
      return;
    }
    setPhotoCandidates([]);
    let filled = false;
    setFormAfter((prev) => {
      if (prev.trim() === '' || prev === autoAfterValueRef.current) {
        filled = true;
        return String(value);
      }
      return prev;
    });
    if (filled) {
      autoAfterValueRef.current = String(value);
      setPhotoReadingState('filled');
      onNotify?.('success', tr(`قُرئت القراءة من الصورة وعُبّئت في «بعد»: ${value} — راجعها وعدّلها إن لزم ثم اضغط حفظ.`, `Reading ${value} was recognized and filled into “After”. Review or edit it, then save.`));
    } else {
      setPhotoReadingState('idle');
      onNotify?.('info', tr(`قرأت من الصورة ${value}، لكن «بعد» مكتوب يدويًا فلم أغيّره.`, `Recognized ${value} from the photo, but left “After” unchanged because it was entered manually.`));
    }
  };

  const selectPhotoCandidate = (candidate: number) => {
    if (!photoCandidates.includes(candidate)) return;
    setFormAfter(String(candidate));
    autoAfterValueRef.current = null;
    setPhotoCandidates([]);
    setPhotoReadingState('selected');
    onNotify?.('info', tr(`اخترت القراءة المحتملة ${candidate}؛ راجعها قبل الحفظ.`, `Selected possible reading ${candidate}; review it before saving.`));
  };

  const handleSaveReading = (e: React.FormEvent) => {
    e.preventDefault();
    const errors = validateFlowmeterReadingForm(
      { region: formRegion, date: formDate, before: formBefore, after: formAfter },
      regions
    );
    setFormErrors(errors);
    if (errors.length > 0) return;
    const targetMonthKey = formDate.slice(0, 7);
    const existing = stored.data[targetMonthKey]?.[formRegion]?.[formDate];
    const isSameEditing = editingKey === `${formRegion}|${formDate}`;
    if (existing && (existing.before !== null || existing.after !== null) && !isSameEditing) {
      const ok = window.confirm(
        tr(`توجد قراءة مسجلة لمنطقة «${formRegion}» بتاريخ ${formDate} (قبل: ${existing.before ?? '—'}، بعد: ${existing.after ?? '—'}). هل تريد استبدالها بالقراءة الجديدة؟`, `A reading is already saved for “${formRegion}” on ${formDate} (Before: ${existing.before ?? '—'}, After: ${existing.after ?? '—'}). Replace it with the new reading?`)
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
      return { ...prev, data: { ...prev.data, [targetMonthKey]: nextMonthData }, photos: nextPhotos };
    });
    // اعرض شهر القراءة المحفوظة حتى تظهر فوراً في القائمة والجدول والمؤشرات
    setYear(Number(formDate.slice(0, 4)));
    setMonth(Number(formDate.slice(5, 7)));
    onNotify?.('success', isSameEditing
      ? tr(`تم تحديث قراءة «${formRegion}» بتاريخ ${formDate}.`, `Updated the reading for “${formRegion}” on ${formDate}.`)
      : tr(`تم حفظ قراءة «${formRegion}» بتاريخ ${formDate} — الكمية ${formQuantity ?? '—'}.`, `Saved the reading for “${formRegion}” on ${formDate} — quantity ${formQuantity ?? '—'}.`));
    clearForm();
  };

  const editReading = (region: string, date: string, before: number | null, after: number | null) => {
    photoReadRequestRef.current += 1;
    setPhotoCandidates([]);
    setPhotoReadingState('idle');
    autoAfterValueRef.current = null;
    beforeEditedManuallyRef.current = true;
    autoBeforeValueRef.current = null;
    setAutoBeforeSource(null);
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
    if (!window.confirm(tr(`حذف قراءة «${region}» بتاريخ ${date}؟ سيتم حذفها من الجدول الشهري والمؤشرات والتصدير.`, `Delete the reading for “${region}” on ${date}? It will be removed from the monthly grid, indicators, and exports.`))) return;
    setStored((prev) => ({
      ...prev,
      data: { ...prev.data, [monthKey]: deleteFlowmeterReading(prev.data[monthKey] || {}, region, date) },
    }));
    if (editingKey === `${region}|${date}`) clearForm();
    onNotify?.('success', tr(`تم حذف قراءة «${region}» بتاريخ ${date}.`, `Deleted the reading for “${region}” on ${date}.`));
  };

  const allReadings = listFlowmeterReadings(data).filter((r) => activeRegionNames.has(r.region));
  const completeReadingsCount = allReadings.filter((r) => r.quantity !== null).length;
  const partialReadingsCount = allReadings.length - completeReadingsCount;
  const searchedReadings = allReadings.filter((r) => {
    const q = readingsSearch.trim();
    return !q || r.region.includes(q) || r.date.includes(q);
  });
  // افتراضياً آخر 5 قراءات مضافة فقط؛ البحث يعمل على الكل ويعرض كل المطابقات، وزر «إظهار الكل» يعرض القائمة كاملة.
  const readings = readingsSearch.trim() || showAllReadings ? searchedReadings : searchedReadings.slice(0, 5);

  // التحديد يخص شهر العرض؛ تغيير الشهر يلغيه حتى لا يُحذف/يُعدَّل شهر آخر
  useEffect(() => {
    setSelectedReadingKeys(new Set());
    lastSelectedReadingIndexRef.current = null;
    setBulkEditOpen(false);
  }, [monthKey]);

  const selectedReadings = allReadings.filter((r) =>
    selectedReadingKeys.has(flowmeterReadingKey(r.region, r.date))
  );
  const selectedQuantityTotal = selectedReadings.reduce(
    (sum, r) => sum + (r.quantity ?? 0),
    0
  );
  const allVisibleSelected =
    readings.length > 0 &&
    readings.every((r) => selectedReadingKeys.has(flowmeterReadingKey(r.region, r.date)));

  const toggleReadingSelection = (index: number, shiftKey: boolean) => {
    const target = readings[index];
    if (!target) return;
    setSelectedReadingKeys((prev) => {
      const next = new Set(prev);
      const key = flowmeterReadingKey(target.region, target.date);
      const selecting = !next.has(key);
      const anchorIndex = lastSelectedReadingIndexRef.current;
      if (shiftKey && anchorIndex !== null && anchorIndex !== index) {
        const [from, to] = anchorIndex < index ? [anchorIndex, index] : [index, anchorIndex];
        for (let i = from; i <= to; i += 1) {
          const r = readings[i];
          if (!r) continue;
          const k = flowmeterReadingKey(r.region, r.date);
          if (selecting) next.add(k);
          else next.delete(k);
        }
      } else if (selecting) {
        next.add(key);
      } else {
        next.delete(key);
      }
      return next;
    });
    lastSelectedReadingIndexRef.current = index;
  };

  const selectReadings = (list: typeof allReadings) =>
    setSelectedReadingKeys(
      new Set(list.map((r) => flowmeterReadingKey(r.region, r.date)))
    );

  const deleteSelectedReadings = () => {
    if (selectedReadings.length === 0) return;
    const ok = window.confirm(
      `${tr('حذف', 'Permanently delete')} ${selectedReadings.length} ${tr('قراءة محددة من شهر', 'selected reading(s) from')} ${monthKey}?\n` +
        `${tr('إجمالي كمياتها', 'Their total quantity is')} ${selectedQuantityTotal.toLocaleString('en-US')}. ` +
        tr('ستُحذف من الجدول الشهري والمؤشرات والتصدير، وتبقى صور المناطق كما هي.', 'They will be removed from the monthly grid, indicators, and exports; location photos will remain unchanged.')
    );
    if (!ok) return;
    const targets = selectedReadings.map((r) => ({ region: r.region, date: r.date }));
    setStored((prev) => ({
      ...prev,
      data: {
        ...prev.data,
        [monthKey]: deleteFlowmeterReadings(prev.data[monthKey] || {}, targets).data,
      },
    }));
    if (editingKey && selectedReadingKeys.has(editingKey)) clearForm();
    setSelectedReadingKeys(new Set());
    setBulkEditOpen(false);
    onNotify?.('success', tr(`تم حذف ${targets.length} قراءة محددة من شهر ${monthKey}.`, `Deleted ${targets.length} selected reading(s) from ${monthKey}.`));
  };

  const applyBulkEdit = () => {
    const field = (
      mode: 'keep' | 'set' | 'delta',
      raw: string
    ): FlowmeterBulkEditPatch['before'] =>
      mode === 'keep' ? { mode: 'keep' } : { mode, value: Number(raw) };
    const patch: FlowmeterBulkEditPatch = {
      before: field(bulkBeforeMode, bulkBeforeValue),
      after: field(bulkAfterMode, bulkAfterValue),
      ...(bulkQuantityMode === 'keep'
        ? {}
        : { quantity: { mode: bulkQuantityMode, value: Number(bulkQuantityValue) } }),
    };
    const targets = selectedReadings.map((r) => ({ region: r.region, date: r.date }));
    const result = bulkEditFlowmeterReadings(data, targets, patch);
    if (result.errors.length > 0) {
      setBulkEditErrors(result.errors.slice(0, 5));
      return;
    }
    setStored((prev) => {
      // إعادة الحساب على أحدث حالة حتى لا يضيع تعديل متزامن
      const fresh = bulkEditFlowmeterReadings(prev.data[monthKey] || {}, targets, patch);
      return fresh.errors.length > 0
        ? prev
        : { ...prev, data: { ...prev.data, [monthKey]: fresh.data } };
    });
    setBulkEditErrors([]);
    setBulkEditOpen(false);
    onNotify?.(
      'success',
      tr(`تم تعديل ${result.updated} قراءة محددة في شهر ${monthKey} وتحديث الكميات والمؤشرات والتصدير.`, `Updated ${result.updated} selected reading(s) in ${monthKey}, including quantities, indicators, and exports.`)
    );
  };

  const handleImportFile = async (file: File | undefined) => {
    if (!file) return;
    setImporting(true);
    setImportPreview(null);
    try {
      const result = await parseFlowmeterExcelFile(file, regions);
      if (!result.ok) {
        onNotify?.('error', translateFlowmeterImportMessage(result.error, language));
        return;
      }
      setImportFileName(file.name);
      setImportMode('merge');
      setImportPreview(result.preview);
    } catch {
      onNotify?.('error', tr('تعذر استيراد ملف Excel؛ تأكد أنه من نفس نوع ملف قراءة الفلوميتر + الكمية.', 'Could not import the Excel file. Make sure it matches the “Flowmeter Reading + Quantity” workbook format.'));
    } finally {
      setImporting(false);
    }
  };

  const importExistingReadings = importPreview
    ? listFlowmeterReadings(stored.data[importPreview.monthKey] || {})
    : [];
  const importExistingCount = importExistingReadings.length;
  const importExistingPartialCount = importExistingReadings.filter(
    (r) => r.quantity === null
  ).length;

  const confirmImport = () => {
    if (!importPreview) return;
    if (importMode === 'replace' && importExistingCount > 0) {
      const ok = window.confirm(
        tr(`استبدال شهر ${importPreview.monthKey} بالكامل سيحذف ${importExistingCount} قراءة مسجلة حالياً (${importExistingCount - importExistingPartialCount} كاملة${importExistingPartialCount > 0 ? ` و${importExistingPartialCount} ناقصة` : ''}) ويضع قراءات الملف مكانها. هل أنت متأكد؟`, `Replacing all of ${importPreview.monthKey} will delete ${importExistingCount} currently saved reading(s) (${importExistingCount - importExistingPartialCount} complete${importExistingPartialCount > 0 ? ` and ${importExistingPartialCount} partial` : ''}) and use the file's readings instead. Are you sure?`)
      );
      if (!ok) return;
    }
    const preview = importPreview;
    setStored((prev) => ({
      ...prev,
      data: {
        ...prev.data,
        [preview.monthKey]: applyFlowmeterImport(prev.data[preview.monthKey] || {}, preview.data, importMode),
      },
    }));
    setYear(preview.year);
    setMonth(preview.month);
    setImportPreview(null);
    onNotify?.(
      'success',
      tr(`تم الاستيراد الذكي من «${importFileName}»: ${preview.readingsCount} قراءة كاملة${preview.partialCount ? ` و${preview.partialCount} ناقصة` : ''} لـ${preview.matchedRegions.length} منطقة في شهر ${preview.monthKey}، إجمالي الكمية ${preview.totalQuantity.toLocaleString('en-US')}.`, `Smart-imported “${importFileName}”: ${preview.readingsCount} complete${preview.partialCount ? ` and ${preview.partialCount} partial` : ''} reading(s) for ${preview.matchedRegions.length} location(s) in ${preview.monthKey}; total quantity ${preview.totalQuantity.toLocaleString('en-US')}.`)
    );
  };

  const handleExport = async () => {
    setExporting(true);
    try {
      const blob = await exportFlowmeterMonthlyToExcelBlob({
        year,
        month,
        regions: regions,
        data,
        photos,
        previousData: stored.data[previousMonthKey(year, month).key],
        previousDates: monthDayDates(previousMonthKey(year, month).year, previousMonthKey(year, month).month),
        language,
        styleConfig: adaptExcelStyleForTemplate(excelStyle, {
          name: tr('قراءة الفلوميتر + الكمية', 'Flowmeter Reading + Quantity'),
          labels: language === 'ar'
            ? ['المنطقة / المدينة', 'قبل', 'بعد', 'الكمية', 'الإجمالي', 'صورة القراءة', 'المؤشرات والتحليل', ...regions.map((r) => r.name)]
            : ['Location / City', 'Before', 'After', 'Quantity', 'Total', 'Reading photo', 'Indicators & Analysis', ...regions.map((r) => r.name)],
        }),
      });
      triggerBlobDownload(blob, `${language === 'ar' ? 'قراءة-الفلوميتر-والكمية' : 'flowmeter-reading-quantity'}-${monthKey}.xlsx`);
      onNotify?.('success', tr('تم تصدير Excel بصيغ حية ومؤشرات وصور القراءة المضمّنة.', 'Excel exported with live formulas, indicators, and embedded reading photos.'));
    } catch {
      onNotify?.('error', tr('تعذر تصدير Excel.', 'Could not export Excel.'));
    } finally {
      setExporting(false);
    }
  };

  const grandTotal = regions.reduce(
    (sum, r) => sum + computeRegionIndicators(data[r.name], dates).total,
    0
  );

  const prevMonth = previousMonthKey(year, month);
  const analysis = useMemo(
    () =>
      computeFlowmeterAnalysis({
        data,
        dates,
        regions,
        previousData: stored.data[prevMonth.key],
        previousDates: monthDayDates(prevMonth.year, prevMonth.month),
      }),
    // data/dates تتغير مع الشهر والتعبئة؛ stored.data يشمل الشهر السابق
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [stored.data, monthKey, regions]
  );
  const insights = useMemo(() => buildFlowmeterInsights(analysis, language), [analysis, language]);
  const fmtNum = (n: number) => n.toLocaleString('en-US', { maximumFractionDigits: 2 });
  const chartTick = { fill: '#94a3b8', fontSize: 11 };
  const chartTooltipStyle = {
    backgroundColor: '#0f172a',
    border: '1px solid #334155',
    borderRadius: 12,
    color: '#f8fafc',
    fontSize: 12,
  } as const;
  const rankingChartData = (showAllRegionsChart ? analysis.ranking : analysis.ranking.slice(0, 10)).map(
    (r) => ({ name: r.name, total: r.total, sharePercent: r.sharePercent })
  );
  const summaryCards: Array<{ label: string; value: string; hint: string; danger?: boolean }> = [
    {
      label: tr('إجمالي كمية الشهر', 'Monthly quantity total'),
      value: fmtNum(analysis.total),
      hint:
        analysis.partialReadingsCount > 0
          ? tr(`${analysis.readingsCount} قراءة كاملة + ${analysis.partialReadingsCount} ناقصة (بلا كمية) = ${analysis.readingsCount + analysis.partialReadingsCount} إجمالاً`, `${analysis.readingsCount} complete + ${analysis.partialReadingsCount} partial (no quantity) = ${analysis.readingsCount + analysis.partialReadingsCount} total`)
          : tr(`${analysis.readingsCount} قراءة كاملة`, `${analysis.readingsCount} complete reading(s)`),
    },
    { label: tr('المتوسط اليومي', 'Daily average'), value: fmtNum(analysis.dailyAverage), hint: tr(`على ${analysis.filledDaysCount} يوم معبأ`, `Across ${analysis.filledDaysCount} filled day(s)`) },
    {
      label: tr('أعلى منطقة', 'Top location'),
      value: analysis.topRegion ? analysis.topRegion.name : '—',
      hint: analysis.topRegion ? `${fmtNum(analysis.topRegion.total)} (${fmtNum(analysis.topRegion.sharePercent)}% ${tr('من الإجمالي', 'of total')})` : tr('لا توجد قراءات بعد', 'No readings yet'),
    },
    { label: tr('نسبة اكتمال التعبئة', 'Entry completion'), value: `${analysis.completionPercent}%`, hint: tr('من المناطق ذات الفلوميتر × أيام الشهر', 'Metered locations × days in the month') },
    { label: tr('المناطق المعبأة', 'Locations with entries'), value: `${analysis.filledRegions}/${analysis.regionsCount}`, hint: tr(`${analysis.unfilledRegions.length} منطقة لم تُعبأ`, `${analysis.unfilledRegions.length} location(s) without entries`) },
    {
      label: tr('قراءات سالبة / شاذة', 'Negative / unusual readings'),
      value: `${analysis.negatives.length} / ${analysis.spikes.length}`,
      hint: tr('سالبة (بعد < قبل) / قفزات فوق متوسط المنطقة', 'Negative (After < Before) / spikes above location average'),
      danger: analysis.negatives.length + analysis.spikes.length > 0,
    },
  ];

  return (
    <div data-testid="flowmeter-monthly-view" className="space-y-4" dir={dir} lang={language}>
      <div className="glass-surface rounded-2xl p-4 flex flex-wrap items-end gap-3">
        <div className="space-y-1">
          <label className="block text-[11px] font-bold">{tr('الشهر', 'Month')}</label>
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
          <label className="block text-[11px] font-bold">{tr('السنة', 'Year')}</label>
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
          {dates.length} {tr('يوم', 'days')} · {regions.length} {tr('منطقة', 'regions')} · TOTAL:{' '}
          <span className="font-mono-num text-emerald-700 dark:text-emerald-300">{grandTotal.toLocaleString('en-US')}</span>
        </div>
        <input
          ref={importFileInput}
          type="file"
          accept=".xlsx,.xls"
          className="hidden"
          aria-label={tr('ملف Excel للاستيراد الذكي', 'Excel file for smart import')}
          onChange={(e) => { void handleImportFile(e.target.files?.[0]); e.target.value = ''; }}
        />
        <button
          type="button"
          data-testid="flowmeter-import-excel-btn"
          disabled={importing}
          onClick={() => importFileInput.current?.click()}
          className="ms-auto inline-flex items-center gap-1.5 rounded-xl border border-emerald-500/50 bg-emerald-500/10 px-4 py-2 text-xs font-bold text-emerald-700 dark:text-emerald-300 disabled:opacity-50"
        >
          <Upload className="w-3.5 h-3.5" />
          <span>{importing ? tr('جاري قراءة الملف…', 'Reading file…') : tr('استيراد ذكي من Excel', 'Smart Excel import')}</span>
        </button>
        <button
          type="button"
          data-testid="flowmeter-export-excel-btn"
          disabled={exporting}
          onClick={() => void handleExport()}
          className="accent-btn inline-flex items-center gap-1.5 rounded-xl px-4 py-2 text-xs font-bold text-white disabled:opacity-50"
        >
          <Download className="w-3.5 h-3.5" />
          <span>{exporting ? tr('جاري التصدير…', 'Exporting…') : tr('تصدير Excel', 'Export Excel')}</span>
        </button>
        <button
          type="button"
          data-testid="flowmeter-export-pdf-btn"
          onClick={handleExportPdfSummary}
          className="inline-flex items-center gap-1.5 rounded-xl border border-rose-500/50 bg-rose-500/10 px-4 py-2 text-xs font-bold text-rose-700 dark:text-rose-300"
        >
          <FileText className="w-3.5 h-3.5" />
          <span>{tr('ملخص PDF للعرض', 'PDF summary')}</span>
        </button>
        <button
          type="button"
          data-testid="flowmeter-regions-manager-btn"
          onClick={() => setShowRegionsManager((v) => !v)}
          className="inline-flex items-center gap-1.5 rounded-xl border border-violet-500/50 bg-violet-500/10 px-4 py-2 text-xs font-bold text-violet-700 dark:text-violet-300"
        >
          <MapPin className="w-3.5 h-3.5" />
          <span>{showRegionsManager ? tr('إخفاء إدارة الأماكن', 'Hide region manager') : `${tr('إدارة الأماكن', 'Manage regions')} (${regions.length})`}</span>
        </button>
        <p className="w-full text-[11px] text-slate-500 dark:text-slate-400">
          {tr('سجّل القراءة من النموذج بالأسفل (منطقة، قراءة قبل/بعد، كمية، صورة قراءة)، أو من الجدول الشهري الواسع، أو ارفع ملف Excel قراءة من نفس نوع الملف المرجعي وسيستورده «الاستيراد الذكي» بعد معاينة. الكمية تُحسب تلقائياً (بعد − قبل)، وصورة القراءة تُضغط وتُحفظ محلياً وتُضمّن في Excel.', 'Enter readings in the form below (region, before/after values, quantity, and photo), use the monthly grid, or upload a compatible Excel workbook for preview and smart import. Quantity is calculated automatically (after − before); reading photos are compressed, saved locally, and included in Excel exports.')}
        </p>
      </div>


      {/* إدارة الأماكن/المناطق: إضافة مكان + تحديد عدة أماكن وحذفهم مرة واحدة */}
      <Collapsible open={showRegionsManager}>
        <div data-testid="flowmeter-regions-manager" className="glass-surface rounded-2xl p-4 space-y-3 border border-violet-500/40">
          <div className="flex flex-wrap items-center gap-2">
            <MapPin className="w-4 h-4 text-violet-600 dark:text-violet-400" aria-hidden="true" />
            <div className="text-sm font-bold">{tr(`أماكن القالب — المناطق / المدن (${regions.length})`, `Template locations — regions / cities (${regions.length})`)}</div>
            <span className="text-[11px] text-slate-500 dark:text-slate-400">
              {tr('حدّد عدة أماكن بمربع الاختيار (Shift+نقرة لنطاق) واحذفهم مرة واحدة، أو أضف مكاناً جديداً.', 'Select multiple locations with the checkboxes (Shift-click for a range) and delete them at once, or add a new location.')}
              {tr('حذف المكان يخفيه من القالب والتصدير ولا يحذف قراءاته وصوره من التخزين.', 'Deleting a location hides it from the template and exports but does not delete its readings or photos from storage.')}
            </span>
          </div>

          <div className="flex flex-wrap items-end gap-2">
            <label className="space-y-1 text-[11px] font-bold">
              <span>{tr('اسم المكان الجديد *', 'New location name *')}</span>
              <input
                data-testid="flowmeter-new-region-name"
                value={newRegionName}
                onChange={(e) => setNewRegionName(e.target.value)}
                onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); handleAddRegion(); } }}
                placeholder={tr('مثال: حي النرجس', 'e.g. Al Narjis District')}
                className="block w-52 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2 text-xs font-bold"
              />
            </label>
            <label className="space-y-1 text-[11px] font-bold">
              <span>{tr('المدينة (اختياري)', 'City (optional)')}</span>
              <input
                data-testid="flowmeter-new-region-city"
                dir="ltr"
                value={newRegionCity}
                onChange={(e) => setNewRegionCity(e.target.value)}
                onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); handleAddRegion(); } }}
                placeholder="Al Narjis"
                className="block w-44 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2 text-xs font-bold"
              />
            </label>
            <label className="space-y-1 text-[11px] font-bold">
              <span>{tr('الفلوميتر', 'Flowmeter')}</span>
              <select
                data-testid="flowmeter-new-region-meter"
                value={newRegionMeter}
                onChange={(e) => setNewRegionMeter(e.target.value as FlowmeterMeterKind)}
                className="block rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2 text-xs font-bold"
              >
                <option value="own">{tr('له فلوميتره', 'Dedicated flowmeter')}</option>
                <option value="shared">{tr('نفس الفلوميتر (مشترك)', 'Shared flowmeter')}</option>
                <option value="none">{tr('لا يوجد فلوميتر', 'No flowmeter')}</option>
              </select>
            </label>
            {newRegionMeter === 'shared' && (
              <label className="space-y-1 text-[11px] font-bold">
                <span>{tr('مجموعة الفلوميتر المشترك *', 'Shared flowmeter group *')}</span>
                <input
                  data-testid="flowmeter-new-region-meter-group"
                  list="flowmeter-meter-groups"
                  value={newRegionMeterGroup}
                  onChange={(e) => setNewRegionMeterGroup(e.target.value)}
                  placeholder={tr('اختر مجموعة أو اكتب اسماً جديداً', 'Choose a group or enter a new name')}
                  className="block w-52 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2 text-xs font-bold"
                />
              </label>
            )}
            <datalist id="flowmeter-meter-groups">
              {flowmeterSharedMeterGroups(regions).map((g) => (
                <option key={g} value={g} />
              ))}
            </datalist>
            <button
              type="button"
              data-testid="flowmeter-add-region-btn"
              onClick={handleAddRegion}
              className="accent-btn inline-flex items-center gap-1.5 rounded-xl px-4 py-2 text-xs font-bold text-white"
            >
              <Plus className="w-4 h-4" /> {tr('إضافة مكان', 'Add location')}
            </button>
            {stored.regions && (
              <button
                type="button"
                data-testid="flowmeter-restore-regions-btn"
                onClick={restoreDefaultRegions}
                className="rounded-xl border border-slate-300 dark:border-slate-700 px-3 py-2 text-xs font-bold"
              >
                {tr('استعادة الأماكن الافتراضية (37)', 'Restore default locations (37)')}
              </button>
            )}
          </div>
          {regionEditErrors.length > 0 && (
            <ul role="alert" className="space-y-1 text-[11px] font-bold text-rose-600 dark:text-rose-300">
              {regionEditErrors.map((err) => <li key={err}>{translateFlowmeterTemplateMessage(err, language)}</li>)}
            </ul>
          )}

          <div className="flex flex-wrap items-center gap-2 text-[11px]">
            <button
              type="button"
              data-testid="flowmeter-regions-select-all"
              onClick={() => setSelectedRegionNames(new Set(regions.map((r) => r.name)))}
              className="rounded-lg border border-slate-300 dark:border-slate-700 px-2.5 py-1 font-bold"
            >
              {tr(`تحديد كل الأماكن (${regions.length})`, `Select all locations (${regions.length})`)}
            </button>
            {selectedRegionNames.size > 0 && (
              <>
                <span data-testid="flowmeter-regions-selected-count" className="font-bold text-violet-700 dark:text-violet-300">
                  {tr(`محدد: ${selectedRegionNames.size} مكان`, `Selected: ${selectedRegionNames.size} location(s)`)}
                </span>
                <button
                  type="button"
                  data-testid="flowmeter-regions-bulk-delete-btn"
                  onClick={() => deleteRegionsWithConfirm([...selectedRegionNames])}
                  className="inline-flex items-center gap-1 rounded-lg border border-rose-400/50 bg-rose-500/10 px-2.5 py-1 font-bold text-rose-700 dark:text-rose-300"
                >
                  <Trash2 className="w-3 h-3" /> {tr(`حذف الأماكن المحددة مرة واحدة (${selectedRegionNames.size})`, `Delete selected locations (${selectedRegionNames.size})`)}
                </button>
                <span className="inline-flex flex-wrap items-center gap-1.5">
                  <input
                    data-testid="flowmeter-assign-meter-group"
                    list="flowmeter-meter-groups"
                    value={assignMeterGroup}
                    onChange={(e) => setAssignMeterGroup(e.target.value)}
                    placeholder={tr('اسم مجموعة الفلوميتر المشترك', 'Shared flowmeter group name')}
                    className="w-52 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-2.5 py-1 font-bold"
                  />
                  <button
                    type="button"
                    data-testid="flowmeter-regions-assign-shared-btn"
                    onClick={() => assignSelectedRegionsMeter('shared')}
                    className="rounded-lg border border-sky-500/40 bg-sky-500/10 px-2.5 py-1 font-bold text-sky-700 dark:text-sky-300"
                  >
                    {tr('ربط المحدد بنفس الفلوميتر', 'Link selected to shared flowmeter')}
                  </button>
                  <button
                    type="button"
                    data-testid="flowmeter-regions-assign-own-btn"
                    onClick={() => assignSelectedRegionsMeter('own')}
                    className="rounded-lg border border-slate-300 dark:border-slate-700 px-2.5 py-1 font-bold"
                  >
                    {tr('فلوميتر خاص لكل محدد', 'Dedicated flowmeter for each selected location')}
                  </button>
                  <button
                    type="button"
                    data-testid="flowmeter-regions-assign-none-btn"
                    onClick={() => assignSelectedRegionsMeter('none')}
                    className="rounded-lg border border-amber-500/50 bg-amber-500/10 px-2.5 py-1 font-bold text-amber-700 dark:text-amber-300"
                  >
                    {tr('لا يوجد فلوميتر للمحدد', 'Set selected locations to no flowmeter')}
                  </button>
                </span>
                <button
                  type="button"
                  data-testid="flowmeter-regions-clear-selection"
                  onClick={() => setSelectedRegionNames(new Set())}
                  className="rounded-lg border border-slate-300 dark:border-slate-700 px-2.5 py-1 font-bold"
                >
                  {tr('إلغاء التحديد', 'Clear selection')}
                </button>
              </>
            )}
          </div>

          <ul className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
            {regions.map((region, regionIndex) => {
              const isSelected = selectedRegionNames.has(region.name);
              const count = regionReadingsCount(region.name);
              return (
                <li
                  key={region.name}
                  className={`flex items-center gap-2 rounded-xl border px-3 py-2 text-xs ${
                    isSelected
                      ? 'border-violet-500/60 bg-violet-500/10'
                      : 'border-slate-200 dark:border-slate-700 bg-white/60 dark:bg-slate-900/60'
                  }`}
                >
                  <input
                    type="checkbox"
                    data-testid={`flowmeter-region-select-${region.name}`}
                    aria-label={tr(`تحديد مكان ${region.name}`, `Select location ${region.name}`)}
                    checked={isSelected}
                    onClick={(e) => toggleRegionSelection(regionIndex, e.shiftKey)}
                    onChange={() => undefined}
                    className="h-4 w-4 shrink-0 accent-violet-600"
                  />
                  <span className="min-w-0 flex-1">
                    <span className="block truncate font-bold">{region.name}</span>
                    <span className="block truncate text-[10px] text-slate-500 dark:text-slate-400">
                      {region.city ? `${region.city} · ` : ''}{tr(`${count} قراءة مسجلة`, `${count} saved reading(s)`)} · {meterBadge(region)}
                    </span>
                  </span>
                  <button
                    type="button"
                    data-testid={`flowmeter-region-delete-${region.name}`}
                    aria-label={tr(`حذف مكان ${region.name}`, `Delete location ${region.name}`)}
                    title={tr(`حذف مكان «${region.name}» من القالب`, `Remove “${region.name}” from the template`)}
                    onClick={() => deleteRegionsWithConfirm([region.name])}
                    className="shrink-0 rounded-lg border border-rose-400/50 bg-rose-500/10 p-1.5 text-rose-700 dark:text-rose-300"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </li>
              );
            })}
          </ul>
        </div>
      </Collapsible>

      {/* معاينة الاستيراد الذكي قبل الحفظ */}
      {importPreview && (
        <div data-testid="flowmeter-import-preview" className="glass-surface rounded-2xl p-4 space-y-3 border border-emerald-500/40">
          <div className="flex flex-wrap items-center gap-2">
            <FileSpreadsheet className="w-4 h-4 text-emerald-600 dark:text-emerald-400" aria-hidden="true" />
              <div className="text-sm font-bold">{tr('معاينة الاستيراد الذكي —', 'Smart import preview —')} <span dir="auto">{importFileName}</span></div>
            <span className="text-[11px] text-slate-500 dark:text-slate-400">{tr('ورقة', 'Sheet')} «<span dir="auto">{importPreview.sheetName}</span>» · {tr('لم يُحفظ شيء بعد', 'Nothing has been saved yet')}</span>
            <button
              type="button"
              data-testid="flowmeter-import-cancel-btn"
              onClick={() => setImportPreview(null)}
              className="ms-auto inline-flex items-center gap-1 rounded-lg border border-slate-300 dark:border-slate-700 px-2.5 py-1.5 text-[11px] font-bold"
            >
              <X className="w-3.5 h-3.5" /> {tr('إلغاء دون تغيير', 'Cancel without changes')}
            </button>
          </div>
          <div className="grid grid-cols-2 md:grid-cols-3 xl:grid-cols-6 gap-3 text-center">
            {[
              [tr('الشهر المكتشف', 'Detected month'), importPreview.monthKey],
              [tr('المناطق المطابقة', 'Matched locations'), `${importPreview.matchedRegions.length}/${regions.length}`],
              [tr('أيام القراءات', 'Reading days'), String(importPreview.daysCount)],
              [tr('قراءات كاملة', 'Complete readings'), String(importPreview.readingsCount)],
              [tr('قراءات ناقصة / سالبة', 'Partial / negative readings'), `${importPreview.partialCount} / ${importPreview.negativeCount}`],
              [tr('إجمالي الكمية', 'Total quantity'), importPreview.totalQuantity.toLocaleString('en-US')],
            ].map(([label, value]) => (
              <div key={label} className="rounded-2xl border border-slate-200 dark:border-slate-700 bg-white/60 dark:bg-slate-900/60 p-3 space-y-1">
                <div className="text-[11px] font-bold text-slate-500 dark:text-slate-400">{label}</div>
                <div className="text-base font-black font-mono-num">{value}</div>
              </div>
            ))}
          </div>
          {importPreview.unmatchedRegions.length > 0 && (
            <p className="text-xs text-amber-700 dark:text-amber-300">
              {tr(`مناطق في الملف لم تطابق مناطق القالب ولن تُستورد (${importPreview.unmatchedRegions.length}): ${importPreview.unmatchedRegions.join('، ')}`, `Locations in the file that do not match the template and will not be imported (${importPreview.unmatchedRegions.length}): ${importPreview.unmatchedRegions.join(', ')}`)}
            </p>
          )}
          {importPreview.warnings.map((warning) => (
            <p key={warning} className="flex items-start gap-1.5 text-xs text-amber-700 dark:text-amber-300">
              <AlertTriangle className="w-3.5 h-3.5 mt-0.5 shrink-0" aria-hidden="true" /> {translateFlowmeterImportMessage(warning, language)}
            </p>
          ))}
          {importExistingCount > 0 ? (
            <fieldset className="space-y-2">
              <legend className="text-xs font-bold">
                {tr(`توجد ${importExistingCount} قراءة مسجلة حالياً في شهر ${importPreview.monthKey} (${importExistingCount - importExistingPartialCount} كاملة${importExistingPartialCount > 0 ? ` و${importExistingPartialCount} ناقصة` : ''})؛ اختر طريقة الاستيراد:`, `${importExistingCount} reading(s) are already saved for ${importPreview.monthKey} (${importExistingCount - importExistingPartialCount} complete${importExistingPartialCount > 0 ? ` and ${importExistingPartialCount} partial` : ''}). Choose an import method:`)}
              </legend>
              <label className="flex items-start gap-2 text-xs cursor-pointer">
                <input type="radio" name="flowmeter-import-mode" value="merge" checked={importMode === 'merge'} onChange={() => setImportMode('merge')} className="mt-0.5" />
                <span><b>{tr('دمج (موصى به):', 'Merge (recommended):')}</b> {tr('قراءات الملف تحدّث نفس المنطقة/اليوم، وباقي قراءاتك الحالية تبقى كما هي.', 'File readings update the same location/day; all other existing readings remain unchanged.')}</span>
              </label>
              <label className="flex items-start gap-2 text-xs cursor-pointer">
                <input type="radio" name="flowmeter-import-mode" value="replace" checked={importMode === 'replace'} onChange={() => setImportMode('replace')} className="mt-0.5" />
                <span><b>{tr('استبدال الشهر كله:', 'Replace entire month:')}</b> {tr('حذف قراءات الشهر الحالية ووضع قراءات الملف مكانها (سيُطلب تأكيد إضافي).', 'Delete the current month’s readings and replace them with the file’s readings (an additional confirmation will be required).')}</span>
              </label>
            </fieldset>
          ) : (
            <p className="text-xs text-slate-500 dark:text-slate-400">{tr(`لا توجد قراءات حالية في شهر ${importPreview.monthKey}؛ ستُضاف قراءات الملف مباشرة عند التأكيد.`, `There are no current readings for ${importPreview.monthKey}; the file readings will be added when you confirm.`)}</p>
          )}
          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              data-testid="flowmeter-import-confirm-btn"
              onClick={confirmImport}
              className="accent-btn inline-flex items-center gap-1.5 rounded-xl px-5 py-2.5 text-xs font-bold text-white"
            >
              <Upload className="w-4 h-4" /> {tr('تأكيد الاستيراد', 'Confirm import')}
            </button>
            <button
              type="button"
              onClick={() => setImportPreview(null)}
              className="inline-flex items-center gap-1.5 rounded-xl border border-slate-300 dark:border-slate-700 px-4 py-2.5 text-xs font-bold"
            >
              {tr('إلغاء', 'Cancel')}
            </button>
          </div>
        </div>
      )}

      {/* نموذج تسجيل قراءة جديدة */}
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
              <span>{editingKey ? tr('تعديل قراءة الفلوميتر', 'Edit flowmeter reading') : tr('نموذج تسجيل قراءة جديدة', 'New reading form')}</span>
            </h2>
            <p className="text-xs text-slate-600 dark:text-slate-400 mt-0.5">
              {tr('عبّئ المنطقة والتاريخ وقراءتي قبل وبعد، والكمية تُحسب تلقائياً · الحقول المعلّمة بـ (*) إلزامية', 'Enter the location, date, and Before/After readings. Quantity is calculated automatically · fields marked (*) are required')}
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
            {tr('الكمية:', 'Quantity:')}
            <span className="font-mono-num text-sm">{formQuantity ?? '—'}</span>
            {formQuantity !== null && formQuantity < 0 && (
              <span className="inline-flex items-center gap-1 text-[10px]">
                <AlertTriangle className="w-3.5 h-3.5" /> {tr('كمية سالبة — راجع القراءتين', 'Negative quantity — review both readings')}
              </span>
            )}
          </div>
        </div>

        {formErrors.length > 0 && (
          <div role="alert" className="mb-4 rounded-lg border border-red-200 dark:border-red-900/60 bg-red-50 dark:bg-red-950/50 px-4 py-3 text-xs text-red-800 dark:text-red-200 space-y-1">
            {formErrors.map((err) => <div key={err}>• {translateFlowmeterTemplateMessage(err, language)}</div>)}
          </div>
        )}

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
          <div className="space-y-1">
            <label htmlFor="flowmeter-form-region" className="block text-[11px] font-bold">{tr('المنطقة / المدينة *', 'Location / city *')}</label>
            <SuggestionInput
              id="flowmeter-form-region"
              testId="flowmeter-form-region"
              suggestions={regionSuggestions}
              value={formRegion}
              onValueChange={(v) => setFormRegion(v)}
              placeholder={tr('ابحث أو اختر المنطقة', 'Search or choose a location')}
              className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2 text-xs font-bold"
            />
          </div>
          <div className="space-y-1">
            <label htmlFor="flowmeter-form-date" className="block text-[11px] font-bold">{tr('تاريخ القراءة *', 'Reading date *')}</label>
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
            <label htmlFor="flowmeter-form-before" className="block text-[11px] font-bold">{tr('قراءة قبل *', 'Before reading *')}</label>
            <SuggestionInput
              id="flowmeter-form-before"
              testId="flowmeter-form-before"
              suggestions={beforeSuggestions}
              type="number"
              step="any"
              dir="ltr"
              value={formBefore}
              onValueChange={(v) => {
                beforeEditedManuallyRef.current = true;
                autoBeforeValueRef.current = null;
                setAutoBeforeSource(null);
                setFormBefore(v);
              }}
              placeholder="0"
              className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2 text-xs font-bold font-mono-num text-center"
            />
          </div>
          <div className="space-y-1">
            <label htmlFor="flowmeter-form-after" className="block text-[11px] font-bold">{tr('قراءة بعد *', 'After reading *')}</label>
            <SuggestionInput
              id="flowmeter-form-after"
              testId="flowmeter-form-after"
              suggestions={afterSuggestions}
              type="number"
              step="any"
              dir="ltr"
              value={formAfter}
              onValueChange={(v) => setFormAfter(v)}
              placeholder="0"
              className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2 text-xs font-bold font-mono-num text-center"
            />
          </div>
        </div>

        {autoBeforeSource && (
          <p
            data-testid="flowmeter-auto-before-hint"
            className="mt-2 rounded-xl border border-sky-500/40 bg-sky-500/10 px-3 py-2 text-[11px] font-bold text-sky-800 dark:text-sky-200"
          >
            {tr(`«قبل» مأخوذ تلقائياً من آخر قراءة على نفس الفلوميتر «${autoBeforeSource.group}»: «${autoBeforeSource.region}» بتاريخ ${autoBeforeSource.date} كانت «بعد» = ${autoBeforeSource.after.toLocaleString('en-US')} — تقدر تعدّله يدوياً لو احتجت.`, `“Before” is taken automatically from the latest reading on shared flowmeter “${autoBeforeSource.group}”: “${autoBeforeSource.region}” on ${autoBeforeSource.date} had “After” = ${autoBeforeSource.after.toLocaleString('en-US')} — you can edit it manually if needed.`)}
          </p>
        )}
        {regions.find((r) => r.name === formRegion)?.meter === 'none' && (
          <p className="mt-2 rounded-xl border border-amber-500/50 bg-amber-500/10 px-3 py-2 text-[11px] font-bold text-amber-800 dark:text-amber-200">
            {tr('هذا المكان «لا يوجد فلوميتر»؛ أدخل قراءتي قبل وبعد يدوياً.', 'This location has no flowmeter; enter the Before and After readings manually.')}
          </p>
        )}
        {(beforeSuggestions.length > 0 || afterSuggestions.length > 0) && (
          <p className="mt-2 text-[11px] text-slate-500 dark:text-slate-400">
            {tr(`أثناء الكتابة في «قبل/بعد» تظهر قراءات سابقة فعلية لمنطقة «${formRegion}» كاقتراحات للاختيار منها.`, `As you type in “Before/After”, previous actual readings for “${formRegion}” appear as suggestions.`)}
          </p>
        )}
        <div className="mt-3 flex flex-wrap items-center gap-3">
          <input
            ref={formPhotoInput}
            type="file"
            accept="image/*"
            className="hidden"
            aria-label={tr('صورة القراءة', 'Reading photo')}
            onChange={(e) => { void handleFormPhoto(e.target.files?.[0]); e.target.value = ''; }}
          />
          {formPhoto ? (
            <span className="inline-flex items-center gap-2">
              <img src={formPhoto} alt={tr('صورة القراءة', 'Reading photo')} className="w-14 h-14 object-cover rounded-xl border border-slate-200 dark:border-slate-700" />
              <button
                type="button"
                data-testid="flowmeter-form-photo-remove"
                onClick={() => {
                  photoReadRequestRef.current += 1;
                  setFormPhoto(null);
                  setFormPhotoTouched(true);
                  setPhotoCandidates([]);
                  setPhotoReadingState('idle');
                }}
                className="inline-flex items-center gap-1 rounded-lg border border-rose-400/50 bg-rose-500/10 px-2.5 py-1.5 text-[11px] font-bold text-rose-700 dark:text-rose-300"
              >
                <Trash2 className="w-3.5 h-3.5" /> {tr('حذف الصورة', 'Remove photo')}
              </button>
            </span>
          ) : (
            <button
              type="button"
              data-testid="flowmeter-form-photo-btn"
              onClick={() => formPhotoInput.current?.click()}
              className="inline-flex items-center gap-1.5 rounded-xl border border-sky-500/40 bg-sky-500/10 px-3 py-2 text-xs font-bold text-sky-700 dark:text-sky-300"
            >
              <Camera className="w-4 h-4" /> {tr('إرفاق صورة القراءة', 'Attach reading photo')}
            </button>
          )}
          <span className="text-[11px] text-slate-500 dark:text-slate-400">
            {tr('الكمية = بعد − قبل وتظهر فوراً بالأعلى. إن وُجدت قراءة لنفس المنطقة واليوم سنطلب تأكيدك قبل استبدالها.', 'Quantity = After − Before and appears above immediately. If a reading already exists for this location and date, you will be asked to confirm before replacing it.')}
          </span>
          {photoReadingState === 'reading' && (
            <span data-testid="flowmeter-photo-reading" className="text-[11px] font-bold text-sky-700 dark:text-sky-300">
              {tr('جارٍ قراءة الرقم من صورة الفلوميتر…', 'Reading the number from the flowmeter photo…')}
            </span>
          )}
          {photoReadingState === 'filled' && (
            <span data-testid="flowmeter-photo-filled" className="text-[11px] font-bold text-emerald-700 dark:text-emerald-300">
              {tr('عُبّئت قراءة «بعد» من الصورة — قابلة للتعديل قبل الحفظ.', 'The “After” reading was filled from the photo — you can edit it before saving.')}
            </span>
          )}
          {photoReadingState === 'selected' && (
            <span data-testid="flowmeter-photo-selected" className="text-[11px] font-bold text-sky-700 dark:text-sky-300">
              {tr('اخترت قراءة محتملة — راجع «بعد» قبل الحفظ.', 'A possible reading was selected — review “After” before saving.')}
            </span>
          )}
          {photoReadingState === 'unreadable' && (
            <span data-testid="flowmeter-photo-unreadable" className="text-[11px] font-bold text-amber-700 dark:text-amber-300">
              {tr('لم تظهر قراءة قابلة للاستخدام — اكتب قراءة «بعد» يدويًا.', 'No usable reading was found — enter “After” manually.')}
            </span>
          )}
        </div>
        {photoReadingState === 'ambiguous' && photoCandidates.length > 0 && (
          <div data-testid="flowmeter-photo-candidates" className="mt-3 rounded-xl border border-amber-500/50 bg-amber-500/10 p-3">
            <p className="text-xs font-bold text-amber-800 dark:text-amber-200">
              {tr('قراءات محتملة غير مؤكدة — طابق الرقم مع الصورة واختره، أو اكتب القراءة يدويًا في «بعد»:', 'Possible unconfirmed readings — match a number to the photo and select it, or enter “After” manually:')}
            </p>
            <div className="mt-2 flex flex-wrap gap-2">
              {photoCandidates.map((candidate) => (
                <button
                  key={candidate}
                  type="button"
                  data-testid={`flowmeter-photo-candidate-${candidate}`}
                  aria-label={tr(`اختيار القراءة المحتملة ${candidate}`, `Select possible reading ${candidate}`)}
                  onClick={() => selectPhotoCandidate(candidate)}
                  className="rounded-lg border border-amber-600/50 bg-white dark:bg-slate-900 px-3 py-1.5 text-sm font-bold font-mono-num text-amber-900 dark:text-amber-100 hover:bg-amber-100 dark:hover:bg-amber-900/40"
                >
                  {candidate}
                </button>
              ))}
              <button
                type="button"
                data-testid="flowmeter-photo-manual-btn"
                onClick={() => {
                  setPhotoCandidates([]);
                  setPhotoReadingState('idle');
                  document.getElementById('flowmeter-form-after')?.focus();
                }}
                className="rounded-lg border border-slate-400/50 px-3 py-1.5 text-xs font-bold text-slate-700 dark:text-slate-200"
              >
                {tr('سأكتبها يدويًا', 'I will enter it manually')}
              </button>
            </div>
          </div>
        )}

        <div className="mt-4 flex flex-wrap items-center gap-2">
          <button
            type="submit"
            data-testid="flowmeter-form-save-btn"
            className="accent-btn inline-flex items-center gap-1.5 rounded-xl px-5 py-2.5 text-xs font-bold text-white"
          >
            <Save className="w-4 h-4" />
            <span>{editingKey ? tr('حفظ التعديل', 'Save changes') : tr('حفظ القراءة', 'Save reading')}</span>
          </button>
          <button
            type="button"
            data-testid="flowmeter-form-clear-btn"
            onClick={clearForm}
            className="inline-flex items-center gap-1.5 rounded-xl border border-slate-300 dark:border-slate-700 px-4 py-2.5 text-xs font-bold"
          >
            <Eraser className="w-4 h-4" /> {tr('إفراغ الحقول', 'Clear fields')}
          </button>
        </div>
      </form>

      {/* القراءات المسجلة للشهر المختار */}
      <div data-testid="flowmeter-readings-list" className="glass-surface rounded-2xl p-4 space-y-3">
        <div className="flex flex-wrap items-center gap-3">
          <div className="text-xs font-bold">
            {tr('القراءات المسجلة —', 'Saved readings —')} {monthKey} ({allReadings.length} {tr('إجمالاً:', 'total:')} {completeReadingsCount} {tr('كاملة', 'complete')}
            {partialReadingsCount > 0 ? ` + ${partialReadingsCount} ${tr('ناقصة بلا كمية', 'partial without quantity')}` : ''})
            {readingsSearch.trim() ? tr(` · يعرض ${readings.length} مطابقة للبحث`, ` · showing ${readings.length} search match(es)`) : showAllReadings ? tr(' · يعرض الكل', ' · showing all') : tr(` · يعرض آخر ${readings.length} مضافة`, ` · showing the latest ${readings.length} added`)}
          </div>
          <label className="ms-auto inline-flex items-center gap-1.5 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-1.5">
            <Search className="w-3.5 h-3.5 text-slate-400" />
            <input
              data-testid="flowmeter-readings-search"
              value={readingsSearch}
              onChange={(e) => setReadingsSearch(e.target.value)}
              placeholder={tr('بحث بالمنطقة أو التاريخ', 'Search by location or date')}
              className="bg-transparent text-xs font-bold outline-none w-44"
            />
          </label>
          {allReadings.length > 5 && !readingsSearch.trim() && (
            <button
              type="button"
              data-testid="flowmeter-readings-toggle-all"
              onClick={() => setShowAllReadings((v) => !v)}
              className="inline-flex items-center gap-1.5 rounded-xl border border-slate-300 dark:border-slate-700 px-3 py-1.5 text-xs font-bold"
            >
              {showAllReadings ? tr('عرض آخر 5 فقط', 'Show latest 5 only') : tr(`إظهار الكل (${allReadings.length})`, `Show all (${allReadings.length})`)}
            </button>
          )}
        </div>
        {allReadings.length > 0 && (
          <div className="flex flex-wrap items-center gap-2 text-[11px]">
            <span className="text-slate-500 dark:text-slate-400">
              {tr('حدّد قراءات بمربع الاختيار (Shift+نقرة لنطاق) ثم احذفها أو عدّلها معاً.', 'Select readings with the checkboxes (Shift-click for a range), then delete or edit them together.')}
            </span>
            <button
              type="button"
              data-testid="flowmeter-readings-select-all"
              onClick={() => selectReadings(searchedReadings)}
              className="rounded-lg border border-slate-300 dark:border-slate-700 px-2.5 py-1 font-bold"
            >
              {tr(`تحديد الكل${readingsSearch.trim() ? ' (نتائج البحث)' : ''} (${searchedReadings.length})`, `Select all${readingsSearch.trim() ? ' (search results)' : ''} (${searchedReadings.length})`)}
            </button>
            {selectedReadings.length > 0 && (
              <>
                <span data-testid="flowmeter-readings-selected-count" className="font-bold text-sky-700 dark:text-sky-300">
                  {tr(`محدد: ${selectedReadings.length} قراءة · إجمالي الكمية ${selectedQuantityTotal.toLocaleString('en-US')}`, `Selected: ${selectedReadings.length} reading(s) · Total quantity ${selectedQuantityTotal.toLocaleString('en-US')}`)}
                </span>
                <button
                  type="button"
                  data-testid="flowmeter-readings-bulk-edit-btn"
                  onClick={() => { setBulkEditOpen((v) => !v); setBulkEditErrors([]); }}
                  className="inline-flex items-center gap-1 rounded-lg border border-sky-500/40 bg-sky-500/10 px-2.5 py-1 font-bold text-sky-700 dark:text-sky-300"
                >
                  <Pencil className="w-3 h-3" /> {tr('تعديل المحدد معاً', 'Edit selected together')}
                </button>
                <button
                  type="button"
                  data-testid="flowmeter-readings-bulk-delete-btn"
                  onClick={deleteSelectedReadings}
                  className="inline-flex items-center gap-1 rounded-lg border border-rose-400/50 bg-rose-500/10 px-2.5 py-1 font-bold text-rose-700 dark:text-rose-300"
                >
                  <Trash2 className="w-3 h-3" /> {tr(`حذف المحدد (${selectedReadings.length})`, `Delete selected (${selectedReadings.length})`)}
                </button>
                <button
                  type="button"
                  data-testid="flowmeter-readings-clear-selection"
                  onClick={() => { setSelectedReadingKeys(new Set()); setBulkEditOpen(false); }}
                  className="rounded-lg border border-slate-300 dark:border-slate-700 px-2.5 py-1 font-bold"
                >
                  {tr('إلغاء التحديد', 'Clear selection')}
                </button>
              </>
            )}
          </div>
        )}
        <Collapsible open={bulkEditOpen && selectedReadings.length > 0}>
          <div data-testid="flowmeter-bulk-edit-panel" className="rounded-xl border border-sky-500/40 bg-sky-500/5 p-3 space-y-3">
            <div className="text-xs font-bold">
              {tr(`تعديل ${selectedReadings.length} قراءة محددة معاً — اختر لكل حقل: بدون تغيير، أو تعيين قيمة للكل، أو زيادة/نقصان بمقدار (رقم سالب للنقصان)`, `Edit ${selectedReadings.length} selected reading(s) together — for each field, keep unchanged, set one value for all, or increase/decrease by an amount (use a negative number to decrease)`)}
            </div>
            <div className="grid gap-2 sm:grid-cols-3">
              {([
                { label: tr('قبل', 'Before'), mode: bulkBeforeMode, setMode: setBulkBeforeMode, value: bulkBeforeValue, setValue: setBulkBeforeValue, testId: 'before' },
                { label: tr('بعد', 'After'), mode: bulkAfterMode, setMode: setBulkAfterMode, value: bulkAfterValue, setValue: setBulkAfterValue, testId: 'after' },
                { label: tr('الكمية (يُضبط «بعد» عليها)', 'Quantity (sets “After”)'), mode: bulkQuantityMode, setMode: setBulkQuantityMode, value: bulkQuantityValue, setValue: setBulkQuantityValue, testId: 'quantity' },
              ] as const).map((f) => (
                <label key={f.testId} className="space-y-1 text-[11px] font-bold">
                  <span>{f.label}</span>
                  <span className="flex gap-1">
                    <select
                      data-testid={`flowmeter-bulk-${f.testId}-mode`}
                      value={f.mode}
                      onChange={(e) => f.setMode(e.target.value as 'keep' | 'set' | 'delta')}
                      className="rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-2 py-1.5"
                    >
                      <option value="keep">{tr('بدون تغيير', 'Keep unchanged')}</option>
                      <option value="set">{tr('تعيين قيمة للكل', 'Set one value for all')}</option>
                      <option value="delta">{tr('زيادة / نقصان بمقدار', 'Increase / decrease by')}</option>
                    </select>
                    <input
                      data-testid={`flowmeter-bulk-${f.testId}-value`}
                      type="number"
                      inputMode="decimal"
                      disabled={f.mode === 'keep'}
                      value={f.value}
                      onChange={(e) => f.setValue(e.target.value)}
                      placeholder={tr('القيمة', 'Value')}
                      className="w-24 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-2 py-1.5 disabled:opacity-40"
                    />
                  </span>
                </label>
              ))}
            </div>
            {bulkEditErrors.length > 0 && (
              <ul className="space-y-1 text-[11px] font-bold text-rose-600 dark:text-rose-300">
                {bulkEditErrors.map((err) => <li key={err}>{translateFlowmeterTemplateMessage(err, language)}</li>)}
              </ul>
            )}
            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                data-testid="flowmeter-bulk-edit-apply"
                onClick={applyBulkEdit}
                className="accent-btn inline-flex items-center gap-1.5 rounded-xl px-4 py-2 text-xs font-bold text-white"
              >
                <Save className="w-3.5 h-3.5" /> {tr(`تطبيق على ${selectedReadings.length} قراءة`, `Apply to ${selectedReadings.length} reading(s)`)}
              </button>
              <button
                type="button"
                onClick={() => setBulkEditOpen(false)}
                className="rounded-xl border border-slate-300 dark:border-slate-700 px-4 py-2 text-xs font-bold"
              >
                {tr('إلغاء', 'Cancel')}
              </button>
            </div>
          </div>
        </Collapsible>
        {readings.length === 0 ? (
          <p className="text-xs text-slate-500 dark:text-slate-400">
            {tr('لا توجد قراءات مسجلة في هذا الشهر بعد. سجّل أول قراءة من النموذج بالأعلى.', 'No readings are saved for this month yet. Add the first reading using the form above.')}
          </p>
        ) : (
          <div className="overflow-x-auto rounded-xl border border-slate-200 dark:border-slate-700">
            <table className="w-full text-[11px] border-collapse">
              <thead className="bg-slate-800 text-white">
                <tr>
                  <th className="px-3 py-2 border border-slate-700 text-center">
                    <input
                      type="checkbox"
                      data-testid="flowmeter-readings-select-visible"
                      aria-label={tr('تحديد كل القراءات المعروضة', 'Select all displayed readings')}
                      checked={allVisibleSelected}
                      onChange={(e) => {
                        if (e.target.checked) {
                          setSelectedReadingKeys((prev) => new Set([
                            ...prev,
                            ...readings.map((r) => flowmeterReadingKey(r.region, r.date)),
                          ]));
                        } else {
                          setSelectedReadingKeys((prev) => {
                            const next = new Set(prev);
                            for (const r of readings) next.delete(flowmeterReadingKey(r.region, r.date));
                            return next;
                          });
                        }
                      }}
                      className="h-4 w-4 accent-sky-600"
                    />
                  </th>
                  {[tr('المنطقة', 'Location'), tr('التاريخ', 'Date'), tr('قبل', 'Before'), tr('بعد', 'After'), tr('الكمية', 'Quantity'), tr('صورة القراءة', 'Reading photo'), tr('إجراءات', 'Actions')].map((h) => (
                    <th key={h} className="px-3 py-2 border border-slate-700 text-start whitespace-nowrap">{h}</th>
                  ))}
                </tr>
              </thead>
              <tbody className="bg-white dark:bg-slate-900">
                {readings.map((r, readingIndex) => {
                  const readingKey = flowmeterReadingKey(r.region, r.date);
                  const isSelected = selectedReadingKeys.has(readingKey);
                  return (
                  <tr key={readingKey} className={isSelected ? 'bg-sky-500/10' : 'hover:bg-slate-50 dark:hover:bg-slate-800/60'}>
                    <td className="px-3 py-1.5 border border-slate-200 dark:border-slate-800 text-center">
                      <input
                        type="checkbox"
                        data-testid={`flowmeter-reading-select-${r.region}-${r.date}`}
                        aria-label={tr(`تحديد قراءة ${r.region} بتاريخ ${r.date}`, `Select reading for ${r.region} on ${r.date}`)}
                        checked={isSelected}
                        onClick={(e) => toggleReadingSelection(readingIndex, e.shiftKey)}
                        onChange={() => undefined}
                        className="h-4 w-4 accent-sky-600"
                      />
                    </td>
                    <td className="px-3 py-1.5 border border-slate-200 dark:border-slate-800 font-semibold whitespace-nowrap">{r.region}</td>
                    <td className="px-3 py-1.5 border border-slate-200 dark:border-slate-800 font-mono-num whitespace-nowrap">{r.date}</td>
                    <td className="px-3 py-1.5 border border-slate-200 dark:border-slate-800 font-mono-num">{r.before ?? '—'}</td>
                    <td className="px-3 py-1.5 border border-slate-200 dark:border-slate-800 font-mono-num">{r.after ?? '—'}</td>
                    <td className={`px-3 py-1.5 border border-slate-200 dark:border-slate-800 font-mono-num font-bold ${r.quantity !== null && r.quantity < 0 ? 'text-rose-600' : 'text-sky-700 dark:text-sky-300'}`}>{r.quantity ?? '—'}</td>
                    <td className="px-3 py-1.5 border border-slate-200 dark:border-slate-800">
                      {photos[r.region] ? (
                        <img src={photos[r.region]} alt={tr(`صورة قراءة ${r.region}`, `Reading photo for ${r.region}`)} className="w-10 h-10 object-cover rounded" />
                      ) : '—'}
                    </td>
                    <td className="px-3 py-1.5 border border-slate-200 dark:border-slate-800 whitespace-nowrap">
                      <button
                        type="button"
                        data-testid={`flowmeter-reading-edit-${r.region}-${r.date}`}
                        onClick={() => editReading(r.region, r.date, r.before, r.after)}
                        className="inline-flex items-center gap-1 rounded-lg border border-sky-500/40 bg-sky-500/10 px-2 py-1 text-[10px] font-bold text-sky-700 dark:text-sky-300 me-1"
                      >
                        <Pencil className="w-3 h-3" /> {tr('تعديل', 'Edit')}
                      </button>
                      <button
                        type="button"
                        data-testid={`flowmeter-reading-delete-${r.region}-${r.date}`}
                        onClick={() => deleteReading(r.region, r.date)}
                        className="inline-flex items-center gap-1 rounded-lg border border-rose-400/50 bg-rose-500/10 px-2 py-1 text-[10px] font-bold text-rose-700 dark:text-rose-300"
                      >
                        <Trash2 className="w-3 h-3" /> {tr('حذف', 'Delete')}
                      </button>
                    </td>
                  </tr>
                  );
                })}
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
        {showMonthlyTable ? tr('إخفاء الجدول الشهري الواسع', 'Hide full monthly grid') : tr('عرض الجدول الشهري الواسع (معاينة شهرية)', 'Show full monthly grid (monthly overview)')}
      </button>

      <Collapsible open={showMonthlyTable}>
      <>
      <p className="text-[11px] text-slate-500 dark:text-slate-400">
        {tr('تحديد متعدد في الجدول الشهري: Ctrl+نقرة لإضافة خلايا قراءة، Shift+نقرة لنطاق، نقرة على اسم', 'Select multiple cells in the monthly grid: Ctrl-click to add reading cells, Shift-click for a range, click a location name')}
        {tr('المنطقة لتحديد صفها كاملاً، وعلى «قبل/بعد» أو التاريخ لتحديد العمود — ثم نسخ/تعبئة/لصق/مسح بتأكيد.', 'to select its whole row, or “Before/After” or a date to select a column — then copy, fill, paste, or clear with confirmation.')}
      </p>
      <CellSelectionBar
        count={cellSelection.size}
        unitLabel={tr('خلية قراءة', 'reading cell')}
        fillPlaceholder={tr('رقم التعبئة / الصق أرقاماً', 'Enter a number / paste numbers')}
        onCopy={() => {
          const tsv = selectionToTsv(cellSelection, flowCellValue);
          void copyTextToClipboard(tsv).then((ok) =>
            onNotify?.(ok ? 'success' : 'error', ok ? tr(`تم نسخ ${cellSelection.size} خلية قراءة (TSV).`, `Copied ${cellSelection.size} reading cell(s) (TSV).`) : tr('تعذر النسخ.', 'Could not copy.'))
          );
        }}
        onFill={(value) => {
          const coords = selectionCoords(cellSelection);
          if (coords.length === 0) return;
          const grid = parseClipboardGrid(value);
          if (grid.length === 1 && grid[0].length === 1) {
            applyFlowCellValues(coords.map((c) => ({ ...c, raw: grid[0][0] })), tr('تمت تعبئة', 'Filled'));
          } else {
            const anchor = coords[0];
            const assignments: Array<{ row: number; col: number; raw: string }> = [];
            grid.forEach((line, dr) =>
              line.forEach((raw, dc) =>
                assignments.push({ row: anchor.row + dr, col: anchor.col + dc, raw })
              )
            );
            applyFlowCellValues(assignments, tr('تم لصق', 'Pasted'));
          }
        }}
        onClearCells={() =>
          applyFlowCellValues(selectionCoords(cellSelection).map((c) => ({ ...c, raw: '' })), tr('تم مسح', 'Cleared'))
        }
        onDeselect={() => setCellSelection(new Set())}
      />
      <div className="overflow-auto max-h-[70vh] rounded-2xl border border-slate-200 dark:border-slate-700">
        <table className="text-[11px] border-collapse min-w-max">
          <thead className="sticky top-0 z-20 bg-slate-800 text-white">
            <tr>
              <th rowSpan={2} className="px-3 py-2 border border-slate-700 sticky start-0 bg-slate-800 z-30">
                <button
                  type="button"
                  data-testid="flowmeter-select-all-cells-btn"
                  title={tr('تحديد كل خلايا القراءات في الشهر', 'Select all reading cells in the month')}
                  onClick={() =>
                    setCellSelection(
                      cellsToSelection(allCells(regions.length, dates.length * 2))
                    )
                  }
                  className="hover:underline"
                >
                  CITY ☐
                </button>
              </th>
              <th rowSpan={2} className="px-3 py-2 border border-slate-700 sticky start-[9rem] bg-slate-800 z-30">{tr('اسم المدينة/ قرية', 'City / village name')}</th>
              {dates.map((d, dateIdx) => (
                <th key={d} colSpan={3} className="px-2 py-1.5 border border-slate-700 text-center font-mono-num">
                  <button
                    type="button"
                    title={tr(`تحديد عمودي قبل/بعد ليوم ${d} لكل المناطق`, `Select the Before/After columns for day ${d} across all locations`)}
                    onClick={() =>
                      setCellSelection(
                        cellsToSelection([
                          ...columnCells(dateIdx * 2, regions.length),
                          ...columnCells(dateIdx * 2 + 1, regions.length),
                        ])
                      )
                    }
                    className="hover:underline"
                  >
                    {d}
                  </button>
                </th>
              ))}
              <th rowSpan={2} className="px-3 py-2 border border-slate-700">{tr('الإجمالي', 'TOTAL')}</th>
              <th rowSpan={2} className="px-3 py-2 border border-slate-700">{tr('صورة القراءة', 'Reading photo')}</th>
            </tr>
            <tr>
              {dates.map((d, dateIdx) => (
                <React.Fragment key={`${d}-sub`}>
                  {(['قبل', 'بعد'] as const).map((label, fieldIdx) => (
                    <th key={label} className="px-2 py-1 border border-slate-700">
                      <button
                        type="button"
                        title={tr(`تحديد عمود «${label}» ليوم ${d} لكل المناطق`, `Select the “${label === 'قبل' ? 'Before' : 'After'}” column for day ${d} across all locations`)}
                        onClick={() =>
                          setCellSelection(
                            cellsToSelection(
                              columnCells(dateIdx * 2 + fieldIdx, regions.length)
                            )
                          )
                        }
                        className="hover:underline"
                      >
                        {tr(label, label === 'قبل' ? 'Before' : 'After')}
                      </button>
                    </th>
                  ))}
                  <th className="px-2 py-1 border border-slate-700">{tr('الكمية', 'Quantity')}</th>
                </React.Fragment>
              ))}
            </tr>
          </thead>
          <tbody className="bg-white dark:bg-slate-900">
            {regions.map((region, regionIdx) => {
              const indicators = computeRegionIndicators(data[region.name], dates);
              const photo = photos[region.name];
              return (
                <tr key={region.name} className="hover:bg-slate-50 dark:hover:bg-slate-800/60">
                  <td className="px-3 py-1.5 border border-slate-200 dark:border-slate-800 sticky start-0 bg-white dark:bg-slate-900 whitespace-nowrap" dir="ltr">{region.city || '—'}</td>
                  <td className="px-3 py-1.5 border border-slate-200 dark:border-slate-800 sticky start-[9rem] bg-white dark:bg-slate-900 font-semibold whitespace-nowrap">
                    <button
                      type="button"
                      data-testid={`flowmeter-select-region-row-${regionIdx}`}
                      title={tr(`تحديد كل قراءات منطقة «${region.name}» في الشهر`, `Select all readings for “${region.name}” this month`)}
                      onClick={() =>
                        setCellSelection(cellsToSelection(rowCells(regionIdx, dates.length * 2)))
                      }
                      className="hover:underline"
                    >
                      {region.name}
                    </button>
                  </td>
                  {dates.map((date, dateIdx) => {
                    const entry = data[region.name]?.[date];
                    const qty = flowmeterQuantity(entry);
                    return (
                      <React.Fragment key={`${region.name}-${date}`}>
                        {(['before', 'after'] as const).map((field, fieldIdx) => {
                          const colIdx = dateIdx * 2 + fieldIdx;
                          const isCellSelected = cellSelection.has(cellKey(regionIdx, colIdx));
                          return (
                          <td
                            key={field}
                            data-selected={isCellSelected ? 'true' : undefined}
                            onClick={(e) => handleFlowCellClick(regionIdx, colIdx, e)}
                            className={`px-1 py-1 border border-slate-200 dark:border-slate-800 text-center ${
                              isCellSelected ? 'bg-sky-500/20 ring-2 ring-inset ring-sky-500' : ''
                            }`}
                          >
                            <input
                              type="number"
                              step="any"
                              dir="ltr"
                              aria-label={`${field === 'before' ? tr('قبل', 'Before') : tr('بعد', 'After')} ${region.name} ${date}`}
                              defaultValue={entry?.[field] ?? ''}
                              key={`${monthKey}|${region.name}|${date}|${field}|${entry?.[field] ?? ''}`}
                              onBlur={(e) => setEntry(region.name, date, field, e.currentTarget.value)}
                              onKeyDown={(e) => { if (e.key === 'Enter') e.currentTarget.blur(); }}
                              className="w-20 text-center rounded border border-slate-200 dark:border-slate-700 bg-transparent px-1 py-0.5 font-mono-num focus:border-sky-500 focus:outline-none"
                            />
                          </td>
                          );
                        })}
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
                      aria-label={tr(`صورة قراءة ${region.name}`, `Reading photo for ${region.name}`)}
                      onChange={(e) => {
                        void setPhoto(region.name, e.target.files?.[0]);
                        e.target.value = '';
                      }}
                    />
                    {photo ? (
                      <span className="inline-flex items-center gap-1">
                        <img src={photo} alt={tr(`صورة قراءة ${region.name}`, `Reading photo for ${region.name}`)} className="w-10 h-10 object-cover rounded" />
                        <button type="button" aria-label={tr(`حذف صورة ${region.name}`, `Delete photo for ${region.name}`)} onClick={() => removePhoto(region.name)} className="p-1 text-rose-500">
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
                        <Camera className="w-3.5 h-3.5" /> {tr('رفع صورة', 'Upload photo')}
                      </button>
                    )}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      </>
      </Collapsible>

      {/* المؤشرات والتحليل */}
      <div data-testid="flowmeter-analysis" className="glass-surface rounded-2xl p-4 space-y-4">
        <div className="flex flex-wrap items-center gap-2">
          <BarChart3 className="w-4 h-4 text-sky-600 dark:text-sky-400" aria-hidden="true" />
          <div className="text-sm font-bold">{tr(`المؤشرات والتحليل — ${monthKey}`, `Indicators and analysis — ${monthKey}`)}</div>
          {analysis.previous.hasData && analysis.previous.changePercent !== null && (
            <span
              data-testid="flowmeter-prev-month-change"
              className={`inline-flex items-center gap-1 rounded-full px-2.5 py-1 text-[11px] font-bold border ${
                analysis.previous.changePercent >= 0
                  ? 'border-emerald-400/50 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300'
                  : 'border-rose-400/50 bg-rose-500/10 text-rose-700 dark:text-rose-300'
              }`}
            >
              {analysis.previous.changePercent >= 0 ? <TrendingUp className="w-3.5 h-3.5" /> : <TrendingDown className="w-3.5 h-3.5" />}
              {analysis.previous.changePercent >= 0 ? '+' : ''}{fmtNum(analysis.previous.changePercent)}% {tr(`عن الشهر السابق (${prevMonth.key})`, `vs. previous month (${prevMonth.key})`)}
            </span>
          )}
          {!analysis.previous.hasData && (
            <span className="text-[11px] text-slate-500 dark:text-slate-400">
              {tr(`لا توجد بيانات للشهر السابق (${prevMonth.key}) محلياً للمقارنة بعد.`, `No local data for the previous month (${prevMonth.key}) is available for comparison yet.`)}
            </span>
          )}
        </div>

        <div data-testid="flowmeter-summary-cards" className="grid grid-cols-2 md:grid-cols-3 xl:grid-cols-6 gap-3">
          {summaryCards.map((card) => (
            <div
              key={card.label}
              className={`rounded-2xl border p-3 space-y-1 ${
                card.danger
                  ? 'border-rose-400/50 bg-rose-500/10'
                  : 'border-slate-200 dark:border-slate-700 bg-white/60 dark:bg-slate-900/60'
              }`}
            >
              <div className="text-[11px] font-bold text-slate-500 dark:text-slate-400">{card.label}</div>
              <div className="text-base font-black text-slate-900 dark:text-slate-50 break-words">{card.value}</div>
              <div className="text-[10px] text-slate-500 dark:text-slate-400">{card.hint}</div>
            </div>
          ))}
        </div>

        {analysis.readingsCount === 0 ? (
          <p className="text-xs text-slate-500 dark:text-slate-400">
            {analysis.partialReadingsCount > 0
              ? tr(`لا توجد قراءات كاملة في هذا الشهر بعد؛ توجد ${analysis.partialReadingsCount} قراءة ناقصة (قبل فقط أو بعد فقط) بلا كمية — أكملها لتظهر الرسوم والتحليل هنا.`, `No complete readings for this month yet; ${analysis.partialReadingsCount} partial reading(s) (Before or After only) have no quantity. Complete them to show charts and analysis here.`)
              : tr('لا توجد قراءات في هذا الشهر بعد؛ سجّل أول قراءة من النموذج بالأعلى لتظهر الرسوم والتحليل هنا.', 'No readings for this month yet. Add the first reading using the form above to see charts and analysis here.')}
          </p>
        ) : (
          <div className="grid grid-cols-1 xl:grid-cols-2 gap-4">
            <div className="rounded-2xl border border-slate-200 dark:border-slate-700 p-3 space-y-2">
              <div className="text-xs font-bold">{tr('اتجاه إجمالي الكمية اليومي عبر الشهر', 'Daily total quantity trend across the month')}</div>
              <div dir="ltr" className="h-[260px] w-full" data-testid="flowmeter-daily-chart">
                <ResponsiveContainer width="100%" height="100%">
                  <AreaChart data={analysis.dailyTotals} margin={{ top: 10, right: 12, left: 0, bottom: 4 }}>
                    <CartesianGrid strokeDasharray="3 3" stroke="#64748b" strokeOpacity={0.25} />
                    <XAxis dataKey="day" tick={chartTick} label={{ value: tr('اليوم', 'Day'), position: 'insideBottom', offset: -2, fill: '#94a3b8', fontSize: 11 }} />
                    <YAxis tick={chartTick} width={56} />
                    <Tooltip
                      contentStyle={chartTooltipStyle}
                      formatter={(value: unknown, _name: unknown, item: { payload?: { date?: string; filledRegions?: number } }) => [
                        `${fmtNum(Number(value))} (${item.payload?.filledRegions ?? 0} ${tr('منطقة', 'location(s)')})`,
                        item.payload?.date ?? tr('الكمية', 'Quantity'),
                      ]}
                    />
                    <Area type="monotone" dataKey="total" name={tr('الكمية اليومية', 'Daily quantity')} stroke="#0ea5e9" fill="#0ea5e9" fillOpacity={0.25} strokeWidth={2} isAnimationActive={false} />
                  </AreaChart>
                </ResponsiveContainer>
              </div>
              {analysis.peakDay && (
                <p className="text-[11px] text-slate-500 dark:text-slate-400">
                  {tr(`يوم الذروة ${analysis.peakDay.date} بإجمالي ${fmtNum(analysis.peakDay.total)}`, `Peak day ${analysis.peakDay.date}: ${fmtNum(analysis.peakDay.total)} total`)}
                  {analysis.lowDay && analysis.lowDay.date !== analysis.peakDay.date
                    ? tr(` · أقل يوم معبأ ${analysis.lowDay.date} بإجمالي ${fmtNum(analysis.lowDay.total)}`, ` · Lowest filled day ${analysis.lowDay.date}: ${fmtNum(analysis.lowDay.total)} total`)
                    : ''}
                </p>
              )}
            </div>

            <div className="rounded-2xl border border-slate-200 dark:border-slate-700 p-3 space-y-2">
              <div className="flex flex-wrap items-center gap-2">
                <div className="text-xs font-bold">
                  {tr(`مقارنة إجمالي المناطق — ${showAllRegionsChart ? `كل المناطق (${analysis.ranking.length})` : 'أعلى 10 مناطق'}`, `Location totals — ${showAllRegionsChart ? `all locations (${analysis.ranking.length})` : 'top 10 locations'}`)}
                </div>
                <button
                  type="button"
                  data-testid="flowmeter-toggle-all-regions-chart-btn"
                  onClick={() => setShowAllRegionsChart((v) => !v)}
                  className="ms-auto rounded-lg border border-sky-500/40 bg-sky-500/10 px-2.5 py-1 text-[10px] font-bold text-sky-700 dark:text-sky-300"
                >
                  {showAllRegionsChart ? tr('عرض أعلى 10 فقط', 'Show top 10 only') : tr('عرض كل المناطق', 'Show all locations')}
                </button>
              </div>
              <div
                dir="ltr"
                className="w-full"
                style={{ height: showAllRegionsChart ? 720 : 300 }}
                data-testid="flowmeter-regions-chart"
              >
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart data={rankingChartData} layout="vertical" margin={{ top: 4, right: 16, left: 8, bottom: 4 }}>
                    <CartesianGrid strokeDasharray="3 3" stroke="#64748b" strokeOpacity={0.25} />
                    <XAxis type="number" tick={chartTick} />
                    <YAxis type="category" dataKey="name" tick={{ ...chartTick, fontSize: 10 }} width={150} />
                    <Tooltip
                      contentStyle={chartTooltipStyle}
                      formatter={(value: unknown, _name: unknown, item: { payload?: { sharePercent?: number } }) => [
                        `${fmtNum(Number(value))} (${fmtNum(item.payload?.sharePercent ?? 0)}% ${tr('من الإجمالي', 'of total')})`,
                        tr('إجمالي الشهر', 'Monthly total'),
                      ]}
                    />
                    <Bar dataKey="total" name={tr('إجمالي الشهر', 'Monthly total')} radius={[0, 6, 6, 0]} isAnimationActive={false}>
                      {rankingChartData.map((entry, idx) => (
                        <Cell key={entry.name} fill={entry.total < 0 ? '#f43f5e' : idx === 0 ? '#10b981' : '#0ea5e9'} />
                      ))}
                    </Bar>
                  </BarChart>
                </ResponsiveContainer>
              </div>
            </div>
          </div>
        )}

        <div data-testid="flowmeter-insights" className="rounded-2xl border border-amber-400/40 bg-amber-500/10 p-3 space-y-2">
          <div className="flex items-center gap-2 text-xs font-bold text-amber-800 dark:text-amber-200">
            <Lightbulb className="w-4 h-4" aria-hidden="true" /> {tr('تحليل وتنبيهات تلقائية', 'Automatic insights and alerts')}
          </div>
          <ul className="space-y-1.5 text-xs leading-relaxed text-slate-700 dark:text-slate-200">
            {insights.map((line) => (
              <li key={line} className="flex gap-2">
                <span aria-hidden="true" className="mt-1.5 h-1.5 w-1.5 shrink-0 rounded-full bg-amber-500" />
                <span>{line}</span>
              </li>
            ))}
          </ul>
        </div>
      </div>

      <div data-testid="flowmeter-region-indicators" className="glass-surface rounded-2xl p-4 space-y-3">
        <div className="text-xs font-bold">{tr(`مؤشرات كل منطقة — ${monthKey}`, `Location indicators — ${monthKey}`)}</div>
        <div className="overflow-x-auto rounded-xl border border-slate-200 dark:border-slate-700">
          <table className="w-full text-[11px] border-collapse">
            <thead className="bg-slate-800 text-white">
              <tr>
                {[tr('المنطقة', 'Location'), tr('إجمالي الشهر', 'Monthly total'), tr('النسبة من الإجمالي', 'Share of total'), tr('المتوسط اليومي', 'Daily average'), tr('أعلى يوم', 'Peak day'), tr('الأيام المعبأة', 'Filled days'), tr('نسبة الاكتمال', 'Completion'), tr('آخر قراءة', 'Last reading'), tr('التغير عن الشهر السابق', 'Change vs. previous month')].map((h) => (
                  <th key={h} className="px-3 py-2 border border-slate-700 text-start whitespace-nowrap">{h}</th>
                ))}
              </tr>
            </thead>
            <tbody className="bg-white dark:bg-slate-900">
              {regions.map((region) => {
                const ind = computeRegionIndicators(data[region.name], dates);
                const rank = analysis.ranking.find((r) => r.name === region.name);
                return (
                  <tr key={region.name}>
                    <td className="px-3 py-1.5 border border-slate-200 dark:border-slate-800 font-semibold whitespace-nowrap">{region.name}</td>
                    <td className="px-3 py-1.5 border border-slate-200 dark:border-slate-800 font-mono-num">{ind.total}</td>
                    <td className="px-3 py-1.5 border border-slate-200 dark:border-slate-800 font-mono-num">{rank ? `${fmtNum(rank.sharePercent)}%` : '—'}</td>
                    <td className="px-3 py-1.5 border border-slate-200 dark:border-slate-800 font-mono-num">{Math.round(ind.dailyAverage * 100) / 100}</td>
                    <td className="px-3 py-1.5 border border-slate-200 dark:border-slate-800 font-mono-num">{ind.maxDay ? `${ind.maxDay.quantity} (${ind.maxDay.date})` : '—'}</td>
                    <td className="px-3 py-1.5 border border-slate-200 dark:border-slate-800 font-mono-num">{ind.filledDays}/{dates.length}</td>
                    <td className="px-3 py-1.5 border border-slate-200 dark:border-slate-800 font-mono-num">{ind.completionPercent}%</td>
                    <td className="px-3 py-1.5 border border-slate-200 dark:border-slate-800 font-mono-num">{ind.lastReading ? `${ind.lastReading.value} (${ind.lastReading.date})` : '—'}</td>
                    <td className={`px-3 py-1.5 border border-slate-200 dark:border-slate-800 font-mono-num font-bold ${rank?.changePercent != null && rank.changePercent < 0 ? 'text-rose-600 dark:text-rose-400' : 'text-emerald-700 dark:text-emerald-300'}`}>
                      {rank?.changePercent != null ? `${rank.changePercent >= 0 ? '+' : ''}${fmtNum(rank.changePercent)}%` : '—'}
                    </td>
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
