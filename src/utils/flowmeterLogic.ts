import {
  normalizeArabicDigits,
  normalizeMonthKey,
  parseDateDDMMYYYY,
  parseReportDateFlexible,
  recordMonthKey,
  type CustomColumn,
  type ReportDraft,
  type ReportRecord,
} from './reportLogic';

export const FLOWMETER_READING_CUSTOM_KEY = 'flowmeter_reading';
export const FLOWMETER_PHOTO_CUSTOM_KEY = 'flowmeter_photo';
export const FLOWMETER_METER_ID_CUSTOM_KEY = 'flowmeter_meter_id';

export const AL_GHAZALAH_TEMPLATE_ID = 'builtin_al_ghazalah_water_distribution';

export interface BeforeAfterReadingInput {
  date: string;
  cityOrVillage: string;
  readingBefore: number | null;
  readingAfter: number | null;
  imageBeforeUrl?: string;
  imageAfterUrl?: string;
  notes?: string;
}

export interface TemplateDisplayAndAlertConfig {
  independentLayoutFromBalaghat: true;
  independentNotificationStyle: true;
  customizableInnerViewOptions: {
    showBeforeAfterImageSlots: boolean;
    showFlowmeterReadingInput: boolean;
    showCalculatedConsumedBadge: boolean;
    showOptionalNotesField: boolean;
    layoutDensity: 'comfortable' | 'compact' | 'excel-grid';
  };
}

export interface FullExcelEditorConfig {
  openInsideExcelFormatting: true;
  interactiveGridEditing: true;
  syncImmediatelyToOuterUi: true;
  propagateToSubsequentColumns: true;
  recalculateConsumedAndTotalAutomatically: true;
}

export interface GazalaDateBlock {
  date: string; // YYYY-MM-DD — التواريخ في الأعمدة (وليس في الصفوف)
  subColumns: [
    'صوره الفولمياتر',
    'قرائة الفلومياتر',
    'الكمية المستهلكه',
  ];
}

export interface GazalaWaterDistributionConfig {
  id: 'gazala-water-distribution';
  name: 'كمية المياه الموزعة بالغزالة';
  isolatedFromOtherTemplates: true;
  displayConfig: TemplateDisplayAndAlertConfig;
  excelEditorConfig: FullExcelEditorConfig;
  firstColumnHeader: 'اسم المدينة/ قرية'; // المدن والقرى في الصفوف
  requiredCitySelectionFromListOrCustom: true;
  defaultCitiesAndVillages: string[];
  dateBlocks: GazalaDateBlock[];
  totalColumn: {
    topMonthHeader: string;
    bottomOrColumnLabel: 'TOTAL';
  };
  calculationRules: {
    askReadingBeforeAndAfterExplicitly: true;
    allowSingleOrBothBeforeAfterImages: true;
    readLcdAndMeterValueFromImage: true;
    allowManualEditOfReadingCells: true;
    consumedFormula: 'readingAfter - readingBefore';
    carryForwardLastReadingOnUnrecordedDays: true;
    unrecordedDayConsumedQuantity: 0;
    warnWhenReadingAfterLessThanReadingBefore: true;
    floatingImageInExcelAnchoredToCell: true;
  };
  // Backwards-compatible aliases
  templateId: 'gazala-water-distribution';
  templateName: 'كمية المياه الموزعة بالغزالة';
  layoutOrientation: 'dates-in-columns-locations-in-rows';
  fixedFirstColumn: {
    key: 'cityOrVillage';
    header: 'اسم المدينة/ قرية';
    requiredSelectionFromList: true;
    locations: string[];
  };
  summaryColumn: {
    monthHeader: string;
    label: 'TOTAL';
    formulaMode: 'sum-of-consumed-quantities';
  };
  rules: {
    allowCustomDateSelection: true;
    carryForwardLastReadingToUnrecordedDays: true;
    unrecordedDayConsumedValue: 0;
    consumedFormula: 'readingAfter - readingBefore';
    warnWhenReadingAfterLessThanReadingBefore: true;
    excelFloatingImageAnchoredToCell: true;
  };
}

export type GazalaDateBlockSchema = GazalaDateBlock;
export type GazalaDistributionTemplateSchema = GazalaWaterDistributionConfig;

export const GAZALA_WATER_LOCATIONS: string[] = [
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
  'ريع البكر والجنفاء',
  'الصداعيه , بدائع الصداعية ، الأبيض',
  'المعترضة ، بدائع العليا ، المحمي',
  'الهويدى المنخفضة',
  'الهويدى المرتفعة',
  'العوشزيه المنخفضة',
  'العوشزيه المرتفعة',
  'ارينبه المنخفضة',
  'ارينبه المرتفعة',
  'المستجده',
  'القاعية',
  'عقلة بن جبرين',
  'الضربه',
  'العش',
  'الصهوه',
  'السليمى القديم',
  'المخطط الجديد',
  'المخطط القديم',
  'السليمي FS',
];

export const GAZALA_LOCATIONS: string[] = GAZALA_WATER_LOCATIONS;
export const AL_GHAZALAH_DEFAULT_LOCATIONS: readonly string[] = GAZALA_WATER_LOCATIONS;

export const GAZALA_WATER_DISTRIBUTION_CONFIG: GazalaWaterDistributionConfig = {
  id: 'gazala-water-distribution',
  name: 'كمية المياه الموزعة بالغزالة',
  isolatedFromOtherTemplates: true,
  displayConfig: {
    independentLayoutFromBalaghat: true,
    independentNotificationStyle: true,
    customizableInnerViewOptions: {
      showBeforeAfterImageSlots: true,
      showFlowmeterReadingInput: true,
      showCalculatedConsumedBadge: true,
      showOptionalNotesField: true,
      layoutDensity: 'comfortable',
    },
  },
  excelEditorConfig: {
    openInsideExcelFormatting: true,
    interactiveGridEditing: true,
    syncImmediatelyToOuterUi: true,
    propagateToSubsequentColumns: true,
    recalculateConsumedAndTotalAutomatically: true,
  },
  firstColumnHeader: 'اسم المدينة/ قرية',
  requiredCitySelectionFromListOrCustom: true,
  defaultCitiesAndVillages: GAZALA_WATER_LOCATIONS,
  dateBlocks: [],
  totalColumn: {
    topMonthHeader: 'الشهر',
    bottomOrColumnLabel: 'TOTAL',
  },
  calculationRules: {
    askReadingBeforeAndAfterExplicitly: true,
    allowSingleOrBothBeforeAfterImages: true,
    readLcdAndMeterValueFromImage: true,
    allowManualEditOfReadingCells: true,
    consumedFormula: 'readingAfter - readingBefore',
    carryForwardLastReadingOnUnrecordedDays: true,
    unrecordedDayConsumedQuantity: 0,
    warnWhenReadingAfterLessThanReadingBefore: true,
    floatingImageInExcelAnchoredToCell: true,
  },
  templateId: 'gazala-water-distribution',
  templateName: 'كمية المياه الموزعة بالغزالة',
  layoutOrientation: 'dates-in-columns-locations-in-rows',
  fixedFirstColumn: {
    key: 'cityOrVillage',
    header: 'اسم المدينة/ قرية',
    requiredSelectionFromList: true,
    locations: GAZALA_WATER_LOCATIONS,
  },
  summaryColumn: {
    monthHeader: 'الشهر',
    label: 'TOTAL',
    formulaMode: 'sum-of-consumed-quantities',
  },
  rules: {
    allowCustomDateSelection: true,
    carryForwardLastReadingToUnrecordedDays: true,
    unrecordedDayConsumedValue: 0,
    consumedFormula: 'readingAfter - readingBefore',
    warnWhenReadingAfterLessThanReadingBefore: true,
    excelFloatingImageAnchoredToCell: true,
  },
};

export const AL_GHAZALAH_BUILTIN_TEMPLATE = {
  id: AL_GHAZALAH_TEMPLATE_ID,
  name: 'كمية المياه الموزعة بالغزالة',
  description: 'قالب رسمي لمتابعة كميات المياه الموزعة لـ 37 موقع بمدن وقرى الغزالة مع قراءة الصور التلقائية والترحيل وحساب TOTAL',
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

export function normalizeLocationBucketKey(location: string): string {
  return normalizeArabicDigits(location || '').replace(/\s+/g, ' ').trim().toLowerCase() || '__default__';
}

export function normalizeFlowmeterLocationKey(location: string): string {
  return normalizeLocationBucketKey(location);
}

export function isValidAllowedFlowmeterLocation(
  rawLocation: string,
  allowedLocations: readonly string[]
): { valid: boolean; matchedCanonical?: string } {
  const trimmed = normalizeArabicDigits(rawLocation || '').replace(/\s+/g, ' ').trim();
  if (!trimmed) return { valid: false };
  const targetKey = normalizeLocationBucketKey(trimmed);
  for (const loc of allowedLocations) {
    if (normalizeLocationBucketKey(loc) === targetKey) {
      return { valid: true, matchedCanonical: loc };
    }
  }
  return { valid: false };
}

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

export function addManagedFlowmeterLocation(
  templateId: string,
  newLocation: string,
  baseLocations: readonly string[] = []
): string[] {
  const trimmed = newLocation.replace(/\s+/g, ' ').trim();
  const current = loadManagedFlowmeterLocations(templateId);
  const combined = Array.from(new Set([...baseLocations, ...current]));
  if (trimmed) {
    const targetKey = normalizeLocationBucketKey(trimmed);
    const exists = combined.some((l) => normalizeLocationBucketKey(l) === targetKey);
    if (!exists) {
      combined.push(trimmed);
    }
  }
  return saveManagedFlowmeterLocations(templateId, combined);
}

export type FlowmeterGroupMap = Record<string, string>;

export function loadFlowmeterSharedGroups(
  templateId: string = AL_GHAZALAH_TEMPLATE_ID
): FlowmeterGroupMap {
  if (typeof window === 'undefined') return {};
  try {
    const raw = localStorage.getItem(`balaghat_flowmeter_shared_groups_${templateId}`);
    if (raw) {
      const parsed = JSON.parse(raw);
      if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
        const clean: FlowmeterGroupMap = {};
        for (const [k, v] of Object.entries(parsed as Record<string, unknown>)) {
          const nk = normalizeLocationBucketKey(k);
          const nv = String(v || '').trim();
          if (nk !== '__default__' && nv) clean[nk] = nv;
        }
        return clean;
      }
    }
  } catch {
    // ignore storage errors
  }
  return {};
}

export function saveFlowmeterSharedGroups(
  templateId: string,
  groups: FlowmeterGroupMap
): FlowmeterGroupMap {
  const clean: FlowmeterGroupMap = {};
  for (const [k, v] of Object.entries(groups || {})) {
    const nk = normalizeLocationBucketKey(k);
    const nv = String(v || '').trim();
    if (nk !== '__default__' && nv) clean[nk] = nv;
  }
  if (typeof window !== 'undefined') {
    try {
      localStorage.setItem(`balaghat_flowmeter_shared_groups_${templateId}`, JSON.stringify(clean));
    } catch {
      // ignore storage errors
    }
  }
  return clean;
}

export function resolveFlowmeterBucketKey(
  location: string,
  customValues?: Record<string, string>,
  sharedGroups?: FlowmeterGroupMap
): string {
  const explicitMeterId = normalizeArabicDigits(
    String(customValues?.[FLOWMETER_METER_ID_CUSTOM_KEY] || '')
  )
    .replace(/\s+/g, ' ')
    .trim()
    .toLowerCase();
  if (explicitMeterId) {
    return `meter:${explicitMeterId}`;
  }
  const locKey = normalizeLocationBucketKey(location);
  if (sharedGroups && locKey !== '__default__') {
    const mappedGroup = sharedGroups[locKey];
    if (mappedGroup && mappedGroup.trim()) {
      return `meter:${mappedGroup.trim().toLowerCase()}`;
    }
  }
  return locKey;
}

export interface FlowmeterMonthlyMatrixCell {
  reading: number | null;
  dailyQuantity: number;
  photoUrl: string;
  isCarriedForward: boolean;
  isNegativeDelta?: boolean;
  previousReading?: number | null;
  recordIds?: string[];
}

export interface FlowmeterMonthlyMatrixResult {
  dates: string[];
  isoDates: string[];
  locations: string[];
  cells: Record<string, Record<string, FlowmeterMonthlyMatrixCell>>;
  siteTotals: Record<string, number>;
  dateTotals: Record<string, number>;
  grandTotal: number;
}

export function formatDateToIsoYmd(rawDate: string): string {
  const clean = normalizeArabicDigits(rawDate || '').trim();
  if (/^\d{4}-\d{2}-\d{2}$/.test(clean)) return clean;
  const parsed = parseDateDDMMYYYY(clean);
  if (parsed) {
    const y = parsed.getFullYear();
    const m = String(parsed.getMonth() + 1).padStart(2, '0');
    const d = String(parsed.getDate()).padStart(2, '0');
    return `${y}-${m}-${d}`;
  }
  return clean;
}

export function isGazalaWaterDistributionTemplate(input: {
  templateId?: string;
  programName?: string;
  templateName?: string;
}): boolean {
  if (
    input.templateId === AL_GHAZALAH_TEMPLATE_ID ||
    input.templateId === 'gazala-water-distribution' ||
    input.templateId === `tpl_${AL_GHAZALAH_TEMPLATE_ID}`
  ) {
    return true;
  }
  const combined = `${input.programName || ''} ${input.templateName || ''}`.toLowerCase();
  return (
    combined.includes('بالغزالة') ||
    combined.includes('الغزالة') ||
    combined.includes('gazala')
  );
}

export function buildFlowmeterMonthlyMatrix(params: {
  records: ReportRecord[];
  locations: string[];
  customColumns: CustomColumn[];
  monthYear?: string;
  sharedGroups?: FlowmeterGroupMap;
}): FlowmeterMonthlyMatrixResult {
  const { records, locations, customColumns, monthYear, sharedGroups } = params;
  const targetMonth = normalizeMonthKey(monthYear);
  const seenIds = new Set<string>();
  const filtered = records.filter((r) => {
    // A duplicated record id must never double-count in the matrix.
    if (r.id) {
      if (seenIds.has(r.id)) return false;
      seenIds.add(r.id);
    }
    if (!targetMonth) return true;
    const key = recordMonthKey(r);
    return !key || key === targetMonth;
  });

  const dateSet = new Set<string>();
  filtered.forEach((r) => {
    const d = (r.operationDate || '').trim();
    if (d) dateSet.add(d);
  });

  const dates = Array.from(dateSet).sort((a, b) => {
    const ta = parseReportDateFlexible(a)?.getTime() ?? 0;
    const tb = parseReportDateFlexible(b)?.getTime() ?? 0;
    return ta - tb || a.localeCompare(b);
  });
  const isoDates = dates.map((d) => formatDateToIsoYmd(d));

  const seenLocBuckets = new Set<string>();
  const locList: string[] = [];
  // Records without a location get a visible «غير محدد» row so the
  // grand total always equals the sum of the site totals.
  for (const rawLoc of [...locations, ...filtered.map((r) => (r.location || '').trim() || 'غير محدد')]) {
    const trimmed = rawLoc.trim();
    if (!trimmed) continue;
    const bucket = normalizeLocationBucketKey(trimmed);
    if (!seenLocBuckets.has(bucket)) {
      seenLocBuckets.add(bucket);
      locList.push(trimmed);
    }
  }

  const computed = applyFlowmeterCarryForward(filtered, customColumns, sharedGroups);

  const cells: Record<string, Record<string, FlowmeterMonthlyMatrixCell>> = {};
  locList.forEach((loc) => {
    cells[loc] = {};
  });

  const siteTotals: Record<string, number> = {};
  locList.forEach((l) => { siteTotals[l] = 0; });

  const dateTotals: Record<string, number> = {};
  dates.forEach((d) => { dateTotals[d] = 0; });

  const rowMap = computed.byRecordId;

  locList.forEach((loc) => {
    const locBucket = normalizeLocationBucketKey(loc);
    let lastKnownReading: number | null = null;
    dates.forEach((date) => {
      const matchingRecs = filtered.filter(
        (r) =>
          normalizeLocationBucketKey((r.location || '').trim() || 'غير محدد') === locBucket &&
          (r.operationDate || '').trim() === date
      );
      if (matchingRecs.length > 0) {
        let dayConsumed = 0;
        let latestReading: number | null = lastKnownReading;
        let previousReading: number | null = null;
        let latestPhoto = '';
        let allCarried = true;
        let hasNegative = false;
        const recordIds: string[] = [];
        for (const rec of matchingRecs) {
          recordIds.push(rec.id);
          const row = rowMap[rec.id];
          if (!row) continue;
          dayConsumed = Math.round((dayConsumed + row.dailyQuantity) * 1000) / 1000;
          if (row.effectiveReading !== null) {
            latestReading = row.effectiveReading;
          }
          if (row.previousReading !== null) {
            previousReading = row.previousReading;
          }
          if (row.photoDataUrl) {
            latestPhoto = row.photoDataUrl;
          }
          if (!row.isCarriedForward) {
            allCarried = false;
          }
          if (row.isNegativeDelta) {
            hasNegative = true;
          }
        }
        if (latestReading !== null) {
          lastKnownReading = latestReading;
        }
        cells[loc][date] = {
          reading: latestReading,
          dailyQuantity: dayConsumed,
          photoUrl: latestPhoto,
          isCarriedForward: allCarried,
          isNegativeDelta: hasNegative,
          previousReading,
          recordIds,
        };
        siteTotals[loc] = Math.round((siteTotals[loc] + dayConsumed) * 1000) / 1000;
        dateTotals[date] = Math.round((dateTotals[date] + dayConsumed) * 1000) / 1000;
      } else if (lastKnownReading !== null) {
        // Carry forward last known reading on unrecorded days with consumed = 0
        cells[loc][date] = {
          reading: lastKnownReading,
          dailyQuantity: 0,
          photoUrl: '',
          isCarriedForward: true,
          isNegativeDelta: false,
          previousReading: lastKnownReading,
          recordIds: [],
        };
      } else {
        cells[loc][date] = {
          reading: null,
          dailyQuantity: 0,
          photoUrl: '',
          isCarriedForward: false,
          isNegativeDelta: false,
          previousReading: null,
          recordIds: [],
        };
      }
    });
  });

  return {
    dates,
    isoDates,
    locations: locList,
    cells,
    siteTotals,
    dateTotals,
    // Consistent by construction: sum of site totals (= date totals).
    grandTotal: Math.round(
      Object.values(siteTotals).reduce((sum, v) => sum + v, 0) * 1000
    ) / 1000,
  };
}



const FLOWMETER_KEYWORDS = [
  'فولوميتر',
  'الفولوميتر',
  'فولمياتر',
  'الفولمياتر',
  'فلومياتر',
  'الفلومياتر',
  'كمية المياه الموزعة',
  'كمية المياه',
  'توزيع المياه',
  'قراءة العداد',
  'قراءة الفولوميتر',
  'قرائة الفلومياتر',
  'صوره الفولمياتر',
  'القراءة الحالية',
  'flowmeter',
  'water distribution',
  'meter reading',
];

const READING_COL_KEYWORDS = [
  'قراءة',
  'قرائة',
  'القراءة',
  'فولوميتر',
  'فولمياتر',
  'فلومياتر',
  'العداد',
  'reading',
  'flowmeter',
];

const PHOTO_COL_KEYWORDS = [
  'صورة العداد',
  'صورة القراءة',
  'صورة الفولوميتر',
  'صوره الفولمياتر',
  'صورة',
  'صوره',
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

/** Explicit «قبل» stored on the record itself, if any. */
export function resolveExplicitBeforeReading(
  record: Pick<ReportRecord, 'readingBefore' | 'customValues'>
): number | null {
  if (typeof record.readingBefore === 'number' && Number.isFinite(record.readingBefore)) {
    return record.readingBefore;
  }
  const cv = record.customValues || {};
  return (
    parseNumericReading(cv['flowmeter_reading_before']) ??
    parseNumericReading(cv['قبل'])
  );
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
  flowmeterBucket: string;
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
  latestReadingByFlowmeter: Record<string, { date: string; reading: number; location: string }>;
}

function getChronologicalTimestamp(rec: Pick<ReportRecord, 'operationDate' | 'createdAt'>): number {
  const parsed = parseReportDateFlexible(rec.operationDate || '');
  if (parsed) return parsed.getTime();
  const fallback = rec.createdAt ? Date.parse(rec.createdAt) : NaN;
  return Number.isFinite(fallback) ? fallback : 0;
}

export function applyFlowmeterCarryForward(
  records: ReportRecord[],
  customColumns: CustomColumn[] = [],
  sharedGroups?: FlowmeterGroupMap
): FlowmeterCarryForwardResult {
  const buckets = new Map<string, Array<{ rec: ReportRecord; idx: number; ts: number }>>();
  const seenRecordIds = new Set<string>();

  records.forEach((rec, idx) => {
    if (rec.id) {
      if (seenRecordIds.has(rec.id)) return;
      seenRecordIds.add(rec.id);
    }
    const bucketKey = resolveFlowmeterBucketKey(rec.location, rec.customValues, sharedGroups);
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
  const latestReadingByFlowmeter: Record<string, { date: string; reading: number; location: string }> = {};
  let totalQuantity = 0;
  let negativeWarningsCount = 0;
  let carriedForwardCount = 0;

  for (const [bucketKey, entries] of buckets.entries()) {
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
        const explicitBefore = resolveExplicitBeforeReading(rec);
        if (rawReading !== null && explicitBefore !== null) {
          // First reading with an explicit «قبل»: quantity is بعد−قبل,
          // not a zero baseline.
          effectiveReading = rawReading;
          previousReadingUsed = explicitBefore;
          dailyQuantity = Math.round((rawReading - explicitBefore) * 1000) / 1000;
          isBaseline = false;
          isNegativeDelta = dailyQuantity < 0;
          if (isNegativeDelta) negativeWarningsCount += 1;
          prevReading = rawReading;
        } else if (rawReading !== null) {
          effectiveReading = rawReading;
          previousReadingUsed = null;
          dailyQuantity = 0;
          isBaseline = true;
          prevReading = rawReading;
        } else if (explicitBefore !== null) {
          effectiveReading = explicitBefore;
          previousReadingUsed = explicitBefore;
          dailyQuantity = 0;
          isBaseline = true;
          prevReading = explicitBefore;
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
        latestReadingByFlowmeter[bucketKey] = {
          date: rec.operationDate,
          reading: effectiveReading,
          location: displayLoc,
        };
      }

      const computed: FlowmeterComputedRow = {
        recordId: rec.id,
        date: resolved.date,
        location: resolved.location || 'غير محدد',
        flowmeterBucket: bucketKey,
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
    latestReadingByFlowmeter,
  };
}

export interface FlowmeterDraftPreview {
  currentReading: number | null;
  previousReading: number | null;
  previousDate: string | null;
  previousLocation: string | null;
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
  customColumns: CustomColumn[] = [],
  sharedGroups?: FlowmeterGroupMap
): FlowmeterDraftPreview {
  const { reading: currentReading } = resolveFlowmeterFieldValues(draft, customColumns);
  const targetBucket = resolveFlowmeterBucketKey(draft.location, draft.customValues, sharedGroups);
  const draftDateTs = parseReportDateFlexible(draft.operationDate || '')?.getTime() ?? Infinity;

  const sameMeterRecords = existingRecords.filter((rec) => {
    if (editingId && rec.id === editingId) return false;
    const recBucket = resolveFlowmeterBucketKey(rec.location, rec.customValues, sharedGroups);
    if (recBucket !== targetBucket) return false;
    const recTs = parseReportDateFlexible(rec.operationDate || '')?.getTime() ?? 0;
    return recTs <= draftDateTs;
  });

  if (sameMeterRecords.length === 0) {
    return {
      currentReading,
      previousReading: null,
      previousDate: null,
      previousLocation: null,
      expectedQuantity: currentReading !== null ? 0 : null,
      isCarriedForwardIfEmpty: false,
      isNegativeWarning: false,
    };
  }

  const computed = applyFlowmeterCarryForward(sameMeterRecords, customColumns, sharedGroups);
  let latestRow: FlowmeterComputedRow | null = null;
  let latestTs = -1;
  for (const row of computed.rows) {
    if (row.effectiveReading === null) continue;
    const ts = parseReportDateFlexible(row.date)?.getTime() ?? 0;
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
      previousLocation: null,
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
      previousLocation: latestRow.location,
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
    previousLocation: latestRow.location,
    expectedQuantity,
    isCarriedForwardIfEmpty: false,
    isNegativeWarning: expectedQuantity < 0,
  };
}
