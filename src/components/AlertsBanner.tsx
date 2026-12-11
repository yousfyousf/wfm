import React from 'react';
import { AlertTriangle, Bell, CheckCheck, Clock, Settings, Volume2, X } from 'lucide-react';
import type { ReportAlert } from '../utils/reportLogic';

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
  const monthScopeLabel = isLatestMonthScope
    ? `آخر شهر (${selectedMonth})`
    : `شهر ${selectedMonth}`;

  if (!alertsEnabled) {
    return (
      <aside
        aria-label="تنبيهات تاخر الاسناد"
        data-testid="alerts-panel"
        className="bg-white dark:bg-slate-900 rounded-xl p-4 space-y-3 text-xs text-slate-600 dark:text-slate-400"
      >
        <div className="flex items-center justify-between gap-2 font-semibold text-slate-800 dark:text-slate-200">
          <div className="flex items-center gap-2">
            <Bell className="w-4 h-4 text-slate-400 shrink-0" aria-hidden="true" />
            <span>تنبيهات تاخر الاسناد متوقفة حالياً</span>
          </div>
          {onClosePanel && (
            <button
              type="button"
              aria-label="إغلاق لوحة التنبيهات"
              onClick={onClosePanel}
              className="p-1 rounded-md hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-500"
            >
              <X className="w-3.5 h-3.5" aria-hidden="true" />
            </button>
          )}
        </div>
        <p className="leading-relaxed">
          تم إيقاف تنبيهات تأخر الإسناد من الإعدادات. يمكنك إعادة تفعيلها لمتابعة{' '}
          <strong className="font-mono-num">{monthScopeLabel}</strong>.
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
          تفعيل التنبيهات
        </button>
      </aside>
    );
  }

  return (
    <aside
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
              تنبيهات تاخر الاسناد
            </h2>
          </div>
          <div className="flex items-center gap-2">
            <span
              data-testid="alerts-month-scope-badge"
              className="font-mono-num text-[11px] font-bold text-[#1E3A5F] dark:text-sky-400"
            >
              {monthScopeLabel}
            </span>
            {onClosePanel && (
              <button
                type="button"
                aria-label="إغلاق لوحة التنبيهات"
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
            التنبيه عند تجاوز:{' '}
            <strong className="font-mono-num text-slate-800 dark:text-slate-200">
              {maxDelayThreshold} د
            </strong>{' '}
            · غير المقروءة:{' '}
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
            الضبط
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
            تم قراءة كل الإشعارات ({alerts.length})
          </button>
        )}

        {dismissedCount > 0 && (
          <button
            type="button"
            data-testid="restore-read-alerts-btn"
            onClick={onRestoreDismissed}
            className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 px-2.5 py-1 text-[11px] font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-700"
          >
            إظهار الإشعارات المقروءة ({dismissedCount})
          </button>
        )}

        {osPushEnabled && osPushPermission !== 'granted' && osPushPermission !== 'unsupported' && onEnableOsPush && (
          <div
            data-testid="alerts-os-push-prompt"
            className="rounded-lg border border-sky-200 dark:border-sky-900/60 bg-sky-50/80 dark:bg-sky-950/30 p-2.5 space-y-1.5 text-[11px]"
          >
            <div className="font-bold text-slate-800 dark:text-slate-200">
              تفعيل إشعارات نظام التشغيل (Push)
            </div>
            <p className="text-slate-600 dark:text-slate-300 leading-relaxed">
              {pendingPushCount > 0
                ? `يوجد ${pendingPushCount} بلاغ تجاوز ${maxDelayThreshold} دقيقة. اسمح بالإشعارات ليظهر التنبيه على مستوى نظام التشغيل.`
                : `فعّل الإذن ليصلك إشعار على مستوى نظام التشغيل فور تجاوز أي بلاغ سقف ${maxDelayThreshold} دقيقة.`}
            </p>
            <button
              type="button"
              data-testid="alerts-enable-os-push-btn"
              onClick={onEnableOsPush}
              className="w-full rounded-md bg-[#1E3A5F] px-2.5 py-1.5 text-[11px] font-semibold text-white hover:bg-[#162D4A] transition-colors"
            >
              تفعيل إشعارات النظام الآن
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
            ? `تمت قراءة جميع تنبيهات ${monthScopeLabel}.`
            : `لا توجد تنبيهات تاخر الاسناد نشطة لـ ${monthScopeLabel} حالياً — تظهر التنبيهات هنا عند إضافة أو تعديل بلاغ يتجاوز الحد (${maxDelayThreshold} دقيقة).`}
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
                    <span className="truncate">{alert.title}</span>
                  </div>
                  <button
                    type="button"
                    aria-label={`تجاهل تنبيه ${alert.workOrder}`}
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
                      ? 'أولوية عاجلة (قصوى)'
                      : isLow
                      ? 'أولوية منخفضة'
                      : 'أولوية متوسطة'}
                  </span>
                  {alert.delayTier === 'critical_breach' && (
                    <span
                      data-testid="alert-critical-tier-badge"
                      className="inline-flex items-center gap-1 rounded bg-rose-700 text-white px-1.5 py-0.5 text-[10px] font-bold"
                    >
                      تجاوز حرج{typeof alert.delayMinutes === 'number' ? ` (${alert.delayMinutes} د)` : ''}
                    </span>
                  )}
                  {alert.reportType && (
                    <span className="inline-flex items-center rounded border border-current/20 bg-white/70 dark:bg-slate-900/70 px-1.5 py-0.5 text-[10px] font-semibold">
                      {alert.reportType}
                    </span>
                  )}
                </div>

                <p className="text-[11px] leading-relaxed opacity-90">
                  {alert.message}
                </p>

                <div className="flex items-center justify-between gap-2">
                  {onReplayAlertSound ? (
                    <button
                      type="button"
                      data-testid="replay-alert-sound-btn"
                      aria-label={`تشغيل نغمة تنبيه ${alert.workOrder}`}
                      onClick={() => onReplayAlertSound(alert)}
                      className="inline-flex items-center gap-1 rounded-md border border-current/25 bg-white/80 dark:bg-slate-900/80 px-2 py-1 text-[10px] font-semibold hover:bg-white dark:hover:bg-slate-900 transition-colors"
                    >
                      <Volume2 className="w-3 h-3" aria-hidden="true" />
                      <span>إعادة النغمة</span>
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
                    فتح البلاغ مباشرة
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
