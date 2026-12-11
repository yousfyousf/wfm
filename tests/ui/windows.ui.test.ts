import React from 'react';
import { renderToString } from 'react-dom/server';
import { describe, expect, test } from 'vitest';
import { AppearanceModal } from '../../src/components/AppearanceModal';
import { FlameCharacter } from '../../src/components/FlameCharacter';
import { InAppAssistant } from '../../src/components/InAppAssistant';
import { DEFAULT_APPEARANCE } from '../../src/utils/appearance';
import { resetCompanionPreferences } from '../../src/utils/companionConfig';
import { applyCursorAttributesToDocument, isCustomCursorSupportedRuntime } from '../../src/utils/cursor';
import {
  getResponsiveCompanionSize,
  snapFlamePositionToSideEdge,
} from '../../src/utils/inAppAssistantLogic';
import { OneDriveSettingsModal } from '../../src/components/OneDriveSettingsModal';
import { UserExcelSheetPanel } from '../../src/components/UserExcelSheetPanel';
import {
  DEFAULT_DESKTOP_BACKGROUND_SETTINGS,
  isDesktopElectronAvailable,
  resolveWindowCloseDecision,
} from '../../src/utils/desktopBackgroundMode';
import { INITIAL_SEED_REPORTS } from '../../src/utils/reportLogic';
import { detectClientRuntimeKind, resolveApiEndpoints } from '../../src/utils/telemetrySync';
import {
  GITHUB_RELEASES_URL,
  getAppDownloadLinks,
  isStandaloneApp,
} from '../../src/utils/runtimeEnv';
import {
  readProjectTextFile,
  withEmulatedUiEnvironment,
  withEmulatedUiEnvironmentAsync,
} from './uiTestHarness';

describe('UI Environment [Windows Desktop / Electron EXE & Portable / WebView2 — 1400x880]', () => {
  test('detects Electron standalone runtime, verifies EXE window geometry, and resolves GitHub Releases links', () => {
    withEmulatedUiEnvironment('windows', ({ windowMock }) => {
      expect(isStandaloneApp(windowMock as never)).toBe(true);
      const links = getAppDownloadLinks(windowMock as never);
      expect(links.external).toBe(true);
      expect(links.exe).toBe(GITHUB_RELEASES_URL);
      expect(links.apk).toBe(GITHUB_RELEASES_URL);

      const electronMain = readProjectTextFile('desktop-electron/main.cjs');
      expect(electronMain).toContain('width: 1400');
      expect(electronMain).toContain('height: 880');
      expect(electronMain).toContain('minWidth: 1024');
      expect(electronMain).toContain('minHeight: 700');
      expect(electronMain).toContain('autoHideMenuBar: true');

      const electronPreload = readProjectTextFile('desktop-electron/preload.cjs');
      expect(electronPreload).toContain("exposeInMainWorld('electronPlatform'");
      expect(electronPreload).toContain('isElectron: true');
    });
  });

  test('renders unified Windows top header bar, enlarged Wameed avatar (88px), and side-edge snapping', () => {
    withEmulatedUiEnvironment('windows', ({ profile }) => {
      resetCompanionPreferences();
      // Even at tighter Windows desktop window sizes (>=768), isDesktopApp enlarges Wameed to 88px
      expect(getResponsiveCompanionSize(profile.viewport.width, true)).toBe(88);
      expect(getResponsiveCompanionSize(900, true)).toBe(88);

      const flameHtml = renderToString(
        React.createElement(FlameCharacter, {
          archetype: 'wameed',
          state: 'idle',
          size: 88,
          accentColor: '#0ea5e9',
          isDark: true,
          language: 'ar',
          showStatusBadge: true,
        })
      );
      expect(flameHtml).toContain('data-testid="companion-avatar-image"');
      expect(flameHtml).toContain('wameed_ethereal_avatar.png');
      expect(flameHtml).toContain('width="88" height="88"');
      expect(flameHtml).not.toContain('data-testid="companion-flame-body"');

      const assistantHtml = renderToString(
        React.createElement(InAppAssistant, {
          reports: [],
          isOwner: false,
          currentVersion: '2.0.27',
          language: 'ar',
          isVisible: true,
        })
      );
      expect(assistantHtml).toContain('data-testid="in-app-assistant-toggle-btn"');
      expect(assistantHtml).toContain('width:88px;height:88px');

      const snappedLeft = snapFlamePositionToSideEdge(
        600,
        360,
        profile.viewport.width,
        profile.viewport.height,
        88
      );
      expect(snappedLeft.x).toBe(18);

      const snappedRight = snapFlamePositionToSideEdge(
        690,
        360,
        profile.viewport.width,
        profile.viewport.height,
        88
      );
      expect(snappedRight.x).toBe(profile.viewport.width - 88 - 18);

      // Verify compact integrated top header structure in App.tsx
      const appSource = readProjectTextFile('src/App.tsx');
      expect(appSource).toContain('<header');
      expect(appSource).toContain('AppearanceTriggerButton');
      expect(appSource).toContain('data-testid="nav-workspace-btn"');
    });
  });

  test('applies custom mouse cursor styles strictly on Windows desktop CSS and supports toggle OFF', () => {
    withEmulatedUiEnvironment('windows', ({ profile, dataset }) => {
      expect(isCustomCursorSupportedRuntime(profile.cursorCaps)).toBe(true);

      applyCursorAttributesToDocument('wameed-mini', profile.cursorCaps, true);
      expect(dataset.cursorStyle).toBe('wameed-mini');
      expect(dataset.cursorEnabled).toBe('true');

      applyCursorAttributesToDocument('soft-ring', profile.cursorCaps, true);
      expect(dataset.cursorStyle).toBe('soft-ring');
      expect(dataset.cursorEnabled).toBe('true');

      // Explicit ON/OFF switch cleanly disables custom cursor when turned off
      applyCursorAttributesToDocument('wameed-mini', profile.cursorCaps, false);
      expect(dataset.cursorEnabled).toBe('false');

      // Verify CSS restricts custom cursor strictly inside fine-pointer desktop media queries
      const indexCss = readProjectTextFile('src/index.css');
      expect(indexCss).toContain('@media (pointer: fine) and (hover: hover) and (min-width: 768px)');
      expect(indexCss).toContain('[data-cursor-enabled="true"][data-cursor-style="wameed-mini"]');
      expect(indexCss).toContain('[data-cursor-enabled="true"][data-cursor-style="ethereal-orb"]');
      expect(indexCss).toContain('[data-cursor-enabled="true"][data-cursor-style="precision-dot"]');
      expect(indexCss).toContain('[data-cursor-enabled="true"][data-cursor-style="soft-ring"]');

      const modalHtml = renderToString(
        React.createElement(AppearanceModal, {
          isOpen: true,
          appearance: DEFAULT_APPEARANCE,
          isDarkMode: true,
          initialTab: 'appearance',
          onSelectPreset: () => {},
          onUpdateAppearance: () => {},
          onToggleLightDark: () => {},
          onReset: () => {},
          onClose: () => {},
        })
      );
      expect(modalHtml).toContain('data-testid="cursor-settings-panel"');
      expect(modalHtml).toContain('data-testid="appearance-cursor-wameed-mini"');
      expect(modalHtml).toContain('data-testid="appearance-cursor-soft-ring"');
    });
  });

  test('verifies Windows Portable EXE runtime, System Tray background mode settings UI, and CI build outputs', () => {
    withEmulatedUiEnvironment('windows', () => {
      expect(isDesktopElectronAvailable()).toBe(true);
      expect(detectClientRuntimeKind()).toBe('electron');

      // file:// Electron skips broken relative URLs and goes directly to cloud endpoints
      const endpoints = resolveApiEndpoints('/api/social/posts');
      expect(endpoints[0].startsWith('https://')).toBe(true);
      expect(endpoints.includes('/api/social/posts')).toBe(false);
      expect(endpoints.some((u) => u.includes('127.0.0.1'))).toBe(false);

      // Background Tray mode closes window to System Tray unless user chooses full_quit
      expect(
        resolveWindowCloseDecision({
          isQuitting: false,
          closeBehavior: 'background_tray',
          platform: 'win32',
          pendingSyncCount: 2,
          lowSpecMode: false,
        })
      ).toMatchObject({
        action: 'hide_to_tray',
        shouldFlushBeforeAction: true,
        shouldNotifyTray: true,
        preserveSession: true,
      });
      expect(
        resolveWindowCloseDecision({
          isQuitting: false,
          closeBehavior: 'full_quit',
          platform: 'win32',
        }).action
      ).toBe('quit');

      // OneDriveSettingsModal exposes Windows Background Mode & Quit App controls when running in Electron
      const settingsHtml = renderToString(
        React.createElement(OneDriveSettingsModal, {
          isOpen: true,
          settings: {
            excelFilename: 'reports.xlsx',
            alertsEnabled: true,
            dailyReminderEnabled: true,
            maxDelayMinutesThreshold: 15,
            approachingMinutesWindow: 5,
          },
          onClose: () => {},
          onSave: () => {},
          desktopBgSettings: DEFAULT_DESKTOP_BACKGROUND_SETTINGS,
        })
      );
      expect(settingsHtml).toContain('data-testid="desktop-background-mode-card"');
      expect(settingsHtml).toContain('data-testid="desktop-bg-tray-radio"');
      expect(settingsHtml).toContain('data-testid="desktop-bg-quit-radio"');
      expect(settingsHtml).toContain('data-testid="desktop-minimize-tray-checkbox"');
      expect(settingsHtml).toContain('data-testid="desktop-quit-fully-btn"');

      // Portable build config & main.cjs Portable paths + CI workflow checks
      const electronPkg = readProjectTextFile('desktop-electron/package.json');
      expect(electronPkg).toContain('"portable"');
      expect(electronPkg).toContain('${productName}-Portable-${arch}.${ext}');

      const electronMain = readProjectTextFile('desktop-electron/main.cjs');
      expect(electronMain).toContain('PORTABLE_EXECUTABLE_DIR');
      expect(electronMain).toContain('BalaghatTrackerData');
      expect(electronMain).toContain('new Tray(');
      expect(electronMain).toContain('quit-app-fully');

      const ciYaml = readProjectTextFile('.github/workflows/build-exe-apk.yml');
      expect(ciYaml).toContain('test -s release/BalaghatTracker-Setup-x64.exe');
      expect(ciYaml).toContain('test -s release/BalaghatTracker-Portable-x64.exe');

      // User Excel Sheet panel renders smoothly on 1400x880 Windows viewport
      const sheetHtml = renderToString(
        React.createElement(UserExcelSheetPanel, {
          workspace: {
            userKey: 'win_user',
            deviceId: 'win_dev',
            operatorName: 'م. سالم',
            operatorPhone: '0559988776',
            reports: INITIAL_SEED_REPORTS,
            customColumns: [],
          },
          lowSpecMode: false,
          localDeviceId: 'owner',
          directPulling: false,
          banBusy: false,
          isEn: false,
          onClose: () => {},
          onDirectPull: () => {},
          onExportExcel: () => {},
          onBanUser: () => {},
          onUnbanUser: () => {},
        })
      );
      expect(sheetHtml).toContain('data-testid="user-excel-sheet-panel"');
      expect(sheetHtml).toContain('15027062015550');

      // Direct Dashboard Login IPC proxy + file:// hash-safe routing check
      const preloadSource = readProjectTextFile('desktop-electron/preload.cjs');
      expect(electronMain).toContain("ipcMain.handle('backend-request'");
      expect(electronMain).toContain('isAllowedBackendRequestUrl');
      expect(preloadSource).toContain('backendRequest:');
    });
  });

  test('renders Direct Dashboard Login modal & preserves Electron file:// path during dashboard navigation', async () => {
    await withEmulatedUiEnvironment('windows', async ({ windowMock }) => {
      const { DashboardLoginModal } = await import('../../src/components/DashboardLoginModal');
      const { syncDashboardLocationBar } = await import('../../src/utils/dashboardAuth');

      const loginModalHtml = renderToString(
        React.createElement(DashboardLoginModal, {
          isOpen: true,
          isAlreadyAuthenticated: false,
          onClose: () => {},
          onOpenDashboard: () => {},
        })
      );
      expect(loginModalHtml).toContain('data-testid="dashboard-direct-login-modal"');
      expect(loginModalHtml).toContain('data-testid="dashboard-role-separation-notice"');
      expect(loginModalHtml).toContain('تسجيل الدخول للداشبورد');

      // Ensure file:// path is preserved instead of mutating pathname to '/'
      const fakeHistoryCalls: string[] = [];
      const mockWin = {
        ...windowMock,
        location: {
          protocol: 'file:',
          pathname: '/C:/BalaghatTracker/resources/app/dist/index.html',
          search: '',
          hash: '',
          href: 'file:///C:/BalaghatTracker/resources/app/dist/index.html',
        },
        history: {
          replaceState: (_s: unknown, _t: string, url: string) => {
            fakeHistoryCalls.push(url);
          },
        },
      };
      syncDashboardLocationBar(true, mockWin as never);
      expect(fakeHistoryCalls[0]).toBe('file:///C:/BalaghatTracker/resources/app/dist/index.html#dashboard');

      syncDashboardLocationBar(false, mockWin as never);
      expect(fakeHistoryCalls[1]).toBe('file:///C:/BalaghatTracker/resources/app/dist/index.html');
    });
  });

  test('encrypts dashboard/operator tokens via Electron safeStorage IPC without leaving plaintext copies in WebStorage', async () => {
    await withEmulatedUiEnvironmentAsync('windows', async ({ windowMock, localStorage }) => {
      const electronMain = readProjectTextFile('desktop-electron/main.cjs');
      expect(electronMain).toContain('safeStorage');
      expect(electronMain).toContain("'x-operator-token'");
      expect(electronMain).toContain("ipcMain.handle('secure-storage-get'");
      expect(electronMain).toContain("ipcMain.handle('secure-storage-set'");
      expect(electronMain).toContain("ipcMain.handle('secure-storage-delete'");

      const electronPreload = readProjectTextFile('desktop-electron/preload.cjs');
      expect(electronPreload).toContain('secureStorageGet:');
      expect(electronPreload).toContain('secureStorageSet:');
      expect(electronPreload).toContain('secureStorageDelete:');

      const vaultMap = new Map<string, string>();
      (windowMock as unknown as { electronPlatform: Record<string, unknown> }).electronPlatform = {
        isElectron: true,
        platform: 'win32',
        secureStorageGet: async (k: string) => vaultMap.get(k) ?? null,
        secureStorageSet: async (k: string, v: string) => {
          vaultMap.set(k, v);
          return true;
        },
        secureStorageDelete: async (k: string) => {
          vaultMap.delete(k);
          return true;
        },
      };

      const {
        deleteSecureToken,
        getSecureTokenSync,
        hydrateSecureTokenStorage,
        resetSecureTokenCacheForTests,
        setSecureToken,
      } = await import('../../src/utils/secureTokenStorage');

      resetSecureTokenCacheForTests();
      // Legacy plaintext key present before hydration gets migrated into vault and purged from localStorage
      localStorage.setItem('balaghat_owner_dashboard_session_v2', '{"token":"sess_legacy_plain_123456"}');
      await hydrateSecureTokenStorage(['balaghat_owner_dashboard_session_v2']);

      expect(getSecureTokenSync('balaghat_owner_dashboard_session_v2')).toContain('sess_legacy_plain_123456');
      expect(localStorage.getItem('balaghat_owner_dashboard_session_v2')).toBeNull();
      expect(vaultMap.get('balaghat_owner_dashboard_session_v2')).toContain('sess_legacy_plain_123456');

      setSecureToken('balaghat_operator_session_v1', 'op1.abc.def');
      expect(localStorage.getItem('balaghat_operator_session_v1')).toBeNull();
      expect(getSecureTokenSync('balaghat_operator_session_v1')).toBe('op1.abc.def');

      deleteSecureToken('balaghat_operator_session_v1');
      expect(getSecureTokenSync('balaghat_operator_session_v1')).toBeNull();
      resetSecureTokenCacheForTests();
    });
  });

  test('provides valid >=256x256 PNG & multi-resolution ICO icons for Windows electron-builder without CRLF corruption', async () => {
    const fs = await import('node:fs');
    const path = await import('node:path');

    const electronPkg = JSON.parse(readProjectTextFile('desktop-electron/package.json'));
    expect(electronPkg.build?.icon).toBe('assets/icon.ico');
    expect(electronPkg.build?.win?.icon).toBe('assets/icon.ico');
    expect(electronPkg.build?.nsis?.installerIcon).toBe('assets/icon.ico');
    expect(electronPkg.build?.nsis?.uninstallerIcon).toBe('assets/icon.ico');
    expect(electronPkg.build?.files).toContain('assets/**/*');

    // Validate PNG signature + IHDR dimensions (>= 256x256)
    const pngBuf = fs.readFileSync(path.join(process.cwd(), 'desktop-electron/assets/icon.png'));
    expect(pngBuf.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))).toBe(true);
    expect(pngBuf.subarray(12, 16).toString('ascii')).toBe('IHDR');
    const pngWidth = pngBuf.readUInt32BE(16);
    const pngHeight = pngBuf.readUInt32BE(20);
    expect(pngWidth).toBeGreaterThanOrEqual(256);
    expect(pngHeight).toBeGreaterThanOrEqual(256);

    // Validate multi-res ICO header + ensure intact 256x256 entry
    const icoBuf = fs.readFileSync(path.join(process.cwd(), 'desktop-electron/assets/icon.ico'));
    expect(icoBuf.readUInt16LE(0)).toBe(0);
    expect(icoBuf.readUInt16LE(2)).toBe(1);
    const entryCount = icoBuf.readUInt16LE(4);
    expect(entryCount).toBeGreaterThanOrEqual(5);

    let has256Entry = false;
    for (let i = 0; i < entryCount; i += 1) {
      const base = 6 + i * 16;
      const w = icoBuf.readUInt8(base) || 256;
      const h = icoBuf.readUInt8(base + 1) || 256;
      const size = icoBuf.readUInt32LE(base + 8);
      const offset = icoBuf.readUInt32LE(base + 12);
      expect(offset + size).toBeLessThanOrEqual(icoBuf.length);
      if (w >= 256 && h >= 256) {
        has256Entry = true;
        // 256x256 PNG entry inside ICO must start with intact PNG signature
        expect(icoBuf.subarray(offset, offset + 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))).toBe(true);
      }
    }
    expect(has256Entry).toBe(true);

    const gitAttributes = readProjectTextFile('.gitattributes');
    expect(gitAttributes).toContain('*.png binary');
    expect(gitAttributes).toContain('*.ico binary');
  });
});

