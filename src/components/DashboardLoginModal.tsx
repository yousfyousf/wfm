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
  UserPlus,
  X,
} from 'lucide-react';
import {
  OWNER_EMAIL,
  checkDashboardAccessRequestStatus,
  requestDashboardOtpCode,
  sanitizeOtpDigits,
  submitDashboardAccessRequest,
  verifyDashboardOtpCode,
  loadOwnerCredential,
  loginDashboardWithPassword,
  setOwnerDashboardPassword,
  type DashboardSessionStayDays,
} from '../utils/dashboardAuth';
import { useLanguage } from '../utils/i18n';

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

  const [loginMode, setLoginMode] = useState<'password' | 'otp' | 'request'>(() => (loadOwnerCredential() ? 'password' : 'otp'));
  const [step, setStep] = useState<'email' | 'otp' | 'set-password'>('email');
  const [emailInput, setEmailInput] = useState('');
  const [otpCode, setOtpCode] = useState('');
  const [passwordInput, setPasswordInput] = useState('');
  const [sessionStayDays, setSessionStayDays] = useState<DashboardSessionStayDays>(0);
  const [busy, setBusy] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [infoMsg, setInfoMsg] = useState<string | null>(null);
  const [resendCooldownSec, setResendCooldownSec] = useState(0);

  const [reqName, setReqName] = useState('');
  const [reqPhone, setReqPhone] = useState('');
  const [reqBusy, setReqBusy] = useState(false);
  const [reqStatusInfo, setReqStatusInfo] = useState<{
    status: string;
    message: string;
  } | null>(null);

  useEffect(() => {
    if (!isOpen) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        onClose();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [isOpen, onClose]);

  useEffect(() => {
    if (resendCooldownSec <= 0) return;
    const timer = window.setTimeout(() => {
      setResendCooldownSec((prev) => Math.max(0, prev - 1));
    }, 1000);
    return () => window.clearTimeout(timer);
  }, [resendCooldownSec]);

  if (!isOpen) return null;

  const handleRequestOtp = async (e: React.FormEvent) => {
    e.preventDefault();
    if (busy) return;
    setBusy(true);
    setErrorMsg(null);
    setInfoMsg(null);
    try {
      const res = await requestDashboardOtpCode(emailInput, isEn);
      if (!res.ok) {
        setErrorMsg(res.error || (isEn ? 'Could not send verification code.' : 'تعذر إرسال كود التحقق.'));
        return;
      }
      setInfoMsg(
        res.message ||
          (isEn
            ? 'Verification code sent to your email.'
            : 'تم إرسال كود التحقق إلى بريدك الإلكتروني.')
      );
      setStep('otp');
      setResendCooldownSec(45);
    } finally {
      setBusy(false);
    }
  };

  const handleVerifyOtp = async (e: React.FormEvent) => {
    e.preventDefault();
    if (busy) return;
    setBusy(true);
    setErrorMsg(null);
    setInfoMsg(null);
    try {
      const res = await verifyDashboardOtpCode({
        email: emailInput,
        code: otpCode,
        stayDays: sessionStayDays,
        isEn,
      });
      if (!res.ok) {
        setInfoMsg(null);
        setErrorMsg(
          res.error ||
            (isEn ? 'Verification code is invalid or expired.' : 'كود التحقق غير صحيح أو انتهت صلاحيته.')
        );
        return;
      }
      setOtpCode('');
      if (res.isOwner && !loadOwnerCredential()) {
        setStep('set-password');
        setInfoMsg(isEn ? 'Set a dashboard password for next logins (OTP only first time).' : 'عيّن كلمة سر للداشبورد للدخول بعد كده من غير OTP.');
        return;
      }
      setInfoMsg(null);
      onClose();
      onOpenDashboard();
    } finally {
      setBusy(false);
    }
  };

  const handlePasswordLogin = async (e: React.FormEvent) => {
    e.preventDefault(); if (busy) return; setBusy(true); setErrorMsg(null);
    try {
      const res = await loginDashboardWithPassword({ email: emailInput || OWNER_EMAIL, password: passwordInput, stayDays: sessionStayDays });
      if (!res.ok) { setErrorMsg(res.error || (isEn ? 'Wrong email or password.' : 'البريد أو كلمة السر غير صحيحة.')); return; }
      setPasswordInput(''); onClose(); onOpenDashboard();
    } finally { setBusy(false); }
  };
  const handleSetPassword = async (e: React.FormEvent) => {
    e.preventDefault(); if (busy) return; setBusy(true); setErrorMsg(null);
    try {
      const res = await setOwnerDashboardPassword(passwordInput);
      if (!res.ok) { setErrorMsg(res.error || (isEn ? 'Could not set password.' : 'تعذر تعيين كلمة السر.')); return; }
      setPasswordInput(''); onClose(); onOpenDashboard();
    } finally { setBusy(false); }
  };
  const handleSubmitJoinRequest = async (e: React.FormEvent) => {
    e.preventDefault();
    if (reqBusy) return;
    setReqBusy(true);
    setErrorMsg(null);
    setReqStatusInfo(null);
    try {
      const res = await submitDashboardAccessRequest({
        name: reqName,
        phone: reqPhone,
        isEn,
      });
      if (!res.ok) {
        setErrorMsg(res.error || (isEn ? 'Could not submit request.' : 'تعذر إرسال طلب الدخول.'));
        return;
      }
      setReqStatusInfo({
        status: res.status || 'pending',
        message: res.message,
      });
    } finally {
      setReqBusy(false);
    }
  };

  const handleCheckRequestStatus = async () => {
    if (reqBusy) return;
    setReqBusy(true);
    setErrorMsg(null);
    try {
      const res = await checkDashboardAccessRequestStatus({
        phone: reqPhone,
        stayDays: sessionStayDays,
        isEn,
      });
      if (!res.ok) {
        setErrorMsg(res.error || (isEn ? 'Could not check status.' : 'تعذر فحص حالة الطلب.'));
        return;
      }
      if (res.status === 'approved' && res.token) {
        onClose();
        onOpenDashboard();
        return;
      }
      setReqStatusInfo({
        status: res.status || 'pending',
        message: res.message,
      });
    } finally {
      setReqBusy(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-[80] flex items-center justify-center bg-slate-950/60 backdrop-blur-xs p-3 sm:p-4 overflow-y-auto"
      dir={isRtl ? 'rtl' : 'ltr'}
      role="dialog"
      aria-modal="true"
      aria-labelledby="dashboard-login-modal-title"
      data-testid="dashboard-direct-login-modal"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="w-full max-w-md rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 shadow-2xl overflow-hidden my-auto">
        <div className="flex items-center justify-between px-5 py-4 border-b border-slate-200 dark:border-slate-800 bg-slate-50/80 dark:bg-slate-900/90">
          <div className="flex items-center gap-2.5 min-w-0">
            <span className="inline-flex items-center justify-center w-9 h-9 rounded-xl bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 shrink-0">
              <ShieldCheck className="w-5 h-5" aria-hidden="true" />
            </span>
            <div className="min-w-0">
              <h2
                id="dashboard-login-modal-title"
                className="text-sm sm:text-base font-bold text-slate-900 dark:text-white truncate"
              >
                {isEn ? 'Dashboard Login (Owner & Admin)' : 'تسجيل الدخول للداشبورد'}
              </h2>
              <p className="text-[11px] text-slate-500 dark:text-slate-400 truncate">
                {isEn
                  ? 'Direct Central Monitoring Access'
                  : 'وصول مباشر وآمن إلى لوحة التحكم المركزية'}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label={isEn ? 'Close modal' : 'إغلاق النافذة'}
            data-testid="dashboard-login-modal-close"
            className="p-1.5 rounded-lg text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-5 space-y-4">
          <div
            data-testid="dashboard-role-separation-notice"
            className="rounded-xl border border-sky-200 dark:border-sky-900/60 bg-sky-50/80 dark:bg-sky-950/30 px-3.5 py-2.5 text-[11px] text-sky-900 dark:text-sky-200 leading-relaxed flex items-start gap-2"
          >
            <Lock className="w-4 h-4 text-sky-600 dark:text-sky-400 shrink-0 mt-0.5" />
            <span>
              {isEn
                ? 'Role Isolation: Owner Dashboard access is completely separate from Operator Identity registration and personal Google Drive backup.'
                : 'فصل الصلاحيات: دخول المالك للداشبورد مستقل تماماً عن تسجيل بيانات المشغل الميداني ومزامنة Google Drive الشخصية.'}
            </span>
          </div>

          {isAlreadyAuthenticated ? (
            <div className="space-y-4" data-testid="dashboard-already-authenticated-panel">
              <div className="rounded-xl border border-emerald-300 dark:border-emerald-800/70 bg-emerald-50/80 dark:bg-emerald-950/30 p-4 space-y-1.5">
                <div className="flex items-center gap-2 text-xs font-bold text-emerald-800 dark:text-emerald-300">
                  <CheckCircle2 className="w-4 h-4 shrink-0" />
                  <span>
                    {isEn ? 'Verified Dashboard Session Active' : 'جلسة الداشبورد موثقة ونشطة حالياً'}
                  </span>
                </div>
                <p className="text-xs text-emerald-900 dark:text-emerald-200 font-mono" dir="ltr">
                  {authenticatedEmail || OWNER_EMAIL}
                </p>
                {sessionExpiresAt && !sessionExpiresAt.startsWith('2099-') && (
                  <p className="text-[11px] text-emerald-700 dark:text-emerald-400">
                    {isEn ? 'Valid until: ' : 'صالحة حتى: '}
                    {new Date(sessionExpiresAt).toLocaleDateString(isEn ? 'en-US' : 'ar-SA')}
                  </p>
                )}
              </div>

              <div className="flex flex-col sm:flex-row gap-2">
                <button
                  type="button"
                  data-testid="dashboard-modal-enter-btn"
                  onClick={() => {
                    onClose();
                    onOpenDashboard();
                  }}
                  className="flex-1 min-h-[44px] inline-flex items-center justify-center gap-2 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white font-bold px-4 py-2 text-xs shadow-sm transition-colors cursor-pointer"
                >
                  <ShieldCheck className="w-4 h-4" />
                  <span>{isEn ? 'Open Dashboard Now' : 'فتح الداشبورد الآن'}</span>
                </button>
                {onLogout && (
                  <button
                    type="button"
                    data-testid="dashboard-modal-logout-btn"
                    onClick={() => void onLogout()}
                    className="min-h-[44px] inline-flex items-center justify-center gap-1.5 rounded-xl border border-rose-300 dark:border-rose-700 bg-rose-50 dark:bg-rose-950/40 px-3.5 py-2 text-xs font-semibold text-rose-700 dark:text-rose-300 hover:bg-rose-100 dark:hover:bg-rose-900/50 transition-colors cursor-pointer"
                  >
                    <LogOut className="w-4 h-4" />
                    <span>{isEn ? 'Sign Out' : 'تسجيل الخروج'}</span>
                  </button>
                )}
              </div>
            </div>
          ) : (
            <>
              <div className="grid grid-cols-3 gap-2 p-1 rounded-xl bg-slate-100 dark:bg-slate-800/80 border border-slate-200 dark:border-slate-700">
                <button
                  type="button"
                  data-testid="direct-login-mode-password"
                  onClick={() => { setLoginMode('password'); setErrorMsg(null); }}
                  className={`min-h-[38px] rounded-lg px-2.5 py-1.5 text-xs font-bold transition-colors cursor-pointer ${loginMode === 'password' ? 'bg-[#1E3A5F] text-white shadow-2xs dark:bg-emerald-600' : 'text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white'}`}
                >
                  {isEn ? 'Email + Password' : 'الإيميل وكلمة السر'}
                </button>
                <button
                  type="button"
                  data-testid="direct-login-mode-otp"
                  onClick={() => {
                    setLoginMode('otp');
                    setErrorMsg(null);
                  }}
                  className={`min-h-[38px] rounded-lg px-2.5 py-1.5 text-xs font-bold transition-colors cursor-pointer ${
                    loginMode === 'otp'
                      ? 'bg-[#1E3A5F] text-white shadow-2xs dark:bg-emerald-600'
                      : 'text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white'
                  }`}
                >
                  {isEn ? 'OTP (first / recovery)' : 'OTP (أول مرة / استرجاع)'}
                </button>
                <button
                  type="button"
                  data-testid="direct-login-mode-request"
                  onClick={() => {
                    setLoginMode('request');
                    setErrorMsg(null);
                    setInfoMsg(null);
                  }}
                  className={`min-h-[38px] rounded-lg px-2.5 py-1.5 text-xs font-bold transition-colors cursor-pointer ${
                    loginMode === 'request'
                      ? 'bg-[#1E3A5F] text-white shadow-2xs dark:bg-emerald-600'
                      : 'text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white'
                  }`}
                >
                  {isEn ? 'Access Request' : 'طلب صلاحية دخول'}
                </button>
              </div>

              {errorMsg && (
                <div
                  role="alert"
                  data-testid="direct-login-error-alert"
                  className="flex items-start gap-2 rounded-xl border border-rose-400/40 bg-rose-500/10 px-3 py-2.5 text-xs text-rose-700 dark:text-rose-300 leading-relaxed"
                >
                  <AlertTriangle className="w-4 h-4 shrink-0 text-rose-500 mt-0.5" />
                  <span>{errorMsg}</span>
                </div>
              )}

              {infoMsg && (
                <div
                  role="status"
                  data-testid="direct-login-info-status"
                  className="flex items-start gap-2 rounded-xl border border-emerald-400/40 bg-emerald-500/10 px-3 py-2.5 text-xs text-emerald-800 dark:text-emerald-300 leading-relaxed"
                >
                  <CheckCircle2 className="w-4 h-4 shrink-0 text-emerald-500 mt-0.5" />
                  <span>{infoMsg}</span>
                </div>
              )}

              {loginMode === 'password' || step === 'set-password' ? (
                <form onSubmit={step === 'set-password' ? handleSetPassword : handlePasswordLogin} className="space-y-3.5" data-testid="direct-login-password-form">
                  {step !== 'set-password' && (
                    <input type="email" required dir="ltr" autoComplete="email" value={emailInput} onChange={(e) => setEmailInput(e.target.value)} placeholder={OWNER_EMAIL} className="w-full min-h-[42px] rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-3.5 py-2 text-sm text-left text-slate-900 dark:text-white focus:border-emerald-500 focus:outline-none" />
                  )}
                  <input type="password" required dir="ltr" autoComplete={step === 'set-password' ? 'new-password' : 'current-password'} value={passwordInput} onChange={(e) => setPasswordInput(e.target.value)} placeholder={isEn ? 'Dashboard password' : 'كلمة سر الداشبورد'} className="w-full min-h-[42px] rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-3.5 py-2 text-sm text-left text-slate-900 dark:text-white focus:border-emerald-500 focus:outline-none" />
                  <button type="submit" disabled={busy} data-testid="direct-dashboard-password-btn" className="w-full min-h-[44px] inline-flex items-center justify-center gap-2 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white font-bold px-4 py-2 text-xs sm:text-sm disabled:opacity-50 cursor-pointer">
                    {step === 'set-password' ? (isEn ? 'Save password & open dashboard' : 'حفظ كلمة السر وفتح الداشبورد') : (isEn ? 'Login & open dashboard' : 'دخول وفتح الداشبورد')}
                  </button>
                  {step === 'set-password' && (
                    <button type="button" onClick={() => { onClose(); onOpenDashboard(); }} className="w-full text-[11px] font-semibold text-slate-500 hover:underline cursor-pointer">{isEn ? 'Skip for now' : 'تخطي الآن'}</button>
                  )}
                </form>
              ) : loginMode === 'request' ? (
                <form
                  onSubmit={handleSubmitJoinRequest}
                  className="space-y-3"
                  data-testid="direct-login-request-form"
                >
                  <div>
                    <label
                      htmlFor="direct-join-name"
                      className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1"
                    >
                      {isEn ? 'Full Name *' : 'الاسم الكامل *'}
                    </label>
                    <input
                      id="direct-join-name"
                      type="text"
                      required
                      data-testid="direct-join-name-input"
                      value={reqName}
                      onChange={(e) => setReqName(e.target.value)}
                      placeholder={isEn ? 'e.g. Ahmed Mohamed' : 'مثال: أحمد محمد'}
                      className="w-full min-h-[40px] rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-3 py-2 text-xs text-slate-900 dark:text-white focus:border-emerald-500 focus:outline-none"
                    />
                  </div>
                  <div>
                    <label
                      htmlFor="direct-join-phone"
                      className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1"
                    >
                      {isEn ? 'Phone Number *' : 'رقم الهاتف *'}
                    </label>
                    <input
                      id="direct-join-phone"
                      type="tel"
                      required
                      dir="ltr"
                      data-testid="direct-join-phone-input"
                      value={reqPhone}
                      onChange={(e) => setReqPhone(e.target.value)}
                      placeholder="05xxxxxxxx"
                      className="w-full min-h-[40px] rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-3 py-2 text-xs text-left font-mono text-slate-900 dark:text-white focus:border-emerald-500 focus:outline-none"
                    />
                  </div>

                  {reqStatusInfo && (
                    <div
                      data-testid="direct-join-status-banner"
                      className={`rounded-xl border px-3 py-2 text-xs leading-relaxed ${
                        reqStatusInfo.status === 'rejected'
                          ? 'border-rose-400/40 bg-rose-500/10 text-rose-700 dark:text-rose-300'
                          : 'border-emerald-400/40 bg-emerald-500/10 text-emerald-800 dark:text-emerald-200'
                      }`}
                    >
                      {reqStatusInfo.message}
                    </div>
                  )}

                  <div className="flex flex-col sm:flex-row gap-2">
                    <button
                      type="submit"
                      disabled={reqBusy}
                      data-testid="direct-join-submit-btn"
                      className="flex-1 min-h-[42px] inline-flex items-center justify-center gap-2 rounded-xl bg-[#1E3A5F] hover:bg-[#162D4A] text-white font-bold px-4 py-2 text-xs disabled:opacity-50 cursor-pointer"
                    >
                      <UserPlus className="w-4 h-4" />
                      <span>
                        {reqBusy
                          ? isEn ? 'Submitting...' : 'جاري الإرسال...'
                          : isEn ? 'Submit Access Request' : 'إرسال طلب الدخول'}
                      </span>
                    </button>
                    <button
                      type="button"
                      disabled={reqBusy}
                      data-testid="direct-join-check-btn"
                      onClick={() => void handleCheckRequestStatus()}
                      className="min-h-[42px] inline-flex items-center justify-center gap-1.5 rounded-xl border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 px-3.5 py-2 text-xs font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-700 cursor-pointer"
                    >
                      <RefreshCw className={`w-3.5 h-3.5 ${reqBusy ? 'animate-spin' : ''}`} />
                      <span>{isEn ? 'Check Status' : 'تحقق من الحالة'}</span>
                    </button>
                  </div>
                </form>
              ) : step === 'email' ? (
                <form
                  onSubmit={handleRequestOtp}
                  className="space-y-3.5"
                  data-testid="direct-login-email-form"
                >
                  <div>
                    <label
                      htmlFor="direct-dashboard-email"
                      className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5"
                    >
                      {isEn ? 'Authorized Owner Email' : 'البريد الإلكتروني لمالك النظام'}
                    </label>
                    <div className="relative">
                      <span
                        className={`absolute inset-y-0 flex items-center pointer-events-none text-slate-400 ${
                          isRtl ? 'right-0 pr-3.5' : 'left-0 pl-3.5'
                        }`}
                      >
                        <Mail className="w-4 h-4" />
                      </span>
                      <input
                        id="direct-dashboard-email"
                        data-testid="direct-dashboard-email-input"
                        type="email"
                        inputMode="email"
                        autoComplete="email"
                        required
                        dir="ltr"
                        value={emailInput}
                        onChange={(e) => {
                          setEmailInput(e.target.value);
                          if (errorMsg) setErrorMsg(null);
                        }}
                        placeholder="name@example.com"
                        className={`w-full min-h-[42px] rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 py-2 text-sm text-left text-slate-900 dark:text-white placeholder-slate-400 focus:border-emerald-500 focus:outline-none ${
                          isRtl ? 'pr-10 pl-3.5' : 'pl-10 pr-3.5'
                        }`}
                      />
                    </div>
                  </div>

                  <button
                    type="submit"
                    disabled={busy}
                    data-testid="direct-dashboard-send-otp-btn"
                    className="w-full min-h-[44px] inline-flex items-center justify-center gap-2 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white font-bold px-4 py-2 text-xs sm:text-sm transition-colors disabled:opacity-50 cursor-pointer shadow-sm"
                  >
                    {busy ? (
                      <RefreshCw className="w-4 h-4 animate-spin" />
                    ) : (
                      <ArrowRight className={`w-4 h-4 ${isEn ? '' : 'rotate-180'}`} />
                    )}
                    <span>{isEn ? 'Send Verification Code (OTP)' : 'إرسال كود التحقق (OTP)'}</span>
                  </button>
                </form>
              ) : (
                <form
                  onSubmit={handleVerifyOtp}
                  className="space-y-3.5"
                  data-testid="direct-login-otp-form"
                >
                  <div className="text-xs text-slate-700 dark:text-slate-300 bg-slate-100 dark:bg-slate-800 p-2.5 rounded-xl flex items-center justify-between gap-2">
                    <span className="truncate font-mono" dir="ltr">
                      {emailInput.trim().toLowerCase()}
                    </span>
                    <button
                      type="button"
                      onClick={() => {
                        setStep('email');
                        setErrorMsg(null);
                        setInfoMsg(null);
                      }}
                      className="text-xs font-semibold text-emerald-700 dark:text-emerald-400 hover:underline shrink-0 cursor-pointer"
                    >
                      {isEn ? 'Change Email' : 'تغيير البريد'}
                    </button>
                  </div>

                  <div>
                    <label
                      htmlFor="direct-dashboard-otp"
                      className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5"
                    >
                      {isEn ? '6-Digit Verification Code' : 'كود التحقق المكون من 6 أرقام'}
                    </label>
                    <div className="relative">
                      <span
                        className={`absolute inset-y-0 flex items-center pointer-events-none text-slate-400 ${
                          isRtl ? 'right-0 pr-3.5' : 'left-0 pl-3.5'
                        }`}
                      >
                        <KeyRound className="w-4 h-4" />
                      </span>
                      <input
                        id="direct-dashboard-otp"
                        data-testid="direct-dashboard-otp-input"
                        type="text"
                        inputMode="numeric"
                        pattern="[0-9]*"
                        autoComplete="one-time-code"
                        required
                        maxLength={6}
                        dir="ltr"
                        value={otpCode}
                        onChange={(e) => {
                          setOtpCode(sanitizeOtpDigits(e.target.value));
                          if (errorMsg) setErrorMsg(null);
                        }}
                        placeholder="••••••"
                        className={`w-full min-h-[46px] rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 py-2 text-lg font-mono tabular-nums tracking-[0.3em] text-center text-slate-900 dark:text-white focus:border-emerald-500 focus:outline-none ${
                          isRtl ? 'pr-10 pl-4' : 'pl-10 pr-4'
                        }`}
                      />
                    </div>
                  </div>

                  <div>
                    <label
                      htmlFor="direct-dashboard-stay-days"
                      className="block text-[11px] font-bold text-slate-600 dark:text-slate-300 mb-1"
                    >
                      {isEn ? 'Keep Session Active For' : 'مدة بقاء الجلسة مفتوحة'}
                    </label>
                    <select
                      id="direct-dashboard-stay-days"
                      value={sessionStayDays}
                      onChange={(e) => setSessionStayDays(Number(e.target.value) as DashboardSessionStayDays)}
                      className="w-full min-h-[38px] rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-3 py-1.5 text-xs font-semibold text-slate-800 dark:text-slate-100"
                    >
                      <option value={0}>{isEn ? 'Continuous (Until Sign Out · Recommended)' : 'مفتوحة باستمرار (حتى تسجيل الخروج · موصى به)'}</option>
                      <option value={30}>{isEn ? '30 Days' : '30 يوماً متواصلة'}</option>
                      <option value={7}>{isEn ? '7 Days' : '7 أيام متواصلة'}</option>
                      <option value={4}>{isEn ? '4 Days' : '4 أيام متواصلة'}</option>
                    </select>
                  </div>

                  <div className="flex flex-col sm:flex-row gap-2">
                    <button
                      type="submit"
                      disabled={busy}
                      data-testid="direct-dashboard-verify-otp-btn"
                      className="flex-1 min-h-[44px] inline-flex items-center justify-center gap-2 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white font-bold px-4 py-2 text-xs sm:text-sm disabled:opacity-50 cursor-pointer"
                    >
                      {busy ? (
                        <RefreshCw className="w-4 h-4 animate-spin" />
                      ) : (
                        <CheckCircle2 className="w-4 h-4" />
                      )}
                      <span>{isEn ? 'Verify & Open Dashboard' : 'تحقق وفتح الداشبورد'}</span>
                    </button>
                    <button
                      type="button"
                      disabled={busy || resendCooldownSec > 0}
                      onClick={(e) => void handleRequestOtp(e)}
                      className="min-h-[42px] inline-flex items-center justify-center gap-1.5 rounded-xl border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 px-3 py-2 text-xs font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-700 disabled:opacity-50 cursor-pointer"
                    >
                      <RotateCw className="w-3.5 h-3.5" />
                      <span>
                        {resendCooldownSec > 0
                          ? `${resendCooldownSec}s`
                          : isEn ? 'Resend' : 'إعادة إرسال'}
                      </span>
                    </button>
                  </div>
                </form>
              )}

              <div className="pt-3 border-t border-slate-200 dark:border-slate-800 flex items-center justify-between gap-2">
                <span className="text-[11px] text-slate-500 dark:text-slate-400">
                  {isEn ? 'Server-verified session' : 'مصادقة محمية من الخادم'}
                </span>
                <button
                  type="button"
                  data-testid="dashboard-modal-open-full-guard-btn"
                  onClick={() => {
                    onClose();
                    onOpenDashboard();
                  }}
                  className="text-[11px] font-bold text-[#1E3A5F] dark:text-sky-300 hover:underline cursor-pointer"
                >
                  {isEn ? 'Open Full Dashboard Gate →' : 'فتح واجهة الداشبورد الكاملة ←'}
                </button>
              </div>
            </>
          )}
        </div>
      </div>
    </div>
  );
};
