import React, { useEffect, useMemo, useState } from 'react';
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
  FileSpreadsheet,
  ArrowUpDown,
  CheckSquare,
  Square,
  AlertTriangle,
} from 'lucide-react';
import {
  formatLogsForTextExport,
  getActivityLogDirection,
  localizeActivityFieldLabel,
  localizeActivityTitle,
  type ActivityActionType,
  type ActivityLogEntry,
} from '../utils/activityLog';
import {
  copyTextToClipboard,
  createActivityLogsCsvBlob,
  createActivityLogsExcelBlob,
  triggerDownloadFromBlob,
} from '../utils/bulkExport';
import { formatRelativeTimeLocalized } from '../utils/relativeTime';
import { useLanguage } from '../utils/i18n';
import type { PendingSaveFileRequest } from './SaveFileAsModal';

type ActivitySortOption = 'newest' | 'oldest' | 'action';

interface ActivityLogModalProps {
  isOpen: boolean;
  logs: ActivityLogEntry[];
  onClose: () => void;
  onFocusReport?: (workOrder: string) => void;
  onRequestSaveFile?: (request: PendingSaveFileRequest) => void;
  onDeleteLogs?: (ids: string[]) => void;
  onNotify?: (type: 'success' | 'info' | 'error', message: string) => void;
}

export const ActivityLogModal: React.FC<ActivityLogModalProps> = ({
  isOpen,
  logs,
  onClose,
  onFocusReport,
  onRequestSaveFile,
  onDeleteLogs,
  onNotify,
}) => {
  const { language } = useLanguage();
  const isEn = language === 'en';
  const L = (ar: string, en: string) => (isEn ? en : ar);
  const [searchQuery, setSearchQuery] = useState<string>('');
  const [selectedAction, setSelectedAction] = useState<ActivityActionType | 'all'>('all');
  const [sortBy, setSortBy] = useState<ActivitySortOption>('newest');
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [exportNotice, setExportNotice] = useState<string | null>(null);
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());
  const [confirmDeleteOpen, setConfirmDeleteOpen] = useState<boolean>(false);

  const showNotice = (msg: string, toastType: 'success' | 'info' | 'error' = 'success') => {
    setExportNotice(msg);
    onNotify?.(toastType, msg);
    window.setTimeout(() => {
      setExportNotice((prev) => (prev === msg ? null : prev));
    }, 3200);
  };

  useEffect(() => {
    const existingIds = new Set(logs.map((l) => l.id));
    setSelectedIds((prev) => {
      let changed = false;
      const next = new Set<string>();
      for (const id of prev) {
        if (existingIds.has(id)) {
          next.add(id);
        } else {
          changed = true;
        }
      }
      return changed ? next : prev;
    });
  }, [logs]);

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

    result.sort((a, b) => {
      if (sortBy === 'action') {
        return a.action.localeCompare(b.action);
      }
      const ta = new Date(a.timestamp).getTime() || 0;
      const tb = new Date(b.timestamp).getTime() || 0;
      return sortBy === 'oldest' ? ta - tb : tb - ta;
    });

    return result;
  }, [logs, selectedAction, searchQuery, sortBy]);

  const selectedLogs = useMemo(
    () => filteredLogs.filter((l) => selectedIds.has(l.id)),
    [filteredLogs, selectedIds]
  );

  const allFilteredSelected =
    filteredLogs.length > 0 && filteredLogs.every((l) => selectedIds.has(l.id));

  const counts = useMemo(() => {
    return {
      all: logs.length,
      create: logs.filter((l) => l.action === 'create').length,
      update: logs.filter((l) => l.action === 'update').length,
      delete: logs.filter((l) => l.action === 'delete').length,
      import: logs.filter((l) => l.action === 'import').length,
    };
  }, [logs]);

  const toggleSelectOne = (id: string) => {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const toggleSelectAllFiltered = () => {
    if (allFilteredSelected) {
      setSelectedIds((prev) => {
        const next = new Set(prev);
        for (const l of filteredLogs) next.delete(l.id);
        return next;
      });
    } else {
      setSelectedIds((prev) => {
        const next = new Set(prev);
        for (const l of filteredLogs) next.add(l.id);
        return next;
      });
    }
  };

  const handleCopyText = async () => {
    const target = selectedLogs.length > 0 ? selectedLogs : filteredLogs;
    const text = formatLogsForTextExport(target, language);
    const ok = await copyTextToClipboard(text);
    if (ok) {
      showNotice(
        selectedLogs.length > 0
          ? L(`تم نسخ ${selectedLogs.length} نشاطًا محددًا إلى الحافظة.`, `Copied ${selectedLogs.length} selected activities to the clipboard.`)
          : L('تم نسخ سجل النشاط بنجاح إلى الحافظة.', 'Activity log copied to the clipboard.')
      );
    } else {
      showNotice(L('تعذر النسخ تلقائيًا؛ استخدم أزرار التصدير.', 'Automatic copy failed; use the export buttons.'), 'error');
    }
  };

  const handleDownloadTextFile = () => {
    const target = selectedLogs.length > 0 ? selectedLogs : filteredLogs;
    if (target.length === 0) return;
    const text = formatLogsForTextExport(target, language);
    const defaultFilename = `${isEn ? 'activity_log' : 'سجل_النشاطات'}_${new Date().toISOString().slice(0, 10)}.txt`;
    const downloadBlob = (filename: string) => {
      triggerDownloadFromBlob(new Blob([text], { type: 'text/plain;charset=utf-8' }), filename);
      showNotice(L(`تم تنزيل الملف «${filename}» (${target.length} سجل).`, `Downloaded “${filename}” (${target.length} records).`));
    };

    if (onRequestSaveFile) {
      onRequestSaveFile({
        title: L('حفظ سجل النشاط (.txt)', 'Save activity log (.txt)'),
        defaultFilename,
        extension: 'txt',
        onConfirm: downloadBlob,
      });
      return;
    }
    downloadBlob(defaultFilename);
  };

  const handleExportExcel = async (targetLogs: ActivityLogEntry[]) => {
    if (targetLogs.length === 0) return;
    const defaultFilename = `${isEn ? 'activity_log' : 'سجل_النشاطات'}_${new Date().toISOString().slice(0, 10)}.xlsx`;
    const run = async (filename: string) => {
      const blob = await createActivityLogsExcelBlob(targetLogs, isEn);
      triggerDownloadFromBlob(blob, filename);
      showNotice(L(`تم تصدير ${targetLogs.length} سجلًا إلى Excel.`, `Exported ${targetLogs.length} records to Excel.`));
    };

    if (onRequestSaveFile) {
      onRequestSaveFile({
        title: L('تصدير سجل النشاط إلى Excel (.xlsx)', 'Export activity log to Excel (.xlsx)'),
        defaultFilename,
        extension: 'xlsx',
        onConfirm: (finalFilename) => {
          void run(finalFilename);
        },
      });
      return;
    }
    await run(defaultFilename);
  };

  const handleExportCsv = (targetLogs: ActivityLogEntry[]) => {
    if (targetLogs.length === 0) return;
    const defaultFilename = `${isEn ? 'activity_log' : 'سجل_النشاطات'}_${new Date().toISOString().slice(0, 10)}.csv`;
    const blob = createActivityLogsCsvBlob(targetLogs, isEn);
    triggerDownloadFromBlob(blob, defaultFilename);
    showNotice(L(`تم تصدير ${targetLogs.length} سجلًا إلى CSV.`, `Exported ${targetLogs.length} records to CSV.`));
  };

  const handleConfirmBulkDelete = () => {
    const idsToDelete = Array.from(selectedIds);
    if (idsToDelete.length === 0 || !onDeleteLogs) {
      setConfirmDeleteOpen(false);
      return;
    }
    onDeleteLogs(idsToDelete);
    setSelectedIds(new Set());
    setConfirmDeleteOpen(false);
    showNotice(L(`تم حذف ${idsToDelete.length} سجل نشاط محدد.`, `Deleted ${idsToDelete.length} selected activity records.`));
  };

  const copyWorkOrder = async (wo: string, id: string) => {
    const ok = await copyTextToClipboard(wo);
    if (ok) {
      setCopiedId(id);
      showNotice(L(`تم نسخ رقم أمر العمل: ${wo}`, `Copied work order: ${wo}`));
      window.setTimeout(() => setCopiedId((prev) => (prev === id ? null : prev)), 1800);
    }
  };

  const hasActiveFilter = Boolean(searchQuery.trim()) || selectedAction !== 'all' || sortBy !== 'newest';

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
          className="fixed inset-0 z-[60] flex items-center justify-center bg-slate-950/60 backdrop-blur-md p-2.5 sm:p-4"
          onClick={onClose}
        >
          <motion.div
            initial={{ opacity: 0, scale: 0.96, y: 14 }}
            animate={{ opacity: 1, scale: 1, y: 0 }}
            exit={{ opacity: 0, scale: 0.96, y: 8 }}
            transition={{ duration: 0.22, ease: [0.22, 1, 0.36, 1] }}
            dir={getActivityLogDirection(language)}
            className="glass-surface w-full max-w-4xl max-h-[92vh] flex flex-col rounded-2xl shadow-2xl overflow-hidden text-slate-900 dark:text-slate-100"
            onClick={(e) => e.stopPropagation()}
          >
            {/* Header */}
            <div className="flex items-center justify-between gap-3 px-4 sm:px-6 py-4 border-b border-slate-200/70 dark:border-white/10">
              <div className="flex items-center gap-3 min-w-0">
                <div className="flex items-center justify-center w-9 h-9 rounded-xl accent-btn text-white shadow-sm shrink-0">
                  <History className="w-5 h-5" aria-hidden="true" />
                </div>
                <div className="min-w-0">
                  <h2
                    id="activity-log-title"
                    className="text-sm sm:text-base font-bold text-slate-900 dark:text-slate-100 truncate"
                  >
                    {L('سجل النشاط وتتبع التعديلات', 'Activity Log & Change Tracking')}
                  </h2>
                  <p className="text-[11px] sm:text-xs text-slate-600 dark:text-slate-400 mt-0.5 truncate">
                    {L('أدر السجلات بالتحديد المتعدد والتصدير الجماعي والحذف والبحث الفوري', 'Manage records with multi-select, bulk export, deletion, and instant search')}
                  </p>
                </div>
              </div>

              <button
                type="button"
                aria-label={L('إغلاق نافذة سجل النشاط', 'Close activity log')}
                onClick={onClose}
                className="p-2 min-w-[40px] min-h-[40px] inline-flex items-center justify-center rounded-xl text-slate-500 hover:text-slate-800 dark:text-slate-400 dark:hover:text-white hover:bg-black/5 dark:hover:bg-white/10 transition-colors shrink-0"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            {/* Inline Feedback Notice */}
            {exportNotice && (
              <div className="px-4 sm:px-6 py-2 bg-emerald-500/15 text-emerald-800 dark:text-emerald-200 text-xs font-semibold flex items-center gap-2 border-b border-emerald-500/25">
                <Check className="w-4 h-4 text-emerald-500 shrink-0" />
                <span className="truncate">{exportNotice}</span>
              </div>
            )}

            {/* Filter & Export Bar */}
            <div className="p-3.5 sm:p-4 border-b border-slate-200/70 dark:border-white/10 space-y-3">
              <div className="flex flex-col sm:flex-row items-stretch sm:items-center justify-between gap-2.5">
                <div className="relative flex-1 min-w-0">
                  <Search
                    className="w-4 h-4 text-slate-400 dark:text-slate-500 absolute start-3 top-1/2 -translate-y-1/2 pointer-events-none"
                    aria-hidden="true"
                  />
                  <input
                    type="search"
                    data-testid="activity-search-input"
                    value={searchQuery}
                    onChange={(e) => setSearchQuery(e.target.value)}
                    placeholder={L('ابحث برقم أمر العمل أو الموقع أو المقاول أو المسؤول…', 'Search by work order, location, contractor, or operator…')}
                    className="glass-subtle w-full min-h-[40px] rounded-xl ps-9 pe-3 py-2 text-xs text-slate-900 dark:text-slate-100 placeholder:text-slate-400 dark:placeholder:text-slate-500 focus:outline-none"
                  />
                </div>

                <div className="grid grid-cols-2 sm:flex sm:flex-wrap items-center gap-2">
                  <button
                    type="button"
                    onClick={() => void handleCopyText()}
                    className="glass-subtle inline-flex items-center justify-center gap-1.5 rounded-xl px-3 py-2 min-h-[40px] text-xs font-semibold text-slate-700 dark:text-slate-200 hover:opacity-90 transition-opacity"
                  >
                    <Copy className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                    <span>{L('نسخ', 'Copy')}</span>
                  </button>
                  <button
                    type="button"
                    data-testid="activity-export-excel-btn"
                    onClick={() => void handleExportExcel(selectedLogs.length > 0 ? selectedLogs : filteredLogs)}
                    className="inline-flex items-center justify-center gap-1.5 rounded-xl border border-emerald-600/40 bg-emerald-600/15 px-3 py-2 min-h-[40px] text-xs font-semibold text-emerald-800 dark:text-emerald-300 hover:bg-emerald-600/25 transition-colors"
                  >
                    <FileSpreadsheet className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                    <span>Excel</span>
                  </button>
                  <button
                    type="button"
                    data-testid="activity-export-csv-btn"
                    onClick={() => handleExportCsv(selectedLogs.length > 0 ? selectedLogs : filteredLogs)}
                    className="glass-subtle inline-flex items-center justify-center gap-1.5 rounded-xl px-3 py-2 min-h-[40px] text-xs font-semibold text-slate-700 dark:text-slate-200 hover:opacity-90 transition-opacity"
                  >
                    <Download className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                    <span>CSV</span>
                  </button>
                  <button
                    type="button"
                    onClick={handleDownloadTextFile}
                    className="glass-subtle inline-flex items-center justify-center gap-1.5 rounded-xl px-3 py-2 min-h-[40px] text-xs font-semibold text-slate-700 dark:text-slate-200 hover:opacity-90 transition-opacity"
                  >
                    <Download className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                    <span>.txt</span>
                  </button>
                </div>
              </div>

              {/* Action Filters + Sort + Select All */}
              <div className="flex flex-wrap items-center justify-between gap-2 pt-0.5">
                <div className="flex flex-wrap items-center gap-2 w-full sm:w-auto">
                  <button
                    type="button"
                    data-testid="activity-select-all-btn"
                    onClick={toggleSelectAllFiltered}
                    disabled={filteredLogs.length === 0}
                    className="glass-subtle inline-flex items-center gap-1.5 rounded-xl px-3 py-1.5 min-h-[36px] text-xs font-semibold text-slate-700 dark:text-slate-200 disabled:opacity-45 cursor-pointer"
                  >
                    {allFilteredSelected ? (
                      <CheckSquare className="w-3.5 h-3.5 text-emerald-500" />
                    ) : (
                      <Square className="w-3.5 h-3.5" />
                    )}
                    <span>{allFilteredSelected ? L('إلغاء تحديد الكل', 'Deselect all') : L('تحديد الكل المعروض', 'Select all shown')}</span>
                  </button>

                  <select
                    id="activity-action-select"
                    data-testid="activity-action-filter"
                    value={selectedAction}
                    onChange={(e) =>
                      setSelectedAction(e.target.value as ActivityActionType | 'all')
                    }
                    className="glass-subtle rounded-xl px-2.5 py-1.5 min-h-[36px] text-xs font-semibold text-slate-800 dark:text-slate-100 focus:outline-none"
                    aria-label={L('تصفية حسب نوع الإجراء', 'Filter by action type')}
                  >
                    <option value="all">{L('كل الإجراءات', 'All actions')} ({counts.all})</option>
                    <option value="create">{L('الإضافة فقط', 'Add only')} ({counts.create})</option>
                    <option value="update">{L('التعديل فقط', 'Update only')} ({counts.update})</option>
                    <option value="delete">{L('الحذف فقط', 'Delete only')} ({counts.delete})</option>
                    <option value="import">{L('الاستيراد فقط', 'Import only')} ({counts.import})</option>
                  </select>

                  <div className="inline-flex items-center gap-1.5">
                    <ArrowUpDown className="w-3.5 h-3.5 text-slate-400" aria-hidden="true" />
                    <select
                      data-testid="activity-sort-select"
                      aria-label={L('ترتيب سجل النشاط', 'Sort activity log')}
                      value={sortBy}
                      onChange={(e) => setSortBy(e.target.value as ActivitySortOption)}
                      className="glass-subtle rounded-xl px-2.5 py-1.5 min-h-[36px] text-xs font-semibold text-slate-800 dark:text-slate-100 focus:outline-none"
                    >
                      <option value="newest">{L('الأحدث أولًا', 'Newest first')}</option>
                      <option value="oldest">{L('الأقدم أولًا', 'Oldest first')}</option>
                      <option value="action">{L('حسب نوع الإجراء', 'By action type')}</option>
                    </select>
                  </div>

                  {hasActiveFilter && (
                    <button
                      type="button"
                      data-testid="activity-reset-filters-btn"
                      onClick={() => {
                        setSearchQuery('');
                        setSelectedAction('all');
                        setSortBy('newest');
                      }}
                      className="inline-flex items-center gap-1 rounded-xl border border-slate-300/60 dark:border-white/15 px-2.5 py-1.5 min-h-[36px] text-[11px] font-semibold text-slate-600 dark:text-slate-300 hover:bg-black/5 dark:hover:bg-white/10"
                    >
                      <X className="w-3 h-3" />
                      <span>{L('مسح عوامل التصفية', 'Clear filters')}</span>
                    </button>
                  )}
                </div>

                <div className="flex flex-wrap items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() => setSelectedAction('all')}
                    className={`inline-flex items-center gap-1 rounded-lg px-2.5 py-1 text-[11px] font-semibold transition-colors ${
                      selectedAction === 'all'
                        ? 'accent-btn text-white'
                        : 'glass-subtle text-slate-700 dark:text-slate-300'
                    }`}
                  >
                    {L('الكل', 'All')} ({counts.all})
                  </button>
                  <button
                    type="button"
                    onClick={() => setSelectedAction('create')}
                    className={`inline-flex items-center gap-1 rounded-lg px-2.5 py-1 text-[11px] font-semibold transition-colors ${
                      selectedAction === 'create'
                        ? 'bg-emerald-600 text-white'
                        : 'bg-emerald-500/12 text-emerald-700 dark:text-emerald-300 border border-emerald-500/25'
                    }`}
                  >
                    {L('إضافة', 'Add')} ({counts.create})
                  </button>
                  <button
                    type="button"
                    onClick={() => setSelectedAction('update')}
                    className={`inline-flex items-center gap-1 rounded-lg px-2.5 py-1 text-[11px] font-semibold transition-colors ${
                      selectedAction === 'update'
                        ? 'bg-sky-600 text-white'
                        : 'bg-sky-500/12 text-sky-700 dark:text-sky-300 border border-sky-500/25'
                    }`}
                  >
                    {L('تعديل', 'Update')} ({counts.update})
                  </button>
                  <button
                    type="button"
                    onClick={() => setSelectedAction('delete')}
                    className={`inline-flex items-center gap-1 rounded-lg px-2.5 py-1 text-[11px] font-semibold transition-colors ${
                      selectedAction === 'delete'
                        ? 'bg-rose-600 text-white'
                        : 'bg-rose-500/12 text-rose-700 dark:text-rose-300 border border-rose-500/25'
                    }`}
                  >
                    {L('حذف', 'Delete')} ({counts.delete})
                  </button>
                  <button
                    type="button"
                    onClick={() => setSelectedAction('import')}
                    className={`inline-flex items-center gap-1 rounded-lg px-2.5 py-1 text-[11px] font-semibold transition-colors ${
                      selectedAction === 'import'
                        ? 'bg-amber-600 text-white'
                        : 'bg-amber-500/12 text-amber-700 dark:text-amber-300 border border-amber-500/25'
                    }`}
                  >
                    {L('استيراد', 'Import')} ({counts.import})
                  </button>
                </div>
              </div>

              {/* Bulk Selection Floating Bar */}
              {selectedIds.size > 0 && (
                <div
                  data-testid="activity-bulk-action-bar"
                  className="flex flex-wrap items-center justify-between gap-2.5 rounded-xl border px-3.5 py-2.5 accent-pill"
                >
                  <div className="flex items-center gap-2 text-xs font-bold">
                    <CheckSquare className="w-4 h-4 shrink-0" />
                    <span className="font-mono-num">{L(`تم تحديد ${selectedIds.size} سجل`, `${selectedIds.size} selected`)}</span>
                    <button
                      type="button"
                      onClick={() => setSelectedIds(new Set())}
                      className="text-[11px] underline opacity-85 hover:opacity-100 mr-1 cursor-pointer"
                    >
                      {L('إلغاء التحديد', 'Clear selection')}
                    </button>
                  </div>

                  <div className="flex flex-wrap items-center gap-2">
                    <button
                      type="button"
                      data-testid="activity-bulk-export-excel-btn"
                      onClick={() => void handleExportExcel(selectedLogs)}
                      className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white px-3 py-1.5 min-h-[34px] text-xs font-bold shadow-xs cursor-pointer"
                    >
                      <FileSpreadsheet className="w-3.5 h-3.5" />
                      <span>{L('تصدير المحدد إلى Excel', 'Export selected to Excel')}</span>
                    </button>
                    <button
                      type="button"
                      data-testid="activity-bulk-export-csv-btn"
                      onClick={() => handleExportCsv(selectedLogs)}
                      className="inline-flex items-center gap-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 dark:bg-slate-700 dark:hover:bg-slate-600 text-white px-3 py-1.5 min-h-[34px] text-xs font-bold shadow-xs cursor-pointer"
                    >
                      <Download className="w-3.5 h-3.5" />
                      <span>{L('تصدير المحدد إلى CSV', 'Export selected to CSV')}</span>
                    </button>
                    {onDeleteLogs && (
                      <button
                        type="button"
                        data-testid="activity-bulk-delete-btn"
                        onClick={() => setConfirmDeleteOpen(true)}
                        className="inline-flex items-center gap-1.5 rounded-lg bg-rose-600 hover:bg-rose-700 text-white px-3 py-1.5 min-h-[34px] text-xs font-bold shadow-xs cursor-pointer"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                        <span>{L(`حذف المحدد (${selectedIds.size})`, `Delete selected (${selectedIds.size})`)}</span>
                      </button>
                    )}
                  </div>
                </div>
              )}

              {/* Bulk Delete Confirmation Box */}
              {confirmDeleteOpen && (
                <div
                  data-testid="activity-bulk-delete-confirm"
                  className="rounded-xl border border-rose-500/40 bg-rose-500/12 p-3 flex flex-wrap items-center justify-between gap-3 text-xs"
                >
                  <div className="flex items-center gap-2 font-bold text-rose-800 dark:text-rose-200">
                    <AlertTriangle className="w-4 h-4 text-rose-600 dark:text-rose-400 shrink-0" />
                    <span>
                      {L(`هل تريد حذف ${selectedIds.size} سجل نشاط نهائيًا من السجل المحلي؟ لا يمكن التراجع عن هذا الإجراء.`, `Permanently delete ${selectedIds.size} activity records from local storage? This cannot be undone.`)}
                    </span>
                  </div>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => setConfirmDeleteOpen(false)}
                      className="glass-subtle rounded-lg px-3 py-1.5 font-semibold"
                    >
                      {L('إلغاء', 'Cancel')}
                    </button>
                    <button
                      type="button"
                      data-testid="activity-bulk-delete-confirm-btn"
                      onClick={handleConfirmBulkDelete}
                      className="rounded-lg bg-rose-600 hover:bg-rose-700 text-white px-3.5 py-1.5 font-bold"
                    >
                      {L(`تأكيد الحذف (${selectedIds.size})`, `Confirm deletion (${selectedIds.size})`)}
                    </button>
                  </div>
                </div>
              )}
            </div>

            {/* Activity list */}
            <div className="flex-1 overflow-y-auto p-3.5 sm:p-4 space-y-3">
              {filteredLogs.length === 0 ? (
                <div className="glass-subtle py-16 text-center rounded-xl">
                  <AlertCircle className="w-8 h-8 text-slate-400 dark:text-slate-500 mx-auto mb-2" />
                  <p className="text-sm font-semibold text-slate-700 dark:text-slate-300">
                    {L('لا توجد سجلات نشاط تطابق البحث أو عوامل التصفية.', 'No activity records match your search or filters.')}
                  </p>
                  <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
                    {L('ستظهر هنا تلقائيًا أي إضافة أو تعديل أو حذف أو استيراد جديد مع طابعه الزمني.', 'New additions, updates, deletions, and imports will appear here automatically with their timestamps.')}
                  </p>
                </div>
              ) : (
                filteredLogs.map((item) => {
                  const isCreate = item.action === 'create';
                  const isUpdate = item.action === 'update';
                  const isDelete = item.action === 'delete';
                  const isSelected = selectedIds.has(item.id);
                  const relativeTime = formatRelativeTimeLocalized(item.timestamp, isEn);

                  const badgeColor = isCreate
                    ? 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 border-emerald-500/30'
                    : isUpdate
                    ? 'bg-sky-500/15 text-sky-700 dark:text-sky-300 border-sky-500/30'
                    : isDelete
                    ? 'bg-rose-500/15 text-rose-700 dark:text-rose-300 border-rose-500/30'
                    : 'bg-amber-500/15 text-amber-700 dark:text-amber-300 border-amber-500/30';

                  const actionText = isCreate
                    ? L('إضافة', 'Add')
                    : isUpdate
                    ? L('تعديل', 'Update')
                    : isDelete
                    ? L('حذف', 'Delete')
                    : L('استيراد', 'Import');

                  return (
                    <div
                      key={item.id}
                      data-testid={`activity-item-${item.id}`}
                      className={`glass-subtle rounded-xl p-3.5 sm:p-4 transition-all space-y-2.5 ${
                        isSelected ? 'ring-2 ring-sky-500/60 border-sky-500/50' : ''
                      }`}
                    >
                      {/* Top row */}
                      <div className="flex flex-wrap items-start justify-between gap-2">
                        <div className="flex items-start gap-2.5 min-w-0">
                          <label className="pt-0.5 flex items-center justify-center min-w-[24px] min-h-[24px] cursor-pointer shrink-0">
                            <input
                              type="checkbox"
                              data-testid={`activity-checkbox-${item.id}`}
                              aria-label={L(`تحديد النشاط ${item.title}`, `Select activity ${item.title}`)}
                              checked={isSelected}
                              onChange={() => toggleSelectOne(item.id)}
                              className="w-4 h-4 rounded border-slate-400 text-sky-600 focus:ring-sky-500 cursor-pointer"
                            />
                          </label>
                          <div className="min-w-0 space-y-1">
                            <div className="flex flex-wrap items-center gap-2">
                              <span
                                className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[11px] font-bold border ${badgeColor}`}
                              >
                                {isCreate && <PlusCircle className="w-3 h-3" />}
                                {isUpdate && <Edit3 className="w-3 h-3" />}
                                {isDelete && <Trash2 className="w-3 h-3" />}
                                {!isCreate && !isUpdate && !isDelete && <Upload className="w-3 h-3" />}
                                {actionText}
                              </span>
                              <h3 dir="auto" className="text-xs font-bold text-slate-900 dark:text-slate-100 break-words">
                                {localizeActivityTitle(item, isEn)}
                              </h3>
                            </div>
                          </div>
                        </div>

                        <div className="flex flex-wrap items-center gap-2.5 text-[11px] text-slate-500 dark:text-slate-400 font-mono-num">
                          <span className="font-sans font-semibold text-sky-700 dark:text-sky-300">
                            {relativeTime}
                          </span>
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
                      <p dir="auto" className="text-xs text-slate-700 dark:text-slate-300 leading-relaxed">
                        {item.summary}
                      </p>

                      {/* Clean metadata row (no decorative rounded-full badge clutter) */}
                      <div className="flex flex-wrap items-center gap-x-4 gap-y-1.5 pt-1 text-[11px] text-slate-600 dark:text-slate-300 border-t border-slate-200/50 dark:border-white/10">
                        <span className="inline-flex items-center gap-1.5 font-mono-num font-semibold text-slate-800 dark:text-slate-100">
                          <span>{L('أمر العمل:', 'Work order:')}</span> <span dir="ltr">{item.workOrder}</span>
                          <button
                            type="button"
                            data-testid={`activity-copy-wo-${item.id}`}
                            onClick={() => void copyWorkOrder(item.workOrder, item.id)}
                            className="p-1 rounded-md hover:bg-black/5 dark:hover:bg-white/10 text-slate-400 hover:text-sky-500 transition-colors"
                            title={L('نسخ رقم أمر العمل', 'Copy work order number')}
                          >
                            {copiedId === item.id ? (
                              <Check className="w-3.5 h-3.5 text-emerald-500" />
                            ) : (
                              <Copy className="w-3.5 h-3.5" />
                            )}
                          </button>
                        </span>

                        {item.location && <span><span>{L('الموقع:', 'Location:')}</span> <span dir="auto">{item.location}</span></span>}
                        {item.contractor && <span><span>{L('المقاول:', 'Contractor:')}</span> <span dir="auto">{item.contractor}</span></span>}
                        {item.reportType && <span><span>{L('النوع:', 'Type:')}</span> <span dir="auto">{item.reportType}</span></span>}
                        {item.operatorName && (
                          <span data-testid="activity-operator-badge" className="font-semibold text-sky-700 dark:text-sky-300">
                            {L('بواسطة:', 'By:')} <span dir="auto">{item.operatorName}</span> {item.operatorPhone ? <span dir="ltr">({item.operatorPhone})</span> : ''}
                          </span>
                        )}

                        {!isDelete && onFocusReport && item.workOrder && item.workOrder !== '—' && (
                          <button
                            type="button"
                            onClick={() => {
                              onFocusReport(item.workOrder);
                              onClose();
                            }}
                            className="inline-flex items-center gap-1 text-[11px] font-bold text-sky-700 dark:text-sky-400 hover:underline mr-auto"
                          >
                            <ExternalLink className="w-3 h-3" />
                            {L('عرض البلاغ', 'View report')}
                          </button>
                        )}
                      </div>

                      {/* Field diffs */}
                      {item.changes && item.changes.length > 0 && (
                        <div className="mt-2 rounded-lg border border-slate-200/70 dark:border-white/10 bg-black/5 dark:bg-black/25 p-2.5 space-y-1.5">
                          <div className="text-[11px] font-bold text-slate-700 dark:text-slate-300">
                            {L('تفاصيل الحقول المعدّلة:', 'Changed fields:')}
                          </div>
                          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 text-[11px]">
                            {item.changes.map((ch, idx) => (
                              <div
                                key={idx}
                                className="flex items-center gap-1.5 rounded-lg border border-slate-200/60 dark:border-white/10 bg-white/60 dark:bg-slate-900/60 px-2 py-1 text-slate-700 dark:text-slate-300 min-w-0"
                              >
                                <span className="font-semibold text-slate-900 dark:text-slate-100 shrink-0">
                                  <span dir="auto">{localizeActivityFieldLabel(ch.field, ch.label, isEn)}:</span>
                                </span>
                                <span className="line-through text-slate-400 dark:text-slate-500 font-mono-num truncate">
                                  <span dir="auto">{ch.oldValue}</span>
                                </span>
                                <ArrowLeft className="w-3 h-3 text-sky-500 shrink-0" />
                                <span className="font-semibold text-emerald-700 dark:text-emerald-400 font-mono-num truncate">
                                  <span dir="auto">{ch.newValue}</span>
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
            <div className="flex flex-wrap items-center justify-between gap-3 px-4 sm:px-6 py-3.5 border-t border-slate-200/70 dark:border-white/10">
              <div className="text-xs text-slate-600 dark:text-slate-400 font-mono-num">
                {L('المعروض:', 'Showing:')} <strong>{filteredLogs.length}</strong> {L('من أصل', 'of')} <strong>{logs.length}</strong>
              </div>
              <button
                type="button"
                onClick={onClose}
                className="accent-btn rounded-xl px-4 py-2 min-h-[38px] text-xs font-semibold text-white cursor-pointer"
              >
                {L('إغلاق', 'Close')}
              </button>
            </div>
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  );
};
