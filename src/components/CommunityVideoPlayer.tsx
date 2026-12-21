import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Gauge,
  Loader2,
  Maximize,
  Pause,
  Play,
  Settings,
  Volume2,
  VolumeX,
  Check,
} from 'lucide-react';
import type { SocialPostVideo } from '../utils/socialClient';
import {
  adaptDecision,
  estimateBandwidthKbps,
  formatBytes,
  formatDuration,
  pickRenditionIndex,
  readConnectionEstimate,
} from '../utils/videoQuality';

/**
 * Community video player with a gear settings menu (manual quality +
 * playback speed) and Auto quality that adapts the rendition FILE to the
 * estimated connection speed and buffer health. This is deliberately not
 * claimed as HLS/DASH ABR: switching preserves time/playing state.
 */

const PREFS_KEY = 'wfm_community_video_prefs_v1';
const SPEEDS = [0.5, 0.75, 1, 1.25, 1.5, 2];

interface VideoPrefs {
  speed: number;
  quality: 'auto' | string; // 'auto' or a rendition label like '480p'
}

function loadPrefs(): VideoPrefs {
  try {
    const raw = window.localStorage.getItem(PREFS_KEY);
    if (raw) {
      const parsed = JSON.parse(raw) as Partial<VideoPrefs>;
      return {
        speed: SPEEDS.includes(parsed.speed as number) ? (parsed.speed as number) : 1,
        quality: typeof parsed.quality === 'string' ? parsed.quality : 'auto',
      };
    }
  } catch {
    // ignore
  }
  return { speed: 1, quality: 'auto' };
}

function savePrefs(prefs: VideoPrefs) {
  try {
    window.localStorage.setItem(PREFS_KEY, JSON.stringify(prefs));
  } catch {
    // ignore
  }
}

export interface CommunityVideoPlayerProps {
  video: SocialPostVideo;
  isEn: boolean;
  /** Shorts mode: fill the snap viewport, loop, start muted. */
  shortsMode?: boolean;
  /** Shorts visibility: play when true, pause when false. */
  active?: boolean;
  testId?: string;
}

export const CommunityVideoPlayer: React.FC<CommunityVideoPlayerProps> = ({
  video,
  isEn,
  shortsMode = false,
  active = false,
  testId,
}) => {
  const renditions = useMemo(
    () => [...video.renditions].sort((a, b) => b.height - a.height),
    [video.renditions]
  );
  const videoRef = useRef<HTMLVideoElement>(null);
  const rootRef = useRef<HTMLDivElement>(null);
  const [prefs, setPrefs] = useState<VideoPrefs>(() =>
    typeof window === 'undefined' ? { speed: 1, quality: 'auto' } : loadPrefs()
  );
  const [renditionIdx, setRenditionIdx] = useState<number>(() => {
    const manual = renditions.findIndex((r) => r.label === prefs.quality);
    if (prefs.quality !== 'auto' && manual >= 0) return manual;
    return Math.max(0, pickRenditionIndex(renditions, estimateBandwidthKbps(readConnectionEstimate())));
  });
  const [isPlaying, setIsPlaying] = useState(false);
  const [isMuted, setIsMuted] = useState(shortsMode);
  const [currentTime, setCurrentTime] = useState(0);
  const [duration, setDuration] = useState(video.durationSec || 0);
  const [isBuffering, setIsBuffering] = useState(false);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [settingsTab, setSettingsTab] = useState<'quality' | 'speed'>('quality');
  const lastStallAtRef = useRef(0);
  const lastSwitchAtRef = useRef(0);
  const pendingSeekRef = useRef<{ time: number; play: boolean } | null>(null);

  const current = renditions[Math.min(renditionIdx, renditions.length - 1)] || renditions[0];

  const updatePrefs = useCallback((next: VideoPrefs) => {
    setPrefs(next);
    savePrefs(next);
  }, []);

  const switchRendition = useCallback(
    (nextIdx: number) => {
      const el = videoRef.current;
      if (!el || nextIdx === renditionIdx || !renditions[nextIdx]) return;
      pendingSeekRef.current = { time: el.currentTime, play: !el.paused };
      lastSwitchAtRef.current = Date.now();
      setRenditionIdx(nextIdx);
    },
    [renditionIdx, renditions]
  );

  // Apply source switch preserving position/state.
  useEffect(() => {
    const el = videoRef.current;
    if (!el || !current?.url) return;
    if (el.dataset.mediaId === current.mediaId) return;
    el.dataset.mediaId = current.mediaId;
    el.src = current.url;
    el.load();
    const pending = pendingSeekRef.current;
    const onMeta = () => {
      el.removeEventListener('loadedmetadata', onMeta);
      if (pending && pending.time > 0) {
        try {
          el.currentTime = pending.time;
        } catch {
          // ignore
        }
      }
      if (pending?.play || (shortsMode && active)) {
        void el.play().catch(() => undefined);
      }
      pendingSeekRef.current = null;
    };
    el.addEventListener('loadedmetadata', onMeta);
    return () => el.removeEventListener('loadedmetadata', onMeta);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [current?.mediaId]);

  // Playback speed from prefs.
  useEffect(() => {
    if (videoRef.current) videoRef.current.playbackRate = prefs.speed;
  }, [prefs.speed, current?.mediaId]);

  // Shorts autoplay/pause by visibility.
  useEffect(() => {
    if (!shortsMode) return;
    const el = videoRef.current;
    if (!el) return;
    if (active) {
      el.muted = isMuted;
      void el.play().catch(() => {
        el.muted = true;
        setIsMuted(true);
        void el.play().catch(() => undefined);
      });
    } else {
      el.pause();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [shortsMode, active]);

  // Auto adaptation: check buffer health + connection every 3s while playing.
  useEffect(() => {
    if (prefs.quality !== 'auto' || renditions.length < 2) return;
    const timer = window.setInterval(() => {
      const el = videoRef.current;
      if (!el || el.paused || el.ended) return;
      if (Date.now() - lastSwitchAtRef.current < 6000) return;
      let bufferedAhead = 0;
      try {
        for (let i = 0; i < el.buffered.length; i += 1) {
          if (el.buffered.start(i) <= el.currentTime && el.currentTime <= el.buffered.end(i)) {
            bufferedAhead = el.buffered.end(i) - el.currentTime;
          }
        }
      } catch {
        bufferedAhead = 0;
      }
      const decision = adaptDecision({
        current,
        renditions,
        bufferedAheadSec: bufferedAhead,
        stalledRecently: Date.now() - lastStallAtRef.current < 5000,
        bandwidthKbps: estimateBandwidthKbps(readConnectionEstimate()),
      });
      if (decision === 'downgrade') switchRendition(Math.min(renditions.length - 1, renditionIdx + 1));
      if (decision === 'upgrade') switchRendition(Math.max(0, renditionIdx - 1));
    }, 3000);
    return () => window.clearInterval(timer);
  }, [prefs.quality, renditions, current, renditionIdx, switchRendition]);

  const togglePlay = () => {
    const el = videoRef.current;
    if (!el) return;
    if (el.paused) void el.play().catch(() => undefined);
    else el.pause();
  };

  const toggleMute = () => {
    const el = videoRef.current;
    if (!el) return;
    el.muted = !el.muted;
    setIsMuted(el.muted);
  };

  const seek = (value: number) => {
    const el = videoRef.current;
    if (!el) return;
    el.currentTime = value;
    setCurrentTime(value);
  };

  const goFullscreen = () => {
    const root = rootRef.current;
    if (!root) return;
    if (document.fullscreenElement) void document.exitFullscreen().catch(() => undefined);
    else void root.requestFullscreen?.().catch(() => undefined);
  };

  if (!current) return null;

  return (
    <div
      ref={rootRef}
      data-testid={testId || 'community-video-player'}
      dir={isEn ? 'ltr' : 'rtl'}
      className={`relative overflow-hidden bg-black ${
        shortsMode ? 'h-full w-full' : 'rounded-[1.25rem] border border-slate-700/40'
      }`}
    >
      <video
        ref={videoRef}
        data-testid="community-video-element"
        poster={video.posterDataUrl}
        playsInline
        loop={shortsMode}
        muted={isMuted}
        preload={shortsMode ? 'auto' : 'metadata'}
        onClick={togglePlay}
        onPlay={() => setIsPlaying(true)}
        onPause={() => setIsPlaying(false)}
        onTimeUpdate={(e) => setCurrentTime(e.currentTarget.currentTime)}
        onLoadedMetadata={(e) => {
          if (Number.isFinite(e.currentTarget.duration)) setDuration(e.currentTarget.duration);
          e.currentTarget.playbackRate = prefs.speed;
        }}
        onWaiting={() => {
          setIsBuffering(true);
          lastStallAtRef.current = Date.now();
        }}
        onPlaying={() => setIsBuffering(false)}
        onCanPlay={() => setIsBuffering(false)}
        className={
          shortsMode
            ? 'h-full w-full object-contain'
            : 'w-full max-h-[32rem] object-contain bg-black'
        }
      />

      {!isPlaying && (
        <button
          type="button"
          onClick={togglePlay}
          aria-label={isEn ? 'Play video' : 'تشغيل الفيديو'}
          className="absolute inset-0 flex items-center justify-center bg-black/25"
        >
          <span className="community-gradient flex h-16 w-16 items-center justify-center rounded-full text-white shadow-2xl">
            <Play className="h-7 w-7 translate-x-0.5" fill="currentColor" />
          </span>
        </button>
      )}
      {isBuffering && isPlaying && (
        <div className="pointer-events-none absolute inset-0 flex items-center justify-center">
          <Loader2 className="h-9 w-9 animate-spin text-white/90" />
        </div>
      )}

      {/* Quality badge */}
      <span
        data-testid="community-video-quality-badge"
        className="absolute top-2.5 start-2.5 rounded-full bg-black/55 px-2 py-0.5 text-[10px] font-bold text-white backdrop-blur"
      >
        {prefs.quality === 'auto' ? `${isEn ? 'Auto' : 'تلقائي'} · ` : ''}
        {current.label}
      </span>

      {/* Controls */}
      <div className="absolute inset-x-0 bottom-0 bg-gradient-to-t from-black/80 via-black/35 to-transparent px-3 pb-2.5 pt-8 text-white">
        <input
          type="range"
          min={0}
          max={Math.max(1, duration)}
          step={0.1}
          value={Math.min(currentTime, duration || 0)}
          onChange={(e) => seek(Number(e.target.value))}
          aria-label={isEn ? 'Seek' : 'التقديم'}
          className="w-full accent-sky-400"
        />
        <div className="flex items-center gap-1.5">
          <button
            type="button"
            onClick={togglePlay}
            aria-label={isPlaying ? (isEn ? 'Pause' : 'إيقاف مؤقت') : isEn ? 'Play' : 'تشغيل'}
            className="rounded-full p-2 hover:bg-white/15"
          >
            {isPlaying ? <Pause className="h-5 w-5" /> : <Play className="h-5 w-5" />}
          </button>
          <button
            type="button"
            onClick={toggleMute}
            aria-label={isMuted ? (isEn ? 'Unmute' : 'تشغيل الصوت') : isEn ? 'Mute' : 'كتم الصوت'}
            className="rounded-full p-2 hover:bg-white/15"
          >
            {isMuted ? <VolumeX className="h-5 w-5" /> : <Volume2 className="h-5 w-5" />}
          </button>
          <span dir="ltr" className="font-mono-num text-[11px] text-white/85">
            {formatDuration(currentTime)} / {formatDuration(duration)}
          </span>
          <span className="flex-1" />
          {prefs.speed !== 1 && (
            <span className="rounded-full bg-white/15 px-2 py-0.5 text-[10px] font-bold">
              {prefs.speed}×
            </span>
          )}
          <div className="relative">
            <button
              type="button"
              data-testid="community-video-settings-btn"
              onClick={() => setSettingsOpen((v) => !v)}
              aria-label={isEn ? 'Video settings' : 'إعدادات الفيديو'}
              aria-expanded={settingsOpen}
              className={`rounded-full p-2 hover:bg-white/15 ${settingsOpen ? 'bg-white/20' : ''}`}
            >
              <Settings className={`h-5 w-5 transition-transform ${settingsOpen ? 'rotate-45' : ''}`} />
            </button>
            {settingsOpen && (
              <div
                data-testid="community-video-settings-menu"
                className="absolute bottom-12 end-0 w-60 overflow-hidden rounded-2xl border border-white/15 bg-slate-950/95 shadow-2xl backdrop-blur"
              >
                <div className="flex border-b border-white/10">
                  <button
                    type="button"
                    onClick={() => setSettingsTab('quality')}
                    className={`flex flex-1 items-center justify-center gap-1.5 px-3 py-2.5 text-xs font-bold ${
                      settingsTab === 'quality' ? 'bg-sky-500/25 text-sky-200' : 'text-white/70'
                    }`}
                  >
                    <Gauge className="h-3.5 w-3.5" />
                    {isEn ? 'Quality' : 'الجودة'}
                  </button>
                  <button
                    type="button"
                    onClick={() => setSettingsTab('speed')}
                    className={`flex-1 px-3 py-2.5 text-xs font-bold ${
                      settingsTab === 'speed' ? 'bg-sky-500/25 text-sky-200' : 'text-white/70'
                    }`}
                  >
                    {isEn ? 'Speed' : 'سرعة التشغيل'}
                  </button>
                </div>
                {settingsTab === 'quality' ? (
                  <div className="max-h-64 overflow-y-auto p-1.5">
                    <button
                      type="button"
                      data-testid="community-video-quality-auto"
                      onClick={() => {
                        updatePrefs({ ...prefs, quality: 'auto' });
                        switchRendition(
                          Math.max(
                            0,
                            pickRenditionIndex(
                              renditions,
                              estimateBandwidthKbps(readConnectionEstimate())
                            )
                          )
                        );
                        setSettingsOpen(false);
                      }}
                      className="flex w-full items-center gap-2 rounded-xl px-2.5 py-2 text-start text-xs font-semibold hover:bg-white/10"
                    >
                      <span className="flex-1">
                        {isEn ? 'Auto (by connection speed)' : 'تلقائي (حسب سرعة الإنترنت)'}
                      </span>
                      {prefs.quality === 'auto' && <Check className="h-4 w-4 text-sky-300" />}
                    </button>
                    {renditions.map((rendition, idx) => (
                      <button
                        key={rendition.mediaId}
                        type="button"
                        data-testid={`community-video-quality-${rendition.label}`}
                        onClick={() => {
                          updatePrefs({ ...prefs, quality: rendition.label });
                          switchRendition(idx);
                          setSettingsOpen(false);
                        }}
                        className="flex w-full items-center gap-2 rounded-xl px-2.5 py-2 text-start text-xs font-semibold hover:bg-white/10"
                      >
                        <span className="flex-1">
                          {rendition.label}
                          <span className="ms-1.5 font-normal text-white/50">
                            {rendition.width}×{rendition.height} · {formatBytes(rendition.sizeBytes, isEn)}
                          </span>
                        </span>
                        {prefs.quality === rendition.label && (
                          <Check className="h-4 w-4 text-sky-300" />
                        )}
                      </button>
                    ))}
                  </div>
                ) : (
                  <div className="p-1.5">
                    {SPEEDS.map((speed) => (
                      <button
                        key={speed}
                        type="button"
                        data-testid={`community-video-speed-${speed}`}
                        onClick={() => {
                          updatePrefs({ ...prefs, speed });
                          setSettingsOpen(false);
                        }}
                        className="flex w-full items-center gap-2 rounded-xl px-2.5 py-2 text-start text-xs font-semibold hover:bg-white/10"
                      >
                        <span className="flex-1">
                          {speed}×{speed === 1 ? ` (${isEn ? 'Normal' : 'عادية'})` : ''}
                        </span>
                        {prefs.speed === speed && <Check className="h-4 w-4 text-sky-300" />}
                      </button>
                    ))}
                  </div>
                )}
              </div>
            )}
          </div>
          <button
            type="button"
            onClick={goFullscreen}
            aria-label={isEn ? 'Fullscreen' : 'ملء الشاشة'}
            className="rounded-full p-2 hover:bg-white/15"
          >
            <Maximize className="h-5 w-5" />
          </button>
        </div>
      </div>
    </div>
  );
};
