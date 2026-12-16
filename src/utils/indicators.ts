/**
 * Pure aggregation logic for the interactive indicators (Power-BI-style)
 * section. Everything is computed from the real report records passed in —
 * no invented numbers: deltas are null when there is no previous-period
 * data to compare against.
 */
import type { ReportRecord } from './reportLogic';

export type IndicatorStatus = 'all' | 'onTime' | 'delayed';
export type IndicatorPeriod = 7 | 30 | 90 | 0; // days; 0 = all data

export interface IndicatorFilters {
  periodDays: IndicatorPeriod;
  location: string;
  status: IndicatorStatus;
  reportType: string;
  contractor: string;
}

export const DEFAULT_INDICATOR_FILTERS: IndicatorFilters = {
  periodDays: 30,
  location: '',
  status: 'all',
  reportType: '',
  contractor: '',
};

export function reportDate(report: ReportRecord): Date | null {
  const raw = report.assignmentDate || report.operationDate || report.createdAt || '';
  if (!raw) return null;
  const parsed = new Date(raw.length <= 10 ? `${raw}T12:00:00` : raw);
  return Number.isNaN(parsed.getTime()) ? null : parsed;
}

export function isDelayed(report: ReportRecord, thresholdMinutes: number): boolean {
  return (report.assignmentDelayMinutes || 0) > thresholdMinutes;
}

const DAY_MS = 86_400_000;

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

function matchesDimensions(
  report: ReportRecord,
  filters: IndicatorFilters,
  thresholdMinutes: number
): boolean {
  if (filters.location && report.location !== filters.location) return false;
  if (filters.reportType && report.reportType !== filters.reportType) return false;
  if (filters.contractor && report.contractor !== filters.contractor) return false;
  if (filters.status === 'delayed' && !isDelayed(report, thresholdMinutes)) return false;
  if (filters.status === 'onTime' && isDelayed(report, thresholdMinutes)) return false;
  return true;
}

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
    if (filters.periodDays === 0 && which === 'current') return true;
    const date = reportDate(report);
    if (!date) return which === 'current' && filters.periodDays === 0;
    const time = date.getTime();
    return time >= start && time <= end;
  });
}

export interface IndicatorKpis {
  total: number;
  onTime: number;
  delayed: number;
  onTimeRate: number | null;
  avgDelayMinutes: number | null;
  maxDelayMinutes: number;
}

export function computeKpis(reports: ReportRecord[], thresholdMinutes: number): IndicatorKpis {
  const total = reports.length;
  const delayed = reports.filter((r) => isDelayed(r, thresholdMinutes)).length;
  const delays = reports.map((r) => r.assignmentDelayMinutes || 0);
  return {
    total,
    onTime: total - delayed,
    delayed,
    onTimeRate: total > 0 ? Math.round(((total - delayed) / total) * 1000) / 10 : null,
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

/** Daily buckets for short periods, weekly for long ones, monthly for "all". */
export function buildSeries(
  reports: ReportRecord[],
  window: PeriodWindow,
  periodDays: IndicatorPeriod,
  thresholdMinutes: number,
  isEn: boolean
): SeriesPoint[] {
  const bucketDays = periodDays === 7 ? 1 : periodDays === 30 ? 1 : periodDays === 90 ? 7 : 30;
  const start = periodDays === 0 ? startOfDay(new Date(window.end - 364 * DAY_MS)) : window.start;
  const buckets: SeriesPoint[] = [];
  for (let t = startOfDay(new Date(start)); t <= window.end; t += bucketDays * DAY_MS) {
    const date = new Date(t);
    buckets.push({
      label: date.toLocaleDateString(isEn ? 'en-US' : 'ar-SA', {
        month: 'short',
        day: 'numeric',
      }),
      start: t,
      total: 0,
      onTime: 0,
      delayed: 0,
    });
    if (buckets.length > 120) break;
  }
  for (const report of reports) {
    const date = reportDate(report);
    if (!date) continue;
    const idx = Math.floor((startOfDay(date) - startOfDay(new Date(start))) / (bucketDays * DAY_MS));
    const bucket = buckets[idx];
    if (!bucket) continue;
    bucket.total += 1;
    if (isDelayed(report, thresholdMinutes)) bucket.delayed += 1;
    else bucket.onTime += 1;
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
  return [...map.entries()]
    .map(([key, value]) => ({
      key,
      label: key,
      total: value.total,
      delayed: value.delayed,
      share: Math.round((value.total / totalAll) * 1000) / 10,
    }))
    .sort((a, b) => b.total - a.total)
    .slice(0, limit);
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
