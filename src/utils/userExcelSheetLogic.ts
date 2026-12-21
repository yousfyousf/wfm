/**
 * src/utils/userExcelSheetLogic.ts
 *
 * Pure workbook, column, sorting, filtering, attachment indexing,
 * and Auto Low-Spec pagination logic for the Dashboard User Excel-Sheet Panel.
 */

import {
  classifyReportDelay,
  EXCEL_COLUMNS,
  normalizeCustomColumnType,
  normalizeMonthKey,
  recordMonthKey,
  parseDateDDMMYYYY,
  type CustomColumn,
  type ReportRecord,
} from './reportLogic.ts';

export interface UserWorkspaceSheetColumn {
  key: string;
  title: string;
  colLetter: string;
  kind: 'index' | 'base' | 'custom' | 'attachments';
  customType?: string;
}

export interface UserWorkspaceSheet {
  id: string;
  title: string;
  isMain: boolean;
  reports: ReportRecord[];
  customColumns: CustomColumn[];
  columnTitles: Record<string, string>;
}

export interface UserWorkspaceSheetSource {
  userKey: string;
  operatorName: string;
  operatorPhone?: string;
  programName?: string;
  columnTitles?: Record<string, string>;
  reports?: ReportRecord[];
  customColumns?: Array<{ id: string; name: string; type?: CustomColumn['type'] | string }>;
  templateSchemas?: Record<string, unknown> | unknown[];
  customTemplates?: Array<{ id?: string; name?: string }>;
  templateReports?: Record<string, ReportRecord[]>;
}

export type UserSheetDelayFilter = 'all' | 'delayed' | 'on_time' | 'with_attachments';
export type UserSheetSortDirection = 'asc' | 'desc';

export const USER_SHEET_LOW_SPEC_PAGE_SIZE = 50;
export const USER_SHEET_STANDARD_PAGE_SIZE = 200;

export function getExcelColumnLetterLabel(zeroIndex: number): string {
  let n = Math.max(0, Math.floor(zeroIndex));
  let label = '';
  while (n >= 0) {
    label = String.fromCharCode(65 + (n % 26)) + label;
    n = Math.floor(n / 26) - 1;
  }
  return label;
}

export function extractUserWorkspaceSheets(
  workspace: UserWorkspaceSheetSource,
  isEn = false
): UserWorkspaceSheet[] {
  const sheets: UserWorkspaceSheet[] = [
    {
      id: '__main__',
      title:
        workspace.programName?.trim() || (isEn ? 'Main Reports' : 'البلاغات الأساسية'),
      isMain: true,
      reports: Array.isArray(workspace.reports) ? workspace.reports : [],
      customColumns: Array.isArray(workspace.customColumns)
        ? workspace.customColumns.map((col) => ({
            id: col.id,
            name: col.name,
            type: normalizeCustomColumnType(col.type),
          }))
        : [],
      columnTitles: workspace.columnTitles || {},
    },
  ];

  const schemasMap =
    workspace.templateSchemas &&
    typeof workspace.templateSchemas === 'object' &&
    !Array.isArray(workspace.templateSchemas)
      ? (workspace.templateSchemas as Record<string, Record<string, unknown>>)
      : {};

  const tplNameById = new Map<string, string>();
  if (Array.isArray(workspace.customTemplates)) {
    for (const tpl of workspace.customTemplates) {
      if (tpl && typeof tpl.id === 'string' && typeof tpl.name === 'string') {
        tplNameById.set(tpl.id, tpl.name);
      }
    }
  }

  if (workspace.templateReports && typeof workspace.templateReports === 'object') {
    for (const [tabId, list] of Object.entries(workspace.templateReports)) {
      if (!Array.isArray(list) || list.length === 0) continue;
      const schema = schemasMap[tabId];
      const tplCustomCols = Array.isArray(schema?.customColumns)
        ? (schema.customColumns as CustomColumn[])
        : [];
      const tplTitles =
        schema?.columnTitles && typeof schema.columnTitles === 'object'
          ? (schema.columnTitles as Record<string, string>)
          : {};
      const sheetName =
        tplNameById.get(tabId) ||
        (typeof schema?.programName === 'string' && schema.programName.trim()) ||
        list.find((r) => typeof r.programName === 'string' && r.programName.trim())?.programName ||
        tabId;
      sheets.push({
        id: tabId,
        title: String(sheetName),
        isMain: false,
        reports: list,
        customColumns: tplCustomCols,
        columnTitles: tplTitles,
      });
    }
  }

  return sheets;
}

// English display titles for the built-in Excel column keys. Keys themselves
// stay unchanged (they are the stored schema); user-customized columnTitles
// and custom column names are user data and are shown as-is.
const BASE_COLUMN_TITLES_EN: Record<string, string> = {
  'م': '#',
  'المقاول': 'Contractor',
  'نوع البلاغ': 'Report Type',
  'الموقع': 'Location',
  'أمر العمل \\ العملية': 'Work Order \\ Operation',
  'تاريخ العملية': 'Operation Date',
  'وقت بدء العملية': 'Operation Start Time',
  'وقت الاستلام بالواتساب': 'WhatsApp Received Time',
  'تاريخ الإسناد': 'Assignment Date',
  'وقت إسناد العملية': 'Assignment Time',
  'مشكلة البلاغ': 'Report Issue',
  'التسجيل&للاسناد': 'Assignment Delay',
  'مشكلة الإسناد': 'Assignment Issue',
  'صورة قبل': 'Before Photo',
  'صورة بعد': 'After Photo',
};

export function resolveUserSheetColumns(
  sheet: UserWorkspaceSheet,
  isEn = false
): UserWorkspaceSheetColumn[] {
  const cols: UserWorkspaceSheetColumn[] = [];
  const baseKeys = EXCEL_COLUMNS.filter(
    (k) => k !== 'صورة قبل' && k !== 'صورة بعد'
  );

  for (const baseKey of baseKeys) {
    cols.push({
      key: baseKey,
      title:
        sheet.columnTitles[baseKey] ||
        (isEn ? BASE_COLUMN_TITLES_EN[baseKey] || baseKey : baseKey),
      colLetter: getExcelColumnLetterLabel(cols.length),
      kind: baseKey === 'م' ? 'index' : 'base',
    });
  }

  const seenCustomIds = new Set<string>();
  for (const cc of sheet.customColumns) {
    if (!cc || !cc.id || seenCustomIds.has(cc.id)) continue;
    seenCustomIds.add(cc.id);
    cols.push({
      key: cc.id,
      title: sheet.columnTitles[cc.id] || cc.name || cc.id,
      colLetter: getExcelColumnLetterLabel(cols.length),
      kind: 'custom',
      customType: cc.type || 'text',
    });
  }

  // Discover any customValues keys present on reports even if schema didn't list them
  for (const rep of sheet.reports) {
    if (!rep.customValues || typeof rep.customValues !== 'object') continue;
    for (const [k, v] of Object.entries(rep.customValues)) {
      if (!k || seenCustomIds.has(k)) continue;
      if (v === undefined || v === null || String(v).trim() === '') continue;
      seenCustomIds.add(k);
      cols.push({
        key: k,
        title: sheet.columnTitles[k] || k,
        colLetter: getExcelColumnLetterLabel(cols.length),
        kind: 'custom',
        customType: typeof v === 'string' && v.startsWith('data:image/') ? 'image' : 'text',
      });
    }
  }

  cols.push({
    key: '__attachments__',
    title: isEn ? 'Attachments & Photos' : 'المرفقات والصور',
    colLetter: getExcelColumnLetterLabel(cols.length),
    kind: 'attachments',
  });

  return cols;
}

export function collectReportAttachments(
  rep: ReportRecord,
  customColumns: CustomColumn[] = [],
  isEn = false
): Array<{ label: string; dataUrl: string }> {
  const list: Array<{ label: string; dataUrl: string }> = [];
  if (typeof rep.beforeImageDataUrl === 'string' && rep.beforeImageDataUrl.startsWith('data:image/')) {
    list.push({
      label: rep.beforeImageName || (isEn ? 'Before Photo' : 'صورة قبل'),
      dataUrl: rep.beforeImageDataUrl,
    });
  }
  if (typeof rep.afterImageDataUrl === 'string' && rep.afterImageDataUrl.startsWith('data:image/')) {
    list.push({
      label: rep.afterImageName || (isEn ? 'After Photo' : 'صورة بعد'),
      dataUrl: rep.afterImageDataUrl,
    });
  }
  if (rep.customValues && typeof rep.customValues === 'object') {
    for (const [k, v] of Object.entries(rep.customValues)) {
      if (typeof v === 'string' && v.startsWith('data:image/')) {
        const col = customColumns.find((c) => c.id === k || c.name === k);
        list.push({ label: col?.name || k, dataUrl: v });
      }
    }
  }
  return list;
}

export function getCellDisplayValueForReport(
  rep: ReportRecord,
  colKey: string,
  rowIndexOneBased: number,
  isEn = false
): string {
  switch (colKey) {
    case 'م':
      return String(rowIndexOneBased);
    case 'المقاول':
      return rep.contractor || '—';
    case 'نوع البلاغ':
      return rep.reportType || '—';
    case 'الموقع':
      return rep.location || '—';
    case 'أمر العمل \\ العملية':
      return rep.workOrder || '—';
    case 'تاريخ العملية':
      return rep.operationDate || '—';
    case 'وقت بدء العملية':
      return rep.operationStartTime || '—';
    case 'وقت الاستلام بالواتساب':
      return rep.whatsappReceivedTime || '—';
    case 'تاريخ الإسناد':
      return rep.assignmentDate || '—';
    case 'وقت إسناد العملية':
      return rep.assignmentTime || '—';
    case 'مشكلة البلاغ':
      return rep.reportIssue || '—';
    case 'التسجيل&للاسناد':
      return `${Number(rep.assignmentDelayMinutes) || 0} ${isEn ? 'min' : 'د'}`;
    case 'مشكلة الإسناد':
      return rep.assignmentIssue || '—';
    case '__attachments__': {
      const count = collectReportAttachments(rep, [], isEn).length;
      return count > 0 ? `${count} ${isEn ? 'photo(s)' : 'صورة'}` : '—';
    }
    default: {
      const customVal = rep.customValues?.[colKey];
      if (typeof customVal === 'string' && customVal.startsWith('data:image/')) {
        return isEn ? 'Attached photo' : 'صورة مرفقة';
      }
      return customVal && String(customVal).trim() ? String(customVal) : '—';
    }
  }
}

export function filterAndSortUserSheetRows(
  reports: ReportRecord[],
  options: {
    searchQuery?: string;
    monthFilter?: string;
    delayFilter?: UserSheetDelayFilter;
    delayThreshold?: number;
    sortKey?: string;
    sortDirection?: UserSheetSortDirection;
  }
): ReportRecord[] {
  const q = (options.searchQuery || '').trim().toLowerCase();
  const monthFilter = (options.monthFilter || '').trim();
  const delayFilter = options.delayFilter || 'all';
  const threshold = options.delayThreshold && options.delayThreshold > 0 ? options.delayThreshold : 15;
  // Do not decode/index attachments for every row when they are not part of
  // the current filter or sort. Cache counts within this invocation so the
  // comparison sort does not repeatedly scan the same report's images.
  const attachmentCounts = new Map<ReportRecord, number>();
  const attachmentCount = (rep: ReportRecord): number => {
    const cached = attachmentCounts.get(rep);
    if (cached !== undefined) return cached;
    const count = collectReportAttachments(rep).length;
    attachmentCounts.set(rep, count);
    return count;
  };

  const filtered = reports.filter((rep) => {
    if (monthFilter && monthFilter !== 'all' && recordMonthKey(rep) !== normalizeMonthKey(monthFilter)) {
      return false;
    }

    if (delayFilter === 'delayed' && classifyReportDelay(rep, threshold) !== 'delayed') return false;
    if (delayFilter === 'on_time' && classifyReportDelay(rep, threshold) !== 'onTime') return false;
    if (delayFilter === 'with_attachments' && attachmentCount(rep) === 0) return false;

    if (!q) return true;
    const haystackParts = [
      rep.contractor,
      rep.reportType,
      rep.location,
      rep.workOrder,
      rep.operationDate,
      rep.assignmentDate,
      rep.reportIssue,
      rep.assignmentIssue,
      rep.monthYear,
      rep.operatorName,
      rep.operatorPhone,
      ...Object.values(rep.customValues || {}).filter(
        (v) => typeof v === 'string' && !v.startsWith('data:image/')
      ),
    ];
    return haystackParts.some((p) => (p || '').toLowerCase().includes(q));
  });

  if (!options.sortKey || options.sortKey === 'م') {
    return filtered;
  }

  const dir = options.sortDirection === 'desc' ? -1 : 1;
  const key = options.sortKey;

  return [...filtered].sort((a, b) => {
    if (key === 'التسجيل&للاسناد') {
      return ((Number(a.assignmentDelayMinutes) || 0) - (Number(b.assignmentDelayMinutes) || 0)) * dir;
    }
    if (key === 'تاريخ العملية' || key === 'تاريخ الإسناد') {
      const dateA = parseDateDDMMYYYY(key === 'تاريخ العملية' ? a.operationDate : a.assignmentDate);
      const dateB = parseDateDDMMYYYY(key === 'تاريخ العملية' ? b.operationDate : b.assignmentDate);
      const msA = dateA ? dateA.getTime() : 0;
      const msB = dateB ? dateB.getTime() : 0;
      return (msA - msB) * dir;
    }
    if (key === '__attachments__') {
      return (attachmentCount(a) - attachmentCount(b)) * dir;
    }
    const valA = getCellDisplayValueForReport(a, key, 0);
    const valB = getCellDisplayValueForReport(b, key, 0);
    return valA.localeCompare(valB, 'ar', { numeric: true }) * dir;
  });
}

export function paginateUserSheetRows(
  rows: ReportRecord[],
  page: number,
  lowSpecMode: boolean,
  delayThreshold: number = 15
): {
  visibleRows: ReportRecord[];
  currentPage: number;
  totalPages: number;
  pageSize: number;
  startRowIndex: number;
  stats: {
    totalRows: number;
    delayedCount: number;
    withImagesCount: number;
    avgDelayMinutes: number;
  };
} {
  const pageSize = lowSpecMode ? USER_SHEET_LOW_SPEC_PAGE_SIZE : USER_SHEET_STANDARD_PAGE_SIZE;
  const totalPages = Math.max(1, Math.ceil(rows.length / pageSize));
  const currentPage = Math.max(1, Math.min(page, totalPages));
  const start = (currentPage - 1) * pageSize;
  const visibleRows = rows.slice(start, start + pageSize);

  let delayedCount = 0;
  let withImagesCount = 0;
  let totalDelay = 0;

  for (const r of rows) {
    const delay = Number(r.assignmentDelayMinutes) || 0;
    totalDelay += delay;
    if (delay > delayThreshold) delayedCount += 1;
    if (collectReportAttachments(r).length > 0) withImagesCount += 1;
  }

  return {
    visibleRows,
    currentPage,
    totalPages,
    pageSize,
    startRowIndex: start,
    stats: {
      totalRows: rows.length,
      delayedCount,
      withImagesCount,
      avgDelayMinutes: rows.length > 0 ? Math.round(totalDelay / rows.length) : 0,
    },
  };
}
