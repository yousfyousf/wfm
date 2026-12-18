import React, { useRef, useState } from 'react';
import { Sparkles, Upload, X, Trash2, Check } from 'lucide-react';
import {
  buildCustomTemplateFromScratch,
  extractTemplateFromSpreadsheetBuffer,
  type PortableTemplateSchema,
} from '../utils/templateSchema';
import type { PublicSharedTemplate } from '../utils/templatesClient';
import {
  ensureOperatorSessionToken,
  getCachedOperatorTokenHeader,
  resolveApiEndpoints,
} from '../utils/telemetrySync';

interface DraftColumn { name: string; type: 'text' | 'number' | 'date' | 'time' | 'image' }
interface Draft { name: string; description: string; columns: DraftColumn[] }

/**
 * «إنشاء قالب بالذكاء» (Youssef 2026-12-18 16:23): describe the
 * template and/or upload an Excel file; his rotating free dashboard
 * keys design it on the server. Preview first — saved only on his
 * approval. Without keys, falls back to building from the Excel
 * headers locally so the button never dead-ends.
 */
export const AiTemplateCreatorModal: React.FC<{
  open: boolean;
  onClose: () => void;
  onApprove: (tpl: PublicSharedTemplate) => void;
}> = ({ open, onClose, onApprove }) => {
  const [description, setDescription] = useState('');
  const [fileName, setFileName] = useState('');
  const [headers, setHeaders] = useState<string[]>([]);
  const [localTemplate, setLocalTemplate] = useState<PortableTemplateSchema | null>(null);
  const [draft, setDraft] = useState<Draft | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [source, setSource] = useState('');
  const fileRef = useRef<HTMLInputElement>(null);
  if (!open) return null;

  const pickFile = async (file: File) => {
    setError('');
    setFileName(file.name);
    const outcome = await extractTemplateFromSpreadsheetBuffer(
      await file.arrayBuffer(),
      file.name
    );
    if (!outcome.ok || !outcome.template) {
      setError(outcome.error || 'تعذر قراءة الملف.');
      setHeaders([]);
      setLocalTemplate(null);
      return;
    }
    setHeaders(outcome.summary?.detectedHeaders ?? []);
    setLocalTemplate(outcome.template);
  };

  const generate = async () => {
    setBusy(true);
    setError('');
    setDraft(null);
    try {
      await ensureOperatorSessionToken().catch(() => null);
      let lastError = '';
      for (const endpoint of resolveApiEndpoints('/api/ai/create-template')) {
        try {
          const resp = await fetch(endpoint, {
            method: 'POST',
            headers: {
              'Content-Type': 'application/json',
              'X-Requested-With': 'XMLHttpRequest',
              ...getCachedOperatorTokenHeader(),
            },
            body: JSON.stringify({ description, headers, fileName }),
            signal: AbortSignal.timeout(45_000),
          });
          const data = (await resp.json().catch(() => null)) as
            | { ok?: boolean; draft?: Draft; provider?: string; error?: string }
            | null;
          if (resp.ok && data?.ok && data.draft) {
            setDraft(data.draft);
            setSource(`صمّمه الذكاء (${data.provider || 'مفتاح الداشبورد'}) — راجعه ووافق قبل الحفظ.`);
            return;
          }
          lastError = data?.error || lastError;
          if (resp.status === 401 || resp.status === 429 || resp.status === 503) break;
        } catch {
          lastError = 'تعذر الاتصال بخدمة الذكاء.';
        }
      }
      // Local fallback from the Excel headers — never a dead end.
      if (localTemplate) {
        const cols: DraftColumn[] = [
          ...Object.values(localTemplate.columnTitles).map((name) => ({ name, type: 'text' as const })),
          ...localTemplate.customColumns.map((c) => ({ name: c.name, type: c.type })),
        ];
        setDraft({
          name: description.trim().slice(0, 60) || localTemplate.name,
          description: localTemplate.description,
          columns: cols,
        });
        setSource(`${lastError ? `${lastError} ` : ''}اتعمل محليًا من عناوين ملف Excel — راجعه ووافق قبل الحفظ.`);
      } else {
        setError(lastError || 'تعذر إنشاء القالب — ارفع ملف Excel أو راجع مفاتيح الذكاء في الداشبورد.');
      }
    } finally {
      setBusy(false);
    }
  };

  const approve = () => {
    if (!draft || !draft.columns.length) return;
    const built = buildCustomTemplateFromScratch({
      name: draft.name.trim() || 'قالب بالذكاء',
      description: draft.description,
      mode: 'custom',
      columns: draft.columns,
    });
    onApprove({
      id: `custom_preset_ai_${Date.now()}`,
      name: built.name,
      description: built.description,
      category: built.category,
      programName: built.programName,
      columnTitles: built.columnTitles,
      customColumns: built.customColumns,
      hiddenColumns: built.hiddenColumns,
      excelStyle: built.excelStyle,
      analyticsLayout: built.analyticsLayout,
      createdByName: 'يوسف أحمد',
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
      isActive: true,
      trialsCount: 1,
    });
    onClose();
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4" dir="rtl">
      <div className="w-full max-w-2xl max-h-[90vh] overflow-y-auto rounded-2xl bg-white dark:bg-slate-900 p-5 space-y-4" data-testid="ai-template-creator">
        <div className="flex items-center justify-between">
          <h3 className="font-extrabold flex items-center gap-2 text-slate-900 dark:text-white">
            <Sparkles className="w-5 h-5 text-violet-600" /> إنشاء قالب بالذكاء
          </h3>
          <button type="button" onClick={onClose} aria-label="إغلاق"><X className="w-5 h-5" /></button>
        </div>
        <label className="block text-xs font-bold text-slate-700 dark:text-slate-200">
          اوصف القالب للذكاء
          <textarea
            value={description}
            onChange={(e) => setDescription(e.target.value)}
            rows={3}
            placeholder="مثال: قالب متابعة صيانة المحابس: اسم المحبس، الموقع، تاريخ الفحص، الحالة، صورة، ملاحظات"
            className="mt-1 w-full rounded-xl border border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-800 px-3 py-2 text-sm"
          />
        </label>
        <div className="flex flex-wrap items-center gap-2">
          <input
            ref={fileRef}
            type="file"
            accept=".xlsx,.csv"
            className="hidden"
            onChange={(e) => { const f = e.target.files?.[0]; if (f) void pickFile(f); }}
          />
          <button type="button" onClick={() => fileRef.current?.click()}
            className="inline-flex items-center gap-1.5 rounded-xl border border-sky-400 text-sky-700 dark:text-sky-300 px-3 py-2 text-xs font-bold">
            <Upload className="w-4 h-4" /> ارفع Excel يبني على أساسه
          </button>
          {fileName && <span className="text-xs font-bold">{fileName} — {headers.length} عمودًا</span>}
          <button type="button" disabled={busy || (!description.trim() && !headers.length)}
            onClick={() => void generate()}
            className="inline-flex items-center gap-1.5 rounded-xl bg-violet-600 text-white px-4 py-2 text-xs font-extrabold disabled:opacity-50">
            <Sparkles className="w-4 h-4" /> {busy ? 'الذكاء بيصمّم…' : 'صمّم القالب'}
          </button>
        </div>
        {error && <p className="text-xs font-bold text-red-600">{error}</p>}
        {draft && (
          <div className="space-y-3 rounded-2xl border border-violet-300 dark:border-violet-700 p-4" data-testid="ai-template-preview">
            <p className="text-xs font-bold text-violet-700 dark:text-violet-300">{source}</p>
            <label className="block text-xs font-bold">
              اسم القالب
              <input value={draft.name} onChange={(e) => setDraft({ ...draft, name: e.target.value })}
                className="mt-1 w-full rounded-xl border border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-800 px-3 py-2 text-sm font-extrabold" />
            </label>
            <div className="space-y-1.5">
              {draft.columns.map((c, i) => (
                <div key={i} className="flex items-center gap-2">
                  <input value={c.name}
                    onChange={(e) => setDraft({ ...draft, columns: draft.columns.map((x, j) => (j === i ? { ...x, name: e.target.value } : x)) })}
                    className="flex-1 rounded-lg border border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-800 px-2 py-1.5 text-xs font-bold" />
                  <select value={c.type}
                    onChange={(e) => setDraft({ ...draft, columns: draft.columns.map((x, j) => (j === i ? { ...x, type: e.target.value as DraftColumn['type'] } : x)) })}
                    className="rounded-lg border border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-800 px-2 py-1.5 text-xs font-bold">
                    <option value="text">نص</option>
                    <option value="number">رقم</option>
                    <option value="date">تاريخ</option>
                    <option value="time">وقت</option>
                    <option value="image">صورة</option>
                  </select>
                  <button type="button" aria-label="حذف العمود"
                    onClick={() => setDraft({ ...draft, columns: draft.columns.filter((_, j) => j !== i) })}>
                    <Trash2 className="w-4 h-4 text-red-500" />
                  </button>
                </div>
              ))}
            </div>
            <button type="button" disabled={!draft.columns.length} onClick={approve}
              className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-600 text-white px-4 py-2 text-xs font-extrabold disabled:opacity-50">
              <Check className="w-4 h-4" /> موافقة وحفظ القالب
            </button>
          </div>
        )}
      </div>
    </div>
  );
};
