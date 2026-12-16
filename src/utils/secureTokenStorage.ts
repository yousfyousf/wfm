export interface ElectronSecureStorageBridge {
  isElectron?: boolean;
  secureStorageGet?: (key: string) => Promise<string | null>;
  secureStorageSet?: (key: string, value: string) => Promise<boolean>;
  secureStorageDelete?: (key: string) => Promise<boolean>;
}

const secureMemoryCache = new Map<string, string>();
const hydratedSecureKeys = new Set<string>();
const hydrationInFlight = new Map<string, Promise<void>>();

function getElectronSecureBridge(): ElectronSecureStorageBridge | undefined {
  if (typeof window === 'undefined') return undefined;
  return (window as unknown as { electronPlatform?: ElectronSecureStorageBridge }).electronPlatform;
}

export function isElectronSecureVaultAvailable(): boolean {
  const bridge = getElectronSecureBridge();
  return Boolean(
    bridge?.isElectron &&
      typeof bridge.secureStorageGet === 'function' &&
      typeof bridge.secureStorageSet === 'function' &&
      typeof bridge.secureStorageDelete === 'function'
  );
}

function purgePlaintextWebStorageKey(key: string): void {
  if (typeof window === 'undefined') return;
  for (const storage of [window.localStorage, window.sessionStorage]) {
    if (!storage) continue;
    try {
      storage.removeItem(key);
    } catch {
      // ignore storage errors
    }
  }
}

async function hydrateSecureTokenStorageInner(keys: string[]): Promise<void> {
  if (typeof window === 'undefined' || !Array.isArray(keys)) return;
  const bridge = getElectronSecureBridge();

  if (
    bridge?.isElectron &&
    typeof bridge.secureStorageGet === 'function' &&
    typeof bridge.secureStorageSet === 'function'
  ) {
    await Promise.all(
      keys.map(async (key) => {
        try {
          const vaulted = await bridge.secureStorageGet!(key);
          if (typeof vaulted === 'string' && vaulted.trim()) {
            secureMemoryCache.set(key, vaulted);
            purgePlaintextWebStorageKey(key);
            return;
          }
          // Migrate legacy unencrypted web storage entry into DPAPI/Electron vault, then wipe web copy
          for (const storage of [window.localStorage, window.sessionStorage]) {
            if (!storage) continue;
            const legacy = storage.getItem(key);
            if (typeof legacy === 'string' && legacy.trim()) {
              secureMemoryCache.set(key, legacy);
              await bridge.secureStorageSet!(key, legacy).catch(() => false);
              break;
            }
          }
          purgePlaintextWebStorageKey(key);
        } catch {
          // ignore IPC storage failure
        }
      })
    );
    return;
  }

  for (const key of keys) {
    try {
      const fromLocal = window.localStorage?.getItem(key) ?? window.sessionStorage?.getItem(key);
      if (typeof fromLocal === 'string' && fromLocal.trim()) {
        secureMemoryCache.set(key, fromLocal);
      }
    } catch {
      // ignore storage access errors
    }
  }
}

export function getSecureTokenSync(key: string): string | null {
  const mem = secureMemoryCache.get(key);
  if (mem !== undefined) return mem;
  if (typeof window === 'undefined') return null;
  if (isElectronSecureVaultAvailable()) {
    return null;
  }
  for (const storage of [window.localStorage, window.sessionStorage]) {
    if (!storage) continue;
    try {
      const raw = storage.getItem(key);
      if (typeof raw === 'string' && raw.trim()) {
        secureMemoryCache.set(key, raw);
        return raw;
      }
    } catch {
      // ignore
    }
  }
  return null;
}

export function setSecureToken(key: string, value: string): void {
  if (!key) return;
  secureMemoryCache.set(key, value);
  if (typeof window === 'undefined') return;
  const bridge = getElectronSecureBridge();
  if (bridge?.isElectron && typeof bridge.secureStorageSet === 'function') {
    purgePlaintextWebStorageKey(key);
    void bridge.secureStorageSet(key, value).catch(() => false);
    return;
  }
  try {
    window.localStorage?.setItem(key, value);
  } catch {
    // ignore storage quota errors
  }
}

export function deleteSecureToken(key: string): void {
  if (!key) return;
  secureMemoryCache.delete(key);
  purgePlaintextWebStorageKey(key);
  const bridge = getElectronSecureBridge();
  if (bridge?.isElectron && typeof bridge.secureStorageDelete === 'function') {
    void bridge.secureStorageDelete(key).catch(() => false);
  }
}

export function resetSecureTokenCacheForTests(): void {
  secureMemoryCache.clear();
  hydratedSecureKeys.clear();
  hydrationInFlight.clear();
}

/**
 * Hydrate keys from the Electron vault (or web storage) exactly once each.
 * Callers that must not mint a replacement secret before the stored one is
 * read back — notably the device secret that binds an approved identity —
 * await this first. Skipping it was the root cause of owners being asked to
 * re-approve the same device on every launch: the vault held the secret,
 * but nothing loaded it, so a fresh secret (and a pending rebind request)
 * was generated each time.
 */
export async function hydrateSecureTokenStorage(keys: string[]): Promise<void> {
  if (typeof window === 'undefined' || !Array.isArray(keys)) return;
  // A value already set this session is newer than anything in the vault;
  // never let hydration overwrite it with a stale stored copy.
  for (const key of keys) {
    if (key && secureMemoryCache.has(key)) hydratedSecureKeys.add(key);
  }
  const pending = keys.filter((key) => key && !hydratedSecureKeys.has(key));
  await Promise.all(
    pending.map((key) => {
      let run = hydrationInFlight.get(key);
      if (!run) {
        run = hydrateSecureTokenStorageInner([key])
          .catch(() => undefined)
          .then(() => {
            hydratedSecureKeys.add(key);
            hydrationInFlight.delete(key);
          });
        hydrationInFlight.set(key, run);
      }
      return run;
    })
  );
}

export function isSecureTokenHydrated(key: string): boolean {
  return hydratedSecureKeys.has(key);
}

export async function ensureSecureTokenHydrated(key: string): Promise<string | null> {
  await hydrateSecureTokenStorage([key]);
  return getSecureTokenSync(key);
}
