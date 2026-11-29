import {
  extractMonthYear,
  formatDateDDMMYYYY,
  type ReportRecord,
} from './reportLogic';

export type DailySummaryFocusMode = 'all' | 'today' | 'delayed';

export interface DailyBrowserSummaryStats {
  todayISO: string;
  todayDDMMYYYY: string;
  monthYear: string;
  thresholdMinutes: number;
  todayCount: number;
  todayDelayedCount: number;
  totalDelayedCount: number;
}

export interface DailyBrowserNotificationPayload {
  title: string;
  body: string;
  url: string;
  focus: Exclude<DailySummaryFocusMode, 'all'>;
  stats: DailyBrowserSummaryStats;
}

export interface ParsedDailySummaryLink {
  active: boolean;
  dateDDMMYYYY: string;
  monthYear: string;
  focus: DailySummaryFocusMode;
}

export function getLocalDateISO(now: Date = new Date()): string {
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, '0');
  const d = String(now.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export function isReportRegisteredOnDate(
  report: Pick<ReportRecord, 'operationDate' | 'createdAt'>,
  targetDDMMYYYY: string,
  targetISO: string
): boolean {
  if (report.operationDate.trim() === targetDDMMYYYY) return true;
  if (report.createdAt && report.createdAt.slice(0, 10) === targetISO) return true;
  return false;
}

export function computeDailyBrowserSummaryStats(
  reports: ReportRecord[],
  maxDelayThreshold: number = 15,
  now: Date = new Date()
): DailyBrowserSummaryStats {
  const thresholdMinutes = maxDelayThreshold > 0 ? maxDelayThreshold : 15;
  const todayISO = getLocalDateISO(now);
  const todayDDMMYYYY = formatDateDDMMYYYY(
    now.getFullYear(),
    now.getMonth(),
    now.getDate()
  );
  const monthYear =
    extractMonthYear(todayDDMMYYYY) ||
    `${String(now.getMonth() + 1).padStart(2, '0')}-${now.getFullYear()}`;

  const todayReports = reports.filter((r) =>
    isReportRegisteredOnDate(r, todayDDMMYYYY, todayISO)
  );
  const todayDelayedCount = todayReports.filter(
    (r) => r.assignmentDelayMinutes > thresholdMinutes
  ).length;
  const totalDelayedCount = reports.filter(
    (r) => r.assignmentDelayMinutes > thresholdMinutes
  ).length;

  return {
    todayISO,
    todayDDMMYYYY,
    monthYear,
    thresholdMinutes,
    todayCount: todayReports.length,
    todayDelayedCount,
    totalDelayedCount,
  };
}

export function buildDailySummaryDeepLink(
  baseUrl: string,
  options: {
    dateDDMMYYYY: string;
    monthYear: string;
    focus: Exclude<DailySummaryFocusMode, 'all'>;
  }
): string {
  try {
    const parsed = new URL(baseUrl);
    parsed.searchParams.set('daily_summary', '1');
    parsed.searchParams.set('date', options.dateDDMMYYYY);
    parsed.searchParams.set('month', options.monthYear);
    parsed.searchParams.set('focus', options.focus);
    parsed.hash = 'reports-table';
    return parsed.toString();
  } catch {
    const params = new URLSearchParams({
      daily_summary: '1',
      date: options.dateDDMMYYYY,
      month: options.monthYear,
      focus: options.focus,
    });
    return `/?${params.toString()}#reports-table`;
  }
}

export function parseDailySummaryDeepLink(
  search: string
): ParsedDailySummaryLink | null {
  try {
    const cleaned = search.startsWith('?') ? search.slice(1) : search;
    const params = new URLSearchParams(cleaned);
    if (params.get('daily_summary') !== '1') return null;

    const focusRaw = params.get('focus');
    const focus: DailySummaryFocusMode =
      focusRaw === 'today' || focusRaw === 'delayed' ? focusRaw : 'delayed';
    return {
      active: true,
      dateDDMMYYYY: params.get('date') || '',
      monthYear: params.get('month') || '',
      focus,
    };
  } catch {
    return null;
  }
}

export function buildDailyBrowserNotificationPayload(
  reports: ReportRecord[],
  maxDelayThreshold: number = 15,
  now: Date = new Date(),
  baseUrl: string = typeof window !== 'undefined'
    ? window.location.origin + window.location.pathname
    : 'http://localhost:3000/'
): DailyBrowserNotificationPayload {
  const stats = computeDailyBrowserSummaryStats(reports, maxDelayThreshold, now);
  const focus: Exclude<DailySummaryFocusMode, 'all'> =
    stats.todayDelayedCount > 0 || stats.totalDelayedCount > 0
      ? 'delayed'
      : 'today';

  const url = buildDailySummaryDeepLink(baseUrl, {
    dateDDMMYYYY: stats.todayDDMMYYYY,
    monthYear: stats.monthYear,
    focus,
  });

  const title = `ملخص البلاغات اليومي — ${stats.todayDDMMYYYY}`;
  const delayedSummary =
    stats.todayDelayedCount > 0
      ? `المتأخرة اليوم: ${stats.todayDelayedCount} (إجمالي المتأخرة: ${stats.totalDelayedCount})`
      : `المتأخرة اليوم: 0 (إجمالي المتأخرة: ${stats.totalDelayedCount})`;

  const body =
    `المسجلة اليوم: ${stats.todayCount} بلاغ · ${delayedSummary} (الحد > ${stats.thresholdMinutes} د).\n` +
    `اضغط على الإشعار أو افتح الرابط المباشر للوصول إليها:\n${url}`;

  return {
    title,
    body,
    url,
    focus,
    stats,
  };
}

export function parseTimeToMinutes(hhmm: string): number | null {
  const match = /^(\d{1,2}):(\d{2})$/.exec((hhmm || '').trim());
  if (!match) return null;
  const h = Number(match[1]);
  const m = Number(match[2]);
  if (!Number.isInteger(h) || !Number.isInteger(m) || h < 0 || h > 23 || m < 0 || m > 59) {
    return null;
  }
  return h * 60 + m;
}

export function shouldDispatchDailyBrowserNotification(params: {
  enabled: boolean;
  scheduledTimeHHMM?: string;
  lastSentDateISO?: string;
  now?: Date;
  permission?: NotificationPermission | 'unsupported';
}): boolean {
  if (!params.enabled) return false;
  if (params.permission !== 'granted') return false;

  const now = params.now || new Date();
  const todayISO = getLocalDateISO(now);
  if ((params.lastSentDateISO || '').trim() === todayISO) {
    return false;
  }

  const targetMins = parseTimeToMinutes(params.scheduledTimeHHMM || '17:00') ?? 17 * 60;
  const currentMins = now.getHours() * 60 + now.getMinutes();
  return currentMins >= targetMins;
}

export function getBrowserNotificationPermission():
  | NotificationPermission
  | 'unsupported' {
  if (typeof window === 'undefined' || typeof Notification === 'undefined') {
    return 'unsupported';
  }
  return Notification.permission;
}

export async function requestBrowserNotificationPermission(): Promise<
  NotificationPermission | 'unsupported'
> {
  if (typeof window === 'undefined' || typeof Notification === 'undefined') {
    return 'unsupported';
  }
  if (Notification.permission === 'granted' || Notification.permission === 'denied') {
    return Notification.permission;
  }
  try {
    return await Notification.requestPermission();
  } catch {
    return Notification.permission;
  }
}

export function dispatchBrowserDailySummaryNotification(
  payload: DailyBrowserNotificationPayload,
  onClickNavigate?: (payload: DailyBrowserNotificationPayload) => void
): {
  sent: boolean;
  reason: 'sent' | 'unsupported' | 'denied' | 'default' | 'error';
  errorMessage?: string;
} {
  const perm = getBrowserNotificationPermission();
  if (perm === 'unsupported') {
    return { sent: false, reason: 'unsupported' };
  }
  if (perm !== 'granted') {
    return { sent: false, reason: perm };
  }

  try {
    const notification = new Notification(payload.title, {
      body: payload.body,
      tag: `balaghat-daily-summary-${payload.stats.todayISO}`,
      data: { url: payload.url, focus: payload.focus },
    });
    notification.onclick = (event) => {
      event.preventDefault();
      try {
        window.focus();
      } catch {
        // ignore focus restrictions
      }
      if (onClickNavigate) {
        onClickNavigate(payload);
      } else {
        window.location.assign(payload.url);
      }
      notification.close();
    };
    return { sent: true, reason: 'sent' };
  } catch (err) {
    return {
      sent: false,
      reason: 'error',
      errorMessage: err instanceof Error ? err.message : String(err),
    };
  }
}

export interface ExceededReportPushPayload {
  title: string;
  body: string;
  tag: string;
  url: string;
  reportId: string;
  workOrder: string;
  monthYear: string;
  delayMinutes: number;
  thresholdMinutes: number;
}

export interface ParsedOpenReportDeepLink {
  active: boolean;
  reportId: string;
  workOrder: string;
  monthYear: string;
}

export function buildExceededReportDeepLink(
  baseUrl: string,
  options: {
    reportId: string;
    workOrder: string;
    monthYear: string;
  }
): string {
  try {
    const parsed = new URL(baseUrl);
    parsed.searchParams.set('open_report', options.reportId);
    if (options.workOrder) {
      parsed.searchParams.set('wo', options.workOrder);
    }
    if (options.monthYear) {
      parsed.searchParams.set('month', options.monthYear);
    }
    parsed.hash = `report-${options.reportId || options.workOrder}`;
    return parsed.toString();
  } catch {
    const params = new URLSearchParams({
      open_report: options.reportId,
    });
    if (options.workOrder) params.set('wo', options.workOrder);
    if (options.monthYear) params.set('month', options.monthYear);
    return `/?${params.toString()}#report-${options.reportId || options.workOrder}`;
  }
}

export function parseOpenReportDeepLink(
  search: string
): ParsedOpenReportDeepLink | null {
  try {
    const cleaned = search.startsWith('?') ? search.slice(1) : search;
    const params = new URLSearchParams(cleaned);
    const reportId = (params.get('open_report') || '').trim();
    const workOrder = (params.get('wo') || '').trim();
    if (!reportId && !workOrder) return null;
    return {
      active: true,
      reportId,
      workOrder,
      monthYear: (params.get('month') || '').trim(),
    };
  } catch {
    return null;
  }
}

export function getExceededPushNotificationKey(
  report: Pick<ReportRecord, 'id' | 'assignmentDelayMinutes'>
): string {
  return `${report.id}:${Number(report.assignmentDelayMinutes) || 0}`;
}

export function filterExceededReportsForPush(
  candidates: ReportRecord[],
  thresholdMinutes: number = 15,
  alreadyNotifiedKeys: ReadonlySet<string> = new Set()
): {
  pendingReports: ReportRecord[];
  nextNotifiedKeys: string[];
} {
  const effectiveThreshold = thresholdMinutes > 0 ? thresholdMinutes : 15;
  const seen = new Set<string>(alreadyNotifiedKeys);
  const pendingReports: ReportRecord[] = [];

  for (const report of candidates) {
    const delay = Number(report.assignmentDelayMinutes) || 0;
    if (delay <= effectiveThreshold) continue;
    const key = getExceededPushNotificationKey(report);
    if (seen.has(key)) continue;
    seen.add(key);
    pendingReports.push(report);
  }

  return {
    pendingReports,
    nextNotifiedKeys: Array.from(seen).slice(-1000),
  };
}

export function buildExceededReportPushPayload(
  report: Pick<
    ReportRecord,
    | 'id'
    | 'workOrder'
    | 'location'
    | 'contractor'
    | 'reportType'
    | 'assignmentDelayMinutes'
    | 'assignmentIssue'
    | 'monthYear'
  >,
  thresholdMinutes: number = 15,
  baseUrl: string = typeof window !== 'undefined'
    ? window.location.origin + window.location.pathname
    : 'http://localhost:3000/'
): ExceededReportPushPayload {
  const effectiveThreshold = thresholdMinutes > 0 ? thresholdMinutes : 15;
  const delay = Number(report.assignmentDelayMinutes) || 0;
  const overBy = Math.max(1, delay - effectiveThreshold);
  const url = buildExceededReportDeepLink(baseUrl, {
    reportId: report.id,
    workOrder: report.workOrder,
    monthYear: report.monthYear,
  });

  const title = `تجاوز سقف ${effectiveThreshold} دقيقة — أمر عمل ${report.workOrder}`;
  const reasonPart = report.assignmentIssue?.trim()
    ? ` · السبب: ${report.assignmentIssue.trim()}`
    : '';
  const body =
    `الموقع: ${report.location || 'غير محدد'} · المقاول: ${report.contractor || 'غير محدد'} (${report.reportType || 'بلاغ'})\n` +
    `مدة التسجيل للإسناد: ${delay} دقيقة (تجاوز بـ ${overBy} د)${reasonPart}\n` +
    `اضغط على الإشعار لفتح البلاغ مباشرة.`;

  return {
    title,
    body,
    tag: `balaghat-exceeded-${report.id}`,
    url,
    reportId: report.id,
    workOrder: report.workOrder,
    monthYear: report.monthYear,
    delayMinutes: delay,
    thresholdMinutes: effectiveThreshold,
  };
}

export async function registerPushServiceWorker(): Promise<ServiceWorkerRegistration | null> {
  if (
    typeof window === 'undefined' ||
    typeof navigator === 'undefined' ||
    !('serviceWorker' in navigator)
  ) {
    return null;
  }
  try {
    const existing = await navigator.serviceWorker.getRegistration('/sw.js');
    if (existing) return existing;
    return await navigator.serviceWorker.register('/sw.js', { scope: '/' });
  } catch {
    return null;
  }
}

export interface ElectronNotificationBridge {
  showNativeNotification?: (payload: {
    title: string;
    body: string;
    reportId: string;
    workOrder: string;
    monthYear: string;
  }) => Promise<{ ok: boolean; error?: string }>;
}

export async function dispatchExceededReportPushNotification(
  payload: ExceededReportPushPayload,
  onClickOpenReport?: (payload: ExceededReportPushPayload) => void
): Promise<{
  sent: boolean;
  channel: 'electron' | 'service_worker' | 'web_notification' | 'none';
  reason: 'sent' | 'unsupported' | 'denied' | 'default' | 'error';
  errorMessage?: string;
}> {
  if (typeof window !== 'undefined') {
    const electronBridge = (
      window as Window & { electronPlatform?: ElectronNotificationBridge }
    ).electronPlatform;
    if (electronBridge?.showNativeNotification) {
      try {
        const res = await electronBridge.showNativeNotification({
          title: payload.title,
          body: payload.body,
          reportId: payload.reportId,
          workOrder: payload.workOrder,
          monthYear: payload.monthYear,
        });
        if (res?.ok) {
          return { sent: true, channel: 'electron', reason: 'sent' };
        }
      } catch {
        // fallback to Web Notifications
      }
    }
  }

  const perm = getBrowserNotificationPermission();
  if (perm === 'unsupported') {
    return { sent: false, channel: 'none', reason: 'unsupported' };
  }
  if (perm !== 'granted') {
    return { sent: false, channel: 'none', reason: perm };
  }

  try {
    if (
      typeof navigator !== 'undefined' &&
      'serviceWorker' in navigator
    ) {
      const reg = await navigator.serviceWorker.getRegistration();
      if (reg && reg.active && typeof reg.showNotification === 'function') {
        await reg.showNotification(payload.title, {
          body: payload.body,
          tag: payload.tag,
          requireInteraction: true,
          data: {
            reportId: payload.reportId,
            workOrder: payload.workOrder,
            monthYear: payload.monthYear,
            url: payload.url,
          },
        });
        return { sent: true, channel: 'service_worker', reason: 'sent' };
      }
    }
  } catch {
    // fallback to foreground Notification API
  }

  try {
    const notification = new Notification(payload.title, {
      body: payload.body,
      tag: payload.tag,
      requireInteraction: true,
      data: {
        reportId: payload.reportId,
        workOrder: payload.workOrder,
        monthYear: payload.monthYear,
        url: payload.url,
      },
    });
    notification.onclick = (event) => {
      event.preventDefault();
      try {
        window.focus();
      } catch {
        // ignore focus restrictions
      }
      if (onClickOpenReport) {
        onClickOpenReport(payload);
      } else {
        window.location.assign(payload.url);
      }
      notification.close();
    };
    return { sent: true, channel: 'web_notification', reason: 'sent' };
  } catch (err) {
    return {
      sent: false,
      channel: 'none',
      reason: 'error',
      errorMessage: err instanceof Error ? err.message : String(err),
    };
  }
}


export interface ExceededReportPushPayload {
  title: string;
  body: string;
  tag: string;
  url: string;
  reportId: string;
  workOrder: string;
  monthYear: string;
  delayMinutes: number;
  thresholdMinutes: number;
}

export interface ParsedOpenReportDeepLink {
  active: boolean;
  reportId: string;
  workOrder: string;
  monthYear: string;
}

export function buildExceededReportDeepLink(
  baseUrl: string,
  options: {
    reportId: string;
    workOrder: string;
    monthYear: string;
  }
): string {
  try {
    const parsed = new URL(baseUrl);
    parsed.searchParams.set('open_report', options.reportId);
    if (options.workOrder) {
      parsed.searchParams.set('wo', options.workOrder);
    }
    if (options.monthYear) {
      parsed.searchParams.set('month', options.monthYear);
    }
    parsed.hash = `report-${options.reportId || options.workOrder}`;
    return parsed.toString();
  } catch {
    const params = new URLSearchParams({
      open_report: options.reportId,
    });
    if (options.workOrder) params.set('wo', options.workOrder);
    if (options.monthYear) params.set('month', options.monthYear);
    return `/?${params.toString()}#report-${options.reportId || options.workOrder}`;
  }
}

export function parseOpenReportDeepLink(
  search: string
): ParsedOpenReportDeepLink | null {
  try {
    const cleaned = search.startsWith('?') ? search.slice(1) : search;
    const params = new URLSearchParams(cleaned);
    const reportId = (params.get('open_report') || '').trim();
    const workOrder = (params.get('wo') || '').trim();
    if (!reportId && !workOrder) return null;
    return {
      active: true,
      reportId,
      workOrder,
      monthYear: (params.get('month') || '').trim(),
    };
  } catch {
    return null;
  }
}

export function getExceededPushNotificationKey(
  report: Pick<ReportRecord, 'id' | 'assignmentDelayMinutes'>
): string {
  return `${report.id}:${Number(report.assignmentDelayMinutes) || 0}`;
}

export function filterExceededReportsForPush(
  candidates: ReportRecord[],
  thresholdMinutes: number = 15,
  alreadyNotifiedKeys: ReadonlySet<string> = new Set()
): {
  pendingReports: ReportRecord[];
  nextNotifiedKeys: string[];
} {
  const effectiveThreshold = thresholdMinutes > 0 ? thresholdMinutes : 15;
  const seen = new Set<string>(alreadyNotifiedKeys);
  const pendingReports: ReportRecord[] = [];

  for (const report of candidates) {
    const delay = Number(report.assignmentDelayMinutes) || 0;
    if (delay <= effectiveThreshold) continue;
    const key = getExceededPushNotificationKey(report);
    if (seen.has(key)) continue;
    seen.add(key);
    pendingReports.push(report);
  }

  return {
    pendingReports,
    nextNotifiedKeys: Array.from(seen).slice(-1000),
  };
}

export function buildExceededReportPushPayload(
  report: Pick<
    ReportRecord,
    | 'id'
    | 'workOrder'
    | 'location'
    | 'contractor'
    | 'reportType'
    | 'assignmentDelayMinutes'
    | 'assignmentIssue'
    | 'monthYear'
  >,
  thresholdMinutes: number = 15,
  baseUrl: string = typeof window !== 'undefined'
    ? window.location.origin + window.location.pathname
    : 'http://localhost:3000/'
): ExceededReportPushPayload {
  const effectiveThreshold = thresholdMinutes > 0 ? thresholdMinutes : 15;
  const delay = Number(report.assignmentDelayMinutes) || 0;
  const overBy = Math.max(1, delay - effectiveThreshold);
  const url = buildExceededReportDeepLink(baseUrl, {
    reportId: report.id,
    workOrder: report.workOrder,
    monthYear: report.monthYear,
  });

  const title = `تجاوز سقف ${effectiveThreshold} دقيقة — أمر عمل ${report.workOrder}`;
  const reasonPart = report.assignmentIssue?.trim()
    ? ` · السبب: ${report.assignmentIssue.trim()}`
    : '';
  const body =
    `الموقع: ${report.location || 'غير محدد'} · المقاول: ${report.contractor || 'غير محدد'} (${report.reportType || 'بلاغ'})\n` +
    `مدة التسجيل للإسناد: ${delay} دقيقة (تجاوز بـ ${overBy} د)${reasonPart}\n` +
    `اضغط على الإشعار لفتح البلاغ مباشرة.`;

  return {
    title,
    body,
    tag: `balaghat-exceeded-${report.id}`,
    url,
    reportId: report.id,
    workOrder: report.workOrder,
    monthYear: report.monthYear,
    delayMinutes: delay,
    thresholdMinutes: effectiveThreshold,
  };
}

export async function registerPushServiceWorker(): Promise<ServiceWorkerRegistration | null> {
  if (
    typeof window === 'undefined' ||
    typeof navigator === 'undefined' ||
    !('serviceWorker' in navigator)
  ) {
    return null;
  }
  try {
    const existing = await navigator.serviceWorker.getRegistration('/sw.js');
    if (existing) return existing;
    return await navigator.serviceWorker.register('/sw.js', { scope: '/' });
  } catch {
    return null;
  }
}

export interface ElectronNotificationBridge {
  showNativeNotification?: (payload: {
    title: string;
    body: string;
    reportId: string;
    workOrder: string;
    monthYear: string;
  }) => Promise<{ ok: boolean; error?: string }>;
}

export async function dispatchExceededReportPushNotification(
  payload: ExceededReportPushPayload,
  onClickOpenReport?: (payload: ExceededReportPushPayload) => void
): Promise<{
  sent: boolean;
  channel: 'electron' | 'service_worker' | 'web_notification' | 'none';
  reason: 'sent' | 'unsupported' | 'denied' | 'default' | 'error';
  errorMessage?: string;
}> {
  if (typeof window !== 'undefined') {
    const electronBridge = (
      window as Window & { electronPlatform?: ElectronNotificationBridge }
    ).electronPlatform;
    if (electronBridge?.showNativeNotification) {
      try {
        const res = await electronBridge.showNativeNotification({
          title: payload.title,
          body: payload.body,
          reportId: payload.reportId,
          workOrder: payload.workOrder,
          monthYear: payload.monthYear,
        });
        if (res?.ok) {
          return { sent: true, channel: 'electron', reason: 'sent' };
        }
      } catch {
        // fallback to Web Notifications
      }
    }
  }

  const perm = getBrowserNotificationPermission();
  if (perm === 'unsupported') {
    return { sent: false, channel: 'none', reason: 'unsupported' };
  }
  if (perm !== 'granted') {
    return { sent: false, channel: 'none', reason: perm };
  }

  try {
    if (
      typeof navigator !== 'undefined' &&
      'serviceWorker' in navigator
    ) {
      const reg = await navigator.serviceWorker.getRegistration();
      if (reg && reg.active && typeof reg.showNotification === 'function') {
        await reg.showNotification(payload.title, {
          body: payload.body,
          tag: payload.tag,
          requireInteraction: true,
          data: {
            reportId: payload.reportId,
            workOrder: payload.workOrder,
            monthYear: payload.monthYear,
            url: payload.url,
          },
        });
        return { sent: true, channel: 'service_worker', reason: 'sent' };
      }
    }
  } catch {
    // fallback to foreground Notification API
  }

  try {
    const notification = new Notification(payload.title, {
      body: payload.body,
      tag: payload.tag,
      requireInteraction: true,
      data: {
        reportId: payload.reportId,
        workOrder: payload.workOrder,
        monthYear: payload.monthYear,
        url: payload.url,
      },
    });
    notification.onclick = (event) => {
      event.preventDefault();
      try {
        window.focus();
      } catch {
        // ignore focus restrictions
      }
      if (onClickOpenReport) {
        onClickOpenReport(payload);
      } else {
        window.location.assign(payload.url);
      }
      notification.close();
    };
    return { sent: true, channel: 'web_notification', reason: 'sent' };
  } catch (err) {
    return {
      sent: false,
      channel: 'none',
      reason: 'error',
      errorMessage: err instanceof Error ? err.message : String(err),
    };
  }
}

