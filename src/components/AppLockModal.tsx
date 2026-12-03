import React, { useEffect, useState } from 'react';
import {
  KeyRound,
  Lock,
  ShieldAlert,
  ShieldCheck,
  Unlock,
  X,
  Trash2,
} from 'lucide-react';
import { MIN_PASSCODE_LENGTH } from '../utils/dataProtection';

interface AppLockModalProps {
  isOpen: boolean;
  mode: 'unlock' | 'manage';
  isLockEnabled: boolean;
  onUnlock: (passcode: string) => Promise<{ ok: boolean; error?: string }>;
  onEnableLock: (passcode: string) => Promise<{ ok: boolean; error?: string }>;
  onDisableLock: (currentPasscode: string) => Promise<{ ok: boolean; error?: string }>;
  onChangePasscode: (
    currentPasscode: string,
    newPasscode: string
  ) => Promise<{ ok: boolean; error?: string }>;
  onEmergencyWipe?: () => Promise<void>;
  onClose: () => void;
}

export const AppLockModal: React.FC<AppLockModalProps> = ({
  isOpen,
  mode,
  isLockEnabled,
  onUnlock,
  onEnableLock,
  onDisableLock,
  onChangePasscode,
  onEmergencyWipe,
  onClose,
}) => {
  const [passcode, setPasscode] = useState('');
  const [currentPasscode, setCurrentPasscode] = useState('');
  const [confirmPasscode, setConfirmPasscode] = useState('');
  const [manageAction, setManageAction] = useState<'change' | 'disable'>('change');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [successMsg, setSuccessMsg] = useState<string | null>(null);
  const [confirmWipeOpen, setConfirmWipeOpen] = useState(false);

  useEffect(() => {
    if (isOpen) {
      setPasscode('');
      setCurrentPasscode('');
      setConfirmPasscode('');
      setError(null);
      setSuccessMsg(null);
      setConfirmWipeOpen(false);
      setManageAction('change');
    }
  }, [isOpen, mode, isLockEnabled]);

  if (!isOpen) return null;

  if (mode === 'unlock') {
    const handleUnlockSubmit = async (e: React.FormEvent) => {
      e.preventDefault();
      if (busy) return;
      setBusy(true);
      setError(null);
      try {
        const res = await onUnlock(passcode);
        if (!res.ok) {
          setError(res.error || 'رمز الحماية غير صحيح.');
        }
      } finally {
        setBusy(false);
      }
    };

    return (
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="app-lock-unlock-title"
        data-testid="app-lock-screen"
        className="fixed inset-0 z-[80] flex items-center justify-center bg-slate-950/95 backdrop-blur-md p-4"
      >
        <div className="w-full max-w-md rounded-2xl border border-slate-700 bg-slate-900 text-slate-100 shadow-2xl p-6 space-y-5">
          <div className="flex flex-col items-center text-center space-y-2">
            <div className="w-12 h-12 rounded-2xl bg-emerald-500/15 border border-emerald-500/30 flex items-center justify-center">
              <Lock className="w-6 h-6 text-emerald-400" aria-hidden="true" />
            </div>
            <h2 id="app-lock-unlock-title" className="text-lg font-bold text-white">
              بيانات البرنامج محمية ومشفّرة
            </h2>
            <p className="text-xs text-slate-400 leading-relaxed">
              أدخل رمز الحماية لفك تشفير البلاغات المحلية (AES-256-GCM) وفتح لوحة العمل.
            </p>
          </div>

          <form onSubmit={handleUnlockSubmit} className="space-y-3">
            <div>
              <label
                htmlFor="app-lock-unlock-input"
                className="block text-xs font-semibold text-slate-300 mb-1.5"
              >
                رمز الحماية
              </label>
              <input
                id="app-lock-unlock-input"
                data-testid="app-lock-unlock-input"
                type="password"
                autoFocus
                autoComplete="current-password"
                value={passcode}
                onChange={(e) => setPasscode(e.target.value)}
                placeholder="أدخل رمز الحماية..."
                className="w-full rounded-xl border border-slate-700 bg-slate-800 px-3.5 py-2.5 text-sm text-white placeholder:text-slate-500 focus:outline-none focus:ring-2 focus:ring-emerald-500"
              />
            </div>

            {error && (
              <div
                role="alert"
                data-testid="app-lock-error"
                className="rounded-xl border border-rose-500/40 bg-rose-950/50 px-3 py-2 text-xs text-rose-200 flex items-center gap-2"
              >
                <ShieldAlert className="w-4 h-4 shrink-0 text-rose-400" />
                <span>{error}</span>
              </div>
            )}

            <button
              type="submit"
              data-testid="app-lock-unlock-btn"
              disabled={busy || !passcode.trim()}
              className="w-full inline-flex items-center justify-center gap-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 px-4 py-2.5 text-sm font-bold text-white disabled:opacity-50 transition-colors"
            >
              <Unlock className="w-4 h-4" />
              <span>{busy ? 'جاري التحقق وفك التشفير...' : 'فتح البرنامج'}</span>
            </button>
          </form>

          {onEmergencyWipe && (
            <div className="pt-3 border-t border-slate-800 text-center space-y-2">
              {!confirmWipeOpen ? (
                <button
                  type="button"
                  data-testid="app-lock-forgot-btn"
                  onClick={() => setConfirmWipeOpen(true)}
                  className="text-[11px] text-slate-400 hover:text-rose-300 underline"
                >
                  نسيت رمز الحماية؟ مسح البيانات المحلية المشفّرة والبدء من جديد
                </button>
              ) : (
                <div className="rounded-xl border border-rose-500/40 bg-rose-950/30 p-3 space-y-2 text-right">
                  <p className="text-[11px] font-semibold text-rose-200">
                    تحذير: سيؤدي هذا الإجراء إلى حذف البلاغات المحلية المشفّرة وإزالة رمز القفل نهائياً.
                  </p>
                  <div className="flex items-center justify-end gap-2">
                    <button
                      type="button"
                      onClick={() => setConfirmWipeOpen(false)}
                      className="rounded-lg border border-slate-600 px-2.5 py-1 text-[11px] text-slate-300 hover:bg-slate-800"
                    >
                      إلغاء
                    </button>
                    <button
                      type="button"
                      data-testid="app-lock-confirm-wipe-btn"
                      onClick={async () => {
                        setBusy(true);
                        try {
                          await onEmergencyWipe();
                        } finally {
                          setBusy(false);
                        }
                      }}
                      className="inline-flex items-center gap-1 rounded-lg bg-rose-600 hover:bg-rose-700 px-2.5 py-1 text-[11px] font-bold text-white"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                      تأكيد مسح البيانات المحلية
                    </button>
                  </div>
                </div>
              )}
            </div>
          )}
        </div>
      </div>
    );
  }

  const handleManageSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (busy) return;
    setError(null);
    setSuccessMsg(null);

    if (!isLockEnabled || manageAction === 'change') {
      if (passcode.trim().length < MIN_PASSCODE_LENGTH) {
        setError(`يجب أن يتكون رمز الحماية من ${MIN_PASSCODE_LENGTH} أحرف أو أرقام على الأقل.`);
        return;
      }
      if (passcode !== confirmPasscode) {
        setError('رمز الحماية وتأكيده غير متطابقين.');
        return;
      }
    }

    setBusy(true);
    try {
      const res = !isLockEnabled
        ? await onEnableLock(passcode)
        : manageAction === 'change'
        ? await onChangePasscode(currentPasscode, passcode)
        : await onDisableLock(currentPasscode);

      if (!res.ok) {
        setError(res.error || 'تعذر تنفيذ العملية.');
        return;
      }

      setSuccessMsg(
        !isLockEnabled
          ? 'تم تفعيل القفل وتشفير البيانات المحلية بنجاح.'
          : manageAction === 'change'
          ? 'تم تحديث رمز الحماية وإعادة تشفير البيانات بنجاح.'
          : 'تم إلغاء قفل البرنامج واستعادة التخزين العادي.'
      );
      setPasscode('');
      setCurrentPasscode('');
      setConfirmPasscode('');
      window.setTimeout(() => {
        onClose();
      }, 900);
    } finally {
      setBusy(false);
    }
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="app-lock-manage-title"
      data-testid="app-lock-manage-modal"
      className="fixed inset-0 z-[70] flex items-center justify-center bg-slate-900/60 backdrop-blur-xs p-4"
    >
      <div className="w-full max-w-md rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 shadow-2xl overflow-hidden">
        <div className="flex items-center justify-between px-5 py-3.5 border-b border-slate-200 dark:border-slate-800">
          <div className="flex items-center gap-2">
            <ShieldCheck className="w-4.5 h-4.5 text-emerald-600 dark:text-emerald-400" />
            <h2
              id="app-lock-manage-title"
              className="text-sm font-bold text-slate-900 dark:text-slate-100"
            >
              حماية وتشفير بيانات البرنامج
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="إغلاق نافذة الحماية"
            className="p-1.5 rounded-lg text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <form onSubmit={handleManageSubmit} className="p-5 space-y-4">
          <div
            className={`rounded-xl border p-3 text-xs leading-relaxed ${
              isLockEnabled
                ? 'border-emerald-200 dark:border-emerald-800 bg-emerald-50/70 dark:bg-emerald-950/30 text-emerald-900 dark:text-emerald-200'
                : 'border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800/60 text-slate-700 dark:text-slate-300'
            }`}
          >
            {isLockEnabled
              ? 'التشفير المحلي (AES-256-GCM) مفعّل حالياً. لا يتم تخزين البلاغات بصيغة نصية مكشوفة في المتصفح وتُطلب كلمة المرور عند فتح البرنامج.'
              : 'عند تفعيل رمز الحماية، يتم تشفير جميع البلاغات المخزنة محلياً بخوارزمية AES-256-GCM ولا يمكن لأي شخص الاطلاع عليها بدون إدخال الرمز.'}
          </div>

          {isLockEnabled && (
            <div className="grid grid-cols-2 gap-2">
              <button
                type="button"
                onClick={() => {
                  setManageAction('change');
                  setError(null);
                }}
                className={`rounded-lg border px-3 py-2 text-xs font-semibold transition-colors ${
                  manageAction === 'change'
                    ? 'border-[#1E3A5F] bg-[#1E3A5F] text-white'
                    : 'border-slate-300 dark:border-slate-600 text-slate-700 dark:text-slate-200'
                }`}
              >
                تغيير رمز الحماية
              </button>
              <button
                type="button"
                onClick={() => {
                  setManageAction('disable');
                  setError(null);
                }}
                className={`rounded-lg border px-3 py-2 text-xs font-semibold transition-colors ${
                  manageAction === 'disable'
                    ? 'border-rose-600 bg-rose-600 text-white'
                    : 'border-slate-300 dark:border-slate-600 text-slate-700 dark:text-slate-200'
                }`}
              >
                إلغاء القفل
              </button>
            </div>
          )}

          {isLockEnabled && (
            <div>
              <label
                htmlFor="app-lock-current-input"
                className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1"
              >
                رمز الحماية الحالي
              </label>
              <input
                id="app-lock-current-input"
                data-testid="app-lock-current-input"
                type="password"
                autoComplete="current-password"
                value={currentPasscode}
                onChange={(e) => setCurrentPasscode(e.target.value)}
                className="w-full rounded-lg border border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-800 px-3 py-2 text-xs text-slate-900 dark:text-slate-100"
              />
            </div>
          )}

          {(!isLockEnabled || manageAction === 'change') && (
            <>
              <div>
                <label
                  htmlFor="app-lock-new-input"
                  className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1"
                >
                  {isLockEnabled ? 'رمز الحماية الجديد' : 'تعيين رمز الحماية (4 أحرف/أرقام فأكثر)'}
                </label>
                <input
                  id="app-lock-new-input"
                  data-testid="app-lock-new-input"
                  type="password"
                  autoComplete="new-password"
                  value={passcode}
                  onChange={(e) => setPasscode(e.target.value)}
                  className="w-full rounded-lg border border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-800 px-3 py-2 text-xs text-slate-900 dark:text-slate-100"
                />
              </div>
              <div>
                <label
                  htmlFor="app-lock-confirm-input"
                  className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1"
                >
                  تأكيد رمز الحماية
                </label>
                <input
                  id="app-lock-confirm-input"
                  data-testid="app-lock-confirm-input"
                  type="password"
                  autoComplete="new-password"
                  value={confirmPasscode}
                  onChange={(e) => setConfirmPasscode(e.target.value)}
                  className="w-full rounded-lg border border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-800 px-3 py-2 text-xs text-slate-900 dark:text-slate-100"
                />
              </div>
            </>
          )}

          {error && (
            <div
              role="alert"
              data-testid="app-lock-manage-error"
              className="rounded-lg border border-rose-200 dark:border-rose-800 bg-rose-50 dark:bg-rose-950/40 px-3 py-2 text-xs text-rose-700 dark:text-rose-200"
            >
              {error}
            </div>
          )}

          {successMsg && (
            <div
              role="status"
              data-testid="app-lock-manage-success"
              className="rounded-lg border border-emerald-200 dark:border-emerald-800 bg-emerald-50 dark:bg-emerald-950/40 px-3 py-2 text-xs text-emerald-700 dark:text-emerald-200"
            >
              {successMsg}
            </div>
          )}

          <div className="flex items-center justify-end gap-2 pt-2 border-t border-slate-200 dark:border-slate-800">
            <button
              type="button"
              onClick={onClose}
              className="rounded-lg border border-slate-300 dark:border-slate-600 px-3.5 py-2 text-xs font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800"
            >
              إلغاء
            </button>
            <button
              type="submit"
              data-testid="app-lock-save-btn"
              disabled={busy}
              className={`inline-flex items-center gap-1.5 rounded-lg px-4 py-2 text-xs font-bold text-white disabled:opacity-50 ${
                manageAction === 'disable' && isLockEnabled
                  ? 'bg-rose-600 hover:bg-rose-700'
                  : 'bg-[#1E3A5F] hover:bg-[#162D4A]'
              }`}
            >
              <KeyRound className="w-3.5 h-3.5" />
              <span>
                {busy
                  ? 'جاري الحفظ...'
                  : !isLockEnabled
                  ? 'تفعيل التشفير والقفل'
                  : manageAction === 'change'
                  ? 'تحديث الرمز'
                  : 'إلغاء التشفير والقفل'}
              </span>
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};
