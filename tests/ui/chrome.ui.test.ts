import React from 'react';
import { renderToString } from 'react-dom/server';
import { describe, expect, test } from 'vitest';
import { AppearanceModal, AppearanceTriggerButton } from '../../src/components/AppearanceModal';
import { BulkEditModal } from '../../src/components/BulkEditModal';
import { DashboardLoginModal } from '../../src/components/DashboardLoginModal';
import { FlameCharacter } from '../../src/components/FlameCharacter';
import { InAppAssistant } from '../../src/components/InAppAssistant';
import { OneDriveSettingsModal } from '../../src/components/OneDriveSettingsModal';
import { ProgramCustomizerModal } from '../../src/components/ProgramCustomizerModal';
import { ReportsTable } from '../../src/components/ReportsTable';
import { DEFAULT_APPEARANCE } from '../../src/utils/appearance';
import { DEFAULT_EXCEL_STYLE_CONFIG } from '../../src/utils/excelStyleConfig';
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
      // Community opens directly into its sidebar shell (posts/Shorts/chat/
      // notes/games); no separate dropdown menu, Sudoku lives in games.
      expect(appSource).not.toContain('nav-community-dropdown-menu');
      const postsFeedSource = readProjectTextFile('src/components/PostsFeedView.tsx');
      expect(postsFeedSource).toContain('data-testid="community-side-nav"');
      expect(postsFeedSource).toContain('community-games-section');
      // All five games (incl. Sudoku) live in the games menu component.
      const gamesSource = readProjectTextFile('src/components/CommunityGames.tsx');
      expect(gamesSource).toContain('data-testid="community-games-menu"');
      expect(gamesSource).toContain('data-testid="nav-sudoku-btn"');
      for (const id of ['memory', 'snake', 'guess-number', 'guess-word', 'sudoku']) {
        expect(gamesSource).toContain(`id: '${id}'`);
      }
      expect(appSource).not.toContain('data-testid="header-program-customizer-btn"');
      expect(appSource).not.toContain('data-testid="header-sudoku-btn"');
      expect(appSource).not.toContain('data-testid="header-excel-style-btn"');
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
          currentVersion: '2.0.27',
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

      // 1) ComprehensiveAnalyticsView exposes template selector with multiple isolated workspaces, search, modes & glassmorphism
      const analyticsHtml = renderToString(
        React.createElement(ComprehensiveAnalyticsView, {
          reports: INITIAL_SEED_REPORTS,
          selectedMonth: '11-2026',
          lowSpecMode: false,
          templateOptions: [
            { id: 'workspace_main', name: 'لوحة البلاغات الرئيسية', reports: INITIAL_SEED_REPORTS },
            { id: 'tpl_pump', name: 'كميات الضخ', reports: [] },
          ],
        })
      );
      expect(analyticsHtml).toContain('data-testid="analysis-template-selector-card"');
      expect(analyticsHtml).toContain('data-testid="analysis-template-selector-select"');
      expect(analyticsHtml).toContain('data-testid="analysis-template-search-input"');
      expect(analyticsHtml).toContain('data-testid="analysis-mode-switcher"');
      expect(analyticsHtml).toContain('data-glass-enhanced="true"');
      expect(analyticsHtml).toContain('data-testid="analytics-template-transition-container"');
      expect(analyticsHtml).toContain('لوحة البلاغات الرئيسية');
      expect(analyticsHtml).toContain('كميات الضخ');

      const lowSpecAnalyticsHtml = renderToString(
        React.createElement(ComprehensiveAnalyticsView, {
          reports: INITIAL_SEED_REPORTS,
          selectedMonth: '11-2026',
          lowSpecMode: true,
          templateOptions: [
            { id: 'workspace_main', name: 'لوحة البلاغات الرئيسية', reports: INITIAL_SEED_REPORTS },
          ],
        })
      );
      expect(lowSpecAnalyticsHtml).toContain('data-low-spec="true"');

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

  test('renders Direct Dashboard Login inside Gear Settings & OneDriveSettings without cluttering top header', () => {
    withEmulatedUiEnvironment('chrome', () => {
      const appSource = readProjectTextFile('src/App.tsx');
      expect(appSource).not.toContain('data-testid="header-dashboard-login-btn"');
      expect(appSource).not.toContain('data-testid="background-update-status"');
      expect(appSource).toContain('data-testid="app-header-version-badge"');
      expect(appSource).toContain('<DashboardLoginModal');
      expect(appSource).toContain('isOwner={isDashboardOwnerVerified}');

      const gearToolsHtml = renderToString(
        React.createElement(AppearanceModal, {
          isOpen: true,
          appearance: DEFAULT_APPEARANCE,
          isDarkMode: true,
          initialTab: 'tools',
          onSelectPreset: () => {},
          onUpdateAppearance: () => {},
          onToggleLightDark: () => {},
          onReset: () => {},
          onClose: () => {},
          onOpenDashboardLogin: () => {},
          onOpenProgramCustomizer: () => {},
          onOpenExcelStyle: () => {},
          isDashboardOwnerVerified: false,
        })
      );
      expect(gearToolsHtml).toContain('data-testid="settings-modal-dashboard-login-btn"');
      expect(gearToolsHtml).toContain('data-testid="settings-modal-program-customizer-btn"');
      // Excel formatting lives only in its own tab, not in Settings.
      expect(gearToolsHtml).not.toContain('data-testid="settings-modal-excel-style-btn"');
      expect(gearToolsHtml).not.toContain('settings-excel-formatting-group');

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
      expect(unauthModalHtml).not.toContain('data-testid="direct-login-mode-request"');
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

  test('specializes ComprehensiveAnalyticsView for Flowmeter templates and uses official Blue Shield logo on pinned welcome post', () => {
    withEmulatedUiEnvironment('chrome', () => {
      const flowmeterReports = [
        {
          ...INITIAL_SEED_REPORTS[0],
          id: 'fm_1',
          sequenceNumber: 1,
          operationDate: '11-11-2026',
          monthYear: '11-2026',
          location: 'الغزالة',
          workOrder: 'FM-1',
          customValues: { flowmeter_reading: '100' },
        },
        {
          ...INITIAL_SEED_REPORTS[0],
          id: 'fm_2',
          sequenceNumber: 2,
          operationDate: '12-11-2026',
          monthYear: '11-2026',
          location: 'الغزالة',
          workOrder: 'FM-2',
          customValues: { flowmeter_reading: '150' },
        },
        {
          ...INITIAL_SEED_REPORTS[0],
          id: 'fm_3',
          sequenceNumber: 3,
          operationDate: '13-11-2026',
          monthYear: '11-2026',
          location: 'الغزالة',
          workOrder: 'FM-3',
          customValues: { flowmeter_reading: '' },
        },
      ];

      const flowmeterAnalyticsHtml = renderToString(
        React.createElement(ComprehensiveAnalyticsView, {
          reports: flowmeterReports,
          selectedMonth: '11-2026',
          lowSpecMode: false,
          templateOptions: [
            {
              id: 'tpl_ghazala_water',
              name: 'كمية المياه الموزعة بالغزالة',
              reports: flowmeterReports,
              programName: 'كمية المياه الموزعة بالغزالة',
              category: 'water_flowmeter',
              isFlowmeterMode: true,
              customColumns: [
                { id: 'flowmeter_reading', name: 'قراءة العداد', type: 'number' },
              ],
            },
          ],
        })
      );

      expect(flowmeterAnalyticsHtml).toContain('data-analytics-mode="flowmeter"');
      expect(flowmeterAnalyticsHtml).toContain('data-testid="flowmeter-analytics-section"');
      expect(flowmeterAnalyticsHtml).toContain('data-testid="flowmeter-analytics-kpi-strip"');
      expect(flowmeterAnalyticsHtml).toContain('data-testid="flowmeter-location-analytics-panel"');
      expect(flowmeterAnalyticsHtml).toContain('data-testid="flowmeter-timeline-analytics-panel"');
      expect(flowmeterAnalyticsHtml).not.toContain('data-testid="contractor-inspector-panel"');
      expect(flowmeterAnalyticsHtml).not.toContain('data-testid="analytics-by-type-panel"');

      // Pinned welcome post uses official Blue Shield logo (BrandLogoIcon shield) instead of "إن" initials
      const postsFeedSource = readProjectTextFile('src/components/PostsFeedView.tsx');
      expect(postsFeedSource).toContain("post.authorKey === 'system_admin' || post.id === 'post_system_welcome_pinned_v1'");
      expect(postsFeedSource).toContain('data-testid="pinned-welcome-post-logo"');
      expect(postsFeedSource).toContain('<BrandLogoIcon iconId="shield"');
    });
  });

  test('renders BulkEditModal for 60 selected/filtered rows, quick-filter bulk buttons in ReportsTable, and Scratch Template Builder', () => {
    withEmulatedUiEnvironment('chrome', () => {
      const sixtyReports = Array.from({ length: 60 }, (_, idx) => ({
        ...INITIAL_SEED_REPORTS[0],
        id: `bulk_row_${idx + 1}`,
        sequenceNumber: idx + 1,
        workOrder: `WO-${5000 + idx}`,
        location: idx % 2 === 0 ? 'الغزالة' : 'الروضة',
      }));

      const bulkModalHtml = renderToString(
        React.createElement(BulkEditModal, {
          isOpen: true,
          targetRecords: sixtyReports,
          columnTitles: { الموقع: 'القرية / المدينة' },
          customColumns: [{ id: 'flowmeter_reading', name: 'قراءة العداد', type: 'number' }],
          hiddenColumns: ['المقاول', 'نوع البلاغ'],
          onApply: () => {},
          onClose: () => {},
        })
      );
      expect(bulkModalHtml).toContain('data-testid="bulk-edit-modal"');
      expect(bulkModalHtml).toContain('data-testid="bulk-edit-affected-count"');
      expect(bulkModalHtml).toContain('>60<');
      expect(bulkModalHtml).toContain('data-testid="bulk-edit-column-select"');
      expect(bulkModalHtml).toContain('القرية / المدينة');
      expect(bulkModalHtml).toContain('قراءة العداد');
      expect(bulkModalHtml).toContain('الغزالة');
      expect(bulkModalHtml).toContain('الروضة');
      expect(bulkModalHtml).toContain('data-testid="bulk-edit-apply-btn"');

      const tableHtml = renderToString(
        React.createElement(ReportsTable, {
          reports: sixtyReports,
          alertSettings: {
            alertsEnabled: true,
            maxDelayMinutesThreshold: 15,
            approachingMinutesWindow: 5,
          },
          months: ['11-2026'],
          selectedMonth: '11-2026',
          searchQuery: '',
          exportMode: 'selected_month',
          onMonthChange: () => {},
          onSearchChange: () => {},
          onExportModeChange: () => {},
          onEdit: () => {},
          onDelete: () => {},
          onExportExcel: () => {},
          onExportSummaryMonth: () => {},
          onImportExcel: () => {},
          onOpenPdfPreview: () => {},
          onOpenWhatsAppShare: () => {},
          onShareMonthExcel: () => {},
          onContractorFilterChange: () => {},
          onBulkUpdateReports: () => {},
          onUndoBulkEdit: () => {},
          canUndoBulkEdit: true,
        })
      );
      expect(tableHtml).toContain('data-testid="quick-filter-select-all-btn"');
      expect(tableHtml).toContain('data-testid="quick-filter-bulk-edit-btn"');
      expect(tableHtml).toContain('تعديل جماعي للمصفّى (60)');
      expect(tableHtml).toContain('data-testid="reports-bulk-edit-undo-btn"');
      expect(tableHtml).toContain('data-testid="dynamic-column-filter-group"');
      expect(tableHtml).toContain('data-testid="dynamic-filter-column-select"');
      expect(tableHtml).toContain('data-testid="dynamic-filter-value-select"');
      expect(tableHtml).toContain('data-testid="dynamic-filter-value-input"');
      expect(tableHtml).toContain('data-testid="dynamic-filter-add-btn"');
      expect(tableHtml).toContain('بحث شامل في جميع أعمدة وبيانات الجدول');
      expect(tableHtml).not.toContain('voice-search-btn');
      expect(tableHtml).not.toContain('البحث الصوتي');

      const customizerHtml = renderToString(
        React.createElement(ProgramCustomizerModal, {
          isOpen: true,
          programName: 'نظام المتابعة',
          columnTitles: {},
          customColumns: [],
          excelStyle: {
            ...DEFAULT_EXCEL_STYLE_CONFIG,
            presetId: 'formal',
            headerColor: '#1E3A5F',
            syncHeaderWithTheme: false,
            showGridlines: true,
            zebraStriping: true,
            freezeHeader: true,
            autoColumnWidth: true,
            includeSummaryRow: false,
          },
          analyticsPanels: [],
          onSaveProgramConfig: () => {},
          onApplySharedTemplate: () => {},
          onClose: () => {},
        })
      );
      expect(customizerHtml).toContain('data-testid="create-template-scratch-section"');
      expect(customizerHtml).toContain('data-testid="scratch-template-name-input"');
      expect(customizerHtml).toContain('data-testid="scratch-template-mode-select"');
      expect(customizerHtml).toContain('data-testid="scratch-create-apply-btn"');
    });
  });
});

