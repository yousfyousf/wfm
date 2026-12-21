import crypto from 'node:crypto';
import path from 'node:path';
import {
  atomicWriteJsonSync,
  readJsonWithBackupFallback,
  resolveServerDataDir,
} from './persistentJsonStore.js';
import { sanitizeTextField } from './securityUtils.js';

export const MAX_SEEN_COMMUNITY_POST_IDS = 1000;

export interface CommunityPostReadState {
  seenPostIds: string[];
  lastSeenPostAt?: string;
  initialized: boolean;
}

export interface CommunityPostReadStateDurableAdapter {
  loadCollection?(collection: string): Promise<unknown>;
  save(collection: string, data: unknown): Promise<unknown>;
  atomicUpdateCollection?(
    collection: string,
    update: (current: unknown) => unknown,
  ): Promise<unknown>;
}

const writeQueues = new Map<string, Promise<void>>();

function withWriteLock<T>(key: string, task: () => Promise<T> | T): Promise<T> {
  const previous = writeQueues.get(key) ?? Promise.resolve();
  let release!: () => void;
  const gate = new Promise<void>((resolve) => { release = resolve; });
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
  if (!callerKey) throw new Error('A server caller key is required');
  const digest = crypto.createHash('sha256').update(callerKey, 'utf8').digest('hex');
  return `communityPostReads:${digest}`;
}

export function normalizeCommunityPostReadState(raw: unknown): CommunityPostReadState {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    return { seenPostIds: [], initialized: false };
  }
  const value = raw as Record<string, unknown>;
  const ids = Array.isArray(value.seenPostIds) ? value.seenPostIds : [];
  const seenPostIds: string[] = [];
  const seen = new Set<string>();
  for (const candidate of ids) {
    const id = sanitizeTextField(candidate, 80);
    if (!id || seen.has(id)) continue;
    seen.add(id);
    seenPostIds.push(id);
  }
  const lastSeenTime = typeof value.lastSeenPostAt === 'string'
    ? Date.parse(value.lastSeenPostAt)
    : NaN;
  return {
    seenPostIds: seenPostIds.slice(-MAX_SEEN_COMMUNITY_POST_IDS),
    ...(Number.isFinite(lastSeenTime)
      ? { lastSeenPostAt: new Date(lastSeenTime).toISOString() }
      : {}),
    initialized: value.initialized === true || seenPostIds.length > 0 || Number.isFinite(lastSeenTime),
  };
}

export function mergeCommunityPostReadStates(
  leftRaw: unknown,
  rightRaw: unknown,
): CommunityPostReadState {
  const left = normalizeCommunityPostReadState(leftRaw);
  const right = normalizeCommunityPostReadState(rightRaw);
  const seenPostIds = [...new Set([...left.seenPostIds, ...right.seenPostIds])]
    .slice(-MAX_SEEN_COMMUNITY_POST_IDS);
  const leftTime = left.lastSeenPostAt ? Date.parse(left.lastSeenPostAt) : 0;
  const rightTime = right.lastSeenPostAt ? Date.parse(right.lastSeenPostAt) : 0;
  const maxTime = Math.max(leftTime, rightTime);
  return {
    seenPostIds,
    ...(maxTime > 0 ? { lastSeenPostAt: new Date(maxTime).toISOString() } : {}),
    initialized: left.initialized || right.initialized,
  };
}

function readFileCollection(filePath: string, collection: string): CommunityPostReadState {
  const { data } = readJsonWithBackupFallback<unknown>(filePath);
    if (!data || typeof data !== 'object' || Array.isArray(data)) return { seenPostIds: [], initialized: false };
  return normalizeCommunityPostReadState((data as Record<string, unknown>)[collection]);
}

function writeFileCollection(
  filePath: string,
  collection: string,
  state: CommunityPostReadState,
): void {
  const { data } = readJsonWithBackupFallback<unknown>(filePath);
  const next: Record<string, unknown> = {};
  if (data && typeof data === 'object' && !Array.isArray(data)) {
    for (const [key, value] of Object.entries(data as Record<string, unknown>)) {
      if (key !== '__proto__' && key !== 'constructor' && key !== 'prototype' && key !== collection) {
        next[key] = value;
      }
    }
  }
  next[collection] = state;
  atomicWriteJsonSync(filePath, next, { mode: 0o600 });
}

export function createCommunityPostReadStateStore(options?: {
  filePath?: string;
  durableAdapter?: CommunityPostReadStateDurableAdapter | null;
}) {
  const filePath = path.resolve(
    options?.filePath || path.join(resolveServerDataDir(), 'community-post-read-state.json'),
  );
  const durableAdapter = options?.durableAdapter ?? null;

  const readLocal = (collection: string) => readFileCollection(filePath, collection);
  const saveLocal = (collection: string, state: CommunityPostReadState) =>
    withWriteLock(`file:${filePath}`, () => {
      const current = readLocal(collection);
      writeFileCollection(filePath, collection, mergeCommunityPostReadStates(current, state));
    });

  return {
    async get(callerKey: string): Promise<CommunityPostReadState> {
      const collection = collectionForCaller(callerKey);
      const local = readLocal(collection);
      if (!durableAdapter?.loadCollection) return local;
      try {
        const durable = normalizeCommunityPostReadState(
          await durableAdapter.loadCollection(collection),
        );
        const merged = mergeCommunityPostReadStates(local, durable);
        if (JSON.stringify(merged) !== JSON.stringify(durable) && durableAdapter.atomicUpdateCollection) {
          const saved = await durableAdapter.atomicUpdateCollection(collection, (current) =>
            mergeCommunityPostReadStates(current, merged),
          );
          const result = normalizeCommunityPostReadState(saved);
          await saveLocal(collection, result);
          return result;
        }
        await saveLocal(collection, merged);
        return merged;
      } catch {
        return local;
      }
    },

    async markSeen(
      callerKey: string,
      params: { postIds?: unknown; lastSeenPostAt?: unknown; initialized?: unknown },
    ): Promise<CommunityPostReadState> {
      const collection = collectionForCaller(callerKey);
      const postIds = Array.isArray(params.postIds)
        ? params.postIds.slice(0, MAX_SEEN_COMMUNITY_POST_IDS)
            .map((candidate) => sanitizeTextField(candidate, 80))
            .filter(Boolean)
        : [];
      const time = typeof params.lastSeenPostAt === 'string'
        ? Date.parse(params.lastSeenPostAt)
        : NaN;
      const delta: CommunityPostReadState = {
        seenPostIds: postIds,
        ...(Number.isFinite(time) ? { lastSeenPostAt: new Date(time).toISOString() } : {}),
        initialized: params.initialized === true,
      };
      let next: CommunityPostReadState;

      if (durableAdapter) {
        if (!durableAdapter.atomicUpdateCollection) {
          throw new Error('Atomic durable updates are required for community post read state');
        }
        const saved = await durableAdapter.atomicUpdateCollection(collection, (current) =>
          mergeCommunityPostReadStates(current, delta),
        );
        next = normalizeCommunityPostReadState(saved);
      } else {
        next = await withWriteLock(`file:${filePath}`, () => {
          const merged = mergeCommunityPostReadStates(readLocal(collection), delta);
          writeFileCollection(filePath, collection, merged);
          return merged;
        });
        return next;
      }

      await saveLocal(collection, next);
      return next;
    },
  };
}
