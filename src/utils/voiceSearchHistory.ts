import {
  getJsonFromBackendEndpoints,
  getOrCreateDeviceId,
  putJsonToBackendEndpoints,
} from './telemetrySync';
import { loadOperatorProfile } from './operatorProfile';
import {
  readStorageArrayWithFallback,
  writeStorageJsonResilient,
} from './outboxQueue';

export const VOICE_SEARCH_HISTORY_KEY = 'balaghat_voice_search_history_v1';
export const IDB_VOICE_SEARCH_HISTORY_KEY = 'balaghat_idb_voice_search_history_v1';
export const MAX_VOICE_SEARCH_HISTORY = 20;
export const MAX_VOICE_SEARCH_TEXT_LENGTH = 300;

export interface VoiceSearchTranscript {
  id: string;
  text: string;
  createdAt: string;
}

function normalizeTimestamp(raw: unknown): string | null {
  if (typeof raw !== 'string' || !raw.trim()) return null;
  const time = Date.parse(raw);
  return Number.isFinite(time) ? new Date(time).toISOString() : null;
}

export function normalizeVoiceSearchHistory(raw: unknown): VoiceSearchTranscript[] {
  if (!Array.isArray(raw)) return [];
  const byId = new Map<string, VoiceSearchTranscript>();
  for (const value of raw) {
    if (!value || typeof value !== 'object' || Array.isArray(value)) continue;
    const item = value as Record<string, unknown>;
    const id = typeof item.id === 'string' ? item.id.trim().slice(0, 80) : '';
    const text = typeof item.text === 'string'
      ? item.text.replace(/[\u0000-\u001f\u007f]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, MAX_VOICE_SEARCH_TEXT_LENGTH)
      : '';
    const createdAt = normalizeTimestamp(item.createdAt);
    if (!id || id === '__proto__' || id === 'constructor' || id === 'prototype' || !text || !createdAt) continue;
    const normalized = { id, text, createdAt };
    const existing = byId.get(id);
    if (!existing || Date.parse(normalized.createdAt) >= Date.parse(existing.createdAt)) byId.set(id, normalized);
  }
  return [...byId.values()]
    .sort((a, b) => Date.parse(b.createdAt) - Date.parse(a.createdAt) || b.id.localeCompare(a.id))
    .slice(0, MAX_VOICE_SEARCH_HISTORY);
}

export function mergeVoiceSearchHistories(...histories: unknown[]): VoiceSearchTranscript[] {
  return normalizeVoiceSearchHistory(histories.flatMap((history) =>
    Array.isArray(history) ? history : []
  ));
}

function createTranscriptId(now: Date): string {
  const random = globalThis.crypto?.randomUUID?.() || Math.random().toString(36).slice(2, 12);
  return `voice_${now.getTime().toString(36)}_${random}`.slice(0, 80);
}

export function appendVoiceSearchTranscript(
  history: unknown,
  text: string,
  now = new Date()
): VoiceSearchTranscript[] {
  const transcript = text.replace(/[\u0000-\u001f\u007f]/g, ' ').replace(/\s+/g, ' ').trim();
  if (!transcript) return normalizeVoiceSearchHistory(history);
  const item: VoiceSearchTranscript = {
    id: createTranscriptId(now),
    text: transcript.slice(0, MAX_VOICE_SEARCH_TEXT_LENGTH),
    createdAt: now.toISOString(),
  };
  return mergeVoiceSearchHistories([item], history);
}

export async function loadLocalVoiceSearchHistory(): Promise<VoiceSearchTranscript[]> {
  const history = await readStorageArrayWithFallback<VoiceSearchTranscript>(
    VOICE_SEARCH_HISTORY_KEY,
    IDB_VOICE_SEARCH_HISTORY_KEY
  );
  return normalizeVoiceSearchHistory(history);
}

export async function saveLocalVoiceSearchHistory(history: unknown): Promise<boolean> {
  return writeStorageJsonResilient(
    VOICE_SEARCH_HISTORY_KEY,
    IDB_VOICE_SEARCH_HISTORY_KEY,
    normalizeVoiceSearchHistory(history)
  );
}

export interface VoiceSearchSyncResult {
  synced: boolean;
  history: VoiceSearchTranscript[];
}

export async function syncVoiceSearchHistory(localHistory: unknown): Promise<VoiceSearchSyncResult> {
  const local = normalizeVoiceSearchHistory(localHistory);
  if (typeof navigator !== 'undefined' && navigator.onLine === false) {
    return { synced: false, history: local };
  }
  const profile = loadOperatorProfile();
  const deviceId = getOrCreateDeviceId();
  const headers = {
    'X-Device-Id': deviceId,
    ...(profile.phone ? { 'X-Operator-Phone': profile.phone } : {}),
  };
  const fetched = await getJsonFromBackendEndpoints<{
    ok?: boolean;
    history?: unknown;
  }>('/api/voice-search-history', { headers, timeoutMs: 8_000 });
  if (!fetched.ok || !fetched.data?.ok) return { synced: false, history: local };

  const merged = mergeVoiceSearchHistories(local, fetched.data.history);
  const saved = await putJsonToBackendEndpoints<{
    ok?: boolean;
    history?: unknown;
  }>(
    '/api/voice-search-history',
    { deviceId, history: merged },
    { headers, timeoutMs: 8_000 }
  );
  if (!saved.ok || !saved.data?.ok) return { synced: false, history: merged };
  return {
    synced: true,
    history: mergeVoiceSearchHistories(merged, saved.data.history),
  };
}
