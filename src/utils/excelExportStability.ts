import { sanitizeHexColor } from './appearance';
import {
  normalizeExcelStyleConfig,
  normalizeSavedExcelPresets,
  type ExcelTableStyleConfig,
  type SavedExcelStylePreset,
} from './excelStyleConfig';
import { normalizeCustomColumnType, type CustomColumn } from './reportLogic';
import { normalizePdfExportConfig, type PdfExportConfig } from './pdfExportConfig';

const ILLEGAL_SHEET_NAME_CHARS = /[\\/?*[\]:\u0000-\u001F\u007F]/g;
const ILLEGAL_FILENAME_CHARS = /[\\/:*?"<>|\u0000-\u001F\u007F]/g;

/**
 * Sanitizes an Excel worksheet name so ExcelJS / Microsoft Excel / LibreOffice
 * never reject or corrupt the workbook.
 */
export function sanitizeExcelSheetName(
  rawName: string | undefined | null,
  fallback = 'البلاغات'
): string {
  const safeFallback =
    String(fallback || 'Sheet1')
      .replace(ILLEGAL_SHEET_NAME_CHARS, '-')
      .replace(/^'+|'+$/g, '')
      .replace(/\s+/g, ' ')
      .trim()
      .slice(0, 31) || 'Sheet1';

  const cleaned = String(rawName ?? '')
    .replace(ILLEGAL_SHEET_NAME_CHARS, '-')
    .replace(/\s+/g, ' ')
    .trim()
    .replace(/^'+|'+$/g, '')
    .trim()
    .slice(0, 31)
    .replace(/'+$/g, '')
    .trim();

  if (!cleaned) return safeFallback;
  // Excel reserves the exact sheet name "History" (case-insensitive)
  if (cleaned.toLowerCase() === 'history') {
    return `${cleaned}_1`.slice(0, 31);
  }
  return cleaned;
}

/**
 * Guarantees unique worksheet tab names (case-insensitive) inside a workbook
 * while respecting Excel's 31-character hard limit.
 */
export function makeUniqueExcelSheetName(
  rawName: string | undefined | null,
  usedLowerNames: Set<string>,
  fallback = 'البلاغات'
): string {
  const base = sanitizeExcelSheetName(rawName, fallback);
  if (!usedLowerNames.has(base.toLowerCase())) {
    usedLowerNames.add(base.toLowerCase());
    return base;
  }
  let suffix = 2;
  while (suffix < 1000) {
    const tag = `_${suffix}`;
    const candidate = `${base.slice(0, 31 - tag.length).replace(/'+$/g, '').trim()}${tag}`;
    if (!usedLowerNames.has(candidate.toLowerCase())) {
      usedLowerNames.add(candidate.toLowerCase());
      return candidate;
    }
    suffix += 1;
  }
  const lastResort = `Sheet_${usedLowerNames.size + 1}`.slice(0, 31);
  usedLowerNames.add(lastResort.toLowerCase());
  return lastResort;
}

/**
 * Sanitizes an exported .xlsx filename across Windows, macOS, Linux, and Android.
 */
export function sanitizeExcelFilename(
  rawName: string | undefined | null,
  fallback = 'متابعة البلاغات.xlsx'
): string {
  const strip = (s: string) =>
    s
      .replace(ILLEGAL_FILENAME_CHARS, '-')
      .replace(/\s+/g, ' ')
      .trim()
      .replace(/\.xlsx$/i, '')
      .replace(/[. ]+$/g, '')
      .slice(0, 120)
      .trim();

  const cleaned = strip(String(rawName ?? ''));
  if (!cleaned) {
    const fb = strip(fallback) || 'report';
    return `${fb}.xlsx`;
  }
  return `${cleaned}.xlsx`;
}

/**
 * Ensures every exported header cell is non-empty and unique (case-insensitive),
 * preventing ambiguous column mappings when exported files are re-imported.
 */
export function dedupeExportHeaders(headers: readonly string[]): string[] {
  const counts = new Map<string, number>();
  return headers.map((raw, idx) => {
    const base =
      String(raw ?? '')
        .replace(/[\u0000-\u001F\u007F]/g, '')
        .trim() || `عمود ${idx + 1}`;
    const norm = base.toLowerCase().replace(/\s+/g, ' ');
    const seen = counts.get(norm) ?? 0;
    if (seen === 0) {
      counts.set(norm, 1);
      return base;
    }
    let nextNum = seen + 1;
    let candidate = `${base} (${nextNum})`;
    while (counts.has(candidate.toLowerCase().replace(/\s+/g, ' '))) {
      nextNum += 1;
      candidate = `${base} (${nextNum})`;
    }
    counts.set(norm, nextNum);
    counts.set(candidate.toLowerCase().replace(/\s+/g, ' '), 1);
    return candidate;
  });
}

/**
 * Clamps and validates per-column width overrides (Excel character units: 6..80).
 */
export function sanitizeColumnWidthsMap(
  raw: unknown
): Record<string, number> {
  const out: Record<string, number> = {};
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return out;
  for (const [key, val] of Object.entries(raw as Record<string, unknown>)) {
    const cleanKey = key.trim();
    if (!cleanKey) continue;
    const num = typeof val === 'number' ? val : Number(val);
    if (!Number.isFinite(num) || num <= 0) continue;
    out[cleanKey] = Math.round(Math.min(80, Math.max(6, num)) * 10) / 10;
  }
  return out;
}

/**
 * Applies a visual preset while preserving the user's identity/layout choices
 * (print title/footer, sheet name, banner, direction, orientation, paper size, number format).
 */
export function applyExcelPresetPreservingLayout(
  current: ExcelTableStyleConfig,
  presetConfig: ExcelTableStyleConfig
): ExcelTableStyleConfig {
  return normalizeExcelStyleConfig({
    ...presetConfig,
    syncHeaderWithTheme: current.syncHeaderWithTheme,
    printTitle: current.printTitle,
    printFooter: current.printFooter,
    customSheetName: current.customSheetName,
    showBannerRow: current.showBannerRow,
    bannerSubtitle: current.bannerSubtitle,
    includeExportDateInBanner: current.includeExportDateInBanner,
    summaryLabel: current.summaryLabel,
    sheetDirection: current.sheetDirection,
    numberFormat: current.numberFormat,
    printOrientation: current.printOrientation,
    paperSize: current.paperSize,
    fitToPage: current.fitToPage,
    repeatHeaderRow: current.repeatHeaderRow,
    pageNumbers: current.pageNumbers,
    freezeColumns: current.freezeColumns,
  });
}

export interface TemplateFormattingBundle {
  formatVersion: 1;
  exportedAt: string;
  templateName?: string;
  excelFilename?: string;
  excelStyle: ExcelTableStyleConfig;
  columnOrder?: string[];
  columnTitles?: Record<string, string>;
  hiddenColumns?: string[];
  columnWidths?: Record<string, number>;
  customColumns?: CustomColumn[];
  savedPresets?: SavedExcelStylePreset[];
  pdfExportConfig?: PdfExportConfig;
}

export function buildTemplateFormattingBundle(input: {
  templateName?: string;
  excelFilename?: string;
  excelStyle: ExcelTableStyleConfig;
  columnOrder?: string[];
  columnTitles?: Record<string, string>;
  hiddenColumns?: string[];
  columnWidths?: Record<string, number>;
  customColumns?: CustomColumn[];
  savedPresets?: SavedExcelStylePreset[];
  pdfExportConfig?: Partial<PdfExportConfig>;
}): TemplateFormattingBundle {
  const excelStyle = normalizeExcelStyleConfig(input.excelStyle);
  const cleanTitles: Record<string, string> = {};
  if (input.columnTitles && typeof input.columnTitles === 'object') {
    for (const [k, v] of Object.entries(input.columnTitles)) {
      if (k.trim() && typeof v === 'string' && v.trim()) {
        cleanTitles[k.trim()] = v.trim();
      }
    }
  }
  const cleanWidths = sanitizeColumnWidthsMap(input.columnWidths);
  const cleanOrder = Array.isArray(input.columnOrder)
    ? Array.from(new Set(input.columnOrder.filter((k) => typeof k === 'string' && k.trim()).map((k) => k.trim())))
    : undefined;
  const cleanHidden = Array.isArray(input.hiddenColumns)
    ? Array.from(new Set(input.hiddenColumns.filter((k) => typeof k === 'string' && k.trim()).map((k) => k.trim())))
    : undefined;
  const cleanCustom = Array.isArray(input.customColumns)
    ? input.customColumns
        .filter((c) => c && typeof c.id === 'string' && c.id.trim() && typeof c.name === 'string' && c.name.trim())
        .map((c) => ({
          id: c.id.trim(),
          name: c.name.trim(),
          type: normalizeCustomColumnType(c.type),
        }))
    : undefined;
  const cleanPresets = Array.isArray(input.savedPresets)
    ? normalizeSavedExcelPresets(input.savedPresets)
    : undefined;

  return {
    formatVersion: 1,
    exportedAt: new Date().toISOString(),
    ...(input.templateName?.trim() ? { templateName: input.templateName.trim().slice(0, 120) } : {}),
    ...(input.excelFilename?.trim() ? { excelFilename: sanitizeExcelFilename(input.excelFilename) } : {}),
    excelStyle,
    ...(cleanOrder ? { columnOrder: cleanOrder } : {}),
    ...(Object.keys(cleanTitles).length > 0 ? { columnTitles: cleanTitles } : {}),
    ...(cleanHidden ? { hiddenColumns: cleanHidden } : {}),
    ...(Object.keys(cleanWidths).length > 0 ? { columnWidths: cleanWidths } : {}),
    ...(cleanCustom ? { customColumns: cleanCustom } : {}),
    ...(cleanPresets && cleanPresets.length > 0 ? { savedPresets: cleanPresets } : {}),
    ...(input.pdfExportConfig
      ? { pdfExportConfig: normalizePdfExportConfig(input.pdfExportConfig) }
      : {}),
  };
}

export function serializeTemplateFormattingBundle(
  input: Parameters<typeof buildTemplateFormattingBundle>[0]
): string {
  return JSON.stringify(buildTemplateFormattingBundle(input), null, 2);
}

/**
 * Safely parses & validates an imported template formatting JSON string.
 * Accepts either a full TemplateFormattingBundle or a raw ExcelTableStyleConfig object.
 */
export function parseTemplateFormattingBundle(
  rawJson: string
): { ok: true; bundle: TemplateFormattingBundle } | { ok: false; error: string } {
  let parsed: unknown;
  try {
    parsed = JSON.parse(rawJson);
  } catch {
    return { ok: false, error: 'الملف غير صالح: تعذر قراءة تنسيق JSON.' };
  }
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
    return { ok: false, error: 'الملف لا يحتوي على كائن إعدادات قالب صالح.' };
  }
  const obj = parsed as Record<string, unknown>;
  const hasStyleWrapper =
    obj.excelStyle !== undefined &&
    obj.excelStyle !== null &&
    typeof obj.excelStyle === 'object' &&
    !Array.isArray(obj.excelStyle);

  const hasRawStyleKeys = [
    'presetId',
    'headerColor',
    'headerFontName',
    'borderStyle',
    'textAlign',
    'sheetDirection',
  ].some((k) => k in obj);

  if (!hasStyleWrapper && !hasRawStyleKeys && !Array.isArray(obj.columnOrder) && !obj.columnTitles) {
    return {
      ok: false,
      error: 'الملف لا يحتوي على إعدادات تنسيق إكسيل أو أعمدة صالحة.',
    };
  }

  const rawStyle = hasStyleWrapper
    ? (obj.excelStyle as Partial<ExcelTableStyleConfig>)
    : (obj as Partial<ExcelTableStyleConfig>);

  const normalizedStyle = normalizeExcelStyleConfig(rawStyle);
  // Extra safety on headerColor / bodyFontColor / summaryRowColor
  normalizedStyle.headerColor = sanitizeHexColor(normalizedStyle.headerColor, '#1E3A5F');
  normalizedStyle.bodyFontColor = sanitizeHexColor(normalizedStyle.bodyFontColor, '#0F172A');
  normalizedStyle.summaryRowColor = sanitizeHexColor(normalizedStyle.summaryRowColor, '#E2E8F0');

  const bundle = buildTemplateFormattingBundle({
    templateName: typeof obj.templateName === 'string' ? obj.templateName : undefined,
    excelFilename: typeof obj.excelFilename === 'string' ? obj.excelFilename : undefined,
    excelStyle: normalizedStyle,
    columnOrder: Array.isArray(obj.columnOrder) ? (obj.columnOrder as string[]) : undefined,
    columnTitles:
      obj.columnTitles && typeof obj.columnTitles === 'object' && !Array.isArray(obj.columnTitles)
        ? (obj.columnTitles as Record<string, string>)
        : undefined,
    hiddenColumns: Array.isArray(obj.hiddenColumns) ? (obj.hiddenColumns as string[]) : undefined,
    columnWidths:
      obj.columnWidths && typeof obj.columnWidths === 'object' && !Array.isArray(obj.columnWidths)
        ? (obj.columnWidths as Record<string, number>)
        : undefined,
    customColumns: Array.isArray(obj.customColumns) ? (obj.customColumns as CustomColumn[]) : undefined,
    savedPresets: Array.isArray(obj.savedPresets)
      ? (obj.savedPresets as SavedExcelStylePreset[])
      : undefined,
    pdfExportConfig:
      obj.pdfExportConfig &&
      typeof obj.pdfExportConfig === 'object' &&
      !Array.isArray(obj.pdfExportConfig)
        ? (obj.pdfExportConfig as Partial<PdfExportConfig>)
        : undefined,
  });

  return { ok: true, bundle };
}
