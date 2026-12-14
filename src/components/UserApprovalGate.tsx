import React, { useEffect, useState } from 'react';
import { Ban, CheckCircle2, Clock, Loader2, RefreshCw, ShieldAlert, ShieldCheck } from 'lucide-react';
import { useLanguage } from '../utils/i18n';
import { fetchUserApprovalStatus, requestUserAccess, type UserApprovalStatus } from '../utils/userApproval';

interface UserApprovalGateProps {
  operatorName?: string;
  operatorPhone?: string;
  onApproved?: () => void;
}

const POLL_INTERVAL_MS = 30000;

/**
 * Full-screen gate shown after the operator fills the onboarding form.
 * The user stays here until the owner approves the access request
 * (backend `userApprovalStore`), or is told the request was suspended.
 * Users with a previously approved device skip the gate entirely.
 */
export const UserApprovalGate: React.FC<UserApprovalGateProps> = ({
  operatorName,
  operatorPhone,
  onApproved,
}) => {
  const { language } = useLanguage();
  const isEn = language === 'en';
  const [status, setStatus] = useState<UserApprovalStatus>('pending');
  const [checking, setChecking] = useState(false);
  const [outboxError, setOutboxError] = useState<string | null>(null);
  const [lastCheckedAt, setLastCheckedAt] = useState<Date | null>(null);

  const checkNow = async () => {
    setChecking(true);
    try {
      const res = await fetchUserApprovalStatus();
      if (res.status) {
        setStatus(res.status);
        setLastCheckedAt(new Date());
        if (res.status === 'approved') {
          onApproved?.();
        }
      } else if (res.error) {
        setOutboxError(res.error);
      }
    } finally {
      setChecking(false);
    }
  };

  useEffect(() => {
    let cancelled = false;
    (async () => {
      // Submit (or re-submit) the access request with the operator identity,
      // then start polling for the owner's decision.
      const req = await requestUserAccess({ operatorName, operatorPhone });
      if (cancelled) return;
      if (req.error) {
        setOutboxError(req.error);
      } else if (req.status) {
        setStatus(req.status);
        if (req.status === 'approved') onApproved?.();
      }
      if (!cancelled) void checkNow();
    })();
    const timer = window.setInterval(() => {
      if (!cancelled) void checkNow();
    }, POLL_INTERVAL_MS);
    return () => {
      cancelled = true;
      window.clearInterval(timer);
    };
    // Initial request only — polling handles updates afterwards.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const isSuspended = status === 'suspended';

  return (
    <div
      className="fixed inset-0 z-[120] flex items-center justify-center bg-slate-100/95 dark:bg-slate-950/95 p-4 backdrop-blur-sm"
      data-testid="user-approval-gate"
      role="dialog"
      aria-modal="true"
      aria-labelledby="approval-gate-title"
    >
      <div className="w-full max-w-md rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 shadow-2xl p-6 space-y-5">
        <div className="flex flex-col items-center text-center space-y-3">
          <div
            className={`flex h-16 w-16 items-center justify-center rounded-full ${
              isSuspended
                ? 'bg-rose-100 text-rose-600 dark:bg-rose-500/15 dark:text-rose-300'
                : 'bg-amber-100 text-amber-600 dark:bg-amber-500/15 dark:text-amber-300'
            }`}
          >
            {isSuspended ? <ShieldAlert className="h-8 w-8" /> : <Clock className="h-8 w-8 animate-pulse" />}
          </div>
          <h2 id="approval-gate-title" className="text-lg font-bold text-slate-900 dark:text-white">
            {isSuspended
              ? isEn
                ? 'Access Suspended'
                : 'تم إيقاف الوصول'
              : isEn
              ? 'Waiting for Owner Approval'
              : 'في انتظار موافقة المالك'}
          </h2>
          <p className="text-sm leading-relaxed text-slate-600 dark:text-slate-300">
            {isSuspended
              ? isEn
                ? 'Your access request was suspended by the owner. Please contact the owner to restore access.'
                : 'تم إيقاف طلب الوصول الخاص بك من قِبل المالك. يُرجى التواصل مع المالك لاستعادة الوصول.'
              : isEn
              ? 'Your request was submitted successfully. Please wait while the owner reviews and approves it — this screen updates automatically.'
              : 'تم إرسال طلبك بنجاح. يُرجى الانتظار أثناء مراجعة المالك واعتماده — تتحدث هذه الشاشة تلقائياً.'}
          </p>
        </div>

        <div
          className={`flex items-start gap-2.5 rounded-xl border px-3.5 py-2.5 text-xs leading-relaxed ${
            isSuspended
              ? 'border-rose-500/35 bg-rose-500/10 text-rose-700 dark:text-rose-300'
              : 'border-amber-500/35 bg-amber-500/10 text-amber-800 dark:text-amber-200'
          }`}
          data-testid="approval-gate-status"
        >
          {isSuspended ? <Ban className="mt-0.5 h-4 w-4 shrink-0" /> : <ShieldCheck className="mt-0.5 h-4 w-4 shrink-0" />}
          <span>
            {isSuspended
              ? isEn
                ? 'Status: Suspended — access is paused until the owner re-approves you.'
                : 'الحالة: موقوف مؤقتاً — الوصول متوقف لحين إعادة اعتمادك من المالك.'
              : isEn
              ? 'Status: Pending review. The owner will approve or suspend your request from the dashboard.'
              : 'الحالة: قيد المراجعة. سيقوم المالك باعتماد طلبك أو إيقافه من لوحة التحكم.'}
          </span>
        </div>

        {outboxError && (
          <div
            role="alert"
            className="rounded-xl border border-rose-500/30 bg-rose-500/10 px-3.5 py-2.5 text-xs leading-relaxed text-rose-700 dark:text-rose-300"
            data-testid="approval-gate-error"
          >
            {outboxError}
          </div>
        )}

        {(operatorName || operatorPhone) && (
          <div className="rounded-xl bg-slate-50 dark:bg-slate-800/60 px-3.5 py-2.5 text-xs text-slate-600 dark:text-slate-300">
            <span className="font-semibold">{isEn ? 'Request sent for:' : 'الطلب مُرسل باسم:'}</span>{' '}
            {operatorName}
            {operatorPhone ? <span dir="ltr" className="font-mono"> · {operatorPhone}</span> : null}
          </div>
        )}

        <button
          type="button"
          onClick={() => void checkNow()}
          disabled={checking}
          data-testid="approval-gate-check-btn"
          className="accent-btn flex w-full min-h-[44px] items-center justify-center gap-2 rounded-xl text-white font-bold px-4 py-2 text-xs disabled:opacity-60 cursor-pointer"
        >
          {checking ? <Loader2 className="h-4 w-4 animate-spin" /> : <RefreshCw className="h-4 w-4" />}
          <span>{checking ? (isEn ? 'Checking...' : 'جاري التحقق...') : isEn ? 'Check Status Now' : 'تحقق من الحالة الآن'}</span>
        </button>

        <p className="flex items-center justify-center gap-1.5 text-center text-[11px] text-slate-500 dark:text-slate-400">
          <CheckCircle2 className="h-3.5 w-3.5" />
          {lastCheckedAt
            ? isEn
              ? `Auto-checked at ${lastCheckedAt.toLocaleTimeString()} — the app opens automatically once approved.`
              : `تم الفحص التلقائي عند ${lastCheckedAt.toLocaleTimeString()} — سيُفتح التطبيق تلقائياً عند الاعتماد.`
            : isEn
            ? 'Auto-checks every 30 seconds.'
            : 'فحص تلقائي كل 30 ثانية.'}
        </p>
      </div>
    </div>
  );
};
