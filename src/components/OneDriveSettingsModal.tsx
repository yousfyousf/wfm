import React, { useEffect, useState } from 'react';
import { X, FolderSync, Cloud, Bell } from 'lucide-react';
import type { OneDriveSettings } from '../utils/reportLogic';

interface OneDriveSettingsModalProps {
  isOpen: boolean;
  settings: OneDriveSettings;
  onClose: () => void;
  onSave: (next: OneDriveSettings) => void;
}

export const OneDriveSettingsModal: React.FC<OneDriveSettingsModalProps> = ({
  isOpen,
  settings,
  onClose,
  onSave,
}) => {
  const [draft, setDraft] = useState<OneDriveSettings>(settings);

  useEffect(() => {
    if (isOpen) {
      setDraft(settings);
    }
  }, [isOpen, settings]);

  if (!isOpen) return null;

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    onSave(draft);
    onClose();
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="onedrive-modal-title"
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/55 p-4"
    >
      <div className="w-full max-w-2xl max-h-[90vh] overflow-y-auto rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 shadow-xl">
        <div className="flex items-center justify-between px-5 py-4 border-b border-slate-200 dark:border-slate-800">
          <h2
            id="onedrive-modal-title"
            className="text-base font-bold text-slate-900 dark:text-slate-100"
          >
            إعدادات المزامنة مع OneDrive والتنبيهات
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

        <form onSubmit={handleSubmit} className="p-5 space-y-5">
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
            <div className="space-y-3 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50/60 dark:bg-slate-800/50 p-4">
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
          </div>

          <div className="flex items-center justify-end gap-2.5 pt-2 border-t border-slate-100 dark:border-slate-800">
            <button
              type="button"
              onClick={onClose}
              className="rounded-lg border border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-800 px-4 py-2 text-xs font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-700"
            >
              إلغاء
            </button>
            <button
              type="submit"
              className="rounded-lg bg-[#1E3A5F] px-5 py-2 text-xs font-semibold text-white hover:bg-[#162D4A]"
            >
              حفظ الإعدادات
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};
