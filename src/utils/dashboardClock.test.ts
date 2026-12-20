import test from 'node:test';
import assert from 'node:assert/strict';
import {
  calculateDashboardClockCalibration,
  calculateDashboardClockCalibrationWithMonotonic,
} from './dashboardClock';

test('dashboard clock calibration compensates half of request latency', () => {
  const sample = calculateDashboardClockCalibration({
    serverEpochMs: 1_800_000_000_000,
    requestStartedAtMs: 10_000,
    responseReceivedAtMs: 10_400,
  });

  assert.deepEqual(sample, {
    serverEpochMs: 1_800_000_000_200,
    offsetMs: 1_799_999_989_800,
    roundTripMs: 400,
  });
});

test('dashboard clock calibration accepts zero-latency samples and rejects invalid timing', () => {
  assert.deepEqual(
    calculateDashboardClockCalibration({
      serverEpochMs: 1_800_000_000_000,
      requestStartedAtMs: 50,
      responseReceivedAtMs: 50,
    }),
    {
      serverEpochMs: 1_800_000_000_000,
      offsetMs: 1_799_999_999_950,
      roundTripMs: 0,
    }
  );
  assert.equal(
    calculateDashboardClockCalibration({
      serverEpochMs: 1_800_000_000_000,
      requestStartedAtMs: 100,
      responseReceivedAtMs: 90,
    }),
    null
  );
  assert.equal(
    calculateDashboardClockCalibration({
      serverEpochMs: Number.NaN,
      requestStartedAtMs: 100,
      responseReceivedAtMs: 200,
    }),
    null
  );
});

test('dashboard clock calibration uses monotonic RTT even after a device wall-clock step', () => {
  const sample = calculateDashboardClockCalibrationWithMonotonic({
    serverEpochMs: 1_800_000_000_000,
    // Receipt wall time has stepped by a large amount; the request duration
    // must still come only from the monotonic timer.
    deviceWallAtReceiptMs: 1_900_000_000_000,
    requestStartedAtMonotonicMs: 100,
    responseReceivedAtMonotonicMs: 700,
  });

  assert.deepEqual(sample, {
    serverEpochMs: 1_800_000_000_300,
    offsetMs: -99_999_999_700,
    roundTripMs: 600,
  });
  assert.equal(
    calculateDashboardClockCalibrationWithMonotonic({
      serverEpochMs: 1_800_000_000_000,
      deviceWallAtReceiptMs: 1_900_000_000_000,
      requestStartedAtMonotonicMs: 700,
      responseReceivedAtMonotonicMs: 100,
    }),
    null
  );
});
