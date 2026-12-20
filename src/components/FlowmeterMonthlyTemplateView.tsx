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
  resolveFlowmeterRegions,
  setFlowmeterRegionsMeter,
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
  const [photoReadingState, setPhotoReadingState] = useState<'idle' | 'reading' | 'filled' | 'unreadable'>('idle');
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
          onNotify?.('success', 'تم استرجاع قراءات فلوميتر سابقة من النسخة الاحتياطية المحلية وعرضها.');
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
            'تعذر حفظ قراءات الفلوميتر محلياً (التخزين ممتلئ)؛ صدّر Excel كنسخة احتياطية قبل إغلاق التطبيق.'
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
      onNotify?.('error', 'لا توجد خلايا قراءة قابلة للتطبيق؛ التعبئة في جدول القراءات أرقام فقط.');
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
      `${verb} ${valid.length} خلية قراءة في شهر ${monthKey} وحُفظت محلياً${invalid ? ` (تُخطي ${invalid} قيمة غير رقمية)` : ''}.`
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
      `تمت إضافة المكان «${result.changed[0]}» إلى القالب (${result.regions.length} مكاناً) وحُفظ.`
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
      `حذف ${result.changed.length} مكان من القالب مرة واحدة؟\n` +
        `${result.changed.join('، ')}\n\n` +
        'ستختفي من النموذج والجدول الشهري والمؤشرات وتصدير Excel وملخص PDF. ' +
        (readings > 0
          ? `قراءاتها المسجلة (${readings} قراءة في كل الشهور) وصورها لن تُحذف من التخزين؛ تبقى مخفية وتعود لو أعدت إضافة نفس الاسم.`
          : 'لا توجد قراءات مسجلة لها.')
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
      `تم حذف ${result.changed.length} مكان من القالب؛ بقي ${result.regions.length} مكاناً وحُفظ.`
    );
  };

  const restoreDefaultRegions = () => {
    const ok = window.confirm(
      'استعادة الأماكن الافتراضية الـ37 كما في الملف المرجعي؟ ستختفي الأماكن التي أضفتها من القالب، وتبقى كل القراءات والصور محفوظة وتعود لو أعدت إضافة نفس الاسم.'
    );
    if (!ok) return;
    applyRegionsChange(resolveFlowmeterRegions(null));
    setSelectedRegionNames(new Set());
    setRegionEditErrors([]);
    onNotify?.('success', 'تمت استعادة الأماكن الافتراضية الـ37 في القالب وحُفظت.');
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
        ? `تم ربط ${result.changed.length} مكان بنفس الفلوميتر «${assignMeterGroup.trim()}» وحُفظ.`
        : meter === 'none'
          ? `تم تعيين ${result.changed.length} مكان «لا يوجد فلوميتر» وحُفظ.`
          : `تم تعيين فلوميتر خاص لـ${result.changed.length} مكان وحُفظ.`
    );
  };

  const meterBadge = (region: (typeof regions)[number]) =>
    region.meter === 'shared'
      ? `نفس الفلوميتر: ${region.meterGroup}`
      : region.meter === 'none'
        ? 'لا يوجد فلوميتر'
        : 'فلوميتر خاص';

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
        'فُتح ملخص PDF للعرض؛ من نافذة الطباعة اختر «حفظ بصيغة PDF».'
      );
    } else {
      triggerBlobDownload(blob, `ملخص-الفلوميتر-${monthKey}.html`);
      onNotify?.(
        'info',
        'تعذر فتح نافذة الطباعة فنزّلت ملخص العرض كملف HTML؛ افتحه واطبعه أو احفظه PDF.'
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
      target?.meter === 'shared'
        ? findSharedMeterLastReading(stored.data, regions, formRegion, formDate)
        : null;
    if (!last || !target?.meterGroup) {
      setAutoBeforeSource(null);
      return;
    }
    setAutoBeforeSource({ ...last, group: target.meterGroup });
    setFormBefore((prev) =>
      prev.trim() === '' || prev === autoBeforeValueRef.current
        ? String(last.after)
        : prev
    );
    autoBeforeValueRef.current = String(last.after);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [formRegion, formDate, stored.data, regions]);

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
    setPhotoReadingState('idle');
    autoAfterValueRef.current = null;
    setFormErrors([]);
    setEditingKey(null);
    setAutoBeforeSource(null);
    autoBeforeValueRef.current = null;
  };

  const handleFormPhoto = async (file: File | undefined) => {
    if (!file) return;
    try {
      setFormPhoto(await compressPhotoToDataUrl(file));
      setFormPhotoTouched(true);
    } catch (e) {
      onNotify?.('error', e instanceof Error ? e.message : 'تعذر حفظ الصورة.');
      return;
    }
    // اقرأ القراءة من الصورة نفسها وعبّي «بعد» تلقائيًا إن قُرئت
    // بثقة — لا نكتب فوق قيمة كتبها يوسف بيده، ولا تعبئة عند الغموض.
    setPhotoReadingState('reading');
    const beforeNum = formBefore.trim() !== '' && Number.isFinite(Number(formBefore))
      ? Number(formBefore) : null;
    const { value } = await readFlowmeterPhoto(file, beforeNum).catch(() => ({ value: null }));
    if (value === null) {
      setPhotoReadingState('unreadable');
      onNotify?.('info', 'أُرفقت الصورة، لكن لم أستطع قراءة الرقم منها بثقة — اكتب قراءة «بعد» يدويًا.');
      return;
    }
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
      onNotify?.('success', `قُرئت القراءة من الصورة وعُبّئت في «بعد»: ${value} — راجعها وعدّلها إن لزم ثم اضغط حفظ.`);
    } else {
      setPhotoReadingState('idle');
      onNotify?.('info', `قرأت من الصورة ${value}، لكن «بعد» مكتوب يدويًا فلم أغيّره.`);
    }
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
      return { ...prev, data: { ...prev.data, [targetMonthKey]: nextMonthData }, photos: nextPhotos };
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
      `حذف ${selectedReadings.length} قراءة محددة من شهر ${monthKey} نهائياً؟\n` +
        `إجمالي كمياتها ${selectedQuantityTotal.toLocaleString('en-US')}. ` +
        'ستُحذف من الجدول الشهري والمؤشرات والتصدير، وتبقى صور المناطق كما هي.'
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
    onNotify?.('success', `تم حذف ${targets.length} قراءة محددة من شهر ${monthKey}.`);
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
      `تم تعديل ${result.updated} قراءة محددة في شهر ${monthKey} وتحديث الكميات والمؤشرات والتصدير.`
    );
  };

  const handleImportFile = async (file: File | undefined) => {
    if (!file) return;
    setImporting(true);
    setImportPreview(null);
    try {
      const result = await parseFlowmeterExcelFile(file, regions);
      if (!result.ok) {
        onNotify?.('error', result.error);
        return;
      }
      setImportFileName(file.name);
      setImportMode('merge');
      setImportPreview(result.preview);
    } catch {
      onNotify?.('error', 'تعذر استيراد ملف Excel؛ تأكد أنه من نفس نوع ملف قراءة الفلوميتر + الكمية.');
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
        `استبدال شهر ${importPreview.monthKey} بالكامل سيحذف ${importExistingCount} قراءة مسجلة حالياً (${importExistingCount - importExistingPartialCount} كاملة${importExistingPartialCount > 0 ? ` و${importExistingPartialCount} ناقصة` : ''}) ويضع قراءات الملف مكانها. هل أنت متأكد؟`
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
      `تم الاستيراد الذكي من «${importFileName}»: ${preview.readingsCount} قراءة كاملة${preview.partialCount ? ` و${preview.partialCount} ناقصة` : ''} لـ${preview.matchedRegions.length} منطقة في شهر ${preview.monthKey}، إجمالي الكمية ${preview.totalQuantity.toLocaleString('en-US')}.`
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
        styleConfig: adaptExcelStyleForTemplate(excelStyle, {
          name: 'قراءة الفلوميتر + الكمية',
          labels: ['المنطقة / المدينة', 'قبل', 'بعد', 'الكمية', 'TOTAL', 'صورة القراءة', 'المؤشرات والتحليل', ...regions.map((r) => r.name)],
        }),
      });
      triggerBlobDownload(blob, `قراءة-الفلوميتر-والكمية-${monthKey}.xlsx`);
      onNotify?.('success', 'تم تصدير Excel بصيغ حية ومؤشرات وصور القراءة المضمّنة.');
    } catch {
      onNotify?.('error', 'تعذر تصدير Excel.');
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
  const insights = useMemo(() => buildFlowmeterInsights(analysis), [analysis]);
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
      label: 'إجمالي كمية الشهر',
      value: fmtNum(analysis.total),
      hint:
        analysis.partialReadingsCount > 0
          ? `${analysis.readingsCount} قراءة كاملة + ${analysis.partialReadingsCount} ناقصة (بلا كمية) = ${analysis.readingsCount + analysis.partialReadingsCount} إجمالاً`
          : `${analysis.readingsCount} قراءة كاملة`,
    },
    { label: 'المتوسط اليومي', value: fmtNum(analysis.dailyAverage), hint: `على ${analysis.filledDaysCount} يوم معبأ` },
    {
      label: 'أعلى منطقة',
      value: analysis.topRegion ? analysis.topRegion.name : '—',
      hint: analysis.topRegion ? `${fmtNum(analysis.topRegion.total)} (${fmtNum(analysis.topRegion.sharePercent)}% من الإجمالي)` : 'لا توجد قراءات بعد',
    },
    { label: 'نسبة اكتمال التعبئة', value: `${analysis.completionPercent}%`, hint: 'من المناطق ذات الفلوميتر × أيام الشهر' },
    { label: 'المناطق المعبأة', value: `${analysis.filledRegions}/${analysis.regionsCount}`, hint: `${analysis.unfilledRegions.length} منطقة لم تُعبأ` },
    {
      label: 'قراءات سالبة / شاذة',
      value: `${analysis.negatives.length} / ${analysis.spikes.length}`,
      hint: 'سالبة (بعد < قبل) / قفزات فوق متوسط المنطقة',
      danger: analysis.negatives.length + analysis.spikes.length > 0,
    },
  ];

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
          {dates.length} يوم · {regions.length} منطقة · TOTAL:{' '}
          <span className="font-mono-num text-emerald-700 dark:text-emerald-300">{grandTotal.toLocaleString('en-US')}</span>
        </div>
        <input
          ref={importFileInput}
          type="file"
          accept=".xlsx,.xls"
          className="hidden"
          aria-label="ملف Excel للاستيراد الذكي"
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
          <span>{importing ? 'جاري قراءة الملف…' : 'استيراد ذكي من Excel'}</span>
        </button>
        <button
          type="button"
          data-testid="flowmeter-export-excel-btn"
          disabled={exporting}
          onClick={() => void handleExport()}
          className="accent-btn inline-flex items-center gap-1.5 rounded-xl px-4 py-2 text-xs font-bold text-white disabled:opacity-50"
        >
          <Download className="w-3.5 h-3.5" />
          <span>{exporting ? 'جاري التصدير…' : 'تصدير Excel'}</span>
        </button>
        <button
          type="button"
          data-testid="flowmeter-export-pdf-btn"
          onClick={handleExportPdfSummary}
          className="inline-flex items-center gap-1.5 rounded-xl border border-rose-500/50 bg-rose-500/10 px-4 py-2 text-xs font-bold text-rose-700 dark:text-rose-300"
        >
          <FileText className="w-3.5 h-3.5" />
          <span>ملخص PDF للعرض</span>
        </button>
        <button
          type="button"
          data-testid="flowmeter-regions-manager-btn"
          onClick={() => setShowRegionsManager((v) => !v)}
          className="inline-flex items-center gap-1.5 rounded-xl border border-violet-500/50 bg-violet-500/10 px-4 py-2 text-xs font-bold text-violet-700 dark:text-violet-300"
        >
          <MapPin className="w-3.5 h-3.5" />
          <span>{showRegionsManager ? 'إخفاء إدارة الأماكن' : `إدارة الأماكن (${regions.length})`}</span>
        </button>
        <p className="w-full text-[11px] text-slate-500 dark:text-slate-400">
          سجّل القراءة من النموذج بالأسفل (منطقة، قراءة قبل/بعد، كمية، صورة قراءة)، أو من الجدول الشهري الواسع، أو ارفع ملف Excel قراءة من نفس نوع الملف المرجعي وسيستورده «الاستيراد الذكي» بعد معاينة. الكمية تُحسب تلقائياً (بعد − قبل)، وصورة القراءة تُضغط وتُحفظ محلياً وتُضمّن في Excel.
        </p>
      </div>


      {/* إدارة الأماكن/المناطق: إضافة مكان + تحديد عدة أماكن وحذفهم مرة واحدة */}
      <Collapsible open={showRegionsManager}>
        <div data-testid="flowmeter-regions-manager" className="glass-surface rounded-2xl p-4 space-y-3 border border-violet-500/40">
          <div className="flex flex-wrap items-center gap-2">
            <MapPin className="w-4 h-4 text-violet-600 dark:text-violet-400" aria-hidden="true" />
            <div className="text-sm font-bold">أماكن القالب — المناطق / المدن ({regions.length})</div>
            <span className="text-[11px] text-slate-500 dark:text-slate-400">
              حدّد عدة أماكن بمربع الاختيار (Shift+نقرة لنطاق) واحذفهم مرة واحدة، أو أضف مكاناً جديداً.
              حذف المكان يخفيه من القالب والتصدير ولا يحذف قراءاته وصوره من التخزين.
            </span>
          </div>

          <div className="flex flex-wrap items-end gap-2">
            <label className="space-y-1 text-[11px] font-bold">
              <span>اسم المكان الجديد *</span>
              <input
                data-testid="flowmeter-new-region-name"
                value={newRegionName}
                onChange={(e) => setNewRegionName(e.target.value)}
                onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); handleAddRegion(); } }}
                placeholder="مثال: حي النرجس"
                className="block w-52 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2 text-xs font-bold"
              />
            </label>
            <label className="space-y-1 text-[11px] font-bold">
              <span>CITY (اختياري)</span>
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
              <span>الفلوميتر</span>
              <select
                data-testid="flowmeter-new-region-meter"
                value={newRegionMeter}
                onChange={(e) => setNewRegionMeter(e.target.value as FlowmeterMeterKind)}
                className="block rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2 text-xs font-bold"
              >
                <option value="own">له فلوميتره</option>
                <option value="shared">نفس الفلوميتر (مشترك)</option>
                <option value="none">لا يوجد فلوميتر</option>
              </select>
            </label>
            {newRegionMeter === 'shared' && (
              <label className="space-y-1 text-[11px] font-bold">
                <span>مجموعة الفلوميتر المشترك *</span>
                <input
                  data-testid="flowmeter-new-region-meter-group"
                  list="flowmeter-meter-groups"
                  value={newRegionMeterGroup}
                  onChange={(e) => setNewRegionMeterGroup(e.target.value)}
                  placeholder="اختر مجموعة أو اكتب اسماً جديداً"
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
              <Plus className="w-4 h-4" /> إضافة مكان
            </button>
            {stored.regions && (
              <button
                type="button"
                data-testid="flowmeter-restore-regions-btn"
                onClick={restoreDefaultRegions}
                className="rounded-xl border border-slate-300 dark:border-slate-700 px-3 py-2 text-xs font-bold"
              >
                استعادة الأماكن الافتراضية (37)
              </button>
            )}
          </div>
          {regionEditErrors.length > 0 && (
            <ul role="alert" className="space-y-1 text-[11px] font-bold text-rose-600 dark:text-rose-300">
              {regionEditErrors.map((err) => <li key={err}>{err}</li>)}
            </ul>
          )}

          <div className="flex flex-wrap items-center gap-2 text-[11px]">
            <button
              type="button"
              data-testid="flowmeter-regions-select-all"
              onClick={() => setSelectedRegionNames(new Set(regions.map((r) => r.name)))}
              className="rounded-lg border border-slate-300 dark:border-slate-700 px-2.5 py-1 font-bold"
            >
              تحديد كل الأماكن ({regions.length})
            </button>
            {selectedRegionNames.size > 0 && (
              <>
                <span data-testid="flowmeter-regions-selected-count" className="font-bold text-violet-700 dark:text-violet-300">
                  محدد: {selectedRegionNames.size} مكان
                </span>
                <button
                  type="button"
                  data-testid="flowmeter-regions-bulk-delete-btn"
                  onClick={() => deleteRegionsWithConfirm([...selectedRegionNames])}
                  className="inline-flex items-center gap-1 rounded-lg border border-rose-400/50 bg-rose-500/10 px-2.5 py-1 font-bold text-rose-700 dark:text-rose-300"
                >
                  <Trash2 className="w-3 h-3" /> حذف الأماكن المحددة مرة واحدة ({selectedRegionNames.size})
                </button>
                <span className="inline-flex flex-wrap items-center gap-1.5">
                  <input
                    data-testid="flowmeter-assign-meter-group"
                    list="flowmeter-meter-groups"
                    value={assignMeterGroup}
                    onChange={(e) => setAssignMeterGroup(e.target.value)}
                    placeholder="اسم مجموعة الفلوميتر المشترك"
                    className="w-52 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-2.5 py-1 font-bold"
                  />
                  <button
                    type="button"
                    data-testid="flowmeter-regions-assign-shared-btn"
                    onClick={() => assignSelectedRegionsMeter('shared')}
                    className="rounded-lg border border-sky-500/40 bg-sky-500/10 px-2.5 py-1 font-bold text-sky-700 dark:text-sky-300"
                  >
                    ربط المحدد بنفس الفلوميتر
                  </button>
                  <button
                    type="button"
                    data-testid="flowmeter-regions-assign-own-btn"
                    onClick={() => assignSelectedRegionsMeter('own')}
                    className="rounded-lg border border-slate-300 dark:border-slate-700 px-2.5 py-1 font-bold"
                  >
                    فلوميتر خاص لكل محدد
                  </button>
                  <button
                    type="button"
                    data-testid="flowmeter-regions-assign-none-btn"
                    onClick={() => assignSelectedRegionsMeter('none')}
                    className="rounded-lg border border-amber-500/50 bg-amber-500/10 px-2.5 py-1 font-bold text-amber-700 dark:text-amber-300"
                  >
                    لا يوجد فلوميتر للمحدد
                  </button>
                </span>
                <button
                  type="button"
                  data-testid="flowmeter-regions-clear-selection"
                  onClick={() => setSelectedRegionNames(new Set())}
                  className="rounded-lg border border-slate-300 dark:border-slate-700 px-2.5 py-1 font-bold"
                >
                  إلغاء التحديد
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
                    aria-label={`تحديد مكان ${region.name}`}
                    checked={isSelected}
                    onClick={(e) => toggleRegionSelection(regionIndex, e.shiftKey)}
                    onChange={() => undefined}
                    className="h-4 w-4 shrink-0 accent-violet-600"
                  />
                  <span className="min-w-0 flex-1">
                    <span className="block truncate font-bold">{region.name}</span>
                    <span className="block truncate text-[10px] text-slate-500 dark:text-slate-400">
                      {region.city ? `${region.city} · ` : ''}{count} قراءة مسجلة · {meterBadge(region)}
                    </span>
                  </span>
                  <button
                    type="button"
                    data-testid={`flowmeter-region-delete-${region.name}`}
                    aria-label={`حذف مكان ${region.name}`}
                    title={`حذف مكان «${region.name}» من القالب`}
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
            <div className="text-sm font-bold">معاينة الاستيراد الذكي — {importFileName}</div>
            <span className="text-[11px] text-slate-500 dark:text-slate-400">ورقة «{importPreview.sheetName}» · لم يُحفظ شيء بعد</span>
            <button
              type="button"
              data-testid="flowmeter-import-cancel-btn"
              onClick={() => setImportPreview(null)}
              className="ms-auto inline-flex items-center gap-1 rounded-lg border border-slate-300 dark:border-slate-700 px-2.5 py-1.5 text-[11px] font-bold"
            >
              <X className="w-3.5 h-3.5" /> إلغاء دون تغيير
            </button>
          </div>
          <div className="grid grid-cols-2 md:grid-cols-3 xl:grid-cols-6 gap-3 text-center">
            {[
              ['الشهر المكتشف', importPreview.monthKey],
              ['المناطق المطابقة', `${importPreview.matchedRegions.length}/${regions.length}`],
              ['أيام القراءات', String(importPreview.daysCount)],
              ['قراءات كاملة', String(importPreview.readingsCount)],
              ['قراءات ناقصة / سالبة', `${importPreview.partialCount} / ${importPreview.negativeCount}`],
              ['إجمالي الكمية', importPreview.totalQuantity.toLocaleString('en-US')],
            ].map(([label, value]) => (
              <div key={label} className="rounded-2xl border border-slate-200 dark:border-slate-700 bg-white/60 dark:bg-slate-900/60 p-3 space-y-1">
                <div className="text-[11px] font-bold text-slate-500 dark:text-slate-400">{label}</div>
                <div className="text-base font-black font-mono-num">{value}</div>
              </div>
            ))}
          </div>
          {importPreview.unmatchedRegions.length > 0 && (
            <p className="text-xs text-amber-700 dark:text-amber-300">
              مناطق في الملف لم تطابق مناطق القالب ولن تُستورد ({importPreview.unmatchedRegions.length}): {importPreview.unmatchedRegions.join('، ')}
            </p>
          )}
          {importPreview.warnings.map((warning) => (
            <p key={warning} className="flex items-start gap-1.5 text-xs text-amber-700 dark:text-amber-300">
              <AlertTriangle className="w-3.5 h-3.5 mt-0.5 shrink-0" aria-hidden="true" /> {warning}
            </p>
          ))}
          {importExistingCount > 0 ? (
            <fieldset className="space-y-2">
              <legend className="text-xs font-bold">
                توجد {importExistingCount} قراءة مسجلة حالياً في شهر {importPreview.monthKey} ({importExistingCount - importExistingPartialCount} كاملة{importExistingPartialCount > 0 ? ` و${importExistingPartialCount} ناقصة` : ''})؛ اختر طريقة الاستيراد:
              </legend>
              <label className="flex items-start gap-2 text-xs cursor-pointer">
                <input type="radio" name="flowmeter-import-mode" value="merge" checked={importMode === 'merge'} onChange={() => setImportMode('merge')} className="mt-0.5" />
                <span><b>دمج (موصى به):</b> قراءات الملف تحدّث نفس المنطقة/اليوم، وباقي قراءاتك الحالية تبقى كما هي.</span>
              </label>
              <label className="flex items-start gap-2 text-xs cursor-pointer">
                <input type="radio" name="flowmeter-import-mode" value="replace" checked={importMode === 'replace'} onChange={() => setImportMode('replace')} className="mt-0.5" />
                <span><b>استبدال الشهر كله:</b> حذف قراءات الشهر الحالية ووضع قراءات الملف مكانها (سيُطلب تأكيد إضافي).</span>
              </label>
            </fieldset>
          ) : (
            <p className="text-xs text-slate-500 dark:text-slate-400">لا توجد قراءات حالية في شهر {importPreview.monthKey}؛ ستُضاف قراءات الملف مباشرة عند التأكيد.</p>
          )}
          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              data-testid="flowmeter-import-confirm-btn"
              onClick={confirmImport}
              className="accent-btn inline-flex items-center gap-1.5 rounded-xl px-5 py-2.5 text-xs font-bold text-white"
            >
              <Upload className="w-4 h-4" /> تأكيد الاستيراد
            </button>
            <button
              type="button"
              onClick={() => setImportPreview(null)}
              className="inline-flex items-center gap-1.5 rounded-xl border border-slate-300 dark:border-slate-700 px-4 py-2.5 text-xs font-bold"
            >
              إلغاء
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
            <SuggestionInput
              id="flowmeter-form-region"
              testId="flowmeter-form-region"
              suggestions={regionSuggestions}
              value={formRegion}
              onValueChange={(v) => setFormRegion(v)}
              placeholder="ابحث أو اختر المنطقة"
              className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2 text-xs font-bold"
            />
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
            <SuggestionInput
              id="flowmeter-form-before"
              testId="flowmeter-form-before"
              suggestions={beforeSuggestions}
              type="number"
              step="any"
              dir="ltr"
              value={formBefore}
              onValueChange={(v) => setFormBefore(v)}
              placeholder="0"
              className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2 text-xs font-bold font-mono-num text-center"
            />
          </div>
          <div className="space-y-1">
            <label htmlFor="flowmeter-form-after" className="block text-[11px] font-bold">قراءة بعد *</label>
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
            «قبل» مأخوذ تلقائياً من آخر قراءة على نفس الفلوميتر «{autoBeforeSource.group}»:
            «{autoBeforeSource.region}» بتاريخ {autoBeforeSource.date} كانت «بعد» ={' '}
            {autoBeforeSource.after.toLocaleString('en-US')} — تقدر تعدّله يدوياً لو احتجت.
          </p>
        )}
        {regions.find((r) => r.name === formRegion)?.meter === 'none' && (
          <p className="mt-2 rounded-xl border border-amber-500/50 bg-amber-500/10 px-3 py-2 text-[11px] font-bold text-amber-800 dark:text-amber-200">
            هذا المكان «لا يوجد فلوميتر»؛ أدخل قراءتي قبل وبعد يدوياً.
          </p>
        )}
        {(beforeSuggestions.length > 0 || afterSuggestions.length > 0) && (
          <p className="mt-2 text-[11px] text-slate-500 dark:text-slate-400">
            أثناء الكتابة في «قبل/بعد» تظهر قراءات سابقة فعلية لمنطقة «{formRegion}» كاقتراحات للاختيار منها.
          </p>
        )}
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
                onClick={() => { setFormPhoto(null); setFormPhotoTouched(true); setPhotoReadingState('idle'); }}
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
          {photoReadingState === 'reading' && (
            <span data-testid="flowmeter-photo-reading" className="text-[11px] font-bold text-sky-700 dark:text-sky-300">
              جارٍ قراءة الرقم من صورة الفلوميتر…
            </span>
          )}
          {photoReadingState === 'filled' && (
            <span data-testid="flowmeter-photo-filled" className="text-[11px] font-bold text-emerald-700 dark:text-emerald-300">
              عُبّئت قراءة «بعد» من الصورة — قابلة للتعديل قبل الحفظ.
            </span>
          )}
          {photoReadingState === 'unreadable' && (
            <span data-testid="flowmeter-photo-unreadable" className="text-[11px] font-bold text-amber-700 dark:text-amber-300">
              لم تُقرأ القراءة من الصورة بثقة — اكتبها يدويًا.
            </span>
          )}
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
          <div className="text-xs font-bold">
            القراءات المسجلة — {monthKey} ({allReadings.length} إجمالاً: {completeReadingsCount} كاملة
            {partialReadingsCount > 0 ? ` + ${partialReadingsCount} ناقصة بلا كمية` : ''})
            {readingsSearch.trim() ? ` · يعرض ${readings.length} مطابقة للبحث` : showAllReadings ? ' · يعرض الكل' : ` · يعرض آخر ${readings.length} مضافة`}
          </div>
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
          {allReadings.length > 5 && !readingsSearch.trim() && (
            <button
              type="button"
              data-testid="flowmeter-readings-toggle-all"
              onClick={() => setShowAllReadings((v) => !v)}
              className="inline-flex items-center gap-1.5 rounded-xl border border-slate-300 dark:border-slate-700 px-3 py-1.5 text-xs font-bold"
            >
              {showAllReadings ? 'عرض آخر 5 فقط' : `إظهار الكل (${allReadings.length})`}
            </button>
          )}
        </div>
        {allReadings.length > 0 && (
          <div className="flex flex-wrap items-center gap-2 text-[11px]">
            <span className="text-slate-500 dark:text-slate-400">
              حدّد قراءات بمربع الاختيار (Shift+نقرة لنطاق) ثم احذفها أو عدّلها معاً.
            </span>
            <button
              type="button"
              data-testid="flowmeter-readings-select-all"
              onClick={() => selectReadings(searchedReadings)}
              className="rounded-lg border border-slate-300 dark:border-slate-700 px-2.5 py-1 font-bold"
            >
              تحديد الكل{readingsSearch.trim() ? ' (نتائج البحث)' : ''} ({searchedReadings.length})
            </button>
            {selectedReadings.length > 0 && (
              <>
                <span data-testid="flowmeter-readings-selected-count" className="font-bold text-sky-700 dark:text-sky-300">
                  محدد: {selectedReadings.length} قراءة · إجمالي الكمية {selectedQuantityTotal.toLocaleString('en-US')}
                </span>
                <button
                  type="button"
                  data-testid="flowmeter-readings-bulk-edit-btn"
                  onClick={() => { setBulkEditOpen((v) => !v); setBulkEditErrors([]); }}
                  className="inline-flex items-center gap-1 rounded-lg border border-sky-500/40 bg-sky-500/10 px-2.5 py-1 font-bold text-sky-700 dark:text-sky-300"
                >
                  <Pencil className="w-3 h-3" /> تعديل المحدد معاً
                </button>
                <button
                  type="button"
                  data-testid="flowmeter-readings-bulk-delete-btn"
                  onClick={deleteSelectedReadings}
                  className="inline-flex items-center gap-1 rounded-lg border border-rose-400/50 bg-rose-500/10 px-2.5 py-1 font-bold text-rose-700 dark:text-rose-300"
                >
                  <Trash2 className="w-3 h-3" /> حذف المحدد ({selectedReadings.length})
                </button>
                <button
                  type="button"
                  data-testid="flowmeter-readings-clear-selection"
                  onClick={() => { setSelectedReadingKeys(new Set()); setBulkEditOpen(false); }}
                  className="rounded-lg border border-slate-300 dark:border-slate-700 px-2.5 py-1 font-bold"
                >
                  إلغاء التحديد
                </button>
              </>
            )}
          </div>
        )}
        <Collapsible open={bulkEditOpen && selectedReadings.length > 0}>
          <div data-testid="flowmeter-bulk-edit-panel" className="rounded-xl border border-sky-500/40 bg-sky-500/5 p-3 space-y-3">
            <div className="text-xs font-bold">
              تعديل {selectedReadings.length} قراءة محددة معاً — اختر لكل حقل: بدون تغيير، أو تعيين قيمة للكل، أو زيادة/نقصان بمقدار (رقم سالب للنقصان)
            </div>
            <div className="grid gap-2 sm:grid-cols-3">
              {([
                { label: 'قبل', mode: bulkBeforeMode, setMode: setBulkBeforeMode, value: bulkBeforeValue, setValue: setBulkBeforeValue, testId: 'before' },
                { label: 'بعد', mode: bulkAfterMode, setMode: setBulkAfterMode, value: bulkAfterValue, setValue: setBulkAfterValue, testId: 'after' },
                { label: 'الكمية (يُضبط «بعد» عليها)', mode: bulkQuantityMode, setMode: setBulkQuantityMode, value: bulkQuantityValue, setValue: setBulkQuantityValue, testId: 'quantity' },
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
                      <option value="keep">بدون تغيير</option>
                      <option value="set">تعيين قيمة للكل</option>
                      <option value="delta">زيادة / نقصان بمقدار</option>
                    </select>
                    <input
                      data-testid={`flowmeter-bulk-${f.testId}-value`}
                      type="number"
                      inputMode="decimal"
                      disabled={f.mode === 'keep'}
                      value={f.value}
                      onChange={(e) => f.setValue(e.target.value)}
                      placeholder="القيمة"
                      className="w-24 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-2 py-1.5 disabled:opacity-40"
                    />
                  </span>
                </label>
              ))}
            </div>
            {bulkEditErrors.length > 0 && (
              <ul className="space-y-1 text-[11px] font-bold text-rose-600 dark:text-rose-300">
                {bulkEditErrors.map((err) => <li key={err}>{err}</li>)}
              </ul>
            )}
            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                data-testid="flowmeter-bulk-edit-apply"
                onClick={applyBulkEdit}
                className="accent-btn inline-flex items-center gap-1.5 rounded-xl px-4 py-2 text-xs font-bold text-white"
              >
                <Save className="w-3.5 h-3.5" /> تطبيق على {selectedReadings.length} قراءة
              </button>
              <button
                type="button"
                onClick={() => setBulkEditOpen(false)}
                className="rounded-xl border border-slate-300 dark:border-slate-700 px-4 py-2 text-xs font-bold"
              >
                إلغاء
              </button>
            </div>
          </div>
        </Collapsible>
        {readings.length === 0 ? (
          <p className="text-xs text-slate-500 dark:text-slate-400">
            لا توجد قراءات مسجلة في هذا الشهر بعد. سجّل أول قراءة من النموذج بالأعلى.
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
                      aria-label="تحديد كل القراءات المعروضة"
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
                  {['المنطقة', 'التاريخ', 'قبل', 'بعد', 'الكمية', 'صورة القراءة', 'إجراءات'].map((h) => (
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
                        aria-label={`تحديد قراءة ${r.region} بتاريخ ${r.date}`}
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
        {showMonthlyTable ? 'إخفاء الجدول الشهري الواسع' : 'عرض الجدول الشهري الواسع (معاينة شهرية)'}
      </button>

      <Collapsible open={showMonthlyTable}>
      <>
      <p className="text-[11px] text-slate-500 dark:text-slate-400">
        تحديد متعدد في الجدول الشهري: Ctrl+نقرة لإضافة خلايا قراءة، Shift+نقرة لنطاق، نقرة على اسم
        المنطقة لتحديد صفها كاملاً، وعلى «قبل/بعد» أو التاريخ لتحديد العمود — ثم نسخ/تعبئة/لصق/مسح بتأكيد.
      </p>
      <CellSelectionBar
        count={cellSelection.size}
        unitLabel="خلية قراءة"
        fillPlaceholder="رقم التعبئة / الصق أرقاماً"
        onCopy={() => {
          const tsv = selectionToTsv(cellSelection, flowCellValue);
          void copyTextToClipboard(tsv).then((ok) =>
            onNotify?.(ok ? 'success' : 'error', ok ? `تم نسخ ${cellSelection.size} خلية قراءة (TSV).` : 'تعذر النسخ.')
          );
        }}
        onFill={(value) => {
          const coords = selectionCoords(cellSelection);
          if (coords.length === 0) return;
          const grid = parseClipboardGrid(value);
          if (grid.length === 1 && grid[0].length === 1) {
            applyFlowCellValues(coords.map((c) => ({ ...c, raw: grid[0][0] })), 'تمت تعبئة');
          } else {
            const anchor = coords[0];
            const assignments: Array<{ row: number; col: number; raw: string }> = [];
            grid.forEach((line, dr) =>
              line.forEach((raw, dc) =>
                assignments.push({ row: anchor.row + dr, col: anchor.col + dc, raw })
              )
            );
            applyFlowCellValues(assignments, 'تم لصق');
          }
        }}
        onClearCells={() =>
          applyFlowCellValues(selectionCoords(cellSelection).map((c) => ({ ...c, raw: '' })), 'تم مسح')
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
                  title="تحديد كل خلايا القراءات في الشهر"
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
              <th rowSpan={2} className="px-3 py-2 border border-slate-700 sticky start-[9rem] bg-slate-800 z-30">اسم المدينة/ قرية</th>
              {dates.map((d, dateIdx) => (
                <th key={d} colSpan={3} className="px-2 py-1.5 border border-slate-700 text-center font-mono-num">
                  <button
                    type="button"
                    title={`تحديد عمودي قبل/بعد ليوم ${d} لكل المناطق`}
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
              <th rowSpan={2} className="px-3 py-2 border border-slate-700">TOTAL</th>
              <th rowSpan={2} className="px-3 py-2 border border-slate-700">صورة القراءة</th>
            </tr>
            <tr>
              {dates.map((d, dateIdx) => (
                <React.Fragment key={`${d}-sub`}>
                  {(['قبل', 'بعد'] as const).map((label, fieldIdx) => (
                    <th key={label} className="px-2 py-1 border border-slate-700">
                      <button
                        type="button"
                        title={`تحديد عمود «${label}» ليوم ${d} لكل المناطق`}
                        onClick={() =>
                          setCellSelection(
                            cellsToSelection(
                              columnCells(dateIdx * 2 + fieldIdx, regions.length)
                            )
                          )
                        }
                        className="hover:underline"
                      >
                        {label}
                      </button>
                    </th>
                  ))}
                  <th className="px-2 py-1 border border-slate-700">الكمية</th>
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
                      title={`تحديد كل قراءات منطقة «${region.name}» في الشهر`}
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
                              aria-label={`${field === 'before' ? 'قبل' : 'بعد'} ${region.name} ${date}`}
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
      </>
      </Collapsible>

      {/* المؤشرات والتحليل */}
      <div data-testid="flowmeter-analysis" className="glass-surface rounded-2xl p-4 space-y-4">
        <div className="flex flex-wrap items-center gap-2">
          <BarChart3 className="w-4 h-4 text-sky-600 dark:text-sky-400" aria-hidden="true" />
          <div className="text-sm font-bold">المؤشرات والتحليل — {monthKey}</div>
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
              {analysis.previous.changePercent >= 0 ? '+' : ''}{fmtNum(analysis.previous.changePercent)}% عن الشهر السابق ({prevMonth.key})
            </span>
          )}
          {!analysis.previous.hasData && (
            <span className="text-[11px] text-slate-500 dark:text-slate-400">
              لا توجد بيانات للشهر السابق ({prevMonth.key}) محلياً للمقارنة بعد.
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
              ? `لا توجد قراءات كاملة في هذا الشهر بعد؛ توجد ${analysis.partialReadingsCount} قراءة ناقصة (قبل فقط أو بعد فقط) بلا كمية — أكملها لتظهر الرسوم والتحليل هنا.`
              : 'لا توجد قراءات في هذا الشهر بعد؛ سجّل أول قراءة من النموذج بالأعلى لتظهر الرسوم والتحليل هنا.'}
          </p>
        ) : (
          <div className="grid grid-cols-1 xl:grid-cols-2 gap-4">
            <div className="rounded-2xl border border-slate-200 dark:border-slate-700 p-3 space-y-2">
              <div className="text-xs font-bold">اتجاه إجمالي الكمية اليومي عبر الشهر</div>
              <div dir="ltr" className="h-[260px] w-full" data-testid="flowmeter-daily-chart">
                <ResponsiveContainer width="100%" height="100%">
                  <AreaChart data={analysis.dailyTotals} margin={{ top: 10, right: 12, left: 0, bottom: 4 }}>
                    <CartesianGrid strokeDasharray="3 3" stroke="#64748b" strokeOpacity={0.25} />
                    <XAxis dataKey="day" tick={chartTick} label={{ value: 'اليوم', position: 'insideBottom', offset: -2, fill: '#94a3b8', fontSize: 11 }} />
                    <YAxis tick={chartTick} width={56} />
                    <Tooltip
                      contentStyle={chartTooltipStyle}
                      formatter={(value: unknown, _name: unknown, item: { payload?: { date?: string; filledRegions?: number } }) => [
                        `${fmtNum(Number(value))} (${item.payload?.filledRegions ?? 0} منطقة)`,
                        item.payload?.date ?? 'الكمية',
                      ]}
                    />
                    <Area type="monotone" dataKey="total" name="الكمية اليومية" stroke="#0ea5e9" fill="#0ea5e9" fillOpacity={0.25} strokeWidth={2} isAnimationActive={false} />
                  </AreaChart>
                </ResponsiveContainer>
              </div>
              {analysis.peakDay && (
                <p className="text-[11px] text-slate-500 dark:text-slate-400">
                  يوم الذروة {analysis.peakDay.date} بإجمالي {fmtNum(analysis.peakDay.total)}
                  {analysis.lowDay && analysis.lowDay.date !== analysis.peakDay.date
                    ? ` · أقل يوم معبأ ${analysis.lowDay.date} بإجمالي ${fmtNum(analysis.lowDay.total)}`
                    : ''}
                </p>
              )}
            </div>

            <div className="rounded-2xl border border-slate-200 dark:border-slate-700 p-3 space-y-2">
              <div className="flex flex-wrap items-center gap-2">
                <div className="text-xs font-bold">
                  مقارنة إجمالي المناطق — {showAllRegionsChart ? `كل المناطق (${analysis.ranking.length})` : 'أعلى 10 مناطق'}
                </div>
                <button
                  type="button"
                  data-testid="flowmeter-toggle-all-regions-chart-btn"
                  onClick={() => setShowAllRegionsChart((v) => !v)}
                  className="ms-auto rounded-lg border border-sky-500/40 bg-sky-500/10 px-2.5 py-1 text-[10px] font-bold text-sky-700 dark:text-sky-300"
                >
                  {showAllRegionsChart ? 'عرض أعلى 10 فقط' : 'عرض كل المناطق'}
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
                        `${fmtNum(Number(value))} (${fmtNum(item.payload?.sharePercent ?? 0)}% من الإجمالي)`,
                        'إجمالي الشهر',
                      ]}
                    />
                    <Bar dataKey="total" name="إجمالي الشهر" radius={[0, 6, 6, 0]} isAnimationActive={false}>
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
            <Lightbulb className="w-4 h-4" aria-hidden="true" /> تحليل وتنبيهات تلقائية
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
        <div className="text-xs font-bold">مؤشرات كل منطقة — {monthKey}</div>
        <div className="overflow-x-auto rounded-xl border border-slate-200 dark:border-slate-700">
          <table className="w-full text-[11px] border-collapse">
            <thead className="bg-slate-800 text-white">
              <tr>
                {['المنطقة', 'إجمالي الشهر', 'النسبة من الإجمالي', 'المتوسط اليومي', 'أعلى يوم', 'الأيام المعبأة', 'نسبة الاكتمال', 'آخر قراءة', 'التغير عن الشهر السابق'].map((h) => (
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
