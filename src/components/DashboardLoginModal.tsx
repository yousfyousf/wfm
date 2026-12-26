import React, { useEffect, useState } from 'react';
import {
  AlertTriangle,
  ArrowRight,
  CheckCircle2,
  KeyRound,
  Lock,
  LogOut,
  Mail,
  RefreshCw,
  RotateCw,
  ShieldCheck,
  X,
} from 'lucide-react';
import {
  OWNER_EMAIL,
  requestDashboardOtpCode,
  sanitizeOtpDigits,
  verifyDashboardOtpCode,
  loadDashboardPermissions,
  logoutDashboardServerSession,
  completeStaffDashboardPasswordSetup,
  loginDashboardWithPassword,
  setOwnerDashboardPassword,
  type DashboardSessionStayDays,
} from '../utils/dashboardAuth';
import { useLanguage } from '../utils/i18n';
import { toUserFacingError } from '../utils/userFacingError';

type LoginMode = 'password' | 'staff-code' | 'owner-otp' | 'owner-set-password';

interface DashboardLoginModalProps {
  isOpen: boolean;
  isAlreadyAuthenticated: boolean;
  authenticatedEmail?: string | null;
  sessionExpiresAt?: string | null;
  onClose: () => void;
  onOpenDashboard: () => void;
  onLogout?: () => Promise<void> | void;
}

export const DashboardLoginModal: React.FC<DashboardLoginModalProps> = ({
  isOpen,
  isAlreadyAuthenticated,
  authenticatedEmail,
  sessionExpiresAt,
  onClose,
  onOpenDashboard,
  onLogout,
}) => {
  const { language, isRtl } = useLanguage();
  const isEn = language === 'en';
  const [mode, setMode] = useState<LoginMode>('password');
  const [ownerOtpStep, setOwnerOtpStep] = useState<'request' | 'verify'>('request');
  const [emailInput, setEmailInput] = useState('');
  const [codeInput, setCodeInput] = useState('');
  const [otpInput, setOtpInput] = useState('');
  const [passwordInput, setPasswordInput] = useState('');
  const [sessionStayDays, setSessionStayDays] = useState<DashboardSessionStayDays>(0);
  const [busy, setBusy] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [infoMsg, setInfoMsg] = useState<string | null>(null);
  const [resendCooldownSec, setResendCooldownSec] = useState(0);
  const cleanEmail = emailInput.trim().toLowerCase();

  useEffect(() => {
    if (!isOpen) return;
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [isOpen, onClose]);

  useEffect(() => {
    if (resendCooldownSec <= 0) return;
    const timer = window.setTimeout(() => setResendCooldownSec((value) => Math.max(0, value - 1)), 1000);
    return () => window.clearTimeout(timer);
  }, [resendCooldownSec]);

  if (!isOpen) return null;

  const failStaffPermissionCheck = async (token: string | null | undefined) => {
    const access = token ? await loadDashboardPermissions(token) : null;
    if (access?.ok && (access.isOwner || access.permissions.length > 0)) return false;
    await logoutDashboardServerSession(token);
    setErrorMsg(isEn
      ? 'This account has no assigned Dashboard permissions.'
      : 'لا توجد صلاحيات Dashboard معيّنة لهذا الحساب.');
    return true;
  };

  const handlePasswordLogin = async (event: React.FormEvent) => {
    event.preventDefault();
    if (busy) return;
    setBusy(true);
    setErrorMsg(null);
    setInfoMsg(null);
    try {
      const result = await loginDashboardWithPassword({
        email: cleanEmail,
        password: passwordInput,
        stayDays: sessionStayDays,
      });
      if (!result.ok) {
        setErrorMsg(toUserFacingError(result.error, isEn ? 'Wrong email or password.' : 'البريد الإلكتروني أو كلمة المرور غير صحيحة.', isEn));
        return;
      }
      setPasswordInput('');
      if (!result.isOwner && await failStaffPermissionCheck(result.token)) return;
      onClose();
      onOpenDashboard();
    } finally {
      setBusy(false);
    }
  };

  const handleStaffCodeSetup = async (event: React.FormEvent) => {
    event.preventDefault();
    if (busy) return;
    setBusy(true);
    setErrorMsg(null);
    setInfoMsg(null);
    try {
      const result = await completeStaffDashboardPasswordSetup({
        email: cleanEmail,
        password: passwordInput,
        code: codeInput.trim(),
        stayDays: sessionStayDays,
      });
      if (!result.ok || !result.token || result.isOwner) {
        setErrorMsg(toUserFacingError(result.error, isEn
          ? 'The owner-issued code is invalid, expired, or already used.'
          : 'رمز المالك غير صحيح أو منتهي الصلاحية أو سبق استخدامه.', isEn));
        return;
      }
      if (await failStaffPermissionCheck(result.token)) return;
      setCodeInput('');
      setPasswordInput('');
      onClose();
      onOpenDashboard();
    } finally {
      setBusy(false);
    }
  };

  const handleRequestOwnerOtp = async (event: React.FormEvent) => {
    event.preventDefault();
    if (busy) return;
    setErrorMsg(null);
    setInfoMsg(null);
    if (cleanEmail !== OWNER_EMAIL) {
      setErrorMsg(isEn ? 'Owner OTP is available only for the owner account.' : 'رمز OTP متاح لحساب المالك فقط.');
      return;
    }
    setBusy(true);
    try {
      const result = await requestDashboardOtpCode(cleanEmail, isEn, 'password-recovery');
      if (!result.ok) {
        setErrorMsg(toUserFacingError(result.error, isEn ? 'Could not send the owner verification code.' : 'تعذر إرسال رمز تحقق المالك.', isEn));
        return;
      }
      setInfoMsg(toUserFacingError(result.message, isEn
        ? 'A one-time code was requested for the owner device setup or password recovery.'
        : 'طُلب رمز لمرة واحدة لإعداد جهاز المالك أو استعادة كلمة مروره.', isEn));
      setOwnerOtpStep('verify');
      setResendCooldownSec(45);
    } finally {
      setBusy(false);
    }
  };

  const handleVerifyOwnerOtp = async (event: React.FormEvent) => {
    event.preventDefault();
    if (busy) return;
    setBusy(true);
    setErrorMsg(null);
    setInfoMsg(null);
    try {
      const result = await verifyDashboardOtpCode({
        email: cleanEmail,
        code: otpInput,
        stayDays: sessionStayDays,
        isEn,
      });
      if (!result.ok || !result.isOwner || !result.token) {
        setErrorMsg(toUserFacingError(result.error, isEn ? 'The owner verification code is invalid or expired.' : 'رمز تحقق المالك غير صحيح أو انتهت صلاحيته.', isEn));
        return;
      }
      setOtpInput('');
      setPasswordInput('');
      setMode('owner-set-password');
      setInfoMsg(isEn
        ? 'Verification succeeded. Set this device’s owner password; future sign-ins use the password.'
        : 'تم التحقق. عيّن كلمة مرور المالك لهذا الجهاز؛ سيكون الدخول التالي بكلمة المرور.');
    } finally {
      setBusy(false);
    }
  };

  const handleSetOwnerPassword = async (event: React.FormEvent) => {
    event.preventDefault();
    if (busy) return;
    setBusy(true);
    setErrorMsg(null);
    try {
      const result = await setOwnerDashboardPassword(passwordInput);
      if (!result.ok) {
        setErrorMsg(toUserFacingError(result.error, isEn ? 'Could not save the owner password.' : 'تعذر حفظ كلمة مرور المالك.', isEn));
        return;
      }
      setPasswordInput('');
      onClose();
      onOpenDashboard();
    } finally {
      setBusy(false);
    }
  };

  const changeMode = (next: LoginMode) => {
    setMode(next);
    setErrorMsg(null);
    setInfoMsg(null);
    setCodeInput('');
    setOtpInput('');
    if (next === 'owner-otp') setOwnerOtpStep('request');
  };

  const formClass = 'space-y-3.5';
  const inputClass = 'w-full min-h-[42px] rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-3.5 py-2 text-sm text-left text-slate-900 dark:text-white focus:border-emerald-500 focus:outline-none';
  const primaryClass = 'w-full min-h-[44px] inline-flex items-center justify-center gap-2 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white font-bold px-4 py-2 text-xs sm:text-sm disabled:opacity-50 cursor-pointer';
  const linkClass = 'w-full text-start text-[11px] font-semibold text-emerald-700 dark:text-emerald-400 hover:underline cursor-pointer';

  return (
    <div
      className="fixed inset-0 z-[80] flex items-center justify-center bg-slate-950/60 backdrop-blur-xs p-0 sm:p-4 overflow-y-auto overscroll-contain"
      dir={isRtl ? 'rtl' : 'ltr'}
      role="dialog"
      aria-modal="true"
      aria-labelledby="dashboard-login-modal-title"
      data-testid="dashboard-direct-login-modal"
      onClick={(event) => { if (event.target === event.currentTarget) onClose(); }}
    >
      <div className="w-full sm:max-w-md min-h-dvh sm:min-h-0 max-h-dvh sm:max-h-[calc(100dvh-2rem)] rounded-none sm:rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 shadow-2xl overflow-y-auto sm:overflow-hidden overscroll-contain my-auto">
        <div className="flex items-center justify-between px-5 py-4 border-b border-slate-200 dark:border-slate-800 bg-slate-50/80 dark:bg-slate-900/90">
          <div className="flex items-center gap-2.5 min-w-0">
            <span className="inline-flex items-center justify-center w-9 h-9 rounded-xl bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 shrink-0"><ShieldCheck className="w-5 h-5" aria-hidden="true" /></span>
            <div className="min-w-0">
              <h2 id="dashboard-login-modal-title" className="text-sm sm:text-base font-bold text-slate-900 dark:text-white truncate">{isEn ? 'Dashboard Login' : 'تسجيل الدخول للداشبورد'}</h2>
              <p className="text-[11px] text-slate-500 dark:text-slate-400 truncate">{isEn ? 'Owner and assigned staff' : 'للمالك والموظفين المعيّنين'}</p>
            </div>
          </div>
          <button type="button" onClick={onClose} aria-label={isEn ? 'Close modal' : 'إغلاق النافذة'} data-testid="dashboard-login-modal-close" className="p-1.5 rounded-lg text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"><X className="w-4 h-4" /></button>
        </div>

        <div className="p-3 sm:p-5 space-y-4">
          <div data-testid="dashboard-role-separation-notice" className="rounded-xl border border-sky-200 dark:border-sky-900/60 bg-sky-50/80 dark:bg-sky-950/30 px-3.5 py-2.5 text-[11px] text-sky-900 dark:text-sky-200 leading-relaxed flex items-start gap-2">
            <Lock className="w-4 h-4 text-sky-600 dark:text-sky-400 shrink-0 mt-0.5" />
            <span>{isEn
              ? 'Routine Dashboard sign-in uses email and password. Staff setup or password recovery requires a one-time code issued manually by the owner; email OTP is reserved for owner device setup/recovery.'
              : 'الدخول المعتاد للداشبورد بالبريد وكلمة المرور. إعداد حساب الموظف أو استعادة كلمة مروره برمز لمرة واحدة يصدره المالك يدويًا؛ وOTP بالبريد مخصص لإعداد جهاز المالك أو استعادته.'}</span>
          </div>

          {isAlreadyAuthenticated ? (
            <div className="space-y-4" data-testid="dashboard-already-authenticated-panel">
              <div className="rounded-xl border border-emerald-300 dark:border-emerald-800/70 bg-emerald-50/80 dark:bg-emerald-950/30 p-4 space-y-1.5">
                <div className="flex items-center gap-2 text-xs font-bold text-emerald-800 dark:text-emerald-300"><CheckCircle2 className="w-4 h-4 shrink-0" /><span>{isEn ? 'Verified Dashboard Session Active' : 'جلسة الداشبورد موثقة ونشطة حالياً'}</span></div>
                <p className="text-xs text-emerald-900 dark:text-emerald-200 font-mono" dir="ltr">{authenticatedEmail || OWNER_EMAIL}</p>
                {sessionExpiresAt && !sessionExpiresAt.startsWith('2099-') && <p className="text-[11px] text-emerald-700 dark:text-emerald-400">{isEn ? 'Valid until: ' : 'صالحة حتى: '}{new Date(sessionExpiresAt).toLocaleDateString(isEn ? 'en-US' : 'ar-SA-u-ca-gregory')}</p>}
              </div>
              <div className="flex flex-col sm:flex-row gap-2">
                <button type="button" data-testid="dashboard-modal-enter-btn" onClick={() => { onClose(); onOpenDashboard(); }} className="flex-1 min-h-[44px] inline-flex items-center justify-center gap-2 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white font-bold px-4 py-2 text-xs"><ShieldCheck className="w-4 h-4" /><span>{isEn ? 'Open Dashboard' : 'فتح الداشبورد'}</span></button>
                {onLogout && <button type="button" data-testid="dashboard-modal-logout-btn" onClick={() => void onLogout()} className="min-h-[44px] inline-flex items-center justify-center gap-1.5 rounded-xl border border-rose-300 dark:border-rose-700 bg-rose-50 dark:bg-rose-950/40 px-3.5 py-2 text-xs font-semibold text-rose-700 dark:text-rose-300"><LogOut className="w-4 h-4" /><span>{isEn ? 'Sign Out' : 'تسجيل الخروج'}</span></button>}
              </div>
            </div>
          ) : (
            <>
              {(errorMsg || infoMsg) && <div role={errorMsg ? 'alert' : 'status'} data-testid={errorMsg ? 'direct-login-error-alert' : 'direct-login-info-status'} className={`flex items-start gap-2 rounded-xl border px-3 py-2.5 text-xs leading-relaxed ${errorMsg ? 'border-rose-400/40 bg-rose-500/10 text-rose-700 dark:text-rose-300' : 'border-emerald-400/40 bg-emerald-500/10 text-emerald-800 dark:text-emerald-300'}`}>
                {errorMsg ? <AlertTriangle className="w-4 h-4 shrink-0 text-rose-500 mt-0.5" /> : <CheckCircle2 className="w-4 h-4 shrink-0 text-emerald-500 mt-0.5" />}
                <span>{errorMsg || infoMsg}</span>
              </div>}

              {mode === 'password' && <form onSubmit={handlePasswordLogin} className={formClass} data-testid="direct-login-password-form">
                <label className="grid gap-1 text-xs font-semibold text-slate-700 dark:text-slate-300"><span>{isEn ? 'Dashboard account email' : 'البريد الإلكتروني لحساب Dashboard'}</span><input type="email" required dir="ltr" autoComplete="username" value={emailInput} onChange={(event) => setEmailInput(event.target.value)} placeholder={isEn ? 'name@example.com' : 'البريد الإلكتروني'} className={inputClass} /></label>
                <label className="grid gap-1 text-xs font-semibold text-slate-700 dark:text-slate-300"><span>{isEn ? 'Password' : 'كلمة المرور'}</span><input type="password" required minLength={1} maxLength={128} dir="ltr" autoComplete="current-password" value={passwordInput} onChange={(event) => setPasswordInput(event.target.value)} placeholder={isEn ? 'Dashboard password' : 'كلمة مرور الداشبورد'} className={inputClass} /></label>
                <label className="grid gap-1 text-[11px] font-bold text-slate-600 dark:text-slate-300"><span>{isEn ? 'Keep session active for' : 'مدة بقاء الجلسة مفتوحة'}</span><select value={sessionStayDays} onChange={(event) => setSessionStayDays(Number(event.target.value) as DashboardSessionStayDays)} className={inputClass}><option value={0}>{isEn ? 'Until sign out' : 'حتى تسجيل الخروج'}</option><option value={30}>{isEn ? '30 days' : '30 يومًا'}</option><option value={7}>{isEn ? '7 days' : '7 أيام'}</option><option value={4}>{isEn ? '4 days' : '4 أيام'}</option></select></label>
                <button type="submit" disabled={busy} data-testid="direct-dashboard-password-btn" className={primaryClass}>{busy ? <RefreshCw className="w-4 h-4 animate-spin" /> : <ShieldCheck className="w-4 h-4" />}{isEn ? 'Sign in with password' : 'الدخول بكلمة المرور'}</button>
                {cleanEmail && cleanEmail !== OWNER_EMAIL && <button type="button" data-testid="dashboard-password-recovery-btn" onClick={() => { changeMode('staff-code'); setInfoMsg(isEn ? 'Enter the one-time setup/recovery code the owner gave you.' : 'أدخل رمز الإعداد أو الاستعادة لمرة واحدة الذي أعطاه لك المالك.'); }} className={linkClass}>{isEn ? 'Set up or reset password with owner-issued code' : 'إعداد كلمة المرور أو استعادتها برمز يصدره المالك'}</button>}
                {cleanEmail === OWNER_EMAIL && <button type="button" data-testid="dashboard-owner-otp-setup-btn" onClick={() => changeMode('owner-otp')} className={linkClass}>{isEn ? 'Set up this device or recover owner password with email OTP' : 'إعداد جهاز المالك أو استعادة كلمة مروره برمز OTP بالبريد'}</button>}
              </form>}

              {mode === 'staff-code' && <form onSubmit={handleStaffCodeSetup} className={formClass} data-testid="dashboard-staff-code-form">
                <label className="grid gap-1 text-xs font-semibold text-slate-700 dark:text-slate-300"><span>{isEn ? 'Dashboard account email' : 'البريد الإلكتروني لحساب Dashboard'}</span><input type="email" required dir="ltr" autoComplete="username" value={emailInput} onChange={(event) => setEmailInput(event.target.value)} className={inputClass} /></label>
                <label className="grid gap-1 text-xs font-semibold text-slate-700 dark:text-slate-300"><span>{isEn ? 'One-time code from the owner' : 'الرمز الذي أصدره المالك لمرة واحدة'}</span><input type="text" required autoComplete="one-time-code" dir="ltr" value={codeInput} onChange={(event) => setCodeInput(event.target.value.trim())} className={inputClass} /></label>
                <p className="text-[11px] text-amber-700 dark:text-amber-300">{isEn ? 'The code is used once and expires after 10 minutes. Your assigned role and permissions do not change.' : 'الكود يتم استخدامه لمرة واحدة وينتهي بعد 10 دقائق. لا يتغير دورك أو صلاحياتك.'}</p>
                <label className="grid gap-1 text-xs font-semibold text-slate-700 dark:text-slate-300"><span>{isEn ? 'New password (at least 12 characters)' : 'كلمة المرور الجديدة (12 حرفًا على الأقل)'}</span><input type="password" required minLength={12} maxLength={128} dir="ltr" autoComplete="new-password" value={passwordInput} onChange={(event) => setPasswordInput(event.target.value)} className={inputClass} /></label>
                <button type="submit" disabled={busy || cleanEmail === OWNER_EMAIL} data-testid="dashboard-staff-set-password-btn" className={primaryClass}>{busy ? <RefreshCw className="w-4 h-4 animate-spin" /> : <KeyRound className="w-4 h-4" />}{isEn ? 'Set password and sign in' : 'تعيين كلمة المرور والدخول'}</button>
                <button type="button" onClick={() => { changeMode('password'); setPasswordInput(''); }} className={linkClass}>{isEn ? 'Back to password sign-in' : 'العودة إلى الدخول بكلمة المرور'}</button>
              </form>}

              {mode === 'owner-otp' && <>
                {ownerOtpStep === 'request' ? <form onSubmit={handleRequestOwnerOtp} className={formClass} data-testid="direct-login-owner-otp-request-form">
                  <p className="text-xs text-slate-600 dark:text-slate-300">{isEn ? 'Owner-only one-time email code for first setup on this device or owner password recovery. Routine sign-in remains password-only.' : 'رمز بريد لمرة واحدة للمالك فقط عند إعداد هذا الجهاز أول مرة أو استعادة كلمة مروره. يظل الدخول المعتاد بكلمة المرور وحدها.'}</p>
                  <label className="grid gap-1 text-xs font-semibold"><span>{isEn ? 'Owner email' : 'بريد المالك'}</span><input type="email" required readOnly value={OWNER_EMAIL} dir="ltr" className={inputClass} /></label>
                  <button type="submit" disabled={busy} data-testid="direct-dashboard-send-otp-btn" className={primaryClass}>{busy ? <RefreshCw className="w-4 h-4 animate-spin" /> : <Mail className="w-4 h-4" />}{isEn ? 'Send owner verification code' : 'إرسال رمز تحقق المالك'}</button>
                  <button type="button" onClick={() => changeMode('password')} className={linkClass}>{isEn ? 'Back to password sign-in' : 'العودة إلى الدخول بكلمة المرور'}</button>
                </form> : <form onSubmit={handleVerifyOwnerOtp} className={formClass} data-testid="direct-login-otp-form">
                  <p className="text-xs text-slate-600 dark:text-slate-300" dir="ltr">{OWNER_EMAIL}</p>
                  <label className="grid gap-1 text-xs font-semibold"><span>{isEn ? '6-digit owner verification code' : 'رمز تحقق المالك المكوّن من 6 أرقام'}</span><input type="text" required inputMode="numeric" pattern="[0-9]*" autoComplete="one-time-code" maxLength={6} dir="ltr" value={otpInput} onChange={(event) => setOtpInput(sanitizeOtpDigits(event.target.value))} className={`${inputClass} text-center font-mono tracking-[0.3em]`} /></label>
                  <label className="grid gap-1 text-[11px] font-bold text-slate-600 dark:text-slate-300"><span>{isEn ? 'Keep session active for' : 'مدة بقاء الجلسة مفتوحة'}</span><select value={sessionStayDays} onChange={(event) => setSessionStayDays(Number(event.target.value) as DashboardSessionStayDays)} className={inputClass}><option value={0}>{isEn ? 'Until sign out' : 'حتى تسجيل الخروج'}</option><option value={30}>{isEn ? '30 days' : '30 يومًا'}</option><option value={7}>{isEn ? '7 days' : '7 أيام'}</option><option value={4}>{isEn ? '4 days' : '4 أيام'}</option></select></label>
                  <div className="flex flex-col sm:flex-row gap-2"><button type="submit" disabled={busy} data-testid="direct-dashboard-verify-otp-btn" className={`${primaryClass} flex-1`}>{busy ? <RefreshCw className="w-4 h-4 animate-spin" /> : <CheckCircle2 className="w-4 h-4" />}{isEn ? 'Verify owner code' : 'التحقق من رمز المالك'}</button><button type="button" disabled={busy || resendCooldownSec > 0} onClick={(event) => void handleRequestOwnerOtp(event)} className="min-h-[42px] inline-flex items-center justify-center gap-1.5 rounded-xl border border-slate-300 dark:border-slate-700 px-3 py-2 text-xs font-semibold disabled:opacity-50"><RotateCw className="w-3.5 h-3.5" />{resendCooldownSec > 0 ? `${resendCooldownSec}s` : isEn ? 'Resend' : 'إعادة الإرسال'}</button></div>
                  <button type="button" onClick={() => changeMode('password')} className={linkClass}>{isEn ? 'Back to password sign-in' : 'العودة إلى الدخول بكلمة المرور'}</button>
                </form>}
              </>}

              {mode === 'owner-set-password' && <form onSubmit={handleSetOwnerPassword} className={formClass} data-testid="dashboard-owner-set-password-form">
                <p className="text-xs text-slate-600 dark:text-slate-300">{isEn ? 'Set a password for this owner device. Future routine sign-ins use the password, not OTP.' : 'عيّن كلمة مرور لهذا الجهاز الخاص بالمالك. سيكون الدخول المعتاد لاحقًا بكلمة المرور لا برمز OTP.'}</p>
                <label className="grid gap-1 text-xs font-semibold"><span>{isEn ? 'Owner password' : 'كلمة مرور المالك'}</span><input type="password" required minLength={6} maxLength={128} dir="ltr" autoComplete="new-password" value={passwordInput} onChange={(event) => setPasswordInput(event.target.value)} className={inputClass} /></label>
                <button type="submit" disabled={busy} data-testid="dashboard-owner-save-password-btn" className={primaryClass}>{busy ? <RefreshCw className="w-4 h-4 animate-spin" /> : <KeyRound className="w-4 h-4" />}{isEn ? 'Save password and open Dashboard' : 'حفظ كلمة المرور وفتح الداشبورد'}</button>
              </form>}

              <div className="pt-3 border-t border-slate-200 dark:border-slate-800 flex items-center justify-between gap-2"><span className="text-[11px] text-slate-500 dark:text-slate-400">{isEn ? 'Server-verified session' : 'مصادقة محمية من الخادم'}</span><button type="button" data-testid="dashboard-modal-open-full-guard-btn" onClick={() => { onClose(); onOpenDashboard(); }} className="text-[11px] font-bold text-[#1E3A5F] dark:text-sky-300 hover:underline">{isEn ? 'Open Full Dashboard Gate →' : 'فتح واجهة الداشبورد الكاملة ←'}</button></div>
            </>
          )}
        </div>
      </div>
    </div>
  );
};
