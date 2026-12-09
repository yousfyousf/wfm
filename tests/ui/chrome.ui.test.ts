import React from 'react';
import { renderToString } from 'react-dom/server';
import { describe, expect, test } from 'vitest';
import { AppearanceModal, AppearanceTriggerButton } from '../../src/components/AppearanceModal';
import { DashboardLoginModal } from '../../src/components/DashboardLoginModal';
import { FlameCharacter } from '../../src/components/FlameCharacter';
import { InAppAssistant } from '../../src/components/InAppAssistant';
import { OneDriveSettingsModal } from '../../src/components/OneDriveSettingsModal';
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
import { ComprehensiveAnalyticsView } from '../../src/components/ComprehensiveAnalyticsView';
import { UserExcelSheetPanel } from '../../src/components/UserExcelSheetPanel';
import {
  DEFAULT_COMPANION_PREFERENCES,
  playTypingKeySound,
  saveCompanionPreferences,
} from '../../src/utils/companionConfig';
import {
  bindRecordToAccount,
  buildCanonicalAccountKey,
  classifyIncomingReport,
  deduplicateRecordsStrict,
} from '../../src/utils/syncIdentityAndDedupe';
import {
  getAppDownloadLinks,
  isStandaloneApp,
} from '../../src/utils/runtimeEnv';
import { INITIAL_SEED_REPORTS } from '../../src/utils/reportLogic';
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

  test('enforces left/right edge-snap on center drags, typing feedback sound preferences, and reading duration controls', () => {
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

      // Typing sound helper safely handles Web Audio unavailability & muted states without throwing
      expect(() => playTypingKeySound(true)).not.toThrow();
      expect(() => playTypingKeySound(false)).not.toThrow();
      saveCompanionPreferences({ ...DEFAULT_COMPANION_PREFERENCES, typingSoundEnabled: true });

      const assistantSource = readProjectTextFile('src/components/InAppAssistant.tsx');
      expect(assistantSource).toContain('data-testid="assistant-typing-sound-toggle"');
      expect(assistantSource).toContain('data-testid="focus-reading-mode-toggle"');
      expect(assistantSource).toContain('playTypingKeySound(prefs.typingSoundEnabled)');
      expect(assistantSource).toContain("setTimeout(() => setCharacterSpeech(''), 3600)");

      const assistantHtml = renderToString(
        React.createElement(InAppAssistant, {
          reports: [],
          isOwner: false,
          currentVersion: '2.0.24',
          language: 'ar',
          isVisible: true,
        })
      );
      expect(assistantHtml).toContain('data-testid="in-app-assistant-toggle-btn"');
      expect(assistantHtml).toContain('width:88px;height:88px');
      resetCompanionPreferences();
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

  test('renders Analytics Template Selector & User Excel-Sheet Dashboard Panel with embedded images and strict (name+phone) dedupe', () => {
    withEmulatedUiEnvironment('chrome', () => {
      const samplePng =
        'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==';

      // 1) ComprehensiveAnalyticsView exposes template selector with multiple isolated workspaces
      const analyticsHtml = renderToString(
        React.createElement(ComprehensiveAnalyticsView, {
          reports: INITIAL_SEED_REPORTS,
          selectedMonth: '11-2026',
          templateOptions: [
            { id: 'workspace_main', name: 'لوحة البلاغات الرئيسية', reports: INITIAL_SEED_REPORTS },
            { id: 'tpl_pump', name: 'كميات الضخ', reports: [] },
          ],
        })
      );
      expect(analyticsHtml).toContain('data-testid="analysis-template-selector-card"');
      expect(analyticsHtml).toContain('data-testid="analysis-template-selector-select"');
      expect(analyticsHtml).toContain('لوحة البلاغات الرئيسية');
      expect(analyticsHtml).toContain('كميات الضخ');

      // 2) UserExcelSheetPanel renders Excel A/B/C headers, embedded image attachment badge, and template sheets
      const boundReport = bindRecordToAccount(
        { ...INITIAL_SEED_REPORTS[0], beforeImageDataUrl: samplePng, beforeImageName: 'صورة_مدمجة.jpg' },
        { operatorName: 'م. أحمد', operatorPhone: '0551234567' }
      );
      const userSheetHtml = renderToString(
        React.createElement(UserExcelSheetPanel, {
          workspace: {
            userKey: 'u_ahmed',
            deviceId: 'dev_1',
            operatorName: 'م. أحمد',
            operatorPhone: '0551234567',
            programName: 'نظام المتابعة',
            reports: [boundReport],
            customColumns: [],
            activityLogs: [],
          },
          lowSpecMode: false,
          localDeviceId: 'owner_dev',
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
      expect(userSheetHtml).toContain('data-testid="user-excel-sheet-panel"');
      expect(userSheetHtml).toContain('data-testid="user-excel-sheet-table"');
      expect(userSheetHtml).toContain('15027062015550');
      expect(userSheetHtml).toContain('0551234567');
      expect(userSheetHtml).toContain('صورة_مدمجة.jpg');

      // 3) Strict identity binding + duplicate prevention across IDs & sync
      expect(buildCanonicalAccountKey('م. أحمد', '٠٥٥١٢٣٤٥٦٧')).toBe(
        buildCanonicalAccountKey('م. أحمد', '0551234567')
      );
      const cls = classifyIncomingReport([boundReport], {
        ...boundReport,
        id: 'dup-id-99',
      });
      expect(cls.action).toBe('skip_exact_duplicate');
      expect(
        deduplicateRecordsStrict([boundReport, { ...boundReport, id: 'dup-id-99' }]).deduped.length
      ).toBe(1);

      // 4) GitHub Actions workflow runs web tests + lint + build verification
      const ciYaml = readProjectTextFile('.github/workflows/build-exe-apk.yml');
      expect(ciYaml).toContain('npm run test:ui');
      expect(ciYaml).toContain('npm run lint');
      expect(ciYaml).toContain('test -s dist/index.html');
    });
  });

  test('renders Direct Dashboard Login entry in App header & Settings modal with strict role isolation', () => {
    withEmulatedUiEnvironment('chrome', () => {
      const appSource = readProjectTextFile('src/App.tsx');
      expect(appSource).toContain('data-testid="header-dashboard-login-btn"');
      expect(appSource).toContain('<DashboardLoginModal');
      expect(appSource).toContain('isOwner={isDashboardOwnerVerified}');

      const unauthModalHtml = renderToString(
        React.createElement(DashboardLoginModal, {
          isOpen: true,
          isAlreadyAuthenticated: false,
          onClose: () => {},
          onOpenDashboard: () => {},
        })
      );
      expect(unauthModalHtml).toContain('data-testid="dashboard-direct-login-modal"');
      expect(unauthModalHtml).toContain('data-testid="dashboard-role-separation-notice"');
      expect(unauthModalHtml).toContain('data-testid="direct-login-mode-otp"');
      expect(unauthModalHtml).toContain('data-testid="direct-login-mode-request"');
      expect(unauthModalHtml).toContain('data-testid="direct-dashboard-email-input"');
      expect(unauthModalHtml).toContain('data-testid="dashboard-modal-open-full-guard-btn"');

      const authModalHtml = renderToString(
        React.createElement(DashboardLoginModal, {
          isOpen: true,
          isAlreadyAuthenticated: true,
          authenticatedEmail: 'youssef.i.ahmed.dev@gmail.com',
          onClose: () => {},
          onOpenDashboard: () => {},
          onLogout: () => {},
        })
      );
      expect(authModalHtml).toContain('data-testid="dashboard-already-authenticated-panel"');
      expect(authModalHtml).toContain('data-testid="dashboard-modal-enter-btn"');
      expect(authModalHtml).toContain('data-testid="dashboard-modal-logout-btn"');

      const settingsHtml = renderToString(
        React.createElement(OneDriveSettingsModal, {
          isOpen: true,
          settings: {
            excelFilename: 'balaghat.xlsx',
            alertsEnabled: true,
            dailyReminderEnabled: true,
            maxDelayMinutesThreshold: 15,
            approachingMinutesWindow: 5,
          },
          isDashboardAuthenticated: false,
          onOpenDashboardLogin: () => {},
          onClose: () => {},
          onSave: () => {},
        })
      );
      expect(settingsHtml).toContain('data-testid="settings-dashboard-access-card"');
      expect(settingsHtml).toContain('data-testid="settings-dashboard-status-badge"');
      expect(settingsHtml).toContain('data-testid="settings-dashboard-login-btn"');
    });
  });

  test('clears green infoMsg banner when submitting or failing OTP verification and hydrates session vault cleanly', () => {
    withEmulatedUiEnvironment('chrome', () => {
      const loginModalSource = readProjectTextFile('src/components/DashboardLoginModal.tsx');
      const modalVerifySlice = loginModalSource.slice(
        loginModalSource.indexOf('const handleVerifyOtp'),
        loginModalSource.indexOf('const handleSubmitRequest')
      );
      expect(modalVerifySlice).toContain('setInfoMsg(null)');
      expect(modalVerifySlice).toContain('setErrorMsg(');

      const ownerDashSource = readProjectTextFile('src/components/OwnerDashboardView.tsx');
      const dashVerifySlice = ownerDashSource.slice(
        ownerDashSource.indexOf('const handleVerifyOtp'),
        ownerDashSource.indexOf('const handleSubmitJoinRequest')
      );
      expect(dashVerifySlice).toContain('setInfoMsg(null)');
      expect(dashVerifySlice).toContain('setErrorMsg(');
      expect(ownerDashSource).toContain('await hydrateDashboardSessionVault()');
    });
  });
});

