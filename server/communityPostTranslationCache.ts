import crypto from 'node:crypto';
import { atomicWriteJsonSync, readJsonWithBackupFallback } from './persistentJsonStore.js';

export type CachedPostTranslationLanguage = 'ar' | 'en';

export interface CommunityPostTranslationCacheRecord {
  cacheKey: string;
  postId: string;
  sourceHash: string;
  sourceEditedAt: string;
  targetLanguage: CachedPostTranslationLanguage;
  title: string;
  text: string;
  savedAt: string;
}

export interface CommunityPostTranslationDurableAdapter {
  get(cacheKey: string): Promise<CommunityPostTranslationCacheRecord | null>;
  /** Atomically reserve one missing key; expired pending claims may be taken over. */
  claim(record: Pick<CommunityPostTranslationCacheRecord, 'cacheKey' | 'postId' | 'sourceHash' | 'sourceEditedAt' | 'targetLanguage'>, leaseMs: number, claimToken: string): Promise<boolean>;
  save(record: CommunityPostTranslationCacheRecord, claimToken: string): Promise<void>;
  release(cacheKey: string, claimToken: string): Promise<void>;
}

export class CommunityPostTranslationPendingError extends Error {
  readonly statusCode = 503;
  readonly errorCode = 'TRANSLATION_PENDING';
  constructor() {
    super('A translation for this post is still being prepared.');
    this.name = 'CommunityPostTranslationPendingError';
  }
}

function normalizeRecord(raw: unknown): CommunityPostTranslationCacheRecord | null {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
  const value = raw as Record<string, unknown>;
  if (
    typeof value.cacheKey !== 'string' || value.cacheKey.length > 256 ||
    typeof value.postId !== 'string' || value.postId.length > 160 ||
    typeof value.sourceHash !== 'string' || !/^[a-f0-9]{64}$/.test(value.sourceHash) ||
    typeof value.sourceEditedAt !== 'string' || value.sourceEditedAt.length > 100 ||
    (value.targetLanguage !== 'ar' && value.targetLanguage !== 'en') ||
    typeof value.title !== 'string' || value.title.length > 600 ||
    typeof value.text !== 'string' || value.text.length > 6000 ||
    typeof value.savedAt !== 'string'
  ) return null;
  return {
    cacheKey: value.cacheKey,
    postId: value.postId,
    sourceHash: value.sourceHash,
    sourceEditedAt: value.sourceEditedAt,
    targetLanguage: value.targetLanguage,
    title: value.title,
    text: value.text,
    savedAt: value.savedAt,
  };
}

export function communityPostTranslationCacheIdentity(
  postId: string,
  title: string,
  text: string,
  targetLanguage: CachedPostTranslationLanguage,
  editedAt?: unknown
): Pick<CommunityPostTranslationCacheRecord, 'cacheKey' | 'postId' | 'sourceHash' | 'sourceEditedAt' | 'targetLanguage'> {
  const sourceHash = crypto.createHash('sha256').update(`${title}\u0000${text}`).digest('hex');
  const sourceEditedAt = typeof editedAt === 'string' && Number.isFinite(Date.parse(editedAt))
    ? new Date(editedAt).toISOString()
    : '';
  const cacheKey = crypto
    .createHash('sha256')
    .update(`${postId}\u0000${sourceEditedAt}\u0000${sourceHash}\u0000${targetLanguage}`)
    .digest('hex');
  return { cacheKey, postId, sourceHash, sourceEditedAt, targetLanguage };
}

export function createCommunityPostTranslationCacheStore(options: {
  filePath: string;
  durableAdapter?: CommunityPostTranslationDurableAdapter;
  maxEntries?: number;
  leaseMs?: number;
  waitMs?: number;
  pollIntervalMs?: number;
}) {
  const maxEntries = Math.max(20, Math.min(10_000, Math.floor(options.maxEntries ?? 2_000)));
  const leaseMs = Math.max(30_000, Math.min(180_000, Math.floor(options.leaseMs ?? 60_000)));
  const waitMs = Math.max(1_000, Math.min(60_000, Math.floor(options.waitMs ?? 40_000)));
  const pollIntervalMs = Math.max(50, Math.min(1_000, Math.floor(options.pollIntervalMs ?? 200)));
  const records = new Map<string, CommunityPostTranslationCacheRecord>();
  const flights = new Map<string, Promise<{ record: CommunityPostTranslationCacheRecord; cacheHit: boolean }>>();
  let initialized = false;

  const initialize = () => {
    if (initialized) return;
    initialized = true;
    const loaded = readJsonWithBackupFallback<{ entries?: unknown }>(options.filePath).data;
    const rawEntries = loaded && Array.isArray(loaded.entries) ? loaded.entries : [];
    for (const raw of rawEntries) {
      const record = normalizeRecord(raw);
      if (record) records.set(record.cacheKey, record);
    }
    prune();
  };

  const prune = () => {
    if (records.size <= maxEntries) return;
    const ordered = [...records.values()].sort((a, b) => a.savedAt.localeCompare(b.savedAt));
    for (const record of ordered.slice(0, records.size - maxEntries)) records.delete(record.cacheKey);
  };

  const persist = () => {
    prune();
    atomicWriteJsonSync(options.filePath, { version: 1, entries: [...records.values()] }, { mode: 0o600 });
  };

  const getRecord = async (cacheKey: string): Promise<CommunityPostTranslationCacheRecord | null> => {
    const local = records.get(cacheKey);
    if (local) return local;
    if (!options.durableAdapter) return null;
    const shared = normalizeRecord(await options.durableAdapter.get(cacheKey));
    if (shared) {
      records.set(cacheKey, shared);
      persist();
    }
    return shared;
  };

  const waitForSharedRecord = async (cacheKey: string): Promise<CommunityPostTranslationCacheRecord | null> => {
    const until = Date.now() + waitMs;
    while (Date.now() < until) {
      const record = normalizeRecord(await options.durableAdapter!.get(cacheKey));
      if (record) {
        records.set(cacheKey, record);
        persist();
        return record;
      }
      await new Promise((resolve) => setTimeout(resolve, pollIntervalMs));
    }
    return null;
  };

  return {
    async getOrCreate(
      identity: Pick<CommunityPostTranslationCacheRecord, 'cacheKey' | 'postId' | 'sourceHash' | 'sourceEditedAt' | 'targetLanguage'>,
      compute: () => Promise<{ title: string; text: string }>
    ): Promise<{ record: CommunityPostTranslationCacheRecord; cacheHit: boolean }> {
      initialize();
      const running = flights.get(identity.cacheKey);
      if (running) {
        const result = await running;
        return { ...result, cacheHit: true };
      }

      const operation = (async () => {
        const existing = await getRecord(identity.cacheKey);
        if (existing) return { record: existing, cacheHit: true };

        let claimed = false;
        const claimToken = crypto.randomUUID();
        if (options.durableAdapter) {
          claimed = await options.durableAdapter.claim(identity, leaseMs, claimToken);
          if (!claimed) {
            const shared = await waitForSharedRecord(identity.cacheKey);
            if (shared) return { record: shared, cacheHit: true };
            throw new CommunityPostTranslationPendingError();
          }
        }

        try {
          const translated = await compute();
          const record: CommunityPostTranslationCacheRecord = {
            ...identity,
            title: translated.title,
            text: translated.text,
            savedAt: new Date().toISOString(),
          };
          const normalized = normalizeRecord(record);
          if (!normalized) throw new Error('Invalid translation cache record.');
          if (options.durableAdapter) await options.durableAdapter.save(normalized, claimToken);
          records.set(normalized.cacheKey, normalized);
          persist();
          return { record: normalized, cacheHit: false };
        } catch (error) {
          if (claimed) await options.durableAdapter!.release(identity.cacheKey, claimToken).catch(() => undefined);
          throw error;
        }
      })();
      flights.set(identity.cacheKey, operation);
      try {
        return await operation;
      } finally {
        if (flights.get(identity.cacheKey) === operation) flights.delete(identity.cacheKey);
      }
    },
    async get(identity: Pick<CommunityPostTranslationCacheRecord, 'cacheKey' | 'postId' | 'sourceHash' | 'sourceEditedAt' | 'targetLanguage'>) {
      initialize();
      const record = await getRecord(identity.cacheKey);
      if (!record || record.postId !== identity.postId || record.sourceHash !== identity.sourceHash || record.sourceEditedAt !== identity.sourceEditedAt || record.targetLanguage !== identity.targetLanguage) return null;
      return record;
    },
    get size() {
      initialize();
      return records.size;
    },
  };
}
