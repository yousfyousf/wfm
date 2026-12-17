import React from 'react';
import type { TelemetryExportItem } from '../../utils/bulkExport';
import type { EventEditDraft, TelemetryEventItem } from './dashboardTypes';

/** Dashboard pure helpers + sparkline — extracted from OwnerDashboardView (stability split). */
export type ActionCategory =
  | 'ALL'
  | 'CREATE'
  | 'UPDATE'
  | 'DELETE'
  | 'LOGIN'
  | 'EXPORT'
  | 'SETTINGS'
  | 'SECURITY';

export function formatLocalDatetimeInput(date: Date): string {
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}T${pad(
    date.getHours()
  )}:${pad(date.getMinutes())}`;
}

export function parseDateTimeFilterMs(value: string, bound: 'from' | 'to'): number | null {
  const clean = value.trim();
  if (!clean) return null;
  if (clean.includes('T')) {
    const ms = new Date(clean).getTime();
    if (!Number.isFinite(ms)) return null;
    if (bound === 'to' && /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(clean)) {
      return ms + 59_999;
    }
    return ms;
  }
  const suffix = bound === 'from' ? 'T00:00:00' : 'T23:59:59.999';
  const ms = new Date(`${clean}${suffix}`).getTime();
  return Number.isFinite(ms) ? ms : null;
}

/** يحدد ما إذا كان المستخدم متصلاً بناءً على آخر مزامنة (خلال آخر 10 دقائق) */
export function isUserOnline(lastSyncedAt: string): boolean {
  if (!lastSyncedAt) return false;
  const diffMinutes = (Date.now() - new Date(lastSyncedAt).getTime()) / 60_000;
  return diffMinutes <= 10;
}

export function resolveActionCategory(actionType: string): Exclude<ActionCategory, 'ALL'> {
  const raw = (actionType || '').toLowerCase();
  if (raw.includes('ban') || raw.includes('unban')) return 'SECURITY';
  if (raw.includes('delete') || raw.includes('remove')) return 'DELETE';
  if (raw.includes('create') || raw === 'add' || raw.includes('report_add')) return 'CREATE';
  if (
    raw.includes('update') ||
    raw.includes('assignment') ||
    raw.includes('status')
  ) {
    return raw.includes('setting') ? 'SETTINGS' : 'UPDATE';
  }
  if (raw.includes('setting')) return 'SETTINGS';
  if (raw.includes('export') || raw.includes('import') || raw.includes('excel')) return 'EXPORT';
  if (raw.includes('login') || raw.includes('startup')) return 'LOGIN';
  return 'UPDATE';
}

export function getActionCategoryMeta(
  actionType: string,
  isEn = false
): {
  label: string;
  badgeClass: string;
} {
  const cat = resolveActionCategory(actionType);
  switch (cat) {
    case 'CREATE':
      return {
        label: isEn ? 'Add Report' : 'إضافة بلاغ',
        badgeClass:
          'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 border-emerald-500/30',
      };
    case 'UPDATE':
      return {
        label: isEn ? 'Edit / Follow-up' : 'تعديل / متابعة',
        badgeClass:
          'bg-sky-500/15 text-sky-700 dark:text-sky-300 border-sky-500/30',
      };
    case 'DELETE':
      return {
        label: isEn ? 'Delete' : 'حذف',
        badgeClass:
          'bg-rose-500/15 text-rose-700 dark:text-rose-300 border-rose-500/30',
      };
    case 'LOGIN':
      return {
        label: isEn ? 'Sign In' : 'تسجيل دخول',
        badgeClass:
          'bg-indigo-500/15 text-indigo-700 dark:text-indigo-300 border-indigo-500/30',
      };
    case 'EXPORT':
      return {
        label: isEn ? 'Import / Export' : 'استيراد / تصدير',
        badgeClass:
          'bg-amber-500/15 text-amber-700 dark:text-amber-300 border-amber-500/30',
      };
    case 'SETTINGS':
      return {
        label: isEn ? 'Settings Update' : 'تحديث إعدادات',
        badgeClass:
          'bg-slate-500/15 text-slate-700 dark:text-slate-300 border-slate-500/30',
      };
    case 'SECURITY':
      return {
        label: isEn ? 'Ban / Unban' : 'حظر / فك حظر',
        badgeClass:
          'bg-rose-500/15 text-rose-700 dark:text-rose-300 border-rose-500/30',
      };
  }
}

export function buildEditDraftFromEvent(ev: TelemetryEventItem): EventEditDraft {
  return {
    operatorName: ev.operatorName || '',
    operatorPhone: ev.operatorPhone || '',
    actionType: ev.actionType || 'UPDATE_REPORT',
    workOrder: ev.workOrder || ev.report?.workOrder || '',
    actionSummary: ev.actionSummary || '',
    ownerNotes: ev.ownerNotes || '',
    contractor: ev.report?.contractor || '',
    reportType: ev.report?.reportType || '',
    location: ev.report?.location || '',
    reportIssue: ev.report?.reportIssue || '',
    assignmentIssue: ev.report?.assignmentIssue || '',
  };
}

export function resolveEventKeyId(ev: TelemetryEventItem): string {
  if (ev.id) return ev.id;
  if (ev.eventId) return ev.eventId;
  if (ev.sqlRowId) return `sql_${ev.sqlRowId}`;
  return '';
}

export type DashboardSortOption = 'newest' | 'oldest' | 'action' | 'operator';

export function toTelemetryExportItems(list: TelemetryEventItem[]): TelemetryExportItem[] {
  return list.map((ev) => ({
    id: resolveEventKeyId(ev) || ev.deviceId || 'event',
    deviceId: ev.deviceId,
    operatorName: ev.operatorName,
    operatorPhone: ev.operatorPhone,
    actionSummary: ev.actionSummary,
    actionType: ev.actionType,
    version: ev.version,
    timestamp: ev.timestamp,
    editedAt: ev.editedAt,
    ownerNotes: ev.ownerNotes,
    workOrder: ev.workOrder,
    report: ev.report,
  }));
}

export function triggerBlobDownload(blob: Blob, filename: string) {
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  URL.revokeObjectURL(url);
}

/** Tiny inline sparkline from real series values (no fabricated data). */
export const DashboardSparkline: React.FC<{ values: number[]; stroke: string; label: string }> = ({
  values,
  stroke,
  label,
}) => {
  if (values.length < 2) return null;
  const max = Math.max(...values, 1);
  const min = Math.min(...values, 0);
  const range = max - min || 1;
  const pts = values.map((v, i) => [
    (i / (values.length - 1)) * 100,
    30 - ((v - min) / range) * 26,
  ]);
  const line = pts.map(([x, y]) => `${x.toFixed(1)},${y.toFixed(1)}`).join(' ');
  return (
    <svg
      className="dash-sparkline"
      viewBox="0 0 100 32"
      preserveAspectRatio="none"
      role="img"
      aria-label={label}
    >
      <polygon points={`0,32 ${line} 100,32`} fill={stroke} opacity={0.12} />
      <polyline
        points={line}
        fill="none"
        stroke={stroke}
        strokeWidth={2}
        strokeLinejoin="round"
        strokeLinecap="round"
        vectorEffect="non-scaling-stroke"
      />
    </svg>
  );
};
