import crypto from 'node:crypto';
import { sanitizeTextField } from './securityUtils.js';
import { atomicWriteJsonSync, readJsonWithBackupFallback } from './persistentJsonStore.js';
import type { SocialDurableAdapter } from './socialStore.js';
import { createDurableVersionTracker } from './durableAdapter.js';

/**
 * Community video media storage.
 *
 * Rendition bytes live OUTSIDE the posts collection so the feed payload
 * stays small: posts carry only metadata (ids/labels/sizes) and the player
 * streams bytes from GET /api/media/:id (signed URL, HTTP Range).
 *
 * Persistence mirrors the social store: a local JSON file cache plus, when
 * configured, the durable Postgres adapter under the 'media' collection.
 * The media collection is deliberately excluded from the social store's
 * periodic refresh (see socialDurableStore) and is loaded lazily here, so
 * multi-MB video blobs never ride along with every posts poll.
 *
 * Hard caps keep this free-tier friendly: per-rendition, per-post, and
 * global byte budgets are enforced on upload with clear rejections.
 */

export const MAX_MEDIA_RENDITION_BYTES = 8 * 1024 * 1024; // 8 MB per quality file
export const MAX_MEDIA_PER_POST_BYTES = 16 * 1024 * 1024; // all renditions of one post
export const MAX_MEDIA_TOTAL_BYTES = 128 * 1024 * 1024; // whole community store
export const MAX_MEDIA_ITEMS = 240;
export const MEDIA_ORPHAN_TTL_MS = 2 * 60 * 60 * 1000; // unattached uploads expire
export const ALLOWED_VIDEO_MIME_TYPES = ['video/webm', 'video/mp4'] as const;

/** Validate the container signature on new uploads; existing backups stay readable. */
function hasExpectedVideoSignature(mimeType: string, data: Buffer): boolean {
  if (mimeType === 'video/webm') {
    return data.length >= 4 && data.subarray(0, 4).equals(Buffer.from([0x1a, 0x45, 0xdf, 0xa3]));
  }
  if (mimeType === 'video/mp4') {
    return data.length >= 8 && data.toString('ascii', 4, 8) === 'ftyp';
  }
  return false;
}

export interface StoredMediaItem {
  id: string;
  ownerKey: string;
  postId?: string;
  mimeType: string;
  label: string;
  width: number;
  height: number;
  bitrateKbps: number;
  durationSec: number;
  sizeBytes: number;
  createdAt: string;
  dataBase64: string;
}

export type PublicMediaMeta = Omit<StoredMediaItem, 'dataBase64' | 'ownerKey'>;

export function toPublicMediaMeta(item: StoredMediaItem): PublicMediaMeta {
  const { dataBase64: _data, ownerKey: _owner, ...rest } = item;
  return rest;
}

function clampInt(raw: unknown, min: number, max: number, fallback: number): number {
  const n = typeof raw === 'number' ? raw : Number(raw);
  if (!Number.isFinite(n)) return fallback;
  return Math.min(max, Math.max(min, Math.round(n)));
}

export function sanitizeMediaItem(raw: unknown): StoredMediaItem | null {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
  const m = raw as Record<string, unknown>;
  const id = sanitizeTextField(m.id, 64);
  const mimeType = sanitizeTextField(m.mimeType, 40).toLowerCase();
  const dataBase64 = typeof m.dataBase64 === 'string' ? m.dataBase64 : '';
  if (!id || !dataBase64) return null;
  if (!(ALLOWED_VIDEO_MIME_TYPES as readonly string[]).includes(mimeType)) return null;
  const sizeBytes = clampInt(m.sizeBytes, 1, MAX_MEDIA_RENDITION_BYTES, 0);
  if (!sizeBytes) return null;
  return {
    id,
    ownerKey: sanitizeTextField(m.ownerKey, 80) || 'unknown_user',
    ...(sanitizeTextField(m.postId, 64) ? { postId: sanitizeTextField(m.postId, 64) } : {}),
    mimeType,
    label: sanitizeTextField(m.label, 16) || '360p',
    width: clampInt(m.width, 16, 3840, 640),
    height: clampInt(m.height, 16, 2160, 360),
    bitrateKbps: clampInt(m.bitrateKbps, 50, 20000, 500),
    durationSec: clampInt(m.durationSec, 1, 600, 1),
    sizeBytes,
    createdAt:
      typeof m.createdAt === 'string' && !Number.isNaN(Date.parse(m.createdAt))
        ? new Date(m.createdAt).toISOString()
        : new Date().toISOString(),
    dataBase64,
  };
}

/** Parse an HTTP Range header against a known size. Returns null = full body. */
export function parseByteRange(
  header: string | undefined,
  sizeBytes: number
): { start: number; end: number } | 'unsatisfiable' | null {
  if (!header || sizeBytes <= 0) return null;
  const match = /^bytes=(\d*)-(\d*)$/.exec(header.trim());
  if (!match) return null;
  const [, rawStart, rawEnd] = match;
  if (!rawStart && !rawEnd) return null;
  if (!rawStart) {
    const suffix = Number(rawEnd);
    if (!Number.isFinite(suffix) || suffix <= 0) return 'unsatisfiable';
    return { start: Math.max(0, sizeBytes - suffix), end: sizeBytes - 1 };
  }
  const start = Number(rawStart);
  if (!Number.isFinite(start) || start >= sizeBytes) return 'unsatisfiable';
  const end = rawEnd ? Math.min(sizeBytes - 1, Number(rawEnd)) : sizeBytes - 1;
  if (!Number.isFinite(end) || end < start) return 'unsatisfiable';
  return { start, end };
}

export function createMediaStore(options?: {
  filePath?: string;
  durableAdapter?: SocialDurableAdapter | null;
}) {
  const filePath = options?.filePath;
  const durableAdapter = options?.durableAdapter || null;
  const items = new Map<string, StoredMediaItem>();
  let pendingPersistence: Promise<void> = Promise.resolve();
  let persistenceError: Error | null = null;
  let lastDurableLoadAt = 0;
  let durableLoadInFlight: Promise<void> | null = null;
  const mediaVersion = createDurableVersionTracker('media');

  const loadLocal = () => {
    if (!filePath) return;
    const { data } = readJsonWithBackupFallback<unknown>(filePath);
    if (!Array.isArray(data)) return;
    for (const raw of data.slice(0, MAX_MEDIA_ITEMS)) {
      const item = sanitizeMediaItem(raw);
      if (item) items.set(item.id, item);
    }
  };
  loadLocal();

  const persist = () => {
    const snapshot = [...items.values()];
    if (filePath) {
      try {
        atomicWriteJsonSync(filePath, snapshot);
      } catch (err) {
        if (!durableAdapter) {
          persistenceError = err instanceof Error ? err : new Error(String(err));
        }
      }
    }
    if (durableAdapter) {
      const copy = JSON.parse(JSON.stringify(snapshot)) as unknown;
      pendingPersistence = pendingPersistence
        .then(async () => {
          mediaVersion.noteSaved(await durableAdapter.save('media', copy));
        })
        .catch((err) => {
          mediaVersion.noteSaveFailed();
          persistenceError = err instanceof Error ? err : new Error(String(err));
        });
    }
  };

  /** Pull the durable copy (other instances' uploads) at most every 5s. */
  const refreshFromDurable = async (force = false): Promise<void> => {
    if (!durableAdapter?.loadCollection && !durableAdapter?.loadCollectionIfChanged)
      return;
    const now = Date.now();
    if (!force && now - lastDurableLoadAt < 5000) return;
    if (durableLoadInFlight) return durableLoadInFlight;
    lastDurableLoadAt = now;
    durableLoadInFlight = (async () => {
      try {
        // Version-checked: unchanged media blobs are not re-downloaded.
        const loaded = await mediaVersion.load(durableAdapter);
        if (!loaded.changed) return;
        const raw = loaded.payload;
        if (Array.isArray(raw)) {
          for (const entry of raw.slice(0, MAX_MEDIA_ITEMS)) {
            const item = sanitizeMediaItem(entry);
            if (item && !items.has(item.id)) items.set(item.id, item);
          }
        }
      } catch {
        // Local cache remains authoritative for this instance.
      } finally {
        durableLoadInFlight = null;
      }
    })();
    return durableLoadInFlight;
  };

  const totalBytes = () => [...items.values()].reduce((sum, i) => sum + i.sizeBytes, 0);

  const pruneOrphans = (now = Date.now()): number => {
    let removed = 0;
    for (const item of [...items.values()]) {
      if (!item.postId && now - Date.parse(item.createdAt) > MEDIA_ORPHAN_TTL_MS) {
        items.delete(item.id);
        removed += 1;
      }
    }
    if (removed > 0) persist();
    return removed;
  };

  const addMedia = (params: {
    ownerKey: string;
    mimeType: string;
    label?: unknown;
    width?: unknown;
    height?: unknown;
    bitrateKbps?: unknown;
    durationSec?: unknown;
    data: Buffer;
  }): { ok: true; item: StoredMediaItem } | { ok: false; status: number; error: string } => {
    const mimeType = String(params.mimeType || '').split(';')[0].trim().toLowerCase();
    if (!(ALLOWED_VIDEO_MIME_TYPES as readonly string[]).includes(mimeType)) {
      return {
        ok: false,
        status: 415,
        error: 'صيغة الفيديو غير مدعومة. الصيغ المقبولة بعد الضغط: WebM أو MP4.',
      };
    }
    if (!params.data || params.data.length === 0) {
      return { ok: false, status: 400, error: 'ملف الفيديو فارغ.' };
    }
    if (params.data.length > MAX_MEDIA_RENDITION_BYTES) {
      return {
        ok: false,
        status: 413,
        error: `حجم نسخة الجودة يتجاوز الحد الأقصى (${Math.round(MAX_MEDIA_RENDITION_BYTES / 1024 / 1024)}MB لكل نسخة). قصّر الفيديو أو اختر جودة أقل.`,
      };
    }
    if (!hasExpectedVideoSignature(mimeType, params.data)) {
      return { ok: false, status: 415, error: 'بيانات الملف لا تطابق نوع الفيديو المعلن.' };
    }
    pruneOrphans();
    if (items.size >= MAX_MEDIA_ITEMS || totalBytes() + params.data.length > MAX_MEDIA_TOTAL_BYTES) {
      return {
        ok: false,
        status: 507,
        error: 'مساحة فيديوهات المجتمع ممتلئة حالياً. احذف منشورات فيديو قديمة أو حاول لاحقاً.',
      };
    }
    const item: StoredMediaItem = {
      id: `med_${crypto.randomBytes(12).toString('hex')}`,
      ownerKey: sanitizeTextField(params.ownerKey, 80) || 'unknown_user',
      mimeType,
      label: sanitizeTextField(params.label, 16) || '360p',
      width: clampInt(params.width, 16, 3840, 640),
      height: clampInt(params.height, 16, 2160, 360),
      bitrateKbps: clampInt(params.bitrateKbps, 50, 20000, 500),
      durationSec: clampInt(params.durationSec, 1, 600, 1),
      sizeBytes: params.data.length,
      createdAt: new Date().toISOString(),
      dataBase64: params.data.toString('base64'),
    };
    items.set(item.id, item);
    persist();
    return { ok: true, item };
  };

  const getMedia = (id: string): StoredMediaItem | undefined => items.get(sanitizeTextField(id, 64));

  /**
   * Validate that every rendition exists and belongs to the caller (or the
   * owner), then bind them to the created post. Returns an error string.
   */
  const attachToPost = (params: {
    postId: string;
    mediaIds: string[];
    ownerKey: string;
    isOwner: boolean;
  }): string | null => {
    const unique = [...new Set(params.mediaIds.map((id) => sanitizeTextField(id, 64)).filter(Boolean))];
    if (unique.length === 0) return 'لا توجد نسخ فيديو مرفقة.';
    if (unique.length > 4) return 'عدد نسخ الجودة يتجاوز الحد المسموح (4).';
    let bytes = 0;
    for (const id of unique) {
      const item = items.get(id);
      if (!item) return 'إحدى نسخ الفيديو غير موجودة على الخادم. أعد الرفع.';
      if (!params.isOwner && item.ownerKey !== params.ownerKey) {
        return 'لا تملك صلاحية إرفاق فيديو رفعه مستخدم آخر.';
      }
      if (item.postId && item.postId !== params.postId) {
        return 'هذا الفيديو مرتبط بمنشور آخر بالفعل.';
      }
      bytes += item.sizeBytes;
    }
    if (bytes > MAX_MEDIA_PER_POST_BYTES) {
      return `إجمالي حجم نسخ الفيديو يتجاوز الحد الأقصى للمنشور (${Math.round(MAX_MEDIA_PER_POST_BYTES / 1024 / 1024)}MB).`;
    }
    for (const id of unique) {
      const item = items.get(id)!;
      items.set(id, { ...item, postId: params.postId });
    }
    persist();
    return null;
  };

  const deleteByPostId = (postId: string): number => {
    let removed = 0;
    for (const item of [...items.values()]) {
      if (item.postId === postId) {
        items.delete(item.id);
        removed += 1;
      }
    }
    if (removed > 0) persist();
    return removed;
  };

  const exportSnapshot = (): StoredMediaItem[] =>
    JSON.parse(JSON.stringify([...items.values()])) as StoredMediaItem[];

  /** Only explicitly selected backup media may return; never replace a newer rendition. */
  const importBackupMerge = (
    raw: unknown,
    options?: { activePostIds?: readonly string[]; selectedMediaIds?: readonly string[] }
  ): number => {
    if (!Array.isArray(raw)) return 0;
    const activePostIds = options?.activePostIds ? new Set(options.activePostIds) : null;
    const selectedMediaIds = new Set(options?.selectedMediaIds || []);
    if (selectedMediaIds.size === 0) return 0;
    let restored = 0;
    for (const value of raw.slice(0, MAX_MEDIA_ITEMS)) {
      const item = sanitizeMediaItem(value);
      if (!item || Buffer.from(item.dataBase64, 'base64').length !== item.sizeBytes) continue;
      if (!selectedMediaIds.has(item.id)) continue;
      if (item.postId && activePostIds && !activePostIds.has(item.postId)) continue;
      const previous = items.get(item.id);
      if (previous && Date.parse(item.createdAt) < Date.parse(previous.createdAt)) continue;
      const nextBytes = totalBytes() - (previous?.sizeBytes || 0) + item.sizeBytes;
      if ((!previous && items.size >= MAX_MEDIA_ITEMS) || nextBytes > MAX_MEDIA_TOTAL_BYTES) continue;
      items.set(item.id, item);
      restored += 1;
    }
    if (restored > 0) persist();
    return restored;
  };

  const flushPersistence = async (): Promise<void> => {
    await pendingPersistence;
    if (persistenceError) {
      const err = persistenceError;
      persistenceError = null;
      throw err;
    }
  };

  return {
    addMedia,
    getMedia,
    attachToPost,
    deleteByPostId,
    exportSnapshot,
    importBackupMerge,
    pruneOrphans,
    refreshFromDurable,
    flushPersistence,
    stats: () => ({ count: items.size, totalBytes: totalBytes() }),
  };
}

export type MediaStore = ReturnType<typeof createMediaStore>;
