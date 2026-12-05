import React, { useState, useRef, useEffect, useCallback } from 'react';
import { motion, AnimatePresence } from 'motion/react';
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
  Settings2,
  Check,
  RotateCcw,
  Zap,
  Navigation,
  Layers,
} from 'lucide-react';
import { ReportRecord } from '../utils/reportLogic';
import {
  AssistantMessage,
  processAssistantQuery,
  AssistantContext,
  AssistantServiceAction,
  WorkflowStep,
} from '../utils/inAppAssistantLogic';
import { FlameCharacter, FlameCharacterState } from './FlameCharacter';
import { SupportedLanguage, useLanguage, getTranslation } from '../utils/i18n';

interface InAppAssistantProps {
  reports: ReportRecord[];
  isOwner: boolean;
  currentVersion: string;
  accentColor?: string;
  isDark?: boolean;
  language?: SupportedLanguage;
  onOpenReportDetails?: (report: ReportRecord) => void;
  onTriggerAction?: (actionKey: string) => void;
}

export const ASSISTANT_NAME_STORAGE_KEY = 'balaghat_assistant_name_v1';
export const DEFAULT_ASSISTANT_NAME_AR = 'المساعد الذكي للبلاغات';
export const DEFAULT_ASSISTANT_NAME_EN = 'Smart Reports Assistant';

const assistantMemoryMap = new Map<string, string>();

export function getStoredAssistantName(lang: SupportedLanguage = 'ar'): string {
  try {
    if (typeof localStorage !== 'undefined') {
      const raw = localStorage.getItem(ASSISTANT_NAME_STORAGE_KEY);
      if (raw && raw.trim()) return raw.trim().slice(0, 30);
    }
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
  try {
    if (typeof localStorage !== 'undefined') {
      localStorage.setItem(ASSISTANT_NAME_STORAGE_KEY, clean);
    }
  } catch {
    // ignore
  }
  assistantMemoryMap.set(ASSISTANT_NAME_STORAGE_KEY, clean);
}

export const InAppAssistant: React.FC<InAppAssistantProps> = ({
  reports,
  isOwner,
  currentVersion,
  accentColor,
  isDark = true,
  language: propLanguage,
  onOpenReportDetails,
  onTriggerAction,
}) => {
  const { language: hookLanguage, isRtl } = useLanguage();
  const activeLang: SupportedLanguage = propLanguage || hookLanguage || 'ar';

  const [isOpen, setIsOpen] = useState(false);
  const [assistantName, setAssistantName] = useState<string>(() =>
    getStoredAssistantName(activeLang)
  );
  const [isEditingName, setIsEditingName] = useState(false);
  const [tempNameInput, setTempNameInput] = useState(assistantName);

  // Animated Character Mood State
  const [characterState, setCharacterState] = useState<FlameCharacterState>('idle');
  const [characterSpeech, setCharacterSpeech] = useState<string>('');
  const [guidanceNotice, setGuidanceNotice] = useState<string | null>(null);

  const [inputQuery, setInputQuery] = useState('');

  const buildWelcomeMessage = useCallback(
    (name: string, lang: SupportedLanguage): AssistantMessage => {
      const isEnglish = lang === 'en';
      const welcomeText = isEnglish
        ? `Hello! I am ${name}, your intelligent assistant in the Work Order Reports System.
How can I assist you today? You can search reports, ask about any feature, or explore the system workflow.`
        : `أهلاً بك! أنا ${name} المدمج في نظام متابعة البلاغات.
كيف يمكنني خدمتك اليوم؟ يمكنك الاستعلام عن بلاغ، السؤال عن أي ميزة، أو استعراض طريقة عمل النظام.`;

      const welcomeChips = isEnglish
        ? isOwner
          ? [
              'System Workflow Diagram',
              'Two deletion modes',
              'How to ban a user?',
              'Export Excel report',
            ]
          : [
              'System Workflow Diagram',
              'How to add a new report?',
              'Export Excel report',
              'Change theme & appearance',
            ]
        : isOwner
        ? [
            'طريقة عمل النظام',
            'ما هي طريقتا الحذف؟',
            'كيف أحظر مستخدماً؟',
            'كيف أصدّر ملف Excel؟',
          ]
        : [
            'طريقة عمل النظام',
            'كيف أضيف بلاغاً جديداً؟',
            'كيف أصدّر ملف Excel؟',
            'كيف أغير مظهر التطبيق؟',
          ];

      return {
        id: 'msg-welcome',
        sender: 'assistant',
        text: welcomeText,
        timestamp: new Date().toLocaleTimeString(isEnglish ? 'en-US' : 'ar-SA', {
          hour: '2-digit',
          minute: '2-digit',
        }),
        suggestionChips: welcomeChips,
      };
    },
    [isOwner]
  );

  const [messages, setMessages] = useState<AssistantMessage[]>([
    buildWelcomeMessage(assistantName, activeLang),
  ]);
  const [isTyping, setIsTyping] = useState(false);
  const messagesEndRef = useRef<HTMLDivElement>(null);

  // Sync welcome message on language or name change
  useEffect(() => {
    setMessages((prev) => [
      buildWelcomeMessage(assistantName, activeLang),
      ...prev.filter((m) => m.id !== 'msg-welcome'),
    ]);
  }, [activeLang, assistantName, buildWelcomeMessage]);

  const scrollToBottom = () => {
    messagesEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  };

  useEffect(() => {
    if (isOpen) {
      scrollToBottom();
    }
  }, [messages, isOpen]);

  // Set Speech Bubble for Idle Mascot occasionally
  useEffect(() => {
    if (isOpen) {
      setCharacterSpeech('');
      return;
    }
    const timer = setTimeout(() => {
      setCharacterSpeech(getTranslation('speechBubbleGreeting', activeLang));
      setTimeout(() => setCharacterSpeech(''), 3000);
    }, 2500);
    return () => clearTimeout(timer);
  }, [isOpen, activeLang]);

  const handleSaveAssistantName = () => {
    const clean = tempNameInput.trim().slice(0, 30);
    if (!clean) return;
    setAssistantName(clean);
    setStoredAssistantName(clean);
    setIsEditingName(false);
  };

  const handleResetAssistantName = () => {
    const defaultName =
      activeLang === 'en' ? DEFAULT_ASSISTANT_NAME_EN : DEFAULT_ASSISTANT_NAME_AR;
    setAssistantName(defaultName);
    setStoredAssistantName(defaultName);
    setTempNameInput(defaultName);
    setIsEditingName(false);
  };

  // Trigger Action Execution ("أعملهالك الآن" / "Do it for me now")
  const handleExecuteAction = useCallback(
    (action: AssistantServiceAction) => {
      setCharacterState('success');
      if (onTriggerAction) {
        onTriggerAction(action.actionKey);
      }

      const isEnglish = activeLang === 'en';
      const confirmMsg: AssistantMessage = {
        id: `action-confirm-${Date.now()}`,
        sender: 'assistant',
        text: isEnglish
          ? `✨ Done! Successfully executed and opened **${action.actionTitle}** for you.\nIs there anything else I can help with?`
          : `✨ أبشر! تم تنفيذ وتفعيل **${action.actionTitle}** لك فوراً.\nهل تحتاج أي مساعدة أخرى؟`,
        timestamp: new Date().toLocaleTimeString(isEnglish ? 'en-US' : 'ar-SA', {
          hour: '2-digit',
          minute: '2-digit',
        }),
        suggestionChips: isEnglish
          ? ['System Workflow Diagram', 'Search reports table', 'Export reports']
          : ['طريقة عمل النظام', 'البحث في السجل', 'تصدير التقارير'],
      };

      setMessages((prev) => [...prev, confirmMsg]);

      setTimeout(() => {
        setCharacterState('idle');
      }, 2500);
    },
    [onTriggerAction, activeLang]
  );

  // Guide and Spotlight Target ("أوريها لك فين" / "Show me where it is")
  const handleGuideToAction = useCallback(
    (action: AssistantServiceAction) => {
      setCharacterState('guiding');
      const toastPrefix = getTranslation('assistantPointingToast', activeLang);
      setGuidanceNotice(`${toastPrefix} ${action.targetName}`);

      try {
        const el = document.querySelector(action.targetSelector);
        if (el) {
          el.scrollIntoView({ behavior: 'smooth', block: 'center' });
          el.classList.add('assistant-target-highlight');

          setTimeout(() => {
            el.classList.remove('assistant-target-highlight');
          }, 4500);
        }
      } catch {
        // ignore
      }

      setTimeout(() => {
        setCharacterState('idle');
        setGuidanceNotice(null);
      }, 4500);
    },
    [activeLang]
  );

  const handleSendMessage = (queryText: string) => {
    const trimmed = queryText.trim();
    if (!trimmed) return;

    // Check if user clicked suggestion chip like "أعملهالك الآن" or "Do it for me now"
    if (trimmed === 'أعملهالك الآن' || trimmed.toLowerCase() === 'do it for me now') {
      const lastService = [...messages].reverse().find((m) => m.serviceAction)?.serviceAction;
      if (lastService) {
        handleExecuteAction(lastService);
        return;
      }
    } else if (
      trimmed === 'أوريها لك فين' ||
      trimmed.toLowerCase() === 'show me where it is'
    ) {
      const lastService = [...messages].reverse().find((m) => m.serviceAction)?.serviceAction;
      if (lastService) {
        handleGuideToAction(lastService);
        return;
      }
    }

    const isEnglish = activeLang === 'en';
    const userMsg: AssistantMessage = {
      id: `user-${Date.now()}`,
      sender: 'user',
      text: trimmed,
      timestamp: new Date().toLocaleTimeString(isEnglish ? 'en-US' : 'ar-SA', {
        hour: '2-digit',
        minute: '2-digit',
      }),
    };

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
        language: activeLang,
      };
      const result = processAssistantQuery(trimmed, context);

      const assistantMsg: AssistantMessage = {
        id: `assistant-${Date.now()}`,
        sender: 'assistant',
        text: result.text,
        timestamp: new Date().toLocaleTimeString(isEnglish ? 'en-US' : 'ar-SA', {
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
        setTimeout(() => setCharacterState('idle'), 2200);
      } else {
        setCharacterState('idle');
      }
    }, 380);
  };

  // Button positioning respecting RTL/LTR
  const buttonPositionClass = isRtl
    ? 'fixed bottom-5 left-5 z-50'
    : 'fixed bottom-5 right-5 z-50';

  const panelPositionClass = isRtl
    ? 'fixed bottom-22 left-4 right-4 sm:right-auto sm:left-5 z-50 w-full sm:w-[430px] max-w-[calc(100vw-2rem)] h-[580px] max-h-[82vh]'
    : 'fixed bottom-22 right-4 left-4 sm:left-auto sm:right-5 z-50 w-full sm:w-[430px] max-w-[calc(100vw-2rem)] h-[580px] max-h-[82vh]';

  return (
    <>
      {/* Active Guidance Toast Banner */}
      <AnimatePresence>
        {guidanceNotice && (
          <motion.div
            initial={{ opacity: 0, y: 30, scale: 0.95 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: 20, scale: 0.95 }}
            className="fixed top-20 left-1/2 -translate-x-1/2 z-50 px-4 py-2.5 rounded-2xl bg-orange-600 text-white font-bold text-xs shadow-2xl flex items-center gap-2 border-2 border-white/50 backdrop-blur-md pointer-events-none"
          >
            <Navigation className="w-4 h-4 animate-bounce text-amber-200" />
            <span>{guidanceNotice}</span>
          </motion.div>
        )}
      </AnimatePresence>

      {/* Floating Animated Flame Character Companion Button */}
      <div className={buttonPositionClass}>
        <motion.div
          onMouseEnter={() => {
            if (characterState === 'idle') setCharacterState('hover');
          }}
          onMouseLeave={() => {
            if (characterState === 'hover') setCharacterState('idle');
          }}
          className="relative inline-block"
        >
          <motion.button
            whileHover={{ scale: 1.08 }}
            whileTap={{ scale: 0.94 }}
            type="button"
            onClick={() => setIsOpen((prev) => !prev)}
            aria-label={`${getTranslation('assistantAriaOpen', activeLang)}: ${assistantName}`}
            data-testid="in-app-assistant-toggle-btn"
            className="relative flex items-center justify-center w-15 h-15 rounded-full bg-slate-900/90 dark:bg-slate-900/95 backdrop-blur-md shadow-2xl hover:shadow-orange-500/40 border-2 border-white/30 dark:border-slate-700/80 transition-all duration-200 group"
          >
            <FlameCharacter
              state={isOpen ? 'hover' : characterState}
              size={54}
              accentColor={accentColor}
              isDark={isDark}
              showSpeechBubble={!isOpen && !!characterSpeech}
              speechText={characterSpeech}
            />

            {/* Notification Badge Indicator */}
            <span
              className={`absolute -top-1 flex h-4 w-4 ${
                isRtl ? '-right-1' : '-left-1'
              }`}
            >
              <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-amber-400 opacity-75"></span>
              <span className="relative inline-flex rounded-full h-4 w-4 bg-orange-500 text-[9px] font-bold text-white items-center justify-center">
                AI
              </span>
            </span>
          </motion.button>
        </motion.div>
      </div>

      {/* Assistant Chat Panel */}
      <AnimatePresence>
        {isOpen && (
          <motion.div
            key="in-app-assistant-panel"
            initial={{ opacity: 0, y: 24, scale: 0.95 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: 20, scale: 0.95 }}
            transition={{ duration: 0.22, ease: [0.22, 1, 0.36, 1] }}
            role="dialog"
            aria-modal="true"
            aria-label={assistantName}
            dir={isRtl ? 'rtl' : 'ltr'}
            data-testid="in-app-assistant-panel"
            className={`${panelPositionClass} rounded-3xl bg-white/95 dark:bg-slate-900/95 backdrop-blur-xl border border-slate-200/80 dark:border-slate-800 shadow-2xl flex flex-col overflow-hidden`}
          >
            {/* Header with Live Animated Character State */}
            <div className="px-4 py-3 bg-gradient-to-r from-slate-900 via-[#1E3A5F] to-orange-950 text-white flex items-center justify-between shrink-0">
              <div className="flex items-center gap-2.5 min-w-0 flex-1">
                <div className="w-10 h-10 rounded-2xl bg-orange-500/20 border border-orange-400/30 flex items-center justify-center shrink-0 overflow-hidden">
                  <FlameCharacter
                    state={characterState}
                    size={38}
                    accentColor={accentColor}
                    isDark={true}
                  />
                </div>
                <div className="min-w-0 flex-1">
                  {!isEditingName ? (
                    <div className="flex items-center gap-1.5 min-w-0">
                      <h3 className="text-sm font-bold truncate flex items-center gap-1">
                        <span>{assistantName}</span>
                        <Sparkles className="w-3.5 h-3.5 text-amber-300 shrink-0" />
                      </h3>
                      <button
                        type="button"
                        onClick={() => {
                          setTempNameInput(assistantName);
                          setIsEditingName(true);
                        }}
                        aria-label={getTranslation('assistantEditNameTitle', activeLang)}
                        title={getTranslation('assistantEditNameTitle', activeLang)}
                        className="p-1 rounded hover:bg-white/15 text-sky-200 hover:text-white transition-colors shrink-0"
                      >
                        <Settings2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  ) : (
                    <div className="flex items-center gap-1 py-0.5">
                      <input
                        type="text"
                        value={tempNameInput}
                        onChange={(e) => setTempNameInput(e.target.value)}
                        maxLength={30}
                        aria-label={getTranslation('assistantNameInputPlaceholder', activeLang)}
                        className="w-full bg-white/15 text-white text-xs px-2 py-1 rounded border border-white/30 focus:outline-none focus:ring-1 focus:ring-amber-300"
                        placeholder={getTranslation('assistantNameInputPlaceholder', activeLang)}
                      />
                      <button
                        type="button"
                        onClick={handleSaveAssistantName}
                        aria-label={getTranslation('assistantSaveName', activeLang)}
                        className="p-1 rounded bg-emerald-600 hover:bg-emerald-700 text-white shrink-0"
                      >
                        <Check className="w-3.5 h-3.5" />
                      </button>
                      <button
                        type="button"
                        onClick={handleResetAssistantName}
                        aria-label={getTranslation('assistantResetName', activeLang)}
                        title={getTranslation('assistantResetName', activeLang)}
                        className="p-1 rounded bg-slate-700 hover:bg-slate-600 text-white shrink-0"
                      >
                        <RotateCcw className="w-3.5 h-3.5" />
                      </button>
                      <button
                        type="button"
                        onClick={() => setIsEditingName(false)}
                        aria-label={getTranslation('assistantCancelEdit', activeLang)}
                        className="p-1 rounded hover:bg-white/10 text-white/80 shrink-0"
                      >
                        <X className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  )}
                  <p className="text-[10px] text-sky-200/90 font-mono-num truncate">
                    {getTranslation('assistantHeaderBadge', activeLang)}
                    {currentVersion}
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setIsOpen(false)}
                aria-label="Close"
                className="p-1.5 rounded-xl text-white/80 hover:text-white hover:bg-white/10 transition-colors shrink-0"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {/* Messages Body */}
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
                        : 'bg-orange-600 text-white shadow-sm'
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

                    {/* Interactive Workflow Diagram if attached */}
                    {msg.workflowDiagram && msg.workflowDiagram.length > 0 && (
                      <div className="mt-3 pt-2.5 border-t border-slate-200 dark:border-slate-700 space-y-2">
                        <div className="flex items-center gap-1.5 text-orange-600 dark:text-orange-400 font-bold text-[11px] mb-1">
                          <Layers className="w-4 h-4" />
                          <span>{getTranslation('workflowTitle', activeLang)}</span>
                        </div>
                        {msg.workflowDiagram.map((step: WorkflowStep) => (
                          <div
                            key={step.number}
                            className="p-2 rounded-xl bg-orange-50/60 dark:bg-slate-900/80 border border-orange-200/60 dark:border-slate-700 flex items-start gap-2"
                          >
                            <span className="w-5 h-5 rounded-full bg-orange-500 text-white font-bold text-[10px] flex items-center justify-center shrink-0 mt-0.5">
                              {step.number}
                            </span>
                            <div className="min-w-0 flex-1">
                              <div className="flex items-center justify-between gap-1">
                                <h4 className="font-bold text-[11px] text-slate-800 dark:text-slate-200">
                                  {step.title}
                                </h4>
                                {step.badge && (
                                  <span className="text-[9px] font-semibold text-orange-700 dark:text-orange-300">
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

                    {/* Action Choice: "أعملهالك الآن" / "أوريها لك فين" (Do it / Show me) */}
                    {msg.serviceAction && (
                      <div className="mt-3 pt-2.5 border-t border-slate-200 dark:border-slate-700 space-y-2">
                        <p className="text-[11px] font-bold text-slate-700 dark:text-slate-300">
                          {getTranslation('assistantActionChooseTitle', activeLang)}
                        </p>
                        <div className="grid grid-cols-2 gap-2">
                          <button
                            type="button"
                            onClick={() => handleExecuteAction(msg.serviceAction!)}
                            className="flex items-center justify-center gap-1.5 py-2 px-3 rounded-xl bg-gradient-to-r from-emerald-600 to-teal-600 text-white font-bold text-[11px] hover:shadow-md hover:from-emerald-500 hover:to-teal-500 transition-all shadow-xs"
                          >
                            <Zap className="w-3.5 h-3.5 text-emerald-200" />
                            <span>{msg.serviceAction.doItLabel}</span>
                          </button>

                          <button
                            type="button"
                            onClick={() => handleGuideToAction(msg.serviceAction!)}
                            className="flex items-center justify-center gap-1.5 py-2 px-3 rounded-xl bg-gradient-to-r from-orange-600 to-amber-600 text-white font-bold text-[11px] hover:shadow-md hover:from-orange-500 hover:to-amber-500 transition-all shadow-xs"
                          >
                            <Navigation className="w-3.5 h-3.5 text-amber-200" />
                            <span>{msg.serviceAction.showMeLabel}</span>
                          </button>
                        </div>
                      </div>
                    )}

                    {/* Report Cards Preview if attached */}
                    {msg.reportCards && msg.reportCards.length > 0 && (
                      <div className="mt-2.5 pt-2 border-t border-slate-200 dark:border-slate-700 space-y-2">
                        {msg.reportCards.map((rep) => (
                          <div
                            key={rep.id}
                            onClick={() => onOpenReportDetails?.(rep)}
                            className="p-2 rounded-lg bg-slate-50 dark:bg-slate-900/80 border border-slate-200 dark:border-slate-700 hover:border-orange-500 transition-colors cursor-pointer flex items-center justify-between gap-2"
                          >
                            <div className="flex items-center gap-2 min-w-0">
                              <FileText className="w-4 h-4 text-orange-500 shrink-0" />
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

                    {/* Suggestion Chips */}
                    {msg.suggestionChips && msg.suggestionChips.length > 0 && (
                      <div className="mt-2.5 pt-2 border-t border-slate-200/60 dark:border-slate-700/60 flex flex-wrap gap-1.5">
                        {msg.suggestionChips.map((chip, idx) => (
                          <button
                            key={idx}
                            type="button"
                            onClick={() => handleSendMessage(chip)}
                            className="inline-flex items-center gap-1 rounded-full border border-orange-200 dark:border-orange-900/50 bg-orange-50/80 dark:bg-orange-950/30 px-2.5 py-1 text-[10px] font-semibold text-orange-800 dark:text-orange-200 hover:bg-orange-100 dark:hover:bg-orange-900/50 transition-colors"
                          >
                            <HelpCircle className="w-3 h-3 text-orange-500" />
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
                  <div className="w-7 h-7 rounded-full bg-orange-600 text-white flex items-center justify-center">
                    <Bot className="w-3.5 h-3.5" />
                  </div>
                  <div className="bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 px-3 py-2 rounded-xl text-xs text-slate-500 flex items-center gap-1.5">
                    <span className="w-1.5 h-1.5 rounded-full bg-orange-500 animate-bounce"></span>
                    <span className="w-1.5 h-1.5 rounded-full bg-orange-500 animate-bounce [animation-delay:0.2s]"></span>
                    <span className="w-1.5 h-1.5 rounded-full bg-orange-500 animate-bounce [animation-delay:0.4s]"></span>
                    <span className="mr-1">
                      {assistantName} {getTranslation('assistantThinking', activeLang)}
                    </span>
                  </div>
                </div>
              )}
              <div ref={messagesEndRef} />
            </div>

            {/* Input Footer */}
            <div className="p-3 bg-white dark:bg-slate-900 border-t border-slate-200 dark:border-slate-800 shrink-0">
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
                  className="flex-1 rounded-xl border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 px-3.5 py-2 text-xs text-slate-800 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-orange-500"
                />
                <button
                  type="submit"
                  disabled={!inputQuery.trim()}
                  aria-label={getTranslation('assistantSendAria', activeLang)}
                  className="inline-flex items-center justify-center w-9 h-9 rounded-xl bg-orange-600 text-white hover:bg-orange-700 disabled:opacity-40 transition-colors shrink-0 shadow-sm"
                >
                  <Send className={`w-4 h-4 ${!isRtl ? 'rotate-180' : ''}`} />
                </button>
              </form>
            </div>
          </motion.div>
        )}
      </AnimatePresence>
    </>
  );
};
