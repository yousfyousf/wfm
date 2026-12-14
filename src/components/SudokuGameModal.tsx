import React, { useEffect, useState, useRef, useCallback } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import {
  Trophy,
  Clock,
  AlertTriangle,
  RotateCcw,
  CheckCircle2,
  X,
  Play,
  Pause,
  Grid,
  Award,
  Hourglass,
} from 'lucide-react';
import { useLanguage } from '../utils/i18n';
import {
  type SudokuDifficulty,
  type SudokuAllStats,
  SUDOKU_STATS_STORAGE_KEY,
  LEVEL_TIME_LIMITS,
  DIFFICULTY_LABELS,
  SUDOKU_PRESETS,
  getInitialSudokuStats,
  parseStoredSudokuStats,
  updateStatsOnCompletion,
  formatSudokuTime,
  isSudokuCompleteAndValid,
} from '../utils/sudokuLogic';

interface SudokuGameModalProps {
  isOpen: boolean;
  onClose: () => void;
}

export const SudokuGameModal: React.FC<SudokuGameModalProps> = ({ isOpen, onClose }) => {
  const { language, isRtl } = useLanguage();
  const isEn = language === 'en';

  const [difficulty, setDifficulty] = useState<SudokuDifficulty>('easy');
  const [timerMode, setTimerMode] = useState<'stopwatch' | 'countdown'>('stopwatch');
  const [grid, setGrid] = useState<number[][]>([]);
  const [initialGrid, setInitialGrid] = useState<number[][]>([]);
  const [solution, setSolution] = useState<number[][]>([]);
  const [selectedCell, setSelectedCell] = useState<[number, number] | null>(null);
  const [errorsCount, setErrorsCount] = useState<number>(0);
  const [secondsElapsed, setSecondsElapsed] = useState<number>(0);
  const [isPaused, setIsPaused] = useState<boolean>(false);
  const [isCompleted, setIsCompleted] = useState<boolean>(false);
  const [stats, setStats] = useState<SudokuAllStats>(() => {
    if (typeof window === 'undefined') return getInitialSudokuStats();
    return parseStoredSudokuStats(localStorage.getItem(SUDOKU_STATS_STORAGE_KEY));
  });

  const timerRef = useRef<number | null>(null);

  const initGame = useCallback((diff: SudokuDifficulty) => {
    const preset = SUDOKU_PRESETS[diff] || SUDOKU_PRESETS.easy;
    const deepClone = (arr: number[][]) => arr.map((row) => [...row]);
    setInitialGrid(deepClone(preset.puzzle));
    setGrid(deepClone(preset.puzzle));
    setSolution(deepClone(preset.solution));
    setSelectedCell(null);
    setErrorsCount(0);
    setSecondsElapsed(0);
    setIsPaused(false);
    setIsCompleted(false);
  }, []);

  useEffect(() => {
    if (isOpen) {
      if (typeof window !== 'undefined') {
        setStats(parseStoredSudokuStats(localStorage.getItem(SUDOKU_STATS_STORAGE_KEY)));
      }
      initGame(difficulty);
    }
  }, [isOpen, difficulty, initGame]);

  // Timer loop
  useEffect(() => {
    if (!isOpen || isCompleted || isPaused) {
      if (timerRef.current) window.clearInterval(timerRef.current);
      return;
    }
    timerRef.current = window.setInterval(() => {
      setSecondsElapsed((prev) => prev + 1);
    }, 1000);
    return () => {
      if (timerRef.current) window.clearInterval(timerRef.current);
    };
  }, [isOpen, isCompleted, isPaused]);

  const handleCellClick = (r: number, c: number) => {
    if (isPaused || initialGrid[r]?.[c] !== 0) return;
    setSelectedCell([r, c]);
  };

  const handleNumberInput = (num: number) => {
    if (!selectedCell || isCompleted || isPaused) return;
    const [r, c] = selectedCell;
    if (initialGrid[r][c] !== 0) return;

    const nextGrid = grid.map((row, ri) =>
      row.map((val, ci) => (ri === r && ci === c ? num : val))
    );
    setGrid(nextGrid);

    let nextErrors = errorsCount;
    if (num !== 0 && solution[r][c] !== num) {
      nextErrors += 1;
      setErrorsCount(nextErrors);
    }

    if (isSudokuCompleteAndValid(nextGrid, solution)) {
      setIsCompleted(true);
      if (timerRef.current) window.clearInterval(timerRef.current);

      const updated = updateStatsOnCompletion(
        stats,
        difficulty,
        secondsElapsed,
        nextErrors
      );
      setStats(updated);
      if (typeof window !== 'undefined') {
        try {
          localStorage.setItem(SUDOKU_STATS_STORAGE_KEY, JSON.stringify(updated));
        } catch {
          // ignore
        }
      }
    }
  };

  if (!isOpen) return null;

  const currentDiffStats = stats[difficulty] || {
    bestTimeSeconds: null,
    leastErrors: null,
    gamesCompleted: 0,
  };

  const timeLimit = LEVEL_TIME_LIMITS[difficulty];
  const remainingCountdown = Math.max(0, timeLimit - secondsElapsed);
  const displayTimerText =
    timerMode === 'countdown'
      ? formatSudokuTime(remainingCountdown)
      : formatSudokuTime(secondsElapsed);

  return (
    <AnimatePresence>
      <motion.div
        key="sudoku-modal-overlay"
        initial={{ opacity: 0 }}
        animate={{ opacity: 1 }}
        exit={{ opacity: 0 }}
        dir={isRtl ? 'rtl' : 'ltr'}
        role="dialog"
        aria-modal="true"
        aria-labelledby="sudoku-modal-title"
        data-testid="sudoku-game-modal"
        className="fixed inset-0 z-[80] flex items-center justify-center bg-slate-950/65 backdrop-blur-xs p-3 sm:p-4 overflow-y-auto"
      >
        <motion.div
          initial={{ opacity: 0, scale: 0.95, y: 14 }}
          animate={{ opacity: 1, scale: 1, y: 0 }}
          exit={{ opacity: 0, scale: 0.96, y: 10 }}
          className="w-full max-w-xl max-h-[92dvh] overflow-y-auto rounded-2xl glass-surface border border-white/20 dark:border-white/10 shadow-2xl p-4 sm:p-5 space-y-3.5"
        >
          {/* Header */}
          <div className="flex items-center justify-between border-b border-slate-200/60 dark:border-slate-700/60 pb-3">
            <div className="flex items-center gap-3">
              <div className="w-10 h-10 rounded-xl accent-btn flex items-center justify-center text-white shrink-0 shadow-sm">
                <Grid className="w-5 h-5" />
              </div>
              <div>
                <h2
                  id="sudoku-modal-title"
                  className="text-sm sm:text-base font-bold text-slate-900 dark:text-white"
                >
                  {isEn ? 'Sudoku Puzzle Challenge' : 'لعبة سودوكو الذكية وتحدي الأرقام'}
                </h2>
                <p className="text-[11px] sm:text-xs text-slate-500 dark:text-slate-400">
                  {isEn
                    ? '4 difficulty levels with live timer & best score tracking'
                    : '4 مستويات صعوبة مع ضبط المؤقت وحفظ أفضل وقت وأقل عدد أخطاء'}
                </p>
              </div>
            </div>
            <button
              type="button"
              onClick={onClose}
              aria-label={isEn ? 'Close' : 'إغلاق'}
              className="p-2 rounded-xl text-slate-500 hover:text-slate-900 dark:text-slate-400 dark:hover:text-white glass-subtle cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          </div>

          {/* Difficulty Levels Selector */}
          <div className="flex flex-wrap items-center justify-center gap-1.5 p-1 rounded-xl bg-slate-100 dark:bg-slate-800/80">
            {(['easy', 'medium', 'hard', 'expert'] as const).map((d) => {
              const active = difficulty === d;
              const label = DIFFICULTY_LABELS[d];
              return (
                <button
                  key={d}
                  type="button"
                  data-testid={`sudoku-diff-${d}`}
                  onClick={() => {
                    setDifficulty(d);
                    initGame(d);
                  }}
                  className={`flex-1 min-w-[70px] py-1.5 px-2 rounded-lg text-xs font-bold transition-all cursor-pointer ${
                    active
                      ? 'accent-btn text-white shadow-xs'
                      : 'text-slate-600 dark:text-slate-300 hover:bg-white/60 dark:hover:bg-slate-700/60'
                  }`}
                >
                  {isEn ? label.en : label.ar}
                </button>
              );
            })}
          </div>

          {/* Timer controls and mode switch */}
          <div className="flex flex-wrap items-center justify-between gap-2 px-1">
            <div className="flex items-center gap-1.5 text-xs text-slate-600 dark:text-slate-300">
              <span className="font-semibold text-[11px]">
                {isEn ? 'Timer Mode:' : 'نمط المؤقت:'}
              </span>
              <button
                type="button"
                data-testid="sudoku-timer-mode-stopwatch"
                onClick={() => setTimerMode('stopwatch')}
                className={`px-2 py-0.5 rounded-md text-[11px] font-semibold transition-colors cursor-pointer ${
                  timerMode === 'stopwatch'
                    ? 'bg-sky-500 text-white'
                    : 'bg-slate-200 dark:bg-slate-700 text-slate-700 dark:text-slate-300'
                }`}
              >
                {isEn ? 'Stopwatch' : 'تصاعدي'}
              </button>
              <button
                type="button"
                data-testid="sudoku-timer-mode-countdown"
                onClick={() => setTimerMode('countdown')}
                className={`px-2 py-0.5 rounded-md text-[11px] font-semibold transition-colors cursor-pointer ${
                  timerMode === 'countdown'
                    ? 'bg-sky-500 text-white'
                    : 'bg-slate-200 dark:bg-slate-700 text-slate-700 dark:text-slate-300'
                }`}
              >
                {isEn ? `Target (${formatSudokuTime(timeLimit)})` : `تنازلي (${formatSudokuTime(timeLimit)})`}
              </button>
            </div>

            <button
              type="button"
              data-testid="sudoku-pause-toggle-btn"
              onClick={() => setIsPaused((prev) => !prev)}
              disabled={isCompleted}
              className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg glass-subtle text-xs font-semibold text-slate-700 dark:text-slate-200 hover:opacity-90 cursor-pointer disabled:opacity-40"
            >
              {isPaused ? (
                <>
                  <Play className="w-3 h-3 text-emerald-500" />
                  <span>{isEn ? 'Resume' : 'استئناف'}</span>
                </>
              ) : (
                <>
                  <Pause className="w-3 h-3 text-amber-500" />
                  <span>{isEn ? 'Pause' : 'إيقاف مؤقت'}</span>
                </>
              )}
            </button>
          </div>

          {/* Key KPI Stats Grid: Timer, Errors, Best Time, Least Mistakes */}
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 text-center text-xs">
            {/* Active Timer */}
            <div className="glass-subtle rounded-xl p-2 border border-slate-200/60 dark:border-slate-700/60">
              <span className="text-slate-500 dark:text-slate-400 text-[10px] mb-0.5 flex items-center justify-center gap-1">
                <Clock className="w-3 h-3 text-sky-500" />
                {timerMode === 'countdown' ? (isEn ? 'Remaining' : 'المتبقي') : (isEn ? 'Time' : 'الوقت')}
              </span>
              <strong
                data-testid="sudoku-timer-display"
                className="font-mono-num text-sm text-slate-900 dark:text-white"
              >
                {displayTimerText}
              </strong>
            </div>

            {/* Current Errors */}
            <div className="glass-subtle rounded-xl p-2 border border-slate-200/60 dark:border-slate-700/60">
              <span className="text-slate-500 dark:text-slate-400 text-[10px] mb-0.5 flex items-center justify-center gap-1">
                <AlertTriangle className="w-3 h-3 text-amber-500" />
                {isEn ? 'Errors' : 'الأخطاء'}
              </span>
              <strong
                data-testid="sudoku-errors-display"
                className="font-mono-num text-sm text-amber-600 dark:text-amber-400"
              >
                {errorsCount}
              </strong>
            </div>

            {/* Best Time in localStorage */}
            <div className="glass-subtle rounded-xl p-2 border border-slate-200/60 dark:border-slate-700/60">
              <span className="text-slate-500 dark:text-slate-400 text-[10px] mb-0.5 flex items-center justify-center gap-1">
                <Trophy className="w-3 h-3 text-emerald-500" />
                {isEn ? 'Best Time' : 'أفضل وقت'}
              </span>
              <strong
                data-testid="sudoku-best-time-display"
                className="font-mono-num text-sm text-emerald-600 dark:text-emerald-400"
              >
                {currentDiffStats.bestTimeSeconds !== null
                  ? formatSudokuTime(currentDiffStats.bestTimeSeconds)
                  : '--:--'}
              </strong>
            </div>

            {/* Least Errors in localStorage */}
            <div className="glass-subtle rounded-xl p-2 border border-slate-200/60 dark:border-slate-700/60">
              <span className="text-slate-500 dark:text-slate-400 text-[10px] mb-0.5 flex items-center justify-center gap-1">
                <Award className="w-3 h-3 text-indigo-500" />
                {isEn ? 'Least Errors' : 'أقل أخطاء'}
              </span>
              <strong
                data-testid="sudoku-least-errors-display"
                className="font-mono-num text-sm text-indigo-600 dark:text-indigo-400"
              >
                {currentDiffStats.leastErrors !== null ? currentDiffStats.leastErrors : '-'}
              </strong>
            </div>
          </div>

          {/* 9x9 Sudoku Board */}
          <div className="relative flex justify-center my-1.5">
            {isPaused && (
              <div
                data-testid="sudoku-paused-overlay"
                className="absolute inset-0 z-20 flex flex-col items-center justify-center bg-slate-900/75 backdrop-blur-xs rounded-xl text-white space-y-2"
              >
                <Pause className="w-8 h-8 text-amber-400 animate-pulse" />
                <p className="text-xs font-bold">
                  {isEn ? 'Game Paused' : 'اللعبة متوقفة مؤقتاً'}
                </p>
                <button
                  type="button"
                  onClick={() => setIsPaused(false)}
                  className="px-4 py-1.5 rounded-lg bg-sky-500 text-white text-xs font-bold hover:bg-sky-600 cursor-pointer"
                >
                  {isEn ? 'Resume' : 'استئناف'}
                </button>
              </div>
            )}

            <div
              className={`grid grid-cols-9 gap-0.5 bg-slate-900 dark:bg-slate-700 p-1.5 rounded-xl shadow-lg ${
                isPaused ? 'filter blur-xs' : ''
              }`}
              data-testid="sudoku-grid"
            >
              {grid.map((row, r) =>
                row.map((val, c) => {
                  const isInitial = initialGrid[r]?.[c] !== 0;
                  const isSelected = selectedCell && selectedCell[0] === r && selectedCell[1] === c;
                  const isError = val !== 0 && !isInitial && val !== solution[r][c];
                  const borderRight =
                    c === 2 || c === 5 ? 'border-r-2 border-r-slate-900 dark:border-r-slate-700' : '';
                  const borderBottom =
                    r === 2 || r === 5 ? 'border-b-2 border-b-slate-900 dark:border-b-slate-700' : '';

                  return (
                    <button
                      key={`cell-${r}-${c}`}
                      type="button"
                      data-testid={`sudoku-cell-${r}-${c}`}
                      onClick={() => handleCellClick(r, c)}
                      disabled={isInitial || isCompleted || isPaused}
                      className={`w-8 h-8 sm:w-10 sm:h-10 flex items-center justify-center text-sm font-bold font-mono-num transition-colors ${borderRight} ${borderBottom} ${
                        isInitial
                          ? 'bg-slate-200 dark:bg-slate-800 text-slate-900 dark:text-white cursor-default'
                          : isSelected
                          ? 'bg-sky-500 text-white ring-2 ring-sky-300 z-10'
                          : isError
                          ? 'bg-rose-100 dark:bg-rose-950/60 text-rose-600 dark:text-rose-300'
                          : val !== 0
                          ? 'bg-white dark:bg-slate-900 text-[#1E3A5F] dark:text-sky-300 hover:bg-sky-50 dark:hover:bg-slate-800'
                          : 'bg-white/90 dark:bg-slate-900/90 text-slate-400 hover:bg-sky-50 dark:hover:bg-slate-800'
                      }`}
                    >
                      {val !== 0 ? val : ''}
                    </button>
                  );
                })
              )}
            </div>
          </div>

          {/* Number input keypad (1-9 + Clear) */}
          <div className="grid grid-cols-5 sm:grid-cols-10 gap-1.5">
            {[1, 2, 3, 4, 5, 6, 7, 8, 9, 0].map((num) => (
              <button
                key={`numpad-${num}`}
                type="button"
                data-testid={`sudoku-numpad-${num}`}
                onClick={() => handleNumberInput(num)}
                disabled={!selectedCell || isCompleted || isPaused}
                className="py-2 sm:py-2.5 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-sm font-bold text-slate-900 dark:text-white hover:bg-sky-50 dark:hover:bg-slate-700 transition-colors disabled:opacity-40 cursor-pointer shadow-2xs"
              >
                {num === 0 ? (isEn ? 'Clear' : 'مسح') : num}
              </button>
            ))}
          </div>

          {/* Solved celebration banner */}
          {isCompleted && (
            <motion.div
              initial={{ opacity: 0, y: 6 }}
              animate={{ opacity: 1, y: 0 }}
              data-testid="sudoku-completed-banner"
              className="rounded-xl border border-emerald-500/40 bg-emerald-500/15 p-3.5 text-center space-y-1.5"
            >
              <div className="inline-flex items-center justify-center w-9 h-9 rounded-full bg-emerald-500 text-white mx-auto shadow-sm">
                <CheckCircle2 className="w-5 h-5" />
              </div>
              <h3 className="text-sm font-bold text-emerald-800 dark:text-emerald-200">
                {isEn ? 'Congratulations! Sudoku Solved Successfully!' : 'تهانينا! تم حل لغز السودوكو بنجاح!'}
              </h3>
              <p className="text-xs text-emerald-700 dark:text-emerald-300">
                {isEn
                  ? `Time: ${formatSudokuTime(secondsElapsed)} · Errors: ${errorsCount} · Best Time: ${formatSudokuTime(stats[difficulty].bestTimeSeconds ?? secondsElapsed)} · Least Errors: ${stats[difficulty].leastErrors ?? errorsCount}`
                  : `الوقت: ${formatSudokuTime(secondsElapsed)} · الأخطاء: ${errorsCount} · أفضل وقت: ${formatSudokuTime(stats[difficulty].bestTimeSeconds ?? secondsElapsed)} · أقل أخطاء: ${stats[difficulty].leastErrors ?? errorsCount}`}
              </p>
            </motion.div>
          )}

          {/* Footer controls */}
          <div className="flex items-center justify-between pt-2 border-t border-slate-200/60 dark:border-slate-700/60">
            <button
              type="button"
              data-testid="sudoku-reset-btn"
              onClick={() => initGame(difficulty)}
              className="inline-flex items-center gap-1.5 rounded-xl border border-slate-300 dark:border-slate-700 px-3 py-1.5 text-xs font-semibold text-slate-700 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
            >
              <RotateCcw className="w-3.5 h-3.5" />
              <span>{isEn ? 'Reset / New Game' : 'إعادة ضبط / لعبة جديدة'}</span>
            </button>
            <button
              type="button"
              onClick={onClose}
              className="accent-btn rounded-xl px-4 py-1.5 text-xs font-bold text-white cursor-pointer"
            >
              {isEn ? 'Close' : 'إغلاق'}
            </button>
          </div>
        </motion.div>
      </motion.div>
    </AnimatePresence>
  );
};
