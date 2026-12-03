/**
 * src/utils/telemetrySync.ts
 *
 * Centralized telemetry client that reliably syncs user actions, device info,
 * and report operations from all platforms (Web, Electron Desktop, Capacitor Android)
 * to the central owner dashboard.
 */

import { CURRENT_APP_VERSION } from './versionTracker.ts';
import { loadOperatorProfile } from './operatorProfile.ts';

export const PRIMARY_CLOUD_BACKEND = 'https://ais-pre-5xgoswgywaamau2vi3qkdp-456117033054.europe-west2.run.app';
export const DEV_CLOUD_BACKEND = 'https://ais-dev-5xgoswgywaamau2vi3qkdp-456117033054.europe-west2.run.app';

const STORAGE_DEVICE_ID_KEY = 'balaghat_device_id_v2';
const STORAGE_OFFLINE_QUEUE_KEY = 'balaghat_telemetry_queue_v2';

export interface TelemetryPayload {
  deviceId: string;
  operatorName: string;
  operatorPhone: string;
  actionSummary: string;
  actionType: string;
  version: string;
  timestamp: string;
}

export function getOrCreateDeviceId(): string {
  if (typeof window === 'undefined') return 'server_node';
  try {
    let id = localStorage.getItem(STORAGE_DEVICE_ID_KEY);
    if (!id) {
      id = 'dev_' + Date.now().toString(36) + '_' + Math.random().toString(36).slice(2, 8);
      localStorage.setItem(STORAGE_DEVICE_ID_KEY, id);
    }
    return id;
  } catch {
    return 'volatile_dev_' + Math.random().toString(36).slice(2, 8);
  }
}

function getCandidateEndpoints(): string[] {
  const endpoints: string[] = [];

  if (typeof window !== 'undefined' && window.location) {
    const proto = window.location.protocol;
    const host = window.location.host;
    // If running in hosted environment, try local relative first
    if ((proto === 'http:' || proto === 'https:') && !host.startsWith('localhost') && !host.startsWith('127.0.0.1')) {
      endpoints.push('/api/telemetry/report');
    }
  }

  // Always include central cloud backends for desktop/mobile/external clients
  endpoints.push(`${PRIMARY_CLOUD_BACKEND}/api/telemetry/report`);
  endpoints.push(`${DEV_CLOUD_BACKEND}/api/telemetry/report`);

  // If running locally with node server
  if (typeof window !== 'undefined' && (window.location?.host?.startsWith('localhost') || window.location?.host?.startsWith('127.0.0.1'))) {
    endpoints.push('/api/telemetry/report');
  }

  return [...new Set(endpoints)];
}

function loadQueue(): TelemetryPayload[] {
  if (typeof window === 'undefined') return [];
  try {
    const raw = localStorage.getItem(STORAGE_OFFLINE_QUEUE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed)) return parsed;
    }
  } catch {
    // ignore
  }
  return [];
}

function saveQueue(queue: TelemetryPayload[]): void {
  if (typeof window === 'undefined') return;
  try {
    // Keep max 50 pending events to prevent unbounded storage
    localStorage.setItem(STORAGE_OFFLINE_QUEUE_KEY, JSON.stringify(queue.slice(0, 50)));
  } catch {
    // ignore
  }
}

let isFlushing = false;

export async function flushTelemetryQueue(): Promise<void> {
  if (isFlushing || typeof window === 'undefined' || !navigator.onLine) return;
  const queue = loadQueue();
  if (queue.length === 0) return;

  isFlushing = true;
  const endpoints = getCandidateEndpoints();
  const remaining: TelemetryPayload[] = [];

  for (const item of queue) {
    let sent = false;
    for (const ep of endpoints) {
      try {
        const res = await fetch(ep, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(item),
          mode: 'cors',
        });
        if (res.ok) {
          sent = true;
          break;
        }
      } catch {
        // Try next endpoint
      }
    }
    if (!sent) {
      remaining.push(item);
    }
  }

  saveQueue(remaining);
  isFlushing = false;
}

/**
 * Dispatches a telemetry event to the central owner dashboard.
 * Tries online endpoints immediately, falls back to offline queue.
 */
export async function sendTelemetryAction(params: {
  actionSummary: string;
  actionType: string;
  operatorName?: string;
  operatorPhone?: string;
}): Promise<boolean> {
  if (typeof window === 'undefined') return false;

  const deviceId = getOrCreateDeviceId();
  const profile = loadOperatorProfile();
  const operatorName = (params.operatorName || profile.name || 'مستخدم_عام').trim();
  const operatorPhone = (params.operatorPhone || profile.phone || '').trim();

  const payload: TelemetryPayload = {
    deviceId,
    operatorName: operatorName || 'مشغل_ميداني',
    operatorPhone,
    actionSummary: params.actionSummary.slice(0, 300),
    actionType: params.actionType.slice(0, 50),
    version: CURRENT_APP_VERSION,
    timestamp: new Date().toISOString(),
  };

  const endpoints = getCandidateEndpoints();
  let delivered = false;

  for (const ep of endpoints) {
    try {
      const res = await fetch(ep, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
        mode: 'cors',
      });
      if (res.ok) {
        delivered = true;
        break;
      }
    } catch {
      // Continue to fallback endpoints
    }
  }

  if (!delivered) {
    // Queue offline for later sync
    const queue = loadQueue();
    queue.push(payload);
    saveQueue(queue);
  } else {
    // Also flush any pending queued items
    void flushTelemetryQueue();
  }

  return delivered;
}

// Auto-flush on reconnection
if (typeof window !== 'undefined') {
  window.addEventListener('online', () => {
    void flushTelemetryQueue();
  });
}
