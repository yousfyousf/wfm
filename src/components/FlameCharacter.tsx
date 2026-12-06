import React, { useEffect, useState } from 'react';
import { motion, type Variants } from 'motion/react';

export type FlameCharacterState = 'idle' | 'hover' | 'thinking' | 'guiding' | 'success';

export interface FlameCharacterProps {
  state?: FlameCharacterState;
  size?: number;
  accentColor?: string;
  isDark?: boolean;
  reducedMotion?: boolean;
  className?: string;
  onClick?: () => void;
  showSpeechBubble?: boolean;
  speechText?: string;
}

export interface FlameColorPalette {
  outerGlow: string;
  flameOuter: string;
  flameMid: string;
  flameInner: string;
  flameCore: string;
  sparkColor: string;
  blushColor: string;
}

export function resolveFlamePalette(accentColor?: string, isDark = true): FlameColorPalette {
  const clean = (accentColor || '').toLowerCase().trim();

  // Emerald Green Theme
  if (clean.includes('10b981') || clean.includes('059669') || clean.includes('emerald') || clean.includes('0d9488')) {
    return {
      outerGlow: 'rgba(16, 185, 129, 0.45)',
      flameOuter: '#047857',
      flameMid: '#10b981',
      flameInner: '#6ee7b7',
      flameCore: '#ecfdf5',
      sparkColor: '#34d399',
      blushColor: 'rgba(251, 113, 133, 0.6)',
    };
  }

  // Violet Theme
  if (clean.includes('8b5cf6') || clean.includes('7c3aed') || clean.includes('violet') || clean.includes('a855f7')) {
    return {
      outerGlow: 'rgba(139, 92, 246, 0.45)',
      flameOuter: '#6d28d9',
      flameMid: '#8b5cf6',
      flameInner: '#c4b5fd',
      flameCore: '#f5f3ff',
      sparkColor: '#d8b4fe',
      blushColor: 'rgba(244, 114, 182, 0.65)',
    };
  }

  // Cyan / Sky / Blue Cyber Theme (Special for dark mode and royal-blue)
  if (
    clean.includes('0ea5e9') ||
    clean.includes('0284c7') ||
    clean.includes('3b82f6') ||
    clean.includes('2563eb') ||
    clean.includes('1e3a5f') ||
    clean.includes('sky') ||
    clean.includes('blue')
  ) {
    return {
      outerGlow: isDark ? 'rgba(14, 165, 233, 0.55)' : 'rgba(30, 58, 95, 0.4)',
      flameOuter: isDark ? '#0369a1' : '#1e3a5f',
      flameMid: '#0ea5e9',
      flameInner: '#7dd3fc',
      flameCore: '#f0f9ff',
      sparkColor: '#38bdf8',
      blushColor: 'rgba(244, 114, 182, 0.6)',
    };
  }

  // Amber / Solar Warm Theme (Classic Fiery Mascot)
  return {
    outerGlow: 'rgba(249, 115, 22, 0.55)',
    flameOuter: '#c2410c',
    flameMid: '#f97316',
    flameInner: '#fde047',
    flameCore: '#fffbeb',
    sparkColor: '#fbbf24',
    blushColor: 'rgba(244, 63, 94, 0.6)',
  };
}

export const FlameCharacter: React.FC<FlameCharacterProps> = ({
  state = 'idle',
  size = 56,
  accentColor,
  isDark = true,
  reducedMotion: controlledReducedMotion,
  className = '',
  onClick,
  showSpeechBubble = false,
  speechText = '',
}) => {
  const [isBlinking, setIsBlinking] = useState(false);
  const [sysReducedMotion, setSysReducedMotion] = useState(false);

  useEffect(() => {
    if (typeof window === 'undefined') return;
    const media = window.matchMedia('(prefers-reduced-motion: reduce)');
    setSysReducedMotion(media.matches);
    const handler = (e: MediaQueryListEvent) => setSysReducedMotion(e.matches);
    try {
      media.addEventListener('change', handler);
      return () => media.removeEventListener('change', handler);
    } catch {
      // legacy fallback
      media.addListener?.(handler);
      return () => media.removeListener?.(handler);
    }
  }, []);

  const prefersReduced = controlledReducedMotion ?? sysReducedMotion;
  const palette = resolveFlamePalette(accentColor, isDark);

  // Periodic natural blinking every ~3.6 seconds (when not thinking/success)
  useEffect(() => {
    if (prefersReduced || state === 'thinking' || state === 'success') return;
    const interval = setInterval(() => {
      setIsBlinking(true);
      setTimeout(() => setIsBlinking(false), 160);
    }, 3600);
    return () => clearInterval(interval);
  }, [prefersReduced, state]);

  // Dynamic animation variants based on state
  const flameVariants: Variants = {
  idle: {
      y: [0, -3, 0],
      rotate: [-1.5, 1.5, -1.5],
      scale: [1, 1.03, 1],
      transition: prefersReduced
        ? { duration: 0.1 }
        : { repeat: Infinity, duration: 2.8, ease: 'easeInOut' },
    },
    hover: {
      scale: 1.08,
      rotate: 4,
      y: -4,
      transition: { duration: 0.2, ease: 'easeOut' },
    },
    thinking: {
      rotate: [-3, 3, -3],
      y: [-2, 2, -2],
      scale: 1.04,
      transition: prefersReduced
        ? { duration: 0.1 }
        : { repeat: Infinity, duration: 1.4, ease: 'easeInOut' },
    },
    guiding: {
      rotate: -12,
      x: [0, 3, 0],
      scale: 1.06,
      transition: prefersReduced
        ? { duration: 0.1 }
        : { repeat: Infinity, duration: 1.6, ease: 'easeInOut' },
    },
    success: {
      y: [0, -10, 0, -5, 0],
      scale: [1, 1.15, 1.05, 1.1, 1],
      rotate: [0, -8, 8, -4, 0],
      transition: { duration: 0.8, ease: 'easeOut' },
    },
  };

  const uniqueId = React.useId().replace(/:/g, '');

  return (
    <div
      onClick={onClick}
      className={`relative inline-flex items-center justify-center select-none ${className}`}
      style={{ width: size, height: size }}
      role="img"
      aria-label={`المساعد الذكي - حالة ${state}`}
    >
      {/* Optional Speech Bubble */}
      {showSpeechBubble && speechText && (
        <motion.div
          initial={{ opacity: 0, y: 8, scale: 0.9 }}
          animate={{ opacity: 1, y: 0, scale: 1 }}
          exit={{ opacity: 0, y: 4, scale: 0.95 }}
          className="absolute -top-10 right-0 whitespace-nowrap bg-white dark:bg-slate-800 text-slate-800 dark:text-slate-100 text-[11px] font-bold px-2.5 py-1 rounded-xl shadow-lg border border-slate-200 dark:border-slate-700 pointer-events-none z-20 flex items-center gap-1"
        >
          <span>{speechText}</span>
          <div className="absolute -bottom-1.5 right-4 w-2.5 h-2.5 bg-white dark:bg-slate-800 border-r border-b border-slate-200 dark:border-slate-700 rotate-45 transform" />
        </motion.div>
      )}

      {/* Floating Ember Particles (Active during thinking or idle) */}
      {!prefersReduced && (state === 'idle' || state === 'thinking') && (
        <div className="absolute inset-0 pointer-events-none overflow-visible">
          <motion.div
            animate={{ y: [-2, -26], opacity: [0, 0.9, 0], x: [0, 4, 8] }}
            transition={{ repeat: Infinity, duration: 2.2, delay: 0.2 }}
            className="absolute top-2 left-3 w-1.5 h-1.5 rounded-full"
            style={{ backgroundColor: palette.sparkColor }}
          />
          <motion.div
            animate={{ y: [0, -30], opacity: [0, 0.85, 0], x: [0, -5, -3] }}
            transition={{ repeat: Infinity, duration: 2.6, delay: 1.1 }}
            className="absolute top-1 right-3 w-1.5 h-1.5 rounded-full"
            style={{ backgroundColor: palette.flameInner }}
          />
        </div>
      )}

      {/* Guiding Beacon Pointer Flash */}
      {!prefersReduced && state === 'guiding' && (
        <motion.div
          animate={{ scale: [1, 1.8, 1], opacity: [0.3, 0.9, 0.3] }}
          transition={{ repeat: Infinity, duration: 1.2 }}
          className="absolute -top-2 -right-2 w-6 h-6 rounded-full blur-[2px] pointer-events-none"
          style={{ backgroundColor: palette.sparkColor }}
        />
      )}

      {/* Success Celebration Stars */}
      {!prefersReduced && state === 'success' && (
        <div className="absolute -inset-2 pointer-events-none flex items-center justify-center">
          <motion.span
            animate={{ scale: [0, 1.3, 0], rotate: [0, 90], y: [-5, -22] }}
            transition={{ duration: 0.9, ease: 'easeOut' }}
            className="absolute text-amber-300 font-bold text-sm"
          >
            ✦
          </motion.span>
          <motion.span
            animate={{ scale: [0, 1.2, 0], rotate: [0, -90], x: [-15, -24], y: [-2, -10] }}
            transition={{ duration: 0.8, delay: 0.1, ease: 'easeOut' }}
            className="absolute text-yellow-300 font-bold text-xs"
          >
            ★
          </motion.span>
          <motion.span
            animate={{ scale: [0, 1.2, 0], rotate: [0, 120], x: [15, 24], y: [-2, -10] }}
            transition={{ duration: 0.8, delay: 0.15, ease: 'easeOut' }}
            className="absolute text-amber-200 font-bold text-xs"
          >
            ★
          </motion.span>
        </div>
      )}

      {/* Main Animated SVG Flame Creature */}
      <motion.svg
        viewBox="0 0 120 120"
        className="w-full h-full overflow-visible filter drop-shadow-md"
        variants={flameVariants}
        animate={state}
      >
        <defs>
          {/* Outer Flame Gradient */}
          <linearGradient id={`flameOuter-${uniqueId}`} x1="0%" y1="100%" x2="0%" y2="0%">
            <stop offset="0%" stopColor={palette.flameOuter} />
            <stop offset="60%" stopColor={palette.flameMid} />
            <stop offset="100%" stopColor={palette.flameInner} />
          </linearGradient>

          {/* Inner Radiant Core Gradient */}
          <radialGradient id={`flameCore-${uniqueId}`} cx="50%" cy="65%" r="45%">
            <stop offset="0%" stopColor={palette.flameCore} />
            <stop offset="40%" stopColor={palette.flameInner} />
            <stop offset="100%" stopColor={palette.flameMid} stopOpacity="0.85" />
          </radialGradient>

          {/* Soft Aura Glow Filter */}
          <filter id={`flameGlow-${uniqueId}`} x="-20%" y="-20%" width="140%" height="140%">
            <feGaussianBlur stdDeviation="3.5" result="blur" />
            <feComposite in="SourceGraphic" in2="blur" operator="over" />
          </filter>
        </defs>

        {/* Dynamic Aura Glow Backdrop */}
        <circle
          cx="60"
          cy="66"
          r="42"
          fill={palette.outerGlow}
          filter={`url(#flameGlow-${uniqueId})`}
          className="transition-colors duration-300"
        />

        {/* Outer Flame Body (Lively stylized droplet with curved flickers) */}
        <path
          d="M 60 14
             C 63 26 73 35 78 44
             C 84 52 94 58 94 74
             C 94 92 78 106 60 106
             C 42 106 26 92 26 74
             C 26 58 36 50 42 42
             C 47 34 56 24 60 14 Z"
          fill={`url(#flameOuter-${uniqueId})`}
        />

        {/* Dynamic Tip Flicker Crest */}
        <path
          d="M 60 14
             C 66 28 80 40 82 56
             C 77 52 70 54 66 50
             C 60 38 64 24 60 14 Z"
          fill={palette.flameInner}
          opacity="0.8"
        />

        {/* Inner Heart / Belly Layer */}
        <path
          d="M 60 38
             C 62 48 76 56 76 75
             C 76 87 68 96 60 96
             C 52 96 44 87 44 75
             C 44 56 58 48 60 38 Z"
          fill={`url(#flameCore-${uniqueId})`}
        />

        {/* Cute Anime Blush Marks */}
        <ellipse cx="43" cy="74" rx="4.5" ry="2.5" fill={palette.blushColor} />
        <ellipse cx="77" cy="74" rx="4.5" ry="2.5" fill={palette.blushColor} />

        {/* FACIAL EXPRESSIONS */}
        {state === 'success' ? (
          /* Joyful Curved Anime Eyes (^ ^) */
          <g stroke="#0f172a" strokeWidth="3" strokeLinecap="round" fill="none">
            <path d="M 44 68 Q 50 60 56 68" />
            <path d="M 64 68 Q 70 60 76 68" />
            {/* Happy Open Beaming Smile */}
            <path d="M 52 76 Q 60 86 68 76 Z" fill="#e11d48" stroke="#0f172a" strokeWidth="1.5" />
          </g>
        ) : (
          /* Expressive Manga Anime Eyes with Specular Highlights */
          <g>
            {/* Left Eye */}
            <g
              style={{
                transformOrigin: '50px 68px',
                transform: isBlinking ? 'scaleY(0.12)' : 'scaleY(1)',
                transition: 'transform 0.12s ease',
              }}
            >
              <ellipse
                cx={state === 'guiding' ? '52' : state === 'thinking' ? '49' : '50'}
                cy={state === 'thinking' ? '66' : '68'}
                rx="5"
                ry="6.5"
                fill="#0f172a"
              />
              {/* Pupil primary highlight */}
              <circle
                cx={state === 'guiding' ? '53.5' : state === 'thinking' ? '50' : '51.5'}
                cy={state === 'thinking' ? '64.5' : '66'}
                r="2"
                fill="#ffffff"
              />
              {/* Secondary micro sparkle */}
              <circle
                cx={state === 'guiding' ? '51' : '48.5'}
                cy={state === 'thinking' ? '68' : '70'}
                r="1"
                fill="#ffffff"
              />
            </g>

            {/* Right Eye */}
            <g
              style={{
                transformOrigin: '70px 68px',
                transform: isBlinking ? 'scaleY(0.12)' : 'scaleY(1)',
                transition: 'transform 0.12s ease',
              }}
            >
              <ellipse
                cx={state === 'guiding' ? '72' : state === 'thinking' ? '69' : '70'}
                cy={state === 'thinking' ? '66' : '68'}
                rx="5"
                ry="6.5"
                fill="#0f172a"
              />
              {/* Pupil primary highlight */}
              <circle
                cx={state === 'guiding' ? '73.5' : state === 'thinking' ? '70' : '71.5'}
                cy={state === 'thinking' ? '64.5' : '66'}
                r="2"
                fill="#ffffff"
              />
              {/* Secondary micro sparkle */}
              <circle
                cx={state === 'guiding' ? '71' : '68.5'}
                cy={state === 'thinking' ? '68' : '70'}
                r="1"
                fill="#ffffff"
              />
            </g>

            {/* Mouth Expressions */}
            {state === 'thinking' ? (
              /* Thoughtful Small 'o' Mouth */
              <circle cx="60" cy="78" r="3" fill="#0f172a" />
            ) : state === 'hover' ? (
              /* Wide Friendly Smile */
              <path
                d="M 52 75 Q 60 83 68 75"
                fill="none"
                stroke="#0f172a"
                strokeWidth="2.5"
                strokeLinecap="round"
              />
            ) : state === 'guiding' ? (
              /* Confident Guiding Smile */
              <path
                d="M 53 76 Q 61 81 68 75"
                fill="none"
                stroke="#0f172a"
                strokeWidth="2.2"
                strokeLinecap="round"
              />
            ) : (
              /* Calm Idle Smile */
              <path
                d="M 54 76 Q 60 80 66 76"
                fill="none"
                stroke="#0f172a"
                strokeWidth="2"
                strokeLinecap="round"
              />
            )}
          </g>
        )}

        {/* Guiding Arm / Pointing Gesture Tip */}
        {state === 'guiding' && (
          <g>
            <path
              d="M 84 76 C 96 72 106 64 112 56"
              fill="none"
              stroke={palette.flameInner}
              strokeWidth="5"
              strokeLinecap="round"
            />
            <circle cx="112" cy="56" r="3.5" fill="#ffffff" />
          </g>
        )}
      </motion.svg>
    </div>
  );
};
