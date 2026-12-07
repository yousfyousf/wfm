import React, { useEffect, useState } from 'react';
import {
  CheckCircle2,
  Droplets,
  Gamepad2,
  Hand,
  Heart,
  Music,
  RefreshCw,
  Sparkles,
  Trophy,
} from 'lucide-react';
import { SupportedLanguage } from '../utils/i18n';
import {
  DAILY_COMPANION_TASKS,
  DailyCompanionTaskId,
} from '../utils/companionConfig';
import { cleanNickname } from '../utils/inAppAssistantLogic';
import type { FlameCharacterState } from './FlameCharacter';

export type MiniGameId = 'ball' | 'rps' | 'which_hand' | 'catch_sparks' | 'peekaboo' | 'dance' | 'water';

interface CompanionMiniGamesProps {
  language: SupportedLanguage;
  companionName: string;
  userNickname?: string;
  accentColor: string;
  dailyTasksDone: DailyCompanionTaskId[];
  onPet: () => void;
  onHighFive: () => void;
  onDance: () => void;
  onWater: () => void;
  onMoodTrigger?: (mood: FlameCharacterState) => void;
  onGameRoundComplete: (won: boolean) => void;
}

type RpsMove = 'rock' | 'paper' | 'scissors';

const RPS_LABELS: Record<RpsMove, { ar: string; en: string; emoji: string }> = {
  rock: { ar: 'حجرة', en: 'Rock', emoji: '🪨' },
  paper: { ar: 'ورقة', en: 'Paper', emoji: '📄' },
  scissors: { ar: 'مقص', en: 'Scissors', emoji: '✂️' },
};

export function resolveRpsWinner(player: RpsMove, bot: RpsMove): 'win' | 'draw' | 'lose' {
  if (player === bot) return 'draw';
  if (
    (player === 'rock' && bot === 'scissors') ||
    (player === 'paper' && bot === 'rock') ||
    (player === 'scissors' && bot === 'paper')
  ) {
    return 'win';
  }
  return 'lose';
}

export const CompanionMiniGames: React.FC<CompanionMiniGamesProps> = ({
  language,
  companionName,
  userNickname,
  accentColor,
  dailyTasksDone,
  onPet,
  onHighFive,
  onDance,
  onWater,
  onMoodTrigger,
  onGameRoundComplete,
}) => {
  const isEn = language === 'en';
  const nick = cleanNickname(userNickname);
  const [activeGame, setActiveGame] = useState<MiniGameId>('rps');

  // 0. Interactive Ball («الكرة») mini-game state
  const [ballPos, setBallPos] = useState<{ x: number; y: number }>({ x: 50, y: 74 });
  const [ballTrail, setBallTrail] = useState<Array<{ x: number; y: number }>>([]);
  const [ballScore, setBallScore] = useState(0);
  const [ballBest, setBallBest] = useState(0);

  // 1. Rock Paper Scissors state
  const [rpsResult, setRpsResult] = useState<{
    player: RpsMove;
    bot: RpsMove;
    outcome: 'win' | 'draw' | 'lose';
  } | null>(null);
  const [rpsScore, setRpsScore] = useState({ wins: 0, draws: 0, losses: 0 });

  // 2. Which Hand state
  const [handSecret, setHandSecret] = useState<'left' | 'right'>(() =>
    Math.random() < 0.5 ? 'left' : 'right'
  );
  const [handGuess, setHandGuess] = useState<'left' | 'right' | null>(null);

  // 3. Catch the Sparks state
  const [sparksActive, setSparksActive] = useState(false);
  const [sparksTimeLeft, setSparksTimeLeft] = useState(10);
  const [sparksScore, setSparksScore] = useState(0);
  const [sparksBest, setSparksBest] = useState(0);
  const [sparkTargets, setSparkTargets] = useState<Array<{ id: number; x: number; y: number }>>([
    { id: 1, x: 25, y: 35 },
    { id: 2, x: 68, y: 55 },
    { id: 3, x: 45, y: 72 },
  ]);

  // 4. Peekaboo state
  const [peekSpot, setPeekSpot] = useState<number>(() => Math.floor(Math.random() * 3));
  const [peekPick, setPeekPick] = useState<number | null>(null);

  // 5. Dance celebration state
  const [danceMovesCount, setDanceMovesCount] = useState(0);
  const [danceStyle, setDanceStyle] = useState<'groove' | 'bounce' | 'spin'>('groove');

  // 6. Water interactions state
  const [waterSplashCount, setWaterSplashCount] = useState(0);
  const [waterKind, setWaterKind] = useState<'drizzle' | 'splash' | 'bubbles'>('splash');

  useEffect(() => {
    if (!sparksActive) return;
    if (sparksTimeLeft <= 0) {
      setSparksActive(false);
      setSparksBest((prev) => Math.max(prev, sparksScore));
      onGameRoundComplete(sparksScore >= 5);
      return;
    }
    const timer = setTimeout(() => setSparksTimeLeft((t) => t - 1), 1000);
    return () => clearTimeout(timer);
  }, [sparksActive, sparksTimeLeft, sparksScore, onGameRoundComplete]);

  const handleSelectGame = (id: MiniGameId) => {
    setActiveGame(id);
    if (id === 'peekaboo') {
      onMoodTrigger?.('hiding');
    } else if (id === 'dance') {
      onMoodTrigger?.('dancing');
    } else if (id === 'water') {
      onMoodTrigger?.('watering');
    } else {
      onMoodTrigger?.('playing');
    }
  };

  const kickBall = () => {
    const nextX = Math.round(16 + Math.random() * 68);
    const nextY = Math.round(18 + Math.random() * 44);
    setBallTrail((prev) => [...prev.slice(-6), ballPos]);
    setBallPos({ x: nextX, y: nextY });
    const nextScore = ballScore + 1;
    setBallScore(nextScore);
    setBallBest((b) => Math.max(b, nextScore));
    onMoodTrigger?.(nextScore % 4 === 0 ? 'flip' : 'playing');
    if (nextScore % 5 === 0) {
      onGameRoundComplete(true);
    }
  };

  const playRps = (move: RpsMove) => {
    const moves: RpsMove[] = ['rock', 'paper', 'scissors'];
    const bot = moves[Math.floor(Math.random() * moves.length)];
    const outcome = resolveRpsWinner(move, bot);
    setRpsResult({ player: move, bot, outcome });
    setRpsScore((prev) => ({
      wins: prev.wins + (outcome === 'win' ? 1 : 0),
      draws: prev.draws + (outcome === 'draw' ? 1 : 0),
      losses: prev.losses + (outcome === 'lose' ? 1 : 0),
    }));
    onGameRoundComplete(outcome === 'win');
  };

  const resetRpsRound = () => {
    setRpsResult(null);
    onMoodTrigger?.('playing');
  };

  const guessHand = (choice: 'left' | 'right') => {
    if (handGuess) return;
    setHandGuess(choice);
    onGameRoundComplete(choice === handSecret);
  };

  const resetHand = () => {
    setHandSecret(Math.random() < 0.5 ? 'left' : 'right');
    setHandGuess(null);
    onMoodTrigger?.('playing');
  };

  const startSparksGame = () => {
    setSparksScore(0);
    setSparksTimeLeft(10);
    setSparksActive(true);
    onMoodTrigger?.('playing');
    setSparkTargets([
      { id: Date.now() + 1, x: 18 + Math.random() * 64, y: 18 + Math.random() * 60 },
      { id: Date.now() + 2, x: 18 + Math.random() * 64, y: 18 + Math.random() * 60 },
      { id: Date.now() + 3, x: 18 + Math.random() * 64, y: 18 + Math.random() * 60 },
    ]);
  };

  const hitSpark = (id: number) => {
    if (!sparksActive) return;
    setSparksScore((s) => s + 1);
    setSparkTargets((prev) =>
      prev.map((item) =>
        item.id === id
          ? { id: Date.now() + Math.random(), x: 14 + Math.random() * 72, y: 16 + Math.random() * 66 }
          : item
      )
    );
  };

  const pickPeekaboo = (idx: number) => {
    if (peekPick !== null) return;
    setPeekPick(idx);
    onGameRoundComplete(idx === peekSpot);
  };

  const resetPeekaboo = () => {
    setPeekSpot(Math.floor(Math.random() * 3));
    setPeekPick(null);
    onMoodTrigger?.('hiding');
  };

  const triggerDanceStep = (style: 'groove' | 'bounce' | 'spin') => {
    setDanceStyle(style);
    setDanceMovesCount((c) => c + 1);
    onDance();
  };

  const triggerWaterPlay = (kind: 'drizzle' | 'splash' | 'bubbles') => {
    setWaterKind(kind);
    setWaterSplashCount((c) => c + 1);
    onWater();
  };

  const gameTabs: Array<{ id: MiniGameId; label: string }> = [
    { id: 'ball', label: isEn ? 'Ball ⚽' : 'الكرة ⚽' },
    { id: 'rps', label: isEn ? 'RPS' : 'حجرة·ورقة' },
    { id: 'which_hand', label: isEn ? 'Hand' : 'أي يد؟' },
    { id: 'catch_sparks', label: isEn ? 'Sparks' : 'الشرارات' },
    { id: 'peekaboo', label: isEn ? 'Peek' : 'غميضة' },
    { id: 'dance', label: isEn ? 'Dance' : 'رقصة' },
    { id: 'water', label: isEn ? 'Water' : 'الماء' },
  ];

  return (
    <div className="space-y-3 text-xs">
      {/* Quick Direct Interactions (Available for ALL shapes) */}
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
        <button
          type="button"
          data-testid="companion-pet-btn"
          onClick={onPet}
          className="min-h-[42px] rounded-2xl glass-subtle px-2 py-2 flex items-center justify-center gap-1 font-bold text-rose-700 dark:text-rose-300 hover:bg-rose-50/80 dark:hover:bg-rose-950/40 transition-colors cursor-pointer whitespace-nowrap"
        >
          <Heart className="w-3.5 h-3.5 shrink-0" />
          <span>{isEn ? 'Pet ♥' : 'امسح عليه ♥'}</span>
        </button>

        <button
          type="button"
          data-testid="companion-highfive-btn"
          onClick={onHighFive}
          className="min-h-[42px] rounded-2xl glass-subtle px-2 py-2 flex items-center justify-center gap-1 font-bold text-sky-700 dark:text-sky-300 hover:bg-sky-50/80 dark:hover:bg-sky-950/40 transition-colors cursor-pointer whitespace-nowrap"
        >
          <Hand className="w-3.5 h-3.5 shrink-0" />
          <span>{isEn ? 'High-Five!' : 'كفّك!'}</span>
        </button>

        <button
          type="button"
          data-testid="companion-dance-btn"
          onClick={onDance}
          className="min-h-[42px] rounded-2xl glass-subtle px-2 py-2 flex items-center justify-center gap-1 font-bold text-violet-700 dark:text-violet-300 hover:bg-violet-50/80 dark:hover:bg-violet-950/40 transition-colors cursor-pointer whitespace-nowrap"
        >
          <Music className="w-3.5 h-3.5 shrink-0" />
          <span>{isEn ? 'Dance ♪' : 'رقص ♪'}</span>
        </button>

        <button
          type="button"
          data-testid="companion-water-btn"
          onClick={() => triggerWaterPlay('splash')}
          className="min-h-[42px] rounded-2xl glass-subtle px-2 py-2 flex items-center justify-center gap-1 font-bold text-cyan-700 dark:text-cyan-300 hover:bg-cyan-50/80 dark:hover:bg-cyan-950/40 transition-colors cursor-pointer whitespace-nowrap"
        >
          <Droplets className="w-3.5 h-3.5 shrink-0" />
          <span>{isEn ? 'Water 💧' : 'الماء 💧'}</span>
        </button>
      </div>

      {/* Wameed Expressive Stage Actions */}
      <div className="flex flex-wrap items-center gap-1.5" data-testid="wameed-stage-actions">
        {(
          [
            { mood: 'sparks' as FlameCharacterState, ar: 'يرمي شرارات ✦', en: 'Throw Sparks ✦' },
            { mood: 'flip' as FlameCharacterState, ar: 'يتشقلب 🌀', en: 'Do a Flip 🌀' },
            { mood: 'humming' as FlameCharacterState, ar: 'يدندن ♪', en: 'Hum ♪' },
            { mood: 'story' as FlameCharacterState, ar: 'يحكي شرارة ✨', en: 'Spark Story ✨' },
            { mood: 'angry' as FlameCharacterState, ar: 'وضع الغضب 😠', en: 'Angry Mode 😠' },
          ] as const
        ).map((item) => (
          <button
            key={item.mood}
            type="button"
            data-testid={`wameed-action-${item.mood}`}
            onClick={() => onMoodTrigger?.(item.mood)}
            className="rounded-xl glass-subtle border border-slate-200/70 dark:border-white/10 px-2.5 py-1.5 text-[10px] font-bold text-slate-700 dark:text-slate-200 hover:border-sky-400 cursor-pointer whitespace-nowrap"
          >
            {isEn ? item.en : item.ar}
          </button>
        ))}
      </div>

      {/* Mini-Games Card */}
      <div className="rounded-2xl glass-subtle border border-slate-200/70 dark:border-white/10 p-3 space-y-3">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-1.5 font-bold text-slate-800 dark:text-slate-100">
            <Gamepad2 className="w-4 h-4" style={{ color: accentColor }} />
            <span>
              {isEn ? `Play with ${companionName}` : `ألعاب وتفاعلات ${companionName}`}
            </span>
          </div>
          {nick && (
            <span className="text-[10px] font-semibold text-slate-500 dark:text-slate-400 truncate max-w-[110px]">
              {nick}
            </span>
          )}
        </div>

        <div className="grid grid-cols-4 sm:grid-cols-7 gap-1">
          {gameTabs.map((tab) => {
            const active = activeGame === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                data-testid={`minigame-tab-${tab.id}`}
                onClick={() => handleSelectGame(tab.id)}
                className={`py-1.5 px-1 rounded-xl text-[10px] font-bold transition-colors cursor-pointer whitespace-nowrap truncate ${
                  active
                    ? 'text-white shadow-xs'
                    : 'bg-white/70 dark:bg-slate-800/80 text-slate-700 dark:text-slate-300 hover:opacity-90'
                }`}
                style={active ? { backgroundColor: accentColor } : undefined}
              >
                {tab.label}
              </button>
            );
          })}
        </div>

        {activeGame === 'ball' && (
          <div className="space-y-2.5" data-testid="ball-minigame-panel">
            <div className="flex items-center justify-between text-[11px] font-mono-num">
              <span className="font-bold text-slate-700 dark:text-slate-200">
                {isEn ? `Bounces: ${ballScore}` : `اللمسات: ${ballScore}`}
              </span>
              <span className="text-slate-500 dark:text-slate-400">
                {isEn ? `Best: ${ballBest}` : `الأعلى: ${ballBest}`}
              </span>
            </div>
            <div className="relative h-36 rounded-xl bg-gradient-to-b from-sky-950/90 to-slate-950 border border-sky-500/30 overflow-hidden">
              {ballTrail.map((pt, i) => (
                <span
                  key={i}
                  style={{
                    left: `${pt.x}%`,
                    top: `${pt.y}%`,
                    opacity: (i + 1) / (ballTrail.length + 2),
                    transform: 'translate(-50%, -50%)',
                  }}
                  className="absolute w-2 h-2 rounded-full bg-sky-300/60 pointer-events-none"
                />
              ))}
              <button
                type="button"
                data-testid="ball-kick-btn"
                onClick={kickBall}
                style={{
                  left: `${ballPos.x}%`,
                  top: `${ballPos.y}%`,
                  transform: 'translate(-50%, -50%)',
                  transition: 'left 0.35s cubic-bezier(0.22, 1, 0.36, 1), top 0.35s cubic-bezier(0.22, 1, 0.36, 1)',
                }}
                aria-label={isEn ? 'Bounce Ball' : 'اركل الكرة'}
                className="absolute w-10 h-10 rounded-full flex items-center justify-center text-xl shadow-lg bg-white/15 hover:scale-110 active:scale-90 cursor-pointer border border-white/30"
              >
                ⚽
              </button>
              <div className="absolute bottom-2 inset-x-0 flex items-center justify-center gap-2 pointer-events-none">
                <span className="text-[10px] font-bold text-sky-200/80">
                  {isEn ? 'Tap the ball to pass & juggle with Wameed!' : 'اضغط الكرة للتمرير واللعب مع وميض!'}
                </span>
              </div>
            </div>
          </div>
        )}

        {activeGame === 'rps' && (
          <div className="space-y-2.5">
            <p className="text-[11px] text-slate-600 dark:text-slate-300 text-center">
              {isEn ? 'Pick a move for a quick match!' : 'اختر حركتك لهذه الجولة السريعة!'}
            </p>
            <div className="grid grid-cols-3 gap-2">
              {(['rock', 'paper', 'scissors'] as RpsMove[]).map((move) => (
                <button
                  key={move}
                  type="button"
                  data-testid={`rps-move-${move}`}
                  onClick={() => playRps(move)}
                  className="min-h-[44px] rounded-xl glass-subtle hover:border-sky-400 px-2 py-2 flex flex-col items-center justify-center gap-0.5 font-bold text-slate-800 dark:text-slate-100 cursor-pointer"
                >
                  <span className="text-base">{RPS_LABELS[move].emoji}</span>
                  <span className="text-[10px]">{isEn ? RPS_LABELS[move].en : RPS_LABELS[move].ar}</span>
                </button>
              ))}
            </div>
            {rpsResult && (
              <div className="rounded-xl bg-slate-100/80 dark:bg-slate-800/80 p-2.5 text-center space-y-1.5">
                <p className="font-bold text-slate-800 dark:text-slate-100">
                  {RPS_LABELS[rpsResult.player].emoji} {isEn ? 'vs' : 'ضد'} {RPS_LABELS[rpsResult.bot].emoji}
                  {' · '}
                  <span
                    className={
                      rpsResult.outcome === 'win'
                        ? 'text-emerald-600 dark:text-emerald-400'
                        : rpsResult.outcome === 'draw'
                        ? 'text-amber-600 dark:text-amber-400'
                        : 'text-rose-600 dark:text-rose-400'
                    }
                  >
                    {rpsResult.outcome === 'win'
                      ? isEn
                        ? 'You won!'
                        : 'فزت!'
                      : rpsResult.outcome === 'draw'
                      ? isEn
                        ? 'Draw!'
                        : 'تعادل!'
                      : isEn
                      ? `${companionName} won!`
                      : `فاز ${companionName}!`}
                  </span>
                </p>
                <div className="flex items-center justify-between gap-2 pt-0.5">
                  <p className="text-[10px] font-mono-num text-slate-500 dark:text-slate-400">
                    {isEn
                      ? `W:${rpsScore.wins} · D:${rpsScore.draws} · L:${rpsScore.losses}`
                      : `فوز:${rpsScore.wins} · تعادل:${rpsScore.draws} · خسارة:${rpsScore.losses}`}
                  </p>
                  <button
                    type="button"
                    data-testid="rps-another-round-btn"
                    onClick={resetRpsRound}
                    className="inline-flex items-center gap-1 rounded-lg glass-subtle px-2.5 py-1 text-[10px] font-bold text-sky-600 dark:text-sky-300 cursor-pointer"
                  >
                    <RefreshCw className="w-3 h-3" />
                    <span>{isEn ? 'Another Round' : 'جولة أخرى'}</span>
                  </button>
                </div>
              </div>
            )}
          </div>
        )}

        {activeGame === 'which_hand' && (
          <div className="space-y-2.5">
            <p className="text-[11px] text-slate-600 dark:text-slate-300 text-center">
              {isEn
                ? `${companionName} hid a golden spark. Which hand?`
                : `أخفى ${companionName} شرارة ذهبية.. في أي يد تتوقعها؟`}
            </p>
            <div className="grid grid-cols-2 gap-2">
              {(['left', 'right'] as const).map((side) => {
                const revealed = handGuess !== null;
                const isWinnerSide = revealed && side === handSecret;
                const isWrongPick = revealed && handGuess === side && side !== handSecret;
                return (
                  <button
                    key={side}
                    type="button"
                    data-testid={`which-hand-${side}`}
                    onClick={() => guessHand(side)}
                    disabled={revealed}
                    className={`min-h-[48px] rounded-xl px-3 py-2 font-bold border transition-all cursor-pointer flex items-center justify-center gap-1.5 ${
                      isWinnerSide
                        ? 'bg-emerald-500/20 border-emerald-500 text-emerald-700 dark:text-emerald-300'
                        : isWrongPick
                        ? 'bg-rose-500/15 border-rose-400 text-rose-700 dark:text-rose-300'
                        : 'glass-subtle text-slate-800 dark:text-slate-100'
                    }`}
                  >
                    <span>{isWinnerSide ? '✨' : '🤚'}</span>
                    <span>
                      {side === 'left'
                        ? isEn
                          ? 'Left Hand'
                          : 'اليد اليسرى'
                        : isEn
                        ? 'Right Hand'
                        : 'اليد اليمنى'}
                    </span>
                  </button>
                );
              })}
            </div>
            {handGuess !== null && (
              <div className="flex items-center justify-between gap-2 pt-1">
                <span className="text-[11px] font-bold text-slate-700 dark:text-slate-200">
                  {handGuess === handSecret
                    ? isEn
                      ? 'Spot on! You found it!'
                      : 'ممتاز! وجدتها فوراً!'
                    : isEn
                    ? 'Close! Try another round.'
                    : 'كادت تضبط! جرّب جولة جديدة.'}
                </span>
                <button
                  type="button"
                  onClick={resetHand}
                  className="inline-flex items-center gap-1 rounded-lg glass-subtle px-2.5 py-1 text-[10px] font-bold text-sky-600 dark:text-sky-300 cursor-pointer"
                >
                  <RefreshCw className="w-3 h-3" />
                  <span>{isEn ? 'Another Round' : 'جولة أخرى'}</span>
                </button>
              </div>
            )}
          </div>
        )}

        {activeGame === 'catch_sparks' && (
          <div className="space-y-2.5">
            <div className="flex items-center justify-between text-[11px] font-mono-num">
              <span className="font-bold text-slate-700 dark:text-slate-200">
                {isEn ? `Score: ${sparksScore}` : `النقاط: ${sparksScore}`}
              </span>
              <span className="text-slate-500 dark:text-slate-400">
                {sparksActive
                  ? isEn
                    ? `${sparksTimeLeft}s left`
                    : `متبقي ${sparksTimeLeft}ث`
                  : isEn
                  ? `Best: ${sparksBest}`
                  : `أفضل رقم: ${sparksBest}`}
              </span>
            </div>
            <div className="relative h-36 rounded-xl bg-slate-900/90 dark:bg-slate-950 border border-slate-700/60 overflow-hidden">
              {!sparksActive ? (
                <div className="absolute inset-0 flex flex-col items-center justify-center gap-2 p-3 text-center">
                  <p className="text-[11px] text-slate-200">
                    {isEn
                      ? 'Tap as many sparks as possible in 10 seconds!'
                      : 'التقط أكبر عدد من الشرارات خلال 10 ثوانٍ!'}
                  </p>
                  <button
                    type="button"
                    data-testid="start-sparks-game-btn"
                    onClick={startSparksGame}
                    className="rounded-xl px-4 py-2 text-xs font-bold text-white shadow-sm cursor-pointer"
                    style={{ backgroundColor: accentColor }}
                  >
                    {sparksBest > 0 ? (isEn ? 'Another Round' : 'جولة أخرى') : isEn ? 'Start!' : 'ابدأ التحدي'}
                  </button>
                </div>
              ) : (
                sparkTargets.map((target) => (
                  <button
                    key={target.id}
                    type="button"
                    onClick={() => hitSpark(target.id)}
                    style={{ left: `${target.x}%`, top: `${target.y}%`, transform: 'translate(-50%, -50%)' }}
                    aria-label="Spark"
                    className="absolute w-9 h-9 rounded-full flex items-center justify-center text-amber-300 bg-amber-400/20 hover:scale-110 active:scale-90 transition-transform cursor-pointer"
                  >
                    <Sparkles className="w-5 h-5" />
                  </button>
                ))
              )}
            </div>
          </div>
        )}

        {activeGame === 'peekaboo' && (
          <div className="space-y-2.5">
            <p className="text-[11px] text-slate-600 dark:text-slate-300 text-center">
              {isEn
                ? `Where is ${companionName} hiding right now?`
                : `أين يختبئ ${companionName} الآن؟ ؟`}
            </p>
            <div className="grid grid-cols-3 gap-2">
              {[0, 1, 2].map((idx) => {
                const revealed = peekPick !== null;
                const found = revealed && idx === peekSpot;
                const pickedWrong = revealed && peekPick === idx && idx !== peekSpot;
                return (
                  <button
                    key={idx}
                    type="button"
                    data-testid={`peekaboo-box-${idx}`}
                    onClick={() => pickPeekaboo(idx)}
                    disabled={revealed}
                    className={`min-h-[48px] rounded-xl px-2 py-2 font-bold border transition-all cursor-pointer flex flex-col items-center justify-center ${
                      found
                        ? 'bg-emerald-500/20 border-emerald-500 text-emerald-700 dark:text-emerald-300'
                        : pickedWrong
                        ? 'bg-rose-500/15 border-rose-400 text-rose-700 dark:text-rose-300'
                        : 'glass-subtle text-slate-700 dark:text-slate-200'
                    }`}
                  >
                    <span className="text-base">{found ? '👀' : pickedWrong ? '💨' : '☁️'}</span>
                    <span className="text-[10px]">{found ? companionName : `#${idx + 1}`}</span>
                  </button>
                );
              })}
            </div>
            {peekPick !== null && (
              <div className="flex items-center justify-between gap-2 pt-1">
                <span className="text-[11px] font-bold text-slate-700 dark:text-slate-200">
                  {peekPick === peekSpot
                    ? isEn
                      ? `Peekaboo! You spotted ${companionName}!`
                      : `بخ! لقيت ${companionName}!`
                    : isEn
                    ? `${companionName} giggled from spot #${peekSpot + 1}!`
                    : `كان مختبئاً في الغيمة #${peekSpot + 1}!`}
                </span>
                <button
                  type="button"
                  data-testid="peekaboo-again-btn"
                  onClick={resetPeekaboo}
                  className="inline-flex items-center gap-1 rounded-lg glass-subtle px-2.5 py-1 text-[10px] font-bold text-sky-600 dark:text-sky-300 cursor-pointer"
                >
                  <RefreshCw className="w-3 h-3" />
                  <span>{isEn ? 'Hide Again' : 'اختبئ مجدداً'}</span>
                </button>
              </div>
            )}
          </div>
        )}

        {activeGame === 'dance' && (
          <div className="space-y-2.5">
            <p className="text-[11px] text-slate-600 dark:text-slate-300 text-center">
              {isEn
                ? `Pick a rhythm to make ${companionName} dance with music notes! ♪ ♫`
                : `اختر إيقاعاً ليرقص ${companionName} مع النوتات الموسيقية! ♪ ♫`}
            </p>
            <div className="grid grid-cols-3 gap-2">
              {(
                [
                  { id: 'groove' as const, ar: 'إيقاع مرح', en: 'Fun Groove', icon: '♪' },
                  { id: 'bounce' as const, ar: 'قفزة نشاط', en: 'Energy Bounce', icon: '♫' },
                  { id: 'spin' as const, ar: 'رقصة النصر', en: 'Victory Dance', icon: '🎶' },
                ] as const
              ).map((step) => (
                <button
                  key={step.id}
                  type="button"
                  data-testid={`dance-move-${step.id}`}
                  onClick={() => triggerDanceStep(step.id)}
                  className={`min-h-[46px] rounded-xl px-2 py-2 flex flex-col items-center justify-center gap-0.5 font-bold border transition-colors cursor-pointer ${
                    danceStyle === step.id && danceMovesCount > 0
                      ? 'border-violet-500 bg-violet-500/15 text-violet-700 dark:text-violet-300'
                      : 'glass-subtle text-slate-800 dark:text-slate-100'
                  }`}
                >
                  <span className="text-sm">{step.icon}</span>
                  <span className="text-[10px]">{isEn ? step.en : step.ar}</span>
                </button>
              ))}
            </div>
            {danceMovesCount > 0 && (
              <div className="rounded-xl bg-violet-500/10 border border-violet-400/30 px-3 py-2 text-center text-[11px] font-bold text-violet-700 dark:text-violet-300">
                {isEn
                  ? `${companionName} danced ${danceMovesCount} times! ♪ ♫`
                  : `رقص ${companionName} ${danceMovesCount} مرات بنشاط كامل! ♪ ♫`}
              </div>
            )}
          </div>
        )}

        {activeGame === 'water' && (
          <div className="space-y-2.5" data-testid="water-interaction-panel">
            <p className="text-[11px] text-slate-600 dark:text-slate-300 text-center">
              {isEn
                ? `Play with cool refreshing water droplets together with ${companionName}! 💧`
                : `تفاعل مع ${companionName} بقطرات الماء المنعشة والفقاعات! 💧`}
            </p>
            <div className="grid grid-cols-3 gap-2">
              {(
                [
                  { id: 'drizzle' as const, ar: 'رذاذ لطيف', en: 'Gentle Mist', icon: '🌦️' },
                  { id: 'splash' as const, ar: 'رشة منعشة', en: 'Cool Splash', icon: '💧' },
                  { id: 'bubbles' as const, ar: 'فقاعات ماء', en: 'Water Bubbles', icon: '🫧' },
                ] as const
              ).map((step) => (
                <button
                  key={step.id}
                  type="button"
                  data-testid={`water-action-${step.id}`}
                  onClick={() => triggerWaterPlay(step.id)}
                  className={`min-h-[46px] rounded-xl px-2 py-2 flex flex-col items-center justify-center gap-0.5 font-bold border transition-colors cursor-pointer ${
                    waterKind === step.id && waterSplashCount > 0
                      ? 'border-cyan-500 bg-cyan-500/15 text-cyan-700 dark:text-cyan-300'
                      : 'glass-subtle text-slate-800 dark:text-slate-100'
                  }`}
                >
                  <span className="text-sm">{step.icon}</span>
                  <span className="text-[10px]">{isEn ? step.en : step.ar}</span>
                </button>
              ))}
            </div>
            {waterSplashCount > 0 && (
              <div className="rounded-xl bg-cyan-500/10 border border-cyan-400/30 px-3 py-2 text-center text-[11px] font-bold text-cyan-700 dark:text-cyan-300">
                {isEn
                  ? `${companionName} enjoyed ${waterSplashCount} refreshing splashes! 💧`
                  : `استمتع ${companionName} بـ ${waterSplashCount} رشّات ماء منعشة! 💧`}
              </div>
            )}
          </div>
        )}
      </div>

      {/* Simple Daily Companion Quests */}
      <div className="rounded-2xl glass-subtle border border-slate-200/70 dark:border-white/10 p-3 space-y-2">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-1.5 font-bold text-slate-800 dark:text-slate-100">
            <Trophy className="w-4 h-4 text-amber-500" />
            <span>{isEn ? 'Daily Friend Quests' : 'مهام الصديق اليومية'}</span>
          </div>
          <span className="font-mono-num text-[10px] font-bold text-slate-500 dark:text-slate-400">
            {dailyTasksDone.length} / {DAILY_COMPANION_TASKS.length}
          </span>
        </div>
        <div className="space-y-1.5">
          {DAILY_COMPANION_TASKS.map((task) => {
            const done = dailyTasksDone.includes(task.id);
            return (
              <div
                key={task.id}
                className={`flex items-center justify-between gap-2 rounded-xl px-2.5 py-1.5 text-[11px] ${
                  done
                    ? 'bg-emerald-500/12 text-emerald-700 dark:text-emerald-300'
                    : 'bg-white/60 dark:bg-slate-900/50 text-slate-700 dark:text-slate-300'
                }`}
              >
                <span className={done ? 'line-through font-semibold' : ''}>
                  {isEn ? task.titleEn : task.titleAr}
                </span>
                <CheckCircle2
                  className={`w-3.5 h-3.5 shrink-0 ${
                    done ? 'text-emerald-500' : 'text-slate-300 dark:text-slate-600'
                  }`}
                />
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
};
