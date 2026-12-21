import React, { Suspense, lazy, useEffect, useMemo, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import {
  Area,
  AreaChart,
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  Legend,
  Line,
  LineChart,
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
  Droplets,
  Eye,
  EyeOff,
  FileCheck2,
  FileText,
  Layers,
  MapPin,
  PieChart as PieChartIcon,
  RotateCcw,
  Search,
  SlidersHorizontal,
  Sparkles,
  TrendingUp,
  UserCheck,
  X,
} from 'lucide-react';
import {
  buildContractorPerformanceComparison,
  buildMonthlyOnTimeVsDelayedChartData,
  normalizeCustomColumnType,
  normalizeMonthKey,
  recordMonthKey,
  type CustomColumn,
  type ReportRecord,
} from '../utils/reportLogic';
import {
  applyFlowmeterCarryForward,
  parseNumericReading,
} from '../utils/flowmeterLogic';
import { resolveDynamicFormModel } from '../utils/dynamicTemplateForm';
import { summarizeTemplateAnalytics, buildAnalyticsPresentationHtml } from '../utils/templateAnalytics';
import { analyticsNounsForTemplate } from '../utils/analyticsLabels';
import {
  downloadDataUrl,
  renderChartElementToDataUrl,
  type ChartImageFormat,
} from '../utils/chartExport';
import {
  analyticsPanelLabelsFor,
  DEFAULT_ANALYTICS_PANELS,
  loadAnalyticsPanelsConfig,
  moveAnalyticsPanel,
  resetAnalyticsPanelsConfig,
  saveAnalyticsPanelsConfig,
  type AnalyticsPanelConfigItem,
  type AnalyticsPanelId,
} from '../utils/analyticsConfig';
import { useLanguage } from '../utils/i18n';
import { Collapsible } from './Collapsible';
import { buildSmartAnalyticsSummary } from '../utils/smartAnalyticsInsights';

// Power-BI-style indicators load on demand inside the analytics route.
const InteractiveIndicators = lazy(() =>
  import('./InteractiveIndicators').then((m) => ({ default: m.InteractiveIndicators }))
);
import type { PendingSaveFileRequest } from './SaveFileAsModal';

export interface ComprehensiveAnalyticsTemplateOption {
  id: string;
  name: string;
  reports: ReportRecord[];
  programName?: string;
  category?: string;
  columnTitles?: Record<string, string>;
  customColumns?: CustomColumn[];
  hiddenColumns?: string[];
  isFlowmeterMode?: boolean;
  kind?: 'flowmeter_monthly' | 'code' | 'customer_info' | 'meter_search';
}

interface ComprehensiveAnalyticsViewProps {
  reports: ReportRecord[];
  selectedMonth: string;
  maxDelayThreshold?: number;
  isDarkMode?: boolean;
  lowSpecMode?: boolean;
  onRequestSaveFile?: (request: PendingSaveFileRequest) => void;
  analyticsPanels?: AnalyticsPanelConfigItem[];
  onAnalyticsPanelsChange?: (panels: AnalyticsPanelConfigItem[]) => void;
  templateOptions?: ComprehensiveAnalyticsTemplateOption[];
  activeWorkspaceTemplateId?: string;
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

type ExtendedAnalysisModeId =
  | 'all'
  | AnalyticsPanelId
  | 'flowmeter_by_location'
  | 'flowmeter_timeline'
  | 'flowmeter_daily_series'
  | 'custom_overview';

const ANALYSIS_MODES: Array<{
  id: ExtendedAnalysisModeId;
  labelAr: string;
  labelEn: string;
  keywords: string;
}> = [
  {
    id: 'all',
    labelAr: 'التحليل الشامل (الكل)',
    labelEn: 'All Modes',
    keywords: 'الكل شامل جميع الرسوم المؤشرات overview all comprehensive charts',
  },
  {
    id: 'contractor_inspector',
    labelAr: 'ملخص أداء المقاول',
    labelEn: 'Contractor SLA',
    keywords: 'المقاول المقاولين ملخص الأداء فاحص contractor sla',
  },
  {
    id: 'by_type',
    labelAr: 'توزيع أنواع البلاغات',
    labelEn: 'By Type',
    keywords: 'النوع أنواع البلاغات توزيع دائري عمودي report type pie bar',
  },
  {
    id: 'by_contractor',
    labelAr: 'مقارنة المقاولين',
    labelEn: 'By Contractor',
    keywords: 'مقاولين مقارنة حصص التزام متأخرة contractor pie bar',
  },
  {
    id: 'yearly_sla',
    labelAr: 'المقارنة السنوية (SLA)',
    labelEn: 'Yearly SLA',
    keywords: 'سنوي شهري منجز متأخر أشهر سنة yearly monthly bar',
  },
];

const FLOWMETER_ANALYSIS_MODES: Array<{
  id: ExtendedAnalysisModeId;
  labelAr: string;
  labelEn: string;
  keywords: string;
}> = [
  {
    id: 'all',
    labelAr: 'التحليل الشامل للفولوميتر',
    labelEn: 'All Flowmeter Analytics',
    keywords: 'الكل شامل فولوميتر مياه كميات ترحيل carry forward total all',
  },
  {
    id: 'flowmeter_by_location',
    labelAr: 'توزيع الكميات حسب الموقع',
    labelEn: 'By Location / Village',
    keywords: 'موقع قرية مدينة توزيع مياه كميات location village chart',
  },
  {
    id: 'flowmeter_timeline',
    labelAr: 'التسلسل الزمني والترحيل التلقائي',
    labelEn: 'Daily Timeline & Carry-Forward',
    keywords: 'يومي زمني ترحيل تلقائي قراءة الفولوميتر timeline carry forward',
  },
  {
    id: 'flowmeter_daily_series',
    labelAr: 'استهلاك المياه اليومي (متعدد السلاسل)',
    labelEn: 'Daily Water Consumption Series',
    keywords: 'استهلاك يومي مياه قرى مدن مقارنة متعددة السلاسل daily water consumption series chart',
  },
];

const CUSTOM_TEMPLATE_OVERVIEW_MODE: {
  id: ExtendedAnalysisModeId;
  labelAr: string;
  labelEn: string;
  keywords: string;
} = {
  id: 'custom_overview',
  labelAr: 'مؤشرات وأعمدة القالب',
  labelEn: 'Template Columns & Metrics',
  keywords: 'قالب مخصص أعمدة مؤشرات أرقام custom template columns metrics',
};

export const ComprehensiveAnalyticsView: React.FC<
  ComprehensiveAnalyticsViewProps
> = ({
  reports,
  selectedMonth,
  maxDelayThreshold = 15,
  isDarkMode = false,
  lowSpecMode = false,
  onRequestSaveFile,
  analyticsPanels: controlledPanels,
  onAnalyticsPanelsChange,
  templateOptions,
  activeWorkspaceTemplateId,
}) => {
  const { language, isRtl, t } = useLanguage();
  const isEn = language === 'en';
  const unitMin = isEn ? 'm' : 'د';
  const unspecifiedLabel = isEn ? 'Unspecified' : 'غير محدد';
  const displayContractorName = (name: string) =>
    isEn && name === 'غير محدد' ? unspecifiedLabel : name;
  const effectiveThreshold = maxDelayThreshold > 0 ? maxDelayThreshold : 15;
  const [scope, setScope] = useState<'all' | 'month'>('all');
  const [selectedContractor, setSelectedContractor] = useState<string>('');
  const [selectedYear, setSelectedYear] = useState<string>(() =>
    String(new Date().getFullYear())
  );
  const [exportingPanel, setExportingPanel] = useState<string | null>(null);
  const [customizerOpen, setCustomizerOpen] = useState<boolean>(false);
  const [templateSearchQuery, setTemplateSearchQuery] = useState<string>('');
  const [selectedAnalysisMode, setSelectedAnalysisMode] = useState<ExtendedAnalysisModeId>('all');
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
    if (
      activeWorkspaceTemplateId &&
      (!templateOptions || templateOptions.some((t) => t.id === activeWorkspaceTemplateId))
    ) {
      return activeWorkspaceTemplateId;
    }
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

  const lastWorkspaceTemplateIdRef = useRef<string | undefined>(activeWorkspaceTemplateId);
  useEffect(() => {
    if (!activeWorkspaceTemplateId) return;
    if (lastWorkspaceTemplateIdRef.current !== activeWorkspaceTemplateId) {
      lastWorkspaceTemplateIdRef.current = activeWorkspaceTemplateId;
      if (templateList.some((t) => t.id === activeWorkspaceTemplateId)) {
        setSelectedTemplateId(activeWorkspaceTemplateId);
        setSelectedAnalysisMode('all');
        setSelectedContractor('');
        try {
          if (typeof localStorage !== 'undefined') {
            localStorage.setItem(ANALYTICS_TEMPLATE_STORAGE_KEY, activeWorkspaceTemplateId);
          }
        } catch {
          // ignore
        }
      }
    }
  }, [activeWorkspaceTemplateId, templateList]);

  const resolvedTemplateId = templateList.some((t) => t.id === selectedTemplateId)
    ? selectedTemplateId
    : templateList[0]?.id || 'workspace_main';

  const handleSelectTemplate = (id: string) => {
    setSelectedTemplateId(id);
    setSelectedAnalysisMode('all');
    setSelectedContractor('');
    try {
      if (typeof localStorage !== 'undefined') {
        localStorage.setItem(ANALYTICS_TEMPLATE_STORAGE_KEY, id);
      }
    } catch {
      // ignore
    }
  };

  const activeTemplate = useMemo(
    () => templateList.find((t) => t.id === resolvedTemplateId) || templateList[0],
    [templateList, resolvedTemplateId]
  );

  const activeFormModel = useMemo(
    () =>
      resolveDynamicFormModel({
        programName: activeTemplate?.programName || activeTemplate?.name,
        templateName: activeTemplate?.name,
        templateCategory: activeTemplate?.category,
        columnTitles: activeTemplate?.columnTitles,
        customColumns: activeTemplate?.customColumns,
        hiddenColumns: activeTemplate?.hiddenColumns,
        forceFlowmeterMode: activeTemplate?.isFlowmeterMode,
      }),
    [activeTemplate]
  );

  const isCustomTpl = activeFormModel.mode === 'custom_template';
  const isFlowmeterTpl = activeFormModel.mode === 'flowmeter';
  const tplTitles = activeTemplate?.columnTitles || {};
  // Naming follows the selected template (عدادات/عملاء/بلاغات/قراءات).
  const nouns = analyticsNounsForTemplate(activeTemplate?.kind, activeTemplate?.name, isFlowmeterTpl);
  const isBuiltinKind = activeTemplate?.kind === 'meter_search' || activeTemplate?.kind === 'customer_info';
  const entityLabel = isBuiltinKind
    ? (isEn ? nouns.entityEn : nouns.entityAr)
    : isCustomTpl
    ? tplTitles['المقاول'] || (isEn ? 'Entity / Owner' : 'الجهة / المسؤول')
    : isEn
    ? 'Contractor'
    : 'المقاول';
  const categoryLabel = isBuiltinKind
    ? (isEn ? nouns.categoryEn : nouns.categoryAr)
    : isCustomTpl
    ? tplTitles['نوع البلاغ'] || (isEn ? 'Category' : 'التصنيف / النوع')
    : isEn
    ? 'Report Type'
    : 'نوع البلاغ';
  const recordNounPlural = isEn ? nouns.pluralEn : nouns.pluralAr;
  const recordNounSingular = isEn ? nouns.singularEn : nouns.singularAr;

  const templateModesForActive = useMemo(() => {
    if (activeFormModel.mode === 'flowmeter') {
      return FLOWMETER_ANALYSIS_MODES;
    }
    if (activeFormModel.mode === 'custom_template') {
      const modes = [ANALYSIS_MODES[0], CUSTOM_TEMPLATE_OVERVIEW_MODE];
      if (activeFormModel.isCoreVisible('المقاول')) {
        modes.push(
          {
            ...ANALYSIS_MODES[1],
            labelAr: `ملخص أداء ${entityLabel}`,
            labelEn: `${entityLabel} Summary`,
          },
          {
            ...ANALYSIS_MODES[3],
            labelAr: `مقارنة ${entityLabel}`,
            labelEn: `By ${entityLabel}`,
          }
        );
      }
      if (activeFormModel.isCoreVisible('نوع البلاغ')) {
        modes.push({
          ...ANALYSIS_MODES[2],
          labelAr: `توزيع حسب ${categoryLabel}`,
          labelEn: `By ${categoryLabel}`,
        });
      }
      if (activeFormModel.isCoreVisible('تاريخ الإسناد')) {
        modes.push(ANALYSIS_MODES[4]);
      }
      return modes;
    }
    return ANALYSIS_MODES;
  }, [activeFormModel, entityLabel, categoryLabel]);

  const effectiveAnalysisMode: ExtendedAnalysisModeId = templateModesForActive.some(
    (m) => m.id === selectedAnalysisMode
  )
    ? selectedAnalysisMode
    : 'all';

  const normalizedSearch = templateSearchQuery.trim().toLowerCase();

  const filteredTemplateList = useMemo(() => {
    if (!normalizedSearch) return templateList;
    return templateList.filter(
      (opt) =>
        opt.name.toLowerCase().includes(normalizedSearch) ||
        opt.id.toLowerCase().includes(normalizedSearch)
    );
  }, [templateList, normalizedSearch]);

  const filteredAnalysisModes = useMemo(() => {
    if (!normalizedSearch) return templateModesForActive;
    return templateModesForActive.filter(
      (mode) =>
        mode.labelAr.toLowerCase().includes(normalizedSearch) ||
        mode.labelEn.toLowerCase().includes(normalizedSearch) ||
        mode.keywords.toLowerCase().includes(normalizedSearch)
    );
  }, [normalizedSearch, templateModesForActive]);

  const activeTemplateReports = useMemo(() => {
    return activeTemplate ? activeTemplate.reports : reports;
  }, [activeTemplate, reports]);

  // Presentation/PDF export per template (Power BI style): KPI cards,
  // breakdown charts, monthly trend and period summary for the
  // currently selected template only — reports stay separate per
  // template as Youssef directed.
  const exportAnalyticsPresentation = (mode: 'deck' | 'pdf') => {
    const summary = summarizeTemplateAnalytics(
      activeTemplate?.name || recordNounPlural,
      activeTemplateReports,
      nouns
    );
    const html = buildAnalyticsPresentationHtml(summary);
    if (mode === 'pdf') {
      const w = window.open('', '_blank');
      if (!w) return;
      w.document.write(html.replace('</body>', '<script>window.print()</script></body>'));
      w.document.close();
      return;
    }
    const url = URL.createObjectURL(new Blob([html], { type: 'text/html;charset=utf-8' }));
    const a = document.createElement('a');
    a.href = url;
    a.download = `عرض تحليلات ${summary.templateName} - ${new Date().toISOString().slice(0, 10)}.html`;
    a.click();
    URL.revokeObjectURL(url);
  };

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
  const flowmeterLocationPanelRef = useRef<HTMLDivElement | null>(null);
  const flowmeterTimelinePanelRef = useRef<HTMLDivElement | null>(null);
  const flowmeterDailySeriesPanelRef = useRef<HTMLDivElement | null>(null);
  const customOverviewPanelRef = useRef<HTMLDivElement | null>(null);

  const [flowmeterChartStyle, setFlowmeterChartStyle] = useState<'area' | 'bar' | 'line'>('area');

  const scopedMonth = scope === 'month' ? selectedMonth : '';
  const scopedReports = useMemo(
    () =>
      scopedMonth
        ? activeTemplateReports.filter((r) => recordMonthKey(r) === normalizeMonthKey(scopedMonth))
        : activeTemplateReports,
    [activeTemplateReports, scopedMonth]
  );

  const smartSummary = useMemo(
    () =>
      buildSmartAnalyticsSummary(scopedReports, {
        thresholdMinutes: effectiveThreshold,
      }),
    [scopedReports, effectiveThreshold]
  );

  const flowmeterAnalytics = useMemo(() => {
    if (activeFormModel.mode !== 'flowmeter') return null;
    const cols = activeTemplate?.customColumns || [];
    const carry = applyFlowmeterCarryForward(scopedReports, cols);
    // قالب الفلوميتر الشهري: كمية اليوم = بعد − قبل مباشرة، لا فرق
    // قراءة اليوم عن قراءة اليوم السابق (ترحيل القالب العادي).
    if (activeTemplate?.kind === 'flowmeter_monthly') {
      const rows = scopedReports.map((rec) => ({
        recordId: rec.id,
        date: rec.operationDate,
        location: rec.location || unspecifiedLabel,
        dailyQuantity: rec.consumption ?? 0,
        effectiveReading: rec.readingAfter ?? null,
        isCarriedForward: false,
      }));
      const byLocMap = new Map<string, { location: string; totalQuantity: number; entriesCount: number; carriedForwardDays: number; latestReading: number | null; latestDate: string }>();
      for (const row of rows) {
        const prev = byLocMap.get(row.location) || { location: row.location, totalQuantity: 0, entriesCount: 0, carriedForwardDays: 0, latestReading: null, latestDate: '' };
        prev.totalQuantity = Math.round((prev.totalQuantity + row.dailyQuantity) * 1000) / 1000;
        prev.entriesCount += 1;
        if (row.effectiveReading !== null && row.date >= prev.latestDate) {
          prev.latestReading = row.effectiveReading;
          prev.latestDate = row.date;
        }
        byLocMap.set(row.location, prev);
      }
      const byLocation = Array.from(byLocMap.values()).sort((a, b) => b.totalQuantity - a.totalQuantity);
      const timeline = [...rows]
        .sort((a, b) => a.date.localeCompare(b.date))
        .slice(-45)
        .map((row) => ({
          label: byLocation.length > 1 ? `${row.date} · ${row.location}` : row.date || row.location,
          date: row.date,
          location: row.location,
          dailyQuantity: row.dailyQuantity,
          effectiveReading: row.effectiveReading ?? 0,
          isCarriedForward: false,
        }));
      const dailySeriesMap = new Map<string, Record<string, number | string>>();
      for (const row of rows) {
        const existing = dailySeriesMap.get(row.date) || { date: row.date };
        const prevVal = typeof existing[row.location] === 'number' ? (existing[row.location] as number) : 0;
        existing[row.location] = Math.round((prevVal + row.dailyQuantity) * 1000) / 1000;
        dailySeriesMap.set(row.date, existing);
      }
      return {
        carry: {
          ...carry,
          rows: rows.map((r) => ({ ...r, flowmeterBucket: r.location, rawReading: r.effectiveReading, previousReading: null, isBaseline: false, isNegativeDelta: r.dailyQuantity < 0, photoDataUrl: '' })),
          totalQuantity: Math.round(rows.reduce((sum, r) => sum + r.dailyQuantity, 0) * 1000) / 1000,
          carriedForwardCount: 0,
        },
        byLocation,
        timeline,
        dailyTimeSeries: Array.from(dailySeriesMap.values()).sort((a, b) => String(a.date || '').localeCompare(String(b.date || ''))),
        allLocations: Array.from(byLocMap.keys()),
      };
    }
    const byLocMap = new Map<
      string,
      {
        location: string;
        totalQuantity: number;
        entriesCount: number;
        carriedForwardDays: number;
        latestReading: number | null;
        latestDate: string;
      }
    >();

    for (const row of carry.rows) {
      const loc = row.location || unspecifiedLabel;
      const prev = byLocMap.get(loc) || {
        location: loc,
        totalQuantity: 0,
        entriesCount: 0,
        carriedForwardDays: 0,
        latestReading: null,
        latestDate: '',
      };
      prev.totalQuantity = Math.round((prev.totalQuantity + row.dailyQuantity) * 1000) / 1000;
      prev.entriesCount += 1;
      if (row.isCarriedForward) prev.carriedForwardDays += 1;
      if (row.effectiveReading !== null) {
        prev.latestReading = row.effectiveReading;
        prev.latestDate = row.date;
      }
      byLocMap.set(loc, prev);
    }

    const byLocation = Array.from(byLocMap.values()).sort(
      (a, b) => b.totalQuantity - a.totalQuantity
    );

    const timeline = [...carry.rows]
      .sort((a, b) => a.date.localeCompare(b.date))
      .slice(-45)
      .map((row) => ({
        label: byLocation.length > 1 ? `${row.date} · ${row.location}` : row.date || row.location,
        date: row.date,
        location: row.location,
        dailyQuantity: row.dailyQuantity,
        effectiveReading: row.effectiveReading ?? 0,
        isCarriedForward: row.isCarriedForward,
      }));

    const dailySeriesMap = new Map<string, Record<string, number | string>>();
    const locationSet = new Set<string>();
    for (const row of carry.rows) {
      const d = row.date || unspecifiedLabel;
      const loc = row.location || unspecifiedLabel;
      locationSet.add(loc);
      const existing = dailySeriesMap.get(d) || { date: d };
      const prevVal = typeof existing[loc] === 'number' ? (existing[loc] as number) : 0;
      existing[loc] = Math.round((prevVal + row.dailyQuantity) * 1000) / 1000;
      dailySeriesMap.set(d, existing);
    }
    const allLocations = Array.from(locationSet);
    const dailyTimeSeries = Array.from(dailySeriesMap.values()).sort((a, b) =>
      String(a.date || '').localeCompare(String(b.date || ''))
    );

    return {
      carry,
      byLocation,
      timeline,
      dailyTimeSeries,
      allLocations,
    };
  }, [activeFormModel.mode, activeTemplate?.customColumns, activeTemplate?.kind, scopedReports, unspecifiedLabel]);

  const customTemplateAnalytics = useMemo(() => {
    if (activeFormModel.mode !== 'custom_template') return null;
    const titles = activeTemplate?.columnTitles || {};
    const visibleCols = activeFormModel.visibleCustomColumns;

    const numericSummaries = visibleCols
      .filter((col) => normalizeCustomColumnType(col.type) === 'number')
      .map((col) => {
        const label = titles[col.id] || titles[col.name] || col.name;
        const vals: number[] = [];
        for (const rec of scopedReports) {
          const parsed = parseNumericReading(
            rec.customValues?.[col.id] ?? rec.customValues?.[col.name]
          );
          if (parsed !== null) vals.push(parsed);
        }
        const sum = Math.round(vals.reduce((acc, v) => acc + v, 0) * 1000) / 1000;
        const avg = vals.length > 0 ? Math.round((sum / vals.length) * 100) / 100 : 0;
        const max = vals.length > 0 ? Math.max(...vals) : 0;
        return { id: col.id, label, count: vals.length, sum, avg, max };
      });

    const useLocationGroup = activeFormModel.isCoreVisible('الموقع');
    const primaryLabel = useLocationGroup
      ? titles['الموقع'] || (isEn ? 'Location' : 'الموقع')
      : visibleCols[0]
      ? titles[visibleCols[0].id] || visibleCols[0].name
      : titles['نوع البلاغ'] || (isEn ? 'Category' : 'التصنيف');

    const groupCounts = new Map<string, number>();
    for (const rec of scopedReports) {
      let keyVal = '';
      if (useLocationGroup) {
        keyVal = rec.location?.trim() || '';
      } else if (visibleCols[0]) {
        keyVal = (
          rec.customValues?.[visibleCols[0].id] ??
          rec.customValues?.[visibleCols[0].name] ??
          ''
        ).trim();
      } else {
        keyVal = rec.reportType?.trim() || '';
      }
      const key = keyVal || unspecifiedLabel;
      groupCounts.set(key, (groupCounts.get(key) ?? 0) + 1);
    }

    const groupBreakdown = Array.from(groupCounts.entries())
      .map(([name, value]) => ({ name, value }))
      .sort((a, b) => b.value - a.value)
      .slice(0, 12);

    return {
      visibleCustomCount: visibleCols.length,
      numericSummaries,
      primaryLabel,
      groupBreakdown,
      hasContractorCol: activeFormModel.isCoreVisible('المقاول'),
      hasTypeCol: activeFormModel.isCoreVisible('نوع البلاغ'),
      hasDelaySlaCols:
        activeFormModel.isCoreVisible('تاريخ الإسناد') ||
        activeFormModel.isCoreVisible('وقت إسناد العملية'),
    };
  }, [activeFormModel, activeTemplate?.columnTitles, scopedReports, isEn, unspecifiedLabel]);

  const reportTypeData = useMemo(() => {
    const counts = new Map<string, number>();
    for (const r of scopedReports) {
      const key = r.reportType.trim() || unspecifiedLabel;
      counts.set(key, (counts.get(key) ?? 0) + 1);
    }
    return Array.from(counts.entries())
      .map(([name, value]) => ({ name, value }))
      .sort((a, b) => b.value - a.value);
  }, [scopedReports, unspecifiedLabel]);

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
        name: displayContractorName(item.contractor),
        value: item.totalReports,
      })),
    [contractorPerformance, isEn]
  );
  const contractorPerformanceForDisplay = useMemo(
    () => contractorPerformance.map((item) => ({
      ...item,
      contractor: displayContractorName(item.contractor),
    })),
    [contractorPerformance, isEn]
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
      const k = r.reportType.trim() || unspecifiedLabel;
      counts.set(k, (counts.get(k) ?? 0) + 1);
    }
    return Array.from(counts.entries())
      .map(([name, count]) => ({ name, count }))
      .sort((a, b) => b.count - a.count);
  }, [scopedReports, activeContractorName, unspecifiedLabel]);

  const availableYears = useMemo(() => {
    const set = new Set<string>([String(new Date().getFullYear())]);
    for (const r of activeTemplateReports) {
      const yr = recordMonthKey(r).slice(0, 4);
      if (/^\d{4}$/.test(yr)) set.add(yr);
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
      data-analytics-mode={activeFormModel.mode}
      dir={isRtl ? 'rtl' : 'ltr'}
      initial={{ opacity: 0, y: 8 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.22, ease: [0.22, 1, 0.36, 1] }}
      className="flex flex-col gap-6"
    >
      {/* Glassmorphic Analysis Template Selector Card with Real-Time Search & Mode Switcher */}
      <div
        data-testid="analysis-template-selector-card"
        data-glass-enhanced="true"
        data-low-spec={String(lowSpecMode)}
        className={`sticky top-2 z-40 overflow-hidden rounded-2xl p-4 sm:p-5 space-y-4 border border-sky-400/35 dark:border-sky-300/20 shadow-lg transition-all duration-300 ${
          lowSpecMode
            ? 'bg-white/95 dark:bg-slate-900/95'
            : 'bg-white/70 dark:bg-slate-900/55 backdrop-blur-xl ring-1 ring-white/50 dark:ring-white/10'
        }`}
      >
        {!lowSpecMode && (
          <div
            aria-hidden="true"
            className="pointer-events-none absolute -top-24 -end-16 h-48 w-48 rounded-full bg-gradient-to-br from-sky-400/20 via-indigo-400/15 to-transparent blur-2xl"
          />
        )}

        <div className="relative flex flex-wrap items-center justify-between gap-4">
          <div className="flex items-center gap-3 min-w-0">
            <div className="w-10 h-10 rounded-xl bg-gradient-to-br from-[#1E3A5F] to-sky-700 text-white flex items-center justify-center shrink-0 shadow-sm ring-1 ring-white/20">
              <Layers className="w-5 h-5 text-sky-300" aria-hidden="true" />
            </div>
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-2">
                <h2 className="text-sm font-bold text-slate-900 dark:text-slate-100">
                  {isEn ? 'Analysis Template Selector' : 'اختيار قالب التحليل'}
                </h2>
                {activeTemplate && (
                  <span
                    data-testid="active-analysis-template-badge"
                    className="inline-flex items-center gap-1 rounded-lg bg-sky-500/12 border border-sky-400/30 px-2 py-0.5 text-[10px] font-bold text-sky-700 dark:text-sky-300"
                  >
                    <Sparkles className="w-3 h-3" aria-hidden="true" />
                    <span className="truncate max-w-[180px]">{activeTemplate.name}</span>
                  </span>
                )}
              </div>
              <p className="text-xs text-slate-600 dark:text-slate-300/80 mt-0.5">
                {isEn
                  ? 'Search active templates & analysis modes in real time with smooth glass transitions.'
                  : 'ابحث فورياً في القوالب النشطة وأوضاع التحليل مع انتقالات سلسة ومؤثرات زجاجية.'}
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2.5 flex-1 sm:flex-initial min-w-[260px]">
            {/* Real-Time Search Input */}
            <div className="relative flex-1 sm:w-64 min-w-[210px]">
              <Search
                className="w-3.5 h-3.5 text-slate-400 dark:text-slate-400 absolute start-3 top-1/2 -translate-y-1/2 pointer-events-none"
                aria-hidden="true"
              />
              <input
                type="search"
                data-testid="analysis-template-search-input"
                aria-label={isEn ? 'Search templates and analysis modes' : 'بحث في القوالب وأوضاع التحليل'}
                value={templateSearchQuery}
                onChange={(e) => setTemplateSearchQuery(e.target.value)}
                placeholder={isEn ? 'Search templates or modes...' : 'بحث فوري في القوالب وأوضاع التحليل...'}
                className={`w-full rounded-xl border border-slate-300/80 dark:border-white/15 ps-8 pe-8 py-2 text-xs font-medium text-slate-900 dark:text-slate-100 placeholder:text-slate-400 focus:border-sky-500 focus:outline-none focus:ring-2 focus:ring-sky-500/20 transition-all ${
                  lowSpecMode
                    ? 'bg-white dark:bg-slate-800'
                    : 'bg-white/75 dark:bg-slate-800/70 backdrop-blur-md'
                }`}
              />
              {templateSearchQuery && (
                <button
                  type="button"
                  data-testid="analysis-template-search-clear-btn"
                  aria-label={isEn ? 'Clear search' : 'مسح البحث'}
                  onClick={() => setTemplateSearchQuery('')}
                  className="absolute end-2 top-1/2 -translate-y-1/2 p-1 rounded-md text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 cursor-pointer"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              )}
            </div>

            {/* Accessible Select Dropdown */}
            <select
              aria-label={isEn ? 'Analysis template' : 'قالب التحليل'}
              data-testid="analysis-template-selector-select"
              value={resolvedTemplateId}
              onChange={(e) => handleSelectTemplate(e.target.value)}
              className={`w-full sm:w-auto min-w-[210px] rounded-xl border border-slate-300/80 dark:border-white/15 px-3.5 py-2 text-xs font-bold text-slate-900 dark:text-slate-100 focus:border-sky-500 focus:outline-none transition-colors ${
                lowSpecMode
                  ? 'bg-white dark:bg-slate-800'
                  : 'bg-white/80 dark:bg-slate-800/75 backdrop-blur-md'
              }`}
            >
              {(filteredTemplateList.length > 0 ? filteredTemplateList : templateList).map((opt) => (
                <option key={opt.id} value={opt.id}>
                  {opt.name} ({opt.reports.length} {(() => { const on = analyticsNounsForTemplate(opt.kind, opt.name, opt.isFlowmeterMode); return isEn ? on.singularEn : on.singularAr; })()})
                </option>
              ))}
            </select>
          </div>
        </div>

        {/* Interactive Filtered Template Cards & Analysis Modes Bar */}
        <div className="relative space-y-2.5 pt-2 border-t border-slate-200/70 dark:border-white/10">
          {filteredTemplateList.length === 0 && filteredAnalysisModes.length === 0 ? (
            <div
              data-testid="analysis-template-search-empty"
              className="rounded-xl border border-dashed border-slate-300 dark:border-slate-700 px-3 py-2.5 text-center text-xs text-slate-500 dark:text-slate-400"
            >
              {isEn
                ? `No templates or analysis modes match "${templateSearchQuery}".`
                : `لا توجد قوالب أو أوضاع تحليل مطابقة لعبارة "${templateSearchQuery}".`}
            </div>
          ) : (
            <>
              {filteredTemplateList.length > 0 && (
                <div
                  data-testid="analysis-template-quick-list"
                  className="flex flex-wrap items-center gap-2"
                >
                  <span className="text-[11px] font-bold text-slate-500 dark:text-slate-400">
                    {isEn ? 'Active Templates:' : 'القوالب النشطة:'}
                  </span>
                  {filteredTemplateList.map((opt) => {
                    const isSelected = opt.id === resolvedTemplateId;
                    return (
                      <button
                        key={opt.id}
                        type="button"
                        data-testid={`analysis-template-option-btn-${opt.id}`}
                        onClick={() => handleSelectTemplate(opt.id)}
                        className={`inline-flex items-center gap-1.5 rounded-xl px-3 py-1.5 text-xs font-bold border transition-all duration-200 cursor-pointer ${
                          isSelected
                            ? 'bg-[#1E3A5F] dark:bg-sky-600 text-white border-sky-400/60 shadow-sm scale-[1.01]'
                            : 'glass-subtle text-slate-700 dark:text-slate-200 border-slate-200/80 dark:border-white/10 hover:border-sky-400/50 hover:bg-white/60 dark:hover:bg-slate-800/70'
                        }`}
                      >
                        <span className="truncate max-w-[190px]">{opt.name}</span>
                        <span
                          className={`font-mono-num text-[10px] px-1.5 py-0.2 rounded-md ${
                            isSelected
                              ? 'bg-white/20 text-white'
                              : 'bg-slate-200/80 dark:bg-slate-700/80 text-slate-700 dark:text-slate-200'
                          }`}
                        >
                          {opt.reports.length}
                        </span>
                      </button>
                    );
                  })}
                </div>
              )}

              {filteredAnalysisModes.length > 0 && (
                <div
                  data-testid="analysis-mode-switcher"
                  role="group"
                  aria-label={isEn ? 'Analysis modes' : 'أوضاع التحليل'}
                  className="flex flex-wrap items-center gap-1.5"
                >
                  <span className="text-[11px] font-bold text-slate-500 dark:text-slate-400">
                    {isEn ? 'Analysis Mode:' : 'وضع التحليل:'}
                  </span>
                  {filteredAnalysisModes.map((mode) => {
                    const active = effectiveAnalysisMode === mode.id;
                    return (
                      <button
                        key={mode.id}
                        type="button"
                        data-testid={`analysis-mode-btn-${mode.id}`}
                        onClick={() => setSelectedAnalysisMode(mode.id)}
                        className={`rounded-lg px-2.5 py-1 text-[11px] font-semibold border transition-all duration-200 cursor-pointer ${
                          active
                            ? 'border-sky-500/70 bg-sky-500/15 text-sky-800 dark:text-sky-200 shadow-xs'
                            : 'border-transparent bg-slate-100/70 dark:bg-slate-800/50 text-slate-600 dark:text-slate-300 hover:border-slate-300/60 dark:hover:border-white/15'
                        }`}
                      >
                        {isEn ? mode.labelEn : mode.labelAr}
                      </button>
                    );
                  })}
                </div>
              )}
            </>
          )}
        </div>
      </div>

      {/* Page Header & Scope Switch */}
      <div className="glass-surface rounded-2xl p-4 sm:p-5 flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-lg font-bold text-slate-900 dark:text-slate-100 flex items-center gap-2">
            {activeFormModel.mode === 'flowmeter' ? (
              <Droplets
                className="w-5 h-5 text-sky-600 dark:text-sky-400"
                aria-hidden="true"
              />
            ) : (
              <BarChart3
                className="w-5 h-5 text-[#1E3A5F] dark:text-sky-400"
                aria-hidden="true"
              />
            )}
            <span>
              {activeFormModel.mode === 'flowmeter'
                ? isEn
                  ? `Flowmeter & Water Analytics — ${activeTemplate?.name || ''}`
                  : `التحليل الشامل للفولوميتر وتوزيع المياه — ${activeTemplate?.name || ''}`
                : activeFormModel.mode === 'custom_template'
                ? isEn
                  ? `Template Analytics — ${activeTemplate?.name || ''}`
                  : `التحليل الشامل لقالب: ${activeTemplate?.name || ''}`
                : isEn
                ? `Comprehensive ${nouns.pluralEn} Analytics — ${activeTemplate?.name || ''}`
                : `لوحة التحليلات الشاملة لـ${nouns.pluralAr} — ${activeTemplate?.name || ''}`}
            </span>
          </h1>
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
            {activeFormModel.mode === 'flowmeter'
              ? isEn
                ? 'Dynamic analytics matching Flowmeter columns, Carry-Forward days (Qty = 0), location totals, and calculated TOTAL volume.'
                : 'مؤشرات مخصصة لأعمدة الفولوميتر مع حسابات الترحيل التلقائي (Carry-Forward)، توزيع الكميات حسب الموقع/القرية، والإجمالي TOTAL التلقائي.'
              : activeFormModel.mode === 'custom_template'
              ? isEn
                ? 'Custom analytics tailored dynamically to this template’s active columns, numeric totals, and operational breakdown.'
                : 'تحليلات مخصصة تتكيّف تلقائياً مع أعمدة القالب المختار ومجموع الحقول الرقمية والتوزيعات النشطة.'
              : isEn
              ? `Interactive pie and bar charts by ${nouns.categoryEn.toLowerCase()} and ${nouns.entityEn.toLowerCase()} with PNG export.`
              : `رسوم بيانية تفاعلية (دائرية وعمودية) لتوزيع ${nouns.pluralAr} حسب ${nouns.categoryAr} و${nouns.entityAr}، مع تصدير اللوحات كصور PNG.`}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            data-testid="export-analytics-presentation-btn"
            onClick={() => exportAnalyticsPresentation('deck')}
            className="inline-flex items-center gap-1.5 rounded-xl bg-indigo-600 text-white px-3 py-1.5 text-xs font-bold hover:bg-indigo-500 whitespace-nowrap shrink-0"
          >
            <Download className="w-3.5 h-3.5" />
            <span>{isEn ? 'Export presentation' : 'تصدير عرض تقديمي'}</span>
          </button>
          <button
            type="button"
            data-testid="export-analytics-pdf-btn"
            onClick={() => exportAnalyticsPresentation('pdf')}
            className="inline-flex items-center gap-1.5 rounded-xl border border-indigo-400 text-indigo-700 dark:text-indigo-300 px-3 py-1.5 text-xs font-bold whitespace-nowrap shrink-0"
          >
            <FileText className="w-3.5 h-3.5" />
            <span>{isEn ? 'Export PDF' : 'تصدير PDF'}</span>
          </button>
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

      {activeFormModel.mode !== 'flowmeter' && (
        <Suspense
          fallback={
            <div
              data-testid="indicators-skeleton"
              className="glass-surface animate-pulse rounded-[1.75rem] p-6 space-y-4"
            >
              <div className="h-4 w-44 rounded-full bg-slate-400/25" />
              <div className="grid grid-cols-2 gap-3 xl:grid-cols-4">
                {[0, 1, 2, 3].map((i) => (
                  <div key={i} className="h-28 rounded-3xl bg-slate-400/15" />
                ))}
              </div>
              <div className="h-48 rounded-3xl bg-slate-400/12" />
            </div>
          }
        >
          <InteractiveIndicators
            reports={activeTemplateReports}
            thresholdMinutes={effectiveThreshold}
            isEn={isEn}
            isDarkMode={isDarkMode}
            nouns={nouns}
          />
        </Suspense>
      )}


      {/* تحليل ذكي: اتجاه وتوقع وشذوذ وتركّز وجودة بيانات من السجلات نفسها */}
      {smartSummary.insights.length > 0 && (
        <section
          data-testid="smart-analytics-insights"
          className="glass-surface rounded-[1.75rem] p-5 space-y-4 border border-violet-500/30"
        >
          <div className="flex flex-wrap items-center gap-2">
            <Sparkles className="w-5 h-5 text-violet-500" aria-hidden="true" />
            <h2 className="text-sm font-black text-slate-900 dark:text-slate-50">
              {isEn ? 'Smart Analysis' : 'التحليل الذكي'}
            </h2>
            <span className="text-[11px] text-slate-500 dark:text-slate-400">
              {isEn
                ? `Trend, forecast, anomalies, concentration and data quality from ${smartSummary.total} records`
                : `اتجاه وتوقع وأيام شاذة وتركّز وجودة بيانات من ${smartSummary.total} سجلاً فعلياً`}
            </span>
            {smartSummary.forecastNext7Days !== null && (
              <span
                data-testid="smart-forecast-7d"
                className="ms-auto rounded-full border border-violet-500/40 bg-violet-500/10 px-3 py-1 text-[11px] font-bold text-violet-700 dark:text-violet-300"
              >
                {isEn
                  ? `Next 7 days ≈ ${smartSummary.forecastNext7Days}`
                  : `توقع 7 أيام قادمة ≈ ${smartSummary.forecastNext7Days} سجلاً`}
              </span>
            )}
          </div>
          <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-3">
            {smartSummary.insights.map((insight) => (
              <article
                key={insight.id}
                data-testid={`smart-insight-${insight.id}`}
                className={`rounded-2xl border p-4 space-y-1.5 ${
                  insight.severity === 'high'
                    ? 'border-rose-500/50 bg-rose-500/10'
                    : insight.severity === 'medium'
                      ? 'border-amber-500/50 bg-amber-500/10'
                      : insight.severity === 'positive'
                        ? 'border-emerald-500/50 bg-emerald-500/10'
                        : 'border-sky-500/40 bg-sky-500/5'
                }`}
              >
                <h3 className="text-xs font-black text-slate-900 dark:text-slate-50">
                  {isEn ? insight.titleEn : insight.titleAr}
                </h3>
                <p className="text-[11px] leading-relaxed text-slate-600 dark:text-slate-300">
                  {isEn ? insight.detailEn : insight.detailAr}
                </p>
              </article>
            ))}
          </div>
        </section>
      )}

      {/* Smooth Animated Template Workspace Wrapper */}
      <AnimatePresence mode="wait">
        <motion.div
          key={`${resolvedTemplateId}:${activeFormModel.mode}:${effectiveAnalysisMode}`}
          data-testid="analytics-template-transition-container"
          data-template-mode={activeFormModel.mode}
          initial={lowSpecMode ? false : { opacity: 0, y: 10, scale: 0.992 }}
          animate={{ opacity: 1, y: 0, scale: 1 }}
          exit={lowSpecMode ? undefined : { opacity: 0, y: -8, scale: 0.992 }}
          transition={
            lowSpecMode
              ? { duration: 0 }
              : { duration: 0.24, ease: [0.22, 1, 0.36, 1] }
          }
          className="flex flex-col gap-6"
        >
      {activeTemplateReports.length === 0 && (
        <div
          data-testid="analytics-template-empty-state"
          className="glass-surface rounded-2xl p-8 text-center space-y-3 border border-dashed border-slate-300 dark:border-slate-700"
        >
          <div className="w-12 h-12 rounded-full bg-slate-100 dark:bg-slate-800 text-slate-400 flex items-center justify-center mx-auto">
            <FileText className="w-6 h-6" />
          </div>
          <h3 className="text-sm font-bold text-slate-800 dark:text-slate-200">
            {isCustomTpl || isFlowmeterTpl
              ? isEn
                ? `No ${recordNounPlural.toLowerCase()} found in "${activeTemplate?.name || ''}" yet`
                : `لا توجد ${recordNounPlural} مسجلة في «${activeTemplate?.name || ''}» بعد`
              : isEn
              ? 'No records found in this template yet'
              : `لا توجد ${nouns.pluralAr} مسجلة في هذا القالب بعد`}
          </h3>
          <p className="text-xs text-slate-500 dark:text-slate-400 max-w-md mx-auto">
            {isCustomTpl || isFlowmeterTpl
              ? isEn
                ? `Add entries directly in "${activeTemplate?.name || ''}" to generate live charts and metrics for its columns.`
                : `أضف سجلات داخل قالب «${activeTemplate?.name || ''}» لعرض الرسوم البيانية والمؤشرات المحسوبة من أعمدته.`
              : isEn
              ? 'Switch back to the Main Reports Board or add records to this template workspace to view complete statistical analytics.'
              : `قم بإضافة ${nouns.pluralAr} إلى هذا القالب أو اختر قالبًا آخر لعرض التحليلات الشاملة.`}
          </p>
        </div>
      )}

      <Collapsible open={customizerOpen}>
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
                const label = analyticsPanelLabelsFor(nouns)[panel.id];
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
      </Collapsible>

      {/* Specialized Flowmeter / Water Distribution Analytics */}
      {activeFormModel.mode === 'flowmeter' && flowmeterAnalytics && (
        <div data-testid="flowmeter-analytics-section" className="flex flex-col gap-6">
          <div
            data-testid="flowmeter-analytics-kpi-strip"
            className="grid grid-cols-2 lg:grid-cols-4 gap-3"
          >
            <div className="glass-surface rounded-2xl border border-sky-400/35 p-4 space-y-1">
              <div className="flex items-center justify-between text-xs font-bold text-sky-700 dark:text-sky-300">
                <span>{isEn ? 'Calculated TOTAL Volume' : 'إجمالي الكمية المحسوبة (TOTAL)'}</span>
                <Droplets className="w-4 h-4 shrink-0" aria-hidden="true" />
              </div>
              <p
                data-testid="flowmeter-analytics-total-qty"
                className="text-2xl font-extrabold font-mono-num text-slate-900 dark:text-white"
              >
                {flowmeterAnalytics.carry.totalQuantity.toLocaleString('en-US')}
              </p>
              <p className="text-[11px] text-slate-500 dark:text-slate-400">
                {isEn ? 'Sum of positive daily meter deltas' : 'مجموع الفروقات اليومية التلقائي'}
              </p>
            </div>

            <div className="glass-surface rounded-2xl border border-emerald-400/35 p-4 space-y-1">
              <div className="flex items-center justify-between text-xs font-bold text-emerald-700 dark:text-emerald-300">
                <span>{isEn ? 'Recorded Entries' : 'إجمالي القراءات والسجلات'}</span>
                <TrendingUp className="w-4 h-4 shrink-0" aria-hidden="true" />
              </div>
              <p className="text-2xl font-extrabold font-mono-num text-emerald-800 dark:text-emerald-200">
                {flowmeterAnalytics.carry.rows.length}
              </p>
              <p className="text-[11px] text-slate-500 dark:text-slate-400">
                {isEn
                  ? `${flowmeterAnalytics.byLocation.length} location(s)`
                  : `موزعة على ${flowmeterAnalytics.byLocation.length} موقع / قرية`}
              </p>
            </div>

            <div className="glass-surface rounded-2xl border border-amber-400/35 p-4 space-y-1">
              <div className="flex items-center justify-between text-xs font-bold text-amber-700 dark:text-amber-300">
                <span>{isEn ? 'Carry-Forward Days (Qty = 0)' : 'أيام الترحيل التلقائي (0)'}</span>
                <Clock className="w-4 h-4 shrink-0" aria-hidden="true" />
              </div>
              <p
                data-testid="flowmeter-analytics-carry-count"
                className="text-2xl font-extrabold font-mono-num text-amber-800 dark:text-amber-200"
              >
                {flowmeterAnalytics.carry.carriedForwardCount}
              </p>
              <p className="text-[11px] text-slate-500 dark:text-slate-400">
                {isEn ? 'Empty reading carried from previous' : 'قراءة مرحّلة من آخر يوم مسجل'}
              </p>
            </div>

            <div className="glass-surface rounded-2xl border border-violet-400/35 p-4 space-y-1">
              <div className="flex items-center justify-between text-xs font-bold text-violet-700 dark:text-violet-300">
                <span>{isEn ? 'Negative Delta Warnings' : 'تنبيهات تناقص القراءة'}</span>
                <MapPin className="w-4 h-4 shrink-0" aria-hidden="true" />
              </div>
              <p className="text-2xl font-extrabold font-mono-num text-violet-900 dark:text-violet-200">
                {flowmeterAnalytics.carry.negativeWarningsCount}
              </p>
              <p className="text-[11px] text-slate-500 dark:text-slate-400">
                {isEn ? 'Readings lower than carried value' : 'قراءات أقل من القراءة المرحلة'}
              </p>
            </div>
          </div>

          {(effectiveAnalysisMode === 'all' || effectiveAnalysisMode === 'flowmeter_by_location') && (
            <div
              data-testid="flowmeter-location-analytics-panel"
              className="glass-surface rounded-2xl p-4 sm:p-5 space-y-4"
            >
              <div className="flex flex-wrap items-center justify-between gap-3 pb-3 border-b border-slate-200/70 dark:border-white/10">
                <div>
                  <h2 className="text-sm font-bold text-slate-900 dark:text-slate-100">
                    {isEn
                      ? 'Distributed Water Volume by Location / Village'
                      : 'توزيع كميات المياه المحسوبة حسب الموقع / القرية'}
                  </h2>
                  <p className="text-xs text-slate-500 dark:text-slate-400">
                    {isEn
                      ? 'Calculated totals per location with latest recorded or carried-forward meter reading.'
                      : 'إجمالي الكميات اليومية المحسوبة لكل موقع مع آخر قراءة عداد مسجلة أو مرحّلة.'}
                  </p>
                </div>
                <button
                  type="button"
                  data-testid="export-flowmeter-location-png-btn"
                  disabled={exportingPanel === 'fm_loc' || flowmeterAnalytics.byLocation.length === 0}
                  onClick={() =>
                    void handleExportPanelPng(
                      'fm_loc',
                      flowmeterLocationPanelRef,
                      `flowmeter_locations_${scopedMonth || 'all'}`,
                      isEn ? 'Export Flowmeter Location Panel' : 'تصدير لوحة كميات المواقع'
                    )
                  }
                  className="accent-btn inline-flex items-center gap-1.5 whitespace-nowrap rounded-xl px-3.5 py-2 text-xs font-semibold text-white disabled:opacity-45"
                >
                  <Download className="w-3.5 h-3.5" aria-hidden="true" />
                  <span>{isEn ? 'Export as PNG' : 'تصدير كصورة PNG'}</span>
                </button>
              </div>

              {flowmeterAnalytics.byLocation.length === 0 ? (
                <div className="py-10 text-center text-xs text-slate-500 dark:text-slate-400 border border-dashed border-slate-200 dark:border-slate-700 rounded-lg">
                  {isEn ? 'No location readings in this scope yet.' : 'لا توجد قراءات مواقع مسجلة في هذا النطاق بعد.'}
                </div>
              ) : (
                <div ref={flowmeterLocationPanelRef} className="space-y-4">
                  <div className="grid grid-cols-1 lg:grid-cols-2 gap-5 p-3 rounded-xl glass-subtle">
                    <div dir="ltr" className="h-[260px] w-full">
                      <ResponsiveContainer width="100%" height="100%">
                        <PieChart>
                          <Tooltip contentStyle={tooltipContentStyle} />
                          <Pie
                            data={flowmeterAnalytics.byLocation}
                            dataKey="totalQuantity"
                            nameKey="location"
                            cx="50%"
                            cy="50%"
                            innerRadius={48}
                            outerRadius={88}
                            paddingAngle={3}
                            isAnimationActive={false}
                            label={(entry) => `${String(entry.name || '')} (${entry.value ?? 0})`}
                          >
                            {flowmeterAnalytics.byLocation.map((entry, idx) => (
                              <Cell key={entry.location} fill={palette[idx % palette.length]} />
                            ))}
                          </Pie>
                        </PieChart>
                      </ResponsiveContainer>
                    </div>
                    <div dir="ltr" className="h-[260px] w-full">
                      <ResponsiveContainer width="100%" height="100%">
                        <BarChart
                          data={flowmeterAnalytics.byLocation}
                          margin={{ top: 14, right: 16, left: 0, bottom: 20 }}
                        >
                          <CartesianGrid strokeDasharray="3 3" stroke={gridStroke} />
                          <XAxis dataKey="location" tick={{ fill: tickColor, fontSize: 11 }} />
                          <YAxis tick={{ fill: tickColor, fontSize: 12 }} />
                          <Tooltip contentStyle={tooltipContentStyle} />
                          <Bar
                            dataKey="totalQuantity"
                            name={isEn ? 'TOTAL Quantity' : 'إجمالي الكمية'}
                            radius={[5, 5, 0, 0]}
                            maxBarSize={44}
                            isAnimationActive={false}
                          >
                            {flowmeterAnalytics.byLocation.map((entry, idx) => (
                              <Cell key={entry.location} fill={palette[idx % palette.length]} />
                            ))}
                          </Bar>
                        </BarChart>
                      </ResponsiveContainer>
                    </div>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
                    {flowmeterAnalytics.byLocation.map((loc) => (
                      <div
                        key={loc.location}
                        className="rounded-xl glass-subtle border border-slate-200/70 dark:border-white/10 p-3 flex items-center justify-between gap-2 text-xs"
                      >
                        <div className="min-w-0">
                          <div className="font-bold text-slate-900 dark:text-white truncate">{loc.location}</div>
                          <div className="text-[11px] text-slate-500 dark:text-slate-400">
                            {isEn
                              ? `Latest meter: ${loc.latestReading ?? '—'} · ${loc.entriesCount} days (${loc.carriedForwardDays} carried)`
                              : `آخر قراءة: ${loc.latestReading ?? '—'} · ${loc.entriesCount} يوم (${loc.carriedForwardDays} مرحّل)`}
                          </div>
                        </div>
                        <span className="font-mono-num font-extrabold text-sky-700 dark:text-sky-300 shrink-0">
                          {loc.totalQuantity.toLocaleString('en-US')}
                        </span>
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </div>
          )}

          {(effectiveAnalysisMode === 'all' || effectiveAnalysisMode === 'flowmeter_timeline') && (
            <div
              data-testid="flowmeter-timeline-analytics-panel"
              className="glass-surface rounded-2xl p-4 sm:p-5 space-y-4"
            >
              <div className="flex flex-wrap items-center justify-between gap-3 pb-3 border-b border-slate-200/70 dark:border-white/10">
                <div>
                  <h2 className="text-sm font-bold text-slate-900 dark:text-slate-100">
                    {isEn
                      ? 'Daily Quantity Deltas & Carry-Forward Timeline'
                      : 'التسلسل الزمني للكميات اليومية والترحيل التلقائي'}
                  </h2>
                  <p className="text-xs text-slate-500 dark:text-slate-400">
                    {isEn
                      ? 'Empty days show 0 daily quantity while preserving carried meter reading.'
                      : 'الأيام الفارغة تحتفظ بآخر قراءة عداد وتسجّل كمية 0 تلقائياً دون فجوات.'}
                  </p>
                </div>
                <button
                  type="button"
                  data-testid="export-flowmeter-timeline-png-btn"
                  disabled={exportingPanel === 'fm_time' || flowmeterAnalytics.timeline.length === 0}
                  onClick={() =>
                    void handleExportPanelPng(
                      'fm_time',
                      flowmeterTimelinePanelRef,
                      `flowmeter_timeline_${scopedMonth || 'all'}`,
                      isEn ? 'Export Flowmeter Timeline' : 'تصدير التسلسل الزمني للفولوميتر'
                    )
                  }
                  className="accent-btn inline-flex items-center gap-1.5 whitespace-nowrap rounded-xl px-3.5 py-2 text-xs font-semibold text-white disabled:opacity-45"
                >
                  <Download className="w-3.5 h-3.5" aria-hidden="true" />
                  <span>{isEn ? 'Export as PNG' : 'تصدير كصورة PNG'}</span>
                </button>
              </div>

              {flowmeterAnalytics.timeline.length === 0 ? (
                <div className="py-10 text-center text-xs text-slate-500 dark:text-slate-400 border border-dashed border-slate-200 dark:border-slate-700 rounded-lg">
                  {isEn ? 'No timeline data available.' : 'لا توجد بيانات زمنية متاحة بعد.'}
                </div>
              ) : (
                <div
                  ref={flowmeterTimelinePanelRef}
                  dir="ltr"
                  className="h-[290px] w-full p-3 rounded-xl glass-subtle"
                >
                  <ResponsiveContainer width="100%" height="100%">
                    <BarChart
                      data={flowmeterAnalytics.timeline}
                      margin={{ top: 14, right: 16, left: 0, bottom: 16 }}
                    >
                      <CartesianGrid strokeDasharray="3 3" stroke={gridStroke} />
                      <XAxis dataKey="label" tick={{ fill: tickColor, fontSize: 10 }} />
                      <YAxis tick={{ fill: tickColor, fontSize: 12 }} />
                      <Tooltip contentStyle={tooltipContentStyle} />
                      <Bar
                        dataKey="dailyQuantity"
                        name={isEn ? 'Daily Qty' : 'الكمية اليومية'}
                        fill="#0284c7"
                        radius={[4, 4, 0, 0]}
                        maxBarSize={32}
                        isAnimationActive={false}
                      />
                    </BarChart>
                  </ResponsiveContainer>
                </div>
              )}
            </div>
          )}

          {(effectiveAnalysisMode === 'all' || effectiveAnalysisMode === 'flowmeter_daily_series') && (
            <div
              data-testid="flowmeter-daily-consumption-panel"
              className="glass-surface rounded-2xl p-4 sm:p-5 space-y-4"
            >
              <div className="flex flex-wrap items-center justify-between gap-3 pb-3 border-b border-slate-200/70 dark:border-white/10">
                <div>
                  <h2 className="text-sm font-bold text-slate-900 dark:text-slate-100">
                    {isEn
                      ? 'Daily Water Consumption by City / Village Over Time'
                      : 'استهلاك المياه اليومي للمدن والقرى المختارة عبر الزمن (مقارنة متعددة السلاسل)'}
                  </h2>
                  <p className="text-xs text-slate-500 dark:text-slate-400">
                    {isEn
                      ? 'Advanced multi-series Recharts chart showing daily consumption deltas per location.'
                      : 'رسم بياني متقدم ومتعدد السلاسل يوضح تفاصيل استهلاك المياه اليومي لكل قرية أو مدينة بمرور الأيام.'}
                  </p>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <div className="inline-flex rounded-lg bg-slate-200/70 dark:bg-slate-800 p-1 text-[11px] font-semibold">
                    <button
                      type="button"
                      onClick={() => setFlowmeterChartStyle('area')}
                      className={`px-2.5 py-1 rounded-md transition-colors cursor-pointer ${
                        flowmeterChartStyle === 'area'
                          ? 'bg-white dark:bg-slate-900 text-sky-700 dark:text-sky-300 shadow-sm'
                          : 'text-slate-600 dark:text-slate-400'
                      }`}
                    >
                      {isEn ? 'Area' : 'مساحي'}
                    </button>
                    <button
                      type="button"
                      onClick={() => setFlowmeterChartStyle('bar')}
                      className={`px-2.5 py-1 rounded-md transition-colors cursor-pointer ${
                        flowmeterChartStyle === 'bar'
                          ? 'bg-white dark:bg-slate-900 text-sky-700 dark:text-sky-300 shadow-sm'
                          : 'text-slate-600 dark:text-slate-400'
                      }`}
                    >
                      {isEn ? 'Bar' : 'أشرطة'}
                    </button>
                    <button
                      type="button"
                      onClick={() => setFlowmeterChartStyle('line')}
                      className={`px-2.5 py-1 rounded-md transition-colors cursor-pointer ${
                        flowmeterChartStyle === 'line'
                          ? 'bg-white dark:bg-slate-900 text-sky-700 dark:text-sky-300 shadow-sm'
                          : 'text-slate-600 dark:text-slate-400'
                      }`}
                    >
                      {isEn ? 'Line' : 'خطي'}
                    </button>
                  </div>
                  <button
                    type="button"
                    data-testid="export-flowmeter-daily-png-btn"
                    disabled={exportingPanel === 'fm_daily' || flowmeterAnalytics.dailyTimeSeries.length === 0}
                    onClick={() =>
                      void handleExportPanelPng(
                        'fm_daily',
                        flowmeterDailySeriesPanelRef,
                        `flowmeter_daily_consumption_${scopedMonth || 'all'}`,
                        isEn ? 'Export Daily Consumption Chart' : 'تصدير رسم الاستهلاك اليومي'
                      )
                    }
                    className="accent-btn inline-flex items-center gap-1.5 whitespace-nowrap rounded-xl px-3.5 py-2 text-xs font-semibold text-white disabled:opacity-45"
                  >
                    <Download className="w-3.5 h-3.5" aria-hidden="true" />
                    <span>{isEn ? 'Export as PNG' : 'تصدير كصورة PNG'}</span>
                  </button>
                </div>
              </div>

              {flowmeterAnalytics.dailyTimeSeries.length === 0 ? (
                <div className="py-10 text-center text-xs text-slate-500 dark:text-slate-400 border border-dashed border-slate-200 dark:border-slate-700 rounded-lg">
                  {isEn ? 'No daily consumption records in this scope.' : 'لا توجد سجلات استهلاك يومي في هذا النطاق.'}
                </div>
              ) : (
                <div
                  ref={flowmeterDailySeriesPanelRef}
                  dir="ltr"
                  className="h-[340px] w-full p-3 rounded-xl glass-subtle"
                >
                  <ResponsiveContainer width="100%" height="100%">
                    {flowmeterChartStyle === 'area' ? (
                      <AreaChart
                        data={flowmeterAnalytics.dailyTimeSeries}
                        margin={{ top: 14, right: 16, left: 0, bottom: 16 }}
                      >
                        <CartesianGrid strokeDasharray="3 3" stroke={gridStroke} />
                        <XAxis dataKey="date" tick={{ fill: tickColor, fontSize: 11 }} />
                        <YAxis tick={{ fill: tickColor, fontSize: 12 }} />
                        <Tooltip contentStyle={tooltipContentStyle} />
                        <Legend wrapperStyle={{ fontSize: '11px', paddingTop: '8px' }} />
                        {flowmeterAnalytics.allLocations.slice(0, 10).map((loc, idx) => {
                          const color = palette[idx % palette.length];
                          return (
                            <Area
                              key={loc}
                              type="monotone"
                              dataKey={loc}
                              name={loc}
                              stroke={color}
                              fill={color}
                              fillOpacity={0.25}
                              strokeWidth={2}
                              isAnimationActive={false}
                            />
                          );
                        })}
                      </AreaChart>
                    ) : flowmeterChartStyle === 'line' ? (
                      <LineChart
                        data={flowmeterAnalytics.dailyTimeSeries}
                        margin={{ top: 14, right: 16, left: 0, bottom: 16 }}
                      >
                        <CartesianGrid strokeDasharray="3 3" stroke={gridStroke} />
                        <XAxis dataKey="date" tick={{ fill: tickColor, fontSize: 11 }} />
                        <YAxis tick={{ fill: tickColor, fontSize: 12 }} />
                        <Tooltip contentStyle={tooltipContentStyle} />
                        <Legend wrapperStyle={{ fontSize: '11px', paddingTop: '8px' }} />
                        {flowmeterAnalytics.allLocations.slice(0, 10).map((loc, idx) => {
                          const color = palette[idx % palette.length];
                          return (
                            <Line
                              key={loc}
                              type="monotone"
                              dataKey={loc}
                              name={loc}
                              stroke={color}
                              strokeWidth={2}
                              dot={{ r: 3 }}
                              isAnimationActive={false}
                            />
                          );
                        })}
                      </LineChart>
                    ) : (
                      <BarChart
                        data={flowmeterAnalytics.dailyTimeSeries}
                        margin={{ top: 14, right: 16, left: 0, bottom: 16 }}
                      >
                        <CartesianGrid strokeDasharray="3 3" stroke={gridStroke} />
                        <XAxis dataKey="date" tick={{ fill: tickColor, fontSize: 11 }} />
                        <YAxis tick={{ fill: tickColor, fontSize: 12 }} />
                        <Tooltip contentStyle={tooltipContentStyle} />
                        <Legend wrapperStyle={{ fontSize: '11px', paddingTop: '8px' }} />
                        {flowmeterAnalytics.allLocations.slice(0, 10).map((loc, idx) => {
                          const color = palette[idx % palette.length];
                          return (
                            <Bar
                              key={loc}
                              dataKey={loc}
                              name={loc}
                              fill={color}
                              radius={[3, 3, 0, 0]}
                              isAnimationActive={false}
                            />
                          );
                        })}
                      </BarChart>
                    )}
                  </ResponsiveContainer>
                </div>
              )}
            </div>
          )}
        </div>
      )}

      {/* Custom Template Dynamic Columns & Breakdown Panel */}
      {activeFormModel.mode === 'custom_template' &&
        customTemplateAnalytics &&
        (effectiveAnalysisMode === 'all' || effectiveAnalysisMode === 'custom_overview') && (
        <div
          data-testid="custom-template-analytics-panel"
          className="glass-surface rounded-2xl p-4 sm:p-5 space-y-4"
        >
          <div className="flex flex-wrap items-center justify-between gap-3 pb-3 border-b border-slate-200/70 dark:border-white/10">
            <div>
              <h2 className="text-sm font-bold text-slate-900 dark:text-slate-100">
                {isEn
                  ? `Template Metrics & Breakdown — ${activeTemplate?.name || ''}`
                  : `مؤشرات وتوزيعات القالب — ${activeTemplate?.name || ''}`}
              </h2>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                {isEn
                  ? `Aggregations computed directly from the template’s active columns (${customTemplateAnalytics.primaryLabel}).`
                  : `إحصائيات محسوبة مباشرة من الأعمدة النشطة في هذا القالب (${customTemplateAnalytics.primaryLabel}).`}
              </p>
            </div>
            <button
              type="button"
              disabled={exportingPanel === 'custom_tpl' || customTemplateAnalytics.groupBreakdown.length === 0}
              onClick={() =>
                void handleExportPanelPng(
                  'custom_tpl',
                  customOverviewPanelRef,
                  `template_analytics_${scopedMonth || 'all'}`,
                  isEn ? 'Export Template Analytics' : 'تصدير تحليلات القالب'
                )
              }
              className="accent-btn inline-flex items-center gap-1.5 whitespace-nowrap rounded-xl px-3.5 py-2 text-xs font-semibold text-white disabled:opacity-45"
            >
              <Download className="w-3.5 h-3.5" aria-hidden="true" />
              <span>{isEn ? 'Export as PNG' : 'تصدير كصورة PNG'}</span>
            </button>
          </div>

          {customTemplateAnalytics.numericSummaries.length > 0 && (
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
              {customTemplateAnalytics.numericSummaries.map((numCol) => (
                <div
                  key={numCol.id}
                  className="rounded-xl glass-subtle border border-sky-400/30 p-3 space-y-1"
                >
                  <div className="text-[11px] font-bold text-sky-700 dark:text-sky-300 truncate">
                    {numCol.label}
                  </div>
                  <div className="text-xl font-extrabold font-mono-num text-slate-900 dark:text-white">
                    {numCol.sum.toLocaleString('en-US')}
                  </div>
                  <div className="text-[11px] text-slate-500 dark:text-slate-400">
                    {isEn
                      ? `Avg: ${numCol.avg} · Max: ${numCol.max} (${numCol.count} entries)`
                      : `المتوسط: ${numCol.avg} · الأعلى: ${numCol.max} (${numCol.count} سجل)`}
                  </div>
                </div>
              ))}
            </div>
          )}

          {customTemplateAnalytics.groupBreakdown.length > 0 && (
            <div
              ref={customOverviewPanelRef}
              dir="ltr"
              className="h-[260px] w-full p-3 rounded-xl glass-subtle"
            >
              <ResponsiveContainer width="100%" height="100%">
                <BarChart
                  data={customTemplateAnalytics.groupBreakdown}
                  margin={{ top: 14, right: 16, left: 0, bottom: 20 }}
                >
                  <CartesianGrid strokeDasharray="3 3" stroke={gridStroke} />
                  <XAxis dataKey="name" tick={{ fill: tickColor, fontSize: 11 }} />
                  <YAxis allowDecimals={false} tick={{ fill: tickColor, fontSize: 12 }} />
                  <Tooltip contentStyle={tooltipContentStyle} />
                  <Bar
                    dataKey="value"
                    name={customTemplateAnalytics.primaryLabel}
                    radius={[5, 5, 0, 0]}
                    maxBarSize={44}
                    isAnimationActive={false}
                  >
                    {customTemplateAnalytics.groupBreakdown.map((entry, idx) => (
                      <Cell key={entry.name} fill={palette[idx % palette.length]} />
                    ))}
                  </Bar>
                </BarChart>
              </ResponsiveContainer>
            </div>
          )}
        </div>
      )}

      {/* Interactive Supervisor Contractor Inspector */}
      {activeFormModel.mode !== 'flowmeter' &&
        (activeFormModel.mode !== 'custom_template' || customTemplateAnalytics?.hasContractorCol) &&
        (effectiveAnalysisMode === 'all'
          ? panels.find((p) => p.id === 'contractor_inspector')?.visible !== false
          : effectiveAnalysisMode === 'contractor_inspector') && (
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
                {isCustomTpl
                  ? isEn
                    ? `Selected ${entityLabel} Performance Summary`
                    : `ملخص أداء ${entityLabel} المحدد`
                  : isEn
                  ? 'Selected Contractor Performance Summary'
                  : 'ملخص أداء المقاول المحدد (لوحة المسؤول)'}
              </h2>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                {isCustomTpl
                  ? isEn
                    ? `Choose a ${entityLabel} to inspect counts, delay, and SLA compliance.`
                    : `اختر ${entityLabel} لعرض الإحصائيات التفصيلية ونسبة الالتزام.`
                  : isEn
                  ? 'Choose a contractor to inspect average delay, total reports, and SLA compliance.'
                  : `اختر ${entityLabel} لعرض إجمالي عدد ${recordNounPlural} ونسب التوزيع.`}
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2 min-w-[220px]">
            <label
              htmlFor="contractor-inspector-select"
              className="text-xs font-semibold text-slate-700 dark:text-slate-300 whitespace-nowrap"
            >
              {isCustomTpl ? `${entityLabel}:` : isEn ? 'Contractor:' : 'اختر المقاول:'}
            </label>
            <select
              id="contractor-inspector-select"
              data-testid="contractor-inspector-select"
              value={activeContractorName}
              onChange={(e) => setSelectedContractor(e.target.value)}
              className="flex-1 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-3 py-2 text-xs font-bold text-slate-900 dark:text-slate-100 focus:border-[#1E3A5F] focus:outline-none"
            >
              {contractorNames.length === 0 ? (
                <option value="">
                  {isCustomTpl
                    ? isEn
                      ? `No ${entityLabel} entries found`
                      : `لا توجد بيانات ${entityLabel}`
                    : isEn
                    ? 'No contractors found'
                    : 'لا يوجد مقاولون مسجلون'}
                </option>
              ) : (
                contractorNames.map((name) => (
                  <option key={name} value={name}>
                    {displayContractorName(name)}
                  </option>
                ))
              )}
            </select>
          </div>
        </div>

        {!activeContractorSummary ? (
          <div className="py-8 text-center text-xs text-slate-500 dark:text-slate-400 border border-dashed border-slate-200 dark:border-slate-700 rounded-lg">
            {isCustomTpl
              ? isEn
                ? `No ${recordNounPlural.toLowerCase()} recorded for ${entityLabel} inspection in this scope.`
                : `لا توجد ${recordNounPlural} مسجلة لعرض ملخص ${entityLabel} في هذا النطاق.`
              : isEn
              ? 'No reports recorded for contractor inspection in this scope.'
              : `لا توجد ${recordNounPlural} مسجلة لعرض ملخص ${entityLabel} في هذا النطاق.`}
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
                    {isCustomTpl
                      ? isEn
                        ? `Total ${recordNounPlural}`
                        : `إجمالي ${recordNounPlural}`
                      : isEn
                      ? `Total ${recordNounPlural}`
                      : `إجمالي عدد ${recordNounPlural}`}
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
                    {activeContractorSummary.onTimeRate === null ? '—' : `${activeContractorSummary.onTimeRate}%`}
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
                  {isCustomTpl
                    ? isEn
                      ? `Breakdown for ${activeContractorName}:`
                      : `توزيع ${recordNounPlural} لـ ${displayContractorName(activeContractorName)}:`
                    : isEn
                    ? `Breakdown for ${displayContractorName(activeContractorName)}:`
                    : `توزيع ${recordNounPlural} لـ ${displayContractorName(activeContractorName)}:`}
                </span>
                {activeContractorTypeBreakdown.map((item) => (
                  <span
                    key={item.name}
                    className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 px-2.5 py-1 text-slate-700 dark:text-slate-200"
                  >
                    <span>{displayContractorName(item.name)}</span>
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
      {activeFormModel.mode !== 'flowmeter' &&
        (activeFormModel.mode !== 'custom_template' || customTemplateAnalytics?.hasTypeCol) &&
        (effectiveAnalysisMode === 'all'
          ? panels.find((p) => p.id === 'by_type')?.visible !== false
          : effectiveAnalysisMode === 'by_type') && (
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
                {isCustomTpl
                  ? isEn
                    ? `${recordNounPlural} by ${categoryLabel} (Pie + Bar)`
                    : `توزيع ${recordNounPlural} حسب ${categoryLabel} (دائري + عمودي)`
                  : isEn
                  ? `${recordNounPlural} by ${categoryLabel} (Pie + Bar)`
                  : `توزيع ${recordNounPlural} حسب ${categoryLabel} (دائري + عمودي)`}
              </h2>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                {isCustomTpl
                  ? isEn
                    ? `Breakdown of ${recordNounPlural.toLowerCase()} grouped by ${categoryLabel}.`
                    : `نظرة تفصيلية لنسب وأعداد ${recordNounPlural} حسب ${categoryLabel}.`
                  : isEn
                  ? 'Detailed view of report shares and counts by category.'
                  : `نظرة تفصيلية لنسب وأعداد ${recordNounPlural} لكل ${categoryLabel} مسجل.`}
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
                isEn ? 'Export Report Type Distribution Panel' : `تصدير لوحة توزيع ${recordNounPlural} حسب ${categoryLabel}`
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
            {isEn ? 'No data available to display report type distribution.' : `لا توجد بيانات لعرض توزيع ${recordNounPlural} حسب ${categoryLabel}.`}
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
                    name={isEn ? `${recordNounPlural} Count` : `عدد ${recordNounPlural}`}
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
      {activeFormModel.mode !== 'flowmeter' &&
        (activeFormModel.mode !== 'custom_template' || customTemplateAnalytics?.hasContractorCol) &&
        (effectiveAnalysisMode === 'all'
          ? panels.find((p) => p.id === 'by_contractor')?.visible !== false
          : effectiveAnalysisMode === 'by_contractor') && (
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
              {isCustomTpl
                ? isEn
                  ? `${recordNounPlural} by ${entityLabel} (Pie + Bar)`
                  : `توزيع ${recordNounPlural} حسب ${entityLabel} (دائري + عمودي)`
                : isEn
                ? `${recordNounPlural} by ${entityLabel} (Pie + Bar)`
                : `توزيع ${recordNounPlural} حسب ${entityLabel} (دائري + عمودي)`}
            </h2>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              {isCustomTpl
                ? isEn
                  ? `Compare ${entityLabel} distribution in ${activeTemplate?.name || ''}.`
                  : `مقارنة توزيع ${recordNounPlural} وحصص ${entityLabel} في قالب ${activeTemplate?.name || ''}.`
                : isEn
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
                  data={contractorPerformanceForDisplay}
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
      {activeFormModel.mode !== 'flowmeter' &&
        (activeFormModel.mode !== 'custom_template' || customTemplateAnalytics?.hasDelaySlaCols) &&
        (effectiveAnalysisMode === 'all'
          ? panels.find((p) => p.id === 'yearly_sla')?.visible !== false
          : effectiveAnalysisMode === 'yearly_sla') && (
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
              {isEn
                ? `Monthly On-Time vs Delayed ${recordNounPlural} for ${activeYear}`
                : `مقارنة ${recordNounPlural} المنجزة والمتأخرة لجميع أشهر سنة ${activeYear}`}
            </h2>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              {isEn
                ? 'Accurate monthly tracking of SLA completion versus delayed items.'
                : `متابعة شهرية دقيقة لمؤشر الإنجاز ضمن الموعد مقابل ${recordNounPlural} المتأخرة.`}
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
        </motion.div>
      </AnimatePresence>
    </motion.section>
  );
};
