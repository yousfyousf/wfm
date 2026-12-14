import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import React from 'react';
import { renderToString } from 'react-dom/server';
import { FlameCharacter, type FlameCharacterState } from './FlameCharacter';
import { InAppAssistant } from './InAppAssistant';
import { AppearanceModal, AppearanceTriggerButton } from './AppearanceModal';
import { CompanionMiniGames } from './CompanionMiniGames';
import { ReportsTable } from './ReportsTable';
import { PrintPdfReport } from './PrintPdfReport';
import { AlertsBanner } from './AlertsBanner';
import { OneDriveSettingsModal } from './OneDriveSettingsModal';
import {
  AVATAR_SHAPES,
  DAILY_COMPANION_TASKS,
  DEFAULT_COMPANION_PREFERENCES,
  resetCompanionPreferences,
  saveCompanionPreferences,
} from '../utils/companionConfig';
import { DEFAULT_APPEARANCE } from '../utils/appearance';
import {
  getFixedSystemBrandTitle,
  upsertAppliedTemplateTab,
} from '../utils/programProfile';

const ALL_MOODS: FlameCharacterState[] = [
  'idle',
  'hover',
  'thinking',
  'guiding',
  'success',
  'sleeping',
  'playing',
  'dancing',
  'hiding',
  'bored',
  'petting',
  'watering',
  'angry',
  'sparks',
  'flip',
  'humming',
  'story',
];

test('FlameCharacter renders living sculpted teardrop flame body, glowing side orbs, zero stick arms, and unique defs IDs', () => {
  for (const shape of AVATAR_SHAPES) {
    const html = renderToString(
      React.createElement(FlameCharacter, {
        archetype: shape.id,
        state: 'idle',
        size: 62,
        accentColor: '#0ea5e9',
        isDark: true,
        language: 'ar',
        showStatusBadge: true,
      })
    );

    assert.ok(html.includes('data-testid="companion-avatar-svg"'), `Missing SVG for ${shape.id}`);
    assert.ok(html.includes('data-testid="companion-side-orbs"'), `Missing glowing side orbs for ${shape.id}`);
    assert.ok(html.includes(`data-orbs-archetype="${shape.id}"`), `Missing orbs parity archetype for ${shape.id}`);
    assert.ok(html.includes('data-testid="companion-status-badge"'), `Missing status badge for ${shape.id}`);
    assert.ok(html.includes(`data-archetype="${shape.id}"`), `Missing archetype marker for ${shape.id}`);
    assert.ok(html.includes('width="62" height="62"'), `Zero dimensions for ${shape.id}`);
    assert.ok(html.includes('opacity:1'), `Hidden opacity for ${shape.id}`);
    assert.ok(!html.includes('stroke-width="6.2"'), 'Must not render legacy thick stick arms');
    assert.match(html, /id="charOuter-[^"]+"/);

    if (shape.id === 'wameed') {
      assert.ok(
        html.includes('data-testid="companion-avatar-image"'),
        'Wameed primary avatar must render the attached transparent PNG image'
      );
      assert.ok(
        html.includes('wameed_ethereal_avatar.png'),
        'Wameed must reference wameed_ethereal_avatar.png'
      );
      assert.ok(
        html.includes('data-sprite-mode="attached-png"'),
        'Wameed must report attached-png sprite mode'
      );
      assert.ok(
        !html.includes('data-testid="companion-flame-body"'),
        'Wameed must NOT render old vector teardrop behind the attached sprite'
      );
    } else {
      assert.ok(
        html.includes('data-testid="companion-flame-body"'),
        `Alternate shape ${shape.id} must render distinct vector body`
      );
    }
  }

  // Multiple avatars rendered together must have distinct <defs> IDs via useId()
  const dualHtml = renderToString(
    React.createElement(
      'div',
      null,
      React.createElement(FlameCharacter, { archetype: 'wameed', size: 62 }),
      React.createElement(FlameCharacter, { archetype: 'rased', size: 40 })
    )
  );
  const ids = [...dualHtml.matchAll(/id="(charOuter-[^"]+)"/g)].map((m) => m[1]);
  assert.equal(ids.length, 2);
  assert.notEqual(ids[0], ids[1]);
});

test('FlameCharacter renders rising hearts on petting and animated droplets on watering across normal and Low-Spec modes', () => {
  for (const lowSpecMode of [false, true]) {
    const petHtml = renderToString(
      React.createElement(FlameCharacter, {
        archetype: 'wameed',
        state: 'petting',
        size: 86,
        accentColor: '#0ea5e9',
        isDark: true,
        lowSpecMode,
        language: 'ar',
      })
    );
    assert.ok(petHtml.includes('data-testid="companion-pet-hearts"'));
    assert.ok(petHtml.includes('♥'));

    const waterHtml = renderToString(
      React.createElement(FlameCharacter, {
        archetype: 'rased',
        state: 'watering',
        size: 86,
        accentColor: '#0ea5e9',
        isDark: false,
        lowSpecMode,
        language: 'ar',
      })
    );
    assert.ok(waterHtml.includes('data-testid="companion-water-drops"'));
    assert.ok(waterHtml.includes('💧'));
  }
});

test('FlameCharacter speech bubble is transparent / background-free without solid card boxes', () => {
  for (const isDark of [true, false]) {
    const html = renderToString(
      React.createElement(FlameCharacter, {
        archetype: 'wameed',
        state: 'idle',
        size: 62,
        isDark,
        language: 'ar',
        showSpeechBubble: true,
        speechText: 'أهلاً بك يا بطل!',
      })
    );
    assert.ok(html.includes('data-testid="companion-speech-bubble"'));
    assert.ok(html.includes('data-bubble-style="transparent"'));
    assert.ok(html.includes('bg-transparent border-0 shadow-none'));
    assert.ok(!html.includes('bg-white/95'), 'Speech bubble must never render an opaque card box');
    assert.ok(!html.includes('backdrop-blur-md'), 'Speech bubble must stay background-free');
  }
});

test('FlameCharacter keeps visibility, glowing side orbs, and dimensions in Low-Spec Mode across ALL moods & shapes', () => {
  for (const shape of AVATAR_SHAPES) {
    for (const mood of ALL_MOODS) {
      const html = renderToString(
        React.createElement(FlameCharacter, {
          archetype: shape.id,
          state: mood,
          size: 62,
          lowSpecMode: true,
          isDark: true,
          language: 'ar',
        })
      );

      assert.ok(html.includes('data-testid="companion-avatar-svg"'));
      assert.ok(html.includes('data-testid="companion-side-orbs"'));
      assert.ok(html.includes(`data-orbs-state="${mood}"`));
      assert.ok(html.includes('data-low-spec="true"'));
      assert.ok(html.includes('width="62" height="62"'));
      assert.ok(html.includes('opacity:1'));
    }
  }

  const danceHtml = renderToString(
    React.createElement(FlameCharacter, { archetype: 'sharara', state: 'dancing', size: 62, lowSpecMode: true })
  );
  assert.ok(danceHtml.includes('♪'));

  const hideHtml = renderToString(
    React.createElement(FlameCharacter, { archetype: 'sukoon', state: 'hiding', size: 62, lowSpecMode: true })
  );
  assert.ok(hideHtml.includes('؟'));

  const sleepHtml = renderToString(
    React.createElement(FlameCharacter, { archetype: 'maidani', state: 'sleeping', size: 62, lowSpecMode: true })
  );
  assert.ok(sleepHtml.includes('Zzz'));

  const angryHtml = renderToString(
    React.createElement(FlameCharacter, { archetype: 'wameed', state: 'angry', size: 62, showStatusBadge: true })
  );
  assert.ok(angryHtml.includes('غاضب'));
});

test('InAppAssistant renders visible companion strictly for guiding/chat (no external games) above headers and hides cleanly when isVisible=false', () => {
  resetCompanionPreferences();
  const visibleHtml = renderToString(
    React.createElement(InAppAssistant, {
      reports: [],
      isOwner: false,
      currentVersion: '2.0.12',
      language: 'ar',
      lowSpecMode: false,
      isVisible: true,
    })
  );
  assert.ok(visibleHtml.includes('data-testid="in-app-assistant-toggle-btn"'));
  assert.ok(visibleHtml.includes('data-portal-mounted="true"'));
  assert.ok(visibleHtml.includes('data-testid="companion-avatar-svg"'));
  assert.ok(visibleHtml.includes('width:62px;height:62px'));
  // Disciplined z-index: 65 sits cleanly above Dashboard headers and z-60 drawers, below z-70+ dialogs
  assert.ok(visibleHtml.includes('z-index:65'), 'Floating companion must sit at z-index:65 above headers');
  assert.ok(!visibleHtml.includes('z-index:9999'));
  // External assistant must NEVER expose play/games/customize tabs or quick game buttons
  assert.ok(!visibleHtml.includes('assistant-tab-customize'));
  assert.ok(!visibleHtml.includes('assistant-tab-play'));
  assert.ok(!visibleHtml.includes('companion-pet-btn'));
  assert.ok(!visibleHtml.includes('minigame-tab-rps'));

  // Low-Spec mode still renders visibly
  const lowSpecHtml = renderToString(
    React.createElement(InAppAssistant, {
      reports: [],
      isOwner: false,
      currentVersion: '2.0.0',
      language: 'ar',
      lowSpecMode: true,
      isVisible: true,
    })
  );
  assert.ok(lowSpecHtml.includes('data-testid="companion-avatar-svg"'));
  assert.ok(lowSpecHtml.includes('data-low-spec="true"'));

  // Explicit hide turns off rendering cleanly without orphaned badge
  saveCompanionPreferences({ ...DEFAULT_COMPANION_PREFERENCES, isVisible: false });
  const hiddenHtml = renderToString(
    React.createElement(InAppAssistant, {
      reports: [],
      isOwner: false,
      currentVersion: '2.0.0',
      language: 'ar',
    })
  );
  assert.equal(hiddenHtml, '');

  resetCompanionPreferences();
});

test('CompanionMiniGames exposes all six interactions/mini-games including water play inside Friend stage', () => {
  assert.equal(DAILY_COMPANION_TASKS.length, 5);
  assert.ok(DAILY_COMPANION_TASKS.some((t) => t.id === 'water'));

  const html = renderToString(
    React.createElement(CompanionMiniGames, {
      language: 'ar',
      companionName: 'راصد',
      userNickname: 'يوسف',
      accentColor: '#0ea5e9',
      dailyTasksDone: ['water'],
      onPet: () => {},
      onHighFive: () => {},
      onDance: () => {},
      onWater: () => {},
      onGameRoundComplete: () => {},
    })
  );

  assert.ok(html.includes('data-testid="companion-pet-btn"'));
  assert.ok(html.includes('data-testid="companion-highfive-btn"'));
  assert.ok(html.includes('data-testid="companion-dance-btn"'));
  assert.ok(html.includes('data-testid="companion-water-btn"'));
  assert.ok(html.includes('data-testid="minigame-tab-ball"'));
  assert.ok(html.includes('data-testid="minigame-tab-rps"'));
  assert.ok(html.includes('data-testid="minigame-tab-which_hand"'));
  assert.ok(html.includes('data-testid="minigame-tab-catch_sparks"'));
  assert.ok(html.includes('data-testid="minigame-tab-peekaboo"'));
  assert.ok(html.includes('data-testid="minigame-tab-dance"'));
  assert.ok(html.includes('data-testid="minigame-tab-water"'));
  assert.ok(html.includes('data-testid="wameed-stage-actions"'));
  assert.ok(html.includes('data-testid="wameed-action-angry"'));
});

test('Top Settings trigger uses gear icon, Appearance tab holds Language & System Sync, and الصديق tab hosts live stage + mini-games', () => {
  resetCompanionPreferences();

  const triggerHtml = renderToString(
    React.createElement(AppearanceTriggerButton, {
      appearance: DEFAULT_APPEARANCE,
      onClick: () => {},
      testId: 'header-appearance-btn',
    })
  );
  assert.ok(triggerHtml.includes('data-testid="header-appearance-btn"'));
  assert.ok(triggerHtml.includes('الإعدادات'));

  const appearanceTabHtml = renderToString(
    React.createElement(AppearanceModal, {
      isOpen: true,
      appearance: DEFAULT_APPEARANCE,
      isDarkMode: true,
      initialTab: 'appearance',
      onSelectPreset: () => {},
      onUpdateAppearance: () => {},
      onToggleLightDark: () => {},
      onReset: () => {},
      onResetThemeToSystem: () => {},
      onClose: () => {},
    })
  );
  assert.ok(appearanceTabHtml.includes('data-testid="settings-language-section"'));
  assert.ok(appearanceTabHtml.includes('data-testid="settings-language-ar-btn"'));
  assert.ok(appearanceTabHtml.includes('data-testid="settings-language-en-btn"'));
  assert.ok(appearanceTabHtml.includes('data-testid="settings-reset-theme-system-btn"'));
  assert.ok(appearanceTabHtml.includes('data-testid="cursor-settings-panel"'));
  assert.ok(appearanceTabHtml.includes('data-testid="cursor-enabled-toggle"'));
  assert.ok(appearanceTabHtml.includes('data-testid="recheck-auto-low-spec-btn"'));
  assert.ok(appearanceTabHtml.includes('الصديق'));

  const autoLowSpecAppearanceHtml = renderToString(
    React.createElement(AppearanceModal, {
      isOpen: true,
      appearance: { ...DEFAULT_APPEARANCE, lowSpecMode: true, lowSpecModeSource: 'auto' },
      autoLowSpecEvaluation: {
        isLowSpec: true,
        reasons: ['low_fps'],
        summaryAr: 'تم تفعيل وضع الأجهزة الضعيفة تلقائياً بسبب انخفاض معدل الإطارات (28 FPS)',
        summaryEn: 'Auto Low-Spec Mode activated due to: low frame rate (28 FPS)',
      },
      isDarkMode: true,
      initialTab: 'appearance',
      onSelectPreset: () => {},
      onUpdateAppearance: () => {},
      onToggleLightDark: () => {},
      onReset: () => {},
      onClose: () => {},
    })
  );
  assert.ok(autoLowSpecAppearanceHtml.includes('data-testid="auto-low-spec-notice"'));
  assert.ok(autoLowSpecAppearanceHtml.includes('28 FPS'));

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
      onOpenAlertsBackupSettings: () => {},
      onOpenComposio: () => {},
      onOpenDataProtection: () => {},
      onOpenActivityLog: () => {},
    })
  );

  assert.ok(companionTabHtml.includes('data-testid="companion-settings-panel"'));
  assert.ok(companionTabHtml.includes('data-testid="avatar-presets-gallery"'));
  assert.ok(companionTabHtml.includes('data-testid="avatar-preset-wameed-ethereal"'));
  assert.ok(companionTabHtml.includes('data-testid="friend-live-stage"'));
  assert.ok(companionTabHtml.includes('data-testid="friend-interactions-section"'));
  assert.ok(companionTabHtml.includes('data-testid="companion-pet-btn"'));
  assert.ok(companionTabHtml.includes('data-testid="companion-water-btn"'));
  assert.ok(companionTabHtml.includes('data-testid="minigame-tab-rps"'));
  assert.ok(companionTabHtml.includes('data-testid="minigame-tab-water"'));
  assert.ok(companionTabHtml.includes('data-testid="preview-mood-petting"'));
  assert.ok(companionTabHtml.includes('data-testid="preview-mood-watering"'));
  assert.ok(companionTabHtml.includes('data-testid="companion-visible-toggle"'));
  assert.ok(companionTabHtml.includes('data-testid="companion-restore-default-pos-btn"'));
  assert.ok(companionTabHtml.includes('data-testid="toggle-custom-character-form-btn"'));
  assert.ok(companionTabHtml.includes('data-testid="companion-low-spec-quick-toggle"'));
  assert.ok(companionTabHtml.includes('data-testid="settings-tab-tools"'));
  for (const shape of AVATAR_SHAPES) {
    assert.ok(companionTabHtml.includes(`data-testid="select-character-${shape.id}"`));
    assert.ok(companionTabHtml.includes(`data-testid="select-avatar-shape-${shape.id}"`));
  }

  // Tools tab consolidates Alerts/Backup Settings, Composio, Data Protection, and Activity Log
  const toolsTabHtml = renderToString(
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
      onOpenAlertsBackupSettings: () => {},
      onOpenComposio: () => {},
      onOpenDataProtection: () => {},
      onOpenActivityLog: () => {},
      onLockAppNow: () => {},
      isAppLockEnabled: true,
      activityLogsCount: 3,
    })
  );

  assert.ok(toolsTabHtml.includes('data-testid="settings-tools-panel"'));
  assert.ok(toolsTabHtml.includes('data-testid="settings-modal-open-alerts-backup-btn"'));
  assert.ok(toolsTabHtml.includes('data-testid="settings-modal-open-composio-btn"'));
  assert.ok(toolsTabHtml.includes('data-testid="settings-modal-open-data-lock-btn"'));
  assert.ok(toolsTabHtml.includes('data-testid="settings-modal-open-activity-log-btn"'));
  assert.ok(toolsTabHtml.includes('data-testid="settings-modal-lock-now-btn"'));

  // Scattered controls must stay consolidated cleanly out of App header & workspace toolbar
  const appSource = fs.readFileSync(path.resolve(process.cwd(), 'src/App.tsx'), 'utf8');
  assert.ok(!appSource.includes('data-testid="open-data-lock-btn"'));
  assert.ok(!appSource.includes('data-testid="open-composio-btn"'));
  assert.ok(!appSource.includes('data-testid="open-settings-btn"'));
  assert.ok(!appSource.includes('data-testid="activity-log-btn"'));
  assert.ok(!appSource.includes('<LanguageSwitchButton'));
  assert.ok(!appSource.includes('data-testid="theme-toggle-btn"'));
  assert.ok(!appSource.includes('data-testid="lock-app-now-btn"'));
});

test('Top system brand stays permanently fixed on «نظام المتابعة» and added templates appear beside «لوحة البلاغات» in lower nav bar', () => {
  assert.equal(getFixedSystemBrandTitle('ar'), 'نظام المتابعة');
  assert.equal(getFixedSystemBrandTitle('en'), 'Follow-Up System');

  // Adding a new template appends it safely as a navigation tab without duplicates
  const firstAdd = upsertAppliedTemplateTab([], {
    id: 'pumping_1',
    name: 'نظام مراقبة كميات الضخ والتشغيل',
    programName: 'نظام مراقبة كميات الضخ والتشغيل',
  });
  assert.equal(firstAdd.tabs.length, 1);
  assert.equal(firstAdd.tabs[0].name, 'نظام مراقبة كميات الضخ والتشغيل');

  // Adding another template preserves the first alongside it; updating same template updates in place
  const duplicateAdd = upsertAppliedTemplateTab(firstAdd.tabs, {
    id: 'pumping_1',
    name: 'نظام مراقبة كميات الضخ والتشغيل',
    programName: 'نظام مراقبة كميات الضخ والتشغيل',
  });
  assert.equal(duplicateAdd.tabs.length, 1);

  const secondAdd = upsertAppliedTemplateTab(duplicateAdd.tabs, {
    id: 'levels_1',
    name: 'نظام مراقبة المناسيب والليفل',
    programName: 'نظام مراقبة المناسيب والليفل',
  });
  assert.equal(secondAdd.tabs.length, 2);

  // Verify App.tsx renders fixed header brand AND renders appliedTemplateTabs immediately beside nav-workspace-btn inside bottom-nav-bar
  const appSource = fs.readFileSync(path.resolve(process.cwd(), 'src/App.tsx'), 'utf8');
  assert.ok(appSource.includes('data-testid="header-system-brand-title"'));
  assert.ok(appSource.includes('getFixedSystemBrandTitle(language)'));
  assert.ok(appSource.includes('data-testid="bottom-nav-bar"'));

  const workspaceIdx = appSource.indexOf('data-testid="nav-workspace-btn"');
  const templateTabsIdx = appSource.indexOf('appliedTemplateTabs.map(');
  const analyticsIdx = appSource.indexOf("id: 'analytics'");
  assert.ok(workspaceIdx > 0 && templateTabsIdx > workspaceIdx && analyticsIdx > templateTabsIdx,
    'Added template tabs must render in the lower nav bar directly beside «لوحة البلاغات»');
});

test('ReportsTable supports Low-Spec Mode without animation stutter', () => {
  const tableHtml = renderToString(
    React.createElement(ReportsTable, {
      reports: [],
      alertSettings: {
        alertsEnabled: true,
        maxDelayMinutesThreshold: 15,
        approachingMinutesWindow: 5,
      },
      months: ['2026-12'],
      selectedMonth: '2026-12',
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
      lowSpecMode: true,
    })
  );

  assert.ok(tableHtml.includes('data-low-spec="true"'));
});

test('ReportsTable renders multi-select contractors trigger and advanced delay range sliders', () => {
  let contractorsPassed: string[] = [];
  let delayRangePassed: { min: number; max: number | null } = { min: 0, max: null };

  const tableHtml = renderToString(
    React.createElement(ReportsTable, {
      reports: [
        {
          id: 'rep-1',
          contractor: 'الخريف',
          reportType: 'تسرب عداد',
          location: 'حائل',
          workOrder: '15027062015550',
          operationDate: '10-12-2026',
          operationStartTime: '10:00',
          whatsappReceivedTime: '10:05',
          assignmentDate: '10-12-2026',
          assignmentTime: '10:25',
          reportIssue: 'كسر خط',
          assignmentDelayMinutes: 25,
          assignmentIssue: 'ازدحام مروري',
          beforeImageDataUrl: '',
          beforeImageName: '',
          afterImageDataUrl: '',
          afterImageName: '',
          monthYear: '12-2026',
          createdAt: new Date().toISOString(),
        },
      ],
      alertSettings: {
        alertsEnabled: true,
        maxDelayMinutesThreshold: 15,
        approachingMinutesWindow: 5,
      },
      months: ['12-2026'],
      selectedMonth: '12-2026',
      searchQuery: '',
      exportMode: 'selected_month',
      contractors: ['الخريف', 'اليمامة', 'أركاد'],
      selectedContractors: ['الخريف', 'اليمامة'],
      onSelectedContractorsChange: (c) => {
        contractorsPassed = c;
      },
      onContractorFilterChange: () => {},
      onDelayStatusFilterChange: () => {},
      onDelayRangeChange: (min, max) => {
        delayRangePassed = { min, max };
      },
      minDelayMinutes: 10,
      maxDelayMinutes: 45,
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
    })
  );

  // Verifies multi-select contractors trigger button & quick chips
  assert.ok(tableHtml.includes('data-testid="contractor-multiselect-btn"'), 'Must render contractor multi-select trigger');
  assert.ok(tableHtml.includes('data-testid="selected-contractor-chip-الخريف"'), 'Must render chip for selected contractor');
  assert.ok(tableHtml.includes('data-testid="filter-contractor-select"'), 'Accessible select remains present');

  // Verifies advanced delay range slider toggle
  assert.ok(tableHtml.includes('data-testid="toggle-delay-slider-btn"'), 'Must render toggle for delay range slider');
  assert.ok(tableHtml.includes('10 - 45د') || tableHtml.includes('10 - 45'), 'Must render active delay range indicator');
});

test('ReportsTable renders quick filtered cards PDF button with count badge and PrintPdfReport renders structured cards summary', () => {
  const sampleReports = [
    {
      id: 'pdf-rep-1',
      contractor: 'الخريف',
      reportType: 'تسرب عداد',
      location: 'حائل - حي النقرة',
      workOrder: '15027062018881',
      operationDate: '10-12-2026',
      operationStartTime: '10:00',
      whatsappReceivedTime: '10:05',
      assignmentDate: '10-12-2026',
      assignmentTime: '10:12',
      reportIssue: 'كسر عداد رئيسي',
      assignmentDelayMinutes: 12,
      assignmentIssue: '',
      beforeImageDataUrl: '',
      beforeImageName: '',
      afterImageDataUrl: '',
      afterImageName: '',
      monthYear: '12-2026',
      createdAt: '2026-12-10T10:12:00.000Z',
    },
    {
      id: 'pdf-rep-2',
      contractor: 'اليمامة',
      reportType: 'تبديل محبس',
      location: 'حائل - حي الشفاء',
      workOrder: '15027062018882',
      operationDate: '11-12-2026',
      operationStartTime: '11:00',
      whatsappReceivedTime: '11:05',
      assignmentDate: '11-12-2026',
      assignmentTime: '11:30',
      reportIssue: 'تلف محبس فرعي',
      assignmentDelayMinutes: 30,
      assignmentIssue: 'انشغال الفرقة',
      beforeImageDataUrl: '',
      beforeImageName: '',
      afterImageDataUrl: '',
      afterImageName: '',
      monthYear: '12-2026',
      createdAt: '2026-12-11T11:30:00.000Z',
    },
  ];

  const nonEmptyHeaderHtml = renderToString(
    React.createElement(ReportsTable, {
      reports: sampleReports,
      alertSettings: {
        alertsEnabled: true,
        maxDelayMinutesThreshold: 15,
        approachingMinutesWindow: 5,
      },
      months: ['12-2026'],
      selectedMonth: '12-2026',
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
      onExportFilteredCardsPdf: () => {},
      onOpenWhatsAppShare: () => {},
      onShareMonthExcel: () => {},
    })
  );

  assert.ok(nonEmptyHeaderHtml.includes('data-testid="export-filtered-cards-pdf-btn"'));
  assert.ok(nonEmptyHeaderHtml.includes('data-testid="export-filtered-cards-pdf-count"'));
  assert.ok(nonEmptyHeaderHtml.includes('>2<'));
  assert.ok(!nonEmptyHeaderHtml.includes('data-testid="export-filtered-cards-pdf-btn" disabled'));

  const emptyHeaderHtml = renderToString(
    React.createElement(ReportsTable, {
      reports: [],
      alertSettings: {
        alertsEnabled: true,
        maxDelayMinutesThreshold: 15,
        approachingMinutesWindow: 5,
      },
      months: ['12-2026'],
      selectedMonth: '12-2026',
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
      onExportFilteredCardsPdf: () => {},
      onOpenWhatsAppShare: () => {},
      onShareMonthExcel: () => {},
    })
  );

  assert.ok(emptyHeaderHtml.includes('data-testid="export-filtered-cards-pdf-btn"'));
  assert.ok(emptyHeaderHtml.includes('disabled'));

  const cardsPdfHtml = renderToString(
    React.createElement(PrintPdfReport, {
      isOpen: true,
      reports: sampleReports,
      customColumns: [],
      selectedMonth: '12-2026',
      maxDelayThreshold: 15,
      exportFormat: 'cards_summary',
      programName: 'نظام المتابعة الميداني',
      filterContext: {
        scopeLabel: '12-2026',
        selectedContractors: ['الخريف', 'اليمامة'],
        minDelayMinutes: 10,
        maxDelayMinutes: 45,
        maxDelayThreshold: 15,
      },
      onClose: () => {},
    })
  );

  assert.ok(cardsPdfHtml.includes('data-testid="cards-pdf-summary-sheet"'));
  assert.ok(cardsPdfHtml.includes('data-testid="cards-pdf-active-filters"'));
  assert.ok(cardsPdfHtml.includes('data-testid="cards-pdf-kpi-strip"'));
  assert.ok(cardsPdfHtml.includes('data-testid="cards-pdf-contractor-breakdown"'));
  assert.ok(cardsPdfHtml.includes('data-testid="cards-pdf-summary-grid"'));
  assert.ok(cardsPdfHtml.includes('15027062018881'));
  assert.ok(cardsPdfHtml.includes('15027062018882'));
  assert.ok(cardsPdfHtml.includes('نظام المتابعة الميداني'));
});

test('OneDriveSettingsModal & AlertsBanner expose critical delay audio profile controls, critical badge, and replay tone button', () => {
  const modalHtml = renderToString(
    React.createElement(OneDriveSettingsModal, {
      isOpen: true,
      settings: {
        excelFilename: 'reports.xlsx',
        alertsEnabled: true,
        dailyReminderEnabled: true,
        maxDelayMinutesThreshold: 15,
        approachingMinutesWindow: 5,
        criticalAudioAlertsEnabled: true,
        criticalAlertSoundType: 'critical_siren',
        criticalRepeatEnabled: true,
        alertAudioVolume: 0.9,
      },
      onClose: () => {},
      onSave: () => {},
    })
  );

  assert.ok(modalHtml.includes('data-testid="critical-audio-alerts-panel"'));
  assert.ok(modalHtml.includes('data-testid="critical-audio-enabled-checkbox"'));
  assert.ok(modalHtml.includes('data-testid="critical-alert-sound-select"'));
  assert.ok(modalHtml.includes('data-testid="alert-audio-volume-slider"'));
  assert.ok(modalHtml.includes('data-testid="test-critical-sound-btn"'));
  assert.ok(modalHtml.includes('data-testid="critical-repeat-checkbox"'));
  assert.ok(modalHtml.includes('critical_siren'));
  assert.ok(modalHtml.includes('critical_triple_pulse'));

  const bannerHtml = renderToString(
    React.createElement(AlertsBanner, {
      alerts: [
        {
          id: 'alert_crit_1',
          reportId: 'rep_crit_1',
          workOrder: '15027062019999',
          location: 'حائل - حي النقرة',
          kind: 'exceeded_delay',
          reportType: 'كسر في الشبكة',
          severity: 'exceeded',
          priority: 'high',
          soundType: 'critical_siren',
          soundEnabled: true,
          visualAlert: true,
          delayMinutes: 38,
          delayTier: 'critical_breach',
          title: 'تجاوز حد التأخير لبلاغ حرج',
          message: 'تجاوز البلاغ حد الإسناد 15 دقيقة (38 دقيقة).',
        },
      ],
      dismissedCount: 0,
      selectedMonth: '12-2026',
      maxDelayThreshold: 15,
      approachingWindow: 5,
      alertsEnabled: true,
      onFocusReport: () => {},
      onDismissAlert: () => {},
      onReplayAlertSound: () => {},
      onRestoreDismissed: () => {},
      onOpenSettings: () => {},
    })
  );

  assert.ok(bannerHtml.includes('data-testid="alert-critical-tier-badge"'));
  assert.ok(bannerHtml.includes('تجاوز حرج'));
  assert.ok(bannerHtml.includes('38 د'));
  assert.ok(bannerHtml.includes('data-testid="replay-alert-sound-btn"'));
});

test('Official Wameed PNG & Blue Shield icons keep intact binary headers, dimensions, and hidden-by-default companion state', () => {
  assert.equal(DEFAULT_COMPANION_PREFERENCES.isVisible, false);

  const readPngDimensions = (relPath: string) => {
    const buf = fs.readFileSync(path.resolve(process.cwd(), relPath));
    assert.ok(buf.length > 24, `${relPath} is unexpectedly small`);
    // Standard 8-byte PNG signature: 89 50 4E 47 0D 0A 1A 0A
    assert.deepEqual(
      Array.from(buf.subarray(0, 8)),
      [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a],
      `${relPath} must have intact PNG signature (no LF corruption)`
    );
    const width = buf.readUInt32BE(16);
    const height = buf.readUInt32BE(20);
    return { width, height, bytes: buf.length };
  };

  for (const wameedPath of [
    'src/assets/images/wameed_ethereal_avatar.png',
    'public/assets/wameed_ethereal_avatar.png',
  ]) {
    const dims = readPngDimensions(wameedPath);
    assert.ok(dims.width >= 256 && dims.height >= 256, `${wameedPath} dimensions too small: ${dims.width}x${dims.height}`);
  }

  const electronPng = readPngDimensions('desktop-electron/assets/icon.png');
  assert.equal(electronPng.width, 512);
  assert.equal(electronPng.height, 512);

  for (const icoPath of ['desktop-electron/assets/icon.ico', 'public/favicon.ico']) {
    const buf = fs.readFileSync(path.resolve(process.cwd(), icoPath));
    assert.equal(buf.readUInt16LE(0), 0, `${icoPath} reserved field must be 0`);
    assert.equal(buf.readUInt16LE(2), 1, `${icoPath} type must be 1 (ICO)`);
    assert.ok(buf.readUInt16LE(4) >= 1, `${icoPath} must contain at least one icon image`);
  }
});
