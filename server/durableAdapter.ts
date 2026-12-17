/**
 * Version-checked durable collection loads (Neon egress guard).
 *
 * Every collection row in wfm_social_store carries a `version` counter that
 * increments on each save. Refresh paths used to SELECT the full JSONB
 * payload on every poll (the 15s timer alone re-downloaded
 * bannedUsers+telemetryEvents+userWorkspaces 5,760x/day), which burned the
 * free Neon monthly public-network-transfer quota. Adapters may now answer
 * "has this collection changed since version X?" by selecting only the
 * version column; the payload crosses the network only when it changed.
 *
 * All of this is optional: adapters that only implement
 * load/loadCollection/save (older test fakes) keep the old behavior —
 * every refresh loads the payload and merges exactly as before.
 */

/** Normalized durable version. Postgres BIGINT arrives as a string via pg. */
export type DurableVersion = string;

/** undefined = unknown (never loaded); null = known to be absent. */
export type KnownDurableVersion = DurableVersion | null | undefined;

export interface DurableCollectionLoadResult {
  changed: boolean;
  /** Current version (null when the collection row does not exist). */
  version: DurableVersion | null;
  /** Present only when changed; null payload = no durable row. */
  payload?: unknown;
}

export interface DurableSnapshotLoadResult {
  changed: boolean;
  /** Current version per snapshot collection (null = absent). */
  versions: Record<string, DurableVersion | null>;
  /** Present only when changed. */
  payload?: Record<string, unknown>;
}

export function normalizeDurableVersion(
  raw: unknown
): DurableVersion | null | undefined {
  if (raw === null) return null;
  if (typeof raw === 'string' && raw.trim()) return raw.trim();
  if (typeof raw === 'number' && Number.isFinite(raw)) return String(raw);
  if (typeof raw === 'bigint') return raw.toString();
  return undefined;
}

export interface VersionedCollectionAdapter<C extends string = string> {
  loadCollection?(collection: C): Promise<unknown>;
  loadCollectionIfChanged?(
    collection: C,
    knownVersion: KnownDurableVersion
  ): Promise<DurableCollectionLoadResult>;
  save(collection: C, data: unknown): Promise<DurableVersion | number | void>;
}

/**
 * Per-store known-version tracker for one collection. The store feeds it
 * save results (so its own writes don't trigger a payload reload) and asks
 * it to load: unchanged collections return { changed: false } without any
 * payload transfer; changed ones return the payload to merge as before.
 */
export function createDurableVersionTracker<C extends string>(collection: C) {
  let knownVersion: KnownDurableVersion = undefined;
  return {
    get knownVersion(): KnownDurableVersion {
      return knownVersion;
    },
    /** Record the version returned by our own save, when the adapter gives one. */
    noteSaved(rawVersion: unknown): void {
      const version = normalizeDurableVersion(rawVersion);
      if (version !== undefined) knownVersion = version;
    },
    /**
     * A failed save must not leave us believing the durable copy is current:
     * forget the version so the next refresh reloads, re-merges and retries.
     */
    noteSaveFailed(): void {
      knownVersion = undefined;
    },
    async load(
      adapter: VersionedCollectionAdapter<C> | null | undefined
    ): Promise<{ changed: boolean; payload?: unknown }> {
      if (!adapter) return { changed: false };
      if (adapter.loadCollectionIfChanged) {
        const result = await adapter.loadCollectionIfChanged(
          collection,
          knownVersion
        );
        const version = normalizeDurableVersion(result.version);
        if (!result.changed) {
          if (version !== undefined) knownVersion = version;
          return { changed: false };
        }
        knownVersion = version === undefined ? null : version;
        return { changed: true, payload: result.payload ?? null };
      }
      if (adapter.loadCollection) {
        // Legacy adapter: no version check available, old behavior.
        return {
          changed: true,
          payload: await adapter.loadCollection(collection),
        };
      }
      return { changed: false };
    },
  };
}

export type DurableVersionTracker<C extends string = string> = ReturnType<
  typeof createDurableVersionTracker<C>
>;
