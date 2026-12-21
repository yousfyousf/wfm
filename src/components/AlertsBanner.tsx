import React from 'react';
import { AlertTriangle, Bell, CheckCheck, Clock, Settings, Volume2, X } from 'lucide-react';
import type { ReportAlert } from '../utils/reportLogic';
import { useLanguage } from '../utils/i18n';

interface AlertsBannerProps {
  alerts: ReportAlert[];
  dismissedCount: number;
  selectedMonth: string;
  isLatestMonthScope?: boolean;
  maxDelayThreshold: number;
  approachingWindow: number;
  alertsEnabled: boolean;
  osPushEnabled?: boolean;
  osPushPermission?: NotificationPermission | 'unsupported';
  pendingPushCount?: number;
  onEnableOsPush?: () => void;
  onFocusReport: (reportId: string) => void;
  onDismissAlert: (alertId: string) => void;
  onReplayAlertSound?: (alert: ReportAlert) => void;
  onMarkAllRead?: () => void;
  onRestoreDismissed: () => void;
  onOpenSettings: () => void;
  onClosePanel?: () => void;
}

export const AlertsBanner: React.FC<AlertsBannerProps> = ({
  alerts,
  dismissedCount,
  selectedMonth,
  isLatestMonthScope = false,
  maxDelayThreshold,
  approachingWindow,
  alertsEnabled,
  osPushEnabled = true,
  osPushPermission = 'default',
  pendingPushCount = 0,
  onEnableOsPush,
  onFocusReport,
  onDismissAlert,
  onReplayAlertSound,
  onMarkAllRead,
  onRestoreDismissed,
  onOpenSettings,
  onClosePanel,
}) => {
  const { isRtl, language } = useLanguage();
  const isEn = language === 'en';
  const monthScopeLabel = isLatestMonthScope
    ? isEn ? `Latest month (${selectedMonth})` : `آخر شهر (${selectedMonth})`
    : isEn ? `Month ${selectedMonth}` : `شهر ${selectedMonth}`;

  if (!alertsEnabled) {
    return (
      <aside
        dir={isRtl ? 'rtl' : 'ltr'}
        aria-label={isEn ? 'Assignment delay alerts' : 'تنبيهات تأخر الإسناد'}
        data-testid="alerts-panel"
        className="bg-white dark:bg-slate-900 rounded-xl p-4 space-y-3 text-xs text-slate-600 dark:text-slate-400"
      >
        <div className="flex items-center justify-between gap-2 font-semibold text-slate-800 dark:text-slate-200">
          <div className="flex items-center gap-2">
            <Bell className="w-4 h-4 text-slate-400 shrink-0" aria-hidden="true" />
            <span>{isEn ? 'Assignment delay alerts are currently off' : 'تنبيهات تأخر الإسناد متوقفة حالياً'}</span>
          </div>
          {onClosePanel && (
            <button
              type="button"
              aria-label={isEn ? 'Close alerts panel' : 'إغلاق لوحة التنبيهات'}
              onClick={onClosePanel}
              className="p-1 rounded-md hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-500"
            >
              <X className="w-3.5 h-3.5" aria-hidden="true" />
            </button>
          )}
        </div>
        <p className="leading-relaxed">
          {isEn
            ? 'Assignment delay alerts are disabled in Settings. You can turn them back on to monitor '
            : 'تم إيقاف تنبيهات تأخر الإسناد من الإعدادات. يمكن إعادة تفعيلها لمتابعة '}
          <strong dir="auto" className="font-mono-num">{monthScopeLabel}</strong>.
        </p>
        <button
          type="button"
          onClick={() => {
            onClosePanel?.();
            onOpenSettings();
          }}
          className="w-full inline-flex items-center justify-center gap-1.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 px-3 py-1.5 font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-700"
        >
          <Settings className="w-3.5 h-3.5" aria-hidden="true" />
          {isEn ? 'Enable alerts' : 'تفعيل التنبيهات'}
        </button>
      </aside>
    );
  }

  return (
    <aside
      dir={isRtl ? 'rtl' : 'ltr'}
      aria-labelledby="alerts-panel-heading"
      data-testid="alerts-panel"
      className="bg-white dark:bg-slate-900 rounded-xl p-4 space-y-3 transition-colors"
    >
      <div className="space-y-2 pb-3 border-b border-slate-100 dark:border-slate-800">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <Bell className="w-4 h-4 text-[#1E3A5F] dark:text-sky-400 shrink-0" aria-hidden="true" />
            <h2
              id="alerts-panel-heading"
              className="text-sm font-bold text-slate-900 dark:text-slate-100"
            >
              {isEn ? 'Assignment Delay Alerts' : 'تنبيهات تأخر الإسناد'}
            </h2>
          </div>
          <div className="flex items-center gap-2">
            <span
              data-testid="alerts-month-scope-badge"
              dir="auto"
              className="font-mono-num text-[11px] font-bold text-[#1E3A5F] dark:text-sky-400"
            >
              {monthScopeLabel}
            </span>
            {onClosePanel && (
              <button
                type="button"
                aria-label={isEn ? 'Close alerts panel' : 'إغلاق لوحة التنبيهات'}
                onClick={onClosePanel}
                className="p-1 rounded-md hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-500"
              >
                <X className="w-3.5 h-3.5" aria-hidden="true" />
              </button>
            )}
          </div>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-slate-500 dark:text-slate-400">
          <span>
            {isEn ? 'Alert threshold:' : 'حد التنبيه:'}{' '}
            <strong className="font-mono-num text-slate-800 dark:text-slate-200">
              {maxDelayThreshold} {isEn ? 'min' : 'دقيقة'}
            </strong>{' '}
            · {isEn ? 'Unread:' : 'غير المقروءة:'}{' '}
            <strong className="font-mono-num text-slate-900 dark:text-white">
              {alerts.length}
            </strong>
          </span>

          <button
            type="button"
            onClick={() => {
              onClosePanel?.();
              onOpenSettings();
            }}
            className="inline-flex items-center gap-1 rounded-md border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-2 py-1 text-[11px] font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-700"
          >
            <Settings className="w-3 h-3" aria-hidden="true" />
            {isEn ? 'Settings' : 'الإعدادات'}
          </button>
        </div>

        {alerts.length > 0 && onMarkAllRead && (
          <button
            type="button"
            data-testid="mark-all-alerts-read-btn"
            onClick={onMarkAllRead}
            className="w-full inline-flex items-center justify-center gap-1.5 rounded-lg bg-[#1E3A5F] px-3 py-1.5 text-[11px] font-bold text-white hover:bg-[#162D4A] transition-colors shadow-2xs"
          >
            <CheckCheck className="w-3.5 h-3.5" aria-hidden="true" />
            {isEn ? `Mark all ${alerts.length} alerts as read` : `تمت قراءة كل التنبيهات (${alerts.length})`}
          </button>
        )}

        {dismissedCount > 0 && (
          <button
            type="button"
            data-testid="restore-read-alerts-btn"
            onClick={onRestoreDismissed}
            className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 px-2.5 py-1 text-[11px] font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-700"
          >
            {isEn ? `Show ${dismissedCount} dismissed alerts` : `إظهار التنبيهات المقروءة (${dismissedCount})`}
          </button>
        )}

        {osPushEnabled && osPushPermission !== 'granted' && osPushPermission !== 'unsupported' && onEnableOsPush && (
          <div
            data-testid="alerts-os-push-prompt"
            className="rounded-lg border border-sky-200 dark:border-sky-900/60 bg-sky-50/80 dark:bg-sky-950/30 p-2.5 space-y-1.5 text-[11px]"
          >
            <div className="font-bold text-slate-800 dark:text-slate-200">
              {isEn ? 'Enable operating system notifications (push)' : 'تفعيل إشعارات نظام التشغيل (الإشعارات الفورية)'}
            </div>
            <p className="text-slate-600 dark:text-slate-300 leading-relaxed">
              {pendingPushCount > 0
                ? isEn
                  ? `${pendingPushCount} reports have exceeded ${maxDelayThreshold} minutes. Allow notifications to receive alerts from your operating system.`
                  : `يوجد ${pendingPushCount} بلاغ تجاوز ${maxDelayThreshold} دقيقة. اسمح بالإشعارات ليظهر التنبيه على مستوى نظام التشغيل.`
                : isEn
                  ? `Allow notifications to receive an operating system alert whenever a report exceeds ${maxDelayThreshold} minutes.`
                  : `فعّل الإذن ليصلك إشعار على مستوى نظام التشغيل فور تجاوز أي بلاغ سقف ${maxDelayThreshold} دقيقة.`}
            </p>
            <button
              type="button"
              data-testid="alerts-enable-os-push-btn"
              onClick={onEnableOsPush}
              className="w-full rounded-md bg-[#1E3A5F] px-2.5 py-1.5 text-[11px] font-semibold text-white hover:bg-[#162D4A] transition-colors"
            >
              {isEn ? 'Enable system notifications now' : 'تفعيل إشعارات النظام الآن'}
            </button>
          </div>
        )}
      </div>

      {alerts.length === 0 ? (
        <div
          data-testid="alerts-empty-state"
          className="rounded-lg border border-slate-100 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-800/60 px-3 py-3 text-xs text-slate-600 dark:text-slate-400 leading-relaxed"
        >
          {dismissedCount > 0
            ? isEn
              ? `All alerts for ${monthScopeLabel} have been read.`
              : `تمت قراءة جميع التنبيهات لشهر ${monthScopeLabel}.`
            : isEn
              ? `There are no active assignment delay alerts for ${monthScopeLabel}. Alerts appear here when a report is added or edited and exceeds the threshold (${maxDelayThreshold} minutes).`
              : `لا توجد تنبيهات تأخر إسناد نشطة لشهر ${monthScopeLabel} حالياً — ستظهر هنا عند إضافة بلاغ أو تعديله إذا تجاوز الحد (${maxDelayThreshold} دقيقة).`}
        </div>
      ) : (
        <div className="grid grid-cols-1 gap-2.5 max-h-[380px] overflow-y-auto pl-0.5">
          {alerts.map((alert) => {
            const priority = alert.priority || (alert.severity === 'exceeded' ? 'high' : 'medium');
            const isHigh = priority === 'high';
            const isLow = priority === 'low';
            return (
              <div
                key={alert.id}
                role="status"
                data-priority={priority}
                className={`rounded-lg border p-3 text-xs space-y-2 transition-colors ${
                  isHigh
                    ? 'border-red-400 dark:border-red-700 bg-red-50 dark:bg-red-950/60 text-red-950 dark:text-red-100 ring-1 ring-red-400/50 dark:ring-red-600/40'
                    : isLow
                    ? 'border-sky-200 dark:border-sky-800/70 bg-sky-50/80 dark:bg-sky-950/35 text-sky-950 dark:text-sky-100'
                    : 'border-amber-200 dark:border-amber-900/60 bg-amber-50/80 dark:bg-amber-950/40 text-amber-950 dark:text-amber-200'
                }`}
              >
                <div className="flex items-start justify-between gap-2">
                  <div className="flex items-center gap-1.5 font-bold min-w-0">
                    {isHigh ? (
                      <AlertTriangle
                        className="w-4 h-4 text-red-600 dark:text-red-400 shrink-0 animate-pulse"
                        aria-hidden="true"
                      />
                    ) : isLow ? (
                      <Bell
                        className="w-3.5 h-3.5 text-sky-600 dark:text-sky-400 shrink-0"
                        aria-hidden="true"
                      />
                    ) : (
                      <Clock
                        className="w-3.5 h-3.5 text-amber-700 dark:text-amber-400 shrink-0"
                        aria-hidden="true"
                      />
                    )}
                    <span dir="auto" className="truncate">{alert.title}</span>
                  </div>
                  <button
                    type="button"
                    aria-label={isEn ? `Dismiss alert for work order ${alert.workOrder}` : `تجاهل تنبيه أمر العمل ${alert.workOrder}`}
                    onClick={() => onDismissAlert(alert.id)}
                    className="p-0.5 rounded hover:bg-black/5 dark:hover:bg-white/10 shrink-0"
                  >
                    <X className="w-3.5 h-3.5" aria-hidden="true" />
                  </button>
                </div>

                <div className="flex flex-wrap items-center gap-1.5">
                  <span
                    data-testid={`alert-priority-badge-${priority}`}
                    className={`inline-flex items-center gap-1 rounded px-1.5 py-0.5 text-[10px] font-bold ${
                      isHigh
                        ? 'bg-red-600 text-white'
                        : isLow
                        ? 'bg-sky-600 text-white'
                        : 'bg-amber-500 text-slate-950'
                    }`}
                  >
                    {isHigh
                      ? isEn ? 'Urgent (highest)' : 'أولوية عاجلة (قصوى)'
                      : isLow
                      ? isEn ? 'Low priority' : 'أولوية منخفضة'
                      : isEn ? 'Medium priority' : 'أولوية متوسطة'}
                  </span>
                  {alert.delayTier === 'critical_breach' && (
                    <span
                      data-testid="alert-critical-tier-badge"
                      className="inline-flex items-center gap-1 rounded bg-rose-700 text-white px-1.5 py-0.5 text-[10px] font-bold"
                    >
                      {isEn ? 'Critical breach' : 'تجاوز حرج'}{typeof alert.delayMinutes === 'number' ? ` (${alert.delayMinutes} ${isEn ? 'min' : 'دقيقة'})` : ''}
                    </span>
                  )}
                  {alert.reportType && (
                    <span className="inline-flex items-center rounded border border-current/20 bg-white/70 dark:bg-slate-900/70 px-1.5 py-0.5 text-[10px] font-semibold">
                      <span dir="auto">{alert.reportType}</span>
                    </span>
                  )}
                </div>

                <p className="text-[11px] leading-relaxed opacity-90">
                  <span dir="auto">{alert.message}</span>
                </p>

                <div className="flex items-center justify-between gap-2">
                  {onReplayAlertSound ? (
                    <button
                      type="button"
                      data-testid="replay-alert-sound-btn"
                      aria-label={isEn ? `Replay alert sound for work order ${alert.workOrder}` : `تشغيل نغمة تنبيه أمر العمل ${alert.workOrder}`}
                      onClick={() => onReplayAlertSound(alert)}
                      className="inline-flex items-center gap-1 rounded-md border border-current/25 bg-white/80 dark:bg-slate-900/80 px-2 py-1 text-[10px] font-semibold hover:bg-white dark:hover:bg-slate-900 transition-colors"
                    >
                      <Volume2 className="w-3 h-3" aria-hidden="true" />
                      <span>{isEn ? 'Replay sound' : 'إعادة النغمة'}</span>
                    </button>
                  ) : (
                    <span />
                  )}
                  <button
                    type="button"
                    onClick={() => {
                      onClosePanel?.();
                      onFocusReport(alert.reportId);
                    }}
                    className={`rounded-md border px-2.5 py-1 text-[11px] font-semibold transition-colors ${
                      isHigh
                        ? 'border-red-400 dark:border-red-700 bg-white dark:bg-slate-900 text-red-800 dark:text-red-300 hover:bg-red-100 dark:hover:bg-red-950'
                        : isLow
                        ? 'border-sky-300 dark:border-sky-700 bg-white dark:bg-slate-900 text-sky-800 dark:text-sky-300 hover:bg-sky-100 dark:hover:bg-sky-950'
                        : 'border-amber-300 dark:border-amber-800 bg-white dark:bg-slate-900 text-amber-900 dark:text-amber-300 hover:bg-amber-100 dark:hover:bg-amber-950'
                    }`}
                  >
                    {isEn ? 'Open report' : 'فتح البلاغ مباشرة'}
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      )}
    </aside>
  );
};
