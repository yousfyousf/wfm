import {
  normalizeArabicDigits,
  parseDateDDMMYYYY,
  type CustomColumn,
  type ReportDraft,
  type ReportRecord,
} from './reportLogic';

export const FLOWMETER_READING_CUSTOM_KEY = 'flowmeter_reading';
export const FLOWMETER_PHOTO_CUSTOM_KEY = 'flowmeter_photo';

export const AL_GHAZALAH_TEMPLATE_ID = 'builtin_al_ghazalah_water_distribution';

export interface GazalaDateBlockSchema {
  date: string; // YYYY-MM-DD
  subColumns: [
    'صوره الفولمياتر',
    'قرائة الفلومياتر',
    'الكمية المستهلكه'
  ];
}

export interface GazalaDistributionTemplateSchema {
  templateId: 'gazala-water-distribution';
  templateName: 'كمية المياه الموزعة بالغزالة';
  layoutOrientation: 'dates-in-columns-locations-in-rows';
  fixedFirstColumn: {
    key: 'cityOrVillage';
    header: 'اسم المدينة/ قرية';
    requiredSelectionFromList: true;
    locations: string[];
  };
  dateBlocks: GazalaDateBlockSchema[];
  summaryColumn: {
    monthHeader: string;
    label: 'TOTAL';
    formulaMode: 'sum-of-consumed-quantities';
  };
  rules: {
    allowCustomDateSelection: true;
    carryForwardLastReadingToUnrecordedDays: true;
    unrecordedDayConsumedValue: 0;
    consumedFormula: 'currentReading - previousCarriedReading';
    warnWhenReadingLessThanPrevious: true;
    excelFloatingImageAnchoredToCell: true;
  };
}

export const GAZALA_LOCATIONS: string[] = [
  'الغزالة المخطط الشمالي',
  'الغزالة الإسكان التنموي',
  'الغزالة المخطط الغربي ، الشرقي ، العودة',
  'الغزاله القديمة',
  'الغزالة المهاش',
  'القصير غضور',
  'الغزالة FS',
  'بزاخة FS',
  'الدارة FS',
  'القاعية FS',
  'الروضة FS',
  'الوسيطاء الحفن 1',
  'الوسيطاء الحفن 2',
  'الوسيطاء دوار الأمير',
  'الوسيطاء حي الشايع',
  'الوسيطاء المركز والقعقاع',
  'الروضة الجديدة',
  'الروضه القديمة',
  'ريع البكر  والجنفاء',
  'الصداعيه , بدائع الصداعية ، الأبيض',
  'المعترضة ، بدائع العليا ، المحمي',
  'الهويدى  المنخفضة ',
  'الهويدى  المرتفعة',
  'العوشزيه المنخفضة ',
  'العوشزيه المرتفعة',
  'ارينبه  المنخفضة',
  'ارينبه  المرتفعة',
  'المستجده',
  'القاعية',
  'عقلة بن جبرين',
  'الضربه',
  'العش ',
  'الصهوه',
  'السليمى القديم ',
  'المخطط الجديد',
  'المخطط القديم',
  'السليمي FS',
];

export const AL_GHAZALAH_DEFAULT_LOCATIONS: readonly string[] = GAZALA_LOCATIONS;

export const AL_GHAZALAH_BUILTIN_TEMPLATE = {
  id: AL_GHAZALAH_TEMPLATE_ID,
  name: 'كمية المياه الموزعة بالغزالة',
  description: 'قالب رسمي لمتابعة كميات المياه الموزعة لـ 37 موقع بمدن وقرى الغزالة مع الترحيل التلقائي وحساب TOTAL',
  category: 'pumping' as const,
  programName: 'كمية المياه الموزعة بالغزالة',
  columnTitles: {
    'الموقع': 'اسم المدينة/ قرية',
    'تاريخ العملية': 'التاريخ',
    'أمر العمل \\ العملية': 'رقم الدورة',
  },
  customColumns: [
    { id: FLOWMETER_READING_CUSTOM_KEY, name: 'قرائة الفلومياتر', type: 'number' as const },
    { id: FLOWMETER_PHOTO_CUSTOM_KEY, name: 'صوره الفولمياتر', type: 'image' as const },
  ],
  hiddenColumns: ['المقاول', 'نوع البلاغ', 'وقت بدء العملية', 'وقت الاستلام بالواتساب', 'تاريخ الإسناد', 'وقت إسناد العملية', 'مشكلة البلاغ', 'التسجيل&للاسناد', 'مشكلة الإسناد', 'صورة قبل', 'صورة بعد'],
  excelStyle: {
    presetId: 'summary_totals' as const,
    headerColor: '#1E3A5F',
    freezeHeader: true,
    autoColumnWidth: true,
    includeSummaryRow: true,
  },
  createdByName: 'إدارة نظام المتابعة',
  createdAt: '2026-01-01T00:00:00.000Z',
  updatedAt: '2026-12-13T00:00:00.000Z',
  isActive: true,
  trialsCount: 142,
};

export function loadManagedFlowmeterLocations(templateId: string = AL_GHAZALAH_TEMPLATE_ID): string[] {
  if (typeof window === 'undefined') return [...AL_GHAZALAH_DEFAULT_LOCATIONS];
  try {
    const raw = localStorage.getItem(`balaghat_flowmeter_locations_${templateId}`);
    if (raw) {
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed) && parsed.length > 0) {
        return parsed.map((s) => String(s).trim()).filter(Boolean);
      }
    }
  } catch {
    // fallback
  }
  return templateId === AL_GHAZALAH_TEMPLATE_ID ? [...AL_GHAZALAH_DEFAULT_LOCATIONS] : [];
}

export function saveManagedFlowmeterLocations(templateId: string, locations: string[]): string[] {
  const clean = Array.from(new Set(locations.map((s) => s.trim()).filter(Boolean)));
  if (typeof window !== 'undefined') {
    try {
      localStorage.setItem(`balaghat_flowmeter_locations_${templateId}`, JSON.stringify(clean));
    } catch {
      // storage error
    }
  }
  return clean;
}

export interface FlowmeterMonthlyMatrixResult {
  dates: string[];
  locations: string[];
  cells: Record<string, Record<string, { reading: number | null; dailyQuantity: number; photoUrl: string; isCarriedForward: boolean }>>;
  siteTotals: Record<string, number>;
  dateTotals: Record<string, number>;
  grandTotal: number;
}

export function buildFlowmeterMonthlyMatrix(params: {
  records: ReportRecord[];
  locations: string[];
  customColumns: CustomColumn[];
  monthYear?: string;
}): FlowmeterMonthlyMatrixResult {
  const { records, locations, customColumns, monthYear } = params;
  const filtered = monthYear
    ? records.filter((r) => (!r.monthYear || r.monthYear === monthYear || extractMonthYearCached(r.operationDate) === monthYear))
    : records;

  const dateSet = new Set<string>();
  filtered.forEach((r) => {
    const d = (r.operationDate || '').trim();
    if (d) dateSet.add(d);
  });

  const dates = Array.from(dateSet).sort((a, b) => {
    const ta = parseDateDDMMYYYY(a)?.getTime() ?? 0;
    const tb = parseDateDDMMYYYY(b)?.getTime() ?? 0;
    return ta - tb;
  });

  const locList = Array.from(new Set([...locations, ...filtered.map((r) => (r.location || '').trim()).filter(Boolean)]));
  const computed = applyFlowmeterCarryForward(filtered, customColumns);

  const cells: Record<string, Record<string, { reading: number | null; dailyQuantity: number; photoUrl: string; isCarriedForward: boolean }>> = {};
  locList.forEach((loc) => {
    cells[loc] = {};
  });

  const siteTotals: Record<string, number> = {};
  locList.forEach((l) => { siteTotals[l] = 0; });

  const dateTotals: Record<string, number> = {};
  dates.forEach((d) => { dateTotals[d] = 0; });

  // Map recordId to computed row
  const rowMap = computed.byRecordId;

  // For each location and date, find the corresponding record
  locList.forEach((loc) => {
    dates.forEach((date) => {
      const rec = filtered.find((r) => (r.location || '').trim() === loc && (r.operationDate || '').trim() === date);
      if (rec && rowMap[rec.id]) {
        const row = rowMap[rec.id];
        cells[loc][date] = {
          reading: row.effectiveReading,
          dailyQuantity: row.dailyQuantity,
          photoUrl: row.photoDataUrl,
          isCarriedForward: row.isCarriedForward,
        };
        siteTotals[loc] = Math.round((siteTotals[loc] + row.dailyQuantity) * 1000) / 1000;
        dateTotals[date] = Math.round((dateTotals[date] + row.dailyQuantity) * 1000) / 1000;
      } else {
        cells[loc][date] = { reading: null, dailyQuantity: 0, photoUrl: '', isCarriedForward: false };
      }
    });
  });

  return {
    dates,
    locations: locList,
    cells,
    siteTotals,
    dateTotals,
    grandTotal: computed.totalQuantity,
  };
}

function extractMonthYearCached(dateStr?: string): string {
  if (!dateStr) return '';
  const parts = dateStr.trim().split('-');
  if (parts.length === 3) return `${parts[1]}-${parts[2]}`;
  return '';
}


const FLOWMETER_KEYWORDS = [
  'فولوميتر',
  'الفولوميتر',
  'كمية المياه الموزعة',
  'كمية المياه',
  'توزيع المياه',
  'قراءة العداد',
  'قراءة الفولوميتر',
  'القراءة الحالية',
  'flowmeter',
  'water distribution',
  'meter reading',
];

const READING_COL_KEYWORDS = [
  'قراءة',
  'القراءة',
  'فولوميتر',
  'العداد',
  'reading',
  'flowmeter',
];

const PHOTO_COL_KEYWORDS = [
  'صورة العداد',
  'صورة القراءة',
  'صورة الفولوميتر',
  'صورة',
  'photo',
  'image',
];

function containsAnyKeyword(text: string | undefined, keywords: string[]): boolean {
  if (!text) return false;
  const low = normalizeArabicDigits(text).toLowerCase();
  return keywords.some((kw) => low.includes(kw.toLowerCase()));
}

export function isFlowmeterTemplate(input: {
  programName?: string;
  templateName?: string;
  category?: string;
  columnTitles?: Record<string, string>;
  customColumns?: CustomColumn[];
}): boolean {
  if (containsAnyKeyword(input.programName, FLOWMETER_KEYWORDS)) return true;
  if (containsAnyKeyword(input.templateName, FLOWMETER_KEYWORDS)) return true;

  if (input.columnTitles) {
    for (const val of Object.values(input.columnTitles)) {
      if (containsAnyKeyword(val, FLOWMETER_KEYWORDS)) return true;
    }
  }

  if (Array.isArray(input.customColumns)) {
    const hasReadingCol = input.customColumns.some(
      (c) =>
        c.id === FLOWMETER_READING_CUSTOM_KEY ||
        containsAnyKeyword(c.name, FLOWMETER_KEYWORDS) ||
        containsAnyKeyword(c.name, ['قراءة العداد', 'قراءة الفولوميتر', 'القراءة الحالية', 'قراءة'])
    );
    if (hasReadingCol) return true;
  }

  if (input.category === 'pumping') {
    const joinedTitles = Object.values(input.columnTitles || {}).join(' ');
    const joinedCols = (input.customColumns || []).map((c) => c.name).join(' ');
    if (containsAnyKeyword(`${joinedTitles} ${joinedCols}`, READING_COL_KEYWORDS)) {
      return true;
    }
  }

  return false;
}

export function parseNumericReading(raw: unknown): number | null {
  if (typeof raw === 'number') {
    return Number.isFinite(raw) ? raw : null;
  }
  if (typeof raw !== 'string') return null;
  const cleaned = normalizeArabicDigits(raw)
    .replace(/,/g, '')
    .replace(/م3|م³|m3|m³/gi, '')
    .trim();
  if (!cleaned) return null;
  if (!/^-?\d+(?:\.\d+)?$/.test(cleaned)) return null;
  const num = Number(cleaned);
  return Number.isFinite(num) ? num : null;
}

export function resolveFlowmeterReadingColumnId(
  customColumns: CustomColumn[] = []
): string | null {
  const exact = customColumns.find((c) => c.id === FLOWMETER_READING_CUSTOM_KEY);
  if (exact) return exact.id;
  const byName = customColumns.find((c) =>
    containsAnyKeyword(c.name, READING_COL_KEYWORDS)
  );
  return byName ? byName.id : null;
}

export function resolveFlowmeterPhotoColumnId(
  customColumns: CustomColumn[] = []
): string | null {
  const exact = customColumns.find((c) => c.id === FLOWMETER_PHOTO_CUSTOM_KEY);
  if (exact) return exact.id;
  const byName = customColumns.find(
    (c) => c.type === 'image' || containsAnyKeyword(c.name, PHOTO_COL_KEYWORDS)
  );
  return byName ? byName.id : null;
}

export function resolveFlowmeterFieldValues(
  record: Pick<
    ReportRecord | ReportDraft,
    'operationDate' | 'location' | 'reportIssue' | 'beforeImageDataUrl' | 'customValues'
  >,
  customColumns: CustomColumn[] = []
): {
  date: string;
  location: string;
  reading: number | null;
  photoDataUrl: string;
} {
  const cv = record.customValues || {};
  const readingColId = resolveFlowmeterReadingColumnId(customColumns);
  let reading = parseNumericReading(cv[FLOWMETER_READING_CUSTOM_KEY]);

  if (reading === null && readingColId) {
    reading = parseNumericReading(cv[readingColId]);
  }
  if (reading === null) {
    for (const col of customColumns) {
      if (col.type === 'number' || containsAnyKeyword(col.name, READING_COL_KEYWORDS)) {
        const candidate = parseNumericReading(cv[col.id] ?? cv[col.name]);
        if (candidate !== null) {
          reading = candidate;
          break;
        }
      }
    }
  }
  if (reading === null && record.reportIssue) {
    reading = parseNumericReading(record.reportIssue);
  }

  const photoColId = resolveFlowmeterPhotoColumnId(customColumns);
  const photoFromCustom =
    (cv[FLOWMETER_PHOTO_CUSTOM_KEY] && cv[FLOWMETER_PHOTO_CUSTOM_KEY].startsWith('data:image/')
      ? cv[FLOWMETER_PHOTO_CUSTOM_KEY]
      : '') ||
    (photoColId && cv[photoColId]?.startsWith('data:image/') ? cv[photoColId] : '');

  return {
    date: (record.operationDate || '').trim(),
    location: (record.location || '').trim(),
    reading,
    photoDataUrl: photoFromCustom || record.beforeImageDataUrl || '',
  };
}

export interface FlowmeterComputedRow {
  recordId: string;
  date: string;
  location: string;
  rawReading: number | null;
  effectiveReading: number | null;
  previousReading: number | null;
  dailyQuantity: number;
  isCarriedForward: boolean;
  isBaseline: boolean;
  isNegativeDelta: boolean;
  photoDataUrl: string;
}

export interface FlowmeterCarryForwardResult {
  rows: FlowmeterComputedRow[];
  byRecordId: Record<string, FlowmeterComputedRow>;
  totalQuantity: number;
  negativeWarningsCount: number;
  carriedForwardCount: number;
  latestReadingByLocation: Record<string, { date: string; reading: number }>;
}

function getChronologicalTimestamp(rec: Pick<ReportRecord, 'operationDate' | 'createdAt'>): number {
  const parsed = parseDateDDMMYYYY(rec.operationDate || '');
  if (parsed) return parsed.getTime();
  const fallback = rec.createdAt ? Date.parse(rec.createdAt) : NaN;
  return Number.isFinite(fallback) ? fallback : 0;
}

function normalizeLocationBucketKey(location: string): string {
  return (location || '').trim().toLowerCase() || '__default__';
}

export function applyFlowmeterCarryForward(
  records: ReportRecord[],
  customColumns: CustomColumn[] = []
): FlowmeterCarryForwardResult {
  const buckets = new Map<string, Array<{ rec: ReportRecord; idx: number; ts: number }>>();

  records.forEach((rec, idx) => {
    const bucketKey = normalizeLocationBucketKey(rec.location);
    if (!buckets.has(bucketKey)) buckets.set(bucketKey, []);
    buckets.get(bucketKey)!.push({
      rec,
      idx,
      ts: getChronologicalTimestamp(rec),
    });
  });

  const byRecordId: Record<string, FlowmeterComputedRow> = {};
  const allRows: FlowmeterComputedRow[] = [];
  const latestReadingByLocation: Record<string, { date: string; reading: number }> = {};
  let totalQuantity = 0;
  let negativeWarningsCount = 0;
  let carriedForwardCount = 0;

  for (const entries of buckets.values()) {
    entries.sort((a, b) => {
      if (a.ts !== b.ts) return a.ts - b.ts;
      const ca = a.rec.createdAt ? Date.parse(a.rec.createdAt) : 0;
      const cb = b.rec.createdAt ? Date.parse(b.rec.createdAt) : 0;
      if (Number.isFinite(ca) && Number.isFinite(cb) && ca !== cb) {
        return ca - cb;
      }
      return a.idx - b.idx;
    });

    let prevReading: number | null = null;
    for (const { rec } of entries) {
      const resolved = resolveFlowmeterFieldValues(rec, customColumns);
      const rawReading = resolved.reading;
      let effectiveReading: number | null = null;
      let previousReadingUsed: number | null = prevReading;
      let dailyQuantity = 0;
      let isCarriedForward = false;
      let isBaseline = false;
      let isNegativeDelta = false;

      if (prevReading === null) {
        if (rawReading !== null) {
          effectiveReading = rawReading;
          previousReadingUsed = null;
          dailyQuantity = 0;
          isBaseline = true;
          prevReading = rawReading;
        }
      } else if (rawReading === null) {
        effectiveReading = prevReading;
        previousReadingUsed = prevReading;
        dailyQuantity = 0;
        isCarriedForward = true;
        carriedForwardCount += 1;
      } else {
        effectiveReading = rawReading;
        previousReadingUsed = prevReading;
        dailyQuantity = Math.round((rawReading - prevReading) * 1000) / 1000;
        isNegativeDelta = dailyQuantity < 0;
        if (isNegativeDelta) negativeWarningsCount += 1;
        prevReading = rawReading;
      }

      totalQuantity = Math.round((totalQuantity + dailyQuantity) * 1000) / 1000;

      if (effectiveReading !== null) {
        const displayLoc = (rec.location || '').trim() || 'غير محدد';
        latestReadingByLocation[displayLoc] = {
          date: rec.operationDate,
          reading: effectiveReading,
        };
      }

      const computed: FlowmeterComputedRow = {
        recordId: rec.id,
        date: resolved.date,
        location: resolved.location || 'غير محدد',
        rawReading,
        effectiveReading,
        previousReading: previousReadingUsed,
        dailyQuantity,
        isCarriedForward,
        isBaseline,
        isNegativeDelta,
        photoDataUrl: resolved.photoDataUrl,
      };
      byRecordId[rec.id] = computed;
      allRows.push(computed);
    }
  }

  return {
    rows: allRows,
    byRecordId,
    totalQuantity,
    negativeWarningsCount,
    carriedForwardCount,
    latestReadingByLocation,
  };
}

export interface FlowmeterDraftPreview {
  currentReading: number | null;
  previousReading: number | null;
  previousDate: string | null;
  expectedQuantity: number | null;
  isCarriedForwardIfEmpty: boolean;
  isNegativeWarning: boolean;
}

export function previewFlowmeterDraftDelta(
  draft: Pick<
    ReportDraft,
    'operationDate' | 'location' | 'customValues' | 'reportIssue' | 'beforeImageDataUrl'
  >,
  existingRecords: ReportRecord[],
  editingId?: string | null,
  customColumns: CustomColumn[] = []
): FlowmeterDraftPreview {
  const { reading: currentReading } = resolveFlowmeterFieldValues(draft, customColumns);
  const targetBucket = normalizeLocationBucketKey(draft.location);
  const draftDateTs = parseDateDDMMYYYY(draft.operationDate || '')?.getTime() ?? Infinity;

  const sameLocRecords = existingRecords.filter((rec) => {
    if (editingId && rec.id === editingId) return false;
    if (normalizeLocationBucketKey(rec.location) !== targetBucket) return false;
    const recTs = parseDateDDMMYYYY(rec.operationDate || '')?.getTime() ?? 0;
    return recTs <= draftDateTs;
  });

  if (sameLocRecords.length === 0) {
    return {
      currentReading,
      previousReading: null,
      previousDate: null,
      expectedQuantity: currentReading !== null ? 0 : null,
      isCarriedForwardIfEmpty: false,
      isNegativeWarning: false,
    };
  }

  const computed = applyFlowmeterCarryForward(sameLocRecords, customColumns);
  let latestRow: FlowmeterComputedRow | null = null;
  let latestTs = -1;
  for (const row of computed.rows) {
    if (row.effectiveReading === null) continue;
    const ts = parseDateDDMMYYYY(row.date)?.getTime() ?? 0;
    if (ts >= latestTs) {
      latestTs = ts;
      latestRow = row;
    }
  }

  if (!latestRow || latestRow.effectiveReading === null) {
    return {
      currentReading,
      previousReading: null,
      previousDate: null,
      expectedQuantity: currentReading !== null ? 0 : null,
      isCarriedForwardIfEmpty: false,
      isNegativeWarning: false,
    };
  }

  if (currentReading === null) {
    return {
      currentReading: null,
      previousReading: latestRow.effectiveReading,
      previousDate: latestRow.date,
      expectedQuantity: 0,
      isCarriedForwardIfEmpty: true,
      isNegativeWarning: false,
    };
  }

  const expectedQuantity =
    Math.round((currentReading - latestRow.effectiveReading) * 1000) / 1000;

  return {
    currentReading,
    previousReading: latestRow.effectiveReading,
    previousDate: latestRow.date,
    expectedQuantity,
    isCarriedForwardIfEmpty: false,
    isNegativeWarning: expectedQuantity < 0,
  };
}
