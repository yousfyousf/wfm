import React, { useMemo } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  Droplets,
  FileSpreadsheet,
  MapPin,
  Repeat,
  ShieldCheck,
} from 'lucide-react';
import {
  getStatCardPaletteStyles,
  type StatCardPaletteId,
} from '../utils/appearance';
import {
  type KpiCardIconMap,
  type TemplateKpiCardDef,
} from '../utils/templateKpiContext';
import {
  calculateAssignmentMinutes,
  classifyReportDelay,
  clampDelayForAverage,
  complianceRate,
  type ReportRecord,
} from '../utils/reportLogic';
import { useLanguage } from '../utils/i18n';

const KPI_ICON_MAP: KpiCardIconMap = {
  file: FileSpreadsheet,
  check: CheckCircle2,
  alert: AlertTriangle,
  droplets: Droplets,
  map: MapPin,
  repeat: Repeat,
  shield: ShieldCheck,
};

interface WorkspaceKpiStatCardsProps {
  reports: ReportRecord[];
  maxDelayThreshold: number;
  palette: StatCardPaletteId;
  flowmeterTotalQuantity?: number;
  isFlowmeterMode?: boolean;
  /**
   * مؤشرات القالب نفسه (صفحة مستقلة): عند تمريرها تُعرض بدلًا من مؤشرات
   * «لوحة البلاغات» حتى لا تستورد صفحة القالب تسميات أو منطق «لوحة البلاغات».
   */
  kpiCards?: TemplateKpiCardDef[];
}

export const WorkspaceKpiStatCards: React.FC<WorkspaceKpiStatCardsProps> = ({
  reports,
  maxDelayThreshold,
  palette,
  flowmeterTotalQuantity,
  isFlowmeterMode = false,
  kpiCards,
}) => {
  const { language, isRtl } = useLanguage();
  const isEn = language === 'en';
  const styles = useMemo(() => getStatCardPaletteStyles(palette), [palette]);

  // Template-owned KPI cards (independent page per template)
  if (kpiCards && kpiCards.length > 0) {
    const slots: Array<'total' | 'onTime' | 'delayed' | 'compliance'> = [
      'total',
      'onTime',
      'delayed',
      'compliance',
    ];
    return (
      <section
        dir={isRtl ? 'rtl' : 'ltr'}
        data-testid="workspace-kpi-stat-cards"
        data-stat-palette={palette}
        data-kpi-source="template"
        aria-label={isEn ? 'Template Key Performance Indicators' : 'مؤشرات القالب'}
        className="ops-kpi-grid grid grid-cols-2 lg:grid-cols-4 gap-3"
      >
        {kpiCards.slice(0, 4).map((card, idx) => {
          const slot = card.styleSlot || slots[idx] || 'total';
          const slotStyles = styles[slot];
          const Icon = KPI_ICON_MAP[card.icon] || Droplets;
          return (
            <div
              key={card.key}
              data-testid={`kpi-stat-card-${card.key}`}
              style={{ animationDelay: `${idx * 65}ms` }}
              className={`glass-surface ops-kpi-card ui-card-hover rounded-2xl border p-3.5 sm:p-4 ${slotStyles.container}`}
            >
              <div className="flex items-start justify-between gap-2">
                <div className="min-w-0">
                  <p className={`text-[11px] font-bold truncate ${slotStyles.badgeText}`}>
                    {isEn ? card.labelEn : card.labelAr}
                  </p>
                  <p
                    data-testid={`kpi-card-${card.key}-value`}
                    className={`mt-1 text-2xl sm:text-3xl font-extrabold font-mono-num ${slotStyles.valueText}`}
                  >
                    {typeof card.value === 'number' ? card.value.toLocaleString('en-US') : card.value}
                    {card.valueSuffix || ''}
                  </p>
                </div>
                <div className={`w-9 h-9 rounded-xl flex items-center justify-center shrink-0 ${slotStyles.iconBg}`}>
                  <Icon className="w-4.5 h-4.5" aria-hidden="true" />
                </div>
              </div>
              <p className="mt-1.5 text-[11px] text-slate-600 dark:text-slate-300 truncate">
                {isEn ? card.hintEn : card.hintAr}
              </p>
            </div>
          );
        })}
      </section>
    );
  }

  const metrics = useMemo(() => {
    const threshold = Number.isFinite(maxDelayThreshold) && maxDelayThreshold > 0 ? maxDelayThreshold : 15;
    let onTime = 0;
    let delayed = 0;
    let delaySum = 0;
    let delayCount = 0;

    for (const r of reports) {
      const mins =
        typeof r.assignmentDelayMinutes === 'number' && Number.isFinite(r.assignmentDelayMinutes)
          ? r.assignmentDelayMinutes
          : calculateAssignmentMinutes(
              r.operationDate,
              r.operationStartTime,
              r.assignmentDate,
              r.assignmentTime
            );
      if (typeof mins === 'number' && Number.isFinite(mins)) {
        delaySum += clampDelayForAverage(mins);
        delayCount += 1;
      }
      const cls = classifyReportDelay(
        { ...r, assignmentDelayMinutes: typeof mins === 'number' && Number.isFinite(mins) ? mins : 0 },
        threshold
      );
      if (cls === 'delayed') delayed += 1;
      else if (cls === 'onTime') onTime += 1;
    }

    const total = reports.length;
    const compliancePct = complianceRate(onTime, total);
    const avgDelay = delayCount > 0 ? Math.round((delaySum / delayCount) * 10) / 10 : 0;

    return {
      total,
      onTime,
      delayed,
      compliancePct,
      avgDelay,
      threshold,
    };
  }, [reports, maxDelayThreshold]);

  return (
    <section
      dir={isRtl ? 'rtl' : 'ltr'}
      data-testid="workspace-kpi-stat-cards"
      data-stat-palette={palette}
      aria-label={isEn ? 'Workspace Key Performance Indicators' : 'بطاقات الإحصائيات البارزة'}
      className="ops-kpi-grid grid grid-cols-2 lg:grid-cols-4 gap-3"
    >
      {/* Card 1: Total Reports */}
      <div
        data-testid="kpi-stat-card-total"
        style={{ animationDelay: '0ms' }}
        className={`glass-surface ops-kpi-card ui-card-hover rounded-2xl border p-3.5 sm:p-4 ${styles.total.container}`}
      >
        <div className="flex items-start justify-between gap-2">
          <div className="min-w-0">
            <p className={`text-[11px] font-bold truncate ${styles.total.badgeText}`}>
              {isEn ? 'Total Records' : 'إجمالي السجلات'}
            </p>
            <p className={`mt-1 text-2xl sm:text-3xl font-extrabold font-mono-num ${styles.total.valueText}`}>
              {metrics.total}
            </p>
          </div>
          <div className={`w-9 h-9 rounded-xl flex items-center justify-center shrink-0 ${styles.total.iconBg}`}>
            <FileSpreadsheet className="w-4.5 h-4.5" aria-hidden="true" />
          </div>
        </div>
        <p className="mt-1.5 text-[11px] text-slate-600 dark:text-slate-300 truncate">
          {isEn ? 'Within active filter scope' : 'ضمن النطاق المصفى حالياً'}
        </p>
      </div>

      {/* Card 2: On Time */}
      <div
        data-testid="kpi-stat-card-ontime"
        style={{ animationDelay: '65ms' }}
        className={`glass-surface ops-kpi-card ui-card-hover rounded-2xl border p-3.5 sm:p-4 ${styles.onTime.container}`}
      >
        <div className="flex items-start justify-between gap-2">
          <div className="min-w-0">
            <p className={`text-[11px] font-bold truncate ${styles.onTime.badgeText}`}>
              {isEn ? 'On Time' : 'ضمن المدة النظامية'}
            </p>
            <p className={`mt-1 text-2xl sm:text-3xl font-extrabold font-mono-num ${styles.onTime.valueText}`}>
              {metrics.onTime}
            </p>
          </div>
          <div className={`w-9 h-9 rounded-xl flex items-center justify-center shrink-0 ${styles.onTime.iconBg}`}>
            <CheckCircle2 className="w-4.5 h-4.5" aria-hidden="true" />
          </div>
        </div>
        <p className="mt-1.5 text-[11px] text-slate-600 dark:text-slate-300 truncate">
          {isEn ? `<= ${metrics.threshold} min threshold` : `≤ ${metrics.threshold} دقيقة`}
          {metrics.total > 0 && (
            <span className="ops-kpi-share font-mono-num">{Math.round((metrics.onTime / metrics.total) * 100)}%</span>
          )}
        </p>
      </div>

      {/* Card 3: Exceeded Delay */}
      <div
        data-testid="kpi-stat-card-delayed"
        style={{ animationDelay: '130ms' }}
        className={`glass-surface ops-kpi-card ui-card-hover rounded-2xl border p-3.5 sm:p-4 ${styles.delayed.container}`}
      >
        <div className="flex items-start justify-between gap-2">
          <div className="min-w-0">
            <p className={`text-[11px] font-bold truncate ${styles.delayed.badgeText}`}>
              {isEn ? 'Exceeded Limit' : 'تجاوز حد التأخير'}
            </p>
            <p className={`mt-1 text-2xl sm:text-3xl font-extrabold font-mono-num ${styles.delayed.valueText}`}>
              {metrics.delayed}
            </p>
          </div>
          <div className={`w-9 h-9 rounded-xl flex items-center justify-center shrink-0 ${styles.delayed.iconBg}`}>
            <AlertTriangle className="w-4.5 h-4.5" aria-hidden="true" />
          </div>
        </div>
        <p className="mt-1.5 text-[11px] text-slate-600 dark:text-slate-300 truncate">
          {isEn ? `Avg delay: ${metrics.avgDelay}m` : `متوسط التأخير: ${metrics.avgDelay} د`}
          {metrics.total > 0 && (
            <span className="ops-kpi-share font-mono-num">{Math.round((metrics.delayed / metrics.total) * 100)}%</span>
          )}
        </p>
      </div>

      {/* Card 4: Compliance % or Flowmeter TOTAL */}
      <div
        data-testid="kpi-stat-card-compliance"
        style={{ animationDelay: '195ms' }}
        className={`glass-surface ops-kpi-card ui-card-hover rounded-2xl border p-3.5 sm:p-4 ${styles.compliance.container}`}
      >
        {isFlowmeterMode && typeof flowmeterTotalQuantity === 'number' ? (
          <>
            <div className="flex items-start justify-between gap-2">
              <div className="min-w-0">
                <p className={`text-[11px] font-bold truncate ${styles.compliance.badgeText}`}>
                  {isEn ? 'TOTAL Flowmeter Qty' : 'TOTAL إجمالي الكمية'}
                </p>
                <p
                  data-testid="kpi-flowmeter-total-value"
                  className={`mt-1 text-2xl sm:text-3xl font-extrabold font-mono-num ${styles.compliance.valueText}`}
                >
                  {flowmeterTotalQuantity.toLocaleString('en-US')}
                </p>
              </div>
              <div className={`w-9 h-9 rounded-xl flex items-center justify-center shrink-0 ${styles.compliance.iconBg}`}>
                <Droplets className="w-4.5 h-4.5" aria-hidden="true" />
              </div>
            </div>
            <p className="mt-1.5 text-[11px] text-slate-600 dark:text-slate-300 truncate">
              {isEn ? 'Sum of daily recorded deltas' : 'مجموع الفروقات اليومية فقط'}
            </p>
          </>
        ) : (
          <>
            <div className="flex items-start justify-between gap-2">
              <div className="min-w-0">
                <p className={`text-[11px] font-bold truncate ${styles.compliance.badgeText}`}>
                  {isEn ? 'SLA Compliance' : 'نسبة الالتزام بالوقت'}
                </p>
                <p className={`mt-1 text-2xl sm:text-3xl font-extrabold font-mono-num ${styles.compliance.valueText}`}>
                  {metrics.compliancePct === null ? '—' : `${metrics.compliancePct}%`}
                </p>
              </div>
              <div className={`w-9 h-9 rounded-xl flex items-center justify-center shrink-0 ${styles.compliance.iconBg}`}>
                <ShieldCheck className="w-4.5 h-4.5" aria-hidden="true" />
              </div>
            </div>
            <p className="mt-1.5 text-[11px] text-slate-600 dark:text-slate-300 truncate">
              {isEn ? 'Live response accuracy' : 'مؤشر الأداء الفوري'}
            </p>
          </>
        )}
      </div>
    </section>
  );
};
