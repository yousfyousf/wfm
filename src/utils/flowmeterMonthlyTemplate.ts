import type { CodeTemplateDefinition, PublicSharedTemplate } from './templatesClient';
import type { SupportedLanguage } from './i18n';

export const FLOWMETER_MONTHLY_TEMPLATE_ID = 'builtin_flowmeter_monthly_quantities';
export const FLOWMETER_MONTHLY_TEMPLATE_NAME = 'قراءة الفلوميتر + الكمية';

export type FlowmeterMeterKind = 'own' | 'shared' | 'none';

export interface FlowmeterRegion {
  city: string;
  name: string;
  /**
   * حالة الفلوميتر: own = له فلوميتره، shared = يشترك في نفس الفلوميتر مع
   * أماكن أخرى (meterGroup)، none = لا يوجد فلوميتر. غائبة = own.
   */
  meter?: FlowmeterMeterKind;
  /** اسم مجموعة الفلوميتر المشترك عند meter='shared'. */
  meterGroup?: string;
}

/** الأسماء الدقيقة كما في ملف Excel المرجعي (37 منطقة)، بترتيب الصفوف نفسه، وحالة الفلوميتر كما في صورة المستخدم: «نفس الفلوميتر» لمجموعات مشتركة، و«لا يوجد فلوميتر» للمهاش والقاعية، والباقي له فلوميتره. */
export const FLOWMETER_MONTHLY_REGIONS: readonly FlowmeterRegion[] = [
  { city: 'Northern Striped al-ghazalat', name: 'الغزالة المخطط الشمالي', meter: 'shared', meterGroup: 'الغزالة' },
  { city: 'al-ghazalat Development Housing', name: 'الغزالة الإسكان', meter: 'shared', meterGroup: 'الغزالة' },
  { city: 'Western striped al-ghazalat', name: 'الغزالة المخطط الغربي والشرقي والعوده', meter: 'shared', meterGroup: 'الغزالة' },
  { city: 'al-ghazalat old', name: 'الغزاله القديمة', meter: 'shared', meterGroup: 'الغزالة' },
  { city: 'al-ghazalat Mahash', name: 'الغزالة المهاش', meter: 'none' },
  { city: 'qusir ghuder', name: 'القصير غضور', meter: 'own' },
  { city: 'al-ghazalat fs', name: 'الغزالة FS', meter: 'own' },
  { city: 'Bzakha FS', name: 'بزاخة FS', meter: 'own' },
  { city: 'DARH', name: 'الدارة FS', meter: 'own' },
  { city: 'qaaia FS', name: 'القاعية FS', meter: 'own' },
  { city: 'rodah FS', name: 'الروضة FS', meter: 'own' },
  { city: 'al-wsaita (ground Rodah)', name: 'الوسيطاء الحفن 1', meter: 'shared', meterGroup: 'الوسيطاء' },
  { city: '', name: 'الوسيطاء الحفن 2', meter: 'shared', meterGroup: 'الوسيطاء' },
  { city: '', name: 'الوسيطاء دوار الأمير', meter: 'shared', meterGroup: 'الوسيطاء' },
  { city: '', name: 'الوسيطاء حي الشايع', meter: 'shared', meterGroup: 'الوسيطاء' },
  { city: '', name: 'الوسيطاء المركز والقعقاع', meter: 'shared', meterGroup: 'الوسيطاء' },
  { city: '', name: 'الروضة الجديدة', meter: 'shared', meterGroup: 'الوسيطاء' },
  { city: 'High Rodah', name: 'الروضة القديمة', meter: 'own' },
  { city: 'riea al-bakr', name: 'ريع البكر والجنفاء', meter: 'own' },
  { city: 'al-sdaaia, badayie aleulya', name: 'الصداعيه , بدائع الصداعية ، الأبيض ، بدائع العليا', meter: 'own' },
  { city: 'al-moatarda', name: 'المعترضة', meter: 'own' },
  { city: 'al-howedy', name: 'الهويدى المنخفضة', meter: 'shared', meterGroup: 'الهويدى' },
  { city: '', name: 'الهويدى المرتفعة', meter: 'shared', meterGroup: 'الهويدى' },
  { city: 'al-ashwzia', name: 'ارينبه المنخفضة', meter: 'shared', meterGroup: 'أرينبه والعوشزيه' },
  { city: '', name: 'ارينبه المرتفعة', meter: 'shared', meterGroup: 'أرينبه والعوشزيه' },
  { city: 'arinbah', name: 'العوشزيه المنخفضة', meter: 'shared', meterGroup: 'أرينبه والعوشزيه' },
  { city: '', name: 'العوشزيه المرتفعة', meter: 'shared', meterGroup: 'أرينبه والعوشزيه' },
  { city: 'mostgda', name: 'المستجده', meter: 'own' },
  { city: "AL Qa'iyah", name: 'القاعية', meter: 'none' },
  { city: 'uqla bin jibrin', name: 'عقلة بن جبرين', meter: 'own' },
  { city: 'al-durbh', name: 'الضربه', meter: 'own' },
  { city: 'al-Oash', name: 'العش', meter: 'own' },
  { city: 'Alsahwah', name: 'الصهوه', meter: 'own' },
  { city: 'SULAYMI', name: 'السليمي القديمه', meter: 'shared', meterGroup: 'السليمي' },
  { city: '', name: 'المخطط الجديد', meter: 'shared', meterGroup: 'السليمي' },
  { city: '', name: 'المخطط القديم', meter: 'shared', meterGroup: 'السليمي' },
  { city: 'SULAYMI fs', name: 'السليمي FS', meter: 'own' },
];

// ---------- أماكن/مناطق قابلة للإضافة والحذف من القالب نفسه ----------

export const FLOWMETER_MAX_REGIONS = 200;

function cleanRegionText(raw: unknown): string {
  return typeof raw === 'string'
    ? raw.replace(/[\u0000-\u001f\u007f]/g, '').replace(/\s+/g, ' ').trim().slice(0, 90)
    : '';
}

/** مفتاح مقارنة اسم المكان: تجاهل حالة الأحرف والمسافات الزائدة. */
export function flowmeterRegionKey(name: string): string {
  return cleanRegionText(name).toLocaleLowerCase('ar');
}

/**
 * تطبيع قائمة أماكن مخزنة: أسماء نظيفة فريدة بترتيبها. قائمة فارغة/تالفة
 * تعني «غير مخصصة» فيرجع null لاستخدام المناطق المدمجة الـ37.
 */
export function normalizeFlowmeterRegions(raw: unknown): FlowmeterRegion[] | null {
  if (!Array.isArray(raw)) return null;
  const regions: FlowmeterRegion[] = [];
  const seen = new Set<string>();
  for (const item of raw) {
    if (!item || typeof item !== 'object' || Array.isArray(item)) continue;
    const rec = item as Record<string, unknown>;
    const name = cleanRegionText(rec.name);
    if (!name) continue;
    const key = flowmeterRegionKey(name);
    if (seen.has(key)) continue;
    seen.add(key);
    const meter: FlowmeterMeterKind =
      rec.meter === 'shared' || rec.meter === 'none' ? rec.meter : 'own';
    const meterGroup = meter === 'shared' ? cleanRegionText(rec.meterGroup) : '';
    regions.push({
      city: cleanRegionText(rec.city),
      name,
      meter: meter === 'shared' && !meterGroup ? 'own' : meter,
      ...(meter === 'shared' && meterGroup ? { meterGroup } : {}),
    });
    if (regions.length >= FLOWMETER_MAX_REGIONS) break;
  }
  return regions.length > 0 ? regions : null;
}

/** أماكن القالب الحالية: المخصصة إن وُجدت، وإلا المناطق المدمجة الـ37. */
export function resolveFlowmeterRegions(
  custom: readonly FlowmeterRegion[] | null | undefined
): FlowmeterRegion[] {
  return normalizeFlowmeterRegions(custom) ?? [...FLOWMETER_MONTHLY_REGIONS];
}

export interface FlowmeterRegionEditResult {
  regions: FlowmeterRegion[];
  errors: string[];
  /** أسماء الأماكن المضافة/المحذوفة فعلياً. */
  changed: string[];
}

/** إضافة مكان (منطقة/مدينة) لنهاية القالب؛ الاسم فريد لأنه مفتاح القراءات. */
export function addFlowmeterRegion(
  regions: readonly FlowmeterRegion[],
  name: string,
  city = '',
  options: { meter?: FlowmeterMeterKind; meterGroup?: string } = {}
): FlowmeterRegionEditResult {
  const cleanName = cleanRegionText(name);
  if (!cleanName) return { regions: [...regions], errors: ['أدخل اسم المكان (المنطقة أو المدينة).'], changed: [] };
  if (regions.length >= FLOWMETER_MAX_REGIONS) {
    return { regions: [...regions], errors: [`الحد الأقصى ${FLOWMETER_MAX_REGIONS} مكاناً في القالب.`], changed: [] };
  }
  if (regions.some((r) => flowmeterRegionKey(r.name) === flowmeterRegionKey(cleanName))) {
    return { regions: [...regions], errors: [`المكان «${cleanName}» موجود بالفعل في القالب.`], changed: [] };
  }
  const meter: FlowmeterMeterKind =
    options.meter === 'shared' || options.meter === 'none' ? options.meter : 'own';
  const meterGroup = cleanRegionText(options.meterGroup);
  if (meter === 'shared' && !meterGroup) {
    return {
      regions: [...regions],
      errors: ['اختر أو اكتب اسم مجموعة الفلوميتر المشترك لهذا المكان.'],
      changed: [],
    };
  }
  return {
    regions: [
      ...regions,
      {
        city: cleanRegionText(city),
        name: cleanName,
        meter,
        ...(meter === 'shared' ? { meterGroup } : {}),
      },
    ],
    errors: [],
    changed: [cleanName],
  };
}

/**
 * حذف عدة أماكن مرة واحدة من القالب. لا تُحذف قراءاتها ولا صورها من
 * التخزين (تبقى مخفية وتعود لو أُعيد إضافة نفس الاسم)، ويُرفض حذف كل
 * الأماكن حتى يبقى في القالب مكان واحد على الأقل.
 */
export function deleteFlowmeterRegions(
  regions: readonly FlowmeterRegion[],
  names: readonly string[]
): FlowmeterRegionEditResult {
  const wanted = new Set(names.map(flowmeterRegionKey));
  const removed = regions.filter((r) => wanted.has(flowmeterRegionKey(r.name)));
  if (removed.length === 0) {
    return { regions: [...regions], errors: ['لا توجد أماكن محددة موجودة في القالب لحذفها.'], changed: [] };
  }
  if (removed.length >= regions.length) {
    return {
      regions: [...regions],
      errors: ['لا يمكن حذف كل الأماكن؛ يجب أن يبقى مكان واحد على الأقل في القالب.'],
      changed: [],
    };
  }
  return {
    regions: regions.filter((r) => !wanted.has(flowmeterRegionKey(r.name))),
    errors: [],
    changed: removed.map((r) => r.name),
  };
}


/** أسماء مجموعات الفلوميتر المشترك الموجودة حالياً، بترتيب ظهورها. */
export function flowmeterSharedMeterGroups(
  regions: readonly FlowmeterRegion[]
): string[] {
  const groups: string[] = [];
  for (const r of regions) {
    if (r.meter === 'shared' && r.meterGroup && !groups.includes(r.meterGroup)) {
      groups.push(r.meterGroup);
    }
  }
  return groups;
}

/**
 * ربط أماكن محددة بحالة فلوميتر: مجموعة مشتركة واحدة («نفس الفلوميتر»)،
 * أو فلوميتر خاص لكل مكان، أو «لا يوجد فلوميتر».
 */
export function setFlowmeterRegionsMeter(
  regions: readonly FlowmeterRegion[],
  names: readonly string[],
  meter: FlowmeterMeterKind,
  meterGroup = ''
): FlowmeterRegionEditResult {
  const wanted = new Set(names.map(flowmeterRegionKey));
  const targets = regions.filter((r) => wanted.has(flowmeterRegionKey(r.name)));
  if (targets.length === 0) {
    return { regions: [...regions], errors: ['لا توجد أماكن محددة موجودة في القالب.'], changed: [] };
  }
  const group = cleanRegionText(meterGroup);
  if (meter === 'shared' && !group) {
    return {
      regions: [...regions],
      errors: ['اكتب اسم مجموعة الفلوميتر المشترك أولاً.'],
      changed: [],
    };
  }
  return {
    regions: regions.map((r) =>
      wanted.has(flowmeterRegionKey(r.name))
        ? {
            city: r.city,
            name: r.name,
            meter,
            ...(meter === 'shared' ? { meterGroup: group } : {}),
          }
        : r
    ),
    errors: [],
    changed: targets.map((r) => r.name),
  };
}

export interface FlowmeterSharedLastReading {
  region: string;
  date: string;
  /** قراءة «بعد» (إغلاق) آخر مكان على نفس الفلوميتر. */
  after: number;
}

/**
 * آخر قراءة بتاريخ أسبق على نفس الفلوميتر المشترك: أحدث «بعد» لأي مكان
 * في نفس المجموعة. وقت تعديل السجل لا يغيّر تاريخ القراءة الفعلي. إذا وُجدت
 * قراءات مختلفة في أحدث يوم مشترك، فلا نختار بينها دون وقت قراءة محفوظ:
 * تُستخدم لتعبئة «قبل» تلقائياً:
 * مثال أرينبه المرتفعة الأحد «بعد» تصبح «قبل» أرينبه المنخفضة الاثنين.
 */
export function findSharedMeterLastReading(
  dataByMonth: Record<string, FlowmeterMonthData>,
  regions: readonly FlowmeterRegion[],
  regionName: string,
  formDate: string
): FlowmeterSharedLastReading | null {
  const target = regions.find((r) => r.name === regionName);
  if (!target || target.meter !== 'shared' || !target.meterGroup) return null;
  if (!/^\d{4}-\d{2}-\d{2}$/.test(formDate)) return null;
  const groupNames = new Set(
    regions
      .filter((r) => r.meter === 'shared' && r.meterGroup === target.meterGroup)
      .map((r) => r.name)
  );
  let bestDate = '';
  let sameDateReadings: FlowmeterSharedLastReading[] = [];
  for (const monthData of Object.values(dataByMonth || {})) {
    for (const name of groupNames) {
      for (const [date, entry] of Object.entries(monthData?.[name] || {})) {
        if (!entry || entry.after === null || !Number.isFinite(entry.after)) continue;
        if (date > formDate) continue;
        if (date === formDate && name === regionName) continue;
        if (date > bestDate) {
          bestDate = date;
          sameDateReadings = [{ region: name, date, after: entry.after }];
        } else if (date === bestDate) {
          sameDateReadings.push({ region: name, date, after: entry.after });
        }
      }
    }
  }
  if (sameDateReadings.length === 0) return null;
  const distinctReadings = new Set(sameDateReadings.map((reading) => reading.after));
  if (distinctReadings.size !== 1) return null;
  return sameDateReadings.sort((a, b) => a.region.localeCompare(b.region, 'ar'))[0];
}

/** Update only a previously automatic (or blank) «قبل» value. */
export function resolveAutomaticBeforeReading(
  current: string,
  previousAutomatic: string | null,
  nextAutomatic: number | null,
  editedManually: boolean
): string {
  if (editedManually) return current;
  if (current.trim() !== '' && current !== previousAutomatic) return current;
  return nextAutomatic === null ? '' : String(nextAutomatic);
}

export interface FlowmeterDayEntry {
  before: number | null;
  after: number | null;
  /** وقت آخر إضافة/تعديل (ms) لعرض أحدث القراءات أولاً؛ غائب في البيانات القديمة والمستوردة. */
  updatedAt?: number;
}

export type FlowmeterMonthData = Record<string, Record<string, FlowmeterDayEntry>>;

export function daysInMonth(year: number, month: number): number {
  if (!Number.isInteger(year) || !Number.isInteger(month) || month < 1 || month > 12) return 0;
  return new Date(Date.UTC(year, month, 0)).getUTCDate();
}

export function monthDayDates(year: number, month: number): string[] {
  const count = daysInMonth(year, month);
  const mm = String(month).padStart(2, '0');
  return Array.from({ length: count }, (_, i) => `${year}-${mm}-${String(i + 1).padStart(2, '0')}`);
}

export function flowmeterQuantity(entry: FlowmeterDayEntry | undefined): number | null {
  if (!entry || entry.before === null || entry.after === null) return null;
  if (!Number.isFinite(entry.before) || !Number.isFinite(entry.after)) return null;
  return entry.after - entry.before;
}

export interface RegionIndicators {
  total: number;
  dailyAverage: number;
  maxDay: { date: string; quantity: number } | null;
  filledDays: number;
  completionPercent: number;
  lastReading: { date: string; value: number } | null;
  negativeDays: number;
}

export function computeRegionIndicators(
  entries: Record<string, FlowmeterDayEntry> | undefined,
  dates: string[]
): RegionIndicators {
  let total = 0;
  let filledDays = 0;
  let negativeDays = 0;
  let maxDay: RegionIndicators['maxDay'] = null;
  let lastReading: RegionIndicators['lastReading'] = null;
  for (const date of dates) {
    const entry = entries?.[date];
    const qty = flowmeterQuantity(entry);
    if (qty !== null) {
      filledDays += 1;
      total += qty;
      if (qty < 0) negativeDays += 1;
      if (!maxDay || qty > maxDay.quantity) maxDay = { date, quantity: qty };
    }
    if (entry && entry.after !== null && Number.isFinite(entry.after)) {
      lastReading = { date, value: entry.after };
    }
  }
  return {
    total,
    dailyAverage: filledDays > 0 ? total / filledDays : 0,
    maxDay,
    filledDays,
    completionPercent: dates.length > 0 ? Math.round((filledDays / dates.length) * 100) : 0,
    lastReading,
    negativeDays,
  };
}

/** لا يمكن حذف آخر لوحة؛ حذف لوحة البلاغات يتطلب وجود قالب آخر على الأقل. */
export function canDeleteBoard(boardIds: string[], targetId: string): boolean {
  return boardIds.length > 1 && boardIds.includes(targetId);
}

export function canHideReportsBoard(appliedTemplateCount: number): boolean {
  return canDeleteBoard(
    ['workspace', ...Array.from({ length: appliedTemplateCount }, (_, i) => `tpl_${i}`)],
    'workspace'
  );
}

export const FLOWMETER_MONTHLY_BUILTIN_TEMPLATE: PublicSharedTemplate = {
  id: FLOWMETER_MONTHLY_TEMPLATE_ID,
  kind: 'flowmeter_monthly',
  name: FLOWMETER_MONTHLY_TEMPLATE_NAME,
  description:
    'قالب اختياري لقراءة الفلوميتر والكمية لشهر كامل: قبل/بعد/الكمية لكل يوم و37 منطقة، صورة قراءة لكل منطقة، مؤشرات لكل منطقة، وتصدير Excel بصيغ حية.',
  category: 'pumping',
  programName: FLOWMETER_MONTHLY_TEMPLATE_NAME,
  columnTitles: { 'الموقع': 'اسم المدينة/ قرية', 'تاريخ العملية': 'التاريخ' },
  customColumns: [
    { id: 'flowmeter_reading_before', name: 'قبل', type: 'number' },
    { id: 'flowmeter_reading', name: 'بعد', type: 'number' },
    { id: 'flowmeter_quantity', name: 'الكمية', type: 'number' },
    { id: 'flowmeter_photo', name: 'صورة القراءة', type: 'image' },
  ],
  hiddenColumns: [
    'المقاول', 'نوع البلاغ', 'وقت بدء العملية', 'وقت الاستلام بالواتساب',
    'تاريخ الإسناد', 'وقت إسناد العملية', 'مشكلة البلاغ', 'التسجيل&للاسناد',
    'مشكلة الإسناد', 'صورة قبل', 'صورة بعد',
  ],
  excelStyle: {
    presetId: 'summary_totals',
    headerColor: '#1E3A5F',
    freezeHeader: true,
    autoColumnWidth: true,
    includeSummaryRow: true,
  },
  createdByName: 'إدارة نظام المتابعة',
  createdAt: '2026-01-01T00:00:00.000Z',
  updatedAt: '2026-12-16T00:00:00.000Z',
  isActive: true,
  trialsCount: 0,
};

export function isFlowmeterMonthlyTemplate(tpl: {
  id?: string;
  kind?: string;
  name?: string;
}): boolean {
  return tpl.kind === 'flowmeter_monthly' || tpl.id === FLOWMETER_MONTHLY_TEMPLATE_ID;
}

// ---------- تصميم قالب بالكود (تعريف JSON آمن، بلا تنفيذ JavaScript) ----------

const CODE_COLUMN_TYPES = new Set(['text', 'number', 'date', 'time', 'image']);
const CODE_INDICATORS = new Set(['sum', 'average', 'max', 'min', 'count', 'completion']);
const DISALLOWED_KEYS = new Set(['__proto__', 'constructor', 'prototype']);

function cleanText(raw: unknown, max: number): string {
  return typeof raw === 'string' ? raw.replace(/[\u0000-\u001f\u007f]/g, '').trim().slice(0, max) : '';
}

export interface CodeTemplateValidation {
  ok: boolean;
  definition?: CodeTemplateDefinition;
  errors: string[];
}

export function validateCodeTemplateDefinition(raw: unknown): CodeTemplateValidation {
  const errors: string[] = [];
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    return { ok: false, errors: ['التعريف يجب أن يكون كائن JSON { ... }.'] };
  }
  const obj = raw as Record<string, unknown>;
  for (const key of Object.keys(obj)) {
    if (DISALLOWED_KEYS.has(key)) errors.push(`المفتاح "${key}" غير مسموح.`);
  }
  const name = cleanText(obj.name, 90);
  if (!name) errors.push('الحقل "name" (اسم القالب) مطلوب.');
  const description = cleanText(obj.description, 300);

  const columns: CodeTemplateDefinition['columns'] = [];
  if (!Array.isArray(obj.columns) || obj.columns.length === 0) {
    errors.push('الحقل "columns" يجب أن يكون مصفوفة فيها عمود واحد على الأقل.');
  } else if (obj.columns.length > 30) {
    errors.push('الحد الأقصى 30 عموداً.');
  } else {
    const seen = new Set<string>();
    obj.columns.forEach((item, idx) => {
      if (!item || typeof item !== 'object' || Array.isArray(item)) {
        errors.push(`العمود رقم ${idx + 1} ليس كائناً.`);
        return;
      }
      const col = item as Record<string, unknown>;
      const colName = cleanText(col.name, 60);
      const type = typeof col.type === 'string' ? col.type : 'text';
      if (!colName) errors.push(`العمود رقم ${idx + 1} بلا اسم.`);
      else if (seen.has(colName)) errors.push(`اسم العمود "${colName}" مكرر.`);
      else seen.add(colName);
      if (!CODE_COLUMN_TYPES.has(type)) {
        errors.push(`نوع العمود "${colName || idx + 1}" غير مدعوم: ${type} (المسموح: text, number, date, time, image).`);
      }
      if (colName && CODE_COLUMN_TYPES.has(type)) {
        columns.push({
          id: cleanText(col.id, 60) || `col_${idx + 1}`,
          name: colName,
          type: type as CodeTemplateDefinition['columns'][number]['type'],
          required: col.required === true,
        });
      }
    });
  }

  const rows: string[] = [];
  if (obj.rows !== undefined) {
    if (!Array.isArray(obj.rows)) errors.push('الحقل "rows" يجب أن يكون مصفوفة أسماء صفوف/مناطق.');
    else if (obj.rows.length > 200) errors.push('الحد الأقصى 200 صف.');
    else {
      for (const r of obj.rows) {
        const label = cleanText(r, 90);
        if (label && !rows.includes(label)) rows.push(label);
      }
    }
  }

  const indicators: CodeTemplateDefinition['indicators'] = [];
  if (obj.indicators !== undefined) {
    if (!Array.isArray(obj.indicators)) errors.push('الحقل "indicators" يجب أن يكون مصفوفة.');
    else {
      for (const item of obj.indicators.slice(0, 12)) {
        if (!item || typeof item !== 'object' || Array.isArray(item)) {
          errors.push('كل مؤشر يجب أن يكون كائناً { column, kind, label? }.');
          continue;
        }
        const ind = item as Record<string, unknown>;
        const column = cleanText(ind.column, 60);
        const kind = typeof ind.kind === 'string' ? ind.kind : '';
        if (!columns.some((c) => c.name === column || c.id === column)) {
          errors.push(`المؤشر يشير إلى عمود غير موجود: "${column}".`);
          continue;
        }
        if (!CODE_INDICATORS.has(kind)) {
          errors.push(`نوع المؤشر غير مدعوم: ${kind} (المسموح: sum, average, max, min, count, completion).`);
          continue;
        }
        indicators.push({
          column,
          kind: kind as CodeTemplateDefinition['indicators'][number]['kind'],
          label: cleanText(ind.label, 60) || undefined,
        });
      }
    }
  }

  // Full-page layout: indicators + charts + tables + text in one page.
  let page: CodeTemplateDefinition['page'];
  if (obj.page !== undefined) {
    if (!obj.page || typeof obj.page !== 'object' || Array.isArray(obj.page)) {
      errors.push('الحقل "page" يجب أن يكون كائناً { title?, theme?, sections: [...] }.');
    } else {
      const pg = obj.page as Record<string, unknown>;
      const theme = pg.theme === undefined ? 'navy' : pg.theme;
      const density = pg.density === undefined ? 'comfortable' : pg.density;
      if (!['navy', 'emerald', 'violet', 'slate'].includes(String(theme))) {
        errors.push('قيمة "page.theme" غير مدعومة (navy, emerald, violet, slate).');
      }
      if (!['comfortable', 'compact'].includes(String(density))) {
        errors.push('قيمة "page.density" غير مدعومة (comfortable, compact).');
      }
      const sections: NonNullable<CodeTemplateDefinition['page']>['sections'] = [];
      if (!Array.isArray(pg.sections) || pg.sections.length === 0) {
        errors.push('الحقل "page.sections" يجب أن يحتوي قسماً واحداً على الأقل.');
      } else if (pg.sections.length > 12) {
        errors.push('الحد الأقصى 12 قسماً في الصفحة.');
      } else {
        const seenIds = new Set<string>();
        pg.sections.forEach((item, idx) => {
          if (!item || typeof item !== 'object' || Array.isArray(item)) {
            errors.push(`قسم الصفحة رقم ${idx + 1} ليس كائناً.`);
            return;
          }
          const sec = item as Record<string, unknown>;
          const id = cleanText(sec.id, 40);
          const type = sec.type;
          if (!id) errors.push(`قسم الصفحة رقم ${idx + 1} بلا "id".`);
          else if (seenIds.has(id)) errors.push(`معرّف قسم الصفحة "${id}" مكرر.`);
          else seenIds.add(id);
          if (!['indicators', 'chart', 'table', 'text'].includes(String(type))) {
            errors.push(`نوع قسم الصفحة "${id || idx + 1}" غير مدعوم (indicators, chart, table, text).`);
            return;
          }
          if (sec.span !== undefined && sec.span !== 1 && sec.span !== 2) {
            errors.push(`قيمة "span" في قسم "${id}" يجب أن تكون 1 أو 2.`);
            return;
          }
          let chart: { kind: 'bar' | 'line' | 'pie'; column: string; label?: string } | undefined;
          if (type === 'chart') {
            const ch = sec.chart as Record<string, unknown> | undefined;
            const column = cleanText(ch?.column, 60);
            const kind = ch?.kind;
            const col = columns.find((c) => c.name === column || c.id === column);
            if (!col) { errors.push(`رسم قسم "${id}" يشير إلى عمود غير موجود: "${column}".`); return; }
            if (col.type !== 'number') { errors.push(`رسم قسم "${id}" يحتاج عموداً رقمياً، و"${column}" ليس رقمياً.`); return; }
            if (!['bar', 'line', 'pie'].includes(String(kind))) {
              errors.push(`نوع رسم قسم "${id}" غير مدعوم (bar, line, pie).`);
              return;
            }
            chart = { kind: kind as 'bar' | 'line' | 'pie', column, label: cleanText(ch?.label, 60) || undefined };
          }
          if (type === 'text' && !cleanText(sec.text, 500)) {
            errors.push(`قسم النص "${id}" يحتاج حقل "text".`);
            return;
          }
          if (id) {
            sections.push({
              id,
              type: type as 'indicators' | 'chart' | 'table' | 'text',
              title: cleanText(sec.title, 80) || undefined,
              span: sec.span === 2 ? 2 : 1,
              text: type === 'text' ? cleanText(sec.text, 500) : undefined,
              ...(chart ? { chart } : {}),
            });
          }
        });
      }
      if (sections.length > 0) {
        page = {
          title: cleanText(pg.title, 90) || undefined,
          subtitle: cleanText(pg.subtitle, 200) || undefined,
          theme: theme as 'navy' | 'emerald' | 'violet' | 'slate',
          density: density as 'comfortable' | 'compact',
          sections,
        };
      }
    }
  }

  if (errors.length > 0) return { ok: false, errors };
  return {
    ok: true,
    errors: [],
    definition: { name, description, columns, rows, indicators, ...(page ? { page } : {}) },
  };
}

export function parseCodeTemplateDefinition(text: string): CodeTemplateValidation {
  const trimmed = (text || '').trim();
  if (!trimmed) return { ok: false, errors: ['الصق تعريف القالب بصيغة JSON أولاً.'] };
  if (trimmed.length > 60_000) return { ok: false, errors: ['التعريف طويل جداً (الحد 60 ألف حرف).'] };
  let parsed: unknown;
  try {
    parsed = JSON.parse(trimmed);
  } catch (e) {
    return { ok: false, errors: [`JSON غير صالح: ${e instanceof Error ? e.message : 'خطأ في الصياغة'}`] };
  }
  return validateCodeTemplateDefinition(parsed);
}

export const CODE_TEMPLATE_EXAMPLE = JSON.stringify(
  {
    name: 'متابعة مناسيب الخزانات',
    description: 'قالب مصمم بالكود لمتابعة منسوب كل خزان',
    columns: [
      { id: 'level', name: 'المنسوب', type: 'number', required: true },
      { id: 'photo', name: 'صورة القراءة', type: 'image' },
      { id: 'notes', name: 'ملاحظات', type: 'text' },
    ],
    rows: ['خزان الغزالة', 'خزان الروضة', 'خزان السليمي'],
    indicators: [
      { column: 'المنسوب', kind: 'average', label: 'متوسط المنسوب' },
      { column: 'المنسوب', kind: 'max', label: 'أعلى منسوب' },
      { column: 'المنسوب', kind: 'completion', label: 'نسبة الاكتمال' },
    ],
    page: {
      title: 'لوحة مناسيب الخزانات',
      subtitle: 'مؤشرات ورسم وجدول في صفحة واحدة يبنيها الكود',
      theme: 'navy',
      density: 'comfortable',
      sections: [
        { id: 'kpis', type: 'indicators', title: 'المؤشرات', span: 2 },
        { id: 'chart', type: 'chart', title: 'المنسوب حسب الخزان', span: 2, chart: { kind: 'bar', column: 'المنسوب', label: 'المنسوب' } },
        { id: 'note', type: 'text', title: 'ملحوظة', span: 2, text: 'عبّئ المنسوب لكل خزان وستتحدث المؤشرات والرسم فوراً.' },
        { id: 'data', type: 'table', title: 'بيانات الخزانات', span: 2 },
      ],
    },
  },
  null,
  2
);

export function computeCodeIndicator(
  values: Array<number | null>,
  kind: CodeTemplateDefinition['indicators'][number]['kind'],
  totalRows: number
): number {
  const nums = values.filter((v): v is number => v !== null && Number.isFinite(v));
  switch (kind) {
    case 'sum': return nums.reduce((a, b) => a + b, 0);
    case 'average': return nums.length ? nums.reduce((a, b) => a + b, 0) / nums.length : 0;
    case 'max': return nums.length ? Math.max(...nums) : 0;
    case 'min': return nums.length ? Math.min(...nums) : 0;
    case 'count': return nums.length;
    case 'completion': return totalRows > 0 ? Math.round((nums.length / totalRows) * 100) : 0;
    default: return 0;
  }
}

// ---------- نموذج تسجيل قراءة (مشابه لنموذج البلاغات) ----------

export interface FlowmeterReadingFormInput {
  region: string;
  date: string;
  before: string;
  after: string;
}

export interface FlowmeterReadingRecord {
  region: string;
  date: string;
  before: number | null;
  after: number | null;
  quantity: number | null;
  updatedAt?: number;
}

export function validateFlowmeterReadingForm(
  input: FlowmeterReadingFormInput,
  regions: readonly FlowmeterRegion[] = FLOWMETER_MONTHLY_REGIONS
): string[] {
  const errors: string[] = [];
  if (!input.region.trim()) errors.push('اختر المنطقة/المدينة.');
  else if (!regions.some((r) => r.name === input.region)) errors.push('المنطقة المختارة غير موجودة في قائمة المناطق.');
  if (!/^\d{4}-\d{2}-\d{2}$/.test(input.date)) {
    errors.push('أدخل تاريخ القراءة.');
  } else {
    const [y, m, d] = input.date.split('-').map(Number);
    if (m < 1 || m > 12 || d < 1 || d > daysInMonth(y, m)) errors.push('تاريخ القراءة غير صالح.');
  }
  for (const [label, raw] of [['قراءة قبل', input.before], ['قراءة بعد', input.after]] as const) {
    if (raw.trim() === '') errors.push(`أدخل ${label}.`);
    else if (!Number.isFinite(Number(raw))) errors.push(`${label} يجب أن تكون رقماً.`);
    else if (Number(raw) < 0) errors.push(`${label} لا يمكن أن تكون سالبة.`);
  }
  return errors;
}

/** Translate messages owned by the flowmeter template service; data labels/names remain untouched. */
export function translateFlowmeterTemplateMessage(
  message: string,
  language: SupportedLanguage,
): string {
  if (language === 'ar') return message;
  const exact: Record<string, string> = {
    'اختر المنطقة/المدينة.': 'Select a location/city.',
    'المنطقة المختارة غير موجودة في قائمة المناطق.': 'The selected location is not in the location list.',
    'أدخل تاريخ القراءة.': 'Enter the reading date.',
    'تاريخ القراءة غير صالح.': 'The reading date is invalid.',
    'اختر تعديلاً واحداً على الأقل (قبل أو بعد أو الكمية).': 'Choose at least one change (Before, After, or Quantity).',
    'لا توجد قراءات محددة موجودة للتعديل.': 'No selected readings are available to edit.',
    'لا توجد أماكن محددة موجودة في القالب لحذفها.': 'No selected locations in the template can be deleted.',
    'لا يمكن حذف كل الأماكن؛ يجب أن يبقى مكان واحد على الأقل في القالب.': 'All locations cannot be deleted; at least one must remain in the template.',
    'لا توجد أماكن محددة موجودة في القالب.': 'No selected locations exist in the template.',
    'اكتب اسم مجموعة الفلوميتر المشترك أولاً.': 'Enter the shared flowmeter group name first.',
    'الملف ليس صورة.': 'The selected file is not an image.',
    'تعذر معالجة الصورة.': 'Could not process the image.',
    'الصورة كبيرة جداً حتى بعد الضغط؛ اختر صورة أصغر.': 'The image is still too large after compression. Choose a smaller image.',
    'تعذر حفظ الصورة.': 'Could not save the image.',
    'اختر أو اكتب اسم مجموعة الفلوميتر المشترك لهذا المكان.': 'Choose or enter the shared flowmeter group for this location.',
  };
  if (exact[message]) return exact[message];

  let match = message.match(/^أدخل (قراءة قبل|قراءة بعد)\.$/);
  if (match) return `Enter the ${match[1] === 'قراءة قبل' ? 'Before' : 'After'} reading.`;
  match = message.match(/^(قراءة قبل|قراءة بعد) يجب أن تكون رقماً\.$/);
  if (match) return `The ${match[1] === 'قراءة قبل' ? 'Before' : 'After'} reading must be a number.`;
  match = message.match(/^(قراءة قبل|قراءة بعد) لا يمكن أن تكون سالبة\.$/);
  if (match) return `The ${match[1] === 'قراءة قبل' ? 'Before' : 'After'} reading cannot be negative.`;
  match = message.match(/^أدخل اسم المكان \(المنطقة أو المدينة\)\.$/);
  if (match) return 'Enter a location name (region or city).';
  match = message.match(/^الحد الأقصى (\d+) مكاناً في القالب\.$/);
  if (match) return `The template limit is ${match[1]} locations.`;
  match = message.match(/^المكان «(.+)» موجود بالفعل في القالب\.$/);
  if (match) return `“${match[1]}” is already in the template.`;
  match = message.match(/^قيمة «(قبل|بعد|الكمية)» يجب أن تكون رقماً\.$/);
  if (match) return `The ${match[1] === 'قبل' ? 'Before' : match[1] === 'بعد' ? 'After' : 'Quantity'} value must be a number.`;
  match = message.match(/^قيمة «(قبل|بعد|الكمية)» لا يمكن أن تكون سالبة\.$/);
  if (match) return `The ${match[1] === 'قبل' ? 'Before' : match[1] === 'بعد' ? 'After' : 'Quantity'} value cannot be negative.`;
  match = message.match(/^قراءة «(.+)» بتاريخ (\d{4}-\d{2}-\d{2}) بلا «قبل» فلا يمكن ضبط كميتها\.$/);
  if (match) return `Reading for “${match[1]}” on ${match[2]} has no Before value, so its quantity cannot be set.`;
  match = message.match(/^قراءة «(.+)» بتاريخ (\d{4}-\d{2}-\d{2}) بلا «بعد» فلا يمكن زيادة كميتها أو إنقاصها\.$/);
  if (match) return `Reading for “${match[1]}” on ${match[2]} has no After value, so its quantity cannot be increased or decreased.`;
  match = message.match(/^تعديل «(.+)» بتاريخ (\d{4}-\d{2}-\d{2}) يجعل القراءة سالبة\.$/);
  if (match) return `Editing “${match[1]}” on ${match[2]} would make the reading negative.`;
  return message;
}

export function upsertFlowmeterReading(
  data: FlowmeterMonthData,
  region: string,
  date: string,
  entry: FlowmeterDayEntry
): { data: FlowmeterMonthData; replaced: boolean } {
  const existing = data[region]?.[date];
  const replaced = !!existing && (existing.before !== null || existing.after !== null);
  return {
    replaced,
    data: {
      ...data,
      [region]: { ...(data[region] || {}), [date]: { before: entry.before, after: entry.after, updatedAt: entry.updatedAt ?? Date.now() } },
    },
  };
}

export function deleteFlowmeterReading(
  data: FlowmeterMonthData,
  region: string,
  date: string
): FlowmeterMonthData {
  if (!data[region]?.[date]) return data;
  const regionData = { ...data[region] };
  delete regionData[date];
  return { ...data, [region]: regionData };
}

/** مفتاح قراءة واحدة في قائمة القراءات (منطقة + تاريخ) للتحديد المتعدد. */
export function flowmeterReadingKey(region: string, date: string): string {
  return `${region}|${date}`;
}

export interface FlowmeterReadingTarget {
  region: string;
  date: string;
}

/**
 * حذف جماعي لقراءات محددة في شهر واحد. لا يمسّ صور المناطق ولا أي قراءة
 * غير محددة، ويعيد عدد المحذوف فعلياً (المفاتيح غير الموجودة تُتخطى).
 */
export function deleteFlowmeterReadings(
  data: FlowmeterMonthData,
  targets: readonly FlowmeterReadingTarget[]
): { data: FlowmeterMonthData; deleted: number } {
  let next = data;
  let deleted = 0;
  const seen = new Set<string>();
  for (const t of targets) {
    const key = flowmeterReadingKey(t.region, t.date);
    if (seen.has(key)) continue;
    seen.add(key);
    if (!next[t.region]?.[t.date]) continue;
    next = deleteFlowmeterReading(next, t.region, t.date);
    deleted += 1;
  }
  return { data: next, deleted };
}

export type FlowmeterBulkFieldEdit =
  | { mode: 'keep' }
  | { mode: 'set'; value: number }
  | { mode: 'delta'; value: number };

export interface FlowmeterBulkEditPatch {
  before?: FlowmeterBulkFieldEdit;
  after?: FlowmeterBulkFieldEdit;
  /**
   * تعيين الكمية لكل المحدد: يُضبط «بعد» = «قبل» + الكمية.
   * يُطبَّق بعد تعديل قبل/بعد، ويتطلب «قبل» موجوداً.
   */
  quantity?: { mode: 'set'; value: number } | { mode: 'delta'; value: number };
}

export interface FlowmeterBulkEditResult {
  data: FlowmeterMonthData;
  updated: number;
  /** أخطاء عربية؛ عند وجودها لا يُطبَّق أي تعديل (الكل أو لا شيء). */
  errors: string[];
}

function applyBulkField(
  current: number | null,
  edit: FlowmeterBulkFieldEdit | undefined
): number | null {
  if (!edit || edit.mode === 'keep') return current;
  if (edit.mode === 'set') return edit.value;
  return current === null ? null : current + edit.value;
}

/**
 * تعديل جماعي لقراءات محددة: تعيين/زيادة/نقصان «قبل» و«بعد» و/أو تعيين
 * الكمية. التحقق كامل قبل التطبيق: أي قيمة غير رقمية أو نتيجة سالبة أو
 * كمية بلا «قبل» توقف العملية كلها دون تغيير أي قراءة.
 */
export function bulkEditFlowmeterReadings(
  data: FlowmeterMonthData,
  targets: readonly FlowmeterReadingTarget[],
  patch: FlowmeterBulkEditPatch,
  now: number = Date.now()
): FlowmeterBulkEditResult {
  const errors: string[] = [];
  const edits: Array<[string, FlowmeterBulkFieldEdit | { mode: string; value: number } | undefined]> = [
    ['قبل', patch.before],
    ['بعد', patch.after],
    ['الكمية', patch.quantity],
  ];
  let hasEdit = false;
  for (const [label, edit] of edits) {
    if (!edit || edit.mode === 'keep') continue;
    hasEdit = true;
    const value = (edit as { value?: number }).value;
    if (typeof value !== 'number' || !Number.isFinite(value)) {
      errors.push(`قيمة «${label}» يجب أن تكون رقماً.`);
    } else if (edit.mode === 'set' && label !== 'الكمية' && value < 0) {
      errors.push(`قيمة «${label}» لا يمكن أن تكون سالبة.`);
    }
  }
  if (!hasEdit) errors.push('اختر تعديلاً واحداً على الأقل (قبل أو بعد أو الكمية).');

  const seen = new Set<string>();
  const existing: FlowmeterReadingTarget[] = [];
  for (const t of targets) {
    const key = flowmeterReadingKey(t.region, t.date);
    if (seen.has(key)) continue;
    seen.add(key);
    if (data[t.region]?.[t.date]) existing.push(t);
  }
  if (existing.length === 0) errors.push('لا توجد قراءات محددة موجودة للتعديل.');
  if (errors.length > 0) return { data, updated: 0, errors };

  const planned: Array<{ region: string; date: string; entry: FlowmeterDayEntry }> = [];
  for (const t of existing) {
    const entry = data[t.region][t.date];
    let before = applyBulkField(entry.before, patch.before);
    let after = applyBulkField(entry.after, patch.after);
    if (patch.quantity) {
      if (before === null) {
        errors.push(`قراءة «${t.region}» بتاريخ ${t.date} بلا «قبل» فلا يمكن ضبط كميتها.`);
        continue;
      }
      const currentQty = after === null ? null : after - before;
      const qty =
        patch.quantity.mode === 'set'
          ? patch.quantity.value
          : currentQty === null
            ? null
            : currentQty + patch.quantity.value;
      if (qty === null) {
        errors.push(`قراءة «${t.region}» بتاريخ ${t.date} بلا «بعد» فلا يمكن زيادة كميتها أو إنقاصها.`);
        continue;
      }
      after = before + qty;
    }
    if ((before !== null && before < 0) || (after !== null && after < 0)) {
      errors.push(`تعديل «${t.region}» بتاريخ ${t.date} يجعل القراءة سالبة.`);
      continue;
    }
    planned.push({ region: t.region, date: t.date, entry: { before, after, updatedAt: now } });
  }
  if (errors.length > 0) return { data, updated: 0, errors };

  let next = data;
  for (const p of planned) {
    next = {
      ...next,
      [p.region]: { ...(next[p.region] || {}), [p.date]: p.entry },
    };
  }
  return { data: next, updated: planned.length, errors: [] };
}

export function listFlowmeterReadings(data: FlowmeterMonthData): FlowmeterReadingRecord[] {
  const records: FlowmeterReadingRecord[] = [];
  for (const [region, byDate] of Object.entries(data)) {
    for (const [date, entry] of Object.entries(byDate || {})) {
      if (entry && (entry.before !== null || entry.after !== null)) {
        records.push({ region, date, before: entry.before, after: entry.after, quantity: flowmeterQuantity(entry), updatedAt: entry.updatedAt });
      }
    }
  }
  return records.sort((a, b) => (b.updatedAt ?? 0) - (a.updatedAt ?? 0) || b.date.localeCompare(a.date) || a.region.localeCompare(b.region, 'ar'));
}

export interface FlowmeterTemplateReportLike {
  location?: string;
  operationDate?: string;
  customValues?: Record<string, string>;
}

/**
 * Merge readings registered server-side (e.g. supervisor WhatsApp command,
 * stored as template reports under this template id and delivered by
 * workspace sync) into the monthly grid. Only empty cells are filled —
 * a manual entry in the program is never overwritten by a synced record.
 */
export function mergeFlowmeterTemplateReports(
  dataByMonth: Record<string, FlowmeterMonthData>,
  records: FlowmeterTemplateReportLike[],
  regions: readonly FlowmeterRegion[] = FLOWMETER_MONTHLY_REGIONS
): { data: Record<string, FlowmeterMonthData>; merged: number } {
  let merged = 0;
  const next: Record<string, FlowmeterMonthData> = { ...dataByMonth };
  for (const record of records) {
    const region = (record.location || '').trim();
    const date = String(record.operationDate || '').slice(0, 10);
    if (!region || !/^\d{4}-\d{2}-\d{2}$/.test(date)) continue;
    if (!regions.some((r) => r.name === region)) continue;
    const beforeRaw = record.customValues?.flowmeter_reading_before;
    const afterRaw = record.customValues?.flowmeter_reading;
    const before = beforeRaw === undefined || beforeRaw === '' ? null : Number(beforeRaw);
    const after = afterRaw === undefined || afterRaw === '' ? null : Number(afterRaw);
    if (before === null && after === null) continue;
    if ((before !== null && !Number.isFinite(before)) || (after !== null && !Number.isFinite(after))) continue;
    const monthKey = date.slice(0, 7);
    const monthData = { ...(next[monthKey] || {}) };
    const regionData = { ...(monthData[region] || {}) };
    const existing = regionData[date];
    if (existing && (existing.before !== null || existing.after !== null)) continue;
    regionData[date] = { before, after, updatedAt: Date.now() };
    monthData[region] = regionData;
    next[monthKey] = monthData;
    merged += 1;
  }
  return { data: next, merged };
}
