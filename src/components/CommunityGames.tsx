import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Brain,
  Gamepad2,
  Grid3x3,
  Hash,
  Type,
  Worm,
  Heart,
  Leaf,
  Moon,
  RotateCcw,
  Star,
  Sun,
  Trophy,
  X,
  Zap,
  ChevronUp,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
} from 'lucide-react';

/**
 * Light community games, statically imported by the feed (v2.0.36): the old
 * React.lazy chunk could fail/hang on weak networks, leaving only the
 * separate Sudoku card visible. Scores are local only.
 * Pure helpers are exported for unit tests.
 */

const SCORES_KEY = 'wfm_community_games_scores_v1';

export interface GameScores {
  memoryBestMoves?: number;
  snakeBest?: number;
  guessBestAttempts?: number;
}

export function loadGameScores(): GameScores {
  try {
    const raw = window.localStorage.getItem(SCORES_KEY);
    return raw ? (JSON.parse(raw) as GameScores) : {};
  } catch {
    return {};
  }
}

export function saveGameScore(patch: Partial<GameScores>): GameScores {
  const next = { ...loadGameScores(), ...patch };
  try {
    window.localStorage.setItem(SCORES_KEY, JSON.stringify(next));
  } catch {
    // ignore
  }
  return next;
}

// ---------------- Memory cards ----------------
export const MEMORY_SYMBOLS = ['star', 'heart', 'sun', 'moon', 'zap', 'leaf'] as const;
export type MemorySymbol = (typeof MEMORY_SYMBOLS)[number];

export function createMemoryDeck(seed = Math.random): MemorySymbol[] {
  const deck = [...MEMORY_SYMBOLS, ...MEMORY_SYMBOLS];
  for (let i = deck.length - 1; i > 0; i -= 1) {
    const j = Math.floor(seed() * (i + 1));
    [deck[i], deck[j]] = [deck[j], deck[i]];
  }
  return deck;
}

const SYMBOL_ICONS: Record<MemorySymbol, React.ComponentType<{ className?: string }>> = {
  star: Star,
  heart: Heart,
  sun: Sun,
  moon: Moon,
  zap: Zap,
  leaf: Leaf,
};

// ---------------- Snake ----------------
export interface SnakePoint {
  x: number;
  y: number;
}
export const SNAKE_GRID = 16;

export function stepSnake(params: {
  snake: SnakePoint[];
  direction: SnakePoint;
  food: SnakePoint;
}): { snake: SnakePoint[]; ate: boolean; dead: boolean } {
  const head = params.snake[0];
  const next = { x: head.x + params.direction.x, y: head.y + params.direction.y };
  if (next.x < 0 || next.y < 0 || next.x >= SNAKE_GRID || next.y >= SNAKE_GRID) {
    return { snake: params.snake, ate: false, dead: true };
  }
  const ate = next.x === params.food.x && next.y === params.food.y;
  const body = ate ? params.snake : params.snake.slice(0, -1);
  if (body.some((p) => p.x === next.x && p.y === next.y)) {
    return { snake: params.snake, ate: false, dead: true };
  }
  return { snake: [next, ...body], ate, dead: false };
}

export function randomFood(snake: SnakePoint[], seed = Math.random): SnakePoint {
  for (let attempt = 0; attempt < 200; attempt += 1) {
    const candidate = {
      x: Math.floor(seed() * SNAKE_GRID),
      y: Math.floor(seed() * SNAKE_GRID),
    };
    if (!snake.some((p) => p.x === candidate.x && p.y === candidate.y)) return candidate;
  }
  for (let y = 0; y < SNAKE_GRID; y += 1) {
    for (let x = 0; x < SNAKE_GRID; x += 1) {
      if (!snake.some((p) => p.x === x && p.y === y)) return { x, y };
    }
  }
  return { x: 0, y: 0 };
}

// ---------------- Guess the number / word ----------------
export const GUESS_WORDS: Array<{ word: string; hintAr: string; hintEn: string }> = [
  { word: 'ماء', hintAr: 'أساس الحياة ويجري في الشبكات', hintEn: 'Flows through the network' },
  { word: 'عداد', hintAr: 'يقيس الاستهلاك في كل منزل', hintEn: 'Measures consumption' },
  { word: 'مضخة', hintAr: 'تدفع المياه في الأنابيب', hintEn: 'Pushes water through pipes' },
  { word: 'خزان', hintAr: 'يخزن المياه قبل التوزيع', hintEn: 'Stores water before distribution' },
  { word: 'بلاغ', hintAr: 'يُسجَّل عند وجود عطل ميداني', hintEn: 'Filed for a field fault' },
  { word: 'صيانة', hintAr: 'عمل دوري لمنع الأعطال', hintEn: 'Periodic work to prevent faults' },
];

export function evaluateGuess(guess: number, target: number): 'higher' | 'lower' | 'correct' {
  if (guess === target) return 'correct';
  return guess < target ? 'higher' : 'lower';
}

// ---------------- UI ----------------
export type GameId = 'memory' | 'snake' | 'guess-number' | 'guess-word' | 'sudoku';

export const COMMUNITY_GAMES_MENU: Array<{
  id: GameId;
  labelAr: string;
  labelEn: string;
  descAr: string;
  descEn: string;
}> = [
  { id: 'memory', labelAr: 'ذاكرة البطاقات', labelEn: 'Memory cards', descAr: 'طابق البطاقات المتشابهة', descEn: 'Match the pairs' },
  { id: 'snake', labelAr: 'الثعبان', labelEn: 'Snake', descAr: 'كل واكبر دون الاصطدام', descEn: 'Eat, grow, do not crash' },
  { id: 'guess-number', labelAr: 'تخمين رقم', labelEn: 'Guess the number', descAr: 'خمّن الرقم من 1 إلى 100', descEn: 'Guess 1–100' },
  { id: 'guess-word', labelAr: 'تخمين كلمات', labelEn: 'Guess the word', descAr: 'خمّن الكلمة من التلميح', descEn: 'Guess from the hint' },
  { id: 'sudoku', labelAr: 'سودوكو', labelEn: 'Sudoku', descAr: 'لعبة الأرقام الكلاسيكية', descEn: 'The classic number puzzle' },
];

/** Inline games section inside the community shell (not a modal). */
export const CommunityGamesPanel: React.FC<{
  isEn: boolean;
  onOpenSudoku?: () => void;
}> = ({ isEn, onOpenSudoku }) => {
  const [game, setGame] = useState<GameId>('memory');
  const [scores, setScores] = useState<GameScores>(() => loadGameScores());
  const refreshScores = useCallback(() => setScores(loadGameScores()), []);

  const icons: Record<GameId, React.ComponentType<{ className?: string }>> = {
    memory: Brain,
    snake: Worm,
    'guess-number': Hash,
    'guess-word': Type,
    sudoku: Grid3x3,
  };

  return (
    <div data-testid="community-games-panel" dir={isEn ? 'ltr' : 'rtl'} className="glass-surface rounded-[1.75rem] p-4 sm:p-5">
        <div className="mb-3 flex items-center justify-between gap-2">
          <h3 className="flex items-center gap-2 text-base font-extrabold text-slate-900 dark:text-white">
            <span className="community-gradient flex h-9 w-9 items-center justify-center rounded-xl text-white">
              <Gamepad2 className="h-5 w-5" />
            </span>
            {isEn ? 'Community games' : 'ألعاب المجتمع'}
          </h3>
        </div>

        {/* Clear menu: every game is listed, nothing hidden behind a tab. */}
        <div className="mb-4 grid grid-cols-2 gap-2 sm:grid-cols-3" role="tablist" data-testid="community-games-menu">
          {COMMUNITY_GAMES_MENU.map((item) => {
            const Icon = icons[item.id];
            const isActive = game === item.id;
            return (
              <button
                key={item.id}
                type="button"
                role="tab"
                aria-selected={isActive}
                data-testid={`community-game-tab-${item.id}`}
                data-action={item.id === 'sudoku' ? 'community-sudoku' : undefined}
                onClick={() => {
                  if (item.id === 'sudoku') {
                    setGame('sudoku');
                    onOpenSudoku?.();
                  } else {
                    setGame(item.id);
                  }
                }}
                className={`flex flex-col items-start gap-1 rounded-2xl px-3 py-3 text-start transition hover:-translate-y-0.5 hover:shadow-md active:scale-[0.98] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-400/70 ${
                  isActive
                    ? 'community-gradient text-white shadow-lg ring-2 ring-white/40'
                    : 'glass-subtle text-slate-700 dark:text-slate-200'
                }`}
              >
                <span className="flex items-center gap-1.5 text-xs font-extrabold">
                  <Icon className="h-4 w-4" />
                  {isEn ? item.labelEn : item.labelAr}
                </span>
                <span className={`text-[10px] font-semibold ${isActive ? 'text-white/85' : 'text-slate-500 dark:text-slate-400'}`}>
                  {isEn ? item.descEn : item.descAr}
                </span>
              </button>
            );
          })}
        </div>

        {game === 'memory' && <MemoryGame isEn={isEn} best={scores.memoryBestMoves} onScore={refreshScores} />}
        {game === 'snake' && <SnakeGame isEn={isEn} best={scores.snakeBest} onScore={refreshScores} />}
        {game === 'guess-number' && (
          <GuessGame key="guess-number" isEn={isEn} initialMode="number" best={scores.guessBestAttempts} onScore={refreshScores} />
        )}
        {game === 'guess-word' && (
          <GuessGame key="guess-word" isEn={isEn} initialMode="word" best={scores.guessBestAttempts} onScore={refreshScores} />
        )}
        {game === 'sudoku' && (
          <div data-testid="community-game-sudoku" className="glass-subtle rounded-2xl p-4 text-center space-y-3">
            <p className="text-sm font-bold text-slate-800 dark:text-slate-100">
              {isEn ? 'Sudoku opens in its own board.' : 'سودوكو تفتح في لوحتها الخاصة.'}
            </p>
            <button
              type="button"
              data-testid="nav-sudoku-btn"
              onClick={() => onOpenSudoku?.()}
              className="community-gradient rounded-2xl px-4 py-2.5 text-sm font-extrabold text-white"
            >
              {isEn ? 'Play Sudoku' : 'العب سودوكو'}
            </button>
          </div>
        )}
    </div>
  );
};

/** Back-compat modal wrapper around the inline panel. */
export const CommunityGamesModal: React.FC<{
  isEn: boolean;
  onClose: () => void;
}> = ({ isEn, onClose }) => (
  <div
    data-testid="community-games-modal"
    className="fixed inset-0 z-50 flex items-end justify-center bg-slate-950/70 p-0 backdrop-blur-sm sm:items-center sm:p-4"
    role="dialog"
    aria-modal="true"
    aria-label={isEn ? 'Community games' : 'ألعاب المجتمع'}
    onClick={onClose}
  >
    <div className="max-h-[92dvh] w-full max-w-lg overflow-y-auto" onClick={(e) => e.stopPropagation()}>
      <button
        type="button"
        onClick={onClose}
        aria-label={isEn ? 'Close games' : 'إغلاق الألعاب'}
        className="mb-2 ms-auto flex rounded-xl bg-white/10 p-2 text-white"
      >
        <X className="h-5 w-5" />
      </button>
      <CommunityGamesPanel isEn={isEn} />
    </div>
  </div>
);

const ScoreLine: React.FC<{ isEn: boolean; text: string }> = ({ text }) => (
  <p className="flex items-center gap-1.5 text-xs font-semibold text-amber-600 dark:text-amber-300">
    <Trophy className="h-3.5 w-3.5" />
    {text}
  </p>
);

const MemoryGame: React.FC<{ isEn: boolean; best?: number; onScore: () => void }> = ({
  isEn,
  best,
  onScore,
}) => {
  const [deck, setDeck] = useState<MemorySymbol[]>(() => createMemoryDeck());
  const [flipped, setFlipped] = useState<number[]>([]);
  const [matched, setMatched] = useState<Set<number>>(new Set());
  const [moves, setMoves] = useState(0);
  const lockRef = useRef(false);
  const won = matched.size === deck.length;

  const restart = () => {
    setDeck(createMemoryDeck());
    setFlipped([]);
    setMatched(new Set());
    setMoves(0);
    lockRef.current = false;
  };

  const flip = (idx: number) => {
    if (lockRef.current || flipped.includes(idx) || matched.has(idx)) return;
    const next = [...flipped, idx];
    setFlipped(next);
    if (next.length === 2) {
      const nextMoves = moves + 1;
      setMoves(nextMoves);
      if (deck[next[0]] === deck[next[1]]) {
        const nextMatched = new Set([...matched, ...next]);
        setMatched(nextMatched);
        setFlipped([]);
        if (nextMatched.size === deck.length) {
          if (!best || nextMoves < best) {
            saveGameScore({ memoryBestMoves: nextMoves });
            onScore();
          }
        }
      } else {
        lockRef.current = true;
        window.setTimeout(() => {
          setFlipped([]);
          lockRef.current = false;
        }, 650);
      }
    }
  };

  return (
    <div data-testid="community-game-memory" className="space-y-3">
      <div className="flex items-center justify-between gap-2">
        <p className="text-xs font-semibold text-slate-600 dark:text-slate-300">
          {isEn ? `Moves: ${moves}` : `المحاولات: ${moves}`}
          {won ? (isEn ? ' — You won!' : ' — أحسنت، فزت!') : ''}
        </p>
        <button
          type="button"
          onClick={restart}
          className="glass-subtle inline-flex items-center gap-1 rounded-xl px-2.5 py-1.5 text-xs font-bold text-slate-700 dark:text-slate-200"
        >
          <RotateCcw className="h-3.5 w-3.5" />
          {isEn ? 'Restart' : 'من جديد'}
        </button>
      </div>
      {best ? (
        <ScoreLine isEn={isEn} text={isEn ? `Best: ${best} moves` : `أفضل نتيجة: ${best} محاولة`} />
      ) : null}
      <div className="grid grid-cols-4 gap-2">
        {deck.map((symbol, idx) => {
          const Icon = SYMBOL_ICONS[symbol];
          const faceUp = flipped.includes(idx) || matched.has(idx);
          return (
            <button
              key={idx}
              type="button"
              data-testid={`memory-card-${idx}`}
              aria-label={faceUp ? symbol : isEn ? 'Hidden card' : 'بطاقة مخفية'}
              onClick={() => flip(idx)}
              className={`flex aspect-[3/4] items-center justify-center rounded-2xl text-white transition ${
                matched.has(idx)
                  ? 'bg-emerald-500/85'
                  : faceUp
                    ? 'community-gradient'
                    : 'bg-slate-700/80 hover:bg-slate-600/80 dark:bg-slate-800'
              }`}
            >
              {faceUp ? <Icon className="h-7 w-7" /> : <span className="text-lg font-black">؟</span>}
            </button>
          );
        })}
      </div>
    </div>
  );
};

const SnakeGame: React.FC<{ isEn: boolean; best?: number; onScore: () => void }> = ({
  isEn,
  best,
  onScore,
}) => {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const [score, setScore] = useState(0);
  const [running, setRunning] = useState(false);
  const [dead, setDead] = useState(false);
  const stateRef = useRef({
    snake: [{ x: 8, y: 8 }] as SnakePoint[],
    direction: { x: 1, y: 0 } as SnakePoint,
    pendingDirection: { x: 1, y: 0 } as SnakePoint,
    food: { x: 12, y: 8 } as SnakePoint,
    score: 0,
  });

  const draw = useCallback(() => {
    const canvas = canvasRef.current;
    const ctx = canvas?.getContext('2d');
    if (!canvas || !ctx) return;
    const cell = canvas.width / SNAKE_GRID;
    ctx.fillStyle = '#081426';
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    const { snake, food } = stateRef.current;
    ctx.fillStyle = '#f59e0b';
    ctx.beginPath();
    ctx.arc((food.x + 0.5) * cell, (food.y + 0.5) * cell, cell * 0.36, 0, Math.PI * 2);
    ctx.fill();
    snake.forEach((point, idx) => {
      ctx.fillStyle = idx === 0 ? '#38bdf8' : '#6366f1';
      ctx.fillRect(point.x * cell + 1, point.y * cell + 1, cell - 2, cell - 2);
    });
  }, []);

  useEffect(() => {
    draw();
  }, [draw]);

  useEffect(() => {
    if (!running) return;
    const timer = window.setInterval(() => {
      const state = stateRef.current;
      state.direction = state.pendingDirection;
      const result = stepSnake(state);
      if (result.dead) {
        setRunning(false);
        setDead(true);
        if (!best || state.score > best) {
          saveGameScore({ snakeBest: state.score });
          onScore();
        }
        return;
      }
      state.snake = result.snake;
      if (result.ate) {
        state.score += 10;
        setScore(state.score);
        state.food = randomFood(state.snake);
      }
      draw();
    }, 150);
    return () => window.clearInterval(timer);
  }, [running, best, onScore, draw]);

  const setDirection = useCallback((x: number, y: number) => {
    const state = stateRef.current;
    if (state.direction.x === -x && state.direction.y === -y) return;
    state.pendingDirection = { x, y };
  }, []);

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      const map: Record<string, [number, number]> = {
        ArrowUp: [0, -1],
        ArrowDown: [0, 1],
        ArrowLeft: [-1, 0],
        ArrowRight: [1, 0],
      };
      const dir = map[event.key];
      if (dir) {
        event.preventDefault();
        setDirection(dir[0], dir[1]);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [setDirection]);

  const touchRef = useRef<{ x: number; y: number } | null>(null);
  const restart = () => {
    stateRef.current = {
      snake: [{ x: 8, y: 8 }],
      direction: { x: 1, y: 0 },
      pendingDirection: { x: 1, y: 0 },
      food: { x: 12, y: 8 },
      score: 0,
    };
    setScore(0);
    setDead(false);
    setRunning(true);
    draw();
  };

  const padBtn =
    'glass-subtle flex h-12 w-12 items-center justify-center rounded-2xl text-slate-700 dark:text-slate-100 active:scale-95';

  return (
    <div data-testid="community-game-snake" className="space-y-3">
      <div className="flex items-center justify-between gap-2">
        <p className="text-xs font-semibold text-slate-600 dark:text-slate-300">
          {isEn ? `Score: ${score}` : `النقاط: ${score}`}
          {dead ? (isEn ? ' — Game over' : ' — انتهت اللعبة') : ''}
        </p>
        <button
          type="button"
          data-testid="snake-start-btn"
          onClick={restart}
          className="community-gradient inline-flex items-center gap-1 rounded-xl px-3 py-1.5 text-xs font-bold text-white"
        >
          <RotateCcw className="h-3.5 w-3.5" />
          {running ? (isEn ? 'Restart' : 'من جديد') : isEn ? 'Start' : 'ابدأ'}
        </button>
      </div>
      {best ? <ScoreLine isEn={isEn} text={isEn ? `Best: ${best}` : `أفضل نتيجة: ${best}`} /> : null}
      <canvas
        ref={canvasRef}
        width={320}
        height={320}
        data-testid="snake-canvas"
        className="mx-auto w-full max-w-[320px] touch-none rounded-2xl border border-sky-400/30"
        onTouchStart={(e) => {
          const touch = e.touches[0];
          touchRef.current = { x: touch.clientX, y: touch.clientY };
        }}
        onTouchEnd={(e) => {
          const start = touchRef.current;
          const touch = e.changedTouches[0];
          if (!start || !touch) return;
          const dx = touch.clientX - start.x;
          const dy = touch.clientY - start.y;
          if (Math.max(Math.abs(dx), Math.abs(dy)) < 24) return;
          if (Math.abs(dx) > Math.abs(dy)) setDirection(dx > 0 ? 1 : -1, 0);
          else setDirection(0, dy > 0 ? 1 : -1);
        }}
      />
      <div className="mx-auto grid w-fit grid-cols-3 gap-1.5" dir="ltr">
        <span />
        <button type="button" aria-label={isEn ? 'Up' : 'أعلى'} className={padBtn} onClick={() => setDirection(0, -1)}>
          <ChevronUp className="h-5 w-5" />
        </button>
        <span />
        <button type="button" aria-label={isEn ? 'Left' : 'يسار'} className={padBtn} onClick={() => setDirection(-1, 0)}>
          <ChevronLeft className="h-5 w-5" />
        </button>
        <button type="button" aria-label={isEn ? 'Down' : 'أسفل'} className={padBtn} onClick={() => setDirection(0, 1)}>
          <ChevronDown className="h-5 w-5" />
        </button>
        <button type="button" aria-label={isEn ? 'Right' : 'يمين'} className={padBtn} onClick={() => setDirection(1, 0)}>
          <ChevronRight className="h-5 w-5" />
        </button>
      </div>
    </div>
  );
};

const GuessGame: React.FC<{
  isEn: boolean;
  best?: number;
  onScore: () => void;
  initialMode?: 'number' | 'word';
}> = ({ isEn, best, onScore, initialMode = 'number' }) => {
  const [mode, setMode] = useState<'number' | 'word'>(initialMode);
  const [target, setTarget] = useState(() => 1 + Math.floor(Math.random() * 100));
  const [wordIdx, setWordIdx] = useState(() => Math.floor(Math.random() * GUESS_WORDS.length));
  const [input, setInput] = useState('');
  const [attempts, setAttempts] = useState(0);
  const [message, setMessage] = useState('');
  const [won, setWon] = useState(false);
  const word = useMemo(() => GUESS_WORDS[wordIdx], [wordIdx]);

  const restart = (nextMode: 'number' | 'word' = mode) => {
    setMode(nextMode);
    setTarget(1 + Math.floor(Math.random() * 100));
    setWordIdx(Math.floor(Math.random() * GUESS_WORDS.length));
    setInput('');
    setAttempts(0);
    setMessage('');
    setWon(false);
  };

  const submit = () => {
    if (won || !input.trim()) return;
    const nextAttempts = attempts + 1;
    setAttempts(nextAttempts);
    if (mode === 'number') {
      const guess = Number(input);
      if (!Number.isFinite(guess)) {
        setMessage(isEn ? 'Enter a number from 1 to 100.' : 'أدخل رقماً من 1 إلى 100.');
        return;
      }
      const result = evaluateGuess(guess, target);
      if (result === 'correct') {
        setWon(true);
        setMessage(isEn ? `Correct in ${nextAttempts} attempts!` : `صحيح! في ${nextAttempts} محاولة.`);
        if (!best || nextAttempts < best) {
          saveGameScore({ guessBestAttempts: nextAttempts });
          onScore();
        }
      } else {
        setMessage(
          result === 'higher'
            ? isEn
              ? 'Try a higher number.'
              : 'جرّب رقماً أكبر.'
            : isEn
              ? 'Try a lower number.'
              : 'جرّب رقماً أصغر.'
        );
      }
    } else if (input.trim() === word.word) {
      setWon(true);
      setMessage(isEn ? `Correct in ${nextAttempts} attempts!` : `صحيح! في ${nextAttempts} محاولة.`);
      if (!best || nextAttempts < best) {
        saveGameScore({ guessBestAttempts: nextAttempts });
        onScore();
      }
    } else {
      setMessage(
        isEn
          ? `Not yet — the word has ${word.word.length} letters.`
          : `ليس بعد — الكلمة من ${word.word.length} أحرف.`
      );
    }
    setInput('');
  };

  return (
    <div data-testid="community-game-guess" className="space-y-3">
      <div className="grid grid-cols-2 gap-2">
        {(['number', 'word'] as const).map((m) => (
          <button
            key={m}
            type="button"
            data-testid={`guess-mode-${m}`}
            onClick={() => restart(m)}
            className={`rounded-2xl px-3 py-2 text-xs font-bold ${
              mode === m ? 'community-gradient text-white' : 'glass-subtle text-slate-700 dark:text-slate-200'
            }`}
          >
            {m === 'number' ? (isEn ? 'Guess the number' : 'خمّن الرقم') : isEn ? 'Guess the word' : 'خمّن الكلمة'}
          </button>
        ))}
      </div>
      <p className="text-sm font-semibold text-slate-700 dark:text-slate-200">
        {mode === 'number'
          ? isEn
            ? 'I picked a number from 1 to 100.'
            : 'اخترت رقماً من 1 إلى 100، خمّنه.'
          : `${isEn ? 'Hint' : 'تلميح'}: ${isEn ? word.hintEn : word.hintAr}`}
      </p>
      {best ? (
        <ScoreLine isEn={isEn} text={isEn ? `Best: ${best} attempts` : `أفضل نتيجة: ${best} محاولة`} />
      ) : null}
      <div className="flex gap-2">
        <input
          data-testid="guess-input"
          value={input}
          onChange={(e) => setInput(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter') submit();
          }}
          inputMode={mode === 'number' ? 'numeric' : 'text'}
          placeholder={mode === 'number' ? (isEn ? 'Your guess…' : 'تخمينك…') : isEn ? 'The word…' : 'الكلمة…'}
          className="min-h-[42px] flex-1 rounded-2xl border border-slate-300 bg-white px-3 text-sm text-slate-900 focus:border-sky-400 focus:outline-none dark:border-slate-700 dark:bg-slate-900 dark:text-white"
        />
        <button
          type="button"
          data-testid="guess-submit-btn"
          onClick={submit}
          className="community-gradient rounded-2xl px-4 text-sm font-bold text-white"
        >
          {isEn ? 'Guess' : 'خمّن'}
        </button>
        <button
          type="button"
          onClick={() => restart()}
          aria-label={isEn ? 'Restart' : 'من جديد'}
          className="glass-subtle rounded-2xl px-3 text-slate-700 dark:text-slate-200"
        >
          <RotateCcw className="h-4 w-4" />
        </button>
      </div>
      {message && (
        <p
          data-testid="guess-message"
          className={`rounded-2xl px-3 py-2 text-sm font-semibold ${
            won
              ? 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300'
              : 'bg-sky-500/12 text-sky-700 dark:text-sky-300'
          }`}
        >
          {message}
          {attempts > 0 && !won ? ` (${isEn ? 'attempts' : 'المحاولات'}: ${attempts})` : ''}
        </p>
      )}
    </div>
  );
};

export default CommunityGamesModal;
