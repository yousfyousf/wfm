import { getJsonFromBackendEndpoints, getOrCreateDeviceId, putJsonToBackendEndpoints } from './telemetrySync';
import { getDashboardClockNow } from './dashboardClock';
import { loadOperatorProfile } from './operatorProfile';
import { loadIdbValue } from './appStorage';
import {
  IDB_NOTES_KEY,
  IDB_NOTES_PENDING_KEY,
  readStorageArrayWithFallback,
  setMemoryPendingCount,
  writeStorageJsonResilient,
  notifyOutboxChanged,
} from './outboxQueue';

export type NoteThemeColor = 'amber' | 'sky' | 'emerald' | 'violet' | 'rose' | 'slate';

export interface NoteChecklistItem {
  id: string;
  text: string;
  checked: boolean;
}

export interface SamsungNoteItem {
  id: string;
  title: string;
  content: string;
  color: NoteThemeColor;
  pinned: boolean;
  checklist: NoteChecklistItem[];
  createdAt: string;
  updatedAt: string;
}

export const NOTES_LOCAL_STORAGE_KEY = 'balaghat_samsung_notes_v1';
export const NOTES_PENDING_SYNC_KEY = 'balaghat_samsung_notes_pending_sync_v1';
export const NOTES_DELETED_IDS_KEY = 'balaghat_samsung_notes_deleted_ids_v1';

let memoryNotesPending = false;
let memoryNotesCache: SamsungNoteItem[] = [];

export function hasNotesPendingSync(): boolean {
  if (typeof window === 'undefined') return false;
  try {
    return window.localStorage.getItem(NOTES_PENDING_SYNC_KEY) === 'true' || memoryNotesPending;
  } catch {
    return memoryNotesPending;
  }
}

export function setNotesPendingSync(pending: boolean): void {
  memoryNotesPending = pending;
  if (typeof window === 'undefined') return;
  writeStorageJsonResilient(NOTES_PENDING_SYNC_KEY, IDB_NOTES_PENDING_KEY, pending, {
    trackBooleanFlag: true,
  });
}

const VALID_COLORS = new Set<NoteThemeColor>([
  'amber',
  'sky',
  'emerald',
  'violet',
  'rose',
  'slate',
]);

export function sanitizeNoteColor(raw: unknown): NoteThemeColor {
  if (typeof raw === 'string' && VALID_COLORS.has(raw as NoteThemeColor)) {
    return raw as NoteThemeColor;
  }
  return 'amber';
}

export function createEmptyNote(color: NoteThemeColor = 'amber'): SamsungNoteItem {
  const now = getDashboardClockNow().toISOString();
  return {
    id: `note_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 7)}`,
    title: '',
    content: '',
    color: sanitizeNoteColor(color),
    pinned: false,
    checklist: [],
    createdAt: now,
    updatedAt: now,
  };
}

export function normalizeNotesArray(raw: unknown): SamsungNoteItem[] {
  if (!Array.isArray(raw)) return [];
  const out: SamsungNoteItem[] = [];
  const seen = new Set<string>();
  for (const item of raw.slice(0, 200)) {
    if (!item || typeof item !== 'object' || Array.isArray(item)) continue;
    const rec = item as Record<string, unknown>;
    const id = typeof rec.id === 'string' && rec.id.trim() ? rec.id.trim() : '';
    if (!id || seen.has(id)) continue;
    seen.add(id);
    const createdAt =
      typeof rec.createdAt === 'string' && !Number.isNaN(Date.parse(rec.createdAt))
        ? new Date(rec.createdAt).toISOString()
        : getDashboardClockNow().toISOString();
    const updatedAt =
      typeof rec.updatedAt === 'string' && !Number.isNaN(Date.parse(rec.updatedAt))
        ? new Date(rec.updatedAt).toISOString()
        : createdAt;
    const checklistRaw = Array.isArray(rec.checklist) ? rec.checklist : [];
    const checklist: NoteChecklistItem[] = checklistRaw.slice(0, 100).flatMap((cRaw) => {
      if (!cRaw || typeof cRaw !== 'object' || Array.isArray(cRaw)) return [];
      const c = cRaw as Record<string, unknown>;
      const cid = typeof c.id === 'string' && c.id.trim() ? c.id.trim() : '';
      if (!cid) return [];
      return [
        {
          id: cid,
          text: typeof c.text === 'string' ? c.text.slice(0, 500) : '',
          checked: c.checked === true,
        },
      ];
    });
    out.push({
      id,
      title: typeof rec.title === 'string' ? rec.title.slice(0, 200) : '',
      content: typeof rec.content === 'string' ? rec.content.slice(0, 20_000) : '',
      color: sanitizeNoteColor(rec.color),
      pinned: rec.pinned === true,
      checklist,
      createdAt,
      updatedAt,
    });
  }
  return out;
}

export function loadLocalNotes(): SamsungNoteItem[] {
  if (typeof window === 'undefined') return [];
  try {
    const raw = window.localStorage.getItem(NOTES_LOCAL_STORAGE_KEY);
    if (raw) {
      const parsed = normalizeNotesArray(JSON.parse(raw));
      return parsed.length >= memoryNotesCache.length ? parsed : memoryNotesCache;
    }
  } catch {
    // ignore storage read error
  }
  return memoryNotesCache;
}

export function saveLocalNotes(notes: SamsungNoteItem[]): void {
  const normalized = normalizeNotesArray(notes);
  memoryNotesCache = normalized;
  if (typeof window === 'undefined') return;
  writeStorageJsonResilient(NOTES_LOCAL_STORAGE_KEY, IDB_NOTES_KEY, normalized);
}

export async function hydrateNotesFromIdb(): Promise<SamsungNoteItem[]> {
  if (typeof window === 'undefined') return [];
  const [idbNotes, idbPending] = await Promise.all([
    readStorageArrayWithFallback<SamsungNoteItem>(NOTES_LOCAL_STORAGE_KEY, IDB_NOTES_KEY),
    loadIdbValue<boolean>(IDB_NOTES_PENDING_KEY),
  ]);
  const normalized = normalizeNotesArray(idbNotes);
  if (normalized.length > 0) {
    memoryNotesCache = normalized;
  }
  if (idbPending === true) {
    memoryNotesPending = true;
    setMemoryPendingCount(NOTES_PENDING_SYNC_KEY, 1);
    notifyOutboxChanged();
  }
  return normalized;
}

export function sortNotes(notes: SamsungNoteItem[]): SamsungNoteItem[] {
  return [...notes].sort((a, b) => {
    if (a.pinned !== b.pinned) return a.pinned ? -1 : 1;
    return Date.parse(b.updatedAt || b.createdAt) - Date.parse(a.updatedAt || a.createdAt);
  });
}

export interface TextMatchChunk {
  text: string;
  match: boolean;
}

export function escapeRegex(str: string): string {
  return str.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

export function splitTextWithMatches(
  text: string,
  query: string
): TextMatchChunk[] {
  if (!text) return [];
  const trimmed = query.trim();
  if (!trimmed) return [{ text, match: false }];

  const tokens = Array.from(
    new Set(
      trimmed
        .split(/\s+/)
        .map((t) => t.trim())
        .filter((t) => t.length > 0)
    )
  );
  if (tokens.length === 0) return [{ text, match: false }];

  const pattern = new RegExp(`(${tokens.map(escapeRegex).join('|')})`, 'gi');
  const parts = text.split(pattern);
  const out: TextMatchChunk[] = [];

  for (const part of parts) {
    if (!part) continue;
    const isMatch = tokens.some((tok) => tok.toLowerCase() === part.toLowerCase());
    out.push({ text: part, match: isMatch });
  }

  return out;
}

export function sortAndFilterNotes(
  notes: SamsungNoteItem[],
  query: string
): SamsungNoteItem[] {
  const sorted = sortNotes(notes);
  const q = query.trim().toLowerCase();
  if (!q) return sorted;

  const tokens = q.split(/\s+/).filter(Boolean);
  if (tokens.length === 0) return sorted;

  return sorted.filter((n) => {
    const title = n.title.toLowerCase();
    const content = n.content.toLowerCase();
    const checklistTexts = n.checklist.map((c) => c.text.toLowerCase()).join(' ');
    const combined = `${title} ${content} ${checklistTexts}`;

    return tokens.every((token) => combined.includes(token));
  });
}

export function countMatchesInNote(
  note: SamsungNoteItem,
  query: string
): { total: number; titleMatches: number; contentMatches: number; checklistMatches: number } {
  const trimmed = query.trim();
  if (!trimmed) {
    return { total: 0, titleMatches: 0, contentMatches: 0, checklistMatches: 0 };
  }
  const tokens = Array.from(
    new Set(trimmed.split(/\s+/).map((t) => t.trim()).filter(Boolean))
  );
  if (tokens.length === 0) {
    return { total: 0, titleMatches: 0, contentMatches: 0, checklistMatches: 0 };
  }

  const pattern = new RegExp(`(${tokens.map(escapeRegex).join('|')})`, 'gi');
  const titleMatches = (note.title.match(pattern) || []).length;
  const contentMatches = (note.content.match(pattern) || []).length;
  const checklistText = note.checklist.map((c) => c.text).join('\n');
  const checklistMatches = (checklistText.match(pattern) || []).length;

  return {
    total: titleMatches + contentMatches + checklistMatches,
    titleMatches,
    contentMatches,
    checklistMatches,
  };
}

export function addChecklistItemToNote(
  note: SamsungNoteItem,
  text: string
): SamsungNoteItem {
  const clean = text.trim().slice(0, 500);
  if (!clean) return note;
  const item: NoteChecklistItem = {
    id: `chk_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`,
    text: clean,
    checked: false,
  };
  return {
    ...note,
    checklist: [...note.checklist, item],
    updatedAt: getDashboardClockNow().toISOString(),
  };
}

export function toggleChecklistItemInNote(
  note: SamsungNoteItem,
  itemId: string
): SamsungNoteItem {
  return {
    ...note,
    checklist: note.checklist.map((c) =>
      c.id === itemId ? { ...c, checked: !c.checked } : c
    ),
    updatedAt: getDashboardClockNow().toISOString(),
  };
}

export function appendBulletToContent(content: string): string {
  if (!content) return '• ';
  if (content.endsWith('\n')) return `${content}• `;
  return `${content}\n• `;
}

// Deleted-note tombstones kept on-device (and mirrored to the server via
// deletedNoteIds): without them the cloud merge resurrects deleted notes.
let memoryDeletedNoteIds: string[] = [];
export function loadDeletedNoteIds(): string[] {
  if (typeof window !== 'undefined') {
    try {
      const raw = window.localStorage.getItem(NOTES_DELETED_IDS_KEY);
      if (raw) {
        const parsed = JSON.parse(raw) as unknown;
        if (Array.isArray(parsed)) {
          memoryDeletedNoteIds = [
            ...new Set(parsed.filter((x): x is string => typeof x === 'string' && Boolean(x))),
          ].slice(-500);
        }
      }
    } catch {
      // keep in-memory copy
    }
  }
  return [...memoryDeletedNoteIds];
}
export function markNotesDeleted(ids: string[]): string[] {
  const next = [...new Set([...loadDeletedNoteIds(), ...ids.filter(Boolean)])].slice(-500);
  memoryDeletedNoteIds = next;
  if (typeof window !== 'undefined') {
    try {
      window.localStorage.setItem(NOTES_DELETED_IDS_KEY, JSON.stringify(next));
    } catch {
      // in-memory copy still rides the next save in this session
    }
  }
  return [...next];
}

export function mergeCloudAndLocalNotes(
  localNotes: SamsungNoteItem[],
  remoteNotes: SamsungNoteItem[],
  deletedNoteIds: string[] = loadDeletedNoteIds()
): SamsungNoteItem[] {
  const dead = new Set(deletedNoteIds);
  const byId = new Map<string, SamsungNoteItem>();
  for (const n of localNotes) {
    if (!dead.has(n.id)) byId.set(n.id, n);
  }
  for (const remote of remoteNotes) {
    if (dead.has(remote.id)) continue;
    const existing = byId.get(remote.id);
    if (!existing) {
      byId.set(remote.id, remote);
    } else {
      const existingTs = Date.parse(existing.updatedAt || existing.createdAt) || 0;
      const remoteTs = Date.parse(remote.updatedAt || remote.createdAt) || 0;
      if (remoteTs > existingTs) {
        byId.set(remote.id, remote);
      }
    }
  }
  return sortNotes(Array.from(byId.values())).slice(0, 200);
}

export async function fetchCloudNotes(): Promise<{
  ok: boolean;
  notes: SamsungNoteItem[];
  deletedNoteIds: string[];
}> {
  const profile = loadOperatorProfile();
  const deviceId = getOrCreateDeviceId();
  const params = new URLSearchParams();
  if (deviceId) params.set('deviceId', deviceId);
  if (profile.phone) params.set('operatorPhone', profile.phone);
  if (profile.name) params.set('operatorName', profile.name);

  const outcome = await getJsonFromBackendEndpoints<{
    ok?: boolean;
    notes?: unknown[];
    deletedNoteIds?: unknown[];
  }>(`/api/notes?${params.toString()}`, {
    headers: {
      'X-Device-Id': deviceId,
      ...(profile.phone ? { 'X-Operator-Phone': profile.phone } : {}),
    },
    timeoutMs: 8_000,
  });

  const deletedNoteIds = Array.isArray(outcome.data?.deletedNoteIds)
    ? outcome.data.deletedNoteIds.filter(
        (x): x is string => typeof x === 'string' && Boolean(x)
      )
    : [];
  if (outcome.ok && deletedNoteIds.length > 0) markNotesDeleted(deletedNoteIds);
  return {
    ok: outcome.ok,
    notes: normalizeNotesArray(outcome.data?.notes),
    deletedNoteIds,
  };
}

export async function saveCloudNotes(notes: SamsungNoteItem[]): Promise<boolean> {
  if (typeof navigator !== 'undefined' && navigator.onLine === false) {
    setNotesPendingSync(true);
    return false;
  }
  const profile = loadOperatorProfile();
  const deviceId = getOrCreateDeviceId();
  const outcome = await putJsonToBackendEndpoints<{ ok?: boolean }>(
    '/api/notes',
    {
      deviceId,
      operatorName: profile.name || 'مستخدم_عام',
      operatorPhone: profile.phone || '',
      notes: normalizeNotesArray(notes),
      deletedNoteIds: loadDeletedNoteIds(),
    },
    {
      headers: {
        'X-Device-Id': deviceId,
        ...(profile.phone ? { 'X-Operator-Phone': profile.phone } : {}),
      },
      timeoutMs: 8_000,
    }
  );
  setNotesPendingSync(!outcome.ok);
  return outcome.ok;
}

export async function flushCloudNotesSync(): Promise<boolean> {
  if (!hasNotesPendingSync()) return false;
  if (typeof navigator !== 'undefined' && navigator.onLine === false) return false;
  const local = loadLocalNotes();
  return saveCloudNotes(local);
}
