import React, { useState, useRef, useEffect, useCallback, useMemo } from 'react';
import { createPortal } from 'react-dom';
import { motion, AnimatePresence, MotionConfig } from 'motion/react';
import {
  X,
  Send,
  Sparkles,
  Bot,
  User,
  FileText,
  HelpCircle,
  ChevronLeft,
  ChevronRight,
  Zap,
  Navigation,
  Layers,
  Volume2,
  VolumeX,
} from 'lucide-react';
import { ReportRecord } from '../utils/reportLogic';
import {
  AssistantMessage,
  processAssistantQuery,
  AssistantContext,
  AssistantServiceAction,
  WorkflowStep,
  FlamePosition,
  clampFlamePosition,
  snapFlamePositionToSideEdge,
  computeFlameBubblePlacement,
  getDefaultFlamePosition,
  computeAssistantPanelPosition,
  computeGuideNearRectPosition,
  computeSmartFlamePosition,
  resolveValidSavedPosition,
  getCompanionLivingBubble,
  getResponsiveCompanionSize,
  COMPANION_TOUR_DESTINATIONS,
  loadCompanionOnboardingState,
  saveCompanionOnboardingState,
  buildOnboardingGreetingText,
  cleanNickname,
} from '../utils/inAppAssistantLogic';
import { FlameCharacter, FlameCharacterState } from './FlameCharacter';
import {
  COMPANION_RESTORE_POS_EVENT,
  loadCompanionPreferences,
  markDailyCompanionTaskDone,
  playCompanionChime,
  playTypingKeySound,
  resolveActiveCharacterDefinition,
  resolveActiveCompanionName,
  resolveEffectiveCompanionColor,
  saveCompanionPreferences,
  useCompanionPreferences,
} from '../utils/companionConfig';
import { useAppearance } from '../utils/appearance';
import { SupportedLanguage, useLanguage, getTranslation } from '../utils/i18n';

export interface InAppAssistantProps {
  reports: ReportRecord[];
  isOwner: boolean;
  currentVersion: string;
  accentColor?: string;
  isDark?: boolean;
  isOnline?: boolean;
  lowSpecMode?: boolean;
  language?: SupportedLanguage;
  programName?: string;
  columnTitles?: Record<string, string>;
  templateKind?: 'reports' | 'flowmeter' | 'custom';
  screenSection?: string;
  selectedMonth?: string;
  onOpenReportDetails?: (report: ReportRecord) => void;
  onTriggerAction?: (actionKey: string) => void;
  isVisible?: boolean;
}

export const ASSISTANT_NAME_STORAGE_KEY = 'balaghat_assistant_name_v1';
export const FLAME_POSITION_STORAGE_KEY = 'balaghat_flame_pos_v2';
export const DEFAULT_ASSISTANT_NAME_AR = 'وميض';
export const DEFAULT_ASSISTANT_NAME_EN = 'Wameed';

const FLAME_SIZE = 62;
const DRAG_THRESHOLD_PX = 6;
const assistantMemoryMap = new Map<string, string>();

export function getStoredAssistantName(lang: SupportedLanguage = 'ar'): string {
  try {
    const prefs = loadCompanionPreferences();
    return resolveActiveCompanionName(prefs, lang);
  } catch {
    // ignore
  }
  const inMemory = assistantMemoryMap.get(ASSISTANT_NAME_STORAGE_KEY);
  if (inMemory && inMemory.trim()) return inMemory;
  return lang === 'en' ? DEFAULT_ASSISTANT_NAME_EN : DEFAULT_ASSISTANT_NAME_AR;
}

export function setStoredAssistantName(name: string): void {
  const clean = (name || '').trim().slice(0, 30);
  if (!clean) return;
  assistantMemoryMap.set(ASSISTANT_NAME_STORAGE_KEY, clean);
  try {
    if (typeof localStorage !== 'undefined') {
      localStorage.setItem(ASSISTANT_NAME_STORAGE_KEY, clean);
    }
    const prefs = loadCompanionPreferences();
    saveCompanionPreferences({ ...prefs, companionName: clean });
  } catch {
    // ignore
  }
}

function hasPersistedFlamePosition(): boolean {
  try {
    return typeof localStorage !== 'undefined' && Boolean(localStorage.getItem(FLAME_POSITION_STORAGE_KEY));
  } catch {
    return false;
  }
}

function detectDesktopElectronEnv(): boolean {
  if (typeof window === 'undefined') return false;
  return Boolean(
    window.location?.protocol === 'file:' ||
      (window as unknown as { electronPlatform?: unknown }).electronPlatform
  );
}

function measureHeaderClearancePx(): number {
  const vw = typeof window !== 'undefined' ? window.innerWidth : 390;
  const fallback = vw < 768 ? 168 : 82;
  if (typeof document === 'undefined' || typeof window === 'undefined') return fallback;
  try {
    let maxBottom = 0;
    const selectors = [
      'header.sticky',
      'header',
      '[data-testid="bottom-nav-bar"]',
      '[data-testid="nav-community-group"]',
    ];
    for (const sel of selectors) {
      const el = document.querySelector(sel);
      if (!el) continue;
      const r = el.getBoundingClientRect();
      if (r.height > 0 && r.bottom > 0 && r.top >= -10 && r.bottom < window.innerHeight * 0.55) {
        maxBottom = Math.max(maxBottom, r.bottom);
      }
    }
    if (maxBottom > 0) {
      return Math.max(fallback, Math.ceil(maxBottom) + 12);
    }
  } catch {
    // ignore DOM measurement errors in constrained test environments
  }
  return fallback;
}

function loadSavedFlamePosition(isRtl: boolean, minTopClearance?: number): FlamePosition {
  const vw = typeof window !== 'undefined' ? window.innerWidth : 390;
  const vh = typeof window !== 'undefined' ? window.innerHeight : 800;
  const clearance = minTopClearance ?? measureHeaderClearancePx();
  const targetSize =
    typeof window !== 'undefined' ? getResponsiveCompanionSize(vw, detectDesktopElectronEnv()) : FLAME_SIZE;
  try {
    if (typeof localStorage !== 'undefined') {
      const raw = localStorage.getItem(FLAME_POSITION_STORAGE_KEY);
      if (raw) {
        const parsed = JSON.parse(raw);
        const resolved = resolveValidSavedPosition(parsed, vw, vh, isRtl, targetSize, clearance);
        if (resolved.wasCorrected) {
          saveFlamePosition(resolved.position);
        }
        return resolved.position;
      }
    }
  } catch {
    // ignore corrupt localStorage payloads and fall back safely
  }
  return getDefaultFlamePosition(vw, vh, isRtl, targetSize, clearance);
}

function saveFlamePosition(pos: FlamePosition): void {
  try {
    if (typeof localStorage !== 'undefined') {
      localStorage.setItem(FLAME_POSITION_STORAGE_KEY, JSON.stringify(pos));
    }
  } catch {
    // ignore
  }
}

export type AssistantTabId = 'chat';

export const InAppAssistant: React.FC<InAppAssistantProps> = ({
  reports,
  isOwner,
  currentVersion,
  accentColor,
  isDark = true,
  isOnline = true,
  lowSpecMode: propLowSpecMode,
  language: propLanguage,
  programName,
  columnTitles,
  templateKind,
  screenSection,
  selectedMonth,
  onOpenReportDetails,
  onTriggerAction,
  isVisible: propIsVisible,
}) => {
  const { language: hookLanguage, isRtl } = useLanguage();
  const activeLang: SupportedLanguage = propLanguage || hookLanguage || 'ar';
  const isEn = activeLang === 'en';

  const { appearance } = useAppearance();
  const isLowSpec = propLowSpecMode ?? appearance.lowSpecMode;

  const { prefs, updatePrefs } = useCompanionPreferences();

  const [isOpen, setIsOpen] = useState(false);
  const [focusReadingMode, setFocusReadingMode] = useState(false);

  const activeCharDef = useMemo(() => resolveActiveCharacterDefinition(prefs), [prefs]);
  const assistantName = useMemo(
    () => resolveActiveCompanionName(prefs, activeLang),
    [prefs, activeLang]
  );
  const effectiveCompanionColor = useMemo(
    () => resolveEffectiveCompanionColor(prefs, accentColor),
    [prefs, accentColor]
  );

  // Viewport + free position + drag
  const [viewport, setViewport] = useState(() => ({
    w: typeof window !== 'undefined' ? window.innerWidth : 390,
    h: typeof window !== 'undefined' ? window.innerHeight : 800,
  }));
  const isElectronDesktop = useMemo(() => detectDesktopElectronEnv(), []);
  const companionSize = useMemo(
    () =>
      typeof window === 'undefined'
        ? FLAME_SIZE
        : getResponsiveCompanionSize(viewport.w, isElectronDesktop),
    [viewport.w, isElectronDesktop]
  );
  const [topClearance, setTopClearance] = useState<number>(() => measureHeaderClearancePx());
  const [flamePos, setFlamePos] = useState<FlamePosition>(() =>
    loadSavedFlamePosition(isRtl, measureHeaderClearancePx())
  );
  const [isDragging, setIsDragging] = useState(false);
  const [prefersReducedMotion, setPrefersReducedMotion] = useState(false);

  const dragMetaRef = useRef<{
    active: boolean;
    pointerId: number;
    startClientX: number;
    startClientY: number;
    originX: number;
    originY: number;
    moved: boolean;
  }>({
    active: false,
    pointerId: -1,
    startClientX: 0,
    startClientY: 0,
    originX: 0,
    originY: 0,
    moved: false,
  });

  // Living Mood, Trail & Speech State
  const [characterState, setCharacterState] = useState<FlameCharacterState>('idle');
  const [characterSpeech, setCharacterSpeech] = useState<string>('');
  const [turnCount, setTurnCount] = useState(0);
  const [inputQuery, setInputQuery] = useState('');
  const [trailPoints, setTrailPoints] = useState<Array<{ id: number; x: number; y: number }>>([]);
  const lastActivityRef = useRef<number>(Date.now());
  const wanderTickRef = useRef<number>(1);
  const moodTimeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const pokeTimesRef = useRef<number[]>([]);
  const angryCooldownUntilRef = useRef<number>(0);
  const lastTrailStampRef = useRef<number>(0);

  // Smart avoidance state when typing or when modals are open
  const [isInputFocused, setIsInputFocused] = useState(false);
  const [activeInputRect, setActiveInputRect] = useState<{
    left: number;
    top: number;
    right: number;
    bottom: number;
  } | null>(null);
  const [hasOpenModal, setHasOpenModal] = useState(false);

  // Track pending guide return-to-edge coordinate so temporary center guiding never leaves Wameed stuck in middle
  const preGuideEdgePosRef = useRef<FlamePosition | null>(null);
  const guideHighlightTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  // Onboarding Welcome + UI Tour + Preferred Nickname state
  const [onboardingState, setOnboardingState] = useState(() => loadCompanionOnboardingState());
  const [showOnboardingCard, setShowOnboardingCard] = useState<boolean>(() => !onboardingState.completed);
  const [nicknameDraft, setNicknameDraft] = useState<string>(() => prefs.userNickname || '');
  const autoOnboardingTriggeredRef = useRef<boolean>(false);

  useEffect(() => {
    setNicknameDraft(prefs.userNickname || '');
  }, [prefs.userNickname]);

  // Close dialog automatically if companion was hidden from Settings
  useEffect(() => {
    if (!prefs.isVisible && isOpen) {
      setIsOpen(false);
    }
  }, [prefs.isVisible, isOpen]);

  // Clear pending timers on unmount
  useEffect(() => {
    return () => {
      if (moodTimeoutRef.current) clearTimeout(moodTimeoutRef.current);
      if (guideHighlightTimerRef.current) clearTimeout(guideHighlightTimerRef.current);
    };
  }, []);

  const hasUserCustomPosRef = useRef<boolean>(hasPersistedFlamePosition());

  // Track reduced-motion setting
  useEffect(() => {
    if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return;
    const media = window.matchMedia('(prefers-reduced-motion: reduce)');
    setPrefersReducedMotion(media.matches);
    const onChange = (e: MediaQueryListEvent) => setPrefersReducedMotion(e.matches);
    try {
      media.addEventListener('change', onChange);
      return () => media.removeEventListener('change', onChange);
    } catch {
      media.addListener?.(onChange);
      return () => media.removeListener?.(onChange);
    }
  }, []);

  // Re-clamp and side-edge snap inside viewport Safe Area on mount, resize, orientation, and RTL/LTR changes
  const prevRtlRef = useRef<boolean>(isRtl);
  const prevLangRef = useRef<SupportedLanguage>(activeLang);
  useEffect(() => {
    if (typeof window === 'undefined') return;
    const handleViewportUpdate = () => {
      const vw = window.innerWidth;
      const vh = window.innerHeight;
      const nextSize = getResponsiveCompanionSize(vw, detectDesktopElectronEnv());
      const clearance = measureHeaderClearancePx();
      setViewport({ w: vw, h: vh });
      setTopClearance((prev) => (prev === clearance ? prev : clearance));
      setFlamePos((prev) => {
        if (!hasUserCustomPosRef.current) {
          return getDefaultFlamePosition(vw, vh, isRtl, nextSize, clearance);
        }
        const snapped = snapFlamePositionToSideEdge(prev.x, prev.y, vw, vh, nextSize, clearance);
        if (snapped.x !== prev.x || snapped.y !== prev.y) {
          saveFlamePosition(snapped);
        }
        return snapped;
      });
    };
    handleViewportUpdate();
    window.addEventListener('resize', handleViewportUpdate);
    window.addEventListener('orientationchange', handleViewportUpdate);
    window.visualViewport?.addEventListener('resize', handleViewportUpdate);

    let headerResizeObserver: ResizeObserver | null = null;
    if (typeof ResizeObserver !== 'undefined' && typeof document !== 'undefined') {
      const headerEl =
        document.querySelector('header.sticky') ||
        document.querySelector('header') ||
        document.querySelector('[data-testid="bottom-nav-bar"]');
      if (headerEl) {
        headerResizeObserver = new ResizeObserver(() => {
          handleViewportUpdate();
        });
        headerResizeObserver.observe(headerEl);
      }
    }

    return () => {
      window.removeEventListener('resize', handleViewportUpdate);
      window.removeEventListener('orientationchange', handleViewportUpdate);
      window.visualViewport?.removeEventListener('resize', handleViewportUpdate);
      headerResizeObserver?.disconnect();
    };
  }, [isRtl]);

  // Immediately refresh speech & mirror edge safely when AR/EN or RTL/LTR switches
  useEffect(() => {
    const rtlChanged = prevRtlRef.current !== isRtl;
    const langChanged = prevLangRef.current !== activeLang;
    prevRtlRef.current = isRtl;
    prevLangRef.current = activeLang;

    if (langChanged) {
      setCharacterSpeech('');
    }
    if (rtlChanged && typeof window !== 'undefined') {
      const vw = window.innerWidth;
      const vh = window.innerHeight;
      const nextSize = getResponsiveCompanionSize(vw, detectDesktopElectronEnv());
      const clearance = measureHeaderClearancePx();
      setTopClearance(clearance);
      setFlamePos((prev) => {
        const mirroredX = Math.max(10, vw - nextSize - prev.x);
        const snapped = snapFlamePositionToSideEdge(mirroredX, prev.y, vw, vh, nextSize, clearance);
        saveFlamePosition(snapped);
        return snapped;
      });
    }
  }, [isRtl, activeLang]);

  // Listen to "Show & Restore Default Position" from top Settings modal
  useEffect(() => {
    if (typeof window === 'undefined') return;
    const handleRestorePosition = () => {
      const vw = window.innerWidth;
      const vh = window.innerHeight;
      const nextSize = getResponsiveCompanionSize(vw, detectDesktopElectronEnv());
      const clearance = measureHeaderClearancePx();
      const defaultPos = getDefaultFlamePosition(vw, vh, isRtl, nextSize, clearance);
      setViewport({ w: vw, h: vh });
      setTopClearance(clearance);
      setFlamePos(defaultPos);
      saveFlamePosition(defaultPos);
      setIsDragging(false);
      setCharacterState('success');
      lastActivityRef.current = Date.now();
      if (prefs.speaks) {
        setCharacterSpeech(isEn ? 'Back in place!' : 'عدت إلى مكاني الافتراضي!');
      }
      if (moodTimeoutRef.current) clearTimeout(moodTimeoutRef.current);
      moodTimeoutRef.current = setTimeout(() => {
        setCharacterState('idle');
        setCharacterSpeech('');
      }, 2200);
    };
    window.addEventListener(COMPANION_RESTORE_POS_EVENT, handleRestorePosition);
    return () => window.removeEventListener(COMPANION_RESTORE_POS_EVENT, handleRestorePosition);
  }, [isRtl, isEn, prefs.speaks]);

  // Track user interaction time for sleeping/calm wakeup
  const markInteraction = useCallback(() => {
    lastActivityRef.current = Date.now();
    setCharacterState((prev) => (prev === 'sleeping' || prev === 'bored' ? 'idle' : prev));
  }, []);

  useEffect(() => {
    if (typeof window === 'undefined') return;
    const events = ['pointerdown', 'keydown', 'scroll'];
    const onActivity = () => {
      lastActivityRef.current = Date.now();
    };
    events.forEach((evt) => window.addEventListener(evt, onActivity, { passive: true }));
    return () => {
      events.forEach((evt) => window.removeEventListener(evt, onActivity));
    };
  }, []);

  // Track active form/chat inputs & modal dialogs outside assistant panel
  useEffect(() => {
    if (typeof document === 'undefined' || !document.body) return;

    const isTextEditableTarget = (el: EventTarget | null): el is HTMLElement => {
      if (!(el instanceof HTMLElement)) return false;
      if (el.closest('[data-testid="in-app-assistant-panel"]')) return false;
      const tag = el.tagName;
      if (tag === 'TEXTAREA' || tag === 'SELECT') return true;
      if (tag === 'INPUT') {
        const type = ((el as HTMLInputElement).type || 'text').toLowerCase();
        return !['checkbox', 'radio', 'button', 'submit', 'reset', 'range', 'color', 'file'].includes(type);
      }
      return el.isContentEditable;
    };

    const handleFocusIn = (e: FocusEvent) => {
      if (isTextEditableTarget(e.target)) {
        setIsInputFocused(true);
        try {
          const rect = e.target.getBoundingClientRect();
          setActiveInputRect({
            left: rect.left,
            top: rect.top,
            right: rect.right,
            bottom: rect.bottom,
          });
        } catch {
          setActiveInputRect(null);
        }
      }
    };

    const handleFocusOut = () => {
      requestAnimationFrame(() => {
        const active = document.activeElement;
        if (isTextEditableTarget(active)) {
          setIsInputFocused(true);
          try {
            const rect = active.getBoundingClientRect();
            setActiveInputRect({
              left: rect.left,
              top: rect.top,
              right: rect.right,
              bottom: rect.bottom,
            });
          } catch {
            setActiveInputRect(null);
          }
        } else {
          setIsInputFocused(false);
          setActiveInputRect(null);
        }
      });
    };

    let modalCheckRaf: number | null = null;
    const checkOpenModals = () => {
      const modals = Array.from(
        document.querySelectorAll(
          '[role="dialog"][aria-modal="true"]:not([data-testid="in-app-assistant-panel"])'
        )
      );
      const visibleModals = modals.filter((el) => {
        const rect = el.getBoundingClientRect();
        if (rect.width <= 0 || rect.height <= 0) return false;
        const style = window.getComputedStyle(el);
        return style.display !== 'none' && style.visibility !== 'hidden' && style.opacity !== '0';
      });
      setHasOpenModal(visibleModals.length > 0);
    };

    const scheduleCheckOpenModals = () => {
      if (modalCheckRaf !== null) return;
      modalCheckRaf = window.requestAnimationFrame(() => {
        modalCheckRaf = null;
        checkOpenModals();
      });
    };

    checkOpenModals();
    const observer = new MutationObserver(scheduleCheckOpenModals);
    observer.observe(document.body, {
      childList: true,
      subtree: true,
      attributeFilter: ['role', 'aria-modal', 'open', 'hidden'],
    });

    document.addEventListener('focusin', handleFocusIn);
    document.addEventListener('focusout', handleFocusOut);
    return () => {
      if (modalCheckRaf !== null) {
        window.cancelAnimationFrame(modalCheckRaf);
      }
      observer.disconnect();
      document.removeEventListener('focusin', handleFocusIn);
      document.removeEventListener('focusout', handleFocusOut);
    };
  }, []);

  // Gentle First-Entry Onboarding Welcome (waits until no blocking registration/splash modal is open & honors ?autostart=1)
  useEffect(() => {
    if (typeof window === 'undefined') return;
    if (!prefs.isVisible || onboardingState.completed || autoOnboardingTriggeredRef.current || hasOpenModal) {
      return;
    }
    const skipAuto = window.location.search.includes('autostart=1');
    if (skipAuto) {
      autoOnboardingTriggeredRef.current = true;
      return;
    }
    const timer = window.setTimeout(() => {
      if (autoOnboardingTriggeredRef.current) return;
      autoOnboardingTriggeredRef.current = true;
      setShowOnboardingCard(true);
      setIsOpen(true);
      setCharacterState('hover');
    }, 900);
    return () => window.clearTimeout(timer);
  }, [prefs.isVisible, onboardingState.completed, hasOpenModal]);

  // Calm Idle-to-Sleep Lifecycle (Zero periodic left/right wandering — stays calmly anchored!)
  useEffect(() => {
    if (
      !prefs.isVisible ||
      isOpen ||
      isDragging ||
      isInputFocused ||
      hasOpenModal ||
      prefersReducedMotion ||
      isLowSpec
    ) {
      return;
    }

    const interval = setInterval(() => {
      const idleMs = Date.now() - lastActivityRef.current;

      // Sleep softly after 45s of no user interaction without shifting coordinates
      if (idleMs > 45_000) {
        setCharacterState((prev) =>
          prev === 'idle' || prev === 'bored' ? 'sleeping' : prev
        );
      }
    }, 9500);

    return () => clearInterval(interval);
  }, [
    prefs.isVisible,
    isOpen,
    isDragging,
    isInputFocused,
    hasOpenModal,
    prefersReducedMotion,
    isLowSpec,
  ]);

  // Clear dotted trail smoothly after movement pauses
  useEffect(() => {
    if (trailPoints.length === 0) return;
    const t = setTimeout(() => {
      setTrailPoints((prev) => prev.slice(1));
    }, 260);
    return () => clearTimeout(t);
  }, [trailPoints]);

  const recordTrailPoint = useCallback((pos: FlamePosition) => {
    const now = Date.now();
    if (now - lastTrailStampRef.current < 42) return;
    lastTrailStampRef.current = now;
    setTrailPoints((prev) => [
      ...prev.slice(-7),
      {
        id: now + Math.random(),
        x: pos.x + companionSize / 2,
        y: pos.y + companionSize / 2,
      },
    ]);
  }, [companionSize]);

  // Contextual Speech Bubble Lifecycle
  useEffect(() => {
    if (!prefs.isVisible || !prefs.speaks || isOpen || isDragging || isInputFocused || hasOpenModal) {
      if (characterState !== 'guiding') setCharacterSpeech('');
      return;
    }

    const moodForBubble: 'idle' | 'playing' | 'dancing' | 'hiding' | 'bored' | 'sleeping' =
      characterState === 'playing' ||
      characterState === 'dancing' ||
      characterState === 'hiding' ||
      characterState === 'bored' ||
      characterState === 'sleeping'
        ? characterState
        : 'idle';

    let hideTimer: ReturnType<typeof setTimeout> | null = null;
    const showTimer = setTimeout(() => {
      const bubble = getCompanionLivingBubble({
        lang: activeLang,
        way: prefs.interactionWay,
        mood: moodForBubble,
        userNickname: prefs.userNickname,
        programName,
        isOnline,
        seed: wanderTickRef.current + turnCount,
      });
      if (bubble) {
        setCharacterSpeech(bubble);
        hideTimer = setTimeout(() => setCharacterSpeech(''), 3600);
      }
    }, 3400);

    return () => {
      clearTimeout(showTimer);
      if (hideTimer) clearTimeout(hideTimer);
    };
  }, [
    prefs.isVisible,
    prefs.speaks,
    prefs.interactionWay,
    prefs.userNickname,
    isOpen,
    isDragging,
    isInputFocused,
    hasOpenModal,
    activeLang,
    programName,
    isOnline,
    characterState,
    turnCount,
  ]);

  // Brief online/offline awareness speech when connection changes
  const prevOnlineRef = useRef<boolean>(isOnline);
  useEffect(() => {
    if (prevOnlineRef.current === isOnline) return;
    prevOnlineRef.current = isOnline;
    if (
      !prefs.isVisible ||
      !prefs.speaks ||
      prefs.interactionWay === 'quiet_edge' ||
      isInputFocused ||
      hasOpenModal
    ) {
      return;
    }
    const text = getCompanionLivingBubble({
      lang: activeLang,
      way: prefs.interactionWay,
      mood: 'idle',
      userNickname: prefs.userNickname,
      programName,
      isOnline,
      seed: 1,
    });
    if (text) {
      setCharacterSpeech(text);
      const t = setTimeout(() => setCharacterSpeech(''), 3600);
      return () => clearTimeout(t);
    }
  }, [
    prefs.isVisible,
    isOnline,
    prefs.speaks,
    prefs.interactionWay,
    prefs.userNickname,
    activeLang,
    programName,
    isInputFocused,
    hasOpenModal,
  ]);

  const handlePointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (e.pointerType === 'mouse' && e.button !== 0) return;
    markInteraction();
    try {
      e.currentTarget.setPointerCapture(e.pointerId);
    } catch {
      // ignore
    }
    dragMetaRef.current = {
      active: true,
      pointerId: e.pointerId,
      startClientX: e.clientX,
      startClientY: e.clientY,
      originX: flamePos.x,
      originY: flamePos.y,
      moved: false,
    };
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    const meta = dragMetaRef.current;
    if (!meta.active || e.pointerId !== meta.pointerId) return;

    const dx = e.clientX - meta.startClientX;
    const dy = e.clientY - meta.startClientY;
    const dist = Math.hypot(dx, dy);

    if (!meta.moved && dist >= DRAG_THRESHOLD_PX) {
      meta.moved = true;
      setIsDragging(true);
      setCharacterSpeech('');
    }

    if (meta.moved) {
      const next = clampFlamePosition(
        meta.originX + dx,
        meta.originY + dy,
        window.innerWidth,
        window.innerHeight,
        companionSize,
        topClearance
      );
      setFlamePos(next);
      recordTrailPoint(next);
    }
  };

  const finishDrag = (e: React.PointerEvent<HTMLDivElement>) => {
    const meta = dragMetaRef.current;
    if (!meta.active || e.pointerId !== meta.pointerId) return;
    meta.active = false;
    try {
      e.currentTarget.releasePointerCapture(e.pointerId);
    } catch {
      // ignore
    }

    if (meta.moved) {
      setIsDragging(false);
      hasUserCustomPosRef.current = true;
      preGuideEdgePosRef.current = null;
      const snappedEdge = snapFlamePositionToSideEdge(
        meta.originX + (e.clientX - meta.startClientX),
        meta.originY + (e.clientY - meta.startClientY),
        window.innerWidth,
        window.innerHeight,
        companionSize,
        topClearance
      );
      setFlamePos(snappedEdge);
      saveFlamePosition(snappedEdge);
    } else {
      markInteraction();
      const now = Date.now();
      if (now < angryCooldownUntilRef.current) {
        setIsOpen(false);
        setCharacterState('angry');
        setCharacterSpeech(isEn ? "Don't make me angry! 🔥" : 'لا تزعلني! 🔥');
        return;
      }
      const recentPokes = [...pokeTimesRef.current.filter((t) => now - t < 1800), now];
      pokeTimesRef.current = recentPokes;

      if (recentPokes.length >= 4) {
        pokeTimesRef.current = [];
        angryCooldownUntilRef.current = now + 2400;
        setIsOpen(false);
        setCharacterState('angry');
        setCharacterSpeech(isEn ? "Don't make me angry! 🔥" : 'لا تزعلني! 🔥');
        playCompanionChime('angry', prefs.soundEnabled);
        if (moodTimeoutRef.current) clearTimeout(moodTimeoutRef.current);
        moodTimeoutRef.current = setTimeout(() => {
          setCharacterState('idle');
          setCharacterSpeech('');
        }, 3200);
        return;
      }

      setIsOpen((prev) => !prev);
    }
  };

  const buildWelcomeMessage = useCallback(
    (name: string, lang: SupportedLanguage): AssistantMessage => {
      const isEnglish = lang === 'en';
      const welcome = processAssistantQuery('', {
        reports: [],
        isOwner,
        currentVersion,
        assistantName: name,
        userNickname: prefs.userNickname,
        interactionWay: prefs.interactionWay,
        isOnline,
        language: lang,
        programName,
        columnTitles,
      });

      return {
        id: 'msg-welcome',
        sender: 'assistant',
        text: welcome.text,
        timestamp: new Date().toLocaleTimeString(isEnglish ? 'en-US' : 'ar-SA', {
          hour: '2-digit',
          minute: '2-digit',
        }),
        suggestionChips: welcome.suggestionChips,
      };
    },
    [isOwner, currentVersion, programName, columnTitles, prefs.userNickname, prefs.interactionWay, isOnline]
  );

  const [messages, setMessages] = useState<AssistantMessage[]>(() => [
    buildWelcomeMessage(assistantName, activeLang),
  ]);
  const [isTyping, setIsTyping] = useState(false);
  const messagesEndRef = useRef<HTMLDivElement>(null);
  const lastIntentRef = useRef<string | undefined>(undefined);

  useEffect(() => {
    setMessages((prev) => [
      buildWelcomeMessage(assistantName, activeLang),
      ...prev.filter((m) => m.id !== 'msg-welcome'),
    ]);
  }, [activeLang, assistantName, buildWelcomeMessage]);

  useEffect(() => {
    if (isOpen) {
      messagesEndRef.current?.scrollIntoView({ behavior: 'smooth' });
    }
  }, [messages, isOpen]);

  // Soft companion typing feedback ticks while composing a reply
  useEffect(() => {
    if (!isTyping || !prefs.typingSoundEnabled) return;
    let ticks = 0;
    playTypingKeySound(true);
    const id = window.setInterval(() => {
      ticks += 1;
      if (ticks >= 2) {
        window.clearInterval(id);
        return;
      }
      playTypingKeySound(true);
    }, 115);
    return () => window.clearInterval(id);
  }, [isTyping, prefs.typingSoundEnabled]);

  const scheduleMoodReset = useCallback((ms = 2100) => {
    if (moodTimeoutRef.current) clearTimeout(moodTimeoutRef.current);
    moodTimeoutRef.current = setTimeout(() => setCharacterState('idle'), ms);
  }, []);

  const handleExecuteAction = useCallback(
    (action: AssistantServiceAction) => {
      markInteraction();
      setCharacterState('success');
      onTriggerAction?.(action.actionKey);

      const repliesAr = [
        `تم! فتحت لك **${action.actionTitle}** فوراً. لو حابب ننتقل لأمر آخر أخبرني.`,
        `على طول! نفذت **${action.actionTitle}** أمامك الآن.`,
      ];
      const repliesEn = [
        `Done! Opened **${action.actionTitle}** for you right away.`,
        `All set — **${action.actionTitle}** is active now.`,
      ];
      const replyText = isEn
        ? repliesEn[turnCount % repliesEn.length]
        : repliesAr[turnCount % repliesAr.length];

      const confirmMsg: AssistantMessage = {
        id: `action-confirm-${Date.now()}`,
        sender: 'assistant',
        text: replyText,
        timestamp: new Date().toLocaleTimeString(isEn ? 'en-US' : 'ar-SA', {
          hour: '2-digit',
          minute: '2-digit',
        }),
        suggestionChips: isEn
          ? ['System Workflow Diagram', 'Customize Excel Table']
          : ['طريقة عمل النظام', 'تخصيص شكل جدول الإكسيل'],
      };

      setMessages((prev) => [...prev, confirmMsg]);
      scheduleMoodReset(2200);
    },
    [onTriggerAction, isEn, turnCount, markInteraction, scheduleMoodReset]
  );

  const handleGuideToAction = useCallback(
    (action: AssistantServiceAction) => {
      markInteraction();
      // Auto-close chat panel immediately so the target button/element is never obscured by the chat box
      setIsOpen(false);
      setCharacterState('guiding');

      // Capture resting left/right edge position so Wameed always returns to edge after temporary guiding
      const currentEdge =
        preGuideEdgePosRef.current ||
        snapFlamePositionToSideEdge(
          flamePos.x,
          flamePos.y,
          typeof window !== 'undefined' ? window.innerWidth : 1024,
          typeof window !== 'undefined' ? window.innerHeight : 768,
          companionSize,
          topClearance
        );
      preGuideEdgePosRef.current = currentEdge;

      try {
        const el = document.querySelector(action.targetSelector);
        if (el) {
          el.scrollIntoView({ behavior: 'smooth', block: 'center' });
          el.classList.add('assistant-target-highlight');

          setTimeout(() => {
            try {
              const rect = el.getBoundingClientRect();
              const rawGuidePos = computeGuideNearRectPosition(
                rect,
                window.innerWidth,
                window.innerHeight,
                companionSize
              );
              const nextPos = clampFlamePosition(
                rawGuidePos.x,
                rawGuidePos.y,
                window.innerWidth,
                window.innerHeight,
                companionSize,
                topClearance
              );
              recordTrailPoint(currentEdge);
              recordTrailPoint(nextPos);
              setFlamePos(nextPos);
            } catch {
              // ignore
            }
          }, 220);

          setCharacterSpeech(action.targetName);

          if (guideHighlightTimerRef.current) clearTimeout(guideHighlightTimerRef.current);
          guideHighlightTimerRef.current = setTimeout(() => {
            el.classList.remove('assistant-target-highlight');
          }, 4200);
        }
      } catch {
        // ignore
      }

      if (moodTimeoutRef.current) clearTimeout(moodTimeoutRef.current);
      moodTimeoutRef.current = setTimeout(() => {
        setCharacterState('idle');
        setCharacterSpeech('');
        if (preGuideEdgePosRef.current) {
          const returnEdge = snapFlamePositionToSideEdge(
            preGuideEdgePosRef.current.x,
            preGuideEdgePosRef.current.y,
            typeof window !== 'undefined' ? window.innerWidth : 1024,
            typeof window !== 'undefined' ? window.innerHeight : 768,
            companionSize,
            topClearance
          );
          preGuideEdgePosRef.current = null;
          setFlamePos(returnEdge);
          saveFlamePosition(returnEdge);
        }
      }, 4200);
    },
    [markInteraction, companionSize, flamePos, recordTrailPoint, topClearance]
  );

  const handleSaveOnboardingNickname = useCallback(
    (e?: React.FormEvent) => {
      e?.preventDefault();
      const cleaned = cleanNickname(nicknameDraft);
      updatePrefs((prev) => ({
        ...prev,
        userNickname: cleaned,
      }));
      const saved = saveCompanionOnboardingState({ completed: true, skipped: false });
      setOnboardingState(saved);
      setShowOnboardingCard(false);
      setCharacterState('success');
      playCompanionChime('win', prefs.soundEnabled);
      if (prefs.speaks) {
        setCharacterSpeech(
          cleaned
            ? isEn
              ? `Nice to meet you, ${cleaned}! ✨`
              : `تشرفنا يا ${cleaned}! ✨`
            : isEn
            ? 'All set! Happy to help anytime!'
            : 'تم الحفظ! يسعدني خدمتك دائماً!'
        );
      }
      scheduleMoodReset(2600);
    },
    [nicknameDraft, updatePrefs, prefs.soundEnabled, prefs.speaks, isEn, scheduleMoodReset]
  );

  const handleSkipOnboarding = useCallback(() => {
    const saved = saveCompanionOnboardingState({ completed: true, skipped: true });
    setOnboardingState(saved);
    setShowOnboardingCard(false);
    setCharacterState('idle');
  }, []);

  const handleSendMessage = (queryText: string) => {
    const trimmed = queryText.trim();
    if (!trimmed) return;

    markInteraction();
    updatePrefs((prev) => markDailyCompanionTaskDone(prev, 'ask_report'));

    const userMsg: AssistantMessage = {
      id: `user-${Date.now()}`,
      sender: 'user',
      text: trimmed,
      timestamp: new Date().toLocaleTimeString(isEn ? 'en-US' : 'ar-SA', {
        hour: '2-digit',
        minute: '2-digit',
      }),
    };

    const nextTurn = turnCount + 1;
    setTurnCount(nextTurn);
    setMessages((prev) => [...prev, userMsg]);
    setInputQuery('');
    setIsTyping(true);
    setCharacterState('thinking');

    setTimeout(() => {
      const context: AssistantContext = {
        reports,
        isOwner,
        currentVersion,
        assistantName,
        userNickname: prefs.userNickname,
        interactionWay: prefs.interactionWay,
        isOnline,
        language: activeLang,
        programName,
        columnTitles,
        templateKind,
        turnCount: nextTurn,
        screenSection,
        selectedMonth,
        lastIntentId: lastIntentRef.current,
      };
      const result = processAssistantQuery(trimmed, context);
      if (result.intentId) lastIntentRef.current = result.intentId;

      const assistantMsg: AssistantMessage = {
        id: `assistant-${Date.now()}`,
        sender: 'assistant',
        text: result.text,
        timestamp: new Date().toLocaleTimeString(isEn ? 'en-US' : 'ar-SA', {
          hour: '2-digit',
          minute: '2-digit',
        }),
        reportCards: result.reportCards,
        suggestionChips: result.suggestionChips,
        serviceAction: result.serviceAction,
        workflowDiagram: result.workflowDiagram,
      };

      setMessages((prev) => [...prev, assistantMsg]);
      setIsTyping(false);

      if (result.autoGuide && result.serviceAction) {
        setTimeout(() => handleGuideToAction(result.serviceAction!), 140);
      } else if (result.reportCards && result.reportCards.length > 0) {
        setCharacterState('success');
        scheduleMoodReset(2000);
      } else {
        setCharacterState('idle');
      }
    }, 280);
  };

  const smartFlame = useMemo(
    () =>
      computeSmartFlamePosition({
        preferredPos: flamePos,
        viewportWidth: viewport.w,
        viewportHeight: viewport.h,
        flameSize: companionSize,
        isInputFocused: isInputFocused && !isOpen,
        hasOpenModal: hasOpenModal && !isOpen,
        activeInputRect,
        isRtl,
        minTopClearance: topClearance,
      }),
    [flamePos, viewport, companionSize, isInputFocused, hasOpenModal, isOpen, activeInputRect, isRtl, topClearance]
  );

  const effectivePos = isDragging ? flamePos : smartFlame.position;
  const isAvoidingOverlay = !isDragging && !isOpen && smartFlame.isAvoidingOverlay;

  const panelPlacement = useMemo(
    () =>
      computeAssistantPanelPosition(
        effectivePos,
        viewport.w,
        viewport.h,
        330,
        400,
        companionSize,
        topClearance
      ),
    [effectivePos, viewport, companionSize, topClearance]
  );

  const bubbleAlign: 'left' | 'right' | 'center' =
    effectivePos.x < 140 ? 'left' : effectivePos.x > viewport.w - 200 ? 'right' : 'center';
  const bubblePlacement = computeFlameBubblePlacement(effectivePos.y, 132, topClearance);

  const wayLabel =
    prefs.interactionWay === 'practical_ops'
      ? isEn
        ? 'Practical'
        : 'عملي'
      : prefs.interactionWay === 'quiet_edge'
      ? isEn
        ? 'Quiet'
        : 'هادئ'
      : isEn
      ? 'Friendly'
      : 'ودود ومرح';

  const moodLabel =
    isDragging
      ? isEn
        ? 'Carried'
        : 'محمول'
      : characterState === 'angry'
      ? isEn
        ? 'Angry'
        : 'غاضب'
      : characterState === 'sparks'
      ? isEn
        ? 'Throwing Sparks'
        : 'يرمي شرارات'
      : characterState === 'flip'
      ? isEn
        ? 'Flipping'
        : 'يتشقلب'
      : characterState === 'humming'
      ? isEn
        ? 'Humming'
        : 'يدندن'
      : characterState === 'story'
      ? isEn
        ? 'Story Spark'
        : 'يحكي شرارة'
      : characterState === 'sleeping'
      ? isEn
        ? 'Sleeping'
        : 'نائم'
      : characterState === 'dancing'
      ? isEn
        ? 'Dancing'
        : 'يرقص'
      : characterState === 'hiding'
      ? isEn
        ? 'Hiding'
        : 'يختفي'
      : characterState === 'playing'
      ? isEn
        ? 'Playing'
        : 'يلعب'
      : characterState === 'bored'
      ? isEn
        ? 'Bored'
        : 'ملل'
      : characterState === 'guiding'
      ? isEn
        ? 'Guiding'
        : 'يرشدك'
      : isEn
      ? 'Calm'
      : 'هادئ';

  const effectiveIsVisible = propIsVisible !== undefined ? propIsVisible : prefs.isVisible;

  // Explicit Hide-Only Opt-Out (default is hidden on start unless enabled or passed via prop)
  if (!effectiveIsVisible) {
    return null;
  }

  const companionContent = (
    <MotionConfig reducedMotion={isLowSpec ? 'always' : 'user'}>
      {/* Subtle Glowing Dotted Movement Trail */}
      {!isLowSpec && trailPoints.length > 0 && (
        <div
          data-testid="companion-dotted-trail"
          className="fixed inset-0 pointer-events-none"
          style={{ zIndex: 63 }}
        >
          {trailPoints.map((pt, idx) => (
            <span
              key={pt.id}
              style={{
                position: 'fixed',
                left: pt.x - 4,
                top: pt.y - 4,
                width: 7,
                height: 7,
                borderRadius: '9999px',
                backgroundColor: characterState === 'angry' ? '#f97316' : effectiveCompanionColor,
                opacity: Math.max(0.18, (idx + 1) / (trailPoints.length + 2)),
                transform: `scale(${0.55 + (idx / Math.max(1, trailPoints.length)) * 0.55})`,
              }}
            />
          ))}
        </div>
      )}

      {/* Freely Draggable Companion Mascot (Portal Root on document.body, Guaranteed Visible Above Dashboard Chrome) */}
      <div
        role="button"
        tabIndex={0}
        aria-label={`${getTranslation('assistantAriaOpen', activeLang)}: ${assistantName}`}
        data-testid="in-app-assistant-toggle-btn"
        data-portal-mounted="true"
        onPointerDown={handlePointerDown}
        onPointerMove={handlePointerMove}
        onPointerUp={finishDrag}
        onPointerCancel={finishDrag}
        onKeyDown={(e) => {
          if (e.key === 'Enter' || e.key === ' ') {
            e.preventDefault();
            markInteraction();
            setIsOpen((prev) => !prev);
          }
        }}
        onMouseEnter={() => {
          markInteraction();
          if (!isDragging && characterState === 'idle') setCharacterState('hover');
        }}
        onMouseLeave={() => {
          if (characterState === 'hover') setCharacterState('idle');
        }}
        style={{
          position: 'fixed',
          left: `max(env(safe-area-inset-left, 0px), ${effectivePos.x}px)`,
          top: `max(env(safe-area-inset-top, 0px), ${effectivePos.y}px)`,
          width: companionSize,
          height: companionSize,
          minWidth: companionSize,
          minHeight: companionSize,
          opacity: 1,
          visibility: 'visible',
          zIndex: 65,
          touchAction: 'none',
          pointerEvents: 'auto',
          cursor: isDragging ? 'grabbing' : 'grab',
          transition:
            isDragging || isLowSpec
              ? 'none'
              : 'left 0.48s cubic-bezier(0.22, 1, 0.36, 1), top 0.48s cubic-bezier(0.22, 1, 0.36, 1)',
        }}
        className="select-none focus:outline-none"
      >
        <FlameCharacter
          state={isOpen && characterState === 'idle' ? 'hover' : characterState}
          archetype={activeCharDef.baseShape}
          size={companionSize}
          accentColor={effectiveCompanionColor}
          isDark={isDark}
          isDragging={isDragging}
          isAvoidingOverlay={isAvoidingOverlay}
          lowSpecMode={isLowSpec}
          reducedMotion={prefersReducedMotion}
          language={activeLang}
          characterName={assistantName}
          showNameTag={prefs.showNameTag && !isOpen}
          showStatusBadge={!isOpen && !isAvoidingOverlay}
          showSpeechBubble={
            !isDragging &&
            !isAvoidingOverlay &&
            (!isOpen || characterState === 'guiding') &&
            !!characterSpeech
          }
          speechText={characterSpeech}
          bubbleAlign={bubbleAlign}
          bubblePlacement={bubblePlacement}
        />
      </div>

      {/* Compact Advisory Chat Popover (External Main UI: Short Chat & Element Guide Only; Games live in Settings -> Friend) */}
      <AnimatePresence>
        {isOpen && (
          <motion.div
            key="in-app-assistant-panel"
            initial={isLowSpec ? false : { opacity: 0, y: 14, scale: 0.96 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={isLowSpec ? { opacity: 0 } : { opacity: 0, y: 12, scale: 0.96 }}
            transition={{ duration: isLowSpec ? 0.01 : 0.18, ease: [0.22, 1, 0.36, 1] }}
            role="dialog"
            aria-modal="true"
            aria-label={assistantName}
            dir={isRtl ? 'rtl' : 'ltr'}
            data-testid="in-app-assistant-panel"
            style={{
              position: 'fixed',
              left: panelPlacement.left,
              top: panelPlacement.top,
              width: panelPlacement.width,
              height: panelPlacement.height,
              zIndex: 64,
            }}
            className={`rounded-2xl border border-slate-200/75 dark:border-slate-700/75 shadow-xl flex flex-col overflow-hidden ${
              isLowSpec
                ? 'bg-white/95 dark:bg-slate-900/95'
                : 'bg-white/85 dark:bg-slate-900/85 backdrop-blur-lg'
            }`}
          >
            {/* Compact Header */}
            <div
              className={`px-3.5 py-2.5 text-white flex items-center justify-between shrink-0 ${
                isDark
                  ? 'bg-gradient-to-r from-slate-900 via-[#1E3A5F] to-sky-950'
                  : 'bg-gradient-to-r from-[#1E3A5F] via-slate-800 to-sky-900'
              }`}
            >
              <div className="flex items-center gap-2 min-w-0 flex-1">
                <div className="w-8 h-8 flex items-center justify-center shrink-0">
                  <FlameCharacter
                    state={characterState}
                    archetype={activeCharDef.baseShape}
                    size={32}
                    accentColor={effectiveCompanionColor}
                    isDark={isDark}
                    lowSpecMode={isLowSpec}
                    reducedMotion={prefersReducedMotion}
                    language={activeLang}
                  />
                </div>
                <div className="min-w-0 flex-1">
                  <div className="flex items-center gap-1.5 min-w-0">
                    <h3 className="text-xs font-bold truncate flex items-center gap-1">
                      <span>{assistantName}</span>
                      <Sparkles className="w-3 h-3 text-amber-300 shrink-0" />
                    </h3>
                    <span className="text-[10px] font-semibold text-sky-100/90 whitespace-nowrap shrink-0">
                      · {wayLabel} · {moodLabel}
                    </span>
                  </div>
                  <p className="text-[10px] text-sky-200/85 font-mono-num truncate">
                    {prefs.userNickname
                      ? isEn
                        ? `${prefs.userNickname} · Quick Guide`
                        : `${prefs.userNickname} · محادثة وإرشاد`
                      : isEn
                      ? `Quick Guide · v${currentVersion}`
                      : `محادثة وإرشاد مختصر · v${currentVersion}`}
                  </p>
                </div>
              </div>

              <div className="flex items-center gap-1 shrink-0">
                <button
                  type="button"
                  data-testid="assistant-tour-toggle-btn"
                  onClick={() => setShowOnboardingCard((s) => !s)}
                  title={isEn ? 'Quick Tour & Your Name' : 'جولة سريعة والاسم'}
                  aria-label={isEn ? 'Quick Tour & Your Name' : 'جولة سريعة والاسم'}
                  className={`px-2 py-1 rounded-xl text-[10px] font-bold transition-colors cursor-pointer ${
                    showOnboardingCard
                      ? 'bg-sky-400/30 text-white'
                      : 'text-white/80 hover:text-white hover:bg-white/10'
                  }`}
                >
                  {isEn ? 'Tour' : 'جولة'}
                </button>
                <button
                  type="button"
                  data-testid="focus-reading-mode-toggle"
                  onClick={() => setFocusReadingMode((prev) => !prev)}
                  title={isEn ? 'Focus Reading Mode' : 'وضع القراءة الهادئ'}
                  aria-label={isEn ? 'Focus Reading Mode' : 'وضع القراءة الهادئ'}
                  className={`p-1.5 rounded-xl transition-colors cursor-pointer ${
                    focusReadingMode
                      ? 'bg-amber-400/30 text-amber-200'
                      : 'text-white/80 hover:text-white hover:bg-white/10'
                  }`}
                >
                  <Sparkles className="w-4 h-4" />
                </button>
                <button
                  type="button"
                  data-testid="assistant-typing-sound-toggle"
                  onClick={() =>
                    updatePrefs({
                      ...prefs,
                      typingSoundEnabled: !prefs.typingSoundEnabled,
                    })
                  }
                  aria-label={
                    isEn
                      ? prefs.typingSoundEnabled
                        ? 'Mute typing sound'
                        : 'Enable typing sound'
                      : prefs.typingSoundEnabled
                      ? 'كتم صوت الكتابة'
                      : 'تفعيل صوت الكتابة'
                  }
                  title={
                    isEn
                      ? prefs.typingSoundEnabled
                        ? 'Typing sound: On'
                        : 'Typing sound: Muted'
                      : prefs.typingSoundEnabled
                      ? 'صوت الكتابة: مُفعّل'
                      : 'صوت الكتابة: صامت'
                  }
                  className={`p-1.5 rounded-xl transition-colors cursor-pointer ${
                    prefs.typingSoundEnabled
                      ? 'text-white/90 hover:text-white hover:bg-white/10'
                      : 'text-white/50 hover:text-white hover:bg-white/10'
                  }`}
                >
                  {prefs.typingSoundEnabled ? (
                    <Volume2 className="w-4 h-4" />
                  ) : (
                    <VolumeX className="w-4 h-4" />
                  )}
                </button>
                <button
                  type="button"
                  onClick={() => setIsOpen(false)}
                  aria-label="Close"
                  className="p-1.5 rounded-xl text-white/80 hover:text-white hover:bg-white/10 transition-colors cursor-pointer shrink-0"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
            </div>

            {/* Concise Dialogue Stream (Transparent Background-Free Assistant Replies) */}
            <div className="flex-1 overflow-y-auto px-3 py-2.5 space-y-2.5 bg-transparent">
              {showOnboardingCard && (
                <div
                  data-testid="companion-onboarding-card"
                  className="rounded-xl border border-sky-300/60 dark:border-sky-700/60 bg-sky-50/75 dark:bg-slate-800/75 p-2.5 space-y-2.5 text-xs"
                >
                  <div className="flex items-start justify-between gap-2">
                    <p className="font-bold text-slate-900 dark:text-slate-100 leading-snug">
                      {buildOnboardingGreetingText(activeLang, assistantName, prefs.userNickname)}
                    </p>
                    <button
                      type="button"
                      data-testid="companion-onboarding-skip-btn"
                      onClick={handleSkipOnboarding}
                      className="text-[10px] font-bold text-slate-500 hover:text-slate-800 dark:text-slate-400 dark:hover:text-white px-1.5 py-0.5 rounded cursor-pointer shrink-0"
                    >
                      {isEn ? 'Skip' : 'تخطي'}
                    </button>
                  </div>

                  {/* Quick Interactive Tour Destinations */}
                  <div className="space-y-1">
                    <div className="text-[10px] font-bold text-sky-700 dark:text-sky-300">
                      {isEn ? 'Quick System Tour (tap to highlight):' : 'جولة سريعة على أقسام النظام (اضغط للإشارة):'}
                    </div>
                    <div className="grid grid-cols-2 gap-1.5">
                      {COMPANION_TOUR_DESTINATIONS.map((stop) => (
                        <div
                          key={stop.id}
                          className="rounded-lg border border-slate-200/80 dark:border-slate-700/80 bg-white/85 dark:bg-slate-900/70 p-1.5 flex items-center justify-between gap-1"
                        >
                          <button
                            type="button"
                            data-testid={`tour-stop-${stop.id}`}
                            onClick={() =>
                              handleGuideToAction({
                                actionKey: stop.actionKey as AssistantServiceAction['actionKey'],
                                actionTitle: isEn ? stop.titleEn : stop.titleAr,
                                doItLabel: isEn ? 'Open' : 'افتح',
                                showMeLabel: isEn ? 'Point' : 'دلّني',
                                targetSelector: stop.targetSelector,
                                targetName: isEn ? stop.titleEn : stop.titleAr,
                                actionPrompt: isEn ? stop.descEn : stop.descAr,
                              })
                            }
                            className="text-start min-w-0 flex-1 cursor-pointer"
                            title={isEn ? stop.descEn : stop.descAr}
                          >
                            <div className="text-[10px] font-bold text-slate-800 dark:text-slate-100 truncate">
                              {isEn ? stop.titleEn : stop.titleAr}
                            </div>
                          </button>
                          <button
                            type="button"
                            data-testid={`tour-open-${stop.id}`}
                            onClick={() => {
                              saveCompanionOnboardingState({ completed: true, skipped: false });
                              setOnboardingState((prev) => ({ ...prev, completed: true }));
                              setIsOpen(false);
                              onTriggerAction?.(stop.actionKey);
                            }}
                            className="px-1.5 py-0.5 rounded bg-sky-500/15 text-sky-700 dark:text-sky-300 text-[9px] font-bold hover:bg-sky-500/25 cursor-pointer shrink-0"
                          >
                            {isEn ? 'Go' : 'فتح'}
                          </button>
                        </div>
                      ))}
                    </div>
                  </div>

                  {/* Polite Nickname Prompt */}
                  <form
                    onSubmit={handleSaveOnboardingNickname}
                    className="space-y-1.5 pt-1.5 border-t border-sky-200/60 dark:border-slate-700/60"
                  >
                    <label
                      htmlFor="companion-onboarding-nickname"
                      className="block text-[10px] font-bold text-slate-700 dark:text-slate-200"
                    >
                      {isEn ? 'What should we call you? (Optional)' : 'بماذا نناديك؟ / اسمك إيه؟ (اختياري)'}
                    </label>
                    <div className="flex items-center gap-1.5">
                      <input
                        id="companion-onboarding-nickname"
                        type="text"
                        maxLength={24}
                        value={nicknameDraft}
                        onChange={(e) => setNicknameDraft(e.target.value)}
                        data-testid="companion-onboarding-nickname-input"
                        placeholder={isEn ? 'e.g. Youssef' : 'مثال: يوسف أو أبو فهد'}
                        className="flex-1 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-2 py-1 text-[11px] text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-sky-500"
                      />
                      <button
                        type="submit"
                        data-testid="companion-onboarding-save-btn"
                        className="rounded-lg accent-btn px-2.5 py-1 text-[10px] font-bold text-white cursor-pointer shrink-0"
                      >
                        {isEn ? 'Save' : 'حفظ'}
                      </button>
                    </div>
                  </form>
                </div>
              )}
              {messages.map((msg, idx) => {
                const isLatestAssistant = msg.id === messages[messages.length - 1]?.id;
                const isDimmed = focusReadingMode && !isLatestAssistant;
                return (
                <div
                  key={msg.id}
                  className={`flex gap-2 transition-all duration-300 ${
                    msg.sender === 'user' ? 'flex-row-reverse' : 'flex-row'
                  } ${isDimmed ? 'opacity-25 blur-[0.5px] scale-[0.98]' : 'opacity-100'}`}
                >
                  <div
                    className={`w-6 h-6 rounded-full flex items-center justify-center shrink-0 text-[10px] mt-0.5 ${
                      msg.sender === 'user'
                        ? 'bg-[#1E3A5F] text-white'
                        : 'accent-btn text-white shadow-xs'
                    }`}
                  >
                    {msg.sender === 'user' ? (
                      <User className="w-3 h-3" />
                    ) : (
                      <Bot className="w-3 h-3" />
                    )}
                  </div>

                  <div
                    data-testid={msg.sender === 'assistant' ? 'assistant-chat-reply' : undefined}
                    className={`max-w-[86%] text-xs leading-relaxed ${
                      msg.sender === 'user'
                        ? 'rounded-xl px-3 py-1.5 bg-[#1E3A5F]/90 text-white'
                        : 'bg-transparent border-0 shadow-none px-0.5 py-0.5 text-slate-900 dark:text-slate-100 font-medium'
                    }`}
                  >
                    <p className={`whitespace-pre-line break-words ${isLatestAssistant && focusReadingMode ? 'text-sm font-bold text-sky-950 dark:text-sky-200 scale-[1.02]' : 'font-medium'}`}>{msg.text}</p>

                    {msg.workflowDiagram && msg.workflowDiagram.length > 0 && (
                      <div className="mt-2 pt-2 border-t border-slate-200/60 dark:border-slate-700/60 space-y-1.5">
                        <div className="flex items-center gap-1.5 text-sky-600 dark:text-sky-400 font-bold text-[11px]">
                          <Layers className="w-3.5 h-3.5" />
                          <span>{getTranslation('workflowTitle', activeLang)}</span>
                        </div>
                        {msg.workflowDiagram.map((step: WorkflowStep) => (
                          <div
                            key={step.number}
                            className="py-1 px-1.5 flex items-start gap-2 border-b border-slate-200/40 dark:border-slate-800/50 last:border-b-0"
                          >
                            <span className="w-4 h-4 rounded-full accent-btn text-white font-bold text-[9px] flex items-center justify-center shrink-0 mt-0.5">
                              {step.number}
                            </span>
                            <div className="min-w-0 flex-1">
                              <h4 className="font-bold text-[11px] text-slate-800 dark:text-slate-200">
                                {step.title}
                              </h4>
                              <p className="text-[10px] text-slate-600 dark:text-slate-400 leading-snug">
                                {step.description}
                              </p>
                            </div>
                          </div>
                        ))}
                      </div>
                    )}

                    {msg.serviceAction && (
                      <div className="mt-2 pt-2 border-t border-slate-200/60 dark:border-slate-700/60">
                        <div className="grid grid-cols-2 gap-1.5">
                          <button
                            type="button"
                            data-testid="assistant-action-execute-btn"
                            onClick={() => handleExecuteAction(msg.serviceAction!)}
                            className="flex items-center justify-center gap-1 py-1.5 px-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white font-bold text-[10px] transition-colors cursor-pointer"
                          >
                            <Zap className="w-3 h-3" />
                            <span>{msg.serviceAction.doItLabel}</span>
                          </button>

                          <button
                            type="button"
                            data-testid="assistant-action-guide-btn"
                            onClick={() => handleGuideToAction(msg.serviceAction!)}
                            className="flex items-center justify-center gap-1 py-1.5 px-2.5 rounded-xl accent-btn text-white font-bold text-[10px] transition-colors cursor-pointer"
                          >
                            <Navigation className="w-3 h-3" />
                            <span>{msg.serviceAction.showMeLabel}</span>
                          </button>
                        </div>
                      </div>
                    )}

                    {msg.reportCards && msg.reportCards.length > 0 && (
                      <div className="mt-2 pt-1.5 border-t border-slate-200/60 dark:border-slate-700/60 space-y-1.5">
                        {msg.reportCards.map((rep) => (
                          <div
                            key={rep.id}
                            onClick={() => onOpenReportDetails?.(rep)}
                            className="p-2 rounded-lg border border-slate-200/70 dark:border-slate-700/70 hover:border-sky-500 transition-colors cursor-pointer flex items-center justify-between gap-2"
                          >
                            <div className="flex items-center gap-2 min-w-0">
                              <FileText className="w-3.5 h-3.5 text-sky-500 shrink-0" />
                              <div className="min-w-0">
                                <p className="font-bold text-[11px] text-slate-800 dark:text-slate-200 truncate">
                                  #{rep.id} · {rep.contractor || 'Independent'}
                                </p>
                                <p className="text-[10px] text-slate-500 truncate">
                                  {rep.workOrder ? `WO: ${rep.workOrder} · ` : ''}
                                  {rep.location || rep.operationDate || ''}
                                </p>
                              </div>
                            </div>
                            {isRtl ? (
                              <ChevronLeft className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                            ) : (
                              <ChevronRight className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                            )}
                          </div>
                        ))}
                      </div>
                    )}

                    {msg.suggestionChips && msg.suggestionChips.length > 0 && (
                      <div className="mt-2 flex flex-wrap gap-1">
                        {msg.suggestionChips.map((chip, idx) => (
                          <button
                            key={idx}
                            type="button"
                            onClick={() => handleSendMessage(chip)}
                            className="inline-flex items-center gap-1 rounded-lg border border-sky-300/70 dark:border-sky-700/70 px-2 py-0.5 text-[10px] font-semibold text-sky-800 dark:text-sky-200 hover:bg-sky-500/10 transition-colors cursor-pointer"
                          >
                            <HelpCircle className="w-2.5 h-2.5 text-sky-500" />
                            <span>{chip}</span>
                          </button>
                        ))}
                      </div>
                    )}

                    <span className="block text-[9px] text-slate-400 dark:text-slate-500 mt-0.5 font-mono-num">
                      {msg.timestamp}
                    </span>
                  </div>
                </div>
                );
              })}

              {isTyping && (
                <div className="flex gap-2 items-center text-xs text-slate-500 dark:text-slate-400">
                  <Bot className="w-3.5 h-3.5 text-sky-500 shrink-0" />
                  <span>
                    {assistantName} {getTranslation('assistantThinking', activeLang)}
                  </span>
                </div>
              )}
              <div ref={messagesEndRef} />
            </div>

            {/* Compact Chat Input Footer */}
            <div className="p-2.5 border-t border-slate-200/70 dark:border-slate-800/70 shrink-0 pb-[max(0.625rem,env(safe-area-inset-bottom))]">
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  handleSendMessage(inputQuery);
                }}
                className="flex items-center gap-1.5"
              >
                <input
                  type="text"
                  value={inputQuery}
                  onChange={(e) => {
                    const nextVal = e.target.value;
                    if (nextVal.length > inputQuery.length) {
                      playTypingKeySound(prefs.typingSoundEnabled);
                    }
                    setInputQuery(nextVal);
                  }}
                  placeholder={getTranslation('assistantInputPlaceholder', activeLang)}
                  className="flex-1 rounded-xl border border-slate-300/80 dark:border-slate-700 bg-transparent px-3 py-1.5 text-xs text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-sky-500"
                />
                <button
                  type="submit"
                  disabled={!inputQuery.trim()}
                  aria-label={getTranslation('assistantSendAria', activeLang)}
                  className="inline-flex items-center justify-center w-8 h-8 rounded-xl accent-btn text-white disabled:opacity-40 transition-colors shrink-0 shadow-xs cursor-pointer"
                >
                  <Send className={`w-3.5 h-3.5 ${!isRtl ? 'rotate-180' : ''}`} />
                </button>
              </form>
            </div>
          </motion.div>
        )}
      </AnimatePresence>
    </MotionConfig>
  );

  if (typeof document !== 'undefined' && document.body) {
    return createPortal(companionContent, document.body);
  }
  return companionContent;
};
