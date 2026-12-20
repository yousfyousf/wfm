import { getJsonFromBackendEndpoints } from './telemetrySync';

export const DASHBOARD_CLOCK_API_PATH = '/api/time';
const CLOCK_STORAGE_KEY = 'wfm_dashboard_clock_calibration_v1';
const MAX_PERSISTED_CALIBRATION_AGE_MS = 7 * 24 * 60 * 60 * 1000;

export interface DashboardClockCalibration {
  serverEpochMs: number;
  offsetMs: number;
  roundTripMs: number;
}

export interface DashboardClockSnapshot {
  synchronized: boolean;
  dashboardNow: Date;
  deviceNow: Date;
  offsetMs: number | null;
  roundTripMs: number | null;
  lastSynchronizedAt: Date | null;
}

type ServerClockResponse = {
  ok?: boolean;
  serverTime?: string;
  serverEpochMs?: number;
};

type ClockState = {
  synchronized: boolean;
  offsetMs: number;
  roundTripMs: number | null;
  serverEpochAtSampleMs: number;
  deviceEpochAtSampleMs: number;
  monotonicAtSampleMs: number | null;
};

export function calculateDashboardClockCalibrationWithMonotonic(params: {
  serverEpochMs: number;
  deviceWallAtReceiptMs: number;
  requestStartedAtMonotonicMs: number;
  responseReceivedAtMonotonicMs: number;
}): DashboardClockCalibration | null {
  const roundTripMs = params.responseReceivedAtMonotonicMs - params.requestStartedAtMonotonicMs;
  if (!Number.isFinite(roundTripMs) || roundTripMs < 0) return null;
  return calculateDashboardClockCalibration({
    serverEpochMs: params.serverEpochMs,
    requestStartedAtMs: params.deviceWallAtReceiptMs - roundTripMs,
    responseReceivedAtMs: params.deviceWallAtReceiptMs,
  });
}

const listeners = new Set<() => void>();
let clockState: ClockState = loadPersistedClockState();
let lastIssuedEpochMs = 0;
let syncInFlight: Promise<boolean> | null = null;

function monotonicNow(): number {
  return typeof performance !== 'undefined' && Number.isFinite(performance.now())
    ? performance.now()
    : Date.now();
}

function loadPersistedClockState(): ClockState {
  const fallback: ClockState = {
    synchronized: false,
    offsetMs: 0,
    roundTripMs: null,
    serverEpochAtSampleMs: 0,
    deviceEpochAtSampleMs: 0,
    monotonicAtSampleMs: null,
  };
  if (typeof localStorage === 'undefined') return fallback;
  try {
    const raw = localStorage.getItem(CLOCK_STORAGE_KEY);
    if (!raw) return fallback;
    const saved = JSON.parse(raw) as Partial<ClockState>;
    const deviceEpochAtSampleMs = Number(saved.deviceEpochAtSampleMs);
    const serverEpochAtSampleMs = Number(saved.serverEpochAtSampleMs);
    const offsetMs = Number(saved.offsetMs);
    const ageMs = Date.now() - deviceEpochAtSampleMs;
    if (
      !Number.isFinite(deviceEpochAtSampleMs) ||
      !Number.isFinite(serverEpochAtSampleMs) ||
      !Number.isFinite(offsetMs) ||
      ageMs < 0 ||
      ageMs > MAX_PERSISTED_CALIBRATION_AGE_MS
    ) {
      return fallback;
    }
    return {
      synchronized: true,
      offsetMs,
      roundTripMs: Number.isFinite(Number(saved.roundTripMs)) ? Number(saved.roundTripMs) : null,
      serverEpochAtSampleMs,
      deviceEpochAtSampleMs,
      monotonicAtSampleMs: null,
    };
  } catch {
    return fallback;
  }
}

function persistClockState(state: ClockState): void {
  if (typeof localStorage === 'undefined' || !state.synchronized) return;
  try {
    localStorage.setItem(CLOCK_STORAGE_KEY, JSON.stringify({
      synchronized: true,
      offsetMs: state.offsetMs,
      roundTripMs: state.roundTripMs,
      serverEpochAtSampleMs: state.serverEpochAtSampleMs,
      deviceEpochAtSampleMs: state.deviceEpochAtSampleMs,
    }));
  } catch {
    // The in-memory calibration still works if storage is unavailable.
  }
}

function notifyClockChanged(): void {
  for (const listener of listeners) {
    try {
      listener();
    } catch {
      // A clock observer must not break synchronization for other observers.
    }
  }
}

/**
 * Estimate the dashboard clock at response receipt. The response's server
 * timestamp is adjusted by half the request round-trip time, then compared
 * with the device wall clock at receipt. This makes the server clock the
 * common cross-device reference while still measuring device-clock drift.
 */
export function calculateDashboardClockCalibration(params: {
  serverEpochMs: number;
  requestStartedAtMs: number;
  responseReceivedAtMs: number;
}): DashboardClockCalibration | null {
  const { serverEpochMs, requestStartedAtMs, responseReceivedAtMs } = params;
  if (![serverEpochMs, requestStartedAtMs, responseReceivedAtMs].every(Number.isFinite)) return null;
  if (serverEpochMs <= 0 || responseReceivedAtMs < requestStartedAtMs) return null;
  const roundTripMs = responseReceivedAtMs - requestStartedAtMs;
  const estimatedServerAtResponseMs = serverEpochMs + roundTripMs / 2;
  return {
    serverEpochMs: estimatedServerAtResponseMs,
    offsetMs: estimatedServerAtResponseMs - responseReceivedAtMs,
    roundTripMs,
  };
}

/** The reconciled server clock; falls back to the device clock until sampled. */
export function getDashboardClockNow(): Date {
  const deviceNowMs = Date.now();
  let epochMs = deviceNowMs;
  if (clockState.synchronized) {
    if (clockState.monotonicAtSampleMs !== null) {
      epochMs = clockState.serverEpochAtSampleMs + (monotonicNow() - clockState.monotonicAtSampleMs);
    } else {
      // Across app restarts, use the last measured device/server offset until
      // the live server can be sampled again.
      epochMs = deviceNowMs + clockState.offsetMs;
    }
  }
  epochMs = Math.max(epochMs, lastIssuedEpochMs);
  lastIssuedEpochMs = epochMs;
  return new Date(epochMs);
}

export function getDashboardClockSnapshot(): DashboardClockSnapshot {
  const dashboardNow = getDashboardClockNow();
  const deviceNow = new Date();
  return {
    synchronized: clockState.synchronized,
    dashboardNow,
    deviceNow,
    offsetMs: clockState.synchronized ? dashboardNow.getTime() - deviceNow.getTime() : null,
    roundTripMs: clockState.roundTripMs,
    lastSynchronizedAt: clockState.synchronized
      ? new Date(clockState.serverEpochAtSampleMs)
      : null,
  };
}

export function subscribeDashboardClock(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

export async function synchronizeDashboardClock(): Promise<boolean> {
  if (syncInFlight) return syncInFlight;
  syncInFlight = (async () => {
    const requestStartedAtMonotonicMs = monotonicNow();
    const outcome = await getJsonFromBackendEndpoints<ServerClockResponse>(DASHBOARD_CLOCK_API_PATH, {
      timeoutMs: 5_000,
      skipOperatorTokenRetry: true,
    }).catch(() => null);
    const responseReceivedAtMonotonicMs = monotonicNow();
    const responseReceivedAtMs = Date.now();
    const serverEpochMs = Number(outcome?.data?.serverEpochMs) || Date.parse(outcome?.data?.serverTime || '');
    const calibration = outcome?.ok && outcome.data?.ok !== false
      ? calculateDashboardClockCalibrationWithMonotonic({
          serverEpochMs,
          deviceWallAtReceiptMs: responseReceivedAtMs,
          requestStartedAtMonotonicMs,
          responseReceivedAtMonotonicMs,
        })
      : null;
    if (!calibration) {
      return false;
    }

    // A fresh server sample must be able to correct a device clock that was
    // previously far ahead; preserve monotonic timestamps only from this new
    // authoritative anchor onward.
    const serverEpochAtSampleMs = calibration.serverEpochMs;
    lastIssuedEpochMs = serverEpochAtSampleMs;
    clockState = {
      synchronized: true,
      offsetMs: serverEpochAtSampleMs - responseReceivedAtMs,
      roundTripMs: calibration.roundTripMs,
      serverEpochAtSampleMs,
      deviceEpochAtSampleMs: responseReceivedAtMs,
      monotonicAtSampleMs: responseReceivedAtMonotonicMs || requestStartedAtMonotonicMs,
    };
    persistClockState(clockState);
    notifyClockChanged();
    return true;
  })().finally(() => {
    syncInFlight = null;
  });
  return syncInFlight;
}

/** Reset only the module's in-memory calibration, intended for deterministic tests. */
export function resetDashboardClockForTests(): void {
  clockState = {
    synchronized: false,
    offsetMs: 0,
    roundTripMs: null,
    serverEpochAtSampleMs: 0,
    deviceEpochAtSampleMs: 0,
    monotonicAtSampleMs: null,
  };
  lastIssuedEpochMs = 0;
  syncInFlight = null;
  notifyClockChanged();
}
