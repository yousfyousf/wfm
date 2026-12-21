import crypto from 'node:crypto';
import { sanitizePhoneField, sanitizeTextField } from './securityUtils.js';
import { containsProfanity } from '../src/utils/profanityFilter.ts';
import {
  atomicWriteJsonSync,
  readJsonWithBackupFallback,
} from './persistentJsonStore.js';
import {
  normalizeDurableVersion,
  type DurableCollectionLoadResult,
  type DurableSnapshotLoadResult,
  type KnownDurableVersion,
} from './durableAdapter.js';
import type {
  CommunityPostTranslationCacheRecord,
} from './communityPostTranslationCache.js';

export type {
  DurableCollectionLoadResult,
  DurableSnapshotLoadResult,
  KnownDurableVersion,
} from './durableAdapter.js';

const MAX_PROFILES = 600;
const MAX_POSTS = 300;
const MAX_POST_COMMENTS = 2000;
const MAX_COMMENTS_PER_POST = 50;
const MAX_AVATAR_DATA_URL_LEN = 140_000;
const MAX_POST_IMAGE_DATA_URL_LEN = 260_000;
const SAFE_DATA_IMAGE_RE = /^data:image\/(png|jpeg|jpg|webp);base64,[A-Za-z0-9+/=]+$/i;

export function normalizeCanonicalPhoneDigits(raw?: unknown): string {
  const preNormalized =
    typeof raw === 'string'
      ? raw
          .replace(/[٠-٩]/g, (d) => String(d.charCodeAt(0) - 0x0660))
          .replace(/[۰-۹]/g, (d) => String(d.charCodeAt(0) - 0x06f0))
      : raw;
  const digits = sanitizePhoneField(preNormalized, 30).replace(/\D/g, '');
  if (digits.length < 7) return '';
  if (digits.startsWith('00966') && digits.length >= 14) {
    return `966${digits.slice(5)}`;
  }
  if (digits.startsWith('05') && digits.length === 10) {
    return `966${digits.slice(1)}`;
  }
  if (digits.startsWith('5') && digits.length === 9) {
    return `966${digits}`;
  }
  return digits;
}

export function resolveCanonicalUserKey(params: {
  operatorPhone?: unknown;
  deviceId?: unknown;
}): string {
  const canonicalPhone = normalizeCanonicalPhoneDigits(params.operatorPhone);
  if (canonicalPhone) return `phone_${canonicalPhone}`;
  const cleanDevice = sanitizeTextField(params.deviceId, 64);
  if (cleanDevice) return `dev_${cleanDevice}`;
  return 'unknown_user';
}

export function sanitizeImageDataUrl(raw: unknown, maxLen: number): string | undefined {
  if (typeof raw !== 'string') return undefined;
  const trimmed = raw.trim();
  if (!trimmed) return undefined;
  if (trimmed.length > maxLen) return undefined;
  if (!SAFE_DATA_IMAGE_RE.test(trimmed)) return undefined;
  return trimmed;
}

export interface StoredUserProfile {
  userKey: string;
  deviceId: string;
  operatorName: string;
  operatorPhone: string;
  bio: string;
  avatarDataUrl?: string;
  updatedAt: string;
}

export const WELCOME_PINNED_POST_ID = 'post_system_welcome_pinned_v1';
export const WELCOME_PINNED_POST_TEXT =
  'أهلاً بكم من إدارة نظام المتابعة! صُمّم البرنامج بواجهة احترافية مستوحاة من أسلوب Excel لتسهيل استعراض وإدخال البيانات بسرعة عالية، مع ضمان سرعة التقارير اليومية ودقة متابعة البلاغات والأعمال الميدانية أولاً بأول.';

/**
 * True only for the untouched factory welcome post. After an ephemeral
 * redeploy (no DATABASE_URL) the store recreates exactly this default, which
 * is the one signal that lets the owner's device safely re-push its saved
 * edit. Any owner edit (title/text/image/author) makes this false, and a
 * non-default post is never overwritten by the device guard.
 */
export function isDefaultWelcomePost(post: {
  id?: unknown;
  title?: unknown;
  text?: unknown;
  imageDataUrl?: unknown;
  video?: unknown;
  authorName?: unknown;
} | null | undefined): boolean {
  if (!post || post.id !== WELCOME_PINNED_POST_ID) return false;
  return (
    !sanitizeTextField(post.title, 120) &&
    sanitizeTextField(post.text, 1500) === WELCOME_PINNED_POST_TEXT &&
    !post.imageDataUrl &&
    !post.video &&
    sanitizeTextField(post.authorName, 100) === 'إدارة نظام المتابعة'
  );
}

export interface StoredPostVideoRendition {
  mediaId: string;
  label: string;
  width: number;
  height: number;
  bitrateKbps: number;
  mimeType: string;
  sizeBytes: number;
}

export interface StoredPostVideo {
  durationSec: number;
  width: number;
  height: number;
  posterDataUrl?: string;
  renditions: StoredPostVideoRendition[];
}

const MAX_VIDEO_RENDITIONS = 4;
const MAX_VIDEO_DURATION_SEC = 90;

function clampVideoInt(raw: unknown, min: number, max: number, fallback: number): number {
  const n = typeof raw === 'number' ? raw : Number(raw);
  if (!Number.isFinite(n)) return fallback;
  return Math.min(max, Math.max(min, Math.round(n)));
}

/** Metadata only — rendition bytes live in the media store, never in posts. */
export function sanitizePostVideo(raw: unknown): StoredPostVideo | undefined {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return undefined;
  const v = raw as Record<string, unknown>;
  const rawRenditions = Array.isArray(v.renditions) ? v.renditions : [];
  const renditions: StoredPostVideoRendition[] = [];
  const seen = new Set<string>();
  for (const entry of rawRenditions.slice(0, MAX_VIDEO_RENDITIONS)) {
    if (!entry || typeof entry !== 'object' || Array.isArray(entry)) continue;
    const r = entry as Record<string, unknown>;
    const mediaId = sanitizeTextField(r.mediaId, 64);
    const mimeType = sanitizeTextField(r.mimeType, 40).toLowerCase();
    if (!mediaId || seen.has(mediaId)) continue;
    if (mimeType !== 'video/webm' && mimeType !== 'video/mp4') continue;
    seen.add(mediaId);
    renditions.push({
      mediaId,
      label: sanitizeTextField(r.label, 16) || '360p',
      width: clampVideoInt(r.width, 16, 3840, 640),
      height: clampVideoInt(r.height, 16, 2160, 360),
      bitrateKbps: clampVideoInt(r.bitrateKbps, 50, 20000, 500),
      mimeType,
      sizeBytes: clampVideoInt(r.sizeBytes, 1, 8 * 1024 * 1024, 1),
    });
  }
  if (renditions.length === 0) return undefined;
  renditions.sort((a, b) => b.height - a.height);
  const posterDataUrl = sanitizeImageDataUrl(v.posterDataUrl, MAX_POST_IMAGE_DATA_URL_LEN);
  return {
    durationSec: clampVideoInt(v.durationSec, 1, MAX_VIDEO_DURATION_SEC, 1),
    width: clampVideoInt(v.width, 16, 3840, renditions[0].width),
    height: clampVideoInt(v.height, 16, 2160, renditions[0].height),
    ...(posterDataUrl ? { posterDataUrl } : {}),
    renditions,
  };
}

export interface StoredPost {
  id: string;
  clientTempId?: string;
  authorKey: string;
  authorDeviceId: string;
  authorName: string;
  authorPhone: string;
  authorBio?: string;
  authorAvatarDataUrl?: string;
  title?: string;
  text: string;
  imageDataUrl?: string;
  video?: StoredPostVideo;
  isPinned?: boolean;
  /** Public user keys (usr_… / system_admin) that liked the post. */
  likedBy?: string[];
  createdAt: string;
  updatedAt?: string;
  /** Changes only when post content/metadata is edited, not when likes change. */
  editedAt?: string;
}

export type PublicPost = Omit<StoredPost, 'authorPhone' | 'authorDeviceId'>;

export type PublicPostComment = Omit<StoredPostComment, 'authorPhone'>;

/** Legacy keys embed phone/device; never expose them in public payloads. */
export function pseudonymizeLegacyKey(key: string): string {
  if (!key || key.startsWith('usr_') || key === 'system_admin' || key.startsWith('legacy_')) {
    return key;
  }
  return `legacy_${crypto.createHash('sha256').update(key, 'utf8').digest('hex').slice(0, 24)}`;
}

export function toPublicComment(comment: StoredPostComment): PublicPostComment {
  const { authorPhone: _omitPhone, ...rest } = comment;
  return { ...rest, authorKey: pseudonymizeLegacyKey(rest.authorKey) };
}

export interface StoredChatMessage {
  id: string;
  clientTempId?: string;
  senderKey: string;
  senderName: string;
  recipientKey: string;
  recipientName: string;
  text: string;
  createdAt: string;
  status: 'delivered' | 'read';
  readAt?: string;
  /** Present for group conversations; legacy messages remain direct. */
  groupId?: string;
  readBy?: Record<string, string>;
  hiddenForEveryoneAt?: string;
  hiddenByKey?: string;
  updatedAt?: string;
}

export interface StoredChatGroup {
  id: string;
  title: string;
  createdByKey: string;
  createdAt: string;
  updatedAt: string;
}

export interface StoredChatGroupMembership {
  id: string;
  groupId: string;
  userKey: string;
  role: 'owner' | 'member';
  status: 'active' | 'left' | 'removed';
  createdAt: string;
  updatedAt: string;
}

export interface StoredChatMessageHide {
  id: string;
  messageId: string;
  userKey: string;
  createdAt: string;
}

export interface StoredPostComment {
  id: string;
  clientTempId?: string;
  postId: string;
  authorKey: string;
  authorName: string;
  authorPhone: string;
  text: string;
  createdAt: string;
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

export function toPublicPost(post: StoredPost): PublicPost {
  const { authorPhone: _omitPhone, authorDeviceId: _omitDevice, ...rest } = post;
  return { ...rest, authorKey: pseudonymizeLegacyKey(rest.authorKey) };
}

export type SocialCollectionName = 'profiles' | 'posts' | 'chats' | 'comments' | 'tombstones' | 'groups' | 'groupMemberships' | 'messageHides' | 'notes' | 'notesTombstones' | 'media' | 'whatsappImports' | 'whatsappSettings' | 'userApprovals' | 'bannedUsers' | 'templates' | 'registeredUsers' | 'joinRequests' | 'telemetryEvents' | 'userWorkspaces' | 'customerSync' | 'voiceSearchHistory' | 'securityBans' | 'dashboardRbac' | 'dashboardStaffAuth';

export interface SocialDurableAdapter {
  load(): Promise<Partial<Record<SocialCollectionName, unknown>>>;
  /** May return the new durable version so refreshes skip our own payload. */
  save(
    collection: SocialCollectionName,
    data: unknown
  ): Promise<string | number | void>;
  /** Conditional write for conflict-safe read/modify/write flows. */
  saveIfVersion?(
    collection: SocialCollectionName,
    data: unknown,
    expectedVersion: string | null
  ): Promise<{ saved: boolean; version: string | null }>;
  /** Load one collection only (media blobs must not ride the social refresh). */
  loadCollection?(collection: SocialCollectionName): Promise<unknown>;
  /**
   * Version-checked load of one collection: when knownVersion still matches,
   * the adapter must not transfer the payload (changed: false). Optional —
   * adapters without it keep the old load-every-time behavior.
   */
  loadCollectionIfChanged?(
    collection: SocialCollectionName,
    knownVersion: KnownDurableVersion
  ): Promise<DurableCollectionLoadResult>;
  /** Version-checked social snapshot (profiles/posts/chats/comments/tombstones). */
  loadIfChanged?(
    knownVersions: Record<string, KnownDurableVersion>
  ): Promise<DurableSnapshotLoadResult>;
  /** Database size for early quota warning in the owner dashboard. */
  databaseUsage?(): Promise<{ bytes: number; payloadBytes: number } | null>;
  /** Process-local payload transfer counters; payload bytes are JSON estimates, not wire totals. */
  transferMetrics?(): {
    byCollection: Record<string, { versionChecks: number; payloadReads: number; payloadBytes: number; writes: number; writeBytes: number; casConflicts: number }>;
  };
  /** Atomic one-use recovery-code verifier, shared by all server instances. */
  saveRecoveryCode?(accountKey: string, verifier: string, expiresAt: string): Promise<void>;
  consumeRecoveryCode?(accountKey: string, verifier: string): Promise<boolean>;
  getCommunityPostTranslation?(cacheKey: string): Promise<CommunityPostTranslationCacheRecord | null>;
  claimCommunityPostTranslation?(
    identity: Pick<CommunityPostTranslationCacheRecord, 'cacheKey' | 'postId' | 'sourceHash' | 'sourceEditedAt' | 'targetLanguage'>,
    leaseMs: number,
    claimToken: string
  ): Promise<boolean>;
  saveCommunityPostTranslation?(record: CommunityPostTranslationCacheRecord, claimToken: string): Promise<void>;
  releaseCommunityPostTranslation?(cacheKey: string, claimToken: string): Promise<void>;
}

export function createSocialStore(options?: {
  profilesFilePath?: string;
  postsFilePath?: string;
  chatsFilePath?: string;
  commentsFilePath?: string;
  tombstonesFilePath?: string;
  groupsFilePath?: string;
  groupMembershipsFilePath?: string;
  messageHidesFilePath?: string;
  durableAdapter?: SocialDurableAdapter;
}) {
  const profilesFilePath = options?.profilesFilePath;
  const postsFilePath = options?.postsFilePath;
  const chatsFilePath = options?.chatsFilePath;
  const commentsFilePath = options?.commentsFilePath;
  const groupsFilePath = options?.groupsFilePath || (chatsFilePath ? chatsFilePath.replace(/social-chats\.json$/, 'social-groups.json') : undefined);
  const groupMembershipsFilePath = options?.groupMembershipsFilePath || (chatsFilePath ? chatsFilePath.replace(/social-chats\.json$/, 'social-group-memberships.json') : undefined);
  const messageHidesFilePath = options?.messageHidesFilePath || (chatsFilePath ? chatsFilePath.replace(/social-chats\.json$/, 'social-message-hides.json') : undefined);
  const tombstonesFilePath =
    options?.tombstonesFilePath ||
    (postsFilePath ? postsFilePath.replace(/social-posts\.json$/, 'social-tombstones.json') : undefined);
  const durableAdapter = options?.durableAdapter;
  const tombstones: Record<'posts' | 'comments' | 'chats', Set<string>> = {
    posts: new Set(),
    comments: new Set(),
    chats: new Set(),
  };
  let pendingPersistence: Promise<void> = Promise.resolve();
  let persistenceError: Error | null = null;
  let lastDurableRefreshAt = 0;
  let lastRemoteSnapshotHash = '';
  // Last durable version seen per social collection (egress guard): a
  // refresh whose versions all match transfers no payload at all.
  let knownDurableVersions: Record<string, KnownDurableVersion> = {};
  let durableReady = false;

  const profiles = new Map<string, StoredUserProfile>();
  let posts: StoredPost[] = [];
  let chatMessages: StoredChatMessage[] = [];
  let postComments: StoredPostComment[] = [];
  let chatGroups: StoredChatGroup[] = [];
  let groupMemberships: StoredChatGroupMembership[] = [];
  let messageHides: StoredChatMessageHide[] = [];

  const readJsonArray = (filePath?: string): unknown[] => {
    if (!filePath) return [];
    const { data: parsed } = readJsonWithBackupFallback<unknown>(filePath);
    return Array.isArray(parsed) ? parsed : [];
  };

  const collectionForFile = (filePath?: string): SocialCollectionName | undefined => {
    if (filePath && filePath === profilesFilePath) return 'profiles';
    if (filePath && filePath === postsFilePath) return 'posts';
    if (filePath && filePath === chatsFilePath) return 'chats';
    if (filePath && filePath === commentsFilePath) return 'comments';
    if (filePath && filePath === tombstonesFilePath) return 'tombstones';
    if (filePath && filePath === groupsFilePath) return 'groups';
    if (filePath && filePath === groupMembershipsFilePath) return 'groupMemberships';
    if (filePath && filePath === messageHidesFilePath) return 'messageHides';
    return undefined;
  };

  const scheduleDurableSave = (collection: SocialCollectionName, data: unknown) => {
    if (!durableAdapter) return;
    const snapshot = JSON.parse(JSON.stringify(data)) as unknown;
    pendingPersistence = pendingPersistence
      .then(async () => {
        let savedVersion: unknown;
        if (durableAdapter.saveIfVersion && durableAdapter.loadCollectionIfChanged) {
          let expectedVersion = knownDurableVersions[collection];
          let candidate = snapshot;
          for (let attempt = 0; attempt < 8; attempt += 1) {
            if (expectedVersion === undefined) {
              const initial = await durableAdapter.loadCollectionIfChanged(collection, undefined);
              expectedVersion = initial.version;
              const merged = mergeSnapshots(
                { [collection]: initial.payload },
                { [collection]: candidate },
              );
              candidate = merged[collection];
            }
            const saved = await durableAdapter.saveIfVersion(
              collection,
              candidate,
              expectedVersion === null ? null : expectedVersion,
            );
            if (saved.saved) {
              savedVersion = saved.version;
              break;
            }
            const latest = await durableAdapter.loadCollectionIfChanged(collection, expectedVersion);
            const merged = mergeSnapshots(
              { [collection]: latest.payload },
              { [collection]: candidate },
            );
            candidate = merged[collection];
            expectedVersion = latest.version;
          }
          if (savedVersion === undefined) {
            throw new Error(`Durable ${collection} changed concurrently too many times.`);
          }
        } else {
          savedVersion = await durableAdapter.save(collection, snapshot);
        }
        const version = normalizeDurableVersion(savedVersion);
        if (version !== undefined) knownDurableVersions[collection] = version;
      })
      .catch((err) => {
        // Forget the version so the next refresh reloads/re-merges/retries
        // instead of trusting a durable copy our save never reached.
        knownDurableVersions[collection] = undefined;
        persistenceError = err instanceof Error ? err : new Error(String(err));
      });
  };

  const writeJsonArray = (filePath: string | undefined, data: unknown, explicitCollection?: SocialCollectionName) => {
    const collection = explicitCollection || collectionForFile(filePath);
    if (collection) scheduleDurableSave(collection, data);
    if (!filePath) return;
    try {
      atomicWriteJsonSync(filePath, data);
    } catch (err) {
      // Never silently pretend data was saved: flushPersistence() surfaces this.
      if (!durableAdapter) {
        persistenceError = err instanceof Error ? err : new Error(String(err));
      } else {
        console.warn('Social store local cache write failed; durable adapter remains authoritative.');
      }
    }
  };

  const persistTombstones = () => {
    writeJsonArray(tombstonesFilePath, {
      posts: [...tombstones.posts],
      comments: [...tombstones.comments],
      chats: [...tombstones.chats],
    }, 'tombstones');
  };

  const flushPersistence = async (): Promise<void> => {
    await pendingPersistence;
    if (persistenceError) {
      const err = persistenceError;
      persistenceError = null;
      throw err;
    }
  };

  const loadFromDisk = (raw?: Partial<Record<SocialCollectionName, unknown>>) => {
    profiles.clear();
    for (const key of ['posts', 'comments', 'chats'] as const) tombstones[key].clear();
    const rawArray = (collection: SocialCollectionName, filePath?: string): unknown[] =>
      Array.isArray(raw?.[collection]) ? (raw[collection] as unknown[]) : readJsonArray(filePath);
    const rawTombstones = (raw?.tombstones && typeof raw.tombstones === 'object' && !Array.isArray(raw.tombstones)
      ? (raw.tombstones as Record<string, unknown>)
      : (() => { const { data } = tombstonesFilePath ? readJsonWithBackupFallback<unknown>(tombstonesFilePath) : { data: null }; return data && typeof data === 'object' && !Array.isArray(data) ? (data as Record<string, unknown>) : {}; })());
    for (const key of ['posts', 'comments', 'chats'] as const) {
      const list = Array.isArray(rawTombstones[key]) ? rawTombstones[key] as unknown[] : [];
      for (const id of list) { const clean = sanitizeTextField(id, 80); if (clean) tombstones[key].add(clean); }
    }
    for (const item of rawArray('profiles', profilesFilePath).slice(0, MAX_PROFILES)) {
      if (!item || typeof item !== 'object' || Array.isArray(item)) continue;
      const p = item as Record<string, unknown>;
      const userKey = sanitizeTextField(p.userKey, 80);
      if (!userKey) continue;
      const avatarDataUrl = sanitizeImageDataUrl(p.avatarDataUrl, MAX_AVATAR_DATA_URL_LEN);
      profiles.set(userKey, {
        userKey,
        deviceId: sanitizeTextField(p.deviceId, 64) || 'unknown_device',
        operatorName: sanitizeTextField(p.operatorName, 100) || 'مستخدم_عام',
        operatorPhone: sanitizePhoneField(p.operatorPhone, 30),
        bio: sanitizeTextField(p.bio, 300),
        ...(avatarDataUrl ? { avatarDataUrl } : {}),
        updatedAt:
          typeof p.updatedAt === 'string' && !Number.isNaN(Date.parse(p.updatedAt))
            ? new Date(p.updatedAt).toISOString()
            : new Date().toISOString(),
      });
    }

    posts = rawArray('posts', postsFilePath)
      .slice(0, MAX_POSTS)
      .filter((item): item is Record<string, unknown> =>
        Boolean(item && typeof item === 'object' && !Array.isArray(item))
      )
      .map((p) => {
        const imageDataUrl = sanitizeImageDataUrl(p.imageDataUrl, MAX_POST_IMAGE_DATA_URL_LEN);
        const authorAvatarDataUrl = sanitizeImageDataUrl(
          p.authorAvatarDataUrl,
          MAX_AVATAR_DATA_URL_LEN
        );
        const idVal =
          sanitizeTextField(p.id, 64) || `post_${crypto.randomBytes(4).toString('hex')}`;
        const isPinned = Boolean(p.isPinned) || idVal === WELCOME_PINNED_POST_ID;
        return {
          id: idVal,
          ...(p.clientTempId ? { clientTempId: sanitizeTextField(p.clientTempId, 64) } : {}),
          authorKey: sanitizeTextField(p.authorKey, 80) || 'unknown_user',
          authorDeviceId: sanitizeTextField(p.authorDeviceId, 64) || 'unknown_device',
          authorName: sanitizeTextField(p.authorName, 100) || 'مستخدم_عام',
          authorPhone: sanitizePhoneField(p.authorPhone, 30),
          ...(p.authorBio ? { authorBio: sanitizeTextField(p.authorBio, 300) } : {}),
          ...(authorAvatarDataUrl ? { authorAvatarDataUrl } : {}),
          ...(sanitizeTextField(p.title, 120) ? { title: sanitizeTextField(p.title, 120) } : {}),
          text: sanitizeTextField(p.text, 1500),
          ...(imageDataUrl ? { imageDataUrl } : {}),
          ...(sanitizePostVideo(p.video) ? { video: sanitizePostVideo(p.video) } : {}),
          ...(isPinned ? { isPinned: true } : {}),
          ...(Array.isArray(p.likedBy) && p.likedBy.length > 0
            ? {
                likedBy: [...new Set(
                  (p.likedBy as unknown[])
                    .map((x) => sanitizeTextField(x, 80))
                    .filter((x) => x.startsWith('usr_') || x === 'system_admin')
                )].slice(0, 1000),
              }
            : {}),
          createdAt:
            typeof p.createdAt === 'string' && !Number.isNaN(Date.parse(p.createdAt))
              ? new Date(p.createdAt).toISOString()
              : new Date().toISOString(),
          ...(typeof p.updatedAt === 'string' && !Number.isNaN(Date.parse(p.updatedAt))
            ? { updatedAt: new Date(p.updatedAt).toISOString() }
            : {}),
          ...(typeof p.editedAt === 'string' && !Number.isNaN(Date.parse(p.editedAt))
            ? { editedAt: new Date(p.editedAt).toISOString() }
            : {}),
        };
      })
      .filter((p) => Boolean(p.title || p.text || p.imageDataUrl || p.video) && !tombstones.posts.has(p.id));

    chatMessages = rawArray('chats', chatsFilePath)
      // Hidden and archived messages are retained for owner recovery; do not
      // truncate the administrative history during reload.
      .filter((item): item is Record<string, unknown> =>
        Boolean(item && typeof item === 'object' && !Array.isArray(item))
      )
      .map((m) => ({
        id: sanitizeTextField(m.id, 64) || `msg_${crypto.randomBytes(4).toString('hex')}`,
        ...(m.clientTempId ? { clientTempId: sanitizeTextField(m.clientTempId, 64) } : {}),
        senderKey: sanitizeTextField(m.senderKey, 80),
        senderName: sanitizeTextField(m.senderName, 100) || 'مستخدم',
        recipientKey: sanitizeTextField(m.recipientKey, 80),
        recipientName: sanitizeTextField(m.recipientName, 100) || 'مستخدم',
        text: sanitizeTextField(m.text, 1200),
        ...(sanitizeTextField(m.groupId, 80) ? { groupId: sanitizeTextField(m.groupId, 80) } : {}),
        createdAt:
          typeof m.createdAt === 'string' && !Number.isNaN(Date.parse(m.createdAt))
            ? new Date(m.createdAt).toISOString()
            : new Date().toISOString(),
        status: m.status === 'read' ? ('read' as const) : ('delivered' as const),
        ...(typeof m.readAt === 'string' && !Number.isNaN(Date.parse(m.readAt))
          ? { readAt: new Date(m.readAt).toISOString() }
          : {}),
        ...(m.readBy && typeof m.readBy === 'object' && !Array.isArray(m.readBy)
          ? { readBy: Object.fromEntries(Object.entries(m.readBy as Record<string, unknown>).filter(([key, value]) => sanitizeTextField(key, 80) && typeof value === 'string' && !Number.isNaN(Date.parse(value))).map(([key, value]) => [sanitizeTextField(key, 80), new Date(String(value)).toISOString()])) }
          : {}),
        ...(typeof m.hiddenForEveryoneAt === 'string' && !Number.isNaN(Date.parse(m.hiddenForEveryoneAt))
          ? { hiddenForEveryoneAt: new Date(m.hiddenForEveryoneAt).toISOString() }
          : {}),
        ...(m.hiddenByKey ? { hiddenByKey: sanitizeTextField(m.hiddenByKey, 80) } : {}),
        ...(typeof m.updatedAt === 'string' && !Number.isNaN(Date.parse(m.updatedAt))
          ? { updatedAt: new Date(m.updatedAt).toISOString() }
          : {}),
      }))
      .filter((m) => Boolean(m.senderKey && (m.recipientKey || m.groupId) && m.text) && !tombstones.chats.has(m.id));

    chatGroups = rawArray('groups', groupsFilePath)
      .filter((item): item is Record<string, unknown> => Boolean(item && typeof item === 'object' && !Array.isArray(item)))
      .map((g) => ({
        id: sanitizeTextField(g.id, 80),
        title: sanitizeTextField(g.title, 80),
        createdByKey: sanitizeTextField(g.createdByKey, 80),
        createdAt: typeof g.createdAt === 'string' && !Number.isNaN(Date.parse(g.createdAt)) ? new Date(g.createdAt).toISOString() : new Date().toISOString(),
        updatedAt: typeof g.updatedAt === 'string' && !Number.isNaN(Date.parse(g.updatedAt)) ? new Date(g.updatedAt).toISOString() : new Date().toISOString(),
      }))
      .filter((g) => Boolean(g.id && g.title && g.createdByKey));

    groupMemberships = rawArray('groupMemberships', groupMembershipsFilePath)
      .filter((item): item is Record<string, unknown> => Boolean(item && typeof item === 'object' && !Array.isArray(item)))
      .map((m) => ({
        id: sanitizeTextField(m.id, 180),
        groupId: sanitizeTextField(m.groupId, 80),
        userKey: sanitizeTextField(m.userKey, 80),
        role: m.role === 'owner' ? 'owner' as const : 'member' as const,
        status: m.status === 'removed'
          ? 'removed' as const
          : m.status === 'left'
            ? 'left' as const
            : 'active' as const,
        createdAt: typeof m.createdAt === 'string' && !Number.isNaN(Date.parse(m.createdAt)) ? new Date(m.createdAt).toISOString() : new Date().toISOString(),
        updatedAt: typeof m.updatedAt === 'string' && !Number.isNaN(Date.parse(m.updatedAt)) ? new Date(m.updatedAt).toISOString() : new Date().toISOString(),
      }))
      .filter((m) => Boolean(m.id && m.groupId && m.userKey));

    messageHides = rawArray('messageHides', messageHidesFilePath)
      .filter((item): item is Record<string, unknown> => Boolean(item && typeof item === 'object' && !Array.isArray(item)))
      .map((h) => ({
        id: sanitizeTextField(h.id, 180),
        messageId: sanitizeTextField(h.messageId, 80),
        userKey: sanitizeTextField(h.userKey, 80),
        createdAt: typeof h.createdAt === 'string' && !Number.isNaN(Date.parse(h.createdAt)) ? new Date(h.createdAt).toISOString() : new Date().toISOString(),
      }))
      .filter((h) => Boolean(h.id && h.messageId && h.userKey));

    postComments = rawArray('comments', commentsFilePath)
      .slice(0, MAX_POST_COMMENTS)
      .filter((item): item is Record<string, unknown> =>
        Boolean(item && typeof item === 'object' && !Array.isArray(item))
      )
      .map((c) => ({
        id: sanitizeTextField(c.id, 64) || `comment_${crypto.randomBytes(4).toString('hex')}`,
        ...(c.clientTempId ? { clientTempId: sanitizeTextField(c.clientTempId, 64) } : {}),
        postId: sanitizeTextField(c.postId, 64),
        authorKey: sanitizeTextField(c.authorKey, 80) || 'unknown_user',
        authorName: sanitizeTextField(c.authorName, 100) || 'مستخدم',
        authorPhone: sanitizePhoneField(c.authorPhone, 30),
        text: sanitizeTextField(c.text, 500),
        createdAt:
          typeof c.createdAt === 'string' && !Number.isNaN(Date.parse(c.createdAt))
            ? new Date(c.createdAt).toISOString()
            : new Date().toISOString(),
      }))
      .filter((c) => Boolean(c.postId && c.text) && !tombstones.comments.has(c.id));
  };

  loadFromDisk();

  const snapshotRaw = (): Partial<Record<SocialCollectionName, unknown>> => ({
    profiles: Array.from(profiles.values()),
    posts: [...posts],
    chats: [...chatMessages],
    comments: [...postComments],
    groups: [...chatGroups],
    groupMemberships: [...groupMemberships],
    messageHides: [...messageHides],
    tombstones: {
      posts: [...tombstones.posts],
      comments: [...tombstones.comments],
      chats: [...tombstones.chats],
    },
  });

  const itemTime = (item: Record<string, unknown>): number => {
    for (const key of ['updatedAt', 'readAt', 'createdAt']) {
      const t = typeof item[key] === 'string' ? Date.parse(item[key] as string) : NaN;
      if (!Number.isNaN(t)) return t;
    }
    return 0;
  };

  /** Union-merge two snapshots: newer item wins, tombstones always win.
      An old instance/client snapshot can therefore never resurrect deleted
      content or overwrite newer edits. */
  const mergeSnapshots = (
    a: Partial<Record<SocialCollectionName, unknown>>,
    b: Partial<Record<SocialCollectionName, unknown>>
  ): Partial<Record<SocialCollectionName, unknown>> => {
    const mergeList = (key: SocialCollectionName, idField: string): unknown[] => {
      const byId = new Map<string, Record<string, unknown>>();
      for (const source of [a, b]) {
        const list = Array.isArray(source[key]) ? (source[key] as unknown[]) : [];
        for (const raw of list) {
          if (!raw || typeof raw !== 'object' || Array.isArray(raw)) continue;
          const item = raw as Record<string, unknown>;
          const id = sanitizeTextField(item[idField], 80);
          if (!id) continue;
          const existing = byId.get(id);
          if (!existing) {
            byId.set(id, item);
          } else if (key === 'posts' && id === WELCOME_PINNED_POST_ID) {
            // A factory-default welcome post (recreated after storage loss,
            // so its timestamp is NEWER) must never beat the owner's edit.
            const itemIsDefault = isDefaultWelcomePost(item);
            const existingIsDefault = isDefaultWelcomePost(existing);
            if (existingIsDefault && !itemIsDefault) byId.set(id, item);
            else if (itemIsDefault === existingIsDefault && itemTime(item) >= itemTime(existing)) {
              byId.set(id, item);
            }
          } else if (key === 'chats') {
            const winner = itemTime(item) >= itemTime(existing) ? item : existing;
            const loser = winner === item ? existing : item;
            const readBy: Record<string, string> = {
              ...((loser.readBy && typeof loser.readBy === 'object' && !Array.isArray(loser.readBy))
                ? loser.readBy as Record<string, string> : {}),
              ...((winner.readBy && typeof winner.readBy === 'object' && !Array.isArray(winner.readBy))
                ? winner.readBy as Record<string, string> : {}),
            };
            for (const [reader, readAt] of Object.entries(
              (loser.readBy && typeof loser.readBy === 'object' && !Array.isArray(loser.readBy))
                ? loser.readBy as Record<string, string> : {}
            )) {
              const prior = readBy[reader];
              if (!prior || (Date.parse(readAt) || 0) > (Date.parse(prior) || 0)) readBy[reader] = readAt;
            }
            const latestReadAt = [winner.readAt, loser.readAt]
              .filter((value): value is string => typeof value === 'string')
              .sort((a, b) => (Date.parse(b) || 0) - (Date.parse(a) || 0))[0];
            byId.set(id, {
              ...loser,
              ...winner,
              ...(Object.keys(readBy).length ? { readBy } : {}),
              ...(latestReadAt ? { readAt: latestReadAt } : {}),
              ...(winner.status === 'read' || loser.status === 'read' ? { status: 'read' } : {}),
            });
          } else if (itemTime(item) >= itemTime(existing)) {
            byId.set(id, item);
          }
        }
      }
      return [...byId.values()];
    };
    const tomb = (src: Partial<Record<SocialCollectionName, unknown>>, key: string): string[] => {
      const t = src.tombstones && typeof src.tombstones === 'object' && !Array.isArray(src.tombstones)
        ? (src.tombstones as Record<string, unknown>) : {};
      return Array.isArray(t[key]) ? (t[key] as unknown[]).map((x) => sanitizeTextField(x, 80)).filter(Boolean) : [];
    };
    const mergedTombstones = {
      posts: [...new Set([...tomb(a, 'posts'), ...tomb(b, 'posts')])],
      comments: [...new Set([...tomb(a, 'comments'), ...tomb(b, 'comments')])],
      chats: [...new Set([...tomb(a, 'chats'), ...tomb(b, 'chats')])],
    };
    const drop = (list: unknown[], ids: string[]) => {
      const dead = new Set(ids);
      return list.filter((x) => !dead.has(sanitizeTextField((x as Record<string, unknown>).id, 80)));
    };
    return {
      profiles: mergeList('profiles', 'userKey'),
      posts: drop(mergeList('posts', 'id'), mergedTombstones.posts),
      chats: drop(mergeList('chats', 'id'), mergedTombstones.chats),
      comments: drop(mergeList('comments', 'id'), mergedTombstones.comments),
      groups: mergeList('groups', 'id'),
      groupMemberships: mergeList('groupMemberships', 'id'),
      messageHides: mergeList('messageHides', 'id'),
      tombstones: mergedTombstones,
    };
  };

  const persistAllCollections = () => {
    writeJsonArray(profilesFilePath, Array.from(profiles.values()), 'profiles');
    writeJsonArray(postsFilePath, posts, 'posts');
    writeJsonArray(chatsFilePath, chatMessages, 'chats');
    writeJsonArray(commentsFilePath, postComments, 'comments');
    writeJsonArray(groupsFilePath, chatGroups, 'groups');
    writeJsonArray(groupMembershipsFilePath, groupMemberships, 'groupMemberships');
    writeJsonArray(messageHidesFilePath, messageHides, 'messageHides');
    persistTombstones();
  };

  /** Load durable (database) state and merge with local files. Call before serving. */
  const remoteSnapshotHash = (remote: unknown): string => {
    // Top-level key order from the DB is unspecified; sort it so the hash
    // only changes when collection contents actually change.
    const sorted =
      remote && typeof remote === 'object' && !Array.isArray(remote)
        ? Object.fromEntries(
            Object.entries(remote as Record<string, unknown>).sort(([a], [b]) =>
              a.localeCompare(b)
            )
          )
        : remote;
    return crypto.createHash('sha256').update(JSON.stringify(sorted) || '').digest('hex');
  };

  const initDurable = async (): Promise<{ durable: boolean }> => {
    if (!durableAdapter) return { durable: false };
    // Initial load still fetches the full payload once, and records the
    // versions so later refreshes can skip unchanged payloads entirely.
    let remote: Partial<Record<SocialCollectionName, unknown>>;
    if (durableAdapter.loadIfChanged) {
      const result = await durableAdapter.loadIfChanged({});
      knownDurableVersions = { ...result.versions };
      remote = (result.payload ?? {}) as Partial<
        Record<SocialCollectionName, unknown>
      >;
    } else {
      remote = await durableAdapter.load();
    }
    lastRemoteSnapshotHash = remoteSnapshotHash(remote);
    const merged = mergeSnapshots(snapshotRaw(), remote);
    loadFromDisk(merged);
    durableReady = true;
    lastDurableRefreshAt = Date.now();
    persistAllCollections();
    await flushPersistence();
    return { durable: true };
  };

  /** Pull other instances' changes (throttled). Safe to call before reads. */
  const refreshFromDurable = async (force = false): Promise<void> => {
    if (!durableAdapter || !durableReady) return;
    if (!force && Date.now() - lastDurableRefreshAt < 1500) return;
    lastDurableRefreshAt = Date.now();
    try {
      let remote: Partial<Record<SocialCollectionName, unknown>>;
      if (durableAdapter.loadIfChanged) {
        const result = await durableAdapter.loadIfChanged(knownDurableVersions);
        if (!result.changed) return; // versions match: no payload transferred
        knownDurableVersions = { ...result.versions };
        remote = (result.payload ?? {}) as Partial<
          Record<SocialCollectionName, unknown>
        >;
      } else {
        remote = await durableAdapter.load();
      }
      // Unchanged remote: local state already merged it (and local
      // mutations persist themselves), so skip the full snapshot
      // stringify/merge/persist cycle on every throttled refresh.
      const remoteHash = remoteSnapshotHash(remote);
      if (remoteHash === lastRemoteSnapshotHash) return;
      lastRemoteSnapshotHash = remoteHash;
      const before = JSON.stringify(snapshotRaw());
      const merged = mergeSnapshots(snapshotRaw(), remote);
      if (JSON.stringify(merged) !== before) {
        loadFromDisk(merged);
        persistAllCollections();
      }
    } catch (err) {
      console.warn('Social store durable refresh failed; serving last known state.', err instanceof Error ? err.message : '');
    }
  };

  const persistenceStatus = () => ({
    durable: Boolean(durableAdapter),
    durableReady,
    hasPendingError: Boolean(persistenceError),
  });

  // ---------------- Profiles ----------------
  const upsertProfile = (params: {
    callerKey?: unknown;
    deviceId?: unknown;
    operatorName?: unknown;
    operatorPhone?: unknown;
    bio?: unknown;
    avatarDataUrl?: unknown;
    removeAvatar?: boolean;
  }): StoredUserProfile => {
    const cleanPhone = sanitizePhoneField(params.operatorPhone, 30);
    const cleanDeviceId = sanitizeTextField(params.deviceId, 64) || 'unknown_device';
    const cleanName = sanitizeTextField(params.operatorName, 100) || 'مستخدم_عام';
    const callerKey = sanitizeTextField(params.callerKey, 80);
    const userKey =
      callerKey && (callerKey.startsWith('usr_') || callerKey === 'system_admin')
        ? callerKey
        : resolveCanonicalUserKey({
            operatorPhone: cleanPhone,
            deviceId: cleanDeviceId,
          });
    const legacyKey = resolveCanonicalUserKey({
      operatorPhone: cleanPhone,
      deviceId: cleanDeviceId,
    });
    const legacyProfile = legacyKey !== userKey ? profiles.get(legacyKey) : undefined;
    const existing =
      profiles.get(userKey) ||
      (legacyProfile &&
      legacyProfile.deviceId === cleanDeviceId &&
      normalizeCanonicalPhoneDigits(legacyProfile.operatorPhone) ===
        normalizeCanonicalPhoneDigits(cleanPhone)
        ? legacyProfile
        : undefined);
    const nextAvatar = params.removeAvatar
      ? undefined
      : params.avatarDataUrl !== undefined
      ? sanitizeImageDataUrl(params.avatarDataUrl, MAX_AVATAR_DATA_URL_LEN)
      : existing?.avatarDataUrl;

    const cleanBio =
      params.bio !== undefined ? sanitizeTextField(params.bio, 300) : existing?.bio || '';

    const saved: StoredUserProfile = {
      userKey,
      deviceId: cleanDeviceId,
      operatorName: cleanName,
      operatorPhone: cleanPhone || existing?.operatorPhone || '',
      bio: cleanBio,
      ...(nextAvatar ? { avatarDataUrl: nextAvatar } : {}),
      updatedAt: new Date().toISOString(),
    };
    if (!profiles.has(userKey) && profiles.size >= MAX_PROFILES) {
      const oldestLegacy = Array.from(profiles.values())
        .filter((pr) => !pr.userKey.startsWith('usr_'))
        .sort((a, b) => Date.parse(a.updatedAt) - Date.parse(b.updatedAt))[0];
      if (!oldestLegacy) throw new Error('profile_capacity_reached');
      profiles.delete(oldestLegacy.userKey);
    }
    if (existing && existing.userKey !== userKey) profiles.delete(existing.userKey);
    profiles.set(userKey, saved);
    writeJsonArray(profilesFilePath, Array.from(profiles.values()), 'profiles');
    return saved;
  };

  const getProfile = (params: {
    userKey?: unknown;
    callerKey?: unknown;
    operatorPhone?: unknown;
    deviceId?: unknown;
  }): StoredUserProfile | null => {
    const callerKey = sanitizeTextField(params.callerKey, 80);
    if (callerKey) return profiles.get(callerKey) || null;
    const directKey = sanitizeTextField(params.userKey, 80);
    if (directKey && profiles.has(directKey)) {
      return profiles.get(directKey) || null;
    }
    const resolved = resolveCanonicalUserKey({
      operatorPhone: params.operatorPhone,
      deviceId: params.deviceId,
    });
    return profiles.get(resolved) || null;
  };

  const listDirectoryProfiles = (): Array<{
    userKey: string;
    operatorName: string;
    bio: string;
    avatarDataUrl?: string;
    updatedAt: string;
  }> => {
    return Array.from(profiles.values())
      .filter((p) => p.userKey.startsWith('usr_') || p.userKey === 'system_admin')
      .map((p) => ({
        userKey: p.userKey,
        operatorName: p.operatorName,
        bio: p.bio,
        ...(p.avatarDataUrl ? { avatarDataUrl: p.avatarDataUrl } : {}),
        updatedAt: p.updatedAt,
      }))
      .sort((a, b) => a.operatorName.localeCompare(b.operatorName, 'ar'));
  };

  // ---------------- Posts Feed ----------------
  const sortPostsWithPinnedFirst = (list: StoredPost[]): StoredPost[] => {
    return [...list].sort((a, b) => {
      const aPinned = Boolean(a.isPinned);
      const bPinned = Boolean(b.isPinned);
      if (aPinned !== bPinned) return aPinned ? -1 : 1;
      return Date.parse(b.createdAt) - Date.parse(a.createdAt) || b.id.localeCompare(a.id);
    });
  };

  const ensureWelcomePost = (): StoredPost | null => {
    const existing = posts.find((p) => p.id === WELCOME_PINNED_POST_ID);
    if (existing) return existing; // owner edits are authoritative; never revert on restart/update
    if (tombstones.posts.has(WELCOME_PINNED_POST_ID)) return null; // owner deleted it; do not resurrect
    const welcomePost: StoredPost = {
      id: WELCOME_PINNED_POST_ID,
      authorKey: 'system_admin',
      authorDeviceId: 'system_admin',
      authorName: 'إدارة نظام المتابعة',
      authorPhone: '',
      authorBio: 'إعلان ترحيبي مثبت',
      text: WELCOME_PINNED_POST_TEXT,
      isPinned: true,
      createdAt: new Date().toISOString(),
    };
    posts = sortPostsWithPinnedFirst([welcomePost, ...posts]);
    writeJsonArray(postsFilePath, posts, 'posts');
    return welcomePost;
  };

  /** State of the pinned welcome post for the owner-device guard. */
  const getWelcomePostState = (): {
    post: StoredPost | null;
    isDefault: boolean;
    deletedByOwner: boolean;
  } => {
    const post = posts.find((p) => p.id === WELCOME_PINNED_POST_ID) || null;
    return {
      post,
      isDefault: isDefaultWelcomePost(post),
      deletedByOwner: tombstones.posts.has(WELCOME_PINNED_POST_ID),
    };
  };

  /**
   * Re-apply the owner's saved pinned-post edit after ephemeral storage
   * loss. Owner-session enforcement lives in the route; here the hard rules
   * are: never resurrect an owner-deleted post, and never overwrite a
   * non-default (already edited) server post.
   */
  const restoreWelcomePinnedPost = (params: {
    title?: unknown;
    text?: unknown;
    imageDataUrl?: unknown;
    authorName?: unknown;
  }): {
    ok: boolean;
    status: 200 | 400 | 409;
    code?: 'deleted_by_owner' | 'already_edited' | 'empty';
    post?: StoredPost;
    error?: string;
  } => {
    if (tombstones.posts.has(WELCOME_PINNED_POST_ID)) {
      return {
        ok: false,
        status: 409,
        code: 'deleted_by_owner',
        error: 'المنشور المثبت حذفه المالك؛ لن تتم إعادته تلقائياً.',
      };
    }
    const existing = ensureWelcomePost();
    if (!existing) {
      return { ok: false, status: 409, code: 'deleted_by_owner', error: 'المنشور المثبت محذوف.' };
    }
    if (!isDefaultWelcomePost(existing)) {
      return {
        ok: false,
        status: 409,
        code: 'already_edited',
        post: existing,
        error: 'المنشور المثبت على الخادم معدّل بالفعل؛ لم يتم تجاوز تعديله الحالي.',
      };
    }
    const title = sanitizeTextField(params.title, 120);
    const text = sanitizeTextField(params.text, 1500);
    const imageDataUrl =
      params.imageDataUrl !== undefined && params.imageDataUrl !== null && params.imageDataUrl !== ''
        ? sanitizeImageDataUrl(params.imageDataUrl, MAX_POST_IMAGE_DATA_URL_LEN)
        : undefined;
    if (params.imageDataUrl && !imageDataUrl) {
      return { ok: false, status: 400, error: 'صورة المنشور المثبت المحفوظة غير صالحة أو كبيرة جداً.' };
    }
    if (!title && !text && !imageDataUrl) {
      return { ok: false, status: 400, code: 'empty', error: 'لا يوجد تعديل محفوظ للمنشور المثبت.' };
    }
    if (isDefaultWelcomePost({ id: WELCOME_PINNED_POST_ID, title, text, imageDataUrl, authorName: params.authorName })) {
      return { ok: true, status: 200, post: existing };
    }
    const outcome = updatePost({
      postId: WELCOME_PINNED_POST_ID,
      callerKey: 'owner',
      isOwner: true,
      title,
      text,
      authorName: sanitizeTextField(params.authorName, 100) || existing.authorName,
      isPinned: true,
      ...(imageDataUrl ? { imageDataUrl } : { removeImage: true }),
    });
    if (!outcome.ok || !outcome.post) {
      return { ok: false, status: 400, error: outcome.error || 'تعذر استعادة المنشور المثبت.' };
    }
    return { ok: true, status: 200, post: outcome.post };
  };

  /** Full raw snapshot for the owner-only server backup (includes phones). */
  const exportSnapshot = (): Partial<Record<SocialCollectionName, unknown>> =>
    JSON.parse(JSON.stringify(snapshotRaw())) as Partial<Record<SocialCollectionName, unknown>>;

  /**
   * Safe-merge a backup snapshot into current state: union by id, newer
   * item wins, tombstones always win, edited pinned post beats the factory
   * default. Current data is never deleted by a restore.
   */
  const importSnapshotMerge = (
    raw: Partial<Record<SocialCollectionName, unknown>>,
    options?: { restoreSelection?: Partial<Record<'posts' | 'comments' | 'chats', readonly string[]>> }
  ): { profiles: number; posts: number; comments: number; chats: number; groups: number } => {
    let current = snapshotRaw();
    if (options?.restoreSelection) {
      const backupTombstones = raw?.tombstones && typeof raw.tombstones === 'object'
        ? raw.tombstones as Record<string, unknown>
        : {};
      const activeBackupIds = (collection: 'posts' | 'comments' | 'chats'): Set<string> => {
        const items = Array.isArray(raw?.[collection]) ? raw[collection] as unknown[] : [];
        const deleted = new Set(
          Array.isArray(backupTombstones[collection])
            ? (backupTombstones[collection] as unknown[]).map((id) => sanitizeTextField(id, 80))
            : []
        );
        return new Set(
          items
            .filter((item): item is Record<string, unknown> => Boolean(item && typeof item === 'object' && !Array.isArray(item)))
            .map((item) => sanitizeTextField(item.id, 80))
            .filter((id) => id && !deleted.has(id))
        );
      };
      const restoreIds = {
        posts: new Set([...activeBackupIds('posts')].filter((id) => options.restoreSelection?.posts?.includes(id))),
        comments: new Set([...activeBackupIds('comments')].filter((id) => options.restoreSelection?.comments?.includes(id))),
        chats: new Set([...activeBackupIds('chats')].filter((id) => options.restoreSelection?.chats?.includes(id))),
      };
      const existingTombstones = current.tombstones && typeof current.tombstones === 'object'
        ? current.tombstones as Record<string, unknown>
        : {};
      current = {
        ...current,
        tombstones: {
          posts: (Array.isArray(existingTombstones.posts) ? existingTombstones.posts as unknown[] : [])
            .filter((id) => !restoreIds.posts.has(sanitizeTextField(id, 80))),
          comments: (Array.isArray(existingTombstones.comments) ? existingTombstones.comments as unknown[] : [])
            .filter((id) => !restoreIds.comments.has(sanitizeTextField(id, 80))),
          chats: (Array.isArray(existingTombstones.chats) ? existingTombstones.chats as unknown[] : [])
            .filter((id) => !restoreIds.chats.has(sanitizeTextField(id, 80))),
        },
      };
    }
    const merged = mergeSnapshots(current, raw || {});
    loadFromDisk(merged);
    persistAllCollections();
    ensureWelcomePost();
    return {
      profiles: profiles.size,
      posts: posts.length,
      comments: postComments.length,
      chats: chatMessages.length,
      groups: chatGroups.length,
    };
  };

  const listPosts = (): PublicPost[] => {
    return sortPostsWithPinnedFirst(posts).map((post) => {
      const latestAuthorProfile = profiles.get(post.authorKey);
      const enriched: StoredPost = {
        ...post,
        ...(latestAuthorProfile?.avatarDataUrl
          ? { authorAvatarDataUrl: latestAuthorProfile.avatarDataUrl }
          : {}),
        ...(latestAuthorProfile?.bio ? { authorBio: latestAuthorProfile.bio } : {}),
      };
      return toPublicPost(enriched);
    });
  };

  const encodePostCursor = (post: PublicPost): string =>
    Buffer.from(JSON.stringify({ id: post.id, t: post.createdAt, p: post.isPinned ? 1 : 0 }), 'utf8')
      .toString('base64url');

  const pageFromSorted = (
    sorted: PublicPost[],
    params?: { limit?: unknown; cursor?: unknown }
  ): { posts: PublicPost[]; nextCursor: string | null; hasMore: boolean; total: number } => {
    const limit = clampVideoInt(params?.limit, 1, 30, 10);
    let start = 0;
    const rawCursor = typeof params?.cursor === 'string' ? params.cursor.trim() : '';
    if (rawCursor) {
      try {
        const decoded = JSON.parse(Buffer.from(rawCursor, 'base64url').toString('utf8')) as {
          id?: string;
          t?: string;
          p?: number;
        };
        const idx = sorted.findIndex((post) => post.id === decoded.id);
        if (idx >= 0) {
          start = idx + 1;
        } else if (decoded.t) {
          // Cursor post was deleted: resume after its position in sort order.
          const cursorPinned = decoded.p === 1;
          const cursorTime = Date.parse(decoded.t);
          const cursorId = typeof decoded.id === 'string' ? decoded.id : '';
          const after = sorted.findIndex((post) => {
            const pinned = Boolean(post.isPinned);
            if (pinned !== cursorPinned) return cursorPinned && !pinned;
            const postTime = Date.parse(post.createdAt);
            if (postTime !== cursorTime) return postTime < cursorTime;
            return cursorId ? post.id.localeCompare(cursorId) < 0 : false;
          });
          start = after >= 0 ? after : sorted.length;
        }
      } catch {
        start = 0;
      }
    }
    const page = sorted.slice(start, start + limit);
    const hasMore = start + page.length < sorted.length;
    return {
      posts: page,
      nextCursor: hasMore && page.length > 0 ? encodePostCursor(page[page.length - 1]) : null,
      hasMore,
      total: sorted.length,
    };
  };

  /** Real server-side pagination for the feed (pinned first, then newest). */
  const listPostsPage = (params?: { limit?: unknown; cursor?: unknown }) =>
    pageFromSorted(listPosts(), params);

  /** Notification polling returns only text metadata, never image/video payloads. */
  const listPostsNotificationPage = (params?: {
    limit?: unknown;
    cursor?: unknown;
    since?: unknown;
  }) => {
    const sinceTime = typeof params?.since === 'string' ? Date.parse(params.since) : NaN;
    const candidates = listPosts().filter((post) =>
      !Number.isFinite(sinceTime) || Date.parse(post.createdAt) >= sinceTime
    );
    const page = pageFromSorted(candidates, params);
    return {
      ...page,
      posts: page.posts.map((post) => ({
        id: post.id,
        authorKey: post.authorKey,
        authorName: post.authorName,
        ...(post.title ? { title: post.title.slice(0, 120) } : {}),
        text: post.text.slice(0, 96),
        createdAt: post.createdAt,
        ...(post.isPinned ? { isPinned: true } : {}),
      })),
    };
  };

  /** Shorts/Reels: only posts that carry a video, same cursor scheme. */
  const listShortsPage = (params?: { limit?: unknown; cursor?: unknown }) =>
    pageFromSorted(listPosts().filter((post) => Boolean(post.video)), params);

  const createPost = (params: {
    callerKey?: unknown;
    deviceId?: unknown;
    operatorName?: unknown;
    operatorPhone?: unknown;
    title?: unknown;
    text?: unknown;
    imageDataUrl?: unknown;
    video?: unknown;
    isPinned?: unknown;
    isOwner?: boolean;
    clientTempId?: unknown;
  }): StoredPost => {
    const cleanTitle = sanitizeTextField(params.title, 120);
    const cleanText = sanitizeTextField(params.text, 1500);
    const cleanImage = sanitizeImageDataUrl(params.imageDataUrl, MAX_POST_IMAGE_DATA_URL_LEN);
    const cleanVideo = sanitizePostVideo(params.video);
    if (!cleanTitle && !cleanText && !cleanImage && !cleanVideo) {
      throw new Error('لا يمكن نشر بوست فارغ. أضف عنواناً أو نصاً أو صورة أو فيديو.');
    }
    if (!params.isOwner && cleanText && containsProfanity(cleanText, 'posts')) {
      throw new Error('تم رفض المنشور لاحتوائه على ألفاظ محظورة أو غير لائقة وفق فلتر البوستات.');
    }
    if (!params.isOwner && cleanTitle && containsProfanity(cleanTitle, 'posts')) {
      throw new Error('تم رفض عنوان المنشور لاحتوائه على ألفاظ محظورة وفق فلتر البوستات.');
    }
    const cleanDeviceId = params.isOwner
      ? 'system_admin'
      : sanitizeTextField(params.deviceId, 64) || 'unknown_device';
    const cleanPhone = params.isOwner ? '' : sanitizePhoneField(params.operatorPhone, 30);
    const cleanName = sanitizeTextField(params.operatorName, 100) || (params.isOwner ? 'إدارة نظام المتابعة' : 'مستخدم_عام');
    const callerKey = sanitizeTextField(params.callerKey, 80);
    const authorKey = params.isOwner
      ? 'system_admin'
      : callerKey && callerKey.startsWith('usr_')
        ? callerKey
        : resolveCanonicalUserKey({
            operatorPhone: cleanPhone,
            deviceId: cleanDeviceId,
          });
    const cleanTempId = sanitizeTextField(params.clientTempId, 64);
    if (cleanTempId) {
      const existingDup = posts.find(
        (p) => p.authorKey === authorKey && p.clientTempId === cleanTempId
      );
      if (existingDup) return existingDup;
    }
    const existingProfile = params.isOwner ? undefined : profiles.get(authorKey);

    const post: StoredPost = {
      id: `post_${Date.now().toString(36)}_${crypto.randomBytes(4).toString('hex')}`,
      ...(cleanTempId ? { clientTempId: cleanTempId } : {}),
      authorKey,
      authorDeviceId: cleanDeviceId,
      authorName: existingProfile?.operatorName || cleanName,
      authorPhone: cleanPhone || existingProfile?.operatorPhone || '',
      ...(params.isOwner
        ? { authorBio: params.isPinned ? 'منشور إداري مثبت' : 'منشور إداري من الداشبورد' }
        : existingProfile?.bio
        ? { authorBio: existingProfile.bio }
        : {}),
      ...(existingProfile?.avatarDataUrl
        ? { authorAvatarDataUrl: existingProfile.avatarDataUrl }
        : {}),
      ...(cleanTitle ? { title: cleanTitle } : {}),
      text: cleanText,
      ...(cleanImage ? { imageDataUrl: cleanImage } : {}),
      ...(cleanVideo ? { video: cleanVideo } : {}),
      ...(params.isPinned === true ? { isPinned: true } : {}),
      createdAt: new Date().toISOString(),
    };
    posts.unshift(post);
    const ownPosts = posts.filter(
      (p) => p.authorKey === authorKey && !p.isPinned && p.id !== WELCOME_PINNED_POST_ID
    );
    if (ownPosts.length > 60) {
      const overflowIds = new Set(ownPosts.slice(60).map((p) => p.id));
      posts = posts.filter((p) => !overflowIds.has(p.id));
    }
    if (posts.length > MAX_POSTS) {
      const pinned = posts.filter((p) => p.isPinned || p.id === WELCOME_PINNED_POST_ID);
      const regular = posts
        .filter((p) => !p.isPinned && p.id !== WELCOME_PINNED_POST_ID)
        .slice(0, Math.max(0, MAX_POSTS - pinned.length));
      posts = [...pinned, ...regular];
    }
    posts = sortPostsWithPinnedFirst(posts);
    writeJsonArray(postsFilePath, posts, 'posts');
    return post;
  };

  const isMatchingPostAuthor = (
    target: StoredPost,
    params: { callerKey: string; callerDeviceId?: string; callerPhone?: string }
  ): boolean => {
    if (target.authorKey === params.callerKey) return true;
    if (params.callerDeviceId && target.authorDeviceId === params.callerDeviceId) return true;
    const callerCanonicalPhone = normalizeCanonicalPhoneDigits(params.callerPhone);
    const targetCanonicalPhone = normalizeCanonicalPhoneDigits(target.authorPhone);
    if (callerCanonicalPhone && targetCanonicalPhone && callerCanonicalPhone === targetCanonicalPhone) {
      return true;
    }
    return false;
  };

  const updatePost = (params: {
    postId: string;
    callerKey: string;
    callerDeviceId?: string;
    callerPhone?: string;
    isOwner?: boolean;
    title?: unknown;
    authorName?: unknown;
    isPinned?: unknown;
    text?: unknown;
    imageDataUrl?: unknown;
    removeImage?: boolean;
    removeVideo?: boolean;
  }): { ok: boolean; status: 200 | 400 | 403 | 404; post?: StoredPost; error?: string } => {
    const cleanId = sanitizeTextField(params.postId, 64);
    const idx = posts.findIndex((p) => p.id === cleanId);
    if (idx < 0) return { ok: false, status: 404, error: 'البوست غير موجود.' };

    const target = posts[idx];
    const isAuthor = isMatchingPostAuthor(target, params);
    if (!isAuthor && !params.isOwner) {
      return { ok: false, status: 403, error: 'لا تملك صلاحية تعديل بوست لمستخدم آخر.' };
    }

    const nextTitle =
      params.title !== undefined ? sanitizeTextField(params.title, 120) : target.title || '';
    const nextText =
      params.text !== undefined ? sanitizeTextField(params.text, 1500) : target.text;
    if (!params.isOwner && nextText && containsProfanity(nextText, 'posts')) {
      return { ok: false, status: 400, error: 'تم رفض التعديل لاحتوائه على ألفاظ محظورة وفق فلتر البوستات.' };
    }
    if (!params.isOwner && nextTitle && containsProfanity(nextTitle, 'posts')) {
      return { ok: false, status: 400, error: 'تم رفض تعديل العنوان لاحتوائه على ألفاظ محظورة وفق فلتر البوستات.' };
    }
    const nextImage = params.removeImage
      ? undefined
      : params.imageDataUrl !== undefined
      ? sanitizeImageDataUrl(params.imageDataUrl, MAX_POST_IMAGE_DATA_URL_LEN)
      : target.imageDataUrl;

    const nextVideo = params.removeVideo ? undefined : target.video;
    if (!nextTitle && !nextText && !nextImage && !nextVideo) {
      return { ok: false, status: 400, error: 'يجب أن يحتوي البوست على عنوان أو نص أو صورة أو فيديو.' };
    }

    const nextAuthorName =
      params.isOwner && params.authorName !== undefined
        ? sanitizeTextField(params.authorName, 100) || target.authorName
        : target.authorName;

    const nextPinned =
      params.isOwner && params.isPinned !== undefined
        ? Boolean(params.isPinned)
        : target.isPinned;

    const editedAt = new Date().toISOString();
    const updated: StoredPost = {
      ...target,
      authorName: nextAuthorName,
      ...(nextTitle ? { title: nextTitle } : {}),
      text: nextText,
      ...(nextImage ? { imageDataUrl: nextImage } : {}),
      ...(nextVideo ? { video: nextVideo } : {}),
      ...(nextPinned ? { isPinned: true } : {}),
      updatedAt: editedAt,
      editedAt,
    };
    if (!nextImage) delete updated.imageDataUrl;
    if (!nextVideo) delete updated.video;
    if (!nextTitle) delete updated.title;
    if (!nextPinned) delete updated.isPinned;

    posts[idx] = updated;
    posts = sortPostsWithPinnedFirst(posts);
    writeJsonArray(postsFilePath, posts, 'posts');
    return { ok: true, status: 200, post: updated };
  };

  /** Toggle a like. Caller identity is resolved by the route (session). */
  const togglePostLike = (params: {
    postId: string;
    callerKey: string;
  }): { ok: boolean; status: 200 | 400 | 404; post?: StoredPost; liked?: boolean; error?: string } => {
    const cleanId = sanitizeTextField(params.postId, 64);
    const callerKey = sanitizeTextField(params.callerKey, 80);
    if (!callerKey || !(callerKey.startsWith('usr_') || callerKey === 'system_admin')) {
      return { ok: false, status: 400, error: 'هوية المستخدم مطلوبة للإعجاب.' };
    }
    const idx = posts.findIndex((p) => p.id === cleanId);
    if (idx < 0) return { ok: false, status: 404, error: 'البوست غير موجود.' };
    const target = posts[idx];
    const likedBy = new Set(target.likedBy || []);
    const liked = !likedBy.has(callerKey);
    if (liked) likedBy.add(callerKey);
    else likedBy.delete(callerKey);
    const updated: StoredPost = {
      ...target,
      ...(likedBy.size > 0 ? { likedBy: [...likedBy].slice(0, 1000) } : {}),
      updatedAt: new Date().toISOString(),
    };
    if (likedBy.size === 0) delete updated.likedBy;
    posts[idx] = updated;
    writeJsonArray(postsFilePath, posts, 'posts');
    return { ok: true, status: 200, post: updated, liked };
  };

  const deletePost = (params: {
    postId: string;
    callerKey: string;
    callerDeviceId?: string;
    callerPhone?: string;
    isOwner?: boolean;
  }): { ok: boolean; status: 200 | 403 | 404; error?: string } => {
    const cleanId = sanitizeTextField(params.postId, 64);
    const idx = posts.findIndex((p) => p.id === cleanId);
    if (idx < 0) return { ok: false, status: 404, error: 'البوست غير موجود.' };

    if (!params.isOwner) {
      return { ok: false, status: 403, error: 'حذف المنشورات صلاحية الداش بورد (المالك) فقط.' };
    }
    posts.splice(idx, 1);
    tombstones.posts.add(cleanId);
    persistTombstones();
    writeJsonArray(postsFilePath, posts, 'posts');
    // حماية التعليقات المرتبطة: عند حذف البوست تُنظف تعليقاته (بدون فقدان بقية التعليقات)
    for (const c of postComments.filter((c) => c.postId === cleanId)) tombstones.comments.add(c.id);
    persistTombstones();
    const remainingComments = postComments.filter((c) => c.postId !== cleanId);
    if (remainingComments.length !== postComments.length) {
      postComments = remainingComments;
      writeJsonArray(commentsFilePath, postComments, 'comments');
    }
    return { ok: true, status: 200 };
  };

  // ---------------- Post Comments (تعليقات البوستات) ----------------
  const writeCommentsToDisk = () => {
    writeJsonArray(commentsFilePath, postComments, 'comments');
  };

  const isMatchingCommentAuthor = (
    target: StoredPostComment,
    params: { callerKey: string; callerDeviceId?: string; callerPhone?: string }
  ): boolean => {
    if (target.authorKey === params.callerKey) return true;
    if (params.callerDeviceId && target.authorKey === `dev_${params.callerDeviceId}`) return true;
    const callerCanonicalPhone = normalizeCanonicalPhoneDigits(params.callerPhone);
    const targetCanonicalPhone = normalizeCanonicalPhoneDigits(target.authorPhone);
    if (callerCanonicalPhone && targetCanonicalPhone && callerCanonicalPhone === targetCanonicalPhone) {
      return true;
    }
    return false;
  };

  const listCommentsForPost = (postId: string): PublicPostComment[] => {
    const cleanId = sanitizeTextField(postId, 64);
    if (!cleanId) return [];
    return postComments
      .filter((c) => c.postId === cleanId)
      .sort((a, b) => Date.parse(a.createdAt) - Date.parse(b.createdAt))
      .map(toPublicComment);
  };

  const addComment = (params: {
    postId: string;
    callerKey: string;
    callerDeviceId?: string;
    callerPhone?: string;
    text?: unknown;
    isOwner?: boolean;
    clientTempId?: unknown;
    callerName?: unknown;
  }): PublicPostComment => {
    const cleanPostId = sanitizeTextField(params.postId, 64);
    const postIdx = posts.findIndex((p) => p.id === cleanPostId);
    if (postIdx < 0) throw new Error('تعذر إضافة التعليق: البوست غير موجود.');
    const cleanText = sanitizeTextField(params.text, 500);
    if (!cleanText) throw new Error('نص التعليق مطلوب (أقصاه 500 حرف).');
    if (!params.isOwner && containsProfanity(cleanText, 'posts')) {
      throw new Error('تم رفض التعليق لاحتوائه على ألفاظ محظورة وفق فلتر البوستات.');
    }
    const cleanCallerKey = sanitizeTextField(params.callerKey, 80) || 'unknown_user';
    const cleanCallerPhone = params.isOwner ? '' : sanitizePhoneField(params.callerPhone, 30);
    const cleanCallerName =
      params.isOwner
        ? 'إدارة نظام المتابعة'
        : sanitizeTextField(params.callerName, 100) ||
          profiles.get(cleanCallerKey)?.operatorName ||
          'مستخدم_عام';

    const cleanTempId = sanitizeTextField(params.clientTempId, 64);
    if (cleanTempId) {
      const existingDup = postComments.find(
        (c) => c.postId === cleanPostId && c.authorKey === cleanCallerKey && c.clientTempId === cleanTempId
      );
      if (existingDup) return toPublicComment(existingDup);
    }

    const comment: StoredPostComment = {
      id: `comment_${Date.now().toString(36)}_${crypto.randomBytes(4).toString('hex')}`,
      ...(cleanTempId ? { clientTempId: cleanTempId } : {}),
      postId: cleanPostId,
      authorKey: cleanCallerKey,
      authorName: cleanCallerName,
      authorPhone: cleanCallerPhone,
      text: cleanText,
      createdAt: new Date().toISOString(),
    };

    postComments.push(comment);
    const ownComments = postComments.filter((c) => c.authorKey === cleanCallerKey);
    if (ownComments.length > 200) {
      const overflowIds = new Set(ownComments.slice(0, ownComments.length - 200).map((c) => c.id));
      postComments = postComments.filter((c) => !overflowIds.has(c.id));
    }
    // الحد الأقصى لكل بوست: أقدم التعليقات تُحذف مع الحفاظ على الباقي
    const perPost = postComments.filter((c) => c.postId === cleanPostId);
    if (perPost.length > MAX_COMMENTS_PER_POST) {
      const overflow = perPost.slice(0, perPost.length - MAX_COMMENTS_PER_POST).map((c) => c.id);
      postComments = postComments.filter((c) => !overflow.includes(c.id));
    }
    if (postComments.length > MAX_POST_COMMENTS) {
      const postIds = new Set(posts.map((p) => p.id));
      const kept = postComments.filter((c) => postIds.has(c.postId));
      postComments = kept.slice(-MAX_POST_COMMENTS);
    }
    writeCommentsToDisk();
    return toPublicComment(comment);
  };

  const deleteComment = (params: {
    commentId: string;
    postId: string;
    callerKey: string;
    callerDeviceId?: string;
    callerPhone?: string;
    isOwner?: boolean;
  }): { ok: boolean; status: 200 | 403 | 404; error?: string } => {
    const cleanCommentId = sanitizeTextField(params.commentId, 64);
    const cleanPostId = sanitizeTextField(params.postId, 64);
    const idx = postComments.findIndex((c) => c.id === cleanCommentId && c.postId === cleanPostId);
    if (idx < 0) return { ok: false, status: 404, error: 'التعليق غير موجود.' };

    if (!params.isOwner) {
      return { ok: false, status: 403, error: 'حذف التعليقات صلاحية الداش بورد (المالك) فقط.' };
    }
    postComments.splice(idx, 1);
    tombstones.comments.add(cleanCommentId);
    persistTombstones();
    writeCommentsToDisk();
    return { ok: true, status: 200 };
  };

  // ---------------- Internal Participant-Isolated Chat ----------------
  const activeMembership = (groupId: string, userKey: string) =>
    groupMemberships.find((m) => m.groupId === groupId && m.userKey === userKey && m.status === 'active');
  const isGroupMember = (groupId: string, userKey: string): boolean => Boolean(activeMembership(
    sanitizeTextField(groupId, 80), sanitizeTextField(userKey, 80)
  ));
  const groupMemberKeys = (groupId: string): string[] => groupMemberships
    .filter((m) => m.groupId === groupId && m.status === 'active')
    .map((m) => m.userKey);
  const persistGroupData = () => {
    writeJsonArray(groupsFilePath, chatGroups, 'groups');
    writeJsonArray(groupMembershipsFilePath, groupMemberships, 'groupMemberships');
  };
  const hiddenForCaller = (msg: StoredChatMessage, callerKey: string) =>
    Boolean(msg.hiddenForEveryoneAt || messageHides.some((h) => h.messageId === msg.id && h.userKey === callerKey));

  const createGroup = (params: { callerKey: string; title?: unknown; memberKeys?: unknown }): StoredChatGroup => {
    const callerKey = sanitizeTextField(params.callerKey, 80);
    const title = sanitizeTextField(params.title, 80);
    if (!callerKey || !title) throw new Error('اسم المجموعة مطلوب.');
    const requested = Array.isArray(params.memberKeys) ? params.memberKeys : [];
    const keys = [...new Set([callerKey, ...requested.map((key) => sanitizeTextField(key, 80)).filter(Boolean)])].slice(0, 100);
    if (keys.length < 2) throw new Error('اختر عضواً واحداً على الأقل لإنشاء مجموعة.');
    const now = new Date().toISOString();
    const group: StoredChatGroup = {
      id: `grp_${Date.now().toString(36)}_${crypto.randomBytes(5).toString('hex')}`,
      title,
      createdByKey: callerKey,
      createdAt: now,
      updatedAt: now,
    };
    chatGroups.push(group);
    groupMemberships.push(...keys.map((userKey) => ({
      id: `${group.id}:${userKey}`,
      groupId: group.id,
      userKey,
      role: userKey === callerKey ? 'owner' as const : 'member' as const,
      status: 'active' as const,
      createdAt: now,
      updatedAt: now,
    })));
    persistGroupData();
    return group;
  };

  const listGroupsForOwner = () => chatGroups.map((group) => {
    const members = groupMemberships.filter((m) => m.groupId === group.id);
    const messages = chatMessages.filter((m) => m.groupId === group.id);
    const latest = [...messages].sort((a, b) => Date.parse(b.createdAt) - Date.parse(a.createdAt))[0];
    return {
      ...group,
      participants: members.map((m) => ({
        userKey: m.userKey,
        name: profiles.get(m.userKey)?.operatorName || m.userKey,
        role: m.role,
        status: m.status,
      })),
      messageCount: messages.length,
      lastActivityAt: latest?.createdAt || group.createdAt,
    };
  }).sort((a, b) => Date.parse(b.lastActivityAt) - Date.parse(a.lastActivityAt));

  const listThreadsForCaller = (callerKey: string): ChatThreadSummary[] => {
    const threadMap = new Map<string, ChatThreadSummary>();
    for (const msg of chatMessages) {
      if (msg.groupId || hiddenForCaller(msg, callerKey)) continue;
      if (msg.senderKey !== callerKey && msg.recipientKey !== callerKey) continue;
      const isOutgoing = msg.senderKey === callerKey;
      const peerKey = isOutgoing ? msg.recipientKey : msg.senderKey;
      const peerNameRaw = isOutgoing ? msg.recipientName : msg.senderName;
      const peerProf = profiles.get(peerKey);
      const existing = threadMap.get(peerKey);
      const isUnread = !isOutgoing && msg.status !== 'read';
      if (!existing) {
        threadMap.set(peerKey, {
          peerKey,
          peerName: peerProf?.operatorName || peerNameRaw,
          ...(peerProf?.bio ? { peerBio: peerProf.bio } : {}),
          ...(peerProf?.avatarDataUrl ? { peerAvatarDataUrl: peerProf.avatarDataUrl } : {}),
          lastMessageText: msg.text,
          lastMessageAt: msg.createdAt,
          unreadCount: isUnread ? 1 : 0,
          kind: 'direct',
        });
      } else {
        if (Date.parse(msg.createdAt) >= Date.parse(existing.lastMessageAt)) {
          existing.lastMessageText = msg.text;
          existing.lastMessageAt = msg.createdAt;
        }
        if (isUnread) existing.unreadCount += 1;
      }
    }
    for (const group of chatGroups) {
      if (!isGroupMember(group.id, callerKey)) continue;
      const visible = chatMessages.filter((m) => m.groupId === group.id && !hiddenForCaller(m, callerKey));
      const last = [...visible].sort((a, b) => Date.parse(b.createdAt) - Date.parse(a.createdAt))[0];
      const memberKeys = groupMemberKeys(group.id);
      threadMap.set(`group:${group.id}`, {
        peerKey: `group:${group.id}`,
        peerName: group.title,
        groupId: group.id,
        participantKeys: memberKeys,
        participantCount: memberKeys.length,
        lastMessageText: last?.text || '',
        lastMessageAt: last?.createdAt || group.createdAt,
        unreadCount: visible.filter((m) => m.senderKey !== callerKey && !m.readBy?.[callerKey]).length,
        kind: 'group',
      });
    }
    return Array.from(threadMap.values()).sort((a, b) => Date.parse(b.lastMessageAt) - Date.parse(a.lastMessageAt));
  };

  const getThreadMessages = (params: { callerKey: string; peerKey: string }): StoredChatMessage[] => {
    const caller = sanitizeTextField(params.callerKey, 80);
    const peer = sanitizeTextField(params.peerKey, 80);
    if (!caller || !peer) return [];
    return chatMessages.filter((m) => !m.groupId && !hiddenForCaller(m, caller) && (
      (m.senderKey === caller && m.recipientKey === peer) || (m.senderKey === peer && m.recipientKey === caller)
    )).sort((a, b) => Date.parse(a.createdAt) - Date.parse(b.createdAt));
  };

  const getGroupMessages = (params: { callerKey: string; groupId: string; limit?: unknown; beforeId?: unknown }) => {
    const caller = sanitizeTextField(params.callerKey, 80);
    const groupId = sanitizeTextField(params.groupId, 80);
    if (!isGroupMember(groupId, caller)) return { ok: false as const, status: 403 as const, messages: [], hasMore: false, nextBeforeId: null, total: 0 };
    const all = chatMessages.filter((m) => m.groupId === groupId && !hiddenForCaller(m, caller)).sort((a, b) => Date.parse(a.createdAt) - Date.parse(b.createdAt));
    const limit = clampVideoInt(params.limit, 1, 100, 40);
    const beforeId = sanitizeTextField(params.beforeId, 64);
    let end = all.length;
    if (beforeId) { const idx = all.findIndex((m) => m.id === beforeId); if (idx >= 0) end = idx; }
    const start = Math.max(0, end - limit);
    const messages = all.slice(start, end);
    return { ok: true as const, status: 200 as const, messages, hasMore: start > 0, nextBeforeId: start > 0 && messages.length ? messages[0].id : null, total: all.length };
  };

  const getThreadMessagesPage = (params: { callerKey: string; peerKey: string; limit?: unknown; beforeId?: unknown }) => {
    const all = getThreadMessages(params);
    const limit = clampVideoInt(params.limit, 1, 100, 40);
    const beforeId = sanitizeTextField(params.beforeId, 64);
    let end = all.length;
    if (beforeId) { const idx = all.findIndex((m) => m.id === beforeId); if (idx >= 0) end = idx; }
    const start = Math.max(0, end - limit);
    const messages = all.slice(start, end);
    return { messages, hasMore: start > 0, nextBeforeId: start > 0 && messages.length > 0 ? messages[0].id : null, total: all.length };
  };

  const sendMessage = (params: { callerKey: string; senderName?: unknown; recipientKey?: unknown; recipientName?: unknown; text?: unknown; clientTempId?: unknown }): StoredChatMessage => {
    const senderKey = sanitizeTextField(params.callerKey, 80);
    const recipientKey = sanitizeTextField(params.recipientKey, 80);
    const text = sanitizeTextField(params.text, 1200);
    if (!senderKey || !recipientKey || !text) throw new Error('بيانات الرسالة غير مكتملة.');
    if (senderKey === recipientKey) throw new Error('لا يمكن إرسال رسالة لنفس الحساب.');
    if (containsProfanity(text, 'chat')) throw new Error('تعذر إرسال الرسالة لاحتوائها على ألفاظ محظورة وفق فلتر المحادثات.');
    const cleanTempId = sanitizeTextField(params.clientTempId, 64);
    if (cleanTempId) {
      const existingDup = chatMessages.find((m) => !m.groupId && m.senderKey === senderKey && m.clientTempId === cleanTempId);
      if (existingDup) return existingDup;
    }
    const senderProfile = profiles.get(senderKey);
    const recipientProfile = profiles.get(recipientKey);
    const msg: StoredChatMessage = {
      id: `msg_${Date.now().toString(36)}_${crypto.randomBytes(4).toString('hex')}`,
      ...(cleanTempId ? { clientTempId: cleanTempId } : {}),
      senderKey,
      senderName: senderProfile?.operatorName || sanitizeTextField(params.senderName, 100) || 'مستخدم',
      recipientKey,
      recipientName: recipientProfile?.operatorName || sanitizeTextField(params.recipientName, 100) || recipientKey,
      text,
      createdAt: new Date().toISOString(),
      status: 'delivered',
    };
    chatMessages.push(msg);
    writeJsonArray(chatsFilePath, chatMessages, 'chats');
    return msg;
  };

  const sendGroupMessage = (params: { callerKey: string; groupId: string; senderName?: unknown; text?: unknown; clientTempId?: unknown }): StoredChatMessage => {
    const senderKey = sanitizeTextField(params.callerKey, 80);
    const groupId = sanitizeTextField(params.groupId, 80);
    const group = chatGroups.find((g) => g.id === groupId);
    const text = sanitizeTextField(params.text, 1200);
    if (!group || !isGroupMember(groupId, senderKey)) throw new Error('ليست لديك صلاحية إرسال رسائل في هذه المجموعة.');
    if (!text) throw new Error('نص الرسالة مطلوب.');
    if (containsProfanity(text, 'chat')) throw new Error('تعذر إرسال الرسالة لاحتوائها على ألفاظ محظورة وفق فلتر المحادثات.');
    const cleanTempId = sanitizeTextField(params.clientTempId, 64);
    if (cleanTempId) {
      const existing = chatMessages.find((m) => m.groupId === groupId && m.senderKey === senderKey && m.clientTempId === cleanTempId);
      if (existing) return existing;
    }
    const msg: StoredChatMessage = {
      id: `msg_${Date.now().toString(36)}_${crypto.randomBytes(4).toString('hex')}`,
      ...(cleanTempId ? { clientTempId: cleanTempId } : {}),
      senderKey,
      senderName: profiles.get(senderKey)?.operatorName || sanitizeTextField(params.senderName, 100) || 'مستخدم',
      recipientKey: '',
      recipientName: group.title,
      groupId,
      text,
      createdAt: new Date().toISOString(),
      status: 'delivered',
      readBy: {},
    };
    chatMessages.push(msg);
    group.updatedAt = msg.createdAt;
    persistGroupData();
    writeJsonArray(chatsFilePath, chatMessages, 'chats');
    return msg;
  };

  const listAllChatMessages = (): Array<StoredChatMessage & { hiddenForMeBy: string[] }> =>
    [...chatMessages]
      .sort((a, b) => Date.parse(b.createdAt) - Date.parse(a.createdAt))
      .map((message) => ({
        ...message,
        hiddenForMeBy: messageHides.filter((hide) => hide.messageId === message.id).map((hide) => hide.userKey),
      }));

  const updateChatMessage = (params: { messageId: string; text?: unknown }): { ok: boolean; status: 200 | 400 | 404; message?: StoredChatMessage; error?: string } => {
    const cleanId = sanitizeTextField(params.messageId, 80);
    const idx = chatMessages.findIndex((m) => m.id === cleanId);
    if (idx < 0) return { ok: false, status: 404, error: 'الرسالة غير موجودة.' };
    const nextText = sanitizeTextField(params.text, 1200);
    if (!nextText) return { ok: false, status: 400, error: 'نص الرسالة مطلوب.' };
    if (containsProfanity(nextText, 'chat')) return { ok: false, status: 400, error: 'تعذر حفظ التعديل لاحتوائه على ألفاظ محظورة وفق فلتر المحادثات.' };
    const updated = { ...chatMessages[idx], text: nextText, updatedAt: new Date().toISOString() };
    chatMessages[idx] = updated;
    writeJsonArray(chatsFilePath, chatMessages, 'chats');
    return { ok: true, status: 200, message: updated };
  };

  const hideChatMessage = (params: { messageId: string; callerKey: string; scope: 'me' | 'everyone' }): { ok: boolean; status: 200 | 403 | 404; error?: string } => {
    const message = chatMessages.find((m) => m.id === sanitizeTextField(params.messageId, 80));
    const caller = sanitizeTextField(params.callerKey, 80);
    if (!message || message.hiddenForEveryoneAt) return { ok: false, status: 404, error: 'الرسالة غير متاحة.' };
    const participant = message.groupId ? isGroupMember(message.groupId, caller) : message.senderKey === caller || message.recipientKey === caller;
    if (!participant) return { ok: false, status: 403, error: 'ليست لديك صلاحية إخفاء هذه الرسالة.' };
    if (params.scope === 'everyone') {
      if (message.senderKey !== caller) return { ok: false, status: 403, error: 'حذف الرسالة لدى الجميع متاح لمرسلها فقط.' };
      message.hiddenForEveryoneAt = new Date().toISOString();
      message.hiddenByKey = caller;
      message.updatedAt = message.hiddenForEveryoneAt;
      writeJsonArray(chatsFilePath, chatMessages, 'chats');
      return { ok: true, status: 200 };
    }
    if (!messageHides.some((h) => h.messageId === message.id && h.userKey === caller)) {
      messageHides.push({ id: `${message.id}:${caller}`, messageId: message.id, userKey: caller, createdAt: new Date().toISOString() });
      writeJsonArray(messageHidesFilePath, messageHides, 'messageHides');
    }
    return { ok: true, status: 200 };
  };

  const restoreChatMessage = (messageId: string): { ok: boolean; status: 200 | 404; message?: StoredChatMessage } => {
    const message = chatMessages.find((m) => m.id === sanitizeTextField(messageId, 80));
    if (!message) return { ok: false, status: 404 };
    const changed = Boolean(message.hiddenForEveryoneAt) || messageHides.some((hide) => hide.messageId === message.id);
    if (message.hiddenForEveryoneAt) {
      delete message.hiddenForEveryoneAt;
      delete message.hiddenByKey;
    }
    messageHides = messageHides.filter((hide) => hide.messageId !== message.id);
    if (changed) {
      message.updatedAt = new Date().toISOString();
      writeJsonArray(chatsFilePath, chatMessages, 'chats');
      writeJsonArray(messageHidesFilePath, messageHides, 'messageHides');
    }
    return { ok: true, status: 200, message };
  };

  // Legacy owner delete endpoint now archives the body instead of destroying it.
  const deleteChatMessage = (messageId: string): boolean => {
    const message = chatMessages.find((m) => m.id === sanitizeTextField(messageId, 80));
    if (!message) return false;
    message.hiddenForEveryoneAt = new Date().toISOString();
    message.hiddenByKey = 'owner';
    message.updatedAt = message.hiddenForEveryoneAt;
    writeJsonArray(chatsFilePath, chatMessages, 'chats');
    return true;
  };

  const markThreadRead = (callerKey: string, peerKey: string): number => {
    const now = new Date().toISOString();
    let count = 0;
    chatMessages = chatMessages.map((m) => {
      if (!m.groupId && m.recipientKey === callerKey && m.senderKey === peerKey && m.status !== 'read') {
        count += 1;
        return { ...m, status: 'read', readAt: now, updatedAt: now };
      }
      return m;
    });
    if (count > 0) writeJsonArray(chatsFilePath, chatMessages, 'chats');
    return count;
  };

  const markGroupRead = (callerKey: string, groupId: string): number => {
    if (!isGroupMember(groupId, callerKey)) return 0;
    const now = new Date().toISOString();
    let count = 0;
    chatMessages = chatMessages.map((m) => {
      if (m.groupId === groupId && m.senderKey !== callerKey && !m.readBy?.[callerKey] && !hiddenForCaller(m, callerKey)) {
        count += 1;
        return { ...m, readBy: { ...(m.readBy || {}), [callerKey]: now }, updatedAt: now };
      }
      return m;
    });
    if (count > 0) writeJsonArray(chatsFilePath, chatMessages, 'chats');
    return count;
  };

  const listAllPostComments = (): StoredPostComment[] => {
    return [...postComments].sort((a, b) => Date.parse(b.createdAt) - Date.parse(a.createdAt));
  };

  return {
    upsertProfile,
    getProfile,
    listDirectoryProfiles,
    ensureWelcomePost,
    getWelcomePostState,
    restoreWelcomePinnedPost,
    exportSnapshot,
    importSnapshotMerge,
    listPosts,
    listPostsPage,
    listPostsNotificationPage,
    listShortsPage,
    createPost,
    updatePost,
    togglePostLike,
    deletePost,
    listCommentsForPost,
    addComment,
    deleteComment,
    listAllPostComments,
    listThreadsForCaller,
    getThreadMessages,
    getThreadMessagesPage,
    createGroup,
    listGroupsForOwner,
    isGroupMember,
    getGroupMessages,
    sendGroupMessage,
    markGroupRead,
    listAllChatMessages,
    updateChatMessage,
    deleteChatMessage,
    hideChatMessage,
    restoreChatMessage,
    sendMessage,
    markThreadRead,
    initDurable,
    refreshFromDurable,
    flushPersistence,
    persistenceStatus,
  };
}
