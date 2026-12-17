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
  const col = (name: string) => headers.findIndex((h) => h.toUpperCase() === name);
  const get = (row: unknown[], name: string) => {
    const i = col(name);
    return i >= 0 ? norm(row[i]) : '';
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
    let key = accountId || `meter:${meterId}` || `name:${customerName}`;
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
    });
  }
  return { records, headers: headers.filter(Boolean), executionDate, declaredTotal };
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
    duplicateMeterIds: 0, highBillComplaints: 0, paymentArrangements: 0,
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
  return ind;
}

/** Parse dd/mm/yyyy or ISO-ish dates; null when unknown (never invented). */
export function parseLooseDate(s: string): number | null {
  const t = norm(s);
  if (!t) return null;
  const m = t.match(/^(\d{1,2})[/-](\d{1,2})[/-](\d{4})/);
  if (m) {
    const d = Date.UTC(Number(m[3]), Number(m[2]) - 1, Number(m[1]));
    return Number.isNaN(d) ? null : d;
  }
  const parsed = Date.parse(t);
  return Number.isNaN(parsed) ? null : parsed;
}

export interface CustomerAlerts {
  staleRead30: CustomerRecord[];
  staleRead90: number;
  staleRead365: number;
  noReadDate: number;
  duplicateMeters: CustomerRecord[];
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
      if (age > 90 * day) stale90 += 1;
      if (age > 365 * day) stale365 += 1;
    }
  }
  return {
    staleRead30: stale30,
    staleRead90: stale90,
    staleRead365: stale365,
    noReadDate,
    duplicateMeters: records.filter((r) => r.meterId && (meterCounts.get(r.meterId) || 0) > 1),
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
  dailyAverageSpikes: Array<{ record: CustomerRecord; from: number; to: number }>;
  indicatorDelta: Array<{ labelAr: string; before: number; after: number }>;
}

export function diffCustomerRecords(prev: CustomerRecord[], next: CustomerRecord[]): CustomerDiff {
  const prevByKey = new Map(prev.map((r) => [r.key, r]));
  const nextByKey = new Map(next.map((r) => [r.key, r]));
  const diff: CustomerDiff = {
    added: next.filter((r) => !prevByKey.has(r.key)),
    removed: prev.filter((r) => !nextByKey.has(r.key) && !r.manual),
    waterTransitions: [], sewerTransitions: [], meterTransitions: [], meterReplaced: [],
    readingChanged: 0, readingStopped: [], balanceChanged: 0, dailyAverageSpikes: [],
    indicatorDelta: [],
  };
  for (const r of next) {
    const old = prevByKey.get(r.key);
    if (!old) continue;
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
    if (old.currentBalance !== r.currentBalance) diff.balanceChanged += 1;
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
export function mergeCustomerImport(
  current: CustomerRecord[],
  imported: CustomerRecord[]
): CustomerRecord[] {
  const currentByKey = new Map(current.map((r) => [r.key, r]));
  const merged = imported.map((r) => {
    const old = currentByKey.get(r.key);
    if (!old) return r;
    return {
      ...r,
      photos: { ...old.photos },
      // Manual edits to photo-adjacent identity fields survive when the
      // file leaves them blank.
      customerName: r.customerName || old.customerName,
      manual: old.manual,
    };
  });
  const importedKeys = new Set(imported.map((r) => r.key));
  for (const old of current) {
    if (old.manual && !importedKeys.has(old.key)) merged.push(old);
  }
  return merged;
}

export function filterCustomerRecords(
  records: CustomerRecord[],
  filters: { query?: string; district?: string; branch?: string; waterStatus?: string; meterStatus?: string; sewerStatus?: string }
): CustomerRecord[] {
  const q = (filters.query || '').trim().toLowerCase();
  return records.filter((r) => {
    if (filters.district && r.district !== filters.district) return false;
    if (filters.branch && r.branch !== filters.branch) return false;
    if (filters.waterStatus && r.waterSaStatus !== filters.waterStatus) return false;
    if (filters.sewerStatus && r.sewerSaStatus !== filters.sewerStatus) return false;
    if (filters.meterStatus && r.meterStatus !== filters.meterStatus) return false;
    if (!q) return true;
    // Instant search by meter/account/name, tolerant of leading zeros:
    // «37810012» finds account «0037810012» and vice versa.
    const stripZeros = (v: string) => v.replace(/^0+(?=\d)/, '');
    const qDigits = q.replace(/\D/g, '');
    const idMatch = (v: string) => {
      const lv = v.toLowerCase();
      if (lv.includes(q)) return true;
      if (!qDigits) return false;
      const vDigits = lv.replace(/\D/g, '');
      return stripZeros(vDigits).includes(stripZeros(qDigits));
    };
    if (idMatch(r.accountId) || idMatch(r.meterId)) return true;
    return [r.customerName, r.street, r.district, r.branch]
      .some((v) => v.toLowerCase().includes(q));
  });
}
