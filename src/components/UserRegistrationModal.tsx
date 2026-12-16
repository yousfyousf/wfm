import React, { useEffect, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import {
  CheckCircle2,
  Clock,
  Cloud,
  CloudDownload,
  FileSpreadsheet,
  Loader2,
  Phone,
  ShieldCheck,
  KeyRound,
  User,
  UserCheck,
  X,
} from 'lucide-react';
import {
  CURRENT_APP_VERSION,
  validateOperatorProfile,
  type OperatorProfile,
} from '../utils/operatorProfile';
import {
  ackPendingDualDeletes,
  restoreUserWorkspaceFromDashboard,
  WorkspaceRestoreResult,
} from '../utils/telemetrySync';
import { useLanguage } from '../utils/i18n';
import { BrandLogoIcon } from './BrandLogoIcon';

interface UserRegistrationModalProps {
  isOpen: boolean;
  profile: OperatorProfile;
  isFirstTime?: boolean;
  onSave: (nextProfile: OperatorProfile) => void;
  onSaved?: (
    nextProfile: OperatorProfile,
    credentials?: { password: string; mode: 'register' | 'login' }
  ) => void | Promise<{ ok: boolean; error?: string } | void>;
  onRestoreFromDashboard?: (
    result: WorkspaceRestoreResult
  ) => { addedCount: number; totalCount: number };
  onClose: () => void;
}

export const UserRegistrationModal: React.FC<UserRegistrationModalProps> = ({
  isOpen,
  profile,
  isFirstTime = false,
  onSave,
  onSaved,
  onRestoreFromDashboard,
  onClose,
}) => {
  const { language, isRtl } = useLanguage();
  const isEn = language === 'en';
  const [name, setName] = useState(profile.name || '');
  const [phone, setPhone] = useState(profile.phone || '');
  const [autoCheckUpdates, setAutoCheckUpdates] = useState(
    profile.autoCheckUpdates ?? true
  );
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [authMode, setAuthMode] = useState<'register' | 'login'>('register');
  const [errorMessage, setErrorMessage] = useState('');
  const [isRestoring, setIsRestoring] = useState(false);
  const [restoreStatus, setRestoreStatus] = useState<string | null>(null);

  useEffect(() => {
    if (isOpen) {
      setName(profile.name || '');
      setPhone(profile.phone || '');
      setAutoCheckUpdates(profile.autoCheckUpdates ?? true);
      setPassword('');
      setConfirmPassword('');
      setAuthMode('register');
      setErrorMessage('');
      setRestoreStatus(null);
    }
  }, [isOpen, profile]);

  const [isSubmitting, setIsSubmitting] = useState(false);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const validation = validateOperatorProfile({ name, phone });
    if (!validation.isValid) {
      setErrorMessage(
        isEn
          ? 'Please enter a valid full name and phone number.'
          : validation.error || 'يرجى إدخال الاسم ورقم الهاتف بشكل صحيح.'
      );
      return;
    }

    if (isFirstTime) {
      if (password.length < 6) {
        setErrorMessage(
          isEn
            ? 'Password must be at least 6 characters.'
            : 'يلزم أن تكون كلمة السر 6 أحرف على الأقل.'
        );
        return;
      }
      if (authMode === 'register' && password !== confirmPassword) {
        setErrorMessage(isEn ? 'Passwords do not match.' : 'كلمتا السر غير متطابقتين.');
        return;
      }
    }
    const nextProfile = {
      name: name.trim(),
      phone: phone.trim(),
      hasCompletedOnboarding: true,
      autoCheckUpdates,
      hideSplashOnStartup: profile.hideSplashOnStartup ?? false,
    };
    onSave(nextProfile);
    setIsSubmitting(true);
    try {
      const outcome = await onSaved?.(
        nextProfile,
        isFirstTime ? { password, mode: authMode } : undefined
      );
      if (outcome && !outcome.ok) {
        // Wrong credentials etc.: stay open so the user can correct them.
        setErrorMessage(
          outcome.error ||
            (isEn ? 'Incorrect login data.' : 'بيانات الدخول غير صحيحة.')
        );
        return;
      }
    } finally {
      setIsSubmitting(false);
    }
    setPassword('');
    setConfirmPassword('');
    onClose();
  };

  const handleRestoreClick = async () => {
    setErrorMessage('');
    setRestoreStatus(null);
    const validation = validateOperatorProfile({ name, phone });
    if (!validation.isValid) {
      setErrorMessage(
        isEn
          ? 'Enter your registered name and phone number to restore your data.'
          : validation.error || 'أدخل نفس الاسم ورقم الهاتف المسجلين لاسترجاع بياناتك.'
      );
      return;
    }

    setIsRestoring(true);
    try {
      const result = await restoreUserWorkspaceFromDashboard({
        operatorName: name.trim(),
        operatorPhone: phone.trim(),
      });
      if (!result.ok || !result.matched) {
        setErrorMessage(
          result.error ||
            (isEn
              ? 'No matching workspace data was found on the dashboard for this name and phone.'
              : 'لم يتم العثور على بيانات مطابقة لهذا الاسم ورقم الهاتف في الداش بورد.')
        );
        return;
      }

      const mergeSummary = onRestoreFromDashboard
        ? onRestoreFromDashboard(result)
        : { addedCount: result.reports.length, totalCount: result.reports.length };

      if (result.pendingDualDeleteIds.length > 0) {
        void ackPendingDualDeletes(result.pendingDualDeleteIds);
      }

      onSave({
        name: name.trim(),
        phone: phone.trim(),
        hasCompletedOnboarding: true,
        autoCheckUpdates,
        hideSplashOnStartup: profile.hideSplashOnStartup ?? false,
      });

      setRestoreStatus(
        isEn
          ? `Successfully restored ${mergeSummary.addedCount} record(s)!`
          : `تم استرجاع ${mergeSummary.addedCount} سجل بنجاح!`
      );
      setTimeout(() => {
        onClose();
      }, 900);
    } finally {
      setIsRestoring(false);
    }
  };

  return (
    <AnimatePresence>
      {isOpen && (
        <motion.div
          key="user-registration-overlay"
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          transition={{ duration: 0.2 }}
          role="dialog"
          aria-modal="true"
          aria-labelledby="user-registration-title"
          dir={isRtl ? 'rtl' : 'ltr'}
          data-testid="user-registration-modal"
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/65 backdrop-blur-xs p-4 overflow-y-auto"
        >
          <motion.div
            initial={{ opacity: 0, scale: 0.94, y: 16 }}
            animate={{ opacity: 1, scale: 1, y: 0 }}
            exit={{ opacity: 0, scale: 0.95, y: 10 }}
            transition={{ duration: 0.24, ease: [0.22, 1, 0.36, 1] }}
            className="w-full max-w-2xl my-auto rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 shadow-2xl overflow-hidden flex flex-col max-h-[92dvh]"
          >
            <div className="bg-gradient-to-r from-[#1E3A5F] to-[#162D4A] px-4 py-4 sm:px-6 sm:py-5 text-white flex items-start justify-between gap-2">
              <div className="flex items-center gap-3 min-w-0">
                <BrandLogoIcon iconId="shield" size="lg" className="!rounded-xl shrink-0" />
                <div className="min-w-0">
                  <div className="flex flex-wrap items-center gap-2">
                    <h2
                      id="user-registration-title"
                      className="text-base sm:text-lg font-bold text-white"
                    >
                      {isFirstTime
                        ? isEn
                          ? 'Follow-Up System'
                          : 'نظام المتابعة'
                        : isEn
                        ? 'Update User & Operator Profile'
                        : 'تحديث بيانات المستخدم والمسؤول'}
                    </h2>
                    <span className="text-[11px] font-mono-num font-semibold px-2 py-0.5 rounded-full bg-sky-500/25 border border-sky-400/30 text-sky-200">
                      v{CURRENT_APP_VERSION}
                    </span>
                  </div>
                  <p className="text-xs text-sky-100/90 mt-0.5">
                    {isEn
                      ? 'Your name and phone are saved locally to document additions and edits in the activity log.'
                      : 'يتم حفظ الاسم ورقم الهاتف محلياً لتوثيق جميع الإضافات والتعديلات في سجل النشاطات'}
                  </p>
                </div>
              </div>

              {!isFirstTime && (
                <button
                  type="button"
                  aria-label={isEn ? 'Close registration dialog' : 'إغلاق نافذة تسجيل المستخدم'}
                  onClick={onClose}
                  className="p-1.5 rounded-lg text-white/75 hover:text-white hover:bg-white/10 transition-colors"
                >
                  <X className="w-4 h-4" />
                </button>
              )}
            </div>

            <form
              onSubmit={(e) => void handleSubmit(e)}
              className="flex-1 overflow-y-auto p-5 sm:p-6 space-y-5"
            >
              <div className="rounded-xl border border-sky-200 dark:border-sky-900/60 bg-sky-50/60 dark:bg-sky-950/25 p-4 space-y-3.5">
                <div className="flex items-center gap-2">
                  <ShieldCheck className="w-4 h-4 text-[#1E3A5F] dark:text-sky-400" />
                  <h3 className="text-xs font-bold text-slate-900 dark:text-slate-100">
                    {isEn
                      ? 'Operator Identity Registration (Name & Phone)'
                      : 'تسجيل هوية المستخدم (الاسم ورقم الهاتف)'}
                  </h3>
                </div>
                <p className="text-[11px] text-slate-600 dark:text-slate-400 leading-relaxed">
                  {isEn
                    ? 'Whenever you add or update a record, your identity is logged and synced safely so you can restore your workspace anytime using the same name and phone.'
                    : 'عند إضافة أي بلاغ جديد أو تعديل سجل قائم، يُوثّق اسمك ورقم هاتفك تلقائياً وتُزامَن بياناتك بأمان بحيث يمكنك استرجاعها لاحقاً بنفس الاسم والرقم.'}
                </p>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-1">
                  <div>
                    <label
                      htmlFor="user-reg-name-input"
                      className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1"
                    >
                      {isEn ? 'Full Name' : 'الاسم الكامل'}{' '}
                      <span className="text-rose-500">*</span>
                    </label>
                    <div className="relative">
                      <User
                        className={`w-4 h-4 text-slate-400 absolute ${
                          isRtl ? 'right-3' : 'left-3'
                        } top-1/2 -translate-y-1/2 pointer-events-none`}
                      />
                      <input
                        id="user-reg-name-input"
                        data-testid="user-reg-name-input"
                        type="text"
                        value={name}
                        onChange={(e) => {
                          setName(e.target.value);
                          if (errorMessage) setErrorMessage('');
                        }}
                        placeholder={isEn ? 'e.g. Eng. Youssef Ahmed' : 'مثال: م. يوسف أحمد'}
                        className={`w-full min-h-[44px] rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 ${
                          isRtl ? 'pr-9 pl-3' : 'pl-9 pr-3'
                        } py-2 text-base sm:text-xs text-slate-900 dark:text-slate-100 focus:border-[#1E3A5F] dark:focus:border-sky-500 focus:outline-none`}
                        required
                      />
                    </div>
                  </div>

                  <div>
                    <label
                      htmlFor="user-reg-phone-input"
                      className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1"
                    >
                      {isEn ? 'Phone / Mobile Number' : 'رقم الهاتف / الجوال'}{' '}
                      <span className="text-rose-500">*</span>
                    </label>
                    <div className="relative">
                      <Phone
                        className={`w-4 h-4 text-slate-400 absolute ${
                          isRtl ? 'right-3' : 'left-3'
                        } top-1/2 -translate-y-1/2 pointer-events-none`}
                      />
                      <input
                        id="user-reg-phone-input"
                        data-testid="user-reg-phone-input"
                        type="tel"
                        inputMode="tel"
                        dir="ltr"
                        value={phone}
                        onChange={(e) => {
                          setPhone(e.target.value);
                          if (errorMessage) setErrorMessage('');
                        }}
                        placeholder="05xxxxxxxx"
                        className={`w-full min-h-[44px] rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 ${
                          isRtl ? 'pr-9 pl-3' : 'pl-9 pr-3'
                        } py-2 text-base sm:text-xs font-mono-num text-slate-900 dark:text-slate-100 focus:border-[#1E3A5F] dark:focus:border-sky-500 focus:outline-none text-left`}
                        required
                      />
                    </div>
                  </div>
                </div>

                {isFirstTime && (
                  <>
                    <div
                      className="grid grid-cols-2 gap-2 pt-1"
                      role="tablist"
                      aria-label={isEn ? 'Registration or login' : 'تسجيل أو دخول'}
                    >
                      <button
                        type="button"
                        role="tab"
                        aria-selected={authMode === 'register'}
                        data-testid="user-reg-mode-register"
                        onClick={() => setAuthMode('register')}
                        className={`min-h-[44px] rounded-lg px-3 py-2 text-xs font-bold border transition-colors cursor-pointer ${
                          authMode === 'register'
                            ? 'bg-[#1E3A5F] text-white border-[#1E3A5F]'
                            : 'bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-300 border-slate-300 dark:border-slate-700'
                        }`}
                      >
                        {isEn ? 'First-time registration' : 'تسجيل أول مرة'}
                      </button>
                      <button
                        type="button"
                        role="tab"
                        aria-selected={authMode === 'login'}
                        data-testid="user-reg-mode-login"
                        onClick={() => setAuthMode('login')}
                        className={`min-h-[44px] rounded-lg px-3 py-2 text-xs font-bold border transition-colors cursor-pointer ${
                          authMode === 'login'
                            ? 'bg-[#1E3A5F] text-white border-[#1E3A5F]'
                            : 'bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-300 border-slate-300 dark:border-slate-700'
                        }`}
                      >
                        {isEn ? 'Login (new device)' : 'دخول ببياناتي (جهاز جديد)'}
                      </button>
                    </div>
                    <p className="text-[11px] text-slate-600 dark:text-slate-400 leading-relaxed">
                      {authMode === 'register'
                        ? isEn
                          ? 'Register once with name, phone and password. The owner approves you once; later logins need no new approval.'
                          : 'سجّل مرة واحدة بالاسم والجوال وكلمة السر. يوافق المالك مرة واحدة فقط، والدخول بعدها دون موافقة جديدة.'
                        : isEn
                          ? 'Already approved? Enter the same name, phone and password to log in from this device directly — no new owner approval.'
                          : 'معتمد من قبل؟ أدخل نفس الاسم والجوال وكلمة السر للدخول من هذا الجهاز مباشرة — دون موافقة جديدة من المالك.'}
                    </p>
                    <div className={`grid grid-cols-1 ${authMode === 'register' ? 'sm:grid-cols-2' : ''} gap-3`}>
                      <div>
                        <label
                          htmlFor="user-reg-password-input"
                          className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1"
                        >
                          {isEn ? 'Password' : 'كلمة السر'} <span className="text-rose-500">*</span>
                        </label>
                        <div className="relative">
                          <KeyRound
                            className={`w-4 h-4 text-slate-400 absolute ${
                              isRtl ? 'right-3' : 'left-3'
                            } top-1/2 -translate-y-1/2 pointer-events-none`}
                          />
                          <input
                            id="user-reg-password-input"
                            data-testid="user-reg-password-input"
                            type="password"
                            autoComplete={authMode === 'register' ? 'new-password' : 'current-password'}
                            value={password}
                            onChange={(e) => {
                              setPassword(e.target.value);
                              if (errorMessage) setErrorMessage('');
                            }}
                            className={`w-full min-h-[44px] rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 ${
                              isRtl ? 'pr-9 pl-3' : 'pl-9 pr-3'
                            } py-2 text-base sm:text-xs text-slate-900 dark:text-slate-100 focus:border-[#1E3A5F] dark:focus:border-sky-500 focus:outline-none`}
                            required
                          />
                        </div>
                      </div>
                      {authMode === 'register' && (
                        <div>
                          <label
                            htmlFor="user-reg-confirm-password-input"
                            className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1"
                          >
                            {isEn ? 'Confirm password' : 'تأكيد كلمة السر'}{' '}
                            <span className="text-rose-500">*</span>
                          </label>
                          <input
                            id="user-reg-confirm-password-input"
                            data-testid="user-reg-confirm-password-input"
                            type="password"
                            autoComplete="new-password"
                            value={confirmPassword}
                            onChange={(e) => {
                              setConfirmPassword(e.target.value);
                              if (errorMessage) setErrorMessage('');
                            }}
                            className="w-full min-h-[44px] rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2 text-base sm:text-xs text-slate-900 dark:text-slate-100 focus:border-[#1E3A5F] dark:focus:border-sky-500 focus:outline-none"
                            required
                          />
                        </div>
                      )}
                    </div>
                  </>
                )}

                {errorMessage && (
                  <p
                    role="alert"
                    data-testid="user-reg-validation-error"
                    className="text-xs font-semibold text-rose-700 dark:text-rose-400 pt-1"
                  >
                    {errorMessage}
                  </p>
                )}

                {restoreStatus && (
                  <p className="text-xs font-semibold text-emerald-700 dark:text-emerald-400 pt-1">
                    {restoreStatus}
                  </p>
                )}

                {onRestoreFromDashboard && (
                  <div className="pt-1">
                    <button
                      type="button"
                      onClick={handleRestoreClick}
                      disabled={isRestoring}
                      className="inline-flex items-center gap-1.5 text-xs font-bold text-sky-700 dark:text-sky-300 hover:underline disabled:opacity-50"
                    >
                      {isRestoring ? (
                        <Loader2 className="w-3.5 h-3.5 animate-spin" />
                      ) : (
                        <CloudDownload className="w-3.5 h-3.5" />
                      )}
                      <span>
                        {isEn
                          ? 'Used the system before? Restore my data from Dashboard'
                          : 'سبق استخدام النظام؟ استرجاع بياناتي من الداش بورد'}
                      </span>
                    </button>
                  </div>
                )}
              </div>

              {isFirstTime && (
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                  <div className="p-3 rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-900/60 flex items-start gap-2">
                    <Clock className="w-4 h-4 text-emerald-600 dark:text-emerald-400 shrink-0 mt-0.5" />
                    <div className="text-[11px]">
                      <span className="font-bold text-slate-800 dark:text-slate-200 block">
                        {isEn ? '15-Min SLA Threshold' : 'سقف الـ 15 دقيقة'}
                      </span>
                      <span className="text-slate-500 dark:text-slate-400">
                        {isEn
                          ? 'Instant alerts and delay reason documentation.'
                          : 'تنبيهات فورية وتوثيق أسباب التأخير.'}
                      </span>
                    </div>
                  </div>

                  <div className="p-3 rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-900/60 flex items-start gap-2">
                    <FileSpreadsheet className="w-4 h-4 text-emerald-600 dark:text-emerald-400 shrink-0 mt-0.5" />
                    <div className="text-[11px]">
                      <span className="font-bold text-slate-800 dark:text-slate-200 block">
                        {isEn ? 'Multi-Month Excel Sheets' : 'قراءة كل صفحات الأشهر'}
                      </span>
                      <span className="text-slate-500 dark:text-slate-400">
                        {isEn
                          ? 'Automatically imports and displays numbered monthly sheets.'
                          : 'استيراد وعرض جميع الأشهر المرقمة تلقائياً.'}
                      </span>
                    </div>
                  </div>

                  <div className="p-3 rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-900/60 flex items-start gap-2">
                    <Cloud className="w-4 h-4 text-[#1E3A5F] dark:text-sky-400 shrink-0 mt-0.5" />
                    <div className="text-[11px]">
                      <span className="font-bold text-slate-800 dark:text-slate-200 block">
                        {isEn ? 'Backups & App Updates' : 'النسخ الاحتياطي والتحديثات'}
                      </span>
                      <span className="text-slate-500 dark:text-slate-400">
                        {isEn
                          ? 'Checks for new EXE and APK installer releases.'
                          : 'فحص الإصدارات الجديدة لنسختي EXE و APK.'}
                      </span>
                    </div>
                  </div>
                </div>
              )}

              <div className="pt-2 border-t border-slate-200 dark:border-slate-800">
                <label className="flex items-center gap-2.5 text-xs text-slate-700 dark:text-slate-300 cursor-pointer">
                  <input
                    type="checkbox"
                    data-testid="user-reg-auto-update-checkbox"
                    checked={autoCheckUpdates}
                    onChange={(e) => setAutoCheckUpdates(e.target.checked)}
                    className="w-4 h-4 rounded border-slate-300 dark:border-slate-600 text-[#1E3A5F]"
                  />
                  {isEn
                    ? 'Automatically check for new app updates (EXE / APK) on startup'
                    : 'التحقق التلقائي من وجود تحديثات جديدة للبرنامج (EXE / APK) عند البدء'}
                </label>
              </div>

              <div className="pt-2 flex flex-col-reverse sm:flex-row items-stretch sm:items-center justify-end gap-2.5">
                {!isFirstTime && (
                  <button
                    type="button"
                    onClick={onClose}
                    className="min-h-[44px] rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-4 py-2 text-xs font-semibold text-slate-700 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-700 transition-colors"
                  >
                    {isEn ? 'Close' : 'إغلاق'}
                  </button>
                )}
                <button
                  type="submit"
                  disabled={isSubmitting}
                  data-testid="user-reg-submit-btn"
                  className="min-h-[44px] inline-flex items-center justify-center gap-1.5 rounded-lg bg-[#1E3A5F] px-5 py-2 text-xs font-semibold text-white hover:bg-[#162D4A] transition-colors shadow-xs"
                >
                  <CheckCircle2 className="w-3.5 h-3.5" />
                  {isFirstTime && authMode === 'login'
                    ? isEn
                      ? 'Log In'
                      : 'تسجيل الدخول'
                    : isFirstTime
                    ? isEn
                      ? 'Save & Start Using System'
                      : 'حفظ والبدء في استخدام النظام'
                    : isEn
                    ? 'Save Profile'
                    : 'حفظ البيانات'}
                </button>
              </div>
            </form>
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  );
};
