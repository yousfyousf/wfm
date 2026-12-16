import { ReportRecord } from './reportLogic';
import { SupportedLanguage } from './i18n';
import type { InteractionWay } from './companionConfig';
import type { TemplateKind } from './templateLabels';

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
    | 'open_chat'
    | 'show_delayed'
    | 'import_excel'
    | 'open_excel_tab';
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
  /** نوع القالب الحالي لتسميات الصديق الخاصة به */
  templateKind?: TemplateKind;
  turnCount?: number;
  /** القسم الحالي على الشاشة (workspace/analytics/excel/posts/...) */
  screenSection?: string;
  selectedMonth?: string;
  /** نية الرد السابق لأسئلة المتابعة مثل «كمّل» */
  lastIntentId?: string;
}

export interface AssistantIntentResult {
  intentId?: string;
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

export function getResponsiveCompanionSize(
  viewportWidth: number,
  isDesktopApp = false
): number {
  if (!Number.isFinite(viewportWidth) || viewportWidth <= 0) {
    return 62;
  }
  if (viewportWidth >= 1024 || (isDesktopApp && viewportWidth >= 768)) {
    return 88;
  }
  if (viewportWidth >= 768) {
    return 76;
  }
  return 62;
}

export function clampFlamePosition(
  x: number,
  y: number,
  viewportWidth: number,
  viewportHeight: number,
  flameSize = 62,
  minTopClearance?: number
): FlamePosition {
  const safeW = Math.max(320, Number.isFinite(viewportWidth) && viewportWidth > 0 ? viewportWidth : 1024);
  const safeH = Math.max(360, Number.isFinite(viewportHeight) && viewportHeight > 0 ? viewportHeight : 768);
  const safeSize = Math.max(24, Number.isFinite(flameSize) && flameSize > 0 ? flameSize : 62);
  const minX = safeW >= 1024 ? 18 : 10;
  const maxX = Math.max(minX, safeW - safeSize - minX);
  const defaultMinY = safeW < 768 ? 168 : 82; // Keep clear of single-row desktop header & wrapped mobile header+nav bar
  const minY = Math.max(
    defaultMinY,
    typeof minTopClearance === 'number' && Number.isFinite(minTopClearance)
      ? Math.ceil(minTopClearance)
      : defaultMinY
  );
  const bottomPad = safeW >= 1024 ? 24 : 16;
  const maxY = Math.max(minY, safeH - safeSize - bottomPad);

  const safeX = Number.isFinite(x) ? x : minX;
  const safeY = Number.isFinite(y) ? y : maxY;

  return {
    x: Math.round(Math.min(Math.max(safeX, minX), maxX)),
    y: Math.round(Math.min(Math.max(safeY, minY), maxY)),
  };
}

export function snapFlamePositionToSideEdge(
  x: number,
  y: number,
  viewportWidth: number,
  viewportHeight: number,
  flameSize = 62,
  minTopClearance?: number
): FlamePosition {
  const safeW = Math.max(320, Number.isFinite(viewportWidth) && viewportWidth > 0 ? viewportWidth : 1024);
  const safeSize = Math.max(24, Number.isFinite(flameSize) && flameSize > 0 ? flameSize : 62);
  const clamped = clampFlamePosition(x, y, safeW, viewportHeight, safeSize, minTopClearance);
  const minX = safeW >= 1024 ? 18 : 10;
  const maxX = Math.max(minX, safeW - safeSize - minX);
  const centerX = clamped.x + safeSize / 2;
  const snappedX = centerX < safeW / 2 ? minX : maxX;
  return {
    x: snappedX,
    y: clamped.y,
  };
}

export function computeFlameBubblePlacement(
  y: number,
  topThreshold = 132,
  minTopClearance = 0
): 'top' | 'bottom' {
  const effectiveThreshold = Math.max(topThreshold, Math.ceil(minTopClearance) + 74);
  return y < effectiveThreshold ? 'bottom' : 'top';
}

export function getDefaultFlamePosition(
  viewportWidth: number,
  viewportHeight: number,
  isRtl: boolean,
  flameSize = 62,
  minTopClearance?: number
): FlamePosition {
  const safeW = Math.max(320, Number.isFinite(viewportWidth) && viewportWidth > 0 ? viewportWidth : 1024);
  const safeH = Math.max(360, Number.isFinite(viewportHeight) && viewportHeight > 0 ? viewportHeight : 768);
  const sideInset = safeW >= 1024 ? 18 : 10;
  const bottomInset = safeW >= 1024 ? 32 : 24;
  // Start cleanly anchored on left or right edge well clear of center form titles and inputs
  const rawX = isRtl ? sideInset : safeW - flameSize - sideInset;
  const rawY = safeH - flameSize - bottomInset;
  return snapFlamePositionToSideEdge(rawX, rawY, safeW, safeH, flameSize, minTopClearance);
}

export function resolveValidSavedPosition(
  raw: unknown,
  viewportWidth: number,
  viewportHeight: number,
  isRtl: boolean,
  flameSize = 62,
  minTopClearance?: number
): { position: FlamePosition; wasCorrected: boolean } {
  const fallback = getDefaultFlamePosition(viewportWidth, viewportHeight, isRtl, flameSize, minTopClearance);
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
  const snapped = snapFlamePositionToSideEdge(obj.x, obj.y, viewportWidth, viewportHeight, flameSize, minTopClearance);
  const wasCorrected = snapped.x !== Math.round(obj.x) || snapped.y !== Math.round(obj.y);
  return { position: snapped, wasCorrected };
}

export function computeAssistantPanelPosition(
  flamePos: FlamePosition,
  viewportWidth: number,
  viewportHeight: number,
  desiredWidth = 330,
  desiredHeight = 400,
  flameSize = 62,
  minTopClearance = 64
): AssistantPanelPlacement {
  const safeW = Math.max(320, viewportWidth || 1024);
  const safeH = Math.max(420, viewportHeight || 768);
  const margin = 12;
  const minTop = Math.max(64, Math.ceil(minTopClearance || 64));

  const width = Math.min(desiredWidth, safeW - margin * 2);
  const height = Math.min(desiredHeight, Math.max(240, Math.round(safeH - minTop - margin * 2)), Math.round(safeH * 0.62));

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
  if (top < minTop) {
    top = Math.min(flamePos.y, safeH - height - margin);
  }
  top = Math.min(Math.max(minTop, top), Math.max(minTop, safeH - height - margin));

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
  flameSize = 62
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
    const clamped = clampFlamePosition(cand.x, cand.y, viewportWidth, viewportHeight, flameSize);
    const overlapsHoriz = clamped.x < rect.right + 4 && clamped.x + flameSize > rect.left - 4;
    const overlapsVert = clamped.y < rect.bottom + 4 && clamped.y + flameSize > rect.top - 4;
    if (!(overlapsHoriz && overlapsVert)) {
      return clamped;
    }
  }

  return clampFlamePosition(rect.right + gap, rect.bottom + gap, viewportWidth, viewportHeight, flameSize);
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
  minTopClearance?: number;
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
    params.minTopClearance
  );

  if (!params.isInputFocused && !params.hasOpenModal) {
    return { position: clampedPref, isAvoidingOverlay: false };
  }

  // Park neatly strictly below header/nav tabs and away from active inputs & modal footers
  const defaultMinY = safeW < 768 ? 168 : 82;
  const safeTopClearance = Math.max(
    defaultMinY,
    typeof params.minTopClearance === 'number' && Number.isFinite(params.minTopClearance)
      ? Math.ceil(params.minTopClearance)
      : defaultMinY
  );
  const preferLeftCorner = Boolean(params.isRtl);
  const candidateX = preferLeftCorner ? (safeW >= 1024 ? 18 : 10) : safeW - flameSize - (safeW >= 1024 ? 18 : 10);
  const candidateY = Math.max(safeTopClearance, safeW < 768 ? 172 : 84);

  if (params.activeInputRect) {
    const overlapsCandidate =
      candidateX < params.activeInputRect.right + 16 &&
      candidateX + flameSize > params.activeInputRect.left - 16 &&
      candidateY < params.activeInputRect.bottom + 16 &&
      candidateY + flameSize > params.activeInputRect.top - 16;

    if (overlapsCandidate) {
      const altX = preferLeftCorner ? safeW - flameSize - (safeW >= 1024 ? 18 : 10) : (safeW >= 1024 ? 18 : 10);
      return {
        position: clampFlamePosition(altX, candidateY, safeW, safeH, flameSize, safeTopClearance),
        isAvoidingOverlay: true,
      };
    }
  }

  return {
    position: clampFlamePosition(candidateX, candidateY, safeW, safeH, flameSize, safeTopClearance),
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

  return clampFlamePosition(nextX, nextY, safeW, safeH, flameSize);
}

export function getCompanionLivingBubble(params: {
  lang: SupportedLanguage;
  way: InteractionWay;
  mood: 'idle' | 'playing' | 'dancing' | 'hiding' | 'bored' | 'sleeping';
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
    return lang === 'en'
      ? nick
        ? `Dancing with full energy, ${nick}! ♪`
        : 'Vibing with cheerful energy! ♪ ♫'
      : nick
      ? `أرقص بحماس معك يا ${nick}! ♪`
      : 'رقصة سريعة لتجديد النشاط! ♪ ♫';
  }

  if (mood === 'hiding') {
    return lang === 'en'
      ? nick
        ? `Shh ${nick}... guess where I'm peeking from!`
        : 'Peekaboo! Can you spot me near the edge?'
      : nick
      ? `هشش يا ${nick}.. خمن أين أختبئ؟`
      : 'غميضة! هل تلاحظني عند طرف الشاشة؟';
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

export function getDanceReactionSpeech(
  lang: SupportedLanguage,
  way: InteractionWay,
  userNickname?: string,
  turnCount = 0
): string {
  const nick = cleanNickname(userNickname);
  if (way === 'practical_ops') {
    return lang === 'en' ? 'Quick energy boost complete!' : 'تحديث سريع للنشاط — جاهز للمتابعة!';
  }
  const optionsAr = [
    nick ? `رقصة النصر معك يا ${nick}! ♪ ♫` : 'هيا نرقص قليلاً لتجديد النشاط! ♪ ♫',
    nick ? `إيقاع رائع يا ${nick}! ♫` : 'طاقة إيجابية عالية وإيقاع ممتع! ♪',
  ];
  const optionsEn = [
    nick ? `Celebration dance with you, ${nick}! ♪ ♫` : 'Quick happy dance for fresh energy! ♪ ♫',
    nick ? `Smooth groove, ${nick}! ♫` : 'Upbeat rhythm activated! ♪',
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
      'أفتح لك نموذج التسجيل فوراً، وبمجرد إدخال الوقت يُحسب التأخير تلقائياً.',
      'من نموذج الإدخال السريع تُحتسب دقائق الإسناد مباشرة أثناء الكتابة.',
    ],
    answerEnVariants: [
      'I can open the entry form right away — assignment delay calculates live.',
      'Use the quick entry panel to register records with live delay calculation.',
    ],
    actionKey: 'new_report',
    actionTitleAr: 'فتح نموذج التسجيل',
    actionTitleEn: 'Open Entry Form',
    doItLabelAr: 'افتحه الآن',
    doItLabelEn: 'Open form now',
    showMeLabelAr: 'دلّني على مكانه',
    showMeLabelEn: 'Point to it',
    targetSelector: '[data-action="new-report"]',
    targetNameAr: 'نموذج تسجيل السجل الجديد',
    targetNameEn: 'New Record Entry Form',
    promptArVariants: [
      'أجهز لك النموذج أم أشير إلى مكانه أولاً؟',
      'يمكنك البدء من الأعلى أو أفتحه لك مباشرة.',
    ],
    promptEnVariants: [
      'Open the form now or highlight it briefly?',
      'Jump straight in or spotlight the form?',
    ],
    chipsAr: ['طريقة عمل النظام', 'تخصيص شكل جدول الإكسيل', 'كيف يحسب التأخير؟'],
    chipsEn: ['System Workflow Diagram', 'Customize Excel Table', 'How is delay calculated?'],
  },
  {
    keywords: ['تنسيق الإكسيل', 'شكل الجدول', 'شكل جدول الإكسيل', 'تخصيص شكل جدول الإكسيل', 'ستايل الإكسيل', 'تخصيص الجدول', 'excel style', 'table style', 'excel format'],
    titleAr: 'تخصيص شكل جدول الإكسيل',
    titleEn: 'Excel Table Style Customizer',
    answerArVariants: [
      'من أيقونة تنسيق الإكسيل العلوية يمكنك تعديل الألوان والقالب وتجميد الترويسة لكل قالب بشكل مستقل.',
      'خصص ألوان الترويسة والصفوف والتجميع لكل قالب بحرية دون اختلاط بين القوالب.',
    ],
    answerEnVariants: [
      'Open Excel Format from the top bar to pick presets, header colors, and freeze panes per isolated template.',
      'Customize spreadsheet styles independently for each template with live preview.',
    ],
    actionKey: 'excel_style',
    actionTitleAr: 'فتح تخصيص شكل الإكسيل',
    actionTitleEn: 'Open Excel Style Customizer',
    doItLabelAr: 'افتح نافذة التنسيق',
    doItLabelEn: 'Open customizer',
    showMeLabelAr: 'دلّني على الأيقونة',
    showMeLabelEn: 'Highlight icon',
    targetSelector: '[data-action="tab-excel"]',
    targetNameAr: 'تبويب مواصفات Excel في الشريط',
    targetNameEn: 'Excel Specification Tab',
    promptArVariants: [
      'نفتح نافذة التنسيق أم أشير إلى أيقونتها العلوية؟',
      'أفتح لك المعاينة الحية فوراً؟',
    ],
    promptEnVariants: [
      'Open the live Excel style customizer or highlight the icon?',
      'Launch the live style preview now?',
    ],
    chipsAr: ['تصدير Excel', 'تخصيص اسم البرنامج والحقول', 'التحليلات الشاملة'],
    chipsEn: ['Export Excel File', 'Program Name & Fields', 'Comprehensive Analytics'],
  },
  {
    keywords: ['اسم البرنامج', 'كميات الضخ', 'الليفل', 'تغيير المسميات', 'الأعمدة', 'استيراد قالب', 'تصدير قالب', 'استيراد القالب', 'program name', 'preset', 'pumping', 'level', 'columns', 'import template', 'export template'],
    titleAr: 'تخصيص الحقول واستيراد القوالب',
    titleEn: 'Fields & Template Import',
    answerArVariants: [
      'أضف قوالب جديدة (مثل الضخ أو الليفل) بجانب «لوحة البلاغات» مع إبقاء بياناتك وسجلاتك الأصلية سليمة ومستقلة.',
      'كل قالب يُضاف يعمل بمساحته وتسمياته المستقلة تماماً دون تعديل «لوحة البلاغات».',
    ],
    answerEnVariants: [
      'Add isolated domain templates (Pumping, Levels, or custom) beside Reports Board while keeping all records intact.',
      'Each template keeps its own isolated columns and labels cleanly separated.',
    ],
    actionKey: 'program_customizer',
    actionTitleAr: 'تخصيص البرنامج والحقول',
    actionTitleEn: 'Customize Program & Fields',
    doItLabelAr: 'افتح نافذة التخصيص',
    doItLabelEn: 'Customize now',
    showMeLabelAr: 'ورّيني فين تتعدل',
    showMeLabelEn: 'Show location',
    targetSelector: '[data-action="theme-settings"]',
    targetNameAr: 'زر الإعدادات (الترس) في الشريط العلوي',
    targetNameEn: 'Settings Gear Button',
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
    keywords: ['تحديث', 'إصدار', 'نسخة', 'update', 'github', 'version', 'check update'],
    titleAr: 'التحقق من التحديثات',
    titleEn: 'Updates & Release Info',
    answerArVariants: [
      'أنت على الإصدار v{version} حالياً. نافذة التحديث بتعرض الحجم الفعلي للملف على منصتك وتاريخ النشر من GitHub بدقة مع خيار التخطي.',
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
      'في صفحة البوستات تقدر تنشر تحديثات يومية أو صور ميدانية للفريق، وكل واحد يقدر يعدّل بوستاته، أما حذف أي بوست أو رسالة فهو صلاحية الداش بورد (المالك) فقط.',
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
      'Comprehensive Analytics visualizes contractor SLAs, issue trends, and delay metrics—and now lets you hide, show, and reorder dashboard panels.',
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


/**
 * تطبيع سؤال المستخدم للمطابقة: تشكيل، ة/ه، ى/ي، همزات، أرقام عربية،
 * وعلامات ترقيم — حتى يفهم الصديق الصياغات العامية والمختلفة إملائياً.
 */
export function normalizeAssistantQuery(raw: string): string {
  return (raw || '')
    .toLowerCase()
    .replace(/[ً-ٰٟ]/g, '')
    .replace(/[إأآا]/g, 'ا')
    .replace(/ة/g, 'ه')
    .replace(/ى/g, 'ي')
    .replace(/ؤ/g, 'و')
    .replace(/ئ/g, 'ي')
    .replace(/[٠-٩]/g, (d) => String('٠١٢٣٤٥٦٧٨٩'.indexOf(d)))
    .replace(/[۰-۹]/g, (d) => String('۰۱۲۳۴۵۶۷۸۹'.indexOf(d)))
    .replace(/[؟?!.،,؛:«»"']/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

export interface AssistantReportStats {
  total: number;
  delayed: number;
  onTime: number;
  today: number;
  thisMonth: number;
  avgDelayMinutes: number;
  worstDelayMinutes: number;
  missingPhotos: number;
  topLocation: { name: string; count: number } | null;
  topContractor: { name: string; count: number } | null;
  delayedReports: ReportRecord[];
}

/** إحصائيات حقيقية من سجلات الشاشة الحالية — لا أرقام مخترعة. */
export function computeAssistantReportStats(
  reports: ReportRecord[],
  now: Date = new Date()
): AssistantReportStats {
  const pad = (n: number) => String(n).padStart(2, '0');
  const todayKey = `${pad(now.getDate())}-${pad(now.getMonth() + 1)}-${now.getFullYear()}`;
  const monthKey = `${pad(now.getMonth() + 1)}-${now.getFullYear()}`;
  const delayedReports = reports
    .filter((r) => (Number(r.assignmentDelayMinutes) || 0) > 15)
    .sort(
      (a, b) =>
        (Number(b.assignmentDelayMinutes) || 0) -
        (Number(a.assignmentDelayMinutes) || 0)
    );
  const countBy = (pick: (r: ReportRecord) => string) => {
    const map = new Map<string, number>();
    for (const r of reports) {
      const key = (pick(r) || '').trim();
      if (key) map.set(key, (map.get(key) || 0) + 1);
    }
    let best: { name: string; count: number } | null = null;
    for (const [name, count] of map) {
      if (!best || count > best.count) best = { name, count };
    }
    return best;
  };
  const totalDelay = reports.reduce(
    (sum, r) => sum + (Number(r.assignmentDelayMinutes) || 0),
    0
  );
  return {
    total: reports.length,
    delayed: delayedReports.length,
    onTime: reports.length - delayedReports.length,
    today: reports.filter((r) => r.operationDate === todayKey).length,
    thisMonth: reports.filter(
      (r) =>
        r.monthYear === monthKey ||
        (r.operationDate || '').endsWith(monthKey)
    ).length,
    avgDelayMinutes:
      reports.length > 0 ? Math.round(totalDelay / reports.length) : 0,
    worstDelayMinutes: delayedReports[0]
      ? Number(delayedReports[0].assignmentDelayMinutes) || 0
      : 0,
    missingPhotos: reports.filter(
      (r) => !r.beforeImageDataUrl && !r.afterImageDataUrl
    ).length,
    topLocation: countBy((r) => r.location),
    topContractor: countBy((r) => r.contractor),
    delayedReports,
  };
}

function makeServiceAction(params: {
  actionKey: AssistantServiceAction['actionKey'];
  lang: SupportedLanguage;
  titleAr: string;
  titleEn: string;
  doAr: string;
  doEn: string;
  selector: string;
  targetAr: string;
  targetEn: string;
  promptAr: string;
  promptEn: string;
}): AssistantServiceAction {
  const en = params.lang === 'en';
  return {
    actionKey: params.actionKey,
    actionTitle: en ? params.titleEn : params.titleAr,
    doItLabel: en ? params.doEn : params.doAr,
    showMeLabel: en ? 'Point to it' : 'دلّني على مكانه',
    targetSelector: params.selector,
    targetName: en ? params.targetEn : params.targetAr,
    actionPrompt: en ? params.promptEn : params.promptAr,
  };
}

const FOLLOW_UP_DETAILS: Record<string, { ar: string; en: string }> = {
  stats: {
    ar: 'تفصيل أكثر: البلاغ المتأخر هو ما تجاوز إسناده 15 دقيقة، ويطلب البرنامج توثيق سبب التأخير. من التحليلات الشاملة ترى أداء كل مقاول ونوع بلاغ عبر الشهور، ومن اللوحة تقدر تصفّي «المتأخرة» فقط.',
    en: 'More detail: a report counts as delayed past 15 assignment minutes and needs a documented reason. Comprehensive Analytics breaks this down by contractor and type across months.',
  },
  delayed: {
    ar: 'نصيحة عملية: راجع أسباب التأخير المتكررة في عمود «مشكلة الإسناد»، وصدّر المتأخرة وحدها بعد تصفيتها من اللوحة لمتابعتها مع المقاول.',
    en: 'Practical tip: review recurring delay reasons, then filter delayed-only on the board and export that list for contractor follow-up.',
  },
  flowmeter: {
    ar: 'تفاصيل الفلوميتر: الكمية اليومية = بعد − قبل بصيغة حية في Excel، والقراءة المرحّلة تظهر مائلة، والسالبة تُعلَّم بالأحمر. قسم المؤشرات يعرض الإجمالي والمتوسط وأعلى منطقة ويوم الذروة ومقارنة الشهر السابق، والاستيراد الذكي يقرأ ملف الشهر ويراجعه معك قبل الحفظ.',
    en: 'Flowmeter details: daily quantity = after − before as a live Excel formula, carried readings are italic, negatives flagged red. Indicators show totals, averages, top region, peak day and previous-month change; smart import reviews the file with you before saving.',
  },
  import_excel: {
    ar: 'عند الاستيراد يراجع البرنامج الصفوف المكررة والتواريخ والأوقات قبل الدمج، ولا يستبدل سجلاتك بصمت. ملف الفلوميتر الشهري له استيراد ذكي خاص داخل قالب الفلوميتر.',
    en: 'Import reviews duplicates, dates and times before merging and never silently replaces your records. Monthly flowmeter files have their own smart import inside the flowmeter template.',
  },
  excel_images: {
    ar: 'الصورة مرتبطة بخليتها بمرساة قياسية twoCellAnchor وبصيغة PNG/JPEG المتوافقة مع إصدارات Excel القديمة والحديثة، فتظهر عند من ترسل لهم الملف وتكبر وتصغر مع عرض العمود وارتفاع الصف.',
    en: 'Images are anchored to their cell with a standard twoCellAnchor in PNG/JPEG, compatible with old and new Excel, and resize with column width and row height.',
  },
  excel_style: {
    ar: 'كل خيار تنسيق يظهر فوراً على لوحة البلاغات ويُحفظ، ثم يخرج نفسه في ملف Excel: الخطوط والحدود والمحاذاة والتجميد والفلاتر وتنسيق الأرقام وإعدادات الطباعة.',
    en: 'Every formatting option previews live on the board, is saved, and is written identically into the exported Excel file.',
  },
  community: {
    ar: 'المجتمع منفصل عن بيانات البلاغات: البوستات للتحديثات والصور الميدانية، والمحادثات خاصة بين طرفين، والملاحظات للبحث السريع. حذف بوستات الآخرين صلاحية الداش بورد فقط.',
    en: 'Community is separate from report data: posts for updates/photos, private 1-to-1 chat, searchable notes. Deleting others\u2019 posts is dashboard-only.',
  },
};


export function processAssistantQuery(
  queryRaw: string,
  context: AssistantContext
): AssistantIntentResult {
  const query = normalizeAssistantQuery(queryRaw);
  const stats = computeAssistantReportStats(context.reports || []);
  const lang: SupportedLanguage = context.language || 'ar';
  const aName = context.assistantName || (lang === 'en' ? 'Wameed' : 'وميض');
  const activeProgram =
    context.programName || (lang === 'en' ? 'Work Order Reports System' : 'نظام متابعة البلاغات');
  const turn = context.turnCount || 0;
  const way: InteractionWay = context.interactionWay || 'friendly_fun';
  const greeting = formatGreetingWithNickname(context.userNickname, lang);
  const isFlowmeterContext =
    context.templateKind === 'flowmeter' ||
    /فلوميتر|فولميتر|فولوميتر|flowmeter/i.test(context.programName || '');

  if (!query) {
    if (lang === 'en') {
      const welcomeChips = isFlowmeterContext
        ? ['Readings summary', 'Flowmeter template', 'Customize Excel Table']
        : context.isOwner
          ? [
              'Reports summary',
              'Delayed reports',
              'Dashboard Templates',
              'Customize Excel Table',
            ]
          : [
              'Reports summary',
              'Delayed reports',
              'Customize Excel Table',
              'Flowmeter template',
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

    const welcomeChips = isFlowmeterContext
      ? ['ملخص القراءات', 'قالب الفلوميتر', 'تخصيص شكل جدول الإكسيل']
      : context.isOwner
        ? [
            'ملخص البلاغات',
            'البلاغات المتأخرة',
            'إدارة القوالب في الداش بورد',
            'تخصيص شكل جدول الإكسيل',
          ]
        : [
            'ملخص البلاغات',
            'البلاغات المتأخرة',
            'قالب الفلوميتر',
            'تخصيص شكل جدول الإكسيل',
          ];

    const welcomeTextAr =
      isFlowmeterContext
        ? `${greeting} أنا ${aName} في "${activeProgram}". اسألني عن قراءات المناطق والكمية والمؤشرات أو أي أداة!`
        : way === 'practical_ops'
          ? `${greeting} معك ${aName} في "${activeProgram}". اكتب رقم بلاغ أو اطلب دلّك على أي أداة.`
          : way === 'quiet_edge'
            ? `${greeting} ${aName} معك بهدوء على الطرف وقتما احتجت أي مساعدة.`
            : `${greeting} أنا ${aName} في "${activeProgram}". اسألني عن أي بلاغ أو أداة، والألعاب داخل «الإعدادات ← الصديق»!`;

    return {
      text: welcomeTextAr,
      suggestionChips: welcomeChips,
    };
  }

  const has = (...words: string[]) =>
    words.some((w) => query.includes(normalizeAssistantQuery(w)));
  const chipsAr = isFlowmeterContext
    ? ['ملخص القراءات', 'قالب الفلوميتر', 'تخصيص شكل جدول الإكسيل']
    : ['ملخص البلاغات', 'البلاغات المتأخرة', 'قالب الفلوميتر', 'تخصيص شكل جدول الإكسيل'];
  const chipsEn = isFlowmeterContext
    ? ['Readings summary', 'Flowmeter template', 'Customize Excel Table']
    : ['Reports summary', 'Delayed reports', 'Flowmeter template', 'Customize Excel Table'];

  // تحية / شكر / مساعدة
  if (
    /^(مرحبا|هلا|السلام|سلام|صباح|مساء|اهلا|hello|hi|hey)(?=\s|$)/.test(query) &&
    query.length <= 40
  ) {
    const snapshot = isFlowmeterContext
      ? stats.total > 0
        ? lang === 'en'
          ? ` You currently have ${stats.total} readings (${stats.today} today).`
          : ` عندك حالياً ${stats.total} قراءة (${stats.today} اليوم).`
        : lang === 'en'
          ? ' No readings yet — ask me how to register the first one.'
          : ' لا توجد قراءات بعد — اسألني كيف تسجل أول قراءة.'
      : stats.total > 0
        ? lang === 'en'
          ? ` You currently have ${stats.total} reports (${stats.delayed} delayed, ${stats.today} today).`
          : ` عندك حالياً ${stats.total} بلاغ (${stats.delayed} متأخر، ${stats.today} اليوم).`
        : lang === 'en'
          ? ' No reports yet — ask me how to add the first one.'
          : ' لا توجد بلاغات بعد — اسألني كيف تضيف أول بلاغ.';
    return {
      intentId: 'greeting',
      text:
        pickNaturalPhrase(
          query,
          lang === 'en'
            ? [`${greeting} I'm ${aName}, your friend here.`, `${greeting} Great to see you! I'm ${aName}.`]
            : [`${greeting} أنا ${aName}، صديقك هنا.`, `${greeting} نورت! معك ${aName}.`],
          turn
        ) + snapshot,
      suggestionChips: lang === 'en' ? chipsEn : chipsAr,
    };
  }
  if (has('شكرا', 'تسلم', 'مشكور', 'thank')) {
    return {
      intentId: 'thanks',
      text: pickNaturalPhrase(
        query,
        lang === 'en'
          ? ['Anytime! Ask me about reports, flowmeter, or Excel whenever you need.', 'Glad to help — that is what friends are for.']
          : ['في أي وقت! اسألني عن البلاغات أو الفلوميتر أو تنسيق Excel متى احتجت.', 'يسعدني أساعدك، هذا شغل الأصدقاء.'],
        turn
      ),
      suggestionChips: lang === 'en' ? chipsEn : chipsAr,
    };
  }
  if (has('مساعده', 'تقدر تعمل', 'ماذا تستطيع', 'ايش تقدر', 'what can you do', 'help me', 'ساعدني')) {
    return {
      intentId: 'help',
      text:
        lang === 'en'
          ? `I can:\n• Summarize your reports and delayed ones with real numbers\n• Find a report by work order, contractor or location\n• Explain flowmeter readings, smart import and indicators\n• Open Excel formatting, export, analytics, posts or chat for you\n• Explain templates, community and the dashboard\nJust ask in Arabic or English.`
          : `أقدر أساعدك في:\n• ملخص بلاغاتك والمتأخر منها بأرقام حقيقية من شاشتك\n• البحث عن بلاغ برقم أمر العمل أو المقاول أو الموقع\n• شرح قراءات الفلوميتر والاستيراد الذكي والمؤشرات\n• فتح تنسيق Excel أو التصدير أو التحليلات أو البوستات بنقرة\n• شرح القوالب والمجتمع والداش بورد\nاسألني بالعربي أو الإنجليزي.`,
      suggestionChips: lang === 'en' ? chipsEn : chipsAr,
    };
  }

  // سؤال متابعة على الرد السابق
  if (/^(كمل|اكمل|والمزيد|المزيد|وبعدين|تفاصيل|more|continue|details)/.test(query)) {
    const detail = context.lastIntentId
      ? FOLLOW_UP_DETAILS[context.lastIntentId]
      : undefined;
    return {
      intentId: context.lastIntentId || 'follow_up',
      text: detail
        ? lang === 'en'
          ? detail.en
          : detail.ar
        : lang === 'en'
          ? 'Tell me which topic to expand: reports, flowmeter, Excel formatting, or community?'
          : 'قلّي أي موضوع أكمّل فيه: البلاغات، الفلوميتر، تنسيق Excel، ولا المجتمع؟',
      suggestionChips: lang === 'en' ? chipsEn : chipsAr,
    };
  }

  // طلب حذف مباشر: لا تنفيذ من الصديق دون تأكيد داخل اللوحة
  if (
    /(احذف|امسح|شيل|delete|remove)/.test(query) &&
    has('بلاغ', 'سجل', 'report', 'record') &&
    !has('طريقتا', 'كيف', 'how')
  ) {
    return {
      intentId: 'delete_guard',
      text:
        lang === 'en'
          ? 'I will not delete anything from here. Open the report on the board, tap Delete, and confirm in the dialog — that confirmation protects your data. Dashboard deletion modes stay owner-only.'
          : 'لن أحذف أي شيء من هنا. افتح البلاغ في اللوحة واضغط حذف ثم أكّد في نافذة التأكيد — هذا التأكيد يحمي بياناتك. وخيارات حذف الداش بورد للمالك فقط.',
      suggestionChips: lang === 'en' ? chipsEn : chipsAr,
    };
  }

  // ملخص سياقي بأرقام الشاشة الحالية
  if (
    has(
      'ملخص البلاغات', 'كم بلاغ', 'عدد البلاغات', 'كم عدد', 'احصائيات سريعه',
      'ملخص سريع', 'وضع البلاغات', 'reports summary', 'how many reports',
      'quick summary', 'report stats',
      'ملخص القراءات', 'كم قراءه', 'عدد القراءات', 'readings summary',
      'how many readings'
    )
  ) {
    if (stats.total === 0) {
      return {
        intentId: 'stats',
        text: isFlowmeterContext
          ? lang === 'en'
            ? 'No readings on this screen yet. Register a reading (area, before/after) or import an Excel file and I will summarize real numbers.'
            : 'لا توجد قراءات في هذه الشاشة بعد. سجّل قراءة (منطقة، قبل/بعد) أو استورد ملف Excel وسألخص لك أرقاماً حقيقية.'
          : lang === 'en'
            ? 'No reports on this screen yet, so there is nothing to summarize. Add a report or import an Excel file and I will summarize real numbers.'
            : 'لا توجد بلاغات في هذه الشاشة بعد، فلا شيء ألخصه. أضف بلاغاً أو استورد ملف Excel وسألخص لك أرقاماً حقيقية.',
        suggestionChips: isFlowmeterContext
          ? lang === 'en'
            ? ['Flowmeter template', 'Import Excel']
            : ['قالب الفلوميتر', 'استيراد Excel']
          : lang === 'en'
            ? ['Add a new report', 'Import Excel']
            : ['إضافة بلاغ جديد', 'استيراد Excel'],
      };
    }
    const top = isFlowmeterContext
      ? stats.topLocation
        ? lang === 'en'
          ? `\n• Top area: ${stats.topLocation.name} (${stats.topLocation.count} readings)`
          : `\n• أعلى منطقة: ${stats.topLocation.name} (${stats.topLocation.count} قراءة)`
        : ''
      : stats.topLocation && stats.topContractor
        ? lang === 'en'
          ? `\n• Top location: ${stats.topLocation.name} (${stats.topLocation.count})\n• Top contractor: ${stats.topContractor.name} (${stats.topContractor.count})`
          : `\n• أعلى منطقة: ${stats.topLocation.name} (${stats.topLocation.count})\n• أكثر مقاول: ${stats.topContractor.name} (${stats.topContractor.count})`
        : '';
    return {
      intentId: 'stats',
      text: isFlowmeterContext
        ? lang === 'en'
          ? `Here is your readings picture${context.selectedMonth ? ` (${context.selectedMonth})` : ''}:\n• Total readings: ${stats.total}\n• Today: ${stats.today} · This month: ${stats.thisMonth}\n• Readings without a reading photo: ${stats.missingPhotos}${top}`
          : `هذه صورة قراءاتك${context.selectedMonth ? ` (${context.selectedMonth})` : ''}:\n• إجمالي القراءات: ${stats.total}\n• اليوم: ${stats.today} · هذا الشهر: ${stats.thisMonth}\n• قراءات بلا صورة قراءة: ${stats.missingPhotos}${top}`
        : lang === 'en'
          ? `Here is your current picture${context.selectedMonth ? ` (${context.selectedMonth})` : ''}:\n• Total reports: ${stats.total}\n• Delayed (>15m): ${stats.delayed} · On time: ${stats.onTime}\n• Today: ${stats.today} · This month: ${stats.thisMonth}\n• Average assignment delay: ${stats.avgDelayMinutes}m\n• Reports without photos: ${stats.missingPhotos}${top}`
          : `هذه صورتك الحالية${context.selectedMonth ? ` (${context.selectedMonth})` : ''}:\n• إجمالي البلاغات: ${stats.total}\n• المتأخرة (أكثر من 15 د): ${stats.delayed} · في الوقت: ${stats.onTime}\n• اليوم: ${stats.today} · هذا الشهر: ${stats.thisMonth}\n• متوسط دقائق الإسناد: ${stats.avgDelayMinutes} دقيقة\n• بلاغات بلا صور: ${stats.missingPhotos}${top}`,
      serviceAction: makeServiceAction({
        actionKey: 'view_analytics',
        lang,
        titleAr: 'فتح التحليلات الشاملة',
        titleEn: 'Open Analytics',
        doAr: 'اعرض التحليلات',
        doEn: 'View analytics',
        selector: '[data-action="tab-analytics"]',
        targetAr: 'تبويب التحليلات الشاملة',
        targetEn: 'Analytics tab',
        promptAr: 'تحب تشوف التفاصيل في التحليلات؟',
        promptEn: 'Want the full breakdown in Analytics?',
      }),
      suggestionChips: isFlowmeterContext
        ? lang === 'en'
          ? ['Flowmeter template', 'Export Excel', 'Customize Excel Table']
          : ['قالب الفلوميتر', 'تصدير Excel', 'تخصيص شكل جدول الإكسيل']
        : lang === 'en'
          ? ['Delayed reports', 'Export Excel', 'Customize Excel Table']
          : ['البلاغات المتأخرة', 'تصدير Excel', 'تخصيص شكل جدول الإكسيل'],
    };
  }

  // المتأخرة / أعلى منطقة أو مقاول
  if (has('اعلى منطقه', 'اكثر منطقه', 'top location', 'اعلى مقاول', 'اكثر مقاول', 'top contractor')) {
    const wantsContractor = has('مقاول', 'contractor');
    const top = wantsContractor ? stats.topContractor : stats.topLocation;
    return {
      intentId: 'top',
      text: top
        ? lang === 'en'
          ? `Top ${wantsContractor ? 'contractor' : 'location'} on this screen: ${top.name} with ${top.count} of ${stats.total} reports.`
          : `أعلى ${wantsContractor ? 'مقاول' : 'منطقة'} في هذه الشاشة: ${top.name} بعدد ${top.count} من أصل ${stats.total} بلاغ.`
        : lang === 'en'
          ? 'No reports yet to rank.'
          : 'لا توجد بلاغات بعد للترتيب.',
      suggestionChips: lang === 'en' ? chipsEn : chipsAr,
    };
  }
  if (
    has('المتاخره', 'متاخر', 'تاخير', 'delayed', 'overdue') &&
    !has('كيف يحسب', 'يحسب التاخير', 'how is delay')
  ) {
    if (stats.delayed === 0) {
      return {
        intentId: 'delayed',
        text:
          lang === 'en'
            ? `Good news: none of the ${stats.total} reports here exceeded 15 assignment minutes.`
            : `خبر حلو: لا يوجد بلاغ متأخر بين ${stats.total} بلاغ هنا، كلها أُسندت خلال 15 دقيقة.`,
        suggestionChips: lang === 'en' ? chipsEn : chipsAr,
      };
    }
    return {
      intentId: 'delayed',
      text:
        lang === 'en'
          ? `${stats.delayed} of ${stats.total} reports are delayed (worst: ${stats.worstDelayMinutes}m). Here are the worst ones:`
          : `عندك ${stats.delayed} بلاغ متأخر من أصل ${stats.total} (الأسوأ: ${stats.worstDelayMinutes} دقيقة). هذه أشدها:`,
      reportCards: stats.delayedReports.slice(0, 5),
      serviceAction: makeServiceAction({
        actionKey: 'show_delayed',
        lang,
        titleAr: 'عرض المتأخرة في اللوحة',
        titleEn: 'Show delayed on board',
        doAr: 'صفِّ المتأخرة الآن',
        doEn: 'Filter delayed now',
        selector: '[data-action="reports-table"]',
        targetAr: 'لوحة البلاغات',
        targetEn: 'Reports board',
        promptAr: 'أصفّي اللوحة على المتأخرة فقط؟',
        promptEn: 'Filter the board to delayed only?',
      }),
      suggestionChips:
        lang === 'en'
          ? ['Reports summary', 'Export Excel']
          : ['ملخص البلاغات', 'تصدير Excel'],
    };
  }

  // الفلوميتر والقوالب الكودية
  if (
    has(
      'فلوميتر', 'فولميتر', 'فولوميتر', 'قراءه العداد', 'قراءات', 'الكميه المستهلكه',
      'كميات الضخ', 'flowmeter', 'قالب كودي', 'القوالب الكوديه', 'code template'
    )
  ) {
    return {
      intentId: 'flowmeter',
      text:
        lang === 'en'
          ? 'The flowmeter template is a monthly grid: each region has before/after readings per day, quantity = after − before, a reading photo, and an indicators section (total, daily average, top region, peak day, completion, previous-month change). Smart import reads a monthly Excel file and reviews it with you before saving; export keeps live formulas and cell-anchored photos. Code templates (JSON) define their own rows/columns/indicators and export the same way.'
          : 'قالب الفلوميتر جدول شهري: لكل منطقة قراءة قبل/بعد لكل يوم، والكمية = بعد − قبل، وصورة قراءة، وقسم مؤشرات (الإجمالي، المتوسط اليومي، أعلى منطقة، يوم الذروة، نسبة الاكتمال، مقارنة الشهر السابق). الاستيراد الذكي يقرأ ملف Excel الشهري ويراجعه معك قبل الحفظ، والتصدير بصيغ حية وصور مرتبطة بخلاياها. والقوالب الكودية JSON تعرّف صفوفها وأعمدتها ومؤشراتها وتُصدَّر بنفس الأسلوب.',
      serviceAction: makeServiceAction({
        actionKey: 'program_customizer',
        lang,
        titleAr: 'فتح القوالب والتخصيص',
        titleEn: 'Open templates & customization',
        doAr: 'افتح القوالب',
        doEn: 'Open templates',
        selector: '[data-action="theme-settings"]',
        targetAr: 'زر الإعدادات والقوالب',
        targetEn: 'Settings & templates button',
        promptAr: 'أفتح لك إدارة القوالب؟',
        promptEn: 'Open template management?',
      }),
      suggestionChips:
        lang === 'en'
          ? ['Import Excel', 'Excel photos', 'Reports summary']
          : ['استيراد Excel', 'صور Excel العائمة', 'ملخص البلاغات'],
    };
  }

  // استيراد Excel
  if (has('استيراد', 'ارفع ملف', 'رفع ملف', 'import') && !has('قالب')) {
    return {
      intentId: 'import_excel',
      text:
        lang === 'en'
          ? 'Import Excel from the board toolbar: the app reviews duplicates, dates and times with you before merging, and never silently replaces records. Monthly flowmeter files use the smart import inside the flowmeter template.'
          : 'استورد من زر «استيراد Excel» في شريط اللوحة: البرنامج يراجع المكرر والتواريخ والأوقات معك قبل الدمج، ولا يستبدل سجلاتك بصمت. وملف الفلوميتر الشهري له استيراد ذكي داخل قالب الفلوميتر.',
      serviceAction: makeServiceAction({
        actionKey: 'import_excel',
        lang,
        titleAr: 'استيراد ملف Excel',
        titleEn: 'Import Excel file',
        doAr: 'اختر ملفاً الآن',
        doEn: 'Pick a file now',
        selector: '[data-action="import-excel"]',
        targetAr: 'زر استيراد Excel',
        targetEn: 'Import Excel button',
        promptAr: 'أفتح لك اختيار الملف؟',
        promptEn: 'Open the file picker?',
      }),
      suggestionChips:
        lang === 'en'
          ? ['Flowmeter template', 'Export Excel']
          : ['قالب الفلوميتر', 'تصدير Excel'],
    };
  }

  // صور Excel العائمة والتوافق
  if (
    has('صوره', 'صور') &&
    has('اكسيل', 'excel', 'عائمه', 'خليه', 'تكبر', 'تصغر', 'قديم', 'تظهر')
  ) {
    return {
      intentId: 'excel_images',
      text:
        lang === 'en'
          ? 'Exported photos (before/after, flowmeter reading, template images) are floating images anchored to their cell with a standard twoCellAnchor in PNG/JPEG, so they show in old and new Excel versions and grow/shrink/move with column width and row height.'
          : 'الصور المُصدَّرة (قبل/بعد، صورة قراءة الفلوميتر، صور القوالب) صور عائمة مرتبطة بخليتها بمرساة قياسية twoCellAnchor وبصيغة PNG/JPEG، فتظهر في إصدارات Excel القديمة والحديثة، وتكبر وتصغر وتتحرك مع عرض العمود وارتفاع الصف.',
      serviceAction: makeServiceAction({
        actionKey: 'export_excel',
        lang,
        titleAr: 'تصدير Excel بالصور',
        titleEn: 'Export Excel with photos',
        doAr: 'صدّر الآن',
        doEn: 'Export now',
        selector: '[data-action="export-excel"]',
        targetAr: 'زر تصدير Excel',
        targetEn: 'Export Excel button',
        promptAr: 'تجرّب التصدير الآن؟',
        promptEn: 'Try an export now?',
      }),
      suggestionChips:
        lang === 'en'
          ? ['Customize Excel Table', 'Flowmeter template']
          : ['تخصيص شكل جدول الإكسيل', 'قالب الفلوميتر'],
    };
  }

  // تنسيق Excel بتفاصيله الجديدة
  if (
    has('تنسيق', 'حدود', 'طباعه', 'تجميد', 'فلاتر', 'خط الترويسه', 'formatting', 'borders', 'print setup') &&
    has('اكسيل', 'excel', 'جدول', 'حدود', 'طباعه', 'تجميد', 'فلاتر')
  ) {
    return {
      intentId: 'excel_style',
      text:
        lang === 'en'
          ? 'Excel formatting now covers header font/size/bold/color, border thickness and color, zebra color, alignment and wrap, RTL/LTR, row height, column width, frozen columns, AutoFilter, number format, totals row, and print setup (title, footer, page numbers, orientation, paper size, fit-to-page, repeated header). Every option previews live on the board, is saved, and is written into the exported file.'
          : 'تنسيق Excel يشمل الآن خط الترويسة وحجمه وعريضه ولونه، سماكة الحدود ولونها، لون الصفوف المتناوبة، المحاذاة والالتفاف، اتجاه RTL/LTR، ارتفاع الصفوف وعرض الأعمدة، تجميد الأعمدة، الفلاتر التلقائية، تنسيق الأرقام، صف الإجماليات، وإعدادات الطباعة (عنوان، تذييل، ترقيم صفحات، اتجاه وحجم ورقة، ملاءمة للصفحة، تكرار الترويسة). كل خيار يظهر فوراً على اللوحة ويُحفظ ويخرج نفسه في الملف المُصدَّر.',
      serviceAction: makeServiceAction({
        actionKey: 'excel_style',
        lang,
        titleAr: 'فتح تنسيق Excel',
        titleEn: 'Open Excel formatting',
        doAr: 'افتح التنسيق',
        doEn: 'Open formatting',
        selector: '[data-action="tab-excel"]',
        targetAr: 'تبويب تنسيق Excel',
        targetEn: 'Excel formatting tab',
        promptAr: 'أفتح لك خيارات التنسيق؟',
        promptEn: 'Open the formatting options?',
      }),
      suggestionChips:
        lang === 'en'
          ? ['Export Excel', 'Excel photos']
          : ['تصدير Excel', 'صور Excel العائمة'],
    };
  }

  // المجتمع والداش بورد (شرح عام آمن)
  if (has('المجتمع', 'ملاحظات', 'community', 'notes')) {
    return {
      intentId: 'community',
      text:
        lang === 'en'
          ? 'Community has three parts: Posts for team updates and field photos, private Messages between two people, and searchable Notes. It is separate from report data; deleting other people\u2019 posts is dashboard-only.'
          : 'المجتمع ثلاث أجزاء: البوستات لتحديثات الفريق والصور الميدانية، والمحادثات الخاصة بين طرفين، والملاحظات القابلة للبحث. وهو منفصل عن بيانات البلاغات، وحذف بوستات الآخرين صلاحية الداش بورد فقط.',
      serviceAction: makeServiceAction({
        actionKey: 'open_posts',
        lang,
        titleAr: 'فتح البوستات',
        titleEn: 'Open Posts',
        doAr: 'افتح البوستات',
        doEn: 'Open posts',
        selector: '[data-action="tab-posts"]',
        targetAr: 'تبويب البوستات',
        targetEn: 'Posts tab',
        promptAr: 'نروح للبوستات؟',
        promptEn: 'Head to Posts?',
      }),
      suggestionChips:
        lang === 'en' ? ['Messages', 'Reports summary'] : ['المحادثات', 'ملخص البلاغات'],
    };
  }
  if (has('الداش بورد', 'داشبورد', 'لوحه المالك', 'dashboard') && !has('القوالب', 'حظر', 'الحذف', 'templates', 'ban')) {
    return {
      intentId: 'dashboard',
      text: context.isOwner
        ? lang === 'en'
          ? 'The Owner Dashboard oversees users, shared templates, community posts/comments, and deletion modes. Your dashboard login stays persistent until you log out yourself.'
          : 'الداش بورد يشرف على المستخدمين والقوالب المشتركة وبوستات وتعليقات المجتمع وطريقتي الحذف. وتسجيل دخولك للداش بورد يبقى مستمراً حتى تسجّل الخروج بنفسك.'
        : lang === 'en'
          ? 'The dashboard is the owner\u2019s oversight area (users, shared templates, community moderation). Your own workspace, reports and templates stay fully yours here.'
          : 'الداش بورد منطقة إشراف المالك (المستخدمون، القوالب المشتركة، إدارة المجتمع). ومساحتك وبلاغاتك وقوالبك هنا ملكك بالكامل.',
      serviceAction: context.isOwner
        ? makeServiceAction({
            actionKey: 'manage_users',
            lang,
            titleAr: 'فتح الداش بورد',
            titleEn: 'Open Dashboard',
            doAr: 'افتح الداش بورد',
            doEn: 'Open dashboard',
            selector: '[data-action="tab-workspace"]',
            targetAr: 'الداش بورد',
            targetEn: 'Dashboard',
            promptAr: 'أفتح الداش بورد؟',
            promptEn: 'Open the dashboard?',
          })
        : undefined,
      suggestionChips: lang === 'en' ? chipsEn : chipsAr,
    };
  }


  // System workflow diagram check
  if (
    has(
      'طريقة عمل النظام',
      'مخطط النظام',
      'كيف يعمل النظام',
      'سير العمل',
      'workflow',
      'architecture',
      'system diagram',
      'how it works'
    )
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
    (query.includes(normalizeAssistantQuery('القوالب')) ||
      query.includes(normalizeAssistantQuery('قسم القوالب')) ||
      query.includes(normalizeAssistantQuery('إدارة القوالب')) ||
      query.includes('templates') ||
      query.includes('template manager')) &&
    !has('فلوميتر', 'كوديه', 'استيراد', 'flowmeter', 'code template');

  const isAskingAboutOwnerFeatures =
    has('حظر', 'ban', 'block user', 'طريقتا الحذف', 'من عندي ومن عند المستخدم') ||
    query.includes('dashboard_only') ||
    query.includes('dashboard_and_user') ||
    (asksAboutDashboardTemplates && !has('اسم البرنامج'));

  if (isAskingAboutOwnerFeatures && !context.isOwner) {
    if (lang === 'en') {
      return {
        text: `This governance control (operator bans, Dashboard-side deletions, and Dashboard Templates management) stays exclusive to the **Owner Dashboard**.\n\nIn your workspace you can freely add records, style Excel exports, customize your own program labels, message teammates, or restore your backup.`,
        suggestionChips: [
          'Customize Excel Table',
          'Program Name & Presets',
          'Profile & Restore',
          'System Workflow Diagram',
        ],
      };
    }

    return {
      text: `هذا الجزء (الحظر، خيارات الحذف من اللوحة، وإدارة القوالب في الداش بورد) مخصص حصرياً لصلاحيات الداش بورد.\n\nفي واجهتك الحالية يمكنك تسجيل السجلات وتصدير الإكسيل بتنسيقك الخاص وتخصيص اسم برنامجك وحقوله، والتواصل في البوستات والمحادثات.`,
      suggestionChips: [
        'تخصيص شكل جدول الإكسيل',
        'تخصيص اسم البرنامج والحقول',
        'الملف الشخصي والاسترجاع',
        'طريقة عمل النظام',
      ],
    };
  }

  // Search Knowledge Base (best keyword score wins, not first match)
  let bestKb: (typeof FEATURE_KNOWLEDGE_BASE)[number] | null = null;
  let bestScore = 0;
  for (const kb of FEATURE_KNOWLEDGE_BASE) {
    if (kb.isOwnerOnly && !context.isOwner) continue;
    let score = 0;
    for (const kw of kb.keywords) {
      const nkw = normalizeAssistantQuery(kw);
      if (nkw && query.includes(nkw)) score += nkw.length;
    }
    if (score > bestScore) {
      bestScore = score;
      bestKb = kb;
    }
  }
  if (bestKb) {
    const kb = bestKb;
    const title = lang === 'en' ? kb.titleEn : kb.titleAr;
    const rawAnswer = pickNaturalPhrase(
      query,
      lang === 'en' ? kb.answerEnVariants : kb.answerArVariants,
      turn
    );
    const answer = rawAnswer.replace(/\{version\}/g, context.currentVersion || '2.0.12');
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
      /(اين|فين|وين|مكان|شاور|دلني|وريني|where is|show me|point to|locate)/i.test(query);

    return {
      intentId: kb.actionKey || 'knowledge',
      text: promptText,
      serviceAction,
      suggestionChips: lang === 'en' ? kb.chipsEn : kb.chipsAr,
      autoGuide: Boolean(wantsLocationGuide && serviceAction?.targetSelector),
    };
  }

  // Search Reports
  const cleanTerm = query
    .replace(/بحث عن بلاغ|بلاغ رقم|رقم البلاغ|بلاغ|امر عمل|المقاول|تقرير رقم|search report|report #|report id|wo #/gi, '')
    .trim();
  const searchKeyword = cleanTerm.length >= 2 ? cleanTerm : query;

  const matchedReports = context.reports.filter((r) => {
    const fields = [
      r.id,
      r.workOrder,
      r.contractor,
      r.reportIssue,
      r.assignmentIssue,
      r.location,
      r.reportType,
    ];
    return fields.some((f) =>
      normalizeAssistantQuery(String(f || '')).includes(searchKeyword)
    );
  });

  if (matchedReports.length === 1) {
    const rep = matchedReports[0];
    if (lang === 'en') {
      return {
        intentId: 'report_search',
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

export interface CompanionTourDestination {
  id: 'workspace' | 'analytics' | 'excel' | 'community' | 'settings';
  actionKey: string;
  targetSelector: string;
  titleAr: string;
  titleEn: string;
  descAr: string;
  descEn: string;
}

export const COMPANION_TOUR_DESTINATIONS: CompanionTourDestination[] = [
  {
    id: 'workspace',
    actionKey: 'new_report',
    targetSelector: '[data-action="tab-workspace"]',
    titleAr: 'لوحة البلاغات',
    titleEn: 'Reports Board',
    descAr: 'تسجيل البلاغات ومتابعة وقت الإسناد والتأخير',
    descEn: 'Register records and track live assignment delay',
  },
  {
    id: 'analytics',
    actionKey: 'view_analytics',
    targetSelector: '[data-action="tab-analytics"]',
    titleAr: 'التحليلات الشاملة',
    titleEn: 'Analytics',
    descAr: 'رسوم بيانية تفاعلية لأداء المقاولين والتأخير',
    descEn: 'Interactive performance & delay charts',
  },
  {
    id: 'excel',
    actionKey: 'excel_style',
    targetSelector: '[data-action="tab-excel"]',
    titleAr: 'تنسيق Excel',
    titleEn: 'Excel Style',
    descAr: 'تلوين وتنسيق جداول التصدير وتجميد العناوين',
    descEn: 'Customize colors & layout per template',
  },
  {
    id: 'community',
    actionKey: 'open_posts',
    targetSelector: '[data-testid="nav-community-group"]',
    titleAr: 'المجتمع والملاحظات',
    titleEn: 'Community & Notes',
    descAr: 'البوستات، الشات الداخلي، والملاحظات والبحث السريع',
    descEn: 'Team posts, private chat, and searchable notes',
  },
  {
    id: 'settings',
    actionKey: 'change_theme',
    targetSelector: '[data-action="theme-settings"]',
    titleAr: 'الإعدادات والصديق',
    titleEn: 'Settings & Companion',
    descAr: 'الثيمات، المؤشر، الألعاب، واختيار أشكال وميض',
    descEn: 'Themes, cursor styles, mini-games & avatar presets',
  },
];

export const COMPANION_ONBOARDING_STORAGE_KEY = 'balaghat_companion_onboarding_v1';

export interface CompanionOnboardingState {
  completed: boolean;
  skipped: boolean;
  updatedAt?: string;
}

const onboardingMemoryStore = new Map<string, CompanionOnboardingState>();

export function loadCompanionOnboardingState(): CompanionOnboardingState {
  try {
    if (typeof localStorage !== 'undefined') {
      const raw = localStorage.getItem(COMPANION_ONBOARDING_STORAGE_KEY);
      if (raw) {
        const parsed = JSON.parse(raw) as Partial<CompanionOnboardingState>;
        return {
          completed: Boolean(parsed.completed),
          skipped: Boolean(parsed.skipped),
          updatedAt: typeof parsed.updatedAt === 'string' ? parsed.updatedAt : undefined,
        };
      }
    }
  } catch {
    // ignore storage issues
  }
  return onboardingMemoryStore.get(COMPANION_ONBOARDING_STORAGE_KEY) || {
    completed: false,
    skipped: false,
  };
}

export function saveCompanionOnboardingState(
  next: Partial<CompanionOnboardingState>
): CompanionOnboardingState {
  const normalized: CompanionOnboardingState = {
    completed: next.completed ?? true,
    skipped: Boolean(next.skipped),
    updatedAt: next.updatedAt || new Date().toISOString(),
  };
  onboardingMemoryStore.set(COMPANION_ONBOARDING_STORAGE_KEY, normalized);
  try {
    if (typeof localStorage !== 'undefined') {
      localStorage.setItem(COMPANION_ONBOARDING_STORAGE_KEY, JSON.stringify(normalized));
    }
  } catch {
    // ignore storage issues
  }
  return normalized;
}

export function resetCompanionOnboardingState(): CompanionOnboardingState {
  const initial: CompanionOnboardingState = { completed: false, skipped: false };
  onboardingMemoryStore.set(COMPANION_ONBOARDING_STORAGE_KEY, initial);
  try {
    if (typeof localStorage !== 'undefined') {
      localStorage.removeItem(COMPANION_ONBOARDING_STORAGE_KEY);
    }
  } catch {
    // ignore
  }
  return initial;
}

export function buildOnboardingGreetingText(
  lang: SupportedLanguage = 'ar',
  assistantName?: string,
  userNickname?: string
): string {
  const nick = cleanNickname(userNickname);
  const name = assistantName || (lang === 'en' ? 'Wameed' : 'وميض');
  if (lang === 'en') {
    return nick
      ? `Welcome aboard, ${nick}! I'm ${name} — tap any stop below for a quick live tour of your workspace, or update how I call you anytime.`
      : `Welcome aboard! I'm ${name}, your interactive companion. What should we call you? Enter your preferred nickname below or jump into a quick UI tour!`;
  }
  return nick
    ? `أهلاً بك يا ${nick}! أنا ${name} رفيقك التفاعلي — اختر أي قسم بالأسفل لأرشدك إليه مباشرة، ويمكنك تعديل اسمك الذي أناديك به في أي وقت.`
    : `أهلاً بك! أنا ${name} رفيقك التفاعلي داخل نظام المتابعة. بماذا نناديك؟ / اسمك إيه؟ اكتب اسمك المفضل بالأسفل أو جرّب جولة سريعة على أقسام النظام!`;
}

