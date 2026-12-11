import type * as ExcelJS from 'exceljs';
import {loadExcelJS} from './exceljsLazy';

export interface DashboardEventChange {
  field: string;
  label: string;
  oldValue: string;
  newValue: string;
}

export interface DashboardReportSnapshot {
  id?: string;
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
}

export interface DashboardExportEvent {
  id?: string;
  deviceId: string;
  operatorName: string;
  operatorPhone: string;
  actionSummary: string;
  actionType: string;
  version: string;
  timestamp: string;
  workOrder?: string;
  reportId?: string;
  changes?: DashboardEventChange[];
  report?: DashboardReportSnapshot;
  metadata?: Record<string, unknown>;
  ownerNotes?: string;
  editedAt?: string;
}

const ACTION_CATEGORY_LABELS: Record<string, string> = {
  CREATE: 'إضافة بلاغ',
  UPDATE: 'تعديل / متابعة',
  DELETE: 'حذف',
  LOGIN: 'تسجيل دخول',
  EXPORT: 'استيراد / تصدير',
  SETTINGS: 'تحديث إعدادات',
  SECURITY: 'حظر / فك حظر',
};

export function resolveDashboardActionLabel(actionType: string): string {
  const raw = (actionType || '').toLowerCase();
  if (raw.includes('ban') || raw.includes('unban')) return ACTION_CATEGORY_LABELS.SECURITY;
  if (raw.includes('delete') || raw.includes('remove')) return ACTION_CATEGORY_LABELS.DELETE;
  if (raw.includes('create') || raw === 'add' || raw.includes('report_add')) {
    return ACTION_CATEGORY_LABELS.CREATE;
  }
  if (raw.includes('setting')) return ACTION_CATEGORY_LABELS.SETTINGS;
  if (raw.includes('export') || raw.includes('import') || raw.includes('excel')) {
    return ACTION_CATEGORY_LABELS.EXPORT;
  }
  if (raw.includes('login') || raw.includes('startup')) return ACTION_CATEGORY_LABELS.LOGIN;
  if (raw.includes('update') || raw.includes('assignment') || raw.includes('status')) {
    return ACTION_CATEGORY_LABELS.UPDATE;
  }
  return ACTION_CATEGORY_LABELS.UPDATE;
}

function safeExcelString(raw: unknown): string {
  const clean = String(raw ?? '').replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, '');
  if (!clean) return '';
  const trimmed = clean.replace(/^[\s\u00A0]+/, '');
  if (/^[=+\-@\t\r]/.test(clean) || /^[=+\-@]/.test(trimmed)) {
    return `'${clean}`;
  }
  return clean;
}

function formatChangesText(changes?: DashboardEventChange[]): string {
  if (!Array.isArray(changes) || changes.length === 0) return '—';
  return changes
    .map((c) => `${c.label || c.field}: "${c.oldValue || '—'}" ← "${c.newValue || '—'}"`)
    .join('\n');
}

function formatReportSnapshotText(ev: DashboardExportEvent): string {
  const rep = ev.report;
  if (!rep) {
    return ev.workOrder ? `أمر العمل: ${ev.workOrder}` : '—';
  }
  const parts: string[] = [];
  if (rep.workOrder || ev.workOrder) parts.push(`أمر العمل: ${rep.workOrder || ev.workOrder}`);
  if (rep.contractor) parts.push(`المقاول: ${rep.contractor}`);
  if (rep.reportType) parts.push(`النوع: ${rep.reportType}`);
  if (rep.location) parts.push(`الموقع: ${rep.location}`);
  if (rep.operationDate) {
    parts.push(
      `تاريخ العملية: ${rep.operationDate}${rep.operationStartTime ? ` ${rep.operationStartTime}` : ''}`
    );
  }
  if (rep.assignmentDate) {
    parts.push(
      `تاريخ الإسناد: ${rep.assignmentDate}${rep.assignmentTime ? ` ${rep.assignmentTime}` : ''}`
    );
  }
  if (typeof rep.assignmentDelayMinutes === 'number') {
    parts.push(`التأخير: ${rep.assignmentDelayMinutes} د`);
  }
  if (rep.reportIssue) parts.push(`مشكلة البلاغ: ${rep.reportIssue}`);
  if (rep.assignmentIssue) parts.push(`مشكلة الإسناد: ${rep.assignmentIssue}`);
  return parts.join(' | ') || '—';
}

function applyHeaderStyle(headerRow: ExcelJS.Row, widths: number[], ws: ExcelJS.Worksheet) {
  headerRow.height = 30;
  headerRow.eachCell((cell, colNum) => {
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
    cell.alignment = {
      horizontal: 'center',
      vertical: 'middle',
      wrapText: true,
    };
    cell.border = {
      top: { style: 'thin', color: { argb: 'FFCBD5E1' } },
      bottom: { style: 'thin', color: { argb: 'FFCBD5E1' } },
      left: { style: 'thin', color: { argb: 'FFCBD5E1' } },
      right: { style: 'thin', color: { argb: 'FFCBD5E1' } },
    };
    ws.getColumn(colNum).width = widths[colNum - 1] ?? 18;
  });
}

function applyDataRowStyle(row: ExcelJS.Row, seq: number, textCols: number[] = []) {
  row.eachCell((cell, colNum) => {
    cell.font = {
      name: 'Cairo',
      size: 10,
      color: { argb: 'FF0F172A' },
    };
    cell.alignment = {
      horizontal: textCols.includes(colNum) ? 'right' : 'center',
      vertical: 'middle',
      wrapText: true,
    };
    cell.border = {
      top: { style: 'thin', color: { argb: 'FFCBD5E1' } },
      bottom: { style: 'thin', color: { argb: 'FFCBD5E1' } },
      left: { style: 'thin', color: { argb: 'FFCBD5E1' } },
      right: { style: 'thin', color: { argb: 'FFCBD5E1' } },
    };
    if (seq % 2 === 0) {
      cell.fill = {
        type: 'pattern',
        pattern: 'solid',
        fgColor: { argb: 'FFF8FAFC' },
      };
    }
  });
}

export async function exportDashboardEventsToExcelBlob(
  events: DashboardExportEvent[]
): Promise<Blob> {
  const ExcelJSModule = await loadExcelJS();
  const workbook = new ExcelJSModule.Workbook();
  workbook.creator = 'لوحة المتابعة المركزية - نظام متابعة البلاغات';
  workbook.created = new Date();

  const wsLog = workbook.addWorksheet('سجل الحركات والتفاصيل', {
    views: [{ rightToLeft: true, state: 'frozen', ySplit: 1 }],
  });

  const headers = [
    'م',
    'اسم المشغل',
    'رقم الجوال',
    'نوع الإجراء',
    'أمر العمل',
    'تفاصيل الحركة',
    'التغييرات التفصيلية',
    'بيانات البلاغ المرتبط',
    'ملاحظات المالك',
    'معرّف الجهاز',
    'الإصدار',
    'الوقت والتاريخ',
  ];
  const widths = [6, 20, 16, 18, 18, 36, 36, 40, 26, 18, 11, 22];

  const headerRow = wsLog.addRow(headers);
  applyHeaderStyle(headerRow, widths, wsLog);

  events.forEach((ev, index) => {
    const seq = index + 1;
    const formattedDate = ev.timestamp
      ? new Date(ev.timestamp).toLocaleString('ar-SA')
      : '—';
    const changesStr = formatChangesText(ev.changes);
    const reportStr = formatReportSnapshotText(ev);

    const row = wsLog.addRow([
      seq,
      safeExcelString(ev.operatorName || 'مستخدم عام'),
      safeExcelString(ev.operatorPhone || '—'),
      safeExcelString(resolveDashboardActionLabel(ev.actionType)),
      safeExcelString(ev.workOrder || ev.report?.workOrder || '—'),
      safeExcelString(ev.actionSummary),
      safeExcelString(changesStr),
      safeExcelString(reportStr),
      safeExcelString(ev.ownerNotes || '—'),
      safeExcelString(ev.deviceId),
      safeExcelString(`v${ev.version || '1.0.0'}`),
      safeExcelString(formattedDate),
    ]);

    const hasMultiline = Boolean(
      (ev.changes && ev.changes.length > 1) || ev.report || (ev.actionSummary || '').length > 90
    );
    row.height = hasMultiline ? 48 : 24;
    applyDataRowStyle(row, seq, [6, 7, 8, 9]);
    row.getCell(3).numFmt = '@';
    row.getCell(5).numFmt = '@';
  });

  wsLog.autoFilter = `A1:L${Math.max(1, events.length + 1)}`;

  // Second sheet: Operator Summary
  const wsSummary = workbook.addWorksheet('ملخص المشغلين', {
    views: [{ rightToLeft: true, state: 'frozen', ySplit: 1 }],
  });

  const summaryHeaders = [
    'م',
    'اسم المشغل',
    'رقم الجوال',
    'إجمالي الحركات',
    'إضافة بلاغ',
    'تعديل / متابعة',
    'حذف',
    'آخر حركة مسجلة',
  ];
  const summaryWidths = [6, 22, 18, 15, 14, 15, 12, 24];
  applyHeaderStyle(wsSummary.addRow(summaryHeaders), summaryWidths, wsSummary);

  const operatorMap = new Map<
    string,
    {
      name: string;
      phone: string;
      total: number;
      create: number;
      update: number;
      del: number;
      latestTs: string;
    }
  >();

  for (const ev of events) {
    const name = (ev.operatorName || 'مستخدم عام').trim();
    const phone = (ev.operatorPhone || '').trim();
    const key = `${name}|${phone}`;
    const existing = operatorMap.get(key) || {
      name,
      phone,
      total: 0,
      create: 0,
      update: 0,
      del: 0,
      latestTs: ev.timestamp,
    };
    existing.total += 1;
    const label = resolveDashboardActionLabel(ev.actionType);
    if (label === ACTION_CATEGORY_LABELS.CREATE) existing.create += 1;
    else if (label === ACTION_CATEGORY_LABELS.DELETE) existing.del += 1;
    else if (label === ACTION_CATEGORY_LABELS.UPDATE) existing.update += 1;
    if (new Date(ev.timestamp).getTime() > new Date(existing.latestTs).getTime()) {
      existing.latestTs = ev.timestamp;
    }
    operatorMap.set(key, existing);
  }

  const summaryRows = Array.from(operatorMap.values()).sort((a, b) => b.total - a.total);
  summaryRows.forEach((op, idx) => {
    const seq = idx + 1;
    const row = wsSummary.addRow([
      seq,
      safeExcelString(op.name),
      safeExcelString(op.phone || '—'),
      op.total,
      op.create,
      op.update,
      op.del,
      safeExcelString(op.latestTs ? new Date(op.latestTs).toLocaleString('ar-SA') : '—'),
    ]);
    row.height = 24;
    applyDataRowStyle(row, seq);
    row.getCell(3).numFmt = '@';
  });

  wsSummary.autoFilter = `A1:H${Math.max(1, summaryRows.length + 1)}`;

  const buffer = await workbook.xlsx.writeBuffer();
  return new Blob([buffer], {
    type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  });
}

export async function exportSingleDashboardEventToExcelBlob(
  ev: DashboardExportEvent
): Promise<Blob> {
  const ExcelJSModule = await loadExcelJS();
  const workbook = new ExcelJSModule.Workbook();
  workbook.creator = 'لوحة المتابعة المركزية - نظام متابعة البلاغات';
  workbook.created = new Date();

  const wsDetails = workbook.addWorksheet('تفاصيل الحركة', {
    views: [{ rightToLeft: true }],
  });

  applyHeaderStyle(wsDetails.addRow(['الحقل', 'القيمة']), [28, 56], wsDetails);

  const kvRows: Array<[string, string]> = [
    ['معرّف الحركة', ev.id || '—'],
    ['اسم المشغل', ev.operatorName || 'مستخدم عام'],
    ['رقم الجوال', ev.operatorPhone || '—'],
    ['نوع الإجراء', `${resolveDashboardActionLabel(ev.actionType)} (${ev.actionType})`],
    ['أمر العمل', ev.workOrder || ev.report?.workOrder || '—'],
    ['الوصف الكامل', ev.actionSummary || '—'],
    ['الوقت والتاريخ', ev.timestamp ? new Date(ev.timestamp).toLocaleString('ar-SA') : '—'],
    ['إصدار التطبيق', `v${ev.version || '1.0.0'}`],
    ['معرّف الجهاز', ev.deviceId || '—'],
    ['ملاحظات المالك', ev.ownerNotes || '—'],
    ...(ev.editedAt ? [['آخر تعديل من المالك', new Date(ev.editedAt).toLocaleString('ar-SA')] as [string, string]] : []),
  ];

  if (ev.report) {
    const r = ev.report;
    if (r.contractor) kvRows.push(['المقاول', r.contractor]);
    if (r.reportType) kvRows.push(['نوع البلاغ', r.reportType]);
    if (r.location) kvRows.push(['الموقع', r.location]);
    if (r.operationDate) kvRows.push(['تاريخ العملية', `${r.operationDate} ${r.operationStartTime || ''}`.trim()]);
    if (r.whatsappReceivedTime) kvRows.push(['وقت الاستلام بالواتساب', r.whatsappReceivedTime]);
    if (r.assignmentDate) kvRows.push(['تاريخ الإسناد', `${r.assignmentDate} ${r.assignmentTime || ''}`.trim()]);
    if (typeof r.assignmentDelayMinutes === 'number') {
      kvRows.push(['مدة التأخير (دقائق)', String(r.assignmentDelayMinutes)]);
    }
    if (r.reportIssue) kvRows.push(['مشكلة البلاغ', r.reportIssue]);
    if (r.assignmentIssue) kvRows.push(['مشكلة الإسناد', r.assignmentIssue]);
  }

  kvRows.forEach(([k, v], idx) => {
    const row = wsDetails.addRow([safeExcelString(k), safeExcelString(v)]);
    row.height = v.length > 70 ? 40 : 24;
    applyDataRowStyle(row, idx + 1, [1, 2]);
  });

  if (Array.isArray(ev.changes) && ev.changes.length > 0) {
    const wsChanges = workbook.addWorksheet('التغييرات التفصيلية', {
      views: [{ rightToLeft: true, state: 'frozen', ySplit: 1 }],
    });
    applyHeaderStyle(
      wsChanges.addRow(['م', 'الحقل', 'القيمة السابقة', 'القيمة الجديدة']),
      [8, 24, 34, 34],
      wsChanges
    );
    ev.changes.forEach((ch, idx) => {
      const seq = idx + 1;
      const row = wsChanges.addRow([
        seq,
        safeExcelString(ch.label || ch.field),
        safeExcelString(ch.oldValue || '—'),
        safeExcelString(ch.newValue || '—'),
      ]);
      row.height = 26;
      applyDataRowStyle(row, seq, [2, 3, 4]);
    });
  }

  const buffer = await workbook.xlsx.writeBuffer();
  return new Blob([buffer], {
    type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  });
}
