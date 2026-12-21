/**
 * Client-side video compression / multi-rendition encoding.
 *
 * Uses only built-in browser APIs (canvas.captureStream + MediaRecorder,
 * i.e. the device's native encoder) — no ffmpeg.wasm download, no paid
 * service, no server CPU. All renditions are encoded in ONE realtime pass:
 * a single <video> plays once while several canvases/recorders capture it
 * at different sizes/bitrates. If MediaRecorder is unavailable (older
 * Safari) and the original file already fits the caps, it is uploaded as a
 * single rendition instead of failing.
 */
import {
  planRenditions,
  VIDEO_MAX_DURATION_SEC,
  VIDEO_MAX_INPUT_BYTES,
  VIDEO_MAX_RENDITION_BYTES,
  type RenditionPlan,
} from './videoQuality';

export interface ProbedVideo {
  durationSec: number;
  width: number;
  height: number;
  hasAudio: boolean;
}

export interface EncodedRendition {
  plan: RenditionPlan;
  blob: Blob;
  mimeType: string;
  bitrateKbps: number;
}

export interface TranscodeResult {
  probe: ProbedVideo;
  posterDataUrl?: string;
  renditions: EncodedRendition[];
  /** True when the original file was kept as-is (no re-encode possible). */
  usedOriginal: boolean;
}

export class VideoCancelledError extends Error {
  constructor() {
    super('cancelled');
    this.name = 'VideoCancelledError';
  }
}

function loadVideoElement(file: File): Promise<{ video: HTMLVideoElement; url: string }> {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(file);
    const video = document.createElement('video');
    video.preload = 'metadata';
    video.muted = true;
    video.playsInline = true;
    video.src = url;
    video.onloadedmetadata = () => resolve({ video, url });
    video.onerror = () => {
      URL.revokeObjectURL(url);
      reject(new Error('unsupported-video'));
    };
  });
}

export async function probeVideoFile(file: File): Promise<ProbedVideo> {
  const { video, url } = await loadVideoElement(file);
  try {
    const anyVideo = video as HTMLVideoElement & {
      audioTracks?: { length: number };
      mozHasAudio?: boolean;
      webkitAudioDecodedByteCount?: number;
    };
    const hasAudio = Boolean(
      (anyVideo.audioTracks && anyVideo.audioTracks.length > 0) ||
        anyVideo.mozHasAudio ||
        (anyVideo.webkitAudioDecodedByteCount || 0) > 0 ||
        // Most phone clips carry audio; assume yes when detection is absent
        // so the ladder reserves audio bitrate (silent track is harmless).
        true
    );
    return {
      durationSec: Number.isFinite(video.duration) ? video.duration : 0,
      width: video.videoWidth,
      height: video.videoHeight,
      hasAudio,
    };
  } finally {
    URL.revokeObjectURL(url);
    video.removeAttribute('src');
  }
}

async function capturePoster(video: HTMLVideoElement): Promise<string | undefined> {
  try {
    const target = Math.min(1, Math.max(0, (video.duration || 2) / 4));
    await new Promise<void>((resolve) => {
      const onSeeked = () => {
        video.removeEventListener('seeked', onSeeked);
        resolve();
      };
      video.addEventListener('seeked', onSeeked);
      video.currentTime = target;
      window.setTimeout(resolve, 1200);
    });
    const scale = Math.min(1, 640 / Math.max(1, video.videoWidth));
    const canvas = document.createElement('canvas');
    canvas.width = Math.max(2, Math.round(video.videoWidth * scale));
    canvas.height = Math.max(2, Math.round(video.videoHeight * scale));
    const ctx = canvas.getContext('2d');
    if (!ctx) return undefined;
    ctx.drawImage(video, 0, 0, canvas.width, canvas.height);
    let dataUrl = canvas.toDataURL('image/jpeg', 0.72);
    if (dataUrl.length > 240_000) dataUrl = canvas.toDataURL('image/jpeg', 0.5);
    return dataUrl.length <= 260_000 ? dataUrl : undefined;
  } catch {
    return undefined;
  }
}

function pickRecorderMimeType(): string | null {
  if (typeof MediaRecorder === 'undefined') return null;
  const candidates = [
    'video/webm;codecs=vp9,opus',
    'video/webm;codecs=vp8,opus',
    'video/webm',
    'video/mp4;codecs=avc1,mp4a.40.2',
    'video/mp4',
  ];
  for (const candidate of candidates) {
    try {
      if (MediaRecorder.isTypeSupported(candidate)) return candidate;
    } catch {
      // keep trying
    }
  }
  return null;
}

/**
 * Bound simultaneous native encoders. Unknown RAM is common on mobile
 * browsers, so it deliberately selects the single-encoder path rather
 * than assuming that a many-core device also has enough memory.
 */
export function videoEncoderLimit(
  cores?: number,
  deviceMemoryGb?: number,
  lowSpecMode = false,
): number {
  if (lowSpecMode) return 1;
  const c = typeof cores === 'number' && Number.isFinite(cores) && cores > 0
    ? Math.floor(cores)
    : 4;
  const memoryKnown = typeof deviceMemoryGb === 'number' && Number.isFinite(deviceMemoryGb) && deviceMemoryGb > 0;
  if (c <= 4 || !memoryKnown || deviceMemoryGb! <= 3) return 1;
  if (c <= 8 || deviceMemoryGb! <= 8) return 2;
  return 3;
}

/** Keep the lowest-resolution plans when the resource budget is smaller. */
export function limitVideoRenditionPlans(plans: RenditionPlan[], limit: number): RenditionPlan[] {
  const safeLimit = Number.isFinite(limit) ? Math.max(1, Math.floor(limit)) : 1;
  return plans.slice(-safeLimit);
}

export async function transcodeVideoFile(
  file: File,
  options?: {
    onProgress?: (ratio: number) => void;
    signal?: AbortSignal;
    isEn?: boolean;
  }
): Promise<TranscodeResult> {
  const isEn = Boolean(options?.isEn);
  if (!file.type.startsWith('video/')) {
    throw new Error(isEn ? 'Choose a valid video file.' : 'اختر ملف فيديو صالحاً.');
  }
  if (file.size > VIDEO_MAX_INPUT_BYTES) {
    throw new Error(
      isEn
        ? `Video is larger than ${Math.round(VIDEO_MAX_INPUT_BYTES / 1024 / 1024)}MB before compression. Choose a shorter clip.`
        : `حجم الفيديو قبل الضغط أكبر من ${Math.round(VIDEO_MAX_INPUT_BYTES / 1024 / 1024)}MB. اختر مقطعاً أقصر.`
    );
  }
  const probe = await probeVideoFile(file);
  if (!probe.width || !probe.height || !probe.durationSec) {
    throw new Error(
      isEn
        ? 'This video format cannot be read by the browser. Try MP4 or WebM.'
        : 'تعذر قراءة صيغة الفيديو في المتصفح. جرّب MP4 أو WebM.'
    );
  }
  if (probe.durationSec > VIDEO_MAX_DURATION_SEC) {
    throw new Error(
      isEn
        ? `Video is longer than ${VIDEO_MAX_DURATION_SEC} seconds. Trim it and try again.`
        : `مدة الفيديو أطول من ${VIDEO_MAX_DURATION_SEC} ثانية. قصّره ثم حاول مجدداً.`
    );
  }

  const nav = navigator as Navigator & { deviceMemory?: number };
  const lowSpecMode = typeof document !== 'undefined' &&
    document.documentElement.classList.contains('low-spec-mode');
  const encoderLimit = videoEncoderLimit(nav.hardwareConcurrency, nav.deviceMemory, lowSpecMode);
  const plannedRenditions = planRenditions({
    sourceWidth: probe.width,
    sourceHeight: probe.height,
    hasAudio: probe.hasAudio,
    weakDevice: encoderLimit === 1,
    durationSec: probe.durationSec,
  });
  // plans are ordered high-to-low; on constrained devices keep the
  // smallest valid output, preserving upload/playback while avoiding a
  // second recorder, canvas, and encoder in parallel.
  const plans = limitVideoRenditionPlans(plannedRenditions, encoderLimit);
  const mimeType = pickRecorderMimeType();

  // Fallback: keep the original when re-encoding is impossible but it fits.
  if (!mimeType) {
    if (file.size <= VIDEO_MAX_RENDITION_BYTES && /video\/(mp4|webm)/.test(file.type)) {
      const plan = plans[plans.length - 1] || {
        label: `${probe.height}p`,
        height: probe.height,
        width: probe.width,
        videoBitrateKbps: Math.round((file.size * 8) / probe.durationSec / 1000),
        audioBitrateKbps: 0,
      };
      return {
        probe,
        renditions: [
          {
            plan,
            blob: file,
            mimeType: file.type.split(';')[0],
            bitrateKbps: Math.round((file.size * 8) / probe.durationSec / 1000),
          },
        ],
        usedOriginal: true,
      };
    }
    throw new Error(
      isEn
        ? 'This browser cannot compress video. Try Chrome/Edge or a smaller MP4/WebM file.'
        : 'هذا المتصفح لا يدعم ضغط الفيديو. جرّب Chrome/Edge أو ملف MP4/WebM أصغر.'
    );
  }

  const { video, url } = await loadVideoElement(file);
  let audioCtx: AudioContext | null = null;
  let raf = 0;
  try {
    const posterDataUrl = await capturePoster(video);
    video.currentTime = 0;
    video.muted = false;
    video.volume = 1;

    // Route audio into the recorders only (never to the speakers).
    let audioTrack: MediaStreamTrack | null = null;
    try {
      const Ctx = window.AudioContext || (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
      if (Ctx) {
        audioCtx = new Ctx();
        const source = audioCtx.createMediaElementSource(video);
        const destination = audioCtx.createMediaStreamDestination();
        source.connect(destination);
        audioTrack = destination.stream.getAudioTracks()[0] || null;
        await audioCtx.resume().catch(() => undefined);
      }
    } catch {
      audioTrack = null;
    }

    interface RecorderJob {
      plan: RenditionPlan;
      canvas: HTMLCanvasElement;
      ctx: CanvasRenderingContext2D;
      recorder: MediaRecorder;
      chunks: Blob[];
      done: Promise<Blob>;
    }
    const jobs: RecorderJob[] = [];
    for (const plan of plans) {
      const canvas = document.createElement('canvas');
      canvas.width = plan.width;
      canvas.height = plan.height;
      const ctx = canvas.getContext('2d');
      if (!ctx || typeof canvas.captureStream !== 'function') continue;
      const stream = canvas.captureStream(30);
      if (audioTrack) stream.addTrack(audioTrack.clone());
      let recorder: MediaRecorder;
      try {
        recorder = new MediaRecorder(stream, {
          mimeType,
          videoBitsPerSecond: plan.videoBitrateKbps * 1000,
          audioBitsPerSecond: Math.max(32, plan.audioBitrateKbps) * 1000,
        });
      } catch {
        continue;
      }
      const chunks: Blob[] = [];
      recorder.ondataavailable = (event) => {
        if (event.data.size > 0) chunks.push(event.data);
      };
      const done = new Promise<Blob>((resolve) => {
        recorder.onstop = () => resolve(new Blob(chunks, { type: mimeType.split(';')[0] }));
      });
      jobs.push({ plan, canvas, ctx, recorder, chunks, done });
    }
    if (jobs.length === 0) {
      throw new Error(
        isEn ? 'Video compression is not available here.' : 'ضغط الفيديو غير متاح في هذا المتصفح.'
      );
    }

    const draw = () => {
      for (const job of jobs) {
        job.ctx.drawImage(video, 0, 0, job.canvas.width, job.canvas.height);
      }
      options?.onProgress?.(
        probe.durationSec > 0 ? Math.min(1, video.currentTime / probe.durationSec) : 0
      );
      if (!video.ended) raf = requestAnimationFrame(draw);
    };

    const cancelled = () => Boolean(options?.signal?.aborted);
    await new Promise<void>((resolve, reject) => {
      const onEnded = () => cleanup(resolve);
      const onAbort = () => {
        video.pause();
        cleanup(() => reject(new VideoCancelledError()));
      };
      const cleanup = (fn: () => void) => {
        video.removeEventListener('ended', onEnded);
        options?.signal?.removeEventListener('abort', onAbort);
        fn();
      };
      video.addEventListener('ended', onEnded);
      options?.signal?.addEventListener('abort', onAbort);
      if (cancelled()) {
        onAbort();
        return;
      }
      for (const job of jobs) job.recorder.start(250);
      draw();
      video.play().catch((err) => cleanup(() => reject(err)));
    }).finally(() => {
      cancelAnimationFrame(raf);
      for (const job of jobs) {
        if (job.recorder.state !== 'inactive') job.recorder.stop();
      }
    });

    const renditions: EncodedRendition[] = [];
    for (const job of jobs) {
      const blob = await job.done;
      if (blob.size === 0) continue;
      if (blob.size > VIDEO_MAX_RENDITION_BYTES && jobs.length > 1) continue;
      renditions.push({
        plan: job.plan,
        blob,
        mimeType: mimeType.split(';')[0],
        bitrateKbps: job.plan.videoBitrateKbps + job.plan.audioBitrateKbps,
      });
    }
    if (renditions.length === 0) {
      throw new Error(
        isEn
          ? 'Compression produced a file larger than the limit. Try a shorter clip.'
          : 'أنتج الضغط ملفاً أكبر من الحد المسموح. جرّب مقطعاً أقصر.'
      );
    }
    options?.onProgress?.(1);
    return { probe, posterDataUrl, renditions, usedOriginal: false };
  } finally {
    cancelAnimationFrame(raf);
    video.pause();
    URL.revokeObjectURL(url);
    video.removeAttribute('src');
    if (audioCtx) void audioCtx.close().catch(() => undefined);
  }
}
