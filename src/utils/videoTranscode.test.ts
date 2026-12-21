import { test } from 'node:test';
import assert from 'node:assert/strict';
import { planRenditions } from './videoQuality';
import { limitVideoRenditionPlans, videoEncoderLimit } from './videoTranscode';

test('video encoder budget is conservative for low-spec, small, and memory-unknown devices', () => {
  assert.equal(videoEncoderLimit(1, 16), 1);
  assert.equal(videoEncoderLimit(4, 16), 1);
  assert.equal(videoEncoderLimit(8, 2), 1);
  assert.equal(videoEncoderLimit(16), 1);
  assert.equal(videoEncoderLimit(16, 16, true), 1);
});

test('video encoder budget scales to two or three only with adequate reported resources', () => {
  assert.equal(videoEncoderLimit(6, 4), 2);
  assert.equal(videoEncoderLimit(16, 8), 2);
  assert.equal(videoEncoderLimit(12, 16), 3);
});

test('constrained video encoding keeps a valid smallest rendition; higher budgets preserve more options', () => {
  const plans = planRenditions({
    sourceWidth: 1920,
    sourceHeight: 1080,
    hasAudio: true,
    durationSec: 20,
  });
  assert.equal(plans.length, 3);
  assert.deepEqual(limitVideoRenditionPlans(plans, 1), [plans[2]]);
  assert.deepEqual(limitVideoRenditionPlans(plans, 2), plans.slice(1));
  assert.deepEqual(limitVideoRenditionPlans(plans, 3), plans);
  assert.deepEqual(limitVideoRenditionPlans([], 1), []);
});
