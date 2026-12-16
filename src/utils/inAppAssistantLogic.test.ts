import test from 'node:test';
import assert from 'node:assert/strict';
import {
  processAssistantQuery,
  AssistantContext,
  clampFlamePosition,
  snapFlamePositionToSideEdge,
  getDefaultFlamePosition,
  computeAssistantPanelPosition,
  computeGuideNearRectPosition,
  computeSmartFlamePosition,
  computeAutonomousWanderPosition,
  resolveValidSavedPosition,
  getCompanionLivingBubble,
  formatGreetingWithNickname,
  computeFlameBubblePlacement,
  getDanceReactionSpeech,
  getHidingReactionSpeech,
  getWaterReactionSpeech,
  getTimeOfDayGreeting,
  getResponsiveCompanionSize,
  COMPANION_TOUR_DESTINATIONS,
  loadCompanionOnboardingState,
  saveCompanionOnboardingState,
  resetCompanionOnboardingState,
  buildOnboardingGreetingText,
} from './inAppAssistantLogic';
import { ReportRecord } from './reportLogic';
import {
  getStoredAssistantName,
  setStoredAssistantName,
  DEFAULT_ASSISTANT_NAME_AR,
} from '../components/InAppAssistant';
import { resolveFlamePalette } from '../components/FlameCharacter';

const mockReports: ReportRecord[] = [
  {
    id: '1001',
    workOrder: 'WO-5544',
    contractor: 'شركة الكهرباء الوطنية',
    reportType: 'كهرباء',
    location: 'الرياض',
    operationDate: '2026-12-01',
    operationStartTime: '10:00',
    whatsappReceivedTime: '10:05',
    assignmentDate: '2026-12-01',
    assignmentTime: '10:10',
    reportIssue: 'انقطاع التيار الكهربائي في الموقع الرئيسي',
    assignmentDelayMinutes: 5,
    assignmentIssue: '',
    beforeImageDataUrl: '',
    beforeImageName: '',
    afterImageDataUrl: '',
    afterImageName: '',
    monthYear: '2026-12',
    createdAt: '2026-12-01T10:00:00Z',
  },
  {
    id: '1002',
    workOrder: 'WO-7788',
    contractor: 'مؤسسة المياه السريعة',
    reportType: 'مياه',
    location: 'جدة',
    operationDate: '2026-12-02',
    operationStartTime: '11:00',
    whatsappReceivedTime: '11:05',
    assignmentDate: '2026-12-02',
    assignmentTime: '11:30',
    reportIssue: 'تسرب مياه رئيسي',
    assignmentDelayMinutes: 25,
    assignmentIssue: 'ازدحام مروري',
    beforeImageDataUrl: '',
    beforeImageName: '',
    afterImageDataUrl: '',
    afterImageName: '',
    monthYear: '2026-12',
    createdAt: '2026-12-02T11:00:00Z',
  },
];

const mockOwnerContext: AssistantContext = {
  reports: mockReports,
  isOwner: true,
  currentVersion: '2.0.0',
  programName: 'نظام متابعة البلاغات',
};

const mockUserContext: AssistantContext = {
  reports: mockReports,
  isOwner: false,
  currentVersion: '2.0.0',
  programName: 'نظام مراقبة كميات الضخ',
};

test('processAssistantQuery handles empty query with dynamic programName and suggestions', () => {
  const res = processAssistantQuery('', mockOwnerContext);
  assert.ok(res.text.includes('نظام متابعة البلاغات'));
  assert.ok(Array.isArray(res.suggestionChips));
  assert.ok(res.suggestionChips!.length > 0);
  assert.ok(!res.text.includes('اضغط هنا'));

  const userRes = processAssistantQuery('', mockUserContext);
  assert.ok(userRes.text.includes('نظام مراقبة كميات الضخ'));
  assert.ok(!userRes.suggestionChips!.some((c) => c.includes('القوالب في الداش بورد')));
});

test('processAssistantQuery enforces owner-only firewall for Dashboard Templates, bans, and dual delete', () => {
  const ownerDel = processAssistantQuery('ما هي طريقتا الحذف؟', mockOwnerContext);
  assert.ok(ownerDel.text.includes('dashboard_only'));
  assert.ok(ownerDel.text.includes('dashboard_and_user'));

  const userDel = processAssistantQuery('ما هي طريقتا الحذف؟', mockUserContext);
  assert.ok(!userDel.text.includes('dashboard_only'));
  assert.ok(userDel.text.includes('الداش بورد'));

  const ownerTpl = processAssistantQuery('قسم القوالب', mockOwnerContext);
  assert.ok(ownerTpl.text.includes('القوالب'));

  const userTpl = processAssistantQuery('قسم القوالب', mockUserContext);
  assert.ok(userTpl.text.includes('مخصص حصرياً لصلاحيات الداش بورد'));
  assert.ok(!userTpl.suggestionChips?.includes('إدارة القوالب في الداش بورد'));
});

test('processAssistantQuery returns varied natural speech and avoids repetitive click-here phrasing', () => {
  const r1 = processAssistantQuery('تصدير إكسيل', { ...mockUserContext, turnCount: 0 });
  const r2 = processAssistantQuery('تصدير إكسيل', { ...mockUserContext, turnCount: 1 });
  assert.equal(r1.serviceAction?.actionKey, 'export_excel');
  assert.ok(!r1.text.includes('اضغط هنا'));
  assert.ok(!r2.text.includes('اضغط هنا'));
  assert.notEqual(r1.serviceAction?.actionPrompt, r2.serviceAction?.actionPrompt);

  const styleRes = processAssistantQuery('تخصيص شكل جدول الإكسيل', mockUserContext);
  assert.equal(styleRes.serviceAction?.actionKey, 'excel_style');

  const profileRes = processAssistantQuery('الملف الشخصي', mockUserContext);
  assert.equal(profileRes.serviceAction?.actionKey, 'open_profile');

  const chatRes = processAssistantQuery('المحادثات', mockUserContext);
  assert.equal(chatRes.serviceAction?.actionKey, 'open_chat');
});

test('processAssistantQuery searches and finds matching reports by ID, work order, or contractor', () => {
  const idRes = processAssistantQuery('بلاغ 1001', mockOwnerContext);
  assert.ok(idRes.text.includes('1001'));
  assert.ok(idRes.reportCards);
  assert.equal(idRes.reportCards!.length, 1);
  assert.equal(idRes.reportCards![0].workOrder, 'WO-5544');

  const contractorRes = processAssistantQuery('المياه', mockOwnerContext);
  assert.ok(contractorRes.text.includes('1002'));
  assert.ok(contractorRes.reportCards);
  assert.equal(contractorRes.reportCards![0].contractor, 'مؤسسة المياه السريعة');
});

test('processAssistantQuery handles unmatched report searches gracefully', () => {
  const res = processAssistantQuery('بلاغ 99999', mockOwnerContext);
  assert.ok(res.text.includes('99999'));
  assert.ok(Array.isArray(res.suggestionChips) && res.suggestionChips.length > 0);
});

test('Flame drag positioning helpers clamp within viewport bounds on desktop and mobile', () => {
  const clampedNegative = clampFlamePosition(-100, 10, 390, 844, 62);
  assert.ok(clampedNegative.x >= 8);
  assert.ok(clampedNegative.y >= 68);

  const clampedOverflow = clampFlamePosition(2000, 2000, 390, 844, 62);
  assert.ok(clampedOverflow.x <= 390 - 62 - 8);
  assert.ok(clampedOverflow.y <= 844 - 62 - 8);

  const defaultRtl = getDefaultFlamePosition(1280, 800, true, 62);
  const defaultLtr = getDefaultFlamePosition(1280, 800, false, 62);
  assert.ok(defaultRtl.x < defaultLtr.x);

  const panel = computeAssistantPanelPosition({ x: 1180, y: 700 }, 1280, 800, 420, 550, 62);
  assert.ok(panel.left >= 10);
  assert.ok(panel.left + panel.width <= 1270);
  assert.ok(panel.top >= 68);
  assert.ok(panel.top + panel.height <= 790);

  const guidePos = computeGuideNearRectPosition(
    { left: 600, top: 20, right: 648, bottom: 60, width: 48, height: 40 },
    1280,
    800,
    62
  );
  // Must stay within viewport and avoid overlapping the target button header area tightly
  assert.ok(guidePos.x >= 8 && guidePos.x <= 1280 - 62 - 8);
  assert.ok(guidePos.y >= 68);
});

test('custom assistant name stores, retrieves, and validates correctly', () => {
  setStoredAssistantName('مساعد البلاغات الميداني');
  assert.equal(getStoredAssistantName(), 'مساعد البلاغات الميداني');

  setStoredAssistantName('   ');
  assert.equal(getStoredAssistantName(), 'مساعد البلاغات الميداني');

  setStoredAssistantName(DEFAULT_ASSISTANT_NAME_AR);
  assert.equal(getStoredAssistantName(), DEFAULT_ASSISTANT_NAME_AR);
});

test('computeSmartFlamePosition avoids active inputs and open modals without mutating saved position', () => {
  const saved = { x: 40, y: 680 };

  const idle = computeSmartFlamePosition({
    preferredPos: saved,
    viewportWidth: 1280,
    viewportHeight: 800,
    isInputFocused: false,
    hasOpenModal: false,
    isRtl: true,
  });
  assert.equal(idle.isAvoidingOverlay, false);
  assert.deepEqual(idle.position, saved);

  const modalOpen = computeSmartFlamePosition({
    preferredPos: saved,
    viewportWidth: 1280,
    viewportHeight: 800,
    hasOpenModal: true,
    isRtl: true,
  });
  assert.equal(modalOpen.isAvoidingOverlay, true);
  assert.ok(modalOpen.position.y < 150);

  // If focused input sits right in upper-left corner, Flame parks on opposite upper-right corner
  const inputInLeftCorner = computeSmartFlamePosition({
    preferredPos: saved,
    viewportWidth: 1280,
    viewportHeight: 800,
    isInputFocused: true,
    activeInputRect: { left: 8, top: 68, right: 200, bottom: 150 },
    isRtl: true,
  });
  assert.equal(inputInLeftCorner.isAvoidingOverlay, true);
  assert.ok(inputInLeftCorner.position.x > 1000);
});

test('resolveFlamePalette harmonizes dark mode with cyan/blue electric palette while respecting explicit accents', () => {
  const darkDefault = resolveFlamePalette(undefined, true);
  assert.equal(darkDefault.flameOuter, '#0369a1');
  assert.equal(darkDefault.flameMid, '#0ea5e9');
  assert.equal(darkDefault.flameInner, '#7dd3fc');
  assert.equal(darkDefault.flameCore, '#f0f9ff');

  const emeraldTheme = resolveFlamePalette('#10b981', true);
  assert.equal(emeraldTheme.flameMid, '#10b981');

  const importRes = processAssistantQuery('استيراد قالب إكسيل', mockUserContext);
  assert.equal(importRes.serviceAction?.actionKey, 'program_customizer');
});

test('Companion personalization omits empty nickname, honors Interaction Ways, and bounds autonomous moves', () => {
  assert.equal(formatGreetingWithNickname('', 'ar'), 'أهلاً بك!');
  assert.equal(formatGreetingWithNickname('   ', 'en'), 'Hey there!');
  assert.equal(formatGreetingWithNickname('يوسف', 'ar'), 'أهلاً يا يوسف!');

  const practicalRes = processAssistantQuery('', {
    ...mockUserContext,
    userNickname: 'يوسف',
    interactionWay: 'practical_ops',
  });
  assert.ok(practicalRes.text.includes('يوسف'));
  assert.ok(!practicalRes.text.includes('اضغط هنا'));

  const quietBubble = getCompanionLivingBubble({
    lang: 'ar',
    way: 'quiet_edge',
    mood: 'idle',
    userNickname: 'يوسف',
    isOnline: true,
  });
  assert.equal(quietBubble, '');

  const sleepingBubble = getCompanionLivingBubble({
    lang: 'en',
    way: 'friendly_fun',
    mood: 'sleeping',
    userNickname: 'Youssef',
    isOnline: true,
  });
  assert.equal(sleepingBubble, '');

  const offlineBubble = getCompanionLivingBubble({
    lang: 'ar',
    way: 'friendly_fun',
    mood: 'idle',
    userNickname: '',
    isOnline: false,
  });
  assert.ok(offlineBubble.includes('الوضع المحلي'));
  assert.ok(!offlineBubble.includes('undefined'));

  const wanderPos = computeAutonomousWanderPosition({
    currentPos: { x: 10, y: 70 },
    viewportWidth: 390,
    viewportHeight: 844,
    mood: 'playing',
    seed: 5,
  });
  assert.ok(wanderPos.x >= 8 && wanderPos.x <= 390 - 62 - 8);
  assert.ok(wanderPos.y >= 68 && wanderPos.y <= 844 - 62 - 8);
});

test('non-owner workflow never promotes Owner Dashboard, and new mood bubbles render naturally', () => {
  const userWorkflow = processAssistantQuery('طريقة عمل النظام', mockUserContext);
  assert.ok(userWorkflow.workflowDiagram && userWorkflow.workflowDiagram.length === 4);
  assert.ok(
    !userWorkflow.workflowDiagram!.some(
      (s) => s.title.includes('داش بورد') || s.description.includes('داش بورد')
    )
  );

  const ownerWorkflow = processAssistantQuery('طريقة عمل النظام', mockOwnerContext);
  assert.ok(ownerWorkflow.workflowDiagram!.some((s) => s.title.includes('داش بورد')));

  const boredBubble = getCompanionLivingBubble({
    lang: 'ar',
    way: 'friendly_fun',
    mood: 'bored',
    userNickname: '',
    isOnline: true,
    seed: 0,
  });
  assert.ok(boredBubble.includes('لا شيء يحدث هنا'));

  const danceBubble = getDanceReactionSpeech('ar', 'friendly_fun', 'أحمد', 0);
  assert.ok(danceBubble.includes('أحمد'));
  assert.ok(danceBubble.includes('♪'));

  const hidingBubble = getHidingReactionSpeech('en', 'friendly_fun', '', 0);
  assert.ok(hidingBubble.includes('Peekaboo'));

  assert.ok(getTimeOfDayGreeting('ar', 'خالد', 9).includes('صباح الخير'));
  assert.ok(getTimeOfDayGreeting('en', 'Sam', 20).includes('Good evening'));

  assert.equal(computeFlameBubblePlacement(90), 'bottom');
  assert.equal(computeFlameBubblePlacement(300), 'top');

  // Auto-correction of corrupt / NaN / off-screen LocalStorage saved positions
  const badNan = resolveValidSavedPosition({ x: Number.NaN, y: 200 }, 1280, 800, true, 62);
  assert.equal(badNan.wasCorrected, true);
  assert.ok(Number.isFinite(badNan.position.x) && badNan.position.x >= 8);
  assert.ok(Number.isFinite(badNan.position.y) && badNan.position.y >= 68);

  const offscreen = resolveValidSavedPosition({ x: 9999, y: -50 }, 390, 844, false, 62);
  assert.equal(offscreen.wasCorrected, true);
  assert.ok(offscreen.position.x <= 390 - 62 - 8);
  assert.ok(offscreen.position.y >= 68);

  // Strict edge-snapping: saved positions snap cleanly to nearest left or right screen edge (never left centered)
  const leftSide = resolveValidSavedPosition({ x: 18, y: 220 }, 1280, 800, true, 62);
  assert.equal(leftSide.wasCorrected, false);
  assert.deepEqual(leftSide.position, { x: 18, y: 220 });

  const midToLeft = resolveValidSavedPosition({ x: 300, y: 220 }, 1280, 800, true, 62);
  assert.equal(midToLeft.wasCorrected, true);
  assert.deepEqual(midToLeft.position, { x: 18, y: 220 });

  const midToRight = resolveValidSavedPosition({ x: 900, y: 220 }, 1280, 800, true, 62);
  assert.equal(midToRight.wasCorrected, true);
  assert.deepEqual(midToRight.position, { x: 1280 - 62 - 18, y: 220 });
});

test('autoGuide triggers on location questions, panel stays compact, and water speech reacts cleanly', () => {
  const arLoc = processAssistantQuery('أين زر تصدير إكسيل؟', mockUserContext);
  assert.equal(arLoc.serviceAction?.actionKey, 'export_excel');
  assert.equal(arLoc.autoGuide, true);

  const enLoc = processAssistantQuery('where is settings button', {
    ...mockUserContext,
    language: 'en',
  });
  assert.equal(enLoc.serviceAction?.actionKey, 'change_theme');
  assert.equal(enLoc.autoGuide, true);

  const compactPanel = computeAssistantPanelPosition({ x: 40, y: 500 }, 1280, 800);
  assert.ok(compactPanel.width <= 340, 'Default external assistant width must remain compact');
  assert.ok(compactPanel.height <= Math.round(800 * 0.65), 'Default external assistant height must remain compact');

  const arWater = getWaterReactionSpeech('ar', 'friendly_fun', '', 0);
  assert.ok(arWater.length > 0 && !arWater.includes('undefined'));
  const enWater = getWaterReactionSpeech('en', 'friendly_fun', 'Youssef', 1);
  assert.ok(enWater.includes('Youssef'));
});

test('getResponsiveCompanionSize scales up cleanly on Windows/Desktop while remaining compact on Android/mobile', () => {
  assert.equal(getResponsiveCompanionSize(390, false), 62);
  assert.equal(getResponsiveCompanionSize(767, false), 62);
  assert.equal(getResponsiveCompanionSize(820, false), 76);
  assert.equal(getResponsiveCompanionSize(900, true), 88);
  assert.equal(getResponsiveCompanionSize(1440, false), 88);
  assert.equal(getResponsiveCompanionSize(0, false), 62);

  const desktopSize = getResponsiveCompanionSize(1440, true);
  const desktopDefault = getDefaultFlamePosition(1440, 900, true, desktopSize);
  assert.ok(desktopDefault.x >= 18);
  assert.ok(desktopDefault.y >= 72);
  assert.ok(desktopDefault.y <= 900 - desktopSize - 24);
});

test('snapFlamePositionToSideEdge prevents companion from ever staying parked at center of viewport', () => {
  // Dragging directly to horizontal center on 1440px desktop snaps strictly to left or right edge
  const centerSnap = snapFlamePositionToSideEdge(680, 400, 1440, 900, 88);
  assert.equal(centerSnap.x === 18 || centerSnap.x === 1440 - 88 - 18, true);

  const mobileRightSnap = snapFlamePositionToSideEdge(250, 380, 390, 844, 62);
  assert.equal(mobileRightSnap.x, 390 - 62 - 10);
});

test('Onboarding tour destinations, friendly nickname prompt, and skip/complete persistence work properly', () => {
  assert.ok(COMPANION_TOUR_DESTINATIONS.length >= 5);
  assert.ok(COMPANION_TOUR_DESTINATIONS.some((d) => d.id === 'workspace'));
  assert.ok(COMPANION_TOUR_DESTINATIONS.some((d) => d.id === 'settings'));

  const freshPrompt = buildOnboardingGreetingText('ar', 'وميض', '');
  assert.ok(freshPrompt.includes('بماذا نناديك؟'));
  assert.ok(freshPrompt.includes('اسمك إيه؟'));

  const namedPrompt = buildOnboardingGreetingText('ar', 'وميض', 'يوسف');
  assert.ok(namedPrompt.includes('يوسف'));

  resetCompanionOnboardingState();
  assert.equal(loadCompanionOnboardingState().completed, false);

  const saved = saveCompanionOnboardingState({ completed: true, skipped: true });
  assert.equal(saved.completed, true);
  assert.equal(saved.skipped, true);
  assert.equal(loadCompanionOnboardingState().completed, true);
  resetCompanionOnboardingState();
});

test('Mobile 390x844 layout keeps companion and speech bubble strictly below wrapped header/community nav bar', () => {
  const clamped = clampFlamePosition(10, 40, 390, 844, 62, 174);
  assert.ok(clamped.y >= 174);

  const focusedSmart = computeSmartFlamePosition({
    preferredPos: { x: 10, y: 740 },
    viewportWidth: 390,
    viewportHeight: 844,
    flameSize: 62,
    isInputFocused: true,
    isRtl: true,
    minTopClearance: 174,
  });
  assert.equal(focusedSmart.isAvoidingOverlay, true);
  assert.ok(focusedSmart.position.y >= 174);

  // Bubble should flip below when Wameed sits close to the header boundary so the speech bubble never climbs over "المجتمع · المحادثات"
  assert.equal(computeFlameBubblePlacement(180, 132, 174), 'bottom');
  assert.equal(computeFlameBubblePlacement(420, 132, 174), 'top');
});



test('assistant answers contextual stats from real reports without inventing numbers', () => {
  const res = processAssistantQuery('ملخص البلاغات', mockUserContext);
  assert.equal(res.intentId, 'stats');
  assert.ok(res.text.includes('إجمالي البلاغات: 2'));
  assert.ok(res.text.includes('المتأخرة'));
  assert.ok(res.text.includes('1'));
  assert.equal(res.serviceAction?.actionKey, 'view_analytics');

  const empty = processAssistantQuery('كم بلاغ عندي؟', {
    ...mockUserContext,
    reports: [],
  });
  assert.ok(empty.text.includes('لا توجد بلاغات'));
});

test('assistant delayed intent returns worst cards and a filter action', () => {
  const res = processAssistantQuery('البلاغات المتأخرة', mockUserContext);
  assert.equal(res.intentId, 'delayed');
  assert.equal(res.reportCards?.length, 1);
  assert.equal(res.reportCards?.[0].id, '1002');
  assert.equal(res.serviceAction?.actionKey, 'show_delayed');

  const top = processAssistantQuery('أعلى منطقة؟', mockUserContext);
  assert.equal(top.intentId, 'top');
  assert.ok(top.text.includes('من أصل 2'));
});

test('assistant understands flowmeter, import, images, formatting, community', () => {
  assert.equal(
    processAssistantQuery('كيف يعمل قالب الفلوميتر؟', mockUserContext).intentId,
    'flowmeter'
  );
  assert.equal(
    processAssistantQuery('القوالب الكودية', mockUserContext).intentId,
    'flowmeter'
  );
  const imp = processAssistantQuery('استيراد Excel', mockUserContext);
  assert.equal(imp.serviceAction?.actionKey, 'import_excel');
  const img = processAssistantQuery('صور Excel العائمة تكبر مع الخلية؟', mockUserContext);
  assert.equal(img.intentId, 'excel_images');
  assert.ok(img.text.includes('twoCellAnchor'));
  const fmt = processAssistantQuery('تنسيق Excel والحدود والطباعة', mockUserContext);
  assert.equal(fmt.serviceAction?.actionKey, 'excel_style');
  assert.equal(
    processAssistantQuery('ما هو المجتمع؟', mockUserContext).serviceAction?.actionKey,
    'open_posts'
  );
  const dash = processAssistantQuery('ما هو الداش بورد؟', mockUserContext);
  assert.equal(dash.intentId, 'dashboard');
  assert.equal(dash.serviceAction, undefined);
});

test('assistant never deletes directly and follows up on previous intent', () => {
  const del = processAssistantQuery('احذف بلاغ 1001', mockOwnerContext);
  assert.equal(del.intentId, 'delete_guard');
  assert.equal(del.serviceAction, undefined);
  assert.ok(del.text.includes('تأكيد') || del.text.includes('أكّد'));

  const more = processAssistantQuery('كمّل', {
    ...mockUserContext,
    lastIntentId: 'flowmeter',
  });
  assert.ok(more.text.includes('الكمية اليومية'));
});

test('assistant normalization handles Arabic variants and digits', () => {
  const res = processAssistantQuery('بَلاغ ١٠٠١', mockOwnerContext);
  assert.ok(res.reportCards?.some((r) => r.id === '1001'));
  const greet = processAssistantQuery('مرحباً', mockUserContext);
  assert.equal(greet.intentId, 'greeting');
  assert.ok(greet.text.includes('2 بلاغ'));
  const en = processAssistantQuery('how many reports do I have?', {
    ...mockUserContext,
    language: 'en',
  });
  assert.equal(en.intentId, 'stats');
  assert.ok(en.text.includes('Total reports: 2'));
});

test('assistant in flowmeter context speaks readings, not reports/contractors', () => {
  const flowCtx = { ...mockUserContext, templateKind: 'flowmeter' as const, programName: 'قراءة الفلوميتر + الكمية' };
  const welcome = processAssistantQuery('', flowCtx);
  assert.ok(welcome.suggestionChips?.includes('ملخص القراءات'));
  assert.ok(!welcome.text.includes('بلاغ'));
  const stats = processAssistantQuery('ملخص القراءات', flowCtx);
  assert.equal(stats.intentId, 'stats');
  assert.ok(stats.text.includes('إجمالي القراءات'));
  assert.ok(!stats.text.includes('مقاول'));
  assert.ok(!stats.text.includes('إسناد'));
  const greet = processAssistantQuery('مرحبا', flowCtx);
  assert.ok(greet.text.includes('قراءة'));
  assert.ok(!greet.text.includes('متأخر'));
});
