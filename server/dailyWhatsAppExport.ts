import {
  parseReportDateFlexible,
  sortReportsByAssignmentDateAsc,
  type ReportRecord,
} from '../src/utils/reportLogic.js';
import { exportReportsToExcelBlob } from '../src/utils/excelExport.js';
import { dailyReportFilename } from '../src/utils/exportFilenames.js';
import type { WhatsAppAlertEnv } from './whatsappAlerts.js';

/**
 * Daily 02:00/03:00 (Asia/Riyadh) summary Excel (the usual 9 columns,
 * unchanged shape) for the previous day, sent to the supervisor on
 * WhatsApp via the official Cloud API. Outside the 24h customer-service
 * window Meta requires an approved template (document-header template
 * via WHATSAPP_EXPORT_TEMPLATE); inside the window a plain document
 * message is delivered.
 */

export function riyadhParts(now: Date): { date: string; hour: number; minute: number } {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Riyadh',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  }).formatToParts(now);
  const get = (type: string) => parts.find((p) => p.type === type)?.value || '00';
  return {
    date: `${get('year')}-${get('month')}-${get('day')}`,
    hour: Number(get('hour')) % 24,
    minute: Number(get('minute')),
  };
}

export function previousDayIso(riyadhDate: string): string {
  const d = new Date(`${riyadhDate}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() - 1);
  return d.toISOString().slice(0, 10);
}

export function isDailyExportDue(params: {
  now: Date;
  enabled: boolean;
  hour: number;
  minute: number;
  lastRunForDate?: string;
}): { due: boolean; forDate: string } {
  const { date, hour, minute } = riyadhParts(params.now);
  const forDate = previousDayIso(date);
  if (!params.enabled) return { due: false, forDate };
  const reached = hour > params.hour || (hour === params.hour && minute >= params.minute);
  return { due: reached && params.lastRunForDate !== forDate, forDate };
}

export function reportsForDate(reports: ReportRecord[], isoDate: string): ReportRecord[] {
  return reportsInRange(reports, isoDate, isoDate);
}

/**
 * Month-to-date window for the dawn export: from the 1st of the month
 * through the previous day. A dawn send on the 1st therefore covers the
 * whole previous month (its 1st through its last day).
 */
export function monthToDateRange(throughDate: string): { from: string; to: string } {
  return { from: `${throughDate.slice(0, 7)}-01`, to: throughDate };
}

function reportDayIso(r: ReportRecord): string {
  // Stored assignment dates occur as dd-mm-yyyy (app) and yyyy-mm-dd
  // (WhatsApp intake); accept both (and the other flexible
  // forms) so the scheduled export never silently drops app reports.
  const dt =
    parseReportDateFlexible(r.assignmentDate) || parseReportDateFlexible(r.operationDate);
  if (!dt) return '';
  const y = dt.getFullYear();
  const m = String(dt.getMonth() + 1).padStart(2, '0');
  const d = String(dt.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export function reportsInRange(
  reports: ReportRecord[],
  fromDate: string,
  toDate: string
): ReportRecord[] {
  const seen = new Set<string>();
  const rows = reports.filter((r) => {
    const day = reportDayIso(r);
    if (!day || day < fromDate || day > toDate) return false;
    // Same id + different work order = two real reports, keep both;
    // only an exact id+work-order repeat is a duplicate.
    const key = r.id ? `${r.id}|${r.workOrder || ''}` : `${r.workOrder}|${day}|${r.assignmentTime}`;
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
  // Assignment date ascending: the 1st of the month first, then in order.
  return sortReportsByAssignmentDateAsc(rows);
}

export async function buildDailySummaryExcel(
  reports: ReportRecord[],
  forDate: string
): Promise<{
  buffer: Buffer;
  filename: string;
  count: number;
  fromDate: string;
  toDate: string;
}> {
  const range = monthToDateRange(forDate);
  const rows = reportsInRange(reports, range.from, range.to);
  const monthYear = `${forDate.slice(5, 7)}-${forDate.slice(0, 4)}`;
  // Exact same builder/options as the in-app 9-column summary export.
  const blob = await exportReportsToExcelBlob(rows, [], {
    mode: 'selected_month',
    selectedMonth: monthYear,
    exportFormat: 'summary',
    language: 'ar',
    // Rows are scoped by assignment-date range; re-filtering by
    // monthYear dropped reports assigned in range whose operation
    // month was the previous month.
    rowsAlreadyScoped: true,
  });
  return {
    buffer: Buffer.from(await blob.arrayBuffer()),
    filename: dailyReportFilename(forDate),
    count: rows.length,
    fromDate: range.from,
    toDate: range.to,
  };
}

export async function sendWhatsAppDocument(params: {
  toPhone: string;
  buffer: Buffer;
  filename: string;
  caption: string;
  env: WhatsAppAlertEnv & { exportTemplateName?: string };
  fetchImpl?: typeof fetch;
}): Promise<{ ok: boolean; error?: string }> {
  const to = params.toPhone.replace(/\D/g, '');
  if (!to) return { ok: false, error: 'رقم واتساب المشرف غير مضبوط.' };
  if (!params.env.token || !params.env.phoneNumberId) {
    return {
      ok: false,
      error: 'إرسال واتساب غير مُعدّ: اضبط WHATSAPP_CLOUD_API_TOKEN و WHATSAPP_PHONE_NUMBER_ID.',
    };
  }
  const fetchImpl = params.fetchImpl || fetch;
  const base = `https://graph.facebook.com/v21.0/${params.env.phoneNumberId}`;
  const auth = { Authorization: `Bearer ${params.env.token}` };
  try {
    const form = new FormData();
    form.append('messaging_product', 'whatsapp');
    form.append(
      'file',
      new Blob([new Uint8Array(params.buffer)], {
        type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
      }),
      params.filename
    );
    const upload = await fetchImpl(`${base}/media`, { method: 'POST', headers: auth, body: form });
    if (!upload.ok) {
      return { ok: false, error: `WhatsApp media ${upload.status}: ${(await upload.text()).slice(0, 200)}` };
    }
    const mediaId = ((await upload.json()) as { id?: string }).id;
    if (!mediaId) return { ok: false, error: 'لم يرجع معرف الوسائط من واتساب.' };

    const body = params.env.exportTemplateName
      ? {
          messaging_product: 'whatsapp',
          to,
          type: 'template',
          template: {
            name: params.env.exportTemplateName,
            language: { code: params.env.templateLanguage || 'ar' },
            components: [
              {
                type: 'header',
                parameters: [
                  { type: 'document', document: { id: mediaId, filename: params.filename } },
                ],
              },
              { type: 'body', parameters: [{ type: 'text', text: params.caption.slice(0, 900) }] },
            ],
          },
        }
      : {
          messaging_product: 'whatsapp',
          to,
          type: 'document',
          document: { id: mediaId, filename: params.filename, caption: params.caption },
        };
    const send = await fetchImpl(`${base}/messages`, {
      method: 'POST',
      headers: { ...auth, 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    });
    if (!send.ok) {
      return { ok: false, error: `WhatsApp API ${send.status}: ${(await send.text()).slice(0, 200)}` };
    }
    return { ok: true };
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : 'network error' };
  }
}


const ARABIC_MONTHS = [
  'يناير', 'فبراير', 'مارس', 'أبريل', 'مايو', 'يونيو',
  'يوليو', 'أغسطس', 'سبتمبر', 'أكتوبر', 'نوفمبر', 'ديسمبر',
];

export function fullMonthFilename(monthYear: string): string {
  const [mm, yyyy] = monthYear.split('-');
  const name = ARABIC_MONTHS[Number(mm) - 1] || mm;
  return `تقرير الشهر الكامل - ${name} ${yyyy}.xlsx`;
}

/** Previous complete month (MM-YYYY) relative to a Riyadh date. */
export function previousMonthYear(riyadhDate: string): string {
  const d = new Date(`${riyadhDate.slice(0, 7)}-01T12:00:00Z`);
  d.setUTCDate(0); // last day of previous month
  return `${String(d.getUTCMonth() + 1).padStart(2, '0')}-${d.getUTCFullYear()}`;
}

/**
 * Month-end send: at the configured dawn time on the 1st, the just-ended
 * month is complete, so the full-columns report covers it entirely.
 */
export function isMonthlyExportDue(params: {
  now: Date;
  enabled: boolean;
  hour: number;
  minute: number;
  lastRunForMonth?: string;
}): { due: boolean; monthYear: string } {
  const { date, hour, minute } = riyadhParts(params.now);
  const monthYear = previousMonthYear(date);
  if (!params.enabled || date.slice(8, 10) !== '01') return { due: false, monthYear };
  const reached = hour > params.hour || (hour === params.hour && minute >= params.minute);
  return { due: reached && params.lastRunForMonth !== monthYear, monthYear };
}

export async function buildFullMonthExcel(
  reports: ReportRecord[],
  monthYear: string
): Promise<{ buffer: Buffer; filename: string; count: number }> {
  const seen = new Set<string>();
  const rows = sortReportsByAssignmentDateAsc(
    reports.filter((r) => {
      const day = reportDayIso(r);
      if (!day || `${day.slice(5, 7)}-${day.slice(0, 4)}` !== monthYear) return false;
      const key = r.id ? `${r.id}|${r.workOrder || ''}` : `${r.workOrder}|${day}|${r.assignmentTime}`;
      if (seen.has(key)) return false;
      seen.add(key);
      return true;
    })
  );
  // Full detailed export: every column, same builder as in-app export.
  const blob = await exportReportsToExcelBlob(rows, [], {
    mode: 'selected_month',
    selectedMonth: monthYear,
    exportFormat: 'detailed',
    language: 'ar',
    rowsAlreadyScoped: true,
  });
  return {
    buffer: Buffer.from(await blob.arrayBuffer()),
    filename: fullMonthFilename(monthYear),
    count: rows.length,
  };
}
