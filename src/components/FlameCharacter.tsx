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
  lowSpecMode?: boolean;
  className?: string;
  onClick?: () => void;
  showSpeechBubble?: boolean;
  speechText?: string;
  bubbleAlign?: 'left' | 'right' | 'center';
  bubblePlacement?: 'top' | 'bottom';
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

function getHandsAnchors(archetype: BuiltInCharacterId): { leftX: number; rightX: number; y: number } {
  switch (archetype) {
    case 'rased':
      return { leftX: 19, rightX: 101, y: 69 };
    case 'sharara':
      return { leftX: 27, rightX: 93, y: 68 };
    case 'sukoon':
      return { leftX: 16, rightX: 104, y: 74 };
    case 'maidani':
      return { leftX: 20, rightX: 100, y: 68 };
    case 'penguin':
    case 'bear':
    case 'fox':
    case 'owl':
    case 'cat':
    case 'rabbit':
    case 'dragon':
      return { leftX: 22, rightX: 98, y: 70 };
    case 'wameed':
    default:
      return { leftX: 27, rightX: 93, y: 74 };
  }
}

function CharacterHands({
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
  const { leftX, rightX, y } = getHandsAnchors(archetype);

  const renderPalm = (cx: number, cy: number, radius = 4.6, highFive = false) => (
    <g>
      <circle
        cx={cx}
        cy={cy}
        r={radius}
        fill={palette.flameCore}
        stroke={palette.flameOuter}
        strokeWidth="2.1"
      />
      {highFive && (
        <g stroke={palette.flameInner} strokeWidth="1.7" strokeLinecap="round">
          <line x1={cx - 4} y1={cy - radius - 2} x2={cx - 5.5} y2={cy - radius - 6} />
          <line x1={cx} y1={cy - radius - 2.5} x2={cx} y2={cy - radius - 7.5} />
          <line x1={cx + 4} y1={cy - radius - 2} x2={cx + 5.5} y2={cy - radius - 6} />
        </g>
      )}
    </g>
  );

  const renderArm = (
    d: string,
    endX: number,
    endY: number,
    opts?: { highFive?: boolean; radius?: number }
  ) => (
    <g>
      <path
        d={d}
        fill="none"
        stroke={palette.flameOuter}
        strokeWidth="6.2"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      <path
        d={d}
        fill="none"
        stroke={palette.flameInner}
        strokeWidth="3.2"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      {renderPalm(endX, endY, opts?.radius ?? 4.5, opts?.highFive)}
    </g>
  );

  // State-specific articulated limb poses shared identically across ALL 5 avatar shapes
  if (state === 'dancing') {
    const leftArm = renderArm(
      `M ${leftX} ${y} Q ${leftX - 11} ${y - 8} ${leftX - 14} ${y - 22}`,
      leftX - 14,
      y - 22
    );
    const rightArm = renderArm(
      `M ${rightX} ${y} Q ${rightX + 11} ${y - 6} ${rightX + 14} ${y - 18}`,
      rightX + 14,
      y - 18
    );

    if (isLowMotion) {
      return (
        <g data-testid="companion-hands" data-hands-state={state} data-hands-archetype={archetype}>
          {leftArm}
          {rightArm}
        </g>
      );
    }

    return (
      <g data-testid="companion-hands" data-hands-state={state} data-hands-archetype={archetype}>
        <motion.g
          style={{ transformOrigin: `${leftX}px ${y}px` }}
          animate={{ rotate: [-18, 18, -18] }}
          transition={{ repeat: Infinity, duration: 0.65, ease: 'easeInOut' }}
        >
          {leftArm}
        </motion.g>
        <motion.g
          style={{ transformOrigin: `${rightX}px ${y}px` }}
          animate={{ rotate: [18, -18, 18] }}
          transition={{ repeat: Infinity, duration: 0.65, ease: 'easeInOut' }}
        >
          {rightArm}
        </motion.g>
      </g>
    );
  }

  if (state === 'playing') {
    // High-Five / energetic playful wave!
    const leftArm = renderArm(
      `M ${leftX} ${y} Q ${leftX - 12} ${y - 4} ${leftX - 14} ${y - 14}`,
      leftX - 14,
      y - 14
    );
    const rightHighFive = renderArm(
      `M ${rightX} ${y} Q ${rightX + 12} ${y - 14} ${rightX + 14} ${y - 29}`,
      rightX + 14,
      y - 29,
      { highFive: true, radius: 5.2 }
    );

    if (isLowMotion) {
      return (
        <g data-testid="companion-hands" data-hands-state={state} data-hands-archetype={archetype}>
          {leftArm}
          {rightHighFive}
        </g>
      );
    }

    return (
      <g data-testid="companion-hands" data-hands-state={state} data-hands-archetype={archetype}>
        <motion.g
          style={{ transformOrigin: `${leftX}px ${y}px` }}
          animate={{ rotate: [-6, 8, -6] }}
          transition={{ repeat: Infinity, duration: 0.9, ease: 'easeInOut' }}
        >
          {leftArm}
        </motion.g>
        <motion.g
          style={{ transformOrigin: `${rightX}px ${y}px` }}
          animate={{ rotate: [-8, 14, -8], scale: [1, 1.08, 1] }}
          transition={{ repeat: Infinity, duration: 0.75, ease: 'easeInOut' }}
        >
          {rightHighFive}
        </motion.g>
      </g>
    );
  }

  if (state === 'success') {
    // Joyful raised cheering hands
    const leftCheer = renderArm(
      `M ${leftX} ${y - 2} Q ${leftX - 11} ${y - 16} ${leftX - 10} ${y - 29}`,
      leftX - 10,
      y - 29
    );
    const rightCheer = renderArm(
      `M ${rightX} ${y - 2} Q ${rightX + 11} ${y - 16} ${rightX + 10} ${y - 29}`,
      rightX + 10,
      y - 29
    );
    return (
      <g data-testid="companion-hands" data-hands-state={state} data-hands-archetype={archetype}>
        {isLowMotion ? (
          <>
            {leftCheer}
            {rightCheer}
          </>
        ) : (
          <>
            <motion.g
              style={{ transformOrigin: `${leftX}px ${y}px` }}
              animate={{ rotate: [-10, 10, -10] }}
              transition={{ duration: 0.75, ease: 'easeInOut' }}
            >
              {leftCheer}
            </motion.g>
            <motion.g
              style={{ transformOrigin: `${rightX}px ${y}px` }}
              animate={{ rotate: [10, -10, 10] }}
              transition={{ duration: 0.75, ease: 'easeInOut' }}
            >
              {rightCheer}
            </motion.g>
          </>
        )}
      </g>
    );
  }

  if (state === 'petting') {
    // Cozy warm hugging/cuddly uplifted arms for gentle petting
    const leftCozy = renderArm(
      `M ${leftX} ${y} Q ${leftX - 8} ${y - 10} ${leftX - 6} ${y - 21}`,
      leftX - 6,
      y - 21,
      { radius: 4.7 }
    );
    const rightCozy = renderArm(
      `M ${rightX} ${y} Q ${rightX + 8} ${y - 10} ${rightX + 6} ${y - 21}`,
      rightX + 6,
      y - 21,
      { radius: 4.7 }
    );
    return (
      <g data-testid="companion-hands" data-hands-state={state} data-hands-archetype={archetype}>
        {isLowMotion ? (
          <>
            {leftCozy}
            {rightCozy}
          </>
        ) : (
          <>
            <motion.g
              style={{ transformOrigin: `${leftX}px ${y}px` }}
              animate={{ rotate: [-6, 8, -6] }}
              transition={{ repeat: Infinity, duration: 0.9, ease: 'easeInOut' }}
            >
              {leftCozy}
            </motion.g>
            <motion.g
              style={{ transformOrigin: `${rightX}px ${y}px` }}
              animate={{ rotate: [6, -8, 6] }}
              transition={{ repeat: Infinity, duration: 0.9, ease: 'easeInOut' }}
            >
              {rightCozy}
            </motion.g>
          </>
        )}
      </g>
    );
  }

  if (state === 'watering') {
    // Playful splashing / outstretched water-catching hands
    const leftSplash = renderArm(
      `M ${leftX} ${y} Q ${leftX - 13} ${y - 7} ${leftX - 16} ${y - 18}`,
      leftX - 16,
      y - 18,
      { radius: 4.6 }
    );
    const rightSplash = renderArm(
      `M ${rightX} ${y} Q ${rightX + 13} ${y - 7} ${rightX + 16} ${y - 18}`,
      rightX + 16,
      y - 18,
      { radius: 4.6 }
    );
    return (
      <g data-testid="companion-hands" data-hands-state={state} data-hands-archetype={archetype}>
        {isLowMotion ? (
          <>
            {leftSplash}
            {rightSplash}
          </>
        ) : (
          <>
            <motion.g
              style={{ transformOrigin: `${leftX}px ${y}px` }}
              animate={{ rotate: [-14, 10, -14] }}
              transition={{ repeat: Infinity, duration: 0.72, ease: 'easeInOut' }}
            >
              {leftSplash}
            </motion.g>
            <motion.g
              style={{ transformOrigin: `${rightX}px ${y}px` }}
              animate={{ rotate: [14, -10, 14] }}
              transition={{ repeat: Infinity, duration: 0.72, ease: 'easeInOut' }}
            >
              {rightSplash}
            </motion.g>
          </>
        )}
      </g>
    );
  }

  if (state === 'hiding') {
    // Playful peekaboo hands lifted toward cheeks
    return (
      <g data-testid="companion-hands" data-hands-state={state} data-hands-archetype={archetype}>
        {renderArm(
          `M ${leftX} ${y + 2} Q ${leftX + 5} ${y - 8} 45 ${y - 6}`,
          45,
          y - 6,
          { radius: 4.8 }
        )}
        {renderArm(
          `M ${rightX} ${y + 2} Q ${rightX - 5} ${y - 8} 75 ${y - 6}`,
          75,
          y - 6,
          { radius: 4.8 }
        )}
      </g>
    );
  }

  if (state === 'thinking') {
    // Chin-resting thoughtful pose
    return (
      <g data-testid="companion-hands" data-hands-state={state} data-hands-archetype={archetype}>
        {renderArm(
          `M ${leftX} ${y + 2} Q ${leftX - 4} ${y + 10} 53 ${y + 8}`,
          53,
          y + 8
        )}
        {renderArm(
          `M ${rightX} ${y} Q ${rightX + 10} ${y + 4} ${rightX + 11} ${y + 12}`,
          rightX + 11,
          y + 12
        )}
      </g>
    );
  }

  if (state === 'guiding') {
    // Extended pointing arm toward highlighted UI target
    return (
      <g data-testid="companion-hands" data-hands-state={state} data-hands-archetype={archetype}>
        {renderArm(
          `M ${leftX} ${y} Q ${leftX - 10} ${y + 4} ${leftX - 11} ${y + 12}`,
          leftX - 11,
          y + 12
        )}
        {renderArm(
          `M ${rightX} ${y - 2} Q ${rightX + 12} ${y - 10} 112 56`,
          112,
          56,
          { radius: 4.4 }
        )}
      </g>
    );
  }

  if (state === 'bored') {
    // Relaxed low-hanging arms
    return (
      <g data-testid="companion-hands" data-hands-state={state} data-hands-archetype={archetype}>
        {renderArm(
          `M ${leftX} ${y + 2} Q ${leftX - 8} ${y + 10} ${leftX - 7} ${y + 20}`,
          leftX - 7,
          y + 20
        )}
        {renderArm(
          `M ${rightX} ${y + 2} Q ${rightX + 8} ${y + 10} ${rightX + 7} ${y + 20}`,
          rightX + 7,
          y + 20
        )}
      </g>
    );
  }

  if (state === 'sleeping') {
    // Cozily tucked arms
    return (
      <g data-testid="companion-hands" data-hands-state={state} data-hands-archetype={archetype}>
        {renderArm(
          `M ${leftX + 1} ${y + 4} Q ${leftX + 8} ${y + 12} 47 ${y + 13}`,
          47,
          y + 13,
          { radius: 4.1 }
        )}
        {renderArm(
          `M ${rightX - 1} ${y + 4} Q ${rightX - 8} ${y + 12} 73 ${y + 13}`,
          73,
          y + 13,
          { radius: 4.1 }
        )}
      </g>
    );
  }

  // Default: 'idle' or 'hover' welcoming wave
  const waveLeft = renderArm(
    `M ${leftX} ${y} Q ${leftX - 12} ${y - 5} ${leftX - 14} ${y - 17}`,
    leftX - 14,
    y - 17
  );
  const restRight = renderArm(
    `M ${rightX} ${y} Q ${rightX + 10} ${y + 3} ${rightX + 12} ${y + 11}`,
    rightX + 12,
    y + 11
  );

  if (isLowMotion) {
    return (
      <g data-testid="companion-hands" data-hands-state={state} data-hands-archetype={archetype}>
        {waveLeft}
        {restRight}
      </g>
    );
  }

  return (
    <g data-testid="companion-hands" data-hands-state={state} data-hands-archetype={archetype}>
      <motion.g
        style={{ transformOrigin: `${leftX}px ${y}px` }}
        animate={{ rotate: state === 'hover' ? [-14, 18, -14] : [-5, 9, -5] }}
        transition={{
          repeat: Infinity,
          duration: state === 'hover' ? 0.72 : 2.3,
          ease: 'easeInOut',
        }}
      >
        {waveLeft}
      </motion.g>
      <motion.g
        style={{ transformOrigin: `${rightX}px ${y}px` }}
        animate={{ rotate: [0, -4, 0] }}
        transition={{ repeat: Infinity, duration: 2.6, ease: 'easeInOut' }}
      >
        {restRight}
      </motion.g>
    </g>
  );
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
  const midX = (cxLeft + cxRight) / 2;

  if (state === 'sleeping') {
    return (
      <g stroke="#0f172a" strokeWidth="2.6" strokeLinecap="round" fill="none">
        <path d={`M ${cxLeft - 5} ${cy} Q ${cxLeft} ${cy + 5} ${cxLeft + 5} ${cy}`} />
        <path d={`M ${cxRight - 5} ${cy} Q ${cxRight} ${cy + 5} ${cxRight + 5} ${cy}`} />
        <circle cx={midX} cy={cy + 9} r="2.1" fill="#0f172a" />
      </g>
    );
  }

  if (state === 'petting') {
    return (
      <g stroke="#0f172a" strokeWidth="2.8" strokeLinecap="round" fill="none">
        {/* Blissful warm affectionate curved eyes + soft happy smile */}
        <path d={`M ${cxLeft - 5.5} ${cy + 1} Q ${cxLeft} ${cy - 6} ${cxLeft + 5.5} ${cy + 1}`} />
        <path d={`M ${cxRight - 5.5} ${cy + 1} Q ${cxRight} ${cy - 6} ${cxRight + 5.5} ${cy + 1}`} />
        <path
          d={`M ${midX - 6.5} ${cy + 7.5} Q ${midX} ${cy + 14} ${midX + 6.5} ${cy + 7.5}`}
          fill="none"
          stroke="#0f172a"
          strokeWidth="2.5"
        />
      </g>
    );
  }

  if (state === 'watering') {
    return (
      <g stroke="#0f172a" strokeWidth="2.7" strokeLinecap="round" fill="none">
        {/* Refreshed joyful eyes & bubbly splash smile */}
        <path d={`M ${cxLeft - 5} ${cy} Q ${cxLeft} ${cy - 7} ${cxLeft + 5} ${cy}`} />
        <path d={`M ${cxRight - 5} ${cy} Q ${cxRight} ${cy - 7} ${cxRight + 5} ${cy}`} />
        <ellipse cx={midX} cy={cy + 9.5} rx="4.5" ry="3.8" fill="#0ea5e9" stroke="#0f172a" strokeWidth="1.6" />
      </g>
    );
  }

  if (state === 'success' || state === 'playing' || state === 'dancing') {
    return (
      <g stroke="#0f172a" strokeWidth="2.8" strokeLinecap="round" fill="none">
        <path d={`M ${cxLeft - 5.5} ${cy} Q ${cxLeft} ${cy - 7} ${cxLeft + 5.5} ${cy}`} />
        <path d={`M ${cxRight - 5.5} ${cy} Q ${cxRight} ${cy - 7} ${cxRight + 5.5} ${cy}`} />
        {state === 'dancing' ? (
          <path
            d={`M ${midX - 6} ${cy + 7} Q ${midX} ${cy + 14.5} ${midX + 6} ${cy + 7}`}
            fill="#e11d48"
            stroke="#0f172a"
            strokeWidth="1.6"
          />
        ) : (
          <path
            d={`M ${midX - 7.5} ${cy + 7} Q ${midX} ${cy + 16} ${midX + 7.5} ${cy + 7} Z`}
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
        <circle cx={cxLeft} cy={cy - 1} r="5" fill="#ffffff" stroke="#0f172a" strokeWidth="1.8" />
        <circle cx={cxLeft + 1.8} cy={cy - 1} r="2.6" fill="#0f172a" />
        <circle cx={cxRight} cy={cy - 1} r="5" fill="#ffffff" stroke="#0f172a" strokeWidth="1.8" />
        <circle cx={cxRight + 1.8} cy={cy - 1} r="2.6" fill="#0f172a" />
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
          x1={midX - 5}
          y1={cy + 9}
          x2={midX + 5}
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
          transform: isBlinking ? 'scaleY(0.14)' : 'scaleY(1)',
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
          transform: isBlinking ? 'scaleY(0.14)' : 'scaleY(1)',
          transition: 'transform 0.12s ease',
        }}
      >
        <ellipse cx={cxRight + eyeShiftX} cy={cy + eyeShiftY} rx="4.6" ry="6" fill="#0f172a" />
        <circle cx={cxRight + eyeShiftX + 1.5} cy={cy + eyeShiftY - 1.8} r="1.9" fill="#ffffff" />
        <circle cx={cxRight + eyeShiftX - 1.2} cy={cy + eyeShiftY + 1.8} r="0.95" fill="#ffffff" />
      </g>

      {state === 'thinking' ? (
        <circle cx={midX} cy={cy + 10} r="2.7" fill="#0f172a" />
      ) : state === 'hover' ? (
        <path
          d={`M ${midX - 7.5} ${cy + 7} Q ${midX} ${cy + 14.5} ${midX + 7.5} ${cy + 7}`}
          fill="none"
          stroke="#0f172a"
          strokeWidth="2.4"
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
  lowSpecMode = false,
  className = '',
  onClick,
  showSpeechBubble = false,
  speechText = '',
  bubbleAlign = 'right',
  bubblePlacement = 'top',
  characterName,
  showNameTag = false,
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
  const palette = resolveFlamePalette(accentColor, isDark);

  useEffect(() => {
    if (
      isLowMotion ||
      state === 'thinking' ||
      state === 'success' ||
      state === 'petting' ||
      state === 'watering' ||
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
  }, [isLowMotion, state]);

  // Every motion variant keeps opacity strictly 1 and scale >= 0.92 so the character can NEVER vanish
  const characterVariants: Variants = {
    idle: {
      opacity: 1,
      y: isAvoidingOverlay ? 0 : archetype === 'sukoon' ? [0, -2.5, 0] : [0, -4.5, 0],
      rotate: isDragging
        ? [6, 10, 6]
        : isAvoidingOverlay
        ? 0
        : archetype === 'sharara'
        ? [-3.5, 3.5, -3.5]
        : archetype === 'sukoon'
        ? [-0.8, 0.8, -0.8]
        : [-2, 2, -2],
      scale: isDragging ? 1.07 : isAvoidingOverlay ? 0.92 : 1,
      transition: isAvoidingOverlay
        ? { duration: 0.2 }
        : {
            repeat: Infinity,
            duration: archetype === 'sharara' ? 1.9 : archetype === 'sukoon' ? 3.8 : 2.6,
            ease: 'easeInOut',
          },
    },
    hover: {
      opacity: 1,
      scale: isDragging ? 1.08 : 1.07,
      rotate: isDragging ? 8 : 3,
      y: -3,
      transition: { duration: 0.18, ease: 'easeOut' },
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

  const ariaLabel =
    language === 'en'
      ? `${characterName || 'Companion'} (${archetype}, ${state})`
      : `${characterName || 'الرفيق التفاعلي'} (${archetype}, ${state})`;

  const svgElement = (
    <svg
      data-testid="companion-avatar-svg"
      data-archetype={archetype}
      data-state={state}
      data-low-spec={String(isLowMotion)}
      width={size}
      height={size}
      viewBox="-8 -8 136 132"
      className="block w-full h-full overflow-visible shrink-0"
      style={{
        width: size,
        height: size,
        minWidth: size,
        minHeight: size,
        display: 'block',
        opacity: 1,
        filter: isLowMotion ? 'none' : `drop-shadow(0 6px 12px ${palette.outerGlow})`,
      }}
    >
      <defs>
        <linearGradient id={`charOuter-${uniqueId}`} x1="0%" y1="100%" x2="0%" y2="0%">
          <stop offset="0%" stopColor={palette.flameOuter} />
          <stop offset="55%" stopColor={palette.flameMid} />
          <stop offset="100%" stopColor={palette.flameInner} />
        </linearGradient>
        <radialGradient id={`charCore-${uniqueId}`} cx="50%" cy="60%" r="50%">
          <stop offset="0%" stopColor={palette.flameCore} />
          <stop offset="55%" stopColor={palette.flameInner} />
          <stop offset="100%" stopColor={palette.flameMid} stopOpacity="0.92" />
        </radialGradient>
        <linearGradient id={`charGloss-${uniqueId}`} x1="0%" y1="0%" x2="100%" y2="100%">
          <stop offset="0%" stopColor="#ffffff" stopOpacity="0.58" />
          <stop offset="100%" stopColor="#ffffff" stopOpacity="0" />
        </linearGradient>
      </defs>

      {/* Articulated Animated Hands behind/flanking character body (Parity across ALL 5 shapes) */}
      <CharacterHands
        state={state}
        archetype={archetype}
        palette={palette}
        isLowMotion={isLowMotion}
      />

      {archetype === 'rased' ? (
        <g>
          {/* Smart Radar Lens / Observer */}
          <line x1="60" y1="10" x2="60" y2="25" stroke={palette.flameInner} strokeWidth="4" strokeLinecap="round" />
          <circle cx="60" cy="10" r="4.8" fill={palette.sparkColor} />
          <circle
            cx="60"
            cy="64"
            r="41"
            fill={`url(#charOuter-${uniqueId})`}
            stroke={palette.flameInner}
            strokeWidth="2.5"
          />
          <path
            d="M 27 42 A 39 39 0 0 1 93 42"
            fill="none"
            stroke={palette.flameCore}
            strokeWidth="2"
            strokeDasharray="6 5"
            opacity="0.7"
          />
          <rect x="13" y="54" width="8" height="20" rx="4" fill={palette.flameInner} />
          <rect x="99" y="54" width="8" height="20" rx="4" fill={palette.flameInner} />
          <circle cx="60" cy="64" r="29" fill={`url(#charCore-${uniqueId})`} />
          <path d="M 40 46 A 24 24 0 0 1 78 44" fill="none" stroke={`url(#charGloss-${uniqueId})`} strokeWidth="4" strokeLinecap="round" />
          <ellipse cx="42" cy="74" rx="3.8" ry="2.1" fill={palette.blushColor} />
          <ellipse cx="78" cy="74" rx="3.8" ry="2.1" fill={palette.blushColor} />
          <CharacterFace state={state} isBlinking={isBlinking} cxLeft={49} cxRight={71} cy={63} />
        </g>
      ) : archetype === 'sharara' ? (
        <g>
          {/* Twinkling Spark / Star */}
          <path
            d="M 60 8
               L 72 34
               L 100 34
               L 82 56
               L 95 84
               L 68 80
               L 60 108
               L 52 80
               L 25 84
               L 38 56
               L 20 34
               L 48 34 Z"
            fill={`url(#charOuter-${uniqueId})`}
            stroke={palette.flameInner}
            strokeWidth="2.2"
            strokeLinejoin="round"
          />
          <circle cx="60" cy="60" r="25" fill={`url(#charCore-${uniqueId})`} />
          <ellipse cx="52" cy="44" rx="9" ry="4" fill={`url(#charGloss-${uniqueId})`} />
          <ellipse cx="43" cy="69" rx="4" ry="2.2" fill={palette.blushColor} />
          <ellipse cx="77" cy="69" rx="4" ry="2.2" fill={palette.blushColor} />
          <CharacterFace state={state} isBlinking={isBlinking} cxLeft={50} cxRight={70} cy={61} />
        </g>
      ) : archetype === 'sukoon' ? (
        <g>
          {/* Serene Pillowy Cloud */}
          <ellipse
            cx="60"
            cy="22"
            rx="22"
            ry="5"
            fill="none"
            stroke={palette.flameInner}
            strokeWidth="3"
            opacity="0.85"
          />
          <path
            d="M 34 94
               C 21 94 14 84 14 72
               C 14 61 21 53 31 51
               C 33 36 45 28 60 28
               C 75 28 87 36 89 51
               C 99 53 106 61 106 72
               C 106 84 99 94 86 94 Z"
            fill={`url(#charOuter-${uniqueId})`}
          />
          <ellipse cx="60" cy="68" rx="31" ry="21" fill={`url(#charCore-${uniqueId})`} />
          <ellipse cx="49" cy="48" rx="12" ry="4.5" fill={`url(#charGloss-${uniqueId})`} />
          <ellipse cx="42" cy="76" rx="4.4" ry="2.5" fill={palette.blushColor} />
          <ellipse cx="78" cy="76" rx="4.4" ry="2.5" fill={palette.blushColor} />
          <CharacterFace state={state} isBlinking={isBlinking} cxLeft={50} cxRight={70} cy={68} />
        </g>
      ) : archetype === 'maidani' ? (
        <g>
          {/* Compact High-Contrast Field Orb / Shield Badge */}
          <rect
            x="20"
            y="20"
            width="80"
            height="80"
            rx="26"
            fill={`url(#charOuter-${uniqueId})`}
            stroke={palette.flameCore}
            strokeWidth="3"
          />
          <rect
            x="29"
            y="29"
            width="62"
            height="62"
            rx="19"
            fill={`url(#charCore-${uniqueId})`}
          />
          <path d="M 35 37 L 85 37" stroke={`url(#charGloss-${uniqueId})`} strokeWidth="4" strokeLinecap="round" />
          <circle cx="60" cy="18" r="5" fill={palette.sparkColor} stroke={palette.flameCore} strokeWidth="1.5" />
          <ellipse cx="42" cy="71" rx="3.8" ry="2.1" fill={palette.blushColor} />
          <ellipse cx="78" cy="71" rx="3.8" ry="2.1" fill={palette.blushColor} />
          <CharacterFace state={state} isBlinking={isBlinking} cxLeft={49} cxRight={71} cy={61} />
        </g>
      ) : archetype === 'penguin' ? (
        <g>
          <ellipse cx="60" cy="62" rx="30" ry="34" fill={`url(#charOuter-${uniqueId})`} stroke={palette.flameInner} strokeWidth="2.2" />
          <ellipse cx="60" cy="65" rx="20" ry="24" fill={`url(#charCore-${uniqueId})`} />
          <ellipse cx="45" cy="40" rx="6" ry="12" fill={palette.flameOuter} transform="rotate(-15 45 40)" />
          <ellipse cx="75" cy="40" rx="6" ry="12" fill={palette.flameOuter} transform="rotate(15 75 40)" />
          <polygon points="55,62 65,62 60,70" fill={palette.sparkColor} />
          <ellipse cx="44" cy="58" rx="3.5" ry="2" fill={palette.blushColor} />
          <ellipse cx="76" cy="58" rx="3.5" ry="2" fill={palette.blushColor} />
          <CharacterFace state={state} isBlinking={isBlinking} cxLeft={50} cxRight={70} cy={55} />
        </g>
      ) : archetype === 'bear' ? (
        <g>
          <circle cx="38" cy="36" r="11" fill={`url(#charOuter-${uniqueId})`} />
          <circle cx="82" cy="36" r="11" fill={`url(#charOuter-${uniqueId})`} />
          <circle cx="38" cy="36" r="6" fill={palette.flameInner} />
          <circle cx="82" cy="36" r="6" fill={palette.flameInner} />
          <ellipse cx="60" cy="66" rx="32" ry="30" fill={`url(#charOuter-${uniqueId})`} stroke={palette.flameInner} strokeWidth="2" />
          <ellipse cx="60" cy="72" rx="16" ry="11" fill={`url(#charCore-${uniqueId})`} />
          <ellipse cx="60" cy="70" rx="6" ry="4.5" fill={palette.flameOuter} />
          <ellipse cx="43" cy="65" rx="4" ry="2.2" fill={palette.blushColor} />
          <ellipse cx="77" cy="65" rx="4" ry="2.2" fill={palette.blushColor} />
          <CharacterFace state={state} isBlinking={isBlinking} cxLeft={49} cxRight={71} cy={59} />
        </g>
      ) : archetype === 'fox' ? (
        <g>
          <polygon points="32,45 20,20 46,35" fill={`url(#charOuter-${uniqueId})`} stroke={palette.flameInner} strokeWidth="2" />
          <polygon points="88,45 100,20 74,35" fill={`url(#charOuter-${uniqueId})`} stroke={palette.flameInner} strokeWidth="2" />
          <path d="M 28 65 C 28 42 92 42 92 65 C 92 84 76 96 60 96 C 44 96 28 84 28 65 Z" fill={`url(#charOuter-${uniqueId})`} stroke={palette.flameInner} strokeWidth="2.2" />
          <path d="M 40 72 L 60 92 L 80 72 L 60 55 Z" fill={`url(#charCore-${uniqueId})`} />
          <ellipse cx="43" cy="66" rx="3.8" ry="2.1" fill={palette.blushColor} />
          <ellipse cx="77" cy="66" rx="3.8" ry="2.1" fill={palette.blushColor} />
          <CharacterFace state={state} isBlinking={isBlinking} cxLeft={49} cxRight={71} cy={61} />
        </g>
      ) : archetype === 'owl' ? (
        <g>
          <path d="M 32 40 L 48 30 L 60 42 L 72 30 L 88 40 C 96 55 96 85 84 96 C 72 102 48 102 36 96 C 24 85 24 55 32 40 Z" fill={`url(#charOuter-${uniqueId})`} stroke={palette.flameInner} strokeWidth="2.2" />
          <circle cx="46" cy="58" r="12" fill={`url(#charCore-${uniqueId})`} stroke={palette.flameInner} strokeWidth="2" />
          <circle cx="74" cy="58" r="12" fill={`url(#charCore-${uniqueId})`} stroke={palette.flameInner} strokeWidth="2" />
          <polygon points="60,66 56,76 64,76" fill={palette.sparkColor} />
          <CharacterFace state={state} isBlinking={isBlinking} cxLeft={46} cxRight={74} cy={58} />
        </g>
      ) : archetype === 'cat' ? (
        <g>
          <polygon points="32,44 24,18 48,32" fill={`url(#charOuter-${uniqueId})`} stroke={palette.flameInner} strokeWidth="2" />
          <polygon points="88,44 96,18 72,32" fill={`url(#charOuter-${uniqueId})`} stroke={palette.flameInner} strokeWidth="2" />
          <ellipse cx="60" cy="66" rx="30" ry="27" fill={`url(#charOuter-${uniqueId})`} stroke={palette.flameInner} strokeWidth="2.2" />
          <ellipse cx="60" cy="71" rx="15" ry="10" fill={`url(#charCore-${uniqueId})`} />
          <polygon points="57,68 63,68 60,72" fill={palette.flameOuter} />
          <line x1="38" y1="72" x2="24" y2="70" stroke={palette.flameInner} strokeWidth="1.8" strokeLinecap="round" />
          <line x1="38" y1="76" x2="23" y2="77" stroke={palette.flameInner} strokeWidth="1.8" strokeLinecap="round" />
          <line x1="82" y1="72" x2="96" y2="70" stroke={palette.flameInner} strokeWidth="1.8" strokeLinecap="round" />
          <line x1="82" y1="76" x2="97" y2="77" stroke={palette.flameInner} strokeWidth="1.8" strokeLinecap="round" />
          <CharacterFace state={state} isBlinking={isBlinking} cxLeft={49} cxRight={71} cy={62} />
        </g>
      ) : archetype === 'rabbit' ? (
        <g>
          <ellipse cx="50" cy="22" rx="6" ry="18" fill={`url(#charOuter-${uniqueId})`} transform="rotate(-10 50 22)" stroke={palette.flameInner} strokeWidth="2" />
          <ellipse cx="70" cy="22" rx="6" ry="18" fill={`url(#charOuter-${uniqueId})`} transform="rotate(10 70 22)" stroke={palette.flameInner} strokeWidth="2" />
          <ellipse cx="60" cy="68" rx="28" ry="26" fill={`url(#charOuter-${uniqueId})`} stroke={palette.flameInner} strokeWidth="2.2" />
          <ellipse cx="60" cy="72" rx="14" ry="10" fill={`url(#charCore-${uniqueId})`} />
          <ellipse cx="43" cy="66" rx="4" ry="2.2" fill={palette.blushColor} />
          <ellipse cx="77" cy="66" rx="4" ry="2.2" fill={palette.blushColor} />
          <CharacterFace state={state} isBlinking={isBlinking} cxLeft={49} cxRight={71} cy={63} />
        </g>
      ) : archetype === 'dragon' ? (
        <g>
          <path d="M 38 42 L 28 30 L 44 38 Z" fill={palette.sparkColor} />
          <path d="M 82 42 L 92 30 L 76 38 Z" fill={palette.sparkColor} />
          <path d="M 30 50 C 15 35 25 20 38 35 Z" fill={palette.flameOuter} />
          <path d="M 90 50 C 105 35 95 20 82 35 Z" fill={palette.flameOuter} />
          <ellipse cx="60" cy="66" rx="30" ry="28" fill={`url(#charOuter-${uniqueId})`} stroke={palette.flameInner} strokeWidth="2.2" />
          <ellipse cx="60" cy="71" rx="16" ry="11" fill={`url(#charCore-${uniqueId})`} />
          <ellipse cx="43" cy="66" rx="4" ry="2.2" fill={palette.blushColor} />
          <ellipse cx="77" cy="66" rx="4" ry="2.2" fill={palette.blushColor} />
          <CharacterFace state={state} isBlinking={isBlinking} cxLeft={49} cxRight={71} cy={62} />
        </g>
      ) : (
        <g data-testid="companion-flame-body">
          {/* Authentic Multi-Tongued Living Flame (Wameed — distinct sculpted flame crest, NOT a plain droplet) */}
          <path
            d="M 60 3
               C 65 13 72 21 69 34
               C 76 23 87 26 83 41
               C 94 48 99 63 95 80
               C 92 97 78 109 60 109
               C 42 109 28 97 25 80
               C 21 63 26 48 37 41
               C 33 26 44 23 51 34
               C 48 21 55 13 60 3 Z"
            fill={`url(#charOuter-${uniqueId})`}
            stroke={palette.flameInner}
            strokeWidth="1.4"
            strokeLinejoin="round"
          />
          {/* Secondary Side Flame Flickers */}
          <path
            d="M 60 15
               C 64 26 75 34 73 48
               C 79 44 84 51 82 65
               C 83 83 73 99 60 99
               C 47 99 37 83 38 65
               C 36 51 41 44 47 48
               C 45 34 56 26 60 15 Z"
            fill={palette.flameMid}
            opacity="0.92"
          />
          {/* Inner Radiant Flame Heart */}
          <path
            d="M 60 32
               C 65 44 77 54 77 73
               C 77 88 69 98 60 98
               C 51 98 43 88 43 73
               C 43 54 55 44 60 32 Z"
            fill={`url(#charCore-${uniqueId})`}
          />
          {/* Flame Crest Specular Tongue */}
          <path
            d="M 59 10 C 57 19 53 26 56 34 C 52 29 50 22 59 10 Z"
            fill="#ffffff"
            opacity="0.52"
          />
          <ellipse cx="43" cy="75" rx="4.2" ry="2.4" fill={palette.blushColor} />
          <ellipse cx="77" cy="75" rx="4.2" ry="2.4" fill={palette.blushColor} />
          <CharacterFace state={state} isBlinking={isBlinking} cxLeft={50} cxRight={70} cy={69} />
        </g>
      )}

      {state === 'guiding' && (
        <circle cx="112" cy="56" r="3.4" fill={palette.sparkColor} stroke="#ffffff" strokeWidth="1.2" />
      )}
    </svg>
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
      {/* Background-Free Transparent Floating Speech Text (Zero Solid Card/Box Over Workspace) */}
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

      {/* Ground Contact Shadow */}
      <div
        className={`absolute -bottom-1 left-1/2 -translate-x-1/2 w-7 h-1.5 rounded-full pointer-events-none ${
          isLowMotion ? 'opacity-25' : 'blur-[4px] opacity-45'
        }`}
        style={{ backgroundColor: palette.outerGlow }}
      />

      {/* Sleeping Zzz indicator (both full and lightweight static indicator) */}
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

      {/* Dancing Music Notes */}
      {state === 'dancing' && !isAvoidingOverlay && (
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

      {/* Hiding Peekaboo Question Mark */}
      {state === 'hiding' && !isAvoidingOverlay && (
        <div
          className="absolute -top-2.5 left-1 pointer-events-none text-[11px] font-extrabold"
          style={{ color: palette.sparkColor }}
        >
          ؟
        </div>
      )}

      {/* Subtle Energy Particles (Disabled cleanly in Low-Spec Mode without hiding character) */}
      {!isLowMotion &&
        !isAvoidingOverlay &&
        (state === 'idle' || state === 'thinking' || state === 'playing' || isDragging) && (
          <div className="absolute inset-0 pointer-events-none overflow-visible">
            <motion.div
              animate={{ y: [-2, -22], opacity: [0, 0.85, 0], x: [0, 4, 7] }}
              transition={{ repeat: Infinity, duration: archetype === 'sharara' ? 1.5 : 2.2, delay: 0.2 }}
              className="absolute top-2 left-3 w-1.5 h-1.5 rounded-full"
              style={{ backgroundColor: palette.sparkColor }}
            />
            <motion.div
              animate={{ y: [0, -24], opacity: [0, 0.8, 0], x: [0, -4, -2] }}
              transition={{ repeat: Infinity, duration: archetype === 'sharara' ? 1.8 : 2.6, delay: 0.9 }}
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

      {/* Rising Animated Hearts & Soft Warm Glow for Petting («امسح عليه») */}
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

      {/* Refreshing Animated Water Droplets & Splash Rings («تفاعلات الماء») */}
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

      {/* Always-Renderable SVG Wrapper (Zero AnimatePresence exit-stall, zero opacity:0) */}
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

      {/* Clean Optional Name Tag Under Companion (only when explicitly enabled in Settings; never orphaned) */}
      {showNameTag && characterName && !isAvoidingOverlay && (
        <div className="pointer-events-none absolute -bottom-5 left-1/2 -translate-x-1/2 max-w-[100px] truncate rounded-lg bg-white/85 dark:bg-slate-900/85 border border-slate-200/70 dark:border-white/15 px-1.5 py-0.5 text-[9px] font-bold text-slate-700 dark:text-slate-200 shadow-xs">
          {characterName}
        </div>
      )}
    </div>
  );
};
