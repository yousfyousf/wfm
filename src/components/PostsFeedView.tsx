import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Clock,
  Edit3,
  ImagePlus,
  Loader2,
  MessageSquarePlus,
  RefreshCw,
  Search,
  Send,
  Trash2,
  WifiOff,
  X,
  Check,
  AlertCircle,
  Pin,
} from 'lucide-react';
import { OperatorProfile } from '../utils/operatorProfile';
import {
  compressImageFileToDataUrl,
  createSocialPost,
  createPostComment,
  deletePostComment,
  deleteSocialPost,
  fetchOwnSocialProfile,
  fetchPostComments,
  fetchPostsFeed,
  flushPostsOfflineOutbox,
  loadPostsOfflineOutbox,
  SocialPostComment,
  SocialPostItem,
  updateSocialPost,
} from '../utils/socialClient';
import { containsProfanity } from '../utils/profanityFilter';
import { getOrCreateDeviceId } from '../utils/telemetrySync';
import { toUserFacingError } from '../utils/userFacingError';
import { useLanguage } from '../utils/i18n';
import {
  setLastSyncError,
  subscribeOutboxStatus,
  type OutboxStatusSnapshot,
} from '../utils/outboxQueue';
import { BrandLogoIcon } from './BrandLogoIcon';

interface PostsFeedViewProps {
  operatorProfile: OperatorProfile;
  isOwner: boolean;
}

function getInitials(name: string): string {
  const parts = (name || '').trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return '؟';
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return `${parts[0][0] || ''}${parts[1][0] || ''}`.toUpperCase();
}

function formatRelativeTime(iso: string, lang: 'ar' | 'en'): string {
  const dt = new Date(iso);
  if (Number.isNaN(dt.getTime())) return iso;
  const diffSec = Math.floor((Date.now() - dt.getTime()) / 1000);
  if (diffSec < 60) return lang === 'en' ? 'Just now' : 'الآن';
  const diffMin = Math.floor(diffSec / 60);
  if (diffMin < 60) return lang === 'en' ? `${diffMin}m ago` : `منذ ${diffMin} دقيقة`;
  const diffHrs = Math.floor(diffMin / 60);
  if (diffHrs < 24) return lang === 'en' ? `${diffHrs}h ago` : `منذ ${diffHrs} ساعة`;
  return dt.toLocaleDateString(lang === 'en' ? 'en-US' : 'ar-SA', {
    year: 'numeric',
    month: 'short',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}

export const PostsFeedView: React.FC<PostsFeedViewProps> = ({ operatorProfile, isOwner }) => {
  const { language, isRtl } = useLanguage();
  const isEn = language === 'en';
  const fileInputRef = useRef<HTMLInputElement>(null);
  const myDeviceId = getOrCreateDeviceId();

  const [myUserKey, setMyUserKey] = useState<string>('');
  const [posts, setPosts] = useState<SocialPostItem[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const [postText, setPostText] = useState('');
  const [postImage, setPostImage] = useState<string | undefined>(undefined);
  const [isCompressingImg, setIsCompressingImg] = useState(false);
  const [isPublishing, setIsPublishing] = useState(false);

  const [editingPostId, setEditingPostId] = useState<string | null>(null);
  const [editDraftText, setEditDraftText] = useState('');
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [deletingPostId, setDeletingPostId] = useState<string | null>(null);
  const [searchQuery, setSearchQuery] = useState('');
  const [lightboxImage, setLightboxImage] = useState<string | null>(null);
  const [queuedNotice, setQueuedNotice] = useState<string | null>(null);
  const [outboxVersion, setOutboxVersion] = useState(0);
  const [outboxStatus, setOutboxStatus] = useState<OutboxStatusSnapshot | null>(null);
  const prevPostsQueuedRef = useRef<number>(loadPostsOfflineOutbox().length);
  const publishLockRef = useRef(false);

  const loadFeed = useCallback(async () => {
    setIsLoading(true);
    setErrorMsg(null);
    try {
      const flushed = await flushPostsOfflineOutbox();
      if (flushed > 0) {
        setOutboxVersion((v) => v + 1);
      }
      const [feedRes, meRes] = await Promise.all([fetchPostsFeed(), fetchOwnSocialProfile()]);
      if (meRes.ok && meRes.profile?.userKey) {
        setMyUserKey(meRes.profile.userKey);
      }
      if (feedRes.ok) {
        setPosts(feedRes.posts);
        setLastSyncError(null, true);
      } else if (loadPostsOfflineOutbox().length === 0) {
        const shownErr = toUserFacingError(
          feedRes.error,
          isEn ? 'Failed to load posts feed.' : 'تعذر تحميل البوستات الآن.',
          isEn
        );
        setErrorMsg(shownErr);
        setLastSyncError(shownErr, true);
      }
    } catch (err) {
      const shownErr = toUserFacingError(
        err,
        isEn ? 'Failed to load posts feed.' : 'تعذر تحميل البوستات الآن.',
        isEn
      );
      setErrorMsg(shownErr);
      setLastSyncError(shownErr, true);
    } finally {
      setIsLoading(false);
    }
  }, [isEn]);

  useEffect(() => {
    void loadFeed();
  }, [loadFeed]);

  // Live sync: silently refresh the feed so other users' posts and owner
  // deletions appear without a manual reload/update.
  useEffect(() => {
    const timer = window.setInterval(() => {
      if (document.visibilityState !== 'visible') return;
      void fetchPostsFeed().then((res) => {
        if (res.ok) setPosts(res.posts);
      }).catch(() => undefined);
    }, 15_000);
    return () => window.clearInterval(timer);
  }, []);

  useEffect(() => {
    return subscribeOutboxStatus((snap) => {
      setOutboxStatus(snap);
      const prevQueued = prevPostsQueuedRef.current;
      prevPostsQueuedRef.current = snap.counts.posts;
      if (prevQueued > 0 && snap.counts.posts === 0 && snap.isOnline) {
        setQueuedNotice(null);
        setOutboxVersion((v) => v + 1);
        void loadFeed();
      }
    });
  }, [loadFeed]);

  const handleImagePick = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setIsCompressingImg(true);
    setErrorMsg(null);
    try {
      const compressed = await compressImageFileToDataUrl(file, {
        maxSide: 960,
        maxDataUrlLength: 170_000,
        quality: 0.78,
      });
      setPostImage(compressed);
    } catch (err) {
      setErrorMsg(
        toUserFacingError(err, isEn ? 'Could not attach image.' : 'تعذر إرفاق الصورة.', isEn)
      );
    } finally {
      setIsCompressingImg(false);
    }
  };

  const handlePublishPost = async (e: React.FormEvent) => {
    e.preventDefault();
    if (publishLockRef.current || isPublishing) return;
    const trimmed = postText.trim();
    if (!trimmed && !postImage) return;
    setErrorMsg(null);
    setQueuedNotice(null);

    if (trimmed && containsProfanity(trimmed, 'posts')) {
      setErrorMsg(
        isEn
          ? 'Post blocked by Posts filter rules.'
          : 'تعذر النشر: يحتوي البوست على كلمات محظورة أو غير لائقة وفق فلتر البوستات.'
      );
      return;
    }

    publishLockRef.current = true;
    setIsPublishing(true);
    try {
      const res = await createSocialPost({
        text: trimmed,
        imageDataUrl: postImage,
      });
      if (res.ok && res.post) {
        setPosts((prev) => [res.post!, ...prev.filter((p) => p.id !== res.post!.id)]);
        setPostText('');
        setPostImage(undefined);
        setLastSyncError(null, true);
      } else if (res.queuedOffline) {
        setPostText('');
        setPostImage(undefined);
        setOutboxVersion((v) => v + 1);
        setQueuedNotice(
          toUserFacingError(
            res.error,
            isEn
              ? 'Offline: your post was saved in the outbox and will publish automatically when online.'
              : 'لا يوجد اتصال — تم حفظ البوست في الطابور وسيُنشر تلقائياً فور عودة الإنترنت.',
            isEn
          )
        );
      } else {
        setErrorMsg(
          toUserFacingError(res.error, isEn ? 'Could not publish post.' : 'تعذر نشر البوست.', isEn)
        );
      }
    } catch (err) {
      setErrorMsg(
        toUserFacingError(err, isEn ? 'Could not publish post.' : 'تعذر نشر البوست.', isEn)
      );
    } finally {
      publishLockRef.current = false;
      setIsPublishing(false);
    }
  };

  const handleSaveEdit = async (postId: string) => {
    const trimmed = editDraftText.trim();
    if (!trimmed) return;
    if (containsProfanity(trimmed, 'posts')) {
      setErrorMsg(
        isEn
          ? 'Edit blocked by Posts filter rules.'
          : 'تعذر حفظ التعديل: النص يحتوي على كلمات محظورة وفق فلتر البوستات.'
      );
      return;
    }
    try {
      const res = await updateSocialPost(postId, { text: trimmed });
      if (res.ok && res.post) {
        setPosts((prev) => prev.map((p) => (p.id === postId ? res.post! : p)));
        setEditingPostId(null);
        setEditDraftText('');
      } else {
        setErrorMsg(
          toUserFacingError(res.error, isEn ? 'Could not update post.' : 'تعذر تعديل البوست.', isEn)
        );
      }
    } catch (err) {
      setErrorMsg(
        toUserFacingError(err, isEn ? 'Could not update post.' : 'تعذر تعديل البوست.', isEn)
      );
    }
  };

  const handleDeletePost = async (postId: string) => {
    if (deletingPostId === postId) return;
    setDeletingPostId(postId);
    try {
      const res = await deleteSocialPost(postId);
      if (res.ok) {
        setPosts((prev) => prev.filter((p) => p.id !== postId));
        setCommentsByPost((prev) => {
          const next = { ...prev };
          delete next[postId];
          return next;
        });
        setConfirmDeleteId(null);
      } else {
        setErrorMsg(
          toUserFacingError(res.error, isEn ? 'Could not delete post.' : 'تعذر حذف البوست.', isEn)
        );
      }
    } catch (err) {
      setErrorMsg(
        toUserFacingError(err, isEn ? 'Could not delete post.' : 'تعذر حذف البوست.', isEn)
      );
    } finally {
      setDeletingPostId(null);
    }
  };

  const canManagePost = (post: SocialPostItem) => {
    // Welcome/pinned/admin posts: owner only, even if isPinned is missing in
    // older stored data. Edit affordance must never show to normal users
    // for someone else's post (server also enforces 403).
    if (post.isPinned || post.authorKey === 'system_admin' || post.id === 'post_system_welcome_pinned_v1') return isOwner;
    return (
      isOwner ||
      Boolean(myUserKey && post.authorKey === myUserKey) ||
      Boolean(myDeviceId && post.authorDeviceId && post.authorDeviceId === myDeviceId)
    );
  };

  // ---------------- Post Comments (تعليقات البوستات) ----------------
  const [commentsByPost, setCommentsByPost] = useState<Record<string, SocialPostComment[]>>({});
  const [loadingCommentsPostId, setLoadingCommentsPostId] = useState<string | null>(null);
  const [expandedCommentsPostId, setExpandedCommentsPostId] = useState<string | null>(null);
  const [commentDrafts, setCommentDrafts] = useState<Record<string, string>>({});
  const [submittingCommentPostId, setSubmittingCommentPostId] = useState<string | null>(null);
  const [deletingCommentId, setDeletingCommentId] = useState<string | null>(null);
  const [queuedCommentNotice, setQueuedCommentNotice] = useState<string | null>(null);

  const loadCommentsForPost = useCallback(
    async (postId: string) => {
      setLoadingCommentsPostId(postId);
      try {
        const res = await fetchPostComments(postId);
        if (res.ok) {
          setCommentsByPost((prev) => ({ ...prev, [postId]: res.comments }));
        }
      } finally {
        setLoadingCommentsPostId(null);
      }
    },
    []
  );

  const toggleComments = (postId: string) => {
    const next = expandedCommentsPostId === postId ? null : postId;
    setExpandedCommentsPostId(next);
    setQueuedCommentNotice(null);
    if (next && !commentsByPost[postId]) {
      void loadCommentsForPost(postId);
    }
  };

  const handleSubmitComment = async (postId: string) => {
    const text = (commentDrafts[postId] || '').trim();
    if (!text || submittingCommentPostId === postId) return;
    setSubmittingCommentPostId(postId);
    setQueuedCommentNotice(null);
    try {
      const res = await createPostComment(postId, text);
      if (res.queuedOffline) {
        setQueuedCommentNotice(
          toUserFacingError(
            res.error,
            isEn ? 'Comment queued offline.' : 'تم حفظ التعليق في صندوق الانتظار.',
            isEn
          )
        );
      } else if (res.ok && res.comment) {
        const saved = res.comment;
        setCommentsByPost((prev) => ({
          ...prev,
          [postId]: [...(prev[postId] || []), saved],
        }));
        setCommentDrafts((prev) => ({ ...prev, [postId]: '' }));
      } else {
        setQueuedCommentNotice(
          toUserFacingError(
            res.error,
            isEn ? 'Could not send comment.' : 'تعذر إرسال التعليق.',
            isEn
          )
        );
      }
    } finally {
      setSubmittingCommentPostId(null);
    }
  };

  const handleDeleteComment = async (postId: string, commentId: string) => {
    if (deletingCommentId === commentId) return;
    setDeletingCommentId(commentId);
    try {
      const res = await deletePostComment(postId, commentId);
      if (res.ok) {
        setCommentsByPost((prev) => ({
          ...prev,
          [postId]: (prev[postId] || []).filter((c) => c.id !== commentId),
        }));
      }
    } finally {
      setDeletingCommentId(null);
    }
  };

  const filteredPosts = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    const list = !q
      ? posts
      : posts.filter(
          (p) =>
            p.authorName.toLowerCase().includes(q) ||
            (p.authorBio || '').toLowerCase().includes(q) ||
            (p.text || '').toLowerCase().includes(q)
        );
    return [...list].sort((a, b) => {
      if (Boolean(a.isPinned) !== Boolean(b.isPinned)) {
        return a.isPinned ? -1 : 1;
      }
      return 0;
    });
  }, [posts, searchQuery]);

  return (
    <div dir={isRtl ? 'rtl' : 'ltr'} className="max-w-3xl mx-auto space-y-5">
      {/* Composer Card */}
      <div className="glass-surface rounded-3xl p-4 sm:p-5 space-y-3.5">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2.5">
            <div className="w-9 h-9 rounded-xl accent-btn text-white flex items-center justify-center text-xs font-bold">
              {getInitials(operatorProfile.name)}
            </div>
            <div>
              <h2 className="text-sm font-bold text-slate-900 dark:text-white flex items-center gap-1.5">
                <MessageSquarePlus className="w-4 h-4 text-sky-500" />
                <span>{isEn ? 'Share a Team Update' : 'نشر بوست أو تحديث ميداني'}</span>
              </h2>
              <p className="text-[11px] text-slate-500 dark:text-slate-400">
                {operatorProfile.name || (isEn ? 'Team Member' : 'مشغل ميداني')}
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            {(() => {
              const isOnlineNow = outboxStatus ? outboxStatus.isOnline : true;
              const postsQueued = outboxStatus?.counts.posts || 0;
              const isSyncingNow = Boolean(outboxStatus?.isSyncing);
              const badgeError = outboxStatus?.lastError || errorMsg;
              const hasSyncError = Boolean(
                isOnlineNow &&
                  !isSyncingNow &&
                  postsQueued === 0 &&
                  (outboxStatus?.status === 'error' || badgeError)
              );
              return (
                <span
                  data-testid="posts-sync-status-badge"
                  title={badgeError ? toUserFacingError(badgeError, isEn ? 'Sync error' : 'تعذرت المزامنة', isEn) : undefined}
                  className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-xl text-[11px] font-semibold font-mono-num ${
                    !isOnlineNow
                      ? 'bg-rose-500/15 text-rose-700 dark:text-rose-300'
                      : postsQueued > 0
                      ? 'bg-amber-500/15 text-amber-700 dark:text-amber-300'
                      : isSyncingNow
                      ? 'bg-sky-500/15 text-sky-700 dark:text-sky-300'
                      : hasSyncError
                      ? 'bg-rose-500/15 text-rose-700 dark:text-rose-300'
                      : 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300'
                  }`}
                >
                  <span
                    className={`w-1.5 h-1.5 rounded-full ${
                      !isOnlineNow
                        ? 'bg-rose-500'
                        : postsQueued > 0
                        ? 'bg-amber-500'
                        : isSyncingNow
                        ? 'bg-sky-500 animate-pulse'
                        : hasSyncError
                        ? 'bg-rose-500'
                        : 'bg-emerald-500'
                    }`}
                  />
                  <span>
                    {!isOnlineNow
                      ? isEn
                        ? 'Offline'
                        : 'محلي'
                      : postsQueued > 0
                      ? `${postsQueued} ${isEn ? 'queued' : 'بانتظار المزامنة'}`
                      : isSyncingNow
                      ? isEn
                        ? 'Syncing'
                        : 'جاري المزامنة'
                      : hasSyncError
                      ? isEn
                        ? 'Sync error'
                        : 'تعذرت المزامنة'
                      : isEn
                      ? 'Synced'
                      : 'متزامن'}
                  </span>
                </span>
              );
            })()}
            <button
              type="button"
              onClick={() => void loadFeed()}
              disabled={isLoading}
              className="p-2 rounded-xl glass-subtle text-slate-600 dark:text-slate-300 hover:brightness-95 transition-all"
              title={isEn ? 'Refresh feed' : 'تحديث البوستات'}
            >
              <RefreshCw className={`w-4 h-4 ${isLoading ? 'animate-spin' : ''}`} />
            </button>
          </div>
        </div>

        <form onSubmit={handlePublishPost} className="space-y-3">
          <textarea
            rows={3}
            maxLength={1500}
            value={postText}
            onChange={(e) => setPostText(e.target.value)}
            placeholder={
              isEn
                ? 'Write a field update, note, or milestone...'
                : 'اكتب خبراً، ملاحظة ميدانية، أو إنجازاً لمشاركته مع الفريق...'
            }
            className="w-full rounded-2xl border border-slate-300/80 dark:border-slate-700 bg-white/80 dark:bg-slate-900/70 p-3 text-xs text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-sky-500 resize-none"
          />

          {postImage && (
            <div className="relative inline-block">
              <img
                src={postImage}
                alt="Preview"
                className="max-h-56 rounded-2xl border border-slate-200 dark:border-slate-700 object-contain bg-slate-950/20"
              />
              <button
                type="button"
                onClick={() => setPostImage(undefined)}
                aria-label={isEn ? 'Remove attached image' : 'إزالة الصورة'}
                className="absolute top-2 right-2 w-7 h-7 rounded-full bg-slate-900/80 text-white flex items-center justify-center hover:bg-rose-600 transition-colors"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
          )}

          {errorMsg && (
            <div
              role="alert"
              data-testid="posts-error-banner"
              className="rounded-xl px-3 py-2 text-xs font-semibold bg-rose-500/15 text-rose-700 dark:text-rose-300 border border-rose-500/30 flex items-center gap-2 min-w-0 max-w-full overflow-hidden"
            >
              <AlertCircle className="w-4 h-4 shrink-0" />
              <span className="min-w-0 break-words [overflow-wrap:anywhere]">{errorMsg}</span>
            </div>
          )}

          {queuedNotice && (
            <div
              role="status"
              data-testid="posts-queued-banner"
              className="rounded-xl px-3 py-2 text-xs font-semibold bg-amber-500/15 text-amber-800 dark:text-amber-300 border border-amber-500/30 flex items-center gap-2 min-w-0 max-w-full overflow-hidden"
            >
              <WifiOff className="w-4 h-4 shrink-0" />
              <span className="min-w-0 break-words [overflow-wrap:anywhere]">{queuedNotice}</span>
            </div>
          )}

          <div className="flex items-center justify-between gap-2 pt-1">
            <div>
              <button
                type="button"
                onClick={() => fileInputRef.current?.click()}
                disabled={isCompressingImg}
                className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl glass-subtle text-xs font-semibold text-slate-700 dark:text-slate-200 hover:brightness-95 transition-all"
              >
                {isCompressingImg ? (
                  <Loader2 className="w-4 h-4 animate-spin" />
                ) : (
                  <ImagePlus className="w-4 h-4 text-sky-500" />
                )}
                <span>{isEn ? 'Attach Photo' : 'إرفاق صورة'}</span>
              </button>
              <input
                ref={fileInputRef}
                type="file"
                accept="image/png,image/jpeg,image/webp"
                onChange={handleImagePick}
                className="hidden"
              />
            </div>

            <button
              type="submit"
              disabled={isPublishing || isCompressingImg || (!postText.trim() && !postImage)}
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl accent-btn text-white text-xs font-bold shadow-sm disabled:opacity-50"
            >
              {isPublishing ? (
                <Loader2 className="w-4 h-4 animate-spin" />
              ) : (
                <Send className={`w-3.5 h-3.5 ${!isRtl ? 'rotate-180' : ''}`} />
              )}
              <span>{isEn ? 'Publish' : 'نشر البوست'}</span>
            </button>
          </div>
        </form>
      </div>

      {/* Quick Search / Filter Bar */}
      {posts.length > 0 && (
        <div className="glass-surface rounded-2xl px-3.5 py-2.5 flex items-center gap-2.5">
          <div className="relative flex-1">
            <Search
              className={`w-4 h-4 text-slate-400 absolute ${
                isRtl ? 'right-3' : 'left-3'
              } top-1/2 -translate-y-1/2 pointer-events-none`}
            />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder={
                isEn
                  ? 'Filter updates by author or keyword...'
                  : 'بحث سريع في البوستات بالاسم أو النص...'
              }
              aria-label={isEn ? 'Filter posts' : 'تصفية البوستات'}
              className={`w-full rounded-xl border border-slate-300/70 dark:border-slate-700 bg-white/75 dark:bg-slate-900/65 ${
                isRtl ? 'pr-9 pl-8' : 'pl-9 pr-8'
              } py-2 text-xs text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-sky-500`}
            />
            {searchQuery && (
              <button
                type="button"
                onClick={() => setSearchQuery('')}
                aria-label={isEn ? 'Clear search' : 'مسح البحث'}
                className={`absolute ${
                  isRtl ? 'left-2.5' : 'right-2.5'
                } top-1/2 -translate-y-1/2 p-1 rounded-full text-slate-400 hover:text-slate-700 dark:hover:text-slate-200`}
              >
                <X className="w-3.5 h-3.5" />
              </button>
            )}
          </div>
          <span className="text-[11px] font-bold font-mono-num text-slate-500 dark:text-slate-400 whitespace-nowrap shrink-0">
            {filteredPosts.length} / {posts.length}
          </span>
        </div>
      )}

      {/* Offline Pending Outbox Posts */}
      {(() => {
        const queuedPosts = loadPostsOfflineOutbox();
        if (queuedPosts.length === 0) return null;
        return (
          <div className="space-y-3" data-outbox-version={outboxVersion}>
            {queuedPosts.map((qp) => (
              <article
                key={qp.clientTempId}
                data-testid="queued-offline-post-card"
                className="glass-surface rounded-3xl p-4 sm:p-5 space-y-2.5 border border-amber-400/50 bg-amber-50/40 dark:bg-amber-950/20"
              >
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2.5">
                    <div className="w-9 h-9 rounded-xl accent-btn text-white flex items-center justify-center text-xs font-bold shrink-0">
                      {getInitials(operatorProfile.name)}
                    </div>
                    <div>
                      <h3 className="text-sm font-bold text-slate-900 dark:text-white">
                        {operatorProfile.name || (isEn ? 'Team Member' : 'مشغل ميداني')}
                      </h3>
                      <p className="text-[11px] font-semibold text-amber-700 dark:text-amber-300 inline-flex items-center gap-1">
                        <Clock className="w-3 h-3" />
                        <span>{isEn ? 'Pending reconnection...' : 'بانتظار عودة الاتصال...'}</span>
                      </p>
                    </div>
                  </div>
                </div>
                {qp.text && (
                  <p className="text-xs sm:text-sm text-slate-800 dark:text-slate-200 whitespace-pre-line leading-relaxed">
                    {qp.text}
                  </p>
                )}
                {qp.imageDataUrl && (
                  <img
                    src={qp.imageDataUrl}
                    alt="Queued post"
                    className="w-full max-h-72 object-cover rounded-2xl border border-amber-300/60"
                  />
                )}
              </article>
            ))}
          </div>
        );
      })()}

      {/* Feed List */}
      {isLoading && posts.length === 0 ? (
        <div className="glass-surface rounded-3xl p-8 text-center text-xs text-slate-500 dark:text-slate-400 flex flex-col items-center gap-2">
          <Loader2 className="w-5 h-5 animate-spin text-sky-500" />
          <span>{isEn ? 'Loading feed...' : 'جاري تحميل البوستات...'}</span>
        </div>
      ) : filteredPosts.length === 0 ? (
        <div className="glass-surface rounded-3xl p-8 text-center text-xs text-slate-500 dark:text-slate-400 space-y-2">
          <p>
            {posts.length === 0
              ? isEn
                ? 'No posts shared yet. Start by sharing the first update above!'
                : 'لا توجد بوستات منشورة بعد. كن أول من يشارك تحديثاً مع الفريق!'
              : isEn
              ? 'No posts match your search filter.'
              : 'لا توجد بوستات مطابقة لعبارة البحث.'}
          </p>
        </div>
      ) : (
        <div className="space-y-4">
          {filteredPosts.map((post) => {
            const isEditable = canManagePost(post);
            const isEditing = editingPostId === post.id;
            const isConfirmingDelete = confirmDeleteId === post.id;

            return (
              <article
                key={post.id}
                data-testid={post.isPinned ? 'pinned-welcome-post-card' : 'community-post-card'}
                className={`glass-surface rounded-3xl p-4 sm:p-5 space-y-3 ${
                  post.isPinned
                    ? 'border border-sky-400/60 dark:border-sky-500/45 bg-gradient-to-br from-sky-500/10 via-indigo-500/5 to-transparent shadow-sm'
                    : ''
                }`}
              >
                <div className="flex items-start justify-between gap-3">
                  <div className="flex items-center gap-3 min-w-0">
                    {post.authorKey === 'system_admin' || post.id === 'post_system_welcome_pinned_v1' ? (
                      <span data-testid="pinned-welcome-post-logo" className="shrink-0">
                        <BrandLogoIcon iconId="shield" size="md" className="!w-10 !h-10 !rounded-xl" />
                      </span>
                    ) : post.authorAvatarDataUrl ? (
                      <img
                        src={post.authorAvatarDataUrl}
                        alt={post.authorName}
                        className="w-10 h-10 rounded-xl object-cover border border-white/40 dark:border-slate-700 shrink-0"
                      />
                    ) : (
                      <div className="w-10 h-10 rounded-xl accent-pill border flex items-center justify-center text-xs font-bold shrink-0">
                        {getInitials(post.authorName)}
                      </div>
                    )}

                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <h3 className="text-sm font-bold text-slate-900 dark:text-white truncate">
                          {post.authorName}
                        </h3>
                        {post.isPinned && (
                          <span
                            data-testid="pinned-post-badge"
                            className="inline-flex items-center gap-1 rounded-lg bg-sky-500/15 border border-sky-400/40 px-2 py-0.5 text-[10px] font-bold text-sky-700 dark:text-sky-300"
                          >
                            <Pin className="w-3 h-3" aria-hidden="true" />
                            <span>{isEn ? 'Pinned' : 'منشور مثبت'}</span>
                          </span>
                        )}
                      </div>
                      <p className="text-[11px] text-slate-500 dark:text-slate-400 flex flex-wrap items-center gap-1.5">
                        <span className="font-mono-num">
                          {formatRelativeTime(post.createdAt, language)}
                        </span>
                        {post.authorBio && (
                          <>
                            <span>·</span>
                            <span className="truncate max-w-[220px]">{post.authorBio}</span>
                          </>
                        )}
                      </p>
                    </div>
                  </div>

                  {isEditable && !isEditing && (
                    <div className="flex items-center gap-1.5 shrink-0">
                      {isConfirmingDelete ? (
                        <div className="inline-flex items-center gap-1 rounded-xl bg-rose-500/15 border border-rose-500/30 px-2 py-1">
                          <button
                            type="button"
                            disabled={deletingPostId === post.id}
                            onClick={() => void handleDeletePost(post.id)}
                            className="inline-flex items-center gap-1 text-[11px] font-bold text-rose-700 dark:text-rose-300 hover:underline whitespace-nowrap"
                          >
                            {deletingPostId === post.id && (
                              <Loader2 className="w-3 h-3 animate-spin" />
                            )}
                            <span>{isEn ? 'Confirm Delete' : 'تأكيد الحذف'}</span>
                          </button>
                          <button
                            type="button"
                            onClick={() => setConfirmDeleteId(null)}
                            className="text-[11px] font-semibold text-slate-600 dark:text-slate-300 px-1 hover:underline"
                          >
                            {isEn ? 'Cancel' : 'إلغاء'}
                          </button>
                        </div>
                      ) : (
                        <>
                          <button
                            type="button"
                            onClick={() => {
                              setConfirmDeleteId(null);
                              setEditingPostId(post.id);
                              setEditDraftText(post.text);
                            }}
                            title={isEn ? 'Edit post' : 'تعديل البوست'}
                            className="p-1.5 rounded-lg glass-subtle text-slate-600 dark:text-slate-300 hover:text-sky-500"
                          >
                            <Edit3 className="w-3.5 h-3.5" />
                          </button>
                          {isOwner && (
                          <button
                            type="button"
                            onClick={() => setConfirmDeleteId(post.id)}
                            title={isEn ? 'Delete post' : 'حذف البوست'}
                            className="p-1.5 rounded-lg glass-subtle text-slate-600 dark:text-slate-300 hover:text-rose-500"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                          )}
                        </>
                      )}
                    </div>
                  )}
                </div>

                {isEditing ? (
                  <div className="space-y-2">
                    <textarea
                      rows={3}
                      value={editDraftText}
                      onChange={(e) => setEditDraftText(e.target.value)}
                      className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 p-2.5 text-xs text-slate-900 dark:text-slate-100"
                    />
                    <div className="flex items-center justify-end gap-2">
                      <button
                        type="button"
                        onClick={() => {
                          setEditingPostId(null);
                          setEditDraftText('');
                        }}
                        className="px-3 py-1.5 rounded-lg glass-subtle text-xs font-semibold"
                      >
                        {isEn ? 'Cancel' : 'إلغاء'}
                      </button>
                      <button
                        type="button"
                        onClick={() => void handleSaveEdit(post.id)}
                        className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg accent-btn text-white text-xs font-bold"
                      >
                        <Check className="w-3.5 h-3.5" />
                        <span>{isEn ? 'Save' : 'حفظ'}</span>
                      </button>
                    </div>
                  </div>
                ) : (
                  <div className="space-y-1">
                    {post.title && (
                      <h4
                        data-testid="community-post-title"
                        className="text-sm sm:text-base font-bold text-slate-900 dark:text-white leading-snug"
                      >
                        {post.title}
                      </h4>
                    )}
                    {post.text && (
                      <p className="text-xs sm:text-sm text-slate-800 dark:text-slate-200 whitespace-pre-line leading-relaxed">
                        {post.text}
                      </p>
                    )}
                  </div>
                )}

                {post.imageDataUrl && (
                  <div className="pt-1">
                    <img
                      src={post.imageDataUrl}
                      alt={post.authorName}
                      onClick={() => setLightboxImage(post.imageDataUrl!)}
                      className="w-full max-h-96 object-cover rounded-2xl border border-slate-200/70 dark:border-slate-700/70 cursor-pointer hover:opacity-95 transition-opacity"
                    />
                  </div>
                )}

                {/* تعليقات البوست */}
                <div className="pt-1" data-testid={`post-comments-section-${post.id}`}>
                  <button
                    type="button"
                    onClick={() => toggleComments(post.id)}
                    data-testid={`post-comments-toggle-${post.id}`}
                    className="inline-flex items-center gap-1.5 rounded-lg glass-subtle px-2 py-1 text-[11px] font-bold text-slate-600 dark:text-slate-300 hover:text-sky-500"
                  >
                    <MessageSquarePlus className="w-3.5 h-3.5" aria-hidden="true" />
                    <span>{isEn ? 'Comments' : 'التعليقات'}</span>
                    {(commentsByPost[post.id]?.length || 0) > 0 && (
                      <span
                        data-testid={`post-comments-count-${post.id}`}
                        className="rounded-full bg-sky-500/15 px-1.5 py-0.5 font-mono-num text-[10px] font-bold text-sky-700 dark:text-sky-300"
                      >
                        {commentsByPost[post.id]?.length}
                      </span>
                    )}
                  </button>

                  {expandedCommentsPostId === post.id && (
                    <div className="mt-2 space-y-2.5" data-testid={`post-comments-panel-${post.id}`}>
                      {loadingCommentsPostId === post.id && (
                        <p className="flex items-center gap-1.5 text-[11px] text-slate-500 dark:text-slate-400">
                          <Loader2 className="w-3.5 h-3.5 animate-spin" aria-hidden="true" />
                          <span>{isEn ? 'Loading comments…' : 'جاري تحميل التعليقات…'}</span>
                        </p>
                      )}

                      {(commentsByPost[post.id] || []).map((comment) => {
                        const isMyComment = isOwner; // deletion is owner-dashboard only
                        return (
                          <div
                            key={comment.id}
                            data-testid={`post-comment-item-${comment.id}`}
                            className="rounded-xl border border-slate-200/70 dark:border-slate-700/70 bg-white/70 dark:bg-slate-900/60 px-3 py-2"
                          >
                            <div className="flex items-start justify-between gap-2">
                              <p className="text-[11px] font-bold text-slate-700 dark:text-slate-200">
                                {comment.authorName}
                                <span className="ms-1.5 font-mono-num text-[10px] font-normal text-slate-400">
                                  {formatRelativeTime(comment.createdAt, language)}
                                </span>
                              </p>
                              {isMyComment && (
                                <button
                                  type="button"
                                  onClick={() => void handleDeleteComment(post.id, comment.id)}
                                  data-testid={`post-comment-delete-${comment.id}`}
                                  disabled={deletingCommentId === comment.id}
                                  title={isEn ? 'Delete comment' : 'حذف التعليق'}
                                  className="p-1 rounded-md text-slate-400 hover:text-rose-500"
                                >
                                  {deletingCommentId === comment.id ? (
                                    <Loader2 className="w-3 h-3 animate-spin" />
                                  ) : (
                                    <Trash2 className="w-3 h-3" />
                                  )}
                                </button>
                              )}
                            </div>
                            <p className="mt-0.5 text-xs text-slate-800 dark:text-slate-200 whitespace-pre-line leading-relaxed">
                              {comment.text}
                            </p>
                          </div>
                        );
                      })}

                      {loadingCommentsPostId !== post.id &&
                        (commentsByPost[post.id]?.length || 0) === 0 && (
                          <p className="text-[11px] text-slate-500 dark:text-slate-400">
                            {isEn ? 'No comments yet — be the first.' : 'لا توجد تعليقات بعد — كن الأول.'}
                          </p>
                        )}

                      <div className="flex items-center gap-2">
                        <input
                          data-testid={`comment-input-${post.id}`}
                          type="text"
                          maxLength={500}
                          value={commentDrafts[post.id] || ''}
                          onChange={(e) =>
                            setCommentDrafts((prev) => ({
                              ...prev,
                              [post.id]: e.target.value,
                            }))
                          }
                          onKeyDown={(e) => {
                            if (e.key === 'Enter') {
                              e.preventDefault();
                              void handleSubmitComment(post.id);
                            }
                          }}
                          placeholder={isEn ? 'Write a comment…' : 'اكتب تعليقاً…'}
                          className="min-h-[38px] flex-1 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-1.5 text-xs text-slate-900 dark:text-white focus:border-sky-400 focus:outline-none"
                        />
                        <button
                          type="button"
                          data-testid={`comment-submit-${post.id}`}
                          disabled={
                            submittingCommentPostId === post.id ||
                            !(commentDrafts[post.id] || '').trim()
                          }
                          onClick={() => void handleSubmitComment(post.id)}
                          className="inline-flex items-center gap-1 min-h-[38px] rounded-xl accent-btn px-3 text-xs font-bold text-white disabled:opacity-50"
                        >
                          {submittingCommentPostId === post.id ? (
                            <Loader2 className="w-3.5 h-3.5 animate-spin" />
                          ) : (
                            <Send className="w-3.5 h-3.5" />
                          )}
                          <span>{isEn ? 'Send' : 'إرسال'}</span>
                        </button>
                      </div>

                      {queuedCommentNotice && (
                        <p
                          data-testid={`comment-queued-notice-${post.id}`}
                          className="flex items-center gap-1.5 rounded-xl border border-amber-400/40 bg-amber-500/10 px-3 py-2 text-[11px] text-amber-700 dark:text-amber-300"
                        >
                          <AlertCircle className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                          <span className="min-w-0 break-words [overflow-wrap:anywhere]">{queuedCommentNotice}</span>
                        </p>
                      )}
                    </div>
                  )}
                </div>
              </article>
            );
          })}
        </div>
      )}

      {/* Simple Lightbox Preview */}
      {lightboxImage && (
        <div
          onClick={() => setLightboxImage(null)}
          className="fixed inset-0 z-50 bg-slate-950/85 backdrop-blur-sm flex items-center justify-center p-4"
        >
          <button
            type="button"
            onClick={() => setLightboxImage(null)}
            aria-label="Close image preview"
            className="absolute top-4 right-4 p-2 rounded-full bg-white/10 text-white hover:bg-white/20"
          >
            <X className="w-5 h-5" />
          </button>
          <img
            src={lightboxImage}
            alt="Full preview"
            className="max-w-full max-h-[88vh] rounded-2xl shadow-2xl object-contain"
          />
        </div>
      )}
    </div>
  );
};
