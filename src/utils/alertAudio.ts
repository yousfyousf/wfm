export type CustomAlertSoundType =
  | 'critical_siren'
  | 'critical_triple_pulse'
  | 'urgent_bell'
  | 'subtle_chime'
  | 'soft_ping';

export type AlertDelaySeverityTier =
  | 'critical_breach'
  | 'severe_exceeded'
  | 'exceeded'
  | 'approaching';

export interface AlertToneStep {
  freq: number;
  endFreq?: number;
  durationSec: number;
  startOffsetSec: number;
  gainFactor: number;
  wave: OscillatorType;
  harmonyFreq?: number;
}

export interface AlertToneDescriptor {
  id: CustomAlertSoundType;
  labelAr: string;
  labelEn: string;
  descriptionAr: string;
  descriptionEn: string;
  isCriticalTone: boolean;
  steps: AlertToneStep[];
  totalDurationMs: number;
}

export const DEFAULT_CRITICAL_ALERT_SOUND: CustomAlertSoundType = 'critical_siren';
export const DEFAULT_ALERT_AUDIO_VOLUME = 0.85;
export const DEFAULT_ALERT_COOLDOWN_MS = 8000;

export const ALERT_TONE_DESCRIPTORS: Record<CustomAlertSoundType, AlertToneDescriptor> = {
  critical_siren: {
    id: 'critical_siren',
    labelAr: 'سارينة طوارئ حرجة (متصاعدة)',
    labelEn: 'Critical Emergency Siren',
    descriptionAr: 'نغمة طوارئ ثنائية التردد واضحة ومميزة للبلاغات الحرجة المتجاوزة للحد الزمني',
    descriptionEn: 'Distinctive dual-frequency sweeping siren for critical delay breaches',
    isCriticalTone: true,
    totalDurationMs: 820,
    steps: [
      {
        freq: 920,
        endFreq: 1340,
        startOffsetSec: 0,
        durationSec: 0.17,
        gainFactor: 0.13,
        wave: 'sawtooth',
        harmonyFreq: 460,
      },
      {
        freq: 1340,
        endFreq: 940,
        startOffsetSec: 0.18,
        durationSec: 0.17,
        gainFactor: 0.13,
        wave: 'sawtooth',
        harmonyFreq: 670,
      },
      {
        freq: 988,
        endFreq: 1480,
        startOffsetSec: 0.37,
        durationSec: 0.18,
        gainFactor: 0.14,
        wave: 'triangle',
        harmonyFreq: 494,
      },
      {
        freq: 1480,
        endFreq: 1046.5,
        startOffsetSec: 0.56,
        durationSec: 0.2,
        gainFactor: 0.14,
        wave: 'triangle',
        harmonyFreq: 740,
      },
    ],
  },
  critical_triple_pulse: {
    id: 'critical_triple_pulse',
    labelAr: 'نبض ثلاثي حرج (إنذار سريع)',
    labelEn: 'Critical Triple Pulse',
    descriptionAr: 'ثلاث نبضات إنذار حادة متتابعة مع ذروة تنبيه للتأخير الحرج',
    descriptionEn: 'Rapid 3-burst escalating alarm pulse with high-clarity peak chime',
    isCriticalTone: true,
    totalDurationMs: 720,
    steps: [
      {
        freq: 1046.5,
        startOffsetSec: 0,
        durationSec: 0.11,
        gainFactor: 0.125,
        wave: 'square',
        harmonyFreq: 523.25,
      },
      {
        freq: 1318.51,
        startOffsetSec: 0.14,
        durationSec: 0.11,
        gainFactor: 0.13,
        wave: 'square',
        harmonyFreq: 659.25,
      },
      {
        freq: 1567.98,
        startOffsetSec: 0.28,
        durationSec: 0.12,
        gainFactor: 0.135,
        wave: 'triangle',
        harmonyFreq: 783.99,
      },
      {
        freq: 1760,
        endFreq: 1396.91,
        startOffsetSec: 0.43,
        durationSec: 0.23,
        gainFactor: 0.14,
        wave: 'triangle',
        harmonyFreq: 880,
      },
    ],
  },
  urgent_bell: {
    id: 'urgent_bell',
    labelAr: 'جرس عاجل',
    labelEn: 'Urgent Bell',
    descriptionAr: 'نغمة جرس واضحة للتنبيهات العاجلة وتجاوز المهلة',
    descriptionEn: 'Clear dual-tone metallic bell for urgent alerts',
    isCriticalTone: false,
    totalDurationMs: 650,
    steps: [
      {
        freq: 880,
        startOffsetSec: 0,
        durationSec: 0.18,
        gainFactor: 0.09,
        wave: 'triangle',
        harmonyFreq: 1318.5,
      },
      {
        freq: 1174.66,
        startOffsetSec: 0.12,
        durationSec: 0.18,
        gainFactor: 0.09,
        wave: 'triangle',
      },
      {
        freq: 880,
        startOffsetSec: 0.25,
        durationSec: 0.18,
        gainFactor: 0.085,
        wave: 'triangle',
      },
      {
        freq: 1174.66,
        startOffsetSec: 0.37,
        durationSec: 0.22,
        gainFactor: 0.09,
        wave: 'triangle',
      },
    ],
  },
  subtle_chime: {
    id: 'subtle_chime',
    labelAr: 'رنة متوسطة',
    labelEn: 'Subtle Chime',
    descriptionAr: 'رنة متدرجة هادئة للتنبيهات المتوسطة',
    descriptionEn: 'Balanced triad chime for standard delay alerts',
    isCriticalTone: false,
    totalDurationMs: 560,
    steps: [
      { freq: 523.25, startOffsetSec: 0, durationSec: 0.22, gainFactor: 0.055, wave: 'sine' },
      { freq: 659.25, startOffsetSec: 0.1, durationSec: 0.22, gainFactor: 0.055, wave: 'sine' },
      { freq: 783.99, startOffsetSec: 0.2, durationSec: 0.28, gainFactor: 0.06, wave: 'sine' },
    ],
  },
  soft_ping: {
    id: 'soft_ping',
    labelAr: 'نغمة هادئة',
    labelEn: 'Soft Ping',
    descriptionAr: 'نبضة صوتية خفيفة للتنبيهات منخفضة الأولوية',
    descriptionEn: 'Gentle single chime for low-priority notices',
    isCriticalTone: false,
    totalDurationMs: 420,
    steps: [
      { freq: 440, startOffsetSec: 0, durationSec: 0.34, gainFactor: 0.048, wave: 'sine' },
    ],
  },
};

export const ALERT_TONE_OPTIONS: AlertToneDescriptor[] = [
  ALERT_TONE_DESCRIPTORS.critical_siren,
  ALERT_TONE_DESCRIPTORS.critical_triple_pulse,
  ALERT_TONE_DESCRIPTORS.urgent_bell,
  ALERT_TONE_DESCRIPTORS.subtle_chime,
  ALERT_TONE_DESCRIPTORS.soft_ping,
];

export function getAlertToneDescriptor(soundType?: string): AlertToneDescriptor {
  if (soundType && soundType in ALERT_TONE_DESCRIPTORS) {
    return ALERT_TONE_DESCRIPTORS[soundType as CustomAlertSoundType];
  }
  return ALERT_TONE_DESCRIPTORS.urgent_bell;
}

export function isCriticalAlertSoundType(soundType?: string): boolean {
  return soundType === 'critical_siren' || soundType === 'critical_triple_pulse';
}

export function normalizeAlertAudioVolume(raw?: number): number {
  if (typeof raw !== 'number' || Number.isNaN(raw)) {
    return DEFAULT_ALERT_AUDIO_VOLUME;
  }
  return Math.min(1, Math.max(0.15, Math.round(raw * 100) / 100));
}

export function classifyAlertDelayTier(params: {
  delayMinutes: number;
  maxDelayThreshold: number;
  priority?: 'high' | 'medium' | 'low';
  severity?: 'exceeded' | 'approaching';
  criticalMultiplier?: number;
}): AlertDelaySeverityTier {
  const {
    delayMinutes,
    maxDelayThreshold,
    priority = 'medium',
    severity,
    criticalMultiplier = 2,
  } = params;

  const threshold = Math.max(0, Number(maxDelayThreshold) || 0);
  const delay = Math.max(0, Number(delayMinutes) || 0);

  if (severity === 'approaching' || threshold <= 0 || delay <= threshold) {
    return 'approaching';
  }

  // High-priority report types exceeding the threshold always trigger critical_breach,
  // and any report reaching >= 2x the threshold also escalates to critical_breach.
  if (priority === 'high' || delay >= threshold * criticalMultiplier) {
    return 'critical_breach';
  }

  if (delay >= threshold * 1.5) {
    return 'severe_exceeded';
  }

  return 'exceeded';
}

export interface AlertAudioSettingsSlice {
  alertsEnabled?: boolean;
  maxDelayMinutesThreshold?: number;
  criticalAudioAlertsEnabled?: boolean;
  criticalAlertSoundType?: CustomAlertSoundType;
  criticalRepeatEnabled?: boolean;
  alertAudioVolume?: number;
}

export interface AlertSoundResolution {
  shouldPlay: boolean;
  reason: 'ok' | 'disabled_master' | 'disabled_alerts' | 'disabled_rule_sound' | 'cooldown';
  soundType: CustomAlertSoundType;
  tier: AlertDelaySeverityTier;
  volume: number;
  repeatCount: number;
  repeatIntervalMs: number;
}

export function resolveAlertSoundProfile(params: {
  alert: {
    id?: string;
    priority?: 'high' | 'medium' | 'low';
    severity?: 'exceeded' | 'approaching';
    soundType?: CustomAlertSoundType;
    soundEnabled?: boolean;
    delayMinutes?: number;
    delayTier?: AlertDelaySeverityTier;
  };
  settings: AlertAudioSettingsSlice;
  masterSoundEnabled: boolean;
  nowMs?: number;
  lastPlayedMap?: Map<string, number>;
  cooldownMs?: number;
  force?: boolean;
}): AlertSoundResolution {
  const {
    alert,
    settings,
    masterSoundEnabled,
    nowMs = Date.now(),
    lastPlayedMap,
    cooldownMs = DEFAULT_ALERT_COOLDOWN_MS,
    force = false,
  } = params;

  const volume = normalizeAlertAudioVolume(settings.alertAudioVolume);
  const tier: AlertDelaySeverityTier =
    alert.delayTier ??
    classifyAlertDelayTier({
      delayMinutes: alert.delayMinutes ?? (alert.severity === 'approaching' ? 0 : (settings.maxDelayMinutesThreshold ?? 15) + 1),
      maxDelayThreshold: settings.maxDelayMinutesThreshold ?? 15,
      priority: alert.priority,
      severity: alert.severity,
    });

  const configuredCriticalTone: CustomAlertSoundType =
    settings.criticalAlertSoundType && settings.criticalAlertSoundType in ALERT_TONE_DESCRIPTORS
      ? settings.criticalAlertSoundType
      : DEFAULT_CRITICAL_ALERT_SOUND;

  const criticalEnabled = settings.criticalAudioAlertsEnabled !== false;

  let resolvedTone: CustomAlertSoundType =
    alert.soundType && alert.soundType in ALERT_TONE_DESCRIPTORS
      ? alert.soundType
      : alert.priority === 'high'
      ? 'urgent_bell'
      : alert.priority === 'low'
      ? 'soft_ping'
      : 'subtle_chime';

  if (tier === 'critical_breach' && criticalEnabled) {
    resolvedTone = isCriticalAlertSoundType(resolvedTone)
      ? resolvedTone
      : configuredCriticalTone;
  } else if (tier === 'severe_exceeded' && criticalEnabled) {
    if (resolvedTone === 'soft_ping' || resolvedTone === 'subtle_chime') {
      resolvedTone = 'urgent_bell';
    }
  }

  const repeatCount =
    tier === 'critical_breach' && criticalEnabled && settings.criticalRepeatEnabled !== false
      ? 2
      : 1;
  const repeatIntervalMs = 820;

  if (!force) {
    if (!masterSoundEnabled) {
      return {
        shouldPlay: false,
        reason: 'disabled_master',
        soundType: resolvedTone,
        tier,
        volume,
        repeatCount,
        repeatIntervalMs,
      };
    }
    if (settings.alertsEnabled === false) {
      return {
        shouldPlay: false,
        reason: 'disabled_alerts',
        soundType: resolvedTone,
        tier,
        volume,
        repeatCount,
        repeatIntervalMs,
      };
    }
    if (alert.soundEnabled === false) {
      return {
        shouldPlay: false,
        reason: 'disabled_rule_sound',
        soundType: resolvedTone,
        tier,
        volume,
        repeatCount,
        repeatIntervalMs,
      };
    }
    if (alert.id && lastPlayedMap) {
      const prev = lastPlayedMap.get(alert.id) ?? 0;
      if (nowMs - prev < cooldownMs) {
        return {
          shouldPlay: false,
          reason: 'cooldown',
          soundType: resolvedTone,
          tier,
          volume,
          repeatCount,
          repeatIntervalMs,
        };
      }
      lastPlayedMap.set(alert.id, nowMs);
    }
  }

  return {
    shouldPlay: true,
    reason: 'ok',
    soundType: resolvedTone,
    tier,
    volume,
    repeatCount,
    repeatIntervalMs,
  };
}

export function pickHighestPriorityAudioAlert<
  T extends {
    id: string;
    priority?: 'high' | 'medium' | 'low';
    severity?: 'exceeded' | 'approaching';
    soundEnabled?: boolean;
    soundType?: CustomAlertSoundType;
    delayMinutes?: number;
    delayTier?: AlertDelaySeverityTier;
  }
>(alerts: T[], maxDelayThreshold: number): T | null {
  const audible = alerts.filter((a) => a.soundEnabled !== false);
  if (audible.length === 0) return null;

  const tierScore: Record<AlertDelaySeverityTier, number> = {
    critical_breach: 4,
    severe_exceeded: 3,
    exceeded: 2,
    approaching: 1,
  };
  const priorityScore = { high: 3, medium: 2, low: 1 } as const;

  return [...audible].sort((a, b) => {
    const tierA =
      a.delayTier ??
      classifyAlertDelayTier({
        delayMinutes: a.delayMinutes ?? maxDelayThreshold + 1,
        maxDelayThreshold,
        priority: a.priority,
        severity: a.severity,
      });
    const tierB =
      b.delayTier ??
      classifyAlertDelayTier({
        delayMinutes: b.delayMinutes ?? maxDelayThreshold + 1,
        maxDelayThreshold,
        priority: b.priority,
        severity: b.severity,
      });
    if (tierScore[tierB] !== tierScore[tierA]) {
      return tierScore[tierB] - tierScore[tierA];
    }
    const pDiff = priorityScore[b.priority || 'medium'] - priorityScore[a.priority || 'medium'];
    if (pDiff !== 0) return pDiff;
    return (b.delayMinutes ?? 0) - (a.delayMinutes ?? 0);
  })[0];
}

export interface PlayedAlertAudioEvent {
  soundType: CustomAlertSoundType;
  tier: AlertDelaySeverityTier;
  volume: number;
  repeatCount: number;
  playedAt: number;
  workOrder?: string;
  reportType?: string;
}

let sharedAudioCtx: AudioContext | null = null;
let lastPlayedAudioEvent: PlayedAlertAudioEvent | null = null;
const audioTelemetryListeners = new Set<(ev: PlayedAlertAudioEvent) => void>();
const runtimeAlertCooldownMap = new Map<string, number>();

export function subscribeAlertAudioTelemetry(
  listener: (ev: PlayedAlertAudioEvent) => void
): () => void {
  audioTelemetryListeners.add(listener);
  return () => {
    audioTelemetryListeners.delete(listener);
  };
}

export function getLastPlayedAlertAudioEvent(): PlayedAlertAudioEvent | null {
  return lastPlayedAudioEvent;
}

function getOrCreateAudioContext(): AudioContext | null {
  if (typeof window === 'undefined') return null;
  try {
    const AudioCtx =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext?: typeof AudioContext })
        .webkitAudioContext;
    if (!AudioCtx) return null;
    if (!sharedAudioCtx || sharedAudioCtx.state === 'closed') {
      sharedAudioCtx = new AudioCtx();
    }
    if (sharedAudioCtx.state === 'suspended') {
      void sharedAudioCtx.resume().catch(() => {});
    }
    return sharedAudioCtx;
  } catch {
    return null;
  }
}

export function unlockAlertAudioContext(): void {
  const ctx = getOrCreateAudioContext();
  if (!ctx) return;
  if (ctx.state === 'suspended') {
    void ctx.resume().catch(() => {});
  }
}

function emitAudioTelemetry(event: PlayedAlertAudioEvent): void {
  lastPlayedAudioEvent = event;
  if (typeof window !== 'undefined') {
    (window as unknown as { __lastPlayedAlertAudio?: PlayedAlertAudioEvent }).__lastPlayedAlertAudio =
      event;
  }
  audioTelemetryListeners.forEach((fn) => {
    try {
      fn(event);
    } catch {
      // ignore listener error
    }
  });
}

function scheduleDescriptorOnce(
  ctx: AudioContext,
  descriptor: AlertToneDescriptor,
  startTime: number,
  volume: number
): void {
  for (const step of descriptor.steps) {
    const tStart = startTime + step.startOffsetSec;
    const tEnd = tStart + step.durationSec;
    const peakGain = Math.min(0.45, Math.max(0.01, step.gainFactor * volume));

    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = step.wave;
    osc.frequency.setValueAtTime(step.freq, tStart);
    if (step.endFreq && step.endFreq !== step.freq) {
      osc.frequency.linearRampToValueAtTime(step.endFreq, tEnd);
    }

    gain.gain.setValueAtTime(0.0001, tStart);
    gain.gain.exponentialRampToValueAtTime(peakGain, tStart + 0.018);
    gain.gain.exponentialRampToValueAtTime(0.0001, tEnd);

    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start(tStart);
    osc.stop(tEnd + 0.02);

    if (step.harmonyFreq) {
      const subOsc = ctx.createOscillator();
      const subGain = ctx.createGain();
      subOsc.type = 'sine';
      subOsc.frequency.setValueAtTime(step.harmonyFreq, tStart);
      subGain.gain.setValueAtTime(0.0001, tStart);
      subGain.gain.exponentialRampToValueAtTime(peakGain * 0.45, tStart + 0.02);
      subGain.gain.exponentialRampToValueAtTime(0.0001, tEnd);
      subOsc.connect(subGain);
      subGain.connect(ctx.destination);
      subOsc.start(tStart);
      subOsc.stop(tEnd + 0.02);
    }
  }
}

export function playToneDescriptor(
  soundType: CustomAlertSoundType,
  options?: {
    enabled?: boolean;
    volume?: number;
    repeatCount?: number;
    repeatIntervalMs?: number;
    tier?: AlertDelaySeverityTier;
    workOrder?: string;
    reportType?: string;
  }
): PlayedAlertAudioEvent | null {
  const enabled = options?.enabled ?? true;
  if (!enabled || typeof window === 'undefined') return null;

  const descriptor = getAlertToneDescriptor(soundType);
  const volume = normalizeAlertAudioVolume(options?.volume);
  const repeatCount = Math.max(1, Math.min(3, Math.round(options?.repeatCount ?? 1)));
  const repeatIntervalMs = options?.repeatIntervalMs ?? 820;
  const tier: AlertDelaySeverityTier =
    options?.tier ?? (descriptor.isCriticalTone ? 'critical_breach' : 'exceeded');

  const event: PlayedAlertAudioEvent = {
    soundType: descriptor.id,
    tier,
    volume,
    repeatCount,
    playedAt: Date.now(),
    workOrder: options?.workOrder,
    reportType: options?.reportType,
  };
  emitAudioTelemetry(event);

  try {
    const ctx = getOrCreateAudioContext();
    if (!ctx) return event;
    const baseStart = ctx.currentTime + 0.015;
    for (let rep = 0; rep < repeatCount; rep++) {
      scheduleDescriptorOnce(
        ctx,
        descriptor,
        baseStart + (rep * repeatIntervalMs) / 1000,
        volume
      );
    }
  } catch {
    // Web Audio blocked before interaction or unsupported in headless/test runtime
  }

  return event;
}

export function playResolvedAlertAudio(params: {
  alert: {
    id?: string;
    workOrder?: string;
    reportType?: string;
    priority?: 'high' | 'medium' | 'low';
    severity?: 'exceeded' | 'approaching';
    soundType?: CustomAlertSoundType;
    soundEnabled?: boolean;
    delayMinutes?: number;
    delayTier?: AlertDelaySeverityTier;
  };
  settings: AlertAudioSettingsSlice;
  masterSoundEnabled: boolean;
  force?: boolean;
}): AlertSoundResolution {
  const resolution = resolveAlertSoundProfile({
    alert: params.alert,
    settings: params.settings,
    masterSoundEnabled: params.masterSoundEnabled,
    lastPlayedMap: runtimeAlertCooldownMap,
    force: params.force,
  });

  if (resolution.shouldPlay) {
    playToneDescriptor(resolution.soundType, {
      enabled: true,
      volume: resolution.volume,
      repeatCount: resolution.repeatCount,
      repeatIntervalMs: resolution.repeatIntervalMs,
      tier: resolution.tier,
      workOrder: params.alert.workOrder,
      reportType: params.alert.reportType,
    });
  }

  return resolution;
}
