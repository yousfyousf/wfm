import React, { useMemo } from 'react';
import { Activity, AlertTriangle, CheckCircle2, Clock } from 'lucide-react';
import { useLanguage } from '../utils/i18n';
import type { ReportRecord } from '../utils/reportLogic';
import { computeDailyWorkspaceSummary } from '../utils/workspaceHeaderSummary';

interface WorkspaceHeaderAnalyticsSummaryProps {
  reports: ReportRecord[];
  maxDelayThreshold: number;
  onOpenAnalytics?: () => void;
}

export const WorkspaceHeaderAnalyticsSummary: React.FC<WorkspaceHeaderAnalyticsSummaryProps> = ({
  reports,
  maxDelayThreshold,
  onOpenAnalytics,
}) => {
  const { language, isRtl } = useLanguage();
  const isEn = language === 'en';

  const summary = useMemo(
    () => computeDailyWorkspaceSummary(reports, { maxDelayThreshold }),
    [reports, maxDelayThreshold]
  );

  const ratio = summary.completionRatio ?? 0;
  const barColorClass =
    summary.alertLevel === 'critical'
      ? 'bg-rose-500'
      : summary.alertLevel === 'warning'
        ? 'bg-amber-500'
        : summary.alertLevel === 'ok'
          ? 'bg-emerald-500'
          : 'bg-slate-300 dark:bg-slate-600';

  const alertToneClass =
    summary.alertLevel === 'critical'
      ? 'text-rose-700 dark:text-rose-300 bg-rose-500/12 border-rose-500/30'
      : summary.alertLevel === 'warning'
        ? 'text-amber-700 dark:text-amber-300 bg-amber-500/12 border-amber-500/30'
        : summary.alertLevel === 'ok'
          ? 'text-emerald-700 dark:text-emerald-300 bg-emerald-500/10 border-emerald-500/25'
          : 'text-slate-600 dark:text-slate-300 bg-slate-500/10 border-slate-300/60 dark:border-slate-600/50';

  const scopeLabel =
    summary.scope === 'today'
      ? isEn
        ? 'Today'
        : 'اليوم'
      : isEn
        ? 'Active'
        : 'النطاق';

  const AlertIcon =
    summary.alertLevel === 'critical' || summary.alertLevel === 'warning'
      ? AlertTriangle
      : summary.alertLevel === 'ok'
        ? CheckCircle2
        : Clock;

  return (
    <button
      type="button"
      dir={isRtl ? 'rtl' : 'ltr'}
      data-testid="workspace-header-analytics-summary"
      data-alert-level={summary.alertLevel}
      data-scope={summary.scope}
      onClick={onOpenAnalytics}
      title={
        isEn
          ? `Open full analytics · ${summary.onTime}/${summary.total} on time (<= ${summary.threshold}m), avg delay ${summary.avgDelay}m`
          : `فتح التحليلات الشاملة · ${summary.onTime}/${summary.total} ضمن الوقت (≤ ${summary.threshold} د)، متوسط التأخير ${summary.avgDelay} د`
      }
      className="ui-fade-slide-in group w-full xl:w-auto xl:min-w-[290px] xl:max-w-[420px] rounded-xl border border-slate-200/80 dark:border-sky-400/20 bg-white/75 dark:bg-slate-900/65 hover:bg-white/95 dark:hover:bg-slate-900/85 px-3 py-1.5 flex items-center justify-between gap-3 transition-all duration-200 hover:shadow-sm cursor-pointer text-start"
    >
      <div className="flex items-center gap-2 min-w-0 flex-1">
        <Activity
          className="w-3.5 h-3.5 text-sky-600 dark:text-sky-400 shrink-0"
          aria-hidden="true"
        />
        <div className="min-w-0 flex-1 space-y-1">
          <div className="flex items-center justify-between gap-2 text-[11px] leading-none">
            <span className="font-semibold text-slate-600 dark:text-slate-300 truncate">
              {isEn ? `${scopeLabel} Completion` : `إنجاز ${scopeLabel}`}
            </span>
            <span
              data-testid="header-summary-ratio"
              className="font-extrabold font-mono-num text-slate-900 dark:text-white shrink-0"
            >
              {summary.completionRatio === null ? '—' : `${summary.completionRatio}%`}
            </span>
          </div>
          <div className="h-1.5 rounded-full bg-slate-200/90 dark:bg-slate-700/80 overflow-hidden">
            <div
              className={`h-full rounded-full transition-all duration-500 ease-out ${barColorClass}`}
              style={{ width: `${summary.completionRatio === null ? 0 : Math.max(4, ratio)}%` }}
            />
          </div>
        </div>
      </div>

      <span className="h-6 w-px bg-slate-200/80 dark:bg-slate-700/80 shrink-0" aria-hidden="true" />

      <div
        data-testid="header-summary-delay-alert"
        className={`inline-flex items-center gap-1 rounded-lg border px-2 py-1 text-[11px] font-bold shrink-0 whitespace-nowrap ${alertToneClass}`}
      >
        <AlertIcon className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
        <span className="font-mono-num">
          {summary.total === 0
            ? isEn
              ? 'No data'
              : 'لا بيانات'
            : summary.delayed > 0
              ? isEn
                ? `${summary.delayed} delayed`
                : `${summary.delayed} تأخير`
              : isEn
                ? 'On track'
                : 'منتظم'}
        </span>
      </div>
    </button>
  );
};
