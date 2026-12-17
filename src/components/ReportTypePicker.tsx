import React from 'react';
import { Check } from 'lucide-react';
import { DEFAULT_REPORT_TYPES } from '../utils/reportLogic';

/**
 * Clickable icon cards for the five fixed report types (Youssef's
 * 2026-12-18 request). Tapping a card fills نوع البلاغ with the exact same
 * text value as before — labels and the Excel export shape are unchanged.
 *
 * Redesign after his 00:59 screenshot feedback: the cards now sit in one
 * full-width row at the top of the form (never squeezed between fields),
 * and each icon actually depicts its type — a leaking water meter, a
 * leaking pipe network, a house service connection leaking, a dry/cut
 * tap, and a sewer manhole/drain for خدمات البيئة (صرف صحي, not a leaf).
 */

type IconProps = { className?: string };

function base(props: IconProps) {
  return {
    className: props.className,
    viewBox: '0 0 24 24',
    fill: 'none',
    stroke: 'currentColor',
    strokeWidth: 1.7,
    strokeLinecap: 'round' as const,
    strokeLinejoin: 'round' as const,
    'aria-hidden': true,
  };
}

/** تسرب عداد — water meter (dial + side pipes) dripping from its base. */
function LeakingMeterIcon(props: IconProps) {
  return (
    <svg {...base(props)} data-icon="leaking-meter">
      {/* inlet / outlet pipes */}
      <path d="M1.5 10h3M19.5 10h3" />
      <path d="M4.5 7.5v5M19.5 7.5v5" />
      {/* meter body */}
      <circle cx="12" cy="10" r="6" />
      <circle cx="12" cy="10" r="3.4" />
      {/* dial needle + ticks */}
      <path d="M12 10l2-2.2" />
      <path d="M12 5.6v1M8.6 7l.7.7M15.4 7l-.7.7" />
      {/* leak droplets under the meter */}
      <path d="M9 18.2c.7.9 1.1 1.5 1.1 2a1.1 1.1 0 1 1-2.2 0c0-.5.4-1.1 1.1-2Z" fill="currentColor" stroke="none" />
      <path d="M14.6 19.4c.55.7.85 1.15.85 1.55a.85.85 0 1 1-1.7 0c0-.4.3-.85.85-1.55Z" fill="currentColor" stroke="none" />
    </svg>
  );
}

/** تسرب شبكة المياه — pipe network with a leaking joint. */
function LeakingNetworkIcon(props: IconProps) {
  return (
    <svg {...base(props)} data-icon="leaking-network">
      {/* main horizontal pipe */}
      <path d="M2 8h20M2 11h20" />
      {/* branch pipes down */}
      <path d="M6 11v4.5M6 18.5v1.5M18 11v9" />
      <path d="M3.8 15.5h4.4M15.8 20h4.4" />
      {/* valve wheel on the main */}
      <circle cx="12" cy="5.2" r="2.2" />
      <path d="M12 3v4.4M9.8 5.2h4.4M12 7.4V8" />
      {/* leak spray + droplets at the branch joint */}
      <path d="M8.6 12.6l1.6 1.2M9.4 14.8l1.9.4" />
      <path d="M12.4 16.6c.6.75.95 1.25.95 1.7a.95.95 0 1 1-1.9 0c0-.45.35-.95.95-1.7Z" fill="currentColor" stroke="none" />
    </svg>
  );
}

/** تسرب من توصيلة منزلية — house with its service pipe leaking. */
function LeakingHouseConnectionIcon(props: IconProps) {
  return (
    <svg {...base(props)} data-icon="leaking-house-connection">
      {/* house */}
      <path d="M4 11.5 12 4l8 7.5" />
      <path d="M6 9.8V19h12V9.8" />
      {/* door */}
      <path d="M10.2 19v-4.2h3.6V19" />
      {/* service pipe entering from the side, leaking at the wall */}
      <path d="M1.5 15.5H6" />
      <path d="M3.2 13.8v3.4" />
      <path d="M4.6 17.6c.55.7.85 1.15.85 1.55a.85.85 0 1 1-1.7 0c0-.4.3-.85.85-1.55Z" fill="currentColor" stroke="none" />
      <path d="M7.6 18.8c.45.55.7.95.7 1.3a.7.7 0 1 1-1.4 0c0-.35.25-.75.7-1.3Z" fill="currentColor" stroke="none" />
    </svg>
  );
}

/** انقطاع مياه — dry tap with a prohibition slash, no water. */
function WaterCutIcon(props: IconProps) {
  return (
    <svg {...base(props)} data-icon="water-cut">
      {/* tap */}
      <path d="M5 21v-6a4 4 0 0 1 4-4h6" />
      <path d="M12.5 8h5M15 8v3" />
      <path d="M12.8 13.5h4.4l-.7 2.5h-3Z" />
      {/* handle */}
      <path d="M9 6.5h4M11 6.5V11" />
      {/* prohibition slash */}
      <path d="M4.5 4.5l15 15" strokeWidth={2} />
    </svg>
  );
}

/** خدمات البيئة — صرف صحي: sewer manhole cover over drain waves. */
function SewerIcon(props: IconProps) {
  return (
    <svg {...base(props)} data-icon="sewer">
      {/* manhole cover */}
      <ellipse cx="12" cy="8.5" rx="8.5" ry="4.6" />
      <ellipse cx="12" cy="8.5" rx="5.6" ry="2.8" />
      {/* cover slots */}
      <path d="M8.2 7.6h7.6M8.2 9.4h7.6" />
      {/* shaft walls */}
      <path d="M3.5 8.5v4.2c0 2.5 3.8 4.6 8.5 4.6s8.5-2.1 8.5-4.6V8.5" />
      {/* sewage waves below */}
      <path d="M4 20.2c1.6-1.3 3.2-1.3 4.8 0s3.2 1.3 4.8 0 3.2-1.3 4.8 0 1.9 1 2.6.5" />
    </svg>
  );
}

const REPORT_TYPE_ICONS: Record<string, React.ComponentType<IconProps>> = {
  'تسرب عداد': LeakingMeterIcon,
  'تسرب شبكة المياه': LeakingNetworkIcon,
  'تسرب من توصيلة منزلية': LeakingHouseConnectionIcon,
  'انقطاع مياه': WaterCutIcon,
  'خدمات البيئة': SewerIcon,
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
      className="grid grid-cols-2 gap-2 min-[480px]:grid-cols-3 lg:grid-cols-5"
    >
      {DEFAULT_REPORT_TYPES.map((reportType) => {
        const Icon = REPORT_TYPE_ICONS[reportType] ?? LeakingMeterIcon;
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
              'relative flex min-h-[92px] flex-col items-center justify-center gap-2 rounded-2xl border-2 px-2 py-3 text-center transition-all active:scale-[0.97] ' +
              (selected
                ? 'border-sky-600 bg-sky-50 shadow-sm ring-2 ring-sky-600/25 dark:border-sky-400 dark:bg-sky-500/15 dark:ring-sky-400/30'
                : 'border-slate-200 bg-white hover:border-sky-300 hover:bg-sky-50/50 dark:border-slate-700 dark:bg-slate-800 dark:hover:border-sky-600')
            }
          >
            {selected && (
              <span className="absolute end-1.5 top-1.5 flex h-5 w-5 items-center justify-center rounded-full bg-sky-600 text-white dark:bg-sky-400 dark:text-slate-900">
                <Check className="h-3.5 w-3.5" strokeWidth={3} />
              </span>
            )}
            <Icon
              className={
                'h-10 w-10 ' +
                (selected
                  ? 'text-sky-700 dark:text-sky-300'
                  : 'text-slate-500 dark:text-slate-400')
              }
            />
            <span
              className={
                'text-[12.5px] font-bold leading-snug ' +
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
