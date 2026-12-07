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

// Minimal in-memory localStorage so persistence (reload) behaviour is exercised in plain Node.
if (typeof (globalThis as { localStorage?: unknown }).localStorage === 'undefined') {
  const store = new Map<string, string>();
  (globalThis as { localStorage?: unknown }).localStorage = {
    getItem: (k: string) => (store.has(k) ? store.get(k)! : null),
    setItem: (k: string, v: string) => void store.set(k, String(v)),
    removeItem: (k: string) => void store.delete(k),
    clear: () => store.clear(),
  };
}

test('built-in Companion World offers five distinct characters with bilingual metadata', () => {
  const ids = BUILT_IN_CHARACTERS.map((c) => c.id);
  assert.deepEqual(ids, ['wameed', 'rased', 'sharara', 'sukoon', 'midani', 'penguin', 'bear', 'fox', 'owl', 'cat', 'rabbit', 'dragon']);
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

import {
  COMPANION_MINI_GAME_IDS,
  COMPANION_MOODS,
  COMPANION_POSITION_STORAGE_KEY,
  COMPANION_PREFS_STORAGE_KEY,
  COMPANION_SHAPE_IDS,
  resolveActiveShape,
  setCharacterShape,
  setCompanionVisibility,
  showAndRestoreCompanion,
} from './companionConfig';

test('Anti-Hidden: companion is visible by default and only an explicit false hides it', () => {
  assert.equal(DEFAULT_COMPANION_PREFERENCES.isVisible, true);
  assert.equal(mergeWithDefaultPreferences(null).isVisible, true);
  assert.equal(mergeWithDefaultPreferences({}).isVisible, true);
  assert.equal(mergeWithDefaultPreferences({ isVisible: 'nope' }).isVisible, true);
  assert.equal(mergeWithDefaultPreferences({ isVisible: 0 }).isVisible, true);
  assert.equal(mergeWithDefaultPreferences({ isVisible: false }).isVisible, false);
});

test('show & restore brings the companion back and clears the saved position', () => {
  resetCompanionPreferences();
  localStorage.setItem(COMPANION_POSITION_STORAGE_KEY, JSON.stringify({ x: 99999, y: -5 }));
  const hidden = setCompanionVisibility(loadCompanionPreferences(), false);
  assert.equal(hidden.isVisible, false);
  assert.equal(loadCompanionPreferences().isVisible, false);

  const restored = showAndRestoreCompanion(loadCompanionPreferences());
  assert.equal(restored.isVisible, true);
  assert.equal(loadCompanionPreferences().isVisible, true);
  assert.equal(localStorage.getItem(COMPANION_POSITION_STORAGE_KEY), null);
});

test('every avatar shape is a built-in character and shares the same mood + game capability set', () => {
  assert.deepEqual(
    [...COMPANION_SHAPE_IDS].sort(),
    BUILT_IN_CHARACTERS.map((c) => c.baseShape).sort()
  );
  assert.equal(new Set(COMPANION_SHAPE_IDS).size, 12);
  // Capabilities are defined once for all shapes, never per shape.
  for (const mood of ['idle', 'greeting', 'success', 'playing', 'dancing', 'hiding', 'bored', 'sleeping']) {
    assert.ok((COMPANION_MOODS as readonly string[]).includes(mood), `mood ${mood}`);
  }
  assert.deepEqual([...COMPANION_MINI_GAME_IDS], ['rps', 'which_hand', 'catch_sparks', 'peekaboo', 'dance']);
});

test('avatar shape can be changed per character without touching other characters', () => {
  const base = resetCompanionPreferences();
  assert.equal(resolveActiveShape(base), 'wameed');

  const changed = setCharacterShape(base, 'wameed', 'midani');
  assert.equal(resolveActiveShape(changed), 'midani');
  assert.equal(resolveActiveCharacterDefinition(changed).nameAr, 'وميض');

  const other = setCharacterShape(changed, 'rased', 'sukoon');
  assert.equal(other.shapeOverrides.wameed, 'midani');
  assert.equal(other.shapeOverrides.rased, 'sukoon');

  // Picking the character's own default shape clears the override
  const cleared = setCharacterShape(other, 'wameed', 'wameed');
  assert.equal(cleared.shapeOverrides.wameed, undefined);

  // Invalid shapes / unknown characters are ignored and survive a reload
  assert.equal(setCharacterShape(cleared, 'wameed', 'bogus' as never), cleared);
  assert.equal(setCharacterShape(cleared, 'ghost', 'midani'), cleared);
  const reloaded = mergeWithDefaultPreferences(JSON.parse(localStorage.getItem(COMPANION_PREFS_STORAGE_KEY) || '{}'));
  assert.equal(reloaded.shapeOverrides.rased, 'sukoon');
});

test('custom characters accept every shape (incl. the compact buddy) and an empty nickname stays empty', () => {
  const base = resetCompanionPreferences();
  for (const shape of COMPANION_SHAPE_IDS) {
    const next = addCustomCharacter(base, { name: `شخصية ${shape}`, baseShape: shape, color: '#10b981' });
    assert.equal(resolveActiveShape(next), shape);
    assert.equal(next.userNickname, '');
  }
  const bogus = mergeWithDefaultPreferences({
    customCharacters: [{ id: 'c1', nameAr: 'س', nameEn: 'S', baseShape: 'nope', color: '#fff' }],
  });
  assert.equal(bogus.customCharacters[0].baseShape, 'wameed');
});
