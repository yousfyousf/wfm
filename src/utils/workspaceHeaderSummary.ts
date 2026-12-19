import {
  calculateAssignmentMinutes,
  classifyReportDelay,
  clampDelayForAverage,
  complianceRate,
  type ReportRecord,
} from './reportLogic';

export type WorkspaceAlertLevel = 'idle' | 'ok' | 'warning' | 'critical';

export interface DailyWorkspaceSummary {
  scope: 'today' | 'active';
  todayKey: string;
  total: number;
  onTime: number;
  delayed: number;
  completionRatio: number | null;
  avgDelay: number;
  threshold: number;
  alertLevel: WorkspaceAlertLevel;
}

/** Format a Date into DD-MM-YYYY matching workspace operationDate strings. */
export function formatDateKeyDMY(date: Date): string {
  const d = String(date.getDate()).padStart(2, '0');
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const y = String(date.getFullYear());
  return `${d}-${m}-${y}`;
}

/** Normalize DD-MM-YYYY, D/M/YYYY, or YYYY-MM-DD into canonical DD-MM-YYYY. */
export function normalizeReportDateKey(raw: string | null | undefined): string {
  if (!raw) return '';
  const cleaned = String(raw).trim().replace(/\//g, '-').split(/[T\s]/)[0];
  const dmy = cleaned.match(/^(\d{1,2})-(\d{1,2})-(\d{4})$/);
  if (dmy) {
    return `${dmy[1].padStart(2, '0')}-${dmy[2].padStart(2, '0')}-${dmy[3]}`;
  }
  const ymd = cleaned.match(/^(\d{4})-(\d{1,2})-(\d{1,2})$/);
  if (ymd) {
    return `${ymd[3].padStart(2, '0')}-${ymd[2].padStart(2, '0')}-${ymd[1]}`;
  }
  return '';
}

function summarizeSet(
  items: ReportRecord[],
  threshold: number
): { total: number; onTime: number; delayed: number; completionRatio: number | null; avgDelay: number } {
  let onTime = 0;
  let delayed = 0;
  let delaySum = 0;
  let delayCount = 0;

  for (const r of items) {
    const mins =
      typeof r.assignmentDelayMinutes === 'number' && Number.isFinite(r.assignmentDelayMinutes)
        ? r.assignmentDelayMinutes
        : calculateAssignmentMinutes(
            r.operationDate,
            r.operationStartTime,
            r.assignmentDate,
            r.assignmentTime
          );
    if (typeof mins === 'number' && Number.isFinite(mins)) {
      delaySum += clampDelayForAverage(mins);
      delayCount += 1;
    }
    const cls = classifyReportDelay(
      { ...r, assignmentDelayMinutes: typeof mins === 'number' && Number.isFinite(mins) ? mins : 0 },
      threshold
    );
    if (cls === 'delayed') delayed += 1;
    else if (cls === 'onTime') onTime += 1;
  }

  const total = items.length;
  const completionRatio = complianceRate(onTime, total);
  const avgDelay = delayCount > 0 ? Math.round((delaySum / delayCount) * 10) / 10 : 0;
  return { total, onTime, delayed, completionRatio, avgDelay };
}

export function resolveWorkspaceAlertLevel(total: number, delayed: number): WorkspaceAlertLevel {
  if (total === 0) return 'idle';
  if (delayed >= 3 || delayed / total >= 0.4) return 'critical';
  if (delayed >= 1) return 'warning';
  return 'ok';
}

/**
 * Compute daily completion ratios and delay alerts for the workspace header
 * summary widget. Prefers records dated today; when viewing a historical or
 * filtered scope with no records today, falls back cleanly to the active scope
 * and marks `scope: 'active'` so the label stays honest.
 */
export function computeDailyWorkspaceSummary(
  reports: ReportRecord[],
  options?: { maxDelayThreshold?: number; todayStr?: string }
): DailyWorkspaceSummary {
  const threshold =
    Number.isFinite(options?.maxDelayThreshold) && (options?.maxDelayThreshold ?? 0) > 0
      ? Number(options?.maxDelayThreshold)
      : 15;
  const todayKey = options?.todayStr
    ? normalizeReportDateKey(options.todayStr) || formatDateKeyDMY(new Date())
    : formatDateKeyDMY(new Date());

  const todayReports = reports.filter((r) => {
    const opKey = normalizeReportDateKey(r.operationDate);
    const assignKey = normalizeReportDateKey(r.assignmentDate);
    return opKey === todayKey || assignKey === todayKey;
  });

  const useToday = todayReports.length > 0;
  const scope: 'today' | 'active' = useToday ? 'today' : 'active';
  const stats = summarizeSet(useToday ? todayReports : reports, threshold);

  return {
    scope,
    todayKey,
    total: stats.total,
    onTime: stats.onTime,
    delayed: stats.delayed,
    completionRatio: stats.completionRatio,
    avgDelay: stats.avgDelay,
    threshold,
    alertLevel: resolveWorkspaceAlertLevel(stats.total, stats.delayed),
  };
}
