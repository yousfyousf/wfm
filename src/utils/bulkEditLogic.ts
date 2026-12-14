import {
  extractMonthYear,
  getDelayReasonRequirement,
  normalizeCustomColumnType,
  parseDateDDMMYYYY,
  type CustomColumn,
  type CustomColumnType,
  type ReportRecord,
} from './reportLogic';
import {
  FLOWMETER_READING_CUSTOM_KEY,
  parseNumericReading,
} from './flowmeterLogic';

export interface BulkEditableColumnOption {
  key: string;
  label: string;
  type: CustomColumnType;
  isCustom: boolean;
}

export interface BulkEditSnapshot {
  id: string;
  columnKey: string;
  columnLabel: string;
  newValue: string;
  appliedAt: string;
  affectedCount: number;
  previousRecords: ReportRecord[];
}

export interface BulkEditApplyResult {
  nextReports: ReportRecord[];
  updatedRecords: ReportRecord[];
  snapshot: BulkEditSnapshot;
  error?: string;
}

const CORE_BULK_FIELDS: Array<{
  key: string;
  defaultLabelAr: string;
  defaultLabelEn: string;
  type: CustomColumnType;
}> = [
  { key: 'المقاول', defaultLabelAr: 'المقاول', defaultLabelEn: 'Contractor', type: 'text' },
  { key: 'نوع البلاغ', defaultLabelAr: 'نوع البلاغ', defaultLabelEn: 'Report Type', type: 'text' },
  { key: 'الموقع', defaultLabelAr: 'الموقع', defaultLabelEn: 'Location', type: 'text' },
  {
    key: 'أمر العمل \\ العملية',
    defaultLabelAr: 'أمر العمل \\ العملية',
    defaultLabelEn: 'Work Order',
    type: 'text',
  },
  { key: 'تاريخ العملية', defaultLabelAr: 'تاريخ العملية', defaultLabelEn: 'Operation Date', type: 'date' },
  { key: 'وقت بدء العملية', defaultLabelAr: 'وقت بدء العملية', defaultLabelEn: 'Start Time', type: 'time' },
  {
    key: 'وقت الاستلام بالواتساب',
    defaultLabelAr: 'وقت الاستلام بالواتساب',
    defaultLabelEn: 'WhatsApp Received Time',
    type: 'time',
  },
  { key: 'تاريخ الإسناد', defaultLabelAr: 'تاريخ الإسناد', defaultLabelEn: 'Assignment Date', type: 'date' },
  { key: 'وقت إسناد العملية', defaultLabelAr: 'وقت إسناد العملية', defaultLabelEn: 'Assignment Time', type: 'time' },
  { key: 'مشكلة البلاغ', defaultLabelAr: 'مشكلة البلاغ', defaultLabelEn: 'Report Issue', type: 'text' },
  { key: 'مشكلة الإسناد', defaultLabelAr: 'مشكلة الإسناد', defaultLabelEn: 'Assignment Issue', type: 'text' },
];

export function collectBulkEditableColumns(params: {
  columnTitles?: Record<string, string>;
  customColumns?: CustomColumn[];
  hiddenColumns?: string[];
  isFlowmeterMode?: boolean;
  language?: 'ar' | 'en';
}): BulkEditableColumnOption[] {
  const hiddenSet = new Set((params.hiddenColumns || []).filter(Boolean));
  const titles = params.columnTitles || {};
  const isEn = params.language === 'en';
  const result: BulkEditableColumnOption[] = [];

  for (const field of CORE_BULK_FIELDS) {
    if (hiddenSet.has(field.key)) continue;
    if (
      params.isFlowmeterMode &&
      (field.key === 'المقاول' ||
        field.key === 'نوع البلاغ' ||
        field.key === 'وقت الاستلام بالواتساب' ||
        field.key === 'تاريخ الإسناد' ||
        field.key === 'وقت إسناد العملية' ||
        field.key === 'مشكلة الإسناد')
    ) {
      continue;
    }
    const label = (titles[field.key] || '').trim() || (isEn ? field.defaultLabelEn : field.defaultLabelAr);
    result.push({
      key: field.key,
      label,
      type: field.type,
      isCustom: false,
    });
  }

  for (const col of params.customColumns || []) {
    if (!col || !col.id || !col.name) continue;
    if (hiddenSet.has(col.id) || hiddenSet.has(col.name)) continue;
    const colType = normalizeCustomColumnType(col.type);
    if (colType === 'image') continue;
    result.push({
      key: col.id,
      label: (titles[col.id] || '').trim() || col.name,
      type: colType,
      isCustom: true,
    });
  }

  return result;
}

function readColumnValueFromRecord(rec: ReportRecord, columnKey: string, customColName?: string): string {
  switch (columnKey) {
    case 'المقاول':
      return (rec.contractor || '').trim();
    case 'نوع البلاغ':
      return (rec.reportType || '').trim();
    case 'الموقع':
      return (rec.location || '').trim();
    case 'أمر العمل \\ العملية':
      return (rec.workOrder || '').trim();
    case 'تاريخ العملية':
      return (rec.operationDate || '').trim();
    case 'وقت بدء العملية':
      return (rec.operationStartTime || '').trim();
    case 'وقت الاستلام بالواتساب':
      return (rec.whatsappReceivedTime || '').trim();
    case 'تاريخ الإسناد':
      return (rec.assignmentDate || '').trim();
    case 'وقت إسناد العملية':
      return (rec.assignmentTime || '').trim();
    case 'مشكلة البلاغ':
      return (rec.reportIssue || '').trim();
    case 'مشكلة الإسناد':
      return (rec.assignmentIssue || '').trim();
    default: {
      const val =
        rec.customValues?.[columnKey] ??
        (customColName ? rec.customValues?.[customColName] : undefined);
      return typeof val === 'string' || typeof val === 'number' ? String(val).trim() : '';
    }
  }
}

/**
 * Collects unique existing non-empty values for a column strictly from real records & template sampleRows.
 * Never fabricates or guesses fallback placeholder values.
 */
export function collectExistingValuesForColumn(params: {
  records: ReportRecord[];
  columnKey: string;
  columnLabel?: string;
  sampleRows?: Array<Record<string, unknown>>;
  limit?: number;
}): string[] {
  const seen = new Map<string, string>();
  const maxItems = params.limit ?? 24;

  const pushCandidate = (raw: unknown) => {
    if (raw === null || raw === undefined) return;
    const str = String(raw).trim();
    if (!str) return;
    const norm = str.toLowerCase();
    if (!seen.has(norm)) {
      seen.set(norm, str);
    }
  };

  for (const row of params.sampleRows || []) {
    if (!row || typeof row !== 'object') continue;
    pushCandidate(row[params.columnKey]);
    if (params.columnLabel) pushCandidate(row[params.columnLabel]);
  }

  for (const rec of params.records || []) {
    pushCandidate(readColumnValueFromRecord(rec, params.columnKey, params.columnLabel));
    if (seen.size >= maxItems) break;
  }

  return Array.from(seen.values()).slice(0, maxItems);
}

function normalizeTimeHHMM(raw: string): string | null {
  const trimmed = raw.trim();
  const match = trimmed.match(/^(\d{1,2}):(\d{2})$/);
  if (!match) return null;
  const hh = Number(match[1]);
  const mm = Number(match[2]);
  if (hh < 0 || hh > 23 || mm < 0 || mm > 59) return null;
  return `${String(hh).padStart(2, '0')}:${String(mm).padStart(2, '0')}`;
}

export function applyBulkEditToReports(params: {
  allReports: ReportRecord[];
  targetIds: string[] | Set<string>;
  columnKey: string;
  columnLabel?: string;
  columnType?: CustomColumnType;
  newValue: string;
  allowEmpty?: boolean;
  maxDelayThreshold?: number;
}): BulkEditApplyResult {
  const targetSet =
    params.targetIds instanceof Set ? params.targetIds : new Set(params.targetIds);
  const colLabel = (params.columnLabel || params.columnKey).trim();
  const colType = normalizeCustomColumnType(params.columnType);
  const rawTrimmed = (params.newValue ?? '').trim();

  if (targetSet.size === 0) {
    return {
      nextReports: params.allReports,
      updatedRecords: [],
      snapshot: {
        id: `bulk_${Date.now()}`,
        columnKey: params.columnKey,
        columnLabel: colLabel,
        newValue: rawTrimmed,
        appliedAt: new Date().toISOString(),
        affectedCount: 0,
        previousRecords: [],
      },
      error: 'يرجى تحديد صف واحد على الأقل لتطبيق التعديل الجماعي.',
    };
  }

  if (!rawTrimmed && !params.allowEmpty) {
    return {
      nextReports: params.allReports,
      updatedRecords: [],
      snapshot: {
        id: `bulk_${Date.now()}`,
        columnKey: params.columnKey,
        columnLabel: colLabel,
        newValue: '',
        appliedAt: new Date().toISOString(),
        affectedCount: 0,
        previousRecords: [],
      },
      error: 'يرجى إدخال قيمة جديدة أو تفعيل خيار إفراغ الحقل.',
    };
  }

  let normalizedValue = rawTrimmed;
  if (rawTrimmed && colType === 'date') {
    let candidate = rawTrimmed;
    const isoMatch = rawTrimmed.match(/^(\d{4})-(\d{2})-(\d{2})$/);
    if (isoMatch) {
      candidate = `${isoMatch[3]}-${isoMatch[2]}-${isoMatch[1]}`;
    }
    if (!parseDateDDMMYYYY(candidate)) {
      return {
        nextReports: params.allReports,
        updatedRecords: [],
        snapshot: {
          id: `bulk_${Date.now()}`,
          columnKey: params.columnKey,
          columnLabel: colLabel,
          newValue: rawTrimmed,
          appliedAt: new Date().toISOString(),
          affectedCount: 0,
          previousRecords: [],
        },
        error: 'صيغة التاريخ يجب أن تكون DD-MM-YYYY.',
      };
    }
    normalizedValue = candidate;
  } else if (rawTrimmed && colType === 'time') {
    const cleanTime = normalizeTimeHHMM(rawTrimmed);
    if (!cleanTime) {
      return {
        nextReports: params.allReports,
        updatedRecords: [],
        snapshot: {
          id: `bulk_${Date.now()}`,
          columnKey: params.columnKey,
          columnLabel: colLabel,
          newValue: rawTrimmed,
          appliedAt: new Date().toISOString(),
          affectedCount: 0,
          previousRecords: [],
        },
        error: 'صيغة الوقت يجب أن تكون HH:MM (نظام 24 ساعة).',
      };
    }
    normalizedValue = cleanTime;
  } else if (rawTrimmed && colType === 'number') {
    if (parseNumericReading(rawTrimmed) === null && Number.isNaN(Number(rawTrimmed))) {
      return {
        nextReports: params.allReports,
        updatedRecords: [],
        snapshot: {
          id: `bulk_${Date.now()}`,
          columnKey: params.columnKey,
          columnLabel: colLabel,
          newValue: rawTrimmed,
          appliedAt: new Date().toISOString(),
          affectedCount: 0,
          previousRecords: [],
        },
        error: `القيمة للحقل "${colLabel}" يجب أن تكون رقماً صالحاً.`,
      };
    }
  }

  const threshold = params.maxDelayThreshold && params.maxDelayThreshold > 0 ? params.maxDelayThreshold : 15;
  const nowIso = new Date().toISOString();
  const previousRecords: ReportRecord[] = [];
  const updatedRecords: ReportRecord[] = [];

  const nextReports = params.allReports.map((rec) => {
    if (!targetSet.has(rec.id)) return rec;
    previousRecords.push({
      ...rec,
      customValues: rec.customValues ? { ...rec.customValues } : undefined,
    });

    const nextRec: ReportRecord = {
      ...rec,
      customValues: rec.customValues ? { ...rec.customValues } : {},
      updatedAt: nowIso,
    };

    switch (params.columnKey) {
      case 'المقاول':
        nextRec.contractor = normalizedValue;
        break;
      case 'نوع البلاغ':
        nextRec.reportType = normalizedValue;
        break;
      case 'الموقع':
        nextRec.location = normalizedValue;
        break;
      case 'أمر العمل \\ العملية':
        nextRec.workOrder = normalizedValue;
        break;
      case 'تاريخ العملية':
        nextRec.operationDate = normalizedValue;
        if (normalizedValue) {
          nextRec.monthYear = extractMonthYear(normalizedValue) || nextRec.monthYear;
        }
        break;
      case 'وقت بدء العملية':
        nextRec.operationStartTime = normalizedValue;
        break;
      case 'وقت الاستلام بالواتساب':
        nextRec.whatsappReceivedTime = normalizedValue;
        break;
      case 'تاريخ الإسناد':
        nextRec.assignmentDate = normalizedValue;
        break;
      case 'وقت إسناد العملية':
        nextRec.assignmentTime = normalizedValue;
        break;
      case 'مشكلة البلاغ':
        nextRec.reportIssue = normalizedValue;
        break;
      case 'مشكلة الإسناد':
        nextRec.assignmentIssue = normalizedValue;
        break;
      default: {
        const nextCustom = { ...(nextRec.customValues || {}) };
        if (normalizedValue) {
          nextCustom[params.columnKey] = normalizedValue;
          if (params.columnKey === FLOWMETER_READING_CUSTOM_KEY) {
            nextCustom[FLOWMETER_READING_CUSTOM_KEY] = normalizedValue;
          }
        } else {
          delete nextCustom[params.columnKey];
        }
        nextRec.customValues = nextCustom;
        break;
      }
    }

    if (
      params.columnKey === 'تاريخ العملية' ||
      params.columnKey === 'وقت بدء العملية' ||
      params.columnKey === 'تاريخ الإسناد' ||
      params.columnKey === 'وقت إسناد العملية'
    ) {
      const delayCheck = getDelayReasonRequirement(nextRec, threshold);
      if (delayCheck.delayMinutes !== null) {
        nextRec.assignmentDelayMinutes = delayCheck.delayMinutes;
      }
    }

    updatedRecords.push(nextRec);
    return nextRec;
  });

  return {
    nextReports,
    updatedRecords,
    snapshot: {
      id: `bulk_${Date.now().toString(36)}`,
      columnKey: params.columnKey,
      columnLabel: colLabel,
      newValue: normalizedValue,
      appliedAt: nowIso,
      affectedCount: updatedRecords.length,
      previousRecords,
    },
  };
}

export function undoBulkEditSnapshot(
  currentReports: ReportRecord[],
  snapshot: BulkEditSnapshot | null | undefined
): { nextReports: ReportRecord[]; restoredCount: number } {
  if (!snapshot || !Array.isArray(snapshot.previousRecords) || snapshot.previousRecords.length === 0) {
    return { nextReports: currentReports, restoredCount: 0 };
  }
  const restoreMap = new Map(snapshot.previousRecords.map((r) => [r.id, r]));
  let restoredCount = 0;
  const nextReports = currentReports.map((rec) => {
    const prev = restoreMap.get(rec.id);
    if (!prev) return rec;
    restoredCount += 1;
    return {
      ...prev,
      customValues: prev.customValues ? { ...prev.customValues } : undefined,
    };
  });
  return { nextReports, restoredCount };
}
