import React, { useCallback, useEffect, useState } from 'react';
import { AlertTriangle, CheckCircle2, Loader2, MessageCircle, Send } from 'lucide-react';
import {
  getJsonFromBackendEndpoints,
  patchJsonToBackendEndpoints,
  postJsonToBackendEndpoints,
} from '../utils/telemetrySync';

/**
 * Free group-capture + daily-report setup (v2.0.36).
 *
 * Everything here is free: a companion app on the second phone reads the
 * WhatsApp group notifications that phone already receives, reports are
 * registered automatically, and confirmations + the daily/monthly Excel go
 * out over Telegram and/or email. The potentially-paid WhatsApp Business
 * API path was removed from the UI/settings and from sending — no business
 * number, no keys, no templates shown here. Paste/export import stays.
 */
interface SettingsResponse {
  ok: boolean;
  settings?: {
    alertPhone: string;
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
    companionGroupNames?: string[];
    dailyExportEmail?: string;
    telegramChatId?: string;
    telegramTokenConfigured?: boolean;
    companionKeyConfigured?: boolean;
    companionLastSeenAt?: string;
  };
  connection?: {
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
  const [alertsEnabled, setAlertsEnabled] = useState(true);
  const [dailyExportEnabled, setDailyExportEnabled] = useState(false);
  const [dailyExportHour, setDailyExportHour] = useState(2);
  const [dailyExportMinute, setDailyExportMinute] = useState(0);
  const [monthlyExportEnabled, setMonthlyExportEnabled] = useState(false);
  const [autoRegisterEnabled, setAutoRegisterEnabled] = useState(true);
  const [confirmationsEnabled, setConfirmationsEnabled] = useState(true);
  const [groupNames, setGroupNames] = useState('');
  const [dailyExportEmail, setDailyExportEmail] = useState('');
  const [telegramChatId, setTelegramChatId] = useState('');
  const [telegramBotToken, setTelegramBotToken] = useState('');
  const [publicUrl, setPublicUrl] = useState('');
  const [newDeviceKey, setNewDeviceKey] = useState('');
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);

  const load = useCallback(async () => {
    const outcome = await getJsonFromBackendEndpoints<SettingsResponse>(
      '/api/dashboard/whatsapp-settings'
    );
    if (outcome.ok && outcome.data) {
      setData(outcome.data);
      setAlertPhone(outcome.data.settings?.alertPhone || '');
      setAlertsEnabled(outcome.data.settings?.alertsEnabled !== false);
      setDailyExportEnabled(outcome.data.settings?.dailyExportEnabled === true);
      setDailyExportHour(outcome.data.settings?.dailyExportHour === 3 ? 3 : 2);
      setDailyExportMinute(outcome.data.settings?.dailyExportMinute || 0);
      setMonthlyExportEnabled(outcome.data.settings?.monthlyExportEnabled === true);
      setAutoRegisterEnabled(outcome.data.settings?.autoRegisterEnabled !== false);
      setConfirmationsEnabled(outcome.data.settings?.confirmationsEnabled !== false);
      setGroupNames((outcome.data.settings?.companionGroupNames || []).join('\n'));
      setDailyExportEmail(outcome.data.settings?.dailyExportEmail || '');
      setTelegramChatId(outcome.data.settings?.telegramChatId || '');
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
        {
          alertPhone, alertsEnabled, dailyExportEnabled, dailyExportHour, dailyExportMinute,
          monthlyExportEnabled, autoRegisterEnabled, confirmationsEnabled,
          companionGroupNames: groupNames.split(/\r?\n/).map((g) => g.trim()).filter(Boolean),
          dailyExportEmail, telegramChatId,
          ...(telegramBotToken.trim() ? { telegramBotToken: telegramBotToken.trim() } : {}),
        }
      );
      setNotice(
        outcome.ok
          ? isEn
            ? 'Settings saved.'
            : 'تم حفظ الإعدادات.'
          : isEn
            ? 'Could not save settings.'
            : 'تعذر حفظ الإعدادات.'
      );
      setTelegramBotToken('');
      await load();
    } finally {
      setBusy(false);
    }
  };

  const generateDeviceKey = async () => {
    setBusy(true); setNotice(null);
    try {
      const outcome = await postJsonToBackendEndpoints<{ ok: boolean; deviceKey?: string; error?: string }>(
        '/api/dashboard/whatsapp-settings/companion-key', {}
      );
      if (outcome.ok && outcome.data?.deviceKey) {
        setNewDeviceKey(outcome.data.deviceKey);
        setNotice(isEn ? 'Copy this key into the companion app now — it is shown once.' : 'انسخ هذا المفتاح الآن والصقه في التطبيق المرافق — يظهر مرة واحدة فقط.');
      } else {
        setNotice(outcome.data?.error || (isEn ? 'Could not generate the key.' : 'تعذر توليد المفتاح.'));
      }
      await load();
    } finally { setBusy(false); }
  };

  const setupTelegramWebhook = async () => {
    setBusy(true); setNotice(null);
    try {
      const outcome = await postJsonToBackendEndpoints<{ ok: boolean; error?: string }>(
        '/api/dashboard/whatsapp-settings/telegram-webhook', { publicUrl }
      );
      setNotice(outcome.ok
        ? (isEn ? 'Telegram receiving is linked.' : 'تم ربط استقبال تيليجرام بنجاح.')
        : outcome.data?.error || (isEn ? 'Telegram linking failed.' : 'فشل ربط تيليجرام.'));
      await load();
    } finally { setBusy(false); }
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
            ? 'Test alert sent on Telegram.'
            : 'تم إرسال تنبيه تجريبي على تيليجرام.'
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
  const freeChannelReady = Boolean(
    connection?.telegramConfigured || connection?.dailyEmailConfigured
  );
  const inputClass =
    'w-full rounded-xl border border-slate-300/80 bg-white/85 px-3 py-2 text-sm text-slate-900 focus:border-emerald-400 focus:outline-none dark:border-slate-700 dark:bg-slate-900/80 dark:text-slate-100';
  const statusRow = (label: string, ok: boolean) => (
    <p className="flex items-center gap-1.5 text-xs font-bold">
      {ok ? (
        <CheckCircle2 className="h-4 w-4 text-emerald-500" />
      ) : (
        <AlertTriangle className="h-4 w-4 text-amber-500" />
      )}
      <span className="text-slate-500 dark:text-slate-400">{label}:</span>
      <span className={ok ? 'text-emerald-700 dark:text-emerald-300' : 'text-amber-700 dark:text-amber-300'}>
        {ok
          ? isEn
            ? 'Ready'
            : 'جاهز'
          : isEn
            ? 'Needs one-time activation in the publishing settings'
            : 'أكمل خطوات التفعيل بالأسفل'}
      </span>
    </p>
  );

  return (
    <section
      data-testid="whatsapp-settings-card"
      className="glass-surface rounded-3xl p-4 sm:p-5 space-y-4"
      aria-label={isEn ? 'Free group capture and daily reports' : 'التقاط بلاغات الجروب والتقارير اليومية مجاناً'}
    >
      <h3 className="flex items-center gap-2 text-base font-extrabold text-slate-900 dark:text-white">
        <span className="flex h-9 w-9 items-center justify-center rounded-xl bg-gradient-to-br from-emerald-500 to-teal-600 text-white">
          <MessageCircle className="h-5 w-5" />
        </span>
        {isEn
          ? 'Group reports & daily Excel — free'
          : 'بلاغات الجروب وExcel اليومي — مجاناً'}
      </h3>
      <div className="grid gap-3 sm:grid-cols-2" data-testid="group-reports-explainer">
        <div className="rounded-2xl border border-emerald-500/30 bg-emerald-500/[0.06] p-3.5 space-y-1.5">
          <h4 className="text-sm font-extrabold text-slate-800 dark:text-slate-100">
            {isEn ? 'What are “group reports”?' : 'يعني إيه «بلاغات الجروبات»؟'}
          </h4>
          <p className="text-xs leading-relaxed text-slate-600 dark:text-slate-300">
            {isEn
              ? 'The reports people already write in your WhatsApp group. A small free companion app on the second phone reads only that group\u2019s notifications and sends clear reports here to be registered automatically. Nobody in the group changes anything, no paid WhatsApp service is used, and there is no ban risk. Unclear reports wait for your review instead of being guessed.'
              : 'هي البلاغات اللي الناس بتكتبها أصلاً في جروب واتساب. تطبيق صغير مجاني على موبايل الرقم الثاني يقرأ إشعارات الجروب اللي تحدده فقط، ويرسل البلاغ الواضح هنا فيتسجّل تلقائياً. محدش في الجروب بيغيّر حاجة، ومفيش خدمة واتساب مدفوعة ولا خطر حظر. البلاغ الناقص أو المشكوك فيه يستنى مراجعتك بدل ما البرنامج يخمّن.'}
          </p>
        </div>
        <div className="rounded-2xl border border-sky-500/30 bg-sky-500/[0.06] p-3.5 space-y-1.5">
          <h4 className="text-sm font-extrabold text-slate-800 dark:text-slate-100">
            {isEn ? 'What is the “daily Excel”?' : 'ويعني إيه «Excel اليومي»؟'}
          </h4>
          <p className="text-xs leading-relaxed text-slate-600 dark:text-slate-300">
            {isEn
              ? 'Every day at the time you choose (Riyadh time), the program builds «متابعة البلاغات اليومية» — the month\u2019s reports from day 1 through yesterday, sorted by assignment date, in the usual 9 columns — and sends it free on Telegram and/or email. At month end it sends the full month with all columns. You only set the time and where to receive it below.'
              : 'كل يوم في الوقت اللي تختاره بتوقيت الرياض، البرنامج يجهّز ملف «متابعة البلاغات اليومية»: بلاغات الشهر من يوم 1 لحد امبارح، مرتبة بتاريخ الإسناد، بالأعمدة التسعة المعتادة، ويبعته مجاناً على تيليجرام و/أو البريد. وآخر الشهر يبعت الشهر كامل بكل الأعمدة. إنت بس تظبط الوقت ومكان الاستلام بالأسفل.'}
          </p>
        </div>
      </div>
      <div className="space-y-1.5 text-xs leading-relaxed text-slate-500 dark:text-slate-400">
        <p>
          {isEn
            ? 'How it works, with no paid service at all:'
            : 'كيف يعمل، بدون أي خدمة مدفوعة:'}
        </p>
        <p>
          {isEn
            ? '1) A small companion app on the second phone reads only the WhatsApp group notifications that phone already receives, and sends report messages here. Nobody in the group changes anything, and there is no ban risk.'
            : '١) تطبيق صغير مرافق على موبايل الرقم الثاني يقرأ فقط إشعارات جروب واتساب التي تصل الموبايل أصلاً، ويرسل رسائل البلاغات إلى هنا. لا أحد في الجروب يغيّر شيئاً، ولا خطر حظر.'}
        </p>
        <p>
          {isEn
            ? '2) Clear reports are registered automatically; unclear ones wait for your review and you get an alert.'
            : '٢) البلاغ الواضح يُسجَّل تلقائياً، والبلاغ الناقص ينتظر مراجعتك ويصلك تنبيه به.'}
        </p>
        <p>
          {isEn
            ? '3) Confirmations and the daily/monthly Excel arrive on Telegram and/or email — both free. You can also paste or upload an exported chat any time from the import screen.'
            : '٣) التأكيدات وملف Excel اليومي والشهري يصلان على تيليجرام و/أو البريد — وكلاهما مجاني. وتقدر أيضاً تلصق المحادثة أو ترفع ملفها المُصدَّر في أي وقت من شاشة الاستيراد.'}
        </p>
      </div>

      <label className="block text-xs font-extrabold text-slate-600 dark:text-slate-300">
        {isEn
          ? 'Supervisor phone (links his reports to his account)'
          : 'رقم موبايل المشرف (لربط بلاغاته بحسابه)'}
        <input
          data-testid="whatsapp-alert-phone"
          value={alertPhone}
          onChange={(e) => setAlertPhone(e.target.value)}
          placeholder="9665xxxxxxxx"
          dir="ltr"
          className={`${inputClass} mt-1.5 text-left`}
        />
      </label>

      <div className="space-y-3 rounded-2xl border border-sky-500/30 bg-sky-500/[0.06] p-3.5">
        <h4 className="text-sm font-extrabold text-slate-800 dark:text-slate-100">
          {isEn ? 'Free activation (saved here, survives updates)' : 'التفعيل المجاني (يُحفظ هنا ويبقى بعد التحديثات)'}
        </h4>
        <label className="block text-xs font-extrabold text-slate-600 dark:text-slate-300">
          {isEn ? 'WhatsApp groups to capture — one exact group name per line' : 'جروبات واتساب المطلوب تسجيل بلاغاتها — اسم الجروب بالضبط، كل جروب في سطر'}
          <textarea data-testid="companion-group-names" value={groupNames} onChange={(e) => setGroupNames(e.target.value)} rows={3}
            placeholder={isEn ? 'Reports group name' : 'مثال: بلاغات الروضة'} className={`${inputClass} mt-1.5`} />
        </label>
        <div className="grid gap-3 sm:grid-cols-2">
          <label className="block text-xs font-extrabold text-slate-600 dark:text-slate-300">
            {isEn ? 'Daily Excel email' : 'بريد استلام Excel اليومي'}
            <input data-testid="daily-export-email" type="email" value={dailyExportEmail} onChange={(e) => setDailyExportEmail(e.target.value)} dir="ltr" placeholder="name@example.com" className={`${inputClass} mt-1.5 text-left`} />
          </label>
          <label className="block text-xs font-extrabold text-slate-600 dark:text-slate-300">
            {isEn ? 'Telegram chat id' : 'معرف محادثة تيليجرام'}
            <input data-testid="telegram-chat-id" value={telegramChatId} onChange={(e) => setTelegramChatId(e.target.value)} dir="ltr" placeholder="123456789" className={`${inputClass} mt-1.5 text-left`} />
          </label>
        </div>
        <label className="block text-xs font-extrabold text-slate-600 dark:text-slate-300">
          {isEn ? 'Telegram bot token (from @BotFather, stored encrypted)' : 'توكن بوت تيليجرام (من @BotFather، يُحفظ مشفّراً)'}
          <input data-testid="telegram-bot-token" type="password" autoComplete="off" value={telegramBotToken} onChange={(e) => setTelegramBotToken(e.target.value)} dir="ltr"
            placeholder={data?.settings?.telegramTokenConfigured ? (isEn ? 'Saved — leave empty to keep it' : 'محفوظ — اتركه فارغاً للإبقاء عليه') : '123456:ABC...'}
            className={`${inputClass} mt-1.5 text-left`} />
        </label>
        <p className="text-xs leading-relaxed text-slate-500 dark:text-slate-400">
          {isEn
            ? 'Telegram in 3 steps: open @BotFather, send /newbot and copy the token here; message your bot once; then save and use the test alert. For the chat id, link receiving below and send /id to the bot.'
            : 'تيليجرام في ٣ خطوات: افتح @BotFather وأرسل /newbot وانسخ التوكن هنا، ثم راسل البوت مرة واحدة، واحفظ وجرّب التنبيه التجريبي. ولمعرفة معرف المحادثة اربط الاستقبال بالأسفل وأرسل /id للبوت.'}
        </p>
        <div className="flex flex-wrap items-end gap-2">
          <label className="min-w-56 flex-1 text-xs font-extrabold text-slate-600 dark:text-slate-300">
            {isEn ? 'Published app link (for Telegram receiving)' : 'رابط البرنامج المنشور (لاستقبال تيليجرام)'}
            <input data-testid="telegram-public-url" value={publicUrl} onChange={(e) => setPublicUrl(e.target.value)} dir="ltr" placeholder="https://…" className={`${inputClass} mt-1.5 text-left`} />
          </label>
          <button type="button" data-testid="telegram-webhook-btn" onClick={() => void setupTelegramWebhook()} disabled={busy || !publicUrl.trim()}
            className="glass-subtle rounded-2xl px-3.5 py-2 text-xs font-extrabold text-slate-700 dark:text-slate-200 disabled:opacity-50">
            {isEn ? 'Link Telegram receiving' : 'ربط استقبال تيليجرام'}
          </button>
          <button type="button" data-testid="companion-key-btn" onClick={() => void generateDeviceKey()} disabled={busy}
            className="glass-subtle rounded-2xl px-3.5 py-2 text-xs font-extrabold text-slate-700 dark:text-slate-200 disabled:opacity-50">
            {data?.settings?.companionKeyConfigured
              ? (isEn ? 'Generate a new companion key' : 'توليد مفتاح مرافق جديد')
              : (isEn ? 'Generate companion key' : 'توليد مفتاح التطبيق المرافق')}
          </button>
        </div>
        {newDeviceKey && (
          <p className="break-all rounded-2xl bg-amber-500/15 px-3.5 py-2.5 text-xs font-bold text-amber-800 dark:text-amber-200" dir="ltr">{newDeviceKey}</p>
        )}
        <p className="text-xs font-bold text-slate-500 dark:text-slate-400">
          {isEn ? 'Companion last seen' : 'آخر ظهور للتطبيق المرافق'}:{' '}
          {data?.settings?.companionLastSeenAt
            ? new Date(data.settings.companionLastSeenAt).toLocaleString(isEn ? 'en-US' : 'ar-SA')
            : isEn ? 'Not connected yet' : 'لم يتصل بعد'}
        </p>
      </div>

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
            ? 'Register clear group reports automatically (works even if your device is off)'
            : 'تسجيل بلاغات الجروب الواضحة تلقائياً (يعمل حتى لو جهازك متوقف)'}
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
            ? 'Confirmation on Telegram/email after each registration'
            : 'رسالة تأكيد على تيليجرام/البريد بعد كل تسجيل ناجح'}
        </label>
        <label className="flex cursor-pointer items-center gap-2 text-sm font-bold text-slate-700 dark:text-slate-200">
          <input
            type="checkbox"
            checked={alertsEnabled}
            onChange={(e) => setAlertsEnabled(e.target.checked)}
            className="h-4 w-4 accent-emerald-500"
          />
          {isEn
            ? 'Alert me on Telegram/email when a report needs review or something fails'
            : 'تنبيهي على تيليجرام/البريد عند بلاغ يحتاج مراجعة أو حدوث مشكلة'}
        </label>
        <p className="text-xs leading-relaxed text-slate-500 dark:text-slate-400">
          {isEn
            ? 'Clear messages are saved immediately and confirmed with a summary. Doubtful/incomplete messages are NOT auto-saved: you get an alert and the message waits in the import inbox.'
            : 'الرسائل الواضحة تُحفظ فوراً ويصل تأكيد بملخصها. الرسائل المشكوك فيها/الناقصة لا تُسجَّل تلقائياً: يصلك تنبيه للتأكد وتبقى الرسالة في صندوق وارد الاستيراد.'}
        </p>
      </div>

      <div className="grid gap-1.5 rounded-2xl bg-slate-500/[0.07] p-3.5">
        {statusRow(
          isEn ? 'Companion app (group notifications)' : 'التطبيق المرافق (إشعارات الجروب)',
          Boolean(connection?.companionConfigured)
        )}
        {statusRow(
          isEn ? 'Telegram (confirmations + daily Excel, free)' : 'تيليجرام (التأكيدات وExcel اليومي، مجاناً)',
          Boolean(connection?.telegramConfigured)
        )}
        {statusRow(
          isEn ? 'Email (daily Excel attachment)' : 'البريد (Excel اليومي كمرفق)',
          Boolean(connection?.dailyEmailConfigured)
        )}
        <p className="text-xs font-bold text-slate-500 dark:text-slate-400">
          {isEn ? 'Last report received' : 'آخر بلاغ وصل'}:{' '}
          <span className="text-slate-700 dark:text-slate-200">
            {connection?.health.lastReceivedAt
              ? new Date(connection.health.lastReceivedAt).toLocaleString(isEn ? 'en-US' : 'ar-SA')
              : isEn
                ? 'None yet'
                : 'لا يوجد بعد'}
          </span>
          {connection
            ? ` · ${isEn ? 'Waiting for review' : 'بانتظار المراجعة'}: ${connection.health.pending} · ${isEn ? 'Registered' : 'تم تسجيله'}: ${connection.health.imported} · ${isEn ? 'Failed' : 'فشل'}: ${connection.health.failed}`
            : ''}
        </p>
        {(connection?.lastError || data?.settings?.lastAlertError) && (
          <p className="flex items-start gap-1.5 text-xs font-bold text-rose-600 dark:text-rose-400">
            <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
            {isEn ? 'Last problem' : 'آخر مشكلة'}:{' '}
            {connection?.lastError || data?.settings?.lastAlertError}
          </p>
        )}
      </div>

      <div className="space-y-3 rounded-2xl border border-emerald-500/30 bg-emerald-500/[0.06] p-3.5">
        <h4 className="text-sm font-extrabold text-slate-800 dark:text-slate-100">
          {isEn
            ? 'Daily report «متابعة البلاغات اليومية» on Telegram/email'
            : 'التقرير اليومي «متابعة البلاغات اليومية» على تيليجرام/البريد'}
        </h4>
        <p className="text-xs leading-relaxed text-slate-500 dark:text-slate-400">
          {isEn
            ? 'Every day at the chosen Riyadh time, the month\u2019s reports from the 1st through the previous day — sorted by assignment date, 1st first — are sent as an Excel file with the usual 9 columns, free on Telegram and/or email.'
            : 'كل يوم في الوقت المختار بتوقيت الرياض تُرسل بلاغات الشهر من أوله حتى اليوم السابق — مرتبة بتاريخ الإسناد، يوم 1 أولاً — ملف Excel بالأعمدة التسعة المعتادة، مجاناً على تيليجرام و/أو البريد.'}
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
            {isEn ? 'Enable daily report' : 'تفعيل التقرير اليومي'}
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
            disabled={busy || !freeChannelReady}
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
            disabled={busy || !freeChannelReady}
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
          disabled={busy || !connection?.telegramConfigured}
          className="glass-subtle inline-flex items-center gap-1.5 rounded-2xl px-4 py-2.5 text-sm font-extrabold text-slate-700 dark:text-slate-200 disabled:opacity-50"
        >
          <Send className="h-4 w-4" />
          {isEn ? 'Send Telegram test alert' : 'إرسال تنبيه تجريبي على تيليجرام'}
        </button>
      </div>
    </section>
  );
};

export default WhatsAppSettingsCard;
