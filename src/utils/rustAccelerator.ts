/**
 * Incremental Rust/WASM acceleration adapter matching `rust-core/src/lib.rs` (wfm_rust_core).
 * Provides deterministic zero-allocation TypeScript execution everywhere (Web, Electron, Capacitor)
 * with optional WebAssembly binding when `wfm_rust_core.wasm` is loaded.
 */

export interface RustBatchDelaySummary {
  count: number;
  totalMinutes: number;
  averageMinutes: number;
  maxMinutes: number;
  delayedOverSlaCount: number;
}

export interface WfmRustWasmExports {
  wfm_calculate_duration_minutes?: (
    startHour: number,
    startMinute: number,
    endHour: number,
    endMinute: number
  ) => number;
}

let activeWasmExports: WfmRustWasmExports | null = null;

export function attachRustWasmExports(exports: WfmRustWasmExports | null): void {
  activeWasmExports = exports;
}

export function isRustWasmActive(): boolean {
  return Boolean(activeWasmExports?.wfm_calculate_duration_minutes);
}

/**
 * Computes overnight-safe duration in minutes between two "HH:MM" strings.
 * Returns -1 when either timestamp is malformed.
 */
export function calculateDurationMinutesFast(startHhmm: string, endHhmm: string): number {
  const s = parseHhmmPair(startHhmm);
  const e = parseHhmmPair(endHhmm);
  if (!s || !e) return -1;

  if (activeWasmExports?.wfm_calculate_duration_minutes) {
    return activeWasmExports.wfm_calculate_duration_minutes(s.hour, s.minute, e.hour, e.minute);
  }

  const startTotal = s.hour * 60 + s.minute;
  let endTotal = e.hour * 60 + e.minute;
  if (endTotal < startTotal) {
    endTotal += 24 * 60;
  }
  return endTotal - startTotal;
}

function parseHhmmPair(raw: string): { hour: number; minute: number } | null {
  if (typeof raw !== 'string') return null;
  const trimmed = raw.trim();
  if (trimmed.length !== 5 || trimmed.charCodeAt(2) !== 58) return null;
  const hour = Number(trimmed.slice(0, 2));
  const minute = Number(trimmed.slice(3, 5));
  if (
    !Number.isInteger(hour) ||
    !Number.isInteger(minute) ||
    hour < 0 ||
    hour > 23 ||
    minute < 0 ||
    minute > 59
  ) {
    return null;
  }
  return { hour, minute };
}

/**
 * Mirrors `rust-core::summarize_delay_batch` for high-speed batch SLA summaries.
 */
export function summarizeDelayBatchFast(
  delays: ReadonlyArray<number>,
  slaThresholdMinutes = 15
): RustBatchDelaySummary {
  let count = 0;
  let totalMinutes = 0;
  let maxMinutes = 0;
  let delayedOverSlaCount = 0;

  for (let i = 0; i < delays.length; i += 1) {
    const val = delays[i];
    if (!Number.isFinite(val) || val < 0) continue;
    const rounded = Math.round(val);
    count += 1;
    totalMinutes += rounded;
    if (rounded > maxMinutes) maxMinutes = rounded;
    if (rounded > slaThresholdMinutes) delayedOverSlaCount += 1;
  }

  return {
    count,
    totalMinutes,
    averageMinutes: count > 0 ? Math.round((totalMinutes / count) * 10) / 10 : 0,
    maxMinutes,
    delayedOverSlaCount,
  };
}

/**
 * 64-bit FNV-1a hash matching `rust-core::fnv1a_64` for fast deduplication fingerprints.
 */
export function fnv1a64Hex(input: string): string {
  const bytes = new TextEncoder().encode(input);
  let hash = 0xcbf29ce484222325n;
  const prime = 0x100000001b3n;
  const mask = 0xffffffffffffffffn;

  for (let i = 0; i < bytes.length; i += 1) {
    hash ^= BigInt(bytes[i]);
    hash = (hash * prime) & mask;
  }

  return hash.toString(16).padStart(16, '0');
}
