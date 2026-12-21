import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  ArrowLeft,
  ArrowRight,
  Check,
  CheckCheck,
  Clock,
  Loader2,
  MessagesSquare,
  Phone,
  Plus,
  Search,
  Send,
  ShieldCheck,
  Users,
  WifiOff,
  X,
} from 'lucide-react';
import { OperatorProfile } from '../utils/operatorProfile';
import {
  ChatThreadSummary,
  DirectoryProfileEntry,
  fetchChatMessages,
  fetchChatThreads,
  fetchDirectoryProfiles,
  flushChatOfflineOutbox,
  createChatGroup,
  hideChatMessage,
  InternalChatMessage,
  loadChatOfflineOutbox,
  markChatThreadRead,
  sendChatMessage,
} from '../utils/socialClient';
import { containsProfanity } from '../utils/profanityFilter';
import {
  areAllBackendEndpointsCoolingDown,
  getNetworkQualitySnapshot,
} from '../utils/telemetrySync';
import { toUserFacingError } from '../utils/userFacingError';
import { playInteractionSound } from '../utils/interactionSounds';
import { backoffDelayMs, socialPollIntervalMs } from '../utils/adaptiveSync';
import {
  appendCommunityMessageIfCurrent,
  createCommunityRequestGeneration,
  mergeLatestCommunityMessagesIfCurrent,
  prependCommunityMessagesIfCurrent,
} from '../utils/communityRequestGeneration';
import { useLanguage } from '../utils/i18n';
import {
  setLastSyncError,
  subscribeOutboxStatus,
  type OutboxStatusSnapshot,
} from '../utils/outboxQueue';

interface InternalChatViewProps {
  operatorProfile: OperatorProfile;
  onUnreadChange?: (unreadTotal: number) => void;
  /** Rendered inside the community shell sidebar layout. */
  embedded?: boolean;
}

function getInitials(name: string): string {
  const parts = (name || '').trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return '؟';
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return `${parts[0][0] || ''}${parts[1][0] || ''}`.toUpperCase();
}

function formatThreadTimeLabel(iso: string | undefined, isEn: boolean): string {
  if (!iso) return '';
  const dt = new Date(iso);
  if (Number.isNaN(dt.getTime())) return '';
  const now = new Date();
  const sameDay =
    dt.getFullYear() === now.getFullYear() &&
    dt.getMonth() === now.getMonth() &&
    dt.getDate() === now.getDate();
  if (sameDay) {
    return dt.toLocaleTimeString(isEn ? 'en-US' : 'ar-SA', {
      hour: '2-digit',
      minute: '2-digit',
    });
  }
  return dt.toLocaleDateString(isEn ? 'en-US' : 'ar-SA', {
    month: 'short',
    day: 'numeric',
  });
}

function formatDayDividerLabel(iso: string, isEn: boolean): string {
  const dt = new Date(iso);
  if (Number.isNaN(dt.getTime())) return '';
  const now = new Date();
  const today = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
  const msgDay = new Date(dt.getFullYear(), dt.getMonth(), dt.getDate()).getTime();
  const diffDays = Math.round((today - msgDay) / 86_400_000);
  if (diffDays === 0) return isEn ? 'Today' : 'اليوم';
  if (diffDays === 1) return isEn ? 'Yesterday' : 'أمس';
  return dt.toLocaleDateString(isEn ? 'en-US' : 'ar-SA', {
    year: 'numeric',
    month: 'short',
    day: 'numeric',
  });
}

function formatPeerRoleOrPhoneHint(peerKey: string, peerBio?: string, isEn?: boolean): string {
  if (peerBio && peerBio.trim()) return peerBio.trim();
  if (peerKey.startsWith('phone_')) {
    const digits = peerKey.slice(6);
    const tail = digits.slice(-4);
    return isEn ? `Synced · ••••${tail}` : `حساب موثّق · ••••${tail}`;
  }
  return isEn ? 'Team Member' : 'عضو الفريق';
}

function isRecentlyActive(iso?: string): boolean {
  if (!iso) return false;
  const ts = new Date(iso).getTime();
  if (Number.isNaN(ts)) return false;
  return Date.now() - ts <= 15 * 60 * 1000;
}

export const InternalChatView: React.FC<InternalChatViewProps> = ({
  operatorProfile,
  onUnreadChange,
  embedded = false,
}) => {
  const { language, isRtl } = useLanguage();
  const isEn = language === 'en';

  const [callerKey, setCallerKey] = useState<string>('');
  const [directory, setDirectory] = useState<DirectoryProfileEntry[]>([]);
  const [threads, setThreads] = useState<ChatThreadSummary[]>([]);
  const [searchTerm, setSearchTerm] = useState('');
  const [selectedPeerKey, setSelectedPeerKey] = useState<string | null>(null);
  const [showCreateGroup, setShowCreateGroup] = useState(false);
  const [groupTitleDraft, setGroupTitleDraft] = useState('');
  const [groupMemberKeys, setGroupMemberKeys] = useState<string[]>([]);
  const [creatingGroup, setCreatingGroup] = useState(false);
  const [groupCreateError, setGroupCreateError] = useState<string | null>(null);
  const [messages, setMessages] = useState<InternalChatMessage[]>([]);
  const [draftText, setDraftText] = useState('');
  const [sendError, setSendError] = useState<string | null>(null);
  const [listLoadError, setListLoadError] = useState<string | null>(null);
  const [isLoadingList, setIsLoadingList] = useState(true);
  const [isLoadingChat, setIsLoadingChat] = useState(false);
  const [hasOlderMessages, setHasOlderMessages] = useState(false);
  const [nextBeforeId, setNextBeforeId] = useState<string | null>(null);
  const [isLoadingOlder, setIsLoadingOlder] = useState(false);
  const lastMessageIdRef = useRef<string>('');
  const activeConversationRequestRef = useRef(createCommunityRequestGeneration());
  const conversationScopeRef = useRef(createCommunityRequestGeneration());
  const [isSending, setIsSending] = useState(false);
  const [pendingOutboxVersion, setPendingOutboxVersion] = useState(0);
  const [outboxStatus, setOutboxStatus] = useState<OutboxStatusSnapshot | null>(null);
  const prevChatQueuedRef = useRef<number>(loadChatOfflineOutbox().length);

  const messagesBottomRef = useRef<HTMLDivElement>(null);
  const composerInputRef = useRef<HTMLInputElement>(null);

  const loadSidebar = useCallback(async () => {
    try {
      const [dirRes, threadsRes] = await Promise.all([
        fetchDirectoryProfiles(),
        fetchChatThreads(),
      ]);
      if (threadsRes.callerKey) setCallerKey(threadsRes.callerKey);
      if (dirRes.ok) setDirectory(dirRes.profiles);
      if (threadsRes.ok) {
        setListLoadError(null);
        setThreads(threadsRes.threads);
        const totalUnread = threadsRes.threads.reduce((acc, t) => acc + (t.unreadCount || 0), 0);
        onUnreadChange?.(totalUnread);
      } else if (typeof navigator === 'undefined' || navigator.onLine !== false) {
        setListLoadError(
          toUserFacingError(
            threadsRes.error || dirRes.error,
            isEn ? 'Failed to load chats.' : 'تعذر تحميل المحادثات.',
            isEn
          )
        );
      }
    } catch (err) {
      if (typeof navigator === 'undefined' || navigator.onLine !== false) {
        setListLoadError(
          toUserFacingError(err, isEn ? 'Failed to load chats.' : 'تعذر تحميل المحادثات.', isEn)
        );
      }
    } finally {
      setIsLoadingList(false);
    }
  }, [isEn, onUnreadChange]);

  const loadActiveConversation = useCallback(async (peerKey: string) => {
    const requestGeneration = activeConversationRequestRef.current.next();
    setIsLoadingChat(true);
    try {
      const res = await fetchChatMessages(peerKey, { limit: 40 });
      if (!activeConversationRequestRef.current.isCurrent(requestGeneration)) return;
      if (res.callerKey) setCallerKey(res.callerKey);
      if (res.ok) {
        setMessages(res.messages);
        setHasOlderMessages(res.hasMore);
        setNextBeforeId(res.nextBeforeId);
        setSendError(null);
        await markChatThreadRead(peerKey);
        if (!activeConversationRequestRef.current.isCurrent(requestGeneration)) return;
        setThreads((prev) =>
          prev.map((t) => (t.peerKey === peerKey ? { ...t, unreadCount: 0 } : t))
        );
      } else if (typeof navigator === 'undefined' || navigator.onLine !== false) {
        setSendError(
          toUserFacingError(
            res.error,
            isEn ? 'Failed to load messages.' : 'تعذر تحميل رسائل المحادثة.',
            isEn
          )
        );
      }
    } catch (err) {
      if (!activeConversationRequestRef.current.isCurrent(requestGeneration)) return;
      if (typeof navigator === 'undefined' || navigator.onLine !== false) {
        setSendError(
          toUserFacingError(
            err,
            isEn ? 'Failed to load messages.' : 'تعذر تحميل رسائل المحادثة.',
            isEn
          )
        );
      }
    } finally {
      if (activeConversationRequestRef.current.isCurrent(requestGeneration)) {
        setIsLoadingChat(false);
      }
    }
  }, [isEn]);

  const selectConversation = useCallback((peerKey: string | null) => {
    if (peerKey === selectedPeerKey) return;
    conversationScopeRef.current.next();
    activeConversationRequestRef.current.invalidate();
    setMessages([]);
    setHasOlderMessages(false);
    setNextBeforeId(null);
    setIsLoadingOlder(false);
    setIsSending(false);
    setSendError(null);
    setIsLoadingChat(Boolean(peerKey));
    setSelectedPeerKey(peerKey);
  }, [selectedPeerKey]);

  useEffect(() => {
    void loadSidebar();
  }, [loadSidebar]);

  useEffect(() => {
    if (!selectedPeerKey) {
      activeConversationRequestRef.current.invalidate();
      return;
    }
    const conversationGeneration = conversationScopeRef.current.current();
    setSendError(null);
    void loadActiveConversation(selectedPeerKey);

    const intervalMs = socialPollIntervalMs(
      getNetworkQualitySnapshot().recommendedPollIntervalMs
    );
    let consecutiveFailures = 0;
    let nextPollAt = 0;
    let nextSidebarRefreshAt = 0;
    let pollInFlight = false;
    let cancelled = false;
    const pollOnce = () => {
      if (cancelled || pollInFlight) return;
      if (typeof document !== 'undefined' && document.visibilityState === 'hidden') return;
      if (typeof navigator !== 'undefined' && navigator.onLine === false) return;
      // Exponential backoff on failures: weak networks get quiet retries,
      // not a request every tick.
      if (Date.now() < nextPollAt) return;
      // Skip background polls while every backend origin is in failure
      // cooldown; polling resumes on the first tick after expiry.
      if (areAllBackendEndpointsCoolingDown()) return;
      pollInFlight = true;
      void fetchChatMessages(selectedPeerKey, { limit: 40 }).then((res) => {
        if (cancelled || !conversationScopeRef.current.isCurrent(conversationGeneration)) return;
        if (res.ok) {
          consecutiveFailures = 0;
          nextPollAt = 0;
          // Merge the fresh latest page; older pages already loaded stay.
          setMessages((prev) => mergeLatestCommunityMessagesIfCurrent(
            conversationScopeRef.current,
            conversationGeneration,
            prev,
            res.messages,
          ));
          if (Date.now() >= nextSidebarRefreshAt) {
            nextSidebarRefreshAt = Date.now() + 15_000;
            void loadSidebar();
          }
        } else {
          consecutiveFailures += 1;
          nextPollAt = Date.now() + backoffDelayMs(consecutiveFailures, intervalMs);
        }
      }).catch(() => {
        if (cancelled) return;
        consecutiveFailures += 1;
        nextPollAt = Date.now() + backoffDelayMs(consecutiveFailures, intervalMs);
      }).finally(() => {
        pollInFlight = false;
      });
    };

    const interval = setInterval(pollOnce, intervalMs);
    const onResume = () => {
      if (typeof document !== 'undefined' && document.visibilityState === 'hidden') return;
      pollOnce();
    };
    if (typeof document !== 'undefined') {
      document.addEventListener('visibilitychange', onResume);
    }
    if (typeof window !== 'undefined') {
      window.addEventListener('online', onResume);
    }
    return () => {
      cancelled = true;
      activeConversationRequestRef.current.invalidate();
      clearInterval(interval);
      if (typeof document !== 'undefined') {
        document.removeEventListener('visibilitychange', onResume);
      }
      if (typeof window !== 'undefined') {
        window.removeEventListener('online', onResume);
      }
    };
  }, [selectedPeerKey, loadActiveConversation, loadSidebar]);

  useEffect(() => {
    // Auto-scroll only for genuinely new tail messages / peer switches —
    // prepending older pages must not yank the view to the bottom.
    const lastId = messages[messages.length - 1]?.id || '';
    const peerChanged = lastMessageIdRef.current !== `${selectedPeerKey}:${lastId}` &&
      !lastMessageIdRef.current.startsWith(`${selectedPeerKey}:`);
    if (lastId && (peerChanged || !lastMessageIdRef.current.endsWith(`:${lastId}`))) {
      lastMessageIdRef.current = `${selectedPeerKey}:${lastId}`;
      const raf = requestAnimationFrame(() => {
        messagesBottomRef.current?.scrollIntoView({ behavior: 'smooth', block: 'end' });
      });
      return () => cancelAnimationFrame(raf);
    }
    lastMessageIdRef.current = `${selectedPeerKey}:${lastId}`;
    return undefined;
  }, [messages, selectedPeerKey, pendingOutboxVersion]);

  useEffect(() => {
    return subscribeOutboxStatus((snap) => {
      setOutboxStatus(snap);
      const prevQueued = prevChatQueuedRef.current;
      prevChatQueuedRef.current = snap.counts.chat;
      if (prevQueued > 0 && snap.counts.chat === 0 && snap.isOnline) {
        setPendingOutboxVersion((v) => v + 1);
        void loadSidebar();
        if (selectedPeerKey) void loadActiveConversation(selectedPeerKey);
      }
    });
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
        updatedAt?: string;
        unreadCount: number;
        kind?: 'direct' | 'group';
        groupId?: string;
        participantCount?: number;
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
        updatedAt: t.lastMessageAt,
        unreadCount: t.unreadCount || 0,
        kind: t.kind || 'direct',
        ...(t.groupId ? { groupId: t.groupId } : {}),
        ...(t.participantCount ? { participantCount: t.participantCount } : {}),
      });
    }

    for (const d of directory) {
      if (d.userKey === callerKey) continue;
      const existing = byKey.get(d.userKey);
      if (!existing) {
        byKey.set(d.userKey, {
          peerKey: d.userKey,
          peerName: d.operatorName,
          peerBio: d.bio,
          peerAvatarDataUrl: d.avatarDataUrl,
          updatedAt: d.updatedAt,
          unreadCount: 0,
        });
      } else {
        existing.updatedAt = d.updatedAt || existing.updatedAt;
      }
    }

    const q = searchTerm.trim().toLowerCase();
    return Array.from(byKey.values()).filter(
      (c) =>
        !q ||
        c.peerName.toLowerCase().includes(q) ||
        (c.peerBio || '').toLowerCase().includes(q) ||
        c.peerKey.toLowerCase().includes(q)
    );
  }, [threads, directory, callerKey, searchTerm]);

  const activePeer = contacts.find((c) => c.peerKey === selectedPeerKey) || null;

  const combinedMessages = useMemo(() => {
    if (!selectedPeerKey) return messages;
    const queuedForPeer = loadChatOfflineOutbox()
      .filter((q) => activePeer?.kind === 'group' ? q.groupId === activePeer.groupId : !q.groupId && q.recipientKey === selectedPeerKey)
      .filter((q) => !messages.some((m) => m.clientTempId === q.clientTempId))
      .map<InternalChatMessage>((q) => ({
        id: q.clientTempId,
        clientTempId: q.clientTempId,
        senderKey: callerKey || 'me',
        senderName: operatorProfile.name || (isEn ? 'Me' : 'أنا'),
        recipientKey: q.recipientKey,
        recipientName: q.recipientName,
        ...(q.groupId ? { groupId: q.groupId } : {}),
        text: q.text,
        createdAt: q.createdAt,
        status: 'pending',
      }));
    return [...messages, ...queuedForPeer];
  }, [messages, selectedPeerKey, callerKey, operatorProfile.name, pendingOutboxVersion, activePeer, isEn]);

  const loadOlderMessages = useCallback(async () => {
    if (!selectedPeerKey || !hasOlderMessages || !nextBeforeId || isLoadingOlder) return;
    const peerKey = selectedPeerKey;
    const conversationGeneration = conversationScopeRef.current.current();
    setIsLoadingOlder(true);
    try {
      const res = await fetchChatMessages(peerKey, {
        limit: 40,
        beforeId: nextBeforeId,
      });
      if (res.ok && conversationScopeRef.current.isCurrent(conversationGeneration)) {
        setMessages((prev) => prependCommunityMessagesIfCurrent(
          conversationScopeRef.current,
          conversationGeneration,
          prev,
          res.messages,
        ));
        setHasOlderMessages((current) => conversationScopeRef.current.updateIfCurrent(conversationGeneration, current, () => res.hasMore));
        setNextBeforeId((current) => conversationScopeRef.current.updateIfCurrent(conversationGeneration, current, () => res.nextBeforeId));
      }
    } finally {
      setIsLoadingOlder((current) => conversationScopeRef.current.updateIfCurrent(conversationGeneration, current, () => false));
    }
  }, [selectedPeerKey, hasOlderMessages, nextBeforeId, isLoadingOlder]);

  const handleSend = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedPeerKey || !activePeer || !draftText.trim() || isSending) return;
    const conversationGeneration = conversationScopeRef.current.current();
    const text = draftText.trim();
    setSendError(null);

    if (containsProfanity(text, 'chat')) {
      setSendError(
        isEn
          ? 'Message blocked by chat filter rules.'
          : 'تعذر الإرسال: تحتوي الرسالة على ألفاظ محظورة أو تحايل وفق قواعد فلتر المحادثات.'
      );
      return;
    }

    setIsSending(true);
    try {
      const res = await sendChatMessage({
        ...(activePeer.kind === 'group' && activePeer.groupId
          ? { groupId: activePeer.groupId, recipientName: activePeer.peerName }
          : { recipientKey: activePeer.peerKey, recipientName: activePeer.peerName }),
        text,
      });
      if (!conversationScopeRef.current.isCurrent(conversationGeneration)) return;
      if (res.ok && res.message) {
        playInteractionSound('message');
        setDraftText('');
        setMessages((prev) => appendCommunityMessageIfCurrent(
          conversationScopeRef.current,
          conversationGeneration,
          prev,
          res.message!,
        ));
        setLastSyncError(null, true);
        void loadSidebar();
        requestAnimationFrame(() => composerInputRef.current?.focus());
      } else if (res.queuedOffline) {
        playInteractionSound('pop');
        setDraftText('');
        setPendingOutboxVersion((v) => v + 1);
        if (res.error) {
          setSendError(
            toUserFacingError(
              res.error,
              isEn
                ? 'Offline: your message was saved in the outbox and will send when online.'
                : 'لا يوجد اتصال — تم حفظ الرسالة في الانتظار وستُرسل فور عودة الاتصال.',
              isEn
            )
          );
        }
      } else {
        setSendError(
          toUserFacingError(
            res.error,
            isEn ? 'Could not deliver message.' : 'تعذر إرسال الرسالة، حاول مجدداً.',
            isEn
          )
        );
      }
    } catch (err) {
      if (!conversationScopeRef.current.isCurrent(conversationGeneration)) return;
      setSendError(
        toUserFacingError(
          err,
          isEn ? 'Could not deliver message.' : 'تعذر إرسال الرسالة، حاول مجدداً.',
          isEn
        )
      );
    } finally {
      setIsSending((current) => conversationScopeRef.current.updateIfCurrent(conversationGeneration, current, () => false));
    }
  };

  const handleCreateGroup = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!groupTitleDraft.trim() || groupMemberKeys.length === 0 || creatingGroup) return;
    setCreatingGroup(true);
    setGroupCreateError(null);
    let result: Awaited<ReturnType<typeof createChatGroup>> | null = null;
    try {
      result = await createChatGroup({ title: groupTitleDraft.trim(), memberKeys: groupMemberKeys });
    } catch (err) {
      setGroupCreateError(
        toUserFacingError(err, isEn ? 'Could not create the group.' : 'تعذر إنشاء المجموعة.', isEn)
      );
      setCreatingGroup(false);
      return;
    }
    setCreatingGroup(false);
    if (!result.ok || !result.group) {
      setGroupCreateError(toUserFacingError(result.error, isEn ? 'Could not create the group.' : 'تعذر إنشاء المجموعة.', isEn));
      return;
    }
    setShowCreateGroup(false);
    setGroupTitleDraft('');
    setGroupMemberKeys([]);
    await loadSidebar();
    selectConversation(`group:${result.group.id}`);
  };

  const handleHideMessage = async (message: InternalChatMessage, scope: 'me' | 'everyone') => {
    if (!message.id || message.status === 'pending') return;
    const result = await hideChatMessage(message.id, scope);
    if (!result.ok) {
      setSendError(toUserFacingError(result.error, isEn ? 'Could not hide the message.' : 'تعذر إخفاء الرسالة.', isEn));
      return;
    }
    setMessages((prev) => prev.filter((item) => item.id !== message.id));
    void loadSidebar();
  };

  const offlineOutboxCount = useMemo(
    () => loadChatOfflineOutbox().length,
    [pendingOutboxVersion, messages]
  );

  return (
    <div
      data-testid="internal-chat-view"
      dir={isRtl ? 'rtl' : 'ltr'}
      className={`${embedded ? 'w-full' : 'max-w-5xl mx-auto'} glass-surface rounded-[1.75rem] overflow-hidden grid grid-cols-1 md:grid-cols-12 h-[min(78dvh,760px)] min-h-[480px] shadow-lg`}
    >
      {/* Messenger / WhatsApp Contacts List */}
      <aside
        data-testid="chat-contacts-sidebar"
        className={`md:col-span-4 min-h-0 border-b md:border-b-0 ${
          isRtl ? 'md:border-l' : 'md:border-r'
        } border-slate-200/75 dark:border-slate-800/80 flex flex-col bg-white/60 dark:bg-slate-900/50 ${
          selectedPeerKey ? 'hidden md:flex' : 'flex'
        }`}
      >
        <div className="p-3.5 sm:p-4 border-b border-slate-200/75 dark:border-slate-800/80 space-y-3 shrink-0">
          <div className="flex items-center justify-between gap-2">
            <div className="min-w-0">
              <h2 className="text-sm sm:text-base font-bold text-slate-900 dark:text-white flex items-center gap-2">
                <span className="w-7 h-7 rounded-xl bg-sky-500/15 text-sky-600 dark:text-sky-400 flex items-center justify-center shrink-0">
                  <MessagesSquare className="w-4 h-4" />
                </span>
                <span>{isEn ? 'Messages' : 'المحادثات'}</span>
              </h2>
              <p className="text-[11px] text-slate-500 dark:text-slate-400 truncate mt-0.5 flex items-center gap-1">
                <Phone className="w-3 h-3 shrink-0 text-sky-500" />
                <span>
                  {operatorProfile.name?.trim() || (isEn ? 'Operator' : 'المستخدم')}
                  {operatorProfile.phone?.trim() ? ` · ${operatorProfile.phone.trim()}` : ''}
                </span>
              </p>
            </div>

            {offlineOutboxCount > 0 ? (
              <span
                data-testid="chat-sync-status-badge"
                title={outboxStatus?.lastError || sendError ? toUserFacingError(outboxStatus?.lastError || sendError, isEn ? 'Weak connection — will sync later' : 'الاتصال ضعيف — سيُزامن لاحقاً', isEn) : undefined}
                className="text-[10px] font-semibold px-2 py-0.5 rounded-lg bg-amber-500/15 text-amber-700 dark:text-amber-300 font-mono-num shrink-0"
              >
                {offlineOutboxCount} {isEn ? 'queued' : 'بانتظار المزامنة'}
              </span>
            ) : outboxStatus && !outboxStatus.isOnline ? (
              <span
                data-testid="chat-sync-status-badge"
                className="inline-flex items-center gap-1 text-[10px] font-semibold text-amber-700 dark:text-amber-300 bg-amber-500/15 px-2 py-0.5 rounded-lg shrink-0"
              >
                <WifiOff className="w-3 h-3" />
                <span>{isEn ? 'Offline — will sync later' : 'غير متصل — سيُزامن لاحقاً'}</span>
              </span>
            ) : !outboxStatus?.isSyncing &&
              (outboxStatus?.status === 'error' || Boolean(listLoadError) || Boolean(sendError)) ? (
              <span
                data-testid="chat-sync-status-badge"
                title={outboxStatus?.lastError || listLoadError || sendError ? toUserFacingError(outboxStatus?.lastError || listLoadError || sendError, isEn ? 'Weak connection — will sync later' : 'الاتصال ضعيف — سيُزامن لاحقاً', isEn) : undefined}
                className="inline-flex items-center gap-1 text-[10px] font-semibold text-amber-700 dark:text-amber-300 bg-amber-500/15 px-2 py-0.5 rounded-lg shrink-0"
              >
                <AlertTriangle className="w-3 h-3" />
                <span>{isEn ? 'Weak connection — will sync later' : 'الاتصال ضعيف — سيُزامن لاحقاً'}</span>
              </span>
            ) : (
              <span
                data-testid="chat-sync-status-badge"
                title={isEn ? 'Synced with Operator Identity' : 'متزامن ومربوط بفلتر الحماية'}
                className="inline-flex items-center gap-1 text-[10px] font-semibold text-emerald-700 dark:text-emerald-300 bg-emerald-500/10 px-2 py-0.5 rounded-lg shrink-0"
              >
                <ShieldCheck className="w-3 h-3" />
                <span>
                  {outboxStatus?.isSyncing
                    ? isEn
                      ? 'Syncing'
                      : 'جاري المزامنة'
                    : isEn
                    ? 'Synced'
                    : 'متزامن'}
                </span>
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
              data-testid="chat-search-input"
              value={searchTerm}
              onChange={(e) => setSearchTerm(e.target.value)}
              placeholder={isEn ? 'Search or start new chat...' : 'ابحث بالاسم أو الصفة...'}
              className={`w-full rounded-xl border border-slate-200 dark:border-slate-700/80 bg-slate-100/80 dark:bg-slate-800/80 ${
                isRtl ? 'pr-8 pl-3' : 'pl-8 pr-3'
              } py-2 text-xs text-slate-900 dark:text-slate-100 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-sky-500/40 focus:bg-white dark:focus:bg-slate-800`}
            />
          </div>
          <button
            type="button"
            data-testid="chat-create-group-toggle"
            onClick={() => {
              setGroupCreateError(null);
              setShowCreateGroup((open) => !open);
            }}
            className="w-full inline-flex items-center justify-center gap-2 rounded-xl bg-sky-500/10 text-sky-700 dark:text-sky-300 px-3 py-2 text-xs font-bold hover:bg-sky-500/15"
          >
            <Plus className="w-4 h-4" />
            {isEn ? 'Create group' : 'إنشاء مجموعة'}
          </button>
          {showCreateGroup && (
            <form onSubmit={handleCreateGroup} data-testid="chat-create-group-form" className="rounded-xl border border-slate-200 dark:border-slate-700 p-3 space-y-2">
              <input
                dir="auto"
                value={groupTitleDraft}
                onChange={(e) => {
                  setGroupTitleDraft(e.target.value);
                  setGroupCreateError(null);
                }}
                maxLength={80}
                placeholder={isEn ? 'Group name' : 'اسم المجموعة'}
                aria-label={isEn ? 'Group name' : 'اسم المجموعة'}
                className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2 text-xs"
              />
              <p className="text-[10px] font-semibold text-slate-500">{isEn ? 'Select members' : 'اختر الأعضاء'}</p>
              <div className="max-h-28 overflow-y-auto space-y-1">
                {directory.filter((person) => person.userKey !== callerKey).map((person) => (
                  <label key={person.userKey} className="flex items-center gap-2 rounded-lg px-2 py-1 text-xs hover:bg-slate-100 dark:hover:bg-slate-800">
                    <input
                      type="checkbox"
                      checked={groupMemberKeys.includes(person.userKey)}
                      onChange={(e) => {
                        setGroupMemberKeys((prev) => e.target.checked ? [...new Set([...prev, person.userKey])] : prev.filter((key) => key !== person.userKey));
                        setGroupCreateError(null);
                      }}
                    />
                    <span dir="auto" className="truncate">{person.operatorName}</span>
                  </label>
                ))}
                {directory.filter((person) => person.userKey !== callerKey).length === 0 && (
                  <p className="text-[10px] text-slate-400">{isEn ? 'No approved members found.' : 'لا يوجد أعضاء معتمدون لإضافتهم.'}</p>
                )}
              </div>
              {groupCreateError && (
                <div
                  role="alert"
                  data-testid="chat-create-group-error"
                  aria-live="polite"
                  className="rounded-lg border border-rose-300 dark:border-rose-800 bg-rose-50 dark:bg-rose-950/70 px-2.5 py-2 text-[11px] font-semibold text-rose-800 dark:text-rose-200 flex items-start gap-2 min-w-0"
                >
                  <AlertTriangle className="w-3.5 h-3.5 shrink-0 text-rose-600 dark:text-rose-400" />
                  <span className="min-w-0 break-words [overflow-wrap:anywhere]">{groupCreateError}</span>
                </div>
              )}
              <button type="submit" disabled={creatingGroup || !groupTitleDraft.trim() || groupMemberKeys.length === 0} className="w-full rounded-lg community-gradient px-3 py-2 text-xs font-bold text-white disabled:opacity-50">
                {creatingGroup ? (isEn ? 'Creating…' : 'جارٍ الإنشاء…') : isEn ? 'Create group' : 'إنشاء المجموعة'}
              </button>
            </form>
          )}
        </div>

        <div className="flex-1 overflow-y-auto divide-y divide-slate-200/45 dark:divide-slate-800/60">
          {listLoadError && (
            <div
              role="alert"
              data-testid="chat-list-error-alert"
              className="m-2.5 rounded-xl border border-rose-300 dark:border-rose-800 bg-rose-50 dark:bg-rose-950/70 px-3 py-2 text-[11px] font-semibold text-rose-800 dark:text-rose-200 flex items-center gap-2 min-w-0 max-w-full overflow-hidden"
            >
              <AlertTriangle className="w-3.5 h-3.5 shrink-0 text-rose-600 dark:text-rose-400" />
              <span className="min-w-0 break-words [overflow-wrap:anywhere]">{listLoadError}</span>
            </div>
          )}
          {isLoadingList ? (
            <div className="p-6 text-center text-xs text-slate-400 flex items-center justify-center gap-2">
              <Loader2 className="w-4 h-4 animate-spin" />
              <span>{isEn ? 'Loading chats...' : 'جاري تحميل المحادثات...'}</span>
            </div>
          ) : contacts.length === 0 ? (
            <div className="p-6 text-center text-xs text-slate-500 dark:text-slate-400 space-y-1.5">
              <p className="font-semibold">
                {isEn ? 'No colleagues available yet' : 'لا يوجد جهات اتصال أخرى بعد'}
              </p>
              <p className="text-[11px] opacity-80">
                {isEn
                  ? 'Teammates appear here as soon as they sync or update their profile.'
                  : 'يظهر الزملاء هنا تلقائياً فور مزامنتهم بالاسم ورقم التليفون.'}
              </p>
            </div>
          ) : (
            contacts.map((c) => {
              const isSelected = c.peerKey === selectedPeerKey;
              const onlineDot = isRecentlyActive(c.updatedAt);
              const timeStr = formatThreadTimeLabel(c.lastMessageAt, isEn);
              return (
                <button
                  key={c.peerKey}
                  type="button"
                  data-testid={`chat-contact-${c.peerKey}`}
                  onClick={() => selectConversation(c.peerKey)}
                  className={`w-full text-start px-3.5 py-3 flex items-center gap-3 transition-colors cursor-pointer ${
                    isSelected
                      ? 'bg-sky-500/12 dark:bg-sky-500/15'
                      : 'hover:bg-slate-100/80 dark:hover:bg-slate-800/55'
                  }`}
                >
                  <div className="relative shrink-0">
                    {c.peerAvatarDataUrl ? (
                      <img loading="lazy" decoding="async"
                        src={c.peerAvatarDataUrl}
                        alt={c.peerName}
                        className="w-11 h-11 rounded-full object-cover border border-white/50 dark:border-slate-700"
                      />
                    ) : (
                      <div className="w-11 h-11 rounded-full bg-gradient-to-br from-sky-500 via-indigo-500 to-violet-500 text-white flex items-center justify-center text-xs font-bold shadow-xs">
                        {c.kind === 'group' ? <Users className="w-5 h-5" /> : getInitials(c.peerName)}
                      </div>
                    )}
                    {c.kind !== 'group' && <span
                      title={onlineDot ? (isEn ? 'Recently active' : 'نشط مؤخراً') : (isEn ? 'Available' : 'متاح')}
                      className={`absolute bottom-0 ${isRtl ? 'left-0' : 'right-0'} w-3 h-3 rounded-full border-2 border-white dark:border-slate-900 ${
                        onlineDot ? 'bg-emerald-500' : 'bg-slate-400'
                      }`}
                    />}
                  </div>

                  <div className="min-w-0 flex-1">
                    <div className="flex items-center justify-between gap-1.5">
                      <span dir="auto" className="text-xs sm:text-[13px] font-bold text-slate-900 dark:text-white truncate">
                        {c.peerName}
                      </span>
                      <span className="text-[10px] font-mono-num text-slate-400 dark:text-slate-500 shrink-0">
                        {timeStr}
                      </span>
                    </div>
                    <div className="flex items-center justify-between gap-2 mt-0.5">
                      <p dir="auto" className="text-[11px] text-slate-500 dark:text-slate-400 truncate">
                        {c.lastMessageText || (c.kind === 'group'
                          ? `${c.participantCount || 0} ${isEn ? 'members' : 'أعضاء'}`
                          : formatPeerRoleOrPhoneHint(c.peerKey, c.peerBio, isEn))}
                      </p>
                      {c.unreadCount > 0 && (
                        <span className="min-w-[19px] h-[19px] px-1 rounded-full community-gradient text-white text-[10px] font-bold flex items-center justify-center font-mono-num shrink-0">
                          {c.unreadCount}
                        </span>
                      )}
                    </div>
                  </div>
                </button>
              );
            })
          )}
        </div>
      </aside>

      {/* Active WhatsApp/Messenger Conversation Area */}
      <section
        data-testid="chat-conversation-panel"
        className={`md:col-span-8 min-h-0 flex flex-col bg-sky-500/5 dark:bg-slate-950/40 ${
          selectedPeerKey ? 'flex' : 'hidden md:flex'
        }`}
      >
        {!activePeer ? (
          <div className="flex-1 flex flex-col items-center justify-center text-center p-6 text-slate-500 dark:text-slate-400 space-y-2.5">
            <div className="w-14 h-14 rounded-2xl bg-sky-500/10 text-sky-600 dark:text-sky-400 flex items-center justify-center">
              <MessagesSquare className="w-7 h-7" />
            </div>
            <p className="text-sm font-bold text-slate-800 dark:text-slate-200">
              {isEn ? 'Select a conversation to start messaging' : 'اختر محادثة من القائمة للبدء فوراً'}
            </p>
            <p className="text-xs max-w-sm leading-relaxed">
              {isEn
                ? 'Private team chat synced by your operator name and phone with automatic profanity screening.'
                : 'محادثات ثنائية آمنة ومربوطة بهوية الاسم ورقم التليفون مع فحص تلقائي لمنع أي ألفاظ مسيئة.'}
            </p>
          </div>
        ) : (
          <>
            {/* Conversation Header */}
            <div className="px-4 py-3 bg-white/90 dark:bg-slate-900/90 backdrop-blur-md border-b border-slate-200/80 dark:border-slate-800 flex items-center gap-3 shrink-0">
              <button
                type="button"
                data-testid="chat-mobile-back-btn"
                onClick={() => selectConversation(null)}
                className="md:hidden p-1.5 rounded-lg hover:bg-slate-200/70 dark:hover:bg-slate-800 cursor-pointer"
                aria-label={isEn ? 'Back to chats' : 'رجوع للقائمة'}
              >
                {isRtl ? <ArrowRight className="w-4 h-4" /> : <ArrowLeft className="w-4 h-4" />}
              </button>

              <div className="relative shrink-0">
                {activePeer.peerAvatarDataUrl ? (
                  <img loading="lazy" decoding="async"
                    src={activePeer.peerAvatarDataUrl}
                    alt={activePeer.peerName}
                    className="w-10 h-10 rounded-full object-cover border border-white/50 dark:border-slate-700"
                  />
                ) : (
                  <div className="w-10 h-10 rounded-full bg-gradient-to-br from-sky-500 via-indigo-500 to-violet-500 text-white flex items-center justify-center text-xs font-bold">
                    {activePeer.kind === 'group' ? <Users className="w-5 h-5" /> : getInitials(activePeer.peerName)}
                  </div>
                )}
                {activePeer.kind !== 'group' && <span
                  className={`absolute bottom-0 ${isRtl ? 'left-0' : 'right-0'} w-2.5 h-2.5 rounded-full border-2 border-white dark:border-slate-900 ${
                    isRecentlyActive(activePeer.updatedAt) ? 'bg-emerald-500' : 'bg-slate-400'
                  }`}
                />}
              </div>

              <div className="min-w-0 flex-1">
                <h3 dir="auto" className="text-xs sm:text-sm font-bold text-slate-900 dark:text-white truncate">
                  {activePeer.peerName}
                </h3>
                <p dir="auto" className="text-[11px] text-sky-700 dark:text-sky-400 truncate">
                  {activePeer.kind === 'group'
                    ? `${activePeer.participantCount || 0} ${isEn ? 'members' : 'أعضاء'}`
                    : isRecentlyActive(activePeer.updatedAt)
                    ? isEn
                      ? 'Active recently'
                      : 'نشط الآن'
                    : formatPeerRoleOrPhoneHint(activePeer.peerKey, activePeer.peerBio, isEn)}
                </p>
              </div>

              {isSending ? (
                <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-sky-600 dark:text-sky-400 shrink-0">
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  <span>{isEn ? 'Sending...' : 'جاري الإرسال'}</span>
                </span>
              ) : typeof navigator !== 'undefined' && navigator.onLine === false ? (
                <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-amber-600 dark:text-amber-400 shrink-0">
                  <WifiOff className="w-3.5 h-3.5" />
                  <span>{isEn ? 'Queued Offline' : 'في الانتظار'}</span>
                </span>
              ) : null}
            </div>

            {/* Message Bubbles Stream with Date Dividers */}
            <div
              className="flex-1 min-h-0 overflow-y-auto px-3.5 sm:px-5 py-4 space-y-2.5"
              onScroll={(e) => {
                if (e.currentTarget.scrollTop < 80) void loadOlderMessages();
              }}
            >
              {hasOlderMessages && (
                <div className="flex justify-center pb-1">
                  <button
                    type="button"
                    data-testid="chat-load-older-btn"
                    onClick={() => void loadOlderMessages()}
                    disabled={isLoadingOlder}
                    className="glass-subtle inline-flex items-center gap-1.5 rounded-full px-3.5 py-1.5 text-[11px] font-bold text-slate-600 dark:text-slate-300 disabled:opacity-60"
                  >
                    {isLoadingOlder && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
                    {isEn ? 'Load older messages' : 'تحميل الرسائل الأقدم'}
                  </button>
                </div>
              )}
              {isLoadingChat && combinedMessages.length === 0 ? (
                <div className="py-10 text-center text-xs text-slate-400">
                  <Loader2 className="w-4 h-4 animate-spin inline mr-1" />
                  {isEn ? 'Loading messages...' : 'جاري تحميل المحادثة...'}
                </div>
              ) : combinedMessages.length === 0 ? (
                <div className="py-12 text-center text-xs text-slate-500 dark:text-slate-400">
                  {isEn ? 'Send a greeting to start the conversation!' : 'أرسل أول رسالة لبدء المحادثة الآن'}
                </div>
              ) : (
                combinedMessages.map((msg, idx) => {
                  const isMine = msg.senderKey === callerKey || msg.status === 'pending';
                  const prevMsg = idx > 0 ? combinedMessages[idx - 1] : null;
                  const currDay = new Date(msg.createdAt).toDateString();
                  const prevDay = prevMsg ? new Date(prevMsg.createdAt).toDateString() : '';
                  const showDateDivider = idx === 0 || currDay !== prevDay;

                  return (
                    <React.Fragment key={msg.id}>
                      {showDateDivider && (
                        <div className="flex justify-center my-2">
                          <span className="rounded-lg bg-slate-200/80 dark:bg-slate-800/90 px-3 py-1 text-[10px] font-bold text-slate-600 dark:text-slate-300">
                            {formatDayDividerLabel(msg.createdAt, isEn)}
                          </span>
                        </div>
                      )}
                      <div
                        data-testid={isMine ? 'chat-bubble-mine' : 'chat-bubble-peer'}
                        className={`flex ${isMine ? 'justify-end' : 'justify-start'}`}
                      >
                        <div
                          className={`max-w-[82%] sm:max-w-[74%] rounded-2xl px-3.5 py-2 text-xs sm:text-[13px] leading-relaxed shadow-xs ${
                            isMine
                              ? 'community-gradient text-white rounded-be-none'
                              : 'bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100 border border-slate-200/80 dark:border-slate-700/80 rounded-bs-none'
                          }`}
                        >
                          {msg.groupId && (
                            <p className={`mb-1 text-[10px] font-bold ${isMine ? 'text-sky-100/90' : 'text-sky-700 dark:text-sky-300'}`}>
                              {msg.senderName}
                            </p>
                          )}
                          <p dir="auto" className="whitespace-pre-line break-words">{msg.text}</p>
                          <div
                            className={`mt-1 flex items-center justify-end gap-1 text-[10px] font-mono-num ${
                              isMine ? 'text-sky-100/90' : 'text-slate-400 dark:text-slate-400'
                            }`}
                          >
                            <span>
                              {new Date(msg.createdAt).toLocaleTimeString(
                                isEn ? 'en-US' : 'ar-SA',
                                { hour: '2-digit', minute: '2-digit' }
                              )}
                            </span>
                            {isMine && (
                              msg.status === 'pending' ? (
                                <Clock className="w-3 h-3 text-amber-200" aria-label={isEn ? 'Pending' : 'قيد الإرسال'} />
                              ) : msg.status === 'read' ? (
                                <CheckCheck className="w-3.5 h-3.5 text-sky-300" aria-label={isEn ? 'Read' : 'مقروءة'} />
                              ) : (
                                <Check className="w-3.5 h-3.5 text-sky-100" aria-label={isEn ? 'Sent' : 'مُرسلة'} />
                              )
                            )}
                          </div>
                          {msg.status !== 'pending' && (
                            <div className={`mt-1 flex items-center gap-2 text-[9px] ${isMine ? 'text-sky-100/80' : 'text-slate-400'}`}>
                              <button type="button" data-testid={`chat-hide-me-${msg.id}`} onClick={() => void handleHideMessage(msg, 'me')} className="underline underline-offset-2">
                                {isEn ? 'Hide for me' : 'حذف لديّ'}
                              </button>
                              {isMine && (
                                <button type="button" data-testid={`chat-hide-everyone-${msg.id}`} onClick={() => void handleHideMessage(msg, 'everyone')} className="underline underline-offset-2">
                                  {isEn ? 'Hide for everyone' : 'حذف لدى الجميع'}
                                </button>
                              )}
                            </div>
                          )}
                        </div>
                      </div>
                    </React.Fragment>
                  );
                })
              )}
              <div ref={messagesBottomRef} />
            </div>

            {/* Profanity / Delivery Error Alert Bar */}
            {sendError && (
              <div
                role="alert"
                data-testid="chat-send-error-alert"
                className="mx-3 mb-2 rounded-xl border border-rose-300 dark:border-rose-800 bg-rose-50 dark:bg-rose-950/70 px-3 py-2 text-xs font-semibold text-rose-800 dark:text-rose-200 flex items-center justify-between gap-2 shrink-0 min-w-0 max-w-full overflow-hidden"
              >
                <div className="flex items-center gap-2 min-w-0">
                  <AlertTriangle className="w-4 h-4 shrink-0 text-rose-600 dark:text-rose-400" />
                  <span className="min-w-0 break-words [overflow-wrap:anywhere]">{sendError}</span>
                </div>
                <button
                  type="button"
                  onClick={() => setSendError(null)}
                  aria-label={isEn ? 'Close alert' : 'إغلاق التنبيه'}
                  className="p-1 rounded hover:bg-rose-200/60 dark:hover:bg-rose-900/60 shrink-0"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              </div>
            )}

            {/* Sticky Bottom Messenger/WhatsApp Composer */}
            <form
              onSubmit={handleSend}
              className="sticky bottom-0 z-10 px-3 py-2.5 pb-[max(0.625rem,env(safe-area-inset-bottom))] border-t border-slate-200/80 dark:border-slate-800 bg-white/95 dark:bg-slate-900/95 backdrop-blur-md flex items-center gap-2 shrink-0"
            >
              <input
                ref={composerInputRef}
                type="text"
                data-testid="chat-composer-input"
                value={draftText}
                onChange={(e) => {
                  setDraftText(e.target.value);
                  if (sendError) setSendError(null);
                }}
                placeholder={isEn ? 'Type a message...' : 'اكتب رسالة...'}
                dir="auto"
                className="flex-1 min-h-[42px] rounded-2xl border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 px-4 py-2 text-xs sm:text-sm text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-sky-500/40"
              />
              <button
                type="submit"
                data-testid="chat-send-btn"
                disabled={isSending || !draftText.trim()}
                aria-label={isEn ? 'Send message' : 'إرسال الرسالة'}
                className="w-11 h-11 rounded-2xl community-gradient text-white hover:brightness-110 flex items-center justify-center shrink-0 disabled:opacity-45 transition-colors shadow-xs cursor-pointer"
              >
                {isSending ? (
                  <Loader2 className="w-4.5 h-4.5 animate-spin" />
                ) : (
                  <Send className={`w-4.5 h-4.5 ${!isRtl ? 'rotate-180' : ''}`} />
                )}
              </button>
            </form>
          </>
        )}
      </section>
    </div>
  );
};
