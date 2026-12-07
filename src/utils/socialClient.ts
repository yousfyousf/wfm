import {
  deleteJsonFromBackendEndpoints,
  getJsonFromBackendEndpoints,
  getOrCreateDeviceId,
  patchJsonToBackendEndpoints,
  postJsonToBackendEndpoints,
  putJsonToBackendEndpoints,
} from './telemetrySync';
import { loadOperatorProfile } from './operatorProfile';
import { setCustomProfanityRules } from './profanityFilter';

export interface SocialUserProfile {
  userKey: string;
  deviceId: string;
  operatorName: string;
  operatorPhone: string;
  bio: string;
  avatarDataUrl?: string;
  updatedAt?: string;
}

export interface DirectoryProfileEntry {
  userKey: string;
  operatorName: string;
  bio: string;
  avatarDataUrl?: string;
  updatedAt: string;
}

export interface SocialPostItem {
  id: string;
  authorKey: string;
  authorDeviceId: string;
  authorName: string;
  authorBio?: string;
  authorAvatarDataUrl?: string;
  text: string;
  imageDataUrl?: string;
  createdAt: string;
  updatedAt?: string;
}

export interface ChatThreadSummary {
  peerKey: string;
  peerName: string;
  peerBio?: string;
  peerAvatarDataUrl?: string;
  lastMessageText: string;
  lastMessageAt: string;
  unreadCount: number;
}

export interface InternalChatMessage {
  id: string;
  clientTempId?: string;
  senderKey: string;
  senderName: string;
  recipientKey: string;
  recipientName: string;
  text: string;
  createdAt: string;
  status: 'delivered' | 'read' | 'pending';
  readAt?: string;
}

export const PROFILE_LOCAL_CACHE_KEY = 'balaghat_social_profile_cache_v1';
export const CHAT_OUTBOX_STORAGE_KEY = 'balaghat_chat_offline_outbox_v1';

function buildActorQuery(): string {
  const profile = loadOperatorProfile();
  const deviceId = getOrCreateDeviceId();
  const params = new URLSearchParams();
  if (deviceId) params.set('deviceId', deviceId);
  if (profile.phone) params.set('operatorPhone', profile.phone);
  if (profile.name) params.set('operatorName', profile.name);
  return params.toString();
}

function buildActorHeaders(): Record<string, string> {
  const profile = loadOperatorProfile();
  const deviceId = getOrCreateDeviceId();
  return {
    'X-Device-Id': deviceId,
    ...(profile.phone ? { 'X-Operator-Phone': profile.phone } : {}),
  };
}

export async function compressImageFileToDataUrl(
  file: File,
  options?: { maxSide?: number; maxDataUrlLength?: number; quality?: number }
): Promise<string> {
  const maxSide = options?.maxSide ?? 480;
  const maxLen = options?.maxDataUrlLength ?? 120_000;
  let quality = options?.quality ?? 0.78;

  if (!file.type.startsWith('image/')) {
    throw new Error('يرجى اختيار ملف صورة صالح (PNG / JPG / WebP).');
  }

  const bitmapUrl = URL.createObjectURL(file);
  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const el = new Image();
      el.onload = () => resolve(el);
      el.onerror = () => reject(new Error('تعذر قراءة الصورة المختارة.'));
      el.src = bitmapUrl;
    });

    let width = img.naturalWidth || img.width || maxSide;
    let height = img.naturalHeight || img.height || maxSide;
    if (width > maxSide || height > maxSide) {
      const ratio = Math.min(maxSide / width, maxSide / height);
      width = Math.max(1, Math.round(width * ratio));
      height = Math.max(1, Math.round(height * ratio));
    }

    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('المتصفح لا يدعم ضغط الصور حالياً.');
    ctx.drawImage(img, 0, 0, width, height);

    let dataUrl = canvas.toDataURL('image/webp', quality);
    if (!dataUrl.startsWith('data:image/webp')) {
      dataUrl = canvas.toDataURL('image/jpeg', quality);
    }

    while (dataUrl.length > maxLen && quality > 0.32) {
      quality = Math.max(0.3, quality - 0.14);
      dataUrl = canvas.toDataURL('image/jpeg', quality);
    }

    if (dataUrl.length > maxLen) {
      const smallerCanvas = document.createElement('canvas');
      smallerCanvas.width = Math.max(64, Math.round(width * 0.65));
      smallerCanvas.height = Math.max(64, Math.round(height * 0.65));
      const sCtx = smallerCanvas.getContext('2d');
      if (sCtx) {
        sCtx.drawImage(canvas, 0, 0, smallerCanvas.width, smallerCanvas.height);
        dataUrl = smallerCanvas.toDataURL('image/jpeg', 0.65);
      }
    }

    return dataUrl;
  } finally {
    URL.revokeObjectURL(bitmapUrl);
  }
}

export function loadCachedOwnProfile(): Partial<SocialUserProfile> | null {
  if (typeof window === 'undefined') return null;
  try {
    const raw = window.localStorage.getItem(PROFILE_LOCAL_CACHE_KEY);
    return raw ? (JSON.parse(raw) as Partial<SocialUserProfile>) : null;
  } catch {
    return null;
  }
}

export function saveCachedOwnProfile(profile: Partial<SocialUserProfile>): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(PROFILE_LOCAL_CACHE_KEY, JSON.stringify(profile));
  } catch {
    // ignore
  }
}

export async function fetchOwnSocialProfile(): Promise<{
  ok: boolean;
  profile?: SocialUserProfile;
  error?: string;
}> {
  const qs = buildActorQuery();
  const outcome = await getJsonFromBackendEndpoints<{
    ok: boolean;
    profile?: SocialUserProfile;
  }>(`/api/profile?${qs}`, { headers: buildActorHeaders() });

  if (outcome.ok && outcome.data?.profile) {
    saveCachedOwnProfile(outcome.data.profile);
  }
  return {
    ok: outcome.ok,
    profile: outcome.data?.profile,
    error: outcome.error,
  };
}

export async function saveOwnSocialProfile(params: {
  operatorName: string;
  operatorPhone: string;
  bio: string;
  avatarDataUrl?: string;
  removeAvatar?: boolean;
}): Promise<{ ok: boolean; profile?: SocialUserProfile; error?: string }> {
  const deviceId = getOrCreateDeviceId();
  const payload = {
    deviceId,
    operatorName: params.operatorName,
    operatorPhone: params.operatorPhone,
    bio: params.bio,
    ...(params.removeAvatar
      ? { removeAvatar: true }
      : params.avatarDataUrl !== undefined
      ? { avatarDataUrl: params.avatarDataUrl }
      : {}),
  };

  // Persist locally first so offline state feels instant
  saveCachedOwnProfile({
    deviceId,
    operatorName: params.operatorName,
    operatorPhone: params.operatorPhone,
    bio: params.bio,
    avatarDataUrl: params.removeAvatar ? undefined : params.avatarDataUrl,
    updatedAt: new Date().toISOString(),
  });

  const outcome = await putJsonToBackendEndpoints<{
    ok?: boolean;
    profile?: SocialUserProfile;
    error?: string;
  }>('/api/profile', payload, { headers: buildActorHeaders() });

  if (outcome.ok && outcome.data?.profile) {
    saveCachedOwnProfile(outcome.data.profile);
  }
  return {
    ok: outcome.ok,
    profile: outcome.data?.profile,
    error: outcome.error,
  };
}

let lastProfanitySyncAt = 0;

export async function syncRemoteProfanityRules(force = false): Promise<{
  ok: boolean;
  blockedWords: string[];
  allowedWords: string[];
}> {
  const now = Date.now();
  if (!force && now - lastProfanitySyncAt < 8_000) {
    const { getCustomProfanityRules } = await import('./profanityFilter');
    return { ok: true, ...getCustomProfanityRules() };
  }
  try {
    const outcome = await getJsonFromBackendEndpoints<{
      ok?: boolean;
      blockedWords?: string[];
      allowedWords?: string[];
    }>('/api/social/profanity-rules', { timeoutMs: 4_500 });
    if (outcome.ok && outcome.data) {
      lastProfanitySyncAt = Date.now();
      const updated = setCustomProfanityRules({
        blockedWords: Array.isArray(outcome.data.blockedWords) ? outcome.data.blockedWords : [],
        allowedWords: Array.isArray(outcome.data.allowedWords) ? outcome.data.allowedWords : [],
      });
      return { ok: true, ...updated };
    }
  } catch {
    // ignore offline errors
  }
  const { getCustomProfanityRules } = await import('./profanityFilter');
  return { ok: false, ...getCustomProfanityRules() };
}

export async function fetchDirectoryProfiles(): Promise<{
  ok: boolean;
  profiles: DirectoryProfileEntry[];
  error?: string;
}> {
  const qs = buildActorQuery();
  const outcome = await getJsonFromBackendEndpoints<{
    ok: boolean;
    profiles?: DirectoryProfileEntry[];
  }>(`/api/directory/profiles?${qs}`, { headers: buildActorHeaders() });
  return {
    ok: outcome.ok,
    profiles: outcome.data?.profiles || [],
    error: outcome.error,
  };
}

// ---------------- Posts ----------------
export async function fetchPostsFeed(): Promise<{
  ok: boolean;
  posts: SocialPostItem[];
  error?: string;
}> {
  void syncRemoteProfanityRules();
  const qs = buildActorQuery();
  const outcome = await getJsonFromBackendEndpoints<{
    ok: boolean;
    posts?: SocialPostItem[];
  }>(`/api/posts?${qs}`, { headers: buildActorHeaders() });
  return {
    ok: outcome.ok,
    posts: outcome.data?.posts || [],
    error: outcome.error,
  };
}

export async function createSocialPost(params: {
  text: string;
  imageDataUrl?: string;
}): Promise<{ ok: boolean; post?: SocialPostItem; error?: string }> {
  await syncRemoteProfanityRules();
  const profile = loadOperatorProfile();
  const deviceId = getOrCreateDeviceId();
  const outcome = await postJsonToBackendEndpoints<{
    ok: boolean;
    post?: SocialPostItem;
  }>(
    '/api/posts',
    {
      deviceId,
      operatorName: profile.name || 'مستخدم_عام',
      operatorPhone: profile.phone || '',
      text: params.text,
      ...(params.imageDataUrl ? { imageDataUrl: params.imageDataUrl } : {}),
    },
    { headers: buildActorHeaders() }
  );
  return {
    ok: outcome.ok,
    post: outcome.data?.post,
    error: outcome.error,
  };
}

export async function updateSocialPost(
  postId: string,
  params: { text?: string; imageDataUrl?: string; removeImage?: boolean }
): Promise<{ ok: boolean; post?: SocialPostItem; error?: string }> {
  const profile = loadOperatorProfile();
  const deviceId = getOrCreateDeviceId();
  const outcome = await patchJsonToBackendEndpoints<{
    ok: boolean;
    post?: SocialPostItem;
  }>(
    `/api/posts/${encodeURIComponent(postId)}`,
    {
      deviceId,
      operatorName: profile.name || 'مستخدم_عام',
      operatorPhone: profile.phone || '',
      ...params,
    },
    { headers: buildActorHeaders() }
  );
  return {
    ok: outcome.ok,
    post: outcome.data?.post,
    error: outcome.error,
  };
}

export async function deleteSocialPost(
  postId: string
): Promise<{ ok: boolean; error?: string }> {
  const qs = buildActorQuery();
  const outcome = await deleteJsonFromBackendEndpoints(
    `/api/posts/${encodeURIComponent(postId)}?${qs}`,
    { headers: buildActorHeaders() }
  );
  return {
    ok: outcome.ok,
    error: outcome.error,
  };
}

// ---------------- Chat & Offline Outbox ----------------
export interface QueuedOfflineChatMessage {
  clientTempId: string;
  recipientKey: string;
  recipientName: string;
  text: string;
  createdAt: string;
}

export function loadChatOfflineOutbox(): QueuedOfflineChatMessage[] {
  if (typeof window === 'undefined') return [];
  try {
    const raw = window.localStorage.getItem(CHAT_OUTBOX_STORAGE_KEY);
    const parsed = raw ? JSON.parse(raw) : [];
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

export function saveChatOfflineOutbox(items: QueuedOfflineChatMessage[]): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(
      CHAT_OUTBOX_STORAGE_KEY,
      JSON.stringify(items.slice(0, 100))
    );
  } catch {
    // ignore
  }
}

export function enqueueOfflineChatMessage(
  msg: QueuedOfflineChatMessage
): QueuedOfflineChatMessage[] {
  const current = loadChatOfflineOutbox();
  if (current.some((m) => m.clientTempId === msg.clientTempId)) return current;
  const next = [...current, msg];
  saveChatOfflineOutbox(next);
  return next;
}

export async function fetchChatThreads(): Promise<{
  ok: boolean;
  callerKey?: string;
  threads: ChatThreadSummary[];
  error?: string;
}> {
  void syncRemoteProfanityRules();
  const qs = buildActorQuery();
  const outcome = await getJsonFromBackendEndpoints<{
    ok: boolean;
    callerKey?: string;
    threads?: ChatThreadSummary[];
  }>(`/api/chat/threads?${qs}`, { headers: buildActorHeaders() });
  return {
    ok: outcome.ok,
    callerKey: outcome.data?.callerKey,
    threads: outcome.data?.threads || [],
    error: outcome.error,
  };
}

export async function fetchChatMessages(peerKey: string): Promise<{
  ok: boolean;
  callerKey?: string;
  messages: InternalChatMessage[];
  error?: string;
}> {
  const qs = buildActorQuery();
  const outcome = await getJsonFromBackendEndpoints<{
    ok: boolean;
    callerKey?: string;
    messages?: InternalChatMessage[];
  }>(`/api/chat/messages?${qs}&peerKey=${encodeURIComponent(peerKey)}`, {
    headers: buildActorHeaders(),
  });
  return {
    ok: outcome.ok,
    callerKey: outcome.data?.callerKey,
    messages: outcome.data?.messages || [],
    error: outcome.error,
  };
}

export async function sendChatMessage(params: {
  recipientKey: string;
  recipientName: string;
  text: string;
  clientTempId?: string;
}): Promise<{
  ok: boolean;
  queuedOffline?: boolean;
  message?: InternalChatMessage;
  error?: string;
}> {
  await syncRemoteProfanityRules();
  const profile = loadOperatorProfile();
  const deviceId = getOrCreateDeviceId();
  const clientTempId =
    params.clientTempId ||
    `tmp_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 7)}`;

  if (typeof navigator !== 'undefined' && navigator.onLine === false) {
    enqueueOfflineChatMessage({
      clientTempId,
      recipientKey: params.recipientKey,
      recipientName: params.recipientName,
      text: params.text,
      createdAt: new Date().toISOString(),
    });
    return {
      ok: false,
      queuedOffline: true,
      error: 'لا يوجد اتصال — تم حفظ الرسالة في الانتظار.',
    };
  }

  const outcome = await postJsonToBackendEndpoints<{
    ok: boolean;
    message?: InternalChatMessage;
  }>(
    '/api/chat/messages',
    {
      deviceId,
      operatorName: profile.name || 'مستخدم_عام',
      operatorPhone: profile.phone || '',
      recipientKey: params.recipientKey,
      recipientName: params.recipientName,
      text: params.text,
      clientTempId,
    },
    { headers: buildActorHeaders() }
  );

  if (!outcome.ok && outcome.retriable) {
    enqueueOfflineChatMessage({
      clientTempId,
      recipientKey: params.recipientKey,
      recipientName: params.recipientName,
      text: params.text,
      createdAt: new Date().toISOString(),
    });
    return {
      ok: false,
      queuedOffline: true,
      error: outcome.error,
    };
  }

  return {
    ok: outcome.ok,
    message: outcome.data?.message,
    error: outcome.error,
  };
}

export async function flushChatOfflineOutbox(): Promise<number> {
  if (typeof navigator !== 'undefined' && navigator.onLine === false) return 0;
  const queued = loadChatOfflineOutbox();
  if (queued.length === 0) return 0;

  const remaining: QueuedOfflineChatMessage[] = [];
  let flushedCount = 0;

  for (const item of queued) {
    const res = await sendChatMessage({
      recipientKey: item.recipientKey,
      recipientName: item.recipientName,
      text: item.text,
      clientTempId: item.clientTempId,
    });
    if (res.ok) {
      flushedCount += 1;
    } else if (res.queuedOffline) {
      remaining.push(item);
    }
  }

  saveChatOfflineOutbox(remaining);
  return flushedCount;
}

export async function markChatThreadRead(peerKey: string): Promise<boolean> {
  const profile = loadOperatorProfile();
  const deviceId = getOrCreateDeviceId();
  const outcome = await postJsonToBackendEndpoints(
    '/api/chat/read',
    {
      deviceId,
      operatorName: profile.name || 'مستخدم_عام',
      operatorPhone: profile.phone || '',
      peerKey,
    },
    { headers: buildActorHeaders() }
  );
  return outcome.ok;
}
