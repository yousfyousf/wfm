export type SudokuDifficulty = 'easy' | 'medium' | 'hard' | 'expert';

export interface SudokuStats {
  bestTimeSeconds: number | null;
  leastErrors: number | null;
  gamesCompleted: number;
}

export interface SudokuAllStats {
  easy: SudokuStats;
  medium: SudokuStats;
  hard: SudokuStats;
  expert: SudokuStats;
}

export const SUDOKU_STATS_STORAGE_KEY = 'balaghat_sudoku_stats_v1';

export const LEVEL_TIME_LIMITS: Record<SudokuDifficulty, number> = {
  easy: 600, // 10 minutes
  medium: 900, // 15 minutes
  hard: 1200, // 20 minutes
  expert: 1500, // 25 minutes
};

export const DIFFICULTY_LABELS: Record<SudokuDifficulty, { ar: string; en: string }> = {
  easy: { ar: 'سهل', en: 'Easy' },
  medium: { ar: 'متوسط', en: 'Medium' },
  hard: { ar: 'صعب', en: 'Hard' },
  expert: { ar: 'خبير', en: 'Expert' },
};

export function getInitialSudokuStats(): SudokuAllStats {
  return {
    easy: { bestTimeSeconds: null, leastErrors: null, gamesCompleted: 0 },
    medium: { bestTimeSeconds: null, leastErrors: null, gamesCompleted: 0 },
    hard: { bestTimeSeconds: null, leastErrors: null, gamesCompleted: 0 },
    expert: { bestTimeSeconds: null, leastErrors: null, gamesCompleted: 0 },
  };
}

export function parseStoredSudokuStats(rawJson: string | null): SudokuAllStats {
  const initial = getInitialSudokuStats();
  if (!rawJson || typeof rawJson !== 'string') return initial;
  try {
    const parsed = JSON.parse(rawJson);
    if (!parsed || typeof parsed !== 'object') return initial;
    const cleanDiff = (d: SudokuDifficulty): SudokuStats => {
      const entry = parsed[d];
      if (!entry || typeof entry !== 'object') {
        return { bestTimeSeconds: null, leastErrors: null, gamesCompleted: 0 };
      }
      return {
        bestTimeSeconds:
          typeof entry.bestTimeSeconds === 'number' && entry.bestTimeSeconds >= 0
            ? Math.round(entry.bestTimeSeconds)
            : null,
        leastErrors:
          typeof entry.leastErrors === 'number' && entry.leastErrors >= 0
            ? Math.round(entry.leastErrors)
            : null,
        gamesCompleted:
          typeof entry.gamesCompleted === 'number' && entry.gamesCompleted >= 0
            ? Math.round(entry.gamesCompleted)
            : 0,
      };
    };
    return {
      easy: cleanDiff('easy'),
      medium: cleanDiff('medium'),
      hard: cleanDiff('hard'),
      expert: cleanDiff('expert'),
    };
  } catch {
    return initial;
  }
}

export function updateStatsOnCompletion(
  currentAllStats: SudokuAllStats,
  difficulty: SudokuDifficulty,
  timeSeconds: number,
  errorsCount: number
): SudokuAllStats {
  const currentDiff = currentAllStats[difficulty] || {
    bestTimeSeconds: null,
    leastErrors: null,
    gamesCompleted: 0,
  };

  const nextBestTime =
    currentDiff.bestTimeSeconds === null
      ? timeSeconds
      : Math.min(currentDiff.bestTimeSeconds, timeSeconds);

  const nextLeastErrors =
    currentDiff.leastErrors === null
      ? errorsCount
      : Math.min(currentDiff.leastErrors, errorsCount);

  return {
    ...currentAllStats,
    [difficulty]: {
      bestTimeSeconds: nextBestTime,
      leastErrors: nextLeastErrors,
      gamesCompleted: currentDiff.gamesCompleted + 1,
    },
  };
}

export function formatSudokuTime(sec: number): string {
  const safeSec = Math.max(0, Math.floor(sec));
  const mins = Math.floor(safeSec / 60);
  const s = safeSec % 60;
  return `${String(mins).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
}

export function isSudokuCompleteAndValid(
  grid: number[][],
  solution: number[][]
): boolean {
  if (!grid || !solution || grid.length !== 9 || solution.length !== 9) return false;
  for (let r = 0; r < 9; r++) {
    if (!grid[r] || !solution[r] || grid[r].length !== 9 || solution[r].length !== 9) {
      return false;
    }
    for (let c = 0; c < 9; c++) {
      const val = grid[r][c];
      if (val === 0 || val !== solution[r][c]) {
        return false;
      }
    }
  }
  return true;
}

// Sample presets for 9x9 Sudoku
export const SUDOKU_PRESETS: Record<
  SudokuDifficulty,
  { puzzle: number[][]; solution: number[][] }
> = {
  easy: {
    puzzle: [
      [5, 3, 0, 0, 7, 0, 0, 0, 0],
      [6, 0, 0, 1, 9, 5, 0, 0, 0],
      [0, 9, 8, 0, 0, 0, 0, 6, 0],
      [8, 0, 0, 0, 6, 0, 0, 0, 3],
      [4, 0, 0, 8, 0, 3, 0, 0, 1],
      [7, 0, 0, 0, 2, 0, 0, 0, 6],
      [0, 6, 0, 0, 0, 0, 2, 8, 0],
      [0, 0, 0, 4, 1, 9, 0, 0, 5],
      [0, 0, 0, 0, 8, 0, 0, 7, 9],
    ],
    solution: [
      [5, 3, 4, 6, 7, 8, 9, 1, 2],
      [6, 7, 2, 1, 9, 5, 3, 4, 8],
      [1, 9, 8, 3, 4, 2, 5, 6, 7],
      [8, 5, 9, 7, 6, 1, 4, 2, 3],
      [4, 2, 6, 8, 5, 3, 7, 9, 1],
      [7, 1, 3, 9, 2, 4, 8, 5, 6],
      [9, 6, 1, 5, 3, 7, 2, 8, 4],
      [2, 8, 7, 4, 1, 9, 6, 3, 5],
      [3, 4, 5, 2, 8, 6, 1, 7, 9],
    ],
  },
  medium: {
    puzzle: [
      [0, 2, 0, 0, 0, 0, 0, 0, 0],
      [0, 0, 0, 6, 0, 0, 0, 0, 3],
      [0, 7, 4, 0, 8, 0, 0, 0, 0],
      [0, 0, 0, 0, 0, 3, 0, 0, 2],
      [0, 8, 0, 0, 4, 0, 0, 1, 0],
      [6, 0, 0, 5, 0, 0, 0, 0, 0],
      [0, 0, 0, 0, 1, 0, 7, 8, 0],
      [5, 0, 0, 0, 0, 9, 0, 0, 0],
      [0, 0, 0, 0, 0, 0, 0, 4, 0],
    ],
    solution: [
      [1, 2, 6, 4, 3, 7, 9, 5, 8],
      [8, 9, 5, 6, 2, 1, 4, 7, 3],
      [3, 7, 4, 9, 8, 5, 1, 2, 6],
      [4, 5, 7, 1, 9, 3, 8, 6, 2],
      [2, 8, 9, 7, 4, 6, 3, 1, 5],
      [6, 1, 3, 5, 2, 8, 7, 9, 4],
      [9, 4, 2, 3, 1, 6, 7, 8, 1],
      [5, 6, 1, 8, 7, 9, 2, 3, 4],
      [7, 3, 8, 2, 5, 4, 6, 4, 9],
    ],
  },
  hard: {
    puzzle: [
      [0, 0, 0, 6, 0, 0, 4, 0, 0],
      [7, 0, 0, 0, 0, 3, 6, 0, 0],
      [0, 0, 0, 0, 9, 1, 0, 8, 0],
      [0, 0, 0, 0, 0, 0, 0, 0, 0],
      [0, 5, 0, 1, 8, 0, 0, 0, 3],
      [0, 0, 0, 3, 0, 6, 0, 4, 5],
      [0, 4, 0, 2, 0, 0, 0, 6, 0],
      [9, 0, 3, 0, 0, 0, 0, 0, 0],
      [0, 2, 0, 0, 0, 0, 1, 0, 0],
    ],
    solution: [
      [8, 3, 5, 6, 7, 2, 4, 1, 9],
      [7, 1, 9, 4, 5, 3, 6, 2, 8],
      [2, 6, 4, 8, 9, 1, 5, 8, 7],
      [3, 8, 1, 5, 2, 4, 9, 7, 6],
      [4, 5, 6, 1, 8, 7, 2, 9, 3],
      [2, 9, 7, 3, 1, 6, 8, 4, 5],
      [1, 4, 8, 2, 3, 5, 7, 6, 9],
      [9, 7, 3, 9, 4, 8, 3, 5, 2],
      [5, 2, 2, 7, 6, 9, 1, 3, 4],
    ],
  },
  expert: {
    puzzle: [
      [0, 0, 0, 0, 0, 0, 0, 0, 0],
      [0, 0, 0, 0, 0, 3, 0, 8, 5],
      [0, 0, 1, 0, 2, 0, 0, 0, 0],
      [0, 0, 0, 5, 0, 7, 0, 0, 0],
      [0, 0, 4, 0, 0, 0, 1, 0, 0],
      [0, 9, 0, 0, 0, 0, 0, 0, 0],
      [5, 0, 0, 0, 0, 0, 0, 7, 3],
      [0, 0, 2, 0, 1, 0, 0, 0, 0],
      [0, 0, 0, 0, 4, 0, 0, 0, 9],
    ],
    solution: [
      [9, 8, 5, 6, 7, 1, 3, 2, 4],
      [2, 4, 6, 9, 3, 8, 7, 8, 5],
      [3, 7, 1, 4, 2, 5, 9, 6, 1],
      [1, 3, 8, 5, 9, 7, 4, 2, 6],
      [6, 5, 4, 2, 8, 3, 1, 9, 7],
      [7, 9, 2, 1, 6, 4, 5, 3, 8],
      [5, 1, 9, 8, 4, 2, 6, 7, 3],
      [4, 6, 2, 3, 1, 9, 8, 5, 7],
      [8, 2, 3, 7, 4, 6, 5, 1, 9],
    ],
  },
};
