import React, { useEffect, useMemo, useState } from 'react';
import {
  ArrowLeft,
  ArrowRight,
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
  onBack?: () => void;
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
  onBack,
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
            ? 'Android notification permission granted. New posts/messages/sync approvals discovered while the app runs or resumes will notify you (push to a closed app needs Firebase setup).'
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
    onSave({
      ...draft,
      alertsEnabled: true,
      maxDelayMinutesThreshold: 15,
      dailyReminderEnabled: false,
      osPushNotificationsEnabled: false,
      browserDailyNotificationEnabled: false,
      emailSummaryEnabled: false,
      criticalAudioAlertsEnabled: false,
      criticalRepeatEnabled: false,
    });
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
          <div className="flex items-center gap-2">
            {onBack && (
              <button
                type="button"
                data-testid="settings-modal-back-btn"
                aria-label={isEn ? 'Back to previous screen' : 'العودة إلى الشاشة السابقة'}
                onClick={onBack}
                className="inline-flex items-center gap-1.5 rounded-lg px-2.5 py-1.5 text-xs font-semibold text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800"
              >
                {isRtl ? (
                  <ArrowRight className="w-4 h-4" aria-hidden="true" />
                ) : (
                  <ArrowLeft className="w-4 h-4" aria-hidden="true" />
                )}
                <span>{isEn ? 'Back' : 'العودة'}</span>
              </button>
            )}
            <button
              type="button"
              aria-label={isEn ? 'Close settings modal' : 'إغلاق نافذة الإعدادات'}
              onClick={onClose}
              className="p-1.5 rounded-lg text-slate-500 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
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

          {onOpenAppLockSettings && isAppLockEnabled && (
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

          <div
            data-testid="fixed-delay-alert-note"
            className="rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50/60 dark:bg-slate-800/50 p-4 space-y-1.5"
          >
            <div className="flex items-center gap-2 text-xs font-bold text-slate-900 dark:text-slate-100">
              <Bell className="w-4 h-4 text-[#1E3A5F] dark:text-sky-400" aria-hidden="true" />
              {isEn ? 'Assignment delay alert (15 minutes)' : 'تنبيه تأخير الإسناد (15 دقيقة)'}
            </div>
            <p className="text-[11px] leading-relaxed text-slate-600 dark:text-slate-300">
              {isEn
                ? 'Fixed and simple: when assignment exceeds 15 minutes inside report registration, the app asks for the delay reason before saving. Community post/message notifications stay as they are; there are no priority tones, daily summaries, or OS push alerts for reports.'
                : 'ثابت وبسيط: عند تجاوز الإسناد 15 دقيقة داخل تسجيل البلاغ يطلب البرنامج كتابة سبب التأخير قبل الحفظ. إشعارات بوستات ورسائل المجتمع كما هي؛ لا نغمات أولوية ولا ملخص يومي ولا إشعارات نظام للبلاغات.'}
            </p>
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
                    ? 'Sign in with owner credentials (email + password or OTP) to open the Central Dashboard directly from inside the app.'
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
