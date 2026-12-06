import test from 'node:test';
import assert from 'node:assert/strict';
import {
  BUILT_IN_CHARACTERS,
  DEFAULT_COMPANION_PREFERENCES,
  addCustomCharacter,
  markDailyCompanionTaskDone,
  mergeWithDefaultPreferences,
  normalizeHexColor,
  removeCustomCharacter,
  resetCompanionPreferences,
  resolveActiveCharacterDefinition,
  resolveActiveCompanionName,
  resolveEffectiveCompanionColor,
  saveCompanionPreferences,
  loadCompanionPreferences,
} from './companionConfig';

test('built-in Companion World offers four distinct characters with bilingual metadata', () => {
  const ids = BUILT_IN_CHARACTERS.map((c) => c.id);
  assert.deepEqual(ids, ['wameed', 'rased', 'sharara', 'sukoon']);
  for (const c of BUILT_IN_CHARACTERS) {
    assert.ok(c.nameAr.length > 0 && c.nameEn.length > 0);
  }
});

test('custom characters can be created, selected, resolved, and cleanly removed', () => {
  const base = resetCompanionPreferences();
  const afterAdd = addCustomCharacter(base, {
    name: 'نجم الميدان',
    baseShape: 'sharara',
    color: '#EC4899',
  });

  assert.equal(afterAdd.customCharacters.length, 1);
  assert.ok(afterAdd.selectedCharacterId.startsWith('custom_'));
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
  assert.equal(restored.selectedCharacterId, 'wameed');
  assert.equal(restored.userNickname, '');
  assert.equal(restored.soundEnabled, false);
  assert.equal(restored.interactionWay, 'friendly_fun');
});
