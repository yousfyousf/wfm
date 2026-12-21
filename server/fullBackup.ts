/**
 * Owner-only full server backup envelope (v2.0.36).
 *
 * Why this exists: without DATABASE_URL the server data lives in the
 * ephemeral container filesystem, so every republish forgets approved users
 * and resets the pinned post. This file lets the owner download EVERYTHING
 * server-owned that matters (approvals incl. credential hashes, bans, stable-
 * account workspaces, customer records and deletion markers, posts, comments,
 * chats, media bytes, raw telemetry events, notes and templates) before an
 * update and merge it back afterwards.
 *
 * SECURITY: the backup contains password hashes (scrypt) and device-secret
 * hashes plus phone numbers and private chats/notes. It is only ever served
 * behind an owner session, and the dashboard warns the owner to keep the
 * file private. Never route this through Composio Drive/Sheets: those act
 * via a per-user connected account + API key, so the "store" would depend on
 * one person's OAuth connection and would park credential hashes in a
 * personal Drive/Sheet — the wrong security boundary and no transactions.
 * The durable fix is a free Postgres (Neon) DATABASE_URL; this backup is
 * the safety net until then. See docs/persistence-and-backup.md.
 */

import { normalizeVoiceSearchHistoryMap } from './voiceSearchHistoryStore.js';

import { BACKUP_ENCRYPTION_FORMAT } from './backupCryptography.js';
import { MAX_USER_AI_KEYS, normalizeUserAiKeyBackupSnapshot } from './userAiKeys.js';

export const FULL_BACKUP_KIND = 'wfm-full-server-backup';
export const FULL_BACKUP_VERSION = 2;

export interface FullBackupData {
  userApprovals: unknown[];
  /** Account-owned workspaces are keyed by the stable approval publicId. */
  userWorkspaces: unknown[];
  /** Customer records and their deletion markers, keyed by record key. */
  customerSync: { seq: number; entries: Record<string, unknown> } | null;
  /** Bans plus owner-unban tombstones; legacy backups hold a bare bans array. */
  bannedUsers: { bans: unknown[]; unbans: unknown[] };
  registeredUsers: unknown[];
  joinRequests: unknown[];
  profiles: unknown[];
  posts: unknown[];
  comments: unknown[];
  chats: unknown[];
  groups: unknown[];
  groupMemberships: unknown[];
  messageHides: unknown[];
  tombstones: { posts: string[]; comments: string[]; chats: string[] };
  /** Community video rendition bytes, not only metadata embedded in posts. */
  media: unknown[];
  /** Raw activity events plus deletion markers. */
  telemetryEvents: { events: unknown[]; deletedIds: string[] };
  notes: Record<string, unknown>;
  voiceSearchHistory: Record<string, unknown[]>;
  templates: { templates: unknown[]; deletedTemplateIds: string[] };
  /** Automation/AI-key settings (encrypted). */
  whatsappSettings: Record<string, unknown> | null;
  /** Personal user keys, re-encrypted with WFM_BACKUP_ENCRYPTION_KEY. */
  userAiKeys: Record<string, unknown[]>;
  aiKeyBackupEncryption: typeof BACKUP_ENCRYPTION_FORMAT | null;
  whatsappImports: unknown[];
  notesTombstones: Record<string, unknown>;
}

export interface FullBackupEnvelope {
  kind: typeof FULL_BACKUP_KIND;
  version: number;
  appVersion: string;
  exportedAt: string;
  warning: string;
  counts: Record<string, number>;
  data: FullBackupData;
}

/** Per-item opt-in. Empty or omitted arrays never clear a deletion marker. */
export interface FullBackupRestoreSelection {
  posts: string[];
  comments: string[];
  chats: string[];
  templates: string[];
  customerSync: string[];
  media: string[];
  telemetryEvents: string[];
  workspaceReports: Array<{ userKey: string; id: string }>;
  notes: Array<{ userKey: string; id: string }>;
  userAiKeys: Array<{ collection: string; id: string }>;
}

function cleanSelectedIds(raw: unknown, limit = 10_000): string[] {
  if (!Array.isArray(raw)) return [];
  const ids = new Set<string>();
  for (const value of raw.slice(0, limit)) {
    if (typeof value !== 'string') continue;
    const id = value.trim();
    if (!id || id.length > 200 || id === '__proto__' || id === 'constructor' || id === 'prototype') continue;
    ids.add(id);
  }
  return [...ids];
}

function cleanSelectedPairs(raw: unknown): Array<{ userKey: string; id: string }> {
  if (!Array.isArray(raw)) return [];
  const pairs = new Map<string, { userKey: string; id: string }>();
  for (const value of raw.slice(0, 20_000)) {
    if (!value || typeof value !== 'object' || Array.isArray(value)) continue;
    const pair = value as Record<string, unknown>;
    const userKey = typeof pair.userKey === 'string' ? pair.userKey.trim() : '';
    const id = typeof pair.id === 'string' ? pair.id.trim() : '';
    if (!userKey || userKey.length > 100 || !id || id.length > 200) continue;
    if (['__proto__', 'constructor', 'prototype'].includes(userKey) || ['__proto__', 'constructor', 'prototype'].includes(id)) continue;
    pairs.set(`${userKey}\u0000${id}`, { userKey, id });
  }
  return [...pairs.values()];
}

function cleanSelectedUserAiKeyPairs(raw: unknown): Array<{ collection: string; id: string }> {
  if (!Array.isArray(raw)) return [];
  const pairs = new Map<string, { collection: string; id: string }>();
  for (const value of raw.slice(0, 20_000)) {
    if (!value || typeof value !== 'object' || Array.isArray(value)) continue;
    const pair = value as Record<string, unknown>;
    const collection = typeof pair.collection === 'string' ? pair.collection.trim() : '';
    const id = typeof pair.id === 'string' ? pair.id.trim() : '';
    if (!/^userAiKeys:[a-f0-9]{64}$/.test(collection) || !id || id.length > 100) continue;
    if (['__proto__', 'constructor', 'prototype'].includes(id)) continue;
    pairs.set(`${collection}\u0000${id}`, { collection, id });
  }
  return [...pairs.values()];
}

export function parseFullBackupRestoreSelection(raw: unknown): FullBackupRestoreSelection {
  const source = raw && typeof raw === 'object' && !Array.isArray(raw)
    ? raw as Record<string, unknown>
    : {};
  return {
    posts: cleanSelectedIds(source.posts),
    comments: cleanSelectedIds(source.comments),
    chats: cleanSelectedIds(source.chats),
    templates: cleanSelectedIds(source.templates),
    customerSync: cleanSelectedIds(source.customerSync),
    media: cleanSelectedIds(source.media),
    telemetryEvents: cleanSelectedIds(source.telemetryEvents),
    workspaceReports: cleanSelectedPairs(source.workspaceReports),
    notes: cleanSelectedPairs(source.notes),
    userAiKeys: cleanSelectedUserAiKeyPairs(source.userAiKeys),
  };
}

const MAX_ITEMS: Record<string, number> = {
  userApprovals: 5000,
  userWorkspaces: 100,
  bannedUsers: 500,
  joinRequests: 500,
  profiles: 600,
  posts: 300,
  comments: 2000,
  groups: 10_000,
  groupMemberships: 100_000,
  messageHides: 100_000,
  templates: 250,
  whatsappImports: 300,
};

const UNBOUNDED_BACKUP_ARRAYS = new Set(['chats', 'registeredUsers', 'telemetryEvents']);

function asArray(raw: unknown, key: string): unknown[] {
  if (!Array.isArray(raw)) return [];
  // These collections are historical/user inventories and must not be
  // truncated in a file labelled full backup. Other legacy bounds are
  // protected by an overflow preflight that rejects incomplete files.
  if (UNBOUNDED_BACKUP_ARRAYS.has(key)) return raw;
  return raw.slice(0, MAX_ITEMS[key] ?? 5000);
}

function asStringArray(raw: unknown): string[] {
  if (!Array.isArray(raw)) return [];
  return raw
    .filter((x): x is string => typeof x === 'string' && x.length > 0);
}

function asNotesMap(raw: unknown): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return out;
  for (const [key, value] of Object.entries(raw as Record<string, unknown>)) {
    if (!key || key === '__proto__' || key === 'constructor' || key === 'prototype') continue;
    out[key] = Array.isArray(value) ? value : [];
  }
  return out;
}

function asVoiceSearchHistoryMap(raw: unknown): Record<string, unknown[]> {
  // The domain normalizer caps each user's history at 20 and the map at 1000.
  // Refuse out-of-range snapshots rather than silently exporting/restoring a
  // partial history under the label "full backup".
  if (raw && typeof raw === 'object' && !Array.isArray(raw)) {
    const source = raw as Record<string, unknown>;
    if (Object.keys(source).length > 1000) {
      throw new Error('تتجاوز سجلات البحث الصوتي حد الاستعادة؛ لم تُنشأ نسخة احتياطية جزئية.');
    }
    for (const [userKey, entries] of Object.entries(source)) {
      if (userKey && Array.isArray(entries) && entries.length > 20) {
        throw new Error('تتجاوز سجلات البحث الصوتي حد الاستعادة؛ لم تُنشأ نسخة احتياطية جزئية.');
      }
    }
  }
  return normalizeVoiceSearchHistoryMap(raw);
}

/** Refuse any collection that the compatibility normalizer would truncate. */
function assertNoCappedCollectionOverflow(raw: unknown): void {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return;
  const data = raw as Record<string, unknown>;
  const assertArray = (key: string, value: unknown, max: number) => {
    if (Array.isArray(value) && value.length > max) {
      throw new Error(`تتجاوز مجموعة ${key} الحد المدعوم (${max})؛ رُفضت العملية لمنع نسخة احتياطية جزئية.`);
    }
  };
  for (const [key, max] of Object.entries(MAX_ITEMS)) {
    if (key === 'bannedUsers') {
      const banned = data.bannedUsers;
      if (Array.isArray(banned)) assertArray(key, banned, max);
      else if (banned && typeof banned === 'object' && !Array.isArray(banned)) {
        const parts = banned as Record<string, unknown>;
        assertArray('bannedUsers.bans', parts.bans, max);
        assertArray('bannedUsers.unbans', parts.unbans, max);
      }
      continue;
    }
    if (key === 'templates') {
      const templates = data.templates;
      if (Array.isArray(templates)) assertArray(key, templates, max);
      else if (templates && typeof templates === 'object' && !Array.isArray(templates)) {
        assertArray(key, (templates as Record<string, unknown>).templates, max);
      }
      continue;
    }
    if (key === 'telemetryEvents') {
      const telemetry = data.telemetryEvents;
      if (telemetry && typeof telemetry === 'object' && !Array.isArray(telemetry)) {
        assertArray(key, (telemetry as Record<string, unknown>).events, max);
      }
      continue;
    }
    assertArray(key, data[key], max);
  }
}

function asCustomerSyncStore(raw: unknown): FullBackupData['customerSync'] {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
  const source = raw as Record<string, unknown>;
  const rawEntries =
    source.entries && typeof source.entries === 'object' && !Array.isArray(source.entries)
      ? (source.entries as Record<string, unknown>)
      : {};
  const entries: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(rawEntries)) {
    if (!key || key.length > 200 || key === '__proto__' || key === 'constructor' || key === 'prototype') continue;
    if (!value || typeof value !== 'object' || Array.isArray(value)) continue;
    const entry = value as Record<string, unknown>;
    if (!entry.record || typeof entry.record !== 'object' || Array.isArray(entry.record)) continue;
    entries[key] = {
      record: entry.record,
      seq: Math.max(0, Math.floor(Number(entry.seq) || 0)),
      ...(entry.deleted === true ? { deleted: true } : {}),
    };
  }
  return { seq: Math.max(0, Math.floor(Number(source.seq) || 0)), entries };
}

function asMediaArray(raw: unknown): unknown[] {
  if (!Array.isArray(raw)) return [];
  const out: unknown[] = [];
  let totalBytes = 0;
  // Check declared aggregate size first, then verify every encoded payload.
  // This both avoids work on an over-budget snapshot and ensures restore will
  // not silently skip a truncated rendition.
  for (const value of raw) {
    if (!value || typeof value !== 'object' || Array.isArray(value)) {
      throw new Error('تحتوي بيانات الوسائط على عنصر غير صالح؛ لم تُنشأ نسخة احتياطية جزئية.');
    }
    const item = value as Record<string, unknown>;
    const sizeBytes = Math.floor(Number(item.sizeBytes));
    if (!Number.isSafeInteger(sizeBytes) || sizeBytes < 1 || sizeBytes > 8 * 1024 * 1024) {
      throw new Error('تتجاوز بيانات الوسائط حد العنصر المدعوم أو تحتوي عنصراً غير صالح؛ لم تُنشأ نسخة احتياطية جزئية.');
    }
    if (totalBytes + sizeBytes > 128 * 1024 * 1024) {
      throw new Error('تتجاوز بيانات الوسائط حد الحجم الكلي للنسخة الاحتياطية؛ لم تُنشأ نسخة جزئية.');
    }
    totalBytes += sizeBytes;
  }
  for (const value of raw) {
    const item = value as Record<string, unknown>;
    const sizeBytes = Math.floor(Number(item.sizeBytes));
    const dataBase64 = typeof item.dataBase64 === 'string' ? item.dataBase64 : '';
    if (!dataBase64 || dataBase64.length > Math.ceil(sizeBytes * 4 / 3) + 8) {
      throw new Error('حجم بيانات الوسائط لا يطابق بياناتها الوصفية؛ لم تُنشأ نسخة احتياطية جزئية.');
    }
    if (Buffer.from(dataBase64, 'base64').byteLength !== sizeBytes) {
      throw new Error('بيانات الوسائط مبتورة أو لا تطابق حجمها المعلن؛ رُفضت النسخة الاحتياطية.');
    }
    out.push(item);
  }
  return out;
}

function asTelemetrySnapshot(raw: unknown): FullBackupData['telemetryEvents'] {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return { events: [], deletedIds: [] };
  const source = raw as Record<string, unknown>;
  return {
    events: asArray(source.events, 'telemetryEvents'),
    deletedIds: asStringArray(source.deletedIds),
  };
}

function asUserAiKeySnapshot(raw: unknown): Record<string, unknown[]> {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return {};
  const source = raw as Record<string, unknown>;
  if (Object.keys(source).length > 5000) throw new Error('عدد حسابات مفاتيح AI يتجاوز حد النسخة المدعوم.');
  const normalized = normalizeUserAiKeyBackupSnapshot(source);
  for (const [collection, rawEntries] of Object.entries(source)) {
    if (!/^userAiKeys:[a-f0-9]{64}$/.test(collection) || !Array.isArray(rawEntries) || rawEntries.length > MAX_USER_AI_KEYS) {
      throw new Error('تحتوي النسخة على مجموعة مفاتيح AI غير صالحة.');
    }
    const entries = normalized[collection] || [];
    if (entries.length !== rawEntries.length || entries.some((entry) => !entry.keyEnc.startsWith('wfm-bak1.'))) {
      throw new Error('مفاتيح AI في النسخة غير مكتملة أو غير مشفرة بمفتاح النسخ المستقل.');
    }
  }
  return normalized;
}

/** Normalize a candidate without truncating recoverable collection contents. */
export function normalizeFullBackupData(raw: unknown): FullBackupData {
  const d =
    raw && typeof raw === 'object' && !Array.isArray(raw)
      ? (raw as Record<string, unknown>)
      : {};
  const tomb =
    d.tombstones && typeof d.tombstones === 'object' && !Array.isArray(d.tombstones)
      ? (d.tombstones as Record<string, unknown>)
      : {};
  const templatesRaw =
    d.templates && typeof d.templates === 'object' && !Array.isArray(d.templates)
      ? (d.templates as Record<string, unknown>)
      : Array.isArray(d.templates)
        ? { templates: d.templates, deletedTemplateIds: [] }
        : {};
  const bannedRaw =
    d.bannedUsers && typeof d.bannedUsers === 'object' && !Array.isArray(d.bannedUsers)
      ? (d.bannedUsers as Record<string, unknown>)
      : Array.isArray(d.bannedUsers)
        ? { bans: d.bannedUsers, unbans: [] }
        : {};
  return {
    userApprovals: asArray(d.userApprovals, 'userApprovals'),
    userWorkspaces: asArray(d.userWorkspaces, 'userWorkspaces'),
    customerSync: asCustomerSyncStore(d.customerSync),
    bannedUsers: {
      bans: asArray(bannedRaw.bans, 'bannedUsers'),
      unbans: asArray(bannedRaw.unbans, 'bannedUsers'),
    },
    registeredUsers: asArray(d.registeredUsers, 'registeredUsers'),
    joinRequests: asArray(d.joinRequests, 'joinRequests'),
    profiles: asArray(d.profiles, 'profiles'),
    posts: asArray(d.posts, 'posts'),
    comments: asArray(d.comments, 'comments'),
    chats: asArray(d.chats, 'chats'),
    groups: asArray(d.groups, 'groups'),
    groupMemberships: asArray(d.groupMemberships, 'groupMemberships'),
    messageHides: asArray(d.messageHides, 'messageHides'),
    media: asMediaArray(d.media),
    telemetryEvents: asTelemetrySnapshot(d.telemetryEvents),
    tombstones: {
      posts: asStringArray(tomb.posts),
      comments: asStringArray(tomb.comments),
      chats: asStringArray(tomb.chats),
    },
    notes: asNotesMap(d.notes),
    voiceSearchHistory: asVoiceSearchHistoryMap(d.voiceSearchHistory),
    templates: {
      templates: asArray(templatesRaw.templates, 'templates'),
      deletedTemplateIds: asStringArray(templatesRaw.deletedTemplateIds),
    },
    whatsappSettings:
      d.whatsappSettings && typeof d.whatsappSettings === 'object' && !Array.isArray(d.whatsappSettings)
        ? (d.whatsappSettings as Record<string, unknown>)
        : null,
    userAiKeys: asUserAiKeySnapshot(d.userAiKeys),
    aiKeyBackupEncryption: d.aiKeyBackupEncryption === BACKUP_ENCRYPTION_FORMAT
      ? BACKUP_ENCRYPTION_FORMAT
      : null,
    whatsappImports: asArray(d.whatsappImports, 'whatsappImports'),
    notesTombstones: asNotesMap(d.notesTombstones),
  };
}

export function countFullBackupData(data: FullBackupData): Record<string, number> {
  return {
    userApprovals: data.userApprovals.length,
    userWorkspaces: data.userWorkspaces.length,
    customerSyncEntries: data.customerSync ? Object.keys(data.customerSync.entries).length : 0,
    bannedUsers: data.bannedUsers.bans.length,
    registeredUsers: data.registeredUsers.length,
    joinRequests: data.joinRequests.length,
    profiles: data.profiles.length,
    posts: data.posts.length,
    comments: data.comments.length,
    chats: data.chats.length,
    groups: data.groups.length,
    groupMemberships: data.groupMemberships.length,
    messageHides: data.messageHides.length,
    mediaItems: data.media.length,
    telemetryEvents: data.telemetryEvents.events.length,
    notesUsers: Object.keys(data.notes).length,
    voiceSearchHistoryUsers: Object.keys(data.voiceSearchHistory).length,
    templates: data.templates.templates.length,
    whatsappImports: data.whatsappImports.length,
    whatsappSettings: data.whatsappSettings ? 1 : 0,
    userAiKeys: Object.values(data.userAiKeys).reduce((sum, entries) => sum + entries.length, 0),
  };
}

export function buildFullBackupEnvelope(params: {
  appVersion: string;
  data: unknown;
  exportedAt?: string;
}): FullBackupEnvelope {
  assertNoCappedCollectionOverflow(params.data);
  const data = normalizeFullBackupData(params.data);
  const userAiKeyCount = Object.values(data.userAiKeys).reduce((sum, entries) => sum + entries.length, 0);
  if (userAiKeyCount > 0 && data.aiKeyBackupEncryption !== BACKUP_ENCRYPTION_FORMAT) {
    throw new Error('لا يمكن تضمين مفاتيح AI دون تشفيرها بمفتاح WFM_BACKUP_ENCRYPTION_KEY المستقل.');
  }
  return {
    kind: FULL_BACKUP_KIND,
    version: FULL_BACKUP_VERSION,
    appVersion: params.appVersion,
    exportedAt: params.exportedAt || new Date().toISOString(),
    warning:
      'ملف حساس: يحتوي على هاشات كلمات المرور وأسرار الأجهزة وأرقام هواتف ومحادثات وملاحظات وملفات فيديو خاصة. احفظه في مكان آمن ولا تشاركه مع أحد.',
    counts: countFullBackupData(data),
    data,
  };
}

/**
 * Validate an uploaded restore file. Accepts the envelope or a bare
 * `{ backup: envelope }` wrapper. Returns null for anything that is not a
 * recognizable wfm full backup, so a wrong file can never half-merge.
 */
export function parseFullBackupEnvelope(
  raw: unknown
): { envelope: FullBackupEnvelope } | { error: string } {
  const candidate =
    raw && typeof raw === 'object' && !Array.isArray(raw) &&
    'backup' in (raw as Record<string, unknown>)
      ? (raw as Record<string, unknown>).backup
      : raw;
  if (!candidate || typeof candidate !== 'object' || Array.isArray(candidate)) {
    return { error: 'ملف النسخة الاحتياطية غير صالح.' };
  }
  const env = candidate as Record<string, unknown>;
  if (env.kind !== FULL_BACKUP_KIND) {
    return {
      error: 'هذا الملف ليس نسخة احتياطية كاملة من نظام المتابعة (wfm-full-server-backup).',
    };
  }
  const version = typeof env.version === 'number' ? env.version : 0;
  if (version < 1 || version > FULL_BACKUP_VERSION) {
    return { error: `إصدار النسخة الاحتياطية (${version}) غير مدعوم في هذا الإصدار.` };
  }
  if (!env.data || typeof env.data !== 'object' || Array.isArray(env.data)) {
    return { error: 'ملف النسخة الاحتياطية لا يحتوي على بيانات.' };
  }
  let data: FullBackupData;
  try {
    assertNoCappedCollectionOverflow(env.data);
    data = normalizeFullBackupData(env.data);
    const userAiKeyCount = Object.values(data.userAiKeys).reduce((sum, entries) => sum + entries.length, 0);
    if (userAiKeyCount > 0 && data.aiKeyBackupEncryption !== BACKUP_ENCRYPTION_FORMAT) {
      throw new Error('مفاتيح AI في النسخة لا تحمل وسم التشفير المستقل المطلوب.');
    }
  } catch (error) {
    return {
      error: error instanceof Error
        ? error.message
        : 'تعذر التحقق من اكتمال النسخة الاحتياطية؛ رُفضت الاستعادة.',
    };
  }
  return {
    envelope: {
      kind: FULL_BACKUP_KIND,
      version,
      appVersion: typeof env.appVersion === 'string' ? env.appVersion.slice(0, 32) : '',
      exportedAt: typeof env.exportedAt === 'string' ? env.exportedAt.slice(0, 64) : '',
      warning: '',
      counts: countFullBackupData(data),
      data,
    },
  };
}
