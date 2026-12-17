/**
 * Owner-only full server backup envelope (v2.0.36).
 *
 * Why this exists: without DATABASE_URL the server data lives in the
 * ephemeral container filesystem, so every republish forgets approved users
 * and resets the pinned post. This file lets the owner download EVERYTHING
 * that matters (approvals incl. credential hashes, bans, posts, comments,
 * chats, notes, templates) before an update and merge it back afterwards.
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

export const FULL_BACKUP_KIND = 'wfm-full-server-backup';
export const FULL_BACKUP_VERSION = 1;

export interface FullBackupData {
  userApprovals: unknown[];
  /** Bans plus owner-unban tombstones; legacy backups hold a bare bans array. */
  bannedUsers: { bans: unknown[]; unbans: unknown[] };
  registeredUsers: unknown[];
  joinRequests: unknown[];
  profiles: unknown[];
  posts: unknown[];
  comments: unknown[];
  chats: unknown[];
  tombstones: { posts: string[]; comments: string[]; chats: string[] };
  notes: Record<string, unknown>;
  templates: { templates: unknown[]; deletedTemplateIds: string[] };
  /** Automation activation (groups, Telegram enc token, companion key hash). */
  whatsappSettings: Record<string, unknown> | null;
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

const MAX_ITEMS: Record<string, number> = {
  userApprovals: 5000,
  bannedUsers: 500,
  registeredUsers: 200,
  joinRequests: 500,
  profiles: 600,
  posts: 300,
  comments: 2000,
  chats: 2000,
  templates: 250,
  whatsappImports: 300,
};

function asArray(raw: unknown, key: string): unknown[] {
  if (!Array.isArray(raw)) return [];
  return raw.slice(0, MAX_ITEMS[key] ?? 5000);
}

function asStringArray(raw: unknown, max = 5000): string[] {
  if (!Array.isArray(raw)) return [];
  return raw
    .filter((x): x is string => typeof x === 'string' && x.length > 0 && x.length <= 120)
    .slice(0, max);
}

function asNotesMap(raw: unknown, maxPerUser = 200): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return out;
  for (const [key, value] of Object.entries(raw as Record<string, unknown>)) {
    if (!key || key === '__proto__' || key === 'constructor' || key === 'prototype') continue;
    if (Object.keys(out).length >= 1000) break;
    out[key] = Array.isArray(value) ? value.slice(0, maxPerUser) : [];
  }
  return out;
}

/** Normalize any candidate data object into the bounded backup shape. */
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
    tombstones: {
      posts: asStringArray(tomb.posts),
      comments: asStringArray(tomb.comments),
      chats: asStringArray(tomb.chats),
    },
    notes: asNotesMap(d.notes),
    templates: {
      templates: asArray(templatesRaw.templates, 'templates'),
      deletedTemplateIds: asStringArray(templatesRaw.deletedTemplateIds, 1000),
    },
    whatsappSettings:
      d.whatsappSettings && typeof d.whatsappSettings === 'object' && !Array.isArray(d.whatsappSettings)
        ? (d.whatsappSettings as Record<string, unknown>)
        : null,
    whatsappImports: asArray(d.whatsappImports, 'whatsappImports'),
    notesTombstones: asNotesMap(d.notesTombstones, 500),
  };
}

export function countFullBackupData(data: FullBackupData): Record<string, number> {
  return {
    userApprovals: data.userApprovals.length,
    bannedUsers: data.bannedUsers.bans.length,
    registeredUsers: data.registeredUsers.length,
    joinRequests: data.joinRequests.length,
    profiles: data.profiles.length,
    posts: data.posts.length,
    comments: data.comments.length,
    chats: data.chats.length,
    notesUsers: Object.keys(data.notes).length,
    templates: data.templates.templates.length,
    whatsappImports: data.whatsappImports.length,
    whatsappSettings: data.whatsappSettings ? 1 : 0,
  };
}

export function buildFullBackupEnvelope(params: {
  appVersion: string;
  data: unknown;
  exportedAt?: string;
}): FullBackupEnvelope {
  const data = normalizeFullBackupData(params.data);
  return {
    kind: FULL_BACKUP_KIND,
    version: FULL_BACKUP_VERSION,
    appVersion: params.appVersion,
    exportedAt: params.exportedAt || new Date().toISOString(),
    warning:
      'ملف حساس: يحتوي على هاشات كلمات المرور وأسرار الأجهزة وأرقام هواتف ومحادثات وملاحظات خاصة. احفظه في مكان آمن ولا تشاركه مع أحد.',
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
  const data = normalizeFullBackupData(env.data);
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
