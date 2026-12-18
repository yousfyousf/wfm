import React, { useEffect, useRef, useState } from 'react';
import { RefreshCw, X, ArrowUp, ArrowDown, Wifi, WifiOff } from 'lucide-react';

/**
 * Sync page (Youssef 2026-12-18 18:32): tapping the connection dot
 * opens this — is it syncing or not, sync EVERYTHING now, upload /
 * download speed, how much finished and how much remains.
 * Speeds are measured live: download by fetching a known payload,
 * upload from the bytes of the pending queue over the sync time.
 */
export function formatSpeed(bytesPerSec: number | null): string {
  if (bytesPerSec === null || !Number.isFinite(bytesPerSec)) return '—';
  if (bytesPerSec < 1024) return `${Math.round(bytesPerSec)} B/s`;
  if (bytesPerSec < 1024 * 1024) return `${(bytesPerSec / 1024).toFixed(1)} KB/s`;
  return `${(bytesPerSec / (1024 * 1024)).toFixed(2)} MB/s`;
}

export default function SyncStatusModal({
  open, onClose, isOnline, isSyncing, pending, pendingBytes, lastError, onSyncAll,
}: {
  open: boolean;
  onClose: () => void;
  isOnline: boolean;
  isSyncing: boolean;
  pending: number;
  pendingBytes: number;
  lastError: string | null;
  onSyncAll: () => Promise<void>;
}) {
  const [downloadSpeed, setDownloadSpeed] = useState<number | null>(null);
  const [uploadSpeed, setUploadSpeed] = useState<number | null>(null);
  const [startedPending, setStartedPending] = useState<number | null>(null);
  const [running, setRunning] = useState(false);
  const startedAtRef = useRef(0);

  const measureDownload = async () => {
    try {
      const t0 = performance.now();
      const res = await fetch(`/version.json?speed=${Date.now()}`, { cache: 'no-store' });
      const buf = await res.arrayBuffer();
      const secs = Math.max(0.01, (performance.now() - t0) / 1000);
      // Small payload: report measured throughput, floored honestly.
      setDownloadSpeed(buf.byteLength / secs);
    } catch { setDownloadSpeed(null); }
  };

  const syncAll = async () => {
    if (running) return;
    setRunning(true);
    setStartedPending(pending);
    startedAtRef.current = Date.now();
    const bytes = pendingBytes;
    try {
      await Promise.all([onSyncAll(), measureDownload()]);
      const secs = Math.max(0.01, (Date.now() - startedAtRef.current) / 1000);
      if (bytes > 0) setUploadSpeed(bytes / secs);
    } finally { setRunning(false); }
  };

  useEffect(() => {
    if (open) { void measureDownload(); }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  if (!open) return null;
  const done = startedPending !== null ? Math.max(0, startedPending - pending) : 0;
  const total = startedPending ?? pending;
  const pct = total > 0 ? Math.round((done / total) * 100) : 100;
  const syncingNow = running || isSyncing;
  return (
    <div className="fixed inset-0 z-[90] bg-black/50 flex items-end sm:items-center justify-center p-3" data-testid="sync-status-modal">
      <div className="w-full max-w-md rounded-3xl bg-white dark:bg-slate-900 p-5 space-y-4 text-slate-900 dark:text-white">
        <div className="flex items-center justify-between">
          <h3 className="font-extrabold flex items-center gap-2">
            {isOnline ? <Wifi className="w-5 h-5 text-emerald-500" /> : <WifiOff className="w-5 h-5 text-red-500" />}
            حالة المزامنة
          </h3>
          <button type="button" onClick={onClose} aria-label="إغلاق" className="rounded-full p-1.5 hover:bg-slate-100 dark:hover:bg-slate-800"><X className="w-5 h-5" /></button>
        </div>
        <p className="text-sm font-bold" data-testid="sync-status-state">
          {!isOnline ? 'غير متصل — التغييرات محفوظة على جهازك وستُزامن عند عودة الاتصال.'
            : syncingNow ? 'جاري المزامنة الآن…'
            : pending > 0 ? `${pending} تغيير بانتظار المزامنة — لا شيء يضيع.`
            : 'تمت المزامنة — كل شيء محفوظ على الخادم.'}
        </p>
        {lastError && <p className="text-xs font-bold text-amber-700 dark:text-amber-300">{lastError}</p>}
        <div className="grid grid-cols-2 gap-2 text-center">
          <div className="rounded-2xl border border-slate-200 dark:border-slate-700 p-3">
            <ArrowUp className="w-4 h-4 mx-auto text-sky-500" />
            <div className="text-[11px] text-slate-500">سرعة الرفع</div>
            <div className="font-extrabold tabular-nums" dir="ltr">{formatSpeed(uploadSpeed)}</div>
          </div>
          <div className="rounded-2xl border border-slate-200 dark:border-slate-700 p-3">
            <ArrowDown className="w-4 h-4 mx-auto text-emerald-500" />
            <div className="text-[11px] text-slate-500">سرعة التنزيل</div>
            <div className="font-extrabold tabular-nums" dir="ltr">{formatSpeed(downloadSpeed)}</div>
          </div>
          <div className="rounded-2xl border border-slate-200 dark:border-slate-700 p-3">
            <div className="text-[11px] text-slate-500">خلص</div>
            <div className="font-extrabold tabular-nums">{done} / {total} ({pct}%)</div>
          </div>
          <div className="rounded-2xl border border-slate-200 dark:border-slate-700 p-3">
            <div className="text-[11px] text-slate-500">باقي</div>
            <div className="font-extrabold tabular-nums">{pending} تغيير</div>
          </div>
        </div>
        <div className="h-2.5 rounded-full bg-slate-200 dark:bg-slate-700 overflow-hidden">
          <div className="h-full bg-sky-500 transition-all" style={{ width: `${pct}%` }} />
        </div>
        <button type="button" disabled={!isOnline || running} onClick={() => void syncAll()}
          className="w-full rounded-2xl bg-sky-600 text-white py-3 font-extrabold disabled:opacity-50 inline-flex items-center justify-center gap-2"
          data-testid="sync-all-now">
          <RefreshCw className={`w-4 h-4 ${syncingNow ? 'animate-spin' : ''}`} />
          {syncingNow ? 'جاري مزامنة الكل…' : 'مزامنة كل اللي في البرنامج دلوقتي'}
        </button>
      </div>
    </div>
  );
}
