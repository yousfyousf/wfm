import React, { useState, useEffect } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import { Shield, Mail, KeyRound, CheckCircle2, AlertTriangle, ArrowRight, Lock, ExternalLink, RefreshCw, X } from 'lucide-react';
import { CURRENT_APP_VERSION } from '../utils/versionTracker';

export const OwnerDashboardLoginView: React.FC = () => {
  const [step, setStep] = useState<'email' | 'otp' | 'success'>('email');
  const [email, setEmail] = useState('');
  const [otpCode, setOtpCode] = useState('');
  const [busy, setBusy] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [debugHint, setDebugHint] = useState<string | null>(null);

  const handleRequestOtp = async (e: React.FormEvent) => {
    e.preventDefault();
    const cleanEmail = email.trim().toLowerCase();
    if (!cleanEmail) {
      setErrorMsg('يرجى إدخال البريد الإلكتروني للمالك.');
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
        setDebugHint(`(وضع المعاينة: كود التحقق هو ${json.debugCode})`);
      }
      setStep('otp');
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'حدث خطأ غير متوقع.');
    } finally {
      setBusy(false);
    }
  };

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
        body: JSON.stringify({ email: email.trim().toLowerCase(), code: cleanCode }),
      });
      const json = await res.json();
      if (!res.ok || !json.token) {
        throw new Error(json.error || 'كود التحقق غير صحيح.');
      }
      // Redirect to secure secret dashboard route
      window.location.href = `/api/dashboard/${json.token}`;
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'فشل التحقق من الكود.');
      setBusy(false);
    }
  };

  return (
    <div className="min-h-screen bg-slate-950 text-slate-100 flex items-center justify-center p-4" dir="rtl">
      <div className="w-full max-w-md rounded-2xl bg-slate-900 border border-slate-800 p-8 shadow-2xl relative overflow-hidden">
        <div className="absolute top-0 right-0 left-0 h-1.5 bg-gradient-to-r from-emerald-500 to-sky-500" />
        
        <div className="flex items-center justify-center w-12 h-12 rounded-xl bg-emerald-500/10 border border-emerald-500/20 text-emerald-400 mx-auto mb-6">
          <Shield className="w-6 h-6" />
        </div>

        <h1 className="text-xl font-bold text-center text-white mb-2">
          لوحة تحكم مالك النظام المركزية
        </h1>
        <p className="text-xs text-slate-400 text-center mb-6">
          تسجيل الدخول الآمن عبر التحقق من بريد المالك (youssef.i.ahmed.dev@gmail.com) لمتابعة جميع الأجهزة وحركة العمليات الميدانية دون كشف بياناتك.
        </p>

        {errorMsg && (
          <div role="alert" className="flex items-center gap-2 rounded-xl border border-red-500/30 bg-red-500/10 px-3 py-2.5 text-xs text-red-300 mb-4">
            <AlertTriangle className="w-4 h-4 shrink-0 text-red-400" />
            <span>{errorMsg}</span>
          </div>
        )}

        {debugHint && (
          <div className="rounded-xl border border-amber-500/30 bg-amber-500/10 px-3 py-2 text-xs text-amber-300 mb-4 font-mono">
            {debugHint}
          </div>
        )}

        {step === 'email' ? (
          <form onSubmit={handleRequestOtp} className="space-y-4">
            <div>
              <label className="block text-xs font-semibold text-slate-300 mb-1.5">
                البريد الإلكتروني المالك (Owner Email)
              </label>
              <div className="relative">
                <span className="absolute inset-y-0 right-0 pr-3 flex items-center pointer-events-none text-slate-500">
                  <Mail className="w-4 h-4" />
                </span>
                <input
                  type="email"
                  required
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="youssef.i.ahmed.dev@gmail.com"
                  className="w-full rounded-xl border border-slate-700 bg-slate-950 pr-10 pl-4 py-2.5 text-xs text-white placeholder-slate-600 focus:border-emerald-500 focus:outline-none"
                />
              </div>
            </div>

            <button
              type="submit"
              disabled={busy}
              className="w-full inline-flex items-center justify-center gap-2 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white font-bold py-2.5 text-xs transition-colors disabled:opacity-50 shadow-lg shadow-emerald-900/20"
            >
              {busy ? <RefreshCw className="w-4 h-4 animate-spin" /> : <ArrowRight className="w-4 h-4" />}
              <span>إرسال كود التحقق (OTP) إلى بريدي</span>
            </button>
          </form>
        ) : (
          <form onSubmit={handleVerifyOtp} className="space-y-4">
            <div className="text-xs text-emerald-400 bg-emerald-950/40 border border-emerald-900/50 p-3 rounded-xl mb-2">
              تم إرسال كود التحقق المكون من 6 أرقام إلى: <strong>{email}</strong>
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-300 mb-1.5">
                كود التحقق (OTP)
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
                <span>تحقّق وفتح الداشبورد</span>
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
          <span>نظام البلاغات الميدانية v{CURRENT_APP_VERSION}</span>
          <span className="flex items-center gap-1"><Lock className="w-3 h-3 text-emerald-500" /> حماية تامة</span>
        </div>
      </div>
    </div>
  );
};
