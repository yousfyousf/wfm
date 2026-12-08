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
  clampFlamePosition,
  getDefaultFlamePosition,
  getResponsiveCompanionSize,
  loadCompanionOnboardingState,
  resetCompanionOnboardingState,
  saveCompanionOnboardingState,
  snapFlamePositionToSideEdge,
} from '../../src/utils/inAppAssistantLogic';
import {
  DEFAULT_OPERATOR_PROFILE,
  STORAGE_OPERATOR_PROFILE_KEY,
  loadOperatorProfile,
  saveOperatorProfile,
} from '../../src/utils/operatorProfile';
import { GITHUB_RELEASES_URL, getAppDownloadLinks, isStandaloneApp } from '../../src/utils/runtimeEnv';
import { readProjectTextFile, withEmulatedUiEnvironment } from './uiTestHarness';

describe('UI Environment [Android Mobile Touch / Capacitor APK WebView — 390x844]', () => {
  test('never renders fake desktop custom cursor on Android phones, touch tablets, or Capacitor APK', () => {
    withEmulatedUiEnvironment('android', ({ profile, dataset }) => {
      // Narrow touch phone (390x844)
      expect(isCustomCursorSupportedRuntime(profile.cursorCaps)).toBe(false);
      applyCursorAttributesToDocument('wameed-mini', profile.cursorCaps, true);
      expect(dataset.cursorEnabled).toBe('false');

      // Wide Android tablet with pointer:fine UA spoof must STILL stay disabled on Android
      expect(
        isCustomCursorSupportedRuntime({
          ...profile.cursorCaps,
          viewportWidth: 1280,
          hasFinePointer: true,
          canHover: true,
          isTouchOnly: false,
          isCapacitorNative: false,
        })
      ).toBe(false);

      // CSS explicitly neutralizes custom cursor whenever coarse pointer, no hover, or narrow viewport matches
      const indexCss = readProjectTextFile('src/index.css');
      expect(indexCss).toContain('@media (pointer: coarse), (hover: none), (max-width: 767px)');
      expect(indexCss).toContain('cursor: auto !important');

      // Cursor panel inside mobile Settings acknowledges touch exclusion
      const settingsHtml = renderToString(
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
      expect(settingsHtml).toContain('مُتجاهَل تلقائياً على شاشات اللمس والأندرويد');
    });
  });

  test('renders mobile-sized Wameed (62px), clears two-row mobile header, and snaps cleanly to side edges', () => {
    withEmulatedUiEnvironment('android', ({ profile }) => {
      resetCompanionPreferences();
      const mobileSize = getResponsiveCompanionSize(profile.viewport.width, false);
      expect(mobileSize).toBe(62);

      const flameHtml = renderToString(
        React.createElement(FlameCharacter, {
          archetype: 'wameed',
          state: 'idle',
          size: mobileSize,
          accentColor: '#0ea5e9',
          isDark: true,
          language: 'ar',
        })
      );
      expect(flameHtml).toContain('data-testid="companion-avatar-image"');
      expect(flameHtml).toContain('width="62" height="62"');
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
      expect(assistantHtml).toContain('width:62px;height:62px');

      // Top clamp on 390px keeps companion clear of mobile two-row navigation header (y >= 124)
      const topClamped = clampFlamePosition(20, 10, profile.viewport.width, profile.viewport.height, mobileSize);
      expect(topClamped.y).toBeGreaterThanOrEqual(124);

      // Dragging near screen center snaps to left (10) or right (390 - 62 - 10 = 318)
      const leftSnap = snapFlamePositionToSideEdge(140, 420, profile.viewport.width, profile.viewport.height, mobileSize);
      expect(leftSnap.x).toBe(10);

      const rightSnap = snapFlamePositionToSideEdge(250, 420, profile.viewport.width, profile.viewport.height, mobileSize);
      expect(rightSnap.x).toBe(390 - 62 - 10);

      const defaultPos = getDefaultFlamePosition(profile.viewport.width, profile.viewport.height, true, mobileSize);
      expect(defaultPos.x).toBe(10);
    });
  });

  test('preserves standalone Capacitor session state, Android WebView setup, and profile/onboarding persistence', () => {
    withEmulatedUiEnvironment('android', ({ windowMock, localStorage }) => {
      expect(isStandaloneApp(windowMock as never)).toBe(true);
      const links = getAppDownloadLinks(windowMock as never);
      expect(links.external).toBe(true);
      expect(links.apk).toBe(GITHUB_RELEASES_URL);

      // Session / Operator profile persistence inside APK WebView localStorage
      saveOperatorProfile({
        ...DEFAULT_OPERATOR_PROFILE,
        name: 'أحمد الميداني',
        phone: '0551234567',
        hasCompletedOnboarding: true,
        hideSplashOnStartup: true,
      });
      const loadedProfile = loadOperatorProfile();
      expect(loadedProfile.name).toBe('أحمد الميداني');
      expect(loadedProfile.hasCompletedOnboarding).toBe(true);
      expect(localStorage.getItem(STORAGE_OPERATOR_PROFILE_KEY)).toBeTruthy();

      // Companion onboarding state persists cleanly across reloads on Android
      resetCompanionOnboardingState();
      expect(loadCompanionOnboardingState().completed).toBe(false);
      saveCompanionOnboardingState({ completed: true, skipped: false });
      expect(loadCompanionOnboardingState().completed).toBe(true);
      resetCompanionOnboardingState();

      // Verify Android WebView viewport/RTL script rules remain enforced
      const androidConfigScript = readProjectTextFile('mobile-android/scripts/configure-android.mjs');
      expect(androidConfigScript).toContain("ensureAttribute('application', 'android:supportsRtl', 'true')");
      expect(androidConfigScript).toContain('setUseWideViewPort(true)');
    });
  });
});
