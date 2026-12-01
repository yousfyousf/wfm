import React from 'react';
import { AnimatePresence, motion } from 'motion/react';
import { ArrowDownToLine, CheckCircle2, Smartphone, Monitor, Sparkles, X } from 'lucide-react';
import type { AppUpdateCheckResult } from '../utils/operatorProfile';
import { getAppDownloadLinks } from '../utils/runtimeEnv';

interface AppUpdateModalProps {
  isOpen: boolean;
  updateInfo: AppUpdateCheckResult | null;
  onClose: () => void;
}

export const AppUpdateModal: React.FC<AppUpdateModalProps> = ({
  isOpen,
  updateInfo,
  onClose,
}) => {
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

  return (
    <AnimatePresence>
      {isOpen && updateInfo && (
        <motion.div
          key="app-update-modal-overlay"
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          transition={{ duration: 0.2 }}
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
            className="w-full max-w-lg rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 shadow-2xl overflow-hidden"
          >
            <div className="bg-gradient-to-r from-[#1E3A5F] to-emerald-800 px-5 py-4 text-white flex items-center justify-between">
              <div className="flex items-center gap-3">
                <div className="w-10 h-10 rounded-xl bg-white/15 border border-white/25 flex items-center justify-center shrink-0">
                  <Sparkles className="w-5 h-5 text-amber-300" aria-hidden="true" />
                </div>
                <div>
                  <h2 id="app-update-modal-title" className="text-base font-bold text-white">
                    يتوفر إصدار جديد من البرنامج!
                  </h2>
                  <p className="text-xs text-sky-100 mt-0.5 font-mono-num">
                    v{updateInfo.currentVersion} ← v{updateInfo.latestVersion}
                  </p>
                </div>
              </div>
              <button
                type="button"
                aria-label="إغلاق نافذة التحديث"
                onClick={onClose}
                className="p-1.5 rounded-lg text-white/80 hover:text-white hover:bg-white/10 transition-colors"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="p-5 space-y-4">
              <div className="rounded-xl border border-emerald-200 dark:border-emerald-900/60 bg-emerald-50/70 dark:bg-emerald-950/30 p-3.5 space-y-1.5">
                <div className="flex items-center gap-1.5 text-xs font-bold text-emerald-900 dark:text-emerald-200">
                  <CheckCircle2 className="w-4 h-4 text-emerald-600 dark:text-emerald-400" />
                  <span>{updateInfo.releaseTitle}</span>
                </div>
                <p className="text-xs text-slate-700 dark:text-slate-300 leading-relaxed whitespace-pre-line">
                  {updateInfo.releaseNotes}
                </p>
                <p className="text-[11px] text-slate-500 dark:text-slate-400 font-mono-num pt-1">
                  تاريخ النشر: {updateInfo.publishedDate}
                  {updateInfo.commitSha ? ` · ${updateInfo.commitSha}` : ''}
                </p>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <a
                  href={exeUrl}
                  {...exeLinkProps}
                  data-testid="update-modal-download-exe"
                  className="inline-flex items-center justify-center gap-2 rounded-xl bg-[#1E3A5F] px-4 py-2.5 text-xs font-bold text-white hover:bg-[#162D4A] transition-colors shadow-xs"
                >
                  <Monitor className="w-4 h-4" aria-hidden="true" />
                  <span>تحميل نسخة ويندوز (EXE)</span>
                  <ArrowDownToLine className="w-3.5 h-3.5 opacity-80" />
                </a>

                <a
                  href={apkUrl}
                  {...apkLinkProps}
                  data-testid="update-modal-download-apk"
                  className="inline-flex items-center justify-center gap-2 rounded-xl bg-emerald-700 px-4 py-2.5 text-xs font-bold text-white hover:bg-emerald-800 transition-colors shadow-xs"
                >
                  <Smartphone className="w-4 h-4" aria-hidden="true" />
                  <span>تحميل نسخة أندرويد (APK)</span>
                  <ArrowDownToLine className="w-3.5 h-3.5 opacity-80" />
                </a>
              </div>

              <div className="flex items-center justify-end gap-2 pt-1">
                <button
                  type="button"
                  onClick={onClose}
                  className="rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-4 py-2 text-xs font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-700 transition-colors"
                >
                  لاحقاً
                </button>
              </div>
            </div>
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  );
};
