import type { CustomerRecord, CustomerTimelineEntry } from './customerInfoTemplate';
import { escapeHtml } from './pdfCardsSummary';

/**
 * Print-window HTML for the customer card / timeline report.
 * Every record field is escaped and photo sources are restricted to
 * data:image or https, so imported/customer-controlled text can never
 * inject markup or script into the print document (audit 2.0.77).
 */

export function safePrintImageSrc(src?: string | null): string {
  const value = String(src || '').trim();
  if (/^data:image\/(?:png|jpe?g|gif|webp);base64,[a-z0-9+/=\s]+$/i.test(value)) {
    return value;
  }
  if (/^https:\/\//i.test(value)) return value;
  return '';
}

const esc = (value: unknown): string => escapeHtml(value ?? '');

export function buildCustomerCardPrintHtml(r: CustomerRecord): string {
  const photo = (label: string, src?: string) => {
    const safe = safePrintImageSrc(src);
    return `<div style="flex:1;text-align:center"><div>${esc(label)}</div>${
      safe
        ? `<img src="${esc(safe)}" style="width:100%;height:180px;object-fit:cover;border-radius:12px"/>`
        : '<div style="height:180px;border:1px dashed #999;border-radius:12px"></div>'
    }</div>`;
  };
  const coords =
    r.coords && Number.isFinite(r.coords.lat) && Number.isFinite(r.coords.lng)
      ? `${r.coords.lat.toFixed(6)}, ${r.coords.lng.toFixed(6)}`
      : '—';
  return `<html dir="rtl" lang="ar"><head><title>بطاقة عميل</title><style>body{font-family:sans-serif;padding:24px}</style></head><body>
      <h1>${esc(r.customerName || 'بطاقة عميل')}</h1>
      <p>الحساب: ${esc(r.accountId || '—')} · العداد: ${esc(r.meterId || '—')} (${esc(r.meterStatus || '—')}) · الحي: ${esc(r.district)} · الشارع: ${esc(r.street)}</p>
      <p>مياه: ${esc(r.waterSaStatus || '—')} · صرف: ${esc(r.sewerSaStatus || '—')} · الهوية: ${esc(r.nationalId || '—')} · الجوال: ${esc(r.mobile || '—')} · الميلاد: ${esc(r.birthDate || '—')}</p>
      <p>الإحداثي: ${esc(coords)}</p>
      <div style="display:flex;gap:12px">${photo('صورة العداد', r.photos?.meter)}${photo('صورة الطبلون', r.photos?.panel)}${photo('صورة موقع العداد على البيت', r.photos?.location)}</div>
      <script>window.print()</script></body></html>`;
}

export function buildCustomerTimelinePrintHtml(
  timeline: CustomerTimelineEntry[] | null | undefined,
  indicators: { total: number; waterActive: number; sewerActive: number; metersOn: number }
): string {
  const rowsHtml = (timeline ?? [])
    .map((t) => {
      const d = t.diffFromPrevious;
      return (
        `<h2>${esc(t.executionDate || t.label)}</h2><p>إجمالي ${esc(t.indicators.total)} · Water Active ${esc(t.indicators.waterActive)} · Sewer Active ${esc(t.indicators.sewerActive)} · عدادات ON ${esc(t.indicators.metersOn)}</p>` +
        (d
          ? `<p>جديد ${esc(d.added.length)} · اختفى ${esc(d.removed.length)} · انتقالات مياه ${esc(d.waterTransitions.length)} · صرف ${esc(d.sewerTransitions.length)} · عداد ${esc(d.meterTransitions.length)} · مستبدل ${esc(d.meterReplaced.length)} · قراءات توقفت ${esc(d.readingStopped.length)} · قفزات استهلاك ${esc(d.dailyAverageSpikes.length)}</p>`
          : '<p>الفترة الأولى (أساس المقارنة)</p>')
      );
    })
    .join('');
  return `<html dir="rtl" lang="ar"><head><title>تقرير العملاء الزمني</title><style>body{font-family:sans-serif;padding:24px}h1{font-size:20px}h2{font-size:15px;margin-top:20px}</style></head><body><h1>تقرير بيانات العملاء والعدادات — خط زمني</h1>${
    rowsHtml ||
    `<p>إجمالي ${esc(indicators.total)} · Water Active ${esc(indicators.waterActive)} · Sewer Active ${esc(indicators.sewerActive)} · عدادات ON ${esc(indicators.metersOn)}</p>`
  }<script>window.print()</script></body></html>`;
}
