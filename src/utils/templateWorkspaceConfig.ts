import {
  BASE_EXCEL_SPEC_COLUMNS,
  createCustomColumn,
  normalizeCustomColumnType,
  removeCustomColumn,
  renameCustomColumn,
  updateCustomColumnType,
  type CustomColumn,
  type CustomColumnType,
} from './reportLogic';
import {
  DEFAULT_EXCEL_STYLE_CONFIG,
  normalizeExcelStyleConfig,
  type ExcelTableStyleConfig,
} from './excelStyleConfig';
import {
  sanitizeColumnWidthsMap,
  sanitizeExcelFilename,
  type TemplateFormattingBundle,
} from './excelExportStability';
import type { PublicSharedTemplate } from './templatesClient';

export const MAIN_WORKSPACE_TEMPLATE_ID = 'workspace';
export const TEMPLATE_SCHEMAS_STORAGE_KEY = 'balaghat_template_schemas_v1';

export interface TemplateWorkspaceSchema {
  templateId: string;
  revision?: number;
  updatedAt?: string;
  customColumns: CustomColumn[];
  columnOrder: string[];
  columnTitles: Record<string, string>;
  hiddenColumns: string[];
  columnWidths?: Record<string, number>;
  excelStyle: ExcelTableStyleConfig;
  excelFilename?: string;
}

export function mergeTemplateWorkspaceSchemaMaps(
  preferred: Record<string, TemplateWorkspaceSchema>,
  fallback: Record<string, TemplateWorkspaceSchema>,
): Record<string, TemplateWorkspaceSchema> {
  const merged = { ...fallback };
  for (const [templateId, candidate] of Object.entries(preferred)) {
    const existing = merged[templateId];
    if (!existing) {
      merged[templateId] = candidate;
      continue;
    }

    const candidateTime = Date.parse(candidate.updatedAt || '');
    const existingTime = Date.parse(existing.updatedAt || '');
    const normalizedCandidateTime = Number.isFinite(candidateTime) ? candidateTime : 0;
    const normalizedExistingTime = Number.isFinite(existingTime) ? existingTime : 0;
    if (normalizedCandidateTime !== normalizedExistingTime) {
      if (normalizedCandidateTime > normalizedExistingTime) merged[templateId] = candidate;
      continue;
    }

    const candidateRevision = Number.isSafeInteger(candidate.revision) ? candidate.revision! : -1;
    const existingRevision = Number.isSafeInteger(existing.revision) ? existing.revision! : -1;
    if (candidateRevision >= existingRevision) merged[templateId] = candidate;
  }
  return merged;
}

export interface TemplateSwitcherTarget {
  id: string;
  label: string;
  isMain: boolean;
  columnsCount?: number;
  category?: string;
}

function sanitizeColumnTitles(raw: Record<string, string> | undefined): Record<string, string> {
  const out: Record<string, string> = {};
  if (!raw || typeof raw !== 'object') return out;
  for (const [k, v] of Object.entries(raw)) {
    if (k && typeof v === 'string' && v.trim()) {
      out[k] = v.trim();
    }
  }
  return out;
}


/**
 * Actual columns of each builtin template kind (Youssef 2026-12-18:
 * Excel/analytics editors showed the reports-board columns inside
 * meter search / customers / flowmeter). Editors must show what the
 * selected template really contains — never filler from another one.
 */
export function builtinTemplateColumns(kind?: string): string[] | null {
  switch (kind) {
    case 'customer_info':
      return ['ACCOUNT ID', 'CUSTOMER NAME', 'STREET NAME', 'BRANCH NAME', 'DISTRICT NAME',
        'CUSTOMER CLASS', 'PREMISE TYPE', 'METER ID', 'METER STATUS', 'LAST METER READ',
        'DAILY AVERAGE', 'NO OF WATER SA', 'WATER SA STATUS', 'WATER SA CLASS',
        'NO OF SEWER SA', 'SEWER SA STATUS', 'SEWER SA CLASS', 'SMART METER',
        'CURRENT BALANCE', 'DUE AMOUNT', 'LAST METER CHANGE DATE', 'XYZ',
        'الهوية', 'الجوال', 'تاريخ الميلاد', 'صورة العداد', 'صورة الطبلون', 'صورة موقع العداد على البيت'];
    case 'meter_search':
      return ['رقم العداد', 'مصدر الرقم', 'اسم الملف', 'تاريخ التسجيل', 'مطابقة العميل',
        'رقم الحساب', 'العميل', 'الحي', 'حالة العداد', 'الإحداثي', 'صورة العداد'];
    case 'flowmeter_monthly':
      return ['المكان / المنطقة', 'الفلوميتر', 'القراءة قبل', 'القراءة بعد', 'الكمية',
        'التاريخ', 'ملاحظات', 'صورة الفلوميتر'];
    default:
      return null;
  }
}

export function createSchemaFromTemplate(
  templateId: string,
  tpl?: Partial<PublicSharedTemplate> | null,
  fallbackStyle: ExcelTableStyleConfig = DEFAULT_EXCEL_STYLE_CONFIG
): TemplateWorkspaceSchema {
  const customColumns: CustomColumn[] = Array.isArray(tpl?.customColumns)
    ? tpl.customColumns
        .filter((c) => c && typeof c.name === 'string' && c.name.trim())
        .map((c, idx) => ({
          id: typeof c.id === 'string' && c.id.trim() ? c.id.trim() : `col_tpl_${idx + 1}`,
          name: c.name.trim(),
          type: normalizeCustomColumnType(c.type),
        }))
    : [];

  const columnOrder: string[] = [
    ...(builtinTemplateColumns(tpl?.kind) ?? BASE_EXCEL_SPEC_COLUMNS),
    ...customColumns.map((c) => c.id),
  ];

  const excelStyle = tpl?.excelStyle
    ? normalizeExcelStyleConfig({ ...fallbackStyle, ...tpl.excelStyle })
    : { ...fallbackStyle };

  const baseName = (tpl?.name || tpl?.programName || '').trim();
  const excelFilename = baseName ? sanitizeExcelFilename(baseName) : undefined;

  const hiddenColumns = Array.isArray(tpl?.hiddenColumns)
    ? Array.from(new Set(tpl.hiddenColumns.filter((k): k is string => typeof k === 'string' && k.trim().length > 0)))
    : [];

  return {
    templateId,
    customColumns,
    columnOrder: Array.from(new Set(columnOrder)),
    columnTitles: sanitizeColumnTitles(tpl?.columnTitles),
    hiddenColumns,
    columnWidths: {},
    excelStyle,
    ...(excelFilename ? { excelFilename } : {}),
  };
}

export function normalizeTemplateWorkspaceSchema(
  templateId: string,
  raw: unknown,
  fallbackTpl?: Partial<PublicSharedTemplate> | null
): TemplateWorkspaceSchema {
  const base = createSchemaFromTemplate(templateId, fallbackTpl);
  if (!raw || typeof raw !== 'object') return base;
  const obj = raw as Partial<TemplateWorkspaceSchema>;

  const customColumns: CustomColumn[] = Array.isArray(obj.customColumns)
    ? obj.customColumns
        .filter((c): c is CustomColumn => Boolean(c && typeof c.id === 'string' && typeof c.name === 'string' && c.id.trim() && c.name.trim()))
        .map((c) => ({
          id: c.id.trim(),
          name: c.name.trim(),
          type: normalizeCustomColumnType(c.type),
        }))
    : base.customColumns;

  const rawColumnOrder =
    Array.isArray(obj.columnOrder) && obj.columnOrder.length > 0
      ? obj.columnOrder.filter((k): k is string => typeof k === 'string' && k.trim().length > 0).map((k) => k.trim())
      : [...base.columnOrder, ...customColumns.map((c) => c.id)];
  const columnOrder = Array.from(new Set(rawColumnOrder));

  const columnTitles =
    obj.columnTitles && typeof obj.columnTitles === 'object'
      ? sanitizeColumnTitles(obj.columnTitles)
      : base.columnTitles;

  const hiddenColumns = Array.isArray(obj.hiddenColumns)
    ? Array.from(new Set(obj.hiddenColumns.filter((k): k is string => typeof k === 'string' && k.trim().length > 0)))
    : [];

  const columnWidths = sanitizeColumnWidthsMap(obj.columnWidths);

  const excelStyle = obj.excelStyle
    ? normalizeExcelStyleConfig(obj.excelStyle)
    : base.excelStyle;

  return {
    templateId,
    ...(Number.isSafeInteger(obj.revision) && typeof obj.revision === 'number'
      ? { revision: Math.max(0, obj.revision) }
      : {}),
    ...(typeof obj.updatedAt === 'string' && Number.isFinite(Date.parse(obj.updatedAt))
      ? { updatedAt: new Date(obj.updatedAt).toISOString() }
      : {}),
    customColumns,
    columnOrder,
    columnTitles,
    hiddenColumns,
    columnWidths,
    excelStyle,
    ...(typeof obj.excelFilename === 'string' && obj.excelFilename.trim()
      ? { excelFilename: sanitizeExcelFilename(obj.excelFilename) }
      : base.excelFilename
      ? { excelFilename: base.excelFilename }
      : {}),
  };
}

export function loadTemplateSchemasMap(): Record<string, TemplateWorkspaceSchema> {
  if (typeof window === 'undefined') return {};
  try {
    const raw = localStorage.getItem(TEMPLATE_SCHEMAS_STORAGE_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw);
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return {};
    const result: Record<string, TemplateWorkspaceSchema> = {};
    for (const [key, value] of Object.entries(parsed as Record<string, unknown>)) {
      if (key && key !== MAIN_WORKSPACE_TEMPLATE_ID) {
        result[key] = normalizeTemplateWorkspaceSchema(key, value);
      }
    }
    return result;
  } catch {
    return {};
  }
}

export function saveTemplateSchemasMap(map: Record<string, TemplateWorkspaceSchema>): void {
  if (typeof window === 'undefined') return;
  try {
    localStorage.setItem(TEMPLATE_SCHEMAS_STORAGE_KEY, JSON.stringify(map));
  } catch {
    // ignore storage quota errors
  }
}

export function resolveTargetSchema(
  targetId: string,
  mainSchema: TemplateWorkspaceSchema,
  schemasMap: Record<string, TemplateWorkspaceSchema>,
  templateTab?: { id: string; name: string; template: Partial<PublicSharedTemplate> } | null
): TemplateWorkspaceSchema {
  if (!targetId || targetId === MAIN_WORKSPACE_TEMPLATE_ID) {
    return mainSchema;
  }
  const existing = schemasMap[targetId];
  if (existing) {
    // Migrate schemas created before builtin adaptation: if a builtin
    // template still carries the reports-board columns, swap in its
    // real columns, preserving custom additions/titles/style.
    const builtinCols = builtinTemplateColumns(templateTab?.template?.kind);
    if (builtinCols && existing.columnOrder.some((c) => (BASE_EXCEL_SPEC_COLUMNS as readonly string[]).includes(c))) {
      const customIds = existing.customColumns.map((c) => c.id);
      return {
        ...existing,
        columnOrder: [...builtinCols, ...customIds.filter((id) => !builtinCols.includes(id))],
        hiddenColumns: existing.hiddenColumns.filter((c) => builtinCols.includes(c) || customIds.includes(c)),
      };
    }
    return existing;
  }
  return createSchemaFromTemplate(targetId, templateTab?.template, mainSchema.excelStyle);
}

export function mutateSchemaColumnOrder(
  schema: TemplateWorkspaceSchema,
  newOrder: string[]
): TemplateWorkspaceSchema {
  return {
    ...schema,
    columnOrder: [...newOrder],
  };
}

export function mutateSchemaRenameColumn(
  schema: TemplateWorkspaceSchema,
  columnKey: string,
  rawTitle: string
): { schema: TemplateWorkspaceSchema; error?: string } {
  const trimmed = rawTitle.trim();
  if (!trimmed) {
    return { schema, error: 'اسم العمود مطلوب' };
  }
  const custom = schema.customColumns.find(
    (c) => c.id === columnKey || c.name === columnKey
  );
  if (custom) {
    const res = renameCustomColumn(custom.id, trimmed, schema.customColumns);
    if (res.error) {
      return { schema, error: res.error };
    }
    return {
      schema: {
        ...schema,
        customColumns: res.columns,
        columnTitles: {
          ...schema.columnTitles,
          [columnKey]: trimmed,
        },
      },
    };
  }
  return {
    schema: {
      ...schema,
      columnTitles: {
        ...schema.columnTitles,
        [columnKey]: trimmed,
      },
    },
  };
}

export function mutateSchemaAddCustomColumn(
  schema: TemplateWorkspaceSchema,
  rawName: string,
  rawType: CustomColumnType = 'text'
): { schema: TemplateWorkspaceSchema; addedColumn?: CustomColumn; error?: string } {
  const colType = normalizeCustomColumnType(rawType);
  const res = createCustomColumn(rawName, schema.customColumns, colType);
  if (res.error || !res.column) {
    return { schema, error: res.error };
  }
  const added = res.column;
  const baseOrder =
    schema.columnOrder.length > 0 ? schema.columnOrder : [...BASE_EXCEL_SPEC_COLUMNS];
  return {
    schema: {
      ...schema,
      customColumns: [...schema.customColumns, added],
      columnOrder: baseOrder.includes(added.id) ? baseOrder : [...baseOrder, added.id],
    },
    addedColumn: added,
  };
}

export function mutateSchemaChangeCustomColumnType(
  schema: TemplateWorkspaceSchema,
  columnId: string,
  rawType: CustomColumnType
): TemplateWorkspaceSchema {
  const nextType = normalizeCustomColumnType(rawType);
  return {
    ...schema,
    customColumns: updateCustomColumnType(columnId, nextType, schema.customColumns),
  };
}

export function mutateSchemaDeleteCustomColumn(
  schema: TemplateWorkspaceSchema,
  columnId: string
): TemplateWorkspaceSchema {
  const prevCol = schema.customColumns.find((c) => c.id === columnId);
  const nextTitles = { ...schema.columnTitles };
  delete nextTitles[columnId];
  if (prevCol) delete nextTitles[prevCol.name];
  const nextWidths = { ...(schema.columnWidths || {}) };
  delete nextWidths[columnId];
  if (prevCol) delete nextWidths[prevCol.name];
  return {
    ...schema,
    customColumns: removeCustomColumn(columnId, schema.customColumns),
    columnOrder: schema.columnOrder.filter((k) => k !== columnId && k !== prevCol?.name),
    hiddenColumns: schema.hiddenColumns.filter((k) => k !== columnId && k !== prevCol?.name),
    columnTitles: nextTitles,
    columnWidths: nextWidths,
  };
}

export function mutateSchemaDeleteAnyColumn(
  schema: TemplateWorkspaceSchema,
  colKey: string,
  isCustom: boolean,
  customId?: string
): TemplateWorkspaceSchema {
  if (isCustom && customId) {
    return mutateSchemaDeleteCustomColumn(schema, customId);
  }
  if (schema.hiddenColumns.includes(colKey)) return schema;
  return {
    ...schema,
    hiddenColumns: [...schema.hiddenColumns, colKey],
  };
}

export function mutateSchemaRestoreHiddenColumn(
  schema: TemplateWorkspaceSchema,
  colKey: string
): TemplateWorkspaceSchema {
  return {
    ...schema,
    hiddenColumns: schema.hiddenColumns.filter((k) => k !== colKey),
  };
}

export function mutateSchemaRestoreAllColumns(
  schema: TemplateWorkspaceSchema
): TemplateWorkspaceSchema {
  return {
    ...schema,
    hiddenColumns: [],
  };
}

export function mutateSchemaColumnWidth(
  schema: TemplateWorkspaceSchema,
  colKey: string,
  width: number | null
): TemplateWorkspaceSchema {
  const nextWidths = { ...(schema.columnWidths || {}) };
  const cleanKey = colKey.trim();
  if (!cleanKey) return schema;
  if (width === null || !Number.isFinite(width) || width <= 0) {
    delete nextWidths[cleanKey];
  } else {
    nextWidths[cleanKey] = Math.round(Math.min(80, Math.max(6, width)) * 10) / 10;
  }
  return {
    ...schema,
    columnWidths: nextWidths,
  };
}

export function mutateSchemaExcelFilename(
  schema: TemplateWorkspaceSchema,
  rawFilename: string
): TemplateWorkspaceSchema {
  const trimmed = rawFilename.trim();
  if (!trimmed) {
    const next = { ...schema };
    delete next.excelFilename;
    return next;
  }
  return {
    ...schema,
    excelFilename: sanitizeExcelFilename(trimmed),
  };
}

export function applyFormattingBundleToSchema(
  schema: TemplateWorkspaceSchema,
  bundle: TemplateFormattingBundle,
  options?: { includeStructure?: boolean }
): TemplateWorkspaceSchema {
  const includeStructure = options?.includeStructure ?? true;
  const next: TemplateWorkspaceSchema = {
    ...schema,
    excelStyle: normalizeExcelStyleConfig(bundle.excelStyle),
    ...(bundle.excelFilename ? { excelFilename: sanitizeExcelFilename(bundle.excelFilename) } : {}),
  };
  if (includeStructure) {
    if (bundle.columnWidths) {
      next.columnWidths = sanitizeColumnWidthsMap(bundle.columnWidths);
    }
    if (bundle.columnTitles) {
      next.columnTitles = sanitizeColumnTitles({
        ...schema.columnTitles,
        ...bundle.columnTitles,
      });
    }
    if (Array.isArray(bundle.columnOrder) && bundle.columnOrder.length > 0) {
      next.columnOrder = Array.from(new Set(bundle.columnOrder));
    }
    if (Array.isArray(bundle.hiddenColumns)) {
      next.hiddenColumns = Array.from(new Set(bundle.hiddenColumns));
    }
  }
  return next;
}

export function getCycleTemplateTargetId(
  targets: Array<{ id: string }>,
  currentId: string,
  direction: 'prev' | 'next'
): string {
  if (targets.length === 0) return currentId;
  const idx = targets.findIndex((t) => t.id === currentId);
  if (idx === -1) return targets[0].id;
  const delta = direction === 'next' ? 1 : -1;
  const nextIdx = (idx + delta + targets.length) % targets.length;
  return targets[nextIdx].id;
}
