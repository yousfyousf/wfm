import React, { useState } from 'react';
import { KeyRound, Loader2, ShieldCheck } from 'lucide-react';
import { useLanguage } from '../utils/i18n';
import { toUserFacingError } from '../utils/userFacingError';
import {
  changeOperatorPassword,
  loginBoundDeviceWithPassword,
  setupOperatorPassword,
} from '../utils/userApproval';

export type OperatorPasswordGateMode = 'login' | 'setup' | 'change';

interface OperatorPasswordGateProps {
  operatorName?: string;
  operatorPhone?: string;
  initialMode: OperatorPasswordGateMode;
  onDone: () => void;
  /** Continue using the app without synchronization. */
  onSkip?: () => void;
}

/**
 * Sync password step for an already sync-approved identity. Entering the
 * app never needs this — it only unlocks synchronization, and the user
 * may skip it and keep working locally without sync.
 */
export const OperatorPasswordGate: React.FC<OperatorPasswordGateProps> = ({
  operatorName,
  operatorPhone,
  initialMode,
  onDone,
  onSkip,
}) => {
  const { language } = useLanguage();
  const isEn = language === 'en';
  const [mode, setMode] = useState<OperatorPasswordGateMode>(initialMode);
  const [password, setPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (busy) return;
    setError(null);
    if (mode !== 'login') {
      if (newPassword.length < 6) {
        setError(isEn ? 'Password must be at least 6 characters.' : 'يلزم أن تكون كلمة السر 6 أحرف على الأقل.');
        return;
      }
      if (newPassword !== confirmPassword) {
        setError(isEn ? 'Passwords do not match.' : 'كلمتا السر غير متطابقتين.');
        return;
      }
    }
    setBusy(true);
    try {
      const result =
        mode === 'login'
          ? await loginBoundDeviceWithPassword({ operatorPhone, password })
          : mode === 'setup'
            ? await setupOperatorPassword({ operatorPhone, password: newPassword })
            : await changeOperatorPassword({
                operatorPhone,
                currentPassword: password,
                newPassword,
              });
      if (result.ok) {
        onDone();
        return;
      }
      if (result.code === 'password_setup_required') {
        setMode('setup');
        setPassword('');
        return;
      }
      if (result.code === 'password_change_required') {
        setMode('change');
        return;
      }
      setError(toUserFacingError(result.error, isEn ? 'Incorrect login data.' : 'بيانات تسجيل الدخول غير صحيحة.', isEn));
    } finally {
      setBusy(false);
    }
  };

  const title =
    mode === 'setup'
      ? isEn
        ? 'Set Your Sync Password'
        : 'تعيين كلمة سر المزامنة'
      : mode === 'change'
        ? isEn
          ? 'Change Your Sync Password'
          : 'تغيير كلمة سر المزامنة'
        : isEn
          ? 'Enter Your Sync Password'
          : 'أدخل كلمة سر المزامنة';
  const hint =
    mode === 'setup'
      ? isEn
        ? 'Your sync is already approved. Set a password once to activate synchronization — no new owner approval is needed.'
        : 'مزامنتك معتمدة بالفعل. عيّن كلمة سر مرة واحدة لتفعيل المزامنة — دون أي موافقة جديدة من المالك.'
      : mode === 'change'
        ? isEn
          ? 'Change your sync password to keep synchronization active, or continue without sync.'
          : 'غيّر كلمة سر المزامنة لاستمرار المزامنة، أو تابع بدون مزامنة.'
        : isEn
          ? 'Sync is approved for this device. Enter your password to activate synchronization, or continue without sync.'
          : 'المزامنة معتمدة لهذا الجهاز. أدخل كلمة سر المزامنة لتفعيلها، أو تابع بدون مزامنة.';

  const inputClass =
    'w-full min-h-[44px] rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2 text-base sm:text-sm text-slate-900 dark:text-slate-100 focus:border-sky-500 focus:outline-none';

  return (
    <div
      className="fixed inset-0 z-[120] flex items-center justify-center bg-slate-100/95 dark:bg-slate-950/95 p-4 backdrop-blur-sm"
      data-testid="operator-password-gate"
      role="dialog"
      aria-modal="true"
      aria-labelledby="operator-password-title"
    >
      <form
        onSubmit={(e) => void submit(e)}
        className="w-full max-w-md rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 shadow-2xl p-6 space-y-4"
      >
        <div className="flex flex-col items-center text-center space-y-3">
          <div className="flex h-16 w-16 items-center justify-center rounded-full bg-sky-100 text-sky-600 dark:bg-sky-500/15 dark:text-sky-300">
            <KeyRound className="h-8 w-8" />
          </div>
          <h2 id="operator-password-title" className="text-lg font-bold text-slate-900 dark:text-white">
            {title}
          </h2>
          <p className="text-sm leading-relaxed text-slate-600 dark:text-slate-300">{hint}</p>
          {(operatorName || operatorPhone) && (
            <p className="text-xs text-slate-500 dark:text-slate-400">
              {operatorName ? <bdi dir="auto">{operatorName}</bdi> : null}
              {operatorPhone ? (
                <span dir="ltr" className="font-mono">
                  {' '}
                  · {operatorPhone}
                </span>
              ) : null}
            </p>
          )}
        </div>

        {mode !== 'setup' && (
          <div>
            <label htmlFor="operator-password-current" className="block text-xs font-semibold mb-1 text-slate-700 dark:text-slate-300">
              {mode === 'change' ? (isEn ? 'Current password' : 'كلمة السر الحالية') : isEn ? 'Password' : 'كلمة السر'}
            </label>
            <input
              id="operator-password-current"
              data-testid="operator-password-current-input"
              type="password"
              dir="ltr"
              autoComplete="current-password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              className={inputClass}
              required
            />
          </div>
        )}
        {mode !== 'login' && (
          <>
            <div>
              <label htmlFor="operator-password-new" className="block text-xs font-semibold mb-1 text-slate-700 dark:text-slate-300">
                {isEn ? 'New password' : 'كلمة السر الجديدة'}
              </label>
              <input
                id="operator-password-new"
                data-testid="operator-password-new-input"
                type="password"
                dir="ltr"
                autoComplete="new-password"
                value={newPassword}
                onChange={(e) => setNewPassword(e.target.value)}
                className={inputClass}
                required
              />
            </div>
            <div>
              <label htmlFor="operator-password-confirm" className="block text-xs font-semibold mb-1 text-slate-700 dark:text-slate-300">
                {isEn ? 'Confirm new password' : 'تأكيد كلمة السر الجديدة'}
              </label>
              <input
                id="operator-password-confirm"
                data-testid="operator-password-confirm-input"
                type="password"
                dir="ltr"
                autoComplete="new-password"
                value={confirmPassword}
                onChange={(e) => setConfirmPassword(e.target.value)}
                className={inputClass}
                required
              />
            </div>
          </>
        )}

        {error && (
          <div
            role="alert"
            data-testid="operator-password-error"
            className="rounded-xl border border-rose-500/30 bg-rose-500/10 px-3.5 py-2.5 text-xs leading-relaxed text-rose-700 dark:text-rose-300"
          >
            {error}
          </div>
        )}

        <button
          type="submit"
          disabled={busy}
          data-testid="operator-password-submit-btn"
          className="accent-btn flex w-full min-h-[44px] items-center justify-center gap-2 rounded-xl text-white font-bold px-4 py-2 text-xs disabled:opacity-60 cursor-pointer"
        >
          {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : <ShieldCheck className="h-4 w-4" />}
          <span>
            {busy
              ? isEn
                ? 'Checking...'
                : 'جاري التحقق...'
              : mode === 'login'
                ? isEn
                  ? 'Activate Sync'
                  : 'تفعيل المزامنة'
                : isEn
                  ? 'Save & Continue'
                  : 'حفظ والمتابعة'}
          </span>
        </button>
        {onSkip && (
          <button
            type="button"
            onClick={onSkip}
            data-testid="operator-password-skip-btn"
            className="w-full min-h-[44px] rounded-xl border border-slate-300 dark:border-slate-700 px-4 py-2 text-xs font-bold text-slate-700 dark:text-slate-200 cursor-pointer"
          >
            {isEn ? 'Continue without synchronization' : 'المتابعة بدون مزامنة'}
          </button>
        )}
      </form>
    </div>
  );
};
