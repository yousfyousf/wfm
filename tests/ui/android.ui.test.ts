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
import { InternalChatView } from '../../src/components/InternalChatView';
import { OneDriveSettingsModal } from '../../src/components/OneDriveSettingsModal';
import { PostsFeedView } from '../../src/components/PostsFeedView';
import { UserExcelSheetPanel } from '../../src/components/UserExcelSheetPanel';
import {
  DEFAULT_ANDROID_BACKGROUND_SETTINGS,
  createInitialAndroidBackgroundRuntimeState,
  executeAndroidBoundedPauseFlush,
  executeAndroidResumeSyncCycle,
  isAndroidCapacitorRuntime,
} from '../../src/utils/androidBackgroundSync';
import {
  DEFAULT_OPERATOR_PROFILE,
  STORAGE_OPERATOR_PROFILE_KEY,
  loadOperatorProfile,
  saveOperatorProfile,
} from '../../src/utils/operatorProfile';
import { INITIAL_SEED_REPORTS } from '../../src/utils/reportLogic';
import { GITHUB_RELEASES_URL, getAppDownloadLinks, isStandaloneApp } from '../../src/utils/runtimeEnv';
import { detectClientRuntimeKind, resolveApiEndpoints } from '../../src/utils/telemetrySync';
import { USER_SHEET_LOW_SPEC_PAGE_SIZE, paginateUserSheetRows } from '../../src/utils/userExcelSheetLogic';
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
          currentVersion: '2.0.27',
          language: 'ar',
          isVisible: true,
        })
      );
      expect(assistantHtml).toContain('data-testid="in-app-assistant-toggle-btn"');
      expect(assistantHtml).toContain('width:62px;height:62px');

      // Top clamp on 390px keeps companion clear of mobile wrapped navigation header (y >= 168)
      const topClamped = clampFlamePosition(20, 10, profile.viewport.width, profile.viewport.height, mobileSize);
      expect(topClamped.y).toBeGreaterThanOrEqual(168);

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

  test('routes APK social/sync traffic cleanly to cloud HTTPS, renders Posts/Chat & Low-Spec UserSheet, and verifies Android CI build', () => {
    withEmulatedUiEnvironment('android', () => {
      expect(detectClientRuntimeKind()).toBe('capacitor');
      const postEndpoints = resolveApiEndpoints('/api/social/posts');
      expect(postEndpoints[0].startsWith('https://')).toBe(true);
      expect(postEndpoints.includes('/api/social/posts')).toBe(false);
      expect(postEndpoints.some((u) => u.includes('127.0.0.1') || u.startsWith('http://'))).toBe(false);

      const androidProfile = {
        ...DEFAULT_OPERATOR_PROFILE,
        name: 'أحمد الميداني',
        phone: '0551234567',
        hasCompletedOnboarding: true,
        hideSplashOnStartup: true,
      };

      // Posts & Chat render cleanly on 390x844 mobile WebView
      const postsHtml = renderToString(
        React.createElement(PostsFeedView, {
          operatorProfile: androidProfile,
          isOwner: false,
        })
      );
      expect(postsHtml).toContain('textarea');

      const chatHtml = renderToString(
        React.createElement(InternalChatView, {
          operatorProfile: androidProfile,
        })
      );
      expect(chatHtml.length).toBeGreaterThan(100);

      // Low-Spec UserExcelSheetPanel caps page size to 50 rows & renders without backdrop-blur lag
      const samplePng =
        'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==';
      const paged = paginateUserSheetRows(
        Array.from({ length: 70 }, (_, i) => ({
          ...INITIAL_SEED_REPORTS[0],
          id: `mob-${i}`,
        })),
        1,
        true
      );
      expect(paged.pageSize).toBe(USER_SHEET_LOW_SPEC_PAGE_SIZE);
      expect(paged.visibleRows.length).toBe(50);

      const mobileSheetHtml = renderToString(
        React.createElement(UserExcelSheetPanel, {
          workspace: {
            userKey: 'mob_user',
            deviceId: 'mob_dev',
            operatorName: 'أحمد الميداني',
            operatorPhone: '0551234567',
            reports: [{ ...INITIAL_SEED_REPORTS[0], beforeImageDataUrl: samplePng, beforeImageName: 'قبل.jpg' }],
            customColumns: [],
          },
          lowSpecMode: true,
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
      expect(mobileSheetHtml).toContain('data-testid="user-excel-sheet-panel"');
      expect(mobileSheetHtml).not.toContain('backdrop-blur');
      expect(mobileSheetHtml).toContain('قبل.jpg');

      // Android CapacitorHttp + CI APK verification
      const capConfig = readProjectTextFile('mobile-android/capacitor.config.json');
      expect(capConfig).toContain('"CapacitorHttp"');
      expect(capConfig).toContain('"enabled": true');

      const ciYaml = readProjectTextFile('.github/workflows/build-exe-apk.yml');
      expect(ciYaml).toContain('test -s ../out/BalaghatTracker-Android.apk');
      expect(ciYaml).toContain('androidBackgroundSync.test.ts');
    });
  });

  test('renders Android Background & Resume Sync settings card and handles pause/resume/network-restore cleanly', async () => {
    await withEmulatedUiEnvironment('android', async ({ windowMock }) => {
      expect(isAndroidCapacitorRuntime(windowMock as never)).toBe(true);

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
          androidBgSettings: { ...DEFAULT_ANDROID_BACKGROUND_SETTINGS, lowSpecMode: true },
          onClose: () => {},
          onSave: () => {},
        })
      );
      expect(settingsHtml).toContain('data-testid="android-background-sync-card"');
      expect(settingsHtml).toContain('data-testid="android-bg-resume-checkbox"');
      expect(settingsHtml).toContain('data-testid="android-bg-pause-flush-checkbox"');
      expect(settingsHtml).toContain('data-testid="android-bg-pull-delta-checkbox"');
      expect(settingsHtml).toContain('نشط على الأندرويد');

      const androidConfigScript = readProjectTextFile('mobile-android/scripts/configure-android.mjs');
      expect(androidConfigScript).toContain('android.permission.ACCESS_NETWORK_STATE');

      let indicatorResetCount = 0;
      const pauseOutcome = await executeAndroidBoundedPauseFlush({
        settings: { ...DEFAULT_ANDROID_BACKGROUND_SETTINGS, lowSpecMode: true },
        isOnline: false,
        pendingCount: 2,
        flushOutbox: async () => true,
        onGuaranteeUiReset: () => {
          indicatorResetCount += 1;
        },
      });
      expect(pauseOutcome.uiResetApplied).toBe(true);
      expect(indicatorResetCount).toBe(1);

      let resumedFlush = false;
      const resumeOutcome = await executeAndroidResumeSyncCycle({
        reason: 'network_restored',
        isOnline: true,
        hasPendingOutbox: true,
        settings: { ...DEFAULT_ANDROID_BACKGROUND_SETTINGS, lowSpecMode: true },
        state: createInitialAndroidBackgroundRuntimeState(),
        operatorName: 'فهد الجنوبي',
        operatorPhone: '0559876543',
        flushOutbox: async () => {
          resumedFlush = true;
          return true;
        },
        pullAccountDelta: async ({ accountKey }) => {
          expect(accountKey).toContain('966559876543');
          return { ok: true, addedCount: 2, updatedCount: 0 };
        },
        onGuaranteeUiReset: () => {
          indicatorResetCount += 1;
        },
      });
      expect(resumeOutcome.executed).toBe(true);
      expect(resumedFlush).toBe(true);
      expect(resumeOutcome.addedCount).toBe(2);
      expect(resumeOutcome.nextState.status).toBe('synced');
      expect(indicatorResetCount).toBe(2);
    });
  });

  test('renders Direct Dashboard Login modal & Settings access card on Android WebView and revalidates session on Capacitor resume', async () => {
    await withEmulatedUiEnvironment('android', async ({ windowMock }) => {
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
      expect(loginModalHtml).toContain('data-testid="direct-login-mode-otp"');
      expect(loginModalHtml).not.toContain('data-testid="direct-login-mode-request"');

      const settingsWithDashboardHtml = renderToString(
        React.createElement(OneDriveSettingsModal, {
          isOpen: true,
          settings: {
            excelFilename: 'balaghat.xlsx',
            alertsEnabled: true,
            dailyReminderEnabled: true,
            maxDelayMinutesThreshold: 15,
            approachingMinutesWindow: 5,
          },
          androidBgSettings: { ...DEFAULT_ANDROID_BACKGROUND_SETTINGS, lowSpecMode: true },
          isDashboardAuthenticated: false,
          onOpenDashboardLogin: () => {},
          onClose: () => {},
          onSave: () => {},
        })
      );
      expect(settingsWithDashboardHtml).toContain('data-testid="settings-dashboard-access-card"');
      expect(settingsWithDashboardHtml).toContain('data-testid="settings-dashboard-login-btn"');

      // Capacitor uses capacitor:// or https://localhost: preserve index.html asset base and use #dashboard hash
      const capHistoryCalls: string[] = [];
      const mockCapWin = {
        ...windowMock,
        location: {
          protocol: 'capacitor:',
          pathname: '/index.html',
          search: '',
          hash: '',
          href: 'capacitor://localhost/index.html',
        },
        history: {
          replaceState: (_s: unknown, _t: string, url: string) => {
            capHistoryCalls.push(url);
          },
        },
      };
      syncDashboardLocationBar(true, mockCapWin as never);
      expect(capHistoryCalls[0]).toBe('capacitor://localhost/index.html#dashboard');
      syncDashboardLocationBar(false, mockCapWin as never);
      expect(capHistoryCalls[1]).toBe('capacitor://localhost/index.html');

      const appSource = readProjectTextFile('src/App.tsx');
      expect(appSource).toContain('checkDashboardServerSession');
      expect(appSource).toContain('dashboardLoginModalOpen');
    });
  });

  test('enforces HTTPS-only Capacitor transport and usesCleartextTraffic=false by default in Android builds', () => {
    withEmulatedUiEnvironment('android', () => {
      const capConfigRaw = readProjectTextFile('mobile-android/capacitor.config.json');
      const capConfig = JSON.parse(capConfigRaw) as {
        server?: { cleartext?: boolean; androidScheme?: string };
        android?: { allowMixedContent?: boolean };
      };
      expect(capConfig.server?.androidScheme).toBe('https');
      expect(capConfig.server?.cleartext).toBeUndefined();
      expect(capConfig.android?.allowMixedContent).toBe(false);

      const configureScript = readProjectTextFile('mobile-android/scripts/configure-android.mjs');
      expect(configureScript).toContain("Boolean(options?.allowCleartextDev) || process.env.CAPACITOR_DEV_CLEARTEXT === 'true'");
      expect(configureScript).toContain("allowCleartext ? 'true' : 'false'");
    });
  });

  test('renders anchored Android custom role=listbox location autocomplete in Flowmeter mode & keeps locations template-scoped', async () => {
    await withEmulatedUiEnvironment('android', async () => {
      const { ReportForm } = await import('../../src/components/ReportForm');

      const formHtml = renderToString(
        React.createElement(ReportForm, {
          draft: {
            contractor: 'الخريف',
            reportType: 'تسرب عداد',
            location: 'الغزالة',
            workOrder: 'FM-101',
            operationDate: '12-12-2026',
            operationStartTime: '08:00',
            whatsappReceivedTime: '',
            assignmentDate: '12-12-2026',
            assignmentTime: '08:05',
            reportIssue: '',
            assignmentIssue: '',
            beforeImageDataUrl: '',
            beforeImageName: '',
            afterImageDataUrl: '',
            afterImageName: '',
            customValues: {},
          },
          editingId: null,
          knownLocations: ['الغزالة', 'الحائط'],
          alertSettings: {
            alertsEnabled: true,
            maxDelayMinutesThreshold: 15,
            approachingMinutesWindow: 5,
            criticalAudioAlertsEnabled: false,
            criticalAlertSoundType: 'soft_ping',
            criticalRepeatEnabled: false,
            alertAudioVolume: 0.5,
          },
          validationErrors: [],
          isFlowmeterMode: true,
          onChange: () => {},
          onSubmit: () => {},
          onReset: () => {},
        })
      );

      expect(formHtml).toContain('data-testid="flowmeter-entry-form"');
      expect(formHtml).toContain('id="field-location"');
      expect(formHtml).toContain('role="combobox"');
      expect(formHtml).toContain('aria-controls="field-location-listbox"');

      const reportFormSource = readProjectTextFile('src/components/ReportForm.tsx');
      expect(reportFormSource).toContain('listboxTestId="location-suggestions-listbox"');
      expect(readProjectTextFile('src/components/SuggestionInput.tsx')).toContain('window.visualViewport');
      expect(reportFormSource).toContain('scrollIntoView');

      const activeViewSource = readProjectTextFile('src/components/ActiveTemplateInspectionView.tsx');
      expect(activeViewSource).toContain('GAZALA_WATER_LOCATIONS.forEach((loc) => set.add(loc))');
      expect(activeViewSource).toContain('loadManagedFlowmeterLocations');
      expect(activeViewSource).toContain('else if (!Array.isArray(tpl.sampleRows) || tpl.sampleRows.length === 0)');
    });
  });
});

