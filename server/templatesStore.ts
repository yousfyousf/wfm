import crypto from 'node:crypto';
import { sanitizePhoneField, sanitizeTextField } from './securityUtils.js';
import {
  atomicWriteJsonSync,
  readJsonWithBackupFallback,
} from './persistentJsonStore.js';
import {
  createDurableVersionTracker,
  type DurableCollectionLoadResult,
  type KnownDurableVersion,
} from './durableAdapter.js';

export type TemplateCategory =
  | 'complaints'
  | 'pumping'
  | 'levels'
  | 'excel_style'
  | 'custom';

export interface TemplateCustomColumnSchema {
  id: string;
  name: string;
  type: 'text' | 'number' | 'date' | 'time' | 'image';
}

export interface TemplateExcelStyleSchema {
  presetId?: 'formal' | 'zebra' | 'summary_totals' | 'clean_minimal';
  headerColor?: string;
  syncHeaderWithTheme?: boolean;
  showGridlines?: boolean;
  zebraStriping?: boolean;
  freezeHeader?: boolean;
  autoColumnWidth?: boolean;
  includeSummaryRow?: boolean;
  headerFontName?: 'Cairo' | 'Calibri' | 'Arial' | 'Tahoma';
  headerFontSize?: number;
  headerBold?: boolean;
  headerFontColor?: string;
  bodyFontSize?: number;
  borderStyle?: 'thin' | 'medium' | 'hair' | 'none';
  borderColor?: string;
  zebraColor?: string;
  textAlign?: 'center' | 'right' | 'left';
  wrapText?: boolean;
  sheetDirection?: 'auto' | 'rtl' | 'ltr';
  rowHeight?: number;
  columnWidthScale?: number;
  freezeColumns?: number;
  autoFilter?: boolean;
  numberFormat?: 'general' | 'thousands' | 'two_decimals';
  printTitle?: string;
  printFooter?: string;
  pageNumbers?: boolean;
  printOrientation?: 'landscape' | 'portrait';
  paperSize?: 'A4' | 'A3' | 'Letter';
  fitToPage?: boolean;
  repeatHeaderRow?: boolean;
}

export interface TemplateAnalyticsPanelItem {
  id: string;
  visible: boolean;
  order: number;
}

export interface TemplateAnalyticsLayoutSchema {
  panels?: TemplateAnalyticsPanelItem[];
}

export interface TemplateTrialUser {
  deviceId: string;
  operatorName: string;
  operatorPhone: string;
  triedAt: string;
}

export interface TemplateCodeDefinitionSchema {
  name: string;
  description?: string;
  columns: Array<{
    id: string;
    name: string;
    type: 'text' | 'number' | 'date' | 'time' | 'image';
    required?: boolean;
  }>;
  rows: string[];
  indicators: Array<{
    column: string;
    kind: 'sum' | 'average' | 'max' | 'min' | 'count' | 'completion';
    label?: string;
  }>;
  page?: {
    title?: string;
    subtitle?: string;
    theme?: 'navy' | 'emerald' | 'violet' | 'slate';
    density?: 'comfortable' | 'compact';
    sections: Array<{
      id: string;
      type: 'indicators' | 'chart' | 'table' | 'text';
      title?: string;
      span?: 1 | 2;
      text?: string;
      chart?: { kind: 'bar' | 'line' | 'pie'; column: string; label?: string };
    }>;
  };
}

export interface StoredTemplate {
  id: string;
  kind?: 'flowmeter_monthly' | 'code' | 'customer_info' | 'meter_search';
  codeDefinition?: TemplateCodeDefinitionSchema;
  name: string;
  description: string;
  category: TemplateCategory;
  programName: string;
  columnTitles: Record<string, string>;
  customColumns: TemplateCustomColumnSchema[];
  excelStyle?: TemplateExcelStyleSchema;
  analyticsLayout?: TemplateAnalyticsLayoutSchema;
  createdByName: string;
  createdByPhone: string;
  createdByDeviceId: string;
  createdAt: string;
  updatedAt: string;
  isActive: boolean;
  trialsCount: number;
  triedBy: TemplateTrialUser[];
}

export type PublicSharedTemplate = Omit<
  StoredTemplate,
  'createdByPhone' | 'createdByDeviceId' | 'triedBy'
>;

const DISALLOWED_OBJECT_KEYS = new Set(['__proto__', 'constructor', 'prototype']);
const MAX_TEMPLATES = 250;
const MAX_TRIED_BY = 300;
const HEX_COLOR_RE = /^#[0-9a-fA-F]{6}$/;

function sanitizeColumnTitles(raw: unknown): Record<string, string> {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return {};
  const clean: Record<string, string> = {};
  let count = 0;
  for (const [k, v] of Object.entries(raw as Record<string, unknown>)) {
    if (count >= 40) break;
    if (DISALLOWED_OBJECT_KEYS.has(k)) continue;
    const cleanKey = sanitizeTextField(k, 60);
    const cleanVal = sanitizeTextField(v, 60);
    if (cleanKey && cleanVal) {
      clean[cleanKey] = cleanVal;
      count += 1;
    }
  }
  return clean;
}

function sanitizeCustomColumnsSchema(raw: unknown): TemplateCustomColumnSchema[] {
  if (!Array.isArray(raw)) return [];
  const out: TemplateCustomColumnSchema[] = [];
  for (const item of raw.slice(0, 40)) {
    if (!item || typeof item !== 'object' || Array.isArray(item)) continue;
    const col = item as Record<string, unknown>;
    const id = sanitizeTextField(col.id, 60);
    const name = sanitizeTextField(col.name, 60);
    if (!id || !name) continue;
    const t = col.type;
    const safeType =
      t === 'image' || t === 'date' || t === 'number' || t === 'time' || t === 'text'
        ? t
        : 'text';
    out.push({ id, name, type: safeType });
  }
  return out;
}

function sanitizeExcelStyleSchema(raw: unknown): TemplateExcelStyleSchema | undefined {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return undefined;
  const s = raw as Record<string, unknown>;
  const pick = <T extends string>(v: unknown, allowed: readonly T[], fb: T): T =>
    typeof v === 'string' && (allowed as readonly string[]).includes(v) ? (v as T) : fb;
  const bool = (v: unknown, fb: boolean) => (typeof v === 'boolean' ? v : fb);
  const num = (v: unknown, fb: number, min: number, max: number) => {
    const n = typeof v === 'number' ? v : Number(v);
    return Number.isFinite(n) ? Math.min(max, Math.max(min, n)) : fb;
  };
  const color = (v: unknown, fb: string) => {
    const c = typeof v === 'string' ? v.trim() : '';
    return HEX_COLOR_RE.test(c) ? c : fb;
  };
  return {
    presetId: pick(s.presetId, ['formal', 'zebra', 'summary_totals', 'clean_minimal'] as const, 'formal'),
    headerColor: color(s.headerColor, '#1E3A5F'),
    syncHeaderWithTheme: bool(s.syncHeaderWithTheme, false),
    showGridlines: bool(s.showGridlines, true),
    zebraStriping: bool(s.zebraStriping, true),
    freezeHeader: bool(s.freezeHeader, true),
    autoColumnWidth: bool(s.autoColumnWidth, true),
    includeSummaryRow: bool(s.includeSummaryRow, false),
    headerFontName: pick(s.headerFontName, ['Cairo', 'Calibri', 'Arial', 'Tahoma'] as const, 'Cairo'),
    headerFontSize: Math.round(num(s.headerFontSize, 11, 9, 18)),
    headerBold: bool(s.headerBold, true),
    headerFontColor: color(s.headerFontColor, '#FFFFFF'),
    bodyFontSize: Math.round(num(s.bodyFontSize, 10, 8, 16)),
    borderStyle: pick(s.borderStyle, ['thin', 'medium', 'hair', 'none'] as const, 'thin'),
    borderColor: color(s.borderColor, '#CBD5E1'),
    zebraColor: color(s.zebraColor, '#F8FAFC'),
    textAlign: pick(s.textAlign, ['center', 'right', 'left'] as const, 'center'),
    wrapText: bool(s.wrapText, true),
    sheetDirection: pick(s.sheetDirection, ['auto', 'rtl', 'ltr'] as const, 'auto'),
    rowHeight: Math.round(num(s.rowHeight, 24, 16, 48)),
    columnWidthScale: Math.round(num(s.columnWidthScale, 1, 0.6, 1.8) * 100) / 100,
    freezeColumns: Math.round(num(s.freezeColumns, 0, 0, 3)),
    autoFilter: bool(s.autoFilter, true),
    numberFormat: pick(s.numberFormat, ['general', 'thousands', 'two_decimals'] as const, 'general'),
    printTitle: sanitizeTextField(s.printTitle, 80),
    printFooter: sanitizeTextField(s.printFooter, 80),
    pageNumbers: bool(s.pageNumbers, true),
    printOrientation: pick(s.printOrientation, ['landscape', 'portrait'] as const, 'landscape'),
    paperSize: pick(s.paperSize, ['A4', 'A3', 'Letter'] as const, 'A4'),
    fitToPage: bool(s.fitToPage, true),
    repeatHeaderRow: bool(s.repeatHeaderRow, true),
  };
}

function sanitizeAnalyticsLayoutSchema(raw: unknown): TemplateAnalyticsLayoutSchema | undefined {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return undefined;
  const l = raw as Record<string, unknown>;
  if (!Array.isArray(l.panels)) return undefined;
  const panels: TemplateAnalyticsPanelItem[] = [];
  const allowedIds = new Set([
    'contractor_inspector',
    'by_type',
    'by_contractor',
    'yearly_sla',
  ]);
  for (const item of l.panels.slice(0, 10)) {
    if (!item || typeof item !== 'object' || Array.isArray(item)) continue;
    const p = item as Record<string, unknown>;
    const id = sanitizeTextField(p.id, 40);
    if (!id || !allowedIds.has(id)) continue;
    panels.push({
      id,
      visible: typeof p.visible === 'boolean' ? p.visible : true,
      order: typeof p.order === 'number' && Number.isFinite(p.order) ? Math.round(p.order) : panels.length,
    });
  }
  return panels.length > 0 ? { panels } : undefined;
}

function sanitizeTemplateKind(raw: unknown): 'flowmeter_monthly' | 'code' | 'customer_info' | 'meter_search' | undefined {
  return raw === 'flowmeter_monthly' || raw === 'code' || raw === 'customer_info' || raw === 'meter_search' ? raw : undefined;
}

function sanitizeCodeDefinitionSchema(raw: unknown): TemplateCodeDefinitionSchema | undefined {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return undefined;
  const obj = raw as Record<string, unknown>;
  const name = sanitizeTextField(obj.name, 90);
  if (!name || !Array.isArray(obj.columns) || obj.columns.length === 0 || obj.columns.length > 30) {
    return undefined;
  }
  const columns: TemplateCodeDefinitionSchema['columns'] = [];
  const seen = new Set<string>();
  for (const item of obj.columns) {
    if (!item || typeof item !== 'object' || Array.isArray(item)) return undefined;
    const col = item as Record<string, unknown>;
    const colName = sanitizeTextField(col.name, 60);
    const t = col.type;
    if (!colName || seen.has(colName)) return undefined;
    if (t !== 'text' && t !== 'number' && t !== 'date' && t !== 'time' && t !== 'image') return undefined;
    seen.add(colName);
    columns.push({
      id: sanitizeTextField(col.id, 60) || `col_${columns.length + 1}`,
      name: colName,
      type: t,
      required: col.required === true,
    });
  }
  const rows: string[] = [];
  if (Array.isArray(obj.rows)) {
    for (const r of obj.rows.slice(0, 200)) {
      const label = sanitizeTextField(r, 90);
      if (label && !rows.includes(label)) rows.push(label);
    }
  }
  const indicators: TemplateCodeDefinitionSchema['indicators'] = [];
  if (Array.isArray(obj.indicators)) {
    for (const item of obj.indicators.slice(0, 12)) {
      if (!item || typeof item !== 'object' || Array.isArray(item)) continue;
      const ind = item as Record<string, unknown>;
      const column = sanitizeTextField(ind.column, 60);
      const kind = ind.kind;
      if (!columns.some((c) => c.name === column || c.id === column)) continue;
      if (
        kind !== 'sum' && kind !== 'average' && kind !== 'max' &&
        kind !== 'min' && kind !== 'count' && kind !== 'completion'
      ) continue;
      indicators.push({ column, kind, label: sanitizeTextField(ind.label, 60) || undefined });
    }
  }
  let page: TemplateCodeDefinitionSchema['page'];
  if (obj.page && typeof obj.page === 'object' && !Array.isArray(obj.page)) {
    const pg = obj.page as Record<string, unknown>;
    if (Array.isArray(pg.sections) && pg.sections.length > 0 && pg.sections.length <= 12) {
      const sections: NonNullable<TemplateCodeDefinitionSchema['page']>['sections'] = [];
      const seenIds = new Set<string>();
      let valid = true;
      for (const item of pg.sections) {
        if (!item || typeof item !== 'object' || Array.isArray(item)) { valid = false; break; }
        const sec = item as Record<string, unknown>;
        const id = sanitizeTextField(sec.id, 40);
        const type = sec.type;
        if (!id || seenIds.has(id)) { valid = false; break; }
        if (type !== 'indicators' && type !== 'chart' && type !== 'table' && type !== 'text') { valid = false; break; }
        seenIds.add(id);
        let chart: { kind: 'bar' | 'line' | 'pie'; column: string; label?: string } | undefined;
        if (type === 'chart') {
          const ch = sec.chart as Record<string, unknown> | undefined;
          const column = sanitizeTextField(ch?.column, 60);
          const kind = ch?.kind;
          const col = columns.find((c) => c.name === column || c.id === column);
          if (!col || col.type !== 'number' || (kind !== 'bar' && kind !== 'line' && kind !== 'pie')) { valid = false; break; }
          chart = { kind, column, label: sanitizeTextField(ch?.label, 60) || undefined };
        }
        sections.push({
          id, type,
          title: sanitizeTextField(sec.title, 80) || undefined,
          span: sec.span === 2 ? 2 : 1,
          text: type === 'text' ? sanitizeTextField(sec.text, 500) || undefined : undefined,
          ...(chart ? { chart } : {}),
        });
      }
      if (valid && sections.length > 0) {
        page = {
          title: sanitizeTextField(pg.title, 90) || undefined,
          subtitle: sanitizeTextField(pg.subtitle, 200) || undefined,
          theme: pg.theme === 'emerald' || pg.theme === 'violet' || pg.theme === 'slate' ? pg.theme : 'navy',
          density: pg.density === 'compact' ? 'compact' : 'comfortable',
          sections,
        };
      }
    }
  }
  return {
    name,
    description: sanitizeTextField(obj.description, 300) || undefined,
    columns,
    rows,
    indicators,
    ...(page ? { page } : {}),
  };
}

function sanitizeCategory(raw: unknown): TemplateCategory {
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

function sanitizeTriedBy(raw: unknown): TemplateTrialUser[] {
  if (!Array.isArray(raw)) return [];
  const list: TemplateTrialUser[] = [];
  for (const item of raw.slice(0, MAX_TRIED_BY)) {
    if (!item || typeof item !== 'object' || Array.isArray(item)) continue;
    const u = item as Record<string, unknown>;
    const deviceId = sanitizeTextField(u.deviceId, 64);
    if (!deviceId) continue;
    list.push({
      deviceId,
      operatorName: sanitizeTextField(u.operatorName, 100) || 'مستخدم_عام',
      operatorPhone: sanitizePhoneField(u.operatorPhone, 30),
      triedAt:
        typeof u.triedAt === 'string' && !Number.isNaN(Date.parse(u.triedAt))
          ? new Date(u.triedAt).toISOString()
          : new Date().toISOString(),
    });
  }
  return list;
}

export function toPublicSharedTemplate(tpl: StoredTemplate): PublicSharedTemplate {
  const {
    createdByPhone: _omitPhone,
    createdByDeviceId: _omitDev,
    triedBy: _omitTried,
    ...publicFields
  } = tpl;
  return publicFields;
}

export interface TemplatesDurableAdapter {
  loadCollection(collection: string): Promise<unknown>;
  /** May return the new durable version so refreshes skip our own payload. */
  save(collection: string, data: unknown): Promise<string | number | void>;
  /** Version-checked load (egress guard); optional, old adapters still work. */
  loadCollectionIfChanged?(
    collection: string,
    knownVersion: KnownDurableVersion
  ): Promise<DurableCollectionLoadResult>;
}

export function createTemplatesStore(options?: {
  persistFilePath?: string;
  durableAdapter?: TemplatesDurableAdapter;
}) {
  const persistFilePath = options?.persistFilePath;
  const templates = new Map<string, StoredTemplate>();
  // Owner deletions stay deleted across restarts, durable merges and backup
  // restores (a deleted built-in must not resurrect from the constructor).
  const deletedTemplateIds = new Set<string>();
  let pendingDurable: Promise<void> = Promise.resolve();
  let durableError: Error | null = null;
  let lastDurableLoadAt = 0;
  let durableLoadInFlight: Promise<void> | null = null;
  const templatesVersion = createDurableVersionTracker('templates');
  const scheduleDurableSave = (payload: unknown) => {
    if (!options?.durableAdapter) return;
    const snapshot = JSON.parse(JSON.stringify(payload)) as unknown;
    pendingDurable = pendingDurable
      .then(async () => {
        templatesVersion.noteSaved(
          await options.durableAdapter!.save('templates', snapshot)
        );
      })
      .catch((err) => {
        templatesVersion.noteSaveFailed();
        durableError = err instanceof Error ? err : new Error(String(err));
      });
  };

  templates.set('builtin_al_ghazalah_water_distribution', {
    id: 'builtin_al_ghazalah_water_distribution',
    name: 'كمية المياه الموزعة بالغزالة',
    description: 'قالب رسمي لمتابعة كميات المياه الموزعة لـ 37 موقع بمدن وقرى الغزالة مع الترحيل التلقائي وحساب TOTAL',
    category: 'pumping',
    programName: 'كمية المياه الموزعة بالغزالة',
    columnTitles: {
      'الموقع': 'اسم المدينة/ قرية',
      'تاريخ العملية': 'التاريخ',
      'أمر العمل \\ العملية': 'رقم الدورة',
    },
    customColumns: [
      { id: 'flowmeter_reading', name: 'قرائة الفلومياتر', type: 'number' },
      { id: 'flowmeter_photo', name: 'صوره الفولمياتر', type: 'image' },
    ],
    excelStyle: {
      presetId: 'summary_totals',
      headerColor: '#1E3A5F',
      freezeHeader: true,
      autoColumnWidth: true,
      includeSummaryRow: true,
    },
    createdByName: 'إدارة نظام المتابعة',
    createdByPhone: '',
    createdByDeviceId: 'system_builtin',
    createdAt: '2026-01-01T00:00:00.000Z',
    updatedAt: '2026-12-13T00:00:00.000Z',
    isActive: true,
    trialsCount: 142,
    triedBy: [],
  });

  templates.set('builtin_flowmeter_monthly_quantities', {
    id: 'builtin_flowmeter_monthly_quantities',
    kind: 'flowmeter_monthly',
    name: 'قراءة الفلوميتر + الكمية',
    description: 'قالب اختياري لقراءة الفلوميتر والكمية لشهر كامل: قبل/بعد/الكمية لكل يوم و37 منطقة، صورة قراءة ومؤشرات لكل منطقة، وتصدير Excel بصيغ حية.',
    category: 'pumping',
    programName: 'قراءة الفلوميتر + الكمية',
    columnTitles: { 'الموقع': 'اسم المدينة/ قرية', 'تاريخ العملية': 'التاريخ' },
    customColumns: [
      { id: 'flowmeter_reading_before', name: 'قبل', type: 'number' },
      { id: 'flowmeter_reading', name: 'بعد', type: 'number' },
      { id: 'flowmeter_quantity', name: 'الكمية', type: 'number' },
      { id: 'flowmeter_photo', name: 'صورة القراءة', type: 'image' },
    ],
    excelStyle: {
      presetId: 'summary_totals',
      headerColor: '#1E3A5F',
      freezeHeader: true,
      autoColumnWidth: true,
      includeSummaryRow: true,
    },
    createdByName: 'إدارة نظام المتابعة',
    createdByPhone: '',
    createdByDeviceId: 'system_builtin',
    createdAt: '2026-01-01T00:00:00.000Z',
    updatedAt: '2026-12-16T00:00:00.000Z',
    isActive: true,
    trialsCount: 0,
    triedBy: [],
  });

  templates.set('builtin_customer_info_meters', {
    id: 'builtin_customer_info_meters',
    kind: 'customer_info',
    name: 'بيانات العملاء والعدادات',
    description: 'قالب بيانات العملاء: ارفع ملف Customer Information Details كل فترة، مؤشرات Active للمياه والعدادات والصرف، بحث برقم العداد/الحساب، ثلاثة أعمدة صور (العداد، الطبلون، موقع العداد على البيت)، ومقارنة ذكية عند كل رفع جديد.',
    category: 'custom',
    programName: 'بيانات العملاء والعدادات',
    columnTitles: {},
    customColumns: [
      { id: 'customer_meter_photo', name: 'صورة العداد', type: 'image' },
      { id: 'customer_panel_photo', name: 'صورة الطبلون', type: 'image' },
      { id: 'customer_location_photo', name: 'صورة موقع العداد على البيت', type: 'image' },
    ],
    createdByName: 'إدارة نظام المتابعة',
    createdByPhone: '',
    createdByDeviceId: 'system_builtin',
    createdAt: '2026-01-01T00:00:00.000Z',
    updatedAt: '2026-12-18T00:00:00.000Z',
    isActive: true,
    trialsCount: 0,
    triedBy: [],
  });

  templates.set('builtin_meter_search', {
    id: 'builtin_meter_search',
    kind: 'meter_search',
    name: 'بحث العدادات',
    description: 'ابحث برقم العداد (كتابة أو باركود) في كل العدادات: هل هو في البلاغات و/أو العملاء، بلاغاته السابقة، وبياناته من قالب العملاء.',
    category: 'custom',
    programName: 'بحث العدادات',
    columnTitles: {},
    customColumns: [],
    createdByName: 'إدارة نظام المتابعة',
    createdByPhone: '',
    createdByDeviceId: 'system_builtin',
    createdAt: '2026-01-01T00:00:00.000Z',
    updatedAt: '2026-12-18T00:00:00.000Z',
    isActive: true,
    trialsCount: 0,
    triedBy: [],
  });

  const parseTemplate = (item: unknown): StoredTemplate | null => {
    if (!item || typeof item !== 'object' || Array.isArray(item)) return null;
    const t = item as Record<string, unknown>;
    const id = sanitizeTextField(t.id, 64);
    const name = sanitizeTextField(t.name, 90);
    if (!id || !name) return null;
    const triedBy = sanitizeTriedBy(t.triedBy);
    return {
      id,
      ...(sanitizeTemplateKind(t.kind) ? { kind: sanitizeTemplateKind(t.kind) } : {}),
      ...(sanitizeTemplateKind(t.kind) === 'code' && sanitizeCodeDefinitionSchema(t.codeDefinition)
        ? { codeDefinition: sanitizeCodeDefinitionSchema(t.codeDefinition) }
        : {}),
      name,
      description: sanitizeTextField(t.description, 300),
      category: sanitizeCategory(t.category),
      programName: sanitizeTextField(t.programName, 80) || 'نظام المتابعة',
      columnTitles: sanitizeColumnTitles(t.columnTitles),
      customColumns: sanitizeCustomColumnsSchema(t.customColumns),
      ...(sanitizeExcelStyleSchema(t.excelStyle)
        ? { excelStyle: sanitizeExcelStyleSchema(t.excelStyle) }
        : {}),
      ...(sanitizeAnalyticsLayoutSchema(t.analyticsLayout)
        ? { analyticsLayout: sanitizeAnalyticsLayoutSchema(t.analyticsLayout) }
        : {}),
      createdByName: sanitizeTextField(t.createdByName, 100) || 'مستخدم_عام',
      createdByPhone: sanitizePhoneField(t.createdByPhone, 30),
      createdByDeviceId: sanitizeTextField(t.createdByDeviceId, 64) || 'unknown_device',
      createdAt:
        typeof t.createdAt === 'string' && !Number.isNaN(Date.parse(t.createdAt))
          ? new Date(t.createdAt).toISOString()
          : new Date().toISOString(),
      updatedAt:
        typeof t.updatedAt === 'string' && !Number.isNaN(Date.parse(t.updatedAt))
          ? new Date(t.updatedAt).toISOString()
          : new Date().toISOString(),
      // Legacy records without an explicit flag: only the built-in
      // official template stays visible; everything else defaults to
      // inactive so a shared template never force-activates on load.
      isActive:
        typeof t.isActive === 'boolean'
          ? t.isActive
          : id === 'builtin_al_ghazalah_water_distribution',
      trialsCount:
        typeof t.trialsCount === 'number' && Number.isFinite(t.trialsCount)
          ? Math.max(triedBy.length, Math.round(t.trialsCount))
          : triedBy.length,
      triedBy,
    };
  };

  /** Accepts the legacy bare array and the current {templates, deletedTemplateIds}. */
  const parseSnapshot = (
    parsed: unknown
  ): { templates: StoredTemplate[]; deletedTemplateIds: string[] } => {
    const rawList = Array.isArray(parsed)
      ? parsed
      : parsed && typeof parsed === 'object' && Array.isArray((parsed as Record<string, unknown>).templates)
        ? ((parsed as Record<string, unknown>).templates as unknown[])
        : [];
    const rawDeleted =
      parsed && typeof parsed === 'object' && !Array.isArray(parsed) &&
      Array.isArray((parsed as Record<string, unknown>).deletedTemplateIds)
        ? ((parsed as Record<string, unknown>).deletedTemplateIds as unknown[])
        : [];
    return {
      templates: rawList
        .slice(0, MAX_TEMPLATES)
        .map(parseTemplate)
        .filter((t): t is StoredTemplate => Boolean(t)),
      deletedTemplateIds: rawDeleted
        .map((x) => sanitizeTextField(x, 64))
        .filter(Boolean)
        .slice(0, 1000),
    };
  };

  /** Union merge: newer updatedAt wins per id; deletion tombstones always win. */
  const mergeSnapshot = (parsed: unknown, opts?: { incomingWins?: boolean }) => {
    const incoming = parseSnapshot(parsed);
    for (const id of incoming.deletedTemplateIds) deletedTemplateIds.add(id);
    for (const tpl of incoming.templates) {
      if (deletedTemplateIds.has(tpl.id)) continue;
      const existing = templates.get(tpl.id);
      if (
        !existing ||
        opts?.incomingWins ||
        Date.parse(tpl.updatedAt) >= Date.parse(existing.updatedAt)
      ) {
        templates.set(tpl.id, tpl);
      }
    }
    for (const id of deletedTemplateIds) templates.delete(id);
  };

  const snapshotPayload = () => ({
    templates: Array.from(templates.values()).slice(0, MAX_TEMPLATES),
    deletedTemplateIds: [...deletedTemplateIds],
  });

  const loadFromDisk = () => {
    if (!persistFilePath) return;
    try {
      const { data: parsed } = readJsonWithBackupFallback<unknown>(persistFilePath);
      // Disk file is authoritative over the constructor built-ins (owner
      // edits to a built-in may carry an older updatedAt than a shipped
      // definition bump).
      if (parsed) mergeSnapshot(parsed, { incomingWins: true });
    } catch {
      // ignore disk read errors
    }
  };

  const saveToDisk = () => {
    const payload = snapshotPayload();
    scheduleDurableSave(payload);
    if (!persistFilePath) return;
    try {
      atomicWriteJsonSync(persistFilePath, payload);
    } catch {
      // ignore disk write errors; durable adapter remains authoritative
    }
  };

  const initDurable = async (): Promise<{ durable: boolean }> => {
    if (!options?.durableAdapter) return { durable: false };
    mergeSnapshot((await templatesVersion.load(options.durableAdapter)).payload);
    saveToDisk();
    await flushPersistence();
    return { durable: true };
  };

  /**
   * Pull the durable snapshot again and union-merge it. Another instance may
   * have deleted a template (tombstone) or added/edited one after this
   * instance started; without this refresh a stale instance keeps listing
   * the deleted template in the dashboard and its next save resurrects it.
   * Tombstones always win in the merge, so a permanent owner deletion never
   * comes back. Locally applied copies on users' devices are untouched —
   * this only governs the shared gallery/dashboard listing.
   */
  const refreshFromDurable = async (force = false): Promise<void> => {
    if (!options?.durableAdapter) return;
    const now = Date.now();
    if (!force && now - lastDurableLoadAt < 5000) return;
    if (durableLoadInFlight) return durableLoadInFlight;
    lastDurableLoadAt = now;
    durableLoadInFlight = (async () => {
      try {
        await pendingDurable.catch(() => undefined);
        const loaded = await templatesVersion.load(options.durableAdapter!);
        if (!loaded.changed) return; // version match: no payload transferred
        const before = JSON.stringify(snapshotPayload());
        mergeSnapshot(loaded.payload);
        // Propagate the union (incl. learned tombstones) so no stale
        // snapshot can overwrite the deletion later.
        if (JSON.stringify(snapshotPayload()) !== before) saveToDisk();
      } catch {
        // Local state remains usable; next refresh retries.
        lastDurableLoadAt = 0;
      } finally {
        durableLoadInFlight = null;
      }
    })();
    return durableLoadInFlight;
  };

  const listDeletedTemplateIds = (): string[] => [...deletedTemplateIds];

  const flushPersistence = async (): Promise<void> => {
    await pendingDurable;
    if (durableError) {
      const err = durableError;
      durableError = null;
      throw err;
    }
  };

  loadFromDisk();

  const createTemplate = (params: {
    name?: unknown;
    description?: unknown;
    category?: unknown;
    programName?: unknown;
    columnTitles?: unknown;
    customColumns?: unknown;
    excelStyle?: unknown;
    analyticsLayout?: unknown;
    kind?: unknown;
    codeDefinition?: unknown;
    isActive?: unknown;
    createdByName?: unknown;
    createdByPhone?: unknown;
    createdByDeviceId?: unknown;
  }): StoredTemplate => {
    const cleanName = sanitizeTextField(params.name, 90);
    if (!cleanName) {
      throw new Error('اسم القالب مطلوب.');
    }
    const now = new Date().toISOString();
    const id = `tpl_${Date.now().toString(36)}_${crypto.randomBytes(4).toString('hex')}`;
    const excelStyle = sanitizeExcelStyleSchema(params.excelStyle);
    const analyticsLayout = sanitizeAnalyticsLayoutSchema(params.analyticsLayout);

    // Guarantee strict isolation: UI schema & style fields ONLY — never reports, bios, avatars, posts, chats.
    const kind = sanitizeTemplateKind(params.kind);
    const codeDefinition = kind === 'code' ? sanitizeCodeDefinitionSchema(params.codeDefinition) : undefined;
    const created: StoredTemplate = {
      id,
      ...(kind ? { kind } : {}),
      ...(codeDefinition ? { codeDefinition } : {}),
      name: cleanName,
      description: sanitizeTextField(params.description, 300),
      category: sanitizeCategory(params.category),
      programName: sanitizeTextField(params.programName, 80) || 'نظام المتابعة',
      columnTitles: sanitizeColumnTitles(params.columnTitles),
      customColumns: sanitizeCustomColumnsSchema(params.customColumns),
      ...(excelStyle ? { excelStyle } : {}),
      ...(analyticsLayout ? { analyticsLayout } : {}),
      createdByName: sanitizeTextField(params.createdByName, 100) || 'مستخدم_عام',
      createdByPhone: sanitizePhoneField(params.createdByPhone, 30),
      createdByDeviceId: sanitizeTextField(params.createdByDeviceId, 64) || 'unknown_device',
      createdAt: now,
      updatedAt: now,
      // «كل قالب على روحه» — a newly shared template is NOT force-activated.
      // It stays inactive (invisible to users' public gallery) until the owner
      // explicitly enables it in the dashboard, and even then each user must
      // choose to apply it themselves — sharing never applies it for them.
      isActive: params.isActive === true,
      trialsCount: 0,
      triedBy: [],
    };

    templates.set(id, created);
    if (templates.size > MAX_TEMPLATES) {
      const oldest = Array.from(templates.values()).sort(
        (a, b) => new Date(a.updatedAt).getTime() - new Date(b.updatedAt).getTime()
      )[0];
      if (oldest && oldest.id !== id) {
        templates.delete(oldest.id);
      }
    }
    saveToDisk();
    return created;
  };

  const listPublicTemplates = (): PublicSharedTemplate[] => {
    return Array.from(templates.values())
      .filter((t) => t.isActive)
      .sort((a, b) => new Date(b.updatedAt).getTime() - new Date(a.updatedAt).getTime())
      .map(toPublicSharedTemplate);
  };

  const listOwnerTemplates = (): StoredTemplate[] => {
    return Array.from(templates.values()).sort(
      (a, b) => new Date(b.updatedAt).getTime() - new Date(a.updatedAt).getTime()
    );
  };

  const getTemplate = (id: string): StoredTemplate | null => {
    const cleanId = sanitizeTextField(id, 64);
    if (!cleanId) return null;
    return templates.get(cleanId) || null;
  };

  const recordTrial = (
    templateId: string,
    actor: { deviceId?: unknown; operatorName?: unknown; operatorPhone?: unknown }
  ): StoredTemplate | null => {
    const tpl = getTemplate(templateId);
    if (!tpl || !tpl.isActive) return null;
    const deviceId = sanitizeTextField(actor.deviceId, 64) || 'unknown_device';
    const operatorName = sanitizeTextField(actor.operatorName, 100) || 'مستخدم_عام';
    const operatorPhone = sanitizePhoneField(actor.operatorPhone, 30);
    const now = new Date().toISOString();

    const existingIdx = tpl.triedBy.findIndex(
      (u) => u.deviceId === deviceId || (operatorPhone && u.operatorPhone === operatorPhone)
    );
    const entry: TemplateTrialUser = {
      deviceId,
      operatorName,
      operatorPhone,
      triedAt: now,
    };
    const nextTriedBy = [...tpl.triedBy];
    if (existingIdx >= 0) {
      nextTriedBy[existingIdx] = entry;
    } else {
      nextTriedBy.unshift(entry);
    }

    const updated: StoredTemplate = {
      ...tpl,
      trialsCount: tpl.trialsCount + 1,
      triedBy: nextTriedBy.slice(0, MAX_TRIED_BY),
      updatedAt: tpl.updatedAt,
    };
    templates.set(tpl.id, updated);
    saveToDisk();
    return updated;
  };

  const updateTemplate = (
    templateId: string,
    patch: {
      name?: unknown;
      description?: unknown;
      category?: unknown;
      programName?: unknown;
      columnTitles?: unknown;
      customColumns?: unknown;
      excelStyle?: unknown;
      analyticsLayout?: unknown;
      isActive?: unknown;
    }
  ): StoredTemplate | null => {
    const existing = getTemplate(templateId);
    if (!existing) return null;

    const cleanName =
      patch.name !== undefined ? sanitizeTextField(patch.name, 90) : existing.name;
    const next: StoredTemplate = {
      ...existing,
      name: cleanName || existing.name,
      description:
        patch.description !== undefined
          ? sanitizeTextField(patch.description, 300)
          : existing.description,
      category:
        patch.category !== undefined ? sanitizeCategory(patch.category) : existing.category,
      programName:
        patch.programName !== undefined
          ? sanitizeTextField(patch.programName, 80) || existing.programName
          : existing.programName,
      columnTitles:
        patch.columnTitles !== undefined
          ? sanitizeColumnTitles(patch.columnTitles)
          : existing.columnTitles,
      customColumns:
        patch.customColumns !== undefined
          ? sanitizeCustomColumnsSchema(patch.customColumns)
          : existing.customColumns,
      excelStyle:
        patch.excelStyle !== undefined
          ? sanitizeExcelStyleSchema(patch.excelStyle)
          : existing.excelStyle,
      analyticsLayout:
        patch.analyticsLayout !== undefined
          ? sanitizeAnalyticsLayoutSchema(patch.analyticsLayout)
          : existing.analyticsLayout,
      isActive: typeof patch.isActive === 'boolean' ? patch.isActive : existing.isActive,
      updatedAt: new Date().toISOString(),
    };

    templates.set(existing.id, next);
    saveToDisk();
    return next;
  };

  /**
   * Permanent owner deletion: removes the template from the dashboard and
   * the public gallery and records a tombstone so it never resurrects from
   * built-in seeding, durable merges or backup restores. Idempotent —
   * deleting an already-deleted id succeeds. Users who already applied the
   * template keep their local copy and data; nothing here touches them.
   */
  const deleteTemplate = (
    templateId: string
  ): { deleted: boolean; alreadyDeleted: boolean } => {
    const cleanId = sanitizeTextField(templateId, 64);
    if (!cleanId) return { deleted: false, alreadyDeleted: false };
    const alreadyDeleted = deletedTemplateIds.has(cleanId) && !templates.has(cleanId);
    const deleted = templates.delete(cleanId);
    deletedTemplateIds.add(cleanId);
    saveToDisk();
    return { deleted, alreadyDeleted };
  };

  /** Owner-only full-backup support. */
  const exportSnapshot = () =>
    JSON.parse(JSON.stringify(snapshotPayload())) as {
      templates: StoredTemplate[];
      deletedTemplateIds: string[];
    };
  /**
   * Merge an imported snapshot. With `resurrectFromBackup` (explicit owner
   * full-backup restore only), templates present in the backup come back
   * even if a tombstone deleted them on this server — the owner restoring
   * his own backup means to bring them back (2026-12-18: «كمية المياه
   * الموزعة بالغزالة» stayed missing after restore). Ordinary durable
   * merges still let tombstones win, so deletions stay deleted.
   */
  const importMerge = (raw: unknown, opts?: { resurrectFromBackup?: boolean }): number => {
    if (opts?.resurrectFromBackup) {
      const incoming = parseSnapshot(raw);
      const backupDeleted = new Set(incoming.deletedTemplateIds);
      for (const tpl of incoming.templates) {
        if (!backupDeleted.has(tpl.id)) deletedTemplateIds.delete(tpl.id);
      }
    }
    mergeSnapshot(raw);
    saveToDisk();
    return templates.size;
  };

  return {
    createTemplate,
    listPublicTemplates,
    listOwnerTemplates,
    getTemplate,
    recordTrial,
    updateTemplate,
    deleteTemplate,
    exportSnapshot,
    importMerge,
    listDeletedTemplateIds,
    refreshFromDurable,
    initDurable,
    flushPersistence,
  };
}
