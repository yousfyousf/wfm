import React from 'react';
import {
  DEFAULT_CUSTOM_TYPE_ALERTS,
  getTodayDDMMYYYY,
  type OneDriveSettings,
  type ReportDraft,
} from '../utils/reportLogic';

/** App storage keys, draft/settings defaults — extracted from App.tsx (stability split). */
export const STORAGE_REPORTS_KEY = 'balaghat_reports_v1';
export const STORAGE_SETTINGS_KEY = 'balaghat_onedrive_settings_v2';
export const STORAGE_CUSTOM_COLS_KEY = 'balaghat_custom_columns_v1';
export const STORAGE_DARK_MODE_KEY = 'balaghat_dark_mode_v1';
export const STORAGE_WHATSAPP_PHONE_KEY = 'balaghat_whatsapp_phone_v1';
export const STORAGE_ACTIVITY_LOGS_KEY = 'balaghat_activity_logs_v1';
export const STORAGE_PUSHED_EXCEEDED_KEY = 'balaghat_pushed_exceeded_v1';
export const IDB_REPORTS_KEY = 'balaghat_idb_reports_v1';
export const IDB_ACTIVITY_LOGS_KEY = 'balaghat_idb_activity_logs_v1';
export const IDB_CUSTOM_COLS_KEY = 'balaghat_idb_custom_columns_v1';
export const STORAGE_CUSTOM_EXCEL_ORDER_KEY = 'balaghat_custom_excel_order_v1';
export const IDB_CUSTOM_EXCEL_ORDER_KEY = 'balaghat_idb_custom_excel_order_v1';
export const STORAGE_COLUMN_TITLES_KEY = 'balaghat_column_titles_v1';
export const IDB_COLUMN_TITLES_KEY = 'balaghat_idb_column_titles_v1';
export const STORAGE_HIDDEN_EXCEL_COLUMNS_KEY = 'balaghat_hidden_excel_columns_v1';
export const IDB_HIDDEN_EXCEL_COLUMNS_KEY = 'balaghat_idb_hidden_excel_columns_v1';
export const STORAGE_READ_ALERTS_KEY = 'balaghat_read_alert_ids_v1';
export const STORAGE_DELETED_REPORT_IDS_KEY = 'balaghat_deleted_report_ids_v1';

export function loadLocalDeletedReportIds(): string[] {
  if (typeof window === 'undefined') return [];
  try {
    const raw = window.localStorage.getItem(STORAGE_DELETED_REPORT_IDS_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed)
      ? parsed.filter((id): id is string => typeof id === 'string' && id.trim().length > 0)
      : [];
  } catch {
    return [];
  }
}

export function recordLocalDeletedReportIds(ids: string[]): void {
  if (typeof window === 'undefined' || !Array.isArray(ids) || ids.length === 0) return;
  try {
    const clean = ids.filter((id) => typeof id === 'string' && id.trim().length > 0);
    if (clean.length === 0) return;
    const merged = Array.from(new Set([...loadLocalDeletedReportIds(), ...clean])).slice(-2000);
    window.localStorage.setItem(STORAGE_DELETED_REPORT_IDS_KEY, JSON.stringify(merged));
  } catch {
    // ignore storage quota errors
  }
}

export type ActiveTab = 'workspace' | 'analytics' | 'excel' | 'profile' | 'posts' | 'chat' | 'notes' | 'ai-hq' | string;

export const LazyViewFallback: React.FC<{ label: string }> = ({ label }) => (
  <div
    data-testid="lazy-view-skeleton"
    className="glass-surface animate-pulse rounded-[1.75rem] p-6 space-y-4"
    aria-label={label}
  >
    <div className="h-4 w-40 rounded-full bg-slate-400/25" />
    <div className="h-3 w-full rounded-full bg-slate-400/20" />
    <div className="h-3 w-2/3 rounded-full bg-slate-400/20" />
    <div className="h-48 w-full rounded-3xl bg-slate-400/15" />
  </div>
);

export function makeInitialDraft(): ReportDraft {
  const today = getTodayDDMMYYYY();
  return {
    contractor: 'الخريف',
    reportType: '',
    location: '',
    workOrder: '',
    operationDate: today,
    operationStartTime: '',
    whatsappReceivedTime: '',
    assignmentDate: today,
    assignmentTime: '',
    reportIssue: '',
    assignmentIssue: '',
    beforeImageDataUrl: '',
    beforeImageName: '',
    afterImageDataUrl: '',
    afterImageName: '',
    customValues: {},
  };
}

export const DEFAULT_ONEDRIVE_SETTINGS: OneDriveSettings = {
  excelFilename: 'متابعة البلاغات.xlsx',
  // In-board 15-minute exceedance alert + mandatory reason stay as-is.
  alertsEnabled: true,
  // Notifications by default: posts/messages/community only. No daily
  // reminder and no report OS-push unless the user turns them on.
  dailyReminderEnabled: false,
  maxDelayMinutesThreshold: 15,
  approachingMinutesWindow: 5,
  autoBackupEnabled: true,
  autoBackupMode: 'local_folder',
  autoBackupLocalDir: 'backups/',
  lastAutoBackupDate: '',
  lastAutoBackupStatus: '',
  browserDailyNotificationEnabled: false,
  browserDailyNotificationTime: '17:00',
  lastBrowserDailyNotificationDate: '',
  osPushNotificationsEnabled: false,
  customTypeAlerts: DEFAULT_CUSTOM_TYPE_ALERTS,
  criticalAudioAlertsEnabled: false,
  criticalAlertSoundType: 'critical_siren',
  criticalRepeatEnabled: false,
  alertAudioVolume: 0.85,
};

/**
 * Pruned features (2026-12-16): Google Drive Apps Script mirror, complex
 * assignment-delay notifications / priority tones, browser daily summary,
 * and email summary are removed from the UI and disabled at runtime.
 * Stored values (webhook URL, summary recipient/time, custom rules) are
 * preserved untouched so nothing saved is lost if they ever return.
 * The fixed in-registration 15-minute delay reason and community
 * post/message notifications are unaffected.
 */
export function normalizePrunedSettings(input: OneDriveSettings): OneDriveSettings {
  return {
    ...input,
    alertsEnabled: true,
    maxDelayMinutesThreshold: 15,
    dailyReminderEnabled: false,
    osPushNotificationsEnabled: false,
    browserDailyNotificationEnabled: false,
    emailSummaryEnabled: false,
    criticalAudioAlertsEnabled: false,
    criticalRepeatEnabled: false,
  };
}

export const HIDE_DEFAULT_WORKSPACE_KEY = 'balaghat_hide_default_workspace_v1';
export const PINNED_PRIMARY_TAB_KEY = 'balaghat_pinned_primary_tab_v1';
