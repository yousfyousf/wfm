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
  bodyFontSize: number;
  // الحدود والتظليل
  borderStyle: ExcelBorderStyle;
  borderColor: string;
  zebraColor: string;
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
  bodyFontSize: 10,
  borderStyle: 'thin',
  borderColor: '#CBD5E1',
  zebraColor: '#F8FAFC',
  textAlign: 'center',
  wrapText: true,
  sheetDirection: 'auto',
  rowHeight: 24,
  columnWidthScale: 1,
  freezeColumns: 0,
  autoFilter: true,
  numberFormat: 'general',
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
    bodyFontSize: Math.round(clampNumber(r.bodyFontSize, d.bodyFontSize, 8, 16)),
    borderStyle: pickEnum(
      r.borderStyle,
      ['thin', 'medium', 'hair', 'none'] as const,
      d.borderStyle
    ),
    borderColor: sanitizeHexColor(r.borderColor, d.borderColor),
    zebraColor: sanitizeHexColor(r.zebraColor, d.zebraColor),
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
    '--xl-body-size': `${config.bodyFontSize + 1.5}px`,
    '--xl-border-width': borderWidth,
    '--xl-border-color': config.borderColor,
    '--xl-zebra': config.zebraStriping ? config.zebraColor : 'transparent',
    '--xl-align': config.textAlign,
    '--xl-wrap': config.wrapText ? 'normal' : 'nowrap',
    '--xl-row-height': `${Math.round(config.rowHeight * 1.6)}px`,
    '--xl-col-scale': String(config.columnWidthScale),
  };
}
