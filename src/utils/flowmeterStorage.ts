/**
 * تخزين قالب الفلوميتر الشهري (قراءات + صور base64).
 *
 * المشكلة الأصلية: كانت الحالة كلها (كل الشهور + صورة لكل منطقة/شهر،
 * حتى ~480 ألف حرف للصورة الواحدة بعد الضغط) تُحفظ في مفتاح localStorage
 * واحد، ونسخة ما قبل الترقية تكرر كل مفاتيح balaghat_* بما فيها هذا
 * المفتاح، فتمتلئ حصة localStorage (~5-10MB) ويظهر «مساحة التخزين
 * المحلية ممتلئة»، وأي حفظ فاشل/مفتاح تبويب متغير يجعل القراءات تظهر صفراً.
 *
 * الحل: IndexedDB هو المخزن الأساسي (حصة أكبر بكثير)، وlocalStorage
 * يحتفظ بعلامة صغيرة فقط. الترحيل قراءة-تحقق-حذف: لا يُمس الأصل في
 * localStorage إلا بعد كتابة IndexedDB وإعادة قراءتها ومطابقتها حرفياً،
 * وإن فشل أي خطوة يبقى الأصل كما هو وتُعرض البيانات منه.
 * الاسترجاع: تُدمج أيضاً المفاتيح اليتيمة (معرّف تبويب قديم) ونسخة ما
 * قبل الترقية مرة واحدة، حتى لا تظهر القراءات صفراً رغم وجودها.
 */
import {
  loadIdbValue,
  saveIdbValue,
  PRE_UPGRADE_BACKUP_KEY,
  IDB_PRE_UPGRADE_BACKUP_KEY,
} from './appStorage';
import {
  normalizeFlowmeterRegions,
  type FlowmeterDayEntry,
  type FlowmeterMonthData,
  type FlowmeterRegion,
} from './flowmeterMonthlyTemplate';

export interface FlowmeterStoredState {
  data: Record<string, FlowmeterMonthData>;
  photos: Record<string, Record<string, string>>;
  /** أماكن/مناطق مخصصة أضافها/حذفها المستخدم؛ غائبة = المناطق المدمجة الـ37. */
  regions?: FlowmeterRegion[];
  /** وقت آخر تعديل لقائمة الأماكن؛ الأحدث يفوز عند الدمج حتى لا ترجع أماكن محذوفة. */
  regionsUpdatedAt?: number;
}

export type FlowmeterLsLike = Pick<
  Storage,
  'getItem' | 'setItem' | 'removeItem' | 'length' | 'key'
>;

export interface FlowmeterAsyncKv {
  get(key: string): Promise<unknown>;
  put(key: string, value: unknown): Promise<boolean>;
}

export interface FlowmeterStorageDeps {
  ls?: FlowmeterLsLike | null;
  kv?: FlowmeterAsyncKv;
}

const LEGACY_KEY_PREFIX = 'balaghat_flowmeter_monthly_';
const LEGACY_KEY_SUFFIX = '_v1';
const MARKER_FIELD = '__flowmeterIdbMarker';

export function flowmeterLegacyKey(tabId: string): string {
  return `${LEGACY_KEY_PREFIX}${tabId}${LEGACY_KEY_SUFFIX}`;
}
export function flowmeterIdbKey(tabId: string): string {
  return `balaghat_idb_flowmeter_monthly_${tabId}_v1`;
}
function recoveryDoneKey(tabId: string): string {
  return `balaghat_idb_flowmeter_monthly_${tabId}_recovery_done_v1`;
}

function resolveLs(deps?: FlowmeterStorageDeps): FlowmeterLsLike | null {
  if (deps && 'ls' in deps) return deps.ls ?? null;
  try {
    return typeof window !== 'undefined' ? window.localStorage : null;
  } catch {
    return null;
  }
}

function resolveKv(deps?: FlowmeterStorageDeps): FlowmeterAsyncKv {
  if (deps?.kv) return deps.kv;
  return {
    get: (key) => loadIdbValue<unknown>(key),
    put: (key, value) => saveIdbValue(key, value),
  };
}

export function emptyFlowmeterState(): FlowmeterStoredState {
  return { data: {}, photos: {} };
}

function isRecord(v: unknown): v is Record<string, unknown> {
  return Boolean(v) && typeof v === 'object' && !Array.isArray(v);
}

/** يحوّل أي قيمة مخزنة إلى حالة صالحة، أو null إن كانت علامة/تالفة. */
export function normalizeFlowmeterState(raw: unknown): FlowmeterStoredState | null {
  if (!isRecord(raw) || raw[MARKER_FIELD]) return null;
  const data: FlowmeterStoredState['data'] = {};
  if (isRecord(raw.data)) {
    for (const [month, monthData] of Object.entries(raw.data)) {
      if (!isRecord(monthData)) continue;
      const regions: FlowmeterMonthData = {};
      for (const [region, days] of Object.entries(monthData)) {
        if (!isRecord(days)) continue;
        const cleanDays: Record<string, FlowmeterDayEntry> = {};
        for (const [date, entry] of Object.entries(days)) {
          if (!isRecord(entry)) continue;
          const num = (v: unknown) =>
            typeof v === 'number' && Number.isFinite(v) ? v : null;
          cleanDays[date] = {
            before: num(entry.before),
            after: num(entry.after),
            ...(typeof entry.updatedAt === 'number' ? { updatedAt: entry.updatedAt } : {}),
          };
        }
        if (Object.keys(cleanDays).length > 0) regions[region] = cleanDays;
      }
      if (Object.keys(regions).length > 0) data[month] = regions;
    }
  }
  const photos: FlowmeterStoredState['photos'] = {};
  if (isRecord(raw.photos)) {
    for (const [month, monthPhotos] of Object.entries(raw.photos)) {
      if (!isRecord(monthPhotos)) continue;
      const clean: Record<string, string> = {};
      for (const [region, photo] of Object.entries(monthPhotos)) {
        if (typeof photo === 'string' && photo) clean[region] = photo;
      }
      if (Object.keys(clean).length > 0) photos[month] = clean;
    }
  }
  const regions = normalizeFlowmeterRegions(raw.regions);
  return {
    data,
    photos,
    ...(regions
      ? {
          regions,
          ...(typeof raw.regionsUpdatedAt === 'number' && Number.isFinite(raw.regionsUpdatedAt)
            ? { regionsUpdatedAt: raw.regionsUpdatedAt }
            : {}),
        }
      : {}),
  };
}

export function parseFlowmeterStoredRaw(raw: string | null): FlowmeterStoredState | null {
  if (!raw) return null;
  try {
    return normalizeFlowmeterState(JSON.parse(raw));
  } catch {
    return null;
  }
}

export function countFlowmeterReadings(state: FlowmeterStoredState): number {
  let n = 0;
  for (const month of Object.values(state.data))
    for (const days of Object.values(month)) n += Object.keys(days).length;
  return n;
}

export function countFlowmeterPhotos(state: FlowmeterStoredState): number {
  let n = 0;
  for (const month of Object.values(state.photos)) n += Object.keys(month).length;
  return n;
}

export function isEmptyFlowmeterState(state: FlowmeterStoredState): boolean {
  // تخصيص الأماكن وحده (إضافة/حذف مكان بلا قراءات بعد) حالة حقيقية يجب حفظها
  if (state.regionsUpdatedAt !== undefined) return false;
  return countFlowmeterReadings(state) === 0 && countFlowmeterPhotos(state) === 0;
}

function pickEntry(
  primary: FlowmeterDayEntry,
  secondary: FlowmeterDayEntry
): FlowmeterDayEntry {
  const pAt = primary.updatedAt ?? 0;
  const sAt = secondary.updatedAt ?? 0;
  if (sAt > pAt) return secondary;
  if (pAt > sAt) return primary;
  // تعادل: القيمة غير الفارغة تفوز، وإلا الأساسي
  return {
    before: primary.before ?? secondary.before,
    after: primary.after ?? secondary.after,
    ...(primary.updatedAt ?? secondary.updatedAt
      ? { updatedAt: primary.updatedAt ?? secondary.updatedAt }
      : {}),
  };
}

/** دمج اتحادي بلا حذف: الأساسي يفوز عند التعادل، والأحدث updatedAt يفوز عند التعارض. */
export function mergeFlowmeterStates(
  primary: FlowmeterStoredState,
  secondary: FlowmeterStoredState
): FlowmeterStoredState {
  const data: FlowmeterStoredState['data'] = {};
  const months = new Set([...Object.keys(secondary.data), ...Object.keys(primary.data)]);
  for (const month of months) {
    const regions: FlowmeterMonthData = {};
    const regionNames = new Set([
      ...Object.keys(secondary.data[month] || {}),
      ...Object.keys(primary.data[month] || {}),
    ]);
    for (const region of regionNames) {
      const days: Record<string, FlowmeterDayEntry> = {};
      const dates = new Set([
        ...Object.keys(secondary.data[month]?.[region] || {}),
        ...Object.keys(primary.data[month]?.[region] || {}),
      ]);
      for (const date of dates) {
        const p = primary.data[month]?.[region]?.[date];
        const s = secondary.data[month]?.[region]?.[date];
        days[date] = p && s ? pickEntry(p, s) : (p ?? s)!;
      }
      regions[region] = days;
    }
    data[month] = regions;
  }
  // قائمة الأماكن: الأحدث تعديلاً تفوز كاملةً (لا اتحاد) حتى لا تُحيي نسخة
  // قديمة أماكن حذفها المستخدم؛ ومن خصّص أماكنه يفوز على من لم يخصّص.
  const pAt = primary.regions ? (primary.regionsUpdatedAt ?? 0) : -1;
  const sAt = secondary.regions ? (secondary.regionsUpdatedAt ?? 0) : -1;
  const regionsWinner = pAt >= sAt ? primary : secondary;
  const photos: FlowmeterStoredState['photos'] = {};
  const photoMonths = new Set([
    ...Object.keys(secondary.photos),
    ...Object.keys(primary.photos),
  ]);
  for (const month of photoMonths) {
    photos[month] = { ...(secondary.photos[month] || {}), ...(primary.photos[month] || {}) };
  }
  return {
    data,
    photos,
    ...(regionsWinner.regions
      ? {
          regions: regionsWinner.regions,
          ...(regionsWinner.regionsUpdatedAt !== undefined
            ? { regionsUpdatedAt: regionsWinner.regionsUpdatedAt }
            : {}),
        }
      : {}),
  };
}

/** JSON قانوني بمفاتيح مرتبة للمطابقة الحرفية بعد إعادة القراءة. */
export function canonicalFlowmeterJson(state: FlowmeterStoredState): string {
  const sort = (v: unknown): unknown => {
    if (Array.isArray(v)) return v.map(sort);
    if (isRecord(v)) {
      const out: Record<string, unknown> = {};
      for (const k of Object.keys(v).sort()) out[k] = sort(v[k]);
      return out;
    }
    return v;
  };
  return JSON.stringify(sort(state));
}

function markerValue(tabId: string, state: FlowmeterStoredState): string {
  return JSON.stringify({
    [MARKER_FIELD]: 1,
    tabId,
    readings: countFlowmeterReadings(state),
    photos: countFlowmeterPhotos(state),
    migratedAt: new Date().toISOString(),
  });
}

/** كتابة IndexedDB ثم إعادة قراءة ومطابقة؛ true فقط عند التحقق الكامل. */
async function putVerified(
  kv: FlowmeterAsyncKv,
  key: string,
  state: FlowmeterStoredState
): Promise<boolean> {
  try {
    if (!(await kv.put(key, state))) return false;
    const back = normalizeFlowmeterState(await kv.get(key));
    return back !== null && canonicalFlowmeterJson(back) === canonicalFlowmeterJson(state);
  } catch {
    return false;
  }
}

/**
 * تنظيف آمن: حذف نسخة ما قبل الترقية من localStorage فقط إن كانت نسخة
 * مكررة حرفياً من قيم ما تزال موجودة (الأصل باقٍ)، أو بعد نقلها إلى
 * IndexedDB والتحقق منها (نسخة قابلة للاسترجاع باقية هناك).
 */
export async function relievePreUpgradeBackup(
  deps?: FlowmeterStorageDeps
): Promise<{ removed: boolean; freedChars: number; via: 'duplicate' | 'idb' | null }> {
  const ls = resolveLs(deps);
  if (!ls) return { removed: false, freedChars: 0, via: null };
  let raw: string | null = null;
  try {
    raw = ls.getItem(PRE_UPGRADE_BACKUP_KEY);
  } catch {
    /* ignore */
  }
  if (!raw) return { removed: false, freedChars: 0, via: null };

  let isPureDuplicate = false;
  try {
    const parsed = JSON.parse(raw) as { data?: Record<string, string> };
    const entries = Object.entries(parsed.data || {});
    isPureDuplicate =
      entries.length > 0 &&
      entries.every(([k, v]) => {
        try {
          return ls.getItem(k) === v;
        } catch {
          return false;
        }
      });
  } catch {
    isPureDuplicate = false;
  }

  if (!isPureDuplicate) {
    // ليست مكررة: انقلها كما هي إلى IndexedDB وتحقق قبل أي حذف
    const kv = resolveKv(deps);
    try {
      if (!(await kv.put(IDB_PRE_UPGRADE_BACKUP_KEY, raw))) {
        return { removed: false, freedChars: 0, via: null };
      }
      if ((await kv.get(IDB_PRE_UPGRADE_BACKUP_KEY)) !== raw) {
        return { removed: false, freedChars: 0, via: null };
      }
    } catch {
      return { removed: false, freedChars: 0, via: null };
    }
  }
  try {
    ls.removeItem(PRE_UPGRADE_BACKUP_KEY);
    return {
      removed: true,
      freedChars: raw.length,
      via: isPureDuplicate ? 'duplicate' : 'idb',
    };
  } catch {
    return { removed: false, freedChars: 0, via: null };
  }
}

function collectRecoveryStates(
  ls: FlowmeterLsLike | null,
  currentKey: string,
  backupRaws: Array<string | null>
): { states: FlowmeterStoredState[]; orphanKeys: string[]; sources: string[] } {
  const states: FlowmeterStoredState[] = [];
  const orphanKeys: string[] = [];
  const sources: string[] = [];
  if (ls) {
    try {
      for (let i = 0; i < ls.length; i += 1) {
        const key = ls.key(i) || '';
        if (
          key === currentKey ||
          !key.startsWith(LEGACY_KEY_PREFIX) ||
          !key.endsWith(LEGACY_KEY_SUFFIX)
        ) {
          continue;
        }
        const parsed = parseFlowmeterStoredRaw(ls.getItem(key));
        if (parsed && !isEmptyFlowmeterState(parsed)) {
          states.push(parsed);
          orphanKeys.push(key);
          sources.push(`orphan:${key}`);
        }
      }
    } catch {
      /* ignore unreadable storage */
    }
  }
  for (const raw of backupRaws) {
    if (!raw) continue;
    try {
      const parsed = JSON.parse(raw) as { data?: Record<string, string> };
      for (const [key, value] of Object.entries(parsed.data || {})) {
        if (!key.startsWith(LEGACY_KEY_PREFIX) || !key.endsWith(LEGACY_KEY_SUFFIX)) continue;
        const state = parseFlowmeterStoredRaw(value);
        if (state && !isEmptyFlowmeterState(state)) {
          states.push(state);
          sources.push(`pre-upgrade-backup:${key}`);
        }
      }
    } catch {
      /* ignore malformed backup */
    }
  }
  return { states, orphanKeys, sources };
}

export interface FlowmeterLoadResult {
  state: FlowmeterStoredState;
  /** نُقلت البيانات إلى IndexedDB وتُحقق منها وحُررت مساحة localStorage */
  migrated: boolean;
  freedChars: number;
  recoveredFrom: string[];
}

/**
 * تحميل مع استرجاع وترحيل آمن. لا يحذف أي بيانات: مفاتيح localStorage
 * القديمة تُستبدل بعلامة صغيرة فقط بعد تحقق نسخة IndexedDB.
 */
export async function loadFlowmeterStored(
  tabId: string,
  deps?: FlowmeterStorageDeps
): Promise<FlowmeterLoadResult> {
  const ls = resolveLs(deps);
  const kv = resolveKv(deps);
  const legacyKey = flowmeterLegacyKey(tabId);
  const idbKey = flowmeterIdbKey(tabId);

  let lsRaw: string | null = null;
  try {
    lsRaw = ls?.getItem(legacyKey) ?? null;
  } catch {
    lsRaw = null;
  }
  const lsState = parseFlowmeterStoredRaw(lsRaw);

  let idbState: FlowmeterStoredState | null = null;
  let recoveryDone = false;
  try {
    idbState = normalizeFlowmeterState(await kv.get(idbKey));
    recoveryDone = (await kv.get(recoveryDoneKey(tabId))) === true;
  } catch {
    idbState = null;
  }

  let state = mergeFlowmeterStates(
    idbState ?? emptyFlowmeterState(),
    lsState ?? emptyFlowmeterState()
  );

  // استرجاع مرة واحدة (أو كلما كان الأساسي فارغاً): مفاتيح يتيمة + نسخة ما قبل الترقية
  const recoveredFrom: string[] = [];
  let orphanKeys: string[] = [];
  if (!recoveryDone || isEmptyFlowmeterState(state)) {
    let lsBackupRaw: string | null = null;
    try {
      lsBackupRaw = ls?.getItem(PRE_UPGRADE_BACKUP_KEY) ?? null;
    } catch {
      lsBackupRaw = null;
    }
    let idbBackupRaw: string | null = null;
    try {
      const v = await kv.get(IDB_PRE_UPGRADE_BACKUP_KEY);
      idbBackupRaw = typeof v === 'string' ? v : null;
    } catch {
      idbBackupRaw = null;
    }
    const recovery = collectRecoveryStates(ls, legacyKey, [lsBackupRaw, idbBackupRaw]);
    orphanKeys = recovery.orphanKeys;
    for (const extra of recovery.states) {
      const before = countFlowmeterReadings(state) + countFlowmeterPhotos(state);
      state = mergeFlowmeterStates(state, extra);
      const after = countFlowmeterReadings(state) + countFlowmeterPhotos(state);
      if (after > before) recoveredFrom.push(...recovery.sources);
    }
  }

  if (isEmptyFlowmeterState(state)) {
    return { state, migrated: false, freedChars: 0, recoveredFrom };
  }

  // ترحيل قراءة-تحقق-حذف
  const verified = await putVerified(kv, idbKey, state);
  if (!verified) {
    // فشل الترحيل: الأصل في localStorage يبقى كما هو، والبيانات معروضة
    return { state, migrated: false, freedChars: 0, recoveredFrom };
  }
  try {
    await kv.put(recoveryDoneKey(tabId), true);
  } catch {
    /* علامة الاسترجاع تحسين فقط */
  }

  let freedChars = 0;
  if (ls) {
    for (const key of [legacyKey, ...orphanKeys]) {
      try {
        const old = ls.getItem(key);
        if (old && !parseFlowmeterStoredRaw(old) && old.includes(MARKER_FIELD)) continue;
        ls.setItem(key, markerValue(tabId, state));
        if (old) freedChars += Math.max(0, old.length - markerValue(tabId, state).length);
      } catch {
        try {
          const old = ls.getItem(key);
          ls.removeItem(key);
          if (old) freedChars += old.length;
        } catch {
          /* النسخة المتحقق منها في IndexedDB؛ بقاء القديم لا يفقد بيانات */
        }
      }
    }
  }
  const relief = await relievePreUpgradeBackup(deps);
  freedChars += relief.freedChars;
  return { state, migrated: true, freedChars, recoveredFrom };
}

export interface FlowmeterSaveResult {
  ok: boolean;
  via: 'idb' | 'localStorage' | null;
  /** رُفض الحفظ لأنه كان سيكتب حالة فارغة فوق بيانات موجودة */
  refusedEmptyOverwrite?: boolean;
}

/**
 * حفظ في IndexedDB أولاً مع تحقق، ثم علامة صغيرة في localStorage.
 * إن تعذر IndexedDB يُحفظ في localStorage، وعند امتلاء الحصة تُحرر
 * النسخة الاحتياطية المكررة/المنقولة بأمان ثم يُعاد المحاولة مرة.
 * لا تُكتب حالة فارغة فوق بيانات موجودة إلا بطلب صريح allowEmpty.
 */
export async function saveFlowmeterStored(
  tabId: string,
  state: FlowmeterStoredState,
  deps?: FlowmeterStorageDeps & { allowEmpty?: boolean }
): Promise<FlowmeterSaveResult> {
  const ls = resolveLs(deps);
  const kv = resolveKv(deps);
  const legacyKey = flowmeterLegacyKey(tabId);
  const idbKey = flowmeterIdbKey(tabId);
  const normalized = normalizeFlowmeterState(state) ?? emptyFlowmeterState();

  if (isEmptyFlowmeterState(normalized) && !deps?.allowEmpty) {
    let existing: FlowmeterStoredState | null = null;
    try {
      existing = normalizeFlowmeterState(await kv.get(idbKey));
    } catch {
      existing = null;
    }
    if (!existing || isEmptyFlowmeterState(existing)) {
      try {
        existing = parseFlowmeterStoredRaw(ls?.getItem(legacyKey) ?? null);
      } catch {
        existing = null;
      }
    }
    if (existing && !isEmptyFlowmeterState(existing)) {
      return { ok: false, via: null, refusedEmptyOverwrite: true };
    }
  }

  if (await putVerified(kv, idbKey, normalized)) {
    // علامة صغيرة بدل النسخة الضخمة؛ وإن فشلت الكتابة احذف القديم حتى
    // لا تُدمج نسخة بالية لاحقاً وتُحيي قراءات حذفها المستخدم
    if (ls) {
      try {
        ls.setItem(legacyKey, markerValue(tabId, normalized));
      } catch {
        try {
          ls.removeItem(legacyKey);
        } catch {
          /* ignore */
        }
      }
    }
    return { ok: true, via: 'idb' };
  }

  if (!ls) return { ok: false, via: null };
  const raw = JSON.stringify(normalized);
  try {
    ls.setItem(legacyKey, raw);
    return { ok: true, via: 'localStorage' };
  } catch {
    // حصة ممتلئة: حرر النسخة الاحتياطية بأمان (مكررة أو منقولة متحقق منها) وأعد المحاولة
    const relief = await relievePreUpgradeBackup(deps);
    if (relief.removed) {
      try {
        ls.setItem(legacyKey, raw);
        return { ok: true, via: 'localStorage' };
      } catch {
        /* ما تزال ممتلئة */
      }
    }
    return { ok: false, via: null };
  }
}
