import React, { useEffect, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import { Download, FileEdit, X } from 'lucide-react';
import { normalizeExportFilename } from '../utils/chartExport';

export interface PendingSaveFileRequest {
  title: string;
  defaultFilename: string;
  extension: string;
  allowImageFormatToggle?: boolean;
  onConfirm: (finalFilename: string, chosenExtension: string) => void | Promise<void>;
}

interface SaveFileAsModalProps {
  request: PendingSaveFileRequest | null;
  onClose: () => void;
}

export const SaveFileAsModal: React.FC<SaveFileAsModalProps> = ({
  request,
  onClose,
}) => {
  const [filename, setFilename] = useState<string>('');
  const [extension, setExtension] = useState<string>('xlsx');
  const [busy, setBusy] = useState<boolean>(false);
  const [errorMsg, setErrorMsg] = useState<string>('');

  useEffect(() => {
    if (request) {
      const ext = request.extension.replace(/^\./, '').toLowerCase();
      setExtension(ext);
      const stripped = request.defaultFilename.replace(/\.[^.]+$/, '');
      setFilename(stripped);
      setBusy(false);
      setErrorMsg('');
    }
  }, [request]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!request || busy) return;
    const baseDefault = request.defaultFilename.replace(/\.[^.]+$/, '');
    const finalName = normalizeExportFilename(filename, baseDefault, extension);
    setBusy(true);
    setErrorMsg('');
    try {
      await request.onConfirm(finalName, extension);
      onClose();
    } catch (err) {
      setErrorMsg(
        err instanceof Error ? err.message : 'تعذر حفظ الملف، حاول مرة أخرى.'
      );
    } finally {
      setBusy(false);
    }
  };

  return (
    <AnimatePresence>
      {request && (
        <motion.div
          key="save-file-as-overlay"
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          transition={{ duration: 0.16 }}
          role="dialog"
          aria-modal="true"
          aria-labelledby="save-file-as-title"
          data-testid="save-file-as-modal"
          className="fixed inset-0 z-[70] flex items-center justify-center bg-slate-900/60 p-4"
          onClick={onClose}
        >
          <motion.div
            initial={{ opacity: 0, scale: 0.95, y: 10 }}
            animate={{ opacity: 1, scale: 1, y: 0 }}
            exit={{ opacity: 0, scale: 0.96, y: 6 }}
            transition={{ duration: 0.18, ease: [0.22, 1, 0.36, 1] }}
            className="w-full max-w-md rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 p-5 shadow-2xl space-y-4"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between gap-2 pb-3 border-b border-slate-100 dark:border-slate-800">
              <div className="flex items-center gap-2">
                <div className="flex items-center justify-center w-8 h-8 rounded-lg bg-[#1E3A5F] text-white">
                  <FileEdit className="w-4 h-4" />
                </div>
                <div>
                  <h3
                    id="save-file-as-title"
                    className="text-sm font-bold text-slate-900 dark:text-slate-100"
                  >
                    {request.title || 'تسمية الملف قبل الحفظ'}
                  </h3>
                  <p className="text-[11px] text-slate-500 dark:text-slate-400">
                    يمكنك تعديل اسم الملف كيفما تشاء قبل تنزيله.
                  </p>
                </div>
              </div>
              <button
                type="button"
                aria-label="إغلاق نافذة حفظ الملف"
                onClick={onClose}
                className="p-1.5 rounded-lg text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <form onSubmit={handleSubmit} className="space-y-4">
              {request.allowImageFormatToggle && (
                <div>
                  <span className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5">
                    صيغة الصورة
                  </span>
                  <div className="inline-flex items-center p-1 bg-slate-100 dark:bg-slate-800 rounded-lg gap-1">
                    {(['png', 'jpeg'] as const).map((fmt) => (
                      <button
                        key={fmt}
                        type="button"
                        data-testid={`save-format-${fmt}`}
                        onClick={() => setExtension(fmt)}
                        className={`px-3 py-1 text-xs font-bold uppercase rounded-md transition-colors ${
                          extension === fmt
                            ? 'bg-white dark:bg-slate-700 text-[#1E3A5F] dark:text-sky-300 shadow-xs'
                            : 'text-slate-600 dark:text-slate-400'
                        }`}
                      >
                        {fmt}
                      </button>
                    ))}
                  </div>
                </div>
              )}

              <div>
                <label
                  htmlFor="custom-export-filename-input"
                  className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5"
                >
                  اسم الملف
                </label>
                <div className="flex items-center gap-2">
                  <input
                    id="custom-export-filename-input"
                    data-testid="custom-export-filename-input"
                    type="text"
                    autoFocus
                    value={filename}
                    onChange={(e) => setFilename(e.target.value)}
                    placeholder="أدخل اسم الملف..."
                    className="flex-1 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-3 py-2 text-sm text-slate-900 dark:text-slate-100 focus:border-[#1E3A5F] dark:focus:border-sky-500 focus:outline-none focus:ring-2 focus:ring-[#1E3A5F]/15"
                  />
                  <span
                    dir="ltr"
                    className="rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 px-2.5 py-2 text-xs font-mono font-bold text-slate-600 dark:text-slate-300"
                  >
                    .{extension}
                  </span>
                </div>
              </div>

              {errorMsg && (
                <p
                  role="alert"
                  className="rounded-lg border border-red-200 dark:border-red-900/60 bg-red-50 dark:bg-red-950/40 px-3 py-2 text-xs font-semibold text-red-700 dark:text-red-300"
                >
                  {errorMsg}
                </p>
              )}

              <div className="flex items-center justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={onClose}
                  className="rounded-lg border border-slate-300 dark:border-slate-700 px-3.5 py-2 text-xs font-semibold text-slate-700 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800"
                >
                  إلغاء
                </button>
                <button
                  type="submit"
                  disabled={busy}
                  data-testid="confirm-save-file-as-btn"
                  className="inline-flex items-center gap-1.5 rounded-lg bg-[#1E3A5F] px-4 py-2 text-xs font-bold text-white hover:bg-[#162D4A] disabled:opacity-60 transition-colors"
                >
                  <Download className="w-3.5 h-3.5" />
                  {busy ? 'جاري التجهيز...' : 'حفظ وتنزيل'}
                </button>
              </div>
            </form>
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  );
};
