import React, { useMemo, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import {
  X,
  History,
  Search,
  PlusCircle,
  Edit3,
  Trash2,
  Upload,
  Calendar,
  Clock,
  ArrowLeft,
  Copy,
  Check,
  Download,
  AlertCircle,
  ExternalLink,
} from 'lucide-react';
import {
  formatLogsForTextExport,
  type ActivityActionType,
  type ActivityLogEntry,
} from '../utils/activityLog';
import type { PendingSaveFileRequest } from './SaveFileAsModal';

interface ActivityLogModalProps {
  isOpen: boolean;
  logs: ActivityLogEntry[];
  onClose: () => void;
  onClearLogs: () => void;
  onFocusReport?: (workOrder: string) => void;
  onRequestSaveFile?: (request: PendingSaveFileRequest) => void;
}

export const ActivityLogModal: React.FC<ActivityLogModalProps> = ({
  isOpen,
  logs,
  onClose,
  onClearLogs,
  onFocusReport,
  onRequestSaveFile,
}) => {
  const [searchQuery, setSearchQuery] = useState<string>('');
  const [selectedAction, setSelectedAction] = useState<ActivityActionType | 'all'>('all');
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [exportNotice, setExportNotice] = useState<string | null>(null);
  const [confirmClearOpen, setConfirmClearOpen] = useState<boolean>(false);

  const filteredLogs = useMemo(() => {
    let result = [...logs];
    if (selectedAction !== 'all') {
      result = result.filter((l) => l.action === selectedAction);
    }
    const q = searchQuery.trim().toLowerCase();
    if (q) {
      result = result.filter(
        (l) =>
          l.workOrder.toLowerCase().includes(q) ||
          l.title.toLowerCase().includes(q) ||
          l.summary.toLowerCase().includes(q) ||
          (l.location && l.location.toLowerCase().includes(q)) ||
          (l.contractor && l.contractor.toLowerCase().includes(q)) ||
          (l.reportType && l.reportType.toLowerCase().includes(q)) ||
          (l.operatorName && l.operatorName.toLowerCase().includes(q)) ||
          (l.operatorPhone && l.operatorPhone.toLowerCase().includes(q)) ||
          l.displayDate.includes(q)
      );
    }
    return result;
  }, [logs, selectedAction, searchQuery]);

  const counts = useMemo(() => {
    return {
      all: logs.length,
      create: logs.filter((l) => l.action === 'create').length,
      update: logs.filter((l) => l.action === 'update').length,
      delete: logs.filter((l) => l.action === 'delete').length,
      import: logs.filter((l) => l.action === 'import').length,
    };
  }, [logs]);

  const handleCopyText = async () => {
    const text = formatLogsForTextExport(filteredLogs);
    try {
      await navigator.clipboard.writeText(text);
      setExportNotice('تم نسخ سجل النشاطات إلى الحافظة بنجاح.');
      setTimeout(() => setExportNotice(null), 3000);
    } catch {
      // Fallback
      setExportNotice('يرجى استخدام زر التحميل لتنزيل الملف.');
      setTimeout(() => setExportNotice(null), 3000);
    }
  };

  const handleDownloadTextFile = () => {
    const text = formatLogsForTextExport(filteredLogs);
    const defaultFilename = `سجل_النشاطات_${new Date().toISOString().slice(0, 10)}.txt`;
    const downloadBlob = (filename: string) => {
      const blob = new Blob([text], { type: 'text/plain;charset=utf-8' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = filename;
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(url);
      setExportNotice(`تم تنزيل ملف "${filename}" بنجاح.`);
      setTimeout(() => setExportNotice(null), 3000);
    };

    if (onRequestSaveFile) {
      onRequestSaveFile({
        title: 'حفظ سجل النشاطات (.txt)',
        defaultFilename,
        extension: 'txt',
        onConfirm: (finalFilename) => {
          downloadBlob(finalFilename);
        },
      });
      return;
    }

    downloadBlob(defaultFilename);
  };

  const copyWorkOrder = (wo: string, id: string) => {
    navigator.clipboard.writeText(wo);
    setCopiedId(id);
    setTimeout(() => setCopiedId(null), 1800);
  };

  return (
    <AnimatePresence>
      {isOpen && (
        <motion.div
          key="activity-log-overlay"
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          transition={{ duration: 0.2 }}
          role="dialog"
          aria-modal="true"
          aria-labelledby="activity-log-title"
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/60 backdrop-blur-xs p-4"
          onClick={onClose}
        >
          <motion.div
            initial={{ opacity: 0, scale: 0.95, y: 14 }}
            animate={{ opacity: 1, scale: 1, y: 0 }}
            exit={{ opacity: 0, scale: 0.96, y: 8 }}
            transition={{ duration: 0.22, ease: [0.22, 1, 0.36, 1] }}
            className="w-full max-w-4xl max-h-[90vh] flex flex-col rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 shadow-2xl overflow-hidden"
            onClick={(e) => e.stopPropagation()}
          >
        {/* Header */}
        <div className="flex items-center justify-between px-6 py-4 border-b border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-800/50">
          <div className="flex items-center gap-3">
            <div className="flex items-center justify-center w-9 h-9 rounded-xl bg-[#1E3A5F] text-white shadow-sm">
              <History className="w-5 h-5" aria-hidden="true" />
            </div>
            <div>
              <h2
                id="activity-log-title"
                className="text-base font-bold text-slate-900 dark:text-slate-100"
              >
                سجل النشاطات وتتبع التعديلات
              </h2>
              <p className="text-xs text-slate-600 dark:text-slate-400 mt-0.5">
                قائمة مفصلة بآخر العمليات (إضافة، تعديل، حذف، استيراد) بالتاريخ والوقت للمساعدة في تتبع الأخطاء.
              </p>
            </div>
          </div>

          <button
            type="button"
            aria-label="إغلاق نافذة سجل النشاطات"
            onClick={onClose}
            className="p-1.5 rounded-lg text-slate-500 hover:text-slate-700 dark:text-slate-400 dark:hover:text-slate-200 hover:bg-slate-200/60 dark:hover:bg-slate-800 transition-colors"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Notice */}
        {exportNotice && (
          <div className="px-6 py-2 bg-emerald-50 dark:bg-emerald-950/60 text-emerald-800 dark:text-emerald-300 text-xs font-semibold flex items-center gap-2 border-b border-emerald-200 dark:border-emerald-900">
            <Check className="w-4 h-4 text-emerald-600" />
            <span>{exportNotice}</span>
          </div>
        )}

        {/* Filter bar */}
        <div className="p-4 border-b border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 space-y-3">
          <div className="flex flex-col sm:flex-row items-stretch sm:items-center justify-between gap-3">
            <div className="relative flex-1">
              <Search
                className="w-4 h-4 text-slate-400 dark:text-slate-500 absolute right-3 top-1/2 -translate-y-1/2 pointer-events-none"
                aria-hidden="true"
              />
              <input
                type="search"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="بحث برقم أمر العمل، الموقع، المقاول، أو التفاصيل..."
                className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-800/80 pr-9 pl-3 py-2 text-xs text-slate-900 dark:text-slate-100 placeholder:text-slate-400 dark:placeholder:text-slate-500 focus:border-[#1E3A5F] dark:focus:border-sky-500 focus:outline-none"
              />
            </div>

            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={handleCopyText}
                className="inline-flex items-center gap-1.5 whitespace-nowrap rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-3 py-1.5 text-xs font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-700 transition-colors"
              >
                <Copy className="w-3.5 h-3.5" aria-hidden="true" />
                نسخ السجل
              </button>
              <button
                type="button"
                onClick={handleDownloadTextFile}
                className="inline-flex items-center gap-1.5 whitespace-nowrap rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-3 py-1.5 text-xs font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-700 transition-colors"
              >
                <Download className="w-3.5 h-3.5" aria-hidden="true" />
                تصدير .txt
              </button>
            </div>
          </div>

          {/* Action filters */}
          <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
            <div className="flex items-center gap-2">
              <label htmlFor="activity-action-select" className="text-xs font-semibold text-slate-600 dark:text-slate-400 whitespace-nowrap">
                تصفية العمليات:
              </label>
              <select
                id="activity-action-select"
                data-testid="activity-action-filter"
                value={selectedAction}
                onChange={(e) =>
                  setSelectedAction(e.target.value as ActivityActionType | 'all')
                }
                className="rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-3 py-1.5 text-xs font-semibold text-slate-700 dark:text-slate-200 focus:border-[#1E3A5F] dark:focus:border-sky-500 focus:outline-none"
                aria-label="تصفية حسب نوع العملية"
              >
                <option value="all">كل العمليات ({counts.all})</option>
                <option value="create">إضافة فقط ({counts.create})</option>
                <option value="update">تعديل فقط ({counts.update})</option>
                <option value="delete">حذف فقط ({counts.delete})</option>
                <option value="import">استيراد فقط ({counts.import})</option>
              </select>
            </div>

            <div className="flex flex-wrap items-center gap-1.5">
              <button
                type="button"
                onClick={() => setSelectedAction('all')}
                className={`inline-flex items-center gap-1.5 rounded-lg px-2.5 py-1 text-xs font-semibold transition-colors ${
                  selectedAction === 'all'
                    ? 'bg-[#1E3A5F] text-white shadow-xs'
                    : 'bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300 hover:bg-slate-200 dark:hover:bg-slate-700'
                }`}
              >
                الكل ({counts.all})
              </button>

              <button
                type="button"
                onClick={() => setSelectedAction('create')}
                className={`inline-flex items-center gap-1.5 rounded-lg px-2.5 py-1 text-xs font-semibold transition-colors ${
                  selectedAction === 'create'
                    ? 'bg-emerald-700 text-white shadow-xs'
                    : 'bg-emerald-50 dark:bg-emerald-950/40 text-emerald-800 dark:text-emerald-300 border border-emerald-200 dark:border-emerald-900/60 hover:bg-emerald-100 dark:hover:bg-emerald-950/70'
                }`}
              >
                <PlusCircle className="w-3.5 h-3.5" />
                إضافة ({counts.create})
              </button>

              <button
                type="button"
                onClick={() => setSelectedAction('update')}
                className={`inline-flex items-center gap-1.5 rounded-lg px-2.5 py-1 text-xs font-semibold transition-colors ${
                  selectedAction === 'update'
                    ? 'bg-sky-700 text-white shadow-xs'
                    : 'bg-sky-50 dark:bg-sky-950/40 text-sky-800 dark:text-sky-300 border border-sky-200 dark:border-sky-900/60 hover:bg-sky-100 dark:hover:bg-sky-950/70'
                }`}
              >
                <Edit3 className="w-3.5 h-3.5" />
                تعديل ({counts.update})
              </button>

              <button
                type="button"
                onClick={() => setSelectedAction('delete')}
                className={`inline-flex items-center gap-1.5 rounded-lg px-2.5 py-1 text-xs font-semibold transition-colors ${
                  selectedAction === 'delete'
                    ? 'bg-rose-700 text-white shadow-xs'
                    : 'bg-rose-50 dark:bg-rose-950/40 text-rose-800 dark:text-rose-300 border border-rose-200 dark:border-rose-900/60 hover:bg-rose-100 dark:hover:bg-rose-950/70'
                }`}
              >
                <Trash2 className="w-3.5 h-3.5" />
                حذف ({counts.delete})
              </button>

              <button
                type="button"
                onClick={() => setSelectedAction('import')}
                className={`inline-flex items-center gap-1.5 rounded-lg px-2.5 py-1 text-xs font-semibold transition-colors ${
                  selectedAction === 'import'
                    ? 'bg-amber-700 text-white shadow-xs'
                    : 'bg-amber-50 dark:bg-amber-950/40 text-amber-800 dark:text-amber-300 border border-amber-200 dark:border-amber-900/60 hover:bg-amber-100 dark:hover:bg-amber-950/70'
                }`}
              >
                <Upload className="w-3.5 h-3.5" />
                استيراد ({counts.import})
              </button>
            </div>
          </div>
        </div>

        {/* Activity list */}
        <div className="flex-1 overflow-y-auto p-4 space-y-3 bg-slate-50/50 dark:bg-slate-950/40">
          {filteredLogs.length === 0 ? (
            <div className="py-16 text-center border border-dashed border-slate-200 dark:border-slate-800 rounded-xl bg-white dark:bg-slate-900">
              <AlertCircle className="w-8 h-8 text-slate-400 dark:text-slate-500 mx-auto mb-2" />
              <p className="text-sm font-semibold text-slate-700 dark:text-slate-300">
                لا توجد نشاطات مسجلة مطابقة للبحث أو التصفية
              </p>
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
                سيتم توثيق أي عملية جديدة (إضافة، تعديل، حذف، استيراد) تلقائياً هنا مع الطابع الزمني.
              </p>
            </div>
          ) : (
            filteredLogs.map((item) => {
              const isCreate = item.action === 'create';
              const isUpdate = item.action === 'update';
              const isDelete = item.action === 'delete';
              const isImport = item.action === 'import';

              const badgeColor = isCreate
                ? 'bg-emerald-100 dark:bg-emerald-950/80 text-emerald-800 dark:text-emerald-300 border-emerald-300 dark:border-emerald-800'
                : isUpdate
                ? 'bg-sky-100 dark:bg-sky-950/80 text-sky-800 dark:text-sky-300 border-sky-300 dark:border-sky-800'
                : isDelete
                ? 'bg-rose-100 dark:bg-rose-950/80 text-rose-800 dark:text-rose-300 border-rose-300 dark:border-rose-800'
                : 'bg-amber-100 dark:bg-amber-950/80 text-amber-800 dark:text-amber-300 border-amber-300 dark:border-amber-800';

              const actionText = isCreate
                ? 'إضافة'
                : isUpdate
                ? 'تعديل'
                : isDelete
                ? 'حذف'
                : 'استيراد';

              return (
                <div
                  key={item.id}
                  className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4 shadow-2xs hover:border-slate-300 dark:hover:border-slate-700 transition-colors space-y-2.5"
                >
                  {/* Top row */}
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-center gap-2">
                      <span
                        className={`inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[11px] font-bold border ${badgeColor}`}
                      >
                        {isCreate && <PlusCircle className="w-3 h-3" />}
                        {isUpdate && <Edit3 className="w-3 h-3" />}
                        {isDelete && <Trash2 className="w-3 h-3" />}
                        {isImport && <Upload className="w-3 h-3" />}
                        {actionText}
                      </span>

                      <h3 className="text-xs font-bold text-slate-900 dark:text-slate-100">
                        {item.title}
                      </h3>
                    </div>

                    <div className="flex items-center gap-3 text-[11px] text-slate-500 dark:text-slate-400 font-mono-num">
                      <span className="flex items-center gap-1">
                        <Calendar className="w-3 h-3" />
                        {item.displayDate}
                      </span>
                      <span className="flex items-center gap-1">
                        <Clock className="w-3 h-3" />
                        {item.displayTime}
                      </span>
                    </div>
                  </div>

                  {/* Summary */}
                  <p className="text-xs text-slate-700 dark:text-slate-300 leading-relaxed">
                    {item.summary}
                  </p>

                  {/* Badges metadata */}
                  <div className="flex flex-wrap items-center gap-2 pt-1 text-[11px]">
                    <span className="inline-flex items-center gap-1 rounded bg-slate-100 dark:bg-slate-800 px-2 py-0.5 font-mono-num font-semibold text-slate-700 dark:text-slate-300">
                      أمر العمل: {item.workOrder}
                      <button
                        type="button"
                        onClick={() => copyWorkOrder(item.workOrder, item.id)}
                        className="text-slate-400 hover:text-slate-600 dark:hover:text-slate-200 ml-1"
                        title="نسخ رقم أمر العمل"
                      >
                        {copiedId === item.id ? (
                          <Check className="w-3 h-3 text-emerald-500" />
                        ) : (
                          <Copy className="w-3 h-3" />
                        )}
                      </button>
                    </span>

                    {item.location && (
                      <span className="rounded bg-slate-100 dark:bg-slate-800 px-2 py-0.5 text-slate-600 dark:text-slate-400">
                        الموقع: {item.location}
                      </span>
                    )}

                    {item.contractor && (
                      <span className="rounded bg-slate-100 dark:bg-slate-800 px-2 py-0.5 text-slate-600 dark:text-slate-400">
                        المقاول: {item.contractor}
                      </span>
                    )}

                    {item.reportType && (
                      <span className="rounded bg-slate-100 dark:bg-slate-800 px-2 py-0.5 text-slate-600 dark:text-slate-400">
                        النوع: {item.reportType}
                      </span>
                    )}

                    {item.operatorName && (
                      <span
                        data-testid="activity-operator-badge"
                        className="rounded bg-sky-50 dark:bg-sky-950/60 border border-sky-200 dark:border-sky-900/60 px-2 py-0.5 text-[11px] font-semibold text-sky-800 dark:text-sky-300"
                      >
                        بواسطة: {item.operatorName} {item.operatorPhone ? `(${item.operatorPhone})` : ''}
                      </span>
                    )}

                    {!isDelete && onFocusReport && item.workOrder && (
                      <button
                        type="button"
                        onClick={() => {
                          onFocusReport(item.workOrder);
                          onClose();
                        }}
                        className="inline-flex items-center gap-1 text-[11px] font-semibold text-[#1E3A5F] dark:text-sky-400 hover:underline mr-auto"
                      >
                        <ExternalLink className="w-3 h-3" />
                        عرض البلاغ في الجدول
                      </button>
                    )}
                  </div>

                  {/* Field diffs if any */}
                  {item.changes && item.changes.length > 0 && (
                    <div className="mt-2 rounded-lg border border-slate-100 dark:border-slate-800 bg-slate-50 dark:bg-slate-950/60 p-2.5 space-y-1.5">
                      <div className="text-[11px] font-bold text-slate-700 dark:text-slate-300">
                        تفاصيل الحقول المعدّلة:
                      </div>
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 text-[11px]">
                        {item.changes.map((ch, idx) => (
                          <div
                            key={idx}
                            className="flex items-center gap-1.5 rounded border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 px-2 py-1 text-slate-700 dark:text-slate-300"
                          >
                            <span className="font-semibold text-slate-900 dark:text-slate-100 min-w-[70px]">
                              {ch.label}:
                            </span>
                            <span className="line-through text-slate-400 dark:text-slate-500 font-mono-num truncate max-w-[90px]">
                              {ch.oldValue}
                            </span>
                            <ArrowLeft className="w-3 h-3 text-sky-500 shrink-0" />
                            <span className="font-semibold text-emerald-700 dark:text-emerald-400 font-mono-num truncate">
                              {ch.newValue}
                            </span>
                          </div>
                        ))}
                      </div>
                    </div>
                  )}
                </div>
              );
            })
          )}
        </div>

        {/* Footer */}
        <div className="flex flex-wrap items-center justify-between gap-3 px-6 py-3.5 border-t border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-800/50">
          <div className="text-xs text-slate-600 dark:text-slate-400 font-mono-num">
            العمليات المعروضة: <strong>{filteredLogs.length}</strong> من أصل{' '}
            <strong>{logs.length}</strong>
          </div>

          <div className="flex items-center gap-2">
            {confirmClearOpen ? (
              <div className="flex items-center gap-2">
                <span className="text-xs text-rose-600 dark:text-rose-400 font-bold">
                  هل أنت متأكد من مسح السجل؟
                </span>
                <button
                  type="button"
                  onClick={() => {
                    onClearLogs();
                    setConfirmClearOpen(false);
                  }}
                  className="rounded-lg bg-rose-600 px-2.5 py-1 text-xs font-semibold text-white hover:bg-rose-700"
                >
                  نعم، امسح
                </button>
                <button
                  type="button"
                  onClick={() => setConfirmClearOpen(false)}
                  className="rounded-lg border border-slate-300 dark:border-slate-600 px-2.5 py-1 text-xs text-slate-700 dark:text-slate-300"
                >
                  إلغاء
                </button>
              </div>
            ) : (
              logs.length > 0 && (
                <button
                  type="button"
                  onClick={() => setConfirmClearOpen(true)}
                  className="inline-flex items-center gap-1 rounded-lg border border-rose-200 dark:border-rose-900/60 bg-rose-50 dark:bg-rose-950/40 px-3 py-1.5 text-xs font-semibold text-rose-700 dark:text-rose-300 hover:bg-rose-100"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                  مسح السجل
                </button>
              )
            )}

            <button
              type="button"
              onClick={onClose}
              className="rounded-lg border border-[#1E3A5F] bg-[#1E3A5F] px-4 py-1.5 text-xs font-semibold text-white hover:bg-[#162D4A] transition-colors"
            >
              إغلاق
            </button>
          </div>
        </div>
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  );
};
