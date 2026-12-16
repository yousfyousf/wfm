import type { CodeTemplateDefinition, PublicSharedTemplate } from './templatesClient';

export const FLOWMETER_MONTHLY_TEMPLATE_ID = 'builtin_flowmeter_monthly_quantities';
export const FLOWMETER_MONTHLY_TEMPLATE_NAME = 'قراءة الفلوميتر + الكمية';

export interface FlowmeterRegion {
  city: string;
  name: string;
}

/** الأسماء الدقيقة كما في ملف Excel المرجعي (37 منطقة)، بترتيب الصفوف نفسه. */
export const FLOWMETER_MONTHLY_REGIONS: readonly FlowmeterRegion[] = [
  { city: 'Northern Striped al-ghazalat', name: 'الغزالة المخطط الشمالي' },
  { city: 'al-ghazalat Development Housing', name: 'الغزالة الإسكان' },
  { city: 'Western striped al-ghazalat', name: 'الغزالة المخطط الغربي والشرقي والعوده' },
  { city: 'al-ghazalat old', name: 'الغزاله القديمة' },
  { city: 'al-ghazalat Mahash', name: 'الغزالة المهاش' },
  { city: 'qusir ghuder', name: 'القصير غضور' },
  { city: 'al-ghazalat fs', name: 'الغزالة FS' },
  { city: 'Bzakha FS', name: 'بزاخة FS' },
  { city: 'DARH', name: 'الدارة FS' },
  { city: 'qaaia FS', name: 'القاعية FS' },
  { city: 'rodah FS', name: 'الروضة FS' },
  { city: 'al-wsaita (ground Rodah)', name: 'الوسيطاء الحفن 1' },
  { city: '', name: 'الوسيطاء الحفن 2' },
  { city: '', name: 'الوسيطاء دوار الأمير' },
  { city: '', name: 'الوسيطاء حي الشايع' },
  { city: '', name: 'الوسيطاء المركز والقعقاع' },
  { city: '', name: 'الروضة الجديدة' },
  { city: 'High Rodah', name: 'الروضة القديمة' },
  { city: 'riea al-bakr', name: 'ريع البكر والجنفاء' },
  { city: 'al-sdaaia, badayie aleulya', name: 'الصداعيه , بدائع الصداعية ، الأبيض ، بدائع العليا' },
  { city: 'al-moatarda', name: 'المعترضة' },
  { city: 'al-howedy', name: 'الهويدى المنخفضة' },
  { city: '', name: 'الهويدى المرتفعة' },
  { city: 'al-ashwzia', name: 'ارينبه المنخفضة' },
  { city: '', name: 'ارينبه المرتفعة' },
  { city: 'arinbah', name: 'العوشزيه المنخفضة' },
  { city: '', name: 'العوشزيه المرتفعة' },
  { city: 'mostgda', name: 'المستجده' },
  { city: "AL Qa'iyah", name: 'القاعية' },
  { city: 'uqla bin jibrin', name: 'عقلة بن جبرين' },
  { city: 'al-durbh', name: 'الضربه' },
  { city: 'al-Oash', name: 'العش' },
  { city: 'Alsahwah', name: 'الصهوه' },
  { city: 'SULAYMI', name: 'السليمي القديمه' },
  { city: '', name: 'المخطط الجديد' },
  { city: '', name: 'المخطط القديم' },
  { city: 'SULAYMI fs', name: 'السليمي FS' },
];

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

  if (errors.length > 0) return { ok: false, errors };
  return {
    ok: true,
    errors: [],
    definition: { name, description, columns, rows, indicators },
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
  records: FlowmeterTemplateReportLike[]
): { data: Record<string, FlowmeterMonthData>; merged: number } {
  let merged = 0;
  const next: Record<string, FlowmeterMonthData> = { ...dataByMonth };
  for (const record of records) {
    const region = (record.location || '').trim();
    const date = String(record.operationDate || '').slice(0, 10);
    if (!region || !/^\d{4}-\d{2}-\d{2}$/.test(date)) continue;
    if (!FLOWMETER_MONTHLY_REGIONS.some((r) => r.name === region)) continue;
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
