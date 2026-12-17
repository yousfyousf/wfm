import React from 'react';
import { Gauge, Network, House, DropletOff, Leaf, Check } from 'lucide-react';
import { DEFAULT_REPORT_TYPES } from '../utils/reportLogic';

/**
 * Clickable icon cards for the five fixed report types (Youssef's
 * 2026-12-18 request, modelled on his reference screenshot). Tapping a
 * card fills نوع البلاغ with the exact same text value as before — labels
 * and the Excel export shape are unchanged; this only replaces picking
 * from a list with tapping an icon.
 */
const REPORT_TYPE_ICONS: Record<string, React.ComponentType<{ className?: string }>> = {
  'تسرب عداد': Gauge,
  'تسرب شبكة المياه': Network,
  'تسرب من توصيلة منزلية': House,
  'انقطاع مياه': DropletOff,
  'خدمات البيئة': Leaf,
};

export function ReportTypePicker({
  value,
  onChange,
}: {
  value: string;
  onChange: (reportType: string) => void;
}) {
  return (
    <div
      role="radiogroup"
      aria-label="نوع البلاغ"
      data-testid="report-type-picker"
      className="grid grid-cols-3 gap-2 sm:grid-cols-5"
    >
      {DEFAULT_REPORT_TYPES.map((reportType) => {
        const Icon = REPORT_TYPE_ICONS[reportType] ?? Gauge;
        const selected = value === reportType;
        return (
          <button
            key={reportType}
            type="button"
            role="radio"
            aria-checked={selected}
            data-testid={`report-type-card-${reportType}`}
            onClick={() => onChange(reportType)}
            className={
              'relative flex min-h-[76px] flex-col items-center justify-center gap-1.5 rounded-xl border-2 px-1.5 py-2.5 text-center transition-all active:scale-[0.97] ' +
              (selected
                ? 'border-sky-600 bg-sky-50 shadow-sm ring-2 ring-sky-600/25 dark:border-sky-400 dark:bg-sky-500/15 dark:ring-sky-400/30'
                : 'border-slate-200 bg-white hover:border-sky-300 hover:bg-sky-50/50 dark:border-slate-700 dark:bg-slate-800 dark:hover:border-sky-600')
            }
          >
            {selected && (
              <span className="absolute end-1 top-1 flex h-4 w-4 items-center justify-center rounded-full bg-sky-600 text-white dark:bg-sky-400 dark:text-slate-900">
                <Check className="h-3 w-3" strokeWidth={3} />
              </span>
            )}
            <Icon
              className={
                'h-7 w-7 ' +
                (selected
                  ? 'text-sky-700 dark:text-sky-300'
                  : 'text-slate-500 dark:text-slate-400')
              }
            />
            <span
              className={
                'text-[11px] font-semibold leading-tight ' +
                (selected
                  ? 'text-sky-800 dark:text-sky-200'
                  : 'text-slate-700 dark:text-slate-300')
              }
            >
              {reportType}
            </span>
          </button>
        );
      })}
    </div>
  );
}
