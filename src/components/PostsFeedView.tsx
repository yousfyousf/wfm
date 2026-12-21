import React, { Suspense, lazy, useCallback, useEffect, useMemo, useRef, useState } from 'react';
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
  Newspaper,
  MessagesSquare,
  StickyNote,
  TrendingUp,
  Users,
  Plus,
  Image as ImageIcon,
  Hash,
  Clapperboard,
  Gamepad2,
  Video,
  Film,
  Heart,
} from 'lucide-react';
import './PostsFeedView.css';
import { OperatorProfile } from '../utils/operatorProfile';
import {
  compressImageFileToDataUrl,
  createSocialPost,
  createPostComment,
  deletePostComment,
  deleteSocialPost,
  fetchOwnSocialProfile,
  fetchPostComments,
  fetchPostsPage,
  fetchShortsPage,
  flushPostsOfflineOutbox,
  loadPostsOfflineOutbox,
  SocialPostComment,
  SocialPostItem,
  SocialPostVideo,
  translateCommunityPost,
  togglePostLike,
  updateSocialPost,
  uploadVideoRendition,
} from '../utils/socialClient';
import { mergeFirstPage } from '../utils/feedMerge';
import { createKeyedCommunityRequestGeneration } from '../utils/communityRequestGeneration';
import { formatBytes, formatDuration } from '../utils/videoQuality';
import type { TranscodeResult } from '../utils/videoTranscode';

// Heavy/rarely-used pieces load on demand only (bundle stays light):
// the video player when a post actually has video, games when opened,
// and the transcoder when a video file is picked.
const CommunityVideoPlayer = lazy(() =>
  import('./CommunityVideoPlayer').then((m) => ({ default: m.CommunityVideoPlayer }))
);
// Games are light and imported statically on purpose: the old lazy chunk
// could fail/stall on weak networks, leaving only the Sudoku card visible.
import { CommunityGamesPanel } from './CommunityGames';
import { playInteractionSound } from '../utils/interactionSounds';
import { createAdaptivePoller, socialPollIntervalMs } from '../utils/adaptiveSync';
import {
  WELCOME_PINNED_POST_ID,
  rememberPinnedPostDeletion,
  rememberPinnedPostEdit,
} from '../utils/pinnedPostGuard';
const InternalChatView = lazy(() =>
  import('./InternalChatView').then((m) => ({ default: m.InternalChatView }))
);
const CommunityNotesView = lazy(() =>
  import('./CommunityNotesView').then((m) => ({ default: m.CommunityNotesView }))
);
import { containsProfanity } from '../utils/profanityFilter';
import { getNetworkQualitySnapshot, getOrCreateDeviceId } from '../utils/telemetrySync';
import { toUserFacingError } from '../utils/userFacingError';
import { toProviderFacingError } from '../utils/providerError';
import { useLanguage } from '../utils/i18n';
import { communityTranslationErrorMessage } from '../utils/communityTranslationErrors';
import {
  resolveCommunityPostTranslationDisplay,
  withCommunityPostTranslation,
  type CommunityPostTranslationCache,
} from '../utils/communityPostTranslationView';
import {
  setLastSyncError,
  subscribeOutboxStatus,
  type OutboxStatusSnapshot,
} from '../utils/outboxQueue';
import { BrandLogoIcon } from './BrandLogoIcon';

export type CommunityTabId = 'posts' | 'chat' | 'notes';
/** Every community section lives inside this one shell/sidebar. */
export type CommunitySectionId = 'posts' | 'shorts' | 'chat' | 'notes' | 'games';

interface PostsFeedViewProps {
  operatorProfile: OperatorProfile;
  isOwner: boolean;
  /** Controlled section (App owns it so nav/notifications can deep-link). */
  section?: CommunitySectionId;
  onSectionChange?: (section: CommunitySectionId) => void;
  onPostsSeen?: (posts: Array<Pick<SocialPostItem, 'id' | 'createdAt'>>) => void;
  /** Legacy tab switch; kept for callers that still think in tabs. */
  onNavigateCommunity?: (tab: CommunityTabId) => void;
  unreadChatCount?: number;
  onUnreadChatChange?: (unreadTotal: number) => void;
  onOpenSudoku?: () => void;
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

export const PostsFeedView: React.FC<PostsFeedViewProps> = ({
  operatorProfile,
  isOwner,
  section: controlledSection,
  onSectionChange,
  onPostsSeen,
  onNavigateCommunity,
  unreadChatCount = 0,
  onUnreadChatChange,
  onOpenSudoku,
}) => {
  const { language, isRtl } = useLanguage();
  const isEn = language === 'en';
  const fileInputRef = useRef<HTMLInputElement>(null);
  const videoInputRef = useRef<HTMLInputElement>(null);
  const composerRef = useRef<HTMLTextAreaElement>(null);
  const sentinelRef = useRef<HTMLDivElement>(null);
  const shortsSentinelRef = useRef<HTMLDivElement>(null);
  const transcodeAbortRef = useRef<AbortController | null>(null);
  const myDeviceId = getOrCreateDeviceId();

  const [myUserKey, setMyUserKey] = useState<string>('');
  const [posts, setPosts] = useState<SocialPostItem[]>([]);
  const [postTranslationCache, setPostTranslationCache] = useState<CommunityPostTranslationCache>({});
  const [visiblePostTranslations, setVisiblePostTranslations] = useState<Record<string, boolean>>({});
  const [translationDisclosurePostId, setTranslationDisclosurePostId] = useState<string | null>(null);
  const [translatingPostId, setTranslatingPostId] = useState<string | null>(null);
  const [translationErrorsByPost, setTranslationErrorsByPost] = useState<Record<string, string>>({});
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
  const postsSeenInViewRef = useRef<Set<string>>(new Set());

  // Pagination (real server cursor) + Shorts + games + video attach state
  const [nextCursor, setNextCursor] = useState<string | null>(null);
  const [hasMore, setHasMore] = useState(false);
  const [totalPosts, setTotalPosts] = useState(0);
  const [isLoadingMore, setIsLoadingMore] = useState(false);
  const [feedMode, setFeedMode] = useState<'feed' | 'shorts'>('feed');
  const [shorts, setShorts] = useState<SocialPostItem[]>([]);
  const [shortsCursor, setShortsCursor] = useState<string | null>(null);
  const [shortsHasMore, setShortsHasMore] = useState(false);
  const [shortsLoading, setShortsLoading] = useState(false);
  const [activeShortId, setActiveShortId] = useState<string | null>(null);
  const [internalSection, setInternalSection] = useState<CommunitySectionId>('posts');
  const section = controlledSection ?? internalSection;
  const setSection = useCallback(
    (next: CommunitySectionId) => {
      setInternalSection(next);
      onSectionChange?.(next);
      if (next === 'posts' || next === 'shorts') {
        setFeedMode(next === 'shorts' ? 'shorts' : 'feed');
      }
      if (next === 'posts' || next === 'chat' || next === 'notes') {
        onNavigateCommunity?.(next);
      }
    },
    [onNavigateCommunity, onSectionChange]
  );
  const [videoDraft, setVideoDraft] = useState<TranscodeResult | null>(null);
  const [videoStage, setVideoStage] = useState<'idle' | 'transcoding' | 'uploading'>('idle');
  const [videoProgress, setVideoProgress] = useState(0);

  const focusComposer = useCallback(() => {
    setFeedMode('feed');
    window.setTimeout(() => {
      composerRef.current?.scrollIntoView({ behavior: 'smooth', block: 'center' });
      composerRef.current?.focus();
    }, 60);
  }, []);

  const loadFeed = useCallback(async () => {
    setIsLoading(true);
    setErrorMsg(null);
    try {
      const flushed = await flushPostsOfflineOutbox();
      if (flushed > 0) {
        setOutboxVersion((v) => v + 1);
      }
      const [feedRes, meRes] = await Promise.all([fetchPostsPage({ limit: 10 }), fetchOwnSocialProfile()]);
      if (meRes.ok && meRes.profile?.userKey) {
        setMyUserKey(meRes.profile.userKey);
      }
      if (feedRes.ok) {
        // A manual refresh fetches only the newest page; keep older pages the
        // user already loaded, just like the background poller does.
        setPosts((prev) =>
          mergeFirstPage(prev, feedRes.posts, { authoritativeEmpty: feedRes.isAuthoritativeEmpty })
        );
        setNextCursor(feedRes.nextCursor);
        setHasMore(feedRes.hasMore);
        setTotalPosts(feedRes.total);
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
    // Active feed refresh: 5s on a normal network, 10s on a weak one, with
    // exponential backoff to 2min on failures. Background failures stay
    // silent — the calm badge says «سيُزامن لاحقاً» instead of an error.
    const pollIntervalMs = socialPollIntervalMs(
      getNetworkQualitySnapshot().recommendedPollIntervalMs
    );
    const poller = createAdaptivePoller(pollIntervalMs);
    let timer = 0;
    let cancelled = false;
    const schedule = (delayMs: number) => {
      timer = window.setTimeout(() => void tick(), delayMs);
    };
    const tick = async () => {
      if (cancelled) return;
      if (document.visibilityState !== 'visible' || navigator.onLine === false) {
        return;
      }
      let ok = false;
      try {
        const res = await fetchPostsPage({ limit: 10 });
        ok = res.ok;
        if (res.ok) {
          setPosts((prev) =>
            mergeFirstPage(prev, res.posts, { authoritativeEmpty: res.isAuthoritativeEmpty })
          );
          setTotalPosts(res.total);
        }
      } catch {
        ok = false;
      }
      if (!cancelled) schedule(poller.nextDelayMs(ok));
    };
    schedule(pollIntervalMs);
    const resume = () => {
      if (document.visibilityState !== 'visible' || navigator.onLine === false) return;
      poller.reset();
      window.clearTimeout(timer);
      schedule(500);
    };
    window.addEventListener('online', resume);
    document.addEventListener('visibilitychange', resume);
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
      window.removeEventListener('online', resume);
      document.removeEventListener('visibilitychange', resume);
    };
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

  const loadMorePosts = useCallback(async () => {
    if (isLoadingMore || !hasMore || !nextCursor) return;
    setIsLoadingMore(true);
    try {
      const res = await fetchPostsPage({ limit: 10, cursor: nextCursor });
      if (res.ok) {
        setPosts((prev) => {
          const known = new Set(prev.map((post) => post.id));
          return [...prev, ...res.posts.filter((post) => !known.has(post.id))];
        });
        setNextCursor(res.nextCursor);
        setHasMore(res.hasMore);
        setTotalPosts(res.total);
      }
    } finally {
      setIsLoadingMore(false);
    }
  }, [hasMore, isLoadingMore, nextCursor]);

  const loadShorts = useCallback(async (cursor: string | null) => {
    setShortsLoading(true);
    try {
      const res = await fetchShortsPage({ limit: 6, cursor });
      if (res.ok) {
        setShorts((prev) => {
          if (!cursor) return res.posts;
          const known = new Set(prev.map((post) => post.id));
          return [...prev, ...res.posts.filter((post) => !known.has(post.id))];
        });
        setShortsCursor(res.nextCursor);
        setShortsHasMore(res.hasMore);
        if (!cursor && res.posts[0]) setActiveShortId(res.posts[0].id);
      }
    } finally {
      setShortsLoading(false);
    }
  }, []);

  useEffect(() => {
    if (feedMode === 'shorts' && shorts.length === 0 && !shortsLoading) {
      void loadShorts(null);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [feedMode]);

  // Infinite scroll sentinel (feed)
  useEffect(() => {
    const node = sentinelRef.current;
    if (!node || feedMode !== 'feed') return;
    const observer = new IntersectionObserver(
      (entries) => {
        if (entries.some((entry) => entry.isIntersecting)) void loadMorePosts();
      },
      { rootMargin: '600px' }
    );
    observer.observe(node);
    return () => observer.disconnect();
  }, [feedMode, loadMorePosts]);

  // Infinite scroll sentinel (shorts)
  useEffect(() => {
    const node = shortsSentinelRef.current;
    if (!node || feedMode !== 'shorts') return;
    const observer = new IntersectionObserver(
      (entries) => {
        if (entries.some((entry) => entry.isIntersecting) && shortsHasMore && !shortsLoading) {
          void loadShorts(shortsCursor);
        }
      },
      { rootMargin: '800px' }
    );
    observer.observe(node);
    return () => observer.disconnect();
  }, [feedMode, loadShorts, shortsCursor, shortsHasMore, shortsLoading]);

  // Shorts autoplay: the most-visible short plays (muted), others pause.
  useEffect(() => {
    if (feedMode !== 'shorts') return;
    const observer = new IntersectionObserver(
      (entries) => {
        const visible = entries
          .filter((entry) => entry.isIntersecting)
          .sort((a, b) => b.intersectionRatio - a.intersectionRatio)[0];
        const id = visible?.target.getAttribute('data-short-id');
        if (id) setActiveShortId(id);
      },
      { threshold: [0.55, 0.75] }
    );
    document.querySelectorAll('[data-short-id]').forEach((node) => observer.observe(node));
    return () => observer.disconnect();
  }, [feedMode, shorts]);

  const handleVideoPick = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setErrorMsg(null);
    setVideoDraft(null);
    setVideoStage('transcoding');
    setVideoProgress(0);
    const controller = new AbortController();
    transcodeAbortRef.current = controller;
    try {
      // Lazy: transcoder code loads only when a video is actually picked.
      const { transcodeVideoFile } = await import('../utils/videoTranscode');
      const result = await transcodeVideoFile(file, {
        isEn,
        signal: controller.signal,
        onProgress: (ratio) => setVideoProgress(ratio),
      });
      setVideoDraft(result);
    } catch (err) {
      if ((err as Error)?.name !== 'VideoCancelledError') {
        setErrorMsg(
          toUserFacingError(
            err,
            isEn ? 'Could not process this video.' : 'تعذر معالجة هذا الفيديو.',
            isEn
          )
        );
      }
    } finally {
      setVideoStage('idle');
      setVideoProgress(0);
      transcodeAbortRef.current = null;
    }
  };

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
        toProviderFacingError(err, isEn ? 'Could not attach image.' : 'تعذر إرفاق الصورة.', isEn)
      );
    } finally {
      setIsCompressingImg(false);
    }
  };

  const handlePublishPost = async (e: React.FormEvent) => {
    e.preventDefault();
    if (publishLockRef.current || isPublishing) return;
    const trimmed = postText.trim();
    if (!trimmed && !postImage && !videoDraft) return;
    if (videoStage === 'transcoding') return;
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
      let videoPayload: SocialPostVideo | undefined;
      if (videoDraft) {
        // Upload every encoded rendition first; the post then references
        // them by media id (bytes never travel inside the feed payload).
        setVideoStage('uploading');
        setVideoProgress(0);
        const renditions: SocialPostVideo['renditions'] = [];
        for (let i = 0; i < videoDraft.renditions.length; i += 1) {
          const rendition = videoDraft.renditions[i];
          const uploaded = await uploadVideoRendition({
            blob: rendition.blob,
            mimeType: rendition.mimeType,
            label: rendition.plan.label,
            width: rendition.plan.width,
            height: rendition.plan.height,
            bitrateKbps: rendition.bitrateKbps,
            durationSec: videoDraft.probe.durationSec,
            onProgress: (ratio) =>
              setVideoProgress((i + ratio) / videoDraft.renditions.length),
          });
          if (!uploaded.ok || !uploaded.mediaId) {
            throw new Error(
              uploaded.error ||
                (isEn ? 'Video upload failed.' : 'تعذر رفع الفيديو.')
            );
          }
          renditions.push({
            mediaId: uploaded.mediaId,
            label: rendition.plan.label,
            width: rendition.plan.width,
            height: rendition.plan.height,
            bitrateKbps: rendition.bitrateKbps,
            mimeType: rendition.mimeType,
            sizeBytes: uploaded.sizeBytes || rendition.blob.size,
          });
        }
        videoPayload = {
          durationSec: Math.max(1, Math.round(videoDraft.probe.durationSec)),
          width: videoDraft.probe.width,
          height: videoDraft.probe.height,
          ...(videoDraft.posterDataUrl ? { posterDataUrl: videoDraft.posterDataUrl } : {}),
          renditions,
        };
      }
      const res = await createSocialPost({
        text: trimmed,
        imageDataUrl: postImage,
        ...(videoPayload ? { video: videoPayload } : {}),
      });
      if (res.ok && res.post) {
        setPosts((prev) => [res.post!, ...prev.filter((p) => p.id !== res.post!.id)]);
        if (res.post.video) {
          setShorts((prev) => [res.post!, ...prev.filter((p) => p.id !== res.post!.id)]);
        }
        setPostText('');
        setPostImage(undefined);
        setVideoDraft(null);
        setLastSyncError(null, true);
        playInteractionSound('post');
      } else if (res.queuedOffline) {
        playInteractionSound('pop');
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
      setVideoStage('idle');
      setVideoProgress(0);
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
        if (isOwner && postId === WELCOME_PINNED_POST_ID) {
          void rememberPinnedPostEdit(res.post);
        }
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
        if (isOwner && postId === WELCOME_PINNED_POST_ID) {
          void rememberPinnedPostDeletion();
        }
        setPosts((prev) => prev.filter((p) => p.id !== postId));
        commentsRequestGeneration.current.invalidate(postId);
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

  const [likingPostId, setLikingPostId] = useState<string | null>(null);
  const handleToggleLike = async (post: SocialPostItem) => {
    if (likingPostId === post.id) return;
    const myKey = isOwner ? 'system_admin' : myUserKey;
    const wasLiked = Boolean(myKey && (post.likedBy || []).includes(myKey));
    // Optimistic toggle + immediate pop sound (Facebook feel); reconciled
    // with the server response, rolled back on failure.
    playInteractionSound('like');
    if (myKey) {
      setPosts((prev) =>
        prev.map((p) =>
          p.id === post.id
            ? {
                ...p,
                likedBy: wasLiked
                  ? (p.likedBy || []).filter((k) => k !== myKey)
                  : [...new Set([...(p.likedBy || []), myKey])],
              }
            : p
        )
      );
    }
    setLikingPostId(post.id);
    try {
      const res = await togglePostLike(post.id);
      if (res.ok && res.post) {
        setPosts((prev) => prev.map((p) => (p.id === post.id ? { ...p, likedBy: res.post!.likedBy } : p)));
      } else if (myKey) {
        setPosts((prev) =>
          prev.map((p) => (p.id === post.id ? { ...p, likedBy: post.likedBy } : p))
        );
      }
    } catch {
      if (myKey) {
        setPosts((prev) =>
          prev.map((p) => (p.id === post.id ? { ...p, likedBy: post.likedBy } : p))
        );
      }
    } finally {
      setLikingPostId(null);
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

  const clearTranslationError = (postId: string) => {
    setTranslationErrorsByPost((prev) => {
      if (!prev[postId]) return prev;
      const next = { ...prev };
      delete next[postId];
      return next;
    });
  };

  const confirmPostTranslation = async (post: SocialPostItem) => {
    if (translatingPostId === post.id) return;
    setTranslationDisclosurePostId(null);
    clearTranslationError(post.id);
    setTranslatingPostId(post.id);
    try {
      const result = await translateCommunityPost(post.id, language);
      if (!result.ok || !result.translation) {
        setTranslationErrorsByPost((prev) => ({
          ...prev,
          [post.id]: communityTranslationErrorMessage(result.errorCode || 'AI_UNAVAILABLE', isEn),
        }));
        return;
      }
      setPostTranslationCache((prev) =>
        withCommunityPostTranslation(
          prev,
          post.id,
          language,
          post.title || '',
          post.text,
          result.translation!.title,
          result.translation!.text,
          post.editedAt
        )
      );
      setVisiblePostTranslations((prev) => ({ ...prev, [post.id]: true }));
    } catch {
      setTranslationErrorsByPost((prev) => ({
        ...prev,
        [post.id]: communityTranslationErrorMessage('AI_UNAVAILABLE', isEn),
      }));
    } finally {
      setTranslatingPostId(null);
    }
  };

  const renderPostTranslation = (post: SocialPostItem, shortMode = false) => {
    if (!post.title?.trim() && !post.text.trim()) return null;
    const display = resolveCommunityPostTranslationDisplay({
      postId: post.id,
      title: post.title,
      text: post.text,
      editedAt: post.editedAt,
      language,
      showTranslation: Boolean(visiblePostTranslations[post.id]),
      cache: postTranslationCache,
    });
    const isTranslating = translatingPostId === post.id;
    const hasCachedTranslation = Boolean(display.cachedTranslation);
    const isShowingTranslation = Boolean(display.visibleTranslation);
    const targetLanguageLabel = isEn ? 'English' : 'العربية';

    return (
      <div
        dir={isRtl ? 'rtl' : 'ltr'}
        className={shortMode ? 'pointer-events-auto space-y-2' : 'mt-3 space-y-2'}
        data-testid={`community-translation-controls-${post.id}`}
      >
        {display.visibleTranslation && (
          <div
            data-testid={`community-translation-${post.id}`}
            aria-live="polite"
            className={`max-h-52 overflow-y-auto rounded-xl border p-3 text-xs leading-relaxed ${shortMode ? 'border-white/20 bg-slate-950/85 text-white shadow-lg' : 'border-sky-300/60 bg-sky-50/80 text-slate-800 dark:border-sky-700/60 dark:bg-sky-950/30 dark:text-slate-100'}`}
          >
            <p className="mb-1 text-[10px] font-bold uppercase tracking-wide opacity-70">
              {isEn ? 'Translation' : 'الترجمة'}
            </p>
            {display.visibleTranslation.title && (
              <p dir="auto" className="mb-1 font-bold">{display.visibleTranslation.title}</p>
            )}
            <p dir="auto" className="whitespace-pre-line">{display.visibleTranslation.text}</p>
          </div>
        )}

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            disabled={isTranslating}
            aria-expanded={isShowingTranslation}
            onClick={() => {
              clearTranslationError(post.id);
              if (hasCachedTranslation) {
                setTranslationDisclosurePostId(null);
                setVisiblePostTranslations((prev) => ({ ...prev, [post.id]: !isShowingTranslation }));
              } else {
                setTranslationDisclosurePostId((current) => current === post.id ? null : post.id);
              }
            }}
            className={`inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1.5 text-[11px] font-bold ${shortMode ? 'border-white/25 bg-black/55 text-white hover:bg-black/70' : 'border-sky-400/40 bg-sky-500/10 text-sky-700 hover:bg-sky-500/15 dark:text-sky-300'}`}
          >
            {isTranslating && <Loader2 className="h-3 w-3 animate-spin" aria-hidden="true" />}
            <span>
              {isTranslating
                ? isEn ? 'Translating…' : 'جارٍ الترجمة…'
                : hasCachedTranslation
                  ? isShowingTranslation ? isEn ? 'Hide translation' : 'إخفاء الترجمة' : isEn ? 'Show translation' : 'عرض الترجمة'
                  : isEn ? `Translate to ${targetLanguageLabel}` : `ترجم إلى ${targetLanguageLabel}`}
            </span>
          </button>
        </div>

        {translationDisclosurePostId === post.id && !hasCachedTranslation && (
          <div role="note" className={`rounded-xl border p-3 text-[11px] leading-relaxed ${shortMode ? 'border-amber-200/30 bg-black/75 text-white' : 'border-amber-400/40 bg-amber-50 text-slate-800 dark:bg-amber-950/30 dark:text-slate-100'}`}>
            <p>
              {isEn
                ? 'Continuing sends this post’s title and text to the AI provider configured for your account. It may use usage quota or incur a charge depending on the provider.'
                : 'بالمتابعة سيُرسل عنوان المنشور ونصه إلى مزوّد الذكاء الاصطناعي المُعدّ لحسابك. قد يستهلك ذلك حصة استخدام أو يترتب عليه تكلفة بحسب المزوّد.'}
            </p>
            <div className="mt-2 flex flex-wrap gap-2">
              <button
                type="button"
                disabled={isTranslating}
                onClick={() => void confirmPostTranslation(post)}
                className="rounded-lg bg-sky-600 px-3 py-1.5 text-[11px] font-bold text-white hover:bg-sky-700 disabled:opacity-60"
              >
                {isEn ? 'Continue and translate' : 'متابعة الترجمة'}
              </button>
              <button
                type="button"
                onClick={() => setTranslationDisclosurePostId(null)}
                className={`rounded-lg border px-3 py-1.5 text-[11px] font-bold ${shortMode ? 'border-white/30 text-white' : 'border-slate-300 text-slate-600 dark:border-slate-600 dark:text-slate-200'}`}
              >
                {isEn ? 'Cancel' : 'إلغاء'}
              </button>
            </div>
          </div>
        )}

        {translationErrorsByPost[post.id] && (
          <p role="alert" className={`text-[11px] ${shortMode ? 'text-rose-200' : 'text-rose-600 dark:text-rose-300'}`}>
            {translationErrorsByPost[post.id]}
          </p>
        )}
      </div>
    );
  };

  // ---------------- Post Comments (تعليقات البوستات) ----------------
  const [commentsByPost, setCommentsByPost] = useState<Record<string, SocialPostComment[]>>({});
  const [loadingCommentsPostId, setLoadingCommentsPostId] = useState<string | null>(null);
  const commentsRequestGeneration = useRef(createKeyedCommunityRequestGeneration());
  const [expandedCommentsPostId, setExpandedCommentsPostId] = useState<string | null>(null);
  const [commentDrafts, setCommentDrafts] = useState<Record<string, string>>({});
  const [submittingCommentPostId, setSubmittingCommentPostId] = useState<string | null>(null);
  const [deletingCommentId, setDeletingCommentId] = useState<string | null>(null);
  const [queuedCommentNotice, setQueuedCommentNotice] = useState<string | null>(null);

  const loadCommentsForPost = useCallback(
    async (postId: string) => {
      const generation = commentsRequestGeneration.current.next(postId);
      setLoadingCommentsPostId(postId);
      try {
        const res = await fetchPostComments(postId);
        if (commentsRequestGeneration.current.isCurrent(postId, generation) && res.ok) {
          setCommentsByPost((prev) => ({ ...prev, [postId]: res.comments }));
        }
      } finally {
        if (commentsRequestGeneration.current.isCurrent(postId, generation)) {
          setLoadingCommentsPostId((current) => (current === postId ? null : current));
        }
      }
    },
    []
  );

  const toggleComments = (postId: string) => {
    const next = expandedCommentsPostId === postId ? null : postId;
    setExpandedCommentsPostId(next);
    setQueuedCommentNotice(null);
    if (next) {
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
        playInteractionSound('comment');
        const saved = res.comment;
        commentsRequestGeneration.current.invalidate(postId);
        setLoadingCommentsPostId((current) => (current === postId ? null : current));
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
        commentsRequestGeneration.current.invalidate(postId);
        setLoadingCommentsPostId((current) => (current === postId ? null : current));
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

  useEffect(() => {
    if (!onPostsSeen || section !== 'posts' || feedMode !== 'feed') return;
    if (typeof IntersectionObserver === 'undefined') return;
    const postsById = new Map(filteredPosts.map((post) => [post.id, post]));
    const observer = new IntersectionObserver((entries) => {
      const newlySeen: Array<Pick<SocialPostItem, 'id' | 'createdAt'>> = [];
      for (const entry of entries) {
        if (!entry.isIntersecting || entry.intersectionRatio < 0.25) continue;
        const id = (entry.target as HTMLElement).dataset.communityPostId;
        const post = id ? postsById.get(id) : undefined;
        if (!post || postsSeenInViewRef.current.has(post.id)) continue;
        postsSeenInViewRef.current.add(post.id);
        newlySeen.push({ id: post.id, createdAt: post.createdAt });
      }
      if (newlySeen.length > 0) onPostsSeen(newlySeen);
    }, { threshold: [0, 0.25] });
    document.querySelectorAll<HTMLElement>('[data-community-post-id]').forEach((node) => {
      observer.observe(node);
    });
    return () => observer.disconnect();
  }, [feedMode, filteredPosts, onPostsSeen, section]);

  // ---- Side rail data: computed only from real loaded posts ----
  const railData = useMemo(() => {
    const tagCounts = new Map<string, number>();
    const authorMap = new Map<
      string,
      { name: string; bio?: string; avatar?: string; count: number }
    >();
    let withImages = 0;
    let withVideo = 0;
    for (const post of posts) {
      if (post.imageDataUrl) withImages += 1;
      if (post.video) withVideo += 1;
      const tags = (post.text || '').match(/#[\p{L}\p{N}_]+/gu) || [];
      for (const tag of tags) tagCounts.set(tag, (tagCounts.get(tag) || 0) + 1);
      if (post.authorKey !== 'system_admin' && post.authorName) {
        const existing = authorMap.get(post.authorName);
        if (existing) existing.count += 1;
        else
          authorMap.set(post.authorName, {
            name: post.authorName,
            bio: post.authorBio,
            avatar: post.authorAvatarDataUrl,
            count: 1,
          });
      }
    }
    return {
      tags: [...tagCounts.entries()]
        .map(([tag, count]) => ({ tag, count }))
        .sort((a, b) => b.count - a.count)
        .slice(0, 8),
      authors: [...authorMap.values()].sort((a, b) => b.count - a.count).slice(0, 5),
      withImages,
      withVideo,
      pinned: posts.find((post) => post.isPinned),
      latest: posts.find((post) => !post.isPinned),
    };
  }, [posts]);

  const navItems: Array<{
    id: CommunityTabId | 'shorts' | 'games';
    label: string;
    icon: React.ComponentType<{ className?: string }>;
    active: boolean;
    badge?: number;
    onClick: () => void;
  }> = [
    {
      id: 'posts',
      label: isEn ? 'Posts Feed' : 'البوستات',
      icon: Newspaper,
      active: section === 'posts',
      onClick: () => setSection('posts'),
    },
    {
      id: 'shorts',
      label: isEn ? 'Shorts' : 'المقاطع القصيرة',
      icon: Clapperboard,
      active: section === 'shorts',
      onClick: () => setSection('shorts'),
    },
    {
      id: 'chat',
      label: isEn ? 'Messages' : 'المحادثات',
      icon: MessagesSquare,
      active: section === 'chat',
      badge: unreadChatCount,
      onClick: () => setSection('chat'),
    },
    {
      id: 'notes',
      label: isEn ? 'Notes' : 'الملاحظات',
      icon: StickyNote,
      active: section === 'notes',
      onClick: () => setSection('notes'),
    },
    {
      id: 'games',
      label: isEn ? 'Games' : 'الألعاب',
      icon: Gamepad2,
      active: section === 'games',
      onClick: () => setSection('games'),
    },
  ];

  const skeletonCards = (count: number) => (
    <div className="space-y-4" data-testid="posts-skeleton-list" aria-hidden="true">
      {Array.from({ length: count }).map((_, idx) => (
        <div key={idx} className="glass-surface animate-pulse rounded-[1.75rem] p-5 space-y-3">
          <div className="flex items-center gap-3">
            <div className="h-11 w-11 rounded-2xl bg-slate-400/25" />
            <div className="space-y-2">
              <div className="h-3 w-32 rounded-full bg-slate-400/25" />
              <div className="h-2.5 w-20 rounded-full bg-slate-400/20" />
            </div>
          </div>
          <div className="h-3 w-full rounded-full bg-slate-400/20" />
          <div className="h-3 w-2/3 rounded-full bg-slate-400/20" />
          <div className="h-44 w-full rounded-3xl bg-slate-400/15" />
        </div>
      ))}
    </div>
  );

  return (
    <div
      dir={isRtl ? 'rtl' : 'ltr'}
      data-testid="community-shell"
      className="community-shell"
    >
      <div className={`community-layout ${section === 'posts' || section === 'shorts' ? '' : 'community-layout-wide'}`} data-community-section={section}>
        {/* ---- Side navigation (wide screens) ---- */}
        <aside className="hidden lg:block" data-testid="community-side-nav">
          <div className="community-sticky space-y-4">
            <div className="glass-surface rounded-[1.75rem] p-4">
              <div className="flex items-center gap-3">
                <span className="community-avatar-ring shrink-0">
                  <span className="community-gradient flex h-12 w-12 items-center justify-center text-sm font-extrabold text-white">
                    {getInitials(operatorProfile.name)}
                  </span>
                </span>
                <div className="min-w-0">
                  <p className="truncate text-sm font-extrabold text-slate-900 dark:text-white">
                    {operatorProfile.name || (isEn ? 'Team Member' : 'مشغل ميداني')}
                  </p>
                  <p className="community-gradient-text text-[11px] font-bold">
                    {isEn ? 'Community' : 'المجتمع'}
                  </p>
                </div>
              </div>
              <nav className="mt-4 space-y-1" aria-label={isEn ? 'Community' : 'المجتمع'}>
                {navItems.map((item) => {
                  const Icon = item.icon;
                  return (
                    <button
                      key={item.id}
                      type="button"
                      data-testid={`community-nav-${item.id}`}
                      data-action={item.id === 'posts' || item.id === 'chat' || item.id === 'notes' ? `tab-${item.id}` : undefined}
                      data-active={item.active}
                      onClick={item.onClick}
                      className="community-nav-item text-slate-700 dark:text-slate-100"
                    >
                      <Icon className="h-5 w-5 shrink-0 text-sky-500" />
                      <span className="flex-1">{item.label}</span>
                      {item.badge ? (
                        <span className="rounded-full bg-rose-500 px-1.5 py-0.5 text-[10px] font-bold text-white">
                          {item.badge}
                        </span>
                      ) : null}
                    </button>
                  );
                })}
              </nav>
              <button
                type="button"
                onClick={() => {
                  setSection('posts');
                  window.setTimeout(focusComposer, 60);
                }}
                className="community-publish-btn mt-4 flex w-full items-center justify-center gap-2 rounded-2xl px-4 py-3 text-sm font-extrabold text-white"
              >
                <Plus className="h-4 w-4" />
                {isEn ? 'New post' : 'منشور جديد'}
              </button>
            </div>
            <div className="glass-surface rounded-[1.75rem] p-4 text-[11px] leading-relaxed text-slate-500 dark:text-slate-400">
              <p className="font-mono-num font-bold text-slate-700 dark:text-slate-200">
                {totalPosts} {isEn ? 'posts' : 'منشور'}
                {railData.withVideo > 0
                  ? ` · ${railData.withVideo} ${isEn ? 'videos loaded' : 'فيديو محمّل'}`
                  : ''}
              </p>
            </div>
          </div>
        </aside>

        {/* ---- Central feed column ---- */}
        <main className="min-w-0 space-y-5 pb-24 lg:pb-0">
      {section === 'chat' ? (
        <Suspense fallback={<div className="glass-surface rounded-[1.75rem] p-8 text-center text-xs text-slate-500">{isEn ? 'Loading chats…' : 'جاري تحميل المحادثات…'}</div>}>
          <InternalChatView operatorProfile={operatorProfile} onUnreadChange={onUnreadChatChange} embedded />
        </Suspense>
      ) : section === 'notes' ? (
        <Suspense fallback={<div className="glass-surface rounded-[1.75rem] p-8 text-center text-xs text-slate-500">{isEn ? 'Loading notes…' : 'جاري تحميل الملاحظات…'}</div>}>
          <CommunityNotesView />
        </Suspense>
      ) : section === 'games' ? (
        <div className="mx-auto w-full max-w-2xl space-y-4" data-testid="community-games-section">
          <CommunityGamesPanel isEn={isEn} onOpenSudoku={onOpenSudoku} />
        </div>
      ) : (
      <>
      {/* Feed / Shorts switch */}
      <div
        className="glass-surface flex rounded-full p-1"
        role="tablist"
        aria-label={isEn ? 'Community view' : 'عرض المجتمع'}
        data-testid="community-mode-tabs"
      >
        <button
          type="button"
          role="tab"
          aria-selected={feedMode === 'feed'}
          data-testid="community-mode-feed"
          onClick={() => setSection('posts')}
          className={`flex flex-1 items-center justify-center gap-2 rounded-full px-4 py-2.5 text-sm font-extrabold transition ${
            feedMode === 'feed'
              ? 'community-gradient text-white shadow-lg'
              : 'text-slate-600 hover:text-slate-900 dark:text-slate-300 dark:hover:text-white'
          }`}
        >
          <Newspaper className="h-4 w-4" />
          {isEn ? 'Posts Feed' : 'المنشورات'}
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={feedMode === 'shorts'}
          data-testid="community-mode-shorts"
          onClick={() => setSection('shorts')}
          className={`flex flex-1 items-center justify-center gap-2 rounded-full px-4 py-2.5 text-sm font-extrabold transition ${
            feedMode === 'shorts'
              ? 'community-gradient text-white shadow-lg'
              : 'text-slate-600 hover:text-slate-900 dark:text-slate-300 dark:hover:text-white'
          }`}
        >
          <Clapperboard className="h-4 w-4" />
          {isEn ? 'Shorts' : 'المقاطع القصيرة'}
        </button>
      </div>

      {/* Composer Card */}
      {feedMode === 'feed' && (
      <div className="community-composer glass-surface rounded-[1.75rem] p-4 sm:p-5 space-y-3.5" data-testid="community-composer">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2.5">
            <div className="w-9 h-9 rounded-xl accent-btn text-white flex items-center justify-center text-xs font-bold">
              {getInitials(operatorProfile.name)}
            </div>
            <div>
              <h2 className="text-sm font-bold text-slate-900 dark:text-white flex items-center gap-1.5">
                <MessageSquarePlus className="w-4 h-4 text-sky-500" />
                <span>{isEn ? 'Share a Team Update' : 'شارك تحديثاً للفريق'}</span>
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
                  title={badgeError ? toUserFacingError(badgeError, isEn ? 'Weak connection — will sync later' : 'الاتصال ضعيف — سيُزامن لاحقاً', isEn) : undefined}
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
                        ? 'Offline — will sync later'
                        : 'غير متصل — سيُزامن لاحقاً'
                      : postsQueued > 0
                      ? `${postsQueued} ${isEn ? 'queued' : 'بانتظار المزامنة'}`
                      : isSyncingNow
                      ? isEn
                        ? 'Syncing'
                        : 'جاري المزامنة'
                      : hasSyncError
                      ? isEn
                        ? 'Will sync later'
                        : 'سيُزامن لاحقاً'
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
            ref={composerRef}
            rows={4}
            maxLength={1500}
            value={postText}
            onChange={(e) => setPostText(e.target.value)}
            dir="auto"
            placeholder={
              isEn
                ? 'Write a field update, note, or milestone...'
                : 'اكتب خبراً، ملاحظة ميدانية، أو إنجازاً لمشاركته مع الفريق...'
            }
            className="w-full rounded-2xl border border-slate-300/80 dark:border-slate-700 bg-white/80 dark:bg-slate-900/70 p-3 text-xs text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-sky-500 resize-none"
          />

          {postImage && (
            <div className="relative inline-block">
              <img loading="lazy" decoding="async"
                src={postImage}
                alt={isEn ? 'Preview' : 'معاينة'}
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

          {videoStage === 'transcoding' && (
            <div
              data-testid="video-transcode-progress"
              className="rounded-2xl border border-sky-400/40 bg-sky-500/10 px-3.5 py-3 space-y-2"
            >
              <p className="flex items-center gap-2 text-xs font-bold text-sky-700 dark:text-sky-300">
                <Loader2 className="h-4 w-4 animate-spin" />
                {isEn
                  ? 'Compressing video into quality versions…'
                  : 'جاري ضغط الفيديو وإنشاء نسخ الجودة…'}
                <span className="font-mono-num">{Math.round(videoProgress * 100)}%</span>
                <button
                  type="button"
                  onClick={() => transcodeAbortRef.current?.abort()}
                  className="ms-auto rounded-lg bg-rose-500/15 px-2 py-1 text-[11px] font-bold text-rose-600 dark:text-rose-300"
                >
                  {isEn ? 'Cancel' : 'إلغاء'}
                </button>
              </p>
              <div className="h-2 overflow-hidden rounded-full bg-slate-400/25">
                <div
                  className="community-gradient h-full rounded-full transition-all"
                  style={{ width: `${Math.round(videoProgress * 100)}%` }}
                />
              </div>
              <p className="text-[11px] text-slate-500 dark:text-slate-400">
                {isEn
                  ? 'Compression runs on your device in real time — keep this tab open.'
                  : 'الضغط يعمل على جهازك لحظياً — أبقِ هذه الصفحة مفتوحة.'}
              </p>
            </div>
          )}

          {videoDraft && videoStage !== 'transcoding' && (
            <div
              data-testid="video-draft-preview"
              className="flex items-center gap-3 rounded-2xl border border-violet-400/40 bg-violet-500/10 px-3.5 py-3"
            >
              {videoDraft.posterDataUrl ? (
                <img loading="lazy" decoding="async"
                  src={videoDraft.posterDataUrl}
                  alt=""
                  className="h-14 w-14 shrink-0 rounded-xl object-cover"
                />
              ) : (
                <span className="community-gradient flex h-14 w-14 shrink-0 items-center justify-center rounded-xl text-white">
                  <Film className="h-6 w-6" />
                </span>
              )}
              <div className="min-w-0 flex-1 text-xs">
                <p className="font-extrabold text-slate-800 dark:text-slate-100">
                  {isEn ? 'Video ready' : 'الفيديو جاهز'} ·{' '}
                  <span className="font-mono-num">{formatDuration(videoDraft.probe.durationSec)}</span>
                  {videoDraft.probe.height > videoDraft.probe.width
                    ? ` · ${isEn ? 'will also appear in Shorts' : 'سيظهر أيضاً ضمن المقاطع القصيرة'}`
                    : ''}
                </p>
                <p className="mt-0.5 text-slate-500 dark:text-slate-400">
                  {videoDraft.renditions
                    .map(
                      (r) =>
                        `${r.plan.label} (${formatBytes(r.blob.size, isEn)})`
                    )
                    .join(' · ')}
                </p>
                {videoStage === 'uploading' && (
                  <div className="mt-2 h-2 overflow-hidden rounded-full bg-slate-400/25">
                    <div
                      className="community-gradient h-full rounded-full transition-all"
                      style={{ width: `${Math.round(videoProgress * 100)}%` }}
                    />
                  </div>
                )}
              </div>
              <button
                type="button"
                onClick={() => setVideoDraft(null)}
                disabled={isPublishing}
                aria-label={isEn ? 'Remove attached video' : 'إزالة الفيديو'}
                className="shrink-0 rounded-full bg-slate-900/70 p-1.5 text-white hover:bg-rose-600"
              >
                <X className="h-4 w-4" />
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
              <button
                type="button"
                data-testid="attach-video-btn"
                onClick={() => videoInputRef.current?.click()}
                disabled={videoStage === 'transcoding' || isPublishing}
                className="ms-2 inline-flex items-center gap-1.5 px-3 py-2 rounded-xl glass-subtle text-xs font-semibold text-slate-700 dark:text-slate-200 hover:brightness-95 transition-all disabled:opacity-50"
              >
                <Video className="w-4 h-4 text-violet-500" />
                <span>{isEn ? 'Attach Video' : 'إرفاق فيديو'}</span>
              </button>
              <input
                ref={videoInputRef}
                type="file"
                accept="video/mp4,video/webm,video/quicktime,video/*"
                onChange={handleVideoPick}
                className="hidden"
              />
              <p className="mt-1.5 text-[10px] leading-relaxed text-slate-400 dark:text-slate-500">
                {isEn
                  ? 'Video: up to 90s / 30MB before compression; quality versions are created on your device.'
                  : 'الفيديو: حتى 90 ثانية أو 30 ميغابايت قبل الضغط، وتُنشأ نسخ الجودة على جهازك.'}
              </p>
            </div>

            <button
              type="submit"
              disabled={
                isPublishing ||
                isCompressingImg ||
                videoStage === 'transcoding' ||
                (!postText.trim() && !postImage && !videoDraft)
              }
              className="community-publish-btn inline-flex items-center gap-1.5 px-5 py-2.5 rounded-2xl text-white text-sm font-extrabold shadow-sm disabled:opacity-50"
            >
              {isPublishing ? (
                <Loader2 className="w-4 h-4 animate-spin" />
              ) : (
                <Send className={`w-3.5 h-3.5 ${!isRtl ? 'rotate-180' : ''}`} />
              )}
              <span>{isEn ? 'Publish' : 'نشر'}</span>
            </button>
          </div>
        </form>
      </div>
      )}

      {/* Quick Search / Filter Bar */}
      {feedMode === 'feed' && posts.length > 0 && (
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
            {searchQuery ? `${filteredPosts.length} / ${posts.length}` : totalPosts || posts.length}
          </span>
        </div>
      )}

      {/* Offline Pending Outbox Posts */}
      {feedMode === 'feed' && (() => {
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
                  <p dir="auto" className="text-xs sm:text-sm text-slate-800 dark:text-slate-200 whitespace-pre-line leading-relaxed">
                    {qp.text}
                  </p>
                )}
                {qp.imageDataUrl && (
                  <img loading="lazy" decoding="async"
                    src={qp.imageDataUrl}
                    alt={isEn ? 'Queued post' : 'منشور بانتظار الإرسال'}
                    className="w-full max-h-72 object-cover rounded-2xl border border-amber-300/60"
                  />
                )}
              </article>
            ))}
          </div>
        );
      })()}

      {/* Shorts / Reels: vertical snap, muted autoplay for the visible one */}
      {feedMode === 'shorts' && (
        <div data-testid="community-shorts" className="space-y-4">
          {shortsLoading && shorts.length === 0 ? (
            skeletonCards(2)
          ) : shorts.length === 0 ? (
            <div className="glass-surface rounded-[1.75rem] p-8 text-center text-sm text-slate-500 dark:text-slate-400 space-y-3">
              <Clapperboard className="mx-auto h-8 w-8 text-violet-400" />
              <p>
                {isEn
                  ? 'No video posts yet. Publish a video and it will appear here in Shorts.'
                  : 'لا توجد مقاطع بعد. انشر مقطعاً وسيظهر هنا.'}
              </p>
              <button
                type="button"
                onClick={focusComposer}
                className="community-publish-btn rounded-2xl px-4 py-2.5 text-sm font-extrabold text-white"
              >
                {isEn ? 'Publish a video' : 'انشر فيديو'}
              </button>
            </div>
          ) : (
            <>
              <div className="mx-auto w-full max-w-[430px] space-y-4">
                {shorts.map((post) => (
                  <section
                    key={post.id}
                    data-short-id={post.id}
                    data-testid="community-short-card"
                    className="relative h-[min(78dvh,720px)] snap-start overflow-hidden rounded-[1.75rem] bg-black shadow-2xl"
                  >
                    {post.video && (
                      <Suspense
                        fallback={
                          <div className="flex h-full items-center justify-center text-white">
                            <Loader2 className="h-8 w-8 animate-spin" />
                          </div>
                        }
                      >
                        <CommunityVideoPlayer
                          video={post.video}
                          isEn={isEn}
                          shortsMode
                          active={activeShortId === post.id}
                          testId={`community-short-player-${post.id}`}
                        />
                      </Suspense>
                    )}
                    <div className="pointer-events-none absolute inset-x-0 top-0 bg-gradient-to-b from-black/65 to-transparent p-4 pb-10 text-white">
                      <p className="text-sm font-extrabold">{post.authorName}</p>
                      {post.text && (
                        <p dir="auto" className="mt-1 line-clamp-2 text-xs leading-relaxed text-white/85">
                          {post.text}
                        </p>
                      )}
                    </div>
                    <div className="absolute inset-x-3 bottom-3 z-20">
                      {renderPostTranslation(post, true)}
                    </div>
                  </section>
                ))}
              </div>
              <div ref={shortsSentinelRef} className="h-2" />
              {shortsLoading && (
                <p className="flex items-center justify-center gap-2 py-2 text-xs font-semibold text-slate-500 dark:text-slate-400">
                  <Loader2 className="h-4 w-4 animate-spin" />
                  {isEn ? 'Loading more shorts…' : 'جارٍ تحميل المزيد من المقاطع القصيرة…'}
                </p>
              )}
              {!shortsHasMore && shorts.length > 0 && (
                <p className="py-2 text-center text-[11px] text-slate-400">
                  {isEn ? 'You reached the end of Shorts.' : 'وصلت إلى نهاية المقاطع القصيرة.'}
                </p>
              )}
            </>
          )}
        </div>
      )}

      {/* Feed List */}
      {feedMode === 'feed' && (<>
      {isLoading && posts.length === 0 ? (
        skeletonCards(3)
      ) : filteredPosts.length === 0 ? (
        <div className="glass-surface rounded-3xl p-8 text-center text-xs text-slate-500 dark:text-slate-400 space-y-2">
          <p>
            {posts.length === 0
              ? isEn
                ? 'No posts shared yet. Start by sharing the first update above!'
                : 'لا توجد منشورات بعد. كن أول من يشارك تحديثاً مع الفريق!'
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
                data-community-post-id={post.id}
                data-testid={post.isPinned ? 'pinned-welcome-post-card' : 'community-post-card'}
                className={`community-post-card wfm-offscreen-skip glass-surface rounded-[1.75rem] p-4 sm:p-5 space-y-3 ${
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
                      <img loading="lazy" decoding="async"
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
                        <h3 dir="auto" className="text-sm font-bold text-slate-900 dark:text-white truncate">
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
                            <span dir="auto" className="truncate max-w-[220px]">{post.authorBio}</span>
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
                      dir="auto"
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
                        dir="auto"
                        data-testid="community-post-title"
                        className="text-sm sm:text-base font-bold text-slate-900 dark:text-white leading-snug"
                      >
                        {post.title}
                      </h4>
                    )}
                    {post.text && (
                      <p dir="auto" className="text-xs sm:text-sm text-slate-800 dark:text-slate-200 whitespace-pre-line leading-relaxed">
                        {post.text}
                      </p>
                    )}
                  </div>
                )}

                {!isEditing && renderPostTranslation(post)}

                {post.imageDataUrl && (
                  <div className="pt-1">
                    <img loading="lazy" decoding="async"
                      src={post.imageDataUrl}
                      alt={post.authorName}
                      onClick={() => setLightboxImage(post.imageDataUrl!)}
                      className="community-post-media border border-slate-200/70 dark:border-slate-700/70 cursor-pointer hover:opacity-95 transition-opacity"
                    />
                  </div>
                )}

                {post.video && (
                  <Suspense
                    fallback={
                      <div className="flex aspect-video w-full items-center justify-center rounded-[1.25rem] bg-black text-white">
                        <Loader2 className="h-8 w-8 animate-spin" />
                      </div>
                    }
                  >
                    <CommunityVideoPlayer
                      video={post.video}
                      isEn={isEn}
                      testId={`community-post-video-${post.id}`}
                    />
                  </Suspense>
                )}

                {/* تعليقات البوست */}
                <div className="community-action-bar" data-testid={`post-comments-section-${post.id}`}>
                  {(() => {
                    const myKey = isOwner ? 'system_admin' : myUserKey;
                    const likedByMe = Boolean(myKey && (post.likedBy || []).includes(myKey));
                    const likeCount = post.likedBy?.length || 0;
                    return (
                      <button
                        type="button"
                        onClick={() => void handleToggleLike(post)}
                        data-testid={`post-like-btn-${post.id}`}
                        aria-pressed={likedByMe}
                        aria-label={isEn ? 'Like' : 'إعجاب'}
                        className={`inline-flex items-center gap-1.5 rounded-lg px-2 py-1 text-[11px] font-bold transition active:scale-95 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-rose-400/60 ${
                          likedByMe
                            ? 'bg-rose-500/15 text-rose-600 dark:text-rose-300'
                            : 'glass-subtle text-slate-600 dark:text-slate-300 hover:text-rose-500'
                        }`}
                      >
                        <Heart
                          key={likedByMe ? 'liked' : 'unliked'}
                          className={`w-3.5 h-3.5 ${likedByMe ? 'wfm-like-pop' : ''}`}
                          aria-hidden="true"
                          fill={likedByMe ? 'currentColor' : 'none'}
                        />
                        <span>{isEn ? 'Like' : 'إعجاب'}</span>
                        {likeCount > 0 && (
                          <span data-testid={`post-like-count-${post.id}`} className="font-mono-num text-[10px]">
                            {likeCount}
                          </span>
                        )}
                      </button>
                    );
                  })()}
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
                            <p dir="auto" className="mt-0.5 text-xs text-slate-800 dark:text-slate-200 whitespace-pre-line leading-relaxed">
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
                          dir="auto"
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

      {/* Infinite-scroll sentinel + explicit fallback */}
      {!searchQuery && (
        <div className="space-y-3">
          <div ref={sentinelRef} className="h-2" data-testid="posts-scroll-sentinel" />
          {isLoadingMore && skeletonCards(1)}
          {hasMore && !isLoadingMore && (
            <button
              type="button"
              data-testid="posts-load-more-btn"
              onClick={() => void loadMorePosts()}
              className="glass-surface mx-auto flex items-center gap-2 rounded-full px-5 py-2.5 text-sm font-extrabold text-slate-700 dark:text-slate-100"
            >
              {isEn ? 'Load more posts' : 'تحميل المزيد من المنشورات'}
            </button>
          )}
          {!hasMore && posts.length > 0 && (
            <p className="py-2 text-center text-[11px] text-slate-400 dark:text-slate-500">
              {isEn ? 'You reached the end of the feed.' : 'وصلت إلى نهاية الخلاصة.'}
            </p>
          )}
        </div>
      )}
      </>)}
      </>
      )}
        </main>

        {/* ---- Trending / active members rail (real data only) ---- */}
        {(section === 'posts' || section === 'shorts') && (
        <aside className="hidden xl:block" data-testid="community-side-rail">
          <div className="community-sticky space-y-4">
            <section className="glass-surface rounded-[1.75rem] p-4">
              <h3 className="community-rail-title flex items-center gap-2 text-slate-900 dark:text-white">
                <TrendingUp className="h-4 w-4 text-sky-500" />
                {isEn ? 'Trending in the community' : 'الرائج في المجتمع'}
              </h3>
              {railData.tags.length > 0 ? (
                <div className="mt-3 flex flex-wrap gap-1.5">
                  {railData.tags.map(({ tag, count }) => (
                    <button
                      key={tag}
                      type="button"
                      onClick={() => {
                        setSection('posts');
                        setSearchQuery(tag);
                      }}
                      className="community-chip text-sky-700 dark:text-sky-300"
                    >
                      <Hash className="h-3 w-3" />
                      {tag.replace(/^#/, '')}
                      <span className="font-mono-num opacity-70">{count}</span>
                    </button>
                  ))}
                </div>
              ) : (
                <p className="mt-2 text-xs leading-relaxed text-slate-500 dark:text-slate-400">
                  {isEn
                    ? 'No hashtags yet — add #tags to posts and they will trend here.'
                    : 'لا وسوم بعد — أضف #وسماً في منشورك وسيظهر هنا.'}
                </p>
              )}
              {railData.pinned && (
                <div className="mt-3 rounded-2xl bg-sky-500/10 p-3 text-xs leading-relaxed text-slate-600 dark:text-slate-300">
                  <p className="mb-1 flex items-center gap-1 font-extrabold text-sky-700 dark:text-sky-300">
                    <Pin className="h-3.5 w-3.5" />
                    {isEn ? 'Pinned' : 'منشور مثبت'}
                  </p>
                  <p dir="auto" className="line-clamp-3">{railData.pinned.text}</p>
                </div>
              )}
              {railData.latest && (
                <p className="mt-3 text-[11px] text-slate-500 dark:text-slate-400">
                  {isEn ? 'Latest activity' : 'آخر نشاط'}: {railData.latest.authorName} ·{' '}
                  {formatRelativeTime(railData.latest.createdAt, language)}
                </p>
              )}
            </section>

            <section className="glass-surface rounded-[1.75rem] p-4">
              <h3 className="community-rail-title flex items-center gap-2 text-slate-900 dark:text-white">
                <Users className="h-4 w-4 text-violet-500" />
                {isEn ? 'Active members' : 'أعضاء نشطون'}
              </h3>
              {railData.authors.length > 0 ? (
                <ul className="mt-3 space-y-1">
                  {railData.authors.map((author) => (
                    <li key={author.name}>
                      <button
                        type="button"
                        onClick={() => {
                          setSection('posts');
                          setSearchQuery(author.name);
                        }}
                        className="flex w-full items-center gap-2.5 rounded-2xl px-2 py-2 text-start transition hover:bg-sky-500/10"
                      >
                        {author.avatar ? (
                          <img loading="lazy" decoding="async" src={author.avatar} alt="" className="h-9 w-9 rounded-xl object-cover" />
                        ) : (
                          <span className="community-gradient flex h-9 w-9 shrink-0 items-center justify-center rounded-xl text-[11px] font-extrabold text-white">
                            {getInitials(author.name)}
                          </span>
                        )}
                        <span className="min-w-0 flex-1">
                          <span dir="auto" className="block truncate text-xs font-extrabold text-slate-800 dark:text-slate-100">
                            {author.name}
                          </span>
                          {author.bio && (
                            <span dir="auto" className="block truncate text-[10px] text-slate-500 dark:text-slate-400">
                              {author.bio}
                            </span>
                          )}
                        </span>
                        <span className="font-mono-num shrink-0 rounded-full bg-violet-500/15 px-2 py-0.5 text-[10px] font-bold text-violet-700 dark:text-violet-300">
                          {author.count} {isEn ? 'posts' : 'منشور'}
                        </span>
                      </button>
                    </li>
                  ))}
                </ul>
              ) : (
                <p className="mt-2 text-xs text-slate-500 dark:text-slate-400">
                  {isEn ? 'Members will appear here as they post.' : 'سيظهر الأعضاء هنا عند النشر.'}
                </p>
              )}
            </section>

            <section className="glass-surface rounded-[1.75rem] p-4" data-testid="community-games-rail">
              <h3 className="community-rail-title flex items-center gap-2 text-slate-900 dark:text-white">
                <Gamepad2 className="h-4 w-4 text-violet-500" />
                {isEn ? 'Games' : 'الألعاب'}
              </h3>
              <p className="mt-1.5 text-xs leading-relaxed text-slate-500 dark:text-slate-400">
                {isEn
                  ? 'Memory cards, snake, and guessing — scores stay on this device.'
                  : 'ذاكرة بطاقات وثعبان وتخمين — الدرجات محفوظة على جهازك.'}
              </p>
              <button
                type="button"
                data-testid="community-games-open-btn"
                onClick={() => setSection('games')}
                className="community-publish-btn mt-3 flex w-full items-center justify-center gap-2 rounded-2xl px-4 py-2.5 text-sm font-extrabold text-white"
              >
                <Gamepad2 className="h-4 w-4" />
                {isEn ? 'Play now' : 'العب الآن'}
              </button>
            </section>
          </div>
        </aside>
        )}
      </div>

      {/* Mobile bottom bar + floating create button */}
      {(section === 'posts' || section === 'shorts') && (
      <button
        type="button"
        data-testid="community-fab"
        onClick={focusComposer}
        aria-label={isEn ? 'Create post' : 'إنشاء منشور'}
        className="community-fab"
      >
        <Plus className="h-6 w-6" />
      </button>
      )}
      <nav
        data-testid="community-bottom-bar"
        aria-label={isEn ? 'Community' : 'المجتمع'}
        className="community-bottom-bar lg:hidden"
      >
        {navItems.map((item) => {
          const Icon = item.icon;
          return (
            <button
              key={item.id}
              type="button"
              data-testid={`community-bottom-${item.id}`}
              data-active={item.active}
              onClick={item.onClick}
              className={`relative flex flex-1 flex-col items-center gap-0.5 rounded-2xl px-1 py-2 text-[10px] font-extrabold ${
                item.active
                  ? 'community-gradient text-white shadow'
                  : 'text-slate-600 dark:text-slate-300'
              }`}
            >
              <Icon className="h-5 w-5" />
              {item.label}
              {item.badge ? (
                <span className="absolute end-2 top-1 rounded-full bg-rose-500 px-1.5 py-0.5 text-[9px] font-bold text-white">
                  {item.badge}
                </span>
              ) : null}
            </button>
          );
        })}
      </nav>

      {/* Simple Lightbox Preview */}
      {lightboxImage && (
        <div
          onClick={() => setLightboxImage(null)}
          className="fixed inset-0 z-50 bg-slate-950/85 backdrop-blur-sm flex items-center justify-center p-4"
        >
          <button
            type="button"
            onClick={() => setLightboxImage(null)}
            aria-label={isEn ? 'Close image preview' : 'إغلاق معاينة الصورة'}
            className="absolute top-4 right-4 p-2 rounded-full bg-white/10 text-white hover:bg-white/20"
          >
            <X className="w-5 h-5" />
          </button>
          <img loading="lazy" decoding="async"
            src={lightboxImage}
            alt={isEn ? 'Full preview' : 'معاينة كاملة'}
            className="max-w-full max-h-[88vh] rounded-2xl shadow-2xl object-contain"
          />
        </div>
      )}
    </div>
  );
};
