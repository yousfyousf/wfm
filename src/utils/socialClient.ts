import {
  deleteJsonFromBackendEndpoints,
  ensureOperatorSessionToken,
  getCachedOperatorTokenHeader,
  getJsonFromBackendEndpoints,
  getOrCreateDeviceId,
  patchJsonToBackendEndpoints,
  postJsonToBackendEndpoints,
  putJsonToBackendEndpoints,
  resolveApiEndpoints,
} from './telemetrySync';
import { loadOperatorProfile } from './operatorProfile';
import { enhanceCanvasInPlace } from './imageEnhance';
import { toUserFacingError } from './userFacingError';
import {
  getCustomProfanityRules,
  getScopedProfanityRules,
  setCustomProfanityRules,
  setScopedProfanityRules,
  type ScopedProfanityRulesConfig,
} from './profanityFilter';
import {
  IDB_CHAT_OUTBOX_KEY,
  IDB_COMMENTS_OUTBOX_KEY,
  IDB_POSTS_OUTBOX_KEY,
  notifyOutboxChanged,
  readStorageArrayWithFallback,
  setLastSyncError,
  setMemoryPendingCount,
  upsertFifoQueueItem,
  writeStorageJsonResilient,
} from './outboxQueue';
import { shouldKeepQueued } from './adaptiveSync';
import { isAuthoritativeEmptyFirstPage } from './feedMerge';

export interface CommunityPostReadState {
  ok: boolean;
  seenPostIds: string[];
  lastSeenPostAt?: string;
  initialized: boolean;
  error?: string;
}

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

export interface SocialPostVideoRendition {
  mediaId: string;
  label: string;
  width: number;
  height: number;
  bitrateKbps: number;
  mimeType: string;
  sizeBytes: number;
  /** Signed, expiring stream URL issued by the server with the feed. */
  url?: string;
}

export interface SocialPostVideo {
  durationSec: number;
  width: number;
  height: number;
  posterDataUrl?: string;
  renditions: SocialPostVideoRendition[];
}

export interface SocialPostItem {
  id: string;
  authorKey: string;
  authorDeviceId: string;
  authorName: string;
  authorBio?: string;
  authorAvatarDataUrl?: string;
  title?: string;
  text: string;
  imageDataUrl?: string;
  video?: SocialPostVideo;
  isPinned?: boolean;
  likedBy?: string[];
  createdAt: string;
  updatedAt?: string;
  editedAt?: string;
}

/** Signed media URLs arrive root-relative; pin them to the backend origin. */
export function absolutizePostVideoUrls(post: SocialPostItem): SocialPostItem {
  if (!post.video) return post;
  const probe = resolveApiEndpoints('/api/media/probe')[0] || '/api/media/probe';
  const origin = probe.startsWith('http') ? new URL(probe).origin : '';
  if (!origin) return post;
  return {
    ...post,
    video: {
      ...post.video,
      renditions: post.video.renditions.map((r) =>
        r.url && r.url.startsWith('/') ? { ...r, url: `${origin}${r.url}` } : r
      ),
    },
  };
}

export interface PostsPage {
  ok: boolean;
  posts: SocialPostItem[];
  nextCursor: string | null;
  hasMore: boolean;
  total: number;
  isAuthoritativeEmpty?: boolean;
  error?: string;
}

export interface ChatThreadSummary {
  peerKey: string;
  peerName: string;
  peerBio?: string;
  peerAvatarDataUrl?: string;
  lastMessageText: string;
  lastMessageAt: string;
  unreadCount: number;
  kind?: 'direct' | 'group';
  groupId?: string;
  participantKeys?: string[];
  participantCount?: number;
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
  groupId?: string;
  readBy?: Record<string, string>;
  hiddenForEveryoneAt?: string;
}

export const PROFILE_LOCAL_CACHE_KEY = 'balaghat_social_profile_cache_v1';
export const CHAT_OUTBOX_STORAGE_KEY = 'balaghat_chat_offline_outbox_v1';
export const POSTS_OUTBOX_STORAGE_KEY = 'balaghat_posts_offline_outbox_v1';

export interface QueuedOfflinePost {
  clientTempId: string;
  text: string;
  imageDataUrl?: string;
  createdAt: string;
}

let postsOutboxMemory: QueuedOfflinePost[] = [];

export function loadPostsOfflineOutbox(): QueuedOfflinePost[] {
  if (typeof window === 'undefined') return [];
  try {
    const raw = window.localStorage.getItem(POSTS_OUTBOX_STORAGE_KEY);
    const parsed = raw ? JSON.parse(raw) : null;
    if (Array.isArray(parsed)) {
      return parsed.length >= postsOutboxMemory.length ? parsed : postsOutboxMemory;
    }
  } catch {
    // ignore storage read error
  }
  return postsOutboxMemory;
}

export function savePostsOfflineOutbox(items: QueuedOfflinePost[]): void {
  const bounded = items.slice(-50);
  postsOutboxMemory = bounded;
  if (typeof window === 'undefined') return;
  writeStorageJsonResilient(POSTS_OUTBOX_STORAGE_KEY, IDB_POSTS_OUTBOX_KEY, bounded, {
    trackArrayCount: true,
  });
}

export function enqueueOfflinePost(post: QueuedOfflinePost): QueuedOfflinePost[] {
  const current = loadPostsOfflineOutbox();
  const next = upsertFifoQueueItem(current, post, 50);
  if (next !== current) {
    savePostsOfflineOutbox(next);
  }
  return next;
}

function buildActorQuery(): string {
  const profile = loadOperatorProfile();
  const deviceId = getOrCreateDeviceId();
  const params = new URLSearchParams();
  if (deviceId) params.set('deviceId', deviceId);
  if (profile.name) params.set('operatorName', profile.name);
  return params.toString();
}

function buildActorHeaders(): Record<string, string> {
  const profile = loadOperatorProfile();
  const deviceId = getOrCreateDeviceId().replace(/[^\x20-\x7E]/g, '');
  void profile;
  return { 'X-Device-Id': deviceId };
}

export async function compressImageFileToDataUrl(
  file: File,
  options?: { maxSide?: number; maxDataUrlLength?: number; quality?: number; enhance?: boolean }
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
    // صور العدادات تتحسّن تلقائيًا قبل الحفظ بدل التنبيه على جودتها
    if (options?.enhance) enhanceCanvasInPlace(canvas);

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

export async function syncRemoteProfanityRules(
  force = false
): Promise<{ ok: boolean; blockedWords: string[]; allowedWords: string[] } & ScopedProfanityRulesConfig> {
  if (typeof navigator !== 'undefined' && navigator.onLine === false) {
    return { ok: false, ...getScopedProfanityRules(), ...getCustomProfanityRules() };
  }
  const now = Date.now();
  if (!force && now - lastProfanitySyncAt < 8_000) {
    return { ok: true, ...getScopedProfanityRules(), ...getCustomProfanityRules() };
  }
  try {
    const outcome = await getJsonFromBackendEndpoints<{
      ok?: boolean;
      posts?: { enabled?: boolean; blockedWords?: string[]; allowedWords?: string[] };
      chat?: { enabled?: boolean; blockedWords?: string[]; allowedWords?: string[] };
      blockedWords?: string[];
      allowedWords?: string[];
    }>('/api/social/profanity-rules', { timeoutMs: 2_500 });
    if (outcome.ok && outcome.data) {
      lastProfanitySyncAt = Date.now();
      if (outcome.data.posts || outcome.data.chat) {
        const scoped = setScopedProfanityRules({
          ...(outcome.data.posts ? { posts: outcome.data.posts } : {}),
          ...(outcome.data.chat ? { chat: outcome.data.chat } : {}),
        });
        return { ok: true, ...scoped, ...getCustomProfanityRules() };
      }
      const flat = setCustomProfanityRules({
        blockedWords: Array.isArray(outcome.data.blockedWords) ? outcome.data.blockedWords : [],
        allowedWords: Array.isArray(outcome.data.allowedWords) ? outcome.data.allowedWords : [],
      });
      return { ok: true, ...getScopedProfanityRules(), ...flat };
    }
  } catch {
    // ignore offline errors
  }
  return { ok: false, ...getScopedProfanityRules(), ...getCustomProfanityRules() };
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
    posts: (outcome.data?.posts || []).map(absolutizePostVideoUrls),
    error: outcome.error,
  };
}

export interface CommunityNotificationPost {
  id: string;
  authorKey: string;
  authorName: string;
  title?: string;
  text: string;
  createdAt: string;
  isPinned?: boolean;
}

export async function fetchCommunityNotificationPostsPage(params?: {
  since?: string;
  cursor?: string | null;
  limit?: number;
}): Promise<Omit<PostsPage, 'posts'> & { posts: CommunityNotificationPost[] }> {
  const qs = new URLSearchParams(buildActorQuery());
  qs.set('limit', String(params?.limit ?? 30));
  if (params?.since) qs.set('since', params.since);
  if (params?.cursor) qs.set('cursor', params.cursor);
  const outcome = await getJsonFromBackendEndpoints<{
    ok: boolean;
    posts?: CommunityNotificationPost[];
    nextCursor?: string | null;
    hasMore?: boolean;
    total?: number;
  }>(`/api/community/posts/notification-feed?${qs.toString()}`, {
    headers: buildActorHeaders(),
  });
  return {
    ok: outcome.ok,
    posts: outcome.data?.posts || [],
    nextCursor: outcome.data?.nextCursor ?? null,
    hasMore: Boolean(outcome.data?.hasMore),
    total: outcome.data?.total ?? (outcome.data?.posts || []).length,
    error: outcome.error,
  };
}

export async function fetchCommunityPostReadState(): Promise<CommunityPostReadState> {
  const outcome = await getJsonFromBackendEndpoints<{
    ok: boolean;
    seenPostIds?: string[];
    lastSeenPostAt?: string;
    initialized?: boolean;
  }>('/api/community/posts/read-state', { headers: buildActorHeaders() });
  return {
    ok: outcome.ok,
    seenPostIds: outcome.data?.seenPostIds || [],
    ...(outcome.data?.lastSeenPostAt ? { lastSeenPostAt: outcome.data.lastSeenPostAt } : {}),
    initialized: outcome.data?.initialized === true,
    error: outcome.error,
  };
}

export async function markCommunityPostsSeen(params: {
  postIds: string[];
  lastSeenPostAt?: string;
  initialized?: boolean;
}): Promise<CommunityPostReadState> {
  const outcome = await postJsonToBackendEndpoints<{
    ok: boolean;
    seenPostIds?: string[];
    lastSeenPostAt?: string;
    initialized?: boolean;
  }>('/api/community/posts/read-state', params, { headers: buildActorHeaders() });
  return {
    ok: outcome.ok,
    seenPostIds: outcome.data?.seenPostIds || [],
    ...(outcome.data?.lastSeenPostAt ? { lastSeenPostAt: outcome.data.lastSeenPostAt } : {}),
    initialized: outcome.data?.initialized === true,
    error: outcome.error,
  };
}

export async function fetchPostsPage(params?: {
  limit?: number;
  cursor?: string | null;
}): Promise<PostsPage> {
  void syncRemoteProfanityRules();
  const qs = new URLSearchParams(buildActorQuery());
  qs.set('limit', String(params?.limit ?? 10));
  if (params?.cursor) qs.set('cursor', params.cursor);
  const outcome = await getJsonFromBackendEndpoints<{
    ok: boolean;
    posts?: SocialPostItem[];
    nextCursor?: string | null;
    hasMore?: boolean;
    total?: number;
  }>(`/api/posts?${qs.toString()}`, { headers: buildActorHeaders() });
  return {
    ok: outcome.ok,
    posts: (outcome.data?.posts || []).map(absolutizePostVideoUrls),
    nextCursor: outcome.data?.nextCursor ?? null,
    hasMore: Boolean(outcome.data?.hasMore),
    total: outcome.data?.total ?? (outcome.data?.posts || []).length,
    isAuthoritativeEmpty:
      outcome.ok && isAuthoritativeEmptyFirstPage(outcome.data, params?.cursor),
    error: outcome.error,
  };
}

export interface CommunityPostTranslation {
  title: string;
  text: string;
}

export interface CommunityPostTranslationResult {
  ok: boolean;
  translation?: CommunityPostTranslation;
  errorCode?: string;
  error?: string;
}

/** Translate a visible, server-stored post only after the user requests it. */
export async function translateCommunityPost(
  postId: string,
  targetLanguage: 'ar' | 'en'
): Promise<CommunityPostTranslationResult> {
  const outcome = await postJsonToBackendEndpoints<CommunityPostTranslationResult>(
    `/api/community/posts/${encodeURIComponent(postId)}/translate`,
    { targetLanguage },
    { headers: buildActorHeaders(), timeoutMs: 35_000 }
  );
  return {
    ok: outcome.ok && outcome.data?.ok === true,
    ...(outcome.data?.translation ? { translation: outcome.data.translation } : {}),
    ...(outcome.data?.errorCode ? { errorCode: outcome.data.errorCode } : {}),
    ...(outcome.error ? { error: outcome.error } : {}),
  };
}

export async function fetchShortsPage(params?: {
  limit?: number;
  cursor?: string | null;
}): Promise<PostsPage> {
  const qs = new URLSearchParams(buildActorQuery());
  qs.set('limit', String(params?.limit ?? 6));
  if (params?.cursor) qs.set('cursor', params.cursor);
  const outcome = await getJsonFromBackendEndpoints<{
    ok: boolean;
    posts?: SocialPostItem[];
    nextCursor?: string | null;
    hasMore?: boolean;
    total?: number;
  }>(`/api/posts/shorts?${qs.toString()}`, { headers: buildActorHeaders() });
  return {
    ok: outcome.ok,
    posts: (outcome.data?.posts || []).map(absolutizePostVideoUrls),
    nextCursor: outcome.data?.nextCursor ?? null,
    hasMore: Boolean(outcome.data?.hasMore),
    total: outcome.data?.total ?? (outcome.data?.posts || []).length,
    error: outcome.error,
  };
}

/**
 * Upload one encoded video rendition (binary body) with real progress.
 * Tries the resolved backend endpoints in order, like the JSON helpers.
 */
export async function uploadVideoRendition(params: {
  blob: Blob;
  mimeType: string;
  label: string;
  width: number;
  height: number;
  bitrateKbps: number;
  durationSec: number;
  onProgress?: (ratio: number) => void;
}): Promise<{ ok: boolean; mediaId?: string; sizeBytes?: number; error?: string }> {
  await ensureOperatorSessionToken().catch(() => null);
  const qs = new URLSearchParams({
    label: params.label,
    width: String(params.width),
    height: String(params.height),
    bitrateKbps: String(params.bitrateKbps),
    durationSec: String(Math.max(1, Math.round(params.durationSec))),
  });
  const endpoints = resolveApiEndpoints(`/api/posts/media?${qs.toString()}`);
  const headers: Record<string, string> = {
    ...buildActorHeaders(),
    ...getCachedOperatorTokenHeader(),
    'Content-Type': params.mimeType,
    'X-Requested-With': 'XMLHttpRequest',
  };
  let lastError = 'تعذر رفع الفيديو.';
  for (const endpoint of endpoints) {
    try {
      const result = await new Promise<{ status: number; text: string }>((resolve, reject) => {
        const xhr = new XMLHttpRequest();
        xhr.open('POST', endpoint, true);
        xhr.withCredentials = endpoint.startsWith('/') || endpoint.startsWith(window.location.origin);
        for (const [key, value] of Object.entries(headers)) xhr.setRequestHeader(key, value);
        xhr.upload.onprogress = (event) => {
          if (event.lengthComputable) params.onProgress?.(event.loaded / event.total);
        };
        xhr.onload = () => resolve({ status: xhr.status, text: xhr.responseText || '' });
        xhr.onerror = () => reject(new Error('network'));
        xhr.ontimeout = () => reject(new Error('timeout'));
        xhr.timeout = 120_000;
        xhr.send(params.blob);
      });
      let parsed: { ok?: boolean; media?: { id?: string; sizeBytes?: number }; error?: string } = {};
      try {
        parsed = JSON.parse(result.text) as typeof parsed;
      } catch {
        // non-JSON response: fall through to status handling
      }
      if (result.status >= 200 && result.status < 300 && parsed.ok && parsed.media?.id) {
        params.onProgress?.(1);
        return { ok: true, mediaId: parsed.media.id, sizeBytes: parsed.media.sizeBytes };
      }
      lastError = parsed.error || lastError;
      // A structured rejection (size/format/permission) will not heal on
      // another origin; only network/5xx failures try the next endpoint.
      if (result.status >= 400 && result.status < 500) break;
    } catch {
      lastError = 'تعذر الاتصال بالخادم أثناء رفع الفيديو.';
    }
  }
  return { ok: false, error: lastError };
}

export async function createSocialPost(params: {
  text: string;
  imageDataUrl?: string;
  video?: SocialPostVideo;
  clientTempId?: string;
}): Promise<{ ok: boolean; queuedOffline?: boolean; post?: SocialPostItem; error?: string }> {
  const profile = loadOperatorProfile();
  const deviceId = getOrCreateDeviceId();
  const clientTempId =
    params.clientTempId ||
    `post_tmp_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 7)}`;

  if (typeof navigator !== 'undefined' && navigator.onLine === false) {
    if (params.video) {
      // Video renditions already live on the server; queueing the post
      // offline would orphan them, so video posts require a connection.
      return {
        ok: false,
        error: 'نشر الفيديو يحتاج اتصالاً بالإنترنت. أعد المحاولة عند عودة الاتصال.',
      };
    }
    enqueueOfflinePost({
      clientTempId,
      text: params.text,
      ...(params.imageDataUrl ? { imageDataUrl: params.imageDataUrl } : {}),
      createdAt: new Date().toISOString(),
    });
    return {
      ok: false,
      queuedOffline: true,
      error: 'لا يوجد اتصال — تم حفظ المنشور في صندوق الانتظار وسيُنشر فور عودة الاتصال.',
    };
  }

  await syncRemoteProfanityRules();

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
      clientTempId,
      ...(params.imageDataUrl ? { imageDataUrl: params.imageDataUrl } : {}),
      ...(params.video ? { video: params.video } : {}),
    },
    { headers: buildActorHeaders() }
  );

  if (!outcome.ok && !params.video && shouldKeepQueued(outcome)) {
    // Raw diagnostics stay in the [SyncDiag] console log; users only see a
    // short Arabic message without backend URLs or device ids.
    setLastSyncError(
      toUserFacingError(outcome.error, 'تعذر الوصول للخادم أثناء نشر البوست')
    );
    enqueueOfflinePost({
      clientTempId,
      text: params.text,
      ...(params.imageDataUrl ? { imageDataUrl: params.imageDataUrl } : {}),
      createdAt: new Date().toISOString(),
    });
    return {
      ok: false,
      queuedOffline: true,
      error: 'تعذر الاتصال بالخادم — تم حفظ البوست في صندوق الانتظار وسيرفع تلقائياً فور عودة الاتصال.',
    };
  }

  if (outcome.ok) {
    setLastSyncError(null);
  } else if (outcome.error) {
    setLastSyncError(toUserFacingError(outcome.error, 'تعذر الاتصال بالخادم، حاول لاحقاً.'));
  }

  return {
    ok: outcome.ok,
    post: outcome.data?.post ? absolutizePostVideoUrls(outcome.data.post) : undefined,
    error: outcome.error,
  };
}

let isFlushingPosts = false;

export async function flushPostsOfflineOutbox(): Promise<number> {
  if (isFlushingPosts) return 0;
  if (typeof navigator !== 'undefined' && navigator.onLine === false) return 0;
  const queued = await readStorageArrayWithFallback<QueuedOfflinePost>(
    POSTS_OUTBOX_STORAGE_KEY,
    IDB_POSTS_OUTBOX_KEY
  );
  if (queued.length === 0) {
    if (postsOutboxMemory.length > 0) savePostsOfflineOutbox([]);
    return 0;
  }

  isFlushingPosts = true;
  const remaining: QueuedOfflinePost[] = [];
  let flushedCount = 0;

  try {
    for (let i = 0; i < queued.length; i += 1) {
      const item = queued[i];
      const res = await createSocialPost({
        text: item.text,
        imageDataUrl: item.imageDataUrl,
        clientTempId: item.clientTempId,
      });
      if (res.ok) {
        flushedCount += 1;
      } else if (res.queuedOffline) {
        // Strict FIFO: pause on connectivity failure and keep remaining items in exact order
        remaining.push(item, ...queued.slice(i + 1));
        break;
      }
    }
    savePostsOfflineOutbox(remaining);
    return flushedCount;
  } finally {
    isFlushingPosts = false;
  }
}

export async function updateSocialPost(
  postId: string,
  params: { text?: string; imageDataUrl?: string; removeImage?: boolean; removeVideo?: boolean }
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

export async function togglePostLike(
  postId: string
): Promise<{ ok: boolean; liked?: boolean; likeCount?: number; post?: SocialPostItem; error?: string }> {
  const profile = loadOperatorProfile();
  const outcome = await postJsonToBackendEndpoints<{
    ok: boolean;
    liked?: boolean;
    likeCount?: number;
    post?: SocialPostItem;
  }>(
    `/api/posts/${encodeURIComponent(postId)}/like`,
    {
      deviceId: getOrCreateDeviceId(),
      operatorName: profile.name || 'مستخدم_عام',
      operatorPhone: profile.phone || '',
    },
    { headers: buildActorHeaders() }
  );
  return {
    ok: outcome.ok,
    liked: outcome.data?.liked,
    likeCount: outcome.data?.likeCount,
    post: outcome.data?.post ? absolutizePostVideoUrls(outcome.data.post) : undefined,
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

// ---------------- Post Comments (تعليقات البوستات) ----------------
export interface SocialPostComment {
  id: string;
  clientTempId?: string;
  postId: string;
  authorKey: string;
  authorName: string;
  authorPhone: string;
  text: string;
  createdAt: string;
}

export const COMMENTS_OUTBOX_STORAGE_KEY = 'balaghat_comments_offline_outbox_v1';

export interface QueuedOfflineComment {
  clientTempId: string;
  postId: string;
  text: string;
  createdAt: string;
}

let commentsOutboxMemory: QueuedOfflineComment[] = [];

export function loadCommentsOfflineOutbox(): QueuedOfflineComment[] {
  if (typeof window === 'undefined') return [];
  try {
    const raw = window.localStorage.getItem(COMMENTS_OUTBOX_STORAGE_KEY);
    const parsed = raw ? JSON.parse(raw) : null;
    if (Array.isArray(parsed)) {
      return parsed.length >= commentsOutboxMemory.length ? parsed : commentsOutboxMemory;
    }
  } catch {
    // ignore storage read error
  }
  return commentsOutboxMemory;
}

export function saveCommentsOfflineOutbox(items: QueuedOfflineComment[]): void {
  const bounded = items.slice(-50);
  commentsOutboxMemory = bounded;
  if (typeof window === 'undefined') return;
  writeStorageJsonResilient(COMMENTS_OUTBOX_STORAGE_KEY, IDB_COMMENTS_OUTBOX_KEY, bounded, {
    trackArrayCount: true,
  });
}

export function enqueueOfflineComment(comment: QueuedOfflineComment): QueuedOfflineComment[] {
  const current = loadCommentsOfflineOutbox();
  const next = upsertFifoQueueItem(current, comment, 50);
  if (next !== current) {
    saveCommentsOfflineOutbox(next);
  }
  return next;
}

export async function fetchPostComments(
  postId: string
): Promise<{ ok: boolean; comments: SocialPostComment[]; error?: string }> {
  const qs = buildActorQuery();
  const outcome = await getJsonFromBackendEndpoints<{
    ok: boolean;
    comments?: SocialPostComment[];
  }>(`/api/posts/${encodeURIComponent(postId)}/comments?${qs}`, {
    headers: buildActorHeaders(),
  });
  return {
    ok: outcome.ok,
    comments: outcome.data?.comments || [],
    error: outcome.error,
  };
}

export async function createPostComment(
  postId: string,
  text: string,
  clientTempId?: string
): Promise<{ ok: boolean; queuedOffline?: boolean; comment?: SocialPostComment; error?: string }> {
  const profile = loadOperatorProfile();
  const deviceId = getOrCreateDeviceId();
  const cleanId =
    clientTempId ||
    `comment_tmp_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 7)}`;

  const enqueueAndQueue = (): { ok: boolean; queuedOffline: true; error: string } => {
    enqueueOfflineComment({
      clientTempId: cleanId,
      postId,
      text,
      createdAt: new Date().toISOString(),
    });
    return {
      ok: false,
      queuedOffline: true,
      error: 'تم حفظ تعليقك في صندوق الانتظار وسيُنشر فور عودة الاتصال.',
    };
  };

  if (typeof navigator !== 'undefined' && navigator.onLine === false) {
    return enqueueAndQueue();
  }

  const outcome = await postJsonToBackendEndpoints<{
    ok: boolean;
    comment?: SocialPostComment;
  }>(
    `/api/posts/${encodeURIComponent(postId)}/comments`,
    {
      deviceId,
      operatorName: profile.name || 'مستخدم_عام',
      operatorPhone: profile.phone || '',
      text,
      clientTempId: cleanId,
    },
    { headers: buildActorHeaders() }
  );

  if (!outcome.ok && shouldKeepQueued(outcome)) {
    setLastSyncError(toUserFacingError(outcome.error, 'تعذر الوصول للخادم أثناء إرسال التعليق'));
    return enqueueAndQueue();
  }

  if (outcome.ok) {
    setLastSyncError(null);
  } else if (outcome.error) {
    setLastSyncError(toUserFacingError(outcome.error, 'تعذر الاتصال بالخادم، حاول لاحقاً.'));
  }

  return {
    ok: outcome.ok,
    comment: outcome.data?.comment,
    error: outcome.error,
  };
}

export async function deletePostComment(
  postId: string,
  commentId: string
): Promise<{ ok: boolean; error?: string }> {
  const qs = buildActorQuery();
  const outcome = await deleteJsonFromBackendEndpoints(
    `/api/posts/${encodeURIComponent(postId)}/comments/${encodeURIComponent(commentId)}?${qs}`,
    { headers: buildActorHeaders() }
  );
  return {
    ok: outcome.ok,
    error: outcome.error,
  };
}

let isFlushingComments = false;

export async function flushCommentsOfflineOutbox(): Promise<number> {
  if (isFlushingComments) return 0;
  if (typeof navigator !== 'undefined' && navigator.onLine === false) return 0;
  const queued = await readStorageArrayWithFallback<QueuedOfflineComment>(
    COMMENTS_OUTBOX_STORAGE_KEY,
    IDB_COMMENTS_OUTBOX_KEY
  );
  if (queued.length === 0) {
    if (commentsOutboxMemory.length > 0) saveCommentsOfflineOutbox([]);
    return 0;
  }

  isFlushingComments = true;
  const remaining: QueuedOfflineComment[] = [];
  let flushedCount = 0;

  try {
    for (let i = 0; i < queued.length; i += 1) {
      const item = queued[i];
      const res = await createPostComment(item.postId, item.text, item.clientTempId);
      if (res.ok) {
        flushedCount += 1;
      } else if (res.queuedOffline) {
        // Strict FIFO: keep remaining items in exact order on connectivity failure
        remaining.push(item, ...queued.slice(i + 1));
        break;
      }
    }
    saveCommentsOfflineOutbox(remaining);
    return flushedCount;
  } finally {
    isFlushingComments = false;
  }
}

// ---------------- Chat & Offline Outbox ----------------
export interface QueuedOfflineChatMessage {
  clientTempId: string;
  recipientKey: string;
  recipientName: string;
  text: string;
  createdAt: string;
  groupId?: string;
}

let chatOutboxMemory: QueuedOfflineChatMessage[] = [];

export function loadChatOfflineOutbox(): QueuedOfflineChatMessage[] {
  if (typeof window === 'undefined') return [];
  try {
    const raw = window.localStorage.getItem(CHAT_OUTBOX_STORAGE_KEY);
    const parsed = raw ? JSON.parse(raw) : null;
    if (Array.isArray(parsed)) {
      return parsed.length >= chatOutboxMemory.length ? parsed : chatOutboxMemory;
    }
  } catch {
    // ignore storage read error
  }
  return chatOutboxMemory;
}

export function saveChatOfflineOutbox(items: QueuedOfflineChatMessage[]): void {
  const bounded = items.slice(-100);
  chatOutboxMemory = bounded;
  if (typeof window === 'undefined') return;
  writeStorageJsonResilient(CHAT_OUTBOX_STORAGE_KEY, IDB_CHAT_OUTBOX_KEY, bounded, {
    trackArrayCount: true,
  });
}

export function enqueueOfflineChatMessage(
  msg: QueuedOfflineChatMessage
): QueuedOfflineChatMessage[] {
  const current = loadChatOfflineOutbox();
  const next = upsertFifoQueueItem(current, msg, 100);
  if (next !== current) {
    saveChatOfflineOutbox(next);
  }
  return next;
}

export async function hydrateSocialOutboxesFromIdb(): Promise<{
  postsCount: number;
  chatCount: number;
  commentsCount: number;
}> {
  if (typeof window === 'undefined') return { postsCount: 0, chatCount: 0, commentsCount: 0 };
  const [posts, chats, comments] = await Promise.all([
    readStorageArrayWithFallback<QueuedOfflinePost>(
      POSTS_OUTBOX_STORAGE_KEY,
      IDB_POSTS_OUTBOX_KEY
    ),
    readStorageArrayWithFallback<QueuedOfflineChatMessage>(
      CHAT_OUTBOX_STORAGE_KEY,
      IDB_CHAT_OUTBOX_KEY
    ),
    readStorageArrayWithFallback<QueuedOfflineComment>(
      COMMENTS_OUTBOX_STORAGE_KEY,
      IDB_COMMENTS_OUTBOX_KEY
    ),
  ]);
  if (posts.length > 0) {
    postsOutboxMemory = posts;
    setMemoryPendingCount(POSTS_OUTBOX_STORAGE_KEY, posts.length);
  }
  if (chats.length > 0) {
    chatOutboxMemory = chats;
    setMemoryPendingCount(CHAT_OUTBOX_STORAGE_KEY, chats.length);
  }
  if (comments.length > 0) {
    commentsOutboxMemory = comments;
    setMemoryPendingCount(COMMENTS_OUTBOX_STORAGE_KEY, comments.length);
  }
  if (posts.length > 0 || chats.length > 0 || comments.length > 0) {
    notifyOutboxChanged();
  }
  return { postsCount: posts.length, chatCount: chats.length, commentsCount: comments.length };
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

export async function fetchChatMessages(
  peerKey: string,
  page?: { limit?: number; beforeId?: string | null }
): Promise<{
  ok: boolean;
  callerKey?: string;
  messages: InternalChatMessage[];
  hasMore: boolean;
  nextBeforeId: string | null;
  total: number;
  error?: string;
}> {
  const qs = new URLSearchParams(buildActorQuery());
  const isGroup = peerKey.startsWith('group:');
  const groupId = isGroup ? peerKey.slice('group:'.length) : '';
  if (!isGroup) qs.set('peerKey', peerKey);
  if (page) {
    qs.set('limit', String(page.limit ?? 40));
    if (page.beforeId) qs.set('beforeId', page.beforeId);
  }
  const outcome = await getJsonFromBackendEndpoints<{
    ok: boolean;
    callerKey?: string;
    messages?: InternalChatMessage[];
    hasMore?: boolean;
    nextBeforeId?: string | null;
    total?: number;
  }>(isGroup ? `/api/groups/${encodeURIComponent(groupId)}/messages?${qs.toString()}` : `/api/chat/messages?${qs.toString()}`, {
    headers: buildActorHeaders(),
  });
  return {
    ok: outcome.ok,
    callerKey: outcome.data?.callerKey,
    messages: outcome.data?.messages || [],
    hasMore: Boolean(outcome.data?.hasMore),
    nextBeforeId: outcome.data?.nextBeforeId ?? null,
    total: outcome.data?.total ?? (outcome.data?.messages || []).length,
    error: outcome.error,
  };
}

export async function sendChatMessage(params: {
  recipientKey?: string;
  recipientName?: string;
  groupId?: string;
  text: string;
  clientTempId?: string;
}): Promise<{
  ok: boolean;
  queuedOffline?: boolean;
  message?: InternalChatMessage;
  error?: string;
}> {
  const profile = loadOperatorProfile();
  const deviceId = getOrCreateDeviceId();
  const clientTempId =
    params.clientTempId ||
    `tmp_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 7)}`;

  if (typeof navigator !== 'undefined' && navigator.onLine === false) {
    enqueueOfflineChatMessage({
      clientTempId,
      recipientKey: params.recipientKey || '',
      recipientName: params.recipientName || '',
      text: params.text,
      createdAt: new Date().toISOString(),
      ...(params.groupId ? { groupId: params.groupId } : {}),
    });
    return {
      ok: false,
      queuedOffline: true,
      error: 'لا يوجد اتصال — تم حفظ الرسالة في الانتظار.',
    };
  }

  await syncRemoteProfanityRules();

  const endpoint = params.groupId ? `/api/groups/${encodeURIComponent(params.groupId)}/messages` : '/api/chat/messages';
  const outcome = await postJsonToBackendEndpoints<{
    ok: boolean;
    message?: InternalChatMessage;
  }>(
    endpoint,
    {
      deviceId,
      operatorName: profile.name || 'مستخدم_عام',
      operatorPhone: profile.phone || '',
      ...(params.groupId ? { groupId: params.groupId } : { recipientKey: params.recipientKey, recipientName: params.recipientName }),
      text: params.text,
      clientTempId,
    },
    { headers: buildActorHeaders() }
  );

  if (!outcome.ok && shouldKeepQueued(outcome)) {
    setLastSyncError(
      toUserFacingError(outcome.error, 'تعذر الوصول للخادم أثناء إرسال الرسالة')
    );
    enqueueOfflineChatMessage({
      clientTempId,
      recipientKey: params.recipientKey || '',
      recipientName: params.recipientName || '',
      text: params.text,
      createdAt: new Date().toISOString(),
      ...(params.groupId ? { groupId: params.groupId } : {}),
    });
    return {
      ok: false,
      queuedOffline: true,
      error: 'تعذر الاتصال بالخادم — تم حفظ الرسالة في الانتظار وستُرسل فور عودة الاتصال.',
    };
  }

  if (outcome.ok) {
    setLastSyncError(null);
  } else if (outcome.error) {
    setLastSyncError(toUserFacingError(outcome.error, 'تعذر الاتصال بالخادم، حاول لاحقاً.'));
  }

  return {
    ok: outcome.ok,
    message: outcome.data?.message,
    error: outcome.error,
  };
}

let isFlushingChat = false;

export async function flushChatOfflineOutbox(): Promise<number> {
  if (isFlushingChat) return 0;
  if (typeof navigator !== 'undefined' && navigator.onLine === false) return 0;
  const queued = await readStorageArrayWithFallback<QueuedOfflineChatMessage>(
    CHAT_OUTBOX_STORAGE_KEY,
    IDB_CHAT_OUTBOX_KEY
  );
  if (queued.length === 0) {
    if (chatOutboxMemory.length > 0) saveChatOfflineOutbox([]);
    return 0;
  }

  isFlushingChat = true;
  const remaining: QueuedOfflineChatMessage[] = [];
  let flushedCount = 0;

  try {
    for (let i = 0; i < queued.length; i += 1) {
      const item = queued[i];
      const res = await sendChatMessage({
        recipientKey: item.recipientKey,
        recipientName: item.recipientName,
        ...(item.groupId ? { groupId: item.groupId } : {}),
        text: item.text,
        clientTempId: item.clientTempId,
      });
      if (res.ok) {
        flushedCount += 1;
      } else if (res.queuedOffline) {
        remaining.push(item, ...queued.slice(i + 1));
        break;
      }
    }
    saveChatOfflineOutbox(remaining);
    return flushedCount;
  } finally {
    isFlushingChat = false;
  }
}

export async function markChatThreadRead(peerKey: string): Promise<boolean> {
  const profile = loadOperatorProfile();
  const deviceId = getOrCreateDeviceId();
  const isGroup = peerKey.startsWith('group:');
  const target = isGroup ? peerKey.slice('group:'.length) : peerKey;
  const outcome = await postJsonToBackendEndpoints(
    isGroup ? `/api/groups/${encodeURIComponent(target)}/read` : '/api/chat/read',
    {
      deviceId,
      operatorName: profile.name || 'مستخدم_عام',
      operatorPhone: profile.phone || '',
      ...(isGroup ? { groupId: target } : { peerKey: target }),
    },
    { headers: buildActorHeaders() }
  );
  return outcome.ok;
}

export async function createChatGroup(params: {
  title: string;
  memberKeys: string[];
}): Promise<{ ok: boolean; group?: { id: string; title: string }; error?: string }> {
  const profile = loadOperatorProfile();
  const outcome = await postJsonToBackendEndpoints<{ ok?: boolean; group?: { id: string; title: string }; error?: string }>(
    '/api/groups',
    {
      title: params.title,
      memberKeys: params.memberKeys,
      deviceId: getOrCreateDeviceId(),
      operatorName: profile.name || 'مستخدم_عام',
      operatorPhone: profile.phone || '',
    },
    { headers: buildActorHeaders() }
  );
  return { ok: outcome.ok && Boolean(outcome.data?.group), group: outcome.data?.group, error: outcome.error || outcome.data?.error };
}

export async function hideChatMessage(
  messageId: string,
  scope: 'me' | 'everyone'
): Promise<{ ok: boolean; error?: string }> {
  const profile = loadOperatorProfile();
  const outcome = await postJsonToBackendEndpoints<{ ok?: boolean; error?: string }>(
    `/api/chat/messages/${encodeURIComponent(messageId)}/hide`,
    {
      scope,
      deviceId: getOrCreateDeviceId(),
      operatorName: profile.name || 'مستخدم_عام',
      operatorPhone: profile.phone || '',
    },
    { headers: buildActorHeaders() }
  );
  return { ok: outcome.ok && Boolean(outcome.data?.ok), error: outcome.error || outcome.data?.error };
}

// ---------------- WhatsApp import (official webhook inbox) ----------------
export interface WhatsAppImportItem {
  id: string;
  messageId: string;
  from: string;
  senderName: string;
  text: string;
  receivedAt: string;
  status: 'pending' | 'imported' | 'rejected' | 'failed';
  error?: string;
}

export interface WhatsAppImportHealth {
  configured: boolean;
  pending: number;
  failed: number;
  imported: number;
  lastReceivedAt: string | null;
}

export async function fetchWhatsAppImports(): Promise<{
  ok: boolean;
  health?: WhatsAppImportHealth;
  items: WhatsAppImportItem[];
  error?: string;
}> {
  const qs = buildActorQuery();
  const outcome = await getJsonFromBackendEndpoints<{
    ok: boolean;
    health?: WhatsAppImportHealth;
    items?: WhatsAppImportItem[];
  }>(`/api/whatsapp/imports?${qs}`, { headers: buildActorHeaders() });
  return {
    ok: outcome.ok,
    health: outcome.data?.health,
    items: outcome.data?.items || [],
    error: outcome.error,
  };
}

export async function markWhatsAppImport(
  id: string,
  status: 'imported' | 'rejected' | 'pending'
): Promise<{ ok: boolean; error?: string }> {
  const profile = loadOperatorProfile();
  const outcome = await patchJsonToBackendEndpoints<{ ok: boolean }>(
    `/api/whatsapp/imports/${encodeURIComponent(id)}`,
    {
      deviceId: getOrCreateDeviceId(),
      operatorName: profile.name || 'مستخدم_عام',
      operatorPhone: profile.phone || '',
      status,
    },
    { headers: buildActorHeaders() }
  );
  return { ok: outcome.ok, error: outcome.error };
}
