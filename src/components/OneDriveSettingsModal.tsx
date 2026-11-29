import React, { useEffect, useMemo, useState } from 'react';
import {
  X,
  FolderSync,
  Cloud,
  Bell,
  BellRing,
  Database,
  Download,
  ExternalLink,
  HardDrive,
  Mail,
} from 'lucide-react';
import type { OneDriveSettings, ReportRecord } from '../utils/reportLogic';
import {
  buildDailyBrowserNotificationPayload,
  getBrowserNotificationPermission,
  requestBrowserNotificationPermission,
  type DailyBrowserNotificationPayload,
} from '../utils/browserNotification';

interface OneDriveSettingsModalProps {
  isOpen: boolean;
  settings: OneDriveSettings;
  reports?: ReportRecord[];
  backupBusy?: boolean;
  onClose: () => void;
  onSave: (next: OneDriveSettings) => void;
  onRunBackupNow?: (draftSettings: OneDriveSettings) => Promise<void> | void;
  onDownloadSqliteBackup?: () => void;
  onSendTestBrowserNotification?: (
    draftSettings: OneDriveSettings,
    payload: DailyBrowserNotificationPayload
  ) => Promise<{ sent: boolean; message: string }> | { sent: boolean; message: string };
  onOpenDailySummaryTarget?: (focus: 'today' | 'delayed', monthYear: string) => void;
  onSendTestExceededPushNotification?: (
    draftSettings: OneDriveSettings
  ) => Promise<{ sent: boolean; message: string }> | { sent: boolean; message: string };
  onOpenReportDirectly?: (reportId: string, workOrder?: string, monthYear?: string) => void;
  onSendTestEmailSummary?: (
    draftSettings: OneDriveSettings
  ) => Promise<{ sent: boolean; message: string }> | { sent: boolean; message: string };
}

export const OneDriveSettingsModal: React.FC<OneDriveSettingsModalProps> = ({
  isOpen,
  settings,
  reports = [],
  backupBusy = false,
  onClose,
  onSave,
  onRunBackupNow,
  onDownloadSqliteBackup,
  onSendTestBrowserNotification,
  onOpenDailySummaryTarget,
  onSendTestExceededPushNotification,
  onOpenReportDirectly,
  onSendTestEmailSummary,
}) => {
  const [draft, setDraft] = useState<OneDriveSettings>(settings);
  const [notifPermission, setNotifPermission] = useState<
    NotificationPermission | 'unsupported'
  >(() => getBrowserNotificationPermission());
  const [notifStatusMsg, setNotifStatusMsg] = useState<string>('');
  const [exceededPushStatusMsg, setExceededPushStatusMsg] = useState<string>('');

  useEffect(() => {
    if (isOpen) {
      setDraft(settings);
      setNotifPermission(getBrowserNotificationPermission());
      setNotifStatusMsg('');
      setExceededPushStatusMsg('');
    }
  }, [isOpen, settings]);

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
      setNotifStatusMsg('تم منح إذن إشعارات المتصفح بنجاح.');
    } else if (res === 'denied') {
      setNotifStatusMsg('تم رفض إذن الإشعارات من المتصفح — يمكنك السماح به من إعدادات الموقع في المتصفح.');
    } else if (res === 'unsupported') {
      setNotifStatusMsg('هذا المتصفح لا يدعم إشعارات الويب.');
    }
  };

  const handleToggleDailyNotif = async (checked: boolean) => {
    setDraft((prev) => ({ ...prev, browserDailyNotificationEnabled: checked }));
    if (checked && notifPermission === 'default') {
      const res = await requestBrowserNotificationPermission();
      setNotifPermission(res);
      if (res === 'granted') {
        setNotifStatusMsg('تم تفعيل إذن الإشعارات اليومية في المتصفح.');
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
    if (checked && notifPermission === 'default') {
      const res = await requestBrowserNotificationPermission();
      setNotifPermission(res);
      if (res === 'granted') {
        setExceededPushStatusMsg('تم منح إذن إشعارات نظام التشغيل (Push) بنجاح.');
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
    onSave(draft);
    onClose();
  };

  const backupEnabled = draft.autoBackupEnabled ?? true;
  const backupMode = draft.autoBackupMode || 'local_folder';
  const dailyNotifEnabled = draft.browserDailyNotificationEnabled ?? false;
  const dailyNotifTime = draft.browserDailyNotificationTime || '17:00';
  const osPushEnabled = draft.osPushNotificationsEnabled ?? true;

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="onedrive-modal-title"
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/55 p-4"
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
            إعدادات المزامنة والنسخ الاحتياطي التلقائي والتنبيهات
          </h2>
          <button
            type="button"
            aria-label="إغلاق نافذة الإعدادات"
            onClick={onClose}
            className="p-1.5 rounded-lg text-slate-500 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="flex-1 overflow-y-auto p-4 sm:p-5 space-y-4">
          <label className="flex items-center gap-2.5 text-sm font-medium text-slate-800 dark:text-slate-200 cursor-pointer">
            <input
              type="checkbox"
              checked={draft.autoSyncEnabled}
              onChange={(e) =>
                setDraft({ ...draft, autoSyncEnabled: e.target.checked })
              }
              className="w-4 h-4 rounded border-slate-300 dark:border-slate-600 text-[#1E3A5F]"
            />
            تحديث ومزامنة ملف الإكسيل تلقائياً بعد كل إضافة أو تعديل أو حذف
          </label>

          {/* اختيار الطريقة */}
          <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
            <button
              type="button"
              onClick={() => setDraft({ ...draft, syncMode: 'local_folder' })}
              className={`text-right rounded-lg border p-3.5 transition-colors ${
                draft.syncMode === 'local_folder'
                  ? 'border-[#1E3A5F] dark:border-sky-500 bg-slate-50 dark:bg-slate-800'
                  : 'border-slate-200 dark:border-slate-700 hover:bg-slate-50/50 dark:hover:bg-slate-800/50'
              }`}
            >
              <div className="flex items-center gap-2 font-bold text-sm text-slate-900 dark:text-slate-100">
                <FolderSync className="w-4 h-4 text-[#1E3A5F] dark:text-sky-400" aria-hidden="true" />
                مجلد OneDrive المحلي (الأسرع)
              </div>
              <p className="text-xs text-slate-600 dark:text-slate-400 mt-1 leading-relaxed">
                يكتشف البرنامج مجلد OneDrive على الويندوز ويحدّث ملف الإكسيل داخله لحظياً مع معالجة PermissionError.
              </p>
            </button>

            <button
              type="button"
              onClick={() => setDraft({ ...draft, syncMode: 'graph_api' })}
              className={`text-right rounded-lg border p-3.5 transition-colors ${
                draft.syncMode === 'graph_api'
                  ? 'border-[#1E3A5F] dark:border-sky-500 bg-slate-50 dark:bg-slate-800'
                  : 'border-slate-200 dark:border-slate-700 hover:bg-slate-50/50 dark:hover:bg-slate-800/50'
              }`}
            >
              <div className="flex items-center gap-2 font-bold text-sm text-slate-900 dark:text-slate-100">
                <Cloud className="w-4 h-4 text-[#1E3A5F] dark:text-sky-400" aria-hidden="true" />
                Microsoft Graph API (MSAL)
              </div>
              <p className="text-xs text-slate-600 dark:text-slate-400 mt-1 leading-relaxed">
                رفع واستبدال مباشر عبر السحابة باستخدام msal وrequests وحفظ التوكن محلياً.
              </p>
            </button>
          </div>

          {draft.syncMode === 'local_folder' ? (
            <div className="grid grid-cols-1 md:grid-cols-2 gap-3 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50/60 dark:bg-slate-800/50 p-3.5">
              <div>
                <label
                  htmlFor="local-onedrive-dir"
                  className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1"
                >
                  مسار مجلد OneDrive على الويندوز
                </label>
                <input
                  id="local-onedrive-dir"
                  dir="ltr"
                  value={draft.localOneDriveDir}
                  onChange={(e) =>
                    setDraft({ ...draft, localOneDriveDir: e.target.value })
                  }
                  className="w-full font-mono-num text-left rounded-lg border border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-900 px-3 py-2 text-xs text-slate-900 dark:text-slate-100"
                  placeholder="C:\Users\User\OneDrive\متابعة البلاغات"
                />
              </div>
              <div>
                <label
                  htmlFor="excel-filename"
                  className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1"
                >
                  اسم ملف الإكسيل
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
          ) : (
            <div className="space-y-3 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50/60 dark:bg-slate-800/50 p-4">
              <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                <div>
                  <label
                    htmlFor="graph-client-id"
                    className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1"
                  >
                    Azure Client ID
                  </label>
                  <input
                    id="graph-client-id"
                    dir="ltr"
                    value={draft.graphClientId}
                    onChange={(e) =>
                      setDraft({ ...draft, graphClientId: e.target.value })
                    }
                    className="w-full font-mono-num text-left rounded-lg border border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-900 px-3 py-2 text-xs text-slate-900 dark:text-slate-100"
                    placeholder="xxxxxxxx-xxxx-xxxx-xxxx-xxxxxxxxxxxx"
                  />
                </div>
                <div>
                  <label
                    htmlFor="graph-tenant-id"
                    className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1"
                  >
                    Tenant ID
                  </label>
                  <input
                    id="graph-tenant-id"
                    dir="ltr"
                    value={draft.graphTenantId}
                    onChange={(e) =>
                      setDraft({ ...draft, graphTenantId: e.target.value })
                    }
                    className="w-full font-mono-num text-left rounded-lg border border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-900 px-3 py-2 text-xs text-slate-900 dark:text-slate-100"
                    placeholder="common"
                  />
                </div>
              </div>
              <div>
                <label
                  htmlFor="graph-remote-path"
                  className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1"
                >
                  المسار السحابي في OneDrive
                </label>
                <input
                  id="graph-remote-path"
                  value={draft.graphRemotePath}
                  onChange={(e) =>
                    setDraft({ ...draft, graphRemotePath: e.target.value })
                  }
                  className="w-full rounded-lg border border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-900 px-3 py-2 text-xs text-slate-900 dark:text-slate-100"
                />
              </div>
            </div>
          )}

          {/* النسخ الاحتياطي التلقائي لقاعدة بيانات SQLite */}
          <div
            data-testid="auto-backup-settings-section"
            className="rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50/60 dark:bg-slate-800/50 p-4 space-y-3"
          >
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2 text-xs font-bold text-slate-900 dark:text-slate-100">
                <Database className="w-4 h-4 text-[#1E3A5F] dark:text-sky-400" aria-hidden="true" />
                النسخ الاحتياطي التلقائي لقاعدة بيانات SQLite (يومياً عند الفتح)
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
                تفعيل النسخ الاحتياطي اليومي التلقائي
              </label>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
              <button
                type="button"
                data-testid="auto-backup-mode-local"
                disabled={!backupEnabled}
                onClick={() =>
                  setDraft({ ...draft, autoBackupMode: 'local_folder' })
                }
                className={`text-right rounded-lg border p-2.5 transition-colors disabled:opacity-50 ${
                  backupMode === 'local_folder'
                    ? 'border-[#1E3A5F] dark:border-sky-500 bg-white dark:bg-slate-900'
                    : 'border-slate-200 dark:border-slate-700 hover:bg-white/60 dark:hover:bg-slate-900/40'
                }`}
              >
                <div className="flex items-center gap-1.5 text-xs font-bold text-slate-900 dark:text-slate-100">
                  <HardDrive className="w-3.5 h-3.5 text-[#1E3A5F] dark:text-sky-400" aria-hidden="true" />
                  مجلد محلي على الجهاز
                </div>
                <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">
                  حفظ نسخة يومية تلقائياً في المجلد المحلي مع تدوير آخر 14 نسخة
                </p>
              </button>

              <button
                type="button"
                data-testid="auto-backup-mode-cloud"
                disabled={!backupEnabled}
                onClick={() => setDraft({ ...draft, autoBackupMode: 'cloud' })}
                className={`text-right rounded-lg border p-2.5 transition-colors disabled:opacity-50 ${
                  backupMode === 'cloud'
                    ? 'border-[#1E3A5F] dark:border-sky-500 bg-white dark:bg-slate-900'
                    : 'border-slate-200 dark:border-slate-700 hover:bg-white/60 dark:hover:bg-slate-900/40'
                }`}
              >
                <div className="flex items-center gap-1.5 text-xs font-bold text-slate-900 dark:text-slate-100">
                  <Cloud className="w-3.5 h-3.5 text-[#1E3A5F] dark:text-sky-400" aria-hidden="true" />
                  على السحابة (OneDrive Cloud)
                </div>
                <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">
                  رفع نسخة قاعدة البيانات يومياً إلى مجلد النسخ الاحتياطي السحابي
                </p>
              </button>
            </div>

            {backupMode === 'local_folder' ? (
              <div>
                <label
                  htmlFor="auto-backup-local-dir"
                  className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1"
                >
                  مجلد حفظ النسخ الاحتياطية المحلي
                </label>
                <input
                  id="auto-backup-local-dir"
                  dir="ltr"
                  disabled={!backupEnabled}
                  value={draft.autoBackupLocalDir || ''}
                  onChange={(e) =>
                    setDraft({ ...draft, autoBackupLocalDir: e.target.value })
                  }
                  placeholder="backups/ (أو C:\Users\User\Documents\BalaghatBackups)"
                  className="w-full font-mono-num text-left rounded-lg border border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-900 px-3 py-2 text-xs text-slate-900 dark:text-slate-100 disabled:opacity-50"
                />
              </div>
            ) : (
              <div>
                <label
                  htmlFor="auto-backup-cloud-path"
                  className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1"
                >
                  المسار السحابي للنسخ الاحتياطية في OneDrive
                </label>
                <input
                  id="auto-backup-cloud-path"
                  disabled={!backupEnabled}
                  value={draft.autoBackupCloudPath || ''}
                  onChange={(e) =>
                    setDraft({ ...draft, autoBackupCloudPath: e.target.value })
                  }
                  placeholder="متابعة البلاغات/Backups"
                  className="w-full rounded-lg border border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-900 px-3 py-2 text-xs text-slate-900 dark:text-slate-100 disabled:opacity-50"
                />
              </div>
            )}

            <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-slate-200 dark:border-slate-700">
              <div className="text-[11px] text-slate-600 dark:text-slate-400">
                آخر نسخة يومية:{' '}
                <span className="font-mono-num font-semibold text-slate-800 dark:text-slate-200">
                  {settings.lastAutoBackupDate || 'لم يتم بعد'}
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
                    تنزيل نسخة SQLite (.sql)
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
                    {backupBusy ? 'جاري النسخ...' : 'نسخ احتياطي الآن'}
                  </button>
                )}
              </div>
            </div>
          </div>

          {/* إعدادات التنبيهات */}
          <div className="rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50/60 dark:bg-slate-800/50 p-4 space-y-3">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2 text-xs font-bold text-slate-900 dark:text-slate-100">
                <Bell className="w-4 h-4 text-[#1E3A5F] dark:text-sky-400" aria-hidden="true" />
                إعدادات تنبيهات وقت وتأخير الإسناد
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
                تفعيل التنبيهات
              </label>
            </div>

            <div className="pt-2 border-t border-slate-200 dark:border-slate-700">
              <label className="flex items-center gap-2.5 text-xs font-medium text-slate-800 dark:text-slate-200 cursor-pointer">
                <input
                  type="checkbox"
                  checked={draft.dailyReminderEnabled ?? true}
                  onChange={(e) =>
                    setDraft({ ...draft, dailyReminderEnabled: e.target.checked })
                  }
                  className="w-4 h-4 rounded border-slate-300 dark:border-slate-600 text-[#1E3A5F]"
                />
                تفعيل التذكير اليومي (التنبيه عند فتح البرنامج إذا وجدت بلاغات في اليوم السابق لم يتم إدخال مشكلة البلاغ أو مشكلة الإسناد لها)
              </label>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
              <div>
                <label
                  htmlFor="max-delay-threshold"
                  className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1"
                >
                  الحد الأقصى لتأخير الإسناد (بالدقائق)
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
                  className="w-full font-mono-num rounded-lg border border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-900 px-3 py-2 text-xs text-slate-900 dark:text-slate-100 disabled:opacity-50"
                />
              </div>

              <div>
                <label
                  htmlFor="approaching-window-minutes"
                  className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1"
                >
                  التنبيه قبل اقتراب الموعد / الحد (بالدقائق)
                </label>
                <input
                  id="approaching-window-minutes"
                  type="number"
                  min={1}
                  max={240}
                  disabled={!draft.alertsEnabled}
                  value={draft.approachingMinutesWindow}
                  onChange={(e) =>
                    setDraft({
                      ...draft,
                      approachingMinutesWindow: Math.max(
                        1,
                        Number(e.target.value) || 1
                      ),
                    })
                  }
                  className="w-full font-mono-num rounded-lg border border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-900 px-3 py-2 text-xs text-slate-900 dark:text-slate-100 disabled:opacity-50"
                />
              </div>
            </div>

            {/* إشعارات Push على مستوى نظام التشغيل عند تجاوز سقف 15 دقيقة */}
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
                  إرسال إشعار على مستوى نظام التشغيل (Push Notification) فور تجاوز أي بلاغ سقف {draft.maxDelayMinutesThreshold || 15} دقيقة
                </label>
                <span className="text-[11px] font-semibold text-slate-600 dark:text-slate-300">
                  الحالة:{' '}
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
                      ? 'مفعّل على النظام'
                      : notifPermission === 'denied'
                      ? 'محظور'
                      : notifPermission === 'unsupported'
                      ? 'غير مدعوم'
                      : 'بانتظار الإذن'}
                  </strong>
                </span>
              </div>

              <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-red-200/80 dark:border-red-900/50 bg-red-50/60 dark:bg-red-950/20 px-3 py-2 text-[11px]">
                <span className="text-slate-700 dark:text-slate-200">
                  {latestExceededReport
                    ? `أحدث بلاغ متجاوز: أمر عمل ${latestExceededReport.workOrder} (${latestExceededReport.assignmentDelayMinutes} دقيقة)`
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
                      فتح البلاغ مباشرة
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
                      اختبار إشعار تجاوز {draft.maxDelayMinutesThreshold || 15} د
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
          </div>

          {/* إشعار المتصفح اليومي لملخص البلاغات */}
          <div
            data-testid="browser-daily-notification-settings"
            className="rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50/60 dark:bg-slate-800/50 p-4 space-y-3"
          >
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2 text-xs font-bold text-slate-900 dark:text-slate-100">
                <BellRing className="w-4 h-4 text-[#1E3A5F] dark:text-sky-400" aria-hidden="true" />
                إشعار المتصفح اليومي لملخص البلاغات
              </div>
              <label className="inline-flex items-center gap-2 text-xs font-medium text-slate-700 dark:text-slate-300 cursor-pointer">
                <input
                  type="checkbox"
                  data-testid="browser-daily-notif-enabled"
                  checked={dailyNotifEnabled}
                  onChange={(e) => void handleToggleDailyNotif(e.target.checked)}
                  className="w-4 h-4 rounded border-slate-300 dark:border-slate-600 text-[#1E3A5F]"
                />
                تفعيل إشعار المتصفح اليومي
              </label>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-3 items-end">
              <div>
                <label
                  htmlFor="browser-daily-notif-time"
                  className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1"
                >
                  وقت إرسال الإشعار اليومي (24 ساعة)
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
                  إذن المتصفح:{' '}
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
                      ? 'مسموح به'
                      : notifPermission === 'denied'
                      ? 'محظور'
                      : notifPermission === 'unsupported'
                      ? 'غير مدعوم'
                      : 'بانتظار الموافقة'}
                  </strong>
                </span>
                {notifPermission !== 'granted' && notifPermission !== 'unsupported' && (
                  <button
                    type="button"
                    data-testid="request-notif-permission-btn"
                    onClick={() => void handleRequestPermission()}
                    className="rounded-md bg-[#1E3A5F] px-2.5 py-1 text-[11px] font-semibold text-white hover:bg-[#162D4A]"
                  >
                    طلب الإذن
                  </button>
                )}
              </div>
            </div>

            {/* معاينة الملخص والرابط المباشر */}
            <div
              data-testid="daily-notif-preview"
              className="rounded-lg border border-sky-200 dark:border-sky-900/60 bg-sky-50/70 dark:bg-sky-950/30 p-3 space-y-2 text-xs"
            >
              <div className="font-bold text-slate-900 dark:text-slate-100">
                {dailyPreview.title}
              </div>
              <div className="flex flex-wrap items-center gap-3 text-slate-700 dark:text-slate-200">
                <span>
                  المسجلة اليوم:{' '}
                  <strong className="font-mono-num text-[#1E3A5F] dark:text-sky-300">
                    {dailyPreview.stats.todayCount}
                  </strong>
                </span>
                <span>·</span>
                <span>
                  المتأخرة اليوم:{' '}
                  <strong className="font-mono-num text-red-700 dark:text-red-400">
                    {dailyPreview.stats.todayDelayedCount}
                  </strong>{' '}
                  (إجمالي المتأخرة:{' '}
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
                  رابط مباشر للوصول إلى البلاغات ({dailyPreview.focus === 'delayed' ? 'المتأخرة' : 'مسجلة اليوم'})
                </a>

                {onSendTestBrowserNotification && (
                  <button
                    type="button"
                    data-testid="test-daily-notif-btn"
                    onClick={() => void handleTestDailyNotification()}
                    className="inline-flex items-center gap-1.5 rounded-lg border border-[#1E3A5F] dark:border-sky-500 bg-white dark:bg-slate-900 px-3 py-1.5 text-[11px] font-semibold text-[#1E3A5F] dark:text-sky-300 hover:bg-slate-100 dark:hover:bg-slate-800"
                  >
                    <BellRing className="w-3.5 h-3.5" aria-hidden="true" />
                    إرسال إشعار تجريبي الآن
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

          {/* إرسال ملخص البلاغات المتأخرة عبر البريد الإلكتروني */}
          <div
            data-testid="email-summary-settings-section"
            className="rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50/60 dark:bg-slate-800/50 p-4 space-y-3"
          >
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2 text-xs font-bold text-slate-900 dark:text-slate-100">
                <Mail className="w-4 h-4 text-[#1E3A5F] dark:text-sky-400" aria-hidden="true" />
                إرسال ملخص يومي للبلاغات المتأخرة عبر البريد الإلكتروني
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
                تفعيل الملخص البريدي اليومي
              </label>
            </div>

            <div>
              <label
                htmlFor="email-summary-recipient"
                className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1"
              >
                البريد الإلكتروني المستلم (Recipient Email)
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
                آخر إرسال:{' '}
                <span className="font-mono-num font-semibold text-slate-800 dark:text-slate-200">
                  {settings.lastEmailSummaryDate || 'لم يتم بعد'}
                </span>
              </span>
              {onSendTestEmailSummary && (
                <button
                  type="button"
                  data-testid="test-email-summary-btn"
                  disabled={!(draft.emailSummaryEnabled ?? false) || !draft.emailSummaryRecipient}
                  onClick={async () => {
                    const res = await onSendTestEmailSummary(draft);
                    setNotifStatusMsg(res.message);
                  }}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-[#1E3A5F] dark:border-sky-500 bg-white dark:bg-slate-900 px-3 py-1.5 text-[11px] font-semibold text-[#1E3A5F] dark:text-sky-300 hover:bg-slate-100 dark:hover:bg-slate-800 disabled:opacity-50"
                >
                  <Mail className="w-3.5 h-3.5" aria-hidden="true" />
                  إرسال بريد تجريبي الآن
                </button>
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
            إلغاء
          </button>
          <button
            type="submit"
            data-testid="save-settings-btn"
            className="rounded-lg bg-[#1E3A5F] px-5 py-2 text-xs font-semibold text-white hover:bg-[#162D4A]"
          >
            حفظ الإعدادات
          </button>
        </div>
      </form>
    </div>
  );
};

