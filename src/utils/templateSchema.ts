import type * as ExcelJS from 'exceljs';
import {loadExcelJS} from './exceljsLazy';
import type { SupportedLanguage } from './i18n';
import { DEFAULT_LOCATIONS, type CustomColumn, type CustomColumnType } from './reportLogic';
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
  CodeTemplateDefinition,
  PublicSharedTemplate,
  SharedTemplateCategory,
} from './templatesClient';
import { validateCodeTemplateDefinition } from './flowmeterMonthlyTemplate';
import {
  FLOWMETER_PHOTO_CUSTOM_KEY,
  FLOWMETER_READING_CUSTOM_KEY,
  isFlowmeterTemplate,
  GAZALA_WATER_LOCATIONS,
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
  sampleRows?: Array<Record<string, unknown>>;
  kind?: 'flowmeter_monthly' | 'code' | 'customer_info' | 'meter_search';
  codeDefinition?: CodeTemplateDefinition;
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
    norm.includes('قرائة') ||
    norm.includes('فولوميتر') ||
    norm.includes('فولمياتر') ||
    norm.includes('فلومياتر') ||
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

export function inferColumnTypeWithSamples(
  header: string,
  sampleValues: unknown[] = []
): CustomColumnType {
  const byHeader = inferCustomColumnTypeFromHeader(header);
  if (byHeader !== 'text') return byHeader;

  const nonEmpty = sampleValues
    .map((v) => (v === null || v === undefined ? '' : String(v).trim()))
    .filter(Boolean)
    .slice(0, 15);
  if (nonEmpty.length === 0) return 'text';

  let dateHits = 0;
  let timeHits = 0;
  let numHits = 0;
  for (const val of nonEmpty) {
    if (/^(\d{1,2}[-/]\d{1,2}[-/]\d{4}|\d{4}[-/]\d{1,2}[-/]\d{1,2})$/.test(val)) {
      dateHits += 1;
    } else if (/^\d{1,2}:\d{2}(:\d{2})?$/.test(val)) {
      timeHits += 1;
    } else if (/^-?\d+(\.\d+)?$/.test(val.replace(/,/g, ''))) {
      numHits += 1;
    }
  }
  const threshold = Math.max(1, Math.ceil(nonEmpty.length * 0.6));
  if (dateHits >= threshold) return 'date';
  if (timeHits >= threshold) return 'time';
  if (numHits >= threshold) return 'number';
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
        /قراءة|قرائة|فولوميتر|فولمياتر|فلومياتر|reading|flowmeter/i.test(c.name)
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
    ...(Array.isArray(input.sampleRows) && input.sampleRows.length > 0
      ? { sampleRows: input.sampleRows }
      : {}),
    ...(input.kind === 'flowmeter_monthly' || input.kind === 'code' || input.kind === 'customer_info' || input.kind === 'meter_search'
      ? { kind: input.kind }
      : {}),
    ...(input.kind === 'code' && validateCodeTemplateDefinition(input.codeDefinition).ok
      ? { codeDefinition: validateCodeTemplateDefinition(input.codeDefinition).definition }
      : {}),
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
  hiddenColumns?: string[];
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
  const cleanHiddenColumns = Array.isArray(input.hiddenColumns)
    ? Array.from(new Set(input.hiddenColumns.map((k) => sanitizeLabel(k, 60)).filter(Boolean)))
    : undefined;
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
    ...(cleanHiddenColumns && cleanHiddenColumns.length > 0
      ? { hiddenColumns: cleanHiddenColumns }
      : {}),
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
  schema: PortableTemplateSchema,
  preserveId?: string
): PublicSharedTemplate {
  const normalized = normalizeAndEnsureTemplateCompatibility(schema);
  const resolvedId =
    typeof preserveId === 'string' && preserveId.trim()
      ? preserveId.trim()
      : `imported_${Date.now().toString(36)}`;
  return {
    id: resolvedId,
    name: normalized.name,
    description: normalized.description,
    category: normalized.category,
    programName: normalized.programName,
    columnTitles: normalized.columnTitles,
    customColumns: normalized.customColumns,
    ...(normalized.hiddenColumns && normalized.hiddenColumns.length > 0
      ? { hiddenColumns: normalized.hiddenColumns }
      : {}),
    ...(normalized.excelStyle ? { excelStyle: normalized.excelStyle } : {}),
    ...(normalized.analyticsLayout ? { analyticsLayout: normalized.analyticsLayout } : {}),
    ...(normalized.sampleRows && normalized.sampleRows.length > 0
      ? { sampleRows: normalized.sampleRows }
      : {}),
    ...(normalized.kind ? { kind: normalized.kind } : {}),
    ...(normalized.codeDefinition ? { codeDefinition: normalized.codeDefinition } : {}),
    createdByName: 'قالب مستورد',
    createdAt: normalized.exportedAt,
    updatedAt: normalized.exportedAt,
    isActive: true,
    trialsCount: 0,
  };
}

function normalizeSiteName(str: string): string {
  return (str || '')
    .toLowerCase()
    .replace(/[\s\-_,،;/\\."'`()]+/g, '')
    .replace(/[أإآ]/g, 'ا')
    .replace(/ة/g, 'ه')
    .replace(/[ىي]/g, 'ي');
}

const KNOWN_SITE_NAMES = new Set<string>();
for (const loc of GAZALA_WATER_LOCATIONS) {
  KNOWN_SITE_NAMES.add(normalizeSiteName(loc));
}
for (const loc of DEFAULT_LOCATIONS) {
  KNOWN_SITE_NAMES.add(normalizeSiteName(loc));
}

const EXTRA_KNOWN_LOCATIONS = [
  'إسكان الشنان', 'إسكان الغزالة', 'اسكان الشنان', 'الإسكان الغزالة', 'الاسكان الغزاله',
  'البركة', 'البركه', 'الجحفة', 'الجحفه', 'الجحفه الشنان', 'الجرعاء', 'الحائط',
  'الحفيرة', 'الحفيره', 'الحفيره الشملي', 'الحقيره', 'الحليفة', 'الحليفه', 'الحليفه السفلى',
  'الحماد', 'الخبه', 'الخبه دليهان', 'الخنقه', 'الروضه', 'الروضه المخطط', 'الروضه قديمة',
  'السبعان', 'السفن', 'السلام الشنان', 'السليمس القديمة', 'السليمي', 'الشقيق', 'الشملي',
  'الشملي الحفيرة', 'الشملي الحفيره', 'الشنان', 'الشنان الجحفه', 'الشنان الصناعية', 'الغزاله',
  'الوسعة', 'الودي', 'قصر العشروات',
];
for (const loc of EXTRA_KNOWN_LOCATIONS) {
  KNOWN_SITE_NAMES.add(normalizeSiteName(loc));
}

export function isSiteOrLocationValue(name: string): boolean {
  if (!name || typeof name !== 'string') return false;
  const trimmed = name.trim();
  if (!trimmed) return false;

  const norm = normalizeSiteName(trimmed);
  if (KNOWN_SITE_NAMES.has(norm)) return true;

  if (
    /^(?:الغزالة|الغزاله|الوسيطاء|الهويدى|الهويدي|العوشزيه|العوشزية|ارينبه|أرينبة|الروضة|الروضه|السليمي|السليمى|الصداعية|الصداعيه|المستجدة|المستجده|القاعية|القاعيه|عقلة|عقله|ريع|بدائع|الشملي|الشنان|الحائط)\s+/i.test(
      trimmed
    )
  ) {
    return true;
  }
  if (/\b(?:fs|FS)\b/.test(trimmed)) {
    return true;
  }
  if (
    /(?:المخطط الشمالي|الإسكان التنموي|المخطط الغربي|العودة|المهاش|غضور|بزاخة|الدارة|الحفن|دوار الأمير|حي الشايع|المركز والقعقاع|الجنفاء|بدائع العليا|المحمي|المنخفضة|المرتفعة|بن جبرين|الضربه|العش|الصهوه)/i.test(
      trimmed
    )
  ) {
    return true;
  }
  return false;
}

export function isJsonOrCommentArtifact(name: string): boolean {
  if (!name || typeof name !== 'string') return false;
  const trimmed = name.trim();
  if (!trimmed) return false;

  // 1. Comments and code preamble
  if (/^(?:\/\/|\/\*|\*|\*\/|#|<!--)/.test(trimmed)) return true;
  if (
    /^(?:export\s+|interface\s+|const\s+|type\s+|let\s+|var\s+|import\s+|class\s+|function\s+|return\s+)/i.test(
      trimmed
    )
  ) {
    return true;
  }

  // 2. Syntax punctuation artifacts
  if (
    trimmed.includes(';') ||
    trimmed.includes('{') ||
    trimmed.includes('}') ||
    trimmed.includes('=>') ||
    trimmed.includes('[]')
  ) {
    return true;
  }

  // 3. Quoted literals or keys
  const unquoted = trimmed.replace(/^["'`]|["'`]$/g, '').trim();

  // 4. Known schema / code identifiers
  if (
    /^(?:dateblocksubcolumns|subcolumns|dateblocks|fixedfirstcolumn|summarycolumn|calculationrules|displayconfig|exceleditorconfig|formulamode|layoutorientation|firstcolumnheader|requiredselectionfromlist|allowcustomdateselection|carryforwardlastreadingtounrecordeddays|unrecordeddayconsumedvalue|consumedformula|warnwhenreadinglessthanprevious|excelfloatingimageanchoredtocell|schemaversion|templateid|templatename|programname|columntitles|customcolumns|samplerows|locations|defaultcitiesandvillages|key|header|monthheader|label|rules|cityorvillage|requiredselection|formula|gazaladateblockschema|gazaladistributiontemplateschema|gazalawaterdistributionconfig|beforeafterreadinginput|readingbefore|readingafter|imagebeforeurl|imageafterurl|notesfield)$/i.test(
      unquoted.replace(/[^a-zA-Z]/g, '')
    )
  ) {
    return true;
  }

  // 5. TypeScript types or assignments
  if (/:\s*(?:string|number|boolean|any|unknown|void|Record|Array|readonly)/i.test(trimmed)) {
    return true;
  }

  // 6. Explanatory sentences or narrative text
  if (trimmed.length > 60) return true;
  if (
    /(?:يظهر في رأس الأعمدة|المدن والقرى في الصفوف|التواريخ في الأعمدة|مثال:\s*اسم الشهر|قالب رسمي لمتابعة|الوصف التفصيلي|الهيكل والكود|شرح القالب|كود القالب|فيما يلي)/i.test(
      trimmed
    )
  ) {
    return true;
  }

  return false;
}

export function extractJsonCandidateFromText(rawText: string): string | null {
  if (typeof rawText !== 'string' || !rawText.trim()) return null;
  const trimmed = rawText.trim();

  // 1. Look for markdown fenced code blocks ```json ... ``` or ``` ... ```
  const codeBlockRegex = /```(?:json|javascript|js|ts)?\s*([\s\S]*?)\s*```/gi;
  let match: RegExpExecArray | null;
  while ((match = codeBlockRegex.exec(trimmed)) !== null) {
    const candidate = match[1].trim();
    if (candidate.startsWith('{') && candidate.endsWith('}')) {
      return candidate;
    }
    const start = candidate.indexOf('{');
    const end = candidate.lastIndexOf('}');
    if (start !== -1 && end > start) {
      return candidate.slice(start, end + 1);
    }
  }

  // 2. Look for the first '{' and the last '}'
  const firstBrace = trimmed.indexOf('{');
  const lastBrace = trimmed.lastIndexOf('}');
  if (firstBrace !== -1 && lastBrace > firstBrace) {
    return trimmed.slice(firstBrace, lastBrace + 1);
  }

  return null;
}

export function tryParseRelaxedJson(text: string): Record<string, unknown> | null {
  try {
    let cleaned = text.replace(/\/\/[^\n]*/g, '');
    cleaned = cleaned.replace(/\/\*[\s\S]*?\*\//g, '');
    cleaned = cleaned.replace(/,\s*([}\]])/g, '$1');
    cleaned = cleaned.replace(/'([^'\\]*(?:\\.[^'\\]*)*)'/g, (_m, content) => {
      return `"${content.replace(/"/g, '\\"')}"`;
    });
    cleaned = cleaned.replace(/([{\s,])([a-zA-Z_$][a-zA-Z0-9_$]*)\s*:/g, '$1"$2":');
    cleaned = cleaned.replace(
      /:\s*(?:string|number|boolean|string\[\]|[A-Za-z0-9_]+\[\])\s*;/g,
      ': null,'
    );
    cleaned = cleaned.replace(/;\s*([}\n])/g, ',$1');
    cleaned = cleaned.replace(/,\s*([}\]])/g, '$1');

    const parsed = JSON.parse(cleaned);
    if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
      return parsed as Record<string, unknown>;
    }
  } catch {
    // Relaxed parse failed
  }
  return null;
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

  let textToParse = rawText.trim();
  const codeBlockMatch = textToParse.match(/^```(?:json)?\s*([\s\S]*?)\s*```$/i);
  if (codeBlockMatch) {
    textToParse = codeBlockMatch[1].trim();
  } else if (!textToParse.startsWith('{')) {
    const extracted = extractJsonCandidateFromText(textToParse);
    if (extracted) {
      textToParse = extracted;
    }
  }

  let parsedUnknown: unknown;
  try {
    parsedUnknown = JSON.parse(textToParse, (key, value) => {
      if (DISALLOWED_OBJECT_KEYS.has(key) || FORBIDDEN_PERSONAL_DATA_KEYS.has(key)) {
        return undefined;
      }
      return value;
    });
  } catch {
    const relaxed = tryParseRelaxedJson(textToParse);
    if (relaxed) {
      parsedUnknown = relaxed;
    } else {
      return {
        ok: false,
        error: isEn
          ? 'Invalid or corrupted JSON file. Could not parse template structure.'
          : 'ملف JSON تالف أو غير صالح — تعذر قراءة بنية القالب.',
      };
    }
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
    obj.schemaVersion !== '1.0' &&
    obj.schemaVersion !== '2.0' &&
    obj.schemaVersion !== '2'
  ) {
    return {
      ok: false,
      error: isEn
        ? `Unsupported template schemaVersion "${obj.schemaVersion}".`
        : `إصدار بنية القالب غير مدعوم (${obj.schemaVersion}).`,
    };
  }

  const rawName = sanitizeLabel(obj.name || obj.templateName || obj.programName, 90);
  const rawProgramName = sanitizeLabel(obj.programName || obj.templateName || obj.name, 80);
  const columnTitles = sanitizeColumnTitlesRecord(obj.columnTitles);
  let customColumns = sanitizeCustomColumnsArray(obj.customColumns);

  if (customColumns.length === 0 && Array.isArray(obj.columns)) {
    customColumns = sanitizeCustomColumnsArray(
      obj.columns.map((c, i) => {
        if (typeof c === 'string') {
          return { id: `col_${i + 1}`, name: c, type: inferCustomColumnTypeFromHeader(c) };
        }
        if (c && typeof c === 'object') {
          const rec = c as Record<string, unknown>;
          const colName = String(rec.name || rec.title || rec.label || `عمود ${i + 1}`);
          return {
            id: String(rec.id || `col_${i + 1}`),
            name: colName,
            type: sanitizeColumnType(rec.type as CustomColumnType),
          };
        }
        return { id: `col_${i + 1}`, name: `عمود ${i + 1}`, type: 'text' };
      })
    );
  }

  // Support dateBlockSubColumns (e.g. from flowmeter/Gazala JSON)
  if (Array.isArray(obj.dateBlockSubColumns)) {
    const hasReadingSubCol = obj.dateBlockSubColumns.some((c: unknown) =>
      /قراءة|قرائة|فولوميتر|فولمياتر|فلومياتر|عداد|reading/i.test(String(c))
    );
    if (hasReadingSubCol && !customColumns.some((c) => c.id === FLOWMETER_READING_CUSTOM_KEY)) {
      customColumns.push({
        id: FLOWMETER_READING_CUSTOM_KEY,
        name: 'قراءة الفلوميتر',
        type: 'number',
      });
    }

    const hasPhotoSubCol = obj.dateBlockSubColumns.some((c: unknown) =>
      /صورة|صوره|photo|image|img/i.test(String(c))
    );
    if (hasPhotoSubCol && !customColumns.some((c) => c.id === FLOWMETER_PHOTO_CUSTOM_KEY)) {
      customColumns.push({
        id: FLOWMETER_PHOTO_CUSTOM_KEY,
        name: 'صورة الفلوميتر',
        type: 'image',
      });
    }
  }

  const isFlowmeter =
    isFlowmeterTemplate({
      programName: rawProgramName,
      templateName: rawName,
      category: sanitizeCategory(obj.category),
    }) ||
    Array.isArray(obj.dateBlockSubColumns) ||
    /غزالة|غزاله|مياه|فولوميتر|فولمياتر|فلومياتر/i.test(rawProgramName || rawName);

  if (isFlowmeter) {
    if (!columnTitles['الموقع']) {
      columnTitles['الموقع'] = 'اسم المدينة/ قرية';
    }
    if (!columnTitles['تاريخ العملية']) {
      columnTitles['تاريخ العملية'] = 'التاريخ';
    }
  }

  // Extract sampleRows/locations if provided without making them columns
  let sampleRows: Array<Record<string, unknown>> | undefined;
  if (Array.isArray(obj.sampleRows) && obj.sampleRows.length > 0) {
    sampleRows = obj.sampleRows
      .filter((r) => r && typeof r === 'object')
      .slice(0, 150) as Array<Record<string, unknown>>;
  } else if (Array.isArray(obj.locations) && obj.locations.length > 0) {
    sampleRows = obj.locations
      .map((loc) => ({
        'اسم المدينة/ قرية': sanitizeLabel(String(loc), 80),
        الموقع: sanitizeLabel(String(loc), 80),
      }))
      .filter((r) => Boolean(r.الموقع));
  } else if (Array.isArray(obj.defaultCitiesAndVillages) && obj.defaultCitiesAndVillages.length > 0) {
    sampleRows = obj.defaultCitiesAndVillages
      .map((loc) => ({
        'اسم المدينة/ قرية': sanitizeLabel(String(loc), 80),
        الموقع: sanitizeLabel(String(loc), 80),
      }))
      .filter((r) => Boolean(r.الموقع));
  } else if (obj.fixedFirstColumn && typeof obj.fixedFirstColumn === 'object') {
    const ffc = obj.fixedFirstColumn as Record<string, unknown>;
    if (ffc.header && typeof ffc.header === 'string') {
      columnTitles['الموقع'] = sanitizeLabel(ffc.header, 80);
    }
    if (Array.isArray(ffc.locations) && ffc.locations.length > 0) {
      sampleRows = ffc.locations
        .map((loc) => ({
          'اسم المدينة/ قرية': sanitizeLabel(String(loc), 80),
          الموقع: sanitizeLabel(String(loc), 80),
        }))
        .filter((r) => Boolean(r.الموقع));
    }
  }

  if (
    (!sampleRows || sampleRows.length === 0) &&
    isFlowmeter &&
    /غزالة|غزاله/i.test(rawProgramName || rawName)
  ) {
    sampleRows = GAZALA_WATER_LOCATIONS.map((loc) => ({
      'اسم المدينة/ قرية': loc,
      الموقع: loc,
    }));
  }

  // Filter customColumns to strictly remove any location/site names and JSON artifacts
  const cleanedCustomColumns = customColumns.filter(
    (c) =>
      !isSiteOrLocationValue(c.name) &&
      !isJsonOrCommentArtifact(c.name) &&
      (!isFlowmeter ||
        !/^(?:الكمية|كمية المياه|الكمية المستهلكة|الكمية المستهلكه|total|quantity|diff|الفرق|اسم المدينة\/ قرية|الموقع|التاريخ|تاريخ العملية)$/i.test(
          c.name.trim()
        ))
  );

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
    cleanedCustomColumns.length > 0 ||
    Boolean(excelStyle) ||
    Boolean(analyticsPanels) ||
    (sampleRows && sampleRows.length > 0);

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

  const hiddenColumns = Array.isArray(obj.hiddenColumns)
    ? Array.from(
        new Set(
          obj.hiddenColumns.map((k) => sanitizeLabel(k, 60)).filter(Boolean)
        )
      )
    : undefined;

  const template: PortableTemplateSchema = {
    schemaVersion: EXPORTED_TEMPLATE_SCHEMA_VERSION,
    exportedAt:
      typeof obj.exportedAt === 'string' && !Number.isNaN(Date.parse(obj.exportedAt))
        ? new Date(obj.exportedAt).toISOString()
        : new Date().toISOString(),
    name: resolvedName,
    description: sanitizeLabel(obj.description, 300),
    category: isFlowmeter ? 'pumping' : sanitizeCategory(obj.category),
    programName: resolvedProgram,
    columnTitles,
    customColumns: cleanedCustomColumns,
    ...(hiddenColumns && hiddenColumns.length > 0 ? { hiddenColumns } : {}),
    ...(excelStyle ? { excelStyle } : {}),
    ...(analyticsPanels ? { analyticsLayout: { panels: analyticsPanels } } : {}),
    ...(sampleRows && sampleRows.length > 0 ? { sampleRows } : {}),
  };

  const detectedHeaders = [
    ...Object.values(columnTitles),
    ...cleanedCustomColumns.map((c) => c.name),
  ];

  return {
    ok: true,
    template,
    summary: {
      sourceFormat: 'json',
      coreTitlesCount: Object.keys(columnTitles).length,
      customColumnsCount: cleanedCustomColumns.length,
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
    patterns: [
      'الموقع',
      'المدينة',
      'مدينة',
      'القرية',
      'قرية',
      'المحافظة',
      'العنوان',
      'الحي',
      'المنطقة',
      'location',
      'site',
      'address',
      'city',
      'village',
    ],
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

const COMPLAINTS_CORE_KEYS_FOR_AUTO_HIDE = [
  'المقاول',
  'نوع البلاغ',
  'الموقع',
  'أمر العمل \\ العملية',
  'تاريخ العملية',
  'وقت بدء العملية',
  'وقت الاستلام بالواتساب',
  'تاريخ الإسناد',
  'وقت إسناد العملية',
  'مشكلة البلاغ',
  'التسجيل&للاسناد',
  'مشكلة الإسناد',
  'صورة قبل',
  'صورة بعد',
] as const;

export function buildSmartHiddenColumns(params: {
  usedCoreKeys: Set<string>;
  isFlowmeter: boolean;
  hasDateHeader?: boolean;
  hasPhotoHeader?: boolean;
}): string[] {
  // Keep full Complaints schema visible only if the sheet actually includes Complaints assignment/contractor flow
  const looksLikeComplaints =
    !params.isFlowmeter &&
    params.usedCoreKeys.has('المقاول') &&
    (params.usedCoreKeys.has('نوع البلاغ') || params.usedCoreKeys.has('أمر العمل \\ العملية'));

  if (looksLikeComplaints) {
    return [];
  }

  const keepCore = new Set<string>(params.usedCoreKeys);
  if (params.isFlowmeter || params.hasDateHeader) {
    keepCore.add('تاريخ العملية');
  }
  if (params.isFlowmeter) {
    keepCore.add('الموقع');
    keepCore.add('صورة قبل');
  } else if (params.hasPhotoHeader) {
    keepCore.add('صورة قبل');
  }

  return COMPLAINTS_CORE_KEYS_FOR_AUTO_HIDE.filter((key) => !keepCore.has(key));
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
  let sampleRowsMatrix: string[][] = [];
  let sheetTitle = '';
  let sourceFormat: 'xlsx' | 'csv' = ext === 'csv' ? 'csv' : 'xlsx';

  try {
    if (ext === 'csv') {
      const bytes = buffer instanceof Uint8Array ? buffer : new Uint8Array(buffer);
      const text = new TextDecoder('utf-8').decode(bytes);
      const rows = parseCsvRows(text);
      headerRow = pickBestHeaderRow(rows);
      const hdrIdx = rows.findIndex(
        (r) => r.map((c) => sanitizeLabel(c, 60)).filter(Boolean).length === headerRow.length
      );
      sampleRowsMatrix = hdrIdx >= 0 ? rows.slice(hdrIdx + 1, hdrIdx + 10) : rows.slice(1, 10);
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
      let bestRowNum = 1;
      let bestCount = 0;
      for (let r = 1; r <= Math.min(8, ws.rowCount || 8); r += 1) {
        const rowObj = ws.getRow(r);
        const vals: string[] = [];
        rowObj.eachCell({ includeEmpty: false }, (cell, colIdx) => {
          vals[colIdx - 1] = extractCellDisplayText(cell.value);
        });
        const cleanVals = vals.filter(Boolean);
        if (cleanVals.length > 0) candidateRows.push(cleanVals);
        if (cleanVals.length > bestCount) {
          bestCount = cleanVals.length;
          bestRowNum = r;
        }
      }

      // If the top candidate row contains grouped dates (e.g. YYYY-MM-DD / DD-MM-YYYY)
      // above a sub-header row with multiple non-numeric labels (e.g. صوره الفولمياتر / قرائة الفلومياتر / TOTAL),
      // advance bestRowNum to that sub-header row so row-1 becomes parentHeaderRow.
      const bestRowPreview: string[] = [];
      ws.getRow(bestRowNum).eachCell({ includeEmpty: false }, (cell) => {
        const txt = extractCellDisplayText(cell.value);
        if (txt) bestRowPreview.push(txt);
      });
      const looksLikeGroupedDateRow = bestRowPreview.some(
        (txt) => /^\d{4}[-/]\d{1,2}[-/]\d{1,2}$/.test(txt) || /^\d{1,2}[-/]\d{1,2}[-/]\d{4}$/.test(txt)
      );
      if (looksLikeGroupedDateRow && bestRowNum < (ws.rowCount || bestRowNum)) {
        const nextRowVals: string[] = [];
        ws.getRow(bestRowNum + 1).eachCell({ includeEmpty: false }, (cell) => {
          const txt = extractCellDisplayText(cell.value);
          if (txt && !/^-?\d+(\.\d+)?$/.test(txt)) nextRowVals.push(txt);
        });
        if (nextRowVals.length >= 2) {
          bestRowNum += 1;
        }
      }

      // Support 2-row merged matrix headers (e.g. Gazala matrix: Row 1 has Location/Dates, Row 2 has sub-columns + TOTAL)
      const rawHeaderRow = ws.getRow(bestRowNum);
      const parentHeaderRow = bestRowNum > 1 ? ws.getRow(bestRowNum - 1) : null;
      const mergedHeaderCells: Array<{ colIdx: number; text: string }> = [];
      const maxCheckCols = Math.max(ws.columnCount || 0, bestCount + 2, 16);
      let hasDateInParentRow = false;

      if (parentHeaderRow) {
        parentHeaderRow.eachCell({ includeEmpty: false }, (cell) => {
          const txt = extractCellDisplayText(cell.value);
          if (/^\d{4}[-/]\d{1,2}[-/]\d{1,2}$/.test(txt) || /^\d{1,2}[-/]\d{1,2}[-/]\d{4}$/.test(txt)) {
            hasDateInParentRow = true;
          }
        });
      }

      for (let cIdx = 1; cIdx <= Math.min(maxCheckCols, 120); cIdx += 1) {
        const currentTxt = extractCellDisplayText(rawHeaderRow.getCell(cIdx).value);
        const parentTxt = parentHeaderRow
          ? extractCellDisplayText(parentHeaderRow.getCell(cIdx).value)
          : '';
        const chosen = currentTxt || parentTxt;
        if (chosen) {
          mergedHeaderCells.push({ colIdx: cIdx, text: chosen });
        }
      }

      headerRow =
        mergedHeaderCells.length > 0
          ? mergedHeaderCells.map((item) => item.text)
          : pickBestHeaderRow(candidateRows);

      const colPositions = mergedHeaderCells.map((item) => item.colIdx);
      for (let r = bestRowNum + 1; r <= Math.min(bestRowNum + 10, ws.rowCount || bestRowNum); r += 1) {
        const rowObj = ws.getRow(r);
        const alignedVals = colPositions.map((cIdx) => extractCellDisplayText(rowObj.getCell(cIdx).value));
        if (alignedVals.some(Boolean)) {
          sampleRowsMatrix.push(alignedVals);
        }
      }
      if (hasDateInParentRow && !headerRow.some((h) => /تاريخ|date/i.test(h))) {
        headerRow.push('التاريخ');
      }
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

  const dedupedEntries: Array<{ header: string; samples: string[] }> = [];
  const seenHeaders = new Set<string>();
  headerRow.forEach((h, hIdx) => {
    const clean = sanitizeLabel(h, 60);
    if (!clean) return;
    const low = clean.toLowerCase();
    if (IGNORED_SEQ_HEADERS.has(low)) return;
    if (seenHeaders.has(low)) return;
    seenHeaders.add(low);
    const samples = sampleRowsMatrix.map((row) => row[hIdx] || '').filter(Boolean);
    dedupedEntries.push({ header: clean, samples });
  });
  const dedupedHeaders = dedupedEntries.map((e) => e.header);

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
      /فولوميتر|فولمياتر|فلومياتر|كمية المياه|قراءة العداد|قراءة الفولوميتر|قرائة الفلومياتر|صوره الفولمياتر|flowmeter|water distribution/i.test(
        h
      )
    );

  const columnTitles: Record<string, string> = {};
  const customColumns: Array<{ id: string; name: string; type: CustomColumnType }> = [];
  const usedCoreKeys = new Set<string>();
  let hasDateHeader = false;
  let hasPhotoHeader = false;

  for (const { header, samples } of dedupedEntries.slice(0, 40)) {
    const low = header.toLowerCase();
    if (/تاريخ|date/i.test(header)) hasDateHeader = true;
    if (/صورة|صوره|photo|image|img/i.test(header)) hasPhotoHeader = true;

    if (SKIPPED_FIXED_SYSTEM_HEADERS.has(low)) continue;

    if (/^(التاريخ|تاريخ العملية|date|operation date)$/i.test(header.trim())) {
      usedCoreKeys.add('تاريخ العملية');
      columnTitles['تاريخ العملية'] = header.trim();
      continue;
    }

    if (sheetLooksLikeFlowmeter) {
      if (
        /قراءة العداد|قراءة الفولوميتر|قرائة الفلومياتر|قرائة الفولمياتر|القراءة الحالية|قراءة|قرائة|reading|flowmeter/i.test(
          header
        ) &&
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
        /صورة القراءة|صورة العداد|صورة الفولوميتر|صوره الفولمياتر|صوره الفلومياتر|صورة الفولمياتر|photo|image/i.test(
          header
        ) &&
        !customColumns.some((c) => c.id === FLOWMETER_PHOTO_CUSTOM_KEY)
      ) {
        customColumns.push({
          id: FLOWMETER_PHOTO_CUSTOM_KEY,
          name: header,
          type: 'image',
        });
        continue;
      }
      if (
        /^(الكمية|كمية المياه|الكمية المستهلكة|الكمية المستهلكه|المستهلكة|المستهلكه|total|quantity|diff|الفرق)$/i.test(
          header.trim()
        ) ||
        /^شهر\s+/i.test(header.trim())
      ) {
        // Flowmeter calculated delta/TOTAL/month header is automatically computed by Carry-Forward engine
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
      type: inferColumnTypeWithSamples(header, samples),
    });
  }

  const hiddenColumns = buildSmartHiddenColumns({
    usedCoreKeys,
    isFlowmeter: sheetLooksLikeFlowmeter,
    hasDateHeader,
    hasPhotoHeader,
  });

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
    hiddenColumns,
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

function parseTypeHintFromToken(rawToken: string): {
  name: string;
  explicitType?: CustomColumnType;
} {
  let token = rawToken
    .replace(/^[\s\-*•\d.)]+(?=\S)/, '')
    .trim();
  let explicitType: CustomColumnType | undefined;

  const parenMatch = token.match(/\(([^()]{1,20})\)\s*$/);
  if (parenMatch) {
    const hint = parenMatch[1].trim().toLowerCase();
    if (/^(رقم|عدد|كمية|قراءة|number|num|numeric)$/.test(hint)) explicitType = 'number';
    else if (/^(تاريخ|يوم|date)$/.test(hint)) explicitType = 'date';
    else if (/^(وقت|ساعة|time)$/.test(hint)) explicitType = 'time';
    else if (/^(صورة|صوره|مرفق|image|photo|img)$/.test(hint)) explicitType = 'image';
    else if (/^(نص|كتابة|text|string)$/.test(hint)) explicitType = 'text';
    if (explicitType) {
      token = token.slice(0, parenMatch.index).trim();
    }
  } else if (/[:：]/.test(token)) {
    const parts = token.split(/[:：]/);
    if (parts.length === 2) {
      const hint = parts[1].trim().toLowerCase();
      if (/^(رقم|عدد|number|num)$/.test(hint)) {
        explicitType = 'number';
        token = parts[0].trim();
      } else if (/^(تاريخ|date)$/.test(hint)) {
        explicitType = 'date';
        token = parts[0].trim();
      } else if (/^(وقت|time)$/.test(hint)) {
        explicitType = 'time';
        token = parts[0].trim();
      } else if (/^(صورة|صوره|photo|image)$/.test(hint)) {
        explicitType = 'image';
        token = parts[0].trim();
      } else if (/^(نص|text)$/.test(hint)) {
        explicitType = 'text';
        token = parts[0].trim();
      }
    }
  }

  return {
    name: sanitizeLabel(token, 60),
    explicitType,
  };
}

/**
 * Smart Text / Described Schema Importer:
 * Accepts either pasted JSON template schema or natural Arabic/English column list & description
 * and generates a clean schema containing ONLY the requested columns without unrelated complaints fields.
 */
export function parseSmartTemplateFromText(
  rawText: string,
  options?: {
    lang?: SupportedLanguage;
    templateNameHint?: string;
    excelStyle?: Partial<ExcelTableStyleConfig>;
  }
): TemplateParseOutcome {
  const lang = options?.lang ?? 'ar';
  const isEn = lang === 'en';
  const trimmed = (rawText || '').trim();
  if (!trimmed) {
    return {
      ok: false,
      error: isEn
        ? 'Please paste a JSON template or describe/list the desired template columns.'
        : 'يرجى لصق كود القالب أو كتابة اسم القالب وأعمدته أولاً.',
    };
  }

  if (trimmed.startsWith('{')) {
    return parseAndValidateTemplateJson(trimmed, lang);
  }

  // 1. Try to extract and validate JSON candidate (including fenced code blocks or embedded { ... })
  const jsonCandidate = extractJsonCandidateFromText(trimmed);
  if (jsonCandidate) {
    const jsonOutcome = parseAndValidateTemplateJson(jsonCandidate, lang);
    if (jsonOutcome.ok) {
      return jsonOutcome;
    }
  }

  const lines = trimmed
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean);

  let inferredName = sanitizeLabel(options?.templateNameHint || '', 80);
  const rawColumnTokens: string[] = [];

  for (const line of lines) {
    // Skip entire comment or code declaration lines
    if (/^(?:\/\/|\/\*|\*|\*\/|export\s+|interface\s+|const\s+|import\s+|type\s+)/i.test(line)) {
      continue;
    }

    const namePrefixMatch = line.match(
      /^(?:اسم\s+القالب|القالب|اسم\s+البرنامج|البرنامج|النظام|template\s*name|template|program\s*name|name)\s*[:：]\s*(.+)$/i
    );
    if (namePrefixMatch) {
      if (!inferredName) inferredName = sanitizeLabel(namePrefixMatch[1], 80);
      continue;
    }

    const colsPrefixMatch = line.match(
      /^(?:الأعمدة|الاعمدة|الحقول|عناصر\s+القالب|columns|fields|headers)\s*[:：]\s*(.+)$/i
    );
    const body = colsPrefixMatch ? colsPrefixMatch[1].trim() : line;
    const splitParts = body
      .split(/[,،;|/\t]+/)
      .map((s) => s.trim())
      .filter(Boolean);

    if (
      !inferredName &&
      !colsPrefixMatch &&
      lines.length > 1 &&
      splitParts.length === 1 &&
      rawColumnTokens.length === 0 &&
      !/[(（]/.test(body) &&
      !isSiteOrLocationValue(body) &&
      !isJsonOrCommentArtifact(body)
    ) {
      inferredName = sanitizeLabel(body, 80);
      continue;
    }

    rawColumnTokens.push(...splitParts);
  }

  const parsedCols: ScratchTemplateColumnInput[] = [];
  const detectedLocations: string[] = [];
  const seenNames = new Set<string>();

  for (const rawTok of rawColumnTokens) {
    const unquotedTok = rawTok.replace(/^["'`]|["'`]$/g, '').trim();
    if (!unquotedTok) continue;

    // Never add site/location names as columns; save them as sample rows
    if (isSiteOrLocationValue(unquotedTok)) {
      if (!detectedLocations.includes(unquotedTok)) {
        detectedLocations.push(unquotedTok);
      }
      continue;
    }

    // Skip JSON syntax / code / comment artifacts
    if (isJsonOrCommentArtifact(unquotedTok)) {
      continue;
    }

    const { name, explicitType } = parseTypeHintFromToken(unquotedTok);
    if (!name) continue;
    if (isSiteOrLocationValue(name) || isJsonOrCommentArtifact(name)) continue;

    const low = name.toLowerCase();
    if (IGNORED_SEQ_HEADERS.has(low) || seenNames.has(low)) continue;
    seenNames.add(low);
    parsedCols.push({
      name,
      type: explicitType || inferCustomColumnTypeFromHeader(name),
      role: 'auto',
    });
  }

  const resolvedName =
    inferredName || (isEn ? 'Smart Custom Template' : 'قالب ذكي مخصص');

  const looksFlowmeter =
    isFlowmeterTemplate({ programName: resolvedName, templateName: resolvedName }) ||
    parsedCols.some((c) =>
      /فولوميتر|فولمياتر|فلومياتر|قراءة العداد|قرائة الفلومياتر|كمية المياه|flowmeter/i.test(c.name)
    ) ||
    /غزالة|غزاله/i.test(resolvedName);

  if (looksFlowmeter) {
    if (!parsedCols.some((c) => /قراءة|قرائة|فلومياتر|فولوميتر|reading/i.test(c.name))) {
      parsedCols.push({
        id: FLOWMETER_READING_CUSTOM_KEY,
        name: 'قرائة الفلومياتر',
        type: 'number',
        role: 'meter_reading',
      });
    }
    if (!parsedCols.some((c) => /صورة|صوره|photo|image/i.test(c.name))) {
      parsedCols.push({
        id: FLOWMETER_PHOTO_CUSTOM_KEY,
        name: 'صوره الفولمياتر',
        type: 'image',
        role: 'meter_photo',
      });
    }
  }

  if (parsedCols.length === 0) {
    return {
      ok: false,
      error: isEn
        ? 'Could not detect column names from the entered text. Separate columns with commas or new lines.'
        : 'تعذر استخراج أسماء الأعمدة من النص — افصل بين الأعمدة بفاصلة (،) أو سطر جديد.',
    };
  }

  const looksComplaints =
    !looksFlowmeter &&
    parsedCols.some((c) => /المقاول|contractor/i.test(c.name)) &&
    parsedCols.some((c) => /نوع البلاغ|أمر العمل|work order/i.test(c.name));

  const filteredCols = looksFlowmeter
    ? parsedCols.filter(
        (c) =>
          !/^(?:الكمية|كمية المياه|الكمية المستهلكة|الكمية المستهلكه|total|quantity|diff|الفرق|اسم المدينة\/ قرية|الموقع|التاريخ|تاريخ العملية)$/i.test(
            c.name.trim()
          )
      )
    : parsedCols;

  const sampleRowsToUse =
    detectedLocations.length > 0
      ? detectedLocations.map((loc) => ({
          'اسم المدينة/ قرية': loc,
          الموقع: loc,
        }))
      : looksFlowmeter && /غزالة|غزاله/i.test(resolvedName)
      ? GAZALA_WATER_LOCATIONS.map((loc) => ({
          'اسم المدينة/ قرية': loc,
          الموقع: loc,
        }))
      : undefined;

  const built = buildCustomTemplateFromScratch({
    name: resolvedName,
    description: isEn
      ? `Smart template built from exact ${filteredCols.length} described columns`
      : `قالب ذكي مُنشأ تلقائياً ومطابق لـ ${filteredCols.length} أعمدة وصفها المستخدم`,
    mode: looksFlowmeter ? 'flowmeter' : looksComplaints ? 'complaints' : 'custom',
    columns: filteredCols,
    sampleRows: sampleRowsToUse,
    excelStyle: options?.excelStyle,
  });

  return {
    ok: true,
    template: built,
    summary: {
      sourceFormat: 'csv',
      coreTitlesCount: Object.keys(built.columnTitles).length,
      customColumnsCount: built.customColumns.length,
      hasExcelStyle: Boolean(built.excelStyle),
      hasAnalyticsLayout: Boolean(built.analyticsLayout),
      detectedHeaders: filteredCols.map((c) => c.name),
    },
  };
}

export interface ScratchTemplateColumnInput {
  id?: string;
  name: string;
  type?: CustomColumnType;
  role?: 'auto' | 'location' | 'date' | 'meter_reading' | 'meter_photo' | 'computed_total' | 'custom';
}

export function buildCustomTemplateFromScratch(input: {
  name: string;
  description?: string;
  mode: 'custom' | 'flowmeter' | 'complaints';
  columns: ScratchTemplateColumnInput[];
  sampleRows?: Array<Record<string, unknown>>;
  excelStyle?: Partial<ExcelTableStyleConfig>;
  analyticsPanels?: AnalyticsPanelConfigItem[];
}): PortableTemplateSchema {
  const cleanName = sanitizeLabel(input.name, 90) || 'قالب جديد';
  const isFlowmeter = input.mode === 'flowmeter';
  const isComplaints = input.mode === 'complaints';
  const columnTitles: Record<string, string> = {};
  const customColumns: Array<{ id: string; name: string; type: CustomColumnType }> = [];
  const usedCoreKeys = new Set<string>();
  let hasDateHeader = false;
  let hasPhotoHeader = false;

  for (const col of input.columns.slice(0, 40)) {
    const colName = sanitizeLabel(col?.name, 60);
    if (!colName) continue;
    const role = col.role || 'auto';
    const colType = col.type ? sanitizeColumnType(col.type) : inferCustomColumnTypeFromHeader(colName);

    if (
      role === 'location' ||
      (role === 'auto' &&
        !usedCoreKeys.has('الموقع') &&
        /موقع|مدينة|قرية|محافظة|حي|منطقة|location|city|village|site/i.test(colName))
    ) {
      usedCoreKeys.add('الموقع');
      columnTitles['الموقع'] = colName;
      continue;
    }

    if (
      role === 'date' ||
      (role === 'auto' && !usedCoreKeys.has('تاريخ العملية') && /تاريخ|date/i.test(colName))
    ) {
      usedCoreKeys.add('تاريخ العملية');
      columnTitles['تاريخ العملية'] = colName;
      hasDateHeader = true;
      continue;
    }

    if (
      isFlowmeter &&
      (role === 'meter_reading' ||
        (role === 'auto' &&
          !customColumns.some((c) => c.id === FLOWMETER_READING_CUSTOM_KEY) &&
          /قراءة|قرائة|فولوميتر|فولمياتر|فلومياتر|عداد|reading|flowmeter/i.test(colName)))
    ) {
      customColumns.push({
        id: FLOWMETER_READING_CUSTOM_KEY,
        name: colName,
        type: 'number',
      });
      continue;
    }

    if (
      isFlowmeter &&
      (role === 'meter_photo' ||
        (role === 'auto' &&
          colType === 'image' &&
          !customColumns.some((c) => c.id === FLOWMETER_PHOTO_CUSTOM_KEY)))
    ) {
      hasPhotoHeader = true;
      customColumns.push({
        id: FLOWMETER_PHOTO_CUSTOM_KEY,
        name: colName,
        type: 'image',
      });
      continue;
    }

    if (isFlowmeter && role === 'computed_total') {
      continue;
    }

    if (isComplaints) {
      const matchedCore = matchCoreColumnKey(colName);
      if (matchedCore && !usedCoreKeys.has(matchedCore)) {
        usedCoreKeys.add(matchedCore);
        columnTitles[matchedCore] = colName;
        continue;
      }
    }

    if (colType === 'image') hasPhotoHeader = true;
    customColumns.push({
      id:
        sanitizeLabel(col.id, 60) || createDeterministicColumnId(colName, customColumns.length),
      name: colName,
      type: colType,
    });
  }

  const hiddenColumns = isComplaints
    ? []
    : buildSmartHiddenColumns({
        usedCoreKeys,
        isFlowmeter,
        hasDateHeader: hasDateHeader || isFlowmeter,
        hasPhotoHeader: hasPhotoHeader || isFlowmeter,
      });

  return normalizeAndEnsureTemplateCompatibility(
    {
      schemaVersion: EXPORTED_TEMPLATE_SCHEMA_VERSION,
      exportedAt: new Date().toISOString(),
      name: cleanName,
      description:
        sanitizeLabel(input.description || '', 300) ||
        (isFlowmeter
          ? 'قالب قراءات الفولوميتر مع الترحيل التلقائي (Carry-Forward) وحساب TOTAL'
          : isComplaints
          ? 'قالب متابعة البلاغات القياسي'
          : `قالب مخصص مطابق لأعمدة ${cleanName}`),
      category: isFlowmeter ? 'pumping' : isComplaints ? 'complaints' : 'custom',
      programName: cleanName,
      columnTitles,
      customColumns,
      hiddenColumns,
      ...(input.sampleRows && input.sampleRows.length > 0 ? { sampleRows: input.sampleRows } : {}),
      excelStyle: input.excelStyle
        ? normalizeExcelStyleConfig(input.excelStyle)
        : { ...DEFAULT_EXCEL_STYLE_CONFIG },
      analyticsLayout: {
        panels: input.analyticsPanels?.length
          ? normalizeAnalyticsPanels(input.analyticsPanels)
          : [...DEFAULT_ANALYTICS_PANELS],
      },
    },
    { ensureFlowmeterReadingColumn: isFlowmeter }
  );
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
