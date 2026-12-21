import type * as ExcelJS from 'exceljs';
import {loadExcelJS} from './exceljsLazy';
import { localizeActivityFieldLabel, localizeActivityTitle, type ActivityLogEntry } from './activityLog';
import { sortReportsByAssignmentDateAsc, type CustomColumn, type ReportRecord } from './reportLogic';
import { triggerBlobDownload } from './whatsappShare';
import { dedupeExportHeaders, sanitizeExcelSheetName } from './excelExportStability';

export interface TelemetryExportItem {
  id: string;
  deviceId: string;
  operatorName: string;
  operatorPhone?: string;
  actionSummary: string;
  actionType: string;
  version: string;
  timestamp: string;
  editedAt?: string;
  ownerNotes?: string;
  workOrder?: string;
  report?: {
    contractor?: string;
    reportType?: string;
    location?: string;
    workOrder?: string;
    operationDate?: string;
    operationStartTime?: string;
    whatsappReceivedTime?: string;
    assignmentDate?: string;
    assignmentTime?: string;
    assignmentDelayMinutes?: number;
    reportIssue?: string;
    assignmentIssue?: string;
    monthYear?: string;
  };
}

export async function copyTextToClipboard(text: string): Promise<boolean> {
  const value = String(text ?? '').trim();
  if (!value) return false;
  try {
    if (typeof navigator !== 'undefined' && navigator.clipboard?.writeText) {
      await navigator.clipboard.writeText(value);
      return true;
    }
  } catch {
    // Fallback below
  }
  try {
    if (typeof document !== 'undefined') {
      const ta = document.createElement('textarea');
      ta.value = value;
      ta.setAttribute('readonly', 'true');
      ta.style.position = 'fixed';
      ta.style.opacity = '0';
      document.body.appendChild(ta);
      ta.select();
      const ok = document.execCommand('copy');
      ta.remove();
      return ok;
    }
  } catch {
    // ignore
  }
  return false;
}

export function triggerDownloadFromBlob(blob: Blob, filename: string): void {
  if (typeof window === 'undefined' || typeof document === 'undefined') return;
  // Delegates to triggerBlobDownload so Capacitor Android (no WebView
  // download listener for blob: URLs) uses Filesystem + Share instead.
  triggerBlobDownload(blob, filename);
}

export function escapeCsvCell(val: unknown): string {
  let str = String(val ?? '');
  // CSV formula injection: a cell starting with = + - @ (optionally after
  // spaces/tab) is executed as a formula by Excel/Sheets. Prefix an
  // apostrophe so it stays plain text.
  if (/^\s*[=+\-@]/.test(str)) {
    str = `'${str}`;
  }
  if (/[",\r\n]/.test(str)) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
}

export function buildUtf8CsvBlob(headers: string[], rows: Array<Array<unknown>>): Blob {
  const lines = [
    headers.map(escapeCsvCell).join(','),
    ...rows.map((r) => r.map(escapeCsvCell).join(',')),
  ];
  return new Blob(['\uFEFF' + lines.join('\r\n')], {
    type: 'text/csv;charset=utf-8;',
  });
}

async function buildStyledWorkbookBlob(
  sheetName: string,
  headers: string[],
  rows: Array<Array<unknown>>,
  colWidths: number[],
  isEn = false
): Promise<Blob> {
  const ExcelJSModule = await loadExcelJS();
  const workbook = new ExcelJSModule.Workbook();
  workbook.creator = isEn ? 'Follow-Up System v2' : 'نظام المتابعة v2';
  workbook.created = new Date();

  const safeHeaders = dedupeExportHeaders(headers);
  const ws = workbook.addWorksheet(
    sanitizeExcelSheetName(sheetName, isEn ? 'Data' : 'البيانات'),
    {
      views: [{ rightToLeft: !isEn, state: 'frozen', ySplit: 1 }],
    }
  );

  const headerRow = ws.addRow(safeHeaders);
  headerRow.height = 28;
  headerRow.eachCell((cell) => {
    cell.fill = {
      type: 'pattern',
      pattern: 'solid',
      fgColor: { argb: 'FF1E3A5F' },
    };
    cell.font = {
      name: 'Cairo',
      size: 11,
      bold: true,
      color: { argb: 'FFFFFFFF' },
    };
    cell.alignment = { horizontal: 'center', vertical: 'middle', wrapText: true };
    cell.border = {
      top: { style: 'thin', color: { argb: 'FF334155' } },
      bottom: { style: 'thin', color: { argb: 'FF334155' } },
      left: { style: 'thin', color: { argb: 'FF334155' } },
      right: { style: 'thin', color: { argb: 'FF334155' } },
    };
  });

  rows.forEach((rowValues, index) => {
    const r = ws.addRow(rowValues);
    r.height = 24;
    r.eachCell((cell) => {
      cell.font = { name: 'Cairo', size: 10, color: { argb: 'FF0F172A' } };
      cell.alignment = { horizontal: 'center', vertical: 'middle', wrapText: true };
      if (index % 2 === 1) {
        cell.fill = {
          type: 'pattern',
          pattern: 'solid',
          fgColor: { argb: 'FFF8FAFC' },
        };
      }
      cell.border = {
        top: { style: 'thin', color: { argb: 'FFE2E8F0' } },
        bottom: { style: 'thin', color: { argb: 'FFE2E8F0' } },
        left: { style: 'thin', color: { argb: 'FFE2E8F0' } },
        right: { style: 'thin', color: { argb: 'FFE2E8F0' } },
      };
    });
  });

  ws.columns.forEach((col, i) => {
    col.width = colWidths[i] || 18;
  });

  const buffer = await workbook.xlsx.writeBuffer();
  return new Blob([buffer], {
    type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  });
}

function getActivityActionLabel(action: ActivityLogEntry['action'], isEn = false): string {
  if (action === 'create') return isEn ? 'Add' : 'إضافة';
  if (action === 'update') return isEn ? 'Update' : 'تعديل';
  if (action === 'delete') return isEn ? 'Delete' : 'حذف';
  return isEn ? 'Import' : 'استيراد';
}

export function activityLogsToTabular(logs: ActivityLogEntry[], isEn = false): {
  headers: string[];
  rows: Array<Array<string | number>>;
  widths: number[];
} {
  const headers = isEn ? [
    '#', 'Action', 'Title', 'Work Order', 'Contractor', 'Report Type', 'Location',
    'Operator', 'Phone', 'Date', 'Time', 'Details', 'Changes',
  ] : [
    'م',
    'النوع',
    'العنوان',
    'رقم أمر العمل',
    'المقاول',
    'نوع البلاغ',
    'الموقع',
    'المسؤول',
    'الجوال',
    'التاريخ',
    'الوقت',
    'التفاصيل',
    'التغييرات',
  ];
  const rows = logs.map((l, idx) => [
    idx + 1,
    getActivityActionLabel(l.action, isEn),
    localizeActivityTitle(l, isEn),
    l.workOrder || '—',
    l.contractor || '—',
    l.reportType || '—',
    l.location || '—',
    l.operatorName || '—',
    l.operatorPhone || '—',
    l.displayDate || '—',
    l.displayTime || '—',
    l.summary || '',
    (l.changes || [])
      .map((c) => `${localizeActivityFieldLabel(c.field, c.label, isEn)}: ${c.oldValue} ${isEn ? '->' : '←'} ${c.newValue}`)
      .join(' | '),
  ]);
  const widths = [6, 10, 26, 18, 16, 16, 18, 18, 15, 13, 12, 34, 34];
  return { headers, rows, widths };
}

export async function createActivityLogsExcelBlob(logs: ActivityLogEntry[], isEn = false): Promise<Blob> {
  const { headers, rows, widths } = activityLogsToTabular(logs, isEn);
  return buildStyledWorkbookBlob(isEn ? 'Activity_Log' : 'سجل_النشاطات', headers, rows, widths, isEn);
}

export function createActivityLogsCsvBlob(logs: ActivityLogEntry[], isEn = false): Blob {
  const { headers, rows } = activityLogsToTabular(logs, isEn);
  return buildUtf8CsvBlob(headers, rows);
}

export function telemetryEventsToTabular(
  events: TelemetryExportItem[],
  isEn = false
): {
  headers: string[];
  rows: Array<Array<string | number>>;
  widths: number[];
} {
  const headers = isEn
    ? [
        '#',
        'ID',
        'Action Type',
        'Work Order',
        'User',
        'Phone',
        'Device',
        'Contractor',
        'Report Type',
        'Location',
        'Assignment Delay (min)',
        'Version',
        'Date & Time',
        'Summary',
        'Owner Notes',
      ]
    : [
    'م',
    'المعرف',
    'نوع الإجراء',
    'أمر العمل',
    'المستخدم',
    'الجوال',
    'الجهاز',
    'المقاول',
    'نوع البلاغ',
    'الموقع',
    'تأخير الإسناد (د)',
    'الإصدار',
    'التاريخ والوقت',
    'الملخص',
    'ملاحظات المالك',
  ];
  const rows = events.map((ev, idx) => [
    idx + 1,
    ev.id,
    ev.actionType,
    ev.workOrder || ev.report?.workOrder || '—',
    ev.operatorName || '—',
    ev.operatorPhone || '—',
    ev.deviceId || '—',
    ev.report?.contractor || '—',
    ev.report?.reportType || '—',
    ev.report?.location || '—',
    typeof ev.report?.assignmentDelayMinutes === 'number'
      ? ev.report.assignmentDelayMinutes
      : '—',
    ev.version || '2.0.0',
    ev.timestamp ? new Date(ev.timestamp).toLocaleString(isEn ? 'en-US' : 'ar-EG') : '—',
    ev.actionSummary || '',
    ev.ownerNotes || '',
  ]);
  const widths = [6, 18, 16, 18, 18, 15, 18, 16, 16, 18, 15, 10, 22, 36, 24];
  return { headers, rows, widths };
}

export async function createTelemetryEventsExcelBlob(
  events: TelemetryExportItem[],
  isEn = false
): Promise<Blob> {
  const { headers, rows, widths } = telemetryEventsToTabular(events, isEn);
  return buildStyledWorkbookBlob(
    isEn ? 'owner_dashboard_actions' : 'حركات_لوحة_المالك',
    headers,
    rows,
    widths,
    isEn
  );
}

export function createTelemetryEventsCsvBlob(
  events: TelemetryExportItem[],
  isEn = false
): Blob {
  const { headers, rows } = telemetryEventsToTabular(events, isEn);
  return buildUtf8CsvBlob(headers, rows);
}

export function createSelectedReportsCsvBlob(
  reports: ReportRecord[],
  customColumns: CustomColumn[] = [],
  isEn = false
): Blob {
  const nonImageCustom = customColumns.filter((c) => c.type !== 'image');
  const headers = isEn ? [
    '#', 'Contractor', 'Report Type', 'Location', 'Work Order', 'Operation Date',
    'Start Time', 'WhatsApp Time', 'Assignment Date', 'Assignment Time',
    'Assignment Delay (minutes)', 'Report Issue', 'Assignment Issue',
  ] : [
    'م',
    'المقاول',
    'نوع البلاغ',
    'الموقع',
    'أمر العمل',
    'تاريخ العملية',
    'وقت بدء العملية',
    'وقت الاستلام بالواتساب',
    'تاريخ الإسناد',
    'وقت إسناد العملية',
    'التسجيل والإسناد (دقيقة)',
    'مشكلة البلاغ',
    'مشكلة الإسناد',
    ...nonImageCustom.map((c) => c.name),
  ];

  const rows = sortReportsByAssignmentDateAsc(reports).map((r, idx) => [
    idx + 1,
    r.contractor,
    r.reportType,
    r.location,
    r.workOrder,
    r.operationDate,
    r.operationStartTime,
    r.whatsappReceivedTime || '',
    r.assignmentDate,
    r.assignmentTime,
    r.assignmentDelayMinutes,
    r.reportIssue || '',
    r.assignmentIssue || '',
    ...nonImageCustom.map((c) => r.customValues?.[c.id] || ''),
  ]);

  return buildUtf8CsvBlob(headers, rows);
}
