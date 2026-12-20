import type * as ExcelJS from 'exceljs';
import {
  argbFromHex,
  type ExcelTableStyleConfig,
} from './excelStyleConfig';

/**
 * تطبيق إعدادات «تنسيق Excel» على ورقة ExcelJS:
 * نفس الخيارات التي تظهر فوراً على لوحة البلاغات تُكتب في الملف المُصدَّر.
 */

export function excelHeaderFont(config: ExcelTableStyleConfig): Partial<ExcelJS.Font> {
  return {
    name: config.headerFontName,
    size: config.headerFontSize,
    bold: config.headerBold,
    color: { argb: argbFromHex(config.headerFontColor) },
  };
}

export function excelBodyFont(
  config: ExcelTableStyleConfig,
  overrides: Partial<ExcelJS.Font> = {}
): Partial<ExcelJS.Font> {
  return {
    name: config.headerFontName,
    size: config.bodyFontSize,
    color: { argb: argbFromHex(config.bodyFontColor || '#0F172A') },
    ...overrides,
  };
}

export function excelHeaderFill(headerHex: string): ExcelJS.Fill {
  return {
    type: 'pattern',
    pattern: 'solid',
    fgColor: { argb: `FF${headerHex}` },
  };
}

export function excelZebraFill(config: ExcelTableStyleConfig): ExcelJS.Fill {
  return {
    type: 'pattern',
    pattern: 'solid',
    fgColor: { argb: argbFromHex(config.zebraColor) },
  };
}

export function excelSummaryFill(config: ExcelTableStyleConfig): ExcelJS.Fill {
  return {
    type: 'pattern',
    pattern: 'solid',
    fgColor: { argb: argbFromHex(config.summaryRowColor || '#E2E8F0') },
  };
}

export function excelOverdueFill(config: ExcelTableStyleConfig): ExcelJS.Fill {
  return {
    type: 'pattern',
    pattern: 'solid',
    fgColor: { argb: argbFromHex(config.overdueRowColor || '#FEE2E2') },
  };
}

export function resolvedHeaderRowHeight(
  config: ExcelTableStyleConfig,
  minAuto = 30,
  fontFactor = 2.6
): number {
  if (config.headerRowHeight && config.headerRowHeight > 0) {
    return Math.round(Math.min(64, Math.max(20, config.headerRowHeight)));
  }
  return Math.max(minAuto, config.headerFontSize * fontFactor);
}

/** حدود خلية جسم الجدول حسب سماكة/لون الحدود وإظهار الشبكة. */
export function excelCellBorders(
  config: ExcelTableStyleConfig
): Partial<ExcelJS.Borders> {
  if (config.borderStyle === 'none') return {};
  if (!config.showGridlines) {
    return {
      bottom: { style: 'hair', color: { argb: argbFromHex(config.borderColor) } },
    };
  }
  const side = {
    style: config.borderStyle,
    color: { argb: argbFromHex(config.borderColor) },
  } as const;
  return { top: side, bottom: side, left: side, right: side };
}

/** حدود صف الترويسة: نفس السماكة مع خط سفلي أبرز بلون الترويسة. */
export function excelHeaderBorders(
  config: ExcelTableStyleConfig,
  headerHex: string
): Partial<ExcelJS.Borders> {
  if (config.borderStyle === 'none') return {};
  const side = {
    style: config.borderStyle === 'hair' ? 'thin' : config.borderStyle,
    color: { argb: argbFromHex(config.borderColor) },
  } as const;
  return {
    top: side,
    left: side,
    right: side,
    bottom: { style: 'medium', color: { argb: `FF${headerHex}` } },
  };
}

export function excelBodyAlignment(
  config: ExcelTableStyleConfig
): Partial<ExcelJS.Alignment> {
  return {
    horizontal: config.textAlign,
    vertical: 'middle',
    wrapText: config.wrapText,
  };
}

export function excelHeaderAlignment(
  config: ExcelTableStyleConfig
): Partial<ExcelJS.Alignment> {
  return {
    horizontal: config.headerTextAlign || 'center',
    vertical: 'middle',
    wrapText: true,
  };
}

const PAPER_SIZE_CODES: Record<ExcelTableStyleConfig['paperSize'], number> = {
  Letter: 1,
  A3: 8,
  A4: 9,
};

function escapeHeaderFooterText(text: string): string {
  // & بداية كود تنسيق في ترويسة/تذييل Excel؛ نضاعفه ليظهر حرفياً
  return text.replace(/&/g, '&&');
}

/**
 * إعدادات الطباعة: عنوان تقرير، تذييل، ترقيم صفحات، اتجاه وحجم ورقة،
 * ملاءمة للصفحة، وتكرار صف الترويسة في كل صفحة مطبوعة.
 */
export function applyExcelPrintSetup(
  ws: ExcelJS.Worksheet,
  config: ExcelTableStyleConfig,
  options: { fallbackTitle?: string; headerRowCount?: number } = {}
): void {
  const title = config.printTitle || options.fallbackTitle || '';
  ws.pageSetup = {
    ...ws.pageSetup,
    orientation: config.printOrientation,
    paperSize: PAPER_SIZE_CODES[config.paperSize],
    fitToPage: config.fitToPage,
    ...(config.fitToPage ? { fitToWidth: 1, fitToHeight: 0 } : {}),
  };
  if (config.repeatHeaderRow) {
    const rows = Math.max(1, options.headerRowCount ?? 1);
    ws.pageSetup = {
      ...ws.pageSetup,
      printTitlesRow: rows === 1 ? '1:1' : `1:${rows}`,
    };
  }
  const footerParts: string[] = [];
  if (config.printFooter) footerParts.push(escapeHeaderFooterText(config.printFooter));
  if (config.pageNumbers) footerParts.push('&P / &N');
  ws.headerFooter = {
    ...ws.headerFooter,
    ...(title
      ? { oddHeader: `&C&"Cairo,Bold"&14${escapeHeaderFooterText(title)}` }
      : {}),
    ...(footerParts.length > 0
      ? { oddFooter: `&C${footerParts.join('  \u00b7  ')}` }
      : {}),
  };
}

/** عرض عمود بعد مقياس عرض الأعمدة، مع حد أدنى لأعمدة الصور. */
export function scaledColumnWidth(
  baseWidth: number,
  config: ExcelTableStyleConfig,
  minWidth = 0
): number {
  return Math.max(minWidth, Math.round(baseWidth * config.columnWidthScale * 10) / 10);
}
