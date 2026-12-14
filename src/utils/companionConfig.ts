import { useCallback, useEffect, useRef, useState } from 'react';
import { SupportedLanguage } from './i18n';

export type BuiltInCharacterId =
  | 'wameed'
  | 'rased'
  | 'sharara'
  | 'sukoon'
  | 'maidani';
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

export interface AvatarPresetDefinition {
  id: string;
  characterId: string;
  baseShape: BuiltInCharacterId;
  nameAr: string;
  nameEn: string;
  descAr: string;
  descEn: string;
  colorMode: CompanionColorMode;
  accentHex: string;
  usesAttachedWameedSprite: boolean;
}

export interface CompanionPreferences {
  isVisible: boolean;
  selectedCharacterId: string;
  avatarShape: BuiltInCharacterId;
  avatarPresetId: string;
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
    labelAr: 'وميض الأصلي',
    labelEn: 'Wameed Classic',
    descAr: 'شعلة مضيئة ناعمة بقمة منحنية ونجمة داخلية وكرتين جانبيتين متوهجتين',
    descEn: 'Soft teardrop flame with curved apex, inner star sparkle, and glowing side orbs',
  },
  {
    id: 'rased',
    labelAr: 'وميض السماوي',
    labelEn: 'Wameed Azure',
    descAr: 'هيئة وميض المضيئة بلمعة سماوية هادئة وهالة ضوئية محيطة',
    descEn: 'Wameed luminous flame form with calm azure aura and star gleam',
  },
  {
    id: 'sharara',
    labelAr: 'وميض الذهبي',
    labelEn: 'Wameed Flare',
    descAr: 'هيئة وميض المتوهجة بنبض شرارات ناعم وهالة مضيئة نشطة',
    descEn: 'Radiant Wameed flame form with lively spark pulse and halo',
  },
  {
    id: 'sukoon',
    labelAr: 'وميض الهادئ',
    labelEn: 'Wameed Serene',
    descAr: 'هيئة وميض الانسيابية بإضاءة ناعمة وحركة مريحة للعين',
    descEn: 'Gentle Wameed flame form with soft calming glow',
  },
  {
    id: 'maidani',
    labelAr: 'وميض الميداني',
    labelEn: 'Wameed Field',
    descAr: 'هيئة وميض عالية الوضوح مناسبة لمتابعة البلاغات السريعة',
    descEn: 'High-clarity Wameed flame form tuned for rapid field follow-up',
  },
];

export const BUILT_IN_CHARACTERS: CompanionCharacterDefinition[] = [
  {
    id: 'wameed',
    baseShape: 'wameed',
    nameAr: 'وميض',
    nameEn: 'Wameed',
    taglineAr: 'شعلة مضيئة حية بكرتين جانبيتين متوهجتين · طاقة دافئة وتفاعل حي',
    taglineEn: 'Living teardrop flame with glowing side orbs · Warm balanced energy',
    defaultColor: '#0ea5e9',
  },
  {
    id: 'rased',
    baseShape: 'rased',
    nameAr: 'وميض الراصد',
    nameEn: 'Wameed Observer',
    taglineAr: 'وميض بتركيز ذكي · متابعة دقيقة للبلاغات والتأخير',
    taglineEn: 'Focused Wameed · Sharp field report observer',
    defaultColor: '#6366f1',
  },
  {
    id: 'sharara',
    baseShape: 'sharara',
    nameAr: 'وميض المتقد',
    nameEn: 'Wameed Spark',
    taglineAr: 'وميض النشيط · يعشق الكرة والشرارات والتشقلب',
    taglineEn: 'Lively Wameed · Loves ball play, sparks, and flips',
    defaultColor: '#f59e0b',
  },
  {
    id: 'sukoon',
    baseShape: 'sukoon',
    nameAr: 'وميض الساكن',
    nameEn: 'Wameed Calm',
    taglineAr: 'وميض الهادئ · حضور مريح وبسيط على الشاشة',
    taglineEn: 'Calm Wameed · Soft gentle presence',
    defaultColor: '#10b981',
  },
  {
    id: 'maidani',
    baseShape: 'maidani',
    nameAr: 'وميض الميداني',
    nameEn: 'Wameed Field',
    taglineAr: 'وميض واضح التباين · مثالي للعمل الميداني السريع',
    taglineEn: 'High-contrast Wameed · Built for fast field operations',
    defaultColor: '#14b8a6',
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

export const AVATAR_PRESETS: AvatarPresetDefinition[] = [
  {
    id: 'wameed-ethereal',
    characterId: 'wameed',
    baseShape: 'wameed',
    nameAr: 'وميض الأصلي (الأساسي)',
    nameEn: 'Wameed Ethereal (Default)',
    descAr: 'الشخصية الرسمية المعتمدة بهالتها السماوية المضيئة',
    descEn: 'Official crystal-blue wispy Wameed avatar with luminous halo',
    colorMode: 'theme',
    accentHex: '#0ea5e9',
    usesAttachedWameedSprite: true,
  },
  {
    id: 'wameed-aurora',
    characterId: 'wameed',
    baseShape: 'wameed',
    nameAr: 'وميض الشفق الزمردي',
    nameEn: 'Wameed Aurora Emerald',
    descAr: 'شخصية وميض المعتمدة مع هالة زمردية هادئة',
    descEn: 'Official Wameed sprite surrounded by an emerald aurora glow',
    colorMode: 'preset',
    accentHex: '#10b981',
    usesAttachedWameedSprite: true,
  },
  {
    id: 'wameed-nebula',
    characterId: 'wameed',
    baseShape: 'wameed',
    nameAr: 'وميض السديم البنفسجي',
    nameEn: 'Wameed Violet Nebula',
    descAr: 'شخصية وميض المعتمدة مع توهج بنفسجي أثيري',
    descEn: 'Official Wameed sprite with soft violet nebula aura',
    colorMode: 'preset',
    accentHex: '#8b5cf6',
    usesAttachedWameedSprite: true,
  },
  {
    id: 'wameed-amber',
    characterId: 'wameed',
    baseShape: 'wameed',
    nameAr: 'وميض الشعلة الكهرمانية',
    nameEn: 'Wameed Amber Glow',
    descAr: 'شخصية وميض المعتمدة بإضاءة كهرمانية دافئة',
    descEn: 'Official Wameed sprite with warm amber halo',
    colorMode: 'preset',
    accentHex: '#f97316',
    usesAttachedWameedSprite: true,
  },
  {
    id: 'rased-beacon',
    characterId: 'rased',
    baseShape: 'rased',
    nameAr: 'راصد الإسناد',
    nameEn: 'Observer Beacon',
    descAr: 'أيقونة راصد الهندسية لمتابعة البلاغات والتأخير',
    descEn: 'Precision geometric observer emblem for field alerts',
    colorMode: 'preset',
    accentHex: '#6366f1',
    usesAttachedWameedSprite: false,
  },
  {
    id: 'sharara-nova',
    characterId: 'sharara',
    baseShape: 'sharara',
    nameAr: 'شرارة النشاط',
    nameEn: 'Solar Flare Spark',
    descAr: 'شعلة هندسية متقدة بنبض سريع ولعب تفاعلي',
    descEn: 'Lively faceted flare avatar tuned for energetic play',
    colorMode: 'preset',
    accentHex: '#ec4899',
    usesAttachedWameedSprite: false,
  },
  {
    id: 'sukoon-pearl',
    characterId: 'sukoon',
    baseShape: 'sukoon',
    nameAr: 'سكون الدائري',
    nameEn: 'Serene Pearl Orb',
    descAr: 'أفاتار دائري هادئ بإضاءة تيل مريحة للعين',
    descEn: 'Minimalist calm orb avatar with soft teal luminescence',
    colorMode: 'preset',
    accentHex: '#14b8a6',
    usesAttachedWameedSprite: false,
  },
];

export const DEFAULT_COMPANION_PREFERENCES: CompanionPreferences = {
  isVisible: false,
  selectedCharacterId: 'wameed',
  avatarShape: 'wameed',
  avatarPresetId: 'wameed-ethereal',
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
    raw === 'maidani'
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

  const candidatePresetId = sanitizeCompanionLabel(obj.avatarPresetId, 40);
  const presetMatch = AVATAR_PRESETS.find((p) => p.id === candidatePresetId);
  const resolvedPresetId = presetMatch
    ? presetMatch.id
    : AVATAR_PRESETS.find((p) => p.baseShape === avatarShape)?.id || 'wameed-ethereal';

  return {
    // Hidden by default on fresh install unless user explicitly enables visibility
    isVisible: typeof obj.isVisible === 'boolean' ? obj.isVisible : false,
    selectedCharacterId: resolvedCharId,
    avatarShape,
    avatarPresetId: resolvedPresetId,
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
    const matchingPreset = AVATAR_PRESETS.find((p) => p.baseShape === builtIn.baseShape);
    return saveCompanionPreferences({
      ...prefs,
      isVisible: true,
      selectedCharacterId: builtIn.id,
      avatarShape: builtIn.baseShape,
      avatarPresetId: matchingPreset?.id || prefs.avatarPresetId,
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

export function applyAvatarPreset(
  prefs: CompanionPreferences,
  presetId: string
): CompanionPreferences {
  const preset = AVATAR_PRESETS.find((p) => p.id === presetId);
  if (!preset) return prefs;
  return saveCompanionPreferences({
    ...prefs,
    isVisible: true,
    selectedCharacterId: preset.characterId,
    avatarShape: preset.baseShape,
    avatarPresetId: preset.id,
    colorMode: preset.colorMode,
    presetColor: preset.accentHex,
  });
}

export function setCompanionAvatarShape(
  prefs: CompanionPreferences,
  shape: BuiltInCharacterId
): CompanionPreferences {
  const updatedCustoms = prefs.customCharacters.map((c) =>
    c.id === prefs.selectedCharacterId ? { ...c, baseShape: shape } : c
  );
  const matchingPreset = AVATAR_PRESETS.find((p) => p.baseShape === shape);
  return saveCompanionPreferences({
    ...prefs,
    avatarShape: shape,
    avatarPresetId: matchingPreset?.id || prefs.avatarPresetId,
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
  kind: 'pet' | 'high_five' | 'win' | 'switch' | 'nudge' | 'dance' | 'water' | 'angry' | 'sparks' | 'ball',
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
      angry: [220.0, 196.0],
      sparks: [659.25, 880.0, 1174.66],
      ball: [440.0, 587.33],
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
