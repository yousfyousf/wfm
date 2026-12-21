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
import { useLanguage, type SupportedLanguage } from '../utils/i18n';
import { toProviderFacingError } from '../utils/providerError';

interface DraftColumn { name: string; type: 'text' | 'number' | 'date' | 'time' | 'image' }
interface Draft { name: string; description: string; columns: DraftColumn[] }

export function getAiTemplateCreatorCopy(language: SupportedLanguage) {
  return language === 'en'
    ? {
        title: 'Create a template with AI',
        close: 'Close',
        descriptionLabel: 'Describe the template for AI',
        descriptionPlaceholder: 'Example: valve maintenance tracker with valve name, location, inspection date, status, photo, and notes',
        upload: 'Upload Excel to build from its columns',
        design: 'Create template',
        designing: 'AI is creating your template…',
        readFileError: 'Could not read this file. Check that it is a valid Excel or CSV file.',
        connectionError: 'Could not connect to the AI service.',
        localSource: 'Created locally from the Excel column headings. Review it before saving.',
        aiSource: 'AI-generated draft. Review it before saving.',
        generateError: 'Could not create the template. Upload an Excel file or check the AI service settings.',
        templateName: 'Template name',
        text: 'Text',
        number: 'Number',
        date: 'Date',
        time: 'Time',
        image: 'Image',
        deleteColumn: 'Delete column',
        approve: 'Approve and save template',
        columnCount: 'columns',
      }
    : {
        title: 'إنشاء قالب بالذكاء الاصطناعي',
        close: 'إغلاق',
        descriptionLabel: 'صِف القالب المطلوب',
        descriptionPlaceholder: 'مثال: سجل صيانة المحابس، يتضمن اسم المحبس والموقع وتاريخ الفحص والحالة والصورة والملاحظات',
        upload: 'رفع ملف Excel لإنشاء القالب من أعمدته',
        design: 'إنشاء القالب',
        designing: 'يجري إعداد القالب…',
        readFileError: 'تعذرت قراءة الملف. تحقق من أن الملف بصيغة Excel أو CSV صالحة.',
        connectionError: 'تعذر الاتصال بخدمة الذكاء الاصطناعي.',
        localSource: 'أُنشئ القالب محليًا من عناوين أعمدة ملف Excel. راجعه قبل الحفظ.',
        aiSource: 'مسودة أُنشئت بالذكاء الاصطناعي. راجعها قبل الحفظ.',
        generateError: 'تعذر إنشاء القالب. ارفع ملف Excel أو تحقق من إعدادات خدمة الذكاء الاصطناعي.',
        templateName: 'اسم القالب',
        text: 'نص',
        number: 'رقم',
        date: 'تاريخ',
        time: 'وقت',
        image: 'صورة',
        deleteColumn: 'حذف العمود',
        approve: 'موافقة وحفظ القالب',
        columnCount: 'عمودًا',
      };
}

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
  const { language, dir } = useLanguage();
  const copy = getAiTemplateCreatorCopy(language);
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
      setError(copy.readFileError);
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
      let providerFailure: unknown = null;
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
            | { ok?: boolean; draft?: Draft; errorCode?: string; error?: string }
            | null;
          if (resp.ok && data?.ok && data.draft) {
            setDraft(data.draft);
            setSource(copy.aiSource);
            return;
          }
          providerFailure = { statusCode: resp.status, errorCode: data?.errorCode, message: data?.error };
          if (resp.status === 401 || resp.status === 429 || resp.status === 503) break;
        } catch (err) {
          // Keep transport/provider details out of the user-facing message.
          providerFailure = err;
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
        setSource(copy.localSource);
        if (providerFailure) setError(toProviderFacingError(providerFailure, copy.generateError, language === 'en'));
      } else {
        setError(toProviderFacingError(providerFailure, copy.generateError, language === 'en'));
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
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4" dir={dir}>
      <div className="w-full max-w-2xl max-h-[90vh] overflow-y-auto rounded-2xl bg-white dark:bg-slate-900 p-5 space-y-4" data-testid="ai-template-creator" lang={language}>
        <div className="flex items-center justify-between">
          <h3 className="font-extrabold flex items-center gap-2 text-slate-900 dark:text-white">
            <Sparkles className="w-5 h-5 text-violet-600" /> {copy.title}
          </h3>
          <button type="button" onClick={onClose} aria-label={copy.close}><X className="w-5 h-5" /></button>
        </div>
        <label className="block text-xs font-bold text-slate-700 dark:text-slate-200">
          {copy.descriptionLabel}
          <textarea
            value={description}
            onChange={(e) => setDescription(e.target.value)}
            rows={3}
            placeholder={copy.descriptionPlaceholder}
            dir="auto"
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
            <Upload className="w-4 h-4" /> {copy.upload}
          </button>
          {fileName && <span className="text-xs font-bold" dir="auto">{fileName} — {headers.length} {copy.columnCount}</span>}
          <button type="button" disabled={busy || (!description.trim() && !headers.length)}
            onClick={() => void generate()}
            className="inline-flex items-center gap-1.5 rounded-xl bg-violet-600 text-white px-4 py-2 text-xs font-extrabold disabled:opacity-50">
            <Sparkles className="w-4 h-4" /> {busy ? copy.designing : copy.design}
          </button>
        </div>
        {error && <p className="text-xs font-bold text-red-600">{error}</p>}
        {draft && (
          <div className="space-y-3 rounded-2xl border border-violet-300 dark:border-violet-700 p-4" data-testid="ai-template-preview">
            <p className="text-xs font-bold text-violet-700 dark:text-violet-300">{source}</p>
            <label className="block text-xs font-bold">
              {copy.templateName}
              <input dir="auto" value={draft.name} onChange={(e) => setDraft({ ...draft, name: e.target.value })}
                className="mt-1 w-full rounded-xl border border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-800 px-3 py-2 text-sm font-extrabold" />
            </label>
            <div className="space-y-1.5">
              {draft.columns.map((c, i) => (
                <div key={i} className="flex items-center gap-2">
                  <input dir="auto" value={c.name}
                    onChange={(e) => setDraft({ ...draft, columns: draft.columns.map((x, j) => (j === i ? { ...x, name: e.target.value } : x)) })}
                    className="flex-1 rounded-lg border border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-800 px-2 py-1.5 text-xs font-bold" />
                  <select value={c.type}
                    onChange={(e) => setDraft({ ...draft, columns: draft.columns.map((x, j) => (j === i ? { ...x, type: e.target.value as DraftColumn['type'] } : x)) })}
                    className="rounded-lg border border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-800 px-2 py-1.5 text-xs font-bold">
                    <option value="text">{copy.text}</option>
                    <option value="number">{copy.number}</option>
                    <option value="date">{copy.date}</option>
                    <option value="time">{copy.time}</option>
                    <option value="image">{copy.image}</option>
                  </select>
                  <button type="button" aria-label={copy.deleteColumn}
                    onClick={() => setDraft({ ...draft, columns: draft.columns.filter((_, j) => j !== i) })}>
                    <Trash2 className="w-4 h-4 text-red-500" />
                  </button>
                </div>
              ))}
            </div>
            <button type="button" disabled={!draft.columns.length} onClick={approve}
              className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-600 text-white px-4 py-2 text-xs font-extrabold disabled:opacity-50">
              <Check className="w-4 h-4" /> {copy.approve}
            </button>
          </div>
        )}
      </div>
    </div>
  );
};
