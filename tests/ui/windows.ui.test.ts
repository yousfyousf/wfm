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
import {
  GITHUB_RELEASES_URL,
  getAppDownloadLinks,
  isStandaloneApp,
} from '../../src/utils/runtimeEnv';
import { readProjectTextFile, withEmulatedUiEnvironment } from './uiTestHarness';

describe('UI Environment [Windows Desktop / Electron EXE / WebView2 — 1400x880]', () => {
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
          currentVersion: '2.0.19',
          language: 'ar',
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
});
