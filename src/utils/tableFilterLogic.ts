import {
  normalizeArabicDigits,
  normalizeCustomColumnType,
  type CustomColumn,
  type CustomColumnType,
  type ReportRecord,
} from './reportLogic';
import {
  collectBulkEditableColumns,
} from './bulkEditLogic';
import type { FlowmeterCarryForwardResult } from './flowmeterLogic';

export interface FilterableColumnOption {
  key: string;
  label: string;
  type: CustomColumnType;
  isCustom: boolean;
}

export interface DynamicColumnFilterCondition {
  id: string;
  columnKey: string;
  columnLabel: string;
  operator: 'contains' | 'equals';
  value: string;
}

export interface ColumnValueCount {
  value: string;
  count: number;
}

export const DELAY_MINUTES_FILTER_KEY = 'التسجيل&للاسناد';
export const FLOWMETER_DAILY_QTY_FILTER_KEY = 'flowmeter_daily_qty';

export function collectFilterableColumns(params: {
  columnTitles?: Record<string, string>;
  customColumns?: CustomColumn[];
  hiddenColumns?: string[];
  isFlowmeterMode?: boolean;
  language?: 'ar' | 'en';
}): FilterableColumnOption[] {
  const base = collectBulkEditableColumns(params);
  const hiddenSet = new Set((params.hiddenColumns || []).filter(Boolean));
  const titles = params.columnTitles || {};
  const isEn = params.language === 'en';
  const result: FilterableColumnOption[] = [...base];

  if (!params.isFlowmeterMode && !hiddenSet.has(DELAY_MINUTES_FILTER_KEY)) {
    result.push({
      key: DELAY_MINUTES_FILTER_KEY,
      label:
        (titles[DELAY_MINUTES_FILTER_KEY] || '').trim() ||
        (isEn ? 'Assign Velocity (min)' : 'التسجيل&للاسناد (دقيقة)'),
      type: 'number',
      isCustom: false,
    });
  }

  if (params.isFlowmeterMode) {
    result.push({
      key: FLOWMETER_DAILY_QTY_FILTER_KEY,
      label: isEn ? 'Daily Quantity' : 'الكمية اليومية',
      type: 'number',
      isCustom: false,
    });
  }

  // Also ensure any remaining visible custom non-image columns with normalized types are included
  const existingKeys = new Set(result.map((c) => c.key));
  for (const col of params.customColumns || []) {
    if (!col || !col.id || !col.name) continue;
    if (existingKeys.has(col.id)) continue;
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

export function readFilterableColumnValue(
  rec: ReportRecord,
  columnKey: string,
  columnLabel?: string,
  flowmeterCarryResult?: FlowmeterCarryForwardResult | null
): string {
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
    case DELAY_MINUTES_FILTER_KEY:
      return String(rec.assignmentDelayMinutes ?? '');
    case FLOWMETER_DAILY_QTY_FILTER_KEY: {
      const fmRow = flowmeterCarryResult?.byRecordId?.[rec.id];
      return fmRow ? String(fmRow.dailyQuantity) : '';
    }
    default: {
      const fmRow = flowmeterCarryResult?.byRecordId?.[rec.id];
      if (
        fmRow &&
        fmRow.isCarriedForward &&
        fmRow.effectiveReading !== null &&
        (columnKey === 'flowmeter_reading' || /قراءة|فولوميتر|reading|flowmeter/i.test(columnLabel || ''))
      ) {
        return String(fmRow.effectiveReading);
      }
      const val =
        rec.customValues?.[columnKey] ??
        (columnLabel ? rec.customValues?.[columnLabel] : undefined);
      if (typeof val === 'string' && val.startsWith('data:image/')) return '';
      return typeof val === 'string' || typeof val === 'number' ? String(val).trim() : '';
    }
  }
}

/**
 * Collects unique non-empty values for a column strictly from actual records (with frequency counts).
 * Never fabricates or injects mock values.
 */
export function collectUniqueColumnValuesWithCounts(params: {
  records: ReportRecord[];
  columnKey: string;
  columnLabel?: string;
  flowmeterCarryResult?: FlowmeterCarryForwardResult | null;
  limit?: number;
}): ColumnValueCount[] {
  const counts = new Map<string, { display: string; count: number }>();
  const maxItems = params.limit ?? 80;

  for (const rec of params.records || []) {
    const raw = readFilterableColumnValue(
      rec,
      params.columnKey,
      params.columnLabel,
      params.flowmeterCarryResult
    );
    if (!raw) continue;
    const norm = raw.toLowerCase();
    const existing = counts.get(norm);
    if (existing) {
      existing.count += 1;
    } else {
      counts.set(norm, { display: raw, count: 1 });
    }
  }

  return Array.from(counts.values())
    .sort((a, b) => b.count - a.count || a.display.localeCompare(b.display, 'ar'))
    .slice(0, maxItems)
    .map((entry) => ({ value: entry.display, count: entry.count }));
}

function normalizeMatchToken(raw: string): string {
  return normalizeArabicDigits(raw).trim().toLowerCase();
}

export function matchesDynamicColumnCondition(
  rec: ReportRecord,
  condition: Pick<DynamicColumnFilterCondition, 'columnKey' | 'columnLabel' | 'operator' | 'value'>,
  flowmeterCarryResult?: FlowmeterCarryForwardResult | null
): boolean {
  const expected = normalizeMatchToken(condition.value);
  if (!expected) return true;
  const actualRaw = readFilterableColumnValue(
    rec,
    condition.columnKey,
    condition.columnLabel,
    flowmeterCarryResult
  );
  const actual = normalizeMatchToken(actualRaw);
  if (!actual) return false;
  if (condition.operator === 'equals') {
    return actual === expected;
  }
  return actual.includes(expected);
}

export function applyDynamicColumnFilters(
  records: ReportRecord[],
  conditions: DynamicColumnFilterCondition[],
  activeDraft?: Pick<DynamicColumnFilterCondition, 'columnKey' | 'columnLabel' | 'operator' | 'value'> | null,
  flowmeterCarryResult?: FlowmeterCarryForwardResult | null
): ReportRecord[] {
  const activeList = [
    ...(conditions || []).filter((c) => c && c.value.trim().length > 0),
    ...(activeDraft && activeDraft.value.trim().length > 0 ? [activeDraft] : []),
  ];
  if (activeList.length === 0) return records;
  return records.filter((rec) =>
    activeList.every((cond) => matchesDynamicColumnCondition(rec, cond, flowmeterCarryResult))
  );
}
