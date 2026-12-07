import { useCallback, useEffect, useRef, useState } from 'react';
import { SupportedLanguage } from './i18n';

export type BuiltInCharacterId =
  | 'wameed'
  | 'rased'
  | 'sharara'
  | 'sukoon'
  | 'maidani'
  | 'penguin'
  | 'bear'
  | 'fox'
  | 'owl'
  | 'cat'
  | 'rabbit'
  | 'dragon';
export type CompanionColorMode = 'theme' | 'preset' | 'custom';
export type InteractionWay = 'friendly_fun' | 'practical_ops' | 'quiet_edge';
export type DailyCompanionTaskId = 'pet' | 'high_five' | 'water' | 'play_game' | 'ask_report';

export interface AvatarShapeDefinition {
  id: BuiltInCharacterId;
  labelAr: string;
  labelEn: string;
  descAr: string;
  descEn: string;
}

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
  colorMode: CompanionColorMode;
  color: string;
  userNickname?: string;
}

export interface CompanionPreferences {
  isVisible: boolean;
  selectedCharacterId: string;
  avatarShape: BuiltInCharacterId;
  companionName: string;
  userNickname: string;
  colorMode: CompanionColorMode;
  presetColor: string;
  customColor: string;
  interactionWay: InteractionWay;
  autonomousMove: boolean;
  speaks: boolean;
  soundEnabled: boolean;
  typingSoundEnabled: boolean;
  showNameTag: boolean;
  customCharacters: CustomCompanionCharacter[];
  dailyTasksDate: string;
  dailyTasksDone: DailyCompanionTaskId[];
}

export const COMPANION_PREFS_STORAGE_KEY = 'balaghat_companion_prefs_v3';
export const COMPANION_PREFS_EVENT = 'balaghat:companion-prefs-change';
export const COMPANION_RESTORE_POS_EVENT = 'balaghat:companion-restore-position';

export const AVATAR_SHAPES: AvatarShapeDefinition[] = [
  {
    id: 'wameed',
    labelAr: 'شعلة مضيئة حية',
    labelEn: 'Living Luminous Flame',
    descAr: 'شعلة ثلاثية الألسنة متوهجة مع أيدٍ متحركة وملامح تفاعلية حية',
    descEn: 'Multi-tongued luminous flame with animated hands and expressive moods',
  },
  {
    id: 'rased',
    labelAr: 'عدسة / رادار ذكي',
    labelEn: 'Smart Radar Lens',
    descAr: 'تصميم هندسي دائري بلمسات تقنية ومؤشر مسح هادئ',
    descEn: 'Smooth circular lens shell with calm precision reticle',
  },
  {
    id: 'sharara',
    labelAr: 'شرارة / نجمة وامضة',
    labelEn: 'Twinkling Spark Star',
    descAr: 'هيئة نشطة بأطراف متوهجة ونبض خفيف سريع',
    descEn: 'Energetic star-spark form with luminous facets',
  },
  {
    id: 'sukoon',
    labelAr: 'سحابة هادئة',
    labelEn: 'Serene Cloud',
    descAr: 'شكل انسيابي ناعم بحواف مريحة وحركة هادئة',
    descEn: 'Pillowy fluid cloud silhouette with gentle motion',
  },
  {
    id: 'maidani',
    labelAr: 'الرفيق المدمج',
    labelEn: 'Compact Field Orb',
    descAr: 'تصميم بسيط وعالي التباين مناسب للواجهة السريعة',
    descEn: 'Clean high-contrast compact badge for rapid clarity',
  },
  {
    id: 'penguin',
    labelAr: 'البطريق اللطيف',
    labelEn: 'Cute Penguin',
    descAr: 'هيئة بطريق ودودة بأجنحة متحركة وحركة لطيفة',
    descEn: 'Friendly penguin silhouette with animated flippers',
  },
  {
    id: 'bear',
    labelAr: 'الدب الدافئ',
    labelEn: 'Warm Bear',
    descAr: 'هيئة دب دافئة بأذنين مستديرتين وأيدٍ مرحة',
    descEn: 'Cozy bear form with rounded ears and playful paws',
  },
  {
    id: 'fox',
    labelAr: 'الثعلب الذكي',
    labelEn: 'Clever Fox',
    descAr: 'هيئة ثعلب ذكي بأذنين مدببتين وذيل متوهج',
    descEn: 'Alert fox silhouette with pointed ears',
  },
  {
    id: 'owl',
    labelAr: 'البومة الحكيمة',
    labelEn: 'Wise Owl',
    descAr: 'هيئة بومة حكيمة بعيون واسعة وأجنحة ناعمة',
    descEn: 'Wise owl form with expressive wide eyes',
  },
  {
    id: 'cat',
    labelAr: 'القطة الأنيقة',
    labelEn: 'Elegant Cat',
    descAr: 'هيئة قطة مرحة بأذنين لطفتين وحركة سلسة',
    descEn: 'Playful cat silhouette with cute ears',
  },
  {
    id: 'rabbit',
    labelAr: 'الأرنب السريع',
    labelEn: 'Swift Rabbit',
    descAr: 'هيئة أرنب نشط بأذنين طويلتين وحركات خفيفة',
    descEn: 'Energetic rabbit form with long expressive ears',
  },
  {
    id: 'dragon',
    labelAr: 'التنين الصغير',
    labelEn: 'Mini Dragon',
    descAr: 'هيئة تننين صغير بقرون وأجنحة وامضة',
    descEn: 'Mini dragon silhouette with gentle horns and wings',
  },
];

export const BUILT_IN_CHARACTERS: CompanionCharacterDefinition[] = [
  {
    id: 'wameed',
    baseShape: 'wameed',
    nameAr: 'وميض',
    nameEn: 'Wameed',
    taglineAr: 'شعلة مضيئة حية بأيدٍ متحركة · طاقة دافئة وتفاعل حي',
    taglineEn: 'Living flame with animated hands · Warm balanced energy',
    defaultColor: '#0ea5e9',
  },
  {
    id: 'rased',
    baseShape: 'rased',
    nameAr: 'راصد',
    nameEn: 'Rased',
    taglineAr: 'عدسة ورادار ذكي · قراءة دقيقة للبلاغات',
    taglineEn: 'Smart lens · Sharp field report observer',
    defaultColor: '#6366f1',
  },
  {
    id: 'sharara',
    baseShape: 'sharara',
    nameAr: 'شرارة',
    nameEn: 'Sharara',
    taglineAr: 'نجمة وامضة نشطة · تعشق الألعاب والرقص',
    taglineEn: 'Twinkling spark · Loves games and upbeat moves',
    defaultColor: '#f59e0b',
  },
  {
    id: 'sukoon',
    baseShape: 'sukoon',
    nameAr: 'سكون',
    nameEn: 'Sukoon',
    taglineAr: 'سحابة هادئة · حضور مريح وبسيط على الشاشة',
    taglineEn: 'Serene cloud · Soft gentle presence',
    defaultColor: '#10b981',
  },
  {
    id: 'maidani',
    baseShape: 'maidani',
    nameAr: 'ميداني',
    nameEn: 'Maidani',
    taglineAr: 'رفيق مدمج واضح التباين · مثالي للعمل السريع',
    taglineEn: 'Compact companion · Crisp high-contrast clarity',
    defaultColor: '#14b8a6',
  },
  {
    id: 'penguin',
    baseShape: 'penguin',
    nameAr: 'بطريق',
    nameEn: 'Penguin',
    taglineAr: 'بطريق لطيف بأجنحة متحركة · حركة مرحة ودودة',
    taglineEn: 'Friendly penguin companion with lively flippers',
    defaultColor: '#38bdf8',
  },
  {
    id: 'bear',
    baseShape: 'bear',
    nameAr: 'دبدوب',
    nameEn: 'Bear',
    taglineAr: 'دب دافئ بأذنين مستديرتين · حضور مريح ومحبوب',
    taglineEn: 'Cozy bear with rounded ears and warm presence',
    defaultColor: '#d97706',
  },
  {
    id: 'fox',
    baseShape: 'fox',
    nameAr: 'ثعلب',
    nameEn: 'Fox',
    taglineAr: 'ثعلب ذكي بأذنين مدببتين · طاقة حيوية ذكية',
    taglineEn: 'Clever fox with alert ears and agile motion',
    defaultColor: '#ea580c',
  },
  {
    id: 'owl',
    baseShape: 'owl',
    nameAr: 'بومة',
    nameEn: 'Owl',
    taglineAr: 'بومة حكيمة بعيون واسعة · تركيز وإرشاد دقيق',
    taglineEn: 'Wise owl with wide observant eyes',
    defaultColor: '#6366f1',
  },
  {
    id: 'cat',
    baseShape: 'cat',
    nameAr: 'قطقوطة',
    nameEn: 'Cat',
    taglineAr: 'قطة أنيقة مرحة · حركة ناعمة تفاعلية',
    taglineEn: 'Playful cat with smooth elegant animation',
    defaultColor: '#ec4899',
  },
  {
    id: 'rabbit',
    baseShape: 'rabbit',
    nameAr: 'أرنوب',
    nameEn: 'Rabbit',
    taglineAr: 'أرنب نشط بأذنين طويلتين · خفة ونشاط مستمر',
    taglineEn: 'Swift rabbit with expressive ears and nimble energy',
    defaultColor: '#10b981',
  },
  {
    id: 'dragon',
    baseShape: 'dragon',
    nameAr: 'تنين',
    nameEn: 'Dragon',
    taglineAr: 'تنين صغير أسطوري بأجنحة متوهجة · حضور ساحر ومبهر',
    taglineEn: 'Mini dragon with glowing wings and majestic spark',
    defaultColor: '#8b5cf6',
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
  { id: 'pet', titleAr: 'امسح على الصديق', titleEn: 'Pet your friend' },
  { id: 'high_five', titleAr: 'تبادل معه كفّك!', titleEn: 'Share a High-Five' },
  { id: 'water', titleAr: 'تفاعل بالماء المنعش', titleEn: 'Play with refreshing water' },
  { id: 'play_game', titleAr: 'العب جولة أو رقصة', titleEn: 'Play a mini-game or dance' },
  { id: 'ask_report', titleAr: 'استعن بالصديق في الإرشاد أو البحث', titleEn: 'Ask for guidance or a report' },
];

export function getTodayDateIso(now: Date = new Date()): string {
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, '0');
  const d = String(now.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export const DEFAULT_COMPANION_PREFERENCES: CompanionPreferences = {
  isVisible: true,
  selectedCharacterId: 'wameed',
  avatarShape: 'wameed',
  companionName: '',
  userNickname: '',
  colorMode: 'theme',
  presetColor: '#0ea5e9',
  customColor: '#0ea5e9',
  interactionWay: 'friendly_fun',
  autonomousMove: true,
  speaks: true,
  soundEnabled: false,
  typingSoundEnabled: true,
  showNameTag: false,
  customCharacters: [],
  dailyTasksDate: getTodayDateIso(),
  dailyTasksDone: [],
};

const companionPrefsMemory = new Map<string, CompanionPreferences>();

export function isBuiltInAvatarShape(raw: unknown): raw is BuiltInCharacterId {
  return (
    raw === 'wameed' ||
    raw === 'rased' ||
    raw === 'sharara' ||
    raw === 'sukoon' ||
    raw === 'maidani' ||
    raw === 'penguin' ||
    raw === 'bear' ||
    raw === 'fox' ||
    raw === 'owl' ||
    raw === 'cat' ||
    raw === 'rabbit' ||
    raw === 'dragon'
  );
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
  const baseShape: BuiltInCharacterId = isBuiltInAvatarShape(obj.baseShape)
    ? obj.baseShape
    : 'wameed';
  const colorMode: CompanionColorMode =
    obj.colorMode === 'theme' || obj.colorMode === 'preset' || obj.colorMode === 'custom'
      ? obj.colorMode
      : 'custom';
  if (!id || !nameAr) return null;
  return {
    id,
    nameAr,
    nameEn,
    baseShape,
    colorMode,
    color: normalizeHexColor(obj.color, '#0ea5e9'),
    userNickname: sanitizeCompanionLabel(obj.userNickname, 24) || undefined,
  };
}

export function mergeWithDefaultPreferences(
  raw: unknown,
  todayIso: string = getTodayDateIso()
): CompanionPreferences {
  const base: CompanionPreferences = {
    ...DEFAULT_COMPANION_PREFERENCES,
    dailyTasksDate: todayIso,
    dailyTasksDone: [],
  };
  if (!raw || typeof raw !== 'object') return base;
  const obj = raw as Record<string, unknown>;

  const customCharacters = Array.isArray(obj.customCharacters)
    ? obj.customCharacters
        .map(sanitizeCustomCharacter)
        .filter((c): c is CustomCompanionCharacter => Boolean(c))
        .slice(0, 8)
    : [];

  const colorMode: CompanionColorMode =
    obj.colorMode === 'preset' || obj.colorMode === 'custom' ? obj.colorMode : 'theme';

  const interactionWay: InteractionWay =
    obj.interactionWay === 'practical_ops' || obj.interactionWay === 'quiet_edge'
      ? obj.interactionWay
      : 'friendly_fun';

  const validDoneIds: DailyCompanionTaskId[] = ['pet', 'high_five', 'water', 'play_game', 'ask_report'];
  const sameDay = obj.dailyTasksDate === todayIso;
  const dailyTasksDone =
    sameDay && Array.isArray(obj.dailyTasksDone)
      ? obj.dailyTasksDone.filter((item): item is DailyCompanionTaskId =>
          validDoneIds.includes(item as DailyCompanionTaskId)
        )
      : [];

  const candidateCharId = sanitizeCompanionLabel(obj.selectedCharacterId, 40) || 'wameed';
  const builtInMatch = BUILT_IN_CHARACTERS.find((c) => c.id === candidateCharId);
  const customMatch = customCharacters.find((c) => c.id === candidateCharId);
  const resolvedCharId = builtInMatch ? builtInMatch.id : customMatch ? customMatch.id : 'wameed';
  const fallbackShape: BuiltInCharacterId = builtInMatch
    ? builtInMatch.baseShape
    : customMatch
    ? customMatch.baseShape
    : 'wameed';

  const avatarShape: BuiltInCharacterId = isBuiltInAvatarShape(obj.avatarShape)
    ? obj.avatarShape
    : fallbackShape;

  return {
    // Anti-hidden invariant: default is always visible unless explicitly hidden (isVisible === false)
    isVisible: obj.isVisible === false ? false : true,
    selectedCharacterId: resolvedCharId,
    avatarShape,
    companionName: sanitizeCompanionLabel(obj.companionName, 26),
    userNickname: sanitizeCompanionLabel(obj.userNickname, 24),
    colorMode,
    presetColor: normalizeHexColor(obj.presetColor, '#0ea5e9'),
    customColor: normalizeHexColor(obj.customColor, '#0ea5e9'),
    interactionWay,
    autonomousMove: typeof obj.autonomousMove === 'boolean' ? obj.autonomousMove : true,
    speaks: typeof obj.speaks === 'boolean' ? obj.speaks : true,
    soundEnabled: typeof obj.soundEnabled === 'boolean' ? obj.soundEnabled : false,
    typingSoundEnabled:
      typeof obj.typingSoundEnabled === 'boolean' ? obj.typingSoundEnabled : true,
    showNameTag: typeof obj.showNameTag === 'boolean' ? obj.showNameTag : false,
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

function broadcastCompanionPreferences(clean: CompanionPreferences): void {
  if (typeof window !== 'undefined' && typeof window.dispatchEvent === 'function') {
    const emit = () => {
      try {
        window.dispatchEvent(
          new CustomEvent<CompanionPreferences>(COMPANION_PREFS_EVENT, { detail: clean })
        );
      } catch {
        // ignore in non-browser mocks
      }
    };
    if (typeof queueMicrotask === 'function') {
      queueMicrotask(emit);
    } else {
      emit();
    }
  }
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
  broadcastCompanionPreferences(clean);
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
  broadcastCompanionPreferences(clean);
  return clean;
}

export function requestRestoreCompanionDefaultPosition(): CompanionPreferences {
  const current = loadCompanionPreferences();
  const next = saveCompanionPreferences({
    ...current,
    isVisible: true,
  });
  if (typeof window !== 'undefined' && typeof window.dispatchEvent === 'function') {
    try {
      window.dispatchEvent(new CustomEvent(COMPANION_RESTORE_POS_EVENT));
    } catch {
      // ignore
    }
  }
  return next;
}

export function useCompanionPreferences() {
  const [prefs, setPrefsState] = useState<CompanionPreferences>(() => loadCompanionPreferences());
  const prefsRef = useRef<CompanionPreferences>(prefs);
  prefsRef.current = prefs;

  useEffect(() => {
    const onCustomSync = (event: Event) => {
      const custom = event as CustomEvent<CompanionPreferences>;
      const next = custom.detail
        ? mergeWithDefaultPreferences(custom.detail)
        : loadCompanionPreferences();
      prefsRef.current = next;
      setPrefsState(next);
    };
    const onStorage = (event: StorageEvent) => {
      if (event.key === COMPANION_PREFS_STORAGE_KEY) {
        const next = loadCompanionPreferences();
        prefsRef.current = next;
        setPrefsState(next);
      }
    };
    window.addEventListener(COMPANION_PREFS_EVENT, onCustomSync);
    window.addEventListener('storage', onStorage);
    return () => {
      window.removeEventListener(COMPANION_PREFS_EVENT, onCustomSync);
      window.removeEventListener('storage', onStorage);
    };
  }, []);

  const updatePrefs = useCallback(
    (updater: CompanionPreferences | ((prev: CompanionPreferences) => CompanionPreferences)) => {
      const current = prefsRef.current;
      const next = typeof updater === 'function' ? updater(current) : updater;
      const clean = saveCompanionPreferences(next);
      prefsRef.current = clean;
      setPrefsState(clean);
    },
    []
  );

  const setPrefsSafe = useCallback(
    (updater: CompanionPreferences | ((prev: CompanionPreferences) => CompanionPreferences)) => {
      const current = prefsRef.current;
      const next = typeof updater === 'function' ? updater(current) : updater;
      const clean = mergeWithDefaultPreferences(next);
      prefsRef.current = clean;
      setPrefsState(clean);
    },
    []
  );

  return { prefs, setPrefs: setPrefsSafe, updatePrefs };
}

export function resolveActiveCharacterDefinition(
  prefs: CompanionPreferences
): CompanionCharacterDefinition {
  const builtIn = BUILT_IN_CHARACTERS.find((c) => c.id === prefs.selectedCharacterId);
  if (builtIn) {
    return {
      ...builtIn,
      baseShape: isBuiltInAvatarShape(prefs.avatarShape) ? prefs.avatarShape : builtIn.baseShape,
    };
  }

  const custom = prefs.customCharacters.find((c) => c.id === prefs.selectedCharacterId);
  if (custom) {
    return {
      id: custom.id,
      baseShape: isBuiltInAvatarShape(prefs.avatarShape) ? prefs.avatarShape : custom.baseShape,
      nameAr: custom.nameAr,
      nameEn: custom.nameEn || custom.nameAr,
      taglineAr: 'شخصية مخصصة من تصميمك',
      taglineEn: 'Custom character designed by you',
      defaultColor: custom.color,
      isCustom: true,
    };
  }

  return {
    ...BUILT_IN_CHARACTERS[0],
    baseShape: isBuiltInAvatarShape(prefs.avatarShape) ? prefs.avatarShape : 'wameed',
  };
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
    return themeAccentColor?.trim() || activeDef.defaultColor;
  }
  return themeAccentColor?.trim() || activeDef.defaultColor;
}

export function selectCompanionCharacter(
  prefs: CompanionPreferences,
  characterId: string
): CompanionPreferences {
  const builtIn = BUILT_IN_CHARACTERS.find((c) => c.id === characterId);
  if (builtIn) {
    return saveCompanionPreferences({
      ...prefs,
      isVisible: true,
      selectedCharacterId: builtIn.id,
      avatarShape: builtIn.baseShape,
    });
  }
  const custom = prefs.customCharacters.find((c) => c.id === characterId);
  if (custom) {
    const colorUpdate =
      custom.colorMode === 'preset'
        ? { colorMode: 'preset' as const, presetColor: custom.color }
        : custom.colorMode === 'custom'
        ? { colorMode: 'custom' as const, customColor: custom.color }
        : { colorMode: 'theme' as const };
    return saveCompanionPreferences({
      ...prefs,
      isVisible: true,
      selectedCharacterId: custom.id,
      avatarShape: custom.baseShape,
      userNickname: custom.userNickname !== undefined ? custom.userNickname : prefs.userNickname,
      ...colorUpdate,
    });
  }
  return prefs;
}

export function setCompanionAvatarShape(
  prefs: CompanionPreferences,
  shape: BuiltInCharacterId
): CompanionPreferences {
  const updatedCustoms = prefs.customCharacters.map((c) =>
    c.id === prefs.selectedCharacterId ? { ...c, baseShape: shape } : c
  );
  return saveCompanionPreferences({
    ...prefs,
    avatarShape: shape,
    customCharacters: updatedCustoms,
  });
}

export function addCustomCharacter(
  prefs: CompanionPreferences,
  input: {
    name: string;
    baseShape: BuiltInCharacterId;
    color: string;
    colorMode?: CompanionColorMode;
    userNickname?: string;
  }
): CompanionPreferences {
  const cleanName = sanitizeCompanionLabel(input.name, 24);
  if (!cleanName) return prefs;
  const cleanShape: BuiltInCharacterId = isBuiltInAvatarShape(input.baseShape)
    ? input.baseShape
    : 'wameed';
  const cleanMode: CompanionColorMode = input.colorMode || 'custom';
  const cleanColor = normalizeHexColor(input.color, '#0ea5e9');
  const cleanNickname =
    input.userNickname !== undefined
      ? sanitizeCompanionLabel(input.userNickname, 24)
      : prefs.userNickname;

  const newId = `custom_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
  const entry: CustomCompanionCharacter = {
    id: newId,
    nameAr: cleanName,
    nameEn: cleanName,
    baseShape: cleanShape,
    colorMode: cleanMode,
    color: cleanColor,
    userNickname: cleanNickname,
  };

  const next: CompanionPreferences = {
    ...prefs,
    isVisible: true,
    selectedCharacterId: newId,
    avatarShape: cleanShape,
    companionName: '',
    userNickname: cleanNickname,
    colorMode: cleanMode,
    presetColor: cleanMode === 'preset' ? cleanColor : prefs.presetColor,
    customColor: cleanMode === 'custom' ? cleanColor : prefs.customColor,
    customCharacters: [...prefs.customCharacters.slice(-7), entry],
  };
  return saveCompanionPreferences(next);
}

export function removeCustomCharacter(
  prefs: CompanionPreferences,
  characterId: string
): CompanionPreferences {
  const remaining = prefs.customCharacters.filter((c) => c.id !== characterId);
  const wasSelected = prefs.selectedCharacterId === characterId;
  return saveCompanionPreferences({
    ...prefs,
    selectedCharacterId: wasSelected ? 'wameed' : prefs.selectedCharacterId,
    avatarShape: wasSelected ? 'wameed' : prefs.avatarShape,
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

/**
 * Gentle soft synthesized Web Audio chimes — strictly respects user soundEnabled setting.
 */
export function playCompanionChime(
  kind: 'pet' | 'high_five' | 'win' | 'switch' | 'nudge' | 'dance' | 'water',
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
      pet: [523.25, 659.25, 783.99],
      high_five: [587.33, 880],
      win: [523.25, 659.25, 783.99, 1046.5],
      switch: [440, 554.37],
      nudge: [493.88],
      dance: [523.25, 587.33, 659.25, 783.99, 659.25],
      water: [392.0, 523.25, 659.25, 987.77],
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

let sharedTypingAudioCtx: AudioContext | null = null;
let lastTypingTapMs = 0;

/**
 * Soft calm acoustic key tap feedback when typing inside the companion drawer,
 * using a single shared AudioContext with rate-limiting so rapid input never glitches.
 */
export function playTypingKeySound(enabled: boolean): void {
  if (!enabled || typeof window === 'undefined') return;
  const nowMs = Date.now();
  if (nowMs - lastTypingTapMs < 35) return;
  lastTypingTapMs = nowMs;

  try {
    const AudioCtx =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx) return;

    if (!sharedTypingAudioCtx || sharedTypingAudioCtx.state === 'closed') {
      sharedTypingAudioCtx = new AudioCtx();
    }
    if (sharedTypingAudioCtx.state === 'suspended') {
      void sharedTypingAudioCtx.resume().catch(() => {});
    }

    const ctx = sharedTypingAudioCtx;
    const now = ctx.currentTime;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(640, now);
    osc.frequency.exponentialRampToValueAtTime(340, now + 0.022);

    gain.gain.setValueAtTime(0.0001, now);
    gain.gain.exponentialRampToValueAtTime(0.024, now + 0.004);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.026);

    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start(now);
    osc.stop(now + 0.03);
  } catch {
    // ignore Web Audio autoplay restrictions
  }
}
