import { sanitizeHexColor } from './appearance';

export type ExcelStylePresetId =
  | 'formal'
  | 'zebra'
  | 'summary_totals'
  | 'clean_minimal';

export type ExcelBorderStyle = 'thin' | 'medium' | 'hair' | 'none';
export type ExcelTextAlign = 'center' | 'right' | 'left';
export type ExcelNumberFormatId = 'general' | 'thousands' | 'two_decimals';
export type ExcelSheetDirection = 'auto' | 'rtl' | 'ltr';
export type ExcelPrintOrientation = 'landscape' | 'portrait';
export type ExcelPaperSizeId = 'A4' | 'A3' | 'Letter';

export const EXCEL_HEADER_FONTS = ['Cairo', 'Calibri', 'Arial', 'Tahoma'] as const;
export type ExcelHeaderFont = (typeof EXCEL_HEADER_FONTS)[number];

/**
 * تنسيق جدول Excel + لوحة البلاغات: كل خيار هنا يُطبَّق فوراً على اللوحة
 * (معاينة حية) ويُحفظ، ويُطبَّق نفسه في ملف .xlsx المُصدَّر.
 */
export interface ExcelTableStyleConfig {
  presetId: ExcelStylePresetId;
  headerColor: string;
  syncHeaderWithTheme: boolean;
  showGridlines: boolean;
  zebraStriping: boolean;
  freezeHeader: boolean;
  autoColumnWidth: boolean;
  includeSummaryRow: boolean;
  // الترويسة والخطوط
  headerFontName: ExcelHeaderFont;
  headerFontSize: number;
  headerBold: boolean;
  headerFontColor: string;
  headerTextAlign: ExcelTextAlign;
  bodyFontSize: number;
  bodyFontColor: string;
  headerRowHeight: number;
  // الحدود والتظليل
  borderStyle: ExcelBorderStyle;
  borderColor: string;
  zebraColor: string;
  summaryRowColor: string;
  highlightOverdueRows: boolean;
  overdueRowColor: string;
  // المحاذاة والاتجاه والالتفاف
  textAlign: ExcelTextAlign;
  wrapText: boolean;
  sheetDirection: ExcelSheetDirection;
  // الأبعاد والتجميد والفلاتر
  rowHeight: number;
  columnWidthScale: number;
  freezeColumns: number;
  autoFilter: boolean;
  // تنسيق الأرقام
  numberFormat: ExcelNumberFormatId;
  // هوية الورقة والترويسة الاختيارية
  customSheetName: string;
  showBannerRow: boolean;
  bannerSubtitle: string;
  includeExportDateInBanner: boolean;
  summaryLabel: string;
  // الطباعة
  printTitle: string;
  printFooter: string;
  pageNumbers: boolean;
  printOrientation: ExcelPrintOrientation;
  paperSize: ExcelPaperSizeId;
  fitToPage: boolean;
  repeatHeaderRow: boolean;
}

export interface ExcelStylePresetMeta {
  id: ExcelStylePresetId;
  labelAr: string;
  labelEn: string;
  descriptionAr: string;
  descriptionEn: string;
  config: ExcelTableStyleConfig;
}

export const EXCEL_STYLE_STORAGE_KEY = 'balaghat_excel_table_style_v2';

export const DEFAULT_EXCEL_STYLE_CONFIG: ExcelTableStyleConfig = {
  presetId: 'formal',
  headerColor: '#1E3A5F',
  syncHeaderWithTheme: false,
  showGridlines: true,
  zebraStriping: true,
  freezeHeader: true,
  autoColumnWidth: true,
  includeSummaryRow: false,
  headerFontName: 'Cairo',
  headerFontSize: 11,
  headerBold: true,
  headerFontColor: '#FFFFFF',
  headerTextAlign: 'center',
  bodyFontSize: 10,
  bodyFontColor: '#0F172A',
  headerRowHeight: 0,
  borderStyle: 'thin',
  borderColor: '#CBD5E1',
  zebraColor: '#F8FAFC',
  summaryRowColor: '#E2E8F0',
  highlightOverdueRows: false,
  overdueRowColor: '#FEE2E2',
  textAlign: 'center',
  wrapText: true,
  sheetDirection: 'auto',
  rowHeight: 24,
  columnWidthScale: 1,
  freezeColumns: 0,
  autoFilter: true,
  numberFormat: 'general',
  customSheetName: '',
  showBannerRow: false,
  bannerSubtitle: '',
  includeExportDateInBanner: false,
  summaryLabel: '',
  printTitle: '',
  printFooter: '',
  pageNumbers: true,
  printOrientation: 'landscape',
  paperSize: 'A4',
  fitToPage: true,
  repeatHeaderRow: true,
};

function presetConfig(
  overrides: Partial<ExcelTableStyleConfig>
): ExcelTableStyleConfig {
  return { ...DEFAULT_EXCEL_STYLE_CONFIG, ...overrides };
}

export const EXCEL_STYLE_PRESETS: ExcelStylePresetMeta[] = [
  {
    id: 'formal',
    labelAr: 'جدول رسمي قياسي',
    labelEn: 'Formal Standard Grid',
    descriptionAr: 'ترويسة كحلية رسمية، حدود واضحة لكل الخلايا، وتجميد صف العناوين.',
    descriptionEn: 'Official navy header, crisp cell borders, and frozen header row.',
    config: presetConfig({
      presetId: 'formal',
      headerColor: '#1E3A5F',
      zebraStriping: false,
    }),
  },
  {
    id: 'zebra',
    labelAr: 'صفوف متناوبة (Zebra)',
    labelEn: 'Alternating Zebra Stripes',
    descriptionAr: 'تظليل متناوب للصفوف يسهل تتبع البيانات الطويلة بصرياً.',
    descriptionEn: 'Soft alternating row shading for scanning large datasets easily.',
    config: presetConfig({
      presetId: 'zebra',
      headerColor: '#0F766E',
      zebraStriping: true,
      zebraColor: '#ECFDF5',
    }),
  },
  {
    id: 'summary_totals',
    labelAr: 'جدول ملخص مع الإجمالي',
    labelEn: 'Summary Table + Totals Row',
    descriptionAr: 'يضيف صفاً ختامياً لإجمالي السجلات ومتوسط دقائق الإسناد في أسفل كل ورقة.',
    descriptionEn: 'Adds a styled footer row showing total count & average delay.',
    config: presetConfig({
      presetId: 'summary_totals',
      headerColor: '#1D4ED8',
      zebraStriping: true,
      includeSummaryRow: true,
    }),
  },
  {
    id: 'clean_minimal',
    labelAr: 'تنسيق هادئ ومبسّط',
    labelEn: 'Clean Minimal Table',
    descriptionAr: 'مظهر خفيف بدون خطوط شبكة خارجية مزدحمة وتباعد مريح للطباعة.',
    descriptionEn: 'Light uncluttered styling with subtle dividers and generous widths.',
    config: presetConfig({
      presetId: 'clean_minimal',
      headerColor: '#334155',
      showGridlines: false,
      zebraStriping: true,
      borderStyle: 'hair',
      rowHeight: 28,
      columnWidthScale: 1.1,
    }),
  },
];

function clampNumber(
  raw: unknown,
  fallback: number,
  min: number,
  max: number
): number {
  const n = typeof raw === 'number' ? raw : Number(raw);
  if (!Number.isFinite(n)) return fallback;
  return Math.min(max, Math.max(min, n));
}

function pickEnum<T extends string>(
  raw: unknown,
  allowed: readonly T[],
  fallback: T
): T {
  return typeof raw === 'string' && (allowed as readonly string[]).includes(raw)
    ? (raw as T)
    : fallback;
}

function boolOr(raw: unknown, fallback: boolean): boolean {
  return typeof raw === 'boolean' ? raw : fallback;
}

function textOr(raw: unknown, maxLen = 80): string {
  return typeof raw === 'string'
    ? raw.replace(/[\u0000-\u001F\u007F]/g, '').trim().slice(0, maxLen)
    : '';
}

export function normalizeExcelStyleConfig(
  raw?: Partial<ExcelTableStyleConfig> | null
): ExcelTableStyleConfig {
  const d = DEFAULT_EXCEL_STYLE_CONFIG;
  const r = (raw ?? {}) as Partial<ExcelTableStyleConfig>;
  return {
    presetId: pickEnum(
      r.presetId,
      ['formal', 'zebra', 'summary_totals', 'clean_minimal'] as const,
      d.presetId
    ),
    headerColor: sanitizeHexColor(r.headerColor, d.headerColor),
    syncHeaderWithTheme: boolOr(r.syncHeaderWithTheme, d.syncHeaderWithTheme),
    showGridlines: boolOr(r.showGridlines, d.showGridlines),
    zebraStriping: boolOr(r.zebraStriping, d.zebraStriping),
    freezeHeader: boolOr(r.freezeHeader, d.freezeHeader),
    autoColumnWidth: boolOr(r.autoColumnWidth, d.autoColumnWidth),
    includeSummaryRow: boolOr(r.includeSummaryRow, d.includeSummaryRow),
    headerFontName: pickEnum(r.headerFontName, EXCEL_HEADER_FONTS, d.headerFontName),
    headerFontSize: Math.round(clampNumber(r.headerFontSize, d.headerFontSize, 9, 18)),
    headerBold: boolOr(r.headerBold, d.headerBold),
    headerFontColor: sanitizeHexColor(r.headerFontColor, d.headerFontColor),
    headerTextAlign: pickEnum(
      r.headerTextAlign,
      ['center', 'right', 'left'] as const,
      d.headerTextAlign
    ),
    bodyFontSize: Math.round(clampNumber(r.bodyFontSize, d.bodyFontSize, 8, 16)),
    bodyFontColor: sanitizeHexColor(r.bodyFontColor, d.bodyFontColor),
    headerRowHeight: (() => {
      const h = Number(r.headerRowHeight);
      if (!Number.isFinite(h) || h <= 0) return 0;
      return Math.round(Math.min(64, Math.max(20, h)));
    })(),
    borderStyle: pickEnum(
      r.borderStyle,
      ['thin', 'medium', 'hair', 'none'] as const,
      d.borderStyle
    ),
    borderColor: sanitizeHexColor(r.borderColor, d.borderColor),
    zebraColor: sanitizeHexColor(r.zebraColor, d.zebraColor),
    summaryRowColor: sanitizeHexColor(r.summaryRowColor, d.summaryRowColor),
    highlightOverdueRows: boolOr(r.highlightOverdueRows, d.highlightOverdueRows),
    overdueRowColor: sanitizeHexColor(r.overdueRowColor, d.overdueRowColor),
    textAlign: pickEnum(r.textAlign, ['center', 'right', 'left'] as const, d.textAlign),
    wrapText: boolOr(r.wrapText, d.wrapText),
    sheetDirection: pickEnum(
      r.sheetDirection,
      ['auto', 'rtl', 'ltr'] as const,
      d.sheetDirection
    ),
    rowHeight: Math.round(clampNumber(r.rowHeight, d.rowHeight, 16, 48)),
    columnWidthScale:
      Math.round(clampNumber(r.columnWidthScale, d.columnWidthScale, 0.6, 1.8) * 100) / 100,
    freezeColumns: Math.round(clampNumber(r.freezeColumns, d.freezeColumns, 0, 3)),
    autoFilter: boolOr(r.autoFilter, d.autoFilter),
    numberFormat: pickEnum(
      r.numberFormat,
      ['general', 'thousands', 'two_decimals'] as const,
      d.numberFormat
    ),
    customSheetName: textOr(r.customSheetName, 31),
    showBannerRow: boolOr(r.showBannerRow, d.showBannerRow),
    bannerSubtitle: textOr(r.bannerSubtitle, 120),
    includeExportDateInBanner: boolOr(
      r.includeExportDateInBanner,
      d.includeExportDateInBanner
    ),
    summaryLabel: textOr(r.summaryLabel, 40),
    printTitle: textOr(r.printTitle),
    printFooter: textOr(r.printFooter),
    pageNumbers: boolOr(r.pageNumbers, d.pageNumbers),
    printOrientation: pickEnum(
      r.printOrientation,
      ['landscape', 'portrait'] as const,
      d.printOrientation
    ),
    paperSize: pickEnum(r.paperSize, ['A4', 'A3', 'Letter'] as const, d.paperSize),
    fitToPage: boolOr(r.fitToPage, d.fitToPage),
    repeatHeaderRow: boolOr(r.repeatHeaderRow, d.repeatHeaderRow),
  };
}

/**
 * Auto-fit a chosen Excel style to a template's own board labels:
 * long labels get wider columns / wrapped headers, wide boards go landscape
 * and fit-to-page, and the print title defaults to the template name.
 * The user's explicit choices (colors, fonts, borders) are preserved.
 */
export function adaptExcelStyleForTemplate(
  config: Partial<ExcelTableStyleConfig> | null | undefined,
  template: { name?: string; labels?: string[] }
): ExcelTableStyleConfig {
  const style = normalizeExcelStyleConfig(config);
  const labels = (template.labels || []).map((l) => String(l || '').trim()).filter(Boolean);
  const longest = labels.reduce((m, l) => Math.max(m, l.length), 0);
  const count = labels.length;
  return normalizeExcelStyleConfig({
    ...style,
    printTitle: style.printTitle || (template.name || '').trim().slice(0, 80),
    wrapText: longest > 18 ? true : style.wrapText,
    columnWidthScale: Math.min(
      1.8,
      Math.max(style.columnWidthScale, longest > 28 ? 1.45 : longest > 18 ? 1.25 : longest > 12 ? 1.1 : style.columnWidthScale)
    ),
    headerFontSize: longest > 28 ? Math.min(style.headerFontSize, 10) : style.headerFontSize,
    rowHeight: longest > 18 ? Math.max(style.rowHeight, 32) : style.rowHeight,
    printOrientation: count > 8 ? 'landscape' : style.printOrientation,
    fitToPage: count > 8 ? true : style.fitToPage,
    freezeColumns: count > 6 ? Math.max(style.freezeColumns, 1) : style.freezeColumns,
  });
}

export function loadExcelStyleConfig(): ExcelTableStyleConfig {
  if (typeof window === 'undefined') return { ...DEFAULT_EXCEL_STYLE_CONFIG };
  try {
    const raw = window.localStorage.getItem(EXCEL_STYLE_STORAGE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw) as Partial<ExcelTableStyleConfig>;
      return normalizeExcelStyleConfig(parsed);
    }
  } catch {
    // ignore storage read error
  }
  return { ...DEFAULT_EXCEL_STYLE_CONFIG };
}

export function saveExcelStyleConfig(
  config: Partial<ExcelTableStyleConfig>
): ExcelTableStyleConfig {
  const normalized = normalizeExcelStyleConfig(config);
  if (typeof window !== 'undefined') {
    try {
      window.localStorage.setItem(EXCEL_STYLE_STORAGE_KEY, JSON.stringify(normalized));
    } catch {
      // ignore storage write error
    }
  }
  return normalized;
}

export function resetExcelStyleConfig(): ExcelTableStyleConfig {
  if (typeof window !== 'undefined') {
    try {
      window.localStorage.removeItem(EXCEL_STYLE_STORAGE_KEY);
    } catch {
      // ignore
    }
  }
  return { ...DEFAULT_EXCEL_STYLE_CONFIG };
}

export function resolveEffectiveExcelHeaderColor(
  config: ExcelTableStyleConfig,
  activeAccentColor?: string
): string {
  if (config.syncHeaderWithTheme && activeAccentColor) {
    return sanitizeHexColor(activeAccentColor, config.headerColor);
  }
  return sanitizeHexColor(config.headerColor, '#1E3A5F');
}

/** اتجاه الورقة الفعلي: auto يتبع لغة الواجهة. */
export function resolveSheetRightToLeft(
  config: ExcelTableStyleConfig,
  language?: string
): boolean {
  if (config.sheetDirection === 'rtl') return true;
  if (config.sheetDirection === 'ltr') return false;
  return language !== 'en';
}

/** صيغة رقم Excel المقابلة لاختيار المستخدم (undefined = عام). */
export function excelNumberFormatCode(
  config: ExcelTableStyleConfig
): string | undefined {
  if (config.numberFormat === 'thousands') return '#,##0';
  if (config.numberFormat === 'two_decimals') return '#,##0.00';
  return undefined;
}

/** تنسيق رقم للعرض على اللوحة بنفس اختيار التصدير. */
export function formatNumberForStyle(
  value: number,
  config: ExcelTableStyleConfig
): string {
  if (!Number.isFinite(value)) return String(value);
  if (config.numberFormat === 'thousands') {
    return Math.round(value).toLocaleString('en-US');
  }
  if (config.numberFormat === 'two_decimals') {
    return value.toLocaleString('en-US', {
      minimumFractionDigits: 2,
      maximumFractionDigits: 2,
    });
  }
  return String(value);
}

export function argbFromHex(hex: string): string {
  return `FF${sanitizeHexColor(hex, '#000000').replace('#', '').toUpperCase()}`;
}

/**
 * متغيرات CSS للوحة البلاغات تعكس نفس إعدادات التصدير،
 * حتى تتطابق المعاينة الحية مع ملف Excel.
 */
export function excelStyleCssVars(
  config: ExcelTableStyleConfig,
  effectiveHeaderColor: string
): Record<string, string> {
  const borderWidth =
    config.borderStyle === 'none' || !config.showGridlines
      ? '0px'
      : config.borderStyle === 'medium'
        ? '2px'
        : '1px';
  return {
    '--xl-header-bg': effectiveHeaderColor,
    '--xl-header-color': config.headerFontColor,
    '--xl-header-font': `'${config.headerFontName}', sans-serif`,
    '--xl-header-size': `${config.headerFontSize + 1}px`,
    '--xl-header-weight': config.headerBold ? '700' : '400',
    '--xl-header-align': config.headerTextAlign,
    '--xl-body-size': `${config.bodyFontSize + 1.5}px`,
    '--xl-body-color': config.bodyFontColor,
    '--xl-summary-bg': config.summaryRowColor,
    '--xl-overdue-bg': config.overdueRowColor,
    '--xl-header-height':
      config.headerRowHeight > 0
        ? `${Math.round(config.headerRowHeight * 1.4)}px`
        : `${Math.round(Math.max(30, config.headerFontSize * 2.6) * 1.35)}px`,
    '--xl-border-width': borderWidth,
    '--xl-border-color': config.borderColor,
    '--xl-zebra': config.zebraStriping ? config.zebraColor : 'transparent',
    '--xl-align': config.textAlign,
    '--xl-wrap': config.wrapText ? 'normal' : 'nowrap',
    '--xl-row-height': `${Math.round(config.rowHeight * 1.6)}px`,
    '--xl-col-scale': String(config.columnWidthScale),
  };
}

export interface SavedExcelStylePreset {
  id: string;
  name: string;
  createdAt: string;
  config: ExcelTableStyleConfig;
}

export const EXCEL_SAVED_PRESETS_STORAGE_KEY = 'balaghat_excel_saved_style_presets_v1';
export const MAX_SAVED_EXCEL_PRESETS = 20;

export function normalizeSavedExcelPresets(raw: unknown): SavedExcelStylePreset[] {
  if (!Array.isArray(raw)) return [];
  const seen = new Set<string>();
  const out: SavedExcelStylePreset[] = [];
  for (const item of raw) {
    if (!item || typeof item !== 'object') continue;
    const rec = item as Partial<SavedExcelStylePreset>;
    const id = textOr(rec.id, 64);
    const name = textOr(rec.name, 48);
    if (!id || !name || seen.has(id)) continue;
    seen.add(id);
    out.push({
      id,
      name,
      createdAt:
        typeof rec.createdAt === 'string' && rec.createdAt.trim()
          ? rec.createdAt.trim().slice(0, 40)
          : new Date().toISOString(),
      config: normalizeExcelStyleConfig(rec.config),
    });
    if (out.length >= MAX_SAVED_EXCEL_PRESETS) break;
  }
  return out;
}

export function loadSavedExcelPresets(): SavedExcelStylePreset[] {
  if (typeof window === 'undefined') return [];
  try {
    const raw = window.localStorage.getItem(EXCEL_SAVED_PRESETS_STORAGE_KEY);
    if (!raw) return [];
    return normalizeSavedExcelPresets(JSON.parse(raw));
  } catch {
    return [];
  }
}

export function persistSavedExcelPresets(
  presets: SavedExcelStylePreset[]
): SavedExcelStylePreset[] {
  const clean = normalizeSavedExcelPresets(presets);
  if (typeof window !== 'undefined') {
    try {
      window.localStorage.setItem(EXCEL_SAVED_PRESETS_STORAGE_KEY, JSON.stringify(clean));
    } catch {
      // ignore storage write error
    }
  }
  return clean;
}

export function upsertSavedExcelPreset(
  name: string,
  config: ExcelTableStyleConfig,
  existing: SavedExcelStylePreset[]
): { presets: SavedExcelStylePreset[]; saved: SavedExcelStylePreset } | { error: string } {
  const cleanName = textOr(name, 48);
  if (!cleanName) {
    return { error: 'يرجى كتابة اسم للنمط قبل الحفظ.' };
  }
  const normalized = normalizeExcelStyleConfig(config);
  const matchIdx = existing.findIndex(
    (p) => p.name.trim().toLowerCase() === cleanName.toLowerCase()
  );
  const nowIso = new Date().toISOString();
  if (matchIdx !== -1) {
    const updated: SavedExcelStylePreset = {
      ...existing[matchIdx],
      name: cleanName,
      createdAt: nowIso,
      config: normalized,
    };
    const next = existing.map((p, i) => (i === matchIdx ? updated : p));
    return { presets: normalizeSavedExcelPresets(next), saved: updated };
  }
  const saved: SavedExcelStylePreset = {
    id: `preset_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
    name: cleanName,
    createdAt: nowIso,
    config: normalized,
  };
  return {
    presets: normalizeSavedExcelPresets([saved, ...existing]),
    saved,
  };
}

export function deleteSavedExcelPreset(
  id: string,
  existing: SavedExcelStylePreset[]
): SavedExcelStylePreset[] {
  return existing.filter((p) => p.id !== id);
}

export function renameSavedExcelPreset(
  id: string,
  newName: string,
  existing: SavedExcelStylePreset[]
): { presets: SavedExcelStylePreset[] } | { error: string } {
  const cleanName = textOr(newName, 48);
  if (!cleanName) {
    return { error: 'يرجى كتابة اسم صالح للنمط.' };
  }
  const duplicate = existing.some(
    (p) => p.id !== id && p.name.trim().toLowerCase() === cleanName.toLowerCase()
  );
  if (duplicate) {
    return { error: 'يوجد نمط محفوظ بنفس الاسم بالفعل.' };
  }
  return {
    presets: normalizeSavedExcelPresets(
      existing.map((p) => (p.id === id ? { ...p, name: cleanName } : p))
    ),
  };
}

