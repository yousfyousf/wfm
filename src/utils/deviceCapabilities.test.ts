import test from 'node:test';
import assert from 'node:assert/strict';
import {
  collectDeviceCapabilitySnapshot,
  evaluateDeviceCapabilities,
} from './deviceCapabilities';

test('evaluateDeviceCapabilities detects constrained CPU, RAM, reduced-motion, and low FPS accurately', () => {
  const lowCores = evaluateDeviceCapabilities({ hardwareConcurrency: 2, deviceMemoryGb: 8 });
  assert.equal(lowCores.isLowSpec, true);
  assert.ok(lowCores.reasons.includes('low_cores'));
  assert.ok(lowCores.summaryAr.includes('تلقائياً'));

  const lowRam = evaluateDeviceCapabilities({ hardwareConcurrency: 8, deviceMemoryGb: 2 });
  assert.equal(lowRam.isLowSpec, true);
  assert.ok(lowRam.reasons.includes('low_memory'));

  const combinedMidLow = evaluateDeviceCapabilities({ hardwareConcurrency: 4, deviceMemoryGb: 4 });
  assert.equal(combinedMidLow.isLowSpec, true);
  assert.ok(combinedMidLow.reasons.includes('compact_low_power'));

  const reducedMotion = evaluateDeviceCapabilities({
    hardwareConcurrency: 12,
    deviceMemoryGb: 16,
    prefersReducedMotion: true,
  });
  assert.equal(reducedMotion.isLowSpec, true);
  assert.ok(reducedMotion.reasons.includes('reduced_motion'));

  const lowFps = evaluateDeviceCapabilities({
    hardwareConcurrency: 8,
    deviceMemoryGb: 16,
    prefersReducedMotion: false,
    measuredFps: 24,
  });
  assert.equal(lowFps.isLowSpec, true);
  assert.ok(lowFps.reasons.includes('low_fps'));
  assert.ok(lowFps.summaryEn.includes('24 FPS'));
});

test('evaluateDeviceCapabilities keeps strong hardware with healthy FPS in full graphics mode', () => {
  const highSpec = evaluateDeviceCapabilities({
    hardwareConcurrency: 8,
    deviceMemoryGb: 16,
    prefersReducedMotion: false,
    measuredFps: 60,
  });
  assert.equal(highSpec.isLowSpec, false);
  assert.deepEqual(highSpec.reasons, []);

  // Graceful Node fallback without window/navigator
  const nodeSnapshot = collectDeviceCapabilitySnapshot(59);
  assert.equal(nodeSnapshot.measuredFps, 59);
});
