import React, { useMemo, useState } from 'react';
import {
  Bar,
  BarChart,
  CartesianGrid,
  Legend,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import {
  buildMonthlyReportTypeChartData,
  buildSummaryBreakdown,
  type ReportRecord,
} from '../utils/reportLogic';

interface ReportsAnalyticsSectionProps {
  reports: ReportRecord[];
  selectedMonth: string;
  isDarkMode?: boolean;
}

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
  'مسند بدون صور': 'bg-slate-600 dark:bg-slate-500',
};

export const ReportsAnalyticsSection: React.FC<ReportsAnalyticsSectionProps> = ({
  reports,
  selectedMonth,
  isDarkMode = false,
}) => {
  const [groupBy, setGroupBy] = useState<'status' | 'contractor'>('status');
  const [scope, setScope] = useState<'all' | 'month'>('all');

  const { data: monthlyData, reportTypes } = useMemo(
    () => buildMonthlyReportTypeChartData(reports),
    [reports]
  );

  const scopedMonth = scope === 'month' ? selectedMonth : '';
  const scopedReports = useMemo(
    () =>
      scopedMonth
        ? reports.filter((r) => r.monthYear === scopedMonth)
        : reports,
    [reports, scopedMonth]
  );

  const breakdown = useMemo(
    () => buildSummaryBreakdown(reports, groupBy, scopedMonth),
    [reports, groupBy, scopedMonth]
  );

  const palette = isDarkMode ? CHART_PALETTE_DARK : CHART_PALETTE_LIGHT;
  const gridStroke = isDarkMode ? '#334155' : '#E2E8F0';
  const tickColor = isDarkMode ? '#CBD5E1' : '#334155';
  const axisLineStroke = isDarkMode ? '#475569' : '#CBD5E1';

  return (
    <section
      aria-labelledby="analytics-heading"
      className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5 space-y-5 transition-colors"
    >
      <div className="flex flex-wrap items-center justify-between gap-4 pb-4 border-b border-slate-100 dark:border-slate-800">
        <div>
          <h2 id="analytics-heading" className="text-base font-bold text-slate-900 dark:text-slate-100">
            التحليل الإحصائي للبلاغات شهرياً
          </h2>
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
            توزيع أعداد البلاغات حسب النوع لكل شهر · إجمالي البلاغات المسجلة:{' '}
            <strong className="font-mono-num text-slate-800 dark:text-slate-200">{reports.length}</strong>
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
              className={`px-3 py-1 text-xs font-semibold rounded-md transition-colors whitespace-nowrap ${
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
              className={`px-3 py-1 text-xs font-semibold rounded-md transition-colors whitespace-nowrap ${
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
              className={`px-3 py-1 text-xs font-semibold rounded-md transition-colors whitespace-nowrap ${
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
              className={`px-3 py-1 text-xs font-semibold rounded-md transition-colors whitespace-nowrap ${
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
        {/* Monthly Recharts BarChart */}
        <div className="lg:col-span-8 flex flex-col">
          <div className="flex items-center justify-between mb-3">
            <h3 className="text-sm font-bold text-slate-800 dark:text-slate-200">
              عدد البلاغات لكل نوع بلاغ شهرياً
            </h3>
            <span className="text-xs text-slate-500 dark:text-slate-400">
              الأعمدة مصنفة حسب الشهر والسنة
            </span>
          </div>

          {monthlyData.length === 0 ? (
            <div className="flex-1 min-h-[280px] flex items-center justify-center rounded-lg border border-dashed border-slate-200 dark:border-slate-700 bg-slate-50/50 dark:bg-slate-800/40 text-xs text-slate-500 dark:text-slate-400">
              لا توجد بيانات كافية لعرض الرسم البياني الشهري.
            </div>
          ) : (
            <div
              dir="ltr"
              data-testid="monthly-report-chart"
              className="w-full h-[300px] border border-slate-100 dark:border-slate-800 rounded-lg bg-slate-50/40 dark:bg-slate-800/40 p-3"
            >
              <ResponsiveContainer width="100%" height="100%">
                <BarChart
                  data={monthlyData}
                  margin={{ top: 12, right: 16, left: 0, bottom: 8 }}
                >
                  <CartesianGrid strokeDasharray="3 3" stroke={gridStroke} />
                  <XAxis
                    dataKey="monthYear"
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
                  <Tooltip
                    contentStyle={{
                      direction: 'rtl',
                      textAlign: 'right',
                      borderRadius: '8px',
                      backgroundColor: isDarkMode ? '#0F172A' : '#FFFFFF',
                      border: isDarkMode ? '1px solid #334155' : '1px solid #CBD5E1',
                      color: isDarkMode ? '#F1F5F9' : '#0F172A',
                      fontSize: '12px',
                    }}
                  />
                  <Legend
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
                      maxBarSize={42}
                      isAnimationActive={false}
                    />
                  ))}
                </BarChart>
              </ResponsiveContainer>
            </div>
          )}
        </div>

        {/* Summary Breakdown by Status or Contractor */}
        <div className="lg:col-span-4 flex flex-col border-t lg:border-t-0 lg:border-r border-slate-200 dark:border-slate-800 pt-4 lg:pt-0 lg:pr-6">
          <div className="flex items-center justify-between mb-3">
            <h3 className="text-sm font-bold text-slate-800 dark:text-slate-200">
              {groupBy === 'status'
                ? 'إجمالي البلاغات حسب حالة الإنجاز'
                : 'إجمالي البلاغات حسب المقاول'}
            </h3>
            <span className="font-mono-num text-xs font-bold text-[#1E3A5F] dark:text-sky-400">
              {scopedReports.length} بلاغ
            </span>
          </div>

          {breakdown.length === 0 ? (
            <div className="flex-1 flex items-center justify-center rounded-lg border border-dashed border-slate-200 dark:border-slate-700 bg-slate-50/50 dark:bg-slate-800/40 p-6 text-xs text-slate-500 dark:text-slate-400">
              لا توجد بلاغات في النطاق المختار.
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
                        <strong className="text-slate-900 dark:text-slate-100">{item.count}</strong> ·{' '}
                        {item.percentage}%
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
    </section>
  );
};
