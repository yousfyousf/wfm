import React, { useMemo, useState } from 'react';
import { Eye, EyeOff, LocateFixed, Plus, RotateCcw, Trash2 } from 'lucide-react';
import { FlameCharacter } from './FlameCharacter';
import { SupportedLanguage } from '../utils/i18n';
import {
  BUILT_IN_CHARACTERS,
  BuiltInCharacterId,
  COMPANION_MOODS,
  COMPANION_PRESET_COLORS,
  COMPANION_SHAPE_IDS,
  CompanionColorMode,
  CompanionMood,
  InteractionWay,
  addCustomCharacter,
  playCompanionChime,
  removeCustomCharacter,
  requestCompanionPositionReset,
  resetCompanionPreferences,
  resolveActiveCharacterDefinition,
  resolveEffectiveCompanionColor,
  setCharacterShape,
  setCompanionVisibility,
  showAndRestoreCompanion,
} from '../utils/companionConfig';
import { useCompanionPreferences } from '../utils/useCompanionPreferences';

interface CompanionSettingsSectionProps {
  language: SupportedLanguage;
  isDark: boolean;
  accentColor?: string;
  lowSpecMode: boolean;
  onToggleLowSpec: (next: boolean) => void;
  onNotify?: (message: string) => void;
}

const SHAPE_LABELS: Record<BuiltInCharacterId, { ar: string; en: string }> = {
  wameed: { ar: 'قطرة مضيئة', en: 'Glowing Drop' },
  rased: { ar: 'عدسة ذكية', en: 'Smart Lens' },
  sharara: { ar: 'نجمة وامضة', en: 'Blinking Star' },
  sukoon: { ar: 'سحابة هادئة', en: 'Calm Cloud' },
  midani: { ar: 'رفيق مدمج', en: 'Compact Buddy' },
  penguin: { ar: 'بطريق', en: 'Penguin' },
  bear: { ar: 'دب', en: 'Bear' },
  fox: { ar: 'ثعلب', en: 'Fox' },
  owl: { ar: 'بومة', en: 'Owl' },
  cat: { ar: 'قطة', en: 'Cat' },
  rabbit: { ar: 'أرنب', en: 'Rabbit' },
  dragon: { ar: 'تنين صغير', en: 'Mini Dragon' },
};

const MOOD_LABELS: Record<CompanionMood, { ar: string; en: string }> = {
  idle: { ar: 'هادئ', en: 'Calm' },
  greeting: { ar: 'يرحب', en: 'Greeting' },
  hover: { ar: 'متفاعل', en: 'Engaged' },
  thinking: { ar: 'يفكر', en: 'Thinking' },
  guiding: { ar: 'يرشد', en: 'Guiding' },
  success: { ar: 'سعيد', en: 'Happy' },
  playing: { ar: 'يلعب', en: 'Playing' },
  dancing: { ar: 'يرقص', en: 'Dancing' },
  hiding: { ar: 'يختبئ', en: 'Hiding' },
  bored: { ar: 'ملل', en: 'Bored' },
  sleeping: { ar: 'نائم', en: 'Sleeping' },
};

const INTERACTION_WAYS: Array<{
  id: InteractionWay;
  titleAr: string;
  descAr: string;
  titleEn: string;
  descEn: string;
}> = [
  {
    id: 'friendly_fun',
    titleAr: 'ودود ومرح',
    descAr: 'كلام متنوع، ألعاب خفيفة، طبطبة وكفّك وردود لطيفة لحالة الاتصال',
    titleEn: 'Friendly & Playful',
    descEn: 'Playful chat, mini-games, pet/high-five, and connection reactions',
  },
  {
    id: 'practical_ops',
    titleAr: 'عملي / ميدان وتقارير',
    descAr: 'إجابات مختصرة مباشرة وتنفيذ سريع بدون إطالة',
    titleEn: 'Practical & Ops',
    descEn: 'Direct report & workflow assistance with zero idle chatter',
  },
  {
    id: 'quiet_edge',
    titleAr: 'هادئ على الحافة',
    descAr: 'حضور ساكن بحركة خفيفة جداً دون إزعاج أو فقاعات متكررة',
    titleEn: 'Quiet Edge',
    descEn: 'Minimal tranquil edge companion with smart input avoidance',
  },
];

/**
 * The ONLY place where the interactive companion is edited, hidden or restored.
 * It is mounted inside the top Settings (Appearance) dialog.
 */
export const CompanionSettingsSection: React.FC<CompanionSettingsSectionProps> = ({
  language,
  isDark,
  accentColor,
  lowSpecMode,
  onToggleLowSpec,
  onNotify,
}) => {
  const isEn = language === 'en';
  const [prefs, updatePrefs] = useCompanionPreferences();

  const activeDef = useMemo(() => resolveActiveCharacterDefinition(prefs), [prefs]);
  const effectiveColor = useMemo(
    () => resolveEffectiveCompanionColor(prefs, accentColor),
    [prefs, accentColor]
  );

  const [previewMood, setPreviewMood] = useState<CompanionMood>('idle');
  const [showCustomForm, setShowCustomForm] = useState(false);
  const [customName, setCustomName] = useState('');
  const [customShape, setCustomShape] = useState<BuiltInCharacterId>('wameed');
  const [customColorMode, setCustomColorMode] = useState<CompanionColorMode>('theme');
  const [customPreset, setCustomPreset] = useState(COMPANION_PRESET_COLORS[0].hex);
  const [customHex, setCustomHex] = useState('#0ea5e9');

  const t = (ar: string, en: string) => (isEn ? en : ar);
  const chime = (kind: Parameters<typeof playCompanionChime>[0]) =>
    playCompanionChime(kind, prefs.soundEnabled);

  const shapeDefaultColor = (shape: BuiltInCharacterId) =>
    BUILT_IN_CHARACTERS.find((c) => c.baseShape === shape)?.defaultColor ?? '#0ea5e9';

  const customColorValue =
    customColorMode === 'preset'
      ? customPreset
      : customColorMode === 'custom'
      ? customHex
      : accentColor || shapeDefaultColor(customShape);

  const handleCreateCustom = () => {
    if (!customName.trim()) return;
    addCustomCharacter(prefs, {
      name: customName,
      baseShape: customShape,
      color: customColorValue,
    });
    // addCustomCharacter saved + selected the new character; keep the chosen colour style in sync.
    updatePrefs((prev) => ({
      ...prev,
      colorMode: customColorMode,
      presetColor: customColorMode === 'preset' ? customPreset : prev.presetColor,
      customColor: customColorMode === 'custom' ? customHex : prev.customColor,
    }));
    setCustomName('');
    setShowCustomForm(false);
    chime('switch');
    onNotify?.(t('تمت إضافة شخصيتك المخصصة', 'Your custom character was added'));
  };

  const handleShowAndRestore = () => {
    showAndRestoreCompanion(prefs);
    chime('switch');
    onNotify?.(
      t('ظهرت الشخصية في موضعها الافتراضي الآمن', 'Companion is visible again at its safe default spot')
    );
  };

  const handleReset = () => {
    const clean = resetCompanionPreferences();
    requestCompanionPositionReset();
    playCompanionChime('switch', clean.soundEnabled);
    setPreviewMood('idle');
    setShowCustomForm(false);
    onNotify?.(t('تمت إعادة إعدادات الشخصية للوضع الافتراضي', 'Companion settings were reset'));
  };

  const switchClass = (on: boolean) =>
    `relative inline-flex h-6 w-11 shrink-0 cursor-pointer rounded-full border-2 border-transparent transition-colors duration-200 ease-in-out ${
      on ? 'bg-emerald-600' : 'bg-slate-300 dark:bg-slate-700'
    }`;
  const knobClass = (on: boolean) =>
    `pointer-events-none inline-block h-5 w-5 transform rounded-full bg-white shadow-lg transition duration-200 ease-in-out ${
      on ? 'translate-x-5' : 'translate-x-0'
    }`;

  return (
    <section
      data-testid="companion-settings-section"
      className="space-y-3.5 rounded-2xl border border-slate-200/70 dark:border-white/10 p-3.5"
    >
      <div className="flex items-center justify-between gap-3">
        <div className="min-w-0">
          <h3 className="text-xs font-bold text-slate-900 dark:text-white">
            {t('الشخصية التفاعلية (وميض وأصدقاؤه)', 'Interactive Companion')}
          </h3>
          <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">
            {t(
              'كل تعديل على الشخصية يتم من هنا فقط، وتبقى في الواجهة الرئيسية للإرشاد والتفاعل.',
              'All companion editing lives here; on the main screen it only guides and interacts.'
            )}
          </p>
        </div>
        <div className="shrink-0" data-testid="settings-preview-avatar-wrap">
          <FlameCharacter
            state={previewMood}
            archetype={activeDef.baseShape}
            size={56}
            accentColor={effectiveColor}
            isDark={isDark}
            lite={lowSpecMode}
            language={language}
            testId="settings-preview-avatar"
          />
        </div>
      </div>

      {/* Visibility + restore */}
      <div className="glass-subtle rounded-xl p-3 space-y-2">
        <div className="flex items-center justify-between gap-3">
          <div className="flex items-center gap-2 text-xs font-bold text-slate-800 dark:text-slate-100">
            {prefs.isVisible ? (
              <Eye className="w-4 h-4 text-emerald-500" />
            ) : (
              <EyeOff className="w-4 h-4 text-slate-400" />
            )}
            <span>{t('إظهار الشخصية على الشاشة', 'Show companion on screen')}</span>
          </div>
          <button
            type="button"
            role="switch"
            aria-checked={prefs.isVisible}
            data-testid="companion-visibility-toggle"
            onClick={() => setCompanionVisibility(prefs, !prefs.isVisible)}
            className={switchClass(prefs.isVisible)}
          >
            <span className={knobClass(prefs.isVisible)} />
          </button>
        </div>
        <button
          type="button"
          data-testid="companion-show-restore-btn"
          onClick={handleShowAndRestore}
          className="w-full min-h-[40px] rounded-xl border border-sky-300 dark:border-sky-800/70 bg-sky-50/70 dark:bg-sky-950/35 text-sky-700 dark:text-sky-300 font-bold text-xs flex items-center justify-center gap-1.5 hover:opacity-90 cursor-pointer"
        >
          <LocateFixed className="w-3.5 h-3.5" />
          <span>{t('إظهار واستعادة الموضع الافتراضي', 'Show & restore default position')}</span>
        </button>
      </div>

      {/* Low-spec mode (same switch as the main one, so it is reachable next to the companion) */}
      <div className="glass-subtle rounded-xl p-3 flex items-center justify-between gap-3">
        <div className="min-w-0">
          <p className="text-xs font-bold text-slate-800 dark:text-slate-100">
            {t('وضع الأجهزة الضعيفة', 'Low-spec (Lite) mode')}
          </p>
          <p className="text-[11px] text-slate-500 dark:text-slate-400">
            {t(
              'يخفف الحركة والمؤثرات الثقيلة وتبقى الشخصية ظاهرة بوضوح.',
              'Lightens motion and heavy effects; the companion stays clearly visible.'
            )}
          </p>
        </div>
        <button
          type="button"
          role="switch"
          aria-checked={lowSpecMode}
          data-testid="companion-low-spec-toggle"
          onClick={() => onToggleLowSpec(!lowSpecMode)}
          className={switchClass(lowSpecMode)}
        >
          <span className={knobClass(lowSpecMode)} />
        </button>
      </div>

      {/* Character gallery */}
      <div className="space-y-2.5">
        <div className="flex items-center justify-between gap-2">
          <h4 className="text-xs font-bold text-slate-800 dark:text-slate-100">
            {t('عالم الشخصيات', 'Companion Characters')}
          </h4>
          <button
            type="button"
            data-testid="toggle-custom-character-form-btn"
            onClick={() => setShowCustomForm((s) => !s)}
            className="inline-flex items-center gap-1 rounded-xl glass-subtle px-2.5 py-1 text-[11px] font-bold text-sky-600 dark:text-sky-300 cursor-pointer"
          >
            <Plus className="w-3.5 h-3.5" />
            <span>{t('شخصية مخصصة', 'Create Custom')}</span>
          </button>
        </div>

        {showCustomForm && (
          <div
            data-testid="custom-character-form"
            className="rounded-xl bg-slate-100/80 dark:bg-slate-900/80 border border-slate-200 dark:border-slate-700 p-2.5 space-y-2.5"
          >
            <input
              type="text"
              value={customName}
              onChange={(e) => setCustomName(e.target.value)}
              maxLength={24}
              data-testid="custom-character-name-input"
              placeholder={t('اسم شخصيتك المخصصة...', 'Custom character name...')}
              className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-2.5 py-1.5 text-xs text-slate-900 dark:text-slate-100"
            />

            <div className="grid grid-cols-5 gap-1.5">
              {COMPANION_SHAPE_IDS.map((shape) => (
                <button
                  key={shape}
                  type="button"
                  data-testid={`custom-character-shape-${shape}`}
                  aria-pressed={customShape === shape}
                  onClick={() => setCustomShape(shape)}
                  title={t(SHAPE_LABELS[shape].ar, SHAPE_LABELS[shape].en)}
                  className={`rounded-xl p-1 border flex items-center justify-center cursor-pointer ${
                    customShape === shape
                      ? 'border-sky-500 bg-sky-50/70 dark:bg-sky-950/40'
                      : 'glass-subtle border-slate-200/70 dark:border-white/10'
                  }`}
                >
                  <FlameCharacter
                    state="idle"
                    archetype={shape}
                    size={34}
                    accentColor={customColorValue}
                    isDark={isDark}
                    lite
                    language={language}
                    testId={`custom-shape-preview-${shape}`}
                  />
                </button>
              ))}
            </div>

            <div>
              <label className="block text-[10px] font-semibold text-slate-500 dark:text-slate-400 mb-1">
                {t('اسمك عنده (اختياري)', 'Your name to the companion (optional)')}
              </label>
              <input
                type="text"
                value={prefs.userNickname}
                onChange={(e) =>
                  updatePrefs((prev) => ({ ...prev, userNickname: e.target.value.slice(0, 24) }))
                }
                maxLength={24}
                data-testid="custom-character-user-nickname-input"
                placeholder={t('اتركه فارغاً لعدم ذكر اسم', 'Leave empty to omit')}
                className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-2.5 py-1.5 text-xs text-slate-900 dark:text-slate-100"
              />
            </div>

            <div className="space-y-1.5">
              <div className="grid grid-cols-3 gap-1.5">
                {(
                  [
                    { id: 'theme' as CompanionColorMode, ar: 'يتبع الثيم', en: 'Follow Theme' },
                    { id: 'preset' as CompanionColorMode, ar: 'لون ثابت', en: 'Preset Color' },
                    { id: 'custom' as CompanionColorMode, ar: 'لون مخصص', en: 'Custom Color' },
                  ] as const
                ).map((m) => (
                  <button
                    key={m.id}
                    type="button"
                    data-testid={`custom-character-color-mode-${m.id}`}
                    aria-pressed={customColorMode === m.id}
                    onClick={() => setCustomColorMode(m.id)}
                    className={`py-1.5 px-2 rounded-xl text-[10px] font-bold cursor-pointer ${
                      customColorMode === m.id
                        ? 'text-white'
                        : 'glass-subtle text-slate-700 dark:text-slate-300'
                    }`}
                    style={customColorMode === m.id ? { backgroundColor: customColorValue } : undefined}
                  >
                    {t(m.ar, m.en)}
                  </button>
                ))}
              </div>
              {customColorMode === 'preset' && (
                <div className="flex flex-wrap gap-2">
                  {COMPANION_PRESET_COLORS.map((c) => (
                    <button
                      key={c.id}
                      type="button"
                      onClick={() => setCustomPreset(c.hex)}
                      title={t(c.labelAr, c.labelEn)}
                      aria-label={t(c.labelAr, c.labelEn)}
                      style={{ backgroundColor: c.hex }}
                      className={`w-7 h-7 rounded-full border-2 cursor-pointer ${
                        customPreset === c.hex
                          ? 'border-white dark:border-slate-900 ring-2 ring-sky-500 scale-110'
                          : 'border-transparent'
                      }`}
                    />
                  ))}
                </div>
              )}
              {customColorMode === 'custom' && (
                <div className="flex items-center gap-2">
                  <input
                    type="color"
                    value={customHex}
                    onChange={(e) => setCustomHex(e.target.value)}
                    aria-label={t('اختر لوناً مخصصاً', 'Pick custom color')}
                    className="w-10 h-8 rounded cursor-pointer border border-slate-300 dark:border-slate-700 bg-transparent"
                  />
                  <span className="font-mono text-xs text-slate-600 dark:text-slate-300">{customHex}</span>
                </div>
              )}
            </div>

            <button
              type="button"
              data-testid="save-custom-character-btn"
              onClick={handleCreateCustom}
              className="w-full rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white font-bold px-3 py-2 text-[11px] cursor-pointer"
            >
              {t('حفظ الشخصية', 'Save character')}
            </button>
          </div>
        )}

        <div className="grid grid-cols-2 gap-2">
          {BUILT_IN_CHARACTERS.map((char) => {
            const active = prefs.selectedCharacterId === char.id;
            const shown = prefs.shapeOverrides[char.id] || char.baseShape;
            return (
              <button
                key={char.id}
                type="button"
                data-testid={`select-character-${char.id}`}
                aria-pressed={active}
                onClick={() => {
                  updatePrefs((prev) => ({ ...prev, selectedCharacterId: char.id }));
                  chime('switch');
                }}
                className={`rounded-xl p-2 border text-start transition-all cursor-pointer flex items-center gap-2 ${
                  active
                    ? 'border-sky-500 bg-sky-50/70 dark:bg-sky-950/40 shadow-xs'
                    : 'glass-subtle border-slate-200/70 dark:border-white/10 hover:opacity-90'
                }`}
              >
                <FlameCharacter
                  state="idle"
                  archetype={shown}
                  size={34}
                  accentColor={prefs.colorMode === 'theme' ? char.defaultColor : effectiveColor}
                  isDark={isDark}
                  lite
                  language={language}
                  testId={`character-card-avatar-${char.id}`}
                />
                <div className="min-w-0 flex-1">
                  <p className="text-xs font-bold text-slate-900 dark:text-slate-100 truncate">
                    {isEn ? char.nameEn : char.nameAr}
                  </p>
                  <p className="text-[10px] text-slate-500 dark:text-slate-400 line-clamp-2 leading-tight">
                    {isEn ? char.taglineEn : char.taglineAr}
                  </p>
                </div>
              </button>
            );
          })}

          {prefs.customCharacters.map((custom) => {
            const active = prefs.selectedCharacterId === custom.id;
            const shown = prefs.shapeOverrides[custom.id] || custom.baseShape;
            return (
              <div
                key={custom.id}
                className={`rounded-xl p-2 border flex items-center gap-1.5 ${
                  active
                    ? 'border-sky-500 bg-sky-50/70 dark:bg-sky-950/40'
                    : 'glass-subtle border-slate-200/70 dark:border-white/10'
                }`}
              >
                <button
                  type="button"
                  data-testid={`select-character-${custom.id}`}
                  aria-pressed={active}
                  onClick={() => {
                    updatePrefs((prev) => ({ ...prev, selectedCharacterId: custom.id }));
                    chime('switch');
                  }}
                  className="flex items-center gap-2 min-w-0 flex-1 text-start cursor-pointer"
                >
                  <FlameCharacter
                    state="idle"
                    archetype={shown}
                    size={32}
                    accentColor={custom.color}
                    isDark={isDark}
                    lite
                    language={language}
                    testId={`character-card-avatar-${custom.id}`}
                  />
                  <span className="text-xs font-bold text-slate-900 dark:text-slate-100 truncate">
                    {isEn ? custom.nameEn : custom.nameAr}
                  </span>
                </button>
                <button
                  type="button"
                  data-testid={`remove-character-${custom.id}`}
                  onClick={() => removeCustomCharacter(prefs, custom.id)}
                  aria-label={t('حذف الشخصية', 'Remove custom character')}
                  className="p-1 rounded-lg text-rose-500 hover:bg-rose-500/10 cursor-pointer shrink-0"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                </button>
              </div>
            );
          })}
        </div>
      </div>

      {/* Avatar shape of the selected character */}
      <div className="space-y-2">
        <h4 className="text-xs font-bold text-slate-800 dark:text-slate-100">
          {t('شكل الأفاتار للشخصية المختارة', 'Avatar shape for the selected character')}
        </h4>
        <div className="grid grid-cols-5 gap-1.5">
          {COMPANION_SHAPE_IDS.map((shape) => {
            const active = activeDef.baseShape === shape;
            return (
              <button
                key={shape}
                type="button"
                data-testid={`avatar-shape-${shape}`}
                aria-pressed={active}
                onClick={() => {
                  setCharacterShape(prefs, prefs.selectedCharacterId, shape);
                  chime('switch');
                }}
                className={`rounded-xl p-1 border flex flex-col items-center gap-0.5 cursor-pointer ${
                  active
                    ? 'border-sky-500 bg-sky-50/70 dark:bg-sky-950/40'
                    : 'glass-subtle border-slate-200/70 dark:border-white/10'
                }`}
              >
                <FlameCharacter
                  state="idle"
                  archetype={shape}
                  size={34}
                  accentColor={effectiveColor}
                  isDark={isDark}
                  lite
                  language={language}
                  testId={`avatar-shape-preview-${shape}`}
                />
                <span className="text-[9px] font-bold text-slate-600 dark:text-slate-300 truncate max-w-full">
                  {t(SHAPE_LABELS[shape].ar, SHAPE_LABELS[shape].en)}
                </span>
              </button>
            );
          })}
        </div>
      </div>

      {/* Names */}
      <div className="space-y-2">
        <h4 className="text-xs font-bold text-slate-800 dark:text-slate-100">
          {t('الأسماء والنداء الشخصي', 'Names & Personal Greeting')}
        </h4>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
          <div>
            <label className="block text-[10px] font-semibold text-slate-500 dark:text-slate-400 mb-1">
              {t('اسم الشخصية', 'Character Name')}
            </label>
            <input
              type="text"
              value={prefs.companionName}
              onChange={(e) =>
                updatePrefs((prev) => ({ ...prev, companionName: e.target.value.slice(0, 26) }))
              }
              maxLength={26}
              data-testid="companion-name-custom-input"
              placeholder={isEn ? activeDef.nameEn : activeDef.nameAr}
              className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-2.5 py-1.5 text-xs text-slate-900 dark:text-slate-100"
            />
          </div>
          <div>
            <label className="block text-[10px] font-semibold text-slate-500 dark:text-slate-400 mb-1">
              {t('اسمك عنده (اختياري)', 'Your Name to Companion')}
            </label>
            <input
              type="text"
              value={prefs.userNickname}
              onChange={(e) =>
                updatePrefs((prev) => ({ ...prev, userNickname: e.target.value.slice(0, 24) }))
              }
              maxLength={24}
              data-testid="companion-user-nickname-input"
              placeholder={t('اتركه فارغاً لعدم ذكر اسم', 'Leave empty to omit')}
              className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-2.5 py-1.5 text-xs text-slate-900 dark:text-slate-100"
            />
          </div>
        </div>
      </div>

      {/* Interaction ways */}
      <div className="space-y-1.5">
        <h4 className="text-xs font-bold text-slate-800 dark:text-slate-100">
          {t('الطُرُق (أسلوب التفاعل)', 'Interaction Ways')}
        </h4>
        {INTERACTION_WAYS.map((way) => {
          const active = prefs.interactionWay === way.id;
          return (
            <button
              key={way.id}
              type="button"
              data-testid={`interaction-way-${way.id}`}
              aria-pressed={active}
              onClick={() =>
                updatePrefs((prev) => ({
                  ...prev,
                  interactionWay: way.id,
                  autonomousMove: way.id === 'quiet_edge' ? false : prev.autonomousMove,
                }))
              }
              className={`w-full rounded-xl p-2 border text-start transition-colors cursor-pointer ${
                active
                  ? 'border-sky-500 bg-sky-50/70 dark:bg-sky-950/40'
                  : 'glass-subtle border-slate-200/70 dark:border-white/10 hover:opacity-90'
              }`}
            >
              <p className="text-xs font-bold text-slate-900 dark:text-slate-100">
                {isEn ? way.titleEn : way.titleAr}
              </p>
              <p className="text-[10px] text-slate-500 dark:text-slate-400 leading-snug">
                {isEn ? way.descEn : way.descAr}
              </p>
            </button>
          );
        })}
      </div>

      {/* Colour style */}
      <div className="space-y-2">
        <h4 className="text-xs font-bold text-slate-800 dark:text-slate-100">
          {t('لون الشخصية', 'Color Style')}
        </h4>
        <div className="grid grid-cols-3 gap-1.5">
          {(
            [
              { id: 'theme' as CompanionColorMode, ar: 'يتبع الثيم', en: 'Follow Theme' },
              { id: 'preset' as CompanionColorMode, ar: 'لون ثابت', en: 'Preset Color' },
              { id: 'custom' as CompanionColorMode, ar: 'لون مخصص', en: 'Custom Color' },
            ] as const
          ).map((m) => (
            <button
              key={m.id}
              type="button"
              data-testid={`color-mode-${m.id}`}
              aria-pressed={prefs.colorMode === m.id}
              onClick={() => updatePrefs((prev) => ({ ...prev, colorMode: m.id }))}
              className={`py-1.5 px-2 rounded-xl text-[10px] font-bold cursor-pointer ${
                prefs.colorMode === m.id ? 'text-white' : 'glass-subtle text-slate-700 dark:text-slate-300'
              }`}
              style={prefs.colorMode === m.id ? { backgroundColor: effectiveColor } : undefined}
            >
              {t(m.ar, m.en)}
            </button>
          ))}
        </div>
        {prefs.colorMode === 'preset' && (
          <div className="flex flex-wrap gap-2 pt-1">
            {COMPANION_PRESET_COLORS.map((c) => (
              <button
                key={c.id}
                type="button"
                data-testid={`preset-color-${c.id}`}
                onClick={() => updatePrefs((prev) => ({ ...prev, presetColor: c.hex }))}
                title={t(c.labelAr, c.labelEn)}
                aria-label={t(c.labelAr, c.labelEn)}
                style={{ backgroundColor: c.hex }}
                className={`w-7 h-7 rounded-full border-2 cursor-pointer transition-transform ${
                  prefs.presetColor.toLowerCase() === c.hex
                    ? 'border-white dark:border-slate-900 scale-110 ring-2 ring-sky-500'
                    : 'border-transparent'
                }`}
              />
            ))}
          </div>
        )}
        {prefs.colorMode === 'custom' && (
          <div className="flex items-center gap-2 pt-1">
            <input
              type="color"
              value={prefs.customColor}
              onChange={(e) => updatePrefs((prev) => ({ ...prev, customColor: e.target.value }))}
              aria-label={t('اختر لوناً مخصصاً', 'Pick custom color')}
              className="w-10 h-8 rounded cursor-pointer border border-slate-300 dark:border-slate-700 bg-transparent"
            />
            <input
              type="text"
              value={prefs.customColor}
              onChange={(e) => updatePrefs((prev) => ({ ...prev, customColor: e.target.value }))}
              maxLength={7}
              data-testid="companion-custom-color-input"
              className="flex-1 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-2.5 py-1.5 font-mono text-xs text-slate-900 dark:text-slate-100"
            />
          </div>
        )}
      </div>

      {/* Mood preview: every mood works for every shape */}
      <div className="space-y-2">
        <h4 className="text-xs font-bold text-slate-800 dark:text-slate-100">
          {t('معاينة الحالات المزاجية', 'Mood preview')}
        </h4>
        <div className="flex flex-wrap gap-1.5">
          {COMPANION_MOODS.map((mood) => (
            <button
              key={mood}
              type="button"
              data-testid={`settings-mood-${mood}`}
              aria-pressed={previewMood === mood}
              onClick={() => setPreviewMood(mood)}
              className={`px-2.5 py-1 rounded-xl text-[10px] font-bold cursor-pointer ${
                previewMood === mood ? 'text-white' : 'glass-subtle text-slate-700 dark:text-slate-300'
              }`}
              style={previewMood === mood ? { backgroundColor: effectiveColor } : undefined}
            >
              {t(MOOD_LABELS[mood].ar, MOOD_LABELS[mood].en)}
            </button>
          ))}
        </div>
      </div>

      {/* Behaviour toggles */}
      <div className="grid grid-cols-2 gap-2">
        {(
          [
            { key: 'speaks' as const, ar: 'يتكلم', en: 'Speaks', val: prefs.speaks },
            { key: 'autonomousMove' as const, ar: 'يتحرك وحده', en: 'Auto-Move', val: prefs.autonomousMove },
            { key: 'soundEnabled' as const, ar: 'أصوات لطيفة', en: 'Gentle Sound', val: prefs.soundEnabled },
            { key: 'typingSound' as const, ar: 'صوت الكتابة', en: 'Typing Sound', val: prefs.typingSound },
            { key: 'showNameTag' as const, ar: 'اسم أسفل الرفيق', en: 'Show Name Tag', val: prefs.showNameTag },
          ] as const
        ).map((toggle) => (
          <button
            key={toggle.key}
            type="button"
            data-testid={`toggle-${toggle.key}`}
            aria-pressed={toggle.val}
            onClick={() => updatePrefs((prev) => ({ ...prev, [toggle.key]: !prev[toggle.key] }))}
            className={`rounded-xl px-2.5 py-2 border text-[11px] font-bold flex items-center justify-between cursor-pointer ${
              toggle.val
                ? 'border-emerald-500/60 bg-emerald-500/12 text-emerald-700 dark:text-emerald-300'
                : 'glass-subtle text-slate-600 dark:text-slate-400'
            }`}
          >
            <span className="truncate">{t(toggle.ar, toggle.en)}</span>
            <span>{toggle.val ? '✓' : '—'}</span>
          </button>
        ))}
      </div>

      <button
        type="button"
        data-testid="reset-companion-defaults-btn"
        onClick={handleReset}
        className="w-full min-h-[40px] rounded-xl border border-rose-300 dark:border-rose-800/70 bg-rose-50/70 dark:bg-rose-950/35 text-rose-700 dark:text-rose-300 font-bold text-xs flex items-center justify-center gap-1.5 hover:opacity-90 cursor-pointer"
      >
        <RotateCcw className="w-3.5 h-3.5" />
        <span>{t('إعادة الإعدادات الافتراضية', 'Reset Default Settings')}</span>
      </button>
    </section>
  );
};
