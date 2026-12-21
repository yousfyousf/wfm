export const MAX_VOICE_SEARCH_HISTORY = 20;
export const MAX_VOICE_SEARCH_TEXT_LENGTH = 300;
export interface VoiceSearchTranscript {
  id: string;
  text: string;
  createdAt: string;
}
export type VoiceSearchHistoryMap = Record<string, VoiceSearchTranscript[]>;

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

export function normalizeVoiceSearchHistoryMap(raw: unknown): VoiceSearchHistoryMap {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return {};
  const out: VoiceSearchHistoryMap = {};
  for (const [key, value] of Object.entries(raw as Record<string, unknown>)) {
    if (!key || key.length > 120 || key === '__proto__' || key === 'constructor' || key === 'prototype') continue;
    if (Object.keys(out).length >= 1000) break;
    out[key] = normalizeVoiceSearchHistory(value);
  }
  return out;
}

export function mergeVoiceSearchHistoryMaps(...maps: unknown[]): VoiceSearchHistoryMap {
  const out: VoiceSearchHistoryMap = {};
  for (const raw of maps) {
    const map = normalizeVoiceSearchHistoryMap(raw);
    for (const [key, history] of Object.entries(map)) {
      out[key] = mergeVoiceSearchHistories(out[key] || [], history);
    }
  }
  return out;
}
