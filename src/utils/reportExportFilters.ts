import type { ReportRecord } from './reportLogic';

export type ReportExportFilterMode = 'include' | 'exclude';

export interface ReportExportValueFilter {
  mode: ReportExportFilterMode;
  values: string[];
}

export interface ReportExcelFilters {
  reportType: ReportExportValueFilter;
  reportIssue: ReportExportValueFilter;
}

function normalizeFilterValue(value: unknown): string {
  return typeof value === 'string' ? value.trim() : '';
}

function matchesValueFilter(
  value: unknown,
  filter: ReportExportValueFilter
): boolean {
  const selected = new Set(filter.values.map(normalizeFilterValue));
  if (selected.size === 0) return true;

  const matches = selected.has(normalizeFilterValue(value));
  return filter.mode === 'include' ? matches : !matches;
}

export function filterReportsForExcel(
  reports: ReportRecord[],
  filters: ReportExcelFilters
): ReportRecord[] {
  return reports.filter(
    (report) =>
      matchesValueFilter(report.reportType, filters.reportType) &&
      matchesValueFilter(report.reportIssue, filters.reportIssue)
  );
}
