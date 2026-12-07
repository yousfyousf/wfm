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
  MessageSquare,
  Gamepad2,
  Heart,
  Hand,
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
  getDefaultFlamePosition,
  computeAssistantPanelPosition,
  computeGuideNearRectPosition,
  computeSmartFlamePosition,
  computeAutonomousWanderPosition,
  getCompanionLivingBubble,
  getCompanionTimeGreeting,
  getDanceReactionSpeech,
  getPetReactionSpeech,
  getHighFiveReactionSpeech,
  SafeAreaInsets,
  ZERO_SAFE_AREA,
} from '../utils/inAppAssistantLogic';
import { readSafeAreaInsets } from '../utils/safeArea';
import { FlameCharacter, FlameCharacterState } from './FlameCharacter';
import { CompanionMiniGames } from './CompanionMiniGames';
import {
  COMPANION_POSITION_STORAGE_KEY,
  COMPANION_RESET_POSITION_EVENT,
  CompanionMood,
  loadCompanionPreferences,
  markDailyCompanionTaskDone,
  playCompanionChime,
  playTypingTick,
  resolveActiveCharacterDefinition,
  resolveActiveCompanionName,
  resolveEffectiveCompanionColor,
  saveCompanionPreferences,
} from '../utils/companionConfig';
import { useCompanionPreferences } from '../utils/useCompanionPreferences';
import { SupportedLanguage, useLanguage, getTranslation } from '../utils/i18n';

interface InAppAssistantProps {
  reports: ReportRecord[];
  isOwner: boolean;
  currentVersion: string;
  accentColor?: string;
  isDark?: boolean;
  isOnline?: boolean;
  language?: SupportedLanguage;
  programName?: string;
  columnTitles?: Record<string, string>;
  /** Lite / Low-Spec mode: lighter effects and fewer endless loops. Never hides the companion. */
  lowSpecMode?: boolean;
  onOpenReportDetails?: (report: ReportRecord) => void;
  onTriggerAction?: (actionKey: string) => void;
}

export const ASSISTANT_NAME_STORAGE_KEY = 'balaghat_assistant_name_v1';
export const FLAME_POSITION_STORAGE_KEY = COMPANION_POSITION_STORAGE_KEY;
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

function loadSavedFlamePosition(isRtl: boolean, insets: SafeAreaInsets): FlamePosition {
  const vw = typeof window !== 'undefined' ? window.innerWidth : 1280;
  const vh = typeof window !== 'undefined' ? window.innerHeight : 800;
  try {
    if (typeof localStorage !== 'undefined') {
      const raw = localStorage.getItem(FLAME_POSITION_STORAGE_KEY);
      if (raw) {
        const parsed = JSON.parse(raw);
        if (Number.isFinite(parsed?.x) && Number.isFinite(parsed?.y)) {
          // Auto-check on load: a stale/off-screen saved spot is pulled back inside the viewport + Safe Area.
          return clampFlamePosition(parsed.x, parsed.y, vw, vh, FLAME_SIZE, insets);
        }
      }
    }
  } catch {
    // ignore
  }
  return getDefaultFlamePosition(vw, vh, isRtl, FLAME_SIZE, insets);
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

/** Main-screen tabs are guidance + play only. Editing the companion lives in the top Settings. */
type AssistantTabId = 'chat' | 'play';

/** Moods that a random wander tick must never overwrite. */
const PROTECTED_MOODS: ReadonlySet<CompanionMood> = new Set<CompanionMood>([
  'guiding',
  'thinking',
  'success',
  'greeting',
  'dancing',
  'hiding',
]);

export const InAppAssistant: React.FC<InAppAssistantProps> = ({
  reports,
  isOwner,
  currentVersion,
  accentColor,
  isDark = true,
  isOnline = true,
  language: propLanguage,
  programName,
  columnTitles,
  lowSpecMode = false,
  onOpenReportDetails,
  onTriggerAction,
}) => {
  const { language: hookLanguage, isRtl } = useLanguage();
  const activeLang: SupportedLanguage = propLanguage || hookLanguage || 'ar';
  const isEn = activeLang === 'en';

  const [isOpen, setIsOpen] = useState(false);
  const [panelTab, setPanelTab] = useState<AssistantTabId>('chat');
  const [prefs, updatePrefs] = useCompanionPreferences();
  const isCompanionVisible = prefs.isVisible !== false;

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
    w: typeof window !== 'undefined' ? window.innerWidth : 1280,
    h: typeof window !== 'undefined' ? window.innerHeight : 800,
  }));
  const [safeInsets, setSafeInsets] = useState<SafeAreaInsets>(() => readSafeAreaInsets());
  const safeInsetsRef = useRef<SafeAreaInsets>(safeInsets);
  safeInsetsRef.current = safeInsets;
  const [flamePos, setFlamePos] = useState<FlamePosition>(() =>
    loadSavedFlamePosition(isRtl, safeInsets)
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

  // Living Mood & Speech State
  const [characterState, setCharacterState] = useState<FlameCharacterState>('idle');
  const [characterSpeech, setCharacterSpeech] = useState<string>('');
  const [turnCount, setTurnCount] = useState(0);
  const [inputQuery, setInputQuery] = useState('');
  const lastActivityRef = useRef<number>(Date.now());
  const wanderTickRef = useRef<number>(1);

  // Smart avoidance state when typing or when modals are open
  const [isInputFocused, setIsInputFocused] = useState(false);
  const [activeInputRect, setActiveInputRect] = useState<{
    left: number;
    top: number;
    right: number;
    bottom: number;
  } | null>(null);
  const [hasOpenModal, setHasOpenModal] = useState(false);

  // Track reduced-motion setting
  useEffect(() => {
    if (typeof window === 'undefined') return;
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

  // Auto-check the position on load and re-clamp inside viewport + Safe Area on resize / rotation
  useEffect(() => {
    const handleViewportUpdate = () => {
      const vw = window.innerWidth;
      const vh = window.innerHeight;
      const insets = readSafeAreaInsets();
      setSafeInsets(insets);
      setViewport({ w: vw, h: vh });
      setFlamePos((prev) => {
        const next = clampFlamePosition(prev.x, prev.y, vw, vh, FLAME_SIZE, insets);
        if (next.x !== prev.x || next.y !== prev.y) saveFlamePosition(next);
        return next;
      });
    };
    handleViewportUpdate();
    window.addEventListener('resize', handleViewportUpdate);
    window.addEventListener('orientationchange', handleViewportUpdate);
    return () => {
      window.removeEventListener('resize', handleViewportUpdate);
      window.removeEventListener('orientationchange', handleViewportUpdate);
    };
  }, []);

  // "Show & restore default position" from Settings jumps the companion to a safe default spot
  useEffect(() => {
    const onReset = () => {
      const next = getDefaultFlamePosition(
        window.innerWidth,
        window.innerHeight,
        isRtl,
        FLAME_SIZE,
        safeInsetsRef.current
      );
      setFlamePos(next);
      saveFlamePosition(next);
      setIsDragging(false);
      setCharacterState('idle');
    };
    window.addEventListener(COMPANION_RESET_POSITION_EVENT, onReset);
    return () => window.removeEventListener(COMPANION_RESET_POSITION_EVENT, onReset);
  }, [isRtl]);

  // A hidden companion has no open panel
  useEffect(() => {
    if (!isCompanionVisible) setIsOpen(false);
  }, [isCompanionVisible]);

  // Greets once when the companion first appears (time-aware, uses the nickname only if set)
  const greetedRef = useRef(false);
  useEffect(() => {
    if (greetedRef.current || !isCompanionVisible) return;
    greetedRef.current = true;
    setCharacterState('greeting');
    if (prefs.speaks && prefs.interactionWay !== 'quiet_edge') {
      setCharacterSpeech(getCompanionTimeGreeting(activeLang, prefs.userNickname));
    }
    const timer = setTimeout(() => {
      setCharacterState((prev) => (prev === 'greeting' ? 'idle' : prev));
      setCharacterSpeech((prev) => (prev ? '' : prev));
    }, 3200);
    return () => clearTimeout(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isCompanionVisible]);

  // Lets the mini-games drive the companion's mood (dance, hide, win...) for every avatar shape
  const moodResetRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const handleCompanionMood = useCallback(
    (mood: CompanionMood, durationMs = 2000) => {
      lastActivityRef.current = Date.now();
      setCharacterState(mood);
      if (mood === 'dancing') {
        playCompanionChime('high_five', prefs.soundEnabled);
        setCharacterSpeech(getDanceReactionSpeech(activeLang, prefs.userNickname, turnCount));
      }
      if (moodResetRef.current) clearTimeout(moodResetRef.current);
      moodResetRef.current = setTimeout(() => {
        setCharacterState((prev) => (prev === mood ? 'idle' : prev));
        setCharacterSpeech('');
      }, durationMs);
    },
    [activeLang, prefs.soundEnabled, prefs.userNickname, turnCount]
  );
  useEffect(
    () => () => {
      if (moodResetRef.current) clearTimeout(moodResetRef.current);
    },
    []
  );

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
    if (typeof document === 'undefined') return;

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

    const checkOpenModals = () => {
      const modals = document.querySelectorAll(
        '[role="dialog"][aria-modal="true"]:not([data-testid="in-app-assistant-panel"])'
      );
      setHasOpenModal(modals.length > 0);
    };

    checkOpenModals();
    const observer = new MutationObserver(checkOpenModals);
    observer.observe(document.body, { childList: true, subtree: true, attributes: true });

    document.addEventListener('focusin', handleFocusIn);
    document.addEventListener('focusout', handleFocusOut);
    return () => {
      observer.disconnect();
      document.removeEventListener('focusin', handleFocusIn);
      document.removeEventListener('focusout', handleFocusOut);
    };
  }, []);

  // Gentle Autonomous Movement & Mood Lifecycle (Sleeping on Idle, Playing / Bored peeks)
  useEffect(() => {
    if (
      isOpen ||
      isDragging ||
      isInputFocused ||
      hasOpenModal ||
      prefersReducedMotion ||
      prefs.interactionWay === 'quiet_edge'
    ) {
      return;
    }

    const interval = setInterval(() => {
      const idleMs = Date.now() - lastActivityRef.current;

      // Sleep softly after 45s of no user interaction
      if (idleMs > 45_000) {
        setCharacterState((prev) =>
          prev === 'idle' || prev === 'bored' ? 'sleeping' : prev
        );
        return;
      }

      if (!prefs.autonomousMove) return;

      wanderTickRef.current += 1;
      const tick = wanderTickRef.current;

      // Friendly companions occasionally shift between idle, bored, and playing
      if (prefs.interactionWay === 'friendly_fun') {
        const nextMood: 'idle' | 'playing' | 'bored' | 'hiding' | 'dancing' =
          tick % 7 === 0
            ? 'hiding'
            : tick % 11 === 0
            ? 'dancing'
            : tick % 5 === 0
            ? 'bored'
            : tick % 3 === 0
            ? 'playing'
            : 'idle';
        setCharacterState((prev) => (PROTECTED_MOODS.has(prev) ? prev : nextMood));
        setFlamePos((prev) => {
          const next = computeAutonomousWanderPosition({
            currentPos: prev,
            viewportWidth: window.innerWidth,
            viewportHeight: window.innerHeight,
            flameSize: FLAME_SIZE,
            mood: nextMood,
            seed: tick,
            insets: safeInsetsRef.current,
          });
          saveFlamePosition(next);
          return next;
        });
      } else {
        // Practical ops keeps subtle minimal nudges near edge
        setFlamePos((prev) => {
          const next = computeAutonomousWanderPosition({
            currentPos: prev,
            viewportWidth: window.innerWidth,
            viewportHeight: window.innerHeight,
            flameSize: FLAME_SIZE,
            mood: 'idle',
            seed: tick,
            insets: safeInsetsRef.current,
          });
          saveFlamePosition(next);
          return next;
        });
      }
    }, 9500);

    return () => clearInterval(interval);
  }, [
    isOpen,
    isDragging,
    isInputFocused,
    hasOpenModal,
    prefersReducedMotion,
    prefs.autonomousMove,
    prefs.interactionWay,
  ]);

  // Contextual Speech Bubble Lifecycle
  useEffect(() => {
    if (!prefs.speaks || isOpen || isDragging || isInputFocused || hasOpenModal) {
      if (characterState !== 'guiding') setCharacterSpeech('');
      return;
    }

    const moodForBubble: 'idle' | 'playing' | 'bored' | 'sleeping' | 'dancing' | 'hiding' =
      characterState === 'playing' ||
      characterState === 'bored' ||
      characterState === 'sleeping' ||
      characterState === 'dancing' ||
      characterState === 'hiding'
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
    if (!prefs.speaks || prefs.interactionWay === 'quiet_edge' || isInputFocused || hasOpenModal) {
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
  }, [isOnline, prefs.speaks, prefs.interactionWay, prefs.userNickname, activeLang, programName, isInputFocused, hasOpenModal]);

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
        FLAME_SIZE,
        safeInsetsRef.current
      );
      setFlamePos(next);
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
      saveFlamePosition(
        clampFlamePosition(
          meta.originX + (e.clientX - meta.startClientX),
          meta.originY + (e.clientY - meta.startClientY),
          window.innerWidth,
          window.innerHeight,
          FLAME_SIZE,
          safeInsetsRef.current
        )
      );
    } else {
      markInteraction();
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

  useEffect(() => {
    setMessages((prev) => [
      buildWelcomeMessage(assistantName, activeLang),
      ...prev.filter((m) => m.id !== 'msg-welcome'),
    ]);
  }, [activeLang, assistantName, buildWelcomeMessage]);

  useEffect(() => {
    if (isOpen && panelTab === 'chat') {
      messagesEndRef.current?.scrollIntoView({ behavior: 'smooth' });
    }
  }, [messages, isOpen, panelTab]);

  const handlePetCompanion = useCallback(() => {
    markInteraction();
    setCharacterState('success');
    playCompanionChime('pet', prefs.soundEnabled);
    updatePrefs((prev) => markDailyCompanionTaskDone(prev, 'pet'));

    const speech = getPetReactionSpeech(
      activeLang,
      prefs.interactionWay,
      prefs.userNickname,
      turnCount
    );
    setTurnCount((c) => c + 1);
    setMessages((prev) => [
      ...prev,
      {
        id: `pet-${Date.now()}`,
        sender: 'assistant',
        text: speech,
        timestamp: new Date().toLocaleTimeString(isEn ? 'en-US' : 'ar-SA', {
          hour: '2-digit',
          minute: '2-digit',
        }),
      },
    ]);
    setTimeout(() => setCharacterState('idle'), 1900);
  }, [
    markInteraction,
    prefs.soundEnabled,
    prefs.interactionWay,
    prefs.userNickname,
    activeLang,
    turnCount,
    isEn,
    updatePrefs,
  ]);

  const handleHighFiveCompanion = useCallback(() => {
    markInteraction();
    setCharacterState('playing');
    playCompanionChime('high_five', prefs.soundEnabled);
    updatePrefs((prev) => markDailyCompanionTaskDone(prev, 'high_five'));

    const speech = getHighFiveReactionSpeech(
      activeLang,
      prefs.interactionWay,
      prefs.userNickname,
      turnCount
    );
    setTurnCount((c) => c + 1);
    setMessages((prev) => [
      ...prev,
      {
        id: `highfive-${Date.now()}`,
        sender: 'assistant',
        text: speech,
        timestamp: new Date().toLocaleTimeString(isEn ? 'en-US' : 'ar-SA', {
          hour: '2-digit',
          minute: '2-digit',
        }),
      },
    ]);
    setTimeout(() => setCharacterState('idle'), 2000);
  }, [
    markInteraction,
    prefs.soundEnabled,
    prefs.interactionWay,
    prefs.userNickname,
    activeLang,
    turnCount,
    isEn,
    updatePrefs,
  ]);

  const handleGameRoundComplete = useCallback(
    (won: boolean) => {
      markInteraction();
      setCharacterState(won ? 'success' : 'playing');
      if (won) playCompanionChime('win', prefs.soundEnabled);
      updatePrefs((prev) => markDailyCompanionTaskDone(prev, 'play_game'));
      setTimeout(() => setCharacterState('idle'), 1700);
    },
    [markInteraction, prefs.soundEnabled, updatePrefs]
  );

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
      setTimeout(() => setCharacterState('idle'), 2200);
    },
    [onTriggerAction, isEn, turnCount, markInteraction]
  );

  const handleGuideToAction = useCallback((action: AssistantServiceAction) => {
    markInteraction();
    setCharacterState('guiding');

    try {
      const el = document.querySelector(action.targetSelector);
      if (el) {
        el.scrollIntoView({ behavior: 'smooth', block: 'center' });
        el.classList.add('assistant-target-highlight');

        setTimeout(() => {
          try {
            const rect = el.getBoundingClientRect();
            const nextPos = computeGuideNearRectPosition(
              rect,
              window.innerWidth,
              window.innerHeight,
              FLAME_SIZE,
              safeInsetsRef.current
            );
            setFlamePos(nextPos);
            saveFlamePosition(nextPos);
          } catch {
            // ignore
          }
        }, 260);

        setCharacterSpeech(action.targetName);

        setTimeout(() => {
          el.classList.remove('assistant-target-highlight');
        }, 4200);
      }
    } catch {
      // ignore
    }

    setTimeout(() => {
      setCharacterState('idle');
      setCharacterSpeech('');
    }, 4200);
  }, [markInteraction]);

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
        turnCount: nextTurn,
      };
      const result = processAssistantQuery(trimmed, context);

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

      if (result.reportCards && result.reportCards.length > 0) {
        setCharacterState('success');
        setTimeout(() => setCharacterState('idle'), 2000);
      } else {
        setCharacterState('idle');
      }
    }, 320);
  };

  const smartFlame = useMemo(
    () =>
      computeSmartFlamePosition({
        preferredPos: flamePos,
        viewportWidth: viewport.w,
        viewportHeight: viewport.h,
        flameSize: FLAME_SIZE,
        isInputFocused: isInputFocused && !isOpen,
        hasOpenModal: hasOpenModal && !isOpen,
        activeInputRect,
        isRtl,
        insets: safeInsets,
      }),
    [flamePos, viewport, isInputFocused, hasOpenModal, isOpen, activeInputRect, isRtl, safeInsets]
  );

  const effectivePos = isDragging ? flamePos : smartFlame.position;
  const isAvoidingOverlay = !isDragging && !isOpen && smartFlame.isAvoidingOverlay;

  const panelPlacement = useMemo(
    () =>
      computeAssistantPanelPosition(effectivePos, viewport.w, viewport.h, 430, 590, FLAME_SIZE),
    [effectivePos, viewport]
  );

  const bubbleAlign: 'left' | 'right' | 'center' =
    effectivePos.x < 110 ? 'left' : effectivePos.x > viewport.w - 170 ? 'right' : 'center';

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
    characterState === 'sleeping'
      ? isEn
        ? 'Sleeping'
        : 'نائم'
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
      : characterState === 'dancing'
      ? isEn
        ? 'Dancing'
        : 'يرقص'
      : characterState === 'hiding'
      ? isEn
        ? 'Hiding'
        : 'يختبئ'
      : characterState === 'greeting'
      ? isEn
        ? 'Welcome'
        : 'يرحب'
      : characterState === 'success'
      ? isEn
        ? 'Happy'
        : 'سعيد'
      : isEn
      ? 'Calm'
      : 'هادئ';

  const portalTarget = typeof document !== 'undefined' ? document.body : null;
  if (!portalTarget) return null;

  const companionTree = (
    <MotionConfig reducedMotion="user">
      {/* Freely Draggable Companion Mascot (Zero Enclosing Circle, Smart Avoidance) */}
      {isCompanionVisible && (
      <div
        data-companion-root="true"
        data-companion-lite={lowSpecMode ? 'true' : 'false'}
        role="button"
        tabIndex={0}
        aria-label={`${getTranslation('assistantAriaOpen', activeLang)}: ${assistantName}`}
        data-testid="in-app-assistant-toggle-btn"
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
          left: effectivePos.x,
          top: effectivePos.y,
          width: FLAME_SIZE,
          height: FLAME_SIZE,
          zIndex: 9999,
          touchAction: 'none',
          cursor: isDragging ? 'grabbing' : 'grab',
          transition: isDragging
            ? 'none'
            : 'left 0.48s cubic-bezier(0.22, 1, 0.36, 1), top 0.48s cubic-bezier(0.22, 1, 0.36, 1)',
        }}
        className="select-none focus:outline-none"
      >
        <FlameCharacter
          state={isOpen && characterState === 'idle' ? 'hover' : characterState}
          archetype={activeCharDef.baseShape}
          size={FLAME_SIZE}
          accentColor={effectiveCompanionColor}
          isDark={isDark}
          isDragging={isDragging}
          isAvoidingOverlay={isAvoidingOverlay}
          language={activeLang}
          characterName={assistantName}
          showNameTag={prefs.showNameTag && !isOpen}
          showSpeechBubble={
            !isDragging &&
            !isAvoidingOverlay &&
            (!isOpen || characterState === 'guiding') &&
            !!characterSpeech
          }
          speechText={characterSpeech}
          onTypingTick={() => playTypingTick(prefs.soundEnabled && prefs.typingSound && !lowSpecMode)}
          bubbleAlign={bubbleAlign}
          lite={lowSpecMode}
        />
      </div>
      )}

      {/* Interactive Companion Panel */}
      <AnimatePresence>
        {isOpen && isCompanionVisible && (
          <motion.div
            key="in-app-assistant-panel"
            initial={{ opacity: 0, y: 20, scale: 0.95 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: 16, scale: 0.95 }}
            transition={{ duration: 0.2, ease: [0.22, 1, 0.36, 1] }}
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
              zIndex: 54,
            }}
            className="rounded-3xl bg-white/95 dark:bg-slate-900/95 backdrop-blur-xl border border-slate-200/80 dark:border-slate-700/80 shadow-2xl flex flex-col overflow-hidden"
          >
            {/* Header */}
            <div
              className={`px-4 py-3 text-white flex items-center justify-between shrink-0 ${
                isDark
                  ? 'bg-gradient-to-r from-slate-900 via-[#1E3A5F] to-sky-950'
                  : 'bg-gradient-to-r from-[#1E3A5F] via-slate-800 to-sky-900'
              }`}
            >
              <div className="flex items-center gap-2.5 min-w-0 flex-1">
                <div className="w-10 h-10 flex items-center justify-center shrink-0">
                  <FlameCharacter
                    state={characterState}
                    archetype={activeCharDef.baseShape}
                    size={40}
                    accentColor={effectiveCompanionColor}
                    isDark={isDark}
                    lite={lowSpecMode}
                    language={activeLang}
                    testId="companion-panel-avatar"
                  />
                </div>
                <div className="min-w-0 flex-1">
                  <div className="flex items-center gap-1.5 min-w-0">
                    <h3 className="text-sm font-bold truncate flex items-center gap-1">
                      <span>{assistantName}</span>
                      <Sparkles className="w-3.5 h-3.5 text-amber-300 shrink-0" />
                    </h3>
                    <span className="text-[10px] font-semibold px-1.5 py-0.5 rounded-md bg-white/15 text-sky-100 whitespace-nowrap shrink-0">
                      {wayLabel} · {moodLabel}
                    </span>
                  </div>
                  <p className="text-[10px] text-sky-200/90 font-mono-num truncate">
                    {prefs.userNickname
                      ? isEn
                        ? `With ${prefs.userNickname} · v${currentVersion}`
                        : `مع ${prefs.userNickname} · إصدار v${currentVersion}`
                      : `${getTranslation('assistantHeaderBadge', activeLang)}${currentVersion}`}
                  </p>
                </div>
              </div>

              <div className="flex items-center gap-1 shrink-0">
                <button
                  type="button"
                  onClick={() => setIsOpen(false)}
                  aria-label="Close"
                  className="p-1.5 rounded-xl text-white/80 hover:text-white hover:bg-white/10 transition-colors cursor-pointer"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
            </div>

            {/* Panel Mode Tabs */}
            <div className="grid grid-cols-2 gap-1 px-3 py-2 bg-slate-100/80 dark:bg-slate-900/90 border-b border-slate-200/70 dark:border-slate-800 shrink-0">
              {(
                [
                  { id: 'chat', label: isEn ? 'Chat' : 'المحادثة', Icon: MessageSquare },
                  { id: 'play', label: isEn ? 'Games & Fun' : 'الألعاب', Icon: Gamepad2 },
                ] as const
              ).map(({ id, label, Icon }) => {
                const isTabActive = panelTab === id;
                return (
                  <button
                    key={id}
                    type="button"
                    data-testid={`assistant-tab-${id}`}
                    onClick={() => setPanelTab(id)}
                    className={`flex items-center justify-center gap-1.5 rounded-xl py-1.5 px-2 text-[11px] font-bold transition-all cursor-pointer whitespace-nowrap ${
                      isTabActive
                        ? 'text-white shadow-xs'
                        : 'text-slate-600 dark:text-slate-300 hover:bg-white/60 dark:hover:bg-slate-800/70'
                    }`}
                    style={isTabActive ? { backgroundColor: effectiveCompanionColor } : undefined}
                  >
                    <Icon className="w-3.5 h-3.5 shrink-0" />
                    <span>{label}</span>
                  </button>
                );
              })}
            </div>

            {/* Tab 1: Chat & Quick Actions */}
            {panelTab === 'chat' && (
              <>
                {prefs.interactionWay === 'friendly_fun' && (
                  <div className="px-3 py-2 bg-white/70 dark:bg-slate-900/70 border-b border-slate-200/60 dark:border-slate-800 flex items-center justify-between gap-2 shrink-0">
                    <div className="flex items-center gap-1.5">
                      <button
                        type="button"
                        onClick={handlePetCompanion}
                        className="inline-flex items-center gap-1 rounded-xl glass-subtle px-2.5 py-1 text-[11px] font-bold text-rose-600 dark:text-rose-300 hover:opacity-90 cursor-pointer"
                      >
                        <Heart className="w-3.5 h-3.5" />
                        <span>{isEn ? 'Pet' : 'امسح عليه'}</span>
                      </button>
                      <button
                        type="button"
                        onClick={handleHighFiveCompanion}
                        className="inline-flex items-center gap-1 rounded-xl glass-subtle px-2.5 py-1 text-[11px] font-bold text-sky-600 dark:text-sky-300 hover:opacity-90 cursor-pointer"
                      >
                        <Hand className="w-3.5 h-3.5" />
                        <span>{isEn ? 'High-Five!' : 'كفّك!'}</span>
                      </button>
                    </div>
                    <button
                      type="button"
                      onClick={() => setPanelTab('play')}
                      className="text-[11px] font-bold text-amber-600 dark:text-amber-400 hover:underline cursor-pointer"
                    >
                      {isEn ? 'Mini-Games →' : 'جولة سريعة ←'}
                    </button>
                  </div>
                )}

                <div className="flex-1 overflow-y-auto p-4 space-y-3.5 bg-slate-50/50 dark:bg-slate-950/40">
                  {messages.map((msg) => (
                    <div
                      key={msg.id}
                      className={`flex gap-2.5 ${
                        msg.sender === 'user' ? 'flex-row-reverse' : 'flex-row'
                      }`}
                    >
                      <div
                        className={`w-7 h-7 rounded-full flex items-center justify-center shrink-0 text-xs ${
                          msg.sender === 'user'
                            ? 'bg-[#1E3A5F] text-white'
                            : 'accent-btn text-white shadow-sm'
                        }`}
                      >
                        {msg.sender === 'user' ? (
                          <User className="w-3.5 h-3.5" />
                        ) : (
                          <Bot className="w-3.5 h-3.5" />
                        )}
                      </div>

                      <div
                        className={`max-w-[85%] rounded-2xl px-3.5 py-2.5 text-xs leading-relaxed ${
                          msg.sender === 'user'
                            ? 'bg-[#1E3A5F] text-white rounded-tl-sm'
                            : 'bg-white dark:bg-slate-800 text-slate-800 dark:text-slate-100 border border-slate-200/70 dark:border-slate-700/70 rounded-tr-sm shadow-xs'
                        }`}
                      >
                        <p className="whitespace-pre-line">{msg.text}</p>

                        {msg.workflowDiagram && msg.workflowDiagram.length > 0 && (
                          <div className="mt-3 pt-2.5 border-t border-slate-200 dark:border-slate-700 space-y-2">
                            <div className="flex items-center gap-1.5 text-sky-600 dark:text-sky-400 font-bold text-[11px] mb-1">
                              <Layers className="w-4 h-4" />
                              <span>{getTranslation('workflowTitle', activeLang)}</span>
                            </div>
                            {msg.workflowDiagram.map((step: WorkflowStep) => (
                              <div
                                key={step.number}
                                className="p-2 rounded-xl bg-sky-50/70 dark:bg-slate-900/80 border border-sky-200/70 dark:border-slate-700 flex items-start gap-2"
                              >
                                <span className="w-5 h-5 rounded-full accent-btn text-white font-bold text-[10px] flex items-center justify-center shrink-0 mt-0.5">
                                  {step.number}
                                </span>
                                <div className="min-w-0 flex-1">
                                  <div className="flex items-center justify-between gap-1">
                                    <h4 className="font-bold text-[11px] text-slate-800 dark:text-slate-200">
                                      {step.title}
                                    </h4>
                                    {step.badge && (
                                      <span className="text-[9px] font-semibold text-sky-700 dark:text-sky-300">
                                        {step.badge}
                                      </span>
                                    )}
                                  </div>
                                  <p className="text-[10px] text-slate-600 dark:text-slate-400 mt-0.5 leading-snug">
                                    {step.description}
                                  </p>
                                </div>
                              </div>
                            ))}
                          </div>
                        )}

                        {msg.serviceAction && (
                          <div className="mt-3 pt-2.5 border-t border-slate-200 dark:border-slate-700 space-y-2">
                            <div className="grid grid-cols-2 gap-2">
                              <button
                                type="button"
                                onClick={() => handleExecuteAction(msg.serviceAction!)}
                                className="flex items-center justify-center gap-1.5 py-2 px-3 rounded-xl bg-gradient-to-r from-emerald-600 to-teal-600 text-white font-bold text-[11px] hover:shadow-md hover:from-emerald-500 hover:to-teal-500 transition-all shadow-xs cursor-pointer"
                              >
                                <Zap className="w-3.5 h-3.5 text-emerald-200" />
                                <span>{msg.serviceAction.doItLabel}</span>
                              </button>

                              <button
                                type="button"
                                onClick={() => handleGuideToAction(msg.serviceAction!)}
                                className="flex items-center justify-center gap-1.5 py-2 px-3 rounded-xl accent-btn text-white font-bold text-[11px] hover:shadow-md transition-all shadow-xs cursor-pointer"
                              >
                                <Navigation className="w-3.5 h-3.5 text-sky-100" />
                                <span>{msg.serviceAction.showMeLabel}</span>
                              </button>
                            </div>
                          </div>
                        )}

                        {msg.reportCards && msg.reportCards.length > 0 && (
                          <div className="mt-2.5 pt-2 border-t border-slate-200 dark:border-slate-700 space-y-2">
                            {msg.reportCards.map((rep) => (
                              <div
                                key={rep.id}
                                onClick={() => onOpenReportDetails?.(rep)}
                                className="p-2 rounded-lg bg-slate-50 dark:bg-slate-900/80 border border-slate-200 dark:border-slate-700 hover:border-sky-500 transition-colors cursor-pointer flex items-center justify-between gap-2"
                              >
                                <div className="flex items-center gap-2 min-w-0">
                                  <FileText className="w-4 h-4 text-sky-500 shrink-0" />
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
                          <div className="mt-2.5 pt-2 border-t border-slate-200/60 dark:border-slate-700/60 flex flex-wrap gap-1.5">
                            {msg.suggestionChips.map((chip, idx) => (
                              <button
                                key={idx}
                                type="button"
                                onClick={() => handleSendMessage(chip)}
                                className="inline-flex items-center gap-1 rounded-xl border border-sky-200 dark:border-sky-800/60 bg-sky-50/80 dark:bg-sky-950/35 px-2.5 py-1 text-[10px] font-semibold text-sky-900 dark:text-sky-200 hover:bg-sky-100 dark:hover:bg-sky-900/50 transition-colors cursor-pointer"
                              >
                                <HelpCircle className="w-3 h-3 text-sky-500" />
                                <span>{chip}</span>
                              </button>
                            ))}
                          </div>
                        )}

                        <span className="block text-[9px] text-slate-400 dark:text-slate-500 text-right mt-1 font-mono-num">
                          {msg.timestamp}
                        </span>
                      </div>
                    </div>
                  ))}

                  {isTyping && (
                    <div className="flex gap-2.5 items-center">
                      <div className="w-7 h-7 rounded-full accent-btn text-white flex items-center justify-center">
                        <Bot className="w-3.5 h-3.5" />
                      </div>
                      <div className="bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 px-3 py-2 rounded-xl text-xs text-slate-500 flex items-center gap-1.5">
                        <span className="w-1.5 h-1.5 rounded-full bg-sky-500 animate-bounce" />
                        <span className="w-1.5 h-1.5 rounded-full bg-sky-500 animate-bounce [animation-delay:0.2s]" />
                        <span className="w-1.5 h-1.5 rounded-full bg-sky-500 animate-bounce [animation-delay:0.4s]" />
                        <span className="mr-1">
                          {assistantName} {getTranslation('assistantThinking', activeLang)}
                        </span>
                      </div>
                    </div>
                  )}
                  <div ref={messagesEndRef} />
                </div>

                {/* Chat Input Footer */}
                <div className="p-3 bg-white dark:bg-slate-900 border-t border-slate-200 dark:border-slate-800 shrink-0 pb-[max(0.75rem,env(safe-area-inset-bottom))]">
                  <form
                    onSubmit={(e) => {
                      e.preventDefault();
                      handleSendMessage(inputQuery);
                    }}
                    className="flex items-center gap-2"
                  >
                    <input
                      type="text"
                      value={inputQuery}
                      onChange={(e) => setInputQuery(e.target.value)}
                      placeholder={getTranslation('assistantInputPlaceholder', activeLang)}
                      className="flex-1 rounded-xl border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 px-3.5 py-2 text-xs text-slate-800 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-sky-500"
                    />
                    <button
                      type="submit"
                      disabled={!inputQuery.trim()}
                      aria-label={getTranslation('assistantSendAria', activeLang)}
                      className="inline-flex items-center justify-center w-9 h-9 rounded-xl accent-btn text-white disabled:opacity-40 transition-colors shrink-0 shadow-sm cursor-pointer"
                    >
                      <Send className={`w-4 h-4 ${!isRtl ? 'rotate-180' : ''}`} />
                    </button>
                  </form>
                </div>
              </>
            )}

            {/* Tab 2: Mini-Games & Daily Quests */}
            {panelTab === 'play' && (
              <CompanionMiniGames
                language={activeLang}
                companionName={assistantName}
                userNickname={prefs.userNickname}
                accentColor={effectiveCompanionColor}
                dailyTasksDone={prefs.dailyTasksDone}
                onPet={handlePetCompanion}
                onHighFive={handleHighFiveCompanion}
                onGameRoundComplete={handleGameRoundComplete}
                onMood={handleCompanionMood}
              />
            )}
          </motion.div>
        )}
      </AnimatePresence>
    </MotionConfig>
  );

  // Portal to <body>: no parent overflow / clip / transform can ever hide or offset the companion.
  return createPortal(companionTree, portalTarget);
};
