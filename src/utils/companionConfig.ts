import { SupportedLanguage } from './i18n';

export type BuiltInCharacterId =
  | 'wameed' | 'rased' | 'sharara' | 'sukoon' | 'midani'
  | 'penguin' | 'bear' | 'fox' | 'owl' | 'cat' | 'rabbit' | 'dragon';

/** Every avatar silhouette available. All of them share the exact same capabilities. */
export const COMPANION_SHAPE_IDS: readonly BuiltInCharacterId[] = [
  'wameed',
  'rased',
  'sharara',
  'sukoon',
  'midani',
  'penguin',
  'bear',
  'fox',
  'owl',
  'cat',
  'rabbit',
  'dragon',
] as const;

/**
 * Moods/expressions every avatar shape can show. Shape is purely a body silhouette;
 * the mood layer (face, particles, motion) is shared so no shape ever lacks a capability.
 */
export const COMPANION_MOODS = [
  'idle',
  'greeting',
  'hover',
  'thinking',
  'guiding',
  'success',
  'playing',
  'dancing',
  'hiding',
  'bored',
  'sleeping',
] as const;
export type CompanionMood = (typeof COMPANION_MOODS)[number];

export const COMPANION_MINI_GAME_IDS = [
  'rps',
  'which_hand',
  'catch_sparks',
  'peekaboo',
  'dance',
] as const;
export type CompanionMiniGameId = (typeof COMPANION_MINI_GAME_IDS)[number];

export const COMPANION_INTERACTION_IDS = ['pet', 'high_five'] as const;

export function isBuiltInShape(value: unknown): value is BuiltInCharacterId {
  return typeof value === 'string' && (COMPANION_SHAPE_IDS as readonly string[]).includes(value);
}
export type CompanionColorMode = 'theme' | 'preset' | 'custom';
export type InteractionWay = 'friendly_fun' | 'practical_ops' | 'quiet_edge';
export type DailyCompanionTaskId = 'pet' | 'high_five' | 'play_game' | 'ask_report';

export interface CompanionCharacterDefinition {
  id: string;
  baseShape: BuiltInCharacterId;
  nameAr: string;
  nameEn: string;
  taglineAr: string;
  taglineEn: string;
  defaultColor: string;
  isCustom?: boolean;
}

export interface CustomCompanionCharacter {
  id: string;
  nameAr: string;
  nameEn: string;
  baseShape: BuiltInCharacterId;
  color: string;
}

export interface CompanionPreferences {
  selectedCharacterId: string;
  companionName: string;
  userNickname: string;
  colorMode: CompanionColorMode;
  presetColor: string;
  customColor: string;
  interactionWay: InteractionWay;
  autonomousMove: boolean;
  speaks: boolean;
  soundEnabled: boolean;
  /** Soft typing ticks while the companion's bubble types out (needs soundEnabled; never in Lite). */
  typingSound: boolean;
  showNameTag: boolean;
  /** Companion is visible by default; only an explicit user choice in Settings hides it. */
  isVisible: boolean;
  /** Per-character avatar silhouette override (characterId -> shape). */
  shapeOverrides: Record<string, BuiltInCharacterId>;
  customCharacters: CustomCompanionCharacter[];
  dailyTasksDate: string;
  dailyTasksDone: DailyCompanionTaskId[];
}

export const COMPANION_PREFS_STORAGE_KEY = 'balaghat_companion_prefs_v3';
export const COMPANION_POSITION_STORAGE_KEY = 'balaghat_flame_pos_v2';
export const COMPANION_RESET_POSITION_EVENT = 'balaghat:companion-reset-position';

export const BUILT_IN_CHARACTERS: CompanionCharacterDefinition[] = [
  {
    id: 'wameed',
    baseShape: 'wameed',
    nameAr: 'وميض',
    nameEn: 'Wameed',
    taglineAr: 'متوازن وودود · طاقة دافئة ومتفاعلة',
    taglineEn: 'Balanced & lively · Warm responsive energy',
    defaultColor: '#0ea5e9',
  },
  {
    id: 'rased',
    baseShape: 'rased',
    nameAr: 'راصد',
    nameEn: 'Rased',
    taglineAr: 'عملي ودقيق · قارئ سريع للبلاغات والحالة',
    taglineEn: 'Analytical & sharp · Rapid field telemetry buddy',
    defaultColor: '#6366f1',
  },
  {
    id: 'sharara',
    baseShape: 'sharara',
    nameAr: 'شرارة',
    nameEn: 'Sharara',
    taglineAr: 'مرح وسريع · يعشق الألعاب والحركة الخفيفة',
    taglineEn: 'Playful & brisk · Loves mini-games and movement',
    defaultColor: '#f59e0b',
  },
  {
    id: 'sukoon',
    baseShape: 'sukoon',
    nameAr: 'سكون',
    nameEn: 'Sukoon',
    taglineAr: 'هادئ ولطيف · حركة ناعمة وتركيز بلا ضوضاء',
    taglineEn: 'Calm & gentle · Peaceful low-motion companion',
    defaultColor: '#10b981',
  },
  {
    id: 'midani',
    baseShape: 'midani',
    nameAr: 'ميداني',
    nameEn: 'Midani',
    taglineAr: 'مدمج وواضح · تباين عالٍ مناسب للعمل السريع',
    taglineEn: 'Compact & crisp · High-contrast quick-work buddy',
    defaultColor: '#f97316',
  },
  {
    id: 'penguin',
    baseShape: 'penguin',
    nameAr: 'البطريق',
    nameEn: 'Penguin',
    taglineAr: 'لطيف وهادئ · يحب الجو المرح',
    taglineEn: 'Cute & calm · Loves a cheerful mood',
    defaultColor: '#0ea5e9',
  },
  {
    id: 'bear',
    baseShape: 'bear',
    nameAr: 'الدب',
    nameEn: 'Bear',
    taglineAr: 'دافئ وحنون · رفيق مريح',
    taglineEn: 'Warm & cuddly · A comforting buddy',
    defaultColor: '#a16207',
  },
  {
    id: 'fox',
    baseShape: 'fox',
    nameAr: 'الثعلب',
    nameEn: 'Fox',
    taglineAr: 'ذكي وسريع · يلتقط التفاصيل',
    taglineEn: 'Clever & quick · Spots the details',
    defaultColor: '#ea580c',
  },
  {
    id: 'owl',
    baseShape: 'owl',
    nameAr: 'البومة',
    nameEn: 'Owl',
    taglineAr: 'حكيمة ومركزة · عين على البلاغات',
    taglineEn: 'Wise & focused · Eyes on the reports',
    defaultColor: '#7c3aed',
  },
  {
    id: 'cat',
    baseShape: 'cat',
    nameAr: 'القطة',
    nameEn: 'Cat',
    taglineAr: 'أنيقة ومرحة · تحب اللعب',
    taglineEn: 'Elegant & playful · Loves to play',
    defaultColor: '#ec4899',
  },
  {
    id: 'rabbit',
    baseShape: 'rabbit',
    nameAr: 'الأرنب',
    nameEn: 'Rabbit',
    taglineAr: 'نشيط وخفيف · قفزات سريعة',
    taglineEn: 'Energetic & light · Quick hops',
    defaultColor: '#14b8a6',
  },
  {
    id: 'dragon',
    baseShape: 'dragon',
    nameAr: 'التنين الصغير',
    nameEn: 'Mini Dragon',
    taglineAr: 'شجاع وودود · نار صغيرة دافئة',
    taglineEn: 'Brave & friendly · A tiny warm flame',
    defaultColor: '#10b981',
  },
];

export const COMPANION_PRESET_COLORS: Array<{ id: string; hex: string; labelAr: string; labelEn: string }> = [
  { id: 'sky', hex: '#0ea5e9', labelAr: 'أزرق سماوي', labelEn: 'Sky Blue' },
  { id: 'emerald', hex: '#10b981', labelAr: 'زمردي', labelEn: 'Emerald' },
  { id: 'amber', hex: '#f97316', labelAr: 'برتقالي دافئ', labelEn: 'Warm Amber' },
  { id: 'violet', hex: '#8b5cf6', labelAr: 'بنفسجي', labelEn: 'Violet' },
  { id: 'rose', hex: '#ec4899', labelAr: 'وردي مشرق', labelEn: 'Bright Rose' },
  { id: 'teal', hex: '#14b8a6', labelAr: 'تيل هادئ', labelEn: 'Calm Teal' },
];

export const DAILY_COMPANION_TASKS: Array<{
  id: DailyCompanionTaskId;
  titleAr: string;
  titleEn: string;
}> = [
  { id: 'pet', titleAr: 'امسح على رفيقك', titleEn: 'Pet your companion' },
  { id: 'high_five', titleAr: 'تبادل معه كفّك!', titleEn: 'Share a High-Five' },
  { id: 'play_game', titleAr: 'العب جولة سريعة', titleEn: 'Play a mini-game round' },
  { id: 'ask_report', titleAr: 'اطلب بحثاً أو مساعدة في النظام', titleEn: 'Ask a report or workflow question' },
];

export function getTodayDateIso(now: Date = new Date()): string {
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, '0');
  const d = String(now.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export const DEFAULT_COMPANION_PREFERENCES: CompanionPreferences = {
  selectedCharacterId: 'wameed',
  companionName: '',
  userNickname: '',
  colorMode: 'theme',
  presetColor: '#0ea5e9',
  customColor: '#0ea5e9',
  interactionWay: 'friendly_fun',
  autonomousMove: true,
  speaks: true,
  soundEnabled: false,
  typingSound: true,
  showNameTag: false,
  isVisible: true,
  shapeOverrides: {},
  customCharacters: [],
  dailyTasksDate: getTodayDateIso(),
  dailyTasksDone: [],
};

const companionPrefsMemory = new Map<string, CompanionPreferences>();
const companionPrefsListeners = new Set<(prefs: CompanionPreferences) => void>();

/** Lets Settings and the floating companion stay in sync inside one page. */
export function subscribeCompanionPreferences(
  listener: (prefs: CompanionPreferences) => void
): () => void {
  companionPrefsListeners.add(listener);
  return () => {
    companionPrefsListeners.delete(listener);
  };
}

function notifyCompanionPreferences(prefs: CompanionPreferences): void {
  companionPrefsListeners.forEach((listener) => {
    try {
      listener(prefs);
    } catch {
      // a broken subscriber must never block saving
    }
  });
}

export function normalizeHexColor(raw: unknown, fallback = '#0ea5e9'): string {
  if (typeof raw !== 'string') return fallback;
  const trimmed = raw.trim();
  if (/^#[0-9a-fA-F]{6}$/.test(trimmed)) return trimmed.toLowerCase();
  if (/^#[0-9a-fA-F]{3}$/.test(trimmed)) {
    const [r, g, b] = trimmed.slice(1).split('');
    return `#${r}${r}${g}${g}${b}${b}`.toLowerCase();
  }
  return fallback;
}

export function sanitizeCompanionLabel(raw: unknown, maxLen = 28): string {
  if (typeof raw !== 'string') return '';
  return raw.replace(/[\u0000-\u001F\u007F]/g, '').trim().slice(0, maxLen);
}

function sanitizeCustomCharacter(raw: unknown): CustomCompanionCharacter | null {
  if (!raw || typeof raw !== 'object') return null;
  const obj = raw as Record<string, unknown>;
  const id = sanitizeCompanionLabel(obj.id, 40);
  const nameAr = sanitizeCompanionLabel(obj.nameAr, 24);
  const nameEn = sanitizeCompanionLabel(obj.nameEn, 24) || nameAr;
  const baseShape: BuiltInCharacterId = isBuiltInShape(obj.baseShape) ? obj.baseShape : 'wameed';
  if (!id || !nameAr) return null;
  return {
    id,
    nameAr,
    nameEn,
    baseShape,
    color: normalizeHexColor(obj.color, '#0ea5e9'),
  };
}

export function mergeWithDefaultPreferences(
  raw: unknown,
  todayIso: string = getTodayDateIso()
): CompanionPreferences {
  const base = { ...DEFAULT_COMPANION_PREFERENCES, dailyTasksDate: todayIso, dailyTasksDone: [] as DailyCompanionTaskId[] };
  if (!raw || typeof raw !== 'object') return base;
  const obj = raw as Record<string, unknown>;

  const customCharacters = Array.isArray(obj.customCharacters)
    ? obj.customCharacters.map(sanitizeCustomCharacter).filter((c): c is CustomCompanionCharacter => Boolean(c)).slice(0, 8)
    : [];

  const colorMode: CompanionColorMode =
    obj.colorMode === 'preset' || obj.colorMode === 'custom' ? obj.colorMode : 'theme';

  const interactionWay: InteractionWay =
    obj.interactionWay === 'practical_ops' || obj.interactionWay === 'quiet_edge'
      ? obj.interactionWay
      : 'friendly_fun';

  const validDoneIds: DailyCompanionTaskId[] = ['pet', 'high_five', 'play_game', 'ask_report'];
  const sameDay = obj.dailyTasksDate === todayIso;
  const dailyTasksDone =
    sameDay && Array.isArray(obj.dailyTasksDone)
      ? obj.dailyTasksDone.filter((item): item is DailyCompanionTaskId =>
          validDoneIds.includes(item as DailyCompanionTaskId)
        )
      : [];

  const candidateCharId = sanitizeCompanionLabel(obj.selectedCharacterId, 40) || 'wameed';
  const charExists =
    BUILT_IN_CHARACTERS.some((c) => c.id === candidateCharId) ||
    customCharacters.some((c) => c.id === candidateCharId);

  const shapeOverrides: Record<string, BuiltInCharacterId> = {};
  if (obj.shapeOverrides && typeof obj.shapeOverrides === 'object' && !Array.isArray(obj.shapeOverrides)) {
    for (const [key, value] of Object.entries(obj.shapeOverrides as Record<string, unknown>).slice(0, 16)) {
      const cleanKey = sanitizeCompanionLabel(key, 40);
      const known =
        BUILT_IN_CHARACTERS.some((c) => c.id === cleanKey) ||
        customCharacters.some((c) => c.id === cleanKey);
      if (cleanKey && known && isBuiltInShape(value)) shapeOverrides[cleanKey] = value;
    }
  }

  return {
    selectedCharacterId: charExists ? candidateCharId : 'wameed',
    companionName: sanitizeCompanionLabel(obj.companionName, 26),
    userNickname: sanitizeCompanionLabel(obj.userNickname, 24),
    colorMode,
    presetColor: normalizeHexColor(obj.presetColor, '#0ea5e9'),
    customColor: normalizeHexColor(obj.customColor, '#0ea5e9'),
    interactionWay,
    autonomousMove: typeof obj.autonomousMove === 'boolean' ? obj.autonomousMove : true,
    speaks: typeof obj.speaks === 'boolean' ? obj.speaks : true,
    soundEnabled: typeof obj.soundEnabled === 'boolean' ? obj.soundEnabled : false,
    typingSound: typeof obj.typingSound === 'boolean' ? obj.typingSound : true,
    showNameTag: typeof obj.showNameTag === 'boolean' ? obj.showNameTag : false,
    // Anti-hidden: visible unless the user explicitly saved isVisible === false.
    isVisible: obj.isVisible === false ? false : true,
    shapeOverrides,
    customCharacters,
    dailyTasksDate: todayIso,
    dailyTasksDone,
  };
}

export function loadCompanionPreferences(): CompanionPreferences {
  try {
    if (typeof localStorage !== 'undefined') {
      const raw = localStorage.getItem(COMPANION_PREFS_STORAGE_KEY);
      if (raw) {
        const parsed = JSON.parse(raw);
        return mergeWithDefaultPreferences(parsed);
      }
    }
  } catch {
    // ignore storage read issues
  }
  const mem = companionPrefsMemory.get(COMPANION_PREFS_STORAGE_KEY);
  return mem ? mergeWithDefaultPreferences(mem) : mergeWithDefaultPreferences(null);
}

export function saveCompanionPreferences(prefs: CompanionPreferences): CompanionPreferences {
  const clean = mergeWithDefaultPreferences(prefs);
  companionPrefsMemory.set(COMPANION_PREFS_STORAGE_KEY, clean);
  try {
    if (typeof localStorage !== 'undefined') {
      localStorage.setItem(COMPANION_PREFS_STORAGE_KEY, JSON.stringify(clean));
    }
  } catch {
    // ignore storage quota errors
  }
  notifyCompanionPreferences(clean);
  return clean;
}

export function resetCompanionPreferences(): CompanionPreferences {
  const clean = mergeWithDefaultPreferences(null);
  companionPrefsMemory.set(COMPANION_PREFS_STORAGE_KEY, clean);
  try {
    if (typeof localStorage !== 'undefined') {
      localStorage.setItem(COMPANION_PREFS_STORAGE_KEY, JSON.stringify(clean));
    }
  } catch {
    // ignore
  }
  notifyCompanionPreferences(clean);
  return clean;
}

export function resolveActiveCharacterDefinition(
  prefs: CompanionPreferences
): CompanionCharacterDefinition {
  const override = prefs.shapeOverrides?.[prefs.selectedCharacterId];
  const builtIn = BUILT_IN_CHARACTERS.find((c) => c.id === prefs.selectedCharacterId);
  if (builtIn) {
    return override && override !== builtIn.baseShape ? { ...builtIn, baseShape: override } : builtIn;
  }

  const custom = prefs.customCharacters.find((c) => c.id === prefs.selectedCharacterId);
  if (custom) {
    return {
      id: custom.id,
      baseShape: override || custom.baseShape,
      nameAr: custom.nameAr,
      nameEn: custom.nameEn || custom.nameAr,
      taglineAr: 'شخصية مخصصة من تصميمك',
      taglineEn: 'Custom character designed by you',
      defaultColor: custom.color,
      isCustom: true,
    };
  }

  return BUILT_IN_CHARACTERS[0];
}

/** Avatar silhouette currently drawn for the selected character. */
export function resolveActiveShape(prefs: CompanionPreferences): BuiltInCharacterId {
  return resolveActiveCharacterDefinition(prefs).baseShape;
}

/** Change the avatar silhouette tied to one character; picking its own default clears the override. */
export function setCharacterShape(
  prefs: CompanionPreferences,
  characterId: string,
  shape: BuiltInCharacterId
): CompanionPreferences {
  if (!isBuiltInShape(shape)) return prefs;
  const builtIn = BUILT_IN_CHARACTERS.find((c) => c.id === characterId);
  const custom = prefs.customCharacters.find((c) => c.id === characterId);
  if (!builtIn && !custom) return prefs;
  const ownShape = builtIn ? builtIn.baseShape : custom!.baseShape;
  const nextOverrides = { ...prefs.shapeOverrides };
  if (shape === ownShape) {
    delete nextOverrides[characterId];
  } else {
    nextOverrides[characterId] = shape;
  }
  return saveCompanionPreferences({ ...prefs, shapeOverrides: nextOverrides });
}

export function resolveActiveCompanionName(
  prefs: CompanionPreferences,
  lang: SupportedLanguage = 'ar'
): string {
  const customOverride = sanitizeCompanionLabel(prefs.companionName, 26);
  if (customOverride) return customOverride;
  const charDef = resolveActiveCharacterDefinition(prefs);
  return lang === 'en' ? charDef.nameEn : charDef.nameAr;
}

export function resolveEffectiveCompanionColor(
  prefs: CompanionPreferences,
  themeAccentColor?: string
): string {
  if (prefs.colorMode === 'preset') {
    return normalizeHexColor(prefs.presetColor, '#0ea5e9');
  }
  if (prefs.colorMode === 'custom') {
    return normalizeHexColor(prefs.customColor, '#0ea5e9');
  }
  const activeDef = resolveActiveCharacterDefinition(prefs);
  if (activeDef.isCustom) {
    return activeDef.defaultColor;
  }
  return themeAccentColor?.trim() || activeDef.defaultColor;
}

export function addCustomCharacter(
  prefs: CompanionPreferences,
  input: { name: string; baseShape: BuiltInCharacterId; color: string }
): CompanionPreferences {
  const cleanName = sanitizeCompanionLabel(input.name, 24);
  if (!cleanName) return prefs;
  const newId = `custom_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
  const entry: CustomCompanionCharacter = {
    id: newId,
    nameAr: cleanName,
    nameEn: cleanName,
    baseShape: input.baseShape,
    color: normalizeHexColor(input.color, '#0ea5e9'),
  };
  const next: CompanionPreferences = {
    ...prefs,
    selectedCharacterId: newId,
    companionName: '',
    customCharacters: [...prefs.customCharacters.slice(-7), entry],
  };
  return saveCompanionPreferences(next);
}

export function removeCustomCharacter(
  prefs: CompanionPreferences,
  characterId: string
): CompanionPreferences {
  const remaining = prefs.customCharacters.filter((c) => c.id !== characterId);
  const nextSelected =
    prefs.selectedCharacterId === characterId ? 'wameed' : prefs.selectedCharacterId;
  return saveCompanionPreferences({
    ...prefs,
    selectedCharacterId: nextSelected,
    customCharacters: remaining,
  });
}

export function markDailyCompanionTaskDone(
  prefs: CompanionPreferences,
  taskId: DailyCompanionTaskId
): CompanionPreferences {
  const today = getTodayDateIso();
  const baseDone = prefs.dailyTasksDate === today ? prefs.dailyTasksDone : [];
  if (baseDone.includes(taskId)) return prefs;
  return saveCompanionPreferences({
    ...prefs,
    dailyTasksDate: today,
    dailyTasksDone: [...baseDone, taskId],
  });
}

/** Forget the stored position and tell the live companion to jump back to a safe spot. */
export function requestCompanionPositionReset(): void {
  try {
    if (typeof localStorage !== 'undefined') {
      localStorage.removeItem(COMPANION_POSITION_STORAGE_KEY);
    }
  } catch {
    // ignore
  }
  try {
    if (typeof window !== 'undefined' && typeof window.dispatchEvent === 'function') {
      window.dispatchEvent(new Event(COMPANION_RESET_POSITION_EVENT));
    }
  } catch {
    // ignore
  }
}

/** Explicitly show or hide the companion (only this setting may ever hide it). */
export function setCompanionVisibility(
  prefs: CompanionPreferences,
  isVisible: boolean
): CompanionPreferences {
  return saveCompanionPreferences({ ...prefs, isVisible });
}

/** "Show and restore default position": visible again, back inside the safe viewport area. */
export function showAndRestoreCompanion(prefs: CompanionPreferences): CompanionPreferences {
  const next = saveCompanionPreferences({ ...prefs, isVisible: true });
  requestCompanionPositionReset();
  return next;
}

/**
 * Gentle soft synthesized Web Audio chimes — strictly respects user soundEnabled setting.
 */
export function playCompanionChime(
  kind: 'pet' | 'high_five' | 'win' | 'switch' | 'nudge',
  enabled: boolean
): void {
  if (!enabled || typeof window === 'undefined') return;
  try {
    const AudioCtx =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx) return;
    const ctx = new AudioCtx();
    const now = ctx.currentTime;

    const notesByKind: Record<typeof kind, number[]> = {
      pet: [523.25, 659.25],
      high_five: [587.33, 880],
      win: [523.25, 659.25, 783.99, 1046.5],
      switch: [440, 554.37],
      nudge: [493.88],
    };

    const notes = notesByKind[kind];
    notes.forEach((freq, idx) => {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(freq, now + idx * 0.065);
      gain.gain.setValueAtTime(0.0001, now + idx * 0.065);
      gain.gain.exponentialRampToValueAtTime(0.045, now + idx * 0.065 + 0.02);
      gain.gain.exponentialRampToValueAtTime(0.0001, now + idx * 0.065 + 0.16);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(now + idx * 0.065);
      osc.stop(now + idx * 0.065 + 0.18);
    });

    setTimeout(() => {
      void ctx.close().catch(() => {});
    }, 650);
  } catch {
    // ignore Web Audio autoplay restrictions
  }
}

let lastTypingTickAt = 0;
let typingCtx: AudioContext | null = null;

/** Very quiet, short "tick" for the companion typing out a bubble. No-op unless enabled. */
export function playTypingTick(enabled: boolean): void {
  if (!enabled || typeof window === 'undefined') return;
  const nowMs = Date.now();
  if (nowMs - lastTypingTickAt < 45) return;
  lastTypingTickAt = nowMs;
  try {
    const AudioCtx =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx) return;
    if (!typingCtx) typingCtx = new AudioCtx();
    const ctx = typingCtx;
    const t = ctx.currentTime;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(900 + Math.random() * 180, t);
    gain.gain.setValueAtTime(0.0001, t);
    gain.gain.exponentialRampToValueAtTime(0.018, t + 0.006);
    gain.gain.exponentialRampToValueAtTime(0.0001, t + 0.05);
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start(t);
    osc.stop(t + 0.06);
  } catch {
    // ignore Web Audio autoplay restrictions
  }
}
