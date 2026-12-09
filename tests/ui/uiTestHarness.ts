import fs from 'node:fs';
import path from 'node:path';
import type { CursorRuntimeCapabilities } from '../../src/utils/cursor';

export type UiTargetEnvironment = 'chrome' | 'windows' | 'android';

export interface UiEnvironmentProfile {
  id: UiTargetEnvironment;
  label: string;
  viewport: { width: number; height: number };
  userAgent: string;
  hasTouch: boolean;
  isMobile: boolean;
  isElectron: boolean;
  isCapacitorNative: boolean;
  protocol: 'https:' | 'file:' | 'capacitor:';
  cursorCaps: CursorRuntimeCapabilities;
}

/**
 * Deterministic runtime & device emulation presets shared across local tests and GitHub Actions CI.
 * Each profile mirrors real browser / Electron / Capacitor WebView signals used by the app.
 */
export const UI_ENVIRONMENT_PROFILES: Record<UiTargetEnvironment, UiEnvironmentProfile> = {
  chrome: {
    id: 'chrome',
    label: 'Google Chrome (Desktop Web)',
    viewport: { width: 1440, height: 900 },
    userAgent:
      'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36',
    hasTouch: false,
    isMobile: false,
    isElectron: false,
    isCapacitorNative: false,
    protocol: 'https:',
    cursorCaps: {
      hasWindow: true,
      viewportWidth: 1440,
      hasFinePointer: true,
      canHover: true,
      isTouchOnly: false,
      isCapacitorNative: false,
      userAgent:
        'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36',
    },
  },
  windows: {
    id: 'windows',
    label: 'Windows Desktop App (Electron / WebView2)',
    viewport: { width: 1400, height: 880 },
    userAgent:
      'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) BalaghatTracker/2.0.19 Electron/33.0.0 Chrome/130.0.0.0 Safari/537.36',
    hasTouch: false,
    isMobile: false,
    isElectron: true,
    isCapacitorNative: false,
    protocol: 'file:',
    cursorCaps: {
      hasWindow: true,
      viewportWidth: 1400,
      hasFinePointer: true,
      canHover: true,
      isTouchOnly: false,
      isCapacitorNative: false,
      userAgent:
        'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) BalaghatTracker/2.0.19 Electron/33.0.0 Chrome/130.0.0.0 Safari/537.36',
    },
  },
  android: {
    id: 'android',
    label: 'Android Mobile Touch (Capacitor APK WebView)',
    viewport: { width: 390, height: 844 },
    userAgent:
      'Mozilla/5.0 (Linux; Android 14; Pixel 8 Build/AP2A) AppleWebKit/537.36 (KHTML, like Gecko) Version/4.0 Chrome/130.0.0.0 Mobile Safari/537.36',
    hasTouch: true,
    isMobile: true,
    isElectron: false,
    isCapacitorNative: true,
    protocol: 'capacitor:',
    cursorCaps: {
      hasWindow: true,
      viewportWidth: 390,
      hasFinePointer: false,
      canHover: false,
      isTouchOnly: true,
      isCapacitorNative: true,
      userAgent:
        'Mozilla/5.0 (Linux; Android 14; Pixel 8 Build/AP2A) AppleWebKit/537.36 (KHTML, like Gecko) Version/4.0 Chrome/130.0.0.0 Mobile Safari/537.36',
    },
  },
};

class MemoryWebStorage implements Storage {
  private map = new Map<string, string>();
  get length(): number {
    return this.map.size;
  }
  clear(): void {
    this.map.clear();
  }
  getItem(key: string): string | null {
    return this.map.has(key) ? this.map.get(key)! : null;
  }
  key(index: number): string | null {
    return [...this.map.keys()][index] ?? null;
  }
  removeItem(key: string): void {
    this.map.delete(key);
  }
  setItem(key: string, value: string): void {
    this.map.set(key, String(value));
  }
}

export interface EmulatedDomHandles {
  profile: UiEnvironmentProfile;
  dataset: Record<string, string>;
  classList: Set<string>;
  localStorage: Storage;
  sessionStorage: Storage;
  windowMock: Record<string, unknown>;
}

/**
 * Installs lightweight window / document / navigator / Storage globals matching the requested
 * environment profile so React SSR and runtime helpers behave deterministically in CI & locally.
 */
export function withEmulatedUiEnvironment<T>(
  envId: UiTargetEnvironment,
  fn: (handles: EmulatedDomHandles) => T,
  overrides?: {
    viewportWidth?: number;
    viewportHeight?: number;
    prefersReducedMotion?: boolean;
    hasFinePointer?: boolean;
    canHover?: boolean;
  }
): T {
  const profile = UI_ENVIRONMENT_PROFILES[envId];
  const width = overrides?.viewportWidth ?? profile.viewport.width;
  const height = overrides?.viewportHeight ?? profile.viewport.height;
  const hasFinePointer = overrides?.hasFinePointer ?? Boolean(profile.cursorCaps.hasFinePointer);
  const canHover = overrides?.canHover ?? Boolean(profile.cursorCaps.canHover);
  const prefersReducedMotion = overrides?.prefersReducedMotion ?? false;

  const prevWindow = Object.getOwnPropertyDescriptor(globalThis, 'window');
  const prevDocument = Object.getOwnPropertyDescriptor(globalThis, 'document');
  const prevNavigator = Object.getOwnPropertyDescriptor(globalThis, 'navigator');
  const prevLocalStorage = Object.getOwnPropertyDescriptor(globalThis, 'localStorage');
  const prevSessionStorage = Object.getOwnPropertyDescriptor(globalThis, 'sessionStorage');

  const dataset: Record<string, string> = {};
  const classList = new Set<string>();
  const localStore = new MemoryWebStorage();
  const sessionStore = new MemoryWebStorage();

  const matchMedia = (query: string) => {
    let matches = false;
    if (query.includes('pointer: fine')) matches = hasFinePointer;
    else if (query.includes('pointer: coarse')) matches = profile.hasTouch;
    else if (query.includes('hover: hover')) matches = canHover;
    else if (query.includes('prefers-reduced-motion: reduce')) matches = prefersReducedMotion;
    else if (query.includes('prefers-color-scheme: dark')) matches = true;

    return {
      matches,
      media: query,
      addEventListener: () => {},
      removeEventListener: () => {},
      addListener: () => {},
      removeListener: () => {},
    };
  };

  const windowMock: Record<string, unknown> = {
    innerWidth: width,
    innerHeight: height,
    screen: { width, height },
    devicePixelRatio: profile.isMobile ? 2.5 : 1,
    location: { protocol: profile.protocol, search: '', href: `${profile.protocol}//localhost/` },
    matchMedia,
    localStorage: localStore,
    sessionStorage: sessionStore,
    dispatchEvent: () => true,
    addEventListener: () => {},
    removeEventListener: () => {},
    electronPlatform: profile.isElectron
      ? {
          isElectron: true,
          platform: 'win32',
        }
      : undefined,
    Capacitor: profile.isCapacitorNative
      ? {
          isNativePlatform: () => true,
          getPlatform: () => 'android',
        }
      : undefined,
  };

  const documentMock = {
    documentElement: {
      dataset,
      classList: {
        add: (...tokens: string[]) => tokens.forEach((t) => classList.add(t)),
        remove: (...tokens: string[]) => tokens.forEach((t) => classList.delete(t)),
        contains: (token: string) => classList.has(token),
      },
      style: {
        setProperty: () => {},
      },
    },
    getElementById: () => null,
    querySelector: () => null,
  };

  const navigatorMock = {
    userAgent: profile.userAgent,
    maxTouchPoints: profile.hasTouch ? 5 : 0,
    hardwareConcurrency: profile.isMobile ? 6 : 8,
    deviceMemory: profile.isMobile ? 4 : 16,
  };

  Object.defineProperty(globalThis, 'window', { value: windowMock, configurable: true, writable: true });
  Object.defineProperty(globalThis, 'document', { value: documentMock, configurable: true, writable: true });
  Object.defineProperty(globalThis, 'navigator', { value: navigatorMock, configurable: true, writable: true });
  Object.defineProperty(globalThis, 'localStorage', { value: localStore, configurable: true, writable: true });
  Object.defineProperty(globalThis, 'sessionStorage', { value: sessionStore, configurable: true, writable: true });

  const restoreProp = (key: string, desc: PropertyDescriptor | undefined) => {
    if (desc) {
      Object.defineProperty(globalThis, key, desc);
    } else {
      delete (globalThis as Record<string, unknown>)[key];
    }
  };

  try {
    return fn({
      profile,
      dataset,
      classList,
      localStorage: localStore,
      sessionStorage: sessionStore,
      windowMock,
    });
  } finally {
    restoreProp('window', prevWindow);
    restoreProp('document', prevDocument);
    restoreProp('navigator', prevNavigator);
    restoreProp('localStorage', prevLocalStorage);
    restoreProp('sessionStorage', prevSessionStorage);
  }
}

export async function withEmulatedUiEnvironmentAsync<T>(
  envId: UiTargetEnvironment,
  fn: (handles: EmulatedDomHandles) => Promise<T>,
  overrides?: {
    viewportWidth?: number;
    viewportHeight?: number;
    prefersReducedMotion?: boolean;
    hasFinePointer?: boolean;
    canHover?: boolean;
  }
): Promise<T> {
  const profile = UI_ENVIRONMENT_PROFILES[envId];
  const width = overrides?.viewportWidth ?? profile.viewport.width;
  const height = overrides?.viewportHeight ?? profile.viewport.height;
  const hasFinePointer = overrides?.hasFinePointer ?? Boolean(profile.cursorCaps.hasFinePointer);
  const canHover = overrides?.canHover ?? Boolean(profile.cursorCaps.canHover);
  const prefersReducedMotion = overrides?.prefersReducedMotion ?? false;

  const prevWindow = Object.getOwnPropertyDescriptor(globalThis, 'window');
  const prevDocument = Object.getOwnPropertyDescriptor(globalThis, 'document');
  const prevNavigator = Object.getOwnPropertyDescriptor(globalThis, 'navigator');
  const prevLocalStorage = Object.getOwnPropertyDescriptor(globalThis, 'localStorage');
  const prevSessionStorage = Object.getOwnPropertyDescriptor(globalThis, 'sessionStorage');

  const dataset: Record<string, string> = {};
  const classList = new Set<string>();
  const localStore = new MemoryWebStorage();
  const sessionStore = new MemoryWebStorage();

  const matchMedia = (query: string) => ({
    matches:
      (query.includes('pointer: fine') && hasFinePointer) ||
      (query.includes('pointer: coarse') && profile.hasTouch) ||
      (query.includes('hover: hover') && canHover) ||
      (query.includes('prefers-reduced-motion: reduce') && prefersReducedMotion) ||
      query.includes('prefers-color-scheme: dark'),
    media: query,
    addEventListener: () => {},
    removeEventListener: () => {},
    addListener: () => {},
    removeListener: () => {},
  });

  const windowMock: Record<string, unknown> = {
    innerWidth: width,
    innerHeight: height,
    screen: { width, height },
    devicePixelRatio: profile.isMobile ? 2.5 : 1,
    location: { protocol: profile.protocol, search: '', href: `${profile.protocol}//localhost/` },
    matchMedia,
    localStorage: localStore,
    sessionStorage: sessionStore,
    dispatchEvent: () => true,
    addEventListener: () => {},
    removeEventListener: () => {},
    electronPlatform: profile.isElectron
      ? { isElectron: true, platform: 'win32' }
      : undefined,
    Capacitor: profile.isCapacitorNative
      ? { isNativePlatform: () => true, getPlatform: () => 'android' }
      : undefined,
  };

  const documentMock = {
    documentElement: {
      dataset,
      classList: {
        add: (...tokens: string[]) => tokens.forEach((t) => classList.add(t)),
        remove: (...tokens: string[]) => tokens.forEach((t) => classList.delete(t)),
        contains: (token: string) => classList.has(token),
      },
      style: { setProperty: () => {} },
    },
    getElementById: () => null,
    querySelector: () => null,
  };

  const navigatorMock = {
    userAgent: profile.userAgent,
    maxTouchPoints: profile.hasTouch ? 5 : 0,
    hardwareConcurrency: profile.isMobile ? 6 : 8,
    deviceMemory: profile.isMobile ? 4 : 16,
  };

  Object.defineProperty(globalThis, 'window', { value: windowMock, configurable: true, writable: true });
  Object.defineProperty(globalThis, 'document', { value: documentMock, configurable: true, writable: true });
  Object.defineProperty(globalThis, 'navigator', { value: navigatorMock, configurable: true, writable: true });
  Object.defineProperty(globalThis, 'localStorage', { value: localStore, configurable: true, writable: true });
  Object.defineProperty(globalThis, 'sessionStorage', { value: sessionStore, configurable: true, writable: true });

  const restoreProp = (key: string, desc: PropertyDescriptor | undefined) => {
    if (desc) {
      Object.defineProperty(globalThis, key, desc);
    } else {
      delete (globalThis as Record<string, unknown>)[key];
    }
  };

  try {
    return await fn({
      profile,
      dataset,
      classList,
      localStorage: localStore,
      sessionStorage: sessionStore,
      windowMock,
    });
  } finally {
    restoreProp('window', prevWindow);
    restoreProp('document', prevDocument);
    restoreProp('navigator', prevNavigator);
    restoreProp('localStorage', prevLocalStorage);
    restoreProp('sessionStorage', prevSessionStorage);
  }
}

export function readProjectTextFile(relativePath: string): string {
  return fs.readFileSync(path.resolve(process.cwd(), relativePath), 'utf8');
}
