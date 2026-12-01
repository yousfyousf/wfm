import React, { useMemo, useRef, useState } from 'react';
import { motion } from 'motion/react';
import {
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  Legend,
  Pie,
  PieChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import {
  BarChart3,
  CheckCircle2,
  Clock,
  Download,
  FileCheck2,
  PieChart as PieChartIcon,
  UserCheck,
} from 'lucide-react';
import {
  buildContractorPerformanceComparison,
  buildMonthlyOnTimeVsDelayedChartData,
  type ReportRecord,
} from '../utils/reportLogic';
import {
  downloadDataUrl,
  renderChartElementToDataUrl,
  type ChartImageFormat,
} from '../utils/chartExport';
import type { PendingSaveFileRequest } from './SaveFileAsModal';

interface ComprehensiveAnalyticsViewProps {
  reports: ReportRecord[];
  selectedMonth: string;
  maxDelayThreshold?: number;
  isDarkMode?: boolean;
  onRequestSaveFile?: (request: PendingSaveFileRequest) => void;
}

const PALETTE_LIGHT = [
  '#1E3A5F',
  '#0F766E',
  '#2563EB',
  '#D97706',
  '#7C3AED',
  '#DC2626',
  '#475569',
];

const PALETTE_DARK = [
  '#38BDF8',
  '#2DD4BF',
  '#60A5FA',
  '#FBBF24',
  '#A78BFA',
  '#F87171',
  '#94A3B8',
];

export const ComprehensiveAnalyticsView: React.FC<
  ComprehensiveAnalyticsViewProps
> = ({
  reports,
  selectedMonth,
  maxDelayThreshold = 15,
  isDarkMode = false,
  onRequestSaveFile,
}) => {
  const effectiveThreshold = maxDelayThreshold > 0 ? maxDelayThreshold : 15;
  const [scope, setScope] = useState<'all' | 'month'>('all');
  const [selectedContractor, setSelectedContractor] = useState<string>('');
  const [selectedYear, setSelectedYear] = useState<string>(() =>
    String(new Date().getFullYear())
  );
  const [exportingPanel, setExportingPanel] = useState<string | null>(null);

  const typePanelRef = useRef<HTMLDivElement | null>(null);
  const contractorPanelRef = useRef<HTMLDivElement | null>(null);
  const yearlyPanelRef = useRef<HTMLDivElement | null>(null);

  const scopedMonth = scope === 'month' ? selectedMonth : '';
  const scopedReports = useMemo(
    () =>
      scopedMonth
        ? reports.filter((r) => r.monthYear === scopedMonth)
        : reports,
    [reports, scopedMonth]
  );

  const reportTypeData = useMemo(() => {
    const counts = new Map<string, number>();
    for (const r of scopedReports) {
      const key = r.reportType.trim() || 'غير محدد';
      counts.set(key, (counts.get(key) ?? 0) + 1);
    }
    return Array.from(counts.entries())
      .map(([name, value]) => ({ name, value }))
      .sort((a, b) => b.value - a.value);
  }, [scopedReports]);

  const contractorPerformance = useMemo(
    () =>
      buildContractorPerformanceComparison(
        reports,
        effectiveThreshold,
        scopedMonth
      ),
    [reports, effectiveThreshold, scopedMonth]
  );

  const contractorPieData = useMemo(
    () =>
      contractorPerformance.map((item) => ({
        name: item.contractor,
        value: item.totalReports,
      })),
    [contractorPerformance]
  );

  const contractorNames = useMemo(
    () => contractorPerformance.map((c) => c.contractor),
    [contractorPerformance]
  );

  const activeContractorName =
    selectedContractor && contractorNames.includes(selectedContractor)
      ? selectedContractor
      : contractorNames[0] || '';

  const activeContractorSummary = useMemo(
    () =>
      contractorPerformance.find((c) => c.contractor === activeContractorName) ||
      null,
    [contractorPerformance, activeContractorName]
  );

  const activeContractorTypeBreakdown = useMemo(() => {
    if (!activeContractorName) return [];
    const matching = scopedReports.filter(
      (r) => (r.contractor.trim() || 'غير محدد') === activeContractorName
    );
    const counts = new Map<string, number>();
    for (const r of matching) {
      const k = r.reportType.trim() || 'غير محدد';
      counts.set(k, (counts.get(k) ?? 0) + 1);
    }
    return Array.from(counts.entries())
      .map(([name, count]) => ({ name, count }))
      .sort((a, b) => b.count - a.count);
  }, [scopedReports, activeContractorName]);

  const availableYears = useMemo(() => {
    const set = new Set<string>([String(new Date().getFullYear())]);
    for (const r of reports) {
      const yr = r.monthYear?.split('-')[1];
      if (yr && /^\d{4}$/.test(yr)) set.add(yr);
    }
    return Array.from(set).sort((a, b) => b.localeCompare(a));
  }, [reports]);

  const activeYear = availableYears.includes(selectedYear)
    ? selectedYear
    : availableYears[0] || String(new Date().getFullYear());

  const yearlyComparison = useMemo(
    () =>
      buildMonthlyOnTimeVsDelayedChartData(
        reports,
        effectiveThreshold,
        activeYear
      ),
    [reports, effectiveThreshold, activeYear]
  );

  const palette = isDarkMode ? PALETTE_DARK : PALETTE_LIGHT;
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

  const handleExportPanelPng = async (
    panelKey: string,
    ref: React.RefObject<HTMLDivElement | null>,
    defaultFilename: string,
    modalTitle: string
  ) => {
    const el = ref.current;
    if (!el) return;

    const runDownload = async (
      finalFilename: string,
      chosenExt: ChartImageFormat
    ) => {
      setExportingPanel(panelKey);
      try {
        const dataUrl = await renderChartElementToDataUrl(
          el,
          chosenExt,
          isDarkMode
        );
        downloadDataUrl(dataUrl, finalFilename);
      } finally {
        setExportingPanel(null);
      }
    };

    if (onRequestSaveFile) {
      onRequestSaveFile({
        title: modalTitle,
        defaultFilename,
        extension: 'png',
        allowImageFormatToggle: true,
        onConfirm: async (finalFilename, chosenExt) => {
          const fmt: ChartImageFormat =
            chosenExt === 'jpeg' || chosenExt === 'jpg' ? 'jpeg' : 'png';
          await runDownload(finalFilename, fmt);
        },
      });
      return;
    }

    await runDownload(`${defaultFilename}.png`, 'png');
  };

  return (
    <motion.section
      data-testid="comprehensive-analytics-view"
      initial={{ opacity: 0, y: 8 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.22, ease: [0.22, 1, 0.36, 1] }}
      className="space-y-6"
    >
      {/* Page Header & Scope Switch */}
      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5 flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-lg font-bold text-slate-900 dark:text-slate-100 flex items-center gap-2">
            <BarChart3
              className="w-5 h-5 text-[#1E3A5F] dark:text-sky-400"
              aria-hidden="true"
            />
            لوحة التحليلات الشاملة للبلاغات والمقاولين
          </h1>
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
            رسوم بيانية تفاعلية (دائرية وعمودية) لتوزيع البلاغات حسب النوع والمقاول، مع ملخص أداء مخصص لكل مقاول وتصدير اللوحات كصور PNG.
          </p>
        </div>

        <div
          role="group"
          aria-label="نطاق التحليلات الشاملة"
          className="inline-flex items-center p-1 bg-slate-100 dark:bg-slate-800 rounded-lg"
        >
          <button
            type="button"
            data-testid="analytics-scope-all-btn"
            onClick={() => setScope('all')}
            className={`px-3 py-1.5 text-xs font-semibold rounded-md transition-colors whitespace-nowrap ${
              scope === 'all'
                ? 'bg-white dark:bg-slate-700 text-slate-900 dark:text-slate-100 shadow-xs'
                : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
            }`}
          >
            جميع الأشهر ({reports.length})
          </button>
          <button
            type="button"
            data-testid="analytics-scope-month-btn"
            onClick={() => setScope('month')}
            className={`px-3 py-1.5 text-xs font-semibold rounded-md transition-colors whitespace-nowrap ${
              scope === 'month'
                ? 'bg-white dark:bg-slate-700 text-slate-900 dark:text-slate-100 shadow-xs'
                : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
            }`}
          >
            شهر {selectedMonth}
          </button>
        </div>
      </div>

      {/* Interactive Supervisor Contractor Inspector */}
      <div
        data-testid="contractor-inspector-panel"
        className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5 space-y-4"
      >
        <div className="flex flex-wrap items-center justify-between gap-4 pb-3 border-b border-slate-100 dark:border-slate-800">
          <div className="flex items-center gap-2.5">
            <div className="flex items-center justify-center w-9 h-9 rounded-xl bg-[#1E3A5F] text-white">
              <UserCheck className="w-4.5 h-4.5" aria-hidden="true" />
            </div>
            <div>
              <h2 className="text-sm font-bold text-slate-900 dark:text-slate-100">
                ملخص أداء المقاول المحدد (لوحة المسؤول)
              </h2>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                اختر اسم المقاول لعرض متوسط وقت التأخير، إجمالي عدد البلاغات، ونسبة التزام المواعيد.
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2 min-w-[220px]">
            <label
              htmlFor="contractor-inspector-select"
              className="text-xs font-semibold text-slate-700 dark:text-slate-300 whitespace-nowrap"
            >
              اختر المقاول:
            </label>
            <select
              id="contractor-inspector-select"
              data-testid="contractor-inspector-select"
              value={activeContractorName}
              onChange={(e) => setSelectedContractor(e.target.value)}
              className="flex-1 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-3 py-2 text-xs font-bold text-slate-900 dark:text-slate-100 focus:border-[#1E3A5F] focus:outline-none"
            >
              {contractorNames.length === 0 ? (
                <option value="">لا يوجد مقاولون مسجلون</option>
              ) : (
                contractorNames.map((name) => (
                  <option key={name} value={name}>
                    {name}
                  </option>
                ))
              )}
            </select>
          </div>
        </div>

        {!activeContractorSummary ? (
          <div className="py-8 text-center text-xs text-slate-500 dark:text-slate-400 border border-dashed border-slate-200 dark:border-slate-700 rounded-lg">
            لا توجد بلاغات مسجلة لعرض ملخص المقاول في هذا النطاق.
          </div>
        ) : (
          <div className="space-y-4">
            <div
              data-testid="contractor-inspector-kpis"
              className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4"
            >
              <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-800/50 p-4 flex items-center gap-3">
                <div className="w-10 h-10 rounded-lg bg-sky-100 dark:bg-sky-950/70 text-[#1E3A5F] dark:text-sky-300 flex items-center justify-center shrink-0">
                  <FileCheck2 className="w-5 h-5" />
                </div>
                <div>
                  <span className="block text-[11px] font-semibold text-slate-500 dark:text-slate-400">
                    إجمالي عدد البلاغات
                  </span>
                  <strong
                    data-testid="inspector-total-reports"
                    className="font-mono-num text-xl font-bold text-slate-900 dark:text-slate-100"
                  >
                    {activeContractorSummary.totalReports}
                  </strong>
                </div>
              </div>

              <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-800/50 p-4 flex items-center gap-3">
                <div className="w-10 h-10 rounded-lg bg-amber-100 dark:bg-amber-950/70 text-amber-700 dark:text-amber-300 flex items-center justify-center shrink-0">
                  <Clock className="w-5 h-5" />
                </div>
                <div>
                  <span className="block text-[11px] font-semibold text-slate-500 dark:text-slate-400">
                    متوسط وقت التأخير
                  </span>
                  <strong
                    data-testid="inspector-avg-delay"
                    className={`font-mono-num text-xl font-bold ${
                      activeContractorSummary.avgDelayMinutes > effectiveThreshold
                        ? 'text-red-700 dark:text-red-400'
                        : 'text-slate-900 dark:text-slate-100'
                    }`}
                  >
                    {activeContractorSummary.avgDelayMinutes} دقيقة
                  </strong>
                </div>
              </div>

              <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-800/50 p-4 flex items-center gap-3">
                <div className="w-10 h-10 rounded-lg bg-emerald-100 dark:bg-emerald-950/70 text-emerald-700 dark:text-emerald-300 flex items-center justify-center shrink-0">
                  <CheckCircle2 className="w-5 h-5" />
                </div>
                <div>
                  <span className="block text-[11px] font-semibold text-slate-500 dark:text-slate-400">
                    نسبة التزام المواعيد
                  </span>
                  <strong
                    data-testid="inspector-on-time-rate"
                    className="font-mono-num text-xl font-bold text-emerald-700 dark:text-emerald-400"
                  >
                    {activeContractorSummary.onTimeRate}%
                  </strong>
                </div>
              </div>

              <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-800/50 p-4 space-y-1">
                <div className="flex items-center justify-between text-xs">
                  <span className="text-slate-500 dark:text-slate-400">منجزة ضمن الحد:</span>
                  <strong className="font-mono-num text-emerald-700 dark:text-emerald-400">
                    {activeContractorSummary.onTimeCount}
                  </strong>
                </div>
                <div className="flex items-center justify-between text-xs">
                  <span className="text-slate-500 dark:text-slate-400">متأخرة (&gt; {effectiveThreshold} د):</span>
                  <strong className="font-mono-num text-red-700 dark:text-red-400">
                    {activeContractorSummary.delayedCount}
                  </strong>
                </div>
                <div className="flex items-center justify-between text-xs">
                  <span className="text-slate-500 dark:text-slate-400">توثيق الصور:</span>
                  <strong className="font-mono-num text-slate-800 dark:text-slate-200">
                    {activeContractorSummary.documentationRate}%
                  </strong>
                </div>
              </div>
            </div>

            {activeContractorTypeBreakdown.length > 0 && (
              <div className="flex flex-wrap items-center gap-2 text-[11px] pt-1">
                <span className="font-semibold text-slate-600 dark:text-slate-400">
                  توزيع بلاغات {activeContractorName}:
                </span>
                {activeContractorTypeBreakdown.map((item) => (
                  <span
                    key={item.name}
                    className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 px-2.5 py-1 text-slate-700 dark:text-slate-200"
                  >
                    <span>{item.name}</span>
                    <strong className="font-mono-num text-[#1E3A5F] dark:text-sky-300">
                      {item.count}
                    </strong>
                  </span>
                ))}
              </div>
            )}
          </div>
        )}
      </div>

      {/* Panel 1: Distribution by Report Type (Pie + Bar) */}
      <div
        data-testid="analytics-by-type-panel"
        className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5 space-y-4"
      >
        <div className="flex flex-wrap items-center justify-between gap-3 pb-3 border-b border-slate-100 dark:border-slate-800">
          <div className="flex items-center gap-2">
            <PieChartIcon
              className="w-4.5 h-4.5 text-[#1E3A5F] dark:text-sky-400"
              aria-hidden="true"
            />
            <div>
              <h2 className="text-sm font-bold text-slate-900 dark:text-slate-100">
                توزيع البلاغات حسب نوع البلاغ (دائري + عمودي)
              </h2>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                نظرة تفصيلية لنسب وأعداد البلاغات لكل نوع بلاغ مسجل.
              </p>
            </div>
          </div>

          <button
            type="button"
            data-testid="export-type-panel-png-btn"
            disabled={exportingPanel === 'type' || reportTypeData.length === 0}
            onClick={() =>
              void handleExportPanelPng(
                'type',
                typePanelRef,
                `توزيع_حسب_نوع_البلاغ_${scopedMonth || 'الكل'}`,
                'تصدير لوحة توزيع أنواع البلاغات'
              )
            }
            className="inline-flex items-center gap-1.5 whitespace-nowrap rounded-lg bg-[#1E3A5F] px-3.5 py-2 text-xs font-semibold text-white hover:bg-[#162D4A] disabled:opacity-45 transition-colors"
          >
            <Download className="w-3.5 h-3.5" aria-hidden="true" />
            {exportingPanel === 'type' ? 'جاري التصدير...' : 'تصدير كصورة PNG'}
          </button>
        </div>

        {reportTypeData.length === 0 ? (
          <div className="py-12 text-center text-xs text-slate-500 dark:text-slate-400 border border-dashed border-slate-200 dark:border-slate-700 rounded-lg">
            لا توجد بيانات لعرض توزيع أنواع البلاغات.
          </div>
        ) : (
          <div
            ref={typePanelRef}
            className="grid grid-cols-1 lg:grid-cols-2 gap-5 p-2 rounded-lg bg-slate-50/40 dark:bg-slate-800/30"
          >
            <div dir="ltr" className="h-[290px] w-full">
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
                      fontSize: '12px',
                      color: tickColor,
                    }}
                  />
                  <Pie
                    data={reportTypeData}
                    dataKey="value"
                    nameKey="name"
                    cx="50%"
                    cy="47%"
                    innerRadius={52}
                    outerRadius={92}
                    paddingAngle={3}
                    isAnimationActive={false}
                    label={({ name, value }) => `${name} (${value})`}
                  >
                    {reportTypeData.map((entry, idx) => (
                      <Cell
                        key={entry.name}
                        fill={palette[idx % palette.length]}
                      />
                    ))}
                  </Pie>
                </PieChart>
              </ResponsiveContainer>
            </div>

            <div dir="ltr" className="h-[290px] w-full">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart
                  data={reportTypeData}
                  margin={{ top: 14, right: 16, left: 0, bottom: 20 }}
                >
                  <CartesianGrid strokeDasharray="3 3" stroke={gridStroke} />
                  <XAxis
                    dataKey="name"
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
                  <Bar
                    dataKey="value"
                    name="عدد البلاغات"
                    radius={[5, 5, 0, 0]}
                    maxBarSize={46}
                    isAnimationActive={false}
                  >
                    {reportTypeData.map((entry, idx) => (
                      <Cell
                        key={entry.name}
                        fill={palette[idx % palette.length]}
                      />
                    ))}
                  </Bar>
                </BarChart>
              </ResponsiveContainer>
            </div>
          </div>
        )}
      </div>

      {/* Panel 2: Distribution by Contractor (Pie + Bar) */}
      <div
        data-testid="analytics-by-contractor-panel"
        className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5 space-y-4"
      >
        <div className="flex flex-wrap items-center justify-between gap-3 pb-3 border-b border-slate-100 dark:border-slate-800">
          <div>
            <h2 className="text-sm font-bold text-slate-900 dark:text-slate-100">
              توزيع البلاغات حسب المقاول (دائري + عمودي)
            </h2>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              مقارنة حصص المقاولين ونسب الالتزام بالحد ({effectiveThreshold} دقيقة) مقابل المتأخرة.
            </p>
          </div>

          <button
            type="button"
            data-testid="export-contractor-panel-png-btn"
            disabled={
              exportingPanel === 'contractor' || contractorPerformance.length === 0
            }
            onClick={() =>
              void handleExportPanelPng(
                'contractor',
                contractorPanelRef,
                `توزيع_حسب_المقاول_${scopedMonth || 'الكل'}`,
                'تصدير لوحة توزيع المقاولين'
              )
            }
            className="inline-flex items-center gap-1.5 whitespace-nowrap rounded-lg bg-[#1E3A5F] px-3.5 py-2 text-xs font-semibold text-white hover:bg-[#162D4A] disabled:opacity-45 transition-colors"
          >
            <Download className="w-3.5 h-3.5" aria-hidden="true" />
            {exportingPanel === 'contractor' ? 'جاري التصدير...' : 'تصدير كصورة PNG'}
          </button>
        </div>

        {contractorPerformance.length === 0 ? (
          <div className="py-12 text-center text-xs text-slate-500 dark:text-slate-400 border border-dashed border-slate-200 dark:border-slate-700 rounded-lg">
            لا توجد بيانات مقاولين في النطاق المختار.
          </div>
        ) : (
          <div
            ref={contractorPanelRef}
            className="grid grid-cols-1 lg:grid-cols-2 gap-5 p-2 rounded-lg bg-slate-50/40 dark:bg-slate-800/30"
          >
            <div dir="ltr" className="h-[290px] w-full">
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
                      fontSize: '12px',
                      color: tickColor,
                    }}
                  />
                  <Pie
                    data={contractorPieData}
                    dataKey="value"
                    nameKey="name"
                    cx="50%"
                    cy="47%"
                    innerRadius={52}
                    outerRadius={92}
                    paddingAngle={3}
                    isAnimationActive={false}
                    label={({ name, value }) => `${name} (${value})`}
                  >
                    {contractorPieData.map((entry, idx) => (
                      <Cell
                        key={entry.name}
                        fill={palette[idx % palette.length]}
                      />
                    ))}
                  </Pie>
                </PieChart>
              </ResponsiveContainer>
            </div>

            <div dir="ltr" className="h-[290px] w-full">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart
                  data={contractorPerformance}
                  margin={{ top: 14, right: 16, left: 0, bottom: 20 }}
                >
                  <CartesianGrid strokeDasharray="3 3" stroke={gridStroke} />
                  <XAxis
                    dataKey="contractor"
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
                      color: tickColor,
                    }}
                  />
                  <Bar
                    dataKey="onTimeCount"
                    name={`ضمن الحد (≤ ${effectiveThreshold} د)`}
                    fill="#10B981"
                    radius={[4, 4, 0, 0]}
                    maxBarSize={36}
                    isAnimationActive={false}
                  />
                  <Bar
                    dataKey="delayedCount"
                    name={`متأخرة (> ${effectiveThreshold} د)`}
                    fill="#EF4444"
                    radius={[4, 4, 0, 0]}
                    maxBarSize={36}
                    isAnimationActive={false}
                  />
                </BarChart>
              </ResponsiveContainer>
            </div>
          </div>
        )}
      </div>

      {/* Panel 3: Yearly Completed On-Time vs Delayed Comparison */}
      <div
        data-testid="analytics-yearly-sla-panel"
        className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5 space-y-4"
      >
        <div className="flex flex-wrap items-center justify-between gap-3 pb-3 border-b border-slate-100 dark:border-slate-800">
          <div>
            <h2 className="text-sm font-bold text-slate-900 dark:text-slate-100">
              مقارنة البلاغات المنجزة والمتأخرة لجميع أشهر سنة {activeYear}
            </h2>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              متابعة شهرية دقيقة لمؤشر الإنجاز ضمن الموعد مقابل البلاغات المتأخرة.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <select
              aria-label="سنة مقارنة المنجزة والمتأخرة"
              value={activeYear}
              onChange={(e) => setSelectedYear(e.target.value)}
              className="font-mono-num rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-3 py-1.5 text-xs font-semibold text-slate-800 dark:text-slate-200"
            >
              {availableYears.map((yr) => (
                <option key={yr} value={yr}>
                  سنة {yr}
                </option>
              ))}
            </select>

            <button
              type="button"
              data-testid="export-yearly-panel-png-btn"
              disabled={exportingPanel === 'yearly'}
              onClick={() =>
                void handleExportPanelPng(
                  'yearly',
                  yearlyPanelRef,
                  `مقارنة_سنوية_المنجز_والمتأخر_${activeYear}`,
                  'تصدير لوحة المقارنة السنوية'
                )
              }
              className="inline-flex items-center gap-1.5 whitespace-nowrap rounded-lg bg-[#1E3A5F] px-3.5 py-2 text-xs font-semibold text-white hover:bg-[#162D4A] disabled:opacity-45 transition-colors"
            >
              <Download className="w-3.5 h-3.5" aria-hidden="true" />
              {exportingPanel === 'yearly' ? 'جاري التصدير...' : 'تصدير كصورة PNG'}
            </button>
          </div>
        </div>

        <div
          ref={yearlyPanelRef}
          dir="ltr"
          className="h-[290px] w-full p-2 rounded-lg bg-slate-50/40 dark:bg-slate-800/30"
        >
          <ResponsiveContainer width="100%" height="100%">
            <BarChart
              data={yearlyComparison}
              margin={{ top: 14, right: 16, left: 0, bottom: 8 }}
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
    </motion.section>
  );
};
