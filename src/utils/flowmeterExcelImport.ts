import { loadExcelJS } from './exceljsLazy';
import type { SupportedLanguage } from './i18n';
import {
  FLOWMETER_MONTHLY_REGIONS,
  daysInMonth,
  flowmeterQuantity,
  type FlowmeterDayEntry,
  type FlowmeterMonthData,
  type FlowmeterRegion,
} from './flowmeterMonthlyTemplate';

/**
 * الاستيراد الذكي لقراءات الفلوميتر من Excel.
 *
 * يتعرّف على البنية بمرونة (لا بمواضع ثابتة): يبحث عن صف «قبل/بعد/الكمية»
 * وصف التواريخ فوقه وأعمدة CITY/اسم المدينة، ويطابق المناطق بالاسم العربي
 * أو الإنجليزي مع تطبيع المسافات والهمزات وحالة الأحرف، ويقرأ القيم
 * المخزنة (cached) من خلايا الصيغ والروابط الخارجية. عمودا الكمية وTOTAL
 * وأعمدة المؤشرات وصورة القراءة تُتجاهل، والكمية تُحسب دائماً من قبل/بعد.
 */

export type FlowmeterImportMode = 'merge' | 'replace';

export interface FlowmeterImportPreview {
  sheetName: string;
  year: number;
  month: number;
  monthKey: string;
  data: FlowmeterMonthData;
  matchedRegions: string[];
  unmatchedRegions: string[];
  /** قراءات كاملة (قبل وبعد معاً) */
  readingsCount: number;
  /** قراءات ناقصة (قبل فقط أو بعد فقط) */
  partialCount: number;
  negativeCount: number;
  daysCount: number;
  totalQuantity: number;
  warnings: string[];
}

export type FlowmeterImportResult =
  | { ok: true; preview: FlowmeterImportPreview }
  | { ok: false; error: string };

/** Translate parser-owned messages for presentation; parsed data is unchanged. */
export function translateFlowmeterImportMessage(message: string, language: SupportedLanguage): string {
  if (language === 'ar') return message;
  const exact: Record<string, string> = {
    'الملف فارغ أو الورقة لا تحتوي على بيانات.': 'The file is empty or the worksheet contains no data.',
    'لم أتعرف على بنية ملف القراءات: لا يوجد صف فيه أعمدة «قبل / بعد» لكل يوم. تأكد أن الملف من نفس نوع ملف قراءة الفلوميتر + الكمية.': 'Could not identify the readings layout: no row contains before/after columns for each day. Use a compatible flowmeter readings workbook.',
    'وجدت أعمدة «قبل» دون أعمدة «بعد» مقابلة؛ بنية الملف غير مفهومة.': 'Before columns were found without matching after columns; the workbook layout is not recognized.',
    'لم أجد تواريخ الأيام فوق أعمدة قبل/بعد، فلا يمكن تحديد شهر القراءات. تأكد أن صف التواريخ موجود كما في الملف المرجعي.': 'No dates were found above the before/after columns, so the readings month cannot be determined. Check that the date row is present.',
    'تواريخ الأيام غير قابلة للقراءة؛ لا يمكن تحديد شهر القراءات.': 'The day dates could not be read, so the readings month cannot be determined.',
    'لم أجد عمود اسم المدينة/المنطقة (CITY / اسم المدينة) في الملف.': 'Could not find the city/region name column (CITY / city name) in the workbook.',
    'المناطق موجودة لكن لا توجد أي قراءات قبل/بعد قابلة للقراءة في الملف (قد تكون الصيغ بلا قيم مخزنة).': 'Regions were found, but no readable before/after values were present (formulas may not have cached values).',
    'اختر ملف Excel بصيغة .xlsx من نفس نوع ملف قراءة الفلوميتر + الكمية.': 'Choose a compatible flowmeter readings Excel workbook in .xlsx format.',
    'تعذر قراءة الملف؛ جرّب رفعه مرة أخرى.': 'Could not read the file. Try uploading it again.',
    'هذا الملف بصيغة Excel القديمة (.xls) ولا يمكن قراءته مباشرة؛ افتحه في Excel واحفظه بصيغة .xlsx ثم ارفعه مرة أخرى.': 'This legacy Excel file (.xls) cannot be read directly. Open it in Excel, save it as .xlsx, and upload it again.',
    'الملف لا يحتوي على أي ورقة بيانات.': 'The workbook contains no worksheets.',
    'لم أتعرف على بنية ملف القراءات.': 'Could not identify the readings workbook layout.',
    'تعذر فتح ملف Excel؛ تأكد أنه ملف .xlsx سليم غير محمي بكلمة مرور.': 'Could not open the Excel workbook. Make sure it is a valid, unpassword-protected .xlsx file.',
  };
  if (exact[message]) return exact[message];
  let match = message.match(/^لم تطابق أي منطقة في الملف مناطق القالب الـ(\d+). تأكد أن أسماء المدن\/القرى كما في الملف المرجعي\.$/);
  if (match) return `None of the ${match[1]} workbook regions matched this template. Check that city and village names match the reference workbook.`;
  match = message.match(/^تم تجاهل (\d+) يوم من شهور أخرى؛ يُستورد شهر واحد في كل مرة \(([^)]+)\)\.$/);
  if (match) return `Skipped ${match[1]} day(s) from other months; only one month is imported at a time (${match[2]}).`;
  match = message.match(/^اليوم (.+) مكرر في الملف؛ اعتُمد آخر عمود له\.$/);
  if (match) return `Day ${match[1]} appears more than once; the last column was used.`;
  match = message.match(/^مناطق مكررة في الملف اعتُمد آخر صف لها: (.+)\.$/);
  if (match) return `Duplicate regions were found; the last row was used for: ${match[1]}.`;
  match = message.match(/^(\d+) قراءة ناقصة \(قبل فقط أو بعد فقط\) ستُستورد كما هي دون كمية حتى تُكملها\.$/);
  if (match) return `${match[1]} partial reading(s) (before or after only) will be imported without a quantity until completed.`;
  match = message.match(/^(\d+) قراءة سالبة \(بعد أقل من قبل\)؛ راجعها بعد الاستيراد\.$/);
  if (match) return `${match[1]} negative reading(s) (after is lower than before); review them after import.`;
  return message;
}

/** تطبيع نص للمطابقة: مسافات، همزات، ة/ه، ي/ى، تشكيل، علامات ترقيم، حالة الأحرف. */
export function normalizeFlowmeterText(raw: unknown): string {
  if (raw === null || raw === undefined) return '';
  return String(raw)
    .replace(/[ً-ٰٟـ]/g, '')
    .replace(/[إأآ]/g, 'ا')
    .replace(/ة/g, 'ه')
    .replace(/ى/g, 'ي')
    .replace(/ؤ/g, 'و')
    .replace(/ئ/g, 'ي')
    .toLowerCase()
    .replace(/[^a-z0-9؀-ۿ]+/g, ' ')
    .trim()
    .replace(/\s+/g, ' ');
}

function tokenSimilarity(a: string, b: string): number {
  const ta = new Set(a.split(' ').filter(Boolean));
  const tb = new Set(b.split(' ').filter(Boolean));
  if (ta.size === 0 || tb.size === 0) return 0;
  let common = 0;
  ta.forEach((t) => { if (tb.has(t)) common += 1; });
  return (2 * common) / (ta.size + tb.size);
}

/** مطابقة منطقة بالاسم العربي أو CITY الإنجليزي، مع مطابقة تقريبية محافظة عند الحاجة. */
export function matchFlowmeterRegion(
  nameRaw: unknown,
  cityRaw: unknown,
  regions: readonly FlowmeterRegion[] = FLOWMETER_MONTHLY_REGIONS
): FlowmeterRegion | null {
  const name = normalizeFlowmeterText(nameRaw);
  const city = normalizeFlowmeterText(cityRaw);
  if (!name && !city) return null;
  for (const region of regions) {
    if (name && normalizeFlowmeterText(region.name) === name) return region;
  }
  for (const region of regions) {
    if (city && region.city && normalizeFlowmeterText(region.city) === city) return region;
  }
  // مطابقة تقريبية: أفضل مرشح وحيد بتشابه عالٍ جداً حتى لا نخلط بين مناطق متقاربة
  let best: FlowmeterRegion | null = null;
  let bestScore = 0;
  let secondScore = 0;
  for (const region of regions) {
    const score = Math.max(
      name ? tokenSimilarity(name, normalizeFlowmeterText(region.name)) : 0,
      city && region.city ? tokenSimilarity(city, normalizeFlowmeterText(region.city)) : 0
    );
    if (score > bestScore) { secondScore = bestScore; bestScore = score; best = region; }
    else if (score > secondScore) secondScore = score;
  }
  if (best && bestScore >= 0.85 && bestScore > secondScore) return best;
  return null;
}

/** استخراج القيمة الفعلية من خلية ExcelJS (صيغة بقيمة مخزنة، نص منسق، رابط...). */
export function unwrapExcelCellValue(value: unknown): unknown {
  if (value === null || value === undefined) return null;
  if (value instanceof Date) return value;
  if (typeof value === 'object') {
    const obj = value as Record<string, unknown>;
    if ('result' in obj) return unwrapExcelCellValue(obj.result);
    if (Array.isArray(obj.richText)) {
      return obj.richText.map((part) => String((part as Record<string, unknown>)?.text ?? '')).join('');
    }
    if (typeof obj.text === 'string') return obj.text;
    if ('error' in obj) return null;
    return null;
  }
  return value;
}

const ARABIC_DIGITS = '٠١٢٣٤٥٦٧٨٩';
function toLatinDigits(text: string): string {
  return text.replace(/[٠-٩]/g, (d) => String(ARABIC_DIGITS.indexOf(d)));
}

export function parseFlowmeterNumber(raw: unknown): number | null {
  const value = unwrapExcelCellValue(raw);
  if (typeof value === 'number') return Number.isFinite(value) ? value : null;
  if (typeof value === 'string') {
    const cleaned = toLatinDigits(value).replace(/[,٬\s]/g, '').replace(/٫/g, '.');
    if (!cleaned || cleaned === '-' || cleaned === '—') return null;
    const num = Number(cleaned);
    return Number.isFinite(num) ? num : null;
  }
  return null;
}

/** تحويل خلية تاريخ (Date أو نص ISO أو dd/mm/yyyy أو رقم Excel التسلسلي) إلى yyyy-mm-dd. */
export function parseFlowmeterDateCell(raw: unknown): string | null {
  const value = unwrapExcelCellValue(raw);
  if (value instanceof Date && !Number.isNaN(value.getTime())) {
    // تواريخ ExcelJS تأتي UTC؛ نأخذ مكوّنات UTC حتى لا ينزاح اليوم بالمنطقة الزمنية
    const y = value.getUTCFullYear();
    const m = value.getUTCMonth() + 1;
    const d = value.getUTCDate();
    return `${y}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
  }
  if (typeof value === 'number' && value >= 20000 && value <= 80000) {
    // رقم Excel التسلسلي (أيام منذ 1899-12-30)
    const date = new Date(Date.UTC(1899, 11, 30) + Math.round(value) * 86_400_000);
    return parseFlowmeterDateCell(date);
  }
  if (typeof value === 'string') {
    const text = toLatinDigits(value).trim();
    let match = text.match(/^(\d{4})[-/](\d{1,2})[-/](\d{1,2})/);
    if (match) {
      const [, y, m, d] = match.map(Number);
      if (m >= 1 && m <= 12 && d >= 1 && d <= daysInMonth(y, m)) {
        return `${y}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
      }
      return null;
    }
    match = text.match(/^(\d{1,2})[-/](\d{1,2})[-/](\d{4})/);
    if (match) {
      const [, d, m, y] = match.map(Number);
      if (m >= 1 && m <= 12 && d >= 1 && d <= daysInMonth(y, m)) {
        return `${y}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
      }
    }
  }
  return null;
}

const BEFORE_LABELS = new Set(['قبل', 'before', 'قراءه قبل', 'القراءه قبل']);
const AFTER_LABELS = new Set(['بعد', 'after', 'قراءه بعد', 'القراءه بعد']);
const TOTAL_ROW_LABELS = new Set(['total', 'الاجمالي', 'اجمالي', 'المجموع', 'مجموع', 'الاجماليات']);

function cellText(grid: unknown[][], row: number, col: number): string {
  const value = unwrapExcelCellValue(grid[row]?.[col]);
  return value === null || value === undefined ? '' : String(value);
}

interface DayColumns {
  date: string;
  beforeCol: number;
  afterCol: number;
}

/**
 * تحليل شبكة خلايا ورقة واحدة (صفوف × أعمدة، صفرية الفهرسة) واستخراج
 * قراءات شهر واحد. دالة نقية قابلة للاختبار دون ملف Excel فعلي.
 */
export function parseFlowmeterSheetGrid(
  grid: unknown[][],
  sheetName: string,
  regions: readonly FlowmeterRegion[] = FLOWMETER_MONTHLY_REGIONS
): FlowmeterImportResult {
  const rows = grid.filter((r) => Array.isArray(r));
  if (rows.length === 0 || rows.every((r) => r.every((c) => { const v = unwrapExcelCellValue(c); return v === null || String(v).trim() === ''; }))) {
    return { ok: false, error: 'الملف فارغ أو الورقة لا تحتوي على بيانات.' };
  }

  // 1) صف الترويسة: أكثر صف يحتوي على «قبل/بعد»
  let headerRow = -1;
  let headerScore = 0;
  rows.forEach((row, rIdx) => {
    let score = 0;
    row.forEach((_, col) => {
      const label = normalizeFlowmeterText(cellText(rows, rIdx, col));
      if (BEFORE_LABELS.has(label) || AFTER_LABELS.has(label)) score += 1;
    });
    if (score > headerScore) { headerScore = score; headerRow = rIdx; }
  });
  if (headerRow < 0 || headerScore < 2) {
    return {
      ok: false,
      error: 'لم أتعرف على بنية ملف القراءات: لا يوجد صف فيه أعمدة «قبل / بعد» لكل يوم. تأكد أن الملف من نفس نوع ملف قراءة الفلوميتر + الكمية.',
    };
  }

  // 2) أعمدة الأيام: كل «قبل» يتبعها «بعد» قريبة؛ الكمية/TOTAL تُتجاهل
  const header = rows[headerRow];
  const dayPairs: Array<{ beforeCol: number; afterCol: number }> = [];
  for (let col = 0; col < header.length; col += 1) {
    if (!BEFORE_LABELS.has(normalizeFlowmeterText(cellText(rows, headerRow, col)))) continue;
    let afterCol = -1;
    for (let next = col + 1; next <= Math.min(col + 2, header.length - 1); next += 1) {
      if (AFTER_LABELS.has(normalizeFlowmeterText(cellText(rows, headerRow, next)))) { afterCol = next; break; }
    }
    if (afterCol > col) dayPairs.push({ beforeCol: col, afterCol });
  }
  if (dayPairs.length === 0) {
    return { ok: false, error: 'وجدت أعمدة «قبل» دون أعمدة «بعد» مقابلة؛ بنية الملف غير مفهومة.' };
  }

  // 3) صف التواريخ: أقرب صف فوق الترويسة (حتى 3 صفوف) فيه تواريخ فوق أعمدة الأيام
  let dateRow = -1;
  let bestDateHits = 0;
  for (let r = headerRow - 1; r >= Math.max(0, headerRow - 3); r -= 1) {
    let hits = 0;
    for (const pair of dayPairs) {
      for (let col = pair.beforeCol; col <= pair.afterCol + 1; col += 1) {
        if (parseFlowmeterDateCell(rows[r]?.[col])) { hits += 1; break; }
      }
    }
    if (hits > bestDateHits) { bestDateHits = hits; dateRow = r; }
  }
  if (dateRow < 0 || bestDateHits === 0) {
    return {
      ok: false,
      error: 'لم أجد تواريخ الأيام فوق أعمدة قبل/بعد، فلا يمكن تحديد شهر القراءات. تأكد أن صف التواريخ موجود كما في الملف المرجعي.',
    };
  }

  const datedPairs: DayColumns[] = [];
  const monthCounts = new Map<string, number>();
  for (const pair of dayPairs) {
    let date: string | null = null;
    for (let col = pair.beforeCol; col <= pair.afterCol + 1 && !date; col += 1) {
      date = parseFlowmeterDateCell(rows[dateRow]?.[col]);
    }
    if (!date) continue;
    datedPairs.push({ date, ...pair });
    monthCounts.set(date.slice(0, 7), (monthCounts.get(date.slice(0, 7)) || 0) + 1);
  }
  if (datedPairs.length === 0) {
    return { ok: false, error: 'تواريخ الأيام غير قابلة للقراءة؛ لا يمكن تحديد شهر القراءات.' };
  }
  const monthKey = [...monthCounts.entries()].sort((a, b) => b[1] - a[1])[0][0];
  const [year, month] = monthKey.split('-').map(Number);
  const warnings: string[] = [];
  const inMonthPairs = datedPairs.filter((p) => p.date.startsWith(monthKey));
  const skippedDays = datedPairs.length - inMonthPairs.length;
  if (skippedDays > 0) warnings.push(`تم تجاهل ${skippedDays} يوم من شهور أخرى؛ يُستورد شهر واحد في كل مرة (${monthKey}).`);
  // إزالة تكرار نفس اليوم (أعمدة مكررة): الأخير يفوز مع تنبيه
  const byDate = new Map<string, DayColumns>();
  for (const pair of inMonthPairs) {
    if (byDate.has(pair.date)) warnings.push(`اليوم ${pair.date} مكرر في الملف؛ اعتُمد آخر عمود له.`);
    byDate.set(pair.date, pair);
  }
  const dayColumns = [...byDate.values()].sort((a, b) => a.date.localeCompare(b.date));

  // 4) أعمدة المنطقة: CITY واسم المدينة في صف الترويسة أو صف التواريخ
  let cityCol = -1;
  let nameCol = -1;
  for (const r of [headerRow, dateRow]) {
    rows[r]?.forEach((_, col) => {
      const label = normalizeFlowmeterText(cellText(rows, r, col));
      if (cityCol < 0 && (label === 'city' || label === 'المدينه' || label === 'city name')) cityCol = col;
      if (nameCol < 0 && (label.includes('اسم المدينه') || label.includes('اسم المنطقه') || label === 'المنطقه' || label === 'القريه')) nameCol = col;
    });
  }
  const firstDayCol = Math.min(...dayColumns.map((p) => p.beforeCol));
  if (nameCol < 0 && firstDayCol >= 2) nameCol = firstDayCol - 1;
  if (cityCol < 0 && firstDayCol >= 2) cityCol = firstDayCol - 2;
  if (nameCol < 0 && cityCol < 0) {
    return { ok: false, error: 'لم أجد عمود اسم المدينة/المنطقة (CITY / اسم المدينة) في الملف.' };
  }

  // 5) صفوف المناطق بعد الترويسة
  const data: FlowmeterMonthData = {};
  const matched = new Set<string>();
  const unmatched: string[] = [];
  let readingsCount = 0;
  let partialCount = 0;
  let negativeCount = 0;
  let totalQuantity = 0;
  const duplicateRegions = new Set<string>();

  for (let r = headerRow + 1; r < rows.length; r += 1) {
    const nameRaw = nameCol >= 0 ? cellText(rows, r, nameCol).trim() : '';
    const cityRaw = cityCol >= 0 ? cellText(rows, r, cityCol).trim() : '';
    if (!nameRaw && !cityRaw) continue;
    if (TOTAL_ROW_LABELS.has(normalizeFlowmeterText(nameRaw)) || TOTAL_ROW_LABELS.has(normalizeFlowmeterText(cityRaw))) continue;
    // صف إجماليات يومية من ملف مصدّر من البرنامج (بلا اسم منطقة)
    const region = matchFlowmeterRegion(nameRaw, cityRaw, regions);
    if (!region) {
      const label = nameRaw || cityRaw;
      if (label && !unmatched.includes(label)) unmatched.push(label);
      continue;
    }
    if (matched.has(region.name)) duplicateRegions.add(region.name);
    matched.add(region.name);
    const regionData: Record<string, FlowmeterDayEntry> = { ...(data[region.name] || {}) };
    for (const pair of dayColumns) {
      const before = parseFlowmeterNumber(rows[r]?.[pair.beforeCol]);
      const after = parseFlowmeterNumber(rows[r]?.[pair.afterCol]);
      if (before === null && after === null) continue;
      const previous = regionData[pair.date];
      if (previous && (previous.before !== null || previous.after !== null)) {
        // صف مكرر لنفس المنطقة: نخصم أثره السابق من العدادات قبل الاستبدال
        const prevQty = flowmeterQuantity(previous);
        if (prevQty !== null) { readingsCount -= 1; totalQuantity -= prevQty; if (prevQty < 0) negativeCount -= 1; }
        else partialCount -= 1;
      }
      regionData[pair.date] = { before, after };
      const qty = flowmeterQuantity(regionData[pair.date]);
      if (qty !== null) {
        readingsCount += 1;
        totalQuantity += qty;
        if (qty < 0) negativeCount += 1;
      } else {
        partialCount += 1;
      }
    }
    data[region.name] = regionData;
  }

  if (matched.size === 0) {
    return {
      ok: false,
      error: `لم تطابق أي منطقة في الملف مناطق القالب الـ${regions.length}. تأكد أن أسماء المدن/القرى كما في الملف المرجعي.`,
    };
  }
  if (readingsCount === 0 && partialCount === 0) {
    return { ok: false, error: 'المناطق موجودة لكن لا توجد أي قراءات قبل/بعد قابلة للقراءة في الملف (قد تكون الصيغ بلا قيم مخزنة).' };
  }
  if (duplicateRegions.size > 0) {
    warnings.push(`مناطق مكررة في الملف اعتُمد آخر صف لها: ${[...duplicateRegions].join('، ')}.`);
  }
  if (partialCount > 0) {
    warnings.push(`${partialCount} قراءة ناقصة (قبل فقط أو بعد فقط) ستُستورد كما هي دون كمية حتى تُكملها.`);
  }
  if (negativeCount > 0) {
    warnings.push(`${negativeCount} قراءة سالبة (بعد أقل من قبل)؛ راجعها بعد الاستيراد.`);
  }

  return {
    ok: true,
    preview: {
      sheetName,
      year,
      month,
      monthKey,
      data,
      matchedRegions: regions.filter((r) => matched.has(r.name)).map((r) => r.name),
      unmatchedRegions: unmatched,
      readingsCount,
      partialCount,
      negativeCount,
      daysCount: dayColumns.length,
      totalQuantity,
      warnings,
    },
  };
}

/** تطبيق الاستيراد على بيانات شهر حالية: دمج (يحدّث نفس المنطقة/اليوم) أو استبدال كامل. */
export function applyFlowmeterImport(
  existing: FlowmeterMonthData,
  imported: FlowmeterMonthData,
  mode: FlowmeterImportMode
): FlowmeterMonthData {
  if (mode === 'replace') {
    const copy: FlowmeterMonthData = {};
    for (const [region, byDate] of Object.entries(imported)) {
      copy[region] = {};
      for (const [date, entry] of Object.entries(byDate)) copy[region][date] = { ...entry };
    }
    return copy;
  }
  const merged: FlowmeterMonthData = { ...existing };
  for (const [region, byDate] of Object.entries(imported)) {
    merged[region] = { ...(merged[region] || {}) };
    for (const [date, entry] of Object.entries(byDate)) {
      merged[region][date] = { ...entry };
    }
  }
  return merged;
}

/** قراءة ملف Excel من المتصفح وتحليله ذكياً؛ يختار أفضل ورقة مطابقة. */
export async function parseFlowmeterExcelFile(
  file: File,
  regions: readonly FlowmeterRegion[] = FLOWMETER_MONTHLY_REGIONS
): Promise<FlowmeterImportResult> {
  const name = file.name || '';
  if (!/\.(xlsx|xls)$/i.test(name)) {
    return { ok: false, error: 'اختر ملف Excel بصيغة .xlsx من نفس نوع ملف قراءة الفلوميتر + الكمية.' };
  }
  let buffer: ArrayBuffer;
  try {
    buffer = await file.arrayBuffer();
  } catch {
    return { ok: false, error: 'تعذر قراءة الملف؛ جرّب رفعه مرة أخرى.' };
  }
  const bytes = new Uint8Array(buffer.slice(0, 4));
  const isZip = bytes[0] === 0x50 && bytes[1] === 0x4b; // PK — صيغة xlsx
  if (!isZip) {
    return {
      ok: false,
      error: 'هذا الملف بصيغة Excel القديمة (.xls) ولا يمكن قراءته مباشرة؛ افتحه في Excel واحفظه بصيغة .xlsx ثم ارفعه مرة أخرى.',
    };
  }
  try {
    const ExcelJS = await loadExcelJS();
    const workbook = new ExcelJS.Workbook();
    await workbook.xlsx.load(buffer as Parameters<typeof workbook.xlsx.load>[0]);
    if (workbook.worksheets.length === 0) {
      return { ok: false, error: 'الملف لا يحتوي على أي ورقة بيانات.' };
    }
    let best: FlowmeterImportPreview | null = null;
    let firstError = '';
    for (const ws of workbook.worksheets) {
      const grid: unknown[][] = [];
      ws.eachRow({ includeEmpty: true }, (row) => {
        const cells: unknown[] = [];
        row.eachCell({ includeEmpty: true }, (cell, colNumber) => {
          cells[colNumber - 1] = cell.value;
        });
        grid[row.number - 1] = cells;
      });
      const result = parseFlowmeterSheetGrid(grid, ws.name, regions);
      if (result.ok) {
        if (!best || result.preview.readingsCount > best.readingsCount) best = result.preview;
      } else if (!firstError) {
        firstError = result.error;
      }
    }
    if (best) return { ok: true, preview: best };
    return { ok: false, error: firstError || 'لم أتعرف على بنية ملف القراءات.' };
  } catch {
    return { ok: false, error: 'تعذر فتح ملف Excel؛ تأكد أنه ملف .xlsx سليم غير محمي بكلمة مرور.' };
  }
}
