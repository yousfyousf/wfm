import React, { useEffect, useState } from 'react';
import { listBackgroundJobs, subscribeBackgroundJobs, canCancelBackgroundJob, cancelBackgroundJob, type BackgroundJob } from '../utils/backgroundJobs';

/**
 * Floating progress chip for background imports. Mounted once at the
 * app root so it stays visible while Youssef moves between pages and
 * templates; the work itself never stops on navigation.
 */
export function BackgroundJobsIndicator() {
  const [jobs, setJobs] = useState<BackgroundJob[]>(() => listBackgroundJobs());
  useEffect(() => subscribeBackgroundJobs(() => setJobs(listBackgroundJobs())), []);
  if (jobs.length === 0) return null;
  return (
    <div className="fixed bottom-4 start-4 z-[90] space-y-2 max-w-[320px]" data-testid="background-jobs-indicator" dir="rtl">
      {jobs.map((job) => (
        <div key={job.id} className="rounded-2xl bg-slate-900/95 text-white shadow-2xl px-4 py-3 space-y-1.5">
          <p className="text-xs font-extrabold">
            {job.status === 'running' ? '⏳ ' : job.status === 'error' ? '⚠️ ' : '✅ '}
            {job.label}
          </p>
          {job.total > 0 && (
            <>
              <div className="h-2 rounded-full bg-white/20 overflow-hidden">
                <div className="h-full bg-violet-400 transition-all"
                  style={{ width: `${Math.min(100, (job.done / job.total) * 100)}%` }} />
              </div>
              <p className="text-[11px] font-bold text-white/80">
                {job.done.toLocaleString('en-US')} من {job.total.toLocaleString('en-US')}
                {job.status === 'running' ? ' — شغالة في الخلفية، تنقّل عادي' : ''}
              </p>
            </>
          )}
          {job.detail && <p className="text-[11px] leading-5 text-white/85">{job.detail}</p>}
          {job.status === 'running' && canCancelBackgroundJob(job.id) && (
            <button type="button" onClick={() => cancelBackgroundJob(job.id)}
              className="text-[11px] font-extrabold bg-red-500/90 hover:bg-red-500 text-white rounded-lg px-3 py-1.5">
              إيقاف العملية
            </button>
          )}
        </div>
      ))}
    </div>
  );
}
