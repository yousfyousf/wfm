/**
 * قالب «بيانات العملاء والعدادات» (طلب يوسف 2026-12-18).
 *
 * يرفع يوسف ملف Customer Information Details (Excel) كل فترة؛ البرنامج
 * يكتشف صف العناوين تلقائيًا (بعد صفوف تعريفية)، يرتب البيانات، يعرض
 * مؤشرات Active (مياه/عدادات/صرف) وتنبيهات، ويقارن كل رفع جديد
 * بالنسخة السابقة مقارنة ذكية — دون مسح الصور الثلاث (العداد/الطبلون/
 * موقع العداد على البيت) أو التعديلات اليدوية. البيانات محلية في
 * IndexedDB (لا مزامنة كاملة إلى Neon).
 */

import { normalizeSaudiCoords } from './saudiCoords';

export const CUSTOMER_INFO_TEMPLATE_ID = 'builtin_customer_info_meters';
export const CUSTOMER_INFO_TEMPLATE_NAME = 'بيانات العملاء والعدادات';

export function isCustomerInfoTemplate(tpl: { id?: string; kind?: string }): boolean {
  return tpl.kind === 'customer_info' || tpl.id === CUSTOMER_INFO_TEMPLATE_ID;
}

export interface CustomerPhotos {
  meter?: string;
  panel?: string;
  location?: string;
}

export interface CustomerRecord {
  /** ACCOUNT ID when present, else a stable fallback key. */
  key: string;
  accountId: string;
  customerName: string;
  street: string;
  branch: string;
  district: string;
  customerClass: string;
  premiseType: string;
  meterId: string;
  meterStatus: string;
  lastMeterRead: string;
  lastMeterReadDate: string;
  dailyAverage: number | null;
  noOfWaterSa: number | null;
  waterSaStatus: string;
  waterSaClass: string;
  noOfSewerSa: number | null;
  sewerSaStatus: string;
  sewerSaClass: string;
  smartMeter: string;
  currentBalance: number | null;
  dueAmount: number | null;
  lastMeterChangeDate: string;
  activeHighBillComplaint: string;
  paymentArrangement: string;
  /** Every imported column, preserved for export/search. */
  raw: Record<string, string>;
  photos: CustomerPhotos;
  /** Meter coordinates from XYZ / coordinate import / manual edit. */
  coords?: { lat: number; lng: number; source: 'file' | 'import' | 'manual'; updatedAt?: string; /** lat/lng arrived swapped (outside Saudi) and were corrected. */ corrected?: boolean } | null;
  /** Identity fields Youssef completes gradually; manual values are
   *  protected from import overwrite like photos/manual coords. */
  nationalId?: string;
  mobile?: string;
  birthDate?: string;
  /** Replaced meters for this account (oldest first, shown as
   *  «العداد المستبدل 1», 2, 3, … with no cap — a new column appears
   *  for every further replacement, Youssef 2026-12-18): when an
   *  import changes the meter
   *  number for the same account, the old number lands in the first
   *  empty replaced column with the replacement (Execution) date,
   *  preserved across imports. */
  replacedMeters?: Array<{ meterId: string; replacedAt: string }>;
  /** Previous owners of this meter (meter moved to another customer
   *  in a newer file): the meter stays on the newest customer and
   *  the previous one is kept here as history, never lost. */
  meterHistory?: Array<{ meterId: string; accountId: string; customerName: string; until: string }>;
  identityManual?: boolean;
  streetManual?: boolean;
  /** District edited by hand / approved from map naming; imports never overwrite. */
  districtManual?: boolean;
  /** Added/edited by hand in the app; imports never silently drop these. */
  manual?: boolean;
  updatedAt?: string;
}

export interface CustomerInfoState {
  records: CustomerRecord[];
  headers: string[];
  importedAt: string | null;
  sourceName: string | null;
  executionDate: string | null;
  /** Saved copy of every approved upload, for re-comparison/history. */
  snapshots?: CustomerSnapshot[];
  /** Free notes per customer key; imports never touch them. */
  notes?: Record<string, string>;
  lastSummary?: string | null;
  readings?: Record<string, Array<{ date: string; value: number }>>;
  auditLog?: Array<{ at: string; who: string; what: string }>;
  undoState?: CustomerInfoState | null;
  trash?: Array<{ record: CustomerRecord; deletedAt: string }>;
}

export const emptyCustomerInfoState = (): CustomerInfoState => ({
  records: [],
  headers: [],
  importedAt: null,
  sourceName: null,
  executionDate: null,
});

const norm = (v: unknown): string =>
  v === null || v === undefined ? '' : String(v).trim();

const num = (v: unknown): number | null => {
  const s = norm(v).replace(/,/g, '');
  if (!s) return null;
  const n = Number(s);
  return Number.isFinite(n) ? n : null;
};

/** Find the header row: contains ACCOUNT ID and METER ID (skips report preamble). */
export function findCustomerHeaderRow(rows: unknown[][]): number {
  for (let i = 0; i < Math.min(rows.length, 40); i++) {
    const cells = Array.from(rows[i] || [], (c) => norm(c).toUpperCase());
    if (cells.includes('ACCOUNT ID') && cells.includes('METER ID')) return i;
  }
  return -1;
}

export function parseCustomerRows(rows: unknown[][]): {
  records: CustomerRecord[];
  headers: string[];
  executionDate: string | null;
  declaredTotal: number | null;
} {
  const headerIdx = findCustomerHeaderRow(rows);
  if (headerIdx < 0) throw new Error('لم أجد صف العناوين (ACCOUNT ID / METER ID) في الملف.');
  const headers = Array.from(rows[headerIdx] || [], (c) => norm(c));
  // Column index map built once (was a findIndex+toUpperCase scan per
  // field per row: ~25 fields x 6,440 rows x 57 headers).
  const colMap = new Map<string, number>();
  headers.forEach((h, i) => {
    const key = h.toUpperCase();
    if (key && !colMap.has(key)) colMap.set(key, i);
  });
  const get = (row: unknown[], name: string) => {
    const i = colMap.get(name);
    return i !== undefined ? norm(row[i]) : '';
  };

  let executionDate: string | null = null;
  let declaredTotal: number | null = null;
  for (let i = 0; i < headerIdx; i++) {
    for (const cell of rows[i] || []) {
      const s = norm(cell);
      const m = s.match(/Execution Date:\s*([0-9/.-]+)/i);
      if (m) executionDate = m[1];
      const t = s.match(/Total Records\s*:\s*([\d,]+)/i);
      if (t) declaredTotal = Number(t[1].replace(/,/g, ''));
    }
  }

  const records: CustomerRecord[] = [];
  const seenKeys = new Map<string, number>();
  for (let r = headerIdx + 1; r < rows.length; r++) {
    const row = rows[r] || [];
    if (!row.some((c) => norm(c))) continue;
    const accountId = get(row, 'ACCOUNT ID');
    const meterId = get(row, 'METER ID');
    const customerName = get(row, 'CUSTOMER NAME');
    if (!/^\d+$/.test(accountId) && !meterId) continue; // skips footer/merged note rows
    let key = normalizeAccountId(accountId) || `meter:${meterId}` || `name:${customerName}`;
    const dup = (seenKeys.get(key) || 0) + 1;
    seenKeys.set(key, dup);
    if (dup > 1) key = `${key}#${dup}`;
    const raw: Record<string, string> = {};
    headers.forEach((h, i) => {
      if (h) raw[h] = norm(row[i]);
    });
    records.push({
      key,
      accountId,
      customerName,
      street: get(row, 'STREET NAME'),
      branch: get(row, 'BRANCH NAME'),
      district: get(row, 'DISTRICT NAME'),
      customerClass: get(row, 'CUSTOMER CLASS'),
      premiseType: get(row, 'PREMISE TYPE'),
      meterId,
      meterStatus: get(row, 'METER STATUS'),
      lastMeterRead: get(row, 'LAST METER READ'),
      // In the NWC report LAST METER READ itself is the read timestamp.
      lastMeterReadDate:
        get(row, 'LAST METER READ DATE') || get(row, 'LAST READ DATE') || get(row, 'LAST METER READ'),
      dailyAverage: num(get(row, 'DAILY AVERAGE')),
      noOfWaterSa: num(get(row, 'NO OF WATER SA')),
      waterSaStatus: get(row, 'WATER SA STATUS'),
      waterSaClass: get(row, 'WATER SA CLASS'),
      noOfSewerSa: num(get(row, 'NO OF SEWER SA')),
      sewerSaStatus: get(row, 'SEWER SA STATUS'),
      sewerSaClass: get(row, 'SEWER SA CLASS'),
      smartMeter: get(row, 'SMART METER'),
      currentBalance: num(get(row, 'CURRENT BALANCE')),
      dueAmount: num(get(row, 'DUE AMOUNT')),
      lastMeterChangeDate: get(row, 'LAST METER CHANGE DATE'),
      activeHighBillComplaint: get(row, 'ACTIVE HIGH BILL COMPLAINT'),
      paymentArrangement: get(row, 'WATER PAYMENT ARRANGMENT') || get(row, 'WATER PAYMENT ARRANGEMENT'),
      raw,
      photos: {},
      coords: parseXyz(get(row, 'XYZ')),
    });
  }
  return { records, headers: headers.filter(Boolean), executionDate, declaredTotal };
}

/**
 * Account number is the customer's unique identity (Youssef
 * 2026-12-18: «رقم الحساب مش يتشابه»): it must never repeat.
 * Normalization ignores surrounding spaces, a trailing ".0" from
 * Excel numbers and leading zeros, so 00123 and 123 are the SAME
 * account. Blank stays blank (records without an account are a
 * separate review case, not duplicates of each other).
 */
export function normalizeAccountId(v: unknown): string {
  const s = norm(v).replace(/\.0+$/, '').replace(/\s+/g, '');
  if (!s) return '';
  return /^\d+$/.test(s) ? s.replace(/^0+(?=\d)/, '') : s.toUpperCase();
}

export interface DuplicateAccountGroup {
  /** Normalized account number shared by every record in the group. */
  accountId: string;
  records: CustomerRecord[];
}

/** Every account number carried by more than one record. */
export function duplicateAccountGroups(records: CustomerRecord[]): DuplicateAccountGroup[] {
  const byAccount = new Map<string, CustomerRecord[]>();
  for (const r of records) {
    const accountId = normalizeAccountId(r.accountId);
    if (!accountId) continue;
    const list = byAccount.get(accountId);
    if (list) list.push(r);
    else byAccount.set(accountId, [r]);
  }
  return [...byAccount.entries()]
    .filter(([, list]) => list.length > 1)
    .map(([accountId, list]) => ({ accountId, records: list }))
    .sort((a, b) => b.records.length - a.records.length || a.accountId.localeCompare(b.accountId));
}

/**
 * Would saving `candidate` duplicate an existing account number?
 * Returns the conflicting record (a DIFFERENT key with the same
 * normalized account), or null. Used to block manual add/edit.
 */
export function findAccountConflict(
  records: CustomerRecord[],
  candidate: Pick<CustomerRecord, 'key' | 'accountId'>
): CustomerRecord | null {
  const accountId = normalizeAccountId(candidate.accountId);
  if (!accountId) return null;
  return records.find((r) => r.key !== candidate.key && normalizeAccountId(r.accountId) === accountId) ?? null;
}

/**
 * Merge one duplicate-account group into the record Youssef keeps,
 * by HIS choice only — nothing is deleted silently: the removed
 * records are returned so the caller can park them in the trash,
 * and everything valuable they carried (photos, manual coords,
 * identity, street, replaced meters, a different meter number)
 * is folded into the kept record first.
 */
export function mergeDuplicateAccountGroup(
  records: CustomerRecord[],
  accountId: string,
  keepKey: string
): { records: CustomerRecord[]; kept: CustomerRecord; removed: CustomerRecord[] } | null {
  const normAccount = normalizeAccountId(accountId);
  const group = records.filter((r) => normalizeAccountId(r.accountId) === normAccount && normAccount);
  return mergeDuplicateGroup(records, group, keepKey);
}

/** Merge any duplicate group (same account and/or same meter). */
export function mergeDuplicateGroup(
  records: CustomerRecord[],
  group: CustomerRecord[],
  keepKey: string
): { records: CustomerRecord[]; kept: CustomerRecord; removed: CustomerRecord[] } | null {
  const kept0 = group.find((r) => r.key === keepKey);
  if (!kept0 || group.length < 2) return null;
  const removed = group.filter((r) => r.key !== keepKey);
  const kept: CustomerRecord = {
    ...kept0,
    accountId: kept0.accountId,
    photos: { ...kept0.photos },
    raw: { ...kept0.raw },
  };
  const fill = <K extends keyof CustomerRecord>(field: K) => {
    if (kept[field] === '' || kept[field] === null || kept[field] === undefined) {
      const donor = removed.find((r) => r[field] !== '' && r[field] !== null && r[field] !== undefined);
      if (donor) kept[field] = donor[field];
    }
  };
  ([
    'customerName', 'street', 'branch', 'district', 'customerClass', 'premiseType',
    'meterId', 'meterStatus', 'lastMeterRead', 'lastMeterReadDate', 'dailyAverage',
    'noOfWaterSa', 'waterSaStatus', 'waterSaClass', 'noOfSewerSa', 'sewerSaStatus',
    'sewerSaClass', 'smartMeter', 'currentBalance', 'dueAmount', 'lastMeterChangeDate',
    'activeHighBillComplaint', 'paymentArrangement', 'nationalId', 'mobile', 'birthDate',
  ] as Array<keyof CustomerRecord>).forEach(fill);
  for (const r of removed) {
    for (const f of ['meter', 'panel', 'location'] as const) {
      if (!kept.photos[f] && r.photos?.[f]) kept.photos[f] = r.photos[f];
    }
    for (const [k, v] of Object.entries(r.raw ?? {})) if (!kept.raw[k] && v) kept.raw[k] = v;
    // Manual coords/identity/street from a removed twin outrank file data.
    if (r.coords?.source === 'manual' && kept.coords?.source !== 'manual') kept.coords = r.coords;
    if (!kept.coords && r.coords) kept.coords = r.coords;
    if (r.identityManual) kept.identityManual = true;
    if (r.streetManual && r.street) { kept.street = r.street; kept.streetManual = true; }
    if (r.districtManual && r.district) { kept.district = r.district; kept.districtManual = true; }
    if (r.manual) kept.manual = true;
  }
  // Replaced-meter history: union, plus a twin's different current
  // meter is preserved as a replaced meter, never lost.
  const replaced = [...(kept.replacedMeters ?? [])];
  for (const r of removed) {
    for (const x of r.replacedMeters ?? []) {
      if (!replaced.some((y) => y.meterId === x.meterId)) replaced.push(x);
    }
    if (r.meterId && kept.meterId && r.meterId !== kept.meterId
      && !replaced.some((y) => y.meterId === r.meterId)) {
      replaced.push({ meterId: r.meterId, replacedAt: '' });
    }
  }
  kept.replacedMeters = replaced;
  // Meter moved between customers: previous owner kept as history.
  const history = [...(kept.meterHistory ?? [])];
  for (const r of removed) {
    for (const h of r.meterHistory ?? []) {
      if (!history.some((x) => x.meterId === h.meterId && x.accountId === h.accountId)) history.push(h);
    }
    if (r.meterId && kept.meterId === r.meterId
      && normalizeAccountId(r.accountId) !== normalizeAccountId(kept.accountId)
      && !history.some((x) => x.meterId === r.meterId && x.accountId === r.accountId)) {
      history.push({
        meterId: r.meterId,
        accountId: r.accountId,
        customerName: r.customerName,
        until: r.updatedAt || r.lastMeterReadDate || '',
      });
    }
  }
  kept.meterHistory = history;
  const removedKeys = new Set(removed.map((r) => r.key));
  return {
    records: records.filter((r) => !removedKeys.has(r.key)).map((r) => (r.key === keepKey ? kept : r)),
    kept,
    removed,
  };
}


/** Last-update timestamp of a record (manual edit, read, change, coords). */
export function customerRecordUpdatedAt(r: CustomerRecord): number {
  const dates = [r.updatedAt, r.lastMeterReadDate, r.lastMeterChangeDate, r.coords?.updatedAt]
    .map((d) => (d ? parseLooseDate(d) ?? (Number.isNaN(Date.parse(d)) ? null : Date.parse(d)) : null))
    .filter((n): n is number => n !== null);
  return dates.length ? Math.max(...dates) : 0;
}

export interface DuplicateCustomerGroup {
  id: string;
  reason: 'account' | 'meter' | 'both';
  /** Sorted newest-update first; records[0] is the one to keep. */
  records: CustomerRecord[];
}

/**
 * Every record registered more than once — same normalized account
 * number OR same meter number (union-find, so a chain A=B by account
 * and B=C by meter is one group). Youssef 2026-12-18: filter them,
 * see the last update, keep the newest.
 */
export function duplicateCustomerGroups(records: CustomerRecord[]): DuplicateCustomerGroup[] {
  const parent = records.map((_, i) => i);
  const find = (i: number): number => (parent[i] === i ? i : (parent[i] = find(parent[i])));
  const union = (a: number, b: number) => { parent[find(a)] = find(b); };
  const byKey = new Map<string, number>();
  records.forEach((r, i) => {
    const account = normalizeAccountId(r.accountId);
    const meter = r.meterId.trim().replace(/^0+(?=\d)/, '');
    for (const k of [account && `a:${account}`, meter && `m:${meter}`].filter(Boolean) as string[]) {
      const prev = byKey.get(k);
      if (prev === undefined) byKey.set(k, i);
      else union(prev, i);
    }
  });
  const groups = new Map<number, CustomerRecord[]>();
  records.forEach((r, i) => {
    const root = find(i);
    const list = groups.get(root);
    if (list) list.push(r);
    else groups.set(root, [r]);
  });
  return [...groups.values()]
    .filter((list) => list.length > 1)
    .map((list) => {
      const sorted = [...list].sort((a, b) => customerRecordUpdatedAt(b) - customerRecordUpdatedAt(a));
      const accounts = new Set(list.map((r) => normalizeAccountId(r.accountId)).filter(Boolean));
      const meters = new Set(list.map((r) => r.meterId.trim()).filter(Boolean));
      const dupAccount = list.length > accounts.size || [...accounts].some((a) => list.filter((r) => normalizeAccountId(r.accountId) === a).length > 1);
      const dupMeter = [...meters].some((m) => list.filter((r) => r.meterId.trim() === m).length > 1);
      return {
        id: sorted.map((r) => r.key).sort().join('|'),
        reason: (dupAccount && dupMeter ? 'both' : dupMeter ? 'meter' : 'account') as DuplicateCustomerGroup['reason'],
        records: sorted,
      };
    })
    .sort((a, b) => b.records.length - a.records.length);
}

/**
 * تصفية التكرار: keep the newest record of every duplicate group,
 * merge the rest into it (photos/manual data/history preserved,
 * removed returned for the trash — never silently deleted). A meter
 * that moved to another customer stays on the newest customer; the
 * previous owner lands in meterHistory.
 */
export function dedupeCustomersKeepNewest(records: CustomerRecord[]): {
  records: CustomerRecord[];
  removed: CustomerRecord[];
  groups: number;
} {
  let current = records;
  const removed: CustomerRecord[] = [];
  const groups = duplicateCustomerGroups(records);
  for (const g of groups) {
    const live = g.records.filter((r) => current.some((x) => x.key === r.key));
    if (live.length < 2) continue;
    const merged = mergeDuplicateGroup(current, live, live[0].key);
    if (!merged) continue;
    current = merged.records;
    removed.push(...merged.removed);
  }
  return { records: current, removed, groups: groups.length };
}

const isActive = (s: string) => s.trim().toLowerCase() === 'active';
const isOn = (s: string) => s.trim().toUpperCase() === 'ON';

export interface CustomerIndicators {
  total: number;
  waterActive: number;
  waterPending: number;
  waterStopped: number;
  waterCanceled: number;
  waterClosed: number;
  waterBlank: number;
  waterSaTotal: number;
  sewerActive: number;
  sewerPending: number;
  sewerStopped: number;
  sewerCanceled: number;
  sewerClosed: number;
  sewerBlank: number;
  sewerSaTotal: number;
  metersOn: number;
  metersOff: number;
  metersNoStatus: number;
  noMeterId: number;
  smartYes: number;
  smartNo: number;
  duplicateMeterIds: number;
  /** Account numbers carried by more than one record (must be 0). */
  duplicateAccountIds: number;
  highBillComplaints: number;
  paymentArrangements: number;
  dailyAverageAvailable: number;
  dailyAverageMax: number | null;
  byClass: Record<string, number>;
  byPremiseType: Record<string, number>;
  byDistrict: Record<string, number>;
}

export function customerIndicators(records: CustomerRecord[]): CustomerIndicators {
  const ind: CustomerIndicators = {
    total: records.length,
    waterActive: 0, waterPending: 0, waterStopped: 0, waterCanceled: 0, waterClosed: 0, waterBlank: 0, waterSaTotal: 0,
    sewerActive: 0, sewerPending: 0, sewerStopped: 0, sewerCanceled: 0, sewerClosed: 0, sewerBlank: 0, sewerSaTotal: 0,
    metersOn: 0, metersOff: 0, metersNoStatus: 0, noMeterId: 0, smartYes: 0, smartNo: 0,
    duplicateMeterIds: 0, duplicateAccountIds: 0, highBillComplaints: 0, paymentArrangements: 0,
    dailyAverageAvailable: 0, dailyAverageMax: null,
    byClass: {}, byPremiseType: {}, byDistrict: {},
  };
  const meterCounts = new Map<string, number>();
  const bucket = (status: string, prefix: 'water' | 'sewer') => {
    const s = status.trim().toLowerCase();
    if (!s) ind[`${prefix}Blank`] += 1;
    else if (s === 'active') ind[`${prefix}Active`] += 1;
    else if (s.includes('pending')) ind[`${prefix}Pending`] += 1;
    else if (s === 'stopped') ind[`${prefix}Stopped`] += 1;
    else if (s === 'canceled' || s === 'cancelled') ind[`${prefix}Canceled`] += 1;
    else if (s === 'closed') ind[`${prefix}Closed`] += 1;
  };
  for (const r of records) {
    bucket(r.waterSaStatus, 'water');
    bucket(r.sewerSaStatus, 'sewer');
    ind.waterSaTotal += r.noOfWaterSa || 0;
    ind.sewerSaTotal += r.noOfSewerSa || 0;
    if (isOn(r.meterStatus)) ind.metersOn += 1;
    else if (r.meterStatus.trim().toUpperCase() === 'OFF') ind.metersOff += 1;
    else ind.metersNoStatus += 1;
    if (!r.meterId) ind.noMeterId += 1;
    else meterCounts.set(r.meterId, (meterCounts.get(r.meterId) || 0) + 1);
    if (r.smartMeter.trim().toUpperCase() === 'Y') ind.smartYes += 1;
    else if (r.smartMeter.trim().toUpperCase() === 'N') ind.smartNo += 1;
    if (/^(y|yes|1|true)$/i.test(r.activeHighBillComplaint.trim())) ind.highBillComplaints += 1;
    if (r.paymentArrangement && !/^(n|no|0|false)$/i.test(r.paymentArrangement.trim())) ind.paymentArrangements += 1;
    if (r.dailyAverage !== null) {
      ind.dailyAverageAvailable += 1;
      ind.dailyAverageMax = Math.max(ind.dailyAverageMax ?? 0, r.dailyAverage);
    }
    if (r.customerClass) ind.byClass[r.customerClass] = (ind.byClass[r.customerClass] || 0) + 1;
    if (r.premiseType) ind.byPremiseType[r.premiseType] = (ind.byPremiseType[r.premiseType] || 0) + 1;
    if (r.district) ind.byDistrict[r.district] = (ind.byDistrict[r.district] || 0) + 1;
  }
  ind.duplicateMeterIds = [...meterCounts.values()].filter((n) => n > 1).length;
  ind.duplicateAccountIds = duplicateAccountGroups(records).length;
  return ind;
}

/** Parse dd/mm/yyyy or ISO-ish dates; null when unknown (never invented). */
export function parseLooseDate(s: string): number | null {
  const t = norm(s);
  if (!t) return null;
  const makeUtc = (year: number, month: number, day: number): number | null => {
    if (month < 1 || month > 12 || day < 1 || day > 31) return null;
    const d = new Date(Date.UTC(year, month - 1, day));
    // Calendar-valid only: 31/02 must not roll over into March.
    return d.getUTCFullYear() === year && d.getUTCMonth() === month - 1 && d.getUTCDate() === day
      ? d.getTime()
      : null;
  };
  const iso = t.match(/^(\d{4})[/-](\d{1,2})[/-](\d{1,2})/);
  if (iso) return makeUtc(Number(iso[1]), Number(iso[2]), Number(iso[3]));
  const m = t.match(/^(\d{1,2})[/-](\d{1,2})[/-](\d{4})/);
  if (m) return makeUtc(Number(m[3]), Number(m[2]), Number(m[1]));
  // Excel serial left as text (e.g. 46023 = 2026-01-01): convert with
  // the 1899-12-30 epoch; implausible serials are rejected, not guessed.
  if (/^\d{5}(?:\.\d+)?$/.test(t)) {
    const serial = Number(t);
    if (serial >= 25569 && serial <= 73415) {
      return Date.UTC(1899, 11, 30) + Math.round(serial * 86_400_000);
    }
    return null;
  }
  const parsed = Date.parse(t);
  return Number.isNaN(parsed) ? null : parsed;
}

/** Execution-date ordering: the newest file by the Execution Date
 *  INSIDE the file always wins for the persons shown (Youssef
 *  2026-12-18) — e.g. a 1/10/2026 file replaces the older one and
 *  the display never sticks on the old file. */
export function compareExecutionDates(a: string | null, b: string | null): number {
  return (parseLooseDate(a || '') ?? -Infinity) - (parseLooseDate(b || '') ?? -Infinity);
}

export function sortSnapshotsByExecutionDate<T extends { executionDate: string | null; label: string }>(
  snapshots: T[]
): T[] {
  return [...snapshots].sort(
    (a, b) => compareExecutionDates(a.executionDate, b.executionDate) || a.label.localeCompare(b.label)
  );
}

export function newestSnapshotByExecutionDate<T extends { executionDate: string | null; label: string }>(
  snapshots: T[]
): T | null {
  const sorted = sortSnapshotsByExecutionDate(snapshots);
  return sorted.at(-1) ?? null;
}

/**
 * If a saved snapshot is newer (by in-file Execution Date) than the
 * persons currently shown, apply it — display always reflects the
 * newest uploaded file, never stuck on an older one. Photos and
 * manual coords/identity survive via the normal merge rules.
 */
export function ensureLatestFileApplied(state: CustomerInfoState): { state: CustomerInfoState; applied: boolean } {
  const newest = newestSnapshotByExecutionDate(state.snapshots ?? []);
  if (!newest || compareExecutionDates(newest.executionDate, state.executionDate) <= 0) {
    return { state, applied: false };
  }
  const merged = mergeCustomerImport(state.records, newest.records, newest.executionDate);
  return {
    state: {
      ...state,
      records: merged,
      executionDate: newest.executionDate,
      sourceName: newest.label,
      snapshots: sortSnapshotsByExecutionDate(state.snapshots ?? []),
    },
    applied: true,
  };
}

export interface StoppedReadingMeter {
  record: CustomerRecord;
  lastRead: string;
  lastReadDate: string;
  /** Days since last reading at the file's execution date; null = no date. */
  daysStopped: number | null;
  monthsStopped: number | null;
  reason: string;
}

/**
 * Meters with no readings for months / stopped strangely, from any
 * uploaded file (Youssef 2026-12-18): last reading + its date +
 * stop duration, measured at the file's own Execution Date.
 * Default threshold 90 days; ON/Active meters with no read date at
 * all are included as stopped-unknown. Longest stop first.
 */
export function stoppedReadingMeters(
  records: CustomerRecord[],
  referenceDate: string | null,
  minDays = 90
): StoppedReadingMeter[] {
  const ref = parseLooseDate(referenceDate || '') ?? Date.now();
  const day = 86_400_000;
  const out: StoppedReadingMeter[] = [];
  for (const r of records) {
    if (!r.meterId) continue;
    const readAt = parseLooseDate(r.lastMeterReadDate);
    const smart = r.smartMeter.trim().toUpperCase() === 'Y';
    if (readAt === null) {
      if (isOn(r.meterStatus) || isActive(r.waterSaStatus)) {
        out.push({
          record: r, lastRead: r.lastMeterRead, lastReadDate: r.lastMeterReadDate,
          daysStopped: null, monthsStopped: null,
          reason: smart ? 'عداد ذكي بلا تاريخ قراءة — لا يرسل' : 'بلا تاريخ قراءة رغم أنه يعمل',
        });
      }
      continue;
    }
    const days = Math.floor((ref - readAt) / day);
    if (days < minDays) continue;
    out.push({
      record: r, lastRead: r.lastMeterRead, lastReadDate: r.lastMeterReadDate,
      daysStopped: days, monthsStopped: Math.floor(days / 30),
      reason: smart
        ? 'عداد ذكي واقف عن الإرسال'
        : days >= 365 ? 'واقف عن القراءة منذ أكثر من سنة' : 'واقف عن القراءة منذ شهور',
    });
  }
  return out.sort((a, b) => (b.daysStopped ?? Infinity) - (a.daysStopped ?? Infinity));
}

export interface LatestFileSummary {
  executionDate: string | null;
  totalRecords: number;
  /** Sum of DAILY AVERAGE across records that have it. */
  totalDailyQuantity: number;
  /** Mean DAILY AVERAGE per record that has it. */
  averageDailyQuantity: number;
  quantityRecords: number;
  /** Customers owing money (current balance > 0): count + total. */
  debtorsCount: number;
  debtorsTotal: number;
  dueTotal: number;
}

/**
 * Summary + follow-up alerts always describe the LATEST uploaded
 * customer file (by in-file Execution Date) — Youssef 2026-12-18:
 * average quantity, total quantity, how many customers owe and how
 * much.
 */
export function latestFileSummary(
  records: CustomerRecord[],
  executionDate: string | null
): LatestFileSummary {
  const quantities = records
    .map((r) => r.dailyAverage)
    .filter((v): v is number => v !== null && Number.isFinite(v));
  const totalDailyQuantity = quantities.reduce((a, b) => a + b, 0);
  const debtors = records.filter((r) => (r.currentBalance ?? 0) > 0);
  return {
    executionDate,
    totalRecords: records.length,
    totalDailyQuantity: Math.round(totalDailyQuantity * 100) / 100,
    averageDailyQuantity: quantities.length
      ? Math.round((totalDailyQuantity / quantities.length) * 100) / 100
      : 0,
    quantityRecords: quantities.length,
    debtorsCount: debtors.length,
    debtorsTotal: Math.round(debtors.reduce((a, r) => a + (r.currentBalance ?? 0), 0) * 100) / 100,
    dueTotal: Math.round(records.reduce((a, r) => a + (r.dueAmount ?? 0), 0) * 100) / 100,
  };
}

export interface CustomerAlerts {
  staleRead30: CustomerRecord[];
  staleRead90: number;
  staleRead365: number;
  noReadDate: number;
  duplicateMeters: CustomerRecord[];
  duplicateAccounts: DuplicateAccountGroup[];
  highBill: CustomerRecord[];
}

export function customerAlerts(records: CustomerRecord[], referenceDate: string | null): CustomerAlerts {
  const ref = parseLooseDate(referenceDate || '') ?? Date.now();
  const day = 86_400_000;
  const stale30: CustomerRecord[] = [];
  let stale90 = 0;
  let stale365 = 0;
  let noReadDate = 0;
  const meterCounts = new Map<string, number>();
  for (const r of records) if (r.meterId) meterCounts.set(r.meterId, (meterCounts.get(r.meterId) || 0) + 1);
  for (const r of records) {
    const readAt = parseLooseDate(r.lastMeterReadDate);
    if (readAt === null) {
      noReadDate += 1;
    } else {
      const age = ref - readAt;
      if (age > 30 * day) stale30.push(r);
      if (age >= 90 * day) stale90 += 1; // same ≥90 threshold as stoppedReadingMeters
      if (age > 365 * day) stale365 += 1;
    }
  }
  return {
    staleRead30: stale30,
    staleRead90: stale90,
    staleRead365: stale365,
    noReadDate,
    duplicateMeters: records.filter((r) => r.meterId && (meterCounts.get(r.meterId) || 0) > 1),
    duplicateAccounts: duplicateAccountGroups(records),
    highBill: records.filter((r) => /^(y|yes|1|true)$/i.test(r.activeHighBillComplaint.trim())),
  };
}

export interface CustomerDiff {
  added: CustomerRecord[];
  removed: CustomerRecord[];
  waterTransitions: Array<{ record: CustomerRecord; from: string; to: string }>;
  sewerTransitions: Array<{ record: CustomerRecord; from: string; to: string }>;
  meterTransitions: Array<{ record: CustomerRecord; from: string; to: string }>;
  meterReplaced: Array<{ record: CustomerRecord; from: string; to: string }>;
  readingChanged: number;
  readingStopped: CustomerRecord[];
  balanceChanged: number;
  /** Expandable list behind balanceChanged (audit 17:13). */
  balanceChanges: Array<{ record: CustomerRecord; from: number | null; to: number | null }>;
  dailyAverageSpikes: Array<{ record: CustomerRecord; from: number; to: number }>;
  indicatorDelta: Array<{ labelAr: string; before: number; after: number }>;
  /** Duplicate account numbers inside the INCOMING file itself. */
  duplicateAccounts: DuplicateAccountGroup[];
}

/**
 * Pair previous/incoming records by NORMALIZED account key (00123 and
 * 123 are the same customer), so a leading-zero change never shows as
 * «جديد + محذوف». Duplicate accounts pair by meter number first, so
 * swapping two duplicate rows never invents «مستبدل» transitions.
 */
export function pairCustomerRecords(
  prev: CustomerRecord[],
  next: CustomerRecord[]
): { pairs: Array<{ old: CustomerRecord; record: CustomerRecord }>; added: CustomerRecord[]; removed: CustomerRecord[] } {
  const baseKey = (r: CustomerRecord): string =>
    normalizeAccountId(r.accountId) || r.key.replace(/#\d+$/, '');
  const prevByBase = new Map<string, CustomerRecord[]>();
  for (const r of prev) {
    const list = prevByBase.get(baseKey(r));
    if (list) list.push(r);
    else prevByBase.set(baseKey(r), [r]);
  }
  const used = new Set<CustomerRecord>();
  const pairs: Array<{ old: CustomerRecord; record: CustomerRecord }> = [];
  const added: CustomerRecord[] = [];
  for (const record of next) {
    const candidates = (prevByBase.get(baseKey(record)) || []).filter((r) => !used.has(r));
    const old =
      candidates.find((r) => r.meterId && record.meterId && r.meterId.trim() === record.meterId.trim()) ||
      candidates.find((r) => r.key === record.key) ||
      candidates.find(
        (r) => r.customerName && record.customerName && r.customerName.trim() === record.customerName.trim()
      ) ||
      candidates[0];
    if (old) {
      used.add(old);
      pairs.push({ old, record });
    } else {
      added.push(record);
    }
  }
  return { pairs, added, removed: prev.filter((r) => !used.has(r)) };
}

export function diffCustomerRecords(prev: CustomerRecord[], next: CustomerRecord[]): CustomerDiff {
  const { pairs: matchedPairs, added, removed } = pairCustomerRecords(prev, next);
  const diff: CustomerDiff = {
    added,
    removed: removed.filter((r) => !r.manual),
    waterTransitions: [], sewerTransitions: [], meterTransitions: [], meterReplaced: [],
    readingChanged: 0, readingStopped: [], balanceChanged: 0, balanceChanges: [], dailyAverageSpikes: [],
    indicatorDelta: [], duplicateAccounts: duplicateAccountGroups(next),
  };
  for (const { old, record: r } of matchedPairs) {
    if (old.waterSaStatus !== r.waterSaStatus)
      diff.waterTransitions.push({ record: r, from: old.waterSaStatus || '—', to: r.waterSaStatus || '—' });
    if (old.sewerSaStatus !== r.sewerSaStatus)
      diff.sewerTransitions.push({ record: r, from: old.sewerSaStatus || '—', to: r.sewerSaStatus || '—' });
    if (old.meterStatus !== r.meterStatus)
      diff.meterTransitions.push({ record: r, from: old.meterStatus || '—', to: r.meterStatus || '—' });
    if (old.meterId && r.meterId && old.meterId !== r.meterId)
      diff.meterReplaced.push({ record: r, from: old.meterId, to: r.meterId });
    if (old.lastMeterRead !== r.lastMeterRead) diff.readingChanged += 1;
    if (old.lastMeterRead && old.lastMeterRead === r.lastMeterRead && isOn(r.meterStatus))
      diff.readingStopped.push(r);
    if (old.currentBalance !== r.currentBalance) {
      diff.balanceChanged += 1;
      diff.balanceChanges.push({ record: r, from: old.currentBalance, to: r.currentBalance });
    }
    if (
      old.dailyAverage !== null && r.dailyAverage !== null &&
      r.dailyAverage > Math.max(old.dailyAverage * 3, old.dailyAverage + 2)
    ) {
      diff.dailyAverageSpikes.push({ record: r, from: old.dailyAverage, to: r.dailyAverage });
    }
  }
  const a = customerIndicators(prev);
  const b = customerIndicators(next);
  const pairs: Array<[string, number, number]> = [
    ['إجمالي السجلات', a.total, b.total],
    ['Water Active', a.waterActive, b.waterActive],
    ['Water Pending', a.waterPending, b.waterPending],
    ['Sewer Active', a.sewerActive, b.sewerActive],
    ['Sewer Pending', a.sewerPending, b.sewerPending],
    ['عدادات ON', a.metersOn, b.metersOn],
    ['عدادات OFF', a.metersOff, b.metersOff],
    ['بلا رقم عداد', a.noMeterId, b.noMeterId],
    ['عدادات ذكية', a.smartYes, b.smartYes],
    ['أرقام حساب مكررة', a.duplicateAccountIds, b.duplicateAccountIds],
  ];
  diff.indicatorDelta = pairs
    .filter(([, before, after]) => before !== after)
    .map(([labelAr, before, after]) => ({ labelAr, before, after }));
  return diff;
}

/**
 * Merge an imported snapshot into current state: imported fields win,
 * photos and manual records/edits survive, removed-from-file records are
 * dropped only when they were not manual (diff preview shows them first).
 */
/**
 * Diff-only merge (Youssef 2026-12-18): only two things are untouchable
 * by any import — his three photos and a manually edited coordinate.
 * Everything else from the file updates normally (meter status etc.).
 * Records whose imported data is identical keep their existing object,
 * so storage writes only what actually changed.
 */
export function mergeCustomerImport(
  current: CustomerRecord[],
  imported: CustomerRecord[],
  executionDate?: string | null
): CustomerRecord[] {
  return mergeCustomerImportCounted(current, imported, executionDate).records;
}

/** Append a replaced meter as the next «العداد المستبدل N» column.
 *  No cap: columns grow with the number of replacements. */
export function appendReplacedMeter(
  existing: CustomerRecord['replacedMeters'],
  oldMeterId: string,
  replacedAt: string
): NonNullable<CustomerRecord['replacedMeters']> {
  const list = [...(existing ?? [])];
  if (list.some((x) => x.meterId === oldMeterId)) return list;
  list.push({ meterId: oldMeterId, replacedAt });
  return list;
}

/** How many «العداد المستبدل N» columns to show: at least the original
 *  three, growing with the most replacements any record has. */
export function replacedMeterColumnCount(records: CustomerRecord[]): number {
  return Math.max(3, ...records.map((r) => r.replacedMeters?.length ?? 0));
}

/**
 * Excel export place columns (Youssef 2026-12-18 19:29): district /
 * street naming taken from the map lives on the record, NOT in the
 * original file's raw cells — exporting raw only silently dropped
 * the map naming. The export now writes the record's current
 * district/street into the matching original columns, and appends
 * «الحي»/«الشارع» columns when the original file had none.
 */
export function customerExcelPlaceColumns(baseHeaders: string[]): Array<'district' | 'street'> {
  const has = (re: RegExp) => baseHeaders.some((h) => re.test(h));
  const extra: Array<'district' | 'street'> = [];
  if (!has(/district|الحي/i)) extra.push('district');
  if (!has(/street|الشارع/i)) extra.push('street');
  return extra;
}

export function customerExcelRow(
  record: CustomerRecord,
  baseHeaders: string[],
  placeColumns: Array<'district' | 'street'>,
): string[] {
  const row = baseHeaders.map((h) => {
    if (/district|الحي/i.test(h) && record.district) return record.district;
    if (/street|الشارع/i.test(h) && record.street) return record.street;
    return record.raw[h] ?? '';
  });
  for (const col of placeColumns) row.push(record[col] ?? '');
  return row;
}

export function mergeCustomerImportCounted(
  current: CustomerRecord[],
  imported: CustomerRecord[],
  executionDate?: string | null
): { records: CustomerRecord[]; changed: number; unchanged: number } {
  const { pairs, removed } = pairCustomerRecords(current, imported);
  const oldByImported = new Map(pairs.map(({ old, record }) => [record, old]));
  let changed = 0;
  let unchanged = 0;
  const merged = imported.map((r) => {
    const old = oldByImported.get(r);
    if (!old) { changed += 1; return r; }
    const sameAccount =
      normalizeAccountId(old.accountId) !== '' &&
      normalizeAccountId(old.accountId) === normalizeAccountId(r.accountId);
    const candidate: CustomerRecord = {
      ...r,
      // Keep the existing key/account spelling: 00123 -> 123 is the
      // same customer, not a change (notes/photos stay attached).
      key: old.key,
      accountId: sameAccount ? old.accountId : r.accountId,
      raw: sameAccount && r.raw && 'ACCOUNT ID' in r.raw
        ? { ...r.raw, 'ACCOUNT ID': old.raw?.['ACCOUNT ID'] ?? old.accountId }
        : r.raw,
      photos: old.photos,
      coords: old.coords?.source === 'manual' ? old.coords : (r.coords ?? repairCoords(old.coords) ?? null),
      customerName: r.customerName || old.customerName,
      street: old.streetManual && old.street ? old.street : r.street,
      streetManual: old.streetManual,
      district: old.districtManual && old.district ? old.district : r.district,
      districtManual: old.districtManual,
      nationalId: old.identityManual && old.nationalId ? old.nationalId : (r.nationalId || old.nationalId || undefined),
      mobile: old.identityManual && old.mobile ? old.mobile : (r.mobile || old.mobile || undefined),
      birthDate: old.identityManual && old.birthDate ? old.birthDate : (r.birthDate || old.birthDate || undefined),
      identityManual: old.identityManual,
      manual: old.manual,
      updatedAt: old.updatedAt,
      // Meter replaced for the same account: old number goes to the
      // first empty «العداد المستبدل» column with the file's
      // Execution Date; history preserved across imports.
      replacedMeters:
        old.meterId && r.meterId && old.meterId !== r.meterId
          ? appendReplacedMeter(old.replacedMeters, old.meterId, executionDate || new Date().toISOString().slice(0, 10))
          : old.replacedMeters,
    };
    const { photos: _p1, coords: _c1, updatedAt: _u1, ...oldRest } = old;
    const { photos: _p2, coords: _c2, updatedAt: _u2, ...newRest } = candidate;
    const sameData = JSON.stringify(oldRest) === JSON.stringify(newRest);
    const sameCoords = JSON.stringify(old.coords ?? null) === JSON.stringify(candidate.coords ?? null);
    if (sameData && sameCoords) { unchanged += 1; return old; }
    changed += 1;
    return candidate;
  });
  for (const old of removed) {
    if (old.manual) merged.push(old);
  }
  return { records: merged, changed, unchanged };
}

export interface CustomerTimelineEntry {
  label: string;
  executionDate: string | null;
  indicators: CustomerIndicators;
  diffFromPrevious: CustomerDiff | null;
}

/** Order snapshots chronologically and diff each period against the next. */
export function buildCustomerTimeline(
  snapshots: Array<{ label: string; executionDate: string | null; records: CustomerRecord[] }>
): CustomerTimelineEntry[] {
  const sorted = [...snapshots].sort((a, b) => {
    const da = parseLooseDate(a.executionDate || '') ?? 0;
    const db = parseLooseDate(b.executionDate || '') ?? 0;
    return da - db || a.label.localeCompare(b.label);
  });
  return sorted.map((snap, i) => ({
    label: snap.label,
    executionDate: snap.executionDate,
    indicators: customerIndicators(snap.records),
    diffFromPrevious: i === 0 ? null : diffCustomerRecords(sorted[i - 1].records, snap.records),
  }));
}

const escHtml = (v: string) => v.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

/**
 * Presentation-style summary of what happened period to period
 * (Youssef 2026-12-18): self-contained HTML slides (16:9, print-ready,
 * arrow-key navigation) ordered by each file's own Execution Date —
 * never by upload date. Exportable as one file, no external assets.
 */
export function buildTimelinePresentationHtml(timeline: CustomerTimelineEntry[]): string {
  const periodLabel = (t: CustomerTimelineEntry) => t.executionDate || t.label;
  const first = timeline[0];
  const last = timeline[timeline.length - 1];
  const delta = (a: number, b: number) => `${b - a >= 0 ? '+' : ''}${(b - a).toLocaleString('en-US')}`;
  const kpi = (label: string, value: number, sub = '') =>
    `<div class="kpi"><div class="kpi-v">${value.toLocaleString('en-US')}</div><div class="kpi-l">${label}</div>${sub ? `<div class="kpi-s">${sub}</div>` : ''}</div>`;
  const slides: string[] = [];
  slides.push(`<section class="slide cover">
    <div class="eyebrow">نظام المتابعة · بيانات العملاء والعدادات</div>
    <h1>ما حصل من فترة لفترة</h1>
    <p class="sub">من ${escHtml(first ? periodLabel(first) : '—')} إلى ${escHtml(last ? periodLabel(last) : '—')} · ${timeline.length} فترات · مرتبة بتاريخ تنفيذ كل ملف</p>
    ${last ? `<div class="kpis">${kpi('إجمالي السجلات', last.indicators.total)}${kpi('Water Active', last.indicators.waterActive)}${kpi('Sewer Active', last.indicators.sewerActive)}${kpi('عدادات ON', last.indicators.metersOn)}</div>` : ''}
  </section>`);
  timeline.forEach((t, i) => {
    const d = t.diffFromPrevious;
    const prev = timeline[i - 1];
    slides.push(`<section class="slide">
      <div class="eyebrow">الفترة ${i + 1} من ${timeline.length}</div>
      <h2>${escHtml(periodLabel(t))}</h2>
      <p class="sub">${escHtml(t.label)}</p>
      <div class="kpis">
        ${kpi('إجمالي', t.indicators.total, prev ? delta(prev.indicators.total, t.indicators.total) : '')}
        ${kpi('Water Active', t.indicators.waterActive, prev ? delta(prev.indicators.waterActive, t.indicators.waterActive) : '')}
        ${kpi('Water Pending', t.indicators.waterPending, 'منتظر استكمال بيانات')}
        ${kpi('Sewer Active', t.indicators.sewerActive, prev ? delta(prev.indicators.sewerActive, t.indicators.sewerActive) : '')}
        ${kpi('عدادات ON', t.indicators.metersOn, prev ? delta(prev.indicators.metersOn, t.indicators.metersOn) : '')}
        ${kpi('بلا عداد', t.indicators.noMeterId)}
      </div>
      ${d ? `<ul class="points">
        <li>سجلات جديدة <b>${d.added.length}</b> · اختفت <b>${d.removed.length}</b></li>
        <li>انتقالات حالة المياه <b>${d.waterTransitions.length}</b> · الصرف <b>${d.sewerTransitions.length}</b> · عداد ON/OFF <b>${d.meterTransitions.length}</b></li>
        <li>عدادات مستبدلة <b>${d.meterReplaced.length}</b> · قراءات تغيّرت <b>${d.readingChanged}</b> · توقفت <b>${d.readingStopped.length}</b></li>
        <li>أرصدة تغيّرت <b>${d.balanceChanged}</b> · قفزات استهلاك <b>${d.dailyAverageSpikes.length}</b></li>
        ${d.indicatorDelta.length ? `<li>المؤشرات: ${d.indicatorDelta.map((x) => `${escHtml(x.labelAr)} ${x.before.toLocaleString('en-US')} ← ${x.after.toLocaleString('en-US')}`).join(' · ')}</li>` : ''}
      </ul>` : '<p class="sub">الفترة الأولى — أساس المقارنة.</p>'}
    </section>`);
  });
  if (first && last && timeline.length > 1) {
    slides.push(`<section class="slide">
      <div class="eyebrow">الخلاصة</div>
      <h2>من ${escHtml(periodLabel(first))} إلى ${escHtml(periodLabel(last))}</h2>
      <ul class="points">
        <li>إجمالي السجلات: ${first.indicators.total.toLocaleString('en-US')} ← ${last.indicators.total.toLocaleString('en-US')} (${delta(first.indicators.total, last.indicators.total)})</li>
        <li>Water Active: ${first.indicators.waterActive.toLocaleString('en-US')} ← ${last.indicators.waterActive.toLocaleString('en-US')} (${delta(first.indicators.waterActive, last.indicators.waterActive)})</li>
        <li>Sewer Active: ${first.indicators.sewerActive.toLocaleString('en-US')} ← ${last.indicators.sewerActive.toLocaleString('en-US')} (${delta(first.indicators.sewerActive, last.indicators.sewerActive)})</li>
        <li>عدادات ON: ${first.indicators.metersOn.toLocaleString('en-US')} ← ${last.indicators.metersOn.toLocaleString('en-US')} (${delta(first.indicators.metersOn, last.indicators.metersOn)})</li>
      </ul>
    </section>`);
  }
  return `<!DOCTYPE html>
<html lang="ar" dir="rtl"><head><meta charset="utf-8">
<title>تقرير استعراضي — بيانات العملاء والعدادات</title>
<style>
*{box-sizing:border-box}body{margin:0;font-family:system-ui,'Segoe UI',Tahoma,sans-serif;background:#0b1220;color:#e2e8f0}
.slide{min-height:100vh;padding:6vh 7vw;display:flex;flex-direction:column;justify-content:center;gap:18px;border-bottom:6px solid #0ea5e9}
.cover{background:linear-gradient(135deg,#082f49,#0b1220)}
.eyebrow{color:#38bdf8;font-weight:800;letter-spacing:.04em}
h1{font-size:52px;margin:0}h2{font-size:40px;margin:0}.sub{color:#94a3b8;font-size:18px;margin:0}
.kpis{display:grid;grid-template-columns:repeat(auto-fit,minmax(150px,1fr));gap:14px}
.kpi{background:rgba(255,255,255,.06);border:1px solid rgba(255,255,255,.12);border-radius:18px;padding:18px}
.kpi-v{font-size:34px;font-weight:900;color:#fff}.kpi-l{color:#7dd3fc;font-weight:700}.kpi-s{color:#94a3b8;font-size:13px}
.points{font-size:21px;line-height:2;margin:0;padding-inline-start:22px}.points b{color:#38bdf8}
@media print{.slide{min-height:auto;page-break-after:always}}
</style></head><body>
${slides.join('\n')}
<script>let i=0;const s=[...document.querySelectorAll('.slide')];addEventListener('keydown',e=>{if(e.key==='ArrowLeft'||e.key===' '){i=Math.min(s.length-1,i+1)}if(e.key==='ArrowRight'){i=Math.max(0,i-1)}s[i].scrollIntoView({behavior:'smooth'})});</script>
</body></html>`;
}

export function parseXyz(raw: string): CustomerRecord['coords'] {
  const parts = norm(raw).split(/[\s,;]+/).map(Number).filter((n) => Number.isFinite(n));
  if (parts.length < 2) return null;
  const [a, b] = parts;
  if (Math.abs(a) > 90 && Math.abs(b) > 90) return null;
  // XYZ may arrive as lng,lat — a point outside Saudi whose swap is
  // inside was read in reverse; correct it and flag it.
  const n = normalizeSaudiCoords(a, b);
  if (Math.abs(n.lat) > 90 || Math.abs(n.lng) > 180) return null;
  return { lat: n.lat, lng: n.lng, source: 'file', ...(n.corrected ? { corrected: true } : {}) };
}

/** Repair a stored non-manual coordinate that was swapped. Manual
 *  coordinates Youssef confirmed are never auto-corrected. */
export function repairCoords(
  coords: CustomerRecord['coords']
): CustomerRecord['coords'] {
  if (!coords || coords.source === 'manual') return coords ?? null;
  const n = normalizeSaudiCoords(coords.lat, coords.lng);
  if (!n.corrected) return coords;
  return { ...coords, lat: n.lat, lng: n.lng, corrected: true };
}

/** One-time repair of already-stored records (map showed another
 *  country). Returns repaired count; manual coords untouched. */
export function repairSwappedCustomerCoords(
  records: CustomerRecord[]
): { records: CustomerRecord[]; repaired: number } {
  let repaired = 0;
  const next = records.map((r) => {
    const fixed = repairCoords(r.coords);
    if (fixed !== r.coords) { repaired += 1; return { ...r, coords: fixed }; }
    return r;
  });
  return { records: repaired ? next : records, repaired };
}

export interface CoordinateImportRow { meterId: string; lat: number; lng: number; note: string; corrected?: boolean }
export interface CoordinateImportSummary {
  total: number; matched: number; notInCustomers: number; duplicates: number; invalid: number;
  /** Rows whose lat/lng arrived swapped and were corrected into Saudi. */
  corrected: number;
  conflicts: Array<{ meterId: string; accountId: string }>;
}

/** Detect meter/lat/lng columns under varied names in CSV/Excel rows. */
export function parseCoordinateRows(rows: unknown[][]): { coords: CoordinateImportRow[]; invalid: number } {
  let headerIdx = -1;
  let meterCol = -1, latCol = -1, lngCol = -1, noteCol = -1;
  for (let i = 0; i < Math.min(rows.length, 20); i++) {
    const cells = Array.from(rows[i] || [], (c) => norm(c).toLowerCase());
    const find = (names: string[]) => cells.findIndex((c) => names.includes(c));
    const m = find(['meter', 'meter id', 'meterid', 'meter_id', 'رقم العداد', 'العداد']);
    const la = find(['latitude', 'lat', 'خط العرض', 'العرض']);
    const lo = find(['longitude', 'lng', 'lon', 'long', 'خط الطول', 'الطول']);
    if (m >= 0 && la >= 0 && lo >= 0) {
      headerIdx = i; meterCol = m; latCol = la; lngCol = lo;
      noteCol = find(['note', 'remarks', 'ملاحظة']);
      break;
    }
  }
  if (headerIdx < 0) throw new Error('لم أجد أعمدة رقم العداد وخط العرض/الطول في الملف.');
  const coords: CoordinateImportRow[] = [];
  let invalid = 0;
  for (let r = headerIdx + 1; r < rows.length; r++) {
    const row = rows[r] || [];
    const meterId = norm(row[meterCol]);
    if (!meterId) continue;
    const rawLat = Number(norm(row[latCol]));
    const rawLng = Number(norm(row[lngCol]));
    if (!Number.isFinite(rawLat) || !Number.isFinite(rawLng) || (rawLat === 0 && rawLng === 0)) {
      invalid += 1;
      continue;
    }
    // Columns may be reversed in the file: outside Saudi + swap
    // inside = swapped pair, correct and flag it.
    const n = normalizeSaudiCoords(rawLat, rawLng);
    if (Math.abs(n.lat) > 90 || Math.abs(n.lng) > 180) { invalid += 1; continue; }
    coords.push({ meterId, lat: n.lat, lng: n.lng, note: noteCol >= 0 ? norm(row[noteCol]) : '', ...(n.corrected ? { corrected: true } : {}) });
  }
  return { coords, invalid };
}

/**
 * Apply imported coordinates by meter id. Manual coordinates are never
 * overwritten silently: differing imports become conflicts to review.
 */
export function applyCoordinateImport(
  records: CustomerRecord[],
  coords: CoordinateImportRow[],
  invalid = 0
): { records: CustomerRecord[]; summary: CoordinateImportSummary } {
  const byMeter = new Map<string, CustomerRecord[]>();
  for (const r of records) {
    if (!r.meterId) continue;
    const list = byMeter.get(r.meterId) || [];
    list.push(r);
    byMeter.set(r.meterId, list);
  }
  const seen = new Set<string>();
  const summary: CoordinateImportSummary = { total: coords.length + invalid, matched: 0, notInCustomers: 0, duplicates: 0, invalid, corrected: 0, conflicts: [] };
  const updates = new Map<string, { lat: number; lng: number; corrected?: boolean }>();
  for (const rawC of coords) {
    // Defensive: rows built elsewhere may still be swapped.
    const n = normalizeSaudiCoords(rawC.lat, rawC.lng);
    const c = { ...rawC, lat: n.lat, lng: n.lng, corrected: rawC.corrected || n.corrected };
    if (c.corrected) summary.corrected += 1;
    if (seen.has(c.meterId)) { summary.duplicates += 1; continue; }
    seen.add(c.meterId);
    const targets = byMeter.get(c.meterId);
    if (!targets || targets.length === 0) { summary.notInCustomers += 1; continue; }
    let applied = false;
    for (const t of targets) {
      if (t.coords?.source === 'manual' &&
          (Math.abs(t.coords.lat - c.lat) > 1e-6 || Math.abs(t.coords.lng - c.lng) > 1e-6)) {
        summary.conflicts.push({ meterId: c.meterId, accountId: t.accountId });
      } else {
        updates.set(t.key, { lat: c.lat, lng: c.lng, ...(c.corrected ? { corrected: true } : {}) });
        applied = true;
      }
    }
    if (applied) summary.matched += 1;
  }
  return {
    records: records.map((r) => {
      const u = updates.get(r.key);
      return u ? { ...r, coords: { ...u, source: 'import' as const, updatedAt: new Date().toISOString() } } : r;
    }),
    summary,
  };
}

/** Arabic-tolerant search normalization: hamza/taa/yaa/diacritics and
 *  Arabic-Indic digits all fold together so «ابحث بأي حاجة» just works. */
export function normalizeCustomerSearchText(value: unknown): string {
  return String(value ?? '')
    .toLowerCase()
    .replace(/[ً-ٰٟ]/g, '')
    .replace(/[إأآٱ]/g, 'ا')
    .replace(/ة/g, 'ه')
    .replace(/ى/g, 'ي')
    .replace(/ؤ/g, 'و')
    .replace(/ئ/g, 'ي')
    .replace(/[٠-٩]/g, (d) => String('٠١٢٣٤٥٦٧٨٩'.indexOf(d)))
    .replace(/[۰-۹]/g, (d) => String('۰۱۲۳۴۵۶۷۸۹'.indexOf(d)))
    .replace(/\s+/g, ' ')
    .trim();
}

function customerSearchHaystack(r: CustomerRecord): string {
  const values: unknown[] = [
    r.key, r.accountId, r.customerName, r.street, r.branch, r.district,
    r.customerClass, r.premiseType, r.meterId, r.meterStatus, r.lastMeterRead,
    r.lastMeterReadDate, r.dailyAverage, r.noOfWaterSa, r.waterSaStatus,
    r.waterSaClass, r.noOfSewerSa, r.sewerSaStatus, r.sewerSaClass,
    r.smartMeter, r.currentBalance, r.dueAmount, r.lastMeterChangeDate,
    r.activeHighBillComplaint, r.paymentArrangement, r.nationalId, r.mobile,
    r.birthDate,
    ...(r.replacedMeters ?? []).flatMap((x) => [x.meterId, x.replacedAt]),
    r.coords ? `${r.coords.lat},${r.coords.lng}` : '',
    ...Object.entries(r.raw).flatMap(([k, v]) => [k, v]),
  ];
  return normalizeCustomerSearchText(values.filter((v) => v !== null && v !== undefined && v !== '').join(' | '));
}

export function filterCustomerRecords(
  records: CustomerRecord[],
  filters: { query?: string; district?: string; branch?: string; waterStatus?: string; meterStatus?: string; sewerStatus?: string }
): CustomerRecord[] {
  const terms = normalizeCustomerSearchText(filters.query || '').split(' ').filter(Boolean);
  const stripZeros = (v: string) => v.replace(/^0+(?=\d)/, '');
  return records.filter((r) => {
    if (filters.district && r.district !== filters.district) return false;
    if (filters.branch && r.branch !== filters.branch) return false;
    if (filters.waterStatus && r.waterSaStatus !== filters.waterStatus) return false;
    if (filters.sewerStatus && r.sewerSaStatus !== filters.sewerStatus) return false;
    if (filters.meterStatus && r.meterStatus !== filters.meterStatus) return false;
    if (!terms.length) return true;
    // Search by ANYTHING: every field + every imported raw column.
    // Multiple words are ANDed («الغزالة active», «محمد 0500»).
    const haystack = customerSearchHaystack(r);
    const haystackDigits = stripZeros(haystack.replace(/\D/g, ''));
    return terms.every((term) => {
      if (haystack.includes(term)) return true;
      const digits = term.replace(/\D/g, '');
      // Leading-zero tolerance for account/meter/mobile numbers.
      return /^\d+$/.test(term) && digits.length >= 3 && haystackDigits.includes(stripZeros(digits));
    });
  });
}

/**
 * Timeline report paging (Youssef 2026-12-18): never dump every period
 * at once — show the latest two, expand older periods on demand.
 * Chronological order is preserved inside the visible window.
 */
export function visibleTimelineEntries<T>(timeline: T[], visibleCount: number): T[] {
  const count = Math.max(1, Math.floor(visibleCount) || 2);
  return timeline.slice(-count);
}

export interface CustomerSnapshot {
  label: string;
  executionDate: string | null;
  importedAt: string;
  records: CustomerRecord[];
}

/** Per-customer history across saved snapshots (status/meter/reading). */
export function customerHistory(
  snapshots: CustomerSnapshot[],
  key: string
): Array<{ label: string; executionDate: string | null; waterSaStatus: string; sewerSaStatus: string; meterId: string; meterStatus: string; lastMeterReadDate: string; currentBalance: number | null }> {
  return sortSnapshotsByExecutionDate(snapshots)
    .map((snap) => {
      const r = snap.records.find((x) => x.key === key);
      if (!r) return null;
      return {
        label: snap.label, executionDate: snap.executionDate,
        waterSaStatus: r.waterSaStatus, sewerSaStatus: r.sewerSaStatus,
        meterId: r.meterId, meterStatus: r.meterStatus,
        lastMeterReadDate: r.lastMeterReadDate, currentBalance: r.currentBalance,
      };
    })
    .filter((x): x is NonNullable<typeof x> => Boolean(x));
}

/** Active/ON meters missing any of the three photos. */
export function missingPhotoRecords(records: CustomerRecord[]): CustomerRecord[] {
  return records.filter(
    (r) => (isActive(r.waterSaStatus) || isOn(r.meterStatus)) &&
      (!r.photos.meter || !r.photos.panel || !r.photos.location)
  );
}

/**
 * Suspicious coordinates: far from the median cluster (outside the
 * Al-Ghazalah area) or the exact same point shared by many meters.
 */
export function suspiciousCoordinateRecords(records: CustomerRecord[]): CustomerRecord[] {
  // Swapped non-manual coords display at their corrected Saudi
  // position, so they are not flagged far-away; manual untouched.
  const pts = records
    .map((r) => ({ ...r, coords: repairCoords(r.coords) }))
    .filter((r) => r.coords);
  if (pts.length === 0) return [];
  const median = (vals: number[]) => [...vals].sort((a, b) => a - b)[Math.floor(vals.length / 2)];
  const medLat = median(pts.map((r) => r.coords!.lat));
  const medLng = median(pts.map((r) => r.coords!.lng));
  const pointCounts = new Map<string, number>();
  for (const r of pts) {
    const k = `${r.coords!.lat.toFixed(6)},${r.coords!.lng.toFixed(6)}`;
    pointCounts.set(k, (pointCounts.get(k) || 0) + 1);
  }
  return pts.filter((r) => {
    const far = Math.abs(r.coords!.lat - medLat) > 0.7 || Math.abs(r.coords!.lng - medLng) > 0.7;
    const shared = (pointCounts.get(`${r.coords!.lat.toFixed(6)},${r.coords!.lng.toFixed(6)}`) || 0) >= 5;
    return far || shared;
  });
}

export interface FollowUpItem { record: CustomerRecord; reasons: string[]; score: number }

/** Automatic follow-up priority — stopped readings, duplicate meters,
 *  smart meters not sending. (No Pending-based priority, per Youssef.) */
export function followUpPriority(records: CustomerRecord[], referenceDate: string | null): FollowUpItem[] {
  const alerts = customerAlerts(records, referenceDate);
  const staleKeys = new Set(alerts.staleRead30.map((r) => r.key));
  const dupKeys = new Set(alerts.duplicateMeters.map((r) => r.key));
  const items: FollowUpItem[] = [];
  for (const r of records) {
    const reasons: string[] = [];
    let score = 0;
    if (staleKeys.has(r.key) && isOn(r.meterStatus)) { reasons.push('قراءة واقفة/قديمة'); score += 3; }
    if (dupKeys.has(r.key)) { reasons.push('رقم عداد مكرر'); score += 2; }
    if (r.smartMeter.trim().toUpperCase() === 'Y' && staleKeys.has(r.key)) { reasons.push('عداد ذكي لا يرسل'); score += 3; }
    if (alerts.highBill.some((x) => x.key === r.key)) { reasons.push('شكوى فاتورة عالية'); score += 2; }
    if (reasons.length) items.push({ record: r, reasons, score });
  }
  return items.sort((a, b) => b.score - a.score);
}

/** Guard against wrong uploads: older file or a different area. */
export function uploadGuardWarnings(
  current: { executionDate: string | null; records: CustomerRecord[] },
  incoming: { executionDate: string | null; records: CustomerRecord[] }
): string[] {
  const warnings: string[] = [];
  const curDate = parseLooseDate(current.executionDate || '');
  const newDate = parseLooseDate(incoming.executionDate || '');
  if (curDate && newDate && newDate < curDate) {
    warnings.push(`تنبيه: تاريخ تنفيذ الملف الجديد (${incoming.executionDate}) أقدم من الحالي (${current.executionDate}) — قد يكون ملفًا قديمًا.`);
  }
  const topDistrict = (records: CustomerRecord[]) => {
    const counts = new Map<string, number>();
    for (const r of records) if (r.district) counts.set(r.district, (counts.get(r.district) || 0) + 1);
    return [...counts.entries()].sort((a, b) => b[1] - a[1])[0]?.[0] || '';
  };
  const curDistrict = topDistrict(current.records);
  const newDistrict = topDistrict(incoming.records);
  if (curDistrict && newDistrict && curDistrict !== newDistrict) {
    warnings.push(`تنبيه: أغلب سجلات الملف الجديد من «${newDistrict}» بينما الحالي من «${curDistrict}» — قد يكون ملف منطقة أخرى.`);
  }
  if (current.records.length > 0 && incoming.records.length < current.records.length * 0.5) {
    warnings.push(`تنبيه: عدد سجلات الملف الجديد (${incoming.records.length}) أقل من نصف الحالي (${current.records.length}).`);
  }
  return warnings;
}


export interface SupplementaryRow {
  accountId: string; meterId: string; customerName?: string;
  nationalId: string; mobile: string; birthDate: string;
  lat: number | null; lng: number | null; corrected?: boolean;
}
export interface SupplementarySummary {
  total: number; matched: number; filled: number; notInCustomers: number;
  /** Matched by unique person name (no account/meter match). */
  matchedByName: number;
  /** Same name on multiple customers: NOT applied, needs his eye. */
  ambiguousNames: Array<{ name: string; candidates: number }>;
  conflicts: Array<{ key: string; field: string }>;
}

/** Arabic name normalization for matching: unify alef/ya/ta forms,
 *  strip diacritics/tatweel and extra spaces. */
export function normalizePersonName(name: string): string {
  return norm(name)
    .replace(/[ً-ٰٟ]/g, '')
    .replace(/ـ/g, '')
    .replace(/[إأآا]/g, 'ا')
    .replace(/ى/g, 'ي')
    .replace(/ة/g, 'ه')
    .replace(/ؤ/g, 'و')
    .replace(/ئ/g, 'ي')
    .replace(/\s+/g, ' ')
    .trim()
    .toLowerCase();
}

/**
 * Bulk-edit one column for a large filtered selection (Youssef
 * 2026-12-18): e.g. set the district of every selected record to
 * one district. Street edits stay manual-protected afterwards.
 */
export type BulkEditableField =
  | 'district' | 'street' | 'branch' | 'meterStatus'
  | 'waterSaStatus' | 'sewerSaStatus' | 'customerClass' | 'smartMeter';

export function bulkEditCustomerRecords(
  records: CustomerRecord[],
  selectedKeys: Set<string>,
  field: BulkEditableField,
  value: string
): { records: CustomerRecord[]; changed: number } {
  let changed = 0;
  const next = records.map((r) => {
    if (!selectedKeys.has(r.key) || r[field] === value) return r;
    changed += 1;
    return {
      ...r,
      [field]: value,
      ...(field === 'street' ? { streetManual: true } : {}),
      ...(field === 'district' ? { districtManual: true } : {}),
      updatedAt: new Date().toISOString(),
    };
  });
  return { records: changed ? next : records, changed };
}

/**
 * Edit SEVERAL columns for the selected rows in one pass (Youssef
 * 2026-12-18: select 20/100 rows and change district AND street AND
 * any other columns together, not one column at a time).
 */
export function bulkEditCustomerRecordsMulti(
  records: CustomerRecord[],
  selectedKeys: Set<string>,
  updates: Partial<Record<BulkEditableField, string>>
): { records: CustomerRecord[]; changed: number; changedFields: BulkEditableField[] } {
  const entries = (Object.entries(updates) as Array<[BulkEditableField, string]>)
    .filter(([, v]) => typeof v === 'string' && v.trim() !== '')
    .map(([f, v]) => [f, v.trim()] as [BulkEditableField, string]);
  if (!entries.length || !selectedKeys.size) return { records, changed: 0, changedFields: [] };
  let changed = 0;
  const now = new Date().toISOString();
  const next = records.map((r) => {
    if (!selectedKeys.has(r.key)) return r;
    const patch: Partial<CustomerRecord> = {};
    for (const [field, value] of entries) {
      if (r[field] !== value) (patch as Record<string, string>)[field] = value;
    }
    if (!Object.keys(patch).length) return r;
    changed += 1;
    return {
      ...r,
      ...patch,
      ...(patch.street !== undefined ? { streetManual: true } : {}),
      ...(patch.district !== undefined ? { districtManual: true } : {}),
      updatedAt: now,
    };
  });
  return {
    records: changed ? next : records,
    changed,
    changedFields: entries.map(([f]) => f),
  };
}

const SUPP_HEADERS: Record<string, string[]> = {
  accountId: ['رقم الحساب', 'account id', 'account', 'customer info', 'رقم الحساب من customer info'],
  meterId: ['رقم الساعة الجديد', 'الساعة الجديدة', 'رقم الساعة', 'رقم العداد', 'meter', 'meter id', 'meterid'],
  oldMeterId: ['رقم الساعة القديم'],
  nationalId: ['رقم بطاقة الأحوال', 'رقم بطاقة الاحوال', 'رقم البطاقة', 'رقم الهوية', 'الهوية', 'national id', 'id number', 'الآي دي'],
  mobile: ['رقم الهاتف الأول', 'رقم الهاتف الاول', 'رقم الهاتف', 'رقم الجوال', 'الجوال', 'mobile', 'phone'],
  birthDate: ['تاريخ الميلاد', 'الميلاد', 'birth date', 'date of birth', 'dob'],
  customerName: ['اسم العميل', 'اسم المشترك', 'الاسم', 'customer name', 'name'],
  x: ['x', 'إحداثيات x', 'احداثيات x', 'خط العرض', 'latitude', 'lat'],
  y: ['y', 'إحداثيات y', 'احداثيات y', 'خط الطول', 'longitude', 'lng'],
};

/** Supplementary files (Arabic/English varied headers, e.g. GIZA sheets). */
export function parseSupplementaryRows(rows: unknown[][]): SupplementaryRow[] {
  let headerIdx = -1;
  const cols: Record<string, number> = {};
  for (let i = 0; i < Math.min(rows.length, 30); i++) {
    const cells = Array.from(rows[i] || [], (c) => norm(c).toLowerCase());
    const found: Record<string, number> = {};
    for (const [field, names] of Object.entries(SUPP_HEADERS)) {
      const idx = cells.findIndex((c) => names.includes(c));
      if (idx >= 0) found[field] = idx;
    }
    if ((found.accountId !== undefined || found.meterId !== undefined || found.customerName !== undefined) &&
        (found.nationalId !== undefined || found.mobile !== undefined || found.birthDate !== undefined || found.x !== undefined)) {
      headerIdx = i;
      Object.assign(cols, found);
      break;
    }
  }
  if (headerIdx < 0) throw new Error('لم أجد أعمدة مطابقة (حساب/عداد + هوية/جوال/ميلاد/إحداثيات) في الملف التكميلي.');
  const out: SupplementaryRow[] = [];
  for (let r = headerIdx + 1; r < rows.length; r++) {
    const row = rows[r] || [];
    const get = (f: string) => (cols[f] !== undefined ? norm(row[cols[f]]) : '');
    const accountId = get('accountId').replace(/\.0$/, '');
    const meterId = get('meterId') || get('oldMeterId');
    const customerName = get('customerName');
    if (!accountId && !meterId && !customerName) continue;
    const lat = Number(get('x'));
    const lng = Number(get('y'));
    out.push({
      accountId, meterId, customerName,
      nationalId: get('nationalId'), mobile: get('mobile'), birthDate: get('birthDate'),
      // X/Y may be reversed: normalize into Saudi when swapped.
      ...(Number.isFinite(lat) && Number.isFinite(lng) && lat !== 0 && lng !== 0
        ? (() => { const n = normalizeSaudiCoords(lat, lng); return { lat: n.lat, lng: n.lng, corrected: n.corrected }; })()
        : { lat: null, lng: null, corrected: false }),
    });
  }
  return out;
}

/**
 * Fill only missing identity/coordinate data, matched by account or
 * meter. Existing values (especially manual) are never overwritten;
 * differing values are reported as conflicts for review.
 */
export function applySupplementaryImport(
  records: CustomerRecord[],
  rows: SupplementaryRow[]
): { records: CustomerRecord[]; summary: SupplementarySummary } {
  const byAccount = new Map(records.filter((r) => r.accountId).map((r) => [r.accountId.replace(/^0+(?=\d)/, ''), r]));
  const byMeter = new Map<string, CustomerRecord[]>();
  for (const r of records) {
    if (!r.meterId) continue;
    const list = byMeter.get(r.meterId) || [];
    list.push(r);
    byMeter.set(r.meterId, list);
  }
  const byName = new Map<string, CustomerRecord[]>();
  for (const r of records) {
    const key = normalizePersonName(r.customerName);
    if (!key) continue;
    const list = byName.get(key) || [];
    list.push(r);
    byName.set(key, list);
  }
  const summary: SupplementarySummary = {
    total: rows.length, matched: 0, filled: 0, notInCustomers: 0,
    matchedByName: 0, ambiguousNames: [], conflicts: [],
  };
  const updates = new Map<string, CustomerRecord>();
  for (const row of rows) {
    let targets = (row.accountId && byAccount.get(row.accountId.replace(/^0+(?=\d)/, '')))
      ? [byAccount.get(row.accountId.replace(/^0+(?=\d)/, ''))!]
      : (byMeter.get(row.meterId) || []);
    if (targets.length === 0 && row.customerName) {
      // Match by person name too (Youssef 2026-12-18): pull ID/mobile
      // beside the name — but only when the name is UNIQUE. Similar
      // names are never guessed; they go to his review list.
      const candidates = byName.get(normalizePersonName(row.customerName)) || [];
      if (candidates.length === 1) {
        targets = candidates;
        summary.matchedByName += 1;
      } else if (candidates.length > 1) {
        summary.ambiguousNames.push({ name: row.customerName, candidates: candidates.length });
        continue;
      }
    }
    if (targets.length === 0) { summary.notInCustomers += 1; continue; }
    summary.matched += 1;
    for (const t of targets) {
      const cur = updates.get(t.key) || t;
      const next = { ...cur };
      let filledHere = false;
      for (const field of ['nationalId', 'mobile', 'birthDate'] as const) {
        const incoming = row[field];
        if (!incoming) continue;
        if (!cur[field]) { next[field] = incoming; filledHere = true; }
        else if (cur[field] !== incoming) summary.conflicts.push({ key: t.key, field });
      }
      if (row.lat !== null && row.lng !== null) {
        if (!cur.coords) { next.coords = { lat: row.lat, lng: row.lng, source: 'import', ...(row.corrected ? { corrected: true } : {}) }; filledHere = true; }
        else if (cur.coords.source === 'manual' &&
                 (Math.abs(cur.coords.lat - row.lat) > 1e-6 || Math.abs(cur.coords.lng - row.lng) > 1e-6)) {
          summary.conflicts.push({ key: t.key, field: 'coords' });
        }
      }
      if (filledHere) { updates.set(t.key, next); summary.filled += 1; }
    }
  }
  return { records: records.map((r) => updates.get(r.key) || r), summary };
}


/** بيانات مكتملة: حساب واسم وعداد وحي وشارع وإحداثيات وجوال وهوية وميلاد. */
export function isCustomerDataComplete(r: CustomerRecord): boolean {
  return Boolean(
    r.accountId?.trim() && r.customerName?.trim() && r.meterId?.trim() &&
    r.district?.trim() && r.street?.trim() && r.coords &&
    r.mobile?.trim() && r.nationalId?.trim() && r.birthDate?.trim()
  );
}

export interface CustomerExportGroup {
  id: string;
  label: string;
  records: CustomerRecord[];
}

/** One-click Excel export groups (Youssef 2026-12-18): meter ON/OFF,
 *  water Active or not, sewer Active or not, complete/incomplete data. */
export function customerExportGroups(records: CustomerRecord[]): CustomerExportGroup[] {
  const isActive = (v: string) => (v || '').trim().toLowerCase() === 'active';
  const meterIs = (v: string) => (r: CustomerRecord) =>
    (r.meterStatus || '').trim().toUpperCase() === v;
  return [
    { id: 'meter-on', label: 'عدادات ON', records: records.filter(meterIs('ON')) },
    { id: 'meter-off', label: 'عدادات OFF', records: records.filter(meterIs('OFF')) },
    { id: 'water-active', label: 'مياه Active', records: records.filter((r) => isActive(r.waterSaStatus)) },
    { id: 'water-not-active', label: 'مياه غير Active', records: records.filter((r) => !isActive(r.waterSaStatus)) },
    { id: 'sewer-active', label: 'صرف Active', records: records.filter((r) => isActive(r.sewerSaStatus)) },
    { id: 'sewer-not-active', label: 'صرف غير Active', records: records.filter((r) => !isActive(r.sewerSaStatus)) },
    { id: 'complete', label: 'بيانات مكتملة', records: records.filter(isCustomerDataComplete) },
    { id: 'incomplete', label: 'بيانات غير مكتملة', records: records.filter((r) => !isCustomerDataComplete(r)) },
  ];
}

export function identityCompleteness(records: CustomerRecord[]): { total: number; nationalId: number; mobile: number; birthDate: number; complete: number } {
  return {
    total: records.length,
    nationalId: records.filter((r) => r.nationalId).length,
    mobile: records.filter((r) => r.mobile).length,
    birthDate: records.filter((r) => r.birthDate).length,
    complete: records.filter((r) => r.nationalId && r.mobile && r.birthDate).length,
  };
}


export interface MeterReading { meterId: string; date: string; value: number }
export interface ReadingAnalysis {
  meterId: string;
  readings: Array<{ date: string; value: number }>;
  totalConsumption: number;
  consumed: boolean;
  anomalies: string[];
}

/** Readings file: meter + reading + date columns (Arabic/English varied). */
export function parseReadingRows(rows: unknown[][]): { readings: MeterReading[]; invalid: number } {
  let headerIdx = -1, meterCol = -1, valueCol = -1, dateCol = -1;
  for (let i = 0; i < Math.min(rows.length, 20); i++) {
    const cells = Array.from(rows[i] || [], (c) => norm(c).toLowerCase());
    const find = (names: string[]) => cells.findIndex((c) => names.includes(c));
    const m = find(['meter', 'meter id', 'meterid', 'رقم العداد', 'رقم الساعة', 'العداد']);
    const v = find(['reading', 'meter reading', 'القراءة', 'قراءة العداد', 'قراءة']);
    const d = find(['date', 'reading date', 'التاريخ', 'تاريخ القراءة', 'يوم']);
    if (m >= 0 && v >= 0 && d >= 0) { headerIdx = i; meterCol = m; valueCol = v; dateCol = d; break; }
  }
  if (headerIdx < 0) throw new Error('لم أجد أعمدة رقم العداد والقراءة والتاريخ في ملف القراءات.');
  const readings: MeterReading[] = [];
  let invalid = 0;
  for (let r = headerIdx + 1; r < rows.length; r++) {
    const row = rows[r] || [];
    const meterId = norm(row[meterCol]);
    if (!meterId) continue;
    const value = Number(norm(row[valueCol]).replace(/,/g, ''));
    const rawDate = row[dateCol];
    const date = rawDate instanceof Date ? rawDate.toISOString().slice(0, 10) : norm(rawDate).slice(0, 10);
    if (!Number.isFinite(value) || parseLooseDate(date) === null) { invalid += 1; continue; }
    readings.push({ meterId, date, value });
  }
  return { readings, invalid };
}

export function analyzeMeterReadings(readings: Array<{ date: string; value: number }>): Omit<ReadingAnalysis, 'meterId'> {
  const sorted = [...readings].sort((a, b) => (parseLooseDate(a.date) ?? 0) - (parseLooseDate(b.date) ?? 0));
  const anomalies: string[] = [];
  let total = 0;
  const intervals: number[] = [];
  for (let i = 1; i < sorted.length; i++) {
    const diff = sorted[i].value - sorted[i - 1].value;
    if (diff < 0) anomalies.push(`قراءة راجعة في ${sorted[i].date}: ${sorted[i - 1].value} ← ${sorted[i].value}`);
    else { total += diff; intervals.push(diff); }
  }
  const positive = intervals.filter((n) => n > 0).sort((a, b) => a - b);
  const median = positive.length ? positive[Math.floor(positive.length / 2)] : 0;
  for (const diff of intervals) {
    if (median > 0 && diff > Math.max(median * 5, median + 50)) {
      anomalies.push(`استهلاك شاذ بين قراءتين: ${diff} (المعتاد ~${median})`);
      break;
    }
  }
  return { readings: sorted, totalConsumption: total, consumed: total > 0, anomalies };
}

/**
 * Apply a readings file to EXISTING meters only (Youssef's rule):
 * records are added only from Customer Info / GIZA files; readings for
 * unknown meters are reported, never created.
 */
export function applyReadingsImport(
  records: CustomerRecord[],
  existing: Record<string, Array<{ date: string; value: number }>>,
  incoming: MeterReading[],
  invalid = 0
): {
  readings: Record<string, Array<{ date: string; value: number }>>;
  summary: { total: number; matchedMeters: number; unmatchedMeters: number; invalid: number; consumed: number; notConsumed: number; anomalies: number };
  analyses: ReadingAnalysis[];
} {
  const knownMeters = new Set(records.map((r) => r.meterId).filter(Boolean));
  const byMeter = new Map<string, MeterReading[]>();
  for (const r of incoming) {
    const list = byMeter.get(r.meterId) || [];
    list.push(r);
    byMeter.set(r.meterId, list);
  }
  const next: Record<string, Array<{ date: string; value: number }>> = { ...existing };
  const analyses: ReadingAnalysis[] = [];
  let matched = 0, unmatched = 0, consumed = 0, notConsumed = 0, anomalyCount = 0;
  for (const [meterId, list] of byMeter) {
    if (!knownMeters.has(meterId)) { unmatched += 1; continue; }
    matched += 1;
    const merged = new Map<string, number>();
    for (const r of next[meterId] || []) merged.set(r.date, r.value);
    for (const r of list) merged.set(r.date, r.value);
    const all = [...merged.entries()].map(([date, value]) => ({ date, value }));
    next[meterId] = all;
    const analysis = { meterId, ...analyzeMeterReadings(all) };
    analyses.push(analysis);
    if (analysis.consumed) consumed += 1; else notConsumed += 1;
    anomalyCount += analysis.anomalies.length;
  }
  return {
    readings: next,
    summary: { total: incoming.length + invalid, matchedMeters: matched, unmatchedMeters: unmatched, invalid, consumed, notConsumed, anomalies: anomalyCount },
    analyses,
  };
}

/* ------------------------------------------------------------------ */
/* أي Excel بأي تصميم (طلب يوسف 2026-12-18 16:57): يكتشف الأعمدة    */
/* من العناوين العربية/الإنجليزية أو من شكل القيم، ويطبّق البيانات  */
/* على الموجود (مطابقة بالحساب ثم العداد ثم الاسم الفريد) دون الكتابة */
/* فوق الصور/اليدوي، ويضيف الجديد فقط إن فيه حساب أو عداد.            */
/* ------------------------------------------------------------------ */

export type GenericCustomerField =
  | 'accountId' | 'meterId' | 'customerName' | 'district' | 'street' | 'branch'
  | 'meterStatus' | 'waterSaStatus' | 'sewerSaStatus' | 'customerClass' | 'premiseType'
  | 'smartMeter' | 'currentBalance' | 'dueAmount' | 'dailyAverage'
  | 'lastMeterRead' | 'lastMeterReadDate' | 'nationalId' | 'mobile' | 'birthDate'
  | 'latitude' | 'longitude';

export const GENERIC_FIELD_LABELS_AR: Record<GenericCustomerField, string> = {
  accountId: 'رقم الحساب', meterId: 'رقم العداد', customerName: 'الاسم', district: 'الحي',
  street: 'الشارع', branch: 'الفرع', meterStatus: 'حالة العداد', waterSaStatus: 'حالة المياه',
  sewerSaStatus: 'حالة الصرف', customerClass: 'الفئة', premiseType: 'نوع العقار',
  smartMeter: 'عداد ذكي', currentBalance: 'الرصيد', dueAmount: 'المستحق',
  dailyAverage: 'المتوسط اليومي', lastMeterRead: 'آخر قراءة', lastMeterReadDate: 'تاريخ القراءة',
  nationalId: 'الهوية', mobile: 'الجوال', birthDate: 'تاريخ الميلاد',
  latitude: 'خط العرض', longitude: 'خط الطول',
};

const GENERIC_SYNONYMS: Record<GenericCustomerField, string[]> = {
  accountId: ['account id', 'account', 'account number', 'رقم الحساب', 'الحساب', 'رقم حساب', 'رقم الاشتراك', 'الاشتراك', 'customer info'],
  meterId: ['meter id', 'meter', 'meter number', 'meter no', 'رقم العداد', 'العداد', 'رقم الساعة', 'الساعة الجديدة', 'رقم الساعة الجديد', 'عداد'],
  customerName: ['customer name', 'name', 'subscriber', 'اسم العميل', 'اسم المشترك', 'الاسم', 'المشترك', 'العميل', 'صاحب الحساب'],
  district: ['district', 'neighborhood', 'neighbourhood', 'الحي', 'حي', 'المنطقة', 'اسم الحي'],
  street: ['street', 'road', 'الشارع', 'شارع', 'الطريق', 'اسم الشارع'],
  branch: ['branch', 'الفرع', 'فرع'],
  meterStatus: ['meter status', 'حالة العداد', 'حالة الساعة', 'on/off', 'on off'],
  waterSaStatus: ['water status', 'water sa status', 'حالة المياه', 'حالة الماء', 'حالة خدمة المياه'],
  sewerSaStatus: ['sewer status', 'sewer sa status', 'حالة الصرف', 'حالة خدمة الصرف'],
  customerClass: ['class', 'customer class', 'الفئة', 'فئة العميل', 'نوع العميل'],
  premiseType: ['premise type', 'premise', 'نوع العقار', 'نوع المنشأة'],
  smartMeter: ['smart', 'smart meter', 'عداد ذكي', 'الذكي', 'ذكي'],
  currentBalance: ['balance', 'current balance', 'الرصيد', 'رصيد', 'الرصيد الحالي'],
  dueAmount: ['due', 'due amount', 'amount due', 'المستحق', 'المبلغ المستحق', 'المديونية', 'الدين'],
  dailyAverage: ['daily average', 'avg daily', 'المتوسط اليومي', 'متوسط الاستهلاك', 'المعدل اليومي'],
  lastMeterRead: ['last read', 'last reading', 'last meter read', 'آخر قراءة', 'القراءة', 'قراءة العداد'],
  lastMeterReadDate: ['last read date', 'reading date', 'تاريخ القراءة', 'تاريخ آخر قراءة'],
  nationalId: ['national id', 'id number', 'رقم الهوية', 'الهوية', 'رقم البطاقة', 'بطاقة الأحوال', 'رقم الأحوال'],
  mobile: ['mobile', 'phone', 'رقم الجوال', 'الجوال', 'رقم الهاتف', 'الهاتف', 'رقم الموبايل'],
  birthDate: ['birth date', 'date of birth', 'dob', 'تاريخ الميلاد', 'الميلاد'],
  latitude: ['latitude', 'lat', 'خط العرض', 'العرض', 'x'],
  longitude: ['longitude', 'lng', 'lon', 'خط الطول', 'الطول', 'y'],
};

const normHeader = (v: unknown): string =>
  String(v ?? '').trim().toLowerCase().replace(/[_\-./()]+/g, ' ').replace(/\s+/g, ' ')
    .replace(/[إأآ]/g, 'ا').replace(/ة/g, 'ه').replace(/ى/g, 'ي');
const normCell = (v: unknown): string => String(v ?? '').trim().replace(/\.0$/, '');
const digitsOf = (v: string): string => v.replace(/\D/g, '');

export interface GenericMapping {
  headerRow: number;
  columns: Partial<Record<GenericCustomerField, number>>;
  headers: string[];
  /** field -> how it was found: header name or value shape. */
  source: Partial<Record<GenericCustomerField, 'header' | 'values'>>;
}

function inferFieldFromValues(samples: string[], taken: Set<GenericCustomerField>): GenericCustomerField | null {
  const vals = samples.filter(Boolean);
  if (vals.length < 2) return null;
  const ratio = (fn: (v: string) => boolean) => vals.filter(fn).length / vals.length;
  const candidates: Array<[GenericCustomerField, number]> = [
    ['meterId', ratio((v) => /^\d{8}$/.test(digitsOf(v)) && digitsOf(v) === v.replace(/\s/g, ''))],
    ['mobile', ratio((v) => /^(?:966|0)?5\d{8}$/.test(digitsOf(v)))],
    ['nationalId', ratio((v) => /^[12]\d{9}$/.test(digitsOf(v)))],
    ['meterStatus', ratio((v) => /^(on|off)$/i.test(v))],
    ['waterSaStatus', ratio((v) => /^(active|pending|stopped|canceled|cancelled|closed|نشط|موقوف|ملغي|مغلق)/i.test(v))],
    ['latitude', ratio((v) => { const n = Number(v); return Number.isFinite(n) && n >= 16 && n <= 32.5 && /\./.test(v); })],
    ['longitude', ratio((v) => { const n = Number(v); return Number.isFinite(n) && n >= 34.5 && n <= 55.7 && /\./.test(v); })],
  ];
  candidates.sort((a, b) => b[1] - a[1]);
  const [field, score] = candidates[0];
  return score >= 0.7 && !taken.has(field) ? field : null;
}

/** Detect the header row + column mapping of any-design Excel rows. */
export function detectGenericCustomerMapping(rows: unknown[][]): GenericMapping | null {
  let best: GenericMapping | null = null;
  let bestScore = 0;
  const limit = Math.min(rows.length, 30);
  for (let i = 0; i < limit; i++) {
    const cells = (rows[i] || []).map((c) => normHeader(c));
    if (cells.filter(Boolean).length < 2) continue;
    const columns: Partial<Record<GenericCustomerField, number>> = {};
    const source: GenericMapping['source'] = {};
    (Object.keys(GENERIC_SYNONYMS) as GenericCustomerField[]).forEach((field) => {
      const syns = GENERIC_SYNONYMS[field].map(normHeader);
      let idx = cells.findIndex((c) => c && syns.includes(c));
      if (idx < 0) idx = cells.findIndex((c) => c && syns.some((s) => s.length >= 4 && c.includes(s)));
      if (idx >= 0 && !Object.values(columns).includes(idx)) {
        columns[field] = idx;
        source[field] = 'header';
      }
    });
    const identity = columns.accountId !== undefined || columns.meterId !== undefined || columns.customerName !== undefined;
    const score = Object.keys(columns).length + (identity ? 3 : 0);
    if (score > bestScore && Object.keys(columns).length >= 2 && identity) {
      bestScore = score;
      best = { headerRow: i, columns, headers: (rows[i] || []).map((c) => String(c ?? '')), source };
    }
  }
  if (!best) return null;
  // Fill unmapped columns from value shapes (e.g. header «كود» over 8-digit meters).
  const taken = new Set(Object.keys(best.columns) as GenericCustomerField[]);
  const usedIdx = new Set(Object.values(best.columns));
  const width = Math.max(...rows.slice(best.headerRow, best.headerRow + 60).map((r) => (r || []).length), 0);
  for (let col = 0; col < width; col++) {
    if (usedIdx.has(col)) continue;
    const samples = rows.slice(best.headerRow + 1, best.headerRow + 61).map((r) => normCell((r || [])[col]));
    const field = inferFieldFromValues(samples, taken);
    if (field) {
      best.columns[field] = col;
      best.source[field] = 'values';
      taken.add(field);
      usedIdx.add(col);
    }
  }
  return best;
}

export interface GenericCustomerRow {
  values: Partial<Record<GenericCustomerField, string>>;
  raw: Record<string, string>;
}

export function parseGenericCustomerRows(rows: unknown[][], mapping?: GenericMapping): { mapping: GenericMapping; rows: GenericCustomerRow[] } {
  const map = mapping ?? detectGenericCustomerMapping(rows);
  if (!map) throw new Error('لم أتعرف على أعمدة هذا الملف (لا حساب/عداد/اسم واضح). جرّب ملفًا فيه عناوين أو أرقام عدادات.');
  const out: GenericCustomerRow[] = [];
  for (let r = map.headerRow + 1; r < rows.length; r++) {
    const row = rows[r] || [];
    const values: GenericCustomerRow['values'] = {};
    (Object.entries(map.columns) as Array<[GenericCustomerField, number]>).forEach(([field, idx]) => {
      const v = normCell(row[idx]);
      if (v) values[field] = v;
    });
    if (!values.accountId && !values.meterId && !values.customerName) continue;
    const raw: Record<string, string> = {};
    map.headers.forEach((h, idx) => { const v = normCell(row[idx]); if (h && v) raw[h] = v; });
    out.push({ values, raw });
  }
  return { mapping: map, rows: out };
}

const numOrNull = (v: string | undefined): number | null => {
  if (!v) return null;
  const n = Number(v.replace(/,/g, ''));
  return Number.isFinite(n) ? n : null;
};

export interface GenericApplySummary {
  total: number; matched: number; matchedByName: number; added: number;
  updated: number; filled: number; conflicts: number; skipped: number;
  ambiguousNames: Array<{ name: string; candidates: number }>;
}

/**
 * Apply any-design rows onto existing customers: match account → meter
 * → unique name. Non-manual fields update when the file has a value;
 * identity/street/district/coords only fill gaps (manual never
 * overwritten); photos untouched. New record only with account/meter.
 */
export function applyGenericCustomerImport(
  existing: CustomerRecord[],
  incoming: GenericCustomerRow[],
  nowIso = new Date().toISOString(),
): { records: CustomerRecord[]; summary: GenericApplySummary } {
  const records = existing.map((r) => ({ ...r, raw: { ...r.raw }, photos: { ...r.photos } }));
  const accountKey = (v: string) => digitsOf(v).replace(/^0+/, '') || v.trim().toLowerCase();
  const byAccount = new Map<string, CustomerRecord>();
  const byMeter = new Map<string, CustomerRecord>();
  const byName = new Map<string, CustomerRecord[]>();
  records.forEach((r) => {
    if (r.accountId) byAccount.set(accountKey(r.accountId), r);
    if (r.meterId) byMeter.set(digitsOf(r.meterId), r);
    const n = normalizePersonName(r.customerName || '');
    if (n) byName.set(n, [...(byName.get(n) ?? []), r]);
  });
  const summary: GenericApplySummary = { total: incoming.length, matched: 0, matchedByName: 0, added: 0, updated: 0, filled: 0, conflicts: 0, skipped: 0, ambiguousNames: [] };
  const ambiguousSeen = new Set<string>();

  for (const row of incoming) {
    const v = row.values;
    let target: CustomerRecord | undefined;
    let byNameMatch = false;
    if (v.accountId) target = byAccount.get(accountKey(v.accountId));
    if (!target && v.meterId) target = byMeter.get(digitsOf(v.meterId));
    if (!target && v.customerName) {
      const cands = byName.get(normalizePersonName(v.customerName)) ?? [];
      if (cands.length === 1) { target = cands[0]; byNameMatch = true; }
      else if (cands.length > 1 && !ambiguousSeen.has(v.customerName)) {
        ambiguousSeen.add(v.customerName);
        summary.ambiguousNames.push({ name: v.customerName, candidates: cands.length });
      }
    }
    if (!target) {
      if (!v.accountId && !v.meterId) { summary.skipped++; continue; }
      target = {
        key: v.accountId || `meter:${digitsOf(v.meterId || '')}`,
        accountId: v.accountId || '', customerName: v.customerName || '', street: v.street || '',
        branch: v.branch || '', district: v.district || '', customerClass: v.customerClass || '',
        premiseType: v.premiseType || '', meterId: v.meterId || '', meterStatus: v.meterStatus || '',
        lastMeterRead: v.lastMeterRead || '', lastMeterReadDate: v.lastMeterReadDate || '',
        dailyAverage: numOrNull(v.dailyAverage), noOfWaterSa: null,
        waterSaStatus: v.waterSaStatus || '', waterSaClass: '', noOfSewerSa: null,
        sewerSaStatus: v.sewerSaStatus || '', sewerSaClass: '', smartMeter: v.smartMeter || '',
        currentBalance: numOrNull(v.currentBalance), dueAmount: numOrNull(v.dueAmount),
        lastMeterChangeDate: '', activeHighBillComplaint: '', paymentArrangement: '',
        raw: { ...row.raw }, photos: {}, coords: null,
        nationalId: v.nationalId || '', mobile: v.mobile || '', birthDate: v.birthDate || '',
        updatedAt: nowIso,
      };
      const lat = numOrNull(v.latitude); const lng = numOrNull(v.longitude);
      if (lat !== null && lng !== null) {
        const n = normalizeSaudiCoords(lat, lng);
        if (n) target.coords = { lat: n.lat, lng: n.lng, source: 'import', updatedAt: nowIso, corrected: n.corrected };
      }
      records.push(target);
      if (target.accountId) byAccount.set(accountKey(target.accountId), target);
      if (target.meterId) byMeter.set(digitsOf(target.meterId), target);
      summary.added++;
      continue;
    }
    summary.matched++;
    if (byNameMatch) summary.matchedByName++;
    let changed = false;
    let filledGap = false;
    const setField = (field: 'meterStatus' | 'waterSaStatus' | 'sewerSaStatus' | 'customerClass' | 'premiseType' | 'smartMeter' | 'branch' | 'lastMeterRead' | 'lastMeterReadDate', value?: string) => {
      if (value && target![field] !== value) { target![field] = value; changed = true; }
    };
    setField('meterStatus', v.meterStatus); setField('waterSaStatus', v.waterSaStatus);
    setField('sewerSaStatus', v.sewerSaStatus); setField('customerClass', v.customerClass);
    setField('premiseType', v.premiseType); setField('smartMeter', v.smartMeter);
    setField('branch', v.branch); setField('lastMeterRead', v.lastMeterRead);
    setField('lastMeterReadDate', v.lastMeterReadDate);
    const setNum = (field: 'currentBalance' | 'dueAmount' | 'dailyAverage', value?: string) => {
      const n = numOrNull(value);
      if (n !== null && target![field] !== n) { target![field] = n; changed = true; }
    };
    setNum('currentBalance', v.currentBalance); setNum('dueAmount', v.dueAmount); setNum('dailyAverage', v.dailyAverage);
    if (v.customerName && !target.customerName) { target.customerName = v.customerName; filledGap = true; }
    if (v.accountId && !target.accountId) { target.accountId = v.accountId; filledGap = true; }
    if (v.meterId && !target.meterId) { target.meterId = v.meterId; filledGap = true; }
    else if (v.meterId && target.meterId && digitsOf(v.meterId) !== digitsOf(target.meterId)) summary.conflicts++;
    if (v.street && !target.streetManual && !target.street) { target.street = v.street; filledGap = true; }
    if (v.district && !target.districtManual && !target.district) { target.district = v.district; filledGap = true; }
    (['nationalId', 'mobile', 'birthDate'] as const).forEach((f) => {
      if (v[f] && !target![f]) { target![f] = v[f]; filledGap = true; }
      else if (v[f] && target![f] && digitsOf(v[f]!) !== digitsOf(target![f]!)) summary.conflicts++;
    });
    const lat = numOrNull(v.latitude); const lng = numOrNull(v.longitude);
    if (lat !== null && lng !== null && target.coords?.source !== 'manual') {
      const n = normalizeSaudiCoords(lat, lng);
      if (n && (!target.coords || Math.abs(target.coords.lat - n.lat) > 1e-6 || Math.abs(target.coords.lng - n.lng) > 1e-6)) {
        if (!target.coords) filledGap = true; else changed = true;
        target.coords = { lat: n.lat, lng: n.lng, source: 'import', updatedAt: nowIso, corrected: n.corrected };
      }
    }
    Object.entries(row.raw).forEach(([k, val]) => { if (target!.raw[k] !== val) target!.raw[k] = val; });
    if (changed || filledGap) target.updatedAt = nowIso;
    if (changed) summary.updated++;
    if (filledGap) summary.filled++;
  }
  return { records, summary };
}

/** Canceled/Closed archive (audit 17:13): hidden by default in the
 *  customer table, shown on demand. A record is archived when its
 *  water subscription is Canceled/Closed, or its sewer subscription
 *  is Canceled/Closed while water is not Active/Pending — an Active
 *  water customer with a closed sewer line stays visible. */
export function isArchivedCustomer(r: CustomerRecord): boolean {
  const w = r.waterSaStatus.trim().toLowerCase();
  const sw = r.sewerSaStatus.trim().toLowerCase();
  const dead = (v: string) => v === 'canceled' || v === 'cancelled' || v === 'closed';
  if (dead(w)) return true;
  return dead(sw) && w !== 'active' && !w.includes('pending');
}

export function customersWithoutMobile(records: CustomerRecord[]): CustomerRecord[] {
  return records.filter((r) => !String(r.mobile ?? '').replace(/\D/g, ''));
}

export interface CustomerQuality {
  /** Composite 0-100. */
  percent: number;
  components: Array<{ labelAr: string; percent: number; weight: number }>;
}

/** Composite data-quality % shown in the customer template: basic
 *  fields, the three photos, coordinates, mobile/identity, and
 *  freedom from duplicate account/meter numbers. */
export function customerQualityScore(records: CustomerRecord[]): CustomerQuality {
  const n = records.length;
  const pct = (count: number, total: number) => (total ? Math.round((count / total) * 1000) / 10 : 0);
  if (!n) return { percent: 0, components: [] };
  const basicFields = records.reduce((sum, r) => sum + [
    r.accountId, r.customerName, r.meterId, r.district, r.street,
  ].filter((v) => String(v ?? '').trim()).length, 0);
  const photoCount = records.reduce((sum, r) =>
    sum + [r.photos?.meter, r.photos?.panel, r.photos?.location].filter(Boolean).length, 0);
  const dupKeys = new Set(duplicateCustomerGroups(records).flatMap((g) => g.records.map((r) => r.key)));
  const components = [
    { labelAr: 'الحقول الأساسية (حساب/اسم/عداد/حي/شارع)', percent: pct(basicFields, n * 5), weight: 35 },
    { labelAr: 'الصور الثلاث', percent: pct(photoCount, n * 3), weight: 20 },
    { labelAr: 'الإحداثيات', percent: pct(records.filter((r) => r.coords).length, n), weight: 15 },
    { labelAr: 'الجوال والهوية', percent: pct(records.reduce((sum, r) => sum + [r.mobile, r.nationalId].filter((v) => String(v ?? '').trim()).length, 0), n * 2), weight: 15 },
    { labelAr: 'بلا تكرار حساب/عداد', percent: pct(n - dupKeys.size, n), weight: 15 },
  ];
  const percent = Math.round(
    components.reduce((sum, c) => sum + c.percent * c.weight, 0) / 100 * 10
  ) / 10;
  return { percent, components };
}

export interface CustomerMonthlyAchievement {
  monthKey: string;
  photosAdded: number;
  coordsCorrected: number;
  /** Audit entries counted (the log is capped at 200 entries). */
  entriesCounted: number;
}

/** This month's field achievement from the edit log: photos added and
 *  coordinates corrected. Honest source: audit entries only — work
 *  done before audit wording existed is not invented. */
export function customerMonthlyAchievement(
  auditLog: CustomerInfoState['auditLog'],
  now: Date = new Date()
): CustomerMonthlyAchievement {
  const monthKey = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`;
  let photosAdded = 0;
  let coordsCorrected = 0;
  let entriesCounted = 0;
  for (const entry of auditLog ?? []) {
    const at = new Date(entry.at);
    if (Number.isNaN(at.getTime())) continue;
    const key = `${at.getFullYear()}-${String(at.getMonth() + 1).padStart(2, '0')}`;
    if (key !== monthKey) continue;
    entriesCounted += 1;
    if (/إضافة صورة|أُضيفت صورة/.test(entry.what)) photosAdded += 1;
    if (/تصحيح إحداثيات|تعديل إحداثي/.test(entry.what)) coordsCorrected += 1;
  }
  return { monthKey, photosAdded, coordsCorrected, entriesCounted };
}
