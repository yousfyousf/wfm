import {
  normalizeArabicDigits,
  parseDateDDMMYYYY,
  type CustomColumn,
  type ReportDraft,
  type ReportRecord,
} from './reportLogic';

export const FLOWMETER_READING_CUSTOM_KEY = 'flowmeter_reading';
export const FLOWMETER_PHOTO_CUSTOM_KEY = 'flowmeter_photo';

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
