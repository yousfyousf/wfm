import React, { useMemo, useState } from 'react';
import {
  ArrowDownRight,
  ArrowUpRight,
  BarChart3,
  CheckCircle2,
  Clock3,
  Filter,
  Gauge,
  LayoutDashboard,
  RotateCcw,
  Timer,
  X,
} from 'lucide-react';
import type { ReportRecord } from '../utils/reportLogic';
import {
  buildSeries,
  computeKpis,
  countUndated,
  customDateRange,
  defaultPeriodForReports,
  deltaPercent,
  distinctValues,
  filterReports,
  groupBy,
  indicatorWindow,
  isDelayed,
  reportDate,
  sparklinePoints,
  DEFAULT_INDICATOR_FILTERS,
  type IndicatorFilters,
  type IndicatorPeriod,
} from '../utils/indicators';

/**
 * Power-BI-style interactive indicators, hand-rolled SVG (no chart library
 * weight): KPI cards with sparklines + previous-period deltas, line/bar/
 * donut charts with hover details and click cross-filtering, dimension
 * slicers (period/region/status/type/contractor), and a detail table that
 * follows the same filters. All numbers come from the real records.
 */

const COLORS = ['#38bdf8', '#a78bfa', '#34d399', '#fbbf24', '#f87171', '#60a5fa', '#2dd4bf', '#f472b6'];

/** Filtered-detail page size: latest 5 by default (v2.0.36), user choice persisted. */
export type DetailPageSize = 5 | 10 | 25 | 'all';
export const DETAIL_PAGE_SIZE_OPTIONS: DetailPageSize[] = [5, 10, 25, 'all'];
export const DETAIL_PAGE_SIZE_STORAGE_KEY = 'wfm_indicators_detail_page_size_v1';
export const DEFAULT_DETAIL_PAGE_SIZE: DetailPageSize = 5;

export function parseDetailPageSize(raw: unknown): DetailPageSize {
  if (raw === 'all') return 'all';
  const n = typeof raw === 'number' ? raw : Number(raw);
  return n === 10 || n === 25 ? n : DEFAULT_DETAIL_PAGE_SIZE;
}

export function loadDetailPageSize(): DetailPageSize {
  try {
    return parseDetailPageSize(localStorage.getItem(DETAIL_PAGE_SIZE_STORAGE_KEY));
  } catch {
    return DEFAULT_DETAIL_PAGE_SIZE;
  }
}

export function saveDetailPageSize(size: DetailPageSize): void {
  try {
    localStorage.setItem(DETAIL_PAGE_SIZE_STORAGE_KEY, String(size));
  } catch {
    // ignore storage failures; choice still applies this session
  }
}

/** Latest first (assignment date/time, then createdAt), then page-size slice. */
export function latestDetailRows<T extends ReportRecord>(
  rows: readonly T[],
  pageSize: DetailPageSize
): T[] {
  const sorted = [...rows].sort((a, b) => {
    const byDate = (reportDate(b)?.getTime() || 0) - (reportDate(a)?.getTime() || 0);
    if (byDate !== 0) return byDate;
    const byTime = String(b.assignmentTime || '').localeCompare(String(a.assignmentTime || ''));
    if (byTime !== 0) return byTime;
    return String(b.createdAt || '').localeCompare(String(a.createdAt || ''));
  });
  return pageSize === 'all' ? sorted : sorted.slice(0, pageSize);
}

function formatDay(time: number): string {
  const date = new Date(time);
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${pad(date.getDate())}-${pad(date.getMonth() + 1)}-${date.getFullYear()}`;
}

interface Props {
  reports: ReportRecord[];
  thresholdMinutes: number;
  isEn: boolean;
  isDarkMode?: boolean;
  /** Template-following nouns (عدادات/عملاء/بلاغات…) for every label. */
  nouns?: import('../utils/analyticsLabels').AnalyticsNouns;
}

export const InteractiveIndicators: React.FC<Props> = ({
  reports,
  thresholdMinutes,
  isEn,
  nouns,
}) => {
  const nounPlural = nouns ? (isEn ? nouns.pluralEn : nouns.pluralAr) : (isEn ? 'Reports' : 'البلاغات');
  const nounSingular = nouns ? (isEn ? nouns.singularEn : nouns.singularAr) : (isEn ? 'report' : 'بلاغ');
  const categoryLabel = nouns ? (isEn ? nouns.categoryEn : nouns.categoryAr) : (isEn ? 'Report type' : 'نوع البلاغ');
  const [filters, setFilters] = useState<IndicatorFilters>(DEFAULT_INDICATOR_FILTERS);
  // Null until the user picks a period: the default adapts to the data
  // (30 days anchored at the newest report, widened when that would show
  // only a sliver — or nothing) instead of zeroing older datasets. It also
  // keeps adapting while reports load asynchronously, until first touched.
  const [periodChoice, setPeriodChoice] = useState<IndicatorPeriod | null>(null);
  const [hover, setHover] = useState<string | null>(null);
  const [detailPageSize, setDetailPageSize] = useState<DetailPageSize>(() =>
    loadDetailPageSize()
  );

  const smartPeriod = useMemo(() => defaultPeriodForReports(reports), [reports]);
  const effectiveFilters = useMemo<IndicatorFilters>(
    () => ({ ...filters, periodDays: periodChoice ?? smartPeriod }),
    [filters, periodChoice, smartPeriod]
  );
  const periodDays = effectiveFilters.periodDays;
  const customRange = useMemo(
    () => customDateRange(filters.dateFrom, filters.dateTo),
    [filters.dateFrom, filters.dateTo]
  );
  const window_ = useMemo(
    () => indicatorWindow(reports, effectiveFilters),
    [reports, effectiveFilters]
  );
  const current = useMemo(
    () => filterReports(reports, effectiveFilters, thresholdMinutes, window_, 'current'),
    [reports, effectiveFilters, thresholdMinutes, window_]
  );
  const previous = useMemo(
    () =>
      window_.hasPrevious
        ? filterReports(reports, effectiveFilters, thresholdMinutes, window_, 'previous')
        : [],
    [reports, effectiveFilters, thresholdMinutes, window_]
  );
  // Undated reports are excluded from a bounded period by definition; count
  // them visibly instead of letting them silently disappear.
  const undatedCount = useMemo(
    () => countUndated(reports, effectiveFilters, thresholdMinutes),
    [reports, effectiveFilters, thresholdMinutes]
  );
  const kpis = useMemo(() => computeKpis(current, thresholdMinutes), [current, thresholdMinutes]);
  const prevKpis = useMemo(
    () => (window_.hasPrevious ? computeKpis(previous, thresholdMinutes) : null),
    [previous, thresholdMinutes, window_.hasPrevious]
  );
  const series = useMemo(
    () => buildSeries(current, window_, customRange ? customRange.days : periodDays, thresholdMinutes, isEn),
    [current, window_, customRange, periodDays, thresholdMinutes, isEn]
  );
  const byLocation = useMemo(
    () => groupBy(current, 'location', thresholdMinutes),
    [current, thresholdMinutes]
  );
  const byType = useMemo(
    () => groupBy(current, 'reportType', thresholdMinutes),
    [current, thresholdMinutes]
  );
  const locations = useMemo(() => distinctValues(reports, 'location'), [reports]);
  const types = useMemo(() => distinctValues(reports, 'reportType'), [reports]);
  const contractors = useMemo(() => distinctValues(reports, 'contractor'), [reports]);

  const set = (patch: Partial<IndicatorFilters>) => {
    if (patch.periodDays !== undefined) {
      setPeriodChoice(patch.periodDays);
      // Picking a preset period leaves the custom date range.
      patch = { ...patch, dateFrom: '', dateTo: '' };
    }
    setFilters((prev) => ({ ...prev, ...patch }));
  };
  const resetFilters = () => {
    setFilters(DEFAULT_INDICATOR_FILTERS);
    setPeriodChoice(null);
  };
  const crossFilter = (patch: Partial<IndicatorFilters>) => {
    // Clicking the active slice again clears it (Power BI behavior).
    setFilters((prev) => {
      const next = { ...prev };
      for (const [key, value] of Object.entries(patch)) {
        const k = key as keyof IndicatorFilters;
        (next as Record<string, unknown>)[k] =
          prev[k] === value ? DEFAULT_INDICATOR_FILTERS[k] : value;
      }
      return next;
    });
  };

  const activeChips: Array<{ label: string; clear: () => void }> = [];
  if (customRange)
    activeChips.push({
      label: `${isEn ? 'From' : 'من'} ${formatDay(customRange.window.start)} ${isEn ? 'to' : 'إلى'} ${formatDay(customRange.window.end)}`,
      clear: () => set({ dateFrom: '', dateTo: '' }),
    });
  if (filters.location)
    activeChips.push({ label: filters.location, clear: () => set({ location: '' }) });
  if (filters.reportType)
    activeChips.push({ label: filters.reportType, clear: () => set({ reportType: '' }) });
  if (filters.contractor)
    activeChips.push({ label: filters.contractor, clear: () => set({ contractor: '' }) });
  if (filters.status !== 'all')
    activeChips.push({
      label:
        filters.status === 'delayed'
          ? isEn
            ? 'Delayed'
            : 'متأخر'
          : isEn
            ? 'On time'
            : 'ضمن الوقت',
      clear: () => set({ status: 'all' }),
    });

  const kpiCards = [
    {
      id: 'total',
      label: isEn ? `Total ${nounPlural.toLowerCase()}` : `إجمالي ${nounPlural}`,
      value: String(kpis.total),
      delta: deltaPercent(kpis.total, prevKpis ? prevKpis.total : null),
      spark: series.map((p) => p.total),
      icon: BarChart3,
      color: COLORS[0],
      goodWhenUp: null as boolean | null,
    },
    {
      id: 'rate',
      label: isEn ? 'On-time rate' : 'نسبة الالتزام',
      value: kpis.onTimeRate === null ? '—' : `${kpis.onTimeRate}%`,
      delta: deltaPercent(kpis.onTimeRate, prevKpis ? prevKpis.onTimeRate : null),
      spark: series.map((p) => (p.total ? Math.round((p.onTime / p.total) * 100) : 0)),
      icon: Gauge,
      color: COLORS[2],
      goodWhenUp: true,
    },
    {
      id: 'delayed',
      label: isEn ? 'Delayed' : 'المتأخرة',
      value: String(kpis.delayed),
      delta: deltaPercent(kpis.delayed, prevKpis ? prevKpis.delayed : null),
      spark: series.map((p) => p.delayed),
      icon: Clock3,
      color: COLORS[4],
      goodWhenUp: false,
    },
    {
      id: 'avg',
      label: isEn ? 'Avg assignment delay' : 'متوسط تأخير الإسناد',
      value: kpis.avgDelayMinutes === null ? '—' : `${kpis.avgDelayMinutes} ${isEn ? 'm' : 'د'}`,
      delta: deltaPercent(kpis.avgDelayMinutes, prevKpis ? prevKpis.avgDelayMinutes : null),
      spark: series.map((p) => p.delayed),
      icon: Timer,
      color: COLORS[1],
      goodWhenUp: false,
    },
  ];

  const maxSeries = Math.max(1, ...series.map((p) => p.total));
  const linePoints = sparklinePoints(series.map((p) => p.total), 560, 150);
  const donutTotal = byType.reduce((sum, g) => sum + g.total, 0) || 1;
  let donutOffset = 0;
  const donutSlices = byType.map((slice, idx) => {
    const fraction = slice.total / donutTotal;
    const dash = `${fraction * 100} ${100 - fraction * 100}`;
    const offset = 25 - donutOffset * 100;
    donutOffset += fraction;
    return { ...slice, color: COLORS[idx % COLORS.length], dash, offset };
  });

  const sortedRows = useMemo(
    () => latestDetailRows(current, 'all'),
    [current]
  );
  const visibleRows = useMemo(
    () =>
      detailPageSize === 'all'
        ? sortedRows
        : sortedRows.slice(0, detailPageSize),
    [sortedRows, detailPageSize]
  );
  const chooseDetailPageSize = (size: DetailPageSize) => {
    setDetailPageSize(size);
    saveDetailPageSize(size);
  };

  const selectClass =
    'min-h-[38px] rounded-xl border border-slate-300/80 bg-white/85 px-2.5 py-1.5 text-xs font-semibold text-slate-800 focus:border-sky-400 focus:outline-none dark:border-slate-700 dark:bg-slate-900/80 dark:text-slate-100';
  const cardClass =
    'glass-surface rounded-[1.5rem] p-4 shadow-sm transition hover:shadow-md';

  return (
    <section
      data-testid="interactive-indicators"
      className="space-y-4 rounded-[1.75rem] border border-sky-400/25 bg-gradient-to-br from-sky-500/[0.07] via-transparent to-violet-500/[0.08] p-3 sm:p-5"
      aria-label={isEn ? 'Interactive indicators' : 'المؤشرات التفاعلية'}
    >
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 className="flex items-center gap-2 text-base font-extrabold text-slate-900 dark:text-white">
          <span className="flex h-9 w-9 items-center justify-center rounded-xl bg-gradient-to-br from-sky-500 via-indigo-500 to-violet-500 text-white shadow">
            <LayoutDashboard className="h-5 w-5" />
          </span>
          {isEn ? 'Interactive indicators' : 'المؤشرات التفاعلية'}
          <span className="rounded-full bg-sky-500/15 px-2 py-0.5 text-[10px] font-bold text-sky-700 dark:text-sky-300">
            {current.length} / {reports.length}
          </span>
        </h2>
        <button
          type="button"
          data-testid="indicators-reset-btn"
          onClick={resetFilters}
          className="glass-subtle inline-flex items-center gap-1.5 rounded-xl px-3 py-2 text-xs font-bold text-slate-700 dark:text-slate-200"
        >
          <RotateCcw className="h-3.5 w-3.5" />
          {isEn ? 'Reset filters' : 'إعادة تعيين الفلاتر'}
        </button>
      </div>

      {/* Slicers */}
      <div className="flex flex-wrap items-center gap-2" data-testid="indicators-slicers">
        <span className="inline-flex items-center gap-1 text-xs font-extrabold text-slate-500 dark:text-slate-400">
          <Filter className="h-3.5 w-3.5" />
          {isEn ? 'Filters' : 'الفلاتر'}
        </span>
        <div className="glass-subtle inline-flex rounded-xl p-1" role="group" aria-label={isEn ? 'Period' : 'الفترة'}>
          {([7, 30, 90, 0] as IndicatorPeriod[]).map((days) => (
            <button
              key={days}
              type="button"
              data-testid={`indicators-period-${days}`}
              onClick={() => set({ periodDays: days })}
              className={`rounded-lg px-2.5 py-1.5 text-[11px] font-extrabold ${
                !customRange && periodDays === days
                  ? 'bg-gradient-to-l from-sky-500 to-violet-500 text-white shadow'
                  : 'text-slate-600 dark:text-slate-300'
              }`}
            >
              {days === 0 ? (isEn ? 'All' : 'الكل') : `${days} ${isEn ? 'days' : 'يوم'}`}
            </button>
          ))}
        </div>
        <div
          className="glass-subtle inline-flex flex-wrap items-center gap-1.5 rounded-xl px-2 py-1"
          data-testid="indicators-custom-range"
          role="group"
          aria-label={isEn ? 'Custom date range' : 'فترة مخصصة بالتاريخ'}
        >
          <label className="inline-flex items-center gap-1 text-[11px] font-extrabold text-slate-600 dark:text-slate-300">
            {isEn ? 'From' : 'من يوم'}
            <input
              type="date"
              data-testid="indicators-date-from"
              aria-label={isEn ? 'From date' : 'من تاريخ'}
              value={filters.dateFrom}
              max={filters.dateTo || undefined}
              onChange={(e) => set({ dateFrom: e.target.value })}
              className="min-h-[32px] rounded-lg border border-slate-300/70 dark:border-slate-600 bg-transparent px-1.5 py-1 text-[11px] font-bold text-slate-800 dark:text-slate-100"
            />
          </label>
          <label className="inline-flex items-center gap-1 text-[11px] font-extrabold text-slate-600 dark:text-slate-300">
            {isEn ? 'To' : 'إلى يوم'}
            <input
              type="date"
              data-testid="indicators-date-to"
              aria-label={isEn ? 'To date' : 'إلى تاريخ'}
              value={filters.dateTo}
              min={filters.dateFrom || undefined}
              onChange={(e) => set({ dateTo: e.target.value })}
              className="min-h-[32px] rounded-lg border border-slate-300/70 dark:border-slate-600 bg-transparent px-1.5 py-1 text-[11px] font-bold text-slate-800 dark:text-slate-100"
            />
          </label>
          {(filters.dateFrom || filters.dateTo) && (
            <button
              type="button"
              data-testid="indicators-date-clear"
              onClick={() => set({ dateFrom: '', dateTo: '' })}
              className="inline-flex items-center gap-0.5 rounded-lg px-1.5 py-1 text-[11px] font-extrabold text-violet-700 dark:text-violet-300"
            >
              <X className="h-3 w-3" />
              {isEn ? 'Clear' : 'مسح'}
            </button>
          )}
          {Boolean(filters.dateFrom) !== Boolean(filters.dateTo) && (
            <span className="text-[10px] font-bold text-amber-700 dark:text-amber-300" data-testid="indicators-date-hint">
              {isEn ? 'Pick both dates to apply' : 'اختر التاريخين للتطبيق'}
            </span>
          )}
        </div>
        <select
          data-testid="indicators-location-filter"
          aria-label={isEn ? 'Region / location' : 'المنطقة / الموقع'}
          className={selectClass}
          value={filters.location}
          onChange={(e) => set({ location: e.target.value })}
        >
          <option value="">{isEn ? 'All regions' : 'كل المناطق'}</option>
          {locations.map((location) => (
            <option key={location} value={location}>
              {location}
            </option>
          ))}
        </select>
        <select
          data-testid="indicators-status-filter"
          aria-label={isEn ? 'Status' : 'الحالة'}
          className={selectClass}
          value={filters.status}
          onChange={(e) => set({ status: e.target.value as IndicatorFilters['status'] })}
        >
          <option value="all">{isEn ? 'All statuses' : 'كل الحالات'}</option>
          <option value="onTime">{isEn ? 'On time' : 'ضمن الوقت'}</option>
          <option value="delayed">{isEn ? 'Delayed' : 'متأخر'}</option>
        </select>
        <select
          data-testid="indicators-type-filter"
          aria-label={categoryLabel}
          className={selectClass}
          value={filters.reportType}
          onChange={(e) => set({ reportType: e.target.value })}
        >
          <option value="">{isEn ? 'All types' : 'كل الأنواع'}</option>
          {types.map((type) => (
            <option key={type} value={type}>
              {type}
            </option>
          ))}
        </select>
        <select
          data-testid="indicators-contractor-filter"
          aria-label={isEn ? 'Contractor' : 'المقاول'}
          className={selectClass}
          value={filters.contractor}
          onChange={(e) => set({ contractor: e.target.value })}
        >
          <option value="">{isEn ? 'All contractors' : 'كل المقاولين'}</option>
          {contractors.map((contractor) => (
            <option key={contractor} value={contractor}>
              {contractor}
            </option>
          ))}
        </select>
        {activeChips.map((chip) => (
          <button
            key={chip.label}
            type="button"
            onClick={chip.clear}
            className="inline-flex items-center gap-1 rounded-full bg-violet-500/15 px-2.5 py-1 text-[11px] font-extrabold text-violet-700 dark:text-violet-300"
          >
            {chip.label}
            <X className="h-3 w-3" />
          </button>
        ))}
      </div>

      {/* What period is actually shown (anchored at the newest report, not
          necessarily today) and how many reports have no usable date. */}
      <div className="flex flex-wrap items-center gap-2 text-[11px] font-bold">
        <span
          data-testid="indicators-period-range"
          className="rounded-full bg-sky-500/10 px-2.5 py-1 text-sky-700 dark:text-sky-300"
        >
          {customRange
            ? `${isEn ? 'Period' : 'الفترة'}: ${isEn ? 'from' : 'من'} ${formatDay(window_.start)} ${isEn ? 'to' : 'إلى'} ${formatDay(window_.end)} (${customRange.days} ${isEn ? 'days' : 'يوم'})`
            : periodDays === 0
              ? isEn
                ? 'Showing all periods'
                : 'عرض كل الفترات'
              : `${isEn ? 'Period' : 'الفترة'}: ${formatDay(window_.start)} ← ${formatDay(window_.end)} (${isEn ? `last ${periodDays} days up to the newest ${nounSingular}` : `آخر ${periodDays} يوماً حتى أحدث ${nounSingular}`})`}
        </span>
        {undatedCount > 0 && (
          <span
            data-testid="indicators-undated-count"
            className="inline-flex items-center gap-1.5 rounded-full bg-amber-500/15 px-2.5 py-1 text-amber-700 dark:text-amber-300"
          >
            {isEn
              ? `${undatedCount} ${nounPlural.toLowerCase()} have no valid date`
              : `${undatedCount} ${nounSingular} بلا تاريخ صالح`}
            {customRange || periodDays !== 0 ? (
              <>
                <span className="font-semibold opacity-80">
                  {isEn ? '(not counted in this period)' : '(غير محسوب في هذه الفترة)'}
                </span>
                <button
                  type="button"
                  data-testid="indicators-undated-show-all"
                  onClick={() => set({ periodDays: 0 })}
                  className="rounded-full bg-amber-500/25 px-2 py-0.5 font-extrabold underline-offset-2 hover:underline"
                >
                  {isEn ? 'Show all' : 'عرض الكل'}
                </button>
              </>
            ) : (
              <span className="font-semibold opacity-80">
                {isEn ? '(included in the totals)' : '(محسوب في الإجمالي)'}
              </span>
            )}
          </span>
        )}
      </div>

      {reports.length > 0 && current.length === 0 && (
        <div
          data-testid="indicators-empty-state"
          className="flex flex-wrap items-center gap-2 rounded-2xl border border-amber-400/40 bg-amber-500/10 px-3 py-2.5 text-xs font-bold text-amber-800 dark:text-amber-200"
        >
          <span>
            {isEn
              ? `No ${nounPlural.toLowerCase()} match these filters, although ${reports.length} exist.`
              : `لا ${nounPlural} مطابقة لهذه الفلاتر رغم وجود ${reports.length} ${nounSingular}.`}
          </span>
          <button
            type="button"
            onClick={resetFilters}
            className="rounded-full bg-amber-500/25 px-2.5 py-1 font-extrabold underline-offset-2 hover:underline"
          >
            {isEn ? 'Reset filters' : 'إعادة تعيين الفلاتر'}
          </button>
          {(customRange || periodDays !== 0) && (
            <button
              type="button"
              onClick={() => set({ periodDays: 0 })}
              className="rounded-full bg-amber-500/25 px-2.5 py-1 font-extrabold underline-offset-2 hover:underline"
            >
              {isEn ? 'Show all periods' : 'عرض كل الفترات'}
            </button>
          )}
        </div>
      )}

      {/* KPI cards with sparklines + previous-period deltas */}
      <div className="grid grid-cols-2 gap-3 xl:grid-cols-4" data-testid="indicators-kpi-grid">
        {kpiCards.map((card) => {
          const Icon = card.icon;
          const deltaGood =
            card.delta === null || card.goodWhenUp === null
              ? null
              : card.delta === 0
                ? null
                : card.delta > 0 === card.goodWhenUp;
          return (
            <article key={card.id} className={cardClass} data-testid={`indicators-kpi-${card.id}`}>
              <div className="flex items-start justify-between gap-2">
                <div>
                  <p className="text-[11px] font-bold text-slate-500 dark:text-slate-400">
                    {card.label}
                  </p>
                  <p className="font-mono-num mt-1 text-2xl font-black text-slate-900 dark:text-white">
                    {card.value}
                  </p>
                </div>
                <span
                  className="flex h-9 w-9 items-center justify-center rounded-xl text-white"
                  style={{ background: `linear-gradient(135deg, ${card.color}, #6366f1)` }}
                >
                  <Icon className="h-4.5 w-4.5" />
                </span>
              </div>
              <svg viewBox="0 0 100 32" className="mt-2 h-8 w-full" preserveAspectRatio="none" aria-hidden="true">
                <polyline
                  points={sparklinePoints(card.spark)}
                  fill="none"
                  stroke={card.color}
                  strokeWidth="2.5"
                  strokeLinejoin="round"
                  strokeLinecap="round"
                />
              </svg>
              <p className="mt-1 flex items-center gap-1 text-[11px] font-bold">
                {card.delta === null ? (
                  <span className="text-slate-400">
                    {isEn ? 'No previous period to compare' : 'لا فترة سابقة للمقارنة'}
                  </span>
                ) : (
                  <>
                    <span
                      className={
                        deltaGood === null
                          ? 'text-slate-500'
                          : deltaGood
                            ? 'text-emerald-600 dark:text-emerald-400'
                            : 'text-rose-600 dark:text-rose-400'
                      }
                    >
                      {card.delta > 0 ? (
                        <ArrowUpRight className="inline h-3.5 w-3.5" />
                      ) : (
                        <ArrowDownRight className="inline h-3.5 w-3.5" />
                      )}
                      <span className="font-mono-num">
                        {card.delta > 0 ? '+' : ''}
                        {card.delta}%
                      </span>
                    </span>
                    <span className="font-semibold text-slate-400">
                      {isEn ? 'vs previous period' : 'مقابل الفترة السابقة'}
                    </span>
                  </>
                )}
              </p>
            </article>
          );
        })}
      </div>

      {/* Charts row */}
      <div className="grid gap-3 xl:grid-cols-5">
        {/* Line / area trend */}
        <article className={`${cardClass} xl:col-span-3`} data-testid="indicators-trend-chart">
          <h3 className="text-sm font-extrabold text-slate-800 dark:text-slate-100">
            {isEn ? `${nounPlural} trend` : `اتجاه ${nounPlural}`}
          </h3>
          <p className="min-h-[18px] text-[11px] font-semibold text-sky-600 dark:text-sky-300">
            {hover || (isEn ? 'Hover a point for details' : 'مرّر فوق نقطة للتفاصيل')}
          </p>
          <svg viewBox="0 0 560 150" className="h-44 w-full" role="img" aria-label={isEn ? 'Trend chart' : 'رسم الاتجاه'}>
            {[0.25, 0.5, 0.75].map((ratio) => (
              <line
                key={ratio}
                x1="0"
                x2="560"
                y1={150 * ratio}
                y2={150 * ratio}
                stroke="currentColor"
                strokeOpacity="0.12"
                className="text-slate-500"
              />
            ))}
            <polygon
              points={`0,150 ${linePoints} 560,150`}
              fill="url(#indicatorsArea)"
              opacity="0.85"
            />
            <defs>
              <linearGradient id="indicatorsArea" x1="0" y1="0" x2="0" y2="1">
                <stop offset="0%" stopColor="#38bdf8" stopOpacity="0.45" />
                <stop offset="100%" stopColor="#a78bfa" stopOpacity="0.05" />
              </linearGradient>
            </defs>
            <polyline
              points={linePoints}
              fill="none"
              stroke="#38bdf8"
              strokeWidth="3"
              strokeLinejoin="round"
              strokeLinecap="round"
            />
            {series.map((point, idx) => {
              const x = series.length > 1 ? (idx / (series.length - 1)) * 560 : 280;
              const y = 150 - 3 - (point.total / maxSeries) * 144;
              return (
                <circle
                  key={point.start}
                  cx={x}
                  cy={y}
                  r="7"
                  fill="transparent"
                  className="cursor-pointer"
                  onMouseEnter={() =>
                    setHover(
                      `${point.label}: ${point.total} ${isEn ? nounPlural.toLowerCase() : nounSingular} · ${point.onTime} ${isEn ? 'on time' : 'ضمن الوقت'} · ${point.delayed} ${isEn ? 'delayed' : 'متأخر'}`
                    )
                  }
                  onMouseLeave={() => setHover(null)}
                >
                  <title>{`${point.label}: ${point.total}`}</title>
                </circle>
              );
            })}
          </svg>
          <div className="flex justify-between text-[10px] font-semibold text-slate-400">
            <span>{series[0]?.label}</span>
            <span>{series[series.length - 1]?.label}</span>
          </div>
        </article>

        {/* Donut by type (cross-filter) */}
        <article className={`${cardClass} xl:col-span-2`} data-testid="indicators-donut-chart">
          <h3 className="text-sm font-extrabold text-slate-800 dark:text-slate-100">
            {isEn ? `By ${categoryLabel.toLowerCase()}` : `حسب ${categoryLabel}`}
            <span className="ms-1.5 text-[10px] font-semibold text-slate-400">
              {isEn ? '(click to filter)' : '(انقر للفلترة)'}
            </span>
          </h3>
          <div className="mt-2 flex items-center gap-4">
            <svg viewBox="0 0 42 42" className="h-32 w-32 shrink-0 -rotate-90" role="img" aria-label={isEn ? 'Donut chart' : 'رسم دائري'}>
              <circle cx="21" cy="21" r="15.915" fill="none" stroke="currentColor" strokeOpacity="0.1" strokeWidth="6" className="text-slate-500" />
              {donutSlices.map((slice) => (
                <circle
                  key={slice.key}
                  cx="21"
                  cy="21"
                  r="15.915"
                  fill="none"
                  stroke={slice.color}
                  strokeWidth={filters.reportType === slice.key ? 8 : 6}
                  strokeDasharray={slice.dash}
                  strokeDashoffset={slice.offset}
                  className="cursor-pointer transition-all hover:opacity-80"
                  onClick={() => crossFilter({ reportType: slice.key })}
                  onMouseEnter={() =>
                    setHover(`${slice.label}: ${slice.total} (${slice.share}%)`)
                  }
                  onMouseLeave={() => setHover(null)}
                >
                  <title>{`${slice.label}: ${slice.total}`}</title>
                </circle>
              ))}
            </svg>
            <ul className="min-w-0 flex-1 space-y-1.5">
              {donutSlices.map((slice) => (
                <li key={slice.key}>
                  <button
                    type="button"
                    onClick={() => crossFilter({ reportType: slice.key })}
                    className={`flex w-full items-center gap-2 rounded-lg px-2 py-1 text-start text-xs font-bold ${
                      filters.reportType === slice.key
                        ? 'bg-sky-500/15 text-sky-700 dark:text-sky-300'
                        : 'text-slate-600 hover:bg-slate-500/10 dark:text-slate-300'
                    }`}
                  >
                    <span className="h-2.5 w-2.5 shrink-0 rounded-full" style={{ background: slice.color }} />
                    <span className="min-w-0 flex-1 truncate">{slice.label}</span>
                    <span className="font-mono-num shrink-0">
                      {slice.total} · {slice.share}%
                    </span>
                  </button>
                </li>
              ))}
              {donutSlices.length === 0 && (
                <li className="text-xs text-slate-400">{isEn ? 'No data in this filter.' : 'لا بيانات ضمن هذه الفلاتر.'}</li>
              )}
            </ul>
          </div>
        </article>
      </div>

      {/* Bars by region (cross-filter) */}
      <article className={cardClass} data-testid="indicators-bars-chart">
        <h3 className="text-sm font-extrabold text-slate-800 dark:text-slate-100">
          {isEn ? 'By region / location' : 'حسب المنطقة / الموقع'}
          <span className="ms-1.5 text-[10px] font-semibold text-slate-400">
            {isEn ? '(click a bar to filter)' : '(انقر عموداً للفلترة)'}
          </span>
        </h3>
        <div className="mt-3 space-y-2">
          {byLocation.map((slice, idx) => {
            const max = Math.max(1, ...byLocation.map((g) => g.total));
            const active = filters.location === slice.key;
            return (
              <button
                key={slice.key}
                type="button"
                data-testid={`indicators-bar-${slice.key}`}
                onClick={() => crossFilter({ location: slice.key })}
                onMouseEnter={() =>
                  setHover(
                    `${slice.label}: ${slice.total} ${isEn ? nounPlural.toLowerCase() : nounSingular} · ${slice.delayed} ${isEn ? 'delayed' : 'متأخر'} · ${slice.share}%`
                  )
                }
                onMouseLeave={() => setHover(null)}
                className={`grid w-full grid-cols-[7rem_1fr_4.5rem] items-center gap-2 rounded-xl px-2 py-1.5 text-start text-xs font-bold ${
                  active ? 'bg-sky-500/15' : 'hover:bg-slate-500/[0.07]'
                }`}
              >
                <span className="truncate text-slate-700 dark:text-slate-200">{slice.label}</span>
                <span className="relative h-5 overflow-hidden rounded-full bg-slate-400/15">
                  <span
                    className="absolute inset-y-0 start-0 rounded-full transition-all"
                    style={{
                      width: `${Math.max(3, (slice.total / max) * 100)}%`,
                      background: `linear-gradient(90deg, ${COLORS[idx % COLORS.length]}, #6366f1)`,
                    }}
                  />
                  {slice.delayed > 0 && (
                    <span
                      className="absolute inset-y-0 end-0 bg-rose-500/70"
                      style={{ width: `${(slice.delayed / max) * 100}%` }}
                    />
                  )}
                </span>
                <span className="font-mono-num text-end text-slate-600 dark:text-slate-300">
                  {slice.total} · {slice.share}%
                </span>
              </button>
            );
          })}
          {byLocation.length === 0 && (
            <p className="text-xs text-slate-400">{isEn ? 'No data in this filter.' : 'لا بيانات ضمن هذه الفلاتر.'}</p>
          )}
        </div>
      </article>

      {/* Detail table linked to filters */}
      <article className={`${cardClass} overflow-hidden !p-0`} data-testid="indicators-detail-table">
        <div className="flex flex-wrap items-center justify-between gap-2 p-4 pb-2">
          <h3 className="text-sm font-extrabold text-slate-800 dark:text-slate-100">
            {isEn ? 'Filtered detail' : 'التفاصيل المفلترة'}
            <span className="font-mono-num ms-2 text-xs font-bold text-sky-600 dark:text-sky-300">
              {sortedRows.length}
            </span>
          </h3>
          <div
            className="flex items-center gap-1.5"
            role="group"
            aria-label={isEn ? 'Rows shown' : 'عدد المعروض'}
            data-testid="indicators-detail-page-size"
          >
            <span className="text-[11px] font-bold text-slate-500 dark:text-slate-400">
              {isEn ? 'Show' : 'المعروض'}
            </span>
            {DETAIL_PAGE_SIZE_OPTIONS.map((size) => (
              <button
                key={String(size)}
                type="button"
                data-testid={`indicators-detail-size-${size}`}
                aria-pressed={detailPageSize === size}
                onClick={() => chooseDetailPageSize(size)}
                className={`rounded-xl px-2.5 py-1.5 text-[11px] font-extrabold transition ${
                  detailPageSize === size
                    ? 'bg-sky-500 text-white shadow'
                    : 'glass-subtle text-slate-700 dark:text-slate-200 hover:opacity-90'
                }`}
              >
                {size === 'all' ? (isEn ? 'All' : 'الكل') : size}
              </button>
            ))}
          </div>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full min-w-[640px] text-start text-xs">
            <thead>
              <tr className="bg-slate-500/[0.08] text-slate-500 dark:text-slate-400">
                <th className="px-3 py-2 text-start font-extrabold">{isEn ? 'Date' : 'التاريخ'}</th>
                <th className="px-3 py-2 text-start font-extrabold">{isEn ? 'Work order' : 'أمر العمل'}</th>
                <th className="px-3 py-2 text-start font-extrabold">{isEn ? 'Type' : 'النوع'}</th>
                <th className="px-3 py-2 text-start font-extrabold">{isEn ? 'Region' : 'المنطقة'}</th>
                <th className="px-3 py-2 text-start font-extrabold">{isEn ? 'Contractor' : 'المقاول'}</th>
                <th className="px-3 py-2 text-start font-extrabold">{isEn ? 'Delay' : 'التأخير'}</th>
                <th className="px-3 py-2 text-start font-extrabold">{isEn ? 'Status' : 'الحالة'}</th>
              </tr>
            </thead>
            <tbody>
              {visibleRows.map((report) => {
                const delayed = isDelayed(report, thresholdMinutes);
                return (
                  <tr
                    key={report.id}
                    className="border-t border-slate-400/10 text-slate-700 hover:bg-sky-500/[0.06] dark:text-slate-200"
                  >
                    <td className="font-mono-num px-3 py-2">{report.assignmentDate || report.operationDate || '—'}</td>
                    <td className="font-mono-num px-3 py-2">{report.workOrder || '—'}</td>
                    <td className="px-3 py-2">{report.reportType || '—'}</td>
                    <td className="px-3 py-2">{report.location || '—'}</td>
                    <td className="px-3 py-2">{report.contractor || '—'}</td>
                    <td className="font-mono-num px-3 py-2">
                      {report.assignmentDelayMinutes} {isEn ? 'm' : 'د'}
                    </td>
                    <td className="px-3 py-2">
                      <span
                        className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[10px] font-extrabold ${
                          delayed
                            ? 'bg-rose-500/15 text-rose-700 dark:text-rose-300'
                            : 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300'
                        }`}
                      >
                        <CheckCircle2 className="h-3 w-3" />
                        {delayed ? (isEn ? 'Delayed' : 'متأخر') : isEn ? 'On time' : 'ضمن الوقت'}
                      </span>
                    </td>
                  </tr>
                );
              })}
              {visibleRows.length === 0 && (
                <tr>
                  <td colSpan={7} className="px-3 py-8 text-center text-slate-400">
                    {isEn ? `No ${nounPlural.toLowerCase()} match these filters.` : `لا ${nounPlural} مطابقة لهذه الفلاتر.`}
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </article>
    </section>
  );
};

export default InteractiveIndicators;
