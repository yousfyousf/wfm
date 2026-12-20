import crypto from 'node:crypto';
import { sanitizeTextField } from './securityUtils.js';
import { atomicWriteJsonSync, readJsonWithBackupFallback } from './persistentJsonStore.js';
import type { SocialDurableAdapter } from './socialStore.js';
import { createDurableVersionTracker } from './durableAdapter.js';

/**
 * Inbound WhatsApp import log (official Business Platform webhook only).
 * Messages wait here as `pending` until a user reviews and imports them
 * into reports from the app — nothing is auto-saved as a report.
 */
export type WhatsAppImportStatus = 'pending' | 'imported' | 'rejected' | 'failed';

export interface WhatsAppImportItem {
  id: string;
  messageId: string;
  from: string;
  senderName: string;
  text: string;
  receivedAt: string;
  status: WhatsAppImportStatus;
  error?: string;
}

const MAX_ITEMS = 300;

export function sanitizeWhatsAppImportItem(raw: unknown): WhatsAppImportItem | null {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
  const m = raw as Record<string, unknown>;
  const id = sanitizeTextField(m.id, 64);
  if (!id) return null;
  const status = ['pending', 'imported', 'rejected', 'failed'].includes(String(m.status))
    ? (m.status as WhatsAppImportStatus)
    : 'pending';
  return {
    id,
    messageId: sanitizeTextField(m.messageId, 128),
    from: sanitizeTextField(m.from, 40),
    senderName: sanitizeTextField(m.senderName, 100),
    text: sanitizeTextField(m.text, 4000),
    receivedAt:
      typeof m.receivedAt === 'string' && !Number.isNaN(Date.parse(m.receivedAt))
        ? new Date(m.receivedAt).toISOString()
        : new Date().toISOString(),
    status,
    ...(sanitizeTextField(m.error, 300) ? { error: sanitizeTextField(m.error, 300) } : {}),
  };
}

/** Extract text messages from a Meta WhatsApp webhook payload. */
export function extractWhatsAppWebhookMessages(payload: unknown): Array<{
  messageId: string;
  from: string;
  senderName: string;
  text: string;
  timestamp?: string;
}> {
  const out: Array<{
    messageId: string;
    from: string;
    senderName: string;
    text: string;
    timestamp?: string;
  }> = [];
  const root = payload as {
    entry?: Array<{
      changes?: Array<{
        value?: {
          contacts?: Array<{ wa_id?: string; profile?: { name?: string } }>;
          messages?: Array<{
            id?: string;
            from?: string;
            timestamp?: string;
            type?: string;
            text?: { body?: string };
          }>;
        };
      }>;
    }>;
  };
  for (const entry of root?.entry || []) {
    for (const change of entry.changes || []) {
      const value = change.value;
      const contacts = new Map(
        (value?.contacts || []).map((c) => [c.wa_id || '', c.profile?.name || ''])
      );
      for (const message of value?.messages || []) {
        if (message.type && message.type !== 'text') continue;
        const text = message.text?.body || '';
        if (!text.trim()) continue;
        out.push({
          messageId: message.id || '',
          from: message.from || '',
          senderName: contacts.get(message.from || '') || '',
          text,
          timestamp: message.timestamp,
        });
      }
    }
  }
  return out;
}

export function createWhatsAppImportStore(options?: {
  filePath?: string;
  durableAdapter?: SocialDurableAdapter | null;
}) {
  const filePath = options?.filePath;
  const durableAdapter = options?.durableAdapter || null;
  let items: WhatsAppImportItem[] = [];
  let pendingPersistence: Promise<void> = Promise.resolve();
  let localPersistenceError: Error | null = null;
  let durablePersistenceError: Error | null = null;
  let lastDurableLoadAt = 0;
  const importsVersion = createDurableVersionTracker('whatsappImports');

  if (filePath) {
    const { data } = readJsonWithBackupFallback<unknown>(filePath);
    if (Array.isArray(data)) {
      items = data
        .map(sanitizeWhatsAppImportItem)
        .filter((item): item is WhatsAppImportItem => Boolean(item))
        .slice(0, MAX_ITEMS);
    }
  }

  const persist = () => {
    if (filePath) {
      try {
        atomicWriteJsonSync(filePath, items);
        localPersistenceError = null;
      } catch (err) {
        localPersistenceError = err instanceof Error ? err : new Error(String(err));
      }
    }
    if (durableAdapter) {
      const snapshot = JSON.parse(JSON.stringify(items)) as unknown;
      pendingPersistence = pendingPersistence
        .then(async () => {
          importsVersion.noteSaved(
            await durableAdapter.save('whatsappImports', snapshot)
          );
          durablePersistenceError = null;
        })
        .catch((err) => {
          importsVersion.noteSaveFailed();
          durablePersistenceError = err instanceof Error ? err : new Error(String(err));
        });
    }
  };

  const refreshFromDurable = async (force = false): Promise<void> => {
    if (!durableAdapter?.loadCollection && !durableAdapter?.loadCollectionIfChanged)
      return;
    const now = Date.now();
    if (!force && now - lastDurableLoadAt < 5000) return;
    lastDurableLoadAt = now;
    try {
      const loaded = await importsVersion.load(durableAdapter);
      if (!loaded.changed) return; // version match: no payload transferred
      const raw = loaded.payload;
      if (Array.isArray(raw)) {
        const known = new Set(items.map((i) => i.id));
        const knownMessages = new Set(items.map((i) => i.messageId).filter(Boolean));
        for (const entry of raw) {
          const item = sanitizeWhatsAppImportItem(entry);
          if (!item || known.has(item.id) || (item.messageId && knownMessages.has(item.messageId))) continue;
          known.add(item.id);
          if (item.messageId) knownMessages.add(item.messageId);
          items.push(item);
        }
        items.sort((a, b) => Date.parse(b.receivedAt) - Date.parse(a.receivedAt));
        items = items.slice(0, MAX_ITEMS);
      }
    } catch {
      // local cache remains
    }
  };

  const addMessages = (
    messages: Array<{ messageId: string; from: string; senderName: string; text: string; timestamp?: string }>
  ): { added: number; duplicates: number } => {
    let added = 0;
    let duplicates = 0;
    for (const message of messages) {
      if (
        message.messageId &&
        items.some((item) => item.messageId === message.messageId)
      ) {
        duplicates += 1;
        continue;
      }
      const numericTimestamp = /^\d{9,13}$/.test(message.timestamp || '')
        ? Number(message.timestamp)
        : NaN;
      const timestampMs = Number.isFinite(numericTimestamp)
        ? numericTimestamp < 100_000_000_000 ? numericTimestamp * 1000 : numericTimestamp
        : NaN;
      const timestampDate = Number.isFinite(timestampMs)
        ? new Date(timestampMs)
        : new Date(message.timestamp || '');
      const receivedAt = message.timestamp && !Number.isNaN(timestampDate.getTime())
        ? timestampDate.toISOString()
        : new Date().toISOString();
      items.unshift({
        id: `waimp_${crypto.randomBytes(8).toString('hex')}`,
        messageId: sanitizeTextField(message.messageId, 128),
        from: sanitizeTextField(message.from, 40),
        senderName: sanitizeTextField(message.senderName, 100),
        text: sanitizeTextField(message.text, 4000),
        receivedAt,
        status: 'pending',
      });
      added += 1;
    }
    items = items.slice(0, MAX_ITEMS);
    if (added > 0) persist();
    return { added, duplicates };
  };

  const recordFailure = (error: string) => {
    items.unshift({
      id: `waimp_${crypto.randomBytes(8).toString('hex')}`,
      messageId: '',
      from: '',
      senderName: '',
      text: '',
      receivedAt: new Date().toISOString(),
      status: 'failed',
      error: sanitizeTextField(error, 300),
    });
    items = items.slice(0, MAX_ITEMS);
    persist();
  };

  const setStatus = (id: string, status: WhatsAppImportStatus): boolean => {
    const item = items.find((entry) => entry.id === id);
    if (!item) return false;
    item.status = status;
    persist();
    return true;
  };

  const health = (configured: boolean) => {
    const last = items.find((item) => item.status !== 'failed');
    return {
      configured,
      pending: items.filter((i) => i.status === 'pending').length,
      failed: items.filter((i) => i.status === 'failed').length,
      imported: items.filter((i) => i.status === 'imported').length,
      lastReceivedAt: last?.receivedAt || null,
    };
  };

  /** Union-merge restored backup items by id; existing entries win. */
  const importMerge = (raw: unknown): number => {
    if (!Array.isArray(raw)) return 0;
    const known = new Set(items.map((i) => i.id));
    const knownMessages = new Set(items.map((i) => i.messageId).filter(Boolean));
    let added = 0;
    for (const entry of raw) {
      const item = sanitizeWhatsAppImportItem(entry);
      if (!item || known.has(item.id) || (item.messageId && knownMessages.has(item.messageId))) continue;
      known.add(item.id);
      if (item.messageId) knownMessages.add(item.messageId);
      items.push(item);
      added += 1;
    }
    if (added > 0) {
      items.sort((a, b) => Date.parse(b.receivedAt) - Date.parse(a.receivedAt));
      items = items.slice(0, MAX_ITEMS);
      persist();
    }
    return items.length;
  };

  return {
    addMessages,
    importMerge,
    recordFailure,
    setStatus,
    health,
    refreshFromDurable,
    list: () => [...items],
    flushPersistence: async () => {
      await pendingPersistence;
      if (durablePersistenceError || (!durableAdapter && localPersistenceError)) {
        // A webhook retry can carry a message already present in memory. Retry
        // the full snapshot before acknowledging that duplicate delivery.
        durablePersistenceError = null;
        localPersistenceError = null;
        persist();
        await pendingPersistence;
      }
      if (durablePersistenceError) {
        throw durablePersistenceError;
      }
      if (!durableAdapter && localPersistenceError) {
        throw localPersistenceError;
      }
    },
  };
}

export type WhatsAppImportStore = ReturnType<typeof createWhatsAppImportStore>;
