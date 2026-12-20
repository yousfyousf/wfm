/**
 * src/utils/syncIdentityAndDedupe.ts
 *
 * Unified login identity binding (operatorName + operatorPhone) and
 * strict data + date + ID deduplication across local actions, Excel imports,
 * background sync, cross-device delta merges, and server workspace storage.
 */

export interface AccountIdentityInput {
  operatorName?: unknown;
  operatorPhone?: unknown;
}

export interface ExactDedupClassification<T> {
  action: 'insert_new' | 'skip_exact_duplicate' | 'update_newer' | 'skip_stale';
  targetId?: string;
  matchedRecord?: T;
  reason?: string;
}

export function normalizeAccountName(raw?: unknown): string {
  if (typeof raw !== 'string') return '';
  return raw.replace(/\s+/g, ' ').trim().toLowerCase();
}

function normalizeDigitScript(value: string): string {
  return value
    .replace(/[٠-٩]/g, (d) => String(d.charCodeAt(0) - 0x0660))
    .replace(/[۰-۹]/g, (d) => String(d.charCodeAt(0) - 0x06f0));
}

export function normalizeAccountPhone(raw?: unknown): string {
  if (typeof raw !== 'string' && typeof raw !== 'number') return '';
  const digits = normalizeDigitScript(String(raw)).replace(/\D/g, '');
  if (digits.length < 7) return '';
  if (digits.startsWith('00966') && digits.length >= 14) {
    return `966${digits.slice(5)}`;
  }
  if (digits.startsWith('05') && digits.length === 10) {
    return `966${digits.slice(1)}`;
  }
  if (digits.startsWith('5') && digits.length === 9) {
    return `966${digits}`;
  }
  return digits;
}

export function buildCanonicalAccountKey(
  operatorName?: unknown,
  operatorPhone?: unknown
): string {
  const name = normalizeAccountName(operatorName);
  const phone = normalizeAccountPhone(operatorPhone);
  if (!name || name === normalizeAccountName('مستخدم_عام') || !phone) {
    return '';
  }
  return `acct:${name}::${phone}`;
}

export function areIdentitiesStrictlyEqual(
  a: AccountIdentityInput,
  b: AccountIdentityInput
): boolean {
  const keyA = buildCanonicalAccountKey(a.operatorName, a.operatorPhone);
  const keyB = buildCanonicalAccountKey(b.operatorName, b.operatorPhone);
  if (!keyA || !keyB) return false;
  return keyA === keyB;
}

export interface AccountBoundFields {
  operatorName?: string;
  operatorPhone?: string;
  accountKey?: string;
  updatedByName?: string;
  updatedByPhone?: string;
}

export type AccountBoundRecord<T extends object> = T & AccountBoundFields;

function asDict(val: object): Record<string, unknown> {
  return val as Record<string, unknown>;
}

export function bindRecordToAccount<T extends object>(
  record: T,
  identity: { operatorName?: string; operatorPhone?: string },
  options?: { isUpdate?: boolean; overrideCreator?: boolean }
): AccountBoundRecord<T> {
  const cleanName = typeof identity.operatorName === 'string' ? identity.operatorName.trim() : '';
  const cleanPhone = typeof identity.operatorPhone === 'string' ? identity.operatorPhone.trim() : '';
  const accountKey = buildCanonicalAccountKey(cleanName, cleanPhone);
  const rec = asDict(record);

  const existingOpName =
    typeof rec.operatorName === 'string' ? rec.operatorName.trim() : '';
  const existingOpPhone =
    typeof rec.operatorPhone === 'string' ? rec.operatorPhone.trim() : '';

  const resolvedOpName =
    options?.overrideCreator && cleanName
      ? cleanName
      : existingOpName || cleanName || undefined;
  const resolvedOpPhone =
    options?.overrideCreator && cleanPhone
      ? cleanPhone
      : existingOpPhone || cleanPhone || undefined;

  return {
    ...record,
    ...(resolvedOpName ? { operatorName: resolvedOpName } : {}),
    ...(resolvedOpPhone ? { operatorPhone: resolvedOpPhone } : {}),
    ...(accountKey ? { accountKey } : {}),
    ...(options?.isUpdate && cleanName ? { updatedByName: cleanName } : {}),
    ...(options?.isUpdate && cleanPhone ? { updatedByPhone: cleanPhone } : {}),
  };
}

function normField(val: unknown): string {
  if (val === null || val === undefined) return '';
  return String(val).replace(/\s+/g, ' ').trim();
}

function normalizeImageToken(val: unknown): string {
  if (typeof val !== 'string') return '';
  const clean = val.trim();
  if (!clean) return '';
  // Include length + head + tail checksum so identical data URLs compare accurately without huge string keys
  if (clean.length <= 160) return clean;
  return `${clean.length}:${clean.slice(0, 64)}:${clean.slice(-64)}`;
}

function normalizeCustomValuesForSignature(raw: unknown): string {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return '';
  const entries = Object.entries(raw as Record<string, unknown>)
    .filter(([k, v]) => k && v !== undefined && v !== null && String(v).trim() !== '')
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([k, v]) => {
      const strVal = typeof v === 'string' && v.startsWith('data:image/')
        ? normalizeImageToken(v)
        : normField(v);
      return `${k}=${strVal}`;
    });
  return entries.join('|');
}

export function getReportEffectiveTimestampMs(rawObj: object): number {
  const raw = asDict(rawObj);
  const updated = typeof raw.updatedAt === 'string' ? Date.parse(raw.updatedAt) : Number.NaN;
  if (Number.isFinite(updated) && updated > 0) return updated;
  const created = typeof raw.createdAt === 'string' ? Date.parse(raw.createdAt) : Number.NaN;
  if (Number.isFinite(created) && created > 0) return created;
  return 0;
}

export function buildReportCoreDataSignature(recObj: object): string {
  const rec = asDict(recObj);
  return [
    normField(rec.contractor).toLowerCase(),
    normField(rec.reportType).toLowerCase(),
    normField(rec.location).toLowerCase(),
    normField(rec.workOrder).toLowerCase(),
    normField(rec.operationDate),
    normField(rec.operationStartTime),
    normField(rec.whatsappReceivedTime),
    normField(rec.assignmentDate),
    normField(rec.assignmentTime),
    normField(rec.reportIssue).toLowerCase(),
    normField(rec.assignmentIssue).toLowerCase(),
    String(Number(rec.assignmentDelayMinutes) || 0),
    normField(rec.monthYear),
    normalizeCustomValuesForSignature(rec.customValues),
  ].join('§');
}

export function buildReportFullFingerprint(recObj: object): string {
  const rec = asDict(recObj);
  return [
    buildReportCoreDataSignature(rec),
    normalizeImageToken(rec.beforeImageDataUrl),
    normalizeImageToken(rec.afterImageDataUrl),
  ].join('¶');
}

export function buildWorkOrderAndDateKey(recObj: object): string {
  const rec = asDict(recObj);
  const wo = normField(rec.workOrder).toLowerCase();
  const opDate = normField(rec.operationDate);
  if (!wo || wo === '—' || !opDate) return '';
  return `${wo}@@${opDate}`;
}

export function countReportAttachmentImages(recObj: object): number {
  const rec = asDict(recObj);
  let count = 0;
  if (typeof rec.beforeImageDataUrl === 'string' && rec.beforeImageDataUrl.startsWith('data:image/')) {
    count += 1;
  }
  if (typeof rec.afterImageDataUrl === 'string' && rec.afterImageDataUrl.startsWith('data:image/')) {
    count += 1;
  }
  if (rec.customValues && typeof rec.customValues === 'object' && !Array.isArray(rec.customValues)) {
    for (const val of Object.values(rec.customValues as Record<string, unknown>)) {
      if (typeof val === 'string' && val.startsWith('data:image/')) {
        count += 1;
      }
    }
  }
  return count;
}

export function areReportsExactMatch(
  existingObj: object,
  incomingObj: object
): boolean {
  const existing = asDict(existingObj);
  const incoming = asDict(incomingObj);
  const fullA = buildReportFullFingerprint(existing);
  const fullB = buildReportFullFingerprint(incoming);
  if (fullA !== fullB) return false;

  const dateA = normField(existing.operationDate);
  const dateB = normField(incoming.operationDate);
  if (dateA && dateB && dateA !== dateB) return false;

  const updatedA = normField(existing.updatedAt);
  const updatedB = normField(incoming.updatedAt);
  const createdA = normField(existing.createdAt);
  const createdB = normField(incoming.createdAt);

  if (updatedA && updatedB && updatedA !== updatedB) {
    return false;
  }
  if (
    existing.id &&
    incoming.id &&
    existing.id === incoming.id &&
    createdA &&
    createdB &&
    createdA === createdB &&
    updatedA === updatedB
  ) {
    return true;
  }
  // Different IDs or timestamps, but identical data fields, dates & embedded images
  return true;
}

export function classifyIncomingReport<T extends object>(
  existingList: T[],
  incomingObj: T | object
): ExactDedupClassification<T> {
  const incoming = asDict(incomingObj);
  const incomingId = normField(incoming.id);
  const incomingWoDate = buildWorkOrderAndDateKey(incoming);
  const incomingCoreSig = buildReportCoreDataSignature(incoming);
  const incomingFullSig = buildReportFullFingerprint(incoming);
  const incomingWo = normField(incoming.workOrder).toLowerCase();

  let matched: T | undefined;
  if (incomingId) {
    matched = existingList.find((item) => normField(asDict(item).id) === incomingId);
  }
  if (!matched && incomingWoDate) {
    matched = existingList.find((item) => buildWorkOrderAndDateKey(item) === incomingWoDate);
  }
  if (!matched && incomingCoreSig) {
    matched = existingList.find(
      (item) => buildReportCoreDataSignature(item) === incomingCoreSig
    );
  }
  if (!matched && incomingWo && incomingWo !== '—') {
    matched = existingList.find(
      (item) =>
        normField(asDict(item).workOrder).toLowerCase() === incomingWo &&
        normField(asDict(item).operationDate) === normField(incoming.operationDate)
    );
  }

  if (!matched) {
    return { action: 'insert_new' };
  }

  const matchedDict = asDict(matched);
  const matchedFullSig = buildReportFullFingerprint(matched);
  const existingTs = getReportEffectiveTimestampMs(matched);
  const incomingTs = getReportEffectiveTimestampMs(incoming);

  // Identical content + date + embedded images => strict no-op duplicate prevention
  if (matchedFullSig === incomingFullSig && incomingTs <= existingTs) {
    return {
      action: 'skip_exact_duplicate',
      targetId: normField(matchedDict.id) || undefined,
      matchedRecord: matched,
      reason: 'exact_data_and_date_match',
    };
  }

  // Same content & date even with missing updatedAt on either side -> still exact duplicate
  if (
    matchedFullSig === incomingFullSig &&
    (!incoming.updatedAt || !matchedDict.updatedAt || normField(incoming.updatedAt) === normField(matchedDict.updatedAt))
  ) {
    return {
      action: 'skip_exact_duplicate',
      targetId: normField(matchedDict.id) || undefined,
      matchedRecord: matched,
      reason: 'identical_content_and_date',
    };
  }

  // Incoming carries actual data/image modification: update only if newer updatedAt OR enriches missing images
  const existingImages = countReportAttachmentImages(matched);
  const incomingImages = countReportAttachmentImages(incoming);
  const isStrictlyNewer =
    Boolean(incoming.updatedAt) &&
    incomingTs > existingTs;
  const enrichesMissingImages =
    incomingFullSig !== matchedFullSig &&
    incomingImages > existingImages &&
    incomingTs >= existingTs;

  if (isStrictlyNewer || enrichesMissingImages) {
    return {
      action: 'update_newer',
      targetId: normField(matchedDict.id) || undefined,
      matchedRecord: matched,
      reason: isStrictlyNewer ? 'newer_updated_at' : 'enriched_images',
    };
  }

  if (matchedFullSig === incomingFullSig) {
    return {
      action: 'skip_exact_duplicate',
      targetId: normField(matchedDict.id) || undefined,
      matchedRecord: matched,
      reason: 'identical_payload',
    };
  }

  return {
    action: 'skip_stale',
    targetId: normField(matchedDict.id) || undefined,
    matchedRecord: matched,
    reason: 'existing_record_is_newer_or_equal',
  };
}

function mergeImagesSafelyIntoRecord<T extends object>(
  winnerObj: T,
  loserObj: T
): T {
  const next: Record<string, unknown> = { ...asDict(winnerObj) };
  const loser = asDict(loserObj);
  if (
    (!next.beforeImageDataUrl || typeof next.beforeImageDataUrl !== 'string') &&
    typeof loser.beforeImageDataUrl === 'string' &&
    loser.beforeImageDataUrl
  ) {
    next.beforeImageDataUrl = loser.beforeImageDataUrl;
    if (!next.beforeImageName && loser.beforeImageName) {
      next.beforeImageName = loser.beforeImageName;
    }
  }
  if (
    (!next.afterImageDataUrl || typeof next.afterImageDataUrl !== 'string') &&
    typeof loser.afterImageDataUrl === 'string' &&
    loser.afterImageDataUrl
  ) {
    next.afterImageDataUrl = loser.afterImageDataUrl;
    if (!next.afterImageName && loser.afterImageName) {
      next.afterImageName = loser.afterImageName;
    }
  }
  if (
    loser.customValues &&
    typeof loser.customValues === 'object' &&
    !Array.isArray(loser.customValues)
  ) {
    const mergedCv: Record<string, unknown> =
      next.customValues && typeof next.customValues === 'object' && !Array.isArray(next.customValues)
        ? { ...(next.customValues as Record<string, unknown>) }
        : {};
    for (const [k, v] of Object.entries(loser.customValues as Record<string, unknown>)) {
      if (
        typeof v === 'string' &&
        v.startsWith('data:image/') &&
        (!mergedCv[k] || String(mergedCv[k]).trim() === '')
      ) {
        mergedCv[k] = v;
      }
    }
    if (Object.keys(mergedCv).length > 0) {
      next.customValues = mergedCv;
    }
  }
  return next as T;
}

export function deduplicateRecordsStrict<T extends object>(
  records: T[],
  identity?: { operatorName?: string; operatorPhone?: string }
): { deduped: T[]; duplicateRemovedCount: number; updatedCount: number } {
  const result: T[] = [];
  let duplicateRemovedCount = 0;
  let updatedCount = 0;

  for (const raw of records) {
    if (!raw || typeof raw !== 'object') continue;
    const bound = (identity ? bindRecordToAccount(raw, identity) : raw) as T;
    const classification = classifyIncomingReport(result, bound);
    if (classification.action === 'insert_new') {
      result.push(bound);
    } else if (classification.action === 'update_newer' && classification.targetId) {
      const idx = result.findIndex((r) => normField(asDict(r).id) === classification.targetId);
      if (idx >= 0) {
        const current = result[idx];
        const currentDict = asDict(current);
        const boundDict = asDict(bound);
        result[idx] = mergeImagesSafelyIntoRecord(
          {
            ...bound,
            id: currentDict.id,
            operatorName: currentDict.operatorName || boundDict.operatorName,
            operatorPhone: currentDict.operatorPhone || boundDict.operatorPhone,
          } as T,
          current
        );
        updatedCount += 1;
      }
      duplicateRemovedCount += 1;
    } else {
      // Even when skipped as duplicate/stale, preserve missing image attachments if the discarded copy had them
      if (classification.matchedRecord) {
        const idx = result.findIndex(
          (r) => normField(asDict(r).id) === normField(asDict(classification.matchedRecord!).id)
        );
        if (idx >= 0) {
          result[idx] = mergeImagesSafelyIntoRecord(result[idx], bound);
        }
      }
      duplicateRemovedCount += 1;
    }
  }

  return { deduped: result, duplicateRemovedCount, updatedCount };
}

export function mergeAccountDeltaRecords<T extends object>(
  localReports: T[],
  remoteReports: T[],
  blockedIds: string[] = [],
  identity?: { operatorName?: string; operatorPhone?: string }
): {
  merged: T[];
  addedCount: number;
  updatedCount: number;
  skippedDuplicatesCount: number;
  hasChanges: boolean;
} {
  const blocked = new Set(blockedIds.filter(Boolean));
  const cleanLocal = deduplicateRecordsStrict(
    localReports.filter((r) => r && !blocked.has(normField(asDict(r).id))),
    identity
  ).deduped;

  const working = [...cleanLocal];
  let addedCount = 0;
  let updatedCount = 0;
  let skippedDuplicatesCount = 0;

  for (const rawRemote of remoteReports) {
    if (!rawRemote || typeof rawRemote !== 'object') continue;
    const remoteId = normField(asDict(rawRemote).id);
    if (remoteId && blocked.has(remoteId)) continue;

    const boundRemote = (identity ? bindRecordToAccount(rawRemote, identity) : rawRemote) as T;
    const cls = classifyIncomingReport(working, boundRemote);

    if (cls.action === 'insert_new') {
      working.push(boundRemote);
      addedCount += 1;
    } else if (cls.action === 'update_newer' && cls.matchedRecord) {
      const idx = working.findIndex(
        (r) => normField(asDict(r).id) === normField(asDict(cls.matchedRecord!).id)
      );
      if (idx >= 0) {
        const current = working[idx];
        const currentDict = asDict(current);
        const boundDict = asDict(boundRemote);
        const nextMerged = mergeImagesSafelyIntoRecord(
          {
            ...boundRemote,
            id: currentDict.id,
            operatorName: currentDict.operatorName || boundDict.operatorName,
            operatorPhone: currentDict.operatorPhone || boundDict.operatorPhone,
          } as T,
          current
        );
        if (
          buildReportFullFingerprint(nextMerged) !== buildReportFullFingerprint(current) ||
          normField(asDict(nextMerged).updatedAt) !== normField(currentDict.updatedAt)
        ) {
          working[idx] = nextMerged;
          updatedCount += 1;
        } else {
          skippedDuplicatesCount += 1;
        }
      }
    } else {
      // Check if remote carries an attachment missing locally on exact same record
      if (cls.matchedRecord) {
        const idx = working.findIndex(
          (r) => normField(asDict(r).id) === normField(asDict(cls.matchedRecord!).id)
        );
        if (idx >= 0) {
          const enriched = mergeImagesSafelyIntoRecord(working[idx], boundRemote);
          if (buildReportFullFingerprint(enriched) !== buildReportFullFingerprint(working[idx])) {
            working[idx] = enriched;
            updatedCount += 1;
            continue;
          }
        }
      }
      skippedDuplicatesCount += 1;
    }
  }

  return {
    merged: working,
    addedCount,
    updatedCount,
    skippedDuplicatesCount,
    hasChanges: addedCount > 0 || updatedCount > 0,
  };
}

export function computeAccountSnapshotDigest(input: {
  accountKey: string;
  reports: unknown[];
  customColumns?: unknown[];
  templateReports?: Record<string, unknown[]>;
  templateSchemas?: unknown;
  customTemplates?: unknown[];
  activityLogs?: unknown[];
  notes?: unknown[];
  programName?: string;
  columnTitles?: Record<string, string>;
}): string {
  const reportTokens = (Array.isArray(input.reports) ? input.reports : [])
    .map((r) => {
      if (!r || typeof r !== 'object') return '';
      const rec = r as Record<string, unknown>;
      return `${normField(rec.id)}:${normField(rec.updatedAt)}:${buildReportFullFingerprint(rec)}`;
    })
    .sort()
    .join('\n');

  const tplTokens =
    input.templateReports && typeof input.templateReports === 'object'
      ? Object.entries(input.templateReports)
          .sort(([a], [b]) => a.localeCompare(b))
          .map(([tab, list]) => {
            const items = (Array.isArray(list) ? list : [])
              .map((r) => {
                if (!r || typeof r !== 'object') return '';
                const rec = r as Record<string, unknown>;
                return `${normField(rec.id)}:${normField(rec.updatedAt)}:${buildReportFullFingerprint(rec)}`;
              })
              .sort()
              .join(',');
            return `${tab}=[${items}]`;
          })
          .join(';')
      : '';

  const raw = [
    input.accountKey,
    input.programName || '',
    JSON.stringify(input.columnTitles || {}),
    JSON.stringify(input.customColumns || []),
    JSON.stringify(input.templateSchemas || {}),
    JSON.stringify(input.customTemplates || []),
    JSON.stringify(input.activityLogs || []),
    JSON.stringify(input.notes || []),
    reportTokens,
    tplTokens,
  ].join('##');

  // Dual 32-bit FNV-1a hashes for fast, dependency-free browser/Node delta verification
  let h1 = 0x811c9dc5;
  let h2 = 0x01000193;
  for (let i = 0; i < raw.length; i++) {
    const c = raw.charCodeAt(i);
    h1 ^= c;
    h1 = Math.imul(h1, 0x01000193);
    h2 ^= c + (i & 0xff);
    h2 = Math.imul(h2, 0x85ebca6b);
  }
  return `${(h1 >>> 0).toString(36)}_${(h2 >>> 0).toString(36)}_${raw.length}`;
}
