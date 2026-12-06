import React, { useState, useRef, useEffect, useCallback, useMemo } from 'react';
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
  Sliders,
  RotateCcw,
  Zap,
  Navigation,
  Layers,
  MessageSquare,
  Gamepad2,
  Plus,
  Trash2,
  Heart,
  Hand,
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
  getDefaultFlamePosition,
  computeAssistantPanelPosition,
  computeGuideNearRectPosition,
  computeSmartFlamePosition,
  computeAutonomousWanderPosition,
  getCompanionLivingBubble,
  getPetReactionSpeech,
  getHighFiveReactionSpeech,
} from '../utils/inAppAssistantLogic';
import { FlameCharacter, FlameCharacterState } from './FlameCharacter';
import { CompanionMiniGames } from './CompanionMiniGames';
import {
  BUILT_IN_CHARACTERS,
  BuiltInCharacterId,
  COMPANION_PRESET_COLORS,
  CompanionColorMode,
  CompanionPreferences,
  InteractionWay,
  addCustomCharacter,
  loadCompanionPreferences,
  markDailyCompanionTaskDone,
  playCompanionChime,
  removeCustomCharacter,
  resetCompanionPreferences,
  resolveActiveCharacterDefinition,
  resolveActiveCompanionName,
  resolveEffectiveCompanionColor,
  saveCompanionPreferences,
} from '../utils/companionConfig';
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
  onOpenReportDetails?: (report: ReportRecord) => void;
  onTriggerAction?: (actionKey: string) => void;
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

function loadSavedFlamePosition(isRtl: boolean): FlamePosition {
  const vw = typeof window !== 'undefined' ? window.innerWidth : 1280;
  const vh = typeof window !== 'undefined' ? window.innerHeight : 800;
  try {
    if (typeof localStorage !== 'undefined') {
      const raw = localStorage.getItem(FLAME_POSITION_STORAGE_KEY);
      if (raw) {
        const parsed = JSON.parse(raw);
        if (typeof parsed?.x === 'number' && typeof parsed?.y === 'number') {
          return clampFlamePosition(parsed.x, parsed.y, vw, vh, FLAME_SIZE);
        }
      }
    }
  } catch {
    // ignore
  }
  return getDefaultFlamePosition(vw, vh, isRtl, FLAME_SIZE);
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

type AssistantTabId = 'chat' | 'play' | 'customize';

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
  onOpenReportDetails,
  onTriggerAction,
}) => {
  const { language: hookLanguage, isRtl } = useLanguage();
  const activeLang: SupportedLanguage = propLanguage || hookLanguage || 'ar';
  const isEn = activeLang === 'en';

  const [isOpen, setIsOpen] = useState(false);
  const [panelTab, setPanelTab] = useState<AssistantTabId>('chat');
  const [prefs, setPrefs] = useState<CompanionPreferences>(() => loadCompanionPreferences());

  const activeCharDef = useMemo(() => resolveActiveCharacterDefinition(prefs), [prefs]);
  const assistantName = useMemo(
    () => resolveActiveCompanionName(prefs, activeLang),
    [prefs, activeLang]
  );
  const effectiveCompanionColor = useMemo(
    () => resolveEffectiveCompanionColor(prefs, accentColor),
    [prefs, accentColor]
  );

  // Custom Character builder state
  const [showCustomForm, setShowCustomForm] = useState(false);
  const [customNameInput, setCustomNameInput] = useState('');
  const [customShapeInput, setCustomShapeInput] = useState<BuiltInCharacterId>('wameed');
  const [customColorInput, setCustomColorInput] = useState('#0ea5e9');

  // Viewport + free position + drag
  const [viewport, setViewport] = useState(() => ({
    w: typeof window !== 'undefined' ? window.innerWidth : 1280,
    h: typeof window !== 'undefined' ? window.innerHeight : 800,
  }));
  const [flamePos, setFlamePos] = useState<FlamePosition>(() => loadSavedFlamePosition(isRtl));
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

  const updatePrefs = useCallback(
    (updater: CompanionPreferences | ((prev: CompanionPreferences) => CompanionPreferences)) => {
      setPrefs((prev) => {
        const next = typeof updater === 'function' ? updater(prev) : updater;
        return saveCompanionPreferences(next);
      });
    },
    []
  );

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

  // Re-clamp inside viewport on resize and orientation changes
  useEffect(() => {
    const handleViewportUpdate = () => {
      const vw = window.innerWidth;
      const vh = window.innerHeight;
      setViewport({ w: vw, h: vh });
      setFlamePos((prev) => clampFlamePosition(prev.x, prev.y, vw, vh, FLAME_SIZE));
    };
    window.addEventListener('resize', handleViewportUpdate);
    window.addEventListener('orientationchange', handleViewportUpdate);
    return () => {
      window.removeEventListener('resize', handleViewportUpdate);
      window.removeEventListener('orientationchange', handleViewportUpdate);
    };
  }, []);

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
        const nextMood: 'idle' | 'playing' | 'bored' =
          tick % 5 === 0 ? 'bored' : tick % 3 === 0 ? 'playing' : 'idle';
        setCharacterState(nextMood);
        setFlamePos((prev) => {
          const next = computeAutonomousWanderPosition({
            currentPos: prev,
            viewportWidth: window.innerWidth,
            viewportHeight: window.innerHeight,
            flameSize: FLAME_SIZE,
            mood: nextMood,
            seed: tick,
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

    const moodForBubble: 'idle' | 'playing' | 'bored' | 'sleeping' =
      characterState === 'playing' || characterState === 'bored' || characterState === 'sleeping'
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
        FLAME_SIZE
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
          FLAME_SIZE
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

  const handleResetDefaults = useCallback(() => {
    const clean = resetCompanionPreferences();
    setPrefs(clean);
    const defaultPos = getDefaultFlamePosition(
      window.innerWidth,
      window.innerHeight,
      isRtl,
      FLAME_SIZE
    );
    setFlamePos(defaultPos);
    saveFlamePosition(defaultPos);
    setCharacterState('idle');
    setShowCustomForm(false);
    setCustomNameInput('');
    playCompanionChime('switch', clean.soundEnabled);
  }, [isRtl]);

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
              FLAME_SIZE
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
      }),
    [flamePos, viewport, isInputFocused, hasOpenModal, isOpen, activeInputRect, isRtl]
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
      : isEn
      ? 'Calm'
      : 'هادئ';

  return (
    <MotionConfig reducedMotion="user">
      {/* Freely Draggable Companion Mascot (Zero Enclosing Circle, Smart Avoidance) */}
      <div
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
          bubbleAlign={bubbleAlign}
        />
      </div>

      {/* Interactive Companion Panel */}
      <AnimatePresence>
        {isOpen && (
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
                    language={activeLang}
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
                  onClick={() =>
                    updatePrefs((prev) => ({ ...prev, soundEnabled: !prev.soundEnabled }))
                  }
                  aria-label={isEn ? 'Toggle gentle companion sounds' : 'تبديل أصوات الرفيق اللطيفة'}
                  title={isEn ? 'Gentle Sounds' : 'الأصوات اللطيفة'}
                  className="p-1.5 rounded-xl text-white/80 hover:text-white hover:bg-white/10 transition-colors cursor-pointer"
                >
                  {prefs.soundEnabled ? (
                    <Volume2 className="w-4 h-4 text-emerald-300" />
                  ) : (
                    <VolumeX className="w-4 h-4" />
                  )}
                </button>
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
            <div className="grid grid-cols-3 gap-1 px-3 py-2 bg-slate-100/80 dark:bg-slate-900/90 border-b border-slate-200/70 dark:border-slate-800 shrink-0">
              {(
                [
                  { id: 'chat', label: isEn ? 'Chat' : 'المحادثة', Icon: MessageSquare },
                  { id: 'play', label: isEn ? 'Games & Fun' : 'الألعاب', Icon: Gamepad2 },
                  { id: 'customize', label: isEn ? 'Characters' : 'الشخصيات', Icon: Sliders },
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
              />
            )}

            {/* Tab 3: Companion World (Characters, Ways, Colors, Moods, Names, Reset) */}
            {panelTab === 'customize' && (
              <div className="flex-1 overflow-y-auto p-3.5 space-y-3.5 bg-slate-50/55 dark:bg-slate-950/45 text-xs">
                {/* Character Gallery */}
                <div className="rounded-2xl glass-surface p-3 space-y-2.5">
                  <div className="flex items-center justify-between gap-2">
                    <h4 className="font-bold text-slate-800 dark:text-slate-100">
                      {isEn ? 'Companion Characters' : 'عالم الشخصيات'}
                    </h4>
                    <button
                      type="button"
                      data-testid="toggle-custom-character-form-btn"
                      onClick={() => setShowCustomForm((s) => !s)}
                      className="inline-flex items-center gap-1 rounded-xl glass-subtle px-2.5 py-1 text-[11px] font-bold text-sky-600 dark:text-sky-300 cursor-pointer"
                    >
                      <Plus className="w-3.5 h-3.5" />
                      <span>{isEn ? 'Create Custom' : 'شخصية مخصصة'}</span>
                    </button>
                  </div>

                  {showCustomForm && (
                    <div className="rounded-xl bg-slate-100/80 dark:bg-slate-900/80 border border-slate-200 dark:border-slate-700 p-2.5 space-y-2">
                      <input
                        type="text"
                        value={customNameInput}
                        onChange={(e) => setCustomNameInput(e.target.value)}
                        maxLength={24}
                        data-testid="custom-character-name-input"
                        placeholder={isEn ? 'Custom character name...' : 'اسم شخصيتك المخصصة...'}
                        className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-2.5 py-1.5 text-xs text-slate-900 dark:text-slate-100"
                      />
                      <div className="flex items-center gap-2">
                        <select
                          value={customShapeInput}
                          onChange={(e) => setCustomShapeInput(e.target.value as BuiltInCharacterId)}
                          className="flex-1 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-2 py-1.5 text-xs text-slate-900 dark:text-slate-100"
                        >
                          {BUILT_IN_CHARACTERS.map((c) => (
                            <option key={c.id} value={c.baseShape}>
                              {isEn ? c.nameEn : c.nameAr}
                            </option>
                          ))}
                        </select>
                        <input
                          type="color"
                          value={customColorInput}
                          onChange={(e) => setCustomColorInput(e.target.value)}
                          aria-label={isEn ? 'Character color' : 'لون الشخصية'}
                          className="w-9 h-8 rounded border border-slate-300 dark:border-slate-700 cursor-pointer bg-transparent"
                        />
                        <button
                          type="button"
                          data-testid="save-custom-character-btn"
                          onClick={() => {
                            if (!customNameInput.trim()) return;
                            const next = addCustomCharacter(prefs, {
                              name: customNameInput,
                              baseShape: customShapeInput,
                              color: customColorInput,
                            });
                            setPrefs(next);
                            setCustomNameInput('');
                            setShowCustomForm(false);
                            playCompanionChime('switch', prefs.soundEnabled);
                          }}
                          className="rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white font-bold px-3 py-1.5 text-[11px] cursor-pointer"
                        >
                          {isEn ? 'Add' : 'حفظ'}
                        </button>
                      </div>
                    </div>
                  )}

                  <div className="grid grid-cols-2 gap-2">
                    {BUILT_IN_CHARACTERS.map((char) => {
                      const active = prefs.selectedCharacterId === char.id;
                      return (
                        <button
                          key={char.id}
                          type="button"
                          data-testid={`select-character-${char.id}`}
                          onClick={() => {
                            updatePrefs((prev) => ({
                              ...prev,
                              selectedCharacterId: char.id,
                            }));
                            playCompanionChime('switch', prefs.soundEnabled);
                          }}
                          className={`rounded-xl p-2 border text-start transition-all cursor-pointer flex items-center gap-2 ${
                            active
                              ? 'border-sky-500 bg-sky-50/70 dark:bg-sky-950/40 shadow-xs'
                              : 'glass-subtle border-slate-200/70 dark:border-white/10 hover:opacity-90'
                          }`}
                        >
                          <FlameCharacter
                            state="idle"
                            archetype={char.baseShape}
                            size={34}
                            accentColor={
                              prefs.colorMode === 'theme' ? char.defaultColor : effectiveCompanionColor
                            }
                            isDark={isDark}
                            reducedMotion={prefersReducedMotion}
                            language={activeLang}
                          />
                          <div className="min-w-0 flex-1">
                            <p className="font-bold text-slate-900 dark:text-slate-100 truncate">
                              {isEn ? char.nameEn : char.nameAr}
                            </p>
                            <p className="text-[10px] text-slate-500 dark:text-slate-400 line-clamp-2 leading-tight">
                              {isEn ? char.taglineEn : char.taglineAr}
                            </p>
                          </div>
                        </button>
                      );
                    })}

                    {prefs.customCharacters.map((customChar) => {
                      const active = prefs.selectedCharacterId === customChar.id;
                      return (
                        <div
                          key={customChar.id}
                          className={`rounded-xl p-2 border flex items-center gap-1.5 ${
                            active
                              ? 'border-sky-500 bg-sky-50/70 dark:bg-sky-950/40'
                              : 'glass-subtle border-slate-200/70 dark:border-white/10'
                          }`}
                        >
                          <button
                            type="button"
                            onClick={() => {
                              updatePrefs((prev) => ({
                                ...prev,
                                selectedCharacterId: customChar.id,
                              }));
                              playCompanionChime('switch', prefs.soundEnabled);
                            }}
                            className="flex items-center gap-2 min-w-0 flex-1 text-start cursor-pointer"
                          >
                            <FlameCharacter
                              state="idle"
                              archetype={customChar.baseShape}
                              size={32}
                              accentColor={customChar.color}
                              isDark={isDark}
                              reducedMotion={prefersReducedMotion}
                              language={activeLang}
                            />
                            <span className="font-bold text-slate-900 dark:text-slate-100 truncate">
                              {isEn ? customChar.nameEn : customChar.nameAr}
                            </span>
                          </button>
                          <button
                            type="button"
                            onClick={() => setPrefs((prev) => removeCustomCharacter(prev, customChar.id))}
                            aria-label={isEn ? 'Remove custom character' : 'حذف الشخصية'}
                            className="p-1 rounded-lg text-rose-500 hover:bg-rose-500/10 cursor-pointer shrink-0"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      );
                    })}
                  </div>
                </div>

                {/* Names & Identity */}
                <div className="rounded-2xl glass-surface p-3 space-y-2.5">
                  <h4 className="font-bold text-slate-800 dark:text-slate-100">
                    {isEn ? 'Names & Personal Greeting' : 'الأسماء والنداء الشخصي'}
                  </h4>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                    <div>
                      <label className="block text-[10px] font-semibold text-slate-500 dark:text-slate-400 mb-1">
                        {isEn ? 'Character Name' : 'اسم الشخصية'}
                      </label>
                      <input
                        type="text"
                        value={prefs.companionName}
                        onChange={(e) =>
                          updatePrefs((prev) => ({ ...prev, companionName: e.target.value.slice(0, 26) }))
                        }
                        maxLength={26}
                        data-testid="companion-name-custom-input"
                        placeholder={isEn ? activeCharDef.nameEn : activeCharDef.nameAr}
                        className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-2.5 py-1.5 text-xs text-slate-900 dark:text-slate-100"
                      />
                    </div>
                    <div>
                      <label className="block text-[10px] font-semibold text-slate-500 dark:text-slate-400 mb-1">
                        {isEn ? 'Your Name to Companion' : 'اسمك عنده (اختياري)'}
                      </label>
                      <input
                        type="text"
                        value={prefs.userNickname}
                        onChange={(e) =>
                          updatePrefs((prev) => ({ ...prev, userNickname: e.target.value.slice(0, 24) }))
                        }
                        maxLength={24}
                        data-testid="companion-user-nickname-input"
                        placeholder={isEn ? 'Leave empty to omit' : 'اتركه فارغاً لعدم ذكر اسم'}
                        className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-2.5 py-1.5 text-xs text-slate-900 dark:text-slate-100"
                      />
                    </div>
                  </div>
                </div>

                {/* Interaction Ways */}
                <div className="rounded-2xl glass-surface p-3 space-y-2">
                  <h4 className="font-bold text-slate-800 dark:text-slate-100">
                    {isEn ? 'Interaction Ways' : 'الطُرُق (أسلوب التفاعل)'}
                  </h4>
                  <div className="space-y-1.5">
                    {(
                      [
                        {
                          id: 'friendly_fun' as InteractionWay,
                          titleAr: 'ودود ومرح',
                          descAr: 'كلام متنوع، ألعاب خفيفة، طبطبة وكفّك وردود لطيفة لحالة الاتصال',
                          titleEn: 'Friendly & Playful',
                          descEn: 'Playful chat, mini-games, pet/high-five, and connection reactions',
                        },
                        {
                          id: 'practical_ops' as InteractionWay,
                          titleAr: 'عملي / ميدان وتقارير',
                          descAr: 'إجابات مختصرة مباشرة وتنفيذ سريع بدون إطالة',
                          titleEn: 'Practical & Ops',
                          descEn: 'Direct report & workflow assistance with zero idle chatter',
                        },
                        {
                          id: 'quiet_edge' as InteractionWay,
                          titleAr: 'هادئ على الحافة',
                          descAr: 'حضور ساكن بحركة خفيفة جداً دون إزعاج أو فقاعات متكررة',
                          titleEn: 'Quiet Edge',
                          descEn: 'Minimal tranquil edge companion with smart input avoidance',
                        },
                      ] as const
                    ).map((way) => {
                      const active = prefs.interactionWay === way.id;
                      return (
                        <button
                          key={way.id}
                          type="button"
                          data-testid={`interaction-way-${way.id}`}
                          onClick={() =>
                            updatePrefs((prev) => ({
                              ...prev,
                              interactionWay: way.id,
                              autonomousMove: way.id === 'quiet_edge' ? false : prev.autonomousMove,
                            }))
                          }
                          className={`w-full rounded-xl p-2 border text-start transition-colors cursor-pointer ${
                            active
                              ? 'border-sky-500 bg-sky-50/70 dark:bg-sky-950/40'
                              : 'glass-subtle border-slate-200/70 dark:border-white/10 hover:opacity-90'
                          }`}
                        >
                          <p className="font-bold text-slate-900 dark:text-slate-100">
                            {isEn ? way.titleEn : way.titleAr}
                          </p>
                          <p className="text-[10px] text-slate-500 dark:text-slate-400 leading-snug">
                            {isEn ? way.descEn : way.descAr}
                          </p>
                        </button>
                      );
                    })}
                  </div>
                </div>

                {/* Color Modes */}
                <div className="rounded-2xl glass-surface p-3 space-y-2">
                  <h4 className="font-bold text-slate-800 dark:text-slate-100">
                    {isEn ? 'Color Style' : 'لون الشخصية'}
                  </h4>
                  <div className="grid grid-cols-3 gap-1.5">
                    {(
                      [
                        { id: 'theme' as CompanionColorMode, ar: 'يتبع الثيم', en: 'Follow Theme' },
                        { id: 'preset' as CompanionColorMode, ar: 'لون ثابت', en: 'Preset Color' },
                        { id: 'custom' as CompanionColorMode, ar: 'مخصص', en: 'Custom Hex' },
                      ] as const
                    ).map((m) => (
                      <button
                        key={m.id}
                        type="button"
                        data-testid={`color-mode-${m.id}`}
                        onClick={() => updatePrefs((prev) => ({ ...prev, colorMode: m.id }))}
                        className={`py-1.5 px-2 rounded-xl text-[10px] font-bold cursor-pointer ${
                          prefs.colorMode === m.id
                            ? 'text-white'
                            : 'glass-subtle text-slate-700 dark:text-slate-300'
                        }`}
                        style={
                          prefs.colorMode === m.id
                            ? { backgroundColor: effectiveCompanionColor }
                            : undefined
                        }
                      >
                        {isEn ? m.en : m.ar}
                      </button>
                    ))}
                  </div>

                  {prefs.colorMode === 'preset' && (
                    <div className="flex flex-wrap gap-2 pt-1">
                      {COMPANION_PRESET_COLORS.map((c) => (
                        <button
                          key={c.id}
                          type="button"
                          onClick={() => updatePrefs((prev) => ({ ...prev, presetColor: c.hex }))}
                          title={isEn ? c.labelEn : c.labelAr}
                          aria-label={isEn ? c.labelEn : c.labelAr}
                          style={{ backgroundColor: c.hex }}
                          className={`w-7 h-7 rounded-full border-2 cursor-pointer transition-transform ${
                            prefs.presetColor.toLowerCase() === c.hex
                              ? 'border-white dark:border-slate-900 scale-110 ring-2 ring-sky-500'
                              : 'border-transparent'
                          }`}
                        />
                      ))}
                    </div>
                  )}

                  {prefs.colorMode === 'custom' && (
                    <div className="flex items-center gap-2 pt-1">
                      <input
                        type="color"
                        value={prefs.customColor}
                        onChange={(e) =>
                          updatePrefs((prev) => ({ ...prev, customColor: e.target.value }))
                        }
                        aria-label={isEn ? 'Pick custom hex color' : 'اختر لوناً مخصصاً'}
                        className="w-10 h-8 rounded cursor-pointer border border-slate-300 dark:border-slate-700 bg-transparent"
                      />
                      <input
                        type="text"
                        value={prefs.customColor}
                        onChange={(e) =>
                          updatePrefs((prev) => ({ ...prev, customColor: e.target.value }))
                        }
                        maxLength={7}
                        className="flex-1 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-2.5 py-1.5 font-mono text-xs text-slate-900 dark:text-slate-100"
                      />
                    </div>
                  )}
                </div>

                {/* Behavior & Mood Preview & Reset */}
                <div className="rounded-2xl glass-surface p-3 space-y-2.5">
                  <div className="flex flex-wrap gap-1.5">
                    {(
                      [
                        { id: 'idle' as FlameCharacterState, ar: 'هادئ', en: 'Calm' },
                        { id: 'playing' as FlameCharacterState, ar: 'يلعب', en: 'Playing' },
                        { id: 'bored' as FlameCharacterState, ar: 'ملل', en: 'Bored' },
                        { id: 'sleeping' as FlameCharacterState, ar: 'نائم', en: 'Sleeping' },
                      ] as const
                    ).map((m) => (
                      <button
                        key={m.id}
                        type="button"
                        onClick={() => {
                          lastActivityRef.current = Date.now();
                          setCharacterState(m.id);
                        }}
                        className={`px-2.5 py-1 rounded-xl text-[10px] font-bold cursor-pointer ${
                          characterState === m.id
                            ? 'text-white'
                            : 'glass-subtle text-slate-700 dark:text-slate-300'
                        }`}
                        style={
                          characterState === m.id
                            ? { backgroundColor: effectiveCompanionColor }
                            : undefined
                        }
                      >
                        {isEn ? m.en : m.ar}
                      </button>
                    ))}
                  </div>

                  <div className="grid grid-cols-2 gap-2 pt-1">
                    {(
                      [
                        {
                          key: 'speaks' as const,
                          labelAr: 'يتكلم',
                          labelEn: 'Speaks',
                          val: prefs.speaks,
                        },
                        {
                          key: 'autonomousMove' as const,
                          labelAr: 'يتحرك وحده',
                          labelEn: 'Auto-Move',
                          val: prefs.autonomousMove,
                        },
                        {
                          key: 'soundEnabled' as const,
                          labelAr: 'أصوات لطيفة',
                          labelEn: 'Gentle Sound',
                          val: prefs.soundEnabled,
                        },
                        {
                          key: 'showNameTag' as const,
                          labelAr: 'اسم أسفل الرفيق',
                          labelEn: 'Show Name Tag',
                          val: prefs.showNameTag,
                        },
                      ] as const
                    ).map((toggle) => (
                      <button
                        key={toggle.key}
                        type="button"
                        data-testid={`toggle-${toggle.key}`}
                        onClick={() =>
                          updatePrefs((prev) => ({
                            ...prev,
                            [toggle.key]: !prev[toggle.key],
                          }))
                        }
                        className={`rounded-xl px-2.5 py-2 border text-[11px] font-bold flex items-center justify-between cursor-pointer ${
                          toggle.val
                            ? 'border-emerald-500/60 bg-emerald-500/12 text-emerald-700 dark:text-emerald-300'
                            : 'glass-subtle text-slate-600 dark:text-slate-400'
                        }`}
                      >
                        <span className="truncate">{isEn ? toggle.labelEn : toggle.labelAr}</span>
                        <span>{toggle.val ? '✓' : '—'}</span>
                      </button>
                    ))}
                  </div>

                  <button
                    type="button"
                    data-testid="reset-companion-defaults-btn"
                    onClick={handleResetDefaults}
                    className="w-full min-h-[40px] rounded-xl border border-rose-300 dark:border-rose-800/70 bg-rose-50/70 dark:bg-rose-950/35 text-rose-700 dark:text-rose-300 font-bold text-xs flex items-center justify-center gap-1.5 hover:opacity-90 cursor-pointer"
                  >
                    <RotateCcw className="w-3.5 h-3.5" />
                    <span>{isEn ? 'Reset Default Settings' : 'إعادة الإعدادات الافتراضية'}</span>
                  </button>
                </div>
              </div>
            )}
          </motion.div>
        )}
      </AnimatePresence>
    </MotionConfig>
  );
};
