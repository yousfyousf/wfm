import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  ClipboardPaste,
  FileUp,
  Inbox,
  Loader2,
  MessageCircle,
  X,
} from 'lucide-react';
import type { ReportRecord } from '../utils/reportLogic';
import {
  parseWhatsAppImportText,
  parseWhatsAppMessage,
  parsedToReportRecord,
  WHATSAPP_FORMAT_EXAMPLE_AR,
  WHATSAPP_FORMAT_EXAMPLE_EN,
  type ParsedWhatsAppReport,
} from '../utils/whatsappImport';
import {
  fetchWhatsAppImports,
  markWhatsAppImport,
  type WhatsAppImportHealth,
  type WhatsAppImportItem,
} from '../utils/socialClient';

/**
 * WhatsApp import review: paste/export text or official-webhook inbox,
 * preview parsed reports, edit uncertain fields, then import selected.
 * Nothing becomes a report without this explicit approval step.
 */
export const WhatsAppImportModal: React.FC<{
  isOpen: boolean;
  isEn: boolean;
  operatorName: string;
  operatorPhone: string;
  onClose: () => void;
  onImport: (records: ReportRecord[]) => void;
}> = ({ isOpen, isEn, operatorName, operatorPhone, onClose, onImport }) => {
  const [tab, setTab] = useState<'paste' | 'inbox' | 'log'>('paste');
  const [rawText, setRawText] = useState('');
  const [parsed, setParsed] = useState<ParsedWhatsAppReport[]>([]);
  const [selected, setSelected] = useState<Set<number>>(new Set());
  const [inbox, setInbox] = useState<WhatsAppImportItem[]>([]);
  const [health, setHealth] = useState<WhatsAppImportHealth | null>(null);
  const [loadingInbox, setLoadingInbox] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const [sourceIds, setSourceIds] = useState<Map<number, string>>(new Map());

  const loadInbox = useCallback(async () => {
    setLoadingInbox(true);
    try {
      const res = await fetchWhatsAppImports();
      if (res.ok) {
        setInbox(res.items);
        setHealth(res.health || null);
      } else {
        setNotice(
          isEn
            ? 'Could not load the WhatsApp inbox (connection or permission).'
            : 'تعذر تحميل صندوق وارد واتساب (اتصال أو صلاحية).'
        );
      }
    } finally {
      setLoadingInbox(false);
    }
  }, [isEn]);

  useEffect(() => {
    if (isOpen) void loadInbox();
  }, [isOpen, loadInbox]);

  const staleImport = useMemo(() => {
    if (!health?.configured || !health.lastReceivedAt) return false;
    return Date.now() - Date.parse(health.lastReceivedAt) > 48 * 60 * 60 * 1000;
  }, [health]);

  if (!isOpen) return null;

  const runParse = (text: string) => {
    const results = parseWhatsAppImportText(text);
    setParsed(results);
    setSourceIds(new Map());
    setSelected(
      new Set(results.map((r, idx) => (r.needsReview ? -1 : idx)).filter((idx) => idx >= 0))
    );
    setNotice(
      results.length === 0
        ? isEn
          ? 'No report messages could be understood. Check the expected format below.'
          : 'تعذر فهم أي رسالة بلاغ. راجع شكل البيانات المتوقع بالأسفل.'
        : null
    );
  };

  const parseInboxItem = (item: WhatsAppImportItem) => {
    const result = parseWhatsAppMessage(item.text, {
      senderName: item.senderName || item.from,
      sentAt: item.receivedAt,
    });
    setParsed([result]);
    setSourceIds(new Map([[0, item.id]]));
    setSelected(new Set(result.needsReview ? [] : [0]));
    setTab('paste');
  };

  const updateDraft = (idx: number, field: keyof ParsedWhatsAppReport['draft'], value: string) => {
    setParsed((prev) =>
      prev.map((item, i) =>
        i === idx ? { ...item, draft: { ...item.draft, [field]: value } } : item
      )
    );
  };

  const confirmImport = async () => {
    const chosen = parsed.filter((_, idx) => selected.has(idx));
    if (chosen.length === 0) return;
    const records = chosen.map((item) =>
      parsedToReportRecord(item, { name: operatorName, phone: operatorPhone })
    );
    onImport(records);
    for (const [idx, sourceId] of sourceIds.entries()) {
      if (selected.has(idx)) void markWhatsAppImport(sourceId, 'imported');
    }
    onClose();
  };

  const inputClass =
    'w-full rounded-xl border border-slate-300/80 bg-white/85 px-2.5 py-1.5 text-xs text-slate-900 focus:border-emerald-400 focus:outline-none dark:border-slate-700 dark:bg-slate-900/80 dark:text-slate-100';

  return (
    <div
      data-testid="whatsapp-import-modal"
      className="fixed inset-0 z-50 flex items-end justify-center bg-slate-950/70 backdrop-blur-sm sm:items-center sm:p-4"
      role="dialog"
      aria-modal="true"
      aria-label={isEn ? 'Import from WhatsApp' : 'الاستيراد من واتساب'}
      onClick={onClose}
    >
      <div
        className="glass-surface max-h-[94dvh] w-full max-w-2xl overflow-y-auto rounded-t-3xl p-4 sm:rounded-3xl sm:p-5"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="mb-3 flex items-center justify-between gap-2">
          <h3 className="flex items-center gap-2 text-base font-extrabold text-slate-900 dark:text-white">
            <span className="flex h-9 w-9 items-center justify-center rounded-xl bg-gradient-to-br from-emerald-500 to-teal-600 text-white">
              <MessageCircle className="h-5 w-5" />
            </span>
            {isEn ? 'Import reports from WhatsApp' : 'استيراد البلاغات من واتساب'}
          </h3>
          <button
            type="button"
            onClick={onClose}
            aria-label={isEn ? 'Close' : 'إغلاق'}
            className="rounded-xl p-2 text-slate-500 hover:bg-slate-500/10 dark:text-slate-300"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        {(health?.failed || staleImport) ? (
          <div
            data-testid="whatsapp-import-alert"
            role="alert"
            className="mb-3 flex items-start gap-2 rounded-2xl border border-amber-400/50 bg-amber-500/12 px-3.5 py-2.5 text-xs font-bold text-amber-800 dark:text-amber-300"
          >
            <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
            <span>
              {health && health.failed > 0
                ? isEn
                  ? `${health.failed} WhatsApp import failure(s) in the log — check the Log tab.`
                  : `يوجد ${health.failed} فشل في سجل استيراد واتساب — راجع تبويب السجل.`
                : isEn
                  ? 'No WhatsApp messages received for over 48 hours — import may have stopped.'
                  : 'لم تصل رسائل واتساب منذ أكثر من 48 ساعة — قد يكون الاستيراد متوقفاً.'}
            </span>
          </div>
        ) : null}

        <div className="mb-3 grid grid-cols-3 gap-2" role="tablist">
          {(
            [
              { id: 'paste', label: isEn ? 'Paste / export' : 'لصق / تصدير', icon: ClipboardPaste },
              {
                id: 'inbox',
                label: `${isEn ? 'Webhook inbox' : 'صندوق الوارد'}${health?.pending ? ` (${health.pending})` : ''}`,
                icon: Inbox,
              },
              { id: 'log', label: isEn ? 'Import log' : 'سجل الاستيراد', icon: FileUp },
            ] as const
          ).map((item) => {
            const Icon = item.icon;
            return (
              <button
                key={item.id}
                type="button"
                role="tab"
                aria-selected={tab === item.id}
                data-testid={`whatsapp-import-tab-${item.id}`}
                onClick={() => setTab(item.id)}
                className={`flex items-center justify-center gap-1.5 rounded-2xl px-2 py-2.5 text-xs font-extrabold ${
                  tab === item.id
                    ? 'bg-gradient-to-l from-emerald-500 to-teal-600 text-white shadow'
                    : 'glass-subtle text-slate-700 dark:text-slate-200'
                }`}
              >
                <Icon className="h-4 w-4" />
                {item.label}
              </button>
            );
          })}
        </div>

        {notice && (
          <p role="alert" className="mb-3 rounded-2xl bg-rose-500/12 px-3.5 py-2.5 text-xs font-bold text-rose-700 dark:text-rose-300">
            {notice}
          </p>
        )}

        {tab === 'paste' && (
          <div className="space-y-3">
            <textarea
              data-testid="whatsapp-import-textarea"
              value={rawText}
              onChange={(e) => setRawText(e.target.value)}
              rows={7}
              placeholder={
                isEn
                  ? 'Paste WhatsApp messages here, or upload an exported chat .txt…'
                  : 'الصق رسائل واتساب هنا، أو ارفع ملف محادثة مُصدّرة .txt…'
              }
              className={`${inputClass} resize-y text-sm leading-relaxed`}
            />
            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                data-testid="whatsapp-import-parse-btn"
                onClick={() => runParse(rawText)}
                disabled={!rawText.trim()}
                className="rounded-2xl bg-gradient-to-l from-emerald-500 to-teal-600 px-4 py-2.5 text-sm font-extrabold text-white disabled:opacity-50"
              >
                {isEn ? 'Analyze messages' : 'تحليل الرسائل'}
              </button>
              <label className="glass-subtle inline-flex cursor-pointer items-center gap-1.5 rounded-2xl px-4 py-2.5 text-sm font-extrabold text-slate-700 dark:text-slate-200">
                <FileUp className="h-4 w-4" />
                {isEn ? 'Upload exported .txt' : 'رفع محادثة مُصدّرة .txt'}
                <input
                  type="file"
                  accept=".txt,text/plain"
                  className="hidden"
                  onChange={async (e) => {
                    const file = e.target.files?.[0];
                    e.target.value = '';
                    if (!file) return;
                    const text = await file.text();
                    setRawText(text);
                    runParse(text);
                  }}
                />
              </label>
            </div>
            <details className="rounded-2xl bg-slate-500/[0.07] p-3 text-xs leading-relaxed text-slate-600 dark:text-slate-300">
              <summary className="cursor-pointer font-extrabold">
                {isEn ? 'Expected message format' : 'شكل البيانات المتوقع'}
              </summary>
              <pre className="mt-2 whitespace-pre-wrap rounded-xl bg-slate-950/85 p-3 font-mono text-[11px] leading-relaxed text-emerald-200" dir={isEn ? 'ltr' : 'rtl'}>
                {isEn ? WHATSAPP_FORMAT_EXAMPLE_EN : WHATSAPP_FORMAT_EXAMPLE_AR}
              </pre>
              <p className="mt-2">
                {isEn
                  ? 'Labels are flexible (Arabic or English). Messages missing a work order or location are flagged for review and never saved automatically.'
                  : 'التسميات مرنة (عربي أو إنجليزي). الرسائل الناقصة لأمر العمل أو الموقع تُعلَّم للمراجعة ولا تُحفظ تلقائياً أبداً.'}
              </p>
            </details>
          </div>
        )}

        {tab === 'inbox' && (
          <div className="space-y-2" data-testid="whatsapp-import-inbox">
            {loadingInbox ? (
              <p className="flex items-center gap-2 py-6 text-sm text-slate-500">
                <Loader2 className="h-4 w-4 animate-spin" />
                {isEn ? 'Loading inbox…' : 'جاري تحميل صندوق الوارد…'}
              </p>
            ) : inbox.filter((i) => i.status === 'pending').length === 0 ? (
              <p className="py-6 text-center text-sm text-slate-500 dark:text-slate-400">
                {health?.configured
                  ? isEn
                    ? 'No pending WhatsApp messages.'
                    : 'لا رسائل واتساب بانتظار المراجعة.'
                  : isEn
                    ? 'Webhook is not configured yet. Messages sent to the official business number will appear here once WHATSAPP_WEBHOOK_VERIFY_TOKEN is set (see docs).'
                    : 'الـWebhook غير مُعدّ بعد. الرسائل المرسلة إلى رقم الأعمال الرسمي ستظهر هنا بعد ضبط WHATSAPP_WEBHOOK_VERIFY_TOKEN (راجع التوثيق).'}
              </p>
            ) : (
              inbox
                .filter((i) => i.status === 'pending')
                .map((item) => (
                  <article key={item.id} className="glass-subtle rounded-2xl p-3 text-xs">
                    <p className="font-extrabold text-slate-800 dark:text-slate-100">
                      {item.senderName || item.from}
                      <span className="font-mono-num ms-2 font-semibold text-slate-400">
                        {new Date(item.receivedAt).toLocaleString(isEn ? 'en-US' : 'ar-SA')}
                      </span>
                    </p>
                    <p className="mt-1 whitespace-pre-line leading-relaxed text-slate-600 dark:text-slate-300">
                      {item.text}
                    </p>
                    <div className="mt-2 flex gap-2">
                      <button
                        type="button"
                        onClick={() => parseInboxItem(item)}
                        className="rounded-xl bg-emerald-500 px-3 py-1.5 font-extrabold text-white"
                      >
                        {isEn ? 'Review & import' : 'مراجعة واستيراد'}
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          void markWhatsAppImport(item.id, 'rejected').then(loadInbox);
                        }}
                        className="rounded-xl bg-rose-500/15 px-3 py-1.5 font-extrabold text-rose-700 dark:text-rose-300"
                      >
                        {isEn ? 'Reject' : 'رفض'}
                      </button>
                    </div>
                  </article>
                ))
            )}
          </div>
        )}

        {tab === 'log' && (
          <div className="space-y-2" data-testid="whatsapp-import-log">
            <p className="text-xs font-bold text-slate-500 dark:text-slate-400">
              {isEn ? 'Connection' : 'حالة الربط'}:{' '}
              {health?.configured
                ? isEn
                  ? 'Webhook configured'
                  : 'Webhook مُعدّ'
                : isEn
                  ? 'Webhook not configured'
                  : 'Webhook غير مُعدّ'}
              {health?.lastReceivedAt
                ? ` · ${isEn ? 'Last import' : 'آخر استيراد'}: ${new Date(health.lastReceivedAt).toLocaleString(isEn ? 'en-US' : 'ar-SA')}`
                : ''}
            </p>
            {inbox.length === 0 ? (
              <p className="py-6 text-center text-sm text-slate-500">
                {isEn ? 'Import log is empty.' : 'سجل الاستيراد فارغ.'}
              </p>
            ) : (
              inbox.map((item) => (
                <div
                  key={item.id}
                  className="flex items-start gap-2 rounded-2xl bg-slate-500/[0.07] px-3 py-2.5 text-xs"
                >
                  {item.status === 'failed' ? (
                    <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-rose-500" />
                  ) : (
                    <CheckCircle2
                      className={`mt-0.5 h-4 w-4 shrink-0 ${
                        item.status === 'imported' ? 'text-emerald-500' : 'text-slate-400'
                      }`}
                    />
                  )}
                  <div className="min-w-0 flex-1">
                    <p className="font-bold text-slate-700 dark:text-slate-200">
                      {item.status === 'failed'
                        ? item.error || (isEn ? 'Import failed' : 'فشل الاستيراد')
                        : `${item.senderName || item.from} — ${item.text.slice(0, 90)}`}
                    </p>
                    <p className="font-mono-num text-[10px] text-slate-400">
                      {new Date(item.receivedAt).toLocaleString(isEn ? 'en-US' : 'ar-SA')} ·{' '}
                      {item.status}
                    </p>
                  </div>
                </div>
              ))
            )}
          </div>
        )}

        {/* Parsed preview + review */}
        {parsed.length > 0 && tab === 'paste' && (
          <div className="mt-4 space-y-3" data-testid="whatsapp-import-preview">
            <h4 className="text-sm font-extrabold text-slate-800 dark:text-slate-100">
              {isEn
                ? `Preview (${parsed.length}) — review before saving`
                : `المعاينة (${parsed.length}) — راجع قبل الحفظ`}
            </h4>
            {parsed.map((item, idx) => (
              <article
                key={idx}
                data-testid={`whatsapp-parsed-${idx}`}
                className={`rounded-2xl border p-3 ${
                  item.needsReview
                    ? 'border-amber-400/60 bg-amber-500/[0.07]'
                    : 'border-emerald-400/50 bg-emerald-500/[0.06]'
                }`}
              >
                <label className="flex cursor-pointer items-center gap-2 text-xs font-extrabold text-slate-800 dark:text-slate-100">
                  <input
                    type="checkbox"
                    checked={selected.has(idx)}
                    onChange={(e) => {
                      setSelected((prev) => {
                        const next = new Set(prev);
                        if (e.target.checked) next.add(idx);
                        else next.delete(idx);
                        return next;
                      });
                    }}
                    className="h-4 w-4 accent-emerald-500"
                  />
                  {item.draft.workOrder || (isEn ? 'No work order' : 'بدون أمر عمل')}
                  <span
                    className={`rounded-full px-2 py-0.5 text-[10px] font-extrabold ${
                      item.needsReview
                        ? 'bg-amber-500/20 text-amber-700 dark:text-amber-300'
                        : 'bg-emerald-500/20 text-emerald-700 dark:text-emerald-300'
                    }`}
                  >
                    {item.needsReview
                      ? isEn
                        ? `Needs review (${Math.round(item.confidence * 100)}%)`
                        : `يحتاج مراجعة (${Math.round(item.confidence * 100)}%)`
                      : isEn
                        ? `Confident (${Math.round(item.confidence * 100)}%)`
                        : `واضح (${Math.round(item.confidence * 100)}%)`}
                  </span>
                  {item.senderName && (
                    <span className="font-semibold text-slate-400">{item.senderName}</span>
                  )}
                </label>
                <div className="mt-2 grid grid-cols-2 gap-2 sm:grid-cols-4">
                  {(
                    [
                      ['workOrder', isEn ? 'Work order' : 'أمر العمل'],
                      ['location', isEn ? 'Location' : 'الموقع'],
                      ['reportType', isEn ? 'Type' : 'النوع'],
                      ['contractor', isEn ? 'Contractor' : 'المقاول'],
                    ] as const
                  ).map(([field, label]) => (
                    <label key={field} className="text-[10px] font-bold text-slate-500 dark:text-slate-400">
                      {label}
                      <input
                        value={item.draft[field]}
                        onChange={(e) => updateDraft(idx, field, e.target.value)}
                        className={`${inputClass} mt-1`}
                      />
                    </label>
                  ))}
                </div>
                {item.draft.reportIssue && (
                  <p className="mt-2 text-xs leading-relaxed text-slate-600 dark:text-slate-300">
                    {item.draft.reportIssue}
                  </p>
                )}
              </article>
            ))}
            <button
              type="button"
              data-testid="whatsapp-import-confirm-btn"
              onClick={() => void confirmImport()}
              disabled={selected.size === 0}
              className="w-full rounded-2xl bg-gradient-to-l from-emerald-500 to-teal-600 px-4 py-3 text-sm font-extrabold text-white shadow disabled:opacity-50"
            >
              {isEn
                ? `Import selected (${selected.size}) as reports`
                : `استيراد المحدد (${selected.size}) كبلاغات`}
            </button>
          </div>
        )}
      </div>
    </div>
  );
};

export default WhatsAppImportModal;
