import {
  FLOWMETER_PHOTO_CUSTOM_KEY,
  FLOWMETER_READING_CUSTOM_KEY,
  isFlowmeterTemplate,
  isValidAllowedFlowmeterLocation,
  parseNumericReading,
} from './flowmeterLogic';
import {
  EXCEL_COLUMNS,
  normalizeCustomColumnType,
  parseDateDDMMYYYY,
  validateReportDraft,
  type CustomColumn,
  type CustomColumnType,
  type ReportDraft,
} from './reportLogic';

export type DynamicFormMode = 'flowmeter' | 'custom_template' | 'complaints';

export interface ResolvedFormModel {
  mode: DynamicFormMode;
  visibleCoreKeys: Set<string>;
  hiddenCoreKeys: Set<string>;
  visibleCustomColumns: CustomColumn[];
  showBeforePhoto: boolean;
  showAfterPhoto: boolean;
  isCoreVisible: (colKey: string) => boolean;
}

export function resolveDynamicFormModel(input: {
  programName?: string;
  templateName?: string;
  templateCategory?: string;
  columnTitles?: Record<string, string>;
  customColumns?: CustomColumn[];
  hiddenColumns?: string[];
  forceFlowmeterMode?: boolean;
}): ResolvedFormModel {
  const customColumns = Array.isArray(input.customColumns) ? input.customColumns : [];
  const hiddenSet = new Set((input.hiddenColumns || []).filter(Boolean));
  const visibleCoreKeys = new Set<string>();
  const hiddenCoreKeys = new Set<string>();

  for (const key of EXCEL_COLUMNS) {
    if (key === 'م' || key === 'التسجيل&للاسناد') continue;
    if (hiddenSet.has(key)) {
      hiddenCoreKeys.add(key);
    } else {
      visibleCoreKeys.add(key);
    }
  }

  const isFlowmeter =
    Boolean(input.forceFlowmeterMode) ||
    isFlowmeterTemplate({
      programName: input.programName,
      templateName: input.templateName,
      category: input.templateCategory,
      columnTitles: input.columnTitles,
      customColumns,
    });

  const visibleCustomColumns = customColumns.filter(
    (col) => !hiddenSet.has(col.id) && !hiddenSet.has(col.name)
  );

  const hasCustomizedCoreTitles = Boolean(
    input.columnTitles &&
      Object.entries(input.columnTitles).some(([k, v]) => v && v !== k)
  );
  const mode: DynamicFormMode = isFlowmeter
    ? 'flowmeter'
    : visibleCustomColumns.length > 0 || hiddenCoreKeys.size > 0 || hasCustomizedCoreTitles
    ? 'custom_template'
    : 'complaints';

  return {
    mode,
    visibleCoreKeys,
    hiddenCoreKeys,
    visibleCustomColumns,
    showBeforePhoto: isFlowmeter || visibleCoreKeys.has('صورة قبل'),
    showAfterPhoto: !isFlowmeter && visibleCoreKeys.has('صورة بعد'),
    isCoreVisible: (colKey: string) => visibleCoreKeys.has(colKey),
  };
}

export function prepareDraftForDynamicSubmit(
  draft: ReportDraft,
  model: ResolvedFormModel,
  existingRecordsCount: number = 0,
  allowedFlowmeterLocations?: readonly string[]
): ReportDraft {
  const nextCustomValues: Record<string, string> = { ...(draft.customValues || {}) };
  let resolvedLocation = draft.location.trim();
  const resolvedDate = draft.operationDate.trim();

  if (model.mode === 'flowmeter') {
    if (resolvedLocation && allowedFlowmeterLocations && allowedFlowmeterLocations.length > 0) {
      const check = isValidAllowedFlowmeterLocation(resolvedLocation, allowedFlowmeterLocations);
      if (check.valid && check.matchedCanonical) {
        resolvedLocation = check.matchedCanonical;
      }
    }
    const fallbackAutoWo = `FM-${resolvedDate.replace(/-/g, '')}-${existingRecordsCount + 1}`;
    const rawReading = nextCustomValues[FLOWMETER_READING_CUSTOM_KEY];
    if (rawReading !== undefined) {
      nextCustomValues[FLOWMETER_READING_CUSTOM_KEY] = String(rawReading).trim();
    }
    if (draft.beforeImageDataUrl && !nextCustomValues[FLOWMETER_PHOTO_CUSTOM_KEY]) {
      nextCustomValues[FLOWMETER_PHOTO_CUSTOM_KEY] = draft.beforeImageDataUrl;
    }

    return {
      ...draft,
      contractor: draft.contractor.trim() || 'الخريف',
      reportType: draft.reportType.trim() || 'قراءة الفولوميتر',
      location: resolvedLocation,
      workOrder: draft.workOrder.trim() || fallbackAutoWo,
      operationDate: resolvedDate,
      operationStartTime: draft.operationStartTime.trim() || '08:00',
      assignmentDate: draft.assignmentDate.trim() || resolvedDate,
      assignmentTime: draft.assignmentTime.trim() || '08:00',
      customValues: nextCustomValues,
    };
  }

  // If core columns are hidden in a custom template, provide safe defaults so underlying record remains valid
  const fallbackWo = `TPL-${resolvedDate.replace(/-/g, '')}-${existingRecordsCount + 1}`;
  return {
    ...draft,
    contractor: model.isCoreVisible('المقاول')
      ? draft.contractor
      : draft.contractor.trim() || 'الخريف',
    reportType: model.isCoreVisible('نوع البلاغ')
      ? draft.reportType
      : draft.reportType.trim() || 'سجل قالب',
    location: model.isCoreVisible('الموقع')
      ? draft.location
      : draft.location.trim() || 'عام',
    workOrder: model.isCoreVisible('أمر العمل \\ العملية')
      ? draft.workOrder
      : draft.workOrder.trim() || fallbackWo,
    operationDate: resolvedDate,
    operationStartTime: model.isCoreVisible('وقت بدء العملية')
      ? draft.operationStartTime
      : draft.operationStartTime.trim() || '08:00',
    assignmentDate: model.isCoreVisible('تاريخ الإسناد')
      ? draft.assignmentDate
      : draft.assignmentDate.trim() || resolvedDate,
    assignmentTime: model.isCoreVisible('وقت إسناد العملية')
      ? draft.assignmentTime
      : draft.assignmentTime.trim() || draft.operationStartTime.trim() || '08:00',
    customValues: nextCustomValues,
  };
}

export function validateDynamicTemplateDraft(
  draft: ReportDraft,
  model: ResolvedFormModel,
  options?: {
    requireDelayReason?: boolean;
    maxDelayThreshold?: number;
    flexibleWorkOrder?: boolean;
    columnTitles?: Record<string, string>;
    allowedFlowmeterLocations?: readonly string[];
    requireAllowedFlowmeterLocation?: boolean;
  }
): string[] {
  if (model.mode === 'flowmeter') {
    const errs: string[] = [];
    if (!parseDateDDMMYYYY(draft.operationDate)) {
      errs.push('صيغة التاريخ يجب أن تكون DD-MM-YYYY.');
    }
    const cleanLoc = draft.location.trim();
    const locTitle = options?.columnTitles?.['الموقع'] || 'اسم المدينة/ قرية';
    if (!cleanLoc) {
      errs.push(`يرجى اختيار ${locTitle} من القائمة المعتمدة (لا يمكن تركها فارغة).`);
    } else if (
      options?.requireAllowedFlowmeterLocation !== false &&
      options?.allowedFlowmeterLocations &&
      options.allowedFlowmeterLocations.length > 0
    ) {
      const check = isValidAllowedFlowmeterLocation(
        cleanLoc,
        options.allowedFlowmeterLocations
      );
      if (!check.valid) {
        errs.push(
          `${locTitle} "${cleanLoc}" غير مدرج في القائمة المعتمدة. اختر مدينة/قرية من القائمة أو أضفها للقائمة أولاً.`
        );
      }
    }
    const rawReadingStr = (draft.customValues?.[FLOWMETER_READING_CUSTOM_KEY] ?? '').trim();
    if (rawReadingStr && parseNumericReading(rawReadingStr) === null) {
      errs.push('قرائة الفلومياتر يجب أن تكون رقماً صالحاً (أو اتركها فارغة للترحيل التلقائي).');
    }
    return errs;
  }

  if (model.hiddenCoreKeys.size > 0 || options?.flexibleWorkOrder) {
    const errs: string[] = [];
    const titles = options?.columnTitles || {};
    if (model.isCoreVisible('المقاول') && !draft.contractor.trim()) {
      errs.push(`يرجى إدخال ${titles['المقاول'] || 'المقاول'}.`);
    }
    if (model.isCoreVisible('نوع البلاغ') && !draft.reportType.trim()) {
      errs.push(`يرجى اختيار أو كتابة ${titles['نوع البلاغ'] || 'نوع البلاغ'}.`);
    }
    if (model.isCoreVisible('الموقع') && !draft.location.trim()) {
      errs.push(`يرجى إدخال ${titles['الموقع'] || 'الموقع'}.`);
    }
    if (model.isCoreVisible('أمر العمل \\ العملية') && !draft.workOrder.trim()) {
      errs.push(`يرجى إدخال ${titles['أمر العمل \\ العملية'] || 'أمر العمل \\ العملية'}.`);
    }
    if (model.isCoreVisible('تاريخ العملية') && !parseDateDDMMYYYY(draft.operationDate)) {
      errs.push('صيغة تاريخ العملية يجب أن تكون DD-MM-YYYY.');
    }
    for (const col of model.visibleCustomColumns) {
      const t: CustomColumnType = normalizeCustomColumnType(col.type);
      const val = (draft.customValues?.[col.id] ?? draft.customValues?.[col.name] ?? '').trim();
      if (val && t === 'number' && Number.isNaN(Number(val))) {
        errs.push(`الحقل "${col.name}" يجب أن يحتوي على رقم صالح.`);
      }
      if (val && t === 'date' && !parseDateDDMMYYYY(val)) {
        errs.push(`الحقل "${col.name}" يجب أن يكون بصيغة DD-MM-YYYY.`);
      }
    }
    return errs;
  }

  return validateReportDraft(draft, options);
}
