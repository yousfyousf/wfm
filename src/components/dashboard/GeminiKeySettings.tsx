import React, { useCallback, useEffect, useState } from 'react';
import { ArrowDown, ArrowUp, KeyRound, Loader2, Plus, ShieldCheck, Trash2 } from 'lucide-react';
import {
  getJsonFromBackendEndpoints,
  patchJsonToBackendEndpoints,
} from '../../utils/telemetrySync';
import { testAiKeysVision, testBuiltInOcr, type VisionTestLine } from '../../utils/aiAssistClient';
import { toProviderFacingError } from '../../utils/providerError';

/**
 * Owner-only free AI vision keys (Youssef 2026-12-18 13:43-13:44):
 * several keys, several per provider (Gemini/OpenRouter/Groq/Mistral),
 * used in rotation with automatic switch on free-limit/failure.
 * Keys are sent once, stored encrypted in server secrets, and never
 * shown again — this card only displays provider/label/model/state.
 */
const PROVIDERS = [
  { id: 'gemini', label: 'Gemini (Google AI Studio)', model: 'gemini-2.5-flash' },
  { id: 'openrouter', label: 'OpenRouter (مجاني)', model: 'qwen/qwen2.5-vl-72b-instruct:free' },
  { id: 'groq', label: 'Groq (مجاني)', model: 'meta-llama/llama-4-scout-17b-16e-instruct' },
  { id: 'mistral', label: 'Mistral (مجاني)', model: 'pixtral-12b-2409' },
] as const;

interface AiKeyMeta {
  id: string;
  provider: string;
  label?: string;
  model?: string;
  enabled: boolean;
  addedAt?: string | null;
  last4?: string;
  decryptOk?: boolean;
}

export default function GeminiKeySettings({
  isEn,
  authHeaders,
  showToast,
}: {
  isEn: boolean;
  authHeaders: () => Record<string, string> | undefined;
  showToast: (kind: 'success' | 'error', message: string) => void;
}) {
  const [keys, setKeys] = useState<AiKeyMeta[] | null>(null);
  const [provider, setProvider] = useState<string>('gemini');
  const [draft, setDraft] = useState('');
  const [label, setLabel] = useState('');
  const [model, setModel] = useState('');
  const [busy, setBusy] = useState(false);
  const [visionTest, setVisionTest] = useState<VisionTestLine[] | null>(null);
  const [visionTestBusy, setVisionTestBusy] = useState(false);
  const [visionTestError, setVisionTestError] = useState('');
  const [keySettingsError, setKeySettingsError] = useState('');

  /** اختبار تحليل الصور بالمفاتيح والمدمج (يوسف 2026-12-18 16:58). */
  const runVisionTest = async () => {
    setVisionTestBusy(true);
    setVisionTest(null);
    setVisionTestError('');
    try {
      const [builtIn, keysRes] = await Promise.all([testBuiltInOcr(), testAiKeysVision()]);
      const lines = [builtIn, ...keysRes.lines].map((line) => line.ok ? line : ({
        ...line,
        detail: toProviderFacingError(
          line.detail,
          isEn ? 'The vision test failed. Check the image reader settings and try again.' : 'تعذر اختبار قراءة الصور. تحقق من إعداداتها وحاول مرة أخرى.',
          isEn,
        ),
      }));
      setVisionTest(lines);
      if (keysRes.error) setVisionTestError(toProviderFacingError(
        keysRes.error,
        isEn ? 'Could not complete the AI provider test.' : 'تعذر إكمال اختبار مزودي الذكاء الاصطناعي.',
        isEn,
      ));
    } catch (error) {
      setVisionTestError(toProviderFacingError(
        error,
        isEn ? 'Could not complete the AI provider test.' : 'تعذر إكمال اختبار مزودي الذكاء الاصطناعي.',
        isEn,
      ));
    } finally { setVisionTestBusy(false); }
  };

  const apply = useCallback((settings?: { aiApiKeys?: AiKeyMeta[] }) => {
    if (settings) setKeys(settings.aiApiKeys ?? []);
  }, []);

  const load = useCallback(async () => {
    setKeySettingsError('');
    try {
      const res = await getJsonFromBackendEndpoints<{
        ok?: boolean;
        settings?: { aiApiKeys?: AiKeyMeta[] };
      }>('/api/dashboard/whatsapp-settings', { headers: authHeaders(), timeoutMs: 15_000 });
      if (res.ok) apply(res.data?.settings);
      else setKeySettingsError(toProviderFacingError(res, isEn ? 'Could not load AI key settings.' : 'تعذر تحميل إعدادات مفاتيح الذكاء الاصطناعي.', isEn));
    } catch (error) {
      setKeySettingsError(toProviderFacingError(error, isEn ? 'Could not load AI key settings.' : 'تعذر تحميل إعدادات مفاتيح الذكاء الاصطناعي.', isEn));
    }
  }, [authHeaders, apply, isEn]);

  useEffect(() => {
    void load();
  }, [load]);

  const save = async (payload: Record<string, unknown>, successAr: string, successEn: string) => {
    setBusy(true);
    try {
      const res = await patchJsonToBackendEndpoints<{
        ok?: boolean;
        settings?: { aiApiKeys?: AiKeyMeta[] };
      }>('/api/dashboard/whatsapp-settings', payload, {
        headers: authHeaders(),
        timeoutMs: 15_000,
      });
      if (res.ok) {
        setDraft('');
        setKeySettingsError('');
        apply(res.data?.settings);
        showToast('success', isEn ? successEn : successAr);
      } else {
        showToast('error', toProviderFacingError(res, isEn ? 'Could not save AI key settings.' : 'تعذر حفظ إعدادات مفاتيح الذكاء الاصطناعي.', isEn));
      }
    } finally {
      setBusy(false);
    }
  };

  const providerLabel = (id: string) =>
    PROVIDERS.find((p) => p.id === id)?.label ?? id;
  const defaultModel = PROVIDERS.find((p) => p.id === provider)?.model ?? '';

  return (
    <section
      data-testid="dashboard-gemini-key"
      dir={isEn ? 'ltr' : 'rtl'}
      className="rounded-2xl glass-surface p-4 sm:p-6 space-y-3 mt-4"
    >
      <h2 className="text-sm sm:text-base font-bold text-slate-900 dark:text-white flex items-center gap-2">
        <KeyRound className="w-5 h-5 text-sky-500" />
        <span>
          {isEn
            ? 'Free AI keys for smart photo reading'
            : 'مفاتيح الذكاء المجانية للقراءة الذكية للصور'}
        </span>
      </h2>
      <p className="text-[11px] leading-relaxed text-slate-600 dark:text-slate-300">
        {isEn
          ? 'Add several free keys — even several from the same provider (e.g. multiple Google AI Studio keys). They are stored encrypted in server secrets only, never shown again, used in rotation, and the app switches automatically when one hits its free limit or fails. Order = priority.'
          : 'أضف عدة مفاتيح مجانية — حتى عدة مفاتيح من نفس المزود (مثل عدة مفاتيح Google AI Studio). تُحفظ مشفّرة في أسرار الخادم فقط ولا تظهر أبدًا بعد الحفظ، وتُستخدم بالتناوب، ويبدّل البرنامج تلقائيًا عند بلوغ حد مجاني أو فشل. الترتيب = الأولوية.'}
      </p>
      {keySettingsError && <p dir="auto" role="alert" className="text-xs font-bold text-red-700 dark:text-red-300">{keySettingsError}</p>}

      <div className="space-y-2" role="status">
        {keys === null ? (
          <span className="text-xs text-slate-500">{isEn ? 'Checking…' : 'جارٍ التحقق…'}</span>
        ) : keys.length === 0 ? (
          <span className="text-xs text-amber-700 dark:text-amber-300 font-semibold">
            {isEn
              ? 'No keys yet — photo reading uses on-device OCR only.'
              : 'لا توجد مفاتيح بعد — قراءة الصور بالمحلي فقط.'}
          </span>
        ) : (
          keys.map((k, i) => (
            <div
              key={k.id}
              className="flex flex-wrap items-center gap-2 rounded-xl border border-slate-300/60 dark:border-slate-700 px-3 py-2 text-xs"
            >
              <ShieldCheck className="w-4 h-4 text-emerald-600" />
              <span className="font-bold text-slate-900 dark:text-white">
                {i + 1}. {providerLabel(k.provider)}
                {k.label ? ` — ${k.label}` : ''}
              </span>
              <span dir="ltr" className="text-slate-500">
                {k.model || PROVIDERS.find((p) => p.id === k.provider)?.model}
              </span>
              {k.last4 ? (
                <span dir="ltr" className="font-mono text-slate-600 dark:text-slate-300">
                  ••••{k.last4}
                </span>
              ) : null}
              <span className="text-slate-500">
                {k.addedAt
                  ? `${isEn ? 'Added' : 'أُضيف'} ${new Date(k.addedAt).toLocaleDateString(isEn ? 'en-GB' : 'ar-EG')}`
                  : isEn
                    ? 'Added earlier'
                    : 'أُضيف قبل كده'}
              </span>
              <label className="inline-flex items-center gap-1 ms-auto">
                <input
                  type="checkbox"
                  checked={k.enabled}
                  disabled={busy}
                  onChange={(e) =>
                    void save(
                      { aiApiKeyToggle: { id: k.id, enabled: e.target.checked } },
                      'اتحدّثت حالة المفتاح.',
                      'Key state updated.'
                    )
                  }
                />
                {isEn ? 'Enabled' : 'مفعّل'}
              </label>
              <button
                type="button"
                disabled={busy || i === 0}
                aria-label={isEn ? 'Move up' : 'تقديم'}
                onClick={() =>
                  void save({ aiApiKeyMove: { id: k.id, dir: -1 } }, 'اتغيّر الترتيب.', 'Order updated.')
                }
                className="p-1 disabled:opacity-40"
              >
                <ArrowUp className="w-4 h-4" />
              </button>
              <button
                type="button"
                disabled={busy || i === keys.length - 1}
                aria-label={isEn ? 'Move down' : 'تأخير'}
                onClick={() =>
                  void save({ aiApiKeyMove: { id: k.id, dir: 1 } }, 'اتغيّر الترتيب.', 'Order updated.')
                }
                className="p-1 disabled:opacity-40"
              >
                <ArrowDown className="w-4 h-4" />
              </button>
              <button
                type="button"
                disabled={busy}
                onClick={() => {
                  if (
                    window.confirm(
                      isEn
                        ? `Delete this ${providerLabel(k.provider)} key${k.last4 ? ` (••••${k.last4})` : ''}?`
                        : `تحذف مفتاح ${providerLabel(k.provider)}${k.last4 ? ` اللي آخره ${k.last4}` : ''}؟`
                    )
                  )
                    void save({ aiApiKeyRemoveId: k.id }, 'اتحذف المفتاح.', 'Key deleted.')
                }}
                className="inline-flex items-center gap-1 text-red-600 dark:text-red-300 font-semibold"
              >
                <Trash2 className="w-4 h-4" />
                {isEn ? 'Delete' : 'حذف'}
              </button>
            </div>
          ))
        )}
      </div>

      <div className="flex flex-wrap items-center gap-2">
        <select
          value={provider}
          onChange={(e) => setProvider(e.target.value)}
          className="rounded-xl border border-slate-300 dark:border-slate-700 bg-white/70 dark:bg-slate-900/60 px-3 py-2 text-sm text-slate-900 dark:text-white"
        >
          {PROVIDERS.map((p) => (
            <option key={p.id} value={p.id}>
              {p.label}
            </option>
          ))}
        </select>
        <input
          type="text"
          value={label}
          dir="auto"
          onChange={(e) => setLabel(e.target.value)}
          placeholder={isEn ? 'Label (optional)' : 'اسم تمييزي (اختياري)'}
          className="w-36 rounded-xl border border-slate-300 dark:border-slate-700 bg-white/70 dark:bg-slate-900/60 px-3 py-2 text-sm text-slate-900 dark:text-white"
        />
        <input
          type="text"
          dir="ltr"
          value={model}
          onChange={(e) => setModel(e.target.value)}
          placeholder={defaultModel}
          className="w-56 rounded-xl border border-slate-300 dark:border-slate-700 bg-white/70 dark:bg-slate-900/60 px-3 py-2 text-sm text-slate-900 dark:text-white"
        />
        <input
          type="password"
          autoComplete="off"
          dir="ltr"
          value={draft}
          onChange={(e) => setDraft(e.target.value)}
          placeholder={isEn ? 'Paste the free API key…' : 'الصق المفتاح المجاني…'}
          className="flex-1 min-w-[220px] rounded-xl border border-slate-300 dark:border-slate-700 bg-white/70 dark:bg-slate-900/60 px-3 py-2 text-sm text-slate-900 dark:text-white"
        />
        <button
          type="button"
          disabled={busy || draft.trim().length < 10}
          onClick={() =>
            void save(
              {
                aiApiKeyAdd: {
                  provider,
                  apiKey: draft.trim(),
                  label: label.trim(),
                  model: model.trim(),
                },
              },
              'اتحفظ المفتاح في أسرار الخادم — القراءة الذكية تعمل بالتناوب.',
              'Key saved to server secrets — smart reading rotates across keys.'
            )
          }
          className="inline-flex items-center gap-1 rounded-xl bg-sky-600 px-4 py-2 text-sm font-bold text-white disabled:opacity-50"
        >
          {busy ? <Loader2 className="w-4 h-4 animate-spin" /> : <Plus className="w-4 h-4" />}
          {isEn ? 'Add key' : 'إضافة مفتاح'}
        </button>
      </div>
      {(keys ?? []).some((k) => k.decryptOk === false) && (
        <p className="mt-3 rounded-xl border border-red-400/60 bg-red-50 dark:bg-red-500/10 px-3 py-2 text-xs font-bold text-red-800 dark:text-red-200" data-testid="ai-keys-decrypt-warning">
          {isEn
            ? 'A saved key cannot be decrypted after the server secret changes (Gemini environment key rotation). Delete it and add it again here to restore API-based reading.'
            : 'تنبيه: مفتاح محفوظ لا يمكن فك تشفيره بعد تغيير سر الخادم (تدوير مفتاح Gemini البيئي) — احذفه وأعد إدخاله هنا حتى تعمل القراءة بالـAPI.'}
        </p>
      )}
      <div className="mt-4 border-t border-slate-200 dark:border-slate-700 pt-3 space-y-2">
        <button
          type="button"
          disabled={visionTestBusy}
          onClick={() => void runVisionTest()}
          className="inline-flex items-center gap-1.5 rounded-xl bg-fuchsia-600 px-4 py-2 text-sm font-bold text-white disabled:opacity-50"
          data-testid="ai-vision-test"
        >
          {visionTestBusy ? <Loader2 className="w-4 h-4 animate-spin" /> : <ShieldCheck className="w-4 h-4" />}
          {visionTestBusy
            ? isEn ? 'Testing image analysis…' : 'جارٍ اختبار تحليل الصور…'
            : isEn ? 'Test image analysis: keys + built-in' : 'اختبار تحليل الصور: المفاتيح + المدمج'}
        </button>
        <p className="text-[11px] text-slate-500">
          {isEn
            ? 'Generates a test meter image with a known number (12345678) and reads it with the built-in model and each added key separately — without revealing any key.'
            : 'يولّد صورة عداد اختبار برقم معروف (12345678) ويقرأها بالمدمج داخل البرنامج وبكل مفتاح مضاف على حدة — دون إظهار أي مفتاح.'}
        </p>
        {visionTestError && <div dir="auto" className="text-xs font-bold text-red-600 dark:text-red-400">{visionTestError}</div>}
        {visionTest && (
          <ul className="space-y-1 text-xs font-bold" data-testid="ai-vision-test-results">
            {visionTest.map((line, i) => (
              <li key={i} dir="auto" className={line.ok ? 'text-emerald-700 dark:text-emerald-300' : 'text-red-600 dark:text-red-400'}>
                {line.ok ? '✓' : '✗'} {line.label}: {line.detail}
              </li>
            ))}
          </ul>
        )}
      </div>
    </section>
  );
}
