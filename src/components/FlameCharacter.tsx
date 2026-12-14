import React, { useEffect, useId, useState } from 'react';
import { motion, type Variants } from 'motion/react';
import { SupportedLanguage } from '../utils/i18n';
import { BuiltInCharacterId } from '../utils/companionConfig';

export type FlameCharacterState =
  | 'idle'
  | 'hover'
  | 'thinking'
  | 'guiding'
  | 'success'
  | 'petting'
  | 'watering'
  | 'sleeping'
  | 'playing'
  | 'dancing'
  | 'hiding'
  | 'bored'
  | 'angry'
  | 'sparks'
  | 'flip'
  | 'humming'
  | 'story';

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
  lowSpecMode?: boolean;
  className?: string;
  onClick?: () => void;
  showSpeechBubble?: boolean;
  speechText?: string;
  bubbleAlign?: 'left' | 'right' | 'center';
  bubblePlacement?: 'top' | 'bottom';
  characterName?: string;
  showNameTag?: boolean;
  showStatusBadge?: boolean;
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

const ANGRY_PALETTE: FlameColorPalette = {
  outerGlow: 'rgba(249, 115, 22, 0.56)',
  flameOuter: '#c2410c',
  flameMid: '#f97316',
  flameInner: '#fde047',
  flameCore: '#fffbeb',
  sparkColor: '#fbbf24',
  blushColor: 'rgba(239, 68, 68, 0.55)',
};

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
      outerGlow: 'rgba(16, 185, 129, 0.44)',
      flameOuter: '#047857',
      flameMid: '#10b981',
      flameInner: '#6ee7b7',
      flameCore: '#ecfdf5',
      sparkColor: '#34d399',
      blushColor: 'rgba(251, 113, 133, 0.5)',
    };
  }

  if (clean.includes('14b8a6') || clean.includes('0d9488') || clean.includes('teal')) {
    return {
      outerGlow: 'rgba(20, 184, 166, 0.44)',
      flameOuter: '#0f766e',
      flameMid: '#14b8a6',
      flameInner: '#5eead4',
      flameCore: '#f0fdfa',
      sparkColor: '#2dd4bf',
      blushColor: 'rgba(244, 114, 182, 0.5)',
    };
  }

  if (clean.includes('8b5cf6') || clean.includes('7c3aed') || clean.includes('violet') || clean.includes('a855f7')) {
    return {
      outerGlow: 'rgba(139, 92, 246, 0.44)',
      flameOuter: '#6d28d9',
      flameMid: '#8b5cf6',
      flameInner: '#c4b5fd',
      flameCore: '#f5f3ff',
      sparkColor: '#d8b4fe',
      blushColor: 'rgba(244, 114, 182, 0.5)',
    };
  }

  if (clean.includes('ec4899') || clean.includes('db2777') || clean.includes('rose') || clean.includes('pink')) {
    return {
      outerGlow: 'rgba(236, 72, 153, 0.46)',
      flameOuter: '#be185d',
      flameMid: '#ec4899',
      flameInner: '#f9a8d4',
      flameCore: '#fdf2f8',
      sparkColor: '#f472b6',
      blushColor: 'rgba(251, 113, 133, 0.55)',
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
      blushColor: 'rgba(244, 114, 182, 0.48)',
    };
  }

  if (
    clean.includes('f97316') ||
    clean.includes('ea580c') ||
    clean.includes('f59e0b') ||
    clean.includes('orange') ||
    clean.includes('amber')
  ) {
    return ANGRY_PALETTE;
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
        blushColor: 'rgba(244, 114, 182, 0.5)',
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
      blushColor: 'rgba(244, 114, 182, 0.5)',
    };
  }

  return ANGRY_PALETTE;
}

export function getWameedStatusLabel(
  state: FlameCharacterState,
  language: SupportedLanguage = 'ar',
  isDragging = false
): string {
  const isEn = language === 'en';
  if (isDragging) return isEn ? '● Carried' : '● محمول';
  switch (state) {
    case 'hover':
      return isEn ? '● Welcoming' : '● يرحب';
    case 'success':
    case 'petting':
      return isEn ? '● Happy' : '● سعيد';
    case 'angry':
      return isEn ? '● Angry' : '● غاضب';
    case 'playing':
    case 'watering':
      return isEn ? '● Playing' : '● يلعب';
    case 'dancing':
      return isEn ? '● Dancing' : '● يرقص';
    case 'sparks':
      return isEn ? '● Sparks!' : '● يرمي شرارات';
    case 'hiding':
      return isEn ? '● Hiding' : '● يختفي';
    case 'humming':
      return isEn ? '● Humming' : '● يدندن';
    case 'story':
      return isEn ? '● Story Spark' : '● يحكي شرارة';
    case 'flip':
      return isEn ? '● Flipping' : '● يتشقلب';
    case 'sleeping':
      return isEn ? '● Sleeping' : '● نائم';
    case 'guiding':
      return isEn ? '● Guiding' : '● يرشدك';
    case 'thinking':
      return isEn ? '● Thinking' : '● يفكر';
    case 'bored':
      return isEn ? '● Bored' : '● هادئ';
    case 'idle':
    default:
      return isEn ? '● Calm' : '● هادئ';
  }
}

/**
 * Two soft floating glowing circular side orbs (matching the reference Wameed design cleanly — zero stick arms).
 */
function SideGlowingOrbs({
  state,
  archetype,
  palette,
  isLowMotion,
}: {
  state: FlameCharacterState;
  archetype: BuiltInCharacterId;
  palette: FlameColorPalette;
  isLowMotion: boolean;
}) {
  const leftAnchor =
    state === 'hiding'
      ? { x: 43, y: 71 }
      : state === 'angry'
      ? { x: 16, y: 61 }
      : state === 'sparks' || state === 'success'
      ? { x: 12, y: 54 }
      : { x: 14, y: 70 };

  const rightAnchor =
    state === 'hiding'
      ? { x: 77, y: 71 }
      : state === 'angry'
      ? { x: 104, y: 61 }
      : state === 'guiding'
      ? { x: 111, y: 55 }
      : state === 'sparks' || state === 'success'
      ? { x: 108, y: 54 }
      : { x: 106, y: 70 };

  const orbRadius = state === 'sparks' ? 5.6 : state === 'angry' ? 5.4 : 4.8;

  const renderOrb = (cx: number, cy: number) => (
    <g>
      <circle cx={cx} cy={cy} r={orbRadius + 3.4} fill={palette.outerGlow} opacity="0.55" />
      <circle
        cx={cx}
        cy={cy}
        r={orbRadius}
        fill={palette.flameInner}
        stroke={palette.flameCore}
        strokeWidth="1.2"
      />
      <circle cx={cx - 1.2} cy={cy - 1.3} r="1.5" fill="#ffffff" opacity="0.92" />
    </g>
  );

  if (isLowMotion) {
    return (
      <g
        data-testid="companion-side-orbs"
        data-orbs-state={state}
        data-orbs-archetype={archetype}
      >
        {renderOrb(leftAnchor.x, leftAnchor.y)}
        {renderOrb(rightAnchor.x, rightAnchor.y)}
      </g>
    );
  }

  const leftAnim =
    state === 'dancing' || state === 'playing' || state === 'flip'
      ? { y: [0, -9, 0], x: [0, -3, 0] }
      : state === 'angry'
      ? { y: [0, -3, 1, -3, 0], scale: [1, 1.15, 1] }
      : state === 'sparks'
      ? { y: [0, -10, 0], scale: [1, 1.2, 1] }
      : { y: [0, -3.5, 0] };

  const rightAnim =
    state === 'dancing' || state === 'playing' || state === 'flip'
      ? { y: [-6, 3, -6], x: [0, 3, 0] }
      : state === 'angry'
      ? { y: [1, -3, 0, -3, 1], scale: [1, 1.15, 1] }
      : state === 'sparks'
      ? { y: [-8, 2, -8], scale: [1.1, 1, 1.1] }
      : { y: [-2.5, 1.5, -2.5] };

  const orbDuration =
    state === 'angry' ? 0.55 : state === 'dancing' || state === 'sparks' ? 0.85 : 2.3;

  return (
    <g
      data-testid="companion-side-orbs"
      data-orbs-state={state}
      data-orbs-archetype={archetype}
    >
      <motion.g
        style={{ transformOrigin: `${leftAnchor.x}px ${leftAnchor.y}px` }}
        animate={leftAnim}
        transition={{ repeat: Infinity, duration: orbDuration, ease: 'easeInOut' }}
      >
        {renderOrb(leftAnchor.x, leftAnchor.y)}
      </motion.g>
      <motion.g
        style={{ transformOrigin: `${rightAnchor.x}px ${rightAnchor.y}px` }}
        animate={rightAnim}
        transition={{ repeat: Infinity, duration: orbDuration, delay: 0.14, ease: 'easeInOut' }}
      >
        {renderOrb(rightAnchor.x, rightAnchor.y)}
      </motion.g>
    </g>
  );
}

function CharacterFace({
  state,
  isBlinking,
  cxLeft = 50,
  cxRight = 70,
  cy = 72,
}: {
  state: FlameCharacterState;
  isBlinking: boolean;
  cxLeft?: number;
  cxRight?: number;
  cy?: number;
}) {
  const midX = (cxLeft + cxRight) / 2;

  // Sleeping: calm ◡ ◡ curved eyes
  if (state === 'sleeping') {
    return (
      <g stroke="#0f172a" strokeWidth="2.5" strokeLinecap="round" fill="none">
        <path d={`M ${cxLeft - 5} ${cy} Q ${cxLeft} ${cy + 5.2} ${cxLeft + 5} ${cy}`} />
        <path d={`M ${cxRight - 5} ${cy} Q ${cxRight} ${cy + 5.2} ${cxRight + 5} ${cy}`} />
        <circle cx={midX} cy={cy + 9} r="2.1" fill="#0f172a" />
      </g>
    );
  }

  // Angry: furrowed angled eyebrows + fierce glaring eyes + stern frown
  if (state === 'angry') {
    return (
      <g>
        <line
          x1={cxLeft - 6.5}
          y1={cy - 7.5}
          x2={cxLeft + 4.5}
          y2={cy - 3.5}
          stroke="#0f172a"
          strokeWidth="2.8"
          strokeLinecap="round"
        />
        <line
          x1={cxRight + 6.5}
          y1={cy - 7.5}
          x2={cxRight - 4.5}
          y2={cy - 3.5}
          stroke="#0f172a"
          strokeWidth="2.8"
          strokeLinecap="round"
        />
        <ellipse cx={cxLeft} cy={cy + 0.5} rx="4.5" ry="4.8" fill="#0f172a" />
        <circle cx={cxLeft + 1.4} cy={cy - 1.2} r="1.6" fill="#fef08a" />
        <ellipse cx={cxRight} cy={cy + 0.5} rx="4.5" ry="4.8" fill="#0f172a" />
        <circle cx={cxRight + 1.4} cy={cy - 1.2} r="1.6" fill="#fef08a" />
        <path
          d={`M ${midX - 6.5} ${cy + 11.5} Q ${midX} ${cy + 6} ${midX + 6.5} ${cy + 11.5}`}
          fill="none"
          stroke="#0f172a"
          strokeWidth="2.4"
          strokeLinecap="round"
        />
      </g>
    );
  }

  // Dizzy / Flip: spiral @ @ eyes!
  if (state === 'flip') {
    return (
      <g stroke="#0f172a" strokeWidth="2.1" strokeLinecap="round" fill="none">
        <path
          d={`M ${cxLeft} ${cy}
              m -4.5 0
              a 4.5 4.5 0 1 0 9 0
              a 3 3 0 1 0 -6 0
              a 1.5 1.5 0 1 0 3 0`}
        />
        <path
          d={`M ${cxRight} ${cy}
              m -4.5 0
              a 4.5 4.5 0 1 0 9 0
              a 3 3 0 1 0 -6 0
              a 1.5 1.5 0 1 0 3 0`}
        />
        <ellipse cx={midX} cy={cy + 9.5} rx="3.4" ry="2.8" fill="#0f172a" />
      </g>
    );
  }

  // Blissful petting
  if (state === 'petting') {
    return (
      <g stroke="#0f172a" strokeWidth="2.7" strokeLinecap="round" fill="none">
        <path d={`M ${cxLeft - 5.5} ${cy + 1} Q ${cxLeft} ${cy - 6} ${cxLeft + 5.5} ${cy + 1}`} />
        <path d={`M ${cxRight - 5.5} ${cy + 1} Q ${cxRight} ${cy - 6} ${cxRight + 5.5} ${cy + 1}`} />
        <path
          d={`M ${midX - 6.5} ${cy + 7.5} Q ${midX} ${cy + 14} ${midX + 6.5} ${cy + 7.5}`}
          fill="none"
          stroke="#0f172a"
          strokeWidth="2.4"
        />
      </g>
    );
  }

  // Refreshing water splash
  if (state === 'watering') {
    return (
      <g stroke="#0f172a" strokeWidth="2.7" strokeLinecap="round" fill="none">
        <path d={`M ${cxLeft - 5} ${cy} Q ${cxLeft} ${cy - 7} ${cxLeft + 5} ${cy}`} />
        <path d={`M ${cxRight - 5} ${cy} Q ${cxRight} ${cy - 7} ${cxRight + 5} ${cy}`} />
        <ellipse cx={midX} cy={cy + 9.5} rx="4.5" ry="3.8" fill="#0ea5e9" stroke="#0f172a" strokeWidth="1.6" />
      </g>
    );
  }

  // Happy ^ ^ eyes (success, playing, dancing, sparks)
  if (state === 'success' || state === 'playing' || state === 'dancing' || state === 'sparks') {
    return (
      <g stroke="#0f172a" strokeWidth="2.7" strokeLinecap="round" fill="none">
        <path d={`M ${cxLeft - 5.5} ${cy} Q ${cxLeft} ${cy - 7} ${cxLeft + 5.5} ${cy}`} />
        <path d={`M ${cxRight - 5.5} ${cy} Q ${cxRight} ${cy - 7} ${cxRight + 5.5} ${cy}`} />
        {state === 'dancing' || state === 'sparks' ? (
          <path
            d={`M ${midX - 6} ${cy + 7} Q ${midX} ${cy + 14.5} ${midX + 6} ${cy + 7}`}
            fill="#e11d48"
            stroke="#0f172a"
            strokeWidth="1.5"
          />
        ) : (
          <path
            d={`M ${midX - 7} ${cy + 7} Q ${midX} ${cy + 15.5} ${midX + 7} ${cy + 7} Z`}
            fill="#e11d48"
            stroke="#0f172a"
            strokeWidth="1.4"
          />
        )}
      </g>
    );
  }

  if (state === 'hiding') {
    return (
      <g>
        <circle cx={cxLeft} cy={cy - 1} r="4.8" fill="#ffffff" stroke="#0f172a" strokeWidth="1.8" />
        <circle cx={cxLeft + 1.6} cy={cy - 1} r="2.5" fill="#0f172a" />
        <circle cx={cxRight} cy={cy - 1} r="4.8" fill="#ffffff" stroke="#0f172a" strokeWidth="1.8" />
        <circle cx={cxRight + 1.6} cy={cy - 1} r="2.5" fill="#0f172a" />
        <path
          d={`M ${midX - 4} ${cy + 9} Q ${midX} ${cy + 11.5} ${midX + 4} ${cy + 9}`}
          fill="none"
          stroke="#0f172a"
          strokeWidth="2"
          strokeLinecap="round"
        />
      </g>
    );
  }

  if (state === 'bored') {
    return (
      <g>
        <ellipse cx={cxLeft} cy={cy + 1} rx="4.4" ry="3.1" fill="#0f172a" />
        <line x1={cxLeft - 5.2} y1={cy - 2.2} x2={cxLeft + 5.2} y2={cy - 2.2} stroke="#0f172a" strokeWidth="2.1" strokeLinecap="round" />
        <ellipse cx={cxRight} cy={cy + 1} rx="4.4" ry="3.1" fill="#0f172a" />
        <line x1={cxRight - 5.2} y1={cy - 2.2} x2={cxRight + 5.2} y2={cy - 2.2} stroke="#0f172a" strokeWidth="2.1" strokeLinecap="round" />
        <line x1={midX - 5} y1={cy + 9} x2={midX + 5} y2={cy + 9.5} stroke="#0f172a" strokeWidth="2.1" strokeLinecap="round" />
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
          transform: isBlinking ? 'scaleY(0.14)' : 'scaleY(1)',
          transition: 'transform 0.12s ease',
        }}
      >
        <ellipse cx={cxLeft + eyeShiftX} cy={cy + eyeShiftY} rx="4.7" ry="6.2" fill="#0f172a" />
        <circle cx={cxLeft + eyeShiftX + 1.5} cy={cy + eyeShiftY - 2} r="2" fill="#ffffff" />
        <circle cx={cxLeft + eyeShiftX - 1.2} cy={cy + eyeShiftY + 1.9} r="1" fill="#ffffff" />
      </g>

      <g
        style={{
          transformOrigin: `${cxRight}px ${cy}px`,
          transform: isBlinking ? 'scaleY(0.14)' : 'scaleY(1)',
          transition: 'transform 0.12s ease',
        }}
      >
        <ellipse cx={cxRight + eyeShiftX} cy={cy + eyeShiftY} rx="4.7" ry="6.2" fill="#0f172a" />
        <circle cx={cxRight + eyeShiftX + 1.5} cy={cy + eyeShiftY - 2} r="2" fill="#ffffff" />
        <circle cx={cxRight + eyeShiftX - 1.2} cy={cy + eyeShiftY + 1.9} r="1" fill="#ffffff" />
      </g>

      {state === 'thinking' ? (
        <circle cx={midX} cy={cy + 10} r="2.6" fill="#0f172a" />
      ) : state === 'humming' ? (
        <ellipse cx={midX} cy={cy + 9.5} rx="3.2" ry="2.6" fill="#0f172a" />
      ) : state === 'hover' || state === 'story' ? (
        <path
          d={`M ${midX - 7} ${cy + 7} Q ${midX} ${cy + 14.5} ${midX + 7} ${cy + 7}`}
          fill="none"
          stroke="#0f172a"
          strokeWidth="2.3"
          strokeLinecap="round"
        />
      ) : state === 'guiding' ? (
        <path
          d={`M ${midX - 6.5} ${cy + 8} Q ${midX + 1} ${cy + 13} ${midX + 7.5} ${cy + 7}`}
          fill="none"
          stroke="#0f172a"
          strokeWidth="2.2"
          strokeLinecap="round"
        />
      ) : (
        <path
          d={`M ${midX - 5.5} ${cy + 8} Q ${midX} ${cy + 12} ${midX + 5.5} ${cy + 8}`}
          fill="none"
          stroke="#0f172a"
          strokeWidth="2.1"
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
  lowSpecMode = false,
  className = '',
  onClick,
  showSpeechBubble = false,
  speechText = '',
  bubbleAlign = 'right',
  bubblePlacement = 'top',
  characterName,
  showNameTag = false,
  showStatusBadge = false,
}) => {
  const [isBlinking, setIsBlinking] = useState(false);
  const [sysReducedMotion, setSysReducedMotion] = useState(false);

  useEffect(() => {
    if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return;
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

  const isLowMotion = Boolean(lowSpecMode || controlledReducedMotion || sysReducedMotion);
  const basePalette = resolveFlamePalette(accentColor, isDark);
  const palette = state === 'angry' ? ANGRY_PALETTE : basePalette;

  useEffect(() => {
    if (
      isLowMotion ||
      state === 'thinking' ||
      state === 'success' ||
      state === 'petting' ||
      state === 'watering' ||
      state === 'sleeping' ||
      state === 'bored' ||
      state === 'hiding' ||
      state === 'flip' ||
      state === 'angry'
    ) {
      return;
    }
    let blinkTimeout: ReturnType<typeof setTimeout> | null = null;
    const interval = setInterval(() => {
      setIsBlinking(true);
      blinkTimeout = setTimeout(() => setIsBlinking(false), 160);
    }, 3400);
    return () => {
      clearInterval(interval);
      if (blinkTimeout) clearTimeout(blinkTimeout);
    };
  }, [isLowMotion, state]);

  // Every motion variant keeps opacity strictly 1 so Wameed never vanishes
  const characterVariants: Variants = {
    idle: {
      opacity: 1,
      y: isAvoidingOverlay ? 0 : [0, -3.5, 0],
      rotate: 0,
      x: 0,
      scale: isDragging ? 1.07 : isAvoidingOverlay ? 0.92 : 1,
      transition: isAvoidingOverlay
        ? { duration: 0.2 }
        : { repeat: Infinity, duration: 3.0, ease: 'easeInOut' },
    },
    hover: {
      opacity: 1,
      scale: isDragging ? 1.08 : 1.07,
      rotate: isDragging ? 6 : 2.5,
      y: -3,
      transition: { duration: 0.18, ease: 'easeOut' },
    },
    angry: {
      opacity: 1,
      scale: [1, 1.09, 1.04, 1.09, 1],
      rotate: [-5, 5, -4, 4, 0],
      y: [0, -3, 0],
      transition: { repeat: Infinity, duration: 0.52, ease: 'easeInOut' },
    },
    sparks: {
      opacity: 1,
      scale: [1, 1.1, 1.03, 1.08, 1],
      y: [0, -8, 0],
      rotate: [-4, 4, -4],
      transition: { repeat: Infinity, duration: 0.95, ease: 'easeInOut' },
    },
    flip: {
      opacity: 1,
      rotate: [0, 360],
      y: [0, -14, 0],
      scale: [1, 1.06, 1],
      transition: { repeat: Infinity, duration: 1.05, ease: 'easeInOut' },
    },
    humming: {
      opacity: 1,
      y: [0, -4, 0],
      rotate: [-4, 4, -4],
      scale: [1, 1.03, 1],
      transition: { repeat: Infinity, duration: 1.7, ease: 'easeInOut' },
    },
    story: {
      opacity: 1,
      y: [0, -4, 0],
      scale: 1.04,
      rotate: [-2, 2, -2],
      transition: { repeat: Infinity, duration: 2.2, ease: 'easeInOut' },
    },
    thinking: {
      opacity: 1,
      rotate: [-4, 4, -4],
      y: [-2, 2, -2],
      scale: 1.04,
      transition: { repeat: Infinity, duration: 1.3, ease: 'easeInOut' },
    },
    guiding: {
      opacity: 1,
      rotate: [-6, -1, -6],
      x: [0, 3, 0],
      scale: 1.05,
      transition: { repeat: Infinity, duration: 1.4, ease: 'easeInOut' },
    },
    success: {
      opacity: 1,
      y: [0, -9, 0, -4, 0],
      scale: [1, 1.1, 1.03, 1.07, 1],
      rotate: [0, -5, 5, -2, 0],
      transition: { duration: 0.75, ease: 'easeOut' },
    },
    petting: {
      opacity: 1,
      y: [0, -5, 0],
      scale: [1, 1.08, 1.03, 1.08, 1],
      rotate: [-3, 3, -3],
      transition: { repeat: Infinity, duration: 1.4, ease: 'easeInOut' },
    },
    watering: {
      opacity: 1,
      y: [0, -6, 1, -4, 0],
      scale: [1, 1.05, 0.98, 1.05, 1],
      rotate: [-6, 6, -5, 5, 0],
      transition: { repeat: Infinity, duration: 1.15, ease: 'easeInOut' },
    },
    playing: {
      opacity: 1,
      y: [0, -8, 0, -4, 0],
      rotate: [-5, 5, -5],
      scale: 1.05,
      transition: { repeat: Infinity, duration: 1.35, ease: 'easeInOut' },
    },
    dancing: {
      opacity: 1,
      y: [0, -8, 0, -8, 0],
      rotate: [-10, 10, -10],
      scale: [1, 1.07, 1, 1.07, 1],
      transition: { repeat: Infinity, duration: 1.05, ease: 'easeInOut' },
    },
    hiding: {
      opacity: 1,
      x: [-3, 3, -3],
      y: [0, 2, 0],
      scale: 0.96,
      transition: { repeat: Infinity, duration: 2.2, ease: 'easeInOut' },
    },
    bored: {
      opacity: 1,
      y: [0, 2, 0],
      rotate: [-2.5, 0, -2.5],
      scale: 0.96,
      transition: { repeat: Infinity, duration: 4.2, ease: 'easeInOut' },
    },
    sleeping: {
      opacity: 1,
      y: [0, 2.5, 0],
      rotate: isAvoidingOverlay ? 0 : [-1, 1, -1],
      scale: 0.94,
      transition: { repeat: Infinity, duration: 4.6, ease: 'easeInOut' },
    },
  };

  const reactUid = useId();
  const uniqueId = reactUid.replace(/[^a-zA-Z0-9_-]/g, '') || 'cmp';

  const bubblePosClass =
    bubbleAlign === 'left'
      ? 'left-1 text-start'
      : bubbleAlign === 'center'
      ? 'left-1/2 -translate-x-1/2 text-center'
      : 'right-1 text-end';

  const bubbleVerticalClass = bubblePlacement === 'bottom' ? '-bottom-11' : '-top-11';
  const statusBadgeText = getWameedStatusLabel(state, language, isDragging);

  const ariaLabel =
    language === 'en'
      ? `${characterName || 'Wameed'} (${archetype}, ${state})`
      : `${characterName || 'وميض'} (${archetype}, ${state})`;

  const [fallbackIdx, setFallbackIdx] = useState(0);
  const wameedImageCandidates = (() => {
    const primary = (() => {
      try {
        return new URL('../assets/images/wameed_ethereal_avatar.png', import.meta.url).href;
      } catch {
        return './src/assets/images/wameed_ethereal_avatar.png';
      }
    })();
    return Array.from(
      new Set([
        primary,
        './assets/wameed_ethereal_avatar.png',
        './assets/aistudio/Gemini_Generated_Image_ijnvk4ijnvk4ijnv_ef084ee9.png',
      ])
    );
  })();
  const wameedImageSrc = wameedImageCandidates[fallbackIdx] || '';
  const imgFailed = fallbackIdx >= wameedImageCandidates.length;

  const useWameedRaster = archetype === 'wameed' && !imgFailed && Boolean(wameedImageSrc);
  const gradientId = `charOuter-${uniqueId}`;
  const coreId = `charInner-${uniqueId}`;

  const renderArchetypeVector = () => {
    // Primary Wameed avatar uses exclusively the attached transparent PNG sprite without any old droplet silhouette behind it
    if (useWameedRaster) {
      return null;
    }

    switch (archetype) {
      case 'rased':
        return (
          <g data-testid="companion-flame-body">
            <path
              d="M60 16 C79 34 94 52 94 74 C94 94 79 108 60 108 C41 108 26 94 26 74 C26 52 41 34 60 16 Z"
              fill={`url(#${gradientId})`}
              stroke={palette.flameInner}
              strokeWidth="2"
            />
            <ellipse cx="60" cy="70" rx="22" ry="24" fill={`url(#${coreId})`} opacity="0.72" />
            <CharacterFace state={state} isBlinking={isBlinking} />
          </g>
        );
      case 'maidani':
        return (
          <g data-testid="companion-flame-body">
            <polygon
              points="60,18 93,40 90,85 60,106 30,85 27,40"
              fill={`url(#${gradientId})`}
              stroke={palette.flameInner}
              strokeWidth="2"
              strokeLinejoin="round"
            />
            <circle cx="60" cy="68" r="21" fill={`url(#${coreId})`} opacity="0.68" />
            <CharacterFace state={state} isBlinking={isBlinking} />
          </g>
        );
      case 'sharara':
        return (
          <g data-testid="companion-flame-body">
            <path
              d="M62 12 C76 30 92 46 89 72 C87 94 76 108 60 108 C43 108 31 94 31 72 C31 50 47 36 62 12 Z"
              fill={`url(#${gradientId})`}
              stroke={palette.flameCore}
              strokeWidth="1.8"
            />
            <circle cx="60" cy="72" r="20" fill={`url(#${coreId})`} opacity="0.78" />
            <CharacterFace state={state} isBlinking={isBlinking} />
          </g>
        );
      case 'sukoon':
        return (
          <g data-testid="companion-flame-body">
            <circle
              cx="60"
              cy="66"
              r="34"
              fill={`url(#${gradientId})`}
              stroke={palette.flameInner}
              strokeWidth="2"
            />
            <circle cx="60" cy="66" r="24" fill={`url(#${coreId})`} opacity="0.65" />
            <CharacterFace state={state} isBlinking={isBlinking} cy={66} />
          </g>
        );
      case 'wameed':
      default:
        // Only reached if raster image explicitly threw onError in browser
        return (
          <g data-testid="companion-flame-body">
            <circle
              cx="60"
              cy="66"
              r="30"
              fill={`url(#${gradientId})`}
              stroke={palette.flameInner}
              strokeWidth="1.8"
            />
            <CharacterFace state={state} isBlinking={isBlinking} cy={66} />
          </g>
        );
    }
  };

  const svgElement = (
    <div
      data-testid="companion-avatar-image-container"
      data-archetype={archetype}
      data-state={state}
      data-low-spec={String(isLowMotion)}
      data-sprite-mode={useWameedRaster ? 'attached-png' : 'vector-preset'}
      className="relative block w-full h-full overflow-visible shrink-0 select-none"
      style={{
        width: size,
        height: size,
        minWidth: size,
        minHeight: size,
        opacity: 1,
        filter: isLowMotion
          ? 'none'
          : `drop-shadow(0 8px 18px ${palette.outerGlow})`,
      }}
    >
      {/* Soft Luminous Outer Halo (Provides crisp contrast behind transparent white/ice Wameed in Light & Dark modes) */}
      <div
        className="absolute inset-[-12%] rounded-full pointer-events-none"
        style={{
          background: isDark
            ? `radial-gradient(circle at 50% 52%, ${palette.flameMid}55 0%, ${palette.flameOuter}38 46%, transparent 74%)`
            : `radial-gradient(circle at 50% 52%, ${palette.flameOuter}52 0%, ${palette.flameMid}2e 48%, transparent 74%)`,
          opacity: isDark ? 0.9 : 0.85,
        }}
      />

      {/* Attached Crisp Transparent Wameed PNG Sprite */}
      {useWameedRaster && (
        <motion.img
          data-testid="companion-avatar-image"
          src={wameedImageSrc}
          alt={ariaLabel}
          referrerPolicy="no-referrer"
          draggable={false}
          onError={() => setFallbackIdx((idx) => idx + 1)}
          className="relative z-10 w-full h-full object-contain select-none pointer-events-none"
          style={{
            opacity: 1,
            filter:
              state === 'angry'
                ? 'hue-rotate(155deg) saturate(1.85) drop-shadow(0 0 10px rgba(249,115,22,0.75))'
                : state === 'petting'
                ? 'drop-shadow(0 0 10px rgba(244,63,94,0.5))'
                : undefined,
          }}
          animate={
            isLowMotion
              ? undefined
              : {
                  y: [0, -4.5, 0, -3, 0],
                  rotate: [-1.5, 2, -2, 1.5, -1.5],
                }
          }
          transition={{
            repeat: Infinity,
            duration: 3.2,
            ease: 'easeInOut',
          }}
        />
      )}

      {/* Layered Living Vector SVG (Defs, Side Glowing Orbs, Light Stream Wave & Alternate Preset Vectors) */}
      <svg
        data-testid="companion-avatar-svg"
        width={size}
        height={size}
        viewBox="0 0 120 120"
        className="absolute inset-0 w-full h-full overflow-visible pointer-events-none z-20"
        style={{ opacity: 1 }}
      >
        <defs>
          <radialGradient id={gradientId} cx="50%" cy="42%" r="60%">
            <stop offset="0%" stopColor={palette.flameInner} />
            <stop offset="55%" stopColor={palette.flameMid} />
            <stop offset="100%" stopColor={palette.flameOuter} />
          </radialGradient>
          <radialGradient id={coreId} cx="50%" cy="48%" r="52%">
            <stop offset="0%" stopColor={palette.flameCore} />
            <stop offset="100%" stopColor={palette.flameInner} stopOpacity="0" />
          </radialGradient>
        </defs>

        {renderArchetypeVector()}

        <SideGlowingOrbs
          state={state}
          archetype={archetype}
          palette={palette}
          isLowMotion={isLowMotion}
        />

        {/* Right-Side Light Stream Wave Effect (light_stream_right) */}
        {!isLowMotion && (
          <motion.g
            data-testid="companion-light-stream-right"
            style={{
              transformOrigin: '92px 60px',
              filter: `drop-shadow(0 0 6px ${palette.flameInner})`,
            }}
            animate={{
              opacity: [0.24, 0.9, 0.24],
              x: [0, 3.5, 0],
              y: [0, -2.5, 0],
              scaleY: [0.94, 1.08, 0.94],
            }}
            transition={{
              repeat: Infinity,
              duration: 2.4,
              ease: 'easeInOut',
            }}
          >
            <path
              d="M 88 38 Q 108 58 90 82"
              fill="none"
              stroke={palette.sparkColor}
              strokeWidth="3.0"
              strokeLinecap="round"
            />
          </motion.g>
        )}
      </svg>
    </div>
  );

  const speechTextShadow = isDark
    ? '0 0 10px rgba(2, 6, 23, 0.98), 0 0 5px rgba(2, 6, 23, 0.98), 0 1px 2px rgba(2, 6, 23, 0.98)'
    : '0 0 10px rgba(255, 255, 255, 0.99), 0 0 5px rgba(255, 255, 255, 0.99), 0 1px 2px rgba(255, 255, 255, 0.99)';

  return (
    <div
      onClick={onClick}
      data-testid="companion-character-root"
      data-archetype={archetype}
      data-state={state}
      className={`relative inline-flex items-center justify-center select-none transition-opacity duration-200 ${className}`}
      style={{
        width: size,
        height: size,
        minWidth: size,
        minHeight: size,
        opacity: isAvoidingOverlay ? 0.85 : 1,
      }}
      role="img"
      aria-label={ariaLabel}
    >
      {/* Floating Status Badge Pill Above Head */}
      {showStatusBadge && !showSpeechBubble && !isAvoidingOverlay && (
        <div
          data-testid="companion-status-badge"
          style={{
            borderColor: palette.flameInner,
            boxShadow: `0 2px 10px ${palette.outerGlow}`,
          }}
          className={`pointer-events-none select-none absolute -top-6 left-1/2 -translate-x-1/2 whitespace-nowrap rounded-full border px-2 py-0.5 text-[10px] font-extrabold leading-tight z-20 ${
            state === 'angry'
              ? 'bg-orange-600 text-white'
              : isDark
              ? 'bg-slate-900/90 text-sky-100'
              : 'bg-white/95 text-slate-800'
          }`}
        >
          {statusBadgeText}
        </div>
      )}

      {/* Background-Free Transparent Floating Speech Text */}
      {showSpeechBubble && speechText && !isAvoidingOverlay && (
        <div
          data-testid="companion-speech-bubble"
          data-bubble-style="transparent"
          style={{ textShadow: speechTextShadow }}
          className={`absolute ${bubbleVerticalClass} ${bubblePosClass} w-max max-w-[min(220px,calc(100vw-40px))] bg-transparent border-0 shadow-none px-1.5 py-0.5 text-[11px] sm:text-xs font-extrabold leading-snug tracking-normal whitespace-pre-wrap pointer-events-none select-none z-20 ${
            isDark ? 'text-white' : 'text-slate-900'
          }`}
        >
          <span className="block break-words">{speechText}</span>
        </div>
      )}

      {/* Subtle Ground Contact Shadow */}
      <div
        data-testid="companion-ground-shadow"
        className={`absolute -bottom-1.5 left-1/2 -translate-x-1/2 w-9 h-2 rounded-full pointer-events-none ${
          isLowMotion ? 'opacity-30' : 'blur-[3px] opacity-65'
        }`}
        style={{
          background:
            'radial-gradient(ellipse at center, rgba(15, 23, 42, 0.38) 0%, rgba(15, 23, 42, 0.14) 55%, transparent 78%)',
          boxShadow: `0 1px 8px ${palette.outerGlow}`,
        }}
      />

      {/* Sleeping Zzz indicator */}
      {state === 'sleeping' && !isAvoidingOverlay && (
        <div className="absolute -top-2 right-0 pointer-events-none">
          {isLowMotion ? (
            <span className="text-[10px] font-extrabold font-mono" style={{ color: palette.flameInner }}>
              Zzz
            </span>
          ) : (
            <>
              <motion.span
                animate={{ y: [2, -16], opacity: [0.2, 0.95, 0.2], x: [0, 4] }}
                transition={{ repeat: Infinity, duration: 2.8, ease: 'easeOut' }}
                className="text-[11px] font-extrabold font-mono"
                style={{ color: palette.flameInner }}
              >
                Z
              </motion.span>
              <motion.span
                animate={{ y: [0, -12], opacity: [0.2, 0.85, 0.2], x: [-5, 0] }}
                transition={{ repeat: Infinity, duration: 2.8, delay: 1.2, ease: 'easeOut' }}
                className="text-[9px] font-bold font-mono ml-1"
                style={{ color: palette.sparkColor }}
              >
                z
              </motion.span>
            </>
          )}
        </div>
      )}

      {/* Dancing / Humming Music Notes */}
      {(state === 'dancing' || state === 'humming') && !isAvoidingOverlay && (
        <div className="absolute -top-3 inset-x-0 flex justify-between px-1 pointer-events-none">
          {isLowMotion ? (
            <span className="text-[11px] font-bold" style={{ color: palette.sparkColor }}>
              ♪ ♫
            </span>
          ) : (
            <>
              <motion.span
                animate={{ y: [0, -12, 0], rotate: [-12, 12, -12] }}
                transition={{ repeat: Infinity, duration: 1.1 }}
                className="text-xs font-bold"
                style={{ color: palette.sparkColor }}
              >
                ♪
              </motion.span>
              <motion.span
                animate={{ y: [-4, -15, -4], rotate: [10, -10, 10] }}
                transition={{ repeat: Infinity, duration: 1.3, delay: 0.2 }}
                className="text-xs font-bold"
                style={{ color: palette.flameInner }}
              >
                ♫
              </motion.span>
            </>
          )}
        </div>
      )}

      {/* Angry Fiery Warning Sparks */}
      {state === 'angry' && !isAvoidingOverlay && !isLowMotion && (
        <div className="absolute -inset-2 pointer-events-none overflow-visible">
          <motion.span
            animate={{ y: [0, -10, 0], scale: [0.9, 1.25, 0.9] }}
            transition={{ repeat: Infinity, duration: 0.45 }}
            className="absolute -top-1 right-1 text-orange-400 text-xs font-extrabold"
          >
            ⚡
          </motion.span>
          <motion.span
            animate={{ y: [0, -8, 0], scale: [1.1, 0.85, 1.1] }}
            transition={{ repeat: Infinity, duration: 0.48, delay: 0.12 }}
            className="absolute -top-1 left-1 text-amber-300 text-xs font-extrabold"
          >
            💢
          </motion.span>
        </div>
      )}

      {/* Throwing Sparks Burst */}
      {(state === 'sparks' || state === 'story') && !isAvoidingOverlay && !isLowMotion && (
        <div className="absolute -inset-2 pointer-events-none overflow-visible">
          <motion.span
            animate={{ y: [0, -18], x: [-2, -12], opacity: [1, 0], scale: [0.8, 1.2] }}
            transition={{ repeat: Infinity, duration: 0.95, ease: 'easeOut' }}
            className="absolute top-1 left-1 text-xs font-bold"
            style={{ color: palette.flameInner }}
          >
            ✦
          </motion.span>
          <motion.span
            animate={{ y: [0, -20], x: [2, 13], opacity: [1, 0], scale: [0.9, 1.25] }}
            transition={{ repeat: Infinity, duration: 1.05, delay: 0.2, ease: 'easeOut' }}
            className="absolute top-1 right-1 text-xs font-bold"
            style={{ color: palette.sparkColor }}
          >
            ★
          </motion.span>
        </div>
      )}

      {/* Hiding Peekaboo Question Mark */}
      {state === 'hiding' && !isAvoidingOverlay && (
        <div
          className="absolute -top-2.5 left-1 pointer-events-none text-[11px] font-extrabold"
          style={{ color: palette.sparkColor }}
        >
          ؟
        </div>
      )}

      {/* Subtle Energy Particles */}
      {!isLowMotion &&
        !isAvoidingOverlay &&
        (state === 'idle' || state === 'thinking' || state === 'playing' || isDragging) && (
          <div className="absolute inset-0 pointer-events-none overflow-visible">
            <motion.div
              animate={{ y: [-2, -22], opacity: [0, 0.85, 0], x: [0, 4, 7] }}
              transition={{ repeat: Infinity, duration: 2.1, delay: 0.2 }}
              className="absolute top-2 left-3 w-1.5 h-1.5 rounded-full"
              style={{ backgroundColor: palette.sparkColor }}
            />
            <motion.div
              animate={{ y: [0, -24], opacity: [0, 0.8, 0], x: [0, -4, -2] }}
              transition={{ repeat: Infinity, duration: 2.5, delay: 0.9 }}
              className="absolute top-1 right-3 w-1.5 h-1.5 rounded-full"
              style={{ backgroundColor: palette.flameInner }}
            />
          </div>
        )}

      {/* Guiding Light Tip */}
      {!isLowMotion && state === 'guiding' && (
        <motion.div
          animate={{ scale: [1, 1.45, 1], opacity: [0.35, 0.85, 0.35] }}
          transition={{ repeat: Infinity, duration: 1.1 }}
          className="absolute -top-1.5 -right-1.5 w-4 h-4 rounded-full blur-[2px] pointer-events-none"
          style={{ backgroundColor: palette.sparkColor }}
        />
      )}

      {/* Rising Animated Hearts for Petting */}
      {state === 'petting' && !isAvoidingOverlay && (
        <div
          data-testid="companion-pet-hearts"
          className="absolute -inset-3 pointer-events-none overflow-visible"
        >
          {!isLowMotion && (
            <motion.div
              animate={{ scale: [0.95, 1.18, 0.95], opacity: [0.35, 0.72, 0.35] }}
              transition={{ repeat: Infinity, duration: 1.5, ease: 'easeInOut' }}
              className="absolute inset-0 rounded-full blur-md"
              style={{ backgroundColor: 'rgba(244, 63, 94, 0.32)' }}
            />
          )}
          {isLowMotion ? (
            <div className="absolute -top-2 inset-x-0 flex items-center justify-center gap-2 text-rose-500 font-bold text-xs">
              <span>♥</span>
              <span>♥</span>
            </div>
          ) : (
            <>
              <motion.span
                initial={{ opacity: 0, y: 8, scale: 0.7 }}
                animate={{ y: [-2, -28], x: [-2, -8, -4], opacity: [0, 1, 0], scale: [0.75, 1.15, 0.9] }}
                transition={{ repeat: Infinity, duration: 1.55, ease: 'easeOut' }}
                className="absolute top-2 left-2 text-rose-500 text-xs font-bold drop-shadow-xs"
              >
                ♥
              </motion.span>
              <motion.span
                initial={{ opacity: 0, y: 6, scale: 0.7 }}
                animate={{ y: [-4, -34], x: [0, 5, 2], opacity: [0, 1, 0], scale: [0.85, 1.25, 0.95] }}
                transition={{ repeat: Infinity, duration: 1.75, delay: 0.35, ease: 'easeOut' }}
                className="absolute top-0 left-1/2 -translate-x-1/2 text-pink-400 text-sm font-bold drop-shadow-xs"
              >
                ♥
              </motion.span>
              <motion.span
                initial={{ opacity: 0, y: 8, scale: 0.7 }}
                animate={{ y: [-2, -26], x: [2, 9, 4], opacity: [0, 1, 0], scale: [0.75, 1.1, 0.85] }}
                transition={{ repeat: Infinity, duration: 1.45, delay: 0.65, ease: 'easeOut' }}
                className="absolute top-2 right-2 text-rose-400 text-xs font-bold drop-shadow-xs"
              >
                ♥
              </motion.span>
            </>
          )}
        </div>
      )}

      {/* Refreshing Water Droplets */}
      {state === 'watering' && !isAvoidingOverlay && (
        <div
          data-testid="companion-water-drops"
          className="absolute -inset-3 pointer-events-none overflow-visible"
        >
          {isLowMotion ? (
            <div className="absolute -top-2 inset-x-0 flex items-center justify-center gap-2 text-sky-400 font-bold text-xs">
              <span>💧</span>
              <span>💧</span>
            </div>
          ) : (
            <>
              <motion.span
                animate={{ y: [-14, 16], x: [-4, -10], opacity: [0, 1, 0], scale: [0.8, 1.1, 0.75] }}
                transition={{ repeat: Infinity, duration: 1.15, ease: 'easeIn' }}
                className="absolute top-0 left-2 text-sky-400 text-xs font-bold"
              >
                💧
              </motion.span>
              <motion.span
                animate={{ y: [-18, 14], x: [0, 2], opacity: [0, 1, 0], scale: [0.85, 1.15, 0.8] }}
                transition={{ repeat: Infinity, duration: 1.0, delay: 0.25, ease: 'easeIn' }}
                className="absolute -top-1 left-1/2 -translate-x-1/2 text-cyan-300 text-xs font-bold"
              >
                💧
              </motion.span>
              <motion.span
                animate={{ y: [-14, 16], x: [4, 10], opacity: [0, 1, 0], scale: [0.8, 1.1, 0.75] }}
                transition={{ repeat: Infinity, duration: 1.2, delay: 0.5, ease: 'easeIn' }}
                className="absolute top-0 right-2 text-sky-400 text-xs font-bold"
              >
                💧
              </motion.span>
              <motion.div
                animate={{ scale: [0.7, 1.25], opacity: [0.65, 0] }}
                transition={{ repeat: Infinity, duration: 1.1, ease: 'easeOut' }}
                className="absolute bottom-0 left-1/2 -translate-x-1/2 w-10 h-2.5 rounded-full border border-sky-400/70"
              />
            </>
          )}
        </div>
      )}

      {/* Success Sparkles */}
      {!isLowMotion && state === 'success' && (
        <div className="absolute -inset-2 pointer-events-none flex items-center justify-center">
          <motion.span
            animate={{ scale: [0.7, 1.25, 0.9], rotate: [0, 60], y: [-4, -18] }}
            transition={{ duration: 0.9, ease: 'easeOut' }}
            className="absolute font-bold text-sm"
            style={{ color: palette.flameInner }}
          >
            ✦
          </motion.span>
          <motion.span
            animate={{ scale: [0.7, 1.15, 0.9], rotate: [0, -60], x: [-12, -20], y: [-2, -10] }}
            transition={{ duration: 0.8, delay: 0.1, ease: 'easeOut' }}
            className="absolute font-bold text-xs"
            style={{ color: palette.sparkColor }}
          >
            ★
          </motion.span>
        </div>
      )}

      {/* Always-Renderable SVG Wrapper */}
      {isLowMotion ? (
        <div
          style={{
            width: size,
            height: size,
            minWidth: size,
            minHeight: size,
            opacity: 1,
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
          }}
        >
          {svgElement}
        </div>
      ) : (
        <motion.div
          variants={characterVariants}
          initial={false}
          animate={state}
          style={{
            width: size,
            height: size,
            minWidth: size,
            minHeight: size,
            opacity: 1,
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
          }}
        >
          {svgElement}
        </motion.div>
      )}

      {/* Clean Optional Name Tag Under Companion */}
      {showNameTag && characterName && !isAvoidingOverlay && (
        <div className="pointer-events-none absolute -bottom-5 left-1/2 -translate-x-1/2 max-w-[100px] truncate rounded-lg bg-white/85 dark:bg-slate-900/85 border border-slate-200/70 dark:border-white/15 px-1.5 py-0.5 text-[9px] font-bold text-slate-700 dark:text-slate-200 shadow-xs">
          {characterName}
        </div>
      )}
    </div>
  );
};
