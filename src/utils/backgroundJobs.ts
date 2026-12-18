/**
 * Background job store (Youssef 2026-12-18): bulk imports (photos,
 * Excel files, matching) keep running while he navigates between
 * pages/templates. Jobs live outside any component, publish progress
 * to a floating indicator mounted at the app root, and survive
 * template switches because nothing here unmounts with a view.
 */
export interface BackgroundJob {
  id: string;
  label: string;
  done: number;
  total: number;
  status: 'running' | 'done' | 'error';
  detail?: string;
  updatedAt: number;
}

const jobs = new Map<string, BackgroundJob>();
const listeners = new Set<() => void>();
const cancelHandlers = new Map<string, () => void>();

/** Register a stop action for a running job (shown in the indicator). */
export function setBackgroundJobCancel(id: string, handler: (() => void) | null): void {
  if (handler) cancelHandlers.set(id, handler);
  else cancelHandlers.delete(id);
  emit();
}

export function canCancelBackgroundJob(id: string): boolean {
  return cancelHandlers.has(id);
}

export function cancelBackgroundJob(id: string): void {
  cancelHandlers.get(id)?.();
}

function emit() {
  for (const fn of listeners) {
    try { fn(); } catch { /* listener gone */ }
  }
}

export function subscribeBackgroundJobs(fn: () => void): () => void {
  listeners.add(fn);
  return () => { listeners.delete(fn); };
}

export function listBackgroundJobs(): BackgroundJob[] {
  return [...jobs.values()].sort((a, b) => b.updatedAt - a.updatedAt);
}

export function startBackgroundJob(id: string, label: string, total: number): void {
  jobs.set(id, { id, label, done: 0, total, status: 'running', updatedAt: Date.now() });
  emit();
}

export function updateBackgroundJob(id: string, done: number, detail?: string): void {
  const job = jobs.get(id);
  if (!job) return;
  job.done = done;
  if (detail !== undefined) job.detail = detail;
  job.updatedAt = Date.now();
  emit();
}

export function finishBackgroundJob(id: string, detail?: string, error = false): void {
  const job = jobs.get(id);
  if (!job) return;
  job.status = error ? 'error' : 'done';
  // Only success completes the count: an errored job showing
  // "3 من 3" hid that one file never finished (2026-12-18).
  if (!error) job.done = job.total;
  if (detail !== undefined) job.detail = detail;
  job.updatedAt = Date.now();
  emit();
  // Keep the finished chip visible briefly, then clear it.
  setTimeout(() => { jobs.delete(id); emit(); }, 12_000);
}

export function isBackgroundJobRunning(id: string): boolean {
  return jobs.get(id)?.status === 'running';
}
