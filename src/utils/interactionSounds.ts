import { loadNotifSoundEnabled } from './communityNotifications';

/**
 * Light Facebook-style interaction sounds, generated locally with Web Audio
 * (oscillators only — no audio files, nothing to download on weak networks).
 *
 * - One shared AudioContext, created/resumed only after the first user
 *   interaction (browser autoplay policy): call installInteractionSoundUnlock
 *   once at app start; sounds requested before any interaction are dropped
 *   silently instead of throwing or queueing.
 * - Mute state is the existing notification-sound toggle (same storage key),
 *   so the header/dashboard volume button controls these too and the choice
 *   persists across sessions.
 */

export type InteractionSoundKind = 'like' | 'comment' | 'post' | 'message' | 'pop';

interface NoteSpec {
  /** Start frequency Hz. */
  from: number;
  /** End frequency Hz (pitch glide, the Facebook "pop" feel). */
  to: number;
  delayMs: number;
  durationMs: number;
  gain: number;
  type: OscillatorType;
}

export const INTERACTION_SOUND_NOTES: Record<InteractionSoundKind, NoteSpec[]> = {
  // Quick upward pop.
  like: [{ from: 520, to: 940, delayMs: 0, durationMs: 140, gain: 0.05, type: 'sine' }],
  // Soft two-note blip.
  comment: [
    { from: 740, to: 880, delayMs: 0, durationMs: 110, gain: 0.04, type: 'sine' },
    { from: 990, to: 1175, delayMs: 70, durationMs: 130, gain: 0.035, type: 'sine' },
  ],
  // Confident rising pair for a published post.
  post: [
    { from: 587, to: 740, delayMs: 0, durationMs: 130, gain: 0.045, type: 'triangle' },
    { from: 880, to: 1175, delayMs: 90, durationMs: 180, gain: 0.045, type: 'triangle' },
  ],
  // Gentle swoosh-like pair for a sent message.
  message: [
    { from: 660, to: 990, delayMs: 0, durationMs: 120, gain: 0.04, type: 'sine' },
    { from: 990, to: 1320, delayMs: 60, durationMs: 140, gain: 0.03, type: 'sine' },
  ],
  pop: [{ from: 600, to: 800, delayMs: 0, durationMs: 90, gain: 0.035, type: 'sine' }],
};

let sharedContext: AudioContext | null = null;
let userInteracted = false;
let unlockInstalled = false;
const lastPlayedAt = new Map<InteractionSoundKind, number>();

function getContext(): AudioContext | null {
  if (typeof window === 'undefined') return null;
  try {
    if (!sharedContext) {
      const AudioCtx =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext?: typeof AudioContext })
          .webkitAudioContext;
      if (!AudioCtx) return null;
      sharedContext = new AudioCtx();
    }
    return sharedContext;
  } catch {
    return null;
  }
}

/**
 * Mark audio as unlocked on the first pointer/key interaction and resume the
 * shared context inside that gesture (required by autoplay policies).
 * Safe to call repeatedly; listeners are installed once.
 */
export function installInteractionSoundUnlock(): void {
  if (unlockInstalled || typeof window === 'undefined') return;
  unlockInstalled = true;
  const unlock = () => {
    userInteracted = true;
    const ctx = getContext();
    if (ctx && ctx.state === 'suspended') {
      void ctx.resume().catch(() => undefined);
    }
  };
  window.addEventListener('pointerdown', unlock, { passive: true });
  window.addEventListener('keydown', unlock);
  window.addEventListener('touchstart', unlock, { passive: true });
}

export function hasUserInteractedForAudio(): boolean {
  return userInteracted;
}

/** Test hook: reset module state between unit tests. */
export function resetInteractionSoundsForTests(): void {
  sharedContext = null;
  userInteracted = false;
  unlockInstalled = false;
  lastPlayedAt.clear();
}

/**
 * Play a light interaction sound. No-op when muted (persisted toggle),
 * before the first user interaction, or when Web Audio is unavailable.
 * `enabledOverride` lets callers that already track the toggle pass it in.
 */
export function playInteractionSound(
  kind: InteractionSoundKind,
  enabledOverride?: boolean
): boolean {
  const enabled = enabledOverride !== undefined ? enabledOverride : loadNotifSoundEnabled();
  if (!enabled || typeof window === 'undefined') return false;
  if (!userInteracted) return false;
  const now = Date.now();
  if (now - (lastPlayedAt.get(kind) || 0) < 90) return false;
  const ctx = getContext();
  if (!ctx) return false;
  try {
    if (ctx.state === 'suspended') {
      void ctx.resume().catch(() => undefined);
      // Still suspended (no gesture yet): drop silently, never queue.
      if ((ctx.state as AudioContextState) !== 'running') return false;
    }
    lastPlayedAt.set(kind, now);
    const t0 = ctx.currentTime + 0.01;
    for (const note of INTERACTION_SOUND_NOTES[kind]) {
      const start = t0 + note.delayMs / 1000;
      const end = start + note.durationMs / 1000;
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = note.type;
      osc.frequency.setValueAtTime(note.from, start);
      osc.frequency.exponentialRampToValueAtTime(Math.max(1, note.to), end);
      gain.gain.setValueAtTime(0.0001, start);
      gain.gain.exponentialRampToValueAtTime(note.gain, start + 0.015);
      gain.gain.exponentialRampToValueAtTime(0.0001, end);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(start);
      osc.stop(end + 0.02);
    }
    return true;
  } catch {
    return false;
  }
}
