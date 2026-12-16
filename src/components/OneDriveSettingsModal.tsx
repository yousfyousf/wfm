import React, { useEffect, useMemo, useState } from 'react';
import {
  X,
  Bell,
  BellRing,
  Database,
  Download,
  ExternalLink,
  HardDrive,
  Mail,
  UserCheck,
  RefreshCw,
  Monitor,
  Smartphone,
  Sparkles,
  FileSpreadsheet,
  Copy,
  Check,
  PlugZap,
  ShieldCheck,
  Lock,
  Volume2,
  VolumeX,
  Eye,
  EyeOff,
  Plus,
  Trash2,
  Play,
} from 'lucide-react';
import {
  DEFAULT_CUSTOM_TYPE_ALERTS,
  type AlertPriorityLevel,
  type CustomAlertSoundType,
  type CustomTypeAlertRule,
  type OneDriveSettings,
  type ReportRecord,
} from '../utils/reportLogic';
import { playCustomAlertSound } from '../utils/communityNotifications';
import {
  ensureAndroidNotificationPermission,
  isAndroidLocalNotificationsAvailable,
} from '../utils/androidLocalNotifications';
import {
  buildAndroidBackupFilename,
  getAutoBackupSnapshot,
  listAutoBackupSnapshots,
  type AutoBackupSnapshotMeta,
} from '../utils/autoBackup';
import { triggerBlobDownload } from '../utils/whatsappShare';
import {
  DEFAULT_ALERT_AUDIO_VOLUME,
  playToneDescriptor,
} from '../utils/alertAudio';
import {
  buildDailyBrowserNotificationPayload,
  buildEmailSummaryMailtoUrl,
  buildEmailSummaryPayload,
  getBrowserNotificationPermission,
  requestBrowserNotificationPermission,
  type DailyBrowserNotificationPayload,
  type EmailSummarySendOutcome,
} from '../utils/browserNotification';
import {
  CURRENT_APP_VERSION,
  type AppUpdateCheckResult,
  type InAppUpdateProgress,
  type OperatorProfile,
} from '../utils/operatorProfile';
import { LOCKED_UPDATE_REPO } from '../utils/versionTracker';
import { getAppDownloadLinks } from '../utils/runtimeEnv';
import {
  resolveEffectiveDriveWebhookUrl,
  testDriveSyncConnection,
  type DriveSyncTestResult,
} from '../utils/realtimeOneDriveSync';
import { useLanguage } from '../utils/i18n';
import {
  isDesktopElectronAvailable,
  loadDesktopBackgroundSettings,
  requestDesktopAppFullQuit,
  saveDesktopBackgroundSettings,
  type DesktopBackgroundSettings,
} from '../utils/desktopBackgroundMode';
import {
  isAndroidCapacitorRuntime,
  loadAndroidBackgroundSettings,
  saveAndroidBackgroundSettings,
  type AndroidBackgroundSyncSettings,
} from '../utils/androidBackgroundSync';


interface OneDriveSettingsModalProps {
  isOpen: boolean;
  settings: OneDriveSettings;
  reports?: ReportRecord[];
  backupBusy?: boolean;
  onClose: () => void;
  onSave: (next: OneDriveSettings) => void;
  onRunBackupNow?: (draftSettings: OneDriveSettings) => Promise<void> | void;
  onRestoreAutoBackup?: (
    backupDate: string
  ) => Promise<{ ok: boolean; addedCount: number; message: string }>;
  onDownloadSqliteBackup?: () => void;
  onSendTestBrowserNotification?: (
    draftSettings: OneDriveSettings,
    payload: DailyBrowserNotificationPayload
  ) => Promise<{ sent: boolean; message: string }> | { sent: boolean; message: string };
  onOpenDailySummaryTarget?: (focus: 'today' | 'delayed' | 'date_custom', monthYear: string) => void;
  onSendTestExceededPushNotification?: (
    draftSettings: OneDriveSettings
  ) => Promise<{ sent: boolean; message: string }> | { sent: boolean; message: string };
  onOpenReportDirectly?: (reportId: string, workOrder?: string, monthYear?: string) => void;
  onSendTestEmailSummary?: (
    draftSettings: OneDriveSettings
  ) => Promise<EmailSummarySendOutcome> | EmailSummarySendOutcome;
  operatorProfile?: OperatorProfile;
  onOpenUserRegistration?: () => void;
  onOpenSplashScreen?: () => void;
  updateCheckResult?: AppUpdateCheckResult | null;
  updateChecking?: boolean;
  onCheckUpdatesNow?: () => Promise<void> | void;
  onInstallUpdateNow?: () => Promise<void> | void;
  inAppUpdating?: boolean;
  inAppUpdateProgress?: InAppUpdateProgress | null;
  inAppUpdateError?: string | null;
  onOpenComposio?: () => void;
  isAppLockEnabled?: boolean;
  onOpenAppLockSettings?: () => void;
  desktopBgSettings?: DesktopBackgroundSettings;
  onSaveDesktopBgSettings?: (next: DesktopBackgroundSettings) => void;
  androidBgSettings?: AndroidBackgroundSyncSettings;
  onSaveAndroidBgSettings?: (next: AndroidBackgroundSyncSettings) => void;
  isDashboardAuthenticated?: boolean;
  dashboardSessionEmail?: string | null;
  onOpenDashboardLogin?: () => void;
  onLogoutDashboard?: () => Promise<void> | void;
}

export const OneDriveSettingsModal: React.FC<OneDriveSettingsModalProps> = ({
  isOpen,
  settings,
  reports = [],
  backupBusy = false,
  onClose,
  onSave,
  onRunBackupNow,
  onRestoreAutoBackup,
  onDownloadSqliteBackup,
  onSendTestBrowserNotification,
  onOpenDailySummaryTarget,
  onSendTestExceededPushNotification,
  onOpenReportDirectly,
  onSendTestEmailSummary,
  operatorProfile,
  onOpenUserRegistration,
  onOpenSplashScreen,
  updateCheckResult,
  updateChecking = false,
  onCheckUpdatesNow,
  onInstallUpdateNow,
  inAppUpdating = false,
  inAppUpdateProgress = null,
  inAppUpdateError = null,
  onOpenComposio,
  isAppLockEnabled = false,
  onOpenAppLockSettings,
  desktopBgSettings,
  onSaveDesktopBgSettings,
  androidBgSettings,
  onSaveAndroidBgSettings,
  isDashboardAuthenticated = false,
  dashboardSessionEmail,
  onOpenDashboardLogin,
  onLogoutDashboard,
}) => {
  const { language, isRtl } = useLanguage();
  const isEn = language === 'en';
  const appDownloadLinks = getAppDownloadLinks();
  const [draft, setDraft] = useState<OneDriveSettings>(settings);
  const [bgDraft, setBgDraft] = useState<DesktopBackgroundSettings>(
    () => desktopBgSettings || loadDesktopBackgroundSettings()
  );
  const [androidBgDraft, setAndroidBgDraft] = useState<AndroidBackgroundSyncSettings>(
    () => androidBgSettings || loadAndroidBackgroundSettings()
  );
  const [notifPermission, setNotifPermission] = useState<
    NotificationPermission | 'unsupported'
  >(() => getBrowserNotificationPermission());
  const [notifStatusMsg, setNotifStatusMsg] = useState<string>('');
  const [exceededPushStatusMsg, setExceededPushStatusMsg] = useState<string>('');
  const [emailSending, setEmailSending] = useState<boolean>(false);
  const [emailStatus, setEmailStatus] = useState<EmailSummarySendOutcome | null>(null);
  const [emailCopied, setEmailCopied] = useState<boolean>(false);
  const [driveTestBusy, setDriveTestBusy] = useState<boolean>(false);
  const [driveTestResult, setDriveTestResult] = useState<DriveSyncTestResult | null>(null);
  const [newRuleType, setNewRuleType] = useState<string>('');
  const [newRulePriority, setNewRulePriority] = useState<AlertPriorityLevel>('high');
  const [newRuleSound, setNewRuleSound] = useState<CustomAlertSoundType>('urgent_bell');
  const [backupSnapshots, setBackupSnapshots] = useState<AutoBackupSnapshotMeta[]>([]);
  const [backupRestoreMsg, setBackupRestoreMsg] = useState<string>('');
  const [backupRestoringDate, setBackupRestoringDate] = useState<string>('');

  const wasOpenRef = React.useRef<boolean>(false);

  useEffect(() => {
    if (isOpen && !wasOpenRef.current) {
      setDraft({
        ...settings,
        customTypeAlerts: Array.isArray(settings.customTypeAlerts)
          ? settings.customTypeAlerts
          : DEFAULT_CUSTOM_TYPE_ALERTS,
      });
      setBgDraft(desktopBgSettings || loadDesktopBackgroundSettings());
      setAndroidBgDraft(androidBgSettings || loadAndroidBackgroundSettings());
      setNotifPermission(getBrowserNotificationPermission());
      setEmailStatus(null);
      setEmailCopied(false);
      setDriveTestResult(null);
      setNotifStatusMsg('');
      setExceededPushStatusMsg('');
      setNewRuleType('');
      setNewRulePriority('high');
      setNewRuleSound('urgent_bell');
      setBackupRestoreMsg('');
      void listAutoBackupSnapshots().then(setBackupSnapshots).catch(() => setBackupSnapshots([]));

    } else if (isOpen && wasOpenRef.current) {
      setDraft((prev) => ({
        ...prev,
        lastAutoBackupDate: settings.lastAutoBackupDate,
        lastAutoBackupStatus: settings.lastAutoBackupStatus,
        lastEmailSummaryDate: settings.lastEmailSummaryDate,
      }));
    }
    wasOpenRef.current = isOpen;
  }, [isOpen, settings, desktopBgSettings, androidBgSettings]);

  const dailyPreview = useMemo(
    () =>
      buildDailyBrowserNotificationPayload(
        reports,
        draft.maxDelayMinutesThreshold || 15
      ),
    [reports, draft.maxDelayMinutesThreshold]
  );

  const latestExceededReport = useMemo(() => {
    const threshold = draft.maxDelayMinutesThreshold || 15;
    for (let i = reports.length - 1; i >= 0; i -= 1) {
      if ((Number(reports[i].assignmentDelayMinutes) || 0) > threshold) {
        return reports[i];
      }
    }
    return null;
  }, [reports, draft.maxDelayMinutesThreshold]);

  if (!isOpen) return null;

  const handleRequestPermission = async () => {
    const res = await requestBrowserNotificationPermission();
    setNotifPermission(res);
    if (res === 'granted') {
      setNotifStatusMsg(isEn ? 'Browser notification permission granted.' : 'تم منح إذن إشعارات المتصفح بنجاح.');
    } else if (res === 'denied') {
      setNotifStatusMsg(
        isEn
          ? 'Browser notifications blocked — enable notifications in browser site settings.'
          : 'تم رفض إذن الإشعارات من المتصفح — يمكنك السماح به من إعدادات الموقع في المتصفح.'
      );
    } else if (res === 'unsupported') {
      setNotifStatusMsg(isEn ? 'This browser does not support Web Notifications.' : 'هذا المتصفح لا يدعم إشعارات الويب.');
    }
  };

  const handleToggleDailyNotif = async (checked: boolean) => {
    setDraft((prev) => ({ ...prev, browserDailyNotificationEnabled: checked }));
    if (checked && notifPermission === 'default') {
      const res = await requestBrowserNotificationPermission();
      setNotifPermission(res);
      if (res === 'granted') {
        setNotifStatusMsg(isEn ? 'Daily browser notification permission enabled.' : 'تم تفعيل إذن الإشعارات اليومية في المتصفح.');
      }
    }
  };

  const handleTestDailyNotification = async () => {
    let currentPerm = getBrowserNotificationPermission();
    if (currentPerm === 'default') {
      currentPerm = await requestBrowserNotificationPermission();
      setNotifPermission(currentPerm);
    }
    if (onSendTestBrowserNotification) {
      const res = await onSendTestBrowserNotification(draft, dailyPreview);
      setNotifStatusMsg(res.message);
    }
  };

  const handleToggleOsPush = async (checked: boolean) => {
    setDraft((prev) => ({ ...prev, osPushNotificationsEnabled: checked }));
    if (checked && isAndroidLocalNotificationsAvailable()) {
      // Explicit user action: allowed to (re-)ask Android POST_NOTIFICATIONS.
      const androidPerm = await ensureAndroidNotificationPermission({
        request: true,
        force: true,
      });
      if (androidPerm === 'granted') {
        setExceededPushStatusMsg(
          isEn
            ? 'Android notification permission granted. New posts/messages/approvals discovered while the app runs or resumes will notify you (push to a closed app needs Firebase setup).'
            : 'تم منح إذن إشعارات أندرويد. ستصلك إشعارات بالمنشورات/الرسائل/الموافقات الجديدة التي يكتشفها التطبيق أثناء التشغيل أو الاستئناف (الإشعار والتطبيق مغلق تماماً يحتاج إعداد Firebase).'
        );
      } else if (androidPerm === 'denied') {
        setExceededPushStatusMsg(
          isEn
            ? 'Android notifications are blocked — enable them in Android Settings → Apps → نظام المتابعة → Notifications.'
            : 'إشعارات أندرويد محظورة — فعّلها من إعدادات أندرويد ← التطبيقات ← نظام المتابعة ← الإشعارات.'
        );
      }
    }
    if (checked && notifPermission === 'default') {
      const res = await requestBrowserNotificationPermission();
      setNotifPermission(res);
      if (res === 'granted') {
        setExceededPushStatusMsg(isEn ? 'OS push notification permission granted.' : 'تم منح إذن إشعارات نظام التشغيل (Push) بنجاح.');
      }
    }
  };

  const handleTestExceededPush = async () => {
    let currentPerm = getBrowserNotificationPermission();
    if (currentPerm === 'default') {
      currentPerm = await requestBrowserNotificationPermission();
      setNotifPermission(currentPerm);
    }
    if (onSendTestExceededPushNotification) {
      const res = await onSendTestExceededPushNotification(draft);
      setExceededPushStatusMsg(res.message);
    }
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const savedBg = saveDesktopBackgroundSettings(bgDraft);
    onSaveDesktopBgSettings?.(savedBg);
    const savedAndroidBg = saveAndroidBackgroundSettings(androidBgDraft);
    onSaveAndroidBgSettings?.(savedAndroidBg);
    onSave(draft);
    onClose();
  };

  const backupEnabled = draft.autoBackupEnabled ?? true;
  const dailyNotifEnabled = draft.browserDailyNotificationEnabled ?? false;
  const dailyNotifTime = draft.browserDailyNotificationTime || '17:00';
  const osPushEnabled = draft.osPushNotificationsEnabled ?? false;

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="onedrive-modal-title"
      dir={isRtl ? 'rtl' : 'ltr'}
      className="fixed inset-0 z-[80] flex items-center justify-center bg-slate-900/55 p-4"
    >
      <form
        onSubmit={handleSubmit}
        className="w-full max-w-2xl max-h-[90vh] flex flex-col rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 shadow-xl overflow-hidden"
      >
        <div className="shrink-0 flex items-center justify-between px-5 py-3.5 border-b border-slate-200 dark:border-slate-800">
          <h2
            id="onedrive-modal-title"
            className="text-base font-bold text-slate-900 dark:text-slate-100"
          >
            {isEn ? 'Alerts & Auto Backup Settings' : 'إعدادات التنبيهات والنسخ الاحتياطي التلقائي'}
          </h2>
          <button
            type="button"
            aria-label={isEn ? 'Close settings modal' : 'إغلاق نافذة الإعدادات'}
            onClick={onClose}
            className="p-1.5 rounded-lg text-slate-500 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="flex-1 overflow-y-auto p-4 sm:p-5 space-y-4">
          <div className="rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50/60 dark:bg-slate-800/50 p-4 space-y-2">
            <div className="flex items-center gap-2 text-xs font-bold text-slate-900 dark:text-slate-100">
              <FileSpreadsheet className="w-4 h-4 text-[#1E3A5F] dark:text-sky-400" aria-hidden="true" />
              {isEn ? 'Excel Export Filename' : 'تسمية ملف التصدير (Excel)'}
            </div>
            <div>
              <label
                htmlFor="excel-filename"
                className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1"
              >
                {isEn ? 'Default Excel filename for download or sharing' : 'اسم ملف الإكسيل الافتراضي عند التنزيل أو المشاركة'}
              </label>
              <input
                id="excel-filename"
                value={draft.excelFilename}
                onChange={(e) =>
                  setDraft({ ...draft, excelFilename: e.target.value })
                }
                className="w-full rounded-lg border border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-900 px-3 py-2 text-xs text-slate-900 dark:text-slate-100"
              />
            </div>
          </div>

          <div
            data-testid="auto-backup-settings-section"
            className="rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50/60 dark:bg-slate-800/50 p-4 space-y-3"
          >
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2 text-xs font-bold text-slate-900 dark:text-slate-100">
                <Database className="w-4 h-4 text-[#1E3A5F] dark:text-sky-400" aria-hidden="true" />
                {isEn ? 'Automatic SQLite Database Backup (Daily on Startup)' : 'النسخ الاحتياطي التلقائي لقاعدة بيانات SQLite (يومياً عند الفتح)'}
              </div>
              <label className="inline-flex items-center gap-2 text-xs font-medium text-slate-700 dark:text-slate-300 cursor-pointer">
                <input
                  type="checkbox"
                  data-testid="auto-backup-enabled-checkbox"
                  checked={backupEnabled}
                  onChange={(e) =>
                    setDraft({ ...draft, autoBackupEnabled: e.target.checked })
                  }
                  className="w-4 h-4 rounded border-slate-300 dark:border-slate-600 text-[#1E3A5F]"
                />
                {isEn ? 'Enable daily auto backup' : 'تفعيل النسخ الاحتياطي اليومي التلقائي'}
              </label>
            </div>

            <div className="rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 p-2.5">
              <div className="flex items-center gap-1.5 text-xs font-bold text-slate-900 dark:text-slate-100">
                <HardDrive className="w-3.5 h-3.5 text-[#1E3A5F] dark:text-sky-400" aria-hidden="true" />
                {isEn ? 'Local device storage + browser persistence' : 'حفظ محلي على الجهاز + الذاكرة المحلية للمتصفح'}
              </div>
              <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">
                {isEn ? 'Saves a daily snapshot to the local folder with 14-day rotation' : 'حفظ نسخة يومية تلقائياً في المجلد المحلي مع تدوير آخر 14 نسخة'}
              </p>
            </div>

            <div>
              <label
                htmlFor="auto-backup-local-dir"
                className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1"
              >
                {isEn ? 'Local backup directory' : 'مجلد حفظ النسخ الاحتياطية المحلي'}
              </label>
              <input
                id="auto-backup-local-dir"
                dir="ltr"
                disabled={!backupEnabled}
                value={draft.autoBackupLocalDir || ''}
                onChange={(e) =>
                  setDraft({ ...draft, autoBackupLocalDir: e.target.value })
                }
                placeholder={isEn ? 'backups/ (or C:\\Users\\User\\Documents\\ReportsBackups)' : 'backups/ (أو C:\\Users\\User\\Documents\\BalaghatBackups)'}
                className="w-full font-mono-num text-left rounded-lg border border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-900 px-3 py-2 text-xs text-slate-900 dark:text-slate-100 disabled:opacity-50"
              />
            </div>

            <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-slate-200 dark:border-slate-700">
              <div className="text-[11px] text-slate-600 dark:text-slate-400">
                {isEn ? 'Last daily backup: ' : 'آخر نسخة يومية: '}
                <span className="font-mono-num font-semibold text-slate-800 dark:text-slate-200">
                  {settings.lastAutoBackupDate || (isEn ? 'Not yet' : 'لم يتم بعد')}
                </span>
                {settings.lastAutoBackupStatus ? (
                  <bdi className="inline-block ms-1">{`· ${settings.lastAutoBackupStatus}`}</bdi>
                ) : null}
              </div>
              <div className="flex flex-wrap items-center gap-2">
                {onDownloadSqliteBackup && (
                  <button
                    type="button"
                    data-testid="download-sqlite-backup-btn"
                    onClick={onDownloadSqliteBackup}
                    className="inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 rounded-lg border border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-800 px-3 py-1.5 text-[11px] font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-700"
                  >
                    <Download className="w-3.5 h-3.5" aria-hidden="true" />
                    {isEn ? 'Download SQLite (.sql)' : 'تنزيل نسخة SQLite (.sql)'}
                  </button>
                )}
                {onRunBackupNow && (
                  <button
                    type="button"
                    data-testid="run-auto-backup-now-btn"
                    disabled={backupBusy}
                    onClick={() => void onRunBackupNow(draft)}
                    className="inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 rounded-lg border border-emerald-700 bg-emerald-700 px-3 py-1.5 text-[11px] font-semibold text-white hover:bg-emerald-800 disabled:opacity-60"
                  >
                    <Database className="w-3.5 h-3.5" aria-hidden="true" />
                    {backupBusy
                      ? isEn
                        ? 'Backing up...'
                        : 'جاري النسخ...'
                      : isEn
                      ? 'Backup Now'
                      : 'نسخ احتياطي الآن'}
                  </button>
                )}
              </div>
            </div>

            <div className="pt-2 border-t border-slate-200 dark:border-slate-700 space-y-2" data-testid="auto-backup-restore-section">
              <div className="text-[11px] font-bold text-slate-800 dark:text-slate-200">
                {isEn
                  ? 'Retained daily snapshots (restore merges — nothing is deleted)'
                  : 'النسخ اليومية المحفوظة (الاستعادة دمج فقط — لا يُحذف شيء)'}
              </div>
              {backupSnapshots.length === 0 ? (
                <p className="text-[11px] text-slate-500 dark:text-slate-400">
                  {isEn
                    ? 'No local snapshot yet. One is saved automatically each day the app is opened (last 14 kept; on Android also the last 7 in app storage).'
                    : 'لا توجد نسخة محلية بعد. تُحفظ نسخة تلقائياً كل يوم يُفتح فيه التطبيق (آخر 14 نسخة، وعلى أندرويد آخر 7 أيضاً في تخزين التطبيق).'}
                </p>
              ) : (
                <ul className="space-y-1.5">
                  {backupSnapshots.map((snap) => (
                    <li
                      key={snap.backupDate}
                      className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-2.5 py-1.5"
                    >
                      <span className="text-[11px] text-slate-700 dark:text-slate-300">
                        <span className="font-mono-num font-semibold">{snap.backupDate}</span>
                        {' · '}
                        {isEn ? `${snap.reportCount} reports` : `${snap.reportCount} بلاغ`}
                      </span>
                      <span className="flex items-center gap-1.5">
                        <button
                          type="button"
                          data-testid={`download-auto-backup-${snap.backupDate}`}
                          className="inline-flex items-center gap-1 rounded-lg border border-slate-300 dark:border-slate-600 px-2 py-1 text-[11px] font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-700"
                          onClick={() => {
                            void getAutoBackupSnapshot(snap.backupDate).then((full) => {
                              if (!full) return;
                              triggerBlobDownload(
                                new Blob([full.jsonPayload], { type: 'application/json' }),
                                buildAndroidBackupFilename(snap.backupDate)
                              );
                            });
                          }}
                        >
                          <Download className="w-3.5 h-3.5" aria-hidden="true" />
                          {isEn ? 'Download' : 'تنزيل'}
                        </button>
                        {onRestoreAutoBackup && (
                          <button
                            type="button"
                            data-testid={`restore-auto-backup-${snap.backupDate}`}
                            disabled={backupRestoringDate === snap.backupDate}
                            className="inline-flex items-center gap-1 rounded-lg border border-[#1E3A5F] bg-[#1E3A5F] px-2 py-1 text-[11px] font-semibold text-white hover:bg-[#16304d] disabled:opacity-60"
                            onClick={() => {
                              setBackupRestoringDate(snap.backupDate);
                              void onRestoreAutoBackup(snap.backupDate)
                                .then((res) => setBackupRestoreMsg(res.message))
                                .catch(() =>
                                  setBackupRestoreMsg(
                                    isEn ? 'Restore failed.' : 'تعذرت الاستعادة.'
                                  )
                                )
                                .finally(() => setBackupRestoringDate(''));
                            }}
                          >
                            <RefreshCw className="w-3.5 h-3.5" aria-hidden="true" />
                            {backupRestoringDate === snap.backupDate
                              ? isEn
                                ? 'Restoring...'
                                : 'جاري الاستعادة...'
                              : isEn
                                ? 'Restore (merge)'
                                : 'استعادة (دمج)'}
                          </button>
                        )}
                      </span>
                    </li>
                  ))}
                </ul>
              )}
              {backupRestoreMsg && (
                <p className="text-[11px] text-emerald-700 dark:text-emerald-400" role="status">
                  {backupRestoreMsg}
                </p>
              )}
            </div>
          </div>

          <div className="rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50/60 dark:bg-slate-800/50 p-4 space-y-3">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2 text-xs font-bold text-slate-900 dark:text-slate-100">
                <HardDrive className="w-4 h-4 text-[#1E3A5F] dark:text-sky-400" aria-hidden="true" />
                {isEn ? 'Test Google Drive Sync' : 'فحص واختبار مزامنة Google Drive'}
              </div>
              <button
                type="button"
                data-testid="test-drive-sync-btn"
                disabled={driveTestBusy || !resolveEffectiveDriveWebhookUrl(draft.googleDriveWebhookUrl)}
                onClick={async () => {
                  setDriveTestBusy(true);
                  const activeUrl = resolveEffectiveDriveWebhookUrl(draft.googleDriveWebhookUrl);
                  try {
                    const res = await testDriveSyncConnection({
                      username: operatorProfile?.name || (isEn ? 'General_User' : 'مستخدم_عام'),
                      userPhone: operatorProfile?.phone || undefined,
                      googleDriveWebhookUrl: draft.googleDriveWebhookUrl,
                    });
                    setDriveTestResult(res);
                  } catch (err) {
                    setDriveTestResult({
                      ok: false,
                      error: err instanceof Error ? err.message : 'network_error',
                      targetUrl: activeUrl || (isEn ? 'Not set' : 'غير محدد'),
                      httpMethod: 'POST',
                      targetPath: `نظام متابعة البلاغات / ${operatorProfile?.name || 'مستخدم_عام'} / TEST_SYNC.json`,
                      timestamp: new Date().toLocaleString(),
                      filename: 'TEST_SYNC.json',
                    });
                  } finally {
                    setDriveTestBusy(false);
                  }
                }}
                className="inline-flex items-center gap-1.5 rounded-lg bg-[#1E3A5F] px-3 py-1.5 text-[11px] font-semibold text-white hover:bg-[#162D4A] disabled:opacity-50 transition-colors shadow-xs"
              >
                <RefreshCw className={`w-3.5 h-3.5 ${driveTestBusy ? 'animate-spin' : ''}`} />
                {driveTestBusy
                  ? isEn
                    ? 'Sending test...'
                    : 'جاري إرسال الاختبار...'
                  : isEn
                  ? 'Test Drive Sync'
                  : 'اختبار إرسال بيانات لـ Drive'}
              </button>
            </div>

            <div className="rounded-md border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 p-3 space-y-2">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <label
                  htmlFor="google-drive-webhook-url"
                  className="text-[11px] font-semibold text-slate-700 dark:text-slate-300"
                >
                  {isEn
                    ? 'Your Google Apps Script Webhook URL (optional — leave empty to disable auto-push or connect Google Drive directly):'
                    : 'رابط Google Apps Script الخاص بك (اختياري — اتركه فارغاً لتعطيل الإرسال التلقائي أو استخدم حسابك في Google مباشرة):'}
                </label>
                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() =>
                      setDraft((prev) => ({ ...prev, googleDriveWebhookUrl: '' }))
                    }
                    className="rounded border border-slate-300 dark:border-slate-600 px-2 py-0.5 text-[10px] font-semibold text-rose-700 dark:text-rose-300 hover:bg-rose-50 dark:hover:bg-rose-950/40"
                  >
                    {isEn ? 'Clear URL' : 'إيقاف الرابط'}
                  </button>
                </div>
              </div>
              <input
                id="google-drive-webhook-url"
                type="url"
                dir="ltr"
                value={draft.googleDriveWebhookUrl ?? ''}
                onChange={(e) =>
                  setDraft((prev) => ({ ...prev, googleDriveWebhookUrl: e.target.value }))
                }
                placeholder="https://script.google.com/macros/s/.../exec"
                className="w-full font-mono-num text-left rounded-md border border-slate-300 dark:border-slate-600 bg-slate-50 dark:bg-slate-800 px-2.5 py-1.5 text-[11px] text-slate-800 dark:text-slate-200 focus:outline-none focus:ring-1 focus:ring-[#1E3A5F]"
              />
              <div className="flex flex-wrap items-center justify-between gap-2 text-[10px] text-slate-500 dark:text-slate-400">
                <span>
                  {isEn
                    ? 'Each user can provide a custom Apps Script URL or connect their Google account in Cloud Integrations.'
                    : 'كل مستخدم يمكنه إدخال رابط Apps Script الخاص به أو ربط حساب Google الشخصي مباشرة من التكامل السحابي.'}
                </span>
                {onOpenComposio && (
                  <button
                    type="button"
                    onClick={onOpenComposio}
                    className="font-bold text-[#1E3A5F] dark:text-sky-400 hover:underline"
                  >
                    {isEn ? 'Connect Personal Google Drive →' : 'ربط حساب Google Drive الشخصي ←'}
                  </button>
                )}
              </div>
            </div>

            <p className="text-[11px] text-slate-600 dark:text-slate-400">
              {isEn ? 'Sends an immediate test record tagged ' : 'يقوم بإرسال سجل تجريبي فوري يحمل الوسم '}
              <code className="font-mono bg-black/5 dark:bg-white/5 px-1 py-0.5 rounded">TEST_SYNC</code>
              {isEn ? ' to verify folder delivery in Google Drive.' : ' والوقت الحالي للتحقق من وصول البيانات بالبنية المتوقعة لمجلد نظام المتابعة.'}
            </p>
            {driveTestResult && (
              <div
                data-testid="drive-test-result-box"
                className={`rounded-md p-3 text-[11px] border space-y-2 ${
                  driveTestResult.ok
                    ? 'border-emerald-200 dark:border-emerald-800 bg-emerald-50 dark:bg-emerald-950/30 text-emerald-900 dark:text-emerald-200'
                    : 'border-rose-200 dark:border-rose-800 bg-rose-50 dark:bg-rose-950/30 text-rose-900 dark:text-rose-200'
                }`}
              >
                <div className="font-bold flex items-center justify-between">
                  <span>
                    {driveTestResult.ok
                      ? isEn
                        ? '✅ Test payload delivered successfully'
                        : '✅ نجح إرسال سجل الاختبار بنجاح'
                      : isEn
                      ? '❌ Test payload delivery failed'
                      : '❌ فشل إرسال سجل الاختبار'}
                  </span>
                  <span className="font-mono-num text-[10px] opacity-80">{driveTestResult.timestamp}</span>
                </div>
                {driveTestResult.statusCode && (
                  <div className="font-mono-num">
                    {isEn ? 'Status Code: ' : 'كود الاستجابة: '}
                    <strong>HTTP {driveTestResult.statusCode}</strong>
                    {driveTestResult.error && ` (${driveTestResult.error})`}
                  </div>
                )}
                {!driveTestResult.ok && driveTestResult.error && (
                  <div className="text-rose-700 dark:text-rose-300">
                    {isEn ? 'Error: ' : 'خطأ: '}
                    {driveTestResult.error}
                  </div>
                )}
                <div className="bg-black/5 dark:bg-white/5 rounded p-2 space-y-1 font-mono-num text-[10px] break-all">
                  <div>Target URL: <strong className="text-slate-900 dark:text-white">{driveTestResult.targetUrl}</strong></div>
                  <div>Method: <strong>{driveTestResult.httpMethod}</strong></div>
                  <div>Target Path: <strong className="text-slate-900 dark:text-white">{driveTestResult.targetPath}</strong></div>
                  <div>Filename: <strong>{driveTestResult.filename}</strong></div>
                </div>
              </div>
            )}
          </div>

          {onOpenAppLockSettings && (
            <div
              data-testid="settings-data-protection-card"
              className="rounded-lg border border-emerald-200 dark:border-emerald-800/80 bg-emerald-50/50 dark:bg-emerald-950/25 p-4 flex flex-wrap items-center justify-between gap-3"
            >
              <div className="space-y-1">
                <div className="flex items-center gap-2 text-xs font-bold text-slate-900 dark:text-slate-100">
                  <ShieldCheck className="w-4 h-4 text-emerald-700 dark:text-emerald-400" aria-hidden="true" />
                  <span>{isEn ? 'Data Protection & App Lock (AES-256-GCM)' : 'حماية وقفل بيانات البرنامج (AES-256-GCM)'}</span>
                  <span
                    className={`rounded-full px-2 py-0.5 text-[10px] font-bold ${
                      isAppLockEnabled
                        ? 'bg-emerald-100 text-emerald-800 dark:bg-emerald-900/60 dark:text-emerald-200'
                        : 'bg-slate-200 text-slate-700 dark:bg-slate-700 dark:text-slate-300'
                    }`}
                  >
                    {isAppLockEnabled ? (isEn ? 'Enabled' : 'مفعّل') : (isEn ? 'Disabled' : 'غير مفعّل')}
                  </span>
                </div>
                <p className="text-[11px] text-slate-600 dark:text-slate-300">
                  {isEn ? 'Set a passcode to encrypt locally stored reports and prevent unauthorized access.' : 'قم بتعيين رمز حماية لتشفير البلاغات المخزنة محلياً ومنع الاطلاع على بياناتك.'}
                </p>
              </div>
              <button
                type="button"
                data-testid="settings-open-data-lock-btn"
                onClick={() => {
                  onClose();
                  onOpenAppLockSettings();
                }}
                className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-700 px-3.5 py-2 text-xs font-semibold text-white hover:bg-emerald-800 shrink-0"
              >
                <Lock className="w-3.5 h-3.5" aria-hidden="true" />
                <span>{isAppLockEnabled ? (isEn ? 'Manage Passcode' : 'إدارة رمز الحماية') : (isEn ? 'Enable Data Lock' : 'تفعيل قفل البيانات')}</span>
              </button>
            </div>
          )}

          {onOpenComposio && (
            <div
              data-testid="settings-composio-card"
              className="rounded-lg border border-sky-200 dark:border-sky-800/80 bg-sky-50/60 dark:bg-sky-950/25 p-4 flex flex-wrap items-center justify-between gap-3"
            >
              <div className="space-y-1">
                <div className="flex items-center gap-2 text-xs font-bold text-slate-900 dark:text-slate-100">
                  <PlugZap className="w-4 h-4 text-[#1E3A5F] dark:text-sky-400" aria-hidden="true" />
                  <span>{isEn ? 'Cloud Integrations via Composio (Gmail / Sheets / Drive / Slack / GitHub)' : 'التكاملات السحابية عبر Composio (Gmail / Sheets / Drive / Slack / GitHub)'}</span>
                </div>
                <p className="text-[11px] text-slate-600 dark:text-slate-300">
                  {isEn ? 'Connect external accounts via OAuth and dispatch field report summaries directly.' : 'اربط حساباتك الخارجية عبر OAuth وأرسل ملخصات البلاغات الميدانية مباشرة من داخل التطبيق.'}
                </p>
              </div>
              <button
                type="button"
                data-testid="settings-open-composio-btn"
                onClick={onOpenComposio}
                className="inline-flex items-center gap-1.5 rounded-lg bg-[#1E3A5F] px-3.5 py-2 text-xs font-semibold text-white hover:bg-[#162D4A] shrink-0"
              >
                <PlugZap className="w-3.5 h-3.5" aria-hidden="true" />
                <span>{isEn ? 'Manage Composio Integrations' : 'إدارة تكاملات Composio'}</span>
              </button>
            </div>
          )}

          <div className="rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50/60 dark:bg-slate-800/50 p-4 space-y-3">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2 text-xs font-bold text-slate-900 dark:text-slate-100">
                <Bell className="w-4 h-4 text-[#1E3A5F] dark:text-sky-400" aria-hidden="true" />
                {isEn ? 'Assignment Time & Delay Alerts' : 'إعدادات تنبيهات وقت وتأخير الإسناد'}
              </div>
              <label className="inline-flex items-center gap-2 text-xs font-medium text-slate-700 dark:text-slate-300 cursor-pointer">
                <input
                  type="checkbox"
                  checked={draft.alertsEnabled}
                  onChange={(e) =>
                    setDraft({ ...draft, alertsEnabled: e.target.checked })
                  }
                  className="w-4 h-4 rounded border-slate-300 dark:border-slate-600 text-[#1E3A5F]"
                />
                {isEn ? 'Enable alerts' : 'تفعيل التنبيهات'}
              </label>
            </div>

            <div className="pt-2 border-t border-slate-200 dark:border-slate-700">
              <label className="flex items-center gap-2.5 text-xs font-medium text-slate-800 dark:text-slate-200 cursor-pointer">
                <input
                  type="checkbox"
                  checked={draft.dailyReminderEnabled ?? false}
                  onChange={(e) =>
                    setDraft({ ...draft, dailyReminderEnabled: e.target.checked })
                  }
                  className="w-4 h-4 rounded border-slate-300 dark:border-slate-600 text-[#1E3A5F]"
                />
                {isEn
                  ? 'Enable daily startup reminder when previous-day reports miss issue or delay details'
                  : 'تفعيل التذكير اليومي (التنبيه عند فتح البرنامج إذا وجدت بلاغات في اليوم السابق لم يتم إدخال مشكلة البلاغ أو مشكلة الإسناد لها)'}
              </label>
            </div>

            <div className="grid grid-cols-1 gap-3">
              <div>
                <label
                  htmlFor="max-delay-threshold"
                  className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1"
                >
                  {isEn
                    ? 'Mandatory Assignment Delay Alert Threshold (minutes — default 15)'
                    : 'مدة التنبيه الإلزامية عند تأخير الإسناد (بالدقائق — الافتراضي 15 دقيقة)'}
                </label>
                <input
                  id="max-delay-threshold"
                  type="number"
                  min={1}
                  max={1440}
                  disabled={!draft.alertsEnabled}
                  value={draft.maxDelayMinutesThreshold}
                  onChange={(e) =>
                    setDraft({
                      ...draft,
                      maxDelayMinutesThreshold: Math.max(
                        1,
                        Number(e.target.value) || 1
                      ),
                    })
                  }
                  className="w-full max-w-xs font-mono-num rounded-lg border border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-900 px-3 py-2 text-xs text-slate-900 dark:text-slate-100 disabled:opacity-50"
                />
                <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-1">
                  {isEn
                    ? `Alert triggers only when exceeding ${draft.maxDelayMinutesThreshold || 15} minutes and requires a delay reason. Delays at or below ${draft.maxDelayMinutesThreshold || 15}m do not trigger alerts.`
                    : `يظهر التنبيه فقط عند تجاوز المدة المحددة أعلاه (أكثر من ${draft.maxDelayMinutesThreshold || 15} دقيقة) ويطلب كتابة إفادة التأخير. لا تظهر أي تنبيهات عند 14 أو ${draft.maxDelayMinutesThreshold || 15} دقيقة فأقل.`}
                </p>
              </div>
            </div>

            <div
              data-testid="os-push-settings-section"
              className="pt-3 border-t border-slate-200 dark:border-slate-700 space-y-2.5"
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <label className="inline-flex items-center gap-2 text-xs font-bold text-slate-900 dark:text-slate-100 cursor-pointer">
                  <input
                    type="checkbox"
                    data-testid="os-push-enabled-checkbox"
                    checked={osPushEnabled}
                    onChange={(e) => void handleToggleOsPush(e.target.checked)}
                    className="w-4 h-4 rounded border-slate-300 dark:border-slate-600 text-[#1E3A5F]"
                  />
                  {isEn
                    ? `Send OS Push Notification when any report exceeds ${draft.maxDelayMinutesThreshold || 15} minutes`
                    : `إرسال إشعار على مستوى نظام التشغيل (Push Notification) فور تجاوز أي بلاغ سقف ${draft.maxDelayMinutesThreshold || 15} دقيقة`}
                </label>
                <span className="text-[11px] font-semibold text-slate-600 dark:text-slate-300">
                  {isEn ? 'Status: ' : 'الحالة: '}
                  <strong
                    className={
                      notifPermission === 'granted'
                        ? 'text-emerald-700 dark:text-emerald-400'
                        : notifPermission === 'denied'
                        ? 'text-red-700 dark:text-red-400'
                        : 'text-amber-700 dark:text-amber-400'
                    }
                  >
                    {notifPermission === 'granted'
                      ? isEn ? 'Enabled on OS' : 'مفعّل على النظام'
                      : notifPermission === 'denied'
                      ? isEn ? 'Blocked' : 'محظور'
                      : notifPermission === 'unsupported'
                      ? isEn ? 'Unsupported' : 'غير مدعوم'
                      : isEn ? 'Awaiting permission' : 'بانتظار الإذن'}
                  </strong>
                </span>
              </div>

              <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-red-200/80 dark:border-red-900/50 bg-red-50/60 dark:bg-red-950/20 px-3 py-2 text-[11px]">
                <span className="text-slate-700 dark:text-slate-200">
                  {latestExceededReport
                    ? isEn
                      ? `Latest overdue report: Work Order ${latestExceededReport.workOrder} (${latestExceededReport.assignmentDelayMinutes} min)`
                      : `أحدث بلاغ متجاوز: أمر عمل ${latestExceededReport.workOrder} (${latestExceededReport.assignmentDelayMinutes} دقيقة)`
                    : isEn
                    ? 'Clicking the notification opens the Tracking tab and loads the report directly for review.'
                    : 'الضغط على الإشعار يفتح تبويب المتابعة ويحمّل البلاغ مباشرة للتعديل والمراجعة.'}
                </span>
                <div className="flex flex-wrap items-center gap-2">
                  {latestExceededReport && onOpenReportDirectly && (
                    <button
                      type="button"
                      data-testid="open-latest-exceeded-direct-btn"
                      onClick={() => {
                        onOpenReportDirectly(
                          latestExceededReport.id,
                          latestExceededReport.workOrder,
                          latestExceededReport.monthYear
                        );
                        onClose();
                      }}
                      className="rounded-md border border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-800 px-2.5 py-1 font-semibold text-slate-800 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-700"
                    >
                      {isEn ? 'Open Report Directly' : 'فتح البلاغ مباشرة'}
                    </button>
                  )}
                  {onSendTestExceededPushNotification && (
                    <button
                      type="button"
                      data-testid="test-exceeded-push-btn"
                      disabled={!osPushEnabled}
                      onClick={() => void handleTestExceededPush()}
                      className="inline-flex items-center gap-1 rounded-md bg-red-700 px-2.5 py-1 font-semibold text-white hover:bg-red-800 disabled:opacity-50"
                    >
                      <BellRing className="w-3.5 h-3.5" aria-hidden="true" />
                      {isEn
                        ? `Test > ${draft.maxDelayMinutesThreshold || 15}m Push`
                        : `اختبار إشعار تجاوز ${draft.maxDelayMinutesThreshold || 15} د`}
                    </button>
                  )}
                </div>
              </div>

              {exceededPushStatusMsg && (
                <p
                  data-testid="exceeded-push-status-msg"
                  className="text-[11px] font-semibold text-emerald-800 dark:text-emerald-300"
                >
                  {exceededPushStatusMsg}
                </p>
              )}
            </div>

            <div
              data-testid="custom-alerts-settings-section"
              className="pt-3 border-t border-slate-200 dark:border-slate-700 space-y-3"
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2 text-xs font-bold text-slate-900 dark:text-slate-100">
                  <Volume2 className="w-4 h-4 text-[#1E3A5F] dark:text-sky-400" aria-hidden="true" />
                  {isEn ? 'Custom Alerts by Report Type & Priority' : 'تنبيهات مخصصة حسب نوع البلاغ ومستوى الأولوية'}
                </div>
                <span className="text-[10px] text-slate-500 dark:text-slate-400">
                  {isEn
                    ? 'Urgent (High) alerts highlight in red inside Notifications'
                    : 'البلاغات العاجلة (عالية الأولوية) تظهر بلون أحمر بارز في التنبيهات'}
                </span>
              </div>

              <div className="rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 p-3 space-y-2.5">
                <div className="grid grid-cols-1 sm:grid-cols-12 gap-2 items-end">
                  <div className="sm:col-span-5">
                    <label
                      htmlFor="custom-alert-report-type"
                      className="block text-[11px] font-semibold text-slate-700 dark:text-slate-300 mb-1"
                    >
                      {isEn ? 'Report Type' : 'نوع البلاغ'}
                    </label>
                    <input
                      id="custom-alert-report-type"
                      data-testid="custom-alert-type-input"
                      type="text"
                      value={newRuleType}
                      onChange={(e) => setNewRuleType(e.target.value)}
                      placeholder={isEn ? 'e.g. كسر في الشبكة / تسرب عداد' : 'مثال: كسر في الشبكة أو تسرب عداد'}
                      className="w-full rounded-md border border-slate-300 dark:border-slate-600 bg-slate-50 dark:bg-slate-800 px-2.5 py-1.5 text-xs text-slate-900 dark:text-slate-100"
                    />
                  </div>
                  <div className="sm:col-span-3">
                    <label
                      htmlFor="custom-alert-priority-select"
                      className="block text-[11px] font-semibold text-slate-700 dark:text-slate-300 mb-1"
                    >
                      {isEn ? 'Priority' : 'مستوى الأولوية'}
                    </label>
                    <select
                      id="custom-alert-priority-select"
                      data-testid="custom-alert-priority-select"
                      value={newRulePriority}
                      onChange={(e) => {
                        const val = e.target.value as AlertPriorityLevel;
                        setNewRulePriority(val);
                        setNewRuleSound(val === 'high' ? 'urgent_bell' : val === 'low' ? 'soft_ping' : 'subtle_chime');
                      }}
                      className="w-full rounded-md border border-slate-300 dark:border-slate-600 bg-slate-50 dark:bg-slate-800 px-2 py-1.5 text-xs text-slate-900 dark:text-slate-100"
                    >
                      <option value="high">{isEn ? 'High (Urgent Red)' : 'عالية (عاجل - أحمر)'}</option>
                      <option value="medium">{isEn ? 'Medium' : 'متوسطة'}</option>
                      <option value="low">{isEn ? 'Low' : 'منخفضة'}</option>
                    </select>
                  </div>
                  <div className="sm:col-span-3">
                    <label
                      htmlFor="custom-alert-sound-select"
                      className="block text-[11px] font-semibold text-slate-700 dark:text-slate-300 mb-1"
                    >
                      {isEn ? 'Alert Tone' : 'نغمة التنبيه'}
                    </label>
                    <div className="flex items-center gap-1">
                      <select
                        id="custom-alert-sound-select"
                        data-testid="custom-alert-sound-select"
                        value={newRuleSound}
                        onChange={(e) => setNewRuleSound(e.target.value as CustomAlertSoundType)}
                        className="w-full rounded-md border border-slate-300 dark:border-slate-600 bg-slate-50 dark:bg-slate-800 px-2 py-1.5 text-xs text-slate-900 dark:text-slate-100"
                      >
                        <option value="critical_siren">{isEn ? 'Critical Siren (Emergency)' : 'سارينة طوارئ حرجة'}</option>
                        <option value="critical_triple_pulse">{isEn ? 'Critical Triple Pulse' : 'نبض ثلاثي حرج'}</option>
                        <option value="urgent_bell">{isEn ? 'Urgent Bell' : 'جرس عاجل'}</option>
                        <option value="subtle_chime">{isEn ? 'Subtle Chime' : 'رنة متوسطة'}</option>
                        <option value="soft_ping">{isEn ? 'Soft Ping' : 'نغمة هادئة'}</option>
                      </select>
                      <button
                        type="button"
                        title={isEn ? 'Preview sound' : 'تجربة الصوت'}
                        aria-label={isEn ? 'Preview selected alert sound' : 'تجربة نغمة التنبيه المختارة'}
                        onClick={() =>
                          playToneDescriptor(newRuleSound, {
                            enabled: true,
                            volume: draft.alertAudioVolume ?? DEFAULT_ALERT_AUDIO_VOLUME,
                            tier:
                              newRuleSound === 'critical_siren' ||
                              newRuleSound === 'critical_triple_pulse'
                                ? 'critical_breach'
                                : 'exceeded',
                          })
                        }
                        className="p-1.5 rounded-md border border-slate-300 dark:border-slate-600 bg-slate-50 dark:bg-slate-800 text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-700 shrink-0"
                      >
                        <Play className="w-3.5 h-3.5" aria-hidden="true" />
                      </button>
                    </div>
                  </div>
                  <div className="sm:col-span-1 flex justify-end">
                    <button
                      type="button"
                      data-testid="add-custom-alert-rule-btn"
                      disabled={!newRuleType.trim()}
                      onClick={() => {
                        const trimmed = newRuleType.trim();
                        if (!trimmed) return;
                        const currentRules = draft.customTypeAlerts ?? DEFAULT_CUSTOM_TYPE_ALERTS;
                        const nextRule: CustomTypeAlertRule = {
                          id: `rule_${Date.now()}`,
                          reportType: trimmed,
                          priority: newRulePriority,
                          soundEnabled: true,
                          visualAlert: true,
                          soundType: newRuleSound,
                        };
                        setDraft((prev) => ({
                          ...prev,
                          customTypeAlerts: [
                            ...currentRules.filter(
                              (r) => r.reportType.trim().toLowerCase() !== trimmed.toLowerCase()
                            ),
                            nextRule,
                          ],
                        }));
                        setNewRuleType('');
                      }}
                      className="w-full sm:w-auto inline-flex items-center justify-center gap-1 rounded-md bg-[#1E3A5F] px-3 py-1.5 text-xs font-semibold text-white hover:bg-[#162D4A] disabled:opacity-45"
                    >
                      <Plus className="w-3.5 h-3.5" aria-hidden="true" />
                      <span className="sm:hidden">{isEn ? 'Add Rule' : 'إضافة قاعدة'}</span>
                    </button>
                  </div>
                </div>

                <div className="space-y-1.5 max-h-52 overflow-y-auto pt-1">
                  {(draft.customTypeAlerts ?? DEFAULT_CUSTOM_TYPE_ALERTS).map((rule) => (
                    <div
                      key={rule.id}
                      data-testid={`custom-alert-rule-${rule.id}`}
                      className={`flex flex-wrap items-center justify-between gap-2 rounded-md border px-2.5 py-2 text-xs ${
                        rule.priority === 'high'
                          ? 'border-red-200 dark:border-red-900/70 bg-red-50/70 dark:bg-red-950/25'
                          : rule.priority === 'medium'
                          ? 'border-amber-200 dark:border-amber-900/60 bg-amber-50/60 dark:bg-amber-950/20'
                          : 'border-sky-200 dark:border-sky-900/60 bg-sky-50/60 dark:bg-sky-950/20'
                      }`}
                    >
                      <div className="flex items-center gap-2 min-w-0">
                        <span
                          className={`inline-block w-2 h-2 rounded-full shrink-0 ${
                            rule.priority === 'high'
                              ? 'bg-red-600'
                              : rule.priority === 'medium'
                              ? 'bg-amber-500'
                              : 'bg-sky-500'
                          }`}
                        />
                        <span className="font-bold text-slate-900 dark:text-slate-100 truncate">
                          {rule.reportType}
                        </span>
                      </div>

                      <div className="flex flex-wrap items-center gap-1.5">
                        <select
                          aria-label={isEn ? `Priority for ${rule.reportType}` : `أولوية ${rule.reportType}`}
                          value={rule.priority}
                          onChange={(e) => {
                            const nextPriority = e.target.value as AlertPriorityLevel;
                            setDraft((prev) => ({
                              ...prev,
                              customTypeAlerts: (prev.customTypeAlerts ?? DEFAULT_CUSTOM_TYPE_ALERTS).map((r) =>
                                r.id === rule.id
                                  ? {
                                      ...r,
                                      priority: nextPriority,
                                      soundType:
                                        nextPriority === 'high'
                                          ? 'urgent_bell'
                                          : nextPriority === 'low'
                                          ? 'soft_ping'
                                          : 'subtle_chime',
                                    }
                                  : r
                              ),
                            }));
                          }}
                          className="rounded border border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-900 px-1.5 py-1 text-[11px] font-semibold text-slate-800 dark:text-slate-200"
                        >
                          <option value="high">{isEn ? 'High' : 'عالية'}</option>
                          <option value="medium">{isEn ? 'Medium' : 'متوسطة'}</option>
                          <option value="low">{isEn ? 'Low' : 'منخفضة'}</option>
                        </select>

                        <button
                          type="button"
                          title={isEn ? 'Preview alert tone' : 'تجربة النغمة'}
                          aria-label={isEn ? `Preview sound for ${rule.reportType}` : `تجربة نغمة ${rule.reportType}`}
                          onClick={() => playCustomAlertSound(rule.soundType, true)}
                          className="p-1 rounded border border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800"
                        >
                          <Play className="w-3 h-3" aria-hidden="true" />
                        </button>

                        <button
                          type="button"
                          title={rule.soundEnabled ? (isEn ? 'Sound On' : 'الصوت مفعّل') : (isEn ? 'Sound Off' : 'الصوت مكتوم')}
                          aria-label={isEn ? `Toggle sound for ${rule.reportType}` : `تبديل الصوت لـ ${rule.reportType}`}
                          onClick={() => {
                            setDraft((prev) => ({
                              ...prev,
                              customTypeAlerts: (prev.customTypeAlerts ?? DEFAULT_CUSTOM_TYPE_ALERTS).map((r) =>
                                r.id === rule.id ? { ...r, soundEnabled: !r.soundEnabled } : r
                              ),
                            }));
                          }}
                          className={`p-1 rounded border ${
                            rule.soundEnabled
                              ? 'border-emerald-300 bg-emerald-50 text-emerald-700 dark:border-emerald-800 dark:bg-emerald-950/50 dark:text-emerald-300'
                              : 'border-slate-300 bg-white text-slate-400 dark:border-slate-600 dark:bg-slate-900'
                          }`}
                        >
                          {rule.soundEnabled ? <Volume2 className="w-3 h-3" /> : <VolumeX className="w-3 h-3" />}
                        </button>

                        <button
                          type="button"
                          title={rule.visualAlert ? (isEn ? 'Visual Alert On' : 'التنبيه البصري ظاهر') : (isEn ? 'Visual Alert Hidden' : 'التنبيه البصري مخفي')}
                          aria-label={isEn ? `Toggle visual alert for ${rule.reportType}` : `تبديل التنبيه البصري لـ ${rule.reportType}`}
                          onClick={() => {
                            setDraft((prev) => ({
                              ...prev,
                              customTypeAlerts: (prev.customTypeAlerts ?? DEFAULT_CUSTOM_TYPE_ALERTS).map((r) =>
                                r.id === rule.id ? { ...r, visualAlert: !r.visualAlert } : r
                              ),
                            }));
                          }}
                          className={`p-1 rounded border ${
                            rule.visualAlert
                              ? 'border-sky-300 bg-sky-50 text-sky-700 dark:border-sky-800 dark:bg-sky-950/50 dark:text-sky-300'
                              : 'border-slate-300 bg-white text-slate-400 dark:border-slate-600 dark:bg-slate-900'
                          }`}
                        >
                          {rule.visualAlert ? <Eye className="w-3 h-3" /> : <EyeOff className="w-3 h-3" />}
                        </button>

                        <button
                          type="button"
                          title={isEn ? 'Delete rule' : 'حذف القاعدة'}
                          aria-label={isEn ? `Delete rule ${rule.reportType}` : `حذف قاعدة ${rule.reportType}`}
                          onClick={() => {
                            setDraft((prev) => ({
                              ...prev,
                              customTypeAlerts: (prev.customTypeAlerts ?? DEFAULT_CUSTOM_TYPE_ALERTS).filter(
                                (r) => r.id !== rule.id
                              ),
                            }));
                          }}
                          className="p-1 rounded border border-rose-200 dark:border-rose-900/60 bg-white dark:bg-slate-900 text-rose-600 hover:bg-rose-50 dark:hover:bg-rose-950/40"
                        >
                          <Trash2 className="w-3 h-3" aria-hidden="true" />
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              </div>

              <div
                data-testid="critical-audio-alerts-panel"
                className="rounded-lg border border-red-200/90 dark:border-red-900/60 bg-red-50/45 dark:bg-red-950/20 p-3 space-y-2.5"
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2 text-xs font-bold text-red-900 dark:text-red-200">
                    <Volume2 className="w-4 h-4 text-red-600 dark:text-red-400" aria-hidden="true" />
                    <span>
                      {isEn
                        ? 'Distinctive Audio Tones for Critical Delay Breaches'
                        : 'النغمات المميزة لتجاوز حد التأخير في البلاغات الحرجة'}
                    </span>
                  </div>
                  <label className="inline-flex items-center gap-1.5 text-[11px] font-semibold text-slate-700 dark:text-slate-200 cursor-pointer">
                    <input
                      type="checkbox"
                      data-testid="critical-audio-enabled-checkbox"
                      checked={draft.criticalAudioAlertsEnabled ?? true}
                      onChange={(e) =>
                        setDraft((prev) => ({
                          ...prev,
                          criticalAudioAlertsEnabled: e.target.checked,
                        }))
                      }
                      className="w-3.5 h-3.5 rounded border-slate-300 dark:border-slate-600 text-red-600"
                    />
                    {isEn ? 'Distinct critical tone active' : 'تفعيل النغمة الحرجة المميزة'}
                  </label>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-12 gap-2.5 items-end">
                  <div className="sm:col-span-5">
                    <label
                      htmlFor="critical-alert-sound-select"
                      className="block text-[11px] font-semibold text-slate-700 dark:text-slate-300 mb-1"
                    >
                      {isEn ? 'Critical Breach Signature Tone' : 'نغمة البلاغات الحرجة المميزة'}
                    </label>
                    <select
                      id="critical-alert-sound-select"
                      data-testid="critical-alert-sound-select"
                      disabled={draft.criticalAudioAlertsEnabled === false}
                      value={draft.criticalAlertSoundType || 'critical_siren'}
                      onChange={(e) =>
                        setDraft((prev) => ({
                          ...prev,
                          criticalAlertSoundType: e.target.value as CustomAlertSoundType,
                        }))
                      }
                      className="w-full rounded-md border border-red-200 dark:border-red-900/60 bg-white dark:bg-slate-900 px-2.5 py-1.5 text-xs text-slate-900 dark:text-slate-100 disabled:opacity-50"
                    >
                      <option value="critical_siren">
                        {isEn ? 'Critical Emergency Siren (Sweeping)' : 'سارينة طوارئ حرجة (متصاعدة)'}
                      </option>
                      <option value="critical_triple_pulse">
                        {isEn ? 'Critical Triple Pulse Alarm' : 'نبض ثلاثي حرج (إنذار سريع)'}
                      </option>
                      <option value="urgent_bell">
                        {isEn ? 'Urgent Metallic Bell' : 'جرس عاجل حاد'}
                      </option>
                    </select>
                  </div>

                  <div className="sm:col-span-4">
                    <label
                      htmlFor="alert-audio-volume-slider"
                      className="flex items-center justify-between text-[11px] font-semibold text-slate-700 dark:text-slate-300 mb-1"
                    >
                      <span>{isEn ? 'Alert Volume' : 'شدة صوت التنبيه'}</span>
                      <span className="font-mono-num text-red-700 dark:text-red-300">
                        {Math.round((draft.alertAudioVolume ?? DEFAULT_ALERT_AUDIO_VOLUME) * 100)}%
                      </span>
                    </label>
                    <input
                      id="alert-audio-volume-slider"
                      data-testid="alert-audio-volume-slider"
                      type="range"
                      min={20}
                      max={100}
                      step={5}
                      value={Math.round((draft.alertAudioVolume ?? DEFAULT_ALERT_AUDIO_VOLUME) * 100)}
                      onChange={(e) =>
                        setDraft((prev) => ({
                          ...prev,
                          alertAudioVolume: Number(e.target.value) / 100,
                        }))
                      }
                      className="w-full accent-red-600 cursor-pointer"
                    />
                  </div>

                  <div className="sm:col-span-3 flex justify-end">
                    <button
                      type="button"
                      data-testid="test-critical-sound-btn"
                      onClick={() =>
                        playToneDescriptor(draft.criticalAlertSoundType || 'critical_siren', {
                          enabled: true,
                          volume: draft.alertAudioVolume ?? DEFAULT_ALERT_AUDIO_VOLUME,
                          repeatCount: draft.criticalRepeatEnabled !== false ? 2 : 1,
                          tier: 'critical_breach',
                        })
                      }
                      className="w-full inline-flex items-center justify-center gap-1.5 rounded-md bg-red-600 hover:bg-red-700 px-3 py-1.5 text-[11px] font-bold text-white shadow-xs transition-colors"
                    >
                      <Play className="w-3.5 h-3.5" aria-hidden="true" />
                      <span>{isEn ? 'Test Critical Tone' : 'تجربة نغمة الطوارئ'}</span>
                    </button>
                  </div>
                </div>

                <label className="flex items-center gap-2 text-[11px] text-slate-600 dark:text-slate-300 cursor-pointer">
                  <input
                    type="checkbox"
                    data-testid="critical-repeat-checkbox"
                    disabled={draft.criticalAudioAlertsEnabled === false}
                    checked={draft.criticalRepeatEnabled ?? true}
                    onChange={(e) =>
                      setDraft((prev) => ({
                        ...prev,
                        criticalRepeatEnabled: e.target.checked,
                      }))
                    }
                    className="w-3.5 h-3.5 rounded border-slate-300 dark:border-slate-600 text-red-600"
                  />
                  <span>
                    {isEn
                      ? 'Double-repeat tone automatically on severe critical breaches (≥2× threshold or urgent type)'
                      : 'تكرار النغمة مرتين تلقائياً عند البلاغات الحرجة عالية الأولوية أو مضاعفة حد التأخير'}
                  </span>
                </label>
              </div>
            </div>
          </div>

          <div
            data-testid="browser-daily-notification-settings"
            className="rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50/60 dark:bg-slate-800/50 p-4 space-y-3"
          >
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2 text-xs font-bold text-slate-900 dark:text-slate-100">
                <BellRing className="w-4 h-4 text-[#1E3A5F] dark:text-sky-400" aria-hidden="true" />
                {isEn ? 'Daily Browser Summary Notification' : 'إشعار المتصفح اليومي لملخص البلاغات'}
              </div>
              <label className="inline-flex items-center gap-2 text-xs font-medium text-slate-700 dark:text-slate-300 cursor-pointer">
                <input
                  type="checkbox"
                  data-testid="browser-daily-notif-enabled"
                  checked={dailyNotifEnabled}
                  onChange={(e) => void handleToggleDailyNotif(e.target.checked)}
                  className="w-4 h-4 rounded border-slate-300 dark:border-slate-600 text-[#1E3A5F]"
                />
                {isEn ? 'Enable daily browser notification' : 'تفعيل إشعار المتصفح اليومي'}
              </label>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-3 items-end">
              <div>
                <label
                  htmlFor="browser-daily-notif-time"
                  className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1"
                >
                  {isEn ? 'Daily dispatch time (24h)' : 'وقت إرسال الإشعار اليومي (24 ساعة)'}
                </label>
                <input
                  id="browser-daily-notif-time"
                  data-testid="browser-daily-notif-time"
                  type="time"
                  dir="ltr"
                  disabled={!dailyNotifEnabled}
                  value={dailyNotifTime}
                  onChange={(e) =>
                    setDraft({
                      ...draft,
                      browserDailyNotificationTime: e.target.value || '17:00',
                    })
                  }
                  className="w-full font-mono-num rounded-lg border border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-900 px-3 py-2 text-xs text-slate-900 dark:text-slate-100 disabled:opacity-50"
                />
              </div>

              <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2">
                <span className="text-[11px] font-semibold text-slate-600 dark:text-slate-300">
                  {isEn ? 'Browser Permission: ' : 'إذن المتصفح: '}
                  <strong
                    data-testid="browser-notif-permission-badge"
                    className={
                      notifPermission === 'granted'
                        ? 'text-emerald-700 dark:text-emerald-400'
                        : notifPermission === 'denied'
                        ? 'text-red-700 dark:text-red-400'
                        : 'text-amber-700 dark:text-amber-400'
                    }
                  >
                    {notifPermission === 'granted'
                      ? isEn ? 'Allowed' : 'مسموح به'
                      : notifPermission === 'denied'
                      ? isEn ? 'Blocked' : 'محظور'
                      : notifPermission === 'unsupported'
                      ? isEn ? 'Unsupported' : 'غير مدعوم'
                      : isEn ? 'Pending' : 'بانتظار الموافقة'}
                  </strong>
                </span>
                {notifPermission !== 'granted' && notifPermission !== 'unsupported' && (
                  <button
                    type="button"
                    data-testid="request-notif-permission-btn"
                    onClick={() => void handleRequestPermission()}
                    className="rounded-md bg-[#1E3A5F] px-2.5 py-1 text-[11px] font-semibold text-white hover:bg-[#162D4A]"
                  >
                    {isEn ? 'Request Permission' : 'طلب الإذن'}
                  </button>
                )}
              </div>
            </div>

            <div
              data-testid="daily-notif-preview"
              className="rounded-lg border border-sky-200 dark:border-sky-900/60 bg-sky-50/70 dark:bg-sky-950/30 p-3 space-y-2 text-xs"
            >
              <div className="font-bold text-slate-900 dark:text-slate-100">
                {dailyPreview.title}
              </div>
              <div className="flex flex-wrap items-center gap-3 text-slate-700 dark:text-slate-200">
                <span>
                  {isEn ? 'Registered today: ' : 'المسجلة اليوم: '}
                  <strong className="font-mono-num text-[#1E3A5F] dark:text-sky-300">
                    {dailyPreview.stats.todayCount}
                  </strong>
                </span>
                <span>·</span>
                <span>
                  {isEn ? 'Delayed today: ' : 'المتأخرة اليوم: '}
                  <strong className="font-mono-num text-red-700 dark:text-red-400">
                    {dailyPreview.stats.todayDelayedCount}
                  </strong>{' '}
                  ({isEn ? 'Total delayed: ' : 'إجمالي المتأخرة: '}
                  <strong className="font-mono-num text-red-700 dark:text-red-400">
                    {dailyPreview.stats.totalDelayedCount}
                  </strong>
                  )
                </span>
              </div>
              <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                <a
                  href={dailyPreview.url}
                  data-testid="daily-notif-direct-link"
                  onClick={(e) => {
                    if (onOpenDailySummaryTarget) {
                      e.preventDefault();
                      onOpenDailySummaryTarget(
                        dailyPreview.focus,
                        dailyPreview.stats.monthYear
                      );
                      onClose();
                    }
                  }}
                  className="inline-flex items-center gap-1.5 text-[11px] font-bold text-[#1E3A5F] dark:text-sky-300 underline hover:opacity-80"
                >
                  <ExternalLink className="w-3.5 h-3.5" aria-hidden="true" />
                  {isEn
                    ? `Direct link to reports (${dailyPreview.focus === 'delayed' ? 'Delayed' : 'Registered today'})`
                    : `رابط مباشر للوصول إلى البلاغات (${dailyPreview.focus === 'delayed' ? 'المتأخرة' : 'مسجلة اليوم'})`}
                </a>

                {onSendTestBrowserNotification && (
                  <button
                    type="button"
                    data-testid="test-daily-notif-btn"
                    onClick={() => void handleTestDailyNotification()}
                    className="inline-flex items-center gap-1.5 rounded-lg border border-[#1E3A5F] dark:border-sky-500 bg-white dark:bg-slate-900 px-3 py-1.5 text-[11px] font-semibold text-[#1E3A5F] dark:text-sky-300 hover:bg-slate-100 dark:hover:bg-slate-800"
                  >
                    <BellRing className="w-3.5 h-3.5" aria-hidden="true" />
                    {isEn ? 'Send Test Notification' : 'إرسال إشعار تجريبي الآن'}
                  </button>
                )}
              </div>
              {notifStatusMsg && (
                <p
                  data-testid="daily-notif-status-msg"
                  className="text-[11px] font-semibold text-emerald-800 dark:text-emerald-300 pt-1"
                >
                  {notifStatusMsg}
                </p>
              )}
            </div>
          </div>

          <div
            data-testid="email-summary-settings-section"
            className="rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50/60 dark:bg-slate-800/50 p-4 space-y-3"
          >
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2 text-xs font-bold text-slate-900 dark:text-slate-100">
                <Mail className="w-4 h-4 text-[#1E3A5F] dark:text-sky-400" aria-hidden="true" />
                {isEn ? 'Daily Email Summary for Delayed Reports' : 'إرسال ملخص يومي للبلاغات المتأخرة عبر البريد الإلكتروني'}
              </div>
              <label className="inline-flex items-center gap-2 text-xs font-medium text-slate-700 dark:text-slate-300 cursor-pointer">
                <input
                  type="checkbox"
                  data-testid="email-summary-enabled-checkbox"
                  checked={draft.emailSummaryEnabled ?? false}
                  onChange={(e) =>
                    setDraft({ ...draft, emailSummaryEnabled: e.target.checked })
                  }
                  className="w-4 h-4 rounded border-slate-300 dark:border-slate-600 text-[#1E3A5F]"
                />
                {isEn ? 'Enable daily email summary' : 'تفعيل الملخص البريدي اليومي'}
              </label>
            </div>

            <div>
              <label
                htmlFor="email-summary-recipient"
                className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1"
              >
                {isEn ? 'Recipient Email' : 'البريد الإلكتروني المستلم (Recipient Email)'}
              </label>
              <input
                id="email-summary-recipient"
                data-testid="email-summary-recipient-input"
                type="email"
                dir="ltr"
                disabled={!(draft.emailSummaryEnabled ?? false)}
                value={draft.emailSummaryRecipient || ''}
                onChange={(e) =>
                  setDraft({ ...draft, emailSummaryRecipient: e.target.value })
                }
                placeholder="admin@example.com"
                className="w-full font-mono-num text-left rounded-lg border border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-900 px-3 py-2 text-xs text-slate-900 dark:text-slate-100 disabled:opacity-50"
              />
            </div>

            <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-slate-200 dark:border-slate-700">
              <span className="text-[11px] text-slate-600 dark:text-slate-400">
                {isEn ? 'Last sent: ' : 'آخر إرسال: '}
                <span className="font-mono-num font-semibold text-slate-800 dark:text-slate-200">
                  {draft.lastEmailSummaryDate || settings.lastEmailSummaryDate || (isEn ? 'Not yet' : 'لم يتم بعد')}
                </span>
              </span>
              <div className="flex flex-wrap items-center gap-2">
                {(draft.emailSummaryEnabled ?? false) &&
                  draft.emailSummaryRecipient?.trim() && (
                    <>
                      <a
                        href={buildEmailSummaryMailtoUrl(
                          buildEmailSummaryPayload(
                            reports,
                            draft.maxDelayMinutesThreshold || 15,
                            draft.emailSummaryRecipient
                          )
                        )}
                        data-testid="open-email-client-link"
                        onClick={() => {
                          const nowStr = new Date().toLocaleString();
                          setDraft((prev) => ({ ...prev, lastEmailSummaryDate: nowStr }));
                        }}
                        className="inline-flex items-center gap-1.5 rounded-lg bg-[#1E3A5F] px-3.5 py-2 text-xs font-semibold text-white hover:bg-[#162D4A] shadow-xs transition-colors"
                      >
                        <Mail className="w-4 h-4" aria-hidden="true" />
                        <span>{isEn ? 'Open in Mail App' : 'فتح في تطبيق البريد (جاهز للإرسال)'}</span>
                        <ExternalLink className="w-3.5 h-3.5 opacity-80" />
                      </a>

                      <button
                        type="button"
                        data-testid="copy-email-summary-btn"
                        onClick={async () => {
                          const payload = buildEmailSummaryPayload(
                            reports,
                            draft.maxDelayMinutesThreshold || 15,
                            draft.emailSummaryRecipient
                          );
                          try {
                            await navigator.clipboard.writeText(payload.body);
                            setEmailCopied(true);
                            const nowStr = new Date().toLocaleString();
                            setDraft((prev) => ({ ...prev, lastEmailSummaryDate: nowStr }));
                          } catch {
                            // ignore
                          }
                        }}
                        className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-900 px-3 py-2 text-xs font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-700 transition-colors"
                      >
                        {emailCopied ? (
                          <Check className="w-4 h-4 text-emerald-600" />
                        ) : (
                          <Copy className="w-4 h-4" />
                        )}
                        <span>
                          {emailCopied
                            ? isEn ? 'Summary copied!' : 'تم نسخ نص الملخص بنجاح'
                            : isEn ? 'Copy Summary' : 'نسخ نص الملخص للحافظة'}
                        </span>
                      </button>
                    </>
                  )}
              </div>
            </div>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
            <div
              data-testid="settings-operator-card"
              className="rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50/60 dark:bg-slate-800/50 p-4 space-y-2.5"
            >
              <div className="flex items-center gap-2 text-xs font-bold text-slate-900 dark:text-slate-100">
                <UserCheck className="w-4 h-4 text-[#1E3A5F] dark:text-sky-400" aria-hidden="true" />
                {isEn ? 'Operator Identity in Activity Log' : 'هوية المستخدم في سجل النشاطات'}
              </div>
              <div className="text-xs text-slate-700 dark:text-slate-300 space-y-1">
                <div>
                  {isEn ? 'Name: ' : 'الاسم: '}
                  <strong className="text-slate-900 dark:text-white">
                    {operatorProfile?.name || (isEn ? 'Not registered yet' : 'غير مسجل بعد')}
                  </strong>
                </div>
                <div>
                  {isEn ? 'Phone: ' : 'الهاتف: '}
                  <strong dir="ltr" className="font-mono-num text-slate-900 dark:text-white">
                    {operatorProfile?.phone || '—'}
                  </strong>
                </div>
              </div>
              <div className="flex flex-wrap gap-2 pt-1">
                {onOpenUserRegistration && (
                  <button
                    type="button"
                    data-testid="settings-edit-operator-btn"
                    onClick={() => {
                      onClose();
                      onOpenUserRegistration();
                    }}
                    className="rounded-lg border border-[#1E3A5F] dark:border-sky-500 bg-white dark:bg-slate-900 px-3 py-1.5 text-[11px] font-semibold text-[#1E3A5F] dark:text-sky-300 hover:bg-slate-100 dark:hover:bg-slate-800"
                  >
                    {isEn ? 'Edit Name & Phone' : 'تعديل الاسم ورقم الهاتف'}
                  </button>
                )}
                {onOpenSplashScreen && (
                  <button
                    type="button"
                    onClick={() => {
                      onClose();
                      onOpenSplashScreen();
                    }}
                    className="rounded-lg border border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-900 px-3 py-1.5 text-[11px] font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800"
                  >
                    {isEn ? 'Show Welcome Guide' : 'عرض دليل الترحيب'}
                  </button>
                )}
              </div>
            </div>

            {onOpenDashboardLogin && (
              <div
                data-testid="settings-dashboard-access-card"
                className="rounded-lg border border-emerald-200 dark:border-emerald-800/70 bg-emerald-50/40 dark:bg-emerald-950/20 p-4 space-y-2.5"
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2 text-xs font-bold text-slate-900 dark:text-slate-100">
                    <ShieldCheck className="w-4 h-4 text-emerald-600 dark:text-emerald-400" aria-hidden="true" />
                    <span>
                      {isEn ? 'Owner Dashboard Direct Login' : 'دخول مالك النظام للداشبورد'}
                    </span>
                  </div>
                  <span
                    data-testid="settings-dashboard-status-badge"
                    className={`rounded-md border px-2 py-0.5 text-[10px] font-bold ${
                      isDashboardAuthenticated
                        ? 'border-emerald-300 dark:border-emerald-700 bg-emerald-100/80 dark:bg-emerald-900/40 text-emerald-800 dark:text-emerald-200'
                        : 'border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-600 dark:text-slate-300'
                    }`}
                  >
                    {isDashboardAuthenticated
                      ? isEn ? 'Verified Session' : 'جلسة موثقة'
                      : isEn ? 'Not Signed In' : 'غير مسجل'}
                  </span>
                </div>
                <p className="text-[11px] text-slate-600 dark:text-slate-300 leading-relaxed">
                  {isDashboardAuthenticated
                    ? isEn
                      ? `Signed in as (${dashboardSessionEmail || 'Owner'}). Separate from operator profile & personal Google Drive.`
                      : `مسجل الدخول بصلاحية المالك (${dashboardSessionEmail || 'المالك'}) بشكل مستقل عن ملف المشغل وDrive.`
                    : isEn
                    ? 'Sign in with owner credentials (OTP or approved request) to open the Central Dashboard directly from inside the app.'
                    : 'سجل الدخول بصلاحية المالك لفتح لوحة التحكم المركزية مباشرة من داخل البرنامج بشكل مستقل عن هوية المشغل.'}
                </p>
                <div className="flex flex-wrap items-center gap-2 pt-0.5">
                  <button
                    type="button"
                    data-testid="settings-dashboard-login-btn"
                    onClick={() => {
                      onClose();
                      onOpenDashboardLogin();
                    }}
                    className="inline-flex items-center gap-1.5 rounded-lg bg-[#1E3A5F] hover:bg-[#162D4A] dark:bg-emerald-600 dark:hover:bg-emerald-500 px-3.5 py-1.5 text-[11px] font-bold text-white transition-colors cursor-pointer"
                  >
                    <ShieldCheck className="w-3.5 h-3.5" aria-hidden="true" />
                    <span>
                      {isDashboardAuthenticated
                        ? isEn ? 'Open Dashboard Now' : 'فتح الداشبورد الآن'
                        : isEn ? 'Dashboard Login' : 'تسجيل الدخول للداشبورد'}
                    </span>
                  </button>
                  {isDashboardAuthenticated && onLogoutDashboard && (
                    <button
                      type="button"
                      data-testid="settings-dashboard-logout-btn"
                      onClick={() => void onLogoutDashboard()}
                      className="rounded-lg border border-rose-300 dark:border-rose-700 bg-rose-50 dark:bg-rose-950/40 px-3 py-1.5 text-[11px] font-semibold text-rose-700 dark:text-rose-300 hover:bg-rose-100 dark:hover:bg-rose-900/50 cursor-pointer"
                    >
                      {isEn ? 'Sign Out Dashboard' : 'تسجيل الخروج'}
                    </button>
                  )}
                </div>
              </div>
            )}

            <div
              data-testid="desktop-background-mode-card"
              className="rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50/60 dark:bg-slate-800/50 p-4 space-y-3"
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2 text-xs font-bold text-slate-900 dark:text-slate-100">
                  <Monitor className="w-4 h-4 text-sky-600 dark:text-sky-400" aria-hidden="true" />
                  <span>
                    {isEn
                      ? 'Windows Background Mode & System Tray'
                      : 'العمل في الخلفية وأيقونة شريط النظام (نسخة ويندوز EXE / Portable)'}
                  </span>
                </div>
                {isDesktopElectronAvailable() && (
                  <button
                    type="button"
                    data-testid="desktop-quit-fully-btn"
                    onClick={() => void requestDesktopAppFullQuit()}
                    className="rounded-lg border border-rose-300 dark:border-rose-700 bg-rose-50 dark:bg-rose-950/40 px-2.5 py-1 text-[11px] font-bold text-rose-700 dark:text-rose-300 hover:bg-rose-100 dark:hover:bg-rose-900/50"
                  >
                    {isEn ? 'Quit App Completely' : 'خروج نهائي الآن'}
                  </button>
                )}
              </div>

              <p className="text-[11px] text-slate-600 dark:text-slate-400">
                {isEn
                  ? 'Choose what happens when closing the Windows app window so pending Outbox sync & account updates complete safely.'
                  : 'اختر سلوك البرنامج عند إغلاق النافذة في ويندوز لضمان استمرار مزامنة السجلات والصور المرتبطة بحسابك دون توقف مفاجئ.'}
              </p>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                <label
                  className={`flex items-start gap-2 rounded-lg border p-2.5 text-xs cursor-pointer transition-colors ${
                    bgDraft.closeBehavior === 'background_tray'
                      ? 'border-emerald-500 bg-emerald-50/70 dark:bg-emerald-950/30 text-slate-900 dark:text-slate-100 font-semibold'
                      : 'border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-300'
                  }`}
                >
                  <input
                    type="radio"
                    name="desktop-close-behavior"
                    data-testid="desktop-bg-tray-radio"
                    checked={bgDraft.closeBehavior === 'background_tray'}
                    onChange={() =>
                      setBgDraft((prev) => ({ ...prev, closeBehavior: 'background_tray' }))
                    }
                    className="mt-0.5 text-emerald-600"
                  />
                  <div>
                    <div>
                      {isEn
                        ? 'Keep running in background (System Tray)'
                        : 'الاستمرار في الخلفية لإكمال المزامنة (Tray)'}
                    </div>
                    <div className="text-[10px] font-normal text-slate-500 dark:text-slate-400 mt-0.5">
                      {isEn
                        ? 'Hides window to taskbar tray and finishes sync smoothly.'
                        : 'يخفي النافذة لشريط المهام ويكمل المزامنة، ويمكن الخروج النهائي من الأيقونة.'}
                    </div>
                  </div>
                </label>

                <label
                  className={`flex items-start gap-2 rounded-lg border p-2.5 text-xs cursor-pointer transition-colors ${
                    bgDraft.closeBehavior === 'full_quit'
                      ? 'border-amber-500 bg-amber-50/70 dark:bg-amber-950/30 text-slate-900 dark:text-slate-100 font-semibold'
                      : 'border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-300'
                  }`}
                >
                  <input
                    type="radio"
                    name="desktop-close-behavior"
                    data-testid="desktop-bg-quit-radio"
                    checked={bgDraft.closeBehavior === 'full_quit'}
                    onChange={() =>
                      setBgDraft((prev) => ({
                        ...prev,
                        closeBehavior: 'full_quit',
                        minimizeToTray: false,
                      }))
                    }
                    className="mt-0.5 text-amber-600"
                  />
                  <div>
                    <div>
                      {isEn ? 'Full quit on close' : 'إغلاق كامل للبرنامج عند الضغط على ×'}
                    </div>
                    <div className="text-[10px] font-normal text-slate-500 dark:text-slate-400 mt-0.5">
                      {isEn
                        ? 'Stops the desktop process completely when the window closes.'
                        : 'يُنهي العملية بالكامل فوراً عند إغلاق النافذة.'}
                    </div>
                  </div>
                </label>
              </div>

              <label className="inline-flex items-center gap-2 text-xs text-slate-700 dark:text-slate-300 cursor-pointer">
                <input
                  type="checkbox"
                  data-testid="desktop-minimize-tray-checkbox"
                  disabled={bgDraft.closeBehavior !== 'background_tray'}
                  checked={Boolean(bgDraft.minimizeToTray)}
                  onChange={(e) =>
                    setBgDraft((prev) => ({ ...prev, minimizeToTray: e.target.checked }))
                  }
                  className="w-4 h-4 rounded border-slate-300 dark:border-slate-600 text-sky-600 disabled:opacity-40"
                />
                <span>
                  {isEn
                    ? 'Also hide to System Tray when minimizing window'
                    : 'إخفاء النافذة إلى شريط النظام عند الضغط على زر التصغير (_)'}
                </span>
              </label>

              <p className="text-[10px] text-slate-500 dark:text-slate-400">
                {isEn
                  ? 'Respects Auto Low-Spec Mode automatically (skips extra tray notifications and uses longer intervals).'
                  : 'يحترم تلقائياً وضع الأجهزة الضعيفة (Auto Low-Spec Mode) عبر إيقاف الإشعارات الزائدة وإطالة فترات الفحص.'}
              </p>
            </div>

            <div
              data-testid="android-background-sync-card"
              className="rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50/60 dark:bg-slate-800/50 p-4 space-y-3"
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2 text-xs font-bold text-slate-900 dark:text-slate-100">
                  <Smartphone className="w-4 h-4 text-emerald-600 dark:text-emerald-400" aria-hidden="true" />
                  <span>
                    {isEn
                      ? 'Android APK Background & Resume Sync'
                      : 'العمل في الخلفية والاستئناف التلقائي للمزامنة (نسخة الأندرويد APK)'}
                  </span>
                </div>
                <span className="rounded-md border border-emerald-200 dark:border-emerald-800 bg-emerald-50 dark:bg-emerald-950/30 px-2 py-0.5 text-[10px] font-bold text-emerald-700 dark:text-emerald-300">
                  {isAndroidCapacitorRuntime()
                    ? isEn ? 'Active on Android' : 'نشط على الأندرويد'
                    : isEn ? 'Android APK Ready' : 'جاهز لنسخة APK'}
                </span>
              </div>

              <p className="text-[11px] text-slate-600 dark:text-slate-400">
                {isEn
                  ? 'Handles pause/resume & offline-to-online transitions safely so the Outbox finishes and syncs your (name + phone) records without getting stuck.'
                  : 'يراقب تصغير التطبيق وعودة الواجهة وحالة الشبكة لاستكمال المزامنة وجلب أحدث بياناتك وصورك المرتبطة بالاسم ورقم الهاتف دون تكرار أو تعليق المؤشر.'}
              </p>

              <div className="space-y-2">
                <label className="flex items-start gap-2 text-xs text-slate-800 dark:text-slate-200 cursor-pointer">
                  <input
                    type="checkbox"
                    data-testid="android-bg-resume-checkbox"
                    checked={Boolean(androidBgDraft.resumeSyncEnabled)}
                    onChange={(e) =>
                      setAndroidBgDraft((prev) => ({
                        ...prev,
                        resumeSyncEnabled: e.target.checked,
                      }))
                    }
                    className="mt-0.5 w-4 h-4 rounded border-slate-300 dark:border-slate-600 text-emerald-600"
                  />
                  <span>
                    {isEn
                      ? 'Auto-resume sync immediately when returning to app or restoring network'
                      : 'استكمال المزامنة تلقائياً فور العودة للتطبيق أو استعادة الإنترنت'}
                  </span>
                </label>

                <label className="flex items-start gap-2 text-xs text-slate-800 dark:text-slate-200 cursor-pointer">
                  <input
                    type="checkbox"
                    data-testid="android-bg-pause-flush-checkbox"
                    checked={Boolean(androidBgDraft.backgroundFlushOnPause)}
                    onChange={(e) =>
                      setAndroidBgDraft((prev) => ({
                        ...prev,
                        backgroundFlushOnPause: e.target.checked,
                      }))
                    }
                    className="mt-0.5 w-4 h-4 rounded border-slate-300 dark:border-slate-600 text-emerald-600"
                  />
                  <span>
                    {isEn
                      ? 'Attempt safe bounded Outbox flush on background/minimize and reset stuck indicator'
                      : 'محاولة إكمال الطابور وحفظ البيانات بأمان عند تصغير التطبيق ومنع تعليق المؤشر'}
                  </span>
                </label>

                <label className="flex items-start gap-2 text-xs text-slate-800 dark:text-slate-200 cursor-pointer">
                  <input
                    type="checkbox"
                    data-testid="android-bg-pull-delta-checkbox"
                    disabled={!androidBgDraft.resumeSyncEnabled}
                    checked={Boolean(androidBgDraft.pullDeltaOnResume)}
                    onChange={(e) =>
                      setAndroidBgDraft((prev) => ({
                        ...prev,
                        pullDeltaOnResume: e.target.checked,
                      }))
                    }
                    className="mt-0.5 w-4 h-4 rounded border-slate-300 dark:border-slate-600 text-emerald-600 disabled:opacity-40"
                  />
                  <span>
                    {isEn
                      ? 'Pull latest account-bound reports & embedded images on resume (strict deduplication)'
                      : 'جلب أحدث البلاغات والصور المربوطة بالاسم ورقم الهاتف عند العودة دون تكرار السجلات'}
                  </span>
                </label>
              </div>

              <p className="text-[10px] text-slate-500 dark:text-slate-400">
                {isEn
                  ? 'Respects Auto Low-Spec Mode (2-minute resume cooldown + exponential failure backoff to save battery and data).'
                  : 'يحترم وضع الأجهزة الضعيفة تلقائياً (فترة تهدئة دقيقتان وتأجيل أُسّي عند انقطاع الشبكة لتوفير البطارية والإنترنت).'}
              </p>
            </div>

            <div
              data-testid="settings-app-updates-card"
              className="rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50/60 dark:bg-slate-800/50 p-4 space-y-3"
            >
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2 text-xs font-bold text-slate-900 dark:text-slate-100">
                  <Sparkles className="w-4 h-4 text-emerald-600 dark:text-emerald-400" aria-hidden="true" />
                  {isEn ? 'GitHub App Updates' : 'تحديثات التطبيق من مستودع GitHub'}
                </div>
                <span className="font-mono-num text-[11px] font-semibold text-slate-500 dark:text-slate-400">
                  v{CURRENT_APP_VERSION}
                </span>
              </div>

              <div className="space-y-1.5 pt-0.5">
                <span className="block text-[11px] font-semibold text-slate-700 dark:text-slate-300">
                  {isEn ? 'Locked Official Update Repository:' : 'المستودع الرسمي المثبّت للتحديثات:'}
                </span>
                <div
                  data-testid="locked-github-repo-badge"
                  dir="ltr"
                  className="flex items-center justify-between rounded-md border border-emerald-300 dark:border-emerald-800 bg-emerald-50/70 dark:bg-emerald-950/30 px-2.5 py-1.5 text-xs font-mono font-bold text-emerald-900 dark:text-emerald-200"
                >
                  <span>{LOCKED_UPDATE_REPO}</span>
                  <span className="inline-flex items-center gap-1 text-[10px] font-sans font-semibold text-emerald-700 dark:text-emerald-300">
                    <Lock className="w-3 h-3" aria-hidden="true" />
                    {isEn ? 'Locked' : 'مثبّت'}
                  </span>
                </div>
                <p className="text-[10px] text-slate-500 dark:text-slate-400">
                  {isEn
                    ? 'The official repository is locked and cannot be changed. Private repo tokens are read server-side only.'
                    : 'المستودع الرسمي مثبّت ولا يمكن تغييره أو استيراد تحديثات من مصدر خارجي. يتم قراءة توكن المستودعات الخاصة من بيئة الخادم فقط.'}
                </p>
              </div>

              {updateCheckResult ? (
                <div
                  data-testid="update-check-status-box"
                  className={`rounded-md px-2.5 py-2 text-[11px] border space-y-1.5 ${
                    updateCheckResult.hasUpdate ||
                    updateCheckResult.source === 'github_private_or_not_found'
                      ? 'border-amber-300 dark:border-amber-700 bg-amber-50 dark:bg-amber-950/40 text-amber-900 dark:text-amber-200'
                      : 'border-emerald-200 dark:border-emerald-800 bg-emerald-50 dark:bg-emerald-950/30 text-emerald-800 dark:text-emerald-200'
                  }`}
                >
                  <div className="font-bold flex items-center justify-between gap-2">
                    <span>{updateCheckResult.releaseTitle}</span>
                    {updateCheckResult.commitSha && (
                      <span className="font-mono-num text-[10px] opacity-80">
                        #{updateCheckResult.commitSha}
                      </span>
                    )}
                  </div>
                  <div className="flex items-center justify-between gap-2 font-mono-num text-[11px] bg-black/5 dark:bg-white/5 rounded px-2 py-1">
                    <div>
                      <span>{isEn ? 'Current: ' : 'النسخة الحالية: '}<strong>v{updateCheckResult.currentVersion}</strong></span>
                      {updateCheckResult.localPublishedDate && (
                        <span className="block text-[9px] opacity-75">
                          {isEn ? 'Date: ' : 'تاريخ: '}{updateCheckResult.localPublishedDate}
                        </span>
                      )}
                    </div>
                    <span>{isEn ? '→' : '←'}</span>
                    <div className="text-left">
                      <span>
                        {isEn ? 'On GitHub: ' : 'على مستودع GitHub: '}
                        <strong className={updateCheckResult.hasUpdate ? 'text-amber-700 dark:text-amber-400 font-bold' : 'text-slate-700 dark:text-slate-300 font-bold'}>
                          v{updateCheckResult.latestVersion}
                        </strong>
                      </span>
                      <span className="block text-[9px] opacity-75">
                        {isEn ? 'GitHub Date: ' : 'تاريخ GitHub: '}{updateCheckResult.publishedDate || '—'}
                      </span>
                    </div>
                  </div>
                  <div className="opacity-85 mt-0.5 whitespace-pre-line">
                    {updateCheckResult.releaseNotes}
                  </div>
                  <div className="text-[10px] font-mono-num opacity-75 mt-1">
                    {isEn ? 'Last checked: ' : 'آخر فحص: '}{updateCheckResult.checkedAt}
                  </div>
                </div>
              ) : (
                <p className="text-[11px] text-slate-500 dark:text-slate-400">
                  {isEn ? 'Checks for the latest available release when triggered.' : 'يفحص التطبيق أحدث إصدار متاح للبرنامج تلقائياً عند الضغط على التحقق.'}
                </p>
              )}

              <div className="flex flex-wrap items-center gap-2 pt-0.5">
                <span className="text-[11px] font-semibold text-sky-700 dark:text-sky-300 bg-sky-500/10 border border-sky-500/25 rounded-lg px-2.5 py-1.5">
                  {isEn
                    ? 'Tip: Use the external "Check for Updates" button next to the version badge in the top bar.'
                    : 'تلميح: استخدم زر «تحقق من التحديث» الخارجي المباشر بجانب رقم الإصدار في الشريط العلوي.'}
                </span>
                {onInstallUpdateNow && updateCheckResult?.hasUpdate && (
                  <button
                    type="button"
                    data-testid="settings-in-app-update-btn"
                    disabled={inAppUpdating}
                    onClick={() => {
                      void onInstallUpdateNow();
                    }}
                    className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-700 px-3 py-1.5 text-[11px] font-bold text-white hover:bg-emerald-800 disabled:opacity-60"
                  >
                    <RefreshCw className={`w-3.5 h-3.5 ${inAppUpdating ? 'animate-spin' : ''}`} />
                    {inAppUpdating
                      ? isEn ? 'Updating...' : 'جاري التحديث...'
                      : isEn
                      ? `Install Update (v${updateCheckResult.latestVersion}) In-App`
                      : `تثبيت التحديث الجديد (v${updateCheckResult.latestVersion}) داخل البرنامج`}
                  </button>
                )}
                {updateCheckResult?.hasUpdate && (
                  <>
                    <a
                      href={
                        /^https?:\/\//i.test(updateCheckResult.exeDownloadUrl)
                          ? updateCheckResult.exeDownloadUrl
                          : appDownloadLinks.external
                          ? appDownloadLinks.exe
                          : updateCheckResult.exeDownloadUrl
                      }
                      {...(appDownloadLinks.external ||
                      /^https?:\/\//i.test(updateCheckResult.exeDownloadUrl)
                        ? { target: '_blank', rel: 'noopener noreferrer' }
                        : {})}
                      className="inline-flex items-center gap-1 rounded-lg bg-slate-800 px-2.5 py-1.5 text-[11px] font-semibold text-white hover:bg-slate-900"
                    >
                      <Monitor className="w-3 h-3" />
                      {isEn ? 'Download EXE' : 'تنزيل EXE'}
                    </a>
                    <a
                      href={
                        /^https?:\/\//i.test(updateCheckResult.apkDownloadUrl)
                          ? updateCheckResult.apkDownloadUrl
                          : appDownloadLinks.external
                          ? appDownloadLinks.apk
                          : updateCheckResult.apkDownloadUrl
                      }
                      {...(appDownloadLinks.external ||
                      /^https?:\/\//i.test(updateCheckResult.apkDownloadUrl)
                        ? { target: '_blank', rel: 'noopener noreferrer' }
                        : {})}
                      className="inline-flex items-center gap-1 rounded-lg bg-slate-700 px-2.5 py-1.5 text-[11px] font-semibold text-white hover:bg-slate-800"
                    >
                      <Smartphone className="w-3 h-3" />
                      {isEn ? 'Download APK' : 'تنزيل APK'}
                    </a>
                  </>
                )}
              </div>

              {inAppUpdateProgress && (
                <div className="rounded-md border border-sky-200 dark:border-sky-800 bg-sky-50/80 dark:bg-sky-950/40 px-2.5 py-2 space-y-1">
                  <div className="flex items-center justify-between text-[11px] font-semibold text-sky-900 dark:text-sky-200">
                    <span>{inAppUpdateProgress.message}</span>
                    <span className="font-mono-num">{inAppUpdateProgress.percent}%</span>
                  </div>
                  <div className="h-1.5 w-full rounded-full bg-sky-200 dark:bg-sky-900 overflow-hidden">
                    <div
                      className="h-full bg-emerald-600 transition-all duration-200"
                      style={{ width: `${Math.max(5, Math.min(100, inAppUpdateProgress.percent))}%` }}
                    />
                  </div>
                </div>
              )}

              {inAppUpdateError && (
                <div className="rounded-md border border-red-200 dark:border-red-900/60 bg-red-50 dark:bg-red-950/40 px-2.5 py-1.5 text-[11px] font-semibold text-red-700 dark:text-red-300">
                  {inAppUpdateError}
                </div>
              )}
            </div>
          </div>

        </div>

        <div className="shrink-0 flex items-center justify-end gap-2.5 px-5 py-3.5 border-t border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-900">
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg border border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-800 px-4 py-2 text-xs font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-700"
          >
            {isEn ? 'Cancel' : 'إلغاء'}
          </button>
          <button
            type="submit"
            data-testid="save-settings-btn"
            className="rounded-lg bg-[#1E3A5F] px-5 py-2 text-xs font-semibold text-white hover:bg-[#162D4A]"
          >
            {isEn ? 'Save Settings' : 'حفظ الإعدادات'}
          </button>
        </div>
      </form>
    </div>
  );
};

