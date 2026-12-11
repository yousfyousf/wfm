import test from 'node:test';
import assert from 'node:assert/strict';
import {
  ALERT_TONE_OPTIONS,
  classifyAlertDelayTier,
  getAlertToneDescriptor,
  isCriticalAlertSoundType,
  normalizeAlertAudioVolume,
  pickHighestPriorityAudioAlert,
  resolveAlertSoundProfile,
} from './alertAudio';

test('classifyAlertDelayTier identifies critical_breach on high priority or 2x threshold delay', () => {
  assert.equal(
    classifyAlertDelayTier({ delayMinutes: 18, maxDelayThreshold: 15, priority: 'high' }),
    'critical_breach'
  );
  assert.equal(
    classifyAlertDelayTier({ delayMinutes: 30, maxDelayThreshold: 15, priority: 'medium' }),
    'critical_breach'
  );
  assert.equal(
    classifyAlertDelayTier({ delayMinutes: 23, maxDelayThreshold: 15, priority: 'medium' }),
    'severe_exceeded'
  );
  assert.equal(
    classifyAlertDelayTier({ delayMinutes: 17, maxDelayThreshold: 15, priority: 'low' }),
    'exceeded'
  );
  assert.equal(
    classifyAlertDelayTier({ delayMinutes: 12, maxDelayThreshold: 15, severity: 'approaching' }),
    'approaching'
  );
});

test('getAlertToneDescriptor exposes distinct critical siren and triple pulse profiles', () => {
  assert.equal(ALERT_TONE_OPTIONS.length, 5);
  const siren = getAlertToneDescriptor('critical_siren');
  const pulse = getAlertToneDescriptor('critical_triple_pulse');
  const soft = getAlertToneDescriptor('soft_ping');

  assert.equal(siren.isCriticalTone, true);
  assert.equal(pulse.isCriticalTone, true);
  assert.equal(soft.isCriticalTone, false);
  assert.equal(isCriticalAlertSoundType('critical_siren'), true);
  assert.equal(isCriticalAlertSoundType('critical_triple_pulse'), true);
  assert.equal(isCriticalAlertSoundType('soft_ping'), false);

  assert.ok(siren.steps.length >= 4 && siren.steps.some((s) => typeof s.endFreq === 'number'));
  assert.ok(pulse.steps.length >= 4 && pulse.steps.some((s) => s.harmonyFreq));
  assert.ok(siren.steps[0].freq > soft.steps[0].freq);
});

test('resolveAlertSoundProfile escalates critical breaches, respects mute/cooldown, and clamps volume', () => {
  const cooldownMap = new Map<string, number>();

  // Critical breach automatically escalates standard bell/chime to configured critical siren with repeatCount = 2
  const criticalRes = resolveAlertSoundProfile({
    alert: {
      id: 'exceeded-1',
      priority: 'high',
      severity: 'exceeded',
      soundType: 'urgent_bell',
      soundEnabled: true,
      delayMinutes: 28,
    },
    settings: {
      alertsEnabled: true,
      maxDelayMinutesThreshold: 15,
      criticalAudioAlertsEnabled: true,
      criticalAlertSoundType: 'critical_triple_pulse',
      criticalRepeatEnabled: true,
      alertAudioVolume: 1.4,
    },
    masterSoundEnabled: true,
    nowMs: 10_000,
    lastPlayedMap: cooldownMap,
  });

  assert.equal(criticalRes.shouldPlay, true);
  assert.equal(criticalRes.tier, 'critical_breach');
  assert.equal(criticalRes.soundType, 'critical_triple_pulse');
  assert.equal(criticalRes.repeatCount, 2);
  assert.equal(criticalRes.volume, 1);

  // Cooldown prevents re-triggering same alert inside cooldown window
  const cooldownBlocked = resolveAlertSoundProfile({
    alert: {
      id: 'exceeded-1',
      priority: 'high',
      severity: 'exceeded',
      soundEnabled: true,
      delayMinutes: 28,
    },
    settings: {
      alertsEnabled: true,
      maxDelayMinutesThreshold: 15,
    },
    masterSoundEnabled: true,
    nowMs: 12_000,
    lastPlayedMap: cooldownMap,
  });
  assert.equal(cooldownBlocked.shouldPlay, false);
  assert.equal(cooldownBlocked.reason, 'cooldown');

  // Force replay bypasses mute/cooldown for manual test button
  const forcedReplay = resolveAlertSoundProfile({
    alert: {
      id: 'exceeded-1',
      priority: 'high',
      severity: 'exceeded',
      soundEnabled: true,
      delayMinutes: 28,
    },
    settings: {
      alertsEnabled: false,
      maxDelayMinutesThreshold: 15,
      alertAudioVolume: 0.05,
    },
    masterSoundEnabled: false,
    force: true,
  });
  assert.equal(forcedReplay.shouldPlay, true);
  assert.equal(forcedReplay.volume, 0.15);

  // Muted global sound stops automatic playback
  const muted = resolveAlertSoundProfile({
    alert: {
      id: 'exceeded-2',
      priority: 'high',
      severity: 'exceeded',
      soundEnabled: true,
      delayMinutes: 40,
    },
    settings: {
      alertsEnabled: true,
      maxDelayMinutesThreshold: 15,
    },
    masterSoundEnabled: false,
  });
  assert.equal(muted.shouldPlay, false);
  assert.equal(muted.reason, 'disabled_master');
  assert.equal(normalizeAlertAudioVolume(undefined), 0.85);
});

test('pickHighestPriorityAudioAlert prioritizes critical breach over lower alerts', () => {
  const picked = pickHighestPriorityAudioAlert(
    [
      { id: 'a1', priority: 'low', severity: 'exceeded', soundEnabled: true, delayMinutes: 17 },
      { id: 'a2', priority: 'medium', severity: 'exceeded', soundEnabled: true, delayMinutes: 22 },
      { id: 'a3', priority: 'high', severity: 'exceeded', soundEnabled: true, delayMinutes: 25 },
      { id: 'a4', priority: 'high', severity: 'exceeded', soundEnabled: false, delayMinutes: 60 },
    ],
    15
  );
  assert.equal(picked?.id, 'a3');
});
