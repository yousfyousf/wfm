import React, { useEffect, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import {
  ArrowDownToLine,
  CheckCircle2,
  Smartphone,
  Monitor,
  Sparkles,
  X,
  RefreshCw,
  AlertTriangle,
  CalendarDays,
  HardDrive,
  Loader2,
  Ban,
} from 'lucide-react';
import {
  cleanReleaseNotes,
  compareSemver,
  formatReleaseAssetSize,
  formatReleaseDate,
  formatUpdateCheckedAt,
  formatUpdateEta,
  formatUpdateSpeed,
  pauseActiveUpdateDownload,
  performInAppUpdate,
  resumeActiveUpdateDownload,
  getUpdateChannelPreference,
  saveUpdateChannelPreference,
  skipAppUpdateVersion,
  type AppUpdateCheckResult,
  type InAppUpdateProgress,
  type UpdateChannel,
} from '../utils/operatorProfile';
import { getAppDownloadLinks } from '../utils/runtimeEnv';
import { useLanguage } from '../utils/i18n';

interface AppUpdateModalProps {
  isOpen: boolean;
  updateInfo: AppUpdateCheckResult | null;
  isChecking?: boolean;
  onClose: () => void;
  onCheckAgain?: () => Promise<void> | void;
  onRunInAppUpdate?: () => Promise<void>;
  onCancelInAppUpdate?: () => void;
  updatingInApp?: boolean;
  updateProgress?: InAppUpdateProgress | null;
  updateError?: string | null;
}

export const AppUpdateModal: React.FC<AppUpdateModalProps> = ({
  isOpen,
  updateInfo,
  isChecking = false,
  onClose,
  onCheckAgain,
  onRunInAppUpdate,
  onCancelInAppUpdate,
  updatingInApp: externalUpdating,
  updateProgress: externalProgress,
  updateError: externalError,
}) => {
  const { language, isRtl } = useLanguage();
  const isEn = language === 'en';
  const [localUpdating, setLocalUpdating] = useState(false);
  const [localProgress, setLocalProgress] = useState<InAppUpdateProgress | null>(null);
  const [localError, setLocalError] = useState<string | null>(null);
  const [isPaused, setIsPaused] = useState(false);
  const [updateChannel, setUpdateChannel] = useState<UpdateChannel>(() => getUpdateChannelPreference());

  useEffect(() => {
    if (isOpen) {
      setLocalError(null);
      setUpdateChannel(getUpdateChannelPreference());
      if (!externalUpdating) setLocalProgress(null);
    }
  }, [isOpen, externalUpdating]);

  useEffect(() => {
    if (!isOpen) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [isOpen, onClose]);

  const isUpdating = externalUpdating ?? localUpdating;
  const progress = externalProgress ?? localProgress;
  const errorMsg = externalError ?? localError;

  const handleChannelChange = (channel: UpdateChannel) => {
    if (isUpdating || isChecking || channel === updateChannel) return;
    setUpdateChannel(channel);
    saveUpdateChannelPreference(channel);
    if (onCheckAgain) void onCheckAgain();
  };

  const links = getAppDownloadLinks();
  const isHttpUrl = (val?: string) => Boolean(val && /^https?:\/\//i.test(val));
  const exeUrl = isHttpUrl(updateInfo?.exeDownloadUrl)
    ? updateInfo!.exeDownloadUrl
    : links.external
    ? links.exe
    : updateInfo?.exeDownloadUrl || links.exe;
  const apkUrl = isHttpUrl(updateInfo?.apkDownloadUrl)
    ? updateInfo!.apkDownloadUrl
    : links.external
    ? links.apk
    : updateInfo?.apkDownloadUrl || links.apk;
  const exeLinkProps =
    links.external || isHttpUrl(exeUrl)
      ? { target: '_blank', rel: 'noopener noreferrer' }
      : {};
  const apkLinkProps =
    links.external || isHttpUrl(apkUrl)
      ? { target: '_blank', rel: 'noopener noreferrer' }
      : {};

  const isAndroidRuntime =
    typeof navigator !== 'undefined' && /android/i.test(navigator.userAgent);
  const exeSizeText = formatReleaseAssetSize(updateInfo?.exeSizeBytes, language);
  const apkSizeText = formatReleaseAssetSize(updateInfo?.apkSizeBytes, language);
  const primaryPlatformSizeText = isAndroidRuntime
    ? apkSizeText || exeSizeText
    : exeSizeText || apkSizeText;
  const formattedPublishedDate = formatReleaseDate(
    updateInfo?.publishedAt || updateInfo?.publishedDate,
    language
  );
  const formattedLocalDate = updateInfo?.localPublishedDate
    ? formatReleaseDate(updateInfo.localPublishedDate, language)
    : null;

  const handleInstallClick = async () => {
    if (isUpdating || isChecking || !updateInfo) return;
    if (onRunInAppUpdate) {
      await onRunInAppUpdate();
      return;
    }
    setLocalUpdating(true);
    setLocalError(null);
    try {
      const outcome = await performInAppUpdate(updateInfo, (p) => {
        setLocalProgress(p);
      });
      if (!outcome.ok) {
        setLocalError(outcome.message);
        setLocalUpdating(false);
      }
    } catch (err) {
      setLocalError(
        err instanceof Error
          ? err.message
          : isEn
          ? 'Failed to execute in-app update.'
          : 'تعذر تنفيذ التحديث داخل البرنامج.'
      );
      setLocalUpdating(false);
    }
  };

  // Safety net: never claim "up to date" when GitHub's version is actually
  // newer than the installed one, whatever hasUpdate says (a previously
  // skipped version or a stale result used to hide the install button
  // while showing current v2.0.40 vs GitHub v2.0.45).
  const hasUpdate = Boolean(
    updateInfo &&
      (updateInfo.hasUpdate ||
        compareSemver(updateInfo.currentVersion, updateInfo.latestVersion) > 0 ||
        (compareSemver(updateInfo.currentVersion, updateInfo.latestVersion) === 0 &&
          updateInfo.updateReason === 'newer_publish_date'))
  );
  const isSameVersionNewerDate =
    hasUpdate && updateInfo?.updateReason === 'newer_publish_date';

  return (
    <AnimatePresence>
      {isOpen && (updateInfo || isChecking) && (
        <motion.div
          key="app-update-modal-overlay"
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          transition={{ duration: 0.2 }}
          dir={isRtl ? 'rtl' : 'ltr'}
          role="dialog"
          aria-modal="true"
          aria-labelledby="app-update-modal-title"
          data-testid="app-update-modal"
          className="fixed inset-0 z-[60] flex items-center justify-center bg-slate-900/60 backdrop-blur-xs p-4"
        >
          <motion.div
            initial={{ opacity: 0, scale: 0.94, y: 14 }}
            animate={{ opacity: 1, scale: 1, y: 0 }}
            exit={{ opacity: 0, scale: 0.95, y: 10 }}
            transition={{ duration: 0.22, ease: [0.22, 1, 0.36, 1] }}
            className="w-full max-w-lg rounded-2xl glass-surface border border-slate-200 dark:border-slate-700/80 shadow-2xl overflow-hidden"
          >
            <div
              className={`px-5 py-4 text-white flex items-center justify-between ${
                isChecking
                  ? 'bg-gradient-to-r from-[#1E3A5F] to-sky-800'
                  : hasUpdate
                  ? 'bg-gradient-to-r from-[#1E3A5F] to-emerald-800'
                  : 'bg-gradient-to-r from-[#1E3A5F] to-slate-800'
              }`}
            >
              <div className="flex items-center gap-3">
                <div className="w-10 h-10 rounded-xl bg-white/15 border border-white/25 flex items-center justify-center shrink-0">
                  {isChecking ? (
                    <Loader2 className="w-5 h-5 text-sky-200 animate-spin" aria-hidden="true" />
                  ) : hasUpdate ? (
                    <Sparkles className="w-5 h-5 text-amber-300" aria-hidden="true" />
                  ) : (
                    <CheckCircle2 className="w-5 h-5 text-emerald-300" aria-hidden="true" />
                  )}
                </div>
                <div>
                  <h2 id="app-update-modal-title" className="text-base font-bold text-white">
                    {isChecking
                      ? isEn
                        ? 'Checking for Updates...'
                        : 'جاري التحقق من توفر التحديثات...'
                      : hasUpdate
                      ? isSameVersionNewerDate
                        ? isEn
                          ? 'Newer Release Build Available!'
                          : 'يتوفر تحديث أحدث بنفس الإصدار (بتاريخ نشر جديد)!'
                        : isEn
                        ? 'New Software Update Available!'
                        : 'يتوفر إصدار جديد من البرنامج!'
                      : isEn
                      ? 'Up to Date — No Pending Updates'
                      : 'البرنامج محدث — لا توجد تحديثات جديدة'}
                  </h2>
                  <p className="text-xs text-sky-100 mt-0.5 font-mono-num">
                    {isChecking
                      ? isEn
                        ? 'Comparing version & publish date against GitHub...'
                        : 'جاري مقارنة رقم الإصدار وتاريخ النشر مع GitHub...'
                      : hasUpdate
                      ? isSameVersionNewerDate
                        ? `v${updateInfo?.currentVersion} (${formattedLocalDate || '—'} → ${formattedPublishedDate})`
                        : `v${updateInfo?.currentVersion} → v${updateInfo?.latestVersion}`
                      : isEn
                      ? `Current: v${updateInfo?.currentVersion || '—'} · GitHub: v${updateInfo?.latestVersion || '—'}`
                      : `النسخة الحالية: v${updateInfo?.currentVersion || '—'} · على GitHub: v${updateInfo?.latestVersion || '—'}`}
                  </p>
                </div>
              </div>
              <button
                type="button"
                aria-label={isEn ? 'Close update modal' : 'إغلاق نافذة التحديث'}
                onClick={onClose}
                className="p-1.5 rounded-lg text-white/80 hover:text-white hover:bg-white/10 transition-colors disabled:opacity-40 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="p-5 space-y-4">
              <div className="rounded-xl border border-slate-200 dark:border-slate-700 bg-white/70 dark:bg-slate-900/40 p-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="text-xs font-bold text-slate-800 dark:text-slate-100">
                    {isEn ? 'Update channel' : 'قناة التحديث'}
                  </span>
                  <div className="inline-flex rounded-lg bg-slate-100 dark:bg-slate-800 p-1" role="group" aria-label={isEn ? 'Update channel' : 'قناة التحديث'}>
                    <button
                      type="button"
                      data-testid="update-channel-stable"
                      aria-pressed={updateChannel === 'stable'}
                      disabled={isUpdating || isChecking}
                      onClick={() => handleChannelChange('stable')}
                      className={`rounded-md px-3 py-1.5 text-[11px] font-semibold transition-colors disabled:opacity-60 ${updateChannel === 'stable' ? 'bg-white dark:bg-slate-700 text-sky-800 dark:text-sky-200 shadow-sm' : 'text-slate-600 dark:text-slate-300'}`}
                    >
                      {isEn ? 'Stable' : 'مستقرة'}
                    </button>
                    <button
                      type="button"
                      data-testid="update-channel-preview"
                      aria-pressed={updateChannel === 'preview'}
                      disabled={isUpdating || isChecking}
                      onClick={() => handleChannelChange('preview')}
                      className={`rounded-md px-3 py-1.5 text-[11px] font-semibold transition-colors disabled:opacity-60 ${updateChannel === 'preview' ? 'bg-white dark:bg-slate-700 text-amber-800 dark:text-amber-200 shadow-sm' : 'text-slate-600 dark:text-slate-300'}`}
                    >
                      {isEn ? 'Beta / Preview' : 'تجريبية / معاينة'}
                    </button>
                  </div>
                </div>
                <p className="mt-2 text-[10px] leading-relaxed text-slate-500 dark:text-slate-400">
                  {updateChannel === 'preview'
                    ? isEn
                      ? 'Preview builds may be unfinished. Only GitHub prereleases are checked.'
                      : 'قد تكون إصدارات المعاينة غير مكتملة؛ سيُفحص فقط ما نُشر كإصدار تجريبي.'
                    : isEn
                    ? 'Stable checks only published stable releases.'
                    : 'يفحص هذا الخيار الإصدارات المستقرة المنشورة فقط.'}
                  {' · '}
                  <a
                    href="https://github.com/yousfyousf/wfm/releases?q=is%3Aprerelease"
                    target="_blank"
                    rel="noopener noreferrer"
                    className="font-semibold text-sky-700 dark:text-sky-300 underline underline-offset-2"
                  >
                    {isEn ? 'Preview releases' : 'إصدارات المعاينة'}
                  </a>
                </p>
              </div>
              {isChecking && !updateInfo ? (
                <div
                  data-testid="update-modal-checking-state"
                  className="rounded-xl border border-sky-200 dark:border-sky-800 bg-sky-50/70 dark:bg-sky-950/30 p-5 flex flex-col items-center justify-center gap-3 text-center"
                >
                  <Loader2 className="w-7 h-7 text-sky-600 dark:text-sky-400 animate-spin" />
                  <p className="text-xs font-semibold text-slate-700 dark:text-slate-200">
                    {isEn
                      ? 'Fetching latest GitHub Release & version.json timestamps...'
                      : 'جاري فحص أحدث حزمة منشورة وتاريخ النشر في مستودع GitHub...'}
                  </p>
                </div>
              ) : updateInfo ? (
                <>
                  <div
                    className={`rounded-xl border p-3.5 space-y-2.5 ${
                      hasUpdate
                        ? 'border-emerald-200 dark:border-emerald-900/60 bg-emerald-50/70 dark:bg-emerald-950/30'
                        : 'border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-800/40'
                    }`}
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2 text-xs font-bold text-slate-900 dark:text-slate-100">
                      <div className="flex items-center gap-1.5">
                        <CheckCircle2
                          className={`w-4 h-4 shrink-0 ${
                            hasUpdate ? 'text-amber-500' : 'text-emerald-500'
                          }`}
                        />
                        <span dir="auto">{updateInfo.releaseTitle}</span>
                      </div>
                      {hasUpdate && (
                        <span
                          data-testid="update-modal-reason-badge"
                          className={`text-[10px] font-semibold px-2 py-0.5 rounded-md ${
                            isSameVersionNewerDate
                              ? 'bg-sky-500/15 text-sky-700 dark:text-sky-300 border border-sky-400/30'
                              : 'bg-amber-500/15 text-amber-800 dark:text-amber-300 border border-amber-400/30'
                          }`}
                        >
                          {isSameVersionNewerDate
                            ? isEn
                              ? 'Newer publish date'
                              : 'تاريخ نشر أحدث'
                            : isEn
                            ? 'Newer version'
                            : 'إصدار أحدث'}
                        </span>
                      )}
                    </div>
                    <div
                      data-testid="update-modal-release-notes"
                      className="max-h-36 overflow-y-auto overscroll-contain rounded-lg bg-white/60 dark:bg-slate-900/50 border border-slate-200/70 dark:border-slate-700/60 px-3 py-2"
                    >
                      <p dir="auto" className="text-xs text-slate-700 dark:text-slate-300 leading-relaxed whitespace-pre-line">
                        {cleanReleaseNotes(updateInfo.releaseNotes) ||
                          (isEn ? 'No release notes published.' : 'لا ملاحظات إصدار منشورة.')}
                      </p>
                    </div>
                    {(updateInfo.exeSha256 || updateInfo.apkSha256 || primaryPlatformSizeText) && (
                      <p data-testid="update-modal-verification" className="flex items-center gap-1.5 text-[10px] font-semibold text-emerald-700 dark:text-emerald-300">
                        <CheckCircle2 className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                        {updateInfo.exeSha256 || updateInfo.apkSha256
                          ? isEn
                            ? 'Verified download: real size + SHA-256 fingerprint from GitHub are checked before installing. Partial downloads resume automatically.'
                            : 'تنزيل موثّق: يُتحقق من الحجم الحقيقي وبصمة SHA-256 من GitHub قبل التثبيت، والتنزيل الجزئي يُستكمل تلقائياً.'
                          : isEn
                          ? 'Real package size from GitHub; partial downloads resume automatically on slow connections.'
                          : 'الحجم الحقيقي من GitHub؛ والتنزيل الجزئي يُستكمل تلقائياً عند ضعف الاتصال.'}
                      </p>
                    )}

                    <div className="pt-2 border-t border-slate-200 dark:border-slate-700/60 grid grid-cols-2 sm:grid-cols-3 gap-2 text-[11px] font-mono-num">
                      <div className="bg-white/90 dark:bg-slate-900/90 p-2 rounded-lg border border-slate-200 dark:border-slate-700">
                        <span className="text-slate-500 block text-[10px]">
                          {isEn ? 'Installed Version' : 'الإصدار المثبت:'}
                        </span>
                        <strong
                          data-testid="update-modal-current-version"
                          className="text-slate-800 dark:text-slate-200 text-xs block"
                        >
                          v{updateInfo.currentVersion}
                        </strong>
                        {formattedLocalDate && (
                          <span
                            data-testid="update-modal-local-date"
                            className="text-[10px] text-slate-400 block mt-0.5"
                          >
                            {formattedLocalDate}
                          </span>
                        )}
                      </div>

                      <div className="bg-white/90 dark:bg-slate-900/90 p-2 rounded-lg border border-slate-200 dark:border-slate-700">
                        <span className="text-slate-500 block text-[10px]">
                          {isEn ? 'GitHub Release' : 'الإصدار المتاح:'}
                        </span>
                        <strong
                          data-testid="update-modal-latest-version"
                          className={`text-xs block ${
                            hasUpdate
                              ? 'text-amber-600 dark:text-amber-400'
                              : 'text-slate-800 dark:text-slate-200'
                          }`}
                        >
                          v{updateInfo.latestVersion}
                        </strong>
                        <span
                          data-testid="update-modal-release-date"
                          className="inline-flex items-center gap-1 text-[10px] text-slate-500 dark:text-slate-400 mt-0.5"
                        >
                          <CalendarDays className="w-3 h-3 opacity-75" />
                          {formattedPublishedDate}
                        </span>
                      </div>

                      <div className="col-span-2 sm:col-span-1 bg-white/90 dark:bg-slate-900/90 p-2 rounded-lg border border-slate-200 dark:border-slate-700">
                        <span className="text-slate-500 block text-[10px]">
                          {isEn ? 'Package Size' : 'حجم التحديث:'}
                        </span>
                        <strong
                          data-testid="update-modal-package-size"
                          className="inline-flex items-center gap-1 text-slate-800 dark:text-slate-200 text-xs mt-0.5"
                        >
                          <HardDrive className="w-3 h-3 opacity-75" />
                          {primaryPlatformSizeText ||
                            (isEn ? 'Unavailable' : 'غير متوفر من المستودع')}
                        </strong>
                        {(exeSizeText || apkSizeText) && (
                          <span className="block text-[10px] text-slate-400 mt-0.5 truncate">
                            {exeSizeText ? `EXE: ${exeSizeText}` : ''}
                            {exeSizeText && apkSizeText ? ' · ' : ''}
                            {apkSizeText ? `APK: ${apkSizeText}` : ''}
                          </span>
                        )}
                      </div>
                    </div>

                    <div className="text-[10px] text-slate-500 dark:text-slate-400 font-mono-num flex flex-wrap items-center justify-between gap-2 pt-0.5">
                      <span>
                        {isEn ? 'Last checked:' : 'آخر فحص:'} {formatUpdateCheckedAt(updateInfo.checkedAt, language)}
                      </span>
                      {updateInfo.commitSha && <span>#{updateInfo.commitSha}</span>}
                    </div>
                    <p className="text-[10px] text-slate-400 dark:text-slate-500">
                      {isEn
                        ? 'Quiet automatic check runs in the background (every ~20 min, ~45 min in low-spec mode) and only notifies when a newer release exists.'
                        : 'فحص تلقائي هادئ في الخلفية (كل ~20 دقيقة، و~45 دقيقة في وضع الأجهزة الضعيفة) ولا ينبّه إلا عند وجود إصدار أحدث.'}
                    </p>
                  </div>

                  {hasUpdate ? (
                    <div className="space-y-2.5">
                      <button
                        type="button"
                        data-testid="in-app-update-now-btn"
                        disabled={isUpdating || isChecking}
                        onClick={() => {
                          void handleInstallClick();
                        }}
                        className="w-full inline-flex items-center justify-center gap-2 rounded-xl bg-emerald-700 hover:bg-emerald-800 px-4 py-3 text-sm font-bold text-white transition-colors shadow-sm disabled:opacity-70 cursor-pointer"
                      >
                        <RefreshCw
                          className={`w-4 h-4 ${isUpdating ? 'animate-spin' : ''}`}
                          aria-hidden="true"
                        />
                        <span>
                          {isUpdating
                            ? isEn
                              ? 'Installing Update...'
                              : 'جاري التحديث داخل البرنامج...'
                            : isEn
                            ? `Install Update (v${updateInfo.latestVersion})`
                            : `تثبيت التحديث الآن (v${updateInfo.latestVersion}) داخل البرنامج`}
                        </span>
                      </button>

                      {progress && (
                        <div
                          data-testid="in-app-update-progress"
                          className="rounded-lg border border-sky-200 dark:border-sky-800 bg-sky-50/80 dark:bg-sky-950/40 p-2.5 space-y-1.5"
                        >
                          <div className="flex items-center justify-between gap-2 text-[11px] font-semibold text-sky-900 dark:text-sky-200">
                            <span dir="auto">{progress.message}</span>
                            <div className="flex items-center gap-2 shrink-0">
                              <span className="font-mono-num">{progress.percent}%</span>
                              {isUpdating && onCancelInAppUpdate && (
                                <button
                                  type="button"
                                  data-testid="in-app-update-cancel-btn"
                                  onClick={onCancelInAppUpdate}
                                  className="inline-flex items-center gap-1 rounded px-2 py-0.5 text-[10px] font-bold bg-rose-500/15 text-rose-700 dark:text-rose-300 hover:bg-rose-500/25 cursor-pointer"
                                >
                                  <Ban className="w-3 h-3" />
                                  {isEn ? 'Cancel' : 'إلغاء'}
                                </button>
                              )}
                            </div>
                          </div>
                          {progress.totalBytes ? (
                            <div data-testid="in-app-update-progress-detail" className="text-[10px] font-mono-num text-sky-800 dark:text-sky-300">
                              {formatReleaseAssetSize(progress.receivedBytes, language)} / {formatReleaseAssetSize(progress.totalBytes, language)}
                              {progress.totalBytes > (progress.receivedBytes || 0)
                                ? ` · ${isEn ? 'remaining' : 'المتبقي'} ${formatReleaseAssetSize(progress.totalBytes - (progress.receivedBytes || 0), language)}`
                                : ''}
                              {formatUpdateSpeed(progress.speedBytesPerSec, language) ? ` · ${formatUpdateSpeed(progress.speedBytesPerSec, language)}` : ''}
                              {formatUpdateEta(progress.etaSeconds, language) ? ` · ${formatUpdateEta(progress.etaSeconds, language)}` : ''}
                              {isPaused ? ` · ${isEn ? 'Paused' : 'موقوف مؤقتاً — الجزء المنزّل محفوظ'}` : ''}
                            </div>
                          ) : null}
                          {isUpdating && (
                            <div className="flex flex-wrap items-center gap-2">
                              {!isPaused ? (
                                <button type="button" data-testid="in-app-update-pause-btn" onClick={() => { if (pauseActiveUpdateDownload()) setIsPaused(true); }} className="rounded px-2.5 py-1 text-[10px] font-bold bg-amber-500/15 text-amber-700 dark:text-amber-300 cursor-pointer">{isEn ? 'Pause' : 'إيقاف مؤقت'}</button>
                              ) : (
                                <button type="button" data-testid="in-app-update-resume-btn" onClick={() => { if (resumeActiveUpdateDownload()) setIsPaused(false); }} className="rounded px-2.5 py-1 text-[10px] font-bold bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 cursor-pointer">{isEn ? 'Resume' : 'استئناف'}</button>
                              )}
                              <span className="text-[10px] text-sky-700 dark:text-sky-300">{isEn ? 'You can close this window; the download continues.' : 'يمكنك إغلاق النافذة وسيستمر التنزيل في الخلفية.'}</span>
                            </div>
                          )}
                          <div className="h-1.5 w-full rounded-full bg-sky-200 dark:bg-sky-900 overflow-hidden">
                            <div
                              className="h-full bg-emerald-600 transition-all duration-200"
                              style={{ width: `${Math.max(5, Math.min(100, progress.percent))}%` }}
                            />
                          </div>
                        </div>
                      )}

                      {errorMsg && (
                        <div
                          role="alert"
                          className="flex items-center gap-2 rounded-lg border border-red-200 dark:border-red-900/60 bg-red-50 dark:bg-red-950/40 px-3 py-2 text-xs font-semibold text-red-700 dark:text-red-300"
                        >
                          <AlertTriangle className="w-4 h-4 shrink-0" />
                          <span dir="auto">{errorMsg}</span>
                        </div>
                      )}
                    </div>
                  ) : (
                    <div className="rounded-xl border border-emerald-200 dark:border-emerald-800 bg-emerald-50/50 dark:bg-emerald-950/30 p-3 flex items-center gap-2.5 text-xs text-emerald-900 dark:text-emerald-200 font-semibold">
                      <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
                      <span>
                        {isEn
                          ? 'You are running the latest release from GitHub.'
                          : 'البرنامج محدث بالكامل وفق أحدث إصدار وتاريخ نشر متاح على GitHub.'}
                      </span>
                    </div>
                  )}

                  {hasUpdate && (
                    <div className="pt-1 border-t border-slate-100 dark:border-slate-800">
                      <div className="text-[11px] font-semibold text-slate-500 dark:text-slate-400 mb-2">
                        {isEn
                          ? 'Or download standalone installers:'
                          : 'أو تحميل الحزم يدوياً للأجهزة الأخرى:'}
                      </div>
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                        <a
                          href={exeUrl}
                          {...exeLinkProps}
                          data-testid="update-modal-download-exe"
                          className="inline-flex items-center justify-center gap-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 px-3 py-2 text-xs font-semibold text-slate-800 dark:text-slate-100 hover:bg-slate-100 dark:hover:bg-slate-700 transition-colors"
                        >
                          <Monitor className="w-3.5 h-3.5" aria-hidden="true" />
                          <span>
                            {isEn ? 'Windows (EXE)' : 'تنزيل ويندوز (EXE)'}
                            {exeSizeText ? ` · ${exeSizeText}` : ''}
                          </span>
                          <ArrowDownToLine className="w-3 h-3 opacity-70" />
                        </a>

                        <a
                          href={apkUrl}
                          {...apkLinkProps}
                          data-testid="update-modal-download-apk"
                          className="inline-flex items-center justify-center gap-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 px-3 py-2 text-xs font-semibold text-slate-800 dark:text-slate-100 hover:bg-slate-100 dark:hover:bg-slate-700 transition-colors"
                        >
                          <Smartphone className="w-3.5 h-3.5" aria-hidden="true" />
                          <span>
                            {isEn ? 'Android (APK)' : 'تنزيل أندرويد (APK)'}
                            {apkSizeText ? ` · ${apkSizeText}` : ''}
                          </span>
                          <ArrowDownToLine className="w-3 h-3 opacity-70" />
                        </a>
                      </div>
                    </div>
                  )}

                  <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                    {onCheckAgain ? (
                      <button
                        type="button"
                        data-testid="update-modal-recheck-btn"
                        disabled={isUpdating || isChecking}
                        onClick={() => {
                          void onCheckAgain();
                        }}
                        className="inline-flex items-center gap-1.5 rounded-lg border border-sky-300/70 dark:border-sky-700 bg-sky-50/70 dark:bg-sky-950/40 px-3 py-2 text-xs font-semibold text-sky-800 dark:text-sky-200 hover:bg-sky-100 dark:hover:bg-sky-900/50 transition-colors disabled:opacity-50 cursor-pointer"
                      >
                        <RefreshCw className={`w-3.5 h-3.5 ${isChecking ? 'animate-spin' : ''}`} />
                        <span>{isEn ? 'Check Again' : 'إعادة الفحص الآن'}</span>
                      </button>
                    ) : (
                      <span />
                    )}

                    <div className="flex items-center gap-2">
                      {hasUpdate && (
                        <button
                          type="button"
                          disabled={isUpdating}
                          onClick={() => {
                            if (updateInfo?.latestVersion) {
                              skipAppUpdateVersion(updateInfo.latestVersion);
                            }
                            onClose();
                          }}
                          className="rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-100 dark:bg-slate-800 px-3 py-2 text-xs font-semibold text-slate-700 dark:text-slate-300 hover:bg-slate-200 dark:hover:bg-slate-700 transition-colors disabled:opacity-50 cursor-pointer"
                        >
                          {isEn ? 'Skip Version' : 'تخطي هذا الإصدار'}
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={onClose}
                        className="rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-4 py-2 text-xs font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-700 transition-colors disabled:opacity-50 cursor-pointer"
                      >
                        {hasUpdate
                          ? isEn
                            ? 'Later'
                            : 'لاحقاً'
                          : isEn
                          ? 'Close'
                          : 'إغلاق'}
                      </button>
                    </div>
                  </div>
                </>
              ) : null}
            </div>
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  );
};
