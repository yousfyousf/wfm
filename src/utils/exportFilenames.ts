import type { ReportRecord } from './reportLogic';

/**
 * Agreed Excel file naming:
 *  - Daily report: «متابعة البلاغات اليومية» + the reported day.
 *  - Full historical report: «السجل التاريخي الكامل» + the date range
 *    actually covered by the exported records (never invented).
 */
export function dailyReportFilename(reportedDateIso: string): string {
  const raw = (reportedDateIso || '').trim().slice(0, 10);
  // Youssef's spec: «متابعة البلاغات اليومية - DD-MM-YYYY.xlsx».
  const iso = /^(\d{4})-(\d{2})-(\d{2})$/.exec(raw);
  const day = iso ? `${iso[3]}-${iso[2]}-${iso[1]}` : /^\d{2}-\d{2}-\d{4}$/.test(raw) ? raw : '';
  return day
    ? `متابعة البلاغات اليومية - ${day}.xlsx`
    : 'متابعة البلاغات اليومية.xlsx';
}

export function reportDateRange(
  reports: Pick<ReportRecord, 'assignmentDate' | 'operationDate'>[]
): { from: string; to: string } | null {
  const days = reports
    .map((r) => (r.assignmentDate || r.operationDate || '').slice(0, 10))
    .filter((d) => /^\d{4}-\d{2}-\d{2}$/.test(d))
    .sort();
  if (days.length === 0) return null;
  return { from: days[0], to: days[days.length - 1] };
}

export function historicalReportFilename(
  reports: Pick<ReportRecord, 'assignmentDate' | 'operationDate'>[]
): string {
  const range = reportDateRange(reports);
  if (!range) return 'السجل التاريخي الكامل.xlsx';
  return range.from === range.to
    ? `السجل التاريخي الكامل - ${range.from}.xlsx`
    : `السجل التاريخي الكامل - من ${range.from} إلى ${range.to}.xlsx`;
}
