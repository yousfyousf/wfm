export const NOTIF_SOUND_STORAGE_KEY = 'balaghat_notif_sound_enabled_v1';

export interface CommunityNotificationItem {
  id: string;
  kind: 'post' | 'message';
  title: string;
  body: string;
  createdAt: string;
  targetTab: 'posts' | 'chat';
}

export function loadNotifSoundEnabled(): boolean {
  if (typeof window === 'undefined') return true;
  try {
    const raw = window.localStorage.getItem(NOTIF_SOUND_STORAGE_KEY);
    if (raw === null) return true;
    return raw !== '0' && raw !== 'false';
  } catch {
    return true;
  }
}

export function saveNotifSoundEnabled(enabled: boolean): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(NOTIF_SOUND_STORAGE_KEY, enabled ? '1' : '0');
  } catch {
    // ignore storage failures
  }
}

let lastChimePlayedAt = 0;

export function playCommunityNotificationChime(
  kind: 'post' | 'message',
  enabled: boolean
): void {
  if (!enabled || typeof window === 'undefined') return;
  const now = Date.now();
  if (now - lastChimePlayedAt < 1_500) return;

  try {
    const AudioCtx =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext?: typeof AudioContext })
        .webkitAudioContext;
    if (!AudioCtx) return;

    const ctx = new AudioCtx();
    if (ctx.state === 'suspended') {
      void ctx.resume().catch(() => {});
    }

    lastChimePlayedAt = now;
    const t0 = ctx.currentTime + 0.01;
    const notes = kind === 'message' ? [659.25, 987.77] : [587.33, 880];

    notes.forEach((freq, idx) => {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(freq, t0 + idx * 0.11);

      gain.gain.setValueAtTime(0.0001, t0 + idx * 0.11);
      gain.gain.exponentialRampToValueAtTime(0.055, t0 + idx * 0.11 + 0.02);
      gain.gain.exponentialRampToValueAtTime(0.0001, t0 + idx * 0.11 + 0.24);

      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(t0 + idx * 0.11);
      osc.stop(t0 + idx * 0.11 + 0.26);
    });

    setTimeout(() => {
      void ctx.close().catch(() => {});
    }, 650);
  } catch {
    // Web Audio not permitted before interaction or unsupported
  }
}

export function playCustomAlertSound(
  soundType: 'urgent_bell' | 'subtle_chime' | 'soft_ping' = 'urgent_bell',
  enabled: boolean = true
): void {
  if (!enabled || typeof window === 'undefined') return;

  try {
    const AudioCtx =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext?: typeof AudioContext })
        .webkitAudioContext;
    if (!AudioCtx) return;

    const ctx = new AudioCtx();
    if (ctx.state === 'suspended') {
      void ctx.resume().catch(() => {});
    }

    const t0 = ctx.currentTime + 0.01;

    if (soundType === 'urgent_bell') {
      const freqs = [880, 1174.66, 880, 1174.66];
      freqs.forEach((freq, idx) => {
        const osc = ctx.createOscillator();
        const gain = ctx.createGain();
        osc.type = 'triangle';
        osc.frequency.setValueAtTime(freq, t0 + idx * 0.12);

        gain.gain.setValueAtTime(0.0001, t0 + idx * 0.12);
        gain.gain.exponentialRampToValueAtTime(0.08, t0 + idx * 0.12 + 0.015);
        gain.gain.exponentialRampToValueAtTime(0.0001, t0 + idx * 0.12 + 0.22);

        osc.connect(gain);
        gain.connect(ctx.destination);
        osc.start(t0 + idx * 0.12);
        osc.stop(t0 + idx * 0.12 + 0.24);
      });
      setTimeout(() => void ctx.close().catch(() => {}), 700);
    } else if (soundType === 'subtle_chime') {
      const freqs = [523.25, 659.25, 783.99];
      freqs.forEach((freq, idx) => {
        const osc = ctx.createOscillator();
        const gain = ctx.createGain();
        osc.type = 'sine';
        osc.frequency.setValueAtTime(freq, t0 + idx * 0.1);

        gain.gain.setValueAtTime(0.0001, t0 + idx * 0.1);
        gain.gain.exponentialRampToValueAtTime(0.05, t0 + idx * 0.1 + 0.02);
        gain.gain.exponentialRampToValueAtTime(0.0001, t0 + idx * 0.1 + 0.28);

        osc.connect(gain);
        gain.connect(ctx.destination);
        osc.start(t0 + idx * 0.1);
        osc.stop(t0 + idx * 0.1 + 0.3);
      });
      setTimeout(() => void ctx.close().catch(() => {}), 700);
    } else {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(440, t0);

      gain.gain.setValueAtTime(0.0001, t0);
      gain.gain.exponentialRampToValueAtTime(0.045, t0 + 0.02);
      gain.gain.exponentialRampToValueAtTime(0.0001, t0 + 0.35);

      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(t0);
      osc.stop(t0 + 0.38);
      setTimeout(() => void ctx.close().catch(() => {}), 500);
    }
  } catch {
    // ignore AudioContext blocked before interaction
  }
}

export function detectNewCommunityItems(params: {
  posts: Array<{
    id: string;
    authorKey: string;
    authorName: string;
    text: string;
    createdAt: string;
  }>;
  threads: Array<{
    peerKey: string;
    peerName: string;
    lastMessageText: string;
    lastMessageAt: string;
    unreadCount: number;
  }>;
  ownKeys: Set<string>;
  seenPostIds: Set<string>;
  seenThreadSignatures: Map<string, string>;
  isBaseline: boolean;
  language: 'ar' | 'en';
}): {
  notifications: CommunityNotificationItem[];
  unreadPostsDelta: number;
} {
  const {
    posts,
    threads,
    ownKeys,
    seenPostIds,
    seenThreadSignatures,
    isBaseline,
    language,
  } = params;
  const notifications: CommunityNotificationItem[] = [];
  let unreadPostsDelta = 0;

  for (const post of posts) {
    if (!post?.id) continue;
    const alreadySeen = seenPostIds.has(post.id);
    seenPostIds.add(post.id);
    if (alreadySeen || isBaseline) continue;
    if (ownKeys.has(post.authorKey)) continue;

    unreadPostsDelta += 1;
    const snippet = (post.text || '').trim().slice(0, 72);
    notifications.push({
      id: `notif_post_${post.id}`,
      kind: 'post',
      title:
        language === 'en'
          ? `New post by ${post.authorName || 'Team member'}`
          : `منشور جديد من ${post.authorName || 'عضو بالفريق'}`,
      body: snippet || (language === 'en' ? 'Shared an image update' : 'شارك تحديثاً جديداً'),
      createdAt: post.createdAt || new Date().toISOString(),
      targetTab: 'posts',
    });
  }

  for (const thread of threads) {
    if (!thread?.peerKey) continue;
    const sig = `${thread.unreadCount}:${thread.lastMessageAt}:${thread.lastMessageText}`;
    const prevSig = seenThreadSignatures.get(thread.peerKey);
    seenThreadSignatures.set(thread.peerKey, sig);
    if (isBaseline || thread.unreadCount <= 0) continue;

    const prevUnread = prevSig ? Number(prevSig.split(':')[0] || 0) : 0;
    if (prevSig !== sig && thread.unreadCount >= prevUnread) {
      notifications.push({
        id: `notif_msg_${thread.peerKey}_${Date.parse(thread.lastMessageAt) || Date.now()}`,
        kind: 'message',
        title:
          language === 'en'
            ? `Message from ${thread.peerName || 'Colleague'}`
            : `رسالة جديدة من ${thread.peerName || 'زميل'}`,
        body:
          (thread.lastMessageText || '').trim().slice(0, 72) ||
          (language === 'en' ? 'New message' : 'رسالة واردة'),
        createdAt: thread.lastMessageAt || new Date().toISOString(),
        targetTab: 'chat',
      });
    }
  }

  return { notifications, unreadPostsDelta };
}
