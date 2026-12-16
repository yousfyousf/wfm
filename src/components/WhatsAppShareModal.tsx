import React, { useMemo, useState } from 'react';
import {
  Download,
  ExternalLink,
  FileSpreadsheet,
  MessageCircle,
  Share2,
  X,
} from 'lucide-react';
import {
  buildWhatsAppProtocolUrl,
  buildWhatsAppWebUrl,
  normalizeWhatsAppPhone,
} from '../utils/whatsappShare';
import type { TemplateKind } from '../utils/templateLabels';

interface WhatsAppShareModalProps {
  isOpen: boolean;
  shareIntent: 'whatsapp' | 'excel_share';
  shareExportFormat: 'detailed' | 'summary';
  onShareExportFormatChange: (format: 'detailed' | 'summary') => void;
  selectedMonth: string;
  monthReportsCount: number;
  exceededCount: number;
  maxDelayThreshold: number;
  excelFilename: string;
  recipientPhone: string;
  messageText: string;
  initialNotice: string | null;
  isElectron: boolean;
  canWebShareFiles: boolean;
  onRecipientPhoneChange: (phone: string) => void;
  onMessageChange: (message: string) => void;
  onExportAndOpenWhatsAppDesktop: () => Promise<{ savedPath?: string } | void>;
  onShareFileNatively: () => Promise<void>;
  onDownloadExcelOnly: () => Promise<void>;
  onClose: () => void;
  templateKind?: TemplateKind;
}

export const WhatsAppShareModal: React.FC<WhatsAppShareModalProps> = ({
  isOpen,
  shareIntent,
  shareExportFormat,
  onShareExportFormatChange,
  selectedMonth,
  monthReportsCount,
  exceededCount,
  maxDelayThreshold,
  excelFilename,
  recipientPhone,
  messageText,
  initialNotice,
  isElectron,
  canWebShareFiles,
  onRecipientPhoneChange,
  onMessageChange,
  onExportAndOpenWhatsAppDesktop,
  onShareFileNatively,
  onDownloadExcelOnly,
  onClose,
  templateKind = 'reports',
}) => {
  const isFlowmeter = templateKind === 'flowmeter';
  const [actionStatus, setActionStatus] = useState<string | null>(null);
  const [busyAction, setBusyAction] = useState<boolean>(false);

  const normalizedPhone = useMemo(
    () => normalizeWhatsAppPhone(recipientPhone),
    [recipientPhone]
  );

  const protocolUrl = useMemo(
    () => buildWhatsAppProtocolUrl(recipientPhone, messageText),
    [recipientPhone, messageText]
  );

  const webUrl = useMemo(
    () => buildWhatsAppWebUrl(recipientPhone, messageText),
    [recipientPhone, messageText]
  );

  if (!isOpen) return null;

  const displayNotice = actionStatus || initialNotice;
  const isExcelIntent = shareIntent === 'excel_share';

  const handleElectronLaunch = async () => {
    setBusyAction(true);
    try {
      const res = await onExportAndOpenWhatsAppDesktop();
      setActionStatus(
        res?.savedPath
          ? `تم حفظ الملف (${res.savedPath}) وفتحه في مستعرض الملفات، وتم تشغيل تطبيق الواتساب لإرفاقه.`
          : 'تم تصدير الملف وتشغيل تطبيق الواتساب.'
      );
    } finally {
      setBusyAction(false);
    }
  };

  const handleBrowserWhatsAppLaunch = () => {
    void onDownloadExcelOnly();
    setActionStatus(
      `تم تنزيل ملف "${excelFilename}" وجارٍ فتح تطبيق الواتساب — اختر المحادثة ثم أرفق الملف من مجلد التنزيلات.`
    );
  };

  const handleWebLaunch = () => {
    void onDownloadExcelOnly();
    setActionStatus(
      `تم تنزيل ملف "${excelFilename}" وفتح واتساب ويب في نافذة جديدة.`
    );
  };

  const handleNativeShareClick = async () => {
    setBusyAction(true);
    try {
      await onShareFileNatively();
    } finally {
      setBusyAction(false);
    }
  };

  const handleDownloadOnlyClick = async () => {
    setBusyAction(true);
    try {
      await onDownloadExcelOnly();
      setActionStatus(`تم تنزيل ملف "${excelFilename}" بنجاح.`);
    } finally {
      setBusyAction(false);
    }
  };

  const handleFormatSelect = (fmt: 'detailed' | 'summary') => {
    setActionStatus(null);
    onShareExportFormatChange(fmt);
  };

  const sharePrimaryButton = (
    <button
      type="button"
      disabled={busyAction}
      data-testid="modal-native-share-btn"
      onClick={handleNativeShareClick}
      className="inline-flex items-center gap-1.5 whitespace-nowrap rounded-lg border border-[#1E3A5F] dark:border-sky-500 bg-[#1E3A5F] dark:bg-sky-600 hover:bg-[#162D4A] dark:hover:bg-sky-700 disabled:opacity-60 px-4 py-2 text-xs font-semibold text-white transition-colors"
    >
      <Share2 className="w-3.5 h-3.5" aria-hidden="true" />
      {canWebShareFiles
        ? 'مشاركة الملف عبر تطبيقات الجهاز'
        : isExcelIntent
        ? 'مشاركة ملف الإكسيل المختار'
        : 'مشاركة الإكسيل'}
    </button>
  );

  const whatsAppLaunchButton = isElectron ? (
    <button
      type="button"
      disabled={busyAction}
      data-testid="whatsapp-launch-app-btn"
      onClick={handleElectronLaunch}
      className="inline-flex items-center gap-1.5 whitespace-nowrap rounded-lg bg-emerald-600 hover:bg-emerald-700 disabled:opacity-60 px-4 py-2 text-xs font-semibold text-white transition-colors"
    >
      <MessageCircle className="w-4 h-4" aria-hidden="true" />
      تصدير الإكسيل وفتح تطبيق الواتساب
    </button>
  ) : (
    <a
      href={protocolUrl}
      data-testid="whatsapp-protocol-link"
      onClick={handleBrowserWhatsAppLaunch}
      className="inline-flex items-center gap-1.5 whitespace-nowrap rounded-lg bg-emerald-600 hover:bg-emerald-700 px-4 py-2 text-xs font-semibold text-white transition-colors"
    >
      <MessageCircle className="w-4 h-4" aria-hidden="true" />
      تصدير الإكسيل وفتح تطبيق الواتساب
    </a>
  );

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/55 dark:bg-black/75 p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="whatsapp-modal-title"
      data-testid="whatsapp-share-modal"
    >
      <div className="w-full max-w-3xl max-h-[92vh] flex flex-col rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 shadow-2xl overflow-hidden">
        <div className="flex items-center justify-between gap-4 border-b border-slate-100 dark:border-slate-800 px-6 py-4 shrink-0">
          <div className="flex items-center gap-2.5">
            <div className="w-9 h-9 rounded-lg bg-emerald-50 dark:bg-emerald-950/60 border border-emerald-200 dark:border-emerald-800/70 flex items-center justify-center text-emerald-700 dark:text-emerald-400">
              {isExcelIntent ? (
                <Share2 className="w-5 h-5" aria-hidden="true" />
              ) : (
                <MessageCircle className="w-5 h-5" aria-hidden="true" />
              )}
            </div>
            <div>
              <h2
                id="whatsapp-modal-title"
                className="text-base font-bold text-slate-900 dark:text-slate-100"
              >
                {isExcelIntent
                  ? 'مشاركة ملف الإكسيل للشهر المختار'
                  : 'تصدير ومشاركة تقرير الشهر للواتساب'}
              </h2>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                {isExcelIntent
                  ? `اختر تصدير جميع الأعمدة أو الـ 9 أعمدة المحددة لشهر ${selectedMonth} ثم شارك أو نزّل الملف`
                  : `اختر تصدير جميع الأعمدة أو الـ 9 أعمدة لشهر ${selectedMonth} ثم أرسل عبر الواتساب`}
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={onClose}
            aria-label="إغلاق نافذة المشاركة"
            data-testid="whatsapp-modal-close-btn"
            className="rounded-lg p-1.5 text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-6 space-y-4 overflow-y-auto">
          <div className="space-y-2">
            <span className="block text-xs font-bold text-slate-800 dark:text-slate-200">
              اختر الأعمدة المطلوب تصديرها ومشاركتها:
            </span>
            <div
              role="radiogroup"
              aria-label="تنسيق الأعمدة للمشاركة"
              className="grid grid-cols-1 sm:grid-cols-2 gap-2.5"
            >
              <button
                type="button"
                role="radio"
                aria-checked={shareExportFormat === 'detailed'}
                data-testid="share-format-detailed"
                onClick={() => handleFormatSelect('detailed')}
                className={`text-right rounded-xl border p-3 transition-all ${
                  shareExportFormat === 'detailed'
                    ? 'border-[#1E3A5F] dark:border-sky-400 bg-sky-50/80 dark:bg-sky-950/50 ring-2 ring-[#1E3A5F]/15 dark:ring-sky-400/20'
                    : 'border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800/60 hover:bg-slate-50 dark:hover:bg-slate-800'
                }`}
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-bold text-slate-900 dark:text-slate-100">
                    تصدير جميع الأعمدة (15 عمود)
                  </span>
                  <span
                    className={`w-3.5 h-3.5 rounded-full border-2 shrink-0 ${
                      shareExportFormat === 'detailed'
                        ? 'border-[#1E3A5F] dark:border-sky-400 bg-[#1E3A5F] dark:bg-sky-400'
                        : 'border-slate-300 dark:border-slate-600'
                    }`}
                  />
                </div>
                <p className="mt-1 text-[11px] text-slate-500 dark:text-slate-400">
                  {isFlowmeter
                    ? 'الجدول الكامل شاملاً المنطقة والقراءة والكمية وصورة القراءة'
                    : 'الجدول الكامل شاملاً نوع البلاغ والتأخير والمشكلات والصور'}
                </p>
              </button>

              <button
                type="button"
                role="radio"
                aria-checked={shareExportFormat === 'summary'}
                data-testid="share-format-summary"
                onClick={() => handleFormatSelect('summary')}
                className={`text-right rounded-xl border p-3 transition-all ${
                  shareExportFormat === 'summary'
                    ? 'border-emerald-600 dark:border-emerald-400 bg-emerald-50/80 dark:bg-emerald-950/50 ring-2 ring-emerald-500/20'
                    : 'border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800/60 hover:bg-slate-50 dark:hover:bg-slate-800'
                }`}
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-bold text-slate-900 dark:text-slate-100">
                    تصدير الـ 9 أعمدة المحددة فقط
                  </span>
                  <span
                    className={`w-3.5 h-3.5 rounded-full border-2 shrink-0 ${
                      shareExportFormat === 'summary'
                        ? 'border-emerald-600 dark:border-emerald-400 bg-emerald-600 dark:bg-emerald-400'
                        : 'border-slate-300 dark:border-slate-600'
                    }`}
                  />
                </div>
                <p className="mt-1 text-[11px] text-slate-500 dark:text-slate-400">
                  {isFlowmeter
                    ? 'م، المنطقة، تاريخ القراءة، القراءة، الكمية اليومية، صورة القراءة'
                    : 'م، المقاول، الموقع، أمر العمل، تاريخ وبدء العملية، الواتساب، تاريخ ووقت الإسناد'}
                </p>
              </button>
            </div>
          </div>

          <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-800/50 p-3.5 grid grid-cols-1 sm:grid-cols-4 gap-3 text-xs">
            <div>
              <span className="text-slate-500 dark:text-slate-400 block">الشهر المختار</span>
              <strong className="font-mono-num text-sm text-slate-900 dark:text-slate-100">
                {selectedMonth}
              </strong>
            </div>
            <div>
              <span className="text-slate-500 dark:text-slate-400 block">{isFlowmeter ? 'عدد القراءات' : 'عدد البلاغات'}</span>
              <strong className="font-mono-num text-sm text-slate-900 dark:text-slate-100">
                {monthReportsCount} {isFlowmeter ? 'قراءة' : 'بلاغ'}
                {!isFlowmeter && maxDelayThreshold > 0 && exceededCount > 0
                  ? ` (${exceededCount} متجاوز)`
                  : ''}
              </strong>
            </div>
            <div className="sm:col-span-2 min-w-0">
              <span className="text-slate-500 dark:text-slate-400 block">ملف التصدير</span>
              <strong
                title={excelFilename}
                data-testid="whatsapp-modal-filename"
                className="inline-flex items-center gap-1 text-emerald-700 dark:text-emerald-400 truncate max-w-full"
              >
                <FileSpreadsheet className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                <span className="truncate">{excelFilename}</span>
              </strong>
            </div>
          </div>

          {displayNotice && (
            <div
              role="status"
              data-testid="whatsapp-modal-status"
              className="rounded-xl border border-emerald-200 dark:border-emerald-900/60 bg-emerald-50 dark:bg-emerald-950/40 px-3.5 py-2.5 text-xs font-medium text-emerald-900 dark:text-emerald-200 leading-relaxed"
            >
              {displayNotice}
            </div>
          )}

          <div className="space-y-1.5">
            <label
              htmlFor="whatsapp-phone-input"
              className="block text-xs font-semibold text-slate-700 dark:text-slate-300"
            >
              رقم المستلم أو المشرف على الواتساب (اختياري — مع كود الدولة بدون +)
            </label>
            <input
              id="whatsapp-phone-input"
              data-testid="whatsapp-phone-input"
              type="tel"
              dir="ltr"
              value={recipientPhone}
              onChange={(e) => onRecipientPhoneChange(e.target.value)}
              placeholder="مثال: 966501234567 أو اتركه فارغاً لاختيار أي محادثة"
              className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-3 py-2 text-sm font-mono-num text-slate-900 dark:text-slate-100 placeholder:text-slate-400 dark:placeholder:text-slate-500 focus:border-emerald-600 dark:focus:border-emerald-500 focus:outline-none text-left"
            />
            {normalizedPhone && (
              <p className="text-[11px] text-slate-500 dark:text-slate-400">
                سيتم توجيه الواتساب إلى الرقم:{' '}
                <span dir="ltr" className="font-mono-num font-semibold text-slate-700 dark:text-slate-200">
                  +{normalizedPhone}
                </span>
              </p>
            )}
          </div>

          <div className="space-y-1.5">
            <label
              htmlFor="whatsapp-message-input"
              className="block text-xs font-semibold text-slate-700 dark:text-slate-300"
            >
              نص رسالة الملخص المصاحبة لملف الإكسيل
            </label>
            <textarea
              id="whatsapp-message-input"
              data-testid="whatsapp-message-input"
              rows={4}
              value={messageText}
              onChange={(e) => onMessageChange(e.target.value)}
              className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-3 py-2 text-xs leading-relaxed text-slate-900 dark:text-slate-100 focus:border-emerald-600 dark:focus:border-emerald-500 focus:outline-none"
            />
          </div>

          <div className="rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50/80 dark:bg-slate-800/30 px-3.5 py-2.5 text-[11px] text-slate-600 dark:text-slate-300 leading-relaxed">
            في تطبيق ويندوز أو الهاتف، سيتم تصدير ملف إكسيل شهر {selectedMonth} بالتنسيق المختار تلقائياً، ثم فتح قائمة المشاركة أو الواتساب لإرسال الملف.
          </div>
        </div>

        <div className="border-t border-slate-100 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-900/90 px-6 py-4 flex flex-wrap items-center justify-between gap-2.5 shrink-0">
          <div className="flex flex-wrap items-center gap-2">
            {isExcelIntent ? (
              <>
                {sharePrimaryButton}
                {whatsAppLaunchButton}
              </>
            ) : (
              <>
                {whatsAppLaunchButton}
                {sharePrimaryButton}
              </>
            )}

            <a
              href={webUrl}
              target="_blank"
              rel="noopener noreferrer"
              data-testid="whatsapp-web-link"
              onClick={handleWebLaunch}
              className="inline-flex items-center gap-1.5 whitespace-nowrap rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 hover:bg-slate-50 dark:hover:bg-slate-700 px-3 py-2 text-xs font-semibold text-slate-700 dark:text-slate-200 transition-colors"
            >
              <ExternalLink className="w-3.5 h-3.5" aria-hidden="true" />
              واتساب ويب
            </a>
          </div>

          <button
            type="button"
            disabled={busyAction}
            data-testid="whatsapp-download-only-btn"
            onClick={handleDownloadOnlyClick}
            className="inline-flex items-center gap-1.5 whitespace-nowrap rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 hover:bg-slate-50 dark:hover:bg-slate-700 px-3 py-2 text-xs font-semibold text-slate-700 dark:text-slate-200 transition-colors"
          >
            <Download className="w-3.5 h-3.5" aria-hidden="true" />
            تنزيل الملف فقط
          </button>
        </div>
      </div>
    </div>
  );
};
