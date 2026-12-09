import React, { useEffect, useState } from 'react';
import { Check, Copy, Download, FileCode2 } from 'lucide-react';
import { getAppDownloadLinks } from '../utils/runtimeEnv';
import { getJsonFromBackendEndpoints } from '../utils/telemetrySync';

const DOWNLOAD_LINKS = getAppDownloadLinks();

interface PythonFileEntry {
  relativePath: string;
  name: string;
  content: string;
  language: string;
}

export const PythonCodeStudio: React.FC = () => {
  const [files, setFiles] = useState<PythonFileEntry[]>([]);
  const [activePath, setActivePath] = useState<string>('main.py');
  const [loading, setLoading] = useState<boolean>(true);
  const [error, setError] = useState<string>('');
  const [copied, setCopied] = useState<boolean>(false);

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    getJsonFromBackendEndpoints<{ files?: PythonFileEntry[] }>('/api/python-files', {
      timeoutMs: 8_000,
    })
      .then((outcome) => {
        if (cancelled) return;
        if (!outcome.ok || !outcome.data) {
          throw new Error(outcome.error || 'تعذر تحميل ملفات بايثون');
        }
        const loadedFiles = outcome.data.files || [];
        setFiles(loadedFiles);
        if (loadedFiles.length > 0) {
          setActivePath(loadedFiles[0].relativePath);
        }
        setLoading(false);
      })
      .catch((err) => {
        if (cancelled) return;
        setError(err instanceof Error ? err.message : 'خطأ غير متوقع');
        setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, []);

  const activeFile = files.find((f) => f.relativePath === activePath);

  const handleCopy = async () => {
    if (!activeFile) return;
    await navigator.clipboard.writeText(activeFile.content);
    setCopied(true);
    setTimeout(() => setCopied(false), 1800);
  };

  return (
    <section
      aria-labelledby="python-studio-heading"
      className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden"
    >
      <div className="flex flex-wrap items-center justify-between gap-4 px-5 py-4 border-b border-slate-200 dark:border-slate-800">
        <div>
          <h2 id="python-studio-heading" className="text-base font-bold text-slate-900 dark:text-slate-100">
            كود برنامج سطح المكتب الكامل بلغة Python (PyQt6 + SQLite + openpyxl + OneDrive)
          </h2>
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
            جميع الملفات البرمجية جاهزة للتشغيل على ويندوز · شغّل <span className="font-mono-num">pip install -r requirements.txt</span> ثم <span className="font-mono-num">python main.py</span>
          </p>
        </div>

        <a
          href={DOWNLOAD_LINKS.pythonZip}
          {...(DOWNLOAD_LINKS.external
            ? { target: '_blank', rel: 'noopener noreferrer' }
            : { download: 'balaghat_tracker_pyqt6.zip' })}
          className="inline-flex items-center gap-2 whitespace-nowrap rounded-lg bg-[#1E3A5F] px-4 py-2 text-xs font-semibold text-white hover:bg-[#162D4A] transition-colors"
        >
          <Download className="w-4 h-4" aria-hidden="true" />
          تحميل المشروع كاملاً (.zip)
        </a>
      </div>

      {loading ? (
        <div className="p-8 text-center text-sm text-slate-500 dark:text-slate-400">
          جاري تحميل ملفات الكود البرمجي...
        </div>
      ) : error ? (
        <div className="p-8 text-center text-sm text-slate-600 dark:text-slate-300 space-y-2">
          <p className="font-semibold text-slate-800 dark:text-slate-100">
            أنت تعمل الآن في الوضع المستقل (EXE / APK) دون خادم محلي.
          </p>
          <p className="text-xs text-slate-500 dark:text-slate-400">
            تتوفر ملفات بايثون وبناء GitHub داخل المستودع في مجلدات <span className="font-mono-num">python_app/</span> و<span className="font-mono-num">desktop-electron/</span> و<span className="font-mono-num">mobile-android/</span>.
          </p>
        </div>
      ) : (
        <div className="grid grid-cols-1 lg:grid-cols-12 min-h-[540px]">
          <aside className="lg:col-span-3 border-b lg:border-b-0 lg:border-l border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-900/60 p-3 space-y-1">
            {files.map((f) => {
              const isSelected = f.relativePath === activePath;
              return (
                <button
                  key={f.relativePath}
                  type="button"
                  onClick={() => setActivePath(f.relativePath)}
                  className={`w-full flex items-center justify-between gap-2 rounded-lg px-3 py-2 text-right text-xs transition-colors ${
                    isSelected
                      ? 'bg-[#1E3A5F] text-white font-semibold'
                      : 'text-slate-700 dark:text-slate-300 hover:bg-slate-200/70 dark:hover:bg-slate-800'
                  }`}
                >
                  <span className="inline-flex items-center gap-2 truncate font-mono-num" dir="ltr">
                    <FileCode2 className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                    {f.relativePath}
                  </span>
                </button>
              );
            })}
          </aside>

          <div className="lg:col-span-9 flex flex-col min-w-0">
            <div className="flex items-center justify-between px-4 py-2.5 border-b border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-800/70">
              <span dir="ltr" className="font-mono-num text-xs font-semibold text-slate-800 dark:text-slate-200">
                python_app/{activeFile?.relativePath}
              </span>
              <button
                type="button"
                onClick={handleCopy}
                className="inline-flex items-center gap-1.5 rounded-md border border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-900 px-3 py-1 text-xs font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800"
              >
                {copied ? (
                  <>
                    <Check className="w-3.5 h-3.5 text-emerald-600" aria-hidden="true" />
                    تم النسخ
                  </>
                ) : (
                  <>
                    <Copy className="w-3.5 h-3.5" aria-hidden="true" />
                    نسخ الكود
                  </>
                )}
              </button>
            </div>

            <pre
              dir="ltr"
              className="flex-1 overflow-auto p-4 text-xs leading-relaxed font-mono-num bg-slate-950 text-slate-100 max-h-[600px]"
            >
              <code>{activeFile?.content}</code>
            </pre>
          </div>
        </div>
      )}

      <div className="border-t border-slate-200 dark:border-slate-800 px-5 py-4 bg-slate-50/70 dark:bg-slate-900/80 grid grid-cols-1 md:grid-cols-2 gap-4 text-xs">
        <div className="rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-3.5 space-y-1">
          <h3 className="font-bold text-slate-900 dark:text-slate-100">
            بناء Windows EXE عبر GitHub Actions أو محلياً
          </h3>
          <p className="text-slate-600 dark:text-slate-300">
            يحتوي المستودع على <span className="font-mono-num">desktop-electron/</span> (للتطبيق الكامل) و<span className="font-mono-num">python_app/BalaghatTracker.spec</span> (لنسخة PyQt6)، ويتم بناؤهما تلقائياً في <span className="font-mono-num">.github/workflows/build-exe-apk.yml</span>.
          </p>
        </div>
        <div className="rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-3.5 space-y-1">
          <h3 className="font-bold text-slate-900 dark:text-slate-100">
            بناء Android APK عبر GitHub Actions أو محلياً
          </h3>
          <p className="text-slate-600 dark:text-slate-300">
            يحتوي المستودع على <span className="font-mono-num">mobile-android/</span> (Capacitor) لإخراج ملف <span className="font-mono-num">BalaghatTracker-Android.apk</span> مباشرة من تبويب Actions عند رفع الكود على GitHub.
          </p>
        </div>
      </div>
    </section>
  );
};
