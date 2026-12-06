import { ReportRecord } from './reportLogic';
import { SupportedLanguage } from './i18n';
import type { InteractionWay } from './companionConfig';

export interface AssistantServiceAction {
  actionKey:
    | 'new_report'
    | 'export_excel'
    | 'export_pdf'
    | 'change_theme'
    | 'check_updates'
    | 'search_table'
    | 'view_analytics'
    | 'system_workflow'
    | 'manage_users'
    | 'history_table'
    | 'excel_style'
    | 'program_customizer'
    | 'open_profile'
    | 'open_posts'
    | 'open_chat';
  actionTitle: string;
  doItLabel: string;
  showMeLabel: string;
  targetSelector: string;
  targetName: string;
  actionPrompt: string;
}

export interface WorkflowStep {
  number: number;
  title: string;
  description: string;
  badge?: string;
}

export interface AssistantMessage {
  id: string;
  sender: 'user' | 'assistant';
  text: string;
  timestamp: string;
  reportCards?: ReportRecord[];
  suggestionChips?: string[];
  serviceAction?: AssistantServiceAction;
  workflowDiagram?: WorkflowStep[];
}

export interface AssistantContext {
  reports: ReportRecord[];
  isOwner: boolean;
  currentVersion: string;
  assistantName?: string;
  userNickname?: string;
  interactionWay?: InteractionWay;
  isOnline?: boolean;
  language?: SupportedLanguage;
  programName?: string;
  columnTitles?: Record<string, string>;
  turnCount?: number;
}

export interface AssistantIntentResult {
  text: string;
  reportCards?: ReportRecord[];
  suggestionChips?: string[];
  serviceAction?: AssistantServiceAction;
  workflowDiagram?: WorkflowStep[];
  autoGuide?: boolean;
}

export interface FlamePosition {
  x: number;
  y: number;
}

export interface AssistantPanelPlacement {
  left: number;
  top: number;
  width: number;
  height: number;
}

export interface SafeAreaInsets {
  top: number;
  right: number;
  bottom: number;
  left: number;
}

export const ZERO_SAFE_AREA: SafeAreaInsets = { top: 0, right: 0, bottom: 0, left: 0 };

function cleanInset(value: unknown): number {
  const n = typeof value === 'number' ? value : Number(value);
  return Number.isFinite(n) && n > 0 ? Math.min(n, 160) : 0;
}

export function normalizeSafeAreaInsets(raw?: Partial<SafeAreaInsets> | null): SafeAreaInsets {
  return {
    top: cleanInset(raw?.top),
    right: cleanInset(raw?.right),
    bottom: cleanInset(raw?.bottom),
    left: cleanInset(raw?.left),
  };
}

/**
 * Keeps the companion fully inside the viewport and inside the device Safe Area
 * (notches, rounded corners, home indicator). Non-finite input falls back to the minimum corner
 * so a corrupted saved position can never push the companion off-screen.
 */
export function clampFlamePosition(
  x: number,
  y: number,
  viewportWidth: number,
  viewportHeight: number,
  flameSize = 62,
  insets?: Partial<SafeAreaInsets> | null
): FlamePosition {
  const safeW = Math.max(320, viewportWidth || 1024);
  const safeH = Math.max(360, viewportHeight || 768);
  const inset = normalizeSafeAreaInsets(insets);
  const minX = 8 + inset.left;
  const maxX = Math.max(minX, safeW - flameSize - 8 - inset.right);
  const minY = 68 + inset.top; // Keep clear of top chrome
  const maxY = Math.max(minY, safeH - flameSize - 8 - inset.bottom);
  const cleanX = Number.isFinite(x) ? x : minX;
  const cleanY = Number.isFinite(y) ? y : maxY;

  return {
    x: Math.round(Math.min(Math.max(cleanX, minX), maxX)),
    y: Math.round(Math.min(Math.max(cleanY, minY), maxY)),
  };
}

export function computeFlameBubblePlacement(
  y: number,
  topThreshold = 132
): 'top' | 'bottom' {
  return y < topThreshold ? 'bottom' : 'top';
}

export function getDefaultFlamePosition(
  viewportWidth: number,
  viewportHeight: number,
  isRtl: boolean,
  flameSize = 62,
  insets?: Partial<SafeAreaInsets> | null
): FlamePosition {
  const safeW = Math.max(320, Number.isFinite(viewportWidth) && viewportWidth > 0 ? viewportWidth : 1024);
  const safeH = Math.max(360, Number.isFinite(viewportHeight) && viewportHeight > 0 ? viewportHeight : 768);
  // Start free in bottom corner but movable anywhere on screen
  const rawX = isRtl ? 22 : safeW - flameSize - 22;
  const rawY = safeH - flameSize - 24;
  return clampFlamePosition(rawX, rawY, safeW, safeH, flameSize, insets);
}

export function resolveValidSavedPosition(
  raw: unknown,
  viewportWidth: number,
  viewportHeight: number,
  isRtl: boolean,
  flameSize = 62
): { position: FlamePosition; wasCorrected: boolean } {
  const fallback = getDefaultFlamePosition(viewportWidth, viewportHeight, isRtl, flameSize);
  if (!raw || typeof raw !== 'object') {
    return { position: fallback, wasCorrected: true };
  }
  const obj = raw as Record<string, unknown>;
  if (
    typeof obj.x !== 'number' ||
    typeof obj.y !== 'number' ||
    !Number.isFinite(obj.x) ||
    !Number.isFinite(obj.y)
  ) {
    return { position: fallback, wasCorrected: true };
  }
  const clamped = clampFlamePosition(obj.x, obj.y, viewportWidth, viewportHeight, flameSize);
  const wasCorrected = clamped.x !== Math.round(obj.x) || clamped.y !== Math.round(obj.y);
  return { position: clamped, wasCorrected };
}

export function computeAssistantPanelPosition(
  flamePos: FlamePosition,
  viewportWidth: number,
  viewportHeight: number,
  desiredWidth = 330,
  desiredHeight = 400,
  flameSize = 62
): AssistantPanelPlacement {
  const safeW = Math.max(320, viewportWidth || 1024);
  const safeH = Math.max(420, viewportHeight || 768);
  const margin = 12;

  const width = Math.min(desiredWidth, safeW - margin * 2);
  const height = Math.min(desiredHeight, Math.round(safeH * 0.62));

  const flameCenterX = flamePos.x + flameSize / 2;
  const preferRightOfFlame = flameCenterX < safeW / 2;

  let left = preferRightOfFlame
    ? flamePos.x + flameSize + 12
    : flamePos.x - width - 12;

  // If horizontal room is tight (e.g., mobile), align neatly within viewport
  if (left < margin || left + width > safeW - margin) {
    left = Math.min(
      Math.max(margin, flameCenterX - width / 2),
      safeW - width - margin
    );
  }

  let top = flamePos.y + flameSize - height;
  if (top < 64) {
    top = Math.min(flamePos.y, safeH - height - margin);
  }
  top = Math.min(Math.max(64, top), Math.max(64, safeH - height - margin));

  return {
    left: Math.round(left),
    top: Math.round(top),
    width: Math.round(width),
    height: Math.round(height),
  };
}

export function computeGuideNearRectPosition(
  rect: { left: number; top: number; right: number; bottom: number; width: number; height: number },
  viewportWidth: number,
  viewportHeight: number,
  flameSize = 62,
  insets?: Partial<SafeAreaInsets> | null
): FlamePosition {
  const gap = 14;
  // Prefer placing Flame beside the element without overlapping its clickable area
  const tryPositions: FlamePosition[] = [
    { x: rect.left - flameSize - gap, y: rect.top + rect.height / 2 - flameSize / 2 },
    { x: rect.right + gap, y: rect.top + rect.height / 2 - flameSize / 2 },
    { x: rect.left + rect.width / 2 - flameSize / 2, y: rect.bottom + gap },
    { x: rect.left + rect.width / 2 - flameSize / 2, y: rect.top - flameSize - gap },
  ];

  for (const cand of tryPositions) {
    const clamped = clampFlamePosition(cand.x, cand.y, viewportWidth, viewportHeight, flameSize, insets);
    const overlapsHoriz = clamped.x < rect.right + 4 && clamped.x + flameSize > rect.left - 4;
    const overlapsVert = clamped.y < rect.bottom + 4 && clamped.y + flameSize > rect.top - 4;
    if (!(overlapsHoriz && overlapsVert)) {
      return clamped;
    }
  }

  return clampFlamePosition(rect.right + gap, rect.bottom + gap, viewportWidth, viewportHeight, flameSize, insets);
}

/**
 * Gently parks the floating Flame companion at an unobtrusive upper edge whenever
 * an input is actively focused (e.g. typing in chat/forms/mobile keyboard) or a modal dialog
 * is open, without mutating the user's saved drag position.
 */
export function computeSmartFlamePosition(params: {
  preferredPos: FlamePosition;
  viewportWidth: number;
  viewportHeight: number;
  flameSize?: number;
  isInputFocused?: boolean;
  hasOpenModal?: boolean;
  activeInputRect?: { left: number; top: number; right: number; bottom: number } | null;
  isRtl?: boolean;
  insets?: Partial<SafeAreaInsets> | null;
}): { position: FlamePosition; isAvoidingOverlay: boolean } {
  const flameSize = params.flameSize ?? 62;
  const safeW = Math.max(320, params.viewportWidth || 1024);
  const safeH = Math.max(360, params.viewportHeight || 768);
  const clampedPref = clampFlamePosition(
    params.preferredPos.x,
    params.preferredPos.y,
    safeW,
    safeH,
    flameSize,
    params.insets
  );

  if (!params.isInputFocused && !params.hasOpenModal) {
    return { position: clampedPref, isAvoidingOverlay: false };
  }

  // Park neatly in upper edge clear of header buttons (top 76) and modal footers / mobile keyboards
  const preferLeftCorner = Boolean(params.isRtl);
  const candidateX = preferLeftCorner ? 12 : safeW - flameSize - 12;
  let candidateY = 76;

  if (params.activeInputRect) {
    const overlapsCandidate =
      candidateX < params.activeInputRect.right + 16 &&
      candidateX + flameSize > params.activeInputRect.left - 16 &&
      candidateY < params.activeInputRect.bottom + 16 &&
      candidateY + flameSize > params.activeInputRect.top - 16;

    if (overlapsCandidate) {
      const altX = preferLeftCorner ? safeW - flameSize - 12 : 12;
      return {
        position: clampFlamePosition(altX, candidateY, safeW, safeH, flameSize, params.insets),
        isAvoidingOverlay: true,
      };
    }
  }

  return {
    position: clampFlamePosition(candidateX, candidateY, safeW, safeH, flameSize, params.insets),
    isAvoidingOverlay: true,
  };
}

export function pickNaturalPhrase(seedInput: string, options: string[], turnCount = 0): string {
  if (!options.length) return '';
  let hash = turnCount * 31;
  for (let i = 0; i < seedInput.length; i += 1) {
    hash = (hash * 33 + seedInput.charCodeAt(i)) >>> 0;
  }
  return options[hash % options.length];
}

export function cleanNickname(raw?: string): string {
  return (raw || '').replace(/[\u0000-\u001F\u007F]/g, '').trim().slice(0, 24);
}

export function getTimeOfDayGreeting(
  lang: SupportedLanguage = 'ar',
  nickname?: string,
  hour: number = new Date().getHours()
): string {
  const nick = cleanNickname(nickname);
  const isMorning = hour >= 5 && hour < 12;
  const isEvening = hour >= 17 || hour < 5;
  if (lang === 'en') {
    const period = isMorning ? 'Good morning' : isEvening ? 'Good evening' : 'Hello';
    return nick ? `${period}, ${nick}!` : `${period}!`;
  }
  const periodAr = isMorning ? 'صباح الخير' : isEvening ? 'مساء الخير' : 'أهلاً بك';
  return nick ? `${periodAr} يا ${nick}!` : `${periodAr}!`;
}

export function formatGreetingWithNickname(
  nickname: string | undefined,
  lang: SupportedLanguage = 'ar'
): string {
  const clean = cleanNickname(nickname);
  if (!clean) {
    return lang === 'en' ? 'Hey there!' : 'أهلاً بك!';
  }
  return lang === 'en' ? `Hey ${clean}!` : `أهلاً يا ${clean}!`;
}

/**
 * Computes a gentle autonomous stroll/peek target within strict viewport Safe Area bounds.
 */
export function computeAutonomousWanderPosition(params: {
  currentPos: FlamePosition;
  viewportWidth: number;
  viewportHeight: number;
  flameSize?: number;
  mood?: 'idle' | 'playing' | 'bored' | 'dancing' | 'hiding';
  seed?: number;
  insets?: Partial<SafeAreaInsets> | null;
}): FlamePosition {
  const flameSize = params.flameSize ?? 62;
  const safeW = Math.max(320, params.viewportWidth || 1024);
  const safeH = Math.max(360, params.viewportHeight || 768);
  const stepUnit = ((params.seed ?? 1) % 7) - 3; // -3..+3

  let nextX = params.currentPos.x;
  let nextY = params.currentPos.y;

  if (params.mood === 'playing' || params.mood === 'dancing') {
    nextX += stepUnit * 32;
    nextY += (stepUnit % 2 === 0 ? -1 : 1) * 26;
  } else if (params.mood === 'bored' || params.mood === 'hiding') {
    // Gently peek near left or right resting edge
    const goLeft = (params.seed ?? 0) % 2 === 0;
    nextX = goLeft ? 16 : safeW - flameSize - 16;
    nextY = Math.max(96, Math.min(safeH - flameSize - 32, params.currentPos.y + stepUnit * 14));
  } else {
    nextX += stepUnit * 18;
    nextY += (stepUnit >= 0 ? -1 : 1) * 12;
  }

  return clampFlamePosition(nextX, nextY, safeW, safeH, flameSize, params.insets);
}

export function getCompanionLivingBubble(params: {
  lang: SupportedLanguage;
  way: InteractionWay;
  mood: 'idle' | 'playing' | 'bored' | 'sleeping' | 'greeting' | 'dancing' | 'hiding';
  userNickname?: string;
  programName?: string;
  isOnline?: boolean;
  seed?: number;
}): string {
  const { lang, way, mood, programName, isOnline = true, seed = 0 } = params;
  const nick = cleanNickname(params.userNickname);

  if (way === 'quiet_edge' || mood === 'sleeping') {
    return '';
  }

  if (!isOnline) {
    if (way === 'practical_ops') {
      return lang === 'en'
        ? 'Local mode active · saving offline safely'
        : 'الوضع المحلي نشط · يتم الحفظ بأمان';
    }
    return lang === 'en'
      ? nick
        ? `${nick}, offline mode is safe — I'll sync later`
        : 'Offline mode active — data stays safe here'
      : nick
      ? `يا ${nick}، نحن في الوضع المحلي الآن وكل شيء محفوظ`
      : 'الوضع المحلي شغال — كل سجلاتك محفوظة لحين عودة الشبكة';
  }

  if (way === 'practical_ops') {
    const opsPhrases =
      lang === 'en'
        ? [
            programName ? `${programName} · Ready for lookup` : 'Ready for quick report lookup',
            'Ask for delayed reports or Excel styling anytime',
          ]
        : [
            programName ? `${programName} · جاهز للاستعلام` : 'جاهز للبحث السريع عن أي سجل',
            'اسألني عن البلاغات المتأخرة أو تنسيق الجدول',
          ];
    return opsPhrases[Math.abs(seed) % opsPhrases.length];
  }

  // friendly_fun
  if (mood === 'bored') {
    const boredPhrases =
      lang === 'en'
        ? [
            nick ? `Nothing happening here, ${nick}... fancy a quick round?` : 'Nothing happening here... want a quick mini-game?',
            'A tiny round of Rock-Paper-Scissors wakes me right up!',
          ]
        : [
            nick ? `لا شيء يحدث هنا يا ${nick}.. تحب نلعب جولة سريعة؟` : 'لا شيء يحدث هنا... ما رأيك في جولة خفيفة؟',
            'أشعر ببعض الملل.. لمسة لطيفة أو رقصة ترجّع النشاط!',
          ];
    return boredPhrases[Math.abs(seed) % boredPhrases.length];
  }

  if (mood === 'dancing') {
    const dancePhrases =
      lang === 'en'
        ? [nick ? `Watch my moves, ${nick}!` : 'Watch my moves!', 'Music in my head — just a quick dance!']
        : [nick ? `شوف رقصتي يا ${nick}!` : 'شوف رقصتي الحلوة!', 'في موسيقى في بالي.. رقصة سريعة بس!'];
    return dancePhrases[Math.abs(seed) % dancePhrases.length];
  }

  if (mood === 'hiding') {
    const hidePhrases =
      lang === 'en'
        ? ['Psst... can you find me?', 'Peekaboo! Still here...']
        : ['غميضة.. هل تقدر تلاقيني؟', 'أنا هنا.. بس مستخبي شوية!'];
    return hidePhrases[Math.abs(seed) % hidePhrases.length];
  }

  if (mood === 'greeting') {
    return getCompanionTimeGreeting(lang, params.userNickname, new Date().getHours());
  }

  if (mood === 'playing') {
    const playPhrases =
      lang === 'en'
        ? ['Ooh! Full energy right now!', 'Catch the sparks when you are ready!']
        : ['نشاط عالي وطاقة حلوة الآن!', 'تحدّاني في صيد الشرارات أو أي يد؟'];
    return playPhrases[Math.abs(seed) % playPhrases.length];
  }

  const timeGreet = getTimeOfDayGreeting(lang, nick);
  const friendlyPhrases =
    lang === 'en'
      ? [
          timeGreet,
          nick ? `With you, ${nick}! Drag me anywhere` : 'Drag me freely anywhere on screen',
          programName ? `Cruising inside ${programName}` : 'Always happy to help or play a round',
          'Say hi or grab a quick report lookup anytime',
        ]
      : [
          timeGreet,
          nick ? `معك يا ${nick}! تقدر تسحبني لأي مكان` : 'تقدر تسحبني بحرية لأي ركن على الشاشة',
          programName ? `نشتغل معاً الآن داخل ${programName}` : 'جاهز للمساعدة أو لجولة لعب خفيفة',
          'اسألني عن أي بلاغ أو مرّ في جولة سريعة!',
        ];
  return friendlyPhrases[Math.abs(seed) % friendlyPhrases.length];
}

/** Short, time-aware welcome line. Without a nickname it addresses nobody by name. */
export function getCompanionTimeGreeting(
  lang: SupportedLanguage,
  userNickname?: string,
  hour: number = new Date().getHours()
): string {
  const nick = cleanNickname(userNickname);
  const h = Number.isFinite(hour) ? ((Math.floor(hour) % 24) + 24) % 24 : 12;
  const slot: 'morning' | 'afternoon' | 'evening' | 'night' =
    h >= 5 && h < 12 ? 'morning' : h >= 12 && h < 17 ? 'afternoon' : h >= 17 && h < 22 ? 'evening' : 'night';

  if (lang === 'en') {
    const base = {
      morning: 'Good morning',
      afternoon: 'Good afternoon',
      evening: 'Good evening',
      night: 'Still up',
    }[slot];
    return nick ? `${base}, ${nick}!` : `${base}!`;
  }
  const baseAr = {
    morning: 'صباح الخير',
    afternoon: 'نهارك سعيد',
    evening: 'مساء الخير',
    night: 'أهلاً بك في هذا الوقت',
  }[slot];
  return nick ? `${baseAr} يا ${nick}!` : `${baseAr}!`;
}

export function getDanceReactionSpeech(
  lang: SupportedLanguage,
  userNickname?: string,
  turnCount = 0
): string {
  const nick = cleanNickname(userNickname);
  const optionsAr = [
    nick ? `رقصة على شرفك يا ${nick}!` : 'رقصة خفيفة لتغيير الجو!',
    nick ? `يلا يا ${nick}، نرقص شوية!` : 'الموسيقى شغالة في خيالي!',
  ];
  const optionsEn = [
    nick ? `A little dance for you, ${nick}!` : 'A quick dance to lift the mood!',
    nick ? `Let's groove, ${nick}!` : 'The music is on in my head!',
  ];
  return (lang === 'en' ? optionsEn : optionsAr)[Math.abs(turnCount) % 2];
}

export function getHideReactionSpeech(
  lang: SupportedLanguage,
  userNickname?: string,
  turnCount = 0
): string {
  const nick = cleanNickname(userNickname);
  const optionsAr = [
    nick ? `غميضة يا ${nick}.. شفتني؟` : 'غميضة.. شفتني؟',
    'أنا مستخبي قرب الحافة.. تعال دور عليّ!',
  ];
  const optionsEn = [
    nick ? `Peekaboo, ${nick}! Found me?` : 'Peekaboo! Found me?',
    'Hiding near the edge — come find me!',
  ];
  return (lang === 'en' ? optionsEn : optionsAr)[Math.abs(turnCount) % 2];
}

export function getPetReactionSpeech(
  lang: SupportedLanguage,
  way: InteractionWay,
  userNickname?: string,
  turnCount = 0
): string {
  const nick = cleanNickname(userNickname);
  if (way === 'practical_ops') {
    return lang === 'en' ? 'Ready to assist whenever needed.' : 'جاهز لمساعدتك في العمل في أي وقت.';
  }
  const optionsAr = [
    nick ? `شكراً يا ${nick}! هذا لطيف جداً` : 'هذا لطيف جداً! ارتفعت طاقتي',
    nick ? `يا ${nick} وجودك يفرّحني دايماً` : 'شكراً على الطبطبة! أنا بأفضل مزاج',
  ];
  const optionsEn = [
    nick ? `Aww, thanks ${nick}! Energy restored!` : 'So cozy! Mood boosted to 100%',
    nick ? `You're awesome, ${nick}!` : 'Feeling super cheerful now!',
  ];
  return (lang === 'en' ? optionsEn : optionsAr)[turnCount % 2];
}

export function getHighFiveReactionSpeech(
  lang: SupportedLanguage,
  way: InteractionWay,
  userNickname?: string,
  turnCount = 0
): string {
  const nick = cleanNickname(userNickname);
  if (way === 'practical_ops') {
    return lang === 'en' ? 'Synced and ready!' : 'تم! مستعدون للمتابعة.';
  }
  const optionsAr = [
    nick ? `كفّك يا ${nick}! فريق واحد قوي` : 'كفّك! إحنا فريق رائع النهارده',
    nick ? `أحلى كفّك يا ${nick}!` : 'كفّك يا بطل! طاقة كاملة للمهام',
  ];
  const optionsEn = [
    nick ? `High-five, ${nick}! Unstoppable team!` : 'High-five! Awesome teamwork today!',
    nick ? `Crisp high-five, ${nick}!` : 'Boom! Full energy boost!',
  ];
  return (lang === 'en' ? optionsEn : optionsAr)[turnCount % 2];
}

export function getWaterReactionSpeech(
  lang: SupportedLanguage,
  way: InteractionWay,
  userNickname?: string,
  turnCount = 0
): string {
  const nick = cleanNickname(userNickname);
  if (way === 'practical_ops') {
    return lang === 'en' ? 'Refreshed and ready to continue!' : 'انتعاش سريع — جاهز للمتابعة!';
  }
  const optionsAr = [
    nick ? `رشة ماء منعشة يا ${nick}! 💧` : 'يا سلام على الانتعاش والقطرات الباردة! 💧',
    nick ? `انتعشت طاقتي بقطرات الماء يا ${nick}! 💧` : 'قطرات الماء المنعشة أعادت كامل الحيوية! 💧',
  ];
  const optionsEn = [
    nick ? `Refreshing splash, ${nick}! 💧` : 'So refreshing! Cool water splash! 💧',
    nick ? `Cool water droplets feel awesome, ${nick}! 💧` : 'Bubbly water energy restored! 💧',
  ];
  return (lang === 'en' ? optionsEn : optionsAr)[turnCount % 2];
}

export function getHidingReactionSpeech(
  lang: SupportedLanguage,
  way: InteractionWay,
  userNickname?: string,
  turnCount = 0
): string {
  const nick = cleanNickname(userNickname);
  if (way === 'practical_ops') {
    return lang === 'en' ? 'Standing by quietly near the edge.' : 'متمركز بهدوء عند الحافة.';
  }
  const optionsAr = [
    nick ? `غميضة يا ${nick}! هل تعرف أين اختبأت؟ ؟` : 'غميضة! هل تعرف أين اختبأت الآن؟ ؟',
    nick ? `تسللت للحافة يا ${nick}.. حاول إيجادي!` : 'اختبأت خلف الغيمة.. جرّب أن تجدني! ؟',
  ];
  const optionsEn = [
    nick ? `Peekaboo, ${nick}! Guess where I am hiding?` : 'Peekaboo! Can you guess where I hid?',
    nick ? `Sneaking near the edge, ${nick}...` : 'Hiding behind a cloud... find me!',
  ];
  return (lang === 'en' ? optionsEn : optionsAr)[turnCount % 2];
}

export function formatReportSummary(rep: ReportRecord, lang: SupportedLanguage = 'ar'): string {
  const isDelayed = (rep.assignmentDelayMinutes || 0) > 15;

  if (lang === 'en') {
    const statusStr = isDelayed
      ? `Delayed (${rep.assignmentDelayMinutes} mins)`
      : 'Completed on time';

    return `• Report ID: ${rep.id}
• Work Order: ${rep.workOrder || '—'}
• Contractor: ${rep.contractor || '—'}
• Status: ${statusStr}
• Date: ${rep.assignmentDate || rep.operationDate || '—'} ${rep.assignmentTime || rep.operationStartTime || ''}
• Location: ${rep.location || '—'}
• Issue Details: ${rep.reportIssue || '—'}${rep.assignmentIssue ? `\n• Delay Reason: ${rep.assignmentIssue}` : ''}`;
  }

  const statusStr = isDelayed
    ? `متأخر (${rep.assignmentDelayMinutes} دقيقة)`
    : 'مكتمل في الوقت المحدد';

  return `• رقم البلاغ: ${rep.id}
• أمر العمل: ${rep.workOrder || '—'}
• المقاول: ${rep.contractor || '—'}
• الحالة: ${statusStr}
• التاريخ: ${rep.assignmentDate || rep.operationDate || '—'} ${rep.assignmentTime || rep.operationStartTime || ''}
• الموقع: ${rep.location || '—'}
• تفاصيل البلاغ: ${rep.reportIssue || '—'}${rep.assignmentIssue ? `\n• سبب التأخير/الملاحظة: ${rep.assignmentIssue}` : ''}`;
}

export const SYSTEM_WORKFLOW_STEPS_AR: WorkflowStep[] = [
  {
    number: 1,
    title: 'تسجيل البيانات الميدانية',
    description: 'إدخال رقم أمر العمل والمقاول والوقت والموقع أو تخصيص المسميات حسب طبيعة العمل (بلاغات، ضخ، ليفل).',
    badge: 'المدخلات',
  },
  {
    number: 2,
    title: 'احتساب سرعة الإسناد الذكي',
    description: 'حساب الفارق الزمني تلقائياً بالدقائق، وعند تجاوز 15 دقيقة يطلب توثيق سبب التأخير.',
    badge: 'المعيار > 15 د',
  },
  {
    number: 3,
    title: 'الحفظ المحلي والمزامنة الآمنة',
    description: 'تخزين فوري على جهازك بدون إنترنت مع مزامنة مستمرة وتصدير Excel و PDF بتنسيقات قابلة للتخصيص.',
    badge: 'الأمان والاستقرار',
  },
  {
    number: 4,
    title: 'المتابعة والتعاون والنسخ الشخصي',
    description: 'مراجعة التحليلات، إدارة القوالب المسموح بها من الشريط، التواصل بالبوستات والمحادثات، واسترجاع بياناتك عند تغيير الجهاز.',
    badge: 'التعاون والأمان',
  },
];

export const SYSTEM_WORKFLOW_STEPS_EN: WorkflowStep[] = [
  {
    number: 1,
    title: 'Field Record Registration',
    description: 'Enter work order #, contractor, timestamps, and location—or tailor field labels for reports, pumping, or levels.',
    badge: 'Inputs',
  },
  {
    number: 2,
    title: 'Smart Velocity Calculation',
    description: 'Automatic time delta in minutes; over 15 minutes flags delayed handling and asks for a reason.',
    badge: 'Benchmark > 15m',
  },
  {
    number: 3,
    title: 'Local Persistence & Sync',
    description: 'Instant offline local storage with continuous cloud sync and customizable styled Excel/PDF export.',
    badge: 'Reliability',
  },
  {
    number: 4,
    title: 'Analytics, Collaboration & Backup',
    description: 'Inspect charts, switch approved header templates, share posts & private messages, and restore your personal backup across devices.',
    badge: 'Collaboration',
  },
];

export function getSystemWorkflowSteps(lang: SupportedLanguage, isOwner: boolean): WorkflowStep[] {
  const base = lang === 'en' ? [...SYSTEM_WORKFLOW_STEPS_EN] : [...SYSTEM_WORKFLOW_STEPS_AR];
  if (isOwner) {
    base[3] =
      lang === 'en'
        ? {
            number: 4,
            title: 'Central Dashboard Oversight',
            description: 'Inspect records, verify identity for multi-device restore, and manage workspace governance.',
            badge: 'Central Control',
          }
        : {
            number: 4,
            title: 'الرقابة المركزية للداش بورد',
            description: 'متابعة السجلات والوحدات، استرجاع البيانات عند تغيير الجهاز، وإدارة القوالب والصلاحيات.',
            badge: 'التحكم المركزي',
          };
  }
  return base;
}

interface KnowledgeBaseItem {
  keywords: string[];
  titleAr: string;
  titleEn: string;
  answerArVariants: string[];
  answerEnVariants: string[];
  isOwnerOnly?: boolean;
  actionKey?: AssistantServiceAction['actionKey'];
  actionTitleAr?: string;
  actionTitleEn?: string;
  doItLabelAr?: string;
  doItLabelEn?: string;
  showMeLabelAr?: string;
  showMeLabelEn?: string;
  targetSelector?: string;
  targetNameAr?: string;
  targetNameEn?: string;
  promptArVariants?: string[];
  promptEnVariants?: string[];
  chipsAr?: string[];
  chipsEn?: string[];
}

export const FEATURE_KNOWLEDGE_BASE: KnowledgeBaseItem[] = [
  {
    keywords: ['إضافة بلاغ', 'بلاغ جديد', 'تسجيل بلاغ', 'إدخال بلاغ', 'new report', 'add report', 'create report'],
    titleAr: 'تسجيل سجل جديد',
    titleEn: 'Register New Record',
    answerArVariants: [
      'أقدر أفتح لك نموذج التسجيل فوراً، وبمجرد إدخال الوقت سيحسب النظام زمن الإسناد تلقائياً ولو تعدى 15 دقيقة بيطلب السبب.',
      'لإضافة سجل جديد، نستخدم نموذج الإدخال السريع — وهو يحسب الدقائق من لحظة الاستلام للإسناد أوتوماتيك لتسهيل المتابعة.',
    ],
    answerEnVariants: [
      'I can open the quick entry form right away. It computes assignment duration automatically and prompts for a reason if over 15 minutes.',
      'To add a new record, open the quick entry panel—timestamps and delay minutes calculate live as you type.',
    ],
    actionKey: 'new_report',
    actionTitleAr: 'فتح نموذج التسجيل',
    actionTitleEn: 'Open Entry Form',
    doItLabelAr: 'افتحه لي الآن',
    doItLabelEn: 'Open form now',
    showMeLabelAr: 'شاورلي على مكانه',
    showMeLabelEn: 'Point to it',
    targetSelector: '[data-action="new-report"]',
    targetNameAr: 'نموذج تسجيل السجل الجديد',
    targetNameEn: 'New Record Entry Form',
    promptArVariants: [
      'حابب أجهز لك النموذج مباشرة، ولا أنورلك مكانه على الشاشة الأول؟',
      'تقدر تملأ النموذج من فوق مباشرة، أو تخليني أفتحه لك حالاً.',
    ],
    promptEnVariants: [
      'Want me to jump straight to the form or highlight it smoothly on screen?',
      'I can take you directly to the entry panel or spotlight it briefly.',
    ],
    chipsAr: ['طريقة عمل النظام', 'تخصيص شكل جدول الإكسيل', 'كيف يحسب التأخير؟'],
    chipsEn: ['System Workflow Diagram', 'Customize Excel Table', 'How is delay calculated?'],
  },
  {
    keywords: ['تنسيق الإكسيل', 'شكل الجدول', 'شكل جدول الإكسيل', 'تخصيص شكل جدول الإكسيل', 'ستايل الإكسيل', 'تخصيص الجدول', 'excel style', 'table style', 'excel format'],
    titleAr: 'تخصيص شكل جدول الإكسيل',
    titleEn: 'Excel Table Style Customizer',
    answerArVariants: [
      'من أيقونة تنسيق الإكسيل في الشريط العلوي، تقدر تختار قوالب جاهزة زي الرسمي أو الصفوف المتبادلة، وتغيّر لون الترويسة وتجميد أول صف والتجميع النهائي.',
      'صار عندك تحكم كامل في شكل ملف الإكسيل المُصدّر: الألوان، الشبكة، تظليل الصفوف، عرض الأعمدة التلقائي، مع حفظها أو مشاركتها كتصميم.',
    ],
    answerEnVariants: [
      'Use the Excel Format icon in the top toolbar to pick presets (Formal, Zebra, Summary, Clean), change header colors, toggle gridlines, and freeze the top row.',
      'You can style exported spreadsheets dynamically with header color sync, auto column widths, and optional totals rows.',
    ],
    actionKey: 'excel_style',
    actionTitleAr: 'فتح تخصيص شكل الإكسيل',
    actionTitleEn: 'Open Excel Style Customizer',
    doItLabelAr: 'افتح نافذة التنسيق',
    doItLabelEn: 'Open customizer',
    showMeLabelAr: 'ورّيني مكان الأيقونة',
    showMeLabelEn: 'Highlight icon',
    targetSelector: '[data-action="excel-style"]',
    targetNameAr: 'أيقونة تنسيق الإكسيل / شكل الجدول في الشريط العلوي',
    targetNameEn: 'Excel Format / Table Style Icon',
    promptArVariants: [
      'نفتح معاً نافذة تصميم جدول الإكسيل دلوقتي، ولا أظهرلك الأيقونة في الشريط العلوي؟',
      'أقدر أفتح لك قائمة الأنماط حالاً لتجربتها بالمعاينة الحية.',
    ],
    promptEnVariants: [
      'Shall I open the live Excel style preview modal or point out its toolbar icon?',
      'You can customize spreadsheet aesthetics live right now.',
    ],
    chipsAr: ['تصدير Excel', 'تخصيص اسم البرنامج والحقول', 'التحليلات الشاملة'],
    chipsEn: ['Export Excel File', 'Program Name & Fields', 'Comprehensive Analytics'],
  },
  {
    keywords: ['اسم البرنامج', 'كميات الضخ', 'الليفل', 'تغيير المسميات', 'الأعمدة', 'استيراد قالب', 'تصدير قالب', 'استيراد القالب', 'program name', 'preset', 'pumping', 'level', 'columns', 'import template', 'export template'],
    titleAr: 'تخصيص اسم البرنامج والحقول واستيراد القوالب',
    titleEn: 'Program Name, Fields & Template Import',
    answerArVariants: [
      'من نافذة تخصيص البرنامج، تقدر تعدّل اسم النظام الظاهر وتبدّل المسميات فوراً لنشاط متابعة البلاغات أو كميات الضخ أو الليفل بدون ما يضيع ولا سجل قديم.',
      'لو حابب تشتغل على الضخ أو الليفل أو تغير عناوين الجدول، افتح تخصيص البرنامج وعدّل المسمى في ثوانٍ والبيانات القديمة تظل محفوظة كما هي.',
    ],
    answerEnVariants: [
      'In Program Customizer, rename the workspace and switch domain presets (Complaints, Pumping Quantities, Levels) or adjust column headers without losing any existing records.',
      'You can rebrand the header name and customize table columns freely while keeping every record intact.',
    ],
    actionKey: 'program_customizer',
    actionTitleAr: 'تخصيص البرنامج والحقول',
    actionTitleEn: 'Customize Program & Fields',
    doItLabelAr: 'افتح نافذة التخصيص',
    doItLabelEn: 'Customize now',
    showMeLabelAr: 'ورّيني فين تتعدل',
    showMeLabelEn: 'Show location',
    targetSelector: '[data-action="program-customizer"]',
    targetNameAr: 'زر تخصيص اسم البرنامج في الشريط العلوي',
    targetNameEn: 'Program Name & Customizer Button',
    promptArVariants: [
      'تحب نفتح تخصيص الاسم والأوضاع الجاهزة حالاً، ولا أنوّرلك الزرار في الأعلى؟',
      'ممكن نبدّل وضع الحقول من هنا مباشرة دون التأثير على أي بيانات مسجلة.',
    ],
    promptEnVariants: [
      'Would you like me to open Program Customizer now or spotlight it at the top?',
      'Switch presets anytime without risking saved data.',
    ],
    chipsAr: ['تنسيق الإكسيل', 'تصدير Excel', 'الملف الشخصي'],
    chipsEn: ['Customize Excel Style', 'Export Excel File', 'Profile & Restore'],
  },
  {
    keywords: ['تصدير', 'اكسيل', 'excel', 'csv', 'اكسل', 'شيت', 'ملف اكسل', 'export excel', 'spreadsheet'],
    titleAr: 'تصدير التقارير إلى Excel',
    titleEn: 'Export Reports to Excel',
    answerArVariants: [
      'تقدر تصدّر ملف Excel منسق تلقائياً حسب الشهور أو ملف واحد شامل، وبيطبق الألوان وشكل الجدول اللي اخترته من أيقونة تنسيق الإكسيل.',
      'التصدير يطلع ملف `.xlsx` مرتب وجاهز للطباعة بالألوان وتجميد الصف الأول وعرض الأعمدة التلقائي.',
    ],
    answerEnVariants: [
      'Export cleanly structured multi-sheet Excel workbooks that carry over your chosen Excel style colors, zebra rows, and freeze-pane settings.',
      'Your generated .xlsx file preserves Arabic/English numerals, proper work-order text formatting, and custom table styling.',
    ],
    actionKey: 'export_excel',
    actionTitleAr: 'تصدير ملف Excel',
    actionTitleEn: 'Export Excel File',
    doItLabelAr: 'ابدأ التصدير الآن',
    doItLabelEn: 'Export now',
    showMeLabelAr: 'ورّيني زر التصدير',
    showMeLabelEn: 'Show export button',
    targetSelector: '[data-action="export-excel"]',
    targetNameAr: 'زر تصدير Excel في شريط الجدول',
    targetNameEn: 'Excel Export Button',
    promptArVariants: [
      'تحب أبدأ تجهيز ملف الإكسيل بالتنسيق الحالي أو أوريّك مكانه في الجدول؟',
      'أقدر أنفذ التصدير فوراً أو أشاورلك على زر الإكسيل.',
    ],
    promptEnVariants: [
      'Ready to export with your active style, or want me to highlight the export button?',
      'I can launch the Excel export directly or show where it sits.',
    ],
    chipsAr: ['تنسيق الإكسيل', 'طباعة تقرير PDF', 'البحث في السجل'],
    chipsEn: ['Customize Excel Style', 'Print PDF Report', 'Search Table'],
  },
  {
    keywords: ['pdf', 'بي دي اف', 'طباعة', 'تقرير pdf', 'طباعه', 'print', 'export pdf'],
    titleAr: 'تصدير وطباعة تقرير PDF',
    titleEn: 'Print & Export PDF Report',
    answerArVariants: [
      'نافذة الطباعة بتجهز لك تقرير PDF مرتب مع فلترة بالشهر أو الفترة الزمنية وتنسيق مناسب للطباعة.',
      'تقدر تستعرض تقرير PDF قابل للطباعة فوراً وتختار الشهر أو النطاق قبل الحفظ.',
    ],
    answerEnVariants: [
      'Open the PDF preview dialog to filter by month or date range and export a clean print-ready document.',
      'Generate crisp landscape PDF summaries filtered to any timeframe.',
    ],
    actionKey: 'export_pdf',
    actionTitleAr: 'معاينة وطباعة PDF',
    actionTitleEn: 'Open PDF Preview',
    doItLabelAr: 'افتح معاينة PDF',
    doItLabelEn: 'Open PDF preview',
    showMeLabelAr: 'شاورلي على الزر',
    showMeLabelEn: 'Point to button',
    targetSelector: '[data-action="export-pdf"]',
    targetNameAr: 'زر تصدير وطباعة PDF',
    targetNameEn: 'Print / Export PDF Button',
    promptArVariants: [
      'تحب أفتح لك نافذة المعاينة دلوقتي ولا أشاورلك على مكانها؟',
      'لو جاهز للطباعة أقدر أفتح المعاينة فوراً.',
    ],
    promptEnVariants: [
      'Shall I open the PDF print modal or highlight its button?',
      'We can jump straight to the preview if you are ready.',
    ],
    chipsAr: ['تصدير Excel', 'التحليلات الشاملة'],
    chipsEn: ['Export Excel', 'Comprehensive Analytics'],
  },
  {
    keywords: [
      'إعدادات',
      'الإعدادات',
      'سمات',
      'ألوان',
      'الثيم',
      'المظهر',
      'ثيم',
      'الصديق',
      'اللغة',
      'قفل',
      'نسخ',
      'settings',
      'appearance',
      'theme',
      'dark',
      'light',
      'colors',
      'language',
      'friend',
      'lock',
      'ظلام',
      'داكن',
      'فاتح',
    ],
    titleAr: 'الإعدادات، المظهر، اللغة، والصديق',
    titleEn: 'Settings, Appearance, Language & Friend',
    answerArVariants: [
      'من زر «الإعدادات» بأيقونة الترس في الشريط العلوي تقدر تغيّر الثيمات والألوان واللغة (AR / EN) ووضع الأجهزة الضعيفة، وتلعب وتخصص «الصديق»، وتصل لقفل البيانات والنسخ الاحتياطي.',
      'كل الإعدادات والمظهر واللغة وتخصيص «الصديق» والتفاعل معه موجودة داخل زر «الإعدادات» العلوي.',
    ],
    answerEnVariants: [
      'From the top Settings gear button you can switch themes, AR/EN language, Low-Spec mode, open the Friend stage & mini-games, and manage Data Lock & Backups.',
      'Everything for themes, language, tools, and customizing or playing with Friend lives inside the top Settings button.',
    ],
    actionKey: 'change_theme',
    actionTitleAr: 'فتح الإعدادات',
    actionTitleEn: 'Open Settings',
    doItLabelAr: 'افتح الإعدادات',
    doItLabelEn: 'Open settings',
    showMeLabelAr: 'شاورلي على زر الإعدادات',
    showMeLabelEn: 'Point to Settings',
    targetSelector: '[data-action="theme-settings"]',
    targetNameAr: 'زر الإعدادات (أيقونة الترس) في الشريط العلوي',
    targetNameEn: 'Settings Gear Button (Top Bar)',
    promptArVariants: [
      'نفتح الإعدادات مباشرة، ولا أشاورلك على مكانها في الأعلى؟',
      'اختر تفتح الإعدادات فوراً أو أشير لك لزر الترس العلوي.',
    ],
    promptEnVariants: [
      'Want me to open the theme picker now or point to its button?',
      'Happy to open Appearance settings whenever you want.',
    ],
    chipsAr: ['تنسيق الإكسيل', 'تحديثات التطبيق'],
    chipsEn: ['Customize Excel Style', 'Check Updates'],
  },
  {
    keywords: ['تحديث', 'إصدار', 'نسخة', 'update', 'github', 'v2.0.0', 'version', 'check update'],
    titleAr: 'التحقق من التحديثات',
    titleEn: 'Updates & Release Info',
    answerArVariants: [
      `أنت على الإصدار v${'2.0.0'} حالياً. نافذة التحديث بتعرض الحجم الفعلي للملف على منصتك وتاريخ النشر من GitHub بدقة مع خيار التخطي.`,
      'تقدر تفحص التحديثات الجديدة من الشريط العلوي وتشوف رقم الإصدار والحجم الفعلي وتاريخ الإصدار الرسمي.',
    ],
    answerEnVariants: [
      'Open the Updates modal to verify the latest GitHub release version, exact platform package size, and release date.',
      'You can check for new Windows/Android/Web updates with full size and date details without infinite loops.',
    ],
    actionKey: 'check_updates',
    actionTitleAr: 'فحص التحديثات',
    actionTitleEn: 'Check Updates',
    doItLabelAr: 'افحص التحديثات الآن',
    doItLabelEn: 'Check now',
    showMeLabelAr: 'ورّيني زر التحديث',
    showMeLabelEn: 'Show button',
    targetSelector: '[data-action="update-modal"]',
    targetNameAr: 'زر تحديثات التطبيق',
    targetNameEn: 'App Updates Button',
    promptArVariants: [
      'تحب أفتح لك نافذة التحديث تشوف التفاصيل أو أنورلك زرها؟',
      'أقدر أشيك لك على الإصدار الجديد دلوقتي.',
    ],
    promptEnVariants: [
      'Should I open the update checker or highlight it in the top bar?',
      'Let me know if you want to check for a new version right now.',
    ],
    chipsAr: ['طريقة عمل النظام', 'الملف الشخصي'],
    chipsEn: ['System Workflow', 'Profile & Restore'],
  },
  {
    keywords: ['الملف الشخصي', 'بروفايل', 'صورتي', 'النبذة', 'استرجاع', 'استعادة', 'بياناتي', 'profile', 'bio', 'avatar', 'restore'],
    titleAr: 'الملف الشخصي واسترجاع البيانات',
    titleEn: 'Profile & Identity Restore',
    answerArVariants: [
      'في تبويب الملف الشخصي تقدر ترفع صورتك (وتنضغط تلقائياً) وتكتب نبذة عنك، وكمان تقدر تسترجع سجلاتك عند تغيير الجهاز باستخدام اسمك ورقم تليفونك المسجل.',
      'لو فتحت من جهاز جديد، استخدم زر استرجاع البيانات داخل الملف الشخصي — بيطابق الاسم ورقم التليفون بدقة عشان يرجع شغلك بأمان.',
    ],
    answerEnVariants: [
      'In Profile you can set a compressed photo and bio, and securely restore your synced records on any device by verifying your name and phone number.',
      'Profile also houses identity-verified device restore so your saved work follows you safely.',
    ],
    actionKey: 'open_profile',
    actionTitleAr: 'الانتقال للملف الشخصي',
    actionTitleEn: 'Open Profile Tab',
    doItLabelAr: 'افتح الملف الشخصي',
    doItLabelEn: 'Open Profile',
    showMeLabelAr: 'ورّيني التبويب فين',
    showMeLabelEn: 'Highlight tab',
    targetSelector: '[data-action="tab-profile"]',
    targetNameAr: 'تبويب الملف الشخصي',
    targetNameEn: 'Profile Tab',
    promptArVariants: [
      'تحب نروح لصفحة الملف الشخصي دلوقتي، ولا أشاورلك على التبويب بتاعها؟',
      'أقدر أنقلك لصفحة البروفايل والاسترجاع فوراً.',
    ],
    promptEnVariants: [
      'Want to switch to your Profile page now or highlight the tab?',
      'I can take you straight to Profile & Restore.',
    ],
    chipsAr: ['البوستات', 'المحادثات', 'طريقة عمل النظام'],
    chipsEn: ['Posts Feed', 'Messages', 'System Workflow'],
  },
  {
    keywords: ['البوستات', 'منشور', 'بوست', 'تحديثات الفريق', 'posts', 'feed', 'post'],
    titleAr: 'صفحة البوستات',
    titleEn: 'Team Posts Feed',
    answerArVariants: [
      'في صفحة البوستات تقدر تنشر تحديثات يومية أو صور ميدانية للفريق، وكل واحد يقدر يعدل أو يحذف بوستاته فقط.',
      'البوستات مساحة مشتركة لأخبار العمل الميداني بالصور والنصوص، ومنفصلة تماماً عن قوالب النظام.',
    ],
    answerEnVariants: [
      'Share updates and field photos in the Posts Feed—complete with compressed image uploads and strict author edit/delete permissions.',
      'Team updates live cleanly in Posts Feed without mixing with shared templates.',
    ],
    actionKey: 'open_posts',
    actionTitleAr: 'فتح صفحة البوستات',
    actionTitleEn: 'Open Posts Feed',
    doItLabelAr: 'افتح البوستات الآن',
    doItLabelEn: 'Open Posts Feed',
    showMeLabelAr: 'ورّيني تبويب البوستات',
    showMeLabelEn: 'Highlight tab',
    targetSelector: '[data-action="tab-posts"]',
    targetNameAr: 'تبويب البوستات',
    targetNameEn: 'Posts Feed Tab',
    promptArVariants: [
      'تحب أفتح لك البوستات حالاً ولا أنورلك تبويبها؟',
      'نقدر نشوف آخر التحديثات في البوستات الآن.',
    ],
    promptEnVariants: [
      'Shall I jump to Posts Feed or highlight its navigation tab?',
      'Open Posts Feed anytime to share updates with your team.',
    ],
    chipsAr: ['المحادثات', 'الملف الشخصي'],
    chipsEn: ['Messages', 'Profile'],
  },
  {
    keywords: ['المحادثات', 'محادثة', 'شات', 'رسائل', 'دردشة', 'chat', 'messages', 'inbox'],
    titleAr: 'المحادثات الداخلية',
    titleEn: 'Private Internal Chat',
    answerArVariants: [
      'من تبويب المحادثات تقدر تراسل أي زميل بشكل خاص ومعزول تماماً بينكما، ولو الإنترنت فصل بتتحفظ الرسالة مؤقتاً وتتبعت تلقائياً لما يرجع.',
      'الشات الداخلي مصمم بخصوصية عالية: رسائلك بينك وبين الطرف الآخر فقط مع عداد للرسائل غير المقروءة.',
    ],
    answerEnVariants: [
      'Exchange private 1-to-1 messages with colleagues in Messages. Unsent messages queue offline and sync automatically when reconnected.',
      'Your conversations stay strictly isolated between the two participants.',
    ],
    actionKey: 'open_chat',
    actionTitleAr: 'فتح المحادثات',
    actionTitleEn: 'Open Messages',
    doItLabelAr: 'افتح المحادثات الآن',
    doItLabelEn: 'Open Messages',
    showMeLabelAr: 'ورّيني تبويب المحادثات',
    showMeLabelEn: 'Highlight tab',
    targetSelector: '[data-action="tab-chat"]',
    targetNameAr: 'تبويب المحادثات',
    targetNameEn: 'Messages Tab',
    promptArVariants: [
      'حابب تفتح المحادثات دلوقتي ولا أشاورلك على مكانها في القائمة؟',
      'أقدر أفتح لك صندوق المحادثات في ثانية.',
    ],
    promptEnVariants: [
      'Want me to switch to Messages or highlight its tab?',
      'Jump right into your conversations whenever ready.',
    ],
    chipsAr: ['البوستات', 'الملف الشخصي'],
    chipsEn: ['Posts Feed', 'Profile'],
  },
  {
    keywords: ['التحليلات', 'إحصائيات', 'رسوم', 'شارت', 'تقرير شامل', 'analytics', 'charts', 'statistics'],
    titleAr: 'التحليلات الشاملة وتخصيصها',
    titleEn: 'Comprehensive Analytics & Layout',
    answerArVariants: [
      'في تبويب التحليلات الشاملة بتلاقي أداء المقاولين وأنواع البلاغات وتطور التأخير، وتقدر دلوقتي ترتب الكروت أو تخفي وتظهر اللي يهمك فقط.',
      'تقدر تخصص شاشة التحليلات بالكامل (إظهار، إخفاء، أو تبديل ترتيب الكروت) ويحفظ النظام ذوقك تلقائياً.',
    ],
    answerEnVariants: [
      'Comprehensive Analytics visualizes contractor SLAs, issue trends, and delay metrics—and now lets you hide, show, and reorder analytics panels.',
      'Customize which analytics cards matter most to your team and save your layout.',
    ],
    actionKey: 'view_analytics',
    actionTitleAr: 'فتح التحليلات الشاملة',
    actionTitleEn: 'Open Analytics',
    doItLabelAr: 'اعرض التحليلات الآن',
    doItLabelEn: 'View Analytics',
    showMeLabelAr: 'شاورلي على تبويب التحليلات',
    showMeLabelEn: 'Highlight tab',
    targetSelector: '[data-action="tab-analytics"]',
    targetNameAr: 'تبويب التحليلات الشاملة',
    targetNameEn: 'Comprehensive Analytics Tab',
    promptArVariants: [
      'تحب أعرض لك صفحة التحليلات الآن، ولا أشاورلك على تبويبها؟',
      'خلينا نشوف الأرقام والمؤشرات مباشرة أو نحدد مكانها.',
    ],
    promptEnVariants: [
      'Switch to Analytics right away or highlight the tab?',
      'Let me open Analytics or show you its tab.',
    ],
    chipsAr: ['تنسيق الإكسيل', 'تصدير Excel'],
    chipsEn: ['Customize Excel Style', 'Export Excel'],
  },
  {
    keywords: ['بحث في الجدول', 'فلتر', 'تصفية', 'ابحث', 'بحث السجل', 'search', 'filter', 'query'],
    titleAr: 'البحث وتصفية السجل',
    titleEn: 'Search & Table Filtering',
    answerArVariants: [
      'اكتب أي كلمة أو رقم أمر عمل أو اسم مقاول في خانة البحث أو استخدم أزرار التصفية (الكل / اليوم / المتأخرة).',
      'البحث الفوري بيجيب لك البلاغات حسب المقاول أو الموقع أو رقم أمر العمل في نفس اللحظة.',
    ],
    answerEnVariants: [
      'Type any work order #, contractor, or site in the quick search box, or toggle Delayed / Today chips.',
      'Instant filtering updates both your preview table and exports.',
    ],
    actionKey: 'search_table',
    actionTitleAr: 'التركيز على البحث',
    actionTitleEn: 'Focus Quick Search',
    doItLabelAr: 'وجّهني للبحث الآن',
    doItLabelEn: 'Focus search box',
    showMeLabelAr: 'شاورلي على خانة البحث',
    showMeLabelEn: 'Point to search',
    targetSelector: '[data-action="search-input"]',
    targetNameAr: 'مربع البحث السريع في الجدول',
    targetNameEn: 'Quick Search Box',
    promptArVariants: [
      'تحب أضع المؤشر في البحث حالاً ولا أنورلك مكانه؟',
      'تقدر كمان تكتب لي رقم البلاغ أو اسم المقاول هنا وأنا أدورلك عليه فوراً!',
    ],
    promptEnVariants: [
      'Focus the search field directly, or just type your query to me here!',
      'I can focus the filter bar or look it up for you myself.',
    ],
    chipsAr: ['عرض البلاغات المتأخرة', 'تصدير Excel'],
    chipsEn: ['Show delayed reports', 'Export Excel'],
  },
  // Owner Dashboard ONLY items
  {
    keywords: ['القوالب', 'إدارة القوالب', 'قوالب الداش بورد', 'قسم القوالب', 'templates', 'manage templates'],
    titleAr: 'إدارة القوالب في الداش بورد',
    titleEn: 'Dashboard Templates Management',
    answerArVariants: [
      'من تبويب «القوالب» في الداش بورد تقدر تراجع القوالب المشتركة، تعدّل اسمها أو وصفها، تعطلها أو تفعلها، وتشوف عدد التجارب ومين جرب كل قالب بدون أي سجلات أو بيانات شخصية.',
    ],
    answerEnVariants: [
      'In the Owner Dashboard Templates tab, inspect shared templates, see trial counts and who tried them, edit names, toggle active visibility, or delete them.',
    ],
    isOwnerOnly: true,
    chipsAr: ['حظر مستخدم', 'طريقتا الحذف'],
    chipsEn: ['Ban user', 'Deletion modes'],
  },
  {
    keywords: ['حظر', 'فك حظر', 'مستخدم محظور', 'ban', 'block', 'unban', 'operators', 'users'],
    titleAr: 'حظر وفك حظر المستخدمين',
    titleEn: 'Ban & Unban Operators',
    answerArVariants: [
      'من تبويب المستخدمين في الداش بورد، تقدر تحظر أي مشغل ميداني أو تفك الحظر عنه مع ظهور شاشة قفل فورية لدى المحظور.',
    ],
    answerEnVariants: [
      'From the Owner Dashboard Users tab, ban or unban any field operator in one click with immediate access lockout.',
    ],
    isOwnerOnly: true,
    actionKey: 'manage_users',
    actionTitleAr: 'إدارة المستخدمين',
    actionTitleEn: 'Manage Users',
    doItLabelAr: 'افتح إدارة المستخدمين',
    doItLabelEn: 'Open Users tab',
    showMeLabelAr: 'شاورلي على مكانها',
    showMeLabelEn: 'Highlight tab',
    targetSelector: '[data-action="users-management"]',
    targetNameAr: 'تبويب المستخدمين في الداش بورد',
    targetNameEn: 'Users Tab in Dashboard',
    promptArVariants: ['تحب أفتح لك تبويب المستخدمين الآن ولا أشاورلك على مكانه؟'],
    promptEnVariants: ['Want me to jump to Users management or point to it?'],
    chipsAr: ['القوالب في الداش بورد', 'طريقتا الحذف'],
    chipsEn: ['Dashboard Templates', 'Deletion modes'],
  },
  {
    keywords: ['حذف', 'مسح', 'delete', 'dashboard_only', 'dashboard_and_user', 'من عندي فقط', 'من عندي ومن عند المستخدم'],
    titleAr: 'طريقتا الحذف وعزل بيانات المستخدم',
    titleEn: 'Owner Deletion Modes & Isolation',
    answerArVariants: [
      'حذف المستخدم العادي يظل محلياً عنده فقط ولا يمس الداش بورد أبداً. أما من الداش بورد فلديك خياران:\n1. من الداش بورد فقط (dashboard_only): يختفي من الداش بورد ولا يُمس عند المستخدم.\n2. من الداش بورد وجهاز المستخدم (dashboard_and_user): يزيله من الجهتين فوراً.',
    ],
    answerEnVariants: [
      'User deletions never remove records from Dashboard. In Dashboard you control both modes:\n1. Dashboard Only: Removes only from Dashboard.\n2. Dashboard & User: Deletes from Dashboard and queues remote removal on the operator device.',
    ],
    isOwnerOnly: true,
    chipsAr: ['حظر مستخدم', 'إدارة القوالب'],
    chipsEn: ['Ban user', 'Manage Templates'],
  },
];

export function processAssistantQuery(
  queryRaw: string,
  context: AssistantContext
): AssistantIntentResult {
  const query = queryRaw.trim().toLowerCase();
  const lang: SupportedLanguage = context.language || 'ar';
  const aName = context.assistantName || (lang === 'en' ? 'Wameed' : 'وميض');
  const activeProgram =
    context.programName || (lang === 'en' ? 'Work Order Reports System' : 'نظام متابعة البلاغات');
  const turn = context.turnCount || 0;
  const way: InteractionWay = context.interactionWay || 'friendly_fun';
  const greeting = formatGreetingWithNickname(context.userNickname, lang);

  if (!query) {
    if (lang === 'en') {
      const welcomeChips = context.isOwner
        ? [
            'System Workflow Diagram',
            'Dashboard Templates',
            'Deletion isolation rules',
            'Customize Excel Table',
          ]
        : [
            'System Workflow Diagram',
            'Customize Excel Table',
            'Program Name & Presets',
            'Profile & Restore',
          ];

      const welcomeText =
        way === 'practical_ops'
          ? `${greeting} I'm ${aName} (${activeProgram}). Ask for a report or ask me to point to any button.`
          : way === 'quiet_edge'
          ? `${greeting} ${aName} is quietly ready whenever you need quick guidance.`
          : `${greeting} I'm ${aName} inside "${activeProgram}". Ask me about any record or button location!`;

      return {
        text: welcomeText,
        suggestionChips: welcomeChips,
      };
    }

    const welcomeChips = context.isOwner
      ? [
          'طريقة عمل النظام',
          'إدارة القوالب في الداش بورد',
          'طريقتا الحذف وعزل البيانات',
          'تخصيص شكل جدول الإكسيل',
        ]
      : [
          'طريقة عمل النظام',
          'تخصيص شكل جدول الإكسيل',
          'تخصيص اسم البرنامج والحقول',
          'الملف الشخصي والاسترجاع',
        ];

    const welcomeTextAr =
      way === 'practical_ops'
        ? `${greeting} معك ${aName} في "${activeProgram}". اكتب رقم بلاغ أو اطلب دلّك على أي أداة.`
        : way === 'quiet_edge'
        ? `${greeting} ${aName} معك بهدوء على الطرف وقتما احتجت أي معلومة.`
        : `${greeting} أنا ${aName} داخل "${activeProgram}". اسألني عن أي بلاغ أو مكان أي زر، وللألعاب افتح قسم «الصديق» في الإعدادات!`;

    return {
      text: welcomeTextAr,
      suggestionChips: welcomeChips,
    };
  }

  // System workflow diagram check
  if (
    query.includes('طريقة عمل النظام') ||
    query.includes('مخطط النظام') ||
    query.includes('كيف يعمل النظام') ||
    query.includes('سير العمل') ||
    query.includes('workflow') ||
    query.includes('architecture') ||
    query.includes('system diagram') ||
    query.includes('how it works')
  ) {
    if (lang === 'en') {
      return {
        text: `Here is how **${activeProgram}** (v${context.currentVersion}) flows end-to-end:`,
        workflowDiagram: getSystemWorkflowSteps('en', context.isOwner),
        suggestionChips: ['Customize Excel Table', 'Program Name & Presets', 'Profile & Restore'],
      };
    }

    return {
      text: `إليك دورة العمل المتكاملة داخل **${activeProgram}** (v${context.currentVersion}):`,
      workflowDiagram: getSystemWorkflowSteps('ar', context.isOwner),
      suggestionChips: ['تخصيص شكل جدول الإكسيل', 'تخصيص اسم البرنامج والحقول', 'الملف الشخصي والاسترجاع'],
    };
  }

  // Owner-only Firewall (bans, dual deletion, Dashboard Templates tab)
  const asksAboutDashboardTemplates =
    query.includes('القوالب') ||
    query.includes('قسم القوالب') ||
    query.includes('إدارة القوالب') ||
    query.includes('templates') ||
    query.includes('template manager');

  const isAskingAboutOwnerFeatures =
    query.includes('حظر') ||
    query.includes('ban') ||
    query.includes('block user') ||
    query.includes('طريقتا الحذف') ||
    query.includes('من عندي ومن عند المستخدم') ||
    query.includes('dashboard_only') ||
    query.includes('dashboard_and_user') ||
    (asksAboutDashboardTemplates && !query.includes('اسم البرنامج'));

  if (isAskingAboutOwnerFeatures && !context.isOwner) {
    if (lang === 'en') {
      return {
        text: `This governance control (operator bans, central deletions, and shared-template management) is reserved for the account owner.\n\nIn your workspace you can freely add records, style Excel exports, customize your own program labels, message teammates, or restore your backup.`,
        suggestionChips: [
          'Customize Excel Table',
          'Program Name & Presets',
          'Profile & Restore',
          'System Workflow Diagram',
        ],
      };
    }

    return {
      text: `هذا الجزء (حظر المشغلين، الحذف المركزي، وإدارة القوالب المشتركة) مخصص لصلاحيات المالك فقط.\n\nفي واجهتك الحالية يمكنك تسجيل السجلات وتصدير الإكسيل بتنسيقك الخاص وتخصيص اسم برنامجك وحقوله، والتواصل في البوستات والمحادثات.`,
      suggestionChips: [
        'تخصيص شكل جدول الإكسيل',
        'تخصيص اسم البرنامج والحقول',
        'الملف الشخصي والاسترجاع',
        'طريقة عمل النظام',
      ],
    };
  }

  // Search Knowledge Base
  for (const kb of FEATURE_KNOWLEDGE_BASE) {
    if (kb.isOwnerOnly && !context.isOwner) {
      continue;
    }

    if (kb.keywords.some((kw) => query.includes(kw))) {
      const title = lang === 'en' ? kb.titleEn : kb.titleAr;
      const answer = pickNaturalPhrase(
        query,
        lang === 'en' ? kb.answerEnVariants : kb.answerArVariants,
        turn
      );
      let promptText = `**${title}**\n\n${answer}`;

      let serviceAction: AssistantServiceAction | undefined;
      if (kb.actionKey) {
        const actionPrompt = pickNaturalPhrase(
          query + '_prompt',
          lang === 'en' ? kb.promptEnVariants || ['How should we proceed?'] : kb.promptArVariants || ['تحب نبدأ دلوقتي؟'],
          turn
        );
        serviceAction = {
          actionKey: kb.actionKey,
          actionTitle: lang === 'en' ? kb.actionTitleEn! : kb.actionTitleAr!,
          doItLabel: lang === 'en' ? kb.doItLabelEn || 'Open now' : kb.doItLabelAr || 'افتحها الآن',
          showMeLabel: lang === 'en' ? kb.showMeLabelEn || 'Point to it' : kb.showMeLabelAr || 'شاورلي فين',
          targetSelector: kb.targetSelector || '',
          targetName: lang === 'en' ? kb.targetNameEn! : kb.targetNameAr!,
          actionPrompt,
        };
        promptText += `\n\n${actionPrompt}`;
      }

      const wantsLocationGuide =
        /(أين|فين|وين|مكان|شاور|دلني|دلّني|وريني|ورّيني|where is|show me|point to|locate)/i.test(
          query
        );

      return {
        text: promptText,
        serviceAction,
        suggestionChips: lang === 'en' ? kb.chipsEn : kb.chipsAr,
        autoGuide: Boolean(wantsLocationGuide && serviceAction?.targetSelector),
      };
    }
  }

  // Search Reports
  const cleanTerm = query
    .replace(/بحث عن بلاغ|بلاغ رقم|رقم البلاغ|بلاغ|أمر عمل|المقاول|تقرير رقم|search report|report #|report id|wo #/gi, '')
    .trim();
  const searchKeyword = cleanTerm.length >= 2 ? cleanTerm : query;

  const matchedReports = context.reports.filter((r) => {
    const idMatch = String(r.id || '').toLowerCase().includes(searchKeyword);
    const woMatch = String(r.workOrder || '').toLowerCase().includes(searchKeyword);
    const contractorMatch = String(r.contractor || '').toLowerCase().includes(searchKeyword);
    const issueMatch =
      String(r.reportIssue || '').toLowerCase().includes(searchKeyword) ||
      String(r.assignmentIssue || '').toLowerCase().includes(searchKeyword);
    const locMatch = String(r.location || '').toLowerCase().includes(searchKeyword);
    const typeMatch = String(r.reportType || '').toLowerCase().includes(searchKeyword);
    return idMatch || woMatch || contractorMatch || issueMatch || locMatch || typeMatch;
  });

  if (matchedReports.length === 1) {
    const rep = matchedReports[0];
    if (lang === 'en') {
      return {
        text: `Found a match for "${queryRaw}":\n${formatReportSummary(rep, 'en')}`,
        reportCards: [rep],
        suggestionChips: ['Open Report Details', 'Search another record', 'Customize Excel Table'],
      };
    }

    return {
      text: `لقيت سجل مطابق لـ "${queryRaw}":\n${formatReportSummary(rep, 'ar')}`,
      reportCards: [rep],
      suggestionChips: ['فتح تفاصيل البلاغ', 'بحث عن سجل آخر', 'تخصيص شكل جدول الإكسيل'],
    };
  } else if (matchedReports.length > 1) {
    const topMatches = matchedReports.slice(0, 5);
    if (lang === 'en') {
      return {
        text: `Found ${matchedReports.length} records matching "${queryRaw}". Here are the first ${topMatches.length}:`,
        reportCards: topMatches,
        suggestionChips: ['Focus quick search', 'Export Excel'],
      };
    }

    return {
      text: `فيه ${matchedReports.length} سجلات تطابق "${queryRaw}" — أعرض لك أول ${topMatches.length}:`,
      reportCards: topMatches,
      suggestionChips: ['التركيز على البحث', 'تصدير Excel'],
    };
  }

  // Fallback
  if (lang === 'en') {
    const fallbackChips = context.isOwner
      ? ['System Workflow Diagram', 'Dashboard Templates', 'Deletion isolation rules', 'Customize Excel Table']
      : ['System Workflow Diagram', 'Customize Excel Table', 'Program Name & Presets', 'Profile & Restore'];

    const opener = pickNaturalPhrase(
      query,
      [
        `Hmm, I couldn't spot a record or tool matching "${queryRaw}".`,
        `Nothing popped up for "${queryRaw}" just yet.`,
      ],
      turn
    );

    return {
      text: `${opener}\nTry typing a work order number, contractor name, or pick one of these shortcuts:`,
      suggestionChips: fallbackChips,
    };
  }

  const fallbackChips = context.isOwner
    ? ['طريقة عمل النظام', 'إدارة القوالب في الداش بورد', 'طريقتا الحذف وعزل البيانات', 'تخصيص شكل جدول الإكسيل']
    : ['طريقة عمل النظام', 'تخصيص شكل جدول الإكسيل', 'تخصيص اسم البرنامج والحقول', 'الملف الشخصي والاسترجاع'];

  const openerAr = pickNaturalPhrase(
    query,
    [
      `ما وصلت لشيء يطابق "${queryRaw}" بالضبط.`,
      `لم أجد بلاغاً أو أداة بهذا الاسم "${queryRaw}".`,
    ],
    turn
  );

  return {
    text: `${openerAr}\nجرّب تكتب رقم أمر العمل أو اسم المقاول، أو اسألني عن أي ميزة من الاختصارات تحت:`,
    suggestionChips: fallbackChips,
  };
}
