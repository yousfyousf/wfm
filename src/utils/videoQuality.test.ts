import test from 'node:test';
import assert from 'node:assert/strict';
import {
  adaptDecision,
  estimateBandwidthKbps,
  estimateRenditionBytes,
  pickRenditionIndex,
  planRenditions,
} from './videoQuality';

const ladder = [
  { label: '720p', height: 720, bitrateKbps: 1464 },
  { label: '480p', height: 480, bitrateKbps: 864 },
  { label: '360p', height: 360, bitrateKbps: 464 },
];

test('planRenditions never upscales and limits weak devices', () => {
  const full = planRenditions({ sourceWidth: 1920, sourceHeight: 1080, hasAudio: true });
  assert.deepEqual(full.map((r) => r.label), ['720p', '480p', '360p']);
  assert.equal(full[0].width, 1280);

  const vertical = planRenditions({ sourceWidth: 720, sourceHeight: 1280, hasAudio: false });
  assert.deepEqual(vertical.map((r) => r.height), [720, 480, 360]);
  assert.equal(vertical[0].width, 406);

  const small = planRenditions({ sourceWidth: 640, sourceHeight: 360, hasAudio: true });
  assert.deepEqual(small.map((r) => r.label), ['360p']);

  const weak = planRenditions({
    sourceWidth: 1920,
    sourceHeight: 1080,
    hasAudio: true,
    weakDevice: true,
  });
  assert.deepEqual(weak.map((r) => r.label), ['720p', '360p']);
});

test('estimateRenditionBytes matches bitrate math (shared vector with rust-core)', () => {
  const [plan] = planRenditions({ sourceWidth: 1280, sourceHeight: 720, hasAudio: true });
  assert.equal(estimateRenditionBytes(plan, 60), 10_980_000);
  // A 90s clip drops to 360p so renditions stay inside the size caps.
  const long = planRenditions({
    sourceWidth: 1920,
    sourceHeight: 1080,
    hasAudio: true,
    durationSec: 90,
  });
  assert.deepEqual(long.map((r) => r.label), ['360p']);
});

test('estimateBandwidthKbps honors saveData, downlink headroom, effectiveType', () => {
  assert.equal(estimateBandwidthKbps({ saveData: true, downlinkMbps: 50 }), 400);
  assert.equal(estimateBandwidthKbps({ downlinkMbps: 10 }), 7000);
  assert.equal(estimateBandwidthKbps({ effectiveType: '3g' }), 700);
  assert.equal(estimateBandwidthKbps({ effectiveType: '2g' }), 150);
  assert.equal(estimateBandwidthKbps(null), null);
  assert.equal(estimateBandwidthKbps({}), null);
});

test('pickRenditionIndex fits bandwidth, starts mid-ladder when unknown', () => {
  assert.equal(pickRenditionIndex(ladder, 7000), 0);
  assert.equal(pickRenditionIndex(ladder, 1000), 1);
  assert.equal(pickRenditionIndex(ladder, 500), 2);
  assert.equal(pickRenditionIndex(ladder, 100), 2);
  assert.equal(pickRenditionIndex(ladder, null), 1);
  assert.equal(pickRenditionIndex([], 7000), -1);
});

test('adaptDecision downgrades on stalls and upgrades only with headroom', () => {
  const base = { renditions: ladder, bufferedAheadSec: 8, stalledRecently: false, bandwidthKbps: 7000 };
  assert.equal(adaptDecision({ ...base, current: ladder[0], stalledRecently: true }), 'downgrade');
  assert.equal(adaptDecision({ ...base, current: ladder[1], bufferedAheadSec: 1 }), 'downgrade');
  assert.equal(adaptDecision({ ...base, current: ladder[2], bufferedAheadSec: 1 }), 'stay');
  assert.equal(adaptDecision({ ...base, current: ladder[2], bufferedAheadSec: 20 }), 'upgrade');
  assert.equal(
    adaptDecision({ ...base, current: ladder[2], bufferedAheadSec: 20, bandwidthKbps: 1000 }),
    'stay'
  );
  assert.equal(adaptDecision({ ...base, current: ladder[0], bufferedAheadSec: 30 }), 'stay');
});
