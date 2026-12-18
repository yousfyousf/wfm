/**
 * Pure aggregation logic for the interactive indicators (Power-BI-style)
 * section. Everything is computed from the real report records passed in —
 * no invented numbers: deltas are null when there is no previous-period
 * data to compare against.
 *
 * Date formats found in the real data pipeline (see reportLogic /
 * excelImport / spreadsheetEngine / whatsappImport):
 *  - Canonical stored format is `dd-mm-yyyy` (e.g. `16-12-2026`): the form,
 *    calendar picker, Excel import (incl. Excel serial cells and real Date
 *    cells) and sheet normalizer all produce it.
 *  - WhatsApp import produces ISO `yyyy-mm-dd`; `createdAt` is an ISO
 *    datetime. Older / hand-edited records can still carry `dd/mm/yyyy`,
 *    `dd.mm.yyyy`, single-digit parts, two-digit years, Arabic-Indic digits
 *    (١٦-١٢-٢٠٢٦), Arabic/English month names, an Excel serial left as text
 *    (`46372`), a US `mm/dd/yyyy`, or a Hijri date (`07/07/1448`,
 *    `٧ رجب ١٤٤٨هـ`) typed as text.
 * The previous parser fed the raw string to `new Date(...)`, which rejects
 * `dd-mm-yyyy` outright — every real report parsed as dateless and the
 * default 30-day filter showed 0 / N with all KPI cards at zero.
 */
import { classifyReportDelay, clampDelayForAverage, type ReportRecord } from './reportLogic';

export type IndicatorStatus = 'all' | 'onTime' | 'delayed';
export type IndicatorPeriod = 7 | 30 | 90 | 0; // days; 0 = all data

export interface IndicatorFilters {
  periodDays: IndicatorPeriod;
  /** Custom period by calendar date (ISO yyyy-mm-dd); both set = custom range wins over periodDays. */
  dateFrom: string;
  dateTo: string;
  location: string;
  status: IndicatorStatus;
  reportType: string;
  contractor: string;
}

export const DEFAULT_INDICATOR_FILTERS: IndicatorFilters = {
  periodDays: 30,
  dateFrom: '',
  dateTo: '',
  location: '',
  status: 'all',
  reportType: '',
  contractor: '',
};

const DAY_MS = 86_400_000;

function normalizeDigits(input: string): string {
  return input
    .replace(/[٠-٩]/g, (ch) => String(ch.charCodeAt(0) - 0x0660))
    .replace(/[۰-۹]/g, (ch) => String(ch.charCodeAt(0) - 0x06f0));
}

/** Local-midnight date, or null when y/m/d is not a real calendar date. */
function gregorianDate(year: number, month: number, day: number): Date | null {
  if (year < 1900 || year > 2150 || month < 1 || month > 12 || day < 1 || day > 31) {
    return null;
  }
  const dt = new Date(year, month - 1, day);
  if (dt.getFullYear() !== year || dt.getMonth() !== month - 1 || dt.getDate() !== day) {
    return null;
  }
  return dt;
}

let hijriFormatter: Intl.DateTimeFormat | null | undefined;
const hijriCache = new Map<string, Date | null>();

/**
 * Hijri (Umalqura) -> Gregorian. A tabular-calendar estimate lands within a
 * day or two; Intl's islamic-umalqura calendar then pins the exact day, so
 * `07/07/1448` maps to 16-12-2026, not a day off. Falls back to the tabular
 * estimate when Intl is unavailable or the day does not exist that month
 * (e.g. a typed 30th of a 29-day month) instead of dropping the report.
 */
function hijriDate(year: number, month: number, day: number): Date | null {
  if (month < 1 || month > 12 || day < 1 || day > 30) return null;
  const key = `${year}-${month}-${day}`;
  const cached = hijriCache.get(key);
  if (cached !== undefined) return cached ? new Date(cached.getTime()) : null;

  // Tabular (arithmetic) Islamic calendar -> Julian day -> epoch ms.
  const jd =
    day +
    Math.ceil(29.5 * (month - 1)) +
    (year - 1) * 354 +
    Math.floor((3 + 11 * year) / 30) +
    1948439.5 -
    1;
  const estimateMs = (jd - 2440587.5) * DAY_MS;
  let result: Date | null = null;

  try {
    if (hijriFormatter === undefined) {
      hijriFormatter = new Intl.DateTimeFormat('en-u-ca-islamic-umalqura', {
        day: 'numeric',
        month: 'numeric',
        year: 'numeric',
        timeZone: 'UTC',
      });
    }
    const formatter = hijriFormatter;
    for (let offset = -45; offset <= 45 && !result && formatter; offset += 1) {
      // Noon UTC keeps the calendar day stable in every local timezone.
      const candidate = new Date(estimateMs + offset * DAY_MS + DAY_MS / 2);
      const parts = formatter.formatToParts(candidate);
      const part = (type: string) =>
        Number(parts.find((p) => p.type === type)?.value);
      if (part('year') === year && part('month') === month && part('day') === day) {
        result = gregorianDate(
          candidate.getUTCFullYear(),
          candidate.getUTCMonth() + 1,
          candidate.getUTCDate()
        );
      }
    }
  } catch {
    hijriFormatter = null;
  }
  if (!result) {
    const estimate = new Date(estimateMs);
    result = gregorianDate(
      estimate.getUTCFullYear(),
      estimate.getUTCMonth() + 1,
      estimate.getUTCDate()
    );
  }
  hijriCache.set(key, result);
  return result ? new Date(result.getTime()) : null;
}

/** A 13xx-15xx year in a report date is Hijri, never a medieval Gregorian. */
function isHijriYear(year: number): boolean {
  return year >= 1300 && year <= 1600;
}

function buildDate(
  year: number,
  month: number,
  day: number,
  hijri: boolean
): Date | null {
  return hijri || isHijriYear(year)
    ? hijriDate(year, month, day)
    : gregorianDate(year, month, day);
}

function normalizeArabicText(input: string): string {
  return input
    .replace(/[ً-ٰٟـ]/g, '') // diacritics + tatweel
    .replace(/[أإآ]/g, 'ا')
    .replace(/ى/g, 'ي')
    .replace(/ة/g, 'ه')
    .toLowerCase();
}

interface MonthAlias {
  month: number;
  hijri: boolean;
  names: string[];
}

const MONTH_ALIASES: MonthAlias[] = [
  { month: 1, hijri: false, names: ['يناير', 'كانون الثاني', 'january', 'jan'] },
  { month: 2, hijri: false, names: ['فبراير', 'شباط', 'february', 'feb'] },
  { month: 3, hijri: false, names: ['مارس', 'اذار', 'march', 'mar'] },
  { month: 4, hijri: false, names: ['ابريل', 'نيسان', 'april', 'apr'] },
  { month: 5, hijri: false, names: ['مايو', 'ايار', 'may'] },
  { month: 6, hijri: false, names: ['يونيو', 'يونيه', 'حزيران', 'june', 'jun'] },
  { month: 7, hijri: false, names: ['يوليو', 'يوليه', 'تموز', 'july', 'jul'] },
  { month: 8, hijri: false, names: ['اغسطس', 'اب', 'august', 'aug'] },
  { month: 9, hijri: false, names: ['سبتمبر', 'ايلول', 'september', 'sept', 'sep'] },
  { month: 10, hijri: false, names: ['اكتوبر', 'تشرين الاول', 'october', 'oct'] },
  { month: 11, hijri: false, names: ['نوفمبر', 'تشرين الثاني', 'november', 'nov'] },
  { month: 12, hijri: false, names: ['ديسمبر', 'كانون الاول', 'december', 'dec'] },
  { month: 1, hijri: true, names: ['محرم'] },
  { month: 2, hijri: true, names: ['صفر'] },
  { month: 3, hijri: true, names: ['ربيع الاول'] },
  { month: 4, hijri: true, names: ['ربيع الثاني', 'ربيع الاخر'] },
  { month: 5, hijri: true, names: ['جمادي الاولي', 'جمادي الاول'] },
  { month: 6, hijri: true, names: ['جمادي الاخره', 'جمادي الثانيه', 'جمادي الثاني'] },
  { month: 7, hijri: true, names: ['رجب'] },
  { month: 8, hijri: true, names: ['شعبان'] },
  { month: 9, hijri: true, names: ['رمضان'] },
  { month: 10, hijri: true, names: ['شوال'] },
  { month: 11, hijri: true, names: ['ذو القعده', 'ذو القعدة'] },
  { month: 12, hijri: true, names: ['ذو الحجه', 'ذو الحجة'] },
];

function parseMonthNameDate(text: string, hijriMarker: boolean): Date | null {
  const normalized = normalizeArabicText(text);
  // Longest names first so "كانون الثاني" wins over a shorter alias inside it.
  const candidates = MONTH_ALIASES.flatMap((entry) =>
    entry.names.map((name) => ({ ...entry, name: normalizeArabicText(name) }))
  ).sort((a, b) => b.name.length - a.name.length);
  for (const candidate of candidates) {
    const idx = normalized.indexOf(candidate.name);
    if (idx === -1) continue;
    // Aliases must be whole words: "mar" inside another word is not March,
    // and آب (August) must not match the اب inside حساب/بلاغات.
    const before = normalized[idx - 1] || ' ';
    const after = normalized[idx + candidate.name.length] || ' ';
    if (/[a-z؀-ۿ]/.test(before) || /[a-z؀-ۿ]/.test(after)) continue;
    const numbers = [...normalized.matchAll(/\d+/g)].map((m) => Number(m[0]));
    const year = numbers.find((n) => n >= 1000);
    const day = numbers.find((n) => n >= 1 && n <= 31 && n !== year);
    if (year === undefined || day === undefined) return null;
    return buildDate(year, candidate.month, day, candidate.hijri || hijriMarker);
  }
  return null;
}

/** Excel serial day (1900 system, as excelImport converts) -> local date. */
function excelSerialDate(serial: number): Date | null {
  if (!(serial > 20000 && serial < 90000)) return null;
  const utc = new Date(Math.floor(serial - 25569) * DAY_MS);
  return gregorianDate(utc.getUTCFullYear(), utc.getUTCMonth() + 1, utc.getUTCDate());
}

/**
 * Parse one raw report-date value in any format the pipeline actually
 * produces or a human may have typed. Returns local midnight for date-only
 * values (the stored time lives in its own field), the real instant for
 * ISO datetimes, and null for empty/garbage so callers can fall through to
 * the next field instead of treating the report as dateless.
 */
export function parseReportDateValue(raw: unknown): Date | null {
  if (raw instanceof Date) {
    return Number.isNaN(raw.getTime()) ? null : new Date(raw.getTime());
  }
  if (typeof raw === 'number' && Number.isFinite(raw)) {
    const serial = excelSerialDate(raw);
    if (serial) return serial;
    if (raw >= 946_684_800_000) {
      const dt = new Date(raw); // epoch milliseconds
      return Number.isNaN(dt.getTime()) ? null : dt;
    }
    return null;
  }
  if (typeof raw !== 'string') return null;

  const text = normalizeDigits(raw).trim();
  if (!text || /^[-—–./\s]+$/.test(text)) return null;
  if (/^(غير محدد|لا يوجد|بدون تاريخ|n\/?a|null|undefined)$/i.test(text)) return null;

  const hijriMarker = /(هـ|هجري|\bAH\b)/i.test(text);
  const gregorianMarker = /(ميلادي|\bAD\b|\bCE\b)/i.test(text);

  // ISO datetime (createdAt): keep the instant; a zone-less value is local.
  const isoDateTime =
    /^(\d{4})-(\d{1,2})-(\d{1,2})[T ](\d{1,2}):(\d{2})(?::(\d{2})(?:\.\d+)?)?(Z|[+-]\d{2}:?\d{2})?$/i.exec(
      text
    );
  if (isoDateTime) {
    const [, y, mo, d, hh, mm, ss, zone] = isoDateTime;
    if (isHijriYear(Number(y)) && !gregorianMarker) {
      return hijriDate(Number(y), Number(mo), Number(d));
    }
    if (zone) {
      const parsed = new Date(text.replace(' ', 'T'));
      return Number.isNaN(parsed.getTime()) ? null : parsed;
    }
    const date = gregorianDate(Number(y), Number(mo), Number(d));
    if (!date) return null;
    date.setHours(Number(hh), Number(mm), Number(ss || 0), 0);
    return date;
  }

  // "16 ديسمبر 2026" / "Dec 16, 2026" / "٧ رجب ١٤٤٨هـ" (digits normalized).
  if (/[^\d\s\-/.,:]/u.test(text)) {
    const byName = parseMonthNameDate(text, hijriMarker);
    if (byName) return byName;
    // Strip era markers / weekday words and retry the numeric shapes below.
    const stripped = text
      .replace(/(هـ|هجري|ميلادي|\bAH\b|\bAD\b|\bCE\b)/gi, '')
      .replace(/(^|\s)(ص|م|AM|PM)\s*$/i, '')
      .replace(/^(السبت|الاحد|الأحد|الاثنين|الإثنين|الثلاثاء|الاربعاء|الأربعاء|الخميس|الجمعه|الجمعة)[\s،,]+/u, '')
      .trim();
    if (stripped !== text) return parseReportDateValue(stripped);
    // Last resort for other textual dates a browser understands.
    if (/[a-z]{3,}/i.test(text)) {
      const parsed = new Date(text);
      if (!Number.isNaN(parsed.getTime()) && parsed.getFullYear() >= 1900) return parsed;
    }
    return null;
  }

  // Numeric d/m/y (canonical), y/m/d (ISO/WhatsApp), optional trailing time.
  const numeric =
    /^(\d{1,4})[-/.](\d{1,2})[-/.](\d{1,4})(?:[ T](\d{1,2}):(\d{2})(?::\d{2})?)?$/.exec(text);
  if (numeric) {
    const a = Number(numeric[1]);
    const b = Number(numeric[2]);
    const c = Number(numeric[3]);
    let year: number;
    let month: number;
    let day: number;
    if (numeric[1].length === 4) {
      [year, month, day] = [a, b, c];
    } else {
      [day, month, year] = [a, b, c];
      if (numeric[3].length <= 2) {
        year = hijriMarker ? 1400 + c : 2000 + c;
      }
    }
    let date = buildDate(year, month, day, hijriMarker && !gregorianMarker);
    if (!date && month > 12 && day <= 12) {
      // US mm/dd/yyyy that survived import as raw text.
      date = buildDate(year, day, month, hijriMarker && !gregorianMarker);
    }
    if (date && numeric[4] !== undefined) {
      date.setHours(Number(numeric[4]), Number(numeric[5]), 0, 0);
    }
    return date;
  }

  // Month-year only ("12-2026" / "2026-12"): dated to that month, day 1.
  const monthYear = /^(\d{1,2})[-/.](\d{4})$/.exec(text);
  if (monthYear) {
    return buildDate(Number(monthYear[2]), Number(monthYear[1]), 1, hijriMarker);
  }
  const yearMonth = /^(\d{4})[-/.](\d{1,2})$/.exec(text);
  if (yearMonth) {
    return buildDate(Number(yearMonth[1]), Number(yearMonth[2]), 1, hijriMarker);
  }

  // Excel serial left as text. Five digits only, so a bare year ("2026")
  // is never mistaken for a 1905 serial date.
  if (/^\d{5}(?:\.\d+)?$/.test(text)) {
    return excelSerialDate(Number(text));
  }

  return null;
}

/**
 * The report's date for indicators: assignment first, then operation, then
 * its month-year, then creation time. Each field is tried in turn — an
 * unparseable assignment date no longer hides a perfectly good operation
 * date (the old `a || b || c` chain stopped at the first non-empty string).
 */
export function reportDate(report: ReportRecord): Date | null {
  return (
    parseReportDateValue(report.assignmentDate) ||
    parseReportDateValue(report.operationDate) ||
    parseReportDateValue(report.monthYear) ||
    parseReportDateValue(report.createdAt)
  );
}

export function isDelayed(report: ReportRecord, thresholdMinutes: number): boolean {
  return (report.assignmentDelayMinutes || 0) > thresholdMinutes;
}

function startOfDay(date: Date): number {
  const copy = new Date(date);
  copy.setHours(0, 0, 0, 0);
  return copy.getTime();
}

/** Anchor "now" at the newest record so old datasets still show a period. */
export function dataAnchor(reports: ReportRecord[]): number {
  let max = 0;
  for (const report of reports) {
    const date = reportDate(report);
    if (date && date.getTime() > max) max = date.getTime();
  }
  return max || Date.now();
}

/**
 * Default period that cannot zero out real data: 30 days (anchored at the
 * newest report, so an old dataset still shows its last month) unless that
 * window holds under a tenth of the dated reports — sparse multi-year data
 * or a stray far-future date — in which case widen to 90 days, then all.
 * With no parseable dates at all, "all" is the only honest default: the
 * undated reports are counted instead of vanishing behind a period filter.
 */
export function defaultPeriodForReports(reports: ReportRecord[]): IndicatorPeriod {
  const times = reports
    .map((report) => reportDate(report)?.getTime())
    .filter((t): t is number => typeof t === 'number');
  if (times.length === 0) return 0;
  const anchor = startOfDay(new Date(Math.max(...times))) + DAY_MS - 1;
  const within = (days: number) =>
    times.filter((t) => t > anchor - days * DAY_MS && t <= anchor).length;
  if (within(30) / times.length >= 0.1) return 30;
  if (within(90) / times.length >= 0.1) return 90;
  return 0;
}

export interface PeriodWindow {
  start: number;
  end: number;
  prevStart: number;
  prevEnd: number;
  hasPrevious: boolean;
}

export function periodWindow(reports: ReportRecord[], periodDays: IndicatorPeriod): PeriodWindow {
  const anchor = startOfDay(new Date(dataAnchor(reports))) + DAY_MS - 1;
  if (periodDays === 0) {
    return { start: 0, end: anchor, prevStart: 0, prevEnd: 0, hasPrevious: false };
  }
  const start = anchor - periodDays * DAY_MS + 1;
  return {
    start,
    end: anchor,
    prevStart: start - periodDays * DAY_MS,
    prevEnd: start - 1,
    hasPrevious: true,
  };
}

/** Parse an ISO yyyy-mm-dd picker value to local midnight; null if invalid. */
export function parseIsoDay(raw: string): number | null {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec((raw || '').trim());
  if (!m) return null;
  const date = gregorianDate(Number(m[1]), Number(m[2]), Number(m[3]));
  return date ? date.getTime() : null;
}

export interface CustomDateRange {
  from: string;
  to: string;
  days: number;
  window: PeriodWindow;
}

/**
 * Custom from/to calendar range (inclusive both ends). Reversed input is
 * swapped rather than yielding an empty period. The previous window is the
 * same number of days immediately before, so KPI deltas stay comparable.
 * Returns null until both dates are valid.
 */
export function customDateRange(dateFrom: string, dateTo: string): CustomDateRange | null {
  let fromMs = parseIsoDay(dateFrom);
  let toMs = parseIsoDay(dateTo);
  if (fromMs === null || toMs === null) return null;
  let from = dateFrom.trim();
  let to = dateTo.trim();
  if (fromMs > toMs) {
    [fromMs, toMs] = [toMs, fromMs];
    [from, to] = [to, from];
  }
  const days = Math.round((toMs - fromMs) / DAY_MS) + 1;
  const start = fromMs;
  const end = toMs + DAY_MS - 1;
  return {
    from,
    to,
    days,
    window: {
      start,
      end,
      prevStart: start - days * DAY_MS,
      prevEnd: start - 1,
      hasPrevious: true,
    },
  };
}

/** Effective window: custom date range when set, else the preset period. */
export function indicatorWindow(reports: ReportRecord[], filters: IndicatorFilters): PeriodWindow {
  return customDateRange(filters.dateFrom, filters.dateTo)?.window ?? periodWindow(reports, filters.periodDays);
}

function matchesDimensions(
  report: ReportRecord,
  filters: IndicatorFilters,
  thresholdMinutes: number
): boolean {
  if (filters.location && report.location !== filters.location) return false;
  if (filters.reportType && report.reportType !== filters.reportType) return false;
  if (filters.contractor && report.contractor !== filters.contractor) return false;
  if (filters.status === 'delayed' && classifyReportDelay(report, thresholdMinutes) !== 'delayed') return false;
  if (filters.status === 'onTime' && classifyReportDelay(report, thresholdMinutes) !== 'onTime') return false;
  return true;
}

/**
 * Reports matching the dimension filters and the period window. Undated
 * reports cannot belong to a dated period, so a bounded period excludes
 * them — but they are never silently hidden: `countUndated` surfaces them
 * in the UI and the "all" period includes them in every card and table.
 */
export function filterReports(
  reports: ReportRecord[],
  filters: IndicatorFilters,
  thresholdMinutes: number,
  window: PeriodWindow,
  which: 'current' | 'previous' = 'current'
): ReportRecord[] {
  const start = which === 'current' ? window.start : window.prevStart;
  const end = which === 'current' ? window.end : window.prevEnd;
  return reports.filter((report) => {
    if (!matchesDimensions(report, filters, thresholdMinutes)) return false;
    if (filters.periodDays === 0 && !customDateRange(filters.dateFrom, filters.dateTo) && which === 'current') return true;
    const date = reportDate(report);
    if (!date) return false;
    const time = date.getTime();
    return time >= start && time <= end;
  });
}

/** Dimension-filtered reports with no parseable date in any field. */
export function countUndated(
  reports: ReportRecord[],
  filters: IndicatorFilters,
  thresholdMinutes: number
): number {
  return reports.filter(
    (report) => matchesDimensions(report, filters, thresholdMinutes) && !reportDate(report)
  ).length;
}

export interface IndicatorKpis {
  total: number;
  onTime: number;
  delayed: number;
  unknown: number;
  onTimeRate: number | null;
  avgDelayMinutes: number | null;
  maxDelayMinutes: number;
}

export function computeKpis(reports: ReportRecord[], thresholdMinutes: number): IndicatorKpis {
  const total = reports.length;
  let onTime = 0;
  let delayed = 0;
  let unknown = 0;
  for (const r of reports) {
    const cls = classifyReportDelay(r, thresholdMinutes);
    if (cls === 'delayed') delayed += 1;
    else if (cls === 'onTime') onTime += 1;
    else unknown += 1;
  }
  const delays = reports.map((r) => clampDelayForAverage(r.assignmentDelayMinutes));
  return {
    total,
    onTime,
    delayed,
    unknown,
    onTimeRate: total > 0 ? Math.round((onTime / total) * 1000) / 10 : null,
    avgDelayMinutes:
      total > 0 ? Math.round((delays.reduce((a, b) => a + b, 0) / total) * 10) / 10 : null,
    maxDelayMinutes: delays.length ? Math.max(...delays) : 0,
  };
}

/** Percentage change vs previous period; null when comparison is impossible. */
export function deltaPercent(current: number | null, previous: number | null): number | null {
  if (current === null || previous === null || previous === 0) return null;
  return Math.round(((current - previous) / Math.abs(previous)) * 1000) / 10;
}

export interface SeriesPoint {
  label: string;
  start: number;
  total: number;
  onTime: number;
  delayed: number;
}

/**
 * Daily buckets for short periods, weekly for 90 days, and for "all" a
 * bucket size fitted to the actual span of the data — the old fixed
 * last-365-days window silently dropped every older report from the trend
 * while the KPI cards counted it. Bucket totals sum to the dated reports.
 */
export function buildSeries(
  reports: ReportRecord[],
  window: PeriodWindow,
  periodDays: number,
  thresholdMinutes: number,
  isEn: boolean
): SeriesPoint[] {
  const dated = reports
    .map((report) => ({ report, date: reportDate(report) }))
    .filter((entry): entry is { report: ReportRecord; date: Date } => entry.date !== null);
  if (dated.length === 0) return [];

  let bucketDays: number;
  let start: number;
  let end: number;
  if (periodDays === 0) {
    const times = dated.map((entry) => startOfDay(entry.date));
    start = Math.min(...times);
    end = Math.max(...times);
    const spanDays = Math.floor((end - start) / DAY_MS) + 1;
    bucketDays =
      spanDays <= 31 ? 1 : spanDays <= 186 ? 7 : Math.max(30, Math.ceil(spanDays / 120));
  } else {
    bucketDays = periodDays <= 31 ? 1 : periodDays <= 186 ? 7 : Math.max(30, Math.ceil(periodDays / 120));
    start = startOfDay(new Date(window.start));
    end = window.end;
  }

  const buckets: SeriesPoint[] = [];
  for (let t = start; t <= end; t += bucketDays * DAY_MS) {
    const date = new Date(t);
    buckets.push({
      label: date.toLocaleDateString(isEn ? 'en-US' : 'ar-EG', {
        month: 'short',
        day: 'numeric',
        ...(bucketDays >= 30 ? { year: '2-digit' as const } : {}),
      }),
      start: t,
      total: 0,
      onTime: 0,
      delayed: 0,
    });
    if (buckets.length > 400) break;
  }
  for (const { report, date } of dated) {
    const idx = Math.floor((startOfDay(date) - start) / (bucketDays * DAY_MS));
    const bucket = buckets[idx];
    if (!bucket) continue;
    bucket.total += 1;
    const cls = classifyReportDelay(report, thresholdMinutes);
    if (cls === 'delayed') bucket.delayed += 1;
    else if (cls === 'onTime') bucket.onTime += 1;
  }
  return buckets;
}

export interface GroupSlice {
  key: string;
  label: string;
  total: number;
  delayed: number;
  share: number;
}

export function groupBy(
  reports: ReportRecord[],
  field: 'location' | 'reportType' | 'contractor',
  thresholdMinutes: number,
  limit = 8
): GroupSlice[] {
  const map = new Map<string, { total: number; delayed: number }>();
  for (const report of reports) {
    const key = (report[field] || '').trim() || '—';
    const entry = map.get(key) || { total: 0, delayed: 0 };
    entry.total += 1;
    if (isDelayed(report, thresholdMinutes)) entry.delayed += 1;
    map.set(key, entry);
  }
  const totalAll = reports.length || 1;
  const sorted = [...map.entries()]
    .map(([key, value]) => ({
      key,
      label: key,
      total: value.total,
      delayed: value.delayed,
      share: Math.round((value.total / totalAll) * 1000) / 10,
    }))
    .sort((a, b) => b.total - a.total || a.key.localeCompare(b.key, 'ar'));
  const shown = sorted.slice(0, limit);
  const rest = sorted.slice(limit);
  if (rest.length > 0) {
    const restTotal = rest.reduce((sum, x) => sum + x.total, 0);
    shown.push({
      key: '__other__',
      label: 'أخرى',
      total: restTotal,
      delayed: rest.reduce((sum, x) => sum + x.delayed, 0),
      share: Math.round((restTotal / totalAll) * 1000) / 10,
    });
  }
  return shown;
}

export function distinctValues(
  reports: ReportRecord[],
  field: 'location' | 'reportType' | 'contractor'
): string[] {
  return [...new Set(reports.map((r) => (r[field] || '').trim()).filter(Boolean))].sort((a, b) =>
    a.localeCompare(b, 'ar')
  );
}

/** SVG polyline points for a sparkline inside a 100x32 viewBox. */
export function sparklinePoints(values: number[], width = 100, height = 32): string {
  if (values.length === 0) return '';
  const max = Math.max(...values, 1);
  const stepX = values.length > 1 ? width / (values.length - 1) : width;
  return values
    .map((value, idx) => `${(idx * stepX).toFixed(1)},${(height - 3 - (value / max) * (height - 6)).toFixed(1)}`)
    .join(' ');
}
