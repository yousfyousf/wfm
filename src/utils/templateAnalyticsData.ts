import type { ReportRecord } from './reportLogic';
import type { FlowmeterStoredState } from './flowmeterStorage';
import { flowmeterQuantity } from './flowmeterMonthlyTemplate';
import type { CodeTemplateDefinition } from './templatesClient';

/**
 * تحويل بيانات كل نوع قالب إلى سجلات تحليل موحّدة، حتى يعرض التحليل
 * الشامل تحليل القالب المختار فعلاً عند التبديل بين القوالب:
 * - لوحة البلاغات والقوالب العادية: سجلاتها كما هي (في App).
 * - قالب قراءة الفلوميتر الشهري: قراءاته من مخزنه (قبل/بعد/كمية لكل
 *   منطقة ويوم)، والكمية = بعد − قبل.
 * - قالب الكود: قيم شبكته (صف × عمود) بسجلات تحمل أعمدته.
 */

function baseRecord(partial: Partial<ReportRecord> & { id: string }): ReportRecord {
  return {
    contractor: '',
    reportType: '',
    location: '',
    workOrder: '',
    operationDate: '',
    operationStartTime: '',
    whatsappReceivedTime: '',
    assignmentDate: '',
    assignmentTime: '',
    reportIssue: '',
    assignmentDelayMinutes: 0,
    assignmentIssue: '',
    beforeImageDataUrl: '',
    beforeImageName: '',
    afterImageDataUrl: '',
    afterImageName: '',
    monthYear: '',
    createdAt: '',
    ...partial,
  };
}

export function flowmeterMonthlyAnalyticsRecords(
  state: FlowmeterStoredState | null | undefined,
  templateTabId: string
): ReportRecord[] {
  if (!state?.data) return [];
  // أماكن حذفها المستخدم من القالب لا تظهر في التحليل (قراءاتها محفوظة مخفية)
  const activeRegions = state.regions
    ? new Set(state.regions.map((r) => r.name))
    : null;
  const records: ReportRecord[] = [];
  for (const monthData of Object.values(state.data)) {
    for (const [region, byDate] of Object.entries(monthData || {})) {
      if (activeRegions && !activeRegions.has(region)) continue;
      for (const [date, entry] of Object.entries(byDate || {})) {
        if (!entry || (entry.before === null && entry.after === null)) continue;
        const quantity = flowmeterQuantity(entry);
        records.push(
          baseRecord({
            id: `fm-${templateTabId}-${region}-${date}`,
            templateId: templateTabId,
            location: region,
            operationDate: date,
            assignmentDate: date,
            monthYear: date.slice(0, 7),
            createdAt: entry.updatedAt ? new Date(entry.updatedAt).toISOString() : `${date}T00:00:00.000Z`,
            readingBefore: entry.before ?? undefined,
            readingAfter: entry.after ?? undefined,
            consumption: quantity ?? undefined,
            customValues: {
              flowmeter_reading_before: entry.before === null ? '' : String(entry.before),
              flowmeter_reading: entry.after === null ? '' : String(entry.after),
              flowmeter_quantity: quantity === null ? '' : String(quantity),
              'قبل': entry.before === null ? '' : String(entry.before),
              'بعد': entry.after === null ? '' : String(entry.after),
              'الكمية': quantity === null ? '' : String(quantity),
            },
          })
        );
      }
    }
  }
  return records.sort(
    (a, b) => a.operationDate.localeCompare(b.operationDate) || a.location.localeCompare(b.location, 'ar')
  );
}

export function codeTemplateAnalyticsRecords(
  definition: CodeTemplateDefinition | undefined,
  values: Record<string, Record<string, string>> | null | undefined,
  templateTabId: string
): ReportRecord[] {
  if (!definition || !values) return [];
  const dateColumn = definition.columns.find((c) => c.type === 'date');
  const records: ReportRecord[] = [];
  for (const [rowLabel, rowValues] of Object.entries(values)) {
    if (!rowValues || typeof rowValues !== 'object') continue;
    const customValues: Record<string, string> = {};
    let hasValue = false;
    for (const col of definition.columns) {
      const raw = rowValues[col.id] ?? rowValues[col.name] ?? '';
      const value = typeof raw === 'string' ? raw : String(raw ?? '');
      customValues[col.id] = value;
      customValues[col.name] = value;
      if (value.trim() !== '') hasValue = true;
    }
    if (!hasValue) continue;
    const dateRaw = dateColumn ? (customValues[dateColumn.id] || '').slice(0, 10) : '';
    const date = /^\d{4}-\d{2}-\d{2}$/.test(dateRaw) ? dateRaw : '';
    records.push(
      baseRecord({
        id: `code-${templateTabId}-${rowLabel}`,
        templateId: templateTabId,
        location: rowLabel,
        operationDate: date,
        assignmentDate: date,
        monthYear: date.slice(0, 7),
        createdAt: date ? `${date}T00:00:00.000Z` : '',
        customValues,
      })
    );
  }
  return records;
}

export function parseCodeTemplateValues(
  raw: string | null
): Record<string, Record<string, string>> {
  if (!raw) return {};
  try {
    const parsed = JSON.parse(raw) as unknown;
    if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
      return parsed as Record<string, Record<string, string>>;
    }
  } catch {
    // ignore malformed local values
  }
  return {};
}
