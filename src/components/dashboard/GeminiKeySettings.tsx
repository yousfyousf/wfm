import React, { useCallback, useEffect, useState } from 'react';
import { KeyRound, Loader2, ShieldCheck, Trash2 } from 'lucide-react';
import {
  getJsonFromBackendEndpoints,
  patchJsonToBackendEndpoints,
} from '../../utils/telemetrySync';

/**
 * Owner-only Gemini API key entry (Youssef 2026-12-18 13:25).
 * The key is sent once to the server, stored encrypted in server
 * secrets, and never shown again — this card only ever displays
 * whether a key is configured and where it came from.
 */
export default function GeminiKeySettings({
  isEn,
  authHeaders,
  showToast,
}: {
  isEn: boolean;
  authHeaders: () => Record<string, string> | undefined;
  showToast: (kind: 'success' | 'error', message: string) => void;
}) {
  const [configured, setConfigured] = useState<boolean | null>(null);
  const [source, setSource] = useState<string | null>(null);
  const [draft, setDraft] = useState('');
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    const res = await getJsonFromBackendEndpoints<{
      ok?: boolean;
      settings?: { geminiKeyConfigured?: boolean; geminiKeySource?: string | null };
    }>('/api/dashboard/whatsapp-settings', { headers: authHeaders(), timeoutMs: 15_000 });
    if (res.ok && res.data?.settings) {
      setConfigured(Boolean(res.data.settings.geminiKeyConfigured));
      setSource(res.data.settings.geminiKeySource ?? null);
    }
  }, [authHeaders]);

  useEffect(() => {
    void load();
  }, [load]);

  const save = async (payload: Record<string, unknown>, successAr: string, successEn: string) => {
    setBusy(true);
    try {
      const res = await patchJsonToBackendEndpoints<{
        ok?: boolean;
        settings?: { geminiKeyConfigured?: boolean; geminiKeySource?: string | null };
      }>('/api/dashboard/whatsapp-settings', payload, {
        headers: authHeaders(),
        timeoutMs: 15_000,
      });
      if (res.ok) {
        setDraft('');
        setConfigured(Boolean(res.data?.settings?.geminiKeyConfigured));
        setSource(res.data?.settings?.geminiKeySource ?? null);
        showToast('success', isEn ? successEn : successAr);
      } else {
        showToast('error', isEn ? 'Could not save the key.' : 'تعذّر حفظ المفتاح.');
      }
    } finally {
      setBusy(false);
    }
  };

  return (
    <section
      data-testid="dashboard-gemini-key"
      className="rounded-2xl glass-surface p-4 sm:p-6 space-y-3 mt-4"
    >
      <h2 className="text-sm sm:text-base font-bold text-slate-900 dark:text-white flex items-center gap-2">
        <KeyRound className="w-5 h-5 text-sky-500" />
        <span>{isEn ? 'Gemini key for smart photo reading' : 'مفتاح Gemini للقراءة الذكية للصور'}</span>
      </h2>
      <p className="text-[11px] leading-relaxed text-slate-600 dark:text-slate-300">
        {isEn
          ? 'Paste your free Gemini API key here. It is stored encrypted in server secrets only, is never shown again after saving, and powers meter-number, flowmeter and GPS reading together with the on-device OCR. To change it, paste a new key and save.'
          : 'الصق مفتاح Gemini المجاني هنا. يُحفظ مشفّرًا في أسرار الخادم فقط، ولا يظهر أبدًا بعد الحفظ، ويشغّل قراءة رقم العداد والفلوميتر والإحداثيات مع القراءة المحلية على الجهاز. لتغييره الصق مفتاحًا جديدًا واحفظ.'}
      </p>
      <div className="text-xs flex items-center gap-2" role="status">
        {configured === null ? (
          <span className="text-slate-500">{isEn ? 'Checking…' : 'جارٍ التحقق…'}</span>
        ) : configured ? (
          <span className="inline-flex items-center gap-1 text-emerald-700 dark:text-emerald-300 font-semibold">
            <ShieldCheck className="w-4 h-4" />
            {isEn
              ? `Key configured (${source === 'dashboard' ? 'from dashboard' : 'from server secrets'}) — smart reading is on.`
              : `المفتاح مضبوط (${source === 'dashboard' ? 'من الداشبورد' : 'من أسرار الخادم'}) — القراءة الذكية تعمل.`}
          </span>
        ) : (
          <span className="text-amber-700 dark:text-amber-300 font-semibold">
            {isEn
              ? 'No key yet — photo reading uses on-device OCR only.'
              : 'لا يوجد مفتاح بعد — قراءة الصور بالمحلي فقط.'}
          </span>
        )}
      </div>
      <div className="flex flex-wrap items-center gap-2">
        <input
          type="password"
          autoComplete="off"
          dir="ltr"
          value={draft}
          onChange={(e) => setDraft(e.target.value)}
          placeholder={isEn ? 'Paste the new Gemini key…' : 'الصق مفتاح Gemini الجديد…'}
          className="flex-1 min-w-[220px] rounded-xl border border-slate-300 dark:border-slate-700 bg-white/70 dark:bg-slate-900/60 px-3 py-2 text-sm text-slate-900 dark:text-white"
        />
        <button
          type="button"
          disabled={busy || draft.trim().length < 10}
          onClick={() =>
            void save(
              { geminiApiKey: draft.trim() },
              'اتحفظ المفتاح في أسرار الخادم — القراءة الذكية تعمل الآن.',
              'Key saved to server secrets — smart reading is on.'
            )
          }
          className="inline-flex items-center gap-1 rounded-xl bg-sky-600 px-4 py-2 text-sm font-bold text-white disabled:opacity-50"
        >
          {busy ? <Loader2 className="w-4 h-4 animate-spin" /> : <KeyRound className="w-4 h-4" />}
          {isEn ? 'Save key' : 'حفظ المفتاح'}
        </button>
        {configured && source === 'dashboard' && (
          <button
            type="button"
            disabled={busy}
            onClick={() =>
              void save(
                { clearGeminiApiKey: true },
                'اتشال مفتاح الداشبورد.',
                'Dashboard key removed.'
              )
            }
            className="inline-flex items-center gap-1 rounded-xl border border-red-400/60 px-3 py-2 text-sm font-semibold text-red-600 dark:text-red-300 disabled:opacity-50"
          >
            <Trash2 className="w-4 h-4" />
            {isEn ? 'Remove' : 'إزالة'}
          </button>
        )}
      </div>
    </section>
  );
}
