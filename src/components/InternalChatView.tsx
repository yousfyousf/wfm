import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowLeft,
  ArrowRight,
  Check,
  CheckCheck,
  Clock,
  Loader2,
  MessagesSquare,
  Search,
  Send,
  WifiOff,
} from 'lucide-react';
import { OperatorProfile } from '../utils/operatorProfile';
import {
  ChatThreadSummary,
  DirectoryProfileEntry,
  fetchChatMessages,
  fetchChatThreads,
  fetchDirectoryProfiles,
  flushChatOfflineOutbox,
  InternalChatMessage,
  loadChatOfflineOutbox,
  markChatThreadRead,
  sendChatMessage,
} from '../utils/socialClient';
import { useLanguage } from '../utils/i18n';

interface InternalChatViewProps {
  operatorProfile: OperatorProfile;
  onUnreadChange?: (unreadTotal: number) => void;
}

function getInitials(name: string): string {
  const parts = (name || '').trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return '؟';
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return `${parts[0][0] || ''}${parts[1][0] || ''}`.toUpperCase();
}

export const InternalChatView: React.FC<InternalChatViewProps> = ({
  operatorProfile,
  onUnreadChange,
}) => {
  const { language, isRtl } = useLanguage();
  const isEn = language === 'en';

  const [callerKey, setCallerKey] = useState<string>('');
  const [directory, setDirectory] = useState<DirectoryProfileEntry[]>([]);
  const [threads, setThreads] = useState<ChatThreadSummary[]>([]);
  const [searchTerm, setSearchTerm] = useState('');
  const [selectedPeerKey, setSelectedPeerKey] = useState<string | null>(null);
  const [messages, setMessages] = useState<InternalChatMessage[]>([]);
  const [draftText, setDraftText] = useState('');
  const [isLoadingList, setIsLoadingList] = useState(true);
  const [isLoadingChat, setIsLoadingChat] = useState(false);
  const [isSending, setIsSending] = useState(false);
  const [pendingOutboxVersion, setPendingOutboxVersion] = useState(0);

  const messagesBottomRef = useRef<HTMLDivElement>(null);

  const loadSidebar = useCallback(async () => {
    try {
      const [dirRes, threadsRes] = await Promise.all([
        fetchDirectoryProfiles(),
        fetchChatThreads(),
      ]);
      if (threadsRes.callerKey) setCallerKey(threadsRes.callerKey);
      if (dirRes.ok) setDirectory(dirRes.profiles);
      if (threadsRes.ok) {
        setThreads(threadsRes.threads);
        const totalUnread = threadsRes.threads.reduce((acc, t) => acc + (t.unreadCount || 0), 0);
        onUnreadChange?.(totalUnread);
      }
    } finally {
      setIsLoadingList(false);
    }
  }, [onUnreadChange]);

  const loadActiveConversation = useCallback(
    async (peerKey: string) => {
      setIsLoadingChat(true);
      try {
        const res = await fetchChatMessages(peerKey);
        if (res.callerKey) setCallerKey(res.callerKey);
        if (res.ok) {
          setMessages(res.messages);
          await markChatThreadRead(peerKey);
          setThreads((prev) =>
            prev.map((t) => (t.peerKey === peerKey ? { ...t, unreadCount: 0 } : t))
          );
        }
      } finally {
        setIsLoadingChat(false);
      }
    },
    []
  );

  useEffect(() => {
    void loadSidebar();
  }, [loadSidebar]);

  useEffect(() => {
    if (!selectedPeerKey) return;
    void loadActiveConversation(selectedPeerKey);
    const interval = setInterval(() => {
      void fetchChatMessages(selectedPeerKey).then((res) => {
        if (res.ok) setMessages(res.messages);
      });
      void loadSidebar();
    }, 8000);
    return () => clearInterval(interval);
  }, [selectedPeerKey, loadActiveConversation, loadSidebar]);

  useEffect(() => {
    const raf = requestAnimationFrame(() => {
      messagesBottomRef.current?.scrollIntoView({ behavior: 'smooth', block: 'end' });
    });
    return () => cancelAnimationFrame(raf);
  }, [messages, selectedPeerKey, pendingOutboxVersion]);

  // Flush queued messages when connection restores
  useEffect(() => {
    const handleOnline = () => {
      void flushChatOfflineOutbox().then((sent) => {
        if (sent > 0) {
          setPendingOutboxVersion((v) => v + 1);
          void loadSidebar();
          if (selectedPeerKey) void loadActiveConversation(selectedPeerKey);
        }
      });
    };
    window.addEventListener('online', handleOnline);
    return () => window.removeEventListener('online', handleOnline);
  }, [selectedPeerKey, loadSidebar, loadActiveConversation]);

  // Merge threads + directory contacts (excluding self)
  const contacts = useMemo(() => {
    const byKey = new Map<
      string,
      {
        peerKey: string;
        peerName: string;
        peerBio?: string;
        peerAvatarDataUrl?: string;
        lastMessageText?: string;
        lastMessageAt?: string;
        unreadCount: number;
      }
    >();

    for (const t of threads) {
      if (t.peerKey === callerKey) continue;
      byKey.set(t.peerKey, {
        peerKey: t.peerKey,
        peerName: t.peerName,
        peerBio: t.peerBio,
        peerAvatarDataUrl: t.peerAvatarDataUrl,
        lastMessageText: t.lastMessageText,
        lastMessageAt: t.lastMessageAt,
        unreadCount: t.unreadCount || 0,
      });
    }

    for (const d of directory) {
      if (d.userKey === callerKey) continue;
      if (!byKey.has(d.userKey)) {
        byKey.set(d.userKey, {
          peerKey: d.userKey,
          peerName: d.operatorName,
          peerBio: d.bio,
          peerAvatarDataUrl: d.avatarDataUrl,
          unreadCount: 0,
        });
      }
    }

    const q = searchTerm.trim().toLowerCase();
    return Array.from(byKey.values()).filter(
      (c) => !q || c.peerName.toLowerCase().includes(q) || (c.peerBio || '').toLowerCase().includes(q)
    );
  }, [threads, directory, callerKey, searchTerm]);

  const activePeer = contacts.find((c) => c.peerKey === selectedPeerKey) || null;

  const combinedMessages = useMemo(() => {
    if (!selectedPeerKey) return messages;
    const queuedForPeer = loadChatOfflineOutbox()
      .filter((q) => q.recipientKey === selectedPeerKey)
      .filter((q) => !messages.some((m) => m.clientTempId === q.clientTempId))
      .map<InternalChatMessage>((q) => ({
        id: q.clientTempId,
        clientTempId: q.clientTempId,
        senderKey: callerKey || 'me',
        senderName: operatorProfile.name || 'أنا',
        recipientKey: q.recipientKey,
        recipientName: q.recipientName,
        text: q.text,
        createdAt: q.createdAt,
        status: 'pending',
      }));
    return [...messages, ...queuedForPeer];
  }, [messages, selectedPeerKey, callerKey, operatorProfile.name, pendingOutboxVersion]);

  const handleSend = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedPeerKey || !activePeer || !draftText.trim()) return;
    const text = draftText.trim();
    setDraftText('');
    setIsSending(true);
    try {
      const res = await sendChatMessage({
        recipientKey: activePeer.peerKey,
        recipientName: activePeer.peerName,
        text,
      });
      if (res.ok && res.message) {
        setMessages((prev) => [...prev, res.message!]);
        void loadSidebar();
      } else if (res.queuedOffline) {
        setPendingOutboxVersion((v) => v + 1);
      }
    } finally {
      setIsSending(false);
    }
  };

  const offlineOutboxCount = useMemo(
    () => loadChatOfflineOutbox().length,
    [pendingOutboxVersion, messages]
  );

  return (
    <div
      dir={isRtl ? 'rtl' : 'ltr'}
      className="max-w-5xl mx-auto glass-surface rounded-3xl overflow-hidden grid grid-cols-1 md:grid-cols-12 h-[min(74dvh,720px)] min-h-[460px]"
    >
      {/* Contacts & Threads Sidebar */}
      <aside
        className={`md:col-span-4 min-h-0 border-b md:border-b-0 ${
          isRtl ? 'md:border-l' : 'md:border-r'
        } border-slate-200/70 dark:border-slate-700/70 flex flex-col ${
          selectedPeerKey ? 'hidden md:flex' : 'flex'
        }`}
      >
        <div className="p-4 border-b border-slate-200/70 dark:border-slate-700/70 space-y-2.5 shrink-0">
          <div className="flex items-center justify-between gap-2">
            <h2 className="text-sm font-bold text-slate-900 dark:text-white flex items-center gap-2">
              <MessagesSquare className="w-4 h-4 text-sky-500" />
              <span>{isEn ? 'Private Team Chat' : 'المحادثات الخاصة'}</span>
            </h2>
            {offlineOutboxCount > 0 && (
              <span className="text-[10px] font-semibold px-2 py-0.5 rounded-lg bg-amber-500/15 text-amber-700 dark:text-amber-300 font-mono-num">
                {offlineOutboxCount} {isEn ? 'queued' : 'قيد الإرسال'}
              </span>
            )}
          </div>

          <div className="relative">
            <Search
              className={`w-3.5 h-3.5 text-slate-400 absolute ${
                isRtl ? 'right-3' : 'left-3'
              } top-1/2 -translate-y-1/2 pointer-events-none`}
            />
            <input
              type="text"
              value={searchTerm}
              onChange={(e) => setSearchTerm(e.target.value)}
              placeholder={isEn ? 'Search colleagues...' : 'ابحث عن زميل للمراسلة...'}
              className={`w-full rounded-xl border border-slate-300/70 dark:border-slate-700 bg-white/75 dark:bg-slate-900/65 ${
                isRtl ? 'pr-8 pl-3' : 'pl-8 pr-3'
              } py-2 text-xs text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-sky-500`}
            />
          </div>
        </div>

        <div className="flex-1 overflow-y-auto divide-y divide-slate-200/50 dark:divide-slate-800/60">
          {isLoadingList ? (
            <div className="p-6 text-center text-xs text-slate-400 flex items-center justify-center gap-2">
              <Loader2 className="w-4 h-4 animate-spin" />
              <span>{isEn ? 'Loading contacts...' : 'جاري التحميل...'}</span>
            </div>
          ) : contacts.length === 0 ? (
            <div className="p-6 text-center text-xs text-slate-500 dark:text-slate-400">
              {isEn
                ? 'No other registered users yet. Once teammates update their profile or sync, they appear here.'
                : 'لا يوجد مستخدمون آخرون ظاهرون بعد — يظهر الزملاء فور تسجيلهم أو مزامنتهم.'}
            </div>
          ) : (
            contacts.map((c) => {
              const isSelected = c.peerKey === selectedPeerKey;
              return (
                <button
                  key={c.peerKey}
                  type="button"
                  onClick={() => setSelectedPeerKey(c.peerKey)}
                  className={`w-full text-start px-4 py-3 flex items-center gap-3 transition-colors ${
                    isSelected
                      ? 'bg-sky-500/15 dark:bg-sky-500/20'
                      : 'hover:bg-slate-100/70 dark:hover:bg-slate-800/50'
                  }`}
                >
                  {c.peerAvatarDataUrl ? (
                    <img
                      src={c.peerAvatarDataUrl}
                      alt={c.peerName}
                      className="w-10 h-10 rounded-full object-cover border border-white/40 shrink-0"
                    />
                  ) : (
                    <div className="w-10 h-10 rounded-full accent-pill border flex items-center justify-center text-xs font-bold shrink-0">
                      {getInitials(c.peerName)}
                    </div>
                  )}

                  <div className="min-w-0 flex-1">
                    <div className="flex items-center justify-between gap-1">
                      <span className="text-xs font-bold text-slate-900 dark:text-white truncate">
                        {c.peerName}
                      </span>
                      {c.unreadCount > 0 && (
                        <span className="min-w-[18px] h-[18px] px-1 rounded-full accent-btn text-white text-[10px] font-bold flex items-center justify-center">
                          {c.unreadCount}
                        </span>
                      )}
                    </div>
                    <p className="text-[11px] text-slate-500 dark:text-slate-400 truncate mt-0.5">
                      {c.lastMessageText || c.peerBio || (isEn ? 'Tap to start chat' : 'اضغط لبدء المحادثة')}
                    </p>
                  </div>
                </button>
              );
            })
          )}
        </div>
      </aside>

      {/* Active Conversation Panel */}
      <section
        className={`md:col-span-8 min-h-0 flex flex-col bg-slate-50/40 dark:bg-slate-950/35 ${
          selectedPeerKey ? 'flex' : 'hidden md:flex'
        }`}
      >
        {!activePeer ? (
          <div className="flex-1 flex flex-col items-center justify-center text-center p-6 text-slate-500 dark:text-slate-400 space-y-2">
            <MessagesSquare className="w-10 h-10 text-sky-500/60" />
            <p className="text-sm font-bold text-slate-700 dark:text-slate-300">
              {isEn ? 'Select a colleague to message privately' : 'اختر زميلاً لبدء محادثة خاصة'}
            </p>
            <p className="text-xs max-w-sm">
              {isEn
                ? 'Messages are strictly isolated between you and the chosen recipient.'
                : 'جميع المحادثات معزولة ومقتصرة تماماً على طرفي الحوار فقط.'}
            </p>
          </div>
        ) : (
          <>
            <div className="px-4 py-3 glass-subtle border-b border-slate-200/70 dark:border-slate-700/70 flex items-center gap-3 shrink-0">
              <button
                type="button"
                onClick={() => setSelectedPeerKey(null)}
                className="md:hidden p-1.5 rounded-lg hover:bg-slate-200/60 dark:hover:bg-slate-800"
                aria-label="Back"
              >
                {isRtl ? <ArrowRight className="w-4 h-4" /> : <ArrowLeft className="w-4 h-4" />}
              </button>

              {activePeer.peerAvatarDataUrl ? (
                <img
                  src={activePeer.peerAvatarDataUrl}
                  alt={activePeer.peerName}
                  className="w-9 h-9 rounded-full object-cover border border-white/40 shrink-0"
                />
              ) : (
                <div className="w-9 h-9 rounded-full accent-pill border flex items-center justify-center text-xs font-bold shrink-0">
                  {getInitials(activePeer.peerName)}
                </div>
              )}

              <div className="min-w-0 flex-1">
                <h3 className="text-xs sm:text-sm font-bold text-slate-900 dark:text-white truncate">
                  {activePeer.peerName}
                </h3>
                {activePeer.peerBio && (
                  <p className="text-[10px] text-slate-500 dark:text-slate-400 truncate">
                    {activePeer.peerBio}
                  </p>
                )}
              </div>

              {isSending ? (
                <span className="inline-flex items-center gap-1 text-[10px] font-semibold text-sky-600 dark:text-sky-400 shrink-0">
                  <Loader2 className="w-3 h-3 animate-spin" />
                  <span>{isEn ? 'Sending...' : 'جاري الإرسال'}</span>
                </span>
              ) : typeof navigator !== 'undefined' && navigator.onLine === false ? (
                <span className="inline-flex items-center gap-1 text-[10px] font-semibold text-amber-600 dark:text-amber-400 shrink-0">
                  <WifiOff className="w-3.5 h-3.5" />
                  <span>{isEn ? 'Offline Queue' : 'وضع الانتظار'}</span>
                </span>
              ) : null}
            </div>

            <div className="flex-1 min-h-0 overflow-y-auto p-4 space-y-2.5">
              {isLoadingChat && combinedMessages.length === 0 ? (
                <div className="py-10 text-center text-xs text-slate-400">
                  <Loader2 className="w-4 h-4 animate-spin inline mr-1" />
                  {isEn ? 'Loading messages...' : 'جاري تحميل الرسائل...'}
                </div>
              ) : combinedMessages.length === 0 ? (
                <div className="py-12 text-center text-xs text-slate-400">
                  {isEn ? 'Say hello!' : 'ابدأ المحادثة بأول رسالة!'}
                </div>
              ) : (
                combinedMessages.map((msg) => {
                  const isMine = msg.senderKey === callerKey || msg.status === 'pending';
                  return (
                    <div
                      key={msg.id}
                      className={`flex ${isMine ? 'justify-end' : 'justify-start'}`}
                    >
                      <div
                        className={`max-w-[78%] rounded-2xl px-3.5 py-2 text-xs leading-relaxed shadow-xs ${
                          isMine
                            ? 'accent-btn text-white rounded-be-sm'
                            : 'bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100 border border-slate-200/70 dark:border-slate-700/70 rounded-bs-sm'
                        }`}
                      >
                        <p className="whitespace-pre-line break-words">{msg.text}</p>
                        <div className="mt-1 flex items-center justify-end gap-1 text-[9px] opacity-80 font-mono-num">
                          <span>
                            {new Date(msg.createdAt).toLocaleTimeString(
                              isEn ? 'en-US' : 'ar-SA',
                              { hour: '2-digit', minute: '2-digit' }
                            )}
                          </span>
                          {isMine && (
                            msg.status === 'pending' ? (
                              <Clock className="w-3 h-3 text-amber-200" />
                            ) : msg.status === 'read' ? (
                              <CheckCheck className="w-3 h-3 text-sky-200" />
                            ) : (
                              <Check className="w-3 h-3" />
                            )
                          )}
                        </div>
                      </div>
                    </div>
                  );
                })
              )}
              <div ref={messagesBottomRef} />
            </div>

            <form
              onSubmit={handleSend}
              className="sticky bottom-0 z-10 p-3 pb-[max(0.75rem,env(safe-area-inset-bottom))] border-t border-slate-200/70 dark:border-slate-700/70 bg-white/90 dark:bg-slate-900/90 backdrop-blur-md flex items-center gap-2 shrink-0"
            >
              <input
                type="text"
                value={draftText}
                onChange={(e) => setDraftText(e.target.value)}
                placeholder={isEn ? 'Type a private message...' : 'اكتب رسالتك الخاصة...'}
                className="flex-1 min-h-[40px] rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-3.5 py-2 text-xs text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-sky-500"
              />
              <button
                type="submit"
                disabled={isSending || !draftText.trim()}
                aria-label={isEn ? 'Send message' : 'إرسال الرسالة'}
                className="w-10 h-10 rounded-xl accent-btn text-white flex items-center justify-center shrink-0 disabled:opacity-45"
              >
                {isSending ? (
                  <Loader2 className="w-4 h-4 animate-spin" />
                ) : (
                  <Send className={`w-4 h-4 ${!isRtl ? 'rotate-180' : ''}`} />
                )}
              </button>
            </form>
          </>
        )}
      </section>
    </div>
  );
};
