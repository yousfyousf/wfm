import test from 'node:test';
import assert from 'node:assert/strict';
import {
  createMemoryDeck,
  evaluateGuess,
  randomFood,
  stepSnake,
  MEMORY_SYMBOLS,
} from './CommunityGames';

test('memory deck has each symbol exactly twice', () => {
  const deck = createMemoryDeck(() => 0.42);
  assert.equal(deck.length, MEMORY_SYMBOLS.length * 2);
  for (const symbol of MEMORY_SYMBOLS) {
    assert.equal(deck.filter((s) => s === symbol).length, 2);
  }
});

test('snake steps, eats, and dies on walls/self', () => {
  const snake = [{ x: 8, y: 8 }];
  const moved = stepSnake({ snake, direction: { x: 1, y: 0 }, food: { x: 12, y: 8 } });
  assert.equal(moved.dead, false);
  assert.deepEqual(moved.snake, [{ x: 9, y: 8 }]);

  const ate = stepSnake({ snake, direction: { x: 1, y: 0 }, food: { x: 9, y: 8 } });
  assert.equal(ate.ate, true);
  assert.equal(ate.snake.length, 2);

  const wall = stepSnake({ snake: [{ x: 15, y: 8 }], direction: { x: 1, y: 0 }, food: { x: 0, y: 0 } });
  assert.equal(wall.dead, true);

  const self = stepSnake({
    snake: [
      { x: 5, y: 5 },
      { x: 6, y: 5 },
      { x: 6, y: 6 },
      { x: 5, y: 6 },
    ],
    direction: { x: 1, y: 0 },
    food: { x: 0, y: 0 },
  });
  assert.equal(self.dead, true);
});

test('randomFood avoids the snake body', () => {
  const food = randomFood([{ x: 0, y: 0 }], () => 0);
  assert.notDeepEqual(food, { x: 0, y: 0 });
});

test('evaluateGuess gives direction hints', () => {
  assert.equal(evaluateGuess(50, 50), 'correct');
  assert.equal(evaluateGuess(40, 50), 'higher');
  assert.equal(evaluateGuess(60, 50), 'lower');
});

test('games menu lists all five games clearly (memory, snake, guess number, guess word, sudoku)', async () => {
  const React = (await import('react')).default;
  const { renderToString } = await import('react-dom/server');
  const { CommunityGamesPanel, COMMUNITY_GAMES_MENU } = await import('./CommunityGames');
  assert.deepEqual(
    COMMUNITY_GAMES_MENU.map((g) => g.id),
    ['memory', 'snake', 'guess-number', 'guess-word', 'sudoku']
  );
  const html = renderToString(
    React.createElement(CommunityGamesPanel, { isEn: false, onOpenSudoku: () => {} })
  );
  assert.ok(html.includes('data-testid="community-games-menu"'));
  for (const id of ['memory', 'snake', 'guess-number', 'guess-word', 'sudoku']) {
    assert.ok(html.includes(`data-testid="community-game-tab-${id}"`), id);
  }
  for (const label of ['ذاكرة البطاقات', 'الثعبان', 'تخمين رقم', 'تخمين كلمات', 'سودوكو']) {
    assert.ok(html.includes(label), label);
  }
  // Default open game (memory) renders its board.
  assert.ok(html.includes('data-testid="community-game-memory"'));
});
