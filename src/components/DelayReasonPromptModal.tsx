import React, { useEffect, useState } from 'react';
import { AlertTriangle, Clock, X } from 'lucide-react';
import { filterIssueSuggestions } from '../utils/reportLogic';

interface DelayReasonPromptModalProps {
  isOpen: boolean;
  workOrder: string;
  location: string;
  delayMinutes: number;
  thresholdMinutes: number;
  initialReason?: string;
  knownAssignmentIssues?: string[];
  onConfirm: (reason: string) => void;
  onClose: () => void;
}

export const DelayReasonPromptModal: React.FC<DelayReasonPromptModalProps> = ({
  isOpen,
  workOrder,
  location,
  delayMinutes,
  thresholdMinutes,
  initialReason = '',
  knownAssignmentIssues = [],
  onConfirm,
  onClose,
}) => {
  const [reason, setReason] = useState<string>(initialReason);
  const [error, setError] = useState<string>('');
  const [inputFocused, setInputFocused] = useState<boolean>(false);

  useEffect(() => {
    if (isOpen) {
      setReason(initialReason);
      setError('');
      setInputFocused(false);
    }
  }, [isOpen, initialReason]);

  if (!isOpen) return null;

  const overBy = delayMinutes - thresholdMinutes;
  const quickReasons = knownAssignmentIssues.filter((item) => Boolean(item && item.trim()));
  const typedSuggestions = inputFocused
    ? filterIssueSuggestions(quickReasons, reason)
    : [];

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = reason.trim();
    if (!trimmed) {
      setError(
        `يرجى كتابة أو اختيار سبب تجاوز الـ ${thresholdMinutes} دقيقة في التسجيل & للإسناد قبل الحفظ.`
      );
      return;
    }
    onConfirm(trimmed);
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="delay-reason-modal-title"
      data-testid="delay-reason-prompt-modal"
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/60 dark:bg-black/75 p-4"
    >
      <form
        onSubmit={handleSubmit}
        className="w-full max-w-xl rounded-2xl border border-amber-300 dark:border-amber-800 bg-white dark:bg-slate-900 shadow-2xl overflow-hidden"
      >
        <div className="flex items-start justify-between gap-3 border-b border-amber-100 dark:border-amber-900/50 bg-amber-50/80 dark:bg-amber-950/40 px-5 py-4">
          <div className="flex items-center gap-2.5">
            <div className="w-9 h-9 rounded-lg bg-amber-100 dark:bg-amber-900/60 border border-amber-300 dark:border-amber-700 flex items-center justify-center text-amber-800 dark:text-amber-300 shrink-0">
              <AlertTriangle className="w-5 h-5" aria-hidden="true" />
            </div>
            <div>
              <h2
                id="delay-reason-modal-title"
                className="text-sm font-bold text-slate-900 dark:text-slate-100"
              >
                لماذا تجاوز البلاغ {thresholdMinutes} دقيقة من التسجيل للإسناد؟
              </h2>
              <p className="text-xs text-slate-600 dark:text-slate-300 mt-0.5 flex flex-wrap items-center gap-2">
                <span>
                  أمر العمل:{' '}
                  <strong className="font-mono-num">{workOrder}</strong>
                </span>
                {location ? <span>· الموقع: {location}</span> : null}
                <span className="inline-flex items-center gap-1 font-mono-num font-bold text-red-700 dark:text-red-400">
                  <Clock className="w-3.5 h-3.5" aria-hidden="true" />
                  {delayMinutes} دقيقة (زيادة {overBy} د)
                </span>
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={onClose}
            aria-label="إغلاق نافذة سبب التأخير"
            className="rounded-lg p-1.5 text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 hover:bg-black/5 dark:hover:bg-white/10"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-5 space-y-4">
          {quickReasons.length > 0 && (
            <div className="space-y-2">
              <span className="block text-xs font-semibold text-slate-700 dark:text-slate-300">
                أسباب مسجلة سابقاً أو اكتب السبب بالتفصيل:
              </span>
              <div className="flex flex-wrap gap-1.5">
                {quickReasons.map((item) => {
                  const selected = reason.trim() === item;
                  return (
                    <button
                      key={item}
                      type="button"
                      onClick={() => {
                        setReason(item);
                        setError('');
                      }}
                      className={`rounded-lg border px-2.5 py-1.5 text-xs font-semibold transition-colors ${
                        selected
                          ? 'border-[#1E3A5F] bg-[#1E3A5F] text-white dark:border-sky-400 dark:bg-sky-600'
                          : 'border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-700'
                      }`}
                    >
                      {item}
                    </button>
                  );
                })}
              </div>
            </div>
          )}

          <div className="relative">
            <label
              htmlFor="delay-reason-modal-input"
              className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5"
            >
              سبب تجاوز مدة التسجيل &amp; للإسناد (مشكلة الإسناد) *
            </label>
            <input
              id="delay-reason-modal-input"
              data-testid="delay-reason-input"
              type="text"
              autoComplete="off"
              autoFocus
              value={reason}
              onFocus={() => setInputFocused(true)}
              onBlur={() => setInputFocused(false)}
              onKeyDown={(e) => {
                if (e.key === 'Escape') {
                  setInputFocused(false);
                }
              }}
              onChange={(e) => {
                setReason(e.target.value);
                if (!inputFocused) setInputFocused(true);
                if (error) setError('');
              }}
              placeholder="اكتب لماذا تأخر الإسناد..."
              className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-3 py-2 text-sm text-slate-900 dark:text-slate-100 placeholder:text-slate-400 dark:placeholder:text-slate-500 focus:border-amber-600 dark:focus:border-amber-400 focus:outline-none focus:ring-2 focus:ring-amber-500/20"
            />
            {typedSuggestions.length > 0 && (
              <div
                role="listbox"
                className="absolute right-0 left-0 top-full mt-1 z-30 max-h-40 overflow-y-auto rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 shadow-lg py-1"
              >
                {typedSuggestions.map((item) => (
                  <button
                    key={item}
                    type="button"
                    role="option"
                    aria-selected={reason.trim() === item}
                    onMouseDown={(e) => e.preventDefault()}
                    onClick={() => {
                      setReason(item);
                      setInputFocused(false);
                      setError('');
                    }}
                    className="w-full px-3 py-1.5 text-xs text-right text-slate-800 dark:text-slate-100 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors truncate"
                  >
                    {item}
                  </button>
                ))}
              </div>
            )}
            {error && (
              <p
                role="alert"
                data-testid="delay-reason-error"
                className="mt-1.5 text-xs font-semibold text-red-700 dark:text-red-400"
              >
                {error}
              </p>
            )}
          </div>
        </div>

        <div className="border-t border-slate-100 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-900/90 px-5 py-3.5 flex items-center justify-end gap-2.5">
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-4 py-2 text-xs font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-700"
          >
            إلغاء
          </button>
          <button
            type="submit"
            data-testid="confirm-delay-reason-btn"
            className="rounded-lg bg-[#1E3A5F] hover:bg-[#162D4A] px-5 py-2 text-xs font-semibold text-white transition-colors"
          >
            حفظ السبب ومتابعة حفظ البلاغ
          </button>
        </div>
      </form>
    </div>
  );
};
