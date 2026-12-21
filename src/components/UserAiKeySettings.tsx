import React, { useCallback, useEffect, useState } from 'react';
import { ArrowDown, ArrowUp, KeyRound, Loader2, Plus, ShieldCheck, Trash2 } from 'lucide-react';
import { useLanguage } from '../utils/i18n';
import { toProviderFacingError } from '../utils/providerError';
import { getUserAiKeys, patchUserAiKeys, type UserAiKeyMetadata } from '../utils/userAiKeysClient';

const PROVIDERS = [
  { id: 'gemini', label: 'Gemini (Google AI Studio)', model: 'gemini-2.5-flash' },
  { id: 'openrouter', label: 'OpenRouter', model: 'qwen/qwen2.5-vl-72b-instruct:free' },
  { id: 'groq', label: 'Groq', model: 'meta-llama/llama-4-scout-17b-16e-instruct' },
  { id: 'mistral', label: 'Mistral', model: 'pixtral-12b-2409' },
] as const;

export default function UserAiKeySettings() {
  const { language, dir } = useLanguage();
  const isEn = language === 'en';
  const [keys, setKeys] = useState<UserAiKeyMetadata[] | null>(null);
  const [durable, setDurable] = useState<boolean | null>(null);
  const [provider, setProvider] = useState<(typeof PROVIDERS)[number]['id']>('gemini');
  const [label, setLabel] = useState('');
  const [model, setModel] = useState('');
  const [draft, setDraft] = useState('');
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');
  const [error, setError] = useState('');

  const apply = useCallback((data?: { keys?: UserAiKeyMetadata[]; durable?: boolean }) => {
    if (!data) return;
    setKeys(data.keys ?? []);
    setDurable(data.durable ?? false);
  }, []);

  const load = useCallback(async () => {
    setError('');
    const result = await getUserAiKeys();
    if (result.ok) apply(result.data);
    else setError(toProviderFacingError(result.error, isEn ? 'Could not load your AI key settings.' : 'تعذر تحميل إعدادات مفاتيح الذكاء الاصطناعي.', isEn));
  }, [apply, isEn]);

  useEffect(() => { void load(); }, [load]);

  const save = async (payload: Record<string, unknown>, successMessage: string) => {
    setBusy(true);
    setMessage('');
    setError('');
    try {
      const result = await patchUserAiKeys(payload);
      if (!result.ok) {
        setError(toProviderFacingError(result.error, isEn ? 'Could not save your AI key settings.' : 'تعذر حفظ إعدادات مفاتيح الذكاء الاصطناعي.', isEn));
        return;
      }
      apply(result.data);
      setDraft('');
      setMessage(successMessage);
    } finally {
      setBusy(false);
    }
  };

  const providerLabel = (id: string) => PROVIDERS.find((item) => item.id === id)?.label ?? id;
  const defaultModel = PROVIDERS.find((item) => item.id === provider)?.model ?? '';
  const displayDate = (value: string) => {
    const date = new Date(value);
    return Number.isNaN(date.getTime()) ? '' : date.toLocaleDateString(isEn ? 'en-GB' : 'ar-SA');
  };

  return (
    <section
      data-testid="user-ai-key-settings"
      dir={dir}
      className="rounded-lg border border-sky-200 dark:border-sky-800/70 bg-sky-50/40 dark:bg-sky-950/20 p-4 space-y-3"
    >
      <h3 className="flex items-center gap-2 text-xs font-bold text-slate-900 dark:text-slate-100">
        <KeyRound className="w-4 h-4 text-sky-600 dark:text-sky-400" />
        {isEn ? 'My AI keys for meter photos' : 'مفاتيح الذكاء الاصطناعي الشخصية لصور العدادات'}
      </h3>
      <p className="text-[11px] leading-relaxed text-slate-600 dark:text-slate-300">
        {isEn
          ? 'Your key is encrypted on the server and the secret is never shown again. The owner can see your name and key metadata (provider, label, model and last four characters). Shared use of user-added keys is paused until the global quota basis and period are defined; for now, your key is used only for your meter-number/GPS extraction requests. Consumption readings are out of scope for these models. The meter photo may be sent to the selected AI provider for processing.'
          : 'مفتاحك مشفّر على الخادم ولا يُعرض السر بعد الحفظ. يستطيع المالك رؤية اسمك والبيانات الوصفية للمفتاح (المزوّد والاسم التمييزي والموديل وآخر أربعة أحرف). استخدام مفاتيح المستخدمين بشكل مشترك متوقف حتى يتحدد أساس السقف العام وفترته؛ حاليًا يُستخدم مفتاحك في طلباتك لاستخراج رقم العداد والموقع الجغرافي فقط. قراءة الاستهلاك خارج نطاق هذه الموديلات. قد تُرسل صورة العداد إلى مزوّد الذكاء المحدد لمعالجتها.'}
      </p>

      {durable === false && (
        <p data-testid="user-ai-key-persistence-warning" className="rounded-md border border-amber-300 dark:border-amber-700 bg-amber-50 dark:bg-amber-950/40 px-2.5 py-2 text-[10px] font-semibold text-amber-900 dark:text-amber-200">
          {isEn
            ? 'No durable database is configured: these encrypted settings are on the current server only and may not survive a redeploy.'
            : 'لا تظهر قاعدة بيانات دائمة مهيأة: تُحفظ الإعدادات المشفّرة على الخادم الحالي وقد لا تبقى بعد إعادة النشر.'}
        </p>
      )}

      <div className="space-y-2">
        {keys === null ? (
          <span className="text-xs text-slate-500">{isEn ? 'Loading…' : 'جارٍ التحميل…'}</span>
        ) : keys.length === 0 ? (
          <span className="text-xs text-slate-500">{isEn ? 'No personal key added.' : 'لم تضف مفتاحاً شخصياً بعد.'}</span>
        ) : keys.map((key, index) => (
          <div key={key.id} className="flex flex-wrap items-center gap-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-white/70 dark:bg-slate-900/50 px-3 py-2 text-[11px]">
            <ShieldCheck className="w-3.5 h-3.5 text-emerald-600" />
            <span className="font-bold text-slate-900 dark:text-slate-100">
              {providerLabel(key.provider)}{key.label ? <> — <bdi dir="auto">{key.label}</bdi></> : ''}
            </span>
            {key.model && <span dir="ltr" className="text-slate-500">{key.model}</span>}
            {key.last4 && <span dir="ltr" className="font-mono text-slate-500">••••{key.last4}</span>}
            {key.addedAt && <span className="text-slate-500">{displayDate(key.addedAt)}</span>}
            <label className="ms-auto inline-flex items-center gap-1">
              <input
                type="checkbox"
                checked={key.enabled}
                disabled={busy}
                onChange={(event) => void save(
                  { aiApiKeyToggle: { id: key.id, enabled: event.target.checked } },
                  isEn ? 'Key state updated.' : 'تم تحديث حالة المفتاح.',
                )}
              />
              {isEn ? 'Enabled' : 'مفعّل'}
            </label>
            <button type="button" disabled={busy || index === 0} aria-label={isEn ? 'Move up' : 'تقديم'} onClick={() => void save({ aiApiKeyMove: { id: key.id, dir: -1 } }, isEn ? 'Key order updated.' : 'تم تحديث ترتيب المفاتيح.')} className="p-1 disabled:opacity-40">
              <ArrowUp className="w-3.5 h-3.5" />
            </button>
            <button type="button" disabled={busy || index === keys.length - 1} aria-label={isEn ? 'Move down' : 'تأخير'} onClick={() => void save({ aiApiKeyMove: { id: key.id, dir: 1 } }, isEn ? 'Key order updated.' : 'تم تحديث ترتيب المفاتيح.')} className="p-1 disabled:opacity-40">
              <ArrowDown className="w-3.5 h-3.5" />
            </button>
            <button
              type="button"
              disabled={busy}
              onClick={() => {
                if (window.confirm(isEn ? 'Delete this personal API key?' : 'هل تريد حذف مفتاح الوصول الشخصي هذا؟')) {
                  void save({ aiApiKeyRemoveId: key.id }, isEn ? 'Key deleted.' : 'تم حذف المفتاح.');
                }
              }}
              className="inline-flex items-center gap-1 text-red-600 dark:text-red-300 font-semibold"
            >
              <Trash2 className="w-3.5 h-3.5" />{isEn ? 'Delete' : 'حذف'}
            </button>
          </div>
        ))}
      </div>

      <div className="flex flex-wrap items-center gap-2">
        <select value={provider} onChange={(event) => setProvider(event.target.value as (typeof PROVIDERS)[number]['id'])} className="rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-2.5 py-2 text-[11px] text-slate-900 dark:text-white">
          {PROVIDERS.map((item) => <option key={item.id} value={item.id}>{item.label}</option>)}
        </select>
        <input value={label} dir="auto" onChange={(event) => setLabel(event.target.value)} placeholder={isEn ? 'Label (optional)' : 'اسم تمييزي (اختياري)'} className="w-32 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-2.5 py-2 text-[11px] text-slate-900 dark:text-white" />
        <input value={model} onChange={(event) => setModel(event.target.value)} placeholder={defaultModel} dir="ltr" className="min-w-[180px] flex-1 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-2.5 py-2 text-[11px] text-slate-900 dark:text-white" />
        <input
          type="password"
          autoComplete="off"
          dir="ltr"
          value={draft}
          onChange={(event) => setDraft(event.target.value)}
          onKeyDown={(event) => { if (event.key === 'Enter') event.preventDefault(); }}
          placeholder={isEn ? 'Paste API key…' : 'ألصق مفتاح الوصول…'}
          className="min-w-[200px] flex-1 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-2.5 py-2 text-[11px] text-slate-900 dark:text-white"
        />
        <button
          type="button"
          disabled={busy || draft.trim().length < 10}
          onClick={() => void save({ aiApiKeyAdd: { provider, apiKey: draft.trim(), label: label.trim(), model: model.trim() } }, isEn ? 'Key saved encrypted to your account.' : 'تم حفظ المفتاح مشفّراً في حسابك.')}
          className="inline-flex items-center gap-1 rounded-lg bg-sky-600 px-3 py-2 text-[11px] font-bold text-white disabled:opacity-50"
        >
          {busy ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Plus className="w-3.5 h-3.5" />}
          {isEn ? 'Add key' : 'إضافة مفتاح'}
        </button>
      </div>
      {message && <p dir="auto" role="status" className="text-[11px] font-semibold text-emerald-700 dark:text-emerald-300">{message}</p>}
      {error && <p dir="auto" role="alert" className="text-[11px] font-semibold text-red-700 dark:text-red-300">{error}</p>}
    </section>
  );
}
