import React, { useEffect, useState } from 'react';
import { motion, type Variants } from 'motion/react';
import { SupportedLanguage } from '../utils/i18n';
import { BuiltInCharacterId, CompanionMood } from '../utils/companionConfig';

/** Every mood is available to every avatar shape (shape = silhouette only). */
export type FlameCharacterState = CompanionMood;

export const COMPANION_AVATAR_TEST_ID = 'companion-avatar';

export interface FlameCharacterProps {
  state?: FlameCharacterState;
  archetype?: BuiltInCharacterId;
  size?: number;
  accentColor?: string;
  isDark?: boolean;
  isDragging?: boolean;
  isAvoidingOverlay?: boolean;
  language?: SupportedLanguage;
  /** Motion level only. Never affects whether the avatar is visible. */
  reducedMotion?: boolean;
  /** Lite / Low-Spec mode: no heavy filters or endless loops. Never affects visibility. */
  lite?: boolean;
  className?: string;
  onClick?: () => void;
  showSpeechBubble?: boolean;
  speechText?: string;
  /** When given (and not Lite/reduced), the bubble types out and calls this for each tick. */
  onTypingTick?: () => void;
  bubbleAlign?: 'left' | 'right' | 'center';
  bubblePlacement?: 'top' | 'bottom';
  characterName?: string;
  showNameTag?: boolean;
  testId?: string;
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
  const mid = (cxLeft + cxRight) / 2;

  if (state === 'sleeping') {
    return (
      <g stroke="#0f172a" strokeWidth="2.6" strokeLinecap="round" fill="none">
        <path d={`M ${cxLeft - 5} ${cy} Q ${cxLeft} ${cy + 5} ${cxLeft + 5} ${cy}`} />
        <path d={`M ${cxRight - 5} ${cy} Q ${cxRight} ${cy + 5} ${cxRight + 5} ${cy}`} />
        <circle cx={mid} cy={cy + 9} r="2.1" fill="#0f172a" />
      </g>
    );
  }

  if (state === 'success' || state === 'playing' || state === 'dancing') {
    return (
      <g stroke="#0f172a" strokeWidth="2.8" strokeLinecap="round" fill="none">
        <path d={`M ${cxLeft - 5.5} ${cy} Q ${cxLeft} ${cy - 7} ${cxLeft + 5.5} ${cy}`} />
        <path d={`M ${cxRight - 5.5} ${cy} Q ${cxRight} ${cy - 7} ${cxRight + 5.5} ${cy}`} />
        <path
          d={`M ${mid - 7.5} ${cy + 7} Q ${mid} ${cy + 16} ${mid + 7.5} ${cy + 7} Z`}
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
          x1={mid - 5}
          y1={cy + 9}
          x2={mid + 5}
          y2={cy + 9.8}
          stroke="#0f172a"
          strokeWidth="2.2"
          strokeLinecap="round"
        />
      </g>
    );
  }

  if (state === 'hiding') {
    // Wide eyes peeking sideways + tiny "o" mouth, as if playing peekaboo
    return (
      <g>
        <ellipse cx={cxLeft + 3} cy={cy} rx="5.2" ry="6.6" fill="#ffffff" stroke="#0f172a" strokeWidth="1.6" />
        <circle cx={cxLeft + 5} cy={cy + 0.5} r="2.6" fill="#0f172a" />
        <ellipse cx={cxRight + 3} cy={cy} rx="5.2" ry="6.6" fill="#ffffff" stroke="#0f172a" strokeWidth="1.6" />
        <circle cx={cxRight + 5} cy={cy + 0.5} r="2.6" fill="#0f172a" />
        <ellipse cx={mid + 3} cy={cy + 12} rx="2.8" ry="3.2" fill="#0f172a" />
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
        <circle cx={mid} cy={cy + 10} r="2.7" fill="#0f172a" />
      ) : state === 'hover' || state === 'greeting' ? (
        <path
          d={`M ${mid - 7.5} ${cy + 7} Q ${mid} ${cy + 14.5} ${mid + 7.5} ${cy + 7}`}
          fill="none"
          stroke="#0f172a"
          strokeWidth="2.4"
          strokeLinecap="round"
        />
      ) : state === 'guiding' ? (
        <path
          d={`M ${mid - 6.5} ${cy + 8} Q ${mid + 1} ${cy + 13} ${mid + 7.5} ${cy + 7}`}
          fill="none"
          stroke="#0f172a"
          strokeWidth="2.2"
          strokeLinecap="round"
        />
      ) : (
        <path
          d={`M ${mid - 5.5} ${cy + 8} Q ${mid} ${cy + 12} ${mid + 5.5} ${cy + 8}`}
          fill="none"
          stroke="#0f172a"
          strokeWidth="2"
          strokeLinecap="round"
        />
      )}
    </g>
  );
}

function buildStarPoints(cx: number, cy: number, outer: number, inner: number, points: number): string {
  const coords: string[] = [];
  for (let i = 0; i < points * 2; i += 1) {
    const radius = i % 2 === 0 ? outer : inner;
    const angle = -Math.PI / 2 + (i * Math.PI) / points;
    coords.push(`${(cx + radius * Math.cos(angle)).toFixed(2)},${(cy + radius * Math.sin(angle)).toFixed(2)}`);
  }
  return coords.join(' ');
}

const SHARARA_STAR_POINTS = buildStarPoints(60, 63, 54, 31, 5);
const SHARARA_TIPS: Array<[number, number]> = Array.from({ length: 5 }, (_, i) => {
  const angle = -Math.PI / 2 + (i * 2 * Math.PI) / 5;
  return [60 + 54 * Math.cos(angle), 63 + 54 * Math.sin(angle)] as [number, number];
});

interface ShapeBodyProps {
  state: FlameCharacterState;
  isBlinking: boolean;
  palette: FlameColorPalette;
  uid: string;
  calm: boolean;
  lite: boolean;
  isDark: boolean;
}

function WameedBody({ state, isBlinking, palette, uid, calm }: ShapeBodyProps) {
  return (
    <g>
      {/* Glowing base */}
      <ellipse cx="60" cy="106" rx="27" ry="5" fill={palette.sparkColor} opacity="0.34" />
      {/* Organic flame / glowing drop silhouette */}
      <path
        d="M 60 8
           C 65 22 78 31 84 44
           C 91 54 96 63 95 77
           C 94 94 79 108 60 108
           C 41 108 26 94 25 77
           C 24 62 31 51 39 42
           C 46 33 55 21 60 8 Z"
        fill={`url(#charOuter-${uid})`}
      />
      {/* Top highlight */}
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
        fill={`url(#charCore-${uid})`}
      />
      {/* Glowing cheeks */}
      <ellipse cx="43" cy="74" rx="4.2" ry="2.4" fill={palette.blushColor} />
      <ellipse cx="77" cy="74" rx="4.2" ry="2.4" fill={palette.blushColor} />
      <CharacterFace state={state} isBlinking={isBlinking} cxLeft={50} cxRight={70} cy={68} />
      {/* Tiny embers around the flame (static dots stay visible even in calm mode) */}
      <circle cx="22" cy="40" r="2.2" fill={palette.sparkColor} opacity={calm ? 0.7 : 0.9} />
      <circle cx="100" cy="34" r="1.8" fill={palette.flameInner} opacity={calm ? 0.6 : 0.85} />
    </g>
  );
}

function RasedBody({ state, isBlinking, palette, uid, calm, lite }: ShapeBodyProps) {
  const ticks = [0, 90, 180, 270];
  return (
    <g>
      {/* Lens / smart-radar casing */}
      <circle cx="60" cy="62" r="46" fill={`url(#charOuter-${uid})`} />
      <circle
        cx="60"
        cy="62"
        r="39"
        fill="none"
        stroke={palette.flameInner}
        strokeWidth="2"
        strokeOpacity="0.6"
        strokeDasharray="2 6"
        strokeLinecap="round"
      />
      {ticks.map((deg) => (
        <line
          key={deg}
          x1="60"
          y1="12"
          x2="60"
          y2="19"
          stroke={palette.flameCore}
          strokeWidth="3"
          strokeLinecap="round"
          transform={`rotate(${deg} 60 62)`}
        />
      ))}
      {/* Glass lens */}
      <circle cx="60" cy="62" r="32" fill={`url(#charCore-${uid})`} />
      <circle cx="60" cy="62" r="32" fill="none" stroke={palette.flameCore} strokeOpacity="0.55" strokeWidth="1.6" />
      {/* Calm scan sweep (static wedge when motion is reduced / lite) */}
      {calm ? (
        <path d="M 60 62 L 60 30 A 32 32 0 0 1 82.6 39.4 Z" fill={palette.sparkColor} opacity="0.28" />
      ) : (
        <motion.g
          animate={{ rotate: 360 }}
          transition={{ repeat: Infinity, duration: 5.5, ease: 'linear' }}
          style={{ transformOrigin: '60px 62px' }}
        >
          <path d="M 60 62 L 60 30 A 32 32 0 0 1 82.6 39.4 Z" fill={palette.sparkColor} opacity="0.3" />
        </motion.g>
      )}
      <ellipse cx="42" cy="73" rx="3.8" ry="2.1" fill={palette.blushColor} />
      <ellipse cx="78" cy="73" rx="3.8" ry="2.1" fill={palette.blushColor} />
      <CharacterFace state={state} isBlinking={isBlinking} cxLeft={50} cxRight={70} cy={62} />
      {/* Focus indicator */}
      <circle cx="96" cy="28" r="4.2" fill={palette.sparkColor} />
      {!lite && <circle cx="96" cy="28" r="7" fill="none" stroke={palette.sparkColor} strokeOpacity="0.45" strokeWidth="1.4" />}
    </g>
  );
}

function ShararaBody({ state, isBlinking, palette, uid, calm, lite }: ShapeBodyProps) {
  return (
    <g>
      {/* Blinking star with glowing tips */}
      <polygon
        points={SHARARA_STAR_POINTS}
        fill={`url(#charOuter-${uid})`}
        stroke={`url(#charOuter-${uid})`}
        strokeWidth="9"
        strokeLinejoin="round"
      />
      <circle cx="60" cy="64" r="26" fill={`url(#charCore-${uid})`} />
      {SHARARA_TIPS.map(([tx, ty], i) =>
        calm ? (
          <circle key={i} cx={tx} cy={ty} r="3.4" fill={palette.flameCore} opacity="0.95" />
        ) : (
          <motion.circle
            key={i}
            cx={tx}
            cy={ty}
            r="3.4"
            fill={palette.flameCore}
            animate={{ opacity: [0.35, 1, 0.35], r: [2.4, 4.2, 2.4] }}
            transition={{ repeat: Infinity, duration: 1.2, delay: i * 0.18, ease: 'easeInOut' }}
            filter={lite ? undefined : `url(#charGlow-${uid})`}
          />
        )
      )}
      <ellipse cx="42" cy="74" rx="4" ry="2.3" fill={palette.blushColor} />
      <ellipse cx="78" cy="74" rx="4" ry="2.3" fill={palette.blushColor} />
      <CharacterFace state={state} isBlinking={isBlinking} cxLeft={50} cxRight={70} cy={64} />
    </g>
  );
}

function SukoonBody({ state, isBlinking, palette, uid }: ShapeBodyProps) {
  return (
    <g>
      {/* Soft calm cloud silhouette */}
      <path
        d="M 34 98
           C 16 98 10 78 26 70
           C 20 50 44 38 58 48
           C 66 30 96 34 96 58
           C 114 58 118 84 98 92
           C 96 97 90 98 86 98
           Z"
        fill={`url(#charOuter-${uid})`}
      />
      <path
        d="M 30 74 C 28 62 40 54 50 58"
        fill="none"
        stroke={palette.flameCore}
        strokeOpacity="0.6"
        strokeWidth="3"
        strokeLinecap="round"
      />
      <ellipse cx="60" cy="75" rx="31" ry="20" fill={`url(#charCore-${uid})`} />
      <ellipse cx="41" cy="80" rx="4.5" ry="2.5" fill={palette.blushColor} />
      <ellipse cx="79" cy="80" rx="4.5" ry="2.5" fill={palette.blushColor} />
      <CharacterFace state={state} isBlinking={isBlinking} cxLeft={50} cxRight={70} cy={72} />
    </g>
  );
}

function MidaniBody({ state, isBlinking, palette, uid, isDark }: ShapeBodyProps) {
  // High-contrast outline keeps the compact buddy crisp on any background.
  const outline = isDark ? '#f1f5f9' : '#0f172a';
  return (
    <g>
      {/* Compact body */}
      <rect
        x="22"
        y="42"
        width="76"
        height="62"
        rx="22"
        fill={`url(#charOuter-${uid})`}
        stroke={outline}
        strokeWidth="3.5"
      />
      {/* Little hands */}
      <circle cx="17" cy="78" r="8" fill={palette.flameInner} stroke={outline} strokeWidth="3" />
      <circle cx="103" cy="78" r="8" fill={palette.flameInner} stroke={outline} strokeWidth="3" />
      {/* Field helmet */}
      <path
        d="M 28 48 C 28 20 92 20 92 48 Z"
        fill={palette.flameInner}
        stroke={outline}
        strokeWidth="3.5"
        strokeLinejoin="round"
      />
      <rect x="56" y="24" width="8" height="18" rx="3" fill={palette.flameCore} opacity="0.95" />
      <rect x="23" y="46" width="74" height="8" rx="4" fill={palette.flameMid} stroke={outline} strokeWidth="3" />
      {/* Face panel */}
      <rect x="34" y="58" width="52" height="38" rx="14" fill={`url(#charCore-${uid})`} />
      <ellipse cx="42" cy="84" rx="3.6" ry="2" fill={palette.blushColor} />
      <ellipse cx="78" cy="84" rx="3.6" ry="2" fill={palette.blushColor} />
      <CharacterFace state={state} isBlinking={isBlinking} cxLeft={50} cxRight={70} cy={74} />
    </g>
  );
}


const ANIMAL_LINE = '#0f172a';

function AnimalBelly({ uid, cx = 60, cy = 80, rx = 24, ry = 20 }: { uid: string; cx?: number; cy?: number; rx?: number; ry?: number }) {
  return <ellipse cx={cx} cy={cy} rx={rx} ry={ry} fill={`url(#charCore-${uid})`} />;
}

function Cheeks({ palette, y = 82 }: { palette: FlameColorPalette; y?: number }) {
  return (
    <>
      <ellipse cx="42" cy={y} rx="4.5" ry="2.6" fill={palette.blushColor} />
      <ellipse cx="78" cy={y} rx="4.5" ry="2.6" fill={palette.blushColor} />
    </>
  );
}

function PenguinBody({ state, isBlinking, palette, uid }: ShapeBodyProps) {
  return (
    <g>
      <ellipse cx="22" cy="78" rx="8" ry="17" transform="rotate(14 22 78)" fill={palette.flameMid} />
      <ellipse cx="98" cy="78" rx="8" ry="17" transform="rotate(-14 98 78)" fill={palette.flameMid} />
      <ellipse cx="60" cy="68" rx="36" ry="42" fill={`url(#charOuter-${uid})`} />
      <ellipse cx="60" cy="80" rx="25" ry="29" fill={`url(#charCore-${uid})`} />
      <path d="M 54 76 L 66 76 L 60 86 Z" fill="#f59e0b" stroke={ANIMAL_LINE} strokeWidth="1.4" strokeLinejoin="round" />
      <ellipse cx="46" cy="110" rx="11" ry="4.5" fill="#f59e0b" />
      <ellipse cx="74" cy="110" rx="11" ry="4.5" fill="#f59e0b" />
      <Cheeks palette={palette} y={80} />
      <CharacterFace state={state} isBlinking={isBlinking} cxLeft={50} cxRight={70} cy={66} />
    </g>
  );
}

function BearBody({ state, isBlinking, palette, uid }: ShapeBodyProps) {
  return (
    <g>
      <circle cx="30" cy="38" r="14" fill={`url(#charOuter-${uid})`} />
      <circle cx="90" cy="38" r="14" fill={`url(#charOuter-${uid})`} />
      <circle cx="30" cy="38" r="7" fill={palette.flameInner} />
      <circle cx="90" cy="38" r="7" fill={palette.flameInner} />
      <ellipse cx="60" cy="108" rx="26" ry="9" fill={`url(#charOuter-${uid})`} />
      <circle cx="60" cy="68" r="40" fill={`url(#charOuter-${uid})`} />
      <ellipse cx="60" cy="82" rx="19" ry="14" fill={`url(#charCore-${uid})`} />
      <ellipse cx="60" cy="76" rx="5" ry="3.4" fill={ANIMAL_LINE} />
      <Cheeks palette={palette} y={84} />
      <CharacterFace state={state} isBlinking={isBlinking} cxLeft={46} cxRight={74} cy={62} />
    </g>
  );
}

function FoxBody({ state, isBlinking, palette, uid }: ShapeBodyProps) {
  return (
    <g>
      <path d="M 96 92 C 116 88 118 66 108 56 C 110 74 100 80 90 82 Z" fill={palette.flameMid} />
      <path d="M 20 52 L 24 14 L 52 34 Z" fill={`url(#charOuter-${uid})`} />
      <path d="M 100 52 L 96 14 L 68 34 Z" fill={`url(#charOuter-${uid})`} />
      <path d="M 26 40 L 28 24 L 40 34 Z" fill={palette.flameInner} />
      <path d="M 94 40 L 92 24 L 80 34 Z" fill={palette.flameInner} />
      <path d="M 14 62 C 14 36 106 36 106 62 C 106 92 82 106 60 106 C 38 106 14 92 14 62 Z" fill={`url(#charOuter-${uid})`} />
      <path d="M 28 74 C 40 70 52 90 60 100 C 68 90 80 70 92 74 C 86 96 72 104 60 104 C 48 104 34 96 28 74 Z" fill={`url(#charCore-${uid})`} />
      <ellipse cx="60" cy="90" rx="4" ry="3" fill={ANIMAL_LINE} />
      <CharacterFace state={state} isBlinking={isBlinking} cxLeft={46} cxRight={74} cy={66} />
    </g>
  );
}

function OwlBody({ state, isBlinking, palette, uid }: ShapeBodyProps) {
  return (
    <g>
      <path d="M 24 44 L 20 16 L 44 32 Z" fill={`url(#charOuter-${uid})`} />
      <path d="M 96 44 L 100 16 L 76 32 Z" fill={`url(#charOuter-${uid})`} />
      <ellipse cx="60" cy="68" rx="38" ry="40" fill={`url(#charOuter-${uid})`} />
      <ellipse cx="22" cy="76" rx="9" ry="20" transform="rotate(10 22 76)" fill={palette.flameMid} />
      <ellipse cx="98" cy="76" rx="9" ry="20" transform="rotate(-10 98 76)" fill={palette.flameMid} />
      <circle cx="46" cy="58" r="15" fill={`url(#charCore-${uid})`} />
      <circle cx="74" cy="58" r="15" fill={`url(#charCore-${uid})`} />
      <ellipse cx="60" cy="90" rx="19" ry="14" fill={`url(#charCore-${uid})`} />
      <path d="M 55 68 L 65 68 L 60 78 Z" fill="#f59e0b" stroke={ANIMAL_LINE} strokeWidth="1.3" strokeLinejoin="round" />
      <CharacterFace state={state} isBlinking={isBlinking} cxLeft={46} cxRight={74} cy={58} />
    </g>
  );
}

function CatBody({ state, isBlinking, palette, uid }: ShapeBodyProps) {
  return (
    <g>
      <path d="M 94 94 C 118 96 120 66 108 60" fill="none" stroke={palette.flameMid} strokeWidth="9" strokeLinecap="round" />
      <path d="M 18 54 L 22 12 L 54 34 Z" fill={`url(#charOuter-${uid})`} />
      <path d="M 102 54 L 98 12 L 66 34 Z" fill={`url(#charOuter-${uid})`} />
      <path d="M 25 40 L 27 24 L 40 33 Z" fill={palette.blushColor} />
      <path d="M 95 40 L 93 24 L 80 33 Z" fill={palette.blushColor} />
      <ellipse cx="60" cy="70" rx="42" ry="36" fill={`url(#charOuter-${uid})`} />
      <ellipse cx="60" cy="82" rx="20" ry="13" fill={`url(#charCore-${uid})`} />
      <path d="M 56 76 L 64 76 L 60 81 Z" fill={palette.blushColor} />
      <g stroke={ANIMAL_LINE} strokeWidth="1.4" strokeLinecap="round" opacity="0.7">
        <path d="M 30 80 L 12 76" />
        <path d="M 30 85 L 12 88" />
        <path d="M 90 80 L 108 76" />
        <path d="M 90 85 L 108 88" />
      </g>
      <CharacterFace state={state} isBlinking={isBlinking} cxLeft={46} cxRight={74} cy={64} />
    </g>
  );
}

function RabbitBody({ state, isBlinking, palette, uid }: ShapeBodyProps) {
  return (
    <g>
      <ellipse cx="42" cy="26" rx="10" ry="26" transform="rotate(-8 42 26)" fill={`url(#charOuter-${uid})`} />
      <ellipse cx="78" cy="26" rx="10" ry="26" transform="rotate(8 78 26)" fill={`url(#charOuter-${uid})`} />
      <ellipse cx="42" cy="28" rx="5" ry="18" transform="rotate(-8 42 28)" fill={palette.blushColor} />
      <ellipse cx="78" cy="28" rx="5" ry="18" transform="rotate(8 78 28)" fill={palette.blushColor} />
      <ellipse cx="60" cy="76" rx="40" ry="34" fill={`url(#charOuter-${uid})`} />
      <ellipse cx="60" cy="88" rx="17" ry="12" fill={`url(#charCore-${uid})`} />
      <ellipse cx="60" cy="80" rx="4" ry="3" fill={palette.blushColor} />
      <rect x="57" y="86" width="6" height="7" rx="2" fill="#fff" stroke={ANIMAL_LINE} strokeWidth="1" />
      <Cheeks palette={palette} y={84} />
      <CharacterFace state={state} isBlinking={isBlinking} cxLeft={46} cxRight={74} cy={68} />
    </g>
  );
}

function DragonBody({ state, isBlinking, palette, uid }: ShapeBodyProps) {
  return (
    <g>
      <path d="M 18 76 C 2 50 14 36 30 54 C 24 62 24 70 28 78 Z" fill={palette.flameMid} />
      <path d="M 102 76 C 118 50 106 36 90 54 C 96 62 96 70 92 78 Z" fill={palette.flameMid} />
      <path d="M 34 38 L 28 12 L 48 30 Z" fill="#fde68a" stroke={ANIMAL_LINE} strokeWidth="1.3" strokeLinejoin="round" />
      <path d="M 86 38 L 92 12 L 72 30 Z" fill="#fde68a" stroke={ANIMAL_LINE} strokeWidth="1.3" strokeLinejoin="round" />
      <ellipse cx="60" cy="72" rx="38" ry="36" fill={`url(#charOuter-${uid})`} />
      <path d="M 52 36 L 60 24 L 68 36 Z" fill={palette.flameInner} />
      <ellipse cx="60" cy="86" rx="22" ry="16" fill={`url(#charCore-${uid})`} />
      <circle cx="53" cy="82" r="1.8" fill={ANIMAL_LINE} />
      <circle cx="67" cy="82" r="1.8" fill={ANIMAL_LINE} />
      <path d="M 96 100 C 112 104 116 94 110 88" fill="none" stroke={palette.flameMid} strokeWidth="7" strokeLinecap="round" />
      <Cheeks palette={palette} y={80} />
      <CharacterFace state={state} isBlinking={isBlinking} cxLeft={46} cxRight={74} cy={66} />
    </g>
  );
}

function ShapeBody(props: ShapeBodyProps & { archetype: BuiltInCharacterId }) {
  const { archetype, ...body } = props;
  switch (archetype) {
    case 'rased': return <RasedBody {...body} />;
    case 'sharara': return <ShararaBody {...body} />;
    case 'sukoon': return <SukoonBody {...body} />;
    case 'midani': return <MidaniBody {...body} />;
    case 'penguin': return <PenguinBody {...body} />;
    case 'bear': return <BearBody {...body} />;
    case 'fox': return <FoxBody {...body} />;
    case 'owl': return <OwlBody {...body} />;
    case 'cat': return <CatBody {...body} />;
    case 'rabbit': return <RabbitBody {...body} />;
    case 'dragon': return <DragonBody {...body} />;
    default: return <WameedBody {...body} />;
  }
}

function fillVariant(partial: {
  x?: number | number[];
  y?: number | number[];
  rotate?: number | number[];
  scale?: number | number[];
  transition?: Record<string, unknown>;
}) {
  // Every variant sets every channel (incl. opacity: 1) so switching moods can never leave
  // the avatar half-faded, shifted or hidden.
  return {
    x: 0,
    y: 0,
    rotate: 0,
    scale: 1,
    opacity: 1,
    transition: { duration: 0.2 },
    ...partial,
  } as never;
}


function useTypedText(text: string, enabled: boolean, onTick?: () => void): string {
  const [shown, setShown] = useState(text);
  useEffect(() => {
    if (!enabled) {
      setShown(text);
      return;
    }
    let i = 0;
    setShown('');
    const id = window.setInterval(() => {
      i += 1;
      setShown(text.slice(0, i));
      if (i % 2 === 0) onTick?.();
      if (i >= text.length) window.clearInterval(id);
    }, 34);
    return () => window.clearInterval(id);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [text, enabled]);
  return shown;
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
  lite = false,
  className = '',
  onClick,
  showSpeechBubble = false,
  speechText = '',
  onTypingTick,
  bubbleAlign = 'right',
  bubblePlacement = 'top',
  characterName,
  showNameTag = false,
  testId = COMPANION_AVATAR_TEST_ID,
}) => {
  const [isBlinking, setIsBlinking] = useState(false);
  const [sysReducedMotion, setSysReducedMotion] = useState(false);
  const uid = React.useId().replace(/[^a-zA-Z0-9_-]/g, '');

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

  const prefersReduced = controlledReducedMotion ?? sysReducedMotion;
  // Motion level only: visibility is independent of both flags.
  const calm = Boolean(prefersReduced || lite);
  const typedSpeech = useTypedText(speechText, Boolean(onTypingTick) && !calm && Boolean(showSpeechBubble), onTypingTick);
  const palette = resolveFlamePalette(accentColor, isDark);

  useEffect(() => {
    if (
      calm ||
      state === 'thinking' ||
      state === 'success' ||
      state === 'sleeping' ||
      state === 'bored' ||
      state === 'hiding'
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
  }, [calm, state]);

  const calmScale = isAvoidingOverlay ? 0.86 : archetype === 'sukoon' ? 0.96 : 1;
  const loop = (duration: number) => ({ repeat: Infinity, duration, ease: 'easeInOut' as const });

  const characterVariants = {
    idle: fillVariant({
      y: isAvoidingOverlay || calm ? 0 : archetype === 'sukoon' ? [0, -2.5, 0] : [0, -4, 0],
      rotate: isDragging
        ? [7, 11, 7]
        : isAvoidingOverlay || calm
        ? 0
        : archetype === 'sharara'
        ? [-3.5, 3.5, -3.5]
        : archetype === 'sukoon'
        ? [-0.8, 0.8, -0.8]
        : [-1.8, 1.8, -1.8],
      scale: isDragging ? 1.08 : calmScale,
      transition:
        calm || isAvoidingOverlay
          ? { duration: 0.2 }
          : loop(archetype === 'sharara' ? 1.9 : archetype === 'sukoon' ? 3.8 : 2.8),
    }),
    greeting: fillVariant({
      y: calm ? 0 : [0, -3, 0],
      rotate: calm ? 0 : [-2, 2, -2],
      scale: 1.05,
      transition: calm ? { duration: 0.2 } : loop(1.6),
    }),
    hover: fillVariant({
      scale: isDragging ? 1.1 : 1.08,
      rotate: isDragging ? 9 : 3,
      y: -4,
      transition: { duration: 0.18, ease: 'easeOut' },
    }),
    thinking: fillVariant({
      rotate: calm ? 0 : [-4, 4, -4],
      y: calm ? 0 : [-2, 2, -2],
      scale: 1.04,
      transition: calm ? { duration: 0.1 } : loop(1.3),
    }),
    guiding: fillVariant({
      rotate: calm ? -4 : [-8, -3, -8],
      x: calm ? 0 : [0, 3, 0],
      scale: 1.06,
      transition: calm ? { duration: 0.1 } : loop(1.4),
    }),
    success: fillVariant({
      y: calm ? 0 : [0, -10, 0, -4, 0],
      scale: calm ? 1.05 : [1, 1.12, 1.04, 1.08, 1],
      rotate: calm ? 0 : [0, -6, 6, -3, 0],
      transition: { duration: 0.75, ease: 'easeOut' },
    }),
    playing: fillVariant({
      y: calm ? 0 : [0, -8, 0, -5, 0],
      rotate: calm ? 0 : [-5, 5, -5],
      scale: 1.06,
      transition: calm ? { duration: 0.1 } : loop(1.4),
    }),
    dancing: fillVariant({
      y: calm ? 0 : [0, -7, 0, -7, 0],
      rotate: calm ? 0 : [-9, 9, -9],
      scale: 1.06,
      transition: calm ? { duration: 0.1 } : loop(1.1),
    }),
    hiding: fillVariant({
      x: calm ? 0 : [0, 3, 0],
      rotate: 10,
      scale: 0.9,
      transition: calm ? { duration: 0.1 } : loop(2.2),
    }),
    bored: fillVariant({
      y: calm ? 0 : [0, 2, 0],
      rotate: calm ? 0 : [-2.5, 0, -2.5],
      scale: 0.96,
      transition: calm ? { duration: 0.1 } : loop(4.2),
    }),
    sleeping: fillVariant({
      y: calm ? 0 : [0, 2.5, 0],
      rotate: isAvoidingOverlay || calm ? 0 : [-1, 1, -1],
      scale: 0.94,
      transition: calm ? { duration: 0.2 } : loop(4.6),
    }),
  } as unknown as Variants;

  const bubblePosClass =
    bubbleAlign === 'left'
      ? 'left-0'
      : bubbleAlign === 'center'
      ? 'left-1/2 -translate-x-1/2'
      : 'right-0';
  const bubbleVerticalClass = bubblePlacement === 'bottom' ? 'top-[calc(100%+22px)]' : '-top-11';

  const ariaLabel =
    language === 'en'
      ? `${characterName || 'Companion'} (${archetype}, ${state})`
      : `${characterName || 'الرفيق التفاعلي'} (${archetype}, ${state})`;

  const bodyProps: ShapeBodyProps = {
    state,
    isBlinking,
    palette,
    uid,
    calm,
    lite,
    isDark,
  };
  const questionMark = language === 'en' ? '?' : '؟';

  return (
    <div
      onClick={onClick}
      data-testid={testId}
      data-companion-shape={archetype}
      data-companion-state={state}
      data-companion-visible="true"
      data-companion-lite={lite ? 'true' : 'false'}
      className={`relative inline-flex items-center justify-center select-none transition-opacity duration-300 ${
        isAvoidingOverlay ? 'opacity-70' : 'opacity-100'
      } ${className}`}
      style={{ width: size, height: size, minWidth: size, minHeight: size }}
      role="img"
      aria-label={ariaLabel}
    >
      {/* Contextual Viewport-Safe Speech Bubble */}
      {showSpeechBubble && speechText && !isAvoidingOverlay && (
        <div
          data-testid="companion-speech-bubble"
          className={`absolute ${bubbleVerticalClass} ${bubblePosClass} w-max max-w-[210px] whitespace-normal break-words text-center leading-snug bg-white/95 dark:bg-slate-800/95 text-slate-800 dark:text-slate-100 text-[11px] font-bold px-3 py-1.5 rounded-2xl shadow-xl border border-slate-200/80 dark:border-slate-700/80 pointer-events-none z-30 flex items-center gap-1 ${
            lite ? '' : 'backdrop-blur-md'
          }`}
        >
          <span className="line-clamp-2">{typedSpeech}</span>
        </div>
      )}

      {/* Ground Contact Shadow */}
      <div
        className={`absolute -bottom-1 left-1/2 -translate-x-1/2 w-7 h-1.5 rounded-full opacity-45 pointer-events-none ${
          lite ? '' : 'blur-[4px]'
        }`}
        style={{ backgroundColor: palette.outerGlow }}
      />

      {/* Sleeping Zzz particles */}
      {state === 'sleeping' && !isAvoidingOverlay && (
        <div className="absolute -top-2 right-0 pointer-events-none">
          {calm ? (
            <span className="text-[11px] font-extrabold font-mono" style={{ color: palette.flameInner }}>
              Zz
            </span>
          ) : (
            <>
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
            </>
          )}
        </div>
      )}

      {/* Subtle Energy Particles (skipped in calm / lite mode) */}
      {!calm &&
        !isAvoidingOverlay &&
        (state === 'idle' || state === 'thinking' || state === 'playing' || state === 'greeting' || isDragging) && (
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

      {/* Dancing music notes */}
      {state === 'dancing' && !isAvoidingOverlay && (
        <div className="absolute -inset-2 pointer-events-none" data-testid="companion-music-notes">
          {calm ? (
            <>
              <span className="absolute -top-3 left-0 text-sm font-bold" style={{ color: palette.flameInner }}>
                ♪
              </span>
              <span className="absolute -top-4 right-0 text-xs font-bold" style={{ color: palette.sparkColor }}>
                ♫
              </span>
            </>
          ) : (
            <>
              <motion.span
                animate={{ y: [0, -18], x: [0, -5], opacity: [0, 1, 0], rotate: [-10, 10] }}
                transition={{ repeat: Infinity, duration: 1.6, ease: 'easeOut' }}
                className="absolute top-0 left-0 text-sm font-bold"
                style={{ color: palette.flameInner }}
              >
                ♪
              </motion.span>
              <motion.span
                animate={{ y: [0, -22], x: [0, 6], opacity: [0, 1, 0], rotate: [10, -10] }}
                transition={{ repeat: Infinity, duration: 1.8, delay: 0.5, ease: 'easeOut' }}
                className="absolute top-0 right-0 text-xs font-bold"
                style={{ color: palette.sparkColor }}
              >
                ♫
              </motion.span>
            </>
          )}
        </div>
      )}

      {/* Peekaboo question marks */}
      {state === 'hiding' && !isAvoidingOverlay && (
        <div className="absolute -inset-2 pointer-events-none" data-testid="companion-question-marks">
          <span className="absolute -top-3 left-1 text-sm font-extrabold" style={{ color: palette.flameInner }}>
            {questionMark}
          </span>
          <span className="absolute -top-4 right-1 text-xs font-extrabold" style={{ color: palette.sparkColor }}>
            {questionMark}
          </span>
        </div>
      )}

      {/* Guiding Light Tip */}
      {state === 'guiding' &&
        (calm ? (
          <div
            className="absolute -top-1.5 -right-1.5 w-5 h-5 rounded-full pointer-events-none opacity-70"
            style={{ backgroundColor: palette.sparkColor }}
          />
        ) : (
          <motion.div
            animate={{ scale: [1, 1.55, 1], opacity: [0.35, 0.85, 0.35] }}
            transition={{ repeat: Infinity, duration: 1.1 }}
            className="absolute -top-1.5 -right-1.5 w-5 h-5 rounded-full blur-[2px] pointer-events-none"
            style={{ backgroundColor: palette.sparkColor }}
          />
        ))}

      {/* Success Sparkles */}
      {state === 'success' &&
        (calm ? (
          <div className="absolute -inset-2 pointer-events-none flex items-center justify-center">
            <span className="absolute -top-2 text-sm font-bold" style={{ color: palette.flameInner }}>
              ✦
            </span>
          </div>
        ) : (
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
        ))}

      {/* Avatar SVG: one shared mood system, five distinct silhouettes */}
      <motion.svg
        key={archetype}
        data-testid={`${testId}-svg`}
        width={size}
        height={size}
        viewBox="0 0 120 120"
        className="overflow-visible shrink-0 block"
        style={{
          width: size,
          height: size,
          minWidth: size,
          minHeight: size,
          opacity: 1,
          // Heavy drop-shadow is skipped in Lite mode; the avatar stays fully visible.
          filter: lite ? undefined : `drop-shadow(0 6px 14px ${palette.outerGlow})`,
        }}
        initial={calm ? false : { scale: 0.9 }}
        variants={characterVariants}
        animate={state}
      >
        <defs>
          <linearGradient id={`charOuter-${uid}`} x1="0%" y1="100%" x2="0%" y2="0%">
            <stop offset="0%" stopColor={palette.flameOuter} />
            <stop offset="55%" stopColor={palette.flameMid} />
            <stop offset="100%" stopColor={palette.flameInner} />
          </linearGradient>
          <radialGradient id={`charCore-${uid}`} cx="50%" cy="62%" r="48%">
            <stop offset="0%" stopColor={palette.flameCore} />
            <stop offset="50%" stopColor={palette.flameInner} />
            <stop offset="100%" stopColor={palette.flameMid} stopOpacity="0.86" />
          </radialGradient>
          <filter id={`charGlow-${uid}`} x="-60%" y="-60%" width="220%" height="220%">
            <feGaussianBlur stdDeviation="2.2" result="blur" />
            <feMerge>
              <feMergeNode in="blur" />
              <feMergeNode in="SourceGraphic" />
            </feMerge>
          </filter>
        </defs>

        <ShapeBody {...bodyProps} archetype={archetype} />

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

        {state === 'greeting' && (
          <g data-testid="companion-wave-arm">
            <path
              d="M 90 80 C 100 76 106 68 108 58"
              fill="none"
              stroke={palette.flameInner}
              strokeWidth="5"
              strokeLinecap="round"
            />
            {calm ? (
              <circle cx="108" cy="54" r="5.5" fill={palette.flameCore} stroke={palette.flameOuter} strokeWidth="1.4" />
            ) : (
              <motion.circle
                cx="108"
                cy="54"
                r="5.5"
                fill={palette.flameCore}
                stroke={palette.flameOuter}
                strokeWidth="1.4"
                animate={{ cx: [104, 114, 104], cy: [56, 50, 56] }}
                transition={{ repeat: Infinity, duration: 0.8, ease: 'easeInOut' }}
              />
            )}
          </g>
        )}

        {state === 'hiding' && (
          <g>
            <circle cx="40" cy="84" r="8" fill={palette.flameInner} stroke={palette.flameOuter} strokeWidth="1.4" />
            <circle cx="80" cy="84" r="8" fill={palette.flameInner} stroke={palette.flameOuter} strokeWidth="1.4" />
          </g>
        )}
      </motion.svg>

      {/* Clean Optional Name Tag Under Companion (always paired with a visible avatar) */}
      {showNameTag && characterName && !isAvoidingOverlay && (
        <div
          data-testid="companion-name-tag"
          className="pointer-events-none absolute -bottom-5 left-1/2 -translate-x-1/2 max-w-[100px] truncate rounded-lg bg-white/85 dark:bg-slate-900/85 border border-slate-200/70 dark:border-white/15 px-1.5 py-0.5 text-[9px] font-bold text-slate-700 dark:text-slate-200 shadow-xs"
        >
          {characterName}
        </div>
      )}
    </div>
  );
};
