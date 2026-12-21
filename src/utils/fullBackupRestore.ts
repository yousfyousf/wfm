export type RestoreCandidateKind =
  | 'posts'
  | 'comments'
  | 'chats'
  | 'templates'
  | 'customerSync'
  | 'workspaceReports'
  | 'media'
  | 'telemetryEvents'
  | 'notes'
  | 'userAiKeys';

export interface RestoreCandidate {
  key: string;
  kind: RestoreCandidateKind;
  id: string;
  userKey?: string;
  label: string;
}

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

const safeId = (raw: unknown, max = 200): string =>
  typeof raw === 'string' && raw.length > 0 && raw.length <= max && !['__proto__', 'constructor', 'prototype'].includes(raw)
    ? raw
    : '';
const object = (raw: unknown): Record<string, unknown> =>
  raw && typeof raw === 'object' && !Array.isArray(raw) ? raw as Record<string, unknown> : {};
const list = (raw: unknown): unknown[] => Array.isArray(raw) ? raw : [];
const truncate = (raw: unknown, max = 90): string =>
  typeof raw === 'string' ? raw.replace(/\s+/g, ' ').trim().slice(0, max) : '';
const pairKey = (kind: RestoreCandidateKind, userKey: string | undefined, id: string) =>
  `${kind}:${userKey ? `${userKey}\u0000` : ''}${id}`;

export function buildFullBackupRestoreCandidates(rawBackup: unknown): RestoreCandidate[] {
  const envelope = object(rawBackup);
  const data = object(envelope.data);
  const candidates = new Map<string, RestoreCandidate>();
  const add = (kind: RestoreCandidateKind, idRaw: unknown, labelRaw: unknown, userKeyRaw?: unknown) => {
    const id = safeId(idRaw);
    const userKey = userKeyRaw === undefined ? undefined : safeId(userKeyRaw, 100);
    if (!id || (userKeyRaw !== undefined && !userKey)) return;
    const key = pairKey(kind, userKey, id);
    const label = truncate(labelRaw) || id;
    if (!candidates.has(key)) candidates.set(key, { key, kind, id, ...(userKey ? { userKey } : {}), label });
  };

  const tombstones = object(data.tombstones);
  const deletedSocial = {
    posts: new Set(list(tombstones.posts).map((id) => safeId(id)).filter(Boolean)),
    comments: new Set(list(tombstones.comments).map((id) => safeId(id)).filter(Boolean)),
    chats: new Set(list(tombstones.chats).map((id) => safeId(id)).filter(Boolean)),
  };
  for (const kind of ['posts', 'comments', 'chats'] as const) {
    for (const value of list(data[kind])) {
      const item = object(value);
      const id = safeId(item.id);
      if (!id || deletedSocial[kind].has(id)) continue;
      add(kind, id, item.title || item.text || item.content || item.senderName || item.authorName);
    }
  }

  const templates = object(data.templates);
  const deletedTemplates = new Set(list(templates.deletedTemplateIds).map((id) => safeId(id)).filter(Boolean));
  for (const value of list(templates.templates)) {
    const item = object(value);
    if (!deletedTemplates.has(safeId(item.id))) add('templates', item.id, item.name);
  }

  const customers = object(data.customerSync);
  for (const [id, value] of Object.entries(object(customers.entries))) {
    const entry = object(value);
    if (entry.deleted === true) continue;
    const record = object(entry.record);
    add('customerSync', id, record.name || record.customerName || record.workOrder || id);
  }

  for (const value of list(data.userWorkspaces)) {
    const workspace = object(value);
    const userKey = safeId(workspace.userKey, 100);
    if (!userKey) continue;
    const deleted = new Set(list(workspace.ownerDeletedReportIds).map((id) => safeId(id)).filter(Boolean));
    const reports = [
      ...list(workspace.reports),
      ...Object.values(object(workspace.templateReports)).flatMap((items) => list(items)),
    ];
    for (const valueReport of reports) {
      const report = object(valueReport);
      const id = safeId(report.id);
      if (!id || deleted.has(id)) continue;
      add('workspaceReports', id, report.workOrder || report.title || report.operatorName, userKey);
    }
  }

  const telemetry = object(data.telemetryEvents);
  const deletedTelemetry = new Set(list(telemetry.deletedIds).map((id) => safeId(id)).filter(Boolean));
  for (const value of list(telemetry.events)) {
    const event = object(value);
    const id = safeId(event.id);
    if (!id || deletedTelemetry.has(id)) continue;
    add('telemetryEvents', id, event.actionSummary || event.actionType || event.workOrder);
  }

  for (const value of list(data.media)) {
    const item = object(value);
    const id = safeId(item.id, 64);
    if (!id || typeof item.dataBase64 !== 'string' || !item.dataBase64) continue;
    const postId = safeId(item.postId, 64);
    const details = [
      truncate(item.mimeType, 40),
      truncate(item.label, 16),
      postId ? `post ${postId}` : '',
      Number.isSafeInteger(Number(item.sizeBytes)) && Number(item.sizeBytes) > 0
        ? `${Math.floor(Number(item.sizeBytes))} B`
        : '',
    ].filter(Boolean);
    add('media', id, details.join(' · '));
  }

  const notes = object(data.notes);
  const noteTombstones = object(data.notesTombstones);
  for (const [userKey, noteList] of Object.entries(notes)) {
    const deleted = new Set(list(noteTombstones[userKey]).map((value) => safeId(object(value).id || value)).filter(Boolean));
    for (const value of list(noteList)) {
      const note = object(value);
      const id = safeId(note.id);
      if (!id || deleted.has(id)) continue;
      add('notes', id, note.title || note.content, userKey);
    }
  }

  if (data.aiKeyBackupEncryption === 'wfm-backup-aes-256-gcm-v1') {
    for (const [collection, rawEntries] of Object.entries(object(data.userAiKeys))) {
      if (!/^userAiKeys:[a-f0-9]{64}$/.test(collection)) continue;
      for (const value of list(rawEntries)) {
        const entry = object(value);
        const id = safeId(entry.id, 100);
        if (!id || typeof entry.keyEnc !== 'string' || !entry.keyEnc.startsWith('wfm-bak1.')) continue;
        const ownerName = truncate(entry.ownerName, 48);
        const provider = truncate(entry.provider, 24);
        const label = truncate(entry.label, 48);
        const last4 = truncate(entry.last4, 4);
        add('userAiKeys', id, `${ownerName ? `${ownerName} — ` : ''}${provider}${label ? ` — ${label}` : ''}${last4 ? ` ••••${last4}` : ''}`, collection);
      }
    }
  }

  return [...candidates.values()];
}

export function selectionFromRestoreCandidates(candidates: readonly RestoreCandidate[]): FullBackupRestoreSelection {
  const selection: FullBackupRestoreSelection = {
    posts: [], comments: [], chats: [], templates: [], customerSync: [], media: [], telemetryEvents: [],
    workspaceReports: [], notes: [], userAiKeys: [],
  };
  for (const candidate of candidates) {
    if (candidate.kind === 'workspaceReports' || candidate.kind === 'notes') {
      if (candidate.userKey) selection[candidate.kind].push({ userKey: candidate.userKey, id: candidate.id });
    } else if (candidate.kind === 'userAiKeys') {
      if (candidate.userKey) selection.userAiKeys.push({ collection: candidate.userKey, id: candidate.id });
    } else {
      selection[candidate.kind].push(candidate.id);
    }
  }
  return selection;
}

export function restoreCandidateKindLabel(kind: RestoreCandidateKind, isEn: boolean): string {
  const labels: Record<RestoreCandidateKind, { ar: string; en: string }> = {
    posts: { ar: 'منشور', en: 'Post' },
    comments: { ar: 'تعليق', en: 'Comment' },
    chats: { ar: 'رسالة', en: 'Message' },
    templates: { ar: 'قالب', en: 'Template' },
    customerSync: { ar: 'عميل', en: 'Customer' },
    workspaceReports: { ar: 'تقرير', en: 'Report' },
    media: { ar: 'فيديو', en: 'Video' },
    telemetryEvents: { ar: 'حدث نشاط', en: 'Activity' },
    notes: { ar: 'ملاحظة', en: 'Note' },
    userAiKeys: { ar: 'مفتاح AI', en: 'AI key' },
  };
  return labels[kind][isEn ? 'en' : 'ar'];
}
