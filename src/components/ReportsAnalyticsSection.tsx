import React, { useMemo, useRef, useState } from 'react';
import {
  Area,
  AreaChart,
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  ComposedChart,
  Legend,
  Line,
  LineChart,
  Pie,
  PieChart,
  PolarAngleAxis,
  PolarGrid,
  PolarRadiusAxis,
  Radar,
  RadarChart,
  ReferenceLine,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { Download } from 'lucide-react';
import {
  buildContractorPerformanceComparison,
  buildMonthlyOnTimeVsDelayedChartData,
  buildMonthlyReportTypeChartData,
  buildSummaryBreakdown,
  formatArabicMonthLabel,
  type ReportRecord,
} from '../utils/reportLogic';
import {
  downloadDataUrl,
  renderChartElementToDataUrl,
  type ChartImageFormat,
} from '../utils/chartExport';
import type { PendingSaveFileRequest } from './SaveFileAsModal';

interface ReportsAnalyticsSectionProps {
  reports: ReportRecord[];
  selectedMonth: string;
  maxDelayThreshold?: number;
  isDarkMode?: boolean;
  onRequestSaveFile?: (request: PendingSaveFileRequest) => void;
}

type MonthlyChartShape =
  | 'grouped_bar'
  | 'stacked_bar'
  | 'composed'
  | 'line'
  | 'area'
  | 'pie'
  | 'radar';
type BreakdownViewMode = 'bars' | 'donut';
type ContractorMetricMode = 'sla' | 'avg_delay' | 'rates';

const CHART_SHAPE_OPTIONS: Array<{ id: MonthlyChartShape; label: string }> = [
  { id: 'grouped_bar', label: 'أعمدة متجاورة' },
  { id: 'stacked_bar', label: 'أعمدة مكدسة' },
  { id: 'composed', label: 'مركب' },
  { id: 'line', label: 'خطي' },
  { id: 'area', label: 'مساحي' },
  { id: 'pie', label: 'دائري' },
  { id: 'radar', label: 'راداري' },
];

const CHART_PALETTE_LIGHT = [
  '#1E3A5F',
  '#0F766E',
  '#2563EB',
  '#D97706',
  '#7C3AED',
  '#DC2626',
  '#475569',
];

const CHART_PALETTE_DARK = [
  '#38BDF8',
  '#2DD4BF',
  '#60A5FA',
  '#FBBF24',
  '#A78BFA',
  '#F87171',
  '#94A3B8',
];

const STATUS_BAR_COLOR: Record<string, string> = {
  'مكتمل التوثيق (قبل وبعد)': 'bg-emerald-600 dark:bg-emerald-500',
  'توثيق جزئي (صورة واحدة)': 'bg-amber-600 dark:bg-amber-500',
  'لا يوجد صوره': 'bg-slate-600 dark:bg-slate-500',
};

const STATUS_PIE_COLOR: Record<string, string> = {
  'مكتمل التوثيق (قبل وبعد)': '#10B981',
  'توثيق جزئي (صورة واحدة)': '#F59E0B',
  'لا يوجد صوره': '#64748B',
};

export const ReportsAnalyticsSection: React.FC<ReportsAnalyticsSectionProps> = ({
  reports,
  selectedMonth,
  maxDelayThreshold = 15,
  isDarkMode = false,
  onRequestSaveFile,
}) => {
  const effectiveThreshold = maxDelayThreshold > 0 ? maxDelayThreshold : 15;
  const [groupBy, setGroupBy] = useState<'status' | 'contractor'>('status');
  const [scope, setScope] = useState<'all' | 'month'>('all');
  const [chartShape, setChartShape] = useState<MonthlyChartShape>('grouped_bar');
  const [breakdownView, setBreakdownView] = useState<BreakdownViewMode>('bars');
  const [contractorMetric, setContractorMetric] =
    useState<ContractorMetricMode>('sla');
  const [comparisonYear, setComparisonYear] = useState<string>(() =>
    String(new Date().getFullYear())
  );
  const [exportingKey, setExportingKey] = useState<string | null>(null);

  const mainChartRef = useRef<HTMLDivElement | null>(null);
  const contractorChartRef = useRef<HTMLDivElement | null>(null);
  const yearlyComparisonChartRef = useRef<HTMLDivElement | null>(null);

  const scopedMonth = scope === 'month' ? selectedMonth : '';
  const scopedReports = useMemo(
    () =>
      scopedMonth
        ? reports.filter((r) => r.monthYear === scopedMonth)
        : reports,
    [reports, scopedMonth]
  );

  const { data: monthlyData, reportTypes } = useMemo(
    () => buildMonthlyReportTypeChartData(scopedReports),
    [scopedReports]
  );

  const reportTypePieData = useMemo(() => {
    const counts = new Map<string, number>();
    for (const r of scopedReports) {
      const key = r.reportType.trim() || 'غير محدد';
      counts.set(key, (counts.get(key) ?? 0) + 1);
    }
    return Array.from(counts.entries())
      .map(([name, value]) => ({ name, value }))
      .sort((a, b) => b.value - a.value);
  }, [scopedReports]);

  const breakdown = useMemo(
    () => buildSummaryBreakdown(reports, groupBy, scopedMonth),
    [reports, groupBy, scopedMonth]
  );

  const contractorPerformance = useMemo(
    () =>
      buildContractorPerformanceComparison(
        reports,
        effectiveThreshold,
        scopedMonth
      ),
    [reports, effectiveThreshold, scopedMonth]
  );

  const availableYears = useMemo(() => {
    const set = new Set<string>([String(new Date().getFullYear())]);
    for (const r of reports) {
      const yr = r.monthYear?.split('-')[1];
      if (yr && /^\d{4}$/.test(yr)) set.add(yr);
    }
    return Array.from(set).sort((a, b) => b.localeCompare(a));
  }, [reports]);

  const activeComparisonYear = availableYears.includes(comparisonYear)
    ? comparisonYear
    : availableYears[0] || String(new Date().getFullYear());

  const yearlyComparisonData = useMemo(
    () =>
      buildMonthlyOnTimeVsDelayedChartData(
        reports,
        effectiveThreshold,
        activeComparisonYear
      ),
    [reports, effectiveThreshold, activeComparisonYear]
  );

  const yearlyTotals = useMemo(
    () =>
      yearlyComparisonData.reduce(
        (acc, item) => ({
          onTime: acc.onTime + item.onTimeCount,
          delayed: acc.delayed + item.delayedCount,
          total: acc.total + item.total,
        }),
        { onTime: 0, delayed: 0, total: 0 }
      ),
    [yearlyComparisonData]
  );

  const handleExportChart = async (
    key: string,
    ref: React.RefObject<HTMLDivElement | null>,
    defaultFilename: string,
    title: string,
    defaultExt: ChartImageFormat = 'png'
  ) => {
    const el = ref.current;
    if (!el) return;

    const performDownload = async (
      finalFilename: string,
      chosenExt: ChartImageFormat
    ) => {
      setExportingKey(key);
      try {
        const dataUrl = await renderChartElementToDataUrl(
          el,
          chosenExt,
          isDarkMode
        );
        downloadDataUrl(dataUrl, finalFilename);
      } finally {
        setExportingKey(null);
      }
    };

    if (onRequestSaveFile) {
      onRequestSaveFile({
        title,
        defaultFilename,
        extension: defaultExt,
        allowImageFormatToggle: true,
        onConfirm: async (finalFilename, chosenExt) => {
          const fmt: ChartImageFormat =
            chosenExt === 'jpeg' || chosenExt === 'jpg' ? 'jpeg' : 'png';
          await performDownload(finalFilename, fmt);
        },
      });
      return;
    }

    await performDownload(`${defaultFilename}.${defaultExt}`, defaultExt);
  };

  const palette = isDarkMode ? CHART_PALETTE_DARK : CHART_PALETTE_LIGHT;
  const gridStroke = isDarkMode ? '#334155' : '#E2E8F0';
  const tickColor = isDarkMode ? '#CBD5E1' : '#334155';
  const axisLineStroke = isDarkMode ? '#475569' : '#CBD5E1';

  const tooltipContentStyle: React.CSSProperties = {
    direction: 'rtl',
    textAlign: 'right',
    borderRadius: '8px',
    backgroundColor: isDarkMode ? '#0F172A' : '#FFFFFF',
    border: isDarkMode ? '1px solid #334155' : '1px solid #CBD5E1',
    color: isDarkMode ? '#F1F5F9' : '#0F172A',
    fontSize: '12px',
  };

  return (
    <section
      aria-labelledby="analytics-heading"
      className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5 space-y-6 transition-colors"
    >
      <div className="flex flex-wrap items-center justify-between gap-4 pb-4 border-b border-slate-100 dark:border-slate-800">
        <div>
          <h2
            id="analytics-heading"
            className="text-base font-bold text-slate-900 dark:text-slate-100"
          >
            التحليل الإحصائي للبلاغات شهرياً
          </h2>
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
            توزيع أعداد البلاغات حسب النوع بأشكال متعددة · إجمالي البلاغات في النطاق:{' '}
            <strong className="font-mono-num text-slate-800 dark:text-slate-200">
              {scopedReports.length}
            </strong>
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div
            role="group"
            aria-label="نطاق الإحصاء"
            className="inline-flex items-center p-1 bg-slate-100 dark:bg-slate-800 rounded-lg"
          >
            <button
              type="button"
              onClick={() => setScope('all')}
              className={`px-3 py-1 text-xs font-semibold rounded-md transition-colors whitespace-nowrap shrink-0 ${
                scope === 'all'
                  ? 'bg-white dark:bg-slate-700 text-slate-900 dark:text-slate-100 shadow-xs'
                  : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
              }`}
            >
              جميع الأشهر
            </button>
            <button
              type="button"
              onClick={() => setScope('month')}
              className={`px-3 py-1 text-xs font-semibold rounded-md transition-colors whitespace-nowrap shrink-0 ${
                scope === 'month'
                  ? 'bg-white dark:bg-slate-700 text-slate-900 dark:text-slate-100 shadow-xs'
                  : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
              }`}
            >
              شهر {selectedMonth}
            </button>
          </div>

          <div
            role="group"
            aria-label="تجميع الإجمالي حسب"
            className="inline-flex items-center p-1 bg-slate-100 dark:bg-slate-800 rounded-lg"
          >
            <button
              type="button"
              onClick={() => setGroupBy('status')}
              className={`px-3 py-1 text-xs font-semibold rounded-md transition-colors whitespace-nowrap shrink-0 ${
                groupBy === 'status'
                  ? 'bg-white dark:bg-slate-700 text-slate-900 dark:text-slate-100 shadow-xs'
                  : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
              }`}
            >
              حسب حالة الإنجاز
            </button>
            <button
              type="button"
              onClick={() => setGroupBy('contractor')}
              className={`px-3 py-1 text-xs font-semibold rounded-md transition-colors whitespace-nowrap shrink-0 ${
                groupBy === 'contractor'
                  ? 'bg-white dark:bg-slate-700 text-slate-900 dark:text-slate-100 shadow-xs'
                  : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
              }`}
            >
              حسب المقاول
            </button>
          </div>
        </div>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-stretch">
        {/* Multi-Shape Monthly Recharts Panel */}
        <div className="lg:col-span-8 flex flex-col">
          <div className="flex flex-wrap items-center justify-between gap-2 mb-3">
            <h3 className="text-sm font-bold text-slate-800 dark:text-slate-200">
              {chartShape === 'pie'
                ? 'نسب توزيع أنواع البلاغات'
                : chartShape === 'radar'
                ? 'مخطط رادار لتوزيع أنواع البلاغات'
                : 'عدد البلاغات لكل نوع بلاغ شهرياً'}
            </h3>

            <div className="flex flex-wrap items-center gap-2">
              <div
                role="group"
                aria-label="شكل الرسم البياني"
                data-testid="chart-shape-selector"
                className="inline-flex flex-wrap items-center p-1 bg-slate-100 dark:bg-slate-800 rounded-lg gap-0.5"
              >
                {CHART_SHAPE_OPTIONS.map((opt) => (
                  <button
                    key={opt.id}
                    type="button"
                    data-testid={`chart-shape-${opt.id}`}
                    onClick={() => setChartShape(opt.id)}
                    className={`px-2.5 py-1 text-[11px] font-semibold rounded-md transition-colors whitespace-nowrap shrink-0 ${
                      chartShape === opt.id
                        ? 'bg-white dark:bg-slate-700 text-[#1E3A5F] dark:text-sky-300 shadow-xs'
                        : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
                    }`}
                  >
                    {opt.label}
                  </button>
                ))}
              </div>

              <button
                type="button"
                data-testid="export-main-chart-btn"
                disabled={
                  exportingKey === 'main' ||
                  (chartShape === 'radar' || chartShape === 'pie'
                    ? reportTypePieData.length === 0
                    : monthlyData.length === 0)
                }
                onClick={() =>
                  void handleExportChart(
                    'main',
                    mainChartRef,
                    `توزيع_البلاغات_${scopedMonth || 'الكل'}`,
                    'تصدير الرسم البياني لتوزيع البلاغات'
                  )
                }
                className="inline-flex items-center gap-1.5 whitespace-nowrap rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-2.5 py-1.5 text-[11px] font-semibold text-[#1E3A5F] dark:text-sky-300 hover:bg-slate-50 dark:hover:bg-slate-700 disabled:opacity-45 transition-colors"
              >
                <Download className="w-3.5 h-3.5" aria-hidden="true" />
                {exportingKey === 'main' ? 'جاري التصدير...' : 'تصدير الرسم البياني'}
              </button>
            </div>
          </div>

          {monthlyData.length === 0 ? (
            <div className="flex-1 min-h-[280px] flex items-center justify-center rounded-lg border border-dashed border-slate-200 dark:border-slate-700 bg-slate-50/50 dark:bg-slate-800/40 text-xs text-slate-500 dark:text-slate-400">
              لا توجد بيانات كافية لعرض الرسم البياني في النطاق المختار.
            </div>
          ) : (
            <div
              ref={mainChartRef}
              dir="ltr"
              data-testid="monthly-report-chart"
              data-chart-shape={chartShape}
              className="w-full h-[310px] border border-slate-100 dark:border-slate-800 rounded-lg bg-slate-50/40 dark:bg-slate-800/40 p-3"
            >
              <ResponsiveContainer width="100%" height="100%">
                {chartShape === 'grouped_bar' || chartShape === 'stacked_bar' ? (
                  <BarChart
                    data={monthlyData}
                    margin={{ top: 12, right: 16, left: 0, bottom: 8 }}
                  >
                    <CartesianGrid strokeDasharray="3 3" stroke={gridStroke} />
                    <XAxis
                      dataKey="monthYear"
                      tickFormatter={(v) => formatArabicMonthLabel(String(v))}
                      tick={{ fill: tickColor, fontSize: 12 }}
                      axisLine={{ stroke: axisLineStroke }}
                      tickLine={false}
                    />
                    <YAxis
                      allowDecimals={false}
                      tick={{ fill: tickColor, fontSize: 12 }}
                      axisLine={{ stroke: axisLineStroke }}
                      tickLine={false}
                    />
                    <Tooltip contentStyle={tooltipContentStyle} />
                    <Legend
                      iconSize={10}
                      formatter={(value) => (
                        <span
                          style={{
                            paddingInlineStart: '6px',
                            paddingInlineEnd: '10px',
                          }}
                        >
                          {value}
                        </span>
                      )}
                      wrapperStyle={{
                        direction: 'rtl',
                        fontSize: '12px',
                        paddingTop: '8px',
                        color: tickColor,
                      }}
                    />
                    {reportTypes.map((typeName, index) => (
                      <Bar
                        key={typeName}
                        dataKey={typeName}
                        name={typeName}
                        stackId={chartShape === 'stacked_bar' ? 'total' : undefined}
                        fill={palette[index % palette.length]}
                        radius={
                          chartShape === 'stacked_bar' ? [0, 0, 0, 0] : [4, 4, 0, 0]
                        }
                        maxBarSize={44}
                        isAnimationActive={false}
                      />
                    ))}
                  </BarChart>
                ) : chartShape === 'composed' ? (
                  <ComposedChart
                    data={monthlyData}
                    margin={{ top: 12, right: 16, left: 0, bottom: 8 }}
                  >
                    <CartesianGrid strokeDasharray="3 3" stroke={gridStroke} />
                    <XAxis
                      dataKey="monthYear"
                      tickFormatter={(v) => formatArabicMonthLabel(String(v))}
                      tick={{ fill: tickColor, fontSize: 12 }}
                      axisLine={{ stroke: axisLineStroke }}
                      tickLine={false}
                    />
                    <YAxis
                      allowDecimals={false}
                      tick={{ fill: tickColor, fontSize: 12 }}
                      axisLine={{ stroke: axisLineStroke }}
                      tickLine={false}
                    />
                    <Tooltip contentStyle={tooltipContentStyle} />
                    <Legend
                      iconSize={10}
                      formatter={(value) => (
                        <span
                          style={{
                            paddingInlineStart: '6px',
                            paddingInlineEnd: '10px',
                          }}
                        >
                          {value}
                        </span>
                      )}
                      wrapperStyle={{
                        direction: 'rtl',
                        fontSize: '12px',
                        paddingTop: '8px',
                        color: tickColor,
                      }}
                    />
                    {reportTypes.map((typeName, index) => (
                      <Bar
                        key={typeName}
                        dataKey={typeName}
                        name={typeName}
                        fill={palette[index % palette.length]}
                        radius={[4, 4, 0, 0]}
                        maxBarSize={38}
                        isAnimationActive={false}
                      />
                    ))}
                    <Line
                      type="monotone"
                      dataKey="total"
                      name="إجمالي الشهر"
                      stroke="#DC2626"
                      strokeWidth={2.5}
                      dot={{ r: 4 }}
                      isAnimationActive={false}
                    />
                  </ComposedChart>
                ) : chartShape === 'line' ? (
                  <LineChart
                    data={monthlyData}
                    margin={{ top: 12, right: 16, left: 0, bottom: 8 }}
                  >
                    <CartesianGrid strokeDasharray="3 3" stroke={gridStroke} />
                    <XAxis
                      dataKey="monthYear"
                      tickFormatter={(v) => formatArabicMonthLabel(String(v))}
                      tick={{ fill: tickColor, fontSize: 12 }}
                      axisLine={{ stroke: axisLineStroke }}
                      tickLine={false}
                    />
                    <YAxis
                      allowDecimals={false}
                      tick={{ fill: tickColor, fontSize: 12 }}
                      axisLine={{ stroke: axisLineStroke }}
                      tickLine={false}
                    />
                    <Tooltip contentStyle={tooltipContentStyle} />
                    <Legend
                      iconSize={10}
                      formatter={(value) => (
                        <span
                          style={{
                            paddingInlineStart: '6px',
                            paddingInlineEnd: '10px',
                          }}
                        >
                          {value}
                        </span>
                      )}
                      wrapperStyle={{
                        direction: 'rtl',
                        fontSize: '12px',
                        paddingTop: '8px',
                        color: tickColor,
                      }}
                    />
                    {reportTypes.map((typeName, index) => (
                      <Line
                        key={typeName}
                        type="monotone"
                        dataKey={typeName}
                        name={typeName}
                        stroke={palette[index % palette.length]}
                        strokeWidth={2.5}
                        dot={{ r: 4, strokeWidth: 2 }}
                        activeDot={{ r: 6 }}
                        isAnimationActive={false}
                      />
                    ))}
                  </LineChart>
                ) : chartShape === 'area' ? (
                  <AreaChart
                    data={monthlyData}
                    margin={{ top: 12, right: 16, left: 0, bottom: 8 }}
                  >
                    <CartesianGrid strokeDasharray="3 3" stroke={gridStroke} />
                    <XAxis
                      dataKey="monthYear"
                      tickFormatter={(v) => formatArabicMonthLabel(String(v))}
                      tick={{ fill: tickColor, fontSize: 12 }}
                      axisLine={{ stroke: axisLineStroke }}
                      tickLine={false}
                    />
                    <YAxis
                      allowDecimals={false}
                      tick={{ fill: tickColor, fontSize: 12 }}
                      axisLine={{ stroke: axisLineStroke }}
                      tickLine={false}
                    />
                    <Tooltip contentStyle={tooltipContentStyle} />
                    <Legend
                      iconSize={10}
                      formatter={(value) => (
                        <span
                          style={{
                            paddingInlineStart: '6px',
                            paddingInlineEnd: '10px',
                          }}
                        >
                          {value}
                        </span>
                      )}
                      wrapperStyle={{
                        direction: 'rtl',
                        fontSize: '12px',
                        paddingTop: '8px',
                        color: tickColor,
                      }}
                    />
                    {reportTypes.map((typeName, index) => {
                      const color = palette[index % palette.length];
                      return (
                        <Area
                          key={typeName}
                          type="monotone"
                          dataKey={typeName}
                          name={typeName}
                          stackId="area"
                          stroke={color}
                          fill={color}
                          fillOpacity={0.28}
                          strokeWidth={2}
                          isAnimationActive={false}
                        />
                      );
                    })}
                  </AreaChart>
                ) : chartShape === 'radar' ? (
                  <RadarChart
                    cx="50%"
                    cy="50%"
                    outerRadius="72%"
                    data={reportTypePieData}
                  >
                    <PolarGrid stroke={gridStroke} />
                    <PolarAngleAxis
                      dataKey="name"
                      tick={{ fill: tickColor, fontSize: 11 }}
                    />
                    <PolarRadiusAxis
                      allowDecimals={false}
                      tick={{ fill: tickColor, fontSize: 10 }}
                    />
                    <Tooltip contentStyle={tooltipContentStyle} />
                    <Radar
                      name="عدد البلاغات"
                      dataKey="value"
                      stroke={palette[0]}
                      fill={palette[0]}
                      fillOpacity={0.35}
                      isAnimationActive={false}
                    />
                  </RadarChart>
                ) : (
                  <PieChart>
                    <Tooltip contentStyle={tooltipContentStyle} />
                    <Legend
                      iconSize={10}
                      formatter={(value) => (
                        <span
                          style={{
                            paddingInlineStart: '6px',
                            paddingInlineEnd: '10px',
                          }}
                        >
                          {value}
                        </span>
                      )}
                      wrapperStyle={{
                        direction: 'rtl',
                        fontSize: '12px',
                        color: tickColor,
                      }}
                    />
                    <Pie
                      data={reportTypePieData}
                      dataKey="value"
                      nameKey="name"
                      cx="50%"
                      cy="48%"
                      innerRadius={56}
                      outerRadius={98}
                      paddingAngle={3}
                      isAnimationActive={false}
                      label={({ name, value }) => `${name} (${value})`}
                    >
                      {reportTypePieData.map((entry, idx) => (
                        <Cell
                          key={entry.name}
                          fill={palette[idx % palette.length]}
                        />
                      ))}
                    </Pie>
                  </PieChart>
                )}
              </ResponsiveContainer>
            </div>
          )}
        </div>

        {/* Summary Breakdown by Status or Contractor */}
        <div className="lg:col-span-4 flex flex-col border-t lg:border-t-0 lg:border-r border-slate-200 dark:border-slate-800 pt-4 lg:pt-0 lg:pr-6">
          <div className="flex flex-wrap items-center justify-between gap-2 mb-3">
            <div>
              <h3 className="text-sm font-bold text-slate-800 dark:text-slate-200">
                {groupBy === 'status'
                  ? 'إجمالي البلاغات حسب حالة الإنجاز'
                  : 'إجمالي البلاغات حسب المقاول'}
              </h3>
              <span className="font-mono-num text-xs font-bold text-[#1E3A5F] dark:text-sky-400">
                {scopedReports.length} بلاغ
              </span>
            </div>

            <div
              role="group"
              aria-label="شكل توزيع الملخص"
              className="inline-flex items-center p-0.5 bg-slate-100 dark:bg-slate-800 rounded-md"
            >
              <button
                type="button"
                data-testid="breakdown-shape-bars"
                onClick={() => setBreakdownView('bars')}
                className={`px-2 py-1 text-[11px] font-semibold rounded transition-colors whitespace-nowrap shrink-0 ${
                  breakdownView === 'bars'
                    ? 'bg-white dark:bg-slate-700 text-slate-900 dark:text-slate-100 shadow-xs'
                    : 'text-slate-500 dark:text-slate-400'
                }`}
              >
                أشرطة
              </button>
              <button
                type="button"
                data-testid="breakdown-shape-donut"
                onClick={() => setBreakdownView('donut')}
                className={`px-2 py-1 text-[11px] font-semibold rounded transition-colors whitespace-nowrap shrink-0 ${
                  breakdownView === 'donut'
                    ? 'bg-white dark:bg-slate-700 text-slate-900 dark:text-slate-100 shadow-xs'
                    : 'text-slate-500 dark:text-slate-400'
                }`}
              >
                دائري
              </button>
            </div>
          </div>

          {breakdown.length === 0 ? (
            <div className="flex-1 flex items-center justify-center rounded-lg border border-dashed border-slate-200 dark:border-slate-700 bg-slate-50/50 dark:bg-slate-800/40 p-6 text-xs text-slate-500 dark:text-slate-400">
              لا توجد بلاغات في النطاق المختار.
            </div>
          ) : breakdownView === 'donut' ? (
            <div
              dir="ltr"
              data-testid="summary-breakdown-donut"
              className="w-full h-[260px] border border-slate-100 dark:border-slate-800 rounded-lg bg-slate-50/40 dark:bg-slate-800/40 p-2"
            >
              <ResponsiveContainer width="100%" height="100%">
                <PieChart>
                  <Tooltip contentStyle={tooltipContentStyle} />
                  <Legend
                    iconSize={10}
                    formatter={(value) => (
                      <span
                        style={{
                          paddingInlineStart: '6px',
                          paddingInlineEnd: '10px',
                        }}
                      >
                        {value}
                      </span>
                    )}
                    wrapperStyle={{
                      direction: 'rtl',
                      fontSize: '11px',
                      color: tickColor,
                    }}
                  />
                  <Pie
                    data={breakdown.map((b) => ({ name: b.label, value: b.count }))}
                    dataKey="value"
                    nameKey="name"
                    cx="50%"
                    cy="46%"
                    innerRadius={42}
                    outerRadius={74}
                    paddingAngle={3}
                    isAnimationActive={false}
                  >
                    {breakdown.map((item, idx) => (
                      <Cell
                        key={item.label}
                        fill={
                          groupBy === 'status'
                            ? STATUS_PIE_COLOR[item.label] ||
                              palette[idx % palette.length]
                            : palette[idx % palette.length]
                        }
                      />
                    ))}
                  </Pie>
                </PieChart>
              </ResponsiveContainer>
            </div>
          ) : (
            <div className="space-y-3.5" data-testid="summary-breakdown-list">
              {breakdown.map((item, idx) => {
                const barClass =
                  groupBy === 'status'
                    ? STATUS_BAR_COLOR[item.label] || 'bg-[#1E3A5F] dark:bg-sky-500'
                    : idx === 0
                    ? 'bg-[#1E3A5F] dark:bg-sky-500'
                    : 'bg-teal-700 dark:bg-teal-500';
                return (
                  <div key={item.label} className="space-y-1.5">
                    <div className="flex items-center justify-between gap-2 text-xs">
                      <span className="font-semibold text-slate-800 dark:text-slate-200 truncate">
                        {item.label}
                      </span>
                      <span className="font-mono-num text-slate-600 dark:text-slate-400 shrink-0">
                        <strong className="text-slate-900 dark:text-slate-100">
                          {item.count}
                        </strong>{' '}
                        · {item.percentage}%
                      </span>
                    </div>
                    <div className="w-full h-2 rounded-full bg-slate-100 dark:bg-slate-800 overflow-hidden">
                      <div
                        className={`h-full rounded-full ${barClass}`}
                        style={{ width: `${item.percentage}%` }}
                      />
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      </div>

      {/* Yearly Completed On-Time vs Delayed Monthly Comparison */}
      <div
        data-testid="monthly-ontime-delayed-section"
        className="pt-5 border-t border-slate-100 dark:border-slate-800 space-y-4"
      >
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h3 className="text-sm font-bold text-slate-900 dark:text-slate-100">
              مقارنة البلاغات المنجزة والمتأخرة شهرياً (سنة{' '}
              <span className="font-mono-num">{activeComparisonYear}</span>)
            </h3>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
              إجمالي السنة: <strong className="font-mono-num text-slate-800 dark:text-slate-200">{yearlyTotals.total}</strong> بلاغ · ضمن الحد:{' '}
              <strong className="font-mono-num text-emerald-700 dark:text-emerald-400">{yearlyTotals.onTime}</strong> · متأخرة:{' '}
              <strong className="font-mono-num text-red-700 dark:text-red-400">{yearlyTotals.delayed}</strong>
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <select
              aria-label="اختيار سنة المقارنة"
              data-testid="yearly-comparison-year-select"
              value={activeComparisonYear}
              onChange={(e) => setComparisonYear(e.target.value)}
              className="font-mono-num rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-3 py-1.5 text-xs font-semibold text-slate-800 dark:text-slate-200 focus:border-[#1E3A5F] focus:outline-none"
            >
              {availableYears.map((yr) => (
                <option key={yr} value={yr}>
                  سنة {yr}
                </option>
              ))}
            </select>

            <button
              type="button"
              data-testid="export-monthly-ontime-delayed-chart-btn"
              disabled={exportingKey === 'yearly'}
              onClick={() =>
                void handleExportChart(
                  'yearly',
                  yearlyComparisonChartRef,
                  `مقارنة_المنجز_والمتأخر_${activeComparisonYear}`,
                  'تصدير مخطط المنجزة والمتأخرة شهرياً'
                )
              }
              className="inline-flex items-center gap-1.5 whitespace-nowrap rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-3 py-1.5 text-[11px] font-semibold text-[#1E3A5F] dark:text-sky-300 hover:bg-slate-50 dark:hover:bg-slate-700 disabled:opacity-45 transition-colors"
            >
              <Download className="w-3.5 h-3.5" aria-hidden="true" />
              {exportingKey === 'yearly' ? 'جاري التصدير...' : 'تصدير الرسم البياني'}
            </button>
          </div>
        </div>

        <div
          ref={yearlyComparisonChartRef}
          dir="ltr"
          data-testid="monthly-ontime-delayed-chart"
          className="w-full h-[270px] border border-slate-100 dark:border-slate-800 rounded-lg bg-slate-50/40 dark:bg-slate-800/40 p-3"
        >
          <ResponsiveContainer width="100%" height="100%">
            <BarChart
              data={yearlyComparisonData}
              margin={{ top: 12, right: 16, left: 0, bottom: 8 }}
            >
              <CartesianGrid strokeDasharray="3 3" stroke={gridStroke} />
              <XAxis
                dataKey="monthLabel"
                tick={{ fill: tickColor, fontSize: 11 }}
                axisLine={{ stroke: axisLineStroke }}
                tickLine={false}
              />
              <YAxis
                allowDecimals={false}
                tick={{ fill: tickColor, fontSize: 12 }}
                axisLine={{ stroke: axisLineStroke }}
                tickLine={false}
              />
              <Tooltip contentStyle={tooltipContentStyle} />
              <Legend
                iconSize={10}
                formatter={(value) => (
                  <span
                    style={{
                      paddingInlineStart: '6px',
                      paddingInlineEnd: '10px',
                    }}
                  >
                    {value}
                  </span>
                )}
                wrapperStyle={{
                  direction: 'rtl',
                  fontSize: '12px',
                  paddingTop: '8px',
                  color: tickColor,
                }}
              />
              <Bar
                dataKey="onTimeCount"
                name={`المنجزة ضمن الحد (≤ ${effectiveThreshold} د)`}
                fill="#10B981"
                radius={[4, 4, 0, 0]}
                maxBarSize={28}
                isAnimationActive={false}
              />
              <Bar
                dataKey="delayedCount"
                name={`المتأخرة (> ${effectiveThreshold} د)`}
                fill="#EF4444"
                radius={[4, 4, 0, 0]}
                maxBarSize={28}
                isAnimationActive={false}
              />
            </BarChart>
          </ResponsiveContainer>
        </div>
      </div>

      {/* Recharts Contractor Performance Comparison */}
      <div
        data-testid="contractor-performance-section"
        className="pt-5 border-t border-slate-100 dark:border-slate-800 space-y-4"
      >
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h3 className="text-sm font-bold text-slate-900 dark:text-slate-100">
              مقارنة أداء المقاولين
            </h3>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
              مقارنة الالتزام بزمن الإسناد (الحد {effectiveThreshold} دقيقة)، متوسط زمن الإسناد، ونسبة التوثيق بالصور لكل مقاول
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <div
              role="group"
              aria-label="مؤشر مقارنة المقاولين"
              data-testid="contractor-metric-selector"
              className="inline-flex flex-wrap items-center p-1 bg-slate-100 dark:bg-slate-800 rounded-lg gap-0.5"
            >
              <button
                type="button"
                data-testid="contractor-metric-sla"
                onClick={() => setContractorMetric('sla')}
                className={`px-2.5 py-1 text-[11px] font-semibold rounded-md transition-colors whitespace-nowrap shrink-0 ${
                  contractorMetric === 'sla'
                    ? 'bg-white dark:bg-slate-700 text-[#1E3A5F] dark:text-sky-300 shadow-xs'
                    : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
                }`}
              >
                الالتزام والتأخير
              </button>
              <button
                type="button"
                data-testid="contractor-metric-avg-delay"
                onClick={() => setContractorMetric('avg_delay')}
                className={`px-2.5 py-1 text-[11px] font-semibold rounded-md transition-colors whitespace-nowrap shrink-0 ${
                  contractorMetric === 'avg_delay'
                    ? 'bg-white dark:bg-slate-700 text-[#1E3A5F] dark:text-sky-300 shadow-xs'
                    : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
                }`}
              >
                متوسط زمن الإسناد (د)
              </button>
              <button
                type="button"
                data-testid="contractor-metric-rates"
                onClick={() => setContractorMetric('rates')}
                className={`px-2.5 py-1 text-[11px] font-semibold rounded-md transition-colors whitespace-nowrap shrink-0 ${
                  contractorMetric === 'rates'
                    ? 'bg-white dark:bg-slate-700 text-[#1E3A5F] dark:text-sky-300 shadow-xs'
                    : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
                }`}
              >
                نسب الالتزام والتوثيق (%)
              </button>
            </div>

            <button
              type="button"
              data-testid="export-contractor-chart-btn"
              disabled={exportingKey === 'contractor' || contractorPerformance.length === 0}
              onClick={() =>
                void handleExportChart(
                  'contractor',
                  contractorChartRef,
                  `مقارنة_أداء_المقاولين_${scopedMonth || 'الكل'}`,
                  'تصدير الرسم البياني لأداء المقاولين'
                )
              }
              className="inline-flex items-center gap-1.5 whitespace-nowrap rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-2.5 py-1.5 text-[11px] font-semibold text-[#1E3A5F] dark:text-sky-300 hover:bg-slate-50 dark:hover:bg-slate-700 disabled:opacity-45 transition-colors"
            >
              <Download className="w-3.5 h-3.5" aria-hidden="true" />
              {exportingKey === 'contractor' ? 'جاري التصدير...' : 'تصدير الرسم البياني'}
            </button>
          </div>
        </div>

        {contractorPerformance.length === 0 ? (
          <div className="min-h-[220px] flex items-center justify-center rounded-lg border border-dashed border-slate-200 dark:border-slate-700 bg-slate-50/50 dark:bg-slate-800/40 text-xs text-slate-500 dark:text-slate-400">
            لا توجد بيانات مقاولين في النطاق المختار.
          </div>
        ) : (
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-stretch">
            <div
              ref={contractorChartRef}
              dir="ltr"
              data-testid="contractor-performance-chart"
              data-metric={contractorMetric}
              className="lg:col-span-7 w-full h-[270px] border border-slate-100 dark:border-slate-800 rounded-lg bg-slate-50/40 dark:bg-slate-800/40 p-3"
            >
              <ResponsiveContainer width="100%" height="100%">
                {contractorMetric === 'sla' ? (
                  <ComposedChart
                    data={contractorPerformance}
                    margin={{ top: 12, right: 16, left: 0, bottom: 8 }}
                  >
                    <CartesianGrid strokeDasharray="3 3" stroke={gridStroke} />
                    <XAxis
                      dataKey="contractor"
                      tick={{ fill: tickColor, fontSize: 12 }}
                      axisLine={{ stroke: axisLineStroke }}
                      tickLine={false}
                    />
                    <YAxis
                      yAxisId="count"
                      allowDecimals={false}
                      tick={{ fill: tickColor, fontSize: 12 }}
                      axisLine={{ stroke: axisLineStroke }}
                      tickLine={false}
                    />
                    <YAxis
                      yAxisId="delay"
                      orientation="right"
                      allowDecimals={false}
                      tick={{ fill: tickColor, fontSize: 11 }}
                      axisLine={{ stroke: axisLineStroke }}
                      tickLine={false}
                      unit=" د"
                    />
                    <Tooltip contentStyle={tooltipContentStyle} />
                    <Legend
                      iconSize={10}
                      formatter={(value) => (
                        <span
                          style={{
                            paddingInlineStart: '6px',
                            paddingInlineEnd: '10px',
                          }}
                        >
                          {value}
                        </span>
                      )}
                      wrapperStyle={{
                        direction: 'rtl',
                        fontSize: '11px',
                        paddingTop: '6px',
                        color: tickColor,
                      }}
                    />
                    <Bar
                      yAxisId="count"
                      dataKey="onTimeCount"
                      name={`ضمن الحد (≤ ${effectiveThreshold} د)`}
                      fill="#10B981"
                      radius={[4, 4, 0, 0]}
                      maxBarSize={40}
                      isAnimationActive={false}
                    />
                    <Bar
                      yAxisId="count"
                      dataKey="delayedCount"
                      name={`متأخرة (> ${effectiveThreshold} د)`}
                      fill="#EF4444"
                      radius={[4, 4, 0, 0]}
                      maxBarSize={40}
                      isAnimationActive={false}
                    />
                    <Line
                      yAxisId="delay"
                      type="monotone"
                      dataKey="avgDelayMinutes"
                      name="متوسط زمن الإسناد (د)"
                      stroke="#2563EB"
                      strokeWidth={2.5}
                      dot={{ r: 4 }}
                      isAnimationActive={false}
                    />
                  </ComposedChart>
                ) : contractorMetric === 'avg_delay' ? (
                  <BarChart
                    data={contractorPerformance}
                    margin={{ top: 14, right: 20, left: 0, bottom: 8 }}
                  >
                    <CartesianGrid strokeDasharray="3 3" stroke={gridStroke} />
                    <XAxis
                      dataKey="contractor"
                      tick={{ fill: tickColor, fontSize: 12 }}
                      axisLine={{ stroke: axisLineStroke }}
                      tickLine={false}
                    />
                    <YAxis
                      allowDecimals={false}
                      tick={{ fill: tickColor, fontSize: 12 }}
                      axisLine={{ stroke: axisLineStroke }}
                      tickLine={false}
                      unit=" د"
                    />
                    <Tooltip contentStyle={tooltipContentStyle} />
                    <Legend
                      iconSize={10}
                      formatter={(value) => (
                        <span
                          style={{
                            paddingInlineStart: '6px',
                            paddingInlineEnd: '10px',
                          }}
                        >
                          {value}
                        </span>
                      )}
                      wrapperStyle={{
                        direction: 'rtl',
                        fontSize: '11px',
                        paddingTop: '6px',
                        color: tickColor,
                      }}
                    />
                    <ReferenceLine
                      y={effectiveThreshold}
                      stroke="#DC2626"
                      strokeDasharray="4 4"
                      label={{
                        value: `الحد (${effectiveThreshold} د)`,
                        position: 'insideTopRight',
                        fill: '#DC2626',
                        fontSize: 11,
                      }}
                    />
                    <Bar
                      dataKey="avgDelayMinutes"
                      name="متوسط زمن الإسناد (دقيقة)"
                      fill="#0F766E"
                      radius={[4, 4, 0, 0]}
                      maxBarSize={48}
                      isAnimationActive={false}
                    >
                      {contractorPerformance.map((entry) => (
                        <Cell
                          key={entry.contractor}
                          fill={
                            entry.avgDelayMinutes > effectiveThreshold
                              ? '#EF4444'
                              : '#0F766E'
                          }
                        />
                      ))}
                    </Bar>
                  </BarChart>
                ) : (
                  <BarChart
                    data={contractorPerformance}
                    margin={{ top: 12, right: 16, left: 0, bottom: 8 }}
                  >
                    <CartesianGrid strokeDasharray="3 3" stroke={gridStroke} />
                    <XAxis
                      dataKey="contractor"
                      tick={{ fill: tickColor, fontSize: 12 }}
                      axisLine={{ stroke: axisLineStroke }}
                      tickLine={false}
                    />
                    <YAxis
                      domain={[0, 100]}
                      allowDecimals={false}
                      tick={{ fill: tickColor, fontSize: 12 }}
                      axisLine={{ stroke: axisLineStroke }}
                      tickLine={false}
                      unit="%"
                    />
                    <Tooltip contentStyle={tooltipContentStyle} />
                    <Legend
                      iconSize={10}
                      formatter={(value) => (
                        <span
                          style={{
                            paddingInlineStart: '6px',
                            paddingInlineEnd: '10px',
                          }}
                        >
                          {value}
                        </span>
                      )}
                      wrapperStyle={{
                        direction: 'rtl',
                        fontSize: '11px',
                        paddingTop: '6px',
                        color: tickColor,
                      }}
                    />
                    <Bar
                      dataKey="onTimeRate"
                      name="نسبة الالتزام بالوقت (%)"
                      fill="#1E3A5F"
                      radius={[4, 4, 0, 0]}
                      maxBarSize={40}
                      isAnimationActive={false}
                    />
                    <Bar
                      dataKey="documentationRate"
                      name="نسبة التوثيق بالصور (%)"
                      fill="#0F766E"
                      radius={[4, 4, 0, 0]}
                      maxBarSize={40}
                      isAnimationActive={false}
                    />
                  </BarChart>
                )}
              </ResponsiveContainer>
            </div>

            <div
              data-testid="contractor-scorecard-list"
              className="lg:col-span-5 space-y-2.5 overflow-y-auto max-h-[270px] pr-0.5"
            >
              {contractorPerformance.map((item) => (
                <div
                  key={item.contractor}
                  className="rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-800/50 p-3 space-y-2"
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-bold text-slate-900 dark:text-slate-100">
                      {item.contractor}
                    </span>
                    <span className="font-mono-num text-[11px] font-bold text-[#1E3A5F] dark:text-sky-300">
                      {item.totalReports} بلاغ
                    </span>
                  </div>
                  <div className="grid grid-cols-4 gap-2 text-[11px]">
                    <div className="rounded bg-white dark:bg-slate-900 px-2 py-1 border border-slate-100 dark:border-slate-700">
                      <span className="block text-[10px] text-slate-500 dark:text-slate-400">
                        ضمن الحد
                      </span>
                      <strong className="font-mono-num text-emerald-700 dark:text-emerald-400">
                        {item.onTimeCount}
                      </strong>
                    </div>
                    <div className="rounded bg-white dark:bg-slate-900 px-2 py-1 border border-slate-100 dark:border-slate-700">
                      <span className="block text-[10px] text-slate-500 dark:text-slate-400">
                        متأخرة
                      </span>
                      <strong className="font-mono-num text-red-700 dark:text-red-400">
                        {item.delayedCount}
                      </strong>
                    </div>
                    <div className="rounded bg-white dark:bg-slate-900 px-2 py-1 border border-slate-100 dark:border-slate-700">
                      <span className="block text-[10px] text-slate-500 dark:text-slate-400">
                        متوسط الإسناد
                      </span>
                      <strong className="font-mono-num text-slate-800 dark:text-slate-200">
                        {item.avgDelayMinutes} د
                      </strong>
                    </div>
                    <div className="rounded bg-white dark:bg-slate-900 px-2 py-1 border border-slate-100 dark:border-slate-700">
                      <span className="block text-[10px] text-slate-500 dark:text-slate-400">
                        الالتزام
                      </span>
                      <strong className="font-mono-num text-slate-800 dark:text-slate-200">
                        {item.onTimeRate}%
                      </strong>
                    </div>
                  </div>
                </div>
              ))}
            </div>
          </div>
        )}
      </div>
    </section>
  );
};
