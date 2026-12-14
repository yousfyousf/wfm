import type * as ExcelJS from 'exceljs';
import {loadExcelJS} from './exceljsLazy';
import type { SupportedLanguage } from './i18n';
import type { CustomColumn, CustomColumnType } from './reportLogic';
import {
  DEFAULT_EXCEL_STYLE_CONFIG,
  normalizeExcelStyleConfig,
  type ExcelTableStyleConfig,
} from './excelStyleConfig';
import {
  DEFAULT_ANALYTICS_PANELS,
  normalizeAnalyticsPanels,
  type AnalyticsPanelConfigItem,
} from './analyticsConfig';
import type {
  PublicSharedTemplate,
  SharedTemplateCategory,
} from './templatesClient';
import {
  FLOWMETER_PHOTO_CUSTOM_KEY,
  FLOWMETER_READING_CUSTOM_KEY,
  isFlowmeterTemplate,
} from './flowmeterLogic';

export const EXPORTED_TEMPLATE_SCHEMA_VERSION = 'balaghat-template-v1' as const;
export const PREVIOUS_TEMPLATE_SNAPSHOT_KEY = 'balaghat_prev_template_snapshot_v1';

const CONTROL_CHARS_RE = /[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g;
const DISALLOWED_OBJECT_KEYS = new Set(['__proto__', 'constructor', 'prototype']);

export const FORBIDDEN_PERSONAL_DATA_KEYS = new Set([
  'reports',
  'records',
  'bio',
  'avatarDataUrl',
  'posts',
  'chatMessages',
  'chats',
  'activityLogs',
  'operatorPhone',
  'phone',
  'email',
  'operatorName',
  'deviceId',
  'triedBy',
  'createdByPhone',
  'createdByDeviceId',
  'beforeImageDataUrl',
  'afterImageDataUrl',
]);

export interface PortableTemplateSchema {
  schemaVersion: typeof EXPORTED_TEMPLATE_SCHEMA_VERSION;
  exportedAt: string;
  name: string;
  description: string;
  category: SharedTemplateCategory;
  programName: string;
  columnTitles: Record<string, string>;
  customColumns: Array<{
    id: string;
    name: string;
    type: CustomColumnType;
  }>;
  hiddenColumns?: string[];
  excelStyle?: ExcelTableStyleConfig;
  analyticsLayout?: {
    panels: AnalyticsPanelConfigItem[];
  };
}

export interface ImportedTemplateSummary {
  sourceFormat: 'json' | 'xlsx' | 'csv';
  coreTitlesCount: number;
  customColumnsCount: number;
  hasExcelStyle: boolean;
  hasAnalyticsLayout: boolean;
  detectedHeaders: string[];
}

export interface TemplateParseOutcome {
  ok: boolean;
  template?: PortableTemplateSchema;
  summary?: ImportedTemplateSummary;
  warnings?: string[];
  error?: string;
}

export interface TemplateRollbackSnapshot {
  savedAt: string;
  appliedTemplateName: string;
  programName: string;
  columnTitles: Record<string, string>;
  customColumns: CustomColumn[];
  excelStyle: ExcelTableStyleConfig;
  analyticsPanels: AnalyticsPanelConfigItem[];
}

const rollbackMemoryMap = new Map<string, TemplateRollbackSnapshot>();

function sanitizeLabel(raw: unknown, maxLen: number): string {
  if (typeof raw !== 'string') return '';
  return raw.replace(CONTROL_CHARS_RE, '').trim().slice(0, maxLen);
}

function sanitizeColumnType(raw: unknown): CustomColumnType {
  if (raw === 'number' || raw === 'date' || raw === 'time' || raw === 'image') {
    return raw;
  }
  return 'text';
}

function sanitizeCategory(raw: unknown): SharedTemplateCategory {
  if (
    raw === 'complaints' ||
    raw === 'pumping' ||
    raw === 'levels' ||
    raw === 'excel_style' ||
    raw === 'custom'
  ) {
    return raw;
  }
  return 'custom';
}

function sanitizeColumnTitlesRecord(raw: unknown): Record<string, string> {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return {};
  const clean: Record<string, string> = {};
  let count = 0;
  for (const [k, v] of Object.entries(raw as Record<string, unknown>)) {
    if (count >= 40) break;
    if (DISALLOWED_OBJECT_KEYS.has(k) || FORBIDDEN_PERSONAL_DATA_KEYS.has(k)) continue;
    const cleanKey = sanitizeLabel(k, 60);
    const cleanVal = sanitizeLabel(v, 60);
    if (cleanKey && cleanVal) {
      clean[cleanKey] = cleanVal;
      count += 1;
    }
  }
  return clean;
}

function sanitizeCustomColumnsArray(
  raw: unknown
): Array<{ id: string; name: string; type: CustomColumnType }> {
  if (!Array.isArray(raw)) return [];
  const out: Array<{ id: string; name: string; type: CustomColumnType }> = [];
  const seenNames = new Set<string>();
  const seenIds = new Set<string>();

  for (const item of raw.slice(0, 40)) {
    if (!item || typeof item !== 'object' || Array.isArray(item)) continue;
    const col = item as Record<string, unknown>;
    const name = sanitizeLabel(col.name, 60);
    if (!name) continue;
    const normName = name.toLowerCase();
    if (seenNames.has(normName)) continue;
    seenNames.add(normName);

    let id = sanitizeLabel(col.id, 60);
    if (!id || seenIds.has(id)) {
      id = createDeterministicColumnId(name, out.length);
    }
    seenIds.add(id);

    out.push({
      id,
      name,
      type: sanitizeColumnType(col.type),
    });
  }
  return out;
}

export function createDeterministicColumnId(headerName: string, index: number = 0): string {
  const ascii = headerName
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '')
    .slice(0, 22);
  let hash = 0;
  for (let i = 0; i < headerName.length; i += 1) {
    hash = ((hash << 5) - hash + headerName.charCodeAt(i)) | 0;
  }
  const hex = (hash >>> 0).toString(16).padStart(6, '0');
  return `col_tpl_${ascii || 'field'}_${hex}_${index}`;
}

export function inferCustomColumnTypeFromHeader(header: string): CustomColumnType {
  const norm = header.trim().toLowerCase();
  if (!norm) return 'text';
  if (
    norm.includes('صورة') ||
    norm.includes('صوره') ||
    norm.includes('مرفق') ||
    norm.includes('photo') ||
    norm.includes('image') ||
    norm.includes('img')
  ) {
    return 'image';
  }
  if (
    norm.includes('تاريخ') ||
    norm.includes('date') ||
    norm.includes('يوم') ||
    norm.includes('day')
  ) {
    return 'date';
  }
  if (
    norm.includes('وقت') ||
    norm.includes('ساعة') ||
    norm.includes('time') ||
    norm.includes('hour')
  ) {
    return 'time';
  }
  if (
    norm.includes('كمية') ||
    norm.includes('مقدار') ||
    norm.includes('قراءة') ||
    norm.includes('قراءه') ||
    norm.includes('فولوميتر') ||
    norm.includes('عدد') ||
    norm.includes('منسوب') ||
    norm.includes('ضغط') ||
    norm.includes('سعة') ||
    norm.includes('مدة') ||
    norm.includes('متر') ||
    norm.includes('نسبة') ||
    norm.includes('reading') ||
    norm.includes('flowmeter') ||
    norm.includes('qty') ||
    norm.includes('quantity') ||
    norm.includes('volume') ||
    norm.includes('amount') ||
    norm.includes('level') ||
    norm.includes('count') ||
    norm.includes('minutes') ||
    norm.includes('delay') ||
    norm.includes('score') ||
    norm.includes('rate')
  ) {
    return 'number';
  }
  return 'text';
}

/**
 * Schema Compatibility & Normalization Layer:
 * Ensures any imported, shared, or custom template conforms to a valid editable schema
 * with normalized column titles, deduplicated & properly typed custom columns, and flowmeter support.
 */
export function normalizeAndEnsureTemplateCompatibility(
  input: Omit<Partial<PortableTemplateSchema>, 'excelStyle' | 'analyticsLayout'> &
    Omit<Partial<PublicSharedTemplate>, 'excelStyle' | 'analyticsLayout'> & {
      excelStyle?: Partial<ExcelTableStyleConfig>;
      analyticsLayout?: { panels?: AnalyticsPanelConfigItem[] };
    },
  options?: { ensureFlowmeterReadingColumn?: boolean }
): PortableTemplateSchema {
  const rawName = sanitizeLabel(input.name, 90);
  const rawProgram = sanitizeLabel(input.programName, 80);
  const resolvedProgram = rawProgram || rawName || 'قالب مخصص';
  const resolvedName = rawName || resolvedProgram;

  const columnTitles = sanitizeColumnTitlesRecord(input.columnTitles);
  const rawCols = Array.isArray(input.customColumns) ? input.customColumns : [];
  const normalizedCols = sanitizeCustomColumnsArray(
    rawCols.map((col) => {
      if (!col || typeof col !== 'object') return col;
      const inferred = inferCustomColumnTypeFromHeader(String(col.name || ''));
      const explicitType = col.type ? sanitizeColumnType(col.type) : inferred;
      const finalType =
        explicitType === 'text' && inferred !== 'text' ? inferred : explicitType;
      return {
        ...col,
        type: finalType,
      };
    })
  );

  const detectedFlowmeter = isFlowmeterTemplate({
    programName: resolvedProgram,
    templateName: resolvedName,
    category: input.category,
    columnTitles,
    customColumns: normalizedCols,
  });

  if (
    detectedFlowmeter &&
    options?.ensureFlowmeterReadingColumn !== false &&
    !normalizedCols.some(
      (c) =>
        c.id === FLOWMETER_READING_CUSTOM_KEY ||
        /قراءة|فولوميتر|reading|flowmeter/i.test(c.name)
    )
  ) {
    normalizedCols.unshift({
      id: FLOWMETER_READING_CUSTOM_KEY,
      name: 'قراءة الفولوميتر',
      type: 'number',
    });
  }

  const hiddenColumns = Array.isArray(input.hiddenColumns)
    ? Array.from(
        new Set(
          input.hiddenColumns
            .map((k) => sanitizeLabel(k, 60))
            .filter(Boolean)
        )
      )
    : undefined;

  const category = detectedFlowmeter
    ? 'pumping'
    : sanitizeCategory(input.category);

  const excelStyle = input.excelStyle
    ? normalizeExcelStyleConfig(input.excelStyle)
    : undefined;

  const rawPanels = (input.analyticsLayout as { panels?: AnalyticsPanelConfigItem[] } | undefined)
    ?.panels;
  const analyticsLayout =
    Array.isArray(rawPanels) && rawPanels.length > 0
      ? { panels: normalizeAnalyticsPanels(rawPanels) }
      : undefined;

  const exportedAt =
    typeof input.exportedAt === 'string' && !Number.isNaN(Date.parse(input.exportedAt))
      ? new Date(input.exportedAt).toISOString()
      : new Date().toISOString();

  return {
    schemaVersion: EXPORTED_TEMPLATE_SCHEMA_VERSION,
    exportedAt,
    name: resolvedName,
    description: sanitizeLabel(input.description || '', 300),
    category,
    programName: resolvedProgram,
    columnTitles,
    customColumns: normalizedCols,
    ...(hiddenColumns && hiddenColumns.length > 0 ? { hiddenColumns } : {}),
    ...(excelStyle ? { excelStyle } : {}),
    ...(analyticsLayout ? { analyticsLayout } : {}),
  };
}

/**
 * Serializes ONLY safe structural template fields (strictly excluding reports, bios, avatars, posts, chats, phones).
 */
export function buildPortableTemplateSchema(input: {
  name: string;
  description?: string;
  category?: SharedTemplateCategory;
  programName: string;
  columnTitles: Record<string, string>;
  customColumns: CustomColumn[];
  excelStyle?: Partial<ExcelTableStyleConfig>;
  analyticsPanels?: AnalyticsPanelConfigItem[];
}): PortableTemplateSchema {
  const cleanName =
    sanitizeLabel(input.name, 90) ||
    sanitizeLabel(input.programName, 90) ||
    'قالب مخصص';
  const cleanProgram = sanitizeLabel(input.programName, 80) || cleanName;
  const cleanColumnTitles = sanitizeColumnTitlesRecord(input.columnTitles);
  const cleanCustomColumns = sanitizeCustomColumnsArray(input.customColumns);
  const normalizedStyle = input.excelStyle
    ? normalizeExcelStyleConfig(input.excelStyle)
    : undefined;
  const normalizedPanels =
    Array.isArray(input.analyticsPanels) && input.analyticsPanels.length > 0
      ? normalizeAnalyticsPanels(input.analyticsPanels)
      : undefined;

  return {
    schemaVersion: EXPORTED_TEMPLATE_SCHEMA_VERSION,
    exportedAt: new Date().toISOString(),
    name: cleanName,
    description: sanitizeLabel(input.description || '', 300),
    category: sanitizeCategory(input.category),
    programName: cleanProgram,
    columnTitles: cleanColumnTitles,
    customColumns: cleanCustomColumns,
    ...(normalizedStyle ? { excelStyle: normalizedStyle } : {}),
    ...(normalizedPanels ? { analyticsLayout: { panels: normalizedPanels } } : {}),
  };
}

export function buildPortableTemplateJson(
  input: Parameters<typeof buildPortableTemplateSchema>[0]
): string {
  const schema = buildPortableTemplateSchema(input);
  return JSON.stringify(schema, null, 2);
}

/**
 * Converts a PortableTemplateSchema into a PublicSharedTemplate object compatible with handleApplySharedTemplate and publishUiTemplate.
 */
export function toApplicableSharedTemplate(
  schema: PortableTemplateSchema
): PublicSharedTemplate {
  const normalized = normalizeAndEnsureTemplateCompatibility(schema);
  return {
    id: `imported_${Date.now().toString(36)}`,
    name: normalized.name,
    description: normalized.description,
    category: normalized.category,
    programName: normalized.programName,
    columnTitles: normalized.columnTitles,
    customColumns: normalized.customColumns,
    ...(normalized.excelStyle ? { excelStyle: normalized.excelStyle } : {}),
    ...(normalized.analyticsLayout ? { analyticsLayout: normalized.analyticsLayout } : {}),
    createdByName: 'قالب مستورد',
    createdAt: normalized.exportedAt,
    updatedAt: normalized.exportedAt,
    isActive: true,
    trialsCount: 0,
  };
}

export function parseAndValidateTemplateJson(
  rawText: string,
  lang: SupportedLanguage = 'ar'
): TemplateParseOutcome {
  const isEn = lang === 'en';
  if (typeof rawText !== 'string' || !rawText.trim()) {
    return {
      ok: false,
      error: isEn
        ? 'The template file is empty.'
        : 'ملف القالب فارغ ولا يحتوي على بيانات.',
    };
  }
  if (rawText.length > 1_500_000) {
    return {
      ok: false,
      error: isEn
        ? 'Template JSON exceeds maximum allowed size.'
        : 'حجم ملف القالب يتجاوز الحد المسموح به.',
    };
  }

  let parsedUnknown: unknown;
  try {
    parsedUnknown = JSON.parse(rawText, (key, value) => {
      if (DISALLOWED_OBJECT_KEYS.has(key) || FORBIDDEN_PERSONAL_DATA_KEYS.has(key)) {
        return undefined;
      }
      return value;
    });
  } catch {
    return {
      ok: false,
      error: isEn
        ? 'Invalid or corrupted JSON file. Could not parse template structure.'
        : 'ملف JSON تالف أو غير صالح — تعذر قراءة بنية القالب.',
    };
  }

  if (!parsedUnknown || typeof parsedUnknown !== 'object' || Array.isArray(parsedUnknown)) {
    return {
      ok: false,
      error: isEn
        ? 'Invalid template format: expected a JSON object.'
        : 'صيغة القالب غير صالحة: يجب أن يكون الملف كائن JSON منظم.',
    };
  }

  const obj = parsedUnknown as Record<string, unknown>;

  if (
    obj.schemaVersion !== undefined &&
    typeof obj.schemaVersion === 'string' &&
    obj.schemaVersion.trim() &&
    obj.schemaVersion !== EXPORTED_TEMPLATE_SCHEMA_VERSION &&
    obj.schemaVersion !== '1' &&
    obj.schemaVersion !== '1.0'
  ) {
    return {
      ok: false,
      error: isEn
        ? `Unsupported template schemaVersion "${obj.schemaVersion}".`
        : `إصدار بنية القالب غير مدعوم (${obj.schemaVersion}).`,
    };
  }

  const rawName = sanitizeLabel(obj.name, 90);
  const rawProgramName = sanitizeLabel(obj.programName, 80);
  const columnTitles = sanitizeColumnTitlesRecord(obj.columnTitles);
  const customColumns = sanitizeCustomColumnsArray(obj.customColumns);

  const hasExcelStyleKey =
    Boolean(obj.excelStyle && typeof obj.excelStyle === 'object' && !Array.isArray(obj.excelStyle));
  const excelStyle = hasExcelStyleKey
    ? normalizeExcelStyleConfig(obj.excelStyle as Partial<ExcelTableStyleConfig>)
    : undefined;

  let analyticsPanels: AnalyticsPanelConfigItem[] | undefined;
  const rawAnalytics = obj.analyticsLayout;
  if (
    rawAnalytics &&
    typeof rawAnalytics === 'object' &&
    !Array.isArray(rawAnalytics) &&
    Array.isArray((rawAnalytics as Record<string, unknown>).panels)
  ) {
    analyticsPanels = normalizeAnalyticsPanels(
      (rawAnalytics as { panels: Array<{ id?: string; visible?: boolean; order?: number }> }).panels
    );
  } else if (Array.isArray(obj.analyticsPanels)) {
    analyticsPanels = normalizeAnalyticsPanels(
      obj.analyticsPanels as Array<{ id?: string; visible?: boolean; order?: number }>
    );
  }

  const hasAnySchemaContent =
    Boolean(rawProgramName) ||
    Object.keys(columnTitles).length > 0 ||
    customColumns.length > 0 ||
    Boolean(excelStyle) ||
    Boolean(analyticsPanels);

  if (!hasAnySchemaContent) {
    return {
      ok: false,
      error: isEn
        ? 'This JSON file does not contain valid template definitions (programName, columnTitles, customColumns, or styles).'
        : 'الملف لا يحتوي على تعريفات قالب صالحة (اسم البرنامج أو الأعمدة أو تنسيق الإكسيل أو التحليلات).',
    };
  }

  const resolvedName = rawName || rawProgramName || (isEn ? 'Imported Template' : 'قالب مستورد');
  const resolvedProgram = rawProgramName || resolvedName;

  const template: PortableTemplateSchema = {
    schemaVersion: EXPORTED_TEMPLATE_SCHEMA_VERSION,
    exportedAt:
      typeof obj.exportedAt === 'string' && !Number.isNaN(Date.parse(obj.exportedAt))
        ? new Date(obj.exportedAt).toISOString()
        : new Date().toISOString(),
    name: resolvedName,
    description: sanitizeLabel(obj.description, 300),
    category: sanitizeCategory(obj.category),
    programName: resolvedProgram,
    columnTitles,
    customColumns,
    ...(excelStyle ? { excelStyle } : {}),
    ...(analyticsPanels ? { analyticsLayout: { panels: analyticsPanels } } : {}),
  };

  const detectedHeaders = [
    ...Object.values(columnTitles),
    ...customColumns.map((c) => c.name),
  ];

  return {
    ok: true,
    template,
    summary: {
      sourceFormat: 'json',
      coreTitlesCount: Object.keys(columnTitles).length,
      customColumnsCount: customColumns.length,
      hasExcelStyle: Boolean(excelStyle),
      hasAnalyticsLayout: Boolean(analyticsPanels),
      detectedHeaders,
    },
  };
}

const IGNORED_SEQ_HEADERS = new Set([
  '#',
  'م',
  'ت',
  'تسلسل',
  'مسلسل',
  'الرقم',
  'no',
  'no.',
  'seq',
  'index',
  'id',
  'sn',
]);

const SKIPPED_FIXED_SYSTEM_HEADERS = new Set([
  'تاريخ بدء البلاغ',
  'وقت بدء البلاغ',
  'وقت الاستلام',
  'وقت الاستلام في الواتساب',
  'تاريخ الإسناد',
  'تاريخ الاسناد',
  'وقت الإسناد',
  'وقت الاسناد',
  'مدة الإسناد',
  'تأخير الإسناد',
  'دقائق التأخير',
  'حالة البلاغ',
  'الحالة',
  'صورة قبل',
  'صورة بعد',
  'صورة ما قبل العمل',
  'صورة ما بعد الإنجاز',
  'before photo',
  'after photo',
  'status',
  'delay',
  'assignment delay',
  'operation date',
  'operation start time',
  'whatsapp received time',
  'assignment date',
  'assignment time',
]);

const CORE_TITLE_MATCHERS: Array<{ coreKey: string; patterns: string[] }> = [
  {
    coreKey: 'المقاول',
    patterns: ['المقاول', 'اسم المقاول', 'الجهة', 'المحطة', 'الفريق', 'contractor', 'entity', 'station'],
  },
  {
    coreKey: 'نوع البلاغ',
    patterns: ['نوع البلاغ', 'التصنيف', 'النوع', 'نوع الضخ', 'نوع الخزان', 'report type', 'category'],
  },
  {
    coreKey: 'الموقع',
    patterns: ['الموقع', 'العنوان', 'الحي', 'المنطقة', 'location', 'site', 'address'],
  },
  {
    coreKey: 'أمر العمل \\ العملية',
    patterns: ['أمر العمل', 'امر العمل', 'العملية', 'ccb', 'ccw', 'work order', 'order #', 'meter', 'sensor'],
  },
  {
    coreKey: 'مشكلة البلاغ',
    patterns: ['مشكلة البلاغ', 'تفاصيل البلاغ', 'تفاصيل المشكلة', 'الوصف', 'القراءة', 'كمية الضخ', 'منسوب', 'issue details', 'description', 'reading', 'volume'],
  },
  {
    coreKey: 'مشكلة الإسناد',
    patterns: ['مشكلة الإسناد', 'سبب التأخير', 'ملاحظات الإسناد', 'ملاحظات التشغيل', 'delay reason', 'operational notes', 'notes'],
  },
];

function matchCoreColumnKey(header: string): string | null {
  const norm = header.trim().toLowerCase();
  if (!norm) return null;
  for (const entry of CORE_TITLE_MATCHERS) {
    if (entry.patterns.some((p) => norm === p || norm.includes(p))) {
      return entry.coreKey;
    }
  }
  return null;
}

function parseCsvRows(text: string): string[][] {
  const cleaned = text.replace(/^\uFEFF/, '');
  const firstLine = cleaned.split(/\r?\n/)[0] || '';
  const commaCount = (firstLine.match(/,/g) || []).length;
  const semiCount = (firstLine.match(/;/g) || []).length;
  const tabCount = (firstLine.match(/\t/g) || []).length;
  const delimiter = tabCount > commaCount && tabCount >= semiCount ? '\t' : semiCount > commaCount ? ';' : ',';

  const rows: string[][] = [];
  let row: string[] = [];
  let cell = '';
  let inQuotes = false;

  for (let i = 0; i < cleaned.length; i += 1) {
    const ch = cleaned[i];
    if (inQuotes) {
      if (ch === '"' && cleaned[i + 1] === '"') {
        cell += '"';
        i += 1;
      } else if (ch === '"') {
        inQuotes = false;
      } else {
        cell += ch;
      }
      continue;
    }

    if (ch === '"') {
      inQuotes = true;
    } else if (ch === delimiter) {
      row.push(cell.trim());
      cell = '';
    } else if (ch === '\r') {
      if (cleaned[i + 1] === '\n') i += 1;
      row.push(cell.trim());
      if (row.some((v) => v.length > 0)) rows.push(row);
      row = [];
      cell = '';
      if (rows.length >= 10) break;
    } else if (ch === '\n') {
      row.push(cell.trim());
      if (row.some((v) => v.length > 0)) rows.push(row);
      row = [];
      cell = '';
      if (rows.length >= 10) break;
    } else {
      cell += ch;
    }
  }

  if (cell.length > 0 || row.length > 0) {
    row.push(cell.trim());
    if (row.some((v) => v.length > 0)) rows.push(row);
  }
  return rows;
}

function extractCellDisplayText(rawValue: unknown): string {
  if (rawValue === null || rawValue === undefined) return '';
  if (typeof rawValue === 'string' || typeof rawValue === 'number' || typeof rawValue === 'boolean') {
    return sanitizeLabel(String(rawValue), 60);
  }
  if (typeof rawValue === 'object') {
    const obj = rawValue as Record<string, unknown>;
    if (Array.isArray(obj.richText)) {
      return sanitizeLabel(
        obj.richText.map((part) => String((part as { text?: unknown }).text || '')).join(''),
        60
      );
    }
    if (typeof obj.text === 'string') return sanitizeLabel(obj.text, 60);
    if (obj.result !== undefined) return extractCellDisplayText(obj.result);
  }
  return '';
}

function pickBestHeaderRow(candidateRows: string[][]): string[] {
  let bestRow: string[] = [];
  let bestScore = 0;

  for (const r of candidateRows.slice(0, 8)) {
    const nonEmpty = r.map((c) => sanitizeLabel(c, 60)).filter(Boolean);
    if (nonEmpty.length > bestScore) {
      bestScore = nonEmpty.length;
      bestRow = nonEmpty;
    }
  }
  return bestRow;
}

export async function extractTemplateFromSpreadsheetBuffer(
  buffer: ArrayBuffer | Uint8Array,
  fileName: string,
  options?: {
    lang?: SupportedLanguage;
    programNameHint?: string;
    excelStyle?: Partial<ExcelTableStyleConfig>;
  }
): Promise<TemplateParseOutcome> {
  const isEn = options?.lang === 'en';
  const ext = (fileName.split('.').pop() || '').trim().toLowerCase();
  const baseTitle = sanitizeLabel(
    fileName.replace(/\.[^.]+$/, '').replace(/[_-]+/g, ' '),
    70
  );

  let headerRow: string[] = [];
  let sheetTitle = '';
  let sourceFormat: 'xlsx' | 'csv' = ext === 'csv' ? 'csv' : 'xlsx';

  try {
    if (ext === 'csv') {
      const bytes = buffer instanceof Uint8Array ? buffer : new Uint8Array(buffer);
      const text = new TextDecoder('utf-8').decode(bytes);
      const rows = parseCsvRows(text);
      headerRow = pickBestHeaderRow(rows);
      sourceFormat = 'csv';
    } else if (ext === 'xlsx') {
      const ExcelJSModule = await loadExcelJS();
      const wb = new ExcelJSModule.Workbook();
      const rawBytes = buffer instanceof Uint8Array ? buffer : new Uint8Array(buffer);
      const ab = new ArrayBuffer(rawBytes.byteLength);
      new Uint8Array(ab).set(rawBytes);
      await wb.xlsx.load(ab);
      const ws = wb.worksheets[0];
      if (!ws) {
        return {
          ok: false,
          error: isEn
            ? 'Workbook does not contain any readable worksheet.'
            : 'ملف الإكسيل لا يحتوي على أي ورقة عمل مقروءة.',
        };
      }
      sheetTitle = sanitizeLabel(ws.name, 70);
      const candidateRows: string[][] = [];
      for (let r = 1; r <= Math.min(8, ws.rowCount || 8); r += 1) {
        const rowObj = ws.getRow(r);
        const vals: string[] = [];
        rowObj.eachCell({ includeEmpty: false }, (cell, colIdx) => {
          vals[colIdx - 1] = extractCellDisplayText(cell.value);
        });
        const cleanVals = vals.filter(Boolean);
        if (cleanVals.length > 0) candidateRows.push(cleanVals);
      }
      headerRow = pickBestHeaderRow(candidateRows);
      sourceFormat = 'xlsx';
    } else {
      return {
        ok: false,
        error: isEn
          ? 'Unsupported file format. Please choose a .json, .xlsx, or .csv file.'
          : 'صيغة الملف غير مدعومة — يرجى اختيار ملف JSON أو XLSX أو CSV.',
      };
    }
  } catch {
    return {
      ok: false,
      error: isEn
        ? 'Could not read spreadsheet headers. Check that the file is a valid XLSX or CSV table.'
        : 'تعذر قراءة عناوين الأعمدة من الملف — تأكد أن الملف بصيغة XLSX أو CSV سليمة.',
    };
  }

  const dedupedHeaders: string[] = [];
  const seenHeaders = new Set<string>();
  for (const h of headerRow) {
    const clean = sanitizeLabel(h, 60);
    if (!clean) continue;
    const low = clean.toLowerCase();
    if (IGNORED_SEQ_HEADERS.has(low)) continue;
    if (seenHeaders.has(low)) continue;
    seenHeaders.add(low);
    dedupedHeaders.push(clean);
  }

  if (dedupedHeaders.length === 0) {
    return {
      ok: false,
      error: isEn
        ? 'No valid column headers were found in the imported sheet.'
        : 'لم يتم العثور على صف عناوين أعمدة صالح داخل الملف.',
    };
  }

  const resolvedProgramName =
    sanitizeLabel(options?.programNameHint, 80) ||
    baseTitle ||
    (sheetTitle && !/^sheet\d*$/i.test(sheetTitle) && !/^ورقة/.test(sheetTitle) ? sheetTitle : '') ||
    (isEn ? 'Imported Spreadsheet Template' : 'قالب مستورد من جدول إكسيل');

  const sheetLooksLikeFlowmeter =
    isFlowmeterTemplate({ programName: resolvedProgramName, templateName: sheetTitle }) ||
    dedupedHeaders.some((h) =>
      /فولوميتر|كمية المياه الموزعة|قراءة العداد|قراءة الفولوميتر|flowmeter|water distribution/i.test(
        h
      )
    );

  const columnTitles: Record<string, string> = {};
  const customColumns: Array<{ id: string; name: string; type: CustomColumnType }> = [];
  const usedCoreKeys = new Set<string>();

  for (const header of dedupedHeaders.slice(0, 40)) {
    const low = header.toLowerCase();
    if (SKIPPED_FIXED_SYSTEM_HEADERS.has(low)) continue;

    if (sheetLooksLikeFlowmeter) {
      if (
        /قراءة العداد|قراءة الفولوميتر|القراءة الحالية|قراءة|reading|flowmeter/i.test(header) &&
        !customColumns.some((c) => c.id === FLOWMETER_READING_CUSTOM_KEY)
      ) {
        customColumns.push({
          id: FLOWMETER_READING_CUSTOM_KEY,
          name: header,
          type: 'number',
        });
        continue;
      }
      if (
        /صورة القراءة|صورة العداد|صورة الفولوميتر|photo|image/i.test(header) &&
        !customColumns.some((c) => c.id === FLOWMETER_PHOTO_CUSTOM_KEY)
      ) {
        customColumns.push({
          id: FLOWMETER_PHOTO_CUSTOM_KEY,
          name: header,
          type: 'image',
        });
        continue;
      }
    }

    const matchedCore = matchCoreColumnKey(header);
    if (matchedCore && !usedCoreKeys.has(matchedCore)) {
      usedCoreKeys.add(matchedCore);
      columnTitles[matchedCore] = header;
      continue;
    }

    customColumns.push({
      id: createDeterministicColumnId(header, customColumns.length),
      name: header,
      type: inferCustomColumnTypeFromHeader(header),
    });
  }

  const template = normalizeAndEnsureTemplateCompatibility({
    schemaVersion: EXPORTED_TEMPLATE_SCHEMA_VERSION,
    exportedAt: new Date().toISOString(),
    name: resolvedProgramName,
    description: isEn
      ? `Extracted automatically from ${sourceFormat.toUpperCase()} (${dedupedHeaders.length} columns)`
      : `تم استخراج الهيكل والأعمدة تلقائياً من ملف ${sourceFormat.toUpperCase()} (${dedupedHeaders.length} عمود)`,
    category: sheetLooksLikeFlowmeter ? 'pumping' : 'custom',
    programName: resolvedProgramName,
    columnTitles,
    customColumns,
    excelStyle: options?.excelStyle
      ? normalizeExcelStyleConfig(options.excelStyle)
      : { ...DEFAULT_EXCEL_STYLE_CONFIG },
    analyticsLayout: { panels: [...DEFAULT_ANALYTICS_PANELS] },
  });

  return {
    ok: true,
    template,
    summary: {
      sourceFormat,
      coreTitlesCount: Object.keys(template.columnTitles).length,
      customColumnsCount: template.customColumns.length,
      hasExcelStyle: true,
      hasAnalyticsLayout: true,
      detectedHeaders: dedupedHeaders,
    },
  };
}

export function savePreviousTemplateSnapshot(
  snapshot: Omit<TemplateRollbackSnapshot, 'savedAt'>
): TemplateRollbackSnapshot {
  const full: TemplateRollbackSnapshot = {
    ...snapshot,
    savedAt: new Date().toISOString(),
  };
  rollbackMemoryMap.set(PREVIOUS_TEMPLATE_SNAPSHOT_KEY, full);
  if (typeof window !== 'undefined') {
    try {
      window.localStorage.setItem(PREVIOUS_TEMPLATE_SNAPSHOT_KEY, JSON.stringify(full));
    } catch {
      // ignore storage quota errors
    }
  }
  return full;
}

export function loadPreviousTemplateSnapshot(): TemplateRollbackSnapshot | null {
  if (typeof window !== 'undefined') {
    try {
      const raw = window.localStorage.getItem(PREVIOUS_TEMPLATE_SNAPSHOT_KEY);
      if (raw) {
        const parsed = JSON.parse(raw) as TemplateRollbackSnapshot;
        if (parsed && typeof parsed === 'object' && typeof parsed.programName === 'string') {
          return parsed;
        }
      }
    } catch {
      // ignore
    }
  }
  return rollbackMemoryMap.get(PREVIOUS_TEMPLATE_SNAPSHOT_KEY) || null;
}

export function clearPreviousTemplateSnapshot(): void {
  rollbackMemoryMap.delete(PREVIOUS_TEMPLATE_SNAPSHOT_KEY);
  if (typeof window !== 'undefined') {
    try {
      window.localStorage.removeItem(PREVIOUS_TEMPLATE_SNAPSHOT_KEY);
    } catch {
      // ignore
    }
  }
}
