import React, { useEffect, useMemo, useState } from 'react';
import {
  ArrowDownToLine,
  ArrowUpDown,
  Ban,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Clock,
  FileSpreadsheet,
  History,
  Image as ImageIcon,
  Phone,
  RefreshCw,
  Search,
  ShieldCheck,
  Trash2,
  X,
} from 'lucide-react';
import {
  collectReportAttachments,
  extractUserWorkspaceSheets,
  filterAndSortUserSheetRows,
  getCellDisplayValueForReport,
  paginateUserSheetRows,
  resolveUserSheetColumns,
  type UserSheetDelayFilter,
  type UserSheetSortDirection,
  type UserWorkspaceSheetSource,
} from '../utils/userExcelSheetLogic.ts';
import { sanitizeTelHref } from '../utils/telemetrySync.ts';
import type { ReportRecord } from '../utils/reportLogic.ts';

export interface UserExcelSheetActivityLog {
  id: string;
  timestamp: string;
  action?: string;
  summary: string;
  title?: string;
}

export interface UserExcelSheetWorkspace extends UserWorkspaceSheetSource {
  deviceId: string;
  version?: string;
  lastSyncedAt?: string;
  isBanned?: boolean;
  bannedReason?: string;
  activityLogs?: UserExcelSheetActivityLog[];
}

interface UserExcelSheetPanelProps {
  workspace: UserExcelSheetWorkspace;
  lowSpecMode: boolean;
  localDeviceId: string;
  directPulling: boolean;
  banBusy: boolean;
  isEn: boolean;
  delayThreshold?: number;
  hasPullToDevice?: boolean;
  onClose: () => void;
  onDirectPull: (userKey: string) => void;
  onPullToDevice?: (workspace: UserExcelSheetWorkspace) => void;
  onExportExcel: (userKey: string) => void;
  onBanUser: (workspace: UserExcelSheetWorkspace) => void;
  onUnbanUser: (workspace: UserExcelSheetWorkspace) => void;
  onRequestDeleteReport?: (params: {
    userKey: string;
    reportId: string;
    workOrder: string;
    mode: 'dashboard_only' | 'dashboard_and_user';
  }) => void;
}

export const UserExcelSheetPanel: React.FC<UserExcelSheetPanelProps> = ({
  workspace,
  lowSpecMode,
  localDeviceId,
  directPulling,
  banBusy,
  isEn,
  delayThreshold = 15,
  hasPullToDevice = false,
  onClose,
  onDirectPull,
  onPullToDevice,
  onExportExcel,
  onBanUser,
  onUnbanUser,
  onRequestDeleteReport,
}) => {
  const sheets = useMemo(
    () => extractUserWorkspaceSheets(workspace, isEn),
    [workspace, isEn]
  );
  const [activeSheetId, setActiveSheetId] = useState<string>('__main__');
  const [searchQuery, setSearchQuery] = useState<string>('');
  const [monthFilter, setMonthFilter] = useState<string>('all');
  const [delayFilter, setDelayFilter] = useState<UserSheetDelayFilter>('all');
  const [sortKey, setSortKey] = useState<string>('م');
  const [sortDirection, setSortDirection] = useState<UserSheetSortDirection>('asc');
  const [page, setPage] = useState<number>(1);
  const [selectedCell, setSelectedCell] = useState<{
    ref: string;
    label: string;
    value: string;
  } | null>(null);
  const [lightboxImage, setLightboxImage] = useState<{
    label: string;
    dataUrl: string;
    workOrder: string;
  } | null>(null);

  useEffect(() => {
    setActiveSheetId('__main__');
    setSearchQuery('');
    setMonthFilter('all');
    setDelayFilter('all');
    setSortKey('م');
    setSortDirection('asc');
    setPage(1);
    setSelectedCell(null);
    setLightboxImage(null);
  }, [workspace.userKey]);

  const activeSheet = useMemo(
    () => sheets.find((s) => s.id === activeSheetId) || sheets[0],
    [sheets, activeSheetId]
  );

  const columns = useMemo(() => {
    if (!activeSheet) return [];
    return resolveUserSheetColumns(activeSheet, isEn);
  }, [activeSheet, isEn]);

  const availableMonths = useMemo(() => {
    const set = new Set<string>();
    for (const r of activeSheet?.reports || []) {
      if (r.monthYear) set.add(r.monthYear);
    }
    return Array.from(set);
  }, [activeSheet]);

  const processedRows = useMemo(() => {
    return filterAndSortUserSheetRows(activeSheet?.reports || [], {
      searchQuery,
      monthFilter,
      delayFilter,
      delayThreshold,
      sortKey,
      sortDirection,
    });
  }, [activeSheet, searchQuery, monthFilter, delayFilter, delayThreshold, sortKey, sortDirection]);

  const pagination = useMemo(
    () => paginateUserSheetRows(processedRows, page, lowSpecMode, delayThreshold),
    [processedRows, page, lowSpecMode, delayThreshold]
  );

  const safeTel = workspace.operatorPhone ? sanitizeTelHref(workspace.operatorPhone) : '';
  const totalLogsCount = workspace.activityLogs?.length || 0;
  const isShowingLogsTab = activeSheetId === '__logs__';

  const toggleSortColumn = (colKey: string) => {
    if (sortKey === colKey) {
      setSortDirection((prev) => (prev === 'asc' ? 'desc' : 'asc'));
    } else {
      setSortKey(colKey);
      setSortDirection('asc');
    }
    setPage(1);
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="user-excel-sheet-title"
      data-testid="dashboard-user-workspace-modal"
      data-low-spec-mode={String(lowSpecMode)}
      className={`fixed inset-0 z-50 flex items-center justify-center p-2 sm:p-4 ${
        lowSpecMode
          ? 'bg-slate-950/90'
          : 'bg-slate-950/75 backdrop-blur-sm transition-opacity duration-150'
      }`}
      onClick={onClose}
    >
      <div
        data-testid="user-excel-sheet-panel"
        onClick={(e) => e.stopPropagation()}
        className={`w-full max-w-[1440px] h-[92dvh] flex flex-col rounded-xl border border-slate-300 dark:border-slate-700 overflow-hidden shadow-2xl ${
          lowSpecMode
            ? 'bg-white dark:bg-slate-950'
            : 'bg-white/95 dark:bg-slate-950/95'
        }`}
      >
        {/* Top Workbook Header */}
        <header className="flex flex-wrap items-center justify-between gap-2 px-3 sm:px-4 py-2.5 border-b border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-900">
          <div className="min-w-0 flex-1 space-y-0.5">
            <div className="flex flex-wrap items-center gap-2">
              <FileSpreadsheet className="w-4 h-4 text-emerald-700 dark:text-emerald-400 shrink-0" />
              <h3
                id="user-excel-sheet-title"
                className="text-sm sm:text-base font-bold text-slate-900 dark:text-white truncate"
              >
                {workspace.operatorName || (isEn ? 'General Operator' : 'مستخدم_عام')}
              </h3>
              {workspace.isBanned && (
                <span className="text-[11px] font-bold text-rose-700 dark:text-rose-400">
                  · {isEn ? 'Banned' : 'محظور'}
                </span>
              )}
              {lowSpecMode && (
                <span
                  data-testid="user-sheet-low-spec-indicator"
                  className="text-[10px] font-mono text-amber-700 dark:text-amber-300"
                >
                  · {isEn ? 'Low-Spec Grid (50/pg)' : 'وضع الأجهزة الضعيفة (50 صف/صفحة)'}
                </span>
              )}
            </div>
            <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[11px] text-slate-600 dark:text-slate-400 font-mono-num">
              {safeTel ? (
                <a
                  href={`tel:${safeTel}`}
                  dir="ltr"
                  className="inline-flex items-center gap-1 text-emerald-700 dark:text-emerald-400 hover:underline"
                >
                  <Phone className="w-3 h-3" />
                  <span>{workspace.operatorPhone}</span>
                </a>
              ) : (
                <span>{isEn ? 'No phone' : 'بدون هاتف'}</span>
              )}
              <span>·</span>
              <span>{workspace.deviceId}</span>
              <span>·</span>
              <span>{workspace.programName || (isEn ? 'Tracking System' : 'نظام المتابعة')}</span>
              <span>·</span>
              <strong className="text-slate-800 dark:text-slate-200">
                {pagination.stats.totalRows} {isEn ? 'rows' : 'صف'}
              </strong>
              <span>·</span>
              <span>
                {pagination.stats.withImagesCount} {isEn ? 'with images' : 'بصور مرفقة'}
              </span>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-1.5 shrink-0">
            {workspace.isBanned ? (
              <button
                type="button"
                disabled={banBusy}
                onClick={() => onUnbanUser(workspace)}
                className="min-h-[36px] inline-flex items-center gap-1.5 rounded-lg border border-emerald-500/40 bg-emerald-50 dark:bg-emerald-950/50 text-emerald-700 dark:text-emerald-300 px-2.5 py-1.5 text-xs font-bold"
              >
                <ShieldCheck className="w-3.5 h-3.5" />
                <span>{isEn ? 'Unban' : 'فك الحظر'}</span>
              </button>
            ) : (
              workspace.deviceId !== localDeviceId && (
                <button
                  type="button"
                  disabled={banBusy}
                  onClick={() => onBanUser(workspace)}
                  className="min-h-[36px] inline-flex items-center gap-1.5 rounded-lg border border-rose-500/35 bg-rose-50 dark:bg-rose-950/40 text-rose-700 dark:text-rose-300 px-2.5 py-1.5 text-xs font-bold"
                >
                  <Ban className="w-3.5 h-3.5" />
                  <span>{isEn ? 'Ban' : 'حظر'}</span>
                </button>
              )
            )}

            <button
              type="button"
              disabled={directPulling}
              data-testid="direct-pull-modal-btn"
              onClick={() => onDirectPull(workspace.userKey)}
              className="min-h-[36px] inline-flex items-center gap-1.5 rounded-lg bg-indigo-600 hover:bg-indigo-500 text-white px-2.5 py-1.5 text-xs font-bold disabled:opacity-50"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${directPulling ? 'animate-spin' : ''}`} />
              <span>{isEn ? 'Direct Pull' : 'سحب مباشر'}</span>
            </button>

            {hasPullToDevice && onPullToDevice && (
              <button
                type="button"
                onClick={() => onPullToDevice(workspace)}
                className="min-h-[36px] inline-flex items-center gap-1.5 rounded-lg bg-[#1E3A5F] hover:bg-[#162d4b] dark:bg-emerald-600 dark:hover:bg-emerald-500 text-white px-2.5 py-1.5 text-xs font-bold"
              >
                <ArrowDownToLine className="w-3.5 h-3.5" />
                <span>{isEn ? 'Pull to Device' : 'سحب لجهازي'}</span>
              </button>
            )}

            <button
              type="button"
              disabled={!workspace.reports?.length}
              onClick={() => onExportExcel(workspace.userKey)}
              className="min-h-[36px] inline-flex items-center gap-1.5 rounded-lg bg-emerald-700 hover:bg-emerald-600 text-white px-2.5 py-1.5 text-xs font-bold disabled:opacity-45"
            >
              <FileSpreadsheet className="w-3.5 h-3.5" />
              <span>Excel (.xlsx)</span>
            </button>

            <button
              type="button"
              onClick={onClose}
              data-testid="close-user-excel-sheet-btn"
              aria-label={isEn ? 'Close user sheet' : 'إغلاق لوحة المستخدم'}
              className="min-h-[36px] min-w-[36px] inline-flex items-center justify-center rounded-lg border border-slate-300 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:bg-slate-200/70 dark:hover:bg-slate-800"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </header>

        {/* Toolbar: Search + Month Filter + Delay/Attachments Segmented Control */}
        {!isShowingLogsTab && (
          <div className="flex flex-wrap items-center justify-between gap-2 px-3 sm:px-4 py-2 border-b border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-950">
            <div className="flex flex-wrap items-center gap-2 flex-1 min-w-[220px]">
              <div className="relative flex-1 min-w-[180px] max-w-md">
                <Search className="w-3.5 h-3.5 text-slate-400 absolute start-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                <input
                  type="text"
                  data-testid="user-sheet-search-input"
                  value={searchQuery}
                  onChange={(e) => {
                    setSearchQuery(e.target.value);
                    setPage(1);
                  }}
                  placeholder={
                    isEn
                      ? 'Filter rows (work order, contractor, location, custom fields)...'
                      : 'بحث وتصفية في الخلايا (أمر العمل، المقاول، الموقع، الحقول المخصصة)...'
                  }
                  className="w-full min-h-[36px] rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 ps-8 pe-2.5 py-1 text-xs text-slate-900 dark:text-white placeholder-slate-400 focus:border-emerald-600 focus:outline-none"
                />
              </div>

              {availableMonths.length > 0 && (
                <select
                  aria-label={isEn ? 'Filter by month' : 'تصفية حسب الشهر'}
                  data-testid="user-sheet-month-select"
                  value={monthFilter}
                  onChange={(e) => {
                    setMonthFilter(e.target.value);
                    setPage(1);
                  }}
                  className="min-h-[36px] rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 px-2.5 py-1 text-xs font-mono-num text-slate-800 dark:text-slate-100"
                >
                  <option value="all">{isEn ? 'All Months' : 'جميع الأشهر'}</option>
                  {availableMonths.map((m) => (
                    <option key={m} value={m}>
                      {m}
                    </option>
                  ))}
                </select>
              )}
            </div>

            <div className="flex flex-wrap items-center gap-1" role="group" aria-label={isEn ? 'Filter rows' : 'تصفية الصفوف'}>
              {(
                [
                  { id: 'all', label: isEn ? 'All' : 'الكل' },
                  { id: 'delayed', label: isEn ? `Delayed (${pagination.stats.delayedCount})` : `المتأخرة (${pagination.stats.delayedCount})` },
                  { id: 'on_time', label: isEn ? 'On Time' : 'في الوقت' },
                  { id: 'with_attachments', label: isEn ? `Images (${pagination.stats.withImagesCount})` : `بصور (${pagination.stats.withImagesCount})` },
                ] as const
              ).map((opt) => (
                <button
                  key={opt.id}
                  type="button"
                  data-testid={`user-sheet-filter-${opt.id}`}
                  onClick={() => {
                    setDelayFilter(opt.id);
                    setPage(1);
                  }}
                  className={`min-h-[34px] px-2.5 py-1 rounded-lg text-[11px] font-semibold border transition-colors ${
                    delayFilter === opt.id
                      ? 'bg-[#1E3A5F] text-white border-[#1E3A5F] dark:bg-emerald-600 dark:border-emerald-600'
                      : 'bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-300 border-slate-300 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800'
                  }`}
                >
                  {opt.label}
                </button>
              ))}
            </div>
          </div>
        )}

        {/* Excel Formula / Active Cell Inspection Bar */}
        {!isShowingLogsTab && (
          <div className="flex items-center gap-2 px-3 sm:px-4 py-1.5 border-b border-slate-200 dark:border-slate-800 bg-slate-100/80 dark:bg-slate-900/90 text-[11px]">
            <span className="font-mono-num font-bold text-[#1E3A5F] dark:text-sky-300 min-w-[44px] shrink-0">
              {selectedCell ? selectedCell.ref : 'A1'}
            </span>
            <span className="text-slate-400">|</span>
            <span className="font-semibold text-slate-600 dark:text-slate-400 shrink-0">
              {selectedCell ? selectedCell.label : activeSheet?.title}
            </span>
            <span className="text-slate-400">:</span>
            <span
              data-testid="user-sheet-formula-value"
              className="text-slate-900 dark:text-slate-100 truncate font-mono-num"
            >
              {selectedCell
                ? selectedCell.value
                : isEn
                ? `Click any cell to inspect · Avg delay ${pagination.stats.avgDelayMinutes}m`
                : `اضغط على أي خلية لعرض قيمتها كاملة · متوسط التأخير ${pagination.stats.avgDelayMinutes} د`}
            </span>
          </div>
        )}

        {/* Main Scrollable Spreadsheet Canvas or Activity Logs */}
        <div className="flex-1 min-h-0 overflow-auto overscroll-contain touch-pan-x touch-pan-y bg-white dark:bg-slate-950">
          {isShowingLogsTab ? (
            <div className="p-3 sm:p-4 space-y-2">
              {(workspace.activityLogs || []).length === 0 ? (
                <div className="py-12 text-center text-xs text-slate-500">
                  {isEn ? 'No activity logs recorded for this user.' : 'لا توجد حركات مسجلة لهذا المستخدم.'}
                </div>
              ) : (
                (workspace.activityLogs || []).slice(0, lowSpecMode ? 50 : 200).map((log, idx) => (
                  <div
                    key={log.id || `log-${idx}`}
                    className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-1 rounded-lg border border-slate-200 dark:border-slate-800 px-3 py-2 text-xs"
                  >
                    <span className="font-medium text-slate-900 dark:text-slate-100 break-words">
                      {log.summary || log.title}
                    </span>
                    <span className="font-mono-num text-[11px] text-slate-500 shrink-0">
                      {new Date(log.timestamp).toLocaleString(isEn ? 'en-US' : 'ar-SA', {
                        month: 'numeric',
                        day: 'numeric',
                        hour: '2-digit',
                        minute: '2-digit',
                      })}
                    </span>
                  </div>
                ))
              )}
            </div>
          ) : pagination.visibleRows.length === 0 ? (
            <div className="h-full flex flex-col items-center justify-center p-8 text-center text-xs text-slate-500 dark:text-slate-400">
              <FileSpreadsheet className="w-8 h-8 mb-2 opacity-40" />
              <p>{isEn ? 'No rows match the active filter.' : 'لا توجد صفوف مطابقة للتصفية الحالية.'}</p>
            </div>
          ) : (
            <table
              data-testid="user-excel-sheet-table"
              className="w-full min-w-max border-collapse text-start text-xs"
            >
              <thead className="sticky top-0 z-20 bg-slate-100 dark:bg-slate-900 text-slate-700 dark:text-slate-200">
                {/* Excel Column Letters Row (A, B, C...) */}
                <tr className="border-b border-slate-300 dark:border-slate-700 text-[10px] font-mono-num text-slate-500 dark:text-slate-400">
                  <th className="sticky start-0 z-30 w-11 px-2 py-1 text-center bg-slate-200 dark:bg-slate-800 border-l border-slate-300 dark:border-slate-700">
                    #
                  </th>
                  {columns.map((col) => (
                    <th
                      key={`letter-${col.key}`}
                      className="px-2.5 py-1 text-center font-bold bg-slate-100 dark:bg-slate-900 border-l border-slate-300 dark:border-slate-700"
                    >
                      {col.colLetter}
                    </th>
                  ))}
                  {activeSheet?.isMain && onRequestDeleteReport && (
                    <th className="px-2.5 py-1 text-center font-bold bg-slate-100 dark:bg-slate-900 border-l border-slate-300 dark:border-slate-700">
                      {isEn ? 'CTRL' : 'إجراء'}
                    </th>
                  )}
                </tr>

                {/* Sortable Column Headers */}
                <tr className="border-b-2 border-slate-300 dark:border-slate-700">
                  <th className="sticky start-0 z-30 w-11 px-2 py-2 text-center bg-slate-200 dark:bg-slate-800 border-l border-slate-300 dark:border-slate-700 font-bold">
                    {isEn ? 'Row' : 'الصف'}
                  </th>
                  {columns.map((col) => {
                    const isSorted = sortKey === col.key;
                    return (
                      <th
                        key={col.key}
                        className="border-l border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 p-0"
                      >
                        <button
                          type="button"
                          onClick={() => toggleSortColumn(col.key)}
                          data-testid={`user-sheet-sort-${col.colLetter}`}
                          className="w-full flex items-center justify-between gap-1.5 px-2.5 py-2 text-start font-bold hover:bg-slate-200/70 dark:hover:bg-slate-800/80 whitespace-nowrap"
                        >
                          <span>{col.title}</span>
                          <ArrowUpDown
                            className={`w-3 h-3 shrink-0 ${
                              isSorted
                                ? 'text-emerald-600 dark:text-emerald-400'
                                : 'text-slate-400 opacity-60'
                            }`}
                          />
                        </button>
                      </th>
                    );
                  })}
                  {activeSheet?.isMain && onRequestDeleteReport && (
                    <th className="px-2.5 py-2 text-center font-bold border-l border-slate-300 dark:border-slate-700 whitespace-nowrap">
                      {isEn ? 'Dashboard Control' : 'إدارة'}
                    </th>
                  )}
                </tr>
              </thead>

              <tbody className="divide-y divide-slate-200 dark:divide-slate-800">
                {pagination.visibleRows.map((rep: ReportRecord, localIdx: number) => {
                  const rowNum = pagination.startRowIndex + localIdx + 1;
                  const delay = Number(rep.assignmentDelayMinutes) || 0;
                  const isDelayed = delay > delayThreshold;
                  const attachments = collectReportAttachments(
                    rep,
                    activeSheet?.customColumns || [],
                    isEn
                  );

                  return (
                    <tr
                      key={rep.id || `${rowNum}`}
                      data-testid={`user-sheet-row-${rowNum}`}
                      className={
                        localIdx % 2 === 0
                          ? 'bg-white dark:bg-slate-950 hover:bg-sky-50/70 dark:hover:bg-slate-900/80'
                          : 'bg-slate-50/70 dark:bg-slate-900/40 hover:bg-sky-50/70 dark:hover:bg-slate-900/80'
                      }
                    >
                      {/* Sticky Excel Row Number Header */}
                      <td className="sticky start-0 z-10 w-11 px-2 py-2 text-center font-mono-num font-bold text-slate-600 dark:text-slate-400 bg-slate-100 dark:bg-slate-900 border-l border-slate-300 dark:border-slate-700">
                        {rowNum}
                      </td>

                      {columns.map((col) => {
                        const cellRef = `${col.colLetter}${rowNum + 1}`;
                        const isSelected = selectedCell?.ref === cellRef;

                        if (col.kind === 'attachments') {
                          return (
                            <td
                              key={`${rep.id}-${col.key}`}
                              onClick={() =>
                                setSelectedCell({
                                  ref: cellRef,
                                  label: col.title,
                                  value:
                                    attachments.length > 0
                                      ? attachments.map((a) => a.label).join(' · ')
                                      : isEn
                                      ? 'No attached photos'
                                      : 'لا توجد صور مرفقة',
                                })
                              }
                              className={`px-2.5 py-1.5 border-l border-slate-200 dark:border-slate-800 whitespace-nowrap ${
                                isSelected ? 'ring-2 ring-inset ring-emerald-600' : ''
                              }`}
                            >
                              {attachments.length === 0 ? (
                                <span className="text-slate-400">—</span>
                              ) : (
                                <div className="flex items-center gap-1.5">
                                  {attachments.slice(0, 3).map((att, attIdx) => (
                                    <button
                                      key={`${rep.id}-att-${attIdx}`}
                                      type="button"
                                      onClick={(e) => {
                                        e.stopPropagation();
                                        setLightboxImage({
                                          label: att.label,
                                          dataUrl: att.dataUrl,
                                          workOrder: rep.workOrder || String(rowNum),
                                        });
                                      }}
                                      title={att.label}
                                      className="inline-flex items-center gap-1 rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 p-0.5 hover:border-emerald-500"
                                    >
                                      {lowSpecMode ? (
                                        <span className="px-1.5 py-0.5 text-[10px] font-semibold text-sky-700 dark:text-sky-300 inline-flex items-center gap-1">
                                          <ImageIcon className="w-3 h-3" />
                                          {att.label}
                                        </span>
                                      ) : (
                                        <img
                                          src={att.dataUrl}
                                          alt={att.label}
                                          loading="lazy"
                                          className="w-8 h-6 object-cover rounded-sm"
                                        />
                                      )}
                                    </button>
                                  ))}
                                  {attachments.length > 3 && (
                                    <span className="text-[10px] font-mono-num text-slate-500">
                                      +{attachments.length - 3}
                                    </span>
                                  )}
                                </div>
                              )}
                            </td>
                          );
                        }

                        const rawCustomVal =
                          col.kind === 'custom' ? rep.customValues?.[col.key] : undefined;
                        if (
                          typeof rawCustomVal === 'string' &&
                          rawCustomVal.startsWith('data:image/')
                        ) {
                          return (
                            <td
                              key={`${rep.id}-${col.key}`}
                              onClick={() =>
                                setLightboxImage({
                                  label: col.title,
                                  dataUrl: rawCustomVal,
                                  workOrder: rep.workOrder || String(rowNum),
                                })
                              }
                              className="px-2.5 py-1.5 border-l border-slate-200 dark:border-slate-800 whitespace-nowrap cursor-pointer"
                            >
                              {lowSpecMode ? (
                                <span className="text-[11px] font-semibold text-sky-700 dark:text-sky-300 underline">
                                  {isEn ? 'View Image' : 'عرض الصورة'}
                                </span>
                              ) : (
                                <img
                                  src={rawCustomVal}
                                  alt={col.title}
                                  loading="lazy"
                                  className="w-8 h-6 object-cover rounded-sm border border-slate-300 dark:border-slate-700"
                                />
                              )}
                            </td>
                          );
                        }

                        const cellValue = getCellDisplayValueForReport(rep, col.key, rowNum, isEn);
                        const isDelayCol = col.key === 'التسجيل&للاسناد';
                        const isMonoCol =
                          col.key === 'أمر العمل \\ العملية' ||
                          col.key === 'تاريخ العملية' ||
                          col.key === 'تاريخ الإسناد' ||
                          col.key === 'وقت بدء العملية' ||
                          col.key === 'وقت إسناد العملية' ||
                          col.key === 'وقت الاستلام بالواتساب' ||
                          col.key === 'م' ||
                          isDelayCol;

                        return (
                          <td
                            key={`${rep.id}-${col.key}`}
                            onClick={() =>
                              setSelectedCell({
                                ref: cellRef,
                                label: col.title,
                                value: cellValue,
                              })
                            }
                            className={`px-2.5 py-2 border-l border-slate-200 dark:border-slate-800 max-w-[260px] truncate cursor-cell ${
                              isMonoCol ? 'font-mono-num whitespace-nowrap' : 'whitespace-nowrap'
                            } ${
                              isDelayCol
                                ? isDelayed
                                  ? 'text-rose-700 dark:text-rose-400 font-bold bg-rose-50/70 dark:bg-rose-950/30'
                                  : 'text-emerald-700 dark:text-emerald-400 font-bold'
                                : 'text-slate-800 dark:text-slate-200'
                            } ${isSelected ? 'ring-2 ring-inset ring-emerald-600' : ''}`}
                          >
                            {isDelayCol ? (
                              <span className="inline-flex items-center gap-1">
                                {isDelayed ? (
                                  <Clock className="w-3 h-3 shrink-0" />
                                ) : (
                                  <CheckCircle2 className="w-3 h-3 shrink-0" />
                                )}
                                {cellValue}
                              </span>
                            ) : (
                              cellValue
                            )}
                          </td>
                        );
                      })}

                      {activeSheet?.isMain && onRequestDeleteReport && (
                        <td className="px-2 py-1.5 border-l border-slate-200 dark:border-slate-800 whitespace-nowrap">
                          <div className="flex items-center gap-1">
                            <button
                              type="button"
                              onClick={() =>
                                onRequestDeleteReport({
                                  userKey: workspace.userKey,
                                  reportId: rep.id,
                                  workOrder: rep.workOrder,
                                  mode: 'dashboard_only',
                                })
                              }
                              title={isEn ? 'Delete from dashboard only' : 'حذف من الداش بورد فقط'}
                              className="px-1.5 py-1 rounded border border-amber-500/35 bg-amber-50 dark:bg-amber-950/40 text-amber-800 dark:text-amber-300 text-[10px] font-bold"
                            >
                              {isEn ? 'Dash' : 'هنا'}
                            </button>
                            <button
                              type="button"
                              onClick={() =>
                                onRequestDeleteReport({
                                  userKey: workspace.userKey,
                                  reportId: rep.id,
                                  workOrder: rep.workOrder,
                                  mode: 'dashboard_and_user',
                                })
                              }
                              title={isEn ? 'Delete from dashboard and user device' : 'حذف من الداش بورد وجهاز المستخدم'}
                              className="inline-flex items-center gap-0.5 px-1.5 py-1 rounded border border-rose-500/35 bg-rose-50 dark:bg-rose-950/40 text-rose-700 dark:text-rose-300 text-[10px] font-bold"
                            >
                              <Trash2 className="w-2.5 h-2.5" />
                              {isEn ? 'Both' : 'جهتين'}
                            </button>
                          </div>
                        </td>
                      )}
                    </tr>
                  );
                })}
              </tbody>
            </table>
          )}
        </div>

        {/* Bottom Excel Workbook Tabs & Pagination Strip */}
        <footer className="flex flex-wrap items-center justify-between gap-2 px-3 sm:px-4 py-2 border-t border-slate-300 dark:border-slate-700 bg-slate-100 dark:bg-slate-900">
          <div className="flex items-center gap-1 overflow-x-auto max-w-full">
            {sheets.map((sheet) => {
              const active = activeSheetId === sheet.id;
              return (
                <button
                  key={sheet.id}
                  type="button"
                  data-testid={`user-sheet-tab-${sheet.id}`}
                  onClick={() => {
                    setActiveSheetId(sheet.id);
                    setPage(1);
                    setSelectedCell(null);
                  }}
                  className={`px-3 py-1.5 rounded-t-lg text-xs font-bold whitespace-nowrap border-b-2 transition-colors ${
                    active
                      ? 'bg-white dark:bg-slate-950 text-[#1E3A5F] dark:text-emerald-400 border-[#1E3A5F] dark:border-emerald-400'
                      : 'text-slate-600 dark:text-slate-400 border-transparent hover:bg-slate-200/70 dark:hover:bg-slate-800'
                  }`}
                >
                  {sheet.title} ({sheet.reports.length})
                </button>
              );
            })}
            <button
              type="button"
              data-testid="user-sheet-tab-logs"
              onClick={() => setActiveSheetId('__logs__')}
              className={`inline-flex items-center gap-1 px-3 py-1.5 rounded-t-lg text-xs font-bold whitespace-nowrap border-b-2 transition-colors ${
                isShowingLogsTab
                  ? 'bg-white dark:bg-slate-950 text-[#1E3A5F] dark:text-emerald-400 border-[#1E3A5F] dark:border-emerald-400'
                  : 'text-slate-600 dark:text-slate-400 border-transparent hover:bg-slate-200/70 dark:hover:bg-slate-800'
              }`}
            >
              <History className="w-3.5 h-3.5" />
              <span>
                {isEn ? 'Activity' : 'سجل الحركات'} ({totalLogsCount})
              </span>
            </button>
          </div>

          {!isShowingLogsTab && pagination.totalPages > 1 && (
            <div className="flex items-center gap-1.5 text-xs font-mono-num">
              <button
                type="button"
                disabled={pagination.currentPage <= 1}
                onClick={() => setPage((p) => Math.max(1, p - 1))}
                className="p-1.5 rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 disabled:opacity-40"
                aria-label={isEn ? 'Previous page' : 'الصفحة السابقة'}
              >
                {isEn ? (
                  <ChevronLeft className="w-3.5 h-3.5" />
                ) : (
                  <ChevronRight className="w-3.5 h-3.5" />
                )}
              </button>
              <span className="text-slate-700 dark:text-slate-300">
                {pagination.currentPage} / {pagination.totalPages}
              </span>
              <button
                type="button"
                disabled={pagination.currentPage >= pagination.totalPages}
                onClick={() => setPage((p) => Math.min(pagination.totalPages, p + 1))}
                className="p-1.5 rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 disabled:opacity-40"
                aria-label={isEn ? 'Next page' : 'الصفحة التالية'}
              >
                {isEn ? (
                  <ChevronRight className="w-3.5 h-3.5" />
                ) : (
                  <ChevronLeft className="w-3.5 h-3.5" />
                )}
              </button>
            </div>
          )}
        </footer>

        {/* Inline Attachment Lightbox Overlay */}
        {lightboxImage && (
          <div
            role="dialog"
            aria-modal="true"
            data-testid="user-sheet-image-lightbox"
            onClick={() => setLightboxImage(null)}
            className="fixed inset-0 z-[60] flex items-center justify-center bg-slate-950/85 p-4"
          >
            <div
              onClick={(e) => e.stopPropagation()}
              className="max-w-2xl w-full rounded-xl border border-slate-700 bg-slate-900 overflow-hidden"
            >
              <div className="flex items-center justify-between px-4 py-2.5 border-b border-slate-800 text-xs text-white">
                <span className="font-bold">
                  {lightboxImage.label} · {lightboxImage.workOrder}
                </span>
                <button
                  type="button"
                  onClick={() => setLightboxImage(null)}
                  aria-label={isEn ? 'Close image preview' : 'إغلاق معاينة الصورة'}
                  className="p-1 rounded hover:bg-white/10"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
              <div className="p-3 flex items-center justify-center bg-black/50 max-h-[75dvh]">
                <img
                  src={lightboxImage.dataUrl}
                  alt={lightboxImage.label}
                  className="max-h-[68dvh] w-auto object-contain rounded"
                />
              </div>
            </div>
          </div>
        )}
      </div>
    </div>
  );
};
