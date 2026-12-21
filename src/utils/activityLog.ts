import type { CustomColumn, ReportRecord } from './reportLogic';

export type ActivityActionType = 'create' | 'update' | 'delete' | 'import';

export function getActivityLogDirection(language: 'ar' | 'en'): 'rtl' | 'ltr' {
  return language === 'ar' ? 'rtl' : 'ltr';
}

export interface FieldChange {
  field: string;
  label: string;
  oldValue: string;
  newValue: string;
}

export interface ActivityLogEntry {
  id: string;
  timestamp: string; // ISO string
  displayDate: string; // e.g. "28-11-2026"
  displayTime: string; // e.g. "14:15:30"
  action: ActivityActionType;
  workOrder: string;
  reportId?: string;
  contractor?: string;
  location?: string;
  reportType?: string;
  monthYear?: string;
  title: string;
  summary: string;
  changes?: FieldChange[];
  operatorName?: string;
  operatorPhone?: string;
}

export const STORAGE_ACTIVITY_LOGS_KEY = 'taqareer_activity_logs_v1';
export const MAX_ACTIVITY_LOGS_LIMIT = 200;

export function formatCurrentActivityDateTime(date = new Date()): {
  displayDate: string;
  displayTime: string;
  iso: string;
} {
  const pad = (n: number) => String(n).padStart(2, '0');
  const dd = pad(date.getDate());
  const mm = pad(date.getMonth() + 1);
  const yyyy = date.getFullYear();
  const hh = pad(date.getHours());
  const min = pad(date.getMinutes());
  const ss = pad(date.getSeconds());
  return {
    displayDate: `${dd}-${mm}-${yyyy}`,
    displayTime: `${hh}:${min}:${ss}`,
    iso: date.toISOString(),
  };
}

const FIELD_LABELS: Record<string, string> = {
  contractor: 'المقاول',
  reportType: 'نوع البلاغ',
  location: 'الموقع',
  workOrder: 'أمر العمل \\ العملية',
  operationDate: 'تاريخ العملية',
  operationStartTime: 'وقت بدء العملية',
  whatsappReceivedTime: 'وقت الاستلام بالواتساب',
  assignmentDate: 'تاريخ الإسناد',
  assignmentTime: 'وقت إسناد العملية',
  reportIssue: 'مشكلة البلاغ',
  assignmentIssue: 'مشكلة الإسناد',
  assignmentDelayMinutes: 'تأخير الإسناد (دقائق)',
  beforeImageName: 'صورة قبل',
  afterImageName: 'صورة بعد',
};

const FIELD_LABELS_EN: Record<string, string> = {
  contractor: 'Contractor',
  reportType: 'Report type',
  location: 'Location',
  workOrder: 'Work order / operation',
  operationDate: 'Operation date',
  operationStartTime: 'Operation start time',
  whatsappReceivedTime: 'WhatsApp received time',
  assignmentDate: 'Assignment date',
  assignmentTime: 'Assignment time',
  reportIssue: 'Report issue',
  assignmentIssue: 'Assignment issue',
  assignmentDelayMinutes: 'Assignment delay (minutes)',
  beforeImageName: 'Before image',
  afterImageName: 'After image',
  beforeImage: 'Before image',
  afterImage: 'After image',
};

/** Translate only labels whose field key is application-owned; custom labels stay untouched. */
export function localizeActivityFieldLabel(field: string, originalLabel: string, isEn: boolean): string {
  if (!isEn) return originalLabel;
  return FIELD_LABELS_EN[field] || originalLabel;
}

/** Translate generated titles only when they still match the app's known template. */
export function localizeActivityTitle(entry: Pick<ActivityLogEntry, 'action' | 'title' | 'workOrder'>, isEn: boolean): string {
  if (!isEn) return entry.title;
  const workOrder = entry.workOrder?.trim() || '—';
  const generated: Record<ActivityActionType, { ar: string; en: string }> = {
    create: { ar: `إضافة بلاغ جديد (${workOrder})`, en: `Add new report (${workOrder})` },
    update: { ar: `تعديل البلاغ (${workOrder})`, en: `Update report (${workOrder})` },
    delete: { ar: `حذف البلاغ (${workOrder})`, en: `Delete report (${workOrder})` },
    import: { ar: `استيراد بلاغات (${workOrder === '—' ? 'ملف Excel' : workOrder})`, en: `Import reports (${workOrder === '—' ? 'Excel file' : workOrder})` },
  };
  const labels = generated[entry.action];
  return entry.title === labels.ar || entry.title === labels.en ? labels.en : entry.title;
}

export function compareReportChanges(
  oldRec: ReportRecord,
  newRec: ReportRecord,
  customColumns: CustomColumn[] = []
): FieldChange[] {
  const changes: FieldChange[] = [];

  const check = (field: keyof ReportRecord, label: string) => {
    const v1 = String(oldRec[field] ?? '').trim();
    const v2 = String(newRec[field] ?? '').trim();
    if (v1 !== v2) {
      changes.push({
        field: String(field),
        label,
        oldValue: v1 || '—',
        newValue: v2 || '—',
      });
    }
  };

  check('contractor', FIELD_LABELS.contractor);
  check('reportType', FIELD_LABELS.reportType);
  check('location', FIELD_LABELS.location);
  check('workOrder', FIELD_LABELS.workOrder);
  check('operationDate', FIELD_LABELS.operationDate);
  check('operationStartTime', FIELD_LABELS.operationStartTime);
  check('whatsappReceivedTime', FIELD_LABELS.whatsappReceivedTime);
  check('assignmentDate', FIELD_LABELS.assignmentDate);
  check('assignmentTime', FIELD_LABELS.assignmentTime);
  check('reportIssue', FIELD_LABELS.reportIssue);
  check('assignmentIssue', FIELD_LABELS.assignmentIssue);
  check('assignmentDelayMinutes', FIELD_LABELS.assignmentDelayMinutes);

  // Compare images
  const hadBefore = Boolean(oldRec.beforeImageDataUrl);
  const hasBefore = Boolean(newRec.beforeImageDataUrl);
  if (hadBefore !== hasBefore || oldRec.beforeImageName !== newRec.beforeImageName) {
    changes.push({
      field: 'beforeImage',
      label: 'صورة قبل',
      oldValue: hadBefore ? oldRec.beforeImageName || 'صورة متوفرة' : 'لا توجد',
      newValue: hasBefore ? newRec.beforeImageName || 'صورة متوفرة' : 'لا توجد',
    });
  }

  const hadAfter = Boolean(oldRec.afterImageDataUrl);
  const hasAfter = Boolean(newRec.afterImageDataUrl);
  if (hadAfter !== hasAfter || oldRec.afterImageName !== newRec.afterImageName) {
    changes.push({
      field: 'afterImage',
      label: 'صورة بعد',
      oldValue: hadAfter ? oldRec.afterImageName || 'صورة متوفرة' : 'لا توجد',
      newValue: hasAfter ? newRec.afterImageName || 'صورة متوفرة' : 'لا توجد',
    });
  }

  // Compare custom columns
  for (const col of customColumns) {
    const v1 = String(oldRec.customValues?.[col.id] ?? '').trim();
    const v2 = String(newRec.customValues?.[col.id] ?? '').trim();
    if (v1 !== v2) {
      const isImg =
        col.type === 'image' ||
        v1.startsWith('data:image/') ||
        v2.startsWith('data:image/');
      changes.push({
        field: `custom_${col.id}`,
        label: col.name,
        oldValue: isImg ? (v1 ? 'صورة متوفرة' : 'لا توجد') : v1 || '—',
        newValue: isImg ? (v2 ? 'صورة متوفرة' : 'لا توجد') : v2 || '—',
      });
    }
  }

  return changes;
}

export function createActivityEntry(params: {
  action: ActivityActionType;
  workOrder?: string;
  reportId?: string;
  contractor?: string;
  location?: string;
  reportType?: string;
  monthYear?: string;
  summary?: string;
  changes?: FieldChange[];
  operatorName?: string;
  operatorPhone?: string;
  date?: Date;
}): ActivityLogEntry {
  const dt = formatCurrentActivityDateTime(params.date || new Date());
  const effectiveWorkOrder = params.workOrder?.trim() || '—';
  let title = '';
  let defaultSummary = '';

  switch (params.action) {
    case 'create':
      title = `إضافة بلاغ جديد (${effectiveWorkOrder})`;
      defaultSummary = `تم تسجيل بلاغ جديد: ${params.reportType || 'بلاغ'} في ${
        params.location || 'الموقع'
      } للمقاول ${params.contractor || 'الخريف'}.`;
      break;
    case 'update':
      title = `تعديل البلاغ (${effectiveWorkOrder})`;
      defaultSummary =
        params.changes && params.changes.length > 0
          ? `تم تحديث ${params.changes.length} حقول: ${params.changes
              .map((c) => c.label)
              .join('، ')}.`
          : `تم تعديل بيانات البلاغ رقم ${effectiveWorkOrder}.`;
      break;
    case 'delete':
      title = `حذف البلاغ (${effectiveWorkOrder})`;
      defaultSummary = `تم حذف البلاغ رقم ${effectiveWorkOrder} (${params.reportType || ''} - ${
        params.location || ''
      }) من النظام.`;
      break;
    case 'import':
      title = `استيراد بلاغات (${effectiveWorkOrder === '—' ? 'ملف Excel' : effectiveWorkOrder})`;
      defaultSummary = params.summary || 'تم استيراد ومعالجة بيانات بلاغات من ملف Excel.';
      break;
  }

  return {
    id: `act-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
    timestamp: dt.iso,
    displayDate: dt.displayDate,
    displayTime: dt.displayTime,
    action: params.action,
    workOrder: effectiveWorkOrder,
    reportId: params.reportId,
    contractor: params.contractor,
    location: params.location,
    reportType: params.reportType,
    monthYear: params.monthYear,
    title,
    summary: params.summary || defaultSummary,
    changes: params.changes,
    operatorName: params.operatorName?.trim() || undefined,
    operatorPhone: params.operatorPhone?.trim() || undefined,
  };
}

export function loadActivityLogs(storageKey = STORAGE_ACTIVITY_LOGS_KEY): ActivityLogEntry[] {
  try {
    const raw = localStorage.getItem(storageKey);
    if (raw) {
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed)) {
        return parsed;
      }
    }
  } catch {
    // Ignore JSON parsing / localStorage errors
  }
  return [];
}

export function saveActivityLogs(
  logs: ActivityLogEntry[],
  storageKey = STORAGE_ACTIVITY_LOGS_KEY
): void {
  try {
    const trimmed = logs.slice(0, MAX_ACTIVITY_LOGS_LIMIT);
    localStorage.setItem(storageKey, JSON.stringify(trimmed));
  } catch {
    // Ignore quota errors
  }
}

export function formatLogsForTextExport(logs: ActivityLogEntry[], language: 'ar' | 'en' = 'ar'): string {
  const isEn = language === 'en';
  const L = (en: string, ar: string) => (isEn ? en : ar);
  const now = formatCurrentActivityDateTime();
  const lines: string[] = [
    '================================================================',
    L('                     Activity Log & Change Tracking                ', '                     سجل النشاطات وتتبع التعديلات                '),
    `${L('Export date:', 'تاريخ التصدير:')} ${now.displayDate} ${now.displayTime}`,
    `${L('Total recorded actions:', 'إجمالي العمليات المسجلة:')} ${logs.length}`,
    '================================================================\n',
  ];

  logs.forEach((log, index) => {
    const actionLabel =
      log.action === 'create'
        ? L('Add', 'إضافة')
        : log.action === 'update'
        ? L('Update', 'تعديل')
        : log.action === 'delete'
        ? L('Delete', 'حذف')
        : L('Import', 'استيراد');
    lines.push(
      `[#${index + 1}] [${actionLabel}] ${log.displayDate} ${log.displayTime} | ${L('Work Order:', 'أمر العمل:')} ${log.workOrder}`
    );
    lines.push(`${L('Title:', 'العنوان:')} ${localizeActivityTitle(log, isEn)}`);
    lines.push(`${L('Details:', 'التفاصيل:')} ${log.summary}`);
    if (log.operatorName) {
      lines.push(
        `${L('Operator:', 'المسؤول:')} ${log.operatorName}${log.operatorPhone ? ` (${log.operatorPhone})` : ''}`
      );
    }
    if (log.location || log.contractor || log.reportType) {
      lines.push(
        `${L('Data:', 'البيانات:')} ${[log.contractor, log.reportType, log.location, log.monthYear]
          .filter(Boolean)
          .join(' · ')}`
      );
    }
    if (log.changes && log.changes.length > 0) {
      lines.push(L('Changes applied:', 'التغييرات المطبقة:'));
      log.changes.forEach((c) => {
        const label = localizeActivityFieldLabel(c.field, c.label, isEn);
        lines.push(`  - ${label}: ${L('from', 'من')} "${c.oldValue}" ${L('to', 'إلى')} "${c.newValue}"`);
      });
    }
    lines.push('----------------------------------------------------------------');
  });

  return lines.join('\n');
}
