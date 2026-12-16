/**
 * Owner-device guard for the pinned welcome post (v2.0.36).
 *
 * Problem: without a permanent database (DATABASE_URL) every republish wipes
 * the server data dir, so the pinned post the owner edited comes back as the
 * factory default. Fix: keep a copy of the owner's edit on the owner's own
 * device (IndexedDB, mirrored to localStorage) and, when the dashboard sees
 * the server post is back to the untouched default, re-push the saved edit
 * through the owner-only restore endpoint.
 *
 * Hard rules (enforced here AND on the server):
 * - Never overwrite a non-default server post (a newer edit wins).
 * - Never resurrect a post the owner deleted: if the server has no welcome
 *   post at all, that means the owner deletion tombstone is in effect
 *   (storage loss alone recreates the default, it does not remove it).
 * - A deletion made on this device is remembered locally too.
 */

export const WELCOME_PINNED_POST_ID = 'post_system_welcome_pinned_v1';

/** Must match WELCOME_PINNED_POST_TEXT in server/socialStore.ts. */
export const WELCOME_PINNED_POST_DEFAULT_TEXT =
  'أهلاً بكم من إدارة نظام المتابعة! صُمّم البرنامج بواجهة احترافية مستوحاة من أسلوب Excel لتسهيل استعراض وإدخال البيانات بسرعة عالية، مع ضمان سرعة التقارير اليومية ودقة متابعة البلاغات والأعمال الميدانية أولاً بأول.';

export interface PinnedPostSnapshot {
  version: 1;
  postId: string;
  title: string;
  text: string;
  imageDataUrl?: string;
  authorName: string;
  isPinned: boolean;
  editedAt: string;
  /** Owner deleted the pinned post on this device: never auto-restore. */
  deleted?: boolean;
}

export interface PinnedPostLike {
  id: string;
  title?: string;
  text?: string;
  imageDataUrl?: string;
  authorName?: string;
  isPinned?: boolean;
  video?: unknown;
  updatedAt?: string;
  createdAt?: string;
}

const STORAGE_KEY = 'wfm_pinned_post_guard_v1';
const IDB_NAME = 'wfm-owner-guard';
const IDB_STORE = 'kv';

export function isDefaultWelcomePost(post: PinnedPostLike | null | undefined): boolean {
  if (!post || post.id !== WELCOME_PINNED_POST_ID) return false;
  return (
    !(post.title || '').trim() &&
    (post.text || '').trim() === WELCOME_PINNED_POST_DEFAULT_TEXT &&
    !post.imageDataUrl &&
    !post.video &&
    (post.authorName || '').trim() === 'إدارة نظام المتابعة'
  );
}

export function snapshotFromPost(
  post: PinnedPostLike,
  editedAt = new Date().toISOString()
): PinnedPostSnapshot {
  return {
    version: 1,
    postId: WELCOME_PINNED_POST_ID,
    title: (post.title || '').slice(0, 120),
    text: (post.text || '').slice(0, 1500),
    ...(post.imageDataUrl ? { imageDataUrl: post.imageDataUrl } : {}),
    authorName: (post.authorName || 'إدارة نظام المتابعة').slice(0, 100),
    isPinned: post.isPinned !== false,
    editedAt,
  };
}

export function snapshotMatchesPost(
  snapshot: PinnedPostSnapshot,
  post: PinnedPostLike
): boolean {
  return (
    snapshot.title.trim() === (post.title || '').trim() &&
    snapshot.text.trim() === (post.text || '').trim() &&
    (snapshot.imageDataUrl || '') === (post.imageDataUrl || '') &&
    snapshot.authorName.trim() === (post.authorName || '').trim()
  );
}

export type PinnedGuardDecision =
  /** Server is back to factory default and we hold an edit: re-push it. */
  | 'push'
  /** Server post is edited: refresh the device copy from the server. */
  | 'save-current'
  /** Nothing to do (no saved edit, already in sync, or owner deleted it). */
  | 'none';

export function decidePinnedGuardAction(
  saved: PinnedPostSnapshot | null,
  serverPost: PinnedPostLike | null | undefined
): PinnedGuardDecision {
  // Absent on the server = owner deletion tombstone (storage loss alone
  // recreates the default). Never resurrect.
  if (!serverPost) return 'none';
  if (isDefaultWelcomePost(serverPost)) {
    if (!saved || saved.deleted) return 'none';
    const savedIsDefault = isDefaultWelcomePost({
      id: WELCOME_PINNED_POST_ID,
      title: saved.title,
      text: saved.text,
      imageDataUrl: saved.imageDataUrl,
      authorName: saved.authorName,
    });
    return savedIsDefault ? 'none' : 'push';
  }
  // Server holds a real edit. Keep the device copy in sync with it; never
  // overwrite it from a possibly-stale device snapshot.
  if (!saved || saved.deleted || !snapshotMatchesPost(saved, serverPost)) {
    return 'save-current';
  }
  return 'none';
}

function sanitizeSnapshot(raw: unknown): PinnedPostSnapshot | null {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
  const r = raw as Record<string, unknown>;
  if (r.postId !== WELCOME_PINNED_POST_ID) return null;
  const imageDataUrl =
    typeof r.imageDataUrl === 'string' &&
    /^data:image\/(png|jpeg|jpg|webp);base64,[A-Za-z0-9+/=]+$/i.test(r.imageDataUrl) &&
    r.imageDataUrl.length <= 260_000
      ? r.imageDataUrl
      : undefined;
  return {
    version: 1,
    postId: WELCOME_PINNED_POST_ID,
    title: typeof r.title === 'string' ? r.title.slice(0, 120) : '',
    text: typeof r.text === 'string' ? r.text.slice(0, 1500) : '',
    ...(imageDataUrl ? { imageDataUrl } : {}),
    authorName:
      typeof r.authorName === 'string' && r.authorName.trim()
        ? r.authorName.slice(0, 100)
        : 'إدارة نظام المتابعة',
    isPinned: r.isPinned !== false,
    editedAt:
      typeof r.editedAt === 'string' && !Number.isNaN(Date.parse(r.editedAt))
        ? r.editedAt
        : new Date().toISOString(),
    ...(r.deleted === true ? { deleted: true } : {}),
  };
}

// --- Storage: IndexedDB primary (room for the image), localStorage mirror ---
function idbAvailable(): boolean {
  try {
    return typeof indexedDB !== 'undefined' && indexedDB !== null;
  } catch {
    return false;
  }
}

function idbRequest<T>(mode: IDBTransactionMode, run: (store: IDBObjectStore) => IDBRequest<T>): Promise<T | null> {
  return new Promise((resolve) => {
    try {
      const open = indexedDB.open(IDB_NAME, 1);
      open.onupgradeneeded = () => {
        if (!open.result.objectStoreNames.contains(IDB_STORE)) {
          open.result.createObjectStore(IDB_STORE);
        }
      };
      open.onerror = () => resolve(null);
      open.onsuccess = () => {
        try {
          const tx = open.result.transaction(IDB_STORE, mode);
          const req = run(tx.objectStore(IDB_STORE));
          req.onsuccess = () => resolve(req.result ?? null);
          req.onerror = () => resolve(null);
          tx.oncomplete = () => open.result.close();
        } catch {
          resolve(null);
        }
      };
    } catch {
      resolve(null);
    }
  });
}

function readLocalMirror(): PinnedPostSnapshot | null {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    return raw ? sanitizeSnapshot(JSON.parse(raw)) : null;
  } catch {
    return null;
  }
}

export async function loadPinnedPostSnapshot(): Promise<PinnedPostSnapshot | null> {
  if (idbAvailable()) {
    const fromIdb = sanitizeSnapshot(
      await idbRequest('readonly', (store) => store.get(STORAGE_KEY))
    );
    if (fromIdb) return fromIdb;
  }
  return readLocalMirror();
}

export async function savePinnedPostSnapshot(
  snapshot: PinnedPostSnapshot
): Promise<void> {
  const clean = sanitizeSnapshot(snapshot);
  if (!clean) return;
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(clean));
  } catch {
    // Image may exceed the localStorage quota; IndexedDB below still holds it.
    try {
      const { imageDataUrl: _omit, ...withoutImage } = clean;
      localStorage.setItem(STORAGE_KEY, JSON.stringify(withoutImage));
    } catch {
      // ignore: IndexedDB is the primary copy
    }
  }
  if (idbAvailable()) {
    await idbRequest('readwrite', (store) => store.put(clean, STORAGE_KEY));
  }
}

/** Remember an owner edit of the pinned post made on this device. */
export async function rememberPinnedPostEdit(post: PinnedPostLike): Promise<void> {
  if (post.id !== WELCOME_PINNED_POST_ID) return;
  if (isDefaultWelcomePost(post)) return;
  await savePinnedPostSnapshot(snapshotFromPost(post));
}

/** Remember that the owner deleted the pinned post on this device. */
export async function rememberPinnedPostDeletion(): Promise<void> {
  await savePinnedPostSnapshot({
    version: 1,
    postId: WELCOME_PINNED_POST_ID,
    title: '',
    text: '',
    authorName: 'إدارة نظام المتابعة',
    isPinned: true,
    editedAt: new Date().toISOString(),
    deleted: true,
  });
}
