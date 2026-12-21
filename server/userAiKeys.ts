import crypto from 'node:crypto';
import path from 'node:path';
import {
  atomicWriteJsonSync,
  readJsonWithBackupFallback,
  resolveServerDataDir,
} from './persistentJsonStore.js';

export const USER_AI_KEY_PROVIDERS = ['gemini', 'openrouter', 'groq', 'mistral'] as const;
export const MAX_USER_AI_KEYS = 12;

export type UserAiKeyProvider = (typeof USER_AI_KEY_PROVIDERS)[number];

/** Encrypted key material and metadata kept exclusively in server-side storage. */
export interface StoredUserAiKey {
  id: string;
  ownerName: string;
  provider: UserAiKeyProvider;
  label: string;
  model: string;
  enabled: boolean;
  addedAt: string;
  last4: string;
  keyEnc: string;
}

export type PublicUserAiKey = Omit<StoredUserAiKey, 'keyEnc' | 'ownerName'>;

export interface OwnerUserAiKeyMetadata {
  id: string;
  userName: string;
  provider: UserAiKeyProvider;
  label: string;
  model: string;
  enabled: boolean;
  addedAt: string;
  last4: string;
}

export function toPublicUserAiKey(entry: StoredUserAiKey): PublicUserAiKey {
  return {
    id: entry.id,
    provider: entry.provider,
    label: entry.label,
    model: entry.model,
    enabled: entry.enabled,
    addedAt: entry.addedAt,
    last4: entry.last4,
  };
}

function toOwnerUserAiKeyMetadata(entry: StoredUserAiKey): OwnerUserAiKeyMetadata {
  return {
    id: entry.id,
    userName: entry.ownerName || 'غير معروف',
    provider: entry.provider,
    label: entry.label,
    model: entry.model,
    enabled: entry.enabled,
    addedAt: entry.addedAt,
    last4: entry.last4,
  };
}

export interface UserAiKeyDurableAdapter {
  loadCollection?(collection: string): Promise<unknown>;
  listCollections?(prefix: string): Promise<Array<{ collection: string; data: unknown }>>;
  save(collection: string, data: unknown): Promise<unknown>;
  atomicUpdateCollection?(
    collection: string,
    update: (current: unknown) => unknown,
  ): Promise<unknown>;
}

export interface CreateUserAiKeyStoreOptions {
  filePath?: string;
  durableAdapter?: UserAiKeyDurableAdapter | null;
}

const unsafeObjectKeys = new Set(['__proto__', 'constructor', 'prototype']);
const writeQueues = new Map<string, Promise<void>>();

function withWriteLock<T>(key: string, task: () => Promise<T> | T): Promise<T> {
  const previous = writeQueues.get(key) ?? Promise.resolve();
  let release!: () => void;
  const gate = new Promise<void>((resolve) => {
    release = resolve;
  });
  const tail = previous.then(() => gate);
  writeQueues.set(key, tail);

  return previous.then(async () => {
    try {
      return await task();
    } finally {
      release();
      if (writeQueues.get(key) === tail) writeQueues.delete(key);
    }
  });
}

function collectionForCaller(callerKey: string): string {
  if (typeof callerKey !== 'string' || callerKey.length === 0) {
    throw new Error('A server caller key is required');
  }
  const digest = crypto.createHash('sha256').update(callerKey, 'utf8').digest('hex');
  return `userAiKeys:${digest}`;
}

function cleanText(raw: unknown, maxLength: number): string {
  if (typeof raw !== 'string') return '';
  return raw.replace(/[\u0000-\u001f\u007f]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, maxLength);
}

function normalizeEntry(raw: unknown): StoredUserAiKey | null {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
  const item = raw as Record<string, unknown>;
  const id = cleanText(item.id, 100);
  if (!id || unsafeObjectKeys.has(id)) return null;

  const provider = typeof item.provider === 'string'
    ? item.provider.trim().toLowerCase()
    : '';
  if (!USER_AI_KEY_PROVIDERS.includes(provider as UserAiKeyProvider)) return null;

  // Only keyEnc is ever copied into the normalized entry; raw `key` fields and
  // all other unexpected properties are discarded.
  const keyEnc = typeof item.keyEnc === 'string' ? item.keyEnc.trim() : '';
  if (!keyEnc || keyEnc.length > 16_384 || /[\u0000-\u001f\u007f]/.test(keyEnc)) return null;

  const addedAtRaw = typeof item.addedAt === 'string' ? item.addedAt.trim() : '';
  const addedAtTime = Date.parse(addedAtRaw);
  if (!Number.isFinite(addedAtTime)) return null;
  const last4 = typeof item.last4 === 'string'
    ? item.last4.replace(/[^a-zA-Z0-9]/g, '').slice(-4)
    : '';

  return {
    id,
    ownerName: cleanText(item.ownerName, 100),
    provider: provider as UserAiKeyProvider,
    label: cleanText(item.label, 120),
    model: cleanText(item.model, 160),
    enabled: item.enabled === true,
    addedAt: new Date(addedAtTime).toISOString(),
    last4,
    keyEnc,
  };
}

function normalizeEntries(raw: unknown): StoredUserAiKey[] {
  if (!Array.isArray(raw)) return [];
  const entries: StoredUserAiKey[] = [];
  const seen = new Set<string>();
  for (const candidate of raw) {
    const entry = normalizeEntry(candidate);
    if (!entry || seen.has(entry.id)) continue;
    seen.add(entry.id);
    entries.push(entry);
    if (entries.length >= MAX_USER_AI_KEYS) break;
  }
  return entries;
}

export function normalizeUserAiKeyBackupSnapshot(raw: unknown): Record<string, StoredUserAiKey[]> {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return {};
  const result: Record<string, StoredUserAiKey[]> = {};
  for (const [collection, rawEntries] of Object.entries(raw as Record<string, unknown>)) {
    if (!/^userAiKeys:[a-f0-9]{64}$/.test(collection) || unsafeObjectKeys.has(collection)) continue;
    if (!Array.isArray(rawEntries) || rawEntries.length > MAX_USER_AI_KEYS) {
      throw new Error(`Invalid backup entries for ${collection}`);
    }
    const entries = normalizeEntries(rawEntries);
    if (entries.length !== rawEntries.length) throw new Error(`Invalid backup entry for ${collection}`);
    result[collection] = entries;
  }
  return result;
}

function readFileCollection(filePath: string, collection: string): StoredUserAiKey[] {
  const { data } = readJsonWithBackupFallback<unknown>(filePath);
  if (!data || typeof data !== 'object' || Array.isArray(data)) return [];
  const stored = (data as Record<string, unknown>)[collection];
  return normalizeEntries(stored);
}

function writeFileCollection(
  filePath: string,
  collection: string,
  entries: StoredUserAiKey[],
): void {
  const { data } = readJsonWithBackupFallback<unknown>(filePath);
  const next: Record<string, unknown> = {};
  if (data && typeof data === 'object' && !Array.isArray(data)) {
    for (const [key, value] of Object.entries(data as Record<string, unknown>)) {
      if (!unsafeObjectKeys.has(key) && key !== collection) next[key] = value;
    }
  }
  next[collection] = entries;
  atomicWriteJsonSync(filePath, next, { mode: 0o600 });
}

export function createUserAiKeyStore(options: CreateUserAiKeyStoreOptions = {}) {
  const filePath = path.resolve(
    options.filePath || path.join(resolveServerDataDir(), 'user-ai-keys.json'),
  );
  const durableAdapter = options.durableAdapter ?? null;

  return {
    durable: Boolean(durableAdapter),

    async list(callerKey: string): Promise<StoredUserAiKey[]> {
      const collection = collectionForCaller(callerKey);
      if (durableAdapter?.loadCollection) {
        try {
          const loaded = await durableAdapter.loadCollection(collection);
          return normalizeEntries(loaded);
        } catch {
          // A durable read failure is the only condition that switches list to
          // the local fallback; never mix partial durable and file data.
        }
      }
      return readFileCollection(filePath, collection);
    },

    async listOwnerMetadata(): Promise<OwnerUserAiKeyMetadata[]> {
      let collections: Array<{ collection: string; data: unknown }>;
      if (durableAdapter) {
        if (!durableAdapter.listCollections) {
          throw new Error('Durable owner metadata listing is unavailable');
        }
        collections = await durableAdapter.listCollections('userAiKeys:');
      } else {
        const { data } = readJsonWithBackupFallback<unknown>(filePath);
        const object = data && typeof data === 'object' && !Array.isArray(data)
          ? data as Record<string, unknown>
          : {};
        collections = Object.entries(object)
          .filter(([collection]) => collection.startsWith('userAiKeys:'))
          .map(([collection, value]) => ({ collection, data: value }));
      }
      return collections
        .filter(({ collection }) => /^userAiKeys:[a-f0-9]{64}$/.test(collection))
        .flatMap(({ data }) => normalizeEntries(data).map(toOwnerUserAiKeyMetadata))
        .sort((a, b) => Date.parse(b.addedAt) - Date.parse(a.addedAt));
    },

    async exportBackupSnapshot(): Promise<Record<string, StoredUserAiKey[]>> {
      let collections: Array<{ collection: string; data: unknown }>;
      if (durableAdapter) {
        if (!durableAdapter.listCollections) {
          throw new Error('Durable user AI-key backup listing is unavailable');
        }
        collections = await durableAdapter.listCollections('userAiKeys:');
      } else {
        const { data } = readJsonWithBackupFallback<unknown>(filePath);
        const object = data && typeof data === 'object' && !Array.isArray(data)
          ? data as Record<string, unknown>
          : {};
        collections = Object.entries(object)
          .filter(([collection]) => /^userAiKeys:[a-f0-9]{64}$/.test(collection))
          .map(([collection, value]) => ({ collection, data: value }));
      }
      const snapshot: Record<string, StoredUserAiKey[]> = {};
      for (const { collection, data } of collections) {
        if (!/^userAiKeys:[a-f0-9]{64}$/.test(collection)) continue;
        const entries = normalizeEntries(data);
        if (entries.length > 0) snapshot[collection] = entries;
      }
      return snapshot;
    },

    async importBackupMerge(
      rawSnapshot: unknown,
      selected: readonly { collection: string; id: string }[],
    ): Promise<number> {
      const snapshot = normalizeUserAiKeyBackupSnapshot(rawSnapshot);
      const selectedByCollection = new Map<string, Set<string>>();
      for (const item of selected) {
        if (!/^userAiKeys:[a-f0-9]{64}$/.test(item.collection)) continue;
        const ids = selectedByCollection.get(item.collection) || new Set<string>();
        if (item.id && item.id.length <= 100 && !unsafeObjectKeys.has(item.id)) ids.add(item.id);
        selectedByCollection.set(item.collection, ids);
      }

      let restored = 0;
      for (const [collection, ids] of selectedByCollection) {
        const incoming = (snapshot[collection] || []).filter((entry) => ids.has(entry.id));
        if (incoming.length === 0) continue;
        await withWriteLock(collection, async () => {
          const merge = (rawCurrent: unknown): StoredUserAiKey[] => {
            const current = normalizeEntries(rawCurrent);
            const existingIds = new Set(current.map((entry) => entry.id));
            const additions = incoming.filter((entry) => !existingIds.has(entry.id));
            if (current.length + additions.length > MAX_USER_AI_KEYS) {
              throw new Error(`Restoring selected keys would exceed ${MAX_USER_AI_KEYS} keys for ${collection}`);
            }
            for (const entry of additions) restored += 1;
            return [...current, ...additions];
          };
          if (durableAdapter) {
            if (!durableAdapter.atomicUpdateCollection) {
              throw new Error('Atomic durable updates are required for user AI key restore');
            }
            const saved = await durableAdapter.atomicUpdateCollection(collection, merge);
            const normalized = normalizeEntries(saved);
            await withWriteLock(`file:${filePath}`, () => writeFileCollection(filePath, collection, normalized));
          } else {
            await withWriteLock(`file:${filePath}`, () => {
              writeFileCollection(filePath, collection, merge(readFileCollection(filePath, collection)));
            });
          }
        });
      }
      return restored;
    },

    async replace(callerKey: string, entries: unknown): Promise<void> {
      const collection = collectionForCaller(callerKey);
      const normalized = normalizeEntries(entries);
      await withWriteLock(collection, async () => {
        let durableError: unknown;
        let durableFailed = false;
        if (durableAdapter) {
          try {
            await durableAdapter.save(collection, normalized);
          } catch (error) {
            durableFailed = true;
            durableError = error;
          }
        }

        // Different callers share one JSON file, so also serialize the atomic
        // read/modify/write to prevent one account overwriting another's data.
        try {
          await withWriteLock(`file:${filePath}`, () => {
            writeFileCollection(filePath, collection, normalized);
          });
        } catch (fileError) {
          if (durableFailed) throw durableError;
          throw fileError;
        }

        if (durableFailed) throw durableError;
      });
    },

    async update(
      callerKey: string,
      update: (current: StoredUserAiKey[]) => unknown,
    ): Promise<StoredUserAiKey[]> {
      const collection = collectionForCaller(callerKey);
      return withWriteLock(collection, async () => {
        if (durableAdapter) {
          if (!durableAdapter.atomicUpdateCollection) {
            throw new Error('Atomic durable updates are required for user AI key mutations');
          }
          const saved = await durableAdapter.atomicUpdateCollection(collection, (raw) =>
            normalizeEntries(update(normalizeEntries(raw))),
          );
          const normalized = normalizeEntries(saved);
          await withWriteLock(`file:${filePath}`, () => {
            writeFileCollection(filePath, collection, normalized);
          });
          return normalized;
        }

        let result: StoredUserAiKey[] = [];
        await withWriteLock(`file:${filePath}`, () => {
          const current = readFileCollection(filePath, collection);
          result = normalizeEntries(update(current));
          writeFileCollection(filePath, collection, result);
        });
        return result;
      });
    },
  };
}
