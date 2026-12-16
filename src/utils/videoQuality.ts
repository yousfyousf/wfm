/**
 * Adaptive quality selection for community videos.
 *
 * Honest scope: this is NOT HLS/DASH ABR. Each post carries a small ladder
 * of complete rendition files (produced on upload); the player estimates
 * available bandwidth (Network Information API + buffer health) and picks /
 * switches the rendition file, preserving playback position. The same
 * decision rules are mirrored in rust-core (video.rs) with shared test
 * vectors so a future WASM/native build cannot drift silently.
 */

export interface VideoRenditionLike {
  label: string;
  height: number;
  bitrateKbps: number;
  sizeBytes?: number;
}

export interface ConnectionEstimate {
  /** navigator.connection.downlink (Mbps), when available. */
  downlinkMbps?: number;
  /** navigator.connection.effectiveType: 'slow-2g' | '2g' | '3g' | '4g'. */
  effectiveType?: string;
  saveData?: boolean;
}

export const VIDEO_MAX_INPUT_BYTES = 30 * 1024 * 1024;
export const VIDEO_MAX_DURATION_SEC = 90;
export const VIDEO_MAX_RENDITION_BYTES = 8 * 1024 * 1024;
export const VIDEO_MAX_POST_BYTES = 16 * 1024 * 1024;

export interface RenditionPlan {
  label: string;
  height: number;
  width: number;
  videoBitrateKbps: number;
  audioBitrateKbps: number;
}

const LADDER: Array<{ height: number; videoBitrateKbps: number }> = [
  { height: 720, videoBitrateKbps: 1400 },
  { height: 480, videoBitrateKbps: 800 },
  { height: 360, videoBitrateKbps: 400 },
];

function even(n: number): number {
  return Math.max(2, Math.round(n / 2) * 2);
}

/**
 * Plan the rendition ladder for a source video. Never upscales; small or
 * weak devices get two renditions instead of three (single-pass encode).
 */
export function planRenditions(params: {
  sourceWidth: number;
  sourceHeight: number;
  hasAudio: boolean;
  weakDevice?: boolean;
  durationSec?: number;
}): RenditionPlan[] {
  const { sourceWidth, sourceHeight, hasAudio } = params;
  if (!sourceWidth || !sourceHeight) return [];
  const aspect = sourceWidth / sourceHeight;
  const targets = LADDER.filter((r) => r.height <= sourceHeight);
  const chosen =
    targets.length > 0
      ? targets
      : [{ height: even(sourceHeight), videoBitrateKbps: 450 }];
  const limited = params.weakDevice && chosen.length > 2 ? [chosen[0], chosen[chosen.length - 1]] : chosen;
  let plans = limited.map((r) => ({
    label: `${r.height}p`,
    height: r.height,
    width: even(r.height * aspect),
    videoBitrateKbps: r.videoBitrateKbps,
    audioBitrateKbps: hasAudio ? 64 : 0,
  }));
  // Long clips: drop the heaviest renditions so every file and the whole
  // post stay inside the published size caps instead of failing at upload.
  const duration = params.durationSec || 0;
  if (duration > 0) {
    while (
      plans.length > 1 &&
      (estimateRenditionBytes(plans[0], duration) > VIDEO_MAX_RENDITION_BYTES ||
        plans.reduce((sum, plan) => sum + estimateRenditionBytes(plan, duration), 0) >
          VIDEO_MAX_POST_BYTES)
    ) {
      plans = plans.slice(1);
    }
    const only = plans[0];
    if (only && estimateRenditionBytes(only, duration) > VIDEO_MAX_RENDITION_BYTES) {
      const fitKbps = Math.floor((VIDEO_MAX_RENDITION_BYTES * 8) / duration / 1000);
      only.videoBitrateKbps = Math.max(250, fitKbps - only.audioBitrateKbps);
    }
  }
  return plans;
}

/** Rough encoded size for a plan, used for clear pre-upload limit checks. */
export function estimateRenditionBytes(plan: RenditionPlan, durationSec: number): number {
  const kbps = plan.videoBitrateKbps + plan.audioBitrateKbps;
  return Math.round((kbps * 1000 * Math.max(0, durationSec)) / 8);
}

export function estimateBandwidthKbps(conn: ConnectionEstimate | null | undefined): number | null {
  if (!conn) return null;
  if (conn.saveData) return 400;
  if (typeof conn.downlinkMbps === 'number' && conn.downlinkMbps > 0) {
    // downlink is an upper-bound estimate; keep 70% headroom for playback.
    return Math.round(conn.downlinkMbps * 1000 * 0.7);
  }
  switch ((conn.effectiveType || '').toLowerCase()) {
    case 'slow-2g':
      return 60;
    case '2g':
      return 150;
    case '3g':
      return 700;
    case '4g':
      return 5000;
    default:
      return null;
  }
}

/**
 * Pick the best rendition that fits the estimated bandwidth.
 * Unknown bandwidth starts mid-ladder (fast start, then adapt).
 */
export function pickRenditionIndex(
  renditions: VideoRenditionLike[],
  bandwidthKbps: number | null
): number {
  if (renditions.length === 0) return -1;
  const sorted = renditions
    .map((r, index) => ({ r, index }))
    .sort((a, b) => b.r.height - a.r.height);
  if (bandwidthKbps === null) {
    return sorted[Math.min(1, sorted.length - 1)].index;
  }
  for (const { r, index } of sorted) {
    if (r.bitrateKbps <= bandwidthKbps) return index;
  }
  return sorted[sorted.length - 1].index;
}

export type AdaptDecision = 'stay' | 'downgrade' | 'upgrade';

/**
 * Buffer-health adaptation while playing in Auto mode.
 * Downgrade fast on stalls/thin buffer; upgrade only with a deep buffer
 * and clear bandwidth headroom (hysteresis avoids oscillation).
 */
export function adaptDecision(params: {
  current: VideoRenditionLike;
  renditions: VideoRenditionLike[];
  bufferedAheadSec: number;
  stalledRecently: boolean;
  bandwidthKbps: number | null;
}): AdaptDecision {
  const { current, renditions, bufferedAheadSec, stalledRecently, bandwidthKbps } = params;
  const heights = renditions.map((r) => r.height);
  const hasLower = heights.some((h) => h < current.height);
  const higher = renditions
    .filter((r) => r.height > current.height)
    .sort((a, b) => a.height - b.height)[0];

  if (hasLower && (stalledRecently || bufferedAheadSec < 2)) return 'downgrade';
  if (
    higher &&
    bufferedAheadSec > 12 &&
    bandwidthKbps !== null &&
    bandwidthKbps >= higher.bitrateKbps * 1.6
  ) {
    return 'upgrade';
  }
  return 'stay';
}

export function readConnectionEstimate(): ConnectionEstimate | null {
  if (typeof navigator === 'undefined') return null;
  const conn = (navigator as Navigator & { connection?: ConnectionEstimate }).connection;
  if (!conn) return null;
  return {
    downlinkMbps: conn.downlinkMbps ?? (conn as { downlink?: number }).downlink,
    effectiveType: conn.effectiveType,
    saveData: conn.saveData,
  };
}

export function formatBytes(bytes: number, isEn: boolean): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return isEn ? '0 KB' : '٠ ك.ب';
  if (bytes < 1024 * 1024) return `${Math.round(bytes / 1024)} ${isEn ? 'KB' : 'ك.ب'}`;
  return `${(bytes / 1024 / 1024).toFixed(1)} ${isEn ? 'MB' : 'م.ب'}`;
}

export function formatDuration(totalSec: number): string {
  const sec = Math.max(0, Math.floor(totalSec || 0));
  const m = Math.floor(sec / 60);
  const s = sec % 60;
  return `${m}:${String(s).padStart(2, '0')}`;
}
