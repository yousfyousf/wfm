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
  ArrowDown,
  ArrowUp,
  BarChart3,
  CheckCircle2,
  Clock,
  Download,
  Eye,
  EyeOff,
  FileCheck2,
  FileText,
  Layers,
  PieChart as PieChartIcon,
  RotateCcw,
  SlidersHorizontal,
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
import {
  ANALYTICS_PANEL_LABELS,
  DEFAULT_ANALYTICS_PANELS,
  loadAnalyticsPanelsConfig,
  moveAnalyticsPanel,
  resetAnalyticsPanelsConfig,
  saveAnalyticsPanelsConfig,
  type AnalyticsPanelConfigItem,
  type AnalyticsPanelId,
} from '../utils/analyticsConfig';
import { useLanguage } from '../utils/i18n';
import type { PendingSaveFileRequest } from './SaveFileAsModal';

export interface ComprehensiveAnalyticsTemplateOption {
  id: string;
  name: string;
  reports: ReportRecord[];
}

interface ComprehensiveAnalyticsViewProps {
  reports: ReportRecord[];
  selectedMonth: string;
  maxDelayThreshold?: number;
  isDarkMode?: boolean;
  onRequestSaveFile?: (request: PendingSaveFileRequest) => void;
  analyticsPanels?: AnalyticsPanelConfigItem[];
  onAnalyticsPanelsChange?: (panels: AnalyticsPanelConfigItem[]) => void;
  templateOptions?: ComprehensiveAnalyticsTemplateOption[];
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

const ANALYTICS_TEMPLATE_STORAGE_KEY = 'balaghat_analytics_selected_template_v1';

export const ComprehensiveAnalyticsView: React.FC<
  ComprehensiveAnalyticsViewProps
> = ({
  reports,
  selectedMonth,
  maxDelayThreshold = 15,
  isDarkMode = false,
  onRequestSaveFile,
  analyticsPanels: controlledPanels,
  onAnalyticsPanelsChange,
  templateOptions,
}) => {
  const { language, isRtl, t } = useLanguage();
  const isEn = language === 'en';
  const unitMin = isEn ? 'm' : 'د';
  const effectiveThreshold = maxDelayThreshold > 0 ? maxDelayThreshold : 15;
  const [scope, setScope] = useState<'all' | 'month'>('all');
  const [selectedContractor, setSelectedContractor] = useState<string>('');
  const [selectedYear, setSelectedYear] = useState<string>(() =>
    String(new Date().getFullYear())
  );
  const [exportingPanel, setExportingPanel] = useState<string | null>(null);
  const [customizerOpen, setCustomizerOpen] = useState<boolean>(false);
  const [localPanels, setLocalPanels] = useState<AnalyticsPanelConfigItem[]>(() =>
    loadAnalyticsPanelsConfig()
  );
  const panels = controlledPanels ?? localPanels;

  const templateList = useMemo(() => {
    if (templateOptions && templateOptions.length > 0) return templateOptions;
    return [
      {
        id: 'workspace_main',
        name: isEn ? 'Main Reports Board (لوحة البلاغات)' : 'لوحة البلاغات الرئيسية',
        reports: reports,
      },
    ];
  }, [templateOptions, reports, isEn]);

  const [selectedTemplateId, setSelectedTemplateId] = useState<string>(() => {
    try {
      if (typeof localStorage !== 'undefined') {
        const saved = localStorage.getItem(ANALYTICS_TEMPLATE_STORAGE_KEY);
        if (saved) return saved;
      }
    } catch {
      // ignore
    }
    return 'workspace_main';
  });

  const resolvedTemplateId = templateList.some((t) => t.id === selectedTemplateId)
    ? selectedTemplateId
    : templateList[0]?.id || 'workspace_main';

  const handleSelectTemplate = (id: string) => {
    setSelectedTemplateId(id);
    try {
      if (typeof localStorage !== 'undefined') {
        localStorage.setItem(ANALYTICS_TEMPLATE_STORAGE_KEY, id);
      }
    } catch {
      // ignore
    }
  };

  const activeTemplateReports = useMemo(() => {
    const found = templateList.find((t) => t.id === resolvedTemplateId);
    return found ? found.reports : reports;
  }, [templateList, resolvedTemplateId, reports]);

  const updatePanels = (next: AnalyticsPanelConfigItem[]) => {
    const saved = saveAnalyticsPanelsConfig(next);
    setLocalPanels(saved);
    onAnalyticsPanelsChange?.(saved);
  };

  const handleTogglePanel = (id: AnalyticsPanelId) => {
    updatePanels(
      panels.map((p) => (p.id === id ? { ...p, visible: !p.visible } : p))
    );
  };

  const handleMovePanel = (id: AnalyticsPanelId, direction: 'up' | 'down') => {
    updatePanels(moveAnalyticsPanel(panels, id, direction));
  };

  const handleResetPanels = () => {
    const defaults = resetAnalyticsPanelsConfig();
    setLocalPanels(defaults);
    onAnalyticsPanelsChange?.(defaults);
  };

  const isCustomLayout = useMemo(() => {
    return DEFAULT_ANALYTICS_PANELS.some((def) => {
      const curr = panels.find((p) => p.id === def.id);
      return !curr || curr.visible !== def.visible || curr.order !== def.order;
    });
  }, [panels]);

  const typePanelRef = useRef<HTMLDivElement | null>(null);
  const contractorPanelRef = useRef<HTMLDivElement | null>(null);
  const yearlyPanelRef = useRef<HTMLDivElement | null>(null);

  const scopedMonth = scope === 'month' ? selectedMonth : '';
  const scopedReports = useMemo(
    () =>
      scopedMonth
        ? activeTemplateReports.filter((r) => r.monthYear === scopedMonth)
        : activeTemplateReports,
    [activeTemplateReports, scopedMonth]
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
        activeTemplateReports,
        effectiveThreshold,
        scopedMonth
      ),
    [activeTemplateReports, effectiveThreshold, scopedMonth]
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
    for (const r of activeTemplateReports) {
      const yr = r.monthYear?.split('-')[1];
      if (yr && /^\d{4}$/.test(yr)) set.add(yr);
    }
    return Array.from(set).sort((a, b) => b.localeCompare(a));
  }, [activeTemplateReports]);

  const activeYear = availableYears.includes(selectedYear)
    ? selectedYear
    : availableYears[0] || String(new Date().getFullYear());

  const yearlyComparison = useMemo(
    () =>
      buildMonthlyOnTimeVsDelayedChartData(
        activeTemplateReports,
        effectiveThreshold,
        activeYear
      ),
    [activeTemplateReports, effectiveThreshold, activeYear]
  );

  const palette = isDarkMode ? PALETTE_DARK : PALETTE_LIGHT;
  const gridStroke = isDarkMode ? '#334155' : '#E2E8F0';
  const tickColor = isDarkMode ? '#CBD5E1' : '#334155';
  const axisLineStroke = isDarkMode ? '#475569' : '#CBD5E1';

  const tooltipContentStyle: React.CSSProperties = {
    direction: isRtl ? 'rtl' : 'ltr',
    textAlign: isRtl ? 'right' : 'left',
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
      className="flex flex-col gap-6"
    >
      {/* Page Header & Scope Switch */}
      <div className="glass-surface rounded-2xl p-4 sm:p-5 flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-lg font-bold text-slate-900 dark:text-slate-100 flex items-center gap-2">
            <BarChart3
              className="w-5 h-5 text-[#1E3A5F] dark:text-sky-400"
              aria-hidden="true"
            />
            {isEn ? 'Comprehensive Reports & Contractors Analytics' : 'لوحة التحليلات الشاملة للبلاغات والمقاولين'}
          </h1>
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
            {isEn
              ? 'Interactive pie and bar charts by report type and contractor with a dedicated contractor SLA inspector and PNG export.'
              : 'رسوم بيانية تفاعلية (دائرية وعمودية) لتوزيع البلاغات حسب النوع والمقاول، مع ملخص أداء مخصص لكل مقاول وتصدير اللوحات كصور PNG.'}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            data-testid="toggle-analytics-customizer-btn"
            onClick={() => setCustomizerOpen((v) => !v)}
            className="glass-subtle inline-flex items-center gap-1.5 rounded-xl px-3 py-1.5 text-xs font-bold text-slate-700 dark:text-slate-200 hover:border-sky-500 transition-colors whitespace-nowrap shrink-0"
          >
            <SlidersHorizontal className="w-3.5 h-3.5 text-sky-500" />
            <span>{t('customizeAnalytics')}</span>
          </button>

          <button
            type="button"
            data-testid="reset-analytics-default-header-btn"
            onClick={handleResetPanels}
            disabled={!isCustomLayout}
            title={isEn ? 'Restore default analytics cards order' : 'استعادة الترتيب والظهور الافتراضي للتحليلات'}
            className={`glass-subtle inline-flex items-center gap-1.5 rounded-xl px-3 py-1.5 text-xs font-bold transition-colors whitespace-nowrap shrink-0 ${
              isCustomLayout
                ? 'text-amber-700 dark:text-amber-300 border-amber-400/50 hover:brightness-95'
                : 'text-slate-400 dark:text-slate-500 opacity-70 cursor-default'
            }`}
          >
            <RotateCcw className="w-3.5 h-3.5" />
            <span>{t('resetLayout')}</span>
          </button>

          <div
            role="group"
            aria-label="نطاق التحليلات الشاملة"
            className="inline-flex items-center p-1 glass-subtle rounded-xl"
          >
            <button
              type="button"
              data-testid="analytics-scope-all-btn"
              onClick={() => setScope('all')}
              className={`px-3 py-1.5 text-xs font-semibold rounded-lg transition-colors whitespace-nowrap ${
                scope === 'all'
                  ? 'bg-white dark:bg-slate-700 text-slate-900 dark:text-slate-100 shadow-xs'
                  : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
              }`}
            >
              {isEn ? `All Months (${activeTemplateReports.length})` : `جميع الأشهر (${activeTemplateReports.length})`}
            </button>
            <button
              type="button"
              data-testid="analytics-scope-month-btn"
              onClick={() => setScope('month')}
              className={`px-3 py-1.5 text-xs font-semibold rounded-lg transition-colors whitespace-nowrap ${
                scope === 'month'
                  ? 'bg-white dark:bg-slate-700 text-slate-900 dark:text-slate-100 shadow-xs'
                  : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
              }`}
            >
              {isEn ? `Month ${selectedMonth}` : `شهر ${selectedMonth}`}
            </button>
          </div>
        </div>
      </div>

      {/* Analysis Template Selector Card */}
      <div
        data-testid="analysis-template-selector-card"
        className="glass-surface rounded-2xl p-4 sm:p-5 flex flex-wrap items-center justify-between gap-4 border border-sky-500/30"
      >
        <div className="flex items-center gap-3">
          <div className="w-10 h-10 rounded-xl bg-[#1E3A5F] text-white flex items-center justify-center shrink-0">
            <Layers className="w-5 h-5 text-sky-400" aria-hidden="true" />
          </div>
          <div>
            <h2 className="text-sm font-bold text-slate-900 dark:text-slate-100">
              {isEn ? 'Analysis Template Selector' : 'اختيار قالب التحليل'}
            </h2>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              {isEn
                ? 'Select a template workspace to analyze records, metrics, and charts.'
                : 'اختر القالب أو لوحة العمل المراد تحليل بياناتها ومؤشراتها بدقة.'}
            </p>
          </div>
        </div>

        <div className="flex items-center gap-2 min-w-[260px] flex-1 sm:flex-initial">
          <select
            aria-label={isEn ? 'Analysis template' : 'قالب التحليل'}
            data-testid="analysis-template-selector-select"
            value={resolvedTemplateId}
            onChange={(e) => handleSelectTemplate(e.target.value)}
            className="w-full sm:w-auto min-w-[240px] rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-3.5 py-2 text-xs font-bold text-slate-900 dark:text-slate-100 focus:border-[#1E3A5F] focus:outline-none"
          >
            {templateList.map((opt) => (
              <option key={opt.id} value={opt.id}>
                {opt.name} ({opt.reports.length} {isEn ? 'reports' : 'بلاغ'})
              </option>
            ))}
          </select>
        </div>
      </div>

      {activeTemplateReports.length === 0 && (
        <div
          data-testid="analytics-template-empty-state"
          className="glass-surface rounded-2xl p-8 text-center space-y-3 border border-dashed border-slate-300 dark:border-slate-700"
        >
          <div className="w-12 h-12 rounded-full bg-slate-100 dark:bg-slate-800 text-slate-400 flex items-center justify-center mx-auto">
            <FileText className="w-6 h-6" />
          </div>
          <h3 className="text-sm font-bold text-slate-800 dark:text-slate-200">
            {isEn ? 'No records found in this template yet' : 'لا توجد سجلات أو بلاغات مسجلة في هذا القالب بعد'}
          </h3>
          <p className="text-xs text-slate-500 dark:text-slate-400 max-w-md mx-auto">
            {isEn
              ? 'Switch back to the Main Reports Board or add records to this template workspace to view complete statistical analytics.'
              : 'قم بإضافة بعض البلاغات والسجلات إلى هذا القالب أو اختر لوحة البلاغات الرئيسية لعرض التحليلات الشاملة.'}
          </p>
        </div>
      )}

      {customizerOpen && (
        <div
          data-testid="analytics-customizer-drawer"
          className="glass-surface rounded-2xl p-4 space-y-3 border border-sky-500/30"
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 className="text-xs font-bold text-slate-900 dark:text-slate-100">
              {isEn
                ? 'Show, Hide, or Reorder Analytics Cards'
                : 'إظهار / إخفاء وإعادة ترتيب بطاقات التحليلات'}
            </h2>
            <button
              type="button"
              onClick={handleResetPanels}
              className="inline-flex items-center gap-1 text-[11px] font-semibold text-slate-600 dark:text-slate-300 hover:text-sky-500"
            >
              <RotateCcw className="w-3 h-3" />
              <span>{t('resetLayout')}</span>
            </button>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
            {[...panels]
              .sort((a, b) => a.order - b.order)
              .map((panel, idx, arr) => {
                const label = ANALYTICS_PANEL_LABELS[panel.id];
                return (
                  <div
                    key={panel.id}
                    className="flex items-center justify-between gap-2 glass-subtle rounded-xl px-3 py-2 text-xs"
                  >
                    <button
                      type="button"
                      onClick={() => handleTogglePanel(panel.id)}
                      className="flex items-center gap-2 text-start font-semibold text-slate-800 dark:text-slate-200"
                    >
                      {panel.visible ? (
                        <Eye className="w-3.5 h-3.5 text-emerald-500 shrink-0" />
                      ) : (
                        <EyeOff className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                      )}
                      <span className={panel.visible ? '' : 'line-through opacity-60'}>
                        {isEn ? label.en : label.ar}
                      </span>
                    </button>
                    <div className="flex items-center gap-1 shrink-0">
                      <button
                        type="button"
                        disabled={idx === 0}
                        onClick={() => handleMovePanel(panel.id, 'up')}
                        aria-label={isEn ? 'Move up' : 'أعلى'}
                        className="p-1 rounded hover:bg-white/20 disabled:opacity-30"
                      >
                        <ArrowUp className="w-3.5 h-3.5" />
                      </button>
                      <button
                        type="button"
                        disabled={idx === arr.length - 1}
                        onClick={() => handleMovePanel(panel.id, 'down')}
                        aria-label={isEn ? 'Move down' : 'أسفل'}
                        className="p-1 rounded hover:bg-white/20 disabled:opacity-30"
                      >
                        <ArrowDown className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>
                );
              })}
          </div>
        </div>
      )}

      {/* Interactive Supervisor Contractor Inspector */}
      {panels.find((p) => p.id === 'contractor_inspector')?.visible !== false && (
      <div
        data-testid="contractor-inspector-panel"
        style={{
          order: panels.find((p) => p.id === 'contractor_inspector')?.order ?? 0,
        }}
        className="glass-surface rounded-2xl p-4 sm:p-5 space-y-4"
      >
        <div className="flex flex-wrap items-center justify-between gap-4 pb-3 border-b border-slate-100 dark:border-slate-800">
          <div className="flex items-center gap-2.5">
            <div className="flex items-center justify-center w-9 h-9 rounded-xl bg-[#1E3A5F] text-white">
              <UserCheck className="w-4.5 h-4.5" aria-hidden="true" />
            </div>
            <div>
              <h2 className="text-sm font-bold text-slate-900 dark:text-slate-100">
                {isEn ? 'Selected Contractor Performance Summary' : 'ملخص أداء المقاول المحدد (لوحة المسؤول)'}
              </h2>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                {isEn
                  ? 'Choose a contractor to inspect average delay, total reports, and SLA compliance.'
                  : 'اختر اسم المقاول لعرض متوسط وقت التأخير، إجمالي عدد البلاغات، ونسبة التزام المواعيد.'}
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2 min-w-[220px]">
            <label
              htmlFor="contractor-inspector-select"
              className="text-xs font-semibold text-slate-700 dark:text-slate-300 whitespace-nowrap"
            >
              {isEn ? 'Contractor:' : 'اختر المقاول:'}
            </label>
            <select
              id="contractor-inspector-select"
              data-testid="contractor-inspector-select"
              value={activeContractorName}
              onChange={(e) => setSelectedContractor(e.target.value)}
              className="flex-1 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-3 py-2 text-xs font-bold text-slate-900 dark:text-slate-100 focus:border-[#1E3A5F] focus:outline-none"
            >
              {contractorNames.length === 0 ? (
                <option value="">{isEn ? 'No contractors found' : 'لا يوجد مقاولون مسجلون'}</option>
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
            {isEn ? 'No reports recorded for contractor inspection in this scope.' : 'لا توجد بلاغات مسجلة لعرض ملخص المقاول في هذا النطاق.'}
          </div>
        ) : (
          <div className="space-y-4">
            <div
              data-testid="contractor-inspector-kpis"
              className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4"
            >
              <div className="glass-subtle rounded-xl p-4 flex items-center gap-3">
                <div className="w-10 h-10 rounded-lg bg-sky-100 dark:bg-sky-950/70 text-[#1E3A5F] dark:text-sky-300 flex items-center justify-center shrink-0">
                  <FileCheck2 className="w-5 h-5" />
                </div>
                <div>
                  <span className="block text-[11px] font-semibold text-slate-500 dark:text-slate-400">
                    {isEn ? 'Total Reports' : 'إجمالي عدد البلاغات'}
                  </span>
                  <strong
                    data-testid="inspector-total-reports"
                    className="font-mono-num text-xl font-bold text-slate-900 dark:text-slate-100"
                  >
                    {activeContractorSummary.totalReports}
                  </strong>
                </div>
              </div>

              <div className="glass-subtle rounded-xl p-4 flex items-center gap-3">
                <div className="w-10 h-10 rounded-lg bg-amber-100 dark:bg-amber-950/70 text-amber-700 dark:text-amber-300 flex items-center justify-center shrink-0">
                  <Clock className="w-5 h-5" />
                </div>
                <div>
                  <span className="block text-[11px] font-semibold text-slate-500 dark:text-slate-400">
                    {isEn ? 'Avg Assignment Delay' : 'متوسط وقت التأخير'}
                  </span>
                  <strong
                    data-testid="inspector-avg-delay"
                    className={`font-mono-num text-xl font-bold ${
                      activeContractorSummary.avgDelayMinutes > effectiveThreshold
                        ? 'text-red-700 dark:text-red-400'
                        : 'text-slate-900 dark:text-slate-100'
                    }`}
                  >
                    {activeContractorSummary.avgDelayMinutes} {isEn ? 'min' : 'دقيقة'}
                  </strong>
                </div>
              </div>

              <div className="glass-subtle rounded-xl p-4 flex items-center gap-3">
                <div className="w-10 h-10 rounded-lg bg-emerald-100 dark:bg-emerald-950/70 text-emerald-700 dark:text-emerald-300 flex items-center justify-center shrink-0">
                  <CheckCircle2 className="w-5 h-5" />
                </div>
                <div>
                  <span className="block text-[11px] font-semibold text-slate-500 dark:text-slate-400">
                    {isEn ? 'On-Time Rate' : 'نسبة التزام المواعيد'}
                  </span>
                  <strong
                    data-testid="inspector-on-time-rate"
                    className="font-mono-num text-xl font-bold text-emerald-700 dark:text-emerald-400"
                  >
                    {activeContractorSummary.onTimeRate}%
                  </strong>
                </div>
              </div>

              <div className="glass-subtle rounded-xl p-4 space-y-1">
                <div className="flex items-center justify-between text-xs">
                  <span className="text-slate-500 dark:text-slate-400">{isEn ? 'Within Limit:' : 'منجزة ضمن الحد:'}</span>
                  <strong className="font-mono-num text-emerald-700 dark:text-emerald-400">
                    {activeContractorSummary.onTimeCount}
                  </strong>
                </div>
                <div className="flex items-center justify-between text-xs">
                  <span className="text-slate-500 dark:text-slate-400">{isEn ? `Delayed (> ${effectiveThreshold}m):` : `متأخرة (> ${effectiveThreshold} د):`}</span>
                  <strong className="font-mono-num text-red-700 dark:text-red-400">
                    {activeContractorSummary.delayedCount}
                  </strong>
                </div>
                <div className="flex items-center justify-between text-xs">
                  <span className="text-slate-500 dark:text-slate-400">{isEn ? 'Photo Docs:' : 'توثيق الصور:'}</span>
                  <strong className="font-mono-num text-slate-800 dark:text-slate-200">
                    {activeContractorSummary.documentationRate}%
                  </strong>
                </div>
              </div>
            </div>

            {activeContractorTypeBreakdown.length > 0 && (
              <div className="flex flex-wrap items-center gap-2 text-[11px] pt-1">
                <span className="font-semibold text-slate-600 dark:text-slate-400">
                  {isEn ? `Breakdown for ${activeContractorName}:` : `توزيع بلاغات ${activeContractorName}:`}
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
      )}

      {/* Panel 1: Distribution by Report Type (Pie + Bar) */}
      {panels.find((p) => p.id === 'by_type')?.visible !== false && (
      <div
        data-testid="analytics-by-type-panel"
        style={{
          order: panels.find((p) => p.id === 'by_type')?.order ?? 1,
        }}
        className="glass-surface rounded-2xl p-4 sm:p-5 space-y-4"
      >
        <div className="flex flex-wrap items-center justify-between gap-3 pb-3 border-b border-slate-200/70 dark:border-white/10">
          <div className="flex items-center gap-2">
            <PieChartIcon
              className="w-4.5 h-4.5 text-[#1E3A5F] dark:text-sky-400"
              aria-hidden="true"
            />
            <div>
              <h2 className="text-sm font-bold text-slate-900 dark:text-slate-100">
                {isEn ? 'Reports by Report Type (Pie + Bar)' : 'توزيع البلاغات حسب نوع البلاغ (دائري + عمودي)'}
              </h2>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                {isEn ? 'Detailed view of report shares and counts by category.' : 'نظرة تفصيلية لنسب وأعداد البلاغات لكل نوع بلاغ مسجل.'}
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
                isEn ? `by_report_type_${scopedMonth || 'all'}` : `توزيع_حسب_نوع_البلاغ_${scopedMonth || 'الكل'}`,
                isEn ? 'Export Report Type Distribution Panel' : 'تصدير لوحة توزيع أنواع البلاغات'
              )
            }
            className="accent-btn inline-flex items-center gap-1.5 whitespace-nowrap rounded-xl px-3.5 py-2 text-xs font-semibold text-white disabled:opacity-45 transition-all"
          >
            <Download className="w-3.5 h-3.5" aria-hidden="true" />
            {exportingPanel === 'type' ? (isEn ? 'Exporting...' : 'جاري التصدير...') : (isEn ? 'Export as PNG' : 'تصدير كصورة PNG')}
          </button>
        </div>

        {reportTypeData.length === 0 ? (
          <div className="py-12 text-center text-xs text-slate-500 dark:text-slate-400 border border-dashed border-slate-200 dark:border-slate-700 rounded-lg">
            {isEn ? 'No data available to display report type distribution.' : 'لا توجد بيانات لعرض توزيع أنواع البلاغات.'}
          </div>
        ) : (
          <div
            ref={typePanelRef}
            className="grid grid-cols-1 lg:grid-cols-2 gap-5 p-3 rounded-xl glass-subtle"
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
                      direction: isRtl ? 'rtl' : 'ltr',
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
                    name={isEn ? 'Reports Count' : 'عدد البلاغات'}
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
      )}

      {/* Panel 2: Distribution by Contractor (Pie + Bar) */}
      {panels.find((p) => p.id === 'by_contractor')?.visible !== false && (
      <div
        data-testid="analytics-by-contractor-panel"
        style={{
          order: panels.find((p) => p.id === 'by_contractor')?.order ?? 2,
        }}
        className="glass-surface rounded-2xl p-4 sm:p-5 space-y-4"
      >
        <div className="flex flex-wrap items-center justify-between gap-3 pb-3 border-b border-slate-200/70 dark:border-white/10">
          <div>
            <h2 className="text-sm font-bold text-slate-900 dark:text-slate-100">
              {isEn ? 'Reports by Contractor (Pie + Bar)' : 'توزيع البلاغات حسب المقاول (دائري + عمودي)'}
            </h2>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              {isEn
                ? `Compare contractor shares and SLA compliance (${effectiveThreshold}m limit) vs delays.`
                : `مقارنة حصص المقاولين ونسب الالتزام بالحد (${effectiveThreshold} دقيقة) مقابل المتأخرة.`}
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
                isEn ? `by_contractor_${scopedMonth || 'all'}` : `توزيع_حسب_المقاول_${scopedMonth || 'الكل'}`,
                isEn ? 'Export Contractor Distribution Panel' : 'تصدير لوحة توزيع المقاولين'
              )
            }
            className="accent-btn inline-flex items-center gap-1.5 whitespace-nowrap rounded-xl px-3.5 py-2 text-xs font-semibold text-white disabled:opacity-45 transition-all"
          >
            <Download className="w-3.5 h-3.5" aria-hidden="true" />
            {exportingPanel === 'contractor' ? (isEn ? 'Exporting...' : 'جاري التصدير...') : (isEn ? 'Export as PNG' : 'تصدير كصورة PNG')}
          </button>
        </div>

        {contractorPerformance.length === 0 ? (
          <div className="py-12 text-center text-xs text-slate-500 dark:text-slate-400 border border-dashed border-slate-200 dark:border-slate-700 rounded-lg">
            {isEn ? 'No contractor data found in the selected scope.' : 'لا توجد بيانات مقاولين في النطاق المختار.'}
          </div>
        ) : (
          <div
            ref={contractorPanelRef}
            className="grid grid-cols-1 lg:grid-cols-2 gap-5 p-3 rounded-xl glass-subtle"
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
                    name={isEn ? `Within Limit (≤ ${effectiveThreshold}${unitMin})` : `ضمن الحد (≤ ${effectiveThreshold} د)`}
                    fill="#10B981"
                    radius={[4, 4, 0, 0]}
                    maxBarSize={36}
                    isAnimationActive={false}
                  />
                  <Bar
                    dataKey="delayedCount"
                    name={isEn ? `Delayed (> ${effectiveThreshold}${unitMin})` : `متأخرة (> ${effectiveThreshold} د)`}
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
      )}

      {/* Panel 3: Yearly Completed On-Time vs Delayed Comparison */}
      {panels.find((p) => p.id === 'yearly_sla')?.visible !== false && (
      <div
        data-testid="analytics-yearly-sla-panel"
        style={{
          order: panels.find((p) => p.id === 'yearly_sla')?.order ?? 3,
        }}
        className="glass-surface rounded-2xl p-4 sm:p-5 space-y-4"
      >
        <div className="flex flex-wrap items-center justify-between gap-3 pb-3 border-b border-slate-200/70 dark:border-white/10">
          <div>
            <h2 className="text-sm font-bold text-slate-900 dark:text-slate-100">
              {isEn ? `Monthly On-Time vs Delayed Reports for ${activeYear}` : `مقارنة البلاغات المنجزة والمتأخرة لجميع أشهر سنة ${activeYear}`}
            </h2>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              {isEn ? 'Accurate monthly tracking of SLA completion versus delayed reports.' : 'متابعة شهرية دقيقة لمؤشر الإنجاز ضمن الموعد مقابل البلاغات المتأخرة.'}
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <select
              aria-label={isEn ? 'Comparison year' : 'سنة مقارنة المنجزة والمتأخرة'}
              value={activeYear}
              onChange={(e) => setSelectedYear(e.target.value)}
              className="font-mono-num rounded-xl glass-subtle px-3 py-1.5 text-xs font-semibold text-slate-800 dark:text-slate-200 focus:outline-none"
            >
              {availableYears.map((yr) => (
                <option key={yr} value={yr}>
                  {isEn ? `Year ${yr}` : `سنة ${yr}`}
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
                  isEn ? `yearly_ontime_vs_delayed_${activeYear}` : `مقارنة_سنوية_المنجز_والمتأخر_${activeYear}`,
                  isEn ? 'Export Yearly Comparison Panel' : 'تصدير لوحة المقارنة السنوية'
                )
              }
              className="accent-btn inline-flex items-center gap-1.5 whitespace-nowrap rounded-xl px-3.5 py-2 text-xs font-semibold text-white disabled:opacity-45 transition-all"
            >
              <Download className="w-3.5 h-3.5" aria-hidden="true" />
              {exportingPanel === 'yearly' ? (isEn ? 'Exporting...' : 'جاري التصدير...') : (isEn ? 'Export as PNG' : 'تصدير كصورة PNG')}
            </button>
          </div>
        </div>

        <div
          ref={yearlyPanelRef}
          dir="ltr"
          className="h-[290px] w-full p-3 rounded-xl glass-subtle"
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
                name={isEn ? `On Time (≤ ${effectiveThreshold}${unitMin})` : `المنجزة ضمن الحد (≤ ${effectiveThreshold} د)`}
                fill="#10B981"
                radius={[4, 4, 0, 0]}
                maxBarSize={28}
                isAnimationActive={false}
              />
              <Bar
                dataKey="delayedCount"
                name={isEn ? `Delayed (> ${effectiveThreshold}${unitMin})` : `المتأخرة (> ${effectiveThreshold} د)`}
                fill="#EF4444"
                radius={[4, 4, 0, 0]}
                maxBarSize={28}
                isAnimationActive={false}
              />
            </BarChart>
          </ResponsiveContainer>
        </div>
      </div>
      )}
    </motion.section>
  );
};
