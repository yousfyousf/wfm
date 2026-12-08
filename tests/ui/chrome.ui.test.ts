import React from 'react';
import { renderToString } from 'react-dom/server';
import { describe, expect, test } from 'vitest';
import { AppearanceModal, AppearanceTriggerButton } from '../../src/components/AppearanceModal';
import { FlameCharacter } from '../../src/components/FlameCharacter';
import { InAppAssistant } from '../../src/components/InAppAssistant';
import { DEFAULT_APPEARANCE } from '../../src/utils/appearance';
import { AVATAR_PRESETS, resetCompanionPreferences } from '../../src/utils/companionConfig';
import {
  CUSTOM_CURSOR_OPTIONS,
  applyCursorAttributesToDocument,
  isCustomCursorSupportedRuntime,
} from '../../src/utils/cursor';
import {
  COMPANION_TOUR_DESTINATIONS,
  buildOnboardingGreetingText,
  getDefaultFlamePosition,
  getResponsiveCompanionSize,
  snapFlamePositionToSideEdge,
} from '../../src/utils/inAppAssistantLogic';
import { getAppDownloadLinks, isStandaloneApp } from '../../src/utils/runtimeEnv';
import { readProjectTextFile, withEmulatedUiEnvironment } from './uiTestHarness';

describe('UI Environment [Chrome Desktop Browser — 1440x900]', () => {
  test('renders full web navigation bar, consolidated Settings trigger, and /api download routes', () => {
    withEmulatedUiEnvironment('chrome', ({ windowMock }) => {
      expect(isStandaloneApp(windowMock as never)).toBe(false);
      const links = getAppDownloadLinks(windowMock as never);
      expect(links.external).toBe(false);
      expect(links.exe).toBe('/api/download-exe');
      expect(links.apk).toBe('/api/download-apk');

      const triggerHtml = renderToString(
        React.createElement(AppearanceTriggerButton, {
          appearance: DEFAULT_APPEARANCE,
          onClick: () => {},
          testId: 'header-appearance-btn',
        })
      );
      expect(triggerHtml).toContain('data-testid="header-appearance-btn"');
      expect(triggerHtml).toContain('الإعدادات');

      const appSource = readProjectTextFile('src/App.tsx');
      expect(appSource).toContain('data-testid="header-system-brand-title"');
      expect(appSource).toContain('data-testid="bottom-nav-bar"');
      expect(appSource).toContain('data-testid="nav-workspace-btn"');
      expect(appSource).toContain('data-testid="nav-community-group"');
    });
  });

  test('renders attached Wameed PNG sprite at desktop size (88px) without old teardrop vector', () => {
    withEmulatedUiEnvironment('chrome', ({ profile }) => {
      const desktopSize = getResponsiveCompanionSize(profile.viewport.width, false);
      expect(desktopSize).toBe(88);

      const html = renderToString(
        React.createElement(FlameCharacter, {
          archetype: 'wameed',
          state: 'idle',
          size: desktopSize,
          accentColor: '#0ea5e9',
          isDark: true,
          language: 'ar',
          showStatusBadge: true,
        })
      );

      expect(html).toContain('data-testid="companion-avatar-image"');
      expect(html).toContain('wameed_ethereal_avatar.png');
      expect(html).toContain('data-sprite-mode="attached-png"');
      expect(html).toContain('width="88" height="88"');
      expect(html).not.toContain('data-testid="companion-flame-body"');
      expect(html).toContain('data-testid="companion-light-stream-right"');
    });
  });

  test('enforces left/right edge-snap on center drags and provides interactive onboarding tour + nickname prompt', () => {
    withEmulatedUiEnvironment('chrome', ({ profile }) => {
      resetCompanionPreferences();
      const size = getResponsiveCompanionSize(profile.viewport.width, false);

      // Dragging toward center of 1440x900 viewport snaps cleanly to nearest horizontal edge
      const leftSnap = snapFlamePositionToSideEdge(580, 400, profile.viewport.width, profile.viewport.height, size);
      expect(leftSnap.x).toBe(18);

      const rightSnap = snapFlamePositionToSideEdge(860, 400, profile.viewport.width, profile.viewport.height, size);
      expect(rightSnap.x).toBe(profile.viewport.width - size - 18);

      const defaultPos = getDefaultFlamePosition(profile.viewport.width, profile.viewport.height, true, size);
      expect(defaultPos.x).toBe(18);

      const greeting = buildOnboardingGreetingText('ar', 'وميض', '');
      expect(greeting).toContain('بماذا نناديك؟');
      expect(greeting).toContain('اسمك إيه؟');
      expect(COMPANION_TOUR_DESTINATIONS.length).toBeGreaterThanOrEqual(5);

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
    });
  });

  test('supports desktop Cursor Settings panel and full Avatar Presets gallery inside AppearanceModal', () => {
    withEmulatedUiEnvironment('chrome', ({ profile, dataset }) => {
      expect(isCustomCursorSupportedRuntime(profile.cursorCaps)).toBe(true);

      for (const option of CUSTOM_CURSOR_OPTIONS) {
        applyCursorAttributesToDocument(option.id, profile.cursorCaps, true);
        expect(dataset.cursorStyle).toBe(option.id);
        expect(dataset.cursorEnabled).toBe(option.id === 'system' ? 'false' : 'true');
      }

      const appearanceModalHtml = renderToString(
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
      expect(appearanceModalHtml).toContain('data-testid="cursor-settings-panel"');
      expect(appearanceModalHtml).toContain('data-testid="cursor-enabled-toggle"');

      const companionTabHtml = renderToString(
        React.createElement(AppearanceModal, {
          isOpen: true,
          appearance: DEFAULT_APPEARANCE,
          isDarkMode: true,
          initialTab: 'companion',
          onSelectPreset: () => {},
          onUpdateAppearance: () => {},
          onToggleLightDark: () => {},
          onReset: () => {},
          onClose: () => {},
        })
      );
      expect(companionTabHtml).toContain('data-testid="avatar-presets-gallery"');
      for (const preset of AVATAR_PRESETS) {
        expect(companionTabHtml).toContain(`data-testid="avatar-preset-${preset.id}"`);
      }
    });
  });
});
