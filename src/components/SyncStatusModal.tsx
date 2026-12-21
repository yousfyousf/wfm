import React, { useEffect, useRef, useState } from 'react';
import { RefreshCw, X, ArrowUp, ArrowDown, Wifi, WifiOff } from 'lucide-react';
import { useLanguage } from '../utils/i18n';
import { toUserFacingError } from '../utils/userFacingError';

/**
 * Sync page (Youssef 2026-12-18 18:32): tapping the connection dot
 * opens this — is it syncing or not, sync EVERYTHING now, upload /
 * download speed, how much finished and how much remains.
 * Upload speed is measured from real sync traffic: the pending
 * queue's bytes over the actual sync duration. Download bytes are
 * not observable here, so download shows «غير مقاسة بعد» honestly
 * instead of a fake probe (the old /version.json fetch failed in
 * Electron and measured a tiny cached file on Android).
 */
export function formatSpeed(bytesPerSec: number | null, isEn = false): string {
  if (bytesPerSec === null || !Number.isFinite(bytesPerSec)) return isEn ? 'Not measured yet' : 'غير مقاسة بعد';
  if (bytesPerSec < 1024) return `${Math.round(bytesPerSec)} B/s`;
  if (bytesPerSec < 1024 * 1024) return `${(bytesPerSec / 1024).toFixed(1)} KB/s`;
  return `${(bytesPerSec / (1024 * 1024)).toFixed(2)} MB/s`;
}

export interface SyncUnsyncedItemPreview {
  id: string;
  label: string;
  reason?: string;
}

export default function SyncStatusModal({
  open,
  onClose,
  isOnline,
  isSyncing,
  pending,
  pendingBytes,
  lastError,
  onSyncAll,
  localReportCount,
  telemetryPendingCount,
  channelBreakdown,
  unsyncedItems,
}: {
  open: boolean;
  onClose: () => void;
  isOnline: boolean;
  isSyncing: boolean;
  pending: number;
  pendingBytes: number;
  lastError: string | null;
  onSyncAll: () => Promise<void>;
  localReportCount?: number;
  telemetryPendingCount?: number;
  channelBreakdown?: {
    syncQueue: number;
    posts: number;
    chat: number;
    comments: number;
    notesPending: number;
    snapshotDirty: number;
  };
  unsyncedItems?: SyncUnsyncedItemPreview[];
}) {
  const { isRtl, language } = useLanguage();
  const isEn = language === 'en';
  const [uploadSpeed, setUploadSpeed] = useState<number | null>(null);
  const [startedPending, setStartedPending] = useState<number | null>(null);
  const [running, setRunning] = useState(false);
  const startedAtRef = useRef(0);

  const syncAll = async () => {
    if (running) return;
    setRunning(true);
    setStartedPending(pending);
    startedAtRef.current = Date.now();
    const bytes = pendingBytes;
    try {
      await onSyncAll();
      const secs = Math.max(0.01, (Date.now() - startedAtRef.current) / 1000);
      if (bytes > 0) setUploadSpeed(bytes / secs);
    } finally { setRunning(false); }
  };

  // Fresh page every open: a previous session's started count/speed
  // must not leak into the next one (done/total showed stale numbers).
  useEffect(() => {
    if (!open) {
      setStartedPending(null);
      setUploadSpeed(null);
    }
  }, [open]);

  if (!open) return null;
  const done = startedPending !== null ? Math.max(0, startedPending - pending) : 0;
  const total = startedPending ?? pending;
  const pct = total > 0 ? Math.round((done / total) * 100) : 100;
  const syncingNow = running || isSyncing;
  const recentUnsynced = (unsyncedItems || []).slice(-5).reverse();
  const hasDiagnostics =
    typeof localReportCount === 'number' ||
    (telemetryPendingCount ?? 0) > 0 ||
    Boolean(channelBreakdown) ||
    recentUnsynced.length > 0;

  return (
    <div dir={isRtl ? 'rtl' : 'ltr'} className="fixed inset-0 z-[90] bg-black/50 flex items-end sm:items-center justify-center p-3" data-testid="sync-status-modal">
      <div className="w-full max-w-md rounded-3xl bg-white dark:bg-slate-900 p-5 space-y-4 text-slate-900 dark:text-white max-h-[90vh] overflow-y-auto">
        <div className="flex items-center justify-between">
          <h3 className="font-extrabold flex items-center gap-2">
            {isOnline ? <Wifi className="w-5 h-5 text-emerald-500" /> : <WifiOff className="w-5 h-5 text-red-500" />}
            {isEn ? 'Sync Status' : 'حالة المزامنة'}
          </h3>
          <button type="button" onClick={onClose} aria-label={isEn ? 'Close' : 'إغلاق'} className="rounded-full p-1.5 hover:bg-slate-100 dark:hover:bg-slate-800"><X className="w-5 h-5" /></button>
        </div>
        <p className="text-sm font-bold" data-testid="sync-status-state">
          {!isOnline ? (isEn ? 'Offline — changes are saved on your device and will sync when you reconnect.' : 'غير متصل — التغييرات محفوظة على جهازك وستُزامن عند عودة الاتصال.')
            : syncingNow ? (isEn ? 'Syncing now…' : 'جاري المزامنة الآن…')
            : pending > 0 ? (isEn ? `${pending} changes waiting to sync — nothing will be lost.` : `${pending} تغيير بانتظار المزامنة — لا شيء يضيع.`)
            : (isEn ? 'Synced — everything is saved on the server.' : 'تمت المزامنة — كل شيء محفوظ على الخادم.')}
        </p>
        {lastError && <p dir="auto" className="text-xs font-bold text-amber-700 dark:text-amber-300">{toUserFacingError(lastError, isEn ? 'Could not sync. Please try again.' : 'تعذرت المزامنة. يرجى المحاولة مرة أخرى.', isEn)}</p>}
        <div className="grid grid-cols-2 gap-2 text-center">
          <div className="rounded-2xl border border-slate-200 dark:border-slate-700 p-3">
            <ArrowUp className="w-4 h-4 mx-auto text-sky-500" />
            <div className="text-[11px] text-slate-500">{isEn ? 'Upload speed' : 'سرعة الرفع'}</div>
            <div className="font-extrabold tabular-nums" dir="ltr">{formatSpeed(uploadSpeed, isEn)}</div>
          </div>
          <div className="rounded-2xl border border-slate-200 dark:border-slate-700 p-3">
            <ArrowDown className="w-4 h-4 mx-auto text-emerald-500" />
            <div className="text-[11px] text-slate-500">{isEn ? 'Download speed' : 'سرعة التنزيل'}</div>
            <div className="font-extrabold tabular-nums" dir="ltr">{formatSpeed(null, isEn)}</div>
          </div>
          <div className="rounded-2xl border border-slate-200 dark:border-slate-700 p-3">
            <div className="text-[11px] text-slate-500">{isEn ? 'Completed' : 'المكتمل'}</div>
            <div dir="ltr" className="font-extrabold tabular-nums">{done} / {total} ({pct}%)</div>
          </div>
          <div className="rounded-2xl border border-slate-200 dark:border-slate-700 p-3">
            <div className="text-[11px] text-slate-500">{isEn ? 'Remaining' : 'المتبقي'}</div>
            <div dir="ltr" className="font-extrabold tabular-nums">{pending} {isEn ? (pending === 1 ? 'change' : 'changes') : 'تغيير'}</div>
          </div>
        </div>
        <div className="h-2.5 rounded-full bg-slate-200 dark:bg-slate-700 overflow-hidden">
          <div className="h-full bg-sky-500 transition-all" style={{ width: `${pct}%` }} />
        </div>
        {hasDiagnostics && (
          <div
            className="rounded-2xl border border-slate-200 dark:border-slate-700 p-3 space-y-2 text-xs"
            data-testid="sync-status-diagnostics"
          >
            <div className="font-bold text-slate-700 dark:text-slate-200">{isEn ? 'Queue and sync details' : 'تفاصيل الفرق والمزامنة'}</div>
            {typeof localReportCount === 'number' && (
              <div className="flex justify-between text-slate-600 dark:text-slate-300">
                <span>{isEn ? 'Reports saved on this device' : 'البلاغات المحفوظة على جهازك'}</span>
                <span className="font-extrabold tabular-nums">{localReportCount}</span>
              </div>
            )}
            {channelBreakdown && (
              <div className="grid grid-cols-2 gap-x-3 gap-y-1 text-[11px] text-slate-500 dark:text-slate-400">
                <div className="flex justify-between"><span>{isEn ? 'Report queue' : 'طابور البلاغات'}</span><span className="tabular-nums font-bold">{channelBreakdown.syncQueue}</span></div>
                <div className="flex justify-between"><span>{isEn ? 'Workspace snapshot' : 'نسخة المساحة'}</span><span className="tabular-nums font-bold">{channelBreakdown.snapshotDirty}</span></div>
                <div className="flex justify-between"><span>{isEn ? 'Posts' : 'المنشورات'}</span><span className="tabular-nums font-bold">{channelBreakdown.posts}</span></div>
                <div className="flex justify-between"><span>{isEn ? 'Chats' : 'المحادثات'}</span><span className="tabular-nums font-bold">{channelBreakdown.chat}</span></div>
                <div className="flex justify-between"><span>{isEn ? 'Comments' : 'التعليقات'}</span><span className="tabular-nums font-bold">{channelBreakdown.comments}</span></div>
                <div className="flex justify-between"><span>{isEn ? 'Notes' : 'الملاحظات'}</span><span className="tabular-nums font-bold">{channelBreakdown.notesPending}</span></div>
              </div>
            )}
            {(telemetryPendingCount ?? 0) > 0 && (
              <div className="text-[11px] text-slate-400 dark:text-slate-500">
                {isEn ? 'Background diagnostic events (not included in remaining):' : 'سجلات تشخيصية بالخلفية (غير محسوبة ضمن المتبقي):'} <span className="tabular-nums font-bold">{telemetryPendingCount}</span>
              </div>
            )}
            {recentUnsynced.length > 0 && (
              <div className="pt-1 border-t border-slate-200 dark:border-slate-700 space-y-1">
                <div className="text-[11px] font-bold text-slate-600 dark:text-slate-300">{isEn ? 'Most recent unsynced items:' : 'آخر العناصر غير المتزامنة:'}</div>
                {recentUnsynced.map((item) => (
                  <div key={item.id} className="flex items-center justify-between gap-2 text-[11px] text-slate-600 dark:text-slate-300">
                    <span dir="auto" className="truncate">{item.label}</span>
                    {item.reason && <span dir="auto" className="shrink-0 text-amber-600 dark:text-amber-400">{toUserFacingError(item.reason, isEn ? 'Could not sync this item.' : 'تعذرت مزامنة هذا العنصر.', isEn)}</span>}
                  </div>
                ))}
              </div>
            )}
          </div>
        )}
        <button type="button" disabled={!isOnline || running} onClick={() => void syncAll()}
          className="w-full rounded-2xl bg-sky-600 text-white py-3 font-extrabold disabled:opacity-50 inline-flex items-center justify-center gap-2"
          data-testid="sync-all-now">
          <RefreshCw className={`w-4 h-4 ${syncingNow ? 'animate-spin' : ''}`} />
          {syncingNow ? (isEn ? 'Syncing everything…' : 'جاري مزامنة الكل…') : (isEn ? 'Sync everything now' : 'مزامنة كل البيانات الآن')}
        </button>
      </div>
    </div>
  );
}
