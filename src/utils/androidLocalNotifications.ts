/**
 * Android local notifications via @capacitor/local-notifications
 * (installed in mobile-android/, accessed through the Capacitor bridge the
 * same way Filesystem/Share/App already are — no web-bundle dependency).
 *
 * Honest limit: these are LOCAL notifications. They fire only for events
 * the app itself discovers while it is running or when it resumes/focuses
 * (the community poll in App.tsx). They cannot wake a killed app the way
 * push does — true push needs Firebase Cloud Messaging, which requires the
 * owner to create a Firebase project, add google-services.json, and give
 * the server FCM credentials. Nothing here pretends otherwise.
 *
 * Anti-annoyance rules:
 * - Permission is requested at most once automatically (flag in storage);
 *   re-asking happens only from an explicit settings toggle.
 * - The same event key never notifies twice (persisted, capped list).
 * - Bursts are coalesced by the caller into one summary notification and
 *   a minimum interval between notifications is enforced here.
 */

export const ANDROID_NOTIF_CHANNEL_ID = 'wfm_alerts';
export const ANDROID_NOTIF_PERMISSION_ASKED_KEY =
  'balaghat_android_notif_permission_asked_v1';
export const ANDROID_NOTIF_SEEN_KEYS_KEY = 'balaghat_android_notif_seen_v1';
export const ANDROID_NOTIF_MIN_INTERVAL_MS = 20_000;
const MAX_SEEN_KEYS = 200;

export type AndroidNotifPermission =
  | 'granted'
  | 'denied'
  | 'prompt'
  | 'prompt-with-rationale'
  | 'unsupported';

interface LocalNotificationsPluginLike {
  checkPermissions: () => Promise<{ display?: string }>;
  requestPermissions: () => Promise<{ display?: string }>;
  createChannel?: (channel: {
    id: string;
    name: string;
    description?: string;
    importance?: number;
    visibility?: number;
  }) => Promise<void>;
  schedule: (options: {
    notifications: Array<{
      id: number;
      title: string;
      body: string;
      channelId?: string;
      schedule?: { at: Date; allowWhileIdle?: boolean };
      extra?: Record<string, unknown>;
    }>;
  }) => Promise<unknown>;
}

interface CapacitorWindowLike {
  Capacitor?: {
    isNativePlatform?: () => boolean;
    getPlatform?: () => string;
    Plugins?: { LocalNotifications?: LocalNotificationsPluginLike };
  };
}

export function getLocalNotificationsPlugin(
  winOverride?: CapacitorWindowLike
): LocalNotificationsPluginLike | null {
  const win =
    winOverride ??
    (typeof window !== 'undefined'
      ? (window as unknown as CapacitorWindowLike)
      : undefined);
  if (!win?.Capacitor?.isNativePlatform?.()) return null;
  if (win.Capacitor.getPlatform && win.Capacitor.getPlatform() !== 'android') {
    return null;
  }
  return win.Capacitor.Plugins?.LocalNotifications ?? null;
}

export function isAndroidLocalNotificationsAvailable(
  winOverride?: CapacitorWindowLike
): boolean {
  return getLocalNotificationsPlugin(winOverride) !== null;
}

/** Stable positive 31-bit id for a notification event key. */
export function hashNotificationId(key: string): number {
  let hash = 5381;
  for (let i = 0; i < key.length; i += 1) {
    hash = ((hash << 5) + hash + key.charCodeAt(i)) | 0;
  }
  const id = Math.abs(hash) % 2_000_000_000;
  return id === 0 ? 1 : id;
}

export interface CoalescedNotification {
  title: string;
  body: string;
  /** Dedupe key covering every item folded into this notification. */
  key: string;
}

/**
 * Fold a burst of discovered items into ONE notification so a backlog
 * discovered on resume does not buzz the phone N times.
 */
export function coalesceNotifications(
  items: Array<{ id: string; title: string; body: string }>,
  language: 'ar' | 'en' = 'ar'
): CoalescedNotification | null {
  const clean = items.filter((i) => i && i.id && i.title);
  if (clean.length === 0) return null;
  if (clean.length === 1) {
    return { title: clean[0].title, body: clean[0].body || '', key: clean[0].id };
  }
  const titles = clean.slice(0, 3).map((i) => i.title);
  const extra = clean.length - titles.length;
  const body =
    titles.join(' · ') +
    (extra > 0
      ? language === 'en'
        ? ` · +${extra} more`
        : ` · و${extra} أخرى`
      : '');
  return {
    title:
      language === 'en'
        ? `${clean.length} new updates`
        : `${clean.length} تحديثات جديدة`,
    body,
    key: clean.map((i) => i.id).sort().join('|'),
  };
}

export function shouldNotifyAndroid(params: {
  key: string;
  seenKeys: ReadonlySet<string>;
  lastNotifiedAtMs: number;
  nowMs: number;
  minIntervalMs?: number;
}): { allowed: boolean; reason: 'ok' | 'duplicate' | 'throttled' } {
  if (params.seenKeys.has(params.key)) {
    return { allowed: false, reason: 'duplicate' };
  }
  const minInterval = params.minIntervalMs ?? ANDROID_NOTIF_MIN_INTERVAL_MS;
  if (
    params.lastNotifiedAtMs > 0 &&
    params.nowMs - params.lastNotifiedAtMs < minInterval
  ) {
    return { allowed: false, reason: 'throttled' };
  }
  return { allowed: true, reason: 'ok' };
}

function readSeenKeys(): Set<string> {
  try {
    const raw = window.localStorage.getItem(ANDROID_NOTIF_SEEN_KEYS_KEY);
    if (!raw) return new Set();
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? new Set(parsed.map(String)) : new Set();
  } catch {
    return new Set();
  }
}

function persistSeenKeys(keys: Set<string>): void {
  try {
    const capped = [...keys].slice(-MAX_SEEN_KEYS);
    window.localStorage.setItem(ANDROID_NOTIF_SEEN_KEYS_KEY, JSON.stringify(capped));
  } catch {
    // storage unavailable — in-memory dedupe still applies this session
  }
}

let channelReady = false;
let lastNotifiedAtMs = 0;
const sessionSeenKeys = new Set<string>();

async function ensureChannel(
  plugin: LocalNotificationsPluginLike,
  language: 'ar' | 'en'
): Promise<void> {
  if (channelReady || !plugin.createChannel) return;
  try {
    await plugin.createChannel({
      id: ANDROID_NOTIF_CHANNEL_ID,
      name: language === 'en' ? 'Reports & approvals' : 'البلاغات والموافقات',
      description:
        language === 'en'
          ? 'New posts, messages and approval updates discovered by the app'
          : 'منشورات ورسائل وموافقات جديدة يكتشفها التطبيق',
      importance: 3, // IMPORTANCE_DEFAULT: sound, no heads-up takeover
      visibility: 0,
    });
    channelReady = true;
  } catch {
    // channel creation is best-effort; schedule still works without it
  }
}

/**
 * Check (and optionally request) the Android 13+ POST_NOTIFICATIONS
 * permission. Automatic requests happen at most once ever; pass
 * `force: true` only from an explicit user action in settings.
 */
export async function ensureAndroidNotificationPermission(options?: {
  request?: boolean;
  force?: boolean;
  winOverride?: CapacitorWindowLike;
}): Promise<AndroidNotifPermission> {
  const plugin = getLocalNotificationsPlugin(options?.winOverride);
  if (!plugin) return 'unsupported';
  try {
    const current = (await plugin.checkPermissions()).display;
    if (current === 'granted' || current === 'denied') return current;
    if (!options?.request) {
      return current === 'prompt-with-rationale'
        ? 'prompt-with-rationale'
        : 'prompt';
    }
    if (!options.force && typeof window !== 'undefined') {
      try {
        if (window.localStorage.getItem(ANDROID_NOTIF_PERMISSION_ASKED_KEY) === '1') {
          return 'prompt';
        }
        window.localStorage.setItem(ANDROID_NOTIF_PERMISSION_ASKED_KEY, '1');
      } catch {
        // if storage fails, still ask once this session
      }
    }
    const after = (await plugin.requestPermissions()).display;
    if (after === 'granted' || after === 'denied') return after;
    return 'prompt';
  } catch {
    return 'unsupported';
  }
}

export interface AndroidNotifyResult {
  sent: boolean;
  reason: 'sent' | 'unsupported' | 'no-permission' | 'duplicate' | 'throttled' | 'error';
}

/**
 * Show one local notification now. Never requests permission implicitly —
 * if permission is not already granted this is a quiet no-op, so callers
 * in background polls cannot spam permission dialogs.
 */
export async function notifyAndroidLocal(params: {
  title: string;
  body: string;
  /** Stable event key for dedupe, e.g. the post/message/approval id. */
  key: string;
  language?: 'ar' | 'en';
  winOverride?: CapacitorWindowLike;
  nowMs?: number;
}): Promise<AndroidNotifyResult> {
  const plugin = getLocalNotificationsPlugin(params.winOverride);
  if (!plugin) return { sent: false, reason: 'unsupported' };

  const nowMs = params.nowMs ?? Date.now();
  const seen =
    typeof window !== 'undefined'
      ? new Set([...readSeenKeys(), ...sessionSeenKeys])
      : sessionSeenKeys;
  const gate = shouldNotifyAndroid({
    key: params.key,
    seenKeys: seen,
    lastNotifiedAtMs,
    nowMs,
  });
  if (!gate.allowed) {
    return {
      sent: false,
      reason: gate.reason === 'duplicate' ? 'duplicate' : 'throttled',
    };
  }

  const permission = await ensureAndroidNotificationPermission({
    request: false,
    winOverride: params.winOverride,
  });
  if (permission !== 'granted') return { sent: false, reason: 'no-permission' };

  try {
    await ensureChannel(plugin, params.language || 'ar');
    await plugin.schedule({
      notifications: [
        {
          id: hashNotificationId(params.key),
          title: params.title,
          body: params.body || '',
          channelId: ANDROID_NOTIF_CHANNEL_ID,
          schedule: { at: new Date(nowMs + 300), allowWhileIdle: false },
          extra: { key: params.key },
        },
      ],
    });
    sessionSeenKeys.add(params.key);
    if (typeof window !== 'undefined') {
      const merged = readSeenKeys();
      merged.add(params.key);
      persistSeenKeys(merged);
    }
    lastNotifiedAtMs = nowMs;
    return { sent: true, reason: 'sent' };
  } catch {
    return { sent: false, reason: 'error' };
  }
}
