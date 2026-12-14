import test from 'node:test';
import assert from 'node:assert/strict';
import {
  getInitialSudokuStats,
  parseStoredSudokuStats,
  updateStatsOnCompletion,
  formatSudokuTime,
  isSudokuCompleteAndValid,
  LEVEL_TIME_LIMITS,
  DIFFICULTY_LABELS,
  SUDOKU_PRESETS,
  type SudokuAllStats,
} from './sudokuLogic';

test('Sudoku difficulties are properly configured with distinct timer presets', () => {
  const levels = ['easy', 'medium', 'hard', 'expert'] as const;
  for (const lvl of levels) {
    assert.ok(DIFFICULTY_LABELS[lvl], `Difficulty ${lvl} should have labels`);
    assert.ok(LEVEL_TIME_LIMITS[lvl] > 0, `Difficulty ${lvl} should have positive time limit`);
    assert.ok(SUDOKU_PRESETS[lvl].puzzle.length === 9, `${lvl} puzzle should be 9x9`);
    assert.ok(SUDOKU_PRESETS[lvl].solution.length === 9, `${lvl} solution should be 9x9`);
  }
  // Expert limit > Hard limit > Medium limit > Easy limit
  assert.ok(LEVEL_TIME_LIMITS.expert > LEVEL_TIME_LIMITS.hard);
  assert.ok(LEVEL_TIME_LIMITS.hard > LEVEL_TIME_LIMITS.medium);
  assert.ok(LEVEL_TIME_LIMITS.medium > LEVEL_TIME_LIMITS.easy);
});

test('Sudoku stats parse initial state correctly when empty or invalid', () => {
  const initial = getInitialSudokuStats();
  assert.equal(initial.easy.bestTimeSeconds, null);
  assert.equal(initial.easy.leastErrors, null);
  assert.equal(initial.easy.gamesCompleted, 0);

  const parsedNull = parseStoredSudokuStats(null);
  assert.deepEqual(parsedNull, initial);

  const parsedInvalid = parseStoredSudokuStats('invalid json');
  assert.deepEqual(parsedInvalid, initial);
});

test('Sudoku stats save and load best time and least errors for each difficulty in localStorage format', () => {
  const customStats: SudokuAllStats = {
    easy: { bestTimeSeconds: 52, leastErrors: 0, gamesCompleted: 3 },
    medium: { bestTimeSeconds: 120, leastErrors: 1, gamesCompleted: 1 },
    hard: { bestTimeSeconds: null, leastErrors: null, gamesCompleted: 0 },
    expert: { bestTimeSeconds: 450, leastErrors: 3, gamesCompleted: 2 },
  };

  const serialized = JSON.stringify(customStats);
  const reloaded = parseStoredSudokuStats(serialized);

  assert.equal(reloaded.easy.bestTimeSeconds, 52);
  assert.equal(reloaded.easy.leastErrors, 0);
  assert.equal(reloaded.easy.gamesCompleted, 3);

  assert.equal(reloaded.medium.bestTimeSeconds, 120);
  assert.equal(reloaded.medium.leastErrors, 1);
  assert.equal(reloaded.medium.gamesCompleted, 1);

  assert.equal(reloaded.hard.bestTimeSeconds, null);
  assert.equal(reloaded.hard.leastErrors, null);
  assert.equal(reloaded.hard.gamesCompleted, 0);

  assert.equal(reloaded.expert.bestTimeSeconds, 450);
  assert.equal(reloaded.expert.leastErrors, 3);
  assert.equal(reloaded.expert.gamesCompleted, 2);
});

test('updateStatsOnCompletion improves best time and least errors strictly', () => {
  const initial = getInitialSudokuStats();

  // First game on medium: 180s, 2 errors
  const step1 = updateStatsOnCompletion(initial, 'medium', 180, 2);
  assert.equal(step1.medium.bestTimeSeconds, 180);
  assert.equal(step1.medium.leastErrors, 2);
  assert.equal(step1.medium.gamesCompleted, 1);

  // Second game on medium: 150s (better time), 3 errors (worse errors)
  const step2 = updateStatsOnCompletion(step1, 'medium', 150, 3);
  assert.equal(step2.medium.bestTimeSeconds, 150, 'Best time should improve to 150');
  assert.equal(step2.medium.leastErrors, 2, 'Least errors should remain 2');
  assert.equal(step2.medium.gamesCompleted, 2);

  // Third game on medium: 210s (worse time), 1 error (better errors)
  const step3 = updateStatsOnCompletion(step2, 'medium', 210, 1);
  assert.equal(step3.medium.bestTimeSeconds, 150, 'Best time should remain 150');
  assert.equal(step3.medium.leastErrors, 1, 'Least errors should improve to 1');
  assert.equal(step3.medium.gamesCompleted, 3);
});

test('formatSudokuTime formats seconds into mm:ss correctly', () => {
  assert.equal(formatSudokuTime(0), '00:00');
  assert.equal(formatSudokuTime(45), '00:45');
  assert.equal(formatSudokuTime(65), '01:05');
  assert.equal(formatSudokuTime(600), '10:00');
  assert.equal(formatSudokuTime(1530), '25:30');
});

test('isSudokuCompleteAndValid detects solved and unsolved states', () => {
  const easy = SUDOKU_PRESETS.easy;
  assert.equal(isSudokuCompleteAndValid(easy.puzzle, easy.solution), false);
  assert.equal(isSudokuCompleteAndValid(easy.solution, easy.solution), true);

  // Wrong cell
  const tampered = easy.solution.map((r) => [...r]);
  tampered[0][0] = 9; // Should be 5
  assert.equal(isSudokuCompleteAndValid(tampered, easy.solution), false);
});
