import React, { useState, useEffect } from 'react';
import {
  X,
  User,
  Phone,
  ShieldCheck,
  Clock,
  FileSpreadsheet,
  Database,
  CheckCircle2,
  Sparkles,
} from 'lucide-react';
import {
  type OperatorProfile,
  validateOperatorProfile,
  CURRENT_APP_VERSION,
} from '../utils/operatorProfile';

interface WelcomeSplashScreenModalProps {
  isOpen: boolean;
  profile: OperatorProfile;
  isFirstTime?: boolean;
  onSave: (nextProfile: OperatorProfile) => void;
  onClose: () => void;
}

export const WelcomeSplashScreenModal: React.FC<WelcomeSplashScreenModalProps> = ({
  isOpen,
  profile,
  isFirstTime = false,
  onSave,
  onClose,
}) => {
  const [name, setName] = useState(profile.name || '');
  const [phone, setPhone] = useState(profile.phone || '');
  const [hideSplash, setHideSplash] = useState(profile.hideSplashOnStartup || false);
  const [autoCheckUpdates, setAutoCheckUpdates] = useState(
    profile.autoCheckUpdates ?? true
  );
  const [errorMessage, setErrorMessage] = useState('');

  useEffect(() => {
    if (isOpen) {
      setName(profile.name || '');
      setPhone(profile.phone || '');
      setHideSplash(profile.hideSplashOnStartup || false);
      setAutoCheckUpdates(profile.autoCheckUpdates ?? true);
      setErrorMessage('');
    }
  }, [isOpen, profile]);

  if (!isOpen) return null;

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const validation = validateOperatorProfile({ name, phone });
    if (!validation.isValid) {
      setErrorMessage(validation.error || 'يرجى إكمال البيانات المطلوبة.');
      return;
    }

    onSave({
      name: name.trim(),
      phone: phone.trim(),
      hasCompletedOnboarding: true,
      autoCheckUpdates,
      hideSplashOnStartup: hideSplash,
    });
    onClose();
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="welcome-splash-title"
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/65 backdrop-blur-xs p-4 overflow-y-auto"
    >
      <div className="w-full max-w-2xl my-auto rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 shadow-2xl overflow-hidden flex flex-col max-h-[92dvh]">
        {/* Header Banner */}
        <div className="relative bg-gradient-to-r from-[#1E3A5F] to-[#162D4A] px-4 py-4 sm:px-6 sm:py-5 text-white flex items-start justify-between gap-2">
          <div className="flex items-center gap-3 min-w-0">
            <div className="w-10 h-10 sm:w-11 sm:h-11 rounded-xl bg-white/10 border border-white/20 flex items-center justify-center text-white shrink-0 shadow-inner">
              <Sparkles className="w-5 h-5 sm:w-6 sm:h-6 text-sky-300" />
            </div>
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-2">
                <h2
                  id="welcome-splash-title"
                  className="text-base sm:text-lg font-bold tracking-tight text-white"
                >
                  نظام متابعة البلاغات الميدانية
                </h2>
                <span className="text-[11px] font-mono-num font-semibold px-2 py-0.5 rounded-full bg-sky-500/25 border border-sky-400/30 text-sky-200">
                  v{CURRENT_APP_VERSION}
                </span>
              </div>
              <p className="text-xs text-sky-100/90 mt-0.5">
                مرحباً بك في المنصة الشاملة لإدارة ومتابعة وتوثيق البلاغات وسرعة الإسناد
              </p>
            </div>
          </div>

          {!isFirstTime && (
            <button
              type="button"
              aria-label="إغلاق شاشة الترحيب"
              onClick={onClose}
              className="p-1.5 rounded-lg text-white/70 hover:text-white hover:bg-white/10 transition-colors"
            >
              <X className="w-4 h-4" />
            </button>
          )}
        </div>

        {/* Scrollable Content */}
        <form onSubmit={handleSubmit} className="flex-1 overflow-y-auto p-5 sm:p-6 space-y-5">
          {/* Operator Identification Form */}
          <div className="rounded-xl border border-sky-200 dark:border-sky-900/60 bg-sky-50/50 dark:bg-sky-950/20 p-4 space-y-3.5">
            <div className="flex items-center gap-2">
              <ShieldCheck className="w-4 h-4 text-[#1E3A5F] dark:text-sky-400" />
              <h3 className="text-xs font-bold text-slate-900 dark:text-slate-100">
                تسجيل بيانات المستخدم والمسؤول عن النظام
              </h3>
            </div>
            <p className="text-[11px] text-slate-600 dark:text-slate-400 leading-relaxed">
              يرجى إدخال اسمك ورقم هاتفك ليتم توثيق كل عملية إضافة أو تعديل في سجل النشاطات
              باسمك ورقمك تلقائياً لضمان الشفافية وتتبع التغييرات.
            </p>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-1">
              <div>
                <label
                  htmlFor="operator-name-input"
                  className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1"
                >
                  الاسم الكامل <span className="text-rose-500">*</span>
                </label>
                <div className="relative">
                  <User className="w-4 h-4 text-slate-400 absolute right-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                  <input
                    id="operator-name-input"
                    data-testid="operator-name-input"
                    type="text"
                    value={name}
                    onChange={(e) => {
                      setName(e.target.value);
                      if (errorMessage) setErrorMessage('');
                    }}
                    placeholder="مثال: م. أحمد الشمري"
                    className="w-full min-h-[44px] rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 pr-9 pl-3 py-2 text-base sm:text-xs text-slate-900 dark:text-slate-100 focus:border-[#1E3A5F] dark:focus:border-sky-500 focus:outline-none"
                    required
                  />
                </div>
              </div>

              <div>
                <label
                  htmlFor="operator-phone-input"
                  className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1"
                >
                  رقم الهاتف / الجوال <span className="text-rose-500">*</span>
                </label>
                <div className="relative">
                  <Phone className="w-4 h-4 text-slate-400 absolute right-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                  <input
                    id="operator-phone-input"
                    data-testid="operator-phone-input"
                    type="tel"
                    inputMode="tel"
                    dir="ltr"
                    value={phone}
                    onChange={(e) => {
                      setPhone(e.target.value);
                      if (errorMessage) setErrorMessage('');
                    }}
                    placeholder="05xxxxxxxx"
                    className="w-full min-h-[44px] rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 pr-9 pl-3 py-2 text-base sm:text-xs font-mono-num text-slate-900 dark:text-slate-100 focus:border-[#1E3A5F] dark:focus:border-sky-500 focus:outline-none text-left"
                    required
                  />
                </div>
              </div>
            </div>

            {errorMessage && (
              <p
                role="alert"
                data-testid="operator-validation-error"
                className="text-xs font-semibold text-rose-700 dark:text-rose-400 pt-1"
              >
                {errorMessage}
              </p>
            )}
          </div>

          {/* Quick System Highlights */}
          <div className="space-y-2.5">
            <h3 className="text-xs font-bold text-slate-900 dark:text-slate-100">
              دليل الاستخدام السريع ومميزات النظام:
            </h3>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
              <div className="p-3 rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-900/60 flex items-start gap-2.5">
                <Clock className="w-4 h-4 text-emerald-600 dark:text-emerald-400 shrink-0 mt-0.5" />
                <div className="text-xs">
                  <span className="font-bold text-slate-800 dark:text-slate-200 block">
                    مراقبة سقف الـ 15 دقيقة
                  </span>
                  <span className="text-[11px] text-slate-500 dark:text-slate-400 leading-relaxed">
                    حساب دقيق لزمن التسجيل حتى الإسناد مع تنبيهات نظام التشغيل وتوثيق أسباب التأخير.
                  </span>
                </div>
              </div>

              <div className="p-3 rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-900/60 flex items-start gap-2.5">
                <Database className="w-4 h-4 text-[#1E3A5F] dark:text-sky-400 shrink-0 mt-0.5" />
                <div className="text-xs">
                  <span className="font-bold text-slate-800 dark:text-slate-200 block">
                    النسخ الاحتياطي التلقائي للبيانات
                  </span>
                  <span className="text-[11px] text-slate-500 dark:text-slate-400 leading-relaxed">
                    حفظ محلي مستمر للسجلات مع نسخ احتياطي يومي لقاعدة بيانات SQLite.
                  </span>
                </div>
              </div>

              <div className="p-3 rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-900/60 flex items-start gap-2.5">
                <FileSpreadsheet className="w-4 h-4 text-emerald-600 dark:text-emerald-400 shrink-0 mt-0.5" />
                <div className="text-xs">
                  <span className="font-bold text-slate-800 dark:text-slate-200 block">
                    الاستيراد والتصدير الذكي لإكسيل
                  </span>
                  <span className="text-[11px] text-slate-500 dark:text-slate-400 leading-relaxed">
                    استيراد ومطابقة الأعمدة حسب التسمية وتجاهل الخلايا الفارغة وإدارة الأعمدة المخصصة.
                  </span>
                </div>
              </div>

              <div className="p-3 rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-900/60 flex items-start gap-2.5">
                <ShieldCheck className="w-4 h-4 text-amber-600 dark:text-amber-400 shrink-0 mt-0.5" />
                <div className="text-xs">
                  <span className="font-bold text-slate-800 dark:text-slate-200 block">
                    سجل نشاطات وتعديلات موثق
                  </span>
                  <span className="text-[11px] text-slate-500 dark:text-slate-400 leading-relaxed">
                    توثيق كل حركة إضافة أو تعديل بالاسم ورقم الهاتف مع الطابع الزمني وحفظه محلياً.
                  </span>
                </div>
              </div>
            </div>
          </div>

          {/* Preferences checkboxes */}
          <div className="pt-2 border-t border-slate-200 dark:border-slate-800 space-y-2">
            <label className="flex items-center gap-2.5 text-xs text-slate-700 dark:text-slate-300 cursor-pointer">
              <input
                type="checkbox"
                data-testid="hide-splash-checkbox"
                checked={hideSplash}
                onChange={(e) => setHideSplash(e.target.checked)}
                className="w-4 h-4 rounded border-slate-300 dark:border-slate-600 text-[#1E3A5F]"
              />
              عدم إظهار شاشة الترحيب هذه تلقائياً عند بدء تشغيل البرنامج
            </label>

            <label className="flex items-center gap-2.5 text-xs text-slate-700 dark:text-slate-300 cursor-pointer">
              <input
                type="checkbox"
                data-testid="auto-check-updates-checkbox"
                checked={autoCheckUpdates}
                onChange={(e) => setAutoCheckUpdates(e.target.checked)}
                className="w-4 h-4 rounded border-slate-300 dark:border-slate-600 text-[#1E3A5F]"
              />
              التحقق التلقائي من توفر تحديثات جديدة للبرنامج (EXE / APK)
            </label>
          </div>

          {/* Bottom Actions */}
          <div className="pt-2 flex flex-col-reverse sm:flex-row items-stretch sm:items-center justify-end gap-2.5">
            {!isFirstTime && (
              <button
                type="button"
                onClick={onClose}
                className="min-h-[44px] rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-4 py-2 text-xs font-semibold text-slate-700 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-700 transition-colors"
              >
                إغلاق
              </button>
            )}
            <button
              type="submit"
              data-testid="save-operator-profile-btn"
              className="min-h-[44px] inline-flex items-center justify-center gap-1.5 rounded-lg bg-[#1E3A5F] px-5 py-2 text-xs font-semibold text-white hover:bg-[#162D4A] transition-colors shadow-xs"
            >
              <CheckCircle2 className="w-3.5 h-3.5" />
              {isFirstTime ? 'بدء استخدام النظام' : 'حفظ التعديلات'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};
