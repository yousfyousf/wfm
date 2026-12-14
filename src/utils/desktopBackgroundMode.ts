/**
 * src/utils/desktopBackgroundMode.ts
 *
 * Manages Windows / Desktop background persistence (System Tray mode),
 * close/minimize behavior settings, and Windows Portable runtime metadata
 * without touching Web/Android builds.
 */

export type DesktopCloseBehavior = 'background_tray' | 'full_quit';

export interface DesktopBackgroundSettings {
  closeBehavior: DesktopCloseBehavior;
  minimizeToTray: boolean;
  lowSpecMode: boolean;
}

export interface DesktopBackgroundSyncMeta {
  pendingCount?: number;
  syncStatus?: 'offline' | 'syncing' | 'pending' | 'error' | 'synced';
  accountLabel?: string;
}

export interface DesktopCloseDecision {
  action: 'hide_to_tray' | 'quit';
  shouldFlushBeforeAction: boolean;
  shouldNotifyTray: boolean;
  preserveSession: boolean;
}

export const STORAGE_DESKTOP_BG_SETTINGS_KEY = 'balaghat_desktop_background_mode_v1';

export const DEFAULT_DESKTOP_BACKGROUND_SETTINGS: DesktopBackgroundSettings = {
  closeBehavior: 'background_tray',
  minimizeToTray: false,
  lowSpecMode: false,
};

export function normalizeDesktopBackgroundSettings(
  raw: Partial<DesktopBackgroundSettings> | null | undefined
): DesktopBackgroundSettings {
  const closeBehavior: DesktopCloseBehavior =
    raw?.closeBehavior === 'full_quit' ? 'full_quit' : 'background_tray';
  return {
    closeBehavior,
    minimizeToTray: Boolean(raw?.minimizeToTray),
    lowSpecMode: Boolean(raw?.lowSpecMode),
  };
}

export function loadDesktopBackgroundSettings(
  storageOverride?: Pick<Storage, 'getItem'>
): DesktopBackgroundSettings {
  const store =
    storageOverride ||
    (typeof window !== 'undefined' && window.localStorage ? window.localStorage : null);
  if (!store) return { ...DEFAULT_DESKTOP_BACKGROUND_SETTINGS };
  try {
    const raw = store.getItem(STORAGE_DESKTOP_BG_SETTINGS_KEY);
    if (!raw) return { ...DEFAULT_DESKTOP_BACKGROUND_SETTINGS };
    return normalizeDesktopBackgroundSettings(JSON.parse(raw));
  } catch {
    return { ...DEFAULT_DESKTOP_BACKGROUND_SETTINGS };
  }
}

export function saveDesktopBackgroundSettings(
  settings: DesktopBackgroundSettings,
  storageOverride?: Pick<Storage, 'setItem'>
): DesktopBackgroundSettings {
  const clean = normalizeDesktopBackgroundSettings(settings);
  const store =
    storageOverride ||
    (typeof window !== 'undefined' && window.localStorage ? window.localStorage : null);
  if (store) {
    try {
      store.setItem(STORAGE_DESKTOP_BG_SETTINGS_KEY, JSON.stringify(clean));
    } catch {
      // ignore quota errors
    }
  }
  return clean;
}

/**
 * Pure decision helper shared conceptually by Desktop/Windows lifecycle logic & tests:
 * determines whether closing the window hides to System Tray for background sync or quits.
 */
export function resolveWindowCloseDecision(params: {
  isQuitting: boolean;
  closeBehavior: DesktopCloseBehavior;
  platform: string;
  trayAvailable?: boolean;
  lowSpecMode?: boolean;
  pendingSyncCount?: number;
}): DesktopCloseDecision {
  const pendingCount = Math.max(0, Number(params.pendingSyncCount) || 0);
  if (params.isQuitting || params.closeBehavior === 'full_quit') {
    return {
      action: 'quit',
      shouldFlushBeforeAction: pendingCount > 0,
      shouldNotifyTray: false,
      preserveSession: true,
    };
  }

  const supportsTray = params.trayAvailable !== false;
  if (!supportsTray && params.platform === 'linux') {
    return {
      action: 'quit',
      shouldFlushBeforeAction: pendingCount > 0,
      shouldNotifyTray: false,
      preserveSession: true,
    };
  }

  return {
    action: 'hide_to_tray',
    shouldFlushBeforeAction: pendingCount > 0,
    shouldNotifyTray: !params.lowSpecMode,
    preserveSession: true,
  };
}

interface ElectronBackgroundBridge {
  isElectron?: boolean;
  setBackgroundModeSettings?: (payload: Record<string, unknown>) => Promise<unknown>;
  quitAppFully?: () => Promise<unknown>;
  showMainWindow?: () => Promise<unknown>;
  getRuntimeInfo?: () => Promise<{
    isElectron?: boolean;
    isPortable?: boolean;
    portableDir?: string;
    backupDir?: string;
    version?: string;
  }>;
  onBackgroundModeChanged?: (cb: (data: Partial<DesktopBackgroundSettings>) => void) => () => void;
  onTriggerBackgroundSync?: (cb: () => void) => () => void;
  onWindowBackgroundHidden?: (cb: (data: { pendingSyncCount?: number }) => void) => () => void;
}

function getElectronBridge(): ElectronBackgroundBridge | null {
  if (typeof window === 'undefined') return null;
  const bridge = (window as unknown as { electronPlatform?: ElectronBackgroundBridge }).electronPlatform;
  return bridge && bridge.isElectron ? bridge : null;
}

export function isDesktopElectronAvailable(): boolean {
  return Boolean(getElectronBridge());
}

export async function syncDesktopBackgroundSettingsToElectron(
  settings: DesktopBackgroundSettings,
  meta?: DesktopBackgroundSyncMeta
): Promise<boolean> {
  const bridge = getElectronBridge();
  if (!bridge?.setBackgroundModeSettings) return false;
  try {
    await bridge.setBackgroundModeSettings({
      ...normalizeDesktopBackgroundSettings(settings),
      pendingSyncCount: Math.max(0, Number(meta?.pendingCount) || 0),
      syncStatus: meta?.syncStatus || 'synced',
      accountLabel: (meta?.accountLabel || '').trim(),
    });
    return true;
  } catch {
    return false;
  }
}

export async function requestDesktopAppFullQuit(): Promise<boolean> {
  const bridge = getElectronBridge();
  if (!bridge?.quitAppFully) return false;
  try {
    await bridge.quitAppFully();
    return true;
  } catch {
    return false;
  }
}

export function subscribeDesktopBackgroundEvents(handlers: {
  onBackgroundModeChanged?: (next: DesktopBackgroundSettings) => void;
  onTriggerBackgroundSync?: () => void;
  onWindowBackgroundHidden?: (payload: { pendingSyncCount?: number }) => void;
}): () => void {
  const bridge = getElectronBridge();
  if (!bridge) return () => {};
  const unsubs: Array<() => void> = [];

  if (handlers.onBackgroundModeChanged && bridge.onBackgroundModeChanged) {
    unsubs.push(
      bridge.onBackgroundModeChanged((raw) => {
        handlers.onBackgroundModeChanged?.(normalizeDesktopBackgroundSettings(raw));
      })
    );
  }
  if (handlers.onTriggerBackgroundSync && bridge.onTriggerBackgroundSync) {
    unsubs.push(
      bridge.onTriggerBackgroundSync(() => {
        handlers.onTriggerBackgroundSync?.();
      })
    );
  }
  if (handlers.onWindowBackgroundHidden && bridge.onWindowBackgroundHidden) {
    unsubs.push(
      bridge.onWindowBackgroundHidden((data) => {
        handlers.onWindowBackgroundHidden?.(data || {});
      })
    );
  }

  return () => {
    for (const unsub of unsubs) {
      try {
        unsub();
      } catch {
        // ignore cleanup errors
      }
    }
  };
}
