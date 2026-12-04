import React, { useState, useEffect, useMemo } from 'react';
import { motion, AnimatePresence } from 'motion/react';
import {
  Shield,
  Mail,
  KeyRound,
  CheckCircle2,
  AlertTriangle,
  ArrowRight,
  Lock,
  RefreshCw,
  Search,
  ArrowLeft,
  Smartphone,
  Activity,
  Database,
  LogOut,
  Clock,
  Filter,
  Edit3,
  Download,
} from 'lucide-react';
import { CURRENT_APP_VERSION } from '../utils/versionTracker.ts';

interface TelemetryEventItem {
  deviceId: string;
  operatorName: string;
  operatorPhone: string;
  actionSummary: string;
  actionType: string;
  version: string;
  timestamp: string;
  ip?: string;
}

interface OwnerDashboardViewProps {
  onBackToApp?: () => void;
}

const OWNER_EMAIL = 'youssef.i.ahmed.dev@gmail.com';
const STORAGE_SESSION_KEY = 'balaghat_owner_session_token_v1';

export const OwnerDashboardView: React.FC<OwnerDashboardViewProps> = ({ onBackToApp }) => {
  const [sessionToken, setSessionToken] = useState<string | null>(() => {
    try {
      return localStorage.getItem(STORAGE_SESSION_KEY);
    } catch {
      return null;
    }
  });

  // Login form state
  const [step, setStep] = useState<'email' | 'otp'>('email');
  const [emailInput, setEmailInput] = useState('');
  const [otpCode, setOtpCode] = useState('');
  const [busy, setBusy] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [debugHint, setDebugHint] = useState<string | null>(null);

  // Dashboard live data state
  const [events, setEvents] = useState<TelemetryEventItem[]>([]);
  const [totalActions, setTotalActions] = useState(0);
  const [uniqueDevices, setUniqueDevices] = useState(0);
  const [isLoadingData, setIsLoadingData] = useState(false);
  const [searchFilter, setSearchFilter] = useState('');
  const [typeFilter, setTypeFilter] = useState('ALL');
  const [lastUpdated, setLastUpdated] = useState<Date | null>(null);

  // Request OTP
  const handleRequestOtp = async (e: React.FormEvent) => {
    e.preventDefault();
    const cleanEmail = emailInput.trim().toLowerCase();
    if (!cleanEmail) {
      setErrorMsg('يرجى كتابة البريد الإلكتروني الخاص بك.');
      return;
    }
    setBusy(true);
    setErrorMsg(null);
    setDebugHint(null);

    try {
      const res = await fetch('/api/dashboard/request-otp', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email: cleanEmail }),
      });
      const json = await res.json();
      if (!res.ok) {
        throw new Error(json.error || 'تعذر إرسال كود التحقق.');
      }
      if (json.debugCode) {
        setDebugHint(`كود التحقق المباشر: ${json.debugCode}`);
      }
      setStep('otp');
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'حدث خطأ غير متوقع.');
    } finally {
      setBusy(false);
    }
  };

  // Verify OTP
  const handleVerifyOtp = async (e: React.FormEvent) => {
    e.preventDefault();
    const cleanCode = otpCode.trim();
    if (!cleanCode || cleanCode.length < 6) {
      setErrorMsg('يرجى إدخال كود التحقق المكون من 6 أرقام.');
      return;
    }
    setBusy(true);
    setErrorMsg(null);

    try {
      const res = await fetch('/api/dashboard/verify-otp', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email: emailInput.trim().toLowerCase(), code: cleanCode }),
      });
      const json = await res.json();
      if (!res.ok || (!json.sessionToken && !json.token)) {
        throw new Error(json.error || 'كود التحقق غير صحيح أو انتهت صلاحيته.');
      }
      const token = json.sessionToken || json.token;
      localStorage.setItem(STORAGE_SESSION_KEY, token);
      setSessionToken(token);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'فشل التحقق من الكود.');
    } finally {
      setBusy(false);
    }
  };

  // Fetch Dashboard data
  const fetchDashboardData = async (token = sessionToken) => {
    if (!token) return;
    setIsLoadingData(true);
    try {
      const res = await fetch('/api/dashboard/data', {
              headers: {
                Authorization: `Bearer ${token}`,
              },
            });
      if (res.status === 401) {
        // Expired session
        localStorage.removeItem(STORAGE_SESSION_KEY);
        setSessionToken(null);
        setErrorMsg('انتهت صلاحية جلسة الدخول، يرجى تسجيل الدخول مرة ثانية.');
        return;
      }
      const data = await res.json();
      if (data.ok && Array.isArray(data.events)) {
        setEvents(data.events);
        setTotalActions(data.totalActionsCount ?? data.events.length);
        setUniqueDevices(data.uniqueDevicesCount ?? 1);
        setLastUpdated(new Date());
      }
    } catch (err) {
      console.warn('Dashboard fetch error:', err);
    } finally {
      setIsLoadingData(false);
    }
  };

  // Polling for real-time updates when authenticated
  useEffect(() => {
    if (!sessionToken) return;
    void fetchDashboardData(sessionToken);
    const interval = window.setInterval(() => {
      void fetchDashboardData(sessionToken);
    }, 4000);
    return () => window.clearInterval(interval);
  }, [sessionToken]);

  const handleLogout = () => {
    localStorage.removeItem(STORAGE_SESSION_KEY);
    setSessionToken(null);
    setStep('email');
    setOtpCode('');
  };

  const filteredEvents = useMemo(() => {
    const q = searchFilter.trim().toLowerCase();
    return events.filter((ev) => {
      if (typeFilter !== 'ALL' && ev.actionType !== typeFilter) return false;
      if (!q) return true;
      return (
        ev.operatorName.toLowerCase().includes(q) ||
        ev.operatorPhone.toLowerCase().includes(q) ||
        ev.actionSummary.toLowerCase().includes(q) ||
        ev.deviceId.toLowerCase().includes(q) ||
        ev.actionType.toLowerCase().includes(q)
      );
    });
  }, [events, searchFilter, typeFilter]);

  // If not authenticated, render Login Screen
  if (!sessionToken) {
    return (
      <div className="min-h-screen bg-slate-950 text-slate-100 flex items-center justify-center p-4 selection:bg-emerald-500 selection:text-white" dir="rtl">
        <div className="w-full max-w-md rounded-2xl bg-slate-900 border border-slate-800 p-8 shadow-2xl relative overflow-hidden">
          <div className="absolute top-0 right-0 left-0 h-1.5 bg-gradient-to-r from-emerald-500 via-sky-500 to-indigo-500" />

          {onBackToApp && (
            <button
              type="button"
              onClick={onBackToApp}
              className="absolute top-5 left-5 inline-flex items-center gap-1 text-xs text-slate-400 hover:text-white transition-colors"
            >
              <ArrowLeft className="w-3.5 h-3.5" />
              <span>البرنامج الرئيسي</span>
            </button>
          )}

          <div className="flex items-center justify-center w-12 h-12 rounded-xl bg-emerald-500/10 border border-emerald-500/20 text-emerald-400 mx-auto mb-5">
            <Shield className="w-6 h-6" />
          </div>

          <h1 className="text-xl font-bold text-center text-white mb-2">
            لوحة المتابعة والتحكم المركزية
          </h1>
          <p className="text-xs text-slate-400 text-center mb-6 leading-relaxed">
            الوصول مقيد حصرياً لمالك النظام (<span className="text-emerald-400 font-mono">{OWNER_EMAIL}</span>).
            سيتم إرسال كود تحقق مؤقت (OTP) إلى بريدك الإلكتروني لفتح الداشبورد.
          </p>

          {errorMsg && (
            <div role="alert" className="flex items-center gap-2 rounded-xl border border-red-500/30 bg-red-500/10 px-3 py-2.5 text-xs text-red-300 mb-4">
              <AlertTriangle className="w-4 h-4 shrink-0 text-red-400" />
              <span>{errorMsg}</span>
            </div>
          )}

          {debugHint && (
            <div className="rounded-xl border border-emerald-500/30 bg-emerald-500/10 px-3.5 py-2.5 text-xs text-emerald-300 mb-4 font-mono flex items-center justify-between">
              <span>{debugHint}</span>
              <button
                type="button"
                onClick={() => {
                  const match = debugHint.match(/\d{6}/);
                  if (match) setOtpCode(match[0]);
                }}
                className="text-[11px] underline text-emerald-400 hover:text-emerald-200"
              >
                تعبئة تلقائية
              </button>
            </div>
          )}

          {step === 'email' ? (
            <form onSubmit={handleRequestOtp} className="space-y-4">
              <div>
                <label className="block text-xs font-semibold text-slate-300 mb-1.5">
                  البريد الإلكتروني للمالك
                </label>
                <div className="relative">
                  <span className="absolute inset-y-0 right-0 pr-3 flex items-center pointer-events-none text-slate-500">
                    <Mail className="w-4 h-4" />
                  </span>
                  <input
                    type="email"
                    required
                    value={emailInput}
                    onChange={(e) => setEmailInput(e.target.value)}
                    placeholder={OWNER_EMAIL}
                    className="w-full rounded-xl border border-slate-700 bg-slate-950 pr-10 pl-4 py-2.5 text-xs text-white placeholder-slate-600 focus:border-emerald-500 focus:outline-none"
                  />
                </div>
              </div>

              <button
                type="submit"
                disabled={busy}
                className="w-full inline-flex items-center justify-center gap-2 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white font-bold py-2.5 text-xs transition-colors disabled:opacity-50 shadow-lg shadow-emerald-950/40"
              >
                {busy ? <RefreshCw className="w-4 h-4 animate-spin" /> : <ArrowRight className="w-4 h-4" />}
                <span>إرسال كود التحقق (OTP)</span>
              </button>
            </form>
          ) : (
            <form onSubmit={handleVerifyOtp} className="space-y-4">
              <div className="text-xs text-emerald-400 bg-emerald-950/40 border border-emerald-900/50 p-3 rounded-xl mb-2 flex items-center justify-between">
                <span>تم إرسال كود التحقق إلى بريدك.</span>
                <button
                  type="button"
                  onClick={() => setStep('email')}
                  className="text-[11px] text-slate-400 hover:text-white underline"
                >
                  تغيير البريد
                </button>
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-300 mb-1.5">
                  أدخل كود التحقق المكون من 6 أرقام
                </label>
                <div className="relative">
                  <span className="absolute inset-y-0 right-0 pr-3 flex items-center pointer-events-none text-slate-500">
                    <KeyRound className="w-4 h-4" />
                  </span>
                  <input
                    type="text"
                    required
                    maxLength={6}
                    value={otpCode}
                    onChange={(e) => setOtpCode(e.target.value)}
                    placeholder="123456"
                    className="w-full rounded-xl border border-slate-700 bg-slate-950 pr-10 pl-4 py-2.5 text-sm font-mono tracking-widest text-white placeholder-slate-600 focus:border-emerald-500 focus:outline-none"
                  />
                </div>
              </div>

              <div className="flex items-center gap-2">
                <button
                  type="submit"
                  disabled={busy}
                  className="flex-1 inline-flex items-center justify-center gap-2 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white font-bold py-2.5 text-xs transition-colors disabled:opacity-50"
                >
                  {busy ? <RefreshCw className="w-4 h-4 animate-spin" /> : <CheckCircle2 className="w-4 h-4" />}
                  <span>تحقق وفتح الداشبورد</span>
                </button>
                <button
                  type="button"
                  onClick={() => setStep('email')}
                  className="rounded-xl border border-slate-700 bg-slate-800 px-4 py-2.5 text-xs text-slate-300 hover:bg-slate-700 transition-colors"
                >
                  رجوع
                </button>
              </div>
            </form>
          )}

          <div className="mt-8 pt-4 border-t border-slate-800 flex items-center justify-between text-[11px] text-slate-500">
            <span>نظام متابعة البلاغات v{CURRENT_APP_VERSION}</span>
            <span className="flex items-center gap-1 text-emerald-500">
              <Lock className="w-3 h-3" /> مشفر ومحمي
            </span>
          </div>
        </div>
      </div>
    );
  }

  // Authenticated Dashboard View
  return (
    <div className="min-h-screen bg-slate-950 text-slate-100 p-4 md:p-8" dir="rtl">
      <div className="max-w-7xl mx-auto space-y-6">
        {/* Top Navbar */}
        <header className="flex flex-wrap items-center justify-between gap-4 bg-slate-900 border border-slate-800 rounded-2xl px-6 py-4 shadow-xl">
          <div className="flex items-center gap-3">
            <div className="flex items-center justify-center w-10 h-10 rounded-xl bg-emerald-500/10 border border-emerald-500/20 text-emerald-400">
              <Shield className="w-5 h-5" />
            </div>
            <div>
              <h1 className="text-base md:text-lg font-bold text-white flex items-center gap-2">
                <span>لوحة التحكم والمتابعة المركزية</span>
                <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-semibold bg-emerald-500/20 text-emerald-300 border border-emerald-500/30">
                  <span className="w-1.5 h-1.5 rounded-full bg-emerald-400 animate-ping" />
                  مباشر لحظي
                </span>
              </h1>
              <p className="text-xs text-slate-400">
                المالك المعتمد: <span className="text-slate-300 font-mono">{OWNER_EMAIL}</span>
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => fetchDashboardData()}
              disabled={isLoadingData}
              className="inline-flex items-center gap-1.5 rounded-xl border border-slate-700 bg-slate-800 px-3 py-2 text-xs font-semibold text-slate-200 hover:bg-slate-700 transition-colors"
              title="تحديث البيانات لحظياً"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${isLoadingData ? 'animate-spin text-emerald-400' : ''}`} />
              <span>تحديث</span>
            </button>

            {onBackToApp && (
              <button
                type="button"
                onClick={onBackToApp}
                className="inline-flex items-center gap-1.5 rounded-xl border border-sky-800/60 bg-sky-950/40 px-3 py-2 text-xs font-semibold text-sky-300 hover:bg-sky-900/40 transition-colors"
              >
                <ArrowLeft className="w-3.5 h-3.5" />
                <span>البرنامج الرئيسي</span>
              </button>
            )}

            <button
              type="button"
              onClick={handleLogout}
              className="inline-flex items-center gap-1.5 rounded-xl border border-red-500/30 bg-red-500/10 px-3 py-2 text-xs font-semibold text-red-300 hover:bg-red-500/20 transition-colors"
              title="تسجيل الخروج من لوحة التحكم"
            >
              <LogOut className="w-3.5 h-3.5" />
              <span>خروج</span>
            </button>
          </div>
        </header>

        {/* Metric Cards */}
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
          <div className="rounded-2xl bg-slate-900 border border-slate-800 p-5 shadow-lg">
            <div className="flex items-center justify-between mb-2">
              <span className="text-xs text-slate-400">الأجهزة المتصلة</span>
              <Smartphone className="w-4 h-4 text-emerald-400" />
            </div>
            <div className="text-2xl font-bold font-mono text-emerald-400">
              {uniqueDevices} جهاز
            </div>
            <div className="text-[11px] text-slate-500 mt-1">أجهزة المشغلين النشطة في الميدان</div>
          </div>

          <div className="rounded-2xl bg-slate-900 border border-slate-800 p-5 shadow-lg">
            <div className="flex items-center justify-between mb-2">
              <span className="text-xs text-slate-400">إجمالي الحركات المسجلة</span>
              <Activity className="w-4 h-4 text-sky-400" />
            </div>
            <div className="text-2xl font-bold font-mono text-white">
              {totalActions} حركة
            </div>
            <div className="text-[11px] text-slate-500 mt-1">تعديلات وإضافات البلاغات</div>
          </div>

          <div className="rounded-2xl bg-slate-900 border border-slate-800 p-5 shadow-lg">
            <div className="flex items-center justify-between mb-2">
              <span className="text-xs text-slate-400">قاعدة البيانات المركزية</span>
              <Database className="w-4 h-4 text-indigo-400" />
            </div>
            <div className="text-base font-bold text-slate-200 flex items-center gap-1.5">
              <span className="w-2 h-2 rounded-full bg-emerald-400" />
              <span>Cloud SQL متصل</span>
            </div>
            <div className="text-[11px] text-slate-500 mt-1">مزامنة فورية مشفرة</div>
          </div>

          <div className="rounded-2xl bg-slate-900 border border-slate-800 p-5 shadow-lg">
            <div className="flex items-center justify-between mb-2">
              <span className="text-xs text-slate-400">إصدار النظام المركزي</span>
              <Shield className="w-4 h-4 text-amber-400" />
            </div>
            <div className="text-2xl font-bold font-mono text-amber-300">
              v{CURRENT_APP_VERSION}
            </div>
            <div className="text-[11px] text-slate-500 mt-1">آخر تحديث: {lastUpdated ? lastUpdated.toLocaleTimeString('ar-SA') : 'الآن'}</div>
          </div>
        </div>

        {/* Live Operations Feed Section */}
        <div className="rounded-2xl bg-slate-900 border border-slate-800 p-6 shadow-xl space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h2 className="text-base font-bold text-white flex items-center gap-2">
                <span>سجل حركات المشغلين الميدانيين اللحظي</span>
                <span className="text-xs font-normal text-slate-400">
                  (يتم التحديث تلقائياً كل 4 ثوانٍ)
                </span>
              </h2>
              <p className="text-xs text-slate-400 mt-0.5">
                تتبع مباشر لأسماء المشغلين، أرقام جوالاتهم، وتفاصيل كل حركة تتم على أي نسخة من البرنامج.
              </p>
            </div>

            {/* Filter and Search */}
            <div className="flex flex-wrap items-center gap-2">
              <div className="relative min-w-[200px]">
                <Search className="w-4 h-4 text-slate-500 absolute right-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                <input
                  type="text"
                  value={searchFilter}
                  onChange={(e) => setSearchFilter(e.target.value)}
                  placeholder="بحث باسم المشغل أو الإجراء..."
                  className="w-full rounded-xl border border-slate-700 bg-slate-950 pr-9 pl-3 py-1.5 text-xs text-white placeholder-slate-500 focus:border-emerald-500 focus:outline-none"
                />
              </div>

              <select
                value={typeFilter}
                onChange={(e) => setTypeFilter(e.target.value)}
                className="rounded-xl border border-slate-700 bg-slate-950 px-3 py-1.5 text-xs text-slate-200 focus:border-emerald-500 focus:outline-none"
              >
                <option value="ALL">جميع أنواع الإجراءات</option>
                <option value="report_add">إضافة بلاغ</option>
                <option value="report_update">تعديل بلاغ</option>
                <option value="report_delete">حذف بلاغ</option>
                <option value="startup">تشغيل البرنامج</option>
                <option value="excel_import">استيراد إكسيل</option>
                <option value="settings_update">تعديل إعدادات</option>
              </select>
            </div>
          </div>

          {/* Table */}
          <div className="overflow-x-auto rounded-xl border border-slate-800">
            <table className="w-full text-right text-xs">
              <thead className="bg-slate-950 text-slate-400 border-b border-slate-800">
                <tr>
                  <th className="py-3 px-4 font-semibold">اسم المشغل</th>
                  <th className="py-3 px-4 font-semibold">رقم الجوال</th>
                  <th className="py-3 px-4 font-semibold">معرّف الجهاز</th>
                  <th className="py-3 px-4 font-semibold">تفاصيل الحركة الميدانية</th>
                  <th className="py-3 px-4 font-semibold">نوع الإجراء</th>
                  <th className="py-3 px-4 font-semibold">الإصدار</th>
                  <th className="py-3 px-4 font-semibold">وقت الحركة</th>
                  <th className="py-3 px-4 font-semibold">إجراءات</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-800/60 font-sans">
                {filteredEvents.length === 0 ? (
                  <tr>
                    <td colSpan={7} className="py-12 text-center text-slate-500">
                      {isLoadingData ? (
                        <div className="inline-flex items-center gap-2">
                          <RefreshCw className="w-4 h-4 animate-spin text-emerald-400" />
                          <span>جارِ استيراد أحدث الحركات الميدانية...</span>
                        </div>
                      ) : (
                        <div>
                          <p className="font-semibold text-slate-400">لا توجد حركات مطابقة حتى الآن</p>
                          <p className="text-[11px] text-slate-600 mt-1">
                            عندما يقوم أي مشغل بإضافة بلاغ أو تعديله على جهازه، ستظهر الحركة هنا مباشرة.
                          </p>
                        </div>
                      )}
                    </td>
                  </tr>
                ) : (
                  filteredEvents.map((ev, idx) => (
                    <tr
                      key={`${ev.deviceId}-${ev.timestamp}-${idx}`}
                      className="hover:bg-slate-800/40 transition-colors"
                    >
                      <td className="py-3 px-4 font-semibold text-white">
                        {ev.operatorName || 'مستخدم عام'}
                      </td>
                      <td className="py-3 px-4 font-mono text-slate-300 dir-ltr text-right">
                        {ev.operatorPhone || '—'}
                      </td>
                      <td className="py-3 px-4 font-mono text-[11px] text-slate-400">
                        {ev.deviceId.slice(0, 16)}...
                      </td>
                      <td className="py-3 px-4 text-slate-200 max-w-xs break-words">
                        {ev.actionSummary}
                      </td>
                      <td className="py-3 px-4">
                        <span
                          className={`inline-block px-2 py-0.5 rounded text-[10px] font-semibold ${
                            ev.actionType.includes('add')
                              ? 'bg-emerald-500/20 text-emerald-300 border border-emerald-500/30'
                              : ev.actionType.includes('update')
                              ? 'bg-sky-500/20 text-sky-300 border border-sky-500/30'
                              : ev.actionType.includes('delete')
                              ? 'bg-red-500/20 text-red-300 border border-red-500/30'
                              : 'bg-slate-800 text-slate-300 border border-slate-700'
                          }`}
                        >
                          {ev.actionType}
                        </span>
                      </td>
                      <td className="py-3 px-4 font-mono text-[11px] text-slate-400">
                        v{ev.version || CURRENT_APP_VERSION}
                      </td>
                      <td className="py-3 px-4 font-mono text-[11px] text-slate-400 whitespace-nowrap">
                        {new Date(ev.timestamp).toLocaleString('ar-SA', {
                          year: 'numeric',
                          month: 'numeric',
                          day: 'numeric',
                          hour: '2-digit',
                          minute: '2-digit',
                          second: '2-digit',
                        })}
                      </td>
                      <td className="py-3 px-4 flex items-center gap-2">
                        <button className="text-sky-400 hover:text-sky-300 p-1 rounded hover:bg-slate-800" title="تعديل">
                          <Edit3 className="w-3.5 h-3.5" />
                        </button>
                        <button className="text-emerald-400 hover:text-emerald-300 p-1 rounded hover:bg-slate-800" title="تصدير">
                          <Download className="w-3.5 h-3.5" />
                        </button>
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </div>
      </div>
    </div>
  );
};
