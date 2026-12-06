import React, { useEffect, useState } from 'react';
import { AnimatePresence, motion, type Variants } from 'motion/react';
import { SupportedLanguage } from '../utils/i18n';
import { BuiltInCharacterId } from '../utils/companionConfig';

export type FlameCharacterState =
  | 'idle'
  | 'hover'
  | 'thinking'
  | 'guiding'
  | 'success'
  | 'sleeping'
  | 'playing'
  | 'bored';

export interface FlameCharacterProps {
  state?: FlameCharacterState;
  archetype?: BuiltInCharacterId;
  size?: number;
  accentColor?: string;
  isDark?: boolean;
  isDragging?: boolean;
  isAvoidingOverlay?: boolean;
  language?: SupportedLanguage;
  reducedMotion?: boolean;
  className?: string;
  onClick?: () => void;
  showSpeechBubble?: boolean;
  speechText?: string;
  bubbleAlign?: 'left' | 'right' | 'center';
  characterName?: string;
  showNameTag?: boolean;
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

function hexToRgbTuple(hex: string): [number, number, number] | null {
  const clean = hex.replace('#', '').trim();
  if (!/^[0-9a-fA-F]{6}$/.test(clean)) return null;
  return [
    parseInt(clean.slice(0, 2), 16),
    parseInt(clean.slice(2, 4), 16),
    parseInt(clean.slice(4, 6), 16),
  ];
}

function adjustHexBrightness(hex: string, factor: number): string {
  const rgb = hexToRgbTuple(hex);
  if (!rgb) return hex;
  const clampByte = (v: number) => Math.max(0, Math.min(255, Math.round(v)));
  const r = clampByte(factor >= 1 ? rgb[0] + (255 - rgb[0]) * (factor - 1) : rgb[0] * factor);
  const g = clampByte(factor >= 1 ? rgb[1] + (255 - rgb[1]) * (factor - 1) : rgb[1] * factor);
  const b = clampByte(factor >= 1 ? rgb[2] + (255 - rgb[2]) * (factor - 1) : rgb[2] * factor);
  return `#${r.toString(16).padStart(2, '0')}${g.toString(16).padStart(2, '0')}${b.toString(16).padStart(2, '0')}`;
}

export function resolveFlamePalette(accentColor?: string, isDark = true): FlameColorPalette {
  const clean = (accentColor || '').toLowerCase().trim();

  if (clean.includes('10b981') || clean.includes('059669') || clean.includes('emerald')) {
    return {
      outerGlow: 'rgba(16, 185, 129, 0.42)',
      flameOuter: '#047857',
      flameMid: '#10b981',
      flameInner: '#6ee7b7',
      flameCore: '#ecfdf5',
      sparkColor: '#34d399',
      blushColor: 'rgba(251, 113, 133, 0.55)',
    };
  }

  if (clean.includes('14b8a6') || clean.includes('0d9488') || clean.includes('teal')) {
    return {
      outerGlow: 'rgba(20, 184, 166, 0.42)',
      flameOuter: '#0f766e',
      flameMid: '#14b8a6',
      flameInner: '#5eead4',
      flameCore: '#f0fdfa',
      sparkColor: '#2dd4bf',
      blushColor: 'rgba(244, 114, 182, 0.55)',
    };
  }

  if (clean.includes('8b5cf6') || clean.includes('7c3aed') || clean.includes('violet') || clean.includes('a855f7')) {
    return {
      outerGlow: 'rgba(139, 92, 246, 0.42)',
      flameOuter: '#6d28d9',
      flameMid: '#8b5cf6',
      flameInner: '#c4b5fd',
      flameCore: '#f5f3ff',
      sparkColor: '#d8b4fe',
      blushColor: 'rgba(244, 114, 182, 0.55)',
    };
  }

  if (clean.includes('ec4899') || clean.includes('db2777') || clean.includes('rose') || clean.includes('pink')) {
    return {
      outerGlow: 'rgba(236, 72, 153, 0.44)',
      flameOuter: '#be185d',
      flameMid: '#ec4899',
      flameInner: '#f9a8d4',
      flameCore: '#fdf2f8',
      sparkColor: '#f472b6',
      blushColor: 'rgba(251, 113, 133, 0.6)',
    };
  }

  if (clean.includes('6366f1') || clean.includes('4f46e5') || clean.includes('indigo')) {
    return {
      outerGlow: 'rgba(99, 102, 241, 0.44)',
      flameOuter: '#4338ca',
      flameMid: '#6366f1',
      flameInner: '#a5b4fc',
      flameCore: '#eef2ff',
      sparkColor: '#818cf8',
      blushColor: 'rgba(244, 114, 182, 0.52)',
    };
  }

  if (
    clean.includes('f97316') ||
    clean.includes('ea580c') ||
    clean.includes('f59e0b') ||
    clean.includes('orange') ||
    clean.includes('amber')
  ) {
    return {
      outerGlow: 'rgba(249, 115, 22, 0.48)',
      flameOuter: '#c2410c',
      flameMid: '#f97316',
      flameInner: '#fde047',
      flameCore: '#fffbeb',
      sparkColor: '#fbbf24',
      blushColor: 'rgba(244, 63, 94, 0.55)',
    };
  }

  if (clean.startsWith('#')) {
    const rgb = hexToRgbTuple(clean);
    if (rgb) {
      return {
        outerGlow: `rgba(${rgb[0]}, ${rgb[1]}, ${rgb[2]}, 0.44)`,
        flameOuter: adjustHexBrightness(clean, 0.72),
        flameMid: clean,
        flameInner: adjustHexBrightness(clean, 1.48),
        flameCore: adjustHexBrightness(clean, 1.88),
        sparkColor: adjustHexBrightness(clean, 1.35),
        blushColor: 'rgba(244, 114, 182, 0.55)',
      };
    }
  }

  if (
    isDark ||
    clean.includes('0ea5e9') ||
    clean.includes('0284c7') ||
    clean.includes('3b82f6') ||
    clean.includes('2563eb') ||
    clean.includes('1e3a5f') ||
    clean.includes('sky') ||
    clean.includes('blue')
  ) {
    return {
      outerGlow: isDark ? 'rgba(14, 165, 233, 0.46)' : 'rgba(30, 58, 95, 0.34)',
      flameOuter: isDark ? '#0369a1' : '#1e3a5f',
      flameMid: '#0ea5e9',
      flameInner: '#7dd3fc',
      flameCore: '#f0f9ff',
      sparkColor: '#38bdf8',
      blushColor: 'rgba(244, 114, 182, 0.55)',
    };
  }

  return {
    outerGlow: 'rgba(249, 115, 22, 0.48)',
    flameOuter: '#c2410c',
    flameMid: '#f97316',
    flameInner: '#fde047',
    flameCore: '#fffbeb',
    sparkColor: '#fbbf24',
    blushColor: 'rgba(244, 63, 94, 0.55)',
  };
}

function CharacterFace({
  state,
  isBlinking,
  cxLeft = 50,
  cxRight = 70,
  cy = 68,
}: {
  state: FlameCharacterState;
  isBlinking: boolean;
  cxLeft?: number;
  cxRight?: number;
  cy?: number;
}) {
  if (state === 'sleeping') {
    return (
      <g stroke="#0f172a" strokeWidth="2.6" strokeLinecap="round" fill="none">
        <path d={`M ${cxLeft - 5} ${cy} Q ${cxLeft} ${cy + 5} ${cxLeft + 5} ${cy}`} />
        <path d={`M ${cxRight - 5} ${cy} Q ${cxRight} ${cy + 5} ${cxRight + 5} ${cy}`} />
        <circle cx={(cxLeft + cxRight) / 2} cy={cy + 9} r="2.1" fill="#0f172a" />
      </g>
    );
  }

  if (state === 'success' || state === 'playing') {
    return (
      <g stroke="#0f172a" strokeWidth="2.8" strokeLinecap="round" fill="none">
        <path d={`M ${cxLeft - 5.5} ${cy} Q ${cxLeft} ${cy - 7} ${cxLeft + 5.5} ${cy}`} />
        <path d={`M ${cxRight - 5.5} ${cy} Q ${cxRight} ${cy - 7} ${cxRight + 5.5} ${cy}`} />
        <path
          d={`M ${(cxLeft + cxRight) / 2 - 7.5} ${cy + 7} Q ${(cxLeft + cxRight) / 2} ${cy + 16} ${(cxLeft + cxRight) / 2 + 7.5} ${cy + 7} Z`}
          fill="#e11d48"
          stroke="#0f172a"
          strokeWidth="1.4"
        />
      </g>
    );
  }

  if (state === 'bored') {
    return (
      <g>
        <ellipse cx={cxLeft} cy={cy + 1} rx="4.5" ry="3.2" fill="#0f172a" />
        <line
          x1={cxLeft - 5.5}
          y1={cy - 2.2}
          x2={cxLeft + 5.5}
          y2={cy - 2.2}
          stroke="#0f172a"
          strokeWidth="2.2"
          strokeLinecap="round"
        />
        <ellipse cx={cxRight} cy={cy + 1} rx="4.5" ry="3.2" fill="#0f172a" />
        <line
          x1={cxRight - 5.5}
          y1={cy - 2.2}
          x2={cxRight + 5.5}
          y2={cy - 2.2}
          stroke="#0f172a"
          strokeWidth="2.2"
          strokeLinecap="round"
        />
        <line
          x1={(cxLeft + cxRight) / 2 - 5}
          y1={cy + 9}
          x2={(cxLeft + cxRight) / 2 + 5}
          y2={cy + 9.8}
          stroke="#0f172a"
          strokeWidth="2.2"
          strokeLinecap="round"
        />
      </g>
    );
  }

  const eyeShiftX = state === 'guiding' ? 2 : state === 'thinking' ? -1 : 0;
  const eyeShiftY = state === 'thinking' ? -2 : 0;

  return (
    <g>
      <g
        style={{
          transformOrigin: `${cxLeft}px ${cy}px`,
          transform: isBlinking ? 'scaleY(0.12)' : 'scaleY(1)',
          transition: 'transform 0.12s ease',
        }}
      >
        <ellipse cx={cxLeft + eyeShiftX} cy={cy + eyeShiftY} rx="4.6" ry="6" fill="#0f172a" />
        <circle cx={cxLeft + eyeShiftX + 1.5} cy={cy + eyeShiftY - 1.8} r="1.9" fill="#ffffff" />
        <circle cx={cxLeft + eyeShiftX - 1.2} cy={cy + eyeShiftY + 1.8} r="0.95" fill="#ffffff" />
      </g>

      <g
        style={{
          transformOrigin: `${cxRight}px ${cy}px`,
          transform: isBlinking ? 'scaleY(0.12)' : 'scaleY(1)',
          transition: 'transform 0.12s ease',
        }}
      >
        <ellipse cx={cxRight + eyeShiftX} cy={cy + eyeShiftY} rx="4.6" ry="6" fill="#0f172a" />
        <circle cx={cxRight + eyeShiftX + 1.5} cy={cy + eyeShiftY - 1.8} r="1.9" fill="#ffffff" />
        <circle cx={cxRight + eyeShiftX - 1.2} cy={cy + eyeShiftY + 1.8} r="0.95" fill="#ffffff" />
      </g>

      {state === 'thinking' ? (
        <circle cx={(cxLeft + cxRight) / 2} cy={cy + 10} r="2.7" fill="#0f172a" />
      ) : state === 'hover' ? (
        <path
          d={`M ${(cxLeft + cxRight) / 2 - 7.5} ${cy + 7} Q ${(cxLeft + cxRight) / 2} ${cy + 14.5} ${(cxLeft + cxRight) / 2 + 7.5} ${cy + 7}`}
          fill="none"
          stroke="#0f172a"
          strokeWidth="2.4"
          strokeLinecap="round"
        />
      ) : state === 'guiding' ? (
        <path
          d={`M ${(cxLeft + cxRight) / 2 - 6.5} ${cy + 8} Q ${(cxLeft + cxRight) / 2 + 1} ${cy + 13} ${(cxLeft + cxRight) / 2 + 7.5} ${cy + 7}`}
          fill="none"
          stroke="#0f172a"
          strokeWidth="2.2"
          strokeLinecap="round"
        />
      ) : (
        <path
          d={`M ${(cxLeft + cxRight) / 2 - 5.5} ${cy + 8} Q ${(cxLeft + cxRight) / 2} ${cy + 12} ${(cxLeft + cxRight) / 2 + 5.5} ${cy + 8}`}
          fill="none"
          stroke="#0f172a"
          strokeWidth="2"
          strokeLinecap="round"
        />
      )}
    </g>
  );
}

export const FlameCharacter: React.FC<FlameCharacterProps> = ({
  state = 'idle',
  archetype = 'wameed',
  size = 62,
  accentColor,
  isDark = true,
  isDragging = false,
  isAvoidingOverlay = false,
  language = 'ar',
  reducedMotion: controlledReducedMotion,
  className = '',
  onClick,
  showSpeechBubble = false,
  speechText = '',
  bubbleAlign = 'right',
  characterName,
  showNameTag = false,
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
      media.addListener?.(handler);
      return () => media.removeListener?.(handler);
    }
  }, []);

  const prefersReduced = controlledReducedMotion ?? sysReducedMotion;
  const palette = resolveFlamePalette(accentColor, isDark);

  useEffect(() => {
    if (
      prefersReduced ||
      state === 'thinking' ||
      state === 'success' ||
      state === 'sleeping' ||
      state === 'bored'
    ) {
      return;
    }
    let blinkTimeout: ReturnType<typeof setTimeout> | null = null;
    const interval = setInterval(() => {
      setIsBlinking(true);
      blinkTimeout = setTimeout(() => setIsBlinking(false), 160);
    }, 3600);
    return () => {
      clearInterval(interval);
      if (blinkTimeout) clearTimeout(blinkTimeout);
    };
  }, [prefersReduced, state]);

  const calmScale = isAvoidingOverlay ? 0.86 : archetype === 'sukoon' ? 0.96 : 1;

  const characterVariants: Variants = {
    idle: {
      y: isAvoidingOverlay || prefersReduced ? 0 : archetype === 'sukoon' ? [0, -2.5, 0] : [0, -4, 0],
      rotate: isDragging
        ? [7, 11, 7]
        : isAvoidingOverlay || prefersReduced
        ? 0
        : archetype === 'sharara'
        ? [-3.5, 3.5, -3.5]
        : archetype === 'sukoon'
        ? [-0.8, 0.8, -0.8]
        : [-1.8, 1.8, -1.8],
      scale: isDragging ? 1.08 : calmScale,
      transition:
        prefersReduced || isAvoidingOverlay
          ? { duration: 0.2 }
          : {
              repeat: Infinity,
              duration: archetype === 'sharara' ? 1.9 : archetype === 'sukoon' ? 3.8 : 2.8,
              ease: 'easeInOut',
            },
    },
    hover: {
      scale: isDragging ? 1.1 : 1.08,
      rotate: isDragging ? 9 : 3,
      y: -4,
      transition: { duration: 0.18, ease: 'easeOut' },
    },
    thinking: {
      rotate: prefersReduced ? 0 : [-4, 4, -4],
      y: prefersReduced ? 0 : [-2, 2, -2],
      scale: 1.04,
      transition: prefersReduced
        ? { duration: 0.1 }
        : { repeat: Infinity, duration: 1.3, ease: 'easeInOut' },
    },
    guiding: {
      rotate: prefersReduced ? -4 : [-8, -3, -8],
      x: prefersReduced ? 0 : [0, 3, 0],
      scale: 1.06,
      transition: prefersReduced
        ? { duration: 0.1 }
        : { repeat: Infinity, duration: 1.4, ease: 'easeInOut' },
    },
    success: {
      y: prefersReduced ? 0 : [0, -10, 0, -4, 0],
      scale: prefersReduced ? 1.05 : [1, 1.12, 1.04, 1.08, 1],
      rotate: prefersReduced ? 0 : [0, -6, 6, -3, 0],
      transition: { duration: 0.75, ease: 'easeOut' },
    },
    playing: {
      y: prefersReduced ? 0 : [0, -8, 0, -5, 0],
      rotate: prefersReduced ? 0 : [-5, 5, -5],
      scale: 1.06,
      transition: prefersReduced
        ? { duration: 0.1 }
        : { repeat: Infinity, duration: 1.4, ease: 'easeInOut' },
    },
    bored: {
      y: prefersReduced ? 0 : [0, 2, 0],
      rotate: prefersReduced ? 0 : [-2.5, 0, -2.5],
      scale: 0.96,
      transition: prefersReduced
        ? { duration: 0.1 }
        : { repeat: Infinity, duration: 4.2, ease: 'easeInOut' },
    },
    sleeping: {
      y: prefersReduced ? 0 : [0, 2.5, 0],
      rotate: isAvoidingOverlay || prefersReduced ? 0 : [-1, 1, -1],
      scale: 0.94,
      transition: prefersReduced
        ? { duration: 0.2 }
        : { repeat: Infinity, duration: 4.6, ease: 'easeInOut' },
    },
  };

  const uniqueId = React.useId().replace(/:/g, '');
  const bubblePosClass =
    bubbleAlign === 'left'
      ? 'left-0'
      : bubbleAlign === 'center'
      ? 'left-1/2 -translate-x-1/2'
      : 'right-0';

  const ariaLabel =
    language === 'en'
      ? `${characterName || 'Companion'} (${archetype}, ${state})`
      : `${characterName || 'الرفيق التفاعلي'} (${archetype}, ${state})`;

  return (
    <div
      onClick={onClick}
      className={`relative inline-flex items-center justify-center select-none transition-opacity duration-300 ${
        isAvoidingOverlay ? 'opacity-70' : 'opacity-100'
      } ${className}`}
      style={{ width: size, height: size }}
      role="img"
      aria-label={ariaLabel}
    >
      {/* Contextual Viewport-Safe Speech Bubble */}
      {showSpeechBubble && speechText && !isAvoidingOverlay && (
        <motion.div
          initial={{ opacity: 0, y: 6, scale: 0.94 }}
          animate={{ opacity: 1, y: 0, scale: 1 }}
          exit={{ opacity: 0, y: 4, scale: 0.95 }}
          className={`absolute -top-11 ${bubblePosClass} max-w-[235px] whitespace-nowrap truncate bg-white/95 dark:bg-slate-800/95 backdrop-blur-md text-slate-800 dark:text-slate-100 text-[11px] font-bold px-3 py-1.5 rounded-2xl shadow-xl border border-slate-200/80 dark:border-slate-700/80 pointer-events-none z-30 flex items-center gap-1`}
        >
          <span className="truncate">{speechText}</span>
        </motion.div>
      )}

      {/* Ground Contact Shadow */}
      <div
        className="absolute -bottom-1 left-1/2 -translate-x-1/2 w-7 h-1.5 rounded-full blur-[4px] opacity-45 pointer-events-none"
        style={{ backgroundColor: palette.outerGlow }}
      />

      {/* Sleeping Zzz particles */}
      {!prefersReduced && state === 'sleeping' && !isAvoidingOverlay && (
        <div className="absolute -top-2 right-0 pointer-events-none">
          <motion.span
            animate={{ y: [2, -16], opacity: [0, 0.95, 0], x: [0, 4] }}
            transition={{ repeat: Infinity, duration: 2.8, ease: 'easeOut' }}
            className="text-[11px] font-extrabold font-mono"
            style={{ color: palette.flameInner }}
          >
            Z
          </motion.span>
          <motion.span
            animate={{ y: [0, -12], opacity: [0, 0.85, 0], x: [-5, 0] }}
            transition={{ repeat: Infinity, duration: 2.8, delay: 1.2, ease: 'easeOut' }}
            className="text-[9px] font-bold font-mono ml-1"
            style={{ color: palette.sparkColor }}
          >
            z
          </motion.span>
        </div>
      )}

      {/* Subtle Energy Particles */}
      {!prefersReduced &&
        !isAvoidingOverlay &&
        (state === 'idle' || state === 'thinking' || state === 'playing' || isDragging) && (
          <div className="absolute inset-0 pointer-events-none overflow-visible">
            <motion.div
              animate={{ y: [-2, -24], opacity: [0, 0.85, 0], x: [0, 4, 7] }}
              transition={{ repeat: Infinity, duration: archetype === 'sharara' ? 1.5 : 2.2, delay: 0.2 }}
              className="absolute top-2 left-3 w-1.5 h-1.5 rounded-full"
              style={{ backgroundColor: palette.sparkColor }}
            />
            <motion.div
              animate={{ y: [0, -28], opacity: [0, 0.8, 0], x: [0, -4, -2] }}
              transition={{ repeat: Infinity, duration: archetype === 'sharara' ? 1.8 : 2.6, delay: 0.9 }}
              className="absolute top-1 right-3 w-1.5 h-1.5 rounded-full"
              style={{ backgroundColor: palette.flameInner }}
            />
          </div>
        )}

      {/* Guiding Light Tip */}
      {!prefersReduced && state === 'guiding' && (
        <motion.div
          animate={{ scale: [1, 1.55, 1], opacity: [0.35, 0.85, 0.35] }}
          transition={{ repeat: Infinity, duration: 1.1 }}
          className="absolute -top-1.5 -right-1.5 w-5 h-5 rounded-full blur-[2px] pointer-events-none"
          style={{ backgroundColor: palette.sparkColor }}
        />
      )}

      {/* Success Sparkles */}
      {!prefersReduced && state === 'success' && (
        <div className="absolute -inset-2 pointer-events-none flex items-center justify-center">
          <motion.span
            animate={{ scale: [0, 1.3, 0], rotate: [0, 90], y: [-5, -22] }}
            transition={{ duration: 0.9, ease: 'easeOut' }}
            className="absolute font-bold text-sm"
            style={{ color: palette.flameInner }}
          >
            ✦
          </motion.span>
          <motion.span
            animate={{ scale: [0, 1.2, 0], rotate: [0, -90], x: [-15, -24], y: [-2, -10] }}
            transition={{ duration: 0.8, delay: 0.1, ease: 'easeOut' }}
            className="absolute font-bold text-xs"
            style={{ color: palette.sparkColor }}
          >
            ★
          </motion.span>
        </div>
      )}

      {/* Multi-Archetype Animated Companion SVG (Smooth Character Transition) */}
      <AnimatePresence mode="wait">
        <motion.svg
          key={archetype}
          width={size}
          height={size}
          viewBox="0 0 120 120"
          className="w-full h-full overflow-visible shrink-0"
          style={{ width: size, height: size, filter: `drop-shadow(0 6px 14px ${palette.outerGlow})` }}
          initial={prefersReduced ? false : { opacity: 0, scale: 0.84 }}
          variants={characterVariants}
          animate={state}
          exit={prefersReduced ? undefined : { opacity: 0, scale: 0.82, transition: { duration: 0.14 } }}
        >
          <defs>
            <linearGradient id={`charOuter-${uniqueId}`} x1="0%" y1="100%" x2="0%" y2="0%">
              <stop offset="0%" stopColor={palette.flameOuter} />
              <stop offset="55%" stopColor={palette.flameMid} />
              <stop offset="100%" stopColor={palette.flameInner} />
            </linearGradient>
            <radialGradient id={`charCore-${uniqueId}`} cx="50%" cy="62%" r="48%">
              <stop offset="0%" stopColor={palette.flameCore} />
              <stop offset="50%" stopColor={palette.flameInner} />
              <stop offset="100%" stopColor={palette.flameMid} stopOpacity="0.86" />
            </radialGradient>
          </defs>

          {archetype === 'rased' ? (
            <g>
              {/* Antenna */}
              <line x1="60" y1="12" x2="60" y2="27" stroke={palette.flameInner} strokeWidth="4" strokeLinecap="round" />
              <circle cx="60" cy="11" r="4.5" fill={palette.sparkColor} />
              {/* Sleek Telemetry Bot Shell */}
              <rect x="24" y="28" width="72" height="74" rx="24" fill={`url(#charOuter-${uniqueId})`} />
              {/* Side Telemetry Ears */}
              <rect x="16" y="54" width="10" height="22" rx="5" fill={palette.flameInner} />
              <rect x="94" y="54" width="10" height="22" rx="5" fill={palette.flameInner} />
              {/* Glowing Visor Screen */}
              <rect x="33" y="42" width="54" height="44" rx="15" fill={`url(#charCore-${uniqueId})`} />
              <ellipse cx="42" cy="73" rx="3.8" ry="2.1" fill={palette.blushColor} />
              <ellipse cx="78" cy="73" rx="3.8" ry="2.1" fill={palette.blushColor} />
              <CharacterFace state={state} isBlinking={isBlinking} cxLeft={49} cxRight={71} cy={62} />
            </g>
          ) : archetype === 'sharara' ? (
            <g>
              {/* Twin Electric Ears / Bolts */}
              <path d="M 35 45 L 22 14 L 50 34 Z" fill={palette.flameInner} />
              <path d="M 85 45 L 98 14 L 70 34 Z" fill={palette.sparkColor} />
              {/* Dynamic Spark Body */}
              <path
                d="M 60 16
                   C 76 26 95 44 95 68
                   C 95 92 78 106 60 106
                   C 42 106 25 92 25 68
                   C 25 44 44 26 60 16 Z"
                fill={`url(#charOuter-${uniqueId})`}
              />
              <ellipse cx="60" cy="70" rx="22" ry="26" fill={`url(#charCore-${uniqueId})`} />
              <ellipse cx="43" cy="74" rx="4.2" ry="2.4" fill={palette.blushColor} />
              <ellipse cx="77" cy="74" rx="4.2" ry="2.4" fill={palette.blushColor} />
              <CharacterFace state={state} isBlinking={isBlinking} cxLeft={50} cxRight={70} cy={67} />
            </g>
          ) : archetype === 'sukoon' ? (
            <g>
              {/* Serene Floating Halo */}
              <ellipse
                cx="60"
                cy="20"
                rx="22"
                ry="5.5"
                fill="none"
                stroke={palette.flameInner}
                strokeWidth="3.5"
                opacity="0.88"
              />
              {/* Soft Pebble Cloud Body */}
              <path
                d="M 60 30
                   C 84 30 96 48 96 70
                   C 96 92 80 106 60 106
                   C 40 106 24 92 24 70
                   C 24 48 36 30 60 30 Z"
                fill={`url(#charOuter-${uniqueId})`}
              />
              <ellipse cx="60" cy="72" rx="24" ry="25" fill={`url(#charCore-${uniqueId})`} />
              <ellipse cx="42" cy="76" rx="4.5" ry="2.5" fill={palette.blushColor} />
              <ellipse cx="78" cy="76" rx="4.5" ry="2.5" fill={palette.blushColor} />
              <CharacterFace state={state} isBlinking={isBlinking} cxLeft={50} cxRight={70} cy={69} />
            </g>
          ) : (
            <g>
              {/* Primary Organic Flame Silhouette (Wameed) */}
              <path
                d="M 60 8
                   C 65 22 78 31 84 44
                   C 91 54 96 63 95 77
                   C 94 94 79 108 60 108
                   C 41 108 26 94 25 77
                   C 24 62 31 51 39 42
                   C 46 33 55 21 60 8 Z"
                fill={`url(#charOuter-${uniqueId})`}
              />
              <path
                d="M 60 10
                   C 66 26 81 39 83 56
                   C 78 52 71 54 67 50
                   C 61 38 64 23 60 10 Z"
                fill={palette.flameInner}
                opacity="0.82"
              />
              <path
                d="M 60 36
                   C 63 47 76 56 76 76
                   C 76 88 68 97 60 97
                   C 52 97 44 88 44 76
                   C 44 56 57 47 60 36 Z"
                fill={`url(#charCore-${uniqueId})`}
              />
              <ellipse cx="43" cy="74" rx="4.2" ry="2.4" fill={palette.blushColor} />
              <ellipse cx="77" cy="74" rx="4.2" ry="2.4" fill={palette.blushColor} />
              <CharacterFace state={state} isBlinking={isBlinking} cxLeft={50} cxRight={70} cy={68} />
            </g>
          )}

          {state === 'guiding' && (
            <g>
              <path
                d="M 84 76 C 96 72 106 64 112 56"
                fill="none"
                stroke={palette.flameInner}
                strokeWidth="4.5"
                strokeLinecap="round"
              />
              <circle cx="112" cy="56" r="3" fill="#ffffff" />
            </g>
          )}
        </motion.svg>
      </AnimatePresence>

      {/* Clean Optional Name Tag Under Companion (No Circle Cage) */}
      {showNameTag && characterName && !isAvoidingOverlay && (
        <div className="pointer-events-none absolute -bottom-5 left-1/2 -translate-x-1/2 max-w-[100px] truncate rounded-lg bg-white/85 dark:bg-slate-900/85 backdrop-blur-md border border-slate-200/70 dark:border-white/15 px-1.5 py-0.5 text-[9px] font-bold text-slate-700 dark:text-slate-200 shadow-xs">
          {characterName}
        </div>
      )}
    </div>
  );
};
