import test from 'node:test';
import assert from 'node:assert/strict';
import {
  AVATAR_PRESETS,
  AVATAR_SHAPES,
  BUILT_IN_CHARACTERS,
  DEFAULT_COMPANION_PREFERENCES,
  addCustomCharacter,
  applyAvatarPreset,
  markDailyCompanionTaskDone,
  mergeWithDefaultPreferences,
  normalizeHexColor,
  removeCustomCharacter,
  requestRestoreCompanionDefaultPosition,
  resetCompanionPreferences,
  resolveActiveCharacterDefinition,
  resolveActiveCompanionName,
  resolveEffectiveCompanionColor,
  saveCompanionPreferences,
  selectCompanionCharacter,
  setCompanionAvatarShape,
  loadCompanionPreferences,
} from './companionConfig';

test('built-in Companion World offers five pure flame characters/shapes with zero animal shapes and legacy fallback', () => {
  const ids = BUILT_IN_CHARACTERS.map((c) => c.id);
  assert.deepEqual(ids, ['wameed', 'rased', 'sharara', 'sukoon', 'maidani']);
  assert.equal(AVATAR_SHAPES.length, 5);
  for (const c of BUILT_IN_CHARACTERS) {
    assert.ok(c.nameAr.length > 0 && c.nameEn.length > 0);
  }
  for (const s of AVATAR_SHAPES) {
    assert.ok(s.labelAr.length > 0 && s.labelEn.length > 0);
  }
  const legacyAnimalMigrated = mergeWithDefaultPreferences({
    selectedCharacterId: 'penguin',
    avatarShape: 'bear' as never,
  });
  assert.equal(legacyAnimalMigrated.selectedCharacterId, 'wameed');
  assert.equal(legacyAnimalMigrated.avatarShape, 'wameed');
});

test('Default startup state keeps companion hidden (isVisible: false) and restore restores visibility', () => {
  const fresh = mergeWithDefaultPreferences(null);
  assert.equal(fresh.isVisible, false);
  assert.equal(fresh.avatarShape, 'wameed');

  const hidden = saveCompanionPreferences({
    ...fresh,
    isVisible: false,
  });
  assert.equal(hidden.isVisible, false);

  const restored = requestRestoreCompanionDefaultPosition();
  assert.equal(restored.isVisible, true);
  assert.equal(loadCompanionPreferences().isVisible, true);
});

test('user can swap avatar shape independently for any selected character', () => {
  let prefs = resetCompanionPreferences();
  prefs = selectCompanionCharacter(prefs, 'rased');
  assert.equal(resolveActiveCharacterDefinition(prefs).baseShape, 'rased');

  prefs = setCompanionAvatarShape(prefs, 'sukoon');
  assert.equal(prefs.selectedCharacterId, 'rased');
  assert.equal(prefs.avatarShape, 'sukoon');
  assert.equal(resolveActiveCharacterDefinition(prefs).baseShape, 'sukoon');
});

test('custom characters support shape, optional nickname, color mode, selection, and clean removal', () => {
  const base = resetCompanionPreferences();
  const afterAdd = addCustomCharacter(base, {
    name: 'نجم الميدان',
    baseShape: 'sharara',
    colorMode: 'custom',
    color: '#EC4899',
    userNickname: 'يوسف',
  });

  assert.equal(afterAdd.customCharacters.length, 1);
  assert.ok(afterAdd.selectedCharacterId.startsWith('custom_'));
  assert.equal(afterAdd.userNickname, 'يوسف');
  assert.equal(resolveActiveCompanionName(afterAdd, 'ar'), 'نجم الميدان');
  assert.equal(resolveEffectiveCompanionColor(afterAdd, '#0ea5e9'), '#ec4899');

  const activeDef = resolveActiveCharacterDefinition(afterAdd);
  assert.equal(activeDef.baseShape, 'sharara');
  assert.equal(activeDef.isCustom, true);

  const afterRemove = removeCustomCharacter(afterAdd, afterAdd.selectedCharacterId);
  assert.equal(afterRemove.customCharacters.length, 0);
  assert.equal(afterRemove.selectedCharacterId, 'wameed');
});

test('companion color modes follow theme, preset, or custom hex accurately', () => {
  const prefs = { ...DEFAULT_COMPANION_PREFERENCES };

  prefs.colorMode = 'theme';
  assert.equal(resolveEffectiveCompanionColor(prefs, '#10b981'), '#10b981');

  prefs.colorMode = 'preset';
  prefs.presetColor = '#8b5cf6';
  assert.equal(resolveEffectiveCompanionColor(prefs, '#10b981'), '#8b5cf6');

  prefs.colorMode = 'custom';
  prefs.customColor = '#abc';
  assert.equal(resolveEffectiveCompanionColor(prefs, '#10b981'), '#aabbcc');

  assert.equal(normalizeHexColor('bad_hex', '#0ea5e9'), '#0ea5e9');
});

test('daily tasks reset cleanly on new date and resetCompanionPreferences restores defaults', () => {
  const todayPrefs = markDailyCompanionTaskDone(DEFAULT_COMPANION_PREFERENCES, 'pet');
  assert.deepEqual(todayPrefs.dailyTasksDone, ['pet']);

  const nextDayMerged = mergeWithDefaultPreferences(
    { ...todayPrefs, dailyTasksDate: '2020-01-01' },
    '2026-12-06'
  );
  assert.deepEqual(nextDayMerged.dailyTasksDone, []);

  saveCompanionPreferences({
    ...DEFAULT_COMPANION_PREFERENCES,
    companionName: 'شهاب',
    userNickname: 'يوسف',
    soundEnabled: true,
    interactionWay: 'practical_ops',
  });
  assert.equal(loadCompanionPreferences().userNickname, 'يوسف');

  const restored = resetCompanionPreferences();
  assert.equal(restored.isVisible, false);
  assert.equal(restored.selectedCharacterId, 'wameed');
  assert.equal(restored.avatarShape, 'wameed');
  assert.equal(restored.userNickname, '');
  assert.equal(restored.soundEnabled, false);
  assert.equal(restored.typingSoundEnabled, true);
  assert.equal(restored.interactionWay, 'friendly_fun');
});

test('typingSoundEnabled persists safely and playTypingKeySound no-ops outside browser or when disabled', async () => {
  const { playTypingKeySound } = await import('./companionConfig');
  assert.doesNotThrow(() => playTypingKeySound(true));
  assert.doesNotThrow(() => playTypingKeySound(false));

  const saved = saveCompanionPreferences({
    ...DEFAULT_COMPANION_PREFERENCES,
    typingSoundEnabled: false,
  });
  assert.equal(saved.typingSoundEnabled, false);
  assert.equal(loadCompanionPreferences().typingSoundEnabled, false);
  assert.equal(resetCompanionPreferences().typingSoundEnabled, true);
});

test('AVATAR_PRESETS provides curated shapes with wameed-ethereal default and persists applyAvatarPreset', () => {
  assert.ok(AVATAR_PRESETS.length >= 6);
  assert.equal(AVATAR_PRESETS[0].id, 'wameed-ethereal');
  assert.equal(AVATAR_PRESETS[0].usesAttachedWameedSprite, true);
  assert.equal(DEFAULT_COMPANION_PREFERENCES.avatarPresetId, 'wameed-ethereal');

  const base = resetCompanionPreferences();
  const applied = applyAvatarPreset(base, 'rased-beacon');
  assert.equal(applied.avatarPresetId, 'rased-beacon');
  assert.equal(applied.selectedCharacterId, 'rased');
  assert.equal(applied.avatarShape, 'rased');
  assert.equal(applied.colorMode, 'preset');
  assert.equal(loadCompanionPreferences().avatarPresetId, 'rased-beacon');

  const restoredWameed = applyAvatarPreset(applied, 'wameed-ethereal');
  assert.equal(restoredWameed.avatarPresetId, 'wameed-ethereal');
  assert.equal(restoredWameed.selectedCharacterId, 'wameed');
  assert.equal(restoredWameed.avatarShape, 'wameed');
  resetCompanionPreferences();
});

