import React, { useCallback, useEffect, useState } from 'react';
import { AlertTriangle, CheckCircle2, Loader2, MessageCircle, Send } from 'lucide-react';
import {
  getJsonFromBackendEndpoints,
  patchJsonToBackendEndpoints,
  postJsonToBackendEndpoints,
} from '../utils/telemetrySync';

/**
 * Dashboard WhatsApp two-number setup:
 *  - Receiver/business number (official API): report messages are sent or
 *    forwarded TO it 1:1; the webhook queues them for review. It cannot
 *    join/read a consumer WhatsApp group (Cloud API has no group access).
 *  - Supervisor number: receives a WhatsApp alert on registration/import
 *    failure (approved template outside the 24h window).
 */
interface SettingsResponse {
  ok: boolean;
  settings?: {
    alertPhone: string;
    receiverPhone: string;
    alertsEnabled: boolean;
    dailyExportEnabled?: boolean;
    dailyExportHour?: number;
    dailyExportMinute?: number;
    lastDailyExportAt?: string;
    lastDailyExportForDate?: string;
    lastDailyExportStatus?: 'success' | 'failed';
    lastDailyExportError?: string;
    lastDailyExportCount?: number;
    monthlyExportEnabled?: boolean;
    autoRegisterEnabled?: boolean;
    confirmationsEnabled?: boolean;
    lastMonthlyExportAt?: string;
    lastMonthlyExportForMonth?: string;
    lastMonthlyExportStatus?: 'success' | 'failed';
    lastMonthlyExportError?: string;
    lastMonthlyExportCount?: number;
    lastAlertAt?: string;
    lastAlertError?: string;
  };
  connection?: {
    webhookConfigured: boolean;
    alertSendingConfigured: boolean;
    alertTemplateConfigured: boolean;
    companionConfigured?: boolean;
    telegramConfigured?: boolean;
    dailyEmailConfigured?: boolean;
    health: {
      pending: number;
      failed: number;
      imported: number;
      lastReceivedAt: string | null;
    };
    lastError: string | null;
  };
}

export const WhatsAppSettingsCard: React.FC<{ isEn: boolean }> = ({ isEn }) => {
  const [data, setData] = useState<SettingsResponse | null>(null);
  const [alertPhone, setAlertPhone] = useState('');
  const [receiverPhone, setReceiverPhone] = useState('');
  const [alertsEnabled, setAlertsEnabled] = useState(true);
  const [dailyExportEnabled, setDailyExportEnabled] = useState(false);
  const [dailyExportHour, setDailyExportHour] = useState(2);
  const [dailyExportMinute, setDailyExportMinute] = useState(0);
  const [monthlyExportEnabled, setMonthlyExportEnabled] = useState(false);
  const [autoRegisterEnabled, setAutoRegisterEnabled] = useState(true);
  const [confirmationsEnabled, setConfirmationsEnabled] = useState(true);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);

  const load = useCallback(async () => {
    const outcome = await getJsonFromBackendEndpoints<SettingsResponse>(
      '/api/dashboard/whatsapp-settings'
    );
    if (outcome.ok && outcome.data) {
      setData(outcome.data);
      setAlertPhone(outcome.data.settings?.alertPhone || '');
      setReceiverPhone(outcome.data.settings?.receiverPhone || '');
      setAlertsEnabled(outcome.data.settings?.alertsEnabled !== false);
      setDailyExportEnabled(outcome.data.settings?.dailyExportEnabled === true);
      setDailyExportHour(outcome.data.settings?.dailyExportHour === 3 ? 3 : 2);
      setDailyExportMinute(outcome.data.settings?.dailyExportMinute || 0);
      setMonthlyExportEnabled(outcome.data.settings?.monthlyExportEnabled === true);
      setAutoRegisterEnabled(outcome.data.settings?.autoRegisterEnabled !== false);
      setConfirmationsEnabled(outcome.data.settings?.confirmationsEnabled !== false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const save = async () => {
    setBusy(true);
    setNotice(null);
    try {
      const outcome = await patchJsonToBackendEndpoints<SettingsResponse>(
        '/api/dashboard/whatsapp-settings',
        { alertPhone, receiverPhone, alertsEnabled, dailyExportEnabled, dailyExportHour, dailyExportMinute, monthlyExportEnabled, autoRegisterEnabled, confirmationsEnabled }
      );
      setNotice(
        outcome.ok
          ? isEn
            ? 'WhatsApp settings saved.'
            : 'تم حفظ إعدادات واتساب.'
          : isEn
            ? 'Could not save settings.'
            : 'تعذر حفظ الإعدادات.'
      );
      await load();
    } finally {
      setBusy(false);
    }
  };

  const testAlert = async () => {
    setBusy(true);
    setNotice(null);
    try {
      const outcome = await postJsonToBackendEndpoints<{ ok: boolean; error?: string }>(
        '/api/dashboard/whatsapp-settings/test-alert',
        {}
      );
      setNotice(
        outcome.ok
          ? isEn
            ? 'Test alert sent to the supervisor number.'
            : 'تم إرسال تنبيه تجريبي إلى رقم المشرف.'
          : outcome.data?.error ||
              (isEn ? 'Test alert failed.' : 'فشل إرسال التنبيه التجريبي.')
      );
      await load();
    } finally {
      setBusy(false);
    }
  };

  const testDailyExport = async () => {
    setBusy(true);
    setNotice(null);
    try {
      const outcome = await postJsonToBackendEndpoints<{
        ok: boolean;
        error?: string;
        count?: number;
        forDate?: string;
      }>('/api/dashboard/whatsapp-settings/test-daily-export', {});
      setNotice(
        outcome.ok
          ? isEn
            ? `Daily report sent (${outcome.data?.count ?? 0} reports, ${outcome.data?.forDate ?? ''}).`
            : `تم إرسال التقرير اليومي (${outcome.data?.count ?? 0} بلاغ، ${outcome.data?.forDate ?? ''}).`
          : outcome.data?.error || (isEn ? 'Daily export failed.' : 'فشل التصدير اليومي.')
      );
      await load();
    } finally {
      setBusy(false);
    }
  };

  const testMonthlyExport = async () => {
    setBusy(true);
    setNotice(null);
    try {
      const outcome = await postJsonToBackendEndpoints<{
        ok: boolean;
        error?: string;
        count?: number;
        monthYear?: string;
      }>('/api/dashboard/whatsapp-settings/test-monthly-export', {});
      setNotice(
        outcome.ok
          ? isEn
            ? `Full-month report sent (${outcome.data?.count ?? 0} reports, ${outcome.data?.monthYear ?? ''}).`
            : `تم إرسال تقرير الشهر الكامل (${outcome.data?.count ?? 0} بلاغ، ${outcome.data?.monthYear ?? ''}).`
          : outcome.data?.error || (isEn ? 'Monthly export failed.' : 'فشل التصدير الشهري.')
      );
      await load();
    } finally {
      setBusy(false);
    }
  };

  const connection = data?.connection;
  const inputClass =
    'w-full rounded-xl border border-slate-300/80 bg-white/85 px-3 py-2 text-sm text-slate-900 focus:border-emerald-400 focus:outline-none dark:border-slate-700 dark:bg-slate-900/80 dark:text-slate-100';
  const statusRow = (label: string, ok: boolean, okText: string, badText: string) => (
    <p className="flex items-center gap-1.5 text-xs font-bold">
      {ok ? (
        <CheckCircle2 className="h-4 w-4 text-emerald-500" />
      ) : (
        <AlertTriangle className="h-4 w-4 text-amber-500" />
      )}
      <span className="text-slate-500 dark:text-slate-400">{label}:</span>
      <span className={ok ? 'text-emerald-700 dark:text-emerald-300' : 'text-amber-700 dark:text-amber-300'}>
        {ok ? okText : badText}
      </span>
    </p>
  );

  return (
    <section
      data-testid="whatsapp-settings-card"
      className="glass-surface rounded-3xl p-4 sm:p-5 space-y-4"
      aria-label={isEn ? 'WhatsApp import settings' : 'إعدادات استيراد واتساب'}
    >
      <h3 className="flex items-center gap-2 text-base font-extrabold text-slate-900 dark:text-white">
        <span className="flex h-9 w-9 items-center justify-center rounded-xl bg-gradient-to-br from-emerald-500 to-teal-600 text-white">
          <MessageCircle className="h-5 w-5" />
        </span>
        {isEn ? 'WhatsApp import & supervisor alerts' : 'استيراد واتساب وتنبيهات المشرف'}
      </h3>
      <p className="text-xs leading-relaxed text-slate-500 dark:text-slate-400">
        {isEn
          ? 'Receiver number = official business number that report messages are sent/forwarded to (1:1 webhook, reviewed before saving). Supervisor number = receives a WhatsApp alert when registration/import fails. Note: the official WhatsApp Business API cannot join or read consumer groups — forward or export group messages to the receiver number.'
          : 'رقم المستقبِل = رقم الأعمال الرسمي الذي تُرسل/تُحوَّل إليه رسائل البلاغات (Webhook فردي، وتُراجع قبل الحفظ). رقم المشرف = يستقبل تنبيه واتساب عند فشل التسجيل/الاستيراد. ملحوظة: WhatsApp Business API الرسمي لا يستطيع الانضمام إلى جروبات المستهلكين أو قراءتها — حوّل رسائل الجروب أو صدّرها إلى رقم المستقبِل.'}
      </p>

      <div className="grid gap-3 sm:grid-cols-2">
        <label className="text-xs font-extrabold text-slate-600 dark:text-slate-300">
          {isEn ? 'Supervisor alert number (international)' : 'رقم تنبيه المشرف (دولي)'}
          <input
            data-testid="whatsapp-alert-phone"
            value={alertPhone}
            onChange={(e) => setAlertPhone(e.target.value)}
            placeholder="9665xxxxxxxx"
            dir="ltr"
            className={`${inputClass} mt-1.5 text-left`}
          />
        </label>
        <label className="text-xs font-extrabold text-slate-600 dark:text-slate-300">
          {isEn ? 'Receiver / business number' : 'رقم المستقبِل / الأعمال'}
          <input
            data-testid="whatsapp-receiver-phone"
            value={receiverPhone}
            onChange={(e) => setReceiverPhone(e.target.value)}
            placeholder="9665xxxxxxxx"
            dir="ltr"
            className={`${inputClass} mt-1.5 text-left`}
          />
        </label>
      </div>

      <label className="flex cursor-pointer items-center gap-2 text-sm font-bold text-slate-700 dark:text-slate-200">
        <input
          type="checkbox"
          checked={alertsEnabled}
          onChange={(e) => setAlertsEnabled(e.target.checked)}
          className="h-4 w-4 accent-emerald-500"
        />
        {isEn
          ? 'Alert the supervisor on WhatsApp when registration/import fails'
          : 'تنبيه المشرف على واتساب عند فشل التسجيل/الاستيراد'}
      </label>

      <div className="space-y-2">
        <label className="flex cursor-pointer items-center gap-2 text-sm font-bold text-slate-700 dark:text-slate-200">
          <input
            type="checkbox"
            data-testid="whatsapp-auto-register-enabled"
            checked={autoRegisterEnabled}
            onChange={(e) => setAutoRegisterEnabled(e.target.checked)}
            className="h-4 w-4 accent-emerald-500"
          />
          {isEn
            ? 'Always-on cloud auto-registration (works even if your device is off)'
            : 'تسجيل تلقائي سحابي دائماً (يعمل حتى لو جهازك متوقف)'}
        </label>
        <label className="flex cursor-pointer items-center gap-2 text-sm font-bold text-slate-700 dark:text-slate-200">
          <input
            type="checkbox"
            data-testid="whatsapp-confirmations-enabled"
            checked={confirmationsEnabled}
            onChange={(e) => setConfirmationsEnabled(e.target.checked)}
            className="h-4 w-4 accent-emerald-500"
          />
          {isEn
            ? 'WhatsApp confirmation to supervisor after each registration'
            : 'رسالة تأكيد واتساب للمشرف بعد كل تسجيل ناجح'}
        </label>
        <p className="text-xs leading-relaxed text-slate-500 dark:text-slate-400">
          {isEn
            ? 'Confident messages are saved on the server immediately and confirmed with a summary. Doubtful/incomplete messages are NOT auto-saved: the supervisor gets a verify alert and the message waits in the import inbox.'
            : 'الرسائل الواضحة تُحفظ على السيرفر فوراً ويصل تأكيد بملخصها. الرسائل المشكوك فيها/الناقصة لا تُسجَّل تلقائياً: يصل المشرف تنبيه للتأكد وتبقى الرسالة في صندوق وارد الاستيراد.'}
        </p>
      </div>

      <div className="grid gap-1.5 rounded-2xl bg-slate-500/[0.07] p-3.5">
        {statusRow(
          isEn ? 'Webhook receiver' : 'مستقبِل Webhook',
          Boolean(connection?.webhookConfigured),
          isEn ? 'Configured' : 'مُعدّ',
          isEn ? 'Not configured (env token missing)' : 'غير مُعدّ (رمز البيئة مفقود)'
        )}
        {statusRow(
          isEn ? 'Alert sending (Cloud API)' : 'إرسال التنبيهات (Cloud API)',
          Boolean(connection?.alertSendingConfigured),
          connection?.alertTemplateConfigured
            ? isEn
              ? 'Configured with template'
              : 'مُعدّ مع قالب معتمد'
            : isEn
              ? 'Configured (text, 24h window)'
              : 'مُعدّ (نص، نافذة 24 ساعة)',
          isEn ? 'Not configured (token/phone id missing)' : 'غير مُعدّ (التوكن/معرف الرقم مفقود)'
        )}
        {statusRow(
          isEn ? 'Companion device (group notifications)' : 'الجهاز المرافق (إشعارات الجروب)',
          Boolean(connection?.companionConfigured),
          isEn ? 'Configured (device key set)' : 'مُعدّ (مفتاح الجهاز مضبوط)',
          isEn ? 'Not configured (COMPANION_DEVICE_KEY missing)' : 'غير مُعدّ (COMPANION_DEVICE_KEY مفقود)'
        )}
        {statusRow(
          isEn ? 'Telegram (free daily Excel + alerts)' : 'تيليجرام (Excel يومي وتنبيهات مجاناً)',
          Boolean(connection?.telegramConfigured),
          isEn ? 'Configured' : 'مُعدّ',
          isEn ? 'Not configured (bot token/chat id missing)' : 'غير مُعدّ (توكن البوت/معرف المحادثة مفقود)'
        )}
        {statusRow(
          isEn ? 'Daily Excel by email' : 'Excel اليومي بالبريد',
          Boolean(connection?.dailyEmailConfigured),
          isEn ? 'Configured' : 'مُعدّ',
          isEn ? 'Not configured (DAILY_EXPORT_EMAIL missing)' : 'غير مُعدّ (DAILY_EXPORT_EMAIL مفقود)'
        )}
        <p className="text-xs font-bold text-slate-500 dark:text-slate-400">
          {isEn ? 'Last import' : 'آخر استيراد'}:{' '}
          <span className="text-slate-700 dark:text-slate-200">
            {connection?.health.lastReceivedAt
              ? new Date(connection.health.lastReceivedAt).toLocaleString(isEn ? 'en-US' : 'ar-SA')
              : isEn
                ? 'None yet'
                : 'لا يوجد بعد'}
          </span>
          {connection
            ? ` · ${isEn ? 'Pending' : 'بانتظار المراجعة'}: ${connection.health.pending} · ${isEn ? 'Imported' : 'تم استيراده'}: ${connection.health.imported} · ${isEn ? 'Failed' : 'فشل'}: ${connection.health.failed}`
            : ''}
        </p>
        {(connection?.lastError || data?.settings?.lastAlertError) && (
          <p className="flex items-start gap-1.5 text-xs font-bold text-rose-600 dark:text-rose-400">
            <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
            {isEn ? 'Last error' : 'آخر خطأ'}:{' '}
            {connection?.lastError || data?.settings?.lastAlertError}
          </p>
        )}
        {data?.settings?.lastAlertAt && (
          <p className="text-xs font-bold text-slate-500 dark:text-slate-400">
            {isEn ? 'Last supervisor alert' : 'آخر تنبيه للمشرف'}:{' '}
            {new Date(data.settings.lastAlertAt).toLocaleString(isEn ? 'en-US' : 'ar-SA')}
          </p>
        )}
      </div>

      <div className="space-y-3 rounded-2xl border border-emerald-500/30 bg-emerald-500/[0.06] p-3.5">
        <h4 className="text-sm font-extrabold text-slate-800 dark:text-slate-100">
          {isEn
            ? 'Daily report «متابعة البلاغات اليومية» to supervisor WhatsApp'
            : 'التقرير اليومي «متابعة البلاغات اليومية» إلى واتساب المشرف'}
        </h4>
        <p className="text-xs leading-relaxed text-slate-500 dark:text-slate-400">
          {isEn
            ? 'Every day at the chosen Riyadh time, month-to-date reports (1st through the previous day) are exported with the usual 9 columns and sent as an Excel document. Actual WhatsApp delivery needs the Business API link and, outside the 24h window, an approved document template (WHATSAPP_EXPORT_TEMPLATE).'
            : 'كل يوم في الوقت المختار بتوقيت الرياض تُصدَّر بلاغات الشهر من أوله حتى اليوم السابق بالأعمدة التسعة المعتادة وتُرسل ملف Excel. الإرسال الفعلي يحتاج ربط WhatsApp Business API، وخارج نافذة 24 ساعة قالب مستند معتمداً (WHATSAPP_EXPORT_TEMPLATE).'}
        </p>
        <div className="flex flex-wrap items-center gap-3">
          <label className="flex cursor-pointer items-center gap-2 text-sm font-bold text-slate-700 dark:text-slate-200">
            <input
              type="checkbox"
              data-testid="whatsapp-daily-export-enabled"
              checked={dailyExportEnabled}
              onChange={(e) => setDailyExportEnabled(e.target.checked)}
              className="h-4 w-4 accent-emerald-500"
            />
            {isEn ? 'Enable daily export' : 'تفعيل التصدير اليومي'}
          </label>
          <label className="flex items-center gap-1.5 text-xs font-extrabold text-slate-600 dark:text-slate-300">
            {isEn ? 'Time (Riyadh)' : 'الوقت (الرياض)'}
            <select
              data-testid="whatsapp-daily-export-hour"
              value={dailyExportHour}
              onChange={(e) => setDailyExportHour(Number(e.target.value))}
              className="rounded-xl border border-slate-300/80 bg-white/85 px-2 py-1.5 text-sm dark:border-slate-700 dark:bg-slate-900/80"
            >
              <option value={2}>02:00</option>
              <option value={3}>03:00</option>
            </select>
            <input
              type="number"
              min={0}
              max={59}
              value={dailyExportMinute}
              onChange={(e) => setDailyExportMinute(Number(e.target.value))}
              aria-label={isEn ? 'Minute' : 'الدقيقة'}
              className="w-16 rounded-xl border border-slate-300/80 bg-white/85 px-2 py-1.5 text-sm dark:border-slate-700 dark:bg-slate-900/80"
            />
          </label>
          <button
            type="button"
            data-testid="whatsapp-daily-export-test-btn"
            onClick={() => void testDailyExport()}
            disabled={busy || !alertPhone}
            className="glass-subtle inline-flex items-center gap-1.5 rounded-2xl px-3.5 py-2 text-xs font-extrabold text-slate-700 dark:text-slate-200 disabled:opacity-50"
          >
            <Send className="h-3.5 w-3.5" />
            {isEn ? 'Send now (test)' : 'إرسال تجريبي الآن'}
          </button>
        </div>
        <p className="text-xs font-bold text-slate-500 dark:text-slate-400">
          {isEn ? 'Last daily send' : 'آخر إرسال يومي'}:{' '}
          {data?.settings?.lastDailyExportAt
            ? `${new Date(data.settings.lastDailyExportAt).toLocaleString(isEn ? 'en-US' : 'ar-SA')} · ${
                data.settings.lastDailyExportStatus === 'success'
                  ? isEn
                    ? `Success (${data.settings.lastDailyExportCount ?? 0} reports, ${data.settings.lastDailyExportForDate ?? ''})`
                    : `نجاح (${data.settings.lastDailyExportCount ?? 0} بلاغ، ${data.settings.lastDailyExportForDate ?? ''})`
                  : isEn
                    ? 'Failed'
                    : 'فشل'
              }`
            : isEn
              ? 'None yet'
              : 'لا يوجد بعد'}
        </p>
        <div className="flex flex-wrap items-center gap-3 border-t border-emerald-500/20 pt-3">
          <label className="flex cursor-pointer items-center gap-2 text-sm font-bold text-slate-700 dark:text-slate-200">
            <input
              type="checkbox"
              data-testid="whatsapp-monthly-export-enabled"
              checked={monthlyExportEnabled}
              onChange={(e) => setMonthlyExportEnabled(e.target.checked)}
              className="h-4 w-4 accent-emerald-500"
            />
            {isEn
              ? 'Month-end full report (all columns) at dawn of the 1st'
              : 'تقرير الشهر الكامل بكل الأعمدة فجر يوم 1'}
          </label>
          <button
            type="button"
            data-testid="whatsapp-monthly-export-test-btn"
            onClick={() => void testMonthlyExport()}
            disabled={busy || !alertPhone}
            className="glass-subtle inline-flex items-center gap-1.5 rounded-2xl px-3.5 py-2 text-xs font-extrabold text-slate-700 dark:text-slate-200 disabled:opacity-50"
          >
            <Send className="h-3.5 w-3.5" />
            {isEn ? 'Send last month now (test)' : 'إرسال الشهر الماضي الآن (تجريبي)'}
          </button>
        </div>
        <p className="text-xs font-bold text-slate-500 dark:text-slate-400">
          {isEn ? 'Last monthly send' : 'آخر إرسال شهري'}:{' '}
          {data?.settings?.lastMonthlyExportAt
            ? `${new Date(data.settings.lastMonthlyExportAt).toLocaleString(isEn ? 'en-US' : 'ar-SA')} · ${
                data.settings.lastMonthlyExportStatus === 'success'
                  ? isEn
                    ? `Success (${data.settings.lastMonthlyExportCount ?? 0} reports, ${data.settings.lastMonthlyExportForMonth ?? ''})`
                    : `نجاح (${data.settings.lastMonthlyExportCount ?? 0} بلاغ، ${data.settings.lastMonthlyExportForMonth ?? ''})`
                  : isEn
                    ? 'Failed'
                    : 'فشل'
              }`
            : isEn
              ? 'None yet'
              : 'لا يوجد بعد'}
        </p>
        {data?.settings?.lastMonthlyExportError && (
          <p className="flex items-start gap-1.5 text-xs font-bold text-rose-600 dark:text-rose-400">
            <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
            {data.settings.lastMonthlyExportError}
          </p>
        )}
        {data?.settings?.lastDailyExportError && (
          <p className="flex items-start gap-1.5 text-xs font-bold text-rose-600 dark:text-rose-400">
            <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
            {data.settings.lastDailyExportError}
          </p>
        )}
      </div>

      {notice && (
        <p role="status" className="rounded-2xl bg-sky-500/12 px-3.5 py-2.5 text-xs font-bold text-sky-800 dark:text-sky-300">
          {notice}
        </p>
      )}

      <div className="flex flex-wrap gap-2">
        <button
          type="button"
          data-testid="whatsapp-settings-save-btn"
          onClick={() => void save()}
          disabled={busy}
          className="inline-flex items-center gap-1.5 rounded-2xl bg-gradient-to-l from-emerald-500 to-teal-600 px-4 py-2.5 text-sm font-extrabold text-white disabled:opacity-50"
        >
          {busy && <Loader2 className="h-4 w-4 animate-spin" />}
          {isEn ? 'Save settings' : 'حفظ الإعدادات'}
        </button>
        <button
          type="button"
          data-testid="whatsapp-settings-test-btn"
          onClick={() => void testAlert()}
          disabled={busy || !alertPhone}
          className="glass-subtle inline-flex items-center gap-1.5 rounded-2xl px-4 py-2.5 text-sm font-extrabold text-slate-700 dark:text-slate-200 disabled:opacity-50"
        >
          <Send className="h-4 w-4" />
          {isEn ? 'Send test alert' : 'إرسال تنبيه تجريبي'}
        </button>
      </div>
    </section>
  );
};

export default WhatsAppSettingsCard;
